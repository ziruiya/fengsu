/** 只补岐阜的仮予約（课程须取当前价格表版本）。 */
import { closePool, query } from "./src/server/db";
import { submitBooking } from "./src/server/guest/booking";
import { getShopPriceList } from "./src/server/pricing/display";
import { businessDateOf, fromBusinessMinutes } from "./src/lib/time/tokyo";

async function main() {
  const [gifu] = await query<{ id: string; slug: string }>("SELECT id, slug FROM shops WHERE slug = 'gifu'");
  const list = await getShopPriceList(gifu.id, new Date());
  if (!list) throw new Error("no price list");
  const course = list.courses.find((c) => c.minutes === 60) ?? list.courses[0];
  console.log("course", course.name, course.minutes, (course as unknown as { courseId: string }).courseId);
  const courseId = (course as unknown as { courseId: string }).courseId;
  if (!courseId) throw new Error("course has no id in PriceListView");
  const [area] = await query<{ id: string }>("SELECT id FROM shop_dispatch_areas WHERE shop_id = $1 ORDER BY sort LIMIT 1", [gifu.id]);
  const shiftCasts = await query<{ cast_id: string }>(
    `SELECT DISTINCT cast_id FROM shifts WHERE shop_id = $1 AND status = 'confirmed'
       AND lower(period)::date = (now() AT TIME ZONE 'Asia/Tokyo')::date`, [gifu.id],
  );
  const today = businessDateOf(new Date());
  let made = 0, seq = 5200;
  outer: for (const sc of shiftCasts) {
    if (made >= 2) break;
    for (const hour of [20, 21, 19, 22, 18, 17]) {
      const start = fromBusinessMinutes(today, hour * 60);
      if (start.getTime() < Date.now() + 30 * 60_000) continue;
      const res = await submitBooking(
        { shopSlug: "gifu", cast: sc.cast_id, start: start.toISOString() },
        { courseId, extensionMinutes: 0, nomination: "main", optionIds: [], dispatchAreaId: area.id, venue: { kind: "hotel", name: "ホテルサン岐阜", address: "" }, firstVisit: true },
        { phone: `090${seq++}4321`, name: "デモ客", note: null },
        `enrich3-hold-${sc.cast_id}-${hour}`,
      ).catch((e) => ({ ok: false as const, message: String(e) }));
      if (res.ok) { made++; continue outer; }
      console.log(`miss ${hour}: ${(res as { message?: string }).message ?? ""}`);
    }
  }
  console.log(`GIFU_HOLDS=${made}`);
}
main().then(async () => { await closePool(); console.log("ENRICH3_DONE"); })
  .catch(async (e) => { console.error("ENRICH3_FAILED", e); await closePool(); process.exit(1); });
