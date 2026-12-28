import { analyzeRhythm } from "./rhythm.js";

/** Reçoit { channels, sampleRate }, renvoie le rythme. Hors du fil principal : l'interface ne gèle pas. */
self.addEventListener("message", ({ data: { channels, sampleRate } }) => {
  self.postMessage(analyzeRhythm(channels, sampleRate));
});
