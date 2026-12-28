const WORKER = "/rhythm-worker.js";

/** Cherche la pulsation et les coups d'un morceau en arrière-plan. Une seule analyse à la fois : `cancel` arrête celle qui ne sert plus. */
export class RhythmAnalyst {
  constructor({ onRhythm, onError }) {
    Object.assign(this, { onRhythm, onError });
    this.open();
  }

  open() {
    const worker = new Worker(WORKER, { type: "module" });
    worker.addEventListener("message", ({ data }) => {
      if (worker !== this.worker) return;
      this.isBusy = false;
      this.onRhythm(data);
    });
    worker.addEventListener("error", (e) => { if (worker === this.worker) this.onError(e); });
    Object.assign(this, { worker, isBusy: false });
  }

  analyze(buffer) {
    this.cancel();
    this.isBusy = true;
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice());
    this.worker.postMessage({ channels, sampleRate: buffer.sampleRate }, channels.map((c) => c.buffer));
  }

  cancel() {
    if (!this.isBusy) return;
    this.worker.terminate();
    this.open();
  }
}
