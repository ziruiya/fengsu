import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { getSiteShop } from "@/server/shops";
import { getLocale } from "@/i18n/server";
import { exportBacksCsv } from "@/server/settlement/backs";

/**
 * バック汇总 CSV 导出（只给 finance、只含本站，每次写审计）。POST + 同源校验。
 */
export async function POST(req: Request) {
  await connection();
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return new Response("Forbidden", { status: 403 });
  const user = await getCurrentUser();
  const shop = await getSiteShop();
  const form = await req.formData();
  const from = String(form.get("from") ?? "");
  const to = String(form.get("to") ?? "");
  const csv = user && shop && user.corporationId === shop.corporation_id
    ? await exportBacksCsv(user, shop.id, from, to, await getLocale())
    : null;
  if (csv === null) return new Response("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="backs_${from}_${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
