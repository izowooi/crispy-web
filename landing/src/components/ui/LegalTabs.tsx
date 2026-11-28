import Link from "next/link";
import { getLegalDocument, legalLocales, type Lang } from "@/lib/legal";
import type { LegalType } from "@/types";

interface LegalTabsProps {
  currentType: LegalType;
  currentLang: Lang;
}

const tabs: LegalType[] = ["terms", "privacy"];

export default function LegalTabs({ currentType, currentLang }: LegalTabsProps) {
  return (
    <nav
      aria-label={legalLocales[currentLang].documents}
      className="flex flex-wrap gap-x-6 border-b border-border"
    >
      {tabs.map((type) => (
        <Link
          key={type}
          href={`/${currentLang}/${type}`}
          scroll={false}
          aria-current={currentType === type ? "page" : undefined}
          className={`inline-flex min-h-11 items-center border-b-2 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
            currentType === type
              ? "border-foreground font-medium text-foreground"
              : "border-transparent text-text-secondary hover:text-foreground"
          }`}
        >
          {getLegalDocument(currentLang, type).title}
        </Link>
      ))}
    </nav>
  );
}
