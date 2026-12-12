import type { PoolClient } from "pg";
import { addDays, businessDateOf, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import { hashPassword } from "./password";

/**
 * 试点三店的虚构测试数据。全部为虚构：店名后缀、人名、电话、地址都不对应真实主体。
 * 电话一律用 000- 开头的不可拨号码；地址只到市区町村并注明「架空」。
 *
 * 出勤按「种子运行当天的营业日」起 7 天生成，开发时打开页面就有数据。
 */

export const DEV_PASSWORD = "fengsu-dev-pass";

type CastSeed = { key: string; stageName: string; age: number; heightCm: number; catchCopy: string };
type ShopSeed = {
  slug: string;
  name: string;
  genre: string;
  prefecture: string;
  city: string;
  areaLabel: string;
  phone: string;
  publicAddress: string;
  open: string;
  close: string;
  dispatchAreas: { name: string; buffer: number }[];
  courses: { name: string; minutes: number; yen: number }[];
  /** includedFrom：该分钟数以上的コース免费包含（コース连动） */
  options: { name: string; yen: number; includedFrom?: number }[];
  /** 指名料默认四分类（计划书 §7.2；§12-4 客户未拍板，按默认施工） */
  nominations: Record<"free" | "photo" | "net" | "main", number>;
  /** 特別指名料（逐女孩，key = CastSeed.key） */
  castFees: Record<string, number>;
  extensions: { minutes: number; yen: number }[];
  surcharges: { label: string; dayKind: "all" | "weekday" | "weekend_holiday"; from: string; to: string; yen: number }[];
  /** 交通費（按派遣エリア名） */
  areaFees: Record<string, number>;
  admissionFee: number;
  casts: CastSeed[];
};

export const PILOT_SHOPS: ShopSeed[] = [
  {
    slug: "komaki",
    name: "テスト小牧店",
    genre: "店舗型（業種未定・テスト）",
    prefecture: "愛知県",
    city: "小牧市",
    areaLabel: "小牧",
    phone: "000-0000-0001",
    publicAddress: "愛知県小牧市（架空の住所・テスト用）",
    open: "10:00",
    close: "24:00",
    dispatchAreas: [
      { name: "小牧市", buffer: 15 },
      { name: "春日井市", buffer: 30 },
      { name: "犬山市", buffer: 30 },
    ],
    courses: [
      { name: "60分コース", minutes: 60, yen: 15000 },
      { name: "90分コース", minutes: 90, yen: 21000 },
      { name: "120分コース", minutes: 120, yen: 27000 },
    ],
    options: [
      { name: "コスプレA", yen: 1000 },
      { name: "コスプレB", yen: 2000 },
    ],
    nominations: { free: 0, photo: 1000, net: 1000, main: 2000 },
    castFees: { sakura: 1000 },
    extensions: [{ minutes: 30, yen: 8000 }],
    surcharges: [{ label: "土日祝料金", dayKind: "weekend_holiday", from: "10:00", to: "24:00", yen: 1000 }],
    areaFees: { 小牧市: 0, 春日井市: 1000, 犬山市: 2000 },
    admissionFee: 1000,
    casts: [
      { key: "aoi", stageName: "あおい", age: 23, heightCm: 158, catchCopy: "小牧・名古屋の両店で出勤（跨店テスト用）" },
      { key: "hinata", stageName: "ひなた", age: 21, heightCm: 152, catchCopy: "テスト用プロフィール" },
      { key: "sakura", stageName: "さくら", age: 26, heightCm: 163, catchCopy: "テスト用プロフィール" },
      { key: "mio", stageName: "みお", age: 24, heightCm: 155, catchCopy: "テスト用プロフィール" },
    ],
  },
  {
    slug: "gifu",
    name: "テスト岐阜店",
    genre: "店舗型（業種未定・テスト）",
    prefecture: "岐阜県",
    city: "岐阜市",
    areaLabel: "岐阜",
    phone: "000-0000-0002",
    publicAddress: "岐阜県岐阜市（架空の住所・テスト用）",
    open: "11:00",
    close: "25:00",
    dispatchAreas: [
      { name: "岐阜市", buffer: 15 },
      { name: "各務原市", buffer: 30 },
      { name: "大垣市", buffer: 40 },
    ],
    courses: [
      { name: "50分コース", minutes: 50, yen: 13000 },
      { name: "70分コース", minutes: 70, yen: 17000 },
      { name: "100分コース", minutes: 100, yen: 23000 },
    ],
    options: [
      { name: "コスプレA", yen: 1500 },
      { name: "アロマ", yen: 2000 },
    ],
    nominations: { free: -1000, photo: 1000, net: 500, main: 1500 },
    castFees: { kaede: 2000 },
    extensions: [
      { minutes: 15, yen: 4000 },
      { minutes: 30, yen: 7000 },
    ],
    surcharges: [{ label: "深夜料金", dayKind: "all", from: "24:00", to: "25:00", yen: 1000 }],
    areaFees: { 岐阜市: 0, 各務原市: 1000, 大垣市: 2000 },
    admissionFee: 0,
    casts: [
      { key: "yui", stageName: "ゆい", age: 22, heightCm: 150, catchCopy: "テスト用プロフィール" },
      { key: "rin", stageName: "りん", age: 25, heightCm: 160, catchCopy: "テスト用プロフィール" },
      { key: "kaede", stageName: "かえで", age: 28, heightCm: 165, catchCopy: "テスト用プロフィール" },
    ],
  },
  {
    slug: "nagoya",
    name: "テスト名古屋店",
    genre: "店舗型（業種未定・テスト）",
    prefecture: "愛知県",
    city: "名古屋市",
    areaLabel: "名古屋",
    phone: "000-0000-0003",
    publicAddress: "愛知県名古屋市（架空の住所・テスト用）",
    open: "12:00",
    close: "29:30",
    dispatchAreas: [
      { name: "名古屋市中区", buffer: 15 },
      { name: "名古屋市中村区", buffer: 20 },
      { name: "名古屋市東区", buffer: 20 },
    ],
    courses: [
      { name: "60分コース", minutes: 60, yen: 18000 },
      { name: "90分コース", minutes: 90, yen: 25000 },
      { name: "120分コース", minutes: 120, yen: 32000 },
      { name: "150分コース", minutes: 150, yen: 39000 },
    ],
    options: [
      { name: "コスプレA", yen: 2000 },
      { name: "コスプレB", yen: 3000 },
      { name: "アロマ", yen: 2000, includedFrom: 120 },
    ],
    nominations: { free: 0, photo: 2000, net: 1000, main: 3000 },
    castFees: { nana: 3000, saki: 1000 },
    extensions: [{ minutes: 30, yen: 10000 }],
    surcharges: [{ label: "深夜料金", dayKind: "all", from: "24:00", to: "29:30", yen: 2000 }],
    areaFees: { 名古屋市中区: 0, 名古屋市中村区: 1000, 名古屋市東区: 1000 },
    admissionFee: 0,
    casts: [
      // 与小牧店「あおい」是同一个人（cast_person 相同），店内资料独立
      { key: "aoi", stageName: "あおい", age: 23, heightCm: 158, catchCopy: "小牧・名古屋の両店で出勤（跨店テスト用）" },
      { key: "nana", stageName: "なな", age: 27, heightCm: 162, catchCopy: "テスト用プロフィール" },
      { key: "mei", stageName: "めい", age: 20, heightCm: 149, catchCopy: "テスト用プロフィール" },
      { key: "saki", stageName: "さき", age: 29, heightCm: 167, catchCopy: "テスト用プロフィール" },
    ],
  },
];

/** 跨店女孩的 key（同一 cast_person 在小牧与名古屋各有一份店内资料） */
export const CROSS_SHOP_CAST_KEY = "aoi";

/** 每店的常规出勤模板（30 小时制），按 day 轮换；跨店女孩单独排 */
const SHIFT_PATTERNS: Record<string, { start: string; end: string }[]> = {
  komaki: [
    { start: "10:00", end: "16:00" },
    { start: "14:00", end: "20:00" },
    { start: "18:00", end: "24:00" },
  ],
  gifu: [
    { start: "11:00", end: "17:00" },
    { start: "15:00", end: "21:00" },
    { start: "19:00", end: "25:00" },
  ],
  nagoya: [
    { start: "12:00", end: "18:00" },
    { start: "18:00", end: "24:00" },
    { start: "21:00", end: "29:30" },
  ],
};

/** 跨店女孩：同一营业日先小牧 12:00–17:00、再名古屋 19:00–25:00（不重叠）；隔日只在一店 */
function crossShopPlan(dayIndex: number): { shop: string; start: string; end: string }[] {
  if (dayIndex % 2 === 0) {
    return [
      { shop: "komaki", start: "12:00", end: "17:00" },
      { shop: "nagoya", start: "19:00", end: "25:00" },
    ];
  }
  return [{ shop: dayIndex % 4 === 1 ? "komaki" : "nagoya", start: "14:00", end: "22:00" }];
}

export type SeedResult = {
  corporationId: string;
  shopIds: Record<string, string>;
  castPersonIds: Record<string, string>;
  shopCastIds: Record<string, string>; // key: `${shopSlug}:${castKey}`
  userIds: Record<string, string>;
  startDate: string;
};

export async function seed(client: PoolClient, now = new Date(), days = 7): Promise<SeedResult> {
  const startDate = businessDateOf(now);
  const passwordHash = await hashPassword(DEV_PASSWORD);

  const [{ id: corporationId }] = (
    await client.query<{ id: string }>(
      `INSERT INTO corporations (name) VALUES ('テスト興業株式会社（架空）') RETURNING id`,
    )
  ).rows;

  const shopIds: Record<string, string> = {};
  const castPersonIds: Record<string, string> = {};
  const shopCastIds: Record<string, string> = {};
  const userIds: Record<string, string> = {};

  const insertUser = async (loginId: string, displayName: string, castPersonId: string | null = null) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO users (corporation_id, login_id, password_hash, display_name, cast_person_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [corporationId, loginId, passwordHash, displayName, castPersonId],
    );
    userIds[loginId] = rows[0].id;
    return rows[0].id;
  };
  const grant = (userId: string, role: string, shopId: string | null = null) =>
    client.query(`INSERT INTO user_roles (user_id, role, shop_id) VALUES ($1, $2, $3)`, [userId, role, shopId]);

  // 法人级账号
  await grant(await insertUser("hq", "本部（テスト）"), "hq");
  await grant(await insertUser("finance", "経理（テスト）"), "finance");

  for (const s of PILOT_SHOPS) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO shops (corporation_id, slug, name, genre, prefecture, city, area_label, phone,
                          business_type, public_address, open_minute, close_minute, is_public)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'store',$9,$10,$11,true) RETURNING id`,
      [
        corporationId,
        s.slug,
        s.name,
        s.genre,
        s.prefecture,
        s.city,
        s.areaLabel,
        s.phone,
        s.publicAddress,
        parseHourLabel(s.open),
        parseHourLabel(s.close),
      ],
    );
    const shopId = rows[0].id;
    shopIds[s.slug] = shopId;

    const areaIds: Record<string, string> = {};
    for (const [i, a] of s.dispatchAreas.entries()) {
      const { rows: ar } = await client.query<{ id: string }>(
        `INSERT INTO shop_dispatch_areas (shop_id, name, travel_buffer_minutes, sort) VALUES ($1,$2,$3,$4) RETURNING id`,
        [shopId, a.name, a.buffer, i],
      );
      areaIds[a.name] = ar[0].id;
    }

    // 价格簿 v1：先建草稿、填明细，女孩建好后补特別指名料，最后发布（发布后冻结）。
    // 生效于种子当天之前 30 天，确保马上可见。
    const { rows: pb } = await client.query<{ id: string }>(
      `INSERT INTO price_books (shop_id, version, effective_from, note, admission_fee_yen, extra_cost_note)
       VALUES ($1, 1, $2, 'テスト用初期価格', $3, 'ホテル代・カード手数料は別途（テスト表示）') RETURNING id`,
      [shopId, fromBusinessMinutes(addDays(startDate, -30), 0), s.admissionFee],
    );
    const bookId = pb[0].id;
    for (const [i, c] of s.courses.entries()) {
      const { rows: cr } = await client.query<{ id: string }>(
        `INSERT INTO courses (shop_id, name, minutes, sort) VALUES ($1,$2,$3,$4) RETURNING id`,
        [shopId, c.name, c.minutes, i],
      );
      await client.query(
        `INSERT INTO price_book_courses (price_book_id, shop_id, course_id, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, cr[0].id, c.yen],
      );
    }
    for (const [i, o] of s.options.entries()) {
      const { rows: or } = await client.query<{ id: string }>(
        `INSERT INTO options (shop_id, name, sort) VALUES ($1,$2,$3) RETURNING id`,
        [shopId, o.name, i],
      );
      await client.query(
        `INSERT INTO price_book_options (price_book_id, shop_id, option_id, amount_yen, included_from_course_minutes)
         VALUES ($1,$2,$3,$4,$5)`,
        [bookId, shopId, or[0].id, o.yen, o.includedFrom ?? null],
      );
    }
    for (const [code, yen] of Object.entries(s.nominations)) {
      await client.query(
        `INSERT INTO price_book_nominations (price_book_id, shop_id, code, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, code, yen],
      );
    }
    for (const e of s.extensions) {
      await client.query(
        `INSERT INTO price_book_extensions (price_book_id, shop_id, minutes, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, e.minutes, e.yen],
      );
    }
    for (const [i, x] of s.surcharges.entries()) {
      await client.query(
        `INSERT INTO price_book_time_surcharges (price_book_id, shop_id, label, day_kind, from_minute, to_minute,
           amount_yen, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [bookId, shopId, x.label, x.dayKind, parseHourLabel(x.from), parseHourLabel(x.to), x.yen, i],
      );
    }
    for (const [name, yen] of Object.entries(s.areaFees)) {
      await client.query(
        `INSERT INTO price_book_area_fees (price_book_id, shop_id, dispatch_area_id, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, areaIds[name], yen],
      );
    }

    for (const [i, c] of s.casts.entries()) {
      if (!castPersonIds[c.key]) {
        const { rows: cp } = await client.query<{ id: string }>(
          `INSERT INTO cast_persons (corporation_id, legal_name) VALUES ($1, $2) RETURNING id`,
          [corporationId, `架空 実名${c.key}`],
        );
        castPersonIds[c.key] = cp[0].id;
        const uid = await insertUser(`cast.${c.key}`, `${c.stageName}（キャスト）`, cp[0].id);
        await grant(uid, "cast");
      }
      const { rows: sc } = await client.query<{ id: string }>(
        `INSERT INTO shop_casts (shop_id, corporation_id, cast_person_id, stage_name, age, height_cm, catch_copy,
                                 profile_public, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,true,$8) RETURNING id`,
        [shopId, corporationId, castPersonIds[c.key], c.stageName, c.age, c.heightCm, c.catchCopy, i],
      );
      shopCastIds[`${s.slug}:${c.key}`] = sc[0].id;
    }
    for (const [key, yen] of Object.entries(s.castFees)) {
      await client.query(
        `INSERT INTO price_book_cast_fees (price_book_id, shop_id, shop_cast_id, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, shopCastIds[`${s.slug}:${key}`], yen],
      );
    }

    const managerId = await insertUser(`${s.slug}.manager`, `${s.name} 店長（テスト）`);
    await grant(managerId, "manager", shopId);
    await grant(await insertUser(`${s.slug}.staff`, `${s.name} スタッフ（テスト）`), "staff", shopId);
    await client.query(
      `UPDATE price_books SET status = 'published', published_at = now(), published_by = $2 WHERE id = $1`,
      [bookId, managerId],
    );
  }

  // 出勤
  const insertShift = async (shopSlug: string, castKey: string, date: string, start: string, end: string) => {
    await client.query(
      `INSERT INTO shifts (shop_id, shop_cast_id, cast_person_id, period, status, entered_by, confirmed_by, confirmed_at)
       VALUES ($1, $2, $3, tstzrange($4, $5, '[)'), 'confirmed', $6, $7, now())`,
      [
        shopIds[shopSlug],
        shopCastIds[`${shopSlug}:${castKey}`],
        castPersonIds[castKey],
        fromBusinessMinutes(date, parseHourLabel(start)),
        fromBusinessMinutes(date, parseHourLabel(end)),
        userIds[`cast.${castKey}`],
        userIds[`${shopSlug}.manager`],
      ],
    );
  };

  for (let d = 0; d < days; d++) {
    const date = addDays(startDate, d);
    for (const s of PILOT_SHOPS) {
      const pattern = SHIFT_PATTERNS[s.slug];
      const regulars = s.casts.filter((c) => c.key !== CROSS_SHOP_CAST_KEY);
      for (const [i, c] of regulars.entries()) {
        if ((d + i) % 4 === 3) continue; // 每人每 4 天休 1 天
        const p = pattern[(d + i) % pattern.length];
        await insertShift(s.slug, c.key, date, p.start, p.end);
      }
    }
    for (const p of crossShopPlan(d)) await insertShift(p.shop, CROSS_SHOP_CAST_KEY, date, p.start, p.end);
  }

  return { corporationId, shopIds, castPersonIds, shopCastIds, userIds, startDate };
}

/** 清空所有业务表（保留结构与迁移记录）。仅供开发/测试。 */
export async function truncateAll(client: PoolClient): Promise<void> {
  await client.query(`TRUNCATE audit_logs, sessions, user_roles, users, price_quotes, price_book_courses, price_book_nominations,
    price_book_cast_fees, price_book_options, price_book_extensions, price_book_time_surcharges, price_book_area_fees,
    price_books, public_holidays, options,
    courses, shifts, shop_casts, cast_persons, shop_dispatch_areas, shops, corporations RESTART IDENTITY CASCADE`);
}
