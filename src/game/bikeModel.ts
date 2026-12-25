import * as THREE from 'three';
import { Kit, box, drum, loft, rbox, rod, tube, uber, type Mat } from './kit';
import type { BikeStyle, WeaponId } from './data';
import { canvasTex } from './textures';

const RUBBER: Mat = [0x101011, 0, 0.88, 0];
const DARK: Mat = [0x141517, 0.05, 0.52, 0];
const FRAME: Mat = [0x1b1d20, 0.55, 0.42, 0.25];
const STEEL: Mat = [0xb4b8bc, 0.95, 0.27, 0];
const CHROME: Mat = [0xe2e4e6, 1, 0.07, 0];
const CAST: Mat = [0x5c6064, 0.82, 0.44, 0];
const CASTD: Mat = [0x2b2e31, 0.75, 0.46, 0];
const GOLD: Mat = [0xb8882e, 0.95, 0.24, 0];
const SEAT: Mat = [0x1a1817, 0, 0.78, 0];
const HEAT: Mat = [0x7d6a5a, 0.9, 0.35, 0];
const PLATE: Mat = [0x6f736a, 0.75, 0.48, 0];

export interface Anchors {
  hip: THREE.Vector3;
  hand: THREE.Vector3;
  foot: THREE.Vector3;
  lean: number;
  seatY: number;
}

export interface BikeModel {
  root: THREE.Group;
  chassis: THREE.Group;
  setSteer: (a: number) => void;
  front: THREE.Object3D;
  rear: THREE.Object3D;
  wheelR: number;
  tail: THREE.MeshStandardMaterial;
  head: THREE.MeshStandardMaterial;
  anchors: Anchors;
  wheelbase: number;
  headPos: THREE.Vector3;
  exhaust: THREE.Vector3;
}

function wheel(r: number, w: number, style: BikeStyle, rear: boolean) {
  const k = new Kit();
  const N = 44;
  const prof: THREE.Vector2[] = [];
  const rim = r - w * 0.5 - 0.015;
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    prof.push(new THREE.Vector2(rim + Math.pow(Math.sin(a), 0.72) * (r - rim), -Math.cos(a) * w * 0.5));
  }
  k.add(new THREE.LatheGeometry(prof, N).rotateZ(Math.PI / 2), RUBBER);
  if (style === 'scrambler')
    for (let i = 0; i < 34; i++) for (const [x, l] of [[-0.36, 0.86], [0, 1], [0.36, 0.86]]) {
      const a = ((i + (x ? 0.5 : 0)) / 34) * Math.PI * 2;
      k.add(box(w * 0.26, 0.018, 0.034).translate(x * w, r * (l === 1 ? 1.004 : 0.965), 0).rotateX(a), RUBBER);
    }
  else
    for (let i = 0; i < 26; i++) for (const s of [-1, 1]) k.add(box(w * 0.2, 0.004, 0.01).rotateY(s * 0.6).rotateZ(-s * 0.16).translate(s * w * 0.15, r - 0.0052, 0).rotateX((i / 26) * Math.PI * 2), [0x030303, 0, 1, 0]);
  const rm: Mat = style === 'cruiser' ? CHROME : style === 'hyper' ? GOLD : style === 'sport' ? CASTD : STEEL;
  const rp = [[rim + 0.004, -w * 0.42], [rim - 0.012, -w * 0.4], [rim - 0.03, -w * 0.24], [rim - 0.032, w * 0.24], [rim - 0.012, w * 0.4], [rim + 0.004, w * 0.42]].map(([a, b]) => new THREE.Vector2(a, b));
  k.add(new THREE.LatheGeometry(rp, N).rotateZ(Math.PI / 2), rm);
  const back = rp.map((p) => new THREE.Vector2(p.x + 0.004, p.y)).reverse();
  k.add(new THREE.LatheGeometry(back, N).rotateZ(Math.PI / 2), rm);
  k.add(drum(0.045, w * 0.9, 0, 0, 0, 18), CASTD);
  k.add(drum(0.022, w * 1.5, 0, 0, 0, 12), STEEL);
  if (style === 'scrambler')
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * 6.283, s = i % 2 ? 1 : -1, b = a + (i % 4 < 2 ? 0.28 : -0.28);
      k.add(rod([s * 0.035, Math.cos(b) * 0.04, Math.sin(b) * 0.04], [0, Math.cos(a) * (rim - 0.02), Math.sin(a) * (rim - 0.02)], 0.0028, 0.0028, 4), STEEL);
    }
  else {
    const sp = style === 'cruiser' ? 9 : 5;
    for (let i = 0; i < sp; i++) {
      const g = loft([[0.03, 0, 0.022, 0.024, 0.024, 3], [rim * 0.55, 0, 0.015, 0.017, 0.017, 3], [rim - 0.02, 0, 0.02, 0.022, 0.022, 3]], 3, 10);
      const off = style === 'cruiser' ? [0] : [-0.11, 0.11];
      for (const o of off) k.add(g.clone().rotateX((i / sp) * Math.PI * 2 + o), rm);
    }
  }
  const disc = (x: number, rd: number) => {
    const s = new THREE.Shape().absarc(0, 0, rd, 0, 6.2832, false);
    s.holes.push(new THREE.Path().absarc(0, 0, rd * 0.62, 0, 6.2832, true));
    for (let i = 0; i < 16; i++) s.holes.push(new THREE.Path().absarc(Math.cos((i / 16) * 6.283) * rd * (0.78 + (i % 2) * 0.09), Math.sin((i / 16) * 6.283) * rd * (0.78 + (i % 2) * 0.09), 0.006, 0, 6.2832, true));
    k.add(new THREE.ExtrudeGeometry(s, { depth: 0.005, bevelEnabled: false, curveSegments: 26 }).rotateY(Math.PI / 2).translate(x, 0, 0), STEEL);
    for (let i = 0; i < 5; i++) k.add(rod([x, 0, 0], [x, Math.cos(i * 1.2566) * rd * 0.66, Math.sin(i * 1.2566) * rd * 0.66], 0.009, 0.006, 5), CASTD);
  };
  if (rear) {
    disc(-w * 0.5 - 0.012, 0.115);
    k.add(drum(0.1, 0.008, w * 0.5 + 0.02, 0, 0, 34), CASTD);
  } else {
    disc(w * 0.5 + 0.014, 0.155);
    if (style !== 'scrambler') disc(-w * 0.5 - 0.02, 0.155);
  }
  return k.build();
}

let plateTex: THREE.Texture | null = null;
interface Shell { body: THREE.BufferGeometry; fork: THREE.BufferGeometry }
const shells = new Map<string, Shell>();
const wheels = new Map<string, THREE.BufferGeometry>();
const wheelOf = (r: number, w: number, style: BikeStyle, rear: boolean) => {
  const key = style + rear;
  if (!wheels.has(key)) wheels.set(key, wheel(r, w, style, rear));
  return wheels.get(key)!;
};

export function buildBike(style: BikeStyle, paint: number, opt: { armour?: number; pods?: boolean; mines?: boolean; scav?: boolean } = {}): BikeModel {
  const P: Mat = opt.scav ? [paint, 0.35, 0.62, 0.05] : [paint, 0.25, 0.3, 1];
  const sport = style === 'sport' || style === 'hyper';
  const cruiser = style === 'cruiser', scr = style === 'scrambler';
  const wb = cruiser ? 1.64 : sport ? 1.41 : 1.46;
  const rR = cruiser ? 0.335 : sport ? 0.32 : 0.335, rF = cruiser ? 0.325 : sport ? 0.305 : 0.345;
  const wR = cruiser ? 0.23 : sport ? 0.195 : 0.14, wF = cruiser ? 0.135 : sport ? 0.122 : 0.1;
  const zr = -wb / 2, zf = wb / 2;
  const k = new Kit(), f = new Kit();
  const head: [number, number, number] = cruiser ? [0, 0.92, 0.42] : sport ? [0, 0.9, 0.42] : [0, 1.0, 0.4];
  const rake = Math.atan2(zf - head[2], head[1] - rF);

  // ---- swingarm, frame, engine
  for (const s of [-1, 1]) {
    k.add(loft([[zr, rR, 0.017, 0.028, 0.028, 4], [zr + 0.22, rR + 0.01, 0.019, 0.036, 0.034, 4], [-0.2, rR + 0.06, 0.022, 0.045, 0.045, 4]], 3, 12).translate(s * (wR / 2 + 0.045), 0, 0), sport ? CAST : FRAME);
    k.add(drum(0.03, 0.02, s * (wR / 2 + 0.07), rR, zr, 14), STEEL);
  }
  k.add(box(wR + 0.12, 0.06, 0.09, 0, rR + 0.06, -0.24), FRAME);
  // chain run
  const cx = wR / 2 + 0.028;
  k.add(box(0.012, 0.012, 0.5 + (wb - 1.4), cx, rR + 0.1, zr / 2 - 0.1), CASTD);
  k.add(box(0.012, 0.012, 0.5 + (wb - 1.4), cx, rR - 0.09, zr / 2 - 0.1), CASTD);
  k.add(rbox(0.02, 0.05, 0.42, cx + 0.012, rR + 0.135, zr + 0.3), DARK);

  const eY = cruiser ? 0.42 : 0.43;
  k.add(rbox(0.27, 0.24, 0.42, 0, eY - 0.03, 0.0, 0.035), CASTD);
  k.sym(drum(0.115, 0.05, 0.155, eY - 0.03, 0.05, 28), cruiser ? CHROME : CAST);
  k.sym(drum(0.082, 0.045, 0.16, eY - 0.02, -0.13, 24), CAST);
  for (let i = 0; i < 6; i++) k.sym(drum(0.007, 0.065, 0.155, eY - 0.03 + Math.cos(i * 1.047) * 0.099, 0.05 + Math.sin(i * 1.047) * 0.099, 6), STEEL);
  const cyl = (ang: number, len: number, z0: number, fins: number, r: number) => {
    const M = new THREE.Matrix4().makeRotationX(ang).setPosition(0, eY + 0.07, z0);
    k.add(rbox(r * 1.5, len, r * 1.6, 0, len / 2, 0, 0.02).applyMatrix4(M), CASTD);
    for (let i = 0; i < fins; i++) k.add(rbox(r * 2.05, 0.009, r * 2.1, 0, 0.05 + (i / fins) * (len - 0.08), 0, 0.004).applyMatrix4(M), cruiser ? CAST : CASTD);
    k.add(rbox(r * 1.75, 0.075, r * 1.7, 0, len + 0.02, 0, 0.02).applyMatrix4(M), cruiser ? CHROME : CAST);
  };
  if (cruiser) {
    cyl(0.4, 0.3, 0.08, 9, 0.075);
    cyl(-0.4, 0.3, -0.08, 9, 0.075);
    k.add(drum(0.085, 0.07, -0.19, eY + 0.3, 0.01, 26), CHROME);
    k.add(drum(0.05, 0.08, -0.2, eY + 0.3, 0.01, 20), DARK);
  } else if (scr) {
    cyl(0.16, 0.3, 0.05, 9, 0.082);
    k.add(drum(0.035, 0.1, -0.05, eY + 0.33, -0.12, 14), CAST);
  } else {
    k.add(rbox(0.36, 0.26, 0.2, 0, eY + 0.17, 0.1, 0.02).rotateX(0), CASTD);
    k.add(rbox(0.37, 0.06, 0.19, 0, eY + 0.32, 0.09, 0.02), CAST);
    k.add(rbox(0.34, 0.27, 0.035, 0, eY + 0.12, 0.31, 0.01), DARK);
    for (let i = 0; i < 9; i++) k.add(box(0.33, 0.004, 0.04, 0, eY + 0.01 + i * 0.028, 0.313), CASTD);
  }

  // frame spars
  if (sport) {
    k.sym(tube([[0.03, 0.88, 0.4], [0.15, 0.83, 0.26], [0.165, 0.7, 0.02], [0.13, 0.5, -0.22]], 0.032, 18, 10), style === 'hyper' ? CAST : FRAME);
    k.sym(tube([[0.12, 0.62, -0.2], [0.09, 0.79, -0.46], [0.06, 0.88, -0.72]], 0.015, 12, 8), FRAME);
  } else {
    const h = head[1];
    k.sym(tube([[0.02, h - 0.12, head[2] - 0.02], [0.07, 0.62, 0.35], [0.13, 0.3, 0.24], [0.13, 0.25, -0.05], [0.12, 0.34, -0.25]], 0.017, 26, 8), FRAME);
    k.sym(tube([[0.02, h - 0.03, head[2] - 0.03], [0.05, 0.84, 0.1], [0.09, 0.72, -0.22], [0.11, 0.5, -0.28]], 0.018, 22, 8), FRAME);
    k.sym(tube([[0.09, 0.72, -0.2], [0.095, cruiser ? 0.66 : 0.78, -0.5], [0.075, cruiser ? 0.66 : 0.83, -0.86]], 0.014, 14, 8), FRAME);
    k.sym(tube([[0.11, 0.42, -0.27], [0.1, 0.62, -0.42], [0.09, cruiser ? 0.66 : 0.79, -0.56]], 0.012, 10, 7), FRAME);
  }
  // shocks
  const spring = (x: number, y0: number, z0: number, y1: number, z1: number, r: number) => {
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 72; i++) {
      const t = i / 72, a = t * Math.PI * 2 * 8;
      pts.push([x + Math.cos(a) * r, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t + Math.sin(a) * r]);
    }
    k.add(tube(pts, 0.0055, 110, 5), opt.scav ? STEEL : [0xb5281c, 0.3, 0.35, 0.6]);
    k.add(rod([x, y0 - 0.03, z0], [x, y1 + 0.03, z1], 0.013), STEEL);
  };
  if (cruiser || scr) for (const s of [-1, 1]) spring(s * (wR / 2 + 0.06), rR + 0.08, zr + 0.07, cruiser ? 0.62 : 0.76, zr + (cruiser ? 0.2 : 0.24), 0.026);
  else spring(0, 0.42, -0.3, 0.68, -0.22, 0.032);

  // ---- bodywork
  let seatY = 0.82, hipZ = -0.32;
  let tailPos: [number, number, number] = [0, 0.9, -0.86];
  if (sport) {
    k.add(loft([[0.24, 0.87, 0.07, 0.05, 0.08, 2.4], [0.14, 0.89, 0.15, 0.12, 0.13, 2.6], [-0.02, 0.89, 0.17, 0.14, 0.13, 2.7], [-0.17, 0.86, 0.125, 0.12, 0.12, 2.6], [-0.27, 0.82, 0.085, 0.055, 0.08, 2.4]], 6, 24), P);
    k.add(drum(0.03, 0.008, 0, 0, 0, 20).rotateZ(Math.PI / 2).rotateX(0.12).translate(0, 1.027, 0.03), CASTD);
    k.add(loft([[-0.22, 0.83, 0.09, 0.03, 0.05, 2.6], [-0.36, 0.815, 0.135, 0.035, 0.05, 2.8], [-0.5, 0.835, 0.13, 0.04, 0.05, 2.8], [-0.56, 0.87, 0.09, 0.04, 0.05, 2.6]], 4, 18), SEAT);
    k.add(loft([[-0.3, 0.77, 0.1, 0.03, 0.06, 2.6], [-0.5, 0.82, 0.125, 0.05, 0.07, 2.6], [-0.68, 0.9, 0.1, 0.055, 0.05, 2.5], [-0.84, 0.965, 0.055, 0.035, 0.03, 2.4], [-0.9, 0.985, 0.03, 0.016, 0.014, 2.3]], 5, 20), P);
    k.add(rbox(0.12, 0.05, 0.13, 0, 0.94, -0.66, 0.02).rotateX(0), SEAT);
    // upper fairing: a low beak that flares over the radiator
    k.add(loft([[0.77, 0.775, 0.045, 0.012, 0.016, 2.6], [0.71, 0.79, 0.115, 0.045, 0.05, 3], [0.6, 0.83, 0.165, 0.085, 0.1, 3], [0.46, 0.87, 0.195, 0.115, 0.17, 3], [0.33, 0.87, 0.21, 0.12, 0.21, 3.1], [0.19, 0.82, 0.205, 0.11, 0.2, 3], [0.07, 0.76, 0.18, 0.06, 0.14, 2.8]], 6, 30), P);
    // belly pan
    k.add(loft([[0.4, 0.34, 0.06, 0.06, 0.05, 2.6], [0.3, 0.32, 0.14, 0.09, 0.08, 3], [0.06, 0.29, 0.165, 0.08, 0.09, 3.1], [-0.22, 0.27, 0.13, 0.06, 0.06, 2.8], [-0.4, 0.28, 0.05, 0.03, 0.025, 2.3]], 5, 22), P);
    // side panels joining the two, with vents
    const side = new THREE.Shape(([[0.5, 0.79], [0.55, 0.7], [0.47, 0.55], [0.36, 0.36], [0.12, 0.27], [-0.3, 0.26], [-0.16, 0.38], [0.02, 0.46], [0.12, 0.6], [0.1, 0.78]] as [number, number][]).map(([z, y]) => new THREE.Vector2(z, y)));
    for (const [z, y] of [[0.19, 0.6], [0.25, 0.62], [0.31, 0.64]]) {
      const h = new THREE.Path();
      h.moveTo(z, y);
      h.lineTo(z + 0.028, y);
      h.lineTo(z + 0.006, y - 0.13);
      h.lineTo(z - 0.022, y - 0.13);
      side.holes.push(h);
    }
    const panel = new THREE.ExtrudeGeometry(side, { depth: 0.012, bevelEnabled: true, bevelSize: 0.009, bevelThickness: 0.008, bevelSegments: 3 }).rotateY(-Math.PI / 2).translate(0, -0.55, 0).rotateZ(-0.09).translate(0.194, 0.55, 0);
    k.sym(panel, P);
    k.sym(rbox(0.004, 0.022, 0.34, 0.216, 0.735, 0.31, 0.002).rotateX(0), [0xe7e3d8, 0, 0.4, 0.8]);
    if (style === 'hyper') k.sym(loft([[-0.05, 0, 0.055, 0.004, 0.004, 3], [0.06, 0.006, 0.06, 0.009, 0.004, 3]], 2, 12).translate(0.255, 0.8, 0.42), DARK);
    // mirrors
    k.sym(rod([0.15, 0.95, 0.5], [0.3, 1.03, 0.44], 0.008), DARK);
    k.sym(loft([[-0.02, 0, 0.055, 0.032, 0.032, 3], [0.03, 0, 0.045, 0.025, 0.025, 2.6]], 3, 14).translate(0.335, 1.045, 0.43), DARK);
    // hugger and tail tidy
    k.add(loft([[zr - 0.24, rR + 0.23, wR * 0.45, 0.012, 0.008, 3], [zr, rR + 0.345, wR * 0.54, 0.014, 0.01, 3], [zr + 0.26, rR + 0.24, wR * 0.5, 0.014, 0.01, 3]], 5, 14), DARK);
    k.add(rod([0, 0.93, -0.82], [0, 0.72, -0.96], 0.014, 0.01), DARK);
    tailPos = [0, 0.962, -0.905];
    // exhaust
    if (style === 'hyper') k.sym(rod([0.14, 0.8, -0.42], [0.155, 0.9, -0.84], 0.043, 0.05, 20), HEAT);
    k.add(tube([[-0.08, 0.3, 0.3], [-0.14, 0.21, 0.1], [-0.15, 0.24, -0.2], [-0.19, 0.36, -0.42]], 0.028, 20, 10), HEAT);
    if (style !== 'hyper') {
      k.add(rod([-0.19, 0.35, -0.4], [-0.225, 0.5, -0.86], 0.05, 0.062, 22), CASTD);
      k.add(rod([-0.224, 0.496, -0.848], [-0.227, 0.51, -0.89], 0.064, 0.056, 22), STEEL);
      k.add(rod([-0.2265, 0.505, -0.886], [-0.2275, 0.511, -0.9], 0.036, 0.036, 16), [0x050505, 0, 1, 0]);
    }
  } else if (scr) {
    seatY = 0.87;
    k.add(loft([[0.3, 0.93, 0.05, 0.03, 0.05, 2.3], [0.2, 0.95, 0.12, 0.09, 0.09, 2.5], [0.04, 0.945, 0.145, 0.115, 0.09, 2.6], [-0.1, 0.92, 0.11, 0.08, 0.07, 2.5], [-0.17, 0.9, 0.07, 0.03, 0.05, 2.3]], 6, 24), P);
    k.sym(rbox(0.012, 0.075, 0.2, 0.132, 0.94, 0.05, 0.006), DARK);
    k.add(drum(0.03, 0.012, 0, 0, 0, 18).rotateZ(Math.PI / 2).translate(0, 1.062, 0.07), STEEL);
    k.add(loft([[-0.12, 0.875, 0.08, 0.035, 0.05, 2.7], [-0.3, 0.87, 0.125, 0.04, 0.055, 3], [-0.55, 0.88, 0.125, 0.045, 0.05, 3], [-0.76, 0.9, 0.1, 0.03, 0.04, 2.8]], 4, 18), SEAT);
    for (let i = 0; i < 5; i++) k.add(box(0.25, 0.006, 0.008, 0, 0.918 + i * 0.002, -0.28 - i * 0.08), DARK);
    k.sym(loft([[-0.14, 0.73, 0.018, 0.1, 0.09, 3], [-0.32, 0.73, 0.02, 0.085, 0.08, 3], [-0.42, 0.76, 0.014, 0.04, 0.05, 2.6]], 4, 14).translate(0.13, 0, 0), P);
    k.sym(rbox(0.004, 0.075, 0.11, 0.151, 0.735, -0.25, 0.002), [0xe7e3d8, 0, 0.4, 0.8]);
    k.add(loft([[zr - 0.36, rR + 0.42, 0.075, 0.012, 0.01, 3], [zr - 0.05, rR + 0.47, 0.085, 0.016, 0.01, 3], [zr + 0.25, rR + 0.45, 0.08, 0.014, 0.01, 3]], 5, 14), P);
    // rack and tool roll
    k.sym(tube([[0.1, 0.89, -0.6], [0.1, 0.97, -0.72], [0.1, 0.97, -0.98]], 0.008, 12, 6), FRAME);
    for (let i = 0; i < 4; i++) k.add(rod([-0.1, 0.97, -0.74 - i * 0.075], [0.1, 0.97, -0.74 - i * 0.075], 0.006), FRAME);
    k.add(drum(0.062, 0.3, 0, 1.04, -0.83, 18), [0x4c3a26, 0, 0.85, 0]);
    k.sym(drum(0.065, 0.016, 0.085, 1.04, -0.83, 18), SEAT);
    k.add(rbox(0.25, 0.012, 0.36, 0, 0.225, 0.06, 0.005), STEEL);
    // high pipe
    k.add(tube([[0, eY + 0.33, 0.13], [-0.09, 0.66, 0.24], [-0.17, 0.56, 0.12], [-0.175, 0.6, -0.12], [-0.17, 0.68, -0.34]], 0.024, 26, 10), HEAT);
    k.add(rod([-0.17, 0.675, -0.32], [-0.175, 0.79, -0.8], 0.042, 0.05, 20), CASTD);
    k.add(rod([-0.174, 0.785, -0.785], [-0.176, 0.797, -0.83], 0.052, 0.044, 20), STEEL);
    k.add(rod([-0.176, 0.795, -0.825], [-0.176, 0.799, -0.838], 0.026, 0.026, 14), [0x050505, 0, 1, 0]);
    k.add(rbox(0.008, 0.07, 0.24, -0.222, 0.735, -0.55, 0.003).rotateX(0), STEEL);
    tailPos = [0, 0.86, zr - 0.375];
  } else {
    seatY = 0.7;
    hipZ = -0.42;
    k.add(loft([[0.37, 0.86, 0.05, 0.035, 0.05, 2.3], [0.26, 0.86, 0.15, 0.11, 0.11, 2.4], [0.08, 0.84, 0.185, 0.13, 0.12, 2.5], [-0.12, 0.79, 0.12, 0.09, 0.08, 2.4], [-0.25, 0.75, 0.05, 0.03, 0.04, 2.2]], 6, 26), P);
    k.add(loft([[0.3, 0.965, 0.03, 0.01, 0.02, 2.5], [0.1, 0.972, 0.055, 0.016, 0.02, 2.5], [-0.12, 0.885, 0.04, 0.012, 0.02, 2.5]], 4, 14), CHROME);
    k.add(loft([[-0.18, 0.74, 0.07, 0.03, 0.05, 2.6], [-0.34, 0.7, 0.16, 0.035, 0.05, 2.8], [-0.5, 0.71, 0.18, 0.05, 0.05, 2.8], [-0.6, 0.77, 0.15, 0.06, 0.06, 2.8], [-0.66, 0.78, 0.09, 0.03, 0.05, 2.5]], 4, 20), SEAT);
    k.add(loft([[-0.62, 0.74, 0.1, 0.03, 0.03, 2.8], [-0.78, 0.76, 0.13, 0.025, 0.03, 2.8], [-0.92, 0.74, 0.1, 0.02, 0.03, 2.6]], 3, 16), SEAT);
    const fen: THREE.Vector2[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8 - 0.5) * 2;
      fen.push(new THREE.Vector2(rR + 0.075 - a * a * 0.05, a * (wR / 2 + 0.035)));
    }
    k.add(new THREE.LatheGeometry(fen, 26, 0, 2.7).rotateZ(Math.PI / 2).rotateX(-2.75).translate(0, rR, zr), P);
    k.add(new THREE.LatheGeometry(fen.map((v) => new THREE.Vector2(v.x - 0.006, v.y)).reverse(), 26, 0, 2.7).rotateZ(Math.PI / 2).rotateX(-2.75).translate(0, rR, zr), DARK);
    k.sym(tube([[0.12, 0.7, -0.68], [0.13, 0.95, -0.9], [0.08, 1.16, -0.98], [0, 1.2, -0.99]], 0.011, 18, 8), CHROME);
    k.add(rbox(0.2, 0.15, 0.04, 0, 1.06, -0.95, 0.018), SEAT);
    // saddlebags
    k.sym(loft([[-0.62, 0.54, 0.07, 0.11, 0.13, 4], [-0.8, 0.54, 0.085, 0.13, 0.15, 4], [-1.04, 0.54, 0.075, 0.12, 0.14, 4]], 4, 20).translate(0.235, 0, 0), SEAT);
    k.sym(rbox(0.008, 0.2, 0.03, 0.323, 0.54, -0.74, 0.003), DARK);
    k.sym(rbox(0.008, 0.2, 0.03, 0.323, 0.54, -0.92, 0.003), DARK);
    k.sym(rbox(0.012, 0.03, 0.035, 0.328, 0.5, -0.74, 0.003), CHROME);
    k.sym(rbox(0.012, 0.03, 0.035, 0.328, 0.5, -0.92, 0.003), CHROME);
    // twin pipes
    for (const [dy, z] of [[0, 0.2], [0.1, -0.02]]) {
      k.add(tube([[-0.07, eY + 0.3, z], [-0.19, 0.55, z + 0.06], [-0.21, 0.29 + dy, z - 0.02], [-0.2, 0.26 + dy, -0.4], [-0.2, 0.26 + dy, -0.7]], 0.026, 26, 12), CHROME);
      k.add(rod([-0.2, 0.26 + dy, -0.62], [-0.2, 0.27 + dy, -1.12], 0.042, 0.05, 20), CHROME);
      k.add(rod([-0.2, 0.2705 + dy, -1.115], [-0.2, 0.271 + dy, -1.125], 0.036, 0.036, 16), [0x050505, 0, 1, 0]);
    }
    tailPos = [0, rR + 0.33, zr - 0.265];
  }

  // pegs and controls
  const foot = new THREE.Vector3(0.19, cruiser ? 0.32 : sport ? 0.43 : 0.36, cruiser ? 0.42 : sport ? -0.27 : -0.1);
  k.sym(drum(0.013, 0.09, foot.x, foot.y - 0.035, foot.z, 10), STEEL);
  k.sym(rod([0.1, foot.y - 0.03, foot.z], [0.15, foot.y - 0.035, foot.z], 0.012), CASTD);
  k.sym(rod([0.15, foot.y - 0.03, foot.z], [0.16, foot.y - 0.02, foot.z + 0.17], 0.007), STEEL);

  // plate, indicators
  const [, ty, tz] = tailPos;
  k.sym(loft([[-0.02, 0, 0.016, 0.014, 0.014, 2.5], [0.02, 0, 0.02, 0.018, 0.018, 2.5]], 2, 10).translate(cruiser ? 0.16 : 0.13, ty - 0.03, tz + 0.05), [0xd8730e, 0, 0.2, 1]);
  k.sym(rod([0.02, ty - 0.03, tz + 0.06], [0.12, ty - 0.03, tz + 0.055], 0.006), DARK);

  // ---- armour, pods, mines
  const arm = opt.armour ?? 0;
  // plates are canted and shaped to the machine rather than bolted on square
  const plate = (pts: [number, number][], x: number, tilt: number, turn: number) => {
    const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const cz2 = pts.reduce((q, v) => q + v[0], 0) / pts.length, cy2 = pts.reduce((q, v) => q + v[1], 0) / pts.length;
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.004, bevelSegments: 2 }).translate(-cz2, -cy2, 0).rotateY(-Math.PI / 2).rotateZ(tilt).rotateY(turn);
    // extrude maps shape X onto -Z after the turn, so mirror it back
    g.scale(1, 1, 1).translate(x, cy2, cz2);
    k.sym(g, PLATE);
    for (const [z, y] of pts) k.sym(drum(0.006, 0.016, x + 0.004, y * 0.86 + cy2 * 0.14, z * 0.86 + cz2 * 0.14, 8), STEEL);
  };
  const ex = sport ? 0.236 : 0.205;
  if (arm > 0) plate([[0.26, 0.74], [0.3, 0.6], [0.2, 0.47], [0.02, 0.5], [0.0, 0.66], [0.1, 0.76]], ex, 0.08, 0);
  if (arm > 1) k.add(rbox(0.32, 0.01, 0.42, 0, 0.215, 0.1, 0.005), PLATE);
  if (arm > 2) plate([[-0.3, 0.8], [-0.26, 0.68], [-0.42, 0.64], [-0.58, 0.74], [-0.56, 0.82]], ex - 0.05, 0.05, 0);
  if (arm > 3) plate([[0.42, 0.52], [0.4, 0.34], [0.26, 0.28], [0.22, 0.42], [0.3, 0.52]], ex - 0.02, -0.12, 0.12);
  if (opt.pods)
    for (const s of [-1, 1]) {
      const px = s * (cruiser ? 0.36 : 0.27), py = cruiser ? 0.86 : 0.86, pz = -0.62;
      k.add(rbox(0.125, 0.17, 0.44, px, py, pz, 0.018), [0x3d4236, 0.3, 0.55, 0.1]);
      for (const [a, b] of [[-0.03, -0.045], [0.03, -0.045], [-0.03, 0.045], [0.03, 0.045]]) {
        k.add(drum(0.024, 0.02, 0, 0, 0, 14).rotateY(Math.PI / 2).translate(px + a, py + b, pz + 0.225), STEEL);
        k.add(drum(0.019, 0.024, 0, 0, 0, 12).rotateY(Math.PI / 2).translate(px + a, py + b, pz + 0.226), [0x060606, 0, 1, 0]);
        k.add(new THREE.ConeGeometry(0.017, 0.05, 10).rotateX(Math.PI / 2).translate(px + a, py + b, pz + 0.225), [0xb0301c, 0.2, 0.4, 0.4]);
      }
      k.add(rod([s * 0.08, 0.8, pz], [px, py, pz], 0.014), FRAME);
    }
  if (opt.mines) {
    k.add(rbox(0.2, 0.13, 0.12, 0, ty - 0.22, tz + 0.12, 0.015), [0x3d4236, 0.3, 0.55, 0.1]);
    k.add(drum(0.05, 0.13, 0, ty - 0.22, tz + 0.05, 16).rotateY(0), CASTD);
  }
  if (opt.scav) {
    for (let i = 0; i < 5; i++) k.sym(new THREE.ConeGeometry(0.014, 0.12, 6).rotateZ(-1.35).translate(0.24, 0.66 - i * 0.035, 0.28 - i * 0.12), STEEL);
    k.add(rod([0.09, 0.85, -0.78], [0.09, 1.85, -0.92], 0.008), STEEL);
    k.add(box(0.005, 0.3, 0.42, 0.09, 1.66, -1.12), [0x7d1f16, 0, 0.9, 0]);
  }

  // ---- steering assembly
  const up = new THREE.Vector3(0, Math.cos(rake), -Math.sin(rake));
  const along = (d: number, x: number): [number, number, number] => [x, rF + up.y * d, zf + up.z * d];
  const L = (head[1] - rF) / up.y;
  const fx = cruiser ? 0.115 : 0.1;
  const forkHi: Mat = sport ? GOLD : cruiser ? CHROME : STEEL, forkLo: Mat = sport ? STEEL : cruiser ? CHROME : CASTD;
  for (const s of [-1, 1]) {
    f.add(rod(along(-0.02, s * fx), along(L * 0.55, s * fx), sport ? 0.021 : 0.03, sport ? 0.021 : 0.028, 14), forkLo);
    f.add(rod(along(L * 0.45, s * fx), along(L + 0.08, s * fx), sport ? 0.029 : 0.021, sport ? 0.029 : 0.021, 14), forkHi);
    if (cruiser) f.add(rod(along(L * 0.45, s * fx), along(L * 0.95, s * fx), 0.036, 0.036, 16), CHROME);
    f.add(rbox(0.03, 0.1, 0.06, s * (wF / 2 + 0.03), rF + 0.05, zf - 0.13, 0.01), sport ? GOLD : CASTD);
  }
  for (const d of [L * 0.72, L + 0.04]) {
    const [, y, z] = along(d, 0);
    f.add(rbox(fx * 2 + 0.08, 0.032, 0.085, 0, 0, 0, 0.012).rotateX(-rake).translate(0, y, z), CASTD);
  }
  const fr = rF + (scr ? 0.12 : 0.028);
  const fp: THREE.Vector2[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8 - 0.5) * 2;
    fp.push(new THREE.Vector2(fr - a * a * 0.035, a * (wF / 2 + 0.018)));
  }
  const arc = scr ? 1.35 : cruiser ? 2.3 : 1.9, st = scr ? -0.75 : cruiser ? -1.5 : -1.25;
  f.add(new THREE.LatheGeometry(fp, 24, 0, arc).rotateZ(Math.PI / 2).rotateX(st).translate(0, rF, zf), P);
  f.add(new THREE.LatheGeometry(fp.map((v) => new THREE.Vector2(v.x - 0.005, v.y)).reverse(), 24, 0, arc).rotateZ(Math.PI / 2).rotateX(st).translate(0, rF, zf), DARK);

  const hand = new THREE.Vector3(cruiser ? 0.4 : sport ? 0.3 : 0.39, cruiser ? 1.1 : sport ? 0.93 : 1.13, cruiser ? 0.06 : sport ? 0.29 : 0.23);
  const [, by, bz] = along(L + 0.07, 0);
  if (sport) f.sym(tube([[fx, by - 0.03, bz], [0.17, by - 0.02, bz - 0.02], [hand.x + 0.06, hand.y, hand.z - 0.01]], 0.011, 12, 8), CASTD);
  else {
    f.sym(tube([[0, by + 0.05, bz], [0.1, by + 0.05, bz], [0.2, hand.y - (cruiser ? 0.03 : 0.02), bz - (cruiser ? 0.02 : 0.03)], [hand.x + 0.07, hand.y, hand.z - 0.01]], 0.012, 20, 8), cruiser ? CHROME : DARK);
    if (scr) f.add(rod([-0.17, by + 0.095, bz - 0.01], [0.17, by + 0.095, bz - 0.01], 0.007), DARK);
    f.sym(rod([hand.x - 0.1, hand.y, hand.z + 0.05], [hand.x - 0.06, hand.y + 0.17, hand.z + 0.02], 0.006), cruiser ? CHROME : DARK);
    f.sym(loft([[-0.012, 0, 0.055, 0.035, 0.035, 2.6], [0.022, 0, 0.045, 0.028, 0.028, 2.4]], 3, 16).translate(hand.x - 0.03, hand.y + 0.19, hand.z + 0.02), cruiser ? CHROME : DARK);
  }
  f.sym(drum(0.019, 0.13, hand.x, hand.y, hand.z, 12), RUBBER);
  f.sym(rod([hand.x - 0.09, hand.y, hand.z + 0.02], [hand.x + 0.05, hand.y - 0.005, hand.z + 0.065], 0.006), STEEL);
  f.sym(rbox(0.045, 0.04, 0.05, hand.x - 0.1, hand.y, hand.z + 0.01, 0.01), DARK);
  if (scr) f.sym(loft([[-0.05, 0, 0.075, 0.05, 0.06, 3], [0.03, 0, 0.06, 0.04, 0.05, 2.6]], 3, 14).scale(1, 1, 0.5).translate(hand.x - 0.01, hand.y, hand.z + 0.09), DARK);
  // gauges
  f.add(rbox(0.13, 0.075, 0.02, 0, by + (sport ? 0.05 : 0.1), bz + 0.055, 0.008).rotateX(0), DARK);

  const glow = (c: number, e: number) => new THREE.MeshStandardMaterial({ color: c, emissive: e, emissiveIntensity: 1, roughness: 0.15 });
  const headM = glow(0xf4f1e8, 0xfff0d6), tailM = glow(0x5a0b08, 0xff1a0a);
  let headGeo: THREE.BufferGeometry;
  const headPos = new THREE.Vector3(0, 0.88, zf);
  if (sport) {
    const e = loft([[-0.03, 0, 0.056, 0.021, 0.019, 2.8], [0.02, 0, 0.046, 0.014, 0.012, 2.6]], 3, 16);
    const a = new Kit().sym(e.rotateY(0.42).rotateX(-0.25).rotateZ(-0.22).translate(0.078, 0.822, 0.695), DARK).build();
    headGeo = a;
    headPos.set(0, 0.84, 0.74);
  } else {
    const r = cruiser ? 0.105 : 0.085, y = head[1] - (cruiser ? 0.02 : 0.05), z = head[2] + 0.15;
    f.add(loft([[-0.1, 0, r * 0.3, r * 0.3, r * 0.3, 2], [-0.05, 0, r * 0.86, r * 0.86, r * 0.86, 2], [0.01, 0, r * 1.05, r * 1.05, r * 1.05, 2], [0.03, 0, r * 1.05, r * 1.05, r * 1.05, 2]], 4, 24).translate(0, y, z), cruiser ? CHROME : DARK);
    headGeo = new THREE.SphereGeometry(r * 0.96, 24, 12, 0, Math.PI * 2, 0, 1.1).rotateX(Math.PI / 2).scale(1, 1, 0.55).translate(0, y, z - 0.005);
    headPos.set(0, y, z + 0.05);
  }
  const root = new THREE.Group(), chassis = new THREE.Group();
  root.add(chassis);
  const M = uber();
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D) => {
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = true;
    p.add(o);
    return o;
  };
  const key = JSON.stringify([style, paint, opt]);
  if (!shells.has(key)) shells.set(key, { body: k.build(), fork: f.build() });
  const shell = shells.get(key)!;
  mesh(shell.body, M, chassis);
  const tailGeo = sport ? new Kit().sym(rbox(0.055, 0.018, 0.02, 0.034, ty, tz, 0.004).rotateZ(0), DARK).build() : cruiser ? drum(0.045, 0.03, 0, 0, 0, 20).rotateY(Math.PI / 2).translate(0, ty, tz) : rbox(0.1, 0.045, 0.03, 0, ty, tz, 0.008);
  mesh(tailGeo, tailM, chassis).castShadow = false;
  plateTex ??= canvasTex(256, 128, (g) => {
    g.fillStyle = '#d8d3bf';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#1b1b1b';
    g.lineWidth = 6;
    g.strokeRect(6, 6, 244, 116);
    g.fillStyle = '#15302a';
    g.font = '800 76px "Overpass Variable", Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('IP-407', 128, 92);
  }, true, false);
  const pl = mesh(new THREE.PlaneGeometry(0.19, 0.1).rotateY(Math.PI).rotateX(sport ? 0.25 : 0.12).translate(0, sport ? 0.74 : ty - 0.1, sport ? -0.975 : tz - 0.012), new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.4, side: THREE.DoubleSide }), chassis);
  pl.castShadow = false;

  // steering pivot: rotate about the raked axis through the head
  const A = new THREE.Group(), B = new THREE.Group(), C = new THREE.Group();
  A.position.set(...head);
  A.rotation.x = -rake;
  C.rotation.x = rake;
  C.position.set(-head[0], -head[1], -head[2]).applyAxisAngle(new THREE.Vector3(1, 0, 0), rake);
  A.add(B);
  B.add(C);
  chassis.add(A);
  mesh(shell.fork, M, C);
  mesh(headGeo, headM, sport ? chassis : C).castShadow = false;
  if (sport) {
    const gl = new THREE.MeshPhysicalMaterial({ color: 0x23282c, transparent: true, opacity: 0.42, roughness: 0.05, metalness: 0, side: THREE.DoubleSide, depthWrite: false });
    const g = loft([[0.56, 0.93, 0.06, 0.04, 0.02, 2.4], [0.45, 0.985, 0.13, 0.08, 0.02, 2.5], [0.32, 1.02, 0.155, 0.1, 0.02, 2.6]], 5, 22);
    mesh(g, gl, chassis).castShadow = false;
  }
  const front = new THREE.Group();
  front.position.set(0, rF, zf);
  mesh(wheelOf(rF, wF, style, false), M, front);
  C.add(front);
  const rear = new THREE.Group();
  rear.position.set(0, rR, zr);
  mesh(wheelOf(rR, wR, style, true), M, rear);
  root.add(rear);
  return {
    root, chassis, front, rear, wheelR: rR, tail: tailM, head: headM, wheelbase: wb, headPos,
    exhaust: new THREE.Vector3(-0.2, cruiser ? 0.3 : sport ? 0.52 : 0.8, cruiser ? -1.15 : -0.9),
    setSteer: (a) => {
      B.rotation.y = a;
    },
    anchors: { hip: new THREE.Vector3(0, seatY + 0.13, hipZ), hand, foot, lean: sport ? 0.82 : cruiser ? 0.06 : 0.4, seatY },
  };
}

const guns = new Map<string, THREE.BufferGeometry>();
export function buildWeapon(id: WeaponId | 'bat'): THREE.Mesh {
  if (!guns.has(id)) guns.set(id, weaponGeo(id));
  const m = new THREE.Mesh(guns.get(id)!, uber());
  m.castShadow = true;
  return m;
}

function weaponGeo(id: WeaponId | 'bat') {
  const k = new Kit();
  const G: Mat = [0x1c1e20, 0.7, 0.4, 0];
  const W: Mat = [0x5a3a20, 0, 0.55, 0.3];
  if (id === 'shotgun') {
    k.sym(drum(0.013, 0.46, 0, 0, 0, 14).rotateY(Math.PI / 2).translate(0.014, 0.035, 0.3), G);
    k.add(rbox(0.045, 0.06, 0.13, 0, 0.02, 0.03), CAST);
    k.add(rbox(0.045, 0.045, 0.2, 0, 0.005, 0.2, 0.015), W);
    k.add(rbox(0.036, 0.12, 0.05, 0, -0.04, -0.05, 0.014).rotateX(0.5), W);
  } else if (id === 'arc') {
    k.add(rbox(0.08, 0.09, 0.3, 0, 0.03, 0.1), [0x3b3f42, 0.6, 0.4, 0.2]);
    for (let i = 0; i < 6; i++) k.add(new THREE.TorusGeometry(0.036 - i * 0.002, 0.007, 8, 18).translate(0, 0.03, 0.28 + i * 0.035), [0xb87333, 1, 0.25, 0]);
    k.add(rod([0, 0.03, 0.25], [0, 0.03, 0.54], 0.013, 0.006), STEEL);
    k.add(rbox(0.036, 0.12, 0.045, 0, -0.05, 0.0, 0.012).rotateX(0.25), G);
  } else if (id === 'bat') {
    k.add(rod([0, 0, -0.06], [0, 0, 0.72], 0.014, 0.034, 14), W);
    for (let i = 0; i < 12; i++) k.add(rod([0, 0, 0.5 + (i % 4) * 0.05], [Math.cos(i * 2.4) * 0.065, Math.sin(i * 2.4) * 0.065, 0.51 + (i % 4) * 0.05], 0.004, 0.001, 5), STEEL);
    k.add(rod([0, 0, -0.07], [0, 0, 0.12], 0.018, 0.018, 12), SEAT);
  } else {
    k.add(rbox(0.045, 0.07, 0.3, 0, 0.03, 0.08), G);
    k.add(rod([0, 0.035, 0.2], [0, 0.035, 0.4], 0.013), G);
    k.add(rod([0, 0.035, 0.34], [0, 0.035, 0.44], 0.021), CASTD);
    k.add(rbox(0.028, 0.2, 0.045, 0, -0.08, 0.11, 0.008).rotateX(-0.1), G);
    k.add(rbox(0.034, 0.11, 0.045, 0, -0.045, -0.02, 0.01).rotateX(0.2), DARK);
    k.add(rbox(0.012, 0.02, 0.12, 0, 0.078, 0.06, 0.004), CASTD);
  }
  return k.build();
}
