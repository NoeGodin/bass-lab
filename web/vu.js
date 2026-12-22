import { clamp, polar, svgEl } from "./dom.js";

const VU = { zeroDbfs: -14, minDb: -20, maxDb: 3, startDeg: -50, sweepDeg: 100, smoothing: 0.16,
  pivotX: 100, pivotY: 140, radius: 100 };
const MARKS = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3];
const MAJOR_MARKS = [-20, -10, -5, 0, 3];
const SILENCE = 1e-9;

function vuDeg(db) {
  const a = (d) => 10 ** (d / 20);
  const f = (a(clamp(db, VU.minDb, VU.maxDb)) - a(VU.minDb)) / (a(VU.maxDb) - a(VU.minDb));
  return VU.startDeg + f * VU.sweepDeg;
}

export class VuMeter {
  constructor(svg, analyser) {
    this.svg = svg;
    this.analyser = analyser;
    this.data = new Float32Array(analyser.fftSize);
    this.deg = VU.startDeg;
    this.drawFace();
  }

  drawFace() {
    const { pivotX: x, pivotY: y, radius: r } = VU;
    const arc = (from, to, cls) => {
      const [x1, y1] = polar(x, y, r, vuDeg(from));
      const [x2, y2] = polar(x, y, r, vuDeg(to));
      this.svg.append(svgEl("path", { d: `M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}`, class: `vu-arc ${cls}` }));
    };
    arc(VU.minDb, 0, "");
    arc(0, VU.maxDb, "hot");
    for (const db of MARKS) {
      const deg = vuDeg(db);
      const hot = db > 0 ? "hot" : "";
      const major = MAJOR_MARKS.includes(db) ? "major" : "";
      const [x1, y1] = polar(x, y, r, deg);
      const [x2, y2] = polar(x, y, r + (major ? 10 : 6), deg);
      this.svg.append(svgEl("line", { x1, y1, x2, y2, class: `vu-tick ${major} ${hot}` }));
      if (db !== -2) {
        const [lx, ly] = polar(x, y, r + 19, deg);
        this.svg.append(svgEl("text", { x: lx, y: ly + 4, class: `vu-label ${hot}` }, db > 0 ? `+${db}` : String(Math.abs(db))));
      }
    }
    this.needle = svgEl("line", { x1: x, y1: y, x2: x, y2: y - r - 4, class: "vu-needle" });
    this.svg.append(this.needle);
  }

  /** Déplace l'aiguille et renvoie la crête du bloc (0 à 1). */
  update(playing) {
    let target = VU.startDeg;
    let peak = 0;
    if (playing) {
      this.analyser.getFloatTimeDomainData(this.data);
      let sum = 0;
      for (const s of this.data) { sum += s * s; peak = Math.max(peak, Math.abs(s)); }
      const rms = Math.sqrt(sum / this.data.length);
      target = vuDeg(20 * Math.log10(rms || SILENCE) - VU.zeroDbfs);
    }
    this.deg += (target - this.deg) * VU.smoothing;
    this.needle.setAttribute("transform", `rotate(${this.deg.toFixed(2)} ${VU.pivotX} ${VU.pivotY})`);
    return peak;
  }
}
