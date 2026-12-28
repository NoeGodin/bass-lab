import { $, icon } from "./dom.js";
import { DRAG_TYPE } from "./song-list.js";

const MOVE_TYPE = "application/x-bass-lab-queue";

/**
 * File d'attente : glisser pour réordonner, y déposer des sons de la bibliothèque, cliquer pour y sauter.
 * Au clavier : flèches pour se déplacer, Alt + flèches pour déplacer le son, Suppr pour le retirer.
 */
export class QueueList {
  constructor({ onPlay, onPlace, onRemove }) {
    Object.assign(this, { onPlay, onPlace, onRemove });
    this.root = $("queue");
    this.root.addEventListener("click", (e) => {
      const row = e.target.closest("li[data-id]");
      if (!row) return;
      if (e.target.closest(".row-action")) this.onRemove(row.dataset.id);
      else this.onPlay(this.items.indexOf(row));
    });
    this.root.addEventListener("keydown", (e) => this.press(e));
    this.root.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData(MOVE_TYPE, e.target.closest("li").dataset.id);
      e.dataTransfer.effectAllowed = "move";
    });
    this.root.addEventListener("dragover", (e) => {
      if (![MOVE_TYPE, DRAG_TYPE].some((type) => e.dataTransfer.types.includes(type))) return;
      e.preventDefault();
      this.showTarget(this.indexAt(e.clientY));
    });
    this.root.addEventListener("dragleave", (e) => { if (!this.root.contains(e.relatedTarget)) this.showTarget(-1); });
    this.root.addEventListener("dragend", () => this.showTarget(-1));
    this.root.addEventListener("drop", (e) => this.drop(e));
  }

  get items() { return [...this.root.querySelectorAll("li[data-id]")]; }

  /** `songs` : [{ id, title, isPinned }], dans l'ordre de passage. */
  show(songs, emptyText) {
    const { scrollTop } = this.root;
    if (songs.length) this.root.replaceChildren(...songs.map((song) => this.row(song)));
    else {
      const empty = document.createElement("li");
      empty.className = "songs-empty";
      empty.textContent = emptyText;
      this.root.replaceChildren(empty);
    }
    this.root.scrollTop = scrollTop;
  }

  /** Montre le son qu'on vient de placer en tête. */
  scrollToTop() { this.root.scrollTop = 0; }

  row({ id, title, isPinned }) {
    const item = document.createElement("li");
    const play = document.createElement("button");
    const remove = document.createElement("button");
    item.dataset.id = id;
    item.draggable = true;
    item.classList.toggle("is-pinned", isPinned);
    play.type = remove.type = "button";
    play.className = "song";
    play.textContent = play.title = title;
    remove.className = "row-action";
    remove.setAttribute("aria-label", `Retirer de la file : ${title}`);
    remove.append(icon("i-close"));
    item.append(play, remove);
    return item;
  }

  /** Rang où tomberait un son lâché à cette hauteur. */
  indexAt(y) {
    const { items } = this;
    const at = items.findIndex((item) => { const box = item.getBoundingClientRect(); return y < box.top + box.height / 2; });
    return at < 0 ? items.length : at;
  }

  showTarget(index) {
    const { items } = this;
    items.forEach((item, i) => {
      item.classList.toggle("is-before", i === index);
      item.classList.toggle("is-after", index === items.length && i === index - 1);
    });
  }

  drop(e) {
    const moved = e.dataTransfer.getData(MOVE_TYPE);
    const songs = e.dataTransfer.getData(DRAG_TYPE);
    this.showTarget(-1);
    if (!moved && !songs) return;
    e.preventDefault();
    this.onPlace(moved ? [moved] : JSON.parse(songs), this.indexAt(e.clientY));
  }

  press(e) {
    const { items } = this;
    const at = items.indexOf(e.target.closest("li"));
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (at < 0) return;
    const { id } = items[at].dataset;
    if (e.key === "Delete" || e.key === "Backspace") {
      this.onRemove(id);
      this.focus(Math.min(at, this.items.length - 1));
    } else if (step && e.altKey) {
      const to = Math.min(items.length - 1, Math.max(0, at + step));
      if (to !== at) this.onPlace([id], step > 0 ? to + 1 : to);
      this.focus(to);
    } else if (step) this.focus(at + step);
    else return;
    e.preventDefault();
  }

  focus(index) { this.items[index]?.querySelector(".song").focus(); }
}
