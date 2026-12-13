import "server-only";
import { parseBookingRef, parseLast4 } from "@/lib/guest-booking";
import { readGuestTokens } from "@/lib/guest-cookie";
import { clientIp } from "@/lib/request-meta";
import { clientKeyOf, verifyCouponBooking } from "./booking";
import { resolveCouponHolder } from "../pricing/coupons";
import { getPool, query } from "../db";
import type { Member } from "../members";

export async function guestCouponHolder(
  shopId: string, member: Member | null, proof?: { ref: string; last4: string },
) {
  if (proof?.ref || proof?.last4) {
    const ref = parseBookingRef(proof.ref);
    const last4 = parseLast4(proof.last4);
    if (!ref || !last4) return null;
    const id = await verifyCouponBooking({ kind: "ref", ...ref, last4, clientKey: clientKeyOf(await clientIp()) });
    if (!id) return null;
    const [booking] = await query<{ id: string }>(
      `SELECT b.id FROM bookings b JOIN shops original ON original.id = b.shop_id
        JOIN shops target ON target.corporation_id = original.corporation_id
       WHERE b.id = $1 AND target.id = $2 AND b.member_id IS NULL AND b.pii_anonymized_at IS NULL`, [id, shopId],
    );
    return booking ? { guestBookingId: booking.id } : null;
  }
  return resolveCouponHolder(getPool(), shopId, member?.id ?? null, await readGuestTokens());
}
