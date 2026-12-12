import Link from "next/link";
import { SHOP_MARK_LABEL, SLOT_MARK_LABEL } from "@/lib/availability";
import { displayHourLabel } from "@/lib/time/tokyo";
import type { CastSegment, ShopSlotRow } from "@/server/guest/timetable";
import type { Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { guestMessages } from "@/i18n/messages/guest";

const telHref = (phone: string) => `tel:${phone.replace(/[^0-9+]/g, "")}`;

/**
 * 店铺级时间表（30 分一格）：◎＝空 4 人以上／○＝2–3 人／△＝1 人／TEL／-（计划书 §1.1）。
 * 点 ◎○△ 进入该时刻可约的女孩列表。
 */
export function ShopTimetable({
  slug,
  date,
  slots,
  phone,
  locale,
}: {
  slug: string;
  date: string;
  slots: ShopSlotRow[];
  phone: string;
  locale: Locale;
}) {
  const t = guestMessages[locale].timetable;
  return (
    <div className="space-y-2">
      <ul className="grid grid-cols-4 gap-1 text-center text-xs sm:grid-cols-6" data-timetable="shop">
        {slots.map((s) => {
          const label = displayHourLabel(s.start, date);
          const mark = SHOP_MARK_LABEL[s.mark];
          const bookable = s.mark === "many" || s.mark === "some" || s.mark === "few";
          return (
            <li key={s.start.toISOString()} data-mark={s.mark}>
              {bookable ? (
                <Link
                  href={localizedPath(`/shop/${slug}/available?start=${encodeURIComponent(s.start.toISOString())}`, locale)}
                  className="block rounded border border-accent py-1 text-accent"
                  rel="nofollow"
                >
                  <span className="block text-gray-600">{label}</span>
                  <span className="text-base font-bold" aria-hidden="true">{mark}</span>
                  <span className="sr-only">{t.shopOpenSr(s.openCount)}</span>
                </Link>
              ) : s.mark === "tel" ? (
                <a href={telHref(phone)} className="block rounded border py-1" aria-label={t.slotTel(label)}>
                  <span className="block text-gray-600">{label}</span>
                  <span className="font-bold" aria-hidden="true">{mark}</span>
                </a>
              ) : (
                <span className="block rounded border border-gray-100 py-1 text-gray-500">
                  <span className="block">{label}</span>
                  <span aria-hidden="true">{mark}</span>
                  <span className="sr-only">{t.closedSr}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-gray-600">{t.shopLegend}</p>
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
  if (segments.length === 0) return <p className="text-sm text-gray-600">{m.cast.noShift}</p>;
  return (
    <div className="space-y-4">
      {segments.map((seg) => (
        <section key={seg.shop.id + seg.shiftFrom.toISOString()} data-segment-shop={seg.shop.slug}>
          <h3 className="mb-1 text-sm font-bold">
            <Link href={localizedPath(`/shop/${seg.shop.slug}`, locale)} className="text-accent underline">
              {seg.shop.name}
            </Link>
            {seg.shop.isOuen && <span className="ml-1 rounded bg-sky-100 px-1 text-xs font-normal text-sky-800">{m.badge.ouen}</span>}
            <span className="ml-2 font-normal text-gray-600">
              {displayHourLabel(seg.shiftFrom, date)}〜{displayHourLabel(seg.shiftTo, date)}
            </span>
          </h3>
          <ul className="grid grid-cols-4 gap-1 text-center text-xs sm:grid-cols-6">
            {seg.cells.map((c) => {
              const label = displayHourLabel(c.start, date);
              return (
                <li key={c.start.toISOString()} data-mark={c.mark}>
                  {c.mark === "open" ? (
                    <Link
                      href={localizedPath(`/reserve?shop=${seg.shop.slug}&cast=${castId}&start=${encodeURIComponent(c.start.toISOString())}`, locale)}
                      className="block rounded border border-accent py-1 text-accent"
                      rel="nofollow"
                    >
                      <span className="block text-gray-600">{label}</span>
                      <span className="text-base font-bold" aria-hidden="true">{SLOT_MARK_LABEL.open}</span>
                      <span className="sr-only">{t.castOpenSr}</span>
                    </Link>
                  ) : c.mark === "tel" ? (
                    <a
                      href={telHref(phones[seg.shop.id] ?? "")}
                      className="block rounded border py-1"
                      aria-label={t.slotTel(label)}
                    >
                      <span className="block text-gray-600">{label}</span>
                      <span className="font-bold" aria-hidden="true">TEL</span>
                    </a>
                  ) : (
                    <span className="block rounded border border-gray-100 py-1 text-gray-500">
                      <span className="block">{label}</span>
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
      <p className="text-xs text-gray-600">{t.castLegend}</p>
    </div>
  );
}
