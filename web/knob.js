import { $, clamp, polar, svgEl } from "./dom.js";

const KNOB_START_DEG = -135;
const KNOB_SWEEP_DEG = 270;
const DRAG_PX_FULL_RANGE = 240;
const FINE_DRAG_FACTOR = 0.2;

export class Knob {
  constructor(el, { min, max, step, bigStep, value, log = false, ticks, format, isHot, onChange }) {
    Object.assign(this, { el, min, max, step, bigStep, log, ticks, format, isHot, onChange });
    this.value = value;
    this.defaultValue = value;
    this.cap = el.querySelector(".cap");
    this.scale = el.querySelector(".scale");
    this.readout = $(`${el.id}Val`);
    this.bind();
    this.drawScale();
    this.render();
  }

  fraction(v = this.value) {
    return this.log ? Math.log(v / this.min) / Math.log(this.max / this.min) : (v - this.min) / (this.max - this.min);
  }

  fromFraction(f) {
    const t = clamp(f, 0, 1);
    return this.log ? this.min * (this.max / this.min) ** t : this.min + t * (this.max - this.min);
  }

  set(v, notify = true) {
    const q = +clamp(Math.round(v / this.step) * this.step, this.min, this.max).toFixed(4);
    if (q === this.value) return;
    this.value = q;
    this.render();
    if (notify) this.onChange(q);
  }

  /** Rappel d'un preset : le bouton tourne jusqu'à sa position au lieu de sauter. */
  glideTo(v) {
    const before = this.value;
    this.el.classList.add("is-gliding");
    this.set(v);
    if (this.value === before) this.el.classList.remove("is-gliding");
  }

  setRange(min, max, ticks) {
    Object.assign(this, { min, max, ticks });
    this.value = clamp(this.value, min, max);
    this.drawScale();
    this.render();
  }

  bind() {
    this.cap.addEventListener("transitionend", () => this.el.classList.remove("is-gliding"));
    let dragFraction = 0;
    let lastY = 0;
    this.el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.el.classList.remove("is-gliding");
      this.el.focus();
      this.el.setPointerCapture(e.pointerId);
      dragFraction = this.fraction();
      lastY = e.clientY;
      this.el.classList.add("is-turning");
    });
    this.el.addEventListener("pointermove", (e) => {
      if (!this.el.hasPointerCapture(e.pointerId)) return;
      dragFraction = clamp(dragFraction + ((lastY - e.clientY) / DRAG_PX_FULL_RANGE) * (e.shiftKey ? FINE_DRAG_FACTOR : 1), 0, 1);
      lastY = e.clientY;
      this.set(this.fromFraction(dragFraction));
    });
    const release = (e) => {
      if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
      this.el.classList.remove("is-turning");
    };
    this.el.addEventListener("pointerup", release);
    this.el.addEventListener("pointercancel", release);
    this.el.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.set(this.value + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? this.bigStep : this.step));
    }, { passive: false });
    this.el.addEventListener("dblclick", () => this.set(this.defaultValue));
    this.el.addEventListener("keydown", (e) => {
      const moves = {
        ArrowUp: this.step, ArrowRight: this.step, ArrowDown: -this.step, ArrowLeft: -this.step,
        PageUp: this.bigStep, PageDown: -this.bigStep,
      };
      if (e.key in moves) this.set(this.value + moves[e.key]);
      else if (e.key === "Home") this.set(this.min);
      else if (e.key === "End") this.set(this.max);
      else return;
      e.preventDefault();
    });
  }

  drawScale() {
    const c = 75;
    this.scale.replaceChildren();
    for (const t of this.ticks) {
      const deg = KNOB_START_DEG + this.fraction(t.value) * KNOB_SWEEP_DEG;
      const [x1, y1] = polar(c, c, 47, deg);
      const [x2, y2] = polar(c, c, t.label ? 55 : 52, deg);
      const cls = `${t.label ? "major" : ""} ${t.hot ? "hot" : ""}`;
      this.scale.append(svgEl("line", { x1, y1, x2, y2, class: `knob-tick ${cls}` }));
      if (t.label) {
        const [lx, ly] = polar(c, c, 66, deg);
        this.scale.append(svgEl("text", { x: lx, y: ly, class: `knob-label ${t.hot ? "hot" : ""}` }, t.label));
      }
    }
  }

  render() {
    this.cap.style.setProperty("--angle", `${KNOB_START_DEG + this.fraction() * KNOB_SWEEP_DEG}deg`);
    const text = this.format(this.value);
    this.el.setAttribute("aria-valuemin", String(this.min));
    this.el.setAttribute("aria-valuemax", String(this.max));
    this.el.setAttribute("aria-valuenow", String(this.value));
    this.el.setAttribute("aria-valuetext", text);
    this.readout.textContent = text;
    this.readout.classList.toggle("is-hot", this.isHot(this.value));
  }
}

const SPEED_TICKS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const SPEED_LABELS = new Set([0.25, 0.5, 1, 2, 3]);
const speedLabel = (v) => (v < 1 ? String(v).replace(/^0/, "") : String(v));

export function levelTicks(max, standardMax) {
  const labelEvery = max > standardMax ? 10 : 5;
  return Array.from({ length: max + 1 }, (_, i) => ({
    value: i, hot: i > standardMax, label: i % labelEvery === 0 ? String(i) : "",
  }));
}

export function speedTicks(min, max, c) {
  return SPEED_TICKS.filter((v) => v >= min && v <= max).map((v) => ({
    value: v, hot: v < c.speed_standard_min || v > c.speed_standard_max, label: SPEED_LABELS.has(v) ? speedLabel(v) : "",
  }));
}
