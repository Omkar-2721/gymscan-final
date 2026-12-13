import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { getTranslationObject, SUPPORTED_LANGUAGES } from '../data/translations';

const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(() => {
    try {
      return localStorage.getItem('gymscan_lang') || 'en';
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('gymscan_lang', lang);
    } catch {}
    document.documentElement.lang = lang;
  }, [lang]);

  const t = useMemo(() => getTranslationObject(lang), [lang]);

  return (
    <I18nContext.Provider value={{ lang, setLang, t, languages: SUPPORTED_LANGUAGES }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      lang: 'en',
      setLang: () => {},
      t: getTranslationObject('en'),
      languages: SUPPORTED_LANGUAGES,
    };
  }
  return ctx;
}
