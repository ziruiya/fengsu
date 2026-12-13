import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminShell, Loading } from "@/components/admin/AdminShell";
import { customerMessages } from "@/i18n/messages/customers";
import { getLocale } from "@/i18n/server";
import { requireShopAccess } from "@/lib/auth/session";
import { CUSTOMER_ROLES } from "@/server/authz";
import { CustomerManager } from "./CustomerManager";

export async function generateMetadata(): Promise<Metadata> {
  return { title: customerMessages[await getLocale()].title };
}

export default function CustomersPage({ params }: PageProps<"/admin/shops/[shopId]/customers">) {
  return <Suspense fallback={<Loading />}><CustomersContent params={params} /></Suspense>;
}

async function CustomersContent({ params }: Pick<PageProps<"/admin/shops/[shopId]/customers">, "params">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId, CUSTOMER_ROLES);
  const locale = await getLocale();
  return (
    <AdminShell user={user} shop={shop} active="customers" locale={locale}>
      <h1 className="text-xl font-bold">{customerMessages[locale].title}</h1>
      <CustomerManager shopId={shop.id} locale={locale} />
    </AdminShell>
  );
}
