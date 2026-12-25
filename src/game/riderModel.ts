import * as THREE from 'three';
import { Kit, drum, loft, rbox, rod, uber, type Mat, type Sec } from './kit';
import type { Anchors } from './bikeModel';
import { damp } from './math';

const enum B { Pelvis, Torso, Head, ArmL, ForeL, HandL, ArmR, ForeR, HandR, ThighL, ShinL, FootL, ThighR, ShinR, FootR }
const NB = 15;
const UA = 0.3, FA = 0.29, TH = 0.45, SH = 0.46;

/** Limb along +Y; sections are [y, halfWidth, front, back]. */
const limb = (s: [number, number, number, number][]) =>
  loft(s.map(([y, w, f, b]) => [y, 0, w, b, f, 2.2] as Sec), 4, 14).rotateX(-Math.PI / 2);

export interface Look { jacket: number; accent: number; helmet: number; pants: number; scav?: boolean }

function build(l: Look) {
  const k = new Kit();
  const J: Mat = [l.jacket, 0, 0.62, 0.12], A: Mat = [l.accent, 0, 0.55, 0.2], P: Mat = [l.pants, 0, 0.88, 0];
  const G: Mat = [0x17181a, 0, 0.66, 0.1], ARM: Mat = [0x24272a, 0.1, 0.42, 0.35], S: Mat = [0xa9adb0, 0.9, 0.3, 0];
  // pelvis
  k.add(loft([[-0.13, 0, 0.13, 0.1, 0.09, 2.6], [0, 0, 0.17, 0.13, 0.11, 2.6], [0.1, 0, 0.155, 0.12, 0.1, 2.5]], 4, 18).rotateX(-Math.PI / 2), P, B.Pelvis);
  k.add(loft([[0.07, 0, 0.16, 0.125, 0.105, 2.6], [0.115, 0, 0.16, 0.125, 0.105, 2.6]], 2, 18).rotateX(-Math.PI / 2), G, B.Pelvis);
  k.add(rbox(0.06, 0.045, 0.02, 0, 0.09, 0.11, 0.006), S, B.Pelvis);
  k.sym(rbox(0.055, 0.1, 0.12, 0.17, 0.03, -0.04, 0.015), G, B.Pelvis);
  // torso, origin at the hips, up the spine
  const T: Sec[] = [[0.04, 0, 0.15, 0.115, 0.1, 2.5], [0.16, 0, 0.155, 0.12, 0.11, 2.5], [0.3, 0, 0.185, 0.13, 0.125, 2.6], [0.42, 0, 0.205, 0.125, 0.12, 2.7], [0.49, 0, 0.17, 0.095, 0.09, 2.5], [0.545, 0, 0.075, 0.065, 0.06, 2.2]];
  k.add(loft(T, 6, 26).rotateX(-Math.PI / 2), J, B.Torso);
  k.add(loft([[0.33, 0, 0.198, 0.134, 0.13, 2.65], [0.375, 0, 0.206, 0.134, 0.13, 2.7]], 2, 26).rotateX(-Math.PI / 2), A, B.Torso);
  k.add(loft([[0.52, 0, 0.082, 0.072, 0.068, 2.2], [0.575, 0, 0.07, 0.062, 0.06, 2.2]], 2, 18).rotateX(-Math.PI / 2), G, B.Torso);
  // shoulder caps, spine protector
  k.sym(new THREE.SphereGeometry(0.083, 16, 12).scale(1.1, 0.92, 1.1).translate(0.205, 0.455, 0), ARM, B.Torso);
  for (let i = 0; i < 5; i++) k.add(rbox(0.13 - Math.abs(i - 2) * 0.012, 0.06, 0.03, 0, 0.12 + i * 0.075, -0.128 - (i > 1 ? 0.008 : 0), 0.012), ARM, B.Torso);
  if (l.scav) {
    k.add(rod([0.16, 0.05, -0.14], [-0.17, 0.5, -0.13], 0.02), [0x4a3622, 0, 0.8, 0], B.Torso);
    k.sym(new THREE.ConeGeometry(0.018, 0.09, 7).rotateZ(-0.7).translate(0.25, 0.53, 0), S, B.Torso);
  } else {
    k.add(loft([[0.09, 0, 0.12, 0.05, 0.05, 3.4], [0.2, 0, 0.135, 0.07, 0.05, 3.4], [0.4, 0, 0.12, 0.05, 0.05, 3.2]], 4, 18).rotateX(-Math.PI / 2).translate(0, 0, -0.175), [0x2a2d2c, 0, 0.8, 0], B.Torso);
    k.add(rbox(0.2, 0.014, 0.012, 0, 0.27, -0.248, 0.004), A, B.Torso);
    k.add(rbox(0.13, 0.1, 0.03, 0, 0.175, -0.24, 0.012), [0x1d1f1f, 0, 0.75, 0], B.Torso);
    k.sym(rbox(0.032, 0.36, 0.014, 0.1, 0.29, 0.122, 0.005), G, B.Torso);
  }
  // helmet, origin at neck
  const H: Mat = l.scav ? [l.helmet, 0.5, 0.55, 0] : [l.helmet, 0.05, 0.22, 1];
  k.add(new THREE.SphereGeometry(0.143, 30, 22).scale(0.93, 1.02, 1.12).translate(0, 0.165, 0.01), H, B.Head);
  k.add(loft([[-0.04, 0.09, 0.105, 0.05, 0.055, 2.6], [0.06, 0.085, 0.108, 0.055, 0.05, 2.6], [0.145, 0.08, 0.07, 0.045, 0.035, 2.4], [0.178, 0.08, 0.035, 0.025, 0.02, 2.2]], 4, 20), H, B.Head);
  k.add(new THREE.SphereGeometry(0.146, 26, 14, Math.PI * 0.16, Math.PI * 0.68, 1.12, 0.72).scale(0.95, 1.02, 1.13).translate(0, 0.165, 0.011), l.scav ? [0x3a1510, 0.3, 0.2, 0.6] : [0x0a0c10, 0.5, 0.06, 1], B.Head);
  k.add(new THREE.SphereGeometry(0.1455, 30, 5, 0, Math.PI * 2, 0.62, 0.2).scale(0.93, 1.02, 1.12).translate(0, 0.165, 0.01), A, B.Head);
  k.sym(drum(0.026, 0.014, 0.135, 0.16, 0.03, 16), G, B.Head);
  if (l.scav) for (let i = 0; i < 6; i++) k.add(new THREE.ConeGeometry(0.014, 0.085, 6).rotateX(-0.9 + i * 0.42).translate(0, 0.165 + Math.cos(-0.9 + i * 0.42) * 0.175, Math.sin(-0.9 + i * 0.42) * 0.185), S, B.Head);
  else k.add(loft([[-0.16, 0.24, 0.03, 0.012, 0.02, 2.4], [-0.09, 0.285, 0.05, 0.016, 0.02, 2.4], [0, 0.305, 0.03, 0.008, 0.02, 2.3]], 3, 12), G, B.Head);
  // arms, legs
  for (const [ua, fa, ha, th, sh, fo] of [[B.ArmL, B.ForeL, B.HandL, B.ThighL, B.ShinL, B.FootL], [B.ArmR, B.ForeR, B.HandR, B.ThighR, B.ShinR, B.FootR]]) {
    k.add(limb([[-0.045, 0.045, 0.045, 0.045], [0, 0.068, 0.07, 0.07], [0.1, 0.064, 0.066, 0.062], [0.22, 0.054, 0.055, 0.055], [UA, 0.052, 0.054, 0.054], [UA + 0.03, 0.035, 0.035, 0.035]]), J, ua);
    k.add(limb([[-0.035, 0.03, 0.03, 0.03], [0.0, 0.052, 0.052, 0.054], [0.08, 0.055, 0.056, 0.052], [0.2, 0.042, 0.043, 0.04], [FA - 0.02, 0.037, 0.037, 0.035]]), J, fa);
    k.add(new THREE.SphereGeometry(0.056, 14, 10).scale(1, 1.15, 0.8).translate(0, 0.01, -0.028), ARM, fa);
    k.add(limb([[0.1, 0.052, 0.054, 0.052], [0.13, 0.05, 0.052, 0.05]]), A, fa);
    // glove: cuff, fist round the grip
    k.add(limb([[-0.09, 0.047, 0.047, 0.045], [-0.03, 0.042, 0.042, 0.04]]), G, ha);
    k.add(loft([[-0.035, 0, 0.04, 0.03, 0.036, 3], [0.03, 0, 0.044, 0.032, 0.04, 3], [0.05, -0.006, 0.038, 0.022, 0.03, 2.8]], 3, 14), G, ha);
    k.add(rbox(0.07, 0.022, 0.032, 0, 0.026, 0.028, 0.008), ARM, ha);
    k.add(limb([[-0.05, 0.05, 0.05, 0.05], [0, 0.085, 0.09, 0.085], [0.14, 0.084, 0.09, 0.08], [0.32, 0.066, 0.069, 0.064], [TH, 0.057, 0.062, 0.057], [TH + 0.03, 0.04, 0.04, 0.04]]), P, th);
    k.add(limb([[-0.04, 0.035, 0.04, 0.035], [0, 0.058, 0.064, 0.056], [0.12, 0.057, 0.055, 0.066], [0.3, 0.045, 0.045, 0.047], [SH - 0.05, 0.043, 0.044, 0.044]]), P, sh);
    k.add(loft([[-0.075, 0, 0.05, 0.022, 0.02, 2.8], [0, 0.01, 0.062, 0.028, 0.02, 2.8], [0.1, 0, 0.046, 0.02, 0.02, 2.6]], 3, 14).rotateX(-Math.PI / 2).translate(0, 0, 0.06), ARM, sh);
    // boot
    k.add(limb([[SH - 0.25, 0.057, 0.058, 0.062], [SH - 0.12, 0.053, 0.055, 0.055], [SH - 0.02, 0.05, 0.055, 0.058]]), G, sh);
    for (const y of [0.24, 0.31, 0.37]) k.add(rbox(0.112, 0.02, 0.03, 0, y, 0.045, 0.006), S, sh);
    k.add(loft([[-0.075, 0.03, 0.036, 0.045, 0.05, 2.8], [0.0, 0.035, 0.044, 0.06, 0.055, 2.8], [0.09, 0.01, 0.047, 0.05, 0.03, 2.8], [0.165, -0.002, 0.042, 0.03, 0.018, 2.6], [0.19, -0.006, 0.026, 0.016, 0.012, 2.4]], 4, 16), G, fo);
    k.add(rbox(0.092, 0.022, 0.26, 0, -0.03, 0.055, 0.008), [0x0a0a0a, 0, 0.95, 0], fo);
  }
  return k.build();
}

const cache = new Map<string, THREE.BufferGeometry>();
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4();
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), q1 = new THREE.Quaternion(), e1 = new THREE.Euler();

export interface RiderInput {
  steer: number;
  lean: number;
  crouch: number;
  brake: number;
  /** aim direction in bike space, or null for hands on bars */
  aim: THREE.Vector3 | null;
  /** 0..1 progress of a melee swing, side + is left */
  swing: number;
  swingSide: number;
  flail: number;
  lookBack: boolean;
  t: number;
}

export class Rider {
  group = new THREE.Group();
  mesh: THREE.SkinnedMesh;
  held = new THREE.Group();
  bat: THREE.Object3D | null = null;
  gun: THREE.Object3D | null = null;
  private bones: THREE.Bone[] = [];
  private aimW = 0;
  private aimDir = new THREE.Vector3(0, 0, 1);
  private s = { steer: 0, crouch: 0, lean: 0, brake: 0, flail: 0 };
  muzzle = new THREE.Vector3();

  constructor(look: Look, private a: Anchors) {
    const key = JSON.stringify(look);
    if (!cache.has(key)) cache.set(key, build(look));
    for (let i = 0; i < NB; i++) {
      const b = new THREE.Bone();
      this.bones.push(b);
      this.group.add(b);
    }
    const m = new THREE.SkinnedMesh(cache.get(key)!, uber());
    m.castShadow = m.receiveShadow = true;
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.7);
    m.bind(new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    this.mesh = m;
    this.group.add(m, this.held);
  }

  setAnchors(a: Anchors) {
    this.a = a;
  }

  /** Put a bone at p, +Y along dir, +Z toward hint. */
  private orient(b: number, p: THREE.Vector3, dir: THREE.Vector3, hint: THREE.Vector3) {
    Y.copy(dir).normalize();
    X.crossVectors(Y, hint);
    if (X.lengthSq() < 1e-6) X.set(1, 0, 0);
    X.normalize();
    Z.crossVectors(X, Y);
    M.makeBasis(X, Y, Z);
    this.bones[b].position.copy(p);
    this.bones[b].quaternion.setFromRotationMatrix(M);
  }

  /** Two-bone IK from a to c, bending toward pole. */
  private ik(a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, b1: number, b2: number) {
    const d = v3.copy(c).sub(a);
    const len = Math.min(d.length(), l1 + l2 - 0.003);
    d.normalize();
    const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const p = v4.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    const j = new THREE.Vector3().copy(a).addScaledVector(d, x).addScaledVector(p, h);
    const end = new THREE.Vector3().copy(a).addScaledVector(d, len);
    this.orient(b1, a, new THREE.Vector3().subVectors(j, a), p);
    this.orient(b2, j, new THREE.Vector3().subVectors(end, j), p);
    return end;
  }

  update(dt: number, i: RiderInput) {
    const s = this.s, A = this.a;
    s.steer = damp(s.steer, i.steer, 9, dt);
    s.crouch = damp(s.crouch, i.crouch, 5, dt);
    s.lean = damp(s.lean, i.lean, 8, dt);
    s.brake = damp(s.brake, i.brake, 7, dt);
    s.flail = damp(s.flail, i.flail, 10, dt);
    const fl = s.flail;
    this.aimW = damp(this.aimW, i.aim ? 1 : 0, 12, dt);
    if (i.aim) this.aimDir.lerp(i.aim, 1 - Math.exp(-14 * dt)).normalize();

    // hips shift inside the corner, torso follows the bars
    const hip = v1.set(-s.lean * 0.1, A.hip.y - s.crouch * 0.02 + fl * 0.02, A.hip.z - s.crouch * 0.07 + s.brake * 0.03);
    const lean = Math.min(1.12, A.lean + s.crouch * 0.38 - s.brake * 0.16) * (1 - fl * 0.6) + Math.sin(i.t * 2.2) * 0.008;
    const twist = s.steer * 0.12 - (i.swing > 0 ? Math.sin(i.swing * Math.PI) * i.swingSide * -0.35 : 0) + fl * Math.sin(i.t * 9) * 0.3;
    e1.set(lean, twist, s.lean * 0.16, 'YXZ');
    const tq = q1.setFromEuler(e1);
    this.bones[B.Torso].position.copy(hip);
    this.bones[B.Torso].quaternion.copy(tq);
    e1.set(lean * 0.35 - 0.1, 0, s.lean * 0.05, 'YXZ');
    this.bones[B.Pelvis].position.copy(hip).y -= 0.02;
    this.bones[B.Pelvis].quaternion.setFromEuler(e1);
    // head stays level and looks into the turn
    const hd = this.bones[B.Head];
    hd.position.set(0, 0.535, 0.005).applyQuaternion(tq).add(hip);
    e1.set(lean * 0.3 + fl * Math.sin(i.t * 11) * 0.4, s.steer * 0.45 + (i.lookBack ? -1.0 : 0), -s.lean * 0.5, 'YXZ');
    hd.quaternion.setFromEuler(e1);

    for (const side of [1, -1]) {
      const L = side > 0;
      const sh = new THREE.Vector3(side * 0.2, 0.455, 0).applyQuaternion(tq).add(hip);
      const hand = new THREE.Vector3(side * A.hand.x, A.hand.y, A.hand.z - 0.0);
      // bars turn with the steering
      hand.z += -side * Math.sin(s.steer * 0.3) * A.hand.x;
      const wrist = v2.copy(hand).add(new THREE.Vector3(-side * 0.012, 0.028, -0.075));
      let gripDir = new THREE.Vector3(0, -0.28, 1);
      if (!L && this.aimW > 0.01) {
        const reach = new THREE.Vector3().copy(sh).addScaledVector(this.aimDir, 0.52);
        reach.y -= 0.02;
        wrist.lerp(reach, this.aimW);
        gripDir.lerp(this.aimDir, this.aimW);
      }
      if (i.swing > 0 && (i.swingSide > 0) === L) {
        const t = i.swing;
        const a = -1.9 + t * 3.1;
        const r = 0.5;
        const sw = new THREE.Vector3(side * (0.22 + Math.cos(a * 0.6) * r * 0.62), 0.42 + Math.cos(t * 3.14) * 0.24, Math.sin(a) * r).add(hip);
        const w = Math.min(1, Math.sin(Math.min(1, t * 1.06) * Math.PI) * 2.4);
        wrist.lerp(sw, w);
        gripDir.lerp(new THREE.Vector3(side * Math.cos(a), 0.1, Math.sin(a)), w);
      }
      if (fl > 0.02) {
        const f = new THREE.Vector3(side * (0.45 + Math.sin(i.t * 8 + side) * 0.15), 0.6 + Math.sin(i.t * 10 + side * 2) * 0.3, 0.25 + Math.cos(i.t * 9 + side) * 0.3).add(hip);
        wrist.lerp(f, fl);
      }
      const pole = new THREE.Vector3(side * 0.85, -0.55 + s.crouch * 0.25, -0.45);
      const end = this.ik(sh, wrist, UA, FA, pole, L ? B.ArmL : B.ArmR, L ? B.ForeL : B.ForeR);
      // hand bone: +Z along the fingers
      const hb = this.bones[L ? B.HandL : B.HandR];
      gripDir.normalize();
      hb.position.copy(end).addScaledVector(gripDir, 0.055);
      Z.copy(gripDir);
      X.set(0, 1, 0).cross(Z).normalize();
      Y.crossVectors(Z, X);
      M.makeBasis(X, Y, Z);
      hb.quaternion.setFromRotationMatrix(M);
      if (!L && this.gun) {
        this.gun.visible = this.aimW > 0.35;
        this.gun.position.copy(hb.position).addScaledVector(Z, 0.02);
        this.gun.quaternion.copy(hb.quaternion);
        this.muzzle.copy(this.gun.position).addScaledVector(Z, 0.45);
      }
      if (this.bat && i.swing > 0 && (i.swingSide > 0) === L) {
        this.bat.position.copy(hb.position);
        this.bat.quaternion.copy(hb.quaternion);
      }

      const hj = new THREE.Vector3(side * 0.095, -0.03, 0.02).applyQuaternion(this.bones[B.Pelvis].quaternion).add(hip);
      const ankle = new THREE.Vector3(side * (A.foot.x - 0.005), A.foot.y + 0.075, A.foot.z - 0.045);
      const inside = Math.max(0, -s.lean * side) * 0.32;
      if (fl > 0.02) ankle.lerp(new THREE.Vector3(side * 0.28, -0.45 + Math.sin(i.t * 8 + side * 1.4) * 0.25, 0.2 + Math.cos(i.t * 7 + side) * 0.4).add(hip), fl);
      const kp = new THREE.Vector3(side * (0.24 + inside * 2.6), 0.55, 1);
      const e = this.ik(hj, ankle, TH, SH, kp, L ? B.ThighL : B.ThighR, L ? B.ShinL : B.ShinR);
      const fb = this.bones[L ? B.FootL : B.FootR];
      fb.position.copy(e).add(new THREE.Vector3(0, -0.045, 0.01));
      e1.set(0.12 + fl * 0.6, side * 0.1, 0);
      fb.quaternion.setFromEuler(e1);
    }
    if (this.bat) this.bat.visible = i.swing > 0;
  }
}
