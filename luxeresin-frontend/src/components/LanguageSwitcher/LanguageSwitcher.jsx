import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { STORAGE_KEY } from '../../i18n/index.js';

export function LanguageSwitcher({ className = '' }) {
  const { i18n } = useTranslation();
  const currentLang = i18n.resolvedLanguage === 'hi' ? 'hi' : 'en';

  const switchLanguage = (lang) => {
    if (lang === currentLang) return;
    localStorage.setItem(STORAGE_KEY, lang);
    i18n.changeLanguage(lang);
  };

  return (
    <div
      role="group"
      aria-label="Language switcher"
      className={`inline-flex items-center rounded-full border border-amber-500/40 bg-neutral-900/80 p-0.5 text-xs font-medium backdrop-blur-sm ${className}`}
    >
      <button
        type="button"
        onClick={() => switchLanguage('en')}
        className={`rounded-full px-2.5 py-1 transition-all ${
          currentLang === 'en'
            ? 'bg-amber-500 text-neutral-950 font-semibold shadow-sm'
            : 'text-neutral-300 hover:text-white'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => switchLanguage('hi')}
        className={`rounded-full px-2.5 py-1 transition-all ${
          currentLang === 'hi'
            ? 'bg-amber-500 text-neutral-950 font-semibold shadow-sm'
            : 'text-neutral-300 hover:text-white'
        }`}
      >
        हिंदी
      </button>
    </div>
  );
}

// App.jsx mein mount karein: Admin routes par English lock rahegi
export function AdminEnglishGuard() {
  const { pathname } = useLocation();
  const { i18n } = useTranslation();

  useEffect(() => {
    const isAdminRoute = pathname.startsWith('/admin');
    if (isAdminRoute && i18n.resolvedLanguage !== 'en') {
      i18n.changeLanguage('en');
    } else if (!isAdminRoute) {
      const saved = localStorage.getItem(STORAGE_KEY) || 'en';
      if (i18n.resolvedLanguage !== saved) {
        i18n.changeLanguage(saved);
      }
    }
  }, [pathname, i18n]);

  return null;
}