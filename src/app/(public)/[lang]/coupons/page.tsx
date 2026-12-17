import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { Breadcrumbs, Loading, RelatedLinks, ShopTabs } from "@/components/guest/ui";
import { ShopChrome } from "@/components/guest/shop/ShopChrome";
import { CouponForm } from "@/components/CouponForm";
import { localeOf } from "@/server/guest/locale";
import { siteShop } from "@/server/guest/pages";
import { guestCouponHolder } from "@/server/guest/coupon-credential";
import { getCurrentMember } from "@/lib/auth/member-session";
import { listPublicCoupons, listHeldCoupons, COUPON_EXCLUSIONS } from "@/server/pricing/coupons";
import { getPool } from "@/server/db";
import { couponMessages } from "@/i18n/messages/coupons";
import { commonMessages } from "@/i18n/messages/common";
import { localizedPath } from "@/i18n/routing";
import { publicMetadata } from "@/lib/site";
import { guestMessages } from "@/i18n/messages/guest";
import { claimCoupon } from "./actions";
import { PHONE_ONLY_MODE } from "@/lib/features";

type Props = PageProps<"/[lang]/coupons">;

/** 有効期限は日付まで（R17：分単位の時刻は出さない） */
const expiryDateFormat = new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Tokyo" });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  if (!shop) return {};
  const m = guestMessages[locale];
  return publicMetadata({
    title: m.shop.couponsSeoTitle(shop.name, shop.city),
    description: `${shop.city}・${shop.genre}「${shop.name}」のクーポン・キャンペーン情報。割引額と有効期限、受け取り方を掲載しています。`,
    path: "/coupons",
    locale,
  });
}

export default function CouponPage({ params }: Props) {
  return <Suspense fallback={<Loading />}><Coupons params={params} /></Suspense>;
}

async function Coupons({ params }: Pick<Props, "params">) {
  await connection();
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  if (!shop) notFound();
  const t = couponMessages[locale];
  const m = guestMessages[locale];
  const now = new Date();
  const db = getPool();
  const [campaigns, holder] = await Promise.all([
    listPublicCoupons(db, shop.id, now),
    getCurrentMember().then((member) => guestCouponHolder(shop.id, member)),
  ]);
  const held = await listHeldCoupons(db, shop.id, holder, now);
  return <article className="space-y-4">
    <ShopChrome locale={locale} />
    <Breadcrumbs
      locale={locale}
      items={[
        { name: m.nav.top, path: "/" },
        { name: m.nav.coupons, path: "/coupons" },
      ]}
    />
    <ShopTabs current="coupons" locale={locale} />
    <h1 className="text-xl font-bold">{t.title}</h1>
    {held.length > 0 && <section className="space-y-2">
      <h2 className="g-h2">{t.held}</h2>
      <ul>{held.map((coupon) => <li key={coupon.code}>
        {coupon.title} · <code className="select-all">{coupon.code}</code>
      </li>)}</ul>
    </section>}
    {!campaigns.length && <p className="g-info">{t.empty}</p>}
    {!holder && campaigns.length > 0 && <p className="g-info">{t.loginHelp}</p>}
    {campaigns.map((campaign) => <section key={campaign.id} className="g-card space-y-2 p-4">
      <h2 className="font-display text-xl leading-7 font-bold">{campaign.title}</h2>
      <p className="text-[26px] leading-8 font-bold text-accent tabular-nums">−{commonMessages[locale].yen(campaign.discount_yen)}</p>
      <p className="text-sm text-muted">{t.types[campaign.kind]} · {t.expiryDate(expiryDateFormat.format(campaign.expires_at))}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>{campaign.stackable ? t.stack : t.cannotStack}</li>
        {campaign.declaration_required && <li>{t.declare}</li>}
        {COUPON_EXCLUSIONS.filter((rule) => campaign.exclusions.includes(rule)).map((rule) => (
          <li key={rule}>{t.exclusions[rule]}</li>
        ))}
      </ul>
      {PHONE_ONLY_MODE ? (
        <p className="g-info">{t.phoneNote}</p>
      ) : (
        <CouponForm action={claimCoupon.bind(null, locale, shop.slug, campaign.id)} submit={t.claim}>
          <details open={!holder}>
            <summary>{t.credentials}</summary>
            <label className="block">{t.proof}<input name="ref" maxLength={80} className="g-field" /></label>
            <label className="block">{t.last4}<input name="last4" maxLength={8} inputMode="numeric" className="g-field" /></label>
          </details>
        </CouponForm>
      )}
    </section>)}
    <Link href={localizedPath("/schedule", locale)} className="g-btn g-btn-primary">{t.schedule}</Link>
    <RelatedLinks
      locale={locale}
      links={[
        { path: "/girls", label: m.shop.related.girls(shop.name) },
        { path: "/price", label: m.shop.related.price(shop.name) },
        { path: "/info", label: m.shop.related.info(shop.name) },
      ]}
    />
  </article>;
}
