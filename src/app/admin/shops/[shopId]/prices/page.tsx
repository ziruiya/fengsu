import Link from "next/link";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { formatHourLabel, formatTokyo } from "@/lib/time/tokyo";
import { AdminShell, Flash, Loading, StatusBadge } from "@/components/admin/AdminShell";
import { CastPriceTable } from "@/components/PriceTable";
import { shopScope } from "@/server/admin/ledger";
import { getPool } from "@/server/db";
import { NOMINATION_CODES } from "@/server/pricing/engine";
import {
  canEditCastFee,
  canEditShopPrices,
  getEditorData,
  listCastFees,
  listPreviewCasts,
  listPriceBooks,
  previewCastTables,
  type EditorData,
} from "@/server/pricing/admin";
import { readFlash } from "../flash";
import {
  createDraftAction,
  deleteDraftAction,
  publishAction,
  saveDraftAction,
  setCardFeeAction,
  setCastFeeAction,
  withdrawAction,
} from "./actions";
import { getLocale } from "@/i18n/server";
import { HTML_LANG, type Locale } from "@/i18n/config";
import { commonMessages } from "@/i18n/messages/common";
import { flashText, priceMessages } from "@/i18n/messages/prices";
import { settlementMessages } from "@/i18n/messages/settlement";
import { getCardFeeBp } from "@/server/settlement/payments";

export async function generateMetadata() {
  return { title: priceMessages[await getLocale()].title };
}

type Props = PageProps<"/admin/shops/[shopId]/prices">;

export default function PricesPage(props: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <PricesContent {...props} />
    </Suspense>
  );
}

const inputCls = "w-28 rounded border px-2 py-1 text-right";

async function PricesContent({ params, searchParams }: Props) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId);
  const { ok, err, sp } = await readFlash(searchParams);
  const locale = await getLocale();
  const m = priceMessages[locale];
  const money = commonMessages[locale].yen;
  const scope = shopScope(shop);
  const canEdit = canEditShopPrices(user, scope);
  const now = new Date();
  const db = getPool();

  const books = await listPriceBooks(db, shop.id, now);
  const draft = books.find((b) => b.status === "draft");
  const current = books.find((b) => b.isCurrent);
  const requested = typeof sp.book === "string" ? books.find((b) => b.id === sp.book) : undefined;
  const selected = requested ?? draft ?? current ?? books[0];

  const editor = selected ? await getEditorData(db, shop.id, selected.id) : null;
  const candidates = await listPreviewCasts(db, shop.id, now);
  const pickedRaw = Array.isArray(sp.preview) ? sp.preview : typeof sp.preview === "string" ? [sp.preview] : [];
  const picked = (pickedRaw.length ? candidates.filter((c) => pickedRaw.includes(c.castId)) : candidates).slice(0, 3);
  const previews = selected
    ? await previewCastTables(
        db,
        shop.id,
        selected.id,
        picked.map((c) => c.castId),
        now,
      )
    : [];
  const castFees = await listCastFees(db, shop.id, now);
  const editable = canEdit && editor?.status === "draft";
  const courseNames = new Map((editor?.courses ?? []).map((c) => [c.courseId, c.name]));
  const cardFeeBp = await getCardFeeBp(shop.id);
  const cf = settlementMessages[locale].cardFee;
  const okText = ok === "cardfee" ? cf.ok : flashText(locale, "ok", ok);
  const errText = err === "CARDFEE_INVALID" ? cf.err : flashText(locale, "err", err, courseNames);

  return (
    <AdminShell user={user} shop={shop} active="prices" locale={locale}>
      {canEdit && <Link href={`/admin/shops/${shop.id}/coupons`} className="text-accent underline">
        {locale === "ja" ? "クーポン管理" : "优惠券管理"}
      </Link>}
      <div lang={HTML_LANG[locale]} className="space-y-6">
        <header className="space-y-1">
          <h1 className="text-xl font-bold">{m.title}</h1>
          <p className="text-sm text-gray-600">{m.intro}</p>
          {!canEdit && <p className="text-sm text-amber-800">{m.readonly}</p>}
        </header>
        <Flash ok={okText} err={errText} />

        <section className="space-y-2">
          <h2 className="font-bold">{m.versions}</h2>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-gray-500">
                <th className="border p-2">{m.col.version}</th>
                <th className="border p-2">{m.col.status}</th>
                <th className="border p-2">{m.col.effective}</th>
                <th className="border p-2">{m.col.published}</th>
                <th className="border p-2 text-right">{m.col.quotes}</th>
                <th className="border p-2">{m.col.note}</th>
                <th className="border p-2" />
              </tr>
            </thead>
            <tbody>
              {books.map((b) => (
                <tr key={b.id} className={b.id === selected?.id ? "bg-amber-50" : ""}>
                  <td className="border p-2">v{b.version}</td>
                  <td className="border p-2 space-x-1">
                    <StatusBadge
                      label={m.status[b.status]}
                      tone={b.status === "draft" ? "amber" : b.status === "withdrawn" ? "gray" : "green"}
                    />
                    {b.isCurrent && <StatusBadge label={m.badgeCurrent} tone="blue" />}
                    {b.isScheduled && <StatusBadge label={m.badgeScheduled} tone="purple" />}
                  </td>
                  <td className="border p-2">{b.status === "draft" ? "—" : formatTokyo(b.effectiveFrom)}</td>
                  <td className="border p-2">{b.publishedAt ? `${formatTokyo(b.publishedAt)} ${b.publishedBy ?? ""}` : "—"}</td>
                  <td className="border p-2 text-right">{b.quoteCount}</td>
                  <td className="border p-2">{b.note ?? ""}</td>
                  <td className="border p-2 whitespace-nowrap">
                    <Link href={`/admin/shops/${shop.id}/prices?book=${b.id}`} className="text-accent underline">
                      {b.status === "draft" && canEdit ? m.openDraft : m.view}
                    </Link>
                    {b.isScheduled && b.quoteCount === 0 && canEdit && (
                      <form action={withdrawAction} className="mt-1 text-xs">
                        <input type="hidden" name="shopId" value={shop.id} />
                        <input type="hidden" name="bookId" value={b.id} />
                        <label className="mr-1">
                          <input type="checkbox" name="confirm" value="1" /> {m.withdrawConfirm}
                        </label>
                        <button className="rounded border px-2 py-0.5">{m.withdraw}</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {canEdit && !draft && (
            <form action={createDraftAction}>
              <input type="hidden" name="shopId" value={shop.id} />
              <button className="rounded bg-accent px-3 py-1.5 text-sm text-white">{m.newDraft}</button>
            </form>
          )}
        </section>

        {editor && (
          <section className="space-y-4">
            <h2 className="font-bold">
              {editable ? m.editorDraft(editor.version) : m.editorView(editor.version, m.status[editor.status])}
            </h2>
            <DraftForm shopId={shop.id} data={editor} editable={editable} locale={locale} />
            {editable && (
              <div className="flex flex-wrap items-start gap-6 rounded border p-3">
                <form action={publishAction} className="space-y-2 text-sm">
                  <input type="hidden" name="shopId" value={shop.id} />
                  <input type="hidden" name="bookId" value={editor.id} />
                  <label className="block">
                    {m.publishAt} <input type="datetime-local" name="effectiveFrom" className="rounded border px-2 py-1" />
                  </label>
                  <p className="text-xs text-gray-500">{m.publishHelp}</p>
                  <label className="block">
                    <input type="checkbox" name="confirm" value="1" /> {m.publishConfirm}
                  </label>
                  <button className="rounded bg-accent px-3 py-1.5 text-white">{m.publish}</button>
                </form>
                <form action={deleteDraftAction} className="text-sm">
                  <input type="hidden" name="shopId" value={shop.id} />
                  <input type="hidden" name="bookId" value={editor.id} />
                  <button className="rounded border border-red-300 px-3 py-1.5 text-red-700">{m.deleteDraft}</button>
                </form>
              </div>
            )}
          </section>
        )}

        {editor && (
          <section className="space-y-2">
            <h2 className="font-bold">{m.secPreview}</h2>
            <p className="text-xs text-gray-500">{m.previewHelp}</p>
            <form method="get" className="flex flex-wrap items-center gap-3 text-sm">
              <input type="hidden" name="book" value={editor.id} />
              <span className="text-gray-500">{m.previewPick}</span>
              {candidates.map((c) => (
                <label key={c.castId}>
                  <input
                    type="checkbox"
                    name="preview"
                    value={c.castId}
                    defaultChecked={picked.some((p) => p.castId === c.castId)}
                  />{" "}
                  {c.stageName}
                  {c.isOuen && <span className="ml-1 text-xs text-gray-500">（{m.ouen}）</span>}
                </label>
              ))}
              <button className="rounded border px-2 py-1">{m.previewApply}</button>
            </form>
            <div className="grid gap-4 md:grid-cols-3">
              {previews.map((table, i) => (
                <div key={picked[i].castId}>
                  <h3 className="mb-1 text-sm font-bold">{picked[i].stageName}</h3>
                  <CastPriceTable table={table} />
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-2" id="cast-fees">
          <h2 className="font-bold">{m.secCastFees}</h2>
          <p className="text-xs text-gray-500">{m.castFeesHelp}</p>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-gray-500">
                <th className="border p-2">{m.col.cast}</th>
                <th className="border p-2">{m.col.home}</th>
                <th className="border p-2 text-right">{m.col.current}</th>
                <th className="border p-2">{m.col.scheduled}</th>
                <th className="border p-2" />
              </tr>
            </thead>
            <tbody>
              {castFees.map((c) => (
                <tr key={c.castId}>
                  <td className="border p-2">
                    {c.stageName}
                    {c.isOuen && <span className="ml-1 text-xs text-gray-500">（{m.ouen}）</span>}
                  </td>
                  <td className="border p-2">{c.homeShopName}</td>
                  <td className="border p-2 text-right">{c.current ? money(c.current.amountYen) : m.none}</td>
                  <td className="border p-2">
                    {c.scheduled.length === 0
                      ? "—"
                      : c.scheduled.map((x) => `${formatTokyo(x.effectiveFrom)}〜 ${money(x.amountYen)}`).join(" / ")}
                  </td>
                  <td className="border p-2">
                    {canEditCastFee(user, { homeShopId: c.homeShopId, corporationId: c.corporationId }) && (
                      <div className="space-y-1 text-xs">
                        <Link href={`/admin/shops/${c.homeShopId}/casts/${c.castId}#individual-prices`} className="underline">
                          {m.castPricesLink}
                        </Link>
                        <form action={setCastFeeAction} className="flex flex-wrap items-center gap-1">
                          <input type="hidden" name="shopId" value={shop.id} />
                          <input type="hidden" name="bookId" value={selected?.id ?? ""} />
                          <input type="hidden" name="castId" value={c.castId} />
                          <input
                            name="amount"
                            inputMode="numeric"
                            required
                            className="w-20 rounded border px-1 py-0.5 text-right"
                            placeholder="円"
                          />
                          <input
                            type="datetime-local"
                            name="effectiveFrom"
                            required
                            aria-label={m.feeEffective}
                            className="rounded border px-1 py-0.5"
                          />
                          <button className="rounded border px-2 py-0.5">{m.setFee}</button>
                        </form>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="space-y-2" id="card-fee">
          <h2 className="font-bold">{cf.title}</h2>
          <p className="text-xs text-gray-500">{cf.help}</p>
          {canEdit ? (
            <form action={setCardFeeAction} className="flex flex-wrap items-center gap-2 text-sm">
              <input type="hidden" name="shopId" value={shop.id} />
              <label>
                {cf.label}
                <input
                  name="percent"
                  inputMode="decimal"
                  required
                  defaultValue={(cardFeeBp / 100).toFixed(2)}
                  className="ml-1 w-20 rounded border px-2 py-1 text-right"
                />
              </label>
              <button className="rounded border px-3 py-1">{cf.save}</button>
            </form>
          ) : (
            <p className="text-sm">
              {cf.label}: {(cardFeeBp / 100).toFixed(2)}
            </p>
          )}
        </section>
      </div>
    </AdminShell>
  );
}

function DraftForm({ shopId, data, editable, locale }: { shopId: string; data: EditorData; editable: boolean; locale: Locale }) {
  const m = priceMessages[locale];
  const extRows = [...data.extensions, ...(editable ? [null, null] : [])];
  const surRows = [...data.surcharges, ...(editable ? [null, null] : [])];
  return (
    <form action={saveDraftAction} className="space-y-5 text-sm">
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="bookId" value={data.id} />
      <fieldset disabled={!editable} className="space-y-2 rounded border p-3">
        <legend className="font-bold">{locale === "ja" ? "コースの人数倍率" : "套餐人数倍率"}</legend>
        <input type="hidden" name="party_rates" value="1" />
        <p>1 {locale === "ja" ? "名" : "人"} ×1</p>
        <p>{locale === "ja" ? "空欄の人数は予約できません。" : "留空的人数不可预约。"}</p>
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 19 }, (_, i) => i + 2)
            .filter((size) => editable || data.partyRates.some((rate) => rate.partySize === size))
            .map((size) => {
              const rate = data.partyRates.find((r) => r.partySize === size);
              return <label key={size}>{size} {locale === "ja" ? "名" : "人"} ×{" "}
                <input name={`party_${size}`} type="number" min="1" max="10" step="0.0001"
                  defaultValue={rate ? rate.multiplierBp / 10_000 : ""} className={inputCls} />
              </label>;
            })}
        </div>
      </fieldset>
      <fieldset disabled={!editable} className="space-y-5">
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block">
            {m.note}
            <input name="note" defaultValue={data.note ?? ""} className="block w-full rounded border px-2 py-1" />
          </label>
          <label className="block">
            {m.admission}
            <input name="admission" inputMode="numeric" defaultValue={data.admissionFeeYen} className={`block ${inputCls}`} />
          </label>
          <label className="block">
            {m.extraCostNote}
            <input name="extra" defaultValue={data.extraCostNote ?? ""} className="block w-full rounded border px-2 py-1" />
          </label>
        </div>

        <Table title={m.secCourses} cols={[m.col.sell, m.col.name, m.col.amount]}>
          {data.courses.map((c) => (
            <tr key={c.courseId}>
              <td className="border p-2 text-center">
                <input type="checkbox" name={`c_sell_${c.courseId}`} defaultChecked={c.amountYen !== null} aria-label={c.name} />
              </td>
              <td className="border p-2">
                {c.name}
                {!c.active && <span className="text-xs text-gray-500">{m.inactive}</span>}
              </td>
              <td className="border p-2">
                <input name={`c_amt_${c.courseId}`} inputMode="numeric" defaultValue={c.amountYen ?? ""} className={inputCls} />
              </td>
            </tr>
          ))}
        </Table>

        <Table title={m.secNominations} help={m.nominationsHelp} cols={[m.col.name, m.col.amount]}>
          {NOMINATION_CODES.map((code) => (
            <tr key={code}>
              <td className="border p-2">{m.nomination[code]}</td>
              <td className="border p-2">
                <input name={`n_${code}`} inputMode="numeric" defaultValue={data.nominations[code] ?? ""} className={inputCls} />
              </td>
            </tr>
          ))}
        </Table>

        <Table title={m.secOptions} cols={[m.col.sell, m.col.name, m.col.amount, m.includedFrom]}>
          {data.options.map((o) => (
            <tr key={o.optionId}>
              <td className="border p-2 text-center">
                <input type="checkbox" name={`o_sell_${o.optionId}`} defaultChecked={o.amountYen !== null} aria-label={o.name} />
              </td>
              <td className="border p-2">
                {o.name}
                {!o.active && <span className="text-xs text-gray-500">{m.inactive}</span>}
              </td>
              <td className="border p-2">
                <input name={`o_amt_${o.optionId}`} inputMode="numeric" defaultValue={o.amountYen ?? ""} className={inputCls} />
              </td>
              <td className="border p-2">
                <input
                  name={`o_inc_${o.optionId}`}
                  inputMode="numeric"
                  defaultValue={o.includedFromCourseMinutes ?? ""}
                  className={inputCls}
                />
              </td>
            </tr>
          ))}
        </Table>

        <Table title={m.secExtensions} help={editable ? m.addRowHint : undefined} cols={[m.col.minutes, m.col.amount]}>
          {extRows.map((e, i) => (
            <tr key={i}>
              <td className="border p-2">
                <input name="e_min" inputMode="numeric" defaultValue={e?.minutes ?? ""} className={inputCls} />
              </td>
              <td className="border p-2">
                <input name="e_amt" inputMode="numeric" defaultValue={e?.amountYen ?? ""} className={inputCls} />
              </td>
            </tr>
          ))}
        </Table>

        <Table
          title={m.secSurcharges}
          help={editable ? m.addRowHint : undefined}
          cols={[m.col.name, m.col.day, m.col.from, m.col.to, m.col.amount]}
        >
          {surRows.map((x, i) => (
            <tr key={i}>
              <td className="border p-2">
                <input name="s_label" defaultValue={x?.label ?? ""} className="w-32 rounded border px-2 py-1" />
              </td>
              <td className="border p-2">
                <select name="s_day" defaultValue={x?.dayKind ?? "all"} className="rounded border px-1 py-1">
                  <option value="all">{m.day.all}</option>
                  <option value="weekday">{m.day.weekday}</option>
                  <option value="weekend_holiday">{m.day.weekend_holiday}</option>
                </select>
              </td>
              <td className="border p-2">
                <input
                  name="s_from"
                  placeholder="24:00"
                  defaultValue={x ? formatHourLabel(x.fromMinute) : ""}
                  className="w-20 rounded border px-2 py-1"
                />
              </td>
              <td className="border p-2">
                <input
                  name="s_to"
                  placeholder="29:30"
                  defaultValue={x ? formatHourLabel(x.toMinute) : ""}
                  className="w-20 rounded border px-2 py-1"
                />
              </td>
              <td className="border p-2">
                <input name="s_amt" inputMode="numeric" defaultValue={x?.amountYen ?? ""} className={inputCls} />
              </td>
            </tr>
          ))}
        </Table>

        {data.areas.length > 0 && (
          <Table title={m.secAreas} cols={[m.col.sell, m.col.name, m.col.amount]}>
            {data.areas.map((a) => (
              <tr key={a.areaId}>
                <td className="border p-2 text-center">
                  <input type="checkbox" name={`a_sell_${a.areaId}`} defaultChecked={a.amountYen !== null} aria-label={a.name} />
                </td>
                <td className="border p-2">{a.name}</td>
                <td className="border p-2">
                  <input name={`a_amt_${a.areaId}`} inputMode="numeric" defaultValue={a.amountYen ?? ""} className={inputCls} />
                </td>
              </tr>
            ))}
          </Table>
        )}

        {editable && <button className="rounded bg-accent px-3 py-1.5 text-white">{m.save}</button>}
      </fieldset>
    </form>
  );
}

function Table({ title, help, cols, children }: { title: string; help?: string; cols: string[]; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 font-bold">{title}</h3>
      {help && <p className="mb-1 text-xs text-gray-500">{help}</p>}
      <table className="border-collapse">
        <thead>
          <tr className="text-left text-gray-500">
            {cols.map((c) => (
              <th key={c} className="border p-2 font-normal">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
