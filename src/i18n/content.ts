import type { Locale } from "./config";

/**
 * 业务数据（数据库内容）的语言选择：全站日语单语言（2026-12-13 定版），恒返回日文列。
 * 中文列 `name_zh` 等数据列按最小改动保留在库中，但不再渲染（见 db/migrations/0010_content_zh.sql）。
 */
export function l10n(ja: string, zh: string | null | undefined, locale: Locale): string;
export function l10n(ja: string | null, zh: string | null | undefined, locale: Locale): string | null;
export function l10n(ja: string | null, zh: string | null | undefined, locale: Locale): string | null {
  void zh; void locale; // 单语言：恒用日文（zh 列与 locale 参数保留签名兼容既有调用方）
  return ja;
}

/** 价格快照行 / バック明细行的显示名（旧快照没有 labelZh 时回退 label） */
export function lineLabel(line: { label: string; labelZh?: string | null }, locale: Locale): string {
  return l10n(line.label, line.labelZh, locale);
}
