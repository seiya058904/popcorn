<p align="center">
  <a href="https://seiya058904.github.io/popcorn/">
    <img src="docs/media/cover.jpg" width="100%" alt="The game’s illuminated marquee above a red enamel pot on a mint stove, with a toy chef standing guard" />
  </a>
</p>

<h1 align="center">🍿 POP! THE POPCORN GOT OUT OF HAND</h1>

<p align="center"><sub>砰！爆米花失控了</sub></p>

<p align="center">
  <strong>One kernel. Fifteen machines. Until the moon goes pop.</strong>
</p>

<p align="center">
  A 3D toy-miniature incremental game for the browser.<br />
  Pop a kernel on the stove, buy ever larger machines, and watch the heap burst out of<br />
  the kitchen, the cinema and the town until the whole planet is popcorn.
</p>

<p align="center">
  <a href="https://seiya058904.github.io/popcorn/"><strong>▶ Play in Your Browser</strong></a>
  &nbsp;·&nbsp;
  <a href="#the-five-scenes">🌍 Five Scenes</a>
  &nbsp;·&nbsp;
  <a href="#how-it-plays">🎮 How It Plays</a>
  &nbsp;·&nbsp;
  <a href="#controls">⌨️ Controls</a>
  &nbsp;·&nbsp;
  <a href="#run-locally">⚙️ Run Locally</a>
</p>

<p align="center">
  <sub>15 MACHINES &nbsp;·&nbsp; 5 SCENES &nbsp;·&nbsp; 36 UPGRADES &nbsp;·&nbsp; 12 FLAVORS &nbsp;·&nbsp; 45 ACHIEVEMENTS &nbsp;·&nbsp; 15 HIDDEN THINGS &nbsp;·&nbsp; ABOUT 2.5 HOURS</sub>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Play-Browser-e2383f?style=flat-square&labelColor=2a1420" alt="Play in the browser" />
  <img src="https://img.shields.io/badge/three.js-0.187-ffc93f?style=flat-square&labelColor=2a1420" alt="three.js 0.187" />
  <img src="https://img.shields.io/badge/WebGL-2-5fd6b2?style=flat-square&labelColor=2a1420" alt="WebGL 2" />
  <img src="https://img.shields.io/badge/TypeScript-7-7cc4ff?style=flat-square&labelColor=2a1420" alt="TypeScript 7" />
  <img src="https://img.shields.io/badge/Vite-8-c9b6ff?style=flat-square&labelColor=2a1420" alt="Vite 8" />
</p>

<p align="center">
  <sub>Captured in the game · <a href="docs/FLAGSHIP.md">Compare all five scenes</a> · <a href="docs/media/readme-cover.svg">Illustrated poster</a></sub>
</p>

---

> **The first click pops one kernel. The last one pops the moon.**
>
> You start with a single kernel in a pot. Every pop lands on a heap that keeps growing, the heap keeps paying, and the money buys machines that pop for you: a toaster that fires bricks of popcorn, a theatre organ that plays it through its pipes, a little train that hauls it round the town square. When a scene is full, the pot, bowl, bucket or fountain bursts, the camera climbs out, and the whole scene turns out to be a toy sitting inside a bigger one.

<a id="the-five-scenes"></a>
## 🌍 The Five Scenes

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/stove.jpg" alt="The stove: a heap of popcorn rising out of the pot, with saucepans, a toaster and a microwave on the burners" />
      <h3>🔥 01 · The Stove</h3>
      <p><sub>SAUCEPAN · POP-UP TOASTER · MICROWAVE</sub></p>
      <p>A little chef tends a red enamel pot above a ring of blue flames. Watch the moon in the window as the heap gets taller.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/kitchen.jpg" alt="The kitchen: popcorn carts, a stand mixer and a cannon around a bowl on the table, with the fridge and window behind" />
      <h3>🥣 02 · The Kitchen</h3>
      <p><sub>POPCORN CART · STAND MIXER · POPCORN CANNON</sub></p>
      <p>The stove fits on the counter now. The last light through the red curtains falls across a scalloped bowl. A mouse steals a flake.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/cinema.jpg" alt="The cinema: a heap of popcorn in front of the stage and screen, rows of toy audience members, and popcorn machines in the aisles" />
      <h3>🎬 03 · The Cinema</h3>
      <p><sub>CINEMA MACHINE · THEATRE ORGAN · POPCORN TRUCK</sub></p>
      <p>The velvet curtain lifts on a moonlit skyline. The organ plays, the crowd rises, and the bucket on stage starts to strain.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/town.jpg" alt="A sunset behind the clock tower, airships and the little train circling the town square" />
      <h3>🏙️ 04 · The Town</h3>
      <p><sub>CARAMEL FACTORY · POPCORN TRAIN · POPCORN AIRSHIP</sub></p>
      <p>The cinema opens onto a square ringed by a railway. As the sun slips behind the hills, the shop windows light up in waves.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/earth.jpg" alt="The Earth: continents, oceans and clouds, with volcano ovens, factories and a train on the planet and popcorn piling up around a crater" />
      <h3>🌍 05 · The Earth</h3>
      <p><sub>VOLCANO OVEN · POPCORN TYPHOON · ORBITAL SPOTLIGHT</sub></p>
      <p>Trains follow the curve of a tiny globe. Popcorn spreads from the pole across the oceans, and the moon comes within reach.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/breakout.jpg" alt="A breakout: the camera climbing out of the cinema, motion-blurred, as the town appears around it" />
      <h3>💥 Breakouts</h3>
      <p><sub>STRAIN · SILENCE · BLAST · CLIMB OUT</sub></p>
      <p>The vessel trembles and cracks, everything goes quiet, it blows, and the camera climbs out to show the scene was a miniature all along.</p>
    </td>
  </tr>
</table>

<a id="how-it-plays"></a>
## 🎮 How It Plays

**Pop, buy, watch it grow.** Clicking pops kernels; holding keeps popping. Machines pop on their own, each with its own working animation and sound, and every one of the fifteen gets a new look at 25, 50 and 100 owned. Upgrades come in four fixed rows (craft, production line, play, decor), each offering only its next rung, and every machine multiplies its output at set milestones (10, 25, 50, 75 and 100 owned, then every 50), applied automatically. Clicking speeds things up but is never required: upgrades can stir the pot, fire the cannon and catch kernels for you, and a player who never clicks still reaches the end.

**The cannon.** Hold <kbd>Space</kbd> or the pressure gauge and let go in the green zone for a big shot. An upgrade rewards chains of green shots with a growing bonus.

**The hopping kernel.** Now and then an orange kernel bounces out. Catch it for a frenzy: everything runs warmer, the lights pulse with the music and production multiplies.

**Golden kernels.** With the right upgrade, a click can turn up a golden kernel. It swells gold, bursts into a gold-leaf flake, trails glitter and rings the heap where it lands.

**Flavors and decorations.** Twelve flavors, from butter and sea salt to rainbow, starry and a mystery flavor, each recoloring the whole heap. Ten decorations, two per scene, from a neon sign to an aurora.

**Poke things.** Point at a working machine and it lifts a little and glows warm round its edges; poke it and it squashes, springs back and works one extra cycle.

**Everything answers.** A click sends a ring of warm light over the heap. Every twelve clicks in a run burst over the pot, and the burst steps up at 24, 48 and 96, from gold to peach to a rainbow, with a higher note each time. A bought machine's ticket flies out of the shop to the spot where the machine will stand, and the machine drops in as it lands. Big wins stream popcorn into the counter.

**Photo mode.** Press <kbd>P</kbd> or pick it from the pause menu. The economy stops and the interface steps aside: turn, zoom and pan the camera round the scene, tap to focus, add a tilt-shift band, pick a warm, cool or black-and-white look, freeze the scene or let it keep moving, and save the picture as a PNG.

**Fifteen hidden things.** Three per scene. A wall clock, a pepper shaker, a fridge, a radio, the projector, a curtain cord, the pigeons, a satellite, the moon… each one plays a short gag and joins the album in the achievements page.

**The end, and another pot.** The ending has credits and a few surprises. Afterwards, "Another Pot" (再来一锅) starts over with a permanent production bonus and a new pot, keeping achievements and both albums.

<p align="center">
  <img src="docs/media/eggs.jpg" width="49%" alt="A hidden thing found: the kitchen fridge door swings open and popcorn spills out, with its line in a speech bubble" />
  <img src="docs/media/golden.jpg" width="49%" alt="A golden kernel bursting over the pot in a ring of gold" />
  <br />
  <sub>A HIDDEN THING FOUND · A GOLDEN KERNEL</sub>
</p>

<a id="controls"></a>
## ⌨️ Controls

| Input | Action |
|---|---|
| Click the pot, bowl or heap | Pop kernels |
| Hold the mouse button | Keep popping |
| Point at a machine, then click | Poke it |
| Click something that looks out of place | It might be one of the hidden things |
| Hold <kbd>Space</kbd> or the pressure gauge, release in the green zone | Fire the cannon |
| Click the bouncing orange kernel | Start a frenzy |
| <kbd>Esc</kbd> | Pause, settings and saves |
| <kbd>P</kbd> | Photo mode: drag to turn, wheel to zoom, right-drag or <kbd>Shift</kbd>-drag to pan, click to focus, <kbd>H</kbd> hides the toolbar, <kbd>Esc</kbd> leaves |

The game is made for a desktop screen and a mouse. Phones and small windows get a short notice first and can still go on. All text in the game is Simplified Chinese.

## 💾 Saves and Settings

- The game saves every 30 seconds during play and when you leave. It uses IndexedDB, then `localStorage`, then memory. If saving fails or progress lasts only until you close the page, the menu warns you to download a copy.
- On browsers with Web Locks, only one tab at a time can use the same save. To switch tabs, close the original and reload the other one.
- A backup copy is kept, and a damaged save is restored from it. Download a file or copy the text from the save menu. To restore it, select the file or paste the text, check the preview, then choose **导入**. Imports and restarts keep the current run if the browser cannot commit the new save.
- Time away earns a capped share of normal production, including time spent in a background tab before closing it. Moving the system clock backward earns nothing.
- Settings: master, music, effects and interface volume, haptic feedback (on devices that vibrate), graphics quality (automatic or four fixed tiers), show speed, reduced camera motion and screen shake. The system's reduced-motion preference is honored on first launch.

<a id="run-locally"></a>
## ⚙️ Run Locally

You need [Node.js 24](https://nodejs.org/) and a current desktop browser with WebGL 2 and hardware acceleration.

```bash
npm ci
npm run build
npm run preview      # then open the address it prints, normally http://localhost:4173/
```

`npm run dev` runs a development server with hot reload. `npm run build` writes a static site to `dist/` with relative paths, so it can be served from any folder of any static web server, over HTTP or HTTPS (browsers do not load modules from `file://`).

| Command | Purpose |
|---|---|
| `npm run check` | Type checks and unit tests |
| `npm run e2e` | End-to-end tests in Chromium and Firefox, plus Chrome and Edge when installed |
| `npm run e2e:prod` | Build, then test the production site |
| `npm run balance` | Economy simulation, written to `docs/BALANCE.md` |
| `npm run budget` | Worst-case draw calls and triangles in every scene |
| `npm run audio` | Loudness, clipping and mix checks, including an offline render of the real mixer (needs `ffmpeg`) |
| `npm run shots` | Capture scenes. Add `-- --verify --canvas-only --isolated` for exact repeat checks in fresh browsers |
| `npm run turntable` | Four close-ups per machine. Add `-- --owned=100 --rear` to inspect the upgraded backs |
| `npm run playthrough` | Plays the real game with a simulated player |
| `npm run soak` | Real-time stress run with memory tracking; `--max-load` holds a full scene under sustained play |
| `node tools/perf.ts` | Frame times and GPU queries; `--max-load`, `--capped`, `--gpu`, `--cold-breakout`, `--cpu-throttle=4` |
| `node tools/first-visit.ts` | A first visit to the production build on a throttled connection |
| `node tools/gallery.ts` | Capture the title and five live scenes from a local production build with matched saves |
| `node tools/readme-media.ts --out=artifacts/story` | Capture the breakout, fridge and golden kernel with the QA clock |

The first end-to-end run needs browsers: `npx playwright install chromium firefox`.

<details>
<summary><strong>🛠️ Under the Hood</strong></summary>

- **Everything is generated.** Machines, scenes, popcorn, textures, signs, shaders, music and sound effects are all made by code at load time. There are no model, texture or audio files.
- **Rendering:** three.js on WebGL 2 with a custom toon-and-enamel material set, a heightfield heap with instanced surface flakes, refracting glass (high and ultra), screen-space reflections on polished floors, soft shadows, ground-truth-style ambient occlusion, a tilt-shift focus band, bloom, and camera motion blur during breakouts. Each scene captures its own room into prefiltered cube maps while it is built in the background, so chrome and enamel reflect the actual set; materials add velvet, soft vinyl, smudged metal and neon. Light shafts fall from windows and the projector, trees sway in the wind with their shadows, dust, fireflies and meteors drift through the air, and the final pass sharpens what is in focus.
- **Machine rigs** pose moving parts from a small texture. The body and outline share their vertices. The outline pass skips parts with no ink, and the shadow pass stops at the last caster.
- **Background building:** the next scene is built a few milliseconds per frame while you play, its shaders compile in parallel, and its buffers go to the GPU one piece per frame.
- **Rules apart from rendering:** the economy runs at a fixed 10 steps a second in `src/sim` with no browser dependencies, so the balance simulator plays the real rules.
- **Performance** is recorded in the [matched measurements](docs/FLAGSHIP.md) with production captures, GPU timings and cold transitions. The [earlier audit](docs/PERFORMANCE_AUDIT.md) includes software rendering and CPU throttling.

```text
src/sim, src/content, src/events   Game rules and data, with no browser dependencies
src/render                         Scenes, machines, materials, popcorn and post-processing
src/audio                          Procedural sound and music
src/ui, src/platform               Interface, saves and settings
src/debug                          QA tools, removed from production builds
tools, tests                       Verification tooling and tests
docs                               Design, plan, balance report and credits
```

</details>

## 🧪 Verification

- Unit tests cover prices, multipliers, offline time, save migration and damage, content, story timing and interface rules.
- End-to-end tests run the real game in Chromium, Chrome and Firefox: layout at eight window sizes, every button's press-and-release behavior, the shop, the cannon, saves, the ending, pokes, all fifteen hidden things found by clicking them on screen, the purchase fly-in, combo tiers, hover glow, and photo mode down to the saved PNG.
- Production tests check the built site; the same tests were run against the live site after it was deployed.
- GitHub Actions type-checks, runs the unit tests and builds before deploying to GitHub Pages.
- See the [original development phases](docs/EXECUTION_PLAN.md) and the [latest visual and performance review](docs/FLAGSHIP.md).

## ⚠️ Known Limitations

- This revision was measured on one RX 7900 XT desktop. Edge, integrated graphics and laptops still need independent checks. Automatic quality reduces resolution and then detail when frames run long.
- Breaking out immediately after loading a busy save can still cause a visible hitch. The [measurements](docs/FLAGSHIP.md) separate long frames from the intended camera move.
- Soft shadow edges on small objects show a fine cross-hatch grain, and the Earth's snow and cloud edges step slightly at 1080p.
- Game feel, sound and art direction have been checked with frame captures and loudness analysis, not yet by a group of human players. Pacing was tuned with simulated players: about 2.5 hours for an active player and about 3.3 hours for one who never clicks.
- Simplified Chinese is the only language.

## 🎨 Credits and License

All models, textures, shaders, music and sound effects are generated by the game's own code. Third-party parts: [three.js](https://threejs.org) (MIT), and subsets of [ZCOOL KuaiLe](https://github.com/googlefonts/zcool-kuaile) and [Fredoka](https://github.com/hafontia/Fredoka-One) (SIL Open Font License 1.1). Their license texts ship in every build; see [docs/CREDITS.md](docs/CREDITS.md).

The original code, art, audio, writing and branding are © seiya058904, all rights reserved; see [LICENSE](LICENSE). Third-party components keep their own licenses.

---

<p align="center">
  <strong>Click once. Then let it pop.</strong><br />
  <sub>砰！爆米花失控了</sub>
</p>
