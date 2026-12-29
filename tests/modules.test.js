import assert from "node:assert/strict";
import { test } from "node:test";
import { bandsAt } from "../web/analyzer.js";
import { Listening } from "../web/listening.js";
import { digitsOf } from "../web/odometer.js";
import { analyzeRhythm } from "../web/rhythm.js";
import { loadSession, saveSession } from "../web/session.js";
import { matcher } from "../web/search.js";
import { sortSongs, validOrder } from "../web/sort.js";
import { splitTitle } from "../web/dom.js";
import { WAVE_COLUMNS, maxBetween, normalizedPeak, peaks } from "../web/waveform.js";

test("recherche : sans accents ni majuscules, tous les mots, dans n'importe quel ordre", () => {
  const title = "Garou, Céline Dion - Sous le vent";
  for (const query of ["", "  ", "celine", "VENT garou", "Cél"]) assert.ok(matcher(query)(title), query);
  for (const query of ["celine pluie", "x"]) assert.ok(!matcher(query)(title), query);
});

test("tri : derniers ajouts d'abord, ou par titre, sans toucher à la liste reçue", () => {
  const songs = [{ title: "Zoo", added: 1 }, { title: "école", added: 3 }, { title: "Eau", added: 2 }];
  const titles = (order) => sortSongs(songs, order).map((s) => s.title);
  assert.deepEqual(titles("added"), ["école", "Eau", "Zoo"]);
  assert.deepEqual(titles("title"), ["Eau", "école", "Zoo"]);
  assert.equal(songs[0].title, "Zoo");
  for (const unknown of [null, "", "toString"]) assert.equal(validOrder(unknown), "added");
});

test("forme d'onde : garde les sommets, même pour un son très court ou muet", () => {
  assert.deepEqual([...peaks([1, 5, 2, 3], 2)], [5, 3]);
  assert.equal(peaks(new Float32Array(3), WAVE_COLUMNS).length, WAVE_COLUMNS);
  assert.deepEqual([...normalizedPeak([1, 4, 2])], [0.25, 1, 0.5]);
  assert.deepEqual([...normalizedPeak([0, 0])], [0, 0]);
  assert.equal(maxBetween([1, 5, 2, 3], 2, 0.5, 1.5), 5);
  assert.equal(maxBetween([1, 5, 2, 3], 2, 1.6, 1.7), 3);
  assert.equal(maxBetween([1, 5, 2, 3], 2, 9, 10), 0);
});

test("vue rapprochée : un point par trame, fort là où ça sonne", () => {
  const rate = 44100;
  const samples = Float32Array.from({ length: 4 * rate }, (_, i) => (
    i > rate && i < 2 * rate ? 0.5 * Math.sin((2 * Math.PI * 60 * i) / rate) : 0));
  const { detail, spectrum, frameRate } = analyzeRhythm([samples], rate);
  assert.ok(detail.low[Math.round(1.5 * frameRate)] > 200);
  assert.equal(detail.low[Math.round(3 * frameRate)], 0);
  assert.equal(spectrum.values.length, detail.low.length * spectrum.bands);
});

test("analyseur : une bande monte d'un coup puis retombe, et suit la position demandée", () => {
  const values = new Uint8Array(2 * 100);
  values[2 * 10] = 100;
  const spectrum = { bands: 2, values, tops: new Uint8Array([100, 0]) };
  const height = (time) => bandsAt(spectrum, 100, time, 2)[0];
  assert.equal(height(0.09), 0);
  assert.equal(height(0.1), 1);
  assert.ok(height(0.2) > 0.75 && height(0.2) < 0.85);
  assert.equal(height(0.9), 0);
  assert.equal(bandsAt(spectrum, 100, 0.1, 2)[1], 0);
});

const memory = (value = null) => ({ value, getItem() { return this.value; }, setItem(_, v) { this.value = v; } });

test("écoutes : comptées une fois après 30 s, ou la moitié d'un son court", () => {
  const listening = new Listening(memory());
  listening.add("long", 29, 200);
  assert.equal(listening.playsOf("long"), 0);
  listening.add("long", 2, 200);
  listening.add("long", 100, 200);
  assert.equal(listening.playsOf("long"), 1);
  listening.restart();
  listening.add("court", 6, 10);
  assert.equal(listening.playsOf("court"), 1);
  assert.equal(listening.seconds, 137);
});

test("écoutes : gardées d'une visite à l'autre, suivent un son rangé, repartent de zéro si illisibles", () => {
  const storage = memory();
  const listening = new Listening(storage);
  listening.add("a", 40, 200);
  listening.renamed({ a: "bass/a" });
  const later = new Listening(storage);
  assert.deepEqual([later.playsOf("bass/a"), later.playsOf("a"), later.seconds], [1, 0, 40]);
  assert.equal(new Listening(memory("{cassé")).seconds, 0);
  assert.equal(new Listening(memory('{"seconds":"x","plays":{"a":-1}}')).playsOf("a"), 0);
});

test("session : retrouve le son et l'endroit, repart de rien si illisible", () => {
  const storage = memory();
  saveSession({ songId: "a", position: 12.5, queue: null }, storage);
  assert.deepEqual(loadSession(storage), { songId: "a", position: 12.5, queue: null });
  for (const broken of [null, "{cassé"]) assert.deepEqual(loadSession(memory(broken)), { songId: null, position: 0, queue: null });
});

test("compteur : complété par des zéros, repart à zéro au bout", () => {
  assert.deepEqual(digitsOf(42.9, 4), [0, 0, 4, 2]);
  assert.deepEqual(digitsOf(10001, 4), [0, 0, 0, 1]);
});

test("afficheur : sépare l'artiste du titre au premier tiret, s'il y en a un", () => {
  assert.deepEqual(splitTitle("Owl City - Fireflies - Live"), { artist: "Owl City", title: "Fireflies - Live" });
  assert.deepEqual(splitTitle("Ticking"), { artist: "", title: "Ticking" });
});
