import assert from "node:assert/strict";
import { test } from "node:test";
import { Queue } from "../web/queue.js";

const IDS = ["a", "b", "c", "d"];

test("sans aléatoire, passe au suivant et reboucle à la fin", () => {
  const q = new Queue();
  assert.equal(q.next(IDS, "a", false), "b");
  assert.equal(q.next(IDS, "d", false), "a");
  assert.equal(q.previous(IDS, "a", false), "d");
});

test("en aléatoire, chaque son passe une fois par tour", () => {
  const q = new Queue();
  const seen = ["a"];
  for (let i = 0; i < 3; i++) seen.push(q.next(IDS, seen.at(-1), true));
  assert.deepEqual([...seen].sort(), IDS);
});

test("en aléatoire, jamais deux fois de suite le même son", () => {
  const q = new Queue();
  let current = "a";
  for (let i = 0; i < 200; i++) {
    const next = q.next(IDS, current, true);
    assert.notEqual(next, current);
    current = next;
  }
});

test("précédent en aléatoire remonte l'historique", () => {
  const q = new Queue();
  const second = q.next(IDS, "a", true);
  const third = q.next(IDS, second, true);
  assert.equal(q.previous(IDS, third, true), second);
  assert.equal(q.previous(IDS, second, true), "a");
  assert.equal(q.previous(IDS, "a", true), "a");
});

test("un son choisi à la main ne ressort pas dans le tour", () => {
  const q = new Queue(() => 0);
  const second = q.next(IDS, "a", true);
  const manual = IDS.find((id) => id !== "a" && id !== second);
  q.picked(manual, second);
  assert.notEqual(q.next(IDS, manual, true), manual);
  assert.ok(!q.upcoming.includes(manual));
});

test("un seul son se répète, un son supprimé est ignoré", () => {
  const q = new Queue();
  assert.equal(q.next(["a"], "a", true), "a");
  q.upcoming = ["parti", "b"];
  assert.equal(q.next(IDS, "a", true), "b");
});

test("son en cours hors des dossiers choisis : on entre dans la sélection", () => {
  const q = new Queue();
  assert.equal(q.next(IDS, "ailleurs", false), "a");
  assert.equal(q.previous(IDS, "ailleurs", false), "d");
  assert.ok(IDS.includes(q.next(IDS, "ailleurs", true)));
  assert.equal(q.next([], "ailleurs", false), "ailleurs");
  assert.equal(q.previous([], "ailleurs", false), "ailleurs");
});
