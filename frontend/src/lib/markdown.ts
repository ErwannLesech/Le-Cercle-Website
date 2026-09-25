/*
  Markdown « léger » pour le contenu des actualités, sans dépendance.

  Volontairement limité : titres (#, ##, ###), paragraphes, listes (- ou 1.),
  citations (>), tableaux (| a | b | + ligne |---|---:|), séparateur (---), image seule sur sa ligne (![alt](url)), et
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
  | { type: "table"; align: TableAlign[]; header: Inline[][]; rows: Inline[][][] }
  | { type: "rule" };

export type TableAlign = "left" | "center" | "right" | null;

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
const TABLE_SEPARATOR = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;

/** Découpe une ligne de tableau en cellules (les `\|` restent dans la cellule). */
function splitRow(line: string): string[] {
  const cells = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));
  return cells;
}

function isTableStart(header: string, separator: string | undefined): boolean {
  if (separator === undefined || !header.includes("|")) return false;
  const sep = separator.trim();
  return sep.includes("-") && TABLE_SEPARATOR.test(sep) && splitRow(sep).length === splitRow(header).length;
}

function alignOf(cell: string): TableAlign {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
}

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

  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trimEnd();
    const trimmed = line.trim();
    let match: RegExpMatchArray | null;

    if (!trimmed) flush();
    else if (isTableStart(trimmed, lines[n + 1])) {
      flush();
      const align = splitRow(lines[n + 1]).map(alignOf);
      const width = align.length;
      const cells = (row: string) => {
        const parts = splitRow(row).slice(0, width);
        while (parts.length < width) parts.push("");
        return parts.map(parseInline);
      };
      const header = cells(trimmed);
      const rows: Inline[][][] = [];
      n += 2;
      while (n < lines.length && lines[n].trim() && lines[n].includes("|")) rows.push(cells(lines[n++]));
      n--;
      blocks.push({ type: "table", align, header, rows });
    } else if ((match = trimmed.match(HEADING))) {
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
