import { analyzeRhythm } from "./rhythm.js";

/** Reçoit { load, channels, sampleRate }, renvoie { load, beats }. Hors du fil principal : l'interface ne gèle pas. */
self.addEventListener("message", ({ data: { load, channels, sampleRate } }) => {
  self.postMessage({ load, beats: analyzeRhythm(channels, sampleRate).beats });
});
