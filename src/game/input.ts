import { clamp } from './math';

export type Action = 'fire' | 'nitro' | 'hand' | 'left' | 'right' | 'gas' | 'brake' | 'back';
export type Tap = 'meleeL' | 'meleeR' | 'shield' | 'repair' | 'camera' | 'reset' | 'pause' | 'map' | 'next' | 'prev' | 'w1' | 'w2' | 'w3' | 'w4' | 'w5';

const HOLD: Record<string, Action> = {
  KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'hand', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyF: 'fire', Enter: 'fire', KeyX: 'back',
};
const TAPS: Record<string, Tap> = {
  KeyQ: 'meleeL', KeyE: 'meleeR', KeyR: 'shield', KeyH: 'repair', KeyC: 'camera', KeyT: 'reset', Escape: 'pause', KeyP: 'pause', KeyM: 'map', Tab: 'next',
  Digit1: 'w1', Digit2: 'w2', Digit3: 'w3', Digit4: 'w4', Digit5: 'w5',
};

export class Input {
  held = new Set<Action>();
  touch = new Set<Action>();
  taps: Tap[] = [];
  enabled = false;
  private padPrev: boolean[] = [];
  steer = 0;
  throttle = 0;
  brake = 0;
  private off: (() => void)[] = [];

  attach(el: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, k: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as EventListener, o);
      this.off.push(() => t.removeEventListener(k, f as EventListener));
    };
    on(window, 'keydown', (e) => {
      if (!this.enabled) return;
      const h = HOLD[e.code], t = TAPS[e.code];
      if (h || t) e.preventDefault();
      if (h) this.held.add(h);
      if (t && !e.repeat) this.taps.push(t);
    });
    on(window, 'keyup', (e) => {
      const h = HOLD[e.code];
      if (h) this.held.delete(h);
    });
    on(window, 'blur', () => this.held.clear());
    on(el, 'pointerdown', (e) => {
      if (this.enabled && e.pointerType === 'mouse' && e.button === 0) this.held.add('fire');
    });
    on(window, 'pointerup', (e) => {
      if (e.pointerType === 'mouse') this.held.delete('fire');
    });
    on(el, 'wheel', (e) => {
      if (this.enabled) this.taps.push(e.deltaY > 0 ? 'next' : 'prev');
    }, { passive: true });
    on(el, 'contextmenu', (e) => e.preventDefault());
  }

  detach() {
    this.off.forEach((f) => f());
    this.off = [];
  }

  is(a: Action) {
    return this.held.has(a) || this.touch.has(a) || this.pad.has(a);
  }
  private pad = new Set<Action>();

  update() {
    let s = (this.is('left') ? 1 : 0) - (this.is('right') ? 1 : 0);
    let th = this.is('gas') ? 1 : 0, br = this.is('brake') ? 1 : 0;
    this.pad.clear();
    const gp = navigator.getGamepads?.().find((g) => g?.connected);
    if (gp && this.enabled) {
      const x = gp.axes[0] ?? 0;
      if (Math.abs(x) > 0.1) s = clamp(-Math.sign(x) * ((Math.abs(x) - 0.1) / 0.9) ** 1.35, -1, 1);
      th = Math.max(th, gp.buttons[7]?.value ?? 0);
      br = Math.max(br, gp.buttons[6]?.value ?? 0);
      const b = gp.buttons.map((q) => q.pressed);
      if (b[0]) this.pad.add('fire');
      if (b[1]) this.pad.add('nitro');
      if (b[2]) this.pad.add('hand');
      const tap = (i: number, t: Tap) => {
        if (b[i] && !this.padPrev[i]) this.taps.push(t);
      };
      tap(4, 'meleeL');
      tap(5, 'meleeR');
      tap(3, 'next');
      tap(9, 'pause');
      tap(8, 'camera');
      tap(12, 'shield');
      tap(13, 'repair');
      this.padPrev = b;
    }
    this.steer = s;
    this.throttle = th;
    this.brake = br;
  }

  drain() {
    const t = this.taps;
    this.taps = [];
    return t;
  }
}
