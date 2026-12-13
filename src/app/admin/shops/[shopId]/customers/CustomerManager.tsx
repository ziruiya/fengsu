"use client";

import { useActionState, useState } from "react";
import { CustomerNotes, CustomerStrip } from "@/components/admin/CustomerStrip";
import type { Locale } from "@/i18n/config";
import { l10n } from "@/i18n/content";
import { adminMessages } from "@/i18n/messages/admin";
import { customerMessages } from "@/i18n/messages/customers";
import { formatTokyo } from "@/lib/time/tokyo";
import { manageCustomer } from "./actions";

const button = "rounded border px-3 py-1 text-sm disabled:opacity-50";

export function CustomerManager({ shopId, locale }: { shopId: string; locale: Locale }) {
  const [{ profile, error }, action, pending] = useActionState(manageCustomer.bind(null, shopId), { profile: null, error: null });
  const [input, setInput] = useState("");
  const t = customerMessages[locale];
  const counts = profile?.counts;

  const record = profile && (
    <>
      <input type="hidden" name="phone" value={profile.phone} />
      <input type="hidden" name="page" value={profile.page} />
    </>
  );

  return (
    <div className="space-y-5">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          {t.phone}
          <input name="phone" type="tel" autoComplete="off" value={input} onChange={(event) => setInput(event.target.value)}
            required className="mt-1 block rounded border p-1" />
        </label>
        <button disabled={pending} className={button}>{t.search}</button>
      </form>
      {error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900">{t[error]}</p>}
      {profile && counts && (
        <>
          <section className="space-y-3 rounded border p-4">
            <h2 className="font-bold">{profile.phone}</h2>
            {profile.isBlacklisted && <CustomerStrip customer={{ ...profile, total: counts.total, notes: [] }} locale={locale} />}
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
              {[
                [t.total, counts.total], [t.completed, counts.completed], [t.cancelled, counts.cancelled],
                [t.noShow, counts.no_show], [t.other, counts.total - counts.completed - counts.cancelled - counts.no_show],
              ].map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd className="font-bold">{value}</dd></div>
              ))}
            </dl>
            <form action={action} key={`flag-${profile.phone}`} className="flex flex-wrap items-end gap-2">
              {record}
              <input type="hidden" name="intent" value={profile.isBlacklisted ? "clear" : "flag"} />
              {!profile.isBlacklisted && (
                <label className="text-sm">
                  {t.reason}
                  <input name="reason" maxLength={1000} required className="mt-1 block rounded border p-1" />
                </label>
              )}
              <button disabled={pending} className={button}>{profile.isBlacklisted ? t.clear : t.flag}</button>
            </form>
          </section>
          <section className="space-y-3 rounded border p-4">
            <h2 className="font-bold">{t.note}</h2>
            <CustomerNotes notes={profile.notes} locale={locale} />
            <form action={action} key={`note-${profile.phone}`} className="space-y-2">
              {record}
              <input type="hidden" name="intent" value="note" />
              <textarea aria-label={t.note} name="body" maxLength={2000} required rows={3} className="block w-full rounded border p-1 text-sm" />
              <button disabled={pending} className={button}>{t.addNote}</button>
            </form>
          </section>
          <section className="space-y-3 rounded border p-4">
            <h2 className="font-bold">{t.history}</h2>
            {profile.history.length === 0 ? <p className="text-sm">{t.emptyHistory}</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>{[t.datetime, t.shop, t.cast, t.status].map((label) => <th key={label} scope="col" className="p-2">{label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {profile.history.map((booking) => (
                      <tr key={booking.id} className="border-t">
                        <td className="p-2 whitespace-nowrap">{formatTokyo(booking.starts_at)}</td>
                        <td className="p-2">{l10n(booking.shop_name, booking.shop_name_zh, locale)}</td>
                        <td className="p-2">{booking.stage_name}</td>
                        <td className="p-2">{adminMessages[locale].status[booking.status]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {profile.lastPage > 0 && (
              <form action={action} className="flex items-center gap-2">
                <input type="hidden" name="phone" value={profile.phone} />
                <button name="page" value={profile.page - 1} disabled={pending || profile.page === 0} className={button}>{t.previous}</button>
                <span className="text-sm">{profile.page + 1} / {profile.lastPage + 1}</span>
                <button name="page" value={profile.page + 1} disabled={pending || profile.page === profile.lastPage} className={button}>{t.next}</button>
              </form>
            )}
          </section>
        </>
      )}
    </div>
  );
}
