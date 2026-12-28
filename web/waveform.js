import { clamp, fitCanvas, fmt } from "./dom.js";

/** Tranches gardées par morceau pour la vue d'ensemble. */
export const WAVE_COLUMNS = 1200;
/** Vue rapprochée : secondes visibles de chaque côté de la tête de lecture. */
const ZOOM_S = 4;
/** Barreaux de l'afficheur, en pixels de la page. */
const BAR = { pitch: 6, width: 3 };
/** Du fond vers l'avant : grave rouge, voix et mélodie ambre et lumineuses, aigus au cœur. */
const LAYERS = [
  { name: "low", height: 0.96, color: "#f0502a", glow: 0 },
  { name: "mid", height: 0.74, color: "#ffb443", glow: 9 },
  { name: "high", height: 0.42, color: "#fff3d9", glow: 0 },
];
/** Vue d'ensemble. `contrast` creuse l'écart entre passages calmes et forts : on repère couplets et refrains. */
const OVERVIEW = { contrast: 1.8, margin: 4 };
const PAINT = { mesh: "rgb(255 180 67 / 0.05)", glow: "#ff9a1f", beat: "#ffe7bd", head: "#fff6e4", played: "#ffb443", ahead: "#5a4120" };

/** Sommet de la courbe sur `count` tranches égales. */
export function peaks(curve, count) {
  return Float32Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * curve.length) / count);
    const to = Math.max(from + 1, Math.floor(((i + 1) * curve.length) / count));
    let peak = 0;
    for (let k = from; k < Math.min(to, curve.length); k++) peak = Math.max(peak, curve[k]);
    return peak;
  });
}

/** Courbe ramenée à son maximum, de 0 à 1. */
export function normalizedPeak(curve) {
  const top = curve.reduce((a, b) => Math.max(a, b), 0);
  return top > 0 ? curve.map((v) => v / top) : curve;
}

/** Maximum d'une courbe entre deux instants, 0 en dehors du morceau. */
export function maxBetween(curve, rate, from, to) {
  let max = 0;
  const end = Math.min(curve.length, Math.max(Math.floor(from * rate) + 1, Math.floor(to * rate)));
  for (let i = Math.max(0, Math.floor(from * rate)); i < end; i++) max = Math.max(max, curve[i]);
  return max;
}

/**
 * Barre de lecture à deux vues, en barreaux lumineux comme un afficheur fluorescent de chaîne hi-fi : en haut le passage en cours défile sous une tête fixe, battements
 * marqués ; en bas le morceau entier, sous un curseur natif transparent qui garde clavier et lecteur d'écran.
 */
export class Waveform {
  /** `onSeek` : instant du morceau cliqué dans la vue rapprochée, en secondes. */
  constructor(root, { onSeek }) {
    [this.zoom, this.overview] = root.querySelectorAll("canvas");
    this.range = root.querySelector("input");
    this.hint = root.querySelector("output");
    Object.assign(this, { rhythm: null, position: 0, duration: 0, speed: 1, drawn: "", shapes: null });
    this.zoom.addEventListener("click", (e) => {
      const box = this.zoom.getBoundingClientRect();
      const away = ((e.clientX - box.left) / box.width - 0.5) * 2 * ZOOM_S;
      if (this.duration) onSeek(clamp(this.position + away, 0, this.duration));
    });
    this.range.addEventListener("pointermove", (e) => this.point(e));
    this.range.addEventListener("pointerleave", () => { this.hint.hidden = true; });
    this.fit();
    new ResizeObserver(() => this.fit()).observe(root);
  }

  show(rhythm) {
    this.rhythm = rhythm;
    this.fit();
  }

  fit() {
    fitCanvas(this.zoom);
    fitCanvas(this.overview);
    this.shapes = [this.paintOverview(PAINT.ahead), this.paintOverview(PAINT.played)];
    this.drawn = "";
    this.draw();
  }

  update(position, duration, speed) {
    Object.assign(this, { position, duration, speed });
    this.draw();
  }

  draw() {
    const key = `${this.position.toFixed(4)}/${this.duration}`;
    if (key === this.drawn) return;
    this.drawn = key;
    this.drawZoom();
    this.drawOverview();
  }

  drawZoom() {
    const pen = this.zoom.getContext("2d");
    const { width, height } = this.zoom;
    pen.clearRect(0, 0, width, height);
    this.drawMesh(pen, width, height);
    if (this.rhythm?.detail) {
      for (const layer of LAYERS) this.drawLayer(pen, layer);
      this.drawBeats(pen);
    }
    pen.fillStyle = PAINT.head;
    pen.fillRect(width / 2 - devicePixelRatio, 0, 2 * devicePixelRatio, height);
  }

  /** Fine trame du verre. */
  drawMesh(pen, width, height) {
    pen.fillStyle = PAINT.mesh;
    for (let y = 0; y < height; y += 4 * devicePixelRatio) pen.fillRect(0, y, width, devicePixelRatio);
  }

  /** Chaque barreau couvre toujours le même instant : il défile sans changer de hauteur. */
  drawLayer(pen, { name, height: share, color, glow }) {
    const { width, height } = this.zoom;
    const { detail, frameRate } = this.rhythm;
    const pitch = BAR.pitch * devicePixelRatio;
    const seconds = (2 * ZOOM_S * pitch) / width;
    const reach = Math.ceil(width / pitch / 2) + 1;
    const nearest = Math.floor(this.position / seconds);
    pen.save();
    pen.shadowColor = PAINT.glow;
    pen.shadowBlur = glow * devicePixelRatio;
    pen.fillStyle = color;
    pen.beginPath();
    for (let bar = Math.max(0, nearest - reach); bar <= nearest + reach; bar++) {
      const time = bar * seconds;
      const level = maxBetween(detail[name], frameRate, time, time + seconds) / 255;
      const half = Math.max(devicePixelRatio / 2, (level * share * height) / 2);
      pen.rect(width / 2 + ((time - this.position) * width) / (2 * ZOOM_S), height / 2 - half, BAR.width * devicePixelRatio, 2 * half);
    }
    pen.fill();
    pen.restore();
  }

  /** Un repère par battement, en haut et en bas. */
  drawBeats(pen) {
    const { width, height } = this.zoom;
    const [wide, tall] = [7 * devicePixelRatio, 3 * devicePixelRatio];
    pen.fillStyle = PAINT.beat;
    for (const { time } of this.rhythm.beats) {
      if (Math.abs(time - this.position) > ZOOM_S) continue;
      const x = width / 2 + ((time - this.position) * width) / (2 * ZOOM_S) - wide / 2;
      pen.fillRect(x, 0, wide, tall);
      pen.fillRect(x, height - tall, wide, tall);
    }
  }

  /** Le morceau entier, d'une seule couleur. */
  paintOverview(color) {
    const { width, height } = this.overview;
    const image = new OffscreenCanvas(width, height);
    const pen = image.getContext("2d");
    const pitch = BAR.pitch * devicePixelRatio;
    const count = Math.max(1, Math.floor(width / pitch));
    const waves = this.rhythm?.waves;
    const loud = waves ? waves.low.map((v, i) => Math.max(v, 0.85 * waves.mid[i], 0.6 * waves.high[i])) : new Float32Array(1);
    const margin = OVERVIEW.margin * devicePixelRatio;
    pen.fillStyle = color;
    peaks(loud, count).forEach((level, i) => {
      const tall = Math.max(2 * devicePixelRatio, level ** OVERVIEW.contrast * (height - 2 * margin));
      pen.fillRect(i * pitch, height - margin - tall, BAR.width * devicePixelRatio, tall);
    });
    return image;
  }

  drawOverview() {
    const pen = this.overview.getContext("2d");
    const { width, height } = this.overview;
    const head = this.duration ? Math.round((this.position / this.duration) * width) : 0;
    const [ahead, played] = this.shapes;
    pen.clearRect(0, 0, width, height);
    pen.drawImage(ahead, 0, 0);
    if (head > 0) {
      pen.clearRect(0, 0, head, height);
      pen.drawImage(played, 0, 0, head, height, 0, 0, head, height);
    }
    pen.fillStyle = PAINT.head;
    pen.fillRect(clamp(head - devicePixelRatio, 0, width), 0, 2 * devicePixelRatio, height);
  }

  /** Temps sous la souris, avant de cliquer. */
  point(e) {
    const box = this.range.getBoundingClientRect();
    const fraction = clamp((e.clientX - box.left) / box.width, 0, 1);
    this.hint.hidden = this.range.disabled;
    this.hint.textContent = fmt((fraction * this.duration) / this.speed);
    this.hint.style.left = `${fraction * 100}%`;
  }
}
