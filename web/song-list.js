import { $ } from "./dom.js";

export const DRAG_TYPE = "application/x-bass-lab-songs";

/** Liste des sons : une seule étape de tabulation, flèches pour se déplacer, Entrée pour lancer ou cocher. */
export class SongList {
  constructor({ onPick, onChosen }) {
    Object.assign(this, { onPick, onChosen });
    this.root = $("songs");
    this.current = null;
    this.choosing = false;
    this.chosen = new Set();
    this.root.addEventListener("click", (e) => {
      const row = e.target.closest("button");
      if (!row) return;
      if (this.choosing) this.toggle(row);
      else this.onPick(row.dataset.id);
    });
    this.root.addEventListener("keydown", (e) => this.move(e));
    this.root.addEventListener("dragstart", (e) => {
      const { id } = e.target.dataset;
      const ids = this.chosen.has(id) ? [...this.chosen] : [id];
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids));
      e.dataTransfer.effectAllowed = "move";
    });
  }

  get rows() { return [...this.root.querySelectorAll("button")]; }

  show(songs, emptyText) {
    if (songs.length) {
      this.root.replaceChildren(...songs.map((song) => {
        const item = document.createElement("li");
        const row = document.createElement("button");
        row.type = "button";
        row.draggable = true;
        row.dataset.id = song.id;
        row.textContent = row.title = song.title;
        item.append(row);
        return item;
      }));
    } else {
      const empty = document.createElement("li");
      empty.className = "songs-empty";
      empty.textContent = emptyText;
      this.root.replaceChildren(empty);
    }
    this.setChoosing(this.choosing);
    this.mark(this.current);
  }

  /** Mode rangement : un clic coche le son au lieu de le lancer. */
  setChoosing(on) {
    this.choosing = on;
    this.chosen = new Set();
    this.root.classList.toggle("is-choosing", on);
    for (const row of this.rows) {
      if (on) row.setAttribute("aria-pressed", "false");
      else row.removeAttribute("aria-pressed");
    }
    this.onChosen(on, 0);
  }

  toggle(row) {
    const { id } = row.dataset;
    if (!this.chosen.delete(id)) this.chosen.add(id);
    row.setAttribute("aria-pressed", String(this.chosen.has(id)));
    this.onChosen(true, this.chosen.size);
  }

  mark(id) {
    this.current = id;
    const { rows } = this;
    for (const row of rows) {
      const isCurrent = row.dataset.id === id;
      row.tabIndex = isCurrent ? 0 : -1;
      if (!isCurrent) { row.removeAttribute("aria-current"); continue; }
      row.setAttribute("aria-current", "true");
      this.reveal(row);
    }
    if (rows.length && !rows.some((row) => row.tabIndex === 0)) rows[0].tabIndex = 0;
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
