import { useI18n } from "@/contexts/AppProviders";
import { fillTemplate, intlLocale } from "@/lib/format";

/** Texte « 23 avis » / « 1 avis », avec le pluriel de la langue active. */
export function useRatingCount() {
  const { t } = useI18n();
  return (count: number) => (count === 1 ? t.news.rating.one : fillTemplate(t.news.rating.many, count));
}

/** Moyenne formatée à la française (« 4,6 ») ou à l'anglaise (« 4.6 »). */
export function useAverageFormat() {
  const { locale } = useI18n();
  return (average: number) =>
    average.toLocaleString(intlLocale(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
