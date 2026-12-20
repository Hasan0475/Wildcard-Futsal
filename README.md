# Wildcard Futsal

A fast-paced, 3D browser **2v2 arcade futsal** game built with **Three.js**, **TypeScript**, a **deterministic 60Hz custom soccer physics engine**, and **zero-asset procedural Web Audio** soundtracks & sound effects.

Play solo against a tactical 2v2 AI or jump into local 2-player matches (Keyboard + Gamepads) across **5 themed stadiums**—or dive into **Wildcard Mode**, where mystery **Gold Powerup Cards**, **Weather Hazard Cards**, and unpredictable mid-match **blackout stadium shifts** turn every match into chaos.

---

## Features

### Game Modes
- **Wildcard *(Default)*:**
  - **10 Min (`2×5m + GG`)** or **6 Min (`2×3m + GG`)** — two halves with a **halftime side swap** and Golden Goal overtime on a tie.
  - Waves of **1–3 spinning cards** drop across the pitch every `24–38s` (mix of **Gold Wildcards** and rarer **Weather Cards**).
  - Unpredictable mid-match **Stadium Shifts** shake the screen, black out the arena, and swap the pitch, ball, outfits, and music track live.
- **Classic:**
  - **2×3 Min + GG** (with halftime side swap), **3 Min + GG**, or **First to 5**.
  - Pure 2v2 futsal with your choice of any of the 5 stadium themes & soundtracks.
- **Local Play & AI:**
  - **1P vs AI**, **2P Versus** (1 human + 1 AI per team), and **2P Co-op** (both humans vs. 2 AI).
  - **Easy / Medium / Hard** role-aware tactical AI (`carrier`, `support`, `chaser`, `defender`).

### 10 Gold Wildcard Abilities (`?` Cards)
| Ability | Effect |
| :--- | :--- |
| **Turbo Boost** | `1.48×` movement speed + infinite stamina |
| **Unmissable Shot** | Next shot is an unstoppable homing rocket that curves straight into the net |
| **Invincible Aura** | Radiant golden shield blasts back and stuns any opponent on contact |
| **3v2 Backup** | Spawns a temporary 3rd AI teammate (`#99`) onto the pitch |
| **Thunder Strike** | `1.42×` supercharged rocket passes and shots |
| **Frost Shock** | Chills the opposing team to `0.54×` speed |
| **Multi-Ball** | Spawns a 2nd live ball (camera dynamically zooms out to frame the whole pitch) |
| **Double Goals 2×** | Every goal your team scores counts as **+2 points** |
| **Giant Goal** | Massively enlarges the opposing team's goal posts & net |
| **Inverse Colors** | Flips the entire game into inverted negative colors |

### 5 Stadium Themes, Matching Kits & Weather Cards (`⚡` Cards)
Each stadium comes with its own turf, perimeter props, matching ball texture, themed player outfits (with randomized per-match hairstyles, skin tones, and silhouettes), procedural looping soundtrack, and signature Weather Card hazard:

| Stadium | Music Style | Weather Card Hazard |
| :--- | :--- | :--- |
| **Jungle Turf** | Upbeat tropical marimba groove | **Acid Rain** — heavy purple downpour & rainfall audio obscuring vision |
| **Volcano Arena** | Driving D-Phrygian synth-rock | **Volcano Eruption** — arcing fireballs leave neon-orange lava pools that shove/burn players and incinerate balls (respawning them at center) |
| **Glacier Rink** | Crystalline glacial synthwave | **Lake Cracks** — jagged water fissures block players like solid walls while balls splash in and respawn at center |
| **Canyon Earth** | Rhythmic desert stomp | **Earthquake** — violent 3-axis + roll screen shake, aggressive seismic rumble audio, and visual floor cracks |
| **Sky Sanctuary** | Uplifting arcade anthem | **Dense Cloud Fog** — drifting moving clouds and mist rolling across the pitch |

### Secret 6th Stadium: Mystic Realm Wildcard Mode, every Weather Card has a **10% chance** to tear open the **Mystic Realm** instead of its usual hazard (once per match). A floating black pitch with animated **rainbow-glowing lines**, aurora curtains, golden starfall, glowing trails behind every outfield player, **rainbow Wildcards** (no Weather Cards spawn here) and its own epic D-minor score. Inside, **every goal counts double** (4 points with a Double Goals wildcard), and every player runs and sprints faster with unlimited stamina. It lasts **90 seconds of match clock** (or until half/full time), then shifts back to a random regular stadium.

---

## Controls

Context-sensitive arcade futsal controls (works with **Keyboard** and standard **Xbox / PlayStation Gamepads**):

| Action | On-Ball | Off-Ball | P1 Keyboard | P2 Keyboard | Gamepad |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Move** | 360° dribble & aim | Run & position | `W A S D` *(or Arrows in 1P)* | `Arrow Keys` | Left Stick / D-Pad |
| **Sprint** | Faster dribble | Burst run | `Left Shift` | `Right Shift` / `Num 0` | `RT` / `R2` / `RB` |
| **Pass / Switch** | Tap: ground pass<br>Hold: driven pass | Switch teammate | `Space` or `J` | `Num 1` or `/` | `A` / `Cross` |
| **Shoot / Tackle** | Hold to charge power bar, release to shoot | Directional lunge tackle | `K` | `Num 2` or `.` | `B` / `Circle` or `X` / `Square` |
| **Pause** | Pause / Setup | Pause / Setup | `Esc` | `Esc` | `Start` |
| **Tune Drawer** | Live physics sliders + test buttons | Live physics sliders + test buttons | `` ` `` | `` ` `` | — |

### Gameplay tips
- **Goalkeepers** guard both goals automatically. They catch soft shots and throw them out; press **Pass** while your keeper holds the ball to choose when it's thrown.
- **Corner aiming:** while you charge a shot, push toward goal with a sideways lean to place it just inside that post. A straight stick aims central.
- **Perfect release:** let go while the power bar is in the cyan zone (80–95%) for extra pace. Keepers find these much harder to save.
- **Tackling:** lunge from in front of the carrier to win the ball cleanly. From the side you only poke it loose; from behind it's a foul and you stumble.

---

## Getting Started

### Prerequisites
- **Node.js 18+** (tested on Node 20)

### Install & Run Locally
```bash
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

### Scripts
```bash
npm run dev        # Start local Vite dev server
npm run typecheck  # Run strict TypeScript check (tsc --noEmit)
npm test           # Run Vitest deterministic simulation test suite (54 tests)
npm run build      # Typecheck and build static production bundle into dist/
npm run preview    # Preview the production build locally
```

---

## Project Structure

```text
src/
├── sim/                 # Pure TypeScript 60Hz deterministic simulation (zero DOM/Three.js deps)
│   ├── types.ts         # Shared state, input, event & tuning contracts
│   ├── constants.ts     # Pitch/goal/ball dimensions, format & wildcard constants
│   ├── createEngine.ts  # Main match simulation engine
│   ├── physics/         # 3D ball physics, wall/post/net collisions, dribbling, shots, tackles
│   ├── rules/           # Match clock/halves/kickoffs, multi-cards, 10 abilities & 5 weather hazards
│   └── ai/              # 2v2 & 3v2 tactical AI role coordinator and difficulty profiles
├── render/              # Three.js broadcast camera, themed pitches, detailed players, balls & weather FX
├── audio/               # Procedural Web Audio API SFX (SoundEngine) & 5-track sequencer (MusicEngine)
├── input/               # Unified P1/P2 Keyboard + Gamepad input manager with edge latching
├── ui/                  # HUD scoreboard, wildcard pills, menus, weather overlays & live tuning drawer
└── app/                 # Fixed-timestep interpolated game loop
tests/
└── sim/                 # Vitest physics, actions, rules, wildcard/weather & headless AI match suites
```

---

## Deployment

`npm run build` produces a self-contained static bundle in `dist/` (configured with `base: './'`), ready to deploy on **Netlify**, **Vercel**, **Cloudflare Pages**, or **GitHub Pages**.
