import { $, clamp } from "./dom.js";
import { ROOT_LABEL } from "./folder-list.js";

const MARGIN = 8;

/** Menu « Ranger » : le dossier d'un ou plusieurs sons. Il se ferme une fois les sons rangés. */
export class FilingMenu {
  constructor({ onMove, onClose }) {
    this.root = $("filing");
    this.title = $("filingTitle");
    this.folders = $("filingFolders");
    this.ids = [];
    this.root.addEventListener("toggle", (e) => { if (e.newState === "closed") onClose(this.ids); });
    this.folders.addEventListener("click", async (e) => {
      const choice = e.target.closest("button");
      if (choice && await onMove(this.ids, choice.dataset.folder)) this.root.hidePopover();
    });
  }

  get isOpen() { return this.root.matches(":popover-open"); }

  /** À côté de `anchor`, sans sortir de la fenêtre. */
  open(songs, folders, anchor) {
    this.ids = songs.map((s) => s.id);
    this.title.textContent = songs.length === 1 ? songs[0].title : `${songs.length} sons`;
    this.folders.replaceChildren(...folders.map((folder) => (
      this.choice(folder, songs.every((s) => s.folder === folder)))));
    this.root.showPopover();
    const { right, top } = anchor.getBoundingClientRect();
    const { width, height } = this.root.getBoundingClientRect();
    const within = (wanted, size, room) => `${clamp(wanted, MARGIN, Math.max(MARGIN, room - size - MARGIN))}px`;
    this.root.style.left = within(right + MARGIN, width, innerWidth);
    this.root.style.top = within(top, height, innerHeight);
    this.folders.querySelector("button:enabled")?.focus();
  }

  /** Ranger un son change son identifiant : `moved` associe l'ancien au nouveau. */
  renamed(moved) { this.ids = this.ids.map((id) => moved[id] ?? id); }

  /** Le dossier où les sons sont déjà est montré, mais ne se choisit pas. */
  choice(folder, isHere) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = button.title = folder || ROOT_LABEL;
    button.dataset.folder = folder;
    button.disabled = isHere;
    if (isHere) button.setAttribute("aria-current", "true");
    return button;
  }
}
