import type { CustomerNote, CustomerStripData } from "@/server/admin/customers";
import type { Locale } from "@/i18n/config";
import { customerMessages } from "@/i18n/messages/customers";
import { formatTokyo } from "@/lib/time/tokyo";

export function CustomerNotes({ notes, locale }: { notes: CustomerNote[]; locale: Locale }) {
  const t = customerMessages[locale];
  return notes.length ? (
    <ul className="space-y-2">
      {notes.map((note) => (
        <li key={note.id}>
          <p className="break-words whitespace-pre-wrap">{note.body}</p>
          <p className="text-xs">{note.author} · {formatTokyo(note.createdAt)}</p>
        </li>
      ))}
    </ul>
  ) : <p className="text-sm">{t.noNotes}</p>;
}

export function CustomerStrip({ customer, locale }: { customer: CustomerStripData; locale: Locale }) {
  const t = customerMessages[locale];
  return (
    <section className={`space-y-2 rounded border p-3 text-sm ${customer.isBlacklisted
      ? "border-2 border-red-600 bg-red-50 text-red-900"
      : "border-gray-200 bg-gray-50 text-gray-800"}`}>
      {customer.isBlacklisted && (
        <div role="alert">
          <strong className="text-base">{t.blacklist}</strong>
          {customer.blacklistReason && <p className="break-words whitespace-pre-wrap">{t.reason} {customer.blacklistReason}</p>}
        </div>
      )}
      <p className="font-bold">{t.bookings(customer.total)}</p>
      {customer.notes.length > 0 && <CustomerNotes notes={customer.notes} locale={locale} />}
    </section>
  );
}
