import type { Locale } from "./config";

/**
 * 业务数据（数据库内容）的语言选择：中文为空回退日文。与 SQL 函数 fs_l10n(ja, zh, lang) 同一规则。
 * 列命名：日文列 `name`，中文列 `name_zh`（见 db/migrations/0010_content_zh.sql、docs/i18n.md 第 6 节）。
 */
export function l10n(ja: string, zh: string | null | undefined, locale: Locale): string;
export function l10n(ja: string | null, zh: string | null | undefined, locale: Locale): string | null;
export function l10n(ja: string | null, zh: string | null | undefined, locale: Locale): string | null {
  return locale === "zh" && zh ? zh : ja;
}

/** 价格快照行 / バック明细行的显示名（旧快照没有 labelZh 时回退 label） */
export function lineLabel(line: { label: string; labelZh?: string | null }, locale: Locale): string {
  return l10n(line.label, line.labelZh, locale);
}
