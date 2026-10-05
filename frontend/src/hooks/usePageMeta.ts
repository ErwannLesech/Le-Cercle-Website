import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { DEFAULT_SHARE_IMAGE, SITE_NAME, SITE_URL, absoluteUrl } from "@/lib/seo";

export type PageMetaOptions = {
  /** Image de partage (adresse absolue ou `/media/...`) ; à défaut, `/og-cover.png`. */
  image?: string | null;
  /** `article` pour une actualité. */
  type?: "website" | "article";
  /** Page à ne pas indexer (compte, administration, introuvable). */
  noindex?: boolean;
  /** Données structurées schema.org de la page, injectées en JSON-LD. */
  jsonLd?: Record<string, unknown> | null;
};

const JSON_LD_ID = "page-jsonld";

function headTag(selector: string, create: () => HTMLElement): HTMLElement {
  let tag = document.head.querySelector<HTMLElement>(selector);
  if (!tag) {
    tag = create();
    document.head.appendChild(tag);
  }
  return tag;
}

function setMeta(attr: "name" | "property", key: string, content: string) {
  const tag = headTag(`meta[${attr}="${key}"]`, () => {
    const el = document.createElement("meta");
    el.setAttribute(attr, key);
    return el;
  });
  tag.setAttribute("content", content);
}

function setCanonical(href: string) {
  headTag('link[rel="canonical"]', () => {
    const el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    return el;
  }).setAttribute("href", href);
}

// Remplace le head() SSR de TanStack Start, absent en SPA classique : pose le <title>, la
// description, l'adresse canonique (sans paramètres : `?joueur=` ouvre une modale, pas une page),
// les balises Open Graph / Twitter et, au besoin, le JSON-LD et le `noindex` de la page.
export function usePageMeta(title: string, description?: string, options: PageMetaOptions = {}) {
  const { pathname } = useLocation();
  const { image, type = "website", noindex = false, jsonLd } = options;
  const jsonLdText = jsonLd ? JSON.stringify(jsonLd) : null;

  useEffect(() => {
    const url = `${SITE_URL}${pathname === "/" ? "/" : pathname.replace(/\/$/, "")}`;
    const shareImage = image ? absoluteUrl(image) : DEFAULT_SHARE_IMAGE;
    document.title = title;
    if (description) {
      setMeta("name", "description", description);
      setMeta("property", "og:description", description);
      setMeta("name", "twitter:description", description);
    }
    setCanonical(url);
    setMeta("property", "og:title", title);
    setMeta("property", "og:url", url);
    setMeta("property", "og:type", type);
    setMeta("property", "og:site_name", SITE_NAME);
    setMeta("property", "og:image", shareImage);
    setMeta("name", "twitter:card", "summary_large_image");
    setMeta("name", "twitter:title", title);
    setMeta("name", "twitter:image", shareImage);

    // Rétabli au démontage : une page indexable qui suit une page `noindex` ne doit pas en hériter.
    if (noindex) setMeta("name", "robots", "noindex, nofollow");
    return () => {
      if (noindex) document.head.querySelector('meta[name="robots"]')?.remove();
    };
  }, [title, description, pathname, image, type, noindex]);

  useEffect(() => {
    if (!jsonLdText) return;
    const script = document.createElement("script");
    script.id = JSON_LD_ID;
    script.type = "application/ld+json";
    script.textContent = jsonLdText;
    document.head.appendChild(script);
    return () => script.remove();
  }, [jsonLdText]);
}

/** Pour un état de page connu seulement après chargement (fiche introuvable). */
export function useNoIndex(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const tag = document.createElement("meta");
    tag.setAttribute("name", "robots");
    tag.setAttribute("content", "noindex, nofollow");
    document.head.appendChild(tag);
    return () => tag.remove();
  }, [active]);
}
