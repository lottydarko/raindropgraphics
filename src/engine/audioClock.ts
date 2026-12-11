import { AUDIO_END, BEAT_INTERVAL, TOTAL_DURATION, getIntensityAt } from './songMap';

/**
 * Subtle procedural 99 BPM pulse + sub-bass tone synthesizer when no external
 * Raindrops audio/video file has been loaded, ensuring zero 404s and exact
 * silence after 222.98s. When a media file IS loaded, its element drives time.
 */
export class AudioClock {
  private ctx: AudioContext | null = null;
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private lastBeatTriggered = -1;
  public soundEnabled = false;

  private mediaEl: HTMLMediaElement | null = null;

  public attachMediaElement(el: HTMLMediaElement | null): void {
    if (this.mediaEl && this.mediaEl !== el) {
      this.mediaEl.pause();
    }
    this.mediaEl = el;
    if (this.mediaEl) {
      this.mediaEl.muted = !this.soundEnabled;
    }
  }

  public setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    if (this.mediaEl) {
      this.mediaEl.muted = !enabled;
    }
    if (!enabled && this.subGain && this.ctx) {
      this.subGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  private ensureAudioContext(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.subOsc = this.ctx.createOscillator();
    this.subGain = this.ctx.createGain();
    this.subOsc.type = 'sine';
    this.subOsc.frequency.value = 46;
    this.subGain.gain.value = 0;
    this.subOsc.connect(this.subGain);
    this.subGain.connect(this.ctx.destination);
    this.subOsc.start();
  }

  public syncMedia(time: number, playing: boolean): void {
    if (!this.mediaEl) return;
    const targetTime = Math.min(time, this.mediaEl.duration || TOTAL_DURATION);
    if (Math.abs(this.mediaEl.currentTime - targetTime) > 0.16) {
      this.mediaEl.currentTime = targetTime;
    }
    if (playing && time < AUDIO_END) {
      if (this.mediaEl.paused) {
        this.mediaEl.play().catch(() => {});
      }
    } else if (!this.mediaEl.paused) {
      this.mediaEl.pause();
    }
  }

  public updateProceduralPulse(time: number, playing: boolean): void {
    if (!this.soundEnabled || !playing || this.mediaEl || time >= AUDIO_END) {
      if (this.subGain && this.ctx) {
        this.subGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      }
      return;
    }

    this.ensureAudioContext();
    if (!this.ctx || !this.subGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const beatIdx = Math.floor(time / BEAT_INTERVAL);
    if (beatIdx !== this.lastBeatTriggered) {
      this.lastBeatTriggered = beatIdx;
      const intensity = getIntensityAt(time);
      const isDownbeat = beatIdx % 4 === 0;
      const amp = (isDownbeat ? 0.12 : 0.055) * (0.25 + 0.75 * intensity);
      const now = this.ctx.currentTime;
      this.subGain.gain.cancelScheduledValues(now);
      this.subGain.gain.setValueAtTime(0.001, now);
      this.subGain.gain.linearRampToValueAtTime(amp, now + 0.015);
      this.subGain.gain.exponentialRampToValueAtTime(0.0005, now + (isDownbeat ? 0.38 : 0.2));
    }
  }

  public dispose(): void {
    if (this.mediaEl) {
      this.mediaEl.pause();
      this.mediaEl = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
