import { AsciiSpeaker } from "./ascii-speaker.js";
import { $, api, fmt, postJson } from "./dom.js";
import { EffectsChain } from "./effects-chain.js";
import { FolderList, ROOT_LABEL } from "./folder-list.js";
import { Knob, levelTicks, speedTicks } from "./knob.js";
import { LeverSwitch } from "./lever-switch.js";
import { Player } from "./player.js";
import { PresetBar } from "./preset-bar.js";
import { Queue } from "./queue.js";
import { Recorder } from "./recorder.js";
import { NO_RHYTHM } from "./rhythm.js";
import { SongList } from "./song-list.js";
import { VuMeter } from "./vu.js";

const STORE = { volume: "bass-lab.volume", knobs: "bass-lab.knobs", max: "bass-lab.max", shuffle: "bass-lab.shuffle", loop: "bass-lab.loop" };
const LEVEL_KNOBS = ["bass", "reverb", "muffle"];
const SEEK_STEPS = 1000;
const RESTART_AFTER_S = 3;
const MAX_FRAME_S = 0.1;

const ui = {
  power: $("power"), maxLamp: $("maxLamp"), lcdTitle: $("lcdTitle"), time: $("time"), lcdSpeed: $("lcdSpeed"),
  lcdPitch: $("lcdPitch"), status: $("status"), peakLed: $("peakLed"), volume: $("volume"), volumeVal: $("volumeVal"),
  addBtn: $("addBtn"), file: $("file"), play: $("play"), playIcon: $("playIcon"), stop: $("stop"),
  prev: $("prev"), next: $("next"), seek: $("seek"), exportBtn: $("export"),
};

const ctx = new AudioContext();
const analyst = new Worker("/rhythm-worker.js", { type: "module" });
const knobs = {};
const queue = new Queue();
const state = { levels: null, songs: [], current: null, loads: 0, playWhenReady: false, seeking: false, frameAt: 0 };
let chain, player, recorder, presets, songList, folders, meter, speaker, switches;

function setStatus(msg, kind = "") { ui.status.textContent = ui.status.title = msg; ui.status.className = `lcd-status ${kind}`; }

const readSettings = () => ({
  speed: knobs.speed.value, bass: knobs.bass.value, reverb: knobs.reverb.value, muffle: knobs.muffle.value,
});

const saveKnobs = () => localStorage.setItem(STORE.knobs, JSON.stringify(readSettings()));

/** Réglages de la dernière visite ; ceux qui manquent ou sont illisibles restent à leur valeur de départ. */
function savedKnobs() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE.knobs)) ?? {};
    return Object.entries(saved).filter(([name, value]) => name in knobs && Number.isFinite(value));
  } catch { return []; }
}

function applyReverb(level) {
  chain.setReverb(level).catch((e) => setStatus(`Reverb indisponible : ${e.message}`, "err"));
}

function applySpeed(value) {
  player.setSpeed(value);
  ui.lcdSpeed.textContent = `×${value}`;
  const semis = 12 * Math.log2(value);
  ui.lcdPitch.textContent = `${semis >= 0 ? "+" : ""}${semis.toFixed(1)} ST`;
}

function applyAll() {
  chain.setBass(knobs.bass.value);
  chain.setMuffle(knobs.muffle.value);
  applyReverb(knobs.reverb.value);
  applySpeed(knobs.speed.value);
}

function applyVolume() {
  const pct = parseInt(ui.volume.value, 10);
  chain.setVolume(pct / 100);
  ui.volumeVal.textContent = String(pct);
  localStorage.setItem(STORE.volume, String(pct));
}

function applyMaxMode(on) {
  const c = state.levels.constants;
  const levelMax = on ? c.level_max : c.level_standard_max;
  for (const name of LEVEL_KNOBS) knobs[name].setRange(0, levelMax, levelTicks(levelMax, c.level_standard_max));
  const [sMin, sMax] = on ? [c.speed_min, c.speed_max] : [c.speed_standard_min, c.speed_standard_max];
  knobs.speed.setRange(sMin, sMax, speedTicks(sMin, sMax, c));
  ui.maxLamp.classList.toggle("is-on", on);
  document.body.classList.toggle("is-max", on);
  localStorage.setItem(STORE.max, on ? "1" : "0");
  applyAll();
  saveKnobs();
  presets.refresh();
}

function engageMax() {
  switches.max.setOpen(true);
  switches.max.commit(true);
}

function needsMax(p) {
  const c = state.levels.constants;
  return LEVEL_KNOBS.some((name) => p[name] > c.level_standard_max)
    || p.speed < c.speed_standard_min || p.speed > c.speed_standard_max;
}

function applyPreset(preset) {
  if (needsMax(preset)) engageMax();
  for (const [name, knob] of Object.entries(knobs)) knob.glideTo(preset[name]);
}

function createKnobs(c) {
  const turned = (apply) => (v) => { apply(v); saveKnobs(); presets.refresh(); };
  const level = (name, apply) => new Knob($(name), {
    min: 0, max: c.level_standard_max, step: 1, bigStep: 5, value: 0,
    ticks: levelTicks(c.level_standard_max, c.level_standard_max),
    format: String, isHot: (v) => v > c.level_standard_max, onChange: turned(apply),
  });
  knobs.speed = new Knob($("speed"), {
    min: c.speed_standard_min, max: c.speed_standard_max, step: 0.005, bigStep: 0.05, value: 1, log: true,
    ticks: speedTicks(c.speed_standard_min, c.speed_standard_max, c),
    format: (v) => `×${v}`, isHot: (v) => v < c.speed_standard_min || v > c.speed_standard_max, onChange: turned(applySpeed),
  });
  knobs.bass = level("bass", (v) => chain.setBass(v));
  knobs.reverb = level("reverb", applyReverb);
  knobs.muffle = level("muffle", (v) => chain.setMuffle(v));
}

function showPlaying(playing) {
  if (playing) queue.markHeard(state.current.id);
  document.body.classList.toggle("is-playing", playing);
  ui.playIcon.setAttribute("href", playing ? "#i-pause" : "#i-play");
  ui.play.setAttribute("aria-label", playing ? "Pause" : "Lecture");
}

function enableTransport() {
  const ready = player.buffer !== null;
  ui.play.disabled = ui.stop.disabled = ui.seek.disabled = !ready;
  ui.exportBtn.disabled = !ready || ui.exportBtn.hasAttribute("aria-busy");
  ui.prev.disabled = ui.next.disabled = !state.current;
}

/** Cherche la pulsation et les coups du morceau en arrière-plan ; l'enceinte danse dès la réponse, la lecture n'attend pas. */
function findBeats(buffer, load) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i).slice());
  analyst.postMessage({ load, channels, sampleRate: buffer.sampleRate }, channels.map((c) => c.buffer));
}

async function selectSong(id, { play = player.playing || state.playWhenReady } = {}) {
  const song = state.songs.find((s) => s.id === id);
  if (!song) return;
  const load = ++state.loads;
  player.pause(0);
  player.buffer = null;
  Object.assign(state, { current: song, playWhenReady: play });
  enableTransport();
  speaker.rhythm = NO_RHYTHM;
  songList.mark(id);
  ui.lcdTitle.textContent = song.title;
  setStatus("Chargement…");
  try {
    const res = await fetch(`/api/audio?id=${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
    if (state.loads !== load) return;
    player.buffer = buffer;
    findBeats(buffer, load);
    setStatus("");
    if (state.playWhenReady) player.start(0);
  } catch (e) {
    if (state.loads !== load) return;
    setStatus(`Lecture impossible : ${e.message}`, "err");
  }
  state.playWhenReady = false;
  enableTransport();
}

const songIds = () => visibleSongs().map((s) => s.id);

function playNext(options) {
  const id = queue.next(songIds(), state.current.id, switches.shuffle.on);
  if (id === state.current.id && player.buffer) { if (options?.play || player.playing) player.start(0); return; }
  selectSong(id, options);
}

function playPrevious() {
  const id = queue.previous(songIds(), state.current.id, switches.shuffle.on);
  if (player.buffer && (player.position / player.speed > RESTART_AFTER_S || id === state.current.id)) { player.seek(0); return; }
  selectSong(id);
}

function trackEnded() {
  if (switches.loop.on) player.start(0);
  else playNext({ play: true });
}

async function pickSong(id) {
  await ctx.resume();
  if (id === state.current?.id) { if (player.buffer && !player.playing) player.start(); return; }
  queue.picked(id, state.current?.id ?? null);
  selectSong(id, { play: true });
}

async function togglePlay() {
  await ctx.resume();
  if (player.playing) player.pause();
  else if (player.buffer) player.start();
}

const visibleSongs = () => state.songs.filter((s) => folders.includes(s));
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
const explain = (what, e) => setStatus(e.status === 404 ? "Serveur pas à jour : Ctrl+C puis python3 app.py" : `${what} : ${e.message}`, "err");

function showSongs() {
  const text = state.songs.length ? "Aucun son dans cette sélection." : "Aucun son. Ajoute un fichier audio pour commencer.";
  songList.show(state.songs.filter((s) => folders.displays(s)), text);
}

/** Relit la bibliothèque sans toucher à la lecture en cours. */
async function refreshLibrary() {
  const data = await api("/api/library");
  state.songs = data.songs;
  folders.show(data.folders, data.songs);
  showSongs();
}

/** À l'arrêt, le lecteur se place sur le premier son des dossiers choisis. */
function selectFolders() {
  showSongs();
  const songs = visibleSongs();
  if (player.playing || state.playWhenReady || !songs.length || songs.some((s) => s.id === state.current?.id)) return;
  selectSong(songs[0].id, { play: false });
}

const folderLabel = (folder) => folder || ROOT_LABEL;

/** Le rangement montre un seul dossier à la fois ; ce qui est écouté ne change pas. */
function setFiling(on) {
  folders.setFiling(on, state.current?.folder);
  songList.setChoosing(on);
  showSongs();
  if (!on) setStatus("");
}

function showChosen(choosing, n) {
  $("libraryLabel").textContent = choosing ? plural(n, "coché") : "Sons";
  if (!choosing) return;
  folders.setChosenCount(n);
  setStatus(n ? "Choisis le dossier d'arrivée" : `« ${folderLabel(folders.source)} » : coche des sons`);
}

/** Bilan d'un ajout ou d'un déplacement, doublons compris. */
function reportFiled(count, skipped, folder) {
  const left = skipped.length === 1 ? `« ${skipped[0]} » y est déjà` : `${skipped.length} y sont déjà`;
  const done = count ? `${plural(count, "son")} dans « ${folderLabel(folder)} »` : "";
  setStatus([done, skipped.length ? left : ""].filter(Boolean).join(", ") || "Rien à déplacer", count ? "ok" : "err");
}

/** `ids` null : les sons cochés. */
async function fileSongs(ids, folder) {
  const songs = ids ?? [...songList.chosen];
  if (!songs.length) { setStatus("Coche d'abord des sons", "err"); return; }
  try {
    const { moved, skipped = [] } = await postJson("/api/songs/move", { ids: songs, folder });
    queue.renamed(moved);
    const currentId = moved[state.current?.id] ?? state.current?.id;
    await refreshLibrary();
    state.current = state.songs.find((s) => s.id === currentId) ?? state.current;
    songList.mark(currentId);
    reportFiled(Object.keys(moved).length, skipped, folder);
  } catch (e) { explain("Rangement impossible", e); }
}

async function createFolder(name) {
  try {
    const created = await postJson("/api/folders", { name });
    await refreshLibrary();
    setStatus(`Dossier « ${created.name} » créé`, "ok");
    return true;
  } catch (e) { explain("Dossier non créé", e); return false; }
}

async function upload(files) {
  const folder = folders.target;
  let last = null;
  let failure = null;
  let added = 0;
  const skipped = [];
  try {
    for (const [i, file] of files.entries()) {
      setStatus(`Envoi ${i + 1}/${files.length} : ${file.name}`);
      const query = new URLSearchParams({ filename: file.name, folder });
      try {
        last = await api(`/api/upload?${query}`, { method: "POST", body: file });
        added += 1;
      } catch (e) {
        if (e.status !== 409) throw e;
        skipped.push(file.name);
      }
    }
  } catch (e) { failure = e; }
  if (last) {
    try {
      await refreshLibrary();
      if (!player.playing && !state.playWhenReady) await selectSong(last.id, { play: false });
    } catch (e) { failure ??= e; }
  }
  if (failure) explain("Ajout impossible", failure);
  else reportFiled(added, skipped, folder);
}

async function exportMp3() {
  ui.exportBtn.setAttribute("aria-busy", "true");
  enableTransport();
  setStatus("Export en cours…");
  try {
    const data = await postJson("/api/export", { id: state.current.id, ...readSettings() });
    setStatus(`Exporté : ${data.file}`, "ok");
  } catch (e) { setStatus(`Export échoué : ${e.message}`, "err"); }
  finally {
    ui.exportBtn.removeAttribute("aria-busy");
    enableTransport();
  }
}

function tick(now) {
  if (player.buffer) {
    const p = player.position;
    if (!state.seeking) ui.seek.value = String(Math.round((p / player.duration) * SEEK_STEPS));
    ui.time.textContent = `${fmt(p / player.speed)} / ${fmt(player.duration / player.speed)}`;
  }
  const dt = Math.min((now - state.frameAt) / 1000, MAX_FRAME_S);
  state.frameAt = now;
  meter.update(player.playing, dt);
  ui.peakLed.classList.toggle("is-on", meter.isHot);
  speaker.update(player.playing, dt, player.heardPosition, readSettings());
  recorder.tick();
  requestAnimationFrame(tick);
}

function bindEvents() {
  analyst.addEventListener("message", ({ data }) => { if (data.load === state.loads) speaker.rhythm = data.rhythm; });
  analyst.addEventListener("error", (e) => setStatus(`Rythme introuvable : ${e.message || "analyse arrêtée"}`, "err"));
  ui.addBtn.addEventListener("click", () => ui.file.click());
  ui.file.addEventListener("change", () => {
    const files = [...ui.file.files];
    ui.file.value = "";
    if (files.length) upload(files);
  });
  ui.play.addEventListener("click", togglePlay);
  ui.stop.addEventListener("click", () => player.pause(0));
  ui.next.addEventListener("click", () => playNext());
  ui.prev.addEventListener("click", playPrevious);
  ui.seek.addEventListener("input", () => { state.seeking = true; });
  ui.seek.addEventListener("change", () => {
    state.seeking = false;
    player.seek((parseInt(ui.seek.value, 10) / SEEK_STEPS) * player.duration);
  });
  ui.volume.addEventListener("input", applyVolume);
  ui.exportBtn.addEventListener("click", exportMp3);
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && e.target === document.body && !ui.play.disabled) { e.preventDefault(); togglePlay(); }
  });
}

function createSwitches() {
  const remember = (key) => (on) => localStorage.setItem(key, on ? "1" : "0");
  switches = {
    max: new LeverSwitch($("max"), applyMaxMode),
    shuffle: new LeverSwitch($("shuffle"), remember(STORE.shuffle)),
    loop: new LeverSwitch($("loop"), remember(STORE.loop)),
  };
}

function restore() {
  // À lire d'abord : remettre le mode Max enregistre déjà les boutons.
  const settings = savedKnobs();
  const savedVolume = parseInt(localStorage.getItem(STORE.volume), 10);
  if (savedVolume >= 0 && savedVolume <= 100) ui.volume.value = String(savedVolume);
  applyVolume();
  for (const name of ["shuffle", "loop"]) switches[name].set(localStorage.getItem(STORE[name]) === "1");
  if (localStorage.getItem(STORE.max) === "1") engageMax();
  else applyMaxMode(false);
  for (const [name, value] of settings) knobs[name].set(value);
}

async function init() {
  createSwitches();
  try {
    state.levels = await api("/api/levels");
  } catch (e) {
    ui.power.classList.add("is-fault");
    setStatus(`Serveur injoignable : ${e.message}`, "err");
    return;
  }
  ui.power.classList.add("is-on");
  chain = new EffectsChain(ctx, state.levels);
  player = new Player(ctx, chain.input, { onEnded: trackEnded, onState: showPlaying });
  recorder = new Recorder(ctx, chain.output, setStatus);
  meter = new VuMeter($("vu"), [chain.nodes.left, chain.nodes.right]);
  speaker = new AsciiSpeaker($("speaker"));
  songList = new SongList({ onPick: pickSong, onChosen: showChosen });
  folders = new FolderList({ onSelect: selectFolders, onBrowse: showSongs, onFile: fileSongs, onCreate: createFolder });
  folders.fileBtn.addEventListener("click", () => setFiling(!folders.filing));
  presets = new PresetBar({ read: readSettings, apply: applyPreset });
  createKnobs(state.levels.constants);
  bindEvents();
  restore();
  requestAnimationFrame(tick);
  presets.load();
  try {
    await refreshLibrary();
    if (state.songs.length) await selectSong((visibleSongs()[0] ?? state.songs[0]).id);
    else ui.lcdTitle.textContent = "Aucun son";
  } catch (e) { explain("Chargement impossible", e); }
}

init();
