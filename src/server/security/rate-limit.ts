import "server-only";
import { createHash } from "node:crypto";
import { query } from "../db";

/**
 * 通用限流（表 rate_limit_hits，0013）。key 先做 SHA-256，登录名和 IP 不落明文。
 * 用法：先 isLimited() 判断，失败/提交后 recordHit() 记一次。
 */
export type RateLimitRule = { bucket: string; max: number; windowSeconds: number };

export const RATE_LIMITS = {
  /** 同一登录名：15 分钟内失败 5 次即暂停 */
  loginPerAccount: { bucket: "login_account", max: 5, windowSeconds: 15 * 60 },
  /** 同一来源 IP：15 分钟内失败 30 次即暂停（防撞库换账号试） */
  loginPerClient: { bucket: "login_client", max: 30, windowSeconds: 15 * 60 },
  /** 客人端网上预约：同一来源 IP 1 小时最多提交 10 件 */
  bookingPerClient: { bucket: "booking_client", max: 10, windowSeconds: 60 * 60 },
  waitlistPerClient: { bucket: "waitlist_client", max: 15, windowSeconds: 60 * 60 },
} satisfies Record<string, RateLimitRule>;

/** 同一电话号码同时有效的网上仮予約上限（防止一个号码占满时间表） */
export const MAX_OPEN_WEB_HOLDS_PER_PHONE = 2;

export const limitKey = (bucket: string, raw: string) => createHash("sha256").update(`fengsu:${bucket}:${raw}`).digest();

export async function isLimited(rule: RateLimitRule, raw: string | null): Promise<boolean> {
  if (raw === null) return false;
  const [r] = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM rate_limit_hits
      WHERE bucket = $1 AND key = $2 AND at > clock_timestamp() - make_interval(secs => $3)`,
    [rule.bucket, limitKey(rule.bucket, raw), rule.windowSeconds],
  );
  return r.n >= rule.max;
}

export async function recordHit(rule: RateLimitRule, raw: string | null): Promise<void> {
  if (raw === null) return;
  await query(`INSERT INTO rate_limit_hits (bucket, key) VALUES ($1, $2)`, [rule.bucket, limitKey(rule.bucket, raw)]);
  if (Math.random() < 0.02) await query(`DELETE FROM rate_limit_hits WHERE at < clock_timestamp() - interval '2 days'`);
}

export async function clearHits(rule: RateLimitRule, raw: string): Promise<void> {
  await query(`DELETE FROM rate_limit_hits WHERE bucket = $1 AND key = $2`, [rule.bucket, limitKey(rule.bucket, raw)]);
}

/** 该电话号码当前仍有效的网上仮予約件数（待电话确认中） */
export async function countOpenWebHolds(phone: string): Promise<number> {
  const [r] = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM bookings
      WHERE customer_phone = $1 AND channel = 'web'
        AND (status = 'calling' OR (status = 'hold_awaiting_call' AND hold_expires_at > clock_timestamp()))`,
    [phone],
  );
  return r.n;
}
