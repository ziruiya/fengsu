import type { PoolClient } from "pg";

/**
 * 客人端用的虚构公开资料（0007）：三围、コメント、エリア URL 片段。
 * 部分女孩故意留空某些项，验证客人端以「-」占位（计划书 §5.1）。
 * 业种为测试设定（见 GENRES）；genre_slug = NULL 的店不生成エリア／駅×業種组合页（计划书 §14.2 禁止空壳页）。
 */
const SHOP_JA = "テスト用の店長コメントです。";
const SHOP_ZH = "这是测试用的店长评语。";
const APPEAL_JA = "テスト用のアピールコメントです。";
const APPEAL_ZH = "这是测试用的自我介绍。";

/** コメントは [日文, 中文]；中文空串＝不录入（存 NULL，显示回退日文） */
const PROFILES: Record<
  string,
  { bust?: number; cup?: string; waist?: number; hip?: number; shopComment?: [string, string]; appeal?: [string, string] }
> = {
  aoi: {
    bust: 84, cup: "D", waist: 57, hip: 85,
    shopComment: ["小牧と名古屋で出勤しています（テスト用コメント）。", "在小牧店和名古屋店出勤（测试用评语）。"],
    appeal: ["よろしくお願いします（テスト用）。", "请多关照（测试用）。"],
  },
  hinata: { bust: 80, cup: "C", waist: 55, hip: 82, shopComment: [SHOP_JA, SHOP_ZH] },
  sakura: { bust: 88, cup: "E", waist: 58, hip: 87, shopComment: [SHOP_JA, SHOP_ZH], appeal: [APPEAL_JA, APPEAL_ZH] },
  mio: { cup: "B" },
  yui: { bust: 79, cup: "B", waist: 54, hip: 80 },
  // 只有日文、没有中文：验证 /zh 页面回退显示日文
  rin: { bust: 85, cup: "D", waist: 57, hip: 86, shopComment: [SHOP_JA, ""] },
  kaede: { bust: 90, cup: "F", waist: 59, hip: 89, appeal: [APPEAL_JA, APPEAL_ZH] },
  nana: { bust: 86, cup: "E", waist: 57, hip: 86, shopComment: [SHOP_JA, SHOP_ZH] },
  mei: { bust: 78, cup: "B", waist: 53, hip: 79 },
  saki: { bust: 87, cup: "D", waist: 58, hip: 88, shopComment: [SHOP_JA, SHOP_ZH], appeal: [APPEAL_JA, APPEAL_ZH] },
};

const AREA_SLUGS: Record<string, string> = { komaki: "komaki", gifu: "gifu", nagoya: "nagoya" };

export async function seedGuestSite(
  client: PoolClient,
  ids: { shopIds: Record<string, string>; castIds: Record<string, string> },
): Promise<void> {
  for (const [slug, areaSlug] of Object.entries(AREA_SLUGS)) {
    if (ids.shopIds[slug]) await client.query(`UPDATE shops SET area_slug = $2 WHERE id = $1`, [ids.shopIds[slug], areaSlug]);
  }
  for (const [slug, g] of Object.entries(GENRES)) {
    if (ids.shopIds[slug]) {
      await client.query(`UPDATE shops SET genre_slug = $2, genre = $3, genre_zh = $4 WHERE id = $1`, [ids.shopIds[slug], g.slug, g.ja, g.zh]);
    }
  }
  await seedStations(client, ids.shopIds);
  for (const [key, p] of Object.entries(PROFILES)) {
    if (!ids.castIds[key]) continue;
    await client.query(
      `UPDATE casts SET bust_cm = $2, cup = $3, waist_cm = $4, hip_cm = $5, shop_comment = $6, appeal_comment = $7,
              shop_comment_zh = $8, appeal_comment_zh = $9
        WHERE id = $1`,
      [
        ids.castIds[key],
        p.bust ?? null,
        p.cup ?? null,
        p.waist ?? null,
        p.hip ?? null,
        p.shopComment?.[0] ?? null,
        p.appeal?.[0] ?? null,
        p.shopComment?.[1] || null,
        p.appeal?.[1] || null,
      ],
    );
  }
}

/**
 * 业种（测试设定）：客户尚未确定各店届出种别与业种，这里只为让駅×業種／エリア×業種着陆页有内容可验。
 * 业种名带「テスト設定」，客户确定后改数据即可（genre / genre_zh / genre_slug），不改代码。
 * 两店同业种、一店不同业种：验证组合页只聚合同业种的店。
 */
const GENRES: Record<string, { slug: string; ja: string; zh: string }> = {
  komaki: { slug: "health", ja: "ファッションヘルス（テスト設定）", zh: "时尚保健（测试设定）" },
  gifu: { slug: "health", ja: "ファッションヘルス（テスト設定）", zh: "时尚保健（测试设定）" },
  nagoya: { slug: "esthe", ja: "性感エステ（テスト設定）", zh: "性感美容（测试设定）" },
};

/** 虚构车站（占位）：名称带「テスト駅（仮）」，客户提供真实最寄り駅/派遣可能駅后替换 */
type StationSeed = {
  slug: string;
  name: string;
  nameZh: string;
  prefecture: string;
  prefectureZh: string;
  city: string;
  /** walk＝店舗型的徒歩分；無店舗型时前台不显示徒歩分而显示「派遣可能」 */
  shops: { shop: string; walk: number | null }[];
};
const AICHI = { prefecture: "愛知県", prefectureZh: "爱知县" };
const GIFU = { prefecture: "岐阜県", prefectureZh: "岐阜县" };
// 市名中日同形 → city_zh 留 NULL（回退日文）
const STATIONS: StationSeed[] = [
  { slug: "komaki-test", name: "小牧テスト駅（仮）", nameZh: "小牧测试站（暂定）", ...AICHI, city: "小牧市", shops: [{ shop: "komaki", walk: 5 }] },
  { slug: "komaki-kita-test", name: "小牧北テスト駅（仮）", nameZh: "小牧北测试站（暂定）", ...AICHI, city: "小牧市", shops: [{ shop: "komaki", walk: 12 }] },
  { slug: "gifu-test", name: "岐阜テスト駅（仮）", nameZh: "岐阜测试站（暂定）", ...GIFU, city: "岐阜市", shops: [{ shop: "gifu", walk: 3 }] },
  { slug: "gifu-higashi-test", name: "岐阜東テスト駅（仮）", nameZh: "岐阜东测试站（暂定）", ...GIFU, city: "岐阜市", shops: [{ shop: "gifu", walk: 10 }] },
  { slug: "nagoya-test", name: "名古屋テスト駅（仮）", nameZh: "名古屋测试站（暂定）", ...AICHI, city: "名古屋市", shops: [{ shop: "nagoya", walk: 7 }] },
  { slug: "nagoya-minami-test", name: "名古屋南テスト駅（仮）", nameZh: "名古屋南测试站（暂定）", ...AICHI, city: "名古屋市", shops: [{ shop: "nagoya", walk: 9 }] },
  // 两店共用一站：验证一个车站页聚合多店（同业种两店）
  {
    slug: "kasugai-test", name: "春日井テスト駅（仮）", nameZh: "春日井测试站（暂定）", ...AICHI, city: "春日井市",
    shops: [{ shop: "komaki", walk: 15 }, { shop: "nagoya", walk: 20 }],
  },
  // 跨县两店共用（业种不同）：验证駅×業種页只列该业种的店
  {
    slug: "ichinomiya-test", name: "一宮テスト駅（仮）", nameZh: "一宫测试站（暂定）", ...AICHI, city: "一宮市",
    shops: [{ shop: "gifu", walk: 25 }, { shop: "nagoya", walk: 22 }],
  },
  // 没有任何店关联：不生成页面（禁止空壳页），访问应 404
  { slug: "inuyama-test", name: "犬山テスト駅（仮）", nameZh: "犬山测试站（暂定）", ...AICHI, city: "犬山市", shops: [] },
];

export async function seedStations(client: PoolClient, shopIds: Record<string, string>): Promise<void> {
  for (const [i, st] of STATIONS.entries()) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO stations (slug, name, prefecture, city, sort, name_zh, prefecture_zh) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [st.slug, st.name, st.prefecture, st.city, i, st.nameZh, st.prefectureZh],
    );
    for (const [j, x] of st.shops.entries()) {
      if (!shopIds[x.shop]) continue;
      await client.query(`INSERT INTO shop_stations (shop_id, station_id, walk_minutes, sort) VALUES ($1, $2, $3, $4)`, [
        shopIds[x.shop],
        rows[0].id,
        x.walk,
        j,
      ]);
    }
  }
}
