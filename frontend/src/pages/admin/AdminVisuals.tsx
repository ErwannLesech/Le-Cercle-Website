import { BrushUnderline } from "@/components/ink/Ink";
import { IMAGE_SPECS, type ImageSpec } from "@/lib/imageSpecs";

/** Pastille aux proportions du cadre : on voit tout de suite si le visuel est large, haut ou carré. */
function RatioSwatch({ spec }: { spec: ImageSpec }) {
  const ratio = spec.ratio ?? 1.5;
  // Boîte de 72 px de large au plus, 44 px de haut au plus, aux proportions exactes.
  const width = ratio >= 72 / 44 ? 72 : 44 * ratio;
  const height = ratio >= 72 / 44 ? 72 / ratio : 44;
  return (
    <span
      aria-hidden="true"
      className="inline-block border border-foreground/60 bg-secondary"
      style={{
        width,
        height,
        borderStyle: spec.ratio === null ? "dashed" : "solid",
        borderRadius: spec.fit === "contain" && spec.ratio === 1 ? "2px" : undefined,
      }}
    />
  );
}

/**
 * Guide des visuels (décision développeur du 2026-10-02, à valider avec le client) : le tableau des formats conseillés
 * pour chaque emplacement du site. Les valeurs viennent de `lib/imageSpecs.ts`, la même source que l'aide affichée sous
 * chaque champ image : un seul endroit à tenir à jour.
 */
export function AdminVisuals() {
  const specs = Object.values(IMAGE_SPECS) as ImageSpec[];
  return (
    <section>
      <header>
        <h1 className="font-display text-4xl">Visuels</h1>
        <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
      </header>

      <p className="mt-6 max-w-3xl text-sm text-muted-foreground">
        Le site s’adapte à tous les écrans : le cadre d’un visuel garde toujours les <b>mêmes proportions</b>, seule sa
        taille change. Préparer l’image au bon ratio et à la bonne taille évite qu’elle soit rognée ou floue.
        « Rognée » veut dire que les bords sont coupés pour remplir le cadre ; « entière » que l’image reste visible en
        entier, avec des marges si besoin.
      </p>

      <div className="mt-8 overflow-x-auto border border-border">
        <table className="w-full min-w-[56rem] border-collapse text-left text-sm">
          <caption className="sr-only">Formats d’image conseillés par emplacement</caption>
          <thead className="bg-[var(--color-bg-2)] text-xs uppercase text-muted-foreground">
            <tr>
              <th scope="col" className="p-3 font-semibold">Visuel</th>
              <th scope="col" className="p-3 font-semibold">Cadre</th>
              <th scope="col" className="p-3 font-semibold">Ratio</th>
              <th scope="col" className="p-3 font-semibold">À exporter</th>
              <th scope="col" className="p-3 font-semibold">Mode</th>
              <th scope="col" className="p-3 font-semibold">Où il apparaît, conseils</th>
            </tr>
          </thead>
          <tbody>
            {specs.map((spec) => (
              <tr key={spec.label} className="border-t border-border align-top">
                <th scope="row" className="p-3 font-semibold">
                  {spec.label}
                </th>
                <td className="p-3">
                  <RatioSwatch spec={spec} />
                </td>
                <td className="whitespace-nowrap p-3">{spec.ratioLabel}</td>
                <td className="p-3">
                  <b className="whitespace-nowrap">{spec.size}</b>
                  <br />
                  <span className="text-muted-foreground">{spec.format}</span>
                </td>
                <td className="p-3">{spec.fit === "cover" ? "Rognée" : "Entière"}</td>
                <td className="p-3">
                  {spec.where}
                  {spec.tip && <span className="mt-1 block text-muted-foreground">{spec.tip}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <div className="border border-border p-5">
          <h2 className="font-display text-xl">Ce que fait le site pour toi</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>Une image <b className="text-foreground">importée</b> (bouton « Importer ») est vérifiée, remise dans le bon sens, convertie en WebP et réduite à 2400 px de large au plus.</li>
            <li>Trois versions plus petites sont créées : un téléphone ne télécharge pas la version 2400 px.</li>
            <li>Les métadonnées (dont la position GPS d’une photo) sont supprimées.</li>
            <li>Un GIF animé est gardé tel quel. Une image n’est jamais agrandie.</li>
            <li>Une image ajoutée <b className="text-foreground">par lien</b> est affichée telle quelle, sans ces traitements : l’importer est préférable.</li>
          </ul>
        </div>
        <div className="border border-border p-5">
          <h2 className="font-display text-xl">Bonnes pratiques</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>Exporter au double de la taille la plus grande affichée (écrans Retina et 4K) : c’est ce que donnent les tailles ci-dessus.</li>
            <li>Garder le sujet au centre : selon l’écran, quelques pourcents sur les bords peuvent être rognés.</li>
            <li>Logos : fond transparent (PNG ou WebP), sans cadre ni ombre, avec une petite marge.</li>
            <li>Pas de texte important dans une image : il serait illisible une fois réduit sur mobile.</li>
            <li>Taille maximale à l’import : 5 Mo. Pour un chargement rapide, viser moins de 500 Ko avant import.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
