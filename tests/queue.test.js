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
  const q = new Queue();
  q.markHeard("a");
  q.picked("c", "a");
  q.markHeard("c");
  const second = q.next(IDS, "c", true);
  const third = q.next(IDS, second, true);
  assert.deepEqual([second, third].sort(), ["b", "d"]);
});

test("un nouveau tour rejoue toute la sélection, son de fin de tour compris", () => {
  const q = new Queue();
  const order = ["a"];
  for (let i = 0; i < 11; i++) order.push(q.next(IDS, order.at(-1), true));
  for (const start of [0, 4, 8]) assert.deepEqual(order.slice(start, start + 4).sort(), IDS);
});

test("changer de sélection ou couper l'aléatoire n'oublie pas les sons entendus", () => {
  const q = new Queue();
  assert.equal(q.next(["a", "b"], "a", true), "b");
  assert.equal(q.next(IDS, "b", false), "c");
  assert.equal(q.next(IDS, "c", true), "d");
});

test("un son ajouté en cours de tour passe avant le tour suivant", () => {
  const q = new Queue();
  assert.equal(q.next(["a", "b"], "a", true), "b");
  assert.equal(q.next(["a", "b", "neuf"], "b", true), "neuf");
});

test("un son rangé dans un dossier reste entendu", () => {
  const q = new Queue();
  q.markHeard("a");
  q.renamed({ a: "bass/a" });
  assert.equal(q.next(["bass/a", "b", "c"], "b", true), "c");
});

test("un seul son se répète", () => {
  assert.equal(new Queue().next(["a"], "a", true), "a");
});

test("son en cours hors des dossiers choisis : on entre dans la sélection", () => {
  const q = new Queue();
  assert.equal(q.next(IDS, "ailleurs", false), "a");
  assert.equal(q.previous(IDS, "ailleurs", false), "d");
  assert.ok(IDS.includes(q.next(IDS, "ailleurs", true)));
  assert.equal(q.next([], "ailleurs", false), "ailleurs");
  assert.equal(q.previous([], "ailleurs", false), "ailleurs");
});
