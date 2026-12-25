import { useEffect, useRef } from 'react';
import type { Game, Ui } from '../game/game';
import { cn } from '../utils/cn';
import { KeyList, Shield, clock, money } from './bits';

export function Loading({ ui }: { ui: Ui }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-asphalt px-6">
      <div className="w-full max-w-lg">
        <div className="sign flex items-center gap-5 px-7 py-6">
          <Shield label="407" className="h-16 w-16 shrink-0" />
          <h1 className="text-5xl font-extrabold leading-none tracking-[-0.02em]">Iron Pass</h1>
        </div>
        <div className="mt-6 h-2 rounded-full bg-white/12">
          <div className="h-2 rounded-full bg-hazard transition-[width] duration-200" style={{ width: `${ui.load.p * 100}%` }} />
        </div>
        <p className="mt-3 text-lg text-dim" role="status">{ui.load.label}</p>
      </div>
    </div>
  );
}

export function Failed({ ui }: { ui: Ui }) {
  return (
    <div className="absolute inset-0 grid place-items-center bg-asphalt px-6">
      <div className="max-w-md rounded-xl border-4 border-paper bg-stop px-7 py-6">
        <h1 className="text-3xl font-extrabold">Road closed</h1>
        <p className="mt-2 text-lg leading-snug">The game needs WebGL 2 and couldn't start it. Turn on hardware acceleration in your browser settings, then reload.</p>
        <p className="mt-3 break-words text-sm opacity-80">{ui.error}</p>
        <button onClick={() => location.reload()} className="btn-line mt-5 px-5 pb-2 pt-3 text-lg leading-none">Reload</button>
      </div>
    </div>
  );
}

function BigMap({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!, S = c.width;
    const to = (v: number) => ((v + 2560) / 5120) * S;
    g.drawImage(game.world.mapCanvas, 0, 0, S, S);
    const m = game.mapInfo();
    if (!m) return;
    const dot = (x: number, z: number, r: number, f: string) => {
      g.beginPath();
      g.arc(to(x), to(z), r, 0, 7);
      g.fillStyle = f;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#101413';
      g.stroke();
    };
    const label = (t: string, x: number, z: number) => {
      g.font = '700 32px "Overpass Variable", Arial';
      g.textAlign = 'center';
      g.lineWidth = 8;
      g.strokeStyle = 'rgba(16,20,19,.85)';
      g.strokeText(t, to(x), to(z));
      g.fillStyle = '#f1f2ea';
      g.fillText(t, to(x), to(z));
    };
    m.caches.forEach((q) => dot(q.x, q.z, 7, '#ffc20e'));
    m.units.forEach((u) => dot(u.x, u.z, u.k === 'boss' ? 14 : 8, u.k === 'rival' ? '#ffc20e' : '#ff5a4a'));
    m.camps.forEach((q) => {
      dot(q.x, q.z, 13, '#b5121b');
      label(q.name, q.x, q.z - 90);
    });
    if (m.finish) {
      dot(m.finish.x, m.finish.z, 12, '#f1f2ea');
      label('Finish', m.finish.x, m.finish.z - 80);
    }
    for (const [t, x, z] of [['Harbour', -300, 1900], ['North Forest', -950, -1760], ['Iron Pass', 180, -760], ['Red Desert', 1480, 480], ['Bay Bridge', 740, 1560]] as [string, number, number][]) label(t, x, z);
    g.save();
    g.translate(to(m.x), to(m.z));
    g.rotate(Math.PI - m.yaw);
    g.beginPath();
    g.moveTo(0, -22);
    g.lineTo(15, 16);
    g.lineTo(0, 8);
    g.lineTo(-15, 16);
    g.closePath();
    g.fillStyle = '#f1f2ea';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = '#101413';
    g.stroke();
    g.restore();
  }, [game]);
  return <canvas ref={ref} width={1024} height={1024} className="aspect-square w-full rounded-xl border-2 border-paper" role="img" aria-label="Island map" />;
}

export function Paused({ game, ui }: { game: Game; ui: Ui }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    const f = (e: KeyboardEvent) => {
      if (e.repeat || !['Escape', 'KeyP', 'KeyM'].includes(e.code)) return;
      e.preventDefault();
      game.pause(false);
    };
    // the key that opened this screen is still down; listen from the next one
    const t = setTimeout(() => window.addEventListener('keydown', f), 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', f);
    };
  }, [game]);
  const adv = ui.event?.mode === 'adventure';
  return (
    <div className="scroll-area absolute inset-0 bg-asphalt/70 px-4 py-6 sm:px-8">
      <div className="mx-auto flex min-h-full max-w-6xl flex-col items-center justify-center gap-6 md:flex-row">
        <div className="w-full max-w-[min(34rem,72vh)] md:flex-1"><BigMap game={game} /></div>
        <div className="sign flex w-full max-w-[34rem] flex-col gap-5 px-7 py-6 md:flex-1">
          <h2 className="text-4xl font-extrabold leading-none">Paused</h2>
          <KeyList className="sm:grid-cols-1" />
          <label className="flex items-center gap-4 text-lg font-bold">
            Sound
            <input className="flex-1" type="range" min={0} max={1} step={0.05} value={ui.save.volume} onChange={(e) => game.setVolume(+e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-3">
            <button ref={first} onClick={() => { game.click(); game.pause(false); }} className="btn-go flex-1 px-5 pb-3 pt-4 text-xl leading-none">Keep riding</button>
            {!adv && <button onClick={() => { game.click(); game.start(ui.event!.id); }} className="btn-line px-5 pb-2.5 pt-3.5 text-lg leading-none">Restart</button>}
            <button onClick={() => { game.click(); game.quit(); }} className="btn-line px-5 pb-2.5 pt-3.5 text-lg leading-none">{adv ? 'Save and leave' : 'Leave'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export function Results({ game, ui }: { game: Game; ui: Ui }) {
  const r = ui.result!;
  return (
    <div className="scroll-area absolute inset-0 bg-asphalt/55 px-4 py-6">
      <div className="mx-auto flex min-h-full max-w-xl flex-col justify-center">
        <div className="sign drop flex flex-col gap-6 px-8 py-8">
          <div>
            <p className="text-lg text-dim">{r.title}</p>
            <h2 className="mt-1 text-6xl font-extrabold leading-none">{r.mode === 'race' ? `${ORD[r.rank]} of ${r.total}` : r.won ? 'Done' : 'Out of time'}</h2>
            <p className="mt-3 text-xl leading-snug">{r.line}</p>
          </div>
          {r.board.length > 0 && (
            <ol className="flex flex-col gap-1 text-lg">
              {r.board.map((b, i) => (
                <li key={b.name} className={cn('grid grid-cols-[2rem_1fr_auto] rounded px-2 pt-1', b.me && 'bg-paper font-bold text-sign')}>
                  <span>{i + 1}</span><span>{b.name}</span><span>{b.time}</span>
                </li>
              ))}
            </ol>
          )}
          <dl className="grid grid-cols-3 gap-4 border-t-2 border-paper/25 pt-5">
            {[['Earned', money(r.cash)], ['Take-downs', String(r.kills)], ['Time', clock(r.time)]].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[15px] text-dim">{k}</dt>
                <dd className="text-2xl font-extrabold">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="flex gap-3">
            <button onClick={() => { game.click(); game.toMenu(); }} className="btn-go flex-1 px-5 pb-3 pt-4 text-xl leading-none">Back to menu</button>
            {r.mode !== 'adventure' && <button onClick={() => { game.click(); game.start(ui.event!.id); }} className="btn-line px-5 pb-2.5 pt-3.5 text-lg leading-none">Ride it again</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
