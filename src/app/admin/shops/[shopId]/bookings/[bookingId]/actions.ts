"use server";

import { redirect } from "next/navigation";
import { requireShopAccess } from "@/lib/auth/session";
import { withTransaction } from "@/server/db";
import { canAccessShop, type SessionUser } from "@/server/authz";
import { ackMissedCallAlert, revealPhone, shopScope, type ShopScope } from "@/server/admin/ledger";
import {
  claimBooking,
  completeBooking,
  confirmBooking,
  describeAdminError,
  dispatchBooking,
  flagSafetyCheck,
  logCallAttempt,
  recordPayment,
  releaseClaim,
  startBookingService,
  terminateBooking,
} from "@/server/admin/operations";
import type { CallResult, ManualTerminal } from "@/server/booking/kernel";
import { fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import { withFlash } from "../../flash";

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};

/**
 * 单据详情页的操作。每个动作都重新鉴权（Server Action 可被直接 POST），
 * 再交给 src/server/admin/operations.ts（店铺隔离 + 预约内核）。结果用固定文案回跳。
 */
async function run(
  f: FormData,
  okMessage: string,
  op: (user: SessionUser, scope: ShopScope, bookingId: string) => Promise<unknown>,
): Promise<void> {
  const shopId = s(f, "shopId");
  const bookingId = s(f, "bookingId");
  const { user, shop } = await requireShopAccess(shopId, ["staff", "manager"]);
  const path = safeReturn(s(f, "returnTo"), shop.id) ?? `/admin/shops/${shop.id}/bookings/${bookingId}`;
  let target: string;
  try {
    await op(user, shopScope(shop), bookingId);
    target = withFlash(path, "ok", okMessage);
  } catch (err) {
    target = withFlash(path, "err", describeAdminError(err));
  }
  redirect(target);
}

const CALL_RESULTS: CallResult[] = ["connected", "no_answer", "wrong_number", "customer_declined", "wants_reschedule"];
const TERMINALS: ManualTerminal[] = ["invalid_number", "cancelled_by_customer", "cancelled_by_store", "rejected", "no_show"];

export async function claimAction(f: FormData) {
  await run(f, "担当になりました。お客様へ発信してください。", (u, sc, id) => claimBooking(u, sc, id));
}

export async function releaseAction(f: FormData) {
  await run(f, "担当を外しました。", (u, sc, id) => releaseClaim(u, sc, id));
}

export async function logCallAction(f: FormData) {
  const result = s(f, "result") as CallResult;
  const next = s(f, "nextContactAt");
  await run(f, "発信を記録しました。", async (u, sc, id) => {
    if (!CALL_RESULTS.includes(result)) throw new Error("bad call result");
    const nextAt = next ? parseLocalTokyo(next) : null;
    await logCallAttempt(u, sc, id, { result, nextContactAt: nextAt, note: s(f, "note") || null });
  });
}

export async function confirmAction(f: FormData) {
  await run(f, "予約を確定しました。", (u, sc, id) =>
    confirmBooking(u, sc, id, {
      time: s(f, "rb_time") === "1",
      course: s(f, "rb_course") === "1",
      total: s(f, "rb_total") === "1",
      cancelPolicy: s(f, "rb_cancel") === "1",
    }),
  );
}

export async function terminateAction(f: FormData) {
  const to = s(f, "to") as ManualTerminal;
  await run(f, "予約を終了しました。", async (u, sc, id) => {
    if (!TERMINALS.includes(to)) throw new Error("bad terminal");
    await terminateBooking(u, sc, id, to, s(f, "reason") || null);
  });
}

export async function dispatchAction(f: FormData) {
  await run(f, "派遣しました。", (u, sc, id) => dispatchBooking(u, sc, id));
}

export async function startServiceAction(f: FormData) {
  await run(f, "対応開始を記録しました。", (u, sc, id) => startBookingService(u, sc, id));
}

export async function completeAction(f: FormData) {
  await run(f, "対応完了を記録しました。続けて入金を記録してください。", async (u, sc, id) => {
    const date = s(f, "date");
    const end = s(f, "actualEnd");
    const at = /^\d{4}-\d{2}-\d{2}$/.test(date) && end ? fromBusinessMinutes(date, parseHourLabel(end)) : new Date();
    await completeBooking(u, sc, id, at);
  });
}

export async function safetyAction(f: FormData) {
  await run(f, "安全確認を記録しました。店長に連絡してください。", (u, sc, id) =>
    flagSafetyCheck(u, sc, id, s(f, "note") || "連絡が取れない"),
  );
}

export async function paymentAction(f: FormData) {
  const kind = s(f, "kind") === "refund" ? "refund" : "receive";
  const method = (["cash", "card", "other"] as const).find((m) => m === s(f, "method")) ?? "cash";
  await run(f, kind === "refund" ? "返金を記録しました。" : "入金を記録しました。", (u, sc, id) =>
    recordPayment(u, sc, id, { kind, method, amountYen: Number(s(f, "amount")), note: s(f, "note") || null }),
  );
}

/** 店长确认「店员漏拨」提醒 */
export async function ackAlertAction(f: FormData) {
  const shopId = s(f, "shopId");
  const bookingId = s(f, "bookingId");
  const { user, shop } = await requireShopAccess(shopId, ["manager"]);
  await withTransaction((c) => ackMissedCallAlert(c, shop.id, bookingId, user.id, s(f, "note") || null));
  redirect(withFlash(`/admin/shops/${shop.id}/bookings/${bookingId}`, "ok", "確認済みにしました。"));
}

export type RevealState = { phone?: string; error?: string } | undefined;

/**
 * 完整号码：只回给当次页面（不进 URL、不进 cookie），每次查看都写审计。
 * 与 useActionState 搭配使用。
 */
export async function revealPhoneAction(_prev: RevealState, f: FormData): Promise<RevealState> {
  const shopId = s(f, "shopId");
  const bookingId = s(f, "bookingId");
  const { user, shop } = await requireShopAccess(shopId);
  if (!canAccessShop(user, { id: shop.id, corporationId: shop.corporation_id })) return { error: "権限がありません。" };
  const phone = await revealPhone(user, shopScope(shop), bookingId);
  return phone ? { phone } : { error: "予約が見つかりません。" };
}

/** 一覧画面から操作したときの戻り先（同じ店の管理画面内だけ許可） */
function safeReturn(v: string, shopId: string): string | null {
  const prefix = `/admin/shops/${shopId}/`;
  return v.startsWith(prefix) && !v.includes("//") && !v.includes("\\") ? v.split("?")[0] : null;
}

/** <input type="datetime-local"> の値を東京時間として解釈 */
function parseLocalTokyo(v: string): Date {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) throw new Error("bad datetime");
  return new Date(`${m[1]}T${m[2]}:${m[3]}:00+09:00`);
}
