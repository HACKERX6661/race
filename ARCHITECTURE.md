# Horizon Drive 2.0 — Architecture & Build Plan

This document is the blueprint for the rebuild. It is written before the code so every module has a
clear owner, state machine and invariant. Status of each phase is tracked at the bottom.

## 1. Runtime shape

Static Vite + Three.js r187 (WebGL2) app, hash routed, relative `./` paths, deployable to GitHub Pages
from `docs/`. No server is required for solo play; online play is PeerJS (WebRTC) with the existing
BroadcastChannel fallback.

```
index.html            single page: nav, HUD, views, modals
src/main.js           UI shell: router, views, binds, HUD bridge, input -> engine, meta-system glue
src/game/gameEngine.js  simulation + render loop: world, physics, AI, cameras, pickups, replay
src/world/*           car factory, maps, sky/day cycle, weather, water, foliage, stunts
src/core/*            pure-ish modules (unit-testable in Node): catalog, roster, storage, account,
                      settings, economy, quests, audio, music, multiplayer, router
```

New modules in this rebuild:

| Module | Responsibility | Persistence |
| --- | --- | --- |
| `core/roster.js` | Data-driven car roster (specs, eras, tiers), engines, turbos, underglow, packs, blueprint rule | none (static) |
| `core/account.js` | Local accounts: sign up / log in / log out, nickname validation + rename | `horizon.accounts.v2` |
| `core/settings.js` | Epilepsy-safe mode, sensitivities, quality preset, audio volumes, keybinds | `horizon.settings.v2` |
| `core/economy.js` | Inventory (engines, turbos, underglow, blueprints, cards), pack rolls, part upgrade tiers | `storage.state.inventory` |
| `core/quests.js` | Daily / weekly / monthly boards, progress, claim states, reset timers | `horizon.quests.v2` |
| `core/music.js` | Procedural dynamic soundtrack (menu/race/garage/biome), crossfades, now-playing | none |

Ownership rule: pure logic never touches the DOM or Three.js; `main.js` owns DOM, `gameEngine.js`
owns Three.js objects. Cross-module communication uses plain data + callbacks.

## 2. App state machine (main.js)

```
BOOT ─► MENU ◄─► GARAGE
          │  ├──► SHOP            (overlay modals: SETTINGS, ACCOUNT, PAUSE)
          │  ├──► PASS
          │  └──► ONLINE LOBBY ──► PREVIEW ──► RACE ──► FINISH ──► REPLAY ──► MENU
          └──────────────────────────► PREVIEW ──► RACE (solo)
```

* `PREVIEW` — map card + weather + car summary, bottom loading bar while `engine.startRace()` runs.
  Dismisses into the 3-2-1 countdown automatically when ready.
* `RACE` sub-states (engine): `COUNTDOWN → RACING → FINISHED`. `paused` is an orthogonal flag.
* Online race: `LOBBY (not ready → ready) → all ready → host picks map/weather → PREVIEW → COUNTDOWN(3s)
  → RACING`. Host is the single source of truth for map/weather; late joiners get the host pick.

UI overlays (pause, finish, replay, auth, settings) are exclusive: opening one closes the others.

## 3. Race / physics invariants (gameEngine.js)

1. *Deterministic step*: `update(dt)` clamps `dt ≤ 0.05`; all motion integrates velocity explicitly.
2. *Start grid*: cars are placed in staggered slots (2 columns × 2 rows) with `GRID_GAP` along-track
   spacing; player starts in a rear slot, bots ahead — nobody overlaps at t=0.
3. *Launch ghost*: for `LAUNCH_GHOST = 1.6 s` after GO, car-to-car contact is skipped; bots ramp
   throttle from 0 over `AI_LAUNCH_RAMP` (staggered per bot) so no frame-1 pile-up is possible.
4. *Controls*: `Shift` = boost/nitro, `Space` = drift/handbrake (fixed, never swapped). Drift also
   applies on handbrake. Touch buttons mirror the same semantic keys.
5. *Barrier breach*: outside corridor → `breachLeft` counts down from 3.0 s; back on road resets to 0;
   expiry returns to `lastRoad` pose with zero velocity (already implemented, regression-tested).
6. *Pickups*: canisters are collected when the player's centre is within `PICKUP_RADIUS`; each has a
   `respawnT`; rules: yellow = +nitro, blue = full boost charge, purple = overdrive (2× drift/score
   multiplier + nitro). State lives in `race.pickups[i] = {x,z,type,mesh,active,respawnT}`.
7. *Replay*: engine records player + rival poses at 20 Hz into a ring buffer (last 30 s); a replay is
   a read-only playback that overrides pose + camera without touching physics.
8. *Camera modes*: 0 chase, 1 hood, 2 far chase, 3 broadcast/helicopter. Right-mouse free-look adds
   yaw/pitch orbit on top of chase mode; Pointer Lock is requested on right-button down and always
   released on blur/pause/finish/leave.
9. *Garage focus*: selecting a part sets `garageFocus = partId`; `_updateGarage` lerps camera pos/look
   toward that part's rig and frames it (auto-rotate slows while focused).

## 4. Input pipeline

```
keydown/keyup (main.js) ─┐
touch buttons (main.js) ─┼─► keys/touch objects ─► engine.setInputState(keys, touch)
settings keybinds ───────┘                                   │
                                                             ▼
                                  engine._readInput() → {throttle, brake, steer, drift, nitro}
```

* `contextmenu` is prevented globally while a race is active (and on the viewport at all times).
* Right button (`pointerdown button === 2`) → `requestPointerLock()` on the WebGL mount; mousemove
  deltas feed `engine.addFreeLook(dx, dy)`; `pointerlockchange` releases free-look when unlocked.
* Custom cursor: `#fx-freelook-cursor` dot follows the pointer; real cursor hidden in free-look.

## 5. Persistence & economy

* `storage` (existing): credits, XP, cars, paints, rims/tyres, quests (tier quests), customization.
  Extended with `inventory` (engines, turbos, underglow, blueprints, cards, opened packs), and
  `mapMode` (`'random' | mapId`) so Random can never be overridden by a stale manual pick.
* `economy.js`:
  * buy engine / turbo / underglow / upgrade tier with credits (+ blueprint cost for high tiers).
  * pack roll: weighted rarity table → card `{id, kind:'blueprint'|'part'|'credits', rarity, dupe}`;
    a blueprint for an unowned car increments `blueprints[carId]`; at 8 the car unlocks;
    duplicates convert to credits. Engine + turbo + underglow must be bought in the Shop, the garage
    only *equips* what is owned.
* `quests.js`: period keys `daily:YYYY-MM-DD`, `weekly:YYYY-Www`, `monthly:YYYY-MM`; boards rotate
  when the key changes; progress tracked by metric; claim pays credits + pass XP once.

## 6. Shader / render pipeline (unchanged core, extended)

* Renderer: WebGL2, ACES tone mapping, sRGB output, PMREM environment per biome.
* Post: UnrealBloom (threshold tuned so water/sky never bloom), output pass, FXAA-free SMAA untouched.
* Sky: sun disc + halo sprite driven by `dayCycle`; moon disc at night; a moving cloud dome (two
  scrolling noise layers, cloud cover scaled by weather). Weather: rain streaks, wet roughness blend.
* Sun/moon shadows follow the directional light already orbited by `dayCycle.js`.
* Water: existing animated shader; boats are simple hull + wake meshes drifting along fixed paths.
* Quality presets (`low|medium|high|ultra`) → pixel ratio cap, shadow map size, bloom on/off, particle
  density cap, cloud detail. Applied via `engine.applyQuality(preset)`.

## 7. Asset strategy (honest, scalable)

We cannot hand-author 1,000 unique meshes in one pass. Instead:

* **Body styles** (procedural, detailed): coupe, tuner, muscle, rally, gt3, hyper + classic, sedan,
  suv, roadster specs in `carFactory.js` (profile extrusion, bevel, wheel arches, lights, mirrors,
  exhausts, spoilers, wheels with rims/spokes/discs/calipers).
* **Roster** (`roster.js`): 120+ cars generated from curated templates × era/category tables; each
  entry has a name, class label, era, body style, cylinder count, price tier, balanced stats, base
  paint; ~20 hand-named hero cars (including the existing 6).
* **Trims**: paints, finishes, spoilers, rims, tyres, stance (ride height, track width, wheelbase),
  underglow, light tint, engine, turbo, upgrade tiers — stored per car, applied by `CarVisual.setLook`.
* **Fallbacks**: any missing/unsupported look field falls back to defaults; car build wraps in
  try/catch → procedural fallback box car (only on genuine errors); no network assets required.

## 8. Audio pipeline

* `audio.js` (SFX): engine synth keyed by cylinder count (4/6/8/10/12 → firing frequency + timbre),
  turbo spool/blow-off on boost, tyre screech, off-road rumble, rain/weather bed, nitro whoosh.
* `music.js`: procedural sequencer (lookahead scheduler, 16th-note grid). Tracks define bpm, key,
  progression, drum kit, bass, arp, pad, lead; genres: synthwave (night/city), rock/phonk (sprint),
  chill (menu/garage), biome-matched variants (coast/dunes/forest). Crossfade between modes; linear
  volume from settings; now-playing name + next/prev.

## 9. Network flow (PeerJS, existing protocol + extensions)

```
host: create room → code ─┐
guest: join(code) ────────┴─► hello(host flag) → state(lobby, ready, mapId, weather)
all ready → host pick broadcast → start(preview → countdown=3) → racing state 10 Hz → finish
```
* Lobby flags: `lobby:true, ready:boolean, host:boolean, mapId, weather`.
* Countdown start is triggered only when every connected peer reports `ready` and has loaded the map
  (existing `pendingOnlineStart` + host pick flow kept, hardened).

## 10. Build phases & verification

| Phase | Content | Verification |
| --- | --- | --- |
| P0 | Architecture doc (this file) | review |
| P1 | Input remap, free-look + pointer lock, context-menu block, Random/manual maps, launch grid/ghost/AI ramp | Node harness on GameEngine + bundle checks |
| P2 | Meta modules: roster, account, settings, economy, quests (+ unit tests) | Node harness with localStorage stub |
| P3 | UI: Shop view, Auth & Settings modals, Daily/Weekly/Monthly quest board, replay overlay, pre-race preview | build + static preview smoke |
| P4 | Garage: part focus auto-zoom, stance/underglow/lights parts, upgrade tiers, shop gating | build + harness |
| P5 | Engine features: pickups, replay recording + playback, broadcast camera, music director, engine audio | harness + build |
| P6 | World polish: sky sun/moon/clouds, particles, mobile HUD | build + preview |

**Status is appended to the bottom of this file as each phase completes.**
