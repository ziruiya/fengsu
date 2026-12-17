import type { Locale } from "@/i18n/config";
import { guestMessages } from "@/i18n/messages/guest";

/**
 * 首页首屏封面（「夜刊式」Lane A）：单帧全幅写真＋深墨标题带＋三店锚点导航，不轮播。
 * 写真は名古屋店 hero 固定（一店一站＝店が 1 つだけの時はその店の hero）。带内小字＝三店名を「・」で连接（shops 数据由来）。
 * 标题が首页唯一の h1（旧「店舗一覧」見出しは封面に統合）。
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
      <img
        src={`/shops/${shops.length === 1 ? shops[0].slug : "nagoya"}/hero.jpg`}
        alt=""
        className="h-[clamp(224px,38svh,320px)] w-full object-cover"
      />
      <div className="g-band-dark px-4 py-5">
        <p className="text-[13px] leading-[19px] tracking-[0.18em] opacity-80">
          {shops.map((s) => s.name).join("・")}
        </p>
        {/* F4: logo and H1 stacked on mobile to avoid overlap/squeeze; side-by-side from sm up */}
        <div className="mt-2 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
          <img
            src="/common/motif-bell-flower.png"
            alt=""
            className="h-11 w-11 shrink-0 rounded-full object-cover"
          />
          {shops.length === 1 ? (
            <div>
              <h1 className="g-hero-title text-[26px] leading-[36px]">{t.coverH1(shops[0].name)}</h1>
              <p className="mt-2 text-[15px] leading-[24px] opacity-90">{t.coverTitle}</p>
            </div>
          ) : (
            <h1 className="g-hero-title text-[34px] leading-[42px]">{t.coverTitle}</h1>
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
