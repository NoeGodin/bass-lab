/** Ordre de lecture. En aléatoire, un son déjà entendu ne revient qu'une fois toute la sélection passée. */
export class Queue {
  constructor(random = Math.random) {
    this.random = random;
    this.heard = new Set();
    this.history = [];
  }

  /** Vaut pour toute la session, quels que soient le mode de lecture et les dossiers choisis. */
  markHeard(id) {
    this.heard = new Set([...this.heard, id]);
  }

  next(ids, current, shuffle) {
    if (current !== null) {
      this.history = [...this.history, current];
      this.markHeard(current);
    }
    if (!ids.length) return current;
    if (!shuffle) return ids[(ids.indexOf(current) + 1) % ids.length];
    const others = ids.filter((id) => id !== current);
    if (!others.length) return current;
    const fresh = others.filter((id) => !this.heard.has(id));
    if (!fresh.length) this.heard = new Set([...this.heard].filter((id) => !ids.includes(id)));
    const pool = fresh.length ? fresh : others;
    return pool[Math.floor(this.random() * pool.length)];
  }

  previous(ids, current, shuffle) {
    if (!ids.length) return current;
    if (!shuffle) return ids.at(Math.max(ids.indexOf(current), 0) - 1);
    const known = this.history.filter((id) => ids.includes(id));
    this.history = known.slice(0, -1);
    return known.at(-1) ?? current;
  }

  /** Son choisi à la main : « précédent » doit pouvoir revenir à celui qu'il remplace. */
  picked(id, previousId) {
    if (previousId !== null && previousId !== id) this.history = [...this.history, previousId];
  }

  /** Ranger un son change son identifiant : `moved` associe l'ancien au nouveau. */
  renamed(moved) {
    const rename = (id) => moved[id] ?? id;
    this.heard = new Set([...this.heard].map(rename));
    this.history = this.history.map(rename);
  }
}
