"use server";

import { redirect } from "next/navigation";
import { requireSiteShop } from "@/lib/auth/session";
import { withTransaction } from "@/server/db";
import {
  createDraft,
  deleteDraft,
  PriceAdminError,
  publishDraft,
  saveDraft,
  setCastFee,
  withdrawBook,
} from "@/server/pricing/admin";
import { formatTokyo } from "@/lib/time/tokyo";
import { shopScope } from "@/server/admin/ledger";
import { parsePercentToBp, setCardFeeBp } from "@/server/settlement/payments";
import { withFlash } from "../flash";
import { notifyIndexNowSoon } from "@/server/indexnow";
import { parseDraftForm, parseLocalTokyo } from "./form";

const s = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v.trim() : "";
};

const pricesPath = (bookId?: string) => `/admin/prices${bookId ? `?book=${encodeURIComponent(bookId)}` : ""}`;

/** 回传给画面的是结果码（画面按当前语言翻译，见 src/i18n/messages/prices.ts 的 flashText） */
function describe(err: unknown): string {
  if (err instanceof PriceAdminError) {
    // DRAFT_EXISTS 的 details 是草稿 id，不是问题码
    const details = err.code === "DRAFT_EXISTS" ? [] : err.details;
    return details.length ? `${err.code}|${details.join(",")}` : err.code;
  }
  console.error("[prices] unexpected error", (err as Error)?.message);
  return "UNKNOWN";
}

/** 店铺价格簿的写操作：本店店长或总部（requireSiteShop 不满足即 404） */
async function editor() {
  return requireSiteShop(["manager", "hq"]);
}

export async function createDraftAction(): Promise<void> {
  const { user, shop } = await editor();
  let target: string;
  try {
    const d = await withTransaction((c) => createDraft(c, user.id, shop.id, new Date()));
    target = withFlash(pricesPath(d.id), "ok", `created|${d.version}`);
  } catch (err) {
    const existing = err instanceof PriceAdminError && err.code === "DRAFT_EXISTS" ? err.details[0] : undefined;
    target = withFlash(pricesPath(existing), "err", describe(err));
  }
  redirect(target);
}

export async function saveDraftAction(f: FormData): Promise<void> {
  const { user, shop } = await editor();
  const bookId = s(f, "bookId");
  const { input, problems } = parseDraftForm(f);
  let target: string;
  if (problems.length) {
    target = withFlash(pricesPath(bookId), "err", describe(new PriceAdminError("INVALID", problems)));
  } else {
    try {
      await withTransaction((c) => saveDraft(c, user.id, shop.id, bookId, input));
      target = withFlash(pricesPath(bookId), "ok", "saved");
    } catch (err) {
      target = withFlash(pricesPath(bookId), "err", describe(err));
    }
  }
  redirect(target);
}

export async function deleteDraftAction(f: FormData): Promise<void> {
  const { user, shop } = await editor();
  const bookId = s(f, "bookId");
  let target: string;
  try {
    await withTransaction((c) => deleteDraft(c, user.id, shop.id, bookId));
    target = withFlash(pricesPath(), "ok", "deleted");
  } catch (err) {
    target = withFlash(pricesPath(bookId), "err", describe(err));
  }
  redirect(target);
}

export async function publishAction(f: FormData): Promise<void> {
  const { user, shop } = await editor();
  const bookId = s(f, "bookId");
  let target: string;
  if (s(f, "confirm") !== "1") {
    target = withFlash(pricesPath(bookId), "err", "CONFIRM");
  } else {
    try {
      const now = new Date();
      const eff = parseLocalTokyo(s(f, "effectiveFrom")) ?? now;
      const r = await withTransaction((c) => publishDraft(c, user.id, shop.id, bookId, eff, now));
      // 料金公開を IndexNow へ通知（SEO A20）。失敗しても公開流程は止めない。
      notifyIndexNowSoon(["/", "/price"]);
      target = withFlash(pricesPath(bookId), "ok", `published|${r.version}|${formatTokyo(r.effectiveFrom)}`);
    } catch (err) {
      const bad = err instanceof Error && err.message === "bad datetime";
      target = withFlash(
        pricesPath(bookId),
        "err",
        describe(bad ? new PriceAdminError("INVALID", ["invalid.number"]) : err),
      );
    }
  }
  redirect(target);
}

export async function withdrawAction(f: FormData): Promise<void> {
  const { user, shop } = await editor();
  const bookId = s(f, "bookId");
  let target: string;
  if (s(f, "confirm") !== "1") {
    target = withFlash(pricesPath(bookId), "err", "CONFIRM");
  } else {
    try {
      await withTransaction((c) => withdrawBook(c, user.id, shop.id, bookId));
      target = withFlash(pricesPath(), "ok", "withdrawn");
    } catch (err) {
      target = withFlash(pricesPath(bookId), "err", describe(err));
    }
  }
  redirect(target);
}

/** 特別指名料：入口在本店画面，但权限按女孩的所属店判断（setCastFee 内部） */
export async function setCastFeeAction(f: FormData): Promise<void> {
  const { user } = await requireSiteShop();
  const back = pricesPath(s(f, "bookId") || undefined);
  let target: string;
  try {
    const now = new Date();
    const raw = s(f, "amount").replace(/[,円\s]/g, "");
    if (!/^\d+$/.test(raw)) throw new PriceAdminError("INVALID", ["invalid.cast_fee_amount"]);
    let eff: Date;
    try {
      eff = parseLocalTokyo(s(f, "effectiveFrom")) ?? now;
    } catch {
      throw new PriceAdminError("INVALID", ["invalid.number"]);
    }
    await withTransaction((c) => setCastFee(c, user, s(f, "castId"), Number(raw), eff, now));
    target = withFlash(back, "ok", "fee");
  } catch (err) {
    target = withFlash(back, "err", describe(err));
  }
  redirect(target);
}

/** 卡手续费率（店铺承担，日报估算用）。本店店长或总部。 */
export async function setCardFeeAction(f: FormData): Promise<void> {
  const { user, shop } = await editor();
  const bp = parsePercentToBp(s(f, "percent"));
  let target: string;
  if (bp === null || bp > 2000) {
    target = withFlash(pricesPath(), "err", "CARDFEE_INVALID");
  } else {
    await withTransaction((c) => setCardFeeBp(c, user, shopScope(shop), bp));
    target = withFlash(pricesPath(), "ok", "cardfee");
  }
  redirect(target);
}
