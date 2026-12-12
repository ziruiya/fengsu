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
  type FollowupRow,
  type ShiftStatus,
} from "@/server/admin/shifts";
import { listPendingApprovals, type PendingApproval } from "@/server/dispatch/shifts";
import { canAccessShop } from "@/server/authz";
import { getPool } from "@/server/db";
import { readFlash } from "../flash";
import {
  approveShiftAction,
  closeFollowupAction,
  decideCancelAction,
  liftAbsenceAction,
  proxyShiftAction,
  registerAbsenceAction,
  rejectShiftAction,
  requestCancelAction,
  resubmitFrozenAction,
  withdrawShiftAction,
} from "./actions";

export const metadata = { title: "出勤管理" };

/** 画面文案（集中在此，接入中日双语词典时按 key 抽取） */
const T = {
  title: "出勤管理",
  prevWeek: "← 前の週",
  nextWeek: "次の週 →",
  thisWeek: "今週",
  approvals: "承認待ち",
  approvalsNone: "承認待ちはありません。",
  approvalsManagerOnly: "承認・却下は店長のみ操作できます。",
  activate: "出勤申請",
  cancelReq: "取消申請",
  sideHost: "勤務店として",
  sideHome: "所属店として",
  approve: "承認",
  reject: "却下",
  rejectNote: "却下理由（任意）",
  objections: "キャストからの異議（応援出勤）",
  objectionHelp: "異議があっても出勤は自動では取り消されません。両店の店長で相談し、必要なら取消申請してください。",
  followups: "お客様への連絡待ち",
  followupsHelp:
    "出勤取消・休み・キャスト辞退で影響を受けた予約です。お客様に連絡し、日時変更・担当変更・キャンセルのいずれかを行ってから対応済みにしてください。",
  followupsNone: "連絡待ちの予約はありません。",
  followupNote: "対応内容",
  done: "対応済みにする",
  list: "出勤一覧",
  listNone: "この週の出勤はありません。",
  colCast: "キャスト",
  colTime: "時間",
  colShop: "勤務店",
  colStatus: "状態",
  colApproval: "承認",
  colEntry: "登録",
  colOps: "操作",
  outgoing: "他店へ応援",
  incoming: "応援受入",
  selfEntry: "本人申請",
  proxyBy: "代理",
  withdraw: "取り下げ",
  resubmit: "再申請",
  cancelReason: "取消理由",
  requestCancel: "取消申請",
  cancelPending: "取消申請中",
  proxy: "代理登録・応援",
  proxyHelp:
    "店員が代わりに出勤を登録します（理由必須、店長の承認で確定）。他店所属のキャストを選ぶと応援受入、勤務店に他店を選ぶと応援派遣（店長のみ・当店所属のみ）です。応援は両店の店長が承認するまで確定しません。",
  fCast: "キャスト",
  fWorkingShop: "勤務店",
  fDate: "営業日",
  fFrom: "開始",
  fTo: "終了",
  fReason: "代理登録の理由",
  fApproveNow: "店長として当店側も同時に承認する",
  submitProxy: "登録",
  absences: "休み・停止",
  absencesHelp:
    "当店所属のキャストの休み・停止を登録します。全店舗の未確定出勤が保留になり、期間内の予約は「お客様への連絡待ち」に入ります。",
  absencesNone: "この週に有効な休み・停止はありません。",
  leave: "休み",
  suspension: "停止",
  fKind: "種別",
  fFromDate: "開始日",
  fToDate: "終了日",
  fAbsReason: "理由（任意・社内のみ）",
  submitAbsence: "登録",
  lift: "解除",
  noShift: "—",
} as const;

const SHIFT_STATUS: Record<ShiftStatus, { label: string; tone: "gray" | "amber" | "green" | "red" | "purple" }> = {
  requested: { label: "申請中", tone: "amber" },
  confirmed: { label: "確定", tone: "green" },
  rejected: { label: "却下", tone: "gray" },
  cancelled: { label: "取消", tone: "gray" },
  frozen: { label: "保留（休み）", tone: "purple" },
};

const FOLLOWUP_REASON: Record<FollowupRow["reason"], string> = {
  shift_cancelled: "出勤取消",
  ouen_shift_cancelled: "応援出勤取消",
  cast_absence: "キャスト休み・停止",
  cast_declined: "キャスト辞退",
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
  const { ok, err, sp } = await readFlash(searchParams);
  const scope = shopScope(shop);
  const cutoff = shop.day_cutoff_hour;
  const today = businessDateOf(new Date(), cutoff);
  const week = validDate(sp.week) ?? today;
  const weekEnd = addDays(week, 7);
  const dayStart = (d: string) => fromBusinessMinutes(d, cutoff * 60);
  const canOperate = canAccessShop(user, scope, ["staff", "manager"]);
  const isManager = canAccessShop(user, scope, ["manager"]);
  const base = `/admin/shops/${shop.id}`;

  const [shifts, approvals, followups, absences, casts, shops] = await Promise.all([
    listShopShifts(user, scope, dayStart(week), dayStart(weekEnd)),
    listPendingApprovals(getPool(), shop.id),
    listFollowups(user, scope),
    listAbsences(user, scope, dayStart(week), dayStart(weekEnd)),
    canOperate ? listCastsForShiftEntry(user, scope) : Promise.resolve(null),
    isManager ? listCorporationShops(user) : Promise.resolve([]),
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
  const range = (from: Date, to: Date) => {
    const d = businessDateOf(from, cutoff);
    return `${formatBusinessDateShort(d)} ${displayHourLabel(from, d)}〜${displayHourLabel(to, d)}`;
  };

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const byDay = new Map(days.map((d) => [d, [] as AdminShiftRow[]]));
  for (const r of rows) byDay.get(businessDateOf(r.from, cutoff))?.push(r);

  return (
    <AdminShell user={user} shop={shop} active="shifts">
      <Flash ok={ok} err={err} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">{T.title}</h1>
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
          {formatBusinessDateShort(week)}〜{formatBusinessDateShort(addDays(week, 6))}
        </span>
      </div>

      <Section title={`${T.approvals}（${approvals.length}）`}>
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
        <h2 className="font-bold">
          {T.followups}（{followups?.length ?? 0}）
        </h2>
        <p className="text-xs text-gray-600">{T.followupsHelp}</p>
        {!followups || followups.length === 0 ? (
          <p className="text-sm text-gray-600">{T.followupsNone}</p>
        ) : (
          <ul className="divide-y rounded border bg-white">
            {followups.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <StatusBadge label={FOLLOWUP_REASON[t.reason]} tone="red" />
                <Link className="underline" href={`${base}/bookings/${t.bookingId}`}>
                  No.{t.bookingNo}
                </Link>
                <span>{t.stageName}</span>
                <span>{formatTokyo(t.startsAt)}</span>
                {canOperate && (
                  <form action={closeFollowupAction} className="ml-auto flex gap-2">
                    {hidden({ taskId: String(t.id), anchor: "followups" })}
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
                  <th className="p-2">{T.colTime}</th>
                  <th className="p-2">{T.colCast}</th>
                  <th className="p-2">{T.colShop}</th>
                  <th className="p-2">{T.colStatus}</th>
                  <th className="p-2">{T.colApproval}</th>
                  <th className="p-2">{T.colEntry}</th>
                  <th className="p-2">{T.colOps}</th>
                </tr>
              </thead>
              <tbody>
                {days.map((d) =>
                  (byDay.get(d) ?? []).map((r, i) => (
                    <ShiftRow key={r.id} r={r} day={d} first={i === 0} canOperate={canOperate} hidden={hidden} />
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
            <button className="rounded bg-accent px-3 py-1 text-white">{T.submitProxy}</button>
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
            <button className="rounded bg-accent px-3 py-1 text-white">{T.submitAbsence}</button>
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
}: {
  a: PendingApproval;
  isManager: boolean;
  hidden: (extra?: Record<string, string>) => ReactNode;
  range: (from: Date, to: Date) => string;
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
}: {
  r: AdminShiftRow;
  day: string;
  first: boolean;
  canOperate: boolean;
  hidden: (extra?: Record<string, string>) => ReactNode;
}) {
  const st = SHIFT_STATUS[r.status];
  const approval = r.isOuen
    ? `${r.homeApproved ? "✓" : "…"}${r.homeShopName} / ${r.hostApproved ? "✓" : "…"}${r.shopName}`
    : r.hostApproved
      ? "✓"
      : "…";
  return (
    <tr className={`border-t ${first ? "border-t-gray-300" : ""} ${r.direction === "out" ? "bg-gray-50 text-gray-600" : ""}`}>
      <td className="p-2 whitespace-nowrap">
        {first && <b className="mr-2">{formatBusinessDateShort(day)}</b>}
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
        {r.status === "requested" || r.status === "confirmed" ? approval : T.noShift}
      </td>
      <td className="p-2 text-xs">
        {r.enteredByCast ? T.selfEntry : `${T.proxyBy}：${r.enteredByName ?? ""}`}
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
