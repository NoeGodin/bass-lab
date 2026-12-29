import { $, icon } from "./dom.js";

export const DRAG_TYPE = "application/x-bass-lab-songs";
const DONE_MS = 1000;

/** Liste des sons : une seule étape de tabulation, flèches pour se déplacer, Entrée pour lancer,
 * Q pour ajouter à la file d'attente. */
export class SongList {
  constructor({ onPick, onQueue }) {
    Object.assign(this, { onPick, onQueue });
    this.root = $("songs");
    this.current = null;
    this.matches = () => true;
    this.root.addEventListener("click", (e) => {
      const row = e.target.closest("li")?.querySelector(".song");
      if (!row) return;
      if (e.target.closest(".row-action")) this.queue(row);
      else this.onPick(row.dataset.id);
    });
    this.root.addEventListener("keydown", (e) => this.move(e));
    this.root.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify([e.target.dataset.id]));
      e.dataTransfer.effectAllowed = "move";
    });
  }

  get allRows() { return [...this.root.querySelectorAll(".song")]; }

  /** Lignes visibles : la recherche en cache. */
  get rows() { return this.allRows.filter((row) => !row.parentElement.hidden); }

  /** Refait la liste sans la faire défiler. */
  show(songs, emptyText) {
    const ids = new Set(songs.map((s) => s.id));
    const hold = this.holdPlace(ids);
    const empty = document.createElement("li");
    empty.className = "songs-empty";
    this.emptyText = emptyText;
    this.root.replaceChildren(empty, ...songs.map((song) => this.item(song)));
    this.filter(this.matches);
    hold();
  }

  item(song) {
    const item = document.createElement("li");
    const row = document.createElement("button");
    row.type = "button";
    row.className = "song";
    row.draggable = true;
    row.dataset.id = song.id;
    row.textContent = row.title = song.title;
    item.append(row, this.queueButton(song));
    return item;
  }

  queueButton(song) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "row-action";
    button.tabIndex = -1;
    button.title = "Ajouter à la file";
    button.setAttribute("aria-label", `Ajouter à la file : ${song.title}`);
    button.append(icon("i-plus"));
    return button;
  }

  queue(row) {
    if (this.onQueue(row.dataset.id)) this.confirm(row.nextElementSibling);
  }

  /** Une coche remplace un instant l'icône du bouton. */
  confirm(button) {
    button.classList.add("is-done");
    button.replaceChildren(icon("i-check"));
    setTimeout(() => { button.classList.remove("is-done"); button.replaceChildren(icon("i-plus")); }, DONE_MS);
  }

  /** Retient la première ligne à l'écran qui sera encore là (`ids`) ; la fonction renvoyée la remet à la même hauteur. */
  holdPlace(ids) {
    const top = this.root.getBoundingClientRect().top;
    const kept = this.rows.find((row) => ids.has(row.dataset.id) && row.getBoundingClientRect().bottom > top);
    if (!kept) return () => {};
    const { id } = kept.dataset;
    const before = kept.getBoundingClientRect().top;
    return () => { this.root.scrollTop += this.rowOf(id).getBoundingClientRect().top - before; };
  }

  rowOf(id) { return this.allRows.find((row) => row.dataset.id === id); }

  /** Recherche : cache les autres lignes. */
  filter(matches) {
    this.matches = matches;
    const { allRows } = this;
    for (const row of allRows) row.parentElement.hidden = !matches(row.title);
    const empty = this.root.querySelector(".songs-empty");
    empty.hidden = this.rows.length > 0;
    empty.textContent = allRows.length ? "Aucun son trouvé." : this.emptyText;
    this.mark(this.current);
  }

  /** Ranger un son change son identifiant : `moved` associe l'ancien au nouveau. À appeler avant `show`. */
  renamed(moved) {
    this.current = moved[this.current] ?? this.current;
  }

  mark(id) {
    this.current = id;
    const { rows } = this;
    for (const row of this.allRows) {
      const isCurrent = row.dataset.id === id;
      row.tabIndex = isCurrent ? 0 : -1;
      if (isCurrent) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
    }
    if (rows.length && !rows.some((row) => row.tabIndex === 0)) rows[0].tabIndex = 0;
  }

  /** Fait défiler jusqu'au son en cours, s'il est affiché : la liste seule, jamais la page. */
  revealCurrent() {
    const row = this.rowOf(this.current);
    if (!row || row.parentElement.hidden) return;
    const box = this.root.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.top < box.top) this.root.scrollTop -= box.top - r.top;
    else if (r.bottom > box.bottom) this.root.scrollTop += r.bottom - box.bottom;
  }

  scrollToTop() { this.root.scrollTop = 0; }

  move(e) {
    const { rows } = this;
    const at = rows.indexOf(document.activeElement);
    if (at < 0) return;
    if (e.key.toLowerCase() === "q" && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      this.queue(rows[at]);
      return;
    }
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    rows[Math.min(rows.length - 1, Math.max(0, to))].focus();
  }
}
