import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const Final = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uExp: { value: 1 }, uBlur: { value: 0 }, uHurt: { value: 0 }, uGrey: { value: 0 }, uFade: { value: 0 }, uTime: { value: 0 }, uRain: { value: 0 }, uAspect: { value: 1.6 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
  fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uExp,uBlur,uHurt,uGrey,uFade,uTime,uRain,uAspect;
    vec3 aces(vec3 v){
      v = mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*v;
      v = (v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
      return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.);
    }
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 uv=vUv; vec2 c=uv-vec2(.5,.52); float r2=dot(c,c);
      if(uRain>.5){
        vec2 g=uv*vec2(uAspect,1.)*9.; vec2 id=floor(g); vec2 q=fract(g)-.5; float n=h(id); float t=fract(uTime*(.18+n*.25)+n*7.);
        vec2 o=(vec2(h(id+3.),h(id+9.))-.5)*.55; float s=(.05+.09*n)*(1.-t)*step(.62,n); float d=length(q-o); if(d<s) uv+= (q-o)*.09*(1.-d/s);
      }
      vec3 col=texture2D(tDiffuse,uv).rgb;
      if(uBlur>.001){
        float am=uBlur*smoothstep(.02,.32,r2); float j=h(uv+fract(uTime))*.5;
        for(int i=1;i<7;i++){ col+=texture2D(tDiffuse,uv-c*am*.085*(float(i)-j)/3.).rgb; } col/=7.;
      }
      col*=uExp;
      col=aces(col);
      col=pow(col,vec3(1./2.2));
      float l=dot(col,vec3(.299,.587,.114));
      col=mix(vec3(l),col,1.1-uGrey*.95);
      col=mix(col,col*col*(3.-2.*col),.22);
      col*=1.-smoothstep(.16,.62,r2)*.32;
      col=mix(col,vec3(.5,.02,.0)*(.4+l),uHurt*smoothstep(.06,.42,r2));
      col+=(h(uv*917.+uTime)-.5)*.018;
      col*=1.-uFade;
      gl_FragColor=vec4(col,1.);
    }`,
};

export class Post {
  composer: EffectComposer;
  final: ShaderPass;
  bloom: UnrealBloomPass | null = null;
  u: Record<string, THREE.IUniform>;

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, msaa: number, bloom: boolean) {
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples: msaa });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    if (bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(s.x / 2, s.y / 2), 0.2, 0.55, 1.15);
      this.composer.addPass(this.bloom);
    }
    this.final = new ShaderPass(Final);
    this.composer.addPass(this.final);
    this.u = this.final.uniforms;
  }

  resize(w: number, h: number) {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.u.uAspect.value = w / h;
  }

  render(dt: number) {
    this.u.uExp.value = this.renderer.toneMappingExposure;
    this.composer.render(dt);
  }
}
