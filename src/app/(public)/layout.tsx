import Link from "next/link";
import { Suspense } from "react";
import { AgeGate } from "@/components/AgeGate";

export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="border-b px-4 py-3">
        <Link href="/" className="font-bold">
          テストグループ
        </Link>
        <span className="ml-2 rounded bg-yellow-200 px-1 text-xs">開発環境・テストデータ</span>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6">{children}</main>
      <footer className="border-t px-4 py-4 text-center text-xs text-gray-600">
        <p>18歳未満（高校生を含む）の方のご利用は固くお断りいたします。</p>
      </footer>
      <Suspense fallback={null}>
        <AgeGate />
      </Suspense>
    </>
  );
}
