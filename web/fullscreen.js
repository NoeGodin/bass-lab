/** Sans mouvement de souris, le bouton et le curseur s'effacent. */
const IDLE_MS = 2000;

/**
 * Bouton qui étend `root` à toute la page, puis le réduit. Échap marche aussi. La fenêtre du navigateur ne change pas :
 * ses onglets restent visibles.
 */
export function bindFullscreen(root, button) {
  const icon = button.querySelector("use");
  let isFull = false;
  let idle = 0;
  const wake = () => {
    clearTimeout(idle);
    root.classList.remove("is-idle");
    if (isFull) idle = setTimeout(() => root.classList.add("is-idle"), IDLE_MS);
  };
  const setFull = (next) => {
    isFull = next;
    root.classList.toggle("is-full", isFull);
    // Le reste de la page est caché dessous : ni clavier ni lecteur d'écran ne doivent s'y perdre.
    for (const other of root.parentElement.children) if (other !== root) other.inert = isFull;
    icon.setAttribute("href", isFull ? "#i-shrink" : "#i-expand");
    button.setAttribute("aria-label", isFull ? "Réduire l'enceinte" : "Agrandir l'enceinte");
    wake();
  };
  button.addEventListener("click", (e) => {
    // À la souris, le bouton rend la barre d'espace à Lecture/Pause.
    if (e.detail > 0) button.blur();
    setFull(!isFull);
  });
  root.addEventListener("pointermove", wake);
  document.addEventListener("keydown", (e) => { if (isFull && e.key === "Escape") setFull(false); });
}
