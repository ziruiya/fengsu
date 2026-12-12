import type { PoolClient } from "pg";
import { hasRole, type SessionUser } from "../authz";

/**
 * 管理端主数据录入（店铺・エリア/駅・女孩档案・员工账号）的共用部分：错误码、审计、输入规整。
 *
 * 错误一律是码（画面按语言查 src/i18n/messages/master.ts）：
 *   forbidden / not_found / invalid.<字段> / dup.<对象> / in_use / self_lock
 * 数据库约束是最后一道防线：唯一键冲突、CHECK、外键引用也转成同一套码。
 */
export class MasterError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "MasterError";
  }
}

export const invalid = (field: string) => new MasterError(`invalid.${field}`);

/** 唯一约束名 → dup.<码> */
const UNIQUE: Record<string, string> = {
  shops_slug_key: "dup.slug",
  stations_slug_key: "dup.station_slug",
  casts_stage_name_key: "dup.stage_name",
  users_login_id_key: "dup.login",
  users_cast_person_id_key: "dup.cast_login",
  shop_dispatch_areas_shop_id_name_key: "dup.area",
  shop_stations_pkey: "dup.shop_station",
  user_roles_unique_idx: "dup.role",
  cast_contracts_cast_id_effective_from_key: "dup.contract_time",
  cast_contracts_cast_id_version_key: "dup.contract_time",
};

/** CHECK 约束名 → invalid.<字段>（没列出的归 invalid.input） */
const CHECKS: Record<string, string> = {
  shops_check: "hours",
  shops_check1: "address_required",
  shops_day_cutoff_hour_check: "cutoff",
  shops_slot_minutes_check: "slot",
  shops_slug_check: "slug",
  shops_area_slug_check: "slug",
  shops_genre_slug_check: "slug",
  stations_slug_check: "slug",
  booking_shop_settings_check: "call_order",
  casts_age_check: "age",
  casts_height_check: "size",
  casts_bust_cm_check: "size",
  casts_waist_cm_check: "size",
  casts_hip_cm_check: "size",
  casts_cup_check: "cup",
  shop_stations_walk_minutes_check: "walk",
  shop_travel_buffers_minutes_check: "buffer",
  corporations_cross_shop_travel_buffer_minutes_check: "buffer",
  cast_contract_rules_rate_bp_check: "rate",
};

/** 任意错误 → 画面用的码（?err=master.<码>）。不认识的错误照常抛出。 */
export function masterErrorCode(err: unknown): string {
  if (err instanceof MasterError) return err.code;
  const e = err as { code?: string; constraint?: string; message?: string };
  if (e?.code === "23505") return UNIQUE[e.constraint ?? ""] ?? "dup.other";
  if (e?.code === "23514") {
    const c = e.constraint ?? "";
    return `invalid.${CHECKS[c] ?? (c.endsWith("_zh_check") ? "zh_blank" : "input")}`;
  }
  if (e?.code === "23503") return "in_use";
  // 合同只追加 / 已被结算引用的合同不能改规则
  if (e?.code === "P0001" && /append-only|contract/.test(e.message ?? "")) return "invalid.contract_locked";
  throw err;
}

export async function audit(
  c: PoolClient,
  actor: SessionUser,
  entry: { shopId: string | null; action: string; targetType: string; targetId: string; detail?: Record<string, unknown> },
): Promise<void> {
  await c.query(
    `INSERT INTO audit_logs (actor_user_id, shop_id, action, target_type, target_id, detail)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [actor.id, entry.shopId, entry.action, entry.targetType, entry.targetId, JSON.stringify(entry.detail ?? {})],
  );
}

/** 只记变了的字段：{字段: [旧, 新]}。密码哈希等敏感列由调用方事先剔除。 */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {};
  for (const k of Object.keys(after)) {
    if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) out[k] = [before[k] ?? null, after[k] ?? null];
  }
  return out;
}

export const isHq = (u: SessionUser) => hasRole(u, ["hq"]);

// ───────────────────────── 输入规整（画面 FormData → 类型化输入） ─────────────────────────

/** FormData 读取器：字符串一律 trim；中文栏空提交 → null（docs/i18n.md §6：不存空串）。 */
export function formReader(f: FormData) {
  const str = (k: string) => {
    const v = f.get(k);
    return typeof v === "string" ? v.trim() : "";
  };
  return {
    str,
    /** 必填文本 */
    req(k: string, field = k, max = 200): string {
      const v = str(k);
      if (!v || v.length > max) throw invalid(field);
      return v;
    },
    /** 选填文本（空 → null） */
    opt(k: string, field = k, max = 2000): string | null {
      const v = str(k);
      if (v.length > max) throw invalid(field);
      return v || null;
    },
    /** 「中文（选填）」栏：空 → null */
    zh(k: string, max = 2000): string | null {
      const v = str(k);
      if (v.length > max) throw invalid("zh_long");
      return v || null;
    },
    bool: (k: string) => f.get(k) === "on" || f.get(k) === "1" || f.get(k) === "true",
    /** 整数（空 → null；非整数 → invalid.<field>） */
    int(k: string, field = k): number | null {
      const v = str(k);
      if (v === "") return null;
      if (!/^-?\d{1,7}$/.test(v)) throw invalid(field);
      return Number(v);
    },
    /** 必填整数 */
    reqInt(k: string, field = k): number {
      const v = str(k);
      if (!/^-?\d{1,7}$/.test(v)) throw invalid(field);
      return Number(v);
    },
  };
}

/** 整数范围检查（null 视为通过，由调用方决定是否必填） */
export function inRange(v: number | null, min: number, max: number, field: string): void {
  if (v !== null && (!Number.isInteger(v) || v < min || v > max)) throw invalid(field);
}
