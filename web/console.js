"use strict";

const $ = (id) => document.getElementById(id);
const SVG_NS = "http://www.w3.org/2000/svg";
const VOLUME_KEY = "bass-lab.volume";
const MAX_KEY = "bass-lab.max";

const BUTTERWORTH_Q_DB = -3.0103;
const RAMP_S = 0.02;
const KNOB_START_DEG = -135;
const KNOB_SWEEP_DEG = 270;
const DRAG_PX_FULL_RANGE = 240;
const FINE_DRAG_FACTOR = 0.2;
const VU = { zeroDbfs: -14, minDb: -20, maxDb: 3, startDeg: -50, sweepDeg: 100, smoothing: 0.16,
  peakLevel: 0.95, peakHoldMs: 160, pivotX: 100, pivotY: 140, radius: 100 };

const ui = {
  power: $("power"), guard: $("guard"), maxCover: $("maxCover"), maxSwitch: $("maxSwitch"), maxLamp: $("maxLamp"),
  lcdTitle: $("lcdTitle"), time: $("time"), lcdSpeed: $("lcdSpeed"), pitch: $("pitch"), status: $("status"),
  vuSvg: $("vuSvg"), peakLed: $("peakLed"), volume: $("volume"), volumeVal: $("volumeVal"),
  song: $("song"), addBtn: $("addBtn"), file: $("file"), play: $("play"), playIcon: $("playIcon"),
  stop: $("stop"), seek: $("seek"), resetSpeed: $("resetSpeed"), exportBtn: $("export"),
};

const dbToGain = (db) => (db === null ? 0 : 10 ** (db / 20));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const polar = (cx, cy, r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
};
function svgEl(tag, attrs, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

class Knob {
  constructor(el, { min, max, step, bigStep, value, log = false, ticks, format, isHot, onChange }) {
    Object.assign(this, { el, min, max, step, bigStep, log, ticks, format, isHot, onChange });
    this.value = value;
    this.defaultValue = value;
    this.cap = el.querySelector(".cap");
    this.scale = el.querySelector(".scale");
    this.readout = $(`${el.id}Val`);
    this.bind();
    this.drawScale();
    this.render();
  }

  fraction(v = this.value) {
    return this.log ? Math.log(v / this.min) / Math.log(this.max / this.min) : (v - this.min) / (this.max - this.min);
  }

  fromFraction(f) {
    const t = clamp(f, 0, 1);
    return this.log ? this.min * (this.max / this.min) ** t : this.min + t * (this.max - this.min);
  }

  set(v, notify = true) {
    const q = +clamp(Math.round(v / this.step) * this.step, this.min, this.max).toFixed(4);
    if (q === this.value) return;
    this.value = q;
    this.render();
    if (notify) this.onChange(q);
  }

  setRange(min, max, ticks) {
    Object.assign(this, { min, max, ticks });
    this.value = clamp(this.value, min, max);
    this.drawScale();
    this.render();
  }

  bind() {
    let dragFraction = 0;
    let lastY = 0;
    this.el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.el.focus();
      this.el.setPointerCapture(e.pointerId);
      dragFraction = this.fraction();
      lastY = e.clientY;
      this.el.classList.add("is-turning");
    });
    this.el.addEventListener("pointermove", (e) => {
      if (!this.el.hasPointerCapture(e.pointerId)) return;
      dragFraction = clamp(dragFraction + ((lastY - e.clientY) / DRAG_PX_FULL_RANGE) * (e.shiftKey ? FINE_DRAG_FACTOR : 1), 0, 1);
      lastY = e.clientY;
      this.set(this.fromFraction(dragFraction));
    });
    const release = (e) => {
      if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
      this.el.classList.remove("is-turning");
    };
    this.el.addEventListener("pointerup", release);
    this.el.addEventListener("pointercancel", release);
    this.el.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.set(this.value + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? this.bigStep : this.step));
    }, { passive: false });
    this.el.addEventListener("dblclick", () => this.set(this.defaultValue));
    this.el.addEventListener("keydown", (e) => {
      const moves = {
        ArrowUp: this.step, ArrowRight: this.step, ArrowDown: -this.step, ArrowLeft: -this.step,
        PageUp: this.bigStep, PageDown: -this.bigStep,
      };
      if (e.key in moves) this.set(this.value + moves[e.key]);
      else if (e.key === "Home") this.set(this.min);
      else if (e.key === "End") this.set(this.max);
      else return;
      e.preventDefault();
    });
  }

  drawScale() {
    const c = 75;
    this.scale.replaceChildren();
    for (const t of this.ticks) {
      const deg = KNOB_START_DEG + this.fraction(t.value) * KNOB_SWEEP_DEG;
      const [x1, y1] = polar(c, c, 47, deg);
      const [x2, y2] = polar(c, c, t.label ? 55 : 52, deg);
      const cls = `${t.label ? "major" : ""} ${t.hot ? "hot" : ""}`;
      this.scale.append(svgEl("line", { x1, y1, x2, y2, class: `knob-tick ${cls}` }));
      if (t.label) {
        const [lx, ly] = polar(c, c, 66, deg);
        this.scale.append(svgEl("text", { x: lx, y: ly, class: `knob-label ${t.hot ? "hot" : ""}` }, t.label));
      }
    }
  }

  render() {
    this.cap.style.setProperty("--angle", `${KNOB_START_DEG + this.fraction() * KNOB_SWEEP_DEG}deg`);
    const text = this.format(this.value);
    this.el.setAttribute("aria-valuemin", String(this.min));
    this.el.setAttribute("aria-valuemax", String(this.max));
    this.el.setAttribute("aria-valuenow", String(this.value));
    this.el.setAttribute("aria-valuetext", text);
    this.readout.textContent = text;
    this.readout.classList.toggle("is-hot", this.isHot(this.value));
  }
}

const SPEED_TICKS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
const SPEED_LABELS = new Set([0.25, 0.5, 1, 2, 3]);
const speedLabel = (v) => (v < 1 ? String(v).replace(/^0/, "") : String(v));

function levelTicks(max, standardMax) {
  const labelEvery = max > standardMax ? 10 : 5;
  return Array.from({ length: max + 1 }, (_, i) => ({
    value: i, hot: i > standardMax, label: i % labelEvery === 0 ? String(i) : "",
  }));
}

function speedTicks(min, max, c) {
  return SPEED_TICKS.filter((v) => v >= min && v <= max).map((v) => ({
    value: v, hot: v < c.speed_standard_min || v > c.speed_standard_max, label: SPEED_LABELS.has(v) ? speedLabel(v) : "",
  }));
}

const state = { songs: [], current: null, buffer: null, source: null, playing: false, offset: 0, anchorCtx: 0,
  seeking: false, lastSpeed: 1, levels: null, irCache: new Map(), maxMode: false,
  needleDeg: VU.startDeg, peakUntil: 0, vuData: null };

const ctx = new AudioContext();
let chain = null;
const knobs = {};

function buildChain(c) {
  const lp = (f) => new BiquadFilterNode(ctx, { type: "lowpass", frequency: f, Q: BUTTERWORTH_Q_DB });
  const hp = (f) => new BiquadFilterNode(ctx, { type: "highpass", frequency: f, Q: BUTTERWORTH_Q_DB });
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
    convolver: new ConvolverNode(ctx, { disableNormalization: true }),
    wet: new GainNode(ctx, { gain: 0 }),
    trim: new GainNode(ctx, { gain: dbToGain(c.output_trim_db) }),
    safety: new WaveShaperNode(ctx, { curve: new Float32Array([-1, 1]) }),
    analyser: new AnalyserNode(ctx, { fftSize: 2048 }),
    monitor: new GainNode(ctx, { gain: 1 }),
  };
  n.input.connect(n.peak).connect(n.drive).connect(n.clip).connect(n.top)
    .connect(n.shelf).connect(n.muffle1).connect(n.muffle2);
  n.muffle2.connect(n.dry).connect(n.trim);
  n.muffle2.connect(n.send).connect(n.convolver).connect(n.wet).connect(n.trim);
  n.trim.connect(n.safety).connect(n.monitor).connect(ctx.destination);
  n.safety.connect(n.analyser);
  return n;
}

const ramp = (param, value) => param.setTargetAtTime(value, ctx.currentTime, RAMP_S);
const speed = () => knobs.speed.value;

function applyBass(level) {
  const p = state.levels.bass[level];
  ramp(chain.peak.gain, p.boost_db);
  ramp(chain.drive.gain, dbToGain(p.drive_db));
}

function applyMuffle(level) {
  const p = state.levels.muffle[level];
  ramp(chain.shelf.gain, p.shelf_db);
  ramp(chain.muffle1.frequency, p.cutoff_hz);
  ramp(chain.muffle2.frequency, p.cutoff_hz);
}

async function loadIr(level) {
  if (!state.irCache.has(level)) {
    const res = await fetch(`/api/ir?level=${level}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.irCache.set(level, await ctx.decodeAudioData(await res.arrayBuffer()));
  }
  return state.irCache.get(level);
}

async function applyReverb(level) {
  if (level === 0) { ramp(chain.wet.gain, 0); ramp(chain.dry.gain, 1); return; }
  const p = state.levels.reverb[level];
  try {
    const ir = await loadIr(level);
    if (knobs.reverb.value !== level) return;
    chain.convolver.buffer = ir;
    ramp(chain.wet.gain, dbToGain(p.wet_db));
    ramp(chain.dry.gain, dbToGain(p.dry_db));
  } catch (e) { setStatus(`Reverb indisponible : ${e.message}`, "err"); }
}

function applySpeed(value) {
  if (state.playing) {
    state.offset = Math.min(state.offset + (ctx.currentTime - state.anchorCtx) * state.lastSpeed, state.buffer.duration);
    state.anchorCtx = ctx.currentTime;
  }
  state.lastSpeed = value;
  if (state.source) state.source.playbackRate.setValueAtTime(value, ctx.currentTime);
  ui.lcdSpeed.textContent = `×${value}`;
  const semis = 12 * Math.log2(value);
  ui.pitch.textContent = `${semis >= 0 ? "+" : ""}${semis.toFixed(1)} ST`;
}

function applyVolume() {
  const pct = parseInt(ui.volume.value, 10);
  ramp(chain.monitor.gain, (pct / 100) ** 2);
  ui.volumeVal.textContent = String(pct);
  localStorage.setItem(VOLUME_KEY, String(pct));
}

function setStatus(msg, kind = "") { ui.status.textContent = msg; ui.status.className = `lcd-status ${kind}`; }

function setMaxMode(on) {
  const c = state.levels.constants;
  const levelMax = on ? c.level_max : c.level_standard_max;
  state.maxMode = on;
  for (const name of ["bass", "reverb", "muffle"]) knobs[name].setRange(0, levelMax, levelTicks(levelMax, c.level_standard_max));
  const [sMin, sMax] = on ? [c.speed_min, c.speed_max] : [c.speed_standard_min, c.speed_standard_max];
  knobs.speed.setRange(sMin, sMax, speedTicks(sMin, sMax, c));
  ui.maxSwitch.setAttribute("aria-checked", String(on));
  ui.maxLamp.classList.toggle("is-on", on);
  document.body.classList.toggle("is-max", on);
  localStorage.setItem(MAX_KEY, on ? "1" : "0");
  applyBass(knobs.bass.value); applyMuffle(knobs.muffle.value); applyReverb(knobs.reverb.value); applySpeed(speed());
}

function setCover(open) {
  ui.guard.dataset.open = String(open);
  ui.maxCover.setAttribute("aria-expanded", String(open));
  ui.maxSwitch.disabled = !open;
  if (!open && state.maxMode) setMaxMode(false);
}

function vuDeg(db) {
  const a = (d) => 10 ** (d / 20);
  const f = (a(clamp(db, VU.minDb, VU.maxDb)) - a(VU.minDb)) / (a(VU.maxDb) - a(VU.minDb));
  return VU.startDeg + f * VU.sweepDeg;
}

function drawVuFace() {
  const { pivotX: x, pivotY: y, radius: r } = VU;
  const arc = (from, to, cls) => {
    const [x1, y1] = polar(x, y, r, vuDeg(from));
    const [x2, y2] = polar(x, y, r, vuDeg(to));
    ui.vuSvg.append(svgEl("path", { d: `M${x1} ${y1} A${r} ${r} 0 0 1 ${x2} ${y2}`, class: `vu-arc ${cls}` }));
  };
  arc(VU.minDb, 0, "");
  arc(0, VU.maxDb, "hot");
  for (const db of [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3]) {
    const deg = vuDeg(db);
    const hot = db > 0 ? "hot" : "";
    const major = [-20, -10, -5, 0, 3].includes(db) ? "major" : "";
    const [x1, y1] = polar(x, y, r, deg);
    const [x2, y2] = polar(x, y, r + (major ? 10 : 6), deg);
    ui.vuSvg.append(svgEl("line", { x1, y1, x2, y2, class: `vu-tick ${major} ${hot}` }));
    if (db !== -2) {
      const [lx, ly] = polar(x, y, r + 19, deg);
      ui.vuSvg.append(svgEl("text", { x: lx, y: ly + 4, class: `vu-label ${hot}` }, db > 0 ? `+${db}` : String(Math.abs(db))));
    }
  }
  ui.vuNeedle = svgEl("line", { x1: x, y1: y, x2: x, y2: y - r - 4, class: "vu-needle" });
  ui.vuSvg.append(ui.vuNeedle);
}

function updateVu(now) {
  let target = VU.startDeg;
  let peak = 0;
  if (state.playing) {
    state.vuData ??= new Float32Array(chain.analyser.fftSize);
    chain.analyser.getFloatTimeDomainData(state.vuData);
    let sum = 0;
    for (const s of state.vuData) { sum += s * s; peak = Math.max(peak, Math.abs(s)); }
    const rms = Math.sqrt(sum / state.vuData.length);
    target = vuDeg(20 * Math.log10(rms || 1e-9) - VU.zeroDbfs);
  }
  state.needleDeg += (target - state.needleDeg) * VU.smoothing;
  ui.vuNeedle.setAttribute("transform", `rotate(${state.needleDeg.toFixed(2)} ${VU.pivotX} ${VU.pivotY})`);
  if (peak >= VU.peakLevel) state.peakUntil = now + VU.peakHoldMs;
  ui.peakLed.classList.toggle("is-on", now < state.peakUntil);
}

function position() {
  if (!state.buffer) return 0;
  const p = state.playing ? state.offset + (ctx.currentTime - state.anchorCtx) * speed() : state.offset;
  return Math.min(p, state.buffer.duration);
}

function setPlayingUi(playing) {
  document.body.classList.toggle("is-playing", playing);
  ui.playIcon.setAttribute("href", playing ? "#i-pause" : "#i-play");
  ui.play.setAttribute("aria-label", playing ? "Pause" : "Lecture");
}

function stopSource() {
  if (!state.source) return;
  state.source.onended = null; state.source.stop(); state.source.disconnect(); state.source = null;
}

function start(at) {
  stopSource();
  const src = new AudioBufferSourceNode(ctx, { buffer: state.buffer, playbackRate: speed() });
  src.connect(chain.input);
  src.onended = () => pause(0);
  src.start(0, at);
  Object.assign(state, { source: src, offset: at, anchorCtx: ctx.currentTime, playing: true, lastSpeed: speed() });
  setPlayingUi(true);
}

function pause(at = position()) {
  stopSource(); state.playing = false; state.offset = at;
  setPlayingUi(false);
}

function tick(now) {
  if (state.buffer) {
    const p = position();
    if (!state.seeking) ui.seek.value = String(Math.round((p / state.buffer.duration) * 1000));
    ui.time.textContent = `${fmt(p / speed())} / ${fmt(state.buffer.duration / speed())}`;
  }
  updateVu(now);
  requestAnimationFrame(tick);
}

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { ...(opts.headers || {}), "X-Bass-Lab": "1" } });
  const body = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!body.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body.data;
}

function setTransportEnabled(on) {
  ui.play.disabled = ui.stop.disabled = ui.seek.disabled = ui.exportBtn.disabled = !on;
}

async function loadSongs(selectId) {
  state.songs = await api("/api/songs");
  ui.song.replaceChildren();
  if (!state.songs.length) {
    ui.song.append(new Option("Aucun son", ""));
    ui.lcdTitle.textContent = "Aucun son";
    return;
  }
  for (const s of state.songs) ui.song.append(new Option(s.title, s.id));
  ui.song.value = selectId && state.songs.some((s) => s.id === selectId) ? selectId : state.songs[0].id;
  await selectSong(ui.song.value);
}

async function selectSong(id) {
  pause(0);
  state.buffer = null;
  state.current = state.songs.find((s) => s.id === id) || null;
  setTransportEnabled(false);
  if (!state.current) return;
  ui.lcdTitle.textContent = state.current.title;
  setStatus("Chargement…");
  try {
    const res = await fetch(`/api/audio?id=${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.buffer = await ctx.decodeAudioData(await res.arrayBuffer());
    knobs.speed.defaultValue = state.current.speed;
    knobs.speed.set(state.current.speed, false);
    applySpeed(speed());
    setTransportEnabled(true);
    setStatus("");
  } catch (e) { setStatus(`Lecture impossible : ${e.message}`, "err"); }
}

async function upload(file) {
  setStatus(`Envoi de ${file.name}…`);
  try {
    const data = await api(`/api/upload?filename=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
    await loadSongs(data.id);
    setStatus(`${file.name} ajouté`, "ok");
  } catch (e) { setStatus(`Ajout impossible : ${e.message}`, "err"); }
}

async function exportMp3() {
  ui.exportBtn.disabled = true;
  ui.exportBtn.setAttribute("aria-busy", "true");
  setStatus("Export en cours…");
  try {
    const data = await api("/api/export", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: state.current.id, speed: speed(), bass: knobs.bass.value,
        reverb: knobs.reverb.value, muffle: knobs.muffle.value }),
    });
    setStatus(`Exporté : ${data.file}`, "ok");
  } catch (e) { setStatus(`Export échoué : ${e.message}`, "err"); }
  finally {
    ui.exportBtn.disabled = false;
    ui.exportBtn.removeAttribute("aria-busy");
  }
}

function createKnobs(c) {
  const level = (name, apply) => new Knob($(name), {
    min: 0, max: c.level_standard_max, step: 1, bigStep: 5, value: 0,
    ticks: levelTicks(c.level_standard_max, c.level_standard_max),
    format: String, isHot: (v) => v > c.level_standard_max, onChange: apply,
  });
  knobs.bass = level("bass", applyBass);
  knobs.reverb = level("reverb", applyReverb);
  knobs.muffle = level("muffle", applyMuffle);
  knobs.speed = new Knob($("speed"), {
    min: c.speed_standard_min, max: c.speed_standard_max, step: 0.005, bigStep: 0.05, value: 1, log: true,
    ticks: speedTicks(c.speed_standard_min, c.speed_standard_max, c),
    format: (v) => `×${v}`, isHot: (v) => v < c.speed_standard_min || v > c.speed_standard_max, onChange: applySpeed,
  });
}

function bindEvents() {
  ui.song.addEventListener("change", () => selectSong(ui.song.value));
  ui.addBtn.addEventListener("click", () => ui.file.click());
  ui.file.addEventListener("change", () => { if (ui.file.files[0]) upload(ui.file.files[0]); ui.file.value = ""; });
  ui.play.addEventListener("click", async () => {
    await ctx.resume();
    if (state.playing) pause();
    else start(state.offset >= state.buffer.duration - 0.05 ? 0 : state.offset);
  });
  ui.stop.addEventListener("click", () => pause(0));
  ui.seek.addEventListener("input", () => { state.seeking = true; });
  ui.seek.addEventListener("change", () => {
    const at = (parseInt(ui.seek.value, 10) / 1000) * state.buffer.duration;
    state.seeking = false;
    if (state.playing) start(at); else state.offset = at;
  });
  ui.resetSpeed.addEventListener("click", () => knobs.speed.set(knobs.speed.defaultValue));
  ui.volume.addEventListener("input", applyVolume);
  ui.maxCover.addEventListener("click", () => setCover(ui.guard.dataset.open !== "true"));
  ui.maxSwitch.addEventListener("click", () => setMaxMode(!state.maxMode));
  ui.exportBtn.addEventListener("click", exportMp3);
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && e.target === document.body && !ui.play.disabled) { e.preventDefault(); ui.play.click(); }
  });
}

async function init() {
  try {
    state.levels = await api("/api/levels");
  } catch (e) {
    ui.power.classList.add("is-fault");
    setStatus(`Serveur injoignable : ${e.message}`, "err");
    return;
  }
  ui.power.classList.add("is-on");
  const c = state.levels.constants;
  chain = buildChain(c);
  createKnobs(c);
  drawVuFace();
  const savedVolume = parseInt(localStorage.getItem(VOLUME_KEY), 10);
  if (savedVolume >= 0 && savedVolume <= 100) ui.volume.value = String(savedVolume);
  bindEvents();
  applyVolume();
  if (localStorage.getItem(MAX_KEY) === "1") { setCover(true); setMaxMode(true); }
  else setMaxMode(false);
  requestAnimationFrame(tick);
  await loadSongs().catch((e) => setStatus(`Chargement impossible : ${e.message}`, "err"));
}

init();
