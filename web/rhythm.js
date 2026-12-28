import { findHits, relativeLevels } from "./hits.js";
import { WAVE_COLUMNS, normalizedPeak, peaks } from "./waveform.js";

/**
 * Repère la pulsation d'un morceau entier, celle sur laquelle on tape du pied.
 * Méthode de D. Ellis, « Beat Tracking by Dynamic Programming » (2007), celle de librosa :
 * 1. courbe des attaques (flux spectral) ; 2. tempo par autocorrélation ; 3. suite de battements la plus
 * régulière qui tombe sur les attaques les plus fortes, par programmation dynamique.
 * Repère aussi chaque coup, famille par famille (hits.js) : la pulsation est régulière, les coups non.
 */
const TARGET_RATE = 22050;
const FFT_SIZE = 1024;
const HOP = 256;
const LAG = 2;
const BANDS = 40;
const [LOW_HZ, HIGH_HZ] = [30, 10000];
const BASS_HZ = 150;
/** Poids des attaques graves dans la courbe : la grosse caisse porte la pulsation. */
const BASS_WEIGHT = 0.25;
const LOG_GAIN = 100;
/** Voix, mélodie et caisse claire ; puis charleys et cymbales. */
const [MID_HZ, TOP_HZ] = [[250, 5000], [6000, HIGH_HZ]];
const HITS = { low: { gap: 0.1, least: 0.3 }, mid: { gap: 0.1, least: 0.3 }, high: { gap: 0.08, least: 0.3 } };
const BASS_FLOOR = 0.0005;
/** Niveau d'une bande qui remplit un octet du spectre gardé pour l'écran. */
const SPECTRUM_FULL = 4;

const TEMPO = { min: 55, max: 210, center: 120, octaves: 0.9 };
/** L'autocorrélation confond volontiers un tempo avec ces multiples (triolets, croches pointées, double). */
const TEMPO_RATIOS = [1, 2, 1 / 2, 4 / 3, 3 / 4, 3 / 2, 2 / 3];
const ATTACK_REACH = 3;
/** Plus c'est grand, plus les battements restent réguliers : évite de glisser à contretemps dans les breaks. */
const TIGHTNESS = 1000;
const SILENCE = 0.02;

/** Mono, ramené vers 22 kHz par moyennage : assez pour les attaques, deux fois moins de calcul. */
function toMono(channels, sampleRate) {
  const factor = Math.max(1, Math.round(sampleRate / TARGET_RATE));
  const out = new Float32Array(Math.floor(channels[0].length / factor));
  const scale = 1 / (factor * channels.length);
  for (const samples of channels) {
    for (let i = 0; i < out.length; i++) for (let k = 0; k < factor; k++) out[i] += samples[i * factor + k] * scale;
  }
  return { samples: out, rate: sampleRate / factor };
}

/** FFT radix-2 en place sur des tables précalculées. */
function createFft(size) {
  const bits = Math.log2(size);
  const reversed = Uint32Array.from({ length: size }, (_, i) => {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    return r;
  });
  const cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size));
  const sin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / size));
  return (input, re, im) => {
    for (let i = 0; i < size; i++) { re[i] = input[reversed[i]]; im[i] = 0; }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let start = 0; start < size; start += 2 * half) {
        for (let k = 0; k < half; k++) {
          const [a, b] = [start + k, start + k + half];
          const xr = re[b] * cos[k * step] - im[b] * sin[k * step];
          const xi = re[b] * sin[k * step] + im[b] * cos[k * step];
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  };
}

const toMel = (hz) => 2595 * Math.log10(1 + hz / 700);
const fromMel = (mel) => 700 * (10 ** (mel / 2595) - 1);

/** Bande de chaque raie de la FFT, réparties comme l'oreille les distingue (échelle mel). */
function bandEdges(rate) {
  const [low, high] = [toMel(LOW_HZ), toMel(Math.min(HIGH_HZ, rate / 2))];
  return Array.from({ length: BANDS + 1 }, (_, i) => Math.round((fromMel(low + ((high - low) * i) / BANDS) * FFT_SIZE) / rate));
}

/** Pour chaque bande, 1 si elle tient entre ces fréquences, 0 sinon. */
function bandsWithin(edges, rate, [from, to]) {
  const hz = (bin) => (bin * rate) / FFT_SIZE;
  return Array.from({ length: BANDS }, (_, b) => Number(hz(edges[b]) >= from && hz(edges[b + 1]) <= to * 1.02));
}

/** Courbes des attaques, une valeur par trame : toutes bandes, puis par famille. `level` : niveau du grave,
 * `midLevel` et `highLevel` ceux des autres familles, `spectrum` : toutes les bandes, trame après trame. */
export function onsetCurves({ samples, rate }) {
  const frames = Math.max(0, Math.floor(samples.length / HOP));
  const fft = createFft(FFT_SIZE);
  const window = Float32Array.from({ length: FFT_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE));
  const edges = bandEdges(rate);
  const [isMid, isHigh] = [MID_HZ, TOP_HZ].map((range) => bandsWithin(edges, rate, range));
  const bassBins = Math.ceil((BASS_HZ * FFT_SIZE) / rate);
  const [frame, re, im] = [new Float32Array(FFT_SIZE), new Float64Array(FFT_SIZE), new Float64Array(FFT_SIZE)];
  const levels = Array.from({ length: LAG + 1 }, () => new Float32Array(BANDS + 1));
  const [all, bass, mid, high, level, midLevel, highLevel] = Array.from({ length: 7 }, () => new Float32Array(frames));
  const spectrum = { bands: BANDS, values: new Uint8Array(frames * BANDS), tops: new Uint8Array(BANDS) };
  for (let f = 0; f < frames; f++) {
    const start = f * HOP - FFT_SIZE / 2;
    for (let i = 0; i < FFT_SIZE; i++) frame[i] = (samples[start + i] ?? 0) * window[i];
    fft(frame, re, im);
    const power = (from, to) => {
      let sum = 0;
      for (let b = from; b < Math.max(to, from + 1); b++) sum += Math.hypot(re[b], im[b]);
      return sum / Math.max(1, to - from);
    };
    const [now, before] = [levels[f % (LAG + 1)], levels[(f + 1) % (LAG + 1)]];
    for (let b = 0; b < BANDS; b++) {
      const loudness = power(edges[b], edges[b + 1]) / FFT_SIZE;
      now[b] = Math.log1p(LOG_GAIN * loudness);
      const shown = Math.min(255, (255 * now[b]) / SPECTRUM_FULL);
      spectrum.values[f * BANDS + b] = shown;
      spectrum.tops[b] = Math.max(spectrum.tops[b], shown);
      midLevel[f] += loudness * isMid[b];
      highLevel[f] += loudness * isHigh[b];
      if (f < LAG) continue;
      const rise = Math.max(0, now[b] - before[b]) / BANDS;
      all[f] += rise;
      mid[f] += rise * isMid[b];
      high[f] += rise * isHigh[b];
    }
    level[f] = now[BANDS] = power(1, bassBins) / FFT_SIZE;
    if (f >= LAG) bass[f] = Math.max(0, now[BANDS] - before[BANDS]);
  }
  return { all, bass, mid, high, level, midLevel, highLevel, spectrum, frameRate: rate / HOP };
}

function normalized(curve) {
  const mean = curve.reduce((a, b) => a + b, 0) / curve.length;
  const deviation = Math.sqrt(curve.reduce((a, b) => a + (b - mean) ** 2, 0) / curve.length);
  return deviation > 0 ? curve.map((v) => v / deviation) : curve;
}

/** Préférence humaine : on tape du pied autour de 120 BPM, rarement à la moitié ou au double. */
const tempoTaste = (bpm) => Math.exp(-0.5 * (Math.log2(bpm / TEMPO.center) / TEMPO.octaves) ** 2);

/** Période (en trames, non entière) qui se répète le mieux, préférence humaine comprise. */
export function findPeriod(curve, frameRate) {
  const mean = curve.reduce((a, b) => a + b, 0) / curve.length;
  const correlation = (lag) => {
    let sum = 0;
    for (let i = lag; i < curve.length; i++) sum += (curve[i] - mean) * (curve[i - lag] - mean);
    return sum / (curve.length - lag);
  };
  const [from, to] = [Math.floor((60 * frameRate) / TEMPO.max), Math.ceil((60 * frameRate) / TEMPO.min)];
  const table = Float64Array.from({ length: 4 * to + 5 }, (_, lag) => (lag >= from / 2 && lag < curve.length / 2 ? correlation(lag) : 0));
  const at = (lag) => { const i = Math.floor(lag); return table[i] + (table[i + 1] - table[i]) * (lag - i); };
  let best = { score: -Infinity, period: from };
  for (let period = from; period <= to; period += 0.05) {
    const support = at(period) + 0.5 * at(2 * period) + 0.25 * at(4 * period);
    const score = support * tempoTaste((60 * frameRate) / period);
    if (score > best.score) best = { score, period };
  }
  return best.period;
}

function smoothed(curve, sigma) {
  const reach = Math.ceil(3 * sigma);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / sigma) ** 2));
  return curve.map((_, i) => {
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += (curve[i + k] ?? 0) * weights[k + reach];
    return sum;
  });
}

/** Trames des battements : le meilleur compromis entre attaques fortes et écart constant. */
export function trackBeats(curve, period) {
  const local = smoothed(curve, period / 32);
  const [near, far] = [Math.round(period / 2), Math.round(period * 2)];
  const cost = Float64Array.from({ length: far + 1 }, (_, gap) => (gap ? TIGHTNESS * Math.log(gap / period) ** 2 : 0));
  const total = new Float64Array(local.length);
  const previous = new Int32Array(local.length).fill(-1);
  for (let i = 0; i < local.length; i++) {
    let best = 0;
    for (let gap = near; gap <= far && gap <= i; gap++) {
      const score = total[i - gap] - cost[gap];
      if (score > best) { best = score; previous[i] = i - gap; }
    }
    total[i] = local[i] + best;
  }
  let last = Math.max(0, total.length - Math.ceil(period));
  for (let i = last; i < total.length; i++) if (total[i] > total[last]) last = i;
  const beats = [];
  for (let i = last; i >= 0; i = previous[i]) beats.push(i);
  return beats.reverse();
}

const peakNear = (curve, at, reach) => {
  let peak = 0;
  for (let i = Math.max(0, at - reach); i <= Math.min(curve.length - 1, at + reach); i++) peak = Math.max(peak, curve[i]);
  return peak;
};

/** Suit les battements à chaque tempo plausible et garde celui qui tombe sur les attaques les plus fortes. */
function bestBeats(curve, frameRate) {
  const guess = findPeriod(curve, frameRate);
  const candidates = TEMPO_RATIOS.map((ratio) => ({ period: guess * ratio, bpm: (60 * frameRate) / (guess * ratio) }))
    .filter(({ bpm }) => bpm >= TEMPO.min && bpm <= TEMPO.max)
    .map(({ period, bpm }) => {
      const frames = trackBeats(curve, period);
      const attack = frames.reduce((sum, f) => sum + peakNear(curve, f, ATTACK_REACH), 0) / frames.length;
      return { period, bpm, frames, score: attack * tempoTaste(bpm) };
    });
  return candidates.reduce((best, c) => (c.score > best.score ? c : best));
}

const wave = (curve) => normalizedPeak(peaks(curve, WAVE_COLUMNS));
const bytes = (curve) => Uint8Array.from(normalizedPeak(curve), (v) => 255 * v);

/** Avant la réponse de l'analyse, ou dans le silence : rien à suivre. */
export const NO_RHYTHM = {
  bpm: 0, beats: [], hits: { low: [], mid: [], high: [] }, levels: new Float32Array(0), frameRate: 1,
  spectrum: { bands: BANDS, values: new Uint8Array(0), tops: new Uint8Array(BANDS) }, waves: null, detail: null,
};

/**
 * `channels` : Float32Array par canal. Temps en secondes, forces de 0 à 1.
 * - `beats` : [{ time, strength }], pulsation régulière et force du grave dessus ;
 * - `hits` : { low, mid, high }, chaque coup entendu par famille ;
 * - `levels` : niveau du grave de 0 à 1, `frameRate` valeurs par seconde ;
 * - `spectrum` : { bands, values, tops }, `bands` octets par trame et le maximum de chaque bande ;
 * - `waves` : { low, mid, high }, le morceau résumé pour la vue d'ensemble ;
 * - `detail` : { low, mid, high }, un octet par trame pour la vue rapprochée.
 */
export function analyzeRhythm(channels, sampleRate) {
  const { all, bass, mid, high, level, midLevel, highLevel, spectrum, frameRate } = onsetCurves(toMono(channels, sampleRate));
  if (!all.some((v) => v > SILENCE)) return NO_RHYTHM;
  const [wide, low] = [normalized(all), normalized(bass)];
  const curve = wide.map((v, i) => v + BASS_WEIGHT * low[i]);
  const { period, bpm, frames } = bestBeats(curve, frameRate);
  const reach = Math.round(period / 10);
  const peaks = frames.map((f) => peakNear(low, f, reach));
  const loud = [...peaks].sort((a, b) => a - b)[Math.floor(peaks.length * 0.8)] || 1;
  return {
    bpm,
    beats: frames.map((f, i) => ({ time: f / frameRate, strength: Math.min(1, peaks[i] / loud) })),
    hits: {
      low: findHits(bass, frameRate, HITS.low),
      mid: findHits(mid, frameRate, HITS.mid),
      high: findHits(high, frameRate, HITS.high),
    },
    levels: relativeLevels(level, frameRate, BASS_FLOOR),
    frameRate,
    spectrum,
    waves: { low: wave(level), mid: wave(midLevel), high: wave(highLevel) },
    detail: { low: bytes(level), mid: bytes(midLevel), high: bytes(highLevel) },
  };
}
