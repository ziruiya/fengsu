import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/auth/session";
import { SignedInBar } from "@/components/SignedInBar";
import { Flash, Loading } from "@/components/admin/AdminShell";
import {
  Field,
  Hidden,
  JaZh,
  Num,
  NewUserForm,
  Section,
  ShopProfileFields,
  UserTable,
  btnCls,
  inputCls,
  subBtnCls,
} from "@/components/admin/MasterForm";
import { getCorporationMaster, type StationRow } from "@/server/admin/master-shops";
import { isHq } from "@/server/admin/master-common";
import { listCorporateUsers } from "@/server/admin/master-staff";
import {
  createShopAction,
  createStationAction,
  saveCorporationAction,
  savePlayItemAction,
  saveStationAction,
  saveTravelBufferAction,
} from "@/app/admin/master-actions";
import { listPlayItems, type PlayItem } from "@/server/admin/master-play-items";
import { playItemMessages } from "@/i18n/messages/play-items";
import type { Locale } from "@/i18n/config";
import { HTML_LANG } from "@/i18n/config";
import { l10n } from "@/i18n/content";
import { getLocale } from "@/i18n/server";
import { adminMessages } from "@/i18n/messages/admin";
import { masterFlashText, masterMessages, type MasterMessages } from "@/i18n/messages/master";
import { readFlash } from "../../shops/[shopId]/flash";

export async function generateMetadata(): Promise<Metadata> {
  return { title: masterMessages[await getLocale()].titles.hq };
}

export default function HqMasterPage(props: PageProps<"/admin/hq/master">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

const BACK = "/admin/hq/master";

/** 本部主数据：法人设定、店铺一览与新开店、店间移动缓冲、车站总表、本部/经理账号。只有本部。 */
async function Content({ searchParams }: PageProps<"/admin/hq/master">) {
  const user = await requireAdmin(BACK);
  if (!isHq(user)) notFound();
  const locale = await getLocale();
  const t = masterMessages[locale];
  const h = t.hq;
  const m = await getCorporationMaster(user);
  if (!m) notFound();
  const [users, playItems] = await Promise.all([listCorporateUsers(user), listPlayItems(user)]);
  const { ok, err } = await readFlash(searchParams);
  const flash = masterFlashText(t, ok, err);
  const shopLabel = (s: (typeof m.shops)[number]) => l10n(s.name, s.name_zh, locale);
  const shopOptions = m.shops.map((s) => ({ id: s.id, label: shopLabel(s) }));
  const pairs = m.shops.flatMap((a, i) => m.shops.slice(i + 1).map((b) => (a.id < b.id ? [a, b] : [b, a])));
  const buffer = (a: string, b: string) => m.buffers.find((x) => x.shopAId === a && x.shopBId === b)?.minutes;

  return (
    <>
      <SignedInBar user={user} area={adminMessages[locale].area} locale={locale} />
      <main lang={HTML_LANG[locale]} className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6">
        <div className="flex items-center gap-3">
          <Link href="/admin" className="text-xs text-gray-500 underline">
            {adminMessages[locale].myShops}
          </Link>
          <h1 className="text-xl font-bold">{t.titles.hq}</h1>
        </div>
        <Flash ok={flash.ok} err={flash.err} />
        <p className="text-xs text-gray-600">{t.zhHelp}</p>

        <Section id="corp" title={h.corp}>
          <form action={saveCorporationAction} className="space-y-3">
            <Hidden values={{ back: BACK, anchor: "corp" }} />
            <JaZh t={t} label={h.corpName} name="name" ja={m.name} zh={m.name_zh} required max={100} />
            <div className="w-64">
              <Num
                label={h.travelDefault}
                name="cross_shop_travel_buffer_minutes"
                value={m.cross_shop_travel_buffer_minutes}
                min={0}
                max={600}
                required
              />
            </div>
            <button className={btnCls}>{t.save}</button>
          </form>
        </Section>

        <Section id="shops" title={h.shops}>
          <ul className="space-y-1 text-sm">
            {m.shops.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3">
                <span className="font-bold">{shopLabel(s)}</span>
                <span className="font-mono text-xs">{s.slug}</span>
                <span className="text-xs">{t.shop[s.business_type]}</span>
                <span className="text-xs">{s.is_public ? h.public : h.private}</span>
                <Link href={`/admin/shops/${s.id}/settings`} className="text-accent underline">
                  {h.settingsLink}
                </Link>
              </li>
            ))}
          </ul>
          <details className="rounded border border-dashed p-3">
            <summary className="cursor-pointer text-sm font-bold">{h.newShop}</summary>
            <p className="my-2 text-xs text-gray-600">{h.newShopHelp}</p>
            <form action={createShopAction} className="space-y-3">
              <Hidden values={{ back: BACK, anchor: "shops" }} />
              <ShopProfileFields t={t} showSlugs />
              <button className={btnCls}>{t.create}</button>
            </form>
          </details>
        </Section>

        <Section id="buffers" title={h.buffers} help={h.buffersHelp}>
          {pairs.map(([a, b]) => (
            <form key={`${a.id}${b.id}`} action={saveTravelBufferAction} className="flex flex-wrap items-center gap-2 text-sm">
              <Hidden values={{ back: BACK, anchor: "buffers", shopA: a.id, shopB: b.id }} />
              <span className="min-w-64">
                {shopLabel(a)} ⇔ {shopLabel(b)}
              </span>
              <input
                type="number"
                name="minutes"
                defaultValue={buffer(a.id, b.id) ?? ""}
                min={0}
                max={600}
                placeholder={String(m.cross_shop_travel_buffer_minutes)}
                aria-label={`${shopLabel(a)} ⇔ ${shopLabel(b)}`}
                className="w-24 rounded border p-1"
              />
              {t.minutesSuffix}
              <button className={subBtnCls}>{t.save}</button>
            </form>
          ))}
        </Section>

        <Section id="stations" title={h.stations}>
          {m.stations.map((st) => (
            <form key={st.id} action={saveStationAction} className="space-y-2 border-b pb-2">
              <Hidden values={{ back: BACK, anchor: "stations", stationId: st.id }} />
              <StationFields t={t} s={st} />
              <button className={subBtnCls}>{t.save}</button>
            </form>
          ))}
          <form action={createStationAction} className="space-y-2 rounded border border-dashed p-3">
            <Hidden values={{ back: BACK, anchor: "stations" }} />
            <h3 className="text-sm font-bold">{h.newStation}</h3>
            <StationFields t={t} />
            <button className={btnCls}>{t.add}</button>
          </form>
        </Section>

        <Section id="play-items" title={playItemMessages[locale].title}>
          {playItems.map((item) => <PlayItemForm key={item.id} item={item} locale={locale} t={t} />)}
          <PlayItemForm locale={locale} t={t} />
        </Section>

        <Section id="accounts" title={t.users.corpTitle}>
          <UserTable
            t={t}
            users={users}
            back={BACK}
            shops={shopOptions}
            grantRoles={["staff", "manager", "hq", "finance"]}
            selfId={user.id}
          />
          <NewUserForm t={t} back={BACK} roles={["hq", "finance"]} shops={[]} />
        </Section>
      </main>
    </>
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

function PlayItemForm({ item, locale, t }: { item?: PlayItem; locale: Locale; t: MasterMessages }) {
  const labels = playItemMessages[locale];
  return (
    <form action={savePlayItemAction} className="flex flex-wrap items-end gap-2 border-b pb-2">
      <Hidden values={{ back: BACK, anchor: "play-items", playItemId: item?.id ?? "" }} />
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
