import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { formatHourLabel } from "@/lib/time/tokyo";
import { AdminShell, Flash, Loading } from "@/components/admin/AdminShell";
import { Field, Hidden, JaZh, Num, Section, ShopProfileFields, btnCls, inputCls, subBtnCls } from "@/components/admin/MasterForm";
import { getShopMaster } from "@/server/admin/master-shops";
import { isHq } from "@/server/admin/master-common";
import {
  addAreaAction,
  deleteAreaAction,
  linkStationAction,
  saveAreaAction,
  saveBookingSettingsAction,
  saveShopProfileAction,
  saveShopStationAction,
  unlinkStationAction,
} from "@/app/admin/master-actions";
import { l10n } from "@/i18n/content";
import { getLocale } from "@/i18n/server";
import { masterFlashText, masterMessages } from "@/i18n/messages/master";
import { readFlash } from "../flash";

export async function generateMetadata(): Promise<Metadata> {
  return { title: masterMessages[await getLocale()].titles.settings };
}

export default function SettingsPage(props: PageProps<"/admin/shops/[shopId]/settings">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

/** 店舗設定：店铺资料・业态开关・营业时间、予約運用、派遣エリア、最寄り駅。本店店长与本部可改。 */
async function Content({ params, searchParams }: PageProps<"/admin/shops/[shopId]/settings">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId, ["manager", "hq"]);
  const locale = await getLocale();
  const t = masterMessages[locale];
  const m = await getShopMaster(user, shop.id);
  if (!m) notFound();
  const { ok, err } = await readFlash(searchParams);
  const flash = masterFlashText(t, ok, err);
  const back = `/admin/shops/${shop.id}/settings`;
  const base = { back, shopId: shop.id };
  const b = t.booking;
  const s = m.settings;
  const hhmm = (v: number | null) => (v === null ? "" : formatHourLabel(v));

  return (
    <AdminShell user={user} shop={shop} active="settings" locale={locale}>
      <h1 className="text-xl font-bold">{t.titles.settings}</h1>
      <Flash ok={flash.ok} err={flash.err} />
      <p className="text-xs text-gray-600">{t.zhHelp}</p>

      <Section id="profile" title={t.shop.profile}>
        <form action={saveShopProfileAction} className="space-y-3">
          <Hidden values={{ ...base, anchor: "profile" }} />
          <ShopProfileFields t={t} p={m.profile} slugs={m.slugs} showSlugs={isHq(user)} />
          <button className={btnCls}>{t.save}</button>
        </form>
      </Section>

      <Section id="booking" title={b.title}>
        <form action={saveBookingSettingsAction} className="space-y-3">
          <Hidden values={{ ...base, anchor: "booking" }} />
          <div className="grid gap-2 sm:grid-cols-3">
            <Num label={locale === "ja" ? "予約可能日数（今日を含む）" : "可约天数（含今天）"} name="advance_booking_days" value={s.advance_booking_days} min={1} max={365} required />
            <Num label={b.hold} name="hold_minutes" value={s.hold_minutes} min={1} max={180} required />
            <Num label={b.firstCall} name="first_call_minutes" value={s.first_call_minutes} min={1} max={60} required />
            <Num label={b.secondCall} name="second_call_minutes" value={s.second_call_minutes} min={1} max={180} required />
            <Num label={b.minPrep} name="min_prep_minutes" value={s.min_prep_minutes} min={0} max={1440} required />
            <Num
              label={b.minCallback}
              name="min_callback_window_minutes"
              value={s.min_callback_window_minutes}
              min={1}
              max={180}
              required
            />
            <Num
              label={b.guestCancel}
              name="guest_cancel_cutoff_minutes"
              value={s.guest_cancel_cutoff_minutes}
              min={0}
              max={2880}
              required
            />
            <Num label={b.preBuffer} name="pre_buffer_minutes" value={s.pre_buffer_minutes} min={0} max={180} required />
            <Num label={b.postBuffer} name="post_buffer_minutes" value={s.post_buffer_minutes} min={0} max={180} required />
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label={b.staffedFrom} help={t.hhmmHelp}>
              <input
                name="staffed_from"
                defaultValue={hhmm(s.staffed_from_minute)}
                pattern="\d{1,2}:\d{2}"
                className={inputCls}
              />
            </Field>
            <Field label={b.staffedTo} help={b.staffedHelp}>
              <input name="staffed_to" defaultValue={hhmm(s.staffed_to_minute)} pattern="\d{1,2}:\d{2}" className={inputCls} />
            </Field>
          </div>
          <button className={btnCls}>{t.save}</button>
        </form>
      </Section>

      <Section id="areas" title={t.areas.title} help={t.areas.help}>
        {m.areas.length === 0 && <p className="text-sm text-gray-600">{t.areas.empty}</p>}
        {m.areas.map((a) => (
          <div key={a.id} className="flex flex-wrap items-end gap-2 border-b pb-2">
            <form action={saveAreaAction} className="flex flex-1 flex-wrap items-end gap-2">
              <Hidden values={{ ...base, anchor: "areas", areaId: a.id }} />
              <div className="min-w-72 flex-1">
                <JaZh t={t} label={t.areas.name} name="name" ja={a.name} zh={a.name_zh} required max={60} />
              </div>
              <div className="w-28">
                <Num
                  label={t.areas.buffer}
                  name="travel_buffer_minutes"
                  value={a.travel_buffer_minutes}
                  min={0}
                  max={240}
                  required
                />
              </div>
              <div className="w-20">
                <Num label={t.areas.sort} name="sort" value={a.sort} />
              </div>
              <button className={subBtnCls}>{t.save}</button>
            </form>
            <form action={deleteAreaAction}>
              <Hidden values={{ ...base, anchor: "areas", areaId: a.id }} />
              <button className={`${subBtnCls} text-red-700`}>{t.remove}</button>
            </form>
          </div>
        ))}
        <form action={addAreaAction} className="flex flex-wrap items-end gap-2 rounded border border-dashed p-2">
          <Hidden values={{ ...base, anchor: "areas" }} />
          <div className="min-w-72 flex-1">
            <JaZh t={t} label={t.areas.name} name="name" ja="" zh="" required max={60} />
          </div>
          <div className="w-28">
            <Num label={t.areas.buffer} name="travel_buffer_minutes" value={0} min={0} max={240} required />
          </div>
          <div className="w-20">
            <Num label={t.areas.sort} name="sort" value={(m.areas.at(-1)?.sort ?? 0) + 10} />
          </div>
          <button className={btnCls}>{t.add}</button>
        </form>
      </Section>

      <Section id="stations" title={t.stations.title} help={t.stations.help}>
        {m.stations.length === 0 && <p className="text-sm text-gray-600">{t.stations.empty}</p>}
        {m.stations.map((st) => (
          <div key={st.id} className="flex flex-wrap items-end gap-2 border-b pb-2 text-sm">
            <span className="min-w-40 flex-1">
              {l10n(st.name, st.name_zh, locale)}（{l10n(st.city, st.city_zh, locale)}）
            </span>
            <form action={saveShopStationAction} className="flex items-end gap-2">
              <Hidden values={{ ...base, anchor: "stations", stationId: st.id }} />
              <div className="w-24">
                <Num label={t.stations.walk} name="walk_minutes" value={st.walk_minutes} min={0} max={60} />
              </div>
              <div className="w-20">
                <Num label={t.stations.sort} name="sort" value={st.link_sort} />
              </div>
              <button className={subBtnCls}>{t.save}</button>
            </form>
            <form action={unlinkStationAction}>
              <Hidden values={{ ...base, anchor: "stations", stationId: st.id }} />
              <button className={`${subBtnCls} text-red-700`}>{t.remove}</button>
            </form>
          </div>
        ))}
        {m.stationChoices.length === 0 ? (
          <p className="text-xs text-gray-600">{t.stations.noChoice}</p>
        ) : (
          <form action={linkStationAction} className="flex flex-wrap items-end gap-2 rounded border border-dashed p-2">
            <Hidden values={{ ...base, anchor: "stations" }} />
            <Field label={t.stations.station}>
              <select name="stationId" className={inputCls}>
                {m.stationChoices.map((st) => (
                  <option key={st.id} value={st.id}>
                    {l10n(st.name, st.name_zh, locale)}（{l10n(st.prefecture, st.prefecture_zh, locale)}
                    {l10n(st.city, st.city_zh, locale)}）
                  </option>
                ))}
              </select>
            </Field>
            <div className="w-24">
              <Num label={t.stations.walk} name="walk_minutes" value={null} min={0} max={60} />
            </div>
            <div className="w-20">
              <Num label={t.stations.sort} name="sort" value={(m.stations.at(-1)?.link_sort ?? 0) + 10} />
            </div>
            <button className={btnCls}>{t.add}</button>
          </form>
        )}
      </Section>
    </AdminShell>
  );
}
