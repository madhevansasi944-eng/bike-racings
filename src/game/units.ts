import * as THREE from 'three';
import { buildBike, buildWeapon, type BikeModel } from './bikeModel';
import { Rider, type Look } from './riderModel';
import { BikeSim, noCtl, type Ctl, type Pilot, type SimStats } from './sim';
import type { BikeStyle, WeaponId } from './data';
import { clamp, damp } from './math';
import type { WorldData } from './worldgen';

export type Team = 'player' | 'rival' | 'scav';

export interface UnitOpts {
  name: string;
  team: Team;
  style: BikeStyle;
  paint: number;
  look: Look;
  stats: SimStats;
  hp: number;
  ar: number;
  armour?: number;
  pods?: boolean;
  mines?: boolean;
  skill?: number;
  boss?: boolean;
  bounty?: number;
}

let uid = 1;
const V = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler();

export class Unit {
  id = uid++;
  name: string;
  team: Team;
  boss: boolean;
  sim: BikeSim;
  model: BikeModel;
  rider: Rider;
  hp: number;
  maxHp: number;
  ar: number;
  maxAr: number;
  bounty: number;
  ctl: Ctl = noCtl();
  pilot: Pilot;
  state: 'ride' | 'crash' = 'ride';
  dead = false;
  gone = false;
  crashT = 0;
  safe = 0;
  stall = 0;
  shield = 0;
  slow = 0;
  shootT = Math.random() * 2;
  burst = 0;
  meleeT = Math.random() * 2;
  laneT = 0;
  swing = 0;
  swingSide = 1;
  swingHit = false;
  aim: THREE.Vector3 | null = null;
  aimT = 0;
  prog = 0;
  lastS = 0;
  rank = 1;
  finish = 0;
  aggro = false;
  camp = -1;
  flank = Math.random() < 0.5 ? 1 : -1;
  off = 0;
  lastHit: Unit | null = null;
  private body = { p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), rest: 0 };
  private fall = 0;
  private fallSide = 1;
  private frontY: number;

  constructor(private scene: THREE.Scene, o: UnitOpts) {
    this.name = o.name;
    this.team = o.team;
    this.boss = !!o.boss;
    this.hp = this.maxHp = o.hp;
    this.ar = this.maxAr = o.ar;
    this.bounty = o.bounty ?? 200;
    this.pilot = { hint: -1, lane: 0, skill: o.skill ?? 0.8 };
    this.model = buildBike(o.style, o.paint, { armour: o.armour, pods: o.pods, mines: o.mines, scav: o.team === 'scav' });
    this.sim = new BikeSim(o.stats, this.model.wheelbase);
    this.rider = new Rider(o.look, this.model.anchors);
    this.model.root.rotation.order = 'YXZ';
    this.model.chassis.add(this.rider.group);
    this.frontY = this.model.front.position.y;
    this.setGun('smg');
    const bat = buildWeapon('bat');
    bat.visible = false;
    this.rider.bat = bat;
    this.rider.held.add(bat);
    scene.add(this.model.root);
  }

  setGun(id: WeaponId) {
    if (this.rider.gun) this.rider.held.remove(this.rider.gun);
    const g = buildWeapon(id === 'shotgun' || id === 'arc' ? id : 'smg');
    g.visible = false;
    this.rider.gun = g;
    this.rider.held.add(g);
  }

  get pos() {
    return this.sim.pos;
  }

  muzzleWorld(out: THREE.Vector3) {
    return this.model.chassis.localToWorld(out.copy(this.rider.muzzle));
  }

  wipeout(dead: boolean) {
    if (this.state === 'crash') {
      this.dead ||= dead;
      return;
    }
    this.state = 'crash';
    this.dead = dead;
    this.crashT = 0;
    this.fall = Math.abs(this.sim.lean);
    this.fallSide = this.sim.lean > 0 ? 1 : this.sim.lean < 0 ? -1 : Math.random() < 0.5 ? 1 : -1;
    this.swing = 0;
    this.aim = null;
    this.model.root.updateMatrixWorld(true);
    const g = this.rider.group;
    this.scene.attach(g);
    const b = this.body;
    b.q.copy(g.quaternion);
    b.p.copy(this.model.anchors.hip).applyQuaternion(b.q).add(g.position);
    const s = this.sim;
    b.v.set(s.vx * 0.82, 2.6 + Math.min(4, s.speed * 0.08) + Math.max(0, s.vy * 0.4), s.vz * 0.82);
    b.w.set((Math.random() - 0.2) * 7, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 7);
    b.rest = 0;
    this.sim.vx *= 0.7;
    this.sim.vz *= 0.7;
  }

  bodyPos() {
    return this.state === 'crash' ? this.body.p : V.copy(this.sim.pos).setY(this.sim.pos.y + 0.9);
  }

  remount() {
    this.state = 'ride';
    this.dead = false;
    this.crashT = 0;
    this.model.chassis.add(this.rider.group);
    this.rider.group.position.set(0, 0, 0);
    this.rider.group.quaternion.identity();
    this.rider.group.scale.set(1, 1, 1);
  }

  /** Loose rider and sliding bike after a crash. Returns slide speed for effects. */
  tumble(dt: number, w: WorldData) {
    this.crashT += dt;
    const s = this.sim, b = this.body;
    const g = w.ground(s.pos.x, s.pos.z, s.pos.y + 0.5).h;
    s.vy -= 12 * dt;
    s.pos.y += s.vy * dt;
    if (s.pos.y <= g) {
      s.pos.y = g;
      s.vy = Math.max(0, -s.vy * 0.25);
      const f = Math.exp(-1.25 * dt);
      s.vx *= f;
      s.vz *= f;
      const sp = s.speed;
      if (sp > 0.05) {
        const k = Math.max(0, sp - 5.5 * dt) / sp;
        s.vx *= k;
        s.vz *= k;
      }
    }
    s.pos.x += s.vx * dt;
    s.pos.z += s.vz * dt;
    s.yaw += this.fallSide * Math.min(5, s.speed * 0.16) * dt;
    this.fall = damp(this.fall, 1.36, 7, dt);

    b.v.y -= 12 * dt;
    b.p.addScaledVector(b.v, dt);
    const bg = w.ground(b.p.x, b.p.z, b.p.y + 0.4).h + 0.2;
    if (b.p.y < bg) {
      b.p.y = bg;
      if (b.v.y < -2) b.v.y *= -0.32;
      else b.v.y = 0;
      const f = Math.exp(-2.1 * dt);
      b.v.x *= f;
      b.v.z *= f;
      b.w.multiplyScalar(Math.exp(-3 * dt));
      b.rest += dt;
    }
    const wl = b.w.length();
    if (wl > 0.01) {
      Q.setFromAxisAngle(V.copy(b.w).divideScalar(wl), wl * dt);
      b.q.premultiply(Q);
    }
    if (b.rest > 0.25) {
      E.set(-Math.PI / 2, 0, 0);
      Q2.setFromAxisAngle(V.set(0, 1, 0), s.yaw).multiply(Q.setFromEuler(E));
      b.q.slerp(Q2, 1 - Math.exp(-3.5 * dt));
    }
    return s.speed;
  }

  sync(dt: number, t: number, night: boolean, braking: boolean) {
    const m = this.model, s = this.sim, r = m.root;
    r.position.copy(s.pos);
    if (this.state === 'crash') {
      r.rotation.set(-s.pitch * 0.4, s.yaw, -this.fallSide * this.fall);
      r.position.y += Math.sin(this.fall) * 0.17;
      const g = this.rider.group, b = this.body;
      g.quaternion.copy(b.q);
      g.position.copy(b.p).sub(V.copy(m.anchors.hip).applyQuaternion(b.q));
      this.rider.update(dt, { steer: 0, lean: 0, crouch: 0, brake: 0, aim: null, swing: 0, swingSide: 1, flail: clamp(1.2 - b.rest * 0.8, 0.12, 1), lookBack: false, t: t + this.id });
      return;
    }
    r.rotation.set(-s.pitch, s.yaw, -s.lean);
    m.chassis.position.y = -s.comp * 0.9;
    m.front.position.y = this.frontY + s.comp * 0.9;
    m.chassis.rotation.x = -s.squat;
    m.front.rotation.x = m.rear.rotation.x = s.wheel % 6.28318;
    const st = s.steer * clamp(0.5 - Math.abs(s.vf) * 0.014, 0.045, 0.5);
    m.setSteer(st);
    m.tail.emissiveIntensity = braking ? 7 : night ? 2.2 : 0.8;
    m.head.emissiveIntensity = night ? 7 : 1.6;
    let la: THREE.Vector3 | null = null;
    if (this.aim) {
      Q.copy(r.quaternion).invert();
      la = V.copy(this.aim).applyQuaternion(Q);
      // never aim back through the rider's own chest
      if (la.x > 0.5 && la.z < 0.3) la.set(0.5, la.y, 0.6);
      la.normalize();
    }
    this.rider.update(dt, {
      steer: st * 3, lean: -s.lean, crouch: clamp((s.vf / s.st.top - 0.45) * 2.2, 0, 1) * (this.ctl.throttle > 0.3 ? 1 : 0.4), brake: this.ctl.brake * clamp(s.vf / 12, 0, 1),
      aim: la, swing: this.swing, swingSide: this.swingSide, flail: 0, lookBack: false, t: t + this.id,
    });
  }

  setDetail(dist: number) {
    this.model.root.visible = dist < 1100;
    const c = dist < 130;
    this.rider.mesh.castShadow = c;
    this.rider.group.visible = dist < 700;
  }

  dispose() {
    this.scene.remove(this.model.root, this.rider.group);
    this.gone = true;
    this.rider.mesh.skeleton.dispose();
  }
}
