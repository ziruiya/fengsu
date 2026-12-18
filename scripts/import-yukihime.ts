/**
* ホテル込みクラブ雪姫（岐阜店）初期データ導入（岐阜・雪姫批 2026-12-18）。
* 出典：hidden_files/yukihime-20261218/source/（girls.md / shop.md の逐字採録、主源デリヘルじゃぱん）。
* 冪等ではない：slug=yukihime が既にあれば即中止する。
* 使い方：YUKI_DATA=/tmp/yukihime-data.json YUKI_PHOTOS=/tmp/yukihime-photos \
* npx tsx --conditions=react-server --env-file-if-exists=.env scripts/import-yukihime.ts
* 注意：生産库の yukihime は is_public=false のまま（公開は SITE_SHOP_SLUG=yukihime の
* pin インスタンス側。is_public を true にすると一宮の fail-closed 解析が落ちる。絶対に触らない）。
*/
import { readFile} from "node:fs/promises";
import path from "node:path";
import { randomBytes, randomUUID} from "node:crypto";
import { closePool, getPool, withTransaction} from "@/server/db";
import { makeMaster, makeDerivatives} from "@/server/media/image";
import { getMediaStorage} from "@/server/media/storage";

type Girl = { slug: string; source_id: number; stage_name: string; age: number; height_cm: number; bust_cm: number; cup: string; waist_cm: number; hip_cm: number; type: string | null; qa: Record<string, string>; shop_comment: string};
type Data = { girls: Girl[]; photos: Record<string, string[]>; schedule: Record<string, { date: string; start: string; end: string; overnight: boolean}[]>};

// 派遣エリア：主エリア6（岐阜市・岐南町・大垣市・各務原市・羽島市（岐阜羽島）・美濃加茂市）
// ＋その他エリアの重複を除いた追加3（安八町・海津市・関市）＝9区（shop.md 採録どおり）
const AREAS = ["岐阜市", "岐南町", "大垣市", "各務原市", "羽島市", "美濃加茂市", "安八町", "海津市", "関市"];
const CONCEPT = "純粋で可愛らしい女の子をこの値段で堪能できちゃうのは雪姫だけ！？\n\nハイレベルなアジアン女子とのお遊びをご希望なら、岐阜発のデリヘル「ホテル込みクラブ雪姫」がオススメ。20歳前後を中心に、など、あらゆるタイプの女の子が揃っているから、気分に合わせて選び放題！そしてやといったオプションが、なんと無料で楽しめちゃいますよ！コスパも女の子の質も両方譲れない、というアナタにはぴったりのお店ではないでしょうか。";

async function main() {
const data = JSON.parse(await readFile(process.env.YUKI_DATA!, "utf8")) as Data;
const photosRoot = process.env.YUKI_PHOTOS!;
const pool = getPool();
const { rows: existing} = await pool.query(`SELECT id FROM shops WHERE slug = 'yukihime'`);
if (existing.length) throw new Error("yukihime already exists; aborting");
const { rows: admins} = await pool.query(
`SELECT user_id AS id FROM user_roles WHERE role = 'manager' AND shop_id = (SELECT id FROM shops WHERE slug = 'komaki') LIMIT 1`,
);
const adminId = admins[0].id as string;

const result = await withTransaction(async (c) => {
const { rows: [corp]} = await c.query(`INSERT INTO corporations (name) VALUES ('ホテル込みクラブ雪姫') RETURNING id`);
const corporationId = corp.id as string;
const { rows: [shop]} = await c.query(
`INSERT INTO shops (corporation_id, slug, name, genre, prefecture, city, area_label, phone, business_type, public_address,
open_minute, close_minute, day_cutoff_hour, slot_minutes, accepting_reservations, is_public, area_slug, genre_slug, concept)
VALUES ($1,'yukihime','ホテル込みクラブ雪姫','デリヘル','岐阜県','岐阜市','岐阜','080-9731-6966','dispatch',NULL,
600, 1650, 6, 30, true, false, 'gifu', 'delihel', $2) RETURNING id`,
[corporationId, CONCEPT],
);
const shopId = shop.id as string;

await c.query(`INSERT INTO user_roles (user_id, role, shop_id) VALUES ($1, 'manager', $2)`, [adminId, shopId]);
const areaIds = new Map<string, string>();
for (const [i, name] of AREAS.entries()) {
const { rows: [r]} = await c.query(
`INSERT INTO shop_dispatch_areas (shop_id, name, travel_buffer_minutes, sort) VALUES ($1,$2,30,$3) RETURNING id`,
[shopId, name, i],
);
areaIds.set(name, r.id);
}

// 料金（price book v1、主表どおり。冲突は gaps G-01/G-02：主表優先）
const { rows: [book]} = await c.query(
`INSERT INTO price_books (shop_id, version, effective_from, status, published_at, admission_fee_yen, extra_cost_note)
VALUES ($1, 1, now(), 'draft', NULL, 0, $2) RETURNING id`,
[shopId, "領収書は発行できません／チェンジ 3,000円・キャンセル 5,000円／自宅出張は +1,000円／クレジットカードはご利用いただけません／オプション（おもちゃ90分以上・コスプレ・マッサージ）は無料です／派遣エリアの交通費はお電話でご案内いたします"],
);
const bookId = book.id as string;
const courses: [string, number, number][] = [
["基本コース", 60, 10000], ["基本コース", 90, 16000], ["基本コース", 120, 24000], ["基本コース", 150, 29000], ["基本コース", 180, 34000],
["ホテル込みコース", 60, 13000], ["ホテル込みコース", 90, 19000], ["ホテル込みコース", 120, 27000], ["ホテル込みコース", 150, 33000],
["ホテル無料コース（土日祝）", 60, 14000], ["ホテル無料コース（土日祝）", 90, 20000], ["ホテル無料コース（土日祝）", 120, 28000], ["ホテル無料コース（土日祝）", 150, 34000],
["3Pコース", 60, 20000], ["3Pコース", 90, 32000], ["3Pコース", 120, 48000],
["花びら回転コース", 120, 22000], ["花びら回転コース", 180, 32000],
["お泊りコース（深夜12:00～10:00）", 600, 70000], ["お泊りコース（深夜2:00～10:00）", 480, 60000],
["自宅基本コース", 60, 10000],
];
for (const [i, [name, minutes, yen]] of courses.entries()) {
const display = name.includes("お泊り")? name: `${name}（${minutes}分）`;
const { rows: [co]} = await c.query(
`INSERT INTO courses (shop_id, name, minutes, sort) VALUES ($1,$2,$3,$4) RETURNING id`,
[shopId, display, minutes, i],
);
await c.query(`INSERT INTO price_book_courses (price_book_id, shop_id, course_id, amount_yen) VALUES ($1,$2,$3,$4)`, [bookId, shopId, co.id, yen]);
}
// 指名料は源表に行なし（gaps G-06）。ただし料金エンジンは free（フリー指名＝指名なし基本料金）の行を
    // 構造的に必須とする（display.ts が全コース表示に nomination:'free' を使用、admin 完全性検査も必須）。
    // free=0 は「掲載コース料金がそのまま適用」の表現であり新たな値付けではない。photo/main/net は源に無いため作らない。
    await c.query(`INSERT INTO price_book_nominations (price_book_id, shop_id, code, amount_yen) VALUES ($1,$2,'free',0)`, [bookId, shopId]); //
await c.query(`INSERT INTO price_book_extensions (price_book_id, shop_id, minutes, amount_yen) VALUES ($1,$2,30,8000)`, [bookId, shopId]);
for (const [i, name] of ["おもちゃ（90分以上）", "コスプレ", "マッサージ"].entries()) {
const { rows: [op]} = await c.query(`INSERT INTO options (shop_id, name, sort) VALUES ($1,$2,$3) RETURNING id`, [shopId, name, i]);
await c.query(`INSERT INTO price_book_options (price_book_id, shop_id, option_id, amount_yen) VALUES ($1,$2,$3,0)`, [bookId, shopId, op.id]);
}
for (const name of AREAS) {
await c.query(`INSERT INTO price_book_area_fees (price_book_id, shop_id, dispatch_area_id, amount_yen) VALUES ($1,$2,$3,0)`, [bookId, shopId, areaIds.get(name)]);
}
await c.query(`UPDATE price_books SET status = 'published', published_at = now() WHERE id = $1`, [bookId]);

const castIds = new Map<string, string>();
for (const [i, g] of data.girls.entries()) {
const appeal = Object.entries(g.qa).map(([k, v]) => `${k}：${v}`).join("\n") || null;
const { rows: [cast]} = await c.query(
`INSERT INTO casts (corporation_id, legal_name, home_shop_id, stage_name, age, height_cm, catch_copy,
profile_public, status, sort, bust_cm, cup, waist_cm, hip_cm, shop_comment, appeal_comment)
VALUES ($1,$2,$3,$4,$5,$6,$7,true,'active',$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
[corporationId, g.stage_name, shopId, g.stage_name, g.age, g.height_cm, g.type, i, (g.bust_cm >= 60 && g.bust_cm <= 130 ? g.bust_cm : null), g.cup, g.waist_cm, g.hip_cm, g.shop_comment || null, appeal],
);
castIds.set(g.slug, cast.id);
}

let shiftCount = 0;
for (const [slug, days] of Object.entries(data.schedule)) {
const castId = castIds.get(slug)!;
for (const s of days) {
const start = `${s.date}T${s.start}:00+09:00`;
const endDate = s.overnight? new Date(Date.UTC(+s.date.slice(0, 4), +s.date.slice(5, 7) - 1, +s.date.slice(8, 10) + 1)).toISOString().slice(0, 10): s.date;
const end = `${endDate}T${s.end}:00+09:00`;
await c.query(
`INSERT INTO shifts (shop_id, cast_id, period, status, corporation_id, home_shop_id, entered_by, host_approved_by, host_approved_at)
VALUES ($1,$2, tstzrange($3::timestamptz, $4::timestamptz, '[)'), 'confirmed', $5, $1, $6, $6, now())`,
[shopId, castId, start, end, corporationId, adminId],
);
shiftCount++;
}
}
return { corporationId, shopId, bookId, castIds, shiftCount};
});

const storage = getMediaStorage();
let photoCount = 0;
const photoReport: Record<string, number> = {};
for (const g of data.girls) {
const files = data.photos[g.slug]?? [];
photoReport[g.slug] = 0;
for (const [idx, file] of files.entries()) {
const input = await readFile(path.join(photosRoot, g.slug, file));
const master = await makeMaster(input);
const masterKey = `private/${randomUUID()}.jpg`;
await storage.put(masterKey, master.bytes);
const token = randomBytes(16).toString("base64url");
const derivatives = await makeDerivatives(master.bytes);
for (const d of derivatives) {
const key = `public/${token}/${d.variant}.webp`;
await storage.put(key, d.image.bytes);
}
await withTransaction(async (c) => {
const { rows: [sub]} = await c.query(
`INSERT INTO content_submissions (cast_id, review_shop_id, kind, payload, original_key, public_key, status, submitted_by, consent_at, sort)
VALUES ($1,$2,'photo','{}'::jsonb,$3,NULL,'pending',$4,now(),$5) RETURNING id`,
[result.castIds.get(g.slug), result.shopId, masterKey, adminId, idx],
);
await c.query(
`INSERT INTO media_objects (submission_id, role, variant, storage_key, visibility, mime, bytes, width, height, sha256, had_exif, had_gps)
VALUES ($1,'original','master',$2,'private','image/jpeg',$3,$4,$5,$6,$7,$8)`,
[sub.id, masterKey, master.bytes.length, master.width, master.height, master.sha256, master.hadExif, master.hadGps],
);
await c.query(
`UPDATE content_submissions SET status = 'approved', public_key = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1`,
[sub.id, token, adminId],
);
for (const d of derivatives) {
await c.query(
`INSERT INTO media_objects (submission_id, role, variant, storage_key, visibility, mime, bytes, width, height, sha256)
VALUES ($1,'derivative',$2,$3,'public','image/webp',$4,$5,$6,$7)`,
[sub.id, d.variant, `public/${token}/${d.variant}.webp`, d.image.bytes.length, d.image.width, d.image.height, d.image.sha256],
);
}
});
photoCount++;
photoReport[g.slug]++;
}
}
console.log(JSON.stringify({ shopId: result.shopId, corporationId: result.corporationId, casts: result.castIds.size, shifts: result.shiftCount, photos: photoCount, photoReport}));
await closePool();
}
main().catch((e) => { console.error(e); process.exit(1);});
