import { ArrowUpRight, Radio, Twitch } from "lucide-react";
import { Link } from "react-router-dom";
import { useI18n } from "@/contexts/AppProviders";
import { getCreators, getEvents, getLadder, getNews, getPartners } from "@/data/api";
import { useMockData } from "@/hooks/useMockData";
import { Hanko } from "@/components/ink/Ink";
import { Button } from "@/components/ui/button";
import { Reveal, SectionHeader } from "./HomeShared";

export function NewsSection() {
  const { locale, t } = useI18n();
  const items = useMockData(getNews, []);
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="01" title={t.sections.news} viewAllHref="/actualites" />
        <div className="grid gap-px overflow-hidden border border-border bg-border md:grid-cols-3">
          {items.map((item, i) => (
            <article key={item.id} className="group bg-background p-4">
              <div className={`news-visual news-visual-${i + 1} aspect-[16/9] border border-border`} />
              <div className="mt-5 flex items-center justify-between text-[10px] font-semibold uppercase text-muted-foreground">
                <span>{item.category[locale]}</span>
                <time className="tabular-nums">{item.date}</time>
              </div>
              <h3 className="mt-3 font-display text-2xl leading-tight">{item.title[locale]}</h3>
              <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{item.excerpt[locale]}</p>
            </article>
          ))}
        </div>
      </section>
    </Reveal>
  );
}

export function EventsSection() {
  const { locale, t } = useI18n();
  const items = useMockData(getEvents, []);
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="02" title={t.sections.events} viewAllHref="/events" />
        <div className="border-t border-border">
          {items.map((item) => (
            <article
              key={item.id}
              className="grid grid-cols-[58px_1fr] gap-4 border-b border-border py-5 sm:grid-cols-[72px_1fr_auto] sm:items-center"
            >
              <time className="text-center">
                <b className="block font-display text-3xl leading-none">{item.day}</b>
                <small className="text-[10px] text-muted-foreground">{item.month}</small>
              </time>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-xl">{item.title[locale]}</h3>
                  <span className="rounded-sm border border-border px-2 py-1 text-[10px] text-muted-foreground">{item.game}</span>
                  <span className={item.status === "open" ? "status-chip status-open" : "status-chip"}>
                    {item.status === "open" ? t.statusOpen : t.statusUpcoming}
                  </span>
                </div>
              </div>
              <Link
                to="/events"
                className="col-start-2 inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground sm:col-auto"
              >
                {t.bracket}
                <ArrowUpRight className="size-3.5" />
              </Link>
            </article>
          ))}
        </div>
      </section>
    </Reveal>
  );
}

export function LadderSection() {
  const { t } = useI18n();
  const rows = useMockData(getLadder, []);
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="03" title={t.sections.ladder} viewAllHref="/classement" />
        <div className="overflow-x-auto border border-border">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead className="bg-surface text-[10px] uppercase text-muted-foreground">
              <tr>
                {[t.rank, t.player, t.tier, t.lp, t.record, t.winrate, t.streak, t.champions].map((h, i) => (
                  <th key={h} className={i === 7 ? "champ-col px-4 py-3" : "px-4 py-3"}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.rank} className="border-t border-border">
                  <td className="px-4 py-4 font-display text-xl tabular-nums">{String(row.rank).padStart(2, "0")}</td>
                  <td className="px-4 py-4">
                    <div className="flex items-center gap-3">
                      <span className="grid size-8 place-items-center rounded-full bg-secondary text-[10px] font-bold">
                        {row.initials}
                      </span>
                      <span className="font-semibold">{row.handle}</span>
                      {row.live && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-bold text-primary">
                          <Radio className="size-3 animate-pulse" />
                          {t.live}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-4">{row.tier}</td>
                  <td className="px-4 py-4 font-semibold tabular-nums">{row.lp}</td>
                  <td className="px-4 py-4 tabular-nums">
                    {row.wins} / {row.losses}
                  </td>
                  <td className="px-4 py-4 tabular-nums">{row.winrate}%</td>
                  <td className="px-4 py-4 font-semibold">{row.streak}</td>
                  <td className="champ-col px-4 py-4">
                    <div className="flex gap-1">
                      {row.champions.map((c, i) => (
                        <span key={`${c}-${i}`} className="grid size-7 place-items-center rounded-sm border border-border bg-surface text-[9px]">
                          {c}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-right text-xs text-muted-foreground">{t.updated}</p>
      </section>
    </Reveal>
  );
}

export function CreatorsSection() {
  const { t } = useI18n();
  const creators = useMockData(getCreators, []);
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="04" title={t.sections.creators} viewAllHref="/createurs" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {creators.map((c) => (
            <article key={c.id} className="border border-border bg-surface p-5 transition-colors hover:border-foreground">
              <div className="flex items-start justify-between">
                <span className="grid size-16 place-items-center rounded-full bg-secondary font-display text-xl">{c.initials}</span>
                {c.live && (
                  <span className="inline-flex items-center gap-1 text-[9px] font-bold text-primary">
                    <Radio className="size-3 animate-pulse" />
                    {t.live}
                  </span>
                )}
              </div>
              <h3 className="mt-8 font-display text-2xl">{c.handle}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{c.game}</p>
              <a href={c.url} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 text-sm font-medium hover:text-primary">
                <Twitch className="size-4" />
                {t.twitch}
              </a>
            </article>
          ))}
        </div>
      </section>
    </Reveal>
  );
}

export function PartnersSection() {
  const { t } = useI18n();
  const partners = useMockData(getPartners, []);
  const doubled = [...partners, ...partners];
  return (
    <Reveal>
      <section className="site-section">
        <div className="site-container">
          <SectionHeader index="05" title={t.sections.partners} viewAllHref="/partenaires" />
        </div>
        <div className="marquee border-y border-border bg-surface py-7" tabIndex={0} aria-label={t.partnerLabel}>
          <div className="marquee-track">
            {doubled.map((p, i) => (
              <span key={`${p.id}-${i}`} className="mx-10 font-display text-2xl text-muted-foreground">
                {p.name}
              </span>
            ))}
          </div>
        </div>
      </section>
    </Reveal>
  );
}

export function RecruitmentSection() {
  const { t } = useI18n();
  return (
    <Reveal>
      <section className="site-section site-container">
        <SectionHeader index="06" title={t.sections.recruitment} viewAllHref="/recrutement" />
        <div className="grid gap-8 border border-border bg-surface p-6 sm:p-9 lg:grid-cols-[auto_1fr_auto] lg:items-center">
          <Hanko />
          <div>
            <h3 className="font-display text-4xl">{t.recruitmentTitle}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{t.recruitmentCopy}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              {t.roles.map((role) => (
                <span key={role} className="rounded-sm border border-border px-2.5 py-1 text-xs">
                  {role}
                </span>
              ))}
            </div>
          </div>
          <Button asChild size="lg">
            <Link to="/recrutement">
              {t.apply}
              <ArrowUpRight />
            </Link>
          </Button>
        </div>
      </section>
    </Reveal>
  );
}

export function UpcomingStrip() {
  const { t } = useI18n();
  return (
    <section className="site-container pb-[var(--section-gap)]">
      <div className="flex flex-col gap-3 border-y border-border py-5 sm:flex-row sm:items-center">
        <h2 className="mr-auto text-xs font-semibold uppercase tracking-[.16em] text-muted-foreground">{t.upcomingTitle}</h2>
        {(["merch", "coaching"] as const).map((key) => (
          <div
            key={key}
            aria-disabled="true"
            className="flex min-w-44 items-center justify-between gap-4 border border-border bg-surface px-4 py-3 text-muted-foreground"
          >
            <span className="font-display text-xl">{t.nav[key]}</span>
            <small className="rounded-sm border border-border px-1.5 py-0.5 text-[9px] uppercase">{t.soon}</small>
          </div>
        ))}
      </div>
    </section>
  );
}
