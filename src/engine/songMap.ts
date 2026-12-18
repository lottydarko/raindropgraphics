export const BPM = 99.0;
export const BEAT_INTERVAL = 60.0 / BPM; // 0.6060606060606061s
export const BAR_INTERVAL = BEAT_INTERVAL * 4.0; // 2.4242424242424243s
export const AUDIO_END = 222.98;
export const TOTAL_DURATION = 227.83;

export const FIRST_LIFT_START = 43.636;
export const FIRST_LIFT_END = 50.909;

export const CLIMAX_START = 72.727;
export const CLIMAX_PEAK = 78.0;
export const CLIMAX_PEAK_END = 81.0;
export const CLIMAX_END = 82.424;

export const VALLEY_START = 126.061;
export const VALLEY_END = 174.545;

export const SURGE_START = 191.515;
export const SURGE_END = 198.788;

export const OUTRO_START = 203.636;

export type SceneId =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25
  | 26
  | 27
  | 28;

export interface SceneMeta {
  id: SceneId;
  title: string;
}

export const SCENES: SceneMeta[] = [
  { id: 1, title: 'Eye Room' },
  { id: 2, title: 'Possessed Levitation' },
  { id: 3, title: 'Clone Room' },
  { id: 4, title: 'Autopsy' },
  { id: 5, title: 'Funeral' },
  { id: 6, title: 'Tube Row' },
  { id: 7, title: 'Scientist Testing' },
  { id: 8, title: 'Lineup' },
  { id: 9, title: 'Flood' },
  { id: 10, title: 'Church' },
  { id: 11, title: 'The Lecture' },
  { id: 12, title: 'Glass Box' },
  { id: 13, title: 'Baptism' },
  { id: 14, title: 'The Phone' },
  { id: 15, title: 'Speaker Room' },
  { id: 16, title: 'The Door' },
  { id: 17, title: 'White Computer Room' },
  { id: 18, title: 'Conveyor Belt' },
  { id: 19, title: 'Vending Machine' },
  { id: 20, title: 'Elevator' },
  { id: 21, title: 'Dollhouse' },
  { id: 22, title: 'The Commercial' },
  { id: 23, title: 'Hot Lotty Near You' },
  { id: 24, title: 'Raindrops Intro' },
  { id: 25, title: 'Dirt Bikes' },
  { id: 26, title: 'EMPIRE 3D' },
  { id: 27, title: 'TAKE THE STAIRS' },
  { id: 28, title: 'Lowrider B-Roll' },
];

export const PROOF_TIMESTAMPS = [
  { label: '0:10', seconds: 10 },
  { label: '1:18', seconds: 78 },
  { label: '2:30', seconds: 150 },
  { label: '3:15', seconds: 195 },
  { label: '3:45', seconds: 225 },
];

const INTENSITY_BY_SECOND: number[] = (() => {
  const arr = new Array<number>(229).fill(0);
  for (let s = 0; s <= 228; s++) {
    if (s >= 223) {
      arr[s] = 0;
    } else if (s < 12) {
      arr[s] = 0.14 + (s / 12) * 0.1;
    } else if (s < 43) {
      const u = (s - 12) / 31;
      arr[s] = 0.24 + u * 0.14 + Math.sin(s * 0.8) * 0.02;
    } else if (s < 51) {
      const u = (s - 43) / 8;
      arr[s] = 0.4 + Math.sin(u * Math.PI) * 0.16;
    } else if (s < 72) {
      const u = (s - 51) / 21;
      arr[s] = 0.38 + u * 0.24;
    } else if (s <= 82) {
      if (s === 78) arr[s] = 0.92;
      else if (s < 78) arr[s] = 0.66 + ((s - 72) / 6) * 0.26;
      else arr[s] = 0.92 - ((s - 78) / 4) * 0.24;
    } else if (s < 126) {
      const u = (s - 82) / 44;
      arr[s] = 0.62 * (1 - u) + 0.22 * u + Math.sin(s * 0.45) * 0.03;
    } else if (s < 175) {
      const u = (s - 126) / 49;
      arr[s] = 0.14 + Math.sin(u * Math.PI) * 0.05 + Math.cos(s * 0.35) * 0.02;
    } else if (s < 191) {
      const u = (s - 175) / 16;
      arr[s] = 0.18 + u * 0.28;
    } else if (s <= 199) {
      const u = (s - 191) / 8;
      arr[s] = 0.48 + Math.sin(u * Math.PI) * 0.22;
    } else if (s < 204) {
      const u = (s - 199) / 5;
      arr[s] = 0.46 - u * 0.14;
    } else {
      const u = (s - 204) / 19;
      arr[s] = Math.max(0.03, 0.32 * Math.pow(1 - u, 1.3));
    }
  }
  return arr;
})();

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function getIntensityAt(t: number): number {
  if (t <= 0) return INTENSITY_BY_SECOND[0];
  if (t >= AUDIO_END) return 0;
  const idx = Math.floor(t);
  const frac = t - idx;
  const a = INTENSITY_BY_SECOND[Math.min(idx, 228)];
  const b = INTENSITY_BY_SECOND[Math.min(idx + 1, 228)];
  const s = frac * frac * (3 - 2 * frac);
  return a + (b - a) * s;
}

export interface SongState {
  time: number;
  intensity: number;
  beatIndex: number;
  beatFrac: number;
  barIndex: number;
  barFrac: number;
  beatPulse: number;
  downbeatPulse: number;
  rawBeatPulse: number;
  rawDownbeatPulse: number;
  isSilence: boolean;
  firstLiftFactor: number;
  climaxFactor: number;
  peakWindowFactor: number;
  valleyFactor: number;
  surgeFactor: number;
  outroFactor: number;
}

export function evaluateSongState(rawTime: number): SongState {
  const time = Math.max(0, Math.min(TOTAL_DURATION, rawTime));
  const isSilence = time >= AUDIO_END;
  const intensity = getIntensityAt(time);

  const exactBeat = time / BEAT_INTERVAL;
  const beatIndex = Math.floor(exactBeat);
  const beatFrac = exactBeat - beatIndex;

  const exactBar = time / BAR_INTERVAL;
  const barIndex = Math.floor(exactBar);
  const barFrac = exactBar - barIndex;

  const beatEnv =
    beatFrac < 0.06
      ? beatFrac / 0.06
      : Math.exp(-5.5 * (beatFrac - 0.06));

  const barEnv =
    barFrac < 0.03
      ? barFrac / 0.03
      : Math.exp(-4.2 * (barFrac - 0.03));

  const outroGate =
    time > OUTRO_START && !isSilence
      ? beatIndex % 3 === 1
        ? 0.25
        : 1.0
      : 1.0;

  const rawBeatPulse = isSilence ? 0 : beatEnv * outroGate;
  const rawDownbeatPulse = isSilence ? 0 : barEnv * outroGate;

  const beatPulse = rawBeatPulse * (0.25 + 0.75 * intensity);
  const downbeatPulse = rawDownbeatPulse * (0.3 + 0.7 * intensity);

  const firstLiftFactor =
    smoothstep(FIRST_LIFT_START - 1.5, FIRST_LIFT_START + 2.0, time) *
    (1 - smoothstep(FIRST_LIFT_END - 1.2, FIRST_LIFT_END + 2.5, time));

  const climaxIn = smoothstep(CLIMAX_START - 1.5, 77.5, time);
  const climaxOut = 1 - smoothstep(81.0, CLIMAX_END + 2.5, time);
  const climaxFactor = climaxIn * climaxOut;

  const peakWindowFactor =
    smoothstep(76.8, 78.0, time) * (1 - smoothstep(80.8, 82.5, time));

  const valleyFactor =
    smoothstep(VALLEY_START - 4.0, VALLEY_START + 6.0, time) *
    (1 - smoothstep(VALLEY_END - 6.0, VALLEY_END + 4.0, time));

  const surgeFactor =
    smoothstep(SURGE_START - 2.0, 194.5, time) *
    (1 - smoothstep(196.5, SURGE_END + 2.5, time));

  const outroFactor = isSilence
    ? 1
    : smoothstep(OUTRO_START, AUDIO_END, time);

  return {
    time,
    intensity,
    beatIndex,
    beatFrac,
    barIndex,
    barFrac,
    beatPulse,
    downbeatPulse,
    rawBeatPulse,
    rawDownbeatPulse,
    isSilence,
    firstLiftFactor,
    climaxFactor,
    peakWindowFactor,
    valleyFactor,
    surgeFactor,
    outroFactor,
  };
}

export function formatTimecode(seconds: number): string {
  const clamped = Math.max(0, Math.min(TOTAL_DURATION, seconds));
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped % 1) * 10);
  return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
}
