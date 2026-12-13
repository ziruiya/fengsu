/** 充实脚本后半（活动/资料缺口/仮予約）——前半已完成，单独续跑避免重复投稿。 */
import { closePool, query } from "./src/server/db";
import { submitBooking } from "./src/server/guest/booking";
import { businessDateOf, fromBusinessMinutes } from "./src/lib/time/tokyo";

const APPEALS = [
  "笑顔でいる時間を大切にしています。ゆったりした空気感で、ほっとできるひとときをお届けできたら嬉しいです。",
  "お話しするのが大好きです。日常の疲れを忘れて、つい笑ってしまうような時間を一緒に過ごしましょう。",
  "丁寧な接客を心がけています。初めての方でも緊張しないよう、穏やかな雰囲気づくりを大切にしています。",
  "明るい性格が取り柄です。お仕事帰りのリフレッシュに、元気いっぱいでお待ちしています。",
  "ゆっくりと流れる時間が好きです。急がず、のんびりと癒しのひとときを過ごしていただけます。",
  "細やかな気配りが得意です。お客様一人ひとりに合わせて、心地よい時間をご用意します。",
  "笑うことが健康の秘訣だと思っています。一緒に楽しい時間を過ごして、日頃の疲れを吹き飛ばしましょう。",
  "落ち着いた雰囲気だと言われます。静かに寄り添うような、安心できる時間をお届けします。",
  "人とお話しする時間が何よりの楽しみです。趣味の話から何気ない日常の話まで、何でも聞かせてください。",
  "心を込めたおもてなしを心がけています。また会いたいと思っていただけるよう、一回一回を大切にします。",
];
const SHOP_COMMENTS = [
  "明るく丁寧な接客でリピーター様の多い女の子です。初めての方にもおすすめです。",
  "落ち着いた雰囲気と細やかな気配りが魅力。ゆったり過ごしたい方にぜひ。",
  "笑顔が素敵で、その場がぱっと明るくなります。お話し好きな方にも好評です。",
  "真面目で誠実な対応が持ち味。安心してお任せいただける女の子です。",
  "穏やかな人柄で癒し系と評判です。日頃の疲れを癒しにいらしてください。",
  "気配り上手で、お客様のペースに合わせるのが得意です。指名も多くいただいています。",
];

async function main() {
  const shops = await query<{ id: string; slug: string; corporation_id: string }>(
    "SELECT id, slug, corporation_id FROM shops ORDER BY slug",
  );
  const [hqRow] = await query<{ id: string }>("SELECT id FROM users WHERE login_id = 'hq'");

  const newCampaigns: Record<string, { title: string; yen: number }> = {
    komaki: { title: "平日夜割クーポン", yen: 1500 },
    gifu: { title: "リピーター様ご優待クーポン", yen: 2000 },
    nagoya: { title: "新規様ウェルカムクーポン", yen: 2500 },
  };
  for (const s of shops) {
    const c = newCampaigns[s.slug];
    if (!c) continue;
    const dup = await query("SELECT 1 FROM coupon_campaigns WHERE shop_id = $1 AND title = $2", [s.id, c.title]);
    if (dup.length) continue;
    await query(
      `INSERT INTO coupon_campaigns (corporation_id, shop_id, title, kind, discount_yen, stackable, exclusions, declaration_required, public_claim, starts_at, expires_at, total_limit, person_limit, created_by)
       VALUES ($1, $2, $3, 'web', $4, false, ARRAY[]::text[], false, true, now() - interval '1 day', now() + interval '14 days', 100, 1, $5)`,
      [s.corporation_id, s.id, c.title, c.yen, hqRow.id],
    );
  }
  console.log("CAMPAIGNS_OK");

  const gaps = await query<{ id: string; appeal: boolean; shopc: boolean; bust: boolean }>(
    "SELECT id, appeal_comment IS NULL AS appeal, shop_comment IS NULL AS shopc, bust_cm IS NULL AS bust FROM casts WHERE status = 'active'",
  );
  let filled = 0;
  for (let i = 0; i < gaps.length; i++) {
    const g = gaps[i];
    if (g.appeal) { await query("UPDATE casts SET appeal_comment = $2 WHERE id = $1", [g.id, APPEALS[i % APPEALS.length]]); filled++; }
    if (g.shopc) { await query("UPDATE casts SET shop_comment = $2 WHERE id = $1", [g.id, SHOP_COMMENTS[i % SHOP_COMMENTS.length]]); filled++; }
    if (g.bust) { await query("UPDATE casts SET bust_cm = 84, waist_cm = COALESCE(waist_cm, 58), hip_cm = COALESCE(hip_cm, 86) WHERE id = $1", [g.id]); filled++; }
  }
  console.log(`PROFILE_GAPS_FILLED=${filled}`);

  const today = businessDateOf(new Date());
  const courses = await query<{ shop_id: string; id: string }>("SELECT shop_id, id FROM courses WHERE minutes = 60 AND active ORDER BY shop_id");
  const courseOf = new Map(courses.map((c) => [c.shop_id, c.id]));
  const areas = await query<{ shop_id: string; id: string }>("SELECT DISTINCT ON (shop_id) shop_id, id FROM shop_dispatch_areas ORDER BY shop_id, sort");
  const areaOf = new Map(areas.map((a) => [a.shop_id, a.id]));
  const shiftCasts = await query<{ shop_id: string; cast_id: string; slug: string }>(
    `SELECT DISTINCT sh.shop_id, sh.cast_id, s.slug FROM shifts sh JOIN shops s ON s.id = sh.shop_id
     WHERE sh.status = 'confirmed' AND lower(sh.period)::date = (now() AT TIME ZONE 'Asia/Tokyo')::date`,
  );
  const hotelNames: Record<string, string> = { komaki: "ホテルリーフ小牧", gifu: "ホテルサン岐阜", nagoya: "ホテルプラザ中区" };
  let holdCount = 0;
  const holdPerShop = new Map<string, number>();
  let phoneSeq = 3100;
  outer: for (const sc of shiftCasts) {
    if ((holdPerShop.get(sc.shop_id) ?? 0) >= 2) continue;
    for (const hour of [20, 21, 19, 22, 18]) {
      const start = fromBusinessMinutes(today, hour * 60);
      if (start.getTime() < Date.now() + 30 * 60_000) continue;
      const res = await submitBooking(
        { shopSlug: sc.slug, cast: sc.cast_id, start: start.toISOString() },
        {
          courseId: courseOf.get(sc.shop_id)!, extensionMinutes: 0, nomination: "main", optionIds: [],
          dispatchAreaId: areaOf.get(sc.shop_id)!, venue: { kind: "hotel", name: hotelNames[sc.slug] ?? "ホテル", address: "" },
          firstVisit: true,
        },
        { phone: `090${phoneSeq++}4321`, name: "デモ客", note: null },
        `enrich-hold-${sc.cast_id}-${hour}`,
      ).catch((e) => ({ ok: false as const, message: String(e) }));
      if (res.ok) {
        holdPerShop.set(sc.shop_id, (holdPerShop.get(sc.shop_id) ?? 0) + 1);
        holdCount++;
        continue outer;
      } else {
        console.log(`hold miss ${sc.slug} ${hour}: ${(res as { message?: string }).message ?? ""}`);
      }
    }
  }
  console.log(`HOLDS_NEW=${holdCount} per-shop=${JSON.stringify([...holdPerShop])}`);
}

main().then(async () => { await closePool(); console.log("ENRICH2_DONE"); })
  .catch(async (e) => { console.error("ENRICH2_FAILED", e); await closePool(); process.exit(1); });
