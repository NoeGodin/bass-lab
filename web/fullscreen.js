/** Sans mouvement de souris, le bouton et le curseur s'effacent. */
const IDLE_MS = 2000;

/** Bouton qui met `root` en plein écran, puis l'en sort. Échap marche aussi. */
export function bindFullscreen(root, button, onError) {
  const icon = button.querySelector("use");
  let idle = 0;
  const wake = () => {
    clearTimeout(idle);
    root.classList.remove("is-idle");
    if (document.fullscreenElement === root) idle = setTimeout(() => root.classList.add("is-idle"), IDLE_MS);
  };
  button.hidden = !document.fullscreenEnabled;
  button.addEventListener("click", (e) => {
    // À la souris, le bouton rend la barre d'espace à Lecture/Pause.
    if (e.detail > 0) button.blur();
    const change = document.fullscreenElement === root ? document.exitFullscreen() : root.requestFullscreen();
    change.catch(onError);
  });
  root.addEventListener("pointermove", wake);
  root.addEventListener("fullscreenchange", () => {
    const isFull = document.fullscreenElement === root;
    icon.setAttribute("href", isFull ? "#i-shrink" : "#i-expand");
    button.setAttribute("aria-label", isFull ? "Quitter le plein écran" : "Enceinte en plein écran");
    wake();
  });
}
