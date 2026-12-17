import Image from "next/image";
import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";

/**
 * 首页首屏封面：主视觉＝当店のキャンペーン横幅（campaign-banner.jpg、方图を切らずに完整表示し両側は淡粉で補う）＋标题带＋店铺锚点导航，不轮播。
 * 带内小字＝店名を「・」で连接（shops 数据由来）。
 * 标题が首页唯一の h1（旧「店舗一覧」見出しは封面に統合）。
 * 主视觉は LCP 画像：next/image（WebP・品質80）＋ loading=eager ＋ fetchPriority=high（SEO A3/A5）。
 */
export function HomeCover({
  shops,
  locale,
}: {
  shops: { slug: string; name: string }[];
  locale: Locale;
}) {
  const t = guestMessages[locale].home;
  return (
    <div className="-mx-4 -mt-4">
      <div className="bg-[#fff0f3]">
        <Image
          src={`/shops/${shops.length === 1 ? shops[0].slug : "nagoya"}/campaign-banner.jpg`}
          alt={t.coverAlt(shops.map((s) => s.name).join("・"))}
          width={640}
          height={640}
          sizes="(min-width: 520px) 520px, 100vw"
          quality={80}
          loading="eager"
          fetchPriority="high"
          className="mx-auto block aspect-square h-auto w-full max-w-[520px]"
        />
      </div>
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
              <h1 className="g-hero-title text-[26px] leading-[36px]">{t.coverH1(shops[0].name)}</h1>
              <p className="mt-2 text-[15px] leading-[24px] opacity-90">{t.coverTitle}</p>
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
