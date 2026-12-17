import { defineMessages } from "../config";

/**
 * 客人端外观层文案（页框、底部操作条、加载/出错/404 页）。业务流程文案在 guest.ts。
 * zh 里不出现假名（・写作 ·）。
 */
export const guestUiMessages = defineMessages({
  ja: {
    tagline: "会員登録不要・ネット予約受付中",
    footerNav: "サイト内リンク",
    actionBar: { label: "クイックメニュー", call: "電話で空きを確認する", schedule: "空き時間から予約", reserveCast: "この子を予約する", reserveCastNamed: (name: string) => `${name}ちゃんを予約する` },
    timetableHint: "○の時間をタップすると、その時間に予約できる女の子が表示されます。",
    error: {
      title: "ページを表示できませんでした",
      body: "通信状況をご確認のうえ、もう一度お試しください。繰り返し表示される場合はお電話でお問い合わせください。",
      retry: "もう一度読み込む",
      home: "トップへ戻る",
    },
    notFound: {
      title: "ページが見つかりません",
      body: "掲載が終了したか、URLが変更された可能性があります。",
      home: "トップへ戻る",
    },
  },
});
