import { defineMessages } from "../config";

export const memberMessages = defineMessages({
  ja: {
    title: "マイページ", login: "会員ログイン", register: "会員登録", logout: "ログアウト",
    phone: "電話番号", password: "パスワード", name: "お名前", chain: "所属チェーン",
    loginFailed: "電話番号またはパスワードを確認してください。",
    registerFailed: "登録できませんでした。入力内容をご確認ください（パスワードは8〜128文字）。",
    smsUnavailable: "現在このチェーンではSMS認証を利用できないため、会員登録を受け付けていません。",
    bookings: "私の予約", noBookings: "登録された予約はありません。",
    claim: "過去の予約を登録", claimAction: "予約を登録する",
    bookingRef: "予約番号（確認番号を含む）", last4: "予約時の電話番号の下4桁",
    claimFailed: "予約を登録できませんでした。入力内容をご確認ください。",
    claimSuccess: "予約を登録しました。",
    points: "ポイント", balance: "利用可能ポイント", noPoints: "ポイント履歴はありません。",
    pointsUnavailable: "指定のポイントは利用できません。残高・利用単位・料金をご確認ください。",
    usePoints: "利用するポイント", pointUnit: "利用単位", expiry: "有効期限",
    heldPoints: "保有ポイント", pointMinimum: "{points} ptから使えます",
    pointsLoginHint: "会員はポイントも使えます", pointsLoginAction: "ログイン",
    entries: { earn: "付与", redeem: "利用", earn_reversal: "付与取消", redeem_return: "利用取消", expire: "失効" },
    favorites: "マイガール", noFavorites: "マイガールに登録した女の子はいません。",
    save: "マイガールに追加", unsave: "マイガールから削除", loginToSave: "ログインしてマイガールに追加",
  },
});

export const registrationMessages = defineMessages({
  ja: {
    progress: "登録の進み具合",
    steps: ["特典と規約", "電話番号", "基本情報", "確認画面", "登録完了"],
    free: "入会費・年会費無料",
    benefits: ["ポイントが貯まる・使える", "マイガールでお気に入りを管理", "会員限定の写メ日記を閲覧", "予約履歴の確認と過去の予約の登録", "対応完了した予約の口コミを投稿"],
    terms: "利用規約",
    privacy: "個人情報の取り扱い",
    termsText: "会員登録とメンバー機能の利用は無料です。予約のサービス料金は予約時にご確認ください。会員登録にはご自身の電話番号を使用し、パスワードはご自身で管理してください。予約の口コミは、対応完了後に投稿でき、審査を経て公開されます。",
    privacyText: "会員登録時に電話番号とお名前を取得し、アカウント管理や予約の確認・紐付けに使用します。パスワードはハッシュ化して保存します。会員ページで、アカウントに紐付いた予約履歴やポイント履歴を確認できます。",
    agree: "同意して登録へ進む",
    phoneHint: "ハイフンなしで入力してください。",
    phoneError: "日本の電話番号を入力してください。",
    passwordMode: "パスワード方式で登録します。",
    mixedChains: "パスワード方式で登録できるチェーンは次の画面で選べます。",
    noChains: "現在、会員登録を受け付けているチェーンはありません。",
    passwordHint: "8文字以上",
    next: "次へ",
    back: "戻る",
    submit: "登録する",
    edit: (step: string) => `${step}に戻る`,
  },
});
