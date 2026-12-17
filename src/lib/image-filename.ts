/**
 * 画像ファイル名の規則（SEO A6）。
 * 新規の静的画像（public/ 配下）は半角英数字とハイフンのみ：
 *   例) komaki-delihel-hero.jpg / campaign-banner.jpg / concept.jpg
 * 日本語ファイル名・空白・アンダースコア・大文字は使わない（URL エンコードと
 * 重複コンテンツの温床になるため）。既存ファイルは外部リンク切れを避けるため
 * 一括リネームしない（docs/seo-images.md）。
 * 女孩写真（/media）はランダムトークン＋variant 名（w320.webp 等）で別管理。
 */
export const IMAGE_FILENAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:jpg|jpeg|png|webp|avif|svg)$/;

export function isValidImageFilename(name: string): boolean {
  return IMAGE_FILENAME_RE.test(name);
}
