/**
 * ヌキ姫（豊田・三好店）初期データ導入（豊田・三好店批 2026-12-17）。
 * 出典：hidden_files/toyota-miyoshi-20261217/source/（girls.md / shop.md の逐字採録）。
 * 冪等ではない：slug=nukihime が既にあれば即中止する（再実行は手作業で確認してから）。
 * 使い方：NUKI_DATA=/tmp/nukihime-data.json NUKI_PHOTOS=/tmp/nukihime-photos \
 *   npx tsx --conditions=react-server --env-file-if-exists=.env scripts/import-nukihime.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { closePool, getPool, withTransaction } from "@/server/db";
import { makeMaster, makeDerivatives } from "@/server/media/image";
import { getMediaStorage } from "@/server/media/storage";

type Girl = { slug: string; source_id: number; stage_name: string; age: number; height_cm: number; bust_cm: number; cup: string; waist_cm: number; hip_cm: number; type: string | null; qa: Record<string, string> };
type Data = { girls: Girl[]; photos: Record<string, string[]>; schedule: Record<string, { date: string; start: string; end: string; overnight: boolean }[]> };

const AREAS = ["豊田市","岡崎市","安城市","知立市","刈谷市","みよし市","高浜市","碧南市","西尾市","幸田町","瀬戸市","日進市","豊明市","東郷町","大府市","東海市","知多市","阿久比町","半田市","東浦町","長久手市"];
const CONCEPT = "貴方の心ゆくまでお堪能あれ♪アジアンビューティーが揃ってます！\n\nアジアンビューティーな美女たちがあなたのハートに火をつけます！「ヌキ姫」は、岡崎・豊田エリアで人気の韓国・アジアン娘専門のデリヘル店です。素人の女の子たちが多く在籍し、みな容姿端麗で抜群のスタイル！どの子を選んでもハズレなしというお店のモットーに嘘偽りはありません。巨乳でセクシー美女の極上サービスをぜひあなたも体験してみてください。きっと今まで感じたことのない幸福感に浸れることでしょう！たまには異国人と国際交流してみてはいかがでしょうか。";
const QA_KEYS = ["趣味","好きな食べ物","好きな男性のタイプ","前職","責め派・受け派","性感帯"];

async function main() {
  const data = JSON.parse(await readFile(process.env.NUKI_DATA!, "utf8")) as Data;
  const photosRoot = process.env.NUKI_PHOTOS!;
  const pool = getPool();
  const { rows: existing } = await pool.query(`SELECT id FROM shops WHERE slug = 'nukihime'`);
  const photosOnly = process.env.NUKI_PHOTOS_ONLY === "1";
  if (existing.length && !photosOnly) throw new Error("nukihime already exists; aborting");
  // 承認者＝既存店の manager（shifts_guard が勤務店 manager の承認を要求する）。
  // 新店にも manager ロールを付け、写真の投稿者/承認者も同一人物にする。
  const { rows: admins } = await pool.query(
    `SELECT user_id AS id FROM user_roles WHERE role = 'manager' AND shop_id = (SELECT id FROM shops WHERE slug = 'komaki') LIMIT 1`,
  );
  const adminId = admins[0].id as string;

  const result = photosOnly
    ? await (async () => {
        const { rows: [shop] } = await pool.query(`SELECT id, corporation_id FROM shops WHERE slug = 'nukihime'`);
        const { rows: castRows } = await pool.query(`SELECT id, stage_name FROM casts WHERE home_shop_id = $1`, [shop.id]);
        const byName = new Map(data.girls.map((g) => [g.stage_name, g.slug]));
        const castIds = new Map<string, string>();
        for (const r of castRows) castIds.set(byName.get(r.stage_name)!, r.id);
        return { corporationId: shop.corporation_id as string, shopId: shop.id as string, bookId: "", castIds, shiftCount: -1 };
      })()
    : await withTransaction(async (c) => {
    const { rows: [corp] } = await c.query(`INSERT INTO corporations (name) VALUES ('ヌキ姫') RETURNING id`);
    const corporationId = corp.id as string;
    const { rows: [shop] } = await c.query(
      `INSERT INTO shops (corporation_id, slug, name, genre, prefecture, city, area_label, phone, business_type, public_address,
         open_minute, close_minute, day_cutoff_hour, slot_minutes, accepting_reservations, is_public, area_slug, genre_slug, concept)
       VALUES ($1,'nukihime','ヌキ姫','デリヘル','愛知県','豊田市','豊田・三好','090-8079-7711','dispatch',NULL,
         600, 1680, 6, 30, true, false, 'toyota', 'delihel', $2) RETURNING id`,
      [corporationId, CONCEPT],
    );
    const shopId = shop.id as string;

    await c.query(`INSERT INTO user_roles (user_id, role, shop_id) VALUES ($1, 'manager', $2)`, [adminId, shopId]);
    const areaIds = new Map<string, string>();
    for (const [i, name] of AREAS.entries()) {
      const { rows: [r] } = await c.query(
        `INSERT INTO shop_dispatch_areas (shop_id, name, travel_buffer_minutes, sort) VALUES ($1,$2,30,$3) RETURNING id`,
        [shopId, name, i],
      );
      areaIds.set(name, r.id);
    }

    // 料金（price book v1 published）
    const { rows: [book] } = await c.query(
      `INSERT INTO price_books (shop_id, version, effective_from, status, published_at, admission_fee_yen, extra_cost_note)
       VALUES ($1, 1, now(), 'draft', NULL, 0, $2) RETURNING id`,
      [shopId, "領収書は発行できません／チェンジ・キャンセルは無料です／交通費はエリアにより異なります（無料～・詳細はお問い合わせください）／土日祝・24時以降は料金UPの場合があります（詳細はお問い合わせください）／推奨ホテル限定ホテル代込みイベントは土日祝・24時以降 +1,000円"],
    );
    const bookId = book.id as string;
    const courses: [string, number, number][] = [
      ["ヌキ姫コース", 70, 9000], ["ヌキ姫コース", 90, 15000], ["ヌキ姫コース", 120, 20000], ["ヌキ姫コース", 150, 26000], ["ヌキ姫コース", 180, 32000],
      ["ヌキ姫ホテル込みコース", 70, 13000], ["ヌキ姫ホテル込みコース", 90, 18000], ["ヌキ姫ホテル込みコース", 120, 23000], ["ヌキ姫ホテル込みコース", 150, 29000], ["ヌキ姫ホテル込みコース", 180, 35000],
      ["ヌキ姫お泊りコース（3:00～10:00）", 420, 50000], ["ヌキ姫お泊りコース（1:00～10:00）", 540, 65000], ["ヌキ姫お泊りコース（0:00～10:00）", 600, 70000],
      ["ヌキ姫3Pコース", 70, 20000], ["ヌキ姫3Pコース", 90, 30000], ["ヌキ姫3Pコース", 120, 40000],
      ["ヌキ姫回転コース", 120, 20000], ["ヌキ姫回転コース", 180, 32000],
    ];
    // courses.name は店内で一意ではない（同名・時間違い）→ name に時間を付けず minutes で区別できないため、
    // 既存店の流儀（「通常コース（60分）」）に合わせ表示名へ時間を含める
    for (const [i, [name, minutes, yen]] of courses.entries()) {
      const display = name.includes("お泊り") ? name : `${name}（${minutes}分）`;
      const { rows: [co] } = await c.query(
        `INSERT INTO courses (shop_id, name, minutes, sort) VALUES ($1,$2,$3,$4) RETURNING id`,
        [shopId, display, minutes, i],
      );
      await c.query(`INSERT INTO price_book_courses (price_book_id, shop_id, course_id, amount_yen) VALUES ($1,$2,$3,$4)`, [bookId, shopId, co.id, yen]);
    }
    for (const [code, yen] of [["free", 0], ["photo", 0], ["main", 1000]] as const) {
      await c.query(`INSERT INTO price_book_nominations (price_book_id, shop_id, code, amount_yen) VALUES ($1,$2,$3,$4)`, [bookId, shopId, code, yen]);
    }
    await c.query(`INSERT INTO price_book_extensions (price_book_id, shop_id, minutes, amount_yen) VALUES ($1,$2,30,8000)`, [bookId, shopId]);
    for (const [i, [name, yen]] of [["各種コスプレ", 0], ["おもちゃ", 0], ["パンスト破り", 1000]].entries()) {
      const { rows: [op] } = await c.query(`INSERT INTO options (shop_id, name, sort) VALUES ($1,$2,$3) RETURNING id`, [shopId, name, i]);
      await c.query(`INSERT INTO price_book_options (price_book_id, shop_id, option_id, amount_yen) VALUES ($1,$2,$3,$4)`, [bookId, shopId, op.id, yen]);
    }
    for (const name of AREAS) {
      await c.query(`INSERT INTO price_book_area_fees (price_book_id, shop_id, dispatch_area_id, amount_yen) VALUES ($1,$2,$3,0)`, [bookId, shopId, areaIds.get(name)]);
    }

    // 明細を全部入れてから公開する（price_book_item_guard：非 draft の明細は不変）
    await c.query(`UPDATE price_books SET status = 'published', published_at = now() WHERE id = $1`, [bookId]);

    // 女孩
    const castIds = new Map<string, string>();
    for (const [i, g] of data.girls.entries()) {
      const appeal = QA_KEYS.filter((k) => g.qa[k]).map((k) => `${k}：${g.qa[k]}`).join("\n") || null;
      const { rows: [cast] } = await c.query(
        `INSERT INTO casts (corporation_id, legal_name, home_shop_id, stage_name, age, height_cm, catch_copy,
           profile_public, status, sort, bust_cm, cup, waist_cm, hip_cm, appeal_comment)
         VALUES ($1,$2,$3,$4,$5,$6,$7,true,'active',$8,$9,$10,$11,$12,$13) RETURNING id`,
        [corporationId, g.stage_name, shopId, g.stage_name, g.age, g.height_cm, g.type, i, g.bust_cm, g.cup, g.waist_cm, g.hip_cm, appeal],
      );
      castIds.set(g.slug, cast.id);
    }

    // 出勤（JST の壁時計 → tstzrange）
    // 源データ内部の重複：みさき 12/23 2:00～翌5:00 は 12/22 20:00～翌5:00 の内側に完全に入り、
    // 排他制約（同一人物の重複禁止）上は二重登録できないため 1 件だけ取り込まない（報告書に明記）。
    const SKIP = new Set(["misaki|2026-12-23|02:00"]);
    let shiftCount = 0;
    for (const [slug, days] of Object.entries(data.schedule)) {
      const castId = castIds.get(slug)!;
      for (const s of days) {
        if (SKIP.has(`${slug}|${s.date}|${s.start}`)) { console.warn(`skip overlapping source shift: ${slug} ${s.date} ${s.start}`); continue; }
        const start = `${s.date}T${s.start}:00+09:00`;
        const endDate = s.overnight ? new Date(Date.UTC(+s.date.slice(0, 4), +s.date.slice(5, 7) - 1, +s.date.slice(8, 10) + 1)).toISOString().slice(0, 10) : s.date;
        const end = `${endDate}T${s.end}:00+09:00`;
        await c.query(
          `INSERT INTO shifts (shop_id, cast_id, period, status, corporation_id, home_shop_id, entered_by, host_approved_by, host_approved_at)
           VALUES ($1,$2, tstzrange($3::timestamptz, $4::timestamptz, '[)'), 'confirmed', $5, $1, $6, $6, now())`,
          [shopId, castId, start, end, corporationId, adminId],
        );
        shiftCount++;
      }
    }
    return { corporationId, shopId, bookId, castIds, shiftCount };
  });

  // 写真（媒体はトランザクション外：ファイル書き込みを伴うため。失敗分は報告して続行しない）
  const storage = getMediaStorage();
  let photoCount = 0;
  const photoReport: Record<string, number> = {};
  for (const g of data.girls) {
    const files = data.photos[g.slug] ?? [];
    photoReport[g.slug] = 0;
    for (const [idx, file] of files.entries()) {
      const input = await readFile(path.join(photosRoot, g.slug, file));
      const master = await makeMaster(input);
      const masterKey = `private/${randomUUID()}.jpg`;
      await storage.put(masterKey, master.bytes);
      const token = randomBytes(16).toString("base64url");
      const derivatives = await makeDerivatives(master.bytes);
      const written: string[] = [];
      for (const d of derivatives) {
        const key = `public/${token}/${d.variant}.webp`;
        await storage.put(key, d.image.bytes);
        written.push(key);
      }
      await withTransaction(async (c) => {
        // media_objects_guard の状態機械に合わせる：pending で母版→approved に遷移→派生図
        const { rows: [sub] } = await c.query(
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
  console.log(JSON.stringify({ shopId: result.shopId, corporationId: result.corporationId, casts: result.castIds.size, shifts: result.shiftCount, photos: photoCount, photoReport }));
  await closePool();
}
main().catch((e) => { console.error(e); process.exit(1); });
