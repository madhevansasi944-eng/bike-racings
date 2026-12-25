import { useEffect, useRef, useState } from 'react';
import type { Game, Ui } from '../game/game';
import { WEAPONS } from '../game/data';
import { cn } from '../utils/cn';
import { Arrow, WeaponIcon, clock, money } from './bits';

const A0 = -220, A1 = 40;
const pt = (a: number, r: number) => [110 + Math.cos((a * Math.PI) / 180) * r, 110 + Math.sin((a * Math.PI) / 180) * r];
const arc = (a: number, b: number, r: number) => {
  const [x0, y0] = pt(a, r), [x1, y1] = pt(b, r);
  return `M${x0} ${y0}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x1} ${y1}`;
};

function Dial({ game }: { game: Game }) {
  const needle = useRef<SVGGElement>(null), speed = useRef<SVGTextElement>(null), gear = useRef<SVGTextElement>(null), nitro = useRef<SVGPathElement>(null);
  useEffect(() => {
    let id = 0;
    const len = nitro.current!.getTotalLength();
    nitro.current!.style.strokeDasharray = `${len}`;
    const f = () => {
      const q = game.fast;
      needle.current!.style.transform = `rotate(${A0 + Math.min(1.04, q.rpm) * (A1 - A0)}deg)`;
      speed.current!.textContent = String(Math.round(q.speed));
      gear.current!.textContent = String(q.gear);
      nitro.current!.style.strokeDashoffset = `${len * (1 - q.nitro)}`;
      nitro.current!.style.stroke = q.boosting ? '#8cc4ff' : '#2f7fd6';
      id = requestAnimationFrame(f);
    };
    f();
    return () => cancelAnimationFrame(id);
  }, [game]);
  return (
    <svg viewBox="0 0 220 200" className="h-40 w-44 sm:h-52 sm:w-56" role="img" aria-label="Speedometer">
      <circle cx="110" cy="110" r="96" fill="#101413" fillOpacity=".8" />
      <path d={arc(A0, A1, 90)} fill="none" stroke="#ffffff" strokeOpacity=".16" strokeWidth="8" />
      <path ref={nitro} d={arc(A0, A1, 90)} fill="none" strokeWidth="8" />
      <path d={arc(A0 + (A1 - A0) * 0.86, A1, 77)} fill="none" stroke="#b5121b" strokeWidth="7" />
      {Array.from({ length: 25 }, (_, i) => {
        const a = A0 + (i / 24) * (A1 - A0), big = i % 2 === 0;
        const [x0, y0] = pt(a, 80), [x1, y1] = pt(a, big ? 69 : 74), [tx, ty] = pt(a, 58);
        return (
          <g key={i}>
            <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#f1f2ea" strokeWidth={big ? 2.4 : 1.2} />
            {i % 4 === 0 && <text x={tx} y={ty + 5} textAnchor="middle" fontSize="13" fontWeight="700" fill="#f1f2ea">{i / 2}</text>}
          </g>
        );
      })}
      <g ref={needle} style={{ transformOrigin: '110px 110px' }}>
        <path d="M46 -0Z" />
        <polygon points="150,107.6 187,110 150,112.4" fill="#ffc20e" />
      </g>
      <text ref={speed} x="110" y="124" textAnchor="middle" fontSize="50" fontWeight="800" fill="#f1f2ea" letterSpacing="-1.5">0</text>
      <text x="110" y="143" textAnchor="middle" fontSize="13" fontWeight="600" fill="#b9cfc5">km/h</text>
      <text ref={gear} x="110" y="180" textAnchor="middle" fontSize="27" fontWeight="800" fill="#ffc20e">1</text>
    </svg>
  );
}

const DOT: Record<string, string> = { rival: '#ffc20e', scav: '#ff5a4a', boss: '#ff2a1a' };

function MiniMap({ game, small }: { game: Game; small: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!;
    const S = c.width, R = S / 2, k = S / 760;
    const draw = () => {
      const m = game.mapInfo();
      if (!m) return;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#224456';
      g.fillRect(0, 0, S, S);
      g.translate(R, R * 1.2);
      g.rotate(m.yaw + Math.PI);
      g.scale(k * 5, k * 5);
      g.drawImage(game.world.mapCanvas, -(m.x + 2560) / 5, -(m.z + 2560) / 5);
      const place = (x: number, z: number, edge: boolean) => {
        const a = m.yaw + Math.PI, dx = (x - m.x) * k, dz = (z - m.z) * k;
        let px = dx * Math.cos(a) - dz * Math.sin(a) + R, py = dx * Math.sin(a) + dz * Math.cos(a) + R * 1.2;
        const out = px < 12 || py < 12 || px > S - 12 || py > S - 12;
        if (out && !edge) return null;
        px = Math.max(14, Math.min(S - 14, px));
        py = Math.max(14, Math.min(S - 14, py));
        return [px, py];
      };
      g.setTransform(1, 0, 0, 1, 0, 0);
      const dot = (x: number, z: number, r: number, f: string, edge = false) => {
        const p = place(x, z, edge);
        if (!p) return;
        g.beginPath();
        g.arc(p[0], p[1], r, 0, 7);
        g.fillStyle = f;
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = '#101413';
        g.stroke();
      };
      m.caches.forEach((q) => dot(q.x, q.z, 6, '#ffc20e'));
      m.camps.forEach((q) => dot(q.x, q.z, 11, '#b5121b', true));
      if (m.finish) dot(m.finish.x, m.finish.z, 10, '#f1f2ea', true);
      m.units.forEach((u) => dot(u.x, u.z, u.k === 'boss' ? 12 : 8, DOT[u.k] ?? '#fff', u.k === 'boss'));
      g.translate(R, R * 1.2);
      g.beginPath();
      g.moveTo(0, -15);
      g.lineTo(11, 12);
      g.lineTo(0, 6);
      g.lineTo(-11, 12);
      g.closePath();
      g.fillStyle = '#f1f2ea';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#101413';
      g.stroke();
    };
    draw();
    const id = setInterval(draw, 50);
    return () => clearInterval(id);
  }, [game]);
  return <canvas ref={ref} width={360} height={360} className={cn('rounded-xl border-2 border-paper shadow-lg', small ? 'h-24 w-24' : 'h-28 w-28 sm:h-44 sm:w-44')} aria-label="Minimap" role="img" />;
}

function Reticle({ game }: { game: Game }) {
  const box = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), name = useRef<HTMLSpanElement>(null), svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    let id = 0;
    const f = () => {
      const q = game.fast, b = box.current!;
      b.style.opacity = q.lock ? '1' : '0';
      if (q.lock) {
        b.style.left = `${q.lx * 100}%`;
        b.style.top = `${q.ly * 100}%`;
        bar.current!.style.width = `${q.lhp * 100}%`;
        name.current!.textContent = `${q.lname} ${Math.round(q.ldist)} m`;
        const s = Math.max(0.55, Math.min(1.5, 16 / Math.max(6, q.ldist) + 0.45)) * (1 - q.hit * 0.18);
        svg.current!.style.transform = `scale(${s})`;
        svg.current!.style.color = q.hit > 0.2 ? '#ffc20e' : '#f1f2ea';
      }
      id = requestAnimationFrame(f);
    };
    f();
    return () => cancelAnimationFrame(id);
  }, [game]);
  return (
    <div ref={box} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2" style={{ opacity: 0 }}>
      <svg ref={svg} viewBox="0 0 80 80" className="h-20 w-20 drop-shadow-[0_1px_2px_rgba(0,0,0,.9)]">
        <path d="M6 24V6h18M56 6h18v18M74 56v18H56M24 74H6V56" fill="none" stroke="currentColor" strokeWidth="5" />
        <circle cx="40" cy="40" r="2.6" fill="currentColor" />
      </svg>
      <div className="hud-text absolute left-1/2 top-full -translate-x-1/2 text-center">
        <div className="mx-auto h-1.5 w-20 rounded-full bg-black/60"><div ref={bar} className="h-1.5 rounded-full bg-stop" /></div>
        <span ref={name} className="whitespace-nowrap text-sm font-semibold" />
      </div>
    </div>
  );
}

function Bar({ v, max, className, label }: { v: number; max: number; className: string; label: string }) {
  return (
    <div className="h-3 rounded-[3px] bg-white/15" role="meter" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemax={max}>
      <div className={cn('h-3 rounded-[3px] transition-[width] duration-100', className)} style={{ width: `${Math.max(0, Math.min(100, (v / Math.max(1, max)) * 100))}%` }} />
    </div>
  );
}

export function Hud({ game, ui, touch }: { game: Game; ui: Ui; touch: boolean }) {
  const h = ui.hud, ev = ui.event;
  const [tip, setTip] = useState(!ui.save.seenHelp);
  useEffect(() => {
    if (!tip) return;
    const t = setTimeout(() => {
      setTip(false);
      game.markHelp();
    }, 14000);
    return () => clearTimeout(t);
  }, [tip, game]);
  if (!h || !ev) return null;
  const race = ev.mode === 'race';
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <Reticle game={game} />

      {/* standing or objective */}
      <div className="absolute left-3 top-3 flex flex-col items-start gap-2 sm:left-6 sm:top-6">
        {race ? (
          <>
            <div className="sign flex items-end gap-3 px-5 pb-2.5 pt-4">
              <span className="text-5xl font-extrabold leading-[0.8] sm:text-6xl">{h.pos}<span className="text-2xl font-bold text-dim sm:text-3xl">/{h.total}</span></span>
              <span className="text-right text-base font-bold leading-tight sm:text-lg">{(h.left / 1000).toFixed(1)} km<br />{clock(h.time)}</span>
            </div>
            <ol className={cn('hud-text hidden flex-col gap-0.5 pl-1 text-[15px] font-semibold', !touch && 'sm:flex')}>
              {h.board.map((b, i) => (
                <li key={b.name} className={cn('grid grid-cols-[1.2rem_6rem_4.5rem] gap-1', b.me && 'text-hazard', b.out && 'line-through opacity-60')}>
                  <span>{i + 1}</span><span>{b.name}</span><span className="text-right">{b.gap}</span>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <div className="sign px-5 pb-3 pt-4">
            <div className="text-3xl font-extrabold leading-none">{h.title}{ev.mode === 'hunt' && <span className={cn('ml-4', h.clock < 30 && 'text-hazard')}>{clock(Math.max(0, h.clock))}</span>}</div>
            <div className="mt-1.5 flex items-center gap-2 text-lg font-semibold leading-none">
              {h.objDist >= 0 && <Arrow className="h-6 w-6" turn={h.objAng} />}
              {h.objective}{h.objDist >= 0 && <span className="text-dim">{h.objDist > 950 ? `${(h.objDist / 1000).toFixed(1)} km` : `${Math.round(h.objDist / 10) * 10} m`}</span>}
            </div>
          </div>
        )}
      </div>

      <div className="absolute right-3 top-3 flex flex-col items-end gap-2 sm:right-6 sm:top-6">
        <MiniMap game={game} small={touch} />
        {!touch && <span className="hud-text text-lg font-bold">{money(h.cash)}</span>}
      </div>

      {/* centre messages */}
      <div className="absolute inset-x-0 top-4 flex flex-col items-center gap-1.5 px-32 sm:top-6 text-center sm:px-64">
        {h.boss && (
          <div className="sign-black w-72 px-4 pb-3 pt-2">
            <div className="text-lg font-bold">{h.boss.name}</div>
            <Bar v={h.boss.hp} max={1} className="bg-stop" label="Warlord health" />
          </div>
        )}
        {ui.toasts.map((t) => (
          <div key={t.id} className={cn('drop rounded-lg px-3.5 pb-1 pt-2 text-base font-bold leading-none', t.tone === 'bad' ? 'bg-stop' : t.tone === 'info' ? 'bg-asphalt/80' : 'bg-paper text-asphalt')}>
            {t.text}{t.cash > 0 && <span className={cn('ml-2', t.tone === 'good' && 'text-sign')}>+{money(t.cash)}</span>}
          </div>
        ))}
      </div>
      {h.count > 0 && ui.phase === 'count' && (
        <div key={Math.ceil(h.count)} className="pop hud-text absolute inset-x-0 top-[5%] text-center text-[7rem] sm:text-[8rem] font-extrabold leading-none">{Math.min(3, Math.ceil(h.count))}</div>
      )}
      {h.wrong && (
        <div className="absolute left-1/2 top-[34%] -translate-x-1/2 rounded-lg border-4 border-paper bg-stop px-7 pb-3 pt-5 text-center text-4xl font-extrabold leading-[0.9] shadow-xl">Wrong<br />way</div>
      )}

      {/* health and weapons */}
      <div className={cn('absolute left-3 flex gap-2 sm:left-6', touch ? 'top-[6.6rem] items-start'  : 'bottom-3 w-52 flex-col sm:bottom-6 sm:w-[19.75rem]')}>
        <div className={cn('sign-black flex flex-col gap-1.5 p-3', touch && 'w-40')}>
          <div className="flex items-baseline justify-between text-[15px] font-semibold">
            <span>Condition</span>
            <span>{Math.ceil(h.hp)}{h.maxAr > 0 && <span className="text-dim"> + {Math.ceil(h.ar)}</span>}</span>
          </div>
          <Bar v={h.hp} max={h.maxHp} className={h.hp < h.maxHp * 0.3 ? 'bg-stop' : 'bg-paper'} label="Condition" />
          {h.maxAr > 0 && <Bar v={h.ar} max={h.maxAr} className="bg-[#8aa39a]" label="Armour" />}
          <div className={cn('mt-1 hidden gap-4 text-[15px] text-dim', !touch && 'sm:flex')}>
            <span><b className="text-paper">H</b> Repair kit ×{h.kits}</span>
            {h.shieldLvl > 0 && <span className={cn(h.shieldOn && 'text-hazard')}><b className="text-paper">R</b> Deflector {h.shieldOn ? 'on' : h.shieldCd > 0 ? `${Math.ceil(h.shieldCd)} s` : 'ready'}</span>}
          </div>
        </div>
        <div className="flex gap-1.5">
          {WEAPONS.map((w, i) => {
            if (!h.weapons.includes(w.id) || (touch && h.weapon !== w.id)) return null;
            const on = h.weapon === w.id, n = h.ammo[w.id] ?? 0;
            return (
              <div key={w.id} className={cn('flex w-14 flex-col items-center rounded-lg px-1 pb-1 pt-1.5 sm:w-[3.65rem]', on ? 'bg-paper text-asphalt' : 'bg-asphalt/75 text-paper', !n && 'opacity-50')}>
                <WeaponIcon id={w.id} className="h-7 w-8 sm:h-8 sm:w-9" />
                <span className="text-base font-bold leading-tight">{n}</span>
                <span className="sr-only">{w.name}, key {i + 1}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className={cn('absolute', touch ? 'bottom-1 left-1/2 origin-bottom -translate-x-1/2 scale-[.62] portrait:bottom-60' : 'bottom-2 right-2 sm:bottom-4 sm:right-5')}><Dial game={game} /></div>

      {tip && !touch && (
        <div className="drop absolute bottom-6 left-1/2 hidden w-max max-w-[44vw] -translate-x-1/2 text-balance rounded-lg bg-paper px-5 pb-2.5 pt-3.5 text-center text-[15px] leading-snug text-asphalt lg:block">
          <b>W A S D</b> ride, <b>left mouse</b> or <b>F</b> fire, <b>Q E</b> swing, <b>Shift</b> nitro, <b>Space</b> slide, <b>Esc</b> all controls
        </div>
      )}
    </div>
  );
}

/** On-screen controls for phones and tablets. */
export function TouchPad({ game }: { game: Game }) {
  const hold = (a: Parameters<typeof game.input.touch.add>[0]) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      game.input.touch.add(a);
    },
    onPointerUp: () => game.input.touch.delete(a),
    onPointerCancel: () => game.input.touch.delete(a),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  const tap = (t: Parameters<typeof game.input.taps.push>[0]) => ({ onPointerDown: () => void game.input.taps.push(t) });
  const base = 'pointer-events-auto absolute grid place-items-center rounded-2xl border-2 border-paper/70 bg-asphalt/55 text-base font-bold active:bg-paper active:text-asphalt';
  useEffect(() => () => game.input.touch.clear(), [game]);
  return (
    <div className="pointer-events-none absolute inset-0">
      <button aria-label="Steer left" className={cn(base, 'bottom-5 left-4 h-20 w-20')} {...hold('left')}><Arrow className="h-9 w-9" turn={-90} /></button>
      <button aria-label="Steer right" className={cn(base, 'bottom-5 left-28 h-20 w-20')} {...hold('right')}><Arrow className="h-9 w-9" turn={90} /></button>
      <button className={cn(base, 'bottom-28 left-4 h-12 w-20 text-sm')} {...tap('meleeL')}>Swing L</button>
      <button className={cn(base, 'bottom-28 left-28 h-12 w-20 text-sm')} {...tap('meleeR')}>Swing R</button>
      <button className={cn(base, 'bottom-5 right-4 h-28 w-20')} {...hold('gas')}>Gas</button>
      <button className={cn(base, 'bottom-5 right-28 h-16 w-20')} {...hold('brake')}>Brake</button>
      <button className={cn(base, 'bottom-24 right-28 h-16 w-20 bg-stop/70')} {...hold('fire')}>Fire</button>
      <button className={cn(base, 'bottom-36 right-4 h-14 w-20 bg-service/70')} {...hold('nitro')}>Nitro</button>
      <button className={cn(base, 'bottom-44 right-28 h-12 w-20 text-sm')} {...tap('next')}>Weapon</button>
      <button className={cn(base, 'bottom-[13.2rem] right-4 h-10 w-20 text-sm')} {...tap('repair')}>Repair</button>
      <button className={cn(base, 'right-32 top-3 h-11 w-16 text-sm sm:right-36 sm:top-6')} {...tap('pause')}>Pause</button>
    </div>
  );
}
