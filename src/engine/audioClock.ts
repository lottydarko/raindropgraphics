import { AUDIO_END, BEAT_INTERVAL, TOTAL_DURATION, SceneId, clamp01, getIntensityAt } from './songMap';

const DAFT_RIFF_HZ = [92.5, 92.5, 110.0, 123.47, 146.83, 138.59, 110.0, 82.41]; // F#m electro riff (Hz)
const DAFT_CYCLE_SEC = 14.0;

function createDaftDistortionCurve(drive = 7.2): Float32Array<ArrayBuffer> {
  const n = 2048;
  const buf = new ArrayBuffer(n * 4);
  const curve = new Float32Array(buf);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    // Asymmetric analog overdrive + subtle even-order grit (classic French-house crunch)
    const driven = Math.tanh((x + 0.08 * x * x) * drive);
    curve[i] = driven * 0.85;
  }
  return curve;
}

/**
 * Procedural 99 BPM pulse + layered environmental Web Audio soundscape when no
 * external Raindrops audio/video file is loaded, ensuring zero 404s, exact
 * silence after 222.98s, and scene/beat-synced soundscapes (rain, dirtbike/car
 * roar, subway supertube rumble, muffled lowpass underwater mall, wind flight,
 * crowd roar, distorted Daft Punk electro bus for Scene 26, TV static -> dark Eye Room).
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
  private thunderGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineHarmOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;

  // Scene 26 distorted Daft Punk-style synth bus
  private daftOscA: OscillatorNode | null = null;
  private daftOscB: OscillatorNode | null = null;
  private daftSubOsc: OscillatorNode | null = null;
  private daftTalkFilter: BiquadFilterNode | null = null;
  private daftGain: GainNode | null = null;

  private lastBeatTriggered = -1;
  private lastDaftStep = -1;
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
      this.daftGain?.gain.setTargetAtTime(0, now, 0.04);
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
    this.thunderGain = startNoiseBus('lowpass', 220, 0.9);

    // Dirtbike / rally car exhaust burr + 2-stroke overtone
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 54;
    this.engineHarmOsc = ctx.createOscillator();
    this.engineHarmOsc.type = 'triangle';
    this.engineHarmOsc.frequency.value = 108;
    const engFilt = ctx.createBiquadFilter();
    engFilt.type = 'lowpass';
    engFilt.frequency.value = 280;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(engFilt);
    this.engineHarmOsc.connect(engFilt);
    engFilt.connect(this.engineGain);
    this.engineGain.connect(this.masterFilter);
    this.engineOsc.start();
    this.engineHarmOsc.start();

    // Distorted Daft Punk-like electro French-house synth bus (active strictly on Scene 26)
    this.daftOscA = ctx.createOscillator();
    this.daftOscA.type = 'sawtooth';
    this.daftOscA.frequency.value = DAFT_RIFF_HZ[0];

    this.daftOscB = ctx.createOscillator();
    this.daftOscB.type = 'sawtooth';
    this.daftOscB.frequency.value = DAFT_RIFF_HZ[0] * 1.006;

    this.daftSubOsc = ctx.createOscillator();
    this.daftSubOsc.type = 'square';
    this.daftSubOsc.frequency.value = DAFT_RIFF_HZ[0] * 0.5;

    this.daftTalkFilter = ctx.createBiquadFilter();
    this.daftTalkFilter.type = 'lowpass';
    this.daftTalkFilter.frequency.value = 1100;
    this.daftTalkFilter.Q.value = 5.6;

    const daftShaper = ctx.createWaveShaper();
    daftShaper.curve = createDaftDistortionCurve(7.4);
    daftShaper.oversample = '2x';

    const daftPostFilt = ctx.createBiquadFilter();
    daftPostFilt.type = 'lowpass';
    daftPostFilt.frequency.value = 4600;
    daftPostFilt.Q.value = 0.9;

    this.daftGain = ctx.createGain();
    this.daftGain.gain.value = 0;

    this.daftOscA.connect(this.daftTalkFilter);
    this.daftOscB.connect(this.daftTalkFilter);
    this.daftSubOsc.connect(this.daftTalkFilter);
    this.daftTalkFilter.connect(daftShaper);
    daftShaper.connect(daftPostFilt);
    daftPostFilt.connect(this.daftGain);
    this.daftGain.connect(this.masterFilter);

    this.daftOscA.start();
    this.daftOscB.start();
    this.daftSubOsc.start();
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
        this.daftGain?.gain.setTargetAtTime(0, now, 0.03);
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
    let thunderLvl = 0;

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
      engineHz = 68 + Math.sin(time * 5.2) * 26;
      crowdLvl = 0.028;
      windLvl = 0.018;
      rainLvl = 0.010;
    } else if (sceneId === 26) {
      // Pure retro EMPIRE 3D hardware commercial space + distorted Daft Punk groove
      rainLvl = 0.0;
      windLvl = 0.005;
      const cyc = ((time % DAFT_CYCLE_SEC) + DAFT_CYCLE_SEC) % DAFT_CYCLE_SEC;
      const inBloodAct = cyc >= 10.4;
      lpHz = inBloodAct ? 3600 : 12000;

      if (this.daftOscA && this.daftOscB && this.daftSubOsc && this.daftTalkFilter && this.daftGain) {
        const stepInterval = BEAT_INTERVAL * 0.5;
        const stepIdx = Math.floor(time / stepInterval);
        const noteHz = DAFT_RIFF_HZ[stepIdx % DAFT_RIFF_HZ.length] * (inBloodAct ? 0.5 : 1.0);
        this.daftOscA.frequency.setTargetAtTime(noteHz, now, 0.015);
        this.daftOscB.frequency.setTargetAtTime(noteHz * 1.007, now, 0.015);
        this.daftSubOsc.frequency.setTargetAtTime(noteHz * 0.5, now, 0.015);

        const talkSweep = inBloodAct
          ? 420 + 260 * Math.sin(time * 2.2)
          : 780 + 1350 * (0.5 + 0.5 * Math.sin(time * 2.8));
        this.daftTalkFilter.frequency.setTargetAtTime(talkSweep, now, 0.04);

        if (stepIdx !== this.lastDaftStep) {
          this.lastDaftStep = stepIdx;
          const accent = stepIdx % 2 === 0 ? 0.095 : 0.068;
          this.daftGain.gain.cancelScheduledValues(now);
          this.daftGain.gain.setValueAtTime(0.012, now);
          this.daftGain.gain.linearRampToValueAtTime(accent, now + 0.018);
          this.daftGain.gain.exponentialRampToValueAtTime(0.022, now + stepInterval * 0.88);
        }
      }
    } else if (sceneId === 2) {
      // Scene 2 Thunderstorm bedroom: rain on glass + delayed thunder rumble after 8.4s lightning flashes
      const sp = ((time % 8.4) + 8.4) % 8.4;
      const th1 = Math.exp(-Math.pow((sp - 1.75) / 0.55, 2));
      const th2 = Math.exp(-Math.pow((sp - 6.25) / 0.50, 2)) * 0.7;
      rainLvl = 0.030;
      windLvl = 0.012;
      thunderLvl = Math.min(0.095, (th1 + th2) * 0.085);
    } else if (sceneId === 9 || sceneId === 13) {
      lpHz = sceneId === 9 ? 540 : 2800;
      rainLvl = 0.026;
      subwayLvl = 0.024;
    } else if (sceneId === 1) {
      lpHz = 1600;
      rainLvl = 0.002;
    } else if (sceneId === 16) {
      rainLvl = 0.022;
      windLvl = 0.018;
    } else if (sceneId === 15) {
      subwayLvl = 0.028;
      rainLvl = 0.008;
    }

    if (sceneId !== 26) {
      this.daftGain?.gain.setTargetAtTime(0, now, 0.04);
    }

    this.masterFilter.frequency.setTargetAtTime(lpHz, now, 0.08);
    this.rainGain?.gain.setTargetAtTime(rainLvl, now, 0.08);
    this.subwayGain?.gain.setTargetAtTime(subwayLvl, now, 0.08);
    this.windGain?.gain.setTargetAtTime(windLvl, now, 0.08);
    this.crowdGain?.gain.setTargetAtTime(crowdLvl, now, 0.08);
    this.staticGain?.gain.setTargetAtTime(staticLvl, now, 0.04);
    this.thunderGain?.gain.setTargetAtTime(thunderLvl, now, 0.06);
    this.engineGain?.gain.setTargetAtTime(engineLvl, now, 0.08);
    this.engineOsc?.frequency.setTargetAtTime(engineHz, now, 0.08);
    this.engineHarmOsc?.frequency.setTargetAtTime(engineHz * 2.02, now, 0.08);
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

/**
 * Renders the loaded track (if present) + subtle scene-appropriate atmospheric FX
 * + Scene 26 distorted Daft Punk electro riff deterministically at 48kHz stereo
 * for Mediabunny offline video export.
 */
export async function renderOfflineMixedAudioBuffer(
  mediaSrc: string | null,
  durationSec: number,
  resolveSceneAtTime: (sec: number) => SceneId,
  signal?: AbortSignal,
  startOffsetSec = 0,
): Promise<{ buffer: AudioBuffer | null; note: string }> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return { buffer: null, note: 'Video-only export (AudioContext unavailable)' };
  }

  const sampleRate = 48000;
  const safeOffset = Math.max(0, startOffsetSec);
  let decodedTrack: AudioBuffer | null = null;
  let trackSamples = Math.ceil(durationSec * sampleRate);

  if (mediaSrc) {
    try {
      const res = await fetch(mediaSrc);
      const rawBuf = await res.arrayBuffer();
      if (signal?.aborted) return { buffer: null, note: 'Canceled' };
      const tmpCtx = new AudioCtx();
      try {
        decodedTrack = await tmpCtx.decodeAudioData(rawBuf);
        const availSec = Math.max(0, decodedTrack.duration - safeOffset);
        trackSamples = Math.max(
          sampleRate,
          Math.min(Math.ceil(durationSec * sampleRate), Math.ceil(availSec * sampleRate)),
        );
      } finally {
        await tmpCtx.close().catch(() => {});
      }
    } catch {
      decodedTrack = null;
    }
  }

  if (trackSamples <= 0) {
    return { buffer: null, note: 'Video-only export (empty duration)' };
  }

  const offline = new OfflineAudioContext(2, trackSamples, sampleRate);

  if (decodedTrack) {
    const playLen = Math.max(0.05, Math.min(durationSec, Math.max(0, decodedTrack.duration - safeOffset)));
    if (safeOffset < decodedTrack.duration) {
      const musicSrc = offline.createBufferSource();
      musicSrc.buffer = decodedTrack;
      const musicGain = offline.createGain();
      musicGain.gain.value = 0.96;
      musicSrc.connect(musicGain);
      musicGain.connect(offline.destination);
      musicSrc.start(0, safeOffset, playLen);
    }
  } else {
    // Subtle procedural 99 BPM sub-bass bed when no external music file is mounted
    const osc = offline.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 46;
    const g = offline.createGain();
    g.gain.setValueAtTime(0, 0);
    const firstBeatIdx = Math.ceil(safeOffset / BEAT_INTERVAL);
    for (
      let songT = firstBeatIdx * BEAT_INTERVAL;
      songT < safeOffset + durationSec && songT < AUDIO_END;
      songT += BEAT_INTERVAL
    ) {
      const localT = songT - safeOffset;
      const down = Math.round(songT / BEAT_INTERVAL) % 4 === 0;
      const amp = (down ? 0.14 : 0.065) * (0.3 + 0.7 * getIntensityAt(songT));
      g.gain.setValueAtTime(0.001, localT);
      g.gain.linearRampToValueAtTime(amp, localT + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, Math.min(durationSec, localT + (down ? 0.34 : 0.18)));
    }
    osc.connect(g);
    g.connect(offline.destination);
    osc.start(0);
    osc.stop(Math.max(0.05, Math.min(durationSec, Math.max(0.05, AUDIO_END - safeOffset))));
  }

  // Deterministic distorted Daft Punk electro riff whenever Scene 26 appears in the render window
  let hasScene26 = false;
  for (let localT = 0; localT < durationSec; localT += 0.25) {
    if (resolveSceneAtTime(safeOffset + localT) === 26 && safeOffset + localT < AUDIO_END) {
      hasScene26 = true;
      break;
    }
  }

  if (hasScene26) {
    const oscA = offline.createOscillator();
    oscA.type = 'sawtooth';
    const oscB = offline.createOscillator();
    oscB.type = 'sawtooth';
    const subOsc = offline.createOscillator();
    subOsc.type = 'square';

    const talkFilter = offline.createBiquadFilter();
    talkFilter.type = 'lowpass';
    talkFilter.Q.value = 5.6;

    const shaper = offline.createWaveShaper();
    shaper.curve = createDaftDistortionCurve(7.4);
    shaper.oversample = '2x';

    const postFilt = offline.createBiquadFilter();
    postFilt.type = 'lowpass';
    postFilt.frequency.value = 4600;

    const daftGain = offline.createGain();
    daftGain.gain.setValueAtTime(0, 0);

    const stepInterval = BEAT_INTERVAL * 0.5;
    const daftScale = decodedTrack ? 0.055 : 0.105;
    const firstStep = Math.floor(safeOffset / stepInterval);
    const lastStep = Math.ceil((safeOffset + durationSec) / stepInterval);

    for (let stepIdx = firstStep; stepIdx <= lastStep; stepIdx++) {
      const songT = stepIdx * stepInterval;
      const localT = Math.max(0, songT - safeOffset);
      if (localT >= durationSec) break;
      const sid = resolveSceneAtTime(songT);
      if (sid !== 26 || songT >= AUDIO_END) {
        daftGain.gain.setTargetAtTime(0, localT, 0.025);
        continue;
      }
      const cyc = ((songT % DAFT_CYCLE_SEC) + DAFT_CYCLE_SEC) % DAFT_CYCLE_SEC;
      const inBloodAct = cyc >= 10.4;
      const noteHz = DAFT_RIFF_HZ[((stepIdx % DAFT_RIFF_HZ.length) + DAFT_RIFF_HZ.length) % DAFT_RIFF_HZ.length] * (inBloodAct ? 0.5 : 1.0);
      oscA.frequency.setValueAtTime(noteHz, localT);
      oscB.frequency.setValueAtTime(noteHz * 1.007, localT);
      subOsc.frequency.setValueAtTime(noteHz * 0.5, localT);

      const talkSweep = inBloodAct
        ? 420 + 260 * Math.sin(songT * 2.2)
        : 780 + 1350 * (0.5 + 0.5 * Math.sin(songT * 2.8));
      talkFilter.frequency.setTargetAtTime(talkSweep, localT, 0.04);

      const peak = stepIdx % 2 === 0 ? daftScale : daftScale * 0.72;
      const endStep = Math.min(durationSec, localT + stepInterval * 0.88);
      daftGain.gain.setValueAtTime(0.012, localT);
      daftGain.gain.linearRampToValueAtTime(peak, Math.min(durationSec, localT + 0.018));
      daftGain.gain.exponentialRampToValueAtTime(0.022, endStep);
    }

    oscA.connect(talkFilter);
    oscB.connect(talkFilter);
    subOsc.connect(talkFilter);
    talkFilter.connect(shaper);
    shaper.connect(postFilt);
    postFilt.connect(daftGain);
    daftGain.connect(offline.destination);

    const stopT = Math.max(0.05, Math.min(durationSec, Math.max(0.05, AUDIO_END - safeOffset)));
    oscA.start(0);
    oscB.start(0);
    subOsc.start(0);
    oscA.stop(stopT);
    oscB.stop(stopT);
    subOsc.stop(stopT);
  }

  // Subtle scene-synced environmental texture bus mixed gently under the music
  const nLen = Math.min(trackSamples, sampleRate * 4);
  const nBuf = offline.createBuffer(1, nLen, sampleRate);
  const nd = nBuf.getChannelData(0);
  let lastN = 0;
  for (let i = 0; i < nLen; i++) {
    const w = Math.random() * 2 - 1;
    lastN = lastN * 0.68 + w * 0.32;
    nd[i] = Math.max(-1, Math.min(1, lastN));
  }
  const ambSrc = offline.createBufferSource();
  ambSrc.buffer = nBuf;
  ambSrc.loop = true;
  const ambFilt = offline.createBiquadFilter();
  ambFilt.type = 'bandpass';
  ambFilt.frequency.value = 800;
  ambFilt.Q.value = 0.8;
  const ambGain = offline.createGain();
  const sfxScale = decodedTrack ? 0.022 : 0.055;
  ambGain.gain.setValueAtTime(0.008, 0);

  for (let localT = 0; localT < durationSec; localT += 1.0) {
    const songT = safeOffset + localT;
    const sid = resolveSceneAtTime(songT);
    let freq = 900;
    let lvl = sfxScale * 0.45;
    if (sid === 2) {
      const sp = ((songT % 8.4) + 8.4) % 8.4;
      const th = Math.exp(-Math.pow((sp - 1.75) / 0.7, 2));
      freq = th > 0.3 ? 190 : 1850;
      lvl = sfxScale * (0.85 + th * 1.35);
    } else if (sid === 9 || sid === 13) {
      freq = 320;
      lvl = sfxScale * 0.9;
    } else if (sid === 25) {
      freq = 240;
      lvl = sfxScale * 0.85;
    } else if (sid === 26) {
      freq = 640;
      lvl = 0.003;
    } else if (sid === 1) {
      freq = 420;
      lvl = sfxScale * 0.15;
    }
    ambFilt.frequency.setTargetAtTime(freq, localT, 0.25);
    ambGain.gain.setTargetAtTime(songT >= AUDIO_END ? 0 : lvl, localT, 0.25);
  }
  ambSrc.connect(ambFilt);
  ambFilt.connect(ambGain);
  ambGain.connect(offline.destination);
  ambSrc.start(0);

  const rendered = await offline.startRendering();
  return {
    buffer: rendered,
    note: decodedTrack
      ? 'Synced music + ambient SFX mixed via Mediabunny'
      : 'Synced 99 BPM procedural bed + Scene 26 distorted synth muxed via Mediabunny',
  };
}
