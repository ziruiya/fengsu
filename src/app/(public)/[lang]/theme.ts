import { Noto_Serif_SC, Shippori_Mincho, Zen_Old_Mincho } from "next/font/google";

/**
 * 客人端装修：字体与主题名（一店一站，计划书 §0.2 / docs/shop-branches.md）。
 *
 * main 上是默认装修「夜刊式」。各店铺分支（shop/<slug>）只改本文件和同目录的 theme.css
 * （必要时加 public/ 下的本店素材），业务代码一律在 main 上改，再合并进店铺分支。
 */

// 标题用明朝体（日文 Shippori Mincho／中文 Noto Serif SC）；构建时自托管，不向第三方发请求。
// CJK 字体按 unicode-range 分片，只下载页面用到的字，故不预加载。
const mincho = Shippori_Mincho({ weight: ["600", "700"], subsets: ["latin"], variable: "--font-mincho", preload: false, display: "swap" });
const serifSc = Noto_Serif_SC({ weight: ["600", "700"], subsets: ["latin"], variable: "--font-serif-sc", preload: false, display: "swap" });
// 特大ディスプレイ見出し用（店舗ヒーローの店名タイポ等）。通常見出しは Shippori のまま。
const zenMincho = Zen_Old_Mincho({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-zen", preload: false, display: "swap" });

/** 挂在 .guest 上的字体 CSS 变量 */
export const guestFontVariables = [mincho.variable, serifSc.variable, zenMincho.variable].join(" ");

/** 主题名：className 让 theme.css 的选择器只命中本主题 */
export const GUEST_THEME = { name: "yakan", className: "theme-yakan" } as const;
