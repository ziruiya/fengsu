/**
 * ラブジュエリー（名古屋）初期データ導入（名古屋・ラブジュエリー店批 2026-12-18）。
 * 出典：hidden_files/lovejewelry-20261218/source/（girls.md / shop.md の逐字採録、ranking-deli 主源）。
 * 冪等ではない：slug=lovejewelry が既にあれば即中止する。
 * 使い方：LJ_DATA=/tmp/lovejewelry-data.json LJ_PHOTOS=/tmp/lovejewelry-photos \
 *   npx tsx --conditions=react-server --env-file-if-exists=.env scripts/import-lovejewelry.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { closePool, getPool, withTransaction } from "@/server/db";
import { makeMaster, makeDerivatives } from "@/server/media/image";
import { getMediaStorage } from "@/server/media/storage";
import sharp from "sharp";

type Girl = { slug: string; source_id: number; stage_name: string; age: number; height_cm: number; bust_cm: number; cup: string; waist_cm: number; hip_cm: number; type: string | null; qa: Record<string, string>; appeal_override: string | null };
type Data = { girls: Girl[]; photos: Record<string, string[]>; schedule: Record<string, { date: string; start: string; end: string; overnight: boolean }[]> };

// 派遣エリア：源页の表述は「名古屋市中村区近郊に派遣可能」「名古屋市中区近郊に派遣可能」のみ（gaps G-05）。
// 逐区清单は源に存在しないため、この 2 件のみ。交通費は全 0（金額の公開なし）。
const AREAS = ["名古屋市中村区", "名古屋市中区"];
const QA_KEYS = ["趣味", "好きな食べ物", "好きな男性のタイプ", "前職", "責め派・受け派", "性感帯", "得意プレイ", "好きな体位"];

async function main() {
  const data = JSON.parse(await readFile(process.env.LJ_DATA!, "utf8")) as Data;
  const photosRoot = process.env.LJ_PHOTOS!;
  const pool = getPool();
  const { rows: existing } = await pool.query(`SELECT id FROM shops WHERE slug = 'lovejewelry'`);
  const photosOnly = process.env.LJ_PHOTOS_ONLY === "1";
  if (existing.length && !photosOnly) throw new Error("lovejewelry already exists; aborting");
  const { rows: admins } = await pool.query(
    `SELECT user_id AS id FROM user_roles WHERE role = 'manager' AND shop_id = (SELECT id FROM shops WHERE slug = 'komaki') LIMIT 1`,
  );
  const adminId = admins[0].id as string;

  const result = photosOnly
    ? await (async () => {
        const { rows: [shop] } = await pool.query(`SELECT id, corporation_id FROM shops WHERE slug = 'lovejewelry'`);
        const { rows: castRows } = await pool.query(`SELECT id, stage_name FROM casts WHERE home_shop_id = $1`, [shop.id]);
        const byName = new Map(data.girls.map((g) => [g.stage_name, g.slug]));
        const castIds = new Map<string, string>();
        for (const r of castRows) castIds.set(byName.get(r.stage_name)!, r.id);
        return { corporationId: shop.corporation_id as string, shopId: shop.id as string, bookId: "", castIds, shiftCount: -1 };
      })()
    : await withTransaction(async (c) => {
    const { rows: [corp] } = await c.query(`INSERT INTO corporations (name) VALUES ('ラブジュエリー') RETURNING id`);
    const corporationId = corp.id as string;
    // concept は源页に店舗紹介文が無いため NULL（gaps G-09）。is_public は恒久 false（pin 固定インスタンスで公開する）。
    const { rows: [shop] } = await c.query(
      `INSERT INTO shops (corporation_id, slug, name, genre, prefecture, city, area_label, phone, business_type, public_address,
         open_minute, close_minute, day_cutoff_hour, slot_minutes, accepting_reservations, is_public, area_slug, genre_slug, concept)
       VALUES ($1,'lovejewelry','ラブジュエリー','デリヘル','愛知県','名古屋市','名古屋','090-3155-8666','dispatch',NULL,
         600, 1680, 6, 30, true, false, 'nagoya', 'delihel', NULL) RETURNING id`,
      [corporationId],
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

    // 料金（price book v1 published）。指名料は源页に行が無いため photo/main は作らない（gaps G-04）。free 行のみ構造必須で 0 円。
    const { rows: [book] } = await c.query(
      `INSERT INTO price_books (shop_id, version, effective_from, status, published_at, admission_fee_yen, extra_cost_note)
       VALUES ($1, 1, now(), 'draft', NULL, 0, $2) RETURNING id`,
      [shopId, "領収書は発行できません／チェンジ・キャンセルは無料です（別途交通費がかかります）／交通費はエリアにより異なります（詳細はお問い合わせください）"],
    );
    const bookId = book.id as string;
    const courses: [string, number, number][] = [
      ["通常コース", 60, 20000], ["通常コース", 90, 32000], ["通常コース", 120, 44000], ["通常コース", 150, 51000], ["通常コース", 180, 64000],
      ["ホテル代込コース", 60, 23000], ["ホテル代込コース", 90, 35000], ["ホテル代込コース", 120, 47000],
      ["3Pコース", 60, 40000], ["3Pコース", 90, 64000], ["3Pコース", 120, 88000],
      ["花びら回転コース", 120, 40000], ["花びら回転コース", 180, 64000],
      ["お泊りコース（24:00～10:00）", 600, 120000], ["お泊りコース（2:00～10:00）", 480, 100000],
    ];
    for (const [i, [name, minutes, yen]] of courses.entries()) {
      const display = name.includes("お泊り") ? name : `${name}（${minutes}分）`;
      const { rows: [co] } = await c.query(
        `INSERT INTO courses (shop_id, name, minutes, sort) VALUES ($1,$2,$3,$4) RETURNING id`,
        [shopId, display, minutes, i],
      );
      await c.query(`INSERT INTO price_book_courses (price_book_id, shop_id, course_id, amount_yen) VALUES ($1,$2,$3,$4)`, [bookId, shopId, co.id, yen]);
    }
    // 構造必須：pricing/display は全コースに nomination:"free"（フリー指名＝指名なし）の価格を要求し、欠けると NOMINATION_NOT_PRICED で落ちる。
    // free の追加料金 0 円は全店既定（komaki/nukihime とも 0）。源页に指名料の記載が無い photo/main は作らない（gaps G-04）。
    await c.query(`INSERT INTO price_book_nominations (price_book_id, shop_id, code, amount_yen) VALUES ($1,$2,'free',0)`, [bookId, shopId]);
    await c.query(`INSERT INTO price_book_extensions (price_book_id, shop_id, minutes, amount_yen) VALUES ($1,$2,30,12000)`, [bookId, shopId]);
    for (const [i, [name, yen]] of [["コスプレ", 0], ["おもちゃ", 0], ["マッサージ", 0]].entries()) {
      const { rows: [op] } = await c.query(`INSERT INTO options (shop_id, name, sort) VALUES ($1,$2,$3) RETURNING id`, [shopId, name, i]);
      await c.query(`INSERT INTO price_book_options (price_book_id, shop_id, option_id, amount_yen) VALUES ($1,$2,$3,$4)`, [bookId, shopId, op.id, yen]);
    }
    for (const name of AREAS) {
      await c.query(`INSERT INTO price_book_area_fees (price_book_id, shop_id, dispatch_area_id, amount_yen) VALUES ($1,$2,$3,0)`, [bookId, shopId, areaIds.get(name)]);
    }
    await c.query(`UPDATE price_books SET status = 'published', published_at = now() WHERE id = $1`, [bookId]);

    const castIds = new Map<string, string>();
    for (const [i, g] of data.girls.entries()) {
      const appeal = g.appeal_override ?? (QA_KEYS.filter((k) => g.qa[k]).map((k) => `${k}：${g.qa[k]}`).join("\n") || null);
      const { rows: [cast] } = await c.query(
        `INSERT INTO casts (corporation_id, legal_name, home_shop_id, stage_name, age, height_cm, catch_copy,
           profile_public, status, sort, bust_cm, cup, waist_cm, hip_cm, appeal_comment)
         VALUES ($1,$2,$3,$4,$5,$6,$7,true,'active',$8,$9,$10,$11,$12,$13) RETURNING id`,
        [corporationId, g.stage_name, shopId, g.stage_name, g.age, g.height_cm, g.type, i, g.bust_cm, g.cup, g.waist_cm, g.hip_cm, appeal],
      );
      castIds.set(g.slug, cast.id);
    }

    let shiftCount = 0;
    for (const [slug, days] of Object.entries(data.schedule)) {
      const castId = castIds.get(slug)!;
      for (const s of days) {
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

  const storage = getMediaStorage();
  let photoCount = 0;
  const photoReport: Record<string, number> = {};
  for (const g of data.girls) {
    const files = data.photos[g.slug] ?? [];
    photoReport[g.slug] = 0;
    for (const [idx, file] of files.entries()) {
      const raw = await readFile(path.join(photosRoot, g.slug, file));
      // 源图は 300x400 で makeMaster の MIN_EDGE=320 未満のため、母版化の前に 640 幅へ拡大する（画質は表示用途で十分。EXIF は後段 makeMaster で剥離）。
      const meta = await sharp(raw).metadata();
      const input = (meta.width ?? 0) < 640 ? await sharp(raw).resize({ width: 640 }).jpeg({ quality: 92 }).toBuffer() : raw;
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
