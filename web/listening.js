const STORE = "bass-lab.listening";
/** Une écoute compte après ce temps, ou la moitié du son s'il est plus court. */
const COUNTS_AFTER_S = 30;
const SAVE_EVERY_S = 5;

const isCount = (value) => Number.isFinite(value) && value >= 0;

/** Nombre d'écoutes de chaque son et temps total passé à écouter, gardés jusqu'à la fermeture du navigateur. */
export class Listening {
  constructor(storage = sessionStorage) {
    this.storage = storage;
    Object.assign(this, { ...this.saved(), unsaved: 0 });
  }

  saved() {
    try {
      const { seconds, plays, heard } = JSON.parse(this.storage.getItem(STORE)) ?? {};
      return {
        seconds: isCount(seconds) ? seconds : 0,
        heard: isCount(heard) ? heard : 0,
        plays: Object.fromEntries(Object.entries(plays ?? {}).filter(([, count]) => isCount(count))),
      };
    } catch { return { seconds: 0, plays: {}, heard: 0 }; }
  }

  playsOf(id) { return Object.hasOwn(this.plays, id) ? this.plays[id] : 0; }

  /** Un son repart du début : son écoute pourra compter de nouveau. */
  restart() { this.heard = 0; }

  /** `seconds` de plus passées sur un son qui en dure `length`. */
  add(id, seconds, length) {
    const needed = Math.min(COUNTS_AFTER_S, length / 2);
    const before = this.heard;
    this.heard += seconds;
    this.seconds += seconds;
    this.unsaved += seconds;
    const isCounted = before < needed && this.heard >= needed;
    if (isCounted) this.plays = { ...this.plays, [id]: this.playsOf(id) + 1 };
    if (isCounted || this.unsaved >= SAVE_EVERY_S) this.save();
  }

  /** Ranger un son change son identifiant : `moved` associe l'ancien au nouveau. */
  renamed(moved) {
    this.plays = Object.fromEntries(Object.entries(this.plays).map(([id, count]) => [moved[id] ?? id, count]));
    this.save();
  }

  save() {
    this.unsaved = 0;
    this.storage.setItem(STORE, JSON.stringify({ seconds: this.seconds, plays: this.plays, heard: this.heard }));
  }
}
