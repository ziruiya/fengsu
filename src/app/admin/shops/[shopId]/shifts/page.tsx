import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import {
  addDays,
  businessDateOf,
  displayHourLabel,
  formatBusinessDateShort,
  formatTokyo,
  fromBusinessMinutes,
} from "@/lib/time/tokyo";
import { AdminShell, Flash, Loading, StatusBadge } from "@/components/admin/AdminShell";
import { shopScope } from "@/server/admin/ledger";
import {
  listAbsences,
  listCastsForShiftEntry,
  listCorporationShops,
  listFollowups,
  listShopShifts,
  type AdminShiftRow,
  type ShiftStatus,
} from "@/server/admin/shifts";
import { listPendingApprovals, type PendingApproval } from "@/server/dispatch/shifts";
import { canAccessShop } from "@/server/authz";
import { getPool } from "@/server/db";
import { readFlash } from "../flash";
import {
  approveShiftAction,
  closeFollowupAction,
  createShiftAction,
  deleteShiftAction,
  decideCancelAction,
  liftAbsenceAction,
  proxyShiftAction,
  registerAbsenceAction,
  rejectShiftAction,
  requestCancelAction,
  resubmitFrozenAction,
  withdrawShiftAction,
  updateShiftAction,
} from "./actions";
import type { Locale } from "@/i18n/config";
import { getLocale } from "@/i18n/server";
import { adminMessages, type AdminMessages } from "@/i18n/messages/admin";

export async function generateMetadata(): Promise<Metadata> {
  return { title: adminMessages[await getLocale()].titles.shifts };
}

const SHIFT_TONE: Record<ShiftStatus, "gray" | "amber" | "green" | "red" | "purple"> = {
  requested: "amber",
  confirmed: "green",
  rejected: "gray",
  cancelled: "gray",
  frozen: "purple",
};

const validDate = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export default function ShiftsPage(props: PageProps<"/admin/shops/[shopId]/shifts">) {
  return (
    <Suspense fallback={<Loading />}>
      <ShiftsContent {...props} />
    </Suspense>
  );
}

/**
 * 出勤管理（计划书 §5.2 双控、§15 応援）。
 * 所有规则（重叠、移动缓冲、请假冻结、双店长确认、取消的审批链、受影响订单待办）都在数据库；
 * 这里只呈现与发起。他店的预约与金额不出现，只显示本店所属女孩去了哪家店、几点到几点。
 */
async function ShiftsContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/shifts">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId);
  const locale = await getLocale();
  const t = adminMessages[locale];
  const T = t.shifts;
  const { ok, err, sp } = await readFlash(searchParams);
  const scope = shopScope(shop);
  const cutoff = shop.day_cutoff_hour;
  const today = businessDateOf(new Date(), cutoff);
  const week = validDate(sp.week) ?? today;
  const weekEnd = addDays(week, 7);
  let editDate = validDate(sp.editDate) ?? week;
  try {
    addDays(editDate, 1);
  } catch {
    editDate = week;
  }
  const dayStart = (d: string) => fromBusinessMinutes(d, cutoff * 60);
  const canOperate = canAccessShop(user, scope, ["staff", "manager"]);
  const isManager = canAccessShop(user, scope, ["manager"]);
  const base = `/admin/shops/${shop.id}`;

  const [shifts, approvals, followups, absences, casts, shops, editShifts] = await Promise.all([
    listShopShifts(user, scope, dayStart(week), dayStart(weekEnd), locale),
    listPendingApprovals(getPool(), shop.id),
    listFollowups(user, scope),
    listAbsences(user, scope, dayStart(week), dayStart(weekEnd)),
    canOperate ? listCastsForShiftEntry(user, scope, locale) : Promise.resolve(null),
    isManager ? listCorporationShops(user, locale) : Promise.resolve([]),
    canOperate ? listShopShifts(user, scope, dayStart(editDate), dayStart(addDays(editDate, 1)), locale) : null,
  ]);
  const rows = shifts ?? [];
  const objections = rows.filter((r) => r.castResponse === "objected" && (r.status === "confirmed" || r.status === "requested"));
  const homeCasts = (casts ?? []).filter((c) => c.home_shop_id === shop.id);

  const hidden = (extra?: Record<string, string>) => (
    <>
      <input type="hidden" name="shopId" value={shop.id} />
      <input type="hidden" name="week" value={week} />
      {extra && Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    </>
  );
  const editHidden = (extra?: Record<string, string>) => hidden({ editDate, anchor: "shift-edit", ...extra });
  const editRows = (editShifts ?? []).filter(
    (r) => r.direction === "here" && r.status !== "cancelled",
  );
  const range = (from: Date, to: Date) => {
    const d = businessDateOf(from, cutoff);
    return `${formatBusinessDateShort(d, locale)} ${displayHourLabel(from, d)}〜${displayHourLabel(to, d)}`;
  };

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const byDay = new Map(days.map((d) => [d, [] as AdminShiftRow[]]));
  for (const r of rows) byDay.get(businessDateOf(r.from, cutoff))?.push(r);

  return (
    <AdminShell user={user} shop={shop} active="shifts" locale={locale}>
      <Flash ok={ok} err={err} locale={locale} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">{t.titles.shifts}</h1>
        <nav className="flex gap-2 text-sm">
          <Link className="underline" href={`${base}/shifts?week=${addDays(week, -7)}`}>
            {T.prevWeek}
          </Link>
          <Link className="underline" href={`${base}/shifts`}>
            {T.thisWeek}
          </Link>
          <Link className="underline" href={`${base}/shifts?week=${weekEnd}`}>
            {T.nextWeek}
          </Link>
        </nav>
        <span className="text-sm text-gray-600">
          {formatBusinessDateShort(week, locale)}〜{formatBusinessDateShort(addDays(week, 6), locale)}
        </span>
      </div>

      {canOperate && casts && (
        <section id="shift-edit" className="space-y-2">
          <h2 className="font-bold">{T.edit.title}</h2>
          <form action={`${base}/shifts#shift-edit`} className="flex flex-wrap items-end gap-2 text-sm">
            <input type="hidden" name="week" value={week} />
            <Field label={T.fDate}>
              <input type="date" name="editDate" key={editDate} defaultValue={editDate} required className="rounded border px-2 py-1" />
            </Field>
            <button className="rounded border px-2 py-1">{T.edit.show}</button>
          </form>
          <p className="text-xs text-gray-600">{T.edit.help}</p>
          {editRows.length === 0 ? (
            <p className="text-sm text-gray-600">{T.edit.empty}</p>
          ) : (
            <div className="overflow-x-auto rounded border bg-white">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-600">
                  <tr>
                    <th scope="col" className="p-2">{T.fCast}</th>
                    <th scope="col" className="p-2">{T.col.status}</th>
                    <th scope="col" className="p-2">{T.fFrom}</th>
                    <th scope="col" className="p-2">{T.fTo}</th>
                    <th scope="col" className="p-2">{T.col.ops}</th>
                  </tr>
                </thead>
                <tbody>
                  {editRows.map((r) => {
                    const formId = `edit-shift-${r.id}`;
                    const editable = r.status === "confirmed";
                    const [startDate, startTime] = formatTokyo(r.from).split(" ");
                    const [endDate, endTime] = formatTokyo(r.to).split(" ");
                    return (
                      <tr key={`${r.id}-${r.from.toISOString()}-${r.to.toISOString()}`} className="border-t">
                        <th scope="row" className="p-2 text-left font-medium">
                          {r.stageName} {r.isOuen && <StatusBadge label={T.incoming} tone="purple" />}
                        </th>
                        <td className="p-2">{T.status[r.status]}</td>
                        <td className="p-2">
                          {editable ? (
                            <div className="flex flex-wrap items-center gap-1">
                              {businessDateOf(r.from, cutoff) !== editDate && <span>{startDate}</span>}
                              <input type="time" form={formId} name="from" aria-label={`${r.stageName} ${T.fFrom}`}
                                defaultValue={startTime} required className="rounded border px-2 py-1" />
                            </div>
                          ) : displayHourLabel(r.from, businessDateOf(r.from, cutoff))}
                        </td>
                        <td className="p-2">
                          {editable ? (
                            <div className="flex flex-wrap gap-1">
                              <input type="date" form={formId} name="endDate" aria-label={`${r.stageName} ${T.fToDate}`}
                                defaultValue={endDate} required className="rounded border px-2 py-1" />
                              <input type="time" form={formId} name="to" aria-label={`${r.stageName} ${T.fTo}`}
                                defaultValue={endTime} required className="rounded border px-2 py-1" />
                            </div>
                          ) : displayHourLabel(r.to, businessDateOf(r.from, cutoff))}
                        </td>
                        <td className="p-2">
                          {editable && (
                            <div className="flex gap-1">
                              <form id={formId} action={updateShiftAction}>
                                {editHidden({ shiftId: r.id, startBusinessDate: businessDateOf(r.from, cutoff) })}
                                <button className="rounded border px-2 py-1">{T.edit.save}</button>
                              </form>
                              <form action={deleteShiftAction}>
                                {editHidden({ shiftId: r.id })}
                                <button className="rounded border px-2 py-1 text-red-700">{T.edit.delete}</button>
                              </form>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <form action={createShiftAction} className="flex flex-wrap items-end gap-2 rounded border bg-white p-2 text-sm">
            {editHidden()}
            <Field label={T.fCast}>
              <select name="castId" required defaultValue="" className="rounded border px-2 py-1">
                <option value="" disabled>{t.dash}</option>
                {casts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.stage_name}{c.home_shop_id !== shop.id ? `（${c.home_shop_name}）` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={T.fFrom}>
              <input type="time" name="from" required className="rounded border px-2 py-1" />
            </Field>
            <Field label={T.fTo}>
              <input type="time" name="to" required className="rounded border px-2 py-1" />
            </Field>
            <button className="rounded bg-accent px-3 py-1 text-white">{T.edit.add}</button>
          </form>
        </section>
      )}

      <Section title={T.approvals(approvals.length)}>
        {approvals.length === 0 ? (
          <p className="text-sm text-gray-600">{T.approvalsNone}</p>
        ) : (
          <>
            {!isManager && <p className="text-xs text-gray-600">{T.approvalsManagerOnly}</p>}
            <ul className="divide-y rounded border bg-white">
              {approvals.map((a) => (
                <ApprovalItem
                  key={`${a.action}-${a.shiftId}-${a.side}`}
                  a={a}
                  isManager={isManager}
                  hidden={hidden}
                  range={range}
                  T={T}
                />
              ))}
            </ul>
          </>
        )}
      </Section>

      {objections.length > 0 && (
        <section role="alert" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <b>{T.objections}</b>
          <p className="text-xs text-gray-700">{T.objectionHelp}</p>
          <ul className="mt-1 list-disc pl-5">
            {objections.map((r) => (
              <li key={r.id}>
                {r.stageName} {range(r.from, r.to)} {r.homeShopName}→{r.shopName}
                {r.castResponseNote && <>：「{r.castResponseNote}」</>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section id="followups" className="space-y-2">
        <h2 className="font-bold">{T.followups(followups?.length ?? 0)}</h2>
        <p className="text-xs text-gray-600">{T.followupsHelp}</p>
        {!followups || followups.length === 0 ? (
          <p className="text-sm text-gray-600">{T.followupsNone}</p>
        ) : (
          <ul className="divide-y rounded border bg-white">
            {followups.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <StatusBadge label={T.followupReason[task.reason]} tone="red" />
                <Link className="underline" href={`${base}/bookings/${task.bookingId}`}>
                  No.{task.bookingNo}
                </Link>
                <span>{task.stageName}</span>
                <span>{formatTokyo(task.startsAt)}</span>
                {canOperate && (
                  <form action={closeFollowupAction} className="ml-auto flex gap-2">
                    {hidden({ taskId: String(task.id), anchor: "followups" })}
                    <input name="note" required placeholder={T.followupNote} className="w-56 rounded border px-2 py-1" />
                    <button className="rounded border px-2 py-1">{T.done}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Section title={T.list}>
        {rows.length === 0 ? (
          <p className="text-sm text-gray-600">{T.listNone}</p>
        ) : (
          <div className="overflow-x-auto rounded border bg-white">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-600">
                <tr>
                  <th className="p-2">{T.col.time}</th>
                  <th className="p-2">{T.col.cast}</th>
                  <th className="p-2">{T.col.shop}</th>
                  <th className="p-2">{T.col.status}</th>
                  <th className="p-2">{T.col.approval}</th>
                  <th className="p-2">{T.col.entry}</th>
                  <th className="p-2">{T.col.ops}</th>
                </tr>
              </thead>
              <tbody>
                {days.map((d) =>
                  (byDay.get(d) ?? []).map((r, i) => (
                    <ShiftRow
                      key={r.id}
                      r={r}
                      day={d}
                      first={i === 0}
                      canOperate={canOperate}
                      hidden={hidden}
                      t={t}
                      locale={locale}
                    />
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {canOperate && casts && (
        <Section title={T.proxy}>
          <p className="text-xs text-gray-600">{T.proxyHelp}</p>
          <form action={proxyShiftAction} className="flex flex-wrap items-end gap-3 rounded border bg-white p-3 text-sm">
            {hidden()}
            <Field label={T.fCast}>
              <select name="castId" required className="rounded border px-2 py-1">
                {casts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.stage_name}
                    {c.home_shop_id !== shop.id ? `（${c.home_shop_name}）` : ""}
                  </option>
                ))}
              </select>
            </Field>
            {isManager && (
              <Field label={T.fWorkingShop}>
                <select name="workingShopId" defaultValue={shop.id} className="rounded border px-2 py-1">
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label={T.fDate}>
              <input type="date" name="date" required defaultValue={today} className="rounded border px-2 py-1" />
            </Field>
            <Field label={T.fFrom}>
              <input name="from" required placeholder="18:00" pattern="\d{1,2}:\d{2}" className="w-20 rounded border px-2 py-1" />
            </Field>
            <Field label={T.fTo}>
              <input name="to" required placeholder="26:00" pattern="\d{1,2}:\d{2}" className="w-20 rounded border px-2 py-1" />
            </Field>
            <Field label={T.fReason}>
              <input name="reason" required className="w-56 rounded border px-2 py-1" />
            </Field>
            {isManager && (
              <label className="flex items-center gap-1">
                <input type="checkbox" name="approveNow" value="1" defaultChecked /> {T.fApproveNow}
              </label>
            )}
            <button className="rounded bg-accent px-3 py-1 text-white">{T.submit}</button>
          </form>
        </Section>
      )}

      <Section title={T.absences}>
        <p className="text-xs text-gray-600">{T.absencesHelp}</p>
        {!absences || absences.length === 0 ? (
          <p className="text-sm text-gray-600">{T.absencesNone}</p>
        ) : (
          <ul className="divide-y rounded border bg-white">
            {absences.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <StatusBadge label={a.kind === "leave" ? T.leave : T.suspension} tone={a.kind === "leave" ? "amber" : "red"} />
                <span>{a.stageName}</span>
                <span>
                  {formatTokyo(a.from)}〜{formatTokyo(a.to)}
                </span>
                {a.reason && <span className="text-gray-600">{a.reason}</span>}
                {canOperate && homeCasts.some((c) => c.id === a.castId) && (
                  <form action={liftAbsenceAction} className="ml-auto">
                    {hidden({ absenceId: a.id })}
                    <button className="rounded border px-2 py-1">{T.lift}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {canOperate && homeCasts.length > 0 && (
          <form action={registerAbsenceAction} className="flex flex-wrap items-end gap-3 rounded border bg-white p-3 text-sm">
            {hidden()}
            <Field label={T.fCast}>
              <select name="castId" required className="rounded border px-2 py-1">
                {homeCasts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.stage_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={T.fKind}>
              <select name="kind" className="rounded border px-2 py-1">
                <option value="leave">{T.leave}</option>
                <option value="suspension">{T.suspension}</option>
              </select>
            </Field>
            <Field label={T.fFromDate}>
              <input type="date" name="fromDate" required defaultValue={today} className="rounded border px-2 py-1" />
            </Field>
            <Field label={T.fFrom}>
              <input name="fromTime" placeholder="06:00" pattern="\d{1,2}:\d{2}" className="w-20 rounded border px-2 py-1" />
            </Field>
            <Field label={T.fToDate}>
              <input type="date" name="toDate" required defaultValue={today} className="rounded border px-2 py-1" />
            </Field>
            <Field label={T.fTo}>
              <input name="toTime" placeholder="30:00" pattern="\d{1,2}:\d{2}" className="w-20 rounded border px-2 py-1" />
            </Field>
            <Field label={T.fAbsReason}>
              <input name="reason" className="w-48 rounded border px-2 py-1" />
            </Field>
            <button className="rounded bg-accent px-3 py-1 text-white">{T.submit}</button>
          </form>
        )}
      </Section>
    </AdminShell>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-gray-600">{label}</span>
      {children}
    </label>
  );
}

function ApprovalItem({
  a,
  isManager,
  hidden,
  range,
  T,
}: {
  a: PendingApproval;
  isManager: boolean;
  hidden: (extra?: Record<string, string>) => ReactNode;
  range: (from: Date, to: Date) => string;
  T: AdminMessages["shifts"];
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 p-3 text-sm">
      <StatusBadge label={a.action === "activate" ? T.activate : T.cancelReq} tone={a.action === "activate" ? "amber" : "red"} />
      {a.isOuen && <StatusBadge label={`${a.homeShopName}→${a.shopName}`} tone="purple" />}
      <span className="font-medium">{a.stageName}</span>
      <span>{range(a.from, a.to)}</span>
      <span className="text-xs text-gray-600">{a.side === "host" ? T.sideHost : T.sideHome}</span>
      {isManager && (
        <div className="ml-auto flex flex-wrap gap-2">
          {a.action === "activate" ? (
            <>
              <form action={approveShiftAction}>
                {hidden({ shiftId: a.shiftId })}
                <button className="rounded bg-accent px-2 py-1 text-white">{T.approve}</button>
              </form>
              <form action={rejectShiftAction} className="flex gap-1">
                {hidden({ shiftId: a.shiftId })}
                <input name="note" placeholder={T.rejectNote} className="w-40 rounded border px-2 py-1" />
                <button className="rounded border px-2 py-1">{T.reject}</button>
              </form>
            </>
          ) : (
            a.cancelRequestId && (
              <>
                <form action={decideCancelAction}>
                  {hidden({
                    requestId: a.cancelRequestId,
                    decision: "approve",
                  })}
                  <button className="rounded bg-accent px-2 py-1 text-white">{T.approve}</button>
                </form>
                <form action={decideCancelAction} className="flex gap-1">
                  {hidden({ requestId: a.cancelRequestId, decision: "reject" })}
                  <input name="note" placeholder={T.rejectNote} className="w-40 rounded border px-2 py-1" />
                  <button className="rounded border px-2 py-1">{T.reject}</button>
                </form>
              </>
            )
          )}
        </div>
      )}
    </li>
  );
}

function ShiftRow({
  r,
  day,
  first,
  canOperate,
  hidden,
  t,
  locale,
}: {
  r: AdminShiftRow;
  day: string;
  first: boolean;
  canOperate: boolean;
  hidden: (extra?: Record<string, string>) => ReactNode;
  t: AdminMessages;
  locale: Locale;
}) {
  const T = t.shifts;
  const st = { label: T.status[r.status], tone: SHIFT_TONE[r.status] };
  const approval = r.isOuen
    ? `${r.homeApproved ? "✓" : "…"}${r.homeShopName} / ${r.hostApproved ? "✓" : "…"}${r.shopName}`
    : r.hostApproved
      ? "✓"
      : "…";
  return (
    <tr className={`border-t ${first ? "border-t-gray-300" : ""} ${r.direction === "out" ? "bg-gray-50 text-gray-600" : ""}`}>
      <td className="p-2 whitespace-nowrap">
        {first && <b className="mr-2">{formatBusinessDateShort(day, locale)}</b>}
        {displayHourLabel(r.from, day)}〜{displayHourLabel(r.to, day)}
      </td>
      <td className="p-2">
        {r.stageName}
        {r.castResponse === "objected" && <span className="ml-1 text-amber-700">⚠</span>}
      </td>
      <td className="p-2">
        {r.shopName}
        {r.isOuen && (
          <span className="ml-1">
            <StatusBadge label={r.direction === "out" ? T.outgoing : T.incoming} tone="purple" />
          </span>
        )}
      </td>
      <td className="p-2">
        <StatusBadge label={st.label} tone={st.tone} />
        {r.pendingCancel && (
          <span className="ml-1">
            <StatusBadge label={T.cancelPending} tone="red" />
          </span>
        )}
      </td>
      <td className="p-2 text-xs whitespace-nowrap">
        {r.directEntry ? T.edit.directEntry : r.status === "requested" || r.status === "confirmed" ? approval : t.dash}
      </td>
      <td className="p-2 text-xs">
        {r.enteredByCast ? T.selfEntry : T.proxyBy(r.enteredByName ?? "")}
        {r.proxyReason && <div className="text-gray-500">{r.proxyReason}</div>}
        {r.rejectedNote && <div className="text-gray-500">{r.rejectedNote}</div>}
      </td>
      <td className="p-2">
        {canOperate && (
          <div className="flex flex-wrap gap-1">
            {(r.status === "requested" || r.status === "frozen") && (
              <form action={withdrawShiftAction}>
                {hidden({ shiftId: r.id })}
                <button className="rounded border px-2 py-0.5 text-xs">{T.withdraw}</button>
              </form>
            )}
            {r.status === "frozen" && (
              <form action={resubmitFrozenAction}>
                {hidden({ shiftId: r.id })}
                <button className="rounded border px-2 py-0.5 text-xs">{T.resubmit}</button>
              </form>
            )}
            {r.status === "confirmed" && !r.pendingCancel && (
              <form action={requestCancelAction} className="flex gap-1">
                {hidden({ shiftId: r.id })}
                <input name="reason" required placeholder={T.cancelReason} className="w-28 rounded border px-1 py-0.5 text-xs" />
                <button className="rounded border px-2 py-0.5 text-xs">{T.requestCancel}</button>
              </form>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}
