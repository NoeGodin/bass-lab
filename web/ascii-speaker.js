import { AsciiScreen } from "./ascii-screen.js";
import { hitAt, levelAt, pulseAt, ripplesAt } from "./beat.js";
import { clamp } from "./dom.js";
import { NO_RHYTHM } from "./rhythm.js";
import { addAura, addRipples, addWater, blankAura, blend, stepAura } from "./speaker-effects.js";
import { drawSpeaker } from "./speaker-render.js";

const LEVEL_MAX = 20;
const LEVEL_STANDARD_MAX = 10;
const STANDARD_SHARE = 0.8;
const CURVE = 0.7;

const FRAME_S = 1 / 30;
const SPIN = { playing: 0.7, idle: 0.22, kick: 2.4, speedPower: 1.5 };
const PUSH_S = 0.03;
/** Durée d'un saut complet ; entre deux coups rapprochés, elle n'en prend que cette part et saute moins haut. */
const FLIGHT = { full: 0.3, share: 0.6 };
/** Même faible, un coup se voit ; même sans grosse caisse, elle se balance sur le temps. */
const danceForce = (strength) => 0.35 + 0.65 * strength;
const SWING_S = 0.25;
const SPARK_S = 0.07;
/** Rebond après un coup : grave, elle se tasse ; médium, elle s'étire, moins fort. */
const BOUNCE = { decay: 8, turn: 20, mid: 0.6 };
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

const strike = ({ age, strength }, seconds) => (strength ? danceForce(strength) * Math.exp(-age / seconds) : 0);
const bounce = (hit) => strike(hit, 1 / BOUNCE.decay) * (hit.strength ? Math.cos(hit.age * BOUNCE.turn) : 0);

/**
 * Pas de danse à un instant (voir `hitAt`) : elle décolle juste à temps pour retomber pile sur le prochain coup grave.
 * Grave et médium s'additionnent.
 */
export function danceStep(low, mid, size) {
  const flight = Math.min(FLIGHT.full, FLIGHT.share * (low.age + low.wait));
  const lift = low.wait < flight ? Math.sin(Math.PI * (low.wait / flight)) : 0;
  return {
    hop: lift && danceForce(low.nextStrength) * size.hop * (flight / FLIGHT.full) * lift,
    squash: size.squash * clamp(bounce(low) - BOUNCE.mid * bounce(mid), -1, 1),
  };
}

const ease = (from, to, dt, seconds) => from + (to - from) * (1 - Math.exp(-dt / seconds));

const SILENT = hitAt([], 0);

/**
 * Enceinte qui tourne et danse sur un canvas de caractères. Chaque famille de sons a son geste : les graves la font sauter,
 * la tassent et lancent une onde ; voix, mélodie et caisse claire l'étirent et lancent une onde dorée ; les aigus allument
 * le tweeter ; la pulsation la balance d'un côté à l'autre.
 * Bass (rouge) : sauts, membrane rougeoyante, ondes rouges ; reverb (cyan à violet) : halo qui quitte la silhouette ;
 * muffle (bleu) : l'eau monte et brouille tout ce qu'elle couvre.
 * Tout est repéré d'avance dans le morceau (rhythm.js) : l'image suit le son entendu, retard du casque et Vitesse compris.
 */
export class AsciiSpeaker {
  constructor(canvas, screen = new AsciiScreen(canvas)) {
    this.screen = screen;
    this.rhythm = NO_RHYTHM;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    this.amounts = { bass: 0, reverb: 0, muffle: 0 };
    Object.assign(this, { angle: 0.6, push: 0, roll: 0, time: 0, elapsed: 0, aura: blankAura() });
    this.draw(danceSize(0, 0), this.listen(false, 0), 0);
  }

  /** `position` : instant du morceau qu'on entend, en secondes. */
  update(playing, dt, position, { speed, ...levels }) {
    if (this.still.matches) return;
    const { amounts } = this;
    for (const name of Object.keys(amounts)) amounts[name] = this.settle(amounts[name], amountOf(levels[name]), dt);
    const size = danceSize(amounts.bass, amounts.muffle);
    const songDt = dt * speed;
    // L'image reste affichée le temps d'une trame : on vise son milieu.
    const sound = this.listen(playing, position + (FRAME_S / 2) * speed);
    const { pulse, level, swing } = sound;
    const side = pulse && pulse.index % 2 ? 1 : -1;
    const sway = pulse ? danceForce(pulse.strength) * Math.exp(-pulse.age / SWING_S) : 0;
    this.push = ease(this.push, playing ? size.push * (level * 2 - 1) : 0, songDt, PUSH_S);
    this.roll = ease(this.roll, side * size.roll * sway, songDt, ROLL_S);
    const spin = playing ? speed ** SPIN.speedPower * (SPIN.playing + SPIN.kick * amounts.bass * swing) : SPIN.idle;
    this.angle = (this.angle + spin * dt) % (2 * Math.PI);
    this.time += songDt;
    this.elapsed += dt;
    if (this.elapsed < FRAME_S) return;
    this.draw(size, sound, this.elapsed * speed);
    this.elapsed %= FRAME_S;
  }

  /** Ce qui sonne à `now` : derniers coups, pulsation, niveau du grave et ondes en cours. En pause, rien. */
  listen(playing, now) {
    if (!playing) return { low: SILENT, mid: SILENT, pulse: null, level: 0, swing: 0, spark: 0, ripples: [] };
    const { beats, hits, levels, frameRate } = this.rhythm;
    const low = hitAt(hits.low, now);
    return {
      low, mid: hitAt(hits.mid, now), pulse: pulseAt(beats, now), level: levelAt(levels, frameRate, now),
      swing: strike(low, SWING_S), spark: strike(hitAt(hits.high, now), SPARK_S),
      ripples: ripplesAt(hits, now, this.amounts.bass, this.amounts.reverb),
    };
  }

  /** L'effet glisse vers son nouveau dosage : l'eau monte, le halo s'étend. */
  settle(from, to, dt) {
    const next = ease(from, to, dt, SETTLE_S);
    return Math.abs(next - to) < SETTLED ? to : next;
  }

  draw(size, { low, mid, level, swing, spark, ripples }, songDt) {
    const { bass, reverb, muffle } = this.amounts;
    const body = drawSpeaker({
      angle: this.angle, push: this.push, roll: this.roll, level, spark, heat: bass * swing,
      ...danceStep(low, mid, size),
    });
    this.aura = stepAura(this.aura, body, reverb, AURA_REST + (1 - AURA_REST) * swing, songDt);
    const scene = blend(body, addAura(body, this.aura, reverb), addRipples(body, ripples));
    this.screen.show(addWater(scene, muffle, this.time, swing));
  }
}
