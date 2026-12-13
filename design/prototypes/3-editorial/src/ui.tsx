import type { CSSProperties, ReactNode } from "react";
import { availability, hhmm, ISSUE, NOW, shopById, yen, courses, type Cast, type ShopId } from "./data";

const pats = ["img/pattern-asanoha.svg", "img/pattern-seigaiha.svg", "img/pattern-ichimatsu.svg"];
const tones = ["#2a2522", "#3b2a2a", "#2b302b"];

/** 原型工具条：只在原型里出现，用来切换状态，截图里也能看到当前状态 */
export function ProtoBar({ items, current }: { items: { label: string; href: string }[]; current?: string }) {
  return (
    <div className="proto" role="note">
      <span>原型・虚構データ｜状態切替：</span>
      {items.map((i) => (
        <a key={i.href} href={i.href} aria-current={i.label === current ? "true" : undefined}>
          {i.label}
        </a>
      ))}
    </div>
  );
}

export function Masthead({ back }: { back?: boolean }) {
  return (
    <header className="mast">
      <div className="g-wrap">
        <div className="mast-row">
          <span style={{ display: "flex", gap: 12, alignItems: "center" }}>
            {back && <a href="#/" style={{ fontSize: 13, textDecoration: "none", color: "#cdbfae" }}>‹ 三店</a>}
            <a className="mast-brand" href="#/">テストグループ</a>
          </span>
          <div className="mast-lang" aria-label="言語">
            <span className="on">日本語</span>
            <span>中文</span>
          </div>
        </div>
        <p className="issue" style={{ margin: 0 }}>
          <span>
            <b>{ISSUE.date}（{ISSUE.weekday}）</b> 今夜の出勤
          </span>
          <span className="num">{hhmm(NOW)} 更新</span>
        </p>
      </div>
    </header>
  );
}

export function Portrait({ cast, ks, vs, style, label = true }: { cast: Cast; ks?: number; vs?: number; style?: CSSProperties; label?: boolean }) {
  const shop = shopById(cast.home);
  const tone = cast.pattern === 1 ? shop.color : tones[cast.pattern];
  return (
    <div
      className="portrait"
      role="img"
      aria-label={`${cast.name}の写真（準備中）`}
      style={{ "--pc": tone, "--pat": `url(${pats[cast.pattern]})`, "--ks": ks ? `${ks}px` : undefined, "--vs": vs ? `${vs}px` : undefined, ...style } as CSSProperties}
    >
      <span className="portrait-k" aria-hidden>{cast.name[0]}</span>
      {label && <span className="portrait-v" aria-hidden>{cast.name}</span>}
    </div>
  );
}

export function Section({ title, sub, id, aside, children }: { title: string; sub?: string; id?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="sec" id={id} aria-labelledby={id ? `${id}-h` : undefined}>
      <div className="sec-h">
        <h2 className="h2" id={id ? `${id}-h` : undefined}>
          {title}
          {sub && <small>{sub}</small>}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** 出勤照片卡（首页与店页共用同一口径：名前・出勤区間・最近可约，标签最多一个） */
export function GirlCard({ cast, shop, next }: { cast: Cast; shop: ShopId; next?: string }) {
  const seg = cast.segments.find((g) => g.shop === shop);
  const tag = seg?.support ? `${shopById(cast.home).name}から応援` : cast.isNew ? "新人" : null;
  return (
    <li className="card-g" style={{ "--shop": shopById(cast.home).color } as CSSProperties}>
      <Portrait cast={cast} />
      {tag && <span className={`tag${seg?.support ? " tag--shop" : ""}`}>{tag}</span>}
      <p className="card-g-name">
        <a href={`#/girl/${cast.id}`}>{cast.name}</a>
        <small className="num">{cast.age}歳</small>
      </p>
      {next ? (
        <p className="avail avail--later">次回出勤 {next}</p>
      ) : (
        <>
          {seg && <p className="card-g-shift num">{hhmm(seg.from)}–{hhmm(seg.to)}</p>}
          <AvailLine cast={cast} shop={shop} />
        </>
      )}
    </li>
  );
}

export function AvailLine({ cast, shop }: { cast: Cast; shop?: ShopId }) {
  const a = availability(cast, shop);
  const at = (s: ShopId) => (shop ? "" : `（${shopById(s).name}）`);
  switch (a.kind) {
    case "now":
      return <p className="avail avail--now">今すぐ・最短 {hhmm(a.at)}～{at(a.shop)}</p>;
    case "next":
      return <p className="avail avail--next">最短 {hhmm(a.at)}～{at(a.shop)}</p>;
    case "busy":
      return <p className="avail avail--busy">接客中・最短 {hhmm(a.until)}～{at(a.shop)}</p>;
    case "later":
      return <p className="avail avail--later">{hhmm(a.at)} から出勤{at(a.shop)}</p>;
    default:
      return <p className="avail avail--closed">本日受付終了</p>;
  }
}

/** 一天的空档带：营业时间内 30 分一格 */
export function Strip({ cast, shop }: { cast: Cast; shop: ShopId }) {
  const s = shopById(shop);
  const cells: string[] = [];
  for (let t = s.open; t < s.close; t += 30) {
    const seg = cast.segments.find((g) => g.shop === shop && g.from <= t && t < g.to);
    if (!seg) cells.push("");
    else if (cast.booked.some(([a, b]) => t < b && t + 30 > a)) cells.push("b");
    else if (t + 30 <= NOW) cells.push("s");
    else cells.push("f");
  }
  const left = ((NOW - s.open) / (s.close - s.open)) * 100;
  return (
    <div className="strip" style={{ gridTemplateColumns: `repeat(${cells.length}, 1fr)` }} aria-hidden>
      {cells.map((c, i) => (
        <i key={i} className={c} />
      ))}
      <span className="strip-now" style={{ left: `${left}%` }} />
    </div>
  );
}

export const minPrice = `${courses[0].min}分 ${yen(courses[0].price)}円から`;

export function Entry({ cast, shop }: { cast: Cast; shop: ShopId }) {
  const a = availability(cast, shop);
  const seg = cast.segments.find((g) => g.shop === shop)!;
  const dim = a.kind === "closed";
  return (
    <li className={`entry${dim ? " entry--dim" : ""}`}>
      <Portrait cast={cast} ks={dim ? 26 : 40} label={!dim} />
      <div>
        <h3 className="entry-name">
          <a href={`#/girl/${cast.id}`}>{cast.name}</a>
          <small className="num">{cast.age}歳</small>
          {cast.isNew && <span className="tag" style={{ marginLeft: 8, color: "var(--muted)" }}>新人</span>}
          {seg.support && (
            <span className="tag tag--shop" style={{ marginLeft: 8, "--shop": shopById(cast.home).color } as CSSProperties}>
              {shopById(cast.home).name}から応援
            </span>
          )}
        </h3>
        <p className="entry-meta num">
          本日 {hhmm(seg.from)}–{hhmm(seg.to)}　T{cast.t}
          {cast.b ? `・B${cast.b}(${cast.cup})・W${cast.w}・H${cast.h}` : ""}
        </p>
        <AvailLine cast={cast} shop={shop} />
        {!dim && <Strip cast={cast} shop={shop} />}
        {!dim && (
          <p className="entry-price num">
            <b>{minPrice}</b>
            {cast.special > 0 && <span style={{ color: "var(--muted)" }}>　特別指名料 +{yen(cast.special)}円</span>}
          </p>
        )}
      </div>
    </li>
  );
}

export function StripLegend() {
  return (
    <p className="strip-legend">
      <span style={{ "--c": "var(--shu)" } as CSSProperties}>空き</span>
      <span style={{ "--c": "#b9a995" } as CSSProperties}>予約済み</span>
      <span style={{ "--c": "#ece4d8" } as CSSProperties}>出勤外</span>
      <span style={{ "--c": "var(--ink)" } as CSSProperties}>現在 {hhmm(NOW)}</span>
    </p>
  );
}

export function CTA({ phone, href, label, note, cls = "" }: { phone: string; href: string; label: string; note?: string; cls?: string }) {
  return (
    <nav className={`cta ${cls}`} aria-label="予約">
      <a className="btn" href={`tel:${phone}`}>電話で確認</a>
      <a className="btn btn--shu" href={href}>{label}</a>
      {note && <p className="cta-note">{note}</p>}
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <div className="g-wrap">
        <ul>
          <li><a href="#/">ご予約の確認・キャンセル</a></li>
          <li><a href="#/">ご利用ガイド</a></li>
          <li><a href="#/">利用規約</a></li>
          <li><a href="#/">プライバシー</a></li>
          <li><a href="#/admin">管理画面（原型）</a></li>
        </ul>
        <p style={{ margin: 0 }}>18 歳未満の方はご利用いただけません。掲載内容はすべて架空のデモデータです。</p>
      </div>
    </footer>
  );
}
