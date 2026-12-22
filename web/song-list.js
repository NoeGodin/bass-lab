import { $ } from "./dom.js";

/** Liste des sons : une seule étape de tabulation, flèches pour se déplacer, Entrée pour lancer. */
export class SongList {
  constructor(onPick) {
    this.root = $("songs");
    this.onPick = onPick;
    this.root.addEventListener("click", (e) => {
      const row = e.target.closest("button");
      if (row) this.onPick(row.dataset.id);
    });
    this.root.addEventListener("keydown", (e) => this.move(e));
  }

  get rows() { return [...this.root.querySelectorAll("button")]; }

  show(songs) {
    if (!songs.length) {
      const empty = document.createElement("li");
      empty.className = "songs-empty";
      empty.textContent = "Aucun son. Ajoute un fichier audio pour commencer.";
      this.root.replaceChildren(empty);
      return;
    }
    this.root.replaceChildren(...songs.map((song) => {
      const item = document.createElement("li");
      const row = document.createElement("button");
      row.type = "button";
      row.dataset.id = song.id;
      row.textContent = row.title = song.title;
      row.tabIndex = -1;
      item.append(row);
      return item;
    }));
  }

  mark(id) {
    for (const row of this.rows) {
      const isCurrent = row.dataset.id === id;
      row.tabIndex = isCurrent ? 0 : -1;
      if (!isCurrent) { row.removeAttribute("aria-current"); continue; }
      row.setAttribute("aria-current", "true");
      this.reveal(row);
    }
  }

  /** Fait défiler la liste seule, jamais la page. */
  reveal(row) {
    const box = this.root.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (r.top < box.top) this.root.scrollTop -= box.top - r.top;
    else if (r.bottom > box.bottom) this.root.scrollTop += r.bottom - box.bottom;
  }

  move(e) {
    const { rows } = this;
    const at = rows.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to === undefined || at < 0) return;
    e.preventDefault();
    rows[Math.min(rows.length - 1, Math.max(0, to))].focus();
  }
}
