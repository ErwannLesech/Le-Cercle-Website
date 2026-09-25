import { Link } from "react-router-dom";
import { BrushUnderline } from "@/components/ink/Ink";
import { useI18n } from "@/contexts/AppProviders";
import { usePageMeta } from "@/hooks/usePageMeta";
import { LEGAL_ORDER, LEGAL_PATHS, legalDocuments, type LegalBlock, type LegalKind } from "@/legal/documents";
import { LEGAL_UPDATED } from "@/legal/entity";

const Block = ({ block }: { block: LegalBlock }) =>
  typeof block === "string" ? (
    <p>{block}</p>
  ) : (
    <ul>
      {block.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );

/** Page légale (mentions, CGU, confidentialité, cookies) : un même gabarit, le texte vient de legal/documents.ts. */
export function Legal({ kind }: { kind: LegalKind }) {
  const { t, locale } = useI18n();
  const doc = legalDocuments[locale][kind];
  usePageMeta(`${doc.title} — Le Cercle`, doc.intro);

  return (
    <main id="main-content" className="site-container py-16 sm:py-20">
      <header className="max-w-3xl">
        <span className="text-xs font-semibold uppercase tracking-[.18em] text-primary">{t.legal}</span>
        <h1 className="mt-4 font-display text-4xl sm:text-6xl">{doc.title}</h1>
        <BrushUnderline className="mt-3 h-2 w-28 text-primary" />
        <p className="mt-6 text-muted-foreground">{doc.intro}</p>
        <p className="mt-3 text-xs text-muted-foreground">
          {t.legalUpdated} {LEGAL_UPDATED[locale]}
        </p>
      </header>

      <div className="mt-12 grid gap-12 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <nav aria-label={t.legalSections}>
            <ul className="space-y-2 border-l border-border pl-4 text-sm">
              {doc.sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-muted-foreground hover:text-foreground">
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <ul className="mt-8 space-y-2 border-t border-border pt-6 text-sm">
            {LEGAL_ORDER.filter((k) => k !== kind).map((k) => (
              <li key={k}>
                <Link to={LEGAL_PATHS[k]} className="text-primary underline underline-offset-4">
                  {legalDocuments[locale][k].title}
                </Link>
              </li>
            ))}
          </ul>
        </aside>

        <article className="prose-cercle max-w-3xl">
          {doc.sections.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-24">
              <h2>{s.title}</h2>
              {s.body.map((block, i) => (
                <Block key={i} block={block} />
              ))}
            </section>
          ))}
        </article>
      </div>
    </main>
  );
}
