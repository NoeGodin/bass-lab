function shuffled(items, random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Ordre de lecture. En aléatoire, chaque son passe une fois avant qu'un autre revienne. */
export class Queue {
  constructor(random = Math.random) {
    this.random = random;
    this.upcoming = [];
    this.history = [];
  }

  next(ids, current, shuffle) {
    if (current !== null) this.history = [...this.history, current];
    if (!ids.length) return current;
    if (!shuffle) return ids[(ids.indexOf(current) + 1) % ids.length];
    const others = ids.filter((id) => id !== current);
    if (!others.length) return current;
    const left = this.upcoming.filter((id) => others.includes(id));
    const [id, ...rest] = left.length ? left : shuffled(others, this.random);
    this.upcoming = rest;
    return id;
  }

  previous(ids, current, shuffle) {
    if (!ids.length) return current;
    if (!shuffle) return ids.at(Math.max(ids.indexOf(current), 0) - 1);
    const known = this.history.filter((id) => ids.includes(id));
    this.history = known.slice(0, -1);
    return known.at(-1) ?? current;
  }

  /** Le son choisi à la main ne doit pas ressortir dans le tour en cours. */
  picked(id, previousId) {
    this.upcoming = this.upcoming.filter((other) => other !== id);
    if (previousId !== null && previousId !== id) this.history = [...this.history, previousId];
  }

  reset() {
    this.upcoming = [];
    this.history = [];
  }
}
