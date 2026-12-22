import { $ } from "./dom.js";
import { DRAG_TYPE } from "./song-list.js";

const STORE = "bass-lab.folders";
const ROOT = "";
export const ROOT_LABEL = "Sans dossier";

function savedSelection() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    return Array.isArray(saved) ? saved : [];
  } catch { return []; }
}

/** Dossiers de la bibliothèque. On en écoute un, plusieurs, ou tout (aucun choisi). */
export class FolderList {
  constructor({ onSelect, onFile, onCreate }) {
    Object.assign(this, { onSelect, onFile, onCreate });
    this.root = $("folders");
    this.form = $("folderForm");
    this.actions = $("folderActions");
    this.name = $("folderName");
    this.newBtn = $("folderNew");
    this.fileBtn = $("folderFile");
    this.selected = new Set(savedSelection());
    this.filing = false;
    this.newBtn.addEventListener("click", () => { this.toggleForm(true); this.name.value = ""; this.name.focus(); });
    $("folderCancel").addEventListener("click", () => this.closeForm());
    this.form.addEventListener("keydown", (e) => { if (e.key === "Escape") this.closeForm(); });
    this.form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (await this.onCreate(this.name.value)) this.closeForm();
    });
  }

  /** Dossier où ranger un ajout : celui affiché s'il est seul, sinon la racine. */
  get target() { return this.selected.size === 1 ? [...this.selected][0] : ROOT; }

  includes(song) { return !this.selected.size || this.selected.has(song.folder); }

  show(folders, songs) {
    this.selected = new Set([...this.selected].filter((f) => f === ROOT || folders.includes(f)));
    const count = (folder) => songs.filter((s) => s.folder === folder).length;
    this.root.replaceChildren(
      this.row(null, "Tout", songs.length),
      this.row(ROOT, ROOT_LABEL, count(ROOT)),
      ...folders.map((folder) => this.row(folder, folder, count(folder))),
    );
    this.refresh();
  }

  row(folder, label, count) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    const part = (className, text) => {
      const span = document.createElement("span");
      span.className = className;
      span.textContent = text;
      return span;
    };
    button.type = "button";
    button.title = label;
    button.folder = folder;
    button.append(part("lamp", ""), part("folder-name", label), part("folder-count", String(count)));
    button.addEventListener("click", () => {
      if (this.filing) this.onFile(null, folder);
      else this.toggle(folder);
    });
    if (folder !== null) this.acceptDrop(button, folder);
    item.append(button);
    return item;
  }

  acceptDrop(button, folder) {
    button.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      button.classList.add("is-target");
    });
    button.addEventListener("dragleave", () => button.classList.remove("is-target"));
    button.addEventListener("drop", (e) => {
      button.classList.remove("is-target");
      const songs = e.dataTransfer.getData(DRAG_TYPE);
      if (!songs) return;
      e.preventDefault();
      this.onFile(JSON.parse(songs), folder);
    });
  }

  toggle(folder) {
    if (folder === null) this.selected = new Set();
    else if (!this.selected.delete(folder)) this.selected.add(folder);
    localStorage.setItem(STORE, JSON.stringify([...this.selected]));
    this.refresh();
    this.onSelect();
  }

  setFiling(on) {
    this.filing = on;
    this.fileBtn.setAttribute("aria-pressed", String(on));
    this.root.classList.toggle("is-filing", on);
    this.refresh();
  }

  refresh() {
    for (const button of this.root.querySelectorAll("button")) {
      const { folder } = button;
      const isOn = folder === null ? !this.selected.size : this.selected.has(folder);
      button.setAttribute("aria-pressed", String(isOn));
      button.disabled = this.filing && folder === null;
    }
  }

  closeForm() {
    this.toggleForm(false);
    this.newBtn.focus();
  }

  toggleForm(open) {
    this.form.hidden = !open;
    this.actions.hidden = open;
  }
}
