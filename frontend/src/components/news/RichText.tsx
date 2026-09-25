import { Fragment, useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { parseMarkdown, type Inline } from "@/lib/markdown";

function renderInline(nodes: Inline[]): ReactNode {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return <Fragment key={i}>{node.text}</Fragment>;
      case "br":
        return <br key={i} />;
      case "strong":
        return <strong key={i}>{renderInline(node.children)}</strong>;
      case "em":
        return <em key={i}>{renderInline(node.children)}</em>;
      case "code":
        return <code key={i}>{node.text}</code>;
      case "link":
        if (node.href.startsWith("/"))
          return (
            <Link key={i} to={node.href}>
              {renderInline(node.children)}
            </Link>
          );
        return (
          <a
            key={i}
            href={node.href}
            {...(node.href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener noreferrer" })}
          >
            {renderInline(node.children)}
          </a>
        );
    }
  });
}

/** Texte d'une actualité (Markdown léger, cf. lib/markdown.ts) rendu sans HTML brut. */
export function RichText({ source }: { source: string }) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  return (
    <div className="prose-cercle">
      {blocks.map((block, i) => {
        switch (block.type) {
          case "heading":
            return block.level === 2 ? <h2 key={i}>{renderInline(block.children)}</h2> : <h3 key={i}>{renderInline(block.children)}</h3>;
          case "paragraph":
            return <p key={i}>{renderInline(block.children)}</p>;
          case "quote":
            return <blockquote key={i}>{renderInline(block.children)}</blockquote>;
          case "rule":
            return <hr key={i} />;
          case "image":
            return <img key={i} src={block.src} alt={block.alt} loading="lazy" referrerPolicy="no-referrer" />;
          case "table":
            return (
              <div key={i} className="prose-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {block.header.map((cell, j) => (
                        <th key={j} style={{ textAlign: block.align[j] ?? undefined }}>
                          {renderInline(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, j) => (
                          <td key={j} style={{ textAlign: block.align[j] ?? undefined }}>
                            {renderInline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "list": {
            const items = block.items.map((item, j) => <li key={j}>{renderInline(item)}</li>);
            return block.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
          }
        }
      })}
    </div>
  );
}
