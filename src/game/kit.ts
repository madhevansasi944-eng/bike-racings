import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patch } from './world';

/** colour, metalness, roughness, clearcoat */
export type Mat = [number, number, number, number];

/** Superellipse section along Z: [z, y, halfWidth, top, bottom, exponent] */
export type Sec = [number, number, number, number, number, number];

const cr = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/** Smooth organic body from a handful of cross-sections. */
export function loft(secs: Sec[], sub = 5, rad = 20) {
  const rows: Sec[] = [];
  for (let i = 0; i < secs.length - 1; i++)
    for (let k = 0; k < sub; k++) {
      const a = secs[Math.max(0, i - 1)], b = secs[i], c = secs[i + 1], d = secs[Math.min(secs.length - 1, i + 2)];
      rows.push(b.map((_, j) => cr(a[j], b[j], c[j], d[j], k / sub)) as Sec);
    }
  rows.push(secs[secs.length - 1]);
  const pos: number[] = [], uv: number[] = [], ix: number[] = [];
  rows.forEach(([z, y, w, t, b, e], ri) => {
    for (let k = 0; k <= rad; k++) {
      const th = (k / rad) * Math.PI * 2;
      const c = Math.cos(th), s = Math.sin(th);
      const p = 2 / Math.max(1.2, e);
      pos.push(Math.max(0.0005, w) * Math.sign(c) * Math.pow(Math.abs(c), p), y + (s > 0 ? Math.max(0.0005, t) : Math.max(0.0005, b)) * Math.sign(s) * Math.pow(Math.abs(s), p), z);
      uv.push(k / rad, ri / rows.length);
    }
  });
  const V = rad + 1;
  const up = secs[secs.length - 1][0] > secs[0][0];
  for (let r = 0; r < rows.length - 1; r++) for (let k = 0; k < rad; k++) {
    const a = r * V + k, b = a + 1, c = a + V, d = c + 1;
    if (up) ix.push(a, b, c, b, d, c);
    else ix.push(a, c, b, b, c, d);
  }
  for (const [row, flip] of [[0, up], [rows.length - 1, !up]] as [number, boolean][]) {
    const o = pos.length / 3;
    pos.push(0, rows[row][1], rows[row][0]);
    uv.push(0.5, 0.5);
    for (let k = 0; k < rad; k++) {
      const a = row * V + k;
      if (flip) ix.push(o, a + 1, a);
      else ix.push(o, a, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  // weld the seam normal
  const n = g.getAttribute('normal');
  for (let r = 0; r < rows.length; r++) {
    const a = r * V, b = a + rad;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Box with chamfered edges so it catches light. */
export function rbox(w: number, h: number, d: number, x = 0, y = 0, z = 0, r = 0.015) {
  r = Math.min(r, w / 2.2, h / 2.2);
  const s = new THREE.Shape();
  const a = w / 2 - r, b = h / 2 - r;
  s.moveTo(-a, -b - 0);
  s.lineTo(a, -b);
  s.lineTo(a, b);
  s.lineTo(-a, b);
  s.closePath();
  const dd = Math.max(0.001, d - 2 * r);
  return new THREE.ExtrudeGeometry(s, { depth: dd, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 2 }).translate(x, y, z - dd / 2);
}

export function tube(pts: [number, number, number][], r: number, seg = 24, rad = 8) {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  return new THREE.TubeGeometry(c, seg, r, rad, false);
}

export function rod(a: [number, number, number], b: [number, number, number], r1: number, r2 = r1, rad = 10) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const d = B.clone().sub(A), l = d.length();
  const g = new THREE.CylinderGeometry(r2, r1, l, rad);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
}

/** Cylinder whose axis is X (wheels, axles, covers). */
export const drum = (r: number, w: number, x = 0, y = 0, z = 0, seg = 20, r2 = r) => new THREE.CylinderGeometry(r, r2, w, seg).rotateZ(Math.PI / 2).translate(x, y, z);

export class Kit {
  private parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, m: Mat, bone = -1) {
    const o = g.index ? g.toNonIndexed() : g;
    const n = o.getAttribute('position').count;
    const c = new THREE.Color(m[0]);
    const col = new Float32Array(n * 3), mr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col.set([c.r, c.g, c.b], i * 3);
      mr.set([m[1], m[2], m[3]], i * 3);
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', o.getAttribute('position'));
    out.setAttribute('normal', o.getAttribute('normal'));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setAttribute('aMR', new THREE.BufferAttribute(mr, 3));
    if (bone >= 0) {
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        si[i * 4] = bone;
        sw[i * 4] = 1;
      }
      out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    }
    this.parts.push(out);
    return this;
  }
  /** Adds the part and its left/right mirror. */
  sym(g: THREE.BufferGeometry, m: Mat, bone = -1) {
    const o = g.index ? g.toNonIndexed() : g.clone();
    this.add(o.clone(), m, bone);
    const p = o.getAttribute('position'), n = o.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      p.setX(i, -p.getX(i));
      n.setX(i, -n.getX(i));
    }
    for (let i = 0; i < p.count; i += 3)
      for (const a of [p, n]) {
        const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1);
        a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2));
        a.setXYZ(i + 2, x, y, z);
      }
    return this.add(o, m, bone);
  }
  build() {
    return mergeGeometries(this.parts)!;
  }
}

let uberMat: THREE.MeshPhysicalMaterial | null = null;
/** One material for every machine and rider: finish comes from vertex data, so a whole bike is a few draw calls. */
export function uber() {
  if (uberMat) return uberMat;
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 1, roughness: 1, clearcoat: 1, clearcoatRoughness: 0.09 });
  patch(m, 'uber', (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMR; varying vec3 vMR; varying vec3 vOP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMR=aMR; vOP=position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMR; varying vec3 vOP;\nfloat hh(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }\nfloat vn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(hh(i),hh(i+vec3(1,0,0)),f.x),mix(hh(i+vec3(0,1,0)),hh(i+vec3(1,1,0)),f.x),f.y),mix(mix(hh(i+vec3(0,0,1)),hh(i+vec3(1,0,1)),f.x),mix(hh(i+vec3(0,1,1)),hh(i+vec3(1,1,1)),f.x),f.y),f.z); }')
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat gr=vn(vOP*9.)*.6+vn(vOP*31.)*.4; diffuseColor.rgb*=mix(1.,.72+.5*gr,1.-vMR.z*.8);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(vMR.y*(.82+.42*gr),.04,1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vMR.x;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat*=vMR.z;');
  });
  return (uberMat = m);
}
