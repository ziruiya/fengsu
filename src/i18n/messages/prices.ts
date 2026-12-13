import { defineMessages, type Locale } from "../config";

/**
 * 管理端「料金管理」画面（/admin/shops/[shopId]/prices）。
 * 服务端返回的问题码（invalid.* / incomplete.*）与 Server Action 回传的结果码也在这里翻译。
 */
export const priceMessages = defineMessages({
  ja: {
    title: "料金管理",
    intro: "料金は店舗ごとの料金表（版）で管理します。草稿を編集して発行すると、その版は凍結されます。値段を変えるときは新しい草稿を作って発行してください。",
    readonly: "閲覧のみ（料金の変更は店長・本部のみ）",
    versions: "版の履歴",
    col: {
      version: "版",
      status: "状態",
      effective: "適用開始",
      published: "発行",
      quotes: "使用件数",
      note: "メモ",
      sell: "販売",
      name: "名称",
      amount: "金額（円・税込）",
      minutes: "分",
      day: "曜日",
      from: "開始",
      to: "終了",
      cast: "キャスト",
      home: "所属店",
      current: "現在",
      scheduled: "予約中",
    },
    status: { draft: "草稿", published: "発行済み", withdrawn: "取り下げ" } as Record<string, string>,
    badgeCurrent: "適用中",
    badgeScheduled: "予約発行",
    newDraft: "最新版から草稿を作成",
    openDraft: "草稿を編集",
    view: "表示",
    withdraw: "予約発行を取り下げる",
    withdrawConfirm: "まだ適用されていないこの版を取り下げます。",
    editorDraft: (v: number) => `草稿 v${v} を編集`,
    editorView: (v: number, status: string) => `v${v}（${status}）`,
    save: "草稿を保存",
    deleteDraft: "草稿を削除",
    publish: "発行する",
    publishAt: "適用開始（空欄＝今すぐ）",
    publishConfirm: "発行後この版は変更できません。内容とプレビューを確認しました。",
    publishHelp: "既に発行済みの版より前の時刻は指定できません。予約発行を直したいときは先に取り下げてください。",
    note: "メモ（社内用）",
    admission: "入会金（初回のみ）",
    extraCostNote: "別途費用の表示（ホテル代など）",
    secCourses: "コース料金",
    secNominations: "指名料",
    nominationsHelp: "分類は計画書の既定（フリー／写真／ネット／本指名）。空欄の指名は受け付けません。フリーはマイナスでフリー割引。",
    nomination: { free: "フリー", photo: "写真指名", net: "ネット指名", main: "本指名" } as Record<string, string>,
    secOptions: "オプション",
    includedFrom: "この分数以上のコースは無料",
    secExtensions: "延長",
    secSurcharges: "時間帯料金（開始時刻で判定・30時間制）",
    secAreas: "交通費（派遣エリア）",
    inactive: "（停止中）",
    day: { all: "毎日", weekday: "平日", weekend_holiday: "土日祝" } as Record<string, string>,
    addRowHint: "空欄の行は無視されます。",
    secPreview: "プレビュー（キャストページと同じ計算）",
    previewHelp: "お客様向けキャストページと同じ計算式で、この版の料金を表示しています（受入検査⑨の手動確認用）。",
    previewPick: "表示するキャスト（最大3名）",
    previewApply: "表示",
    ouen: "応援",
    secCastFees: "特別指名料（キャストごと・全店共通）",
    castFeesHelp: "特別指名料は人に付く料金で、どの店舗に出勤しても同じです。変更できるのは所属店の店長と本部のみです。",
    setFee: "変更を予約",
    castPricesLink: "個別価格を編集",
    feeEffective: "適用開始",
    none: "なし",
    ok: {
      created: (v: string) => `草稿 v${v} を作成しました。`,
      saved: "草稿を保存しました。",
      deleted: "草稿を削除しました。",
      published: (v: string, at: string) => `v${v} を発行しました（適用開始 ${at}）。`,
      withdrawn: "予約発行を取り下げました。",
      fee: "特別指名料を登録しました。",
    },
    err: {
      NOT_FOUND: "対象が見つかりません。",
      NOT_DRAFT: "この版は草稿ではないため変更できません。",
      DRAFT_EXISTS: "既に草稿があります。その草稿を編集してください。",
      INVALID: "入力内容を確認してください：",
      INCOMPLETE: "発行できません：",
      EFFECTIVE_ORDER: "既に発行済みの版より前の適用開始は指定できません。",
      CANNOT_WITHDRAW: "既に適用が始まった版、または使用済みの版は取り下げできません。",
      FORBIDDEN: "この操作の権限がありません。",
      CONFIRM: "確認のチェックを入れてください。",
      UNKNOWN: "処理に失敗しました。もう一度お試しください。",
    } as Record<string, string>,
    problem: {
      "invalid.admission": "入会金",
      "invalid.party_rates": "人数倍率（2～20名、1～10倍）",
      "invalid.duplicate_course": "コースの重複",
      "invalid.course_amount": "コース金額",
      "invalid.duplicate_nomination": "指名の重複",
      "invalid.nomination_code": "指名の種類",
      "invalid.nomination_amount": "指名料",
      "invalid.duplicate_option": "オプションの重複",
      "invalid.option_amount": "オプション金額",
      "invalid.option_included": "無料になる分数",
      "invalid.duplicate_extension": "延長の分数が重複",
      "invalid.extension_minutes": "延長の分数",
      "invalid.extension_amount": "延長料金",
      "invalid.surcharge_label": "時間帯料金の名称",
      "invalid.surcharge_day": "時間帯料金の曜日",
      "invalid.surcharge_range": "時間帯（開始＜終了、30:00まで）",
      "invalid.surcharge_amount": "時間帯料金",
      "invalid.duplicate_area": "エリアの重複",
      "invalid.area_amount": "交通費",
      "invalid.foreign_item": "他店の項目は使えません",
      "invalid.cast_fee_amount": "特別指名料",
      "invalid.cast_fee_same_time": "同じ適用開始時刻の登録が既にあります",
      "invalid.number": "数値",
      "incomplete.no_course": "販売するコースがありません",
      "incomplete.free_nomination": "フリーの料金が未設定",
    } as Record<string, string>,
    unpricedCourse: (name: string) => `料金未設定のコース「${name}」`,
    sep: "、",
  },
});

/** 问题码 → 文案（"incomplete.course:<名称>" 带参数） */
export function problemText(locale: Locale, p: string, names: ReadonlyMap<string, string> = new Map()): string {
  const t = priceMessages[locale];
  if (p.startsWith("incomplete.course:")) {
    const id = p.slice("incomplete.course:".length);
    return t.unpricedCourse(names.get(id) ?? id);
  }
  return t.problem[p] ?? p;
}

/**
 * Server Action 回传的结果码（放在 ?ok= / ?err= 里，不放成句文案）→ 当前语言的提示。
 * ok: "created|2" "saved" "published|2|2026-12-13 10:00" …；err: "INVALID|invalid.number,invalid.x" …
 */
export function flashText(
  locale: Locale,
  kind: "ok" | "err",
  raw: string | undefined,
  names: ReadonlyMap<string, string> = new Map(),
): string | undefined {
  if (!raw) return undefined;
  const t = priceMessages[locale];
  const [code, ...args] = raw.split("|");
  if (kind === "ok") {
    switch (code) {
      case "created":
        return t.ok.created(args[0] ?? "");
      case "published":
        return t.ok.published(args[0] ?? "", args[1] ?? "");
      case "saved":
      case "deleted":
      case "withdrawn":
      case "fee":
        return t.ok[code];
      default:
        return undefined;
    }
  }
  const head = t.err[code] ?? t.err.UNKNOWN;
  const details = (args[0] ?? "").split(",").filter(Boolean).map((p) => problemText(locale, p, names));
  return details.length ? `${head}${details.join(t.sep)}` : head;
}
