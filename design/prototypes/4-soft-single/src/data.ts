// All data below is fictional. No real people, shops, phone numbers or addresses.
// Single-shop site: this prototype knows about one shop only (小牧店). Other shops get their own copy.
// Demo clock: 2026-12-13 (Sun) 19:12. Times are "HH:MM" strings on the business day; 24:00+ means past midnight.

export const NOW = "19:12";
export const TODAY = "12/13(日)";
export const NOW_WINDOW_MIN = 30; // D-3 「今すぐ」= 30 分以内（店ごとに設定可）

export interface PriceRow { label: string; price: number; note?: string }
export interface Shop {
  group: string; // テストグループ
  name: string; // 小牧店
  pref: string; // 愛知県小牧市
  kind: string; // デリヘル（無店舗型）
  hours: string; // 10:00〜24:00
  opensTomorrow: string; // 10:00
  tel: string;
  areasShort: string; // 小牧市・春日井市・犬山市
  concept: string;
  courses: PriceRow[];
  nominations: PriceRow[];
  areas: PriceRow[];
  options: PriceRow[];
  admission: number;
  coupon: { title: string; cond: string; until: string; amount: number };
}

export const SHOP: Shop = {
  group: "テストグループ", name: "小牧店", pref: "愛知県小牧市", kind: "デリヘル（無店舗型）", hours: "10:00〜24:00", opensTomorrow: "10:00",
  tel: "000-0000-0001", areasShort: "小牧市・春日井市・犬山市",
  concept: "小牧の住宅街からほど近く、落ち着いた時間をお届けする出張専門店です。ご希望の時間と派遣先をお知らせいただければ、受付スタッフが空き状況をご案内します。",
  courses: [{ label: "60分コース", price: 15000 }, { label: "90分コース", price: 21000 }, { label: "120分コース", price: 27000 }],
  nominations: [{ label: "写真指名", price: 1000 }, { label: "ネット指名", price: 1000 }, { label: "本指名", price: 2000 }],
  areas: [{ label: "小牧市", price: 0 }, { label: "春日井市", price: 1000 }, { label: "犬山市", price: 2000 }],
  options: [{ label: "コスプレA", price: 1000 }, { label: "コスプレB", price: 2000 }, { label: "延長30分", price: 8000 }, { label: "入会金（初回のみ）", price: 1000 }],
  admission: 1000,
  coupon: { title: "ネット予約限定 1,000円引き", cond: "90分以上のコースで使えます。予約の最後の画面で自動適用されます。", until: "2026/12/31", amount: 1000 },
};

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
  isNew?: boolean;
  photo: boolean; // false → 「写真準備中」 with vertical name
  tone: [string, string, string]; // portrait background / hair / skin (placeholder silhouette only)
  price60: number; // 60分 〜 (最低コース・指名料別, R-04)
  state: CastState;
  comment: string; // 店長コメント
  pick?: string; // 店長のおすすめ一言
  profile: { type: string; hobby: string; hours: string };
}

// Pastel portrait grounds; hair and skin stay soft so the silhouettes read as placeholders, not photos.
const T = (bg: string, hair: string, body: string): [string, string, string] => [bg, hair, body];

// 12 girls working today (order = open first, closed last).
export const CASTS: Cast[] = [
  { id: "mio", name: "みお", age: 24, sizes: "T155・B88(E)・W56・H83", isNew: true, photo: true, tone: T("#fde4ec", "#6b4a52", "#f3cfc4"), price60: 15000, state: { kind: "now", at: "19:30" }, comment: "落ち着いた話し方で、初めての方にも人気です。", pick: "「落ち着いた話し方で、初めての方にも人気です。」", profile: { type: "おっとり・聞き上手", hobby: "カフェ巡り、映画", hours: "主に 18:00〜24:00" } },
  { id: "ema", name: "えま", age: 24, sizes: "T164・B91(F)・W56・H83", photo: true, tone: T("#e8f3ee", "#4b4446", "#f1d3c6"), price60: 15000, state: { kind: "now", at: "19:30" }, comment: "明るく気さくな性格。会話を楽しみたい方に。", pick: "「明るく気さくな性格。会話を楽しみたい方に。」", profile: { type: "明るい・話し上手", hobby: "カラオケ", hours: "主に 17:00〜23:00" } },
  { id: "kirara", name: "きらら", age: 21, sizes: "T157・B92(F)・W55・H91", photo: false, tone: T("#fff0e6", "#7a4a3c", "#f3d2c2"), price60: 15000, state: { kind: "now", at: "19:40" }, comment: "人懐っこい笑顔の21歳。はじめての方も安心です。", profile: { type: "元気・人懐っこい", hobby: "ネイル", hours: "主に 18:30〜23:30" } },
  { id: "shizuku", name: "しずく", age: 28, sizes: "T150・B80(B)・W54・H80", photo: true, tone: T("#f1eafb", "#5e4250", "#efcdc2"), price60: 15000, state: { kind: "busy", freeAt: "20:40" }, comment: "丁寧な気配りが自慢。リピーターの多い一人です。", pick: "「丁寧な気配りが自慢。リピーターの多い一人です。」", profile: { type: "大人っぽい・丁寧", hobby: "料理", hours: "主に 17:00〜23:00" } },
  { id: "kanon", name: "かのん", age: 25, sizes: "T162・B80(B)・W57・H85", isNew: true, photo: true, tone: T("#ffe9f0", "#7b4658", "#f4d0c8"), price60: 15000, state: { kind: "next", at: "20:30" }, comment: "入店2週目。ゆっくりお話しするのが好きです。", profile: { type: "癒し系", hobby: "読書", hours: "主に 20:00〜24:00" } },
  { id: "tsumugi", name: "つむぎ", age: 20, sizes: "T154・B88(E)・W59・H80", photo: false, tone: T("#fdeef4", "#7a4a3c", "#f3d2c2"), price60: 15000, state: { kind: "next", at: "21:00" }, comment: "笑顔がかわいい二十歳。", profile: { type: "かわいい系", hobby: "アニメ", hours: "主に 19:00〜24:00" } },
  { id: "kokona", name: "ここな", age: 20, sizes: "T164・B87(E)・W54・H78", photo: true, tone: T("#e9f1fb", "#4a4f60", "#efd0c6"), price60: 15000, state: { kind: "next", at: "21:30" }, comment: "スタイル抜群のモデル系。", profile: { type: "クール", hobby: "ジム", hours: "主に 21:00〜24:00" } },
  { id: "aoi", name: "あおい", age: 23, sizes: "T158・B84(D)・W57・H85", photo: true, tone: T("#efe8fb", "#56486a", "#efcfc8"), price60: 15000, state: { kind: "next", at: "22:30" }, comment: "常連様の多い本指名率トップ。", profile: { type: "お姉さん", hobby: "ワイン", hours: "主に 19:00〜24:00" } },
  { id: "riko", name: "りこ", age: 25, sizes: "T165・B80(B)・W56・H88", photo: true, tone: T("#fff1e4", "#6b4c3a", "#f2d0bd"), price60: 16000, state: { kind: "next", at: "23:00" }, comment: "深夜帯の看板。", profile: { type: "大人っぽい", hobby: "ドライブ", hours: "主に 22:00〜24:00" } },
  { id: "hinata", name: "ひなた", age: 21, sizes: "T152・B80(C)・W55・H82", photo: false, tone: T("#fff3e8", "#7a4a3c", "#f3d2c2"), price60: 15000, state: { kind: "closed" }, comment: "昼の部の人気者。", profile: { type: "明るい", hobby: "旅行", hours: "主に 11:00〜17:00" } },
  { id: "sakura", name: "さくら", age: 26, sizes: "T163・B88(E)・W58・H87", photo: true, tone: T("#fde8ee", "#4f4045", "#efcfc4"), price60: 16000, state: { kind: "closed" }, comment: "安定感のあるベテラン。", profile: { type: "大人っぽい", hobby: "ヨガ", hours: "主に 12:00〜19:00" } },
  { id: "maria", name: "まりあ", age: 27, sizes: "T167・B79(B)・W57・H85", photo: false, tone: T("#f3edfb", "#7a4a3c", "#f3d2c2"), price60: 17000, state: { kind: "closed" }, comment: "長身のスレンダー美人。", profile: { type: "スレンダー", hobby: "ダンス", hours: "主に 11:00〜17:30" } },
];
export const castById = (id: string | null | undefined) => CASTS.find((c) => c.id === id) ?? CASTS[0];

/** 7-day shift table on the girl page. Girls without an entry get a week derived from their usual hours. */
export const WEEK = ["12/13(日)", "12/14(月)", "12/15(火)", "12/16(水)", "12/17(木)", "12/18(金)", "12/19(土)"];
export const CAST_WEEK: Record<string, (string | null)[]> = {
  mio: ["18:00〜24:00", "18:00〜24:00", null, "19:00〜24:00", "18:00〜24:00", null, "17:00〜24:00"],
};

/** Time-slot availability for the schedule page (本日). n = 空き人数; TEL = 電話のみ; 待 = キャンセル待ち */
export type Slot = { t: string; n: number; mark: "◯" | "△" | "TEL" | "待" };
export const SLOTS: Slot[] = [
  { t: "18:00", n: 0, mark: "待" }, { t: "18:30", n: 0, mark: "待" }, { t: "19:00", n: 0, mark: "TEL" },
  { t: "19:30", n: 3, mark: "◯" }, { t: "20:00", n: 4, mark: "◯" }, { t: "20:30", n: 5, mark: "◯" },
  { t: "21:00", n: 6, mark: "◯" }, { t: "21:30", n: 5, mark: "◯" }, { t: "22:00", n: 4, mark: "◯" },
  { t: "22:30", n: 3, mark: "◯" }, { t: "23:00", n: 1, mark: "△" }, { t: "23:30", n: 1, mark: "△" },
];

export const yen = (n: number) => n.toLocaleString("ja-JP");
export const signed = (n: number) => (n === 0 ? "無料" : `+${yen(n)}円`);
