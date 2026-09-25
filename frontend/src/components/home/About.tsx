import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { Hanko, SnakeRing } from "@/components/ink/Ink";
import { useI18n } from "@/contexts/AppProviders";
import { HISTORY, HOME_COPY, MANIFESTO, STAFF, pick, type StaffMember } from "@/data/about";
import { initialsOf } from "@/lib/format";
import { Reveal, SectionHeader } from "./HomeShared";

/*
  « La structure » : manifeste, histoire, staff. Le contenu vient de data/about.ts.
  Animations sobres, pilotées par le défilement : les mots du manifeste s'encrent un à
  un, le trait de la frise se dessine. Avec prefers-reduced-motion, tout est déjà en place.
*/

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

function Word({ word, progress, range }: { word: string; progress: MotionValue<number>; range: [number, number] }) {
  const opacity = useTransform(progress, range, [0.16, 1]);
  return (
    <motion.span style={{ opacity }} className="mr-[.26em] inline-block">
      {word}
    </motion.span>
  );
}

function Manifesto() {
  const { locale } = useI18n();
  const reduce = useReducedMotion();
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.45"] });
  const text = pick(MANIFESTO, locale);
  const words = text.split(/\s+/);
  return (
    <div className="relative">
      <SnakeRing className="pointer-events-none absolute -right-24 top-1/2 -z-10 size-[min(80vw,480px)] -translate-y-1/2 text-foreground opacity-[.06]" />
      <div className="grid gap-8 lg:grid-cols-[auto_1fr] lg:gap-12">
        <Hanko />
        <p
          ref={ref}
          aria-label={text}
          className="max-w-4xl font-display text-3xl leading-[1.18] sm:text-5xl lg:text-6xl"
        >
          {reduce
            ? text
            : words.map((word, index) => {
                const start = index / words.length;
                return (
                  <Word
                    key={index}
                    word={word}
                    progress={scrollYProgress}
                    range={[start * 0.9, Math.min(1, start * 0.9 + 0.12)]}
                  />
                );
              })}
        </p>
      </div>
    </div>
  );
}

function History() {
  const { locale } = useI18n();
  const reduce = useReducedMotion();
  const ref = useRef<HTMLOListElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.7", "end 0.6"] });
  if (HISTORY.length === 0) return null;
  return (
    <div className="mt-24">
      <h3 className="mb-10 font-display text-2xl text-muted-foreground sm:text-3xl">{pick(HOME_COPY.about.history, locale)}</h3>
      <ol ref={ref} className="relative">
        {/* Le trait de fond, puis le trait rouge qui s'y dessine au défilement. */}
        <span aria-hidden="true" className="absolute left-3 top-0 h-full w-px bg-border sm:left-5" />
        <motion.span
          aria-hidden="true"
          style={{ scaleY: reduce ? 1 : scrollYProgress, transformOrigin: "top" }}
          className="absolute left-3 top-0 h-full w-px bg-primary sm:left-5"
        />
        {HISTORY.map((chapter, index) => (
          <motion.li
            key={index}
            initial={reduce ? false : { opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.4 }}
            transition={{ duration: reduce ? 0 : 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="relative pb-14 pl-10 last:pb-0 sm:pl-16"
          >
            <span
              aria-hidden="true"
              className="absolute left-3 top-3 size-3 -translate-x-1/2 rounded-full border-2 border-primary bg-background sm:left-5"
            />
            <p className="text-xs font-semibold uppercase tracking-[.18em] text-primary">
              {pick(HOME_COPY.about.chapter, locale)} {ROMAN[index] ?? index + 1}
              {chapter.when && <span className="ml-2 text-muted-foreground">· {chapter.when}</span>}
            </p>
            <h4 className="mt-2 font-display text-3xl leading-tight sm:text-4xl">{pick(chapter.title, locale)}</h4>
            <p className="mt-3 max-w-2xl leading-relaxed text-muted-foreground">{pick(chapter.text, locale)}</p>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

function StaffCard({ member }: { member: StaffMember }) {
  const { locale } = useI18n();
  return (
    <li className="flex w-full items-center gap-4 sm:w-64 sm:flex-col sm:text-center">
      <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-secondary font-display text-2xl sm:size-28 sm:text-3xl">
        {member.avatar ? (
          <img src={member.avatar} alt="" loading="lazy" className="size-full object-cover" />
        ) : (
          initialsOf(member.name)
        )}
      </span>
      <div>
        <p className="font-display text-2xl leading-tight">{member.name}</p>
        <p className="mt-1 text-[11px] font-semibold uppercase tracking-[.16em] text-primary">{pick(member.role, locale)}</p>
        {member.note && <p className="mt-2 text-sm text-muted-foreground">{pick(member.note, locale)}</p>}
      </div>
    </li>
  );
}

function Staff() {
  const { locale } = useI18n();
  if (STAFF.length === 0) return null;
  return (
    <div className="mt-24">
      <h3 className="mb-10 font-display text-2xl text-muted-foreground sm:text-3xl">{pick(HOME_COPY.about.staff, locale)}</h3>
      <ul className="flex flex-wrap gap-x-10 gap-y-8">
        {STAFF.map((member) => (
          <StaffCard key={member.name} member={member} />
        ))}
      </ul>
    </div>
  );
}

export function AboutSection() {
  const { locale } = useI18n();
  return (
    <section className="site-section site-container">
      <Reveal>
        <SectionHeader index="01" title={pick(HOME_COPY.about.title, locale)} />
      </Reveal>
      <Manifesto />
      <History />
      <Staff />
    </section>
  );
}
