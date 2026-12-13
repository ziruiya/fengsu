import type { SessionUser } from "../authz";
import { getPool, withTransaction } from "../db";
import { isUuid } from "./ledger";
import { audit, formReader, inRange, isHq, MasterError } from "./master-common";

export type PlayItem = {
  id: string;
  name: string;
  name_zh: string | null;
  sort: number;
  active: boolean;
};

export async function listPlayItems(user: SessionUser): Promise<PlayItem[]> {
  if (!isHq(user)) throw new MasterError("forbidden");
  const { rows } = await getPool().query<PlayItem>(
    "SELECT id, name, name_zh, sort, active FROM play_items WHERE corporation_id = $1 ORDER BY sort, name, id",
    [user.corporationId],
  );
  return rows;
}

export async function savePlayItem(user: SessionUser, form: FormData): Promise<void> {
  if (!isHq(user)) throw new MasterError("forbidden");
  const reader = formReader(form);
  const id = reader.str("playItemId");
  if (id && !isUuid(id)) throw new MasterError("not_found");
  const name = reader.req("name", "name", 200);
  const nameZh = reader.zh("name_zh", 200);
  const sort = reader.reqInt("sort");
  inRange(sort, -9999, 9999, "sort");
  const active = reader.bool("active");

  await withTransaction(async (c) => {
    const values = [user.corporationId, name, nameZh, sort, active];
    const result = id
      ? await c.query<{ id: string }>(
          `UPDATE play_items SET name = $2, name_zh = $3, sort = $4, active = $5
            WHERE corporation_id = $1 AND id = $6 RETURNING id`,
          [...values, id],
        )
      : await c.query<{ id: string }>(
          "INSERT INTO play_items (corporation_id, name, name_zh, sort, active) VALUES ($1,$2,$3,$4,$5) RETURNING id",
          values,
        );
    if (!result.rows[0]) throw new MasterError("not_found");
    await audit(c, user, {
      shopId: null,
      action: id ? "play_item.update" : "play_item.create",
      targetType: "play_item",
      targetId: result.rows[0].id,
      detail: { name, nameZh, sort, active },
    });
  });
}
