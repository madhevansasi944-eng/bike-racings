import * as THREE from 'three';
import { clamp, fbm, lerp, makeRng, noise, ridged, smooth } from './math';

export const WORLD = 5120;
export const HALF = WORLD / 2;
export const CELL = 5;
export const HN = WORLD / CELL + 1;
export const ROAD_HW = 6.5;
export const RAIL_AT = 8.3;
const DS = 4;

export interface Path {
  closed: boolean;
  hw: number;
  n: number;
  ds: number;
  len: number;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  tx: Float32Array;
  tz: Float32Array;
  /** signed curvature, + is a left turn */
  k: Float32Array;
  bridge: Uint8Array;
  railL: Uint8Array;
  railR: Uint8Array;
}

export interface Building { x: number; z: number; y: number; w: number; d: number; h: number; yaw: number; roof: number; tint: number }
export interface Ramp { x: number; z: number; y: number; yaw: number; len: number; w: number; h: number }
export interface Camp { x: number; z: number; y: number; yaw: number; name: string }
export interface Cache { x: number; z: number; y: number }
export interface Collider { box: boolean; x: number; z: number; r: number; hx: number; hz: number; c: number; s: number; top: number; kind: number }

export const SURF = { road: 0, dirt: 1, grass: 2, sand: 3, rock: 4 } as const;

export interface Ground { h: number; surf: number; lat: number; idx: number; near: boolean }

const MAIN_PTS: [number, number][] = [
  [-300, 1700], [-900, 1750], [-1430, 1480], [-1780, 960], [-1830, 380], [-1590, -130], [-1740, -690], [-1450, -1230],
  [-920, -1540], [-380, -1360], [-190, -930], [140, -630], [590, -690], [850, -1130], [1260, -1440], [1690, -1140],
  [1840, -600], [1560, -150], [1740, 340], [1640, 840], [1240, 1150], [760, 1360], [240, 1500],
];
const TRAIL_PTS: [number, number][] = [
  [-250, 1240], [-690, 930], [-1090, 520], [-1230, 0], [-1060, -540], [-640, -860], [-330, -700], [-20, -400], [380, -330],
  [780, -330], [1130, -640], [1260, -90], [1010, 420], [760, 830], [260, 950],
];
const LINKS: [number, number][][] = [
  [[-250, 1240], [-330, 1460], [-300, 1700]],
  [[-1090, 520], [-1440, 560], [-1826, 420]],
  [[1260, -90], [1420, -60], [1566, -140]],
  [[-20, -400], [70, -520], [140, -630]],
  [[760, 830], [1000, 960], [1240, 1150]],
];
const TOWNS = [
  { x: -300, z: 1700, r: 330, h: 11, n: 13 },
  { x: -920, z: -1540, r: 230, h: 58, n: 7 },
  { x: 1690, z: 600, r: 240, h: 34, n: 8 },
];
const CAMP_PTS: [number, number, string][] = [
  [-900, 840, 'Tinker Hollow'], [-1310, -260, 'Gull Rock'], [520, -240, 'The Saddle'], [1190, -350, 'Red Shelf'], [960, 660, 'Dry Fork'],
];

export class WorldData {
  h = new Float32Array(HN * HN);
  splat = new Uint8Array(HN * HN * 4);
  norm = new Uint16Array(HN * HN * 4);
  mainD = new Float32Array(HN * HN).fill(1e9);
  mainI = new Int32Array(HN * HN).fill(-1);
  main!: Path;
  trail!: Path;
  links: Path[] = [];
  buildings: Building[] = [];
  ramps: Ramp[] = [];
  camps: Camp[] = [];
  caches: Cache[] = [];
  /** x, y, z, scale, rotation, type (0 pine, 1 broadleaf, 2 bush), tint */
  trees: Float32Array = new Float32Array(0);
  treeCount = 0;
  rocks: Float32Array = new Float32Array(0);
  rockCount = 0;
  towns = TOWNS;
  private hash: (Collider[] | undefined)[] = new Array(256 * 256);
  private out: Ground = { h: 0, surf: 2, lat: 99, idx: 0, near: false };

  async build(progress: (p: number, label: string) => Promise<void>) {
    await progress(0.05, 'Raising the mountains');
    this.genHeights();
    await progress(0.25, 'Cutting the road');
    this.genRoads();
    await progress(0.42, 'Laying the trails');
    this.genTrails();
    this.genCamps();
    await progress(0.52, 'Building towns');
    this.genTowns();
    this.genRails();
    this.genSurface();
    await progress(0.62, 'Planting the forest');
    this.genVegetation();
    this.genExtras();
  }

  desertAt(x: number, z: number) {
    return smooth(760, 1240, x + noise(x / 500, z / 500) * 260) * smooth(-1750, -1250, z + noise(x / 300, 7) * 120);
  }

  private base(x: number, z: number) {
    const n1 = fbm(x / 900 + 3, z / 900 - 7, 5);
    const n2 = fbm(x / 230 + 40, z / 230, 4);
    let h = 26 + n1 * 42 + n2 * 14;
    const r = ridged(x / 640 + 1.7, z / 640 + 4.2, 6);
    const d1 = Math.hypot(x + 330, (z + 300) * 1.12) / 560;
    const d2 = Math.hypot(x - 400, z + 1190) / 430;
    const d3 = Math.hypot(x + 1250, z + 700) / 380;
    h += Math.exp(-d1 * d1) * (150 + 460 * r);
    h += Math.exp(-d2 * d2) * (110 + 330 * r);
    h += Math.exp(-d3 * d3) * (40 + 130 * r);
    const dw = this.desertAt(x, z);
    if (dw > 0) {
      const m = fbm(x / 430 + 9, z / 430 + 2, 4);
      const mesa = smooth(0.07, 0.13, m) * 62 + smooth(0.2, 0.25, m) * 48 + smooth(0.02, 0.07, m) * 8;
      const strata = Math.sin((mesa + n2 * 20) * 0.35) * 2.2;
      h = lerp(h, 26 + n2 * 12 + mesa + strata, dw * 0.94);
    }
    h += fbm(x / 46, z / 46, 3) * 3.2;
    const rad = Math.hypot(x, z) / HALF + fbm(x / 520 + 60, z / 520, 4) * 0.13;
    h = lerp(h, -34, smooth(0.83, 0.985, rad));
    for (const [cx, cz, cr] of [[-2260, 330, 330], [-2080, 1560, 380], [2280, -300, 330]]) {
      const d = Math.hypot(x - cx, z - cz) + n2 * 60;
      h = lerp(h, -16, 1 - smooth(cr * 0.75, cr * 1.18, d));
    }
    const bz = clamp(z, 1190, 3000);
    const bd = Math.hypot(x - 745 - Math.sin(z / 160) * 40, z - bz) + n2 * 40;
    h = lerp(h, -15, 1 - smooth(120, 250, bd));
    for (const t of TOWNS) {
      const d = Math.hypot(x - t.x, z - t.z);
      h = lerp(h, t.h, (1 - smooth(t.r * 0.55, t.r * 1.05, d)) * 0.92);
    }
    return h;
  }

  private genHeights() {
    for (let j = 0; j < HN; j++)
      for (let i = 0; i < HN; i++) this.h[j * HN + i] = this.base(i * CELL - HALF, j * CELL - HALF);
  }

  private makePath(pts: [number, number][], closed: boolean, hw: number): Path {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], 0, p[1])), closed, 'centripetal');
    curve.arcLengthDivisions = pts.length * 120;
    const L = curve.getLength();
    const n = Math.round(L / DS);
    const sp = curve.getSpacedPoints(closed ? n : n - 1);
    const mk = () => new Float32Array(n);
    const p: Path = {
      closed, hw, n, ds: closed ? L / n : L / (n - 1), len: L, x: mk(), z: mk(), y: mk(), tx: mk(), tz: mk(), k: mk(),
      bridge: new Uint8Array(n), railL: new Uint8Array(n), railR: new Uint8Array(n),
    };
    for (let i = 0; i < n; i++) {
      p.x[i] = sp[i].x;
      p.z[i] = sp[i].z;
    }
    const at = (i: number) => (closed ? (i + n) % n : clamp(i, 0, n - 1));
    for (let i = 0; i < n; i++) {
      const a = at(i - 1), b = at(i + 1);
      const dx = p.x[b] - p.x[a], dz = p.z[b] - p.z[a];
      const l = Math.hypot(dx, dz) || 1;
      p.tx[i] = dx / l;
      p.tz[i] = dz / l;
    }
    for (let i = 0; i < n; i++) {
      const a = at(i - 2), b = at(i + 2);
      const cr = p.tz[a] * p.tx[b] - p.tx[a] * p.tz[b];
      p.k[i] = Math.asin(clamp(cr, -1, 1)) / (4 * p.ds);
    }
    return p;
  }

  private smoothProfile(p: Path, win: number, passes: number) {
    const n = p.n;
    for (let q = 0; q < passes; q++) {
      const src = p.y.slice();
      for (let i = 0; i < n; i++) {
        let s = 0, c = 0;
        for (let k = -win; k <= win; k++) {
          const j = p.closed ? (i + k + n) % n : clamp(i + k, 0, n - 1);
          s += src[j];
          c++;
        }
        p.y[i] = s / c;
      }
    }
  }

  private limitSlope(p: Path, g: number) {
    const n = p.n;
    const lo = p.y.slice(), hi = p.y.slice();
    const step = g * p.ds;
    const turns = p.closed ? 2 * n : n;
    for (let q = 1; q < turns; q++) {
      const i = q % n, a = (q - 1) % n;
      lo[i] = Math.min(lo[i], lo[a] + step);
      hi[i] = Math.max(hi[i], hi[a] - step);
    }
    for (let q = turns - 2; q >= 0; q--) {
      const i = q % n, a = (q + 1) % n;
      lo[i] = Math.min(lo[i], lo[a] + step);
      hi[i] = Math.max(hi[i], hi[a] - step);
    }
    for (let i = 0; i < n; i++) p.y[i] = lo[i] * 0.55 + hi[i] * 0.45;
  }

  private nearestField(p: Path, radius: number, D: Float32Array, I: Int32Array) {
    const rc = Math.ceil(radius / CELL);
    for (let s = 0; s < p.n; s++) {
      const ci = Math.round((p.x[s] + HALF) / CELL), cj = Math.round((p.z[s] + HALF) / CELL);
      for (let j = Math.max(0, cj - rc); j <= Math.min(HN - 1, cj + rc); j++) {
        const dz = j * CELL - HALF - p.z[s];
        for (let i = Math.max(0, ci - rc); i <= Math.min(HN - 1, ci + rc); i++) {
          const dx = i * CELL - HALF - p.x[s];
          const d = dx * dx + dz * dz;
          const q = j * HN + i;
          if (d < D[q]) {
            D[q] = d;
            I[q] = s;
          }
        }
      }
    }
    for (let q = 0; q < D.length; q++) if (I[q] >= 0) D[q] = Math.sqrt(D[q]);
  }

  private genRoads() {
    const p = (this.main = this.makePath(MAIN_PTS, true, ROAD_HW));
    for (let i = 0; i < p.n; i++) p.y[i] = Math.max(this.heightAt(p.x[i], p.z[i]), 9);
    this.smoothProfile(p, 16, 2);
    this.limitSlope(p, 0.088);
    this.smoothProfile(p, 11, 3);
    for (let i = 0; i < p.n; i++) if (this.heightAt(p.x[i], p.z[i]) < 1.5) for (let k = -4; k <= 4; k++) p.bridge[(i + k + p.n) % p.n] = 1;
    this.nearestField(p, 210, this.mainD, this.mainI);
    const edge = 12.5;
    for (let j = 0; j < HN; j++)
      for (let i = 0; i < HN; i++) {
        const q = j * HN + i;
        const s = this.mainI[q];
        if (s < 0 || p.bridge[s]) continue;
        const hr = p.y[s] - 0.5;
        const d = this.mainD[q] - edge;
        if (d <= 0) {
          this.h[q] = hr;
          continue;
        }
        const nn = 0.75 + noise(i * 0.11, j * 0.11) * 0.45;
        const up = hr + d * nn + d * d * 0.006;
        const lo = hr - d * 0.42 - d * d * 0.004;
        const h = this.h[q];
        this.h[q] = h > up ? lerp(up, h, smooth(120, 205, d)) : h < lo ? lerp(lo, h, smooth(120, 205, d)) : lerp(hr, h, smooth(0, 16, d));
      }
  }

  private dirtD = new Float32Array(0);
  private genTrails() {
    this.trail = this.makePath(TRAIL_PTS, true, 4.2);
    this.links = LINKS.map((l) => this.makePath(l, false, 3.6));
    this.dirtD = new Float32Array(HN * HN).fill(1e9);
    const all = [this.trail, ...this.links];
    all.forEach((p, idx) => {
      for (let i = 0; i < p.n; i++) p.y[i] = Math.max(this.heightAt(p.x[i], p.z[i]), 4);
      this.smoothProfile(p, 8, 2);
      this.limitSlope(p, idx === 0 ? 0.15 : 0.17);
      this.smoothProfile(p, 5, 2);
      if (idx === 0)
        for (let i = 0; i < p.n; i++) {
          const s = i * p.ds;
          p.y[i] += Math.sin(s / 10.5) * 0.7 * smooth(0.1, 0.35, noise(s / 210, 5));
        }
      else {
        // pin link ends to whatever they join
        const pin = (i: number, target: number) => {
          for (let k = 0; k < 14; k++) {
            const j = i === 0 ? k : p.n - 1 - k;
            if (j >= 0 && j < p.n) p.y[j] = lerp(target, p.y[j], smooth(2, 13, k));
          }
        };
        pin(0, this.heightAt(p.x[0], p.z[0]));
        pin(1, this.main.y[this.nearestOn(this.main, p.x[p.n - 1], p.z[p.n - 1])]);
      }
      const D = new Float32Array(HN * HN).fill(1e9);
      const I = new Int32Array(HN * HN).fill(-1);
      this.nearestField(p, 90, D, I);
      const edge = p.hw + 3.6;
      for (let q = 0; q < D.length; q++) {
        const s = I[q];
        if (s < 0) continue;
        if (D[q] < this.dirtD[q]) this.dirtD[q] = D[q];
        const w = smooth(13, 34, this.mainD[q]) * (idx === 0 ? 1 : smooth(8, 26, idx > 0 && s < 12 ? D[q] + s * 4 : 99));
        if (w <= 0) continue;
        const hr = p.y[s];
        const d = D[q] - edge;
        const h = this.h[q];
        let t = hr;
        if (d > 0) {
          const up = hr + d * 0.8 + d * d * 0.012, lo = hr - d * 0.5 - d * d * 0.01;
          t = h > up ? lerp(up, h, smooth(45, 85, d)) : h < lo ? lerp(lo, h, smooth(45, 85, d)) : lerp(hr, h, smooth(0, 12, d));
        }
        this.h[q] = lerp(h, t, w);
      }
    });
    const T = this.trail;
    const L = T.len;
    for (const f of [0.05, 0.16, 0.27, 0.39, 0.47, 0.58, 0.69, 0.79, 0.9]) {
      let i = Math.round((f * L) / T.ds) % T.n;
      for (let k = 0; k < 40; k++) {
        if (Math.abs(T.k[(i + 6) % T.n]) < 0.004 && Math.abs(T.k[(i + 16) % T.n]) < 0.008) break;
        i = (i + 1) % T.n;
      }
      this.addRamp(T, i, 1.4, 8.5, 4.4, 1.75);
    }
  }

  private addRamp(p: Path, i: number, lat: number, len: number, w: number, h: number) {
    const x = p.x[i] + p.tz[i] * lat, z = p.z[i] - p.tx[i] * lat;
    this.ramps.push({ x, z, y: this.heightAt(x, z), yaw: Math.atan2(p.tx[i], p.tz[i]), len, w, h });
  }

  private genCamps() {
    CAMP_PTS.forEach(([x, z, name], ci) => {
      const y = this.heightAt(x, z);
      const R = 38;
      const c = Math.ceil((R * 2) / CELL);
      const ci0 = Math.round((x + HALF) / CELL), cj0 = Math.round((z + HALF) / CELL);
      for (let j = cj0 - c; j <= cj0 + c; j++)
        for (let i = ci0 - c; i <= ci0 + c; i++) {
          const q = j * HN + i;
          const d = Math.hypot(i * CELL - HALF - x, j * CELL - HALF - z);
          this.h[q] = lerp(this.h[q], y, (1 - smooth(R * 0.7, R * 1.8, d)) * smooth(6, 20, this.dirtD[q]));
          this.dirtD[q] = Math.min(this.dirtD[q], Math.max(0, d - 24) * 0.9);
        }
      const t = this.nearestOn(this.trail, x, z);
      this.camps.push({ x, z, y, yaw: Math.atan2(this.trail.x[t] - x, this.trail.z[t] - z) + ci * 0.01, name });
    });
  }

  private genTowns() {
    const r = makeRng(77);
    const p = this.main;
    TOWNS.forEach((t, ti) => {
      const c = this.nearestOn(p, t.x, t.z);
      const spots: [number, number, number, number][] = [];
      for (let k = -t.n; k <= t.n; k++)
        for (const side of [-1, 1])
          for (const row of [0, 1]) {
            if (row === 1 && (r() < 0.35 || ti === 2)) continue;
            const i = (c + Math.round(k * 6.2) + p.n) % p.n;
            const off = side * (row === 0 ? 21 + r() * 3 : 50 + r() * 8);
            spots.push([p.x[i] + p.tz[i] * off, p.z[i] - p.tx[i] * off, Math.atan2(p.tx[i], p.tz[i]) + (side > 0 ? -Math.PI / 2 : Math.PI / 2), row]);
          }
      for (const [x, z, yaw, row] of spots) {
        if (r() < 0.12) continue;
        const w = 12 + Math.floor(r() * 3) * 3, d = 10 + Math.floor(r() * 3) * 2;
        const h = (ti === 0 ? 2 + Math.floor(r() * (row ? 4 : 3)) : ti === 1 ? 2 : 1 + Math.floor(r() * 2)) * 3.3;
        const y = this.heightAt(x, z);
        if (y < 3 || Math.abs(y - p.y[this.nearestOn(p, x, z)]) > 7) continue;
        const rad = Math.hypot(w, d) / 2;
        const D = this.sampleD(this.mainD, x, z);
        if (D < 14.5 + d / 2 - 2) continue;
        if (this.sampleD(this.dirtD, x, z) < rad + 5) continue;
        if (this.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < (Math.hypot(b.w, b.d) / 2 + rad) * 0.82)) continue;
        this.buildings.push({ x, z, y: y - 0.6, w, d, h, yaw, roof: ti === 1 || r() < 0.35 ? 1 : 0, tint: Math.floor(r() * 6) });
        this.addBox(x, z, w / 2, d / 2, yaw, y + h, 1);
      }
    });
  }

  private sampleD(D: Float32Array, x: number, z: number) {
    const i = clamp(Math.round((x + HALF) / CELL), 0, HN - 1), j = clamp(Math.round((z + HALF) / CELL), 0, HN - 1);
    return D[j * HN + i];
  }

  private genRails() {
    const p = this.main;
    const inTown = (x: number, z: number) => TOWNS.some((t) => Math.hypot(x - t.x, z - t.z) < t.r * 0.9);
    for (let i = 0; i < p.n; i++) {
      if (p.bridge[i]) {
        p.railL[i] = p.railR[i] = 1;
        continue;
      }
      if (inTown(p.x[i], p.z[i])) continue;
      for (const side of [1, -1]) {
        const drop = p.y[i] - this.heightAt(p.x[i] + p.tz[i] * side * 26, p.z[i] - p.tx[i] * side * 26);
        const outer = p.k[i] * side < -0.0055;
        if (drop > 5.5 || (outer && drop > 1.2)) (side > 0 ? p.railL : p.railR)[i] = 1;
      }
    }
    for (const arr of [p.railL, p.railR]) {
      const src = arr.slice();
      for (let i = 0; i < p.n; i++) for (let k = -5; k <= 5; k++) if (src[(i + k + p.n) % p.n]) arr[i] = 1;
      for (const l of this.links) {
        const e = this.nearestOn(p, l.x[l.n - 1], l.z[l.n - 1]);
        for (let k = -6; k <= 6; k++) if (!p.bridge[(e + k + p.n) % p.n]) arr[(e + k + p.n) % p.n] = 0;
      }
    }
  }

  private genSurface() {
    const { h, splat, norm } = this;
    const at = (i: number, j: number) => h[clamp(j, 0, HN - 1) * HN + clamp(i, 0, HN - 1)];
    const hf = THREE.DataUtils.toHalfFloat;
    for (let j = 0; j < HN; j++)
      for (let i = 0; i < HN; i++) {
        const q = j * HN + i;
        const x = i * CELL - HALF, z = j * CELL - HALF;
        const c = h[q];
        const gx = (at(i + 1, j) - at(i - 1, j)) / (2 * CELL), gz = (at(i, j + 1) - at(i, j - 1)) / (2 * CELL);
        const l = Math.sqrt(gx * gx + gz * gz + 1);
        const av = (at(i + 4, j) + at(i - 4, j) + at(i, j + 4) + at(i, j - 4)) / 4;
        const ao = clamp(1 - Math.max(0, av - c) * 0.055, 0.35, 1);
        const o = q * 4;
        norm[o] = hf(-gx / l);
        norm[o + 1] = hf(-gz / l);
        norm[o + 2] = hf(ao);
        norm[o + 3] = hf(clamp(c, -60, 900));
        const s = this.mainI[q];
        const onBridge = s >= 0 && p_bridge(this.main, s);
        const nn = noise(x / 14, z / 14) * 1.6;
        splat[o] = 255 * (1 - smooth(3.4, 7.4, this.dirtD[q] + nn));
        splat[o + 2] = onBridge ? 0 : 255 * (1 - smooth(11, 17.5, this.mainD[q] + nn));
        splat[o + 3] = 255 * this.desertAt(x, z);
      }
  }

  private genVegetation() {
    const r = makeRng(4242);
    const max = 26000;
    const T = new Float32Array(max * 7);
    let n = 0;
    const step = 9.5;
    const blocked = (x: number, z: number, m: number) =>
      this.camps.some((c) => Math.hypot(c.x - x, c.z - z) < 36 + m) || this.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < Math.hypot(b.w, b.d) / 2 + 2 + m);
    const cand: number[] = [];
    for (let z = -HALF + 40; z < HALF - 40; z += step) for (let x = -HALF + 40; x < HALF - 40; x += step) cand.push(x + (r() - 0.5) * step, z + (r() - 0.5) * step);
    const total = cand.length / 2;
    // visit in shuffled order so the cap thins evenly
    const order = Uint32Array.from({ length: total }, (_, i) => i);
    for (let i = total - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
    for (let q = 0; q < total && n < max; q++) {
      const x = cand[order[q] * 2], z = cand[order[q] * 2 + 1];
      const y = this.heightAt(x, z);
      if (y < 4.5 || y > 330) continue;
      if (this.sampleD(this.mainD, x, z) < 15 || this.sampleD(this.dirtD, x, z) < 9.5) continue;
      const sl = Math.hypot(this.heightAt(x + 4, z) - y, this.heightAt(x, z + 4) - y) / 4;
      if (sl > 0.85) continue;
      const dw = this.desertAt(x, z);
      const f = fbm(x / 330 + 80, z / 330, 3);
      const dens = smooth(-0.1, 0.22, f + (z < -300 ? 0.12 : 0)) * (1 - smooth(210, 330, y)) * (1 - dw);
      const u = r();
      let type = -1;
      if (dw > 0.45) {
        if (u < 0.035) type = 2;
      } else if (u < dens * 0.42 + 0.012) type = f + noise(x / 90, z / 90) * 0.2 + (y - 60) * 0.004 + (z < -200 ? 0.2 : -0.12) > 0.04 ? 0 : 1;
      else if (u < dens * 0.42 + 0.05) type = 2;
      if (type < 0 || blocked(x, z, type === 2 ? 0 : 2)) continue;
      const sc = type === 0 ? 0.72 + r() * 0.75 : type === 1 ? 0.7 + r() * 0.6 : 0.6 + r() * 0.8;
      T.set([x, y - 0.12, z, sc, r() * 6.283, type, r()], n * 7);
      n++;
      if (type < 2) {
        this.addCircle(x, z, type === 0 ? 0.32 * sc : 0.38 * sc, y + 8, 2);
        const ci = Math.round((x + HALF) / CELL), cj = Math.round((z + HALF) / CELL);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const o = ((cj + a) * HN + ci + b) * 4 + 1;
          this.splat[o] = Math.min(255, this.splat[o] + (a || b ? 46 : 105));
        }
      }
    }
    this.trees = T;
    this.treeCount = n;

    const rmax = 4200;
    const R = new Float32Array(rmax * 6);
    let m = 0;
    for (let tries = 0; tries < 70000 && m < rmax; tries++) {
      const x = (r() - 0.5) * WORLD * 0.94, z = (r() - 0.5) * WORLD * 0.94;
      const y = this.heightAt(x, z);
      if (y < -2) continue;
      const dw = this.desertAt(x, z);
      const steep = Math.hypot(this.heightAt(x + 5, z) - y, this.heightAt(x, z + 5) - y) / 5;
      const want = 0.05 + dw * 0.35 + smooth(0.4, 1, steep) * 0.6 + smooth(200, 300, y) * 0.4 + (y < 3 ? 0.4 : 0);
      if (r() > want) continue;
      const s = 0.35 + Math.pow(r(), 5) * 4.6;
      if (this.sampleD(this.mainD, x, z) < 12.5 + s * 1.6 || this.sampleD(this.dirtD, x, z) < 7 + s * 1.7 || blocked(x, z, s)) continue;
      R.set([x, y - s * 0.22, z, s, r() * 6.283, dw], m * 6);
      m++;
      if (s > 0.7) this.addCircle(x, z, s * 0.92, y + s * 0.8, 3);
    }
    this.rocks = R;
    this.rockCount = m;
  }

  private genExtras() {
    const spots: [number, number][] = [
      [-330, -300], [-1960, 640], [-560, 1240], [-1420, -420], [-1190, -1500], [60, -1010], [420, -1190], [980, -1390],
      [1960, -760], [1420, 180], [1360, 720], [560, 1040], [40, 560], [-620, 420], [-1660, 1290], [220, 1720],
    ];
    for (const [x, z] of spots) {
      let bx = x, bz = z, by = this.heightAt(x, z);
      for (let k = 0; k < 40 && (by < 3 || this.sampleD(this.mainD, bx, bz) < 12); k++) {
        bx = x + Math.cos(k * 2.4) * k * 7;
        bz = z + Math.sin(k * 2.4) * k * 7;
        by = this.heightAt(bx, bz);
      }
      this.caches.push({ x: bx, z: bz, y: by });
    }
  }

  addCircle(x: number, z: number, r: number, top: number, kind: number) {
    this.put({ box: false, x, z, r, hx: 0, hz: 0, c: 1, s: 0, top, kind }, r);
  }
  addBox(x: number, z: number, hx: number, hz: number, yaw: number, top: number, kind: number) {
    this.put({ box: true, x, z, r: Math.hypot(hx, hz), hx, hz, c: Math.cos(yaw), s: Math.sin(yaw), top, kind }, Math.hypot(hx, hz));
  }
  private put(c: Collider, r: number) {
    const a = Math.floor((c.x - r - 2 + HALF) / 20), b = Math.floor((c.x + r + 2 + HALF) / 20);
    const d = Math.floor((c.z - r - 2 + HALF) / 20), e = Math.floor((c.z + r + 2 + HALF) / 20);
    for (let j = Math.max(0, d); j <= Math.min(255, e); j++) for (let i = Math.max(0, a); i <= Math.min(255, b); i++) (this.hash[j * 256 + i] ??= []).push(c);
  }
  collidersAt(x: number, z: number) {
    const i = Math.floor((x + HALF) / 20), j = Math.floor((z + HALF) / 20);
    return i < 0 || j < 0 || i > 255 || j > 255 ? undefined : this.hash[j * 256 + i];
  }

  heightAt(x: number, z: number) {
    const fx = clamp((x + HALF) / CELL, 0, HN - 1.001), fz = clamp((z + HALF) / CELL, 0, HN - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz);
    const u = fx - i, v = fz - j;
    const q = j * HN + i;
    const a = this.h[q], b = this.h[q + 1], c = this.h[q + HN], d = this.h[q + HN + 1];
    // matches the triangle split used by the terrain mesh
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  nearestOn(p: Path, x: number, z: number, hint = -1, win = 40) {
    let best = 0, bd = 1e18;
    const a = hint < 0 ? 0 : hint - win, b = hint < 0 ? p.n - 1 : hint + win;
    for (let k = a; k <= b; k++) {
      const i = p.closed ? ((k % p.n) + p.n) % p.n : clamp(k, 0, p.n - 1);
      const d = (p.x[i] - x) ** 2 + (p.z[i] - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  /** Shared result object: read it before calling again. */
  ground(x: number, z: number, y: number): Ground {
    const o = this.out;
    const ci = clamp(Math.round((x + HALF) / CELL), 0, HN - 1), cj = clamp(Math.round((z + HALF) / CELL), 0, HN - 1);
    const q = cj * HN + ci;
    let h = this.heightAt(x, z);
    const sp = q * 4;
    const steep = 1 - THREE.DataUtils.fromHalfFloat(this.norm[sp]) ** 2 - THREE.DataUtils.fromHalfFloat(this.norm[sp + 1]) ** 2;
    o.surf = this.splat[sp] > 110 || this.splat[sp + 2] > 120 ? SURF.dirt : steep < 0.62 || h > 300 ? SURF.rock : this.splat[sp + 3] > 120 || h < 5 ? SURF.sand : SURF.grass;
    o.near = false;
    o.lat = 99;
    o.idx = this.mainI[q];
    if (this.mainD[q] < 18) {
      const p = this.main;
      const i0 = this.nearestOn(p, x, z, o.idx, 3);
      const dx = x - p.x[i0], dz = z - p.z[i0];
      const along = dx * p.tx[i0] + dz * p.tz[i0];
      const lat = dx * p.tz[i0] - dz * p.tx[i0];
      const i1 = (i0 + (along > 0 ? 1 : p.n - 1)) % p.n;
      const ry = lerp(p.y[i0], p.y[i1], clamp(Math.abs(along) / p.ds, 0, 1));
      o.idx = i0;
      o.lat = lat;
      const al = Math.abs(lat);
      const deck = p.bridge[i0] === 1;
      if (deck ? y > ry - 2.5 && al < 9 : al < 10) {
        o.near = true;
        const rh = ry + 0.05 * (1 - (al / ROAD_HW) ** 2);
        if (al < 7.3 || deck) {
          h = rh;
          o.surf = SURF.road;
        } else h = Math.max(h, lerp(rh, h, smooth(7.3, 10, al)));
      }
    }
    for (const r of this.ramps) {
      const dx = x - r.x, dz = z - r.z;
      if (dx * dx + dz * dz > 90) continue;
      const s = Math.sin(r.yaw), c = Math.cos(r.yaw);
      const u = dx * s + dz * c, v = dx * c - dz * s;
      if (Math.abs(v) < r.w / 2 && u > -r.len / 2 && u < r.len / 2) {
        const t = u / r.len + 0.5;
        const rh = r.y + r.h * t * t * (0.6 + 0.4 * t);
        if (rh > h && y > rh - 0.9) {
          h = rh;
          o.surf = SURF.road;
        }
      }
    }
    o.h = h;
    return o;
  }

  /** Position on a path at distance s (metres), lateral offset + is left. */
  pathPoint(p: Path, s: number, lat: number, out: THREE.Vector3) {
    const f = p.closed ? (((s / p.ds) % p.n) + p.n) % p.n : clamp(s / p.ds, 0, p.n - 1.001);
    const i = Math.floor(f), j = p.closed ? (i + 1) % p.n : Math.min(i + 1, p.n - 1), t = f - i;
    const tx = lerp(p.tx[i], p.tx[j], t), tz = lerp(p.tz[i], p.tz[j], t);
    out.set(lerp(p.x[i], p.x[j], t) + tz * lat, lerp(p.y[i], p.y[j], t), lerp(p.z[i], p.z[j], t) - tx * lat);
    return Math.atan2(tx, tz);
  }
}

const p_bridge = (p: Path, s: number) => p.bridge[s] === 1;
