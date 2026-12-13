// 全部为虚构演示数据。不连接任何数据库。
// 时刻一律用「营业日分钟」表示：600 = 10:00，1440 = 24:00，1770 = 29:30（30 小时制）。

export type ShopId = "komaki" | "gifu" | "nagoya";

export interface Shop {
  id: ShopId;
  name: string;
  pref: string;
  city: string;
  color: string;
  open: number;
  close: number;
  phone: string;
  hero?: string;
  lede: string;
  areas: { name: string; fee: number }[];
}

export const NOW = 19 * 60 + 10; // 19:10
export const ISSUE = { date: "2026年12月13日", weekday: "土", no: 347 };

export const shops: Shop[] = [
  {
    id: "komaki",
    name: "小牧店",
    pref: "愛知県",
    city: "小牧市",
    color: "#9B573B",
    open: 600,
    close: 1440,
    phone: "000-0000-0001",
    hero: "komaki",
    lede: "小牧の住宅街からほど近く、落ち着いた時間をお届けする出張専門店です。ご希望の時間と派遣先をお知らせいただければ、受付スタッフが空き状況をご案内します。",
    areas: [
      { name: "小牧市", fee: 0 },
      { name: "春日井市", fee: 1000 },
      { name: "犬山市", fee: 2000 },
      { name: "北名古屋市", fee: 2000 },
    ],
  },
  {
    id: "gifu",
    name: "岐阜店",
    pref: "岐阜県",
    city: "岐阜市",
    color: "#44634E",
    open: 660,
    close: 1560,
    phone: "000-0000-0002",
    hero: "gifu",
    lede: "金華山のふもと、柳ケ瀬から長良川沿いまで。岐阜市内のホテル・ご自宅へお伺いします。",
    areas: [
      { name: "岐阜市", fee: 0 },
      { name: "各務原市", fee: 1000 },
      { name: "大垣市", fee: 2000 },
    ],
  },
  {
    id: "nagoya",
    name: "名古屋店",
    pref: "愛知県",
    city: "名古屋市",
    color: "#7A394C",
    open: 720,
    close: 1770,
    phone: "000-0000-0003",
    lede: "栄・錦・名駅エリアを中心に、深夜 5 時半まで受付。お仕事帰りの遅い時間もご相談ください。",
    areas: [
      { name: "中区", fee: 0 },
      { name: "中村区", fee: 0 },
      { name: "東区", fee: 1000 },
      { name: "千種区", fee: 1000 },
    ],
  },
];

export const shopById = (id: ShopId) => shops.find((s) => s.id === id)!;

export interface Segment {
  shop: ShopId;
  from: number;
  to: number;
  support?: boolean; // 応援（所属店以外での勤務）
}

export interface Cast {
  id: string;
  name: string;
  age: number;
  home: ShopId;
  t: number;
  b?: number;
  w?: number;
  h?: number;
  cup?: string;
  catch: string;
  comment: string;
  special: number; // 特別指名料（跟人）
  isNew?: boolean;
  segments: Segment[];
  booked: [number, number][]; // 本日已占用区间（营业日分钟）
  pattern: 0 | 1 | 2;
}

const c = (x: Omit<Cast, "pattern"> & { pattern?: 0 | 1 | 2 }): Cast => ({ pattern: 0, ...x });

export const casts: Cast[] = [
  c({ id: "mio", name: "みお", age: 24, home: "komaki", t: 155, catch: "ゆっくり話すのが好きです", comment: "受付からの評判がいちばん良い子です。初めての方にも安心しておすすめできます。", special: 0, segments: [{ shop: "komaki", from: 1080, to: 1440 }], booked: [[1230, 1320]], pattern: 0 }),
  c({ id: "ema", name: "えま", age: 22, home: "komaki", t: 164, b: 86, w: 58, h: 84, cup: "D", catch: "笑顔で迎えます", comment: "明るく気配りのできる性格。リピートの多い子です。", special: 2000, isNew: true, segments: [{ shop: "komaki", from: 1110, to: 1440 }], booked: [], pattern: 1 }),
  c({ id: "sakura", name: "さくら", age: 27, home: "komaki", t: 160, b: 88, w: 59, h: 86, cup: "E", catch: "大人の落ち着き", comment: "落ち着いた雰囲気で、会話上手。", special: 3000, segments: [{ shop: "komaki", from: 960, to: 1380 }], booked: [[1110, 1200], [1260, 1350]], pattern: 2 }),
  c({ id: "kotone", name: "ことね", age: 25, home: "gifu", t: 158, b: 84, w: 57, h: 85, cup: "C", catch: "岐阜から週末だけ小牧へ", comment: "岐阜店所属。土曜の夜だけ小牧店に応援で入ります。物腰がやわらかく、丁寧な接客が評判です。", special: 2000, segments: [{ shop: "gifu", from: 780, to: 1020 }, { shop: "komaki", from: 1140, to: 1380, support: true }], booked: [[840, 930], [1200, 1260]], pattern: 1 }),
  c({ id: "yui", name: "ゆい", age: 21, home: "komaki", t: 152, catch: "はじめまして", comment: "今週入店したばかり。素直で一生懸命です。", special: 0, isNew: true, segments: [{ shop: "komaki", from: 1200, to: 1440 }], booked: [], pattern: 0 }),
  c({ id: "rin", name: "りん", age: 29, home: "komaki", t: 166, b: 90, w: 60, h: 88, cup: "F", catch: "長めのコースが人気", comment: "90 分以上のご指名が多い子です。", special: 3000, segments: [{ shop: "komaki", from: 720, to: 1200 }], booked: [[1080, 1200]], pattern: 2 }),
  c({ id: "hina", name: "ひな", age: 23, home: "komaki", t: 150, catch: "甘え上手", comment: "小柄で人懐っこい性格。", special: 0, segments: [{ shop: "komaki", from: 1020, to: 1320 }], booked: [[1140, 1230]], pattern: 0 }),
  c({ id: "kaede", name: "かえで", age: 32, home: "komaki", t: 162, catch: "しっとり系", comment: "人生経験豊富なお姉さん。", special: 2000, segments: [{ shop: "komaki", from: 600, to: 1140 }], booked: [[1020, 1140]], pattern: 1 }),
  c({ id: "aya", name: "あや", age: 26, home: "gifu", t: 159, catch: "長良川沿いの夜に", comment: "岐阜店の看板。", special: 3000, segments: [{ shop: "gifu", from: 1080, to: 1560 }], booked: [[1200, 1290]], pattern: 2 }),
  c({ id: "nagisa", name: "なぎさ", age: 24, home: "gifu", t: 157, catch: "癒やし担当", comment: "", special: 0, segments: [{ shop: "gifu", from: 1140, to: 1500 }], booked: [], pattern: 0 }),
  c({ id: "shizuku", name: "しずく", age: 28, home: "nagoya", t: 163, catch: "深夜もお任せ", comment: "", special: 2000, segments: [{ shop: "nagoya", from: 1200, to: 1740 }], booked: [[1260, 1380]], pattern: 1 }),
  c({ id: "mahiro", name: "まひろ", age: 22, home: "nagoya", t: 154, catch: "栄で待ってます", comment: "", special: 0, isNew: true, segments: [{ shop: "nagoya", from: 1140, to: 1620 }], booked: [], pattern: 2 }),
  c({ id: "tsumugi", name: "つむぎ", age: 30, home: "nagoya", t: 165, catch: "大人の時間を", comment: "", special: 3000, segments: [{ shop: "nagoya", from: 1080, to: 1500 }], booked: [[1140, 1230]], pattern: 0 }),
];

export const castById = (id: string) => casts.find((x) => x.id === id) ?? casts[0];

export const courses = [
  { min: 60, price: 15000 },
  { min: 90, price: 22000 },
  { min: 120, price: 29000 },
  { min: 150, price: 36000 },
];
export const nominations = [
  { key: "photo", label: "写真指名", fee: 1000 },
  { key: "main", label: "本指名（2 回目以降）", fee: 2000 },
];
export const options = [
  { key: "costume", label: "コスチューム", fee: 2000 },
  { key: "extend", label: "延長 30 分", fee: 8000 },
  { key: "aroma", label: "アロマオイル", fee: 1000 },
];
export const ENTRY_FEE = 1000;

export const hhmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
export const yen = (n: number) => n.toLocaleString("ja-JP");

export type Availability =
  | { kind: "now"; at: number; shop: ShopId }
  | { kind: "next"; at: number; shop: ShopId }
  | { kind: "busy"; until: number; shop: ShopId }
  | { kind: "closed" }
  | { kind: "later"; at: number; shop: ShopId };

/** 30 分刻みで、指定店舗での本日の空き開始時刻一覧 */
export function freeSlots(cast: Cast, shop?: ShopId, from = NOW): { at: number; shop: ShopId }[] {
  const out: { at: number; shop: ShopId }[] = [];
  for (const seg of cast.segments) {
    if (shop && seg.shop !== shop) continue;
    for (let t = seg.from; t + 60 <= seg.to; t += 30) {
      if (t < from + 20) continue;
      const clash = cast.booked.some(([a, b]) => t < b + 10 && t + 60 > a);
      if (!clash) out.push({ at: t, shop: seg.shop });
    }
  }
  return out;
}

export function availability(cast: Cast, shop?: ShopId): Availability {
  const segs = cast.segments.filter((s) => !shop || s.shop === shop);
  const active = segs.find((s) => s.from <= NOW && NOW < s.to);
  const slots = freeSlots(cast, shop);
  if (!slots.length) {
    const later = segs.find((s) => s.from > NOW);
    if (later) return { kind: "later", at: later.from, shop: later.shop };
    return { kind: "closed" };
  }
  const first = slots[0];
  if (active && cast.booked.some(([a, b]) => a <= NOW && NOW < b)) {
    return { kind: "busy", until: first.at, shop: first.shop };
  }
  if (first.at - NOW <= 30) return { kind: "now", at: first.at, shop: first.shop };
  return { kind: "next", at: first.at, shop: first.shop };
}

export const castsAt = (shop: ShopId) => casts.filter((x) => x.segments.some((s) => s.shop === shop));

const order: Record<Availability["kind"], number> = { now: 0, next: 1, busy: 2, later: 3, closed: 4 };
export function sortByAvailability(list: Cast[], shop?: ShopId) {
  return [...list].sort((a, b) => {
    const A = availability(a, shop);
    const B = availability(b, shop);
    if (order[A.kind] !== order[B.kind]) return order[A.kind] - order[B.kind];
    const ta = "at" in A ? A.at : "until" in A ? A.until : 9999;
    const tb = "at" in B ? B.at : "until" in B ? B.until : 9999;
    return ta - tb;
  });
}

// ───────── 管理端用 ─────────

export type BookingStatus =
  | "phone_wait"
  | "confirming"
  | "confirmed"
  | "dispatched"
  | "in_service"
  | "settle_wait"
  | "done"
  | "expired";

export interface Booking {
  no: string;
  status: BookingStatus;
  channel: "web" | "tel";
  cast: string;
  start: number;
  min: number;
  total: number;
  customer: string;
  phoneTail: string;
  area: string;
  place: string;
  deadline?: number;
  calls?: number;
  callback?: string;
  flags?: ("regular" | "caution" | "first")[];
  staff?: string;
  note?: string;
}

export const bookings: Booking[] = [
  { no: "K-1213-031", status: "phone_wait", channel: "web", cast: "ema", start: 1230, min: 90, total: 25000, customer: "タナカ", phoneTail: "7232", area: "春日井市", place: "ホテル", deadline: 1166, calls: 1, callback: "いつでも", flags: ["first"] },
  { no: "K-1213-032", status: "phone_wait", channel: "web", cast: "mio", start: 1350, min: 60, total: 17000, customer: "ヨシ", phoneTail: "0418", area: "小牧市", place: "自宅", deadline: 1185, calls: 0, callback: "20:00 以降", flags: ["regular"] },
  { no: "K-1213-033", status: "confirming", channel: "web", cast: "kotone", start: 1290, min: 60, total: 18000, customer: "ケン", phoneTail: "5561", area: "小牧市", place: "ホテル", deadline: 1172, calls: 1, staff: "佐藤", flags: ["caution"] },
  { no: "K-1213-024", status: "confirmed", channel: "tel", cast: "hina", start: 1200, min: 90, total: 22000, customer: "マサ", phoneTail: "3390", area: "小牧市", place: "ホテル ルナ小牧 302", flags: ["regular"] },
  { no: "K-1213-027", status: "confirmed", channel: "web", cast: "sakura", start: 1260, min: 90, total: 27000, customer: "ノブ", phoneTail: "8820", area: "犬山市", place: "ホテル 木曽川テラス" },
  { no: "K-1213-021", status: "dispatched", channel: "tel", cast: "sakura", start: 1110, min: 90, total: 27000, customer: "ユウ", phoneTail: "1123", area: "小牧市", place: "ホテル ルナ小牧 108" },
  { no: "K-1213-019", status: "in_service", channel: "web", cast: "rin", start: 1080, min: 120, total: 32000, customer: "ヒロ", phoneTail: "6654", area: "春日井市", place: "ホテル 勝川グラン 511", flags: ["regular"] },
  { no: "K-1213-016", status: "in_service", channel: "tel", cast: "kaede", start: 1020, min: 120, total: 31000, customer: "シン", phoneTail: "2201", area: "小牧市", place: "自宅", note: "超過 10 分" },
  { no: "K-1213-012", status: "settle_wait", channel: "web", cast: "mio", start: 900, min: 60, total: 17000, customer: "アキ", phoneTail: "4410", area: "小牧市", place: "ホテル" },
  { no: "K-1213-009", status: "done", channel: "tel", cast: "rin", start: 780, min: 90, total: 24000, customer: "トモ", phoneTail: "9087", area: "小牧市", place: "自宅" },
  { no: "K-1213-007", status: "expired", channel: "web", cast: "ema", start: 1200, min: 60, total: 16000, customer: "リク", phoneTail: "3341", area: "春日井市", place: "ホテル", note: "店側未対応で期限切れ" },
];

export const statusLabel: Record<BookingStatus, string> = {
  phone_wait: "電話待ち",
  confirming: "確認中",
  confirmed: "確定",
  dispatched: "移動中",
  in_service: "対応中",
  settle_wait: "精算待ち",
  done: "終了",
  expired: "期限切れ",
};

export const customers = [
  { name: "マサ", tail: "3390", visits: 14, last: "12/13", spend: 302000, tags: ["常連"], note: "ホテル派遣のみ" },
  { name: "ヒロ", tail: "6654", visits: 9, last: "12/13", spend: 248000, tags: ["常連"], note: "" },
  { name: "ヨシ", tail: "0418", visits: 6, last: "12/02", spend: 101000, tags: ["常連"], note: "20 時以降の折返し希望" },
  { name: "ケン", tail: "5561", visits: 3, last: "11/28", spend: 52000, tags: ["要注意"], note: "11/28 キャンセル 1 回（当日）" },
  { name: "ノブ", tail: "8820", visits: 2, last: "11/30", spend: 49000, tags: [], note: "" },
  { name: "タナカ", tail: "7232", visits: 0, last: "—", spend: 0, tags: ["初回"], note: "" },
  { name: "ユウ", tail: "1123", visits: 5, last: "12/13", spend: 121000, tags: [], note: "" },
  { name: "シン", tail: "2201", visits: 4, last: "12/13", spend: 98000, tags: [], note: "" },
  { name: "アキ", tail: "4410", visits: 7, last: "12/13", spend: 133000, tags: ["常連"], note: "" },
  { name: "トモ", tail: "9087", visits: 1, last: "12/13", spend: 24000, tags: [], note: "" },
  { name: "リク", tail: "3341", visits: 1, last: "12/13", spend: 0, tags: [], note: "12/13 期限切れ（店側未対応）" },
];
