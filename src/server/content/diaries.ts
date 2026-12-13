import "server-only";
import { query } from "../db";
import { publicCastSql } from "../site-shop";
import { diaryAudienceSql, type DiaryPayload } from "./diary-policy";
import { publicMediaUrl } from "./submissions";

export const DIARY_PAGE_SIZE = 10;

// 函数而不是常量：一店一站的条件来自运行时环境变量（SITE_SHOP_SLUG）
const publishedDiariesSql = () => `
  FROM content_submissions s
  JOIN casts c ON c.id = s.cast_id
  JOIN shops sh ON sh.id = c.home_shop_id
  WHERE s.kind = 'diary' AND s.status = 'approved'
    AND c.status = 'active' AND c.profile_public AND ${publicCastSql("c", "sh")}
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
  return query<DiarySummary>(
    `SELECT ${summary} ${publishedDiariesSql()}
       AND s.cast_id = ANY($2::uuid[]) AND ${diaryAudienceSql("$1")}
     ORDER BY s.reviewed_at DESC, s.id DESC LIMIT $3 OFFSET $4`,
    [memberId ?? null, castIds, limit, offset],
  );
}

export function listLatestDiaries(memberId: string | undefined, limit: number): Promise<DiarySummary[]> {
  return query<DiarySummary>(
    `SELECT ${summary} ${publishedDiariesSql()}
       AND ${diaryAudienceSql("$1")}
     ORDER BY s.reviewed_at DESC, s.id DESC LIMIT $2`,
    [memberId ?? null, limit],
  );
}

export async function getDiary(castId: string, id: string, memberId?: string) {
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (!uuid.test(castId) || !uuid.test(id)) return null;
  const [row] = await query<DiarySummary & Pick<DiaryPayload, "body" | "audience"> & { publicKey: string | null }>(
    `SELECT ${summary}, s.payload ->> 'body' AS body, s.payload ->> 'audience' AS audience,
            s.public_key AS "publicKey"
       ${publishedDiariesSql()}
       AND s.cast_id = $2 AND s.id = $3 AND ${diaryAudienceSql("$1")}`,
    [memberId ?? null, castId, id],
  );
  return row ? { ...row, imageUrl: row.publicKey ? publicMediaUrl(row.publicKey, "w640") : null } : null;
}

export function listSitemapDiaries() {
  return query<{ id: string; castId: string; publishedAt: Date }>(
    `SELECT s.id, s.cast_id AS "castId", s.reviewed_at AS "publishedAt"
       ${publishedDiariesSql()} AND s.payload ->> 'audience' = 'public'`,
  );
}

export function diaryPath(castId: string, id: string) {
  return `/girl/${castId}/diary/${id}`;
}

export function diaryPageIndex(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^\d{1,9}$/.test(value)) return 0;
  return Math.max(0, Number(value) - 1);
}
