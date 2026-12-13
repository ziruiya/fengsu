import { normalizePhone } from "./guest-booking";

/** 国内番号は Web 予約と共通。既存の電話受付で使われる他の保存形式も維持する。 */
export function normalizeStaffPhone(input: string): string | null {
  const phone = normalizePhone(input) ?? input.replace(/[^\d+]/g, "");
  return /^[0-9+]{6,20}$/.test(phone) ? phone : null;
}
