import { Link } from "react-router-dom";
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
  usePageMeta(`${doc.title} - Le Cercle`, doc.intro);

  return (
    <main id="main-content" className="detail wrap legal">
      <nav className="crumb" aria-label={t.da.breadcrumb}>
        <Link to="/">{t.nav.home}</Link> / {doc.title}
      </nav>

      <header className="legal-head">
        <p className="eyebrow">{t.legal}</p>
        <h1 className="display">{doc.title}</h1>
        <img className="uline detail-uline ink" src="/img/underline.webp" alt="" />
        <p className="legal-intro">{doc.intro}</p>
        <p className="legal-updated">
          {t.legalUpdated} {LEGAL_UPDATED[locale]}
        </p>
      </header>

      <div className="legal-body">
        <aside className="legal-aside">
          <nav aria-label={t.legalSections}>
            <ul className="legal-toc">
              {doc.sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`}>{section.title}</a>
                </li>
              ))}
            </ul>
          </nav>
          <ul className="legal-others">
            {LEGAL_ORDER.filter((other) => other !== kind).map((other) => (
              <li key={other}>
                <Link to={LEGAL_PATHS[other]}>{legalDocuments[locale][other].title}</Link>
              </li>
            ))}
          </ul>
        </aside>

        <article className="legal-text">
          {doc.sections.map((section) => (
            <section key={section.id} id={section.id}>
              <h2>{section.title}</h2>
              {section.body.map((block, index) => (
                <Block key={index} block={block} />
              ))}
            </section>
          ))}
        </article>
      </div>
    </main>
  );
}
