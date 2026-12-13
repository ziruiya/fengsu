import type { PoolClient } from "pg";
import { query, withTransaction } from "../db";
import type { SessionUser } from "../authz";
import { addCastContract } from "../dispatch/settlement";
import type { LineKind } from "../pricing/engine";
import { isUuid } from "./ledger";
import { MasterError, audit, diff, inRange, invalid, isHq } from "./master-common";

/**
 * 女孩档案（计划书 §15：一人一身份，所属店只是属性）与本人合同（バック口径）。
 * 权限与特別指名料相同：所属店店长或本部可录入/修改；受入店（応援先）的店长看不到这里。
 * 实名（legal_name）只出现在这个画面。转所属店：本部，或同时管两家店的店长；触发器写 cast_home_shop_history。
 * 合同只追加：新版本从 effective_from 起对之后开始的服务生效，已结算的单不受影响。
 */

/** 合同可设バック的明细种类（与 cast_contract_rules 的 CHECK 同序） */
export const LINE_KINDS: readonly LineKind[] = [
  "course",
  "nomination",
  "cast_fee",
  "time_surcharge",
  "option",
  "extension",
  "area_fee",
  "admission_fee",
];

type CastRef = { homeShopId: string; corporationId: string };

export function canEditCast(u: SessionUser, cast: CastRef): boolean {
  if (cast.corporationId !== u.corporationId) return false;
  if (isHq(u)) return true;
  return u.roles.some((g) => g.role === "manager" && g.shopId === cast.homeShopId);
}

const managesShop = (u: SessionUser, shopId: string) =>
  isHq(u) || u.roles.some((g) => g.role === "manager" && g.shopId === shopId);

// ───────────────────────── 读取 ─────────────────────────

export type CastListRow = {
  id: string;
  stage_name: string;
  age: number;
  status: "active" | "retired";
  profile_public: boolean;
  sort: number;
  login_id: string | null;
  login_active: boolean | null;
  contract_version: number | null;
};

/** 某店所属女孩一览（含已退店） */
export async function listShopCasts(u: SessionUser, shopId: string): Promise<CastListRow[] | null> {
  if (!isUuid(shopId) || !canEditCast(u, { homeShopId: shopId, corporationId: u.corporationId })) return null;
  return query<CastListRow>(
    `SELECT c.id, c.stage_name, c.age, c.status, c.profile_public, c.sort, us.login_id, us.active AS login_active,
            (SELECT max(version) FROM cast_contracts k WHERE k.cast_id = c.id) AS contract_version
       FROM casts c LEFT JOIN users us ON us.cast_id = c.id
      WHERE c.home_shop_id = $1 AND c.corporation_id = $2
      ORDER BY c.status, c.sort, c.stage_name`,
    [shopId, u.corporationId],
  );
}

export type CastProfile = {
  legal_name: string;
  stage_name: string;
  age: number;
  height_cm: number | null;
  bust_cm: number | null;
  cup: string | null;
  waist_cm: number | null;
  hip_cm: number | null;
  catch_copy: string | null;
  catch_copy_zh: string | null;
  shop_comment: string | null;
  shop_comment_zh: string | null;
  appeal_comment: string | null;
  appeal_comment_zh: string | null;
  profile_public: boolean;
  status: "active" | "retired";
  sort: number;
  is_pickup: boolean;
  pickup_sort: number;
};
const PROFILE_COLS = [
  "legal_name",
  "stage_name",
  "age",
  "height_cm",
  "bust_cm",
  "cup",
  "waist_cm",
  "hip_cm",
  "catch_copy",
  "catch_copy_zh",
  "shop_comment",
  "shop_comment_zh",
  "appeal_comment",
  "appeal_comment_zh",
  "profile_public",
  "status",
  "sort",
  "is_pickup",
  "pickup_sort",
] as const satisfies readonly (keyof CastProfile)[];

export type ContractView = {
  id: string;
  version: number;
  effective_from: Date;
  note: string | null;
  created_by_name: string | null;
  /** 现在生效中的那一版 */
  current: boolean;
  rules: { line_kind: LineKind; rate_bp: number; fixed_yen: number }[];
};

export type CastMaster = {
  id: string;
  homeShopId: string;
  profile: CastProfile;
  contracts: ContractView[];
  login: { userId: string; loginId: string; active: boolean } | null;
  homeHistory: { from_shop_id: string; to_shop_id: string; changed_at: Date; changed_by_name: string | null }[];
};

/** 女孩档案。shopId＝画面所在店：必须是她的所属店（别店的 id 一律 null → 404）。 */
export async function getCastMaster(u: SessionUser, shopId: string, castId: string): Promise<CastMaster | null> {
  if (!isUuid(shopId) || !isUuid(castId)) return null;
  const [c] = await query<CastProfile & { id: string; home_shop_id: string; corporation_id: string }>(
    `SELECT id, home_shop_id, corporation_id, ${PROFILE_COLS.join(", ")} FROM casts WHERE id = $1 AND home_shop_id = $2 AND corporation_id = $3`,
    [castId, shopId, u.corporationId],
  );
  if (!c || !canEditCast(u, { homeShopId: c.home_shop_id, corporationId: c.corporation_id })) return null;
  const contracts = await query<ContractView>(
    `SELECT k.id, k.version, k.effective_from, k.note, cu.display_name AS created_by_name,
            coalesce(k.id = (SELECT k2.id FROM cast_contracts k2 WHERE k2.cast_id = k.cast_id AND k2.effective_from <= now()
                              ORDER BY k2.effective_from DESC, k2.version DESC LIMIT 1), false) AS current,
            coalesce((SELECT json_agg(json_build_object('line_kind', r.line_kind, 'rate_bp', r.rate_bp, 'fixed_yen', r.fixed_yen)
                                      ORDER BY r.line_kind)
                        FROM cast_contract_rules r WHERE r.contract_id = k.id), '[]') AS rules
       FROM cast_contracts k LEFT JOIN users cu ON cu.id = k.created_by
      WHERE k.cast_id = $1 ORDER BY k.version DESC`,
    [castId],
  );
  const [login] = await query<{ userId: string; loginId: string; active: boolean }>(
    `SELECT id AS "userId", login_id AS "loginId", active FROM users WHERE cast_id = $1`,
    [castId],
  );
  const homeHistory = await query<CastMaster["homeHistory"][number]>(
    `SELECT h.from_shop_id, h.to_shop_id, h.changed_at, us.display_name AS changed_by_name
       FROM cast_home_shop_history h LEFT JOIN users us ON us.id = h.changed_by
      WHERE h.cast_id = $1 ORDER BY h.changed_at DESC`,
    [castId],
  );
  const profile = Object.fromEntries(PROFILE_COLS.map((k) => [k, c[k]])) as CastProfile;
  return { id: c.id, homeShopId: c.home_shop_id, profile, contracts, login: login ?? null, homeHistory };
}

// ───────────────────────── 写入 ─────────────────────────

const size = (v: number | null, min: number, max: number) => inRange(v, min, max, "size");

function checkProfile(p: CastProfile): void {
  if (!p.legal_name || p.legal_name.length > 60) throw invalid("legal_name");
  if (!p.stage_name || p.stage_name.length > 30) throw invalid("stage_name");
  inRange(p.age, 18, 99, "age");
  size(p.height_cm, 120, 200);
  size(p.bust_cm, 60, 130);
  size(p.waist_cm, 40, 100);
  size(p.hip_cm, 60, 130);
  if (p.cup !== null && !/^[A-K]$/.test(p.cup)) throw invalid("cup");
  if (p.status !== "active" && p.status !== "retired") throw invalid("input");
  inRange(p.sort, -9999, 9999, "sort");
}

async function lockCast(c: PoolClient, u: SessionUser, castId: string) {
  if (!isUuid(castId)) throw new MasterError("not_found");
  const { rows } = await c.query(`SELECT * FROM casts WHERE id = $1 AND corporation_id = $2 FOR UPDATE`, [
    castId,
    u.corporationId,
  ]);
  const row = rows[0];
  if (!row) throw new MasterError("not_found");
  if (!canEditCast(u, { homeShopId: row.home_shop_id, corporationId: row.corporation_id })) throw new MasterError("forbidden");
  return row as Record<string, unknown> & { home_shop_id: string; stage_name: string };
}

/** 新登录女孩（所属店＝homeShopId）。返回 cast id。 */
export async function createCast(u: SessionUser, homeShopId: string, p: CastProfile): Promise<string> {
  checkProfile(p);
  if (!isUuid(homeShopId)) throw new MasterError("not_found");
  if (!canEditCast(u, { homeShopId, corporationId: u.corporationId })) throw new MasterError("forbidden");
  return withTransaction(async (c) => {
    const shop = await c.query(`SELECT 1 FROM shops WHERE id = $1 AND corporation_id = $2`, [homeShopId, u.corporationId]);
    if (!shop.rowCount) throw new MasterError("not_found");
    const cols = ["corporation_id", "home_shop_id", ...PROFILE_COLS];
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO casts (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
      [u.corporationId, homeShopId, ...PROFILE_COLS.map((k) => p[k])],
    );
    const id = rows[0].id;
    // 审计里不留实名
    await audit(c, u, {
      shopId: homeShopId,
      action: "master.cast_create",
      targetType: "cast",
      targetId: id,
      detail: { stage_name: p.stage_name },
    });
    return id;
  });
}

/** 改档案（不含所属店）。改为退店时，她还有未完结的预约 → invalid.retire_has_bookings。 */
export async function updateCastProfile(u: SessionUser, castId: string, p: CastProfile): Promise<void> {
  checkProfile(p);
  await withTransaction(async (c) => {
    const before = await lockCast(c, u, castId);
    if (p.status === "retired" && before.status !== "retired") {
      const open = await c.query(
        `SELECT 1 FROM bookings WHERE cast_id = $1
            AND status IN ('hold_awaiting_call','calling','confirmed','dispatched','in_service') LIMIT 1`,
        [castId],
      );
      if (open.rowCount) throw invalid("retire_has_bookings");
    }
    await c.query(
      `UPDATE casts SET ${PROFILE_COLS.map((k, i) => `${k} = $${i + 1}`).join(", ")} WHERE id = $${PROFILE_COLS.length + 1}`,
      [...PROFILE_COLS.map((k) => p[k]), castId],
    );
    const changes = diff(before, p);
    if (changes.legal_name) changes.legal_name = ["***", "***"];
    await audit(c, u, {
      shopId: before.home_shop_id,
      action: "master.cast_update",
      targetType: "cast",
      targetId: castId,
      detail: changes,
    });
  });
}

/** 转所属店。本部，或同时是转出店与转入店店长的人。返回新所属店 id。 */
export async function transferCast(u: SessionUser, castId: string, toShopId: string): Promise<string> {
  if (!isUuid(toShopId)) throw new MasterError("not_found");
  return withTransaction(async (c) => {
    const before = await lockCast(c, u, castId);
    if (before.home_shop_id === toShopId) throw invalid("same_shop");
    if (!managesShop(u, toShopId)) throw new MasterError("forbidden");
    const shop = await c.query(`SELECT 1 FROM shops WHERE id = $1 AND corporation_id = $2`, [toShopId, u.corporationId]);
    if (!shop.rowCount) throw new MasterError("not_found");
    // 触发器 casts_home_shop_audit 用 fs_actor_id() 记操作者
    await c.query(`SELECT set_config('fengsu.actor_id', $1, true)`, [u.id]);
    await c.query(`UPDATE casts SET home_shop_id = $1 WHERE id = $2`, [toShopId, castId]);
    const detail = { from: before.home_shop_id, to: toShopId };
    await audit(c, u, {
      shopId: before.home_shop_id,
      action: "master.cast_transfer",
      targetType: "cast",
      targetId: castId,
      detail,
    });
    await audit(c, u, { shopId: toShopId, action: "master.cast_transfer", targetType: "cast", targetId: castId, detail });
    return toShopId;
  });
}

export type ContractInput = {
  effectiveFrom: Date;
  note: string | null;
  /** 各明细种类的バック：比例（基点，10000 = 100%）＋固定额。两者都是 0 的种类不写。 */
  rules: { lineKind: LineKind; rateBp: number; fixedYen: number }[];
};

/** 追加合同新版本。生效时刻不能早于现在（防止改写已开始的服务的口径）。返回合同 id。 */
export async function addContract(u: SessionUser, castId: string, input: ContractInput, now = new Date()): Promise<string> {
  if (Number.isNaN(input.effectiveFrom.getTime()) || input.effectiveFrom.getTime() < now.getTime() - 5 * 60_000)
    throw invalid("contract_past");
  if (input.note !== null && input.note.length > 500) throw invalid("note");
  const seen = new Set<string>();
  for (const r of input.rules) {
    if (!LINE_KINDS.includes(r.lineKind) || seen.has(r.lineKind)) throw invalid("input");
    seen.add(r.lineKind);
    inRange(r.rateBp, 0, 10000, "rate");
    inRange(r.fixedYen, 0, 1_000_000, "fixed");
  }
  const rules = input.rules.filter((r) => r.rateBp > 0 || r.fixedYen > 0);
  if (rules.length === 0) throw invalid("contract_empty");
  return withTransaction(async (c) => {
    const before = await lockCast(c, u, castId);
    const id = await addCastContract(c, castId, input.effectiveFrom, rules, { note: input.note, createdBy: u.id });
    await audit(c, u, {
      shopId: before.home_shop_id,
      action: "master.contract_add",
      targetType: "cast",
      targetId: castId,
      detail: { contract_id: id, effective_from: input.effectiveFrom.toISOString(), rules },
    });
    return id;
  });
}

export const canTransferTo = managesShop;
