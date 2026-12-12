import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { exportInterShopReportCsv } from "@/server/dispatch/inter-shop-report";

/**
 * 店间分账 CSV 导出（只给 finance，每次写审计）。用 POST：防止预取/爬虫的 GET 误触发导出与审计。
 * Server Action 的 Origin 校验不覆盖 Route Handler，这里自己核对同源。
 */
export async function POST(req: Request) {
  await connection();
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return new Response("Forbidden", { status: 403 });
  const user = await getCurrentUser();
  const form = await req.formData();
  const from = String(form.get("from") ?? "");
  const to = String(form.get("to") ?? "");
  const csv = user ? await exportInterShopReportCsv(user, from, to) : null;
  if (csv === null) return new Response("Not Found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="inter-shop_${from}_${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
