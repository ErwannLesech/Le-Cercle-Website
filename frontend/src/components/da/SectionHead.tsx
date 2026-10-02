import { Link } from "react-router-dom";
import type { ReactNode } from "react";

/** Titre de section de la DA : numéro, titre capitales, soulignement au pinceau, lien « Voir tout → ». */
export function SectionHead({
  num,
  title,
  eyebrow,
  to,
  linkLabel,
  id,
  children,
}: {
  num?: string;
  title: string;
  eyebrow?: string;
  to?: string;
  linkLabel?: string;
  id?: string;
  children?: ReactNode;
}) {
  return (
    <div className="shead">
      <div>
        {num && <span className="snum">{num}</span>}
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h2 id={id}>{title}</h2>
        <img className="uline" src="/img/underline.webp" alt="" loading="lazy" />
      </div>
      {to && linkLabel && <Link to={to}>{linkLabel}</Link>}
      {children}
    </div>
  );
}
