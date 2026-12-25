import * as THREE from 'three';
import { clamp, damp, lerp, wrapAngle } from './math';
import { SURF, type Path, type WorldData } from './worldgen';

export interface Ctl { throttle: number; brake: number; steer: number; hand: boolean; nitro: boolean }
export const noCtl = (): Ctl => ({ throttle: 0, brake: 0, steer: 0, hand: false, nitro: false });

export interface SimStats { top: number; accel: number; grip: number; offroad: number; mass: number }

const GRAV = 17;
const G1 = [0, 0.16, 0.3, 0.46, 0.64, 0.82, 1.05];

/** Motorcycle handling: velocity vector vs heading, lean from cornering load, ballistic jumps. */
export class BikeSim {
  pos = new THREE.Vector3();
  vx = 0;
  vz = 0;
  vy = 0;
  yaw = 0;
  yawRate = 0;
  pitch = 0;
  lean = 0;
  steer = 0;
  grounded = true;
  airTime = 0;
  surf = 2;
  vf = 0;
  vl = 0;
  comp = 0;
  private compV = 0;
  wheel = 0;
  squat = 0;
  rpm = 0.2;
  gear = 1;
  idx = -1;
  lat = 99;
  near = false;
  wet = 0;
  /** per-step events, cleared by the owner */
  land = 0;
  scrape = 0;
  crash = 0;
  splash = false;
  hitKind = 0;
  nx = 0;
  nz = 0;

  constructor(public st: SimStats, public wb: number) {}

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  place(x: number, y: number, z: number, yaw: number, v = 0) {
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.vx = Math.sin(yaw) * v;
    this.vz = Math.cos(yaw) * v;
    this.vf = v;
    this.vy = this.vl = this.yawRate = this.pitch = this.lean = this.steer = 0;
    this.grounded = true;
    this.airTime = 0;
    this.crash = this.land = this.scrape = 0;
    this.splash = false;
  }

  step(dt: number, c: Ctl, w: WorldData) {
    const st = this.st;
    let sx = Math.sin(this.yaw), cz = Math.cos(this.yaw);
    const h2 = this.wb / 2;
    const gF = w.ground(this.pos.x + sx * h2, this.pos.z + cz * h2, this.pos.y + 0.5);
    const hF = gF.h;
    const gR = w.ground(this.pos.x - sx * h2, this.pos.z - cz * h2, this.pos.y + 0.5);
    const hR = gR.h;
    this.surf = gR.surf;
    this.idx = gR.idx;
    this.lat = gR.lat;
    this.near = gR.near;
    const o = st.offroad;
    const s = this.surf;
    const gf = s === SURF.road ? 1 - this.wet * 0.2 : s === SURF.dirt ? lerp(0.62, 0.98, o) : s === SURF.grass ? lerp(0.48, 0.86, o) : s === SURF.sand ? lerp(0.42, 0.8, o) : lerp(0.45, 0.82, o);
    const tf = s === SURF.road ? 1 : s === SURF.dirt ? lerp(0.72, 1, o) : s === SURF.grass ? lerp(0.52, 0.9, o) : lerp(0.48, 0.86, o);

    let vf = this.vx * sx + this.vz * cz;
    let vl = this.vx * cz - this.vz * sx;
    this.steer = damp(this.steer, c.steer, 10, dt);

    if (this.grounded) {
      const top = st.top * tf * (c.nitro ? 1.24 : 1);
      let a = 0;
      if (c.throttle > 0) {
        const r = Math.max(0, vf) / top;
        a += c.throttle * (st.accel * (0.55 + 0.45 * gf) + (c.nitro ? 9 : 0)) * Math.max(0, 1 - r * r * r);
      }
      if (vf > top) a -= (vf - top) * 0.7;
      a -= Math.sign(vf) * (0.35 + Math.abs(vf) * (0.012 + (1 - tf) * 0.06)) * (c.throttle > 0.05 ? 0.35 : 1.5);
      if (c.brake > 0) a -= vf > 0.4 ? c.brake * 14.5 * (0.35 + 0.65 * gf) : vf > -4 ? c.brake * 4 : 0;
      if (c.hand && vf > 1) a -= 5 * gf;
      a -= 9.81 * Math.sin(this.pitch) * 0.72;
      const nv = vf + a * dt;
      vf = c.brake > 0 && vf > 0.4 && nv < 0 ? 0 : Math.abs(nv) < 0.05 && c.throttle < 0.05 ? 0 : nv;
      this.squat = damp(this.squat, clamp(a, -13, 20) * 0.0048 + (c.nitro ? 0.05 : 0), 7, dt);

      const aLat = st.grip * gf * (c.hand ? 1.05 : 1);
      const av = Math.abs(vf);
      const maxRate = Math.min(av * 0.42, aLat / Math.max(av, 4)) * (c.hand ? 1.7 : 1);
      this.yawRate = damp(this.yawRate, this.steer * maxRate * (vf < 0 ? -1 : 1), 8, dt);
    } else {
      this.yawRate = damp(this.yawRate, this.steer * 0.5, 1.2, dt);
      this.squat = damp(this.squat, 0, 3, dt);
    }

    // re-express the velocity against the new heading; grip bends it round
    const wx = sx * vf + cz * vl, wz = cz * vf - sx * vl;
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
    sx = Math.sin(this.yaw);
    cz = Math.cos(this.yaw);
    vf = wx * sx + wz * cz;
    vl = wx * cz - wz * sx;
    if (this.grounded) {
      const l0 = vl;
      vl *= Math.exp(-(c.hand ? 1.7 : 8.5) * gf * dt);
      const keep = (l0 * l0 - vl * vl) * 0.86;
      vf = Math.sign(vf) * Math.sqrt(vf * vf + Math.max(0, keep));
    }
    this.vf = vf;
    this.vl = vl;
    this.vx = sx * vf + cz * vl;
    this.vz = cz * vf - sx * vl;
    const px = this.pos.x, pz = this.pos.z;
    this.pos.x += this.vx * dt;
    this.pos.z += this.vz * dt;

    // ---- vertical
    const g = w.ground(this.pos.x, this.pos.z, this.pos.y + 0.5).h;
    const slope = Math.atan2(hF - hR, this.wb);
    if (this.grounded) {
      const rate = clamp((g - this.pos.y) / dt, -60, 60);
      const run = Math.hypot(this.pos.x - px, this.pos.z - pz);
      if (g - this.pos.y > 0.35 + run * 1.7) {
        // a wall rather than a slope
        this.pos.x = px;
        this.pos.z = pz;
        this.nx = -Math.sign(this.vx);
        this.nz = -Math.sign(this.vz);
        if (this.speed > 13) this.crash = Math.max(this.crash, this.speed);
        this.hitKind = 3;
        this.vx *= -0.2;
        this.vz *= -0.2;
      } else if (this.vy - rate > 2.6 && this.speed > 7) {
        this.grounded = false;
        this.airTime = 0;
        this.vy = Math.min(this.vy, 12);
        this.pos.y += this.vy * dt;
      } else {
        this.compV += (this.vy - rate) * -0.016;
        this.vy = damp(this.vy, rate, 13, dt);
        this.pos.y = g;
        this.pitch = damp(this.pitch, slope, 16, dt);
      }
    } else {
      this.airTime += dt;
      this.vy -= GRAV * dt;
      this.pos.y += this.vy * dt;
      this.pitch = damp(this.pitch, clamp(Math.atan2(this.vy, Math.max(6, Math.abs(vf))) * 0.75 + (c.brake - c.throttle * 0.3) * -0.12 + 0.05, -0.8, 0.8), 2.2, dt);
      if (this.pos.y <= g) {
        const into = Math.max(0, Math.sin(slope) * vf - this.vy);
        this.pos.y = g;
        this.grounded = true;
        this.land = Math.max(this.land, into);
        this.compV += into * 0.055;
        this.vy = Math.sin(slope) * vf * 0.6;
        if (into > 20 + st.offroad * 4) {
          this.crash = Math.max(this.crash, into);
          this.hitKind = 5;
        }
      }
    }
    if (g < -0.9 && this.pos.y < -0.55) this.splash = true;

    // suspension spring
    this.compV += (-this.comp * 170 - this.compV * 15) * dt;
    this.comp = clamp(this.comp + this.compV * dt, -0.05, 0.12);
    const tl = this.grounded ? clamp(Math.atan((this.vf * this.yawRate) / 9.81) * 0.95, -0.98, 0.98) : this.lean * 0.9;
    this.lean = damp(this.lean, tl, 9, dt);
    this.wheel += (this.vf / 0.33) * dt;

    // gearbox
    const r = Math.abs(this.vf) / st.top;
    let gr = this.gear;
    while (gr < 6 && r > G1[gr] * 1.0) gr++;
    while (gr > 1 && r < G1[gr - 1] * 0.86) gr--;
    this.gear = gr;
    const lo = G1[gr - 1] * 0.62, hi = G1[gr];
    const tr = this.grounded ? clamp(0.16 + ((r - lo) / (hi - lo)) * 0.82, 0.14, 1.04) : clamp(this.rpm + (c.throttle - 0.4) * dt * 2, 0.2, 1.05);
    this.rpm = damp(this.rpm, Math.max(tr, c.throttle * 0.34), 12, dt);

    this.rails(w);
    this.collide(w);
  }

  private rails(w: WorldData) {
    if (!this.near) return;
    const p = w.main, i = this.idx, al = Math.abs(this.lat);
    if (al < 7.7 || al > 9.2) return;
    const side = Math.sign(this.lat);
    if (!(side > 0 ? p.railL : p.railR)[i] || this.pos.y > p.y[i] + 1.3) return;
    const lx = p.tz[i] * side, lz = -p.tx[i] * side;
    const out = this.vx * lx + this.vz * lz;
    const push = al - 7.7;
    this.pos.x -= lx * push;
    this.pos.z -= lz * push;
    if (out > 0) {
      this.vx -= lx * out * 1.25;
      this.vz -= lz * out * 1.25;
      this.vx *= 0.993;
      this.vz *= 0.993;
      this.scrape = Math.max(this.scrape, out + 1);
      this.nx = lx;
      this.nz = lz;
      const along = Math.atan2(p.tx[i], p.tz[i]);
      const fwd = Math.abs(wrapAngle(this.yaw - along)) < Math.PI / 2 ? along : along + Math.PI;
      this.yaw += wrapAngle(fwd - this.yaw) * 0.1;
      if (out > 17) {
        this.crash = Math.max(this.crash, out);
        this.hitKind = 4;
      }
    }
  }

  private collide(w: WorldData) {
    const list = w.collidersAt(this.pos.x, this.pos.z);
    if (!list) return;
    for (const c of list) {
      if (this.pos.y > c.top) continue;
      let nx = 0, nz = 0, d = 0;
      if (c.box) {
        const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
        const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
        const ox = Math.abs(lx) - c.hx - 0.45, oz = Math.abs(lz) - c.hz - 0.45;
        if (ox > 0 || oz > 0) continue;
        let a = 0, b = 0;
        if (ox > oz) {
          a = Math.sign(lx);
          d = -ox;
        } else {
          b = Math.sign(lz);
          d = -oz;
        }
        nx = a * c.c + b * c.s;
        nz = -a * c.s + b * c.c;
      } else {
        const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
        const l = Math.hypot(dx, dz), R = c.r + 0.42;
        if (l >= R || l < 1e-4) continue;
        nx = dx / l;
        nz = dz / l;
        d = R - l;
      }
      this.bump(nx, nz, d, c.kind, 11.5);
    }
  }

  bump(nx: number, nz: number, depth: number, kind: number, limit: number) {
    this.pos.x += nx * depth;
    this.pos.z += nz * depth;
    const into = -(this.vx * nx + this.vz * nz);
    if (into <= 0) return;
    this.vx += nx * into * 1.3;
    this.vz += nz * into * 1.3;
    this.nx = -nx;
    this.nz = -nz;
    this.hitKind = kind;
    if (into > limit) this.crash = Math.max(this.crash, into);
    else this.scrape = Math.max(this.scrape, into);
  }
}

const tp = new THREE.Vector3();

export interface Pilot { hint: number; lane: number; skill: number }

/** Racing driver: pure pursuit for steering, corner-speed scan for throttle and brakes. */
export function drivePath(sim: BikeSim, w: WorldData, p: Path, pi: Pilot, c: Ctl, speedMul: number, dir = 1) {
  pi.hint = w.nearestOn(p, sim.pos.x, sim.pos.z, pi.hint, pi.hint < 0 ? 0 : 24);
  const s = pi.hint * p.ds;
  const v = Math.max(3, sim.vf);
  const look = 7 + v * 0.62;
  w.pathPoint(p, s + look * dir, pi.lane, tp);
  const want = Math.atan2(tp.x - sim.pos.x, tp.z - sim.pos.z);
  const err = wrapAngle(want - sim.yaw);
  c.steer = clamp(err * 2.7 - sim.yawRate * 0.12, -1, 1);
  const surf = p === w.main ? 1 - sim.wet * 0.2 : lerp(0.62, 0.98, sim.st.offroad);
  const aL = sim.st.grip * surf * (0.62 + 0.24 * pi.skill);
  let allow = sim.st.top * speedMul;
  for (let k = 0; k < 34; k++) {
    const i = (((pi.hint + k * dir) % p.n) + p.n) % p.n;
    const cv = Math.abs(p.k[i]);
    if (cv < 0.0015) continue;
    allow = Math.min(allow, Math.sqrt(aL / cv + 2 * 8.5 * k * p.ds));
  }
  allow *= Math.abs(err) > 0.7 ? 0.45 : 1;
  c.throttle = sim.vf < allow - 0.6 ? 1 : sim.vf < allow ? 0.35 : 0;
  c.brake = sim.vf > allow + 2.5 ? clamp((sim.vf - allow) / 8, 0.2, 1) : 0;
  c.hand = false;
  return s;
}
