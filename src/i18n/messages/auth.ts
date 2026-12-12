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
  zh: {
    title: "登录",
    heading: "店员／女孩登录",
    lead: "用于管理端与女孩端。客人无需注册即可预约。",
    loginId: "登录 ID",
    password: "密码",
    submit: "登录",
    submitting: "登录中…",
    errors: {
      missing: "请输入登录 ID 和密码。",
      invalid: "登录 ID 或密码不正确。",
      locked: "登录失败次数过多，暂时（约 15 分钟）无法登录，请稍后再试。",
    },
  },
});

export type AuthMessages = (typeof authMessages)["ja"];
