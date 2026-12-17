import Link from "next/link";
import { SHOP_MARK_LABEL, SLOT_MARK_LABEL } from "@/lib/availability";
import { formatGuestDisplayHourLabel, formatGuestDisplayRange } from "@/lib/time/tokyo";
import type { CastSegment, ShopSlotRow } from "@/server/guest/timetable";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { reviewMessages } from "@/i18n/messages/reviews";
import { guestMessages } from "@/i18n/messages/guest";

import { guestUiMessages } from "@/i18n/messages/guest-ui";
import { telHref } from "./ui";
import { PHONE_ONLY_MODE } from "@/lib/features";

/**
 * 格子样式：可约程度用臙脂的浓淡表达（◎ 实心 > ○ 淡底 > △ 描边），TEL 为墨色描边，不可约只留时刻。
 * 手机 4 列、平板 6 列，每格高 ≥ 56px 便于拇指点按。
 */
const CELL = "flex min-h-14 flex-col items-center justify-center rounded-lg leading-tight tabular-nums";
const SHOP_CELL: Record<"many" | "some" | "few", string> = {
  many: "bg-accent text-white",
  some: "bg-accent/12 text-accent ring-1 ring-accent/30",
  few: "bg-surface text-accent ring-1 ring-accent/60",
};
const TEL_CELL = "bg-surface text-ink ring-1 ring-ink/35";
const OFF_CELL = "text-muted/70 bg-[#efe9ed]";

/**
 * 店铺级时间表（30 分一格）：◎＝空 4 人以上／○＝2–3 人／△＝1 人／TEL／-（计划书 §1.1）。
 * 点 ◎○△ 进入该时刻可约的女孩列表。
 */
export function ShopTimetable({
  date,
  slots,
  phone,
  locale,
}: {
  date: string;
  slots: ShopSlotRow[];
  phone: string;
  locale: Locale;
}) {
  const t = guestMessages[locale].timetable;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{guestUiMessages[locale].timetableHint}</p>
      <ul className="grid grid-cols-4 gap-1.5 text-center text-xs sm:grid-cols-6" data-timetable="shop">
        {slots.map((s) => {
          const label = formatGuestDisplayHourLabel(s.start, date);
          const mark = SHOP_MARK_LABEL[s.mark];
          const bookable = s.mark === "many" || s.mark === "some" || s.mark === "few";
          return (
            <li key={s.start.toISOString()} data-mark={s.mark}>
              {bookable ? (
                <Link
                  href={localizedPath(`/available?start=${encodeURIComponent(s.start.toISOString())}`, locale)}
                  className={`${CELL} ${SHOP_CELL[s.mark as "many" | "some" | "few"]} active:scale-95`}
                  rel="nofollow"
                >
                  <span className="text-[11px] opacity-85">{label}</span>
                  <span className="text-lg font-bold" aria-hidden="true">{mark}</span>
                  <span className="sr-only">{t.shopOpenSr(s.openCount)}</span>
                </Link>
              ) : s.mark === "tel" ? (
                <a href={telHref(phone)} className={`${CELL} ${TEL_CELL}`} aria-label={t.slotTel(label)}>
                  <span className="text-[11px] text-muted">{label}</span>
                  <span className="text-xs font-bold" aria-hidden="true">{mark}</span>
                </a>
              ) : (
                <span className={`${CELL} ${OFF_CELL}`}>
                  <span className="text-[11px]">{label}</span>
                  <span aria-hidden="true">{mark}</span>
                  <span className="sr-only">{t.closedSr}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="g-note">{t.shopLegend}</p>
    </div>
  );
}

/** 女孩个人时间表：按店铺分段（同日跨店不混成一张表，§15.3）。点 ○ 带着「日期＋店铺＋时段」进入预约。 */
export function CastTimetable({
  castId,
  date,
  segments,
  phones,
  locale,
}: {
  castId: string;
  date: string;
  segments: CastSegment[];
  phones: Record<string, string>;
  locale: Locale;
}) {
  const m = guestMessages[locale];
  const t = m.timetable;
  if (segments.length === 0) return <p className="g-info">{m.cast.noShift}</p>;
  return (
    <div className="space-y-4">
      {segments.map((seg) => (
        <section key={seg.shop.id + seg.shiftFrom.toISOString()} data-segment-shop={seg.shop.slug}>
          <h3 className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold">
            <Link href={localizedPath("/", locale)} className="g-link">
              {seg.shop.name}
            </Link>
            <span className="font-normal text-muted tabular-nums">
              {formatGuestDisplayRange(seg.shiftFrom, seg.shiftTo, date)}
            </span>
          </h3>
          <ul className="grid grid-cols-4 gap-1.5 text-center text-xs sm:grid-cols-6">
            {seg.cells.map((c) => {
              const label = formatGuestDisplayHourLabel(c.start, date);
              return (
                <li key={c.start.toISOString()} data-mark={c.mark}>
                  {c.mark === "open" && PHONE_ONLY_MODE ? (
                    <a
                      href={telHref(phones[seg.shop.id] ?? "")}
                      className={`${CELL} ${SHOP_CELL.some} active:scale-95`}
                      aria-label={t.slotTel(label)}
                    >
                      <span className="text-[11px] opacity-85">{label}</span>
                      <span className="text-lg font-bold" aria-hidden="true">{SLOT_MARK_LABEL.open}</span>
                      <span className="sr-only">{t.castOpenSr}</span>
                    </a>
                  ) : c.mark === "open" ? (
                    <Link
                      href={localizedPath(`/reserve?shop=${seg.shop.slug}&cast=${castId}&start=${encodeURIComponent(c.start.toISOString())}`, locale)}
                      className={`${CELL} ${SHOP_CELL.some} active:scale-95`}
                      rel="nofollow"
                    >
                      <span className="text-[11px] opacity-85">{label}</span>
                      <span className="text-lg font-bold" aria-hidden="true">{SLOT_MARK_LABEL.open}</span>
                      <span className="sr-only">{t.castOpenSr}</span>
                    </Link>
                  ) : c.waitlist && PHONE_ONLY_MODE ? (
                    <a href={telHref(phones[seg.shop.id] ?? "")} className={`${CELL} ${TEL_CELL}`} aria-label={t.slotTel(label)}>
                      <span className="text-[11px]">{label}</span>
                      <span className="text-xs font-bold" aria-hidden="true">TEL</span>
                    </a>
                  ) : c.waitlist ? (
                    <Link
                      href={localizedPath(`/reservation?${new URLSearchParams({ waitShop: seg.shop.id, waitCast: castId, waitStart: c.start.toISOString() })}#waitlist-register`, locale)}
                      className={`${CELL} ${TEL_CELL}`}
                      rel="nofollow"
                    >
                      <span className="text-[11px]">{label}</span>
                      <span className="text-xs font-bold">{reviewMessages[locale].waitlist}</span>
                    </Link>
                  ) : c.mark === "tel" ? (
                    <a
                      href={telHref(phones[seg.shop.id] ?? "")}
                      className={`${CELL} ${TEL_CELL}`}
                      aria-label={t.slotTel(label)}
                    >
                      <span className="text-[11px] text-muted">{label}</span>
                      <span className="text-xs font-bold" aria-hidden="true">TEL</span>
                    </a>
                  ) : (
                    <span className={`${CELL} ${OFF_CELL}`}>
                      <span className="text-[11px]">{label}</span>
                      <span aria-hidden="true">-</span>
                      <span className="sr-only">{t.closedSr}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="g-note">{t.castLegend}</p>
    </div>
  );
}
