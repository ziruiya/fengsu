"use server";

import { requireShopAccess } from "@/lib/auth/session";
import { normalizeStaffPhone } from "@/lib/staff-phone";
import { CUSTOMER_ROLES } from "@/server/authz";
import { addCustomerNote, getCustomerProfile, setCustomerBlacklist, type CustomerProfile } from "@/server/admin/customers";
import { shopScope } from "@/server/admin/ledger";
import { formReader } from "@/server/admin/master-common";

export type CustomerState = {
  profile: CustomerProfile | null;
  error: "invalidPhone" | "invalidReason" | "invalidNote" | "lookupError" | null;
};

export async function manageCustomer(shopId: string, previous: CustomerState, form: FormData): Promise<CustomerState> {
  const { user, shop } = await requireShopAccess(shopId, CUSTOMER_ROLES);
  const scope = shopScope(shop);
  const { str } = formReader(form);
  const phone = normalizeStaffPhone(str("phone"));
  if (!phone) return { profile: null, error: "invalidPhone" };
  const intent = str("intent");
  const page = Number(str("page"));
  try {
    if (intent === "flag" || intent === "clear") {
      if (!await setCustomerBlacklist(user, scope, phone, intent === "flag", str("reason"))) {
        return { ...previous, error: "invalidReason" };
      }
    }
    if (intent === "note" && !await addCustomerNote(user, scope, phone, str("body"))) {
      return { ...previous, error: "invalidNote" };
    }
    const profile = await getCustomerProfile(user, scope, phone, Number.isSafeInteger(page) ? page : 0);
    return { profile, error: profile ? null : "lookupError" };
  } catch {
    return { ...previous, error: "lookupError" };
  }
}
