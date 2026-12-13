"use server";

import { redirect } from "next/navigation";
import { requireShopAccess } from "@/lib/auth/session";
import { fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import { normalizeStaffPhone } from "@/lib/staff-phone";
import { getCustomerStrip } from "@/server/admin/customers";
import { shopScope } from "@/server/admin/ledger";
import { createPhoneOrder, adminErrorCode, rescheduleBooking, type QuoteDraft } from "@/server/admin/operations";
import { NOMINATION_CODES, type NominationCode } from "@/server/pricing/engine";
import { withFlash } from "../../flash";

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};

function draftFrom(f: FormData): QuoteDraft | null {
  const date = s(f, "date");
  const nom = s(f, "nom") as NominationCode;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !NOMINATION_CODES.includes(nom)) return null;
  let startsAt: Date;
  try {
    startsAt = fromBusinessMinutes(date, parseHourLabel(s(f, "start")));
  } catch {
    return null;
  }
  const ext = Number(s(f, "ext") || "0");
  return {
    castId: s(f, "cast"),
    startsAt,
    courseId: s(f, "course"),
    nomination: nom,
    optionIds: f.getAll("opt").filter((x): x is string => typeof x === "string" && x.length > 0),
    extensionMinutes: Number.isInteger(ext) && ext >= 0 ? ext : 0,
    dispatchAreaId: s(f, "area") || null,
    firstVisit: s(f, "first") === "1",
  };
}

/** 回到第①步的地址（保留所选内容，便于修正后重试） */
function backTo(shopId: string, f: FormData, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  for (const k of ["date", "cast", "start", "course", "nom", "ext", "area", "first"]) if (s(f, k)) p.set(k, s(f, k));
  for (const o of f.getAll("opt")) if (typeof o === "string") p.append("opt", o);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return `/admin/shops/${shopId}/bookings/new?${p.toString()}`;
}

export async function submitPhoneOrder(f: FormData): Promise<void> {
  const shopId = s(f, "shopId");
  const { user, shop } = await requireShopAccess(shopId, ["staff", "manager"]);
  const draft = draftFrom(f);
  const phone = normalizeStaffPhone(s(f, "phone"));
  const channel = s(f, "channel") === "walk_in" ? "walk_in" : "phone";
  if (!draft) redirect(withFlash(backTo(shop.id, f), "err", "invalid.input"));
  if (!phone) redirect(withFlash(backTo(shop.id, f), "err", "invalid.phone"));

  const kind = s(f, "venueKind");
  let target: string;
  try {
    const r = await createPhoneOrder(user, shopScope(shop), {
      ...draft,
      channel,
      venue: kind === "hotel" || kind === "home" || kind === "other"
        ? { kind, name: s(f, "venueName"), address: s(f, "venueAddress") } : null,
      phone,
      customerName: s(f, "customerName") || null,
      note: s(f, "note") || null,
      expectedTotalYen: Number(s(f, "expectedTotal")),
      readback: {
        time: s(f, "rb_time") === "1",
        course: s(f, "rb_course") === "1",
        total: s(f, "rb_total") === "1",
        cancelPolicy: s(f, "rb_cancel") === "1",
      },
    });
    target = withFlash(`/admin/shops/${shop.id}/bookings/${r.bookingId}`, "ok", "phone_order");
  } catch (err) {
    target = withFlash(backTo(shop.id, f), "err", adminErrorCode(err));
  }
  redirect(target);
}

export async function submitReschedule(f: FormData): Promise<void> {
  const shopId = s(f, "shopId");
  const bookingId = s(f, "bookingId");
  const { user, shop } = await requireShopAccess(shopId, ["staff", "manager"]);
  const draft = draftFrom(f);
  if (!draft) redirect(withFlash(backTo(shop.id, f, { reschedule: bookingId }), "err", "invalid.input"));
  let target: string;
  try {
    await rescheduleBooking(user, shopScope(shop), bookingId, {
      ...draft,
      expectedTotalYen: Number(s(f, "expectedTotal")),
      customerConsented: s(f, "consent") === "1",
    });
    target = withFlash(`/admin/shops/${shop.id}/bookings/${bookingId}`, "ok", "rescheduled");
  } catch (err) {
    target = withFlash(backTo(shop.id, f, { reschedule: bookingId }), "err", adminErrorCode(err));
  }
  redirect(target);
}

export async function lookupPhoneOrderCustomer(shopId: string, phone: string) {
  const { user, shop } = await requireShopAccess(shopId, ["staff", "manager"]);
  return getCustomerStrip(user, shopScope(shop), phone);
}
