import { clamp } from '../core/random';

/**
 * Procedural audio — no sample files needed yet. A low engine-like drone and
 * wind noise play while driving; a short UI click plays on button presses.
 * Created lazily on the first user gesture (browser autoplay policy).
 */
export class AmbientAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private volume = 0.7;
  private active = false;

  /** Call from a user gesture. Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;

    const ctx = new Ctor();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // Engine-like drone: two detuned oscillators through a low-pass filter.
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    lp.Q.value = 3;
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.35;
    for (const [type, freq] of [['sawtooth', 38], ['square', 57.5]] as const) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.connect(lp);
      osc.start();
    }
    lp.connect(engineGain).connect(master);

    // Wind: looped white noise through a band-pass filter.
    const seconds = 2;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 600;
    bp.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.12;
    noise.connect(bp).connect(windGain).connect(master);
    noise.start();

    this.ctx = ctx;
    this.master = master;
    this.applyGain();
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    this.applyGain();
  }

  /** Drone plays only while driving; the menu stays quiet except for clicks. */
  setActive(active: boolean): void {
    this.active = active;
    this.applyGain();
  }

  click(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    const peak = Math.max(0.0002, this.volume * 0.12);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  private applyGain(): void {
    if (!this.ctx || !this.master) return;
    const target = this.active ? this.volume * 0.22 : 0;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.15);
  }
}
