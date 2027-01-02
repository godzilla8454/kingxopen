import * as THREE from 'three';
import { AmbientAudio } from '../audio/AmbientAudio';
import { CameraManager } from '../camera/CameraManager';
import { OrbitCamera } from '../camera/OrbitCamera';
import { DynamicResolution } from '../core/DynamicResolution';
import { FpsCounter } from '../core/FpsCounter';
import { RenderManager } from '../core/RenderManager';
import { InputManager } from '../input/InputManager';
import { TouchControls } from '../input/TouchControls';
import { InstallPrompt } from '../pwa/install';
import { CITY_ENTRIES, CITY_LINKS, cityIdFromUrl, createWorld, devStartFromUrl, type CityId } from '../world/cities/registry';
import { WorldMap, type PlayerFix } from '../ui/WorldMap';
import { Minimap } from '../ui/Minimap';
import type { CityWorld } from '../world/cities/CityTypes';
import { detectDevice, isMobileDevice } from '../settings/device';
import { cameraFarFor, QUALITY_PRESETS, type QualityPreset } from '../settings/QualityPresets';
import { SettingsStore, type GameSettings } from '../settings/SettingsStore';
import { Hud } from '../ui/Hud';
import { StreamIndicator } from '../ui/StreamIndicator';
import { MainMenu } from '../ui/MainMenu';
import { PauseMenu } from '../ui/PauseMenu';
import { SettingsPanel } from '../ui/SettingsPanel';
import { showToast } from '../ui/Toast';
import { VehicleController, type VehicleSnapshot } from '../vehicle/VehicleController';

/**
 * Screens: menu → playing ⇄ paused. Settings can be opened from the menu or
 * from the pause overlay and returns to whichever screen opened it.
 */
export type GameState = 'menu' | 'playing' | 'paused' | 'settings' | 'map';

const WORLD_SEED = 20260101;

/**
 * Top-level orchestrator. Owns the renderer, the scene, the cameras, input, UI,
 * the vehicle controller and the frame loop. Systems are updated from `frame()`
 * in a fixed order: input → physics → vehicle visuals → camera → world → render.
 */
export class Game {
  private readonly store: SettingsStore;
  private readonly render: RenderManager;
  private readonly scene = new THREE.Scene();
  private readonly orbit: OrbitCamera;
  private readonly cameras: CameraManager;
  private readonly input: InputManager;
  private readonly touch: TouchControls;
  private readonly fps = new FpsCounter();
  private readonly dynamicRes: DynamicResolution;
  private readonly audio = new AmbientAudio();
  private readonly install = new InstallPrompt();
  private readonly hud: Hud;
  private readonly streamIndicator: StreamIndicator;
  private readonly menu: MainMenu;
  private readonly pause: PauseMenu;
  private readonly settingsPanel: SettingsPanel;
  private readonly uiRoot: HTMLElement;

  private world: CityWorld | null = null;
  /** Last city name shown in the HUD, so the HUD is only updated when the car changes area. */
  private hudName = '';
  /** City chosen by the `?city=` parameter (developer access). KING CITY by default. */
  private readonly cityId: CityId = cityIdFromUrl(location.search);
  private controller: VehicleController | null = null;
  private builtQuality: QualityPreset | null = null;
  private quality: QualityPreset;
  private state: GameState = 'menu';
  private settingsReturn: 'menu' | 'pause' = 'menu';
  private mapReturn: 'menu' | 'pause' = 'menu';
  private readonly worldMap: WorldMap;
  private readonly minimap: Minimap;
  private running = false;
  private lastTime = 0;
  private frameIndex = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const uiRoot = document.getElementById('ui');
    if (!uiRoot) throw new Error('Missing #ui container');
    this.uiRoot = uiRoot;

    this.store = new SettingsStore();
    this.quality = QUALITY_PRESETS[this.store.get().quality];
    this.render = new RenderManager(canvas, !isMobileDevice());
    const aspect = window.innerWidth / window.innerHeight;
    this.orbit = new OrbitCamera(aspect, cameraFarFor(this.quality));
    this.cameras = new CameraManager(aspect, cameraFarFor(this.quality), this.store.get());

    this.input = new InputManager(canvas, {
      onPause: () => this.onEscape(),
      onFullscreen: () => void this.toggleFullscreen(),
      onCamera: () => this.toggleCamera(),
      onOrbit: (dx, dy) => this.onLook(dx, dy),
      onZoom: (dy) => this.onZoomWheel(dy),
    });

    this.dynamicRes = new DynamicResolution((s) => this.render.setDynamicScale(s));

    this.hud = new Hud({ onPause: () => this.pauseGame(), onCamera: () => this.toggleCamera() });
    this.streamIndicator = new StreamIndicator(document.body);
    this.touch = new TouchControls(this.input);
    this.menu = new MainMenu({
      onPlay: () => this.play(),
      onSettings: () => this.openSettings('menu'),
      onWorldMap: () => this.openWorldMap('menu'),
      onExit: () => this.exit(),
      onInstall: () => void this.install.prompt(),
    });
    this.pause = new PauseMenu({
      onResume: () => this.resume(),
      onSettings: () => this.openSettings('pause'),
      onWorldMap: () => this.openWorldMap('pause'),
      onMainMenu: () => this.toMainMenu(),
    });
    this.worldMap = new WorldMap({
      onBack: () => this.closeWorldMap(),
      loadedCity: () => this.cityId,
      player: () => this.playerSnapshot(),
    });
    this.settingsPanel = new SettingsPanel(this.store, {
      onBack: () => this.closeSettings(),
      onToggleFullscreen: () => void this.toggleFullscreen(),
    });

    this.minimap = new Minimap();
    this.uiRoot.append(
      this.hud.root,
      this.minimap.root,
      this.touch.root,
      this.menu.root,
      this.pause.root,
      this.settingsPanel.root,
      this.worldMap.root,
    );

    this.install.onChange((can) => this.menu.setInstallAvailable(can));
    this.menu.setInstallAvailable(this.install.canInstall);
    this.store.subscribe((s) => this.applySettings(s));
    this.bindGlobalEvents();
  }

  start(): void {
    this.applySettings(this.store.get());
    this.syncScreens();
    this.running = true;
    requestAnimationFrame(this.frame);
    document.getElementById('loading')?.classList.add('done');
    this.canvas.dataset.ready = 'true';
  }

  // ---------------------------------------------------------------- state ---

  private play(): void {
    this.audio.unlock();
    this.state = 'playing';
    this.cameras.begin(this.store.get().defaultCamera);
    this.hud.setCamera(this.cameras.currentMode);
    this.syncScreens();
  }

  /** C key and HUD button. Only while driving; the menu and settings have no camera switch. */
  private toggleCamera(): void {
    if (this.state !== 'playing') return;
    this.cameras.toggle();
    this.hud.setCamera(this.cameras.currentMode);
  }

  private onLook(dx: number, dy: number): void {
    if (this.state === 'map') return; // the map handles its own pointer input
    if (this.state === 'menu' || this.state === 'settings') this.orbit.drag(dx, dy);
    else this.cameras.drag(dx, dy);
  }

  private onZoomWheel(dy: number): void {
    if (this.state === 'map') return;
    if (this.state === 'menu' || this.state === 'settings') this.orbit.zoom(dy);
    else this.cameras.zoom(dy);
  }

  private pauseGame(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.syncScreens();
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.syncScreens();
  }

  private toMainMenu(): void {
    this.state = 'menu';
    this.syncScreens();
  }

  private openWorldMap(from: 'menu' | 'pause'): void {
    this.mapReturn = from;
    this.state = 'map';
    this.syncScreens();
  }

  private closeWorldMap(): void {
    this.state = this.mapReturn === 'pause' ? 'paused' : 'menu';
    this.syncScreens();
  }

  /** Player position for the map. Null until a vehicle exists. */
  /** Interpolated pose for the map (same source as the camera and the minimap). */
  private playerSnapshot(): PlayerFix | null {
    const c = this.controller;
    if (!c) return null;
    return {
      x: c.pose.x,
      z: c.pose.z,
      heading: c.pose.heading,
      active: this.state === 'playing' || this.state === 'paused',
    };
  }

  private openSettings(from: 'menu' | 'pause'): void {
    this.settingsReturn = from;
    this.state = 'settings';
    this.syncScreens();
  }

  private closeSettings(): void {
    this.state = this.settingsReturn === 'pause' ? 'paused' : 'menu';
    this.syncScreens();
  }

  private onEscape(): void {
    switch (this.state) {
      case 'playing':
        this.pauseGame();
        break;
      case 'paused':
        this.resume();
        break;
      case 'settings':
        this.closeSettings();
        break;
      case 'map':
        this.closeWorldMap();
        break;
      default:
        break; // menu: nothing to go back to
    }
  }

  /** Single place that maps `state` to visible UI and audio. */
  private syncScreens(): void {
    const s = this.state;
    const driving = s === 'playing' || s === 'paused';

    if (s === 'menu') this.menu.show();
    else this.menu.hide();

    if (s === 'settings') this.settingsPanel.show();
    else this.settingsPanel.hide();

    if (s === 'paused') this.pause.show();
    else this.pause.hide();

    if (s === 'map') this.worldMap.show();
    else this.worldMap.hide();

    // The minimap belongs to the driving screen only (hidden while paused or on the map).
    if (s === 'playing') this.minimap.show();
    else this.minimap.hide();

    if (driving) this.hud.show();
    else this.hud.hide();

    this.touch.setVisible(s === 'playing' && detectDevice().touch);
    this.audio.setActive(s === 'playing');
  }

  /** Camera the renderer uses for the current screen. */
  private activeCamera(): THREE.PerspectiveCamera {
    return this.state === 'menu' || this.state === 'settings' || this.state === 'map' ? this.orbit.camera : this.cameras.camera;
  }

  // ------------------------------------------------------------- settings ---

  private applySettings(s: GameSettings): void {
    const q = QUALITY_PRESETS[s.quality];
    const qualityChanged = this.builtQuality?.id !== q.id;
    this.quality = q;

    this.render.applyQuality(q, s.resolutionScale);
    this.dynamicRes.setEnabled(s.adaptiveResolution);
    this.render.setDynamicScale(this.dynamicRes.value);
    this.orbit.setFar(cameraFarFor(q));
    this.cameras.setFar(cameraFarFor(q));
    this.cameras.setSettings(s);
    this.hud.setFpsVisible(s.showFps);
    this.audio.setVolume(s.volume);
    this.world?.setTraffic?.(s.trafficEnabled, s.trafficDensity);

    if (qualityChanged) this.buildWorld();
  }

  private buildWorld(): void {
    const t0 = performance.now();
    // Keep the car where it is when the world is rebuilt for a quality change.
    const snapshot: VehicleSnapshot | null = this.controller ? this.controller.snapshot() : null;
    if (this.world) this.world.dispose();
    this.world = createWorld(this.cityId, {
      scene: this.scene,
      renderer: this.render.renderer,
      quality: this.quality,
      seed: WORLD_SEED,
      streamingOff: new URLSearchParams(location.search).get('stream') === 'off',
    });
    this.hudName = '';
    this.minimap.setWorld(CITY_ENTRIES, CITY_LINKS);
    this.controller = new VehicleController(this.world.colliders, devStartFromUrl(location.search) ?? this.world.spawn);
    if (snapshot) this.controller.restore(snapshot);
    this.cameras.setOccluders(this.world.occluders);
    const ts = this.store.get();
    this.world.setTraffic?.(ts.trafficEnabled, ts.trafficDensity);
    this.builtQuality = this.quality;
    console.info(
      `[KX] world built in ${Math.round(performance.now() - t0)} ms · quality ${this.quality.label} · ${this.world.resourceCount} GPU resources`,
    );
  }

  // ---------------------------------------------------------- fullscreen ---

  private async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      showToast('Fullscreen is not available in this browser.');
    }
  }

  private exit(): void {
    window.close();
    window.setTimeout(() => showToast('Close this browser tab to exit KING X STREET.'), 300);
  }

  // ------------------------------------------------------------ events ----

  private bindGlobalEvents(): void {
    window.addEventListener('resize', () => {
      this.render.resize();
      const aspect = window.innerWidth / window.innerHeight;
      this.orbit.setAspect(aspect);
      this.cameras.setAspect(aspect);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pauseGame();
    });

    document.addEventListener('fullscreenchange', () => {
      this.settingsPanel.refreshFullscreen();
      this.render.resize();
    });

    // Unlock audio on the first real gesture and play a click for every button press.
    document.addEventListener(
      'pointerdown',
      (e) => {
        this.audio.unlock();
        if (e.target instanceof Element && e.target.closest('button')) this.audio.click();
      },
      { capture: true },
    );

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.running = false;
      showToast('Graphics were reset by the system. Reloading…', 2000);
      window.setTimeout(() => window.location.reload(), 2000);
    });
  }

  // -------------------------------------------------------------- loop ----

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    requestAnimationFrame(this.frame);

    const dt = this.lastTime ? Math.min((now - this.lastTime) / 1000, 0.1) : 0;
    this.lastTime = now;
    this.frameIndex++;

    // Paused: keep the scene visible but render at ~30 fps to save battery.
    if (this.state === 'paused' && this.frameIndex % 2 === 0) return;

    this.input.poll();
    const input = this.input.state;
    const controller = this.controller;
    const world = this.world;
    const driving = this.state === 'playing' || this.state === 'paused';

    if (controller && this.state === 'playing') {
      if (input.reset) {
        controller.reset();
        this.cameras.snap(); // place the view at once; no sweep across the road
      }
      controller.update(dt, input);
    }

    if (controller && world) {
      world.vehicle.sync(controller.pose, dt, controller.isBraking);
      if (this.state === 'playing') this.minimap.update(controller.pose);
      // Cabin interior only when driving from the driver's seat (not on the menu turntable).
      world.vehicle.setCockpitVisible(driving && this.cameras.currentMode === 'first');
      if (driving) {
        this.cameras.update(dt, controller.pose, world.vehicle);
      } else {
        this.orbit.target.set(controller.pose.x, 0.8, controller.pose.z);
        this.orbit.update(dt, 'menu');
      }
      const ph = controller.physics;
      world.update(this.activeCamera().position, world.vehicle.root.position, {
        x: ph.x,
        z: ph.z,
        heading: ph.heading,
        speed: ph.speed,
        dt,
      });
      this.streamIndicator.set(driving && (world.streamStats?.().indicator ?? false));
      // HUD name follows the car: the city it is in, or the connection it is driving on.
      if (world.name !== this.hudName) {
        this.hudName = world.name;
        this.hud.setCityName(world.name);
      }
    }

    if (this.state === 'playing') {
      this.hud.setInputs(input);
      if (controller) {
        const kmh = controller.physics.planarSpeed * 3.6;
        this.hud.setDriving(kmh, controller.gear(input));
      }
    }

    this.render.render(this.scene, this.activeCamera());

    const snap = this.fps.tick(now, this.render.renderer);
    if (snap) {
      this.hud.setPerf(snap, this.quality.label, Math.round(this.render.renderScale * 100));
      this.dynamicRes.update(snap.windowSec, snap.frameMs);
      this.publishTelemetry();
    }
  };

  /** Low-rate vehicle state on the canvas (for tests and debugging). Not shown to players. */
  private publishTelemetry(): void {
    const c = this.controller;
    if (!c || !this.world) return;
    const p = c.physics;
    this.canvas.dataset.car = JSON.stringify({
      x: +p.x.toFixed(2),
      z: +p.z.toFixed(2),
      heading: +p.heading.toFixed(3),
      speed: +p.speed.toFixed(2),
      lateral: +p.lateral.toFixed(2),
      steer: +p.steer.toFixed(3),
      spin: +this.world.vehicle.wheelSpin.toFixed(2),
      state: this.state,
      camera: this.cameras.currentMode,
      camPos: this.cameras.camera.position.toArray().map((v) => +v.toFixed(2)),
      camBlend: this.cameras.transitioning,
    });
    // Streaming and GPU counters, for tests and the performance report. Not shown to players.
    const tr = this.world.trafficStats?.();
    if (tr) {
      this.canvas.dataset.traffic = JSON.stringify({
        enabled: tr.enabled,
        density: tr.density,
        active: tr.active,
        cap: tr.cap,
        byCategory: tr.byCategory,
        byOwner: tr.byOwner,
        spawned: tr.spawned,
        despawned: tr.despawned,
        stuckDespawned: tr.stuckDespawned,
        laneChanges: tr.laneChanges,
        signalStops: tr.signalStops,
        yields: tr.yields,
        uturns: tr.uturns,
        integrations: tr.integrations,
        updateMs: +tr.updateMs.toFixed(3),
      });
    }
    const st = this.world.streamStats?.();
    if (st) {
      const info = this.render.renderer.info;
      this.canvas.dataset.stream = JSON.stringify({
        ...st,
        gl: {
          geometries: info.memory.geometries,
          textures: info.memory.textures,
          calls: info.render.calls,
          triangles: info.render.triangles,
        },
      });
    }
  }
}
