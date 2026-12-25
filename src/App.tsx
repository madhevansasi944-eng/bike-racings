import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Game } from './game/game';
import { Menu } from './ui/Menu';
import { Hud, TouchPad } from './ui/Hud';
import { Failed, Loading, Paused, Results } from './ui/Overlays';

// The engine outlives React's strict-mode double mount.
const game = new Game();
let booted = false;
if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ui = useSyncExternalStore(game.subscribe, game.getUi);
  const [touch] = useState(() => matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);

  useEffect(() => {
    if (!booted && canvas.current) {
      booted = true;
      void game.init(canvas.current);
    }
    const hide = () => {
      if (document.hidden) game.pause(true);
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);

  const riding = ui.phase === 'play' || ui.phase === 'count';
  return (
    <main className="relative h-dvh w-full overflow-hidden bg-asphalt">
      <canvas ref={canvas} className="absolute inset-0 block h-full w-full" />
      {ui.phase === 'loading' && <Loading ui={ui} />}
      {ui.phase === 'error' && <Failed ui={ui} />}
      {ui.phase === 'menu' && <Menu game={game} ui={ui} />}
      {riding && <Hud game={game} ui={ui} touch={touch} />}
      {riding && touch && <TouchPad game={game} />}
      {ui.phase === 'paused' && <Paused game={game} ui={ui} />}
      {ui.phase === 'result' && ui.result && <Results game={game} ui={ui} />}
    </main>
  );
}
