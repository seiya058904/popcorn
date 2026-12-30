<p align="center">
  <a href="https://seiya058904.github.io/popcorn/">
    <img src="docs/media/premiere/cover.jpg" width="100%" alt="The game’s illuminated marquee above a red enamel pot on a mint stove, with a toy chef standing guard" />
  </a>
</p>

<h1 align="center">POP! The Popcorn Got Out of Hand</h1>
<p align="center"><sub>砰！爆米花失控了</sub></p>

<p align="center">
  <strong>One kernel. Fifteen machines. Until the moon goes pop.</strong><br />
  A 3D toy-miniature incremental game for the browser — outgrowing the stove, the kitchen, the cinema, and the town until the whole planet is popcorn.
</p>

<p align="center">
  <a href="https://seiya058904.github.io/popcorn/"><strong>Play in your browser</strong></a>
  &nbsp;·&nbsp; <a href="#the-five-scenes">Five scenes</a>
  &nbsp;·&nbsp; <a href="#how-it-plays">How it plays</a>
  &nbsp;·&nbsp; <a href="#controls">Controls</a>
  &nbsp;·&nbsp; <a href="#saves">Saves</a>
  &nbsp;·&nbsp; <a href="#run-locally">Run locally</a>
</p>

<p align="center"><sub>15 machines · 5 scenes · 36 upgrades · 12 flavors · 78 pairs · 46 achievements · 20 hidden things · three.js 0.187 / WebGL 2</sub></p>

<p align="center"><sub>All images captured in the live game · <a href="docs/PREMIERE.md">Compare all five scenes</a> · <a href="docs/media/readme-cover.svg">Illustrated poster</a></sub></p>

---

The first click pops one kernel; the last pops the moon. On the stove, your chef chases a stray flake. Minutes later, that whole stove fits on the kitchen counter—and every breakout reveals a larger world wrapped around the last. Look for the little postbird in all five scenes.

<a id="the-five-scenes"></a>
## Five scenes

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/premiere/stove.jpg" alt="The stove: a heap of popcorn rising out of the pot, with saucepans, a toaster and a microwave on the burners" />
      <p><strong>01 · The Stove</strong><br /><sub>Saucepan · Pop-up toaster · Microwave</sub><br />A toy chef catches a runaway flake with a spoon beside butter curls, a checked towel, and blue flames under the pot.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/premiere/kitchen.jpg" alt="The kitchen: popcorn carts, a stand mixer and a cannon around a bowl on the table, with the fridge and window behind" />
      <p><strong>02 · The Kitchen</strong><br /><sub>Popcorn cart · Stand mixer · Popcorn cannon</sub><br />The stove fits on the counter now. A ginger kitten blinks beside turning teacups—try the fridge door.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/premiere/cinema.jpg" alt="The cinema: a heap of popcorn in front of the stage and screen, rows of toy audience members, and popcorn machines in the aisles" />
      <p><strong>03 · The Cinema</strong><br /><sub>Cinema machine · Theatre organ · Popcorn truck</sub><br />Behind the striped carts, the projector turns and a little moon smiles down on the audience.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/premiere/town.jpg" alt="A sunset behind the clock tower, airships and the little train circling the town square" />
      <p><strong>04 · The Town</strong><br /><sub>Caramel factory · Popcorn train · Popcorn airship</sub><br />A train rounds the fountain as the bell tower chimes; gondolas swing beyond the tracks and ducks follow a sailboat.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/premiere/earth.jpg" alt="The Earth: continents, oceans and clouds, with volcano ovens, factories and a train on the planet and popcorn piling up around a crater" />
      <p><strong>05 · The Earth</strong><br /><sub>Volcano oven · Popcorn typhoon · Orbital spotlight</sub><br />Volcanoes and factories curve around the globe while a satellite catches the light and tiny footprints cross the moon.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/premiere/breakout.jpg" alt="A breakout: the camera climbing out of the cinema, motion-blurred, as the town appears around it" />
      <p><strong>Breakouts</strong><br /><sub>Strain · Silence · Blast · Climb out</sub><br />When the pot cracks, music drops away—follow one flake through the blast into the next world.</p>
    </td>
  </tr>
</table>

<a id="how-it-plays"></a>
## How it plays

- **Pop and build.** Tap once or hold to keep popping. Every machine runs its own working cycle—watch the mixer raise its head, a parcel leave the caramel factory, or a little dog drive the train.
- **Milestones and upgrades.** Buy 1, 10, 100, next milestone (**升档**), or max affordable. Tickets display exact marginal production including cross-machine links. Milestones at 10, 25, 50, 75, and 100 change finishes or moving parts; every 50 after doubles output.
- **Timing and rhythm.** Hold `Space` or the pressure gauge and release in the green zone to fire the cannon. Catch hopping orange kernels for frenzy, trigger golden kernels, and build click streaks (12, 24, 48, 96). Poke any glowing machine for an extra cycle.
- **Mixes, secrets, and photo mode.** Pair any two of 12 flavors (including plain, 78 pairs total) and 10 decorations without losing bonuses. Find four interactive hidden items per scene (including the courier postbird). Press `P` to freeze the economy, frame a shot, and export a PNG; preview unlocked machine finishes in the revolving studio.
- **New pot bonuses.** After the credits, replay the ending or restart with an unlocked pot color and `+25%` permanent production bonus while keeping both albums and all achievements.

![Fifteen working miniatures, from the enamel saucepan to the orbital spotlight](docs/media/premiere/machines.jpg)

<p align="center">
  <img src="docs/media/premiere/eggs.jpg" width="49%" alt="A hidden thing found: the kitchen fridge door swings open and popcorn spills out, with its line in a speech bubble" />
  <img src="docs/media/premiere/golden.jpg" width="49%" alt="A golden kernel bursting over the pot in a ring of gold" />
  <br />
  <sub>A hidden interaction (kitchen fridge) · A golden kernel bursting over the pot</sub>
</p>

<a id="controls"></a>
## Controls

| Input | Action |
| --- | --- |
| Click / hold pot, bowl, or heap | Pop kernels |
| Click a highlighted machine | Poke it for an extra cycle |
| Hold `Space` or pressure gauge | Charge cannon; release in the green zone |
| Click bouncing orange kernel | Start a frenzy |
| `Esc` | Pause, settings, and saves |
| `P` | Photo mode (drag to turn, scroll to zoom, right/`Shift`-drag to pan, tap to focus, `H` hide UI, `Esc` exit) |

The interface is in Simplified Chinese. On phones, tap/hold to pop, open the collapsible shop button at the bottom, and play in portrait or landscape.

<a id="saves"></a>
## Saves & settings

- Saves run every 30 seconds and on exit using IndexedDB (keeping existing `localStorage` runs intact if already stored there). If database access is temporarily blocked, a warning flags progress as temporary so you can download a backup.
- If a save cannot be verified, writing pauses and clearing disables. Choose **重新读取** to retry, **保留当前进度** to stay unsaved, or **下载当前进度 → 已备份，确认恢复**.
- Where Web Locks are supported, one tab owns a save at a time.
- One backup copy is retained for automatic recovery; export files or copy save text anytime. Imports and restarts preserve the current run if committing fails.
- Offline progress earns a capped share (including background tabs before closing); moving the system clock backward earns nothing.
- Settings cover master/music/SFX/UI volume, haptics, graphics quality (auto + 4 fixed tiers), show speed, reduced camera motion, and screen shake, honoring system reduced-motion on first launch.

<a id="run-locally"></a>
## Run locally

Requires [Node.js 24](https://nodejs.org/) and a modern desktop browser with WebGL 2 and hardware acceleration.

```bash
npm ci
npm run build
npm run preview      # typically http://localhost:4173/
```

Use `npm run dev` for hot reload. `dist/` uses relative paths and must be served over HTTP/HTTPS (modules do not load from `file://`).

<details>
<summary><strong>Under the hood, QA scripts &amp; verification</strong></summary>

- **Models & popcorn:** TypeScript builds toys, scenery, stickers, and pose textures. One instanced mesh draws ten popping varieties; airborne kernels ripple an instanced heightfield flake carpet.
- **Light & sound:** Three.js WebGL 2 renders enamel, metals, soft shadows, AO, glossy floors, refractive glass, tilt shift, and brief motion blur. A worker synthesizes the sound bank; Web Audio mixes stereo machine sounds and per-set music layers.
- **Simulation & performance:** `src/sim` ticks at 10 Hz (`docs/BALANCE.md`). Shader prep and GPU preloads overlap assembly; high/ultra use in-pass depth pre-passes and shared half-res post buffers. See [1.0.2 metrics](docs/polish-metrics.json), [premiere report](docs/PREMIERE.md), [performance audit](docs/PERFORMANCE_AUDIT.md), [execution plan](docs/EXECUTION_PLAN.md), and [flagship study](docs/FLAGSHIP.md).

```text
src/sim, src/content, src/events   Game rules and data (no browser deps)
src/render                         Scenes, machines, materials, popcorn, post-processing
src/audio                          Procedural sound and music
src/ui, src/platform               Interface, saves, and settings
src/debug                          QA tools (stripped from production builds)
tools, tests, docs                 Verification tooling, tests, design/credits
```

| Command | Purpose |
| --- | --- |
| `npm run check` | Type checks and unit tests |
| `npm run e2e` / `npm run e2e:prod` | End-to-end tests in Chromium/Firefox (and Chrome/Edge when installed); set `E2E_BASE_URL` and `E2E_BUILD_SHA` to check a deployment |
| `npm run balance` | Economy simulation written to `docs/BALANCE.md` |
| `npm run budget` | Peak draw calls and triangle counts (`-- --buffers --stills` for buffer/frame dumps) |
| `npm run audio` | Loudness, clipping, and offline mix checks (requires `ffmpeg`) |
| `npm run shots` / `npm run turntable` | Scene captures and per-machine close-ups |
| `npm run playthrough` / `npm run soak` | Bot playthroughs (`-- --to-credits --minutes=180`) and sustained memory checks (`--max-load`) |
| `node tools/perf.ts` | Frame/GPU timing (`--max-load`, `--capped`, `--gpu`, `--cold-breakout`, `--cpu-throttle=4`) |
| `node tools/first-visit.ts` / `gallery.ts` / `readme-media.ts` / `reel.ts` / `arrivals.ts` | Throttled first-visit, scene gallery, README media, stereo canvas capture (FFmpeg), and shop entrance checks |

Install Playwright browsers with `npx playwright install chromium firefox`, and direct captures into fresh output directories. GitHub Actions checks types, runs unit tests, and builds before deploying to GitHub Pages (Markdown-only pushes are excluded).

</details>

## Known limitations

- Measurements come from one Windows desktop (RX 7900 XT) with emulated touch viewports; physical phones, integrated graphics, Safari, and Edge remain untested.
- Occasional long frames can still appear on cold starts or full 4K load while auto quality adapts.
- Fine shadow grain is visible up close; planetary snow and clouds can show slight steps at 1080p.
- Simplified Chinese is the only in-game language.

## Credits & license

Models, textures, shaders, music, and sound effects are generated by project code. Uses [three.js](https://threejs.org) (MIT) and subsets of [ZCOOL KuaiLe](https://github.com/googlefonts/zcool-kuaile) and [Fredoka](https://github.com/hafontia/Fredoka-One) (SIL OFL 1.1). See [docs/CREDITS.md](docs/CREDITS.md).

Original code, art, audio, writing, and branding are © seiya058904, all rights reserved ([LICENSE](LICENSE)). Third-party components keep their own licenses.
