import { clamp } from "./dom.js";
import { leverRenderer } from "./lever-renderer.js";

const FRAMES = { plain: { centerY: 0, halfHeight: 1.2 }, guarded: { centerY: 1.0, halfHeight: 2.8 } };
const DRAG_THRESHOLD_PX = 4;
const DRAG_TRAVEL_PX = 44;
const PRESS_POSITION = 0.45;
const HOLD_RATE = 38;
const MAX_STEP_S = 1 / 240;
const MAX_FRAME_S = 1 / 20;
const REST_SPEED = 0.35;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** Pièce mobile entre deux butées : accélère vers sa cible, cogne la butée et rebondit un peu. */
class Mover {
  constructor({ lo, hi, accel, bounce, kick = 0 }) {
    Object.assign(this, { lo, hi, accel, bounce, kick, pos: lo, vel: 0, dir: -1, hold: null });
  }

  toward(dir) {
    if (dir === this.dir && this.hold === null) return;
    if (dir > 0 && this.pos <= this.lo) this.vel = this.kick;
    this.dir = dir;
    this.hold = null;
  }

  jump() {
    this.pos = this.dir > 0 ? this.hi : this.lo;
    this.vel = 0;
  }

  /** Renvoie true tant que la pièce bouge. */
  step(dt) {
    if (this.hold !== null) {
      const gap = this.hold - this.pos;
      this.pos += gap * (1 - Math.exp(-HOLD_RATE * dt));
      this.vel = 0;
      return Math.abs(gap) > 0.002;
    }
    const stop = this.dir > 0 ? this.hi : this.lo;
    if (this.pos === stop && this.vel === 0) return false;
    this.vel += this.accel * this.dir * dt;
    this.pos += this.vel * dt;
    if ((this.pos - stop) * this.dir >= 0) {
      this.pos = stop;
      this.vel = Math.abs(this.vel) < REST_SPEED * Math.sqrt(this.accel) ? 0 : -this.vel * this.bounce;
    }
    return true;
  }
}

/**
 * Interrupteur à levier. Le DOM porte l'état et l'accessibilité, le canvas ne fait que l'image.
 * Avec un capot, le levier n'est accessible que capot ouvert ; refermer le capot rabat le levier.
 */
export class LeverSwitch {
  constructor(root, onChange) {
    this.root = root;
    this.onChange = onChange;
    this.canvas = root.querySelector("canvas");
    this.button = root.querySelector("[role=switch]");
    this.coverButton = root.querySelector("[aria-expanded]");
    this.guarded = this.coverButton !== null;
    this.on = false;
    this.open = !this.guarded;
    this.lever = new Mover({ lo: -1, hi: 1, accel: 300, bounce: 0.16 });
    this.cover = new Mover({ lo: 0, hi: 1, accel: 13, bounce: 0.2, kick: 2.4 });
    this.last = 0;
    this.frame = 0;
    this.draw = leverRenderer();
    root.classList.toggle("is-flat", !this.draw);
    this.bindLever();
    this.coverButton?.addEventListener("click", () => this.setOpen(!this.open));
    new ResizeObserver(() => this.resize()).observe(this.canvas);
  }

  set(on) {
    this.on = on;
    this.button.setAttribute("aria-checked", String(on));
    this.lever.toward(on ? 1 : -1);
    this.wake();
  }

  setOpen(open) {
    if (!this.guarded) return;
    this.open = open;
    this.root.classList.toggle("is-open", open);
    this.coverButton.setAttribute("aria-expanded", String(open));
    this.button.disabled = !open;
    this.cover.toward(open ? 1 : -1);
    if (!open && this.on) this.commit(false);
    this.wake();
  }

  commit(on) {
    const changed = on !== this.on;
    this.set(on);
    if (changed) this.onChange(on);
  }

  bindLever() {
    let startY = 0;
    let dragging = false;
    const { button } = this;
    button.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || button.disabled) return;
      button.setPointerCapture(e.pointerId);
      startY = e.clientY;
      dragging = false;
      this.lever.hold = this.on ? PRESS_POSITION : -PRESS_POSITION;
      this.wake();
    });
    button.addEventListener("pointermove", (e) => {
      if (!button.hasPointerCapture(e.pointerId)) return;
      const dy = startY - e.clientY;
      dragging ||= Math.abs(dy) > DRAG_THRESHOLD_PX;
      if (!dragging) return;
      this.lever.hold = clamp((this.on ? 1 : -1) + (dy / DRAG_TRAVEL_PX) * 2, -1, 1);
      this.wake();
    });
    const release = (e, cancelled) => {
      if (this.lever.hold === null) return;
      const dragged = this.lever.hold > 0;
      if (button.hasPointerCapture(e.pointerId)) button.releasePointerCapture(e.pointerId);
      if (cancelled) this.set(this.on);
      else this.commit(dragging ? dragged : !this.on);
    };
    button.addEventListener("pointerup", (e) => release(e, false));
    button.addEventListener("pointercancel", (e) => release(e, true));
    // Clavier et lecteurs d'écran : clic sans pointeur.
    button.addEventListener("click", (e) => { if (e.detail === 0) this.commit(!this.on); });
  }

  resize() {
    const ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.canvas.clientWidth * ratio);
    this.canvas.height = Math.round(this.canvas.clientHeight * ratio);
    this.paint();
  }

  paint() {
    if (!this.draw || !this.canvas.width || !this.canvas.height) return;
    this.draw(this.canvas, { frame: this.guarded ? FRAMES.guarded : FRAMES.plain,
      lever: this.lever.pos, cover: this.cover.pos, guarded: this.guarded });
  }

  wake() {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame((now) => this.tick(now));
  }

  tick(now) {
    let left = Math.min((now - this.last) / 1000, MAX_FRAME_S);
    this.last = now;
    if (reducedMotion.matches && this.lever.hold === null) { this.lever.jump(); this.cover.jump(); }
    let moving = left <= 0;
    while (left > 0) {
      const dt = Math.min(left, MAX_STEP_S);
      const leverMoves = this.lever.step(dt);
      moving = this.cover.step(dt) || leverMoves;
      left -= dt;
    }
    this.paint();
    this.frame = moving ? requestAnimationFrame((t) => this.tick(t)) : 0;
  }
}
