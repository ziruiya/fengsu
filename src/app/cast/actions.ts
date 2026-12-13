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
import { ContentError, submitDiary, submitPhoto, submitProfileChange, withdrawSubmission } from "@/server/content/submissions";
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
async function run<T>(path: string, okCode: string | ((r: T) => string), fn: () => Promise<T>): Promise<never> {
  let target: string;
  try {
    const r = await fn();
    target = withResult(path, "ok", typeof okCode === "string" ? okCode : okCode(r));
  } catch (err) {
    if (err instanceof CastPortalError || err instanceof DispatchError || err instanceof ContentError)
      target = withResult(path, "err", err.code);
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

// ───────────── 资料・照片投稿（审核后才公开；docs/media.md） ─────────────

const PROFILE_PATH = "/cast/profile";
const optionalInt = z
  .string()
  .trim()
  .max(4)
  .transform((v, ctx) => {
    if (v === "") return undefined;
    const n = Number(v);
    if (!Number.isInteger(n)) {
      ctx.addIssue({ code: "custom" });
      return z.NEVER;
    }
    return n;
  });
const ProfileSchema = z.object({
  stage_name: z.string().trim().max(40),
  age: optionalInt,
  height_cm: optionalInt,
  catch_copy: z.string().trim().max(200),
});

export async function submitProfileAction(formData: FormData) {
  const user = await requireCast();
  await run(PROFILE_PATH, "profile_submitted", async () => {
    const f = ProfileSchema.parse({
      stage_name: formData.get("stage_name") ?? "",
      age: formData.get("age") ?? "",
      height_cm: formData.get("height_cm") ?? "",
      catch_copy: formData.get("catch_copy") ?? "",
    });
    // 艺名不能清空；ひとこと可以清空（空串＝删除），交给服务端比较是否有变化
    return submitProfileChange(user, {
      stage_name: f.stage_name === "" ? undefined : f.stage_name,
      age: f.age,
      height_cm: f.height_cm,
      catch_copy: f.catch_copy,
      consent: formData.get("consent") === "1",
    });
  });
}

export async function submitPhotoAction(formData: FormData) {
  const user = await requireCast();
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) redirect(withResult(PROFILE_PATH, "err", "no_file"));
  // 大小在读入内存前先挡一次（服务端 makeMaster 还会再查）
  if (file.size > 12 * 1024 * 1024) redirect(withResult(PROFILE_PATH, "err", "too_large"));
  await run(
    PROFILE_PATH,
    (r: { hadExif: boolean; hadGps: boolean }) => (r.hadGps || r.hadExif ? "photo_submitted_gps" : "photo_submitted"),
    async () =>
      submitPhoto(user, {
        bytes: Buffer.from(await file.arrayBuffer()),
        caption: String(formData.get("caption") ?? "").slice(0, 200),
        consent: formData.get("consent") === "1",
      }),
  );
}

export async function withdrawSubmissionAction(formData: FormData) {
  const user = await requireCast();
  await run(
    PROFILE_PATH,
    (r: { status: "withdrawn" | "taken_down" }) => (r.status === "taken_down" ? "consent_withdrawn" : "submission_withdrawn"),
    async () => {
      const id = uuid.parse(formData.get("submissionId"));
      return withdrawSubmission(user, id);
    },
  );
}

const DIARY_PATH = "/cast/diary";

export async function submitDiaryAction(formData: FormData) {
  const user = await requireCast();
  const file = formData.get("photo");
  if (file instanceof File && file.size > 12 * 1024 * 1024) {
    redirect(withResult(DIARY_PATH, "err", "too_large"));
  }
  await run(DIARY_PATH, "diary_submitted", async () => {
    const audience = z.enum(["public", "favorites"]).parse(formData.get("audience"));
    return submitDiary(user, {
      title: z.string().parse(formData.get("title")),
      body: z.string().parse(formData.get("body")),
      audience,
      consent: formData.get("consent") === "1",
      bytes: file instanceof File && file.size ? Buffer.from(await file.arrayBuffer()) : undefined,
    });
  });
}

export async function withdrawDiaryAction(formData: FormData) {
  const user = await requireCast();
  await run(DIARY_PATH, (r) => r.status === "taken_down" ? "consent_withdrawn" : "submission_withdrawn",
    () => withdrawSubmission(user, z.uuid().parse(formData.get("submissionId"))),
  );
}
