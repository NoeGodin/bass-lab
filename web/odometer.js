/** Chiffres d'un compteur à `length` rouleaux ; au-delà, il repart à zéro comme un vrai. */
export const digitsOf = (value, length) => [...String(Math.floor(value) % 10 ** length).padStart(length, "0")].map(Number);

/** Compteur mécanique : un rouleau de 0 à 9 par chiffre, qui tourne jusqu'au bon. */
export class Odometer {
  constructor(root) {
    this.root = root;
    this.length = Number(root.dataset.digits);
    this.shown = -1;
    this.reels = Array.from({ length: this.length }, () => {
      const wheel = document.createElement("span");
      const reel = document.createElement("span");
      wheel.className = "wheel";
      reel.className = "reel";
      // Un second 0 après le 9 : le passage à la dizaine continue de monter.
      reel.append(...[..."01234567890"].map((digit) => {
        const face = document.createElement("span");
        face.textContent = digit;
        return face;
      }));
      reel.addEventListener("transitionend", () => { if (reel.at === 10) this.place(reel, 0, false); });
      wheel.append(reel);
      root.append(wheel);
      this.place(reel, 0, false);
      return reel;
    });
  }

  show(value) {
    if (value === this.shown) return;
    const isNext = value === this.shown + 1;
    this.shown = value;
    digitsOf(value, this.length).forEach((digit, i) => {
      const reel = this.reels[i];
      if (digit !== reel.at % 10) this.place(reel, isNext && digit === 0 ? 10 : digit, true);
    });
  }

  place(reel, at, isTurning) {
    reel.at = at;
    reel.classList.toggle("is-turning", isTurning);
    reel.style.transform = `translateY(${(-at * 100) / 11}%)`;
  }
}
