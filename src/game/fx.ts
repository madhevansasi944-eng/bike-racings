import * as THREE from 'three';
import { atmosUniforms } from './sky';

const MAX = 1500;
const QUADS = 700;

export interface Emit {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  spread?: number;
  life: number;
  s0: number; s1: number;
  col: [number, number, number];
  a: number;
  glow?: boolean;
  drag?: number;
  grav?: number;
}

const rnd = () => Math.random() * 2 - 1;

export class Fx {
  private p = new Float32Array(MAX * 16);
  private n = 0;
  private geo: THREE.InstancedBufferGeometry;
  private aP: THREE.InstancedBufferAttribute;
  private aC: THREE.InstancedBufferAttribute;
  private aR: THREE.InstancedBufferAttribute;
  private aV: THREE.InstancedBufferAttribute;
  private mat: THREE.ShaderMaterial;
  private streaks: THREE.InstancedMesh;
  private lines: { a: THREE.Vector3; b: THREE.Vector3; w: number; t: number; life: number; c: THREE.Color }[] = [];
  private lights: { l: THREE.PointLight; t: number; life: number; i: number }[] = [];
  private skid: THREE.Mesh;
  private skPos = new Float32Array(QUADS * 12);
  private skA = new Float32Array(QUADS * 4);
  private skI = 0;
  private rain: THREE.LineSegments;
  private last = new Map<object, THREE.Vector3>();

  constructor(private scene: THREE.Scene, puff: THREE.Texture) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    this.aP = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.aC = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.aR = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
    this.aV = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    g.setAttribute('aV', this.aV);
    for (const a of [this.aP, this.aC, this.aR, this.aV]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aP', this.aP);
    g.setAttribute('aC', this.aC);
    g.setAttribute('aR', this.aR);
    g.instanceCount = 0;
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...atmosUniforms, tPuff: { value: puff }, uAmb: { value: new THREE.Color(1, 1, 1) }, uSun: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `attribute vec4 aP,aC; attribute vec2 aR; attribute vec3 aV; varying vec2 vU; varying vec4 vC; varying float vG; varying vec3 vD;
        void main(){ float c=cos(aR.x),s=sin(aR.x); vec2 q=position.xy; vU=q+.5; vC=aC; vG=aR.y; vec4 mv=viewMatrix*vec4(aP.xyz,1.); vD=aP.xyz-cameraPosition; if(aR.y>1.5){ vec2 d=(mat3(viewMatrix)*aV).xy*.03; float l=length(d); vec2 n=l>.001?d/l:vec2(0.,1.); mv.xy+=n*q.y*(aP.w+l)+vec2(-n.y,n.x)*q.x*aP.w; } else mv.xy+=vec2(q.x*c-q.y*s,q.x*s+q.y*c)*aP.w; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D tPuff; uniform vec3 uAmb,uSun,uSunDir; varying vec2 vU; varying vec4 vC; varying float vG; varying vec3 vD;
        void main(){ float t=texture2D(tPuff,vU).a; float r=length(vU-.5)*2.; float core=pow(max(0.,1.-r),1.6);
          float a=mix(t*1.5,core,step(1.5,vG))*vC.a; float back=pow(max(dot(normalize(vD),uSunDir),0.),6.);
          vec3 lit=vC.rgb*(uAmb+uSun*(.35+.4*vU.y+back*1.4));
          vec3 c=mix(lit,vC.rgb,step(.5,vG)); a=clamp(a,0.,1.); gl_FragColor=vec4(c*a,a*(1.-step(.5,vG))); }`,
    });
    const m = new THREE.Mesh(g, this.mat);
    m.frustumCulled = false;
    m.renderOrder = 20;
    scene.add(m);

    this.streaks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }), 220);
    this.streaks.count = 0;
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 21;
    this.streaks.setColorAt(0, new THREE.Color());
    scene.add(this.streaks);

    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xffa050, 0, 60, 1.7);
      scene.add(l);
      this.lights.push({ l, t: 1, life: 1, i: 0 });
    }

    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.skPos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aA', new THREE.BufferAttribute(this.skA, 1).setUsage(THREE.DynamicDrawUsage));
    const ix: number[] = [];
    for (let i = 0; i < QUADS; i++) ix.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3);
    sg.setIndex(ix);
    this.skid = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide,
      vertexShader: 'attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(.008,.008,.009,vA); }',
    }));
    this.skid.frustumCulled = false;
    this.skid.renderOrder = 3;
    scene.add(this.skid);

    const rp = new Float32Array(2600 * 6);
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * 20, y = Math.random() * 18, z = rnd() * 20;
      rp.set([x, y, z, x, y + 1, z], i * 6);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3() } },
      vertexShader: `uniform float uT; uniform vec3 uC,uV; varying float vA; void main(){ float tip=fract(position.y); vec3 b=position; float top=mod(float(gl_VertexID),2.); b.y-=top; b.y-=uT*24.; b=mod(b-uC+vec3(20.,9.,20.),vec3(40.,18.,40.))-vec3(20.,9.,20.)+uC; b+=(vec3(.4,24.,.2)-uV)*top*.022; vA=.26*(1.-top*.7); gl_Position=projectionMatrix*viewMatrix*vec4(b,1.); }`,
      fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(.62,.68,.74,vA); }',
    }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 22;
    scene.add(this.rain);
  }

  setSky(amb: THREE.Color, sun: THREE.Color, rain: boolean) {
    this.mat.uniforms.uAmb.value.copy(amb);
    this.mat.uniforms.uSun.value.copy(sun);
    this.rain.visible = rain;
  }

  clear() {
    this.n = 0;
    this.lines.length = 0;
    this.skA.fill(0);
    this.last.clear();
    for (const l of this.lights) l.l.intensity = 0;
  }

  emit(e: Emit, count = 1) {
    for (let i = 0; i < count; i++) {
      const k = this.n < MAX ? this.n++ : Math.floor(Math.random() * MAX);
      const s = e.spread ?? 0;
      this.p.set([
        e.x, e.y, e.z, (e.vx ?? 0) + rnd() * s, (e.vy ?? 0) + rnd() * s, (e.vz ?? 0) + rnd() * s, 0, e.life * (0.7 + Math.random() * 0.6),
        e.s0 * (0.8 + Math.random() * 0.4), e.s1 * (0.8 + Math.random() * 0.4), e.col[0], e.col[1], e.col[2], e.a, (e.glow ? (e.s1 < 0.12 ? 2 : 1) : 0) + (e.drag ?? 1) * 0.01, e.grav ?? 0,
      ], k * 16);
    }
  }

  line(a: THREE.Vector3, b: THREE.Vector3, w: number, life: number, r: number, g: number, bl: number) {
    if (this.lines.length > 210) return;
    this.lines.push({ a: a.clone(), b: b.clone(), w, t: 0, life, c: new THREE.Color(r, g, bl) });
  }

  bolt(a: THREE.Vector3, b: THREE.Vector3) {
    for (let k = 0; k < 2; k++) {
      let prev = a.clone();
      const n = 9;
      for (let i = 1; i <= n; i++) {
        const q = a.clone().lerp(b, i / n);
        if (i < n) q.add(new THREE.Vector3(rnd(), rnd(), rnd()).multiplyScalar(0.35 + a.distanceTo(b) * 0.025));
        this.line(prev, q, k ? 0.02 : 0.045, 0.16, 2.4, 4, 9);
        prev = q;
      }
    }
    this.flash(b, 0x8fb4ff, 90, 0.18);
  }

  flash(p: THREE.Vector3, col: number, i: number, life: number) {
    let best = this.lights[0];
    for (const l of this.lights) if (l.t / l.life > best.t / best.life) best = l;
    best.l.position.copy(p);
    best.l.color.setHex(col);
    best.t = 0;
    best.life = life;
    best.i = i;
  }

  sparks(p: THREE.Vector3, n: number, vx = 0, vz = 0) {
    this.emit({ x: p.x, y: p.y, z: p.z, vx, vy: 2.4, vz, spread: 4.5, life: 0.4, s0: 0.045, s1: 0.018, col: [7, 3.4, 1.1], a: 1, glow: true, grav: 11, drag: 0.8 }, n);
  }

  dust(p: THREE.Vector3, col: [number, number, number], a: number, vx = 0, vz = 0, size = 1) {
    this.emit({ x: p.x + rnd() * 0.15, y: p.y + 0.12, z: p.z + rnd() * 0.15, vx, vy: 0.7, vz, spread: 0.6, life: 1.1, s0: 0.35 * size, s1: 2.3 * size, col, a, drag: 1.5, grav: -0.15 });
  }

  explode(p: THREE.Vector3, size = 1) {
    this.flash(p, 0xffa04c, 210 * size, 0.45);
    this.emit({ x: p.x, y: p.y + 0.5, z: p.z, vy: 3, spread: 6 * size, life: 0.55, s0: 1.4 * size, s1: 4.6 * size, col: [5.5, 1.9, 0.42], a: 0.85, glow: true, drag: 3 }, 20);
    this.emit({ x: p.x, y: p.y + 0.4, z: p.z, vy: 1, spread: 3 * size, life: 0.2, s0: 3 * size, s1: 7 * size, col: [9, 6, 3], a: 0.9, glow: true }, 3);
    this.emit({ x: p.x, y: p.y + 1, z: p.z, vy: 3.8, spread: 3.4 * size, life: 2.8, s0: 1.8 * size, s1: 7 * size, col: [0.1, 0.09, 0.085], a: 0.62, drag: 1.6, grav: -0.9 }, 18);
    this.emit({ x: p.x, y: p.y + 0.3, z: p.z, vy: 7, spread: 11 * size, life: 0.9, s0: 0.1, s1: 0.03, col: [9, 4, 1.2], a: 1, glow: true, grav: 13, drag: 0.6 }, 30);
    this.emit({ x: p.x, y: p.y + 0.3, z: p.z, vy: 6, spread: 6 * size, life: 1.3, s0: 0.2, s1: 0.14, col: [0.03, 0.03, 0.03], a: 1, grav: 14, drag: 0.3 }, 16);
    this.emit({ x: p.x, y: p.y + 0.1, z: p.z, vy: 0.5, spread: 8 * size, life: 1.2, s0: 1 * size, s1: 4 * size, col: [0.42, 0.36, 0.29], a: 0.35, drag: 3 }, 12);
  }

  /** Leaves a tyre mark while called every frame for the same key. */
  mark(key: object, x: number, y: number, z: number, yaw: number, w: number, a: number) {
    const l = this.last.get(key);
    const cur = new THREE.Vector3(x, y + 0.02, z);
    if (l && l.distanceTo(cur) < 0.35) return;
    this.last.set(key, cur);
    if (!l || l.distanceTo(cur) > 3 || a <= 0.01) return;
    const i = this.skI;
    this.skI = (i + 1) % QUADS;
    const lx = Math.cos(yaw) * w * 0.5, lz = -Math.sin(yaw) * w * 0.5;
    this.skPos.set([l.x + lx, l.y, l.z + lz, l.x - lx, l.y, l.z - lz, x + lx, y + 0.02, z + lz, x - lx, y + 0.02, z - lz], i * 12);
    this.skA.set([a, a, a, a], i * 4);
    const g = this.skid.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('aA').needsUpdate = true;
  }

  update(dt: number, cam: THREE.Vector3, camVel: THREE.Vector3, t: number) {
    const p = this.p;
    let i = 0;
    while (i < this.n) {
      const o = i * 16;
      p[o + 6] += dt;
      if (p[o + 6] >= p[o + 7]) {
        this.n--;
        if (i < this.n) p.copyWithin(o, this.n * 16, this.n * 16 + 16);
        continue;
      }
      const fl = Math.floor(p[o + 14]);
      const dr = Math.exp(-(p[o + 14] - fl) * 100 * dt);
      p[o + 3] *= dr;
      p[o + 5] *= dr;
      p[o + 4] = p[o + 4] * dr - p[o + 15] * dt;
      p[o] += p[o + 3] * dt;
      p[o + 1] += p[o + 4] * dt;
      p[o + 2] += p[o + 5] * dt;
      const k = p[o + 6] / p[o + 7];
      this.aP.array.set([p[o], p[o + 1], p[o + 2], p[o + 8] + (p[o + 9] - p[o + 8]) * Math.sqrt(k)], i * 4);
      const fade = fl ? 1 - k * k : Math.min(1, k * 9) * (1 - k);
      const cool = fl === 1 ? 1 - k * 0.8 : 1;
      this.aC.array.set([p[o + 10] * cool, p[o + 11] * cool * cool, p[o + 12] * cool * cool, p[o + 13] * fade], i * 4);
      if (fl === 2) this.aV.array.set([p[o + 3], p[o + 4], p[o + 5]], i * 3);
      this.aR.array.set([(o * 1.7) % 6.28 + k * 0.7, fl], i * 2);
      i++;
    }
    this.geo.instanceCount = this.n;
    this.aP.needsUpdate = this.aC.needsUpdate = this.aR.needsUpdate = this.aV.needsUpdate = true;

    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), D = new THREE.Vector3(), Zv = new THREE.Vector3(0, 0, 1);
    this.lines = this.lines.filter((l) => (l.t += dt) < l.life + dt);
    this.lines.forEach((l, k) => {
      D.subVectors(l.b, l.a);
      const len = D.length() || 0.01;
      Q.setFromUnitVectors(Zv, D.divideScalar(len));
      const f = Math.max(0, 1 - l.t / l.life);
      S.set(l.w * (0.4 + f * 0.6), l.w * (0.4 + f * 0.6), len);
      M.compose(new THREE.Vector3().addVectors(l.a, l.b).multiplyScalar(0.5), Q, S);
      this.streaks.setMatrixAt(k, M);
      this.streaks.setColorAt(k, new THREE.Color(l.c.r * f, l.c.g * f, l.c.b * f));
    });
    this.streaks.count = this.lines.length;
    this.streaks.instanceMatrix.needsUpdate = true;
    if (this.streaks.instanceColor) this.streaks.instanceColor.needsUpdate = true;
    for (const l of this.lights) {
      l.t += dt;
      l.l.intensity = l.t < l.life ? l.i * (1 - l.t / l.life) ** 2 : 0;
    }
    if (this.rain.visible) {
      const u = (this.rain.material as THREE.ShaderMaterial).uniforms;
      u.uT.value = t;
      u.uC.value.copy(cam);
      u.uV.value.copy(camVel);
    }
  }

  dispose() {
    this.scene.remove(this.skid);
  }
}
