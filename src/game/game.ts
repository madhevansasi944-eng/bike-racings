import * as THREE from 'three';
import { WorldData, HALF, SURF, type Path } from './worldgen';
import { World, type Quality } from './world';
import { Sky, patchFog, SKIES } from './sky';
import { Post } from './post';
import { loadTextures, type Textures } from './textures';
import { Fx } from './fx';
import { Sound } from './audio';
import { Input } from './input';
import { Unit, type UnitOpts } from './units';
import { drivePath, type SimStats } from './sim';
import { buildBarrel, buildBeacon, buildCar, buildCrate, buildGantry, buildMine, buildRocket, buildTurret, CAR_DIM, type CarKind } from './props';
import { buildBike } from './bikeModel';
import { BIKES, EVENTS, GEAR, PAINTS, RIDER_NAMES, SCAV_NAMES, WEAPONS, gearCost, loadSave, weaponUpCost, writeSave, freshSave, type BikeStyle, type EventSpec, type GearId, type SaveData, type WeaponId } from './data';
import { clamp, damp, lerp, makeRng, smooth, wrapAngle } from './math';

export type Phase = 'loading' | 'error' | 'menu' | 'count' | 'play' | 'paused' | 'result';

export interface Hud {
  pos: number; total: number; left: number; time: number; hp: number; maxHp: number; ar: number; maxAr: number;
  weapon: WeaponId; ammo: Partial<Record<WeaponId, number>>; weapons: WeaponId[]; kits: number; shieldLvl: number; shieldCd: number; shieldOn: boolean;
  title: string; objective: string; objDist: number; objAng: number; kills: number; goal: number; clock: number; wrong: boolean; count: number; crashed: boolean;
  board: { name: string; gap: string; me: boolean; out: boolean }[]; cash: number; boss: { name: string; hp: number } | null;
}
export interface Toast { id: number; text: string; cash: number; tone: 'good' | 'bad' | 'info' }
export interface Result { won: boolean; rank: number; total: number; title: string; line: string; cash: number; kills: number; time: number; board: { name: string; time: string; me: boolean }[]; mode: EventSpec['mode'] }
export interface Ui { phase: Phase; load: { p: number; label: string }; save: SaveData; event: EventSpec | null; hud: Hud | null; toasts: Toast[]; result: Result | null; map: boolean; error: string }

interface Turret { root: THREE.Group; head: THREE.Group; pos: THREE.Vector3; hp: number; camp: number; cd: number; burst: number; dead: boolean }
interface Barrel { m: THREE.Object3D; pos: THREE.Vector3; dead: boolean }
interface Rocket { m: THREE.Object3D; v: THREE.Vector3; t: number; src: Unit; target: Unit | Turret | null; dmg: number; turn: number }
interface Mine { m: THREE.Object3D; t: number; src: Unit; dmg: number }
interface Pickup { m: THREE.Object3D; pos: THREE.Vector3; kind: 'ammo' | 'health' | 'nitro'; t: number }
interface Car { m: THREE.Object3D; kind: CarKind; s: number; dir: number; v: number; cruise: number; yaw: number; passed: boolean; pos: THREE.Vector3 }

export const QUALITY: Record<SaveData['quality'], Quality> = {
  low: { trees: 0.55, grass: 0, view: 0.65, shadow: 1024, shadowFar: 110, msaa: 0, bloom: false, dpr: 1 },
  medium: { trees: 0.8, grass: 0.55, view: 0.85, shadow: 1536, shadowFar: 160, msaa: 2, bloom: true, dpr: 1.25 },
  high: { trees: 1, grass: 1, view: 1.1, shadow: 2048, shadowFar: 230, msaa: 4, bloom: true, dpr: 1.6 },
};

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const DUST: [number, number, number][] = [[0.5, 0.5, 0.5], [0.52, 0.41, 0.29], [0.3, 0.27, 0.17], [0.6, 0.45, 0.3], [0.42, 0.4, 0.37]];

export class Game {
  ui: Ui;
  private subs = new Set<() => void>();
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1.6, 0.12, 9000);
  data = new WorldData();
  world!: World;
  sky!: Sky;
  post!: Post;
  fx!: Fx;
  snd = new Sound();
  input = new Input();
  tex!: Textures;
  q: Quality;

  units: Unit[] = [];
  me: Unit | null = null;
  private turrets: Turret[] = [];
  private barrels: Barrel[] = [];
  private rockets: Rocket[] = [];
  private mines: Mine[] = [];
  private pickups: Pickup[] = [];
  private cars: Car[] = [];
  private caches: { i: number; m: THREE.Object3D; b: THREE.Object3D; pos: THREE.Vector3 }[] = [];
  private beacons: { camp: number; m: THREE.Object3D }[] = [];
  private extras: THREE.Object3D[] = [];
  private route: Path | null = null;
  private ev: EventSpec | null = null;
  private evLen = 0;
  private time = 0;
  private clock = 0;
  private count = 0;
  private slowmo = 0;
  private kills = 0;
  private earned = 0;
  /** adventure money already written to the save */
  private banked = 0;
  private session = 0;
  private ammo: Partial<Record<WeaponId, number>> = {};
  weapon: WeaponId = 'smg';
  private cool = 0;
  private kits = 2;
  private shieldCd = 0;
  private shieldMesh!: THREE.Mesh;
  private nitro = 1;
  private lock: Unit | Turret | Barrel | null = null;
  private offT = 0;
  private wrongT = 0;
  private spawnT = 8;
  private hurt = 0;
  private fade = 0;
  private shake = 0;
  private camPos = new THREE.Vector3();
  private camVel = new THREE.Vector3();
  private camYaw = 0;
  private camMode = 0;
  private fov = 62;
  private headlight!: THREE.SpotLight;
  private menuBike: THREE.Object3D | null = null;
  private menuUnit: Unit | null = null;
  menuView: 'home' | 'garage' = 'home';
  private raf = 0;
  private lastT = 0;
  private T = 0;
  private hudT = 0;
  private slowFrames = 0;
  private scale = 1;
  private toastId = 1;
  private finished = false;
  private doneT = 0;
  private el!: HTMLCanvasElement;
  private ro: ResizeObserver | null = null;
  /** read by the HUD every frame without going through React */
  fast = { speed: 0, rpm: 0, gear: 1, nitro: 1, boosting: false, lock: false, lx: 0, ly: 0, lhp: 1, lname: '', ldist: 0, hit: 0, aimable: true };

  private fresh: boolean;

  constructor() {
    this.fresh = !localStorageHas();
    const save = loadSave();
    if (this.fresh && matchMedia('(pointer: coarse)').matches) save.quality = 'low';
    this.q = QUALITY[save.quality];
    this.snd.volume = save.volume;
    this.ui = { phase: 'loading', load: { p: 0, label: 'Loading textures' }, save, event: null, hud: null, toasts: [], result: null, map: false, error: '' };
  }

  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => void this.subs.delete(f);
  };
  getUi = () => this.ui;
  private set(p: Partial<Ui>) {
    this.ui = { ...this.ui, ...p };
    this.subs.forEach((f) => f());
  }
  private saveNow(p: Partial<SaveData>) {
    const save = { ...this.ui.save, ...p };
    writeSave(save);
    this.set({ save });
  }

  async init(canvas: HTMLCanvasElement) {
    this.el = canvas;
    try {
      patchFog();
      const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
      if (this.fresh && this.ui.save.quality === 'high') {
        // first run: start modestly on integrated or software graphics
        const gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
        const gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '');
        const quality = /swiftshader|llvmpipe|basic render/i.test(gpu) ? 'low' : /intel|mali|adreno|powervr|radeon\(tm\) graphics|vega \d+ /i.test(gpu) ? 'medium' : 'high';
        this.q = QUALITY[quality];
        this.set({ save: { ...this.ui.save, quality } });
      }
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFShadowMap;
      r.toneMapping = THREE.NoToneMapping;
      const step = async (p: number, label: string) => {
        this.set({ load: { p, label } });
        await new Promise((f) => setTimeout(f, 16));
      };
      await step(0.02, 'Loading textures');
      this.tex = await loadTextures();
      await document.fonts?.ready;
      await this.data.build(step);
      this.sky = new Sky(r, this.scene, this.tex.noise, this.q.shadow, this.q.shadowFar);
      this.world = new World(this.scene, r, this.data, this.tex, this.q);
      await this.world.build(step);
      await step(0.92, 'Warming up engines');
      this.fx = new Fx(this.scene, this.tex.puff);
      this.scene.add(this.camera);
      this.headlight = new THREE.SpotLight(0xfff0d8, 0, 190, 0.44, 0.75, 1.35);
      this.scene.add(this.headlight, this.headlight.target);
      this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1.55, 32, 20), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, k: { value: 0 } },
        vertexShader: 'varying vec3 vN,vV,vP; void main(){ vP=position; vec4 m=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-m.xyz; gl_Position=projectionMatrix*m; }',
        fragmentShader: 'uniform float t,k; varying vec3 vN,vV,vP; void main(){ float f=1.-abs(dot(normalize(vN),normalize(vV))); float h=.5+.5*sin(vP.y*26.-t*9.); gl_FragColor=vec4(vec3(.35,.75,1.)*(pow(f,2.4)*1.5+h*.05)*k,1.); }',
      }));
      this.shieldMesh.visible = false;
      this.scene.add(this.shieldMesh);
      this.post = new Post(r, this.scene, this.camera, this.q.msaa, this.q.bloom);
      this.input.attach(canvas);
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(canvas.parentElement ?? canvas);
      this.resize();
      this.toMenu();
      this.lastT = performance.now();
      this.loop(this.lastT);
    } catch (e) {
      console.error(e);
      this.set({ phase: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.input.detach();
    this.ro?.disconnect();
    this.renderer?.dispose();
  }

  private resize() {
    const p = this.el.parentElement!;
    const w = Math.max(2, p.clientWidth), h = Math.max(2, p.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.dpr) * this.scale);
    this.renderer.setSize(w, h, false);
    this.post.resize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ menu, shop
  toMenu() {
    this.clearEvent();
    this.input.enabled = false;
    this.applySky('golden');
    this.post.u.uFade.value = 0;
    this.post.u.uHurt.value = this.post.u.uGrey.value = this.post.u.uBlur.value = 0;
    this.set({ phase: 'menu', event: null, hud: null, result: null, toasts: [], map: false });
    this.refreshMenuBike();
  }

  private stats(id: string): SimStats {
    const b = BIKES.find((x) => x.id === id)!, g = this.ui.save.gear;
    return { top: b.top * (1 + g.engine * 0.04), accel: b.accel * (1 + g.engine * 0.06), grip: b.grip * (1 + g.tyres * 0.06), offroad: Math.min(1, b.offroad + g.tyres * 0.03), mass: b.mass };
  }

  private playerOpts(id: string): UnitOpts {
    const s = this.ui.save, b = BIKES.find((x) => x.id === id)!;
    return {
      name: 'You', team: 'player', style: b.style, paint: PAINTS[s.paint[id] ?? 0].hex, stats: this.stats(id), hp: b.hp, ar: s.gear.armour * 25, armour: s.gear.armour,
      pods: !!s.weapons.rocket, mines: !!s.weapons.mine, look: { jacket: 0x24282b, accent: PAINTS[s.paint[id] ?? 0].hex, helmet: 0xdedacd, pants: 0x1d2023 },
    };
  }

  refreshMenuBike(id = this.ui.save.bike) {
    if (this.menuUnit) this.menuUnit.dispose();
    if (this.menuBike) this.scene.remove(this.menuBike);
    this.menuUnit = null;
    this.menuBike = null;
    const p = this.data.main, i = Math.round(5150 / p.ds);
    const lat = -4.1;
    const x = p.x[i] + p.tz[i] * lat, z = p.z[i] - p.tx[i] * lat;
    const yaw = Math.atan2(p.tx[i], p.tz[i]) + 0.12;
    if (this.menuView === 'garage') {
      const o = this.playerOpts(id);
      const b = buildBike(o.style, o.paint, { armour: o.armour, pods: o.pods, mines: o.mines });
      b.root.position.set(x, p.y[i] + 0.03, z);
      b.root.rotation.y = yaw;
      b.setSteer(0.28);
      this.menuBike = b.root;
      this.scene.add(b.root);
    } else {
      const u = new Unit(this.scene, this.playerOpts(id));
      u.sim.place(x, p.y[i] + 0.03, z, yaw);
      this.menuUnit = u;
    }
    this.camPos.set(x, p.y[i], z);
    this.camYaw = yaw;
  }

  setMenuView(v: 'home' | 'garage', id?: string) {
    this.menuView = v;
    this.refreshMenuBike(id);
  }

  buyBike(id: string) {
    const s = this.ui.save, b = BIKES.find((x) => x.id === id)!;
    if (s.owned.includes(id)) this.saveNow({ bike: id });
    else if (s.cash >= b.price) {
      this.saveNow({ cash: s.cash - b.price, owned: [...s.owned, id], bike: id });
      this.snd.play('pickup', 0.7);
    }
    this.refreshMenuBike(id);
  }
  setPaint(id: string, i: number) {
    this.saveNow({ paint: { ...this.ui.save.paint, [id]: i } });
    this.refreshMenuBike(id);
  }
  buyWeapon(id: WeaponId) {
    const s = this.ui.save, w = WEAPONS.find((x) => x.id === id)!, lv = s.weapons[id] ?? 0;
    const cost = lv ? weaponUpCost(w, lv) : w.price;
    if (lv >= 3 || s.cash < cost) return;
    this.saveNow({ cash: s.cash - cost, weapons: { ...s.weapons, [id]: lv + 1 } });
    this.snd.play('pickup', 0.7);
    this.refreshMenuBike();
  }
  buyGear(id: GearId) {
    const s = this.ui.save, g = GEAR.find((x) => x.id === id)!, lv = s.gear[id];
    const cost = gearCost(g, lv);
    if (lv >= g.max || s.cash < cost) return;
    this.saveNow({ cash: s.cash - cost, gear: { ...s.gear, [id]: lv + 1 } });
    this.snd.play('pickup', 0.7);
    this.refreshMenuBike();
  }
  setVolume(v: number) {
    this.snd.setVolume(v);
    this.saveNow({ volume: v });
  }
  setQuality(q: SaveData['quality']) {
    this.saveNow({ quality: q });
  }
  resetSave() {
    const f = freshSave();
    this.saveNow({ ...f, quality: this.ui.save.quality, volume: this.ui.save.volume });
    this.refreshMenuBike();
  }
  markHelp() {
    if (!this.ui.save.seenHelp) this.saveNow({ seenHelp: true });
  }
  click() {
    this.snd.start();
    this.snd.play('click', 0.6);
  }
  podiums() {
    return Object.values(this.ui.save.wins).filter((r) => r <= 3).length;
  }

  // ------------------------------------------------------------ events
  private applySky(id: keyof typeof SKIES) {
    this.sky.set(id);
    const p = this.sky.preset;
    this.world.syncSky(this.sky.mat, p.sunI, p.wet, p.night);
    const amb = new THREE.Color(p.horizon).multiplyScalar(p.env * 0.75), sun = new THREE.Color(p.sun).multiplyScalar(p.sunI * 0.17);
    this.fx.setSky(amb, sun, id === 'storm');
    this.post.u.uRain.value = 0;
  }

  private clearEvent() {
    this.session++;
    this.units.forEach((u) => u.dispose());
    this.units = [];
    this.me = null;
    this.menuUnit?.dispose();
    this.menuUnit = null;
    if (this.menuBike) this.scene.remove(this.menuBike);
    this.menuBike = null;
    for (const o of [...this.turrets.map((t) => t.root), ...this.barrels.map((b) => b.m), ...this.rockets.map((r) => r.m), ...this.mines.map((m) => m.m), ...this.pickups.map((p) => p.m), ...this.cars.map((c) => c.m), ...this.caches.flatMap((c) => [c.m, c.b]), ...this.beacons.map((b) => b.m), ...this.extras]) this.scene.remove(o);
    this.turrets = [];
    this.barrels = [];
    this.rockets = [];
    this.mines = [];
    this.pickups = [];
    this.cars = [];
    this.caches = [];
    this.beacons = [];
    this.extras = [];
    this.lock = null;
    this.shieldMesh.visible = false;
    this.headlight.intensity = 0;
    this.fx.clear();
    this.snd.drive(false, 0, 0, 0, 0, 1, false, null, false);
  }

  start(id: string) {
    const ev = EVENTS.find((e) => e.id === id)!;
    this.snd.start();
    this.clearEvent();
    this.ev = ev;
    this.applySky(ev.sky);
    this.post.u.uRain.value = ev.sky === 'storm' ? 1 : 0;
    const save = this.ui.save;
    const route = (this.route = ev.route === 'main' ? this.data.main : this.data.trail);
    this.evLen = ev.length < 0 ? route.len : ev.length;
    this.time = 0;
    this.clock = ev.par ?? 0;
    this.kills = 0;
    this.earned = this.banked = 0;
    this.kits = 2;
    this.shieldCd = 0;
    this.nitro = 1;
    this.hurt = this.fade = this.shake = 0;
    this.offT = this.wrongT = 0;
    this.finished = false;
    this.doneT = 0;
    this.spawnT = 6;
    this.slowmo = 0;
    this.ammo = {};
    for (const w of WEAPONS) if (save.weapons[w.id]) this.ammo[w.id] = Math.round(w.ammo * (1 + (save.weapons[w.id]! - 1) * 0.25));
    this.weapon = 'smg';
    const rng = makeRng(ev.id.length * 997 + Math.floor(Math.random() * 1e6));

    const me = (this.me = new Unit(this.scene, this.playerOpts(save.bike)));
    this.units.push(me);
    if (ev.mode === 'race') {
      const styles: BikeStyle[] = ev.route === 'trail' ? ['scrambler'] : ev.skill > 0.88 ? ['sport', 'hyper', 'cruiser', 'sport'] : ['sport', 'scrambler', 'cruiser'];
      const names = [...RIDER_NAMES].sort(() => rng() - 0.5);
      const mine = this.stats(save.bike);
      for (let i = 0; i < ev.rivals; i++) {
        const st = styles[i % styles.length], base = BIKES.find((b) => b.style === st)!;
        const paint = PAINTS[Math.floor(rng() * PAINTS.length)].hex;
        const u = new Unit(this.scene, {
          name: names[i], team: 'rival', style: st, paint, hp: 80 + ev.skill * 30, ar: 0, skill: ev.skill - 0.1 + rng() * 0.16, bounty: 250,
          stats: { top: lerp(base.top, mine.top, 0.65) * (0.95 + rng() * 0.05), accel: lerp(base.accel, mine.accel, 0.5), grip: Math.max(base.grip, mine.grip * 0.95), offroad: 0.92, mass: base.mass },
          look: { jacket: [0x2b2f33, 0x40372c, 0x24333f, 0x3a2424, 0x4a4b45][i % 5], accent: paint, helmet: [paint, 0x1a1c1e, 0xc9c4b5][i % 3], pants: [0x1d2023, 0x2c2a26][i % 2] },
        });
        this.units.push(u);
      }
      this.units.forEach((u, i) => {
        const slot = u === me ? this.units.length - 1 : i - 1;
        const back = 5 + Math.floor(slot / 2) * 6.5 + (slot % 2) * 2.5, lat = (slot % 2 ? -1 : 1) * (ev.route === 'main' ? 2.4 : 1.6);
        const yaw = this.data.pathPoint(route, ev.start - back, lat, A);
        u.sim.place(A.x, this.data.ground(A.x, A.z, A.y + 1).h, A.z, yaw);
        u.pilot.lane = lat;
        u.pilot.hint = -1;
        u.prog = -back;
        u.lastS = ev.start - back;
      });
      [...this.units].sort((a, b) => b.prog - a.prog).forEach((u, i) => (u.rank = i + 1));
      const gate = (s: number, label: string) => {
        const g = buildGantry(label, ev.route === 'main' ? 15 : 10);
        g.rotation.y = this.data.pathPoint(route, s, 0, A);
        g.position.copy(A);
        this.scene.add(g);
        this.extras.push(g);
      };
      if (ev.length < 0) gate(ev.start, 'IRON PASS TT');
      else {
        gate(ev.start, 'START');
        gate(ev.start + ev.length, 'FINISH');
      }
      this.count = 3.6;
    } else {
      const yaw = this.data.pathPoint(route, ev.start, -3, A);
      me.sim.place(A.x, A.y, A.z, yaw);
      this.count = ev.mode === 'hunt' ? 3.6 : 0;
      if (ev.mode === 'hunt') for (let i = 0; i < ev.rivals; i++) this.spawnScav(ev.start + 60 + i * 26, i % 2 ? 2.6 : -2.6, false);
    }
    if (ev.mode === 'adventure') this.setupAdventure();
    this.setupTraffic(ev.traffic);
    this.setupPickups();
    me.safe = 3;
    this.camYaw = me.sim.yaw;
    A.set(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    this.camPos.copy(me.pos).addScaledVector(A, -6).setY(me.pos.y + 2.4);
    this.input.enabled = true;
    this.input.taps = [];
    this.input.held.clear();
    this.set({ phase: this.count > 0 ? 'count' : 'play', event: ev, result: null, toasts: [], map: false });
    if (ev.mode === 'adventure') this.toast(save.camps.length >= 5 ? 'The warlord is on the loop road. Find him.' : 'Ride to a red beacon and clear the camp.', 0, 'info');
    this.pushHud();
  }

  private spawnScav(s: number, lat: number, elite: boolean, path = this.data.main, boss = false) {
    const st: BikeStyle = boss ? 'cruiser' : Math.random() < 0.6 ? 'scrambler' : 'cruiser';
    const mine = this.stats(this.ui.save.bike);
    const u = new Unit(this.scene, {
      name: boss ? 'Warlord Kade' : SCAV_NAMES[Math.floor(Math.random() * SCAV_NAMES.length)], team: 'scav', style: st, paint: boss ? 0x5c0f0a : [0x6a4326, 0x54583c, 0x3b3f42][Math.floor(Math.random() * 3)],
      hp: boss ? 1900 : elite ? 105 : 70, ar: 0, armour: boss ? 4 : elite ? 2 : 0, pods: boss, boss, bounty: boss ? 15000 : elite ? 350 : 220, skill: 0.88,
      stats: { top: mine.top * (boss ? 0.93 : 0.98), accel: Math.max(13, mine.accel), grip: mine.grip, offroad: 0.95, mass: boss ? 420 : 210 },
      look: { jacket: boss ? 0x2a0f0c : [0x3f3022, 0x33352a, 0x2b2624][Math.floor(Math.random() * 3)], accent: 0x7d1f16, helmet: boss ? 0x6a1a12 : 0x4b4a47, pants: 0x2b2621, scav: true },
    });
    const yaw = this.data.pathPoint(path, s, lat, A);
    u.sim.place(A.x, this.data.ground(A.x, A.z, A.y + 1).h, A.z, yaw, 14);
    this.units.push(u);
    return u;
  }

  private setupAdventure() {
    const save = this.ui.save;
    this.data.camps.forEach((c, ci) => {
      if (save.camps.includes(ci)) return;
      for (let i = 0; i < 3; i++) {
        const a = c.yaw + [0.02, 2.2, -2.2][i], d = [9, 13, 13][i];
        const x = c.x + Math.sin(a) * d, z = c.z + Math.cos(a) * d;
        const t = buildTurret();
        t.root.position.set(x, this.data.heightAt(x, z), z);
        t.root.rotation.y = c.yaw;
        this.scene.add(t.root);
        this.turrets.push({ ...t, pos: new THREE.Vector3(x, t.root.position.y + 1.4, z), hp: 85, camp: ci, cd: 1 + i * 0.5, burst: 0, dead: false });
      }
      for (let i = 0; i < 6; i++) {
        const a = c.yaw + 0.9 + i * 0.9, d = 11 + (i % 3) * 3;
        const x = c.x + Math.sin(a) * d, z = c.z + Math.cos(a) * d;
        const m = buildBarrel();
        m.position.set(x, this.data.heightAt(x, z), z);
        this.scene.add(m);
        this.barrels.push({ m, pos: m.position.clone().setY(m.position.y + 0.45), dead: false });
      }
      for (let i = 0; i < 2; i++) {
        const u = this.spawnScav(0, 0, ci > 2, this.data.main);
        const a = c.yaw + (i ? 0.5 : -0.5);
        const x = c.x + Math.sin(a) * 17, z = c.z + Math.cos(a) * 17;
        u.sim.place(x, this.data.heightAt(x, z), z, c.yaw + i);
        u.camp = ci;
      }
      const b = buildBeacon(0xff3a22);
      b.position.set(c.x, c.y, c.z);
      this.scene.add(b);
      this.beacons.push({ camp: ci, m: b });
    });
    this.data.caches.forEach((c, i) => {
      if (save.caches.includes(i)) return;
      const m = buildCrate('cache'), b = buildBeacon(0xffc53a, 26, 0.8);
      m.position.set(c.x, c.y, c.z);
      m.rotation.y = i;
      b.position.copy(m.position);
      this.scene.add(m, b);
      this.caches.push({ i, m, b, pos: m.position });
    });
    if (save.camps.length >= 5 && !save.warlord) this.spawnBoss();
  }

  private spawnBoss() {
    const p = this.data.main;
    const s = this.data.nearestOn(p, this.me!.pos.x, this.me!.pos.z) * p.ds + 900;
    this.spawnScav(s, -2.5, true, p, true);
    for (const l of [-2, 2]) this.spawnScav(s - 14, l, true);
  }

  private setupTraffic(n: number) {
    const cols = [0xb9b5a8, 0x2c3e50, 0x7a1f1a, 0x4d5a45, 0x1b1d20, 0xc9b458];
    for (let i = 0; i < n; i++) {
      const kind: CarKind = i % 5 === 4 ? 'truck' : i % 3 === 1 ? 'pickup' : 'sedan';
      const m = buildCar(kind, cols[i % cols.length]);
      this.scene.add(m);
      const c: Car = { m, kind, s: 0, dir: i % 2 ? 1 : -1, v: 0, cruise: 17 + Math.random() * 7, yaw: 0, passed: false, pos: m.position };
      this.placeCar(c, 160 + (i / n) * 900);
      this.cars.push(c);
    }
  }
  private placeCar(c: Car, ahead: number) {
    const p = this.data.main, me = this.me!;
    c.s = this.data.nearestOn(p, me.pos.x, me.pos.z) * p.ds + ahead;
    c.v = c.cruise;
    c.passed = false;
  }

  private setupPickups() {
    const add = (p: Path, s: number, lat: number, kind: Pickup['kind']) => {
      this.data.pathPoint(p, s, lat, A);
      const m = buildCrate(kind);
      m.position.set(A.x, this.data.ground(A.x, A.z, A.y + 1).h + 0.25, A.z);
      this.scene.add(m);
      this.pickups.push({ m, pos: m.position.clone(), kind, t: 0 });
    };
    const kinds: Pickup['kind'][] = ['ammo', 'nitro', 'health', 'ammo', 'nitro'];
    let k = 0;
    for (let s = 260; s < this.data.main.len; s += 410) add(this.data.main, s, [-3.6, 0, 3.6][k % 3], kinds[k++ % 5]);
    for (let s = 330; s < this.data.trail.len; s += 470) add(this.data.trail, s, k % 2 ? 1.5 : -1.5, kinds[k++ % 5]);
  }

  toast(text: string, cash = 0, tone: Toast['tone'] = 'good') {
    const id = this.toastId++;
    if (cash && this.ev?.mode === 'adventure') {
      this.banked += cash;
      this.saveNow({ cash: this.ui.save.cash + cash });
    } else if (cash) this.earned += cash;
    // repeat messages add up instead of stacking
    const same = this.ui.toasts.find((t) => t.text === text);
    this.set({ toasts: [...this.ui.toasts.filter((t) => t !== same).slice(-2), { id, text, cash: cash + (same?.cash ?? 0), tone }] });
    setTimeout(() => this.set({ toasts: this.ui.toasts.filter((t) => t.id !== id) }), 3200);
  }

  pause(on: boolean) {
    if (on && (this.ui.phase === 'play' || this.ui.phase === 'count')) {
      this.input.enabled = false;
      this.input.held.clear();
      this.snd.drive(false, 0, 0, 0, 0, 1, false, null, false);
      this.set({ phase: 'paused' });
    } else if (!on && this.ui.phase === 'paused') {
      this.input.enabled = true;
      this.input.taps = [];
      this.set({ phase: this.count > 0 ? 'count' : 'play', map: false });
    }
  }
  quit() {
    this.earned = 0;
    this.toMenu();
  }

  // ------------------------------------------------------------ combat
  private hostile(a: Unit, b: Unit) {
    return a !== b && a.team !== b.team && b.state === 'ride' && !b.gone;
  }

  private damage(u: Unit, amt: number, src: Unit | null, shove?: THREE.Vector3) {
    if (u.state !== 'ride' || u.gone || u.safe > 0) return;
    if (u.shield > 0) {
      this.fx.sparks(A.copy(u.pos).setY(u.pos.y + 1), 3);
      return;
    }
    if (src) u.lastHit = src;
    const soak = Math.min(u.ar, amt * 0.65);
    u.ar -= soak;
    u.hp -= amt - soak;
    u.aggro = true;
    if (shove && !u.boss) {
      u.sim.vx += shove.x;
      u.sim.vz += shove.z;
    }
    if (u === this.me) {
      this.hurt = Math.min(1, this.hurt + amt * 0.022);
      this.shake = Math.min(1, this.shake + amt * 0.012);
    } else if (src === this.me) this.fast.hit = 1;
    if (u.hp <= 0) this.wreck(u, src, true);
  }

  private wreck(u: Unit, src: Unit | null, dead: boolean) {
    if (u.state === 'crash' || u.safe > 0) return;
    const s = u.sim;
    u.wipeout(dead);
    A.copy(u.pos).setY(u.pos.y + 0.6);
    const pan = this.panOf(u.pos);
    this.snd.play('crash', this.volOf(u.pos) * 0.9, 1, pan);
    this.fx.sparks(A, 22, s.vx * 0.5, s.vz * 0.5);
    this.fx.dust(A, DUST[s.surf], 0.5, s.vx * 0.3, s.vz * 0.3, 1.6);
    if (dead && u !== this.me && Math.random() < 0.55) this.explode(A, 5, 0, src);
    if (u === this.me) {
      this.shake = 1;
      this.slowmo = 0.55;
      if (dead) this.toast('Wrecked', 0, 'bad');
    } else if (src === this.me || (u.lastHit === this.me && dead)) {
      if (dead) {
        this.kills++;
        this.slowmo = Math.max(this.slowmo, 0.16);
        this.nitro = Math.min(1, this.nitro + 0.25);
        this.toast(u.boss ? `${u.name} is down` : `Took out ${u.name}`, u.bounty);
        if (u.boss) {
          this.saveNow({ warlord: true });
          this.explode(A, 9, 0, null);
          const run = this.session;
          setTimeout(() => run === this.session && this.finish(true), 3500);
        }
      } else this.toast(`${u.name} went down`, 100);
    }
  }

  private volOf(p: THREE.Vector3) {
    return clamp(1.15 / (1 + (p.distanceTo(this.camera.position) / 26) ** 1.5), 0, 1);
  }
  private panOf(p: THREE.Vector3) {
    A.subVectors(p, this.camera.position);
    C.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const d = A.length();
    const r = d > 0.5 ? A.dot(C) / d : 0;
    A.copy(p);
    return r * 0.8;
  }

  explode(at: THREE.Vector3, radius: number, dmg: number, src: Unit | null) {
    const p = at.clone();
    this.fx.explode(p, clamp(radius / 7, 0.55, 1.4));
    const v = this.volOf(p);
    this.snd.play('boom', Math.min(1, v * 1.4), 1, this.panOf(p));
    this.shake = Math.min(1.2, this.shake + clamp(1 - p.distanceTo(this.camera.position) / 45, 0, 1) * 0.9);
    if (dmg <= 0) return;
    for (const u of this.units) {
      if (u === src || u.state !== 'ride') continue;
      const d = u.pos.distanceTo(p);
      if (d > radius) continue;
      const k = 1 - (d / radius) * 0.75;
      B.subVectors(u.pos, p).setY(0).normalize().multiplyScalar(k * 7);
      u.sim.grounded = false;
      u.sim.vy = Math.max(u.sim.vy, 3.5 * k);
      this.damage(u, dmg * k * (src && src.team === u.team ? 0.4 : 1), src, B.clone());
    }
    for (const t of this.turrets) if (!t.dead && t.pos.distanceTo(p) < radius + 0.6 && (!src || src.team === 'player')) this.hitTurret(t, dmg);
    for (const b of this.barrels) if (!b.dead && b.pos.distanceTo(p) < radius) {
      b.dead = true;
      setTimeout(() => this.popBarrel(b, src), 90 + Math.random() * 130);
    }
  }
  private popBarrel(b: Barrel, src: Unit | null) {
    if (!b.m.parent) return;
    b.dead = true;
    this.scene.remove(b.m);
    this.explode(b.pos, 8, 95, src);
  }
  private hitTurret(t: Turret, dmg: number) {
    if (t.dead) return;
    t.hp -= dmg;
    this.fast.hit = 1;
    if (t.hp > 0) return;
    t.dead = true;
    this.explode(t.pos, 4, 0, null);
    t.head.rotation.x = 0.5;
    t.head.position.y = 1.05;
    this.toast('Gun nest destroyed', 300);
    this.checkCamp(t.camp);
  }
  private checkCamp(ci: number) {
    if (ci < 0 || this.ui.save.camps.includes(ci)) return;
    if (this.turrets.some((t) => t.camp === ci && !t.dead)) return;
    const camps = [...this.ui.save.camps, ci];
    this.toast(`${this.data.camps[ci].name} cleared`, 2500);
    this.snd.play('go', 0.7);
    this.saveNow({ camps });
    this.beacons = this.beacons.filter((b) => {
      if (b.camp === ci) this.scene.remove(b.m);
      return b.camp !== ci;
    });
    if (this.me) {
      this.me.hp = Math.min(this.me.maxHp, this.me.hp + 50);
      this.kits++;
    }
    if (camps.length >= 5 && !this.ui.save.warlord) {
      const run = this.session;
      setTimeout(() => {
        if (run !== this.session || !this.me) return;
        this.spawnBoss();
        this.toast('Warlord Kade is riding. Hunt him down.', 0, 'bad');
      }, 2500);
    }
  }

  /** Straight shot: first thing hit along the ray. */
  private ray(from: THREE.Vector3, dir: THREE.Vector3, range: number, src: Unit) {
    let best = range, hit: { u?: Unit; t?: Turret; b?: Barrel; g?: boolean; c?: boolean } = {};
    const test = (p: THREE.Vector3, y: number, r: number) => {
      const dx = p.x - from.x, dy = p.y + y - from.y, dz = p.z - from.z;
      const t = dx * dir.x + dy * dir.y + dz * dir.z;
      if (t < 0 || t > best) return -1;
      return dx * dx + dy * dy + dz * dz - t * t < r * r ? t : -1;
    };
    for (const u of this.units) if (this.hostile(src, u)) {
      const t = test(u.pos, 0.85, u.boss ? 1 : 0.78);
      if (t >= 0) {
        best = t;
        hit = { u };
      }
    }
    for (const t of this.turrets) if (!t.dead) {
      const d = test(t.pos, 0, 0.95);
      if (d >= 0) {
        best = d;
        hit = { t };
      }
    }
    for (const b of this.barrels) if (!b.dead) {
      const d = test(b.pos, 0, 0.5);
      if (d >= 0) {
        best = d;
        hit = { b };
      }
    }
    for (const c of this.cars) {
      const d = test(c.pos, 0.8, 1.25);
      if (d >= 0) {
        best = d;
        hit = { c: true };
      }
    }
    for (let d = 5; d < best; d += 5) {
      const y = from.y + dir.y * d;
      const x = from.x + dir.x * d, z = from.z + dir.z * d;
      if (y < this.data.heightAt(x, z)) {
        best = d;
        hit = { g: true };
        break;
      }
    }
    return { d: best, ...hit };
  }

  private fire(dt: number) {
    const me = this.me!;
    this.cool -= dt;
    const w = WEAPONS.find((x) => x.id === this.weapon)!;
    const lv = this.ui.save.weapons[this.weapon] ?? 1;
    const dmg = w.dmg * (1 + (lv - 1) * 0.3);
    // aim direction
    const from = A.copy(me.pos).setY(me.pos.y + 1.25).clone();
    const fwd = new THREE.Vector3(Math.sin(me.sim.yaw), Math.sin(me.sim.pitch) * 0.9, Math.cos(me.sim.yaw)).normalize();
    let dir = fwd.clone();
    if (this.lock && w.id !== 'mine') {
      const tp = this.lock instanceof Unit ? B.copy(this.lock.pos).setY(this.lock.pos.y + 0.85) : B.copy(this.lock.pos);
      dir = tp.clone().sub(from).normalize();
    }
    const trying = this.input.is('fire') && me.state === 'ride';
    if (trying && w.id !== 'mine' && w.id !== 'rocket') {
      me.aim = dir;
      me.aimT = 0.5;
    } else if ((me.aimT -= dt) <= 0) me.aim = null;
    else if (me.aim) me.aim = dir;
    if (!trying || this.cool > 0) return;
    if ((this.ammo[w.id] ?? 0) <= 0) {
      this.cool = 0.35;
      this.snd.play('empty', 0.6);
      const alt = WEAPONS.find((x) => (this.ammo[x.id] ?? 0) > 0 && x.id !== 'mine');
      if (alt) this.pick(alt.id);
      return;
    }
    this.cool = 1 / w.rate;
    this.ammo[w.id]! -= 1;
    const mz = me.muzzleWorld(new THREE.Vector3());
    if (w.id === 'smg' || w.id === 'shotgun') {
      if (mz.distanceTo(from) > 2) mz.copy(from);
      this.snd.play(w.id === 'smg' ? 'shot' : 'shotgun', w.id === 'smg' ? 0.42 : 0.8);
      this.fx.emit({ x: mz.x, y: mz.y, z: mz.z, vx: me.sim.vx + dir.x * 4, vy: 0, vz: me.sim.vz + dir.z * 4, life: 0.05, s0: 0.2 * (w.id === 'smg' ? 1 : 2), s1: 0.34 * (w.id === 'smg' ? 1 : 1.7), col: [5, 2.8, 1], a: 0.9, glow: true }, 2);
      this.fx.flash(mz, 0xffb060, w.id === 'smg' ? 9 : 26, 0.06);
      this.shake = Math.max(this.shake, w.id === 'smg' ? 0.07 : 0.25);
      const hitU = new Map<Unit, number>();
      for (let i = 0; i < w.pellets; i++) {
        const d = dir.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 2).multiplyScalar(w.spread)).normalize();
        const h = this.ray(from, d, w.range, me);
        const end = from.clone().addScaledVector(d, h.d);
        this.fx.line(mz, end, 0.016, 0.06, 2, 1.25, 0.5);
        if (h.u) {
          hitU.set(h.u, (hitU.get(h.u) ?? 0) + 1);
          this.fx.sparks(end, 4, h.u.sim.vx, h.u.sim.vz);
        } else if (h.t) {
          this.hitTurret(h.t, dmg);
          this.fx.sparks(end, 4);
        } else if (h.b) this.popBarrel(h.b, me);
        else if (h.g) this.fx.dust(end, DUST[3], 0.45, 0, 0, 0.6);
        else if (h.c) this.fx.sparks(end, 5);
      }
      for (const [u, n] of hitU) {
        const push = w.id === 'shotgun' ? n * 1.1 : 0.12;
        this.damage(u, dmg * n, me, dir.clone().setY(0).multiplyScalar(push));
      }
      if (hitU.size) this.snd.play('clang', 0.28);
    } else if (w.id === 'rocket') {
      this.launch(me, this.lock && !(this.lock instanceof Unit && this.lock.gone) ? (this.lock as Unit | Turret) : null, dir, dmg, 3.4);
    } else if (w.id === 'mine') {
      const m = buildMine();
      m.position.set(me.pos.x - fwd.x * 1.6, 0, me.pos.z - fwd.z * 1.6);
      m.position.y = this.data.ground(m.position.x, m.position.z, me.pos.y + 1).h;
      this.scene.add(m);
      this.mines.push({ m, t: 0, src: me, dmg });
      this.snd.play('thud', 0.6, 1.5);
    } else {
      let cur = this.lock && !('m' in this.lock) ? (this.lock as Unit | Turret) : null;
      this.snd.play('arc', 0.8);
      if (mz.distanceTo(from) > 2) mz.copy(from);
      if (!cur || cur.pos.distanceTo(me.pos) > w.range) {
        this.fx.bolt(mz, from.clone().addScaledVector(dir, 14));
        return;
      }
      const seen = new Set<object>();
      let at = mz;
      for (let k = 0; k < 4 && cur; k++) {
        seen.add(cur);
        const p: THREE.Vector3 = cur instanceof Unit ? cur.pos.clone().setY(cur.pos.y + 0.8) : cur.pos.clone();
        this.fx.bolt(at, p);
        this.fx.sparks(p, 10);
        if (cur instanceof Unit) {
          cur.stall = 1.7;
          this.damage(cur, dmg * (1 - k * 0.15), me);
        } else this.hitTurret(cur, dmg * 1.4);
        at = p;
        const pool: (Unit | Turret)[] = [...this.units.filter((u) => this.hostile(me, u)), ...this.turrets.filter((t) => !t.dead)];
        cur = pool.filter((o) => !seen.has(o) && o.pos.distanceTo(p) < 24).sort((x, y) => x.pos.distanceTo(p) - y.pos.distanceTo(p))[0] ?? null;
      }
    }
  }

  private launch(src: Unit, target: Unit | Turret | null, dir: THREE.Vector3, dmg: number, turn: number) {
    const m = buildRocket();
    const side = src.id % 2 ? 1 : -1;
    m.position.copy(src.pos).add(C.set(Math.cos(src.sim.yaw) * 0.32 * side, 1, -Math.sin(src.sim.yaw) * 0.32 * side));
    const v = dir.clone().add(C.set(0, 0.06, 0)).normalize().multiplyScalar(Math.max(38, src.sim.speed + 24));
    this.scene.add(m);
    this.rockets.push({ m, v, t: 0, src, target, dmg, turn });
    this.snd.play('rocket', 0.8 * (src === this.me ? 1 : this.volOf(src.pos)), 1, src === this.me ? 0 : this.panOf(src.pos));
  }

  private pick(id: WeaponId) {
    if (!this.ui.save.weapons[id] || this.weapon === id) return;
    this.weapon = id;
    this.me?.setGun(id);
    this.snd.play('click', 0.5, 0.8);
  }

  private melee(u: Unit, side: number) {
    if (u.swing > 0 || u.state !== 'ride') return;
    u.swing = 0.001;
    u.swingSide = side;
    u.swingHit = false;
    this.snd.play('whoosh', u === this.me ? 0.6 : this.volOf(u.pos) * 0.5);
  }
  private stepSwing(u: Unit, dt: number) {
    if (u.swing <= 0) return;
    u.swing += dt / 0.42;
    if (u.swing > 0.35 && !u.swingHit) {
      const sx = Math.sin(u.sim.yaw), cz = Math.cos(u.sim.yaw);
      const lvl = u === this.me ? this.ui.save.gear.bat : 0;
      for (const o of this.units) {
        if (!this.hostile(u, o)) continue;
        const dx = o.pos.x - u.pos.x, dz = o.pos.z - u.pos.z;
        const f = dx * sx + dz * cz, l = (dx * cz - dz * sx) * u.swingSide;
        if (l < -0.2 || l > 2.7 + lvl * 0.2 || Math.abs(f) > 2 || Math.abs(o.pos.y - u.pos.y) > 1.6) continue;
        u.swingHit = true;
        const push = C.set(cz * u.swingSide, 0, -sx * u.swingSide).multiplyScalar(5.5 * clamp(u.sim.st.mass / o.sim.st.mass, 0.6, 1.6)).clone();
        this.damage(o, u === this.me ? 34 * (1 + lvl * 0.3) : 11, u, push);
        this.snd.play('thud', this.volOf(o.pos) * 1.2);
        this.snd.play('clang', this.volOf(o.pos) * 0.4, 0.7);
        this.fx.sparks(B.copy(o.pos).setY(o.pos.y + 1), 9, o.sim.vx, o.sim.vz);
        if (u === this.me || o === this.me) this.shake = Math.max(this.shake, 0.4);
        break;
      }
    }
    if (u.swing >= 1) u.swing = 0;
  }

  private findLock() {
    const me = this.me!;
    const w = WEAPONS.find((x) => x.id === this.weapon)!;
    const range = w.id === 'mine' ? 60 : w.range;
    const cone = w.id === 'shotgun' || w.id === 'arc' ? 1.25 : 0.62;
    let best: Unit | Turret | Barrel | null = null, bs = 1e9;
    const look = (o: Unit | Turret | Barrel, p: THREE.Vector3, bias: number) => {
      const dx = p.x - me.pos.x, dz = p.z - me.pos.z, d = Math.hypot(dx, dz);
      if (d > range || d < 0.6) return;
      const a = Math.abs(wrapAngle(Math.atan2(dx, dz) - me.sim.yaw));
      if (a > cone && !(d < 7 && a < 1.7)) return;
      const s = a * 1.6 + d / range + bias - (o === this.lock ? 0.35 : 0);
      if (s < bs) {
        bs = s;
        best = o;
      }
    };
    for (const u of this.units) if (this.hostile(me, u)) look(u, u.pos, 0);
    for (const t of this.turrets) if (!t.dead) look(t, t.pos, 0.05);
    for (const b of this.barrels) if (!b.dead) look(b, b.pos, 0.6);
    this.lock = best;
  }

  // ------------------------------------------------------------ AI
  private think(u: Unit, dt: number) {
    const me = this.me!, c = u.ctl, d = this.data;
    c.nitro = false;
    const dx = me.pos.x - u.pos.x, dz = me.pos.z - u.pos.z, dist = Math.hypot(dx, dz);
    const sx = Math.sin(u.sim.yaw), cz = Math.cos(u.sim.yaw);
    const f = dx * sx + dz * cz, l = dx * cz - dz * sx;
    const race = this.ev!.mode === 'race';
    if (race) {
      const p = this.route!;
      const gap = me.prog - u.prog;
      let mul = u.pilot.skill * 0.97 + clamp(gap / 420, -0.2, 0.17) + (this.time < 3 ? 0.1 : 0);
      if (u.finish) mul = 0.4;
      const max = p === d.main ? 4.9 : 2.1;
      u.laneT -= dt;
      if (u.laneT <= 0) {
        u.laneT = 1.6 + Math.random() * 3;
        u.pilot.lane = clamp(u.pilot.lane + (Math.random() - 0.5) * 5, -max, max);
        if (dist < 16 && Math.random() < 0.55 && me.state === 'ride') u.pilot.lane = clamp(me.sim.lat < 50 ? me.sim.lat + u.flank * 1.5 : u.pilot.lane, -max, max);
      }
      this.dodge(u, max);
      drivePath(u.sim, d, p, u.pilot, c, mul);
      if (gap > 60 && Math.random() < 0.7) c.nitro = u.sim.vf > 20 && c.throttle > 0.9;
      const s = u.pilot.hint * p.ds;
      let ds = s - u.lastS;
      if (p.closed) ds = ((ds + p.len * 1.5) % p.len) - p.len / 2;
      if (Math.abs(ds) < 200) u.prog += ds;
      u.lastS = s;
      if (!u.finish && u.prog >= this.evLen) u.finish = this.time;
    } else {
      if (!u.aggro && dist < (u.boss ? 160 : 105)) u.aggro = true;
      if (u.camp >= 0 && !u.aggro) {
        c.throttle = 0;
        c.brake = 1;
        c.steer = 0;
        return;
      }
      if (u.camp >= 0 && dist > 420) {
        // guards give up and go home
        const h = d.camps[u.camp];
        u.sim.place(h.x + 12, d.heightAt(h.x + 12, h.z), h.z, h.yaw);
        u.aggro = false;
        return;
      }
      const both = me.sim.near && u.sim.near;
      const p = d.main;
      if (both || !u.aggro || u.boss) {
        const dir = Math.abs(wrapAngle(me.sim.yaw - Math.atan2(p.tx[Math.max(0, me.sim.idx)], p.tz[Math.max(0, me.sim.idx)]))) < 1.57 || !u.aggro || u.boss ? 1 : -1;
        const gap = f * (Math.abs(wrapAngle(me.sim.yaw - u.sim.yaw)) < 1.57 ? 1 : 0.4);
        let mul = 0.42;
        if (u.aggro) {
          const want = me.sim.speed + clamp((gap + (u.id % 3) * 4 - 4) * 0.55, -14, 22) + (u.boss ? 4 : 0);
          mul = clamp(want / u.sim.st.top, 0.18, 1.12);
          u.laneT -= dt;
          if (u.laneT <= 0) {
            u.laneT = 1 + Math.random() * 1.8;
            if (Math.random() < 0.35) u.flank *= -1;
            u.pilot.lane = clamp(me.sim.lat + u.flank * (Math.random() < 0.55 ? 1.5 : 3.4), -5, 5);
          }
        }
        this.dodge(u, 5);
        drivePath(u.sim, d, p, u.pilot, c, mul, dir);
      } else {
        u.pilot.hint = -1;
        const side = u.flank * (dist > 25 ? 7 : 2);
        const tx = me.pos.x + me.sim.vx * 0.5 + Math.cos(me.sim.yaw) * side, tz = me.pos.z + me.sim.vz * 0.5 - Math.sin(me.sim.yaw) * side;
        const err = wrapAngle(Math.atan2(tx - u.pos.x, tz - u.pos.z) - u.sim.yaw);
        c.steer = clamp(err * 2.2, -1, 1);
        const want = Math.abs(err) > 1 ? 9 : Math.min(u.sim.st.top, me.sim.speed + clamp((dist - 9) * 0.5, -6, 20) + 2);
        c.throttle = u.sim.vf < want ? 1 : 0;
        c.brake = u.sim.vf > want + 3 ? 0.7 : 0;
        c.hand = Math.abs(err) > 1.2 && u.sim.vf > 8;
      }
    }
    if (u.stall > 0) {
      c.throttle = 0;
      c.nitro = false;
    }

    // attacks
    const calm = this.count > 0 || this.finished || (race && this.time < 7) || (!race && !u.aggro);
    u.meleeT -= dt;
    u.shootT -= dt;
    u.aimT -= dt;
    if (u.aimT <= 0) u.aim = null;
    if (calm || me.state !== 'ride' || u.stall > 0) return;
    if (u.meleeT <= 0 && Math.abs(f) < 1.7 && Math.abs(l) < 2.6) {
      u.meleeT = (race ? 2.8 : 2) + Math.random() * 2;
      this.melee(u, Math.sign(l) || 1);
    }
    const range = u.boss ? 120 : race ? 42 : 60;
    if (u.shootT <= 0 && dist < range && dist > 3.5 && f > -dist * 0.35) {
      if (u.burst <= 0) u.burst = race ? 3 : u.boss ? 9 : 5;
      u.burst--;
      u.shootT = u.burst > 0 ? 0.11 : (race ? 3.6 : 2) + Math.random() * 2.4;
      this.enemyShot(u.muzzleWorld(new THREE.Vector3()), u, race ? 2.6 : 3.4, clamp(0.62 - dist / 130 - Math.abs(me.sim.yawRate) * 0.35, 0.12, 0.6));
      u.aim = new THREE.Vector3(dx, me.pos.y - u.pos.y, dz).normalize();
      u.aimT = 0.7;
    }
    if (u.boss) {
      u.slow -= dt;
      if (u.slow <= 0 && dist < 130) {
        u.slow = 5.5;
        this.launch(u, me, new THREE.Vector3(dx, 1, dz).normalize(), 34, 1.15);
      }
    }
  }

  private enemyShot(from: THREE.Vector3, src: Unit | null, dmg: number, acc: number) {
    const me = this.me!;
    const hit = Math.random() < acc;
    const to = B.copy(me.pos).setY(me.pos.y + 0.9).add(C.set(Math.random() - 0.5, Math.random() - 0.4, Math.random() - 0.5).multiplyScalar(hit ? 0.5 : 4)).clone();
    this.fx.line(from, to, 0.018, 0.07, 2.2, 0.75, 0.35);
    this.fx.emit({ x: from.x, y: from.y, z: from.z, life: 0.05, s0: 0.22, s1: 0.36, col: [5, 2.5, 0.9], a: 0.9, glow: true });
    this.snd.play('shot', this.volOf(from) * 0.5, 0.86, this.panOf(from));
    if (hit) {
      this.damage(me, dmg, src);
      this.fx.sparks(to, 3, me.sim.vx, me.sim.vz);
      if (Math.random() < 0.4) this.snd.play('clang', 0.3);
    }
  }

  /** Move over for traffic and slower bikes. */
  private dodge(u: Unit, max: number) {
    const sx = Math.sin(u.sim.yaw), cz = Math.cos(u.sim.yaw);
    for (const c of this.cars) {
      const dx = c.pos.x - u.pos.x, dz = c.pos.z - u.pos.z;
      const f = dx * sx + dz * cz, l = dx * cz - dz * sx;
      if (f > 1 && f < 14 + u.sim.vf * 1.4 && Math.abs(l) < 2.4) {
        const cl = c.dir > 0 ? -3.1 : 3.1;
        u.pilot.lane = clamp(cl > 0 ? cl - 3.3 : cl + 3.3, -max, max);
        u.laneT = Math.max(u.laneT, 0.8);
      }
    }
    for (const o of this.units) {
      if (o === u) continue;
      const dx = o.pos.x - u.pos.x, dz = o.pos.z - u.pos.z;
      const f = dx * sx + dz * cz, l = dx * cz - dz * sx;
      if (f > 0.5 && f < 9 && Math.abs(l) < 1.1 && o.sim.vf < u.sim.vf + 1) {
        u.pilot.lane = clamp(u.pilot.lane - (l >= 0 ? 1 : -1) * 0.12, -max, max);
      }
    }
  }

  // ------------------------------------------------------------ simulation
  private stepCars(dt: number) {
    const p = this.data.main, me = this.me!;
    const ms = me.sim.near && me.sim.idx >= 0 ? me.sim.idx * p.ds : this.data.nearestOn(p, me.pos.x, me.pos.z) * p.ds;
    for (const c of this.cars) {
      let gap = ((c.s - ms + p.len * 1.5) % p.len) - p.len / 2;
      if (gap > 1000 || gap < -260) this.placeCar(c, 420 + Math.random() * 520);
      let want = c.cruise;
      for (const o of this.cars) if (o !== c && o.dir === c.dir) {
        const g = (((o.s - c.s) * c.dir + p.len * 1.5) % p.len) - p.len / 2;
        if (g > 0 && g < 16) want = Math.min(want, o.v - 1);
      }
      for (const u of this.units) if (u.pos.distanceToSquared(c.pos) < 260) {
        const f = (u.pos.x - c.pos.x) * Math.sin(c.yaw) + (u.pos.z - c.pos.z) * Math.cos(c.yaw), l = (u.pos.x - c.pos.x) * Math.cos(c.yaw) - (u.pos.z - c.pos.z) * Math.sin(c.yaw);
        if (f > 0 && Math.abs(l) < 1.6) want = Math.min(want, 4);
      }
      c.v = damp(c.v, want, 1.6, dt);
      c.s += c.v * c.dir * dt;
      const a = this.data.pathPoint(p, c.s, c.dir > 0 ? -3.1 : 3.1, c.pos);
      c.yaw = c.dir > 0 ? a : wrapAngle(a + Math.PI);
      this.data.pathPoint(p, c.s + 3 * c.dir, 0, A);
      const y1 = A.y;
      this.data.pathPoint(p, c.s - 3 * c.dir, 0, A);
      c.m.rotation.set(-Math.atan2(y1 - A.y, 6), c.yaw, 0, 'YXZ');
      gap = me.pos.distanceTo(c.pos);
      c.m.visible = gap < 1100;
      const D = CAR_DIM[c.kind];
      for (const u of this.units) {
        if (u.state !== 'ride') continue;
        const dx = u.pos.x - c.pos.x, dz = u.pos.z - c.pos.z;
        if (dx * dx + dz * dz > 40 || u.pos.y > c.pos.y + D.h) continue;
        const s = Math.sin(c.yaw), q = Math.cos(c.yaw);
        const lz = dx * s + dz * q, lx = dx * q - dz * s;
        const ox = D.hw + 0.35 - Math.abs(lx), oz = D.hl + 0.6 - Math.abs(lz);
        if (u === me && !c.passed && ox < 0 && ox > -1.5 && Math.abs(lz) < 1.5 && me.sim.vf > 30) {
          c.passed = true;
          this.nitro = Math.min(1, this.nitro + 0.1);
          this.toast('Close pass', 30);
          this.snd.play('whoosh', 0.7, 0.7);
        }
        if (ox <= 0 || oz <= 0) continue;
        const cvx = s * c.v, cvz = q * c.v;
        u.sim.vx -= cvx;
        u.sim.vz -= cvz;
        if (ox < oz) u.sim.bump(Math.sign(lx) * q, -Math.sign(lx) * s, ox, 6, 12);
        else u.sim.bump(Math.sign(lz) * s, Math.sign(lz) * q, oz, 6, 12);
        u.sim.vx += cvx;
        u.sim.vz += cvz;
        c.v *= 0.7;
      }
    }
  }

  private contacts() {
    for (let i = 0; i < this.units.length; i++) for (let j = i + 1; j < this.units.length; j++) {
      const a = this.units[i], b = this.units[j];
      if (a.state !== 'ride' || b.state !== 'ride') continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
      if (d2 > 1.15 || d2 < 1e-5 || Math.abs(a.pos.y - b.pos.y) > 1.2) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, over = 1.07 - d;
      const ma = a.sim.st.mass, mb = b.sim.st.mass, ka = mb / (ma + mb), kb = ma / (ma + mb);
      a.sim.pos.x -= nx * over * ka;
      a.sim.pos.z -= nz * over * ka;
      b.sim.pos.x += nx * over * kb;
      b.sim.pos.z += nz * over * kb;
      const rv = (a.sim.vx - b.sim.vx) * nx + (a.sim.vz - b.sim.vz) * nz;
      if (rv <= 0) continue;
      const im = rv * 1.35;
      a.sim.vx -= nx * im * ka;
      a.sim.vz -= nz * im * ka;
      b.sim.vx += nx * im * kb;
      b.sim.vz += nz * im * kb;
      if (rv > 3) {
        this.fx.sparks(A.set((a.pos.x + b.pos.x) / 2, a.pos.y + 0.6, (a.pos.z + b.pos.z) / 2), 6, a.sim.vx, a.sim.vz);
        this.snd.play('clang', this.volOf(A) * 0.5, 0.8);
        if (a.team !== b.team) {
          this.damage(a, rv * 1.5 * ka, b);
          this.damage(b, rv * 1.5 * kb, a);
        }
      }
    }
  }

  private respawn(u: Unit) {
    const me = u === this.me;
    let p = this.route ?? this.data.main;
    if (this.ev?.mode !== 'race') p = this.data.main;
    let s = u.lastS;
    if (this.ev?.mode !== 'race') {
      const n = this.data.nearestOn(this.data.main, u.pos.x, u.pos.z), nt = this.data.nearestOn(this.data.trail, u.pos.x, u.pos.z);
      const dm = Math.hypot(this.data.main.x[n] - u.pos.x, this.data.main.z[n] - u.pos.z), dt = Math.hypot(this.data.trail.x[nt] - u.pos.x, this.data.trail.z[nt] - u.pos.z);
      p = dt < dm ? this.data.trail : this.data.main;
      s = (dt < dm ? nt : n) * p.ds;
    }
    const lat = p === this.data.main ? (me ? -2.6 : 2.6) : 0;
    const yaw = this.data.pathPoint(p, s, lat, A);
    const flip = this.ev?.mode !== 'race' && Math.abs(wrapAngle(yaw - u.sim.yaw)) > 1.8 && !me;
    u.remount();
    u.sim.place(A.x, this.data.ground(A.x, A.z, A.y + 1).h, A.z, flip ? yaw + Math.PI : yaw, me ? 11 : 20);
    u.hp = me ? Math.max(u.hp, u.maxHp * 0.65) : u.maxHp;
    u.safe = 2.4;
    u.stall = 0;
    u.off = 0;
    if (me) {
      this.camYaw = yaw;
      this.camPos.copy(u.pos).add(C.set(-Math.sin(yaw) * 6, 2.4, -Math.cos(yaw) * 6));
      this.hurt = 0;
      this.offT = 0;
    }
  }

  private stepUnit(u: Unit, dt: number) {
    const s = u.sim;
    if (u.state === 'crash') {
      const v = u.tumble(dt, this.data);
      if (v > 3 && Math.random() < dt * 40) {
        if (s.surf === SURF.road) this.fx.sparks(A.copy(u.pos).setY(u.pos.y + 0.15), 3, s.vx * 0.7, s.vz * 0.7);
        else this.fx.dust(u.pos, DUST[s.surf], 0.4, s.vx * 0.4, s.vz * 0.4, 1.3);
      }
      return;
    }
    u.safe = Math.max(0, u.safe - dt);
    u.stall = Math.max(0, u.stall - dt);
    u.shield = Math.max(0, u.shield - dt);
    s.wet = this.sky.preset.wet;
    s.step(dt, u.ctl, this.data);
    const vol = u === this.me ? 1 : this.volOf(u.pos);
    if (s.land > 5) {
      this.snd.play('thud', Math.min(1, s.land * 0.06) * vol);
      if (u === this.me) {
        this.shake = Math.max(this.shake, Math.min(0.8, s.land * 0.045));
        if (s.airTime > 0.85) {
          const c = Math.round((s.airTime * 80) / 10) * 10;
          this.toast(`${s.airTime.toFixed(1)} s of air`, c);
          this.nitro = Math.min(1, this.nitro + s.airTime * 0.12);
        }
      }
      for (let i = 0; i < 5; i++) this.fx.dust(u.pos, DUST[s.surf], 0.35, s.vx * 0.4, s.vz * 0.4, 1.4);
    }
    s.land = 0;
    if (s.scrape > 0) {
      if (Math.random() < dt * 50 || s.scrape > 4) {
        this.fx.sparks(A.set(u.pos.x + s.nx * 0.5, u.pos.y + 0.6, u.pos.z + s.nz * 0.5), s.scrape > 4 ? 12 : 3, s.vx * 0.8, s.vz * 0.8);
        if (s.scrape > 2.5) this.snd.play(s.hitKind === 2 ? 'thud' : 'clang', Math.min(0.6, s.scrape * 0.06) * vol);
      }
      if (s.scrape > 4 && u === this.me) {
        this.shake = Math.max(this.shake, 0.35);
        this.damage(u, s.scrape * 0.7, null);
      }
      s.scrape = 0;
    }
    if (s.splash) {
      s.splash = false;
      this.snd.play('splash', vol);
      this.fx.emit({ x: u.pos.x, y: 0.2, z: u.pos.z, vy: 7, spread: 4, life: 1.1, s0: 0.5, s1: 1.8, col: [0.8, 0.88, 0.9], a: 0.6, grav: 9, drag: 0.6 }, 34);
      if (u === this.me) {
        this.toast('In the water', 0, 'bad');
        this.fade = 1;
      }
      if (u.team === 'scav' && u.camp < 0) u.gone = true;
      else this.respawn(u);
      return;
    }
    if (s.crash > 0) {
      const v = s.crash;
      s.crash = 0;
      if (u === this.me || this.ev!.mode === 'race') {
        const before = u.hp;
        if (u.safe <= 0) {
          u.hp -= u === this.me ? v * 0.9 : 0;
          this.wreck(u, u.lastHit, u.hp <= 0);
          if (u === this.me && before > 0) this.hurt = 0.7;
        }
      } else {
        s.vx *= 0.3;
        s.vz *= 0.3;
        this.damage(u, v * 0.8, null);
      }
    }
    // tyre marks and dust
    const slip = Math.abs(s.vl), v = Math.abs(s.vf);
    if (s.grounded) {
      const bx = u.pos.x - Math.sin(s.yaw) * s.wb * 0.5, bz = u.pos.z - Math.cos(s.yaw) * s.wb * 0.5;
      if (s.surf === SURF.road) {
        const a = clamp((slip - 1.4) * 0.16, 0, 0.6) + (u.ctl.hand && v > 4 ? 0.35 : 0) + (u.ctl.brake > 0.8 && v > 18 ? 0.18 : 0);
        this.fx.mark(u, bx, u.pos.y, bz, s.yaw, 0.17, a);
        if (a > 0.3 && Math.random() < dt * 45) this.fx.dust(A.set(bx, u.pos.y, bz), [0.75, 0.75, 0.75], 0.2, s.vx * 0.2, s.vz * 0.2, 0.9);
        if (s.wet && v > 9 && Math.random() < dt * v * 1.4) this.fx.dust(A.set(bx, u.pos.y, bz), [0.7, 0.75, 0.8], 0.16, s.vx * 0.55, s.vz * 0.55, 0.8);
      } else {
        this.fx.mark(u, bx, u.pos.y, bz, s.yaw, 0.15, 0.22);
        if (v > 5 && Math.random() < dt * (v * 1.1 + slip * 6)) this.fx.dust(A.set(bx, u.pos.y, bz), DUST[s.surf], 0.3, s.vx * 0.25, s.vz * 0.25, 0.8 + v * 0.012);
      }
    }
    if (u.ctl.nitro && s.vf > 4) {
      const e = u.model.chassis.localToWorld(A.copy(u.model.exhaust));
      this.fx.emit({ x: e.x, y: e.y, z: e.z, vx: s.vx - Math.sin(s.yaw) * 7, vy: 0.2, vz: s.vz - Math.cos(s.yaw) * 7, spread: 0.4, life: 0.09, s0: 0.3, s1: 0.12, col: [1.4, 3, 9], a: 0.9, glow: true, drag: 0.1 }, 2);
    }
    if (u.hp < u.maxHp * 0.35 && Math.random() < dt * 14) this.fx.emit({ x: u.pos.x, y: u.pos.y + 0.6, z: u.pos.z, vx: s.vx * 0.5, vy: 1, vz: s.vz * 0.5, life: 1.2, s0: 0.3, s1: 1.5, col: [0.07, 0.07, 0.07], a: 0.45, grav: -0.5 });
  }

  private stepShots(dt: number) {
    const me = this.me!;
    this.rockets = this.rockets.filter((r) => {
      r.t += dt;
      const p = r.m.position;
      const tgt = r.target;
      if (tgt && !('dead' in tgt && tgt.dead) && !(tgt instanceof Unit && tgt.state !== 'ride')) {
        B.copy(tgt.pos).setY(tgt.pos.y + (tgt instanceof Unit ? 0.7 : 0)).sub(p).normalize();
        const sp = Math.min(130, r.v.length() + 55 * dt);
        r.v.normalize().lerp(B, 1 - Math.exp(-r.turn * dt * (r.t > 0.15 ? 1.6 : 0.3))).normalize().multiplyScalar(sp);
      }
      p.addScaledVector(r.v, dt);
      r.m.lookAt(B.copy(p).add(r.v));
      this.fx.emit({ x: p.x, y: p.y, z: p.z, life: 0.09, s0: 0.5, s1: 0.2, col: [8, 4, 1.4], a: 0.9, glow: true });
      this.fx.emit({ x: p.x, y: p.y, z: p.z, spread: 0.4, life: 0.9, s0: 0.25, s1: 1.1, col: [0.6, 0.6, 0.6], a: 0.32 });
      let hit = r.t > 5 || p.y < this.data.ground(p.x, p.z, p.y + 1).h;
      for (const u of this.units) if (this.hostile(r.src, u) && B.copy(u.pos).setY(u.pos.y + 0.8).distanceTo(p) < 1.7) hit = true;
      if (r.src === me) for (const t of this.turrets) if (!t.dead && t.pos.distanceTo(p) < 1.6) hit = true;
      for (const c of this.cars) if (B.copy(c.pos).setY(c.pos.y + 0.8).distanceTo(p) < 1.8) hit = true;
      if (hit) {
        this.scene.remove(r.m);
        this.explode(p, 8, r.dmg, r.src);
      }
      return !hit;
    });
    this.mines = this.mines.filter((m) => {
      m.t += dt;
      if (m.t < 0.35) return true;
      for (const u of this.units) if (this.hostile(m.src, u) && u.pos.distanceTo(m.m.position) < 2.3) {
        this.scene.remove(m.m);
        this.explode(m.m.position, 7.5, m.dmg, m.src);
        return false;
      }
      if (m.t > 90) this.scene.remove(m.m);
      return m.t <= 90;
    });
    for (const t of this.turrets) {
      if (t.dead) continue;
      const d = t.pos.distanceTo(me.pos);
      if (d > 135 || me.state !== 'ride' || this.finished) continue;
      A.copy(me.pos).setY(me.pos.y + 0.8).sub(t.pos);
      const yaw = Math.atan2(A.x, A.z) - t.root.rotation.y;
      t.head.rotation.y += wrapAngle(yaw - t.head.rotation.y) * Math.min(1, dt * 3.4);
      t.head.rotation.x = damp(t.head.rotation.x, -Math.atan2(A.y, Math.hypot(A.x, A.z)), 4, dt);
      t.cd -= dt;
      if (t.cd <= 0 && Math.abs(wrapAngle(yaw - t.head.rotation.y)) < 0.25) {
        if (t.burst <= 0) t.burst = 6;
        t.burst--;
        t.cd = t.burst > 0 ? 0.1 : 1.5 + Math.random();
        const mz = t.head.localToWorld(new THREE.Vector3(t.burst % 2 ? 0.13 : -0.13, 0.04, 1.45));
        this.enemyShot(mz, null, 3.6, clamp(0.66 - d / 210 - me.sim.speed * 0.009, 0.08, 0.6));
      }
    }
    for (const p of this.pickups) {
      p.t -= dt;
      const d = p.pos.distanceTo(me.pos);
      p.m.visible = p.t <= 0 && d < 320;
      if (!p.m.visible) continue;
      p.m.rotation.y += dt * 1.5;
      p.m.position.y = p.pos.y + Math.sin(this.T * 2.4 + p.pos.x) * 0.09;
      if (d < 1.9 && me.state === 'ride') {
        p.t = 40;
        this.snd.play('pickup', 0.6);
        if (p.kind === 'health') {
          me.hp = Math.min(me.maxHp, me.hp + 40);
          me.ar = Math.min(me.maxAr, me.ar + me.maxAr * 0.4);
          this.toast('Repaired', 0, 'info');
        } else if (p.kind === 'nitro') {
          this.nitro = 1;
          this.toast('Nitro full', 0, 'info');
        } else {
          for (const w of WEAPONS) if (this.ammo[w.id] !== undefined) this.ammo[w.id] = Math.min(Math.round(w.ammo * 1.5), this.ammo[w.id]! + Math.ceil(w.ammo * 0.35));
          this.toast('Ammo', 0, 'info');
        }
      }
    }
    this.caches = this.caches.filter((c) => {
      if (c.pos.distanceTo(me.pos) > 3 || me.state !== 'ride') return true;
      this.scene.remove(c.m, c.b);
      this.snd.play('pickup', 0.9, 0.8);
      const caches = [...this.ui.save.caches, c.i];
      this.saveNow({ caches });
      this.toast(`Cache ${caches.length} of ${this.data.caches.length}`, 400);
      for (const w of WEAPONS) if (this.ammo[w.id] !== undefined) this.ammo[w.id] = Math.max(this.ammo[w.id]!, w.ammo);
      return false;
    });
  }

  private playerInput(dt: number) {
    const me = this.me!, i = this.input, c = me.ctl, g = this.ui.save.gear;
    c.throttle = i.throttle;
    c.brake = i.brake;
    c.steer = i.steer;
    c.hand = i.is('hand');
    c.nitro = i.is('nitro') && this.nitro > 0.01 && c.throttle > 0 && me.stall <= 0 && me.sim.vf > 3;
    if (c.nitro) this.nitro = Math.max(0, this.nitro - dt / (2.6 * (1 + g.nitro * 0.2)));
    else this.nitro = Math.min(1, this.nitro + dt * 0.035 * (1 + g.nitro * 0.3) * (me.sim.speed > 12 ? 1 : 0.4));
    if (this.finished) {
      c.throttle = 0.25;
      c.nitro = false;
    }
    // gentle lane keeping so keyboard steering doesn't wander
    const s = me.sim;
    if (s.near && s.grounded && Math.abs(i.steer) < 0.05 && s.vf > 12) {
      const p = this.data.main, a = Math.atan2(p.tx[s.idx], p.tz[s.idx]);
      const e = wrapAngle(a - s.yaw), e2 = Math.abs(e) > Math.PI / 2 ? wrapAngle(e + Math.PI) : e;
      if (Math.abs(e2) < 0.4) c.steer = clamp(e2 * 2.2 + p.k[s.idx] * s.vf * 0.6 * (Math.abs(e) > Math.PI / 2 ? -1 : 1), -0.45, 0.45);
    }
    for (const t of i.drain()) {
      if (t === 'pause') this.pause(true);
      else if (t === 'map') {
        this.set({ map: true });
        this.pause(true);
      } else if (t === 'meleeL') this.melee(me, 1);
      else if (t === 'meleeR') this.melee(me, -1);
      else if (t === 'camera') this.camMode = (this.camMode + 1) % 3;
      else if (t === 'reset' && me.state === 'ride' && this.count <= 0) {
        this.fade = 1;
        this.respawn(me);
      } else if (t === 'shield') {
        if (g.shield && this.shieldCd <= 0 && me.state === 'ride') {
          me.shield = 2.8 + g.shield * 1.2;
          this.shieldCd = 26;
          this.snd.play('shield', 0.7);
        }
      } else if (t === 'repair') {
        if (this.kits > 0 && me.hp < me.maxHp && me.state === 'ride') {
          this.kits--;
          me.hp = Math.min(me.maxHp, me.hp + 50);
          this.snd.play('pickup', 0.6, 0.8);
          this.toast('Repair kit used', 0, 'info');
        }
      } else if (t === 'next' || t === 'prev') {
        const own = WEAPONS.filter((w) => this.ui.save.weapons[w.id]).map((w) => w.id);
        this.pick(own[(own.indexOf(this.weapon) + (t === 'next' ? 1 : own.length - 1)) % own.length]);
      } else if (t[0] === 'w') this.pick(WEAPONS[+t[1] - 1].id);
    }
  }

  private rules(dt: number) {
    const me = this.me!, ev = this.ev!;
    if (this.finished) {
      this.doneT += dt;
      if (this.doneT > 2.6 && this.ui.phase === 'play') this.showResult();
      return;
    }
    if (ev.mode === 'race') {
      const p = this.route!;
      const h = this.data.nearestOn(p, me.pos.x, me.pos.z, Math.round(me.lastS / p.ds) % p.n, 50);
      const off = Math.hypot(p.x[h] - me.pos.x, p.z[h] - me.pos.z);
      const s = h * p.ds;
      const ds = ((s - me.lastS + p.len * 1.5) % p.len) - p.len / 2;
      if (Math.abs(ds) < 260) me.prog += ds;
      me.lastS = s;
      const al = Math.abs(wrapAngle(me.sim.yaw - Math.atan2(p.tx[h], p.tz[h])));
      this.wrongT = al > 2 && me.sim.vf > 5 ? this.wrongT + dt : 0;
      this.offT = off > 55 && me.state === 'ride' ? this.offT + dt : 0;
      if (this.offT > 5) {
        this.fade = 1;
        this.toast('Back on course', 0, 'info');
        this.respawn(me);
      }
      if (me.prog >= this.evLen) {
        me.finish = this.time;
        this.finish(true);
      }
      const order = [...this.units].sort((a, b) => (a.finish || b.finish ? (a.finish || 1e9) - (b.finish || 1e9) : b.prog - a.prog));
      order.forEach((u, i) => (u.rank = i + 1));
    } else if (ev.mode === 'hunt') {
      this.clock -= dt;
      const alive = this.units.filter((u) => u.team === 'scav').length;
      this.spawnT -= dt;
      if (alive < 4 && this.kills + alive < 12 && this.spawnT < 0) {
        this.spawnT = 2;
        this.spawnNear(this.kills > 6);
      }
      if (this.kills >= 12) this.finish(true);
      else if (this.clock <= 0) this.finish(false);
    } else {
      this.spawnT -= dt;
      const free = this.units.filter((u) => u.team === 'scav' && u.camp < 0).length;
      if (this.spawnT < 0) {
        this.spawnT = 34 + Math.random() * 30;
        if (free < 1 && me.sim.near && !this.data.towns.some((t) => Math.hypot(t.x - me.pos.x, t.z - me.pos.z) < t.r + 120)) {
          const n = 1 + Math.floor(Math.random() * 2.4);
          for (let i = 0; i < n; i++) this.spawnNear(this.ui.save.camps.length > 2, i * 14);
          this.toast('Scavs behind you', 0, 'bad');
        }
      }
    }
  }

  private spawnNear(elite: boolean, extra = 0) {
    const p = this.data.main, me = this.me!;
    const s = this.data.nearestOn(p, me.pos.x, me.pos.z) * p.ds;
    const fwd = Math.abs(wrapAngle(me.sim.yaw - Math.atan2(p.tx[Math.round(s / p.ds) % p.n], p.tz[Math.round(s / p.ds) % p.n]))) < 1.57 ? 1 : -1;
    const u = this.spawnScav(s - fwd * (75 + extra), Math.random() < 0.5 ? 3 : -3, elite);
    if (fwd < 0) u.sim.place(u.pos.x, u.pos.y, u.pos.z, u.sim.yaw + Math.PI, 20);
    u.sim.vx = Math.sin(u.sim.yaw) * Math.max(18, me.sim.speed);
    u.sim.vz = Math.cos(u.sim.yaw) * Math.max(18, me.sim.speed);
    u.aggro = true;
  }

  private finish(won: boolean) {
    if (this.finished) return;
    this.finished = true;
    this.won = won;
    this.doneT = 0;
    this.snd.play('go', 0.8);
  }
  private won = false;

  private showResult() {
    const ev = this.ev!, me = this.me!, save = this.ui.save;
    const race = ev.mode === 'race';
    const order = this.units.filter((u) => u.team !== 'scav').sort((a, b) => (a.finish || 1e9) - (b.finish || 1e9) || b.prog - a.prog);
    order.forEach((u, i) => (u.rank = i + 1));
    const rank = race ? me.rank : this.won ? 1 : 9;
    const share = [1, 0.6, 0.4, 0.22, 0.14, 0.1, 0.08, 0.06];
    const prize = race ? Math.round((ev.prize * (share[rank - 1] ?? 0.05)) / 10) * 10 : this.won ? ev.prize : 0;
    const cash = prize + this.earned;
    const wins = { ...save.wins };
    if (ev.mode !== 'adventure' && (race || this.won)) wins[ev.id] = Math.min(wins[ev.id] ?? 99, rank);
    this.saveNow({ cash: save.cash + cash, wins });
    this.earned = 0;
    this.input.enabled = false;
    this.input.held.clear();
    const lead = order[0]?.finish || this.time;
    this.set({
      phase: 'result',
      result: {
        won: race ? rank <= 3 : this.won, rank, total: order.length, mode: ev.mode, title: ev.name, cash: cash + this.banked, kills: this.kills, time: this.time,
        line: ev.mode === 'adventure' ? 'Warlord Kade is finished. The island roads are open again.' : race ? (rank === 1 ? 'You won it outright.' : rank <= 3 ? 'On the podium.' : 'Finish in the top three to unlock more events.') : this.won ? 'Every Scav on the contract is down.' : 'Time ran out before the contract was done.',
        board: race ? order.map((u) => ({ name: u.name, me: u === me, time: u.finish ? (u === order[0] ? fmt(u.finish) : `+${(u.finish - lead).toFixed(1)}`) : 'riding' })) : [],
      },
    });
  }

  private pushHud() {
    const me = this.me, ev = this.ev;
    if (!me || !ev) return;
    const s = this.ui.save;
    let title = '', objective = '', objDist = -1, objAng = 0;
    const aim = (p: THREE.Vector3) => (-wrapAngle(Math.atan2(p.x - me.pos.x, p.z - me.pos.z) - me.sim.yaw) * 180) / Math.PI;
    if (ev.mode === 'adventure') {
      title = `Camps ${s.camps.length}/5`;
      const boss = this.units.find((u) => u.boss);
      let best = 1e9;
      if (boss) {
        objective = 'Warlord Kade';
        best = boss.pos.distanceTo(me.pos);
        objAng = aim(boss.pos);
      } else for (const b of this.beacons) {
        const d = Math.hypot(b.m.position.x - me.pos.x, b.m.position.z - me.pos.z);
        if (d < best) {
          best = d;
          objective = this.data.camps[b.camp].name;
          objAng = aim(b.m.position);
        }
      }
      objDist = best < 1e8 ? best : -1;
      if (!objective) objective = `Caches ${s.caches.length}/${this.data.caches.length}`;
    } else if (ev.mode === 'hunt') {
      title = `${this.kills}/12`;
      objective = 'Scavs down';
    }
    const boss = this.units.find((u) => u.boss && u.aggro && u.hp > 0);
    const order = [...this.units].sort((a, b) => a.rank - b.rank);
    this.set({
      hud: {
        pos: me.rank, total: this.units.length, left: Math.max(0, this.evLen - me.prog), time: this.time, hp: Math.max(0, me.hp), maxHp: me.maxHp, ar: me.ar, maxAr: me.maxAr,
        weapon: this.weapon, ammo: { ...this.ammo }, weapons: WEAPONS.filter((w) => s.weapons[w.id]).map((w) => w.id), kits: this.kits, shieldLvl: s.gear.shield, shieldCd: this.shieldCd, shieldOn: me.shield > 0,
        title, objective, objDist, objAng, kills: this.kills, goal: 12, clock: this.clock, wrong: this.wrongT > 1.2, count: this.count, crashed: me.state === 'crash', cash: s.cash + this.earned,
        boss: boss ? { name: boss.name, hp: Math.max(0, boss.hp / boss.maxHp) } : null,
        board: ev.mode === 'race' ? order.map((u) => ({ name: u.name, me: u === me, out: u.state === 'crash', gap: u === me ? '' : `${u.prog > me.prog ? '+' : '-'}${Math.abs(Math.round(u.prog - me.prog))} m` })) : [],
      },
    });
  }

  /** Everything the map needs to draw. */
  mapInfo() {
    const me = this.me;
    if (!me) return null;
    const adv = this.ev?.mode === 'adventure';
    return {
      x: me.pos.x, z: me.pos.z, yaw: me.sim.yaw,
      units: this.units.filter((u) => u !== me && u.state === 'ride').map((u) => ({ x: u.pos.x, z: u.pos.z, k: u.boss ? 'boss' : u.team })),
      camps: adv ? this.beacons.map((b) => ({ x: b.m.position.x, z: b.m.position.z, name: this.data.camps[b.camp].name })) : [],
      caches: adv ? this.caches.map((c) => ({ x: c.pos.x, z: c.pos.z })) : [],
      finish: this.ev?.mode === 'race' && this.route ? (this.data.pathPoint(this.route, this.ev.start + this.evLen, 0, A), { x: A.x, z: A.z }) : null,
    };
  }

  // ------------------------------------------------------------ frame
  private cam(dt: number) {
    const me = this.me!, c = this.camera, s = me.sim;
    const back = this.input.is('back');
    const crash = me.state === 'crash';
    const v = s.speed;
    const want = crash ? this.camYaw : Math.abs(s.vf) > 3 && s.vf > 0 ? Math.atan2(s.vx, s.vz) * 1 : s.yaw;
    this.camYaw += wrapAngle(lerpAngle(s.yaw, want, 0.35) - this.camYaw) * (1 - Math.exp(-(crash ? 0 : 6.2) * dt));
    const y = this.camYaw + (back ? Math.PI : 0);
    const old = C.copy(this.camPos).clone();
    if (this.camMode === 2 && !crash) {
      me.model.root.updateMatrixWorld(true);
      A.set(0, me.model.anchors.seatY + 0.6, -0.16).applyMatrix4(me.model.chassis.matrixWorld);
      this.camPos.copy(A);
      B.set(Math.sin(y), Math.sin(s.pitch) * 0.6 - 0.17, Math.cos(y)).add(A);
      me.rider.group.visible = false;
    } else {
      me.rider.group.visible = true;
      const dist = (this.camMode === 1 ? 7.2 : 4.7) + clamp(v / 80, 0, 1) * 0.9 + (crash ? 1.5 : 0);
      const hgt = (this.camMode === 1 ? 2.7 : 1.95) - clamp(v / 80, 0, 1) * 0.25;
      const tgt = crash ? me.bodyPos() : A.copy(s.pos).setY(s.pos.y + 0.9);
      B.copy(tgt);
      const px = B.x - Math.sin(y) * dist, pz = B.z - Math.cos(y) * dist;
      const py = s.pos.y + hgt - Math.sin(s.pitch) * dist * 0.5;
      this.camPos.x = px;
      this.camPos.z = pz;
      this.camPos.y = damp(this.camPos.y, py, 13, dt);
      const g = this.data.ground(px, pz, this.camPos.y + 1).h + 0.55;
      if (this.camPos.y < g) this.camPos.y = g;
      if (this.camPos.y < 0.7) this.camPos.y = 0.7;
      B.y += 0.42;
      B.addScaledVector(A.set(Math.sin(y), 0, Math.cos(y)), 3.2);
    }
    if (dt > 0) this.camVel.lerp(old.sub(this.camPos).multiplyScalar(-1 / dt), 0.2);
    c.position.copy(this.camPos);
    this.shake = Math.max(0, this.shake - dt * 2.1);
    const rumble = this.shake * this.shake * 0.22 + (s.surf !== SURF.road && s.grounded ? Math.min(0.016, v * 0.0004) : 0) + (me.ctl.nitro ? 0.012 : 0) + Math.max(0, v - 50) * 0.0002;
    c.position.x += (Math.random() - 0.5) * rumble * 2;
    c.position.y += (Math.random() - 0.5) * rumble * 2;
    c.lookAt(B);
    c.rotateZ((this.camMode === 2 ? 0.8 : 0.16) * s.lean * (back ? 1 : -1) * (crash ? 0 : 1) * -1);
    this.fov = damp(this.fov, 60 + clamp(v / 75, 0, 1.2) * 19 + (me.ctl.nitro ? 8 : 0), 3.5, dt);
    c.fov = this.fov;
    c.clearViewOffset();
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  private menuCam(dt: number) {
    const c = this.camera, t = this.T;
    const garage = this.menuView === 'garage';
    const w = this.renderer.domElement.clientWidth, h = this.renderer.domElement.clientHeight;
    const wide = w > h * 1.15;
    const a = this.camYaw + (garage ? 1.05 + Math.sin(t * 0.13) * 0.5 : 0.62 + Math.sin(t * 0.08) * 0.22);
    const d = (garage ? 3.1 : 4.2) * (wide ? 1 : 1.5);
    A.set(this.camPos.x + Math.sin(a) * d, 0, this.camPos.z + Math.cos(a) * d);
    A.y = Math.max(this.camPos.y + (garage ? 0.95 : 0.8), this.data.ground(A.x, A.z, this.camPos.y + 2).h + 0.4);
    c.position.copy(A);
    c.lookAt(this.camPos.x, this.camPos.y + (garage ? 0.56 : 0.86), this.camPos.z);
    c.fov = 44;
    if (wide) c.setViewOffset(w, h, -w * 0.215, 0, w, h);
    else c.setViewOffset(w, h, 0, h * 0.24, w, h);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    if (this.menuUnit) {
      this.menuUnit.sim.comp = Math.sin(t * 1.7) * 0.004;
      this.menuUnit.sync(dt, t, false, false);
    }
  }

  /** Advance game logic. Split out so it can be stepped without drawing. */
  tick(raw: number) {
    const dtR = Math.min(raw, 0.05);
    this.T += dtR;
    const ph = this.ui.phase;
    if (ph === 'menu') return this.menuCam(dtR);
    if (!this.me || ph === 'paused' || ph === 'loading' || ph === 'error') return;
    this.slowmo = Math.max(0, this.slowmo - dtR);
    const dt = dtR * (this.slowmo > 0 ? 0.35 : 1);
    this.input.update();
    const me = this.me;
    if (ph !== 'result') this.playerInput(dt);
    else {
      me.ctl.throttle = 0;
      me.ctl.brake = 0.5;
      me.ctl.steer = 0;
    }
    if (this.count > 0) {
      const b = Math.ceil(this.count);
      this.count -= dt;
      if (Math.ceil(this.count) < b) this.snd.play(this.count <= 0 ? 'go' : 'beep', 0.7);
      if (this.count <= 0) this.set({ phase: 'play' });
      me.sim.rpm = damp(me.sim.rpm, 0.2 + me.ctl.throttle * 0.7, 6, dt);
    } else {
      if (ph !== 'result') this.time += dt;
      if (me.state === 'ride' && !this.finished) {
        this.findLock();
        this.fire(dt);
      } else me.aim = null;
      this.shieldCd = Math.max(0, this.shieldCd - dt);
      for (const u of this.units) {
        if (u !== me && u.state === 'ride') this.think(u, dt);
        this.stepSwing(u, dt);
      }
      const n = Math.max(1, Math.ceil(dt / 0.0125));
      for (let k = 0; k < n; k++) {
        for (const u of this.units) this.stepUnit(u, dt / n);
        this.contacts();
      }
      this.stepCars(dt);
      this.stepShots(dt);
      if (me.state === 'crash' && me.crashT > 2.3) {
        this.fade = 1;
        this.respawn(me);
      }
      for (const u of this.units) {
        if (u === me) continue;
        const d = u.pos.distanceTo(me.pos);
        if (u.state === 'crash') {
          if (u.team === 'scav' && u.dead) {
            if (u.crashT > 7) u.gone = true;
          } else if (u.crashT > (u.dead ? 5 : 2.8)) this.respawn(u);
        } else {
          if (u.team === 'scav' && u.camp < 0 && !u.boss && d > 480) u.gone = true;
          u.off = u.sim.speed < 2.5 && (u.team === 'rival' || (u.aggro && u.camp < 0)) ? u.off + dt : Math.max(0, u.off - dt);
          if (u.off > 3.5) this.respawn(u);
        }
      }
      if (this.units.some((u) => u.gone)) {
        this.units.filter((u) => u.gone).forEach((u) => u.dispose());
        this.units = this.units.filter((u) => !u.gone);
      }
      if (this.lock instanceof Unit && (this.lock.gone || this.lock.state !== 'ride')) this.lock = null;
      if (ph === 'play') this.rules(dt);
    }
    if (!this.me) return;
    const night = this.sky.preset.night > 0 || this.sky.preset.wet > 0;
    for (const u of this.units) {
      u.setDetail(u.pos.distanceTo(this.camera.position));
      u.sync(dt, this.T, night, u.ctl.brake > 0.1 || u.ctl.hand);
    }
    this.cam(dt);

    // headlight, shield, sound
    const hl = this.headlight;
    hl.intensity = night && me.state === 'ride' ? (this.sky.preset.night ? 520 : 160) : 0;
    if (hl.intensity) {
      me.model.chassis.localToWorld(hl.position.copy(me.model.headPos));
      hl.target.position.set(hl.position.x + Math.sin(me.sim.yaw) * 20, hl.position.y - 0.62 + Math.sin(me.sim.pitch) * 20, hl.position.z + Math.cos(me.sim.yaw) * 20);
      hl.target.updateMatrixWorld();
    }
    this.shieldMesh.visible = me.shield > 0;
    if (me.shield > 0) {
      this.shieldMesh.position.copy(me.pos).setY(me.pos.y + 0.8);
      const u = (this.shieldMesh.material as THREE.ShaderMaterial).uniforms;
      u.t.value = this.T;
      u.k.value = Math.min(1, me.shield * 2);
    }
    let rv: { rpm: number; dist: number; pan: number } | null = null, rd = 60;
    for (const u of this.units) if (u !== me && u.state === 'ride') {
      const d = u.pos.distanceTo(this.camera.position);
      if (d < rd) {
        rd = d;
        rv = { rpm: u.sim.rpm, dist: d, pan: this.panOf(u.pos) };
      }
    }
    const st = BIKES.find((b) => b.id === this.ui.save.bike)!.style;
    this.snd.drive(ph !== 'result' && me.state === 'ride', me.sim.rpm, me.ctl.throttle, me.sim.speed, me.sim.grounded && me.sim.surf === SURF.road ? clamp((Math.abs(me.sim.vl) - 1.6) * 0.07, 0, 0.3) + (me.ctl.hand && me.sim.vf > 5 ? 0.12 : 0) : 0, st === 'cruiser' ? 0.62 : st === 'scrambler' ? 0.85 : st === 'hyper' ? 1.35 : 1.12, this.sky.preset.wet > 0, rv, me.ctl.nitro);
    this.hurt = Math.max(0, this.hurt - dt * 0.7);
    this.fade = Math.max(0, this.fade - dtR * 2.4);
    const pu = this.post.u;
    pu.uHurt.value = Math.min(0.85, this.hurt + (me.hp < me.maxHp * 0.25 ? 0.22 + Math.sin(this.T * 5) * 0.08 : 0));
    pu.uBlur.value = damp(pu.uBlur.value, smooth(28, 80, me.sim.speed) * 0.75 + (me.ctl.nitro ? 0.45 : 0), 5, dt);
    pu.uGrey.value = damp(pu.uGrey.value, me.state === 'crash' ? 0.75 : 0, 5, dt);
    pu.uFade.value = this.fade;

    const f = this.fast;
    f.speed = Math.abs(me.sim.vf) * 3.6;
    f.rpm = me.sim.rpm;
    f.gear = me.sim.gear;
    f.nitro = this.nitro;
    f.boosting = me.ctl.nitro;
    f.hit = Math.max(0, f.hit - dtR * 5);
    f.lock = false;
    if (this.lock && me.state === 'ride' && !this.finished) {
      const L = this.lock;
      const p = A.copy(L.pos).setY(L.pos.y + (L instanceof Unit ? 0.9 : 0)).project(this.camera);
      if (p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1) {
        f.lock = true;
        f.lx = p.x * 0.5 + 0.5;
        f.ly = 0.5 - p.y * 0.5;
        f.lhp = L instanceof Unit ? clamp(L.hp / L.maxHp, 0, 1) : 'hp' in L ? clamp(L.hp / 85, 0, 1) : 1;
        f.lname = L instanceof Unit ? L.name : 'hp' in L ? 'Gun nest' : 'Fuel drum';
        f.ldist = L.pos.distanceTo(me.pos);
      }
    }
    this.hudT -= dtR;
    if (this.hudT <= 0 && ph !== 'result') {
      this.hudT = 0.1;
      this.pushHud();
    }
  }

  draw(dt: number) {
    const night = this.sky.preset.night;
    this.sky.update(this.T);
    this.world.update(this.camera.position, dt, this.T);
    this.fx.update(this.ui.phase === 'paused' ? 0 : dt * (this.slowmo > 0 ? 0.35 : 1), this.camera.position, this.camVel, this.T);
    this.post.u.uTime.value = this.T % 100;
    if (this.post.bloom) this.post.bloom.strength = night ? 0.42 : 0.2;
    this.post.render(dt);
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    this.tick(dt);
    this.draw(Math.min(dt, 0.05));
    // drop internal resolution if the GPU can't keep up
    if (this.ui.phase === 'play' && document.visibilityState === 'visible') {
      this.slowFrames = clamp(this.slowFrames + (dt > 1 / 42 ? 1 : dt < 1 / 55 ? -0.6 : -0.1), 0, 100);
      if (this.slowFrames > 75 && this.scale > 0.55) {
        this.slowFrames = 0;
        this.scale *= 0.86;
        this.resize();
      }
    }
  };
}

const lerpAngle = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;
function localStorageHas() {
  try {
    return !!localStorage.getItem('iron-pass-save-1');
  } catch {
    return true;
  }
}
export { HALF, UP };
