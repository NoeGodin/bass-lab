const CEILING_S = 3;
const FLOOR = 0.005;
/** Durée de battement de référence : les ondes sont réglées pour 120 BPM et s'étirent avec le tempo. */
const REFERENCE_GAP_S = 0.5;
/** Une onde se voit à chaque battement : part acquise d'avance, le reste vient de la force du grave et du bouton Bass. */
const RIPPLE_BASE = { beat: 0.7, bass: 0.85 };
const RIPPLE_BEATS = 5;
const ECHO_BEATS = 0.5;
const ECHO_COPIES = 2;
const ECHO_FADE = 0.65;

/** Niveau du grave ramené à son maximum récent, de 0 à 1 : voyants et membrane. */
export class BassLevel {
  constructor() { Object.assign(this, { ceiling: 0, value: 0 }); }

  update(level, dt) {
    this.ceiling = Math.max(level, this.ceiling * Math.exp(-dt / CEILING_S));
    this.value = this.ceiling > FLOOR ? level / this.ceiling : 0;
  }
}

/** Indice du dernier battement avant `time`, -1 s'il n'y en a pas. */
function lastBeat(beats, time) {
  let [low, high] = [0, beats.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (beats[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/**
 * Où en est `time` dans la pulsation : `age` depuis le dernier battement, `phase` (0 à 1) vers le suivant,
 * forces des deux. `null` hors des battements.
 */
export function pulseAt(beats, time) {
  const index = lastBeat(beats, time);
  if (index < 0 || index >= beats.length - 1) return null;
  const [beat, next] = [beats[index], beats[index + 1]];
  const age = time - beat.time;
  return { index, age, phase: age / (next.time - beat.time), strength: beat.strength, nextStrength: next.strength };
}

/**
 * Ondes de choc visibles à `time` : une par battement. La reverb les répète aux demi-temps.
 * `heat` les fait passer du blanc (0) au rouge (1) : il faut du grave dans le morceau et du bouton Bass.
 * L'âge se compte en battements, pour que les ondes avancent au tempo.
 */
export function ripplesAt(beats, time, bass, reverb) {
  const index = lastBeat(beats, time);
  if (index < 0) return [];
  const copies = Math.ceil(reverb * ECHO_COPIES);
  const ripples = [];
  for (let i = Math.max(0, index - RIPPLE_BEATS); i <= index; i++) {
    const { time: start, strength } = beats[i];
    const force = (RIPPLE_BASE.beat + (1 - RIPPLE_BASE.beat) * strength) * (RIPPLE_BASE.bass + (1 - RIPPLE_BASE.bass) * bass);
    const gap = (beats[i + 1]?.time ?? start + REFERENCE_GAP_S) - start;
    for (let n = 0; n <= copies; n++) {
      const age = ((time - start) / gap - n * ECHO_BEATS) * REFERENCE_GAP_S;
      if (age >= 0) ripples.push({ age, strength: force * ECHO_FADE ** n, heat: strength * bass });
    }
  }
  return ripples;
}
