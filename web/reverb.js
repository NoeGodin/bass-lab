const RAMP_S = 0.02;
/** Réglage à zéro : la reverb s'éteint en douceur. */
const OFF_FADE_S = 0.25;
/** Réverbération de trop : elle s'efface plus vite. */
const DROP_FADE_S = 0.1;
/** Après ce nombre de constantes de temps, un fondu ne s'entend plus. */
const FADE_LENGTHS = 7;
/** Le bouton tourne encore si un autre niveau arrive avant ce délai. */
const SETTLE_MS = 120;
/** Anciennes réverbérations qui peuvent finir en même temps : chacune coûte cher à calculer. */
const MAX_TAILS = 2;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Reverb qui change de niveau sans coupure : chaque niveau a sa propre convolution. L'ancienne ne reçoit plus de son
 * mais finit de résonner pendant que la nouvelle s'installe. À zéro, plus rien n'est branché.
 */
export class Reverb {
  constructor(ctx, { input, output, loadIr }) {
    Object.assign(this, { ctx, input, output, loadIr });
    this.level = 0;
    this.voice = null;
    this.tails = [];
  }

  /** `gain` : volume de la reverb ; `onReady` : appelé quand ce niveau commence à s'entendre. */
  async set(level, gain, onReady) {
    this.level = level;
    if (level === 0) {
      if (this.voice) this.fade(this.release(), OFF_FADE_S);
      onReady();
      return;
    }
    if (this.voice) {
      // Pendant qu'on tourne le bouton, seul le volume suit ; la convolution change une fois le bouton posé.
      this.ramp(this.voice.wet.gain, gain);
      onReady();
      await wait(SETTLE_MS);
      if (this.level !== level) return;
    }
    const ir = await this.loadIr(level);
    if (this.level !== level || this.voice?.level === level) return;
    if (this.voice) this.ringOut(this.release());
    this.voice = this.start(level, ir, gain);
    onReady();
  }

  ramp(param, value, timeConstant = RAMP_S) { param.setTargetAtTime(value, this.ctx.currentTime, timeConstant); }

  start(level, buffer, gain) {
    const feed = new GainNode(this.ctx, { gain: 0 });
    const convolver = new ConvolverNode(this.ctx, { disableNormalization: true, buffer });
    const wet = new GainNode(this.ctx, { gain });
    this.input.connect(feed).connect(convolver).connect(wet).connect(this.output);
    this.ramp(feed.gain, 1);
    return { level, feed, wet, duration: buffer.duration };
  }

  /** Coupe l'arrivée du son dans la convolution en cours, et la renvoie. */
  release() {
    const { voice } = this;
    this.voice = null;
    this.ramp(voice.feed.gain, 0);
    return voice;
  }

  ringOut(voice) {
    this.tails = [...this.tails, voice];
    while (this.tails.length > MAX_TAILS) this.fade(this.tails[0], DROP_FADE_S);
    setTimeout(() => this.unplug(voice), (voice.duration + RAMP_S * FADE_LENGTHS) * 1000);
  }

  fade(voice, timeConstant) {
    this.tails = this.tails.filter((tail) => tail !== voice);
    this.ramp(voice.wet.gain, 0, timeConstant);
    setTimeout(() => this.unplug(voice), timeConstant * FADE_LENGTHS * 1000);
  }

  /** Peut être appelé deux fois pour la même convolution : sans effet la seconde. */
  unplug(voice) {
    if (voice.isUnplugged) return;
    voice.isUnplugged = true;
    this.tails = this.tails.filter((tail) => tail !== voice);
    this.input.disconnect(voice.feed);
    voice.wet.disconnect();
  }
}
