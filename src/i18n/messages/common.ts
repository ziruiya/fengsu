import { defineMessages } from "../config";
import type { Role } from "@/server/authz";

/** 三端共用的文案（登录条、角色名、语言切换、金额等）。各端自己的文案放在同目录的 <area>.ts。 */
export const commonMessages = defineMessages({
  ja: {
    logout: "ログアウト",
    loading: "読み込み中…",
    language: "言語",
    roles: { cast: "キャスト", staff: "店舗スタッフ", manager: "店長", hq: "本部", finance: "経理" } as Record<Role, string>,
    yen: (n: number) => `${n.toLocaleString("ja-JP")}円`,
    listSep: "・",
  },
});
