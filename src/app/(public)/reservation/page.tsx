import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { listBookingsByTokens } from "@/server/guest/booking";
import { readGuestTokens } from "@/lib/guest-cookie";
import { privateRobots } from "@/lib/site";
import { LookupForm, OwnBooking } from "./LookupForms";

export const metadata: Metadata = { title: "ご予約の確認・キャンセル", robots: privateRobots };

/** 免登录查询/取消（计划书 §4、§10）：本机刚预约的直接列出；其他设备凭「予約番号＋電話番号下4桁」。 */
export default function ReservationPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">ご予約の確認・キャンセル</h1>
      <Suspense fallback={null}>
        <OwnBookings />
      </Suspense>
      <section className="space-y-2">
        <h2 className="font-bold">予約番号で照会</h2>
        <LookupForm />
      </section>
    </div>
  );
}

async function OwnBookings() {
  await connection();
  const views = await listBookingsByTokens(await readGuestTokens());
  if (views.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="font-bold">この端末でのご予約</h2>
      {views.map((v) => (
        <OwnBooking key={v.bookingRef} initial={v} />
      ))}
    </section>
  );
}
