const SVG_NS = "http://www.w3.org/2000/svg";

export const $ = (id) => document.getElementById(id);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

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

export async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { ...(opts.headers || {}), "X-Bass-Lab": "1" } });
  const body = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!body.ok) throw Object.assign(new Error(body.error || `HTTP ${res.status}`), { status: res.status });
  return body.data;
}

export const postJson = (path, data) => api(path, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
});
