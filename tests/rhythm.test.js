import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeRhythm } from "../web/rhythm.js";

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
  assert.deepEqual(analyzeRhythm([new Float32Array(RATE * 5)], RATE), { bpm: 0, beats: [] });
  assert.deepEqual(analyzeRhythm([new Float32Array(10)], RATE), { bpm: 0, beats: [] });
});
