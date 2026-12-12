import { Suspense } from "react";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "ログイン" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-4 py-12">
      <h1 className="mb-1 text-xl font-bold">スタッフ・キャスト ログイン</h1>
      <p className="mb-6 text-xs text-gray-500">管理画面・キャスト画面用。お客様は会員登録なしで予約できます。</p>
      <Suspense fallback={<LoginForm />}>
        <LoginFormWithNext searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginFormWithNext({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next } = await searchParams;
  return <LoginForm next={typeof next === "string" ? next : undefined} />;
}
