import "server-only";
import { query } from "../db";
import { getSiteShop, siteCastCondition } from "../shops";
import { diaryAudienceSql, type DiaryPayload } from "./diary-policy";
import { publicMediaUrl } from "./submissions";

export const DIARY_PAGE_SIZE = 10;

// 本站 shop_id 占位符由调用方传入（单店化 B-3：按解析出的本站过滤，见 shops.ts getSiteShop）
const publishedDiariesSql = (sitePlaceholder: string) => `
  FROM content_submissions s
  JOIN casts c ON c.id = s.cast_id
  JOIN shops sh ON sh.id = c.home_shop_id
  WHERE s.kind = 'diary' AND s.status = 'approved'
    AND c.status = 'active' AND c.profile_public AND ${siteCastCondition("c", "sh", sitePlaceholder)}
`;

type DiarySummary = {
  id: string;
  castId: string;
  stageName: string;
  title: string;
  publishedAt: Date;
};

const summary = `s.id, s.cast_id AS "castId", c.stage_name AS "stageName",
  s.payload ->> 'title' AS title, s.reviewed_at AS "publishedAt"`;

export async function listDiaries(
  castIds: string[],
  memberId: string | undefined,
  limit: number,
  offset = 0,
): Promise<DiarySummary[]> {
  if (!castIds.length) return [];
  const site = await getSiteShop();
  return query<DiarySummary>(
    `SELECT ${summary} ${publishedDiariesSql("$5")}
       AND s.cast_id = ANY($2::uuid[]) AND ${diaryAudienceSql("$1")}
     ORDER BY s.reviewed_at DESC, s.id DESC LIMIT $3 OFFSET $4`,
    [memberId ?? null, castIds, limit, offset, site?.id ?? null],
  );
}

export async function listLatestDiaries(memberId: string | undefined, limit: number): Promise<DiarySummary[]> {
  const site = await getSiteShop();
  return query<DiarySummary>(
    `SELECT ${summary} ${publishedDiariesSql("$3")}
       AND ${diaryAudienceSql("$1")}
     ORDER BY s.reviewed_at DESC, s.id DESC LIMIT $2`,
    [memberId ?? null, limit, site?.id ?? null],
  );
}

export async function getDiary(castId: string, id: string, memberId?: string) {
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (!uuid.test(castId) || !uuid.test(id)) return null;
  const site = await getSiteShop();
  const [row] = await query<DiarySummary & Pick<DiaryPayload, "body" | "audience"> & { publicKey: string | null }>(
    `SELECT ${summary}, s.payload ->> 'body' AS body, s.payload ->> 'audience' AS audience,
            s.public_key AS "publicKey"
       ${publishedDiariesSql("$4")}
       AND s.cast_id = $2 AND s.id = $3 AND ${diaryAudienceSql("$1")}`,
    [memberId ?? null, castId, id, site?.id ?? null],
  );
  return row ? { ...row, imageUrl: row.publicKey ? publicMediaUrl(row.publicKey, "w640") : null } : null;
}

export async function listSitemapDiaries() {
  const site = await getSiteShop();
  return query<{ id: string; castId: string; publishedAt: Date }>(
    `SELECT s.id, s.cast_id AS "castId", s.reviewed_at AS "publishedAt"
       ${publishedDiariesSql("$1")} AND s.payload ->> 'audience' = 'public'`,
    [site?.id ?? null],
  );
}

export function diaryPath(castId: string, id: string) {
  return `/girl/${castId}/diary/${id}`;
}

export function diaryPageIndex(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^\d{1,9}$/.test(value)) return 0;
  return Math.max(0, Number(value) - 1);
}
