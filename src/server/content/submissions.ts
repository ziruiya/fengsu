import { randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { query, withTransaction } from "../db";
import { canAccessSiteShop, type Role, type SessionUser } from "../authz";
import { diaryAudienceSql, diarySchema, type DiaryPayload } from "./diary-policy";
import { getMediaStorage } from "../media/storage";
import { makeVideoMaster, VideoRejected, type VideoError } from "../media/video";
import { ImageRejected, makeDerivatives, makeMaster, type DerivativeVariant, type ImageError } from "../media/image";
import { getSiteShop, siteCastCondition } from "../shops";
import { notifyIndexNowSoon } from "../indexnow";

/**
 * 资料、照片、日记与视频的投稿与审核（计划书 §9；docs/media.md）。
 *
 *   女孩（本人）：submitProfileChange / submitPhoto / submitDiary / submitVideo / withdrawSubmission / listMySubmissions
 *   审核人（所属店＝review_shop_id 的店长，或本部）：listReviewQueue / listPublishedPhotos /
 *            approveSubmission / rejectSubmission / takeDownSubmission
 *   媒体路由：getPublicMedia / findPublicVideo（已审核的派生图与视频）/ getPrivateMedia（母版，只给本人与审核人）
 *
 * 文件与数据库的顺序：先写文件、再提交事务；事务失败就删掉刚写的文件。作废时先在事务里打删除标记
 * （路由立即不再给），提交后再删物理文件；任何残留由 sweepMedia 兜底。
 */

export type CastViewer = SessionUser & { castId: string };

const REVIEW_ROLES: readonly Role[] = ["manager", "hq"];
const MAX_PENDING_PHOTOS = 20;
const MAX_PENDING_VIDEOS = 5;
type SubmissionKind = "profile" | "photo" | "diary" | "video";

export type ContentErrorCode =
  | "not_found"
  | "not_pending"
  | "not_withdrawable"
  | "consent_required"
  | "no_changes"
  | "invalid_profile"
  | "invalid_diary"
  | "stage_name_taken"
  | "too_many_pending"
  | "reason_required"
  | ImageError
  | VideoError
  | "too_many_pending_videos";

export class ContentError extends Error {
  constructor(readonly code: ContentErrorCode) {
    super(code);
    this.name = "ContentError";
  }
}

export const CONTENT_ERROR_MESSAGES: Record<ContentErrorCode, string> = {
  not_found: "対象の投稿が見つかりません。",
  not_pending: "この投稿はすでに審査済みです。",
  not_withdrawable: "この投稿は取り下げできません。",
  consent_required: "掲載への同意が必要です。",
  no_changes: "変更内容がありません。",
  invalid_diary: "日記の入力内容を確認してください。",
  invalid_profile: "プロフィールの入力内容を確認してください。",
  stage_name_taken: "この源氏名はすでに使われています。",
  too_many_pending: `審査待ちの写真が多すぎます（${MAX_PENDING_PHOTOS} 枚まで）。審査をお待ちください。`,
  reason_required: "理由を入力してください。",
  too_large: "画像が大きすぎます（12MB まで）。",
  unsupported_format: "JPEG / PNG / WebP の静止画を選んでください。",
  too_small: "画像が小さすぎます（短辺 320px 以上）。",
  video_too_large: "動画のファイルサイズが上限を超えています。",
  video_too_long: "動画の再生時間が上限を超えています。",
  invalid_video: "再生できる MP4 / WebM 動画を選んでください。",
  video_unavailable: "現在、動画を処理できません。",
  too_many_pending_videos: `審査待ちの動画が多すぎます（${MAX_PENDING_VIDEOS} 本まで）。`,
  broken_image: "画像を読み込めませんでした。",
};

// ───────────────────────── 资料（profile） ─────────────────────────

/** 女孩可申请修改的公开资料字段（审核通过时只写这些列） */
export const PROFILE_FIELDS = ["stage_name", "age", "height_cm", "catch_copy"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type ProfileChange = Partial<{ stage_name: string; age: number; height_cm: number; catch_copy: string }>;

const profileSchema = z
  .object({
    stage_name: z.string().trim().min(1).max(20),
    age: z.number().int().min(18).max(99),
    height_cm: z.number().int().min(120).max(200),
    catch_copy: z.string().trim().max(60),
  })
  .partial()
  .strict();

export async function submitProfileChange(
  viewer: CastViewer,
  input: ProfileChange & { consent: boolean },
): Promise<{ submissionId: string }> {
  const { consent, ...fields } = input;
  if (!consent) throw new ContentError("consent_required");
  const parsed = profileSchema.safeParse(fields);
  if (!parsed.success) throw new ContentError("invalid_profile");
  return withTransaction(async (c) => {
    const cast = await lockCast(c, viewer.castId);
    // 只留真正变化的字段
    const changes: ProfileChange = {};
    for (const f of PROFILE_FIELDS) {
      const v = parsed.data[f];
      if (v !== undefined && v !== (cast[f] ?? (f === "catch_copy" ? "" : null))) Object.assign(changes, { [f]: v });
    }
    if (Object.keys(changes).length === 0) throw new ContentError("no_changes");
    // 同一人只留一份待审资料：新的覆盖旧的（旧的撤回）
    await c.query(
      `UPDATE content_submissions SET status = 'withdrawn' WHERE cast_id = $1 AND kind = 'profile' AND status = 'pending'`,
      [viewer.castId],
    );
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO content_submissions (cast_id, review_shop_id, kind, payload, submitted_by, consent_at)
       VALUES ($1, $2, 'profile', $3, $4, clock_timestamp()) RETURNING id`,
      [viewer.castId, cast.home_shop_id, JSON.stringify(changes), viewer.id],
    );
    return { submissionId: rows[0].id };
  });
}

type CastRow = { home_shop_id: string; corporation_id: string } & Record<ProfileField, string | number | null>;

async function lockCast(c: PoolClient, castId: string): Promise<CastRow> {
  const { rows } = await c.query<CastRow>(
    `SELECT home_shop_id, corporation_id, stage_name, age, height_cm, catch_copy FROM casts WHERE id = $1 FOR UPDATE`,
    [castId],
  );
  if (!rows[0]) throw new ContentError("not_found");
  return rows[0];
}

// ───────────────────────── 照片（photo） ─────────────────────────

export async function submitPhoto(
  viewer: CastViewer,
  input: { bytes: Buffer; caption?: string | null; consent: boolean },
): Promise<{ submissionId: string; hadExif: boolean; hadGps: boolean }> {
  const caption = (input.caption ?? "").trim().slice(0, 60);
  return submitIllustratedContent(viewer, "photo", caption ? { caption } : {}, input.consent, input.bytes);
}

export async function submitDiary(
  viewer: CastViewer,
  input: DiaryPayload & { bytes?: Buffer; consent: boolean },
): Promise<{ submissionId: string }> {
  const { bytes, consent, ...payload } = input;
  const parsed = diarySchema.safeParse(payload);
  if (!parsed.success) throw new ContentError("invalid_diary");
  return submitIllustratedContent(viewer, "diary", parsed.data, consent, bytes);
}

async function submitIllustratedContent(
  viewer: CastViewer,
  kind: "photo" | "diary",
  payload: Record<string, unknown>,
  consent: boolean,
  bytes?: Buffer,
) {
  if (!consent) throw new ContentError("consent_required");
  let master;
  try {
    master = bytes ? await makeMaster(bytes) : null;
  } catch (err) {
    if (err instanceof ImageRejected) throw new ContentError(err.code);
    throw err;
  }
  const storage = getMediaStorage();
  const key = master ? `private/${randomUUID()}.jpg` : null;
  if (key && master) await storage.put(key, master.bytes);
  try {
    const submissionId = await withTransaction(async (c) => {
      const cast = await lockCast(c, viewer.castId);
      if (master) {
        const { rows: [pending] } = await c.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM content_submissions
            WHERE cast_id = $1 AND kind = $2 AND original_key IS NOT NULL AND status = 'pending'`,
          [viewer.castId, kind],
        );
        if (pending.count >= MAX_PENDING_PHOTOS) throw new ContentError("too_many_pending");
      }
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO content_submissions (cast_id, review_shop_id, kind, payload, original_key, submitted_by, consent_at)
         VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp()) RETURNING id`,
        [viewer.castId, cast.home_shop_id, kind, JSON.stringify(payload), key, viewer.id],
      );
      if (master) await c.query(
        `INSERT INTO media_objects (submission_id, role, variant, storage_key, visibility, mime, bytes, width, height, sha256, had_exif, had_gps)
         VALUES ($1, 'original', 'master', $2, 'private', 'image/jpeg', $3, $4, $5, $6, $7, $8)`,
        [rows[0].id, key, master.bytes.length, master.width, master.height, master.sha256, master.hadExif, master.hadGps],
      );
      return rows[0].id;
    });
    return { submissionId, hadExif: master?.hadExif ?? false, hadGps: master?.hadGps ?? false };
  } catch (err) {
    if (key) await storage.delete(key).catch(() => {});
    throw err;
  }
}

export async function submitVideo(
  viewer: CastViewer,
  input: { bytes: Buffer; consent: boolean },
): Promise<{ submissionId: string; hadMetadata: boolean }> {
  if (!input.consent) throw new ContentError("consent_required");
  let master;
  try {
    master = await makeVideoMaster(input.bytes);
  } catch (err) {
    if (err instanceof VideoRejected) throw new ContentError(err.code);
    throw err;
  }
  const storage = getMediaStorage();
  const key = `private/${randomUUID()}.${master.extension}`;
  try {
    await storage.put(key, master.bytes);
    const submissionId = await withTransaction(async (c) => {
      const cast = await lockCast(c, viewer.castId);
      const { rows: counts } = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM content_submissions WHERE cast_id = $1 AND kind = 'video' AND status = 'pending'`,
        [viewer.castId],
      );
      if (counts[0].n >= MAX_PENDING_VIDEOS) throw new ContentError("too_many_pending_videos");
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO content_submissions (cast_id, review_shop_id, kind, original_key, submitted_by, consent_at)
         VALUES ($1, $2, 'video', $3, $4, clock_timestamp()) RETURNING id`,
        [viewer.castId, cast.home_shop_id, key, viewer.id],
      );
      await c.query(
        `INSERT INTO media_objects (submission_id, role, variant, storage_key, visibility, mime, bytes, width, height,
                                    sha256, had_exif, had_gps, had_metadata, duration_ms)
         VALUES ($1, 'original', 'master', $2, 'private', $3, $4, $5, $6, $7, false, false, $8, $9)`,
        [rows[0].id, key, master.mime, master.bytes.length, master.width, master.height, master.sha256, master.hadMetadata, master.durationMs],
      );
      return rows[0].id;
    });
    return { submissionId, hadMetadata: master.hadMetadata };
  } catch (err) {
    await storage.delete(key).catch(() => {});
    throw err;
  }
}

// ───────────────────────── 本人：撤回 / 列表 ─────────────────────────

/** 待审 → 撤回（母版作废）；已刊登的照片、日记与视频 → 本人撤回掲載同意＝下架（文件全部作废） */
export async function withdrawSubmission(
  viewer: CastViewer,
  submissionId: string,
): Promise<{ status: "withdrawn" | "taken_down" }> {
  const result = await withTransaction(async (c) => {
    const s = await lockSubmission(c, submissionId);
    if (!s || s.cast_id !== viewer.castId) throw new ContentError("not_found");
    if (s.status === "pending") {
      await c.query(`UPDATE content_submissions SET status = 'withdrawn' WHERE id = $1`, [s.id]);
      return { status: "withdrawn" as const, s };
    }
    if (s.status === "approved" && s.kind !== "profile") {
      await c.query(
        `UPDATE content_submissions
            SET status = 'taken_down', public_key = NULL, taken_down_by = $2, taken_down_at = clock_timestamp(),
                taken_down_reason = '本人による掲載同意の撤回'
          WHERE id = $1`,
        [s.id, viewer.id],
      );
      await audit(c, viewer.id, s.review_shop_id, "content.withdraw_consent", s.id);
      return { status: "taken_down" as const, s };
    }
    throw new ContentError("not_withdrawable");
  });
  await purgeFiles(submissionId);
  return { status: result.status };
}

export type SubmissionStatus = "pending" | "approved" | "rejected" | "withdrawn" | "taken_down";

export type MySubmission = {
  id: string;
  kind: SubmissionKind;
  status: SubmissionStatus;
  submittedAt: Date;
  reviewedAt: Date | null;
  rejectReason: string | null;
  takenDownReason: string | null;
  /** profile：申请修改的字段新值 */
  profile: ProfileChange | null;
  caption: string | null;
  diary: DiaryPayload | null;
  /** photo：本人可看的预览（鉴权路由；待审与公开中才有） */
  previewUrl: string | null;
  /** photo：公开中的派生图 */
  publicUrl: string | null;
};

export async function listMySubmissions(viewer: CastViewer, limit = 50, diaryOnly = false, offset = 0): Promise<MySubmission[]> {
  const rows = await query<SubmissionRow>(
    `SELECT ${SUBMISSION_COLS} FROM content_submissions s WHERE s.cast_id = $1
      AND (s.kind = 'diary') = $3 ORDER BY s.submitted_at DESC, s.id DESC LIMIT $2 OFFSET $4`,
    [viewer.castId, limit, diaryOnly, offset],
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    submittedAt: r.submitted_at,
    reviewedAt: r.reviewed_at,
    rejectReason: r.reject_reason,
    takenDownReason: r.taken_down_reason,
    profile: r.kind === "profile" ? (r.payload as ProfileChange) : null,
    caption: r.kind === "photo" ? ((r.payload.caption as string | undefined) ?? null) : null,
    diary: r.kind === "diary" ? diarySchema.parse(r.payload) : null,
    previewUrl: r.original_key && (r.status === "pending" || r.status === "approved") ? privateMediaUrl(r.id) : null,
    publicUrl: r.public_key ? (r.kind === "video" ? publicVideoUrl(r.public_key) : publicMediaUrl(r.public_key, "w640")) : null,
  }));
}

// ───────────────────────── 审核（所属店店长 / 本部） ─────────────────────────

export type ShopScope = { id: string; corporationId: string };

export function canReview(viewer: SessionUser, shop: ShopScope): boolean {
  return canAccessSiteShop(viewer, shop, REVIEW_ROLES);
}

export type ReviewItem = {
  id: string;
  castId: string;
  stageName: string;
  kind: SubmissionKind;
  submittedAt: Date;
  consentAt: Date;
  diary: DiaryPayload | null;
  /** profile：字段 → 现值 / 新值 */
  profileDiff: { field: ProfileField; from: string | number | null; to: string | number }[] | null;
  video: { previewUrl: string; hadMetadata: boolean; durationMs: number } | null;
  photo: {
    previewUrl: string;
    width: number;
    height: number;
    caption: string | null;
    /** 风险提示：原图带过 EXIF / GPS（已去除，但原图可能已在别处流出） */
    hadExif: boolean;
    hadGps: boolean;
  } | null;
};

/** 待审队列（本店＝所属店的女孩）。无权返回 null。 */
export async function listReviewQueue(viewer: SessionUser, shop: ShopScope): Promise<ReviewItem[] | null> {
  if (!canReview(viewer, shop)) return null;
  const rows = await query<
    SubmissionRow & {
      stage_name: string;
      age: number;
      height_cm: number | null;
      catch_copy: string | null;
      width: number | null;
      height: number | null;
      had_exif: boolean | null;
      had_gps: boolean | null;
      had_metadata: boolean | null;
      duration_ms: number | null;
    }
  >(
    `SELECT ${SUBMISSION_COLS}, c.stage_name, c.age, c.height_cm, c.catch_copy, m.width, m.height, m.had_exif, m.had_gps, m.had_metadata, m.duration_ms
       FROM content_submissions s
       JOIN casts c ON c.id = s.cast_id
       LEFT JOIN media_objects m ON m.submission_id = s.id AND m.role = 'original' AND m.deleted_at IS NULL
      WHERE s.review_shop_id = $1 AND s.status = 'pending'
      ORDER BY s.submitted_at`,
    [shop.id],
  );
  return rows.map((r) => ({
    id: r.id,
    castId: r.cast_id,
    stageName: r.stage_name,
    kind: r.kind,
    submittedAt: r.submitted_at,
    consentAt: r.consent_at,
    diary: r.kind === "diary" ? diarySchema.parse(r.payload) : null,
    profileDiff:
      r.kind === "profile"
        ? PROFILE_FIELDS.filter((f) => f in r.payload).map((f) => ({
            field: f,
            from: r[f] ?? null,
            to: r.payload[f] as string | number,
          }))
        : null,
    video: r.kind === "video" && r.duration_ms !== null
      ? { previewUrl: privateMediaUrl(r.id), durationMs: r.duration_ms, hadMetadata: Boolean(r.had_metadata) }
      : null,
    photo:
      (r.kind === "photo" || r.kind === "diary") && r.width !== null
        ? {
            previewUrl: privateMediaUrl(r.id),
            width: r.width ?? 0,
            height: r.height ?? 0,
            caption: (r.payload.caption as string | undefined) ?? null,
            hadExif: r.had_exif ?? false,
            hadGps: r.had_gps ?? false,
          }
        : null,
  }));
}

export type PublishedPhoto = {
  id: string;
  castId: string;
  stageName: string;
  caption: string | null;
  publicUrl: string;
  reviewedAt: Date;
};

/** 本店女孩公开中的照片（下架入口用）。无权返回 null。 */
export function listPublishedPhotos(viewer: SessionUser, shop: ShopScope) {
  return listPublishedMedia(viewer, shop, "photo");
}

export function listPublishedVideos(viewer: SessionUser, shop: ShopScope) {
  return listPublishedMedia(viewer, shop, "video");
}

async function listPublishedMedia(viewer: SessionUser, shop: ShopScope, kind: "photo" | "video"): Promise<PublishedPhoto[] | null> {
  if (!canReview(viewer, shop)) return null;
  const rows = await query<SubmissionRow & { stage_name: string }>(
    `SELECT ${SUBMISSION_COLS}, c.stage_name FROM content_submissions s JOIN casts c ON c.id = s.cast_id
      WHERE s.review_shop_id = $1 AND s.kind = $2 AND s.status = 'approved'
      ORDER BY c.sort, c.stage_name, s.sort, s.reviewed_at`,
    [shop.id, kind],
  );
  return rows.map((r) => ({
    id: r.id,
    castId: r.cast_id,
    stageName: r.stage_name,
    caption: (r.payload.caption as string | undefined) ?? null,
    publicUrl: kind === "video" ? privateMediaUrl(r.id) : publicMediaUrl(r.public_key!, "w640"),
    reviewedAt: r.reviewed_at!,
  }));
}

export async function listPublishedDiaries(viewer: SessionUser, shop: ShopScope) {
  if (!canReview(viewer, shop)) return null;
  return query<{ id: string; stageName: string; title: string; reviewedAt: Date }>(
    `SELECT s.id, c.stage_name AS "stageName", s.payload ->> 'title' AS title, s.reviewed_at AS "reviewedAt"
       FROM content_submissions s JOIN casts c ON c.id = s.cast_id
      WHERE s.review_shop_id = $1 AND s.kind = 'diary' AND s.status = 'approved'
      ORDER BY s.reviewed_at DESC, s.id DESC`,
    [shop.id],
  );
}

/**
 * 通过。profile：把 payload 的白名单字段写进 casts（同一事务），资料转为公开；
 * photo：由母版生成派生图（webp，无元数据）并公开在随机 token 下。
 */
export async function approveSubmission(viewer: SessionUser, submissionId: string): Promise<void> {
  const head = await reviewableHead(viewer, submissionId);
  // 公開後に IndexNow へ通知（SEO A20）。失敗しても承認流程は止めない。
  const notifyPublished = () => {
    const paths = ["/", "/girls", `/girl/${head.cast_id}`];
    if (head.kind === "diary" && head.audience === "public") {
      paths.push(`/girl/${head.cast_id}/diary/${submissionId}`);
    }
    notifyIndexNowSoon(paths);
  };
  if (head.kind === "profile") {
    await withTransaction(async (c) => {
      const s = await lockPending(c, submissionId);
      const payload = profileSchema.safeParse(s.payload);
      if (!payload.success) throw new ContentError("invalid_profile");
      const sets: string[] = [];
      const params: unknown[] = [s.cast_id];
      for (const f of PROFILE_FIELDS) {
        if (payload.data[f] === undefined) continue;
        params.push(f === "catch_copy" && payload.data[f] === "" ? null : payload.data[f]);
        sets.push(`${f} = $${params.length}`);
      }
      try {
        await c.query(`UPDATE casts SET ${sets.join(", ")}, profile_public = true WHERE id = $1`, params);
      } catch (err) {
        if ((err as { code?: string }).code === "23505") throw new ContentError("stage_name_taken");
        throw err;
      }
      await markReviewed(c, s.id, viewer.id, "approved");
      await audit(c, viewer.id, s.review_shop_id, "content.approve", s.id);
    });
    notifyPublished();
    return;
  }

  if (head.kind === "diary" && !head.original_key) {
    await withTransaction(async (c) => {
      const s = await lockPending(c, submissionId);
      await markReviewed(c, s.id, viewer.id, "approved");
      await audit(c, viewer.id, s.review_shop_id, "content.approve", s.id);
    });
    notifyPublished();
    return;
  }

  if (head.kind === "video") {
    await withTransaction(async (c) => {
      const s = await lockPending(c, submissionId);
      const { rows } = await c.query<{ storage_key: string }>(
        `SELECT storage_key FROM media_objects WHERE submission_id = $1 AND role = 'original' AND deleted_at IS NULL`,
        [s.id],
      );
      if (!rows[0]) throw new ContentError("not_found");
      const stream = await getMediaStorage().open(rows[0].storage_key, { start: 0, end: 0 });
      if (!stream) throw new ContentError("not_found");
      await stream.cancel();
      await markReviewed(c, s.id, viewer.id, "approved", randomBytes(16).toString("base64url"));
      await audit(c, viewer.id, s.review_shop_id, "content.approve", s.id);
    });
    notifyPublished();
    return;
  }

  // photo / diary：先在事务外生成并写入派生图，再在事务里转 approved 并登记；失败则删掉刚写的文件
  const storage = getMediaStorage();
  const [master] = await query<{ storage_key: string }>(
    `SELECT storage_key FROM media_objects WHERE submission_id = $1 AND role = 'original' AND deleted_at IS NULL`,
    [submissionId],
  );
  const masterBytes = master ? await storage.get(master.storage_key) : null;
  if (!masterBytes) throw new ContentError("not_found");
  const derivatives = await makeDerivatives(masterBytes);
  const token = randomBytes(16).toString("base64url");
  const written: string[] = [];
  try {
    for (const d of derivatives) {
      const key = `public/${token}/${d.variant}.webp`;
      await storage.put(key, d.image.bytes);
      written.push(key);
    }
    await withTransaction(async (c) => {
      const s = await lockPending(c, submissionId);
      await markReviewed(c, s.id, viewer.id, "approved", token);
      for (const d of derivatives) {
        await c.query(
          `INSERT INTO media_objects (submission_id, role, variant, storage_key, visibility, mime, bytes, width, height, sha256)
           VALUES ($1, 'derivative', $2, $3, 'public', 'image/webp', $4, $5, $6, $7)`,
          [s.id, d.variant, `public/${token}/${d.variant}.webp`, d.image.bytes.length, d.image.width, d.image.height, d.image.sha256],
        );
      }
      await audit(c, viewer.id, s.review_shop_id, "content.approve", s.id);
    });
  } catch (err) {
    await Promise.all(written.map((k) => storage.delete(k).catch(() => {})));
    throw err;
  }
  notifyPublished();
}

export async function rejectSubmission(viewer: SessionUser, submissionId: string, reason: string): Promise<void> {
  const why = reason.trim().slice(0, 500);
  if (!why) throw new ContentError("reason_required");
  await reviewableHead(viewer, submissionId);
  await withTransaction(async (c) => {
    const s = await lockPending(c, submissionId);
    await c.query(
      `UPDATE content_submissions SET status = 'rejected', reject_reason = $2, reviewed_by = $3, reviewed_at = clock_timestamp()
        WHERE id = $1`,
      [s.id, why, viewer.id],
    );
    await audit(c, viewer.id, s.review_shop_id, "content.reject", s.id);
  });
  await purgeFiles(submissionId);
}

/** 下架：清空令牌并标记文件作废，提交后删除物理文件。 */
export async function takeDownSubmission(viewer: SessionUser, submissionId: string, reason: string): Promise<void> {
  const why = reason.trim().slice(0, 500);
  if (!why) throw new ContentError("reason_required");
  await reviewableHead(viewer, submissionId);
  await withTransaction(async (c) => {
    const s = await lockSubmission(c, submissionId);
    if (!s) throw new ContentError("not_found");
    if (s.status !== "approved" || s.kind === "profile") throw new ContentError("not_withdrawable");
    await c.query(
      `UPDATE content_submissions
          SET status = 'taken_down', public_key = NULL, taken_down_by = $2, taken_down_at = clock_timestamp(), taken_down_reason = $3
        WHERE id = $1`,
      [s.id, viewer.id, why],
    );
    await audit(c, viewer.id, s.review_shop_id, "content.take_down", s.id);
  });
  await purgeFiles(submissionId);
}

// ───────────────────────── 媒体读取（路由用） ─────────────────────────

export const PUBLIC_VARIANTS: readonly DerivativeVariant[] = ["w320", "w640", "w1280"];

export function publicMediaUrl(token: string, variant: DerivativeVariant): string {
  return `/media/p/${token}/${variant}.webp`;
}

export function privateMediaUrl(submissionId: string): string {
  return `/media/private/${submissionId}`;
}

/** 公开派生图：每次查库，只给「投稿 approved + 文件未作废」的 */
export async function getPublicMedia(token: string, variant: string, memberId?: string): Promise<{ bytes: Buffer; mime: string; isDiary: boolean } | null> {
  if (!/^[A-Za-z0-9_-]{22}$/.test(token) || !(PUBLIC_VARIANTS as readonly string[]).includes(variant)) return null;
  const site = await getSiteShop();
  const [row] = await query<{ storage_key: string; mime: string; is_diary: boolean }>(
    `SELECT m.storage_key, m.mime, s.kind = 'diary' AS is_diary FROM content_submissions s
       JOIN media_objects m ON m.submission_id = s.id AND m.role = 'derivative' AND m.deleted_at IS NULL AND m.variant = $2
       JOIN casts c ON c.id = s.cast_id
       JOIN shops sh ON sh.id = c.home_shop_id
      WHERE s.public_key = $1 AND s.status = 'approved'
        AND (s.kind = 'photo' OR (s.kind = 'diary' AND c.status = 'active' AND c.profile_public
             AND ${siteCastCondition("c", "sh", "$4")} AND ${diaryAudienceSql("$3")}))`,
    [token, variant, memberId ?? null, site?.id ?? null],
  );
  if (!row) return null;
  const bytes = await getMediaStorage().get(row.storage_key);
  return bytes ? { bytes, mime: row.mime, isDiary: row.is_diary } : null;
}

/** 私有母版：只给本人（待审/公开中）与该投稿的审核人 */
export async function findPrivateMedia(viewer: SessionUser, submissionId: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(submissionId)) return null;
  const [row] = await query<{ storage_key: string; mime: string; bytes: number; cast_id: string; review_shop_id: string; corporation_id: string }>(
    `SELECT m.storage_key, m.mime, m.bytes, s.cast_id, s.review_shop_id, sh.corporation_id
       FROM content_submissions s
       JOIN shops sh ON sh.id = s.review_shop_id
       JOIN media_objects m ON m.submission_id = s.id AND m.role = 'original' AND m.deleted_at IS NULL
      WHERE s.id = $1 AND s.status IN ('pending', 'approved')`,
    [submissionId],
  );
  if (!row) return null;
  const isOwner = viewer.castId === row.cast_id && viewer.roles.some((g) => g.role === "cast");
  if (!isOwner && !canReview(viewer, { id: row.review_shop_id, corporationId: row.corporation_id })) return null;
  return row;
}

export async function getPrivateMedia(viewer: SessionUser, submissionId: string) {
  const row = await findPrivateMedia(viewer, submissionId);
  if (!row) return null;
  const bytes = await getMediaStorage().get(row.storage_key);
  return bytes ? { bytes, mime: row.mime } : null;
}

function publicVideoUrl(token: string): string {
  return `/media/p/${token}/video`;
}

const PUBLIC_VIDEO_FROM = `FROM content_submissions s
  JOIN casts c ON c.id = s.cast_id
  JOIN media_objects m ON m.submission_id = s.id AND m.role = 'original' AND m.deleted_at IS NULL
  WHERE s.kind = 'video' AND s.status = 'approved' AND s.public_key IS NOT NULL
    AND c.status = 'active' AND c.profile_public`;

export async function findPublicVideo(token: string) {
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) return null;
  const [row] = await query<{ storage_key: string; mime: string; bytes: number }>(
    `SELECT m.storage_key, m.mime, m.bytes ${PUBLIC_VIDEO_FROM} AND s.public_key = $1`,
    [token],
  );
  return row ?? null;
}

export async function getPublicCastVideos(castId: string) {
  const rows = await query<{ id: string; public_key: string }>(
    `SELECT s.id, s.public_key ${PUBLIC_VIDEO_FROM} AND s.cast_id = $1 ORDER BY s.sort, s.reviewed_at, s.id`,
    [castId],
  );
  return rows.map((row) => ({ id: row.id, src: publicVideoUrl(row.public_key) }));
}

export type SitemapVideo = {
  castId: string;
  stageName: string;
  shopName: string;
  publicKey: string;
  durationMs: number | null;
  reviewedAt: Date | null;
};

/** sitemap 视频扩展用（SEO 审计 2026-12-13）：全部公开中视频，公开条件与 getPublicCastVideos 一致，另要求所属店公开 */
export async function listSitemapVideos(): Promise<SitemapVideo[]> {
  const site = await getSiteShop();
  return query<SitemapVideo>(
    `SELECT s.cast_id AS "castId", c.stage_name AS "stageName", sh.name AS "shopName",
            s.public_key AS "publicKey", m.duration_ms AS "durationMs", s.reviewed_at AS "reviewedAt"
       FROM content_submissions s
       JOIN casts c ON c.id = s.cast_id
       JOIN shops sh ON sh.id = c.home_shop_id AND ${siteCastCondition("c", "sh", "$1")}
       JOIN media_objects m ON m.submission_id = s.id AND m.role = 'original' AND m.deleted_at IS NULL
      WHERE s.kind = 'video' AND s.status = 'approved' AND s.public_key IS NOT NULL
        AND c.status = 'active' AND c.profile_public
      ORDER BY s.cast_id, s.sort, s.reviewed_at, s.id`,
    [site?.id ?? null],
  );
}

export type PublicCastPhoto = {
  id: string;
  caption: string | null;
  src: string;
  srcSet: string;
  width: number;
  height: number;
};

type PublicCastPhotoRow = {
  submission_id: string;
  public_key: string;
  caption: string | null;
  variants: Record<string, { w: number; h: number }>;
};

const PUBLIC_PHOTO_FROM = `FROM public_cast_photos p JOIN casts c ON c.id = p.cast_id
      WHERE c.status = 'active' AND c.profile_public`;
const PUBLIC_PHOTO_ORDER = "p.sort, p.reviewed_at, p.submission_id";

function toPublicCastPhoto(row: PublicCastPhotoRow): PublicCastPhoto {
  const present = PUBLIC_VARIANTS.filter((v) => row.variants[v]);
  const main = row.variants.w640 ?? row.variants[present[present.length - 1]];
  return {
    id: row.submission_id,
    caption: row.caption,
    src: publicMediaUrl(row.public_key, "w640"),
    srcSet: present.map((v) => `${publicMediaUrl(row.public_key, v)} ${row.variants[v].w}w`).join(", "),
    width: main.w,
    height: main.h,
  };
}

/** 客人端个人页：公开中的照片（排序：sort → 审核通过时间） */
export async function getPublicCastPhotos(castId: string): Promise<PublicCastPhoto[]> {
  const rows = await query<PublicCastPhotoRow>(
    `SELECT p.submission_id, p.public_key, p.caption, p.variants
       ${PUBLIC_PHOTO_FROM} AND p.cast_id = $1
      ORDER BY ${PUBLIC_PHOTO_ORDER}`,
    [castId],
  );
  return rows.map(toPublicCastPhoto);
}

export async function getCastPrimaryPhotos(castIds: string[]): Promise<Map<string, PublicCastPhoto>> {
  if (castIds.length === 0) return new Map();
  const rows = await query<PublicCastPhotoRow & { cast_id: string }>(
    `SELECT DISTINCT ON (p.cast_id) p.cast_id, p.submission_id, p.public_key, p.caption, p.variants
       ${PUBLIC_PHOTO_FROM} AND p.cast_id = ANY($1::uuid[])
      ORDER BY p.cast_id, ${PUBLIC_PHOTO_ORDER}`,
    [castIds],
  );
  return new Map(rows.map((row) => [row.cast_id, toPublicCastPhoto(row)]));
}

// ───────────────────────── 清理 ─────────────────────────

/** 删除已作废媒体的物理文件（作废标记由数据库触发器在状态变化时写入） */
async function purgeFiles(submissionId: string): Promise<void> {
  const rows = await query<{ storage_key: string }>(
    `SELECT storage_key FROM media_objects WHERE submission_id = $1 AND deleted_at IS NOT NULL`,
    [submissionId],
  );
  const storage = getMediaStorage();
  await Promise.all(rows.map((r) => storage.delete(r.storage_key).catch(() => {})));
}

/**
 * 兜底清扫：存储里凡是没有「未作废」媒体行对应的文件都删掉（作废后没删成的、上传后事务没提交的）。
 * graceMs 内新写的文件跳过，避免误删正在上传/审核中的文件。定时执行（scripts/media-sweep.ts）。
 */
export async function sweepMedia(graceMs = 60 * 60 * 1000, now = new Date()): Promise<{ scanned: number; deleted: string[] }> {
  const storage = getMediaStorage();
  const files = await storage.list();
  const live = new Set(
    (await query<{ storage_key: string }>(`SELECT storage_key FROM media_objects WHERE deleted_at IS NULL`)).map((r) => r.storage_key),
  );
  const deleted: string[] = [];
  for (const f of files) {
    if (live.has(f.key)) continue;
    if (now.getTime() - f.modifiedAt.getTime() < graceMs) continue;
    await storage.delete(f.key);
    deleted.push(f.key);
  }
  return { scanned: files.length, deleted };
}

// ───────────────────────── 内部 ─────────────────────────

type SubmissionRow = {
  id: string;
  cast_id: string;
  review_shop_id: string;
  kind: SubmissionKind;
  payload: Record<string, unknown>;
  status: SubmissionStatus;
  public_key: string | null;
  original_key: string | null;
  submitted_at: Date;
  consent_at: Date;
  reviewed_at: Date | null;
  reject_reason: string | null;
  taken_down_reason: string | null;
};

const SUBMISSION_COLS = `s.id, s.cast_id, s.review_shop_id, s.kind, s.payload, s.status, s.public_key, s.original_key, s.submitted_at,
  s.consent_at, s.reviewed_at, s.reject_reason, s.taken_down_reason`;

async function lockSubmission(c: PoolClient, id: string): Promise<SubmissionRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await c.query<SubmissionRow>(`SELECT ${SUBMISSION_COLS} FROM content_submissions s WHERE s.id = $1 FOR UPDATE`, [id]);
  return rows[0] ?? null;
}

async function lockPending(c: PoolClient, id: string): Promise<SubmissionRow> {
  const s = await lockSubmission(c, id);
  if (!s) throw new ContentError("not_found");
  if (s.status !== "pending") throw new ContentError("not_pending");
  return s;
}

/** 审核人校验：对方店不可审时一律当作不存在 */
async function reviewableHead(
  viewer: SessionUser,
  id: string,
): Promise<{ kind: SubmissionKind; original_key: string | null; cast_id: string; audience: string | null }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ContentError("not_found");
  const [row] = await query<{
    kind: SubmissionKind;
    original_key: string | null;
    review_shop_id: string;
    corporation_id: string;
    cast_id: string;
    audience: string | null;
  }>(
    `SELECT s.kind, s.original_key, s.review_shop_id, sh.corporation_id, s.cast_id,
            s.payload ->> 'audience' AS audience
       FROM content_submissions s JOIN shops sh ON sh.id = s.review_shop_id
      WHERE s.id = $1`,
    [id],
  );
  if (!row || !canReview(viewer, { id: row.review_shop_id, corporationId: row.corporation_id })) {
    throw new ContentError("not_found");
  }
  return row;
}

async function markReviewed(
  c: PoolClient,
  id: string,
  reviewerId: string,
  status: "approved",
  publicKey: string | null = null,
): Promise<void> {
  await c.query(
    `UPDATE content_submissions SET status = $2, reviewed_by = $3, reviewed_at = clock_timestamp(), public_key = $4 WHERE id = $1`,
    [id, status, reviewerId, publicKey],
  );
}

async function audit(c: PoolClient, actorId: string, shopId: string, action: string, submissionId: string): Promise<void> {
  await c.query(
    `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id) VALUES ($1, $2, $3, 'content_submission', $4)`,
    [actorId, shopId, action, submissionId],
  );
}
