import Link from "next/link";
import { Suspense } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { addDays, businessDateOf, displayHourLabel, formatBusinessDateShort, fromBusinessMinutes, parseHourLabel } from "@/lib/time/tokyo";
import { yen } from "@/lib/format";
import { AdminShell, Flash, Loading, StatusBadge } from "@/components/admin/AdminShell";
import { getOrderCatalog } from "@/server/admin/catalog";
import { getBookingDetail, isUuid, shopScope } from "@/server/admin/ledger";
import { AdminError, previewQuote, describeAdminError, type QuoteDraft } from "@/server/admin/operations";
import { NOMINATION_CODES, PricingError, type NominationCode, type Quote } from "@/server/pricing/engine";
import { getPool } from "@/server/db";
import { readFlash } from "../../flash";
import { submitPhoneOrder, submitReschedule } from "./actions";

export const metadata = { title: "電話・来店受付" };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const many = (v: string | string[] | undefined) => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []);

export default function NewBookingPage(props: PageProps<"/admin/shops/[shopId]/bookings/new">) {
  return (
    <Suspense fallback={<Loading />}>
      <NewBookingContent {...props} />
    </Suspense>
  );
}

/**
 * 电话/现场受付（与网页同一台账、同一内核、同一计价引擎）。两步：
 *   ① 选日期・女孩・时间・コース等（GET 表单，可反复调整）→ 服务端算出报价与结束时刻
 *   ② 店员向客人复述 时间・コース・合计・取消规定，四项勾选后才可登记为「予約確定」
 * 带 ?reschedule=<预约id> 时是改期/改コース/改派模式：第②步改为「客人同意」。
 */
async function NewBookingContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/bookings/new">) {
  const { shopId } = await params;
  const { user, shop } = await requireShopAccess(shopId, ["staff", "manager"]);
  const { err, sp } = await readFlash(searchParams);
  const scope = shopScope(shop);
  const base = `/admin/shops/${shop.id}`;

  const rescheduleId = one(sp.reschedule);
  const original = rescheduleId && isUuid(rescheduleId) ? await getBookingDetail(user, scope, rescheduleId) : null;
  if (rescheduleId && (!original || !["hold_awaiting_call", "calling", "confirmed"].includes(original.status))) {
    return (
      <AdminShell user={user} shop={shop} active="new">
        <p className="text-sm">変更できる予約が見つかりません。</p>
      </AdminShell>
    );
  }

  const today = businessDateOf(new Date(), shop.day_cutoff_hour);
  const date = validDate(one(sp.date)) ?? (original ? businessDateOf(original.startsAt, shop.day_cutoff_hour) : today);
  const catalog = await getOrderCatalog(scope, date);

  // 表单当前值（改期模式下以原单为初值）
  const v = {
    cast: one(sp.cast) ?? original?.castId ?? "",
    start: one(sp.start) ?? (original ? displayHourLabel(original.startsAt, date) : ""),
    course: one(sp.course) ?? original?.quote.courseId ?? "",
    nom: (one(sp.nom) ?? original?.quote.nomination ?? "main") as NominationCode,
    opts: sp.course !== undefined ? many(sp.opt) : (original?.quote.optionIds ?? []),
    ext: Number(one(sp.ext) ?? original?.quote.extensionMinutes ?? 0),
    area: one(sp.area) ?? original?.quote.dispatchAreaId ?? "",
    first: sp.course !== undefined ? one(sp.first) === "1" : (original?.quote.firstVisit ?? false),
  };

  let draft: QuoteDraft | null = null;
  let q: Quote | null = null;
  let previewError: string | null = null;
  if (catalog && v.cast && v.start && v.course) {
    try {
      const minutes = parseHourLabel(v.start);
      if (!NOMINATION_CODES.includes(v.nom)) throw new Error("bad nomination");
      draft = {
        castId: v.cast,
        startsAt: fromBusinessMinutes(date, minutes),
        courseId: v.course,
        nomination: v.nom,
        optionIds: v.opts,
        extensionMinutes: Number.isFinite(v.ext) ? v.ext : 0,
        dispatchAreaId: v.area || null,
        firstVisit: v.first,
      };
      q = await previewQuote(getPool(), shop.id, draft);
    } catch (e) {
      draft = null;
      previewError =
        e instanceof PricingError
          ? describeAdminError(new AdminError({ code: "pricing", error: e.code }))
          : "時間は 0:00〜30:00 の形式で入力してください。";
    }
  }
  const endsAt = draft && q ? new Date(draft.startsAt.getTime() + (q.courseMinutes + draft.extensionMinutes) * 60_000) : null;
  const selectedCast = catalog?.casts.find((c) => c.castId === v.cast);
  const fitsFree =
    draft && endsAt && selectedCast
      ? selectedCast.free.some((f) => f.from.getTime() <= draft.startsAt.getTime() && f.to.getTime() >= endsAt.getTime())
      : null;

  return (
    <AdminShell user={user} shop={shop} active="new">
      <h1 className="text-xl font-bold">{original ? `予約 No.${original.bookingNo} の変更` : "電話・来店で受付"}</h1>
      {original && (
        <p className="text-sm text-gray-600">
          変更前：{formatBusinessDateShort(businessDateOf(original.startsAt, shop.day_cutoff_hour))}{" "}
          {displayHourLabel(original.startsAt, businessDateOf(original.startsAt, shop.day_cutoff_hour))}〜 {original.castName}・
          {original.summary}・{yen(original.totalYen)}。空きが取れない場合は元の予約がそのまま残ります。
        </p>
      )}
      <Flash err={err} />
      {!catalog ? (
        <p className="text-sm text-red-700">公開中の料金表がありません。料金画面で発行してください。</p>
      ) : (
        <>
          <form method="get" className="space-y-4 rounded border p-4">
            {original && <input type="hidden" name="reschedule" value={original.id} />}
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-sm">
                営業日
                <select name="date" defaultValue={date} className="ml-2 rounded border p-1">
                  {Array.from({ length: 8 }, (_, i) => addDays(today, i)).map((d) => (
                    <option key={d} value={d}>
                      {formatBusinessDateShort(d)}
                    </option>
                  ))}
                </select>
              </label>
              <button className="rounded border px-3 py-1 text-sm" type="submit">
                この日の出勤を表示
              </button>
            </div>

            <fieldset>
              <legend className="mb-1 text-sm font-bold">キャスト（{formatBusinessDateShort(date)} 当店出勤・空き）</legend>
              {catalog.casts.length === 0 ? (
                <p className="text-sm text-gray-500">この日の当店確定出勤はありません。</p>
              ) : (
                <ul className="grid gap-1 sm:grid-cols-2">
                  {catalog.casts.map((c) => (
                    <li key={c.castId}>
                      <label className="flex items-start gap-2 rounded border p-2 text-sm">
                        <input type="radio" name="cast" value={c.castId} defaultChecked={c.castId === v.cast} required />
                        <span>
                          <b>{c.stageName}</b> {c.isOuen && <StatusBadge label="応援" tone="blue" />}
                          <br />
                          <span className="text-xs text-gray-600">
                            出勤 {c.shifts.map((s) => `${displayHourLabel(s.from, date)}〜${displayHourLabel(s.to, date)}`).join(", ")}
                          </span>
                          <br />
                          <span className="text-xs text-green-800">
                            空き{" "}
                            {c.free.length === 0
                              ? "なし"
                              : c.free.map((f) => `${displayHourLabel(f.from, date)}〜${displayHourLabel(f.to, date)}`).join(", ")}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-1 text-xs text-gray-500">空きは他店の予約・移動時間・準備/整理時間を差し引いた目安です。最終判定は登録時に行います。</p>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                開始時刻（30時間表記）
                <input name="start" defaultValue={v.start} placeholder="例 21:30 / 25:00" className="mt-1 block w-full rounded border p-1" required pattern="\d{1,2}:\d{2}" />
              </label>
              <label className="text-sm">
                コース
                <select name="course" defaultValue={v.course} className="mt-1 block w-full rounded border p-1" required>
                  <option value="">選択</option>
                  {catalog.book.courses.map((c) => (
                    <option key={c.courseId} value={c.courseId}>
                      {c.name}（{c.minutes}分）{yen(c.amountYen)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                指名
                <select name="nom" defaultValue={v.nom} className="mt-1 block w-full rounded border p-1">
                  {catalog.nominations.map((n) => (
                    <option key={n.code} value={n.code}>
                      {n.label}（{yen(n.amountYen)}）
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                延長
                <select name="ext" defaultValue={String(v.ext)} className="mt-1 block w-full rounded border p-1">
                  <option value="0">なし</option>
                  {catalog.book.extensions.map((e) => (
                    <option key={e.minutes} value={e.minutes}>
                      {e.minutes}分 {yen(e.amountYen)}
                    </option>
                  ))}
                </select>
              </label>
              {shop.business_type === "dispatch" && catalog.book.areaFees.length > 0 && (
                <label className="text-sm">
                  派遣エリア
                  <select name="area" defaultValue={v.area} className="mt-1 block w-full rounded border p-1">
                    <option value="">選択</option>
                    {catalog.book.areaFees.map((a) => (
                      <option key={a.dispatchAreaId} value={a.dispatchAreaId}>
                        {a.name}（交通費 {yen(a.amountYen)}）
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="first" value="1" defaultChecked={v.first} />
                初回利用（入会金 {yen(catalog.book.admissionFeeYen)}）
              </label>
            </div>
            {catalog.book.options.length > 0 && (
              <fieldset>
                <legend className="mb-1 text-sm font-bold">オプション</legend>
                <div className="flex flex-wrap gap-3">
                  {catalog.book.options.map((o) => (
                    <label key={o.optionId} className="flex items-center gap-1 text-sm">
                      <input type="checkbox" name="opt" value={o.optionId} defaultChecked={v.opts.includes(o.optionId)} />
                      {o.name} {yen(o.amountYen)}
                      {o.includedFromCourseMinutes && <span className="text-xs text-gray-500">（{o.includedFromCourseMinutes}分以上無料）</span>}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <button className="rounded bg-gray-800 px-4 py-1.5 text-sm text-white" type="submit">
              料金を計算
            </button>
          </form>

          {previewError && <Flash err={previewError} />}

          {draft && q && endsAt && (
            <section className="space-y-3 rounded border-2 border-accent p-4">
              <h2 className="font-bold">内容の確認</h2>
              <p className="text-sm">
                {formatBusinessDateShort(date)} {displayHourLabel(draft.startsAt, date)}〜{displayHourLabel(endsAt, date)}・
                {selectedCast?.stageName ?? "（当日出勤なし）"}
                {fitsFree === false && <StatusBadge label="空き時間外の可能性" tone="red" />}
              </p>
              <table className="text-sm">
                <tbody>
                  {q.lines.map((l, i) => (
                    <tr key={i}>
                      <td className="pr-6">{l.label}</td>
                      <td className="text-right">{yen(l.amountYen)}</td>
                    </tr>
                  ))}
                  <tr className="border-t font-bold">
                    <td className="pr-6">合計（料金表 v{q.priceBookVersion}）</td>
                    <td className="text-right">{yen(q.totalYen)}</td>
                  </tr>
                </tbody>
              </table>
              {catalog.book.extraCostNote && <p className="text-xs text-gray-600">{catalog.book.extraCostNote}</p>}

              <form action={original ? submitReschedule : submitPhoneOrder} className="space-y-3">
                <input type="hidden" name="shopId" value={shop.id} />
                {original && <input type="hidden" name="bookingId" value={original.id} />}
                <input type="hidden" name="date" value={date} />
                <input type="hidden" name="cast" value={draft.castId} />
                <input type="hidden" name="start" value={v.start} />
                <input type="hidden" name="course" value={draft.courseId} />
                <input type="hidden" name="nom" value={draft.nomination} />
                {draft.optionIds.map((o) => (
                  <input key={o} type="hidden" name="opt" value={o} />
                ))}
                <input type="hidden" name="ext" value={draft.extensionMinutes} />
                <input type="hidden" name="area" value={draft.dispatchAreaId ?? ""} />
                <input type="hidden" name="first" value={draft.firstVisit ? "1" : ""} />
                <input type="hidden" name="expectedTotal" value={q.totalYen} />

                {original ? (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="consent" value="1" required />
                    お客様に変更後の時間・内容・合計 {yen(q.totalYen)} を伝え、同意を得た
                  </label>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="text-sm">
                        受付方法
                        <select name="channel" className="mt-1 block w-full rounded border p-1" defaultValue="phone">
                          <option value="phone">電話</option>
                          <option value="walk_in">来店</option>
                        </select>
                      </label>
                      <label className="text-sm">
                        電話番号（必須）
                        <input name="phone" inputMode="tel" autoComplete="off" required className="mt-1 block w-full rounded border p-1" />
                      </label>
                      <label className="text-sm">
                        お名前・ニックネーム
                        <input name="customerName" autoComplete="off" className="mt-1 block w-full rounded border p-1" />
                      </label>
                    </div>
                    <label className="block text-sm">
                      備考
                      <textarea name="note" rows={2} className="mt-1 block w-full rounded border p-1" />
                    </label>
                    <fieldset className="rounded bg-amber-50 p-3 text-sm">
                      <legend className="font-bold">復唱チェック（すべて伝えてから登録）</legend>
                      <label className="mr-4 inline-flex items-center gap-1">
                        <input type="checkbox" name="rb_time" value="1" required /> 日時
                      </label>
                      <label className="mr-4 inline-flex items-center gap-1">
                        <input type="checkbox" name="rb_course" value="1" required /> コース・オプション
                      </label>
                      <label className="mr-4 inline-flex items-center gap-1">
                        <input type="checkbox" name="rb_total" value="1" required /> 合計 {yen(q.totalYen)}
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <input type="checkbox" name="rb_cancel" value="1" required /> キャンセル規定
                      </label>
                    </fieldset>
                  </>
                )}
                <button className="rounded bg-accent px-4 py-2 text-sm font-bold text-white" type="submit">
                  {original ? "この内容に変更する" : "予約確定として登録"}
                </button>
                {original && (
                  <Link href={`${base}/bookings/${original.id}`} className="ml-4 text-sm underline">
                    やめる
                  </Link>
                )}
              </form>
            </section>
          )}
        </>
      )}
    </AdminShell>
  );
}

function validDate(v: string | undefined): string | null {
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}
