/** Vie d'une onde, en secondes du morceau ; la reverb l'allonge d'autant au maximum. */
const RIPPLE_LIFE_S = 0.95;
const REVERB_LINGER = 0.7;
/** Un coup faible se voit encore : part acquise d'avance, le reste vient de sa force et du bouton Bass. */
const RIPPLE_BASE = { hit: 0.35, bass: 0.85 };

/** Indice du dernier élément daté avant `time`, -1 s'il n'y en a pas. */
function lastAt(list, time) {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/**
 * Où en est `time` dans la pulsation : rang, `age` et force du dernier battement,
 * `phase` (0 à 1) vers le suivant.
 * `null` hors des battements.
 */
export function pulseAt(beats, time) {
  const index = lastAt(beats, time);
  if (index < 0 || index >= beats.length - 1) return null;
  const { time: start, strength } = beats[index];
  const age = time - start;
  return { index, age, phase: age / (beats[index + 1].time - start), strength };
}

/** Coup le plus récent et coup suivant autour de `time`. Sans coup : âge ou attente infinis, force 0. */
export function hitAt(hits, time) {
  const index = lastAt(hits, time);
  const [last, next] = [hits[index], hits[index + 1]];
  return {
    age: last ? time - last.time : Infinity, strength: last?.strength ?? 0,
    wait: next ? next.time - time : Infinity, nextStrength: next?.strength ?? 0,
  };
}

/** Valeur à `time` d'une courbe échantillonnée `rate` fois par seconde, 0 en dehors. */
export const levelAt = (levels, rate, time) => levels[Math.round(time * rate)] ?? 0;

/**
 * Ondes visibles à `time` : une par coup entendu, jamais une de plus. `low` : grosse caisse et basse, `mid` : voix,
 * mélodie, caisse claire. La reverb les fait durer. `heat` fait passer les graves du blanc (0) au rouge (1).
 */
export function ripplesAt({ low, mid }, time, bass, reverb) {
  const life = RIPPLE_LIFE_S * (1 + REVERB_LINGER * reverb);
  const boost = RIPPLE_BASE.bass + (1 - RIPPLE_BASE.bass) * bass;
  const waves = (kind, hits, ripple) => hits.slice(lastAt(hits, time - life) + 1, lastAt(hits, time) + 1)
    .map(({ time: start, strength }) => {
      const force = RIPPLE_BASE.hit + (1 - RIPPLE_BASE.hit) * strength;
      return { kind, age: time - start, life, ...ripple(force, strength) };
    });
  return [
    ...waves("low", low, (force, strength) => ({ strength: force * boost, heat: strength * bass })),
    ...waves("mid", mid, (force) => ({ strength: force, heat: 0 })),
  ];
}
