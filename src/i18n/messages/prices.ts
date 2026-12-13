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
  zh: {
    title: "价格管理",
    intro: "价格按店铺的价格表（版本）管理。编辑草稿并发布后，该版本即冻结。改价请新建草稿再发布。",
    readonly: "只读（只有店长、总部可以改价）",
    versions: "版本历史",
    col: {
      version: "版本",
      status: "状态",
      effective: "生效时间",
      published: "发布",
      quotes: "使用次数",
      note: "备注",
      sell: "销售",
      name: "名称",
      amount: "金额（日元，含税）",
      minutes: "分钟",
      day: "日期类型",
      from: "开始",
      to: "结束",
      cast: "女孩",
      home: "所属店",
      current: "当前",
      scheduled: "预约中",
    },
    status: { draft: "草稿", published: "已发布", withdrawn: "已撤回" },
    badgeCurrent: "生效中",
    badgeScheduled: "预约生效",
    newDraft: "以最新版本新建草稿",
    openDraft: "编辑草稿",
    view: "查看",
    withdraw: "撤回预约发布",
    withdrawConfirm: "撤回这个尚未生效的版本。",
    editorDraft: (v: number) => `编辑草稿 v${v}`,
    editorView: (v: number, status: string) => `v${v}（${status}）`,
    save: "保存草稿",
    deleteDraft: "删除草稿",
    publish: "发布",
    publishAt: "生效时间（留空＝立即）",
    publishConfirm: "发布后本版本不可修改。我已核对内容与预览。",
    publishHelp: "不能早于已发布版本的生效时间。要修改预约发布的版本，请先撤回。",
    note: "备注（内部）",
    admission: "入会费（仅首次）",
    extraCostNote: "另付费用说明（酒店费等）",
    secCourses: "套餐价格",
    secNominations: "指名费",
    nominationsHelp: "分类按计划书默认（不指名／照片指名／网络指名／本指名）。留空的指名不接受。不指名填负数即为不指名折扣。",
    nomination: { free: "不指名", photo: "照片指名", net: "网络指名", main: "本指名" },
    secOptions: "选项",
    includedFrom: "该分钟数以上的套餐免费",
    secExtensions: "延长",
    secSurcharges: "时间段加价（按开始时间判定，30 小时制）",
    secAreas: "交通费（派遣区域）",
    inactive: "（已停用）",
    day: { all: "每天", weekday: "平日", weekend_holiday: "周末节假日" },
    addRowHint: "空行会被忽略。",
    secPreview: "预览（与女孩页同一算法）",
    previewHelp: "用与客人端女孩页相同的计算方式显示本版本的价格（验收⑨人工核对用）。",
    previewPick: "预览的女孩（最多 3 名）",
    previewApply: "显示",
    ouen: "应援",
    secCastFees: "特别指名费（按人，全店通用）",
    castFeesHelp: "特别指名费跟人走，在哪家店出勤都一样。只有所属店店长和总部可以修改。",
    setFee: "预约修改",
    castPricesLink: "编辑个别价格",
    feeEffective: "生效时间",
    none: "无",
    ok: {
      created: (v: string) => `已新建草稿 v${v}。`,
      saved: "草稿已保存。",
      deleted: "草稿已删除。",
      published: (v: string, at: string) => `已发布 v${v}（生效时间 ${at}）。`,
      withdrawn: "已撤回预约发布。",
      fee: "特别指名费已登记。",
    },
    err: {
      NOT_FOUND: "找不到对象。",
      NOT_DRAFT: "该版本不是草稿，不能修改。",
      DRAFT_EXISTS: "已有草稿，请编辑那份草稿。",
      INVALID: "请检查输入：",
      INCOMPLETE: "无法发布：",
      EFFECTIVE_ORDER: "生效时间不能早于已发布的版本。",
      CANNOT_WITHDRAW: "已生效或已被使用的版本不能撤回。",
      FORBIDDEN: "没有此操作的权限。",
      CONFIRM: "请勾选确认。",
      UNKNOWN: "处理失败，请重试。",
    },
    problem: {
      "invalid.admission": "入会费",
      "invalid.party_rates": "人数倍率（2～20人，1～10倍）",
      "invalid.duplicate_course": "套餐重复",
      "invalid.course_amount": "套餐金额",
      "invalid.duplicate_nomination": "指名重复",
      "invalid.nomination_code": "指名种类",
      "invalid.nomination_amount": "指名费",
      "invalid.duplicate_option": "选项重复",
      "invalid.option_amount": "选项金额",
      "invalid.option_included": "免费分钟数",
      "invalid.duplicate_extension": "延长分钟数重复",
      "invalid.extension_minutes": "延长分钟数",
      "invalid.extension_amount": "延长价格",
      "invalid.surcharge_label": "时间段名称",
      "invalid.surcharge_day": "时间段日期类型",
      "invalid.surcharge_range": "时间段（开始＜结束，最晚 30:00）",
      "invalid.surcharge_amount": "时间段金额",
      "invalid.duplicate_area": "区域重复",
      "invalid.area_amount": "交通费",
      "invalid.foreign_item": "不能使用别店的项目",
      "invalid.cast_fee_amount": "特别指名费",
      "invalid.cast_fee_same_time": "同一生效时间已有登记",
      "invalid.number": "数值",
      "incomplete.no_course": "没有在售的套餐",
      "incomplete.free_nomination": "不指名未定价",
    },
    unpricedCourse: (name: string) => `套餐「${name}」未定价`,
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
