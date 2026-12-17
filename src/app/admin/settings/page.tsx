import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireSiteShop } from "@/lib/auth/session";
import { formatHourLabel } from "@/lib/time/tokyo";
import { AdminShell, Flash, Loading } from "@/components/admin/AdminShell";
import { Field, Hidden, JaZh, Num, Section, ShopProfileFields, btnCls, inputCls, subBtnCls } from "@/components/admin/MasterForm";
import { getCorporationMaster, getShopMaster, type StationRow } from "@/server/admin/master-shops";
import { listPlayItems, type PlayItem } from "@/server/admin/master-play-items";
import { playItemMessages } from "@/i18n/messages/play-items";
import type { Locale } from "@/i18n/config";
import { isHq } from "@/server/admin/master-common";
import {
  addAreaAction,
  createStationAction,
  deleteAreaAction,
  linkStationAction,
  saveAreaAction,
  saveBookingSettingsAction,
  saveCorporationAction,
  savePlayItemAction,
  saveShopProfileAction,
  saveShopStationAction,
  saveStationAction,
  unlinkStationAction,
} from "@/app/admin/master-actions";
import { l10n } from "@/i18n/content";
import { getLocale } from "@/i18n/server";
import { masterFlashText, masterMessages, type MasterMessages } from "@/i18n/messages/master";
import { readFlash } from "../flash";

export async function generateMetadata(): Promise<Metadata> {
  return { title: masterMessages[await getLocale()].titles.settings };
}

export default function SettingsPage(props: PageProps<"/admin/settings">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

/**
 * 店舗設定：店铺资料・业态开关・营业时间、予約運用、派遣エリア、最寄り駅。店长与本部可改。
 * 单店化 B-2：原 HQ master 的法人设定・车站总表・プレイ項目并入此处（仅本部可见）；
 * 店铺列表/新开店铺已删除，本部账号管理并入员工区。
 */
async function Content({ searchParams }: PageProps<"/admin/settings">) {
  const { user, shop } = await requireSiteShop(["manager", "hq"]);
  const locale = await getLocale();
  const t = masterMessages[locale];
  const m = await getShopMaster(user, shop.id);
  if (!m) notFound();
  const { ok, err } = await readFlash(searchParams);
  const flash = masterFlashText(t, ok, err);
  const back = "/admin/settings";
  const base = { back };
  const hq = isHq(user);
  const [corp, playItems] = hq
    ? await Promise.all([getCorporationMaster(user), listPlayItems(user)])
    : [null, []];
  const h = t.hq;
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
          <ShopProfileFields t={t} p={m.profile} slugs={m.slugs} showSlugs={hq} />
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
      {hq && corp && (
        <>
          <Section id="corp" title={h.corp}>
            <form action={saveCorporationAction} className="space-y-3">
              <Hidden values={{ back, anchor: "corp" }} />
              <JaZh t={t} label={h.corpName} name="name" ja={corp.name} zh={corp.name_zh} required max={100} />
              <button className={btnCls}>{t.save}</button>
            </form>
          </Section>

          <Section id="station-master" title={h.stations}>
            {corp.stations.map((st) => (
              <form key={st.id} action={saveStationAction} className="space-y-2 border-b pb-2">
                <Hidden values={{ back, anchor: "station-master", stationId: st.id }} />
                <StationFields t={t} s={st} />
                <button className={subBtnCls}>{t.save}</button>
              </form>
            ))}
            <form action={createStationAction} className="space-y-2 rounded border border-dashed p-3">
              <Hidden values={{ back, anchor: "station-master" }} />
              <h3 className="text-sm font-bold">{h.newStation}</h3>
              <StationFields t={t} />
              <button className={btnCls}>{t.add}</button>
            </form>
          </Section>

          <Section id="play-items" title={playItemMessages[locale].title}>
            {playItems.map((item) => (
              <PlayItemForm key={item.id} item={item} locale={locale} t={t} back={back} />
            ))}
            <PlayItemForm locale={locale} t={t} back={back} />
          </Section>
        </>
      )}
    </AdminShell>
  );
}

function StationFields({ t, s }: { t: MasterMessages; s?: StationRow }) {
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-4">
        <Field label={t.hq.stationSlug}>
          <input name="slug" defaultValue={s?.slug ?? ""} required pattern="[a-z0-9\-]+" className={inputCls} />
        </Field>
        <Num label={t.stations.sort} name="sort" value={s?.sort ?? 0} />
      </div>
      <JaZh t={t} label={t.hq.stationName} name="name" ja={s?.name} zh={s?.name_zh} required max={60} />
      <JaZh t={t} label={t.shop.prefecture} name="prefecture" ja={s?.prefecture} zh={s?.prefecture_zh} required max={60} />
      <JaZh t={t} label={t.shop.city} name="city" ja={s?.city} zh={s?.city_zh} required max={60} />
    </div>
  );
}

function PlayItemForm({ item, locale, t, back }: { item?: PlayItem; locale: Locale; t: MasterMessages; back: string }) {
  const labels = playItemMessages[locale];
  return (
    <form action={savePlayItemAction} className="flex flex-wrap items-end gap-2 border-b pb-2">
      <Hidden values={{ back, anchor: "play-items", playItemId: item?.id ?? "" }} />
      <JaZh t={t} label={labels.name} name="name" ja={item?.name} zh={item?.name_zh} required max={200} />
      <div className="w-24">
        <Num label={labels.sort} name="sort" value={item?.sort ?? 0} min={-9999} max={9999} required />
      </div>
      <label className="flex items-center gap-1 p-1 text-sm">
        <input type="checkbox" name="active" defaultChecked={item?.active ?? true} />
        {labels.active}
      </label>
      <button className={item ? subBtnCls : btnCls}>{item ? t.save : t.add}</button>
    </form>
  );
}
