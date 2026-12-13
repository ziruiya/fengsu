// All data below is fictional. No real people, shops, phone numbers or addresses.
// Demo clock: 2026-12-13 (Sun) 19:12. Times are "HH:MM" strings on the business day; 24:00+ means past midnight.

export const NOW = "19:12";
export const TODAY = "12/13(日)";
export const NOW_WINDOW_MIN = 30; // D-3 「今すぐ」= 30 分以内（店ごとに設定可）

export type ShopId = "komaki" | "gifu" | "nagoya";

export interface PriceRow { label: string; price: number; note?: string }
export interface Shop {
  id: ShopId;
  name: string; // 小牧店
  pref: string; // 愛知県小牧市
  kind: string; // デリヘル（無店舗型）
  hours: string; // 10:00〜24:00
  opensTomorrow: string; // 10:00
  tel: string;
  hero: string; // public path without size/extension
  areasShort: string; // 小牧市・春日井市・犬山市
  concept: string;
  courses: PriceRow[];
  nominations: PriceRow[];
  areas: PriceRow[];
  options: PriceRow[];
  admission: number;
  coupon: { title: string; cond: string; until: string; amount: number };
  stats: { now: number; free: number; working: number };
}

const NOMS: PriceRow[] = [
  { label: "写真指名", price: 1000 },
  { label: "ネット指名", price: 1000 },
  { label: "本指名", price: 2000 },
];

export const SHOPS: Shop[] = [
  {
    id: "komaki", name: "小牧店", pref: "愛知県小牧市", kind: "デリヘル（無店舗型）", hours: "10:00〜24:00", opensTomorrow: "10:00",
    tel: "000-0000-0001", hero: "img/komaki-hero", areasShort: "小牧市・春日井市・犬山市",
    concept: "小牧の住宅街からほど近く、落ち着いた時間をお届けする出張専門店です。ご希望の時間と派遣先をお知らせいただければ、受付スタッフが空き状況をご案内します。",
    courses: [{ label: "60分コース", price: 15000 }, { label: "90分コース", price: 21000 }, { label: "120分コース", price: 27000 }],
    nominations: NOMS,
    areas: [{ label: "小牧市", price: 0 }, { label: "春日井市", price: 1000 }, { label: "犬山市", price: 2000 }],
    options: [{ label: "コスプレA", price: 1000 }, { label: "コスプレB", price: 2000 }, { label: "延長30分", price: 8000 }, { label: "入会金（初回のみ）", price: 1000 }],
    admission: 1000,
    coupon: { title: "ネット予約限定 1,000円引き", cond: "90分以上のコースで使えます。予約の最後の画面で自動適用されます。", until: "2026/12/31", amount: 1000 },
    stats: { now: 3, free: 9, working: 14 },
  },
  {
    id: "gifu", name: "岐阜店", pref: "岐阜県岐阜市", kind: "デリヘル（無店舗型）", hours: "11:00〜25:00", opensTomorrow: "11:00",
    tel: "000-0000-0002", hero: "img/gifu-hero", areasShort: "岐阜市・各務原市・大垣市",
    concept: "岐阜駅周辺から長良川沿いまで、ご自宅・ホテルへお伺いします。深夜1時まで受付しています。",
    courses: [{ label: "60分コース", price: 14000 }, { label: "90分コース", price: 20000 }, { label: "120分コース", price: 26000 }],
    nominations: NOMS,
    areas: [{ label: "岐阜市", price: 0 }, { label: "各務原市", price: 1000 }, { label: "大垣市", price: 2000 }],
    options: [{ label: "コスプレA", price: 1000 }, { label: "延長30分", price: 8000 }, { label: "入会金（初回のみ）", price: 1000 }],
    admission: 1000,
    coupon: { title: "平日昼割 1,000円引き", cond: "平日 11:00〜16:00 開始のご予約に使えます。", until: "2026/12/31", amount: 1000 },
    stats: { now: 2, free: 7, working: 12 },
  },
  {
    id: "nagoya", name: "名古屋店", pref: "愛知県名古屋市", kind: "デリヘル（無店舗型）", hours: "12:00〜29:00", opensTomorrow: "12:00",
    tel: "000-0000-0003", hero: "img/nagoya-hero", areasShort: "中区・東区・中村区・千種区",
    concept: "名古屋市中心部のホテル・ご自宅へ。早朝5時まで受付しています。",
    courses: [{ label: "60分コース", price: 16000 }, { label: "90分コース", price: 22000 }, { label: "120分コース", price: 29000 }],
    nominations: NOMS,
    areas: [{ label: "中区・東区", price: 0 }, { label: "中村区", price: 0 }, { label: "千種区", price: 1000 }],
    options: [{ label: "コスプレA", price: 1000 }, { label: "コスプレB", price: 2000 }, { label: "延長30分", price: 9000 }, { label: "入会金（初回のみ）", price: 1000 }],
    admission: 1000,
    coupon: { title: "ネット予約限定 1,000円引き", cond: "90分以上のコースで使えます。", until: "2026/12/31", amount: 1000 },
    stats: { now: 4, free: 11, working: 13 },
  },
];
export const shopById = (id: string | null | undefined) => SHOPS.find((s) => s.id === id) ?? SHOPS[0];

/** Today's state strip on a cast card. */
export type CastState =
  | { kind: "now"; at: string } // 19:30〜ご案内可（今すぐ）
  | { kind: "busy"; freeAt: string } // 接客中 20:40〜空き
  | { kind: "next"; at: string } // 次回 21:00〜
  | { kind: "closed" }; // 本日受付終了

export interface Cast {
  id: string;
  name: string; // みお
  age: number;
  sizes: string; // T155・B88(E)・W56・H83
  shop: ShopId; // the shop she works at today
  home: ShopId; // 所属
  isNew?: boolean;
  support?: boolean; // 応援 (home ≠ shop)
  photo: boolean; // false → 「写真準備中」 with vertical name
  tone: [string, string, string]; // portrait background / hair / skin-top (placeholder silhouette only)
  price60: number; // 60分 〜 (最低コース・指名料別, R-04)
  state: CastState;
  comment: string; // 店長コメント
  pick?: string; // 店長のおすすめ一言
  profile: { type: string; hobby: string; hours: string };
}

const T = (bg: string, hair: string, body: string): [string, string, string] => [bg, hair, body];

export const CASTS: Cast[] = [
  // 小牧店 — 12 shown today (order = open first, closed last)
  { id: "mio", name: "みお", age: 24, sizes: "T155・B88(E)・W56・H83", shop: "komaki", home: "komaki", isNew: true, photo: true, tone: T("#e7d9cc", "#4a3328", "#c9ab96"), price60: 15000, state: { kind: "now", at: "19:30" }, comment: "落ち着いた話し方で、初めての方にも人気です。", pick: "「落ち着いた話し方で、初めての方にも人気です。」", profile: { type: "おっとり・聞き上手", hobby: "カフェ巡り、映画", hours: "主に 18:00〜24:00" } },
  { id: "ema", name: "えま", age: 24, sizes: "T164・B91(F)・W56・H83", shop: "komaki", home: "komaki", photo: true, tone: T("#d3dbd6", "#2c302e", "#a9b5ae"), price60: 15000, state: { kind: "now", at: "19:30" }, comment: "明るく気さくな性格。会話を楽しみたい方に。", pick: "「明るく気さくな性格。会話を楽しみたい方に。」", profile: { type: "明るい・話し上手", hobby: "カラオケ", hours: "主に 17:00〜23:00" } },
  { id: "kirara", name: "きらら", age: 21, sizes: "T157・B92(F)・W55・H91", shop: "komaki", home: "nagoya", support: true, photo: false, tone: T("#f1e4dc", "#7a3a2c", "#d9b8a6"), price60: 15000, state: { kind: "now", at: "19:40" }, comment: "名古屋店から本日だけの応援です。", profile: { type: "元気・人懐っこい", hobby: "ネイル", hours: "名古屋店 12:00〜 / 応援時のみ小牧店" } },
  { id: "shizuku", name: "しずく", age: 28, sizes: "T150・B80(B)・W54・H80", shop: "komaki", home: "komaki", photo: true, tone: T("#ead8d0", "#5b2a26", "#c4968b"), price60: 15000, state: { kind: "busy", freeAt: "20:40" }, comment: "丁寧な気配りが自慢。リピーターの多い一人です。", pick: "「丁寧な気配りが自慢。リピーターの多い一人です。」", profile: { type: "大人っぽい・丁寧", hobby: "料理", hours: "主に 17:00〜23:00" } },
  { id: "kanon", name: "かのん", age: 25, sizes: "T162・B80(B)・W57・H85", shop: "komaki", home: "komaki", isNew: true, photo: true, tone: T("#f0dfe2", "#6e2a3e", "#cf9ea8"), price60: 15000, state: { kind: "next", at: "20:30" }, comment: "入店2週目。ゆっくりお話しするのが好きです。", profile: { type: "癒し系", hobby: "読書", hours: "主に 20:00〜24:00" } },
  { id: "tsumugi", name: "つむぎ", age: 20, sizes: "T154・B88(E)・W59・H80", shop: "komaki", home: "komaki", photo: false, tone: T("#f1e4dc", "#7a3a2c", "#d9b8a6"), price60: 15000, state: { kind: "next", at: "21:00" }, comment: "笑顔がかわいい二十歳。", profile: { type: "かわいい系", hobby: "アニメ", hours: "主に 19:00〜24:00" } },
  { id: "kokona", name: "ここな", age: 20, sizes: "T164・B87(E)・W54・H78", shop: "komaki", home: "komaki", photo: true, tone: T("#d8e0e6", "#2b4150", "#9fb2bf"), price60: 15000, state: { kind: "next", at: "21:30" }, comment: "スタイル抜群のモデル系。", profile: { type: "クール", hobby: "ジム", hours: "主に 21:00〜24:00" } },
  { id: "aoi", name: "あおい", age: 23, sizes: "T158・B84(D)・W57・H85", shop: "komaki", home: "komaki", photo: true, tone: T("#dcd6e6", "#3a3048", "#b1a3c4"), price60: 15000, state: { kind: "next", at: "22:30" }, comment: "常連様の多い本指名率トップ。", profile: { type: "お姉さん", hobby: "ワイン", hours: "主に 19:00〜24:00" } },
  { id: "riko", name: "りこ", age: 25, sizes: "T165・B80(B)・W56・H88", shop: "komaki", home: "komaki", photo: true, tone: T("#ece2d3", "#4c3826", "#cbb393"), price60: 16000, state: { kind: "next", at: "23:00" }, comment: "深夜帯の看板。", profile: { type: "大人っぽい", hobby: "ドライブ", hours: "主に 22:00〜24:00" } },
  { id: "hinata", name: "ひなた", age: 21, sizes: "T152・B80(C)・W55・H82", shop: "komaki", home: "komaki", photo: false, tone: T("#f1e4dc", "#7a3a2c", "#d9b8a6"), price60: 15000, state: { kind: "closed" }, comment: "昼の部の人気者。", profile: { type: "明るい", hobby: "旅行", hours: "主に 11:00〜17:00" } },
  { id: "sakura", name: "さくら", age: 26, sizes: "T163・B88(E)・W58・H87", shop: "komaki", home: "komaki", photo: true, tone: T("#e3dbd2", "#2d2622", "#bfae9c"), price60: 16000, state: { kind: "closed" }, comment: "安定感のあるベテラン。", profile: { type: "大人っぽい", hobby: "ヨガ", hours: "主に 12:00〜19:00" } },
  { id: "maria", name: "まりあ", age: 27, sizes: "T167・B79(B)・W57・H85", shop: "komaki", home: "komaki", photo: false, tone: T("#f1e4dc", "#7a3a2c", "#d9b8a6"), price60: 17000, state: { kind: "closed" }, comment: "長身のスレンダー美人。", profile: { type: "スレンダー", hobby: "ダンス", hours: "主に 11:00〜17:30" } },
  // 岐阜店
  { id: "rin", name: "りん", age: 25, sizes: "T160・B86(D)・W57・H86", shop: "gifu", home: "gifu", photo: true, tone: T("#e9d8d2", "#5c2c2c", "#c79a90"), price60: 14000, state: { kind: "now", at: "19:30" }, comment: "岐阜店の看板。", profile: { type: "清楚", hobby: "お菓子作り", hours: "主に 17:00〜24:00" } },
  { id: "moe", name: "もえ", age: 22, sizes: "T153・B85(D)・W56・H84", shop: "gifu", home: "gifu", isNew: true, photo: true, tone: T("#d6dcd8", "#2a2c2b", "#a8b1ac"), price60: 14000, state: { kind: "now", at: "19:40" }, comment: "新人さん。ゆっくりお話ししましょう。", profile: { type: "癒し系", hobby: "ゲーム", hours: "主に 19:00〜25:00" } },
  { id: "iroha", name: "いろは", age: 24, sizes: "T157・B83(C)・W56・H84", shop: "gifu", home: "gifu", photo: true, tone: T("#dcd6e6", "#3a3048", "#b1a3c4"), price60: 14000, state: { kind: "busy", freeAt: "21:00" }, comment: "聞き上手。", profile: { type: "聞き上手", hobby: "音楽", hours: "主に 18:00〜24:00" } },
  { id: "kaede", name: "かえで", age: 27, sizes: "T165・B84(D)・W58・H86", shop: "gifu", home: "gifu", photo: false, tone: T("#e4ece6", "#33503e", "#a8c0ae"), price60: 15000, state: { kind: "next", at: "21:00" }, comment: "背が高めのしっかり者。", profile: { type: "お姉さん", hobby: "登山", hours: "主に 21:00〜25:00" } },
  { id: "runa", name: "るな", age: 23, sizes: "T158・B87(E)・W57・H85", shop: "gifu", home: "gifu", photo: true, tone: T("#ece2d3", "#4c3826", "#cbb393"), price60: 14000, state: { kind: "next", at: "22:00" }, comment: "夜更かし歓迎。", profile: { type: "明るい", hobby: "漫画", hours: "主に 22:00〜25:00" } },
  { id: "yui", name: "ゆい", age: 23, sizes: "T159・B82(C)・W56・H84", shop: "gifu", home: "gifu", photo: false, tone: T("#e4ece6", "#33503e", "#a8c0ae"), price60: 14000, state: { kind: "next", at: "22:30" }, comment: "深夜帯担当。", profile: { type: "かわいい系", hobby: "猫", hours: "主に 22:00〜25:00" } },
  // 名古屋店
  { id: "mei", name: "めい", age: 22, sizes: "T156・B84(D)・W55・H83", shop: "nagoya", home: "nagoya", photo: true, tone: T("#ead8d0", "#5b2a26", "#c4968b"), price60: 16000, state: { kind: "now", at: "19:30" }, comment: "名古屋店の元気担当。", profile: { type: "明るい", hobby: "カラオケ", hours: "主に 18:00〜27:00" } },
  { id: "saki", name: "さき", age: 26, sizes: "T164・B86(D)・W58・H86", shop: "nagoya", home: "nagoya", photo: true, tone: T("#d3dbd6", "#2c302e", "#a9b5ae"), price60: 16000, state: { kind: "now", at: "19:45" }, comment: "大人の落ち着き。", profile: { type: "お姉さん", hobby: "ワイン", hours: "主に 19:00〜27:00" } },
  { id: "nene", name: "ねね", age: 24, sizes: "T158・B85(D)・W56・H84", shop: "nagoya", home: "nagoya", photo: true, tone: T("#d8e0e6", "#2b4150", "#9fb2bf"), price60: 16000, state: { kind: "busy", freeAt: "20:30" }, comment: "癒しの時間を。", profile: { type: "癒し系", hobby: "読書", hours: "主に 18:00〜25:00" } },
  { id: "kurumi", name: "くるみ", age: 21, sizes: "T150・B83(C)・W55・H82", shop: "nagoya", home: "nagoya", photo: false, tone: T("#f0dfe2", "#6e2a3e", "#cf9ea8"), price60: 16000, state: { kind: "next", at: "20:30" }, comment: "小柄で人懐っこい。", profile: { type: "かわいい系", hobby: "ダンス", hours: "主に 20:00〜26:00" } },
  { id: "koharu", name: "こはる", age: 21, sizes: "T152・B82(C)・W55・H83", shop: "nagoya", home: "nagoya", isNew: true, photo: true, tone: T("#f0dfe2", "#6e2a3e", "#cf9ea8"), price60: 16000, state: { kind: "next", at: "22:00" }, comment: "新人さん。", profile: { type: "妹系", hobby: "写真", hours: "主に 21:00〜27:00" } },
  { id: "suzu", name: "すず", age: 25, sizes: "T161・B84(D)・W57・H85", shop: "nagoya", home: "nagoya", photo: true, tone: T("#e3dbd2", "#2d2622", "#bfae9c"), price60: 17000, state: { kind: "closed" }, comment: "昼の部の看板。", profile: { type: "清楚", hobby: "茶道", hours: "主に 12:00〜18:00" } },
];
export const castById = (id: string | null | undefined) => CASTS.find((c) => c.id === id) ?? CASTS[0];
export const castsOf = (shop: ShopId) => CASTS.filter((c) => c.shop === shop);

/** 次回出勤 — used to fill a shop with zero shifts today (R-05 / g1b). */
export const NEXT_SHIFTS: Record<ShopId, { cast: string; when: string }[]> = {
  komaki: [],
  gifu: [
    { cast: "rin", when: "12/14(月) 17:00〜" },
    { cast: "moe", when: "12/14(月) 19:00〜" },
    { cast: "kaede", when: "12/15(火) 21:00〜" },
    { cast: "runa", when: "12/15(火) 22:00〜" },
    { cast: "iroha", when: "12/16(水) 18:00〜" },
  ],
  nagoya: [],
};

/** 7-day shift table on the girl page (shop per day). */
export const WEEK = ["12/13(日)", "12/14(月)", "12/15(火)", "12/16(水)", "12/17(木)", "12/18(金)", "12/19(土)"];
export const CAST_WEEK: Record<string, (string | null)[]> = {
  mio: ["18:00〜24:00 小牧店", "18:00〜24:00 小牧店", null, "19:00〜24:00 小牧店", "18:00〜24:00 小牧店", null, "17:00〜24:00 小牧店"],
  kirara: ["18:30〜23:30 小牧店（応援）", "12:00〜20:00 名古屋店", "12:00〜20:00 名古屋店", null, "12:00〜20:00 名古屋店", "18:00〜24:00 小牧店（応援）", null],
};

/** Time-slot availability for the schedule page (小牧店・本日). count = 空き人数; tel = 電話のみ; wait = キャンセル待ち */
export type Slot = { t: string; n: number; mark: "◯" | "△" | "TEL" | "待" };
export const SLOTS: Slot[] = [
  { t: "18:00", n: 0, mark: "待" }, { t: "18:30", n: 0, mark: "待" }, { t: "19:00", n: 0, mark: "TEL" },
  { t: "19:30", n: 3, mark: "◯" }, { t: "20:00", n: 4, mark: "◯" }, { t: "20:30", n: 5, mark: "◯" },
  { t: "21:00", n: 6, mark: "◯" }, { t: "21:30", n: 5, mark: "◯" }, { t: "22:00", n: 4, mark: "◯" },
  { t: "22:30", n: 3, mark: "◯" }, { t: "23:00", n: 1, mark: "△" }, { t: "23:30", n: 1, mark: "△" },
];

/** Search chips on home (エリア・駅から探す). */
export const AREA_CHIPS = {
  area: ["小牧市", "春日井市", "犬山市", "岐阜市", "各務原市", "名古屋市中区", "名古屋市中村区"],
  aichi: ["小牧駅", "春日井駅", "勝川駅", "犬山駅", "名古屋駅", "栄駅", "金山駅"],
  gifu: ["岐阜駅", "名鉄岐阜駅", "各務原市役所前駅"],
};

export const yen = (n: number) => n.toLocaleString("ja-JP");
export const signed = (n: number) => (n === 0 ? "無料" : `+${yen(n)}円`);

// ---------------------------------------------------------------- admin (小牧店)

export type Role = "staff" | "manager";
/** R-02: 店長・本部 see the full number; 店員 sees it masked until they claim the booking (then logged). */
export const maskTel = (tel: string, role: Role, claimed = false) =>
  role === "manager" || claimed ? tel : tel.replace(/-(\d{4})-/, "-****-");

export type Section = "phone_wait" | "confirming" | "today" | "active" | "unpaid" | "future" | "closed";
export interface Booking {
  no: number;
  section: Section;
  date?: string; // for unpaid / future
  time: string; // 20:00〜21:00
  cast: string; // display name
  content: string; // 60分・ネット指名
  price: number;
  paid?: number;
  customer?: string; // けん（仮）
  tel: string; // full fictional number
  flag?: "常連" | "要注意";
  memo?: string; // 21時以降希望
  call?: "首拨未" | "二拨済・不在";
  left?: string; // 残り 2:59
  assignee?: string;
  route?: "ネット" | "電話";
  status?: "確定" | "要連絡" | "対応中" | "超過42分" | "一部入金" | "未収";
}

export const BOOKINGS: Booking[] = [
  { no: 1291, section: "phone_wait", left: "2:59", time: "20:00〜21:00", cast: "かのん", content: "60分・ネット指名", price: 16000, customer: "けん（仮）", tel: "000-1234-4410", memo: "21時以降希望", call: "首拨未", route: "ネット" },
  { no: 1292, section: "phone_wait", left: "13:59", time: "21:00〜22:30", cast: "つむぎ", content: "90分・写真指名・コスプレA", price: 23000, customer: "たろう（仮）", tel: "000-1234-2208", flag: "常連", call: "首拨未", route: "ネット" },
  { no: 1293, section: "phone_wait", left: "17:59", time: "22:30〜23:30", cast: "あおい", content: "60分・本指名", price: 17000, customer: "ゆう（仮）", tel: "000-1234-9031", flag: "要注意", call: "首拨未", route: "ネット" },
  { no: 1288, section: "confirming", left: "5:59", time: "19:30〜20:30", cast: "みお", content: "60分・ネット指名", price: 16000, tel: "000-1234-7720", assignee: "山田", call: "二拨済・不在", route: "ネット" },
  { no: 1036, section: "today", time: "22:10〜23:40", cast: "あおい", content: "90分・本指名・コスプレB", price: 27000, tel: "000-1234-7232", route: "ネット", status: "確定" },
  { no: 1035, section: "today", time: "19:00〜21:00", cast: "あおい", content: "120分・ネット指名", price: 30000, tel: "000-1234-9073", route: "ネット", status: "要連絡" },
  { no: 1045, section: "today", time: "19:00〜20:00", cast: "ひかり", content: "60分・ネット指名", price: 17000, tel: "000-1234-1925", route: "電話", status: "確定" },
  { no: 1040, section: "active", time: "17:50〜19:20", cast: "しずく", content: "60分・写真指名・コスプレA・延長30分", price: 26000, tel: "000-1234-6034", status: "対応中" },
  { no: 1041, section: "active", time: "17:30〜18:30", cast: "さくら", content: "60分・本指名", price: 17000, tel: "000-1234-3310", status: "超過42分" },
  { no: 1044, section: "unpaid", date: "12/12", time: "16:40〜18:10", cast: "ひかり", content: "90分・本指名", price: 24000, paid: 20000, tel: "000-1234-4800", status: "一部入金" },
  { no: 1042, section: "unpaid", date: "12/12", time: "12:00〜13:00", cast: "ひかり", content: "60分・コスプレB", price: 18000, paid: 0, tel: "000-1234-9586", status: "未収" },
  { no: 1039, section: "unpaid", date: "12/12", time: "12:10〜14:10", cast: "しずく", content: "120分・本指名", price: 30000, paid: 0, tel: "000-1234-4988", status: "未収" },
  { no: 1080, section: "future", date: "12/14(月)", time: "10:30〜12:00", cast: "つむぎ", content: "90分", price: 21000, tel: "000-1234-0001", route: "ネット" },
  { no: 1077, section: "future", date: "12/14(月)", time: "16:00〜18:00", cast: "りこ", content: "120分・コスプレA", price: 28000, tel: "000-1234-0002", route: "電話" },
  { no: 1078, section: "future", date: "12/14(月)", time: "23:00〜24:00", cast: "まりあ", content: "60分・本指名", price: 19000, tel: "000-1234-0003", route: "ネット" },
  { no: 1118, section: "future", date: "12/15(火)", time: "10:30〜11:30", cast: "りお", content: "60分・ネット指名・コスプレA", price: 17000, tel: "000-1234-0004", route: "ネット" },
  { no: 1114, section: "future", date: "12/15(火)", time: "18:10〜20:10", cast: "ゆな", content: "120分", price: 27000, tel: "000-1234-0005", route: "電話" },
  { no: 1273, section: "future", date: "12/18(金)", time: "18:50〜19:50", cast: "りお", content: "60分・コスプレB", price: 18000, tel: "000-1234-0006", route: "ネット" },
];
export const FUTURE_TOTAL = 76;
export const CLOSED_TODAY = 11;

export interface Customer { name: string; tel: string; visits: number; last: string; spend: number; fav: string; tags: ("常連" | "初回" | "未収あり" | "要注意")[]; caution?: string }
export const CUSTOMERS: Customer[] = [
  { name: "けん（仮）", tel: "000-1234-4410", visits: 7, last: "12/10", spend: 128000, fav: "かのん", tags: ["常連"] },
  { name: "たろう（仮）", tel: "000-1234-2208", visits: 3, last: "12/01", spend: 61000, fav: "つむぎ", tags: [] },
  { name: "ゆう（仮）", tel: "000-1234-9031", visits: 2, last: "11/20", spend: 34000, fav: "あおい", tags: ["要注意"], caution: "要注意：当日無断キャンセル 2回" },
  { name: "しん（仮）", tel: "000-1234-7720", visits: 1, last: "—", spend: 0, fav: "—", tags: ["初回"] },
  { name: "—", tel: "000-1234-7232", visits: 12, last: "12/13", spend: 302000, fav: "あおい", tags: ["常連"] },
  { name: "まさ（仮）", tel: "000-1234-1925", visits: 5, last: "12/09", spend: 98000, fav: "ひかり", tags: [] },
  { name: "—", tel: "000-1234-3310", visits: 4, last: "12/13", spend: 71000, fav: "さくら", tags: [] },
  { name: "こう（仮）", tel: "000-1234-4800", visits: 9, last: "12/12", spend: 211000, fav: "ひかり", tags: ["常連", "未収あり"] },
  { name: "—", tel: "000-1234-9586", visits: 1, last: "12/12", spend: 18000, fav: "ひかり", tags: ["未収あり"] },
  { name: "りょう（仮）", tel: "000-1234-6034", visits: 6, last: "11/30", spend: 120000, fav: "つむぎ", tags: [] },
  { name: "—", tel: "000-1234-8575", visits: 2, last: "11/22", spend: 38000, fav: "まりあ", tags: [] },
  { name: "なお（仮）", tel: "000-1234-4988", visits: 8, last: "12/05", spend: 176000, fav: "りこ", tags: ["常連"] },
];
export const CUSTOMER_TOTAL = 1248;

/** Shift bars for 出勤・班表 (hours as numbers on a 10–24 axis). */
export interface ShiftRow { cast: string; start: number; end: number; support?: boolean; bookings: { at: number; len: number; label: string }[]; move?: { at: number; len: number; label: string } }
export const SHIFT_ROWS: ShiftRow[] = [
  { cast: "みお", start: 18, end: 24, bookings: [{ at: 19.5, len: 1, label: "19:30" }] },
  { cast: "えま", start: 18, end: 24, bookings: [{ at: 21, len: 1.5, label: "21:00" }] },
  { cast: "つむぎ", start: 19, end: 24, bookings: [{ at: 21, len: 1.5, label: "21:00" }] },
  { cast: "しずく", start: 17, end: 22, bookings: [{ at: 17.83, len: 1.5, label: "17:50" }, { at: 19.67, len: 1, label: "19:40" }] },
  { cast: "あおい", start: 18, end: 24, bookings: [{ at: 19, len: 2, label: "19:00" }, { at: 22.17, len: 1.5, label: "22:10" }] },
  { cast: "きらら", start: 18.5, end: 23.5, support: true, bookings: [] },
  { cast: "りこ", start: 21, end: 24, bookings: [] },
  { cast: "ひなた", start: 10, end: 18, bookings: [{ at: 11, len: 1, label: "11:00" }, { at: 14, len: 1.5, label: "14:00" }] },
  { cast: "さくら", start: 12, end: 19, bookings: [{ at: 17.5, len: 1, label: "17:30" }] },
  { cast: "かのん", start: 19, end: 24, bookings: [] },
  { cast: "ここな", start: 20, end: 24, bookings: [] },
  { cast: "まりあ", start: 11, end: 18, bookings: [{ at: 12.5, len: 1.5, label: "12:30" }], move: { at: 18, len: 1, label: "名古屋店へ" } },
];
