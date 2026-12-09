import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import enTranslations from './locales/en.json';
import hiTranslations from './locales/hi.json';

export const STORAGE_KEY = 'luxeresin_lang';

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: enTranslations },
      hi: { translation: hiTranslations },
    },
    fallbackLng: 'en',
    supportedLngs: ['en', 'hi'],
    nonExplicitSupportedLngs: true, // 'hi-IN' ko automatically 'hi' map karega
    load: 'languageOnly',
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: STORAGE_KEY,
      caches: ['localStorage'],
    },
    interpolation: {
      escapeValue: false, // React XSS ko khud handle karta hai
    },
    returnNull: false,
    returnEmptyString: false,
  });

// Document <html lang="..."> ko sync rakhein
const syncHtmlLang = (lng) => {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng || 'en';
  }
};

syncHtmlLang(i18n.resolvedLanguage);
i18n.on('languageChanged', syncHtmlLang);

export default i18n;