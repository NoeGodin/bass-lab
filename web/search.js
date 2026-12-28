/** Sans accents ni majuscules : « celine » trouve « Céline ». */
const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Test d'un titre : il contient tous les mots cherchés, dans n'importe quel ordre. */
export function matcher(query) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return (title) => {
    const text = plain(title);
    return words.every((word) => text.includes(word));
  };
}
