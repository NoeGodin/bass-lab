const SVG_NS = "http://www.w3.org/2000/svg";

export const $ = (id) => document.getElementById(id);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** N'écrit que ce qui change : réécrire le même texte à chaque image relance la mise en page. */
export function setText(el, text) { if (el.textContent !== text) el.textContent = text; }

/** Cet élément se sert lui-même de la barre d'espace. Une ligne de son la laisse à Lecture/Pause, sauf si on coche des sons. */
export const usesSpace = (el) => el.closest("button:not(.song), .song[aria-pressed], input:not([type=range])") !== null;

/** « Artiste - Titre » séparés ; `artist` vide quand le nom du fichier n'en dit rien. */
export function splitTitle(name) {
  const at = name.indexOf(" - ");
  return at > 0 ? { artist: name.slice(0, at).trim(), title: name.slice(at + 3).trim() } : { artist: "", title: name };
}

/** Niveau efficace de plusieurs canaux : moyenne des énergies, deux canaux en opposition ne s'annulent pas. */
export function rms(channels) {
  let sum = 0;
  let count = 0;
  for (const samples of channels) {
    for (const s of samples) sum += s * s;
    count += samples.length;
  }
  return Math.sqrt(sum / count);
}

export const polar = (cx, cy, r, deg) => {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
};

export function svgEl(tag, attrs, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Icône du jeu dessiné dans index.html. */
export function icon(id) {
  const svg = svgEl("svg", { "aria-hidden": "true" });
  svg.append(svgEl("use", { href: `#${id}` }));
  return svg;
}

export async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { ...(opts.headers || {}), "X-Bass-Lab": "1" } });
  const body = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!body.ok) throw Object.assign(new Error(body.error || `HTTP ${res.status}`), { status: res.status });
  return body.data;
}

export const postJson = (path, data) => api(path, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});

/** Accorde les pixels d'un canvas à sa taille affichée, écran Retina compris. */
export function fitCanvas(canvas) {
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio));
  canvas.height = Math.max(1, Math.round(canvas.clientHeight * devicePixelRatio));
}
