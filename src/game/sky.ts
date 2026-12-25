import * as THREE from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import type { SkyId } from './data';

interface V3 { x: number; y: number; z: number }
/**
 * Plain (non-three) objects survive UniformsUtils.clone by reference, so every
 * built-in material ends up sharing these and one write updates them all.
 */
export const atmos: { sunDir: V3; fogSun: V3; fogP: V3 } = {
  sunDir: { x: 0, y: 1, z: 0 },
  fogSun: { x: 1, y: 1, z: 1 },
  fogP: { x: 0.0004, y: 0.004, z: 5 },
};
export const atmosUniforms = { uSunDir: { value: atmos.sunDir }, uFogSun: { value: atmos.fogSun }, uFogP: { value: atmos.fogP } };

export const FOG_PARS = /* glsl */ `
uniform vec3 uSunDir; uniform vec3 uFogSun; uniform vec3 uFogP;
vec3 applyAir(vec3 col, vec3 toP, vec3 fogCol){
  float fd = length(toP); vec3 dir = toP / max(fd, .001);
  float hd = exp(-max(cameraPosition.y + toP.y * .55, 0.) * uFogP.y);
  float f = 1. - exp(-fd * uFogP.x * (.3 + .7 * hd) - fd * fd * uFogP.x * uFogP.x * .35);
  float s = pow(max(dot(dir, uSunDir), 0.), uFogP.z);
  return mix(col, mix(fogCol, uFogSun, s * .62), f);
}`;

export function patchFog() {
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogW;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogW = (vec4(mvPosition.xyz, 0.) * viewMatrix).xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogW;\n${FOG_PARS}\n#endif`;
  C.fog_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb = applyAir(gl_FragColor.rgb, vFogW, fogColor);\n#endif';
  const lib = THREE.ShaderLib as unknown as Record<string, { uniforms: Record<string, unknown> }>;
  for (const k of ['standard', 'physical', 'basic', 'lambert', 'phong', 'points', 'sprite']) Object.assign(lib[k].uniforms, atmosUniforms);
}

export interface SkyPreset {
  elev: number;
  azim: number;
  sun: number;
  sunI: number;
  zenith: number;
  horizon: number;
  fogSun: number;
  fogSunI: number;
  fog: number;
  fogH: number;
  cover: number;
  cloudLit: number;
  cloudDark: number;
  env: number;
  exposure: number;
  wet: number;
  night: number;
  label: string;
}

export const SKIES: Record<SkyId, SkyPreset> = {
  morning: { elev: 27, azim: 118, sun: 0xfff0dc, sunI: 4.1, zenith: 0x2a5f9e, horizon: 0xa9c3d6, fogSun: 0xffe3bd, fogSunI: 1.25, fog: 0.00021, fogH: 0.0042, cover: 0.46, cloudLit: 0xffffff, cloudDark: 0x8d9db0, env: 1.05, exposure: 1.02, wet: 0, night: 0, label: 'Clear morning' },
  noon: { elev: 58, azim: 200, sun: 0xfff6e6, sunI: 4.8, zenith: 0x1d559c, horizon: 0x9dbdd8, fogSun: 0xf2f3ee, fogSunI: 1.05, fog: 0.00015, fogH: 0.004, cover: 0.52, cloudLit: 0xffffff, cloudDark: 0x8fa0b4, env: 1.05, exposure: 0.98, wet: 0, night: 0, label: 'High noon' },
  golden: { elev: 17, azim: 248, sun: 0xffdcb4, sunI: 5.0, zenith: 0x35659c, horizon: 0xb9b8b4, fogSun: 0xffc88c, fogSunI: 1.6, fog: 0.00025, fogH: 0.0045, cover: 0.44, cloudLit: 0xffd9ad, cloudDark: 0x7d7f92, env: 1.2, exposure: 1.24, wet: 0, night: 0, label: 'Golden hour' },
  storm: { elev: 42, azim: 170, sun: 0xb9c6d2, sunI: 0.9, zenith: 0x66727d, horizon: 0x8d99a2, fogSun: 0x9aa5ac, fogSunI: 1, fog: 0.00085, fogH: 0.0016, cover: 0.05, cloudLit: 0xaab4bc, cloudDark: 0x59636b, env: 1.25, exposure: 1.25, wet: 1, night: 0, label: 'Storm' },
  night: { elev: 34, azim: 150, sun: 0x8fb0e6, sunI: 0.95, zenith: 0x0a1428, horizon: 0x1f3250, fogSun: 0x2b4266, fogSunI: 1, fog: 0.00034, fogH: 0.004, cover: 0.5, cloudLit: 0x2c3c57, cloudDark: 0x0b111d, env: 1.2, exposure: 1.75, wet: 0, night: 1, label: 'After dark' },
};

export class Sky {
  sun = new SunLight(0xffffff, 4);
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  preset: SkyPreset = SKIES.golden;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, noise: THREE.Texture, shadow: number, shadowFar: number) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun.castShadow = shadow > 0;
    if (shadow > 0) this.sun.shadow.mapSize.set(shadow, shadow);
    this.sun.shadow.camera.near = 0.5;
    this.sun.shadow.camera.far = shadowFar;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.radius = 1.6;
    scene.add(this.sun);
    scene.fog = new THREE.FogExp2(0xffffff, 0.0003);
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      uniforms: {
        ...atmosUniforms,
        uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() },
        uLit: { value: new THREE.Color() }, uDark: { value: new THREE.Color() },
        uCover: { value: 0.5 }, uTime: { value: 0 }, uDisc: { value: 1 }, uNight: { value: 0 }, tNoise: { value: noise }, uGround: { value: 0 },
      },
      vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position,1.); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform vec3 uSunDir,uFogSun,uFogP,uZen,uHor,uSunC,uLit,uDark; uniform float uCover,uTime,uDisc,uNight,uGround; uniform sampler2D tNoise;
        float cl(vec2 p){ return texture2D(tNoise,p*.11+uTime*.0006).r*.56+texture2D(tNoise,p*.37-uTime*.0009).g*.29+texture2D(tNoise,p*1.13+uTime*.0011).b*.15; }
        void main(){
          vec3 d=normalize(vD); float y=d.y; float sd=max(dot(d,uSunDir),0.);
          vec3 c=mix(uHor,uZen,pow(clamp(y*1.05,0.,1.),.52));
          c=mix(c,uFogSun,pow(sd,uFogP.z)*.62*exp(-max(y,0.)*3.4));
          c+=uSunC*(pow(sd,60.)*.05+pow(sd,900.)*.35)*mix(1.,.6,uNight);
          float disc=smoothstep(.99985,.99993,sd);
          if(uNight>.5){ vec2 q=d.xz/(abs(y)+.35)*38.; vec2 id=floor(q); vec2 f=fract(q)-.5; float h=fract(sin(dot(id,vec2(127.1,311.7)))*43758.5); float st=smoothstep(.16,.0,length(f+(h-.5)*.5))*step(.93,h); c+=st*vec3(.7,.8,1.)*smoothstep(.02,.3,y)*(.3+h*.5); disc=smoothstep(.9994,.9996,sd)*.18; }
          c+=uSunC*disc*55.*uDisc;
          if(y>.005){
            vec2 p=d.xz/(y+.16)*1.25; float n=cl(p); float den=smoothstep(uCover,uCover+.22,n);
            float n2=cl(p+uSunDir.xz*.16); float shade=clamp(.62+(n-n2)*2.6-(den*.35),0.,1.);
            vec3 cc=mix(uDark,uLit,shade); cc+=uSunC*pow(sd,10.)*.12*(1.-den*.7);
            float fade=smoothstep(.015,.2,y); c=mix(c,mix(c,cc,.94),den*fade);
          }
          if(y<0.) c=mix(uHor,vec3(.13,.13,.1)*(uHor.g+.15),smoothstep(0.,-.12,y)*uGround);
          gl_FragColor=vec4(c,1.);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 40, 24), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  set(id: SkyId) {
    const p = (this.preset = SKIES[id]);
    const e = THREE.MathUtils.degToRad(p.elev), a = THREE.MathUtils.degToRad(p.azim);
    const s = atmos.sunDir;
    s.x = Math.cos(e) * Math.sin(a);
    s.y = Math.sin(e);
    s.z = Math.cos(e) * Math.cos(a);
    this.sun.position.set(s.x, s.y, s.z);
    this.sun.color.setHex(p.sun);
    this.sun.intensity = p.sunI;
    const u = this.mat.uniforms;
    u.uZen.value.setHex(p.zenith);
    u.uHor.value.setHex(p.horizon);
    u.uSunC.value.setHex(p.sun).multiplyScalar(p.night ? 0.8 : id === 'storm' ? 0 : 1);
    u.uLit.value.setHex(p.cloudLit).multiplyScalar(p.night || id === 'storm' ? 1 : 1.25);
    u.uDark.value.setHex(p.cloudDark);
    u.uCover.value = p.cover;
    u.uNight.value = p.night;
    const fs = new THREE.Color(p.fogSun).multiplyScalar(p.fogSunI);
    Object.assign(atmos.fogSun, { x: fs.r, y: fs.g, z: fs.b });
    Object.assign(atmos.fogP, { x: p.fog, y: p.fogH, z: 5 });
    (this.scene.fog as THREE.FogExp2).color.setHex(p.horizon);

    // image-based light from the sky itself (sun disc left out, the light covers that)
    const tmp = new THREE.Scene();
    const m = new THREE.Mesh(this.mesh.geometry, this.mat);
    m.frustumCulled = false;
    tmp.add(m);
    u.uDisc.value = 0;
    u.uGround.value = 1;
    const rt = this.pmrem.fromScene(tmp, 0, 0.1, 1000);
    u.uDisc.value = 1;
    u.uGround.value = 0;
    this.envRT?.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = p.env;
    this.renderer.toneMappingExposure = p.exposure;
  }

  update(t: number) {
    this.mat.uniforms.uTime.value = t;
  }
}
