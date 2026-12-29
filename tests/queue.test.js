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

const planned = (q, current = "a", ids = IDS, shuffle = false) => q.upcoming(ids, current, shuffle).map((entry) => entry.id);

test("file : annonce exactement ce qui sera joué, dans l'ordre comme au hasard", () => {
  assert.deepEqual(planned(new Queue()), ["b", "c", "d"]);
  const q = new Queue();
  const announced = planned(q, "a", IDS, true);
  assert.deepEqual([...announced].sort(), ["b", "c", "d"]);
  assert.deepEqual(planned(q, "a", IDS, true), announced);
  const played = [];
  for (let current = "a"; played.length < 3; current = played.at(-1)) played.push(q.next(IDS, current, true));
  assert.deepEqual(played, announced);
});

test("en aléatoire, élargir la sélection retire la file au sort parmi tous les sons, sauf ceux placés à la main", () => {
  const q = new Queue(() => 0.99);
  const first = Array.from({ length: 40 }, (_, i) => `un/${i}`);
  const second = Array.from({ length: 40 }, (_, i) => `deux/${i}`);
  planned(q, "un/0", first, true);
  q.add(["un/5"]);
  const mixed = planned(q, "un/0", [...first, ...second], true);
  assert.equal(mixed[0], "un/5");
  assert.equal(mixed.length, 20);
  assert.ok(mixed.slice(1).every((id) => id.startsWith("deux/")));
});

test("en aléatoire, réduire la sélection ou ranger un son ne retire pas la file au sort", () => {
  const q = new Queue();
  const announced = planned(q, "a", IDS, true);
  assert.deepEqual(planned(q, "a", ["a", "b", "c"], true), announced.filter((id) => id !== "d"));
  q.renamed({ b: "bass/b" });
  assert.deepEqual(planned(q, "a", ["a", "bass/b", "c"], true), announced.filter((id) => id !== "d").map((id) => (id === "b" ? "bass/b" : id)));
});

test("file : un son ajouté passe d'abord, puis l'ordre reprend où il était", () => {
  const q = new Queue();
  planned(q);
  q.add(["ailleurs"]);
  assert.deepEqual(planned(q), ["ailleurs", "b", "c", "d"]);
  assert.equal(q.next(IDS, "a", false), "ailleurs");
  assert.equal(q.next(IDS, "ailleurs", false), "b");
});

test("file : un son déplacé n'est pas joué deux fois, et revient au tour suivant", () => {
  const q = new Queue();
  planned(q);
  q.add(["d"], 0);
  assert.deepEqual(planned(q), ["d", "b", "c"]);
  const played = ["a"];
  for (let i = 0; i < 7; i++) played.push(q.next(IDS, played.at(-1), false));
  assert.deepEqual(played, ["a", "d", "b", "c", "a", "b", "c", "d"]);
});

test("file : descendre un son garde l'ordre des autres", () => {
  const q = new Queue();
  planned(q);
  q.add(["b"], 2);
  assert.deepEqual(planned(q), ["c", "b", "d"]);
});

test("file : retirer un son le saute une fois, y aller directement saute ceux d'avant", () => {
  const q = new Queue();
  planned(q);
  q.remove("b");
  assert.deepEqual(planned(q), ["c", "d"]);
  assert.equal(q.next(IDS, "a", false, 1), "d");
  assert.deepEqual(planned(q, "d"), ["a", "b", "c"]);
  planned(q, "a", IDS, true);
  q.remove("c");
  assert.ok(!planned(q, "a", IDS, true).includes("c"));
});

test("file : suit les changements de dossier et de bibliothèque, garde les sons placés à la main", () => {
  const q = new Queue();
  planned(q);
  q.add(["d"], 0);
  assert.deepEqual(planned(q, "a", ["x", "y"]), ["d", "x", "y"]);
  q.renamed({ d: "bass/d" });
  assert.equal(planned(q, "a", ["x"])[0], "bass/d");
  q.keepOnly(["x", "a"]);
  assert.deepEqual(planned(q, "a", ["x"]), ["x"]);
});

test("file : le dernier son ajouté passe juste après le son en cours, même devant ceux déjà placés", () => {
  const q = new Queue();
  planned(q);
  q.add(["d"]);
  q.add(["c"]);
  assert.deepEqual(planned(q), ["c", "d", "b"]);
});

test("file : reprise à l'identique après un rechargement, dans l'ordre comme au hasard", () => {
  for (const shuffle of [false, true]) {
    const q = new Queue();
    planned(q, "a", IDS, shuffle);
    q.add(["d"]);
    q.next(IDS, "a", shuffle);
    const announced = planned(q, "d", IDS, shuffle);
    const later = new Queue();
    later.restore(JSON.parse(JSON.stringify(q.snapshot())));
    assert.deepEqual(planned(later, "d", IDS, shuffle), announced);
    assert.equal(later.previous(IDS, "d", true), "a");
  }
});
