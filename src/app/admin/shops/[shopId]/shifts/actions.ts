"use server";

import { redirect } from "next/navigation";
import { requireShopAccess } from "@/lib/auth/session";
import { fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import type { SessionUser } from "@/server/authz";
import { shopScope, type ShopScope } from "@/server/admin/ledger";
import { AdminError } from "@/server/admin/operations";
import {
  approveShiftAt,
  closeFollowupAt,
  decideCancelAt,
  describeShiftError,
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
 * 结果用固定文案回跳到出勤画面（保持当前查看的週）。
 */
async function run(
  f: FormData,
  okMessage: string | ((r: unknown) => string),
  op: (u: SessionUser, sc: ShopScope) => Promise<unknown>,
) {
  const { user, shop } = await requireShopAccess(s(f, "shopId"), ["staff", "manager"]);
  const week = /^\d{4}-\d{2}-\d{2}$/.test(s(f, "week")) ? `?week=${s(f, "week")}` : "";
  const path = `/admin/shops/${shop.id}/shifts${week}`;
  const anchor = s(f, "anchor") === "followups" ? "#followups" : "";
  let target: string;
  try {
    const r = await op(user, shopScope(shop));
    target = withFlash(path, "ok", typeof okMessage === "string" ? okMessage : okMessage(r));
  } catch (err) {
    target = withFlash(path, "err", describeShiftError(err));
  }
  redirect(target + anchor);
}

/** 营业日 + 30 小时制 "HH:MM" → 时刻（表单输入错误转为固定文案） */
function businessInstant(date: string, label: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new AdminError({
      code: "invalid",
      message: "日付を選んでください。",
    });
  try {
    return fromBusinessMinutes(date, parseHourLabel(label));
  } catch {
    throw new AdminError({
      code: "invalid",
      message: "時刻は 12:00〜29:30 の形式で入力してください。",
    });
  }
}

export async function proxyShiftAction(f: FormData) {
  await run(
    f,
    (r) => {
      const x = r as { status: string; isOuen: boolean };
      if (x.status === "confirmed") return "出勤を登録し、確定しました。";
      return x.isOuen
        ? "応援出勤を申請しました。相手店の店長の承認後に確定します。"
        : "出勤を代理登録しました（店長の承認待ち）。";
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
    (r) => (r === "confirmed" ? "承認しました。出勤が確定しました。" : "承認しました。相手店の店長の承認待ちです。"),
    (u, sc) => approveShiftAt(u, sc, s(f, "shiftId")),
  );
}

export async function rejectShiftAction(f: FormData) {
  await run(f, "出勤申請を却下しました。", (u, sc) => rejectShiftAt(u, sc, s(f, "shiftId"), s(f, "note") || null));
}

export async function requestCancelAction(f: FormData) {
  await run(
    f,
    (r) =>
      (r as { status: string }).status === "approved"
        ? "出勤を取り消しました。影響する予約は「お客様への連絡待ち」に入りました。"
        : "取消を申請しました（承認待ち）。",
    (u, sc) => requestCancelAt(u, sc, s(f, "shiftId"), s(f, "reason")),
  );
}

export async function decideCancelAction(f: FormData) {
  const approve = s(f, "decision") === "approve";
  await run(
    f,
    (r) =>
      r === "approved"
        ? "取消を承認しました。影響する予約は「お客様への連絡待ち」に入りました。"
        : r === "rejected"
          ? "取消申請を却下しました。出勤はそのままです。"
          : "承認しました。相手店の店長の承認待ちです。",
    (u, sc) => decideCancelAt(u, sc, s(f, "requestId"), approve, s(f, "note") || null),
  );
}

export async function withdrawShiftAction(f: FormData) {
  await run(f, "申請を取り下げました。", (u, sc) => withdrawShiftAt(u, sc, s(f, "shiftId")));
}

export async function resubmitFrozenAction(f: FormData) {
  await run(f, "再申請しました（承認待ち）。", (u, sc) => resubmitFrozenAt(u, sc, s(f, "shiftId")));
}

export async function registerAbsenceAction(f: FormData) {
  const kind = s(f, "kind") === "suspension" ? "suspension" : "leave";
  await run(f, "休みを登録しました。未確定の出勤は保留になり、影響する予約は「お客様への連絡待ち」に入りました。", (u, sc) =>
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
  await run(f, "休みを解除しました。保留中の出勤は必要に応じて再申請してください。", (u, sc) =>
    liftAbsenceAt(u, sc, s(f, "absenceId")),
  );
}

export async function closeFollowupAction(f: FormData) {
  const id = Number(s(f, "taskId"));
  await run(f, "対応済みにしました。", (u, sc) => {
    if (!Number.isSafeInteger(id) || id <= 0) throw new AdminError({ code: "not_found" });
    return closeFollowupAt(u, sc, id, s(f, "note"));
  });
}
