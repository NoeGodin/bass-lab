import { clamp } from "./dom.js";
import { FLOOR_Y } from "./speaker-model.js";
import { CAMERA, COLS, MID, ROWS, blankImage, lightAt } from "./speaker-render.js";

const CELLS = COLS * ROWS;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/* ---------- Coups : ondes au sol. Graves larges et blanches, que la bass rougit ; médiums fines, rapides et dorées ---------- */

const RIPPLES = {
  low: { from: 0.82, speed: 2.6, width: 0.07, spread: 0.16, light: 0.95 },
  mid: { from: 0.82, speed: 3.7, width: 0.035, spread: 0.05, light: 0.7 },
};
/** Couleurs au départ et à la fin de l'onde, sans bass puis avec. */
const [WHITE, MIST] = [[1, 0.98, 0.94], [0.62, 0.68, 0.8]];
const [GOLD, AMBER] = [[1, 0.82, 0.25], [0.85, 0.55, 0.12]];
const [HOT, EMBER] = [[1, 0.5, 0.22], [1, 0.08, 0.05]];

/** Pour chaque case, distance au centre du point du sol qu'on y voit (Infinity au-dessus de l'horizon). */
const FLOOR_RADIUS = Float32Array.from({ length: CELLS }, (_, at) => {
  const u = ((at % COLS) - MID.col) / (CAMERA.zoom * CAMERA.ratio);
  const v = (MID.row - Math.floor(at / COLS)) / CAMERA.zoom;
  const slope = v * CAMERA.cos - CAMERA.sin;
  if (slope >= 0) return Infinity;
  const z = (v * (CAMERA.z - FLOOR_Y * CAMERA.sin) - FLOOR_Y * CAMERA.cos) / slope;
  const distance = CAMERA.z - (FLOOR_Y * CAMERA.sin + z * CAMERA.cos);
  return distance > 0 ? Math.hypot(u * distance, z) : Infinity;
});

const rippleIsOver = ({ age, life }) => age >= life;

/** `ripples` : [{ kind, age, life, strength, heat }]. Seules les cases vides s'éclairent. */
export function addRipples(image, ripples) {
  const waves = ripples.filter((r) => !rippleIsOver(r)).map(({ kind, age, life, strength, heat }) => {
    const look = RIPPLES[kind];
    const t = age / life;
    const cooling = Math.min(1, t * 1.8);
    const color = kind === "mid" ? mix(GOLD, AMBER, cooling) : mix(mix(WHITE, MIST, cooling), mix(HOT, EMBER, cooling), heat);
    return { radius: look.from + age * look.speed, width: look.width + look.spread * t,
      light: strength * look.light * (1 - t) ** 1.1, color };
  });
  if (!waves.length) return image;
  const out = image.slice();
  for (let at = 0; at < CELLS; at++) {
    if (FLOOR_RADIUS[at] === Infinity || lightAt(image, at) > 0) continue;
    for (const { radius, width, light, color } of waves) {
      const gap = (FLOOR_RADIUS[at] - radius) / width;
      // Front net devant, traîne douce derrière.
      const glow = light * Math.exp(-gap * gap * (gap > 0 ? 2.5 : 0.35));
      for (let c = 0; c < 3; c++) out[at * 3 + c] += glow * color[c];
    }
  }
  return out;
}

/* ---------- Reverb : la lumière quitte la silhouette et s'éteint au loin, comme la queue du son ---------- */

const AURA = { flow: 0.55, tail: [0.12, 0.62], light: 0.8, floor: 0.035 };
const [NEAR, MIDDLE, FAR] = [[0.55, 0.95, 1], [0.35, 0.45, 1], [0.62, 0.16, 0.95]];

export const blankAura = () => new Float32Array(CELLS);

function sample(field, col, row) {
  const [c, r] = [Math.floor(col), Math.floor(row)];
  if (c < 0 || r < 0 || c >= COLS - 1 || r >= ROWS - 1) return 0;
  const [fc, fr, at] = [col - c, row - r, r * COLS + c];
  return (field[at] * (1 - fc) + field[at + 1] * fc) * (1 - fr) + (field[at + COLS] * (1 - fc) + field[at + COLS + 1] * fc) * fr;
}

/** Moyenne autour d'un point : le halo s'arrondit en s'éloignant. */
const softSample = (field, col, row) => (sample(field, col - 1.3, row) + sample(field, col + 1.3, row)
  + sample(field, col, row - 0.7) + sample(field, col, row + 0.7)) / 4;

/** Halo suivant : l'ancien s'agrandit et faiblit, la silhouette y réinjecte `pulse` (0 à 1). */
export function stepAura(aura, body, amount, pulse, dt) {
  if (amount <= 0) return blankAura();
  const grow = Math.exp(AURA.flow * dt);
  const fade = Math.exp(-dt / (AURA.tail[0] + amount * (AURA.tail[1] - AURA.tail[0])));
  const next = blankAura();
  for (let at = 0; at < CELLS; at++) {
    const col = MID.col + ((at % COLS) - MID.col) / grow;
    const row = MID.row + (Math.floor(at / COLS) - MID.row) / grow;
    next[at] = lightAt(body, at) > 0 ? pulse : fade * softSample(aura, col, row);
  }
  return next;
}

export function addAura(image, aura, amount) {
  if (amount <= 0) return image;
  const out = image.slice();
  for (let at = 0; at < CELLS; at++) {
    const glow = aura[at];
    if (glow < AURA.floor || lightAt(image, at) > 0) continue;
    const color = glow > 0.4 ? mix(MIDDLE, NEAR, Math.min(1, (glow - 0.4) / 0.4)) : mix(FAR, MIDDLE, glow / 0.4);
    for (let c = 0; c < 3; c++) out[at * 3 + c] += AURA.light * glow * color[c];
  }
  return out;
}

/** Les ondes au sol passent par-dessus le halo : les deux lumières s'ajoutent. */
export function blend(body, ...layers) {
  const out = body.slice();
  for (let i = 0; i < out.length; i++) for (const layer of layers) out[i] += layer[i] - body[i];
  return out;
}

/* ---------- Muffle : l'eau monte, étouffe les couleurs et brouille ce qui est dessous ---------- */

const WATER = { sigma: 0.75, sway: 1.7, chop: [0.5, 1.7], murk: 0.45, bubbles: 34, bubbleLight: 0.52 };
const [TINT, DEEP, CREST] = [[0.2, 0.78, 1.05], [0.01, 0.075, 0.13], [0.7, 1, 1]];

function blurLines(image, sigma, step, length, stride, lines) {
  const reach = Math.ceil(sigma * 2.5);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma ** 2)));
  const total = weights.reduce((a, b) => a + b, 0);
  const out = blankImage();
  for (let line = 0; line < lines; line++) {
    for (let i = 0; i < length; i++) {
      for (let k = Math.max(-reach, -i); k <= reach && i + k < length; k++) {
        const [from, to, w] = [(line * stride + (i + k) * step) * 3, (line * stride + i * step) * 3, weights[k + reach] / total];
        for (let c = 0; c < 3; c++) out[to + c] += w * image[from + c];
      }
    }
  }
  return out;
}

const blur = (image, sigma) => blurLines(blurLines(image, sigma * CAMERA.ratio, 1, COLS, COLS, ROWS), sigma, COLS, ROWS, 1, COLS);

/** Hauteur (en lignes depuis le haut) de la surface dans chaque colonne ; les coups de basse l'agitent. */
export function waterSurface(amount, time, swing) {
  const chop = WATER.chop[0] + WATER.chop[1] * swing;
  const rest = ROWS + 2 - amount * (ROWS + 5);
  return Float32Array.from({ length: COLS }, (_, col) => rest
    + chop * (Math.sin(col * 0.11 + time * 2.1) + 0.6 * Math.sin(col * 0.23 - time * 3.2)));
}

/** Reflets dansants : deux trames d'ondes qui se croisent, comme au fond d'une piscine. */
const caustic = (col, row, time) => Math.max(0, Math.sin(col * 0.16 + Math.sin(row * 0.3 + time) * 1.8 + time * 0.7)
  * Math.sin(row * 0.34 - col * 0.07 + time * 0.9)) ** 3;

function addBubbles(out, surface, amount, time) {
  for (let i = 0; i < WATER.bubbles * amount; i++) {
    const seed = (i * 0.618034) % 1;
    const rise = (time * (0.16 + 0.2 * ((i * 0.37) % 1)) + seed) % 1;
    const col = Math.round(((i * 0.7548777) % 1) * (COLS - 5) + 2 + Math.sin(time * 2.4 + i) * 1.6);
    const row = Math.round(ROWS - 1 - rise * ROWS);
    if (row <= surface[col] + 1 || row < 0) continue;
    for (let c = 0; c < 3; c++) out[(row * COLS + col) * 3 + c] = CREST[c] * WATER.bubbleLight;
  }
}

export function addWater(image, amount, time, swing) {
  if (amount <= 0) return image;
  const surface = waterSurface(amount, time, swing);
  const soft = blur(image, WATER.sigma * (0.45 + amount));
  const out = image.slice();
  for (let at = 0; at < CELLS; at++) {
    const [col, row] = [at % COLS, Math.floor(at / COLS)];
    const depth = row - surface[col];
    if (depth < 0) continue;
    const from = clamp(Math.round(col + WATER.sway * (0.5 + amount) * Math.sin(row * 0.4 + time * 2.6)), 0, COLS - 1);
    const source = (row * COLS + from) * 3;
    const clear = 1 - WATER.murk * amount * Math.min(1, depth / ROWS + 0.3);
    const light = (soft[source] + soft[source + 1] + soft[source + 2]) / 3;
    const shimmer = 0.13 * caustic(col, row, time) * (1 - 0.5 * depth / ROWS);
    for (let c = 0; c < 3; c++) {
      out[at * 3 + c] = depth < 1 ? CREST[c] * 0.85
        : DEEP[c] + TINT[c] * shimmer + clear * TINT[c] * (0.55 * soft[source + c] + 0.75 * light);
    }
  }
  addBubbles(out, surface, amount, time);
  return out;
}
