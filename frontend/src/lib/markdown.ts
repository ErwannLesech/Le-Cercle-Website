/*
  Markdown « léger » pour le contenu des actualités, sans dépendance.

  Volontairement limité : titres (#, ##, ###), paragraphes, listes (- ou 1.),
  citations (>), séparateur (---), image seule sur sa ligne (![alt](url)), et
  en ligne : **gras**, *italique*, `code`, [lien](url).

  Ce module ne produit JAMAIS de HTML : il renvoie un arbre de données que
  RichText.tsx transforme en éléments React. Le HTML brut saisi par un
  administrateur reste donc du texte, et les adresses sont filtrées
  (http, https, mailto, chemins internes) : pas de `javascript:` possible.
*/

export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: Inline[] }
  | { type: "br" };

export type Block =
  | { type: "heading"; level: 2 | 3; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "quote"; children: Inline[] }
  | { type: "image"; src: string; alt: string }
  | { type: "rule" };

/** Adresse sûre pour un lien : http(s), mailto ou chemin interne ; sinon null. */
export function safeLink(url: string): string | null {
  if (url.startsWith("/") && !url.startsWith("//") && !url.includes("\\")) return url;
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:" || protocol === "mailto:" ? url : null;
  } catch {
    return null;
  }
}

/** Adresse sûre pour une image : http(s) uniquement ; sinon null. */
export function safeImage(url: string): string | null {
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

// Ordre des alternatives = priorité : code, lien, gras, italique (* puis _).
const INLINE_TOKEN =
  /`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])/g;

export function parseInline(text: string): Inline[] {
  const nodes: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE_TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push({ type: "text", text: text.slice(last, index) });
    const [, code, linkText, href, strong, emStar, emUnderscore] = match;
    if (code !== undefined) nodes.push({ type: "code", text: code });
    else if (linkText !== undefined && href !== undefined) {
      const safe = safeLink(href);
      const children = parseInline(linkText);
      if (safe) nodes.push({ type: "link", href: safe, children });
      else nodes.push(...children); // adresse refusée : on garde le texte seul
    } else if (strong !== undefined) nodes.push({ type: "strong", children: parseInline(strong) });
    else nodes.push({ type: "em", children: parseInline(emStar ?? emUnderscore ?? "") });
    last = index + match[0].length;
  }
  if (last < text.length) nodes.push({ type: "text", text: text.slice(last) });
  return nodes;
}

/** Une ligne de plusieurs lignes de texte → inline avec retours à la ligne. */
function inlineLines(lines: string[]): Inline[] {
  return lines.flatMap((line, i) => (i === 0 ? parseInline(line) : [{ type: "br" as const }, ...parseInline(line)]));
}

const HEADING = /^(#{1,3})\s+(.+)$/;
const RULE = /^(-{3,}|\*{3,})$/;
const IMAGE = /^!\[([^\]]*)\]\(([^)\s]+)\)$/;
const BULLET = /^\s*[-*]\s+(.+)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.+)$/;
const QUOTE = /^>\s?(.*)$/;

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let quote: string[] = [];
  let list: { ordered: boolean; items: Inline[][] } | null = null;

  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", children: inlineLines(paragraph) });
    if (quote.length) blocks.push({ type: "quote", children: inlineLines(quote) });
    if (list) blocks.push({ type: "list", ...list });
    paragraph = [];
    quote = [];
    list = null;
  };

  for (const rawLine of source.replace(/\r\n?/g, "\n").split("\n")) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    let match: RegExpMatchArray | null;

    if (!trimmed) flush();
    else if ((match = trimmed.match(HEADING))) {
      flush();
      blocks.push({ type: "heading", level: match[1].length >= 3 ? 3 : 2, children: parseInline(match[2]) });
    } else if (RULE.test(trimmed)) {
      flush();
      blocks.push({ type: "rule" });
    } else if ((match = trimmed.match(IMAGE))) {
      flush();
      const src = safeImage(match[2]);
      if (src) blocks.push({ type: "image", src, alt: match[1] });
    } else if ((match = line.match(BULLET)) || (match = line.match(NUMBERED))) {
      const ordered = !BULLET.test(line);
      if (paragraph.length || quote.length || (list && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push(parseInline(match[1]));
    } else if ((match = trimmed.match(QUOTE))) {
      if (paragraph.length || list) flush();
      quote.push(match[1]);
    } else {
      if (quote.length || list) flush();
      paragraph.push(trimmed);
    }
  }
  flush();
  return blocks;
}
