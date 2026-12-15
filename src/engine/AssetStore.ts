import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import {
  VSplatLoader,
  SplatClipLoader,
  SplatSPZLoader,
  SplatCharacter,
  SplatClip,
  SplatEngine,
  SplatMesh,
} from '@viggle/splat-engine-three';
import { clearStoredAssets, getAllStoredAssets, saveStoredAsset } from './assetDb';
import { BEAT_INTERVAL, TOTAL_DURATION, clamp01, getIntensityAt } from './songMap';

export type ClipKey =
  | 'standingIdle'
  | 'hangingIdle'
  | 'standingUp'
  | 'deathBackwards'
  | 'walk'
  | 'running'
  | 'sprintingForward'
  | 'jump'
  | 'runJump'
  | 'crouchingIdle'
  | 'crouchWalk'
  | 'crawlForward'
  | 'dodgeRoll'
  | 'throwOverhand'
  | 'pickUpObject'
  | 'climbLadder'
  | 'hardLanding'
  | 'swimForward'
  | 'vaultObstacle'
  | 'openDoorPush'
  | 'pointForward'
  | 'nod'
  // Variants that must never collide with (or overwrite) a canonical clip.
  // No scene scripts these yet; they keep their own slots if loaded.
  | 'carryObjectIdle'
  | 'castSpell'
  | 'gettingUp'
  | 'headHit'
  | 'injuredWalk'
  | 'turnLeft90'
  | 'turnRight90'
  | 'walkBackwards'
  | 'walkStrafe';

export type LoadedClipsMap = Partial<Record<ClipKey, SplatClip>>;

export interface VocalPhrase {
  index: number;
  startSec: number;
  endSec: number;
  peakSec: number;
  energy: number;
}

export interface JawFrameSample {
  time: number;
  jaw: number;
}

export interface MonarchStill {
  key: string;
  filename: string;
  image: HTMLImageElement;
  texture: THREE.Texture;
}

export interface LoadedGlbModel {
  key: string;
  filename: string;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export type BrandTextureKey = 'empire' | 'hollywoodPack' | 'lottydarko';

const BUNDLED_MONARCH_STILLS: readonly { key: string; url: string }[] = [
  { key: 'acdc-bw.jpg', url: '/assets/aistudio/acdc-bw_c9fb241c.jpg' },
  { key: 'buy-a-lotty-infomercial-bw.jpg', url: '/assets/aistudio/buy-a-lotty-infomercial-bw_42d7c682.jpg' },
  { key: 'da-hip-hop-witch-eminem-bw.jpg', url: '/assets/aistudio/da-hip-hop-witch-eminem-bw_4ce3ef23.jpg' },
  { key: 'emma-stone-dance-bw.jpg', url: '/assets/aistudio/emma-stone-dance-bw_bbfad53f.jpg' },
  { key: 'full-house-bw.jpg', url: '/assets/aistudio/full-house-bw_21a80fd4.jpg' },
  { key: 'guitar-hero-3-bw.jpg', url: '/assets/aistudio/guitar-hero-3-bw_ee783490.jpg' },
  { key: 'hereditary-bw.jpg', url: '/assets/aistudio/hereditary-bw_1d6aae7e.jpg' },
  { key: 'hot-lotty-near-you-bw.jpg', url: '/assets/aistudio/hot-lotty-near-you-bw_124f8c92.jpg' },
  { key: 'hot-lotty-website-bw.jpg', url: '/assets/aistudio/hot-lotty-website-bw_50427155.jpg' },
  { key: 'mj-scream-bw.jpg', url: '/assets/aistudio/mj-scream-bw_9e720358.jpg' },
  { key: 'mj-thriller-bw.jpg', url: '/assets/aistudio/mj-thriller-bw_150bdcc5.jpg' },
  { key: 'naked-brothers-bw.jpg', url: '/assets/aistudio/naked-brothers-bw_55c009e0.jpg' },
  { key: 'party-rock-bw.jpg', url: '/assets/aistudio/party-rock-bw_7a3569c2.jpg' },
  { key: 'psy-gangnam-bw.jpg', url: '/assets/aistudio/psy-gangnam-bw_44e66ab8.jpg' },
  { key: 'school-of-rock-bw.jpg', url: '/assets/aistudio/school-of-rock-bw_11b89742.jpg' },
  { key: 'will-smith-slap-bw.jpg', url: '/assets/aistudio/will-smith-slap-bw_93f0d7a2.jpg' },
];

export interface AssetStatus {
  heroModelName: string | null;
  heroType: 'none' | 'vsplat';
  perfModelName: string | null;
  scientistNames: [string | null, string | null, string | null];
  lottyModelName: string | null;
  crowdGlbCount: number;
  crowdGlbNames: string[];
  baddieGlbCount: number;
  baddieGlbNames: string[];
  brandTextureNames: Record<BrandTextureKey, string | null>;
  clipsLoaded: ClipKey[];
  roomName: string | null;
  roomType: 'fallback-gothic' | 'spz';
  roomFloorMeasuredY: number;
  roomCaptureHeight: number;
  roomSplatCount: number;
  roomError: string | null;
  videoName: string | null;
  isVideoStream: boolean;
  vocalStemName: string | null;
  jawJsonName: string | null;
  monarchImageCount: number;
  monarchImageNames: string[];
  albumCoverCount: number;
  albumCoverNames: string[];
  notice: string | null;
  restoringFromDb: boolean;
  hasSavedCache: boolean;
}

export function classifyAnimationClipName(filename: string): ClipKey | null {
  // STRICT, no default. The old version returned 'standingIdle' for anything
  // unmatched, so loading the full Pinoc set in filename order let
  // carry-object-idle, cast-spell, head-hit, turn-left-90 and finally
  // turn-right-90 overwrite the real idle -- every standing person in every
  // scene looped a 90-degree turn (Lotty: "everyone's just doing a weird
  // turning animation"). Measured: standing-idle.glb itself moves the hips
  // only ~3 deg over its 5s loop; turn-right-90.glb yaws the pelvis 90 deg
  // in 0.6s. Unknown clips are now ignored, never guessed into a slot.
  const n = filename.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  if (n.includes('turn-left')) return 'turnLeft90';
  if (n.includes('turn-right')) return 'turnRight90';
  if (n.includes('carry')) return 'carryObjectIdle';
  if (n.includes('cast-spell') || n.includes('cast')) return 'castSpell';
  if (n.includes('head-hit')) return 'headHit';
  if (n.includes('injured-walk')) return 'injuredWalk';
  if (n.includes('walk-backward')) return 'walkBackwards';
  if (n.includes('walk-strafe') || n.includes('strafe')) return 'walkStrafe';
  if (n.includes('getting-up')) return 'gettingUp';
  if (n.includes('hanging')) return 'hangingIdle';
  if (n.includes('standing-up') || n.includes('up-from-back')) return 'standingUp';
  if (n.includes('crouch-walk')) return 'crouchWalk';
  if (n.includes('crouching-idle') || n.includes('crouch-idle')) return 'crouchingIdle';
  if (n.includes('standing-idle') || /(^|-)idle(-|$)/.test(n)) return 'standingIdle';
  if (n.includes('death')) return 'deathBackwards';
  if (n.includes('sprinting') || n.includes('sprint')) return 'sprintingForward';
  if (n.includes('run-jump')) return 'runJump';
  if (n.includes('crawl')) return 'crawlForward';
  if (n.includes('dodge') || n.includes('roll')) return 'dodgeRoll';
  if (n.includes('throw')) return 'throwOverhand';
  if (n.includes('pick-up') || n.includes('pickup')) return 'pickUpObject';
  if (n.includes('climb')) return 'climbLadder';
  if (n.includes('hard-landing') || n.includes('landing')) return 'hardLanding';
  if (n.includes('swim')) return 'swimForward';
  if (n.includes('vault')) return 'vaultObstacle';
  if (n.includes('open-door') || n.includes('door')) return 'openDoorPush';
  if (n.includes('point')) return 'pointForward';
  if (n.includes('nod')) return 'nod';
  if (n.includes('jump')) return 'jump';
  if (n.includes('running') || /(^|-)run(-|$)/.test(n)) return 'running';
  if (n.includes('walking') || n.includes('walk-forward') || /(^|-)walk(-|$)/.test(n)) return 'walk';
  return null;
}

export type VsplatSlot = 'scientist0'|'scientist1'|'scientist2'|'performance'|'hero';
export function classifyVsplatName(filename:string):VsplatSlot {
  const n=filename.toLowerCase();
  if (/scientist[-_ ]?0?1/.test(n)) return 'scientist0';
  if (/scientist[-_ ]?0?2/.test(n)) return 'scientist1';
  if (/scientist[-_ ]?0?3/.test(n)) return 'scientist2';
  // Crowd BEFORE hero/lotty: broll-14-lotty-crowd-performance must never overwrite hero.
  if (/(crowd|performance|perf|low|broll-14)/.test(n)) return 'performance';
  // hero, broll-07, man_with_headphones, plain lotty, and unknown character = hero (also Lotty slot)
  return 'hero';
}
function measureSpzFloorAndCapture(mesh: SplatMesh): {
  floorY: number;
  captureHeight: number;
  count: number;
} {
  const centers = mesh.splat.centers;
  const count = mesh.splat.numSplats || Math.floor(centers.length / 3);
  if (count <= 0 || centers.length < 3) {
    return { floorY: -1.5, captureHeight: 1.5, count };
  }

  const stride = Math.max(1, Math.floor(count / 24000));
  const ys: number[] = [];
  for (let i = 0; i < count; i += stride) {
    const y = centers[i * 3 + 1];
    if (Number.isFinite(y) && y > -8 && y < 8) {
      ys.push(y);
    }
  }
  if (ys.length < 20) {
    return { floorY: -1.5, captureHeight: 1.5, count };
  }
  ys.sort((a, b) => a - b);

  const p04 = ys[Math.floor(ys.length * 0.04)];
  const floorY = p04;
  const captureHeight = THREE.MathUtils.clamp(-floorY, 0.85, 2.4);
  return { floorY, captureHeight, count };
}

function buildProceduralFallbackPhrases(): VocalPhrase[] {
  const phrases: VocalPhrase[] = [];
  let cursor = 6.06;
  let idx = 0;
  while (cursor < 221.0) {
    const inValley = cursor >= 126 && cursor <= 174;
    const inClimax = cursor >= 72 && cursor <= 83;
    const inSurge = cursor >= 191 && cursor <= 200;
    const durBeats = inClimax ? 2 : inSurge ? 2.5 : inValley ? 8 : 4;
    const dur = durBeats * BEAT_INTERVAL;
    const gap = inClimax ? 0.25 : inValley ? 3.8 : 0.65;
    if (cursor + dur < 222.5) {
      phrases.push({
        index: idx++,
        startSec: cursor,
        endSec: cursor + dur * 0.88,
        peakSec: cursor + dur * 0.42,
        energy: clamp01(0.35 + getIntensityAt(cursor) * 0.65),
      });
    }
    cursor += dur + gap;
  }
  return phrases;
}

function extractVocalEnvelopeAndPhrases(audioBuf: AudioBuffer): {
  envelopeHz: number;
  envelope: Float32Array;
  phrases: VocalPhrase[];
} {
  const envelopeHz = 60;
  const len = Math.max(1, Math.ceil(audioBuf.duration * envelopeHz));
  const env = new Float32Array(len);
  const chan = audioBuf.getChannelData(0);
  const samplesPerBucket = Math.max(1, Math.floor(audioBuf.sampleRate / envelopeHz));

  let maxVal = 0.0001;
  for (let i = 0; i < len; i++) {
    const start = i * samplesPerBucket;
    const end = Math.min(chan.length, start + samplesPerBucket);
    let sumSq = 0;
    for (let j = start; j < end; j++) {
      sumSq += chan[j] * chan[j];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    env[i] = rms;
    if (rms > maxVal) maxVal = rms;
  }
  for (let i = 0; i < len; i++) {
    env[i] = clamp01(env[i] / (maxVal * 0.72));
  }

  const phrases: VocalPhrase[] = [];
  let inPhrase = false;
  let startIdx = 0;
  let silentCount = 0;
  let peakVal = 0;
  let peakIdx = 0;

  for (let i = 0; i < len; i++) {
    const v = env[i];
    if (!inPhrase) {
      if (v > 0.14) {
        inPhrase = true;
        startIdx = i;
        silentCount = 0;
        peakVal = v;
        peakIdx = i;
      }
    } else {
      if (v > peakVal) {
        peakVal = v;
        peakIdx = i;
      }
      if (v < 0.09) {
        silentCount++;
        if (silentCount >= Math.round(0.35 * envelopeHz)) {
          const endIdx = i - silentCount;
          const dur = (endIdx - startIdx) / envelopeHz;
          if (dur >= 0.42) {
            phrases.push({
              index: phrases.length,
              startSec: startIdx / envelopeHz,
              endSec: endIdx / envelopeHz,
              peakSec: peakIdx / envelopeHz,
              energy: clamp01(peakVal),
            });
          }
          inPhrase = false;
        }
      } else {
        silentCount = 0;
      }
    }
  }
  if (inPhrase) {
    const endIdx = len - 1;
    if ((endIdx - startIdx) / envelopeHz >= 0.42) {
      phrases.push({
        index: phrases.length,
        startSec: startIdx / envelopeHz,
        endSec: endIdx / envelopeHz,
        peakSec: peakIdx / envelopeHz,
        energy: clamp01(peakVal),
      });
    }
  }

  return {
    envelopeHz,
    envelope: env,
    phrases: phrases.length > 4 ? phrases : buildProceduralFallbackPhrases(),
  };
}

function parseJawJson(text: string): JawFrameSample[] {
  const parsed = JSON.parse(text) as unknown;
  const out: JawFrameSample[] = [];

  if (Array.isArray(parsed)) {
    const defaultFps = 30;
    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i];
      if (typeof item === 'number') {
        out.push({ time: i / defaultFps, jaw: clamp01(item > 1.2 ? item / 12 : item) });
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const t =
          typeof obj.time === 'number'
            ? obj.time
            : typeof obj.t === 'number'
              ? obj.t
              : typeof obj.frame === 'number'
                ? obj.frame / defaultFps
                : i / defaultFps;
        const raw =
          typeof obj.jaw === 'number'
            ? obj.jaw
            : typeof obj.jawOpen === 'number'
              ? obj.jawOpen
              : typeof obj.value === 'number'
                ? obj.value
                : typeof obj.open === 'number'
                  ? obj.open
                  : typeof obj.amp === 'number'
                    ? obj.amp
                    : 0;
        out.push({ time: t, jaw: clamp01(raw > 1.2 ? raw / 12 : raw) });
      }
    }
  } else if (parsed && typeof parsed === 'object') {
    const root = parsed as Record<string, unknown>;
    const fps = typeof root.fps === 'number' && root.fps > 0 ? root.fps : 30;
    const arr =
      (Array.isArray(root.values) && root.values) ||
      (Array.isArray(root.frames) && root.frames) ||
      (Array.isArray(root.samples) && root.samples) ||
      (Array.isArray(root.jaw) && root.jaw) ||
      [];
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (typeof item === 'number') {
        out.push({ time: i / fps, jaw: clamp01(item > 1.2 ? item / 12 : item) });
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const t =
          typeof obj.time === 'number'
            ? obj.time
            : typeof obj.t === 'number'
              ? obj.t
              : i / fps;
        const raw =
          typeof obj.jaw === 'number'
            ? obj.jaw
            : typeof obj.jawOpen === 'number'
              ? obj.jawOpen
              : typeof obj.value === 'number'
                ? obj.value
                : typeof obj.open === 'number'
                  ? obj.open
                  : 0;
        out.push({ time: t, jaw: clamp01(raw > 1.2 ? raw / 12 : raw) });
      }
    }
  }
  out.sort((a, b) => a.time - b.time);
  return out;
}

export class AssetStore {
  public heroSplat: SplatCharacter | null = null;
  public perfSplat: SplatCharacter | null = null;
  public scientistSplats: [SplatCharacter | null, SplatCharacter | null, SplatCharacter | null] = [
    null,
    null,
    null,
  ];
  public lottySplat: SplatCharacter | null = null;
  public clips: LoadedClipsMap = {};

  public roomSplat: SplatMesh | null = null;
  public roomFloorOffsetY = 1.5;

  public videoElement: HTMLVideoElement | null = null;
  public audioElement: HTMLAudioElement | null = null;
  public vocalAudioElement: HTMLAudioElement | null = null;
  public videoTexture: THREE.VideoTexture | null = null;

  public vocalEnvelopeHz = 60;
  public vocalEnvelope: Float32Array | null = null;
  public vocalPhrases: VocalPhrase[] = buildProceduralFallbackPhrases();
  public jawSamples: JawFrameSample[] | null = null;
  public monarchStills: MonarchStill[] = [];
  public albumCovers: MonarchStill[] = [];
  public crowdGlbs: LoadedGlbModel[] = [];
  public baddieGlbs: LoadedGlbModel[] = [];
  public brandTextures: Partial<Record<BrandTextureKey, THREE.Texture>> = {};
  private monarchUrls: string[] = [];

  public status: AssetStatus = {
    heroModelName: null,
    heroType: 'none',
    perfModelName: null,
    scientistNames: [null, null, null],
    lottyModelName: null,
    crowdGlbCount: 0,
    crowdGlbNames: [],
    baddieGlbCount: 0,
    baddieGlbNames: [],
    brandTextureNames: { empire: null, hollywoodPack: null, lottydarko: null },
    clipsLoaded: [],
    roomName: null,
    roomType: 'fallback-gothic',
    roomFloorMeasuredY: -1.5,
    roomCaptureHeight: 1.5,
    roomSplatCount: 0,
    roomError: null,
    videoName: null,
    isVideoStream: false,
    vocalStemName: null,
    jawJsonName: null,
    monarchImageCount: 0,
    monarchImageNames: [],
    albumCoverCount: 0,
    albumCoverNames: [],
    notice: null,
    restoringFromDb: false,
    hasSavedCache: false,
  };

  private listeners = new Set<() => void>();

  constructor() {
    void this.preloadBundledMonarchStills();
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  private async loadImageElement(src: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  private sortAndSyncMonarchStills(): void {
    this.monarchStills.sort((a, b) =>
      a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }),
    );
    this.status.monarchImageCount = this.monarchStills.length;
    this.status.monarchImageNames = this.monarchStills.map((s) => s.filename);
  }

  private upsertMonarchStill(key: string, filename: string, img: HTMLImageElement): void {
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    const existingIdx = this.monarchStills.findIndex((s) => s.key === key || s.filename === filename);
    if (existingIdx >= 0) {
      this.monarchStills[existingIdx].texture.dispose();
      this.monarchStills[existingIdx] = { key, filename, image: img, texture: tex };
    } else {
      this.monarchStills.push({ key, filename, image: img, texture: tex });
    }
    this.sortAndSyncMonarchStills();
  }

  public async preloadBundledMonarchStills(): Promise<void> {
    const sorted = [...BUNDLED_MONARCH_STILLS].sort((a, b) =>
      a.key.localeCompare(b.key, undefined, { numeric: true, sensitivity: 'base' }),
    );
    await Promise.all(
      sorted.map(async ({ key, url }) => {
        if (this.monarchStills.some((s) => s.key === key)) return;
        const img = await this.loadImageElement(url);
        if (img && !this.monarchStills.some((s) => s.key === key)) {
          this.upsertMonarchStill(key, key, img);
        }
      }),
    );
    this.emit();
  }

  public async loadMonarchImageFiles(
    files: FileList | File[],
    persist = true,
  ): Promise<void> {
    const sorted = Array.from(files).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
    );
    const errors: string[] = [];
    for (const file of sorted) {
      try {
        const buf = await file.arrayBuffer();
        const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'image/jpeg' }));
        const img = await this.loadImageElement(url);
        if (!img) {
          URL.revokeObjectURL(url);
          errors.push(file.name);
          continue;
        }
        this.monarchUrls.push(url);
        const normKey = file.name.toLowerCase().replace(/_[0-9a-f]{6,}(\.[a-z0-9]+)$/i, '$1');
        this.upsertMonarchStill(normKey, file.name, img);
        if (persist) {
          await saveStoredAsset(`monarch:${file.name}`, file.name, file.type || 'image/jpeg', buf);
          this.status.hasSavedCache = true;
        }
      } catch {
        errors.push(file.name);
      }
    }
    if (errors.length) {
      this.status.notice = `Skipped unreadable image(s): ${errors.join(', ')}`;
    }
    this.emit();
  }

  public async loadAlbumCoverFiles(
    files: FileList | File[],
    persist = true,
  ): Promise<void> {
    const sorted = Array.from(files).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
    );
    for (const file of sorted) {
      try {
        const buf = await file.arrayBuffer();
        const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'image/jpeg' }));
        const img = await this.loadImageElement(url);
        if (!img) {
          URL.revokeObjectURL(url);
          continue;
        }
        this.monarchUrls.push(url);
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        const key = file.name.toLowerCase();
        const idx = this.albumCovers.findIndex((c) => c.key === key);
        if (idx >= 0) {
          this.albumCovers[idx].texture.dispose();
          this.albumCovers[idx] = { key, filename: file.name, image: img, texture: tex };
        } else {
          this.albumCovers.push({ key, filename: file.name, image: img, texture: tex });
        }
        if (persist) {
          await saveStoredAsset(`album:${file.name}`, file.name, file.type || 'image/jpeg', buf);
          this.status.hasSavedCache = true;
        }
      } catch {
        // Skip unreadable album cover file gracefully
      }
    }
    this.status.albumCoverCount = this.albumCovers.length;
    this.status.albumCoverNames = this.albumCovers.map((c) => c.filename);
    this.emit();
  }

  public evaluateVocalAndJaw(timeSec: number): {
    jawDeg: number;
    vocalEnergy: number;
    phraseIndex: number;
    inPhrase: boolean;
    currentPhrase: VocalPhrase | null;
    nextPhrase: VocalPhrase | null;
  } {
    let currentPhrase: VocalPhrase | null = null;
    let nextPhrase: VocalPhrase | null = null;
    let phraseIndex = 0;

    for (let i = 0; i < this.vocalPhrases.length; i++) {
      const p = this.vocalPhrases[i];
      if (timeSec >= p.startSec && timeSec <= p.endSec) {
        currentPhrase = p;
        phraseIndex = p.index;
        nextPhrase = this.vocalPhrases[i + 1] ?? null;
        break;
      }
      if (timeSec < p.startSec) {
        phraseIndex = Math.max(0, i - 1);
        nextPhrase = p;
        break;
      }
    }
    if (!currentPhrase && !nextPhrase && this.vocalPhrases.length > 0) {
      phraseIndex = this.vocalPhrases[this.vocalPhrases.length - 1].index;
    }

    let open01 = 0;
    if (this.jawSamples && this.jawSamples.length > 0) {
      const arr = this.jawSamples;
      let lo = 0;
      let hi = arr.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid].time < timeSec) lo = mid + 1;
        else hi = mid;
      }
      const idx = Math.max(0, lo - 1);
      const a = arr[idx];
      const b = arr[Math.min(arr.length - 1, idx + 1)];
      const span = Math.max(0.001, b.time - a.time);
      const u = clamp01((timeSec - a.time) / span);
      open01 = THREE.MathUtils.lerp(a.jaw, b.jaw, u);
    } else if (this.vocalEnvelope && this.vocalEnvelope.length > 0) {
      const fi = clamp01(timeSec / TOTAL_DURATION) * (this.vocalEnvelope.length - 1);
      const i0 = Math.floor(fi);
      const i1 = Math.min(this.vocalEnvelope.length - 1, i0 + 1);
      const rms = THREE.MathUtils.lerp(this.vocalEnvelope[i0], this.vocalEnvelope[i1], fi - i0);
      const syllablePulse = 0.65 + 0.35 * Math.abs(Math.sin(timeSec * 15.8));
      open01 = clamp01(rms * syllablePulse);
    } else if (currentPhrase) {
      const env = Math.sin(
        clamp01((timeSec - currentPhrase.startSec) / Math.max(0.15, currentPhrase.endSec - currentPhrase.startSec)) *
          Math.PI,
      );
      const syll =
        Math.pow(Math.abs(Math.sin(timeSec * 14.2 + Math.sin(timeSec * 3.1) * 1.4)), 1.6) *
        (0.55 + 0.45 * currentPhrase.energy);
      open01 = clamp01(env * syll);
    }

    const vocalEnergy = currentPhrase ? clamp01(open01 * 0.7 + currentPhrase.energy * 0.3) : open01 * 0.4;
    const jawDeg = THREE.MathUtils.clamp(open01 * 12.0, 0, 12.0);
    return {
      jawDeg,
      vocalEnergy,
      phraseIndex,
      inPhrase: Boolean(currentPhrase) || open01 > 0.16,
      currentPhrase,
      nextPhrase,
    };
  }

  public async hydrateFromIndexedDb(): Promise<void> {
    this.status.restoringFromDb = true;
    this.emit();
    try {
      const records = await getAllStoredAssets();
      if (records.length > 0) {
        this.status.hasSavedCache = true;
        const files = records.map((r) => new File([r.buffer], r.name, { type: r.type }));
        await this.loadAutoSortedFiles(files, false);
      }
    } catch {
      // Ignore hydration failure gracefully
    } finally {
      this.status.restoringFromDb = false;
      this.emit();
    }
  }

  public async clearCachedAssets(): Promise<void> {
    await clearStoredAssets();
    this.status.hasSavedCache = false;
    this.status.notice = 'Cleared saved IndexedDB asset cache.';
    this.emit();
  }

  public async loadAutoSortedFiles(
    files: FileList | File[],
    persist = true,
    zipDepth = 0,
  ): Promise<void> {
    const list = Array.from(files);
    if (list.length === 0) return;

    const animQueue: File[] = [];
    const imageQueue: File[] = [];
    const albumQueue: File[] = [];
    const crowdGlbQueue: File[] = [];
    const baddieGlbQueue: File[] = [];
    const errors: string[] = [];
    for (const file of list) {
      try {
        const lower = file.name.toLowerCase();
        const ext = lower.split('.').pop() ?? '';
        if (ext === 'zip' && zipDepth === 0) {
          await this.loadZipArchive(file, persist);
        } else if (ext === 'spz') {
          await this.loadRoomFile(file, persist);
        } else if (ext === 'vsplat') {
          const slot = classifyVsplatName(file.name);
          if (slot === 'scientist0') await this.loadScientistModelFile(file, 0, persist);
          else if (slot === 'scientist1') await this.loadScientistModelFile(file, 1, persist);
          else if (slot === 'scientist2') await this.loadScientistModelFile(file, 2, persist);
          else if (slot === 'performance') await this.loadModelFile(file, 'performance', persist);
          else await this.loadModelFile(file, 'hero', persist);
        } else if (ext === 'glb' || ext === 'gltf') {
          if (lower.includes('baddie')) {
            baddieGlbQueue.push(file);
          } else if (/(crowd|audience|person|pedestrian|fan|rider|player|people)/.test(lower)) {
            crowdGlbQueue.push(file);
          } else if (classifyAnimationClipName(file.name)) {
            animQueue.push(file);
          } else if (lower.includes('character') || lower.includes('fallback-model')) {
            await this.loadModelFile(file, 'hero', persist);
          } else {
            // Unclassified GLB (e.g. a real Meshy model inside a drop): probe for Mesh geometry first
            const handledAsMesh = await this.tryLoadUnclassifiedPersonGlb(file, persist);
            if (!handledAsMesh) animQueue.push(file);
          }
        } else if (ext === 'json') {
          await this.loadJawJsonFile(file, persist);
        } else if (file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(lower)) {
          if (!lower.includes('-bw') && /(empire|hollywood[-_ ]?sunshine|cigarette|pack|lottydarko)/.test(lower)) {
            await this.loadBrandTextureFile(file, persist);
          } else if (/(album|cover|plaque|vinyl|lp|sleeve)/.test(lower) && !lower.includes('-bw')) {
            albumQueue.push(file);
          } else {
            imageQueue.push(file);
          }
        } else if (file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac)$/i.test(lower)) {
          if (lower.includes('vocal') || lower.includes('stem') || lower.includes('acapella')) {
            await this.loadVocalStemFile(file, persist);
          } else {
            await this.loadMediaFile(file, persist);
          }
        } else if (file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(lower)) {
          await this.loadMediaFile(file, persist);
        }
      } catch (err) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (baddieGlbQueue.length > 0) {
      for (const f of baddieGlbQueue) {
        try { await this.loadPersonGlbFile(f, 'baddie', persist); } catch (err) { errors.push(err instanceof Error ? err.message : String(err)); }
      }
    }
    if (crowdGlbQueue.length > 0) {
      for (const f of crowdGlbQueue) {
        try { await this.loadPersonGlbFile(f, 'crowd', persist); } catch (err) { errors.push(err instanceof Error ? err.message : String(err)); }
      }
    }
    if (animQueue.length > 0) {
      try { await this.loadAnimationFiles(animQueue, persist); } catch (err) { errors.push(err instanceof Error ? err.message : String(err)); }
    }
    if (imageQueue.length > 0) {
      try { await this.loadMonarchImageFiles(imageQueue, persist); } catch (err) { errors.push(err instanceof Error ? err.message : String(err)); }
    }
    if (albumQueue.length > 0) {
      try { await this.loadAlbumCoverFiles(albumQueue, persist); } catch (err) { errors.push(err instanceof Error ? err.message : String(err)); }
    }
    if (errors.length) this.status.notice = `Loaded with ${errors.length} skipped file(s): ${errors.join(' | ')}`;
    this.emit();
  }

  public async loadZipArchive(file: File, persist = true): Promise<void> {
    const buf = new Uint8Array(await file.arrayBuffer());
    const entries = unzipSync(buf);
    const extracted: File[] = [];
    for (const [rawPath, bytes] of Object.entries(entries)) {
      if (!bytes || bytes.byteLength === 0) continue;
      if (rawPath.endsWith('/') || rawPath.includes('__MACOSX') || rawPath.split('/').pop()?.startsWith('._')) {
        continue;
      }
      const baseName = rawPath.split('/').pop() || rawPath;
      const lower = baseName.toLowerCase();
      if (!/\.(glb|gltf|vsplat|spz|jpg|jpeg|png|webp|mp3|wav|m4a|mp4|mov|webm|json)$/i.test(lower)) {
        continue;
      }
      const mime = lower.endsWith('.glb')
        ? 'model/gltf-binary'
        : lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
            ? 'image/jpeg'
            : lower.endsWith('.webp')
              ? 'image/webp'
              : 'application/octet-stream';
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      extracted.push(new File([copy.buffer], baseName, { type: mime }));
    }
    if (extracted.length > 0) {
      await this.loadAutoSortedFiles(extracted, persist, 1);
      this.status.notice = `Extracted ${extracted.length} asset(s) from ${file.name}`;
      this.emit();
    }
  }

  private normalizeLoadedGlbRoot(root: THREE.Group, targetHeight = 1.72): THREE.Group {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (!box.isEmpty()) {
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const h = Math.max(0.05, size.y);
      const scale = targetHeight / h;
      root.scale.multiplyScalar(scale);
      root.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(root);
      const scaledCenter = new THREE.Vector3();
      scaledBox.getCenter(scaledCenter);
      root.position.x -= scaledCenter.x;
      root.position.z -= scaledCenter.z;
      root.position.y -= scaledBox.min.y;
    }
    const wrapper = new THREE.Group();
    wrapper.add(root);
    return wrapper;
  }

  private async tryLoadUnclassifiedPersonGlb(file: File, persist: boolean): Promise<boolean> {
    const buf = await file.arrayBuffer();
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.parseAsync(buf, '');
      let hasMesh = false;
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) hasMesh = true;
      });
      if (!hasMesh) return false;
      const role: 'crowd' | 'baddie' = file.name.toLowerCase().includes('baddie') ? 'baddie' : 'crowd';
      this.storeLoadedPersonGlb(file.name, gltf.scene, gltf.animations, role);
      if (persist) {
        await saveStoredAsset(`${role}-glb:${file.name}`, file.name, file.type || 'model/gltf-binary', buf);
        this.status.hasSavedCache = true;
      }
      return true;
    } catch {
      return false;
    }
  }

  private storeLoadedPersonGlb(
    filename: string,
    scene: THREE.Group,
    animations: THREE.AnimationClip[],
    role: 'crowd' | 'baddie',
  ): void {
    const normalized = this.normalizeLoadedGlbRoot(scene, 1.72);
    const key = filename.toLowerCase();
    const list = role === 'baddie' ? this.baddieGlbs : this.crowdGlbs;
    const entry: LoadedGlbModel = { key, filename, scene: normalized, animations };
    const idx = list.findIndex((m) => m.key === key);
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);

    list.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }));
    if (role === 'baddie') {
      this.status.baddieGlbCount = list.length;
      this.status.baddieGlbNames = list.map((m) => m.filename);
    } else {
      this.status.crowdGlbCount = list.length;
      this.status.crowdGlbNames = list.map((m) => m.filename);
    }
  }

  public async loadPersonGlbFile(file: File, role: 'crowd' | 'baddie', persist = true): Promise<void> {
    const buf = await file.arrayBuffer();
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(buf, '');
    this.storeLoadedPersonGlb(file.name, gltf.scene, gltf.animations, role);
    if (persist) {
      await saveStoredAsset(`${role}-glb:${file.name}`, file.name, file.type || 'model/gltf-binary', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadBrandTextureFile(file: File, persist = true): Promise<void> {
    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'image/png' }));
    const img = await this.loadImageElement(url);
    if (!img) {
      URL.revokeObjectURL(url);
      return;
    }
    this.monarchUrls.push(url);
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;

    const lower = file.name.toLowerCase();
    const key: BrandTextureKey = lower.includes('empire')
      ? 'empire'
      : lower.includes('lottydarko')
        ? 'lottydarko'
        : 'hollywoodPack';

    this.brandTextures[key]?.dispose();
    this.brandTextures[key] = tex;
    this.status.brandTextureNames = { ...this.status.brandTextureNames, [key]: file.name };
    if (persist) {
      await saveStoredAsset(`brand:${key}:${file.name}`, file.name, file.type || 'image/png', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadModelFile(
    file: File,
    tier: 'hero' | 'performance' = 'hero',
    persist = true,
  ): Promise<void> {
    const ext = file.name.toLowerCase().split('.').pop();
    const buf = await file.arrayBuffer();

    if (ext === 'vsplat') {
      try {
        SplatEngine.shared.legacyRootRotation = true;
        const loader = new VSplatLoader();
        const splatChar = await loader.parseAsync(buf);
        if (tier === 'performance') {
          if (this.perfSplat) this.perfSplat.dispose();
          this.perfSplat = splatChar;
          this.status.perfModelName = file.name;
        } else {
          if (this.heroSplat) this.heroSplat.dispose();
          this.heroSplat = splatChar;
          this.lottySplat = splatChar; // same real character fills both slots
          this.status.lottyModelName = file.name;
          this.status.heroModelName = file.name;
          this.status.heroType = 'vsplat';
        }
        this.status.notice = null;
        if (persist) {
          await saveStoredAsset(`model:${tier}`, file.name, file.type, buf);
          this.status.hasSavedCache = true;
        }
        this.emit();
        return;
      } catch (err) {
        this.status.notice = `VSplat load failed (${file.name}): ${
          err instanceof Error ? err.message : 'invalid bundle'
        }`;
        this.emit();
        throw err;
      }
    }

    throw new Error('Load real .vsplat models only (procedural/GLB mannequins disabled).');
  }

  public async loadScientistModelFile(
    file: File,
    index: 0 | 1 | 2,
    persist = true,
  ): Promise<void> {
    const buf = await file.arrayBuffer();
    SplatEngine.shared.legacyRootRotation = true;
    const loader = new VSplatLoader();
    const splatChar = await loader.parseAsync(buf);
    this.scientistSplats[index]?.dispose();
    this.scientistSplats[index] = splatChar;
    const nextNames = [...this.status.scientistNames] as [string | null, string | null, string | null];
    nextNames[index] = file.name;
    this.status.scientistNames = nextNames;
    if (persist) {
      await saveStoredAsset(`scientist:${index}`, file.name, file.type, buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadLottyModelFile(file: File, persist = true): Promise<void> {
    const buf = await file.arrayBuffer();
    SplatEngine.shared.legacyRootRotation = true;
    const loader = new VSplatLoader();
    const splatChar = await loader.parseAsync(buf);
    this.lottySplat?.dispose();
    this.lottySplat = splatChar;
    this.status.lottyModelName = file.name;
    if (persist) {
      await saveStoredAsset('model:lotty', file.name, file.type, buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadAnimationFiles(
    files: FileList | File[],
    persist = true,
  ): Promise<void> {
    const clipLoader = new SplatClipLoader();
    const list = Array.from(files);
    const clipErrors:string[]=[];
    for (const file of list) { try {
      const key = classifyAnimationClipName(file.name);
      if (!key) continue; // unknown clip: never guess it into standingIdle
      const buf = await file.arrayBuffer();
      const clip = await clipLoader.parseAsync(buf);
      this.clips[key]?.dispose();
      this.clips[key] = clip;
      if (persist) {
        await saveStoredAsset(`clip:${key}:${file.name}`, file.name, file.type, buf);
        this.status.hasSavedCache = true;
      }
    } catch(err){ clipErrors.push(`${file.name}: ${err instanceof Error?err.message:String(err)}`); } }
    if(clipErrors.length) this.status.notice=`Skipped clip(s): ${clipErrors.join(' | ')}`;
    this.status.clipsLoaded = Object.entries(this.clips)
      .filter(([, v]) => Boolean(v))
      .map(([k]) => k as ClipKey);
    this.emit();
  }

  public async loadRoomFile(file: File, persist = true): Promise<void> {
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext !== 'spz') {
      const errMsg = `Unsupported room format ".${ext ?? ''}". Load an .spz Gaussian-splat room (e.g. broll-15-pinoc-bedroom.spz).`;
      this.status.roomError = errMsg;
      this.emit();
      throw new Error(errMsg);
    }

    try {
      const buf = await file.arrayBuffer();
      const spzLoader = new SplatSPZLoader();
      const mesh = await spzLoader.parseAsync(buf, file.name);
      mesh.renderOrder = -1;

      const measured = measureSpzFloorAndCapture(mesh);

      if (this.roomSplat) {
        this.roomSplat.dispose();
      }
      this.roomSplat = mesh;
      this.roomFloorOffsetY = -measured.floorY;

      this.status.roomName = file.name;
      this.status.roomType = 'spz';
      this.status.roomFloorMeasuredY = Number(measured.floorY.toFixed(3));
      this.status.roomCaptureHeight = Number(measured.captureHeight.toFixed(3));
      this.status.roomSplatCount = measured.count;
      this.status.roomError = null;
      this.status.notice = null;
      if (persist) {
        await saveStoredAsset('room:spz', file.name, file.type, buf);
        this.status.hasSavedCache = true;
      }
      this.emit();
    } catch (err) {
      const errMsg = `SPZ room load failed (${file.name}): ${
        err instanceof Error ? err.message : String(err)
      }`;
      this.status.roomError = errMsg;
      this.emit();
      throw new Error(errMsg);
    }
  }

  public async loadJawJsonFile(file: File, persist = true): Promise<void> {
    const text = await file.text();
    const samples = parseJawJson(text);
    this.jawSamples = samples;
    this.status.jawJsonName = file.name;
    if (persist) {
      const buf = new TextEncoder().encode(text).buffer;
      await saveStoredAsset('jaw:json', file.name, file.type || 'application/json', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadVocalStemFile(file: File, persist = true): Promise<void> {
    const buf = await file.arrayBuffer();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(buf.slice(0));
        const res = extractVocalEnvelopeAndPhrases(decoded);
        this.vocalEnvelopeHz = res.envelopeHz;
        this.vocalEnvelope = res.envelope;
        this.vocalPhrases = res.phrases;
        await ctx.close().catch(() => {});
      }
    } catch {
      // Keep fallback phrase map if browser cannot decode codec offline
    }

    if (this.vocalAudioElement) {
      this.vocalAudioElement.pause();
      URL.revokeObjectURL(this.vocalAudioElement.src);
    }
    const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'audio/wav' }));
    const a = document.createElement('audio');
    a.src = url;
    a.preload = 'auto';
    a.load();
    this.vocalAudioElement = a;
    this.status.vocalStemName = file.name;

    if (persist) {
      await saveStoredAsset('vocal:stem', file.name, file.type, buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadMediaFile(file: File, persist = true): Promise<HTMLMediaElement> {
    this.clearMedia();
    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: file.type }));
    const isVideo =
      file.type.startsWith('video/') ||
      /\.(mp4|mov|webm|m4v)$/i.test(file.name);

    if (persist && buf.byteLength < 140 * 1024 * 1024) {
      await saveStoredAsset('media:main', file.name, file.type, buf);
      this.status.hasSavedCache = true;
    }

    if (isVideo) {
      const video = document.createElement('video');
      video.src = url;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      video.load();

      const vTex = new THREE.VideoTexture(video);
      vTex.colorSpace = THREE.SRGBColorSpace;
      vTex.minFilter = THREE.LinearFilter;
      vTex.magFilter = THREE.LinearFilter;

      this.videoElement = video;
      this.videoTexture = vTex;
      this.status.videoName = file.name;
      this.status.isVideoStream = true;
      this.emit();
      return video;
    } else {
      const audio = document.createElement('audio');
      audio.src = url;
      audio.preload = 'auto';
      audio.load();
      this.audioElement = audio;
      this.status.videoName = file.name;
      this.status.isVideoStream = false;
      this.emit();
      return audio;
    }
  }

  public clearMedia(): void {
    if (this.videoTexture) {
      this.videoTexture.dispose();
      this.videoTexture = null;
    }
    if (this.videoElement) {
      this.videoElement.pause();
      URL.revokeObjectURL(this.videoElement.src);
      this.videoElement = null;
    }
    if (this.audioElement) {
      this.audioElement.pause();
      URL.revokeObjectURL(this.audioElement.src);
      this.audioElement = null;
    }
    this.status.videoName = null;
    this.status.isVideoStream = false;
  }

  public dispose(): void {
    this.clearMedia();
    if (this.vocalAudioElement) {
      this.vocalAudioElement.pause();
      URL.revokeObjectURL(this.vocalAudioElement.src);
      this.vocalAudioElement = null;
    }
    this.heroSplat?.dispose();
    this.perfSplat?.dispose();
    this.scientistSplats.forEach((s) => s?.dispose());
    if(this.lottySplat!==this.heroSplat) this.lottySplat?.dispose();
    this.roomSplat?.dispose();
    Object.values(this.clips).forEach((c) => c?.dispose());
    this.monarchStills.forEach((s) => s.texture.dispose());
    this.monarchStills = [];
    this.albumCovers.forEach((s) => s.texture.dispose());
    this.albumCovers = [];
    Object.values(this.brandTextures).forEach((t) => t?.dispose());
    this.brandTextures = {};
    this.crowdGlbs = [];
    this.baddieGlbs = [];
    this.monarchUrls.forEach((u) => URL.revokeObjectURL(u));
    this.monarchUrls = [];
  }
}
