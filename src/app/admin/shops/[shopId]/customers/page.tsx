import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminShell, Loading } from "@/components/admin/AdminShell";
import { customerMessages } from "@/i18n/messages/customers";
import { getLocale } from "@/i18n/server";
import { requireShopAccess } from "@/lib/auth/session";
import { formatTokyo } from "@/lib/time/tokyo";
import { getCustomerProfile, listCustomers } from "@/server/admin/customers";
import { shopScope } from "@/server/admin/ledger";
import { CUSTOMER_ROLES } from "@/server/authz";
import { CustomerManager } from "./CustomerManager";

type Props = PageProps<"/admin/shops/[shopId]/customers">;

export async function generateMetadata(): Promise<Metadata> {
  return { title: customerMessages[await getLocale()].title };
}

export default function CustomersPage({ params, searchParams }: Props) {
  return <Suspense fallback={<Loading />}><CustomersContent params={params} searchParams={searchParams} /></Suspense>;
}

async function CustomersContent({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ shopId }, filters] = await Promise.all([params, searchParams]);
  const { user, shop } = await requireShopAccess(shopId, CUSTOMER_ROLES);
  const locale = await getLocale();
  const t = customerMessages[locale];
  const scope = shopScope(shop);
  const phone = typeof filters.phone === "string" ? filters.phone : "";
  const blacklistOnly = filters.blacklist === "1";
  const sort = filters.sort === "count" ? "count" : "last";
  const path = `/admin/shops/${shop.id}/customers`;
  const listQuery = { blacklist: blacklistOnly ? "1" : "0", sort };
  const profile = phone ? await getCustomerProfile(user, scope, phone) : null;
  const customers = profile ? [] : await listCustomers(user, scope, { blacklistOnly, sort });

  return (
    <AdminShell user={user} shop={shop} active="customers" locale={locale}>
      <h1 className="text-xl font-bold">{profile ? t.title : t.list}</h1>
      <form action={path} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="blacklist" value={listQuery.blacklist} />
        <input type="hidden" name="sort" value={sort} />
        <label className="text-sm">
          {t.phone}
          <input name="phone" type="tel" autoComplete="off" required className="mt-1 block rounded border p-1" />
        </label>
        <button className="rounded border px-3 py-1 text-sm">{t.search}</button>
      </form>
      {phone && !profile && <p role="alert" className="text-sm text-red-700">{t.invalidPhone}</p>}
      {profile ? (
        <>
          <Link href={{ pathname: path, query: listQuery }} className="text-sm underline">{t.back}</Link>
          <CustomerManager key={profile.phone} shopId={shop.id} locale={locale} initialProfile={profile} />
        </>
      ) : (
        <section className="space-y-3">
          <form action={path} className="flex flex-wrap items-end gap-2">
            <label className="text-sm">
              {t.filter}
              <select name="blacklist" defaultValue={listQuery.blacklist} className="mt-1 block rounded border p-1">
                <option value="0">{t.all}</option>
                <option value="1">{t.blacklistOnly}</option>
              </select>
            </label>
            <label className="text-sm">
              {t.sort}
              <select name="sort" defaultValue={sort} className="mt-1 block rounded border p-1">
                <option value="count">{t.sortCount}</option>
                <option value="last">{t.sortLast}</option>
              </select>
            </label>
            <button className="rounded border px-3 py-1 text-sm">{t.apply}</button>
          </form>
          {customers.length === 0 ? <p className="text-sm">{t.emptyList}</p> : (
            <div className="overflow-x-auto rounded border">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    {[t.phone, t.name, t.total, t.completed, t.cancelled, t.noShow, t.blacklist, t.lastBooking].map((label) => (
                      <th key={label} scope="col" className="p-2 whitespace-nowrap">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {customers.map((customer) => (
                    <tr key={customer.phone} className="relative border-t hover:bg-black/5 focus-within:bg-black/5">
                      <td className="p-2 whitespace-nowrap">
                        <Link href={{ pathname: path, query: { ...listQuery, phone: customer.phone } }}
                          prefetch={false} className="underline after:absolute after:inset-0 after:content-['']">
                          {customer.phone}
                        </Link>
                      </td>
                      <td className="p-2">{customer.name ?? "—"}</td>
                      <td className="p-2">{customer.total}</td>
                      <td className="p-2">{customer.completed}</td>
                      <td className="p-2">{customer.cancelled}</td>
                      <td className="p-2">{customer.no_show}</td>
                      <td className="p-2">
                        {customer.is_blacklisted && (
                          <span className="inline-block rounded bg-red-100 px-2 py-1 text-red-900">{t.blacklist}</span>
                        )}
                      </td>
                      <td className="p-2 whitespace-nowrap">{customer.last_booking_at ? formatTokyo(customer.last_booking_at) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </AdminShell>
  );
}
