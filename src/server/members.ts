import { randomBytes } from "node:crypto";
import { getPool, query, withTransaction } from "./db";
import { hashPassword, verifyPassword } from "./password";
import { hashToken, SESSION_TTL_HOURS } from "./users";
import type { PoolClient } from "pg";
import { getSiteShop, siteCastCondition } from "./shops";

export type Member = { id: string; corporation_id: string; phone: string; name: string };

export async function memberCorporations() {
  const site = await getSiteShop();
  return query<{ id: string; name: string }>(
    `SELECT DISTINCT c.id, c.name FROM corporations c JOIN shops s ON s.corporation_id = c.id
      WHERE s.is_public AND s.id = $1::uuid ORDER BY c.name, c.id`,
    [site?.id ?? null],
  );
}

export async function memberRegistrationCorporations() {
  const site = await getSiteShop();
  return query<{ id: string; name: string; smsRequired: boolean }>(
    `SELECT c.id, c.name, e.sms_verification_required AS "smsRequired"
       FROM corporations c JOIN effective_member_settings e ON e.corporation_id = c.id
      WHERE EXISTS (SELECT 1 FROM shops s WHERE s.corporation_id = c.id AND s.is_public AND s.id = $1::uuid)
      ORDER BY c.name, c.id`,
    [site?.id ?? null],
  );
}

type SmsVerifier = (phone: string, code: string) => Promise<boolean>;

export async function registerMember(
  input: { corporationId: string; phone: string; name: string; password: string; smsCode: string },
  verifySms?: SmsVerifier,
): Promise<{ id: string } | "sms" | "invalid"> {
  const site = await getSiteShop();
  const [settings] = await query<{ sms_verification_required: boolean }>(
    `SELECT sms_verification_required FROM effective_member_settings e WHERE corporation_id = $1
      AND EXISTS (SELECT 1 FROM shops WHERE corporation_id = e.corporation_id AND is_public AND id = $2::uuid)`,
    [input.corporationId, site?.id ?? null],
  );
  if (!settings) return "invalid";
  const smsVerified = settings.sms_verification_required && !!(await verifySms?.(input.phone, input.smsCode));
  if (settings.sms_verification_required && !smsVerified) return "sms";
  const [m] = await query<{ id: string }>(
    `INSERT INTO members (corporation_id, phone, name, password_hash)
     SELECT corporation_id, $2, $3, $4 FROM effective_member_settings
      WHERE corporation_id = $1 AND (NOT sms_verification_required OR $5)
     ON CONFLICT (phone) DO NOTHING RETURNING id`,
    [input.corporationId, input.phone, input.name, await hashPassword(input.password), smsVerified],
  );
  return m ?? "invalid";
}

export async function authenticateMember(phone: string, password: string): Promise<string | null> {
  const [m] = await query<{ id: string; password_hash: string }>(
    "SELECT id, password_hash FROM members WHERE phone = $1", [phone],
  );
  const ok = await verifyPassword(password, m?.password_hash ?? "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
  return m && ok ? m.id : null;
}

export async function createMemberSession(memberId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000);
  await query("INSERT INTO member_sessions (token_hash, member_id, expires_at) VALUES ($1, $2, $3)", [hashToken(token), memberId, expiresAt]);
  return { token, expiresAt };
}

export async function deleteMemberSession(token: string) {
  await query("DELETE FROM member_sessions WHERE token_hash = $1", [hashToken(token)]);
}

export async function loadMemberByToken(token: string): Promise<Member | null> {
  const [m] = await query<Member>(
    `SELECT m.id, m.corporation_id, m.phone, m.name FROM members m JOIN member_sessions s ON s.member_id = m.id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return m ?? null;
}

export type Redemption = { balance: number; unit: number; minimum: number; yenPerPoint: number };

export async function memberRedemption(member: Member | null, shopId: string, db: Pick<PoolClient, "query"> = getPool()): Promise<Redemption | null> {
  if (!member) return null;
  const { rows: [r] } = await db.query<{ balance: string; unit: number; minimum: number; "yenPerPoint": number }>(
    `SELECT member_points_balance($1, clock_timestamp()) AS balance, p.redeem_unit_points AS unit,
            p.redeem_min_points AS minimum, p.redeem_yen_per_point AS "yenPerPoint"
       FROM effective_member_settings p JOIN shops s ON s.corporation_id = p.corporation_id
      WHERE s.id = $2 AND p.corporation_id = $3`,
    [member.id, shopId, member.corporation_id],
  );
  return r ? { ...r, balance: Number(r.balance) } : null;
}

type PointKind = "earn" | "redeem" | "earn_reversal" | "redeem_return" | "expire";

export async function memberPoints(memberId: string) {
  return withTransaction(async (c) => {
    await c.query("SELECT id FROM members WHERE id = $1 FOR NO KEY UPDATE", [memberId]);
    const { rows: [{ at }] } = await c.query<{ at: Date }>("SELECT clock_timestamp() AS at");
    await c.query("SELECT member_points_expire($1, $2)", [memberId, at]);
    const { rows: [{ balance }] } = await c.query<{ balance: string }>(
      "SELECT member_points_balance($1, $2) AS balance", [memberId, at],
    );
    const { rows: entries } = await c.query<{ id: string; kind: PointKind; delta: number; created_at: Date; expires_at: Date | null }>(
      `SELECT id, kind, delta, created_at, expires_at FROM points WHERE member_id = $1 ORDER BY created_at DESC, id`,
      [memberId],
    );
    return { balance: Number(balance), entries };
  });
}

export async function listFavorites(memberId: string) {
  const site = await getSiteShop();
  return query<{ id: string; stage_name: string }>(
    `SELECT c.id, c.stage_name FROM member_favorites f
       JOIN casts c ON c.id = f.cast_id JOIN shops s ON s.id = c.home_shop_id
      WHERE f.member_id = $1 AND c.status = 'active' AND c.profile_public AND ${siteCastCondition("c", "s", "$2")}
      ORDER BY f.created_at DESC`,
    [memberId, site?.id ?? null],
  );
}

export async function setFavorite(memberId: string, castId: string, saved: boolean) {
  if (saved) {
    const site = await getSiteShop();
    await query(
      `INSERT INTO member_favorites (member_id, cast_id)
       SELECT $1, c.id FROM casts c JOIN shops s ON s.id = c.home_shop_id
        WHERE c.id = $2 AND c.status = 'active' AND c.profile_public AND ${siteCastCondition("c", "s", "$3")} ON CONFLICT DO NOTHING`,
      [memberId, castId, site?.id ?? null],
    );
  } else {
    await query("DELETE FROM member_favorites WHERE member_id = $1 AND cast_id = $2", [memberId, castId]);
  }
}
