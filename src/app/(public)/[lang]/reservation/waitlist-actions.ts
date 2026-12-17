"use server";

import { PHONE_ONLY_MODE } from "@/lib/features";

import { businessDateOf } from "@/lib/time/tokyo";
import { clientIp } from "@/lib/request-meta";
import { isLimited, RATE_LIMITS, recordHit } from "@/server/security/rate-limit";
import { isUuid } from "@/server/admin/ledger";
import { lookupWaitlist, registerWaitlist } from "@/server/guest/waitlist";

export type WaitlistFormState = { receipt?: string; status?: "waiting" | "available" | "expired"; startsAt?: Date; schedulePath?: string; error?: "noSlot" | "notFound" } | undefined;

export async function lookupWaitlistAction(_prev: WaitlistFormState, data: FormData): Promise<WaitlistFormState> {
  if (PHONE_ONLY_MODE) return { error: "notFound" };
  const receipt = String(data.get("receipt") ?? "").trim();
  const result = isUuid(receipt) ? await lookupWaitlist(receipt, String(data.get("phone") ?? "")) : null;
  if (!result) return { error: "notFound" };
  const date = businessDateOf(result.starts_at, result.day_cutoff_hour);
  const schedulePath = result.status === "available" ? `/girl/${result.cast_id}?d=${date}` : undefined;
  return { status: result.status, startsAt: result.starts_at, schedulePath };
}

export async function registerWaitlistAction(
  shop: string, cast: string, slot: string, _prev: WaitlistFormState, data: FormData,
): Promise<WaitlistFormState> {
  if (PHONE_ONLY_MODE) return { error: "noSlot" };
  if (!isUuid(shop) || !isUuid(cast)) return { error: "noSlot" };
  const ip = await clientIp();
  if (await isLimited(RATE_LIMITS.waitlistPerClient, ip)) return { error: "noSlot" };
  await recordHit(RATE_LIMITS.waitlistPerClient, ip);
  const receipt = await registerWaitlist(shop, cast, new Date(slot), String(data.get("phone") ?? ""));
  return receipt ? { receipt } : { error: "noSlot" };
}
