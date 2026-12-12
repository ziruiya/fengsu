import type { Metadata } from "next";
import { NotFoundView } from "@/components/guest/NotFoundView";

export const metadata: Metadata = { title: "404" };

/** 根级 404（proxy 的实体真 404 也落在这里）：用客人端外观，日中并列 */
export default function NotFound() {
  return (
    <div lang="ja" className="guest flex min-h-full flex-1 flex-col">
      <div className="h-14 bg-ink" aria-hidden="true" />
      <main className="flex-1 px-4">
        <NotFoundView />
      </main>
    </div>
  );
}
