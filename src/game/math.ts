export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential approach. */
export const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

export function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const perm = new Uint8Array(512);
{
  const r = makeRng(90210);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const GX = new Float32Array(16);
const GY = new Float32Array(16);
for (let i = 0; i < 16; i++) {
  GX[i] = Math.cos((i / 16) * Math.PI * 2) * 1.5;
  GY[i] = Math.sin((i / 16) * Math.PI * 2) * 1.5;
}

/** Gradient noise, roughly -1..1 */
export function noise(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const X = xi & 255;
  const Y = yi & 255;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const a = perm[X] + Y;
  const b = perm[X + 1] + Y;
  const g1 = perm[a] & 15;
  const g2 = perm[b] & 15;
  const g3 = perm[a + 1] & 15;
  const g4 = perm[b + 1] & 15;
  const n1 = GX[g1] * xf + GY[g1] * yf;
  const n2 = GX[g2] * (xf - 1) + GY[g2] * yf;
  const n3 = GX[g3] * xf + GY[g3] * (yf - 1);
  const n4 = GX[g4] * (xf - 1) + GY[g4] * (yf - 1);
  const l1 = n1 + (n2 - n1) * u;
  const l2 = n3 + (n4 - n3) * u;
  return l1 + (l2 - l1) * v;
}

export function fbm(x: number, y: number, oct: number) {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < oct; i++) {
    s += noise(x, y) * a;
    const nx = x * 1.62 + y * 1.21 + 17.3;
    y = y * 1.62 - x * 1.21 + 9.1;
    x = nx;
    a *= 0.5;
  }
  return s;
}

/** Ridged multifractal, 0..1 */
export function ridged(x: number, y: number, oct: number) {
  let s = 0;
  let a = 0.52;
  let prev = 1;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(noise(x, y));
    n *= n;
    s += n * a * prev;
    prev = n;
    const nx = x * 1.62 + y * 1.21 + 31.7;
    y = y * 1.62 - x * 1.21 + 3.3;
    x = nx;
    a *= 0.5;
  }
  return s;
}
