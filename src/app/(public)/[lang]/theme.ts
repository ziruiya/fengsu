import { Noto_Sans_JP, Noto_Serif_SC, Zen_Maru_Gothic } from "next/font/google";

/**
 * 客人端装修：小牧店「やさしい」（店铺分支 shop/komaki，计划书 §0.2 / docs/shop-branches.md）。
 * 客户要求：柔和、粉色系、優しい感觉。原型见 design/prototypes/4-soft-single。
 *
 * 本分支只改本文件、theme.css、public/shops/komaki/ 与 deploy/shops/komaki.env.example；
 * 业务代码在 main 上改，再 `git merge main` 合并进来。
 */

// 标题用圆角哥特体 Zen Maru Gothic（日文）；中文标题仍用 Noto Serif SC；正文 Noto Sans JP。
// 构建时自托管，不向第三方发请求；CJK 字体按 unicode-range 分片，故不预加载。
const maru = Zen_Maru_Gothic({ weight: ["500", "700"], subsets: ["latin"], variable: "--font-maru", preload: false, display: "swap" });
const sansJp = Noto_Sans_JP({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-sans-jp", preload: false, display: "swap" });
const serifSc = Noto_Serif_SC({ weight: ["600", "700"], subsets: ["latin"], variable: "--font-serif-sc", preload: false, display: "swap" });

/** 挂在 .guest 上的字体 CSS 变量 */
export const guestFontVariables = [maru.variable, sansJp.variable, serifSc.variable].join(" ");

/** 主题名：className 让 theme.css 的选择器只命中本主题 */
export const GUEST_THEME = { name: "komaki-soft", className: "theme-komaki" } as const;
