import { Analyzer } from "./analyzer.js";
import { AsciiSpeaker } from "./ascii-speaker.js";
import { pulseAt } from "./beat.js";
import { $, api, fmt, postJson, setText, splitTitle, usesSpace } from "./dom.js";
import { EffectsChain } from "./effects-chain.js";
import { FilingMenu } from "./filing-menu.js";
import { FolderList, ROOT_LABEL, shownFolders } from "./folder-list.js";
import { bindFullscreen } from "./fullscreen.js";
import { Knob, levelTicks, speedTicks } from "./knob.js";
import { LeverSwitch } from "./lever-switch.js";
import { Listening } from "./listening.js";
import { Odometer } from "./odometer.js";
import { Player } from "./player.js";
import { QueueList } from "./queue-list.js";
import { Queue } from "./queue.js";
import { Recorder } from "./recorder.js";
import { NO_RHYTHM } from "./rhythm.js";
import { RhythmAnalyst } from "./rhythm-analyst.js";
import { matcher } from "./search.js";
import { loadSession, saveSession } from "./session.js";
import { SongList } from "./song-list.js";
import { VuMeter } from "./vu.js";
import { Waveform } from "./waveform.js";

const STORE = { volume: "bass-lab.volume", knobs: "bass-lab.knobs", max: "bass-lab.max", shuffle: "bass-lab.shuffle", loop: "bass-lab.loop" };
const LEVEL_KNOBS = ["bass", "reverb", "muffle"];
const SEEK_STEPS = 1000;
const RESTART_AFTER_S = 3;
const MAX_FRAME_S = 0.1;
/** Le rond du battement en cours reste allumé cette part du temps qui le sépare du suivant. */
const LAMP_SHARE = 0.6;

const ui = {
  power: $("power"), maxLamp: $("maxLamp"), lcdTitle: $("lcdTitle"), lcdArtist: $("lcdArtist"), lcdPlace: $("lcdPlace"), time: $("time"), duration: $("duration"),
  lcdPitch: $("lcdPitch"), status: $("status"), peakLed: $("peakLed"), volume: $("volume"), volumeVal: $("volumeVal"),
  addBtn: $("addBtn"), file: $("file"), stop: $("stop"),
  // En double : la platine, puis le panneau sous l'enceinte en plein écran.
  plays: [$("play"), $("nowPlay")], playIcons: [$("playIcon"), $("nowPlayIcon")],
  prevs: [$("prev"), $("nowPrev")], nexts: [$("next"), $("nowNext")], seeks: [$("seek"), $("nowSeek")],
  nowTitle: $("nowTitle"), nowArtist: $("nowArtist"), nowTime: $("nowTime"), nowLeft: $("nowLeft"), exportBtn: $("export"),
  bpm: $("bpm"), beatLamps: [...$("beatLamps").children], search: $("search"),
  libraryLabel: $("libraryLabel"), choose: $("choose"), fileChosen: $("fileChosen"),
};

/** Téléphone : plus de réserve de son, pour ne pas couper quand le processeur est occupé. Ailleurs, les boutons répondent au plus vite. */
const ctx = new AudioContext({ latencyHint: matchMedia("(pointer: coarse)").matches ? "playback" : "interactive" });
// iPhone : sans cela, le bouton silencieux coupe aussi la musique.
if (navigator.audioSession) navigator.audioSession.type = "playback";
const analyst = new RhythmAnalyst({
  onRhythm: showRhythm,
  onError: (e) => setStatus(`Rythme introuvable : ${e.message || "analyse arrêtée"}`, "err"),
});
const knobs = {};
const queue = new Queue();
const listening = new Listening();
const state = { levels: null, songs: [], folders: [], current: null, loading: null, playWhenReady: false, seeking: null, frameAt: 0, seekStep: 0,
  countedAt: 0, wasPlaying: false };
let chain, player, recorder, songList, folders, filing, meter, speaker, waveform, analyzer, queueList, counters, switches;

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
  const semis = 12 * Math.log2(value);
  ui.lcdPitch.hidden = value === 1;
  ui.lcdPitch.textContent = `${semis >= 0 ? "+" : ""}${semis.toFixed(1)} ST`;
  showBpm();
}

/** Tempo entendu : celui du morceau, à la vitesse choisie. */
function showBpm() {
  const { bpm } = speaker.rhythm;
  ui.bpm.textContent = bpm ? String(Math.round(bpm * player.speed)) : "---";
}

function showRhythm(rhythm) {
  speaker.rhythm = rhythm;
  waveform.show(rhythm);
  showBpm();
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
}

function engageMax() {
  switches.max.setOpen(true);
  switches.max.commit(true);
}

function createKnobs(c) {
  const turned = (apply) => (v) => { apply(v); saveKnobs(); };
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

/** Au rechargement, on retrouve le son, l'endroit et la file. */
function keepSession() {
  countListening();
  listening.save();
  if (state.current) saveSession({ songId: state.current.id, position: player.position, queue: queue.snapshot() });
}

/** Compte le temps écoulé depuis le dernier appel, d'après l'horloge du son : juste même quand l'onglet est caché. */
function countListening() {
  const now = ctx.currentTime;
  if (state.wasPlaying) listening.add(state.current.id, now - state.countedAt, player.duration / player.speed);
  Object.assign(state, { countedAt: now, wasPlaying: player.playing });
  const minutes = Math.floor(listening.seconds / 60);
  counters.plays.show(listening.playsOf(state.current?.id));
  counters.hours.show(Math.floor(minutes / 60));
  counters.minutes.show(minutes % 60);
}

function showPlaying(playing) {
  countListening();
  if (playing) queue.markHeard(state.current.id);
  document.body.classList.toggle("is-playing", playing);
  for (const icon of ui.playIcons) icon.setAttribute("href", playing ? "#i-pause" : "#i-play");
  for (const button of ui.plays) button.setAttribute("aria-label", playing ? "Pause" : "Lecture");
}

function enableTransport() {
  const ready = player.buffer !== null;
  for (const control of [...ui.plays, ...ui.seeks, ui.stop]) control.disabled = !ready;
  ui.exportBtn.disabled = !ready || ui.exportBtn.hasAttribute("aria-busy");
  for (const button of [...ui.prevs, ...ui.nexts]) button.disabled = !state.current;
}

/** La taille du titre s'accorde à sa longueur (voir `.lcd-title`). */
function showTitle(title) {
  ui.lcdTitle.textContent = ui.nowTitle.textContent = title;
  ui.lcdTitle.parentElement.style.setProperty("--letters", String(title.length));
}

function showSong(song) {
  const { artist, title } = splitTitle(song.title);
  showTitle(title);
  ui.lcdArtist.textContent = ui.nowArtist.textContent = artist;
}

/** Dossier du son, et son rang dans ce qu'on écoute. */
function showPlace() {
  const at = songIds().indexOf(state.current.id);
  const rank = at < 0 ? "" : `${at + 1}/${songIds().length}`;
  ui.lcdPlace.textContent = [state.current.folder, rank].filter(Boolean).join("  ");
}

/** Un nouveau choix annule le chargement et l'analyse en cours. L'enceinte danse dès que le rythme est trouvé, la lecture n'attend pas. */
async function selectSong(id, { play = player.playing || state.playWhenReady, at = 0 } = {}) {
  const song = state.songs.find((s) => s.id === id);
  if (!song) return;
  state.loading?.abort();
  analyst.cancel();
  state.loading = new AbortController();
  const { signal } = state.loading;
  player.pause(0);
  player.buffer = null;
  Object.assign(state, { current: song, playWhenReady: play });
  if (!at) listening.restart();
  showQueue();
  enableTransport();
  showRhythm(NO_RHYTHM);
  songList.mark(id);
  // Pendant qu'on range, le passage au son suivant ne fait pas défiler la liste.
  if (!songList.choosing && !filing.isOpen) songList.revealCurrent();
  showSong(song);
  setStatus("Chargement…");
  try {
    const res = await fetch(`/api/audio?id=${encodeURIComponent(id)}`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
    if (signal.aborted) return;
    player.buffer = buffer;
    player.seek(Math.min(at, buffer.duration));
    analyst.analyze(buffer);
    setStatus("");
    if (state.playWhenReady) player.start();
  } catch (e) {
    if (signal.aborted) return;
    setStatus(`Lecture impossible : ${e.message}`, "err");
  }
  state.playWhenReady = false;
  enableTransport();
}

const songIds = () => visibleSongs().map((s) => s.id);

/** File d'attente à jour après tout ce qui la change : son, dossiers, Shuffle, bibliothèque, gestes. */
function showQueue() {
  if (!state.current) return;
  showPlace();
  const titles = new Map(state.songs.map((s) => [s.id, s.title]));
  const songs = queue.upcoming(songIds(), state.current.id, switches.shuffle.on).map((entry) => ({ ...entry, title: titles.get(entry.id) }));
  const isOver = switches.shuffle.on && songIds().length > 1;
  queueList.show(songs, isOver ? "Tout est passé : le prochain tour se tire au hasard." : "Ajoute un son avec +.");
}

function placeInQueue(ids, index) {
  const songs = ids.filter((id) => id !== state.current?.id);
  if (!songs.length) { setStatus("Ce son est déjà en lecture", "err"); return false; }
  queue.add(songs, index);
  showQueue();
  if (!index) queueList.scrollToTop();
  return true;
}

/** Bouton + d'un son : il passe juste après. */
function queueNext(id) {
  const isPlaced = placeInQueue([id]);
  if (isPlaced) setStatus("Ajouté en tête de la file", "ok");
  return isPlaced;
}

function playNext(options, index = 0) {
  const id = queue.next(songIds(), state.current.id, switches.shuffle.on, index);
  if (id === state.current.id && player.buffer) { if (options?.play || player.playing) player.start(0); return; }
  selectSong(id, options);
}

function playPrevious() {
  const id = queue.previous(songIds(), state.current.id, switches.shuffle.on);
  if (player.buffer && (player.position / player.speed > RESTART_AFTER_S || id === state.current.id)) { player.seek(0); return; }
  selectSong(id);
}

function trackEnded() {
  listening.restart();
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
  songList.show(visibleSongs(), text);
}

/** Relit la bibliothèque sans toucher à la lecture en cours. `moved` : sons déplacés, { ancien identifiant: nouveau }. */
async function refreshLibrary(moved = {}) {
  for (const holder of [queue, listening, songList, filing]) holder.renamed(moved);
  const data = await api("/api/library");
  const currentId = moved[state.current?.id] ?? state.current?.id;
  Object.assign(state, { songs: data.songs, folders: data.folders });
  state.current = data.songs.find((s) => s.id === currentId) ?? state.current;
  queue.keepOnly(data.songs.map((s) => s.id));
  folders.show(data.folders, data.songs);
  showSongs();
  showQueue();
}

/** À l'arrêt, le lecteur se place sur le premier son des dossiers choisis. */
function selectFolders() {
  showSongs();
  songList.scrollToTop();
  songList.revealCurrent();
  showQueue();
  const songs = visibleSongs();
  if (player.playing || state.playWhenReady || !songs.length || songs.some((s) => s.id === state.current?.id)) return;
  selectSong(songs[0].id, { play: false });
}

const folderLabel = (folder) => folder || ROOT_LABEL;

function showChosen(choosing, n) {
  ui.libraryLabel.textContent = choosing ? plural(n, "coché") : "Sons";
  ui.choose.textContent = choosing ? "Fini" : "Cocher";
  ui.choose.setAttribute("aria-pressed", String(choosing));
  ui.addBtn.hidden = choosing;
  ui.fileChosen.hidden = !choosing;
  ui.fileChosen.disabled = !n;
}

/** Un son coché se range avec tous les autres. */
function openFiling(ids, anchor) {
  const filed = ids.some((id) => songList.chosen.has(id)) ? songList.chosen : new Set(ids);
  filing.open(state.songs.filter((s) => filed.has(s.id)), shownFolders(state.folders, state.songs), anchor);
}

/** Le menu rend le clavier à la ligne rangée, sauf si on a cliqué ailleurs. */
function filingClosed(ids) {
  if (document.activeElement === document.body) songList.focus(ids[0]);
}

/** Bilan d'un ajout ou d'un déplacement, doublons compris. */
function reportFiled(count, skipped, folder) {
  const left = skipped.length === 1 ? `« ${skipped[0]} » y est déjà` : `${skipped.length} y sont déjà`;
  const done = count ? `${plural(count, "son")} dans « ${folderLabel(folder)} »` : "";
  setStatus([done, skipped.length ? left : ""].filter(Boolean).join(", ") || "Rien à déplacer", count ? "ok" : "err");
}

async function moveSongs(ids, folder) {
  try {
    const { moved, skipped } = await postJson("/api/songs/move", { ids, folder });
    await refreshLibrary(moved);
    reportFiled(Object.keys(moved).length, skipped, folder);
    return true;
  } catch (e) { explain("Rangement impossible", e); return false; }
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

const seekTime = (range) => (range.valueAsNumber / SEEK_STEPS) * player.duration;

/** `--done` remplit la barre du plein écran. */
function showSeek(step) {
  if (step === state.seekStep) return;
  state.seekStep = step;
  for (const range of ui.seeks) {
    range.value = String(step);
    range.style.setProperty("--done", `${(100 * step) / SEEK_STEPS}%`);
  }
}

function bindSeek(range) {
  range.addEventListener("input", () => { state.seeking = range; showSeek(range.valueAsNumber); });
  range.addEventListener("change", () => { state.seeking = null; player.seek(seekTime(range)); });
}

function showPosition() {
  if (player.buffer) {
    const p = player.position;
    if (!state.seeking) showSeek(Math.round((p / player.duration) * SEEK_STEPS));
    const shown = state.seeking ? seekTime(state.seeking) : player.heardPosition;
    waveform.update(shown, player.duration, player.speed);
    setText(ui.time, fmt(p / player.speed));
    setText(ui.duration, `/ ${fmt(player.duration / player.speed)}`);
    const reached = state.seeking ? shown : p;
    setText(ui.nowTime, fmt(reached / player.speed));
    setText(ui.nowLeft, `-${fmt((player.duration - reached) / player.speed)}`);
  }
}

/** Ce qui montre le son au moment où on l'entend. Figé si le système demande moins d'animations. */
function showSound() {
  const isLive = player.playing && !speaker.still.matches;
  const pulse = isLive ? pulseAt(speaker.rhythm.beats, player.heardPosition) : null;
  const lit = pulse && pulse.phase < LAMP_SHARE ? pulse.index % ui.beatLamps.length : -1;
  ui.beatLamps.forEach((lamp, i) => lamp.classList.toggle("is-on", i === lit));
  analyzer.update(isLive, speaker.rhythm, player.heardPosition);
}

function tick(now) {
  showPosition();
  countListening();
  const dt = Math.min((now - state.frameAt) / 1000, MAX_FRAME_S);
  state.frameAt = now;
  meter.update(player.playing, dt);
  ui.peakLed.classList.toggle("is-on", meter.isHot);
  showSound();
  speaker.update(player.playing, dt, player.heardPosition, readSettings());
  recorder.tick();
  requestAnimationFrame(tick);
}

function bindEvents() {
  addEventListener("pagehide", keepSession);
  ui.addBtn.addEventListener("click", () => ui.file.click());
  ui.file.addEventListener("change", () => {
    const files = [...ui.file.files];
    ui.file.value = "";
    if (files.length) upload(files);
  });
  for (const button of ui.plays) button.addEventListener("click", togglePlay);
  ui.stop.addEventListener("click", () => player.pause(0));
  for (const button of ui.nexts) button.addEventListener("click", () => playNext());
  for (const button of ui.prevs) button.addEventListener("click", playPrevious);
  ui.seeks.forEach(bindSeek);
  ui.volume.addEventListener("input", applyVolume);
  ui.search.addEventListener("input", () => { songList.filter(matcher(ui.search.value)); songList.revealCurrent(); });
  ui.choose.addEventListener("click", () => songList.setChoosing(!songList.choosing));
  ui.fileChosen.addEventListener("click", () => openFiling([...songList.chosen], ui.fileChosen));
  ui.exportBtn.addEventListener("click", exportMp3);
  bindFullscreen($("scope"), $("fullscreen"), (e) => setStatus(`Plein écran impossible : ${e.message}`, "err"));
  document.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || usesSpace(e.target)) return;
    e.preventDefault();
    if (!e.repeat) togglePlay();
  });
}

function createSwitches() {
  const remember = (key) => (on) => localStorage.setItem(key, on ? "1" : "0");
  switches = {
    max: new LeverSwitch($("max"), applyMaxMode),
    shuffle: new LeverSwitch($("shuffle"), (on) => { remember(STORE.shuffle)(on); showQueue(); }),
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
  waveform = new Waveform($("wave"), { onSeek: (time) => player.seek(time) });
  analyzer = new Analyzer($("analyzer"));
  counters = { plays: new Odometer($("plays")), hours: new Odometer($("hours")), minutes: new Odometer($("minutes")) };
  queueList = new QueueList({
    onPlay: async (index) => { await ctx.resume(); playNext({ play: true }, index); },
    onPlace: placeInQueue,
    onRemove: (id) => { queue.remove(id); showQueue(); },
  });
  songList = new SongList({ onPick: pickSong, onChosen: showChosen, onQueue: queueNext, onFile: openFiling });
  folders = new FolderList({ onSelect: selectFolders, onMove: moveSongs, onCreate: createFolder });
  filing = new FilingMenu({ onMove: moveSongs, onClose: filingClosed });
  createKnobs(state.levels.constants);
  bindEvents();
  restore();
  requestAnimationFrame(tick);
  try {
    const session = loadSession();
    if (session.queue) queue.restore(session.queue);
    await refreshLibrary();
    const last = state.songs.find((s) => s.id === session.songId);
    if (last) await selectSong(last.id, { at: session.position });
    else if (state.songs.length) await selectSong((visibleSongs()[0] ?? state.songs[0]).id);
    else showTitle("Aucun son");
  } catch (e) { explain("Chargement impossible", e); }
}

init();
