/**
 * Coups qu'on entend vraiment dans une famille de sons, à partir de sa courbe d'attaques (rhythm.js) :
 * un sommet net, qui dépasse ce qui l'entoure et compte face aux coups forts du passage.
 */
const AROUND_S = 0.12;
const PASSAGE_S = 3;
/** Un sommet dépasse d'autant la moyenne de ses voisins, sinon c'est du frémissement. */
const STANDOUT = 1.5;
/** Un passage calme se juge à sa propre mesure, mais jamais sous cette part du plus fort du morceau. */
const QUIET_SHARE = 0.12;
const LEVEL_FADE_S = 3;

/** Maximum de la courbe à `reach` trames de part et d'autre de chaque trame. */
function maxAround(curve, reach) {
  const out = new Float32Array(curve.length);
  const queue = new Int32Array(curve.length);
  let [head, tail] = [0, 0];
  for (let i = 0; i < curve.length + reach; i++) {
    if (i < curve.length) {
      while (tail > head && curve[queue[tail - 1]] <= curve[i]) tail--;
      queue[tail++] = i;
    }
    if (i < reach) continue;
    while (queue[head] < i - 2 * reach) head++;
    out[i - reach] = curve[queue[head]];
  }
  return out;
}

function meanAround(curve, reach) {
  const sums = new Float64Array(curve.length + 1);
  for (let i = 0; i < curve.length; i++) sums[i + 1] = sums[i] + curve[i];
  return Float32Array.from(curve, (_, i) => {
    const [from, to] = [Math.max(0, i - reach), Math.min(curve.length, i + reach + 1)];
    return (sums[to] - sums[from]) / (to - from);
  });
}

/** Coups [{ time, strength }] : secondes, et force de 0 à 1. `gap` : écart minimal ; `least` : force minimale. */
export function findHits(curve, frameRate, { gap, least }) {
  const frames = (seconds) => Math.max(1, Math.round(seconds * frameRate));
  const loudest = curve.reduce((a, b) => Math.max(a, b), 0);
  if (loudest <= 0) return [];
  const [summit, passage] = [maxAround(curve, frames(gap / 2)), maxAround(curve, frames(PASSAGE_S))];
  const around = meanAround(curve, frames(AROUND_S));
  const hits = [];
  for (let i = 0; i < curve.length; i++) {
    const strength = curve[i] / Math.max(passage[i], QUIET_SHARE * loudest);
    if (curve[i] < summit[i] || strength < least || curve[i] < STANDOUT * around[i]) continue;
    const time = i / frameRate;
    if (hits.length && time - hits.at(-1).time < gap / 2) continue;
    hits.push({ time, strength });
  }
  return hits;
}

/** Niveau ramené trame par trame à son maximum récent, de 0 à 1 : voyants et membrane. */
export function relativeLevels(curve, frameRate, floor) {
  const fade = Math.exp(-1 / (LEVEL_FADE_S * frameRate));
  let ceiling = 0;
  return Float32Array.from(curve, (level) => {
    ceiling = Math.max(level, ceiling * fade);
    return ceiling > floor ? level / ceiling : 0;
  });
}
