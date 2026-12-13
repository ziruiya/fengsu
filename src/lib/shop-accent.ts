/**
 * 三店の識別色（Dot 設計稿「夜刊式」2026-12-13）。
 * 用途は番号・細線・写真旁の小印記のみ。主ボタン色（朱砂）は置き換えない。
 */
export const SHOP_ACCENTS: Record<string, string> = {
  komaki: "#9B573B", // 陶土
  gifu: "#44634E", // 墨緑
  nagoya: "#7A394C", // 桑紅
};

export function shopAccent(slug: string): string {
  return SHOP_ACCENTS[slug] ?? "#685A51";
}
