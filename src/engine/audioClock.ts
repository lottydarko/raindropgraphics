import { AUDIO_END, BEAT_INTERVAL, TOTAL_DURATION, SceneId, clamp01, getIntensityAt } from './songMap';

/**
 * Procedural 99 BPM pulse + layered environmental Web Audio soundscape when no
 * external Raindrops audio/video file is loaded, ensuring zero 404s, exact
 * silence after 222.98s, and scene/beat-synced soundscapes (rain, dirtbike/car
 * roar, subway supertube rumble, muffled lowpass underwater mall, wind flight,
 * crowd roar, TV static -> dark Eye Room).
 */
export class AudioClock {
  private ctx: AudioContext | null = null;
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;

  private masterGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;

  private rainGain: GainNode | null = null;
  private subwayGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private staticGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;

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
    if (!enabled && this.ctx) {
      const now = this.ctx.currentTime;
      this.subGain?.gain.setTargetAtTime(0, now, 0.04);
      this.masterGain?.gain.setTargetAtTime(0, now, 0.04);
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec = 2.0): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = last * 0.65 + w * 0.35;
      data[i] = Math.max(-1, Math.min(1, last * 1.3));
    }
    return buf;
  }

  private ensureAudioContext(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 12000;
    this.masterFilter.Q.value = 0.7;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;
    this.masterFilter.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // 99 BPM heartbeat sub-bass
    this.subOsc = ctx.createOscillator();
    this.subGain = ctx.createGain();
    this.subOsc.type = 'sine';
    this.subOsc.frequency.value = 46;
    this.subGain.gain.value = 0;
    this.subOsc.connect(this.subGain);
    this.subGain.connect(this.masterFilter);
    this.subOsc.start();

    const noiseBuf = this.createNoiseBuffer(ctx, 2.5);
    const startNoiseBus = (
      filterType: BiquadFilterType,
      freq: number,
      q: number,
    ): GainNode => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const filt = ctx.createBiquadFilter();
      filt.type = filterType;
      filt.frequency.value = freq;
      filt.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filt);
      filt.connect(gain);
      gain.connect(this.masterFilter!);
      src.start();
      return gain;
    };

    // Environmental layers
    this.rainGain = startNoiseBus('bandpass', 2400, 0.75);
    this.subwayGain = startNoiseBus('lowpass', 145, 1.4);
    this.windGain = startNoiseBus('bandpass', 620, 1.1);
    this.crowdGain = startNoiseBus('bandpass', 950, 0.9);
    this.staticGain = startNoiseBus('highpass', 3200, 0.6);

    // Dirtbike / rally car exhaust burr
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 54;
    const engFilt = ctx.createBiquadFilter();
    engFilt.type = 'lowpass';
    engFilt.frequency.value = 210;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(engFilt);
    engFilt.connect(this.engineGain);
    this.engineGain.connect(this.masterFilter);
    this.engineOsc.start();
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

  public updateProceduralPulse(
    time: number,
    playing: boolean,
    sceneId: SceneId = 24,
    introU = 0,
  ): void {
    if (!this.soundEnabled || !playing || this.mediaEl || time >= AUDIO_END) {
      if (this.ctx) {
        const now = this.ctx.currentTime;
        this.subGain?.gain.setTargetAtTime(0, now, 0.03);
        this.masterGain?.gain.setTargetAtTime(0, now, 0.04);
      }
      return;
    }

    this.ensureAudioContext();
    if (!this.ctx || !this.subGain || !this.masterGain || !this.masterFilter) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(0.85, now, 0.06);

    // 1. 99 BPM sub pulse
    const beatIdx = Math.floor(time / BEAT_INTERVAL);
    if (beatIdx !== this.lastBeatTriggered) {
      this.lastBeatTriggered = beatIdx;
      const intensity = getIntensityAt(time);
      const isDownbeat = beatIdx % 4 === 0;
      const amp = (isDownbeat ? 0.11 : 0.05) * (0.25 + 0.75 * intensity);
      this.subGain.gain.cancelScheduledValues(now);
      this.subGain.gain.setValueAtTime(0.001, now);
      this.subGain.gain.linearRampToValueAtTime(amp, now + 0.015);
      this.subGain.gain.exponentialRampToValueAtTime(0.0005, now + (isDownbeat ? 0.36 : 0.19));
    }

    // 2. Scene / Intro-segment acoustic atmosphere
    let lpHz = 11500;
    let rainLvl = 0.014;
    let subwayLvl = 0;
    let engineLvl = 0;
    let engineHz = 56;
    let windLvl = 0.008;
    let crowdLvl = 0;
    let staticLvl = 0;

    if (sceneId === 24) {
      const u = clamp01(introU);
      const inCarPov = u >= 0.082 && u < 0.320;
      const inRooftop = u >= 0.320 && u < 0.415;
      const inSubway = u >= 0.415 && u < 0.510;
      const inUnderwater = u >= 0.510 && u < 0.605;
      const inButterfly = u >= 0.605 && u < 0.665;
      const inSpace = u >= 0.665 && u < 0.735;
      const inBlimp = u >= 0.735 && u < 0.785;
      const inArena = u >= 0.785 && u < 0.860;
      const inDiner = u >= 0.860 && u < 0.900;
      const inCourt = u >= 0.900 && u < 0.955;
      const inTvStatic = u >= 0.955;

      if (inCarPov) {
        rainLvl = 0.032;
        engineLvl = 0.030;
        engineHz = 64 + Math.sin(time * 6.4) * 22;
        windLvl = 0.014;
      } else if (inRooftop) {
        rainLvl = 0.024;
        windLvl = 0.028;
        engineLvl = 0.012;
        engineHz = 52;
      } else if (inSubway) {
        rainLvl = 0.004;
        subwayLvl = 0.056;
        lpHz = 4200;
      } else if (inUnderwater) {
        // Deep muffled underwater mall lowpass + gentle current
        lpHz = 310;
        rainLvl = 0.005;
        subwayLvl = 0.040;
        windLvl = 0.018;
      } else if (inButterfly || inBlimp) {
        windLvl = 0.036;
        rainLvl = 0.012;
      } else if (inSpace) {
        windLvl = 0.004;
        rainLvl = 0.0;
        lpHz = 1800;
      } else if (inArena || inCourt) {
        crowdLvl = 0.034;
        rainLvl = inArena ? 0.01 : 0.018;
      } else if (inDiner) {
        rainLvl = 0.012;
        lpHz = 5200;
      } else if (inTvStatic) {
        staticLvl = u > 0.955 ? 0.034 : 0.012;
        rainLvl = 0.004;
        lpHz = u > 0.985 ? 2200 : 9500;
      }
    } else if (sceneId === 25) {
      engineLvl = 0.034;
      engineHz = 72 + Math.sin(time * 5.2) * 28;
      crowdLvl = 0.028;
      windLvl = 0.018;
      rainLvl = 0.010;
    } else if (sceneId === 9 || sceneId === 13) {
      // Flood / Baptism deep water & dark ambient rain
      lpHz = sceneId === 9 ? 540 : 2800;
      rainLvl = 0.026;
      subwayLvl = 0.024;
    } else if (sceneId === 1) {
      // Eye Room hushed void
      lpHz = 1600;
      rainLvl = 0.002;
    } else if (sceneId === 16) {
      rainLvl = 0.022;
      windLvl = 0.018;
    } else if (sceneId === 15) {
      subwayLvl = 0.028;
      rainLvl = 0.008;
    }

    this.masterFilter.frequency.setTargetAtTime(lpHz, now, 0.08);
    this.rainGain?.gain.setTargetAtTime(rainLvl, now, 0.08);
    this.subwayGain?.gain.setTargetAtTime(subwayLvl, now, 0.08);
    this.windGain?.gain.setTargetAtTime(windLvl, now, 0.08);
    this.crowdGain?.gain.setTargetAtTime(crowdLvl, now, 0.08);
    this.staticGain?.gain.setTargetAtTime(staticLvl, now, 0.04);
    this.engineGain?.gain.setTargetAtTime(engineLvl, now, 0.08);
    this.engineOsc?.frequency.setTargetAtTime(engineHz, now, 0.08);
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
