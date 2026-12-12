import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";

/** 金额显示：12000 → "12,000円"（日）／"12,000日元"（中） */
export function yen(n: number, locale: Locale = DEFAULT_LOCALE): string {
  return commonMessages[locale].yen(n);
}
