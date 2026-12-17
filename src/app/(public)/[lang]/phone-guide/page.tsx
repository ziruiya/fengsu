import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { localeOf } from "@/server/guest/locale";
import { localizedPath } from "@/i18n/routing";
import { privateRobots } from "@/lib/site";
import { shopPhoneDisplay, shopPhoneTelHref } from "@/lib/features";
import { siteShop } from "@/server/guest/pages";
import { PhoneIcon } from "@/components/guest/ui";

/**
 * 電話ガイド（電話専営化批 2026-12-17）：ネット予約・会員系 URL の直接アクセス先。
 * proxy.ts が /reserve・/reservation・/member 配下をここへ rewrite する（200 表示）。
 */
export async function generateMetadata({ params }: PageProps<"/[lang]/phone-guide">): Promise<Metadata> {
  await localeOf(params);
  return {
    title: "お電話でのご予約・お問い合わせ",
    robots: privateRobots,
  };
}

export default function PhoneGuidePage({ params }: PageProps<"/[lang]/phone-guide">) {
  return (
    <Suspense fallback={null}>
      <PhoneGuide params={params} />
    </Suspense>
  );
}

async function PhoneGuide({ params }: { params: Promise<{ lang: string }> }) {
  const locale = await localeOf(params);
  const shop = await siteShop(locale);
  const SHOP_PHONE_DISPLAY = shopPhoneDisplay(shop?.phone);
  const SHOP_PHONE_TEL_HREF = shopPhoneTelHref(shop?.phone);
  const href = (p: string) => localizedPath(p, locale);
  return (
    <article className="space-y-5">
      <h1 className="text-xl font-bold">ご予約はお電話で承っております</h1>
      <div className="g-card space-y-3 p-4">
        <p className="text-sm leading-relaxed">
          現在、ネット予約・会員登録は受け付けておりません。ご予約・空き状況のお問い合わせは、お電話で承っております。
          女の子と時間をお伝えいただければ、その場でご案内いたします。
        </p>
        <a href={SHOP_PHONE_TEL_HREF} className="g-btn g-btn-primary w-full text-base">
          <PhoneIcon />
          {SHOP_PHONE_DISPLAY} に電話する
        </a>
        <p className="text-center text-sm text-muted">
          電話番号：<span className="font-bold text-foreground tabular-nums">{SHOP_PHONE_DISPLAY}</span>
        </p>
      </div>
      <nav className="space-y-2 text-sm">
        <p>
          <Link href={href("/schedule")} className="g-link">本日の出勤・空き状況を見る</Link>
        </p>
        <p>
          <Link href={href("/girls")} className="g-link">女の子一覧を見る</Link>
        </p>
        <p>
          <Link href={href("/")} className="g-link">トップへ戻る</Link>
        </p>
      </nav>
    </article>
  );
}
