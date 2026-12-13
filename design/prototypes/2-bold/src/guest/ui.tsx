import type { ReactNode } from "react";
import { Clock, Phone, Search, Ticket, Heart } from "lucide-react";
import {
  GIRLS, NOW, SHOPS, ghm, hm, shopById, statusOf, freeSlots, yen, minPrice, workingShop,
  type Girl, type ShopId, type Status,
} from "../data";

export function GuestFrame({ children, tab, actionBar, shop }: { children: ReactNode; tab?: string; actionBar?: ReactNode; shop?: ShopId }) {
  const tel = shop ? shopById(shop).tel : undefined;
  return (
    <div className="g">
      <header className="g-top">
        <a href="#/g" className="g-mark" aria-label="テストグループ トップへ">
          <span className="g-mark-dot" aria-hidden />テストグループ
        </a>
        <nav className="g-topnav" aria-label="メイン">
          <TabLinks tab={tab} tel={tel} />
        </nav>
        <div className="g-lang" role="group" aria-label="言語">
          <button aria-pressed="true">日本語</button>
          <button aria-pressed="false">中文</button>
        </div>
      </header>
      <main className="g-main">{children}</main>
      <footer className="g-foot">
        <p>18歳未満の方はご利用いただけません。表示はすべて税込です。</p>
        <p>
          <a href="#/g">今すぐ</a>　<a href="#/g/shop/komaki">小牧店</a>　<a href="#/g/shop/gifu">岐阜店</a>　<a href="#/g/shop/nagoya">名古屋店</a>　<a href="#/g">ご予約の確認・キャンセル</a>
        </p>
        <p className="g-foot-small">試作：データはすべて架空です。</p>
      </footer>
      {actionBar ?? (
        <nav className="g-tabbar" aria-label="メイン">
          <TabLinks tab={tab} tel={tel} />
        </nav>
      )}
    </div>
  );
}

function TabLinks({ tab, tel }: { tab?: string; tel?: string }) {
  const items: [string, string, string, ReactNode][] = [
    ["now", "#/g", "今すぐ", <Clock size={20} aria-hidden />],
    ["find", "#/g/shop/komaki", "さがす", <Search size={20} aria-hidden />],
    ["mine", "#/g", "予約確認", <Ticket size={20} aria-hidden />],
  ];
  return (
    <>
      {items.map(([k, href, label, icon]) => (
        <a key={k} href={href} aria-current={tab === k ? "page" : undefined}>
          {icon}<span>{label}</span>
        </a>
      ))}
      <a href={tel ? `tel:${tel}` : "#/g"} className="g-tab-tel">
        <Phone size={20} aria-hidden /><span>{tel ? "電話" : "電話する"}</span>
      </a>
    </>
  );
}

/** No public photo yet: a deliberate frame (shop tint + vertical name), never a fake face. */
export function Portrait({ g, size = "m", photo }: { g: Girl; size?: "s" | "m" | "l"; photo?: boolean }) {
  const shop = shopById(workingShop(g));
  return (
    <div className={`g-portrait g-portrait-${size}`} style={{ ["--tint" as string]: shop.accent }}>
      <span className="g-portrait-name" aria-hidden>{g.name}</span>
      {!photo && <span className="g-portrait-note">写真準備中</span>}
    </div>
  );
}

export function StatusPill({ s, compact }: { s: Status; compact?: boolean }) {
  switch (s.kind) {
    case "now":
      return <span className="pill pill-now"><span className="pill-dot" aria-hidden />今すぐ <b className="num">{ghm(s.t)}</b>〜</span>;
    case "later":
      return <span className="pill pill-later">次の空き <b className="num">{ghm(s.t)}</b>〜</span>;
    case "working":
      return <span className="pill pill-busy">接客中{compact ? "" : `・${ghm(s.until)}まで`}</span>;
    case "closed":
      return <span className="pill pill-closed">本日受付終了</span>;
    case "off":
      return <span className="pill pill-off">次回出勤 {s.next ?? "未定"}</span>;
  }
}

export function PriceFrom({ shop }: { shop: ShopId }) {
  const s = shopById(shop);
  return (
    <span className="g-price">
      {s.courses[0].min}分 <b className="num">{yen(minPrice(s))}</b>円〜<small>（指名料別）</small>
    </span>
  );
}

export function GirlCard({ g, shop }: { g: Girl; shop?: ShopId }) {
  const s = statusOf(g, shop);
  const ws = shop ?? workingShop(g);
  const support = g.shifts.find((x) => x.shop === ws)?.support;
  const dim = s.kind === "closed" || s.kind === "off";
  return (
    <article className={`g-card${dim ? " is-dim" : ""}`}>
      <Portrait g={g} />
      <div className="g-card-body">
        <h3><a href={`#/g/girl/${g.id}`} className="g-card-link">{g.name}</a> <span className="g-card-age">{g.age}歳</span></h3>
        <StatusPill s={s} compact />
        <p className="g-card-meta">
          T{g.height}{support ? <span className="tag tag-support">{shopById(ws).short}店へ応援</span> : null}
          {g.isNew ? <span className="tag">新人</span> : null}
        </p>
        <PriceFrom shop={ws} />
      </div>
    </article>
  );
}

/** 人×時間: one row per girl, a shared time axis, tap a free cell to book. */
export function BandChart({ girls, shop, from, to, compact, onPick, label }: {
  girls: Girl[]; shop?: ShopId; from: number; to: number; compact?: boolean; label: string;
  onPick?: (g: Girl, shop: ShopId, t: number) => void;
}) {
  const cols: number[] = [];
  for (let t = from; t < to; t += 30) cols.push(t);
  const w = compact ? 34 : 40;
  return (
    <div className="band" role="region" aria-label={label}>
      <div className="band-scroll" tabIndex={0}>
        <table className="band-table" style={{ ["--cw" as string]: `${w}px` }}>
          <caption className="sr">{label}。行は女の子、列は30分ごとの時刻です。</caption>
          <thead>
            <tr>
              <th scope="col" className="band-name-h">女の子</th>
              {cols.map((t) => (
                <th scope="col" key={t} className={t % 60 === 0 ? "band-h is-hour" : "band-h"}>
                  {t % 60 === 0 ? <span className="num">{t >= 1440 ? hm(t - 1440) : hm(t)}</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {girls.map((g) => {
              const slots = freeSlots(g, shop, from);
              return (
                <tr key={g.id}>
                  <th scope="row" className="band-name">
                    <a href={`#/g/girl/${g.id}`}>{g.name}</a>
                    {!shop && <span className="band-shop" style={{ color: shopById(workingShop(g)).accent }}>{shopById(workingShop(g)).short}</span>}
                  </th>
                  {cols.map((t) => {
                    const shift = g.shifts.find((s) => (!shop || s.shop === shop) && t >= s.start && t < s.end);
                    const free = slots.find((x) => x.t >= t && x.t < t + 30);
                    const past = t + 30 <= NOW;
                    if (!shift) return <td key={t} className="c c-off" />;
                    if (past) return <td key={t} className="c c-past" />;
                    if (free) {
                      const soon = free.t - NOW <= 30;
                      return (
                        <td key={t} className={`c c-free${soon ? " is-now" : ""}`}>
                          <a href={`#/g/reserve?girl=${g.id}&shop=${free.shop}&t=${free.t}`} onClick={onPick ? (e) => { e.preventDefault(); onPick(g, free.shop, free.t); } : undefined}>
                            <span className="sr">{g.name} {ghm(free.t)}から予約</span>
                          </a>
                        </td>
                      );
                    }
                    return <td key={t} className="c c-busy"><span className="sr">予約済み</span></td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="band-now" style={{ left: `calc(var(--nw) + ${((NOW - from) / 30) * w}px)` }} aria-hidden>
          <span className="num">{hm(NOW)}</span>
        </div>
      </div>
      <ul className="band-legend" aria-label="凡例">
        <li><i className="lg lg-now" />30分以内に空き</li>
        <li><i className="lg lg-free" />空き（タップで予約）</li>
        <li><i className="lg lg-busy" />予約済み・接客中</li>
        <li><i className="lg lg-off" />出勤なし</li>
      </ul>
    </div>
  );
}

export const byEarliest = (a: Girl, b: Girl, shop?: ShopId) => {
  const rank = (g: Girl) => {
    const s = statusOf(g, shop);
    if (s.kind === "now" || s.kind === "later") return s.t;
    if (s.kind === "working") return 5000 + s.until;
    if (s.kind === "closed") return 9000;
    return 9999;
  };
  return rank(a) - rank(b);
};

export const workingToday = (shop?: ShopId) =>
  GIRLS.filter((g) => g.shifts.some((s) => !shop || s.shop === shop));

export function Fav() {
  return (
    <button className="g-fav" aria-label="マイガールに追加（ログインが必要です）">
      <Heart size={18} aria-hidden />
    </button>
  );
}

export { SHOPS };
