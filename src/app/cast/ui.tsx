import Link from "next/link";
import type { ReactNode } from "react";
import { SignedInBar } from "@/components/SignedInBar";
import type { SessionUser } from "@/server/authz";

/** 女孩端共通外框：登录条 + 页签（今日 / 出勤 / 報酬） + 操作结果提示 */
export function CastFrame({
  user,
  current,
  result,
  children,
}: {
  user: SessionUser;
  current: "today" | "schedule" | "earnings";
  result?: { ok?: string; err?: string };
  children: ReactNode;
}) {
  const tabs = [
    { key: "today", href: "/cast", label: "今日" },
    { key: "schedule", href: "/cast/schedule", label: "出勤" },
    { key: "earnings", href: "/cast/earnings", label: "報酬" },
  ] as const;
  return (
    <>
      <SignedInBar user={user} area="キャスト画面" />
      <nav className="sticky top-0 z-10 border-b bg-white">
        <ul className="mx-auto flex max-w-xl">
          {tabs.map((t) => (
            <li key={t.key} className="flex-1">
              <Link
                href={t.href}
                aria-current={current === t.key ? "page" : undefined}
                className={`block py-3 text-center text-sm ${
                  current === t.key ? "border-b-2 border-accent font-bold text-accent" : "text-gray-600"
                }`}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <main className="mx-auto w-full max-w-xl flex-1 space-y-6 px-4 py-5">
        <ResultBanner result={result} />
        {children}
      </main>
    </>
  );
}

const OK_MESSAGES: Record<string, string> = {
  paused: "予約受付を一時停止しました。新しい予約は入りません（入っている予約はそのままです）。",
  resumed: "予約受付を再開しました。",
  requested: "出勤申請を送りました。店長の確認後にお客様の画面に表示されます。",
  withdrawn: "申請を取り下げました。",
  resubmitted: "再申請しました。",
  cancel_requested: "取消申請を送りました。店長の承認をお待ちください。",
  responded: "応援出勤への回答を送りました。",
  declined: "辞退を店舗に伝えました。お客様への連絡はスタッフが行います。",
};

const ERR_MESSAGES: Record<string, string> = {
  bad_input: "入力内容を確認してください。",
  bad_date: "日付が正しくありません。",
  bad_time: "時刻は 18:00 / 26:30 のように入力してください（30時制）。",
  not_on_grid: "時刻は30分単位で入力してください。",
  end_before_start: "終了は開始より後にしてください。",
  too_short: "出勤は1時間以上で申請してください。",
  outside_hours: "その店舗の営業時間外です。",
  in_past: "過ぎた時間は申請できません。",
  too_far: "申請できるのは31日先までです。",
  unknown_shop: "店舗が見つかりません。",
  shift_overlap: "同じ時間帯に別の出勤（申請中を含む）があります。",
  travel_buffer_violated: "別店舗の出勤との間に移動時間が足りません。",
  cast_absent: "お休み・停止期間中のため申請できません。",
  cast_not_active: "現在このアカウントでは申請できません。店舗にご確認ください。",
  not_own_shift: "対象の出勤が見つかりません。",
  not_found: "対象が見つからないか、すでに状態が変わっています。",
  illegal_shift_transition: "この出勤は現在の状態では操作できません。",
  cancel_already_pending: "この出勤の取消申請はすでに審査中です。",
  bad_response: "回答の内容が正しくありません。",
  objection_needs_note: "異議を出すときは理由を入力してください。",
  not_own_booking: "対象の予約が見つかりません。",
  not_declinable: "この予約はすでに終了しているため辞退できません。",
  already_declined: "この予約はすでに辞退済みです。",
  bad_resume_time: "再開時刻は今より後にしてください。",
};

function ResultBanner({ result }: { result?: { ok?: string; err?: string } }) {
  if (result?.err) {
    return (
      <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
        {ERR_MESSAGES[result.err] ?? "操作できませんでした。時間をおいて再度お試しください。"}
      </p>
    );
  }
  if (result?.ok && OK_MESSAGES[result.ok]) {
    return (
      <p role="status" className="rounded border border-green-300 bg-green-50 p-3 text-sm text-green-800">
        {OK_MESSAGES[result.ok]}
      </p>
    );
  }
  return null;
}

/** searchParams から結果コードだけを取り出す（未知の値は無視） */
export function pickResult(sp: Record<string, string | string[] | undefined>): { ok?: string; err?: string } {
  const one = (v: string | string[] | undefined) => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : undefined);
  return { ok: one(sp.ok), err: one(sp.err) };
}

export function Badge({ tone, children }: { tone: "ouen" | "warn" | "muted" | "ok"; children: ReactNode }) {
  const cls = {
    ouen: "bg-sky-100 text-sky-800",
    warn: "bg-amber-100 text-amber-900",
    muted: "bg-gray-100 text-gray-600",
    ok: "bg-green-100 text-green-800",
  }[tone];
  return <span className={`ml-1 inline-block rounded px-1.5 py-0.5 text-xs ${cls}`}>{children}</span>;
}

export const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;
