import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { useToast } from "@/components/feedback/Toast";
import { createOffer, deleteOffer, updateOffer, type CoachSpaceData, type Offer, type OfferInput, type SessionType } from "@/data/coaching";
import { computeAmounts, durationLabel, euros } from "@/lib/coachingTime";
import { cn } from "@/lib/utils";

const TYPE_LABELS: Record<SessionType, string> = {
  individual: "Individuelle",
  duo: "En duo",
  team: "En équipe",
  coach_training: "Formation de coach",
};
const DURATIONS = Array.from({ length: 16 }, (_, i) => (i + 1) * 30);
const EMPTY: OfferInput = {
  title: "",
  description: null,
  duration_minutes: 60,
  price_cents: 2500,
  session_type: "individual",
  max_participants: 1,
  active: true,
  position: 0,
};

/** « L'élève paie 25,00 € · commission du Cercle 2,50 € · tu reçois 22,50 € » (cahier, section 8.3). */
export function PriceBreakdown({ priceCents, commissionBps }: { priceCents: number; commissionBps: number }) {
  const { commission, net } = computeAmounts(priceCents, commissionBps);
  return (
    <p className="cs-breakdown" aria-live="polite">
      <span>
        L’élève paie <b>{euros(priceCents)}</b>
      </span>
      <span>
        · commission du Cercle <b>{euros(commission)}</b>
      </span>
      <span className="net">
        · tu reçois <b>{euros(net)}</b>
      </span>
      <span>(frais Stripe pris en charge par le Cercle)</span>
    </p>
  );
}

export function OffersTab({ space, onChange }: { space: CoachSpaceData; onChange: () => void }) {
  const { notify } = useToast();
  const [editing, setEditing] = useState<{ id: string | null; value: OfferInput } | null>(null);

  const toggle = async (offer: Offer) => {
    try {
      const { id, ...rest } = offer;
      await updateOffer(id, { ...rest, active: !offer.active });
      notify(offer.active ? "Offre masquée." : "Offre réactivée.");
      onChange();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Action impossible.", "error");
    }
  };
  const remove = async (offer: Offer) => {
    if (!window.confirm(`Supprimer l’offre « ${offer.title} » ?`)) return;
    try {
      const { deleted } = await deleteOffer(offer.id);
      notify(deleted ? "Offre supprimée." : "Offre déjà réservée : elle est masquée plutôt que supprimée.");
      onChange();
    } catch (failure) {
      notify(failure instanceof Error ? failure.message : "Action impossible.", "error");
    }
  };

  return (
    <div className="cs-panel">
      <section className="cs-box" aria-labelledby="offers-title">
        <header>
          <div>
            <h2 id="offers-title">Mes offres</h2>
            <p className="lead">
              Un changement de prix ne touche jamais une séance déjà réservée. Prix minimum {euros(space.settings.min_price_cents)}
              {space.settings.max_price_cents ? `, maximum ${euros(space.settings.max_price_cents)}` : ""}.
            </p>
          </div>
          {!editing && (
            <button type="button" className="co-btn-sm accent" onClick={() => setEditing({ id: null, value: { ...EMPTY, position: space.offers.length } })}>
              <Plus aria-hidden="true" />
              Nouvelle offre
            </button>
          )}
        </header>
        {editing && (
          <OfferForm
            initial={editing.value}
            commissionBps={space.settings.commission_bps}
            onCancel={() => setEditing(null)}
            onSave={async (value) => {
              if (editing.id) await updateOffer(editing.id, value);
              else await createOffer(value);
              notify(editing.id ? "Offre enregistrée." : "Offre créée.");
              setEditing(null);
              onChange();
            }}
          />
        )}
        {space.offers.length === 0 && !editing && <p className="lead">Aucune offre pour l’instant : crée ta première séance.</p>}
        <div className="cs-list">
          {space.offers.map((offer) => (
            <div key={offer.id} className={cn("cs-row", !offer.active && "off")}>
              <div>
                <b>{offer.title}</b>
                <div className="co-tags" style={{ marginTop: 6 }}>
                  <span className="co-tag">{durationLabel(offer.duration_minutes)}</span>
                  <span className="co-tag">{TYPE_LABELS[offer.session_type]}</span>
                  {offer.max_participants > 1 && <span className="co-tag">{offer.max_participants} participants</span>}
                  <span className="co-tag">{euros(offer.price_cents)}</span>
                  {!offer.active && <span className="co-status">Masquée</span>}
                </div>
                {offer.description && <small style={{ display: "block", marginTop: 6 }}>{offer.description}</small>}
              </div>
              <div className="co-badges">
                <button type="button" className="co-btn-sm" onClick={() => setEditing({ id: offer.id, value: { ...offer } })}>
                  <Pencil aria-hidden="true" />
                  Modifier
                </button>
                <button type="button" className="co-btn-sm" onClick={() => void toggle(offer)} aria-label={offer.active ? "Masquer l’offre" : "Réactiver l’offre"}>
                  {offer.active ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </button>
                <button type="button" className="co-btn-sm" onClick={() => void remove(offer)} aria-label={`Supprimer « ${offer.title} »`}>
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function OfferForm({
  initial,
  commissionBps,
  onCancel,
  onSave,
}: {
  initial: OfferInput;
  commissionBps: number;
  onCancel: () => void;
  onSave: (value: OfferInput) => Promise<void>;
}) {
  const [value, setValue] = useState<OfferInput>(initial);
  const [price, setPrice] = useState((initial.price_cents / 100).toFixed(2).replace(".", ","));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const priceCents = Math.round(Number(price.replace(",", ".").replace(/\s/g, "")) * 100);
  const validPrice = Number.isFinite(priceCents) && priceCents > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!validPrice) return setError("Prix invalide.");
    setBusy(true);
    setError(null);
    try {
      await onSave({ ...value, price_cents: priceCents, title: value.title.trim(), description: value.description?.trim() || null });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="cs-editable" onSubmit={submit}>
      <div className="cs-two">
        <label className="co-field">
          Titre
          <input required maxLength={80} value={value.title} placeholder="Ex. : Analyse de replay" onChange={(e) => setValue({ ...value, title: e.target.value })} />
        </label>
        <label className="co-field">
          Type de séance
          <select
            value={value.session_type}
            onChange={(e) => {
              const type = e.target.value as SessionType;
              setValue({ ...value, session_type: type, max_participants: type === "duo" ? 2 : type === "team" ? Math.max(3, value.max_participants) : 1 });
            }}
          >
            {(Object.keys(TYPE_LABELS) as SessionType[]).map((type) => (
              <option key={type} value={type}>
                {TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="co-field">
        Description
        <textarea maxLength={600} value={value.description ?? ""} placeholder="Ce que l’élève obtient pendant la séance." onChange={(e) => setValue({ ...value, description: e.target.value })} />
      </label>
      <div className="cs-three">
        <label className="co-field">
          Durée
          <select value={value.duration_minutes} onChange={(e) => setValue({ ...value, duration_minutes: Number(e.target.value) })}>
            {DURATIONS.map((d) => (
              <option key={d} value={d}>
                {durationLabel(d)}
              </option>
            ))}
          </select>
        </label>
        <label className="co-field">
          Prix de la séance (€)
          <input inputMode="decimal" required value={price} aria-invalid={!validPrice} onChange={(e) => setPrice(e.target.value)} />
        </label>
        {value.session_type === "team" && (
          <label className="co-field">
            Participants (payeur compris)
            <input type="number" min={2} max={10} value={value.max_participants} onChange={(e) => setValue({ ...value, max_participants: Number(e.target.value) })} />
          </label>
        )}
      </div>
      {validPrice && <PriceBreakdown priceCents={priceCents} commissionBps={commissionBps} />}
      <label className="co-check">
        <input type="checkbox" checked={value.active} onChange={(e) => setValue({ ...value, active: e.target.checked })} />
        <span>Offre visible et réservable</span>
      </label>
      {error && (
        <p role="alert" className="co-alert">
          {error}
        </p>
      )}
      <div className="co-badges">
        <button type="submit" className="co-btn-sm accent" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer l’offre"}
        </button>
        <button type="button" className="co-btn-sm" onClick={onCancel}>
          Annuler
        </button>
      </div>
    </form>
  );
}
