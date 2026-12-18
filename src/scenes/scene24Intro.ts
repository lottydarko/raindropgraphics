import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import { createEyelidSkinTextures } from '../engine/proceduralTextures';
import {
  generateIntroBeatSequence,
  IntroBeatSequence,
  IntroWaypoint,
} from '../engine/beatSequencer';
import { InstancedCrowdSystem, CrowdPersonSpec } from '../engine/instancedCrowd';

export const INTRO_CYCLE_SEC = 42.0;

const WARP_SAMPLES = 1280;
const CAM_LUT_STEPS = 720;

function buildWarpLut(
  _slowAnchors: readonly { u: number; width: number; dip: number }[],
): Float32Array {
  // Smooth continuous swift motion — zero forward/upward velocity slow-downs
  const rawT = new Float32Array(WARP_SAMPLES + 1);
  for (let i = 0; i <= WARP_SAMPLES; i++) {
    rawT[i] = i / WARP_SAMPLES;
  }
  return rawT;
}

const DEFAULT_INTRO_SEQ = generateIntroBeatSequence(2409);
const DEFAULT_TIME_TO_U_LUT = buildWarpLut(DEFAULT_INTRO_SEQ.slowAnchors);

export function introTimeForSplineU(
  targetU: number,
  lut: Float32Array = DEFAULT_TIME_TO_U_LUT,
): number {
  const idx = Math.max(0, Math.min(WARP_SAMPLES, Math.round(clamp01(targetU) * WARP_SAMPLES)));
  return lut[idx] * INTRO_CYCLE_SEC;
}

export function evalWarpedIntroU(
  cycleTimeSec: number,
  lut: Float32Array = DEFAULT_TIME_TO_U_LUT,
): number {
  const normT = clamp01(cycleTimeSec / INTRO_CYCLE_SEC);
  let lo = 0;
  let hi = WARP_SAMPLES;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (lut[mid] <= normT) lo = mid;
    else hi = mid;
  }
  const t0 = lut[lo];
  const t1 = lut[hi];
  const frac = t1 > t0 ? (normT - t0) / (t1 - t0) : 0;
  return (lo + frac) / WARP_SAMPLES;
}

const GIF_ATLAS_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GIF_ATLAS_FRAG = `
  uniform sampler2D uAtlas;
  uniform float uTime;
  uniform float uFps;
  uniform float uBeat;
  varying vec2 vUv;

  void main() {
    float frame = mod(floor(uTime * uFps), 4.0);
    vec2 uv = vec2((vUv.x + frame) * 0.25, vUv.y);
    vec4 tex = texture2D(uAtlas, uv);
    float scan = 0.94 + 0.06 * sin(vUv.y * 110.0);
    vec3 col = tex.rgb * scan * (0.94 + 0.14 * uBeat);
    gl_FragColor = vec4(col, tex.a);
  }
`;

const MARQUEE_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Red Digital Basketball Scoreboard LED renderer: renders every sign strictly as bright red
// dot-matrix scoreboard LEDs with continuous scrolling, blinking, alternating row flashes,
// column waves, strobe flicker, and chasing perimeter stadium bulbs.
const MARQUEE_FRAG = `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uBeat;
  uniform float uMode;
  uniform float uSeed;
  varying vec2 vUv;

  void main() {
    float t = uTime + uSeed * 1.37;
    vec2 borderDist = min(vUv, 1.0 - vUv);
    bool isBorder = borderDist.x < 0.028 || borderDist.y < 0.048;

    // Select scrolling UV for marquee ticker modes (1 = forward scroll, 5 = blimp wide ticker, 6 = reverse scroll)
    vec2 sampleUv = vUv;
    float innerMask = 1.0;
    if (abs(uMode - 1.0) < 0.35) {
      sampleUv.x = fract(vUv.x + 0.24 * uTime + uSeed * 0.13);
      innerMask = smoothstep(0.024, 0.042, borderDist.x) * smoothstep(0.042, 0.068, borderDist.y);
    } else if (abs(uMode - 5.0) < 0.35) {
      sampleUv.x = fract(vUv.x + 0.28 * uTime);
      innerMask = smoothstep(0.020, 0.036, borderDist.x) * smoothstep(0.036, 0.060, borderDist.y);
    } else if (abs(uMode - 6.0) < 0.35) {
      sampleUv.x = fract(vUv.x - 0.19 * uTime + uSeed * 0.21);
      innerMask = smoothstep(0.024, 0.042, borderDist.x) * smoothstep(0.042, 0.068, borderDist.y);
    }

    vec4 tex = texture2D(uMap, sampleUv);
    float peak = max(tex.r, max(tex.g, tex.b));
    float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    float energy = clamp(max(tex.r * 1.15, mix(luma, peak, 0.68)), 0.0, 1.0) * innerMask;

    // Per-mode dynamic LED animation gain (letters scroll, flash, blink, alternate rows, wave across columns)
    float animGain = 1.0;
    if (uMode < 0.5) {
      // Hero credit readability mode: crisp steady brightness + diagonal stadium sparkle wave + subtle double-pulse
      float diagWave = 0.5 + 0.5 * sin(vUv.x * 16.0 - vUv.y * 7.0 - uTime * 7.2 + uSeed);
      float pulse = pow(0.5 + 0.5 * sin(t * 6.4), 4.0);
      animGain = 0.84 + 0.24 * diagWave + 0.18 * pulse + 0.16 * uBeat;
    } else if (abs(uMode - 1.0) < 0.35) {
      // Continuous horizontal scroll + beat flash
      float wave = 0.5 + 0.5 * sin(vUv.x * 12.0 - t * 9.0);
      animGain = 0.72 + 0.38 * wave + 0.26 * uBeat;
    } else if (abs(uMode - 2.0) < 0.35) {
      // Hard digital scoreboard blink / double-flash cycle
      float cyc = fract(t * 1.35);
      float onA = step(0.14, cyc) * (1.0 - step(0.46, cyc));
      float onB = step(0.54, cyc);
      float blinkOn = max(onA, onB);
      animGain = mix(0.18, 1.34, blinkOn) + 0.12 * uBeat;
    } else if (abs(uMode - 3.0) < 0.35) {
      // Alternating top / bottom scoreboard row flip-flop flash
      float topHalf = step(0.5, vUv.y);
      float flipA = smoothstep(0.25, 0.55, 0.5 + 0.5 * sin(t * 7.2));
      float rowGain = mix(1.0 - flipA, flipA, topHalf);
      animGain = mix(0.22, 1.36, rowGain) + 0.14 * uBeat;
    } else if (abs(uMode - 4.0) < 0.35) {
      // Letter-column marquee wave cascade across sign
      float sweep = pow(0.5 + 0.5 * sin(vUv.x * 20.0 - t * 11.5), 2.2);
      animGain = 0.28 + 1.12 * sweep + 0.18 * uBeat;
    } else if (abs(uMode - 5.0) < 0.35) {
      // Blimp ticker: rolling horizontal scroll + alternating row shimmer + wave flash
      float wave = 0.5 + 0.5 * sin(vUv.x * 15.0 - t * 9.5);
      float rowFlash = 0.80 + 0.28 * sin(vUv.y * 12.0 + t * 8.0);
      animGain = (0.76 + 0.42 * wave) * rowFlash + 0.22 * uBeat;
    } else {
      // Mode 6: Reverse marquee scroll + multi-band red strobe flicker
      float band = step(0.32, fract(t * 3.1 + floor(vUv.x * 6.0) * 0.22));
      animGain = mix(0.25, 1.34, band) + 0.15 * uBeat;
    }

    // Near-black scoreboard cabinet & subtle unlit dot-matrix grid
    float litMask = smoothstep(0.05, 0.17, energy);
    vec3 unlitPanel = vec3(0.022, 0.006, 0.007) + vec3(energy * 0.18, energy * 0.025, energy * 0.02);

    // Crisp individual red dot-matrix bulbs with crimson halo and hot LED die center
    float bloom = smoothstep(0.08, 0.48, energy);
    float bulbBody = pow(clamp((energy - 0.16) / 0.84, 0.0, 1.0), 1.28);
    float bulbCore = smoothstep(0.80, 0.99, energy);

    vec3 crimsonHalo = vec3(0.48, 0.014, 0.010);
    vec3 scoreboardRed = vec3(1.00, 0.075, 0.028);
    vec3 hotDiodeCore = vec3(0.22, 0.16, 0.04);

    vec3 redLed = (crimsonHalo * bloom * 0.65
                + scoreboardRed * bulbBody * 1.08
                + hotDiodeCore * bulbCore * 0.72) * animGain;

    vec3 finalCol = mix(unlitPanel, redLed, litMask);

    // Chasing red perimeter scoreboard stadium bulbs around frame edge
    if (isBorder) {
      float idx = floor(vUv.x * 48.0) + floor(vUv.y * 22.0);
      float chase = step(0.34, fract(idx / 3.0 - uTime * 4.4 + uSeed));
      float dotCell = length(fract(vec2(vUv.x * 48.0, vUv.y * 22.0)) - 0.5);
      float bulbCircle = smoothstep(0.44, 0.16, dotCell);
      vec3 rimCol = mix(vec3(0.10, 0.01, 0.01), vec3(1.0, 0.10, 0.03) * (0.95 + 0.25 * uBeat), chase * bulbCircle);
      finalCol = max(finalCol, rimCol);
    }

    finalCol = finalCol / (1.0 + 0.10 * max(finalCol.r, finalCol.g));
    gl_FragColor = vec4(clamp(finalCol, 0.0, 1.0), tex.a);
  }
`;

const SKY_DOME_VERT = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Max Payne CGI Noir Storm Sky: brooding charcoal/obsidian storm clouds, eerie stratified red
// horizon underglow from city LEDs, subtle distant sheet-lightning veins, plus Realism Pack JPG sky blend.
const SKY_DOME_FRAG = `
  uniform float uTime;
  uniform float uUnderMix;
  uniform float uSpaceMix;
  uniform float uDarkMix;
  uniform sampler2D uSkyTex;
  uniform float uHasSkyTex;
  uniform sampler2D uSkyTex2;
  uniform float uHasSkyTex2;
  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
      v += amp * noise2(p);
      p = p * 2.04 + vec2(17.1, 9.7);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
    float elev = max(0.0, dir.y);
    float angle = atan(dir.z, dir.x);

    // Freakish layered storm-cloud coordinates visible low above buildings as well as overhead
    vec2 cloudUv = dir.xz / (elev + 0.16);
    float n1 = fbm(cloudUv * 0.85 + vec2(uTime * 0.020, -uTime * 0.014));
    float n2 = fbm(cloudUv * 2.25 - vec2(uTime * 0.036, uTime * 0.022) + n1 * 0.9);
    float strata = smoothstep(0.24, 0.78, n1 * 0.58 + n2 * 0.42);
    float wisps = smoothstep(0.40, 0.84, sin(angle * 3.0 + n2 * 5.2 + uTime * 0.12) * 0.5 + 0.5) * n2;

    // Obsidian black voids -> brooding slate-silver storm ridges -> dark blood-crimson cloud underglow (zero purple)
    vec3 zenithCol = vec3(0.006, 0.007, 0.010);
    vec3 cloudDark = vec3(0.036, 0.043, 0.056);
    vec3 cloudSilver = vec3(0.18, 0.21, 0.26);
    vec3 crimsonGlow = vec3(0.42, 0.020, 0.024);

    float horizonBand = exp(-abs(dir.y - 0.03) * 4.2);
    float redRimMask = horizonBand * (0.50 + 0.50 * n1) + smoothstep(0.03, 0.34, elev) * (1.0 - strata) * 0.26;
    vec3 col = mix(zenithCol, cloudDark, strata * smoothstep(-0.04, 0.14, dir.y));
    col = mix(col, cloudSilver, wisps * 0.88 * smoothstep(0.01, 0.26, elev));
    col += crimsonGlow * redRimMask;

    // Distant storm sheet-lightning flicker deep inside anvil cloud layers
    float flashTick = pow(max(0.0, sin(uTime * 0.92) * sin(uTime * 2.57 + 1.1)), 10.0);
    col += vec3(0.54, 0.58, 0.66) * flashTick * wisps * smoothstep(0.04, 0.52, elev);

    if (uHasSkyTex > 0.5) {
      vec2 skyUv = vec2(angle / 6.2831853 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265 + 0.5);
      vec3 tex1 = texture2D(uSkyTex, skyUv).rgb;
      if (uHasSkyTex2 > 0.5) {
        vec2 skyUv2 = vec2(fract(skyUv.x + 0.28 + uTime * 0.002), skyUv.y);
        vec3 tex2 = texture2D(uSkyTex2, skyUv2).rgb;
        tex1 = mix(tex1, tex2, clamp(0.35 + 0.25 * n1, 0.0, 0.72));
      }
      // Darken equirect sky dome into high-contrast noir storm cloud drama with dark crimson rim (zero purple)
      float texLum = dot(tex1, vec3(0.299, 0.587, 0.114));
      float cloudPeak = smoothstep(0.08, 0.54, texLum);
      vec3 stormRgb = mix(vec3(0.011, 0.013, 0.017), vec3(0.21, 0.24, 0.29), cloudPeak);
      stormRgb += crimsonGlow * (horizonBand * 0.92 + (1.0 - cloudPeak) * smoothstep(0.0, 0.32, elev) * 0.36);
      col = mix(col, stormRgb, smoothstep(-0.10, 0.22, dir.y) * 0.86);
    }

    // Rain-haze horizon mist band
    float rainMistHaze = exp(-abs(dir.y) * 8.5);
    col = mix(col, vec3(0.055, 0.062, 0.074), rainMistHaze * 0.32);

    // Blend cleanly into underwater, space, or pitch-black ending transition
    col = mix(col, vec3(0.012, 0.036, 0.052), uUnderMix * 0.92);
    col = mix(col, vec3(0.004, 0.004, 0.006), clamp(max(uSpaceMix, uDarkMix), 0.0, 1.0));
    gl_FragColor = vec4(col * (0.94 + 0.06 * h), 1.0);
  }
`;

const ENDING_TV_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ENDING_TV_FRAG = `
  uniform sampler2D uPictureTex;
  uniform float uTime;
  uniform float uStaticMix;
  uniform float uFreeze;
  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 centered = vUv - 0.5;
    float r2 = dot(centered, centered);
    vec2 crtUv = 0.5 + centered * (1.0 + 0.055 * r2);

    float tLive = mix(uTime, 12.5, step(0.5, uFreeze));
    float tStep = floor(tLive * 30.0);

    // Subtle analog RF jitter and rolling vertical interference during fade-out
    float fadeBand = sin(uStaticMix * 3.14159);
    float lineJitter = (hash12(vec2(floor(vUv.y * 120.0), tStep)) - 0.5) * 0.038 * fadeBand;
    vec2 picUv = clamp(vec2(crtUv.x + lineJitter, crtUv.y), 0.002, 0.998);
    vec3 picCol = texture2D(uPictureTex, picUv).rgb;

    // Fine CRT phosphor aperture grille + scanlines + luminous broadcast contrast
    float scanline = 0.88 + 0.12 * sin(vUv.y * 360.0 * 3.14159);
    float grille = 0.94 + 0.06 * sin(vUv.x * 420.0 * 3.14159);
    picCol *= scanline * grille * 1.38;

    // Crisp monochrome CRT snow (coarse TV snow cells + fine analog grain + rolling hum bar)
    vec2 cellUv = floor(crtUv * vec2(260.0, 195.0)) / vec2(260.0, 195.0);
    float nCoarse = hash12(cellUv * 913.7 + vec2(tStep * 13.7, tStep * 7.3));
    float nFine = hash12(crtUv * 1283.3 + vec2(tStep * 3.1, tStep * 19.9));
    float nStreak = hash12(vec2(floor(crtUv.y * 195.0), tStep * 11.3));
    float rawSnow = mix(nCoarse, nFine, 0.44);
    rawSnow = mix(rawSnow, nStreak, 0.14);
    float snow = smoothstep(0.08, 0.92, rawSnow);
    float humBar = 0.86 + 0.14 * sin(crtUv.y * 6.28318 * 1.3 - tLive * 5.4);
    vec3 staticCol = vec3(snow * 0.94 + 0.03) * humBar * scanline;

    float mixAmt = clamp(uStaticMix, 0.0, 1.0);
    vec3 col = mix(picCol, staticCol, mixAmt);

    // Subtle glass specular highlight across upper-left curved tube face (attenuates cleanly at full static)
    float glassSpec = exp(-length((centered - vec2(-0.22, 0.20)) * vec2(2.6, 3.6)) * 2.8) * (0.12 - 0.08 * mixAmt);
    col += vec3(0.75, 0.84, 0.95) * glassSpec;

    // Subtle CRT tube corner falloff without blacking out centered static frame
    float vig = 1.0 - smoothstep(0.32, 0.72, r2) * 0.24;
    col *= vig;

    gl_FragColor = vec4(col, 1.0);
  }
`;

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

interface RallyCarRig {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  spray: THREE.InstancedMesh;
  trail: THREE.Mesh;
  laneX: number;
  baseZ: number;
  speed: number;
  phase: number;
  dir: 1 | -1;
}

interface DirtbikeRig {
  group: THREE.Group;
  procGroup: THREE.Group;
  glbMount: THREE.Group;
  riderGlbMount: THREE.Group;
  wheelF: THREE.Mesh;
  wheelR: THREE.Mesh;
  spray: THREE.InstancedMesh;
  dirtSpecks: THREE.InstancedMesh;
  trail: THREE.Mesh;
  laneX: number;
  baseZ: number;
  speed: number;
  phase: number;
  wheelAngle: number;
  isStuntJumper?: boolean;
  jumpFrom?: [number, number, number];
  jumpTo?: [number, number, number];
}

interface CrowdGlbSlot {
  wrapper: THREE.Group;
  baseY: number;
  phase: number;
  mode: 'cheer' | 'walk' | 'court';
}

interface MarqueeSlot {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  baseW: number;
  baseH: number;
  aspectMax: number;
}

interface MetroTrainRig {
  group: THREE.Group;
  x: number;
  z0: number;
  speed: number;
  wheels: THREE.Mesh[];
  headLight: THREE.PointLight;
  cabinLight: THREE.PointLight;
}

interface HighwayVehicleSpec {
  x: number;
  y: number;
  z: number;
  span: number;
  pos0: number;
  speed: number;
  axis: 'x' | 'z';
}

interface CityBusRig {
  group: THREE.Group;
  laneX: number;
  baseZ: number;
  speed: number;
  dir: 1 | -1;
  wheels: THREE.Mesh[];
}

export class RaindropsIntroSimulation implements RoomSimulation {
  public readonly id = 24;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];

  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;

  private activeSeed = 2409;
  private beatSeq: IntroBeatSequence = DEFAULT_INTRO_SEQ;
  private timeToULut: Float32Array = DEFAULT_TIME_TO_U_LUT;
  private posCurve!: THREE.CatmullRomCurve3;
  private lookCurve!: THREE.CatmullRomCurve3;
  private camLutPos = new Float32Array((CAM_LUT_STEPS + 1) * 3);
  private camLutDir = new Float32Array((CAM_LUT_STEPS + 1) * 3);
  private camLutMm = new Float32Array(CAM_LUT_STEPS + 1);
  private camLutRoll = new Float32Array(CAM_LUT_STEPS + 1);

  private gifShaderMats: THREE.ShaderMaterial[] = [];
  private marqueeShaderMats: THREE.ShaderMaterial[] = [];
  private skyDomeMat!: THREE.ShaderMaterial;
  private skyDomeMesh!: THREE.Mesh;
  private skylineRingMat!: THREE.MeshBasicMaterial;
  private skylineRingMesh!: THREE.Mesh;

  private elevatorRails: THREE.Mesh[] = [];
  private empireElevators: { mesh: THREE.Mesh; x: number; phase: number; minY: number; maxY: number }[] = [];
  private supertubeChevrons: THREE.Mesh[] = [];
  private empireSweepBeams: THREE.Mesh[] = [];
  private empireFaceMat!: THREE.MeshBasicMaterial;
  private empireFaceMesh: THREE.Mesh | null = null;
  private empireMissingTex!: THREE.CanvasTexture;
  private blankLedTex!: THREE.CanvasTexture;
  private disposed = false;
  private scoreboardRedraws: (() => void)[] = [];
  private brickMats: THREE.MeshStandardMaterial[] = [];
  private roofCapMat!: THREE.MeshStandardMaterial;
  private arcadeMat!: THREE.MeshStandardMaterial;
  private rooftopMat!: THREE.MeshStandardMaterial;
  private roadMat!: THREE.MeshStandardMaterial;
  private sidewalkMat!: THREE.MeshStandardMaterial;
  private subTileMat!: THREE.MeshStandardMaterial;
  private darkTunnelWallMat!: THREE.MeshStandardMaterial;
  private darkTunnelCeilingMat!: THREE.MeshStandardMaterial;
  private metroHullMat!: THREE.MeshStandardMaterial;
  private metroSteelMat!: THREE.MeshStandardMaterial;
  private metroGrimeMat!: THREE.MeshStandardMaterial;
  private maxAniso = 1;
  private mallFacadeMat!: THREE.MeshStandardMaterial;
  private stageDeckMat!: THREE.MeshStandardMaterial;
  private dirtbikeMat!: THREE.MeshStandardMaterial;
  private wingMat!: THREE.MeshBasicMaterial;
  private earthMat!: THREE.MeshStandardMaterial;
  private barrierMat!: THREE.MeshStandardMaterial;

  // Unaltered Sign Slots preserving native image aspect ratio + strictly FrontSide
  private argManagementSlots: MarqueeSlot[] = [];
  private blimpSignMat!: THREE.ShaderMaterial;
  private alexSignSlots: MarqueeSlot[] = [];
  private directorSignSlots: MarqueeSlot[] = [];
  private writtenSignSlots: MarqueeSlot[] = [];
  private lottyFaceSlots: MarqueeSlot[] = [];
  private finaleSignSlots: MarqueeSlot[] = [];
  private argRepeatSlots: MarqueeSlot[] = [];
  private subwaySignSlots: MarqueeSlot[] = [];
  private underwaterMallSignSlots: MarqueeSlot[] = [];
  private arcadeSignSlots: MarqueeSlot[] = [];
  private mallSignSlots: MarqueeSlot[] = [];
  private citySetSignSlots: MarqueeSlot[] = [];

  private heroRacers: RallyCarRig[] = [];
  private cityBuses: CityBusRig[] = [];
  private trafficSignals: {
    redMat: THREE.MeshBasicMaterial;
    amberMat: THREE.MeshBasicMaterial;
    greenMat: THREE.MeshBasicMaterial;
    phase: number;
  }[] = [];

  private argSignGroup!: THREE.Group;
  private subwayTrains: MetroTrainRig[] = [];
  private subwayStartSec = 13.21;
  private subwayEndSec = 18.68;
  private subwaySparksMesh: THREE.InstancedMesh | null = null;
  private subwaySparkData: { x: number; y: number; zOff: number; phase: number; speed: number }[] = [];
  private underwaterBubbles: THREE.InstancedMesh | null = null;
  private bubbleData: { x: number; y0: number; z: number; speed: number; s: number }[] = [];
  private underwaterCausticLight!: THREE.PointLight;

  private butterflyGroup!: THREE.Group;
  private wingL!: THREE.Group;
  private wingR!: THREE.Group;

  private cloudDeckGroup!: THREE.Group;
  private ambientCloudGroup!: THREE.Group;
  private ambientCloudPuffs: { mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; speed: number; phase: number }[] = [];
  private horizonGlobe!: THREE.Mesh;
  private earthGlobe!: THREE.Mesh;
  private satelliteGroup!: THREE.Group;
  private starMesh: THREE.InstancedMesh | null = null;

  private blimpGroup!: THREE.Group;
  private blimpProps: THREE.Mesh[] = [];
  private blimpAnchorTime = introTimeForSplineU(0.778);

  private rallyCars: RallyCarRig[] = [];
  private dirtbikes: DirtbikeRig[] = [];
  private stuntJumpBikes: DirtbikeRig[] = [];
  private trafficMesh: THREE.InstancedMesh | null = null;
  private trafficData: { x: number; y: number; z0: number; speed: number }[] = [];
  private highwayBodyMesh: THREE.InstancedMesh | null = null;
  private highwayCabinMesh: THREE.InstancedMesh | null = null;
  private highwayHeadMesh: THREE.InstancedMesh | null = null;
  private highwayTailMesh: THREE.InstancedMesh | null = null;
  private highwayCars: HighwayVehicleSpec[] = [];

  private rainMesh: THREE.InstancedMesh | null = null;
  private rainData: { x: number; y0: number; z: number; speed: number }[] = [];
  private rainForegroundMesh: THREE.InstancedMesh | null = null;
  private rainForegroundData: { x: number; y0: number; z: number; speed: number }[] = [];
  private rainSplashMesh: THREE.InstancedMesh | null = null;
  private rainSplashData: { x: number; z: number; phase: number; speed: number }[] = [];
  private stormMistMesh: THREE.InstancedMesh | null = null;
  private stormMistData: { x: number; y: number; z: number; speed: number; phase: number; scale: number }[] = [];

  private stagePerformer: ManActor | null = null;
  private crowdSurfActor: THREE.Group = new THREE.Group();
  private realCrowdContainer = new THREE.Group();
  private realPropsContainer = new THREE.Group();
  private realInfraContainer = new THREE.Group();
  private realCourtContainer = new THREE.Group();
  private realCrowdSlots: CrowdGlbSlot[] = [];
  private instancedCrowd!: InstancedCrowdSystem;
  private crowdSpecsCount = 0;
  private baddieMount = new THREE.Group();
  private lastPeopleSignature = '';

  private laserBeams: THREE.Mesh[] = [];
  private confettiMesh: THREE.InstancedMesh | null = null;
  private confettiData: { x: number; y0: number; z: number; speed: number; ph: number }[] = [];

  private lottyPrism!: THREE.Group;
  private directorPrism!: THREE.Group;
  private writtenPrism!: THREE.Group;
  private igPhoneFlash!: THREE.PointLight;
  private basketball!: THREE.Mesh;
  private finaleGroup!: THREE.Group;

  private endingTvShaderMat: THREE.ShaderMaterial | null = null;
  private tvPhosphorLight: THREE.PointLight | null = null;

  private readonly nightBg = new THREE.Color(0x020203);
  private readonly underBg = new THREE.Color(0x03080d);
  private readonly spaceBg = new THREE.Color(0x010102);
  private readonly darkEyeBg = new THREE.Color(0x000000);
  private readonly workColor = new THREE.Color();

  private readonly _pOut = new THREE.Vector3();
  private readonly _lOut = new THREE.Vector3();
  private readonly _tmpMat = new THREE.Matrix4();
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly _tmpEuler = new THREE.Euler();

  public setSeed(seed: number): void {
    const clean = Math.max(1, Math.floor(Math.abs(seed)) % 999999) || 1;
    if (this.activeSeed === clean && this.posCurve) return;
    this.activeSeed = clean;
    this.rebuildBeatCurves();
  }

  public getSequenceSummary(): { seed: number; beats: string[] } {
    return {
      seed: this.activeSeed,
      beats: this.beatSeq.labels,
    };
  }

  public getTrainRideMetrics(): {
    startSec: number;
    endSec: number;
    durationSec: number;
    trackLenMeters: number;
    travelMeters: number;
    avgSpeedMps: number;
    peakSpeedMps: number;
    stationsPassed: string[];
    tunnelsPassed: string[];
  } {
    const dur = Math.max(0.5, this.subwayEndSec - this.subwayStartSec);
    const travel = 148;
    return {
      startSec: Number(this.subwayStartSec.toFixed(2)),
      endSec: Number(this.subwayEndSec.toFixed(2)),
      durationSec: Number(dur.toFixed(2)),
      trackLenMeters: 232,
      travelMeters: travel,
      avgSpeedMps: Number((travel / dur).toFixed(1)),
      peakSpeedMps: Number(((travel * 1.5) / dur).toFixed(1)),
      stationsPassed: [
        'Subway Supertube Station (z=-304..-348)',
        'Midtown Deep Exchange Station (z=-402..-434)',
      ],
      tunnelsPassed: ['Subway Dark Concrete & Factory Tunnel (z=-350..-486)'],
    };
  }

  public getCrowdCount(): number {
    return this.crowdSpecsCount + this.realCrowdSlots.length + (this.stagePerformer ? 1 : 0);
  }

  private rebuildBeatCurves(): void {
    this.beatSeq = generateIntroBeatSequence(this.activeSeed);
    this.timeToULut = buildWarpLut(this.beatSeq.slowAnchors);
    const wps: IntroWaypoint[] = this.beatSeq.waypoints;
    this.posCurve = new THREE.CatmullRomCurve3(
      wps.map((w) => new THREE.Vector3(w.pos[0], w.pos[1], w.pos[2])),
      false,
      'centripetal',
      0.5,
    );
    this.lookCurve = new THREE.CatmullRomCurve3(
      wps.map((w) => new THREE.Vector3(w.look[0], w.look[1], w.look[2])),
      false,
      'centripetal',
      0.5,
    );
    const totalWeight = Math.max(0.001, this.beatSeq.beats.reduce((acc, b) => acc + b.durationWeight, 0));
    const blimpWpIdx = this.beatSeq.beats.findIndex((b) => b.id === 'hollywood_blimp');
    if (blimpWpIdx >= 0) {
      const midU = this.beatSeq.beats
        .slice(0, blimpWpIdx + 1)
        .reduce((acc, b, idx) => acc + (idx === blimpWpIdx ? b.durationWeight * 0.65 : b.durationWeight), 0) /
        totalWeight;
      this.blimpAnchorTime = introTimeForSplineU(midU, this.timeToULut);
    }
    let subwayBeforeW = 0;
    let subwayW = 6.0;
    for (const b of this.beatSeq.beats) {
      if (b.id === 'subway_multi_station') {
        subwayW = b.durationWeight;
        break;
      }
      subwayBeforeW += b.durationWeight;
    }
    this.subwayStartSec = introTimeForSplineU(subwayBeforeW / totalWeight, this.timeToULut);
    this.subwayEndSec = introTimeForSplineU((subwayBeforeW + subwayW) / totalWeight, this.timeToULut);

    // Bake uniform-time camera trajectory LUT and apply 2 symmetric Gaussian passes
    // in time-space over pos, normalized gaze direction, focal mm, and roll to eliminate shakes & pass-by whips.
    const n = CAM_LUT_STEPS + 1;
    const rawPos = new Float32Array(n * 3);
    const rawDir = new Float32Array(n * 3);
    const rawMm = new Float32Array(n);
    const rawRoll = new Float32Array(n);
    const tmpP = new THREE.Vector3();
    const tmpL = new THREE.Vector3();
    const tmpD = new THREE.Vector3();

    for (let i = 0; i < n; i++) {
      const cycT = (i / CAM_LUT_STEPS) * INTRO_CYCLE_SEC;
      const uVal = evalWarpedIntroU(cycT, this.timeToULut);
      const s = this.sampleRawSplineAtU(uVal, tmpP, tmpL);
      tmpD.copy(tmpL).sub(tmpP);
      if (tmpD.lengthSq() < 1e-6) tmpD.set(0, 0, -1);
      else tmpD.normalize();

      rawPos[i * 3] = tmpP.x;
      rawPos[i * 3 + 1] = tmpP.y;
      rawPos[i * 3 + 2] = tmpP.z;
      rawDir[i * 3] = tmpD.x;
      rawDir[i * 3 + 1] = tmpD.y;
      rawDir[i * 3 + 2] = tmpD.z;
      rawMm[i] = s.mm;
      rawRoll[i] = s.rollDeg;
    }

    const gaussianPass = (
      srcP: Float32Array,
      srcD: Float32Array,
      srcM: Float32Array,
      srcR: Float32Array,
      dstP: Float32Array,
      dstD: Float32Array,
      dstM: Float32Array,
      dstR: Float32Array,
    ) => {
      const radius = 14;
      const sigma = 6.5;
      const twoSigSq = 2 * sigma * sigma;
      for (let i = 0; i < n; i++) {
        let px = 0, py = 0, pz = 0;
        let dx = 0, dy = 0, dz = 0;
        let mm = 0, roll = 0, wSum = 0;
        for (let k = -radius; k <= radius; k++) {
          const j = Math.max(0, Math.min(n - 1, i + k));
          const w = Math.exp(-(k * k) / twoSigSq);
          wSum += w;
          px += srcP[j * 3] * w;
          py += srcP[j * 3 + 1] * w;
          pz += srcP[j * 3 + 2] * w;
          dx += srcD[j * 3] * w;
          dy += srcD[j * 3 + 1] * w;
          dz += srcD[j * 3 + 2] * w;
          mm += srcM[j] * w;
          roll += srcR[j] * w;
        }
        const inv = 1 / (wSum || 1);
        dstP[i * 3] = px * inv;
        dstP[i * 3 + 1] = py * inv;
        dstP[i * 3 + 2] = pz * inv;
        const dLen = Math.hypot(dx, dy, dz) || 1;
        dstD[i * 3] = dx / dLen;
        dstD[i * 3 + 1] = dy / dLen;
        dstD[i * 3 + 2] = dz / dLen;
        dstM[i] = mm * inv;
        dstR[i] = roll * inv;
      }
    };

    const midP = new Float32Array(n * 3);
    const midD = new Float32Array(n * 3);
    const midM = new Float32Array(n);
    const midR = new Float32Array(n);
    gaussianPass(rawPos, rawDir, rawMm, rawRoll, midP, midD, midM, midR);
    gaussianPass(midP, midD, midM, midR, this.camLutPos, this.camLutDir, this.camLutMm, this.camLutRoll);
  }

  public init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
    isSoftwareGl: boolean,
  ): void {
    this.disposed = false;
    this.scoreboardRedraws = [];
    this.empireFaceMesh = null;
    this.scene = scene;
    this.camRef = camera;
    this.origCamFar = camera.far;
    camera.far = 920;
    camera.updateProjectionMatrix();

    scene.background = new THREE.Color(0x020203);
    scene.fog = new THREE.FogExp2(0x040304, 0.0024);
    scene.add(this.root);

    document.fonts?.ready.then(() => {
      if (this.disposed) return;
      for (const fn of this.scoreboardRedraws) fn();
    });

    this.brickMats = [];
    this.argManagementSlots = [];
    this.argRepeatSlots = [];
    this.alexSignSlots = [];
    this.directorSignSlots = [];
    this.writtenSignSlots = [];
    this.lottyFaceSlots = [];
    this.finaleSignSlots = [];
    this.subwaySignSlots = [];
    this.underwaterMallSignSlots = [];
    this.arcadeSignSlots = [];
    this.mallSignSlots = [];
    this.citySetSignSlots = [];
    this.heroRacers = [];
    this.cityBuses = [];
    this.trafficSignals = [];

    this.gifShaderMats = [];
    this.marqueeShaderMats = [];
    this.elevatorRails = [];
    this.empireElevators = [];
    this.supertubeChevrons = [];
    this.empireSweepBeams = [];
    this.subwayTrains = [];
    this.bubbleData = [];
    this.blimpProps = [];
    this.rallyCars = [];
    this.dirtbikes = [];
    this.stuntJumpBikes = [];
    this.trafficData = [];
    this.highwayCars = [];
    this.rainData = [];
    this.rainForegroundData = [];
    this.rainSplashData = [];
    this.stormMistData = [];
    this.ambientCloudPuffs = [];
    this.realCrowdSlots = [];
    this.laserBeams = [];
    this.confettiData = [];

    this.root.add(this.realPropsContainer);
    this.instancedCrowd = new InstancedCrowdSystem();
    this.root.add(this.instancedCrowd.group);
    this.buildHighDensityInstancedCrowd();
    this.rebuildBeatCurves();

    const maxAniso = Math.max(1, renderer.capabilities.getMaxAnisotropy());
    this.maxAniso = maxAniso;
    assets.setRenderer?.(renderer);
    const boxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));

    const chromeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc2cbd6, metalness: 0.90, roughness: 0.22 }),
    );
    const goldMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc99238, metalness: 0.86, roughness: 0.26 }),
    );
    const darkMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0b0c10, metalness: 0.78, roughness: 0.34 }),
    );
    const clearGlassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0c1118,
        metalness: 0.18,
        roughness: 0.08,
        transparent: true,
        opacity: isSoftwareGl ? 0.36 : 0.42,
        clearcoat: 1.0,
        depthWrite: false,
      }),
    );
    const waterGlassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x16445e,
        metalness: 0.22,
        roughness: 0.08,
        transparent: true,
        opacity: isSoftwareGl ? 0.32 : 0.38,
        depthWrite: false,
      }),
    );
    // Max Payne Noir palette: deep dark crimson red + sodium amber + wet cold steel (zero pink/purple!)
    const crimsonGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xa80b18 }));
    const deepCrimsonMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x6b060e }));
    const goldGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xd8882a }));
    const cyanGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x4d667e }));
    const redLedMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xc80d1e }));
    this.blankLedTex = this.createBlankLedMatrixTexture(maxAniso);

    // Freakish Noir CGI Sky Dome (backside storm sky sphere with moving clouds, dark red rim & Realism Pack JPG sky)
    this.skyDomeMat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uUnderMix: { value: 0 },
          uSpaceMix: { value: 0 },
          uDarkMix: { value: 0 },
          uSkyTex: { value: this.blankLedTex },
          uHasSkyTex: { value: 0 },
          uSkyTex2: { value: this.blankLedTex },
          uHasSkyTex2: { value: 0 },
        },
        vertexShader: SKY_DOME_VERT,
        fragmentShader: SKY_DOME_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    this.skyDomeMesh = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(520, 40, 28)), this.skyDomeMat);
    this.skyDomeMesh.name = 'NoirSkyDome';
    this.skyDomeMesh.position.set(0, 0, -40);
    this.root.add(this.skyDomeMesh);

    this.skylineRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.0,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    this.skylineRingMesh = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(540, 540, 160, 48, 1, true)),
      this.skylineRingMat,
    );
    this.skylineRingMesh.name = 'SkylinePanoramaRing';
    this.skylineRingMesh.position.set(0, 62, -400);
    this.skylineRingMesh.visible = false;
    this.root.add(this.skylineRingMesh);

    this.roofCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b0c10,
        roughness: 0.86,
        metalness: 0.24,
      }),
    );
    this.root.add(this.realInfraContainer);

    // Deep Chiaroscuro Noir Rain Lighting: tighter shadows, crisp silver-moonlit wet speculars & crimson rim
    this.root.add(new THREE.HemisphereLight(0x4b5c70, 0x030305, 0.48));
    const key = new THREE.DirectionalLight(0xdbe6f4, 1.44);
    key.position.set(24, 72, 26);
    this.root.add(key);
    const rim = new THREE.DirectionalLight(0xb20e1c, 1.38);
    rim.position.set(-28, 56, -240);
    this.root.add(rim);

    // -------------------------------------------------------------------------
    // Animated 4-Frame GIF-Illusion Sheets (Malls, Arcades, Stage, Storefronts)
    // -------------------------------------------------------------------------
    for (let m = 0; m < 3; m++) {
      const atlas = this.createGifCrowdAtlasTexture(m, maxAniso);
      this.gifShaderMats.push(
        this.trackMat(
          new THREE.ShaderMaterial({
            uniforms: {
              uAtlas: { value: atlas },
              uTime: { value: 0 },
              uFps: { value: m === 0 ? 7.5 : m === 1 ? 6.0 : 8.5 },
              uBeat: { value: 0 },
            },
            vertexShader: GIF_ATLAS_VERT,
            fragmentShader: GIF_ATLAS_FRAG,
            transparent: true,
            side: THREE.DoubleSide,
          }),
        ),
      );
    }

    // -------------------------------------------------------------------------
    // 1. FUTURISTIC GLASS LOBBY & MONUMENTAL SKY-STAIRS (`z: +11 .. -6`)
    // -------------------------------------------------------------------------
    const stairTex = this.createStairMetalTexture(maxAniso);
    const stairMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: stairTex.map,
        bumpMap: stairTex.bumpMap,
        bumpScale: 0.028,
        roughness: 0.36,
        metalness: 0.56,
      }),
    );
    const lobbyGroup = new THREE.Group();
    this.root.add(lobbyGroup);

    const lobbyFloor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.4, 0.35, 19)), stairMat);
    lobbyFloor.position.set(0, 37.5, 2.5);
    lobbyGroup.add(lobbyFloor);

    for (const sx of [-5.2, 5.2]) {
      const glassWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 25, 22)), clearGlassMat);
      glassWall.position.set(sx, 49.5, 0);
      lobbyGroup.add(glassWall);
      const mullion = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.3, 25, 0.3)), chromeMat);
      mullion.position.set(sx, 49.5, 4.5);
      lobbyGroup.add(mullion);
    }

    for (let s = 0; s < 22; s++) {
      const f = s / 21;
      const sy = 38.0 + f * 15.2;
      const sz = 7.2 - f * 12.6;
      const step = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.4, 0.28, 0.72)), stairMat);
      step.position.set(0, sy, sz);
      lobbyGroup.add(step);
      const nosing = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(4.36, 0.055, 0.08)),
        s % 2 === 0 ? crimsonGlowMat : deepCrimsonMat,
      );
      nosing.position.set(0, sy + 0.14, sz + 0.33);
      lobbyGroup.add(nosing);
    }
    for (const rx of [-2.25, 2.25]) {
      const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.1, 0.1, 19.8)), chromeMat);
      rail.position.set(rx, 46.8, 0.9);
      rail.rotation.x = 0.87;
      lobbyGroup.add(rail);
    }

    const lobbyKeyLight = new THREE.PointLight(0xdce6f2, 24, 34);
    lobbyKeyLight.position.set(0, 46.5, 4.5);
    const lobbyRedAccent = new THREE.PointLight(0xb8101e, 18, 28);
    lobbyRedAccent.position.set(0, 43.0, -2.5);
    lobbyGroup.add(lobbyKeyLight, lobbyRedAccent);

    // -------------------------------------------------------------------------
    // 2. FAST EXPRESS GLASS ELEVATOR DROP PAST MALLS & ARCADES (`z = -9.5`)
    // -------------------------------------------------------------------------
    const shaftGroup = new THREE.Group();
    shaftGroup.position.set(0, 0, -9.5);
    this.root.add(shaftGroup);

    const railCorners: [number, number][] = [[-2.8, -2.8], [2.8, -2.8], [-2.8, 2.8], [2.8, 2.8]];
    const vRailGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 60, 0.22));
    for (const [rx, rz] of railCorners) {
      const rail = new THREE.Mesh(vRailGeo, chromeMat);
      rail.position.set(rx, 30, rz);
      shaftGroup.add(rail);
      const led = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.08, 60, 0.08)),
        rx < 0 ? crimsonGlowMat : deepCrimsonMat,
      );
      led.position.set(rx * 0.94, 30, rz * 0.94);
      shaftGroup.add(led);
    }

    const floorYList = [6, 13.6, 21.2, 28.8, 36.4, 44.0, 51.6];
    for (let i = 0; i < floorYList.length; i++) {
      const fy = floorYList[i];
      const frameBar = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(5.6, 0.16, 0.14)),
        i % 2 === 0 ? crimsonGlowMat : deepCrimsonMat,
      );
      frameBar.position.set(0, fy, -2.82);
      this.elevatorRails.push(frameBar);
      shaftGroup.add(frameBar);

      const texMallFallback = this.createProceduralMarqueeTexture('MIDTOWN MALL', 'LEVEL ' + (i + 1) + '  OPEN 24H', maxAniso);
      const texArcadeFallback = this.createProceduralMarqueeTexture('NOIR ARCADE', 'FLOOR ' + (i + 1) + '  INSERT COIN', maxAniso);
      const fSign = this.createLedMarqueeSign(
        2.8,
        1.05,
        3.2,
        (i % 3) + 1,
        i * 1.4,
        i % 2 === 0 ? texMallFallback : texArcadeFallback,
      );
      fSign.mesh.name = `ElevatorSign_${i}`;
      fSign.mesh.userData = { checkerRole: 'sign', supportType: 'mounted' };
      fSign.mesh.position.set(0, fy + 1.15, -2.72);
      shaftGroup.add(fSign.mesh);
      if (i % 2 === 0) this.mallSignSlots.push(fSign);
      else this.arcadeSignSlots.push(fSign);

      for (const side of [-1, 1]) {
        const mallDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(9.5, 0.45, 7.8)), darkMetalMat);
        mallDeck.position.set(side * 8.4, fy - 0.6, -4.5);
        shaftGroup.add(mallDeck);
        const gifWall = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(7.2, 4.2)), this.gifShaderMats[i % 3]);
        gifWall.position.set(side * 6.8, fy + 1.8, -5.0);
        gifWall.rotation.y = side > 0 ? -Math.PI * 0.35 : Math.PI * 0.35;
        shaftGroup.add(gifWall);
      }
    }

    // -------------------------------------------------------------------------
    // 3. BIGGER FILLED MULTI-BLOCK FUTURISTIC-GHETTO CITY (`z: -8 -> -700`)
    // Road & sidewalks split around z = -302..-436 so Subway & Underwater Mall sit open to the skyline!
    // -------------------------------------------------------------------------
    const roadTex = this.createWetStreetTexture(maxAniso);
    this.roadMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: roadTex.map,
        bumpMap: roadTex.bumpMap,
        bumpScale: 0.044,
        roughnessMap: roadTex.roughnessMap,
        roughness: 0.36,
        metalness: 0.42,
        clearcoat: 0.94,
        clearcoatRoughness: 0.07,
        envMapIntensity: 1.45,
      }),
    );
    const road1 = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(26, 294)), this.roadMat);
    road1.rotation.x = -Math.PI * 0.5;
    road1.position.set(0, 0.01, -155); // z = -8 .. -302
    const road2 = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(26, 268)), this.roadMat);
    road2.rotation.x = -Math.PI * 0.5;
    road2.position.set(0, 0.01, -670); // z = -536 .. -804 (runs right up to dark brick apartment)
    this.root.add(road1, road2);

    const sidewalkTex = this.createSidewalkConcreteTexture(maxAniso);
    this.sidewalkMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: sidewalkTex.map,
        bumpMap: sidewalkTex.bumpMap,
        bumpScale: 0.046,
        roughness: 0.56,
        metalness: 0.16,
        clearcoat: 0.52,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.15,
      }),
    );
    for (const side of [-1, 1]) {
      const walk1 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.0, 0.22, 294)), this.sidewalkMat);
      walk1.position.set(side * 18.0, 0.1, -155);
      const walk2 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.0, 0.22, 268)), this.sidewalkMat);
      walk2.position.set(side * 18.0, 0.1, -670);
      this.root.add(walk1, walk2);
    }

    // Physical street-racing Jersey concrete barriers + metal crowd-control rails keeping spectators safely behind sides
    const barrierTex = this.createSidewalkConcreteTexture(maxAniso);
    const barrierMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: barrierTex.map,
        bumpMap: barrierTex.bumpMap,
        bumpScale: 0.03,
        color: 0x191a1f,
        roughness: 0.78,
        metalness: 0.20,
      }),
    );
    this.barrierMat = barrierMat;
    const barrierBaseGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 0.88, 6.4));
    const barrierTopRailGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.12, 6.4));
    const raceIntersections = [-46, -98, -150, -202];
    for (let bz = -20; bz >= -294; bz -= 7.0) {
      if (raceIntersections.some((iz) => Math.abs(bz - iz) < 6.4)) continue;
      for (const side of [-1, 1]) {
        const jersey = new THREE.Mesh(barrierBaseGeo, barrierMat);
        jersey.position.set(side * 12.6, 0.44, bz);
        const rail = new THREE.Mesh(barrierTopRailGeo, chromeMat);
        rail.position.set(side * 12.6, 1.15, bz);
        const stripe = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.06, 0.14, 5.8)),
          Math.abs(Math.round(bz)) % 14 < 7 ? crimsonGlowMat : goldGlowMat,
        );
        stripe.position.set(side * 12.24, 0.72, bz);
        this.root.add(jersey, rail, stripe);
      }
    }

    // Glass/chrome city gallery portals (`z: -14 .. -30`)
    for (let z = -15; z >= -29; z -= 4.5) {
      const portalTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(9.6, 0.22, 0.24)), chromeMat);
      portalTop.position.set(0, 8.8, z);
      this.root.add(portalTop);
      const neonTop = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(9.2, 0.08, 0.08)),
        Math.abs(z) % 9 < 4 ? crimsonGlowMat : deepCrimsonMat,
      );
      neonTop.position.set(0, 8.65, z);
      this.supertubeChevrons.push(neonTop);
      this.root.add(neonTop);
      for (const sx of [-4.8, 4.8]) {
        const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.22, 6.4, 0.24)), chromeMat);
        post.position.set(sx, 5.6, z);
        this.root.add(post);
      }
    }

    // Multi-layered filled city extending deep left/right (4 staggered rows deep) & full horizon
    const bTex0 = this.createBuildingFacadeTexture(0, maxAniso);
    const bTex1 = this.createBuildingFacadeTexture(1, maxAniso);
    const bTex2 = this.createBuildingFacadeTexture(2, maxAniso);
    this.arcadeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: bTex1.map,
        bumpMap: bTex1.bumpMap,
        bumpScale: 0.055,
        roughness: 0.56,
        metalness: 0.22,
      }),
    );
    const brickMats = [
      this.trackMat(new THREE.MeshStandardMaterial({ map: bTex0.map, bumpMap: bTex0.bumpMap, bumpScale: 0.055, roughness: 0.66, metalness: 0.16 })),
      this.arcadeMat,
      this.trackMat(new THREE.MeshStandardMaterial({ map: bTex2.map, bumpMap: bTex2.bumpMap, bumpScale: 0.055, roughness: 0.58, metalness: 0.26 })),
    ];
    this.brickMats = brickMats;
    const rng = seededRand(2424);

    // Pre-seeded red basketball scoreboard fallback textures so signs NEVER render blank black centers
    const texSeedArcade = this.createProceduralMarqueeTexture('NOIR ARCADE', 'LIVE 24/7  SCOREBOARD', maxAniso);
    const texSeedMall = this.createProceduralMarqueeTexture('UNDERGROUND MALL', 'SOUTH CENTRAL SECTOR', maxAniso);
    const texSeedTicker = this.createProceduralMarqueeTexture('DOWNTOWN EXPRESSWAY   SECTOR 07   RAIN ALERT', 'LIVE CITY FEED', maxAniso, true);
    const texSeedVerticalTicker = this.createProceduralMarqueeTexture('SECTOR 9   RAINDROPS   NIGHTSHIFT   CRIMSON', 'METROPOLIS', maxAniso, true);

    for (let i = 0; i < 106; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const bz = -14 - i * 7.4;
      for (let tier = 0; tier < 4; tier++) {
        const bx = side * (22.5 + tier * 13.5 + (tier % 2) * 1.6);
        const bw = 9.4 + ((i + tier) % 3) * 2.4;
        // Much taller noir skyscrapers (`28m..114m`) with clear blimp sightline in `z: -605..-665`
        const rawBh = 26 + tier * 14 + (((i * 13 + tier * 17) % 44));
        const bh = bz <= -605 && bz >= -665 && tier <= 1 ? Math.min(rawBh, 27) : rawBh;
        const bd = 7.0 + ((i + tier) % 2) * 1.6;

        const bldg = this.createTiledBuildingMesh(
          bw,
          bh,
          bd,
          brickMats[(i + tier) % brickMats.length],
          this.roofCapMat,
          `CityBuilding_${i}_${tier}`,
        );
        bldg.position.set(bx, bh * 0.5, bz);
        this.root.add(bldg);

        let topRoofY = bh;
        // Setback upper tier crown + HVAC penthouse + aviation red beacon on taller skyscrapers
        if (bh >= 44) {
          const setbackH = 8 + ((i + tier) % 14);
          const setback = this.createTiledBuildingMesh(
            bw * 0.64,
            setbackH,
            bd * 0.68,
            brickMats[(i + tier + 1) % brickMats.length],
            this.roofCapMat,
            `CitySetback_${i}_${tier}`,
          );
          setback.position.set(bx, bh + setbackH * 0.5, bz);
          setback.userData.expectedFloorY = bh;
          this.root.add(setback);
          const sbCrown = new THREE.Mesh(boxGeo, (i + tier) % 2 === 0 ? redLedMat : goldGlowMat);
          sbCrown.scale.set(bw * 0.66, 0.24, bd * 0.70);
          sbCrown.position.set(bx, bh + setbackH + 0.14, bz);
          this.root.add(sbCrown);
          topRoofY = bh + setbackH;
          if ((i + tier) % 3 === 0) {
            const mast = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.12, 8.5, 6)), darkMetalMat);
            mast.position.set(bx, bh + setbackH + 4.25, bz);
            const beacon = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.32, 8, 8)), redLedMat);
            beacon.position.set(bx, bh + setbackH + 8.6, bz);
            this.root.add(mast, beacon);
          }
        } else if (tier === 0 || (i + tier) % 2 === 0) {
          if ((i + tier) % 2 === 0) {
            const tank = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.15, 1.15, 2.3, 8)), darkMetalMat);
            tank.position.set(bx - side * 1.1, bh + 1.15, bz);
            this.root.add(tank);
          } else {
            const crown = new THREE.Mesh(boxGeo, tier % 2 === 0 ? crimsonGlowMat : deepCrimsonMat);
            crown.scale.set(bw * 0.88, 0.22, bd * 0.88);
            crown.position.set(bx, bh + 0.11, bz);
            this.root.add(crown);
          }
        }

        if (tier === 0) {
          const edge = new THREE.Mesh(boxGeo, i % 3 === 0 ? redLedMat : i % 3 === 1 ? deepCrimsonMat : goldGlowMat);
          edge.scale.set(0.18, bh * 0.94, 0.18);
          edge.position.set(bx - side * (bw * 0.5 + 0.08), bh * 0.5, bz + bd * 0.42);
          this.root.add(edge);

          // Storefront sign — mounted proudly outside facade on ground-level retail apron (`+0.42m` clear of building Box3)
          if (bz > -725) {
            const storeMode = [1, 2, 3, 4, 6][i % 5];
            const seedFallback = i % 5 === 0 ? texSeedArcade : i % 5 === 2 ? texSeedMall : texSeedTicker;
            const sSlot = this.createLedMarqueeSign(5.6, 1.85, 3.4, storeMode, i * 0.83, seedFallback);
            const sx = bx - side * (bw * 0.5 + 0.44);
            sSlot.mesh.name = `StoreSign_${i}`;
            sSlot.mesh.userData = { checkerRole: 'sign', supportType: 'mounted' };
            sSlot.mesh.position.set(sx, 4.1, bz);
            sSlot.mesh.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            this.root.add(sSlot.mesh);
            for (const bzOff of [-1.8, 1.8]) {
              const arm = new THREE.Mesh(boxGeo, darkMetalMat);
              arm.scale.set(0.32, 0.14, 0.14);
              arm.position.set(bx - side * (bw * 0.5 + 0.16), 4.1, bz + bzOff);
              this.root.add(arm);
            }
            if (i % 5 === 0) this.arcadeSignSlots.push(sSlot);
            else if (i % 5 === 2) this.mallSignSlots.push(sSlot);
            else this.citySetSignSlots.push(sSlot);
          }

          // Animated Red LED Marquee Strips mounted on rooftop truss above skyline (zero window occlusion)
          if (i % 3 === 1 && bz > -750) {
            const stripMode = [1, 3, 4, 6, 2][(i >> 1) % 5];
            const mqSlot = this.createLedMarqueeSign(7.2, 2.0, 3.6, stripMode, i * 1.19, texSeedTicker);
            const mqY = topRoofY + 1.65;
            const mqX = bx - side * (bw * 0.28);
            mqSlot.mesh.name = `RoofMarquee_${i}`;
            mqSlot.mesh.userData = { checkerRole: 'sign', supportType: 'mounted' };
            mqSlot.mesh.position.set(mqX, mqY, bz);
            mqSlot.mesh.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            this.root.add(mqSlot.mesh);
            for (const bzOff of [-2.4, 2.4]) {
              const leg = new THREE.Mesh(boxGeo, darkMetalMat);
              leg.scale.set(0.18, 0.72, 0.18);
              leg.position.set(mqX + side * 0.14, topRoofY + 0.36, bz + bzOff);
              this.root.add(leg);
            }
            if (i % 6 === 1) this.argRepeatSlots.push(mqSlot);
            else this.citySetSignSlots.push(mqSlot);
          }

          // High-altitude scrolling red LED skyline ticker bands on rooftop frame above roofline (never over windows)
          if (i % 5 === 0 && bh >= 34 && bz > -740) {
            const skyTicker = this.createLedMarqueeSign(8.4, 1.55, 4.8, 1, i * 0.71, texSeedVerticalTicker);
            const stY = topRoofY + 3.9;
            skyTicker.mesh.name = `RoofSkyTicker_${i}`;
            skyTicker.mesh.userData = { checkerRole: 'sign', supportType: 'mounted' };
            skyTicker.mesh.position.set(bx - side * 1.2, stY, bz);
            skyTicker.mesh.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            this.root.add(skyTicker.mesh);
            for (const bzOff of [-2.8, 2.8]) {
              const leg = new THREE.Mesh(boxGeo, darkMetalMat);
              leg.scale.set(0.2, 3.2, 0.2);
              leg.position.set(bx - side * 1.0, topRoofY + 1.6, bz + bzOff);
              this.root.add(leg);
            }
          }

          if (i % 2 === 0 && i < 66) {
            const gif = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(4.4, 2.4)), this.gifShaderMats[i % 3]);
            gif.position.set(bx - side * (bw * 0.5 + 0.16), 1.6, bz);
            gif.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            this.root.add(gif);
          }

          // Storefront canopies/awnings + illuminated shop windows along avenue blocks
          if ((bz > -298 || bz < -540) && bz > -715) {
            const awning = new THREE.Mesh(
              boxGeo,
              i % 3 === 0 ? crimsonGlowMat : i % 3 === 1 ? deepCrimsonMat : goldGlowMat,
            );
            awning.scale.set(0.95, 0.16, 4.6);
            awning.position.set(side * 16.4, 3.1, bz);
            this.root.add(awning);
            const curbBollard = new THREE.Mesh(boxGeo, chromeMat);
            curbBollard.scale.set(0.22, 0.85, 0.22);
            curbBollard.position.set(side * 13.15, 0.425, bz - 1.5);
            this.root.add(curbBollard);
          }

          // Streetlamp poles (kept outside subway/mall trench and diner glass window)
          if ((bz > -298 || bz < -540) && !(side > 0 && bz < -710 && bz > -748)) {
            const pole = new THREE.Mesh(boxGeo, darkMetalMat);
            pole.scale.set(0.18, 5.8, 0.18);
            pole.position.set(side * 13.0, 2.9, bz + 2.0);
            this.root.add(pole);
            const lampHead = new THREE.Mesh(boxGeo, i % 3 === 0 ? redLedMat : goldGlowMat);
            lampHead.scale.set(0.9, 0.18, 0.35);
            lampHead.position.set(side * 12.2, 5.75, bz + 2.0);
            this.root.add(lampHead);
          }
        }
      }
    }

    // Wet painted zebra crosswalks + cycling 3-color overhead traffic light gantries at major intersections
    const crosswalkGeo = this.trackGeo(new THREE.BoxGeometry(1.45, 0.014, 3.2));
    const crosswalkMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xaab4c0 }));
    const stopLineGeo = this.trackGeo(new THREE.BoxGeometry(11.4, 0.015, 0.42));
    const intersections = [-46, -98, -150, -202, -604, -740];
    for (let k = 0; k < intersections.length; k++) {
      const iz = intersections[k];
      for (let sx = -10.8; sx <= 10.81; sx += 2.7) {
        const bar = new THREE.Mesh(crosswalkGeo, crosswalkMat);
        bar.position.set(sx, 0.022, iz);
        this.root.add(bar);
      }
      const stopR = new THREE.Mesh(stopLineGeo, crosswalkMat);
      stopR.position.set(6.2, 0.022, iz + 2.8);
      const stopL = new THREE.Mesh(stopLineGeo, crosswalkMat);
      stopL.position.set(-6.2, 0.022, iz - 2.8);
      this.root.add(stopR, stopL);

      if (iz > -520) {
        for (const side of [-1, 1]) {
          const mastPole = new THREE.Mesh(boxGeo, chromeMat);
          mastPole.scale.set(0.24, 7.6, 0.24);
          mastPole.position.set(side * 13.2, 3.8, iz);
          const mastArm = new THREE.Mesh(boxGeo, chromeMat);
          mastArm.scale.set(11.6, 0.18, 0.18);
          mastArm.position.set(side * 7.4, 7.45, iz);
          this.root.add(mastPole, mastArm);

          for (const headOff of [side * 3.8, side * 8.2]) {
            const housing = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.65, 1.65, 0.52)), darkMetalMat);
            housing.position.set(headOff, 6.95, iz);
            this.root.add(housing);

            const redM = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xd91220 }));
            const amberM = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xd98a1e }));
            const greenM = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x269e5c }));
            const lensGeo = this.trackGeo(new THREE.BoxGeometry(0.38, 0.36, 0.12));
            const bulbFaces = [
              { y: 7.42, mat: redM },
              { y: 6.95, mat: amberM },
              { y: 6.48, mat: greenM },
            ];
            for (const b of bulbFaces) {
              const lfFront = new THREE.Mesh(lensGeo, b.mat);
              lfFront.position.set(headOff, b.y, iz + 0.28);
              const lfBack = new THREE.Mesh(lensGeo, b.mat);
              lfBack.position.set(headOff, b.y, iz - 0.28);
              this.root.add(lfFront, lfBack);
            }
            this.trafficSignals.push({
              redMat: redM,
              amberMat: amberM,
              greenMat: greenM,
              phase: k * 1.35 + (side > 0 ? 0 : 2.1),
            });
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // SUPER-HIGH MULTI-TIER ELEVATED HIGHWAYS + MOVING HIGHWAY HEADLIGHTS/TAILLIGHTS
    // -------------------------------------------------------------------------
    const highwayConcreteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x101116, roughness: 0.72, metalness: 0.34 }),
    );
    const highwaySpans: { z: number; y: number; width: number; depth: number }[] = [
      { z: -56, y: 18.5, width: 120, depth: 5.8 },
      { z: -124, y: 31.5, width: 150, depth: 6.4 },
      { z: -146, y: 18.5, width: 120, depth: 5.6 },
      { z: -196, y: 45.5, width: 170, depth: 6.8 },
      { z: -248, y: 29.5, width: 140, depth: 5.8 },
      { z: -304, y: 18.5, width: 120, depth: 5.2 },
      { z: -362, y: 24.0, width: 140, depth: 5.4 },
      { z: -438, y: 34.0, width: 155, depth: 6.0 },
      { z: -498, y: 21.5, width: 130, depth: 5.4 },
      { z: -652, y: 51.0, width: 185, depth: 6.6 },
      { z: -718, y: 24.5, width: 140, depth: 5.6 },
      { z: -774, y: 36.0, width: 165, depth: 6.2 },
    ];
    for (let h = 0; h < highwaySpans.length; h++) {
      const hw = highwaySpans[h];
      const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(hw.width, 1.45, hw.depth)), highwayConcreteMat);
      deck.position.set(0, hw.y, hw.z);
      this.root.add(deck);

      // Jersey rails + crimson LED underside & scrolling gantry boards
      for (const rzOff of [-hw.depth * 0.5 + 0.16, hw.depth * 0.5 - 0.16]) {
        const jRail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(hw.width, 0.72, 0.34)), darkMetalMat);
        jRail.position.set(0, hw.y + 1.05, hw.z + rzOff);
        this.root.add(jRail);
      }
      const underLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(hw.width, 0.16, 0.22)), crimsonGlowMat);
      underLed.position.set(0, hw.y - 0.78, hw.z + hw.depth * 0.5);
      this.root.add(underLed);

      // Massive twin concrete support piers safely outside the 26m central avenue
      for (const px of [-26, 26, -54, 54]) {
        const pier = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, hw.y, 2.2)), highwayConcreteMat);
        pier.position.set(px, hw.y * 0.5, hw.z);
        this.root.add(pier);
      }

      // Highway overhead sodium streetlamps + glowing red LED highway ticker sign over lanes
      for (let lx = -48; lx <= 48; lx += 24) {
        const lampMast = new THREE.Mesh(boxGeo, darkMetalMat);
        lampMast.scale.set(0.22, 4.4, 0.22);
        lampMast.position.set(lx, hw.y + 2.8, hw.z);
        const lampLum = new THREE.Mesh(boxGeo, goldGlowMat);
        lampLum.scale.set(1.1, 0.2, 0.55);
        lampLum.position.set(lx, hw.y + 5.0, hw.z);
        this.root.add(lampMast, lampLum);
      }
      if (h % 2 === 0 && hw.y < 38) {
        const hwySign = this.createLedMarqueeSign(10.5, 1.85, 4.5, 1, h * 0.9, texSeedTicker);
        hwySign.mesh.name = `HighwayGantrySign_${h}`;
        hwySign.mesh.userData = { checkerRole: 'sign', supportType: 'mounted' };
        hwySign.mesh.position.set(0, hw.y + 3.2, hw.z + hw.depth * 0.5 + 0.15);
        this.root.add(hwySign.mesh);
        for (const sx of [-4.2, 4.2]) {
          const post = new THREE.Mesh(boxGeo, darkMetalMat);
          post.scale.set(0.2, 1.6, 0.2);
          post.position.set(sx, hw.y + 1.8, hw.z + hw.depth * 0.5 - 0.12);
          this.root.add(post);
        }
      }

      // Populate moving highway cars along this X-axis viaduct
      for (let v = 0; v < 4; v++) {
        this.highwayCars.push({
          x: 0,
          y: hw.y + 1.05,
          z: hw.z + (v % 2 === 0 ? -hw.depth * 0.22 : hw.depth * 0.22),
          span: hw.width,
          pos0: -hw.width * 0.5 + v * (hw.width * 0.25),
          speed: (v % 2 === 0 ? 1 : -1) * (20 + (h % 3) * 6 + v * 2.5),
          axis: 'x',
        });
      }
    }

    // Parallel north-south high expressways flanking the city blocks (`x = ±44`, `y = 26.5 & 41.5`)
    for (const ex of [-44, 44]) {
      for (const ey of [26.5, 41.5]) {
        const longDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.2, 1.5, 780)), highwayConcreteMat);
        longDeck.position.set(ex, ey, -395);
        const longLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 0.22, 780)), redLedMat);
        longLed.position.set(ex - Math.sign(ex) * 3.5, ey - 0.65, -395);
        this.root.add(longDeck, longLed);
        for (let v = 0; v < 8; v++) {
          this.highwayCars.push({
            x: ex + (v % 2 === 0 ? -1.4 : 1.4),
            y: ey + 1.05,
            z: 0,
            span: 760,
            pos0: -v * 94,
            speed: (v % 2 === 0 ? 1 : -1) * (28 + (v % 4) * 5),
            axis: 'z',
          });
        }
      }
    }

    // Instanced moving elevated-highway 3D cars (chassis body + tinted glass cabin + headlights + crimson taillights)
    const hwBodyGeo = this.trackGeo(new THREE.BoxGeometry(1.75, 0.68, 3.85));
    const hwCabinGeo = this.trackGeo(new THREE.BoxGeometry(1.42, 0.48, 1.95));
    const hwLightGeo = this.trackGeo(new THREE.BoxGeometry(1.18, 0.24, 0.24));
    this.highwayBodyMesh = new THREE.InstancedMesh(
      hwBodyGeo,
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x161920, metalness: 0.72, roughness: 0.26 })),
      this.highwayCars.length,
    );
    this.highwayCabinMesh = new THREE.InstancedMesh(
      hwCabinGeo,
      this.trackMat(new THREE.MeshPhysicalMaterial({ color: 0x090b10, metalness: 0.84, roughness: 0.08, clearcoat: 1.0 })),
      this.highwayCars.length,
    );
    this.highwayHeadMesh = new THREE.InstancedMesh(
      hwLightGeo,
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffebc2 })),
      this.highwayCars.length,
    );
    this.highwayTailMesh = new THREE.InstancedMesh(
      hwLightGeo,
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xd80b1c })),
      this.highwayCars.length,
    );
    this.root.add(this.highwayBodyMesh, this.highwayCabinMesh, this.highwayHeadMesh, this.highwayTailMesh);

    // -------------------------------------------------------------------------
    // 360-DEGREE HORIZON MEGACITY SKYLINE RING (`R = 165 .. 395m`)
    // -------------------------------------------------------------------------
    for (let s = 0; s < 56; s++) {
      const ang = (s / 56) * Math.PI * 2;
      const rad = 165 + (s % 4) * 58;
      let sx = Math.sin(ang) * rad;
      const sz = -395 + Math.cos(ang) * (rad * 1.15);
      const sw = 18 + (s % 5) * 6;
      const sh = 52 + ((s * 17) % 88);
      const sd = 18 + ((s * 3) % 12);
      // Keep central canyon corridor (`|x| < 105`) and dark apartment/eye chamber (`z = -855..45`) completely clear of horizon towers
      if (Math.abs(sx) < 105 && sz > -855 && sz < 45) {
        const pushSide = sx >= 0 ? 1 : -1;
        sx = pushSide * (108 + (s % 4) * 24);
      }
      const tower = this.createTiledBuildingMesh(
        sw,
        sh,
        sd,
        brickMats[s % brickMats.length],
        this.roofCapMat,
        `HorizonTower_${s}`,
      );
      tower.position.set(sx, sh * 0.5, sz);
      this.root.add(tower);
      const beacon = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.55, 6, 6)), redLedMat);
      beacon.position.set(sx, sh + 1.2, sz);
      this.root.add(beacon);
    }

    // Horizon skyline backdrop flanking well behind apartment & eye chamber (-858, keeping center |x|<28 open)
    for (let hx = -72; hx <= 72; hx += 12) {
      if (Math.abs(hx) < 28) continue;
      const bh = 44 + Math.abs((hx * 3) % 52);
      const hb = this.createTiledBuildingMesh(
        11.5,
        bh,
        10.5,
        brickMats[Math.abs(hx) % brickMats.length],
        this.roofCapMat,
        `FarBackdropTower_${hx}`,
      );
      hb.position.set(hx, bh * 0.5, -858);
      this.root.add(hb);
    }

    // -------------------------------------------------------------------------
    // 3C. HERO 3RD-PERSON MOVIE RACER CARS + ARTICULATED CITY TRANSIT BUSES
    // -------------------------------------------------------------------------
    const heroCarColors = [0x0c0d12, 0x16090c, 0x14171f, 0x0a0a0d];
    for (let h = 0; h < 4; h++) {
      const racer = this.buildRallyCar(heroCarColors[h], chromeMat, darkMetalMat, maxAniso, h + 20, -1);
      this.root.add(racer.group, racer.spray, racer.trail);
      this.heroRacers.push(racer);
    }

    for (let b = 0; b < 4; b++) {
      const dir: 1 | -1 = b % 2 === 0 ? 1 : -1;
      const bus = this.buildCityBus(chromeMat, darkMetalMat, cyanGlowMat, crimsonGlowMat, b, dir);
      this.root.add(bus.group);
      this.cityBuses.push(bus);
    }

    // -------------------------------------------------------------------------
    // 4B. ROOFTOP CHASE DECKS (`z: -214 .. -260`, `y: 22.8`)
    // -------------------------------------------------------------------------
    const roofTex = this.createSidewalkConcreteTexture(maxAniso);
    this.rooftopMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: roofTex.map,
        bumpMap: roofTex.bumpMap,
        bumpScale: 0.032,
        roughness: 0.76,
        metalness: 0.18,
      }),
    );
    const roofDecks: { x: number; w: number; z0: number; z1: number; y: number }[] = [
      { x: -3.2, w: 12.6, z0: -206, z1: -224, y: 22.0 },
      { x: 1.8,  w: 13.6, z0: -226, z1: -244, y: 21.8 },
    ];
    for (let rIdx = 0; rIdx < roofDecks.length; rIdx++) {
      const rd = roofDecks[rIdx];
      const len = Math.abs(rd.z1 - rd.z0);
      const midZ = (rd.z0 + rd.z1) * 0.5;
      const slab = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(rd.w, 1.2, len)), this.rooftopMat);
      slab.position.set(rd.x, rd.y - 0.6, midZ);
      this.root.add(slab);

      for (const sx of [-1, 1]) {
        const parapet = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 1.05, len)), this.rooftopMat);
        parapet.position.set(rd.x + sx * (rd.w * 0.5 - 0.22), rd.y + 0.5, midZ);
        this.root.add(parapet);
        const edgeGlow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.12, len)), rIdx === 0 ? crimsonGlowMat : cyanGlowMat);
        edgeGlow.position.set(rd.x + sx * (rd.w * 0.5 - 0.2), rd.y + 1.06, midZ);
        this.root.add(edgeGlow);
      }
      const stairBox = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 2.8, 3.6)), this.rooftopMat);
      stairBox.position.set(rd.x + (rIdx === 0 ? -3.6 : 3.8), rd.y + 1.4, midZ + 2.2);
      const acUnit = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, 1.2, 1.8)), chromeMat);
      acUnit.position.set(rd.x + (rIdx === 0 ? 3.4 : -3.6), rd.y + 0.6, midZ - 2.6);
      const waterTank = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.15, 1.15, 2.5, 10)), darkMetalMat);
      waterTank.position.set(rd.x + (rIdx === 0 ? -4.2 : 4.1), rd.y + 2.8, midZ - 4.4);
      const tankLeg = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.9, 1.2, 1.6, 4)), chromeMat);
      tankLeg.position.set(waterTank.position.x, rd.y + 0.8, waterTank.position.z);
      const antMast = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.1, 6.2, 6)), chromeMat);
      antMast.position.set(rd.x + (rIdx === 0 ? 4.4 : -4.4), rd.y + 3.1, midZ + 4.0);
      const antBeacon = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.2, 8, 8)), redLedMat);
      antBeacon.position.set(antMast.position.x, rd.y + 6.25, antMast.position.z);
      this.root.add(stairBox, acUnit, waterTank, tankLeg, antMast, antBeacon);
    }

    // -------------------------------------------------------------------------
    // 3B. LONG RACE: 16 STREET CARS (DRIFT + ONCOMING) & 12 WHEELIE DIRTBIKES (`z: -16..-296`)
    // -------------------------------------------------------------------------
    this.dirtbikeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.createRallyLiveryTexture(0xa80b18, maxAniso),
        roughness: 0.28,
        metalness: 0.52,
      }),
    );
    const rallyColors = [
      0x0b0c10, 0x7c0a14, 0x161922, 0x222630, 0x9c101b, 0x101216, 0x62080f, 0x1d2028,
      0x0d0e12, 0x8a0d18, 0x242834, 0xb87624, 0x121318, 0x56070d, 0x2c303a, 0x090a0d,
    ];
    for (let c = 0; c < 16; c++) {
      const dir: 1 | -1 = c >= 10 ? 1 : -1;
      const car = this.buildRallyCar(rallyColors[c], chromeMat, darkMetalMat, maxAniso, c, dir);
      this.root.add(car.group);
      this.root.add(car.spray);
      this.root.add(car.trail);
      this.rallyCars.push(car);
    }

    const bikeColors = [0x9e0c18, 0x2a313d, 0x6a0810, 0xc27a24, 0x12141a, 0x7c0c16, 0x343a46, 0x8c0e19, 0x181b22, 0xb01220, 0x424a58, 0x58080e];
    for (let b = 0; b < 12; b++) {
      const bike = this.buildDirtbike(bikeColors[b], chromeMat, darkMetalMat, b);
      this.root.add(bike.group);
      this.root.add(bike.spray);
      this.root.add(bike.dirtSpecks);
      this.root.add(bike.trail);
      this.dirtbikes.push(bike);
    }

    // 6 Building-jumping stunt dirtbike riders leaping between rooftops, ramps, and street spans with slow-mo spinning wheels & flying dirt specks
    const jumpArcs: { from: [number, number, number]; to: [number, number, number]; color: number }[] = [
      { from: [-10.5, 16.5, -72], to: [10.5, 16.5, -82], color: 0x9e0c18 },
      { from: [11.0, 18.0, -130], to: [-11.0, 17.5, -142], color: 0x3a4654 },
      { from: [-10.0, 17.0, -184], to: [10.0, 18.5, -196], color: 0xc27a24 },
      { from: [-3.8, 22.2, -216], to: [1.4, 22.0, -230], color: 0xb01220 },
      { from: [2.8, 22.2, -222], to: [-2.4, 22.0, -235], color: 0x262c36 },
      { from: [-11.5, 22.0, -236], to: [11.5, 21.5, -245], color: 0x7c0c16 },
    ];
    for (let j = 0; j < jumpArcs.length; j++) {
      const arc = jumpArcs[j];
      const stunt = this.buildDirtbike(arc.color, chromeMat, darkMetalMat, 20 + j);
      stunt.isStuntJumper = true;
      stunt.jumpFrom = arc.from;
      stunt.jumpTo = arc.to;
      stunt.phase = j * 0.55;
      stunt.speed = 24.0;
      this.root.add(stunt.group, stunt.spray, stunt.dirtSpecks, stunt.trail);
      this.stuntJumpBikes.push(stunt);
    }

    // High-altitude hover traffic + dense slanting driving Noir Rain + ground rain splashes
    const trafGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.18, 4.6));
    this.trafficMesh = new THREE.InstancedMesh(trafGeo, redLedMat, 88);
    for (let i = 0; i < 88; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.trafficData.push({
        x: side * (5.2 + (i % 5) * 4.2),
        y: 7.5 + (i % 7) * 4.6,
        z0: -((i * 19) % 760),
        speed: (i % 2 === 0 ? 1 : -1) * (26 + (i % 5) * 6),
      });
    }
    this.root.add(this.trafficMesh);

    const rainGeo = this.trackGeo(new THREE.BoxGeometry(0.020, 1.85, 0.020));
    const rainMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xc8d6e6, transparent: true, opacity: 0.52 }),
    );
    this.rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, 2400);
    for (let i = 0; i < 2400; i++) {
      this.rainData.push({
        x: (rng() - 0.5) * 64,
        y0: rng() * 48,
        z: -8 - rng() * 794,
        speed: 34 + rng() * 20,
      });
    }
    this.root.add(this.rainMesh);

    const fgRainGeo = this.trackGeo(new THREE.BoxGeometry(0.028, 2.35, 0.028));
    const fgRainMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xdae4f0, transparent: true, opacity: 0.56 }),
    );
    this.rainForegroundMesh = new THREE.InstancedMesh(fgRainGeo, fgRainMat, 460);
    for (let i = 0; i < 460; i++) {
      this.rainForegroundData.push({
        x: (rng() - 0.5) * 26,
        y0: rng() * 40,
        z: -10 - rng() * 792,
        speed: 44 + rng() * 18,
      });
    }
    this.root.add(this.rainForegroundMesh);

    const splashGeo = this.trackGeo(new THREE.RingGeometry(0.06, 0.20, 10));
    splashGeo.rotateX(-Math.PI * 0.5);
    const splashMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xb6c6d8, transparent: true, opacity: 0.44, depthWrite: false }),
    );
    this.rainSplashMesh = new THREE.InstancedMesh(splashGeo, splashMat, 460);
    for (let i = 0; i < 460; i++) {
      const rz = i < 240 ? -12 - rng() * 286 : -538 - rng() * 260;
      this.rainSplashData.push({
        x: (rng() - 0.5) * 34,
        z: rz,
        phase: rng(),
        speed: 3.0 + rng() * 2.4,
      });
    }
    this.root.add(this.rainSplashMesh);

    const mistTex = this.createCloudPuffTexture(maxAniso);
    const stormMistMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: mistTex,
        color: 0x5c6878,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.stormMistMesh = new THREE.InstancedMesh(this.trackGeo(new THREE.PlaneGeometry(14, 5.2)), stormMistMat, 72);
    for (let i = 0; i < 72; i++) {
      const mz = i < 36 ? -18 - rng() * 280 : -542 - rng() * 256;
      this.stormMistData.push({
        x: (rng() - 0.5) * 28,
        y: 1.6 + rng() * 3.8,
        z: mz,
        speed: 0.6 + rng() * 1.1,
        phase: rng() * Math.PI * 2,
        scale: 0.85 + rng() * 0.85,
      });
    }
    this.root.add(this.stormMistMesh);

    // -------------------------------------------------------------------------
    // LABEL 1: MONUMENTAL EMPIRE BILLBOARD MEGATOWER (`z = -272`, animated windows, elevators, spire)
    // -------------------------------------------------------------------------
    const empireGroup = new THREE.Group();
    empireGroup.position.set(0, 22.8, -272.0);
    this.root.add(empireGroup);

    const empTowerTex = this.createEmpireTowerTexture(maxAniso);
    const empireTowerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: empTowerTex.map,
        bumpMap: empTowerTex.bumpMap,
        bumpScale: 0.04,
        emissiveMap: empTowerTex.emissiveMap,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.85,
        roughness: 0.32,
        metalness: 0.68,
      }),
    );
    // Main 68m stepped black glass skyscraper rising out of street level (`y: -22.8 -> +45.2` relative to empireGroup)
    const empireBase = this.createTiledBuildingMesh(
      22.0,
      56.0,
      12.0,
      empireTowerMat,
      this.roofCapMat,
      'EmpireMegatowerBase',
    );
    empireBase.position.set(0, 5.2, -8.2);
    empireGroup.add(empireBase);

    const empireUpper = this.createTiledBuildingMesh(
      15.6,
      20.0,
      9.2,
      empireTowerMat,
      this.roofCapMat,
      'EmpireMegatowerUpper',
    );
    empireUpper.position.set(0, 42.0, -8.2);
    empireUpper.userData.expectedFloorY = 54.8;
    empireGroup.add(empireUpper);

    const empireCrown = new THREE.Mesh(boxGeo, redLedMat);
    empireCrown.scale.set(16.0, 0.32, 9.6);
    empireCrown.position.set(0, 52.2, -8.2);
    empireGroup.add(empireCrown);

    const empSpire = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.12, 0.55, 18.0, 8)), chromeMat);
    empSpire.position.set(0, 61.2, -8.2);
    const empBeacon = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.42, 8, 8)), redLedMat);
    empBeacon.position.set(0, 70.4, -8.2);
    empireGroup.add(empSpire, empBeacon);

    // Steel structural I-beam struts bridging tower front wall (`z = -2.2`) to cantilevered EMPIRE billboard frame (`z = -0.63`)
    for (const bx of [-5.8, 0, 5.8]) {
      for (const by of [-2.8, 2.8]) {
        const strut = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.32, 1.56)), darkMetalMat);
        strut.position.set(bx, by, -1.42);
        empireGroup.add(strut);
      }
    }

    // Twin exterior glass elevator shafts on left & right of Empire Tower with glowing moving cabs
    for (const side of [-1, 1]) {
      const shaftGlass = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.1, 52.0, 2.1)), clearGlassMat);
      shaftGlass.position.set(side * 12.2, 5.0, -6.3);
      const shaftFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.22, 52.0, 0.22)), chromeMat);
      shaftFrame.position.set(side * 13.25, 5.0, -5.3);
      const shaftStrip = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.1, 52.0, 0.1)), redLedMat);
      shaftStrip.position.set(side * 11.15, 5.0, -5.25);
      empireGroup.add(shaftGlass, shaftFrame, shaftStrip);

      const cab = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(1.75, 2.8, 1.75)),
        this.trackMat(new THREE.MeshBasicMaterial({ color: side < 0 ? 0xffb85c : 0xd81224 })),
      );
      cab.position.set(side * 12.2, 0, -6.3);
      empireGroup.add(cab);
      this.empireElevators.push({ mesh: cab, x: side * 12.2, phase: side < 0 ? 0 : 1.7, minY: -18, maxY: 28 });
    }

    const empireBillboardGroup = new THREE.Group();
    empireBillboardGroup.name = 'EmpireHeroBillboard';
    empireBillboardGroup.userData = { checkerRole: 'billboard', supportType: 'mounted', heroLabel: 'EMPIRE' };
    empireGroup.add(empireBillboardGroup);

    const empireFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.2, 9.1, 0.58)), darkMetalMat);
    empireFrame.position.set(0, 0, -0.34);
    empireBillboardGroup.add(empireFrame);

    const empireRedRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.5, 9.4, 0.25)), redLedMat);
    empireRedRim.position.set(0, 0, -0.45);
    empireBillboardGroup.add(empireRedRim);

    const empireBackScreen = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(15.2, 8.2)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0x020204 })),
    );
    empireBackScreen.position.set(0, 0, 0.01);
    empireBillboardGroup.add(empireBackScreen);

    this.empireMissingTex = this.createEmpireBillboardTexture(maxAniso);
    this.empireFaceMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: assets.empireVideoTexture ?? assets.brandTextures.empire ?? this.empireMissingTex,
        color: 0xffffff,
        side: THREE.FrontSide,
        toneMapped: true,
      }),
    );
    const empireFace = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(15.2, 8.2)), this.empireFaceMat);
    empireFace.position.set(0, 0, 0.04);
    this.empireFaceMesh = empireFace;
    empireBillboardGroup.add(empireFace);
    this.syncEmpireBillboardAspect();

    const sweepGeo = this.trackGeo(new THREE.ConeGeometry(2.2, 26, 12, 1, true));
    sweepGeo.translate(0, 13, 0);
    for (let s = 0; s < 2; s++) {
      const beam = new THREE.Mesh(
        sweepGeo,
        this.trackMat(
          new THREE.MeshBasicMaterial({
            color: s === 0 ? 0xc80e20 : 0xd89038,
            transparent: true,
            opacity: 0.14,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
          }),
        ),
      );
      beam.position.set(s === 0 ? -6.8 : 6.8, 4.2, -0.4);
      this.empireSweepBeams.push(beam);
      empireGroup.add(beam);
    }

    // -------------------------------------------------------------------------
    // LABEL 2: ARG MANAGEMENT VIDEO SIGN (`sign-arg-management-90s.mp4` / PNG, big & bright, FrontSide)
    // Placed unobstructed in the open avenue past empireTower's rear face (`z = -296.5`), grounded on twin steel gantry pylons
    // -------------------------------------------------------------------------
    this.argSignGroup = new THREE.Group();
    this.argSignGroup.position.set(0.0, 14.8, -296.5);
    this.root.add(this.argSignGroup);

    const texArgFallback = this.createProceduralMarqueeTexture('ARG MANAGEMENT', 'MUSIC  MEDIA  FILMS', maxAniso);
    const argBuilt = this.createLedMarqueeSign(11.6, 5.2, 2.8, 0, 0, texArgFallback);
    argBuilt.mesh.name = 'ArgManagementSign';
    argBuilt.mesh.userData = { checkerRole: 'sign', supportType: 'mounted', heroLabel: 'ARG MANAGEMENT' };
    this.argManagementSlots.push(argBuilt);
    this.argSignGroup.add(argBuilt.mesh);

    const argGantryBeam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.8, 0.36, 0.42)), darkMetalMat);
    argGantryBeam.position.set(0, 12.1, -296.75);
    this.root.add(argGantryBeam);
    for (const ax of [-5.2, 5.2]) {
      const argPylon = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 12.2, 0.45)), darkMetalMat);
      argPylon.position.set(ax, 6.1, -296.75);
      this.root.add(argPylon);
    }

    // -------------------------------------------------------------------------
    // 6. EXTENDED SUBWAY STATION -> LONG ENCLOSED DARK TUNNEL W/ CRACK LIGHT LEAKS (`z: -302 .. -472`)
    // -------------------------------------------------------------------------
    const subwayGroup = new THREE.Group();
    subwayGroup.position.set(0, -8.5, -384.0);
    this.root.add(subwayGroup);

    // Station entry portal (`localZ = +34 .. +84`, `worldZ = -350 .. -300`)
    const diveRamp = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(14.5, 0.45, 19.0)),
      this.roadMat,
    );
    diveRamp.position.set(0, 4.3, 75.0);
    diveRamp.rotation.x = 0.44;
    subwayGroup.add(diveRamp);
    const portalArch = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(19.2, 1.1, 1.1)), chromeMat);
    portalArch.position.set(0, 9.2, 81.0);
    const texPortalFallback = this.createProceduralMarqueeTexture('SUBWAY SUPERTUBE', 'EXPRESS LINE', maxAniso, true);
    const portalBuilt = this.createLedMarqueeSign(11.6, 2.8, 4.4, 4, 2.2, texPortalFallback);
    portalBuilt.mesh.name = 'SubwaySupertubeSign';
    portalBuilt.mesh.userData = { checkerRole: 'sign', supportType: 'mounted' };
    portalBuilt.mesh.position.set(0, 10.9, 81.4);
    this.subwaySignSlots.push(portalBuilt);
    subwayGroup.add(portalArch, portalBuilt.mesh);

    const subTileTex = this.createSubwayTileTexture(maxAniso);
    this.subTileMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: subTileTex.map,
        bumpMap: subTileTex.bumpMap,
        bumpScale: 0.024,
        roughness: 0.22,
        metalness: 0.26,
      }),
    );
    const subFloor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(19.5, 0.45, 184)), this.subTileMat);
    subFloor.position.set(0, -0.22, -4);
    subwayGroup.add(subFloor);

    // Raised station boarding curbs & glass supertube canopy along station zone (`localZ = +36 .. +80`)
    const texRouteFallback = this.createProceduralMarqueeTexture('METRO 24 EXPRESS', 'NEXT TRAIN ARRIVING', maxAniso, true);
    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 0.65, 44)), this.subTileMat);
      curb.position.set(side * 7.6, 0.32, 58);
      const yellowEdge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 0.1, 44)), goldGlowMat);
      yellowEdge.position.set(side * 5.75, 0.68, 58);
      subwayGroup.add(curb, yellowEdge);

      const stWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 6.2, 44)), this.subTileMat);
      stWall.position.set(side * 9.5, 3.1, 58);
      subwayGroup.add(stWall);

      const tubeGlassSide = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(46, 9.8)), clearGlassMat);
      tubeGlassSide.position.set(side * 9.3, 4.9, 57);
      tubeGlassSide.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      subwayGroup.add(tubeGlassSide);

      const routeBuilt = this.createLedMarqueeSign(16.0, 2.3, 4.6, side < 0 ? 1 : 6, side < 0 ? 0.5 : 2.1, texRouteFallback);
      routeBuilt.mesh.name = `SubwayRouteSign_${side > 0 ? 'R' : 'L'}`;
      routeBuilt.mesh.userData = { checkerRole: 'sign', supportType: 'mounted' };
      routeBuilt.mesh.position.set(side * 9.0, 5.2, 56);
      routeBuilt.mesh.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      this.subwaySignSlots.push(routeBuilt);
      subwayGroup.add(routeBuilt.mesh);
    }

    // Glass supertube sky-roof only at the station entrance (`localZ = +34 .. +82`)
    const subSkyRoof = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(18.8, 48)), clearGlassMat);
    subSkyRoof.rotation.x = Math.PI * 0.5;
    subSkyRoof.position.set(0, 9.8, 58);
    subwayGroup.add(subSkyRoof);

    for (let rz = 36; rz <= 80; rz += 4.5) {
      const ribTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(19.0, 0.28, 0.32)), chromeMat);
      ribTop.position.set(0, 9.7, rz);
      subwayGroup.add(ribTop);
      for (const sx of [-9.4, 9.4]) {
        const ribCol = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 9.8, 0.32)), chromeMat);
        ribCol.position.set(sx, 4.9, rz);
        subwayGroup.add(ribCol);
      }
      const ribLed = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(18.2, 0.1, 0.1)),
        Math.abs(Math.round(rz)) % 9 === 0 ? cyanGlowMat : redLedMat,
      );
      ribLed.position.set(0, 9.45, rz);
      subwayGroup.add(ribLed);
    }

    // Long Enclosed Dark & Dimly Lit Concrete Tunnel (`localZ = -102 .. +34`, `worldZ = -486 .. -350`)
    this.darkTunnelWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x16181d,
        roughness: 0.72,
        metalness: 0.22,
      }),
    );
    this.darkTunnelCeilingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x121418,
        roughness: 0.86,
        metalness: 0.16,
      }),
    );
    const tunnelCeiling = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(20.4, 0.95, 138)), this.darkTunnelCeilingMat);
    tunnelCeiling.position.set(0, 9.95, -34);
    const tunnelPortalCollar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(20.4, 1.4, 1.2)), darkMetalMat);
    tunnelPortalCollar.position.set(0, 9.4, 34.5);
    subwayGroup.add(tunnelCeiling, tunnelPortalCollar);
    for (const side of [-1, 1]) {
      const darkWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.95, 10.6, 138)), this.darkTunnelWallMat);
      darkWall.position.set(side * 9.6, 4.9, -34);
      subwayGroup.add(darkWall);
    }

    // Wet dark-steel floor reflection strips flanking track bed for streaking specular shimmer
    const wetSteelFloorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x101318,
        roughness: 0.16,
        metalness: 0.84,
      }),
    );
    const wetCorridorStrip = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(5.6, 168)), wetSteelFloorMat);
    wetCorridorStrip.rotation.x = -Math.PI * 0.5;
    wetCorridorStrip.position.set(1.2, 0.025, -14);
    subwayGroup.add(wetCorridorStrip);

    // Structural ribs, dim sparse lights, and scattered bright crack light-seepage inside dark tunnel
    const crackAmberMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffcf78 }));
    const crackSteelMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x90b6d8 }));
    const crackSpillMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffc668,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    for (let rz = -98, idx = 0; rz <= 32; rz += 7.5, idx++) {
      const ribTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(19.0, 0.42, 0.56)), darkMetalMat);
      ribTop.position.set(0, 9.28, rz);
      subwayGroup.add(ribTop);
      for (const side of [-1, 1]) {
        const ribCol = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 9.6, 0.56)), darkMetalMat);
        ribCol.position.set(side * 9.0, 4.8, rz);
        subwayGroup.add(ribCol);

        // Scattered vertical/angled crack light leaks along tunnel rib seams
        if ((idx + (side > 0 ? 1 : 0)) % 2 === 0) {
          const slit = new THREE.Mesh(
            this.trackGeo(new THREE.PlaneGeometry(0.06, 3.4)),
            idx % 3 === 0 ? crackSteelMat : crackAmberMat,
          );
          slit.position.set(side * 8.95, 3.8 + (idx % 3) * 0.9, rz + 0.32);
          slit.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
          const spill = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.15, 4.6)), crackSpillMat);
          spill.position.set(side * 8.35, 3.4, rz + 0.45);
          spill.rotation.y = side < 0 ? Math.PI * 0.34 : -Math.PI * 0.34;
          subwayGroup.add(slit, spill);
        }
      }
      // Trackside crimson block signal beacon in dark tunnel
      if (idx % 2 === 1) {
        const sig = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 0.42, 0.18)), redLedMat);
        sig.position.set(-8.65, 2.35, rz);
        subwayGroup.add(sig);
      }
    }

    // Bright station platform lighting at entrance + dim sparse tunnel lighting in deep tube
    for (const lz of [68, 50]) {
      const stLight = new THREE.PointLight(lz === 68 ? 0x8ea6bc : 0xa81220, 26, 42);
      stLight.position.set(0, 7.2, lz);
      subwayGroup.add(stLight);
    }
    for (const [lz, col] of [[20, 0x6f8ca8], [-12, 0xd89038], [-44, 0x6f8ca8], [-76, 0xb81220]] as const) {
      const dimTube = new THREE.PointLight(col, 8.2, 24);
      dimTube.position.set(1.2, 7.4, lz);
      subwayGroup.add(dimTube);
    }

    // Underground concrete/brick flanking foundation walls below street level so side views stay solid
    for (const side of [-1, 1]) {
      const retaining = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.0, 12.0, 220.0)), brickMats[1]);
      retaining.position.set(side * 15.5, 2.5, -24.0);
      subwayGroup.add(retaining);
    }

    // ONE Continuous Ballasted Track Bed + Timber/Concrete Crossties + Steel Rails (railTopY = 0.14 local / -8.36 world)
    const trackGroup = new THREE.Group();
    trackGroup.name = 'SubwayBallastedTrack';
    trackGroup.userData = { checkerRole: 'track', railTopY: -8.36 };
    const trackLen = 232;
    const trackX = -3.8;
    const ballastMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x17181d, roughness: 0.92, metalness: 0.18 }));
    const tieMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x262320, roughness: 0.88, metalness: 0.14 }));
    const railMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xb6bec8, roughness: 0.24, metalness: 0.92 }));
    const ballast = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 0.08, trackLen)), ballastMat);
    ballast.position.set(trackX, 0.04, -12);
    trackGroup.add(ballast);
    const tieGeo = this.trackGeo(new THREE.BoxGeometry(2.9, 0.06, 0.28));
    const tieCount = Math.floor(trackLen / 0.8);
    const tieMesh = new THREE.InstancedMesh(tieGeo, tieMat, tieCount);
    for (let ti = 0; ti < tieCount; ti++) {
      this._tmpPos.set(trackX, 0.07, -12 - trackLen * 0.5 + 0.4 + ti * 0.8);
      this._tmpQuat.identity();
      this._tmpScale.setScalar(1);
      this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
      tieMesh.setMatrixAt(ti, this._tmpMat);
    }
    tieMesh.instanceMatrix.needsUpdate = true;
    trackGroup.add(tieMesh);
    for (const rOff of [-1.18, 1.18]) {
      const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.08, trackLen)), railMat);
      rail.position.set(trackX + rOff, 0.10, -12);
      trackGroup.add(rail);
    }
    subwayGroup.add(trackGroup);

    // Station 2: Midtown Deep Exchange Station (`localZ = -18 .. -50`, `worldZ = -402 .. -434`) on +X side
    const midStationDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.4, 0.62, 32)), this.subTileMat);
    midStationDeck.position.set(7.4, 0.31, -34);
    const midStationEdge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.22, 0.1, 32)), goldGlowMat);
    midStationEdge.position.set(5.8, 0.66, -34);
    const midStationBanner = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.16, 0.68, 26)), redLedMat);
    midStationBanner.position.set(9.05, 5.4, -34);
    subwayGroup.add(midStationDeck, midStationEdge, midStationBanner);

    // High-speed horizontal light-streak strips inside tunnel (`localZ = -96 .. +30`)
    for (let sz = -94; sz <= 28; sz += 14) {
      for (const side of [-1, 1]) {
        const streak = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.08, 0.09, 6.2)),
          sz % 28 === 0 ? goldGlowMat : cyanGlowMat,
        );
        streak.position.set(side * 9.02, 5.1, sz);
        subwayGroup.add(streak);
      }
    }

    // Strictly ONE long 7-car articulated stainless-steel express metro train streaking -Z flush on rails (`worldY = -8.36`)
    const metro = this.buildMetroTrain(chromeMat, darkMetalMat, cyanGlowMat, redLedMat, goldGlowMat, 0, maxAniso);
    metro.group.name = 'MetroExpressTrain';
    metro.group.userData = { checkerRole: 'train', railTopY: -8.36 };
    metro.group.position.set(trackX, 0.14, 0);
    metro.x = trackX;
    metro.z0 = 0;
    metro.speed = -28.5;
    subwayGroup.add(metro.group);
    this.subwayTrains.push(metro);

    // Rail-wheel bogie contact sparks trailing under train during express speed
    const sparkGeo = this.trackGeo(new THREE.BoxGeometry(0.055, 0.045, 0.38));
    const sparkMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffb248,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.subwaySparksMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, 36);
    this.subwaySparkData = [];
    for (let si = 0; si < 36; si++) {
      this.subwaySparkData.push({
        x: (si % 2 === 0 ? -1.16 : 1.16) + ((si % 5) - 2) * 0.035,
        y: 0.04 + (si % 3) * 0.04,
        zOff: -28 + Math.floor(si / 6) * 9.5 + (si % 6) * 0.45,
        phase: si * 0.61,
        speed: 4.5 + (si % 4) * 1.6,
      });
    }
    metro.group.add(this.subwaySparksMesh);

    // -------------------------------------------------------------------------
    // 7. DEEP MULTI-BAY UNDERWATER MALL (`z: -470 .. -534`, `y: -12.0 .. 0`)
    // -------------------------------------------------------------------------
    const mallGroup = new THREE.Group();
    mallGroup.position.set(0, -11.5, -502.0);
    this.root.add(mallGroup);

    const mallTileTex = this.createMallCausticFloorTexture(maxAniso);
    const mallFloor = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(26, 0.4, 58)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: mallTileTex, roughness: 0.16, metalness: 0.42 })),
    );
    mallFloor.position.set(0, -0.2, 0);
    mallGroup.add(mallFloor);

    this.mallFacadeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: mallTileTex,
        color: 0x26485e,
        roughness: 0.24,
        metalness: 0.35,
      }),
    );

    // Translucent water surface ceiling shimmering overhead
    const waterCeiling = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(26, 58)), waterGlassMat);
    waterCeiling.rotation.x = Math.PI * 0.5;
    waterCeiling.position.set(0, 11.4, 0);
    mallGroup.add(waterCeiling);

    // Submerged plaza arches & coral pillars across the deep 58m atrium
    for (let mz = -22; mz <= 22; mz += 11) {
      const archTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(23.6, 0.5, 0.5)), cyanGlowMat);
      archTop.position.set(0, 10.6, mz);
      mallGroup.add(archTop);
      for (const side of [-1, 1]) {
        const col = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.95, 11.0, 0.95)), this.mallFacadeMat);
        col.position.set(side * 11.2, 5.5, mz);
        mallGroup.add(col);
      }
    }

    // Underwater glass storefronts, textured bays & slanted glowing escalators
    const texUnderFallback = this.createProceduralMarqueeTexture('UNDERWATER MALL', 'DEEP LEVEL B4', maxAniso);
    for (const side of [-1, 1]) {
      const storeWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 9.8, 56)), waterGlassMat);
      storeWall.position.set(side * 11.8, 4.9, 0);
      mallGroup.add(storeWall);

      const texturedBay = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(16, 7.6)), this.mallFacadeMat);
      texturedBay.position.set(side * 12.1, 4.6, -12);
      texturedBay.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      mallGroup.add(texturedBay);

      const mallBuilt = this.createLedMarqueeSign(10.0, 2.8, 3.8, side < 0 ? 3 : 4, side < 0 ? 1.1 : 3.4, texUnderFallback);
      mallBuilt.mesh.name = `UnderwaterMallSign_${side > 0 ? 'R' : 'L'}`;
      mallBuilt.mesh.userData = { checkerRole: 'sign', supportType: 'mounted' };
      mallBuilt.mesh.position.set(side * 11.3, 6.5, 3);
      mallBuilt.mesh.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      this.underwaterMallSignSlots.push(mallBuilt);
      mallGroup.add(mallBuilt.mesh);

      const gifFront = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(7.2, 4.0)), this.gifShaderMats[side < 0 ? 0 : 1]);
      gifFront.position.set(side * 11.3, 2.5, 14.0);
      gifFront.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      mallGroup.add(gifFront);

      // Slanted dark chrome & crimson escalators
      for (const ez of [-7, 9]) {
        const esc = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, 0.35, 11.0)), chromeMat);
        esc.position.set(side * 5.6, 3.2, ez);
        esc.rotation.x = ez < 0 ? -0.45 : 0.45;
        mallGroup.add(esc);
        const escLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.26, 0.12, 11.0)), side < 0 ? cyanGlowMat : redLedMat);
        escLed.position.set(side * 5.6, 3.45, ez);
        escLed.rotation.x = esc.rotation.x;
        mallGroup.add(escLed);
      }
    }

    this.underwaterCausticLight = new THREE.PointLight(0x286e8a, 24, 62);
    this.underwaterCausticLight.position.set(0, 8.5, -502.0);
    this.root.add(this.underwaterCausticLight);

    // Subtle rising underwater air glints (kept minimal so zero noisy sphere clutter)
    const bubGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
    const bubMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xb6f4ff, transparent: true, opacity: 0.42 }),
    );
    this.underwaterBubbles = new THREE.InstancedMesh(bubGeo, bubMat, 44);
    for (let i = 0; i < 44; i++) {
      this.bubbleData.push({
        x: (rng() - 0.5) * 20,
        y0: rng() * 11.2,
        z: -473 - rng() * 58,
        speed: 2.0 + rng() * 2.4,
        s: 0.55 + rng() * 0.9,
      });
    }
    this.root.add(this.underwaterBubbles);

    // -------------------------------------------------------------------------
    // 8. SCARY-COOL GIANT BUTTERFLY / DRAGONFLY RIDE (`y: 31, z: -554`)
    // -------------------------------------------------------------------------
    this.butterflyGroup = new THREE.Group();
    this.butterflyGroup.position.set(0, 31.0, -554.0);
    this.root.add(this.butterflyGroup);

    const thorax = new THREE.Mesh(
      this.trackGeo(new THREE.CapsuleGeometry(0.46, 3.6, 6, 12)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x0a0b0e, metalness: 0.82, roughness: 0.22 })),
    );
    thorax.rotation.x = Math.PI * 0.5;
    this.butterflyGroup.add(thorax);
    // Scary-cool glowing predator compound eyes & chitin horns
    for (const ex of [-0.32, 0.32]) {
      const predEye = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.24, 10, 8)), redLedMat);
      predEye.position.set(ex, 0.22, -2.15);
      const horn = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.08, 0.9, 6)), chromeMat);
      horn.position.set(ex * 1.3, 0.45, -2.55);
      horn.rotation.x = -0.9;
      this.butterflyGroup.add(predEye, horn);
    }

    const wingTex = this.createMonarchWingTexture(maxAniso);
    this.wingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: wingTex,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
      }),
    );
    this.wingMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        float wingLuma = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
        gl_FragColor.a *= smoothstep(0.06, 0.24, wingLuma);
        if (gl_FragColor.a < 0.05) discard;`,
      );
    };
    const wingGeo = this.trackGeo(new THREE.PlaneGeometry(8.6, 6.6));
    this.wingL = new THREE.Group();
    this.wingR = new THREE.Group();
    const wingMeshL = new THREE.Mesh(wingGeo, this.wingMat);
    wingMeshL.rotation.x = -Math.PI * 0.5;
    wingMeshL.position.set(-4.3, 0, 0);
    this.wingL.add(wingMeshL);

    const wingMeshR = new THREE.Mesh(wingGeo, this.wingMat);
    wingMeshR.rotation.x = -Math.PI * 0.5;
    wingMeshR.scale.x = -1;
    wingMeshR.position.set(4.3, 0, 0);
    this.wingR.add(wingMeshR);

    this.butterflyGroup.add(this.wingL, this.wingR);
    const bflyGlow = new THREE.PointLight(0xa80b18, 16, 34);
    bflyGlow.position.set(0, 2.2, 0);
    this.butterflyGroup.add(bflyGlow);

    // -------------------------------------------------------------------------
    // 9. PERMANENT CGI STORM CLOUD STRATA + EERIE HORIZON GLOBE + SPACE DECK
    // Multi-tier freakish clouds & shadowed horizon planet give an expansive CGI world backdrop
    // -------------------------------------------------------------------------
    const cloudTex = this.createCloudPuffTexture(maxAniso);
    this.ambientCloudGroup = new THREE.Group();
    this.root.add(this.ambientCloudGroup);
    const lowerStormCloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: cloudTex,
        color: 0x3b404c,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const crimsonUnderCloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: cloudTex,
        color: 0x5c1820,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const ambCloudGeo = this.trackGeo(new THREE.PlaneGeometry(140, 110));
    for (let c = 0; c < 44; c++) {
      const m = new THREE.Mesh(ambCloudGeo, c % 3 === 0 ? crimsonUnderCloudMat : lowerStormCloudMat);
      const bx = (rng() - 0.5) * 460;
      const by = 64 + (c % 5) * 20 + rng() * 14;
      const bz = -60 - rng() * 640;
      m.rotation.x = Math.PI * 0.5 + (rng() - 0.5) * 0.32;
      m.rotation.z = rng() * Math.PI * 2;
      const sc = 0.85 + rng() * 1.15;
      m.scale.set(sc, sc * 0.82, 1);
      m.position.set(bx, by, bz);
      this.ambientCloudGroup.add(m);
      this.ambientCloudPuffs.push({ mesh: m, baseX: bx, baseY: by, baseZ: bz, speed: 0.3 + rng() * 0.5, phase: rng() * Math.PI * 2 });
    }

    const earthTex = this.createEarthNightTexture(maxAniso);
    this.horizonGlobe = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(54, 42, 30)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: earthTex,
          emissiveMap: earthTex,
          emissive: new THREE.Color(0x6c242c),
          emissiveIntensity: 0.65,
          roughness: 0.58,
          metalness: 0.14,
        }),
      ),
    );
    this.horizonGlobe.position.set(66, 162, -530);
    const horizonRim = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(56.5, 36, 26)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xa81220,
          transparent: true,
          opacity: 0.16,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    );
    this.horizonGlobe.add(horizonRim);
    this.root.add(this.horizonGlobe);

    this.cloudDeckGroup = new THREE.Group();
    this.cloudDeckGroup.position.set(0, 62, -582);
    this.cloudDeckGroup.visible = false;
    this.root.add(this.cloudDeckGroup);
    const cloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: cloudTex,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    const cloudPlaneGeo = this.trackGeo(new THREE.PlaneGeometry(54, 54));
    for (let c = 0; c < 18; c++) {
      const puff = new THREE.Mesh(cloudPlaneGeo, cloudMat);
      const ang = (c / 18) * Math.PI * 2;
      const rad = 10 + (c % 3) * 18;
      puff.rotation.x = -Math.PI * 0.5;
      puff.position.set(Math.cos(ang) * rad, ((c % 4) - 1.5) * 3.5, Math.sin(ang) * rad - 8);
      this.cloudDeckGroup.add(puff);
    }

    this.earthMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: earthTex,
        emissiveMap: earthTex,
        emissive: new THREE.Color(0x883844),
        emissiveIntensity: 1.1,
        roughness: 0.36,
        metalness: 0.14,
      }),
    );
    this.earthGlobe = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(36.0, 42, 30)),
      this.earthMat,
    );
    this.earthGlobe.position.set(0, 148, -592);
    this.earthGlobe.visible = false;
    this.root.add(this.earthGlobe);

    const atmo = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(37.8, 36, 26)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x4b749f,
          transparent: true,
          opacity: 0.22,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    );
    this.earthGlobe.add(atmo);

    // Orbiting relay satellite
    this.satelliteGroup = new THREE.Group();
    this.satelliteGroup.position.set(-28, 162, -564);
    this.satelliteGroup.visible = false;
    const satCore = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.4, 1.4, 1.8)), goldMat);
    const satPanel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.08, 1.8)), cyanGlowMat);
    this.satelliteGroup.add(satCore, satPanel);
    this.root.add(this.satelliteGroup);

    // 700 crisp stars surrounding orbital space (strictly hidden when in the city!)
    const starGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.36, 0.36));
    const starMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xe6edf4 }));
    this.starMesh = new THREE.InstancedMesh(starGeo, starMat, 700);
    for (let i = 0; i < 700; i++) {
      const th = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      const rad = 72 + rng() * 95;
      const sx = Math.sin(phi) * Math.cos(th) * rad;
      const sy = 148 + Math.cos(phi) * rad;
      const sz = -592 + Math.sin(phi) * Math.sin(th) * rad;
      this._tmpPos.set(sx, sy, sz);
      this._tmpQuat.identity();
      this._tmpScale.setScalar(0.6 + rng() * 1.6);
      this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
      this.starMesh.setMatrixAt(i, this._tmpMat);
    }
    this.starMesh.instanceMatrix.needsUpdate = true;
    this.starMesh.visible = false;
    this.root.add(this.starMesh);

    // -------------------------------------------------------------------------
    // 10. AIRPLANE WING + CONTINUOUSLY FLYING HOLLYWOOD SUNSHINE BLIMP (`z: -640`)
    // Regular basketball scoreboard font ("HOLLYWOOD SUNSHINE") directly on dark obsidian hull — NO picture!
    // -------------------------------------------------------------------------
    const airplaneGroup = new THREE.Group();
    airplaneGroup.position.set(-9.2, 36.8, -616.0);
    this.root.add(airplaneGroup);

    const winFrameTop = new THREE.Mesh(boxGeo, chromeMat);
    winFrameTop.scale.set(2.4, 0.12, 0.18);
    winFrameTop.position.set(0.8, 0.95, -1.7);
    const winFrameBot = new THREE.Mesh(boxGeo, chromeMat);
    winFrameBot.scale.set(2.4, 0.12, 0.18);
    winFrameBot.position.set(0.8, -0.85, -1.7);
    const jetWing = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.16, 1.85)), chromeMat);
    jetWing.position.set(-0.6, -1.35, -4.4);
    jetWing.rotation.set(0.04, 0.42, -0.05);
    const wingLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.2, 0.45)), redLedMat);
    wingLed.position.set(-3.7, -1.2, -5.8);
    airplaneGroup.add(winFrameTop, winFrameBot, jetWing, wingLed);

    this.blimpGroup = new THREE.Group();
    this.blimpGroup.position.set(0, 38.5, -640.0);
    this.root.add(this.blimpGroup);

    const hullGeo = this.trackGeo(new THREE.SphereGeometry(1, 36, 24));
    hullGeo.scale(13.2, 4.1, 4.1);
    const blimpHullTex = this.createBlimpHullTexture(maxAniso);
    const hullMesh = new THREE.Mesh(
      hullGeo,
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: blimpHullTex.map,
          bumpMap: blimpHullTex.bumpMap,
          bumpScale: 0.045,
          metalness: 0.78,
          roughness: 0.26,
        }),
      ),
    );
    this.blimpGroup.add(hullMesh);

    const noseDome = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(1.1, 2.2, 16)), chromeMat);
    noseDome.rotation.z = Math.PI * 0.5;
    noseDome.position.set(-13.6, 0, 0);
    this.blimpGroup.add(noseDome);

    const blimpScoreboardTex = this.createBlimpScoreboardTextTexture(maxAniso);
    this.blimpSignMat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: blimpScoreboardTex },
          uTime: { value: 0 },
          uBeat: { value: 0 },
          uMode: { value: 5.0 },
          uSeed: { value: 3.1 },
        },
        vertexShader: MARQUEE_VERT,
        fragmentShader: MARQUEE_FRAG,
        transparent: true,
        side: THREE.FrontSide,
      }),
    );
    this.marqueeShaderMats.push(this.blimpSignMat);

    // Front (+Z) curved flank wrap: cylinder lying along X axis, front arc centered cleanly on +Z
    const curvedFlankGeoFront = this.trackGeo(
      new THREE.CylinderGeometry(4.18, 4.18, 13.8, 32, 1, true, -0.44, 0.88),
    );
    curvedFlankGeoFront.rotateZ(Math.PI * 0.5);
    const flankUv = curvedFlankGeoFront.attributes.uv;
    for (let i = 0; i < flankUv.count; i++) {
      const uVal = flankUv.getX(i);
      const vVal = flankUv.getY(i);
      flankUv.setXY(i, 1.0 - vVal, uVal);
    }
    flankUv.needsUpdate = true;
    const flankMeshFront = new THREE.Mesh(curvedFlankGeoFront, this.blimpSignMat);
    this.blimpGroup.add(flankMeshFront);

    // Rear (-Z) mirror-free outward-facing flank wrap
    const curvedFlankGeoRear = this.trackGeo(
      new THREE.CylinderGeometry(4.18, 4.18, 13.8, 32, 1, true, Math.PI - 0.44, 0.88),
    );
    curvedFlankGeoRear.rotateZ(Math.PI * 0.5);
    const rearUv = curvedFlankGeoRear.attributes.uv;
    for (let i = 0; i < rearUv.count; i++) {
      const uVal = rearUv.getX(i);
      const vVal = rearUv.getY(i);
      rearUv.setXY(i, vVal, uVal);
    }
    rearUv.needsUpdate = true;
    const flankMeshRear = new THREE.Mesh(curvedFlankGeoRear, this.blimpSignMat);
    this.blimpGroup.add(flankMeshRear);

    // Detailed aluminum gondola cabin with warm lit panoramic observation windows & crimson beacons
    const gondola = new THREE.Mesh(boxGeo, chromeMat);
    gondola.scale.set(6.2, 1.25, 1.8);
    gondola.position.set(0, -4.18, 0);
    this.blimpGroup.add(gondola);
    for (let gw = -2.2; gw <= 2.21; gw += 1.1) {
      const win = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.75, 0.45, 1.86)), goldGlowMat);
      win.position.set(gw, -4.12, 0);
      this.blimpGroup.add(win);
    }
    for (const pz of [-1.6, 1.6]) {
      const prop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 1.9, 0.14)), redLedMat);
      prop.position.set(2.8, -4.05, pz);
      this.blimpProps.push(prop);
      this.blimpGroup.add(prop);
    }
    for (const fy of [-2.4, 2.4]) {
      const fin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.0, 2.8, 0.16)), darkMetalMat);
      fin.position.set(10.6, fy, 0);
      const finEdge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 2.85, 0.22)), redLedMat);
      finEdge.position.set(12.0, fy, 0);
      this.blimpGroup.add(fin, finEdge);
    }

    // -------------------------------------------------------------------------
    // 11. LIVE ARENA SHOW: MULTI-TIER RETROFUTURIST STAGE, THRUST CATWALK, GROUNDED ARTIST (NO floating Lotty!)
    // -------------------------------------------------------------------------
    const showGroup = new THREE.Group();
    showGroup.position.set(0, 0, -668.0);
    this.root.add(showGroup);

    const stageDeckTex = this.createStageDeckTexture(maxAniso);
    this.stageDeckMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: stageDeckTex.map,
        bumpMap: stageDeckTex.bumpMap,
        bumpScale: 0.032,
        roughness: 0.30,
        metalness: 0.44,
      }),
    );
    // Main wide concert stage deck (24m wide, 2.0m high, 10.6m deep) + lower apron skirt + side wings
    const stageDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(24.0, 2.0, 10.6)), this.stageDeckMat);
    stageDeck.position.set(0, 1.0, 0);
    showGroup.add(stageDeck);
    const stageApron = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(24.4, 0.22, 10.9)), redLedMat);
    stageApron.position.set(0, 1.94, 0);
    const stageLowerTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(24.5, 0.14, 11.0)), goldGlowMat);
    stageLowerTrim.position.set(0, 0.35, 0);
    showGroup.add(stageApron, stageLowerTrim);

    // Illuminated central thrust catwalk projecting into the packed pit crowd
    const catwalk = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.4, 1.88, 6.2)), this.stageDeckMat);
    catwalk.position.set(0, 0.94, -8.2);
    const catwalkRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.56, 0.14, 6.32)), cyanGlowMat);
    catwalkRim.position.set(0, 1.82, -8.2);
    showGroup.add(catwalk, catwalkRim);

    // Side staircases, chrome guardrails, recessed front-apron spot bars & wedge monitors
    for (const side of [-1, 1]) {
      for (let st = 0; st < 4; st++) {
        const step = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.4, 0.48, 0.72)), darkMetalMat);
        step.position.set(side * 9.8, 0.24 + st * 0.48, 5.6 - st * 0.6);
        showGroup.add(step);
      }
      const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.1, 1.1, 10.4)), chromeMat);
      rail.position.set(side * 11.85, 2.55, 0);
      showGroup.add(rail);
    }
    for (const mx of [-3.6, -1.8, 1.8, 3.6]) {
      const monitor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.76, 0.38, 0.52)), darkMetalMat);
      monitor.position.set(mx, 2.15, 3.8);
      monitor.rotation.x = -0.45;
      showGroup.add(monitor);
    }
    // Upstage DJ/synth riser + glowing console deck behind performer
    const djRiser = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.65, 2.8)), darkMetalMat);
    djRiser.position.set(0, 2.32, -2.5);
    const djRiserRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.92, 0.1, 2.9)), redLedMat);
    djRiserRim.position.set(0, 2.62, -2.5);
    const djConsole = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.4, 0.95, 0.9)), chromeMat);
    djConsole.position.set(0, 3.12, -2.1);
    showGroup.add(djRiser, djRiserRim, djConsole);

    const micBase = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.06, 12)), chromeMat);
    micBase.position.set(0, 2.03, -6.2);
    const micPole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 1.52, 8)), chromeMat);
    micPole.position.set(0, 2.79, -6.2);
    const micHead = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.07, 10, 8)), chromeMat);
    micHead.position.set(0, 3.55, -6.3);
    showGroup.add(micBase, micPole, micHead);

    // Overhead box-truss tower grid + moving spotlight cans + wide side LED video wings
    for (const tx of [-11.2, 11.2]) {
      for (const tz of [-4.6, 3.6]) {
        const trussCol = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 12.2, 0.46)), chromeMat);
        trussCol.position.set(tx, 8.0, tz);
        showGroup.add(trussCol);
      }
      const wingScreen = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(5.2, 6.8)), this.gifShaderMats[tx < 0 ? 0 : 1]);
      wingScreen.position.set(tx + Math.sign(tx) * 4.4, 5.4, -2.2);
      wingScreen.rotation.y = tx < 0 ? 0.25 : -0.25;
      showGroup.add(wingScreen);
    }
    for (const tz of [-4.2, -0.4, 3.4]) {
      const trussCross = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(22.8, 0.46, 0.46)), chromeMat);
      trussCross.position.set(0, 12.1, tz);
      showGroup.add(trussCross);
    }
    for (let b = 0; b < 6; b++) {
      const can = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.3, 0.65, 10)), darkMetalMat);
      can.position.set(-7.5 + b * 3.0, 11.8, -0.4);
      showGroup.add(can);
    }

    // Multi-woofer line-array PA speaker stacks hung cleanly flanking the stage
    for (const sx of [-10.2, 10.2]) {
      const spk = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 6.4, 2.2)), darkMetalMat);
      spk.position.set(sx, 5.4, -1.2);
      showGroup.add(spk);
      for (let w = 0; w < 3; w++) {
        const wooferRim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.62, 0.08, 8, 18)), chromeMat);
        wooferRim.position.set(sx, 3.6 + w * 1.75, -0.08);
        const wooferLed = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 0.08, 16)), w === 1 ? redLedMat : cyanGlowMat);
        wooferLed.rotation.x = Math.PI * 0.5;
        wooferLed.position.set(sx, 3.6 + w * 1.75, -0.06);
        showGroup.add(wooferRim, wooferLed);
      }
    }

    this.stagePerformer = new ManActor(assets, maxAniso, { lotty: true, modelSlot: 'lotty', cloneMaterials: true });
    this.stagePerformer.root.position.set(0, 2.00, -5.8);
    this.stagePerformer.root.rotation.y = Math.PI;
    this.stagePerformer.root.scale.setScalar(1.38);
    showGroup.add(this.stagePerformer.root);

    this.crowdSurfActor.position.set(0, 2.85, -9.2);
    showGroup.add(this.crowdSurfActor);

    const texAlexFallback = this.createProceduralMarqueeTexture('EXECUTIVE PRODUCED BY', 'ALEXANDER CLARK', maxAniso);
    const alexBuilt = this.createLedMarqueeSign(13.2, 4.1, 4.2, 2, 0.8, texAlexFallback);
    alexBuilt.mesh.name = 'AlexanderClarkSign';
    alexBuilt.mesh.userData = { checkerRole: 'sign', supportType: 'mounted', heroLabel: 'ALEXANDER CLARK' };
    this.alexSignSlots.push(alexBuilt);
    alexBuilt.mesh.position.set(0, 13.7, 0.2);
    showGroup.add(alexBuilt.mesh);
    for (const sx of [-4.8, 4.8]) {
      const mountStrut = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 1.8, 0.24)), darkMetalMat);
      mountStrut.position.set(sx, 12.6, 0.05);
      showGroup.add(mountStrut);
    }

    const beamGeo = this.trackGeo(new THREE.ConeGeometry(2.6, 19, 14, 1, true));
    beamGeo.translate(0, -9.5, 0);
    for (let b = 0; b < 6; b++) {
      const beam = new THREE.Mesh(
        beamGeo,
        this.trackMat(
          new THREE.MeshBasicMaterial({
            color: b % 2 === 0 ? 0xa80b18 : 0x5c728a,
            transparent: true, opacity: 0.12, depthWrite: false,
            blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
          }),
        ),
      );
      beam.position.set(-7.5 + b * 3.0, 11.7, -0.4);
      this.laserBeams.push(beam);
      showGroup.add(beam);
    }
    const stageSpot = new THREE.SpotLight(0xe6ecf4, 24, 38, 0.56, 0.62, 1.2);
    stageSpot.position.set(0, 12.8, -658);
    stageSpot.target.position.set(0, 2.8, -673);
    this.root.add(stageSpot, stageSpot.target);

    this.root.add(this.realCrowdContainer);

    const confGeo = this.trackGeo(new THREE.PlaneGeometry(0.16, 0.16));
    this.confettiMesh = new THREE.InstancedMesh(confGeo, redLedMat, 80);
    for (let i = 0; i < 80; i++) {
      this.confettiData.push({
        x: ((i * 23) % 24) - 12,
        y0: (i * 0.7) % 12,
        z: -662 - ((i * 1.35) % 115),
        speed: 1.9 + (i % 5) * 0.6,
        ph: i * 0.85,
      });
    }
    this.root.add(this.confettiMesh);

    const addCreditSignGantry = (cx: number, cz: number) => {
      const crossbar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(8.8, 0.28, 0.28)), darkMetalMat);
      crossbar.position.set(cx, 3.25, cz - 0.14);
      this.root.add(crossbar);
      for (const px of [-3.9, 3.9]) {
        const pylon = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 3.4, 0.32)), darkMetalMat);
        pylon.position.set(cx + px, 1.7, cz - 0.14);
        this.root.add(pylon);
      }
    };

    // Strict Basketball Scoreboard "Graduate" LED credits for LOTTYDARKO and DIRECTED BY JOLAADE ADELEYE
    const texLottyFallback = this.createProceduralMarqueeTexture('LOTTYDARKO', '', maxAniso, true);
    this.lottyPrism = new THREE.Group();
    this.lottyPrism.name = 'LottydarkoCreditSign';
    this.lottyPrism.userData = { checkerRole: 'sign', supportType: 'mounted', heroLabel: 'lottydarko' };
    this.lottyPrism.position.set(-4.2, 5.2, -701.0);
    this.root.add(this.lottyPrism);
    const lottyBuilt = this.createLedMarqueeSign(10.2, 4.0, 3.6, 0, 1.2, texLottyFallback);
    this.lottyFaceSlots.push(lottyBuilt);
    this.lottyPrism.add(lottyBuilt.mesh);
    addCreditSignGantry(-4.2, -701.0);

    const texDirFallback = this.createProceduralMarqueeTexture('DIRECTED BY', 'JOLAADE ADELEYE', maxAniso);
    this.directorPrism = new THREE.Group();
    this.directorPrism.name = 'DirectorCreditSign';
    this.directorPrism.userData = { checkerRole: 'sign', supportType: 'mounted', heroLabel: 'JOLAADE ADELEYE' };
    this.directorPrism.position.set(4.2, 5.2, -716.5);
    this.root.add(this.directorPrism);
    const directorBuilt = this.createLedMarqueeSign(10.6, 3.6, 4.2, 2, 2.3, texDirFallback);
    this.directorSignSlots.push(directorBuilt);
    this.directorPrism.add(directorBuilt.mesh);
    addCreditSignGantry(4.2, -716.5);

    const texWriFallback = this.createProceduralMarqueeTexture('WRITTEN & COMPOSED', 'BY LOTTYDARKO', maxAniso);
    this.writtenPrism = new THREE.Group();
    this.writtenPrism.name = 'WrittenComposedCreditSign';
    this.writtenPrism.userData = { checkerRole: 'sign', supportType: 'mounted', heroLabel: 'WRITTEN BY LOTTYDARKO' };
    this.writtenPrism.position.set(-4.2, 5.2, -734.0);
    this.root.add(this.writtenPrism);
    const writtenBuilt = this.createLedMarqueeSign(10.6, 3.6, 4.2, 3, 3.4, texWriFallback);
    this.writtenSignSlots.push(writtenBuilt);
    this.writtenPrism.add(writtenBuilt.mesh);
    addCreditSignGantry(-4.2, -734.0);

    // -------------------------------------------------------------------------
    // 12. VIP DINNER BOOTH (ONE PHONE ONLY — in real baddie-blonde-phone-meshy.glb's hand!)
    // -------------------------------------------------------------------------
    const dinnerGroup = new THREE.Group();
    dinnerGroup.position.set(5.8, 0, -740.5);
    dinnerGroup.rotation.y = -0.22;
    this.root.add(dinnerGroup);

    const dinerMarbleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0e0e13, metalness: 0.42, roughness: 0.16 }),
    );
    const floorTile = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.5, 0.22, 11.5)), dinerMarbleMat);
    floorTile.position.set(0, 0.11, 0);
    dinnerGroup.add(floorTile);

    const winWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.0, 5.8, 0.14)), clearGlassMat);
    winWall.position.set(0, 3.0, -4.2);
    dinnerGroup.add(winWall);
    for (const wx of [-4.5, -1.5, 1.5, 4.5]) {
      const mull = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 5.8, 0.22)), chromeMat);
      mull.position.set(wx, 3.0, -4.2);
      dinnerGroup.add(mull);
    }

    const tableTop = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.38, 1.38, 0.1, 20)), dinerMarbleMat);
    tableTop.position.set(0, 1.04, 0);
    dinnerGroup.add(tableTop);
    const stem = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.14, 0.36, 1.0, 12)), chromeMat);
    stem.position.set(0, 0.54, 0);
    dinnerGroup.add(stem);
    const candle = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.24, 0.14)), goldGlowMat);
    candle.position.set(0, 1.2, 0);
    dinnerGroup.add(candle);
    for (const [gx, gz] of [[-0.48, 0.32], [0.48, -0.3]]) {
      const glass = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.08, 0.045, 0.26, 10)), chromeMat);
      glass.position.set(gx, 1.22, gz);
      dinnerGroup.add(glass);
    }

    const boothSeat = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(3.6, 1.35, 1.0)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x520b14, roughness: 0.52 })),
    );
    boothSeat.position.set(0, 0.72, -1.55);
    dinnerGroup.add(boothSeat);

    const boothBack = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(4.0, 2.8, 0.28)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x0c0c10, roughness: 0.62, metalness: 0.24 })),
    );
    boothBack.position.set(0, 1.5, -2.18);
    dinnerGroup.add(boothBack);
    const boothTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.06, 0.08, 0.32)), goldGlowMat);
    boothTrim.position.set(0, 2.88, -2.18);
    dinnerGroup.add(boothTrim);

    this.baddieMount.position.set(0, 0.45, -1.08);
    dinnerGroup.add(this.baddieMount);

    this.igPhoneFlash = new THREE.PointLight(0xffd2a6, 12, 10);
    this.igPhoneFlash.position.set(0.15, 1.85, -0.2);
    dinnerGroup.add(this.igPhoneFlash);

    const dinerWarm = new THREE.PointLight(0xd8882a, 11, 11);
    dinerWarm.position.set(0, 2.8, 0);
    dinnerGroup.add(dinerWarm);

    // -------------------------------------------------------------------------
    // 13. LIVE COURTSIDE ARENA + RAINDROPS IN THE NIGHT SKYLINE FINALE (`z: -760..-786`)
    // -------------------------------------------------------------------------
    const courtGroup = new THREE.Group();
    courtGroup.position.set(0, 0, -760.0);
    this.root.add(courtGroup);
    courtGroup.add(this.realCourtContainer);

    const courtTex = this.createCourtHardwoodTexture(maxAniso);
    const courtFloor = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(24, 28)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: courtTex.map,
          bumpMap: courtTex.bumpMap,
          bumpScale: 0.018,
          roughness: 0.18,
          metalness: 0.14,
        }),
      ),
    );
    courtFloor.rotation.x = -Math.PI * 0.5;
    courtFloor.position.set(0, 0.04, 0);
    courtGroup.add(courtFloor);

    for (const hz of [-12.5, 12.5]) {
      const dir = hz < 0 ? 1 : -1;
      const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 3.6, 0.45)), chromeMat);
      post.position.set(0, 1.8, hz);
      const bboard = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, 1.4, 0.1)), clearGlassMat);
      bboard.position.set(0, 3.35, hz + dir * 0.8);
      const bbRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.28, 1.48, 0.06)), redLedMat);
      bbRim.position.set(0, 3.35, hz + dir * 0.74);
      const hoop = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.28, 0.036, 8, 16)), goldGlowMat);
      hoop.rotation.x = Math.PI * 0.5;
      hoop.position.set(0, 3.05, hz + dir * 1.15);
      courtGroup.add(post, bboard, bbRim, hoop);
    }

    this.basketball = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.22, 12, 10)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0xb84814, roughness: 0.52 })),
    );
    this.basketball.position.set(0, 1.2, -760.0);
    this.root.add(this.basketball);

    for (const sx of [-12.2, 12.2]) {
      const courtTrim = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.18, 1.35, 24.0)),
        this.trackMat(new THREE.MeshBasicMaterial({ color: sx < 0 ? 0xa80b18 : 0xd8882a })),
      );
      courtTrim.position.set(sx, 0.72, 0);
      courtGroup.add(courtTrim);
      for (let tier = 0; tier < 3; tier++) {
        const bleacher = new THREE.Mesh(boxGeo, darkMetalMat);
        bleacher.scale.set(2.4, 0.6, 24);
        bleacher.position.set(sx + Math.sign(sx) * (1.8 + tier * 1.9), 0.7 + tier * 0.75, 0);
        courtGroup.add(bleacher);
      }
    }

    const courtLight = new THREE.PointLight(0xe6edf6, 20, 42);
    courtLight.position.set(0, 12, -760);
    this.root.add(courtLight);

    // Basketball Scoreboard "Graduate" LED sign (PNG intentionally removed)
    const texFinaleFallback = this.createProceduralMarqueeTexture('RAINDROPS', 'IN THE NIGHT', maxAniso);
    this.finaleGroup = new THREE.Group();
    this.finaleGroup.name = 'RaindropsFinaleSign';
    this.finaleGroup.userData = { checkerRole: 'sign', supportType: 'mounted', heroLabel: 'RAINDROPS IN THE NIGHT' };
    this.finaleGroup.position.set(0, 12.2, -786.0);
    this.root.add(this.finaleGroup);

    const finaleBuilt = this.createLedMarqueeSign(16.8, 5.2, 4.2, 2, 0.5, texFinaleFallback);
    this.finaleSignSlots.push(finaleBuilt);
    this.finaleGroup.add(finaleBuilt.mesh);
    const finBeam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.2, 0.4, 0.4)), darkMetalMat);
    finBeam.position.set(0, 9.7, -786.25);
    this.root.add(finBeam);
    for (const fx of [-7.6, 7.6]) {
      const finPylon = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.48, 9.8, 0.48)), darkMetalMat);
      finPylon.position.set(fx, 4.9, -786.25);
      this.root.add(finPylon);
    }

    // -------------------------------------------------------------------------
    // 14. ENDING BUILDING FACADE -> ONE LIT WINDOW -> TV -> STATIC (`z = -804..-824`)
    // -------------------------------------------------------------------------
    const endingGroup = new THREE.Group();
    endingGroup.name = 'EndingBuildingWindowTV';
    this.root.add(endingGroup);

    // Wet concrete avenue plaza / sidewalk apron connecting road2 (`z=-804`) up to building facade (`z=-816`)
    const endingPlaza = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(34.0, 0.14, 14.0)),
      this.sidewalkMat,
    );
    endingPlaza.position.set(0, 0.07, -810.5);
    endingGroup.add(endingPlaza);

    const brickWallTex = this.createDarkBrickWallTexture(maxAniso);
    const brickWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: brickWallTex.map,
        bumpMap: brickWallTex.bumpMap,
        bumpScale: 0.05,
        roughness: 0.84,
        metalness: 0.08,
      }),
    );
    const stoneTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e2026,
        roughness: 0.72,
        metalness: 0.14,
      }),
    );
    const darkPaneMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x050608,
        roughness: 0.96,
        metalness: 0.02,
      }),
    );

    // Building facade (`x: -14..+14`, `y: 0..24`, `front z = -816.0`) with TRUE `3.6m x 2.8m` open window centered at `(0, 5.56, -816.0)`
    const winCx = 0.0;
    const winCy = 5.56;
    const winW = 3.60;
    const winH = 2.80;
    const winHalfW = winW * 0.5;
    const winBottomY = winCy - winH * 0.5; // 4.16
    const winTopY = winCy + winH * 0.5; // 6.96
    const facadeFrontZ = -816.0;
    const wallThick = 0.65;
    const wallZ = facadeFrontZ - wallThick * 0.5;

    const wallLower = this.createTiledBuildingMesh(28.0, winBottomY, wallThick, brickWallMat, stoneTrimMat, 'EndingFacade_Lower');
    wallLower.position.set(0, winBottomY * 0.5, wallZ);
    const wallUpper = this.createTiledBuildingMesh(28.0, 24.0 - winTopY, wallThick, brickWallMat, this.roofCapMat, 'EndingFacade_Upper');
    wallUpper.position.set(0, winTopY + (24.0 - winTopY) * 0.5, wallZ);
    wallUpper.userData = { checkerRole: 'building', hasWindows: true, isRoofCapped: true, expectedFloorY: winTopY };
    const wallLeft = this.createTiledBuildingMesh(14.0 - winHalfW, winH, wallThick, brickWallMat, stoneTrimMat, 'EndingFacade_Left');
    wallLeft.position.set(-winHalfW - (14.0 - winHalfW) * 0.5, winCy, wallZ);
    wallLeft.userData = { checkerRole: 'building', hasWindows: true, isRoofCapped: true, expectedFloorY: winBottomY };
    const wallRight = this.createTiledBuildingMesh(14.0 - winHalfW, winH, wallThick, brickWallMat, stoneTrimMat, 'EndingFacade_Right');
    wallRight.position.set(winHalfW + (14.0 - winHalfW) * 0.5, winCy, wallZ);
    wallRight.userData = { checkerRole: 'building', hasWindows: true, isRoofCapped: true, expectedFloorY: winBottomY };
    endingGroup.add(wallLower, wallUpper, wallLeft, wallRight);

    // Architectural stone belt courses, cornice & ground-floor doorway stoop (so it reads clearly as a city apartment building)
    const beltLedge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(28.4, 0.24, 0.34)), stoneTrimMat);
    beltLedge.position.set(0, 3.84, facadeFrontZ + 0.08);
    const roofCornice = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(28.6, 0.52, 0.72)), stoneTrimMat);
    roofCornice.position.set(0, 24.1, facadeFrontZ + 0.14);
    endingGroup.add(beltLedge, roofCornice);

    // Ground-floor dark apartment entrance recess & steps below the lit 2nd-floor window
    const stoopBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.4, 0.36, 1.35)), stoneTrimMat);
    stoopBase.position.set(0, 0.24, facadeFrontZ + 0.65);
    const doorRecess = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.4, 3.1, 0.18)), darkMetalMat);
    doorRecess.position.set(0, 1.85, facadeFrontZ + 0.04);
    endingGroup.add(stoopBase, doorRecess);

    // Flanking DARK UNLIT windows across facade (strictly non-reflective unlit panes so ONLY the center window is lit)
    const unlitWindowCoords: [number, number][] = [
      [-6.2, winCy],
      [6.2, winCy],
      [-10.8, winCy],
      [10.8, winCy],
      [0.0, 10.6],
      [-6.2, 10.6],
      [6.2, 10.6],
      [0.0, 15.6],
      [-6.2, 15.6],
      [6.2, 15.6],
    ];
    for (const [wx, wy] of unlitWindowCoords) {
      const uFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 2.3, 0.12)), darkMetalMat);
      uFrame.position.set(wx, wy, facadeFrontZ + 0.02);
      const uGlass = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(2.26, 1.98)), darkPaneMat);
      uGlass.position.set(wx, wy, facadeFrontZ + 0.09);
      const uSill = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.84, 0.14, 0.24)), stoneTrimMat);
      uSill.position.set(wx, wy - 1.18, facadeFrontZ + 0.12);
      const uLintel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.84, 0.18, 0.22)), stoneTrimMat);
      uLintel.position.set(wx, wy + 1.20, facadeFrontZ + 0.11);
      endingGroup.add(uFrame, uGlass, uSill, uLintel);
    }

    // Iron fire-escape balcony on left bay (`x = -6.2`) for unmistakable urban apartment facade silhouette
    for (const fy of [winCy - 1.35, 10.6 - 1.35]) {
      const feDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 0.08, 1.05)), darkMetalMat);
      feDeck.position.set(-6.2, fy, facadeFrontZ + 0.54);
      const feRail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 0.06, 0.06)), darkMetalMat);
      feRail.position.set(-6.2, fy + 0.85, facadeFrontZ + 1.02);
      endingGroup.add(feDeck, feRail);
      for (const px of [-8.0, -6.2, -4.4]) {
        const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 0.86, 0.06)), darkMetalMat);
        post.position.set(px, fy + 0.43, facadeFrontZ + 1.02);
        endingGroup.add(post);
      }
    }

    // Subtle rainy moonlight fill on dark brick facade so surrounding masonry & unlit windows stay distinct without hotspots
    const facadeAmbientFill = new THREE.PointLight(0x6e8098, 11.0, 38.0);
    facadeAmbientFill.position.set(0, 7.2, -802.0);
    endingGroup.add(facadeAmbientFill);

    // Hero ONE LIT WINDOW casing, sill, lintel, raised upper glass sash, and parted curtains (`(0, 5.56, -816.0)`)
    const heroSill = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(winW + 0.44, 0.18, 0.42)), stoneTrimMat);
    heroSill.position.set(winCx, winBottomY - 0.09, facadeFrontZ + 0.12);
    const heroLintel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(winW + 0.44, 0.24, 0.36)), stoneTrimMat);
    heroLintel.position.set(winCx, winTopY + 0.12, facadeFrontZ + 0.10);
    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, winH, 0.72)), darkMetalMat);
      jamb.position.set(side * (winHalfW - 0.07), winCy, wallZ);
      endingGroup.add(jamb);
    }
    const winHead = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(winW, 0.14, 0.72)), darkMetalMat);
    winHead.position.set(winCx, winTopY - 0.07, wallZ);
    const winTrack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(winW, 0.12, 0.72)), darkMetalMat);
    winTrack.position.set(winCx, winBottomY + 0.06, wallZ);
    // Raised upper glass sash (`y: 6.28..6.90`) keeps center clear & zero near-clip during final push to TV
    const upperSashBar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(winW - 0.28, 0.07, 0.08)), darkMetalMat);
    upperSashBar.position.set(winCx, 6.26, facadeFrontZ - 0.06);
    const upperSashGlass = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(winW - 0.28, 0.62)),
      this.trackMat(
        new THREE.MeshPhysicalMaterial({
          color: 0xaab9cc,
          transparent: true,
          opacity: 0.16,
          roughness: 0.06,
          metalness: 0.22,
          depthWrite: false,
        }),
      ),
    );
    upperSashGlass.position.set(winCx, 6.58, facadeFrontZ - 0.06);
    endingGroup.add(heroSill, heroLintel, winHead, winTrack, upperSashBar, upperSashGlass);

    // Parted worn curtains framing the left and right edges inside the lit window
    const curtainMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x261c17, roughness: 0.92, metalness: 0.04 }),
    );
    for (const side of [-1, 1]) {
      const drape = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.48, winH - 0.22, 0.14)), curtainMat);
      drape.position.set(side * (winHalfW - 0.34), winCy, facadeFrontZ - 0.52);
      endingGroup.add(drape);
    }

    // Much darker, roomier, bigger & grimier apartment loft behind the window
    // (`x: -7.8..+7.8` = 15.6m wide, `y: 3.40..10.80` = 7.4m tall, `z: -816.3 .. -830.2` = 13.9m deep)
    const roomFloorY = 3.40;
    const grimyWallTex = this.createGrimyApartmentWallTexture(maxAniso);
    const grimyFloorTex = this.createGrimyWoodFloorTexture(maxAniso);
    const roomWallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: grimyWallTex.map,
        bumpMap: grimyWallTex.bumpMap,
        bumpScale: 0.048,
        roughness: 0.92,
        metalness: 0.04,
      }),
    );
    const roomCeilingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: grimyWallTex.map,
        bumpMap: grimyWallTex.bumpMap,
        bumpScale: 0.036,
        color: 0x5c5852,
        roughness: 0.95,
        metalness: 0.04,
      }),
    );
    const roomFloorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: grimyFloorTex.map,
        bumpMap: grimyFloorTex.bumpMap,
        bumpScale: 0.042,
        roughness: 0.72,
        metalness: 0.08,
      }),
    );
    const pipeRustMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x221c19, roughness: 0.76, metalness: 0.52 }),
    );

    const roomBackWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15.8, 7.6, 0.32)), roomWallMat);
    roomBackWall.position.set(0, 7.1, -830.2);
    const roomFloor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15.8, 0.24, 14.2)), roomFloorMat);
    roomFloor.position.set(0, roomFloorY - 0.12, -823.3);
    const roomCeiling = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15.8, 0.24, 14.2)), roomCeilingMat);
    roomCeiling.position.set(0, 10.8, -823.3);
    for (const side of [-1, 1]) {
      const sideWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 7.6, 14.2)), roomWallMat);
      sideWall.position.set(side * 7.8, 7.1, -823.3);
      endingGroup.add(sideWall);
    }
    endingGroup.add(roomBackWall, roomFloor, roomCeiling);

    // Architectural grime details: baseboards, ceiling beams, vertical steam pipes, radiator, crooked frame & shadowed armchair
    const backBaseboard = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15.5, 0.26, 0.10)), darkMetalMat);
    backBaseboard.position.set(0, roomFloorY + 0.13, -830.0);
    endingGroup.add(backBaseboard);
    for (const bz of [-819.5, -823.5, -827.5]) {
      const beam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15.4, 0.38, 0.42)), pipeRustMat);
      beam.position.set(0, 10.52, bz);
      endingGroup.add(beam);
    }
    for (const px of [-5.8, -5.45, 5.9]) {
      const steamPipe = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.065, 0.065, 7.4, 10)), pipeRustMat);
      steamPipe.position.set(px, 7.1, -828.8);
      endingGroup.add(steamPipe);
    }
    // Cast-iron radiator fins under front-left window wall
    const radiatorGroup = new THREE.Group();
    for (let fin = 0; fin < 10; fin++) {
      const rib = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.88, 0.28)), pipeRustMat);
      rib.position.set(-5.2 + fin * 0.12, roomFloorY + 0.44, -818.6);
      radiatorGroup.add(rib);
    }
    endingGroup.add(radiatorGroup);
    // Worn faded woven area rug grounding center floorboards + left industrial rack + right side table & armchair
    const rugMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1a1414, roughness: 0.96, metalness: 0.02 }),
    );
    const rugTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2b1817, roughness: 0.94, metalness: 0.04 }),
    );
    const roomRug = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.2, 0.025, 7.6)), rugMat);
    roomRug.position.set(0, roomFloorY + 0.012, -822.6);
    const roomRugBorder = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.5, 0.018, 7.9)), rugTrimMat);
    roomRugBorder.position.set(0, roomFloorY + 0.008, -822.6);
    endingGroup.add(roomRugBorder, roomRug);

    // Tall scarred left-wall storage rack (`x = -6.5, z = -821.5`)
    for (const sx of [-6.95, -6.05]) {
      for (const sz of [-822.4, -820.6]) {
        const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.07, 2.75, 0.07)), pipeRustMat);
        post.position.set(sx, roomFloorY + 1.375, sz);
        endingGroup.add(post);
      }
    }
    for (const sy of [0.22, 1.05, 1.88, 2.68]) {
      const shelf = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.98, 0.06, 1.92)), curtainMat);
      shelf.position.set(-6.5, roomFloorY + sy, -821.5);
      endingGroup.add(shelf);
    }

    // Crooked noir frames flanking the back wall + dark worn chair & side table silhouette
    const crookedFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.55, 1.15, 0.06)), darkMetalMat);
    crookedFrame.position.set(3.45, 6.4, -829.98);
    crookedFrame.rotation.z = -0.065;
    const crookedFrameL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.25, 1.55, 0.06)), darkMetalMat);
    crookedFrameL.position.set(-3.45, 6.3, -829.98);
    crookedFrameL.rotation.z = 0.045;
    const chairSeat = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.45, 0.48, 1.35)), curtainMat);
    chairSeat.position.set(4.8, roomFloorY + 0.24, -824.8);
    chairSeat.rotation.y = -0.45;
    const chairBack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.45, 0.92, 0.34)), curtainMat);
    chairBack.position.set(5.05, roomFloorY + 0.72, -825.25);
    chairBack.rotation.y = -0.45;
    // Scarred side table beside armchair (`x = 3.55, z = -823.7`)
    const sideTableTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.92, 0.06, 0.92)), curtainMat);
    sideTableTop.position.set(3.55, roomFloorY + 0.64, -823.7);
    for (const tx of [3.16, 3.94]) {
      for (const tz of [-824.09, -823.31]) {
        const tLeg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 0.62, 0.06)), pipeRustMat);
        tLeg.position.set(tx, roomFloorY + 0.31, tz);
        endingGroup.add(tLeg);
      }
    }
    const glassTumbler = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.055, 0.045, 0.14, 10)), clearGlassMat);
    glassTumbler.position.set(3.48, roomFloorY + 0.74, -823.65);
    // Overhead pendant cord & shade high near ceiling (`y = 9.05`, clear above camera at `5.2..5.56`)
    const cord = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 1.65, 6)), darkMetalMat);
    cord.position.set(0, 9.95, -822.6);
    const pendantShade = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.42, 0.28, 14, 1, true)), darkMetalMat);
    pendantShade.position.set(0, 9.02, -822.6);
    endingGroup.add(crookedFrame, crookedFrameL, chairSeat, chairBack, sideTableTop, glassTumbler, cord, pendantShade);

    // Much darker moody noir interior lighting: dim far corner amber lamp + cold rainy moonlight slant + CRT phosphor spill
    const lampShadeMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xcca16b }),
    );
    const lampPole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.035, 0.055, 2.25, 8)), darkMetalMat);
    lampPole.position.set(-5.6, roomFloorY + 1.125, -825.8);
    const lampShade = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.38, 0.46, 12)), lampShadeMat);
    lampShade.position.set(-5.6, roomFloorY + 2.34, -825.8);
    endingGroup.add(lampPole, lampShade);

    const roomCornerLampLight = new THREE.PointLight(0xffb466, 12.0, 16.5, 1.7);
    roomCornerLampLight.position.set(-5.4, roomFloorY + 2.15, -825.4);
    const windowMoonSpot = new THREE.SpotLight(0x88a4c6, 26.0, 23.0, 0.62, 0.78, 1.35);
    windowMoonSpot.position.set(-1.1, 7.35, -814.1);
    windowMoonSpot.target.position.set(0.35, 3.65, -824.5);
    const tvPhosphorLight = new THREE.PointLight(0xa4bed8, 11.5, 16.0, 1.55);
    tvPhosphorLight.position.set(0.0, 5.56, -827.15);
    this.tvPhosphorLight = tvPhosphorLight;
    endingGroup.add(roomCornerLampLight, windowMoonSpot, windowMoonSpot.target, tvPhosphorLight);

    // Upgraded Sculpted Retro CRT Television + Scarred Walnut A/V Rolling Stand (`y = 3.40`)
    const tvStandMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x26170f, roughness: 0.54, metalness: 0.14 }),
    );
    const tvCabinetMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x131417, roughness: 0.34, metalness: 0.30 }),
    );
    const tvTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3a2417, roughness: 0.42, metalness: 0.22 }),
    );
    const tvBezelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0b0c0f, roughness: 0.28, metalness: 0.38 }),
    );

    const tvPictureTex = this.createEndingTvPictureTexture(maxAniso);
    const tvScreenMat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uPictureTex: { value: tvPictureTex },
          uTime: { value: 0 },
          uStaticMix: { value: 0 },
          uFreeze: { value: 0 },
        },
        vertexShader: ENDING_TV_VERT,
        fragmentShader: ENDING_TV_FRAG,
        toneMapped: false,
      }),
    );
    this.endingTvShaderMat = tvScreenMat;

    const tvStandGroup = new THREE.Group();
    tvStandGroup.name = 'IntroWindowTVStand';
    tvStandGroup.userData = {
      checkerRole: 'prop',
      supportType: 'grounded',
      expectedFloorY: roomFloorY,
    };
    tvStandGroup.position.set(0, 0, -828.35);

    // Grounded rolling A/V trolley (`y = 3.40 .. 4.78`) with VHS deck + tape stack
    const standTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.68, 0.12, 1.12)), tvStandMat);
    standTop.position.set(0, roomFloorY + 1.32, -0.44);
    const standMidShelf = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.44, 0.08, 0.98)), tvStandMat);
    standMidShelf.position.set(0, roomFloorY + 0.72, -0.44);
    const standBotShelf = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.44, 0.07, 0.98)), tvStandMat);
    standBotShelf.position.set(0, roomFloorY + 0.18, -0.44);
    tvStandGroup.add(standTop, standMidShelf, standBotShelf);
    for (const lx of [-1.18, 1.18]) {
      for (const lz of [-0.90, 0.02]) {
        const leg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 1.24, 0.08)), darkMetalMat);
        leg.position.set(lx, roomFloorY + 0.68, lz);
        const caster = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 10)), pipeRustMat);
        caster.rotation.z = Math.PI * 0.5;
        caster.position.set(lx, roomFloorY + 0.045, lz);
        tvStandGroup.add(leg, caster);
      }
    }
    // VHS Deck + Cassette stack on middle shelf
    const vhsChassis = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.16, 0.22, 0.66)), darkMetalMat);
    vhsChassis.position.set(-0.36, roomFloorY + 0.87, -0.36);
    const vhsSlot = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.52, 0.055, 0.03)), tvBezelMat);
    vhsSlot.position.set(-0.48, roomFloorY + 0.88, -0.02);
    const vhsLed = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.16, 0.04, 0.02)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0x38d872 })),
    );
    vhsLed.position.set(-0.02, roomFloorY + 0.88, -0.02);
    for (let tIdx = 0; tIdx < 3; tIdx++) {
      const tape = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.075, 0.28)), tvCabinetMat);
      tape.position.set(0.68 + (tIdx % 2) * 0.03, roomFloorY + 0.80 + tIdx * 0.078, -0.32);
      tape.rotation.y = (tIdx - 1) * 0.09;
      tvStandGroup.add(tape);
    }
    tvStandGroup.add(vhsChassis, vhsSlot, vhsLed);
    endingGroup.add(tvStandGroup);

    const tvGroup = new THREE.Group();
    tvGroup.name = 'IntroWindowTV';
    tvGroup.userData = {
      checkerRole: 'sign',
      supportType: 'mounted',
      heroLabel: 'RAINDROPS WINDOW TV',
      expectedFloorY: roomFloorY,
    };
    tvGroup.position.set(0, 0, -828.35);

    // Sculpted dual-tier CRT cabinet resting cleanly atop stand (`y = 4.78 .. 6.46`)
    const tvPlinth = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.26, 0.12, 0.96)), tvBezelMat);
    tvPlinth.position.set(0, 4.82, -0.44);
    const tvShell = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.24, 1.56, 0.86)), tvCabinetMat);
    tvShell.position.set(0, 5.64, -0.49); // front at -0.06
    const tvWoodRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.30, 1.66, 0.09)), tvTrimMat);
    tvWoodRim.position.set(0, 5.60, -0.035); // front at +0.01
    // Tapered CRT cathode neck & cooling fin housing on rear
    const tvNeckMid = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.56, 1.18, 0.34)), tvBezelMat);
    tvNeckMid.position.set(0, 5.64, -1.04);
    const tvTubeBack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.96, 0.78, 0.34)), darkMetalMat);
    tvTubeBack.position.set(0, 5.64, -1.28);

    // Recessed inner CRT mask bezel frame (4 border bars cleanly framing the 1.76m x 1.32m 4:3 tube face at z=+0.025)
    const bezelTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.02, 0.11, 0.05)), tvBezelMat);
    bezelTop.position.set(0, 6.27, 0.02);
    const bezelBot = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.02, 0.09, 0.05)), tvBezelMat);
    bezelBot.position.set(0, 4.85, 0.02);
    const bezelL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.13, 1.36, 0.05)), tvBezelMat);
    bezelL.position.set(-0.945, 5.56, 0.02);
    const bezelR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.13, 1.36, 0.05)), tvBezelMat);
    bezelR.position.set(0.945, 5.56, 0.02);

    // Side speaker grille slats + chrome rotary VHF/UHF tuning dials + illuminated power rocker (`y = 4.85`)
    for (let sIdx = 0; sIdx < 7; sIdx++) {
      const slatL = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.03, 0.02)), pipeRustMat);
      slatL.position.set(-1.06, 5.20 + sIdx * 0.12, 0.02);
      const slatR = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.03, 0.02)), pipeRustMat);
      slatR.position.set(1.06, 5.20 + sIdx * 0.12, 0.02);
      tvGroup.add(slatL, slatR);
    }
    const dialStrip = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.94, 0.15, 0.03)), darkMetalMat);
    dialStrip.position.set(0, 4.82, 0.022);
    const knobL = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.045, 14)), chromeMat);
    knobL.rotation.x = Math.PI * 0.5;
    knobL.position.set(0.56, 4.82, 0.046);
    const knobR = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.044, 0.044, 0.045, 14)), chromeMat);
    knobR.rotation.x = Math.PI * 0.5;
    knobR.position.set(0.74, 4.82, 0.046);
    const volKnob = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.030, 0.030, 0.04, 12)), chromeMat);
    volKnob.rotation.x = Math.PI * 0.5;
    volKnob.position.set(-0.56, 4.82, 0.045);
    const powerLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.055, 0.026, 0.022)), redLedMat);
    powerLed.position.set(-0.76, 4.82, 0.046);

    // Chrome telescopic rabbit-ear V-antenna + UHF loop ring on top (`y = 6.46 .. 7.12`)
    const antBase = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.12, 0.16, 0.09, 12)), darkMetalMat);
    antBase.position.set(0, 6.47, -0.36);
    const uhfLoop = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.14, 0.012, 8, 20)), chromeMat);
    uhfLoop.position.set(0, 6.64, -0.44);
    for (const side of [-1, 1]) {
      const rod = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.010, 0.016, 0.72, 8)), chromeMat);
      rod.position.set(side * 0.22, 6.79, -0.36);
      rod.rotation.z = side * -0.54;
      const tip = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.022, 8, 8)), chromeMat);
      tip.position.set(side * 0.40, 7.09, -0.36);
      tvGroup.add(rod, tip);
    }

    // Centered 4:3 CRT TV screen face (`1.76m x 1.32m` at `(0, 5.56, -828.325)` against the back wall of the room)
    const tvScreenFace = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(1.76, 1.32)),
      tvScreenMat,
    );
    tvScreenFace.position.set(0, 5.56, 0.025);

    tvGroup.add(
      tvPlinth,
      tvShell,
      tvWoodRim,
      tvNeckMid,
      tvTubeBack,
      bezelTop,
      bezelBot,
      bezelL,
      bezelR,
      dialStrip,
      knobL,
      knobR,
      volKnob,
      powerLed,
      antBase,
      uhfLoop,
      tvScreenFace,
    );
    endingGroup.add(tvGroup);

    this.syncRealPeopleAndBrands(assets);
  }

  private syncRealPeopleAndBrands(assets: AssetStore): void {
    const geminiKeys = Object.keys(assets.geminiTextures).sort().join(',');
    const sig = [
      assets.crowdGlbs.map((m) => m.filename).join(','),
      assets.baddieGlbs.map((m) => m.filename).join(','),
      assets.propGlbs.map((m) => m.filename).join(','),
      assets.courtGlbs.map((m) => m.filename).join(','),
      assets.dirtbikeGlbs.map((m) => m.filename).join(','),
      assets.dirtbikeRiderGlbs.map((m) => m.filename).join(','),
      assets.status.brandTextureNames.empire ?? '',
      assets.status.brandTextureNames.hollywoodPack ?? '',
      assets.status.brandTextureNames.lottydarko ?? '',
      assets.status.empireVideoName ?? '',
      assets.status.argVideoName ?? '',
      assets.signTextures.map((s) => s.filename).join(','),
      assets.customTextures.map((t) => t.filename).join(','),
      assets.skyTextures.map((t) => t.filename).join(','),
      assets.skylineTextures.map((t) => t.filename).join(','),
      assets.spriteTextures.map((t) => t.filename).join(','),
      assets.pbrTextures ? Object.keys(assets.pbrTextures).sort().join(',') : '',
      assets.infraGlbs ? Object.keys(assets.infraGlbs).sort().join(',') : '',
      geminiKeys,
    ].join('|');

    if (sig === this.lastPeopleSignature) return;
    this.lastPeopleSignature = sig;

    if (this.blimpGroup) {
      this.blimpGroup.name = 'HollywoodSunshineBlimp';
      this.blimpGroup.userData = { checkerRole: 'blimp', supportType: 'aerial', heroLabel: 'HOLLYWOOD SUNSHINE' };
    }

    // 1) Wire Realism Pack JPG sky domes (kloofendal + kloppenheim07) + panoramic skyline ring + PBR facades/ground + sprites + Gemini graphics
    if (this.skyDomeMat) {
      const sky1 =
        assets.skyTextures.find((s) => /kloofendal|storm/i.test(s.filename)) ?? assets.skyTextures[0];
      const sky2 =
        assets.skyTextures.find((s) => /kloppenheim|night/i.test(s.filename) && s !== sky1) ??
        assets.skyTextures[1];
      if (sky1?.texture) {
        sky1.texture.wrapS = THREE.RepeatWrapping;
        sky1.texture.wrapT = THREE.ClampToEdgeWrapping;
        sky1.texture.rotation = 0;
        sky1.texture.needsUpdate = true;
        this.skyDomeMat.uniforms.uSkyTex.value = sky1.texture;
        this.skyDomeMat.uniforms.uHasSkyTex.value = 1;
      } else {
        this.skyDomeMat.uniforms.uHasSkyTex.value = 0;
      }
      if (sky2?.texture) {
        sky2.texture.wrapS = THREE.RepeatWrapping;
        sky2.texture.wrapT = THREE.ClampToEdgeWrapping;
        sky2.texture.rotation = 0;
        sky2.texture.needsUpdate = true;
        this.skyDomeMat.uniforms.uSkyTex2.value = sky2.texture;
        this.skyDomeMat.uniforms.uHasSkyTex2.value = 1;
      } else {
        this.skyDomeMat.uniforms.uHasSkyTex2.value = 0;
      }
      this.skyDomeMat.needsUpdate = true;
    }

    if (this.skylineRingMat && this.skylineRingMesh) {
      const skylineEntry = assets.skylineTextures[0];
      if (skylineEntry?.texture) {
        skylineEntry.texture.wrapS = THREE.RepeatWrapping;
        skylineEntry.texture.wrapT = THREE.ClampToEdgeWrapping;
        skylineEntry.texture.repeat.set(3, 1);
        skylineEntry.texture.rotation = 0;
        skylineEntry.texture.needsUpdate = true;
        this.skylineRingMat.map = skylineEntry.texture;
        this.skylineRingMat.opacity = 0.85;
        this.skylineRingMat.needsUpdate = true;
        this.skylineRingMesh.visible = true;
      } else {
        this.skylineRingMesh.visible = false;
      }
    }

    const pbrEntries = Object.values(assets.pbrTextures || {});
    const pbrFacadeMaps = pbrEntries.filter((e) =>
      /(facade|building|window|brick|glass|tower|skyline|store|concrete[-_ ]?wall)/.test(e.key) &&
      !/(normal|rough|metal|ao|bump|height)/.test(e.key),
    );
    const pbrFacadeNormals = pbrEntries.filter((e) =>
      /(facade|building|window|brick|glass|tower|skyline|store|concrete[-_ ]?wall)/.test(e.key) &&
      /(normal|_nor|_nrm)/.test(e.key),
    );
    const pbrFacadeRough = pbrEntries.filter((e) =>
      /(facade|building|window|brick|glass|tower|skyline|store|concrete[-_ ]?wall)/.test(e.key) &&
      /(rough|_rgh)/.test(e.key),
    );
    const pbrGroundMaps = pbrEntries.filter((e) =>
      /(ground|asphalt|road|street|pave|sidewalk)/.test(e.key) &&
      !/(normal|rough|metal|ao|bump|height)/.test(e.key),
    );
    const pbrGroundNormals = pbrEntries.filter((e) =>
      /(ground|asphalt|road|street|pave|sidewalk)/.test(e.key) &&
      /(normal|_nor|_nrm)/.test(e.key),
    );
    const pbrGroundRough = pbrEntries.filter((e) =>
      /(ground|asphalt|road|street|pave|sidewalk)/.test(e.key) &&
      /(rough|_rgh)/.test(e.key),
    );
    const prepRepeatTex = (t: THREE.Texture | null | undefined, rx = 1, ry = 1): THREE.Texture | null => {
      if (!t) return null;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.rotation = 0;
      if (rx !== 1 || ry !== 1) t.repeat.set(rx, ry);
      t.needsUpdate = true;
      return t;
    };

    const g = assets.geminiTextures;
    const texCycle = (idx: number): THREE.Texture | null =>
      assets.customTextures.length > 0 ? assets.customTextures[idx % assets.customTextures.length].texture : null;

    if (this.brickMats.length >= 3) {
      const m0 = prepRepeatTex(pbrFacadeMaps[0]?.texture ?? texCycle(1) ?? g['ps2_ghetto_storefronts.jpg']);
      const m1 = prepRepeatTex(pbrFacadeMaps[1]?.texture ?? texCycle(2) ?? g['ps2_arcade_mall_front.jpg']);
      const m2 = prepRepeatTex(pbrFacadeMaps[2]?.texture ?? texCycle(0) ?? g['ps2_ghetto_neon_mural.jpg'] ?? g['ps2_ghetto_storefronts.jpg']);
      const n0 = prepRepeatTex(pbrFacadeNormals[0]?.texture);
      const r0 = prepRepeatTex(pbrFacadeRough[0]?.texture);
      if (m0) { this.brickMats[0].map = m0; if (n0) this.brickMats[0].normalMap = n0; if (r0) this.brickMats[0].roughnessMap = r0; this.brickMats[0].needsUpdate = true; }
      if (m1) { this.brickMats[1].map = m1; if (n0) this.brickMats[1].normalMap = n0; if (r0) this.brickMats[1].roughnessMap = r0; this.brickMats[1].needsUpdate = true; }
      if (m2) { this.brickMats[2].map = m2; if (n0) this.brickMats[2].normalMap = n0; if (r0) this.brickMats[2].roughnessMap = r0; this.brickMats[2].needsUpdate = true; }
    }
    const arcTex = prepRepeatTex(pbrFacadeMaps[1]?.texture ?? texCycle(2) ?? g['ps2_arcade_mall_front.jpg']);
    if (arcTex && this.arcadeMat) { this.arcadeMat.map = arcTex; this.arcadeMat.needsUpdate = true; }
    const roofTex = prepRepeatTex(texCycle(3) ?? g['ps2_rooftop_alley_grime.jpg']);
    if (roofTex && this.rooftopMat) { this.rooftopMat.map = roofTex; this.rooftopMat.needsUpdate = true; }
    const subTex = prepRepeatTex(texCycle(4) ?? g['ps2_subway_supertube.jpg']);
    if (subTex && this.subTileMat) { this.subTileMat.map = subTex; this.subTileMat.needsUpdate = true; }
    const mallTex = prepRepeatTex(texCycle(5) ?? g['ps2_underwater_mall.jpg']);
    if (mallTex && this.mallFacadeMat) { this.mallFacadeMat.map = mallTex; this.mallFacadeMat.needsUpdate = true; }
    const stgTex = prepRepeatTex(texCycle(6) ?? texCycle(0));
    if (stgTex && this.stageDeckMat) { this.stageDeckMat.map = stgTex; this.stageDeckMat.needsUpdate = true; }
    const rdTex = prepRepeatTex(pbrGroundMaps[0]?.texture ?? texCycle(7), 1, 24);
    const rdNorm = prepRepeatTex(pbrGroundNormals[0]?.texture, 1, 24);
    const rdRough = prepRepeatTex(pbrGroundRough[0]?.texture, 1, 24);
    if (rdTex && this.roadMat) {
      this.roadMat.map = rdTex;
      if (rdNorm) this.roadMat.normalMap = rdNorm;
      if (rdRough) this.roadMat.roughnessMap = rdRough;
      this.roadMat.needsUpdate = true;
    }
    const swTex = prepRepeatTex(pbrGroundMaps[1]?.texture ?? texCycle(8), 2, 48);
    if (swTex && this.sidewalkMat) {
      this.sidewalkMat.map = swTex;
      if (rdNorm) this.sidewalkMat.normalMap = rdNorm;
      this.sidewalkMat.needsUpdate = true;
    }

    if (g['ps2_dirtbike_motocross.jpg'] && this.dirtbikeMat) {
      this.dirtbikeMat.map = g['ps2_dirtbike_motocross.jpg'];
      this.dirtbikeMat.needsUpdate = true;
    }
    if (g['ps2_scary_dragonfly_wing.jpg'] && this.wingMat) {
      this.wingMat.map = g['ps2_scary_dragonfly_wing.jpg'];
      this.wingMat.needsUpdate = true;
    }
    if (g['ps2_earth_night_lights.jpg'] && this.earthMat) {
      this.earthMat.map = g['ps2_earth_night_lights.jpg'];
      this.earthMat.emissiveMap = g['ps2_earth_night_lights.jpg'];
      this.earthMat.needsUpdate = true;
    }
    // Wire 8K subway car side + 4K train steel/grime + 4K tunnel concrete/factory PBR maps
    const findPbrExact = (basePrefix: string, channel: 'diffuse' | 'emissive' | 'normal' | 'roughness'): THREE.Texture | null => {
      const chRe =
        channel === 'diffuse'
          ? /(diffuse|albedo|basecolor|color|_col)/
          : channel === 'emissive'
            ? /(emissive|_emi)/
            : channel === 'normal'
              ? /(normal|_nor|_nrm)/
              : /(rough|_rgh)/;
      const hit = pbrEntries.find((e) => e.key.includes(basePrefix) && chRe.test(e.key))?.texture;
      if (!hit) return null;
      hit.colorSpace = channel === 'diffuse' || channel === 'emissive' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      hit.wrapS = THREE.RepeatWrapping;
      hit.wrapT = THREE.RepeatWrapping;
      hit.generateMipmaps = true;
      hit.minFilter = THREE.LinearMipmapLinearFilter;
      hit.magFilter = THREE.LinearFilter;
      hit.anisotropy = this.maxAniso;
      hit.rotation = 0;
      hit.needsUpdate = true;
      return hit;
    };

    const carSideDiff = findPbrExact('subway-car-side', 'diffuse');
    const carSideEmiss = findPbrExact('subway-car-side', 'emissive');
    const steelDiff = findPbrExact('train-steel-plate', 'diffuse');
    const steelNorm = findPbrExact('train-steel-plate', 'normal');
    const steelRough = findPbrExact('train-steel-plate', 'roughness');
    if (this.metroHullMat) {
      if (carSideDiff) {
        carSideDiff.wrapS = THREE.ClampToEdgeWrapping;
        carSideDiff.wrapT = THREE.ClampToEdgeWrapping;
        this.metroHullMat.map = carSideDiff;
      } else if (steelDiff) {
        this.metroHullMat.map = steelDiff;
      }
      if (carSideEmiss) {
        carSideEmiss.wrapS = THREE.ClampToEdgeWrapping;
        carSideEmiss.wrapT = THREE.ClampToEdgeWrapping;
        this.metroHullMat.emissiveMap = carSideEmiss;
        this.metroHullMat.emissive.setHex(0xffe0a8);
        this.metroHullMat.emissiveIntensity = 1.35;
      }
      if (steelNorm) this.metroHullMat.normalMap = steelNorm;
      if (steelRough) this.metroHullMat.roughnessMap = steelRough;
      this.metroHullMat.needsUpdate = true;
    }
    if (this.metroSteelMat) {
      if (steelDiff) this.metroSteelMat.map = steelDiff;
      if (steelNorm) this.metroSteelMat.normalMap = steelNorm;
      if (steelRough) this.metroSteelMat.roughnessMap = steelRough;
      this.metroSteelMat.needsUpdate = true;
    }
    const grimeDiff = findPbrExact('train-grime-rusty', 'diffuse');
    const grimeNorm = findPbrExact('train-grime-rusty', 'normal');
    const grimeRough = findPbrExact('train-grime-rusty', 'roughness');
    if (this.metroGrimeMat) {
      if (grimeDiff) this.metroGrimeMat.map = grimeDiff;
      if (grimeNorm) this.metroGrimeMat.normalMap = grimeNorm;
      if (grimeRough) this.metroGrimeMat.roughnessMap = grimeRough;
      this.metroGrimeMat.needsUpdate = true;
    }
    const tunConDiff = prepRepeatTex(findPbrExact('tunnel-cracked-concrete', 'diffuse'), 10, 2);
    const tunConNorm = prepRepeatTex(findPbrExact('tunnel-cracked-concrete', 'normal'), 10, 2);
    const tunConRough = prepRepeatTex(findPbrExact('tunnel-cracked-concrete', 'roughness'), 10, 2);
    const tunFacDiff = prepRepeatTex(findPbrExact('tunnel-factory-wall', 'diffuse'), 12, 2);
    const tunFacNorm = prepRepeatTex(findPbrExact('tunnel-factory-wall', 'normal'), 12, 2);
    const tunFacRough = prepRepeatTex(findPbrExact('tunnel-factory-wall', 'roughness'), 12, 2);
    if (this.darkTunnelWallMat) {
      const wd = tunFacDiff ?? tunConDiff;
      const wn = tunFacNorm ?? tunConNorm;
      const wr = tunFacRough ?? tunConRough;
      if (wd) { this.darkTunnelWallMat.map = wd; this.darkTunnelWallMat.color.setHex(0x6e727a); }
      if (wn) this.darkTunnelWallMat.normalMap = wn;
      if (wr) this.darkTunnelWallMat.roughnessMap = wr;
      this.darkTunnelWallMat.needsUpdate = true;
    }
    if (this.darkTunnelCeilingMat) {
      if (tunConDiff) { this.darkTunnelCeilingMat.map = tunConDiff; this.darkTunnelCeilingMat.color.setHex(0x5a5e66); }
      if (tunConNorm) this.darkTunnelCeilingMat.normalMap = tunConNorm;
      if (tunConRough) this.darkTunnelCeilingMat.roughnessMap = tunConRough;
      this.darkTunnelCeilingMat.needsUpdate = true;
    }

    // Bind loaded atmospheric sprite texture (steam/smoke/crimson bloom) without touching billboard faces
    const smokeSprite = assets.spriteTextures.find((s) => /(smoke|steam|fog|mist|glow)/.test(s.key))?.texture;
    if (smokeSprite && this.cloudDeckGroup) {
      for (const ch of this.cloudDeckGroup.children) {
        const m = (ch as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (m && m.map !== smokeSprite) {
          m.map = smokeSprite;
          m.needsUpdate = true;
        }
      }
    }

    // Wire Realism Pack Infrastructure GLBs (barriers, streetlights, traffic cones, recolored guardrails, signal gantry, tunnel portal)
    while (this.realInfraContainer.children.length > 0) {
      this.realInfraContainer.remove(this.realInfraContainer.children[0]);
    }
    const infraEntries = Object.values(assets.infraGlbs || {});
    if (infraEntries.length > 0) {
      const findInfra = (needle: string) => infraEntries.find((m) => m.key.includes(needle) || m.filename.toLowerCase().includes(needle));
      const recolorGuardRail = (grp: THREE.Group) => {
        grp.traverse((child) => {
          if (child instanceof THREE.Mesh && child.material) {
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
                m.color.setHex(0x1c2026);
                m.metalness = 0.72;
                m.roughness = 0.34;
                m.needsUpdate = true;
              }
            }
          }
        });
      };

      const barrierGlb = findInfra('barrier');
      const guardGlb = findInfra('guard-rail');
      const lampGlb = findInfra('streetlight');
      const coneGlb = findInfra('traffic-cone');
      const gantryGlb = findInfra('signal-gantry');
      const portalGlb = findInfra('tunnel-portal');

      if (barrierGlb || guardGlb) {
        for (let bz = -24; bz >= -288; bz -= 18) {
          for (const side of [-1, 1]) {
            const src = guardGlb && Math.abs(bz) % 36 === 0 ? guardGlb : barrierGlb;
            if (!src) continue;
            const inst = cloneSkeleton(src.scene) as THREE.Group;
            if (src === guardGlb) recolorGuardRail(inst);
            inst.position.set(side * 12.6, 0.02, bz);
            inst.rotation.y = Math.PI * 0.5;
            inst.userData = { checkerRole: 'prop', supportType: 'ground' };
            this.realInfraContainer.add(inst);
          }
        }
      }
      if (lampGlb) {
        for (let lz = -30; lz >= -285; lz -= 34) {
          for (const side of [-1, 1]) {
            const inst = cloneSkeleton(lampGlb.scene) as THREE.Group;
            inst.position.set(side * 13.4, 0.0, lz);
            inst.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            inst.userData = { checkerRole: 'prop', supportType: 'ground' };
            this.realInfraContainer.add(inst);
          }
        }
      }
      if (coneGlb) {
        for (const [cx, cz] of [[-11.4, -36], [11.4, -36], [-11.4, -90], [11.4, -90], [-11.4, -142], [11.4, -142]]) {
          const inst = cloneSkeleton(coneGlb.scene) as THREE.Group;
          inst.position.set(cx, 0.01, cz);
          inst.userData = { checkerRole: 'prop', supportType: 'ground' };
          this.realInfraContainer.add(inst);
        }
      }
      if (gantryGlb) {
        const gInst = cloneSkeleton(gantryGlb.scene) as THREE.Group;
        gInst.position.set(-3.8, -8.5, -310.0);
        gInst.userData = { checkerRole: 'prop', supportType: 'mounted' };
        this.realInfraContainer.add(gInst);
      }
      if (portalGlb) {
        const pInst = cloneSkeleton(portalGlb.scene) as THREE.Group;
        pInst.position.set(-3.8, -8.5, -366.0);
        pInst.userData = { checkerRole: 'prop', supportType: 'mounted' };
        this.realInfraContainer.add(pInst);
      }
    }

    // 2) Mount real loaded Meshy dirtbike + rider GLBs cleanly onto ALL street & stunt-jumping dirtbikes (real rider on every bike!)
    const allBikes = [...this.dirtbikes, ...this.stuntJumpBikes];
    for (let b = 0; b < allBikes.length; b++) {
      const bike = allBikes[b];
      while (bike.glbMount.children.length > 0) bike.glbMount.remove(bike.glbMount.children[0]);
      while (bike.riderGlbMount.children.length > 0) bike.riderGlbMount.remove(bike.riderGlbMount.children[0]);
      let bikeHeight = 1.16;
      if (assets.dirtbikeGlbs.length > 0) {
        const src = assets.dirtbikeGlbs[b % assets.dirtbikeGlbs.length];
        const bClone = cloneSkeleton(src.scene) as THREE.Group;
        const bSize = src.scene.userData.boxSize as THREE.Vector3 | undefined;
        if (bSize) bikeHeight = bSize.y;
        bike.glbMount.add(bClone);
        bike.glbMount.visible = true;
        bike.procGroup.visible = false;
      } else {
        bike.glbMount.visible = false;
        bike.procGroup.visible = true;
      }

      const riderPool = assets.dirtbikeRiderGlbs.length > 0 ? assets.dirtbikeRiderGlbs : assets.crowdGlbs;
      if (riderPool.length > 0) {
        const rSrc = riderPool[b % riderPool.length];
        const rClone = cloneSkeleton(rSrc.scene) as THREE.Group;
        bike.riderGlbMount.add(rClone);
        const isDedicatedRider = assets.dirtbikeRiderGlbs.length > 0;
        // Seat rider cleanly over the saddle facing forward (-Z), matching bike height
        bike.riderGlbMount.position.set(0, bikeHeight * (isDedicatedRider ? 0.34 : 0.38), isDedicatedRider ? 0.08 : 0.14);
        bike.riderGlbMount.rotation.set(isDedicatedRider ? -0.14 : -0.28, Math.PI, 0);
        bike.riderGlbMount.scale.setScalar(isDedicatedRider ? 0.92 : 0.82);
        bike.riderGlbMount.visible = true;
      } else {
        bike.riderGlbMount.visible = false;
      }
    }

    // 3) EMPIRE Video Texture Slot ONLY (empire-intro-v2.mp4 -> official empire image -> clean dark LED screen)
    if (this.empireFaceMat) {
      this.empireFaceMat.map =
        assets.empireVideoTexture ?? assets.brandTextures.empire ?? this.empireMissingTex;
      this.empireFaceMat.needsUpdate = true;
      if (assets.empireVideoElement && assets.empireVideoElement.paused) {
        assets.empireVideoElement.play().catch(() => {});
      }
    }

    // 4) EXACT SIGN WIRING — Uploaded flat PNG/MP4 sign faces preserved 100% UNCHANGED + native aspect ratio preserved!
    // NO restylizeSignToCourtsideLed, NO sign-courtside.png anywhere.
    const findSign = (...needles: string[]): THREE.Texture | null => {
      for (const n of needles) {
        const match = assets.signTextures.find((s) => s.key.includes(n) && !s.key.includes('courtside'));
        if (match) return match.texture;
      }
      return null;
    };
    const findFlatArgSign = (preferRepeat = false): THREE.Texture | null => {
      const argCandidates = assets.signTextures.filter(
        (s) =>
          s.key.includes('arg') &&
          !/(billboard|perspective|frame|photo|street|services|courtside)/.test(s.key),
      );
      if (preferRepeat) {
        const rep = argCandidates.find((s) => s.key.includes('repeat'));
        if (rep) return rep.texture;
      }
      const flat =
        argCandidates.find((s) => !s.key.includes('repeat') && !s.key.includes('management')) ??
        argCandidates.find((s) => !s.key.includes('repeat')) ??
        argCandidates[0];
      if (flat) return flat.texture;
      return findSign('arg-management', 'arg_management', 'arg');
    };
    const bindMarqueeSlots = (slots: MarqueeSlot[], tex: THREE.Texture | null) => {
      if (!tex) return;
      let aspectRatio: number | null = null;
      if (tex.image) {
        const img = tex.image as { naturalWidth?: number; naturalHeight?: number; videoWidth?: number; videoHeight?: number; width?: number; height?: number };
        const iw = img.naturalWidth || img.videoWidth || img.width || 0;
        const ih = img.naturalHeight || img.videoHeight || img.height || 0;
        if (iw > 0 && ih > 0) aspectRatio = iw / ih;
      }
      for (const slot of slots) {
        slot.mat.uniforms.uMap.value = tex;
        slot.mat.needsUpdate = true;
        if (aspectRatio) {
          const targetW = THREE.MathUtils.clamp(slot.baseH * aspectRatio, slot.baseH * 1.1, slot.baseH * slot.aspectMax);
          slot.mesh.scale.set(targetW / slot.baseW, 1, 1);
        }
      }
    };

    const genericCityPool = assets.signTextures.filter(
      (s) =>
        !/(blimp|hollywood[-_ ]?sunshine|arg|alexander|clark|jolaade|adeleye|directed|written|composed|lottydarko|raindrops|empire|billboard|courtside)/i.test(
          s.key,
        ),
    );
    const fallbackCitySign =
      genericCityPool.find((s) => s.key.includes('city'))?.texture ??
      genericCityPool[0]?.texture ??
      null;

    const tArgMgmt = assets.argVideoTexture ?? findFlatArgSign(false);
    if (assets.argVideoElement && assets.argVideoElement.paused) {
      assets.argVideoElement.play().catch(() => {});
    }
    const tArgRep = findFlatArgSign(true) ?? findFlatArgSign(false);
    const tAlex = findSign('executive-produced-alexander-clark', 'alexander-clark', 'alexander');
    const tDirector = findSign('directed-by-jolaade-adeleye', 'jolaade', 'adeleye', 'directed-by', 'directed');
    const tWritten = findSign('written-and-composed-by-lottydarko', 'written-and-composed', 'written-by', 'composed-by', 'written');
    const lottyBrandSign = assets.signTextures.find(
      (s) => s.key.includes('lottydarko') && !/(written|composed)/.test(s.key),
    );
    const tLotty = lottyBrandSign?.texture ?? assets.brandTextures.lottydarko ?? null;
    const tFinale = findSign('raindrops-in-the-night', 'raindrops');
    const tSubway = findSign('subway-supertube', 'subway');
    const tUnderwater = findSign('underwater-mall', 'underwater');
    const tArcade = findSign('sign-arcade', 'arcade');
    const tMall = findSign('sign-mall', 'mall');
    const tCitySet = findSign('city-set', 'city set', 'city') ?? fallbackCitySign;

    bindMarqueeSlots(this.argManagementSlots, tArgMgmt);
    bindMarqueeSlots(this.argRepeatSlots, tArgRep);
    // Blimp intentionally retains procedural red basketball scoreboard lettering ("HOLLYWOOD SUNSHINE"), no image override
    bindMarqueeSlots(this.alexSignSlots, tAlex);
    bindMarqueeSlots(this.directorSignSlots, tDirector);
    bindMarqueeSlots(this.writtenSignSlots, tWritten);
    bindMarqueeSlots(this.lottyFaceSlots, tLotty);
    bindMarqueeSlots(this.finaleSignSlots, tFinale);
    bindMarqueeSlots(this.subwaySignSlots, tSubway);
    bindMarqueeSlots(this.underwaterMallSignSlots, tUnderwater);
    bindMarqueeSlots(this.arcadeSignSlots, tArcade ?? tCitySet);
    bindMarqueeSlots(this.mallSignSlots, tMall ?? tCitySet);
    bindMarqueeSlots(this.citySetSignSlots, tCitySet);

    // 5) Wire ALL loaded prop-*.glb densely along sidewalks behind barricades, rooftops, mall, stage & VIP
    while (this.realPropsContainer.children.length > 0) {
      this.realPropsContainer.remove(this.realPropsContainer.children[0]);
    }
    if (assets.propGlbs.length > 0) {
      const propPlacements: [number, number, number, number][] = [
        [-3.2, 37.7, 3.2, 0.3], [3.2, 37.7, -1.8, -0.4],
        [-14.6, 0.22, -26, 0.1], [14.6, 0.22, -38, -0.2],
        [-15.2, 0.22, -64, 0.4], [15.2, 0.22, -80, -0.3],
        [-14.6, 0.22, -112, 0.2], [14.6, 0.22, -134, -0.5],
        [-15.0, 0.22, -164, 0.3], [15.0, 0.22, -184, -0.2],
        [-14.6, 0.22, -220, 0.15], [14.6, 0.22, -252, -0.35],
        [-14.8, 0.22, -278, 0.25], [14.8, 0.22, -288, -0.25],
        [-2.8, 22.4, -222, 0.5], [2.4, 22.4, -248, -0.4],
        [-8.0, -11.3, -496, 0.3], [8.0, -11.3, -512, -0.3],
        [-6.2, 2.0, -667, 0.2], [6.2, 2.0, -667, -0.2],
        [4.2, 0.22, -738, -0.25], [-10.5, 0.22, -754, 0.4], [10.5, 0.22, -768, -0.4],
      ];
      for (let i = 0; i < propPlacements.length; i++) {
        const [px, py, pz, ry] = propPlacements[i];
        const src = assets.propGlbs[i % assets.propGlbs.length];
        const inst = cloneSkeleton(src.scene) as THREE.Group;
        inst.position.set(px, py, pz);
        inst.rotation.y = ry;
        this.realPropsContainer.add(inst);
      }
    }

    // 6) Wire ALL loaded court*.glb into Section 13 Courtside Arena
    while (this.realCourtContainer.children.length > 0) {
      this.realCourtContainer.remove(this.realCourtContainer.children[0]);
    }
    if (assets.courtGlbs.length > 0) {
      for (let i = 0; i < assets.courtGlbs.length; i++) {
        const cInst = cloneSkeleton(assets.courtGlbs[i].scene) as THREE.Group;
        cInst.position.set((i % 2 === 0 ? -1 : 1) * 5.2, 0.05, -8.5 + i * 5.0);
        this.realCourtContainer.add(cInst);
      }
    }

    while (this.realCrowdContainer.children.length > 0) {
      this.realCrowdContainer.remove(this.realCrowdContainer.children[0]);
    }
    while (this.baddieMount.children.length > 0) {
      this.baddieMount.remove(this.baddieMount.children[0]);
    }
    this.realCrowdSlots = [];

    this.instancedCrowd.setShowForeground(assets.crowdGlbs.length === 0);

    if (assets.crowdGlbs.length > 0) {
      const mountClone = (
        idx: number,
        pos: [number, number, number],
        rotY: number,
        mode: CrowdGlbSlot['mode'],
        scale = 1.0,
      ) => {
        const src = assets.crowdGlbs[idx % assets.crowdGlbs.length];
        const inst = cloneSkeleton(src.scene) as THREE.Group;
        const w = new THREE.Group();
        w.add(inst);
        w.position.set(pos[0], pos[1], pos[2]);
        w.rotation.y = rotY;
        w.scale.setScalar(scale);
        this.realCrowdContainer.add(w);
        this.realCrowdSlots.push({ wrapper: w, baseY: pos[1], phase: idx * 0.73, mode });
      };

      // Dense street-racing & avenue spectators strictly BEHIND barricades on both sides (z = -16..-296 AND -540..-748)
      const raceCrosswalks = [-46, -98, -150, -202, -564, -640];
      for (let i = 0; i < 140; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const row = i % 3;
        const zBand = i < 104 ? -16 - Math.floor(i / 2) * 5.2 : -540 - Math.floor((i - 104) / 2) * 11.2;
        if (raceCrosswalks.some((iz) => Math.abs(zBand - iz) < 5.0)) continue;
        mountClone(
          i,
          [side * (13.4 + row * 1.1), 0.22, zBand],
          side > 0 ? -Math.PI * 0.42 : Math.PI * 0.42,
          'cheer',
        );
      }
      // Rooftop stunt spectators behind parapets
      for (let i = 0; i < 22; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const isSecond = i >= 10;
        mountClone(
          i + 3,
          [(isSecond ? 1.8 : -3.2) + side * 4.9, 21.8, -207 - (i % 10) * 1.8 - (isSecond ? 18 : 0)],
          side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
          'cheer',
        );
      }
      // Subway station platform commuters (boarding curbs at z = -306..-338)
      for (let i = 0; i < 28; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        mountClone(i + 2, [side * (6.7 + (i % 3) * 0.72), -7.85, -306 - Math.floor(i / 2) * 2.2], side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5, 'walk');
      }
      // Underwater mall shoppers (`z = -476..-526`)
      for (let i = 0; i < 24; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        mountClone(i + 3, [side * (7.4 + (i % 3) * 0.85), -11.3, -476 - Math.floor(i / 2) * 4.0], side > 0 ? -0.35 : 0.35, 'walk');
      }
      // Densely packed arena pit crowd in front of upgraded stage (`z = -668`) & around thrust catwalk
      for (let i = 0; i < 120; i++) {
        const row = Math.floor(i / 12);
        const col = i % 12;
        const px = (col - 5.5) * 1.75 + (row % 2 === 0 ? 0.32 : -0.32);
        const pz = -674.0 - row * 1.55;
        if (Math.abs(px) < 2.6 && pz > -680.4) continue; // keep catwalk footprint clear
        mountClone(i, [px, 0.02, pz], Math.PI, 'cheer', 1.0);
      }
      // Courtside players & full bleacher spectators (`z = -748..-772`)
      const players: [number, number][] = [[-2.4, -754], [1.9, -756], [-0.4, -760], [2.9, -763], [-3.0, -766]];
      players.forEach(([px, pz], idx) => mountClone(idx + 5, [px, 0.04, pz], idx % 2 === 0 ? 0.4 : -0.4, 'court'));
      for (let s = 0; s < 48; s++) {
        const side = s % 2 === 0 ? -1 : 1;
        mountClone(s + 8, [side * (13.6 + (s % 3) * 0.92), 0.95 + (s % 3) * 0.72, -771 + Math.floor(s / 6) * 2.4], side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 'cheer');
      }
    }

    if (assets.baddieGlbs.length > 0) {
      const bModel = cloneSkeleton(assets.baddieGlbs[0].scene) as THREE.Group;
      this.baddieMount.add(bModel);
    }

    while (this.crowdSurfActor.children.length > 0) {
      this.crowdSurfActor.remove(this.crowdSurfActor.children[0]);
    }
    const surfSrc = assets.crowdGlbs[0] ?? null;
    if (surfSrc) {
      const surfer = cloneSkeleton(surfSrc.scene) as THREE.Group;
      surfer.rotation.set(Math.PI * 0.46, Math.PI, 0);
      surfer.scale.setScalar(1.08);
      this.crowdSurfActor.add(surfer);
    }
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.stagePerformer?.rebuildVisual(4);
    this.syncRealPeopleAndBrands(assets);
  }

  public update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    // Pick up async preloaded Gemini textures or dropped files even before explicit onAssetsChanged fires
    this.syncRealPeopleAndBrands(assets);

    // Clamp at INTRO_CYCLE_SEC so the sequence ends cleanly on the TV static with nothing after it
    const cycleT = song.isSilence
      ? INTRO_CYCLE_SEC
      : Math.min(INTRO_CYCLE_SEC, Math.max(0, song.time));
    const u = evalWarpedIntroU(cycleT, this.timeToULut);
    const beat = song.beatPulse;
    const t = song.time;

    if (this.camRef && this.camRef.far !== 960) {
      this.camRef.far = 960;
      this.camRef.updateProjectionMatrix();
    }

    // Evaluate baked uniform-time Steadicam camera LUT so sky/fog/space/slow-mo track camera smoothly
    if (this.camRef) {
      this.evaluateSmoothSplineCamera(cycleT, this.camRef);
    }
    const camY = this.camRef ? this.camRef.position.y : 12;
    const camZ = this.camRef ? this.camRef.position.z : -40;

    // World-position-driven atmospheric sky/fog transitions (100% seed-independent)
    const inUnder = camY < 2.0 && camZ <= -468 && camZ >= -536 ? clamp01(1.0 - Math.abs((camZ + 502) / 34)) : 0;
    const inClouds = camY >= 46 && camZ <= -546 && camZ >= -612;
    const inSpaceEnv = camY >= 84;
    const inSpace = smoothstep(80, 122, camY);
    const inDarkRoom = 0;

    this.cloudDeckGroup.visible = inClouds;
    this.earthGlobe.visible = inSpaceEnv;
    this.satelliteGroup.visible = inSpaceEnv;
    if (this.starMesh) this.starMesh.visible = inSpaceEnv;
    if (this.ambientCloudGroup) this.ambientCloudGroup.visible = inUnder < 0.7;
    if (this.horizonGlobe) {
      this.horizonGlobe.visible = !inSpaceEnv && inUnder < 0.7;
      this.horizonGlobe.rotation.y = t * 0.04;
    }

    if (this.skyDomeMat && this.skyDomeMesh) {
      const camX = this.camRef ? this.camRef.position.x : 0;
      this.skyDomeMat.uniforms.uTime.value = t;
      this.skyDomeMat.uniforms.uUnderMix.value = inUnder;
      this.skyDomeMat.uniforms.uSpaceMix.value = inSpace;
      this.skyDomeMat.uniforms.uDarkMix.value = 0;
      this.skyDomeMesh.position.set(camX, 0, camZ);
      this.skyDomeMesh.visible = true;
    }
    if (this.skylineRingMesh && this.skylineRingMat.map) {
      this.skylineRingMesh.position.set(0, 56, camZ * 0.5);
      this.skylineRingMesh.visible = !inSpaceEnv && inUnder < 0.55;
    }

    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (this.scene.background instanceof THREE.Color) {
      this.workColor.copy(this.nightBg).lerp(this.underBg, inUnder * 0.92).lerp(this.spaceBg, inSpace * 0.98);
      this.scene.background.copy(this.workColor);
    }
    if (fog) {
      fog.color.copy(this.nightBg).lerp(this.underBg, inUnder * 0.95).lerp(this.spaceBg, inSpace * 0.98);
      fog.density = 0.0024 + inUnder * 0.011 - inSpace * 0.0019;
    }

    for (let c = 0; c < this.ambientCloudPuffs.length; c++) {
      const cp = this.ambientCloudPuffs[c];
      cp.mesh.position.set(
        cp.baseX + Math.sin(t * 0.12 * cp.speed + cp.phase) * 9.0,
        cp.baseY + Math.cos(t * 0.16 + cp.phase) * 1.4,
        cp.baseZ + Math.cos(t * 0.10 * cp.speed + cp.phase) * 7.0,
      );
    }

    // 1. GIF screens + Animated Red LED Marquees
    for (let i = 0; i < this.gifShaderMats.length; i++) {
      this.gifShaderMats[i].uniforms.uTime.value = t;
      this.gifShaderMats[i].uniforms.uBeat.value = beat;
    }
    for (let i = 0; i < this.marqueeShaderMats.length; i++) {
      this.marqueeShaderMats[i].uniforms.uTime.value = t;
      this.marqueeShaderMats[i].uniforms.uBeat.value = beat;
    }

    // 2. Elevator beams & supertube LEDs
    for (let i = 0; i < this.elevatorRails.length; i++) {
      this.elevatorRails[i].position.y = 4 + ((i * 8.2 + t * 26.0) % 52.0);
    }
    for (let i = 0; i < this.supertubeChevrons.length; i++) {
      const s = 1.0 + Math.max(0, Math.sin(i * 0.9 - t * 14.0)) * 0.08;
      this.supertubeChevrons[i].scale.set(s, 1, 1);
    }

    // 3. Long Race: Drifting Rally Cars, Oncoming Headlights & Wheelie #24 Dirtbikes (`z: -16..-296`)
    for (let c = 0; c < this.rallyCars.length; c++) {
      const car = this.rallyCars[c];
      let z: number;
      if (car.dir < 0) {
        const offset = ((Math.abs(car.baseZ) - 18 + t * car.speed) % 278);
        z = -18 - offset;
      } else {
        const offset = ((Math.abs(car.baseZ) - 18 - t * car.speed) % 278 + 278) % 278;
        z = -18 - offset;
      }
      const swayX = car.laneX + Math.sin(t * 2.1 + car.phase) * (car.dir < 0 ? 1.45 : 0.35);
      const driftYaw = Math.cos(t * 2.1 + car.phase) * (car.dir < 0 ? 0.24 : 0.06);
      car.group.position.set(swayX, 0.14 + Math.sin(t * 24 + c) * 0.014, z);
      car.group.rotation.y = car.dir < 0 ? driftYaw : Math.PI + driftYaw;
      car.trail.position.set(swayX, 0.20, z + (car.dir < 0 ? 3.8 : -3.8));
      car.trail.rotation.y = driftYaw * 0.45;
      for (let w = 0; w < car.wheels.length; w++) {
        car.wheels[w].rotation.x = -t * car.speed * 1.4;
      }
      for (let p = 0; p < 12; p++) {
        const life = ((t * 4.5 + p * 0.19) % 1);
        this._tmpPos.set(
          swayX + (p % 2 === 0 ? -0.9 : 0.9),
          0.16 + life * 0.78,
          z + (car.dir < 0 ? 1.85 + life * 2.4 : -1.85 - life * 2.4),
        );
        this._tmpQuat.identity();
        this._tmpScale.setScalar(1.0 - life * 0.58);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        car.spray.setMatrixAt(p, this._tmpMat);
      }
      car.spray.instanceMatrix.needsUpdate = true;
    }

    // Traffic lights cycling Red / Amber / Green across intersections
    for (let s = 0; s < this.trafficSignals.length; s++) {
      const sig = this.trafficSignals[s];
      const cyc = (t * 0.45 + sig.phase) % 3.0;
      sig.redMat.color.setHex(cyc < 1.3 ? 0xff2238 : 0x330710);
      sig.amberMat.color.setHex(cyc >= 1.3 && cyc < 1.65 ? 0xffbf28 : 0x362407);
      sig.greenMat.color.setHex(cyc >= 1.65 ? 0x36ff88 : 0x06321a);
    }

    // Hero 3rd-person movie racer cars sweeping cleanly along the camera chase corridor (`u = 0.08..0.305`)
    for (let h = 0; h < this.heroRacers.length; h++) {
      const hr = this.heroRacers[h];
      const baseRaceU = THREE.MathUtils.clamp(u + 0.014 + h * 0.011, 0.088, 0.305);
      const carPt = this.lookCurve.getPoint(baseRaceU);
      const aheadPt = this.lookCurve.getPoint(clamp01(baseRaceU + 0.008));
      const inChaseWindow = u >= 0.075 && u <= 0.312;
      hr.group.visible = inChaseWindow;
      hr.spray.visible = inChaseWindow;
      hr.trail.visible = inChaseWindow;
      if (inChaseWindow) {
        const laneOff = (h - 1.5) * 2.25 + Math.sin(t * 2.0 + hr.phase) * 0.95;
        const cx = THREE.MathUtils.clamp(carPt.x + laneOff, -9.8, 9.8);
        const cz = carPt.z - 6.5 - h * 4.5;
        const yaw = Math.atan2(aheadPt.x - carPt.x, -(aheadPt.z - carPt.z)) + Math.cos(t * 2.0 + hr.phase) * 0.22;
        hr.group.position.set(cx, 0.14 + Math.sin(t * 22 + h) * 0.012, cz);
        hr.group.rotation.y = -yaw;
        hr.trail.position.set(cx, 0.20, cz + 3.8);
        hr.trail.rotation.y = -yaw * 0.5;
        for (let w = 0; w < hr.wheels.length; w++) hr.wheels[w].rotation.x = -t * 28.0;
        for (let p = 0; p < 12; p++) {
          const life = (t * 4.8 + p * 0.19) % 1;
          this._tmpPos.set(cx + (p % 2 === 0 ? -0.9 : 0.9), 0.16 + life * 0.85, cz + 1.85 + life * 2.4);
          this._tmpQuat.identity();
          this._tmpScale.setScalar(1.0 - life * 0.55);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          hr.spray.setMatrixAt(p, this._tmpMat);
        }
        hr.spray.instanceMatrix.needsUpdate = true;
      }
    }

    // City articulated transit buses along avenue outer lanes
    for (let b = 0; b < this.cityBuses.length; b++) {
      const bus = this.cityBuses[b];
      const offset = bus.dir < 0
        ? (Math.abs(bus.baseZ) - 18 + t * bus.speed) % 276
        : ((Math.abs(bus.baseZ) - 18 - t * bus.speed) % 276 + 276) % 276;
      const bz = -18 - offset;
      bus.group.position.set(bus.laneX, 0.14 + Math.sin(t * 14 + b) * 0.012, bz);
      bus.group.rotation.y = bus.dir < 0 ? 0 : Math.PI;
      for (let w = 0; w < bus.wheels.length; w++) {
        bus.wheels[w].rotation.x = -t * bus.speed * 1.1;
      }
    }

    // Slow-mo time-warp factor computed from actual beat slowAnchors around current spline u
    let slowDip = 0;
    for (let a = 0; a < this.beatSeq.slowAnchors.length; a++) {
      const anc = this.beatSeq.slowAnchors[a];
      const d = (u - anc.u) / Math.max(0.008, anc.width);
      slowDip = Math.max(slowDip, anc.dip * Math.exp(-d * d));
    }
    const stuntTimeScale = Math.max(0.22, 1.0 - slowDip * 0.85);
    const safeDt = Math.min(0.05, Math.max(0, dt));

    for (let b = 0; b < this.dirtbikes.length; b++) {
      const bike = this.dirtbikes[b];
      const offset = ((Math.abs(bike.baseZ) - 18 + t * bike.speed) % 278);
      const z = -18 - offset;
      const latFreq = 2.5;
      const latAmp = 1.65;
      const swayX = bike.laneX + Math.sin(t * latFreq + bike.phase) * latAmp;
      const latVel = Math.cos(t * latFreq + bike.phase) * latAmp * latFreq;
      const latAccel = -Math.sin(t * latFreq + bike.phase) * latAmp * latFreq * latFreq;
      // Realistic lean angle theta = -atan(lateralAccel / g) + mild rear drift slip
      const bankRoll = THREE.MathUtils.clamp(-Math.atan(latAccel / 9.81) * 0.85, -0.52, 0.52);
      const headingYaw = Math.atan2(-latVel, bike.speed);

      const stuntCycle = (t * 0.72 + bike.phase) % 3.2;
      const airFrac = stuntCycle < 0.88 ? stuntCycle / 0.88 : -1;
      const jumpLift = airFrac >= 0 ? 4 * airFrac * (1 - airFrac) * 1.55 : 0;
      const landCompression = stuntCycle >= 0.88 && stuntCycle < 1.18
        ? Math.sin(((stuntCycle - 0.88) / 0.30) * Math.PI) * 0.14
        : 0;
      const whipYaw = airFrac >= 0 ? Math.sin(airFrac * Math.PI) * (b % 2 === 0 ? 0.52 : -0.52) : 0;
      const wheeliePitch = Math.max(0, Math.sin(t * 2.1 + bike.phase)) * 0.38 + (jumpLift > 0.1 ? (0.5 - airFrac) * 0.45 : -landCompression * 0.8);
      bike.group.position.set(swayX, Math.max(0.08, 0.16 + wheeliePitch * 0.24 + jumpLift - landCompression), z);
      bike.group.rotation.set(wheeliePitch, headingYaw + whipYaw, bankRoll);
      bike.trail.position.set(swayX, 0.24 + jumpLift * 0.35, z + 3.4);
      bike.wheelAngle -= safeDt * bike.speed * 1.85 * stuntTimeScale;
      bike.wheelF.rotation.x = bike.wheelAngle;
      bike.wheelR.rotation.x = bike.wheelAngle;
      for (let p = 0; p < 10; p++) {
        const life = ((t * 5.4 * stuntTimeScale + p * 0.21) % 1);
        this._tmpPos.set(swayX + Math.sin(p * 2.1) * 0.18, 0.2 + life * 0.82, z + 1.15 + life * 2.2);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(1.0 - life * 0.65);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        bike.spray.setMatrixAt(p, this._tmpMat);
      }
      bike.spray.instanceMatrix.needsUpdate = true;

      for (let d = 0; d < 18; d++) {
        const life = ((t * 2.8 * stuntTimeScale + d * 0.14 + bike.phase) % 1);
        const arcY = 0.2 + life * (1.55 - life * 1.15);
        const spreadX = Math.sin(d * 2.37 + bike.phase) * (0.28 + life * 1.15);
        this._tmpPos.set(swayX + spreadX, arcY, z + 0.95 + life * 3.1);
        this._tmpEuler.set(d * 0.6 + t * 4.0 * stuntTimeScale, d * 1.1, d * 0.4);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        this._tmpScale.setScalar(0.75 + (1 - life) * 0.65);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        bike.dirtSpecks.setMatrixAt(d, this._tmpMat);
      }
      bike.dirtSpecks.instanceMatrix.needsUpdate = true;
    }

    // Building-jumping stunt dirtbikes across rooftops & gaps with slow-mo wheel spin & dirt specks
    for (let j = 0; j < this.stuntJumpBikes.length; j++) {
      const sb = this.stuntJumpBikes[j];
      if (!sb.jumpFrom || !sb.jumpTo) continue;
      const frac = ((t * 0.42 * stuntTimeScale + sb.phase) % 1);
      const px = THREE.MathUtils.lerp(sb.jumpFrom[0], sb.jumpTo[0], frac);
      const py = THREE.MathUtils.lerp(sb.jumpFrom[1], sb.jumpTo[1], frac) + Math.sin(frac * Math.PI) * 5.6;
      const pz = THREE.MathUtils.lerp(sb.jumpFrom[2], sb.jumpTo[2], frac);
      const yaw = Math.atan2(-(sb.jumpTo[0] - sb.jumpFrom[0]), -(sb.jumpTo[2] - sb.jumpFrom[2]));
      const whip = Math.sin(frac * Math.PI) * (j % 2 === 0 ? 0.55 : -0.55);
      const pitch = Math.cos(frac * Math.PI) * 0.52;
      sb.group.position.set(px, py, pz);
      sb.group.rotation.set(pitch, yaw + whip, Math.sin(frac * Math.PI) * 0.22);
      sb.trail.position.set(px, py - 0.1, pz + 1.8);
      sb.trail.rotation.y = yaw;
      sb.wheelAngle -= safeDt * 26.0 * stuntTimeScale;
      sb.wheelF.rotation.x = sb.wheelAngle;
      sb.wheelR.rotation.x = sb.wheelAngle;
      for (let p = 0; p < 10; p++) {
        const life = ((t * 3.4 * stuntTimeScale + p * 0.21) % 1);
        this._tmpPos.set(px + Math.sin(p * 1.9) * 0.3, py + life * 0.65, pz + life * 1.9);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(1.0 - life * 0.6);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        sb.spray.setMatrixAt(p, this._tmpMat);
      }
      sb.spray.instanceMatrix.needsUpdate = true;
      for (let d = 0; d < 18; d++) {
        const life = ((t * 2.2 * stuntTimeScale + d * 0.13 + sb.phase) % 1);
        this._tmpPos.set(
          px + Math.sin(d * 2.7 + sb.phase) * (0.35 + life * 1.35),
          py + life * 0.85 - life * life * 0.75,
          pz + life * 2.4,
        );
        this._tmpEuler.set(d + t * 3.5 * stuntTimeScale, d * 0.8, 0);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        this._tmpScale.setScalar(0.9 - life * 0.45);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        sb.dirtSpecks.setMatrixAt(d, this._tmpMat);
      }
      sb.dirtSpecks.instanceMatrix.needsUpdate = true;
    }

    // 4. Elevated Super-Highway Traffic + Heavy Driving Noir Rain + Ground Splash Ripples
    if (this.trafficMesh) {
      for (let i = 0; i < this.trafficData.length; i++) {
        const d = this.trafficData[i];
        let z = (d.z0 + t * d.speed) % 660;
        if (z > 0) z -= 660;
        this._tmpPos.set(d.x, d.y, z);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(1);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.trafficMesh.setMatrixAt(i, this._tmpMat);
      }
      this.trafficMesh.instanceMatrix.needsUpdate = true;
    }
    if (this.highwayHeadMesh && this.highwayTailMesh && this.highwayBodyMesh && this.highwayCabinMesh) {
      for (let i = 0; i < this.highwayCars.length; i++) {
        const c = this.highwayCars[i];
        if (c.axis === 'x') {
          let x = ((c.pos0 + t * c.speed + 95) % 190);
          if (x < 0) x += 190;
          x -= 95;
          const dirSign = c.speed >= 0 ? 1 : -1;
          this._tmpEuler.set(0, dirSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 0);
          this._tmpQuat.setFromEuler(this._tmpEuler);
          this._tmpPos.set(x, c.y + 0.14, c.z);
          this._tmpScale.setScalar(1);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.highwayBodyMesh.setMatrixAt(i, this._tmpMat);

          this._tmpPos.set(x - dirSign * 0.18, c.y + 0.62, c.z);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.highwayCabinMesh.setMatrixAt(i, this._tmpMat);

          this._tmpPos.set(x + dirSign * 1.9, c.y + 0.16, c.z);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.highwayHeadMesh.setMatrixAt(i, this._tmpMat);

          this._tmpPos.set(x - dirSign * 1.9, c.y + 0.16, c.z);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.highwayTailMesh.setMatrixAt(i, this._tmpMat);
        } else {
          let z = ((c.pos0 + t * c.speed) % 520);
          if (z > 0) z -= 520;
          const dirSign = c.speed >= 0 ? 1 : -1;
          this._tmpEuler.set(0, dirSign > 0 ? Math.PI : 0, 0);
          this._tmpQuat.setFromEuler(this._tmpEuler);
          this._tmpPos.set(c.x, c.y + 0.14, z);
          this._tmpScale.setScalar(1);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.highwayBodyMesh.setMatrixAt(i, this._tmpMat);

          this._tmpPos.set(c.x, c.y + 0.62, z - dirSign * 0.18);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.highwayCabinMesh.setMatrixAt(i, this._tmpMat);

          this._tmpPos.set(c.x, c.y + 0.16, z + dirSign * 1.9);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.highwayHeadMesh.setMatrixAt(i, this._tmpMat);

          this._tmpPos.set(c.x, c.y + 0.16, z - dirSign * 1.9);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.highwayTailMesh.setMatrixAt(i, this._tmpMat);
        }
      }
      this.highwayBodyMesh.instanceMatrix.needsUpdate = true;
      this.highwayCabinMesh.instanceMatrix.needsUpdate = true;
      this.highwayHeadMesh.instanceMatrix.needsUpdate = true;
      this.highwayTailMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.rainMesh) {
      const showOutdoorRain = inUnder < 0.45 && camZ > -815.6 && camY < 62;
      this.rainMesh.visible = showOutdoorRain;
      if (showOutdoorRain) {
        this._tmpEuler.set(-0.08, 0, 0.17);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        for (let i = 0; i < this.rainData.length; i++) {
          const r = this.rainData[i];
          const fall = (r.y0 + t * r.speed) % 48.0;
          const y = 48.0 - fall;
          const x = r.x - (fall / 48.0) * 6.4;
          this._tmpPos.set(x, y, r.z);
          this._tmpScale.set(1, 1.0 + (i % 3) * 0.24, 1);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.rainMesh.setMatrixAt(i, this._tmpMat);
        }
        this.rainMesh.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.rainForegroundMesh) {
      const showFgRain = inUnder < 0.45 && camZ > -815.6 && camY < 52;
      this.rainForegroundMesh.visible = showFgRain;
      if (showFgRain) {
        this._tmpEuler.set(-0.09, 0, 0.20);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        for (let i = 0; i < this.rainForegroundData.length; i++) {
          const r = this.rainForegroundData[i];
          const fall = (r.y0 + t * r.speed) % 40.0;
          const y = 40.0 - fall;
          const x = r.x - (fall / 40.0) * 7.2;
          this._tmpPos.set(x, y, r.z);
          this._tmpScale.set(1, 1.05 + (i % 4) * 0.18, 1);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.rainForegroundMesh.setMatrixAt(i, this._tmpMat);
        }
        this.rainForegroundMesh.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.rainSplashMesh) {
      const showSplashes = inUnder < 0.45 && camZ > -815.6 && camY < 34;
      this.rainSplashMesh.visible = showSplashes;
      if (showSplashes) {
        this._tmpEuler.set(-Math.PI * 0.5, 0, 0);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        for (let i = 0; i < this.rainSplashData.length; i++) {
          const sp = this.rainSplashData[i];
          const life = (t * sp.speed * 0.85 + sp.phase) % 1.0;
          this._tmpPos.set(sp.x, 0.03, sp.z);
          this._tmpScale.setScalar(0.32 + life * 1.55);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.rainSplashMesh.setMatrixAt(i, this._tmpMat);
        }
        this.rainSplashMesh.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.stormMistMesh) {
      const showMist = inUnder < 0.45 && camZ > -815.0 && camY < 38;
      this.stormMistMesh.visible = showMist;
      if (showMist) {
        this._tmpQuat.identity();
        for (let i = 0; i < this.stormMistData.length; i++) {
          const m = this.stormMistData[i];
          const dx = Math.sin(t * 0.25 * m.speed + m.phase) * 3.5;
          this._tmpPos.set(m.x + dx, m.y, m.z);
          this._tmpScale.set(m.scale, m.scale, 1);
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.stormMistMesh.setMatrixAt(i, this._tmpMat);
        }
        this.stormMistMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 5. ONE long 7-car express metro train on ballasted rails (y = 0.14 local / -8.36 world)
    // Continuous cycle-locked express travel from z=+68m -> -80m (148m) along the 232m track (never teleports!)
    const tRideA = Math.max(0.5, this.subwayStartSec - 1.2);
    const tRideB = Math.min(INTRO_CYCLE_SEC - 0.5, this.subwayEndSec + 1.2);
    const uTrain = smoothstep(tRideA, tRideB, cycleT);
    const continuousTrainZ = THREE.MathUtils.lerp(68, -80, uTrain);
    // Analytical velocity factor during subway express ride (derivative of smoothstep * span / duration)
    const rawDu = uTrain > 0.001 && uTrain < 0.999 ? 6 * uTrain * (1 - uTrain) : 0;
    const trainSpeedAbs = (148 / Math.max(1.0, tRideB - tRideA)) * rawDu + 8.5;
    for (let i = 0; i < this.subwayTrains.length; i++) {
      const tr = this.subwayTrains[i];
      tr.group.position.set(tr.x, 0.14, continuousTrainZ);
      for (let w = 0; w < tr.wheels.length; w++) {
        tr.wheels[w].rotation.x -= Math.max(0.016, dt) * trainSpeedAbs * 0.9;
      }
    }
    if (this.subwaySparksMesh) {
      const showSparks = cycleT >= tRideA && cycleT <= tRideB;
      this.subwaySparksMesh.visible = showSparks;
      if (showSparks) {
        for (let si = 0; si < this.subwaySparkData.length; si++) {
          const sp = this.subwaySparkData[si];
          const life = (t * sp.speed + sp.phase) % 1.0;
          this._tmpPos.set(sp.x, sp.y + Math.sin(life * Math.PI) * 0.18, sp.zOff + life * 2.4);
          this._tmpQuat.identity();
          this._tmpScale.set(1, 1, Math.max(0.25, 1.4 - life));
          this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
          this.subwaySparksMesh.setMatrixAt(si, this._tmpMat);
        }
        this.subwaySparksMesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.underwaterCausticLight.intensity = 22 + Math.sin(t * 4.2) * 7;
    if (this.underwaterBubbles) {
      for (let i = 0; i < this.bubbleData.length; i++) {
        const b = this.bubbleData[i];
        const by = -11.5 + ((b.y0 + t * b.speed) % 11.4);
        this._tmpPos.set(b.x + Math.sin(t * 2.5 + i) * 0.25, by, b.z);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(b.s);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.underwaterBubbles.setMatrixAt(i, this._tmpMat);
      }
      this.underwaterBubbles.instanceMatrix.needsUpdate = true;
    }

    // 6. Scary-Cool Giant Butterfly / Dragonfly wing flap + bank over filled city (z = -554)
    const flap = Math.sin(t * 6.2) * 0.44 + 0.12;
    this.wingL.rotation.z = flap;
    this.wingR.rotation.z = -flap;
    this.butterflyGroup.position.set(
      Math.sin(t * 0.9) * 1.8,
      30.8 + Math.sin(t * 2.2) * 0.65,
      -554.0 + Math.cos(t * 0.7) * 1.4,
    );
    this.butterflyGroup.rotation.z = -Math.cos(t * 0.9) * 0.14;

    // 7. EMPIRE Megatower Elevators + Beams, ARG, Space Earth + Satellite, HOLLYWOOD SUNSHINE Blimp
    for (let e = 0; e < this.empireElevators.length; e++) {
      const el = this.empireElevators[e];
      const cy = 0.5 + 0.5 * Math.sin(t * 0.48 + el.phase);
      el.mesh.position.set(el.x, THREE.MathUtils.lerp(el.minY, el.maxY, cy), -4.6);
    }
    for (let s = 0; s < this.empireSweepBeams.length; s++) {
      this.empireSweepBeams[s].rotation.z = (s === 0 ? 0.3 : -0.3) + Math.sin(t * 2.1 + s) * 0.25;
    }
    this.argSignGroup.rotation.y = Math.sin(t * 0.65) * 0.06;
    this.earthGlobe.rotation.y = t * 0.35;
    this.satelliteGroup.rotation.y = t * 0.65;

    const blimpAng = ((cycleT - this.blimpAnchorTime) / INTRO_CYCLE_SEC) * Math.PI * 2;
    this.blimpGroup.position.set(
      Math.sin(blimpAng) * 3.6,
      40.5 + Math.sin(t * 1.4) * 0.45,
      -640.0 - (1.0 - Math.cos(blimpAng)) * 4.5,
    );
    this.blimpGroup.rotation.y = Math.cos(blimpAng) * 0.08;
    this.blimpGroup.rotation.z = -Math.sin(blimpAng) * 0.03;
    for (let p = 0; p < this.blimpProps.length; p++) {
      this.blimpProps[p].rotation.x = t * 22.0;
    }

    // 8. Real Performers + Real Loaded Crowd GLBs (zero floating Lotty, zero fake mannequins)
    const liveDt = song.isSilence ? 0 : dt;
    if (this.stagePerformer) {
      this.stagePerformer.setPose(
        {
          clipKind: 'standingIdle',
          stripHorizontalRootMotion: true,
          torsoLeanDeg: 4 + beat * 4,
          headPitchDeg: Math.sin(t * 4.2) * 8,
          shoulderBounce: beat * 0.85,
          handReach: 0.45 + Math.sin(t * 3.1) * 0.25,
          breath: 0.35 + beat * 0.25,
        },
        liveDt,
      );
    }
    for (let i = 0; i < this.realCrowdSlots.length; i++) {
      const slot = this.realCrowdSlots[i];
      if (slot.mode === 'cheer') {
        slot.wrapper.position.y = slot.baseY + Math.max(0, Math.sin(t * 5.2 + slot.phase)) * (0.14 + beat * 0.14);
      } else if (slot.mode === 'walk') {
        slot.wrapper.position.y = slot.baseY + Math.abs(Math.sin(t * 6.0 + slot.phase)) * 0.05;
      } else if (slot.mode === 'court') {
        slot.wrapper.position.y = slot.baseY + Math.abs(Math.sin(t * 4.4 + slot.phase)) * 0.28;
      }
    }
    this.crowdSurfActor.position.set(
      Math.sin(t * 1.3) * 3.4,
      2.8 + Math.abs(Math.sin(t * 4.8)) * 0.32,
      -9.2 + Math.cos(t * 0.9) * 2.2,
    );
    this.crowdSurfActor.rotation.z = Math.sin(t * 2.2) * 0.18;

    // Lasers, confetti, basketball, lottydarko, director credit, VIP Baddie flash
    for (let b = 0; b < this.laserBeams.length; b++) {
      this.laserBeams[b].rotation.z = (b - 2.5) * 0.18 + Math.sin(t * 2.8 + b * 0.7) * 0.2;
    }
    if (this.confettiMesh) {
      for (let i = 0; i < this.confettiData.length; i++) {
        const c = this.confettiData[i];
        const cy = ((c.y0 + t * c.speed) % 12) + 0.5;
        this._tmpPos.set(c.x + Math.sin(t * 2.2 + c.ph) * 0.65, cy, c.z);
        this._tmpEuler.set(t * 3.1 + c.ph, t * 2.4, c.ph);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        this._tmpScale.setScalar(1);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.confettiMesh.setMatrixAt(i, this._tmpMat);
      }
      this.confettiMesh.instanceMatrix.needsUpdate = true;
    }

    this.instancedCrowd.update(t, beat);

    this.basketball.position.set(
      Math.sin(t * 2.2) * 2.1,
      1.35 + Math.abs(Math.sin(t * 4.4)) * 2.1,
      -760.0 + Math.cos(t * 1.9) * 3.2,
    );
    this.lottyPrism.position.y = 5.2 + Math.sin(t * 1.4) * 0.025;
    this.directorPrism.position.y = 5.2 + Math.sin(t * 1.3 + 0.8) * 0.025;
    this.writtenPrism.position.y = 5.2 + Math.sin(t * 1.35 + 1.6) * 0.025;

    const flashCycle = (t * 0.95) % 1.0;
    const flashBurst = Math.exp(-Math.pow((flashCycle - 0.18) / 0.06, 2));
    this.igPhoneFlash.intensity = 2.2 + flashBurst * 9.5;

    // 9. Ending Window -> Room Interior -> Back-Wall TV picture -> TV static dissolve
    if (this.endingTvShaderMat) {
      const staticMix = song.isSilence ? 1.0 : smoothstep(40.82, 41.62, cycleT);
      this.endingTvShaderMat.uniforms.uTime.value = t;
      this.endingTvShaderMat.uniforms.uStaticMix.value = staticMix;
      this.endingTvShaderMat.uniforms.uFreeze.value = song.isSilence || dt === 0 ? 1.0 : 0.0;
      if (this.tvPhosphorLight) {
        const flicker = song.isSilence ? 0 : Math.sin(t * 29.0) * 0.75;
        this.tvPhosphorLight.intensity = (10.5 - staticMix * 2.8) + flicker;
      }
    }

    const inDirtRack = camZ <= -18 && camZ >= -265;
    const rackMix = Math.sin(t * 1.7) * 0.5 + 0.5;
    const inEndingWindow = camZ <= -795;
    const focusDistance = inEndingWindow
      ? Math.max(1.2, Math.abs(-828.35 - camZ))
      : inDirtRack
        ? THREE.MathUtils.lerp(4.6, 12.2, rackMix)
        : camZ > -18
          ? 8.5
          : 15.0;
    const aperture = inEndingWindow
      ? 0.02
      : inDirtRack
        ? THREE.MathUtils.lerp(0.36, 0.50, Math.min(1, (1 - stuntTimeScale) * 1.4))
        : 0.06;

    return {
      cameraOverride: true,
      focusDistance,
      aperture,
      exposure: camZ < -824 ? 1.08 : 1.12,
      starburstBoost: 0,
    };
  }

  private buildRallyCar(
    bodyHex: number,
    chromeMat: THREE.Material,
    darkMat: THREE.Material,
    maxAniso: number,
    idx: number,
    dir: 1 | -1,
  ): RallyCarRig {
    const grp = new THREE.Group();
    const liveryTex = this.createRallyLiveryTexture(bodyHex, maxAniso);
    const bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: liveryTex, roughness: 0.22, metalness: 0.62 }),
    );
    const glassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({ color: 0x0c0e14, roughness: 0.08, metalness: 0.82, clearcoat: 1.0 }),
    );

    const variant = idx % 4;
    const chassis = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(variant === 2 ? 2.04 : 1.94, variant === 3 ? 0.62 : 0.7, variant === 1 ? 4.32 : 4.16)),
      bodyMat,
    );
    chassis.position.y = 0.52;
    const cabin = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.56, variant === 2 ? 0.48 : 0.56, variant === 3 ? 2.24 : 1.94)),
      glassMat,
    );
    cabin.position.set(0, 1.06, variant === 1 ? 0.22 : 0.12);
    const spoiler = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(variant === 1 ? 2.02 : 1.82, 0.09, 0.38)),
      chromeMat,
    );
    spoiler.position.set(0, variant === 1 ? 1.28 : 1.16, 1.86);
    const grille = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.22, 0.24, 0.1)), chromeMat);
    grille.position.set(0, 0.44, -2.1);
    const hoodScoop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.66, 0.12, 0.92)), darkMat);
    hoodScoop.position.set(0, 0.9, -1.16);
    const neonUnder = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(1.75, 3.85)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: bodyHex, transparent: true, opacity: 0.24, depthWrite: false })),
    );
    neonUnder.rotation.x = -Math.PI * 0.5;
    neonUnder.position.set(0, 0.04, 0);
    const plate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.42, 0.14, 0.05)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xe6dcc8 })),
    );
    plate.position.set(0, 0.44, 2.11);
    grp.add(chassis, cabin, spoiler, grille, hoodScoop, neonUnder, plate);

    const headMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffefd2 }));
    const tailMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xb80d1e }));
    const beamMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd0dce8,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const beamGeo = this.trackGeo(new THREE.PlaneGeometry(1.9, 8.2));
    beamGeo.rotateX(-Math.PI * 0.5);
    const roadGlow = new THREE.Mesh(beamGeo, beamMat);
    roadGlow.position.set(0, 0.06, -6.2);
    grp.add(roadGlow);

    const tailBar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.54, 0.1, 0.07)), tailMat);
    tailBar.position.set(0, 0.64, 2.1);
    grp.add(tailBar);

    for (const sx of [-0.72, 0.72]) {
      const hl = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.38, 0.15, 0.10)), headMat);
      hl.position.set(sx, 0.55, -2.10);
      const tl = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 0.15, 0.10)), tailMat);
      tl.position.set(sx, 0.62, 2.10);
      grp.add(hl, tl);
    }

    const wheels: THREE.Mesh[] = [];
    const wGeo = this.trackGeo(new THREE.CylinderGeometry(0.37, 0.37, 0.28, 12));
    wGeo.rotateZ(Math.PI * 0.5);
    const rimGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.30, 8));
    rimGeo.rotateZ(Math.PI * 0.5);
    for (const [wx, wz] of [[-0.98, -1.26], [0.98, -1.26], [-0.98, 1.26], [0.98, 1.26]] as const) {
      const w = new THREE.Mesh(wGeo, darkMat);
      w.position.set(wx, 0.37, wz);
      w.add(new THREE.Mesh(rimGeo, chromeMat));
      wheels.push(w);
      grp.add(w);
    }

    const sprayMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x7d8ea0, transparent: true, opacity: 0.44 }));
    const spray = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.18)), sprayMat, 12);

    const trailMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: dir > 0 ? 0xcedbe8 : 0xb80d1e,
        transparent: true,
        opacity: 0.40,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const trail = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.5, 5.2)), trailMat);
    trail.rotation.x = -Math.PI * 0.5;

    const laneChoices = dir > 0 ? [-9.6, -7.2, -5.0] : [-1.8, 2.2, 5.8, 9.2];
    const laneX = laneChoices[idx % laneChoices.length];

    return {
      group: grp,
      wheels,
      spray,
      trail,
      laneX,
      baseZ: -18 - idx * 17.5,
      speed: dir > 0 ? 15.5 + (idx % 3) * 2.2 : 18.4 + (idx % 4) * 1.45,
      phase: idx * 1.25,
      dir,
    };
  }

  private buildDirtbike(
    paintHex: number,
    chromeMat: THREE.Material,
    darkMat: THREE.Material,
    idx: number,
  ): DirtbikeRig {
    const grp = new THREE.Group();
    const procGroup = new THREE.Group();
    const glbMount = new THREE.Group();
    glbMount.visible = false;
    const riderGlbMount = new THREE.Group();
    riderGlbMount.position.set(0, 0.44, 0.12);
    riderGlbMount.visible = false;
    grp.add(procGroup, glbMount, riderGlbMount);

    const accentMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.26, metalness: 0.62 }),
    );

    // Sculpted PS2 motocross frame, side shrouds (bound to Gemini #24 motocross sheet), seat, mudguards, USD fork, twin exhaust
    const frame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.38, 0.48, 1.66)), darkMat);
    frame.position.set(0, 0.72, 0);
    const tankShroud = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.56, 0.36, 0.78)), this.dirtbikeMat);
    tankShroud.position.set(0, 0.92, -0.22);
    const sidePanel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.28, 0.74)), this.dirtbikeMat);
    sidePanel.position.set(0, 0.84, 0.42);
    const seat = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.86)), darkMat);
    seat.position.set(0, 1.02, 0.28);
    const frontFender = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.08, 0.72)), accentMat);
    frontFender.position.set(0, 0.94, -0.84);
    frontFender.rotation.x = -0.28;
    const rearFender = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.08, 0.66)), accentMat);
    rearFender.position.set(0, 0.98, 0.84);
    rearFender.rotation.x = 0.22;
    const numberPlate = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.36, 0.34, 0.08)), this.dirtbikeMat);
    numberPlate.position.set(0, 1.08, -0.72);
    numberPlate.rotation.x = 0.24;

    const fork = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.34, 1.02, 0.12)), chromeMat);
    fork.position.set(0, 0.82, -0.66);
    fork.rotation.x = 0.38;
    const bars = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.96, 0.07, 0.09)), chromeMat);
    bars.position.set(0, 1.24, -0.48);
    const exhaust = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.085, 0.95, 8)), chromeMat);
    exhaust.rotation.x = Math.PI * 0.46;
    exhaust.position.set(0.22, 0.62, 0.56);

    const head = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.26, 0.18, 0.09)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff3d4 })),
    );
    head.position.set(0, 1.0, -0.82);
    const tail = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.22, 0.12, 0.09)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xc80d1e })),
    );
    tail.position.set(0, 0.96, 0.94);

    const tireGeo = this.trackGeo(new THREE.TorusGeometry(0.38, 0.11, 8, 14));
    tireGeo.rotateY(Math.PI * 0.5);
    const hubGeo = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.18, 8));
    hubGeo.rotateZ(Math.PI * 0.5);
    const wheelF = new THREE.Mesh(tireGeo, darkMat);
    wheelF.position.set(0, 0.42, -0.84);
    wheelF.add(new THREE.Mesh(hubGeo, chromeMat));
    const wheelR = new THREE.Mesh(tireGeo, darkMat);
    wheelR.position.set(0, 0.42, 0.82);
    wheelR.add(new THREE.Mesh(hubGeo, chromeMat));

    procGroup.add(
      frame, tankShroud, sidePanel, seat, frontFender, rearFender,
      numberPlate, fork, bars, exhaust, head, tail, wheelF, wheelR,
    );

    const sprayMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x8c9aa8, transparent: true, opacity: 0.44 }));
    const spray = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.13, 0.13, 0.18)), sprayMat, 10);

    const dirtMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x8a643d, transparent: true, opacity: 0.72 }));
    const dirtSpecks = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.065, 0.065, 0.065)), dirtMat, 18);

    const trailMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: paintHex, transparent: true, opacity: 0.54, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    const trail = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.55, 5.2)), trailMat);
    trail.rotation.x = -Math.PI * 0.5;

    return {
      group: grp,
      procGroup,
      glbMount,
      riderGlbMount,
      wheelF,
      wheelR,
      spray,
      dirtSpecks,
      trail,
      laneX: (idx % 2 === 0 ? -2.0 : 2.2) + ((idx % 3) - 1) * 1.55,
      baseZ: -18 - idx * 23.0,
      speed: 18.4 + (idx % 4) * 1.55,
      phase: idx * 1.15,
      wheelAngle: 0,
    };
  }

  private buildMetroTrain(
    chromeMat: THREE.Material,
    darkMat: THREE.Material,
    steelGlowMat: THREE.Material,
    redGlowMat: THREE.Material,
    goldGlowMat: THREE.Material,
    variant: number,
    maxAniso = 1,
  ): MetroTrainRig {
    const tGrp = new THREE.Group();
    const wheels: THREE.Mesh[] = [];
    const trainTex = this.createSubwayTrainTexture(maxAniso);
    this.metroHullMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: trainTex,
        metalness: 0.78,
        roughness: 0.30,
      }),
    );
    this.metroSteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b4048,
        metalness: 0.86,
        roughness: 0.32,
      }),
    );
    this.metroGrimeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1a1c20,
        metalness: 0.52,
        roughness: 0.68,
      }),
    );
    const hullMat = this.metroHullMat;
    const accentMat = variant === 0 ? redGlowMat : steelGlowMat;
    const winMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffd996,
        emissive: new THREE.Color(0xffb858),
        emissiveIntensity: 0.92,
        roughness: 0.18,
      }),
    );
    const cabGlassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x090b10,
        roughness: 0.08,
        metalness: 0.8,
        clearcoat: 1.0,
      }),
    );
    const tailMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xc80d1e }));
    const headBeamMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffecc8 }));
    const wheelGeo = this.trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14));
    wheelGeo.rotateZ(Math.PI * 0.5);
    const wheelHubGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.44, 0.14));

    const carPositions = [-34.2, -22.8, -11.4, 0, 11.4, 22.8, 34.2];
    for (let c = 0; c < carPositions.length; c++) {
      const cz = carPositions[c];
      const car = new THREE.Group();
      car.position.z = cz;

      // Corrugated stainless steel body + lower grime skirt + steel roof + crimson stripe
      const body = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.88, 3.02, 10.6)), hullMat);
      body.position.y = 1.92;
      const skirt = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.74, 0.42, 10.2)), this.metroGrimeMat);
      skirt.position.y = 0.54;
      const roof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.58, 0.30, 10.3)), this.metroSteelMat);
      roof.position.y = 3.54;
      const stripe = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.94, 0.24, 10.5)), accentMat);
      stripe.position.y = 1.38;
      car.add(body, skirt, roof, stripe);

      // Rooftop HVAC compressor pods & pantograph frame
      for (const hz of [-2.8, 2.8]) {
        const hvac = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.75, 0.36, 2.2)), this.metroSteelMat);
        hvac.position.set(0, 3.84, hz);
        const ventGrill = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.35, 0.08, 1.8)), chromeMat);
        ventGrill.position.set(0, 4.04, hz);
        car.add(hvac, ventGrill);
      }

      // Door leaves + warm lit cabin windows + undercarriage bogie trucks
      for (const side of [-1, 1]) {
        for (const dz of [-2.4, 2.4]) {
          const door = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 2.25, 1.28)), this.metroSteelMat);
          door.position.set(side * 1.45, 1.84, dz);
          const doorWin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.85, 0.82)), winMat);
          doorWin.position.set(side * 1.46, 2.38, dz);
          car.add(door, doorWin);
        }
        for (const wz of [-4.05, 0, 4.05]) {
          const win = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.98, 1.65)), winMat);
          win.position.set(side * 1.46, 2.34, wz);
          car.add(win);
        }
        for (const bz of [-3.4, 3.4]) {
          const bogieSide = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 0.38, 1.7)), this.metroGrimeMat);
          bogieSide.position.set(side * 1.28, 0.42, bz);
          car.add(bogieSide);
          for (const ax of [-0.55, 0.55]) {
            const w = new THREE.Mesh(wheelGeo, chromeMat);
            w.position.set(side * 1.18, 0.36, bz + ax);
            const hub = new THREE.Mesh(wheelHubGeo, this.metroGrimeMat);
            w.add(hub);
            wheels.push(hub);
            car.add(w);
          }
        }
      }
      tGrp.add(car);
      if (c < carPositions.length - 1) {
        const bellows = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.34, 2.65, 0.88)), darkMat);
        bellows.position.set(0, 1.85, cz + 5.7);
        tGrp.add(bellows);
      }
    }

    // Sloped aerodynamic operator cab noses + twin headlights + crimson LED destination sign
    const fwdDir = variant === 0 ? 1 : -1;
    for (const endDir of [-1, 1] as const) {
      const noseZ = endDir * 39.8;
      const cab = new THREE.Group();
      cab.position.set(0, 0, noseZ);
      const cabLower = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.76, 1.2, 0.9)), darkMat);
      cabLower.position.set(0, 1.05, endDir * 0.25);
      const cabGlass = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.42, 1.35, 0.55)), cabGlassMat);
      cabGlass.position.set(0, 2.38, endDir * 0.14);
      cabGlass.rotation.x = endDir * 0.16;
      const destLed = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(1.78, 0.32, 0.12)),
        this.createProceduralMarqueeTexMat(endDir === fwdDir ? 'EXPRESS 13' : 'TERMINUS', maxAniso),
      );
      destLed.position.set(0, 3.24, endDir * 0.36);

      const isFront = endDir === fwdDir;
      const lampMat = isFront ? headBeamMat : tailMat;
      for (const lx of [-0.95, 0.95]) {
        const lamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 0.22, 0.14)), lampMat);
        lamp.position.set(lx, 1.26, endDir * 0.72);
        cab.add(lamp);
      }
      if (isFront) {
        const cone = new THREE.Mesh(
          this.trackGeo(new THREE.PlaneGeometry(3.2, 10.5)),
          this.trackMat(
            new THREE.MeshBasicMaterial({
              color: 0xffe4b8,
              transparent: true,
              opacity: 0.22,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            }),
          ),
        );
        cone.rotation.x = -Math.PI * 0.5;
        cone.position.set(0, 0.12, endDir * 5.8);
        cab.add(cone);
      }
      cab.add(cabLower, cabGlass, destLed);
      tGrp.add(cab);
    }

    const headLight = new THREE.PointLight(0xffe8c0, 14, 24);
    headLight.position.set(0, 1.8, fwdDir * 19.2);
    const cabinLight = new THREE.PointLight(0xa80b18, 8, 16);
    cabinLight.position.set(0, 2.6, 0);
    tGrp.add(headLight, cabinLight, goldGlowMat ? new THREE.Object3D() : new THREE.Object3D());

    return { group: tGrp, x: variant === 0 ? -4.1 : 4.1, z0: 0, speed: 19, wheels, headLight, cabinLight };
  }

  private createProceduralMarqueeTexMat(label: string, maxAniso: number): THREE.MeshBasicMaterial {
    const tex = this.createProceduralMarqueeTexture(label, '', maxAniso, true);
    return this.trackMat(new THREE.MeshBasicMaterial({ map: tex }));
  }

  private buildCityBus(
    _chromeMat: THREE.Material,
    darkMat: THREE.Material,
    steelGlowMat: THREE.Material,
    redGlowMat: THREE.Material,
    idx: number,
    dir: 1 | -1,
  ): CityBusRig {
    const grp = new THREE.Group();
    const busColor = idx % 2 === 0 ? 0x0c0e13 : 0x160a0d;
    const bodyMat = this.trackMat(new THREE.MeshStandardMaterial({ color: busColor, roughness: 0.34, metalness: 0.52 }));
    const winMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffcc88 }));
    const headMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffedd0 }));
    const tailMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xc80d1e }));

    const hull = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 2.85, 9.4)), bodyMat);
    hull.position.y = 1.85;
    const strip = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.66, 0.24, 9.2)), idx % 2 === 0 ? redGlowMat : steelGlowMat);
    strip.position.y = 1.2;
    const windshield = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.28, 1.15, 0.1)), winMat);
    windshield.position.set(0, 2.35, -4.72);
    grp.add(hull, strip, windshield);

    for (const side of [-1, 1]) {
      for (let wz = -3.0; wz <= 3.0; wz += 2.0) {
        const w = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 1.0, 1.45)), winMat);
        w.position.set(side * 1.32, 2.32, wz);
        grp.add(w);
      }
      const hl = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 0.22, 0.1)), headMat);
      hl.position.set(side * 0.85, 0.85, -4.72);
      const tl = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 0.22, 0.1)), tailMat);
      tl.position.set(side * 0.85, 0.85, 4.72);
      grp.add(hl, tl);
    }

    const wheels: THREE.Mesh[] = [];
    const wGeo = this.trackGeo(new THREE.CylinderGeometry(0.48, 0.48, 0.34, 12));
    wGeo.rotateZ(Math.PI * 0.5);
    for (const [wx, wz] of [[-1.22, -2.9], [1.22, -2.9], [-1.22, 2.9], [1.22, 2.9]] as const) {
      const w = new THREE.Mesh(wGeo, darkMat);
      w.position.set(wx, 0.48, wz);
      wheels.push(w);
      grp.add(w);
    }
    const laneChoices = dir > 0 ? [-9.6, -7.8] : [8.6, 10.0];
    return {
      group: grp,
      laneX: laneChoices[idx % laneChoices.length],
      baseZ: -40 - idx * 62,
      speed: 13.5 + (idx % 2) * 2.2,
      dir,
      wheels,
    };
  }

  private sampleRawSplineAtU(
    rawU: number,
    outPos: THREE.Vector3,
    outLook: THREE.Vector3,
  ): { mm: number; rollDeg: number; slowMo: number } {
    const cu = clamp01(rawU);
    const wps = this.beatSeq.waypoints;

    let idx = 0;
    for (let i = 0; i < wps.length - 1; i++) {
      if (cu >= wps[i].u && cu <= wps[i + 1].u) {
        idx = i;
        break;
      }
      if (cu > wps[i + 1].u) idx = i + 1;
    }
    const segIdx = Math.min(idx, wps.length - 2);
    const w0 = wps[Math.max(0, segIdx - 1)];
    const w1 = wps[segIdx];
    const w2 = wps[segIdx + 1];
    const w3 = wps[Math.min(wps.length - 1, segIdx + 2)];
    const span = Math.max(0.0001, w2.u - w1.u);
    const localU = clamp01((cu - w1.u) / span);
    const curveU = clamp01((segIdx + localU) / (wps.length - 1));

    this.posCurve.getPoint(curveU, outPos);
    this.lookCurve.getPoint(curveU, outLook);

    const t2 = localU * localU;
    const t3 = t2 * localU;
    const catmull = (p0: number, p1: number, p2: number, p3: number) =>
      0.5 *
      (2 * p1 +
        (-p0 + p2) * localU +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3);

    return {
      mm: THREE.MathUtils.clamp(catmull(w0.mm, w1.mm, w2.mm, w3.mm), 16, 36),
      rollDeg: catmull(w0.rollDeg, w1.rollDeg, w2.rollDeg, w3.rollDeg),
      slowMo: THREE.MathUtils.lerp(w1.slowMo ?? 0, w2.slowMo ?? 0, localU),
    };
  }

  private evaluateSmoothSplineCamera(cycleT: number, cam: THREE.PerspectiveCamera): void {
    const normT = clamp01(cycleT / INTRO_CYCLE_SEC);
    const fIdx = normT * CAM_LUT_STEPS;
    const i0 = Math.min(CAM_LUT_STEPS - 1, Math.floor(fIdx));
    const i1 = i0 + 1;
    const alpha = clamp01(fIdx - i0);

    const o0 = i0 * 3;
    const o1 = i1 * 3;
    this._pOut.set(
      THREE.MathUtils.lerp(this.camLutPos[o0], this.camLutPos[o1], alpha),
      THREE.MathUtils.lerp(this.camLutPos[o0 + 1], this.camLutPos[o1 + 1], alpha),
      THREE.MathUtils.lerp(this.camLutPos[o0 + 2], this.camLutPos[o1 + 2], alpha),
    );
    const dx = THREE.MathUtils.lerp(this.camLutDir[o0], this.camLutDir[o1], alpha);
    const dy = THREE.MathUtils.lerp(this.camLutDir[o0 + 1], this.camLutDir[o1 + 1], alpha);
    const dz = THREE.MathUtils.lerp(this.camLutDir[o0 + 2], this.camLutDir[o1 + 2], alpha);
    const dLen = Math.hypot(dx, dy, dz) || 1;
    this._lOut.set(
      this._pOut.x + (dx / dLen) * 18.0,
      this._pOut.y + (dy / dLen) * 18.0,
      this._pOut.z + (dz / dLen) * 18.0,
    );

    const smoothMm = THREE.MathUtils.lerp(this.camLutMm[i0], this.camLutMm[i1], alpha);
    const smoothRoll = THREE.MathUtils.lerp(this.camLutRoll[i0], this.camLutRoll[i1], alpha);

    cam.position.copy(this._pOut);
    cam.up.set(0, 1, 0);
    cam.lookAt(this._lOut);
    cam.rotateZ(THREE.MathUtils.degToRad(smoothRoll));

    const fov = focalMmToFovDeg(smoothMm);
    if (Math.abs(cam.fov - fov) > 0.002) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private buildHighDensityInstancedCrowd(): void {
    const specs: CrowdPersonSpec[] = [];
    const raceCrosswalks = [-46, -98, -150, -202, -504, -640];

    // 1. Packed multi-row spectators & walking pedestrians along both city avenues (front row = foreground GLB slot, back rows = permanent dense crowd)
    for (let z = -15; z >= -295; z -= 2.4) {
      if (raceCrosswalks.some((iz) => Math.abs(z - iz) < 4.6)) continue;
      for (const side of [-1, 1]) {
        // Row 1 behind barriers
        specs.push({
          x: side * (13.3 + ((Math.abs(z) * 13) % 7) * 0.08),
          y: 0.22,
          z,
          rotY: side > 0 ? -Math.PI * 0.44 : Math.PI * 0.44,
          mode: 'cheer',
          foreground: true,
        });
        // Row 2 mid sidewalk
        specs.push({
          x: side * (14.65 + ((Math.abs(z) * 17) % 5) * 0.14),
          y: 0.22,
          z: z - 0.9,
          rotY: side > 0 ? -Math.PI * 0.38 : Math.PI * 0.38,
          mode: Math.abs(Math.round(z)) % 4 === 0 ? 'walk' : 'cheer',
          walkSpan: 1.6,
          foreground: false,
        });
        // Row 3 storefront promenade
        if (Math.abs(Math.round(z)) % 2 === 0) {
          specs.push({
            x: side * (16.1 + ((Math.abs(z) * 7) % 5) * 0.16),
            y: 0.22,
            z: z + 0.6,
            rotY: side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
            mode: 'walk',
            walkSpan: 2.0,
            foreground: false,
          });
        }
      }
    }

    // Southern neon avenue crowd (`z = -540..-748`)
    const southCrosswalks = [-564, -640];
    for (let z = -540; z >= -746; z -= 4.4) {
      if (southCrosswalks.some((iz) => Math.abs(z - iz) < 4.8)) continue;
      for (const side of [-1, 1]) {
        specs.push({
          x: side * (13.6 + ((Math.abs(z) * 11) % 6) * 0.15),
          y: 0.22,
          z,
          rotY: side > 0 ? -Math.PI * 0.45 : Math.PI * 0.45,
          mode: 'cheer',
          foreground: Math.abs(Math.round(z)) % 2 === 0,
        });
        specs.push({
          x: side * (15.4 + ((Math.abs(z) * 5) % 4) * 0.2),
          y: 0.22,
          z: z - 1.4,
          rotY: side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
          mode: 'walk',
          walkSpan: 1.5,
          foreground: false,
        });
      }
    }

    // 2. Rooftop onlookers behind parapets (`z = -207..-243`)
    for (let i = 0; i < 24; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const isSecond = i >= 12;
      specs.push({
        x: (isSecond ? 1.8 : -3.2) + side * (4.7 + (i % 2) * 0.65),
        y: 21.8,
        z: -207 - (i % 12) * 1.45 - (isSecond ? 19 : 0),
        rotY: side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
        mode: 'cheer',
        foreground: i % 2 === 0,
      });
    }

    // 3. Subway boarding platform commuters (`z = -305..-338`)
    for (let i = 0; i < 36; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      specs.push({
        x: side * (6.65 + (i % 3) * 0.72),
        y: -7.85,
        z: -305.5 - Math.floor(i / 2) * 1.75,
        rotY: side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
        mode: i % 3 === 0 ? 'walk' : 'cheer',
        walkSpan: 1.1,
        foreground: i < 24,
      });
    }

    // 4. Underwater mall shoppers (`z = -475..-528`)
    for (let i = 0; i < 34; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      specs.push({
        x: side * (7.2 + (i % 3) * 0.95),
        y: -11.3,
        z: -475 - Math.floor(i / 2) * 3.0,
        rotY: side > 0 ? -0.35 : 0.35,
        mode: 'walk',
        walkSpan: 1.4,
        foreground: i < 22,
      });
    }

    // 5. Dense Live Concert Pit Crowd (180+ cheering fans packing front & back around the thrust catwalk at z=-668!)
    for (let row = 0; row < 12; row++) {
      const pz = -674.0 - row * 1.55;
      for (let col = 0; col < 15; col++) {
        const px = (col - 7) * 1.42 + (row % 2 === 0 ? 0.28 : -0.28);
        if (Math.abs(px) < 2.65 && pz > -680.6) continue; // keep thrust catwalk deck clear
        specs.push({
          x: px,
          y: 0.02,
          z: pz,
          rotY: Math.PI + Math.sin(row + col) * 0.22,
          mode: 'cheer',
          foreground: row < 7 && col % 2 === 0,
        });
      }
    }

    // 6. Courtside Players + Full 3-Tier Arena Bleacher Spectators (`z = -748..-772`)
    const courtPlayers: [number, number][] = [
      [-2.4, -754], [1.9, -756], [-0.4, -760], [2.9, -762], [-3.0, -765],
    ];
    courtPlayers.forEach(([px, pz], idx) => {
      specs.push({
        x: px,
        y: 0.04,
        z: pz,
        rotY: idx % 2 === 0 ? 0.45 : -0.45,
        mode: 'cheer',
        foreground: true,
      });
    });
    for (let tier = 0; tier < 3; tier++) {
      for (let s = 0; s < 14; s++) {
        for (const side of [-1, 1]) {
          specs.push({
            x: side * (13.6 + tier * 1.9),
            y: 0.95 + tier * 0.75,
            z: -771.5 + s * 1.75,
            rotY: side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5,
            mode: 'sit',
            foreground: tier < 2 && s % 2 === 0,
          });
        }
      }
    }

    this.crowdSpecsCount = specs.length;
    this.instancedCrowd.setCrowd(specs);
  }

  private createLedMarqueeSign(
    w: number,
    h: number,
    aspectMax = 3.8,
    effectMode = 0,
    seedVal = 0,
    initialTex?: THREE.Texture,
  ): MarqueeSlot {
    const mat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: initialTex ?? this.blankLedTex },
          uTime: { value: 0 },
          uBeat: { value: 0 },
          uMode: { value: effectMode },
          uSeed: { value: seedVal },
        },
        vertexShader: MARQUEE_VERT,
        fragmentShader: MARQUEE_FRAG,
        transparent: true,
        side: THREE.FrontSide,
      }),
    );
    this.marqueeShaderMats.push(mat);

    const backingMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x070406, metalness: 0.72, roughness: 0.36 }),
    );
    const face = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(w, h)), mat);
    const backing = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(w * 1.03, h * 1.04, 0.22)), backingMat);
    backing.position.z = -0.14;
    face.add(backing);
    return { mesh: face, mat, baseW: w, baseH: h, aspectMax };
  }

  private createBlankLedMatrixTexture(maxAniso: number): THREE.CanvasTexture {
    // Clean flat full-bleed near-black red-LED basketball scoreboard panel
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#070304';
    ctx.fillRect(0, 0, 512, 256);
    for (let y = 4; y < 256; y += 8) {
      for (let x = 4; x < 512; x += 8) {
        ctx.fillStyle = (x + y) % 16 === 0 ? 'rgba(255, 36, 20, 0.12)' : 'rgba(150, 14, 10, 0.08)';
        ctx.fillRect(x, y, 3, 3);
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createBlimpHullTexture(maxAniso: number): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const w = 512;
    const h = 512;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;

    const bcv = document.createElement('canvas');
    bcv.width = w;
    bcv.height = h;
    const bctx = bcv.getContext('2d')!;

    const hullGrad = ctx.createLinearGradient(0, 0, 0, h);
    hullGrad.addColorStop(0, '#1a1d24');
    hullGrad.addColorStop(0.28, '#13151b');
    hullGrad.addColorStop(0.55, '#0d0f14');
    hullGrad.addColorStop(0.85, '#08090d');
    hullGrad.addColorStop(1, '#040507');
    ctx.fillStyle = hullGrad;
    ctx.fillRect(0, 0, w, h);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, w, h);

    // Metallic longitudinal gores & circumferential rivet seams
    for (let x = 0; x < w; x += 32) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      ctx.fillRect(x, 0, 2, h);
      bctx.fillStyle = '#383838';
      bctx.fillRect(x, 0, 2, h);
      for (let y = 8; y < h; y += 16) {
        ctx.fillStyle = 'rgba(180, 195, 215, 0.22)';
        ctx.fillRect(x + 4, y, 2, 2);
        bctx.fillStyle = '#e0e0e0';
        bctx.fillRect(x + 4, y, 2, 2);
      }
    }
    for (let y = 0; y < h; y += 64) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fillRect(0, y, w, 2);
      bctx.fillStyle = '#505050';
      bctx.fillRect(0, y, w, 2);
    }

    // Dark crimson & muted brass airship racing stripes above and below scoreboard window
    ctx.fillStyle = '#9e0b18';
    ctx.fillRect(0, 152, w, 12);
    ctx.fillRect(0, 348, w, 12);
    ctx.fillStyle = '#8c6b2d';
    ctx.fillRect(0, 166, w, 4);
    ctx.fillRect(0, 342, w, 4);

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createStageDeckTexture(maxAniso: number): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = 512;
    bcv.height = 512;
    const bctx = bcv.getContext('2d')!;

    ctx.fillStyle = '#09090c';
    ctx.fillRect(0, 0, 512, 512);
    bctx.fillStyle = '#707070';
    bctx.fillRect(0, 0, 512, 512);

    // Anodized steel deck plates + bolt fasteners + diamond-plate grip texture
    for (let y = 0; y < 512; y += 64) {
      for (let x = 0; x < 512; x += 64) {
        ctx.fillStyle = (x + y) % 128 === 0 ? '#111218' : '#0b0c10';
        ctx.fillRect(x + 2, y + 2, 60, 60);
        ctx.strokeStyle = 'rgba(140, 155, 175, 0.14)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 2, y + 2, 60, 60);
        bctx.strokeStyle = '#303030';
        bctx.lineWidth = 2;
        bctx.strokeRect(x + 2, y + 2, 60, 60);

        bctx.fillStyle = '#d4d4d4';
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        for (let ty = 12; ty < 56; ty += 14) {
          for (let tx = 12; tx < 56; tx += 14) {
            ctx.fillRect(x + tx, y + ty, 6, 2);
            bctx.fillRect(x + tx, y + ty, 6, 2);
          }
        }
      }
      ctx.fillStyle = y % 128 === 0 ? 'rgba(168, 11, 24, 0.28)' : 'rgba(216, 136, 42, 0.16)';
      ctx.fillRect(0, y + 60, 512, 3);
    }

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(4, 2);
    map.anisotropy = maxAniso;

    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(4, 2);
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createEmpireBillboardTexture(maxAniso: number): THREE.CanvasTexture {
    // Clean high-contrast noir obsidian & blood-red crest standby frame when video is unloaded
    const w = 1024;
    const h = 512;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;

    const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, w * 0.56);
    bg.addColorStop(0, '#2a0509');
    bg.addColorStop(0.55, '#120305');
    bg.addColorStop(1, '#040203');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(200, 18, 28, 0.09)';
    for (let y = 16; y < h - 16; y += 16) {
      ctx.fillRect(24, y, w - 48, 3);
    }

    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.strokeStyle = '#c80d1e';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(0, -110);
    ctx.lineTo(140, 0);
    ctx.lineTo(0, 110);
    ctx.lineTo(-140, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(216, 136, 42, 0.72)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -76);
    ctx.lineTo(96, 0);
    ctx.lineTo(0, 76);
    ctx.lineTo(-96, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = '#c80d1e';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = 'rgba(216,136,42,0.52)';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, w - 72, h - 72);

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createGifCrowdAtlasTexture(variant: number, maxAniso: number): THREE.CanvasTexture {
    const fw = 128;
    const fh = 128;
    const cv = document.createElement('canvas');
    cv.width = fw * 4;
    cv.height = fh;
    const ctx = cv.getContext('2d')!;

    const palettes = [
      ['#090406', '#c81222', '#d8882a'],
      ['#07090d', '#9e0b18', '#687c92'],
      ['#0c0405', '#b80d1e', '#d4d8e0'],
    ];
    const [bgC, c1, c2] = palettes[variant % palettes.length];

    for (let f = 0; f < 4; f++) {
      const ox = f * fw;
      ctx.fillStyle = bgC;
      ctx.fillRect(ox, 0, fw, fh);
      ctx.strokeStyle = c1;
      ctx.lineWidth = 3;
      ctx.strokeRect(ox + 2, 2, fw - 4, fh - 4);

      if (variant < 2) {
        for (let b = 0; b < 8; b++) {
          const x = ox + 12 + b * 14;
          const h = 30 + ((Math.sin(f * 1.6 + b * 0.9) * 0.5 + 0.5) * 66);
          ctx.fillStyle = b % 2 === 0 ? c1 : c2;
          ctx.fillRect(x, fh - 14 - h, 9, h);
        }
      } else {
        for (let b = 0; b < 10; b++) {
          const bh = 24 + ((Math.sin(b * 1.3 + f * 1.6) * 0.5 + 0.5) * 78);
          ctx.fillStyle = b % 2 === 0 ? c1 : c2;
          ctx.fillRect(ox + 10 + b * 11, fh - 12 - bh, 8, bh);
        }
      }
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createMonarchWingTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 512);

    const drawWingHalf = (y0: number, y1: number, hue1: string, hue2: string) => {
      const grad = ctx.createRadialGradient(480, (y0 + y1) * 0.5, 24, 240, (y0 + y1) * 0.5, 420);
      grad.addColorStop(0, '#d8882a');
      grad.addColorStop(0.45, hue1);
      grad.addColorStop(0.82, hue2);
      grad.addColorStop(1, '#080305');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(504, (y0 + y1) * 0.5);
      ctx.quadraticCurveTo(220, y0, 36, y0 + 48);
      ctx.quadraticCurveTo(18, (y0 + y1) * 0.5, 72, y1 - 24);
      ctx.quadraticCurveTo(260, y1, 504, (y0 + y1) * 0.5);
      ctx.fill();

      ctx.strokeStyle = '#090305';
      ctx.lineWidth = 7;
      for (let v = 0; v < 6; v++) {
        ctx.beginPath();
        ctx.moveTo(496, (y0 + y1) * 0.5);
        ctx.lineTo(68 + v * 28, y0 + 40 + v * ((y1 - y0 - 70) / 5));
        ctx.stroke();
      }
    };
    drawWingHalf(24, 290, '#c81222', '#4c050c');
    drawWingHalf(260, 488, '#a80b18', '#22060a');

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createSubwayTileTexture(maxAniso: number): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = 512;
    bcv.height = 512;
    const bctx = bcv.getContext('2d')!;

    ctx.fillStyle = '#0a0b0e';
    ctx.fillRect(0, 0, 512, 512);
    bctx.fillStyle = '#303030';
    bctx.fillRect(0, 0, 512, 512);

    const rand = seededRand(312);
    for (let y = 0; y < 512; y += 32) {
      const off = (y / 32) % 2 === 0 ? 0 : 32;
      for (let x = -32; x < 512; x += 64) {
        const shade = Math.floor(rand() * 14);
        ctx.fillStyle = y > 320 ? `rgb(${22 + shade}, ${24 + shade}, ${28 + shade})` : `rgb(${30 + shade}, ${32 + shade}, ${36 + shade})`;
        ctx.fillRect(x + off + 2, y + 2, 60, 28);
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(x + off + 3, y + 3, 58, 3);
        bctx.fillStyle = '#c8c8c8';
        bctx.fillRect(x + off + 2, y + 2, 60, 28);
      }
    }
    ctx.fillStyle = '#9e0b18';
    ctx.fillRect(0, 192, 512, 16);
    ctx.fillStyle = '#5c6e80';
    ctx.fillRect(0, 212, 512, 6);

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(8, 2);
    map.anisotropy = maxAniso;

    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(8, 2);
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createMallCausticFloorTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#092448';
    ctx.fillRect(0, 0, 512, 512);
    // Terrazzo grid tiles + metallic inlay seams
    for (let y = 0; y < 512; y += 64) {
      for (let x = 0; x < 512; x += 64) {
        ctx.fillStyle = ((x + y) / 64) % 2 === 0 ? 'rgba(20, 68, 118, 0.45)' : 'rgba(12, 46, 92, 0.45)';
        ctx.fillRect(x + 2, y + 2, 60, 60);
      }
    }
    const rand = seededRand(441);
    for (let i = 0; i < 140; i++) {
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(92,242,255,0.28)' : i % 2 === 0 ? 'rgba(200,24,38,0.22)' : 'rgba(160,255,255,0.16)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(rand() * 512, rand() * 512, 14 + rand() * 46, 0, Math.PI * 2);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 8);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createBuildingFacadeTexture(
    kind: number,
    maxAniso: number,
  ): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const w = 512;
    const h = 1024;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = w;
    bcv.height = h;
    const bctx = bcv.getContext('2d')!;
    const rand = seededRand(500 + kind * 97);

    const bases = ['#14161c', '#101218', '#171416'];
    ctx.fillStyle = bases[kind % bases.length];
    ctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#a0a0a0';
    bctx.fillRect(0, 0, w, h);

    // Brick / precast masonry courses + vertical stone pilasters
    for (let y = 0; y < h; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, y, w, 13);
      bctx.fillStyle = '#686868';
      bctx.fillRect(0, y + 13, w, 3);
    }
    for (const px of [0, 124, 250, 376, 496]) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(px, 0, 14, h);
      bctx.fillStyle = '#dcdcdc';
      bctx.fillRect(px, 0, 14, h);
    }

    const winPalette = ['#ffd578', '#c81c28', '#8a9fb5', '#76a4bf', '#0e1015', '#ffe9b2'];
    for (let r = 0; r < 10; r++) {
      // Floor cornice / spandrel ledge
      const floorY = 24 + r * 96;
      ctx.fillStyle = 'rgba(8, 9, 12, 0.45)';
      ctx.fillRect(0, floorY + 80, w, 8);
      bctx.fillStyle = '#e8e8e8';
      bctx.fillRect(0, floorY + 80, w, 6);

      for (let c = 0; c < 4; c++) {
        const wx = 28 + c * 124;
        const wy = floorY + 8;
        const wcol = winPalette[Math.floor(rand() * winPalette.length)];
        // Outer recessed sill + lintel
        ctx.fillStyle = '#06070a';
        ctx.fillRect(wx - 6, wy - 6, 84, 72);
        bctx.fillStyle = '#383838';
        bctx.fillRect(wx - 4, wy - 4, 80, 68);
        // Window glass
        ctx.fillStyle = wcol;
        ctx.fillRect(wx, wy, 72, 60);
        // Venetian blinds or curtains inside lit rooms
        if (wcol !== '#0e1015') {
          ctx.fillStyle = 'rgba(12, 13, 18, 0.35)';
          const blindRows = 2 + Math.floor(rand() * 4);
          for (let bl = 0; bl < blindRows; bl++) {
            ctx.fillRect(wx, wy + bl * 7, 72, 3);
          }
          if (rand() > 0.4) {
            ctx.fillStyle = 'rgba(10, 11, 16, 0.52)';
            ctx.fillRect(wx, wy, 24, 60);
          }
        }
        // Center mullion bar + AC louver box below occasional windows
        ctx.fillStyle = '#07080b';
        ctx.fillRect(wx + 34, wy, 4, 60);
        ctx.fillRect(wx, wy + 28, 72, 3);
        if (rand() > 0.7) {
          ctx.fillStyle = '#252930';
          ctx.fillRect(wx + 42, wy + 44, 24, 15);
          bctx.fillStyle = '#e0e0e0';
          bctx.fillRect(wx + 42, wy + 44, 24, 15);
        }
        // Dark rainwater drip stains under window sills
        const stainH = 14 + Math.floor(rand() * 26);
        const sg = ctx.createLinearGradient(0, wy + 60, 0, wy + 60 + stainH);
        sg.addColorStop(0, 'rgba(3, 4, 6, 0.56)');
        sg.addColorStop(1, 'rgba(3, 4, 6, 0.0)');
        ctx.fillStyle = sg;
        ctx.fillRect(wx - 2, wy + 60, 76, stainH);
      }
    }

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createWetStreetTexture(
    maxAniso: number,
  ): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
    const size = 1024;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;

    const bcv = document.createElement('canvas');
    bcv.width = size;
    bcv.height = size;
    const bctx = bcv.getContext('2d')!;

    const rcv = document.createElement('canvas');
    rcv.width = size;
    rcv.height = size;
    const rctx = rcv.getContext('2d')!;

    ctx.fillStyle = '#07080b';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#a4a4a4';
    rctx.fillRect(0, 0, size, size);

    const rand = seededRand(812);
    // Fine asphalt mineral aggregate speckles
    for (let i = 0; i < 8200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const bright = rand() > 0.5;
      ctx.fillStyle = bright ? 'rgba(170,180,192,0.06)' : 'rgba(2,3,5,0.22)';
      ctx.fillRect(x, y, 2, 2);
      bctx.fillStyle = bright ? '#a4a4a4' : '#5a5a5a';
      bctx.fillRect(x, y, 2, 2);
    }

    // Photorealistic tar-sealed asphalt cracks
    ctx.strokeStyle = 'rgba(2, 2, 3, 0.72)';
    bctx.strokeStyle = '#383838';
    for (let cr = 0; cr < 14; cr++) {
      let cx = rand() * size;
      let cy = rand() * size;
      ctx.lineWidth = 2;
      bctx.lineWidth = 2.5;
      ctx.beginPath();
      bctx.beginPath();
      ctx.moveTo(cx, cy);
      bctx.moveTo(cx, cy);
      for (let st = 0; st < 7; st++) {
        cx += (rand() - 0.5) * 46;
        cy += 18 + rand() * 32;
        ctx.lineTo(cx, cy);
        bctx.lineTo(cx, cy);
      }
      ctx.stroke();
      bctx.stroke();
    }

    // Dual worn tire track polish bands per traffic lane
    for (const laneX of [130, 380, 644, 894]) {
      for (const tireOff of [-36, 36]) {
        ctx.fillStyle = 'rgba(10, 12, 16, 0.48)';
        ctx.fillRect(laneX + tireOff - 14, 0, 28, size);
        rctx.fillStyle = '#404040';
        rctx.fillRect(laneX + tireOff - 14, 0, 28, size);
      }
    }

    // Glossy rain puddles reflecting silver sky & crimson streetlights + razor-smooth mirror roughness masks
    for (let i = 0; i < 125; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const rx = 24 + rand() * 78;
      const ry = 10 + rand() * 28;
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(92,134,168,0.12)' : i % 2 === 0 ? 'rgba(196,24,38,0.13)' : 'rgba(120,132,148,0.12)';
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      rctx.fillStyle = '#0c0c0c';
      rctx.beginPath();
      rctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      rctx.fill();
    }

    // Manhole covers & gutter storm grates
    for (const my of [180, 690]) {
      ctx.fillStyle = '#1e2126';
      ctx.beginPath();
      ctx.arc(330, my, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0e1014';
      ctx.lineWidth = 3;
      ctx.stroke();
      bctx.fillStyle = '#b4b4b4';
      bctx.beginPath();
      bctx.arc(330, my, 24, 0, Math.PI * 2);
      bctx.fill();

      for (const gx of [46, size - 78]) {
        ctx.fillStyle = '#16181d';
        ctx.fillRect(gx, my - 22, 32, 44);
        ctx.fillStyle = '#060709';
        for (let sl = 0; sl < 5; sl++) {
          ctx.fillRect(gx + 4, my - 18 + sl * 8, 24, 4);
        }
        bctx.fillStyle = '#383838';
        bctx.fillRect(gx, my - 22, 32, 44);
      }
    }

    // Double amber center divider + reflective raised road studs
    ctx.fillStyle = '#d89a34';
    ctx.fillRect(496, 0, 11, size);
    ctx.fillRect(517, 0, 11, size);
    for (let y = 32; y < size; y += 128) {
      ctx.fillStyle = '#ffe5a0';
      ctx.fillRect(508, y, 8, 8);
      bctx.fillStyle = '#f0f0f0';
      bctx.fillRect(508, y, 8, 8);
    }

    // Dashed white lane dividers
    ctx.fillStyle = 'rgba(218,226,236,0.72)';
    for (const lx of [252, 768]) {
      for (let y = 24; y < size; y += 128) {
        ctx.fillRect(lx, y, 10, 66);
      }
    }
    // Crimson shoulder lines
    ctx.fillStyle = 'rgba(186,20,34,0.64)';
    ctx.fillRect(26, 0, 9, size);
    ctx.fillRect(size - 35, 0, 9, size);

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(1, 24);
    map.anisotropy = maxAniso;

    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(1, 24);
    bumpMap.anisotropy = maxAniso;

    const roughnessMap = new THREE.CanvasTexture(rcv);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.repeat.set(1, 24);
    roughnessMap.anisotropy = maxAniso;

    this.disposableTexs.push(map, bumpMap, roughnessMap);
    return { map, bumpMap, roughnessMap };
  }

  private createSidewalkConcreteTexture(maxAniso: number): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const size = 512;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = size;
    bcv.height = size;
    const bctx = bcv.getContext('2d')!;

    ctx.fillStyle = '#181a1f';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#909090';
    bctx.fillRect(0, 0, size, size);

    const rand = seededRand(615);
    for (let y = 0; y < size; y += 128) {
      for (let x = 0; x < size; x += 128) {
        const delta = Math.floor((rand() - 0.5) * 14);
        ctx.fillStyle = `rgb(${28 + delta}, ${30 + delta}, ${34 + delta})`;
        ctx.fillRect(x + 3, y + 3, 122, 122);
      }
    }
    for (let i = 0; i < 2400; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(gx, gy, 2, 2);
      bctx.fillStyle = i % 2 === 0 ? '#a8a8a8' : '#707070';
      bctx.fillRect(gx, gy, 2, 2);
    }

    ctx.strokeStyle = 'rgba(8,9,12,0.82)';
    ctx.lineWidth = 4;
    bctx.strokeStyle = '#262626';
    bctx.lineWidth = 5;
    for (let k = 0; k < size; k += 128) {
      ctx.beginPath();
      ctx.moveTo(0, k);
      ctx.lineTo(size, k);
      ctx.moveTo(k, 0);
      ctx.lineTo(k, size);
      ctx.stroke();

      bctx.beginPath();
      bctx.moveTo(0, k);
      bctx.lineTo(size, k);
      bctx.moveTo(k, 0);
      bctx.lineTo(k, size);
      bctx.stroke();
    }

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(2, 48);
    map.anisotropy = maxAniso;

    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(2, 48);
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createStairMetalTexture(maxAniso: number): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = 512;
    bcv.height = 512;
    const bctx = bcv.getContext('2d')!;

    ctx.fillStyle = '#181a1f';
    ctx.fillRect(0, 0, 512, 512);
    bctx.fillStyle = '#707070';
    bctx.fillRect(0, 0, 512, 512);

    for (let y = 0; y < 512; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? '#2b2f38' : '#1f2229';
      ctx.fillRect(0, y, 512, 6);
      bctx.fillStyle = '#d4d4d4';
      bctx.fillRect(0, y, 512, 5);
    }
    for (let x = 0; x < 512; x += 64) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x, 0, 3, 512);
    }

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createRallyLiveryTexture(accentHex: number, maxAniso: number): THREE.CanvasTexture {
    const size = 512;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;
    const acc = '#' + accentHex.toString(16).padStart(6, '0');

    const baseGrad = ctx.createLinearGradient(0, 0, size, size);
    baseGrad.addColorStop(0, '#0e1015');
    baseGrad.addColorStop(0.5, '#181b22');
    baseGrad.addColorStop(1, '#090a0e');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, size, size);

    // Dual racing stripes + crisp metallic highlight bevels + carbon intake vents
    ctx.fillStyle = acc;
    ctx.fillRect(0, 140, size, 108);
    ctx.fillStyle = '#d8dee8';
    ctx.fillRect(0, 252, size, 24);
    ctx.fillStyle = acc;
    ctx.fillRect(0, 282, size, 18);

    // Carbon-fiber diagonal weave strip
    ctx.fillStyle = 'rgba(8, 9, 12, 0.55)';
    ctx.fillRect(0, 350, size, 68);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (let x = 0; x < size; x += 12) {
      ctx.fillRect(x, 354, 6, 60);
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createEarthNightTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;
    const ocean = ctx.createLinearGradient(0, 0, 0, 256);
    ocean.addColorStop(0, '#0e1d36');
    ocean.addColorStop(0.5, '#091428');
    ocean.addColorStop(1, '#0c182e');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, 512, 256);

    ctx.fillStyle = '#181418';
    const blobs: [number, number, number, number][] = [
      [110, 95, 58, 42], [140, 165, 34, 48], [265, 86, 52, 34],
      [285, 145, 42, 46], [375, 98, 72, 44], [415, 178, 34, 24],
    ];
    for (const [cx, cy, rx, ry] of blobs) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    const rand = seededRand(990);
    for (let i = 0; i < 420; i++) {
      const b = blobs[i % blobs.length];
      const gx = b[0] + (rand() - 0.5) * b[2] * 1.4;
      const gy = b[1] + (rand() - 0.5) * b[3] * 1.4;
      ctx.fillStyle = i % 3 === 0 ? '#ffd86b' : i % 2 === 0 ? '#d82834' : '#96c4df';
      ctx.fillRect(gx, gy, 3, 3);
    }
    ctx.fillStyle = 'rgba(200, 214, 232, 0.22)';
    ctx.fillRect(0, 0, 512, 18);
    ctx.fillRect(0, 238, 512, 18);

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createCloudPuffTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
    g.addColorStop(0, 'rgba(92, 98, 112, 0.72)');
    g.addColorStop(0.55, 'rgba(42, 46, 56, 0.42)');
    g.addColorStop(1, 'rgba(12, 14, 18, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createCourtHardwoodTexture(maxAniso: number): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
    const size = 1024;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = size;
    bcv.height = size;
    const bctx = bcv.getContext('2d')!;

    ctx.fillStyle = '#181412';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#a0a0a0';
    bctx.fillRect(0, 0, size, size);

    const rand = seededRand(904);
    const plankH = 16;
    for (let y = 0; y < size; y += plankH) {
      let x = -Math.floor(rand() * 90);
      while (x < size) {
        const len = 96 + Math.floor(rand() * 140);
        const shade = Math.floor((rand() - 0.5) * 20);
        ctx.fillStyle = `rgb(${44 + shade}, ${32 + Math.floor(shade * 0.7)}, ${26 + Math.floor(shade * 0.5)})`;
        ctx.fillRect(x + 1, y + 1, len - 2, plankH - 2);
        // Subtle wood grain line
        ctx.fillStyle = 'rgba(216, 168, 108, 0.12)';
        ctx.fillRect(x + 4, y + 4, len - 8, 2);
        bctx.fillStyle = '#505050';
        bctx.fillRect(x, y, 2, plankH);
        x += len;
      }
      bctx.fillStyle = '#484848';
      bctx.fillRect(0, y, size, 1);
    }

    // Court boundary, center circle, key boxes & three-point arcs
    ctx.strokeStyle = '#c81422';
    ctx.lineWidth = 10;
    ctx.strokeRect(56, 56, 912, 912);
    ctx.beginPath();
    ctx.moveTo(56, 512);
    ctx.lineTo(968, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(512, 512, 130, 0, Math.PI * 2);
    ctx.stroke();

    // Free-throw lanes
    ctx.fillStyle = 'rgba(168, 11, 24, 0.24)';
    ctx.fillRect(392, 56, 240, 220);
    ctx.fillRect(392, 748, 240, 220);

    ctx.strokeStyle = '#d8882a';
    ctx.lineWidth = 8;
    ctx.strokeRect(392, 56, 240, 220);
    ctx.strokeRect(392, 748, 240, 220);
    ctx.beginPath();
    ctx.arc(512, 110, 260, 0.15, Math.PI - 0.15);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(512, 914, 260, Math.PI + 0.15, Math.PI * 2 - 0.15);
    ctx.stroke();

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createTiledBuildingMesh(
    w: number,
    h: number,
    d: number,
    sideMat: THREE.Material,
    roofMat: THREE.Material,
    name: string,
  ): THREE.Mesh {
    const geo = this.trackGeo(new THREE.BoxGeometry(w, h, d));
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;

    const uTileW = Math.max(0.5, w / 9.0);
    const uTileD = Math.max(0.5, d / 9.0);
    const vTileH = Math.max(0.5, h / 18.0);

    for (let i = 0; i < pos.count; i++) {
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      if (Math.abs(ny) > 0.5) continue;
      const py = (pos.getY(i) + h * 0.5) / h;
      const vCoord = py * vTileH;
      let uCoord = 0;
      if (nx > 0.5) uCoord = ((d * 0.5 - pos.getZ(i)) / d) * uTileD;
      else if (nx < -0.5) uCoord = ((pos.getZ(i) + d * 0.5) / d) * uTileD;
      else if (nz > 0.5) uCoord = ((pos.getX(i) + w * 0.5) / w) * uTileW;
      else uCoord = ((w * 0.5 - pos.getX(i)) / w) * uTileW;
      uv.setXY(i, uCoord, vCoord);
    }
    uv.needsUpdate = true;

    // Assign vertical side groups to material 0 (sideMat) and top/bottom caps to material 1 (roofMat)
    if (geo.groups.length >= 6) {
      geo.groups[0].materialIndex = 0;
      geo.groups[1].materialIndex = 0;
      geo.groups[2].materialIndex = 1;
      geo.groups[3].materialIndex = 1;
      geo.groups[4].materialIndex = 0;
      geo.groups[5].materialIndex = 0;
    }

    const mesh = new THREE.Mesh(geo, [sideMat, roofMat]);
    mesh.name = name;
    mesh.userData = { checkerRole: 'building', hasWindows: true, isRoofCapped: true };
    return mesh;
  }

  private createProceduralMarqueeTexture(
    title: string,
    subtitle: string,
    maxAniso: number,
    singleLine = false,
  ): THREE.CanvasTexture {
    const w = 1024;
    const h = 256;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;

    ctx.fillStyle = '#060102';
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ff2214';
    if (singleLine || !subtitle) {
      ctx.font = 'bold 88px "IBM Plex Mono", monospace';
      ctx.fillText(title, w * 0.5, h * 0.5, w - 64);
    } else {
      ctx.font = 'bold 74px "IBM Plex Mono", monospace';
      ctx.fillText(title, w * 0.5, h * 0.34, w - 64);
      ctx.fillStyle = '#ff5430';
      ctx.font = 'bold 52px "IBM Plex Mono", monospace';
      ctx.fillText(subtitle, w * 0.5, h * 0.72, w - 64);
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createBlimpScoreboardTextTexture(maxAniso: number): THREE.CanvasTexture {
    return this.createProceduralMarqueeTexture(
      'HOLLYWOOD SUNSHINE   *   RAINDROPS IN THE NIGHT   *',
      '',
      maxAniso,
      true,
    );
  }

  private createEmpireTowerTexture(maxAniso: number): {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
    emissiveMap: THREE.CanvasTexture;
  } {
    const w = 512;
    const h = 1024;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = w;
    bcv.height = h;
    const bctx = bcv.getContext('2d')!;
    const ecv = document.createElement('canvas');
    ecv.width = w;
    ecv.height = h;
    const ectx = ecv.getContext('2d')!;

    ctx.fillStyle = '#0a0b10';
    ctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#909090';
    bctx.fillRect(0, 0, w, h);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, w, h);

    const rand = seededRand(2401);
    const cols = 12;
    const rows = 32;
    const cw = w / cols;
    const ch = h / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw + 4;
        const y = r * ch + 4;
        const ww = cw - 8;
        const wh = ch - 8;
        bctx.fillStyle = '#404040';
        bctx.fillRect(x, y, ww, wh);
        const lit = rand();
        if (lit > 0.62) {
          const col = lit > 0.9 ? '#ff3a2a' : lit > 0.78 ? '#ffd890' : '#96a8c0';
          ctx.fillStyle = col;
          ctx.fillRect(x, y, ww, wh);
          ectx.fillStyle = col;
          ectx.fillRect(x, y, ww, wh);
        } else {
          ctx.fillStyle = '#12151e';
          ctx.fillRect(x, y, ww, wh);
        }
      }
    }

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.anisotropy = maxAniso;
    const emissiveMap = new THREE.CanvasTexture(ecv);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    emissiveMap.wrapS = THREE.RepeatWrapping;
    emissiveMap.wrapT = THREE.RepeatWrapping;
    emissiveMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap, emissiveMap);
    return { map, bumpMap, emissiveMap };
  }

  private createSubwayTrainTexture(maxAniso: number): THREE.CanvasTexture {
    const size = 512;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;

    ctx.fillStyle = '#6c737d';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.22)';
      ctx.fillRect(0, y, size, 6);
    }
    ctx.fillStyle = '#9e0b18';
    ctx.fillRect(0, 224, size, 32);

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private syncEmpireBillboardAspect(): void {
    if (!this.empireFaceMesh || !this.empireFaceMat) return;
    const tex = this.empireFaceMat.map;
    const img = tex?.image as
      | {
          naturalWidth?: number;
          naturalHeight?: number;
          videoWidth?: number;
          videoHeight?: number;
          width?: number;
          height?: number;
        }
      | undefined;
    if (!img) return;
    const iw = img.naturalWidth || img.videoWidth || img.width || 0;
    const ih = img.naturalHeight || img.videoHeight || img.height || 0;
    if (iw <= 0 || ih <= 0) return;
    const nativeAspect = iw / ih;
    const baseW = 15.2;
    const baseH = 8.2;
    const targetW = THREE.MathUtils.clamp(baseH * nativeAspect, baseH * 1.1, baseH * 2.4);
    this.empireFaceMesh.scale.set(targetW / baseW, 1, 1);
  }

  private createDarkBrickWallTexture(maxAniso: number): {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
  } {
    const w = 512;
    const h = 512;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = w;
    bcv.height = h;
    const bctx = bcv.getContext('2d')!;

    ctx.fillStyle = '#120f10';
    ctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#404040';
    bctx.fillRect(0, 0, w, h);

    const rand = seededRand(8160);
    const brickH = 16;
    const brickW = 48;
    for (let row = 0; row < h / brickH; row++) {
      const y = row * brickH;
      const offset = (row % 2) * (brickW * 0.5);
      for (let x = -brickW; x < w + brickW; x += brickW) {
        const bx = x + offset;
        const v = Math.floor((rand() - 0.5) * 18);
        const r = Math.max(12, 34 + v);
        const g = Math.max(10, 24 + Math.floor(v * 0.7));
        const b = Math.max(10, 23 + Math.floor(v * 0.6));
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fillRect(bx + 2, y + 2, brickW - 3, brickH - 3);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.fillRect(bx + 2, y + 2, brickW - 3, 2);
        bctx.fillStyle = `rgb(${156 + v * 2}, ${156 + v * 2}, ${156 + v * 2})`;
        bctx.fillRect(bx + 2, y + 2, brickW - 3, brickH - 3);
      }
    }
    // Vertical rainwater soot drips down wet exterior masonry
    for (let i = 0; i < 36; i++) {
      const sx = rand() * w;
      const sw = 4 + rand() * 14;
      const sh = 60 + rand() * 180;
      const sy = rand() * (h - sh);
      const sg = ctx.createLinearGradient(0, sy, 0, sy + sh);
      sg.addColorStop(0, 'rgba(4, 4, 5, 0.52)');
      sg.addColorStop(1, 'rgba(4, 4, 5, 0.0)');
      ctx.fillStyle = sg;
      ctx.fillRect(sx, sy, sw, sh);
    }

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createGrimyApartmentWallTexture(maxAniso: number): {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
  } {
    const w = 512;
    const h = 512;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = w;
    bcv.height = h;
    const bctx = bcv.getContext('2d')!;

    const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
    baseGrad.addColorStop(0, '#161412');
    baseGrad.addColorStop(0.45, '#26211c');
    baseGrad.addColorStop(1, '#12100e');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#848484';
    bctx.fillRect(0, 0, w, h);

    const rand = seededRand(8188);
    // Damp water stains & peeling plaster patches
    for (let i = 0; i < 65; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = 16 + rand() * 54;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, i % 3 === 0 ? 'rgba(8, 7, 6, 0.45)' : 'rgba(54, 46, 38, 0.24)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);

      bctx.fillStyle = i % 2 === 0 ? 'rgba(42, 42, 42, 0.45)' : 'rgba(195, 195, 195, 0.35)';
      bctx.fillRect(x - r * 0.25, y - r * 0.25, r * 0.5, r * 0.5);
    }
    // Hairline plaster cracks + damp drip streaks
    ctx.strokeStyle = 'rgba(5, 4, 4, 0.72)';
    bctx.strokeStyle = '#242424';
    for (let c = 0; c < 18; c++) {
      let cx = rand() * w;
      let cy = rand() * h;
      ctx.lineWidth = 1.5;
      bctx.lineWidth = 2;
      ctx.beginPath();
      bctx.beginPath();
      ctx.moveTo(cx, cy);
      bctx.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) {
        cx += (rand() - 0.5) * 32;
        cy += 12 + rand() * 26;
        ctx.lineTo(cx, cy);
        bctx.lineTo(cx, cy);
      }
      ctx.stroke();
      bctx.stroke();
    }

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(3, 2);
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(3, 2);
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createGrimyWoodFloorTexture(maxAniso: number): {
    map: THREE.CanvasTexture;
    bumpMap: THREE.CanvasTexture;
  } {
    const w = 512;
    const h = 512;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    const bcv = document.createElement('canvas');
    bcv.width = w;
    bcv.height = h;
    const bctx = bcv.getContext('2d')!;

    ctx.fillStyle = '#0e0b09';
    ctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#505050';
    bctx.fillRect(0, 0, w, h);

    const rand = seededRand(8199);
    const plankW = 32;
    for (let x = 0; x < w; x += plankW) {
      let y = -Math.floor(rand() * 64);
      while (y < h) {
        const len = 84 + Math.floor(rand() * 110);
        const shade = Math.floor((rand() - 0.5) * 14);
        ctx.fillStyle = `rgb(${26 + shade}, ${19 + Math.floor(shade * 0.7)}, ${14 + Math.floor(shade * 0.5)})`;
        ctx.fillRect(x + 1, y + 1, plankW - 2, len - 2);
        bctx.fillStyle = `rgb(${145 + shade * 2}, ${145 + shade * 2}, ${145 + shade * 2})`;
        bctx.fillRect(x + 1, y + 1, plankW - 2, len - 2);
        y += len;
      }
    }
    // Scuffs & damp floor grime stains
    for (let i = 0; i < 45; i++) {
      const gx = rand() * w;
      const gy = rand() * h;
      const gr = 18 + rand() * 44;
      const g = ctx.createRadialGradient(gx, gy, 2, gx, gy, gr);
      g.addColorStop(0, 'rgba(3, 3, 3, 0.55)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
    }

    const map = new THREE.CanvasTexture(cv);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(4, 4);
    map.anisotropy = maxAniso;
    const bumpMap = new THREE.CanvasTexture(bcv);
    bumpMap.wrapS = THREE.RepeatWrapping;
    bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(4, 4);
    bumpMap.anisotropy = maxAniso;
    this.disposableTexs.push(map, bumpMap);
    return { map, bumpMap };
  }

  private createEndingTvPictureTexture(maxAniso: number): THREE.CanvasTexture {
    const w = 1024;
    const h = 768;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;

    // Bright readable nocturnal broadcast scene (illuminated rainy city skyline + street reflections + CH 03)
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.68);
    sky.addColorStop(0, '#142038');
    sky.addColorStop(0.48, '#284060');
    sky.addColorStop(1, '#58483c');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Horizon broadcast moonlight & atmospheric haze
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.56, 30, w * 0.5, h * 0.56, 460);
    glow.addColorStop(0, 'rgba(255, 224, 176, 0.72)');
    glow.addColorStop(0.45, 'rgba(155, 195, 238, 0.36)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    const rand = seededRand(8182);
    for (let i = 0; i < 22; i++) {
      const bx = i * 48 - 10;
      const bw = 40 + Math.floor(rand() * 28);
      const bh = 150 + Math.floor(rand() * 230);
      const by = h * 0.64 - bh;
      ctx.fillStyle = '#0f1622';
      ctx.fillRect(bx, by, bw, bh + 40);
      for (let wy = by + 16; wy < h * 0.62; wy += 16) {
        for (let wx = bx + 6; wx < bx + bw - 8; wx += 11) {
          if (rand() > 0.52) {
            ctx.fillStyle = rand() > 0.4 ? 'rgba(255, 226, 170, 0.88)' : 'rgba(175, 218, 255, 0.72)';
            ctx.fillRect(wx, wy, 6, 8);
          }
        }
      }
    }

    // Wet street reflections in lower broadcast frame
    const street = ctx.createLinearGradient(0, h * 0.64, 0, h);
    street.addColorStop(0, '#18202c');
    street.addColorStop(1, '#0c1016');
    ctx.fillStyle = street;
    ctx.fillRect(0, h * 0.64, w, h * 0.36);
    for (let r = 0; r < 95; r++) {
      const rx = w * 0.12 + rand() * w * 0.76;
      const ry = h * 0.66 + rand() * h * 0.30;
      ctx.fillStyle = rand() > 0.45 ? 'rgba(255, 214, 150, 0.45)' : 'rgba(175, 212, 245, 0.38)';
      ctx.fillRect(rx, ry, 8 + rand() * 26, 4);
    }

    // Crisp rain streaks across broadcast frame
    ctx.strokeStyle = 'rgba(220, 236, 255, 0.34)';
    ctx.lineWidth = 2.5;
    for (let s = 0; s < 160; s++) {
      const sx = rand() * w;
      const sy = rand() * h;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - 7, sy + 28 + rand() * 20);
      ctx.stroke();
    }

    // Retro CRT channel indicator in upper right (`CH 03`)
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 44px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(140, 255, 175, 0.96)';
    ctx.fillText('CH 03', w - 54, 42);

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    tex.needsUpdate = true;
    this.disposableTexs.push(tex);
    return tex;
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposableGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposableMats.push(m);
    return m;
  }

  public dispose(): void {
    if (this.camRef) {
      this.camRef.far = this.origCamFar;
      this.camRef.updateProjectionMatrix();
    }
    this.instancedCrowd?.dispose();
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    for (const t of this.disposableTexs) t.dispose();
  }
}
