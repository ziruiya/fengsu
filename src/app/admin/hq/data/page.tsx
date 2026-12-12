import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { Loading } from "@/components/admin/AdminShell";
import { HqShell } from "@/components/admin/HqShell";
import { formatTokyo } from "@/lib/time/tokyo";
import { getLocale } from "@/i18n/server";
import { hqMessages } from "@/i18n/messages/hq";
import {
  canManageRetention,
  canViewRetention,
  getLastRetentionRun,
  getRetentionPolicy,
  RETENTION_LIMITS,
} from "@/server/ops/retention";
import { saveRetentionPolicy } from "./actions";

export async function generateMetadata() {
  return { title: hqMessages[await getLocale()].data.title };
}

export default function RetentionPage(props: PageProps<"/admin/hq/data">) {
  return (
    <Suspense fallback={<Loading />}>
      <Content {...props} />
    </Suspense>
  );
}

async function Content({ searchParams }: PageProps<"/admin/hq/data">) {
  const user = await requireAdmin("/admin/hq/data");
  if (!canViewRetention(user)) notFound();
  const locale = await getLocale();
  const t = hqMessages[locale];
  const td = t.data;
  const sp = await searchParams;
  const [policy, lastRun] = await Promise.all([getRetentionPolicy(user), getLastRetentionRun(user)]);
  const p = policy!;
  const editable = canManageRetention(user);
  const err = typeof sp.err === "string" ? td.err[sp.err] : undefined;
  const fields = [
    { name: "guestPiiDays", label: td.guestPii, value: p.guestPiiDays, limits: RETENTION_LIMITS.guestPiiDays },
    { name: "auditLogDays", label: td.auditLog, value: p.auditLogDays, limits: RETENTION_LIMITS.auditLogDays },
    { name: "lookupFailureDays", label: td.lookupFailure, value: p.lookupFailureDays, limits: RETENTION_LIMITS.lookupFailureDays },
  ] as const;

  return (
    <HqShell user={user} locale={locale} active="data">
      <h1 className="text-xl font-bold">{td.title}</h1>
      <p className="text-sm text-gray-600">{td.intro}</p>
      {sp.ok === "saved" && (
        <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">
          {td.ok}
        </p>
      )}
      {err && (
        <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          {err}
        </p>
      )}
      <form action={saveRetentionPolicy} className="max-w-xl space-y-3 rounded border p-4 text-sm">
        {fields.map((f) => (
          <label key={f.name} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {f.label}
              <span className="ml-2 text-xs text-gray-500">{td.range(f.limits[0], f.limits[1])}</span>
            </span>
            <input
              type="number"
              name={f.name}
              defaultValue={f.value}
              min={f.limits[0]}
              max={f.limits[1]}
              required
              disabled={!editable}
              className="w-28 rounded border p-1 text-right"
            />
          </label>
        ))}
        <p className="text-xs text-gray-500">
          {td.updatedAt}：{p.updatedAt ? formatTokyo(p.updatedAt) : td.default}
        </p>
        {editable ? <button className="rounded border px-3 py-1">{td.save}</button> : <p className="text-xs text-gray-500">{td.readonly}</p>}
      </form>
      <section className="text-sm">
        <h2 className="mb-1 font-bold">{td.lastRun}</h2>
        {lastRun ? (
          <p>
            {formatTokyo(lastRun.at)}　{td.lastRunSummary(lastRun.result.bookings_anonymized)}
          </p>
        ) : (
          <p className="text-gray-500">{td.notRun}</p>
        )}
      </section>
    </HqShell>
  );
}
