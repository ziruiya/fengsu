import type { Metadata } from "next";
import { Suspense } from "react";
import { requireSiteShop } from "@/lib/auth/session";
import { AdminShell, Flash, Loading } from "@/components/admin/AdminShell";
import { NewUserForm, Section, UserTable } from "@/components/admin/MasterForm";
import { isHq } from "@/server/admin/master-common";
import { listAdminUsers } from "@/server/admin/master-staff";
import { getLocale } from "@/i18n/server";
import { masterFlashText, masterMessages } from "@/i18n/messages/master";
import { readFlash } from "../flash";

export async function generateMetadata(): Promise<Metadata> {
  return { title: masterMessages[await getLocale()].titles.staff };
}

export default function StaffPage(props: PageProps<"/admin/staff">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

/**
 * 员工账号（单店化 B-2：原 HQ 本部/经理账号管理并入此处）。
 * 店长只能管角色全部为 staff 的账号、只能授予 staff；本部能管全部账号、授予所有角色。
 */
async function Content({ searchParams }: PageProps<"/admin/staff">) {
  const { user, shop } = await requireSiteShop(["manager", "hq"]);
  const locale = await getLocale();
  const t = masterMessages[locale];
  const users = await listAdminUsers(user);
  const { ok, err } = await readFlash(searchParams);
  const flash = masterFlashText(t, ok, err);
  const roles = isHq(user) ? ["staff", "manager", "hq", "finance"] : ["staff"];
  const back = "/admin/staff";

  return (
    <AdminShell user={user} shop={shop} active="staff" locale={locale}>
      <h1 className="text-xl font-bold">{t.titles.staff}</h1>
      <Flash ok={flash.ok} err={flash.err} />
      <Section title={t.users.title} help={t.users.help}>
        <UserTable t={t} users={users} back={back} grantRoles={roles} selfId={user.id} />
        <NewUserForm t={t} back={back} roles={roles} />
      </Section>
    </AdminShell>
  );
}
