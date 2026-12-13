// Shared guest-side building blocks: page shell, portrait placeholder, cast card,
// price table, shop hero/nav and the fixed bottom action bar.
import { useState, type ReactNode } from "react";
import { CalendarDays, ChevronRight, Phone } from "lucide-react";
import { href } from "../router";
import {
  castById, castsOf, NEXT_SHIFTS, NOW, NOW_WINDOW_MIN, WEEK, yen, signed,
  type Cast, type Shop, type ShopId,
} from "../data";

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

/* ------------------------------------------------------------------ shell */

export function GuestShell({ children, bar }: { children: ReactNode; bar?: ReactNode }) {
  const [lang, setLang] = useState<"ja" | "zh">("ja");
  return (
    <div className={`g-page${bar ? " g-page--bar" : ""}`}>
      <header className="g-head">
        <div className="g-head__in">
          <a className="g-brand" href={href("/")}>
            <span className="g-brand__name">テストグループ</span>
            <span className="g-brand__sub">会員登録なしで24時間ネット予約</span>
          </a>
          <div className="g-head__tools">
            {/* Language toggle is visual only in this prototype. */}
            <div className="g-lang" role="group" aria-label="言語">
              <button type="button" className={lang === "ja" ? "is-on" : ""} aria-pressed={lang === "ja"} onClick={() => setLang("ja")}>日本語</button>
              <button type="button" className={lang === "zh" ? "is-on" : ""} aria-pressed={lang === "zh"} onClick={() => setLang("zh")}>中文</button>
            </div>
            <a className="g-head__cal" href={href("/shop/komaki/schedule")} aria-label="出勤・空き時間">
              <CalendarDays size={22} strokeWidth={1.8} />
            </a>
          </div>
        </div>
      </header>
      <div className="g-devbar">開発環境・テストデータ</div>
      <main className="g-main">{children}</main>
      <footer className="g-foot">
        <div className="g-foot__in">
          <nav className="g-foot__links">
            <a href={href("/")}>店舗一覧</a>
            <a href={href("/")}>ご予約の確認・キャンセル</a>
            <a href={href("/")}>マイガール（会員）</a>
            <a href={href("/admin")}>店舗スタッフログイン</a>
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

export function H2({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="g-h2row">
      <h2 className="g-h2">{children}</h2>
      {aside && <div className="g-h2row__aside">{aside}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ portrait */

// Placeholder silhouettes only: long hair or bob, picked per cast id.
const LONG_HAIR = new Set(["mio", "shizuku", "kanon", "riko", "rin", "runa", "mei", "saki", "suzu"]);

export function Silhouette({ tone, long }: { tone: [string, string, string]; long: boolean }) {
  const [bg, hair, skin] = tone;
  return (
    <svg className="g-sil" viewBox="0 0 300 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <rect width="300" height="400" fill={bg} />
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

/* ------------------------------------------------------------------ cast card */

export interface Strip { tone: "act" | "dark" | "grey"; left: string; right?: string }

/** Status strip of a cast card for today's state. 「今すぐ」 = free within NOW_WINDOW_MIN. */
export function stripOf(c: Cast): Strip {
  const s = c.state;
  switch (s.kind) {
    case "now": return { tone: "act", left: `${s.at}〜 ご案内可`, right: toMin(s.at) - toMin(NOW) <= NOW_WINDOW_MIN ? "今すぐ" : undefined };
    case "busy": return { tone: "dark", left: "接客中", right: `${s.freeAt}〜空き` };
    case "next": return { tone: "dark", left: `次回 ${s.at}〜` };
    default: return { tone: "grey", left: "本日受付終了" };
  }
}

/** One-line state used in lists (おすすめ, girl page). */
export function stateLine(c: Cast): { text: string; hot: boolean } {
  const s = c.state;
  switch (s.kind) {
    case "now": return { text: `${s.at}〜 今すぐご案内可`, hot: true };
    case "busy": return { text: `接客中・${s.freeAt}〜空き`, hot: true };
    case "next": return { text: `次回 ${s.at}〜`, hot: false };
    default: return { text: "本日受付終了", hot: false };
  }
}

const RANK = { now: 0, busy: 1, next: 2, closed: 3 } as const;
/** Open now first, 本日受付終了 last (stable within a group). */
export const sortByState = (list: Cast[]) =>
  list.map((c, i) => ({ c, i })).sort((a, b) => RANK[a.c.state.kind] - RANK[b.c.state.kind] || a.i - b.i).map((x) => x.c);

export function CastCard({ cast, strip }: { cast: Cast; strip?: Strip }) {
  const st = strip ?? stripOf(cast);
  return (
    <a className="g-card" href={href(`/girl/${cast.id}`)}>
      <Portrait cast={cast} className="g-card__pic">
        <span className="g-card__badges">
          {cast.support && <span className="g-badge g-badge--dark">応援</span>}
          {cast.isNew && <span className="g-badge">新人</span>}
        </span>
        <span className={`g-strip g-strip--${st.tone}`}>
          <span className="g-strip__l">{st.left}</span>
          {st.right && <span className="g-strip__r">{st.right}</span>}
        </span>
      </Portrait>
      <span className="g-card__name"><b className="min">{cast.name}</b> <span>{cast.age}歳</span></span>
      <span className="g-card__size">{cast.sizes}</span>
      <span className="g-card__price"><b>60分 {yen(cast.price60)}円〜</b> <span>指名料別</span></span>
    </a>
  );
}

export const CardGrid = ({ children }: { children: ReactNode }) => <div className="g-grid">{children}</div>;

/** 次回出勤 of in-house girls (R-05). Uses NEXT_SHIFTS, else derives tomorrow from 出勤の目安. */
export function nextShiftsOf(shop: ShopId): { cast: Cast; when: string }[] {
  const fixed = NEXT_SHIFTS[shop];
  if (fixed.length) return fixed.map((n) => ({ cast: castById(n.cast), when: n.when }));
  return castsOf(shop)
    .filter((c) => !c.support)
    .map((c) => {
      const m = c.profile.hours.match(/(\d{1,2}:\d{2})〜/);
      return { cast: c, when: `${WEEK[1]} ${m ? m[1] : "18:00"}〜` };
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
      {link && <a className="g-notice__a" href={href(link[1])}>{link[0]}</a>}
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

/** Full shop price table; `compact` = コース + 指名料 only (girl page sidebar). */
export function PriceTable({ shop, compact }: { shop: Shop; compact?: boolean }) {
  return (
    <div className={`g-price${compact ? " g-price--compact" : ""}`}>
      <section className="g-price__grp">
        <h3>{compact ? "コース" : "コース（基本料金）"}</h3>
        <PriceRows rows={shop.courses} big={!compact} />
      </section>
      <section className="g-price__grp">
        <h3>{compact ? "指名料（指名する場合）" : "指名料（指名する場合のみ）"}</h3>
        <PriceRows rows={shop.nominations} />
      </section>
      {!compact && (
        <>
          <section className="g-price__grp">
            <h3>交通費（派遣エリア別）</h3>
            <PriceRows rows={shop.areas} free />
          </section>
          <section className="g-price__grp">
            <h3>オプション・その他</h3>
            <PriceRows rows={shop.options} />
          </section>
          <p className="g-price__note">表示はすべて税込。ホテル代・カード手数料は別途。お支払い総額は「コース＋指名料（指名時）＋交通費＋オプション」です。</p>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ shop hero / nav */

export function ShopHero({ shop }: { shop: Shop }) {
  return (
    <div className="g-shero">
      <div className="g-shero__img">
        <picture>
          <source media="(max-width: 600px)" srcSet={`${shop.hero}-480.webp`} />
          <img src={`${shop.hero}.webp`} alt="" />
        </picture>
        <h1 className="g-shero__name">{shop.name}</h1>
      </div>
      <p className="g-shero__info">
        <span>{shop.pref}・{shop.kind}</span>
        <span>営業 <b>{shop.hours}</b></span>
        <span>派遣 <b>{shop.areasShort}</b></span>
      </p>
    </div>
  );
}

const NAV: [string, string][] = [
  ["トップ", "top"], ["出勤・空き時間", "schedule"], ["女の子一覧", "casts"], ["料金", "price"], ["クーポン", "coupon"], ["店舗情報", "info"],
];

/** Shop sub navigation. On the shop top page section links scroll in place. */
export function ShopNav({ shop, active }: { shop: Shop; active: "top" | "schedule" }) {
  const onTop = active === "top";
  return (
    <nav className="g-snav" aria-label="店舗メニュー">
      <div className="g-snav__in">
        {NAV.map(([label, key]) => {
          const to = key === "schedule" ? `/shop/${shop.id}/schedule` : `/shop/${shop.id}`;
          const scroll = onTop && key !== "top" && key !== "schedule";
          return (
            <a
              key={key}
              href={href(to)}
              className={key === active ? "is-on" : ""}
              aria-current={key === active ? "page" : undefined}
              onClick={scroll ? (e) => { e.preventDefault(); document.getElementById(`g-sec-${key}`)?.scrollIntoView({ behavior: "smooth" }); } : undefined}
            >
              {label}
            </a>
          );
        })}
      </div>
    </nav>
  );
}

/* ------------------------------------------------------------------ bottom bar */

export interface BarCta { label: string; to?: string; tel?: string; onClick?: () => void }

/** Fixed bottom action bar: optional note, 電話 button and one vermilion CTA. */
export function BottomBar({ tel, cta, note, telButton = true }: { tel: string; cta: BarCta; note?: string; telButton?: boolean }) {
  const ctaHref = cta.tel ? `tel:${cta.tel}` : cta.to ? href(cta.to) : undefined;
  return (
    <div className="g-bar">
      {note && <p className="g-bar__note">{note}</p>}
      <div className="g-bar__in">
        {telButton && (
          <a className="g-bar__tel" href={`tel:${tel}`}><Phone size={17} strokeWidth={1.8} />電話</a>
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
