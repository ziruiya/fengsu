import { Suspense } from "react";
import { requireCast } from "@/lib/auth/session";
import { getMyShifts } from "@/server/shops";
import { addDays, businessDateOf, displayHourLabel, formatBusinessDateShort, fromBusinessMinutes } from "@/lib/time/tokyo";
import { SignedInBar } from "@/components/SignedInBar";

export const metadata = { title: "キャスト画面" };

export default function CastHome() {
  return (
    <Suspense fallback={<p className="p-4 text-sm">読み込み中…</p>}>
      <CastHomeContent />
    </Suspense>
  );
}

async function CastHomeContent() {
  const user = await requireCast();
  const today = businessDateOf(new Date());
  const shifts = await getMyShifts(
    user.castId,
    fromBusinessMinutes(today, 0),
    fromBusinessMinutes(addDays(today, 7), 0),
  );

  return (
    <>
      <SignedInBar user={user} area="キャスト画面" />
      <main className="mx-auto w-full max-w-xl flex-1 space-y-6 px-4 py-6">
        <section>
          <h1 className="mb-3 text-xl font-bold">わたしの出勤（7日）</h1>
          {shifts.length === 0 ? (
            <p className="text-sm">予定はありません。</p>
          ) : (
            <ul className="divide-y rounded border text-sm">
              {shifts.map((s, i) => {
                const date = businessDateOf(s.from, s.dayCutoffHour);
                return (
                  <li key={i} className="flex justify-between p-3">
                    <span>
                      {formatBusinessDateShort(date)} {displayHourLabel(s.from, date)}〜{displayHourLabel(s.to, date)}
                    </span>
                    <span className="text-gray-600">
                      {s.shopName}
                      {s.isOuen ? "・応援" : ""}
                      {s.status === "requested" ? "・申請中" : s.status === "frozen" ? "・休業で凍結" : ""}
                      {s.castResponse === "pending" ? "・要確認" : s.castResponse === "objected" ? "・異議あり" : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="rounded border border-dashed p-4 text-sm text-gray-500">
          出勤申請・受付一時停止・当日の予約タスク・報酬明細は今後のスレッドで追加します。
        </section>
      </main>
    </>
  );
}
