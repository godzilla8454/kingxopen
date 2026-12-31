import type { PerfSnapshot } from '../core/FpsCounter';
import type { InputState } from '../input/InputManager';
import { el, setShown } from './dom';

export interface HudCallbacks {
  onPause(): void;
}

type PerfKey = 'fps' | 'low' | 'frame' | 'draws' | 'tris' | 'geo' | 'tex' | 'quality';

/** In-game overlay: FPS/perf panel, input meters, pause button and control hints. */
export class Hud {
  readonly root: HTMLElement;
  private readonly fpsPanel: HTMLElement;
  private readonly perf = {} as Record<PerfKey, HTMLElement>;
  private readonly fillLeft: HTMLElement;
  private readonly fillRight: HTMLElement;
  private readonly fillGas: HTMLElement;
  private readonly fillBrake: HTMLElement;
  private readonly chipSpace: HTMLElement;
  private lastInputKey = '';

  constructor(cb: HudCallbacks) {
    const row = (key: PerfKey, label: string): HTMLElement => {
      const value = el('span', { class: 'v', text: '—' });
      this.perf[key] = value;
      return el('div', { class: 'perf-row' }, el('span', { class: 'k', text: label }), value);
    };

    this.fpsPanel = el(
      'div',
      { class: 'hud-fps', 'aria-label': 'Performance' },
      el('div', { class: 'perf-title', text: 'PERFORMANCE' }),
      row('fps', 'FPS'),
      row('low', '1% LOW'),
      row('frame', 'FRAME MS'),
      row('draws', 'DRAW CALLS'),
      row('tris', 'TRIANGLES'),
      row('geo', 'GEOMETRIES'),
      row('tex', 'TEXTURES'),
      row('quality', 'QUALITY'),
    );

    const meter = (label: string, fill: HTMLElement, bidir = false): HTMLElement =>
      el('div', { class: 'meter' }, el('span', { class: 'meter-label', text: label }),
        el('div', { class: `bar${bidir ? ' bidir' : ''}` }, fill));

    this.fillLeft = el('i', { class: 'fill fill-left' });
    this.fillRight = el('i', { class: 'fill fill-right' });
    this.fillGas = el('i', { class: 'fill' });
    this.fillBrake = el('i', { class: 'fill brake' });
    this.chipSpace = el('span', { class: 'chip', text: 'SPACE' });

    this.root = el(
      'div',
      { class: 'hud hidden', 'aria-label': 'Heads-up display' },
      this.fpsPanel,
      el('div', { class: 'hud-title' }, 'KING X STREET', el('span', { text: 'TEST TRACK' })),
      el(
        'button',
        { class: 'hud-pause', type: 'button', 'aria-label': 'Pause', onclick: cb.onPause },
        '❚❚',
      ),
      el(
        'div',
        { class: 'hud-meters' },
        meter('STEER', this.fillLeft, true),
        meter('GAS', this.fillGas),
        meter('BRAKE', this.fillBrake),
        el('div', { class: 'meter' }, el('span', { class: 'meter-label', text: 'HAND' }), this.chipSpace),
        el('p', { class: 'note', text: 'Input preview — vehicle physics arrive in Part 02' }),
      ),
      el('div', { class: 'hud-hint', text: 'WASD / Arrows · SPACE · ESC pause · Drag orbit · Wheel zoom · F fullscreen' }),
    );
    // The right fill of the bidirectional bar is attached next to the left one.
    const bidir = this.root.querySelector('.bar.bidir');
    bidir?.appendChild(this.fillRight);
    this.fillRight.classList.add('fill');
  }

  setFpsVisible(visible: boolean): void {
    setShown(this.fpsPanel, visible);
  }

  setPerf(s: PerfSnapshot, qualityLabel: string, scalePct: number): void {
    this.perf.fps.textContent = s.fps.toFixed(0);
    this.perf.low.textContent = s.onePercentLowFps.toFixed(0);
    this.perf.frame.textContent = s.frameMs.toFixed(1);
    this.perf.draws.textContent = String(s.drawCalls);
    this.perf.tris.textContent = s.triangles.toLocaleString('en-US');
    this.perf.geo.textContent = String(s.geometries);
    this.perf.tex.textContent = String(s.textures);
    this.perf.quality.textContent = `${qualityLabel} · ${scalePct}%`;
  }

  setInputs(s: InputState): void {
    const key = `${s.steer.toFixed(2)}|${s.throttle}|${s.brake}|${s.handbrake}`;
    if (key === this.lastInputKey) return;
    this.lastInputKey = key;
    this.fillLeft.style.transform = `scaleX(${Math.max(0, -s.steer)})`;
    this.fillRight.style.transform = `scaleX(${Math.max(0, s.steer)})`;
    this.fillGas.style.transform = `scaleX(${s.throttle})`;
    this.fillBrake.style.transform = `scaleX(${s.brake})`;
    this.chipSpace.classList.toggle('on', s.handbrake);
  }

  show(): void {
    setShown(this.root, true);
  }

  hide(): void {
    setShown(this.root, false);
  }
}
