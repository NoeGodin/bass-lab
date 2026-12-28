/**
 * Géométrie de l'enceinte : un nuage de points. Chaque point porte sa normale (nx, ny, nz), sa couleur (`paint`),
 * son éclat (`gloss`), la course de membrane qu'il suit (`travel`), un seuil de voyant (`led`, 0 = aucun)
 * la part de lueur rouge qu'il prend quand la basse pousse (`heat`)
 * et celle d'éclat blanc qu'il prend sur les aigus (`spark`, tweeter seul).
 */
export const BOX = { x: 0.66, y: 1, z: 0.52 };
export const FLOOR_Y = -1.07;

const STEP = 0.0128;
const EDGE = 0.028;
/** Course de la membrane : sous 0.09, le cône ne sort jamais du panneau. */
const TRAVEL = 0.085;
/** Bords du cône et du cache-poussière, en fraction du rayon. */
const CONE_T = 0.82;
const CAP_T = 0.3;
const SURROUND = 0.035;
const RIM = 0.055;
const RIB = 0.052;
const BOLTS = 8;
const LED = { x: 0.5, halfWidth: 0.045, bottom: 0.4, step: 0.075, count: 7, fill: 0.62 };

const PAINT = {
  wood: [0.86, 0.42, 0.16], grain: [0.5, 0.21, 0.07], edge: [1, 0.72, 0.36], front: [0.5, 0.36, 0.25],
  metal: [1, 0.92, 0.8], bolt: [0.22, 0.17, 0.13], rubber: [0.27, 0.21, 0.18], cone: [1, 0.74, 0.38],
  rib: [0.66, 0.42, 0.17], cap: [1, 0.86, 0.6], hole: [0.07, 0.05, 0.04], fin: [0.62, 0.58, 0.55],
  plus: [1, 0.2, 0.14], minus: [0.35, 0.35, 0.4],
};
export const LED_PAINT = { low: [0.25, 1, 0.4], mid: [1, 0.72, 0.12], high: [1, 0.16, 0.1] };

/** Haut-parleurs : `side` 1 = face avant, -1 = radiateur passif au dos. */
const DRIVERS = [
  { side: 1, y: -0.2, r: 0.5, depth: 0.3, travel: 1, heat: 1, spark: 0 },
  { side: 1, y: 0.65, r: 0.2, depth: 0.09, travel: 0, heat: 0, spark: 1 },
  { side: -1, y: 0.32, r: 0.5, depth: 0.16, travel: -0.55, heat: 0.6, spark: 0 },
];

const inBox = (u, v, halfU, halfV) => Math.abs(u) < halfU && Math.abs(v) < halfV;
const isScrew = (x, y) => Math.hypot(Math.abs(x) - 0.58, Math.abs(y) - 0.92) < 0.032;
const matte = (paint) => ({ paint, gloss: 0 });

function ledAt(x, y) {
  if (Math.abs(Math.abs(x) - LED.x) > LED.halfWidth) return 0;
  const at = (y - LED.bottom) / LED.step;
  const slot = Math.floor(at);
  return slot >= 0 && slot < LED.count && at - slot < LED.fill ? (slot + 1) / (LED.count + 1) : 0;
}

/** Deux évents bass-reflex cerclés de métal, plaque de marque entre les deux, vis aux coins. */
function frontLook(x, y) {
  if (isScrew(x, y)) return { paint: PAINT.metal, gloss: 0.6 };
  const port = Math.hypot(Math.abs(x) - 0.38, y + 0.86);
  if (port < 0.075) return matte(PAINT.hole);
  if (port < 0.105) return { paint: PAINT.metal, gloss: 0.5 };
  if (inBox(x, y + 0.87, 0.17, 0.03)) return { paint: PAINT.metal, gloss: 0.8 };
  return matte(PAINT.front);
}

/** Bornier rouge et noir dans son cadre, entouré d'ailettes de refroidissement. */
function backLook(x, y) {
  if (isScrew(x, y)) return { paint: PAINT.metal, gloss: 0.6 };
  if (Math.hypot(Math.abs(x) - 0.1, y + 0.6) < 0.05) return { paint: x < 0 ? PAINT.plus : PAINT.minus, gloss: 0.7 };
  if (inBox(x, y + 0.6, 0.22, 0.12)) return matte(PAINT.hole);
  if (inBox(x, y + 0.6, 0.25, 0.15)) return { paint: PAINT.metal, gloss: 0.4 };
  if (inBox(x, y + 0.6, 0.52, 0.27)) return Math.floor((x + 1) / 0.045) % 2 ? { paint: PAINT.fin, gloss: 0.3 } : matte(PAINT.hole);
  return matte(PAINT.front);
}

/** Veines du bois : des lignes qui ondulent et se resserrent autour d'un nœud. */
function woodLook(z, y) {
  const knot = 0.9 * Math.exp(-((z - 0.12) ** 2 * 22 + (y - 0.25) ** 2 * 9));
  const vein = Math.sin(z * 44 + Math.sin(y * 3.1) * 2.2 + knot * 9) + 0.35 * Math.sin(z * 97 + y * 5);
  return { paint: vein > 0.5 ? PAINT.grain : PAINT.wood, gloss: 0.15 };
}

/** Poignée creusée dans le bois du dessus. */
function topLook(x, z) {
  if (inBox(x, z, 0.24, 0.07)) return matte(PAINT.hole);
  if (inBox(x, z, 0.27, 0.1)) return { paint: PAINT.metal, gloss: 0.5 };
  return woodLook(z, x);
}

function grid(halfU, halfV, lookAt, add) {
  const nu = Math.ceil((2 * halfU) / STEP);
  const nv = Math.ceil((2 * halfV) / STEP);
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      const u = -halfU + (2 * halfU * i) / nu;
      const v = -halfV + (2 * halfV * j) / nv;
      const isEdge = halfU - Math.abs(u) < EDGE || halfV - Math.abs(v) < EDGE;
      add(u, v, isEdge ? { paint: PAINT.edge, gloss: 0.4 } : lookAt(u, v));
    }
  }
}

/** Profil d'un haut-parleur à la distance `t` du centre (0 à 1) : creux, pente et matière. */
function profile(t, rho, r, depth) {
  if (t > CONE_T) {
    const s = (t - CONE_T) / (1 - CONE_T);
    const slope = (SURROUND * Math.PI * Math.cos(Math.PI * s)) / ((1 - CONE_T) * r);
    return { inset: -SURROUND * Math.sin(Math.PI * s), slope, paint: PAINT.rubber, gloss: 0.35 };
  }
  if (t < CAP_T) {
    const bulge = 1 - (t / CAP_T) ** 2;
    return { inset: depth * (CONE_T - CAP_T - 0.35 * bulge), slope: -2.6 * t, paint: PAINT.cap, gloss: 0.9 };
  }
  const isRib = Math.floor(rho / RIB) % 2 === 1;
  return { inset: depth * (CONE_T - t), slope: depth / r, paint: isRib ? PAINT.rib : PAINT.cone, gloss: 0.2 };
}

function driverPoints({ side, y, r, depth, travel, heat, spark }) {
  const points = [];
  const rings = Math.ceil(r / STEP);
  for (let i = 0; i <= rings; i++) {
    const rho = (r * i) / rings;
    const t = rho / r;
    const { inset, slope, paint, gloss } = profile(t, rho, r, depth);
    const len = Math.hypot(slope, 1);
    const count = Math.max(1, Math.ceil((2 * Math.PI * rho) / STEP));
    const follow = t > CONE_T ? 0 : Math.min(1, (CONE_T - t) / CAP_T);
    for (let k = 0; k < count; k++) {
      const a = (2 * Math.PI * k) / count;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      points.push({
        x: rho * c, y: y + rho * s, z: side * (BOX.z - inset),
        nx: (-slope * c) / len, ny: (-slope * s) / len, nz: side / len, paint, gloss, led: 0,
        moves: travel !== 0 || t > CONE_T, travel: travel * TRAVEL * follow, heat: heat * (1 - 0.6 * t), spark,
      });
    }
  }
  return points;
}

/** Saladier : anneau de métal boulonné autour d'un haut-parleur. */
function rimLook(x, y, driver) {
  const a = Math.atan2(y - driver.y, x);
  const turn = (a / (2 * Math.PI)) * BOLTS;
  const isBolt = driver.r > 0.3 && Math.abs(turn - Math.round(turn)) < 0.055;
  return isBolt ? matte(PAINT.bolt) : { paint: PAINT.metal, gloss: 0.5 };
}

function facePoints(side, lookAt) {
  const points = [];
  const drivers = DRIVERS.filter((d) => d.side === side);
  const gapTo = (d, x, y) => Math.hypot(x, y - d.y) - d.r;
  grid(BOX.x, BOX.y, lookAt, (x, y, look) => {
    const nearest = drivers.reduce((a, b) => (gapTo(a, x, y) < gapTo(b, x, y) ? a : b));
    const gap = gapTo(nearest, x, y);
    if (gap < 0) return;
    const led = side === 1 && gap > RIM ? ledAt(x, y) : 0;
    points.push({ x, y, z: side * BOX.z, nx: 0, ny: 0, nz: side, moves: false, travel: 0, heat: 0, led,
      ...(gap < RIM ? rimLook(x, y, nearest) : look) });
  });
  return points;
}

/** Quatre pieds en caoutchouc : seules leurs faces visibles comptent. */
function footPoints() {
  const points = [];
  const height = -BOX.y - FLOOR_Y;
  const radius = 0.09;
  const around = Math.ceil((2 * Math.PI * radius) / STEP);
  for (const cx of [-0.5, 0.5]) {
    for (const cz of [-0.36, 0.36]) {
      for (let i = 0; i < around; i++) {
        const [c, s] = [Math.cos((2 * Math.PI * i) / around), Math.sin((2 * Math.PI * i) / around)];
        for (let h = 0; h <= height; h += STEP) {
          points.push({ x: cx + radius * c, y: -BOX.y - h, z: cz + radius * s, nx: c, ny: 0, nz: s,
            ...matte(PAINT.rubber), moves: false, travel: 0, heat: 0, led: 0 });
        }
      }
    }
  }
  return points;
}

function buildSpeaker() {
  const box = [];
  const panel = (x, y, z, nx, ny, look) => box.push({ x, y, z, nx, ny, nz: 0, ...look, moves: false, travel: 0, heat: 0, led: 0 });
  for (const side of [-1, 1]) {
    grid(BOX.z, BOX.y, woodLook, (z, y, look) => panel(side * BOX.x, y, z, side, 0, look));
    grid(BOX.x, BOX.z, topLook, (x, z, look) => panel(x, side * BOX.y, z, 0, side, look));
  }
  return [...facePoints(1, frontLook), ...facePoints(-1, backLook), ...box, ...footPoints(), ...DRIVERS.flatMap(driverPoints)];
}

export const SPEAKER = buildSpeaker();
