import { useState, type ComponentType } from "react";
import { FaDiscord, FaInstagram, FaTiktok, FaTwitch, FaXTwitter, FaYoutube } from "react-icons/fa6";
import { ArrowUpRight, Globe } from "lucide-react";
import { useI18n } from "@/contexts/AppProviders";
import {
  localizedCreator,
  socialLinks,
  twitchUrl,
  type Creator,
  type SocialNetwork,
} from "@/data/creators";
import { cn } from "@/lib/utils";

/*
  Deux présentations : la fiche du roster (tous les créateurs, avec leurs réseaux) et
  l'encart « en direct » (mis en avant, seulement quand quelqu'un est en live). Les liens
  sont explicites (Twitch, puis un pictogramme par réseau) : une fiche a plusieurs
  destinations, elle n'est donc pas cliquable en entier.
*/

const SOCIAL_ICON: Record<SocialNetwork, ComponentType<{ className?: string }>> = {
  youtube: FaYoutube,
  x: FaXTwitter,
  instagram: FaInstagram,
  tiktok: FaTiktok,
  discord: FaDiscord,
  website: Globe,
};

/** Avatar rond ; à défaut d'image (ou si elle ne charge pas) : les initiales du pseudo. */
export function CreatorAvatar({
  creator,
  className,
}: {
  creator: Pick<Creator, "handle" | "avatar_url" | "is_live">;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = creator.avatar_url && failed !== creator.avatar_url ? creator.avatar_url : null;
  return (
    <span
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-secondary font-display",
        // Anneau rouge autour de l'avatar d'un créateur en direct, comme sur Twitch.
        creator.is_live && "ring-2 ring-primary ring-offset-2 ring-offset-surface",
        className,
      )}
    >
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(creator.avatar_url)}
          className="size-full object-cover"
        />
      ) : (
        creator.handle.slice(0, 2).toUpperCase()
      )}
    </span>
  );
}

export function LiveBadge({ className, label }: { className?: string; label?: string }) {
  const { t } = useI18n();
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-primary", className)}>
      <span aria-hidden="true" className="relative flex size-2">
        <span className="absolute inset-0 rounded-full bg-primary motion-safe:animate-ping" />
        <span className="relative size-2 rounded-full bg-primary" />
      </span>
      {label ?? t.live}
    </span>
  );
}

/** « Streamer · League of Legends » (chaque morceau est facultatif). */
function CreatorMeta({ creator }: { creator: Creator }) {
  const { locale } = useI18n();
  const parts = [localizedCreator(creator, locale).role, creator.game].filter(Boolean);
  if (parts.length === 0) return null;
  return <small className="ccard-meta">{parts.join(" · ")}</small>;
}

function TwitchLink({ creator, className }: { creator: Creator; className?: string }) {
  const { t } = useI18n();
  return (
    <a
      href={twitchUrl(creator.twitch_login)}
      target="_blank"
      rel="noopener"
      aria-label={`${t.creators.watchChannel.replace("%s", creator.handle)} - ${t.external}`}
      className={cn(
        "group/link inline-flex items-center gap-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <FaTwitch className="size-4" />
      <span className="border-b border-transparent group-hover/link:border-primary group-hover/link:text-primary">Twitch</span>
      <ArrowUpRight className="size-4 transition-transform group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5 group-hover/link:text-primary" />
    </a>
  );
}

/** Pictogrammes des autres réseaux du créateur (rien si aucun n'est renseigné). */
export function SocialLinks({ creator }: { creator: Creator }) {
  const { t } = useI18n();
  const links = socialLinks(creator);
  if (links.length === 0) return null;
  return (
    <ul aria-label={t.creators.socialsLabel.replace("%s", creator.handle)} className="flex items-center gap-1">
      {links.map(({ network, url }) => {
        const Icon = SOCIAL_ICON[network];
        const name = t.creators.socialNames[network];
        return (
          <li key={network}>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${t.creators.onNetwork.replace("%s", creator.handle).replace("%s", name)} - ${t.external}`}
              title={name}
              className="grid size-9 place-items-center rounded-sm text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className="size-[18px]" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** Fiche du roster (kit : `.ccard`) : visuel, pseudo, spécialité, présentation, puis la chaîne Twitch et les autres réseaux. */
export function CreatorCard({ creator }: { creator: Creator }) {
  const { locale } = useI18n();
  const { description } = localizedCreator(creator, locale);
  const [failed, setFailed] = useState<string | null>(null);
  const photo = creator.avatar_url && failed !== creator.avatar_url ? creator.avatar_url : null;
  return (
    <article className={cn("ccard", creator.is_live && "is-live")}>
      <div className="ph">
        {photo ? (
          <img
            className="photo"
            src={photo}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(creator.avatar_url)}
          />
        ) : (
          <>
            <img className="blot ink" src="/img/blot_soft.webp" alt="" loading="lazy" />
            <span aria-hidden="true">{creator.handle.slice(0, 2).toUpperCase()}</span>
          </>
        )}
        {creator.is_live && <LiveBadge className="ccard-live" />}
      </div>
      <div className="t">
        <b>{creator.handle}</b>
        <CreatorMeta creator={creator} />
        {description && <p className="ccard-desc">{description}</p>}
        <div className="ccard-links">
          <TwitchLink creator={creator} />
          <SocialLinks creator={creator} />
        </div>
      </div>
    </article>
  );
}

/** Encart « en direct » : un grand panneau par créateur en live, avec l'accès direct à sa chaîne. */
export function LiveCard({ creator }: { creator: Creator }) {
  const { t } = useI18n();
  return (
    <article className="live-feature">
      <CreatorAvatar creator={creator} className="size-20 text-2xl sm:size-24 sm:text-3xl" />
      <div className="min-w-0 flex-1">
        {/* Pas de badge ici : le titre « En direct » de la section le porte déjà. */}
        <h3>{creator.handle}</h3>
        <CreatorMeta creator={creator} />
      </div>
      <a
        className="btn btn-ink"
        href={twitchUrl(creator.twitch_login)}
        target="_blank"
        rel="noopener"
        aria-label={`${t.creators.watchChannel.replace("%s", creator.handle)} - ${t.external}`}
      >
        <FaTwitch />
        {t.creators.watch}
        <ArrowUpRight className="size-4" />
      </a>
    </article>
  );
}
