import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDelete } from "@/components/admin/ConfirmDelete";
import { useToast } from "@/components/feedback/Toast";
import { BrushUnderline } from "@/components/ink/Ink";
import { PartnerLogo } from "@/components/partners/PartnerCards";
import { TierMark } from "@/components/partners/PartnerRings";
import { Button } from "@/components/ui/button";
import {
  adminDeletePartner,
  adminListPartners,
  PARTNER_TIERS,
  TIER_LABEL,
  type PartnerAdmin,
  type PartnerTier,
} from "@/data/partners";
import { useAsync } from "@/hooks/useAsync";

type Filter = "all" | PartnerTier | "hidden";

const FILTER_LABEL: Record<Filter, string> = {
  all: "Tous",
  ...TIER_LABEL,
  hidden: "Masqués",
};

export function AdminPartners() {
  const { data, error, loading, reload } = useAsync(adminListPartners, []);
  const { notify } = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [toDelete, setToDelete] = useState<PartnerAdmin | null>(null);

  const rows = useMemo(() => data ?? [], [data]);
  const counts = useMemo(() => {
    const result: Record<Filter, number> = { all: rows.length, hidden: 0, title: 0, official: 0, supporter: 0 };
    for (const partner of rows) {
      result[partner.tier] += 1;
      if (!partner.is_visible) result.hidden += 1;
    }
    return result;
  }, [rows]);
  const visible = rows.filter((partner) =>
    filter === "all" ? true : filter === "hidden" ? !partner.is_visible : partner.tier === filter,
  );
  const filters: Filter[] = ["all", ...PARTNER_TIERS, "hidden"];

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl">Partenaires</h1>
          <BrushUnderline className="mt-1 h-2 w-24 text-primary" />
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/partenaires" target="_blank" rel="noopener">
              Voir sur le site
              <ExternalLink />
            </Link>
          </Button>
          {/* `!` : cf. PartnerFeature (`a { color: inherit }` dans theme.css). */}
          <Button asChild className="text-primary-foreground!">
            <Link to="/admin/partenaires/nouveau">
              <Plus />
              Nouveau partenaire
            </Link>
          </Button>
        </div>
      </header>

      <div className="mt-8 flex flex-wrap gap-1 border-b border-border" role="group" aria-label="Filtrer par niveau">
        {filters.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:font-medium aria-pressed:text-foreground"
          >
            {FILTER_LABEL[key]} <span className="tabular-nums text-xs">({counts[key]})</span>
          </button>
        ))}
      </div>

      {loading && (
        <p role="status" className="py-10 text-center text-sm text-muted-foreground">
          Chargement…
        </p>
      )}
      {error && (
        <div role="alert" className="mt-6 border border-border p-6 text-center">
          <p>Impossible de charger les partenaires ({error.message}).</p>
          <Button variant="outline" className="mt-4" onClick={reload}>
            Réessayer
          </Button>
        </div>
      )}
      {data && visible.length === 0 && (
        <p className="py-14 text-center text-muted-foreground">
          {rows.length === 0 ? "Aucun partenaire pour l’instant. Ajoute le premier !" : "Aucun partenaire dans cette catégorie."}
        </p>
      )}

      <ul className="divide-y divide-border">
        {visible.map((partner) => (
          <li key={partner.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="flex min-w-0 items-center gap-4">
              <div className="partner-plate grid h-12 w-20 shrink-0 place-items-center overflow-hidden border border-border p-1.5">
                <PartnerLogo partner={partner} wordmarkClassName="text-xs" />
              </div>
              <div className="min-w-0">
                <Link
                  to={`/admin/partenaires/${partner.id}`}
                  className="block truncate font-display text-xl hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {partner.name}
                </Link>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <TierMark tier={partner.tier} className="size-4" />
                    {TIER_LABEL[partner.tier]}
                  </span>
                  {!partner.is_visible && <span className="status-chip">Masqué</span>}
                  {partner.category && <span>{partner.category}</span>}
                  {!partner.url && <span>Sans lien</span>}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <Button asChild variant="ghost" size="sm">
                <Link to={`/admin/partenaires/${partner.id}`}>
                  <Pencil />
                  Modifier
                </Link>
              </Button>
              <Button variant="ghost" size="icon" aria-label={`Supprimer « ${partner.name} »`} onClick={() => setToDelete(partner)}>
                <Trash2 />
              </Button>
            </div>
          </li>
        ))}
      </ul>

      <ConfirmDelete
        title={toDelete?.name ?? null}
        question="Supprimer ce partenaire ?"
        consequence="sera supprimé définitivement, sans possibilité de le récupérer. Pour le retirer seulement du site, masque-le."
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          await adminDeletePartner(toDelete.id);
          notify("Partenaire supprimé.");
          reload();
        }}
      />
    </section>
  );
}
