import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/contexts/AppProviders";
import { RM } from "@/lib/motion";

/*
  Le gong cliquable de la page Recrutement (kit : « son “DONG” en WebAudio, aucun fichier audio »). Le son est
  synthétisé (six partiels qui s'éteignent) ; le disque oscille et trois anneaux se propagent (animations CSS,
  cf. .gong dans da.css - rejouées en changeant la clé).
*/

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };

function playGong(context: AudioContext) {
  const now = context.currentTime;
  const out = context.createGain();
  out.gain.value = 0.22;
  out.connect(context.destination);
  const partials: [number, number][] = [
    [82, 1],
    [164.5, 0.5],
    [247, 0.32],
    [331, 0.22],
    [412, 0.14],
    [523, 0.08],
  ];
  partials.forEach(([frequency, amplitude], index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency * 1.012, now);
    oscillator.frequency.exponentialRampToValueAtTime(frequency, now + 1.2);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(amplitude, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 4.5 - index * 0.4);
    oscillator.connect(gain);
    gain.connect(out);
    oscillator.start(now);
    oscillator.stop(now + 5);
  });
}

export function Gong() {
  const { t } = useI18n();
  const context = useRef<AudioContext | null>(null);
  const [strikes, setStrikes] = useState(0);

  // Un premier coup silencieux à l'arrivée, pour montrer que le gong vit (comme le prototype).
  useEffect(() => {
    if (RM) return;
    const timer = window.setTimeout(() => setStrikes((count) => count + 1), 1600);
    return () => window.clearTimeout(timer);
  }, []);

  function strike() {
    try {
      const Audio = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
      if (Audio) {
        context.current ??= new Audio();
        void context.current.resume();
        playGong(context.current);
      }
    } catch {
      // Pas de son (navigateur sans WebAudio, lecture bloquée) : l'animation suffit.
    }
    setStrikes((count) => count + 1);
  }

  return (
    <button className="gong" type="button" onClick={strike} aria-label={t.da.gongLabel}>
      <img className="gf" src="/img/gong_frame.webp" alt="" />
      {/* `key` : un nouveau coup rejoue l'oscillation du disque et la propagation des anneaux. */}
      <span key={strikes} className={strikes > 0 ? "gong-fx struck" : "gong-fx"}>
        <img className="gd" src="/img/gong_disc.webp" alt="" />
        <span className="ring" />
        <span className="ring" />
        <span className="ring" />
      </span>
      <span className="hint">{t.da.gongHint}</span>
    </button>
  );
}
