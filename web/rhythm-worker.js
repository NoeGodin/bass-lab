import { analyzeRhythm } from "./rhythm.js";

/** Reçoit { load, channels, sampleRate }, renvoie { load, rhythm }. Hors du fil principal : l'interface ne gèle pas. */
self.addEventListener("message", ({ data: { load, channels, sampleRate } }) => {
  self.postMessage({ load, rhythm: analyzeRhythm(channels, sampleRate) });
});
