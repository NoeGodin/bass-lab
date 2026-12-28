import assert from "node:assert/strict";
import { test } from "node:test";
import { VuMeter, vuDeg } from "../web/vu.js";

const START_DEG = -50;
const END_DEG = 50;

/** Un VU sans SVG : seule la mesure est testée. */
function meterFor(...channels) {
  const analysers = channels.map((samples) => ({
    fftSize: samples.length, getFloatTimeDomainData: (out) => out.set(samples),
  }));
  const meter = Object.create(VuMeter.prototype);
  meter.listen(analysers);
  meter.needle = { setAttribute() {} };
  return meter;
}

function settle(meter, playing = true) {
  for (let i = 0; i < 200; i++) meter.update(playing, 1 / 60);
  return meter.deg;
}

test("l'échelle va de -30 dB à 0 dB pleine échelle, sans dépasser", () => {
  assert.equal(vuDeg(-60), START_DEG);
  assert.equal(vuDeg(-30), START_DEG);
  assert.equal(vuDeg(0), END_DEG);
  assert.equal(vuDeg(6), END_DEG);
});

test("les niveaux mesurés en bass 3 (-9 à -1 dB) balaient la moitié du cadran sans buter", () => {
  assert.ok(vuDeg(-1) < END_DEG - 5);
  assert.ok(vuDeg(-1) - vuDeg(-9) > 50);
});

test("les deux canaux sont additionnés en énergie, même en opposition de phase", () => {
  const both = settle(meterFor([0.5, 0.5], [-0.5, -0.5]));
  const oneSide = settle(meterFor([0.5, 0.5], [0, 0]));
  assert.ok(Math.abs(both - vuDeg(20 * Math.log10(0.5))) < 0.1);
  assert.ok(Math.abs(oneSide - vuDeg(20 * Math.log10(0.5 / Math.SQRT2))) < 0.1);
});

test("l'aiguille a la même vitesse à 60 et 120 images par seconde", () => {
  const slow = meterFor([1, 1]);
  const fast = meterFor([1, 1]);
  for (let i = 0; i < 6; i++) slow.update(true, 1 / 60);
  for (let i = 0; i < 12; i++) fast.update(true, 1 / 120);
  assert.ok(Math.abs(slow.deg - fast.deg) < 1e-6);
});

test("le voyant ne s'allume que dans la zone rouge, et l'aiguille retombe en pause", () => {
  const loud = meterFor([1, 1]);
  settle(loud);
  assert.equal(loud.isHot, true);
  assert.ok(Math.abs(settle(loud, false) - START_DEG) < 0.1);
  assert.equal(loud.isHot, false);
  const bass3 = meterFor([0.75, 0.75]);
  settle(bass3);
  assert.equal(bass3.isHot, false);
});
