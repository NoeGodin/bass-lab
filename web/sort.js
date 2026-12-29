const byTitle = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

const ORDERS = {
  added: (a, b) => b.added - a.added,
  title: (a, b) => byTitle.compare(a.title, b.title),
};
const DEFAULT_ORDER = "added";

/** Ordre demandé s'il existe, sinon celui de départ : le dernier son ajouté en premier. */
export const validOrder = (order) => (Object.hasOwn(ORDERS, order ?? "") ? order : DEFAULT_ORDER);

export const sortSongs = (songs, order) => [...songs].sort(ORDERS[validOrder(order)]);
