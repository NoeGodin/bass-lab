import { COLS, ROWS, lightAt, toLines } from "./speaker-render.js";

const FONT = "\"Share Tech Mono\", ui-monospace, monospace";
/** Opacité d'une case selon sa lumière. Le caractère garde de la couleur même sombre ; la lueur, elle, s'éteint. */
const inkTone = (light) => 0.42 + 0.58 * light;
const haloTone = (light) => 0.24 * light;
const MAX_RATIO = 2;

/** Écran de caractères : chaque case a sa propre couleur, avec une légère lueur de tube cathodique. */
export class AsciiScreen {
  constructor(canvas) {
    this.canvas = canvas;
    this.pen = canvas.getContext("2d");
    this.tones = new OffscreenCanvas(COLS, ROWS);
    this.tonePen = this.tones.getContext("2d");
    this.pixels = this.tonePen.createImageData(COLS, ROWS);
    this.image = null;
    this.isOffscreen = false;
    new IntersectionObserver((entries) => { this.isOffscreen = !entries.at(-1).isIntersecting; }).observe(canvas);
    new ResizeObserver(() => this.fit()).observe(canvas);
    document.fonts.load(`16px ${FONT}`).then(() => this.fit());
  }

  fit() {
    const ratio = Math.min(devicePixelRatio, MAX_RATIO);
    this.canvas.width = Math.round(this.canvas.clientWidth * ratio);
    this.canvas.height = Math.round(this.canvas.clientHeight * ratio);
    this.pen.font = `100px ${FONT}`;
    const advance = this.pen.measureText("M").width / 100;
    this.pen.font = `${this.canvas.width / COLS / advance}px ${FONT}`;
    this.pen.textBaseline = "middle";
    if (this.image) this.show(this.image);
  }

  show(image) {
    this.image = image;
    const { pen, canvas: { width, height } } = this;
    if (!width || !height) return;
    this.paintTones(image, inkTone);
    pen.globalCompositeOperation = "source-over";
    pen.clearRect(0, 0, width, height);
    toLines(image).forEach((line, row) => pen.fillText(line, 0, ((row + 0.5) * height) / ROWS));
    pen.globalCompositeOperation = "source-in";
    pen.imageSmoothingEnabled = false;
    pen.drawImage(this.tones, 0, 0, width, height);
    this.paintTones(image, haloTone);
    pen.globalCompositeOperation = "destination-over";
    pen.imageSmoothingEnabled = true;
    pen.drawImage(this.tones, 0, 0, width, height);
  }

  /** Une case = un pixel : sa teinte pleine, et `toneOf(lumière)` pour opacité. */
  paintTones(image, toneOf) {
    const { data } = this.pixels;
    for (let at = 0; at < COLS * ROWS; at++) {
      const light = lightAt(image, at);
      for (let c = 0; c < 3; c++) data[at * 4 + c] = light > 0 ? (255 * image[at * 3 + c]) / light : 0;
      data[at * 4 + 3] = light > 0 ? 255 * toneOf(Math.min(1, light)) : 0;
    }
    this.tonePen.putImageData(this.pixels, 0, 0);
  }
}
