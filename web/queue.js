/** Longueur de la file affichée. */
const AHEAD = 20;

/**
 * Ordre de lecture, prévu d'avance. La file `plan` commence par les sons placés à la main (`isPinned`), puis se complète
 * seule : dans l'ordre de la sélection, ou au hasard. En aléatoire, un son déjà entendu ne revient qu'une fois toute
 * la sélection passée.
 */
export class Queue {
  constructor(random = Math.random) {
    this.random = random;
    this.heard = new Set();
    this.history = [];
    this.plan = [];
    /** Sons retirés ou avancés à la main : l'ordre de la sélection les saute une fois. */
    this.skipped = new Set();
    /** Son joué hors de l'ordre, et celui d'où reprendre ensuite. */
    this.detour = null;
    this.shuffle = false;
    /** Sélection du dernier tirage ; `null` après un rechargement : la file reprise reste telle quelle. */
    this.drawnFrom = null;
  }

  /** Vaut pour toute la session, quels que soient le mode de lecture et les dossiers choisis. */
  markHeard(id) {
    this.heard = new Set([...this.heard, id]);
  }

  /** Prochains sons : [{ id, isPinned }]. Vide en fin de tour aléatoire : le tour suivant se tire au dernier moment. */
  upcoming(ids, current, shuffle) {
    // Sélection élargie : on retire tout au sort, sinon les nouveaux sons attendraient la fin de la file déjà tirée.
    const isWider = this.drawnFrom !== null && ids.some((id) => !this.drawnFrom.has(id));
    const keepsDraw = shuffle && this.shuffle && !isWider;
    this.shuffle = shuffle;
    this.drawnFrom = new Set(ids);
    this.plan = this.plan.filter(({ id, isPinned }) => id !== current && (isPinned || (keepsDraw && ids.includes(id))));
    const added = shuffle ? this.draw(ids, current) : this.follow(ids, current);
    this.plan = [...this.plan, ...added];
    return this.plan;
  }

  draw(ids, current) {
    const planned = new Set(this.plan.map(({ id }) => id));
    let pool = ids.filter((id) => id !== current && !this.heard.has(id) && !planned.has(id));
    const drawn = [];
    while (pool.length && this.plan.length + drawn.length < AHEAD) {
      const id = pool[Math.floor(this.random() * pool.length)];
      pool = pool.filter((other) => other !== id);
      drawn.push({ id, isPinned: false, passed: [] });
    }
    return drawn;
  }

  follow(ids, current) {
    const start = ids.indexOf(this.cursor(current));
    const planned = new Set(this.plan.map(({ id }) => id));
    const followed = [];
    let passed = [];
    for (let step = 1; step <= ids.length && this.plan.length + followed.length < AHEAD; step++) {
      const id = ids[(start + step) % ids.length];
      if (this.skipped.has(id)) passed = [...passed, id];
      else if (id !== current && !planned.has(id)) {
        followed.push({ id, isPinned: false, passed });
        passed = [];
      }
    }
    return followed;
  }

  /** Point de la sélection d'où l'ordre continue : le son en cours, sauf s'il a été placé à la main. */
  cursor(current) { return this.detour?.id === current ? this.detour.back : current; }

  /** `index` : rang choisi dans la file ; ceux d'avant sont sautés. */
  next(ids, current, shuffle, index = 0) {
    const cursor = this.cursor(current);
    if (current !== null) {
      this.history = [...this.history, current];
      this.markHeard(current);
    }
    let plan = this.upcoming(ids, current, shuffle);
    if (!plan.length) {
      this.heard = new Set([...this.heard].filter((id) => !ids.includes(id)));
      this.skipped = new Set();
      plan = this.upcoming(ids, current, shuffle);
    }
    const chosen = plan[index];
    if (!chosen) return current;
    const passed = plan.slice(0, index + 1).flatMap((entry) => entry.passed);
    this.skipped = new Set([...this.skipped].filter((id) => !passed.includes(id)));
    this.plan = plan.slice(index + 1);
    this.detour = chosen.isPinned ? { id: chosen.id, back: cursor } : null;
    return chosen.id;
  }

  previous(ids, current, shuffle) {
    if (!ids.length) return current;
    const cursor = this.cursor(current);
    this.detour = null;
    if (!shuffle) return ids.at(Math.max(ids.indexOf(cursor), 0) - (cursor === current ? 1 : 0));
    const known = this.history.filter((id) => ids.includes(id));
    this.history = known.slice(0, -1);
    return known.at(-1) ?? current;
  }

  /** Son choisi à la main : « précédent » doit pouvoir revenir à celui qu'il remplace. */
  picked(id, previousId) {
    this.detour = null;
    if (previousId !== null && previousId !== id) this.history = [...this.history, previousId];
  }

  /** Place des sons à ce rang de la file : en tête par défaut, donc joués juste après le son en cours. */
  add(ids, index = 0) {
    const before = this.plan.slice(0, index).filter(({ id }) => !ids.includes(id));
    const after = this.plan.slice(index).filter(({ id }) => !ids.includes(id));
    const pin = ({ id }) => ({ id, isPinned: true, passed: [] });
    const moved = [...this.plan.slice(0, index), ...this.plan.filter(({ id }) => ids.includes(id))].map(({ id }) => id);
    this.skipped = new Set([...this.skipped, ...moved.filter((id) => this.isAutomatic(id))]);
    this.plan = [...before.map(pin), ...ids.map((id) => pin({ id })), ...after];
  }

  isAutomatic(id) { return this.plan.some((entry) => entry.id === id && !entry.isPinned); }

  remove(id) {
    if (this.shuffle) this.markHeard(id);
    else if (this.isAutomatic(id)) this.skipped = new Set([...this.skipped, id]);
    this.plan = this.plan.filter((entry) => entry.id !== id);
  }

  /** Tout ce qu'il faut pour reprendre la file après un rechargement (voir `restore`). */
  snapshot() {
    const { heard, history, plan, skipped, detour, shuffle } = this;
    return { heard: [...heard], history, plan, skipped: [...skipped], detour, shuffle };
  }

  restore({ heard, history, plan, skipped, detour, shuffle }) {
    Object.assign(this, { heard: new Set(heard), history, plan, skipped: new Set(skipped), detour, shuffle });
  }

  /** Oublie les sons qui ne sont plus dans la bibliothèque. */
  keepOnly(ids) {
    const known = new Set(ids);
    this.plan = this.plan.filter(({ id }) => known.has(id));
  }

  /** Ranger un son change son identifiant : `moved` associe l'ancien au nouveau. */
  renamed(moved) {
    const rename = (id) => moved[id] ?? id;
    this.heard = new Set([...this.heard].map(rename));
    this.skipped = new Set([...this.skipped].map(rename));
    this.history = this.history.map(rename);
    this.drawnFrom = this.drawnFrom && new Set([...this.drawnFrom].map(rename));
    this.plan = this.plan.map((entry) => ({ ...entry, id: rename(entry.id), passed: entry.passed.map(rename) }));
    this.detour = this.detour && { id: rename(this.detour.id), back: rename(this.detour.back) };
  }
}
