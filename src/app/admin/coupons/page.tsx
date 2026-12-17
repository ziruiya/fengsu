import Link from "next/link";
import { Suspense } from "react";
import { requireSiteShop } from "@/lib/auth/session";
import { AdminShell, Loading } from "@/components/admin/AdminShell";
import { CouponForm } from "@/components/CouponForm";
import { query } from "@/server/db";
import { COUPON_EXCLUSIONS, COUPON_KINDS } from "@/server/pricing/coupons";
import { getLocale } from "@/i18n/server";
import { couponMessages } from "@/i18n/messages/coupons";
import { formatTokyo } from "@/lib/time/tokyo";
import { createCampaign, issueCampaign } from "./actions";

const field = "block w-full rounded border px-2 py-1";

export default function CouponsPage() {
  return <Suspense fallback={<Loading />}><Coupons /></Suspense>;
}

async function Coupons() {
  const { user, shop } = await requireSiteShop(["manager", "hq"]);
  const locale = await getLocale();
  const t = couponMessages[locale];
  // 单店化：只列适用于本站的活动，不列其他店铺（演示店数据不进管理端）。
  const campaigns = await query<{
    id: string; title: string; kind: typeof COUPON_KINDS[number]; expires_at: Date; total_limit: number;
    issued: number; redeemed: number;
  }>(
    `SELECT c.id, c.title, c.kind, c.expires_at, c.total_limit,
            (SELECT count(*)::int FROM coupon_codes cc WHERE cc.campaign_id = c.id) AS issued,
            (SELECT count(*)::int FROM coupon_codes cc JOIN coupon_redemptions r ON r.code_id = cc.id
              WHERE cc.campaign_id = c.id AND r.released_at IS NULL) AS redeemed
       FROM coupon_campaigns c JOIN shops s ON s.id = $1 WHERE fs_coupon_in_scope(c, s)
      ORDER BY c.expires_at DESC`, [shop.id],
  );
  return <AdminShell user={user} shop={shop} active="coupons" locale={locale}>
    <h1 className="text-xl font-bold">{t.title}</h1>
    <Link href="/admin/prices" className="text-accent underline">{locale === "ja" ? "料金表" : "价格簿"}</Link>
    <div className="grid gap-4 lg:grid-cols-2">
      <CouponForm action={createCampaign} submit={t.create}>
        <div className="grid gap-2 sm:grid-cols-2">
          <label>{t.name}<input name="title" maxLength={100} className={field} required /></label>
          <label>{t.type}<select name="kind" className={field}>{COUPON_KINDS.map((kind) => <option key={kind} value={kind}>{t.types[kind]}</option>)}</select></label>
          <label>{t.discount}<input type="number" name="discount" min={1} max={10_000_000} className={field} required /></label>
          <label>{t.total}<input type="number" name="total" min={1} max={1_000_000} className={field} required /></label>
          <label>{t.perPerson}<input type="number" name="perPerson" min={1} defaultValue={1} className={field} required /></label>
          <label>{t.start}<input type="datetime-local" name="start" className={field} required /></label>
          <label>{t.expiry}<input type="datetime-local" name="expiry" className={field} required /></label>
        </div>
        {[["stackable", t.stack], ["declare", t.declare], ["public", t.publish]].map(([name, label]) =>
          <label key={name} className="block"><input name={name} type="checkbox" /> {label}</label>)}
        {COUPON_EXCLUSIONS.map((rule) => <label key={rule} className="block"><input name="exclusions" value={rule} type="checkbox" /> {t.exclusions[rule]}</label>)}
      </CouponForm>
      {campaigns.some((c) => c.expires_at > new Date()) && (
        <CouponForm action={issueCampaign} submit={t.issue}>
          <label>{t.title}<select name="campaign" className={field} required>
            {campaigns.filter((c) => c.expires_at > new Date()).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select></label>
          <fieldset className="space-y-2">
            <legend>{t.recipient}</legend>
            <label className="block">{locale === "ja" ? "会員の電話番号" : "会员电话"}<input name="phone" inputMode="tel" className={field} /></label>
            <label className="block">{locale === "ja" ? "予約番号（数字）" : "预约编号（数字）"}<input name="booking" inputMode="numeric" className={field} /></label>
          </fieldset>
        </CouponForm>
      )}
    </div>
    <ul className="space-y-2">
      {campaigns.map((c) => <li key={c.id} className="rounded border p-3">
        <strong>{c.title}</strong> · {t.types[c.kind]} · {formatTokyo(c.expires_at)}
        <p>{locale === "ja" ? "発行" : "发放"} {c.issued}/{c.total_limit} · {locale === "ja" ? "利用中・利用済み" : "占用及已核销"} {c.redeemed}</p>
      </li>)}
    </ul>
  </AdminShell>;
}
