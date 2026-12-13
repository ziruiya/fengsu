import { useState, type ReactNode } from "react";
import {
  House, BookOpen, PhoneIncoming, Truck, CalendarDays, Users, Tag, User, Ticket,
  ClipboardCheck, ChartColumn, Settings, IdCard, ChevronDown, Menu, X,
} from "lucide-react";
import { href, withQuery, type Route } from "../router";
import { NOW, TODAY, type Role } from "../data";

// ------------------------------------------------------------------ helpers

/** Prototype display role, read from `?role=manager` (default: staff). */
export const roleOf = (r: Route): Role => (r.q.get("role") === "manager" ? "manager" : "staff");

/** Admin link that keeps the current role query. `to` may carry its own query (e.g. "/admin/casts/aoi?tab=options"). */
export function ln(r: Route, to: string) {
  if (roleOf(r) !== "manager") return href(to);
  return href(to + (to.includes("?") ? "&" : "?") + "role=manager");
}

/** Same path with several query keys replaced / removed (null removes). */
export function withQueries(r: Route, updates: Record<string, string | null>) {
  const q = new URLSearchParams(r.q);
  for (const [k, v] of Object.entries(updates)) {
    if (v === null) q.delete(k); else q.set(k, v);
  }
  const s = q.toString();
  return `#/${r.path.join("/")}${s ? `?${s}` : ""}`;
}

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ------------------------------------------------------------------ small pieces

export type Tone = "neutral" | "ok" | "warn" | "prog" | "danger" | "act";

/** Rounded pill. `solid` fills with the tone colour (e.g. 要注意, 漏れ 1). */
export function Pill({ tone = "neutral", solid, block, children }: { tone?: Tone; solid?: boolean; block?: boolean; children: ReactNode }) {
  return <span className={cx("ad-pill", `ad-pill--${tone}`, solid && "ad-pill--solid", block && "ad-pill--block")}>{children}</span>;
}

/** Section header: chevron + title + count + note, optional right-hand link/action. */
export function SectionHead({ title, count, note, right, open = true, onToggle }: {
  title: ReactNode; count?: ReactNode; note?: ReactNode; right?: ReactNode; open?: boolean; onToggle?: () => void;
}) {
  return (
    <div className="ad-sec__head">
      <button type="button" className="ad-sec__toggle" onClick={onToggle} aria-expanded={open}>
        <ChevronDown size={16} className={cx("ad-sec__chev", !open && "ad-sec__chev--closed")} aria-hidden />
        <span className="ad-sec__title" role="heading" aria-level={2}>{title}</span>
        {count !== undefined && <span className="ad-sec__count">{count}</span>}
        {note && <span className="ad-sec__note">{note}</span>}
      </button>
      {right && <div className="ad-sec__right">{right}</div>}
    </div>
  );
}

/** Collapsible section wrapper with its own open state. */
export function Section({ title, count, note, right, defaultOpen = true, closedText, children }: {
  title: ReactNode; count?: ReactNode; note?: ReactNode; right?: ReactNode; defaultOpen?: boolean; closedText?: ReactNode; children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="ad-sec">
      <SectionHead title={title} count={count} note={note} right={right} open={open} onToggle={() => setOpen(!open)} />
      {open ? children : closedText !== undefined ? <button type="button" className="ad-closed" onClick={() => setOpen(true)}>{closedText}</button> : null}
    </section>
  );
}

export interface Col { label: ReactNode; align?: "left" | "right" | "center"; width?: number | string; className?: string }
export interface Row { key: string | number; cells: ReactNode[]; accent?: Tone; selected?: boolean }

/** Plain data table on a card: tinted header, zebra rows, optional coloured left accent per row. */
export function Table({ cols, rows, footer, className }: { cols: Col[]; rows: Row[]; footer?: ReactNode; className?: string }) {
  return (
    <div className={cx("ad-tablewrap", className)}>
      <div className="ad-tablescroll">
        <table className="ad-table">
          <thead>
            <tr>
              {cols.map((c, i) => (
                <th key={i} style={{ width: c.width, textAlign: c.align ?? "left" }} className={c.className}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={cx(row.accent && `ad-row--${row.accent}`, row.selected && "ad-row--sel")}>
                {row.cells.map((cell, i) => (
                  <td key={i} style={{ textAlign: cols[i]?.align ?? "left" }} className={cols[i]?.className}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {footer && <div className="ad-table__foot">{footer}</div>}
    </div>
  );
}

/** Label / value list used in detail cards. */
export function Dl({ rows, labelWidth = 104 }: { rows: [ReactNode, ReactNode][]; labelWidth?: number }) {
  return (
    <dl className="ad-dl" style={{ gridTemplateColumns: `${labelWidth}px 1fr` }}>
      {rows.map(([k, v], i) => (
        <div className="ad-dl__row" key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Pager line under long tables. */
export function Pager({ text }: { text: ReactNode }) {
  return (
    <div className="ad-pager">
      <span>{text}</span>
      <span className="ad-pager__btns">
        <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm">前へ</button>
        <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm">次へ</button>
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ shell

export type NavKey =
  | "home" | "ledger" | "phone" | "dispatch" | "shifts"
  | "casts" | "pricing" | "customers" | "coupons" | "review" | "report"
  | "settings" | "staff";

interface NavItem { key: NavKey; label: string; to: string; icon: ReactNode; badge?: { n: number; tone: "act" | "warn" } }

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "日次運用",
    items: [
      { key: "home", label: "ホーム", to: "/admin", icon: <House size={16} /> },
      { key: "ledger", label: "予約台帳", to: "/admin/ledger", icon: <BookOpen size={16} />, badge: { n: 4, tone: "act" } },
      { key: "phone", label: "電話直接受付", to: "/admin", icon: <PhoneIncoming size={16} /> },
      { key: "dispatch", label: "派遣ボード", to: "/admin/dispatch", icon: <Truck size={16} />, badge: { n: 1, tone: "warn" } },
      { key: "shifts", label: "出勤・班表", to: "/admin/shifts", icon: <CalendarDays size={16} /> },
    ],
  },
  {
    group: "店舗管理",
    items: [
      { key: "casts", label: "女の子", to: "/admin/casts/aoi", icon: <Users size={16} /> },
      { key: "pricing", label: "料金", to: "/admin", icon: <Tag size={16} /> },
      { key: "customers", label: "お客様", to: "/admin/customers", icon: <User size={16} /> },
      { key: "coupons", label: "クーポン", to: "/admin", icon: <Ticket size={16} /> },
      { key: "review", label: "掲載審査", to: "/admin", icon: <ClipboardCheck size={16} />, badge: { n: 2, tone: "warn" } },
      { key: "report", label: "日次レポート", to: "/admin", icon: <ChartColumn size={16} /> },
    ],
  },
  {
    group: "店舗設定",
    items: [
      { key: "settings", label: "店舗設定", to: "/admin", icon: <Settings size={16} /> },
      { key: "staff", label: "スタッフ", to: "/admin", icon: <IdCard size={16} /> },
    ],
  },
];

function SideNav({ r, active }: { r: Route; active: NavKey }) {
  const role = roleOf(r);
  return (
    <>
      <div className="ad-side__shop">
        <div className="ad-side__name">小牧店</div>
        <a className="ad-side__switch" href={ln(r, "/admin")}>店舗を切り替える</a>
      </div>
      <nav className="ad-side__nav" aria-label="管理メニュー">
        {NAV.map((g) => (
          <div className="ad-side__group" key={g.group}>
            <div className="ad-side__glabel">{g.group}</div>
            <ul>
              {g.items.map((it) => (
                <li key={it.key}>
                  <a
                    href={ln(r, it.to)}
                    className={cx("ad-side__item", it.key === active && "ad-side__item--on")}
                    aria-current={it.key === active ? "page" : undefined}
                  >
                    <span className="ad-side__icon" aria-hidden>{it.icon}</span>
                    <span className="ad-side__label">{it.label}</span>
                    {it.badge && <span className={cx("ad-side__badge", `ad-side__badge--${it.badge.tone}`)}>{it.badge.n}</span>}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="ad-side__foot">
        <div>{role === "manager" ? "店長 佐藤（仮）" : "受付 山田（仮）"}</div>
        <a href={href("/pages")}>ログアウト</a>
      </div>
    </>
  );
}

/** Admin page frame: dark sidebar, top bar with title / business day / badges / role toggle. */
export function Shell({ r, active, title, badges, children }: {
  r: Route; active: NavKey; title: ReactNode; badges?: ReactNode; children: ReactNode;
}) {
  const role = roleOf(r);
  const [menu, setMenu] = useState(false);
  return (
    <div className="ad">
      <aside className="ad-side">
        <SideNav r={r} active={active} />
      </aside>

      {/* compact bar for narrow screens */}
      <div className="ad-mbar">
        <div className="ad-mbar__shop">小牧店</div>
        <button type="button" className="ad-mbar__btn" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="メニュー">
          {menu ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      {menu && (
        <div className="ad-mmenu">
          <SideNav r={r} active={active} />
        </div>
      )}

      <div className="ad-main">
        <header className="ad-top">
          <div className="ad-top__left">
            <h1 className="ad-top__title">{title}</h1>
            <span className="ad-top__day tnum">営業日 {TODAY}・{NOW}</span>
            {badges && <span className="ad-top__badges">{badges}</span>}
          </div>
          <div className="ad-role">
            <span className="ad-role__label">原型の表示権限</span>
            <span className="ad-role__seg">
              <a href={withQuery(r, "role", null)} className={cx(role === "staff" && "ad-role--on")}>店員</a>
              <a href={withQuery(r, "role", "manager")} className={cx(role === "manager" && "ad-role--on")}>店長</a>
            </span>
          </div>
        </header>
        <main className="ad-body">{children}</main>
      </div>
    </div>
  );
}
