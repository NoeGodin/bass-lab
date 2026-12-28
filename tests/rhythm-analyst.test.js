import assert from "node:assert/strict";
import { test } from "node:test";
import { RhythmAnalyst } from "../web/rhythm-analyst.js";

class FakeWorker extends EventTarget {
  static all = [];
  constructor() { super(); this.stopped = false; FakeWorker.all.push(this); }
  postMessage() {}
  terminate() { this.stopped = true; }
  answer(data) { this.dispatchEvent(Object.assign(new Event("message"), { data })); }
}
globalThis.Worker = FakeWorker;
const buffer = { numberOfChannels: 1, sampleRate: 44100, getChannelData: () => new Float32Array(4) };

test("rythme : un nouveau morceau arrête l'analyse en cours, et sa réponse tardive est ignorée", () => {
  const heard = [];
  const analyst = new RhythmAnalyst({ onRhythm: (rhythm) => heard.push(rhythm), onError: assert.fail });
  analyst.analyze(buffer);
  analyst.analyze(buffer);
  const [old, current] = FakeWorker.all;
  assert.ok(old.stopped && !current.stopped);
  old.answer("ancien");
  current.answer("nouveau");
  assert.deepEqual(heard, ["nouveau"]);
  analyst.cancel();
  assert.equal(FakeWorker.all.length, 2, "rien à arrêter : le même worker resservira");
});
