import assert from "node:assert/strict";
import { test } from "node:test";
import { maxFrames } from "../web/recorder.js";
import { WAV_FRAME, WAV_HEADER } from "../web/wav.js";

test("enregistrement : 25 min au plus, et jamais plus gros que ce que le serveur accepte", () => {
  assert.equal(maxFrames(48000), 25 * 60 * 48000);
  for (const rate of [44100, 48000, 96000, 192000]) {
    assert.ok(WAV_HEADER + maxFrames(rate) * WAV_FRAME <= 300 * 1024 * 1024, String(rate));
  }
});
