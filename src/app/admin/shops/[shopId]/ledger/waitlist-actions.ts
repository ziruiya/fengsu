"use server";

import { refresh } from "next/cache";
import { requireShopAccess } from "@/lib/auth/session";
import { isUuid, shopScope } from "@/server/admin/ledger";
import { handleWaitlistTask } from "@/server/guest/waitlist";

export type TaskState = { phone?: string; error?: boolean } | undefined;

export async function waitlistTaskAction(shopId: string, id: string, _prev: TaskState, data: FormData): Promise<TaskState> {
  const { user, shop } = await requireShopAccess(shopId, ["staff", "manager"]);
  const operation = data.get("operation");
  if (!isUuid(id) || (operation !== "reveal" && operation !== "contacted")) return { error: true };
  const result = await handleWaitlistTask(user, shopScope(shop), id, operation);
  if (!result) return { error: true };
  if (operation === "contacted") refresh();
  return result;
}
