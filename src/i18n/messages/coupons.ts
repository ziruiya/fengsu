export const couponMessages = {
  ja: {
    title: "クーポン", create: "クーポンを登録", issue: "コードを発行", claim: "受け取る",
    created: "クーポンを登録しました。", issued: "クーポンコードを発行しました。",
    unavailable: "入力、対象者、発行上限、有効期間を確認してください。",
    name: "クーポン名", type: "種類", discount: "割引額（円）", start: "有効開始（日本時間）",
    bannerExpiry: (date: string) => `${date}まで`,
    expiry: "有効期限（日本時間）", expiryDate: (date: string) => `有効期限：${date}まで`, total: "総発行上限", perPerson: "一人あたりの発行上限",
    stack: "他のクーポン・ポイントと併用可", declare: "申告制", publish: "店ページで公開して配布",
    scope: "法人内全店で利用可", shopOnly: "この店舗のみ", recipient: "会員の登録電話番号、またはお客様の予約番号",
    proof: "予約番号・PIN", last4: "電話番号の下4桁", credentials: "別の端末での予約情報で受け取る",
    held: "お持ちのクーポン", empty: "現在配布中のクーポンはありません。", schedule: "予約時間を選ぶ",
    cannotStack: "併用不可", loginHelp: "クーポンは、お電話でのご予約の際にご利用いただけます。お電話の際『クーポンを見た』とお伝えください。",
    phoneNote: "ご利用はお電話で『クーポンを見た』とお伝えください。",
    types: { fixed: "一律割引", newcomer: "新人割", web: "お電話割", immediate: "即ヒメ割", review: "口コミ割（次回用）" },
    exclusions: { main_nomination: "本指名除外", repeat_cast: "同じキャストの利用経験者を除外" },
  },
} as const;
