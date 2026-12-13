import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { AdminShell, Flash, Loading, StatusBadge } from "@/components/admin/AdminShell";
import { CastProfileFields } from "@/components/admin/CastProfileFields";
import { Hidden, Section, btnCls, subBtnCls } from "@/components/admin/MasterForm";
import { listShopCasts } from "@/server/admin/master-casts";
import { createCastAction } from "@/app/admin/master-actions";
import { getLocale } from "@/i18n/server";
import { masterFlashText, masterMessages } from "@/i18n/messages/master";
import { readFlash } from "../flash";

export async function generateMetadata(): Promise<Metadata> {
  return { title: masterMessages[await getLocale()].titles.casts };
}

export default function CastsPage(props: PageProps<"/admin/shops/[shopId]/casts">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

/** 所属女孩一览与新登记（所属店店长・本部）。 */
async function Content({ params, searchParams }: PageProps<"/admin/shops/[shopId]/casts">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId, ["manager", "hq"]);
  const locale = await getLocale();
  const t = masterMessages[locale];
  const c = t.casts;
  const rows = await listShopCasts(user, shop.id);
  if (!rows) notFound();
  const { ok, err } = await readFlash(searchParams);
  const flash = masterFlashText(t, ok, err);

  return (
    <AdminShell user={user} shop={shop} active="casts" locale={locale}>
      <h1 className="text-xl font-bold">{t.titles.casts}</h1>
      <Flash ok={flash.ok} err={flash.err} />
      <Section title={c.list} help={c.listHelp}>
        {rows.length === 0 ? (
          <p className="text-sm text-gray-600">{c.empty}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-gray-600">
              <tr>
                <th className="p-1">{c.stageName}</th>
                <th className="p-1">{c.age}</th>
                <th className="p-1">{c.status}</th>
                <th className="p-1">{c.profilePublic}</th>
                <th className="p-1">{c.contract}</th>
                <th className="p-1">{c.login}</th>
                <th className="p-1" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t">
                  <td className="p-1 font-bold">{r.stage_name}</td>
                  <td className="p-1">{r.age}</td>
                  <td className="p-1">
                    <StatusBadge label={c[r.status]} tone={r.status === "active" ? "green" : "gray"} />
                  </td>
                  <td className="p-1">{r.profile_public ? t.yes : t.no}</td>
                  <td className="p-1">
                    {r.contract_version ? `v${r.contract_version}` : <span className="text-red-700">{c.noContract}</span>}
                  </td>
                  <td className="p-1 font-mono text-xs">
                    {r.login_id ? (r.login_active ? r.login_id : `${r.login_id}（${t.users.inactive}）`) : c.noLogin}
                  </td>
                  <td className="p-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/shops/${shop.id}/casts/${r.id}`} className="text-accent underline">
                        {c.edit}
                      </Link>
                      <Link href={`/admin/shops/${shop.id}/casts/${r.id}#pricing-options`} className={subBtnCls}>
                        {c.pricingOptions}
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <Section id="new" title={c.add} help={t.zhHelp}>
        <form action={createCastAction} className="space-y-3">
          <Hidden values={{ back: `/admin/shops/${shop.id}/casts`, anchor: "new", shopId: shop.id }} />
          <CastProfileFields t={t} />
          <button className={btnCls}>{t.create}</button>
        </form>
      </Section>
    </AdminShell>
  );
}
