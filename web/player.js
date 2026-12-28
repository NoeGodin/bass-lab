/** Lecture d'un son décodé, avec position exacte même quand la vitesse change en cours de route. */
export class Player {
  constructor(ctx, output, { onEnded, onState }) {
    Object.assign(this, { ctx, output, onEnded, onState });
    Object.assign(this, { buffer: null, source: null, playing: false, offset: 0, anchor: 0, speed: 1 });
  }

  get duration() { return this.buffer?.duration ?? 0; }

  get position() {
    if (!this.playing) return this.offset;
    return Math.min(this.offset + (this.ctx.currentTime - this.anchor) * this.speed, this.duration);
  }

  /** Position entendue : le son met un moment à sortir, surtout avec un casque Bluetooth. */
  get heardPosition() {
    const latency = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    return this.playing ? Math.max(0, this.position - latency * this.speed) : this.position;
  }

  setSpeed(value) {
    this.offset = this.position;
    this.anchor = this.ctx.currentTime;
    this.speed = value;
    this.source?.playbackRate.setValueAtTime(value, this.ctx.currentTime);
  }

  start(at = this.offset) {
    this.release();
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.buffer, playbackRate: this.speed });
    src.connect(this.output);
    src.onended = () => { this.pause(0); this.onEnded(); };
    src.start(0, at);
    Object.assign(this, { source: src, offset: at, anchor: this.ctx.currentTime, playing: true });
    this.onState(true);
  }

  pause(at = this.position) {
    this.release();
    this.playing = false;
    this.offset = at;
    this.onState(false);
  }

  seek(at) {
    if (this.playing) this.start(at);
    else this.offset = at;
  }

  release() {
    if (!this.source) return;
    this.source.onended = null;
    this.source.stop();
    this.source.disconnect();
    this.source = null;
  }
}
