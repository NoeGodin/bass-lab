import assert from "node:assert/strict";
import { test } from "node:test";
import { AsciiSpeaker, amountOf, danceSize, danceStep } from "../web/ascii-speaker.js";
import { addAura, addRipples, addWater, blankAura, stepAura, waterSurface } from "../web/speaker-effects.js";
import { COLS, ROWS, drawSpeaker, lightAt, toLines } from "../web/speaker-render.js";

const REST = { angle: 0.6, push: 0, roll: 0, hop: 0, squash: 0, level: 0, heat: 0 };
const SIZE = danceSize(1, 0);
const HEAVY = danceSize(1, 1);
const POSES = [-1, 0, 1].flatMap((side) => [
  { roll: side * SIZE.roll },
  { roll: side * SIZE.roll, hop: SIZE.hop, squash: -SIZE.squash, push: 1 },
  { roll: side * SIZE.roll, squash: HEAVY.squash, push: -1 },
]);
const CELLS = [...Array(COLS * ROWS).keys()];
const litCells = (image) => CELLS.filter((at) => lightAt(image, at) > 0).length;
const total = (image, channel) => CELLS.reduce((sum, at) => sum + image[at * 3 + channel], 0);
const isUntouched = (body, out) => CELLS.every((at) => lightAt(body, at) === 0 || lightAt(out, at) === lightAt(body, at));

/** Une case vide avec de la matière des quatre côtés ; une simple encoche du contour n'en est pas une. */
function hasHole(lines) {
  return lines.some((line, r) => [...line].some((char, c) => char === " "
    && line.slice(0, c).trim() !== "" && line.slice(c).trim() !== ""
    && lines.slice(0, r).some((l) => l[c] !== " ") && lines.slice(r + 1).some((l) => l[c] !== " ")));
}

test("à tous les angles et dans toutes les poses : grille pleine, bords libres, pas de trou", () => {
  for (let angle = 0; angle < Math.PI * 2; angle += 0.13) {
    for (const pose of POSES) {
      const lines = toLines(drawSpeaker({ ...REST, angle, ...pose }));
      const where = `angle ${angle.toFixed(1)}, ${JSON.stringify(pose)}`;
      assert.equal(lines.length, ROWS);
      assert.ok(lines.every((line) => line.length === COLS));
      assert.equal(lines[0].trim(), "", `haut : ${where}`);
      assert.equal(lines.at(-1).trim(), "", `bas : ${where}`);
      assert.ok(lines.every((line) => line.startsWith(" ") && line.endsWith(" ")), `côté : ${where}`);
      assert.ok(!hasHole(lines), `trou : ${where}\n${lines.join("\n")}`);
    }
  }
});

test("rotation, membrane, déhanché, saut, tassement et voyants et lueur changent l'image", () => {
  const rest = drawSpeaker(REST);
  for (const move of [{ angle: 1 }, { push: 1 }, { roll: 0.2 }, { hop: 0.2 }, { squash: 0.1 }, { level: 1 }, { heat: 1 }]) {
    assert.notDeepEqual(drawSpeaker({ ...REST, ...move }), rest);
  }
});

test("un pas de danse : tassée sur le battement, en l'air ensuite, au sol pile sur le suivant", () => {
  const at = (phase) => danceStep({ age: phase * 0.5, phase, strength: 1, nextStrength: 1 }, SIZE);
  assert.deepEqual(at(0), { hop: 0, squash: SIZE.squash });
  assert.ok(at(0.725).hop > SIZE.hop * 0.99);
  assert.ok(at(0.999).hop < SIZE.hop * 0.01);
  assert.deepEqual(danceStep(null, SIZE), { hop: 0, squash: 0 });
});

test("le dosage part de 0, monte toujours et atteint 1 au niveau 20", () => {
  assert.equal(amountOf(0), 0);
  assert.equal(amountOf(20), 1);
  for (let level = 1; level <= 20; level++) assert.ok(amountOf(level) > amountOf(level - 1));
});

test("bass : saute plus haut et lance des ondes au sol, sans recouvrir l'enceinte", () => {
  assert.ok(danceSize(1, 0).hop > danceSize(0, 0).hop);
  const body = drawSpeaker(REST);
  const out = addRipples(body, [{ age: 0.2, strength: 1, heat: 1 }]);
  assert.ok(litCells(out) > litCells(body));
  assert.ok(isUntouched(body, out));
  assert.ok(total(out, 0) - total(body, 0) > 3 * (total(out, 2) - total(body, 2)), "rouge dominant");
  const white = addRipples(body, [{ age: 0.2, strength: 1, heat: 0 }]);
  assert.ok(total(white, 2) - total(body, 2) > 0.7 * (total(white, 0) - total(body, 0)), "blanche sans bass");
  assert.equal(addRipples(body, [{ age: 5, strength: 1, heat: 1 }]), body);
});

test("reverb : le halo part de la silhouette, s'étend avec le niveau et s'éteint quand on la coupe", () => {
  const body = drawSpeaker(REST);
  const auraAfter = (amount) => {
    let aura = blankAura();
    for (let i = 0; i < 60; i++) aura = stepAura(aura, body, amount, 1, 1 / 30);
    return aura;
  };
  const glow = (amount) => addAura(body, auraAfter(amount), amount);
  assert.equal(litCells(glow(0)), litCells(body));
  assert.ok(litCells(glow(0.3)) > litCells(body));
  assert.ok(litCells(glow(1)) > litCells(glow(0.3)));
  assert.ok(isUntouched(body, glow(1)));
  assert.ok(stepAura(auraAfter(1), body, 0, 1, 1 / 30).every((v) => v === 0));
});

test("muffle : l'eau monte avec le niveau, bleuit et assombrit ce qu'elle couvre, rien à 0", () => {
  const body = drawSpeaker(REST);
  assert.equal(addWater(body, 0, 0, 0), body);
  const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
  assert.ok(mean(waterSurface(0.8, 1, 0)) < mean(waterSurface(0.3, 1, 0)));
  assert.ok(Math.max(...waterSurface(1, 1, 1)) < 3, "niveau maximal : tout est sous l'eau");
  const sunk = addWater(body, 1, 1, 0);
  assert.ok(total(sunk, 2) > total(sunk, 0) && total(body, 0) > total(body, 2));
  const above = CELLS.filter((at) => Math.floor(at / COLS) < Math.min(...waterSurface(0.4, 1, 0)));
  const half = addWater(body, 0.4, 1, 0);
  assert.ok(above.length > 0 && above.every((at) => half[at * 3] === body[at * 3]));
});

test("muffle : alourdit la danse de la bass", () => {
  assert.ok(danceSize(1, 1).hop < danceSize(1, 0).hop);
});

test("l'enceinte change de côté à chaque battement et reste calme en pause ou sans battements", (t) => {
  globalThis.matchMedia = () => ({ matches: false });
  t.after(() => { delete globalThis.matchMedia; });
  const analyser = { fftSize: 4, getFloatTimeDomainData: (out) => out.fill(0.3) };
  const settings = { speed: 1, bass: 5, reverb: 0, muffle: 0 };
  const sidesAt = (beats, playing) => {
    const speaker = new AsciiSpeaker(null, analyser, { show() {} });
    speaker.beats = beats;
    return [1.1, 1.6, 2.1].map((position) => {
      for (let i = 0; i < 30; i++) speaker.update(playing, 1 / 60, position, settings);
      return Math.sign(Math.round(speaker.roll * 1000));
    });
  };
  const beats = [1, 1.5, 2, 2.5].map((time) => ({ time, strength: 1 }));
  assert.deepEqual(sidesAt(beats, true), [-1, 1, -1]);
  assert.ok(sidesAt(beats, false).every((side) => side === 0));
  assert.ok(sidesAt([], true).every((side) => side === 0));
});
