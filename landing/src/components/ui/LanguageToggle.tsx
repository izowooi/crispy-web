import Link from "next/link";
import { legalLanguages, legalLocales, type Lang } from "@/lib/legal";
import type { LegalType } from "@/types";

interface LanguageToggleProps {
  currentLang: Lang;
  currentType: LegalType;
}

export default function LanguageToggle({
  currentLang,
  currentType,
}: LanguageToggleProps) {
  return (
    <nav aria-label={legalLocales[currentLang].language} className="mb-6">
      <ul className="flex flex-wrap gap-x-2 gap-y-1">
        {legalLanguages.map((lang) => (
          <li key={lang}>
            <Link
              href={`/${lang}/${currentType}`}
              hrefLang={lang}
              lang={lang}
              scroll={false}
              aria-current={lang === currentLang ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                lang === currentLang
                  ? "bg-foreground font-medium text-background"
                  : "text-text-secondary hover:bg-border hover:text-foreground"
              }`}
            >
              {legalLocales[lang].name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
