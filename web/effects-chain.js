import { Reverb } from "./reverb.js";

const BUTTERWORTH_Q_DB = -3.0103;
const RAMP_S = 0.02;

const dbToGain = (db) => (db === null ? 0 : 10 ** (db / 20));

/** Chaîne d'effets temps réel, jumelle du graphe ffmpeg de effects.py. */
export class EffectsChain {
  constructor(ctx, levels) {
    this.ctx = ctx;
    this.levels = levels;
    this.irCache = new Map();
    this.build(levels.constants);
  }

  build(c) {
    const { ctx } = this;
    const lp = (f) => new BiquadFilterNode(ctx, { type: "lowpass", frequency: f, Q: BUTTERWORTH_Q_DB });
    const hp = (f) => new BiquadFilterNode(ctx, { type: "highpass", frequency: f, Q: BUTTERWORTH_Q_DB });
    const analyser = () => new AnalyserNode(ctx, { fftSize: 2048 });
    const n = {
      input: hp(c.sub_cut_hz),
      peak: new BiquadFilterNode(ctx, { type: "peaking", frequency: c.bass_hz, Q: c.bass_q, gain: 0 }),
      drive: new GainNode(ctx, { gain: 1 }),
      clip: new WaveShaperNode(ctx, { curve: new Float32Array([-1, 1]), oversample: "4x" }),
      top: lp(c.top_lp_hz),
      shelf: new BiquadFilterNode(ctx, { type: "lowshelf", frequency: c.muffle_shelf_hz, gain: 0 }),
      muffle1: lp(20000), muffle2: lp(20000),
      dry: new GainNode(ctx, { gain: 1 }),
      send: hp(c.reverb_send_low_cut_hz),
      wet: new GainNode(ctx, { gain: 1 }),
      trim: new GainNode(ctx, { gain: dbToGain(c.output_trim_db), channelCount: 2, channelCountMode: "explicit" }),
      safety: new WaveShaperNode(ctx, { curve: new Float32Array([-1, 1]) }),
      split: new ChannelSplitterNode(ctx, { numberOfOutputs: 2 }),
      left: analyser(), right: analyser(),
      monitor: new GainNode(ctx, { gain: 1 }),
    };
    n.input.connect(n.peak).connect(n.drive).connect(n.clip).connect(n.top)
      .connect(n.shelf).connect(n.muffle1).connect(n.muffle2);
    n.muffle2.connect(n.dry).connect(n.trim);
    n.muffle2.connect(n.send);
    n.wet.connect(n.trim);
    n.trim.connect(n.safety).connect(n.monitor).connect(ctx.destination);
    n.safety.connect(n.split);
    n.split.connect(n.left, 0);
    n.split.connect(n.right, 1);
    this.nodes = n;
    this.reverb = new Reverb(ctx, { input: n.send, output: n.wet, loadIr: (level) => this.loadIr(level) });
    this.input = n.input;
    this.output = n.safety;
  }

  ramp(param, value) { param.setTargetAtTime(value, this.ctx.currentTime, RAMP_S); }

  setBass(level) {
    const p = this.levels.bass[level];
    this.ramp(this.nodes.peak.gain, p.boost_db);
    this.ramp(this.nodes.drive.gain, dbToGain(p.drive_db));
  }

  setMuffle(level) {
    const p = this.levels.muffle[level];
    this.ramp(this.nodes.shelf.gain, p.shelf_db);
    this.ramp(this.nodes.muffle1.frequency, p.cutoff_hz);
    this.ramp(this.nodes.muffle2.frequency, p.cutoff_hz);
  }

  setVolume(fraction) { this.ramp(this.nodes.monitor.gain, fraction ** 2); }

  setReverb(level) {
    const p = this.levels.reverb[level];
    return this.reverb.set(level, dbToGain(p.wet_db), () => this.ramp(this.nodes.dry.gain, dbToGain(p.dry_db)));
  }

  async loadIr(level) {
    if (!this.irCache.has(level)) {
      const res = await fetch(`/api/ir?level=${level}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.irCache.set(level, await this.ctx.decodeAudioData(await res.arrayBuffer()));
    }
    return this.irCache.get(level);
  }
}
