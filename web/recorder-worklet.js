"use strict";

const BLOCK_FRAMES = 16384;
const RENDER_QUANTUM = 128;
const CHANNELS = 2;

class Recorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.active = true;
    this.reset();
    this.port.onmessage = (e) => {
      if (e.data !== "stop") return;
      this.flush();
      this.active = false;
      this.port.postMessage("end");
    };
  }

  reset() {
    this.buffers = Array.from({ length: CHANNELS }, () => new Float32Array(BLOCK_FRAMES));
    this.frames = 0;
  }

  flush() {
    if (!this.frames) return;
    const out = this.buffers.map((b) => b.slice(0, this.frames));
    this.port.postMessage(out, out.map((b) => b.buffer));
    this.reset();
  }

  process(inputs) {
    if (!this.active) return false;
    const input = inputs[0];
    const length = input.length ? input[0].length : RENDER_QUANTUM;
    for (let c = 0; c < CHANNELS; c++) {
      const src = input[c] || input[0];
      if (src) this.buffers[c].set(src, this.frames);
    }
    this.frames += length;
    if (this.frames + RENDER_QUANTUM > BLOCK_FRAMES) this.flush();
    return true;
  }
}

registerProcessor("bass-lab-recorder", Recorder);
