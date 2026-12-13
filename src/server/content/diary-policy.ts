import { z } from "zod";

export const diarySchema = z.object({
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(5000),
  audience: z.enum(["public", "favorites"]),
});

export type DiaryPayload = z.infer<typeof diarySchema>;

/** Shared by the diary pages and derivative route. SQL alias s is the submission. */
export function diaryAudienceSql(memberParam: "$1" | "$3") {
  return `(s.payload ->> 'audience' = 'public' OR (
    s.payload ->> 'audience' = 'favorites' AND EXISTS (
      SELECT 1 FROM member_favorites f WHERE f.cast_id = s.cast_id AND f.member_id = ${memberParam}
    )
  ))`;
}
