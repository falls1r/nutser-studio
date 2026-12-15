import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { messages } from "../locales";

export type LocaleCode =
  | "en"
  | "zh-CN"
  | "es"
  | "pt-BR"
  | "ru"
  | "ja"
  | "ko"
  | "fr"
  | "de"
  | "ar"
  | "hi"
  | "id"
  | "tr"
  | "pl"
  | "th"
  | "vi"
  | "zh-TW"
  | "es-419";

export const LOCALES: Array<{ code: LocaleCode; label: string; dir: "ltr" | "rtl" }> = [
  { code: "en", label: "English", dir: "ltr" },
  { code: "zh-CN", label: "简体中文", dir: "ltr" },
  { code: "es", label: "Español", dir: "ltr" },
  { code: "pt-BR", label: "Português (Brasil)", dir: "ltr" },
  { code: "ru", label: "Русский", dir: "ltr" },
  { code: "ja", label: "日本語", dir: "ltr" },
  { code: "ko", label: "한국어", dir: "ltr" },
  { code: "fr", label: "Français", dir: "ltr" },
  { code: "de", label: "Deutsch", dir: "ltr" },
  { code: "ar", label: "العربية", dir: "rtl" },
  { code: "hi", label: "हिन्दी", dir: "ltr" },
  { code: "id", label: "Bahasa Indonesia", dir: "ltr" },
  { code: "tr", label: "Türkçe", dir: "ltr" },
  { code: "pl", label: "Polski", dir: "ltr" },
  { code: "th", label: "ไทย", dir: "ltr" },
  { code: "vi", label: "Tiếng Việt", dir: "ltr" },
  { code: "zh-TW", label: "繁體中文", dir: "ltr" },
  { code: "es-419", label: "Español (Latinoamérica)", dir: "ltr" },
];

const STORAGE_KEY = "nutser.locale";
let activeLocale: LocaleCode = "en";

export function getLocale(): LocaleCode {
  return activeLocale;
}

function interpolate(template: string, vars?: Record<string, string | number>) {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    name in vars ? String(vars[name]) : `{${name}}`,
  );
}

export function translate(key: string, vars?: Record<string, string | number>) {
  const dictionary = messages[activeLocale];
  const template = dictionary?.[key] ?? key;
  return interpolate(template, vars);
}

interface I18nContextValue {
  locale: LocaleCode;
  setLocale: (locale: LocaleCode, persist?: boolean) => void;
  t: typeof translate;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function initialLocale(forceEnglish: boolean): LocaleCode {
  if (forceEnglish) return "en";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && LOCALES.some((locale) => locale.code === saved)) {
      return saved as LocaleCode;
    }
  } catch {
    // localStorage may be unavailable.
  }
  return "en";
}

export function I18nProvider({
  children,
  forceEnglish = false,
}: {
  children: ReactNode;
  forceEnglish?: boolean;
}) {
  const [locale, setLocaleState] = useState<LocaleCode>(() => {
    const initial = initialLocale(forceEnglish);
    activeLocale = initial;
    return initial;
  });

  const setLocale = useCallback((next: LocaleCode, persist = true) => {
    activeLocale = next;
    setLocaleState(next);
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (forceEnglish && locale !== "en") {
      activeLocale = "en";
      setLocaleState("en");
    }
  }, [forceEnglish, locale]);

  useEffect(() => {
    activeLocale = locale;
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({ locale, setLocale, t: translate }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside I18nProvider");
  return context;
}
