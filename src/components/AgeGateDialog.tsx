"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * 年龄确认的模态外壳：SSR 时以 open 渲染（JS 未加载也挡住正文），
 * 水合后改为 showModal()，让背景 inert、焦点锁在弹窗内，且 Esc 不能关闭。
 */
export function AgeGateDialog({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d || d.matches(":modal")) return;
    d.close();
    d.showModal();
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prev;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      open
      aria-labelledby={labelledBy}
      onCancel={(e) => e.preventDefault()}
      className="fixed inset-0 z-50 m-0 flex h-full max-h-none w-full max-w-none items-center justify-center bg-[#1d1620]/95 p-6 text-white backdrop:bg-[#1d1620]/95"
    >
      {children}
    </dialog>
  );
}
