// Shared guest-side building blocks for the single-shop site: page shell (header, global nav, footer),
// portrait placeholder, cast card, price table and the fixed bottom action bar.
import { useState, type MouseEvent, type ReactNode } from "react";
import { CalendarDays, ChevronRight, Flower2, Phone } from "lucide-react";
import { href } from "../router";
import { CASTS, CAST_WEEK, NOW, NOW_WINDOW_MIN, SHOP, WEEK, yen, signed, type Cast } from "../data";

/* ------------------------------------------------------------------ time helpers */

/** "19:30" → minutes from 0:00 (24:00+ allowed). */
export const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};
/** minutes → "HH:MM" (keeps 24:00+ notation). */
export const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** "12/13(日)" → ["12/13", "日"] */
export const splitDay = (d: string) => {
  const m = d.match(/^(.+)\((.)\)$/);
  return m ? [m[1], m[2]] : [d, ""];
};

/* ------------------------------------------------------------------ global nav */

export type NavKey = "top" | "schedule" | "casts" | "price" | "coupon" | "info";
const NAV: [string, NavKey][] = [
  ["トップ", "top"], ["出勤・空き時間", "schedule"], ["女の子一覧", "casts"], ["料金", "price"], ["クーポン", "coupon"], ["店舗情報", "info"],
];

/** Section anchors live on the top page; elsewhere they link to `/?sec=<key>` and the top page scrolls there. */
const navTo = (key: NavKey) => (key === "top" ? "/" : key === "schedule" ? "/schedule" : `/?sec=${key}`);
export const scrollToSec = (key: string) => document.getElementById(`g-sec-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

function GlobalNav({ active }: { active?: NavKey }) {
  const onTop = active === "top";
  return (
    <nav className="g-gnav" aria-label="メニュー">
      <div className="g-gnav__in">
        {NAV.map(([label, key]) => {
          const inPage = onTop && key !== "top" && key !== "schedule";
          return (
            <a
              key={key}
              href={href(navTo(key))}
              className={key === active ? "is-on" : ""}
              aria-current={key === active ? "page" : undefined}
              onClick={inPage ? (e: MouseEvent) => { e.preventDefault(); scrollToSec(key); } : undefined}
            >
              {label}
            </a>
          );
        })}
      </div>
    </nav>
  );
}

/* ------------------------------------------------------------------ shell */

export function GuestShell({ children, bar, active }: { children: ReactNode; bar?: ReactNode; active?: NavKey }) {
  const [lang, setLang] = useState<"ja" | "zh">("ja");
  return (
    <div className={`g-page${bar ? " g-page--bar" : ""}`}>
      <div className="g-devbar">開発環境・テストデータ</div>
      <header className="g-head">
        <div className="g-head__in">
          <a className="g-brand" href={href("/")}>
            <span className="g-brand__mark" aria-hidden="true"><Flower2 size={20} strokeWidth={1.8} /></span>
            <span className="g-brand__txt">
              <span className="g-brand__name">{SHOP.group} <b>{SHOP.name}</b></span>
              <span className="g-brand__sub">会員登録なしで24時間ネット予約</span>
            </span>
          </a>
          <div className="g-head__tools">
            <a className="g-head__tel" href={`tel:${SHOP.tel}`}><Phone size={15} strokeWidth={2} /><span className="tnum">{SHOP.tel}</span></a>
            {/* Language toggle is visual only in this prototype. */}
            <div className="g-lang" role="group" aria-label="言語">
              <button type="button" className={lang === "ja" ? "is-on" : ""} aria-pressed={lang === "ja"} onClick={() => setLang("ja")}>日本語</button>
              <button type="button" className={lang === "zh" ? "is-on" : ""} aria-pressed={lang === "zh"} onClick={() => setLang("zh")}>中文</button>
            </div>
            <a className="g-head__cal" href={href("/schedule")} aria-label="出勤・空き時間">
              <CalendarDays size={21} strokeWidth={1.8} />
            </a>
          </div>
        </div>
      </header>
      <GlobalNav active={active} />
      <main className="g-main">{children}</main>
      <footer className="g-foot">
        <div className="g-foot__in">
          <p className="g-foot__brand"><Flower2 size={16} strokeWidth={1.8} aria-hidden="true" />{SHOP.group} {SHOP.name}</p>
          <p className="g-foot__meta">{SHOP.kind}・営業 {SHOP.hours}・<a href={`tel:${SHOP.tel}`}>{SHOP.tel}</a></p>
          <nav className="g-foot__links">
            <a href={href("/schedule")}>出勤・空き時間</a>
            <a href={href("/")}>ご予約の確認・キャンセル</a>
            <a href={href("/")}>マイガール（会員）</a>
            <a href={href("/pages")}>画面一覧（開発用）</a>
          </nav>
          <p className="g-foot__note">18歳未満（高校生を含む）の方のご利用は固くお断りいたします。掲載の店舗・人物・料金はすべて架空のテストデータです。</p>
        </div>
      </footer>
      {bar && <div className="g-barspace" aria-hidden="true" />}
      {bar}
    </div>
  );
}

/** Centered content column (max ~1084px). */
export const Wrap = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`g-wrap ${className}`}>{children}</div>
);

export function Crumbs({ items }: { items: [string, string?][] }) {
  return (
    <nav className="g-crumbs" aria-label="パンくず">
      {items.map(([label, to], i) => (
        <span key={i}>
          {i > 0 && <span className="g-crumbs__sep">›</span>}
          {to ? <a href={href(to)}>{label}</a> : <span>{label}</span>}
        </span>
      ))}
    </nav>
  );
}

export function H2({ children, aside, sub }: { children: ReactNode; aside?: ReactNode; sub?: string }) {
  return (
    <div className="g-h2row">
      <div>
        <h2 className="g-h2">{children}</h2>
        {sub && <p className="g-h2sub">{sub}</p>}
      </div>
      {aside && <div className="g-h2row__aside">{aside}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ portrait */

// Placeholder silhouettes only: long hair or bob, picked per cast id.
const LONG_HAIR = new Set(["mio", "shizuku", "kanon", "riko"]);

export function Silhouette({ tone, long }: { tone: [string, string, string]; long: boolean }) {
  const [bg, hair, skin] = tone;
  return (
    <svg className="g-sil" viewBox="0 0 300 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <rect width="300" height="400" fill={bg} />
      <circle cx="58" cy="70" r="34" fill="#ffffff" opacity=".55" />
      <circle cx="250" cy="120" r="18" fill="#ffffff" opacity=".45" />
      {long ? (
        <path d="M92 200 C90 120 108 78 150 78 C192 78 210 120 208 200 L210 330 L90 330 Z" fill={hair} />
      ) : (
        <path d="M95 236 L95 150 C95 104 118 82 150 82 C182 82 205 104 205 150 L205 236 Z" fill={hair} />
      )}
      <rect x="133" y="196" width="34" height="80" rx="12" fill={skin} />
      <path d="M38 400 C38 320 88 286 150 286 C212 286 262 320 262 400 Z" fill={skin} />
      <ellipse cx="150" cy="166" rx="43" ry="50" fill={skin} />
      {long ? (
        <path d="M106 150 C104 112 124 96 150 96 C178 96 196 112 194 150 C176 138 160 122 152 100 C140 124 124 140 106 150 Z" fill={hair} />
      ) : (
        <path d="M104 152 C104 116 124 100 150 100 C176 100 196 116 196 152 C178 146 162 142 150 142 C138 142 122 146 104 152 Z" fill={hair} />
      )}
    </svg>
  );
}

/** Portrait box. With `photo: false` shows 「写真準備中」 and the name vertically. */
export function Portrait({ cast, className = "", children }: { cast: Cast; className?: string; children?: ReactNode }) {
  return (
    <div className={`g-portrait ${cast.photo ? "" : "g-portrait--none"} ${className}`} style={cast.photo ? undefined : { background: cast.tone[0] }}>
      {cast.photo ? (
        <Silhouette tone={cast.tone} long={LONG_HAIR.has(cast.id)} />
      ) : (
        <>
          <span className="g-portrait__prep">写真準備中</span>
          <span className="g-portrait__vname">{cast.name}</span>
        </>
      )}
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ cast state */

export type StripTone = "now" | "busy" | "next" | "closed";
export interface Strip { tone: StripTone; left: string; right?: string }

/** Status strip of a cast card for today's state. 「今すぐ」 = free within NOW_WINDOW_MIN. */
export function stripOf(c: Cast): Strip {
  const s = c.state;
  switch (s.kind) {
    case "now": return { tone: "now", left: `${s.at}〜 ご案内可`, right: isNowSoon(c) ? "今すぐ" : undefined };
    case "busy": return { tone: "busy", left: "接客中", right: `${s.freeAt}〜空き` };
    case "next": return { tone: "next", left: `次回 ${s.at}〜` };
    default: return { tone: "closed", left: "本日受付終了" };
  }
}

/** D-3: 「今すぐ」 only when she is free within NOW_WINDOW_MIN minutes of the demo clock. */
export const isNowSoon = (c: Cast) => c.state.kind === "now" && toMin(c.state.at) - toMin(NOW) <= NOW_WINDOW_MIN;

/** One-line state used in lists (今すぐ遊べる, girl page). */
export function stateLine(c: Cast): { text: string; tone: StripTone } {
  const s = c.state;
  switch (s.kind) {
    case "now": return { text: `${s.at}〜 今すぐご案内可`, tone: "now" };
    case "busy": return { text: `接客中・${s.freeAt}〜空き`, tone: "busy" };
    case "next": return { text: `次回 ${s.at}〜`, tone: "next" };
    default: return { text: "本日受付終了", tone: "closed" };
  }
}

const RANK = { now: 0, busy: 1, next: 2, closed: 3 } as const;
/** Open now first, 本日受付終了 last (stable within a group). */
export const sortByState = (list: Cast[]) =>
  list.map((c, i) => ({ c, i })).sort((a, b) => RANK[a.c.state.kind] - RANK[b.c.state.kind] || a.i - b.i).map((x) => x.c);

/** Today's counts, derived from the cast list so the numbers never disagree with the cards. */
export const todayStats = () => ({
  now: CASTS.filter(isNowSoon).length,
  free: CASTS.filter((c) => c.state.kind !== "closed").length,
  working: CASTS.length,
});

/* ------------------------------------------------------------------ cast card */

export function CastCard({ cast, strip }: { cast: Cast; strip?: Strip }) {
  const st = strip ?? stripOf(cast);
  return (
    <a className="g-card" href={href(`/girl/${cast.id}`)}>
      <Portrait cast={cast} className="g-card__pic">
        {cast.isNew && <span className="g-card__badges"><span className="g-badge">新人</span></span>}
        <span className={`g-strip g-strip--${st.tone}`}>
          <span className="g-strip__l">{st.left}</span>
          {st.right && <span className="g-strip__r">{st.right}</span>}
        </span>
      </Portrait>
      <span className="g-card__body">
        <span className="g-card__name"><b>{cast.name}</b> <span>{cast.age}歳</span></span>
        <span className="g-card__size">{cast.sizes}</span>
        <span className="g-card__price"><b>60分 {yen(cast.price60)}円〜</b> <span>指名料別</span></span>
      </span>
    </a>
  );
}

export const CardGrid = ({ children }: { children: ReactNode }) => <div className="g-grid">{children}</div>;

/** 7-day shifts: CAST_WEEK where defined, otherwise derived from her usual hours (fictional). */
export function weekOf(c: Cast): (string | null)[] {
  if (CAST_WEEK[c.id]) return CAST_WEEK[c.id];
  const m = c.profile.hours.match(/(\d{1,2}:\d{2})〜(\d{1,2}:\d{2})/);
  const t = m ? `${m[1]}〜${m[2]}` : "18:00〜24:00";
  return WEEK.map((_, i) => (i === 2 || i === 5 ? null : t));
}

/** 次回出勤 (R-05): tomorrow's start of each girl, earliest first. */
export function nextShifts(): { cast: Cast; when: string }[] {
  return CASTS
    .map((c) => {
      const tomorrow = weekOf(c)[1];
      const start = tomorrow ? tomorrow.split("〜")[0] : "18:00";
      return { cast: c, when: `${WEEK[1]} ${start}〜` };
    })
    .sort((a, b) => toMin(a.when.split(" ")[1]) - toMin(b.when.split(" ")[1]));
}

/* ------------------------------------------------------------------ stats / notice */

export function Stats({ now, free, working }: { now: number; free: number; working: number }) {
  return (
    <div className="g-stats">
      <div className="g-stats__cell">
        <div className="g-stats__num g-stats__num--act">{now}<small>名</small></div>
        <div className="g-stats__lbl">今すぐ案内できる（30分以内）</div>
      </div>
      <div className="g-stats__cell">
        <div className="g-stats__num">{free}<small>名</small></div>
        <div className="g-stats__lbl">本日まだ空きあり・出勤 {working}名</div>
      </div>
    </div>
  );
}

export function Notice({ title, children, link }: { title: string; children: ReactNode; link?: [string, string] }) {
  return (
    <div className="g-notice" role="status">
      <p className="g-notice__t">{title}</p>
      <p className="g-notice__b">{children}</p>
      {link && <a className="g-notice__a" href={href(link[1])}>{link[0]}<ChevronRight size={14} /></a>}
    </div>
  );
}

/* ------------------------------------------------------------------ price table */

function PriceRows({ rows, big, free }: { rows: { label: string; price: number }[]; big?: boolean; free?: boolean }) {
  return (
    <>
      {rows.map((p) => (
        <div key={p.label} className={`g-prow${big ? " g-prow--big" : ""}`}>
          <span className="g-prow__l">{p.label}</span>
          <span className="g-prow__dots" aria-hidden="true" />
          <span className="g-prow__p">{big ? `${yen(p.price)}円` : free && p.price === 0 ? "無料" : signed(p.price)}</span>
        </div>
      ))}
    </>
  );
}

/** Shop price table. `compact` = コース + 指名料 only (girl page sidebar); otherwise a short summary
 *  (コース・指名料・交通費) with options folded away. */
export function PriceTable({ compact }: { compact?: boolean }) {
  return (
    <div className={`g-price${compact ? " g-price--compact" : ""}`}>
      <section className="g-price__grp">
        <h3>{compact ? "コース" : "コース（基本料金）"}</h3>
        <PriceRows rows={SHOP.courses} big={!compact} />
      </section>
      <section className="g-price__grp">
        <h3>{compact ? "指名料（指名する場合）" : "指名料（指名する場合のみ）"}</h3>
        <PriceRows rows={SHOP.nominations} />
      </section>
      {!compact && (
        <>
          <section className="g-price__grp">
            <h3>交通費（派遣エリア別）</h3>
            <PriceRows rows={SHOP.areas} free />
          </section>
          <details className="g-price__grp g-price__more">
            <summary>オプション・その他</summary>
            <PriceRows rows={SHOP.options} />
          </details>
          <p className="g-price__note">表示はすべて税込。ホテル代・カード手数料は別途。お支払い総額は「コース＋指名料（指名時）＋交通費＋オプション」です。初めての方は入会金 {yen(SHOP.admission)}円がかかります。</p>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ bottom bar */

export interface BarCta { label: string; to?: string; tel?: string; onClick?: () => void }

/** Fixed bottom action bar: optional note, 電話 button and one pink CTA. */
export function BottomBar({ cta, note, telButton = true }: { cta: BarCta; note?: string; telButton?: boolean }) {
  const ctaHref = cta.tel ? `tel:${cta.tel}` : cta.to ? href(cta.to) : undefined;
  return (
    <div className="g-bar">
      {note && <p className="g-bar__note">{note}</p>}
      <div className="g-bar__in">
        {telButton && (
          <a className="g-bar__tel" href={`tel:${SHOP.tel}`}><Phone size={17} strokeWidth={1.8} />電話</a>
        )}
        {ctaHref ? (
          <a className="g-bar__cta" href={ctaHref}>{cta.tel && <Phone size={17} strokeWidth={2} />}{cta.label}</a>
        ) : (
          <button type="button" className="g-bar__cta" onClick={cta.onClick}>{cta.label}</button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ misc */

export const MoreLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <a className="g-more" href={href(to)}>{children}<ChevronRight size={14} /></a>
);

export function EmptyReviews({ title, body = "ご利用後、予約番号と電話番号の下4桁で投稿できます。" }: { title: string; body?: string }) {
  return (
    <div className="g-empty">
      <p className="g-empty__t">{title}</p>
      <p className="g-empty__b">{body}</p>
    </div>
  );
}
