"use server";

import { PHONE_ONLY_MODE } from "@/lib/features";

import { getCurrentMember } from "@/lib/auth/member-session";
import { parseBookingRef, parseLast4 } from "@/lib/guest-booking";
import { clientIp } from "@/lib/request-meta";
import { isLocale, type Locale } from "@/i18n/config";
import { clientKeyOf } from "@/server/guest/booking";
import { submitReview } from "@/server/guest/reviews";

export type ReviewFormState = Awaited<ReturnType<typeof submitReview>> | undefined;

export async function submitReviewAction(
  locale: Locale, ref: string, last4: string | null, _prev: ReviewFormState, data: FormData,
): Promise<ReviewFormState> {
  if (PHONE_ONLY_MODE) return "ineligible";
  if (!isLocale(locale)) return "ineligible";
  const booking = parseBookingRef(ref);
  if (!booking) return "ineligible";
  const scores = Object.fromEntries(Array.from(data.entries())
    .filter(([name, value]) => name.startsWith("dimension:") && value !== "")
    .map(([name, value]) => [name.slice(10), Number(value)]));
  const input = { rating: Number(data.get("rating")), body: String(data.get("body") ?? ""), scores };
  if (last4 !== null) {
    const digits = parseLast4(last4);
    if (!digits) return "ineligible";
    return submitReview({ kind: "ref", ...booking, last4: digits, clientKey: clientKeyOf(await clientIp()) }, input, locale);
  }
  const member = await getCurrentMember();
  if (!member) return "ineligible";
  return submitReview({ kind: "member", ...booking, memberId: member.id }, input, locale);
}
