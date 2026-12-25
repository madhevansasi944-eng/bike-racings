import { useState } from 'react';
import type { Game, Ui } from '../game/game';
import { BIKES, EVENTS, GEAR, PAINTS, WEAPONS, gearCost, weaponUpCost, type EventSpec } from '../game/data';
import { SKIES } from '../game/sky';
import { cn } from '../utils/cn';
import { Arrow, KeyList, Meter, Panel, Pips, RouteMap, Shield, WeaponIcon, money } from './bits';

type View = 'home' | 'events' | 'garage' | 'workshop' | 'settings';

const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export function Menu({ game, ui }: { game: Game; ui: Ui }) {
  const [view, setView] = useState<View>('home');
  const go = (v: View) => {
    game.click();
    setView(v);
    game.setMenuView(v === 'garage' ? 'garage' : 'home');
  };
  return (
    <div className="absolute inset-0 flex justify-center md:justify-start">
      <div className="post pointer-events-none absolute inset-y-0 left-[4.6rem] hidden w-4 shadow-[6px_0_18px_rgba(0,0,0,.35)] md:block" />
      <div className="scroll-area relative flex h-full w-full max-w-[34rem] flex-col gap-3 px-4 pb-8 pt-[34vh] md:ml-6 md:py-8">
        {view === 'home' ? <Home game={game} ui={ui} go={go} /> : (
          <>
            <button onClick={() => go('home')} className="sign nav-sign flex shrink-0 items-center gap-3 self-start py-3.5 pl-5 pr-7 text-xl font-bold">
              <Arrow className="h-6 w-6" turn={-90} />
              Back
            </button>
            {view === 'events' && <Events game={game} ui={ui} />}
            {view === 'garage' && <Garage game={game} ui={ui} />}
            {view === 'workshop' && <Workshop game={game} ui={ui} />}
            {view === 'settings' && <Settings game={game} ui={ui} />}
          </>
        )}
      </div>
      <div className="absolute right-4 top-4 rounded-lg bg-hazard px-4 pb-1.5 pt-2.5 text-2xl font-extrabold leading-none text-[#16130a] shadow-lg md:right-8 md:top-8">
        {money(ui.save.cash)}
      </div>
    </div>
  );
}

function Home({ game, ui, go }: { game: Game; ui: Ui; go: (v: View) => void }) {
  const s = ui.save;
  const adv = EVENTS[0];
  const rows: { label: string; note: string; act: () => void; turn: number }[] = [
    { label: 'Races', note: `${game.podiums()} of ${EVENTS.length - 1} podiums`, act: () => go('events'), turn: 45 },
    { label: 'Garage', note: BIKES.find((b) => b.id === s.bike)!.name, act: () => go('garage'), turn: 90 },
    { label: 'Workshop', note: 'Weapons and equipment', act: () => go('workshop'), turn: 90 },
    { label: 'Settings', note: 'Controls, sound, graphics', act: () => go('settings'), turn: 90 },
  ];
  return (
    <div className="my-auto flex flex-col gap-3">
      <header className="sign flex items-center gap-5 px-7 py-6">
        <Shield label="407" className="h-20 w-20 shrink-0 sm:h-24 sm:w-24" />
        <div>
          <h1 className="text-5xl font-extrabold leading-[0.95] tracking-[-0.02em] sm:text-7xl">Iron Pass</h1>
          <p className="mt-2 max-w-[26ch] text-[17px] leading-snug text-dim">One island, one 12.7 km loop road, and everyone on it is armed.</p>
        </div>
      </header>
      <button
        onClick={() => {
          game.click();
          game.start(adv.id);
        }}
        className="btn-go flex items-center gap-4 py-4 pl-7 pr-6 text-left"
      >
        <span className="flex-1">
          <span className="block text-3xl leading-none">{s.camps.length || s.caches.length ? 'Continue adventure' : 'Start adventure'}</span>
          <span className="mt-1.5 block text-base font-semibold">{s.warlord ? 'Island freed. Keep hunting caches.' : `Camps cleared ${s.camps.length}/5, caches ${s.caches.length}/16`}</span>
        </span>
        <Arrow className="h-10 w-10" />
      </button>
      {rows.map((r) => (
        <button key={r.label} onClick={r.act} className="sign nav-sign flex items-center gap-4 py-4 pl-7 pr-6 text-left">
          <span className="flex-1 text-2xl font-bold leading-none sm:text-3xl">{r.label}</span>
          <span className="text-right text-base text-dim">{r.note}</span>
          <Arrow className="h-8 w-8 shrink-0" turn={r.turn} />
        </button>
      ))}
    </div>
  );
}

function Events({ game, ui }: { game: Game; ui: Ui }) {
  const pods = game.podiums();
  const list = EVENTS.slice(1);
  const firstOpen = list.find((e) => e.need <= pods && !(ui.save.wins[e.id] <= 3)) ?? list[0];
  const [open, setOpen] = useState(firstOpen.id);
  const km = (e: EventSpec) => (e.mode === 'hunt' ? '12 targets' : `${((e.length < 0 ? game.data.main.len : e.length) / 1000).toFixed(1)} km`);
  return (
    <ul className="flex flex-col gap-5 pt-5">
      {list.map((e) => {
        const locked = e.need > pods;
        const best = ui.save.wins[e.id];
        const on = open === e.id;
        return (
          <li key={e.id} className="relative">
            <span className="absolute -top-5 right-5 rounded-t-lg border-2 border-b-0 border-paper bg-sign px-3 pb-0.5 pt-1.5 text-sm font-bold leading-none">Exit {e.exit}</span>
            <div className={cn('sign', locked && 'bg-[#2c3a35]')}>
              <button onClick={() => { game.click(); setOpen(on ? '' : e.id); }} aria-expanded={on} className="flex w-full items-center gap-4 px-6 pb-4 pt-5 text-left">
                <span className="flex-1 text-2xl font-bold leading-none">{e.name}</span>
                <span className="text-base text-dim">{locked ? `Needs ${e.need} podium${e.need > 1 ? 's' : ''}` : best ? (e.mode === 'hunt' ? 'Completed' : `Best ${ORD[best]}`) : km(e)}</span>
              </button>
              {on && (
                <div className="drop grid gap-5 px-6 pb-6 sm:grid-cols-[1fr_11rem]">
                  <div className="flex flex-col gap-4">
                    <p className="text-[17px] leading-snug">{e.blurb}</p>
                    <dl className="grid grid-cols-2 gap-y-1.5 text-[15px]">
                      <dt className="text-dim">{e.mode === 'hunt' ? 'Goal' : 'Distance'}</dt>
                      <dd className="font-semibold">{km(e)}</dd>
                      {e.mode === 'race' && (<><dt className="text-dim">Rivals</dt><dd className="font-semibold">{e.rivals}</dd></>)}
                      <dt className="text-dim">Conditions</dt>
                      <dd className="font-semibold">{SKIES[e.sky].label}</dd>
                      <dt className="text-dim">First prize</dt>
                      <dd className="font-semibold">{money(e.prize)}</dd>
                    </dl>
                    <button disabled={locked} onClick={() => { game.click(); game.start(e.id); }} className="btn-go mt-auto px-5 pb-2.5 pt-3.5 text-xl leading-none">
                      {locked ? 'Locked' : 'Ride'}
                    </button>
                  </div>
                  <RouteMap game={game} ev={e} className="aspect-square w-full rounded-lg border-2 border-paper" />
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Garage({ game, ui }: { game: Game; ui: Ui }) {
  const s = ui.save;
  const [id, setId] = useState(s.bike);
  const b = BIKES.find((x) => x.id === id)!;
  const own = s.owned.includes(id);
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        {BIKES.map((x) => (
          <button
            key={x.id}
            onClick={() => { game.click(); setId(x.id); game.setMenuView('garage', x.id); }}
            aria-pressed={x.id === id}
            className={cn('sign px-5 pb-3.5 pt-4 text-left', x.id === id ? 'bg-sign-lift' : 'opacity-85 hover:opacity-100')}
          >
            <span className="block text-xl font-bold leading-tight">{x.name}</span>
            <span className="text-[15px] text-dim">{s.bike === x.id ? 'Riding this' : s.owned.includes(x.id) ? 'Owned' : money(x.price)}</span>
          </button>
        ))}
      </div>
      <Panel className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <h2 className="flex-1 text-3xl font-extrabold leading-none">{b.name}</h2>
          <button
            disabled={(own && s.bike === id) || (!own && s.cash < b.price)}
            onClick={() => { game.click(); game.buyBike(id); }}
            className="btn-go shrink-0 px-5 pb-2.5 pt-3.5 text-lg leading-none"
          >
            {own ? (s.bike === id ? 'Riding this one' : 'Ride this one') : s.cash < b.price ? `Need ${money(b.price - s.cash)} more` : `Buy for ${money(b.price)}`}
          </button>
        </div>
        <p className="text-[17px] leading-snug text-dim">{b.blurb}</p>
        <div className="flex flex-col gap-2">
          <Meter label="Top speed" value={b.top / 86} text={`${Math.round(b.top * 3.6)} km/h`} />
          <Meter label="Pull" value={b.accel / 18.5} text={`${b.accel} m/s²`} />
          <Meter label="Grip" value={(b.grip - 8) / 12} text={`${(b.grip / 9.81).toFixed(2)} g`} />
          <Meter label="Off-road" value={b.offroad} text={`${Math.round(b.offroad * 100)}%`} />
          <Meter label="Toughness" value={b.hp / 175} text={`${b.hp} hp`} />
          <Meter label="Weight" value={b.mass / 330} text={`${b.mass} kg`} />
        </div>
        <div>
          <p className="mb-2 text-[15px] text-dim">Paint</p>
          <div className="flex flex-wrap gap-2.5">
            {PAINTS.map((p, i) => (
              <button
                key={p.name}
                title={p.name}
                aria-label={p.name}
                aria-pressed={s.paint[id] === i}
                onClick={() => { game.click(); game.setPaint(id, i); }}
                className={cn('h-11 w-11 rounded-full border-2', s.paint[id] === i ? 'border-hazard ring-2 ring-hazard' : 'border-paper/60')}
                style={{ background: `#${p.hex.toString(16).padStart(6, '0')}` }}
              />
            ))}
          </div>
        </div>
      </Panel>
    </>
  );
}

function Workshop({ game, ui }: { game: Game; ui: Ui }) {
  const s = ui.save;
  const [tab, setTab] = useState<'weapons' | 'gear'>('weapons');
  return (
    <>
      <div className="flex gap-3" role="tablist">
        {(['weapons', 'gear'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => { game.click(); setTab(t); }} className={cn('flex-1 rounded-lg pb-2 pt-3 text-lg font-bold leading-none', tab === t ? 'bg-paper text-sign' : 'bg-sign-deep/90 text-paper hover:bg-sign')}>
            {t === 'weapons' ? 'Weapons' : 'Equipment'}
          </button>
        ))}
      </div>
      <Panel className="flex flex-col divide-y-2 divide-paper/20 py-2">
        {tab === 'weapons'
          ? WEAPONS.map((w) => {
              const lv = s.weapons[w.id] ?? 0;
              return (
                <Item key={w.id} icon={<WeaponIcon id={w.id} className="h-9 w-10" />} name={w.name} blurb={w.blurb} lv={lv} max={3} cost={lv ? weaponUpCost(w, lv) : w.price} per={lv ? '+30% damage, +25% ammo' : ''} cash={s.cash} buy={!lv} act={() => game.buyWeapon(w.id)} />
              );
            })
          : GEAR.map((g) => <Item key={g.id} name={g.name} blurb={g.blurb} lv={s.gear[g.id]} max={g.max} cost={gearCost(g, s.gear[g.id])} per={g.per} cash={s.cash} buy={!s.gear[g.id]} act={() => game.buyGear(g.id)} />)}
      </Panel>
    </>
  );
}

function Item({ icon, name, blurb, lv, max, cost, per, cash, buy, act }: { icon?: React.ReactNode; name: string; blurb: string; lv: number; max: number; cost: number; per: string; cash: number; buy: boolean; act: () => void }) {
  const done = lv >= max;
  return (
    <div className="flex items-center gap-4 py-4">
      {icon && <span className={cn('hidden shrink-0 sm:block', !lv && 'opacity-50')}>{icon}</span>}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-xl font-bold leading-tight">{name}</h3>
          <Pips value={lv} max={max} />
        </div>
        <p className="mt-0.5 text-[15px] leading-snug text-dim">{blurb}{!done && per ? ` ${per}.` : ''}</p>
      </div>
      <button disabled={done || cash < cost} onClick={act} aria-label={`${buy ? 'Buy' : 'Upgrade'} ${name}`} className="btn-go w-28 shrink-0 px-2 pb-2 pt-2.5 text-center leading-tight">
        {done ? 'Maxed' : (<><span className="block text-sm font-bold">{buy ? 'Buy' : 'Upgrade'}</span><span className="block text-lg">{money(cost)}</span></>)}
      </button>
    </div>
  );
}

function Settings({ game, ui }: { game: Game; ui: Ui }) {
  const s = ui.save;
  const [start] = useState(s.quality);
  const [sure, setSure] = useState(false);
  return (
    <Panel className="flex flex-col gap-7">
      <div>
        <h2 className="mb-3 text-2xl font-bold">Controls</h2>
        <KeyList className="sm:grid-cols-1" />
        <p className="mt-3 text-[15px] text-dim">Gamepads work too: triggers for throttle and brake, A to fire, B for nitro, bumpers to swing.</p>
      </div>
      <label className="flex flex-col gap-2">
        <span className="text-2xl font-bold">Sound</span>
        <input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => game.setVolume(+e.target.value)} />
      </label>
      <div>
        <h2 className="mb-3 text-2xl font-bold">Graphics</h2>
        <div className="grid grid-cols-3 gap-2">
          {(['low', 'medium', 'high'] as const).map((q) => (
            <button key={q} aria-pressed={s.quality === q} onClick={() => { game.click(); game.setQuality(q); }} className={cn('rounded-lg pb-2 pt-3 text-lg font-bold capitalize leading-none', s.quality === q ? 'bg-paper text-sign' : 'bg-black/25 hover:bg-black/40')}>
              {q}
            </button>
          ))}
        </div>
        {s.quality !== start ? (
          <button onClick={() => location.reload()} className="btn-go mt-3 w-full px-4 pb-2.5 pt-3.5 text-lg leading-none">Reload to apply</button>
        ) : (
          <p className="mt-3 text-[15px] text-dim">Resolution also drops by itself if the frame rate falls.</p>
        )}
      </div>
      <button onClick={() => { if (sure) game.resetSave(); setSure(!sure); }} className="btn-line self-start px-4 pb-2 pt-3 leading-none">
        {sure ? 'Tap again to erase everything' : 'Erase saved progress'}
      </button>
    </Panel>
  );
}
