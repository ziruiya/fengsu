import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { listBookingsByTokens } from "@/server/guest/booking";
import { readGuestTokens } from "@/lib/guest-cookie";
import { privateRobots } from "@/lib/site";
import { formatSlotLabel } from "@/lib/guest-booking";

export const metadata: Metadata = { title: "仮予約を受け付けました", robots: privateRobots };

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;

/** 提交后的仮予約受理页：凭本机 cookie 里最新的凭证显示（计划书 §5.1 ⑤ 提交后显示项） */
export default function CompletePage() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">読み込み中…</p>}>
      <Complete />
    </Suspense>
  );
}

async function Complete() {
  await connection();
  const [latest] = await listBookingsByTokens((await readGuestTokens()).slice(0, 1));
  if (!latest) {
    return (
      <p className="text-sm">
        表示できるご予約がありません。
        <Link href="/reservation" className="text-accent underline">
          予約番号で照会する
        </Link>
      </p>
    );
  }
  const v = latest;
  return (
    <div className="space-y-4" data-booking-done>
      <h1 className="text-xl font-bold">仮予約を受け付けました</h1>
      <div className="rounded border-2 border-accent p-4 text-sm">
        <p className="text-gray-600">予約番号</p>
        <p className="text-2xl font-bold tracking-wider" data-booking-ref>
          {v.bookingRef}
        </p>
        <p className="mt-1 text-xs text-gray-500">照会・キャンセルには予約番号と電話番号の下4桁が必要です。控えておいてください。</p>
      </div>
      <dl className="grid grid-cols-[7em_1fr] gap-y-1 text-sm">
        <dt className="text-gray-500">状態</dt>
        <dd>{v.statusLabel}</dd>
        <dt className="text-gray-500">ご予約</dt>
        <dd>
          {formatSlotLabel(v.startsAt, v.shop.dayCutoffHour)}〜／{v.shop.name}／{v.castName ?? "フリー（おまかせ）"}
        </dd>
        <dt className="text-gray-500">合計（税込）</dt>
        <dd>{yen(v.totalYen)}</dd>
        {v.holdExpiresAt && (
          <>
            <dt className="text-gray-500">確認期限</dt>
            <dd>{formatSlotLabel(v.holdExpiresAt, v.shop.dayCutoffHour)} まで</dd>
          </>
        )}
        <dt className="text-gray-500">お店の電話</dt>
        <dd>{v.shop.phone}</dd>
      </dl>
      <div className="rounded bg-gray-50 p-3 text-xs leading-relaxed">
        まだ予約は確定していません。<strong>{v.shop.phone}</strong> からご予約確認のお電話をしますので、出られるようにお待ちください。
        確認期限までにお電話がつながらない場合、仮予約は自動的に無効になります。
      </div>
      <p className="text-sm">
        <Link href="/reservation" className="text-accent underline">
          ご予約の確認・キャンセルはこちら（会員登録不要）
        </Link>
      </p>
    </div>
  );
}
