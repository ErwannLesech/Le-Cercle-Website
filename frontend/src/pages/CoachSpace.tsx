import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { AvailabilityEditor, OffersEditor, ProfileEditor } from "@/components/coaching/CoachEditors";
import { useToast } from "@/components/feedback/Toast";
import { useAuth } from "@/contexts/AppProviders";
import {
  coachBookingAction,
  fetchCoachBookings,
  fetchCoachSelf,
  formatDateTime,
  formatDuration,
  formatPrice,
  saveSessionNote,
  submitCoachProfile,
  type Booking,
  type CoachAction,
  type CoachSelf,
} from "@/data/coaching";
import { ApiError } from "@/data/http";
import { useAsync } from "@/hooks/useAsync";
import { usePageMeta } from "@/hooks/usePageMeta";

/*
  Espace du coach (Lot 2) : séances à traiter, profil, offres, disponibilités. En français comme
  l'administration. Un profil passe de « brouillon » à « en attente » (soumis) puis « actif » (validé
  par l'administration, seul état où il est public et réservable).
*/

type Tab = "bookings" | "profile" | "offers" | "availability";
const TABS: { key: Tab; label: string }[] = [
  { key: "bookings", label: "Séances" },
  { key: "profile", label: "Profil" },
  { key: "offers", label: "Offres" },
  { key: "availability", label: "Disponibilités" },
];

const STATUS_LABEL: Record<CoachSelf["status"], string> = {
  draft: "Brouillon : pas encore visible sur le site.",
  pending: "En attente de validation par Le Cercle.",
  active: "Profil actif : visible et réservable.",
  suspended: "Profil suspendu par Le Cercle : contacte l’équipe.",
};

const MISSING_LABEL: Record<string, string> = {
  headline_and_bio: "une accroche et une présentation",
  roles: "au moins un poste coaché",
  siret: "ton SIRET (coach indépendant)",
  offer: "au moins une offre active",
  availability: "au moins une plage de disponibilité",
};

const BOOKING_STATUS: Record<Booking["status"], string> = {
  awaiting_guardian: "En attente du représentant légal",
  pending_coach: "À confirmer",
  awaiting_payment: "En attente de paiement",
  confirmed: "Confirmée",
  completed: "Terminée",
  cancelled: "Annulée",
  no_show: "Absence de l’élève",
};

function NoteEditor({ booking, onSaved }: { booking: Booking; onSaved: () => void }) {
  const { notify } = useToast();
  const [content, setContent] = useState(booking.session_note ?? "");
  const [shared, setShared] = useState(false);
  return (
    <form
      className="co-fields"
      style={{ gridColumn: "1 / -1" }}
      onSubmit={async (event) => {
        event.preventDefault();
        try {
          await saveSessionNote(booking.id, content, shared);
          notify("Compte rendu enregistré.");
          onSaved();
        } catch (error) {
          notify(error instanceof Error ? error.message : "Erreur", "error");
        }
      }}
    >
      <label>
        Compte rendu et devoirs
        <textarea rows={3} maxLength={5000} required value={content} onChange={(e) => setContent(e.target.value)} />
      </label>
      <label className="co-check">
        <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
        <span>Partager avec l’élève</span>
      </label>
      <button type="submit" className="btn btn-ink btn-sm" style={{ alignSelf: "flex-start" }}>
        Enregistrer
      </button>
    </form>
  );
}

function BookingsTab() {
  const { notify } = useToast();
  const { data, error, loading, reload } = useAsync(fetchCoachBookings, []);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const act = async (booking: Booking, action: CoachAction) => {
    const reason = action === "decline" || action === "cancel" ? (window.prompt("Motif (facultatif)") ?? undefined) : undefined;
    try {
      await coachBookingAction(booking.id, action, reason || undefined);
      reload();
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : "Erreur", "error");
    }
  };
  if (loading) return <p role="status">Chargement…</p>;
  if (error || !data) return <p role="alert">Impossible de charger les séances.</p>;
  if (data.length === 0) return <p className="notice">Aucune réservation pour l’instant.</p>;
  const now = Date.now();
  return (
    <ul className="co-list">
      {data.map((booking) => {
        const ended = new Date(booking.ends_at).getTime() <= now;
        const open = ["awaiting_guardian", "pending_coach", "awaiting_payment", "confirmed"].includes(booking.status);
        return (
          <li key={booking.id} className="co-booking" style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <div>
              <h3>
                <span
                  className={`co-status ${booking.status === "confirmed" || booking.status === "completed" ? "is-confirmed" : booking.status === "pending_coach" ? "is-pending" : booking.status === "cancelled" || booking.status === "no_show" ? "is-cancelled" : "is-guardian"}`}
                >
                  {BOOKING_STATUS[booking.status]}
                </span>
                {booking.offer_title}
              </h3>
              <p className="meta">
                {booking.student_name} · {formatDateTime(booking.starts_at, "fr")} · {formatDuration(booking.duration_minutes)} ·{" "}
                {formatPrice(booking.price_cents, "fr", "Gratuit")}
              </p>
              {booking.student_note && <p style={{ margin: "6px 0 0" }}>« {booking.student_note} »</p>}
            </div>
            <div className="actions">
              {booking.status === "pending_coach" && (
                <>
                  <button type="button" className="btn btn-ink btn-sm" onClick={() => act(booking, "confirm")}>
                    Confirmer
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => act(booking, "decline")}>
                    Refuser
                  </button>
                </>
              )}
              {booking.status === "confirmed" && !ended && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => act(booking, "cancel")}>
                  Annuler
                </button>
              )}
              {booking.status === "confirmed" && ended && (
                <>
                  <button type="button" className="btn btn-ink btn-sm" onClick={() => act(booking, "complete")}>
                    Terminée
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => act(booking, "no-show")}>
                    Élève absent
                  </button>
                </>
              )}
              {open === false && booking.status !== "cancelled" && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNoteFor(noteFor === booking.id ? null : booking.id)}>
                  Compte rendu
                </button>
              )}
            </div>
            {noteFor === booking.id && <NoteEditor booking={booking} onSaved={() => { setNoteFor(null); reload(); }} />}
          </li>
        );
      })}
    </ul>
  );
}

export function CoachSpace() {
  const { user, authReady } = useAuth();
  const { notify } = useToast();
  usePageMeta("Espace coach - Le Cercle", undefined, { noindex: true });
  const [tab, setTab] = useState<Tab>("bookings");
  const { data: coach, error, loading, reload } = useAsync(() => (user ? fetchCoachSelf() : Promise.resolve(null)), [user?.id]);

  if (!authReady) return <main id="main-content" className="wrap psec" role="status">Chargement…</main>;
  if (!user) return <Navigate to={`/connexion?next=${encodeURIComponent("/coaching/espace")}`} replace />;
  if (error instanceof ApiError && error.status === 403)
    return (
      <main id="main-content" className="wrap psec">
        <p className="notice">
          Tu n’as pas de profil de coach. Pour en ouvrir un, contacte l’équipe du Cercle.
          <Link className="btn btn-ghost" to="/coaching">
            Voir les coachs
          </Link>
        </p>
      </main>
    );
  if (loading || !coach)
    return (
      <main id="main-content" className="wrap psec" role="status">
        {error ? "Impossible de charger ton espace coach." : "Chargement…"}
      </main>
    );

  const submit = async () => {
    try {
      await submitCoachProfile();
      notify("Profil soumis à la validation.");
      reload();
    } catch (caught) {
      const missing = caught instanceof ApiError && Array.isArray(caught.detail?.missing) ? (caught.detail.missing as string[]) : [];
      notify(
        missing.length
          ? `Il manque : ${missing.map((key) => MISSING_LABEL[key] ?? key).join(", ")}.`
          : caught instanceof Error
            ? caught.message
            : "Erreur",
        "error",
      );
    }
  };

  return (
    <main id="main-content" className="wrap psec">
      <p className="eyebrow">Coaching</p>
      <h1 style={{ font: "400 clamp(36px,5vw,56px)/1 var(--display)", margin: "0 0 14px" }}>Espace coach</h1>

      <div className="co-banner" role="status" style={{ flexWrap: "wrap" }}>
        <span>{STATUS_LABEL[coach.status]}</span>
        {coach.status === "active" && (
          <Link to={`/coaching/${coach.slug}`} className="btn btn-ghost btn-sm">
            Voir mon profil public
          </Link>
        )}
        {coach.status === "draft" && (
          <button type="button" className="btn btn-accent btn-sm" onClick={submit}>
            Soumettre à la validation
          </button>
        )}
      </div>
      {coach.status === "draft" && coach.missing.length > 0 && (
        <p className="co-tz" style={{ marginBottom: 16 }}>
          Avant de soumettre : {coach.missing.map((key) => MISSING_LABEL[key] ?? key).join(", ")}.
        </p>
      )}

      <div className="co-filters" role="tablist" aria-label="Espace coach">
        {TABS.map(({ key, label }) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className="chip" aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "bookings" && <BookingsTab />}
        {tab === "profile" && <ProfileEditor key={coach.status + coach.display_name} coach={coach} onSaved={() => reload()} />}
        {tab === "offers" && <OffersEditor coach={coach} onChanged={reload} />}
        {tab === "availability" && <AvailabilityEditor />}
      </div>
    </main>
  );
}
