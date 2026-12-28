import { clamp } from "./dom.js";
import { LED_PAINT, SPEAKER } from "./speaker-model.js";

/** Une image est un tableau de COLS × ROWS × 3 lumières (rouge, vert, bleu) : 0 = vide, 1 = plein éclat. */
export const COLS = 128;
export const ROWS = 54;

/** Caractères du plus sombre au plus clair, choisis à la densité d'encre mesurée dans Share Tech Mono. */
const RAMP = ".:~;+*sxoaGX%H#0N@";
export const BLANK = 0.03;
const DARKEST = 0.045;
export const CAMERA = { z: 5, zoom: 83, ratio: 1.86, cos: Math.cos(0.3), sin: Math.sin(0.3) };
export const MID = { col: (COLS - 1) / 2, row: (ROWS - 1) / 2 - 0.5 };
const LIGHT = [-0.42, 0.5, 0.76];
const HALF = [-0.224, 0.266, 0.938];
const AMBIENT = 0.17;
const EXPOSURE = 1.15;
const SHINE = 18;
const LED_OFF = 0.12;
const HEAT = [1, 0.13, 0.04];
const SPARK = [0.7, 0.85, 1];

export const blankImage = () => new Float32Array(COLS * ROWS * 3);
export const lightAt = (image, at) => Math.max(image[at * 3], image[at * 3 + 1], image[at * 3 + 2]);

function ledColor(led, level) {
  const color = led < 0.55 ? LED_PAINT.low : led < 0.8 ? LED_PAINT.mid : LED_PAINT.high;
  return level >= led ? color : color.map((c) => c * LED_OFF);
}

/**
 * L'enceinte seule. `push` : membrane, de -1 (rentrée) à 1 (sortie) ; `roll` : penchée de côté (radians) ;
 * `hop` : hauteur du saut ; `squash` : tassée si positif, étirée si négatif ; `level` : voyants allumés, de 0 à 1 ;
 * `heat` : lueur rouge de la membrane, `spark` : éclat du tweeter, de 0 à 1.
 */
export function drawSpeaker({ angle, push, roll, hop, squash, level, heat, spark }) {
  const image = blankImage();
  const depths = new Float32Array(COLS * ROWS);
  const [ca, sa, cr, sr] = [Math.cos(angle), Math.sin(angle), Math.cos(roll), Math.sin(roll)];
  const [wide, tall] = [1 + squash / 2, 1 - squash];
  const turn = (x, y, z) => {
    const xr = x * ca + z * sa;
    const zr = z * ca - x * sa;
    const yr = y * CAMERA.cos - zr * CAMERA.sin;
    return [xr * cr - yr * sr, xr * sr + yr * cr, y * CAMERA.sin + zr * CAMERA.cos];
  };
  for (const p of SPEAKER) {
    const [nx, ny, nz] = turn(p.nx, p.ny, p.nz);
    const [x, y0, z] = turn(p.x * wide, p.y * tall, (p.z + p.travel * push) * wide);
    const y = y0 + hop;
    // La pente réelle d'une membrane change quand elle bouge : seule la profondeur décide si on la voit.
    if (!p.moves && nz * (CAMERA.z - z) - nx * x - ny * y <= 0) continue;
    const near = 1 / (CAMERA.z - z);
    const col = Math.round(MID.col + x * near * CAMERA.zoom * CAMERA.ratio);
    const row = Math.round(MID.row - y * near * CAMERA.zoom);
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) continue;
    const at = row * COLS + col;
    if (near <= depths[at]) continue;
    depths[at] = near;
    const diffuse = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
    const shine = p.gloss * Math.max(0, nx * HALF[0] + ny * HALF[1] + nz * HALF[2]) ** SHINE;
    const lit = EXPOSURE * (AMBIENT + (1 - AMBIENT) * diffuse);
    const color = p.led ? ledColor(p.led, level) : p.paint;
    for (let c = 0; c < 3; c++) {
      image[at * 3 + c] = p.led ? color[c] : color[c] * lit + shine + HEAT[c] * p.heat * heat + (p.spark ? SPARK[c] * spark : 0);
    }
    if (lightAt(image, at) < DARKEST) image[at * 3] = DARKEST;
  }
  return image;
}

export function glyphAt(image, at) {
  const light = lightAt(image, at);
  return light < BLANK ? " " : RAMP[clamp(Math.floor(light * RAMP.length), 0, RAMP.length - 1)];
}

export function toLines(image) {
  return Array.from({ length: ROWS }, (_, row) => {
    let line = "";
    for (let col = 0; col < COLS; col++) line += glyphAt(image, row * COLS + col);
    return line;
  });
}
