"use server";

import { redirect } from "next/navigation";
import { requireShopAccess } from "@/lib/auth/session";
import { addDays, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SessionUser } from "@/server/authz";
import { shopScope, type ShopScope } from "@/server/admin/ledger";
import { AdminError } from "@/server/admin/operations";
import {
  approveShiftAt,
  closeFollowupAt,
  decideCancelAt,
  editConfirmedShiftAt,
  shiftErrorCode,
  enterProxyShift,
  liftAbsenceAt,
  registerAbsenceAt,
  rejectShiftAt,
  requestCancelAt,
  resubmitFrozenAt,
  withdrawShiftAt,
} from "@/server/admin/shifts";
import { withFlash } from "../flash";

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};

/**
 * 出勤管理画面的操作。每个动作重新鉴权，范围判断与双店长确认都在 src/server/admin/shifts.ts 与数据库里。
 * 结果码回跳到出勤画面（保持当前查看的週）。
 */
async function run(
  f: FormData,
  okCode: string | ((r: unknown) => string),
  op: (u: SessionUser, sc: ShopScope) => Promise<unknown>,
) {
  const { user, shop } = await requireShopAccess(s(f, "shopId"), ["staff", "manager"]);
  const params = new URLSearchParams();
  for (const key of ["week", "editDate"]) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(s(f, key))) params.set(key, s(f, key));
  }
  const path = `/admin/shops/${shop.id}/shifts${params.size ? `?${params}` : ""}`;
  const section = s(f, "anchor");
  const anchor = section === "followups" || section === "shift-edit" ? `#${section}` : "";
  let target: string;
  try {
    const r = await op(user, shopScope(shop));
    target = withFlash(path, "ok", typeof okCode === "string" ? okCode : okCode(r));
  } catch (err) {
    target = withFlash(path, "err", shiftErrorCode(err));
  }
  redirect(target + anchor);
}

/** 营业日 + 30 小时制 "HH:MM" → 时刻（表单输入错误转为错误码） */
function businessInstant(date: string, label: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new AdminError({
      code: "invalid",
      reason: "date",
    });
  try {
    return fromBusinessMinutes(date, parseHourLabel(label));
  } catch {
    throw new AdminError({
      code: "invalid",
      reason: "time_format",
    });
  }
}

export async function proxyShiftAction(f: FormData) {
  await run(
    f,
    (r) => {
      const x = r as { status: string; isOuen: boolean };
      if (x.status === "confirmed") return "shift_entered_confirmed";
      return x.isOuen ? "ouen_requested" : "shift_entered";
    },
    (u, sc) =>
      enterProxyShift(u, sc, {
        castId: s(f, "castId"),
        workingShopId: s(f, "workingShopId") || sc.id,
        from: businessInstant(s(f, "date"), s(f, "from")),
        to: businessInstant(s(f, "date"), s(f, "to")),
        reason: s(f, "reason"),
        approveNow: s(f, "approveNow") === "1",
      }),
  );
}

export async function approveShiftAction(f: FormData) {
  await run(
    f,
    (r) => (r === "confirmed" ? "shift_approved" : "shift_approved_partial"),
    (u, sc) => approveShiftAt(u, sc, s(f, "shiftId")),
  );
}

export async function rejectShiftAction(f: FormData) {
  await run(f, "shift_rejected", (u, sc) => rejectShiftAt(u, sc, s(f, "shiftId"), s(f, "note") || null));
}

export async function requestCancelAction(f: FormData) {
  await run(
    f,
    (r) => ((r as { status: string }).status === "approved" ? "shift_cancelled" : "cancel_requested"),
    (u, sc) => requestCancelAt(u, sc, s(f, "shiftId"), s(f, "reason")),
  );
}

export async function decideCancelAction(f: FormData) {
  const approve = s(f, "decision") === "approve";
  await run(
    f,
    (r) => (r === "approved" ? "shift_cancelled" : r === "rejected" ? "cancel_rejected" : "shift_approved_partial"),
    (u, sc) => decideCancelAt(u, sc, s(f, "requestId"), approve, s(f, "note") || null),
  );
}

export async function withdrawShiftAction(f: FormData) {
  await run(f, "withdrawn", (u, sc) => withdrawShiftAt(u, sc, s(f, "shiftId")));
}

export async function resubmitFrozenAction(f: FormData) {
  await run(f, "resubmitted", (u, sc) => resubmitFrozenAt(u, sc, s(f, "shiftId")));
}

export async function registerAbsenceAction(f: FormData) {
  const kind = s(f, "kind") === "suspension" ? "suspension" : "leave";
  await run(f, "absence_registered", (u, sc) =>
    registerAbsenceAt(u, sc, {
      castId: s(f, "castId"),
      kind,
      from: businessInstant(s(f, "fromDate"), s(f, "fromTime") || "06:00"),
      to: businessInstant(s(f, "toDate"), s(f, "toTime") || "30:00"),
      reason: s(f, "reason") || null,
    }),
  );
}

export async function liftAbsenceAction(f: FormData) {
  await run(f, "absence_lifted", (u, sc) => liftAbsenceAt(u, sc, s(f, "absenceId")));
}

export async function closeFollowupAction(f: FormData) {
  const id = Number(s(f, "taskId"));
  await run(f, "followup_closed", (u, sc) => {
    if (!Number.isSafeInteger(id) || id <= 0) throw new AdminError({ code: "not_found" });
    return closeFollowupAt(u, sc, id, s(f, "note"));
  });
}

/** time 输入使用东京 24 小时制，开始时间按店铺营业日换算。 */
function editPeriod(f: FormData, cutoff: number, date: string) {
  const start = s(f, "from");
  const end = s(f, "to");
  if (![start, end].every((time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    throw new AdminError({ code: "invalid", reason: "time_format" });
  }
  const from = businessInstant(date, start);
  const startDate = parseHourLabel(start) < cutoff * 60 ? addDays(date, 1) : date;
  const endDate = s(f, "endDate") || (end < start ? addDays(startDate, 1) : startDate);
  return { from: startDate === date ? from : businessInstant(startDate, start), to: businessInstant(endDate, end) };
}

export async function createShiftAction(f: FormData) {
  await run(f, "shift_entered_confirmed", (u, sc) =>
    editConfirmedShiftAt(u, sc, { kind: "create", castId: s(f, "castId"), ...editPeriod(f, sc.dayCutoffHour, s(f, "editDate")) }),
  );
}

export async function updateShiftAction(f: FormData) {
  await run(f, "shift_updated", (u, sc) =>
    editConfirmedShiftAt(u, sc, {
      kind: "update",
      shiftId: s(f, "shiftId"),
      ...editPeriod(f, sc.dayCutoffHour, s(f, "startBusinessDate")),
    }),
  );
}

export async function deleteShiftAction(f: FormData) {
  await run(f, "shift_cancelled", (u, sc) => editConfirmedShiftAt(u, sc, { kind: "delete", shiftId: s(f, "shiftId") }));
}
