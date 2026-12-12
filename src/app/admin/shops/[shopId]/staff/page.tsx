import type { Metadata } from "next";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { AdminShell, Flash, Loading } from "@/components/admin/AdminShell";
import { NewUserForm, Section, UserTable, type ShopOption } from "@/components/admin/MasterForm";
import { isHq } from "@/server/admin/master-common";
import { listShopUsers } from "@/server/admin/master-staff";
import { listAccessibleShops } from "@/server/users";
import { l10n } from "@/i18n/content";
import { getLocale } from "@/i18n/server";
import { masterFlashText, masterMessages } from "@/i18n/messages/master";
import { readFlash } from "../flash";

export async function generateMetadata(): Promise<Metadata> {
  return { title: masterMessages[await getLocale()].titles.staff };
}

export default function StaffPage(props: PageProps<"/admin/shops/[shopId]/staff">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

/** 本店的员工账号。店长只能管只在本店（或自己管的店）当店员的账号；本部能授予所有角色。 */
async function Content({ params, searchParams }: PageProps<"/admin/shops/[shopId]/staff">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId, ["manager", "hq"]);
  const locale = await getLocale();
  const t = masterMessages[locale];
  const users = await listShopUsers(user, shop.id);
  const { ok, err } = await readFlash(searchParams);
  const flash = masterFlashText(t, ok, err);
  const hq = isHq(user);
  const all = await listAccessibleShops(user);
  // 显示角色时用到所有可见店名；授权时店长只能选自己管的店
  const label = (s: (typeof all)[number]) => l10n(s.name, s.name_zh, locale);
  const shopsForGrant: ShopOption[] = all
    .filter((s) => hq || user.roles.some((g) => g.role === "manager" && g.shopId === s.id))
    .map((s) => ({ id: s.id, label: label(s) }));
  // 本店排第一，新建表单默认选本店
  shopsForGrant.sort((a, b) => (a.id === shop.id ? -1 : b.id === shop.id ? 1 : 0));
  const roles = hq ? ["staff", "manager", "hq", "finance"] : ["staff"];
  const back = `/admin/shops/${shop.id}/staff`;

  return (
    <AdminShell user={user} shop={shop} active="staff" locale={locale}>
      <h1 className="text-xl font-bold">{t.titles.staff}</h1>
      <Flash ok={flash.ok} err={flash.err} />
      <Section title={t.users.title} help={t.users.help}>
        <UserTable t={t} users={users} back={back} shops={shopsForGrant} grantRoles={roles} selfId={user.id} />
        <NewUserForm t={t} back={back} roles={hq ? ["staff", "manager"] : ["staff"]} shops={shopsForGrant} />
      </Section>
    </AdminShell>
  );
}
