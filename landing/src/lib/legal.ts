import type { LegalDocument, LegalType } from "@/types";

import deTerms from "@/locales/de/terms.json";
import dePrivacy from "@/locales/de/privacy.json";
import enTerms from "@/locales/en/terms.json";
import enPrivacy from "@/locales/en/privacy.json";
import frTerms from "@/locales/fr/terms.json";
import frPrivacy from "@/locales/fr/privacy.json";
import itTerms from "@/locales/it/terms.json";
import itPrivacy from "@/locales/it/privacy.json";
import jaTerms from "@/locales/ja/terms.json";
import jaPrivacy from "@/locales/ja/privacy.json";
import koTerms from "@/locales/ko/terms.json";
import koPrivacy from "@/locales/ko/privacy.json";
import zhCNTerms from "@/locales/zh-CN/terms.json";
import zhCNPrivacy from "@/locales/zh-CN/privacy.json";

export const legalLocales = {
  en: { name: "English", language: "Language", effective: "Effective", documents: "Legal documents" },
  ko: { name: "한국어", language: "언어", effective: "시행일", documents: "법률 문서" },
  de: { name: "Deutsch", language: "Sprache", effective: "Gültig ab", documents: "Rechtliche Dokumente" },
  fr: { name: "Français", language: "Langue", effective: "Date d’entrée en vigueur", documents: "Documents juridiques" },
  it: { name: "Italiano", language: "Lingua", effective: "Data di entrata in vigore", documents: "Documenti legali" },
  "zh-CN": { name: "简体中文", language: "语言", effective: "生效日期", documents: "法律文件" },
  ja: { name: "日本語", language: "言語", effective: "発効日", documents: "法的文書" },
};

export type Lang = keyof typeof legalLocales;

const documents: Record<Lang, Record<LegalType, LegalDocument>> = {
  de: { terms: deTerms, privacy: dePrivacy },
  en: { terms: enTerms, privacy: enPrivacy },
  fr: { terms: frTerms, privacy: frPrivacy },
  it: { terms: itTerms, privacy: itPrivacy },
  ja: { terms: jaTerms, privacy: jaPrivacy },
  ko: { terms: koTerms, privacy: koPrivacy },
  "zh-CN": { terms: zhCNTerms, privacy: zhCNPrivacy },
};

export function isValidLang(lang: string): lang is Lang {
  return Object.hasOwn(legalLocales, lang);
}

export const legalLanguages = Object.keys(legalLocales).filter(isValidLang);

export function getLegalDocument(lang: Lang, type: LegalType): LegalDocument {
  return documents[lang][type];
}
