import { $, api, fmt } from "./dom.js";
import { encodeWav } from "./wav.js";

const WORKLET = "/recorder-worklet.js";
const PROCESSOR = "bass-lab-recorder";
const MAX_S = 25 * 60;

/** Enregistre la sortie des effets (avant le volume d'écoute) puis l'exporte en MP3. */
export class Recorder {
  constructor(ctx, source, setStatus) {
    Object.assign(this, { ctx, source, setStatus });
    this.button = $("record");
    this.node = null;
    this.module = null;
    this.reset();
    this.button.addEventListener("click", () => this.toggle());
    this.button.disabled = false;
  }

  get active() { return this.node !== null; }

  reset() { Object.assign(this, { node: null, chunks: [], frames: 0, startedAt: 0, stopping: false, label: "" }); }

  async toggle() {
    if (this.node) { this.stop(); return; }
    try { await this.start(); } catch (e) { this.setStatus(`Enregistrement impossible : ${e.message}`, "err"); }
  }

  async start() {
    const { ctx } = this;
    await ctx.resume();
    this.module ??= ctx.audioWorklet.addModule(WORKLET);
    await this.module;
    this.reset();
    const node = new AudioWorkletNode(ctx, PROCESSOR, {
      numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: "explicit",
    });
    node.port.onmessage = (e) => {
      if (e.data === "end") { this.finish(); return; }
      this.chunks.push(e.data);
      this.frames += e.data[0].length;
      if (this.frames >= MAX_S * ctx.sampleRate) this.stop();
    };
    this.node = node;
    this.startedAt = ctx.currentTime;
    this.source.connect(node);
    this.button.setAttribute("aria-pressed", "true");
  }

  stop() {
    if (!this.node || this.stopping) return;
    this.stopping = true;
    this.source.disconnect(this.node);
    this.node.port.postMessage("stop");
  }

  async finish() {
    const { chunks, frames } = this;
    this.reset();
    this.button.setAttribute("aria-pressed", "false");
    if (!frames) { this.setStatus("Enregistrement vide", "err"); return; }
    this.button.disabled = true;
    this.button.setAttribute("aria-busy", "true");
    this.setStatus("Export du mix…");
    try {
      const data = await api("/api/record", {
        method: "POST", headers: { "Content-Type": "audio/wav" }, body: encodeWav(chunks, frames, this.ctx.sampleRate),
      });
      this.setStatus(`Mix exporté : ${data.file}`, "ok");
    } catch (e) { this.setStatus(`Export du mix échoué : ${e.message}`, "err"); }
    finally {
      this.button.disabled = false;
      this.button.removeAttribute("aria-busy");
    }
  }

  tick() {
    if (!this.node || this.stopping) return;
    const label = `● REC ${fmt(this.ctx.currentTime - this.startedAt)}`;
    if (label !== this.label) { this.label = label; this.setStatus(label, "rec"); }
  }
}
