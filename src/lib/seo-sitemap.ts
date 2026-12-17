/**
 * sitemap 共通定義（SEO A8/A12–A14）。
 *
 * lastmod 紀律：実データの更新時刻が取れるページだけ lastModified を出す。
 * 構築時刻・現在時刻で偽造しない（内容が変わっていないページに新しい lastmod を
 * 付けると検索エンジンの信頼を失う）。取れないページ（店舗情報・エリア・駅）は省略。
 */

/** 客人端の静的公開ページ（sitemap に必ず入る。孤立页防卫テストがルート一覧と対账する） */
export const PUBLIC_STATIC_PATHS = ["/", "/girls", "/schedule", "/price", "/coupons", "/info", "/column"] as const;

export type ImageSitemapEntry = {
  loc: string;
  images: { loc: string; title: string }[];
};

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * 画像 sitemap（SEO A8）。Next の MetadataRoute.Sitemap は image:title を出せないため、
 * /sitemap-images.xml を別ルートで生成し robots.txt で主 sitemap と並べて宣言する。
 */
export function buildImageSitemapXml(entries: ImageSitemapEntry[]): string {
  const urls = entries
    .filter((e) => e.images.length > 0)
    .map((e) => {
      const images = e.images
        .map(
          (img) =>
            `    <image:image>\n      <image:loc>${escapeXml(img.loc)}</image:loc>\n      <image:title>${escapeXml(img.title)}</image:title>\n    </image:image>`,
        )
        .join("\n");
      return `  <url>\n    <loc>${escapeXml(e.loc)}</loc>\n${images}\n  </url>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls}\n</urlset>\n`;
}

/** 複数の実更新時刻から最新のものを返す（全て無ければ undefined＝lastmod 省略） */
export function latestOf(...values: (Date | null | undefined)[]): Date | undefined {
  const valid = values.filter((v): v is Date => v instanceof Date && !Number.isNaN(v.getTime()));
  if (valid.length === 0) return undefined;
  return new Date(Math.max(...valid.map((v) => v.getTime())));
}
