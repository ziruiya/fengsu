import { defineMessages } from "../config";

/** 登录页（店员・女孩共用） */
export const authMessages = defineMessages({
  ja: {
    title: "ログイン",
    heading: "スタッフ・キャスト ログイン",
    lead: "管理画面・キャスト画面用。お客様は会員登録なしで予約できます。",
    loginId: "ログインID",
    password: "パスワード",
    submit: "ログイン",
    submitting: "ログイン中…",
    errors: {
      missing: "ログインIDとパスワードを入力してください。",
      invalid: "ログインIDまたはパスワードが違います。",
      locked: "ログインの失敗が続いたため、しばらく（15分ほど）ログインできません。時間をおいてお試しください。",
    },
  },
});

export type AuthMessages = (typeof authMessages)["ja"];
