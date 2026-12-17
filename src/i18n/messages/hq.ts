import { defineMessages } from "../config";

/**
 * 管理端 監査ログ（/admin/audit）・個人情報の保存期間（/admin/data）。単店化 B-2 で本部画面から移設。
 * 監査ログの操作名は既知のものだけ訳し、未知のものは英字コードのまま出す。
 */
export const hqMessages = defineMessages({
  ja: {
    area: "管理画面",
    back: "担当店舗",
    nav: { audit: "監査ログ", data: "個人情報の保存期間" },
    show: "表示",
    from: "開始",
    to: "終了",
    audit: {
      title: "監査ログ",
      intro: "電話番号の表示、出力、審査、料金変更などの記録です。個人情報そのものは記録していません。",
      action: "操作",
      allActions: "すべて",
      shop: "店舗",
      allShops: "すべて",
      actor: "操作者",
      allActors: "すべて",
      target: "対象ID",
      invalid: "期間が正しくありません。",
      empty: "該当する記録はありません。",
      col: { at: "日時", action: "操作", actor: "操作者", shop: "店舗", target: "対象", detail: "内容" },
      system: "システム",
      older: "さらに古い記録 →",
      newest: "最新に戻る",
      actions: {
        "booking.phone_reveal": "電話番号の表示",
        "booking.safety_check": "安否確認の記録",
        "content.approve": "掲載審査：承認",
        "content.reject": "掲載審査：差し戻し",
        "content.take_down": "掲載の取り下げ",
        "content.withdraw_consent": "本人による掲載同意の撤回",
        "retention.run": "保存期間の定期処理",
        "retention.policy_update": "保存期間の変更",
      } as Record<string, string>,
    },
    data: {
      title: "個人情報の保存期間",
      intro:
        "期間を過ぎた予約は、お客様の電話番号・名前・備考と予約照会用の番号を消去します（予約の日時・店舗・キャスト・料金・精算は残ります）。処理は毎日自動で行われます。",
      guestPii: "お客様情報（予約終了後の日数）",
      auditLog: "監査ログ（日数）",
      lookupFailure: "予約照会の失敗記録（日数）",
      range: (lo: number, hi: number) => `${lo}〜${hi}日`,
      save: "保存（記録されます）",
      readonly: "変更は本部のみ。",
      updatedAt: "最終更新",
      default: "初期値のまま",
      ok: "保存しました。",
      err: { forbidden: "権限がありません。", out_of_range: "範囲外の値があります。" } as Record<string, string>,
      lastRun: "直近の定期処理",
      notRun: "まだ実行されていません。",
      lastRunSummary: (n: number) => `匿名化 ${n}件`,
    },
  },
});
