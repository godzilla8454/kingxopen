import * as THREE from 'three';
import { OrbitCamera } from '../camera/OrbitCamera';
import { AmbientAudio } from '../audio/AmbientAudio';
import { DynamicResolution } from '../core/DynamicResolution';
import { FpsCounter } from '../core/FpsCounter';
import { RenderManager } from '../core/RenderManager';
import { InputManager } from '../input/InputManager';
import { TouchControls } from '../input/TouchControls';
import { InstallPrompt } from '../pwa/install';
import { TestWorld } from '../scene/TestWorld';
import { detectDevice, isMobileDevice } from '../settings/device';
import { cameraFarFor, QUALITY_PRESETS, type QualityPreset } from '../settings/QualityPresets';
import { SettingsStore, type GameSettings } from '../settings/SettingsStore';
import { Hud } from '../ui/Hud';
import { MainMenu } from '../ui/MainMenu';
import { PauseMenu } from '../ui/PauseMenu';
import { SettingsPanel } from '../ui/SettingsPanel';
import { showToast } from '../ui/Toast';

/**
 * Screens: menu → playing ⇄ paused. Settings can be opened from the menu or
 * from the pause overlay and returns to whichever screen opened it.
 */
export type GameState = 'menu' | 'playing' | 'paused' | 'settings';

const WORLD_SEED = 20260101;

/**
 * Top-level orchestrator. Owns the renderer, the scene, the camera, input, UI
 * and the frame loop. Future parts add systems here (or as siblings) rather
 * than rewriting the loop.
 */
export class Game {
  private readonly store: SettingsStore;
  private readonly render: RenderManager;
  private readonly scene = new THREE.Scene();
  private readonly camera: OrbitCamera;
  private readonly input: InputManager;
  private readonly touch: TouchControls;
  private readonly fps = new FpsCounter();
  private readonly dynamicRes: DynamicResolution;
  private readonly audio = new AmbientAudio();
  private readonly install = new InstallPrompt();
  private readonly hud: Hud;
  private readonly menu: MainMenu;
  private readonly pause: PauseMenu;
  private readonly settingsPanel: SettingsPanel;
  private readonly uiRoot: HTMLElement;

  private world: TestWorld | null = null;
  private builtQuality: QualityPreset | null = null;
  private quality: QualityPreset;
  private state: GameState = 'menu';
  private settingsReturn: 'menu' | 'pause' = 'menu';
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
    this.camera = new OrbitCamera(window.innerWidth / window.innerHeight, cameraFarFor(this.quality));

    this.input = new InputManager(canvas, {
      onPause: () => this.onEscape(),
      onFullscreen: () => void this.toggleFullscreen(),
      onOrbit: (dx, dy) => this.camera.drag(dx, dy),
      onZoom: (dy) => this.camera.zoom(dy),
    });

    this.dynamicRes = new DynamicResolution((s) => this.render.setDynamicScale(s));

    this.hud = new Hud({ onPause: () => this.pauseGame() });
    this.touch = new TouchControls(this.input);
    this.menu = new MainMenu({
      onPlay: () => this.play(),
      onSettings: () => this.openSettings('menu'),
      onExit: () => this.exit(),
      onInstall: () => void this.install.prompt(),
    });
    this.pause = new PauseMenu({
      onResume: () => this.resume(),
      onSettings: () => this.openSettings('pause'),
      onMainMenu: () => this.toMainMenu(),
    });
    this.settingsPanel = new SettingsPanel(this.store, {
      onBack: () => this.closeSettings(),
      onToggleFullscreen: () => void this.toggleFullscreen(),
    });

    this.uiRoot.append(
      this.hud.root,
      this.touch.root,
      this.menu.root,
      this.pause.root,
      this.settingsPanel.root,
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
    this.syncScreens();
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

    if (driving) this.hud.show();
    else this.hud.hide();

    this.touch.setVisible(s === 'playing' && detectDevice().touch);
    this.audio.setActive(s === 'playing');
  }

  // ------------------------------------------------------------- settings ---

  private applySettings(s: GameSettings): void {
    const q = QUALITY_PRESETS[s.quality];
    const qualityChanged = this.builtQuality?.id !== q.id;
    this.quality = q;

    this.render.applyQuality(q, s.resolutionScale);
    this.dynamicRes.setEnabled(s.adaptiveResolution);
    this.render.setDynamicScale(this.dynamicRes.value);
    this.camera.setFar(cameraFarFor(q));
    this.hud.setFpsVisible(s.showFps);
    this.audio.setVolume(s.volume);

    if (qualityChanged) this.buildWorld();
  }

  private buildWorld(): void {
    const t0 = performance.now();
    if (this.world) this.world.dispose();
    this.world = new TestWorld({
      scene: this.scene,
      renderer: this.render.renderer,
      quality: this.quality,
      seed: WORLD_SEED,
    });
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
      this.camera.setAspect(window.innerWidth / window.innerHeight);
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
    const mode = this.state === 'menu' || this.state === 'settings' ? 'menu' : 'follow';
    if (this.world) this.camera.target.copy(this.world.vehicle.root.position);
    this.camera.update(dt, mode);
    this.world?.update(this.camera.camera.position);

    if (this.state === 'playing') this.hud.setInputs(this.input.state);

    this.render.render(this.scene, this.camera.camera);

    const snap = this.fps.tick(now, this.render.renderer);
    if (snap) {
      this.hud.setPerf(snap, this.quality.label, Math.round(this.render.renderScale * 100));
      this.dynamicRes.update(snap.windowSec, snap.frameMs);
    }
  };
}
