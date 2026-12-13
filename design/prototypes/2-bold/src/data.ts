// All data below is fictional. No real people, shops, phone numbers or addresses.
// Times are minutes from 00:00 of the business day; values ≥ 1440 are past midnight (30-hour clock).

export const NOW = 21 * 60 + 10; // demo clock: 2026-12-13 (Sun) 21:10
export const TODAY_LABEL = "12/13（日）";
export const NOW_WINDOW = 30; // 「今すぐ」= free within 30 min (D-3 default)

export type ShopId = "komaki" | "gifu" | "nagoya";

export interface Area { name: string; fee: number }
export interface Course { min: number; price: number }
export interface Shop {
  id: ShopId;
  name: string;
  short: string;
  city: string; // municipality only — dispatch-type shops never show a street address
  accent: string;
  tel: string;
  open: number;
  close: number;
  areas: Area[];
  courses: Course[];
  nominations: { key: string; label: string; fee: number }[];
  options: { key: string; label: string; price: number }[];
  admission: number;
  hero?: string;
}

const NOMS = [
  { key: "free", label: "フリー（お店におまかせ）", fee: 0 },
  { key: "photo", label: "写真指名", fee: 1000 },
  { key: "regular", label: "本指名", fee: 2000 },
];

const OPTIONS = [
  { key: "cos-a", label: "コスプレA（制服）", price: 2000 },
  { key: "cos-b", label: "コスプレB（浴衣）", price: 3000 },
  { key: "ext30", label: "延長30分", price: 8000 },
];

export const SHOPS: Shop[] = [
  {
    id: "komaki", name: "テストグループ 小牧店", short: "小牧", city: "愛知県小牧市", accent: "#9B573B",
    tel: "0568-00-0001", open: 12 * 60, close: 29 * 60,
    areas: [{ name: "小牧市", fee: 0 }, { name: "春日井市", fee: 1000 }, { name: "犬山市", fee: 2000 }, { name: "北名古屋市", fee: 2000 }],
    courses: [{ min: 60, price: 15000 }, { min: 90, price: 21000 }, { min: 120, price: 27000 }],
    nominations: NOMS, options: OPTIONS, admission: 1000, hero: "img/komaki-hero",
  },
  {
    id: "gifu", name: "テストグループ 岐阜店", short: "岐阜", city: "岐阜県岐阜市", accent: "#44634E",
    tel: "058-000-0002", open: 11 * 60, close: 27 * 60,
    areas: [{ name: "岐阜市", fee: 0 }, { name: "各務原市", fee: 1000 }, { name: "大垣市", fee: 2000 }, { name: "羽島市", fee: 2000 }],
    courses: [{ min: 60, price: 14000 }, { min: 90, price: 20000 }, { min: 120, price: 26000 }],
    nominations: NOMS, options: OPTIONS, admission: 1000, hero: "img/gifu-hero",
  },
  {
    id: "nagoya", name: "テストグループ 名古屋店", short: "名古屋", city: "愛知県名古屋市", accent: "#7A394C",
    tel: "052-000-0003", open: 12 * 60, close: 29 * 60 + 30,
    areas: [{ name: "中区・東区", fee: 0 }, { name: "中村区", fee: 0 }, { name: "千種区", fee: 1000 }, { name: "名東区", fee: 2000 }],
    courses: [{ min: 60, price: 16000 }, { min: 90, price: 22000 }, { min: 120, price: 29000 }],
    nominations: NOMS, options: OPTIONS, admission: 1000,
  },
];

export const shopById = (id: string) => SHOPS.find((s) => s.id === id) ?? SHOPS[0];

export interface Shift { shop: ShopId; start: number; end: number; support?: boolean }
export interface Girl {
  id: string;
  name: string;
  kana: string;
  age: number;
  height: number;
  home: ShopId;
  shifts: Shift[]; // today
  busy: [number, number][];
  next?: string; // next working day when no shift today
  special: number; // 特別指名料 (follows the person)
  catch: string;
  tags: string[];
  isNew?: boolean;
  reviews: number;
}

export const GIRLS: Girl[] = [
  { id: "mio", name: "みお", kana: "Mio", age: 23, height: 158, home: "komaki", shifts: [{ shop: "komaki", start: 18 * 60, end: 26 * 60 }], busy: [[19 * 60 + 30, 21 * 60 + 30], [22 * 60, 23 * 60 + 30]], special: 0, catch: "笑うと目がなくなる、おっとり系。", tags: ["おっとり", "聞き上手"], reviews: 12 },
  { id: "aoi", name: "あおい", kana: "Aoi", age: 26, height: 163, home: "komaki", shifts: [{ shop: "komaki", start: 19 * 60, end: 27 * 60 }], busy: [[23 * 60, 24 * 60 + 30]], special: 1000, catch: "落ち着いた大人の時間を。", tags: ["お姉さん", "スレンダー"], reviews: 31 },
  { id: "shizuku", name: "しずく", kana: "Shizuku", age: 21, height: 152, home: "komaki", shifts: [{ shop: "komaki", start: 20 * 60, end: 25 * 60 }], busy: [[21 * 60, 23 * 60]], special: 0, catch: "初めてのお店で緊張中です。", tags: ["小柄"], isNew: true, reviews: 0 },
  { id: "tsumugi", name: "つむぎ", kana: "Tsumugi", age: 24, height: 160, home: "komaki", shifts: [{ shop: "komaki", start: 12 * 60, end: 21 * 60 }], busy: [[19 * 60, 20 * 60 + 30]], special: 0, catch: "昼の部の看板。", tags: ["明るい"], reviews: 18 },
  { id: "rio", name: "りお", kana: "Rio", age: 22, height: 155, home: "komaki", shifts: [{ shop: "komaki", start: 21 * 60 + 30, end: 29 * 60 }], busy: [[23 * 60 + 30, 24 * 60 + 30]], special: 0, catch: "深夜でも元気です。", tags: ["深夜OK"], reviews: 6 },
  { id: "hinata", name: "ひなた", kana: "Hinata", age: 25, height: 161, home: "komaki", shifts: [{ shop: "komaki", start: 13 * 60, end: 17 * 60 }, { shop: "gifu", start: 18 * 60, end: 24 * 60, support: true }], busy: [[18 * 60, 19 * 60 + 30], [21 * 60 + 30, 23 * 60]], special: 2000, catch: "話すのが好きなムードメーカー。", tags: ["人気", "応援"], reviews: 44 },
  { id: "kaede", name: "かえで", kana: "Kaede", age: 27, height: 165, home: "gifu", shifts: [{ shop: "gifu", start: 17 * 60, end: 25 * 60 }], busy: [[21 * 60, 22 * 60 + 30]], special: 1000, catch: "背が高めのしっかり者。", tags: ["長身"], reviews: 22 },
  { id: "moe", name: "もえ", kana: "Moe", age: 22, height: 154, home: "gifu", shifts: [{ shop: "gifu", start: 20 * 60, end: 26 * 60 }], busy: [], special: 0, catch: "ゆっくりお話ししましょう。", tags: ["癒し"], isNew: true, reviews: 2 },
  { id: "iroha", name: "いろは", kana: "Iroha", age: 24, height: 157, home: "gifu", shifts: [{ shop: "gifu", start: 12 * 60, end: 20 * 60 }], busy: [], special: 0, catch: "昼間のご案内中心です。", tags: ["昼"], reviews: 9 },
  { id: "yui", name: "ゆい", kana: "Yui", age: 23, height: 159, home: "gifu", shifts: [{ shop: "gifu", start: 22 * 60, end: 28 * 60 }], busy: [], special: 0, catch: "22時から朝までいます。", tags: ["深夜OK"], reviews: 4 },
  { id: "mei", name: "めい", kana: "Mei", age: 22, height: 156, home: "nagoya", shifts: [{ shop: "nagoya", start: 18 * 60, end: 27 * 60 }], busy: [[20 * 60, 21 * 60 + 30]], special: 1000, catch: "名古屋店の元気担当。", tags: ["明るい", "人気"], reviews: 27 },
  { id: "runa", name: "るな", kana: "Runa", age: 25, height: 162, home: "nagoya", shifts: [{ shop: "nagoya", start: 21 * 60, end: 29 * 60 + 30 }], busy: [[21 * 60, 22 * 60 + 30]], special: 0, catch: "夜更かし歓迎。", tags: ["深夜OK"], reviews: 15 },
  { id: "koharu", name: "こはる", kana: "Koharu", age: 21, height: 150, home: "nagoya", shifts: [{ shop: "nagoya", start: 19 * 60, end: 24 * 60 }], busy: [], special: 0, catch: "小柄で人懐っこい。", tags: ["小柄"], isNew: true, reviews: 1 },
  { id: "saki", name: "さき", kana: "Saki", age: 26, height: 164, home: "nagoya", shifts: [{ shop: "nagoya", start: 23 * 60, end: 29 * 60 + 30 }], busy: [], special: 0, catch: "23時からの深夜枠。", tags: ["お姉さん"], reviews: 11 },
  { id: "nene", name: "ねね", kana: "Nene", age: 24, height: 158, home: "nagoya", shifts: [], busy: [], next: "12/15（火）", special: 0, catch: "次は火曜に出勤します。", tags: ["癒し"], reviews: 8 },
];

export const girlById = (id: string) => GIRLS.find((g) => g.id === id) ?? GIRLS[0];

// ---- availability ----
export const SLOT = 30;
export function freeSlots(g: Girl, shop?: ShopId, from = NOW): { shop: ShopId; t: number }[] {
  const out: { shop: ShopId; t: number }[] = [];
  for (const s of g.shifts) {
    if (shop && s.shop !== shop) continue;
    for (let t = s.start; t + 60 <= s.end; t += SLOT) {
      if (t + SLOT <= from) continue;
      if (g.busy.some(([a, b]) => t < b && t + 60 > a)) continue;
      out.push({ shop: s.shop, t: Math.max(t, roundUp(from)) });
    }
  }
  const seen = new Set<string>();
  return out.filter((x) => { const k = x.shop + x.t; if (seen.has(k)) return false; seen.add(k); return true; });
}
function roundUp(t: number) { return Math.ceil(t / 10) * 10; }

export type Status =
  | { kind: "now"; t: number; shop: ShopId }
  | { kind: "later"; t: number; shop: ShopId }
  | { kind: "working"; until: number; shop: ShopId }
  | { kind: "closed"; shop: ShopId }
  | { kind: "off"; next?: string };

export function statusOf(g: Girl, shop?: ShopId): Status {
  const slots = freeSlots(g, shop);
  if (slots.length) {
    const f = slots[0];
    return f.t - NOW <= NOW_WINDOW ? { kind: "now", t: f.t, shop: f.shop } : { kind: "later", t: f.t, shop: f.shop };
  }
  const sh = g.shifts.filter((s) => !shop || s.shop === shop);
  if (!sh.length) return { kind: "off", next: g.next };
  const busyNow = g.busy.find(([a, b]) => a <= NOW && NOW < b);
  if (busyNow) return { kind: "working", until: busyNow[1], shop: sh[0].shop };
  return { kind: "closed", shop: sh[0].shop };
}

export const workingShop = (g: Girl): ShopId => {
  const live = g.shifts.find((s) => s.end > NOW) ?? g.shifts[0];
  return live ? live.shop : g.home;
};

export const minPrice = (shop: Shop) => shop.courses[0].price;

// ---- admin: bookings (小牧店) ----
export type BStatus =
  | "phone_wait" | "confirming" | "confirmed" | "dispatched" | "in_service" | "done_unpaid" | "partial" | "closed" | "cancelled" | "expired_store";
export interface Booking {
  no: number; status: BStatus; girl: string; start: number; end: number; date?: string;
  course: string; total: number; paid?: number; phone: string; nick: string; channel: "ネット" | "電話";
  area: string; place?: string; holdUntil?: number; claimedBy?: string; callback?: string; flag?: "常連" | "要注意"; visits: number;
  left?: number; note?: string;
}

export const BOOKINGS: Booking[] = [
  { no: 1101, status: "phone_wait", girl: "mio", start: 22 * 60, end: 23 * 60 + 30, course: "90分・本指名・コスプレA", total: 25000, phone: "090-0000-7232", nick: "たなか", channel: "ネット", area: "春日井市", place: "ホテル（サンプル春日井）", holdUntil: 21 * 60 + 18, callback: "いつでも", visits: 4, flag: "常連" },
  { no: 1102, status: "phone_wait", girl: "rio", start: 23 * 60 + 30, end: 24 * 60 + 30, course: "60分・写真指名", total: 16000, phone: "080-0000-1925", nick: "K", channel: "ネット", area: "小牧市", place: "自宅", holdUntil: 21 * 60 + 30, callback: "21:30以降", visits: 0 },
  { no: 1099, status: "confirming", girl: "aoi", start: 25 * 60, end: 26 * 60 + 30, course: "90分・本指名", total: 24000, phone: "070-0000-0569", nick: "やまだ", channel: "ネット", area: "犬山市", place: "ホテル（サンプル犬山）", holdUntil: 21 * 60 + 24, claimedBy: "店員B", visits: 2 },
  { no: 1096, status: "in_service", girl: "mio", start: 19 * 60 + 30, end: 21 * 60, course: "90分・写真指名", total: 22000, phone: "090-0000-6034", nick: "S", channel: "電話", area: "小牧市", place: "ホテル（サンプル小牧）", visits: 7, flag: "常連", left: 19 * 60 + 12 },
  { no: 1097, status: "dispatched", girl: "shizuku", start: 21 * 60 + 30, end: 23 * 60, course: "90分・本指名・延長予定", total: 23000, phone: "080-0000-4466", nick: "いとう", channel: "ネット", area: "春日井市", place: "ホテル（サンプル勝川）", visits: 1, left: 21 * 60 + 2 },
  { no: 1098, status: "confirmed", girl: "aoi", start: 23 * 60, end: 24 * 60 + 30, course: "90分・本指名", total: 24000, phone: "090-0000-8575", nick: "わたなべ", channel: "電話", area: "北名古屋市", place: "自宅", visits: 3 },
  { no: 1100, status: "confirmed", girl: "rio", start: 22 * 60, end: 23 * 60, course: "60分・フリー", total: 15000, phone: "090-0000-3024", nick: "M", channel: "ネット", area: "小牧市", place: "ホテル（サンプル小牧）", visits: 0, flag: "要注意", note: "前回キャンセル1回" },
  { no: 1090, status: "done_unpaid", girl: "tsumugi", start: 19 * 60, end: 20 * 60 + 30, course: "90分・本指名", total: 23000, phone: "090-0000-4988", nick: "こばやし", channel: "電話", area: "小牧市", visits: 5 },
  { no: 1091, status: "partial", girl: "tsumugi", start: 17 * 60, end: 18 * 60, course: "60分・写真指名", total: 16000, paid: 10000, phone: "080-0000-9286", nick: "Y", channel: "ネット", area: "春日井市", visits: 1 },
  { no: 1088, status: "closed", girl: "hinata", start: 14 * 60, end: 15 * 60 + 30, course: "90分・本指名", total: 25000, paid: 25000, phone: "090-0000-1221", nick: "たけ", channel: "電話", area: "小牧市", visits: 9 },
  { no: 1089, status: "expired_store", girl: "mio", start: 19 * 60, end: 20 * 60, course: "60分・写真指名", total: 16000, phone: "070-0000-2604", nick: "N", channel: "ネット", area: "小牧市", visits: 0 },
  { no: 1087, status: "cancelled", girl: "tsumugi", start: 15 * 60, end: 16 * 60, course: "60分・フリー", total: 15000, phone: "090-0000-7810", nick: "O", channel: "電話", area: "犬山市", visits: 2 },
  { no: 1110, status: "confirmed", girl: "aoi", start: 20 * 60, end: 21 * 60 + 30, date: "12/14（月）", course: "90分・本指名", total: 24000, phone: "090-0000-8812", nick: "たなか", channel: "ネット", area: "小牧市", visits: 4 },
  { no: 1111, status: "confirmed", girl: "mio", start: 19 * 60, end: 20 * 60, date: "12/14（月）", course: "60分・写真指名", total: 16000, phone: "080-0000-3320", nick: "H", channel: "電話", area: "春日井市", visits: 0 },
  { no: 1114, status: "confirmed", girl: "rio", start: 23 * 60, end: 24 * 60, date: "12/15（火）", course: "60分・本指名", total: 17000, phone: "090-0000-0901", nick: "U", channel: "ネット", area: "小牧市", visits: 2 },
];

export interface Customer {
  id: string; nick: string; phone: string; visits: number; last: string; spend: number; fav?: string; flag?: "常連" | "要注意" | "受付不可"; note?: string;
}
export const CUSTOMERS: Customer[] = [
  { id: "c01", nick: "たなか", phone: "090-0000-7232", visits: 4, last: "12/13", spend: 96000, fav: "みお", flag: "常連", note: "21時以降の連絡希望" },
  { id: "c02", nick: "S", phone: "090-0000-6034", visits: 7, last: "12/13", spend: 151000, fav: "みお", flag: "常連" },
  { id: "c03", nick: "M", phone: "090-0000-3024", visits: 3, last: "12/02", spend: 45000, flag: "要注意", note: "当日キャンセル 1 回" },
  { id: "c04", nick: "やまだ", phone: "070-0000-0569", visits: 2, last: "11/28", spend: 48000, fav: "あおい" },
  { id: "c05", nick: "こばやし", phone: "090-0000-4988", visits: 5, last: "12/13", spend: 112000, fav: "つむぎ", flag: "常連" },
  { id: "c06", nick: "Y", phone: "080-0000-9286", visits: 1, last: "12/13", spend: 10000, note: "6,000円 未収" },
  { id: "c07", nick: "たけ", phone: "090-0000-1221", visits: 9, last: "12/13", spend: 221000, fav: "ひなた", flag: "常連" },
  { id: "c08", nick: "N", phone: "070-0000-2604", visits: 0, last: "—", spend: 0, note: "12/13 店側の確認漏れで期限切れ" },
  { id: "c09", nick: "O", phone: "090-0000-7810", visits: 2, last: "12/13", spend: 30000 },
  { id: "c10", nick: "わたなべ", phone: "090-0000-8575", visits: 3, last: "12/06", spend: 70000, fav: "あおい" },
  { id: "c11", nick: "いとう", phone: "080-0000-4466", visits: 1, last: "12/13", spend: 0 },
  { id: "c12", nick: "Z", phone: "080-0000-0000", visits: 1, last: "10/19", spend: 15000, flag: "受付不可", note: "スタッフへの暴言（10/19）" },
];

export const yen = (n: number) => n.toLocaleString("ja-JP");
export const hm = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
/** Guest-facing clock: past-midnight times as 「翌1:30」 instead of 25:30. */
export const ghm = (t: number) => (t >= 1440 ? `翌${hm(t - 1440)}` : hm(t));

/** R-02: 店長・本部 see full numbers; 店員 always masked. */
export type Role = "manager" | "staff";
export const maskTel = (tel: string, role: Role) => (role === "manager" ? tel : tel.replace(/-(\d{4})-/, "-****-"));
