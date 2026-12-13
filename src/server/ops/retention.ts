import { query, withTransaction } from "../db";
import { hasRole, type SessionUser } from "../authz";

/**
 * 个人信息保存期限（docs/operations.md §2）。规则在数据库（0015 的 retention_run），这里只是入口：
 *   - runRetention：定时任务调用（scripts/ops/retention.ts，每天一次）
 *   - getRetentionPolicy / updateRetentionPolicy：本部画面读写本法人的期限，修改写审计
 */

export type RetentionPolicy = { guestPiiDays: number; auditLogDays: number; lookupFailureDays: number; updatedAt: Date | null };

export type RetentionResult = {
  bookings_anonymized: number;
  lookup_failures_deleted: number;
  rate_limit_hits_deleted: number;
  sessions_deleted: number;
  audit_logs_deleted: number;
  as_of: string;
};

export async function runRetention(now?: Date): Promise<RetentionResult> {
  return withTransaction(async (c) => {
    const { rows } = await c.query<{ r: RetentionResult }>(
      now ? `SELECT retention_run($1) AS r` : `SELECT retention_run() AS r`,
      now ? [now] : [],
    );
    await c.query("DELETE FROM member_sessions WHERE expires_at < $1::timestamptz - interval '1 day'", [rows[0].r.as_of]);
    await c.query(
      `DELETE FROM booking_waitlist w USING shops s, effective_retention_policies p
        WHERE w.shop_id = s.id AND p.corporation_id = s.corporation_id
          AND w.starts_at < $1::timestamptz - make_interval(days => p.guest_pii_days)`, [rows[0].r.as_of],
    );
    return rows[0].r;
  });
}

export const canViewRetention = (u: SessionUser) => hasRole(u, ["hq", "finance"]);
export const canManageRetention = (u: SessionUser) => hasRole(u, ["hq"]);

export async function getRetentionPolicy(viewer: SessionUser): Promise<RetentionPolicy | null> {
  if (!canViewRetention(viewer)) return null;
  const [r] = await query<{ guest_pii_days: number; audit_log_days: number; lookup_failure_days: number; updated_at: Date | null }>(
    `SELECT guest_pii_days, audit_log_days, lookup_failure_days, updated_at FROM effective_retention_policies WHERE corporation_id = $1`,
    [viewer.corporationId],
  );
  return { guestPiiDays: r.guest_pii_days, auditLogDays: r.audit_log_days, lookupFailureDays: r.lookup_failure_days, updatedAt: r.updated_at };
}

export const RETENTION_LIMITS = {
  guestPiiDays: [30, 3650],
  auditLogDays: [365, 3650],
  lookupFailureDays: [1, 365],
} as const;

export type RetentionErrorCode = "forbidden" | "out_of_range";

export class RetentionError extends Error {
  constructor(readonly code: RetentionErrorCode) {
    super(code);
    this.name = "RetentionError";
  }
}

export async function updateRetentionPolicy(
  viewer: SessionUser,
  p: { guestPiiDays: number; auditLogDays: number; lookupFailureDays: number },
): Promise<void> {
  if (!canManageRetention(viewer)) throw new RetentionError("forbidden");
  for (const [k, [lo, hi]] of Object.entries(RETENTION_LIMITS)) {
    const v = p[k as keyof typeof p];
    if (!Number.isInteger(v) || v < lo || v > hi) throw new RetentionError("out_of_range");
  }
  await withTransaction(async (c) => {
    const { rows } = await c.query<{ before: unknown }>(
      `SELECT jsonb_build_object('guest_pii_days', guest_pii_days, 'audit_log_days', audit_log_days,
                                 'lookup_failure_days', lookup_failure_days) AS before
         FROM effective_retention_policies WHERE corporation_id = $1`,
      [viewer.corporationId],
    );
    await c.query(
      `INSERT INTO data_retention_policies (corporation_id, guest_pii_days, audit_log_days, lookup_failure_days, updated_by)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (corporation_id) DO UPDATE
         SET guest_pii_days = EXCLUDED.guest_pii_days, audit_log_days = EXCLUDED.audit_log_days,
             lookup_failure_days = EXCLUDED.lookup_failure_days, updated_by = EXCLUDED.updated_by, updated_at = clock_timestamp()`,
      [viewer.corporationId, p.guestPiiDays, p.auditLogDays, p.lookupFailureDays, viewer.id],
    );
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, detail)
       VALUES ($1, 'retention.policy_update', 'corporation', $2, $3)`,
      [
        viewer.id,
        viewer.corporationId,
        JSON.stringify({
          before: rows[0]?.before ?? null,
          after: { guest_pii_days: p.guestPiiDays, audit_log_days: p.auditLogDays, lookup_failure_days: p.lookupFailureDays },
        }),
      ],
    );
  });
}

/** 最近一次定期处理的结果（审计里的 retention.run） */
export async function getLastRetentionRun(viewer: SessionUser): Promise<{ at: Date; result: RetentionResult } | null> {
  if (!canViewRetention(viewer)) return null;
  const [r] = await query<{ at: Date; detail: RetentionResult }>(
    `SELECT at, detail FROM audit_logs WHERE action = 'retention.run' ORDER BY id DESC LIMIT 1`,
  );
  return r ? { at: r.at, result: r.detail } : null;
}
