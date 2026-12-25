import * as THREE from 'three';
import { Kit, box, drum, loft, rbox, rod, uber, type Mat, type Sec } from './kit';
import { canvasTex } from './textures';

const TYRE: Mat = [0x101011, 0, 0.9, 0];
const DARK: Mat = [0x17191b, 0.1, 0.55, 0];
const GLASS: Mat = [0x0c1013, 0.4, 0.06, 1];
const STEEL: Mat = [0xa9adb0, 0.92, 0.32, 0];
const OLIVE: Mat = [0x4b4f38, 0.25, 0.62, 0];
const LAMP: Mat = [0xe8e6da, 0.2, 0.1, 1];
const RED: Mat = [0x7c0f0a, 0, 0.15, 1];

const mesh = (g: THREE.BufferGeometry) => {
  const m = new THREE.Mesh(g, uber());
  m.castShadow = m.receiveShadow = true;
  return m;
};

const wheels = (k: Kit, zs: number[], x: number, r: number, w: number) => {
  for (const z of zs) {
    k.sym(drum(r, w, x, r, z, 26), TYRE);
    k.sym(drum(r * 0.62, 0.02, x + w / 2, r, z, 20), STEEL);
    k.sym(drum(r * 0.2, 0.03, x + w / 2 + 0.008, r, z, 12), DARK);
    for (let i = 0; i < 5; i++) k.sym(box(0.012, r * 0.42, r * 0.14).translate(0, r * 0.36, 0).rotateX((i / 5) * 6.283).translate(x + w / 2 + 0.012, r, z), DARK);
  }
};

const cars = new Map<string, THREE.BufferGeometry>();
export type CarKind = 'sedan' | 'pickup' | 'truck';
export const CAR_DIM: Record<CarKind, { hw: number; hl: number; h: number }> = { sedan: { hw: 0.95, hl: 2.25, h: 1.45 }, pickup: { hw: 1.0, hl: 2.6, h: 1.8 }, truck: { hw: 1.25, hl: 3.7, h: 3.3 } };

export function buildCar(kind: CarKind, color: number) {
  const key = kind + color;
  if (!cars.has(key)) {
    const k = new Kit();
    const P: Mat = [color, 0.35, 0.34, 1];
    if (kind === 'sedan') {
      k.add(loft([[2.22, 0.55, 0.72, 0.12, 0.2, 4], [2.05, 0.58, 0.86, 0.18, 0.28, 4.5], [1.1, 0.62, 0.92, 0.26, 0.34, 5], [0, 0.62, 0.93, 0.28, 0.36, 5], [-1.3, 0.64, 0.92, 0.3, 0.36, 5], [-2.05, 0.66, 0.85, 0.26, 0.3, 4.5], [-2.25, 0.64, 0.74, 0.18, 0.2, 4]] as Sec[], 5, 30), P);
      k.add(loft([[1.0, 0.86, 0.72, 0.03, 0.04, 4], [0.4, 0.9, 0.73, 0.44, 0.06, 4], [-0.4, 0.9, 0.73, 0.53, 0.06, 4], [-1.1, 0.9, 0.7, 0.46, 0.06, 4], [-1.75, 0.9, 0.68, 0.05, 0.05, 4]], 5, 26), GLASS);
      k.add(loft([[0.32, 1.37, 0.6, 0.045, 0.03, 4], [-0.4, 1.39, 0.64, 0.06, 0.03, 4], [-1.05, 1.34, 0.6, 0.05, 0.03, 4]], 4, 22), P);
      k.sym(rod([0.66, 0.9, 0.98], [0.6, 1.36, 0.28], 0.035), P);
      k.sym(rod([0.7, 0.9, -0.42], [0.63, 1.38, -0.4], 0.035), P);
      k.sym(rod([0.66, 0.92, -1.75], [0.59, 1.34, -1.05], 0.045), P);
      wheels(k, [1.4, -1.35], 0.8, 0.33, 0.22);
      k.sym(rbox(0.32, 0.12, 0.08, 0.6, 0.66, 2.1, 0.03), LAMP);
      k.sym(rbox(0.3, 0.13, 0.06, 0.6, 0.74, -2.19, 0.03), RED);
      k.add(rbox(1.1, 0.16, 0.06, 0, 0.46, 2.18, 0.02), DARK);
      k.sym(rbox(0.09, 0.12, 0.16, 0.98, 0.98, 0.62, 0.03), P);
      k.add(rbox(0.5, 0.11, 0.02, 0, 0.6, -2.24, 0.005), [0xd8d3bf, 0, 0.5, 0]);
    } else if (kind === 'pickup') {
      k.add(loft([[2.55, 0.78, 0.82, 0.2, 0.26, 5], [2.35, 0.8, 0.95, 0.26, 0.32, 6], [1.3, 0.82, 0.97, 0.3, 0.34, 6], [0.6, 0.82, 0.98, 0.3, 0.34, 6]], 4, 26), P);
      k.add(rbox(1.94, 0.62, 1.7, 0, 0.8, -0.2, 0.05), P);
      k.add(loft([[1.05, 1.1, 0.84, 0.03, 0.05, 5], [0.5, 1.12, 0.84, 0.56, 0.05, 5], [-0.6, 1.12, 0.84, 0.62, 0.05, 5], [-0.98, 1.12, 0.82, 0.4, 0.05, 5]], 5, 24), GLASS);
      k.add(rbox(1.5, 0.07, 1.25, 0, 1.74, -0.12, 0.03), P);
      k.sym(rod([0.79, 1.12, 1.0], [0.73, 1.73, 0.45], 0.04), P);
      k.sym(rod([0.8, 1.12, -0.95], [0.73, 1.73, -0.68], 0.06), P);
      k.add(rbox(1.94, 0.1, 1.6, 0, 0.62, -1.78, 0.02), DARK);
      k.sym(rbox(0.08, 0.52, 1.62, 0.93, 0.86, -1.78, 0.02), P);
      k.add(rbox(1.94, 0.5, 0.08, 0, 0.86, -2.57, 0.02), P);
      k.add(rbox(1.1, 0.42, 0.9, 0.1, 0.86, -1.6, 0.03), [0x6d5a3c, 0, 0.9, 0]);
      wheels(k, [1.6, -1.65], 0.85, 0.42, 0.28);
      k.sym(rbox(0.3, 0.17, 0.07, 0.7, 0.92, 2.44, 0.03), LAMP);
      k.sym(rbox(0.09, 0.3, 0.05, 0.92, 0.88, -2.6, 0.02), RED);
      k.add(rbox(1.7, 0.16, 0.14, 0, 0.55, 2.55, 0.03), STEEL);
      k.add(rbox(1.0, 0.24, 0.05, 0, 0.84, 2.5, 0.02), DARK);
    } else {
      k.add(loft([[3.68, 1.2, 0.9, 0.35, 0.5, 6], [3.55, 1.25, 1.1, 0.5, 0.62, 7], [2.7, 1.3, 1.13, 1.15, 0.7, 7], [1.9, 1.3, 1.13, 1.2, 0.7, 8]], 4, 28), P);
      k.add(rbox(2.0, 0.72, 0.05, 0, 1.95, 3.06, 0.05).rotateX(0), GLASS);
      k.sym(rbox(0.03, 0.62, 0.75, 1.13, 1.9, 2.42, 0.01), GLASS);
      k.add(rbox(2.46, 2.36, 5.4, 0, 2.08, -0.98, 0.04), [0xd3cec2, 0.1, 0.6, 0.1]);
      k.add(box(0.9, 0.2, 7.0, 0, 0.72, -0.1), DARK);
      for (let i = 0; i < 9; i++) k.sym(box(0.02, 2.2, 0.05, 1.235, 2.08, -3.4 + i * 0.6), [0xaaa598, 0.2, 0.6, 0]);
      k.add(box(0.03, 2.2, 0.04, 0, 2.08, -3.7), DARK);
      wheels(k, [2.7, -1.7, -2.75], 0.98, 0.48, 0.3);
      k.sym(rbox(0.3, 0.2, 0.08, 0.8, 0.92, 3.62, 0.03), LAMP);
      k.sym(rbox(0.26, 0.14, 0.06, 0.95, 0.82, -3.72, 0.02), RED);
      k.add(rbox(2.2, 0.22, 0.16, 0, 0.6, 3.62, 0.03), STEEL);
    }
    cars.set(key, k.build());
  }
  return mesh(cars.get(key)!);
}

export function buildTurret() {
  const root = new THREE.Group(), head = new THREE.Group();
  const k = new Kit();
  for (let i = 0; i < 4; i++) k.add(rod([0, 1.1, 0], [Math.cos(i * 1.571 + 0.78) * 0.9, 0, Math.sin(i * 1.571 + 0.78) * 0.9], 0.05), DARK);
  k.add(rod([0, 0.2, 0], [0, 1.25, 0], 0.13, 0.1, 14), OLIVE);
  for (let i = 0; i < 9; i++) {
    const a = 0.5 + (i / 9) * 5.3;
    k.add(loft([[-0.33, 0, 0.12, 0.09, 0.09, 2.6], [0, 0, 0.17, 0.12, 0.12, 2.8], [0.33, 0, 0.12, 0.09, 0.09, 2.6]], 2, 10).translate(0, 0.12 + (i % 2) * 0.2, 1.35).rotateY(a), [0x9c8a66, 0, 0.95, 0]);
  }
  root.add(mesh(k.build()));
  const h = new Kit();
  h.add(rbox(0.5, 0.42, 0.75, 0, 0, -0.05, 0.04), OLIVE);
  h.sym(rod([0.13, 0.04, 0.3], [0.13, 0.04, 1.35], 0.035), DARK);
  h.sym(rod([0.13, 0.04, 1.2], [0.13, 0.04, 1.42], 0.05), DARK);
  h.sym(rbox(0.05, 0.75, 0.95, 0.44, 0.1, 0.3, 0.015).rotateY(0.12), [0x5a4a3a, 0.7, 0.6, 0]);
  h.add(rbox(0.24, 0.3, 0.3, 0.36, -0.12, -0.2, 0.02), DARK);
  h.add(drum(0.05, 0.06, 0, 0, 0, 14).rotateY(1.571).translate(0, 0.26, 0.32), RED);
  head.add(mesh(h.build()));
  head.position.y = 1.45;
  root.add(head);
  return { root, head };
}

export function buildBarrel() {
  const k = new Kit();
  const R: Mat = [0x9b2a1a, 0.3, 0.5, 0.1];
  k.add(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 20).translate(0, 0.45, 0), R);
  for (const y of [0.02, 0.32, 0.6, 0.89]) k.add(new THREE.TorusGeometry(0.302, 0.014, 6, 22).rotateX(Math.PI / 2).translate(0, y, 0), R);
  k.add(rbox(0.3, 0.24, 0.01, 0, 0.46, 0.3, 0.003), [0xe0a50f, 0, 0.6, 0]);
  return mesh(k.build());
}

export function buildCrate(kind: 'cache' | 'ammo' | 'health' | 'nitro') {
  const c = { cache: 0x5b5136, ammo: 0x47502f, health: 0xd8d4c8, nitro: 0x1f4d7c }[kind];
  const s = kind === 'cache' ? 1.35 : 0.75;
  const k = new Kit();
  k.add(rbox(1, 0.62, 0.7, 0, 0.33, 0, 0.03), [c, 0.15, 0.6, 0.1]);
  k.sym(rbox(0.07, 0.66, 0.74, 0.32, 0.33, 0, 0.01), STEEL);
  k.add(rbox(0.16, 0.12, 0.03, 0, 0.44, 0.36, 0.01), STEEL);
  if (kind === 'health') {
    k.add(box(0.3, 0.09, 0.012, 0, 0.36, 0.355), [0xb5121b, 0, 0.5, 0]);
    k.add(box(0.09, 0.3, 0.012, 0, 0.36, 0.356), [0xb5121b, 0, 0.5, 0]);
  }
  const m = mesh(k.build());
  m.scale.setScalar(s);
  return m;
}

export function buildMine() {
  const k = new Kit();
  k.add(new THREE.CylinderGeometry(0.2, 0.24, 0.1, 18).translate(0, 0.05, 0), OLIVE);
  k.add(new THREE.CylinderGeometry(0.07, 0.08, 0.05, 12).translate(0, 0.12, 0), [0xc31c10, 0, 0.3, 1]);
  return mesh(k.build());
}

export function buildRocket() {
  const k = new Kit();
  k.add(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 12).rotateX(Math.PI / 2), OLIVE);
  k.add(new THREE.ConeGeometry(0.045, 0.16, 12).rotateX(Math.PI / 2).translate(0, 0, 0.33), [0xb0301c, 0.2, 0.4, 0.4]);
  for (let i = 0; i < 4; i++) k.add(box(0.005, 0.12, 0.12).translate(0, 0.08, -0.2).rotateZ(i * 1.571), DARK);
  return mesh(k.build());
}

/** Start or finish gantry spanning the road. */
export function buildGantry(label: string, width: number) {
  const g = new THREE.Group();
  const k = new Kit();
  const w = width / 2 + 2.2;
  k.sym(rod([w, -1, 0], [w, 6.6, 0], 0.16, 0.13, 12), STEEL);
  k.sym(rod([w, -1, 0.7], [w, 6.6, 0], 0.08), STEEL);
  for (const [y, z] of [[6.5, 0.25], [6.5, -0.25], [5.4, 0.25], [5.4, -0.25]]) k.add(rod([-w, y, z], [w, y, z], 0.05), STEEL);
  for (let i = 0; i < 14; i++) k.add(rod([-w + (i / 14) * w * 2, i % 2 ? 6.5 : 5.4, 0.25], [-w + ((i + 1) / 14) * w * 2, i % 2 ? 5.4 : 6.5, 0.25], 0.025), STEEL);
  g.add(mesh(k.build()));
  const t = canvasTex(2048, 200, (c) => {
    c.fillStyle = '#f1efe6';
    c.fillRect(0, 0, 2048, 200);
    c.fillStyle = '#141616';
    for (let i = 0; i < 64; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) {
      c.fillRect(i * 32, j * 20, 32, 20);
      c.fillRect(i * 32, 160 + j * 20, 32, 20);
    }
    c.font = '900 108px "Overpass Variable", Arial, sans-serif';
    c.textAlign = 'center';
    c.fillText(label, 1024, 139);
  }, true, false);
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 });
  const pl = new THREE.PlaneGeometry(w * 2 - 1, ((w * 2 - 1) * 200) / 2048);
  for (const s of [1, -1]) {
    const m = new THREE.Mesh(pl, mat);
    m.position.set(0, 5.95, s * 0.32);
    m.rotation.y = s > 0 ? 0 : Math.PI;
    m.castShadow = true;
    g.add(m);
  }
  const line = new THREE.Mesh(new THREE.PlaneGeometry(width, 1.2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: canvasTex(512, 64, (c) => {
    for (let i = 0; i < 24; i++) for (let j = 0; j < 3; j++) {
      c.fillStyle = (i + j) % 2 ? '#e9e7de' : '#17191a';
      c.fillRect(i * 21.4, j * 21.4, 21.6, 21.6);
    }
  }, true, false), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  line.position.y = 0.07;
  line.receiveShadow = true;
  g.add(line);
  return g;
}

/** Soft vertical light used to mark objectives at a distance. */
export function buildBeacon(color: number, h = 90, r = 1.6) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20, 1, true).translate(0, h / 2, 0), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(color) } },
    vertexShader: 'varying vec2 vU; varying vec3 vN,vV; void main(){ vU=uv; vec4 m=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-m.xyz; gl_Position=projectionMatrix*m; }',
    fragmentShader: 'uniform vec3 c; varying vec2 vU; varying vec3 vN,vV; void main(){ float f=abs(dot(normalize(vN),normalize(vV))); gl_FragColor=vec4(c*pow(1.-vU.y,2.2)*f*f*.55,1.); }',
  }));
  m.renderOrder = 15;
  return m;
}
