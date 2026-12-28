import { AsciiScreen } from "./ascii-screen.js";
import { BassLevel, pulseAt, ripplesAt } from "./beat.js";
import { rms } from "./dom.js";
import { addAura, addRipples, addWater, blankAura, blend, stepAura } from "./speaker-effects.js";
import { drawSpeaker } from "./speaker-render.js";

const LEVEL_MAX = 20;
const LEVEL_STANDARD_MAX = 10;
const STANDARD_SHARE = 0.8;
const CURVE = 0.7;

const FRAME_S = 1 / 30;
const SPIN = { playing: 0.7, idle: 0.22, kick: 2.4, speedPower: 1.5 };
const PUSH_S = 0.03;
/** Moment du décollage entre deux battements. */
const TAKEOFF = 0.45;
/** Même sans grosse caisse, elle marque le temps. */
const danceForce = (strength) => 0.35 + 0.65 * strength;
const SWING_S = 0.25;
const ROLL_S = 0.07;
/** Danse sans bass boost, puis ce que le bouton Bass ajoute au maximum. */
const DANCE = { hop: [0.09, 0.11], squash: [0.05, 0.08], roll: [0.09, 0.11], push: [0.45, 0.55] };
const AURA_REST = 0.45;
const SETTLE_S = 0.35;
const SETTLED = 0.004;

/** Dosage visuel d'un niveau 0-20 : franc dès les petits niveaux, le mode Max garde une marge. */
export function amountOf(level) {
  const share = level <= LEVEL_STANDARD_MAX
    ? (level / LEVEL_STANDARD_MAX) * STANDARD_SHARE
    : STANDARD_SHARE + ((level - LEVEL_STANDARD_MAX) / (LEVEL_MAX - LEVEL_STANDARD_MAX)) * (1 - STANDARD_SHARE);
  return share ** CURVE;
}

/** Amplitudes de la danse. Le muffle l'alourdit : elle saute moins et s'écrase plus. */
export function danceSize(bass, muffle) {
  const size = ([base, more]) => base + more * bass;
  return {
    hop: size(DANCE.hop) * (1 - 0.5 * muffle), squash: size(DANCE.squash) * (1 + 0.3 * muffle),
    roll: size(DANCE.roll), push: size(DANCE.push),
  };
}

/**
 * Pas de danse à un instant de la pulsation (voir `pulseAt`) : tassée sur le battement, puis en l'air
 * juste ce qu'il faut pour retomber pile sur le suivant.
 */
export function danceStep(pulse, size) {
  if (!pulse) return { hop: 0, squash: 0 };
  const { age, phase, strength, nextStrength } = pulse;
  const flight = (phase - TAKEOFF) / (1 - TAKEOFF);
  return {
    hop: flight > 0 ? danceForce(nextStrength) * size.hop * Math.sin(Math.PI * flight) : 0,
    squash: danceForce(strength) * size.squash * Math.exp(-age * 8) * Math.cos(age * 20),
  };
}

const ease = (from, to, dt, seconds) => from + (to - from) * (1 - Math.exp(-dt / seconds));

/**
 * Enceinte qui tourne et danse sur un canvas de caractères. Bass (rouge) : sauts, membrane rougeoyante, ondes de choc ;
 * reverb (cyan à violet) : halo qui quitte la silhouette ; muffle (bleu) : l'eau monte et brouille tout ce qu'elle couvre.
 * La danse suit les battements repérés d'avance dans le morceau (rhythm.js), donc aussi le bouton Vitesse.
 */
export class AsciiSpeaker {
  constructor(canvas, analyser, screen = new AsciiScreen(canvas)) {
    this.screen = screen;
    this.analyser = analyser;
    this.data = new Float32Array(analyser.fftSize);
    this.bassLevel = new BassLevel();
    this.beats = [];
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    this.amounts = { bass: 0, reverb: 0, muffle: 0 };
    Object.assign(this, { angle: 0.6, push: 0, roll: 0, time: 0, elapsed: 0, aura: blankAura() });
    this.draw(danceSize(0, 0), null, 0, 0);
  }

  /** `position` : instant du morceau qu'on entend, en secondes. */
  update(playing, dt, position, { speed, ...levels }) {
    if (this.still.matches) return;
    const { amounts } = this;
    for (const name of Object.keys(amounts)) amounts[name] = this.settle(amounts[name], amountOf(levels[name]), dt);
    const size = danceSize(amounts.bass, amounts.muffle);
    const songDt = dt * speed;
    if (playing) this.listen(songDt);
    // L'image reste affichée le temps d'une trame : on vise son milieu.
    const now = position + (FRAME_S / 2) * speed;
    const pulse = playing ? pulseAt(this.beats, now) : null;
    const swing = pulse ? danceForce(pulse.strength) * Math.exp(-pulse.age / SWING_S) : 0;
    const side = pulse && pulse.index % 2 ? 1 : -1;
    this.push = ease(this.push, playing ? size.push * (this.bassLevel.value * 2 - 1) : 0, songDt, PUSH_S);
    this.roll = ease(this.roll, side * size.roll * swing, songDt, ROLL_S);
    const spin = playing ? speed ** SPIN.speedPower * (SPIN.playing + SPIN.kick * amounts.bass * swing) : SPIN.idle;
    this.angle = (this.angle + spin * dt) % (2 * Math.PI);
    this.time += songDt;
    this.elapsed += dt;
    if (this.elapsed < FRAME_S) return;
    const ripples = playing ? ripplesAt(this.beats, now, amounts.bass, amounts.reverb) : [];
    this.draw(size, pulse, swing, this.elapsed * speed, ripples, playing ? this.bassLevel.value : 0);
    this.elapsed %= FRAME_S;
  }

  /** L'effet glisse vers son nouveau dosage : l'eau monte, le halo s'étend. */
  settle(from, to, dt) {
    const next = ease(from, to, dt, SETTLE_S);
    return Math.abs(next - to) < SETTLED ? to : next;
  }

  listen(songDt) {
    this.analyser.getFloatTimeDomainData(this.data);
    this.bassLevel.update(rms([this.data]), songDt);
  }

  draw(size, pulse, swing, songDt, ripples = [], level = 0) {
    const { bass, reverb, muffle } = this.amounts;
    const body = drawSpeaker({
      angle: this.angle, push: this.push, roll: this.roll, level, heat: bass * swing,
      ...danceStep(pulse, size),
    });
    this.aura = stepAura(this.aura, body, reverb, AURA_REST + (1 - AURA_REST) * swing, songDt);
    const scene = blend(body, addAura(body, this.aura, reverb), addRipples(body, ripples));
    this.screen.show(addWater(scene, muffle, this.time, swing));
  }
}
