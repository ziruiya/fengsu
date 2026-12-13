// 使用方法: node --conditions=react-server --import tsx --env-file-if-exists=.env scripts/demo-customers.ts
import { addCustomerNote, getCustomerProfile, listCustomers, setCustomerBlacklist } from "@/server/admin/customers";
import { shopScope } from "@/server/admin/ledger";
import { complete, createConfirmed, dispatch, setActor, startService, terminate } from "@/server/booking/kernel";
import { closePool, query, withTransaction } from "@/server/db";
import { assertDemoTarget } from "@/server/demo/generate";
import { createPriceQuote } from "@/server/pricing/repo";
import { getShopById } from "@/server/shops";
import { loadUserById } from "@/server/users";

type SampleStatus = "completed" | "confirmed" | "no_show" | "cancelled_by_customer";
type Sample = { phone: string; name: string; statuses: SampleStatus[]; note?: string; blacklistReason?: string };

const samples: Sample[] = [
  { phone: "09099990001", name: "リピーター（デモ）", statuses: ["completed", "completed", "completed", "completed"] },
  { phone: "09099990002", name: "通常客（デモ）", statuses: ["completed", "confirmed"] },
  { phone: "09099990003", name: "無断キャンセル客（デモ）", statuses: ["no_show", "no_show"], note: "無断キャンセル2回。次回は事前に来店意思を確認する。" },
  { phone: "09099990004", name: "ブラックリスト客（デモ）", statuses: ["completed", "cancelled_by_customer"],
    note: "店長へ引き継ぎ済み。", blacklistReason: "受付時の迷惑行為（デモ）" },
];

type Slot = { cast_id: string; starts_at: Date; ends_at: Date; course_id: string };

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  assertDemoTarget(databaseUrl);
  const target = new URL(databaseUrl!);
  if (target.pathname !== "/fengsu_dev" || !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)
    || target.searchParams.has("host")) {
    throw new Error("demo customers require the local fengsu_dev database");
  }

  const [[shopRow], [staffRow]] = await Promise.all([
    query<{ id: string }>("SELECT id FROM shops WHERE slug = 'komaki'"),
    query<{ id: string }>("SELECT id FROM users WHERE login_id = 'komaki.staff'"),
  ]);
  const shop = shopRow && await getShopById(shopRow.id);
  const staff = staffRow && await loadUserById(staffRow.id);
  if (!shop || !staff) throw new Error("小牧店とデモ用スタッフが必要です。");
  const scope = shopScope(shop);
  const created = new Set<string>();

  for (const sample of samples) {
    const inserted = await withTransaction(async (c) => {
      await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`demo-customers:${sample.phone}`]);
      const { rows: [existing] } = await c.query(
        `SELECT 1 FROM bookings WHERE customer_phone = $1
         UNION ALL SELECT 1 FROM customer_flags WHERE phone = $1
         UNION ALL SELECT 1 FROM customer_notes WHERE phone = $1
         LIMIT 1`, [sample.phone],
      );
      if (existing) return false;
      await setActor(c, { id: staff.id, role: "staff", source: "phone" });

      // 予約カーネルは過去の新規予約を受け付けないため、デモ用の空き枠で状態を進める。
      for (const status of sample.statuses) {
        const { rows: [slot] } = await c.query<Slot>(
          `SELECT sh.cast_id, g.start AS starts_at, g.start + make_interval(mins => co.minutes) AS ends_at, co.id AS course_id
             FROM shifts sh JOIN casts ct ON ct.id = sh.cast_id
             JOIN booking_shop_settings st ON st.shop_id = sh.shop_id
             JOIN LATERAL (
               SELECT id, minutes FROM courses WHERE shop_id = sh.shop_id AND active ORDER BY minutes, id LIMIT 1
             ) co ON true
             CROSS JOIN LATERAL generate_series(
               greatest(lower(sh.period), now() + make_interval(mins => st.min_prep_minutes + 15)),
               upper(sh.period) - make_interval(mins => co.minutes), interval '30 minutes'
             ) g(start)
            WHERE sh.shop_id = $1 AND sh.status = 'confirmed' AND ct.status = 'active'
              AND upper(sh.period) > now()
              AND NOT fs_cast_absent(sh.cast_id, tstzrange(g.start, g.start + make_interval(mins => co.minutes), '[)'))
              AND NOT EXISTS (
                SELECT 1 FROM bookings b
                 WHERE b.cast_id = ct.id
                   AND (booking_status_occupies(b.status) OR b.customer_phone = $2)
                   AND b.occupied && tstzrange(g.start - make_interval(mins => st.pre_buffer_minutes),
                     g.start + make_interval(mins => co.minutes + st.post_buffer_minutes), '[)')
              )
            ORDER BY g.start, sh.cast_id LIMIT 1`, [shop.id, sample.phone],
        );
        if (!slot) throw new Error("小牧店のデモ予約に使える空き枠がありません。");
        const quote = await createPriceQuote(c, shop.id, {
          startAt: slot.starts_at, courseId: slot.course_id, castId: slot.cast_id, nomination: "net",
        }, { createdBy: staff.id });
        const { bookingId } = await createConfirmed(c, staff.id, {
          shopId: shop.id, castId: slot.cast_id, startsAt: slot.starts_at, endsAt: slot.ends_at,
          channel: "phone", phone: sample.phone, customerName: sample.name, priceQuoteId: quote.id,
        });
        if (status === "completed") {
          await dispatch(c, bookingId, staff.id);
          await startService(c, bookingId);
          await complete(c, bookingId, slot.ends_at);
        } else if (status !== "confirmed") {
          await terminate(c, bookingId, status, "デモ用予約");
        }
      }
      if (sample.note && !await addCustomerNote(staff, scope, sample.phone, sample.note, c)) {
        throw new Error("Could not add demo customer note");
      }
      if (sample.blacklistReason && !await setCustomerBlacklist(staff, scope, sample.phone, true, sample.blacklistReason, c)) {
        throw new Error("Could not flag demo customer");
      }
      return true;
    });
    if (inserted) created.add(sample.phone);
  }

  const customers = await listCustomers(staff, scope);
  for (const sample of samples) {
    const profile = await getCustomerProfile(staff, scope, sample.phone);
    const row = customers.find((customer) => customer.phone === sample.phone);
    const future = profile?.history.filter((b) => b.status === "confirmed" && b.starts_at > new Date()).length;
    console.log(JSON.stringify({
      phone: sample.phone, sample: sample.name, result: created.has(sample.phone) ? "created" : "skipped",
      listed: Boolean(row), ...profile?.counts, future, notes: profile?.notes.length,
      blacklisted: profile?.isBlacklisted, reason: profile?.blacklistReason,
    }));
    if (created.has(sample.phone) && (!row || !profile || row.total !== sample.statuses.length
      || row.completed !== sample.statuses.filter((s) => s === "completed").length
      || row.cancelled !== sample.statuses.filter((s) => s === "cancelled_by_customer").length
      || row.no_show !== sample.statuses.filter((s) => s === "no_show").length
      || future !== sample.statuses.filter((s) => s === "confirmed").length
      || profile.notes.length !== Number(Boolean(sample.note))
      || profile.blacklistReason !== (sample.blacklistReason ?? null)
      || row.is_blacklisted !== Boolean(sample.blacklistReason))) {
      throw new Error(`Demo customer readback mismatch: ${sample.phone}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
}).finally(closePool);
