import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import {
  VSplatLoader,
  SplatClipLoader,
  SplatCharacter,
  SplatClip,
  SplatEngine,
  SplatMesh,
} from '@viggle/splat-engine-three';
import { parseSpzWithLocalDecoder } from './localSpzLoader';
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

export interface NamedTextureEntry {
  key: string;
  filename: string;
  texture: THREE.Texture;
  width?: number;
  height?: number;
}

export interface PbrTextureSet {
  baseName: string;
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  emissiveMap?: THREE.Texture;
  aoMap?: THREE.Texture;
}

export interface EmpireStudioAssets {
  glb: LoadedGlbModel | null;
  glbName: string | null;
  alphaImg: HTMLImageElement | null;
  maskImg: HTMLImageElement | null;
  originalImg: HTMLImageElement | null;
  alphaName: string | null;
  maskName: string | null;
  originalName: string | null;
  referenceName: string | null;
}

export interface FailedAssetEntry {
  name: string;
  reason: string;
}

const BUNDLED_GEMINI_GRAPHICS: readonly { key: string; url: string }[] = [
  { key: 'ps2_ghetto_storefronts.jpg', url: '/assets/gemini/ps2_ghetto_storefronts.jpg' },
  { key: 'ps2_arcade_mall_front.jpg', url: '/assets/gemini/ps2_arcade_mall_front.jpg' },
  { key: 'ps2_subway_supertube.jpg', url: '/assets/gemini/ps2_subway_supertube.jpg' },
  { key: 'ps2_underwater_mall.jpg', url: '/assets/gemini/ps2_underwater_mall.jpg' },
  { key: 'ps2_scary_dragonfly_wing.jpg', url: '/assets/gemini/ps2_scary_dragonfly_wing.jpg' },
  { key: 'ps2_rooftop_alley_grime.jpg', url: '/assets/gemini/ps2_rooftop_alley_grime.jpg' },
  { key: 'ps2_earth_night_lights.jpg', url: '/assets/gemini/ps2_earth_night_lights.jpg' },
  { key: 'ps2_dirtbike_motocross.jpg', url: '/assets/gemini/ps2_dirtbike_motocross.jpg' },
  { key: 'ps2_ghetto_neon_mural.jpg', url: '/assets/gemini/ps2_ghetto_neon_mural.jpg' },
];

const BUNDLED_REFERENCE_SKETCHES: readonly string[] = [
  '01-raindrops-vibrant-sketches.webp',
  '02-astroworld-energy-sketches.webp',
  '03-dirt-bikes-south-la.webp',
  '04-ideas-pitch-sketches.webp',
  '05-empire-elevator-intro.webp',
  '06-intro-chain-simple.webp',
  '07-intro-ps2-pitch.webp',
];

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

const BUNDLED_SIGN_TEXTURES: readonly { key: string; url: string }[] = [
  { key: 'sign-arcade.png', url: '/assets/signs/sign-arcade.png' },
  { key: 'sign-arg-management.png', url: '/assets/signs/sign-arg-management.png' },
  { key: 'sign-arg-repeat.png', url: '/assets/signs/sign-arg-repeat.png' },
  { key: 'sign-city-set.png', url: '/assets/signs/sign-city-set.png' },
  { key: 'sign-executive-produced-alexander-clark.png', url: '/assets/signs/sign-executive-produced-alexander-clark.png' },
  { key: 'sign-hollywood-sunshine-blimp.png', url: '/assets/signs/sign-hollywood-sunshine-blimp.png' },
  { key: 'sign-mall.png', url: '/assets/signs/sign-mall.png' },
  { key: 'sign-subway-supertube.png', url: '/assets/signs/sign-subway-supertube.png' },
  { key: 'sign-underwater-mall.png', url: '/assets/signs/sign-underwater-mall.png' },
  { key: 'sign-written-and-composed-by-lottydarko.png', url: '/assets/signs/sign-written-and-composed-by-lottydarko.png' },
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
  empireVideoName: string | null;
  argVideoName: string | null;
  brandTextureNames: Record<BrandTextureKey, string | null>;
  signAssetCount: number;
  signAssetNames: string[];
  geminiGraphicsCount: number;
  geminiGraphicsNames: string[];
  animatedMarqueeCount: number;
  clipsLoaded: ClipKey[];
  roomName: string | null;
  roomType: 'fallback-gothic' | 'spz';
  roomFloorMeasuredY: number;
  roomCaptureHeight: number;
  roomSplatCount: number;
  roomError: string | null;
  heroError: string | null;
  videoName: string | null;
  audioName: string | null;
  isVideoStream: boolean;
  vocalStemName: string | null;
  jawJsonName: string | null;
  monarchImageCount: number;
  monarchImageNames: string[];
  albumCoverCount: number;
  albumCoverNames: string[];
  propGlbCount: number;
  propGlbNames: string[];
  customTextureCount: number;
  customTextureNames: string[];
  sketchRefCount: number;
  sketchRefNames: string[];
  dirtbikeCount: number;
  dirtbikeNames: string[];
  dirtbikeRiderCount: number;
  dirtbikeRiderNames: string[];
  courtCount: number;
  courtNames: string[];
  hdriCount: number;
  hdriNames: string[];
  skyCount: number;
  skyNames: string[];
  skylineCount: number;
  skylineNames: string[];
  pbrCount: number;
  pbrNames: string[];
  pbrDimensions: Record<string, string>;
  spriteCount: number;
  spriteNames: string[];
  infraGlbCount: number;
  infraGlbNames: string[];
  empireStudioReady: boolean;
  empireStudioNames: string[];
  failedFiles: FailedAssetEntry[];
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

  public empireVideoElement: HTMLVideoElement | null = null;
  public empireVideoTexture: THREE.VideoTexture | null = null;
  public argVideoElement: HTMLVideoElement | null = null;
  public argVideoTexture: THREE.VideoTexture | null = null;

  public vocalEnvelopeHz = 60;
  public vocalEnvelope: Float32Array | null = null;
  public vocalPhrases: VocalPhrase[] = buildProceduralFallbackPhrases();
  public jawSamples: JawFrameSample[] | null = null;
  public monarchStills: MonarchStill[] = [];
  public albumCovers: MonarchStill[] = [];
  public crowdGlbs: LoadedGlbModel[] = [];
  public baddieGlbs: LoadedGlbModel[] = [];
  public propGlbs: LoadedGlbModel[] = [];
  public dirtbikeGlbs: LoadedGlbModel[] = [];
  public dirtbikeRiderGlbs: LoadedGlbModel[] = [];
  public courtGlbs: LoadedGlbModel[] = [];
  public brandTextures: Partial<Record<BrandTextureKey, THREE.Texture>> = {};
  public signTextures: NamedTextureEntry[] = [];
  public geminiTextures: Record<string, THREE.Texture> = {};
  public customTextures: NamedTextureEntry[] = [];
  public hdriTextures: NamedTextureEntry[] = [];
  public skyTextures: NamedTextureEntry[] = [];
  public skylineTextures: NamedTextureEntry[] = [];
  public pbrTextures: Record<string, NamedTextureEntry> = {};
  public spriteTextures: NamedTextureEntry[] = [];
  public infraGlbs: Record<string, LoadedGlbModel> = {};
  public empireStudio: EmpireStudioAssets = {
    glb: null,
    glbName: null,
    alphaImg: null,
    maskImg: null,
    originalImg: null,
    alphaName: null,
    maskName: null,
    originalName: null,
    referenceName: null,
  };
  public referenceSketches: string[] = [...BUNDLED_REFERENCE_SKETCHES];
  private monarchUrls: string[] = [];
  private gltfResourceUrls = new Map<string, string>();
  private gltfResourceBlobUrls: string[] = [];
  private fileRelPaths = new WeakMap<File, string>();
  private empireVideoUrl: string | null = null;
  private argVideoUrl: string | null = null;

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
    empireVideoName: null,
    argVideoName: null,
    brandTextureNames: { empire: null, hollywoodPack: null, lottydarko: null },
    signAssetCount: 0,
    signAssetNames: [],
    geminiGraphicsCount: 0,
    geminiGraphicsNames: [],
    animatedMarqueeCount: 5,
    clipsLoaded: [],
    roomName: null,
    roomType: 'fallback-gothic',
    roomFloorMeasuredY: -1.5,
    roomCaptureHeight: 1.5,
    roomSplatCount: 0,
    roomError: null,
    heroError: null,
    videoName: null,
    audioName: null,
    isVideoStream: false,
    vocalStemName: null,
    jawJsonName: null,
    monarchImageCount: 0,
    monarchImageNames: [],
    albumCoverCount: 0,
    albumCoverNames: [],
    propGlbCount: 0,
    propGlbNames: [],
    customTextureCount: 0,
    customTextureNames: [],
    sketchRefCount: BUNDLED_REFERENCE_SKETCHES.length,
    sketchRefNames: [...BUNDLED_REFERENCE_SKETCHES],
    dirtbikeCount: 0,
    dirtbikeNames: [],
    dirtbikeRiderCount: 0,
    dirtbikeRiderNames: [],
    courtCount: 0,
    courtNames: [],
    hdriCount: 0,
    hdriNames: [],
    skyCount: 0,
    skyNames: [],
    skylineCount: 0,
    skylineNames: [],
    pbrCount: 0,
    pbrNames: [],
    pbrDimensions: {},
    spriteCount: 0,
    spriteNames: [],
    infraGlbCount: 0,
    infraGlbNames: [],
    empireStudioReady: false,
    empireStudioNames: [],
    failedFiles: [],
    notice: null,
    restoringFromDb: false,
    hasSavedCache: false,
  };

  private listeners = new Set<() => void>();
  private maxAniso = 4;
  private ktx2Loader: KTX2Loader | null = null;

  constructor() {
    void this.preloadBundledMonarchStills();
    void this.preloadBundledGeminiGraphics();
    void this.preloadBundledSignTextures();
  }

  public setRenderer(renderer: THREE.WebGLRenderer): void {
    this.maxAniso = Math.max(1, renderer.capabilities.getMaxAnisotropy());
    if (!this.ktx2Loader) {
      this.ktx2Loader = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer);
    } else {
      this.ktx2Loader.detectSupport(renderer);
    }
    for (const p of Object.values(this.pbrTextures)) {
      p.texture.anisotropy = this.maxAniso;
      p.texture.needsUpdate = true;
    }
  }

  private dracoLoader: DRACOLoader | null = null;

  private static readonly NEUTRAL_GLTF_TEXTURE_FALLBACK =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO4cuUKAAT8An1D0+G7AAAAAElFTkSuQmCC';

  private normalizeRelPath(rawPath: string): string {
    let decoded = rawPath;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      // Keep rawPath if URI decoding fails
    }
    const parts: string[] = [];
    for (const seg of decoded.replace(/\\/g, '/').split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (parts.length > 0) parts.pop();
      } else {
        parts.push(seg.toLowerCase());
      }
    }
    return parts.join('/');
  }

  private getFileRelPath(file: File): string {
    return (
      this.fileRelPaths.get(file) ||
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name
    );
  }

  private getGltfBaseDir(file: File): string {
    const clean = this.normalizeRelPath(this.getFileRelPath(file));
    const idx = clean.lastIndexOf('/');
    return idx >= 0 ? clean.slice(0, idx + 1) : '';
  }

  private registerGltfResource(relPath: string, blobUrl: string): void {
    const clean = this.normalizeRelPath(relPath);
    if (!clean) return;
    this.gltfResourceUrls.set(clean, blobUrl);
    const base = clean.split('/').pop() || clean;
    if (base && !this.gltfResourceUrls.has(base)) {
      this.gltfResourceUrls.set(base, blobUrl);
    }
  }

  private resolveGltfResourceUrl(rawUrl: string): string | null {
    const clean = this.normalizeRelPath(rawUrl);
    if (!clean) return null;
    const exact = this.gltfResourceUrls.get(clean);
    if (exact) return exact;
    for (const [k, blobUrl] of this.gltfResourceUrls.entries()) {
      if (k === clean || k.endsWith('/' + clean)) {
        return blobUrl;
      }
    }
    const base = clean.split('/').pop() || clean;
    const byBase = this.gltfResourceUrls.get(base);
    if (byBase) return byBase;
    for (const [k, blobUrl] of this.gltfResourceUrls.entries()) {
      if (k.split('/').pop() === base) {
        return blobUrl;
      }
    }
    return null;
  }

  private isGltfCompanionResource(relLower: string, baseLower: string, ext: string): boolean {
    if (ext === 'bin' || ext === 'ktx2') return true;
    if (!/\.(png|jpg|jpeg|webp)$/i.test(baseLower)) return false;
    if (/(^|\/)textures\//i.test(relLower)) return true;
    return /^(colormap|color[-_ ]?map|palette|atlas|albedo|base[-_ ]?color|diffuse)([-_.]|$)/i.test(
      baseLower,
    );
  }

  private createGltfLoader(): GLTFLoader {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
      if (/^(blob:|data:|https?:)/i.test(url) || url.startsWith('/draco/') || url.startsWith('/assets/')) {
        return url;
      }
      const resolved = this.resolveGltfResourceUrl(url);
      if (resolved) return resolved;
      if (/\.(png|jpe?g|webp|gif|bmp)(\?.*)?$/i.test(url)) {
        console.warn(`[AssetStore] Missing external GLTF texture "${url}"; using neutral fallback texture.`);
        return AssetStore.NEUTRAL_GLTF_TEXTURE_FALLBACK;
      }
      return url;
    });
    const loader = new GLTFLoader(manager);
    if (!this.dracoLoader) {
      this.dracoLoader = new DRACOLoader();
      this.dracoLoader.setDecoderPath('/draco/');
    }
    loader.setDRACOLoader(this.dracoLoader);
    return loader;
  }

  public getInfraGlb(nameFragment: string): LoadedGlbModel | null {
    const q = nameFragment.toLowerCase();
    for (const [k, v] of Object.entries(this.infraGlbs)) {
      if (k.includes(q)) return v;
    }
    return null;
  }

  public getSkyTexture(nameFragment?: string): THREE.Texture | null {
    if (this.skyTextures.length === 0) return null;
    if (!nameFragment) return this.skyTextures[0].texture;
    const q = nameFragment.toLowerCase();
    return (this.skyTextures.find((s) => s.key.includes(q)) ?? this.skyTextures[0]).texture;
  }

  public getSkylineTexture(nameFragment?: string): THREE.Texture | null {
    if (this.skylineTextures.length === 0) return null;
    if (!nameFragment) return this.skylineTextures[0].texture;
    const q = nameFragment.toLowerCase();
    return (this.skylineTextures.find((s) => s.key.includes(q)) ?? this.skylineTextures[0]).texture;
  }

  public getSpriteTexture(nameFragment?: string): THREE.Texture | null {
    if (this.spriteTextures.length === 0) return null;
    if (!nameFragment) return this.spriteTextures[0].texture;
    const q = nameFragment.toLowerCase();
    return (this.spriteTextures.find((s) => s.key.includes(q)) ?? this.spriteTextures[0]).texture;
  }

  public getPbrTexture(nameFragment: string): THREE.Texture | null {
    const q = nameFragment.toLowerCase();
    for (const [k, entry] of Object.entries(this.pbrTextures)) {
      if (k.includes(q)) return entry.texture;
    }
    const customMatch = this.customTextures.find((t) => t.key.includes(q));
    return customMatch ? customMatch.texture : null;
  }

  public getPbrSet(prefixFragment: string): PbrTextureSet {
    const q = prefixFragment.toLowerCase();
    const set: PbrTextureSet = { baseName: prefixFragment };
    const entries = [
      ...Object.values(this.pbrTextures),
      ...this.customTextures,
    ];
    for (const entry of entries) {
      if (!entry.key.includes(q)) continue;
      if (/(normal|nor_gl|nrm)/.test(entry.key)) set.normalMap = set.normalMap ?? entry.texture;
      else if (/(rough|rgh)/.test(entry.key)) set.roughnessMap = set.roughnessMap ?? entry.texture;
      else if (/(emissive|emit|glow|illum)/.test(entry.key)) set.emissiveMap = set.emissiveMap ?? entry.texture;
      else if (/(\bao\b|_ao\.|ambient)/.test(entry.key)) set.aoMap = set.aoMap ?? entry.texture;
      else set.map = set.map ?? entry.texture;
    }
    return set;
  }

  public getPrimaryHdri(): THREE.Texture | null {
    if (this.hdriTextures.length === 0) return null;
    const preferred = this.hdriTextures.find((h) => /kloppenheim|kloofendal|night|storm|overcast/i.test(h.key));
    return (preferred ?? this.hdriTextures[0]).texture;
  }

  public getMissingAssetReport(scope: 'all' | 'intro' | 'dirtbikes' | 'empire3d' | 'stairs' | 'lowrider' = 'all'): {
    missingCritical: string[];
    missingRecommended: string[];
  } {
    const missingCritical: string[] = [];
    const missingRecommended: string[] = [];
    const signKeys = new Set(this.signTextures.map((s) => s.key));
    const pbrKeys = new Set(Object.keys(this.pbrTextures).map((k) => k.toLowerCase()));

    const requiredBundledSigns = [
      'sign-arcade.png',
      'sign-arg-management.png',
      'sign-arg-repeat.png',
      'sign-city-set.png',
      'sign-executive-produced-alexander-clark.png',
      'sign-hollywood-sunshine-blimp.png',
      'sign-mall.png',
      'sign-subway-supertube.png',
      'sign-underwater-mall.png',
      'sign-written-and-composed-by-lottydarko.png',
    ];
    for (const s of requiredBundledSigns) {
      if (!signKeys.has(s)) missingCritical.push(s);
    }

    if (!this.audioElement && !this.videoElement) missingCritical.push('raindrops-2.wav');
    if (scope !== 'empire3d' && scope !== 'stairs' && scope !== 'lowrider') {
      if (!this.heroSplat && !this.lottySplat) missingCritical.push('hero.vsplat / lotty.vsplat');
      if (!this.clips.standingIdle) missingRecommended.push('standing-idle.glb');
    }

    if (scope === 'all' || scope === 'empire3d') {
      if (!this.empireStudio.glb && !this.empireStudio.alphaImg && !this.empireStudio.maskImg) {
        missingCritical.push('empire-logo-3d.glb / empire-logo-alpha-2048.png');
      }
      if (!this.empireStudio.maskImg) missingRecommended.push('empire-logo-mask-2048.png');
      if (!this.empireStudio.originalImg) missingRecommended.push('empire-logo-transparent-original.png');
    }

    if (scope === 'all' || scope === 'intro') {
      if (!this.empireVideoTexture) missingCritical.push('empire-intro-v2.mp4');
      if (!this.argVideoTexture) missingCritical.push('sign-arg-management-90s.mp4');
      if (this.baddieGlbs.length === 0) missingCritical.push('baddie-blonde-phone-meshy.glb');
      if (this.crowdGlbs.length === 0) missingCritical.push('crowd-*.glb');

      const infraKeys = new Set(Object.keys(this.infraGlbs));
      if (![...infraKeys].some((k) => k.includes('viaduct'))) missingRecommended.push('model-viaduct-span.glb');
      if (![...infraKeys].some((k) => k.includes('guard-rail'))) missingRecommended.push('model-guard-rail-section.glb');
      if (![...infraKeys].some((k) => k.includes('metro-driving') || k.includes('train-subway'))) {
        missingRecommended.push('model-metro-driving-car.glb');
      }
      if (![...infraKeys].some((k) => k.includes('tunnel-portal'))) missingRecommended.push('model-tunnel-portal-slab-track.glb');
      if (this.skyTextures.length === 0) {
        missingRecommended.push('sky-*.jpg');
      }
      if (this.skylineTextures.length === 0) {
        missingRecommended.push('skyline-dark-night-manila.jpg');
      }
      const trainPbrFiles = [
        'subway-car-side-8k-diffuse.jpg',
        'subway-car-side-8k-emissive.jpg',
        'train-steel-plate-4k-diffuse.jpg',
        'train-steel-plate-4k-normal.jpg',
        'train-steel-plate-4k-roughness.jpg',
        'train-grime-rusty-4k-diffuse.jpg',
        'train-grime-rusty-4k-normal.jpg',
        'train-grime-rusty-4k-roughness.jpg',
        'tunnel-cracked-concrete-4k-diffuse.jpg',
        'tunnel-cracked-concrete-4k-normal.jpg',
        'tunnel-cracked-concrete-4k-roughness.jpg',
        'tunnel-factory-wall-4k-diffuse.jpg',
        'tunnel-factory-wall-4k-normal.jpg',
        'tunnel-factory-wall-4k-roughness.jpg',
      ];
      for (const f of trainPbrFiles) {
        const stem = f.replace(/\.(jpg|jpeg|png|ktx2)$/i, '');
        if (![...pbrKeys].some((k) => k.includes(stem))) {
          missingRecommended.push(f);
        }
      }
    }

    if (scope === 'all' || scope === 'lowrider') {
      if (this.skyTextures.length === 0) missingRecommended.push('kloofendal_48d_partly_cloudy_night_4k.jpg');
      const roadFiles = [
        'tex-dark-asphalt-diffuse.jpg',
        'tex-dark-asphalt-normal.jpg',
        'tex-dark-asphalt-roughness.jpg',
      ];
      for (const rf of roadFiles) {
        const stem = rf.replace(/\.jpg$/i, '');
        if (![...pbrKeys].some((k) => k.includes(stem))) missingRecommended.push(rf);
      }
      if (![...pbrKeys].some((k) => k.includes('facade'))) missingRecommended.push('facade-01-diffuse.jpg');
      if (this.crowdGlbs.length === 0) missingRecommended.push('crowd-*.glb');
    }

    if (scope === 'all' || scope === 'intro' || scope === 'dirtbikes') {
      if (this.dirtbikeGlbs.length === 0) missingCritical.push('prop-dirt-bike-meshy.glb');
      if (this.dirtbikeRiderGlbs.length === 0) missingCritical.push('prop-dirt-bike-rider-meshy.glb');
    }

    return { missingCritical, missingRecommended };
  }

  public async preloadSceneAssets(): Promise<void> {
    await Promise.all([
      this.preloadBundledMonarchStills(),
      this.preloadBundledGeminiGraphics(),
      this.preloadBundledSignTextures(),
    ]);
  }

  public async seekBrandVideosToTime(timeSec: number): Promise<void> {
    const seekOne = async (video: HTMLVideoElement | null, tex: THREE.VideoTexture | null) => {
      if (!video || !Number.isFinite(video.duration) || video.duration <= 0.05) return;
      const target = ((timeSec % video.duration) + video.duration) % video.duration;
      if (Math.abs(video.currentTime - target) < 0.03) return;
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener('seeked', finish);
          if (tex) tex.needsUpdate = true;
          resolve();
        };
        video.addEventListener('seeked', finish, { once: true });
        setTimeout(finish, 280);
        try {
          video.currentTime = target;
        } catch {
          finish();
        }
      });
    };
    await Promise.all([
      seekOne(this.empireVideoElement, this.empireVideoTexture),
      seekOne(this.argVideoElement, this.argVideoTexture),
    ]);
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

  public async preloadBundledGeminiGraphics(): Promise<void> {
    await Promise.all(
      BUNDLED_GEMINI_GRAPHICS.map(async ({ key, url }) => {
        if (this.geminiTextures[key]) return;
        const img = await this.loadImageElement(url);
        if (img && !this.geminiTextures[key]) {
          const tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.needsUpdate = true;
          this.geminiTextures[key] = tex;
        }
      }),
    );
    const names = Object.keys(this.geminiTextures).sort();
    this.status.geminiGraphicsCount = names.length;
    this.status.geminiGraphicsNames = names;
    this.emit();
  }

  public async preloadBundledSignTextures(): Promise<void> {
    await Promise.all(
      BUNDLED_SIGN_TEXTURES.map(async ({ key, url }) => {
        if (this.signTextures.some((s) => s.key === key)) return;
        const img = await this.loadImageElement(url);
        if (img && !this.signTextures.some((s) => s.key === key)) {
          const tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.needsUpdate = true;
          this.signTextures.push({ key, filename: key, texture: tex });
        }
      }),
    );
    this.signTextures.sort((a, b) =>
      a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }),
    );
    this.status.signAssetCount = this.signTextures.length;
    this.status.signAssetNames = this.signTextures.map((s) => s.filename);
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
        const files = records.map((r) => {
          const relPath = r.key.startsWith('gltf-res:') ? r.key.slice('gltf-res:'.length) : r.name;
          const baseName = relPath.split('/').pop() || r.name;
          const f = new File([r.buffer], baseName, { type: r.type });
          if (relPath !== baseName) {
            this.fileRelPaths.set(f, relPath);
          }
          return f;
        });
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
    this.status.pbrDimensions = {};
    this.status.failedFiles = [];
    this.status.notice = 'Cleared saved IndexedDB asset cache.';
    this.emit();
  }

  private isReferenceSketchName(lower: string): boolean {
    if (/(^|[^a-z])sketch(es)?([^a-z]|$)/i.test(lower)) return true;
    return /(^|\/)(0[1-7][-_]|ideas[-_ ]?pitch|astroworld[-_ ]?energy|intro[-_ ]?chain|intro[-_ ]?ps2|empire[-_ ]?elevator|dirt[-_ ]?bikes[-_ ]?south[-_ ]?la|reference[-_ ])/.test(
      lower,
    );
  }

  private isEmpireStudioFilename(lower: string): boolean {
    return (
      /empire[-_ ]logo[-_ ]?(alpha|mask|transparent)/i.test(lower) ||
      /empire_distribution_logo/i.test(lower)
    );
  }

  private isInfraGlbFilename(lower: string): boolean {
    return (
      /^model[-_]/i.test(lower) ||
      /(viaduct|guard[-_ ]?rail|barrier|streetlight|traffic[-_ ]?cone|metro[-_ ]?driving|high[-_ ]?speed[-_ ]?power|train[-_ ]?subway|train[-_ ]?track|rail[-_ ]?track|tunnel[-_ ]?portal|signal[-_ ]?gantry)/.test(
        lower,
      )
    );
  }

  private isPbrRealismTextureFilename(lower: string): boolean {
    return /^(facade|ground|subway[-_ ]?car[-_ ]?side|train|tunnel|tex-metal|tex-all-metal|tex-road|tex-asphalt|tex-dark-asphalt|tex-concrete|tex-roof|tex-brick|tex-plaster|tex-tiles|tex-corrugated)[-_]/i.test(
      lower,
    );
  }

  public async loadAutoSortedFiles(
    files: FileList | File[],
    persist = true,
    zipDepth = 0,
  ): Promise<void> {
    const list = Array.from(files).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
    );
    if (list.length === 0) return;

    const animQueue: File[] = [];
    const imageQueue: File[] = [];
    const albumQueue: File[] = [];
    const crowdGlbQueue: File[] = [];
    const baddieGlbQueue: File[] = [];
    const propGlbQueue: File[] = [];
    const infraGlbQueue: File[] = [];
    const dirtbikeGlbQueue: File[] = [];
    const dirtbikeRiderGlbQueue: File[] = [];
    const courtGlbQueue: File[] = [];
    const unclassifiedGlbQueue: File[] = [];
    const failures: FailedAssetEntry[] = [];

    // Pre-register any images or GLTF binary/texture companions so GLTFLoader resolves external URIs (e.g. Textures/colormap.png)
    for (const file of list) {
      const rel = this.normalizeRelPath(this.getFileRelPath(file));
      const base = file.name.toLowerCase();
      const ext = base.split('.').pop() ?? '';
      if (ext === 'bin' || ext === 'ktx2' || file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(base)) {
        const blobUrl = URL.createObjectURL(file);
        this.gltfResourceBlobUrls.push(blobUrl);
        this.registerGltfResource(rel || base, blobUrl);
      }
    }

    for (const file of list) {
      try {
        const lower = file.name.toLowerCase();
        const ext = lower.split('.').pop() ?? '';

        if (ext === 'txt' || file.type === 'text/plain') {
          // Ignore text/notes files silently — never count them as failed assets
          continue;
        }

        if (/courtside/.test(lower)) {
          // COURTSIDE sign excluded per project rules
          continue;
        }

        if (this.isEmpireStudioFilename(lower)) {
          await this.loadEmpireStudioAssetFile(file, persist);
          continue;
        }

        if (this.isReferenceSketchName(lower)) {
          // Reference only, NEVER mounted into Monarch, plaques, textures, or any runtime scene.
          if (!this.referenceSketches.includes(file.name)) {
            this.referenceSketches.push(file.name);
            this.status.sketchRefCount = this.referenceSketches.length;
            this.status.sketchRefNames = [...this.referenceSketches];
          }
          continue;
        }

        if (ext === 'zip' && zipDepth === 0) {
          await this.loadZipArchive(file, persist);
        } else if (ext === 'hdr' || ext === 'exr') {
          // .hdr/.exr skipped cleanly: sky dome uses realism-pack JPGs (sky-*.jpg)
          continue;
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
          const isEmpireLogo3d = /empire[-_ ]?logo[-_ ]?3d|empire[-_ ]?3d/i.test(lower);
          const isBlueSinger = /(blue[-_ ]?dress|singer)/.test(lower);
          const isVipBaddie = !isBlueSinger && (lower.includes('baddie-blonde-phone-meshy') || lower.includes('baddie'));
          const isDirtbikeRider = /(dirt[-_ ]?bike[-_ ]?rider|dirtbike[-_ ]?rider|rider[-_ ]?meshy)/.test(lower);
          const isDirtbike = !isDirtbikeRider && /(dirt[-_ ]?bike|dirtbike|moto[-_ ]?bike|bmx)/.test(lower);

          if (isEmpireLogo3d) {
            await this.loadEmpireStudioGlbFile(file, persist);
          } else if (isVipBaddie) {
            baddieGlbQueue.push(file);
          } else if (isBlueSinger) {
            // Blue-dress singer is NEVER VIP baddie — route cleanly to crowd singers/audience
            crowdGlbQueue.push(file);
          } else if (isDirtbikeRider) {
            dirtbikeRiderGlbQueue.push(file);
          } else if (isDirtbike) {
            dirtbikeGlbQueue.push(file);
          } else if (/(court|hoop|basketball|backboard)/.test(lower)) {
            courtGlbQueue.push(file);
          } else if (this.isInfraGlbFilename(lower)) {
            infraGlbQueue.push(file);
          } else if (/^prop[-_.]/.test(lower) || lower.includes('/prop-')) {
            propGlbQueue.push(file);
          } else if (/(crowd|audience|person|pedestrian|fan|rider|player|people)/.test(lower)) {
            crowdGlbQueue.push(file);
          } else if (classifyAnimationClipName(file.name)) {
            animQueue.push(file);
          } else if (lower.includes('character') || lower.includes('fallback-model')) {
            await this.loadModelFile(file, 'hero', persist);
          } else {
            unclassifiedGlbQueue.push(file);
          }
        } else if (ext === 'json') {
          await this.loadJawJsonFile(file, persist);
        } else if (
          this.isGltfCompanionResource(this.normalizeRelPath(this.getFileRelPath(file)), lower, ext)
        ) {
          const relClean = this.normalizeRelPath(this.getFileRelPath(file)) || lower;
          if (persist) {
            const buf = await file.arrayBuffer();
            await saveStoredAsset(
              `gltf-res:${relClean}`,
              file.name,
              file.type || (ext === 'bin' ? 'application/octet-stream' : 'image/png'),
              buf,
            );
            this.status.hasSavedCache = true;
          }
          continue;
        } else if (ext === 'ktx2') {
          await this.loadRealismKtx2Entry(file, persist);
        } else if (file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(lower)) {
          const isPack3 = /^3\.(png|jpg|jpeg|webp)$/i.test(lower);
          if (lower.includes('-bw')) {
            imageQueue.push(file);
          } else if (/^skyline[-_]/i.test(lower)) {
            await this.loadRealismImageEntry(file, 'skyline', persist);
          } else if (/^sky(dome)?[-_]/i.test(lower)) {
            await this.loadRealismImageEntry(file, 'sky', persist);
          } else if (/^sprite[-_]/i.test(lower)) {
            await this.loadRealismImageEntry(file, 'sprite', persist);
          } else if (this.isPbrRealismTextureFilename(lower)) {
            await this.loadRealismImageEntry(file, 'pbr', persist);
          } else if (/^plaque[-_]/i.test(lower) || /(album|cover|plaque|vinyl|lp|sleeve)/.test(lower)) {
            albumQueue.push(file);
          } else if (/^tex[-_]/i.test(lower)) {
            await this.loadCustomTextureFile(file, persist);
          } else if (
            isPack3 ||
            /^sign[-_]/i.test(lower) ||
            /^billboard[-_]/i.test(lower) ||
            /(empire|hollywood[-_ ]?sunshine|blimp|cigarette|pack|lottydarko|arg[-_ ]?(management|repeat)|alexander[-_ ]?clark|raindrops[-_ ]?in[-_ ]?the[-_ ]?night|directed[-_ ]?by|written[-_ ]?and[-_ ]?composed|written[-_ ]?by|composed[-_ ]?by|jolaade|adeleye|subway[-_ ]?supertube|underwater[-_ ]?mall|city[-_ ]?set)|(^|[^a-z])(arcade|mall|arg)([^a-z]|$)/i.test(
              lower,
            )
          ) {
            await this.loadBrandOrSignTextureFile(file, persist);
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
          // Route sign-*.mp4 (such as sign-arg-management-90s.mp4) to ARG 90s Logo FIRST, before Video/Audio
          if (/^sign[-_]/i.test(lower) || /(arg[-_ ]?management|90s)/.test(lower)) {
            await this.loadArgVideoFile(file, persist);
          } else if (lower.includes('empire')) {
            await this.loadEmpireVideoFile(file, persist);
          } else {
            await this.loadMediaFile(file, persist);
          }
        } else {
          failures.push({ name: file.name, reason: `Unsupported file type (.${ext || 'unknown'})` });
        }
      } catch (err) {
        failures.push({ name: file.name, reason: err instanceof Error ? err.message : String(err) });
      }
    }

    if (baddieGlbQueue.length > 0) {
      for (const f of baddieGlbQueue) {
        try { await this.loadPersonGlbFile(f, 'baddie', persist); } catch (err) { failures.push({ name: f.name, reason: err instanceof Error ? err.message : String(err) }); }
      }
    }
    if (crowdGlbQueue.length > 0) {
      for (const f of crowdGlbQueue) {
        try { await this.loadPersonGlbFile(f, 'crowd', persist); } catch (err) { failures.push({ name: f.name, reason: err instanceof Error ? err.message : String(err) }); }
      }
    }
    if (infraGlbQueue.length > 0) {
      for (const f of infraGlbQueue) {
        try { await this.loadInfraGlbFile(f, persist); } catch (err) { failures.push({ name: f.name, reason: err instanceof Error ? err.message : String(err) }); }
      }
    }
    if (propGlbQueue.length > 0) {
      for (const f of propGlbQueue) {
        try { await this.loadTypedGlbFile(f, 'prop', persist); } catch (err) { failures.push({ name: f.name, reason: err instanceof Error ? err.message : String(err) }); }
      }
    }
    if (dirtbikeGlbQueue.length > 0) {
      for (const f of dirtbikeGlbQueue) {
        try { await this.loadTypedGlbFile(f, 'dirtbike', persist); } catch (err) { failures.push({ name: f.name, reason: err instanceof Error ? err.message : String(err) }); }
      }
    }
    if (dirtbikeRiderGlbQueue.length > 0) {
      for (const f of dirtbikeRiderGlbQueue) {
        try { await this.loadTypedGlbFile(f, 'dirtbikeRider', persist); } catch (err) { failures.push({ name: f.name, reason: err instanceof Error ? err.message : String(err) }); }
      }
    }
    if (courtGlbQueue.length > 0) {
      for (const f of courtGlbQueue) {
        try { await this.loadTypedGlbFile(f, 'court', persist); } catch (err) { failures.push({ name: f.name, reason: err instanceof Error ? err.message : String(err) }); }
      }
    }
    if (unclassifiedGlbQueue.length > 0) {
      for (const f of unclassifiedGlbQueue) {
        try {
          const handledAsMesh = await this.tryLoadUnclassifiedPersonGlb(f, persist);
          if (!handledAsMesh) animQueue.push(f);
        } catch (err) {
          failures.push({ name: f.name, reason: err instanceof Error ? err.message : String(err) });
        }
      }
    }
    if (animQueue.length > 0) {
      try { await this.loadAnimationFiles(animQueue, persist); } catch (err) { failures.push({ name: 'Animation clips', reason: err instanceof Error ? err.message : String(err) }); }
    }
    if (imageQueue.length > 0) {
      try { await this.loadMonarchImageFiles(imageQueue, persist); } catch (err) { failures.push({ name: 'Monarch stills', reason: err instanceof Error ? err.message : String(err) }); }
    }
    if (albumQueue.length > 0) {
      try { await this.loadAlbumCoverFiles(albumQueue, persist); } catch (err) { failures.push({ name: 'Album plaques', reason: err instanceof Error ? err.message : String(err) }); }
    }

    if (failures.length > 0) {
      this.status.failedFiles = [...this.status.failedFiles, ...failures].slice(-20);
      this.status.notice = `Failed ${failures.length} file(s): ${failures.map((f) => `${f.name} (${f.reason})`).join(' | ')}`;
    } else if (zipDepth === 0) {
      this.status.failedFiles = [];
    }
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
      if (!/\.(glb|gltf|bin|ktx2|vsplat|spz|jpg|jpeg|png|webp|mp3|wav|m4a|ogg|aac|mp4|mov|webm|m4v|json)$/i.test(lower)) {
        continue;
      }
      const mime = lower.endsWith('.glb')
        ? 'model/gltf-binary'
        : lower.endsWith('.gltf')
          ? 'model/gltf+json'
          : lower.endsWith('.png')
            ? 'image/png'
            : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
              ? 'image/jpeg'
              : lower.endsWith('.webp')
                ? 'image/webp'
                : 'application/octet-stream';
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const extractedFile = new File([copy.buffer], baseName, { type: mime });
      this.fileRelPaths.set(extractedFile, rawPath);
      extracted.push(extractedFile);
    }
    if (extracted.length > 0) {
      await this.loadAutoSortedFiles(extracted, persist, 1);
      this.status.notice = `Extracted ${extracted.length} asset(s) from ${file.name}`;
      this.emit();
    }
  }

  private decimateSceneForPs2(root: THREE.Group, maxTrisPerMesh = 2200): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const src = mesh.geometry as THREE.BufferGeometry;
      const posAttr = src.getAttribute('position');
      if (!posAttr || posAttr.count < 12) return;

      const srcIdx = src.getIndex();
      const triCount = Math.floor((srcIdx ? srcIdx.count : posAttr.count) / 3);
      if (triCount <= maxTrisPerMesh) return;

      // Voxel vertex-clustering decimator for heavy Meshy props to keep crisp PS2 frame rates
      src.computeBoundingBox();
      const bbox = src.boundingBox;
      if (!bbox) return;
      const size = new THREE.Vector3();
      bbox.getSize(size);
      const maxSpan = Math.max(0.0001, size.x, size.y, size.z);
      const targetRatio = maxTrisPerMesh / triCount;
      const gridRes = Math.max(18, Math.min(72, Math.round(Math.cbrt(posAttr.count * targetRatio) * 1.45)));
      const invCellX = gridRes / Math.max(maxSpan * 0.02, size.x);
      const invCellY = gridRes / Math.max(maxSpan * 0.02, size.y);
      const invCellZ = gridRes / Math.max(maxSpan * 0.02, size.z);

      const normAttr = src.getAttribute('normal');
      const uvAttr = src.getAttribute('uv');
      const skinIdxAttr = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? src.getAttribute('skinIndex') : null;
      const skinWgtAttr = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? src.getAttribute('skinWeight') : null;

      const cellMap = new Map<string, number>();
      const vertToCell = new Int32Array(posAttr.count);
      const sumX: number[] = [];
      const sumY: number[] = [];
      const sumZ: number[] = [];
      const sumNx: number[] = [];
      const sumNy: number[] = [];
      const sumNz: number[] = [];
      const sumU: number[] = [];
      const sumV: number[] = [];
      const counts: number[] = [];
      const repVert: number[] = [];

      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);
        const gx = Math.floor((vx - bbox.min.x) * invCellX);
        const gy = Math.floor((vy - bbox.min.y) * invCellY);
        const gz = Math.floor((vz - bbox.min.z) * invCellZ);
        const key = `${gx},${gy},${gz}`;
        let cid = cellMap.get(key);
        if (cid === undefined) {
          cid = sumX.length;
          cellMap.set(key, cid);
          sumX.push(0);
          sumY.push(0);
          sumZ.push(0);
          sumNx.push(0);
          sumNy.push(0);
          sumNz.push(0);
          sumU.push(0);
          sumV.push(0);
          counts.push(0);
          repVert.push(i);
        }
        vertToCell[i] = cid;
        sumX[cid] += vx;
        sumY[cid] += vy;
        sumZ[cid] += vz;
        if (normAttr) {
          sumNx[cid] += normAttr.getX(i);
          sumNy[cid] += normAttr.getY(i);
          sumNz[cid] += normAttr.getZ(i);
        }
        if (uvAttr) {
          sumU[cid] += uvAttr.getX(i);
          sumV[cid] += uvAttr.getY(i);
        }
        counts[cid]++;
      }

      const vCount = sumX.length;
      const newPos = new Float32Array(vCount * 3);
      const newNorm = normAttr ? new Float32Array(vCount * 3) : null;
      const newUv = uvAttr ? new Float32Array(vCount * 2) : null;
      const newSkinIdx = skinIdxAttr ? new Float32Array(vCount * 4) : null;
      const newSkinWgt = skinWgtAttr ? new Float32Array(vCount * 4) : null;

      for (let c = 0; c < vCount; c++) {
        const inv = 1 / counts[c];
        newPos[c * 3] = sumX[c] * inv;
        newPos[c * 3 + 1] = sumY[c] * inv;
        newPos[c * 3 + 2] = sumZ[c] * inv;
        if (newNorm) {
          const lx = sumNx[c];
          const ly = sumNy[c];
          const lz = sumNz[c];
          const len = Math.hypot(lx, ly, lz) || 1;
          newNorm[c * 3] = lx / len;
          newNorm[c * 3 + 1] = ly / len;
          newNorm[c * 3 + 2] = lz / len;
        }
        if (newUv) {
          newUv[c * 2] = sumU[c] * inv;
          newUv[c * 2 + 1] = sumV[c] * inv;
        }
        if (skinIdxAttr && newSkinIdx && skinWgtAttr && newSkinWgt) {
          const rv = repVert[c];
          newSkinIdx[c * 4] = skinIdxAttr.getX(rv);
          newSkinIdx[c * 4 + 1] = skinIdxAttr.getY(rv);
          newSkinIdx[c * 4 + 2] = skinIdxAttr.getZ(rv);
          newSkinIdx[c * 4 + 3] = skinIdxAttr.getW(rv);
          newSkinWgt[c * 4] = skinWgtAttr.getX(rv);
          newSkinWgt[c * 4 + 1] = skinWgtAttr.getY(rv);
          newSkinWgt[c * 4 + 2] = skinWgtAttr.getZ(rv);
          newSkinWgt[c * 4 + 3] = skinWgtAttr.getW(rv);
        }
      }

      const emitIndex: number[] = [];
      const srcGroups = src.groups.length > 0
        ? src.groups
        : [{ start: 0, count: srcIdx ? srcIdx.count : posAttr.count, materialIndex: 0 }];
      const newGroups: { start: number; count: number; materialIndex?: number }[] = [];

      for (const grp of srcGroups) {
        const gStart = emitIndex.length;
        const end = Math.min(srcIdx ? srcIdx.count : posAttr.count, grp.start + grp.count);
        for (let t = grp.start; t + 2 < end; t += 3) {
          const i0 = srcIdx ? srcIdx.getX(t) : t;
          const i1 = srcIdx ? srcIdx.getX(t + 1) : t + 1;
          const i2 = srcIdx ? srcIdx.getX(t + 2) : t + 2;
          const c0 = vertToCell[i0];
          const c1 = vertToCell[i1];
          const c2 = vertToCell[i2];
          if (c0 !== c1 && c1 !== c2 && c2 !== c0) {
            emitIndex.push(c0, c1, c2);
          }
        }
        const gCount = emitIndex.length - gStart;
        if (gCount > 0) {
          newGroups.push({ start: gStart, count: gCount, materialIndex: grp.materialIndex });
        }
      }

      if (emitIndex.length >= 9) {
        const dec = new THREE.BufferGeometry();
        dec.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
        if (newNorm) dec.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
        if (newUv) dec.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
        if (newSkinIdx && newSkinWgt) {
          dec.setAttribute('skinIndex', new THREE.BufferAttribute(newSkinIdx, 4));
          dec.setAttribute('skinWeight', new THREE.BufferAttribute(newSkinWgt, 4));
        }
        dec.setIndex(emitIndex);
        if (!newNorm) dec.computeVertexNormals();
        if (src.groups.length > 0) {
          for (const g of newGroups) dec.addGroup(g.start, g.count, g.materialIndex);
        }
        src.dispose();
        mesh.geometry = dec;
      }
    });
  }

  private normalizeLoadedGlbRoot(
    root: THREE.Group,
    targetHeight = 1.72,
    alignLongAxisZ = false,
  ): THREE.Group {
    root.updateMatrixWorld(true);
    if (alignLongAxisZ) {
      const preBox = new THREE.Box3().setFromObject(root);
      if (!preBox.isEmpty()) {
        const preSize = new THREE.Vector3();
        preBox.getSize(preSize);
        if (preSize.x > preSize.z * 1.18) {
          root.rotation.y += -Math.PI * 0.5;
          root.updateMatrixWorld(true);
        }
      }
    }
    const box = new THREE.Box3().setFromObject(root);
    let finalSize = new THREE.Vector3(1, targetHeight, 1);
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
      scaledBox.getSize(finalSize);
      root.position.x -= scaledCenter.x;
      root.position.z -= scaledCenter.z;
      root.position.y -= scaledBox.min.y;
    }
    const wrapper = new THREE.Group();
    wrapper.add(root);
    wrapper.userData.boxSize = finalSize;
    return wrapper;
  }

  private async tryLoadUnclassifiedPersonGlb(file: File, persist: boolean): Promise<boolean> {
    const buf = await file.arrayBuffer();
    try {
      const loader = this.createGltfLoader();
      const gltf = await loader.parseAsync(buf, this.getGltfBaseDir(file));
      let hasMesh = false;
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) hasMesh = true;
      });
      if (!hasMesh) return false;
      const lowerName = file.name.toLowerCase();
      const role: 'crowd' | 'baddie' =
        lowerName.includes('baddie') && !/(blue[-_ ]?dress|singer)/.test(lowerName)
          ? 'baddie'
          : 'crowd';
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

    list.sort((a, b) => {
      if (role === 'baddie') {
        const aMeshy = a.key.includes('baddie-blonde-phone-meshy') ? 0 : 1;
        const bMeshy = b.key.includes('baddie-blonde-phone-meshy') ? 0 : 1;
        if (aMeshy !== bMeshy) return aMeshy - bMeshy;
      }
      return a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' });
    });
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
    const loader = this.createGltfLoader();
    const gltf = await loader.parseAsync(buf, this.getGltfBaseDir(file));
    this.storeLoadedPersonGlb(file.name, gltf.scene, gltf.animations, role);
    if (persist) {
      await saveStoredAsset(`${role}-glb:${file.name}`, file.name, file.type || 'model/gltf-binary', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadTypedGlbFile(
    file: File,
    role: 'prop' | 'dirtbike' | 'dirtbikeRider' | 'court',
    persist = true,
  ): Promise<void> {
    const buf = await file.arrayBuffer();
    const loader = this.createGltfLoader();
    const gltf = await loader.parseAsync(buf, this.getGltfBaseDir(file));
    // Preserve full high-resolution Meshy/GLB detail for dirtbikes & riders — NEVER decimate hero bikes/riders!
    if (role === 'prop') {
      this.decimateSceneForPs2(gltf.scene, 14000);
    }
    const targetH =
      role === 'court'
        ? 3.2
        : role === 'dirtbike'
          ? 1.16
          : role === 'dirtbikeRider'
            ? 1.44
            : 1.35;
    const normalized = this.normalizeLoadedGlbRoot(gltf.scene, targetH, role === 'dirtbike');
    const key = file.name.toLowerCase();
    const targetList =
      role === 'dirtbike'
        ? this.dirtbikeGlbs
        : role === 'dirtbikeRider'
          ? this.dirtbikeRiderGlbs
          : role === 'court'
            ? this.courtGlbs
            : this.propGlbs;
    const entry: LoadedGlbModel = { key, filename: file.name, scene: normalized, animations: gltf.animations };
    const idx = targetList.findIndex((m) => m.key === key);
    if (idx >= 0) targetList[idx] = entry;
    else targetList.push(entry);
    targetList.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }));

    if (role === 'dirtbike') {
      this.status.dirtbikeCount = targetList.length;
      this.status.dirtbikeNames = targetList.map((m) => m.filename);
    } else if (role === 'dirtbikeRider') {
      this.status.dirtbikeRiderCount = targetList.length;
      this.status.dirtbikeRiderNames = targetList.map((m) => m.filename);
    } else if (role === 'court') {
      this.status.courtCount = targetList.length;
      this.status.courtNames = targetList.map((m) => m.filename);
    } else {
      this.status.propGlbCount = targetList.length;
      this.status.propGlbNames = targetList.map((m) => m.filename);
    }
    if (persist) {
      await saveStoredAsset(`${role}-glb:${file.name}`, file.name, file.type || 'model/gltf-binary', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadHdriFile(_file: File, _ext: string, _persist = true): Promise<void> {
    // Unsupported .hdr/.exr skipped cleanly so failedFiles stays zero; sky dome uses JPGs.
  }

  public async loadInfraGlbFile(file: File, persist = true): Promise<void> {
    const buf = await file.arrayBuffer();
    const loader = this.createGltfLoader();
    const gltf = await loader.parseAsync(buf, this.getGltfBaseDir(file));
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const wrapper = new THREE.Group();
    if (!box.isEmpty()) {
      const center = new THREE.Vector3();
      box.getCenter(center);
      gltf.scene.position.x -= center.x;
      gltf.scene.position.z -= center.z;
      gltf.scene.position.y -= box.min.y;
    }
    wrapper.add(gltf.scene);
    const finalBox = new THREE.Box3().setFromObject(wrapper);
    const finalSize = new THREE.Vector3();
    finalBox.getSize(finalSize);
    wrapper.userData.boxSize = finalSize;

    const key = file.name.toLowerCase();
    this.infraGlbs[key] = { key, filename: file.name, scene: wrapper, animations: gltf.animations };
    const names = Object.values(this.infraGlbs)
      .map((m) => m.filename)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    this.status.infraGlbCount = names.length;
    this.status.infraGlbNames = names;
    if (persist) {
      await saveStoredAsset(`infra-glb:${file.name}`, file.name, file.type || 'model/gltf-binary', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadRealismKtx2Entry(file: File, persist = true): Promise<void> {
    if (!this.ktx2Loader) {
      throw new Error('KTX2Loader not ready — renderer support not initialized');
    }
    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/octet-stream' }));
    try {
      const tex = await this.ktx2Loader.loadAsync(url);
      const lower = file.name.toLowerCase();
      const isLinearDataMap = /(normal|nor_gl|nrm|rough|rgh|\bao\b|_ao\.|metal|bump|disp|height)/i.test(lower);
      tex.colorSpace = isLinearDataMap ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.generateMipmaps = true;
      tex.anisotropy = this.maxAniso;
      tex.needsUpdate = true;
      if (this.pbrTextures[lower]) this.pbrTextures[lower].texture.dispose();
      const w = (tex.image as { width?: number } | undefined)?.width;
      const h = (tex.image as { height?: number } | undefined)?.height;
      this.pbrTextures[lower] = { key: lower, filename: file.name, texture: tex, width: w, height: h };
      const names = Object.values(this.pbrTextures)
        .map((e) => e.filename)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
      this.status.pbrCount = names.length;
      this.status.pbrNames = names;
      if (w && h) this.status.pbrDimensions[file.name] = `${w}x${h}`;
      if (persist) {
        await saveStoredAsset(`pbr:${file.name}`, file.name, 'application/octet-stream', buf);
        this.status.hasSavedCache = true;
      }
      this.emit();
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  public async loadRealismImageEntry(
    file: File,
    kind: 'sky' | 'skyline' | 'pbr' | 'sprite',
    persist = true,
  ): Promise<void> {
    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'image/png' }));
    const img = await this.loadImageElement(url);
    if (!img) {
      URL.revokeObjectURL(url);
      throw new Error(`Unreadable ${kind} image`);
    }
    const iw = img.naturalWidth || img.width || 0;
    const ih = img.naturalHeight || img.height || 0;
    if (iw > 8192 || ih > 8192) {
      URL.revokeObjectURL(url);
      throw new Error(`Oversized ${kind} texture (${iw}x${ih} exceeds 8192 max; no 12K allowed)`);
    }
    this.monarchUrls.push(url);
    const lower = file.name.toLowerCase();
    const isLinearDataMap =
      kind === 'pbr' && /(normal|nor_gl|nrm|rough|rgh|\bao\b|_ao\.|metal|bump|disp|height)/i.test(lower);
    const tex = new THREE.Texture(img);
    tex.colorSpace = isLinearDataMap ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    tex.wrapS = kind === 'sky' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = kind === 'sky' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = this.maxAniso;
    tex.needsUpdate = true;

    if (kind === 'sky') {
      const idx = this.skyTextures.findIndex((s) => s.key === lower);
      if (idx >= 0) {
        this.skyTextures[idx].texture.dispose();
        this.skyTextures[idx] = { key: lower, filename: file.name, texture: tex, width: iw, height: ih };
      } else {
        this.skyTextures.push({ key: lower, filename: file.name, texture: tex, width: iw, height: ih });
      }
      this.skyTextures.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }));
      this.status.skyCount = this.skyTextures.length;
      this.status.skyNames = this.skyTextures.map((s) => s.filename);
    } else if (kind === 'skyline') {
      const idx = this.skylineTextures.findIndex((s) => s.key === lower);
      if (idx >= 0) {
        this.skylineTextures[idx].texture.dispose();
        this.skylineTextures[idx] = { key: lower, filename: file.name, texture: tex, width: iw, height: ih };
      } else {
        this.skylineTextures.push({ key: lower, filename: file.name, texture: tex, width: iw, height: ih });
      }
      this.skylineTextures.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }));
      this.status.skylineCount = this.skylineTextures.length;
      this.status.skylineNames = this.skylineTextures.map((s) => s.filename);
    } else if (kind === 'sprite') {
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      const idx = this.spriteTextures.findIndex((s) => s.key === lower);
      if (idx >= 0) {
        this.spriteTextures[idx].texture.dispose();
        this.spriteTextures[idx] = { key: lower, filename: file.name, texture: tex, width: iw, height: ih };
      } else {
        this.spriteTextures.push({ key: lower, filename: file.name, texture: tex, width: iw, height: ih });
      }
      this.spriteTextures.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }));
      this.status.spriteCount = this.spriteTextures.length;
      this.status.spriteNames = this.spriteTextures.map((s) => s.filename);
    } else {
      if (this.pbrTextures[lower]) this.pbrTextures[lower].texture.dispose();
      this.pbrTextures[lower] = { key: lower, filename: file.name, texture: tex, width: iw, height: ih };
      const names = Object.values(this.pbrTextures)
        .map((e) => e.filename)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
      this.status.pbrCount = names.length;
      this.status.pbrNames = names;
      if (iw > 0 && ih > 0) this.status.pbrDimensions[file.name] = `${iw}x${ih}`;
    }

    if (persist) {
      await saveStoredAsset(`${kind}:${file.name}`, file.name, file.type || 'image/png', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadEmpireStudioAssetFile(file: File, persist = true): Promise<void> {
    const lower = file.name.toLowerCase();
    if (/empire_distribution_logo/i.test(lower)) {
      this.empireStudio.referenceName = file.name;
      if (!this.referenceSketches.includes(file.name)) {
        this.referenceSketches.push(file.name);
        this.status.sketchRefCount = this.referenceSketches.length;
        this.status.sketchRefNames = [...this.referenceSketches];
      }
      this.emit();
      return;
    }

    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'image/png' }));
    const img = await this.loadImageElement(url);
    if (!img) {
      URL.revokeObjectURL(url);
      throw new Error(`Unreadable EMPIRE studio image ${file.name}`);
    }
    this.monarchUrls.push(url);

    if (lower.includes('alpha')) {
      this.empireStudio.alphaImg = img;
      this.empireStudio.alphaName = file.name;
    } else if (lower.includes('mask')) {
      this.empireStudio.maskImg = img;
      this.empireStudio.maskName = file.name;
    } else if (lower.includes('transparent') || lower.includes('original')) {
      this.empireStudio.originalImg = img;
      this.empireStudio.originalName = file.name;
    }

    const loadedNames = [
      this.empireStudio.glbName,
      this.empireStudio.alphaName,
      this.empireStudio.maskName,
      this.empireStudio.originalName,
    ].filter((x): x is string => Boolean(x));
    this.status.empireStudioNames = loadedNames;
    this.status.empireStudioReady = Boolean(
      this.empireStudio.glb || this.empireStudio.alphaImg || this.empireStudio.maskImg,
    );

    if (persist) {
      await saveStoredAsset(`empire-studio:${file.name}`, file.name, file.type || 'image/png', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadEmpireStudioGlbFile(file: File, persist = true): Promise<void> {
    const buf = await file.arrayBuffer();
    const loader = this.createGltfLoader();
    const gltf = await loader.parseAsync(buf, this.getGltfBaseDir(file));
    this.empireStudio.glb = {
      key: file.name.toLowerCase(),
      filename: file.name,
      scene: gltf.scene,
      animations: gltf.animations,
    };
    this.empireStudio.glbName = file.name;
    const loadedNames = [
      this.empireStudio.glbName,
      this.empireStudio.alphaName,
      this.empireStudio.maskName,
      this.empireStudio.originalName,
    ].filter((x): x is string => Boolean(x));
    this.status.empireStudioNames = loadedNames;
    this.status.empireStudioReady = true;

    if (persist) {
      await saveStoredAsset(`empire-studio-glb:${file.name}`, file.name, file.type || 'model/gltf-binary', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadCustomTextureFile(file: File, persist = true): Promise<void> {
    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'image/png' }));
    const img = await this.loadImageElement(url);
    if (!img) {
      URL.revokeObjectURL(url);
      throw new Error('Unreadable texture image');
    }
    this.monarchUrls.push(url);
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;

    const key = file.name.toLowerCase();
    const idx = this.customTextures.findIndex((t) => t.key === key);
    if (idx >= 0) {
      this.customTextures[idx].texture.dispose();
      this.customTextures[idx] = { key, filename: file.name, texture: tex };
    } else {
      this.customTextures.push({ key, filename: file.name, texture: tex });
    }
    this.customTextures.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }));
    this.status.customTextureCount = this.customTextures.length;
    this.status.customTextureNames = this.customTextures.map((t) => t.filename);
    if (persist) {
      await saveStoredAsset(`tex:${file.name}`, file.name, file.type || 'image/png', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadBrandOrSignTextureFile(file: File, persist = true): Promise<void> {
    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'image/png' }));
    const img = await this.loadImageElement(url);
    if (!img) {
      URL.revokeObjectURL(url);
      throw new Error('Unreadable sign/brand image');
    }
    this.monarchUrls.push(url);
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;

    const lower = file.name.toLowerCase();
    if (/^3\.(png|jpg|jpeg|webp)$/i.test(lower) || (/^(?!sign-).*(cigarette|pack)/.test(lower))) {
      this.brandTextures.hollywoodPack?.dispose();
      this.brandTextures.hollywoodPack = tex;
      this.status.brandTextureNames = { ...this.status.brandTextureNames, hollywoodPack: file.name };
    } else if (!lower.startsWith('sign-') && lower.includes('empire')) {
      this.brandTextures.empire?.dispose();
      this.brandTextures.empire = tex;
      this.status.brandTextureNames = { ...this.status.brandTextureNames, empire: file.name };
    } else if (lower.includes('lottydarko') && !/(written|composed)/.test(lower)) {
      this.brandTextures.lottydarko?.dispose();
      this.brandTextures.lottydarko = tex;
      this.status.brandTextureNames = { ...this.status.brandTextureNames, lottydarko: file.name };
    }

    const idx = this.signTextures.findIndex((s) => s.key === lower);
    if (idx >= 0) {
      if (this.signTextures[idx].texture !== tex) this.signTextures[idx].texture.dispose();
      this.signTextures[idx] = { key: lower, filename: file.name, texture: tex };
    } else {
      this.signTextures.push({ key: lower, filename: file.name, texture: tex });
    }
    this.signTextures.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true, sensitivity: 'base' }));
    this.status.signAssetCount = this.signTextures.length;
    this.status.signAssetNames = this.signTextures.map((s) => s.filename);

    if (persist) {
      await saveStoredAsset(`sign:${file.name}`, file.name, file.type || 'image/png', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadEmpireVideoFile(file: File, persist = true): Promise<void> {
    if (this.empireVideoTexture) {
      this.empireVideoTexture.dispose();
      this.empireVideoTexture = null;
    }
    if (this.empireVideoElement) {
      this.empireVideoElement.pause();
      this.empireVideoElement = null;
    }
    if (this.empireVideoUrl) {
      URL.revokeObjectURL(this.empireVideoUrl);
      this.empireVideoUrl = null;
    }

    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'video/mp4' }));
    this.empireVideoUrl = url;

    const video = document.createElement('video');
    video.src = url;
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.load();
    video.play().catch(() => {});

    const vTex = new THREE.VideoTexture(video);
    vTex.colorSpace = THREE.SRGBColorSpace;
    vTex.minFilter = THREE.LinearFilter;
    vTex.magFilter = THREE.LinearFilter;

    this.empireVideoElement = video;
    this.empireVideoTexture = vTex;
    this.status.empireVideoName = file.name;

    if (persist && buf.byteLength < 140 * 1024 * 1024) {
      await saveStoredAsset('brand:empire-video', file.name, file.type || 'video/mp4', buf);
      this.status.hasSavedCache = true;
    }
    this.emit();
  }

  public async loadArgVideoFile(file: File, persist = true): Promise<void> {
    if (this.argVideoTexture) {
      this.argVideoTexture.dispose();
      this.argVideoTexture = null;
    }
    if (this.argVideoElement) {
      this.argVideoElement.pause();
      this.argVideoElement = null;
    }
    if (this.argVideoUrl) {
      URL.revokeObjectURL(this.argVideoUrl);
      this.argVideoUrl = null;
    }

    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: file.type || 'video/mp4' }));
    this.argVideoUrl = url;

    const video = document.createElement('video');
    video.src = url;
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.load();
    video.play().catch(() => {});

    const vTex = new THREE.VideoTexture(video);
    vTex.colorSpace = THREE.SRGBColorSpace;
    vTex.minFilter = THREE.LinearFilter;
    vTex.magFilter = THREE.LinearFilter;

    this.argVideoElement = video;
    this.argVideoTexture = vTex;
    this.status.argVideoName = file.name;

    if (persist && buf.byteLength < 140 * 1024 * 1024) {
      await saveStoredAsset('sign:arg-video', file.name, file.type || 'video/mp4', buf);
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
          this.status.heroError = null;
        }
        this.status.notice = null;
        if (persist) {
          await saveStoredAsset(`model:${tier}`, file.name, file.type, buf);
          this.status.hasSavedCache = true;
        }
        this.emit();
        return;
      } catch (err) {
        const msg = `VSplat load failed (${file.name}): ${
          err instanceof Error ? err.message : 'invalid bundle'
        }`;
        if (tier === 'hero') this.status.heroError = msg;
        this.status.notice = msg;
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

  public async loadRoomFile(file: File, persist = true): Promise<boolean> {
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext !== 'spz') {
      console.warn(`[RoomLoader] Skipping unsupported room file "${file.name}". Using 3D bedroom fallback.`);
      this.status.roomError = null;
      this.emit();
      return false;
    }

    try {
      const buf = await file.arrayBuffer();
      const mesh = await parseSpzWithLocalDecoder(buf, file.name);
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
      return true;
    } catch (err) {
      // Cleanly skip SPZ room if decode/parse fails so every other scene keeps playing with 0 failures
      console.warn(
        `[RoomLoader] Skipped SPZ room "${file.name}" cleanly (${err instanceof Error ? err.message : String(err)}). Using 3D bedroom fallback.`,
      );
      if (this.roomSplat) {
        this.roomSplat.dispose();
        this.roomSplat = null;
      }
      this.roomFloorOffsetY = 0;
      this.status.roomName = null;
      this.status.roomType = 'fallback-gothic';
      this.status.roomSplatCount = 0;
      this.status.roomError = null;
      this.emit();
      return false;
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
    const buf = await file.arrayBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: file.type }));
    const isVideo =
      file.type.startsWith('video/') ||
      /\.(mp4|mov|webm|m4v)$/i.test(file.name);

    const prevAudioName = this.status.audioName;
    const prevVideoName = this.status.videoName;

    if (isVideo) {
      // Replace only any prior video stream; NEVER silently overwrite an existing clean audio track!
      if (this.videoTexture) {
        this.videoTexture.dispose();
        this.videoTexture = null;
      }
      if (this.videoElement) {
        this.videoElement.pause();
        URL.revokeObjectURL(this.videoElement.src);
        this.videoElement = null;
      }
      if (persist && buf.byteLength < 140 * 1024 * 1024) {
        await saveStoredAsset('media:video', file.name, file.type, buf);
        this.status.hasSavedCache = true;
      }

      const video = document.createElement('video');
      video.src = url;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      if (this.audioElement) {
        video.muted = true;
      }
      video.load();

      const vTex = new THREE.VideoTexture(video);
      vTex.colorSpace = THREE.SRGBColorSpace;
      vTex.minFilter = THREE.LinearFilter;
      vTex.magFilter = THREE.LinearFilter;

      this.videoElement = video;
      this.videoTexture = vTex;
      this.status.isVideoStream = true;
      this.status.videoName = prevAudioName ? `${file.name} (video) + ${prevAudioName}` : file.name;
      if (prevAudioName) {
        this.status.notice = `Video "${file.name}" loaded for screens; clean audio "${prevAudioName}" preserved.`;
      } else if (prevVideoName && prevVideoName !== file.name) {
        this.status.notice = `Replaced video/audio track "${prevVideoName}" with "${file.name}".`;
      }
      this.emit();
      return video;
    } else {
      // Clean audio loaded: preserve any loaded video screen texture (muted) while updating audio explicitly.
      if (this.audioElement) {
        this.audioElement.pause();
        URL.revokeObjectURL(this.audioElement.src);
        this.audioElement = null;
      }
      if (this.videoElement) {
        this.videoElement.muted = true;
      }
      if (persist && buf.byteLength < 140 * 1024 * 1024) {
        await saveStoredAsset('media:main', file.name, file.type, buf);
        this.status.hasSavedCache = true;
      }

      const audio = document.createElement('audio');
      audio.src = url;
      audio.preload = 'auto';
      audio.load();
      this.audioElement = audio;
      this.status.audioName = file.name;
      this.status.isVideoStream = Boolean(this.videoTexture);
      const activeVidOnlyName = this.videoTexture && prevVideoName ? prevVideoName.replace(/ \+ .*$/, '').replace(/ \(video\)$/, '') : null;
      this.status.videoName = activeVidOnlyName ? `${activeVidOnlyName} (video) + ${file.name}` : file.name;
      if (prevAudioName && prevAudioName !== file.name) {
        this.status.notice = `Replaced clean audio "${prevAudioName}" with "${file.name}".`;
      } else if (activeVidOnlyName) {
        this.status.notice = `Clean audio "${file.name}" loaded alongside video "${activeVidOnlyName}" (clean audio active).`;
      }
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
    this.status.audioName = null;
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
    this.signTextures.forEach((s) => s.texture.dispose());
    this.signTextures = [];
    Object.values(this.geminiTextures).forEach((t) => t.dispose());
    this.geminiTextures = {};
    this.customTextures.forEach((s) => s.texture.dispose());
    this.customTextures = [];
    this.hdriTextures.forEach((h) => h.texture.dispose());
    this.hdriTextures = [];
    this.skyTextures.forEach((s) => s.texture.dispose());
    this.skyTextures = [];
    this.skylineTextures.forEach((s) => s.texture.dispose());
    this.skylineTextures = [];
    Object.values(this.pbrTextures).forEach((p) => p.texture.dispose());
    this.pbrTextures = {};
    this.status.pbrDimensions = {};
    this.spriteTextures.forEach((s) => s.texture.dispose());
    this.spriteTextures = [];
    this.infraGlbs = {};
    this.empireStudio = {
      glb: null,
      glbName: null,
      alphaImg: null,
      maskImg: null,
      originalImg: null,
      alphaName: null,
      maskName: null,
      originalName: null,
      referenceName: null,
    };
    if (this.empireVideoTexture) {
      this.empireVideoTexture.dispose();
      this.empireVideoTexture = null;
    }
    if (this.empireVideoElement) {
      this.empireVideoElement.pause();
      this.empireVideoElement = null;
    }
    if (this.empireVideoUrl) {
      URL.revokeObjectURL(this.empireVideoUrl);
      this.empireVideoUrl = null;
    }
    if (this.argVideoTexture) {
      this.argVideoTexture.dispose();
      this.argVideoTexture = null;
    }
    if (this.argVideoElement) {
      this.argVideoElement.pause();
      this.argVideoElement = null;
    }
    if (this.argVideoUrl) {
      URL.revokeObjectURL(this.argVideoUrl);
      this.argVideoUrl = null;
    }
    this.crowdGlbs = [];
    this.baddieGlbs = [];
    this.propGlbs = [];
    this.dirtbikeGlbs = [];
    this.dirtbikeRiderGlbs = [];
    this.courtGlbs = [];
    this.monarchUrls.forEach((u) => URL.revokeObjectURL(u));
    this.monarchUrls = [];
    this.gltfResourceBlobUrls.forEach((u) => URL.revokeObjectURL(u));
    this.gltfResourceBlobUrls = [];
    this.gltfResourceUrls.clear();
  }
}
