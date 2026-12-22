import { $, api, postJson } from "./dom.js";

const DELETE_ARM_MS = 3000;
const NOTE_MS = 5000;
const OUTDATED = "Serveur pas à jour : dans le terminal, Ctrl+C puis python3 app.py";
const same = (preset, now) => Object.keys(now).every((field) => preset[field] === now[field]);

/** Rangée de touches à enclenchement : celle du preset en cours reste enfoncée. */
export class PresetBar {
  constructor({ read, apply }) {
    Object.assign(this, { read, apply });
    this.presets = [];
    this.chosen = null;
    this.armTimer = 0;
    this.noteTimer = 0;
    this.note = $("presetNote");
    this.keys = $("presetKeys");
    this.actions = $("presetActions");
    this.form = $("presetForm");
    this.name = $("presetName");
    this.deleteBtn = $("presetDelete");
    this.newBtn = $("presetNew");
    this.saveBtn = $("presetSave");
    this.newBtn.addEventListener("click", () => this.openForm());
    this.deleteBtn.addEventListener("click", () => this.askDelete());
    $("presetCancel").addEventListener("click", () => this.closeForm());
    this.name.addEventListener("input", () => this.labelSave());
    this.form.addEventListener("submit", (e) => { e.preventDefault(); this.save(); });
    this.form.addEventListener("keydown", (e) => { if (e.key === "Escape") this.closeForm(); });
  }

  async load() {
    try { this.show(await api("/api/presets")); } catch (e) { this.fail("Presets indisponibles", e); }
  }

  /** Message affiché dans la rangée des presets, là où l'action a eu lieu. */
  tell(text, kind) {
    clearTimeout(this.noteTimer);
    this.note.textContent = text;
    this.note.className = `preset-note ${kind}`;
    if (kind === "ok") this.noteTimer = setTimeout(() => { this.note.textContent = ""; }, NOTE_MS);
  }

  fail(what, e) { this.tell(e.status === 404 ? OUTDATED : `${what} : ${e.message}`, "err"); }

  show(presets) {
    this.presets = presets;
    this.keys.dataset.empty = presets.length ? "" : "Aucun preset. Règle les boutons, puis Nouveau preset.";
    this.keys.replaceChildren(...presets.map((preset) => {
      const key = document.createElement("button");
      const label = document.createElement("span");
      key.type = "button";
      key.className = "key preset-key";
      key.title = preset.name;
      key.dataset.name = preset.name;
      label.textContent = preset.name;
      key.append(label);
      key.addEventListener("click", () => {
        this.chosen = preset.name;
        this.apply(preset);
        this.refresh();
      });
      return key;
    }));
    this.refresh();
  }

  /** À rappeler à chaque réglage : le preset reste enclenché seulement s'il correspond encore. */
  refresh() {
    const now = this.read();
    const matching = this.presets.filter((p) => same(p, now));
    const active = matching.find((p) => p.name === this.chosen) ?? matching[0] ?? null;
    if (active) this.chosen = active.name;
    for (const key of this.keys.children) {
      const isActive = key.dataset.name === active?.name;
      key.setAttribute("aria-pressed", String(isActive));
      key.classList.toggle("is-edited", !isActive && key.dataset.name === this.chosen);
    }
    this.active = active;
    this.deleteBtn.disabled = !active;
    this.disarm();
  }

  openForm() {
    this.toggleForm(true);
    this.name.value = this.active ? "" : this.chosen ?? "";
    this.labelSave();
    this.name.focus();
    this.name.select();
  }

  closeForm() {
    this.toggleForm(false);
    this.newBtn.focus();
  }

  toggleForm(open) {
    this.form.hidden = !open;
    this.actions.hidden = open;
    this.keys.hidden = open;
  }

  labelSave() {
    const name = this.name.value.trim();
    this.saveBtn.textContent = this.presets.some((p) => p.name === name) ? "Remplacer" : "Enregistrer";
  }

  async save() {
    const name = this.name.value.trim();
    this.saveBtn.disabled = true;
    try {
      const presets = await postJson("/api/presets/save", { name, ...this.read() });
      this.chosen = name;
      this.show(presets);
      this.closeForm();
      this.keys.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      this.tell(`« ${name} » enregistré`, "ok");
    } catch (e) { this.fail("Preset non enregistré", e); }
    finally { this.saveBtn.disabled = false; }
  }

  askDelete() {
    if (this.armTimer) { this.remove(this.active.name); return; }
    this.deleteBtn.textContent = "Confirmer ?";
    this.deleteBtn.classList.add("is-armed");
    this.armTimer = setTimeout(() => this.disarm(), DELETE_ARM_MS);
  }

  disarm() {
    clearTimeout(this.armTimer);
    this.armTimer = 0;
    this.deleteBtn.textContent = "Supprimer";
    this.deleteBtn.classList.remove("is-armed");
  }

  async remove(name) {
    this.disarm();
    try {
      const presets = await postJson("/api/presets/delete", { name });
      this.chosen = null;
      this.show(presets);
      this.tell(`« ${name} » supprimé`, "ok");
    } catch (e) { this.fail("Suppression impossible", e); }
  }
}
