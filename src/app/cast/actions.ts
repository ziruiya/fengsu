"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireCast } from "@/lib/auth/session";
import { withTransaction } from "@/server/db";
import { DispatchError } from "@/server/dispatch/shifts";
import {
  CastPortalError,
  declineMyTask,
  pauseAccepting,
  requestMyShift,
  requestMyShiftCancel,
  respondMyOuen,
  resubmitMyShift,
  resumeAccepting,
  withdrawMyShift,
} from "@/server/cast/portal";
import { fromBusinessMinutes, parseHourLabel, businessDateOf, addDays } from "@/lib/time/tokyo";

/**
 * 女孩端的 Server Actions。每个动作自己 requireCast（不依赖页面），只作用于本人。
 * 结果用站内相对路径 + 结果码回到原页面；URL 里只放结果码，不放任何个人信息。
 */

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i);
const note = z
  .string()
  .trim()
  .max(500)
  .transform((s) => (s === "" ? null : s));

/** 只允许回到女孩端内的页面 */
function back(formData: FormData): string {
  const to = String(formData.get("back") ?? "");
  return to.startsWith("/cast") && !to.startsWith("//") && !to.includes("\\") ? to : "/cast";
}

function withResult(path: string, key: "ok" | "err", code: string): string {
  const url = new URL(path, "http://x");
  url.searchParams.delete("ok");
  url.searchParams.delete("err");
  url.searchParams.set(key, code);
  return `${url.pathname}${url.search}`;
}

/** 执行写操作；已知业务错误转成结果码，其余照常抛出（交给错误页）。 */
async function run(path: string, okCode: string, fn: () => Promise<unknown>): Promise<never> {
  let target: string;
  try {
    await fn();
    target = withResult(path, "ok", okCode);
  } catch (err) {
    if (err instanceof CastPortalError || err instanceof DispatchError) target = withResult(path, "err", err.code);
    else if (err instanceof z.ZodError) target = withResult(path, "err", "bad_input");
    else throw err;
  }
  redirect(target);
}

// ───────────── 暂停接单 ─────────────

const PauseSchema = z.object({
  /** "" = 直到手动恢复；否则为今天（营业日）的 30 小时制时刻，如 "23:00" / "26:00" */
  until: z.string().trim().max(5),
});

export async function pauseAction(formData: FormData) {
  const user = await requireCast();
  const path = back(formData);
  await run(path, "paused", async () => {
    const { until } = PauseSchema.parse({ until: formData.get("until") ?? "" });
    let resumeAt: Date | null = null;
    if (until) {
      const now = new Date();
      const today = businessDateOf(now);
      let at = fromBusinessMinutes(today, parseHourLabel(until));
      // 已过的时刻视为下一营业日的同一时刻
      if (at.getTime() <= now.getTime()) at = fromBusinessMinutes(addDays(today, 1), parseHourLabel(until));
      resumeAt = at;
    }
    await withTransaction((c) => pauseAccepting(c, user, resumeAt));
  });
}

export async function resumeAction(formData: FormData) {
  const user = await requireCast();
  await run(back(formData), "resumed", () => withTransaction((c) => resumeAccepting(c, user)));
}

// ───────────── 出勤申请与班次 ─────────────

const ShiftRequestSchema = z.object({
  shopId: uuid,
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start: z.string().trim().max(5),
  end: z.string().trim().max(5),
});

export async function requestShiftAction(formData: FormData) {
  const user = await requireCast();
  await run(back(formData), "requested", async () => {
    const input = ShiftRequestSchema.parse(Object.fromEntries(["shopId", "businessDate", "start", "end"].map((k) => [k, formData.get(k)])));
    await withTransaction((c) => requestMyShift(c, user, input));
  });
}

export async function withdrawShiftAction(formData: FormData) {
  const user = await requireCast();
  await run(back(formData), "withdrawn", async () => {
    const shiftId = uuid.parse(formData.get("shiftId"));
    await withTransaction((c) => withdrawMyShift(c, user, shiftId));
  });
}

export async function resubmitShiftAction(formData: FormData) {
  const user = await requireCast();
  await run(back(formData), "resubmitted", async () => {
    const shiftId = uuid.parse(formData.get("shiftId"));
    await withTransaction((c) => resubmitMyShift(c, user, shiftId));
  });
}

export async function requestCancelAction(formData: FormData) {
  const user = await requireCast();
  await run(back(formData), "cancel_requested", async () => {
    const shiftId = uuid.parse(formData.get("shiftId"));
    const reason = z.string().trim().min(1).max(500).parse(formData.get("reason"));
    await withTransaction((c) => requestMyShiftCancel(c, user, shiftId, reason));
  });
}

export async function respondOuenAction(formData: FormData) {
  const user = await requireCast();
  await run(back(formData), "responded", async () => {
    const shiftId = uuid.parse(formData.get("shiftId"));
    const response = z.enum(["acknowledged", "objected"]).parse(formData.get("response"));
    const text = note.parse(formData.get("note") ?? "");
    if (response === "objected" && !text) throw new CastPortalError("objection_needs_note");
    await withTransaction((c) => respondMyOuen(c, user, shiftId, response, text));
  });
}

// ───────────── 当班任务 ─────────────

export async function declineTaskAction(formData: FormData) {
  const user = await requireCast();
  await run(back(formData), "declined", async () => {
    const bookingId = uuid.parse(formData.get("bookingId"));
    const reasonKind = z.enum(["safety", "health", "other"]).parse(formData.get("reasonKind"));
    const text = note.parse(formData.get("note") ?? "");
    await withTransaction((c) => declineMyTask(c, user, bookingId, reasonKind, text));
  });
}
