/**
 * 客人端の運営モード開関（電話専営化批 2026-12-17、ユーザー定版口径）。
 *
 * PHONE_ONLY_MODE: 既定 ON。客人端のネット予約・会員機能を閉じ、案内は電話のみにする。
 * 戻す場合は環境変数 PHONE_ONLY_MODE=0 を設定して再起動する（コード・データ・テーブルは削除しない）。
 */
export const PHONE_ONLY_MODE = process.env.PHONE_ONLY_MODE !== "0";

/** 電話ガイドの表示番号（定版口径 2026-12-17） */
export const SHOP_PHONE_DISPLAY = "090-3589-1818";
export const SHOP_PHONE_TEL_HREF = "tel:09035891818";
