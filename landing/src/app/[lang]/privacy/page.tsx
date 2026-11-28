import type { Metadata } from "next";
import { notFound } from "next/navigation";
import LegalPage from "@/components/layout/LegalPage";
import { getLegalDocument, isValidLang, legalLanguages } from "@/lib/legal";

export function generateStaticParams() {
  return legalLanguages.map((lang) => ({ lang }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!isValidLang(lang)) notFound();

  return {
    title: `${getLegalDocument(lang, "privacy").title} - izowooi`,
  };
}

export default async function PrivacyPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isValidLang(lang)) notFound();

  return <LegalPage lang={lang} type="privacy" />;
}
