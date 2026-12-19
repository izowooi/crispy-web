"use client";

import { useEffect, useRef, useState } from "react";

type Status = "idle" | "copied" | "failed";

const LABEL: Record<Status, string> = {
  idle: "링크 복사",
  copied: "링크 복사됨",
  failed: "복사 실패",
};

// 비보안 컨텍스트나 권한 거부로 Clipboard API를 못 쓰는 브라우저용
function copyWithExecCommand(text: string): boolean {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copyWithExecCommand(text);
  }
}

export default function CopyLinkButton({ id }: { id: string }) {
  const [status, setStatus] = useState<Status>("idle");
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  async function handleCopy() {
    const url = new URL(`/archive/${id}`, window.location.origin).toString();
    const ok = await copyText(url);
    setStatus(ok ? "copied" : "failed");
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setStatus("idle"), 1500);
  }

  const color =
    status === "copied"
      ? "text-green-600 dark:text-green-400"
      : status === "failed"
        ? "text-red-600 dark:text-red-400"
        : "text-gray-400 hover:text-gray-700 dark:text-gray-500 dark:hover:text-gray-200";

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={LABEL[status]}
      title={LABEL[status]}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-gray-100 dark:hover:bg-gray-800 ${color}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="h-[18px] w-[18px]"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {status === "copied" ? (
          <path d="M20 6 9 17l-5-5" />
        ) : status === "failed" ? (
          <path d="M18 6 6 18M6 6l12 12" />
        ) : (
          <>
            <rect x="9" y="9" width="12" height="12" rx="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </>
        )}
      </svg>
      <span aria-live="polite" className="sr-only">
        {status === "idle" ? "" : LABEL[status]}
      </span>
    </button>
  );
}
