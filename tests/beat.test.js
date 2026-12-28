import assert from "node:assert/strict";
import { test } from "node:test";
import { hitAt, levelAt, pulseAt, ripplesAt } from "../web/beat.js";

const BEATS = [1, 1.5, 2, 2.5].map((time) => ({ time, strength: 1 }));

test("pulsation : rang et âge du dernier battement, rien en dehors", () => {
  assert.deepEqual(pulseAt(BEATS, 1.75), { index: 1, age: 0.25, phase: 0.5, strength: 1 });
  assert.equal(pulseAt(BEATS, 2).age, 0);
  assert.equal(pulseAt(BEATS, 0.9), null);
  assert.equal(pulseAt(BEATS, 2.6), null);
  assert.equal(pulseAt([], 1), null);
});

test("coup : âge du dernier et attente du suivant, infinis quand il n'y en a pas", () => {
  assert.deepEqual(hitAt(BEATS, 1.75), { age: 0.25, strength: 1, wait: 0.25, nextStrength: 1 });
  assert.deepEqual(hitAt(BEATS, 0.5), { age: Infinity, strength: 0, wait: 0.5, nextStrength: 1 });
  assert.deepEqual(hitAt(BEATS, 3), { age: 0.5, strength: 1, wait: Infinity, nextStrength: 0 });
});

const WAVES = { low: [{ time: 1, strength: 1 }, { time: 1.13, strength: 0.4 }], mid: [{ time: 1, strength: 0.8 }], high: [] };

test("ondes : une par coup, même hors du temps ou frappés ensemble, aucune sans coup", () => {
  assert.deepEqual(ripplesAt(WAVES, 0.99, 1, 1), []);
  assert.deepEqual(ripplesAt(WAVES, 1, 1, 1).map((r) => r.kind), ["low", "mid"]);
  assert.deepEqual(ripplesAt(WAVES, 1.2, 1, 1).map((r) => r.kind), ["low", "low", "mid"]);
  assert.deepEqual(ripplesAt(WAVES, 5, 1, 1), []);
});

test("ondes : la force du coup se voit, la bass rougit les graves seuls, la reverb fait durer", () => {
  const [strong, weak, mid] = ripplesAt(WAVES, 1.2, 1, 0);
  assert.ok(strong.strength > weak.strength && weak.strength > 0.3);
  assert.deepEqual([strong.heat, mid.heat], [1, 0]);
  assert.equal(ripplesAt(WAVES, 1.2, 0, 0)[0].heat, 0);
  assert.equal(ripplesAt(WAVES, 2.2, 0, 0).length, 0);
  assert.equal(ripplesAt(WAVES, 2.2, 0, 1).length, 3);
});

test("niveau : lu à l'instant entendu, 0 hors du morceau", () => {
  assert.equal(levelAt([0.1, 0.5, 0.9], 10, 0.1), 0.5);
  assert.equal(levelAt([0.1, 0.5, 0.9], 10, 4), 0);
});
