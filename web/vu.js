import { clamp, polar, rms, svgEl } from "./dom.js";

/** Échelle en dB pleine échelle : le son boosté vit entre -9 et 0, il lui faut la plus grande part du cadran. */
const VU = { minDb: -30, hotDb: -1, maxDb: 0, startDeg: -50, sweepDeg: 100, responseS: 0.12,
  pivotX: 100, pivotY: 140, radius: 100 };
const MARKS = [-30, -20, -15, -10, -8, -6, -5, -4, -3, -2, -1, 0];
const LABELLED_MARKS = [-30, -20, -10, -6, -3, -1, 0];
const SILENCE = 1e-9;

export function vuDeg(db) {
  const a = (d) => 10 ** (d / 20);
  const f = (a(clamp(db, VU.minDb, VU.maxDb)) - a(VU.minDb)) / (a(VU.maxDb) - a(VU.minDb));
  return VU.startDeg + f * VU.sweepDeg;
}

export class VuMeter {
  constructor(svg, analysers) {
    this.svg = svg;
    this.listen(analysers);
    this.drawFace();
  }

  listen(analysers) {
    this.analysers = analysers;
    this.data = analysers.map((a) => new Float32Array(a.fftSize));
    this.deg = VU.startDeg;
  }

  drawFace() {
    const { pivotX: x, pivotY: y, radius: r } = VU;
    const arc = (from, to, cls) => {
      const [x1, y1] = polar(x, y, r, vuDeg(from));
      const [x2, y2] = polar(x, y, r, vuDeg(to));
      this.svg.append(svgEl("path", { d: `M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}`, class: `vu-arc ${cls}` }));
    };
    arc(VU.minDb, VU.hotDb, "");
    arc(VU.hotDb, VU.maxDb, "hot");
    for (const db of MARKS) {
      const deg = vuDeg(db);
      const hot = db >= VU.hotDb ? "hot" : "";
      const major = LABELLED_MARKS.includes(db) ? "major" : "";
      const [x1, y1] = polar(x, y, r, deg);
      const [x2, y2] = polar(x, y, r + (major ? 10 : 6), deg);
      this.svg.append(svgEl("line", { x1, y1, x2, y2, class: `vu-tick ${major} ${hot}` }));
      if (major) {
        const [lx, ly] = polar(x, y, r + 19, deg);
        this.svg.append(svgEl("text", { x: lx, y: ly + 4, class: `vu-label ${hot}` }, String(Math.abs(db))));
      }
    }
    this.needle = svgEl("line", { x1: x, y1: y, x2: x, y2: y - r - 4, class: "vu-needle" });
    this.svg.append(this.needle);
  }

  update(playing, dt) {
    const level = playing ? this.measure() : 0;
    const target = vuDeg(20 * Math.log10(level || SILENCE));
    this.deg += (target - this.deg) * (1 - Math.exp(-dt / VU.responseS));
    this.needle.setAttribute("transform", `rotate(${this.deg.toFixed(2)} ${VU.pivotX} ${VU.pivotY})`);
  }

  measure() {
    this.analysers.forEach((analyser, i) => analyser.getFloatTimeDomainData(this.data[i]));
    return rms(this.data);
  }

  get isHot() { return this.deg >= vuDeg(VU.hotDb); }
}
