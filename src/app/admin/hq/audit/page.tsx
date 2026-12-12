import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { Loading } from "@/components/admin/AdminShell";
import { HqShell } from "@/components/admin/HqShell";
import { addDays, formatTokyo, tokyoCalendarDate } from "@/lib/time/tokyo";
import { getLocale } from "@/i18n/server";
import { hqMessages } from "@/i18n/messages/hq";
import { l10n } from "@/i18n/content";
import { canViewAuditLog, getAuditFilterOptions, searchAuditLogs } from "@/server/ops/audit";

export async function generateMetadata() {
  return { title: hqMessages[await getLocale()].audit.title };
}

export default function AuditLogPage(props: PageProps<"/admin/hq/audit">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Content({ searchParams }: PageProps<"/admin/hq/audit">) {
  const user = await requireAdmin("/admin/hq/audit");
  if (!canViewAuditLog(user)) notFound();
  const locale = await getLocale();
  const t = hqMessages[locale];
  const ta = t.audit;
  const sp = await searchParams;
  // 审计按日历日（东京）筛选，不用营业日：凌晨的记录也要落在「今天」
  const today = tokyoCalendarDate(new Date());
  const filter = {
    from: str(sp.from) ?? addDays(today, -6),
    to: str(sp.to) ?? today,
    action: str(sp.action) || undefined,
    shopId: str(sp.shop) || undefined,
    actorUserId: str(sp.actor) || undefined,
    targetId: str(sp.target) || undefined,
    beforeId: str(sp.before) && /^\d{1,15}$/.test(str(sp.before)!) ? Number(sp.before) : undefined,
  };
  const [result, options] = await Promise.all([searchAuditLogs(user, filter), getAuditFilterOptions(user)]);
  const opts = options!;
  const keep = new URLSearchParams(
    Object.entries({ from: filter.from, to: filter.to, action: filter.action, shop: filter.shopId, actor: filter.actorUserId, target: filter.targetId })
      .filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""),
  );
  const pageUrl = (before?: number) => {
    const q = new URLSearchParams(keep);
    if (before) q.set("before", String(before));
    return `/admin/hq/audit?${q.toString()}`;
  };
  const actionLabel = (a: string) => ta.actions[a] ?? a;

  return (
    <HqShell user={user} locale={locale} active="audit">
      <h1 className="text-xl font-bold">{ta.title}</h1>
      <p className="text-sm text-gray-600">{ta.intro}</p>
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <label>
          {t.from}
          <input type="date" name="from" defaultValue={filter.from} className="ml-1 rounded border p-1" />
        </label>
        <label>
          {t.to}
          <input type="date" name="to" defaultValue={filter.to} className="ml-1 rounded border p-1" />
        </label>
        <label>
          {ta.action}
          <select name="action" defaultValue={filter.action ?? ""} className="ml-1 rounded border p-1">
            <option value="">{ta.allActions}</option>
            {opts.actions.map((a) => (
              <option key={a} value={a}>
                {actionLabel(a)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ta.shop}
          <select name="shop" defaultValue={filter.shopId ?? ""} className="ml-1 rounded border p-1">
            <option value="">{ta.allShops}</option>
            {opts.shops.map((s) => (
              <option key={s.id} value={s.id}>
                {l10n(s.name, s.name_zh, locale)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ta.actor}
          <select name="actor" defaultValue={filter.actorUserId ?? ""} className="ml-1 rounded border p-1">
            <option value="">{ta.allActors}</option>
            {opts.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ta.target}
          <input name="target" defaultValue={filter.targetId ?? ""} className="ml-1 w-48 rounded border p-1" />
        </label>
        <button className="rounded border px-3 py-1">{t.show}</button>
      </form>

      {!result ? (
        <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm">
          {ta.invalid}
        </p>
      ) : result.rows.length === 0 ? (
        <p className="text-sm text-gray-500">{ta.empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full border text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="border p-2 text-left">{ta.col.at}</th>
                <th className="border p-2 text-left">{ta.col.action}</th>
                <th className="border p-2 text-left">{ta.col.actor}</th>
                <th className="border p-2 text-left">{ta.col.shop}</th>
                <th className="border p-2 text-left">{ta.col.target}</th>
                <th className="border p-2 text-left">{ta.col.detail}</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r) => (
                <tr key={r.id} data-action={r.action}>
                  <td className="border p-2 whitespace-nowrap">{formatTokyo(r.at)}</td>
                  <td className="border p-2">{actionLabel(r.action)}</td>
                  <td className="border p-2">{r.actorName ?? ta.system}</td>
                  <td className="border p-2">{r.shopName ? l10n(r.shopName, r.shopNameZh, locale) : "-"}</td>
                  <td className="border p-2 font-mono text-xs break-all">
                    {r.targetType ? `${r.targetType}:` : ""}
                    {r.targetId ?? ""}
                  </td>
                  <td className="border p-2 font-mono text-xs break-all">
                    {Object.keys(r.detail).length ? JSON.stringify(r.detail) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav className="flex gap-4 text-sm">
        {filter.beforeId && (
          <Link href={pageUrl()} className="underline">
            {ta.newest}
          </Link>
        )}
        {result?.nextBeforeId && (
          <Link href={pageUrl(result.nextBeforeId)} className="underline">
            {ta.older}
          </Link>
        )}
      </nav>
    </HqShell>
  );
}
