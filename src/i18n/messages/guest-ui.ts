import { defineMessages } from "../config";

/**
 * 客人端外观层文案（页框、底部操作条、加载/出错/404 页）。业务流程文案在 guest.ts。
 * zh 里不出现假名（・写作 ·）。
 */
export const guestUiMessages = defineMessages({
  ja: {
    tagline: "会員登録不要・24時間ネット予約",
    footerNav: "サイト内リンク",
    actionBar: { label: "クイックメニュー", call: "電話する", schedule: "空き時間から予約", reserveCast: "この子を予約" },
    timetableHint: "○の時間をタップすると、その時間に予約できる女の子が表示されます。",
    error: {
      title: "ページを表示できませんでした",
      body: "通信状況をご確認のうえ、もう一度お試しください。繰り返し表示される場合はお電話でお問い合わせください。",
      retry: "もう一度読み込む",
      home: "店舗一覧へ戻る",
    },
    notFound: {
      title: "ページが見つかりません",
      body: "掲載が終了したか、URLが変更された可能性があります。",
      home: "店舗一覧へ戻る",
    },
  },
  zh: {
    tagline: "免注册·网上随时预约",
    footerNav: "站内链接",
    actionBar: { label: "快捷菜单", call: "打电话", schedule: "按空闲时间预约", reserveCast: "预约她" },
    timetableHint: "点按带 ○ 的时间，即可查看该时间可预约的女孩。",
    error: {
      title: "页面无法显示",
      body: "请检查网络后重试。如反复出现，请致电店铺咨询。",
      retry: "重新加载",
      home: "返回店铺列表",
    },
    notFound: {
      title: "找不到该页面",
      body: "该内容可能已下架，或网址已变更。",
      home: "返回店铺列表",
    },
  },
});
