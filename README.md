# KING X STREET

Realistic 3D open-world driving game built with **Three.js + TypeScript + Vite**, delivered as an
installable **PWA** for Android and desktop.

This repository currently contains **Parts 01–02** (Game Foundation, 3D Player & Vehicle System) of 15.

## Quick start

Requirements: Node.js 20.19+ (22 LTS recommended) and npm.

```bash
npm install
npm run dev        # http://localhost:5173  (LAN: use your machine's IP, port 5173)
npm run build      # typecheck + production build into dist/
npm run preview    # serve dist/ on http://localhost:4173
npm run icons      # regenerate PWA icons in public/icons/ (pure Node, no deps)
```

Serve `dist/` from any static host over HTTPS (GitHub Pages, Netlify, itch.io, your own server).
The service worker and "Install" prompt only work on HTTPS or `localhost`.

## What Part 01 includes

- **Main menu**: PLAY, SETTINGS, EXIT (browser tab close), INSTALL APP (shown only when the browser
  reports the app is installable). GARAGE and WORLD MAP are visibly marked **COMING SOON** and disabled.
- **3D test track**: 800 m asphalt road with lane markings, sidewalks, 4 lanes + parking strips,
  city blocks (instanced/merged, ~8 draw calls total), distant skyline silhouettes, street lights,
  trees, parked cars, gradient sky with sun glow, fog, hemisphere + directional lighting,
  and a placeholder car.
- **Camera**: drag to orbit, mouse wheel / pinch-free zoom, auto-eases behind the car when idle.
- **Pause** (Esc or the pause button) with Resume / Settings / Main menu.
- **Settings** (persisted in `localStorage`, applied live):
  - Graphics quality LOW / MEDIUM / HIGH (pixel ratio cap, shadows, shadow-map size, city density,
    trees, parked cars, fog distance, anisotropy).
  - Resolution scale 50–100 %.
  - Adaptive resolution (drops render scale when frames run long; on by default on phones).
  - Volume (drives the procedural engine/wind audio and UI clicks).
  - FPS counter toggle (FPS, 1 % low, frame ms, draw calls, triangles, geometries, textures).
  - Fullscreen toggle (also `F`).
- **Input foundation**: keyboard (WASD + arrows, Space reserved, Esc pause, F fullscreen),
  pointer drag/wheel for the camera, and on-screen touch controls (steer ◀ ▶, GAS, BRAKE, SPACE)
  shown while driving on touch devices. Input is exposed as one `InputState` object per frame.
  Driving controls are described in *Part 02* below.
- **PWA**: valid manifest (`manifest.webmanifest`), 192/512/maskable/Apple/favicon icons,
  a service worker that precaches the verified app shell, and an install hook.
- **Mobile**: responsive layout with safe-area insets, 48 px+ touch targets, LOW default on phones
  with ≤ 6 GB RAM (as reported by the browser), MEDIUM otherwise.

## Project structure

```
index.html                      Shell: loading screen, canvas, UI root, PWA meta tags
vite.config.ts                  Vite config + service-worker precache plugin
public/
  manifest.webmanifest          PWA manifest
  icons/                        Generated PWA icons (scripts/generate-icons.mjs)
  assets/models/                Drop GLB/GLTF models here (see README inside)
scripts/generate-icons.mjs      Zero-dependency PNG/SVG icon generator
src/
  main.ts                       Entry point (WebGL failure → friendly message)
  core/                         Render manager, FPS counter, dynamic resolution, resource tracker, PRNG
  game/                         Game (state machine + frame loop), placeholder vehicle
  scene/                        TestWorld orchestrator; ground, buildings, props, sky, lights, textures
  camera/                       OrbitCamera
  input/                        InputManager (keyboard/pointer/touch → InputState), TouchControls
  settings/                     Quality presets, device detection, settings store
  ui/                           DOM helpers, menus, settings panel, HUD, toasts
  audio/                        Procedural ambient audio + UI click
  assets/                       AssetLoader (GLTF loader with cache and procedural fallback)
  pwa/                          Service-worker registration, install prompt, sw.template.js
  styles/main.css               Theme and responsive layout
```

### How the pieces fit (for Part 02+)

- `Game` owns the state machine (`menu → playing ⇄ paused`, plus `settings`) and the only frame loop.
  New systems (vehicle physics, traffic, weather) plug into `Game.frame()` through `update()`/`render()`.
- `TestWorld` is the disposable scene unit. Quality changes rebuild it; everything it creates goes
  through `ResourceTracker`, so `dispose()` frees all GPU memory. Later parts can replace it with
  streamed city chunks, keeping the same `update(cameraPos)` contract.
- `PlaceholderVehicle.root` is the transform the vehicle controller will drive; `OrbitCamera.target`
  follows it.
- All quality knobs live in `settings/QualityPresets.ts`. Add a new knob there, not in scene code.
- `InputManager.state` is the only input API game code should read.
- `AssetLoader.instance(url, fallback)` is ready for GLB models; nothing in Part 01 requires them.

## Performance notes

- Draw calls on the test track are ~35 (checked in-browser). Buildings are merged into 100 m chunks,
  street lights/trees/parked cars use `InstancedMesh`, the car is one merged mesh, and all textures
  are generated on canvas (no image downloads).
- No point lights. One directional sun with a shadow map that follows the car (shadows off on LOW).
- Pixel ratio is capped per quality (LOW 1.0, MEDIUM 1.5, HIGH 2.0) and multiplied by the user
  resolution scale and by adaptive resolution.
- The paused state renders at ~30 fps; the browser stops the loop when the tab is hidden, and the
  game auto-pauses when the tab is hidden.
- Textures use mipmaps with anisotropy capped per quality.

## Service worker and offline behaviour

- Only the **app shell** is precached: `index.html`, the hashed JS/CSS bundles, the manifest and icons.
  The list is generated at build time from the real output, so it can't reference a missing file.
- Navigations are network-first with a cached `index.html` fallback.
- Everything else (future GLB models, audio, large assets) is **not** cached yet. The world itself is
  procedural, so the game runs offline once the shell is cached, but larger assets will need their own
  verified cache in a later part.
- The worker is registered in production builds only, so dev edits are never masked by a cache.

## Known limitations (Part 01)

- GARAGE and WORLD MAP are placeholders (disabled, "COMING SOON").
- EXIT cannot close a browser tab from script in most browsers; it shows a hint instead.
- Audio is procedural (engine drone + wind + click). No sample-based sound yet.
- Adaptive resolution and quality defaults use `navigator.deviceMemory`, which browsers round
  coarsely (for example, a 6 GB phone may report 4 GB). The user can override quality in Settings.
- Touch controls are shown on touch devices only, and the mobile layout was checked on emulated
  viewports, not on a physical phone.
- Vehicle physics is arcade-style (no tyre model, no suspension forces). Trees and lamps are not collision shapes.
- Shadows only fall on the area near the car (sun shadow frustum ±70 m).
- Icons are simple generated placeholders; replace `scripts/generate-icons.mjs` artwork later.

## Testing performed

See the Part 01 report in the pull request. In short: TypeScript strict typecheck, production build,
service-worker/manifest verification, and an automated headless-Chromium run covering menu buttons,
PLAY, pause/resume, settings, mobile layout, and console errors. Performance numbers in the headless
run came from a software GPU and do not represent real phones.

## Licence

Proprietary — all rights reserved (update when a licence is chosen).

## Part 02 — 3D player & vehicle system

### Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Accelerate | W / ↑ | GAS |
| Brake / reverse | S / ↓ (brakes while moving, reverses from a stop) | BRAKE / REV |
| Steer | A / ← , D / → | ◀ ▶ (hold both with GAS) |
| Handbrake | SPACE | HAND |
| Reset car to spawn | R | RESET |
| Pause | ESC / ❚❚ | ❚❚ |
| Camera drag / zoom | mouse drag / wheel | drag the scene / — |

### What was added

- **Vehicle** (`src/vehicle/`): a procedural car (extruded body, glass cabin, emissive head/tail lights,
  four wheels with tyres, rims and spokes) built from about 8 draw calls. Replaces the Part 01 placeholder.
- **Physics** (`VehiclePhysics.ts`): an arcade model, with no third-party engine. Top speed is 350 km/h.
  Pedals ramp in on press and cut at once on release. Steering is hold-based: the wheel angle ramps up the
  longer A/D is held and returns to centre on release. The steering lock shrinks with speed (about 26° at
  standstill, about 2° at high speed). Yaw is capped by a tyre-grip limit on lateral acceleration, so the car
  cannot rotate faster than it can grip at speed. The handbrake is separate from the service brake and lets
  the rear slide. All values are in one `TUNING` object.
- **Controller** (`VehicleController.ts`): fixed 120 Hz physics step with an accumulator and interpolated
  rendering, so motion stays smooth at any frame rate. Caps the steps per frame to avoid a spiral on slow devices.
- **Collisions** (`WorldColliders.ts`): the car is two circles (front and rear) tested against solid boxes
  (street-side buildings and parked cars), the kerb lines and the world edge.
- **Wheels** (`WheelSystem.ts`): wheels roll with the real speed, stop when the car stops, and the front pair
  steers. The body pitches under braking and leans in turns.
- **Chase camera** (`src/camera/ChaseCamera.ts`): stays behind the car, eases to its heading, pulls back
  slightly with speed, never drops below 1.2 m, and recentres after a pause in drag input. The menu keeps
  the turntable orbit camera.
- **HUD**: speedometer (km/h from the real ground velocity), R / N / D gear indicator, and control help.
- **Touch**: each button captures its own pointer, so steer and gas work together. The page does not
  scroll while the controls are in use. The handbrake sits above the pedals so it never overlaps the steering pad.

### Architecture notes for Part 03

- `Game.frame()` runs: input → `VehicleController.update` → `Vehicle.sync` → camera → world → render.
- `VehicleController.pose` is the single source for camera, model and HUD. Part 03 can add first-person
  and other camera modes that read the same pose.
- `TestWorld.colliders` is where future streamed chunks will register their obstacles.

## Part 03 — advanced camera system

### Controls

| Action | Desktop | Android |
| --- | --- | --- |
| Switch third / first person | `C`, or the `3RD` / `1ST` HUD button | the `3RD / 1ST` button (top right, while driving) |
| Drag to look around | mouse drag (third: orbit, first: look) | — |
| Zoom (third person) | mouse wheel | — |
| Recentre the view | — (automatic after idle: 2 s first person, 2.5 s third person) | — |

### What was added

- **Third-person camera** (`src/camera/ThirdPersonCamera.ts`). Follows behind the car with critically damped springs, so steady driving has no lag and collisions are absorbed without a velocity step. Distance and height come from Settings. The view looks ahead of the car, widens slightly and pulls back a little at high speed.
- **First-person camera** (`src/camera/FirstPersonCamera.ts`). The eye sits at the driver's seat (`DRIVER_EYE`, 1.12 m above the road) and looks along the car's forward axis. Drag looks around within about ±92° yaw and ±29° pitch. The view recentres after 2 s idle.
- **Camera manager** (`src/camera/CameraManager.ts`). The only driving camera (replaces `ChaseCamera`). Switching blends over 0.6 s in car-local coordinates, so the view rides with the car. There is no black frame and no teleport. Orientation and FOV blend too.
- **Collision** (`src/camera/CameraCollision.ts`). The camera is pulled in when a building, parked car or other box blocks the view. It recovers slowly after the obstruction clears. It never goes below 0.5 m above the road.
- **Cockpit** (`src/vehicle/CarInterior.ts`, built into `Vehicle.ts`). A basic interior (dashboard, steering wheel, seat, mirrors) is added inside the existing car model, which is unchanged. The wheel rotates with the real steer angle (visual ratio 3), and the cockpit is shown only in first person.
- **Settings** (Settings → CAMERA). Default camera mode (third or first), follow distance (4.5–14 m), camera height (1.6–5 m), follow smoothness (1–10) and rotation sensitivity (30–200%). All are saved in `kingx-street:settings:v1` and restored on load.
- **Touch** (`src/input/TouchControls.ts`). A dedicated 64×56 px camera button, outside the driving pads. On touch screens the HUD copy is hidden to avoid duplicate controls. The touch layer blocks page scroll.
- **Static colliders.** Buildings and parked cars now report their height (`top`) in `WorldColliders`, so the camera can see over low objects.

### Architecture notes

- `Game` owns one `CameraManager` for driving and keeps `OrbitCamera` only for the menu and settings screens.
- The camera reads `VehicleController.pose` (interpolated) and the occluder list from `world.colliders.boxes`.

### Known limitations

- Collision is a ray against the axis-aligned box colliders (buildings, parked cars, kerbs). It does not test arbitrary meshes or slopes.
- Mirrors are drawn as simple geometry and do not show a reflected view.
- Camera smoothing and collision were verified with headless simulation (see below). Frame-rate behaviour on real Android hardware has not been measured.

### Testing performed

- Camera unit checks (45/45): third-person follow at 300+ km/h (lag 0.003 m), no jumps when steering at 30, 200 and 340 km/h, occlusion by buildings and parked cars, recovery, first-person eye position and direction, wheel rotation, blend smoothness, and settings clamping.
- Browser drive test (43/43, desktop and Android viewport): driving controls and speedometer still work, C key and HUD button switch cameras while moving, the Android button switches cameras, there is no page scroll, settings persist across a reload, and the default mode is used on PLAY. No critical console errors.
- `npm run build` (`tsc --noEmit && vite build`) succeeds.

## Part 04 — KING CITY

Location: `src/world/cities/KingCity/`

| Module | Role |
| --- | --- |
| `CityLayout.ts` | Road strips, roundabouts, lots, landmark sites, districts, spawn, validation |
| `CityBlocks.ts` | Rectangle helpers; splits roads and blocks without overlap |
| `CityRoads.ts` | Asphalt, lane markings, crosswalks, parking bays, roundabouts, signals, signs, barriers |
| `CityBuildings.ts` | Towers, offices, hotels, shops, restaurants, houses, apartments, garages, warehouses; per-district palettes |
| `CityLandmarks.ts` | KING TOWER, KING MALL, KING ARENA (stadium), KING PARK, KING FUEL |
| `CityEnvironment.ts` | Street lights, signals, benches, bus shelters, fences, instanced trees |
| `CityCollisions.ts` | Open-network collision model (blocks, landmarks, perimeter, islands) |
| `PartBin.ts` | Groups parts by material family and 150 m chunk; chunks show/hide by distance |
| `KingCity.ts` | Implements `CityWorld`; builds everything, loads chunks, disposes |

- Districts: downtown, commercial, residential, industrial, entertainment, outskirts. Each has its own building rules and palette.
- Roads: 7×7 grid of avenues and streets. Centre lines reach the city edge as highway connection points. The perimeter is closed with a concrete barrier.
- Collision: blocks and landmarks are solid boxes; roundabout islands are solid discs; roads are never obstacles. The kerb clamp and world limit are not used in this city.
- Quality: LOW/MEDIUM/HIGH control tree count, lamp spacing, shadows, fog distance, anisotropy and chunk load distance. Trees use instancing.
- `TestWorld`, `Ground`, `Buildings` and `StreetProps` were removed; the city replaces them as the Play target.

Known limitations: parked cars are not modelled (bays are painted only); there is no navigation system; the city edge is a closed barrier, so highway exits are reserved as data but not yet connected (Part 07).

## Part 05 — ROYAL CITY (second city)

Open ROYAL CITY with the developer parameter `?city=royal` (for example `http://localhost:4173/?city=royal`). KING CITY stays the default; the main menu is unchanged.

- **Shared city systems** now live in `src/world/cities/`: `CityPlan` (plan type, assembly, validation, highway exits), `BuiltCity` (the city world, chunks, collisions, disposal), roads, blocks, buildings, landmarks, environment, collisions and `PartBin`. Each city supplies only a `CityDefinition`: its plan, palette, building style and landmark styles.
- **KING CITY** data: `KingCity/CityLayout.ts`, `KingCity/KingCity.ts`.
- **ROYAL CITY** data: `RoyalCity/RoyalCityLayout.ts` (grid, sites, districts, spawn), `RoyalCity/RoyalCityBuildings.ts` (district rules and palettes), `RoyalCity/RoyalCityLandmarks.ts` (Royal Tower, Grand Shopping Mall, Royal City Stadium, The Royal Hotel, Royal Entertainment), `RoyalCity/RoyalCity.ts`.
- **Placement:** ROYAL CITY is centred at x = 1400, about 300 m east of KING CITY's edge (x = 600). Both cities stay separate and do not overlap.
- **Road exits:** every ROYAL CITY road crosses the boundary, so each one is an exit (28 points). `CityPlan.exits` lists them for the future highway link (Part 07). The boundary is closed with a barrier; no bridge is built.
- **Districts:** Royal Downtown (glass towers), Grand Shopping Quarter, Stadium Quarter, Cultural Quarter, Hotel Row, Port Works (industrial), Garden District and Westgate (residential), Opal Gardens, Outskirts.
- **Registry:** `src/world/cities/registry.ts` (`cityIdFromUrl`, `createCity`).
- **HUD:** the header under "KING X STREET" shows the active city name.

Limitations: curved roads are not built (the road model uses axis-aligned rectangles); assets are procedural, not GLB; no city-select menu entry; Royal City's park and petrol station reuse KING's builders; both cities use the shared fog and sky. Browser tests were run in headless software rendering at about 1–2 fps, so timing-based drive checks are approximate.

## World Map and minimap

- **World Map** (main menu or pause menu): a canvas map of the real world. It draws each city's actual roads (highway, avenue, street, plaza and lot surfaces), blocks, districts, landmark footprints, roundabouts, junctions and boundary exits, all from the city plans. Coordinates are metres: x east, z south. KING CITY is centred at (0, 0), ROYAL CITY at (1400, 0).
- Controls: drag to pan, wheel or pinch to zoom, +/− buttons, RESET MAP VIEW, CENTRE ON ME (while driving), tap a city to select it. Selecting a destination shows the route status.
- **Routes**: a route is shown only over an open link. KING and ROYAL are joined by a *planned* link (Part 07 bridge corridor), so the map reports ROUTE NOT AVAILABLE and draws a dashed reservation line, labelled NOT BUILT. No road or bridge is drawn for it.
- **CITY 3 and CITY 4** are reserved registry slots (dashed boundary, no roads). They are not built.
- **Rivers and water**: none exist in the 3D world, so none are drawn.
- **Minimap**: a live circle in the bottom-left of the driving screen. Each city's geometry is painted once into a bitmap when the city is built; each frame only moves that bitmap so the player is at the centre, and rotates the arrow to the vehicle's heading (north-up). It uses the interpolated vehicle pose, so it follows the car in real time. On touch screens it sits above the steering pad; on desktop the HUD meters move above it.
- Adding a city: give it a `CityPlan` and a registry entry (`src/world/cities/registry.ts`). Its map data is derived from the plan, so the World Map and minimap pick it up without changes to the map code. A bridge appears on the map only once its link is marked `open` and has a `path`.
- Files: registry `src/world/cities/registry.ts`; map data `src/world/map/mapModel.ts`; painter `src/ui/mapPaint.ts`; full map `src/ui/WorldMap.ts`; minimap `src/ui/Minimap.ts`.

## Part 06: METRO CITY and COASTAL CITY

Two more playable cities, built through the same plan, builder and validation systems as KING and ROYAL. KING and ROYAL are unchanged.

| City | Centre (m) | Bounds | Notes |
| --- | --- | --- | --- |
| KING CITY | (0, 0) | ±600 | unchanged |
| ROYAL CITY | (1400, 0) | x 900–1900, z ±500 | unchanged |
| METRO CITY | (−1400, 0) | x −1900…−900, z ±500 | 9×9 grid, Metro Expressway, Central Flyover, Sky Tower, Metro Mall |
| COASTAL CITY | (0, −1400) | x ±500, z −1900…−900 | sea on the north edge, Coast Highway, Point Light, Seabreeze Resort |

- Gaps: every pair of cities is at least 300 m apart. Each gap is a reserved corridor for the Part 07 bridge and highway system. No link is open, so no route uses them and no road is drawn across them.
- Water: COASTAL's sea is real 3D water (`WaterArea` in the plan) and is drawn on the World Map. It lies outside every city's bounds.
- Flyovers: `Flyover` in the plan is visual only. The deck sits 7 m up with pillars in park sites, and has no ramps. Cars pass beneath it. It is not a driveable road.
- Developer access: `?city=metro` and `?city=coastal`, as with `?city=royal`.
- Checks: `validateLayout` and `validateFlyovers` pass for all four cities. No city bounds overlap. Link exits exist. Map browser test `map4` passes (4 playable, selection works). Driving probes for METRO, COASTAL, KING and ROYAL: 0 console errors.
- Not yet done: a mobile (Android) pass on the new cities, and per-quality tuning of the new cities. Both are listed for later.

## Part 07: intercity highways and the connected world

All four cities are now one driveable world: one scene, one car, no loading screen between cities.

**Connections** (`src/world/roads/connectionPlan.ts`, the single source of truth). Each has a unique ID, start and finish coordinates, connected cities, type (highway), lanes (2 each way), width taper, shoulder, speed limit (120 km/h) and status (open).

| ID | From → To | Length | Width (half) |
| --- | --- | --- | --- |
| king-royal | KING east exit (600, 0) → ROYAL west exit (900, 0) | 300 m | 10 → 12 m |
| king-metro | KING west exit (−600, 0) → METRO east exit (−900, 0) | 300 m | 10 → 14 m |
| king-coastal | KING north exit (0, −600) → COASTAL south exit (0, −900) | 300 m | 10 → 14 m |
| metro-coastal | METRO north exit (−1400, −500) → COASTAL west exit (−500, −1540), 150 m bend at (−1400, −1540) | 1,876 m | 12 → 10 m |

- Each endpoint sits exactly on a real city exit and heads into the correct city. Each city's perimeter wall is cut at every connection, and the gap is sized to the barriers.
- Barriers: concrete, 0.85 m high, on both shoulders. Their colliders are axis-aligned boxes, so the car cannot leave the carriageway.
- Built per connection: asphalt, shoulders, edge lines, double yellow centre line, dashed lane dividers, lamps every 60 m, trees, speed-limit boards every 400 m, and gantry direction boards at each end.
- Validation (`validateConnections`) checks the endpoints, the headings, that no centreline enters a city, the curve radius (minimum 120 m), and the wall gaps.
- Nothing is faked: a connection exists only when it is listed, and only listed connections are drivable or shown as routes.

**World structure** (`src/world/cities/WorldSet.ts`). All four cities and all connections are built into one scene. Sky, lighting and the car are shared. Colliders and camera occluders are merged. A wide base ground sits under everything. Each city's ground margin is now 60 m, so neighbouring grounds do not overlap.

**Maps.** The World Map draws each open connection in the highway colour at its real width. A selected route turns green. The minimap bakes each city and each connection once, and draws whichever overlap the view. The HUD name follows the car: the city it is in, or the connection it is driving on.

**Developer access.** `?city=metro` and `?city=coastal` pick the spawn city. `?start=x,z,heading` places the car at a given position for testing.

**Tests.**
- Node drive, real `VehicleController` with merged colliders: KING → ROYAL, KING → METRO, KING → COASTAL and METRO → COASTAL all arrive, with no stall.
- Browser: starting on the KING–ROYAL expressway, the HUD shows "KING–ROYAL Expressway", the car moves forward on the road, and there are no console errors.
- World Map 36/36; four-city map 4/4 checks; mobile map and minimap 9/9; KING probe with 0 errors.

**Not built in Part 07**, with the reason:
- **Bridges and overpasses.** No water or road crossing exists on any corridor, so none are needed. The vehicle model is ground-level, so elevated decks would also need a height path. None is faked.
- **Ramps, merge lanes and separate highway entrances.** Connections meet city exits directly.
- **Hills, scenic viewpoints, rest areas and fuel stops on corridors.** Not built.
- **Streaming.** All four cities are built at start. Android load time and memory are not measured.

## Part 08: world streaming

The four cities and all connections still build once at start, as before. What changed is how much of that world is drawn, kept on the GPU, and updated each frame.

**Chunks** (`src/world/cities/PartBin.ts`, `src/world/streaming/`). Each 150 m city chunk is a streamable asset with an ID (`king:3:2`), world bounds, a state (`unloaded`, `loading`, `loaded`), an LOD tier (`near`, `mid`, `far`), and a CPU memory figure. About 211 chunks cover the four cities.

**Loading rules** (`streamPolicy.ts`, `WorldStreamer.ts`):
- A chunk loads when its nearest edge is within the fog distance. New chunks therefore appear fully fogged.
- Chunks ahead on the predicted path (6 s at current speed, up to 400 m) are loaded early.
- A chunk unloads only beyond fog distance + 80 m, and only after 2 s out of range. This stops repeated load and unload at a boundary.
- The chunk under the car, and anything within 160 m, is pinned and never unloaded.
- A city's ground, trees and landmarks are shown only within 1100 m of its bounds.

**Memory.** Unloading disposes the chunk's GPU buffers. The CPU copy is kept, so a reload does not rebuild the city. Materials and textures are shared by all four cities, created once per world, and never disposed by streaming.

**LOD.** Near: full detail and shadows. Mid: no shadow casting. Far: road paint and double-sided decoration hidden. Transitions use a 20 m hysteresis band.

**Never streamed:** collision boxes, the ground plane, the sea, the sky, the car, and the connection roads. Collision is therefore always ready, and the car cannot fall through an unloaded area.

**Loading note.** A small "LOADING AREA" pill at bottom centre appears only when chunks within 120 m and inside the ±50° view cone have not yet been drawn for 0.4 s. It is hidden on menus.

**Graphics presets.** Low, medium and high now set: streaming range (via fog distance), LOD distances, facade texture (64 / 128 / 128 px) and asphalt texture (128 / 256 / 256 px).

**Developer option:** `?stream=off` restores the previous visibility rule, for comparison only.

**Limits.** Connection roads are not chunked. Trees are instanced per city, not per chunk. CPU memory is not reduced by streaming: about 53–96 MB of geometry copies stay in RAM. Frame rate is not measured, since headless rendering runs at about 1 fps.

**Tests.** `stream.test.ts` in Node, 37/37: LOD hysteresis, preload, pinning, unload and reload, memory stable across 20 cycles, legacy mode, and the loading note. Browser checks: the road under the car was never unloaded in 40 samples, no console errors, and the World Map, four-city map, mobile map and connection drive all still pass.

## Part 09: AI traffic

**What is in place.** AI traffic runs on the existing road network, built from the city plans and intercity connections (`src/traffic/roadGraph.ts`, `worldGraph.ts`). The road graph has 5,016 lanes, 182 junctions (132 signalled), and 16 connection lanes. Checks: every lane has a successor, lane ends meet their successors exactly, connector lanes join the right outgoing lanes, and adjacent lanes run the same way.

- **Vehicles.** Eight categories (hatchback, sedan, SUV, luxury, pickup, delivery van, city bus, heavy truck), each with its own size, palette and speed factor. Each vehicle has a small random size variation. City mixes are in `trafficModel.ts`. Visuals are instanced meshes (`TrafficRenderer.ts`), with indicator and brake lamps.
- **Following.** Intelligent Driver Model (`idmAccel`) with per-category time headway and acceleration limits. Cars follow the player too, so they brake when the player blocks the lane.
- **Speed.** Cars plan ahead along the lanes they will travel. They slow gradually for curves and exits, with a curve limit from lateral acceleration (4.5 m/s²).
- **Signals.** Red/yellow/green with 14 s green, 3 s yellow and 1.5 s all-red by default (`DEFAULT_TIMING`). A car goes on yellow only if it can reach the line during the yellow. Once it has decided to go, it keeps that decision. Red stops cars unless they are already on the line.
- **Junctions.** Inside a junction, the car that entered first has right of way. A later car keeps a gap to any car within 10 m. Signalled junctions use phases, and unsignalled junctions also wait for a junction that is occupied.
- **Lane changes.** Only when the target lane is clear ahead and behind, with indicators, over 2.5 s. Cars keep the exit that belongs to the lane they are on.
- **Collisions.** Traffic cars are circles in `WorldColliders.dynamic`, refreshed each frame within 14 m of the player. The player's existing contact code pushes the player out. Traffic cars are never moved by contact, so nothing teleports.
- **Spawning.** Cars spawn in a ring 110–260 m from the player, only on loaded chunks, and never in the 55° cone ahead. They despawn when far away or when their chunk unloads, and never while in view. Cars that have been blocked for 45 s are removed when out of view.
- **Density and settings.** Settings gains Traffic On/Off and Density Low/Medium/High (caps 18/32/48). Low density is the default on low-end devices. Density is applied at once, without rebuilding the world.

**Tested (Node, real road graph).** `/tmp/kxunit` suites, run outside the repository. Graph checks: 13/13. Simulation at Medium density: 15/18 pass. Browser (headless Chromium, 1 fps): no console errors or warnings at Medium, Low and traffic-off; cars spawn and the traffic telemetry is exposed on `canvas.dataset.traffic`.

**Known open issues (not yet met).**
- Stuck cars: about 23% of removals at Medium (16 of 71) and about 30% at High are cars held for more than 45 s. They are removed out of view, but the target was under 10%.
- Braking: 99th percentile deceleration is 4.5–5.7 m/s², and about 2–3% of updates are above 3.5 m/s². Firm braking happens when a car must yield to a crossing car.
- Close passes: at High density the closest pair came to 1.75 m. The guard only checks the moving car, not the one it meets.
- Performance: the traffic update is about 0.05 ms per frame in the browser run. Frame time on Android and desktop hardware was not measured, since headless runs at about 1 fps.
- Not tested: real Android devices, long sessions for memory, and the first-person camera with traffic up close.
