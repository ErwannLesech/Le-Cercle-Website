import { useEffect, useState, type FormEvent } from "react";
import { Field, inputClass } from "@/components/admin/Field";
import { useToast } from "@/components/feedback/Toast";
import { Flag } from "@/components/teams/Flag";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/contexts/AppProviders";
import { updateMyProfile, type MyPlayer, type Player } from "@/data/teams";
import { cn } from "@/lib/utils";

/*
  Identité du joueur, réglée par lui-même depuis la page Compte : pseudo, pays
  (2 lettres) et date d'arrivée au Cercle. Décision développeur du 2026-09-30, à
  valider avec le client. Le bouton n'apparaît que lorsqu'il y a quelque chose à
  enregistrer, pour garder la page sobre.
*/

type Form = { handle: string; country: string; joined_on: string };

const fromPlayer = (player: Player): Form => ({
  handle: player.handle,
  country: (player.country ?? "").toUpperCase(),
  joined_on: player.joined_on ?? "",
});

export function MyProfileForm({ player, onSaved }: { player: Player; onSaved: (player: MyPlayer) => void }) {
  const { t } = useI18n();
  const { notify } = useToast();
  const text = t.accountPage.profile;
  const [form, setForm] = useState<Form>(() => fromPlayer(player));
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => setForm(fromPlayer(player)), [player]);

  const initial = fromPlayer(player);
  const dirty = (Object.keys(form) as (keyof Form)[]).some((key) => form[key] !== initial[key]);
  const today = new Date().toISOString().slice(0, 10);

  const update = (key: keyof Form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (!form.handle.trim()) next.handle = text.emptyHandle;
    if (form.country.trim() && !/^[A-Za-z]{2}$/.test(form.country.trim())) next.country = text.invalidCountry;
    if (form.joined_on && form.joined_on > today) next.joined_on = text.invalidDate;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    try {
      onSaved(
        await updateMyProfile({
          handle: form.handle.trim(),
          country: form.country.trim() || null,
          joined_on: form.joined_on || null,
        }),
      );
      notify(text.saved);
    } catch {
      notify(text.failed, "error");
    } finally {
      setSaving(false);
    }
  };

  const invalid = (key: keyof Form) => ({
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `profile-${key}-message` : undefined,
  });

  return (
    <form onSubmit={submit} noValidate className="mt-5 grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_6rem_10rem]">
      <Field id="profile-handle" label={text.handle} error={errors.handle}>
        <input
          id="profile-handle"
          value={form.handle}
          maxLength={60}
          onChange={(e) => update("handle", e.target.value)}
          className={cn(inputClass, "h-10")}
          {...invalid("handle")}
        />
      </Field>
      <Field id="profile-country" label={text.country} error={errors.country}>
        <div className="relative">
          <input
            id="profile-country"
            value={form.country}
            maxLength={2}
            placeholder={text.countryPlaceholder}
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(e) => update("country", e.target.value.toUpperCase())}
            className={cn(inputClass, "h-10 pr-9 uppercase")}
            {...invalid("country")}
          />
          <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center">
            <Flag country={form.country} className="h-3.5 w-auto rounded-[2px]" />
          </span>
        </div>
      </Field>
      <Field id="profile-joined_on" label={text.joined} error={errors.joined_on}>
        <input
          id="profile-joined_on"
          type="date"
          value={form.joined_on}
          max={today}
          onChange={(e) => update("joined_on", e.target.value)}
          className={cn(inputClass, "h-10")}
          {...invalid("joined_on")}
        />
      </Field>
      {dirty && (
        <div className="sm:col-span-3">
          <Button type="submit" size="sm" disabled={saving}>
            {saving ? text.saving : text.save}
          </Button>
        </div>
      )}
    </form>
  );
}
