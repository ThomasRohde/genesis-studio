/**
 * Four surfaces that are one sheet of side × side pieces, bent along its two directions or not:
 *   0 sheet, 1 cylinder (the rows close), 2 torus (the columns close too), 3 sun (the rows open again), 4 sheet.
 * Bending does not stretch: neighbours in a row always keep their distance. Neighbouring rows are one spacing apart at the
 * innermost line and further apart elsewhere. So the pieces are rigid and never touch on the way.
 */
export interface Place { x: number; y: number; z: number; /** Along the row. */ ax: number; ay: number; az: number; /** Out of the surface. */ nx: number; ny: number; nz: number }
export interface Bend {
  readonly side: number; readonly spacing: number;
  /** Height of the middle of the sheet, of the ring's centre and of the open sun. */
  readonly sheetHeight: number; readonly ringHeight: number; readonly sunHeight: number;
  /** Share of a leg by which the last row starts later than the first. */
  readonly lag: number;
  /** The same for the rings that open into the sun, and the number of places round the ring where the opening starts. */
  readonly openLag: number;
  readonly petals: number;
}
/** Radii by which the sheet rises in the middle of closing, so that its edges clear the floor. */
const LIFT = 0.8;
export const smoother = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (t * 6 - 15) + 10); };
/** Progress of one part of a cascade. `place` is 0 for the first part and 1 for the last. */
/** When a ring opens, from 0 to 1. Neighbours follow each other, so the rings open as petals. */
export const petal = (b: Pick<Bend, 'side' | 'petals'>, j: number): number => (1 - Math.cos((2 * Math.PI * b.petals * (j - (b.side - 1) / 2)) / b.side)) / 2;
export const cascade = (u: number, place: number, lag: number): number => Math.min(1, Math.max(0, (u - place * lag) / (1 - lag)));

/** End of an arc of length a that leaves at angle b with curvature k: along, up. */
function arc(b: number, k: number, a: number): readonly [number, number] {
  const h = (k * a) / 2, m = b + h, s = Math.abs(h) < 1e-5 ? a * (1 - (h * h) / 6) : (a * Math.sin(h)) / h;
  return [s * Math.cos(m), s * Math.sin(m)];
}

/**
 * Where a piece is. i runs along the row and j across the rows; both may lie between pieces. `lift` is the way off the
 * surface along its normal, and `phase` turns a closed ring in its own plane, in radians.
 */
export function placeOn(form: number, b: Bend, i: number, j: number, lift: number, phase: number, out: Place): void {
  const n = b.side, s = b.spacing, c = (n - 1) / 2, R = (n * s) / (2 * Math.PI), leg = form === 2 ? 1 : Math.min(3, Math.max(0, Math.floor(form))), u = Math.min(1, form - leg), z = (j - c) * s;
  // The finished torus belongs to the leg that closes it, because only closed rings can turn.
  // In the upright plane of the row: r along, h up, and the direction of the row as an angle.
  let r: number, h: number, dir: number, alpha: number, baseX: number, baseZ: number;
  if (leg === 0) {
    const own = smoother(cascade(u, j / (n - 1), b.lag)), k = -own / R, a = (i - c) * s, [x, y] = arc(0, k, a);
    // Turning the ring only means something once it is closed, so the phase waits for that.
    // The edges of a half closed row hang low, so the whole sheet rises while it closes.
    r = x; h = b.sheetHeight + (b.ringHeight + R - b.sheetHeight) * smoother(u) + LIFT * R * Math.sin(Math.PI * u) ** 2 + y; dir = k * a; alpha = 0; baseX = 0; baseZ = z;
  } else if (leg === 1) {
    const k = smoother(u) / R, q = ((i - c) * 2 * Math.PI) / n + phase + (smoother(u) * Math.PI) / 2, half = (k * n * s) / 2, mean = half < 1e-6 ? 1 : Math.sin(half) / half;
    alpha = k * z; dir = -q; h = b.ringHeight + R * Math.cos(q);
    // Ring centres lie R outside the innermost line, whose own radius is 1/k. The centroid stays at the origin.
    const bow = k < 1e-9 ? 0 : (Math.cos(alpha) - mean) / k;
    baseX = bow + R * (Math.cos(alpha) - mean); baseZ = (k < 1e-9 ? z : Math.sin(alpha) / k) + R * Math.sin(alpha); r = R * Math.sin(q);
  } else if (leg === 2) {
    const own = smoother(cascade(u, petal(b, j), b.openLag)), first = (Math.PI / 2) * (1 - own * own), k = -(1 - own) / R, a = (i + 0.5) * s;
    const [x, y] = arc(first, k, a);
    alpha = ((j - c) * 2 * Math.PI) / n; r = R + x; dir = first + k * a; baseX = 0; baseZ = 0;
    // A petal swings below the place where it is held, so it leaps by as much as it needs to clear the floor.
    h = b.ringHeight + (b.sunHeight - b.ringHeight) * own + 0.7 * R * Math.sin(Math.PI * own) ** 2 + y;
  } else {
    const own = 1 - smoother(u), k = own / R, half = (k * n * s) / 2, mean = half < 1e-6 ? 1 : Math.sin(half) / half, a = (i + 0.5) * s, wing = (0.24 * Math.sin(Math.PI * smoother(u)) ** 2) / R, [x, y] = arc(0, wing, a);
    alpha = k * z; r = x; h = b.sunHeight + (b.sheetHeight - b.sunHeight) * smoother(u) + y; dir = wing * a;
    baseX = (k < 1e-9 ? 0 : (Math.cos(alpha) - mean) / k) - (mean * n * s) / 2; baseZ = k < 1e-9 ? z : Math.sin(alpha) / k;
  }
  const ca = Math.cos(alpha), sa = Math.sin(alpha), cd = Math.cos(dir), sd = Math.sin(dir);
  out.ax = cd * ca; out.ay = sd; out.az = cd * sa;
  out.nx = -sd * ca; out.ny = cd; out.nz = -sd * sa;
  out.x = baseX + r * ca + out.nx * lift; out.y = h + out.ny * lift; out.z = baseZ + r * sa + out.nz * lift;
}
