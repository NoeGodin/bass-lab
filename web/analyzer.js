import { fitCanvas } from "./dom.js";

/** Analyseur de spectre à diodes : une colonne par bande, des graves aux aigus, avec un voyant de crête qui retombe. */
const SEGMENTS = 16;
/** Chute par seconde : les barres vite, leurs crêtes lentement. */
const FALL = { bar: 2.6, cap: 0.55 };
/** Creuse l'écart entre bandes fortes et faibles. */
const CONTRAST = 1.3;
const GAP = { column: 0.28, segment: 0.3 };
const ZONES = [
  { from: 0, on: "#5fe07a", off: "#15251a" },
  { from: 0.62, on: "#ffb02e", off: "#2b2010" },
  { from: 0.86, on: "#ff3b2c", off: "#2e1310" },
];

/**
 * Hauteur de chaque bande à `time`, de 0 à 1 : elle monte d'un coup et retombe de `fall` par seconde.
 * Lue dans le spectre du morceau, donc sans état à suivre : un saut dans la barre de lecture tombe juste.
 */
export function bandsAt({ bands, values, tops }, frameRate, time, fall) {
  const at = Math.round(time * frameRate);
  const reach = Math.ceil(frameRate / fall);
  return Float32Array.from({ length: bands }, (_, b) => {
    let height = 0;
    for (let k = 0; k <= reach && k <= at; k++) {
      const value = (values[(at - k) * bands + b] ?? 0) / (tops[b] || 1);
      height = Math.max(height, value ** CONTRAST - (k * fall) / frameRate);
    }
    return height;
  });
}

const zoneOf = (segment) => ZONES.findLast(({ from }) => segment / SEGMENTS >= from);

export class Analyzer {
  constructor(canvas) {
    this.canvas = canvas;
    this.pen = canvas.getContext("2d");
    this.lit = "";
    new ResizeObserver(() => { fitCanvas(canvas); this.lit = ""; }).observe(canvas);
  }

  update(playing, { spectrum, frameRate }, position) {
    const read = (fall) => (playing ? bandsAt(spectrum, frameRate, position, fall) : new Float32Array(spectrum.bands));
    const segments = (heights) => Array.from(heights, (v) => Math.round(v * SEGMENTS));
    const [bars, caps] = [segments(read(FALL.bar)), segments(read(FALL.cap))];
    const lit = `${bars}/${caps}`;
    if (lit === this.lit) return;
    this.lit = lit;
    this.draw(bars, caps);
  }

  draw(bars, caps) {
    const { pen, canvas: { width, height } } = this;
    const [stepX, stepY] = [width / bars.length, height / SEGMENTS];
    pen.clearRect(0, 0, width, height);
    for (let s = 0; s < SEGMENTS; s++) {
      const { on, off } = zoneOf(s);
      const y = height - (s + 1) * stepY;
      for (let b = 0; b < bars.length; b++) {
        pen.fillStyle = s < bars[b] || s === caps[b] - 1 ? on : off;
        pen.fillRect(b * stepX, y, stepX * (1 - GAP.column), stepY * (1 - GAP.segment));
      }
    }
  }
}
