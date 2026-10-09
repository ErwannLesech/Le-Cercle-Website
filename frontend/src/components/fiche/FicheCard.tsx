import { useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import { FaDiscord, FaInstagram, FaTiktok, FaTwitch, FaXTwitter, FaYoutube } from "react-icons/fa6";
import { Globe, X } from "lucide-react";
import { CertifiedBadge } from "@/components/teams/CertifiedBadge";
import { Flag } from "@/components/teams/Flag";
import { useI18n } from "@/contexts/AppProviders";
import { ficheSubtitle, isFicheEmpty, type Fiche, type FicheAccount, type FicheChampion, type FicheQueue } from "@/lib/fiche";
import { formatDate, initialsOf } from "@/lib/format";
import { PLAYER_SOCIAL_LABEL, type PlayerSocialNetwork } from "@/data/teams";

/*
  La fiche joueur de la DA (kit : squelette JSX de js/fiche-adapter.js, classes de css/le-cercle.css).
  Servie en modale centrée (FicheHost) et en aperçu en direct sur la page Compte (`withClose` absent).
*/

const SOCIAL_ICON: Record<PlayerSocialNetwork, ComponentType<{ className?: string }>> = {
  twitch: FaTwitch,
  youtube: FaYoutube,
  x: FaXTwitter,
  instagram: FaInstagram,
  tiktok: FaTiktok,
  discord: FaDiscord,
  website: Globe,
};

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="fi-sec">
      <h3>
        <span>{title}</span>
      </h3>
      {children}
    </section>
  );
}

/** Pastille de champion : la vignette Data Dragon quand on l'a, sinon les deux premières lettres. */
function Champ({ champion }: { champion: FicheChampion }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="champ">
      <i aria-hidden="true">
        {champion.iconUrl && !failed ? (
          <img src={champion.iconUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        ) : (
          champion.label.slice(0, 2)
        )}
      </i>
      {champion.label}
    </span>
  );
}

function Chips({ list }: { list: FicheChampion[] }) {
  return (
    <div className="fi-chips">
      {list.map((champion) => (
        <Champ key={champion.label} champion={champion} />
      ))}
    </div>
  );
}

function QueueBox({ label, queue, hot }: { label: string; queue: FicheQueue | null; hot?: boolean }) {
  const { t } = useI18n();
  if (!queue)
    return (
      <div className="qbox">
        <b>{label}</b>
        <span className="qm">{t.teams.unranked}</span>
      </div>
    );
  const games = queue.wins + queue.losses;
  return (
    <div className={hot ? "qbox hot" : "qbox"}>
      <b>{label}</b>
      <span className="qt">
        <span className="crest" aria-hidden="true">
          {queue.emblemUrl ? <img src={queue.emblemUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : queue.tier[0]}
        </span>
        <strong>{queue.tier}</strong> · {queue.lp} {t.lp}
      </span>
      {games > 0 && (
        <>
          <span className="qm">
            {queue.wins}V / {queue.losses}D · {queue.winrate === null ? "-" : `${queue.winrate} %`}
          </span>
          <span className="wr" aria-hidden="true">
            <i style={{ width: `${queue.winrate ?? 0}%` }} />
          </span>
        </>
      )}
    </div>
  );
}

function SummonerIcon({ account }: { account: FicheAccount }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="av sm">
      {account.iconUrl && !failed ? (
        <img src={account.iconUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        account.id[0]?.toUpperCase()
      )}
    </span>
  );
}

function Account({ account }: { account: FicheAccount }) {
  const { t } = useI18n();
  return (
    <div className="acc">
      <div className="acc-h">
        <SummonerIcon account={account} />
        <div>
          <b>{account.id}</b>
          {account.level != null && <small>{t.teams.level.replace("%s", String(account.level))}</small>}
        </div>
        {account.inGame && <span className="status-chip status-open ml-auto">{t.teams.inGame}</span>}
      </div>
      <div className="qgrid">
        <QueueBox label="SoloQ" queue={account.solo} hot />
        <QueueBox label="Flex" queue={account.flex} />
      </div>
    </div>
  );
}

export function FicheCard({ fiche, onClose }: { fiche: Fiche; onClose?: () => void }) {
  const { t } = useI18n();
  const [avatarFailed, setAvatarFailed] = useState(false);
  const subtitle = ficheSubtitle(fiche);
  const headStyle = fiche.team?.color ? ({ "--c": fiche.team.color } as CSSProperties) : undefined;

  return (
    <div className="fcard">
      {onClose && (
        <button type="button" className="ico fi-x" onClick={onClose} aria-label={t.teams.closePlayer} data-autofocus>
          <X aria-hidden="true" className="size-6" />
        </button>
      )}
      <header className="fi-head" style={headStyle}>
        <span className="av lg">
          {fiche.avatar && !avatarFailed ? (
            <img src={fiche.avatar} alt="" referrerPolicy="no-referrer" onError={() => setAvatarFailed(true)} />
          ) : (
            initialsOf(fiche.name)
          )}
        </span>
        <div className="min-w-0">
          <h2>
            {fiche.name}
            {fiche.certified && <CertifiedBadge className="ml-2" />}
            <Flag country={fiche.country} className="fi-flag" />
          </h2>
          <p className="fi-sub">{subtitle || t.da.fiche.member}</p>
          {fiche.joinedOn && <p className="fi-since">{t.teams.since.replace("%s", formatDate(fiche.joinedOn))}</p>}
        </div>
        {fiche.team && (
          // Le logo de l'équipe tel que téléversé ; à défaut, le logo du Cercle (encre : inversé en thème sombre).
          <img
            className={fiche.team.logoUrl ? "fi-tl" : "fi-tl ink"}
            src={fiche.team.logoUrl ?? "/img/logo.webp"}
            alt=""
            referrerPolicy="no-referrer"
          />
        )}
      </header>

      <div className="fi-body">
        {fiche.quote && <blockquote className="fi-quote">« {fiche.quote} »</blockquote>}
        {fiche.bio && (
          <Sec title={t.da.fiche.presentation}>
            <p className="fi-bio">{fiche.bio}</p>
          </Sec>
        )}
        {fiche.sig.length > 0 && (
          <Sec title={t.teams.signatureTitle}>
            <Chips list={fiche.sig} />
          </Sec>
        )}
        {fiche.highlight && (
          <Sec title={t.teams.highlightTitle}>
            <p className="fi-bio">{fiche.highlight}</p>
          </Sec>
        )}
        {fiche.arrival && (
          <Sec title={t.teams.arrivalTitle}>
            <p className="fi-bio">{fiche.arrival}</p>
          </Sec>
        )}
        {fiche.accounts.length > 0 && (
          <Sec title={t.teams.accountsTitle}>
            {fiche.accounts.map((account) => (
              <Account key={account.id} account={account} />
            ))}
          </Sec>
        )}
        {fiche.recent.length > 0 && (
          <Sec title={t.teams.recentChampions}>
            <Chips list={fiche.recent} />
          </Sec>
        )}
        {fiche.socials.length > 0 && (
          <Sec title={t.da.fiche.socials}>
            <div className="fi-chips">
              {fiche.socials.map(({ network, url }) => {
                const Icon = SOCIAL_ICON[network];
                return (
                  <a key={network} className="champ" href={url} target="_blank" rel="noopener noreferrer">
                    <Icon className="size-4" />
                    {PLAYER_SOCIAL_LABEL[network]}
                    <span className="sr-only"> - {t.external}</span>
                  </a>
                );
              })}
            </div>
          </Sec>
        )}
        {isFicheEmpty(fiche) && <p className="fi-empty">{t.teams.noStory}</p>}
      </div>
    </div>
  );
}
