import type { Locale } from "@/i18n/translations";
import { api } from "./http";

/**
 * Niveaux de partenariat, du plus au moins visible. Point isolé : à garder
 * aligné sur PARTNER_TIERS côté backend (app/models/partner.py) ; les libellés
 * publics sont dans i18n/translations.ts (`partners.tiers`), ceux de l'admin
 * ci-dessous.
 */
export const PARTNER_TIERS = ["title", "official", "supporter"] as const;
export type PartnerTier = (typeof PARTNER_TIERS)[number];

export const TIER_LABEL: Record<PartnerTier, string> = {
  title: "Partenaire principal",
  official: "Partenaire officiel",
  supporter: "Soutien",
};

/** Partenaire tel qu'affiché sur le site. Les noms suivent l'API (snake_case). */
export type Partner = {
  id: string;
  name: string;
  tier: PartnerTier;
  category: string | null;
  category_en: string | null;
  description: string | null;
  description_en: string | null;
  logo_url: string | null;
  url: string | null;
  since_year: number | null;
};
export type PartnerAdmin = Partner & { sort_order: number; is_visible: boolean; created_at: string };

/** Fiche envoyée à la création / modification. */
export type PartnerInput = Omit<PartnerAdmin, "id" | "created_at">;

/** Secteur et présentation à afficher selon la langue active : repli sur le FR si la version anglaise est vide. */
export const localizedPartner = (
  partner: Pick<Partner, "category" | "category_en" | "description" | "description_en">,
  locale: Locale,
) => ({
  category: (locale === "en" && partner.category_en) || partner.category,
  description: (locale === "en" && partner.description_en) || partner.description,
});

/** Regroupe (en gardant l'ordre reçu) par niveau ; seuls les niveaux non vides sont renvoyés. */
export function groupByTier<T extends { tier: PartnerTier }>(partners: T[]): { tier: PartnerTier; items: T[] }[] {
  return PARTNER_TIERS.map((tier) => ({ tier, items: partners.filter((p) => p.tier === tier) })).filter(
    (group) => group.items.length > 0,
  );
}

// --- Lecture publique ---
export const listPartners = () => api<Partner[]>("/api/partners");

// --- Administration ---
export const adminListPartners = () => api<PartnerAdmin[]>("/api/admin/partners");
export const adminGetPartner = (id: string) => api<PartnerAdmin>(`/api/admin/partners/${id}`);
export const adminCreatePartner = (input: PartnerInput) =>
  api<PartnerAdmin>("/api/admin/partners", { method: "POST", json: input });
export const adminUpdatePartner = (id: string, input: PartnerInput) =>
  api<PartnerAdmin>(`/api/admin/partners/${id}`, { method: "PUT", json: input });
export const adminDeletePartner = (id: string) => api<void>(`/api/admin/partners/${id}`, { method: "DELETE" });
