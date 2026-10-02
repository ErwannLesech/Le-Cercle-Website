import type { LogoHandle } from "@/lib/motion";

/*
  Le logo serpent-C tracé au pinceau (kit d'intégration d'Aton : js/logo-painter.js ; canvas, aucune
  dépendance). On trace les deux lignes du logo (corps de la queue vers le cou, puis tête, en un seul mouvement) en trait
  épais et flou sur un canvas « masque », puis on révèle logo_full.webp dessous (composition source-in).
    state.p = avancée du tracé (0 → 1) ; state.f = fondu final vers l'image nette (0 → 1).
  Sans animation (prefers-reduced-motion), laisser p = f = 1. Le canvas prend la largeur CSS qu'on lui
  donne, la hauteur suit le ratio. En thème sombre, mettre la classe `.ink` sur le canvas.
*/

export type LogoLines = {
  viewBox?: [number, number];
  body: string;
  head: string;
  bodyWidth?: number;
  headWidth?: number;
};

const FALLBACK_VIEWBOX: [number, number] = [1485, 1437];

export function logoPainter(canvas: HTMLCanvasElement, lines: LogoLines, src = "/img/logo_full.webp"): LogoHandle {
  const [VW, VH] = lines.viewBox ?? FALLBACK_VIEWBOX;
  const ctx = canvas.getContext("2d");
  const mask = document.createElement("canvas");
  const mc = mask.getContext("2d");
  const state = { p: 1, f: 1 };
  if (!ctx || !mc) return { state, draw: () => {}, destroy: () => {} };

  const pathBody = new Path2D(lines.body);
  const pathHead = new Path2D(lines.head);

  // Longueur des tracés, mesurée sur un <path> SVG hors DOM.
  const probe = document.createElementNS("http://www.w3.org/2000/svg", "path");
  probe.setAttribute("d", lines.body);
  const lengthBody = probe.getTotalLength();
  probe.setAttribute("d", lines.head);
  const lengthHead = probe.getTotalLength();
  const total = lengthBody + lengthHead;
  const bodyWidth = lines.bodyWidth ?? 340;
  const headWidth = lines.headWidth ?? 620;

  const img = new Image();
  img.decoding = "async";
  img.src = src;

  function draw() {
    if (!ctx || !mc) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width * dpr);
    const h = Math.round((w * VH) / VW);
    if (canvas.width !== w) {
      canvas.width = mask.width = w;
      canvas.height = mask.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    if (!img.complete || !img.naturalWidth) return;
    const k = w / VW;

    if (state.f < 1) {
      mc.globalCompositeOperation = "source-over";
      mc.clearRect(0, 0, w, h);
      mc.save();
      mc.scale(k, k);
      mc.lineCap = "round";
      mc.lineJoin = "round";
      mc.strokeStyle = "#000";
      mc.shadowColor = "#000";
      mc.shadowBlur = 22 * dpr;
      const drawn = state.p * total;
      const body = Math.min(1, drawn / lengthBody);
      const head = Math.max(0, (drawn - lengthBody) / lengthHead);
      if (body > 0) {
        // Le corps est tracé de la queue (en bas) vers le cou : la pointe du trait avance comme un serpent qui s'enroule,
        // et la tête, tracée dans la foulée, arrive en dernier au bout du même mouvement. Le tracé du kit va du cou
        // à la queue : on le parcourt à l'envers en décalant le motif de tirets (décalage = longueur tracée - longueur totale).
        const length = lengthBody * body;
        mc.setLineDash([length, lengthBody + 20]);
        mc.lineDashOffset = length - lengthBody;
        mc.lineWidth = bodyWidth;
        mc.stroke(pathBody);
        mc.lineDashOffset = 0;
      }
      if (head > 0) {
        // Le trait s'épaissit du corps vers la tête au lieu de gonfler d'un coup quand la tête commence.
        const grow = Math.min(1, head / 0.4);
        mc.setLineDash([lengthHead * head, lengthHead + 20]);
        mc.lineWidth = bodyWidth + (headWidth - bodyWidth) * grow * grow * (3 - 2 * grow);
        mc.stroke(pathHead);
      }
      mc.restore();
      mc.globalCompositeOperation = "source-in";
      mc.drawImage(img, 0, 0, w, h);
      ctx.drawImage(mask, 0, 0);
    }
    if (state.f > 0) {
      ctx.globalAlpha = state.f;
      ctx.drawImage(img, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
  }

  img.onload = draw;
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);

  return {
    state,
    draw,
    destroy() {
      observer.disconnect();
      img.onload = null;
    },
  };
}
