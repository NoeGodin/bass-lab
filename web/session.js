const STORE = "bass-lab.session";

/** Où on en était : gardé au rechargement de la page, oublié quand on ferme l'onglet ou le navigateur. */
export function loadSession(storage = sessionStorage) {
  try {
    const { songId = null, position = 0, queue = null } = JSON.parse(storage.getItem(STORE)) ?? {};
    return { songId, position: Number.isFinite(position) ? Math.max(0, position) : 0, queue };
  } catch { return { songId: null, position: 0, queue: null }; }
}

export const saveSession = (session, storage = sessionStorage) => storage.setItem(STORE, JSON.stringify(session));
