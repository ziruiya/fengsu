/**
 * 客人端预约的纯函数：电话规范化与遮盖、予約番号解析、状态文案、网页取消规则。
 * 计划书 §5.1（5 步预约、末步必填电话）、§7.1（状态）、§10（凭证不可猜、电话遮盖）。
 */
import type { BookingStatus } from "@/server/booking/kernel";
import { businessDateOf, formatBusinessDateShort, formatGuestDisplayHourLabel } from "@/lib/time/tokyo";
import type { Locale } from "@/i18n/config";

/** 全角数字/连字符/空格/括号都接受，只留数字。日本号码：0 开头 10–11 位。 */
export function normalizePhone(input: string): string | null {
  const ascii = input.normalize("NFKC").replace(/[\s\-‐−ー()（）]/g, "");
  return /^0\d{9,10}$/.test(ascii) ? ascii : null;
}

/** 090-****-5678 式遮盖：只露后 4 位 */
export function maskPhone(phone: string): string {
  return `${"*".repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}`;
}

/** 客人看到的予約番号 = 连号 booking_no + 4 位随机確認番号（防枚举） */
export function formatBookingRef(bookingNo: number, pin: string): string {
  return `${bookingNo}-${pin}`;
}

export function parseBookingRef(input: string): { bookingNo: number; pin: string } | null {
  const m = /^(\d{1,12})[-‐−ー]?(\d{4})$/.exec(input.normalize("NFKC").replace(/\s/g, ""));
  if (!m) return null;
  const bookingNo = Number(m[1]);
  return Number.isSafeInteger(bookingNo) && bookingNo > 0 ? { bookingNo, pin: m[2] } : null;
}

export function parseLast4(input: string): string | null {
  const s = input.normalize("NFKC").replace(/\s/g, "");
  return /^\d{4}$/.test(s) ? s : null;
}

export type CancelDecision = { ok: true } | { ok: false; reason: "expired" | "too_late" | "not_cancellable" };

/**
 * 网页取消规则：
 * - 仮予約（电话待ち/确认中）：确认期限前随时可取消；过期的单已失效，不需要也不能取消。
 * - 予約確定：开始前 cutoffMinutes 分钟之前可取消；之后请致电店铺（店员处理，是否记无断由店方核实）。
 * - 其他状态（已派遣、已结束、已终止）：不可在网页取消。
 */
export function guestCancelDecision(
  b: { status: BookingStatus; startsAt: Date; holdExpiresAt: Date | null },
  cutoffMinutes: number,
  now: Date,
): CancelDecision {
  if (b.status === "hold_awaiting_call" || b.status === "calling") {
    return b.holdExpiresAt && b.holdExpiresAt <= now ? { ok: false, reason: "expired" } : { ok: true };
  }
  if (b.status === "confirmed") {
    return now.getTime() <= b.startsAt.getTime() - cutoffMinutes * 60_000 ? { ok: true } : { ok: false, reason: "too_late" };
  }
  return { ok: false, reason: "not_cancellable" };
}

/** 「12/12(土) 翌1:30」：按店铺营业日显示，24時以降は客人端の「翌」表記（与时间表同一表记） */
export function formatSlotLabel(at: Date, cutoffHour: number, locale: Locale = "ja"): string {
  const d = businessDateOf(at, cutoffHour);
  return `${formatBusinessDateShort(d, locale)} ${formatGuestDisplayHourLabel(at, d)}`;
}
