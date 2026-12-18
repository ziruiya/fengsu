import {
  Caveat,
  Cormorant_Garamond,
  M_PLUS_Rounded_1c,
  Noto_Sans_JP,
  Noto_Serif_SC,
  Oswald,
  Shippori_Mincho,
  Yomogi,
  Zen_Kaku_Gothic_New,
  Zen_Maru_Gothic,
} from "next/font/google";

/**
 * 客人端装修：一店一主题（design-harmonize 批 2026-12-18）。
 * 主题选择键 = SITE_SHOP_SLUG（实例 env，既有机制，shops.ts／首页 metadata 同款）。
 * 未设或未知 slug 时默认落回 theme-komaki（一宮实例旧构建不重建，保持原样）。
 * 各店视觉规格：hidden_files/design-harmonize-20261218/ 三份 design-spec。
 * 构建时自托管，不向第三方发请求；CJK 字体按 unicode-range 分片，故不预加载。
 */

// 共通（komaki 既有）
const maru = Zen_Maru_Gothic({ weight: ["400", "500", "700"], subsets: ["latin"], variable: "--font-maru", preload: false, display: "swap" });
const sansJp = Noto_Sans_JP({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-sans-jp", preload: false, display: "swap" });
const serifSc = Noto_Serif_SC({ weight: ["600", "700"], subsets: ["latin"], variable: "--font-serif-sc", preload: false, display: "swap" });
// design-harmonize 批新增
const shippori = Shippori_Mincho({ weight: ["500", "600", "700"], subsets: ["latin"], variable: "--font-shippori", preload: false, display: "swap" });
const kaku = Zen_Kaku_Gothic_New({ weight: ["400", "500", "700"], subsets: ["latin"], variable: "--font-kaku", preload: false, display: "swap" });
const oswald = Oswald({ weight: ["500", "600"], subsets: ["latin"], variable: "--font-oswald", preload: false, display: "swap" });
const yomogi = Yomogi({ weight: ["400"], subsets: ["latin"], variable: "--font-yomogi", preload: false, display: "swap" });
const rounded = M_PLUS_Rounded_1c({ weight: ["700", "800"], subsets: ["latin"], variable: "--font-rounded", preload: false, display: "swap" });
const caveat = Caveat({ weight: ["600"], subsets: ["latin"], variable: "--font-caveat", preload: false, display: "swap" });
const cormorant = Cormorant_Garamond({ weight: ["500", "600"], subsets: ["latin"], variable: "--font-cormorant", preload: false, display: "swap" });

/** 挂在 .guest 上的字体 CSS 变量 */
export const guestFontVariables = [
  maru.variable,
  sansJp.variable,
  serifSc.variable,
  shippori.variable,
  kaku.variable,
  oswald.variable,
  yomogi.variable,
  rounded.variable,
  caveat.variable,
  cormorant.variable,
].join(" ");

const SHOP_THEMES: Record<string, { name: string; className: string }> = {
  nukihime: { name: "nukihime-teal", className: "theme-nukihime" },
  yukihime: { name: "yukihime-magenta", className: "theme-yukihime" },
  lovejewelry: { name: "lovejewelry-jewelbox", className: "theme-lovejewelry" },
};

const slug = process.env.SITE_SHOP_SLUG?.trim();

/** 主题名：className 让 theme-<slug>.css 的选择器只命中本店主题；默认 komaki */
export const GUEST_THEME = (slug && SHOP_THEMES[slug]) || { name: "komaki-soft", className: "theme-komaki" };
