"use client";

import { useEffect, useState } from "react";
import { CustomerStrip } from "@/components/admin/CustomerStrip";
import type { Locale } from "@/i18n/config";
import { customerMessages } from "@/i18n/messages/customers";
import { normalizeStaffPhone } from "@/lib/staff-phone";
import type { CustomerStripData } from "@/server/admin/customers";
import { lookupPhoneOrderCustomer } from "./actions";

export function PhoneOrderCustomer({ shopId, locale }: { shopId: string; locale: Locale }) {
  const [input, setInput] = useState("");
  const [result, setResult] = useState<{ phone: string; customer: CustomerStripData | null } | null>(null);
  const phone = normalizeStaffPhone(input);
  const t = customerMessages[locale];

  useEffect(() => {
    if (!phone) return;
    let active = true;
    const timeout = window.setTimeout(async () => {
      try {
        const customer = await lookupPhoneOrderCustomer(shopId, phone);
        if (active) setResult({ phone, customer });
      } catch {
        if (active) setResult({ phone, customer: null });
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [phone, shopId]);

  return (
    <div>
      <label className="text-sm">
        {t.phone}
        <input
          name="phone"
          type="tel"
          autoComplete="off"
          required
          value={input}
          onChange={(event) => {
            if (normalizeStaffPhone(event.target.value) !== phone) setResult(null);
            setInput(event.target.value);
          }}
          className="mt-1 block w-full rounded border p-1"
        />
      </label>
      {phone && (
        <div className="mt-2" aria-live="polite">
          {result?.phone === phone && result.customer
            ? <CustomerStrip customer={result.customer} locale={locale} />
            : <p className="text-sm">{result?.phone === phone ? t.lookupError : t.loading}</p>}
        </div>
      )}
    </div>
  );
}
