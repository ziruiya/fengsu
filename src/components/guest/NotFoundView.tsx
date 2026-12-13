import Link from "next/link";
import { guestUiMessages } from "@/i18n/messages/guest-ui";

/**
 * 公开页 404。实体不存在时 proxy 改写到根级路由，渲染时拿不到语言段；
 * 全站日语单语言（2026-12-13 定版）后只显示日文文案。
 */
export function NotFoundView() {
  const ja = guestUiMessages.ja.notFound;
  return (
    <div className="mx-auto max-w-md space-y-6 py-12 text-center">
      <p className="font-display text-6xl font-bold text-gold" aria-hidden="true">
        404
      </p>
      <div lang="ja" className="space-y-2">
        <h1 className="text-xl font-bold">{ja.title}</h1>
        <p className="text-sm text-muted">{ja.body}</p>
        <Link href="/" className="g-btn g-btn-primary mt-2 w-full">
          {ja.home}
        </Link>
      </div>
    </div>
  );
}
