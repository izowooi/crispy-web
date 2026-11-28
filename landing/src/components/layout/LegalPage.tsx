import Container from "@/components/layout/Container";
import Section from "@/components/layout/Section";
import LanguageToggle from "@/components/ui/LanguageToggle";
import LegalTabs from "@/components/ui/LegalTabs";
import { getLegalDocument, legalLocales, type Lang } from "@/lib/legal";
import type { LegalType } from "@/types";

export default function LegalPage({ lang, type }: { lang: Lang; type: LegalType }) {
  const doc = getLegalDocument(lang, type);

  return (
    <Section>
      <Container>
        <article lang={lang}>
          <h1 className="mb-4 break-words hyphens-auto text-3xl font-semibold tracking-tight md:text-4xl">
            {doc.title}
          </h1>
          <p className="mb-6 text-sm text-text-secondary">
            {legalLocales[lang].effective}: {doc.effectiveDate}
          </p>
          <LanguageToggle currentLang={lang} currentType={type} />
          <LegalTabs currentType={type} currentLang={lang} />
          <div className="mt-10 max-w-3xl space-y-8">
            {doc.sections.map((section) => (
              <section key={section.heading}>
                <h2 className="mb-3 break-words hyphens-auto text-xl font-medium">{section.heading}</h2>
                <p className="break-words whitespace-pre-line text-base leading-relaxed text-text-secondary">
                  {section.content}
                </p>
              </section>
            ))}
          </div>
        </article>
      </Container>
    </Section>
  );
}
