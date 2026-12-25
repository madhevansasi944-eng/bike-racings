import { useEffect, useRef, type ReactNode } from 'react';
import type { Game } from '../game/game';
import type { EventSpec, WeaponId } from '../game/data';
import { cn } from '../utils/cn';

export const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
export const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** Road-sign arrow. */
export function Arrow({ className, turn = 0 }: { className?: string; turn?: number }) {
  return (
    <svg viewBox="0 0 24 24" className={className} style={{ transform: `rotate(${turn}deg)` }} aria-hidden="true">
      <path d="M12 2 21 11.4l-3.1 3L14.4 11v11H9.6V11l-3.5 3.4-3.1-3z" fill="currentColor" />
    </svg>
  );
}

export function Shield({ label, className }: { label: string; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label={`Route ${label}`}>
      <path d="M50 3c10 7 24 8 34 3 5 9 13 15 13 27 0 32-19 53-47 64C22 86 3 65 3 33 3 21 11 15 16 6c10 5 24 4 34-3z" fill="#f1f2ea" />
      <path d="M50 10c10 6 22 7 31 4 4 7 10 11 10 20 0 27-16 45-41 55C25 79 9 61 9 34c0-9 6-13 10-20 9 3 21 2 31-4z" fill="none" stroke="#101413" strokeWidth="3.5" />
      <text x="50" y="65" textAnchor="middle" fontWeight="800" fontSize="40" fill="#101413" fontFamily="Overpass Variable, Arial">
        {label}
      </text>
    </svg>
  );
}

export function Pips({ value, max }: { value: number; max: number }) {
  return (
    <span className="flex gap-1" role="img" aria-label={`Level ${value} of ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={cn('h-2.5 w-4 rounded-[2px]', i < value ? 'bg-hazard' : 'bg-black/35')} />
      ))}
    </span>
  );
}

export function Meter({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr_5rem] items-center gap-3 text-[15px]">
      <span className="text-dim">{label}</span>
      <span className="h-2 rounded-full bg-black/35">
        <span className="block h-2 rounded-full bg-paper" style={{ width: `${Math.max(4, Math.min(100, value * 100))}%` }} />
      </span>
      <span className="text-right font-semibold">{text}</span>
    </div>
  );
}

export function WeaponIcon({ id, className }: { id: WeaponId; className?: string }) {
  const d: Record<WeaponId, string> = {
    smg: 'M3 13h22l2-2h9v3h-9v3h-6l1 9h-5l-1-9h-3l-2 6H6l2-6H3z',
    shotgun: 'M2 17l9-3h26v2.4H22V19H12l-7 5-3-2z M22 11.5h15v1.8H22z',
    rocket: 'M3 13h20c6 0 11 3 14 5-3 2-8 5-14 5H3l3-5zM6 9l6 4H4zM6 27l6-4H4z',
    mine: 'M8 21h24l3 5H5zM13 16h14l3 4H10zM18 11h4v4h-4z',
    arc: 'M22 3 9 20h9l-4 14 17-20H21z',
  };
  return (
    <svg viewBox="0 0 40 36" className={className} aria-hidden="true">
      <path d={d[id]} fill="currentColor" />
    </svg>
  );
}

/** Island map with the event route picked out. */
export function RouteMap({ game, ev, className }: { game: Game; ev: EventSpec; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !game.world) return;
    const g = c.getContext('2d')!;
    const S = c.width;
    g.drawImage(game.world.mapCanvas, 0, 0, S, S);
    const to = (v: number) => ((v + 2560) / 5120) * S;
    if (ev.mode === 'race') {
      const p = ev.route === 'main' ? game.data.main : game.data.trail;
      const len = ev.length < 0 ? p.len : ev.length;
      const path = () => {
        g.beginPath();
        for (let s = 0; s <= len; s += 16) {
          const i = Math.round((ev.start + s) / p.ds) % p.n;
          g[s ? 'lineTo' : 'moveTo'](to(p.x[i]), to(p.z[i]));
        }
        g.lineJoin = g.lineCap = 'round';
      };
      path();
      g.strokeStyle = '#101413';
      g.lineWidth = 11;
      g.stroke();
      path();
      g.strokeStyle = '#ffc20e';
      g.lineWidth = 6;
      g.stroke();
      const a = Math.round(ev.start / p.ds) % p.n;
      g.fillStyle = '#f1f2ea';
      g.strokeStyle = '#101413';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(to(p.x[a]), to(p.z[a]), 9, 0, 7);
      g.fill();
      g.stroke();
    } else if (ev.mode === 'adventure') {
      game.data.camps.forEach((k, i) => {
        g.fillStyle = game.ui.save.camps.includes(i) ? '#00573f' : '#b5121b';
        g.strokeStyle = '#f1f2ea';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(to(k.x), to(k.z), 10, 0, 7);
        g.fill();
        g.stroke();
      });
    }
  }, [game, ev]);
  return <canvas ref={ref} width={512} height={512} className={className} aria-label={`Map of ${ev.name}`} role="img" />;
}

export const KEYS: [string, string][] = [
  ['W / S', 'Throttle and brake'],
  ['A / D', 'Steer'],
  ['Space', 'Slide the rear'],
  ['Shift', 'Nitro'],
  ['Left mouse or F', 'Fire at the locked target'],
  ['1 to 5, wheel', 'Change weapon'],
  ['Q / E', 'Swing left or right'],
  ['R', 'Deflector'],
  ['H', 'Repair kit'],
  ['C / X', 'Change camera, look back'],
  ['T', 'Reset to the road'],
  ['M / Esc', 'Map, pause'],
];

export function KeyList({ className }: { className?: string }) {
  return (
    <dl className={cn('grid gap-x-8 gap-y-2 text-[15px] sm:grid-cols-2', className)}>
      {KEYS.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[8.5rem_1fr] gap-3">
          <dt className="font-bold">{k}</dt>
          <dd className="text-dim">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn('sign px-6 py-6', className)}>{children}</section>;
}
