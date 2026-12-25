import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, HALF, HN, RAIL_AT, WORLD, type WorldData, type Path } from './worldgen';
import { canvasTex, type Textures } from './textures';
import { atmosUniforms, FOG_PARS } from './sky';
import { makeRng } from './math';

export const shared = { uTime: { value: 0 }, uWet: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uCam: { value: new THREE.Vector3() }, uNight: { value: 0 } };

type Shader = { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> };
export function patch(mat: THREE.Material, key: string, fn: (s: Shader) => void) {
  mat.onBeforeCompile = (s) => fn(s as unknown as Shader);
  mat.customProgramCacheKey = () => key;
}
const rep = (src: string, a: string, b: string) => {
  if (!src.includes(a)) console.warn('shader chunk missing', a);
  return src.replace(a, b);
};

const BUMP = /* glsl */ `
vec3 bumpN(vec3 pos, vec3 N, float h, float s){
  vec3 sx=dFdx(pos), sy=dFdy(pos); vec3 r1=cross(sy,N), r2=cross(N,sx); float det=dot(sx,r1);
  vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(det)*N - s*g + N*1e-9);
}`;
const DULL = `#include <lights_physical_fragment>
 material.specularColor*=gSpec; material.specularColorBlended*=gSpec; material.specularF90=gSpec;`;

export interface Quality { trees: number; grass: number; view: number; shadow: number; shadowFar: number; msaa: number; bloom: boolean; dpr: number }

export class World {
  group = new THREE.Group();
  normTex!: THREE.DataTexture;
  splatTex!: THREE.DataTexture;
  private chunks: { geos: THREE.BufferGeometry[]; mesh: THREE.Mesh; x: number; z: number; lod: number }[] = [];
  private near: THREE.InstancedMesh[][] = [];
  private rockNear!: THREE.InstancedMesh;
  private rockFar!: THREE.InstancedMesh;
  private refill = new THREE.Vector3(1e9, 0, 0);
  private spinners: THREE.Object3D[] = [];
  private lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffc98a, emissiveIntensity: 0 });
  crates: THREE.Object3D[] = [];
  mapCanvas!: HTMLCanvasElement;

  constructor(scene: THREE.Scene, private renderer: THREE.WebGLRenderer, public data: WorldData, private tex: Textures, private q: Quality) {
    scene.add(this.group);
  }

  async build(progress: (p: number, l: string) => Promise<void>) {
    this.buildDataTextures();
    await progress(0.68, 'Pouring asphalt');
    this.buildTerrain();
    this.buildRoad();
    this.buildWater();
    await progress(0.76, 'Growing trees');
    this.buildTrees();
    this.buildGrass();
    this.buildRocks();
    await progress(0.84, 'Raising the bridge');
    this.buildProps();
    this.buildBridge();
    this.buildTowns();
    this.buildCamps();
    this.buildLandmarks();
    this.mapCanvas = this.drawMap();
  }

  private buildDataTextures() {
    const n = new THREE.DataTexture(this.data.norm, HN, HN, THREE.RGBAFormat, THREE.HalfFloatType);
    n.magFilter = n.minFilter = THREE.LinearFilter;
    n.needsUpdate = true;
    this.normTex = n;
    const s = new THREE.DataTexture(this.data.splat, HN, HN);
    s.magFilter = THREE.LinearFilter;
    s.minFilter = THREE.LinearFilter;
    s.needsUpdate = true;
    this.splatTex = s;
  }

  private buildTerrain() {
    const { tex } = this;
    const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    patch(mat, 'terrain', (s) => {
      Object.assign(s.uniforms, { tGrass: { value: tex.grass }, tRock: { value: tex.rock }, tDirt: { value: tex.dirt }, tSplat: { value: this.splatTex }, tNorm: { value: this.normTex }, tNoise: { value: tex.noise }, uWet: shared.uWet });
      s.vertexShader = rep(rep(rep(s.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vW;'), '#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);'), '#include <project_vertex>', '#include <project_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;');
      let f = s.fragmentShader;
      f = rep(f, '#include <common>', `#include <common>
        varying vec3 vW; uniform sampler2D tGrass,tRock,tDirt,tSplat,tNorm,tNoise; uniform float uWet;
        float gSpec=.35; float gR=1.; float gAO=1.; vec3 gN;${BUMP}`);
      f = rep(f, '#include <map_fragment>', /* glsl */ `
        vec2 muv=((vW.xz+${HALF.toFixed(1)})/${CELL.toFixed(1)}+.5)/${HN.toFixed(1)};
        vec4 sp=texture2D(tSplat,muv); vec4 nt=texture2D(tNorm,muv);
        vec3 wn=normalize(vec3(nt.x,sqrt(max(.02,1.-dot(nt.xy,nt.xy))),nt.y));
        float dist=length(vW-cameraPosition); float far=smoothstep(14.,95.,dist);
        vec4 nz=texture2D(tNoise,vW.xz/640.); vec4 nz2=texture2D(tNoise,vW.xz/71.); vec4 nz3=texture2D(tNoise,vW.xz/9.3);
        vec3 grass=mix(texture2D(tGrass,vW.xz/3.4).rgb,texture2D(tGrass,vW.zx/19.7).rgb,.22+.6*far);
        float dry=smoothstep(.36,.68,nz.r*.62+nz2.g*.38);
        grass*=mix(vec3(.66,.88,.58),vec3(1.42,1.2,.82),dry)*(.78+.44*nz2.b);
        vec3 dirtT=mix(texture2D(tDirt,vW.xz/3.3).rgb,texture2D(tDirt,vW.zx/15.1).rgb,.2+.55*far);
        vec3 ax=abs(wn); float bx=smoothstep(.3,.7,ax.x/(ax.x+ax.z+.001));
        vec3 rs=mix(texture2D(tRock,vW.xy/8.7).rgb,texture2D(tRock,vW.zy/8.7).rgb,bx);
        vec3 rs2=mix(texture2D(tRock,vW.xy/53.).rgb,texture2D(tRock,vW.zy/53.).rgb,bx);
        vec3 rt=texture2D(tRock,vW.xz/10.3).rgb;
        vec3 rock=mix(rs*(.35+rs2*2.2),rt,smoothstep(.74,.93,wn.y));
        float des=smoothstep(.25,.7,sp.a+(nz2.r-.5)*.35);
        float strata=texture2D(tNoise,vec2(vW.y/42.+nz.g*.12,.37)).r;
        rock=mix(rock,rock*mix(vec3(1.05,.6,.4),vec3(1.75,1.2,.82),strata),des);
        vec3 sand=dirtT*mix(vec3(.86,.72,.55),vec3(.88,.62,.42),des)*(.82+.32*nz2.g);
        vec3 alb=grass; alb*=mix(vec3(1.),vec3(.52,.44,.36),clamp(sp.g*1.05,0.,.9));
        alb=mix(alb,sand,des);
        float steep=1.-wn.y;
        alb=mix(alb,rock,smoothstep(.17,.31,steep+(nz2.r-.5)*.16+(nz3.g-.5)*.07));
        float alt=vW.y+(nz2.r-.5)*70.;
        alb=mix(alb,rock*.95,smoothstep(230.,290.,alt)*.75);
        float beach=1.-smoothstep(3.2,6.4,vW.y+(nz2.g-.5)*3.); alb=mix(alb,dirtT*vec3(.84,.76,.62),beach*(1.-smoothstep(.2,.45,steep)));
        vec3 trail=dirtT*mix(vec3(.6,.5,.4),vec3(.84,.6,.42),des)*(.8+.4*nz3.r);
        float edgeN=(nz3.r-.5)*.5;
        alb=mix(alb,trail,smoothstep(.3,.62,sp.r+edgeN*step(.02,sp.r)));
        vec3 verge=mix(dirtT*vec3(.5,.47,.43),grass,.25);
        alb=mix(alb,verge,smoothstep(.4,.75,sp.b+edgeN*step(.02,sp.b))*(1.-des*.4));
        float snow=smoothstep(318.,352.,alt)*smoothstep(.6,.8,wn.y+(nz3.r-.5)*.1);
        float wetS=1.-smoothstep(-.4,1.6,vW.y);
        alb*=1.-wetS*.5;
        float lum=dot(alb,vec3(.4));
        gN=bumpN(vW,wn,lum,.2*(1.-far));
        alb=mix(alb,vec3(.86,.9,.95),snow);
        alb*=mix(1.,.6,uWet);
        gR=mix(mix(.96,.5,uWet),.6,snow); gSpec=mix(.3+wetS*.5,.8,max(uWet*.6,snow*.3)); gAO=nt.z*(1.-sp.g*.35);
        diffuseColor.rgb=alb;`);
      f = rep(f, '#include <roughnessmap_fragment>', 'float roughnessFactor=gR;');
      f = rep(f, '#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz); nonPerturbedNormal=normalize((viewMatrix*vec4(wn,0.)).xyz);');
      f = rep(f, '#include <lights_physical_fragment>', DULL);
      f = rep(f, '#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=gAO; reflectedLight.indirectSpecular*=gAO;');
      s.fragmentShader = f;
    });

    const CS = 64, N = (HN - 1) / CS, V = CS + 1;
    const steps = [1, 2, 4, 8, 16];
    const ring: number[][] = [];
    for (let i = 0; i < CS; i++) ring.push([i, 0]);
    for (let i = 0; i < CS; i++) ring.push([CS, i]);
    for (let i = CS; i > 0; i--) ring.push([i, CS]);
    for (let i = CS; i > 0; i--) ring.push([0, i]);
    const idx = steps.map((st) => {
      const a: number[] = [];
      for (let j = 0; j < CS; j += st)
        for (let i = 0; i < CS; i += st) {
          const p = j * V + i, r = p + st, d = p + V * st, e = d + st;
          a.push(p, d, r, r, d, e);
        }
      for (let k = 0; k < ring.length; k += st) {
        const k2 = (k + st) % ring.length;
        const A = ring[k][1] * V + ring[k][0], B = ring[k2][1] * V + ring[k2][0];
        const C = V * V + k, D = V * V + k2;
        a.push(A, B, C, B, D, C);
      }
      return new THREE.BufferAttribute(new Uint16Array(a), 1);
    });
    for (let cj = 0; cj < N; cj++)
      for (let ci = 0; ci < N; ci++) {
        const pos = new Float32Array((V * V + ring.length) * 3);
        let hi = -1e9, lo = 1e9;
        const put = (o: number, i: number, j: number, drop: number) => {
          const gi = ci * CS + i, gj = cj * CS + j;
          const y = this.data.h[gj * HN + gi];
          pos[o * 3] = gi * CELL - HALF;
          pos[o * 3 + 1] = y - drop;
          pos[o * 3 + 2] = gj * CELL - HALF;
          hi = Math.max(hi, y);
          lo = Math.min(lo, y - drop);
        };
        for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) put(j * V + i, i, j, 0);
        ring.forEach(([i, j], k) => put(V * V + k, i, j, 9));
        if (hi < -4) continue;
        const pa = new THREE.BufferAttribute(pos, 3);
        const x = (ci + 0.5) * CS * CELL - HALF, z = (cj + 0.5) * CS * CELL - HALF;
        const bs = new THREE.Sphere(new THREE.Vector3(x, (hi + lo) / 2, z), Math.hypot(CS * CELL * 0.71, (hi - lo) / 2));
        const geos = idx.map((ix) => {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', pa);
          g.setIndex(ix);
          g.boundingSphere = bs;
          return g;
        });
        const mesh = new THREE.Mesh(geos[4], mat);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        this.chunks.push({ geos, mesh, x, z, lod: 4 });
      }
  }

  private buildRoad() {
    const p = this.data.main, { tex } = this;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    patch(mat, 'road', (s) => {
      Object.assign(s.uniforms, { tAsp: { value: tex.asphalt }, tDirt: { value: tex.dirt }, tNoise: { value: tex.noise }, uWet: shared.uWet, uTime: shared.uTime });
      s.vertexShader = rep(rep(s.vertexShader, '#include <common>', '#include <common>\nattribute vec3 aRoad; varying vec3 vR; varying vec3 vW;'), '#include <project_vertex>', '#include <project_vertex>\nvR=aRoad; vW=(modelMatrix*vec4(transformed,1.)).xyz;');
      let f = s.fragmentShader;
      f = rep(f, '#include <common>', `#include <common>\nvarying vec3 vR; varying vec3 vW; uniform sampler2D tAsp,tDirt,tNoise; uniform float uWet,uTime; float gR=1.; float gSpec=.6; vec3 gN;${BUMP}`);
      f = rep(f, '#include <map_fragment>', /* glsl */ `
        float lat=vR.x, along=vR.y, al=abs(lat); float dist=length(vW-cameraPosition);
        vec4 n1=texture2D(tNoise,vec2(lat/21.,along/63.)); vec4 n2=texture2D(tNoise,vec2(lat/5.,along/5.)); vec4 n3=texture2D(tNoise,vec2(lat/2.1,along/190.));
        vec3 asp=mix(texture2D(tAsp,vec2(lat,along)/1.35).rgb,texture2D(tAsp,vec2(along,lat)/7.7).rgb,.35+.25*smoothstep(8.,50.,dist));
        float h=dot(asp,vec3(.33));
        asp*=.74+.5*n1.r;
        float wheel=exp(-pow((abs(al-3.1)-.85)/.42,2.)); asp*=1.-.2*wheel; asp*=.9+.24*n3.g;
        float patchM=step(.66,n1.b)*step(al,6.); asp*=1.-.22*patchM;
        float aa=fwidth(lat)+.012;
        float wear=smoothstep(.24,.5,n2.r*.55+n2.b*.3+n1.g*.25);
        float edge=1.-smoothstep(.075,.075+aa,abs(al-5.75));
        float cen=(1.-smoothstep(.07,.07+aa,abs(al-.16)));
        float dash=(1.-smoothstep(.07,.07+aa,al))*smoothstep(0.,.1,mod(along,12.))*(1.-smoothstep(4.4,4.5,mod(along,12.)));
        vec3 paint=mix(vec3(.62,.61,.57)*(.75+.5*h*2.),vec3(.66,.42,.055),step(al,1.));
        float m=max(edge,mix(dash,cen,vR.z))*mix(.35,.94,wear);
        asp=mix(asp,paint,m);
        float shoulder=smoothstep(6.15,6.75,al+(n2.g-.5)*.7);
        vec3 dirtC=texture2D(tDirt,vW.xz/3.3).rgb*vec3(.5,.47,.43);
        asp=mix(asp,dirtC,shoulder*(1.-step(1.5,vR.z)));
        float pud=smoothstep(.5,.66,n1.a*.7+n2.a*.3)*uWet*(1.-shoulder);
        asp*=mix(1.,.5,uWet);
        gR=mix(.9-.12*wheel,mix(.36,.05,pud),uWet); gSpec=mix(.55,1.,uWet);
        vec3 bn=normalize(cross(dFdx(vW),dFdy(vW))); bn*=sign(bn.y);
        gN=bumpN(vW,vec3(0.,1.,0.),h*(1.-pud),.0055*(1.-smoothstep(5.,26.,dist)));
        gN=normalize(gN+vec3(bn.x,0.,bn.z));
        if(uWet>.5){ vec2 rp=vW.xz*2.2; vec2 id=floor(rp); float r=fract(sin(dot(id,vec2(12.98,78.23)))*43758.5); vec2 q=fract(rp)-.5; float t=fract(uTime*1.6+r); float rd=length(q); gN.xz+=q/(rd+.01)*sin((rd-t*.5)*42.)*smoothstep(.09,.0,abs(rd-t*.5))*(1.-t)*.22*(1.-smoothstep(8.,40.,dist)); gN=normalize(gN); }
        diffuseColor.rgb=asp;`);
      f = rep(f, '#include <roughnessmap_fragment>', 'float roughnessFactor=gR;');
      f = rep(f, '#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz); nonPerturbedNormal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);');
      f = rep(f, '#include <lights_physical_fragment>', DULL);
      s.fragmentShader = f;
    });
    const lat = [-10.4, -7.4, -6.5, 0, 6.5, 7.4, 10.4];
    const seg = 50;
    for (let a = 0; a < p.n; a += seg) {
      const cnt = Math.min(seg, p.n - a) + 1;
      const pos: number[] = [], road: number[] = [], nor: number[] = [], ix: number[] = [];
      for (let k = 0; k < cnt; k++) {
        const i = (a + k) % p.n;
        const br = p.bridge[i];
        const solid = Math.abs(p.k[i]) > 0.0035 || Math.abs(p.y[(i + 12) % p.n] - p.y[i]) > 2.6 ? 1 : 0;
        lat.forEach((l) => {
          const al = Math.abs(l);
          const drop = br ? (al > 8.9 ? 0 : 0) : al > 9 ? 1.25 : al > 7 ? 0.04 : 0;
          const ll = br ? Math.sign(l) * Math.min(al, 8.7) : l;
          pos.push(p.x[i] + p.tz[i] * ll, p.y[i] + 0.05 * (1 - Math.min(1, (al / 6.5) ** 2)) - drop, p.z[i] - p.tx[i] * ll);
          road.push(ll, (a + k) * p.ds, br ? 2 : solid);
          nor.push(0, 1, 0);
        });
      }
      const L = lat.length;
      for (let k = 0; k < cnt - 1; k++) for (let c = 0; c < L - 1; c++) {
        const o = k * L + c;
        ix.push(o, o + L, o + 1, o + 1, o + L, o + L + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 3));
      g.setIndex(ix);
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
  }

  private buildWater() {
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...atmosUniforms, tWave: { value: this.tex.waves }, tNorm: { value: this.normTex }, tNoise: { value: this.tex.noise }, uTime: shared.uTime, uNight: shared.uNight, uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
      fragmentShader: /* glsl */ `
        varying vec3 vW; uniform sampler2D tWave,tNorm,tNoise; uniform float uTime,uNight; uniform vec3 uHor,uZen,uSunC; ${FOG_PARS}
        void main(){
          vec3 V=vW-cameraPosition; float dist=length(V); V/=dist;
          vec2 p=vW.xz; float t=uTime;
          vec3 a=texture2D(tWave,p/23.+t*vec2(.021,.013)).xyz, b=texture2D(tWave,p.yx/61.-t*vec2(.009,.012)).xyz, c=texture2D(tWave,p/7.1+t*vec2(-.05,.043)).xyz, e=texture2D(tWave,p/310.+t*.002).xyz;
          float fl=smoothstep(60.,900.,dist);
          vec2 n2=(a.xy-.5)*.5*(1.-fl*.6)+(b.xy-.5)*.5+(c.xy-.5)*.42*(1.-fl)+(e.xy-.5)*.4;
          vec3 N=normalize(vec3(n2.x*.55,1.,n2.y*.55));
          vec2 muv=((p+${HALF.toFixed(1)})/${CELL.toFixed(1)}+.5)/${HN.toFixed(1)};
          float inside=step(abs(p.x),${(HALF - 6).toFixed(1)})*step(abs(p.y),${(HALF - 6).toFixed(1)});
          float bed=mix(-34.,texture2D(tNorm,clamp(muv,0.,1.)).a,inside); float dep=max(0.,-bed);
          float F=.02+.98*pow(1.-max(dot(-V,N),0.),5.);
          vec3 R=reflect(V,N); R.y=abs(R.y);
          float sd=max(dot(R,uSunDir),0.);
          vec3 sky=mix(uHor,uZen,pow(clamp(R.y,0.,1.),.52)); sky=mix(sky,uFogSun,pow(sd,uFogP.z)*.6*exp(-R.y*3.));
          vec3 shallow=vec3(.05,.2,.19), deep=vec3(.004,.032,.05);
          vec3 body=mix(shallow,deep,1.-exp(-dep*.16))*(uHor*.9+uSunC*.35*max(uSunDir.y,.15))*mix(1.,.5,uNight);
          vec3 col=mix(body,sky,F);
          col+=uSunC*(pow(sd,420.)*9.+pow(sd,60.)*.28)*(1.-uNight*.6);
          float sw=sin(dep*1.35-t*1.1+texture2D(tNoise,p/43.).r*7.)*.5+.5;
          float foam=smoothstep(3.1,.0,dep)*smoothstep(.42,.74,sw*.55+texture2D(tNoise,p/11.+t*.01).g*.55)+smoothstep(.7,.0,dep)*.55;
          foam+=smoothstep(.69,.8,e.z*.5+texture2D(tNoise,p/37.+t*.006).b*.52)*.22*(1.-fl);
          col=mix(col,(uHor*.75+uSunC*.42*max(uSunDir.y,.2)),clamp(foam,0.,.85));
          gl_FragColor=vec4(applyAir(col,vW-cameraPosition,uHor),1.);
        }`,
    });
    this.waterMat = mat;
    const g = new THREE.PlaneGeometry(30000, 30000, 1, 1).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = 2;
    this.group.add(m);
  }
  waterMat!: THREE.ShaderMaterial;

  syncSky(sky: THREE.ShaderMaterial, sunI: number, wet: number, night: number) {
    const w = this.waterMat.uniforms;
    w.uHor.value.copy(sky.uniforms.uHor.value);
    w.uZen.value.copy(sky.uniforms.uZen.value);
    w.uSunC.value.copy(sky.uniforms.uSunC.value).multiplyScalar(Math.min(1.6, sunI * 0.4));
    shared.uWet.value = wet;
    shared.uNight.value = night;
    this.lampMat.emissiveIntensity = night ? 9 : 0;
  }

  // ---------------------------------------------------------------- foliage
  private foliageMat(map: THREE.Texture, color: number, sway: number) {
    const m = new THREE.MeshStandardMaterial({ map, color, side: THREE.DoubleSide, alphaTest: 0.42, roughness: 0.85, alphaToCoverage: this.q.msaa > 0 });
    patch(m, 'foliage' + sway, (s) => {
      s.uniforms.uTime = shared.uTime;
      s.vertexShader = rep(rep(s.vertexShader, '#include <common>', '#include <common>\nuniform float uTime;'), '#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float ph=instanceMatrix[3].x*.13+instanceMatrix[3].z*.17; float bend=${sway.toFixed(3)}*position.y*.12;
        transformed.x+=sin(uTime*1.3+ph)*bend+sin(uTime*3.1+position.y*1.7+position.x*2.+ph)*bend*.35; transformed.z+=cos(uTime*1.1+ph*1.3)*bend*.7;
        #endif`);
      s.fragmentShader = this.leafLight(s.fragmentShader);
    });
    return m;
  }
  private leafLight(f: string) {
    f = rep(f, '#include <common>', '#include <common>\nfloat gSpec=.35; uniform vec3 uSunDirF;'.replace('uniform vec3 uSunDirF;', ''));
    f = rep(f, '#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
    f = rep(f, '#include <lights_physical_fragment>', DULL);
    // light bleeding through leaves when looking toward the sun
    return rep(f, '#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse+=diffuseColor.rgb*uFogSun*pow(max(dot(normalize(vFogW),uSunDir),0.),4.)*.38;`);
  }

  private pineGeo() {
    const r = makeRng(3);
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], ix: number[] = [];
    const card = (ox: number, oy: number, oz: number, yaw: number, pitch: number, len: number, w: number, shade: number) => {
      const o = pos.length / 3;
      const fx = Math.sin(yaw) * Math.cos(pitch), fy = Math.sin(pitch), fz = Math.cos(yaw) * Math.cos(pitch);
      const sx = Math.cos(yaw), sz = -Math.sin(yaw);
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const a = (u - 0.5) * w, b = v * len;
        const sag = -Math.abs(u - 0.5) * w * 0.32;
        pos.push(ox + fx * b + sx * a, oy + fy * b + sag, oz + fz * b + sz * a);
        const nl = Math.hypot(Math.sin(yaw), 0.75, Math.cos(yaw));
        nor.push(Math.sin(yaw) / nl, 0.75 / nl, Math.cos(yaw) / nl);
        uv.push(u, v);
        const c = shade * (0.5 + 0.5 * v);
        col.push(c, c, c);
      }
      ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    };
    const H = 13;
    const W = 25;
    for (let k = 0; k < W; k++) {
      const t = k / (W - 1);
      const y = 1.5 + t * (H - 2.1);
      const len = (3.25 * Math.pow(1 - t, 0.85) + 0.5) * (0.82 + r() * 0.3);
      const n = t > 0.85 ? 4 : 6;
      for (let i = 0; i < n; i++) card(0, y, 0, (i / n) * 6.283 + k * 1.13 + r() * 0.4, -0.36 + t * 0.72 + (r() - 0.5) * 0.5, len * (0.8 + r() * 0.35), len * 0.98, 0.72 + t * 0.42);
    }
    for (let i = 0; i < 3; i++) card(0, H - 1.5, 0, i * 2.09, 1.4, 1.9, 0.9, 1.1);
    return this.geo(pos, nor, uv, col, ix);
  }

  private oakGeo() {
    const r = makeRng(8);
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], ix: number[] = [];
    const c = new THREE.Vector3(0, 6.1, 0);
    const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3();
    for (let i = 0; i < 118; i++) {
      const a = r() * 6.283, u = r() * 1.75 - 0.75;
      const s = Math.sqrt(Math.max(0, 1 - u * u)) || 0.1, rad = 0.62 + r() * 0.4;
      const px = Math.cos(a) * s * 3.4 * rad, py = u * 2.7 * rad, pz = Math.sin(a) * s * 3.4 * rad;
      const sz = 1.7 + r() * 1.1;
      e.set((r() - 0.5) * 1.4, r() * 6.283, (r() - 0.5) * 1.4);
      q.setFromEuler(e);
      const o = pos.length / 3;
      const shade = 0.5 + 0.55 * rad * (0.62 + 0.38 * (u + 0.75) / 1.75);
      for (const [du, dv] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        v.set((du - 0.5) * sz, (dv - 0.5) * sz, 0).applyQuaternion(q);
        pos.push(c.x + px + v.x, c.y + py + v.y, c.z + pz + v.z);
        const n = Math.hypot(px, py + 1.2, pz) || 1;
        nor.push(px / n, (py + 1.2) / n, pz / n);
        uv.push(du, dv);
        col.push(shade, shade, shade);
      }
      ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    return this.geo(pos, nor, uv, col, ix);
  }

  private bushGeo() {
    const r = makeRng(18);
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], ix: number[] = [];
    for (let i = 0; i < 11; i++) {
      const a = r() * 6.283, d = r() * 0.6, w = 1 + r() * 0.5, h = 0.8 + r() * 0.5;
      const cx = Math.cos(a) * d, cz = Math.sin(a) * d, b = r() * 3.14, o = pos.length / 3, tilt = (r() - 0.5) * 0.5;
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        pos.push(cx + Math.cos(b) * (u - 0.5) * w + v * tilt * Math.sin(b), v * h - 0.08, cz + Math.sin(b) * (u - 0.5) * w - v * tilt * Math.cos(b));
        nor.push(cx * 0.6, 0.85, cz * 0.6);
        uv.push(u, v);
        const s = 0.5 + v * 0.55;
        col.push(s, s, s);
      }
      ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    return this.geo(pos, nor, uv, col, ix);
  }

  private geo(pos: number[], nor: number[], uv: number[], col: number[], ix: number[]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(ix);
    return g;
  }

  private buildTrees() {
    const { tex, data } = this;
    const bark = new THREE.MeshStandardMaterial({ map: tex.rock, color: 0xb39c84, roughness: 1 });
    const trunkP = new THREE.CylinderGeometry(0.05, 0.27, 12.5, 7, 1).translate(0, 6, 0);
    const branches: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.24, 0.42, 4.6, 8, 1).translate(0, 2.1, 0)];
    for (let i = 0; i < 6; i++) branches.push(new THREE.CylinderGeometry(0.05, 0.17, 3.4, 5, 1).translate(0, 1.7, 0).rotateZ(0.75).rotateY(i * 1.05).translate(0, 3.6 + (i % 3) * 0.35, 0));
    const trunkO = mergeGeometries(branches)!;
    const mk = (map: THREE.Texture, c: number, sway: number) => {
      const m = this.foliageMat(map, c, sway);
      m.vertexColors = true;
      return m;
    };
    const defs = [
      { leaf: this.pineGeo(), lm: mk(tex.pine, 0xe2ecc8, 0.045), trunk: trunkP },
      { leaf: this.oakGeo(), lm: mk(tex.leaf, 0xf2ecb8, 0.06), trunk: trunkO },
      { leaf: this.bushGeo(), lm: mk(tex.leaf, 0xd6d09c, 0.1), trunk: null },
    ];
    const cap = Math.round(1500 * this.q.trees);
    this.near = defs.map((d) => {
      const a = new THREE.InstancedMesh(d.leaf, d.lm, cap);
      const list = [a];
      if (d.trunk) list.push(new THREE.InstancedMesh(d.trunk, bark, cap));
      for (const m of list) {
        m.count = 0;
        m.castShadow = m.receiveShadow = true;
        m.frustumCulled = false;
        this.group.add(m);
      }
      return list;
    });

    // Impostor atlas: photograph each tree model once, then use it for everything distant.
    const rt = new THREE.WebGLRenderTarget(1536, 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });
    const boxes = [[8, 14.2], [8.6, 10], [2.2, 1.7]];
    const old = this.renderer.getClearColor(new THREE.Color()), oa = this.renderer.getClearAlpha();
    this.renderer.setRenderTarget(rt);
    this.renderer.setClearColor(0x1a2410, 0);
    this.renderer.clear();
    defs.forEach((d, i) => {
      const sc = new THREE.Scene();
      const lm = new THREE.MeshBasicMaterial({ map: d.lm.map, color: d.lm.color, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide });
      sc.add(new THREE.Mesh(d.leaf, lm));
      if (d.trunk) sc.add(new THREE.Mesh(d.trunk, new THREE.MeshBasicMaterial({ map: tex.rock, color: 0x8c7763 })));
      const [w, h] = boxes[i];
      const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h, 0, 0.1, 50);
      cam.position.set(0, 0, 25);
      rt.viewport.set(i * 512, 0, 512, 512);
      rt.scissor.set(i * 512, 0, 512, 512);
      rt.scissorTest = true;
      this.renderer.autoClear = false;
      this.renderer.setRenderTarget(rt);
      this.renderer.render(sc, cam);
    });
    this.renderer.autoClear = true;
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(old, oa);

    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    const n = data.treeCount, T = data.trees;
    const A = new Float32Array(n * 4), B = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const o = i * 7;
      A.set([T[o], T[o + 1], T[o + 2], T[o + 3]], i * 4);
      B.set([T[o + 5], T[o + 6]], i * 2);
    }
    g.setAttribute('aP', new THREE.InstancedBufferAttribute(A, 4));
    g.setAttribute('aT', new THREE.InstancedBufferAttribute(B, 2));
    g.instanceCount = n;
    const bm = new THREE.MeshStandardMaterial({ map: rt.texture, alphaTest: 0.3, roughness: 0.9, side: THREE.DoubleSide, alphaToCoverage: this.q.msaa > 0 });
    patch(bm, 'impostor', (s) => {
      Object.assign(s.uniforms, { uCenter: shared.uCenter, uCam: shared.uCam });
      s.vertexShader = rep(s.vertexShader, '#include <common>', '#include <common>\nattribute vec4 aP; attribute vec2 aT; uniform vec3 uCenter,uCam; varying float vTint;');
      s.vertexShader = rep(s.vertexShader, '#include <uv_vertex>', '#include <uv_vertex>\nvMapUv=vec2((uv.x+aT.x)/3.,uv.y); vTint=aT.y;');
      s.vertexShader = rep(s.vertexShader, '#include <beginnormal_vertex>', 'vec2 td=normalize(uCam.xz-aP.xz+.001); vec3 rt=vec3(td.y,0.,-td.x); vec3 objectNormal=normalize(vec3(td.x,.95,td.y)+rt*position.x*1.5);');
      s.vertexShader = rep(s.vertexShader, '#include <begin_vertex>', `
        vec2 bs=aT.x<.5?vec2(8.,14.2):aT.x<1.5?vec2(8.6,10.):vec2(2.2,1.7);
        float dc=distance(aP.xz,uCenter.xz); float dv=distance(aP.xz,uCam.xz);
        float keep=step(aT.x<1.5?uCenter.y:uCenter.y*.45,dc)*(aT.x>1.5?step(dv,480.):1.);
        vec3 transformed=aP.xyz+(rt*position.x*bs.x+vec3(0.,position.y*bs.y,0.))*aP.w*keep;`);
      let f = this.leafLight(s.fragmentShader);
      f = rep(f, '#include <common>', '#include <common>\nvarying float vTint;');
      f = rep(f, '#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb*=.92+.42*vTint; diffuseColor.a*=1.25;');
      s.fragmentShader = f;
    });
    const far = new THREE.Mesh(g, bm);
    far.frustumCulled = false;
    this.group.add(far);
  }

  private grassMesh: THREE.Mesh | null = null;
  private buildGrass() {
    if (this.q.grass <= 0) return;
    const r = makeRng(6);
    const n = Math.round(24000 * this.q.grass);
    const g = new THREE.InstancedBufferGeometry();
    const pos: number[] = [], uv: number[] = [], ix: number[] = [];
    for (let k = 0; k < 2; k++) {
      const a = k * 1.57;
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        pos.push(Math.cos(a) * (u - 0.5), v, Math.sin(a) * (u - 0.5));
        uv.push(u, v);
      }
      ix.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    const A = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) A[i] = r();
    g.setAttribute('aO', new THREE.InstancedBufferAttribute(A, 4));
    g.instanceCount = n;
    const m = new THREE.MeshStandardMaterial({ map: this.tex.tuft, alphaTest: 0.34, side: THREE.DoubleSide, roughness: 1, alphaToCoverage: this.q.msaa > 0 });
    patch(m, 'grass', (s) => {
      Object.assign(s.uniforms, { uCam: shared.uCam, uTime: shared.uTime, tNorm: { value: this.normTex }, tSplat: { value: this.splatTex }, tNoise: { value: this.tex.noise } });
      s.vertexShader = rep(s.vertexShader, '#include <common>', '#include <common>\nattribute vec4 aO; uniform vec3 uCam; uniform float uTime; uniform sampler2D tNorm,tSplat,tNoise; varying vec3 vCol;');
      s.vertexShader = rep(s.vertexShader, '#include <beginnormal_vertex>', /* glsl */ `
        const float S=104.; vec2 gp=aO.xy*S; gp+=floor((uCam.xz-gp)/S+.5)*S;
        vec2 muv=((gp+${HALF.toFixed(1)})/${CELL.toFixed(1)}+.5)/${HN.toFixed(1)};
        vec4 nt=texture2D(tNorm,muv), sp=texture2D(tSplat,muv); vec4 nz=texture2D(tNoise,gp/640.), nz2=texture2D(tNoise,gp/71.), nz3=texture2D(tNoise,gp/23.);
        float d=distance(gp,uCam.xz);
        float ok=step(sp.r,.2)*step(sp.b,.45)*(1.-smoothstep(.12,.4,sp.a+aO.z*.2))*step(dot(nt.xy,nt.xy),.32)*step(5.5,nt.a)*step(nt.a,250.)*smoothstep(.3,.5,nz3.r+aO.z*.25)*(1.-smoothstep(34.,51.,d));
        float dry=smoothstep(.36,.68,nz.r*.62+nz2.g*.38); vCol=mix(vec3(.62,.8,.42),vec3(1.2,1.02,.6),dry)*(.75+aO.w*.45)*(1.-sp.g*.4)*(.42+.72*uv.y);
        vec3 objectNormal=normalize(vec3(nt.x,sqrt(max(.05,1.-dot(nt.xy,nt.xy))),nt.y));`);
      s.vertexShader = rep(s.vertexShader, '#include <begin_vertex>', /* glsl */ `
        float ca=cos(aO.z*6.28), sa=sin(aO.z*6.28); float sc=(.34+.5*aO.w*aO.w)*ok; vec3 q=position*vec3(1.35,.95,1.35)*sc;
        vec3 transformed=vec3(gp.x+q.x*ca-q.z*sa, nt.a+q.y-.06, gp.y+q.x*sa+q.z*ca);
        float wv=sin(uTime*1.7+gp.x*.21+gp.y*.13)+.5*sin(uTime*4.1+gp.x*.9); transformed.x+=wv*.09*uv.y*uv.y*sc; transformed.z+=wv*.05*uv.y*uv.y*sc;
        vec2 aw=gp-uCam.xz;`);
      let f = this.leafLight(s.fragmentShader);
      f = rep(f, '#include <common>', '#include <common>\nvarying vec3 vCol;');
      f = rep(f, '#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb*=vCol;');
      s.fragmentShader = f;
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.grassMesh = mesh;
    this.group.add(mesh);
  }

  /** World-space triplanar rock, shared by boulders and landmarks. */
  private rockMat() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    patch(m, 'boulder', (s) => {
      Object.assign(s.uniforms, { tRock: { value: this.tex.rock }, uWet: shared.uWet });
      s.vertexShader = rep(rep(s.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;'), '#include <project_vertex>', `#include <project_vertex>
        vec4 wq=vec4(transformed,1.); vec3 wnn=normal;
        #ifdef USE_INSTANCING
        wq=instanceMatrix*wq; wnn=mat3(instanceMatrix)*wnn;
        #endif
        vW=(modelMatrix*wq).xyz; vWN=normalize(mat3(modelMatrix)*wnn);`);
      let f = rep(s.fragmentShader, '#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vWN; uniform sampler2D tRock; uniform float uWet; vec3 gN; float gSpec=.4;${BUMP}`);
      f = rep(f, '#include <map_fragment>', `vec3 bw=pow(abs(normalize(vWN)),vec3(4.)); bw/=bw.x+bw.y+bw.z;
        vec3 rk=texture2D(tRock,vW.zy/3.6).rgb*bw.x+texture2D(tRock,vW.xz/3.6).rgb*bw.y+texture2D(tRock,vW.xy/3.6).rgb*bw.z;
        gN=bumpN(vW,normalize(vWN),dot(rk,vec3(.4)),.3); diffuseColor.rgb*=rk*mix(1.,.6,uWet);`);
      f = rep(f, '#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);');
      f = rep(f, '#include <lights_physical_fragment>', DULL);
      s.fragmentShader = f;
    });
    return m;
  }

  private rockGeo(detail: number) {
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
    const p = g.getAttribute('position');
    const r = makeRng(44);
    const planes = Array.from({ length: 11 }, () => new THREE.Vector4(r() * 2 - 1, r() * 1.6 - 0.6, r() * 2 - 1, 0.62 + r() * 0.3));
    planes.forEach((q) => {
      const l = Math.hypot(q.x, q.y, q.z);
      q.x /= l;
      q.y /= l;
      q.z /= l;
    });
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      for (const q of planes) {
        const d = x * q.x + y * q.y + z * q.z - q.w;
        if (d > 0) {
          x -= q.x * d * 0.9;
          y -= q.y * d * 0.9;
          z -= q.z * d * 0.9;
        }
      }
      p.setXYZ(i, x * 1.15, y * 0.82, z);
    }
    if (g.index) g = g.toNonIndexed();
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    // average normals of coincident corners a little so facets stay but shading softens
    const nn = g.getAttribute('normal'), pp = g.getAttribute('position');
    const acc = new Map<string, THREE.Vector3>();
    const key = (i: number) => `${pp.getX(i).toFixed(3)},${pp.getY(i).toFixed(3)},${pp.getZ(i).toFixed(3)}`;
    for (let i = 0; i < pp.count; i++) {
      const k = key(i);
      if (!acc.has(k)) acc.set(k, new THREE.Vector3());
      acc.get(k)!.add(new THREE.Vector3(nn.getX(i), nn.getY(i), nn.getZ(i)));
    }
    for (let i = 0; i < pp.count; i++) {
      const v = acc.get(key(i))!.clone().normalize().lerp(new THREE.Vector3(nn.getX(i), nn.getY(i), nn.getZ(i)), 0.35).normalize();
      nn.setXYZ(i, v.x, v.y, v.z);
    }
    return g;
  }

  private buildRocks() {
    const m = this.rockMat();
    this.rockNear = new THREE.InstancedMesh(this.rockGeo(3), m, 420);
    this.rockFar = new THREE.InstancedMesh(this.rockGeo(1), m, 1400);
    for (const r of [this.rockNear, this.rockFar]) {
      r.setColorAt(0, new THREE.Color(1, 1, 1));
      r.count = 0;
      r.frustumCulled = false;
      r.receiveShadow = true;
      this.group.add(r);
    }
    this.rockNear.castShadow = true;
  }

  private refillInstances(c: THREE.Vector3) {
    this.refill.copy(c);
    const R = 135 * Math.sqrt(this.q.trees);
    shared.uCenter.value.set(c.x, R, c.z);
    const T = this.data.trees;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
    const cnt = [0, 0, 0];
    for (let i = 0; i < this.data.treeCount; i++) {
      const o = i * 7;
      const dx = T[o] - c.x, dz = T[o + 2] - c.z, ty = T[o + 5];
      const lim = ty === 2 ? R * 0.45 : R;
      if (dx * dx + dz * dz >= lim * lim) continue;
      const list = this.near[ty];
      if (cnt[ty] >= list[0].instanceMatrix.count) continue;
      P.set(T[o], T[o + 1], T[o + 2]);
      S.setScalar(T[o + 3]);
      Q.setFromAxisAngle(Y, T[o + 4]);
      M.compose(P, Q, S);
      const v = 0.92 + 0.42 * T[o + 6];
      C.setRGB(v, v, v);
      for (const m of list) m.setMatrixAt(cnt[ty], M);
      list[0].setColorAt(cnt[ty], C);
      cnt[ty]++;
    }
    this.near.forEach((l, i) => l.forEach((m) => {
      m.count = cnt[i];
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }));
    const K = this.data.rocks;
    let a = 0, b = 0;
    for (let i = 0; i < this.data.rockCount; i++) {
      const o = i * 6;
      const d = Math.hypot(K[o] - c.x, K[o + 2] - c.z), s = K[o + 3];
      const near = d < 60 + s * 22;
      if (!near && (d > 260 + s * 260 || s < 0.6)) continue;
      const m = near ? this.rockNear : this.rockFar;
      const k = near ? a : b;
      if (k >= m.instanceMatrix.count) continue;
      P.set(K[o], K[o + 1], K[o + 2]);
      S.set(s, s * (0.75 + ((i * 0.37) % 0.6)), s * (0.8 + ((i * 0.23) % 0.5)));
      Q.setFromAxisAngle(Y, K[o + 4]);
      M.compose(P, Q, S);
      m.setMatrixAt(k, M);
      const w = K[o + 5];
      C.setRGB(0.92 + w * 0.35, 0.9 - w * 0.12, 0.86 - w * 0.33);
      m.setColorAt(k, C);
      if (near) a++;
      else b++;
    }
    this.rockNear.count = a;
    this.rockFar.count = b;
    for (const m of [this.rockNear, this.rockFar]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- props
  private inst(g: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[], cast = true) {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(g, m, list.length);
    list.forEach((x, i) => im.setMatrixAt(i, x));
    im.castShadow = cast;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    this.group.add(im);
    return im;
  }

  private buildProps() {
    const d = this.data, p = d.main;
    const galv = new THREE.MeshStandardMaterial({ color: 0x9aa0a3, metalness: 0.85, roughness: 0.46, roughnessMap: this.tex.metal });
    const sh = new THREE.Shape();
    const prof = [[0, 0.42], [0.07, 0.47], [0.07, 0.54], [0, 0.59], [0, 0.63], [0.07, 0.68], [0.07, 0.75], [0, 0.8]];
    prof.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
    for (let i = prof.length - 1; i >= 0; i--) sh.lineTo(prof[i][0] - 0.02, prof[i][1]);
    const rail = new THREE.ExtrudeGeometry(sh, { depth: p.ds * 1.03, bevelEnabled: false }).translate(0, 0, -p.ds / 2);
    const post = new THREE.BoxGeometry(0.1, 0.95, 0.14).translate(-0.09, 0.32, 0);
    const railGeo = mergeGeometries([rail, post.toNonIndexed()])!;
    // group rails by stretch so frustum culling can drop them
    const M = new THREE.Matrix4();
    const buckets: THREE.Matrix4[][] = [];
    for (let i = 0; i < p.n; i++) {
      const b = Math.floor(i / 90);
      const j = (i + 1) % p.n;
      for (const side of [1, -1]) {
        if (!(side > 0 ? p.railL : p.railR)[i]) continue;
        const mx = (p.x[i] + p.x[j]) / 2, mz = (p.z[i] + p.z[j]) / 2;
        const tx = p.x[j] - p.x[i], tz = p.z[j] - p.z[i], ty = p.y[j] - p.y[i];
        const l = Math.hypot(tx, tz);
        const lx = (tz / l) * side, lz = (-tx / l) * side;
        const obj = new THREE.Object3D();
        obj.position.set(mx + lx * RAIL_AT, (p.y[i] + p.y[j]) / 2 - 0.02, mz + lz * RAIL_AT);
        obj.lookAt(obj.position.x + tx * side * -1, obj.position.y + ty * side * -1, obj.position.z + tz * side * -1);
        obj.updateMatrix();
        (buckets[b] ??= []).push(obj.matrix.clone());
      }
    }
    buckets.forEach((b) => b && this.inst(railGeo, galv, b));

    // reflector posts
    const pg = new THREE.BoxGeometry(0.1, 1.0, 0.06).translate(0, 0.4, 0);
    const white = new THREE.MeshStandardMaterial({ color: 0xd8d6cc, roughness: 0.6 });
    const posts: THREE.Matrix4[] = [], refl: THREE.Matrix4[] = [];
    for (let i = 0; i < p.n; i += 11) for (const side of [1, -1]) {
      if ((side > 0 ? p.railL : p.railR)[i]) continue;
      const x = p.x[i] + p.tz[i] * side * 8, z = p.z[i] - p.tx[i] * side * 8;
      M.makeRotationY(Math.atan2(p.tx[i], p.tz[i])).setPosition(x, p.y[i] - 0.15, z);
      posts.push(M.clone());
      M.setPosition(x, p.y[i] + 0.62, z);
      refl.push(M.clone());
    }
    this.inst(pg, white, posts, false);
    this.inst(new THREE.BoxGeometry(0.075, 0.14, 0.075), new THREE.MeshStandardMaterial({ color: 0xff6a1a, emissive: 0xff4a08, emissiveIntensity: 0.5, roughness: 0.3 }), refl, false);

    // chevrons on hard bends
    const chev = canvasTex(128, 160, (g) => {
      g.fillStyle = '#e8a90c';
      g.fillRect(0, 0, 128, 160);
      g.strokeStyle = '#111';
      g.lineWidth = 6;
      g.strokeRect(5, 5, 118, 150);
      g.lineWidth = 27;
      g.beginPath();
      g.moveTo(42, 22);
      g.lineTo(88, 80);
      g.lineTo(42, 138);
      g.stroke();
    }, true, false);
    const chevL: THREE.Matrix4[] = [], chevR: THREE.Matrix4[] = [];
    for (let i = 0; i < p.n; i += 7) {
      if (Math.abs(p.k[i]) < 0.0072) continue;
      const side = p.k[i] > 0 ? -1 : 1;
      const x = p.x[i] + p.tz[i] * side * 9.6, z = p.z[i] - p.tx[i] * side * 9.6;
      M.makeRotationY(Math.atan2(p.tx[i], p.tz[i]) + Math.PI + side * 0.35).setPosition(x, Math.max(p.y[i], d.heightAt(x, z)) + 1.55, z);
      (side > 0 ? chevR : chevL).push(M.clone());
      d.addCircle(x, z, 0.12, p.y[i] + 2, 4);
    }
    const cm = new THREE.MeshStandardMaterial({ map: chev, roughness: 0.4, side: THREE.DoubleSide });
    const cg = new THREE.PlaneGeometry(0.85, 1.05);
    const cgFlip = cg.clone();
    const fu = cgFlip.getAttribute('uv');
    for (let i = 0; i < fu.count; i++) fu.setX(i, 1 - fu.getX(i));
    this.inst(cg, cm, chevR);
    this.inst(cgFlip, cm, chevL);
    const stick = new THREE.CylinderGeometry(0.035, 0.035, 2.6, 6).translate(0, -0.9, -0.05);
    this.inst(stick, galv, [...chevL, ...chevR]);

    // power line follows one side of the road
    const wood = new THREE.MeshStandardMaterial({ map: this.tex.rock, color: 0xa08a72, roughness: 1 });
    const pole = mergeGeometries([new THREE.CylinderGeometry(0.11, 0.17, 9.4, 7).translate(0, 4.2, 0).toNonIndexed(), new THREE.BoxGeometry(2.3, 0.13, 0.13).translate(0, 8.2, 0).toNonIndexed(), new THREE.BoxGeometry(1.7, 0.11, 0.11).translate(0, 7.4, 0).toNonIndexed()])!;
    const poles: THREE.Matrix4[] = [];
    const wire: number[] = [];
    let prev: THREE.Vector3[] | null = null;
    for (let i = 0; i < p.n; i += 13) {
      const x = p.x[i] - p.tz[i] * 13, z = p.z[i] + p.tx[i] * 13, y = d.heightAt(x, z);
      const bad = p.bridge[i] || Math.abs(y - p.y[i]) > 11 || y < 2 || d.buildings.some((b) => Math.hypot(b.x - x, b.z - z) < 11);
      if (bad) {
        prev = null;
        continue;
      }
      const yaw = Math.atan2(p.tx[i], p.tz[i]);
      M.makeRotationY(yaw).setPosition(x, y, z);
      poles.push(M.clone());
      d.addCircle(x, z, 0.2, y + 9, 2);
      const tips = [-1.05, 0, 1.05].map((a) => new THREE.Vector3(a, 8.3, 0).applyMatrix4(M));
      if (prev) for (let w = 0; w < 3; w++) for (let k = 0; k < 7; k++) {
        const f = (t: number) => {
          const v = prev![w].clone().lerp(tips[w], t);
          v.y -= Math.sin(t * Math.PI) * 1.1;
          return v;
        };
        const a = f(k / 7), b = f((k + 1) / 7);
        wire.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
      prev = tips;
    }
    this.inst(pole, wood, poles);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
    this.group.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x14161a, transparent: true, opacity: 0.7 })));

    // ramps
    const rampMat = new THREE.MeshStandardMaterial({ map: this.tex.corrugated, color: 0xc9b07a, metalness: 0.35, roughness: 0.62, side: THREE.DoubleSide });
    for (const r of d.ramps) {
      const pos: number[] = [], uv: number[] = [], ix: number[] = [];
      const S = 9;
      for (let k = 0; k <= S; k++) {
        const t = k / S, y = r.h * t * t * (0.6 + 0.4 * t) + 0.03;
        for (const [sx, yy] of [[-0.5, -0.6], [-0.5, y], [0.5, y], [0.5, -0.6]]) {
          pos.push(sx * r.w, yy, (t - 0.5) * r.len);
          uv.push(t * 2, sx + 0.5 + (yy < 0 ? 0.3 : 0));
        }
      }
      for (let k = 0; k < S; k++) for (let c = 0; c < 3; c++) {
        const o = k * 4 + c;
        ix.push(o, o + 4, o + 1, o + 1, o + 4, o + 5);
      }
      const e = S * 4;
      ix.push(e, e + 3, e + 1, e + 1, e + 3, e + 2);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(ix);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, rampMat);
      m.position.set(r.x, r.y, r.z);
      m.rotation.y = r.yaw;
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
  }

  private box(w: number, h: number, d: number, x: number, y: number, z: number) {
    return new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
  }

  private buildBridge() {
    const p = this.data.main;
    const conc = new THREE.MeshStandardMaterial({ map: this.tex.asphalt, color: 0xc9c5bb, roughness: 0.9 });
    const runs: [number, number][] = [];
    for (let i = 0; i < p.n; i++) if (p.bridge[i] && !p.bridge[(i - 1 + p.n) % p.n]) {
      let e = i;
      while (p.bridge[(e + 1) % p.n]) e++;
      runs.push([i, e]);
    }
    for (const [a, b] of runs) {
      const L = b - a;
      const parts: THREE.BufferGeometry[] = [];
      const deckPos: number[] = [], deckIx: number[] = [], deckUv: number[] = [];
      const prof = [[-8.7, 0.02], [-9.1, 0.02], [-9.1, -0.9], [-5, -2.3], [5, -2.3], [9.1, -0.9], [9.1, 0.02], [8.7, 0.02]];
      for (let k = 0; k <= L; k++) {
        const i = (a + k) % p.n;
        prof.forEach(([l, y], c) => {
          deckPos.push(p.x[i] + p.tz[i] * l, p.y[i] + y, p.z[i] - p.tx[i] * l);
          deckUv.push(k * 0.8, c * 0.6);
          if (k && c) {
            const o = k * 8 + c;
            deckIx.push(o - 9, o - 8, o - 1, o - 8, o, o - 1);
          }
        });
      }
      const dg = new THREE.BufferGeometry();
      dg.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
      dg.setAttribute('uv', new THREE.Float32BufferAttribute(deckUv, 2));
      dg.setIndex(deckIx);
      dg.computeVertexNormals();
      const dm = new THREE.Mesh(dg, conc.clone());
      (dm.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      dm.castShadow = dm.receiveShadow = true;
      this.group.add(dm);
      for (let k = 7; k < L; k += 14) {
        const i = (a + k) % p.n;
        const bed = Math.max(-34, this.data.heightAt(p.x[i], p.z[i])) - 2;
        const hh = p.y[i] - 2.2 - bed;
        const yaw = Math.atan2(p.tx[i], p.tz[i]);
        for (const s of [-1, 1]) parts.push(new THREE.CylinderGeometry(0.95, 1.1, hh, 12).translate(s * 4, bed + hh / 2, 0).rotateY(yaw).translate(p.x[i], 0, p.z[i]).toNonIndexed());
      }
      if (L > 50) {
        const cab: number[] = [];
        for (const f of [0.3, 0.7]) {
          const k = Math.round(L * f), i = (a + k) % p.n;
          const yaw = Math.atan2(p.tx[i], p.tz[i]);
          const H = 46;
          for (const s of [-1, 1]) {
            parts.push(this.box(1.5, H + 30, 2.2, 0, H / 2 - 15, 0).rotateZ(s * 0.06).translate(s * 10.9, 0, 0).rotateY(yaw).translate(p.x[i], p.y[i], p.z[i]));
            for (let c = 1; c <= 8; c++) for (const dir of [-1, 1]) {
              const j = (a + Math.max(0, Math.min(L, k + dir * c * 3.4 | 0)) + p.n) % p.n;
              cab.push(p.x[i] + p.tz[i] * s * 9.4, p.y[i] + H - 3 - (8 - c) * 1.9, p.z[i] - p.tx[i] * s * 9.4, p.x[j] + p.tz[j] * s * 8.9, p.y[j], p.z[j] - p.tx[j] * s * 8.9);
            }
          }
          for (const y of [H * 0.52, H - 2]) parts.push(this.box(19 - y * 0.03, 1.7, 1.6, 0, y, 0).rotateY(yaw).translate(p.x[i], p.y[i], p.z[i]));
        }
        const cg: THREE.BufferGeometry[] = [];
        for (let c = 0; c < cab.length; c += 6) {
          const A = new THREE.Vector3(cab[c], cab[c + 1], cab[c + 2]), B = new THREE.Vector3(cab[c + 3], cab[c + 4], cab[c + 5]);
          const len = A.distanceTo(B);
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
          cg.push(new THREE.CylinderGeometry(0.07, 0.07, len, 5, 1, true).applyQuaternion(q).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2));
        }
        const cm = new THREE.Mesh(mergeGeometries(cg)!, new THREE.MeshStandardMaterial({ color: 0xb9bcbc, metalness: 0.4, roughness: 0.5 }));
        this.group.add(cm);
      }
      const m = new THREE.Mesh(mergeGeometries(parts.map((g) => g))!, conc);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
  }

  private buildTowns() {
    const walls: THREE.BufferGeometry[] = [], roofs: THREE.BufferGeometry[] = [], trim: THREE.BufferGeometry[] = [], doors: THREE.BufferGeometry[] = [];
    const tints = [0xf2ece0, 0xd9c3a0, 0xc7b8ac, 0xb9c2c0, 0xd8b39a, 0xe6dfcf].map((h) => new THREE.Color(h));
    const paint = (g: THREE.BufferGeometry, c: THREE.Color) => {
      const n = g.getAttribute('position').count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return g;
    };
    const r = makeRng(91);
    for (const b of this.data.buildings) {
      const place = (g: THREE.BufferGeometry) => g.rotateY(b.yaw).translate(b.x, b.y, b.z);
      const H = b.h + 0.8;
      const quad = (w: number, yaw: number, ox: number, oz: number) => {
        const g = new THREE.PlaneGeometry(w, H).toNonIndexed();
        const uv = g.getAttribute('uv');
        const cw = w / 3 / 4, ch = b.h / 3.3 / 4;
        const off = Math.floor(r() * 4) / 4;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * cw + off, uv.getY(i) * ch * (H / b.h) - 0.01);
        walls.push(paint(place(g.rotateY(yaw).translate(ox, H / 2, oz)), tints[b.tint]));
      };
      quad(b.w, 0, 0, b.d / 2);
      quad(b.w, Math.PI, 0, -b.d / 2);
      quad(b.d, Math.PI / 2, b.w / 2, 0);
      quad(b.d, -Math.PI / 2, -b.w / 2, 0);
      const rc = new THREE.Color([0x7a4433, 0x5b5350, 0x6e3f35, 0x4b5257][Math.floor(r() * 4)]);
      if (b.roof) {
        const rise = b.d * 0.34, ow = b.w / 2 + 0.6, od = b.d / 2 + 0.6;
        const g = new THREE.BufferGeometry();
        const P = [[-ow, 0, od], [ow, 0, od], [ow, rise, 0], [-ow, rise, 0], [ow, 0, -od], [-ow, 0, -od]];
        const tri = [0, 1, 2, 0, 2, 3, 4, 5, 3, 4, 3, 2];
        const uvm = (v: number[]) => [v[0] / 4, Math.abs(v[2]) / 3.2];
        g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flatMap((i) => P[i]), 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(tri.flatMap((i) => uvm(P[i])), 2));
        g.computeVertexNormals();
        roofs.push(paint(place(g.translate(0, H - 0.15, 0)), rc));
        for (const s of [-1, 1]) {
          const e = new THREE.BufferGeometry();
          const v = s > 0 ? [[b.w / 2, 0, b.d / 2], [b.w / 2, 0, -b.d / 2], [b.w / 2, rise * 0.93, 0]] : [[-b.w / 2, 0, -b.d / 2], [-b.w / 2, 0, b.d / 2], [-b.w / 2, rise * 0.93, 0]];
          e.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
          e.setAttribute('uv', new THREE.Float32BufferAttribute([0.02, 0.96, 0.05, 0.96, 0.03, 0.99], 2));
          e.computeVertexNormals();
          walls.push(paint(place(e.translate(0, H, 0)), tints[b.tint]));
        }
        trim.push(place(this.box(0.8, 1.9, 0.8, b.w * 0.25, H + rise * 0.8, b.d * 0.12)));
      } else {
        roofs.push(paint(place(this.box(b.w, 0.1, b.d, 0, H - 0.25, 0)), new THREE.Color(0x4a4a48)));
        for (const [w, d, x, z] of [[b.w + 0.3, 0.3, 0, b.d / 2], [b.w + 0.3, 0.3, 0, -b.d / 2], [0.3, b.d, b.w / 2, 0], [0.3, b.d, -b.w / 2, 0]]) trim.push(place(this.box(w, 0.5, d, x, H, z)));
        trim.push(place(this.box(1.7, 1.1, 1.3, b.w * 0.2, H + 0.4, -b.d * 0.15)));
        if (r() < 0.5) trim.push(place(new THREE.CylinderGeometry(1, 1, 2.1, 12).translate(-b.w * 0.25, H + 1.3, b.d * 0.1).toNonIndexed()));
      }
      // street door, awning and step
      const n = b.w > 13 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 5;
        doors.push(paint(place(this.box(2.3, 2.6, 0.22, x, 1.8, b.d / 2)), new THREE.Color([0x2b3a34, 0x3a2a20, 0x23303d, 0x5a1f1a][Math.floor(r() * 4)])));
        doors.push(paint(place(this.box(3.1, 0.1, 1.3, 0, 0, 0).rotateX(0.22).translate(x, 3.35, b.d / 2 + 0.6)), new THREE.Color([0x7c2d24, 0x2f5247, 0xb08c3c, 0x44546a][Math.floor(r() * 4)])));
      }
      trim.push(place(this.box(b.w + 0.5, 0.75, b.d + 0.5, 0, 0.35, 0)));
    }
    const add = (g: THREE.BufferGeometry[], m: THREE.Material) => {
      const mesh = new THREE.Mesh(mergeGeometries(g)!, m);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    add(walls, new THREE.MeshStandardMaterial({ map: this.tex.facade, vertexColors: true, roughness: 0.85 }));
    add(roofs, new THREE.MeshStandardMaterial({ map: this.tex.roof, vertexColors: true, roughness: 0.9 }));
    add(trim, new THREE.MeshStandardMaterial({ color: 0x9d978b, roughness: 0.9 }));
    add(doors, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));

    // street lamps
    const p = this.data.main;
    const poles: THREE.Matrix4[] = [], heads: THREE.Matrix4[] = [];
    const M = new THREE.Matrix4();
    for (const t of this.data.towns) {
      const c = this.data.nearestOn(p, t.x, t.z);
      for (let k = -9; k <= 9; k++) {
        const side = k % 2 ? 1 : -1, i = (c + k * 8 + p.n) % p.n;
        if (p.bridge[i]) continue;
        const x = p.x[i] + p.tz[i] * side * 9.6, z = p.z[i] - p.tx[i] * side * 9.6;
        M.makeRotationY(Math.atan2(p.tx[i], p.tz[i]) + (side > 0 ? Math.PI : 0)).setPosition(x, p.y[i] - 0.3, z);
        poles.push(M.clone());
        heads.push(M.clone());
        this.data.addCircle(x, z, 0.16, p.y[i] + 7, 2);
      }
    }
    const lamp = mergeGeometries([new THREE.CylinderGeometry(0.07, 0.12, 7.4, 8).translate(0, 3.7, 0).toNonIndexed(), this.box(2.2, 0.09, 0.09, 1, 7.4, 0), this.box(0.9, 0.14, 0.3, 2, 7.38, 0)])!;
    this.inst(lamp, new THREE.MeshStandardMaterial({ color: 0x3c4244, metalness: 0.7, roughness: 0.5 }), poles);
    this.inst(new THREE.BoxGeometry(0.75, 0.05, 0.24).translate(2, 7.29, 0), this.lampMat, heads, false);
  }

  container(color: number) {
    return new THREE.MeshStandardMaterial({ map: this.tex.corrugated, color, metalness: 0.4, roughness: 0.6 });
  }

  private buildCamps() {
    const cols = [0x8a4a2c, 0x46606e, 0x6d6a3c, 0x7d2f25].map((c) => this.container(c));
    const cg = new THREE.BoxGeometry(2.6, 2.7, 6.4);
    const lists: THREE.Matrix4[][] = cols.map(() => []);
    const sand: THREE.Matrix4[] = [];
    const M = new THREE.Matrix4();
    const r = makeRng(55);
    const put = (x: number, z: number, yaw: number, lift: number) => {
      const y = this.data.heightAt(x, z);
      M.makeRotationY(yaw).setPosition(x, y + 1.3 + lift, z);
      lists[Math.floor(r() * 4)].push(M.clone());
      if (!lift) this.data.addBox(x, z, 1.35, 3.25, yaw, y + 2.7, 1);
    };
    for (const c of this.data.camps) {
      for (const [a, d, yw] of [[2.2, 21, 0.4], [3.0, 23, 1.2], [3.9, 20, 2.1], [1.5, 24, 1.5]]) {
        const ang = c.yaw + a;
        put(c.x + Math.sin(ang) * d, c.z + Math.cos(ang) * d, c.yaw + yw, 0);
      }
      put(c.x + Math.sin(c.yaw + 3.0) * 23, c.z + Math.cos(c.yaw + 3.0) * 23, c.yaw + 1.2, 2.7);
      for (let k = 0; k < 16; k++) {
        const ang = c.yaw + (k < 8 ? 0.42 + k * 0.09 : -0.42 - (k - 8) * 0.09), d = 26;
        const x = c.x + Math.sin(ang) * d, z = c.z + Math.cos(ang) * d;
        M.makeRotationY(ang).setPosition(x, this.data.heightAt(x, z) + 0.45, z);
        sand.push(M.clone());
        this.data.addCircle(x, z, 1.1, this.data.heightAt(x, z) + 1.1, 1);
      }
    }
    // harbour yard
    const t = this.data.towns[0];
    const p = this.data.main, ci = this.data.nearestOn(p, t.x + 330, t.z);
    for (let a = 0; a < 5; a++) for (let b = 0; b < 3; b++) {
      const i = (ci + a * 3 + p.n) % p.n, off = 26 + b * 5;
      const x = p.x[i] - p.tz[i] * off, z = p.z[i] + p.tx[i] * off;
      if (this.data.heightAt(x, z) < 2) continue;
      const yaw = Math.atan2(p.tx[i], p.tz[i]);
      if (r() < 0.8) {
        put(x, z, yaw, 0);
        if (r() < 0.55) put(x, z, yaw, 2.72);
      }
    }
    lists.forEach((l, i) => this.inst(cg, cols[i], l));
    this.inst(new THREE.BoxGeometry(2.3, 1.2, 1.2, 3, 2, 2), new THREE.MeshStandardMaterial({ map: this.tex.dirt, color: 0xb8a680, roughness: 1 }), sand);
  }

  private buildLandmarks() {
    const d = this.data, p = d.main;
    const white = new THREE.MeshStandardMaterial({ color: 0xe9e6de, roughness: 0.55 });
    const red = new THREE.MeshStandardMaterial({ color: 0xa8241b, roughness: 0.55 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8a9196, metalness: 0.7, roughness: 0.45 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    // lighthouse on the western shore
    let lx = -2150, lz = 860;
    for (let x = -2350; x < -1700; x += 8) if (d.heightAt(x, 860) > 5) {
      lx = x + 14;
      break;
    }
    const lh = new THREE.Group();
    lh.position.set(lx, d.heightAt(lx, lz) - 0.5, lz);
    for (let i = 0; i < 6; i++) add(new THREE.CylinderGeometry(3.1 - i * 0.24 - 0.24, 3.1 - i * 0.24, 4.6, 28).translate(0, 2.3 + i * 4.6, 0), i % 2 ? red : white, lh);
    add(new THREE.CylinderGeometry(2.6, 2.6, 0.35, 28).translate(0, 27.8, 0), steel, lh);
    add(new THREE.CylinderGeometry(1.25, 1.25, 2.6, 16).translate(0, 29.2, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd9a0, emissiveIntensity: 3, roughness: 0.2 }), lh);
    add(new THREE.ConeGeometry(1.9, 1.7, 20).translate(0, 31.3, 0), red, lh);
    add(new THREE.BoxGeometry(8, 4, 6).translate(7, 2, 0), white, lh);
    d.addCircle(lx, lz, 3.3, 60, 1);
    this.group.add(lh);

    // wind farm above the forest
    const tower = new THREE.CylinderGeometry(0.75, 1.5, 58, 16).translate(0, 29, 0);
    const blade = new THREE.CylinderGeometry(0.12, 0.85, 27, 6).scale(1, 1, 0.24).translate(0, 14.4, 0);
    const blades = mergeGeometries([0, 1, 2].map((i) => blade.clone().rotateZ((i * Math.PI * 2) / 3)))!;
    for (const [x, z] of [[-1180, -900], [-1340, -960], [-1020, -1060], [-1240, -1120], [-700, -1180], [-560, -1050], [-880, -1220]]) {
      const y = d.heightAt(x, z);
      const g = new THREE.Group();
      g.position.set(x, y - 1, z);
      g.rotation.y = 0.7;
      add(tower, white, g);
      add(new THREE.BoxGeometry(2, 2.2, 5).translate(0, 58.6, 0.6), white, g);
      const hub = new THREE.Group();
      hub.position.set(0, 58.6, 3.5);
      add(blades, white, hub);
      add(new THREE.SphereGeometry(1.15, 14, 10), white, hub);
      hub.rotation.z = x;
      g.add(hub);
      this.spinners.push(hub);
      d.addCircle(x, z, 1.7, y + 60, 1);
      this.group.add(g);
    }

    // radio mast on the summit
    const mast: THREE.BufferGeometry[] = [];
    const mh = 44;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mast.push(new THREE.CylinderGeometry(0.06, 0.12, mh, 5).translate(a, mh / 2, b));
    for (let y = 1; y < mh; y += 2.2) for (let k = 0; k < 4; k++) mast.push(new THREE.CylinderGeometry(0.04, 0.04, 3, 4).rotateZ(0.72 * (k % 2 ? 1 : -1)).translate(0, y, 1).rotateY((k * Math.PI) / 2));
    let sx = -330, sz = -300;
    for (let x = -600; x < 0; x += 15) for (let z = -600; z < 0; z += 15) if (d.heightAt(x, z) > d.heightAt(sx, sz)) {
      sx = x;
      sz = z;
    }
    const mg = add(mergeGeometries(mast)!, red, this.group);
    mg.position.set(sx, d.heightAt(sx, sz) - 0.5, sz);

    // harbour cranes
    const ci = d.nearestOn(p, -40, 1660);
    for (const k of [0, 26]) {
      const i = (ci + k) % p.n;
      const x = p.x[i] - p.tz[i] * 62, z = p.z[i] + p.tx[i] * 62;
      const g = new THREE.Group();
      g.position.set(x, Math.max(1, d.heightAt(x, z)) - 1, z);
      g.rotation.y = Math.atan2(p.tx[i], p.tz[i]) + Math.PI / 2;
      const yel = new THREE.MeshStandardMaterial({ color: 0xc58a12, roughness: 0.6, metalness: 0.3 });
      const cp = [this.box(1, 30, 1, -6, 15, -6), this.box(1, 30, 1, 6, 15, -6), this.box(1, 30, 1, -6, 15, 6), this.box(1, 30, 1, 6, 15, 6), this.box(13, 1.3, 1, 0, 30, -6), this.box(13, 1.3, 1, 0, 30, 6), this.box(1.4, 1.8, 56, -3, 31.4, 10), this.box(1.4, 1.8, 56, 3, 31.4, 10), this.box(5, 3.4, 5, 0, 29, 12), this.box(1, 16, 1, 0, 40, -4), this.box(13, 1, 1, 0, 16, -6), this.box(13, 1, 1, 0, 16, 6)];
      add(mergeGeometries(cp)!, yel, g);
      this.group.add(g);
    }

    // filling station in the desert town
    const gi = d.nearestOn(p, 1735, 300);
    {
      const x = p.x[gi] + p.tz[gi] * 20, z = p.z[gi] - p.tx[gi] * 20;
      const g = new THREE.Group();
      g.position.set(x, d.heightAt(x, z), z);
      g.rotation.y = Math.atan2(p.tx[gi], p.tz[gi]);
      add(mergeGeometries([this.box(9, 0.9, 15, 0, 5.4, 0)])!, red, g);
      add(mergeGeometries([this.box(9.2, 0.35, 15.2, 0, 5.4, 0), this.box(0.4, 5.4, 0.4, 0, 2.5, -5), this.box(0.4, 5.4, 0.4, 0, 2.5, 5), this.box(1, 1.8, 0.7, 0, 0.9, -2.2), this.box(1, 1.8, 0.7, 0, 0.9, 2.2)])!, white, g);
      this.group.add(g);
      d.addCircle(x, z, 1.3, 40, 1);
    }

    // guide signs
    const sign = (s: number, lines: [string, string][], side = -1) => {
      const t = canvasTex(1024, 128 + lines.length * 128, (g) => {
        const w = 1024, h = 128 + lines.length * 128;
        g.fillStyle = '#00573f';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#eef0e8';
        g.lineWidth = 12;
        g.beginPath();
        g.roundRect(18, 18, w - 36, h - 36, 40);
        g.stroke();
        g.fillStyle = '#eef0e8';
        g.font = '700 104px "Overpass Variable", Overpass, Arial, sans-serif';
        lines.forEach(([a, b], i) => {
          g.textAlign = 'left';
          g.fillText(a, 74, 164 + i * 128);
          g.textAlign = 'right';
          g.fillText(b, w - 74, 164 + i * 128);
        });
      }, true, false);
      const i = Math.round(s / p.ds) % p.n;
      const x = p.x[i] + p.tz[i] * side * 11.2, z = p.z[i] - p.tx[i] * side * 11.2;
      const g = new THREE.Group();
      g.position.set(x, d.heightAt(x, z), z);
      g.rotation.y = Math.atan2(p.tx[i], p.tz[i]) + Math.PI;
      const h = (5.6 * (128 + lines.length * 128)) / 1024;
      const m = add(new THREE.PlaneGeometry(5.6, h).translate(0, 3 + h / 2, 0.06), new THREE.MeshStandardMaterial({ map: t, roughness: 0.42 }), g);
      m.castShadow = true;
      add(mergeGeometries([this.box(5.6, h, 0.06, 0, 3 + h / 2, 0), this.box(0.13, 4 + h, 0.13, -1.9, 1 + h / 2, -0.08), this.box(0.13, 4 + h, 0.13, 1.9, 1 + h / 2, -0.08)])!, steel, g);
      this.group.add(g);
      d.addCircle(x, z, 2, d.heightAt(x, z) + 3, 2);
    };
    const L = p.len;
    const at = (x: number, z: number) => d.nearestOn(p, x, z) * p.ds;
    const pass = at(140, -630), desert = at(1690, 600), forest = at(-920, -1540), bay = at(745, 1360);
    const km = (a: number, b: number) => (((((b - a) % L) + L) % L) / 1000).toFixed(1);
    for (const s of [420, 2100, forest - 700, forest + 500, pass - 420, pass + 500, desert - 900, bay - 420, bay + 520])
      sign((s + L) % L, ([['Harbour', 0], ['Iron Pass', pass], ['Red Desert', desert], ['North Forest', forest], ['Bay Bridge', bay]] as [string, number][]).map(([n, t]) => [n, km(s, t)] as [string, string]).sort((a, b) => +a[1] - +b[1]).filter((v) => +v[1] > 0.3).slice(0, 3));
  }

  private drawMap() {
    const c = document.createElement('canvas');
    const S = 1024;
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    const im = g.createImageData(S, S);
    const d = this.data;
    for (let j = 0; j < S; j++)
      for (let i = 0; i < S; i++) {
        const q = j * HN + i, o = (j * S + i) * 4;
        const h = d.h[q];
        const nx = THREE.DataUtils.fromHalfFloat(d.norm[q * 4]), nz = THREE.DataUtils.fromHalfFloat(d.norm[q * 4 + 1]);
        const sh = 0.92 - nx * 0.75 - nz * 0.55;
        let r = 128, gg = 142, b = 96;
        const dw = d.splat[q * 4 + 3] / 255, f = d.splat[q * 4 + 1] / 255;
        r = r + (196 - r) * dw;
        gg = gg + (156 - gg) * dw;
        b = b + (112 - b) * dw;
        r *= 1 - f * 0.55;
        gg *= 1 - f * 0.36;
        b *= 1 - f * 0.45;
        const hi = Math.min(1, Math.max(0, (h - 170) / 170));
        r += (214 - r) * hi;
        gg += (212 - gg) * hi;
        b += (208 - b) * hi;
        r *= sh;
        gg *= sh;
        b *= sh;
        if (h < 0) {
          const k = Math.min(1, -h / 30);
          r = 74 - k * 40;
          gg = 112 - k * 46;
          b = 124 - k * 38;
        }
        im.data[o] = r;
        im.data[o + 1] = gg;
        im.data[o + 2] = b;
        im.data[o + 3] = 255;
      }
    g.putImageData(im, 0, 0);
    const line = (p: Path, col: string, w: number) => {
      g.beginPath();
      for (let i = 0; i < p.n; i += 2) g[i ? 'lineTo' : 'moveTo'](((p.x[i] + HALF) / WORLD) * S, ((p.z[i] + HALF) / WORLD) * S);
      if (p.closed) g.closePath();
      g.strokeStyle = col;
      g.lineWidth = w;
      g.lineJoin = g.lineCap = 'round';
      g.stroke();
    };
    for (const l of [...d.links, d.trail]) {
      line(l, 'rgba(60,42,24,.7)', 5);
      line(l, '#d8b98a', 2.6);
    }
    line(d.main, 'rgba(20,22,22,.85)', 9);
    line(d.main, '#f3f1e6', 5);
    g.fillStyle = 'rgba(40,38,36,.8)';
    for (const b of d.buildings) g.fillRect(((b.x + HALF) / WORLD) * S - 1.5, ((b.z + HALF) / WORLD) * S - 1.5, 3, 3);
    return c;
  }

  update(cam: THREE.Vector3, dt: number, t: number) {
    shared.uTime.value = t;
    shared.uCam.value.copy(cam);
    if (Math.hypot(cam.x - this.refill.x, cam.z - this.refill.z) > 14) this.refillInstances(cam);
    const v = this.q.view;
    for (const c of this.chunks) {
      const d = Math.max(0, Math.hypot(c.x - cam.x, c.z - cam.z) - 200);
      const l = d < 170 * v ? 0 : d < 480 * v ? 1 : d < 1000 * v ? 2 : d < 2000 * v ? 3 : 4;
      if (l !== c.lod) {
        c.lod = l;
        c.mesh.geometry = c.geos[l];
      }
    }
    for (const s of this.spinners) s.rotation.z += dt * 1.1;
    if (this.grassMesh) this.grassMesh.visible = cam.y < 420;
  }
}
