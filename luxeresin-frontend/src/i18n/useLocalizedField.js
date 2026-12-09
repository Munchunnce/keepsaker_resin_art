import { useTranslation } from 'react-i18next';

export function useLocalizedField() {
  const { i18n } = useTranslation();
  const isHindi = i18n.resolvedLanguage === 'hi';

  return (doc, fieldName) => {
    if (!doc) return '';
    if (isHindi) {
      const hindiValue = doc[`${fieldName}_hi`];
      if (typeof hindiValue === 'string' && hindiValue.trim().length > 0) {
        return hindiValue;
      }
    }
    return doc[fieldName] ?? '';
  };
}