import assert from "node:assert/strict";
import { test } from "node:test";
import { findHits, relativeLevels } from "../web/hits.js";
import { NO_RHYTHM, analyzeRhythm } from "../web/rhythm.js";

const RATE = 44100;

/** Grosse caisse sur chaque temps, charley à contretemps ; `isMuted` retire la grosse caisse. */
function song({ bpm, seconds, start = 0.3, isMuted = () => false }) {
  const samples = new Float32Array(seconds * RATE);
  const gap = 60 / bpm;
  const hit = (time, length, wave) => {
    const from = Math.round(time * RATE);
    for (let i = 0; i < length * RATE && from + i < samples.length; i++) samples[from + i] += wave(i / RATE);
  };
  for (let time = start; time < seconds; time += gap) {
    if (!isMuted(time)) hit(time, 0.2, (t) => 0.8 * Math.exp(-t * 18) * Math.sin(2 * Math.PI * 60 * t));
    hit(time, 0.03, (t) => 0.12 * Math.exp(-t * 150) * Math.sin(2 * Math.PI * 3000 * t));
    hit(time + gap / 2, 0.03, (t) => 0.08 * Math.exp(-t * 150) * Math.sin(2 * Math.PI * 7000 * t));
  }
  return samples;
}

function worstError(beats, bpm, start) {
  const gap = 60 / bpm;
  return Math.max(...beats.map(({ time }) => Math.abs((((time - start) / gap + 0.5) % 1) - 0.5) * gap));
}

test("retrouve tempo et battements à 30 ms près, de 84 à 150 BPM", () => {
  for (const bpm of [84, 100, 124, 150]) {
    const { bpm: found, beats } = analyzeRhythm([song({ bpm, seconds: 20 })], RATE);
    assert.ok(Math.abs(found - bpm) < bpm * 0.02, `${bpm} : ${found}`);
    assert.ok(beats.length >= (19 * bpm) / 60 - 2);
    assert.ok(worstError(beats.slice(1, -1), bpm, 0.3) < 0.03, `${bpm} : ${worstError(beats.slice(1, -1), bpm, 0.3)}`);
  }
});

test("croches pointées régulières : ne prend pas leur rythme pour le tempo", () => {
  const samples = song({ bpm: 90, seconds: 24 });
  const dotted = song({ bpm: 120, seconds: 24, isMuted: () => true });
  const { bpm } = analyzeRhythm([samples.map((v, i) => v + 2 * dotted[i])], RATE);
  assert.ok(Math.abs(bpm - 90) < 2, String(bpm));
});

test("garde la pulsation quand la grosse caisse s'arrête, et le dit par la force", () => {
  const isMuted = (time) => time > 8 && time < 14;
  const { beats } = analyzeRhythm([song({ bpm: 120, seconds: 24, isMuted })], RATE);
  assert.ok(worstError(beats.slice(1, -1), 120, 0.3) < 0.03);
  const mean = (list) => list.reduce((sum, b) => sum + b.strength, 0) / list.length;
  assert.ok(mean(beats.filter((b) => b.time > 8.4 && b.time < 13.6)) < 0.1);
  assert.ok(mean(beats.filter((b) => b.time > 15)) > 0.8);
});

test("silence ou son trop court : aucun battement", () => {
  assert.deepEqual(analyzeRhythm([new Float32Array(RATE * 5)], RATE), NO_RHYTHM);
  assert.deepEqual(analyzeRhythm([new Float32Array(10)], RATE), NO_RHYTHM);
});

/** Sons brefs aux instants donnés, à cette fréquence. */
function notes(times, hz, { length = 0.2, decay = 18, gain = 0.5 } = {}) {
  const samples = new Float32Array(8 * RATE);
  for (const time of times) {
    const from = Math.round(time * RATE);
    for (let i = 0; i < length * RATE; i++) {
      const t = i / RATE;
      samples[from + i] += gain * Math.min(1, t * 500) * Math.exp(-t * decay) * Math.sin(2 * Math.PI * hz * t);
    }
  }
  return samples;
}

test("coups : chaque famille retrouve les siens, à 25 ms près, même hors du temps", () => {
  const times = { low: [0.5, 0.75, 1.63, 2.5, 3.31, 5, 5.17, 6.4], mid: [0.5, 1.1, 1.9, 2.5, 4.2, 6.77], high: [0.9, 1.3, 3.7, 6.1] };
  const parts = [notes(times.low, 55), notes(times.mid, 880), notes(times.high, 8000, { decay: 60 })];
  const { hits } = analyzeRhythm([parts[0].map((v, i) => v + parts[1][i] + parts[2][i])], RATE);
  for (const [family, expected] of Object.entries(times)) {
    const found = hits[family].map((h) => h.time);
    assert.equal(found.length, expected.length, `${family} : ${found}`);
    expected.forEach((time, i) => assert.ok(Math.abs(found[i] - time) < 0.025, `${family} ${time} : ${found[i]}`));
  }
});

test("coups : un plateau ou un frémissement n'en est pas un, un passage calme garde les siens", () => {
  const options = { gap: 0.1, least: 0.3 };
  assert.deepEqual(findHits(new Float32Array(500).fill(0.5), 100, options), []);
  assert.deepEqual(findHits(new Float32Array(500), 100, options), []);
  const curve = new Float32Array(2000);
  curve[100] = 1;
  curve[110] = 0.1;
  curve[1500] = 0.2;
  assert.deepEqual(findHits(curve, 100, options).map((h) => h.time), [1, 15]);
});

test("niveau du grave : ramené à son maximum récent, 0 dans le silence", () => {
  const [silent, loud, half] = relativeLevels([0.001, 0.4, 0.2], 50, 0.005);
  assert.deepEqual([silent, loud], [0, 1]);
  assert.ok(half > 0.49 && half < 0.52);
});
