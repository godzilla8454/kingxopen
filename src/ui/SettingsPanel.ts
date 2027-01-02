import type { TrafficDensity } from '../traffic/trafficModel';
import { DENSITY_LABEL } from '../traffic/trafficModel';
import { CAMERA_LIMITS, type CameraMode, type CameraSettings } from '../camera/CameraSettings';
import { detectDevice } from '../settings/device';
import { QUALITY_PRESETS, type QualityId } from '../settings/QualityPresets';
import {
  RESOLUTION_SCALE_MAX,
  RESOLUTION_SCALE_MIN,
  type GameSettings,
  type SettingsStore,
} from '../settings/SettingsStore';
import { el, setShown } from './dom';

export interface SettingsCallbacks {
  onBack(): void;
  onToggleFullscreen(): void;
}

type CamSliderKey = Exclude<keyof CameraSettings, 'defaultCamera'>;

interface CamSlider {
  key: CamSliderKey;
  input: HTMLInputElement;
  value: HTMLElement;
  format: (v: number) => string;
}

const QUALITY_HINTS: Record<QualityId, string> = {
  low: 'Best for 4–6 GB phones. No shadows, short draw distance.',
  medium: 'Balanced. Soft shadows, medium city density.',
  high: 'Desktop GPUs. 2K shadows, dense city, longest view.',
};

/** Settings screen. Every control writes to SettingsStore, which applies it live. */
export class SettingsPanel {
  readonly root: HTMLElement;
  private readonly qualityButtons = new Map<QualityId, HTMLButtonElement>();
  private readonly resInput: HTMLInputElement;
  private readonly resValue: HTMLElement;
  private readonly volInput: HTMLInputElement;
  private readonly volValue: HTMLElement;
  private readonly fpsButton: HTMLButtonElement;
  private readonly adaptiveButton: HTMLButtonElement;
  private readonly trafficButton: HTMLButtonElement;
  private readonly trafficDensityButtons = new Map<TrafficDensity, HTMLButtonElement>();
  private readonly fullscreenButton: HTMLButtonElement;
  private readonly qualityHint: HTMLElement;
  private readonly camButtons = new Map<CameraMode, HTMLButtonElement>();
  private readonly camSliders: CamSlider[] = [];

  constructor(private readonly store: SettingsStore, cb: SettingsCallbacks) {
    const device = detectDevice();

    const qualityRow = el(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': 'Graphics quality' },
      ...(Object.keys(QUALITY_PRESETS) as QualityId[]).map((id) => {
        const btn = el('button', {
          class: 'seg-btn',
          type: 'button',
          'aria-pressed': 'false',
          text: QUALITY_PRESETS[id].label,
          onclick: () => this.store.update({ quality: id }),
        });
        this.qualityButtons.set(id, btn);
        return btn;
      }),
    );
    this.qualityHint = el('p', { class: 'hint' });

    this.resInput = el('input', {
      type: 'range',
      min: Math.round(RESOLUTION_SCALE_MIN * 100),
      max: Math.round(RESOLUTION_SCALE_MAX * 100),
      step: 5,
      'aria-label': 'Resolution scale',
      oninput: (e: Event) => this.store.update({ resolutionScale: Number((e.target as HTMLInputElement).value) / 100 }),
    });
    this.resValue = el('span', { class: 'value' });

    this.volInput = el('input', {
      type: 'range',
      min: 0,
      max: 100,
      step: 1,
      'aria-label': 'Volume',
      oninput: (e: Event) => this.store.update({ volume: Number((e.target as HTMLInputElement).value) / 100 }),
    });
    this.volValue = el('span', { class: 'value' });

    this.fpsButton = el('button', {
      class: 'toggle',
      type: 'button',
      'aria-pressed': 'false',
      onclick: () => this.store.update({ showFps: !this.store.get().showFps }),
    });
    this.adaptiveButton = el('button', {
      class: 'toggle',
      type: 'button',
      'aria-pressed': 'false',
      onclick: () => this.store.update({ adaptiveResolution: !this.store.get().adaptiveResolution }),
    });
    this.trafficButton = el('button', {
      class: 'toggle',
      type: 'button',
      'aria-pressed': 'false',
      onclick: () => this.store.update({ trafficEnabled: !this.store.get().trafficEnabled }),
    });
    const trafficDensityRow = el(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': 'Traffic density' },
      ...(['low', 'medium', 'high'] as TrafficDensity[]).map((d) => {
        const btn = el('button', {
          class: 'seg-btn',
          type: 'button',
          'aria-pressed': 'false',
          text: DENSITY_LABEL[d],
          onclick: () => this.store.update({ trafficDensity: d }),
        });
        this.trafficDensityButtons.set(d, btn);
        return btn;
      }),
    );
    const camModeRow = el(
      'div',
      { class: 'segmented', role: 'group', 'aria-label': 'Default camera' },
      ...(['third', 'first'] as CameraMode[]).map((mode) => {
        const btn = el('button', {
          class: 'seg-btn',
          type: 'button',
          'aria-pressed': 'false',
          text: mode === 'third' ? 'THIRD-PERSON' : 'FIRST-PERSON',
          onclick: () => this.store.update({ defaultCamera: mode }),
        });
        this.camButtons.set(mode, btn);
        return btn;
      }),
    );

    this.fullscreenButton = el('button', { class: 'menu-btn small', type: 'button', onclick: cb.onToggleFullscreen },
      el('span', { class: 'menu-btn-label', text: 'FULLSCREEN' }));

    const memory = device.memoryGB !== null ? `${device.memoryGB} GB (reported)` : 'unknown';
    const deviceLine = `Device: ${device.mobile ? 'mobile' : 'desktop'} · memory ${memory} · default quality ${
      QUALITY_PRESETS[this.store.get().quality].label
    }`;

    this.root = el(
      'section',
      { class: 'screen settings hidden', id: 'settings', 'aria-label': 'Settings' },
      el(
        'div',
        { class: 'panel' },
        el('h2', { class: 'panel-title', text: 'SETTINGS' }),
        el(
          'div',
          { class: 'setting-group' },
          el('div', { class: 'setting-label', text: 'GRAPHICS QUALITY' }),
          qualityRow,
          this.qualityHint,
        ),
        el(
          'div',
          { class: 'setting-group' },
          el('div', { class: 'setting-label' }, 'RESOLUTION SCALE ', this.resValue),
          this.resInput,
        ),
        el(
          'div',
          { class: 'setting-group' },
          el('div', { class: 'setting-label' }, 'VOLUME ', this.volValue),
          this.volInput,
        ),
        el(
          'div',
          { class: 'setting-group camera-settings' },
          el('div', { class: 'setting-label', text: 'CAMERA' }),
          el('p', { class: 'hint', text: 'Press C while driving to switch views. Starts in the default view on PLAY.' }),
          camModeRow,
          this.camSlider('cameraDistance', 'FOLLOW DISTANCE', (v) => `${v.toFixed(1)} m`),
          this.camSlider('cameraHeight', 'CAMERA HEIGHT', (v) => `${v.toFixed(1)} m`),
          this.camSlider('cameraSmoothness', 'FOLLOW SMOOTHNESS', (v) => `${v}`),
          this.camSlider('cameraSensitivity', 'ROTATION SENSITIVITY', (v) => `${Math.round(v * 100)}%`),
        ),
        el(
          'div',
          { class: 'setting-row' },
          el('div', { class: 'setting-label', text: 'FPS COUNTER' }),
          this.fpsButton,
        ),
        el(
          'div',
          { class: 'setting-row' },
          el('div', { class: 'setting-label', text: 'ADAPTIVE RESOLUTION' }),
          this.adaptiveButton,
        ),
        el(
          'div',
          { class: 'setting-group' },
          el('div', { class: 'setting-row' }, el('div', { class: 'setting-label', text: 'AI TRAFFIC' }), this.trafficButton),
          el('div', { class: 'setting-label', text: 'TRAFFIC DENSITY' }),
          trafficDensityRow,
          el('p', { class: 'hint', text: 'Cars, vans, buses and trucks on the roads. Lower density is lighter on slower devices.' }),
        ),
        el(
          'div',
          { class: 'setting-row' },
          el('div', { class: 'setting-label', text: 'DISPLAY' }),
          this.fullscreenButton,
        ),
        el('p', { class: 'hint', text: deviceLine }),
        el(
          'div',
          { class: 'panel-actions' },
          el('button', {
            class: 'menu-btn small',
            type: 'button',
            onclick: () => this.store.reset(),
          }, el('span', { class: 'menu-btn-label', text: 'RESET DEFAULTS' })),
          el('button', {
            class: 'menu-btn primary small',
            type: 'button',
            onclick: cb.onBack,
          }, el('span', { class: 'menu-btn-label', text: 'BACK' })),
        ),
      ),
    );

    this.store.subscribe((s) => this.sync(s));
    this.sync(this.store.get());
  }

  /** Slider row for one camera setting. Ranges and steps come from CAMERA_LIMITS. */
  private camSlider(key: CamSliderKey, label: string, format: (v: number) => string): HTMLElement {
    const lim = CAMERA_LIMITS[key === 'cameraDistance' ? 'distance' : key === 'cameraHeight' ? 'height' : key === 'cameraSmoothness' ? 'smoothness' : 'sensitivity'];
    const value = el('span', { class: 'value' });
    const input = el('input', {
      type: 'range',
      min: lim.min,
      max: lim.max,
      step: lim.step,
      'aria-label': label.toLowerCase(),
      oninput: (e: Event) => this.store.update({ [key]: Number((e.target as HTMLInputElement).value) } as Partial<GameSettings>),
    });
    this.camSliders.push({ key, input, value, format });
    return el('div', { class: 'setting-group' }, el('div', { class: 'setting-label' }, `${label} `, value), input);
  }

  /** Reflects the current settings in every control. */
  sync(s: GameSettings): void {
    for (const [mode, btn] of this.camButtons) {
      const active = mode === s.defaultCamera;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    for (const c of this.camSliders) {
      const v = s[c.key];
      c.input.value = String(v);
      c.value.textContent = c.format(v);
    }

    for (const [id, btn] of this.qualityButtons) {
      const active = id === s.quality;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    this.qualityHint.textContent = QUALITY_HINTS[s.quality];

    const res = Math.round(s.resolutionScale * 100);
    this.resInput.value = String(res);
    this.resValue.textContent = `${res}%`;

    const vol = Math.round(s.volume * 100);
    this.volInput.value = String(vol);
    this.volValue.textContent = `${vol}%`;

    this.fpsButton.textContent = s.showFps ? 'ON' : 'OFF';
    this.fpsButton.setAttribute('aria-pressed', String(s.showFps));
    this.trafficButton.textContent = s.trafficEnabled ? 'ON' : 'OFF';
    this.trafficButton.setAttribute('aria-pressed', String(s.trafficEnabled));
    for (const [d, btn] of this.trafficDensityButtons) {
      const active = d === s.trafficDensity;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    this.adaptiveButton.textContent = s.adaptiveResolution ? 'ON' : 'OFF';
    this.adaptiveButton.setAttribute('aria-pressed', String(s.adaptiveResolution));
  }

  refreshFullscreen(): void {
    const label = document.fullscreenElement ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
    const span = this.fullscreenButton.querySelector('.menu-btn-label');
    if (span) span.textContent = label;
  }

  show(): void {
    setShown(this.root, true);
    this.refreshFullscreen();
  }

  hide(): void {
    setShown(this.root, false);
  }
}
