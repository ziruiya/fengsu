/**
 * 预发演示内容充实（一次性脚本，跑完即删，不进仓库）：
 * AI 生成虚构肖像网格切片 → 走应用自身媒体管线（submitPhoto/submitDiary + 店长审）
 * 口コミ走 submitReview + 店/HQ 双审；活动与资料缺口走与运营一致的数据形状。
 */
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { closePool, query } from "./src/server/db";
import { loadUserById } from "./src/server/users";
import { approveSubmission, submitDiary, submitPhoto } from "./src/server/content/submissions";
import { decideReview, submitReview } from "./src/server/guest/reviews";
import { submitBooking } from "./src/server/guest/booking";
import { businessDateOf, fromBusinessMinutes } from "./src/lib/time/tokyo";

const IN_DIR = process.env.HOME + "/fengsu-portraits-in";
// 感知年龄从小到大排序的网格（D 只取中间那位最年轻的）
const CELL_ORDER: { grid: string; idx: number }[] = [
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => ({ grid: "grid-c.webp", idx })),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => ({ grid: "grid-a.webp", idx })),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => ({ grid: "grid-e.webp", idx })),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => ({ grid: "grid-b.webp", idx })),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((idx) => ({ grid: "grid-f.webp", idx })),
  { grid: "grid-d.webp", idx: 4 },
];

async function cellCrops(grid: string, idx: number): Promise<Buffer[]> {
  const file = IN_DIR + "/" + grid;
  const meta = await sharp(file).metadata();
  const W = meta.width!, H = meta.height!;
  const cw = W / 3, ch = H / 3;
  const inset = 5;
  const cell = {
    left: Math.round((idx % 3) * cw + inset),
    top: Math.round(Math.floor(idx / 3) * ch + inset),
    width: Math.round(cw - inset * 2),
    height: Math.round(ch - inset * 2),
  };
  const mainW = Math.floor(cell.height * 0.75);
  const cxMain = cell.left + Math.floor((cell.width - mainW) / 2);
  const boxes = [
    { left: cxMain, top: cell.top, width: mainW, height: cell.height },
    { left: cxMain + Math.floor(mainW * 0.08), top: cell.top, width: Math.floor(mainW * 0.84), height: Math.floor(cell.height * 0.84) },
    { left: cxMain + Math.floor(mainW * 0.19), top: cell.top, width: Math.floor(mainW * 0.62), height: Math.floor(cell.height * 0.62) },
  ];
  const out: Buffer[] = [];
  for (const b of boxes) out.push(await sharp(file).extract(b).resize({ width: 512 }).jpeg({ quality: 88 }).toBuffer());
  return out;
}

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
const DIARY_TITLES = [
  "今日もありがとうございました",
  "出勤のお知らせです",
  "ほっとする時間を一緒に",
  "最近のお気に入り",
  "今週の予定です",
  "ありがとうの気持ちを込めて",
  "ゆったりした一日に",
  "またお会いできるのを楽しみに",
];
const DIARY_BODIES = [
  "今日もご予約ありがとうございました。お話しできてとても楽しい時間でした。次回もゆったり過ごしていただけるよう、心を込めてお迎えします。",
  "本日出勤しています。お仕事帰りの方も、お休みの方も、ほっと一息つける時間をご用意してお待ちしています。",
  "最近は温かい飲み物をいただきながら、ゆっくりお話しする時間がお気に入りです。日常の疲れを忘れるひとときを一緒に過ごしましょう。",
  "今週の出勤予定をお知らせします。ご都合の合う日がありましたら、ぜひお気軽にご予約ください。お会いできるのを楽しみにしています。",
  "いつも応援してくださる皆さま、ありがとうございます。感謝の気持ちを込めて、今週も笑顔でお待ちしています。",
  "今日はのんびりした一日でした。こういう穏やかな時間こそ大切にしたいなと思います。次にお会いするときも、ゆったり過ごしましょうね。",
];
const REVIEW_BODIES = [
  "とても丁寧な接客で、最初から最後まで気持ちよく過ごせました。会話も楽しく、あっという間の時間でした。また指名したいです。",
  "落ち着いた雰囲気で癒されました。こちらのペースに合わせてくれる気配りが嬉しかったです。ありがとうございました。",
  "笑顔が素敵で、話しやすい方でした。時間配分も上手で、満足度の高いひとときでした。次回もよろしくお願いします。",
  "清潔感があり、細かいところまで気を配ってくれました。初めての利用でしたが安心できました。また利用したいと思います。",
  "明るくて元気をもらえました。お話も弾んで、リフレッシュできました。おすすめです。",
  "穏やかな時間を過ごせました。急かされることもなく、ゆったりできて良かったです。またお願いしたいです。",
];
const REVIEW_RATINGS = [5, 4, 5, 4, 3, 5];

type CastRow = { id: string; stage_name: string; age: number; shop_id: string; slug: string; user_id: string; photos: number };

async function main() {
  const casts = await query<CastRow>(
    `SELECT c.id, c.stage_name, c.age, c.home_shop_id AS shop_id, s.slug, u.id AS user_id,
       (SELECT count(*)::int FROM content_submissions cs WHERE cs.cast_id = c.id AND cs.kind = 'photo' AND cs.status = 'approved') AS photos
     FROM casts c JOIN shops s ON s.id = c.home_shop_id JOIN users u ON u.cast_id = c.id
     WHERE c.status = 'active' AND c.profile_public ORDER BY c.age, c.id`,
  );
  const shops = await query<{ id: string; slug: string; corporation_id: string; manager_id: string }>(
    `SELECT s.id, s.slug, s.corporation_id, u.id AS manager_id FROM shops s
     JOIN user_roles ur ON ur.shop_id = s.id AND ur.role = 'manager' JOIN users u ON u.id = ur.user_id ORDER BY s.slug`,
  );
  const shopById = new Map(shops.map((s) => [s.id, s]));
  const [hqRow] = await query<{ id: string }>("SELECT id FROM users WHERE login_id = 'hq'");
  const hq = await loadUserById(hqRow.id);
  const managers = new Map<string, Awaited<ReturnType<typeof loadUserById>>>();
  for (const s of shops) managers.set(s.id, await loadUserById(s.manager_id));

  if (casts.length !== CELL_ORDER.length) throw new Error(`casts ${casts.length} != cells ${CELL_ORDER.length}`);

  // ---------- 照片 + 日记 ----------
  let photoCount = 0, diaryCount = 0;
  const diaryPicks = new Map<string, number>(); // shop_id -> 已发日记数
  for (let i = 0; i < casts.length; i++) {
    const cast = casts[i];
    const cell = CELL_ORDER[i];
    const crops = await cellCrops(cell.grid, cell.idx);
    const viewer = { ...(await loadUserById(cast.user_id)), castId: cast.id };
    const manager = managers.get(cast.shop_id)!;
    const want = cast.photos >= 3 ? 0 : cast.photos === 0 ? 3 : 3 - cast.photos;
    for (let k = 0; k < want; k++) {
      const sub = await submitPhoto(viewer, { bytes: Buffer.from(crops[k]), caption: "プロフィール写真", consent: true });
      await approveSubmission(manager, sub.submissionId);

      photoCount++;
    }
    // 日记：每店 6 篇，轮转挑选（每店名单里前若干名），带图、公开/限定交替
    const used = diaryPicks.get(cast.shop_id) ?? 0;
    const perShopIndex = casts.slice(0, i + 1).filter((c) => c.shop_id === cast.shop_id).length - 1;
    if (perShopIndex < 6) {
      const t = DIARY_TITLES[(i + used) % DIARY_TITLES.length];
      const b = DIARY_BODIES[(i * 2 + used) % DIARY_BODIES.length];
      const sub = await submitDiary(viewer, {
        title: t, body: b, audience: used % 3 === 2 ? "favorites" : "public", bytes: Buffer.from(crops[1]), consent: true,
      });
      await approveSubmission(manager, sub.submissionId);

      diaryPicks.set(cast.shop_id, used + 1);
      diaryCount++;
    }
    console.log(`cast ${i + 1}/${casts.length} ${cast.stage_name}@${cast.slug} photos+${want}`);
  }
  console.log(`PHOTOS_NEW=${photoCount} DIARIES_NEW=${diaryCount}`);

  // ---------- 口コミ：已完成订单 → 投稿 → 店审 + HQ 审 ----------
  const done = await query<{ id: string; booking_no: number; guest_pin: string; last4: string; shop_id: string; cast_id: string }>(
    `SELECT b.id, b.booking_no, b.guest_pin, b.customer_phone_last4 AS last4, b.shop_id, b.cast_id
     FROM bookings b WHERE b.status = 'completed' AND b.pii_anonymized_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM booking_reviews r WHERE r.booking_id = b.id)
     ORDER BY b.shop_id, b.created_at DESC`,
  );
  let reviewCount = 0;
  const perShopReviews = new Map<string, number>();
  const seenCast = new Set<string>();
  for (const b of done) {
    const n = perShopReviews.get(b.shop_id) ?? 0;
    if (n >= 4 || seenCast.has(b.cast_id)) continue;
    const rating = REVIEW_RATINGS[reviewCount % REVIEW_RATINGS.length];
    const res = await submitReview(
      { kind: "ref", bookingNo: b.booking_no, pin: b.guest_pin, last4: b.last4, clientKey: null },
      { rating, body: REVIEW_BODIES[reviewCount % REVIEW_BODIES.length], scores: { service: rating, cleanliness: Math.min(5, rating + (reviewCount % 2)) } },
    );
    if (res !== "submitted") { console.log(`review skip booking ${b.booking_no}: ${res}`); continue; }
    const [rev] = await query<{ id: string }>("SELECT id FROM booking_reviews WHERE booking_id = $1", [b.id]);
    const shop = shopById.get(b.shop_id)!;
    const manager = managers.get(b.shop_id)!;
    const okShop = await decideReview(manager, "shop", rev.id, true, "", { id: shop.id, corporationId: shop.corporation_id });
    const okHq = await decideReview(hq, "hq", rev.id, true, "");
    if (!okShop || !okHq) throw new Error(`review decide failed booking ${b.booking_no}: shop=${okShop} hq=${okHq}`);
    seenCast.add(b.cast_id);
    perShopReviews.set(b.shop_id, n + 1);
    reviewCount++;
  }
  console.log(`REVIEWS_NEW=${reviewCount}`);

  // ---------- 活动：每店再加 1 个进行中 ----------
  const newCampaigns: Record<string, { title: string; yen: number }> = {
    komaki: { title: "平日夜割クーポン", yen: 1500 },
    gifu: { title: "リピーター様ご優待クーポン", yen: 2000 },
    nagoya: { title: "新規様ウェルカムクーポン", yen: 2500 },
  };
  for (const s of shops) {
    const c = newCampaigns[s.slug];
    if (!c) continue;
    await query(
      `INSERT INTO coupon_campaigns (corporation_id, shop_id, title, kind, discount_yen, stackable, exclusions, declaration_required, public_claim, starts_at, expires_at, total_limit, person_limit, created_by)
       VALUES ($1, $2, $3, 'web', $4, false, '{}'::jsonb, false, true, now() - interval '1 day', now() + interval '14 days', 100, 1, $5)`,
      [s.corporation_id, s.id, c.title, c.yen, hqRow.id],
    );
  }
  console.log("CAMPAIGNS_NEW=3");

  // ---------- 资料缺口：自我介绍 / 店长评论 / 三围 ----------
  const gaps = await query<{ id: string; stage_name: string; appeal: boolean; shopc: boolean; bust: boolean }>(
    `SELECT id, stage_name, appeal_comment IS NULL AS appeal, shop_comment IS NULL AS shopc, bust_cm IS NULL AS bust FROM casts WHERE status = 'active'`,
  );
  let filled = 0;
  for (let i = 0; i < gaps.length; i++) {
    const g = gaps[i];
    if (g.appeal) { await query("UPDATE casts SET appeal_comment = $2 WHERE id = $1", [g.id, APPEALS[i % APPEALS.length]]); filled++; }
    if (g.shopc) { await query("UPDATE casts SET shop_comment = $2 WHERE id = $1", [g.id, SHOP_COMMENTS[i % SHOP_COMMENTS.length]]); filled++; }
    if (g.bust) { await query("UPDATE casts SET bust_cm = 84, waist_cm = COALESCE(waist_cm, 58), hip_cm = COALESCE(hip_cm, 86) WHERE id = $1", [g.id]); filled++; }
  }
  console.log(`PROFILE_GAPS_FILLED=${filled}`);

  // ---------- 仮予約样本：今晚经客人端正路下单（每店目标 2 件） ----------
  const today = businessDateOf(new Date());
  const courses = await query<{ shop_id: string; id: string }>(
    "SELECT shop_id, id FROM courses WHERE minutes = 60 AND active ORDER BY shop_id",
  );
  const courseOf = new Map(courses.map((c) => [c.shop_id, c.id]));
  const areas = await query<{ shop_id: string; id: string }>(
    "SELECT DISTINCT ON (shop_id) shop_id, id FROM shop_dispatch_areas ORDER BY shop_id, sort",
  );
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
      }
    }
  }
  console.log(`HOLDS_NEW=${holdCount} per-shop=${JSON.stringify([...holdPerShop])}`);
}

main().then(async () => { await closePool(); console.log("ENRICH_DONE"); })
  .catch(async (e) => { console.error("ENRICH_FAILED", e); await closePool(); process.exit(1); });
