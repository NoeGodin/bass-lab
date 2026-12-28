import assert from "node:assert/strict";
import { test } from "node:test";
import { BassLevel, pulseAt, ripplesAt } from "../web/beat.js";

const BEATS = [1, 1.5, 2, 2.5].map((time) => ({ time, strength: 1 }));

test("pulsation : âge et phase entre deux battements, rien en dehors", () => {
  assert.deepEqual(pulseAt(BEATS, 1.75), { index: 1, age: 0.25, phase: 0.5, strength: 1, nextStrength: 1 });
  assert.equal(pulseAt(BEATS, 2).age, 0);
  assert.equal(pulseAt(BEATS, 0.9), null);
  assert.equal(pulseAt(BEATS, 2.6), null);
  assert.equal(pulseAt([], 1), null);
});

test("ondes : une à chaque battement, blanche sans bass, rouge avec, même quand le grave se tait", () => {
  for (const { time } of BEATS) assert.equal(ripplesAt(BEATS, time, 0, 0).filter((r) => r.age === 0).length, 1);
  const [white] = ripplesAt(BEATS, 1, 0, 0);
  const [red] = ripplesAt(BEATS, 1, 1, 0);
  assert.deepEqual([white.heat, red.heat, red.strength], [0, 1, 1]);
  assert.ok(white.strength > 0.6 && white.strength < red.strength);
  const [quiet] = ripplesAt(BEATS.map((b) => ({ ...b, strength: 0 })), 1, 1, 0);
  assert.ok(quiet.heat === 0 && quiet.strength > 0.5);
  assert.deepEqual(ripplesAt(BEATS, 0.5, 1, 1), []);
});

test("ondes : la reverb les répète aux demi-temps, quel que soit le tempo", () => {
  for (const gap of [0.3, 1]) {
    const beats = [0, gap, 2 * gap].map((time) => ({ time, strength: 1 }));
    assert.equal(ripplesAt(beats, gap * 0.45, 1, 1).length, 1);
    const [first, echo, ...rest] = ripplesAt(beats, gap * 0.55, 1, 1);
    assert.equal(rest.length, 0);
    assert.ok(echo.strength < first.strength && Math.abs(echo.age - 0.025) < 1e-9);
  }
});

test("niveau du grave : ramené à son maximum récent, 0 dans le silence", () => {
  const level = new BassLevel();
  level.update(0.001, 0.02);
  assert.equal(level.value, 0);
  level.update(0.4, 0.02);
  assert.equal(level.value, 1);
  level.update(0.2, 0.02);
  assert.ok(level.value > 0.49 && level.value < 0.52);
});
