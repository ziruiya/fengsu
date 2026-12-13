import type { PoolClient } from "pg";
import { addDays, businessDateOf, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import { hashPassword } from "./password";
import { seedGuestSite } from "./seed-guest";

/**
 * 试点三店的虚构测试数据。全部为虚构：店名后缀、人名、电话、地址都不对应真实主体。
 * 电话一律用 000- 开头的不可拨号码；地址只到市区町村并注明「架空」。
 *
 * 出勤按「种子运行当天的营业日」起 7 天生成，开发时打开页面就有数据。
 */

export const DEV_PASSWORD = "fengsu-dev-pass";

/**
 * 种子数据的中文（简体）对照。key＝日文原文；查不到时中文列留 NULL（显示回退日文）。
 * 「N分コース」按规则转「N分钟套餐」。人名（源氏名）不翻译。
 */
const SEED_ZH: Record<string, string> = {
  "テスト興業株式会社（架空）": "测试兴业股份公司（虚构）",
  小牧店: "小牧店",
  岐阜店: "岐阜店",
  名古屋店: "名古屋店",
  "デリヘル": "派遣型",
  愛知県: "爱知县",
  岐阜県: "岐阜县",
  "愛知県小牧市（架空の住所・テスト用）": "爱知县小牧市（虚构地址／测试用）",
  "岐阜県岐阜市（架空の住所・テスト用）": "岐阜县岐阜市（虚构地址／测试用）",
  "愛知県名古屋市（架空の住所・テスト用）": "爱知县名古屋市（虚构地址／测试用）",
  春日井市: "春日井市",
  各務原市: "各务原市",
  名古屋市中村区: "名古屋市中村区",
  名古屋市東区: "名古屋市东区",
  コスプレA: "角色扮演A",
  コスプレB: "角色扮演B",
  アロマ: "香薰",
  土日祝料金: "周末及节假日加价",
  深夜料金: "深夜加价",
  "ホテル代・カード手数料は別途（テスト表示）": "酒店费、刷卡手续费另计（测试显示）",
  "小牧所属・名古屋へも応援出勤（テスト用）": "所属小牧，也去名古屋支援出勤（测试用）",
  テスト用プロフィール: "测试用简介",
};

const EXTRA_COST_NOTE = "ホテル代・カード手数料は別途（テスト表示）";

export function seedZh(ja: string): string | null {
  const course = /^(\d+)分コース$/.exec(ja);
  if (course) return `${course[1]}分钟套餐`;
  return SEED_ZH[ja] ?? null;
}

/** 女孩（一人一身份）。挂在哪家店的 casts 下，那家店就是她的所属店（ホーム）。 */
type CastSeed = {
  key: string;
  stageName: string;
  age: number;
  heightCm: number;
  catchCopy: string;
  /** 特別指名料（跟人走，全连锁一个价） */
  specialFee?: number;
};
type ShopSeed = {
  slug: string;
  name: string;
  genre: string;
  prefecture: string;
  city: string;
  areaLabel: string;
  concept?: string;
  conceptZh?: string;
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
    concept: "小牧の住宅街からほど近く、落ち着いた時間をお届けする出張専門店です。ご希望の時間と派遣先をお知らせいただければ、受付スタッフが空き状況をご案内します。初めての方も、まずはお電話でご相談ください。",
    conceptZh: "位于小牧住宅区附近的出张派遣专门店，为您送上安稳舒适的时光。告诉我们希望的时间与派遣地点，接待人员会为您介绍空档情况。初次使用的客人也欢迎先来电咨询。",
    name: "小牧店",
    genre: "デリヘル",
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
    extensions: [{ minutes: 30, yen: 8000 }],
    surcharges: [{ label: "土日祝料金", dayKind: "weekend_holiday", from: "10:00", to: "24:00", yen: 1000 }],
    areaFees: { 小牧市: 0, 春日井市: 1000, 犬山市: 2000 },
    admissionFee: 1000,
    casts: [
      // 所属＝小牧，名古屋へ応援出勤（跨店テスト用）
      { key: "aoi", stageName: "あおい", age: 23, heightCm: 158, catchCopy: "小牧所属・名古屋へも応援出勤（テスト用）" },
      { key: "hinata", stageName: "ひなた", age: 21, heightCm: 152, catchCopy: "テスト用プロフィール" },
      { key: "sakura", stageName: "さくら", age: 26, heightCm: 163, catchCopy: "テスト用プロフィール", specialFee: 1000 },
      { key: "mio", stageName: "みお", age: 24, heightCm: 155, catchCopy: "テスト用プロフィール" },
    ],
  },
  {
    slug: "gifu",
    concept: "岐阜の街に寄り添う、和の趣を大切にした出張専門店です。派遣先のエリアに合わせて交通費を明示し、追加のご相談にも丁寧にお答えします。ゆったりとしたひとときをお過ごしください。",
    conceptZh: "扎根岐阜的出张派遣专门店，重视和风情趣。会按派遣区域明示交通费，其他咨询也会认真答复。愿您度过一段悠然时光。",
    name: "岐阜店",
    genre: "デリヘル",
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
      { key: "kaede", stageName: "かえで", age: 28, heightCm: 165, catchCopy: "テスト用プロフィール", specialFee: 2000 },
    ],
  },
  {
    slug: "nagoya",
    concept: "名古屋の夜に寄り添う出張専門店です。ホテル・ご自宅などご指定の場所へ、受付から到着までをスタッフが一貫してご案内します。ご予約はお電話での確認後に確定となります。",
    conceptZh: "陪伴名古屋夜晚的出张派遣专门店。可前往酒店、住所等指定地点，从接待到到达由工作人员一贯为您介绍。预约在电话确认后正式成立。",
    name: "名古屋店",
    genre: "デリヘル",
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
    extensions: [{ minutes: 30, yen: 10000 }],
    surcharges: [{ label: "深夜料金", dayKind: "all", from: "24:00", to: "29:30", yen: 2000 }],
    areaFees: { 名古屋市中区: 0, 名古屋市中村区: 1000, 名古屋市東区: 1000 },
    admissionFee: 0,
    casts: [
      { key: "nana", stageName: "なな", age: 27, heightCm: 162, catchCopy: "テスト用プロフィール", specialFee: 3000 },
      { key: "mei", stageName: "めい", age: 20, heightCm: 149, catchCopy: "テスト用プロフィール" },
      { key: "saki", stageName: "さき", age: 29, heightCm: 167, catchCopy: "テスト用プロフィール", specialFee: 1000 },
    ],
  },
];

/** 跨店女孩：所属小牧，去名古屋応援（一人一身份，个人页全连锁一个） */
export const CROSS_SHOP_CAST_KEY = "aoi";

/**
 * 同日跨店移动缓冲（计划书 §15.5）：法人默认 60 分；岐阜与爱知两店之间按店对覆盖为 90 分（测试设定）。
 */
export const TRAVEL_BUFFER_DEFAULT_MINUTES = 60;
export const TRAVEL_BUFFER_OVERRIDES: { a: string; b: string; minutes: number }[] = [
  { a: "gifu", b: "komaki", minutes: 90 },
  { a: "gifu", b: "nagoya", minutes: 90 },
];

/** バック合同（虚构的测试口径）：コース 50%、指名料/特別指名料 100%、オプション 50%、延長 50%。 */
export const DEFAULT_CONTRACT_RULES: { lineKind: string; rateBp: number; fixedYen?: number }[] = [
  { lineKind: "course", rateBp: 5000 },
  { lineKind: "nomination", rateBp: 10000 },
  { lineKind: "cast_fee", rateBp: 10000 },
  { lineKind: "option", rateBp: 5000 },
  { lineKind: "extension", rateBp: 5000 },
];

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

/** 跨店女孩：同一营业日先小牧（所属）12:00–17:00、移动后名古屋（応援）19:00–25:00；隔日只在一店 */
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
  /** key = CastSeed.key（一人一身份） */
  castIds: Record<string, string>;
  /** key = CastSeed.key → 所属店 slug */
  homeShopOf: Record<string, string>;
  userIds: Record<string, string>;
  startDate: string;
};

export async function seed(client: PoolClient, now = new Date(), days = 7): Promise<SeedResult> {
  const startDate = businessDateOf(now);
  const passwordHash = await hashPassword(DEV_PASSWORD);

  const [{ id: corporationId }] = (
    await client.query<{ id: string }>(
      `INSERT INTO corporations (name, name_zh, cross_shop_travel_buffer_minutes)
       VALUES ('テスト興業株式会社（架空）', $2, $1) RETURNING id`,
      [TRAVEL_BUFFER_DEFAULT_MINUTES, seedZh("テスト興業株式会社（架空）")],
    )
  ).rows;

  const shopIds: Record<string, string> = {};
  const castIds: Record<string, string> = {};
  const homeShopOf: Record<string, string> = {};
  const userIds: Record<string, string> = {};

  const insertUser = async (loginId: string, displayName: string, castId: string | null = null) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO users (corporation_id, login_id, password_hash, display_name, cast_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [corporationId, loginId, passwordHash, displayName, castId],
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
                          business_type, public_address, open_minute, close_minute, is_public,
                          name_zh, genre_zh, prefecture_zh, city_zh, area_label_zh, public_address_zh, concept, concept_zh)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'dispatch',$9,$10,$11,true,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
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
        seedZh(s.name),
        seedZh(s.genre),
        seedZh(s.prefecture),
        seedZh(s.city),
        seedZh(s.areaLabel),
        seedZh(s.publicAddress),
        s.concept ?? null,
        s.conceptZh ?? null,
      ],
    );
    const shopId = rows[0].id;
    shopIds[s.slug] = shopId;

    const areaIds: Record<string, string> = {};
    for (const [i, a] of s.dispatchAreas.entries()) {
      const { rows: ar } = await client.query<{ id: string }>(
        `INSERT INTO shop_dispatch_areas (shop_id, name, name_zh, travel_buffer_minutes, sort) VALUES ($1,$2,$5,$3,$4) RETURNING id`,
        [shopId, a.name, a.buffer, i, seedZh(a.name)],
      );
      areaIds[a.name] = ar[0].id;
    }

    // 价格簿 v1：先建草稿、填明细，最后发布（发布后冻结）。特別指名料跟人走，不在店铺价格簿里。
    // 生效于种子当天之前 30 天，确保马上可见。
    const { rows: pb } = await client.query<{ id: string }>(
      `INSERT INTO price_books (shop_id, version, effective_from, note, admission_fee_yen, extra_cost_note, extra_cost_note_zh)
       VALUES ($1, 1, $2, 'テスト用初期価格', $3, $4, $5) RETURNING id`,
      [shopId, fromBusinessMinutes(addDays(startDate, -30), 0), s.admissionFee, EXTRA_COST_NOTE, seedZh(EXTRA_COST_NOTE)],
    );
    const bookId = pb[0].id;
    for (const [i, c] of s.courses.entries()) {
      const { rows: cr } = await client.query<{ id: string }>(
        `INSERT INTO courses (shop_id, name, name_zh, minutes, sort) VALUES ($1,$2,$5,$3,$4) RETURNING id`,
        [shopId, c.name, c.minutes, i, seedZh(c.name)],
      );
      await client.query(
        `INSERT INTO price_book_courses (price_book_id, shop_id, course_id, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, cr[0].id, c.yen],
      );
    }
    for (const [i, o] of s.options.entries()) {
      const { rows: or } = await client.query<{ id: string }>(
        `INSERT INTO options (shop_id, name, name_zh, sort) VALUES ($1,$2,$4,$3) RETURNING id`,
        [shopId, o.name, i, seedZh(o.name)],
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
        `INSERT INTO price_book_time_surcharges (price_book_id, shop_id, label, label_zh, day_kind, from_minute, to_minute,
           amount_yen, sort) VALUES ($1,$2,$3,$9,$4,$5,$6,$7,$8)`,
        [bookId, shopId, x.label, x.dayKind, parseHourLabel(x.from), parseHourLabel(x.to), x.yen, i, seedZh(x.label)],
      );
    }
    for (const [name, yen] of Object.entries(s.areaFees)) {
      await client.query(
        `INSERT INTO price_book_area_fees (price_book_id, shop_id, dispatch_area_id, amount_yen) VALUES ($1,$2,$3,$4)`,
        [bookId, shopId, areaIds[name], yen],
      );
    }

    for (const [i, c] of s.casts.entries()) {
      const { rows: cr } = await client.query<{ id: string }>(
        `INSERT INTO casts (corporation_id, legal_name, home_shop_id, stage_name, age, height_cm, catch_copy,
                            catch_copy_zh, profile_public, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$9,true,$8) RETURNING id`,
        [corporationId, `架空 実名${c.key}`, shopId, c.stageName, c.age, c.heightCm, c.catchCopy, i, seedZh(c.catchCopy)],
      );
      castIds[c.key] = cr[0].id;
      homeShopOf[c.key] = s.slug;
      await grant(await insertUser(`cast.${c.key}`, `${c.stageName}（キャスト）`, cr[0].id), "cast");
      if (c.specialFee !== undefined) {
        await client.query(
          `INSERT INTO cast_special_fees (cast_id, amount_yen, effective_from, note) VALUES ($1, $2, $3, 'テスト用初期価格')`,
          [cr[0].id, c.specialFee, fromBusinessMinutes(addDays(startDate, -30), 0)],
        );
      }
      const { rows: ct } = await client.query<{ id: string }>(
        `INSERT INTO cast_contracts (cast_id, version, effective_from, note) VALUES ($1, 1, $2, 'テスト用合同') RETURNING id`,
        [cr[0].id, fromBusinessMinutes(addDays(startDate, -30), 0)],
      );
      for (const r of DEFAULT_CONTRACT_RULES) {
        await client.query(
          `INSERT INTO cast_contract_rules (contract_id, line_kind, rate_bp, fixed_yen) VALUES ($1, $2, $3, $4)`,
          [ct[0].id, r.lineKind, r.rateBp, r.fixedYen ?? 0],
        );
      }
    }

    const managerId = await insertUser(`${s.slug}.manager`, `${s.name} 店長（テスト）`);
    await grant(managerId, "manager", shopId);
    await grant(await insertUser(`${s.slug}.staff`, `${s.name} スタッフ（テスト）`), "staff", shopId);
    await client.query(
      `UPDATE price_books SET status = 'published', published_at = now(), published_by = $2 WHERE id = $1`,
      [bookId, managerId],
    );
  }

  for (const o of TRAVEL_BUFFER_OVERRIDES) {
    const [x, y] = [shopIds[o.a], shopIds[o.b]].sort();
    await client.query(
      `INSERT INTO shop_travel_buffers (corporation_id, shop_a_id, shop_b_id, minutes) VALUES ($1, $2, $3, $4)`,
      [corporationId, x, y, o.minutes],
    );
  }

  // 出勤：勤務店店长确认；応援（勤務店≠所属店）另由所属店店长确认、本人已确认
  const insertShift = async (shopSlug: string, castKey: string, date: string, start: string, end: string) => {
    const ouen = homeShopOf[castKey] !== shopSlug;
    await client.query(
      `INSERT INTO shifts (shop_id, cast_id, period, status, entered_by, host_approved_by, host_approved_at,
                           home_approved_by, home_approved_at, cast_response, cast_responded_at)
       VALUES ($1, $2, tstzrange($3, $4, '[)'), 'confirmed', $5, $6, now(),
               $7, CASE WHEN $7::uuid IS NULL THEN NULL ELSE now() END,
               CASE WHEN $8 THEN 'acknowledged' END, CASE WHEN $8 THEN now() END)`,
      [
        shopIds[shopSlug],
        castIds[castKey],
        fromBusinessMinutes(date, parseHourLabel(start)),
        fromBusinessMinutes(date, parseHourLabel(end)),
        userIds[`cast.${castKey}`],
        userIds[`${shopSlug}.manager`],
        ouen ? userIds[`${homeShopOf[castKey]}.manager`] : null,
        ouen,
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

  await seedGuestSite(client, { shopIds, castIds });

  return { corporationId, shopIds, castIds, homeShopOf, userIds, startDate };
}

/** 清空所有业务表（保留结构与迁移记录）。仅供开发/测试。 */
export async function truncateAll(client: PoolClient): Promise<void> {
  await client.query(`TRUNCATE audit_logs, sessions, user_roles, users, price_quotes, price_book_courses, price_book_nominations,
    price_book_options, price_book_extensions, price_book_time_surcharges, price_book_area_fees,
    price_books, public_holidays, options, courses, cast_special_fees, cast_contract_rules, cast_contracts,
    booking_settlements, booking_followup_tasks, shift_cancel_requests, cast_absences, cast_home_shop_history,
    shifts, casts, shop_travel_buffers, shop_stations, stations, shop_dispatch_areas, shops, corporations RESTART IDENTITY CASCADE`);
}
