import Image from "next/image";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";

/**
 * 首页店铺头（重新排版批 2026-12-17、docs/relayout-mapping-20261217.md）：
 * 段落顺序＝店舗頭（铃 logo＋店名 H1 帯）→关键情报条（ShopInfoBar）→活动图（HomeCoverVisual）→本日出勤。
 * 本文件拆两件：HomeCoverHead（帯＋店铺锚点导航、H1 在此）与 HomeCoverVisual（活动图），
 * 页面侧按映射表顺序组装。H1 は帯内のみ（首页唯一）。
 * F4 口径維持：logo と H1 はモバイルで上下積み、sm 以上で横並び。
 */
export function HomeCoverHead({
  shops,
  locale,
}: {
  shops: { slug: string; name: string }[];
  locale: Locale;
}) {
  const t = guestMessages[locale].home;
  const ov = shops.length === 1 ? t.overrides[shops[0].slug as keyof typeof t.overrides] : undefined;
  return (
    <div className="-mx-4 -mt-4">
      <div className="g-band-dark px-4 py-5">
        <p className="text-[13px] leading-[19px] tracking-[0.18em] opacity-80">
          {shops.map((s) => s.name).join("・")}
        </p>
        {/* F4: logo and H1 stacked on mobile to avoid overlap/squeeze; side-by-side from sm up */}
        <div className="mt-2 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
          <Image
            src="/common/motif-bell-flower.png"
            alt=""
            aria-hidden="true"
            width={1600}
            height={1600}
            sizes="44px"
            quality={80}
            loading="lazy"
            className="h-11 w-11 shrink-0 rounded-full object-cover"
          />
          {shops.length === 1 ? (
            <div>
              <h1 className="g-hero-title text-[26px] leading-[36px]">{ov ? ov.coverH1(shops[0].name) : t.coverH1(shops[0].name)}</h1>
              <p className="mt-2 text-[15px] leading-[24px] opacity-90">{ov?.coverTitle ?? t.coverTitle}</p>
            </div>
          ) : (
            <h1 className="g-hero-title text-[26px] leading-[38px]">{t.coverTitle}</h1>
          )}
        </div>
      </div>
      <nav aria-label={t.shopNavAria} className="flex border-b border-line bg-background">
        {shops.map((s, i) => (
          <a
            key={s.slug}
            href={`#shop-${s.slug}`}
            className={`flex min-h-11 flex-1 items-center justify-center px-2 text-[15px] leading-5 hover:text-accent ${
              i === 0
                ? "font-bold text-accent underline decoration-accent decoration-2 underline-offset-[6px]"
                : ""
            }`}
          >
            {s.name}
          </a>
        ))}
      </nav>
    </div>
  );
}

/**
 * 活动图（campaign-banner、方图を切らずに完整表示し両側は淡粉で補う）：
 * 情报条之后、本日出勤之前。LCP 画像：next/image（WebP・品質80）＋ loading=eager ＋ fetchPriority=high（SEO A3/A5）。
 * variant="notice" はお知らせ段の小图（lazy 読込）。
 */
export function HomeCoverVisual({
  shops,
  locale,
  variant = "hero",
}: {
  shops: { slug: string; name: string }[];
  locale: Locale;
  variant?: "hero" | "notice";
}) {
  const t = guestMessages[locale].home;
  const src = `/shops/${shops.length === 1 ? shops[0].slug : "nagoya"}/campaign-banner.jpg`;
  const alt = t.coverAlt(shops.map((s) => s.name).join("・"));
  if (variant === "notice") {
    return (
      <Image
        src={src}
        alt={alt}
        width={640}
        height={640}
        sizes="(min-width: 520px) 520px, 100vw"
        quality={80}
        loading="lazy"
        className="mx-auto block aspect-square h-auto w-full max-w-[320px] rounded-[2px]"
      />
    );
  }
  return (
    <div className="-mx-4 bg-[#fff0f3]">
      <Image
        src={src}
        alt={alt}
        width={640}
        height={640}
        sizes="(min-width: 520px) 520px, 100vw"
        quality={80}
        loading="eager"
        fetchPriority="high"
        className="mx-auto block aspect-square h-auto w-full max-w-[520px]"
      />
    </div>
  );
}
