import * as THREE from 'three';
import grassUrl from '../assets/grass.webp';
import rockUrl from '../assets/rock.webp';
import dirtUrl from '../assets/dirt.webp';
import asphaltUrl from '../assets/asphalt.webp';
import facadeUrl from '../assets/facade.webp';
import pineUrl from '../assets/pine.webp';
import leafUrl from '../assets/leaf.webp';
import tuftUrl from '../assets/tuft.webp';
import { makeRng } from './math';

export interface Textures {
  grass: THREE.Texture;
  rock: THREE.Texture;
  dirt: THREE.Texture;
  asphalt: THREE.Texture;
  facade: THREE.Texture;
  pine: THREE.Texture;
  leaf: THREE.Texture;
  tuft: THREE.Texture;
  noise: THREE.DataTexture;
  waves: THREE.DataTexture;
  puff: THREE.Texture;
  fabric: THREE.Texture;
  corrugated: THREE.Texture;
  roof: THREE.Texture;
  metal: THREE.Texture;
}

/** Tileable value-noise fbm, one independent field per channel. */
function noiseTile(size: number) {
  const data = new Uint8Array(size * size * 4);
  for (let ch = 0; ch < 4; ch++) {
    const f = new Float32Array(size * size);
    const r = makeRng(100 + ch * 37);
    let amp = 1;
    for (let cells = 4; cells <= 64; cells *= 2) {
      const g = new Float32Array(cells * cells).map(() => r());
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * cells, fy = (y / size) * cells;
          const xi = Math.floor(fx), yi = Math.floor(fy);
          let u = fx - xi, v = fy - yi;
          u = u * u * (3 - 2 * u);
          v = v * v * (3 - 2 * v);
          const x1 = (xi + 1) % cells, y1 = (yi + 1) % cells;
          const a = g[yi * cells + xi], b = g[yi * cells + x1], c = g[y1 * cells + xi], d = g[y1 * cells + x1];
          f[y * size + x] += (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * amp;
        }
      amp *= 0.52;
    }
    let lo = 1e9, hi = -1e9;
    for (const v of f) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (let i = 0; i < f.length; i++) data[i * 4 + ch] = ((f[i] - lo) / (hi - lo)) * 255;
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Tileable water normals from summed directional sines. */
function waveTile(size: number) {
  const r = makeRng(5);
  const w: number[][] = [];
  for (let i = 0; i < 46; i++) {
    const k = 1 + Math.floor(Math.pow(r(), 1.6) * 17);
    const a = (r() - 0.5) * 2.6 + 0.6;
    w.push([Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), r() * 6.28, 1 / Math.pow(k, 0.95)]);
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let dx = 0, dy = 0, h = 0;
      for (const [kx, ky, p, a] of w) {
        const th = 6.28318 * ((kx * x) / size + (ky * y) / size) + p;
        const c = Math.cos(th) * a;
        dx += c * kx;
        dy += c * ky;
        h += Math.sin(th) * a;
      }
      const o = (y * size + x) * 4;
      data[o] = Math.max(0, Math.min(255, 127.5 + dx * 9));
      data[o + 1] = Math.max(0, Math.min(255, 127.5 + dy * 9));
      data[o + 2] = Math.max(0, Math.min(255, 127.5 + h * 26));
      data[o + 3] = 255;
    }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export async function loadTextures(): Promise<Textures> {
  const L = new THREE.TextureLoader();
  const load = async (url: string, repeat: boolean) => {
    const t = await L.loadAsync(url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  const [grass, rock, dirt, asphalt, facade, pine, leaf, tuft] = await Promise.all([
    load(grassUrl, true), load(rockUrl, true), load(dirtUrl, true), load(asphaltUrl, true), load(facadeUrl, true),
    load(pineUrl, false), load(leafUrl, false), load(tuftUrl, false),
  ]);
  const r = makeRng(11);
  const puff = canvasTex(128, 128, (g) => {
    for (let i = 0; i < 46; i++) {
      const a = r() * 6.28, d = r() * 30, s = 12 + r() * 24;
      const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d;
      const gr = g.createRadialGradient(x, y, 0, x, y, s);
      gr.addColorStop(0, 'rgba(255,255,255,0.16)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
    }
  }, false, false);
  const fabric = canvasTex(128, 128, (g) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 2) for (let x = 0; x < 128; x += 2) {
      const v = ((x / 2 + y / 2) % 2 ? 150 : 95) + (r() - 0.5) * 50;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, y, 2, 2);
    }
  }, false);
  const corrugated = canvasTex(256, 256, (g) => {
    for (let x = 0; x < 256; x++) {
      const v = 150 + Math.sin((x / 256) * Math.PI * 2 * 12) * 62;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, 0, 1, 256);
    }
    for (let i = 0; i < 260; i++) {
      const x = r() * 256, y = r() * 256, l = 6 + r() * 60;
      g.fillStyle = `rgba(${92 + r() * 40},${46 + r() * 22},22,${0.05 + r() * 0.24})`;
      g.fillRect(x, y, 1 + r() * 3, l);
    }
  });
  const roof = canvasTex(256, 256, (g) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const v = 120 + r() * 60;
      g.fillStyle = `rgb(${v},${v * 0.98},${v * 0.95})`;
      g.fillRect(x * 16 + (y % 2) * 8 - 8, y * 16, 16, 16);
      g.fillStyle = 'rgba(0,0,0,0.42)';
      g.fillRect(0, y * 16, 256, 2.4);
      g.fillRect(x * 16 + (y % 2) * 8 - 8, y * 16, 1.2, 16);
    }
  });
  const metal = canvasTex(256, 256, (g) => {
    g.fillStyle = '#8c8c8c';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      const v = r() * 255;
      g.strokeStyle = `rgba(${v},${v},${v},0.13)`;
      g.beginPath();
      const x = r() * 256, y = r() * 256, a = r() * 6.28, l = 3 + r() * 26;
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
  }, false);
  return { grass, rock, dirt, asphalt, facade, pine, leaf, tuft, noise: noiseTile(256), waves: waveTile(256), puff, fabric, corrugated, roof, metal };
}
