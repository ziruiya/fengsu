import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { requireShopAccess } from "@/lib/auth/session";
import { businessDateOf, displayHourLabel, formatBusinessDateShort, formatTokyo } from "@/lib/time/tokyo";
import { yen } from "@/lib/format";
import { AdminShell, Flash, Loading, StatusBadge, statusTone } from "@/components/admin/AdminShell";
import { RevealPhone } from "@/components/admin/RevealPhone";
import { canAccessShop } from "@/server/authz";
import {
  CALL_RESULT_LABELS,
  CHANNEL_LABELS,
  PAYMENT_STATE_LABELS,
  STATUS_LABELS,
  getBookingDetail,
  shopScope,
  type BookingDetail,
} from "@/server/admin/ledger";
import { readFlash } from "../../flash";
import {
  ackAlertAction,
  claimAction,
  completeAction,
  confirmAction,
  dispatchAction,
  logCallAction,
  paymentAction,
  releaseAction,
  revealPhoneAction,
  safetyAction,
  startServiceAction,
  terminateAction,
} from "./actions";

export const metadata = { title: "予約詳細" };

export default function BookingPage(props: PageProps<"/admin/shops/[shopId]/bookings/[bookingId]">) {
  return (
    <Suspense fallback={<Loading />}>
      <BookingContent {...props} />
    </Suspense>
  );
}

async function BookingContent({ params, searchParams }: PageProps<"/admin/shops/[shopId]/bookings/[bookingId]">) {
  const { shopId, bookingId } = await params;
  const { user, shop } = await requireShopAccess(shopId);
  const { ok, err } = await readFlash(searchParams);
  const b = await getBookingDetail(user, shopScope(shop), bookingId);
  // 别店的单与不存在的单一样：404（验收⑧）
  if (!b) notFound();
  const canOperate = canAccessShop(user, { id: shop.id, corporationId: shop.corporation_id }, ["staff", "manager"]);
  const isManager = canAccessShop(user, { id: shop.id, corporationId: shop.corporation_id }, ["manager"]);
  const date = businessDateOf(b.startsAt, shop.day_cutoff_hour);
  const hidden = (
    <>
      <input type="hidden" name="shopId" value={shop.id} />
      <input type="hidden" name="bookingId" value={b.id} />
    </>
  );
  const base = `/admin/shops/${shop.id}`;

  return (
    <AdminShell user={user} shop={shop} active="ledger">
      <p className="text-sm">
        <Link href={`${base}/ledger`} className="underline">
          ← 予約台帳
        </Link>
      </p>
      <Flash ok={ok} err={err} />
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold">予約 No.{b.bookingNo}</h1>
        <StatusBadge label={STATUS_LABELS[b.status]} tone={statusTone(b.status)} />
        <StatusBadge label={CHANNEL_LABELS[b.channel]} tone="gray" />
        {b.isOuen && <StatusBadge label={`応援（所属：${b.homeShopName}）`} tone="blue" />}
      </header>

      {b.status === "expired_store_unhandled" && isManager && !b.alertAcked && (
        <form action={ackAlertAction} className="rounded border border-red-300 bg-red-50 p-3 text-sm">
          {hidden}
          <b>店舗未対応で期限切れ</b>（発信記録なし＝店員の未発信）。お客様の信用には影響しません。
          <input name="note" placeholder="対応メモ（任意）" className="mx-2 rounded border p-1" />
          <button className="rounded border border-red-400 px-2 py-0.5">確認済みにする</button>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="予約内容">
          <dl className="grid grid-cols-[6rem_1fr] gap-y-1 text-sm">
            <dt className="text-gray-500">日時</dt>
            <dd>
              {formatBusinessDateShort(date)} {displayHourLabel(b.startsAt, date)}〜{displayHourLabel(b.endsAt, date)}
              {b.actualEndAt && <span className="ml-2 text-xs">（実終了 {displayHourLabel(b.actualEndAt, date)}）</span>}
            </dd>
            <dt className="text-gray-500">キャスト</dt>
            <dd>{b.castName}</dd>
            {b.dispatchAreaName && (
              <>
                <dt className="text-gray-500">エリア</dt>
                <dd>{b.dispatchAreaName}</dd>
              </>
            )}
            {b.holdExpiresAt && ["hold_awaiting_call", "calling"].includes(b.status) && (
              <>
                <dt className="text-gray-500">確認期限</dt>
                <dd className="font-bold text-red-700">{formatTokyo(b.holdExpiresAt)}</dd>
              </>
            )}
            <dt className="text-gray-500">担当</dt>
            <dd>{b.claimedByName ?? "-"}</dd>
            {b.confirmedAt && (
              <>
                <dt className="text-gray-500">確定</dt>
                <dd>
                  {b.confirmedByName}・{formatTokyo(b.confirmedAt)}
                </dd>
              </>
            )}
            {b.dispatchedAt && (
              <>
                <dt className="text-gray-500">派遣</dt>
                <dd>
                  {b.dispatchedByName}・{formatTokyo(b.dispatchedAt)}
                </dd>
              </>
            )}
          </dl>
        </Card>

        <Card title="お客様">
          <div className="space-y-2 text-sm">
            <RevealPhone masked={b.phoneMasked} shopId={shop.id} bookingId={b.id} action={revealPhoneAction} />
            <p>お名前：{b.customerName ?? "-"}</p>
            <p className="whitespace-pre-wrap">備考：{b.customerNote ?? "-"}</p>
            {b.phoneReveals.length > 0 && (
              <details className="text-xs text-gray-600">
                <summary>番号表示の記録（{b.phoneReveals.length}件）</summary>
                <ul>
                  {b.phoneReveals.map((r, i) => (
                    <li key={i}>
                      {formatTokyo(r.at)} {r.actorName ?? "-"}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </Card>

        <Card title={`料金（料金表 v${b.quote.priceBookVersion} の固定額）`}>
          <table className="w-full text-sm">
            <tbody>
              {b.quote.lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.label}</td>
                  <td className="text-right">{yen(l.amountYen)}</td>
                </tr>
              ))}
              <tr className="border-t font-bold">
                <td>合計</td>
                <td className="text-right">{yen(b.totalYen)}</td>
              </tr>
            </tbody>
          </table>
        </Card>

        <Card title={`精算：${PAYMENT_STATE_LABELS[b.paymentState]}（入金計 ${yen(b.netReceivedYen)}）`}>
          {b.payments.length === 0 ? (
            <p className="text-sm text-gray-500">入金記録なし</p>
          ) : (
            <ul className="text-sm">
              {b.payments.map((p) => (
                <li key={p.id}>
                  {formatTokyo(p.recordedAt)} {p.kind === "refund" ? "返金" : "入金"} {METHOD_LABELS[p.method]}{" "}
                  {p.kind === "refund" ? "−" : ""}
                  {yen(p.amountYen)}・{p.recordedByName}
                  {p.note && <span className="text-xs text-gray-600">（{p.note}）</span>}
                </li>
              ))}
            </ul>
          )}
          {canOperate && ["in_service", "completed"].includes(b.status) && (
            <form action={paymentAction} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
              {hidden}
              <select name="kind" className="rounded border p-1">
                <option value="receive">入金</option>
                <option value="refund">返金</option>
              </select>
              <select name="method" className="rounded border p-1">
                <option value="cash">現金</option>
                <option value="card">カード</option>
                <option value="other">その他</option>
              </select>
              <input
                name="amount"
                type="number"
                min={1}
                step={1}
                defaultValue={Math.max(b.totalYen - b.netReceivedYen, 0) || undefined}
                className="w-28 rounded border p-1"
                required
              />
              <input name="note" placeholder="メモ（返金・差額は必須）" className="rounded border p-1" />
              <button className="rounded bg-gray-800 px-3 py-1 text-white">記録</button>
            </form>
          )}
          <p className="mt-2 text-xs text-gray-500">入金記録は修正・削除できません。誤りは返金で訂正します。</p>
        </Card>
      </div>

      {canOperate && <Operations b={b} hidden={hidden} date={date} base={base} />}

      <div className="grid gap-4 md:grid-cols-2">
        <Card title={`発信記録（${b.attempts.length}件）`}>
          {b.attempts.length === 0 ? (
            <p className="text-sm text-gray-500">なし</p>
          ) : (
            <ul className="text-sm">
              {b.attempts.map((a) => (
                <li key={a.id}>
                  {formatTokyo(a.calledAt)} {CALL_RESULT_LABELS[a.result]}・{a.staffName}
                  {a.nextContactAt && <span className="text-xs">（次回 {formatTokyo(a.nextContactAt)}）</span>}
                  {a.note && <span className="text-xs text-gray-600">「{a.note}」</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="状態の履歴">
          <ul className="text-sm">
            {b.events.map((e) => (
              <li key={e.id}>
                {formatTokyo(e.at)}{" "}
                {e.kind === "status"
                  ? `${e.fromStatus ? STATUS_LABELS[e.fromStatus] : "受付"} → ${e.toStatus ? STATUS_LABELS[e.toStatus] : ""}`
                  : e.kind === "reschedule"
                    ? "内容変更"
                    : `メモ：${String(e.detail.reason ?? "")}`}
                <span className="ml-1 text-xs text-gray-500">
                  {e.actorName ?? ACTOR_LABELS[e.actorRole] ?? e.actorRole}・{SOURCE_LABELS[e.source] ?? e.source}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </AdminShell>
  );
}

const METHOD_LABELS = { cash: "現金", card: "カード", other: "その他" } as const;
const ACTOR_LABELS: Record<string, string> = { guest: "お客様", system: "システム", staff: "スタッフ" };
const SOURCE_LABELS: Record<string, string> = { web: "ネット", phone: "電話", walk_in: "来店", system: "自動" };

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded border p-4">
      <h2 className="mb-2 font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Operations({ b, hidden, date, base }: { b: BookingDetail; hidden: ReactNode; date: string; base: string }) {
  const holdLike = b.status === "hold_awaiting_call" || b.status === "calling";
  return (
    <section className="space-y-4 rounded border-2 border-gray-300 p-4">
      <h2 className="font-bold">操作</h2>

      {b.status === "hold_awaiting_call" && (
        <form action={claimAction}>
          {hidden}
          <button className="rounded bg-accent px-4 py-2 text-sm font-bold text-white">担当になって発信する</button>
        </form>
      )}

      {holdLike && (
        <form action={logCallAction} className="flex flex-wrap items-end gap-2 text-sm">
          {hidden}
          <label>
            発信結果
            <select name="result" className="ml-1 rounded border p-1" required>
              {Object.entries(CALL_RESULT_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            次回連絡
            <input
              type="datetime-local"
              name="nextContactAt"
              className="ml-1 rounded border p-1"
              defaultValue={b.secondCallDueAt ? toLocalInput(b.secondCallDueAt) : undefined}
            />
          </label>
          <input name="note" placeholder="メモ" className="rounded border p-1" />
          <button className="rounded bg-gray-800 px-3 py-1 text-white">発信を記録</button>
        </form>
      )}

      {b.status === "calling" && (
        <form action={confirmAction} className="space-y-2 rounded bg-green-50 p-3 text-sm">
          {hidden}
          <p className="font-bold">接続できたら、次の4点を復唱してから確定</p>
          <label className="mr-4 inline-flex items-center gap-1">
            <input type="checkbox" name="rb_time" value="1" required /> 日時
          </label>
          <label className="mr-4 inline-flex items-center gap-1">
            <input type="checkbox" name="rb_course" value="1" required /> コース・オプション
          </label>
          <label className="mr-4 inline-flex items-center gap-1">
            <input type="checkbox" name="rb_total" value="1" required /> 合計 {yen(b.totalYen)}
          </label>
          <label className="mr-4 inline-flex items-center gap-1">
            <input type="checkbox" name="rb_cancel" value="1" required /> キャンセル規定
          </label>
          <div>
            <button className="rounded bg-green-700 px-4 py-2 font-bold text-white">予約を確定する</button>
          </div>
        </form>
      )}

      {b.status === "calling" && (
        <form action={releaseAction}>
          {hidden}
          <button className="text-sm underline">担当を外す（他のスタッフに任せる）</button>
        </form>
      )}

      {b.status === "confirmed" && (
        <form action={dispatchAction}>
          {hidden}
          <button className="rounded bg-sky-700 px-4 py-2 text-sm font-bold text-white">派遣する</button>
        </form>
      )}

      {b.status === "dispatched" && (
        <form action={startServiceAction}>
          {hidden}
          <button className="rounded bg-sky-700 px-4 py-2 text-sm font-bold text-white">対応開始</button>
        </form>
      )}

      {b.status === "in_service" && (
        <form action={completeAction} className="flex flex-wrap items-end gap-2 text-sm">
          {hidden}
          <input type="hidden" name="date" value={date} />
          <label>
            実際の終了時刻（空欄＝今）
            <input name="actualEnd" placeholder="例 23:40" pattern="\d{1,2}:\d{2}" className="ml-1 w-24 rounded border p-1" />
          </label>
          <button className="rounded bg-sky-700 px-4 py-1.5 font-bold text-white">対応完了</button>
        </form>
      )}

      {(b.status === "dispatched" || b.status === "in_service") && (
        <form action={safetyAction} className="flex flex-wrap items-end gap-2 text-sm">
          {hidden}
          <input name="note" placeholder="状況（例：終了予定を過ぎて連絡なし）" className="w-72 rounded border p-1" />
          <button className="rounded border border-red-400 px-3 py-1 text-red-700">安全確認を記録</button>
          <span className="text-xs text-gray-500">枠は自動で解放されません。</span>
        </form>
      )}

      {(holdLike || b.status === "confirmed") && (
        <p className="text-sm">
          <Link href={`${base}/bookings/new?reschedule=${b.id}`} className="underline">
            時間・コース・キャストを変更（お客様の同意が必要）
          </Link>
        </p>
      )}

      {(holdLike || b.status === "confirmed") && (
        <form action={terminateAction} className="flex flex-wrap items-end gap-2 border-t pt-3 text-sm">
          {hidden}
          <select name="to" className="rounded border p-1" required>
            {holdLike && <option value="invalid_number">番号不備</option>}
            <option value="cancelled_by_customer">お客様取消</option>
            <option value="cancelled_by_store">店舗取消（理由必須）</option>
            {holdLike && <option value="rejected">受付不可（理由必須）</option>}
            {b.status === "confirmed" && <option value="no_show">無断キャンセル（確認済みのみ・理由必須）</option>}
          </select>
          <input name="reason" placeholder="理由" className="w-64 rounded border p-1" />
          <button className="rounded border border-gray-500 px-3 py-1">予約を終了する</button>
        </form>
      )}
    </section>
  );
}

/** datetime-local 用（東京時間） */
function toLocalInput(d: Date): string {
  return formatTokyo(d).replace(" ", "T");
}
