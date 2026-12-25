# Iron Pass

A 3D motorcycle combat racing game that runs in the browser. One island, a 12.7 km loop
road, four bikes, five weapons, and three ways to play: an open-world adventure, six
timed events, and a bounty hunt.

Built with React, TypeScript, Vite and three.js. The whole game is bundled into a
single self-contained `index.html`, so it deploys as a static site anywhere.

## Run it locally

```bash
npm install
npm run dev      # development server
npm run build    # production build into dist/
npm run preview  # preview the production build
```

Node 20.19+ or 22.12+ is required (see `.nvmrc`).

## Deploy to Vercel

Push the repository to Git and import it in Vercel, or run `vercel` in the project
root. `vercel.json` already pins the framework, build command and output directory:

| Setting | Value |
| --- | --- |
| Framework | Vite |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | 22 (from `.nvmrc`) |

The build has no environment variables, no server functions and no external assets:
fonts, textures and code are all inlined into `dist/index.html`. The result is around
2.7 MB (1.5 MB gzipped).

Any static host works the same way — build to `dist/` and serve that folder.

## Controls

| Key | Action |
| --- | --- |
| `W` / `S` | Throttle and brake |
| `A` / `D` | Steer |
| `Space` | Slide the rear wheel |
| `Shift` | Nitro |
| Left mouse / `F` | Fire at the locked target |
| `1`–`5`, mouse wheel | Change weapon |
| `Q` / `E` | Swing the bat left or right |
| `R` | Energy shield |
| `H` | Repair kit |
| `C` / `X` | Change camera / look back |
| `T` | Reset to the road |
| `M` / `Esc` | Map / pause |

Gamepads work: triggers for throttle and brake, `A` to fire, `B` for nitro, bumpers to
swing. On phones and tablets an on-screen control pad appears.

Progress, money and unlocks are saved in the browser's local storage.
