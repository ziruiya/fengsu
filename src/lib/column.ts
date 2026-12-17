/**
 * 一宮本地一次信息专栏（SEO 深審批 2026-12-17 第 12 项）。
 * 記事はコード内コンテンツとして管理する（月 1–2 篇ペースでここへ追加）。
 * 内容は実在の地理・交通情報のみ。店舗のサービス事実は書かない。
 */
export type ColumnArticle = {
  /** 対象店舗 slug（未指定＝全店共通）。一宮固有記事が第二店サイトへ漏れるのを防ぐ（2026-12-17 豊田批）。 */
  shopSlug?: string;
  slug: string;
  title: string;
  description: string;
  /** 公開日（固定日付。lastmod の偽造を避けるため構築時刻は使わない） */
  publishedAt: string;
  /** sitemap lastmod 用（publishedAt の実日付） */
  publishedDate: Date;
  sections: { heading: string; paragraphs: string[] }[];
};

export const COLUMN_HEADING = "一宮エリアガイド";

export const columnArticles: ColumnArticle[] = [
  {
    shopSlug: "komaki",
    slug: "ichinomiya-station-guide",
    title: "尾張一宮駅周辺への派遣ガイド",
    description:
      "一宮市・尾張一宮駅周辺でデリヘルをご利用の方へ。駅と周辺のホテル、到着までの目安、ご利用の流れをまとめました。",
    publishedAt: "2026-12-17",
    publishedDate: new Date("2026-12-17T00:00:00+09:00"),
    sections: [
      {
        heading: "尾張一宮駅と周辺エリア",
        paragraphs: [
          "尾張一宮駅は、JR東海道本線と名鉄名古屋本線・尾西線が乗り入れる一宮市の中心駅です。駅ビル「i-ビル」をはじめ、駅前には商店街や飲食店が広がり、市内でも人の集まるエリアです。名古屋駅からはJR東海道本線の快速・新快速で約10分、名鉄名古屋本線でも名古屋方面と結ばれており、市外からお越しの方にも分かりやすい待ち合わせ・滞在の拠点です。",
          "駅の北側には本町商店街のアーケードが続き、その先に真清田神社があります。真清田神社は尾張国の一宮とされる神社で、一宮市の市名の由来にもなったとされています。駅から徒歩圏内のため、出張やご旅行の合間に市内を散策される方も多いエリアです。",
        ],
      },
      {
        heading: "駅前のホテルについて",
        paragraphs: [
          "尾張一宮駅の東口・西口周辺にはビジネスホテルが点在し、出張や観光で一宮に滞在される方の派遣先として多くご利用いただいています。ホテルへ派遣する場合は、チェックインを済ませてお部屋が決まってからお電話いただくと、その後の手配がスムーズです。ホテル名とお部屋の場所が分かると、到着までのご案内もしやすくなります。",
          "駅前以外の市内各所のホテルや、ご自宅・マンションへの派遣にも対応しています。派遣エリアの全体像は「一宮市のデリヘル」ページの派遣エリア案内をご覧ください。",
        ],
      },
      {
        heading: "到着までの目安",
        paragraphs: [
          "尾張一宮駅周辺は、市内でも比較的早く到着できるエリアです。ただし、到着までの時間は派遣先の場所・時間帯・道路の混み具合によって前後します。国道22号沿いや駅前通りは時間帯によって混雑するため、お急ぎの場合はできるだけ早めにお電話ください。ご予約の際に、その時点でのおおよその到着目安をお伝えします。",
          "名古屋方面からお越しの場合も、名古屋市内への派遣に対応しています。名古屋市内はエリアによって到着目安が大きく異なりますので、詳しくはお電話でお問い合わせください。",
        ],
      },
      {
        heading: "ご利用の流れ",
        paragraphs: [
          "ご利用は3ステップです。まず「女の子一覧」や「本日の出勤」で気になる女の子をお選びください。次に、空き時間をご確認のうえ、お電話でご予約ください。最後に、ご指定の場所（ご自宅・ホテル等）でお待ちください。ご予約後、店舗から確認のお電話をいたします。営業時間は10:00〜翌4:00です。",
          "18歳未満の方（高校生を含みます）のご利用は固くお断りしています。その他、料金の目安は料金ページ、よくあるご質問は一宮市のデリヘルページにまとめていますので、あわせてご覧ください。",
        ],
      },
    ],
  },
];

export function getColumnArticle(slug: string): ColumnArticle | undefined {
  return columnArticles.find((a) => a.slug === slug);
}

/** 本站向けコラム（対象店舗が本站の記事＋全店共通記事のみ） */
export function columnArticlesForSite(shopSlug: string | null | undefined): ColumnArticle[] {
  return columnArticles.filter((a) => !a.shopSlug || a.shopSlug === shopSlug);
}

/** コラム見出し（店舗別。記事が無い店舗では呼び出し側がセクション自体を出さない） */
export function columnHeadingForSite(shopSlug: string | null | undefined): string {
  return shopSlug === "komaki" ? COLUMN_HEADING : "エリアガイド";
}
