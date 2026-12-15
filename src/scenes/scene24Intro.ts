import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import { createEyelidSkinTextures } from '../engine/proceduralTextures';

/**
 * Scene 24 — RAINDROPS IN THE NIGHT (PS2-POLY FUTURISTIC-GHETTO 3D INTRO).
 *
 * Continuous C² Catmull-Rom Need-for-Speed / TV-intro flight in 30.0s:
 * 1. Futuristic Glass Lobby & Sky-Stairs
 * 2. Express Glass Elevator Drop past Malls, Arcades & GIF Crowds
 * 3. Car POV Drifting + Wet-Street Rally Cars & Wheelie Dirtbikes
 * 4. Futuristic-Ghetto Rooftop Chase across water-tower/AC parapets & gaps (eased 360 roll)
 * 5. Huge EMPIRE Video Billboard + Animated Red LED Marquees + ARG MANAGEMENT
 * 6. Subway Supertube (tiled station, LED route lights, racing trains, glass sky tube)
 * 7. Deep Underwater Mall (multi-bay storefronts, escalators, rising bubbles, caustic muffle)
 * 8. Scary-Cool Giant Butterfly/Dragonfly Ride over the filled city
 * 9. Space Travel (deep starfield, rotating night-lit Earth, eased barrel roll & dive back)
 * 10. Airplane Window/Wing + Continuously Moving HOLLYWOOD SUNSHINE Blimp
 * 11. Live Arena Show + EXECUTIVE PRODUCED BY ALEXANDER CLARK + Crowd Surf + lottydarko
 * 12. VIP Dinner Booth + IG Live Phone (mounts real baddie-*.glb when loaded; zero fake mannequin)
 * 13. Courtside Hoops + RAINDROPS IN THE NIGHT Skyline Finale
 * 14. TV in the Dark -> TV Static morphing into the Pitch-Dark Eye Room
 */

export const INTRO_CYCLE_SEC = 42.0;

interface SplineWaypoint {
  u: number;
  pos: [number, number, number];
  look: [number, number, number];
  mm: number;
  rollDeg: number;
}

const WAYPOINTS: readonly SplineWaypoint[] = [
  // 1. Futuristic glass lobby & stairs
  { u: 0.000, pos: [0.0, 39.5, 11.5],     look: [0.0, 43.2, 0.5],       mm: 20, rollDeg: 0 },
  { u: 0.024, pos: [-0.8, 46.0, 1.5],     look: [0.2, 51.5, -7.5],      mm: 19, rollDeg: -4 },
  { u: 0.048, pos: [0.2, 55.2, -6.4],     look: [0.0, 42.5, -10.2],     mm: 18, rollDeg: 3 },

  // 2. Express glass elevator plunge past malls & arcades
  { u: 0.070, pos: [0.0, 26.0, -9.2],     look: [0.0, 14.5, -18.0],     mm: 16, rollDeg: 0 },

  // 3. LONG 3RD-PERSON MOVIE DRIFTING RACE (close dynamic tracking on multiple racer cars & trick dirtbikes)
  { u: 0.088, pos: [-2.4, 2.05, -24.0],   look: [0.0, 1.05, -39.0],     mm: 24, rollDeg: -3 },
  { u: 0.125, pos: [2.6, 1.72, -56.0],    look: [-1.4, 1.02, -72.0],    mm: 25, rollDeg: 5 },
  { u: 0.165, pos: [-2.9, 1.58, -92.0],   look: [1.5, 1.12, -109.0],    mm: 26, rollDeg: -6 },
  { u: 0.208, pos: [2.7, 1.84, -130.0],   look: [-1.1, 1.15, -147.0],   mm: 26, rollDeg: 6 },
  { u: 0.252, pos: [-2.4, 1.62, -168.0],  look: [1.3, 1.08, -186.0],    mm: 25, rollDeg: -5 },
  { u: 0.296, pos: [0.2, 2.95, -203.0],   look: [0.0, 11.8, -224.0],    mm: 21, rollDeg: 14 },

  // 4. Rooftop Chase across futuristic-ghetto roofs & neon abyss gaps (gradual eased 360 roll)
  { u: 0.335, pos: [-2.8, 23.8, -226.0],  look: [1.0, 22.8, -248.0],    mm: 21, rollDeg: 145 },
  { u: 0.358, pos: [1.9, 25.0, -246.0],   look: [0.0, 21.8, -272.0],    mm: 21, rollDeg: 315 },

  // 5. Huge EMPIRE Video Billboard & Full ARG Management Red LED Marquee
  { u: 0.380, pos: [0.8, 18.6, -256.0],   look: [0.0, 20.5, -272.0],    mm: 26, rollDeg: 360 }, // EMPIRE
  { u: 0.408, pos: [4.8, 13.8, -278.0],   look: [8.8, 14.8, -294.0],    mm: 27, rollDeg: 358 }, // ARG Management

  // 6. Dive into Deep Subway Station -> Translucent Glass & Chrome Supertube (city visible through tube)
  { u: 0.438, pos: [0.4, 0.8, -304.0],    look: [0.0, -5.0, -328.0],    mm: 19, rollDeg: 354 },
  { u: 0.468, pos: [-1.2, -5.4, -324.0],  look: [0.3, -4.6, -348.0],    mm: 19, rollDeg: 361 },
  { u: 0.498, pos: [1.0, -5.2, -346.0],   look: [-0.2, -6.4, -370.0],   mm: 20, rollDeg: 358 },

  // 7. Deep Multi-Bay Underwater Mall (glass plazas, escalators, coral arches, bubbles)
  { u: 0.532, pos: [0.2, -6.8, -382.0],   look: [-0.8, -6.2, -404.0],   mm: 20, rollDeg: 356 },
  { u: 0.566, pos: [-2.0, -7.8, -402.0],  look: [1.0, -5.8, -424.0],    mm: 21, rollDeg: 363 },
  { u: 0.596, pos: [1.8, -5.8, -422.0],   look: [0.0, 9.5, -448.0],     mm: 21, rollDeg: 359 },

  // 8. Scary-Cool Giant Butterfly / Dragonfly Ride over the filled city
  { u: 0.625, pos: [-3.2, 30.2, -438.0],  look: [0.0, 28.0, -454.0],    mm: 21, rollDeg: 354 },
  { u: 0.648, pos: [-1.8, 35.0, -444.0],  look: [0.0, 28.5, -458.0],    mm: 23, rollDeg: 374 },

  // 9. Ascend from City -> Cloud Deck -> Space -> Orbit around Earth -> Descend back into City
  { u: 0.668, pos: [0.0, 52.0, -466.0],   look: [0.0, 102.0, -482.0],   mm: 20, rollDeg: 405 }, // Leaving city into clouds (Earth hidden)
  { u: 0.688, pos: [-38.0, 142.0, -456.0], look: [0.0, 148.0, -492.0],  mm: 22, rollDeg: 470 }, // Space reveal around Earth
  { u: 0.708, pos: [42.0, 156.0, -488.0], look: [0.0, 148.0, -492.0],   mm: 24, rollDeg: 555 }, // Travel around Earth's horizon
  { u: 0.726, pos: [-26.0, 148.0, -528.0], look: [0.0, 148.0, -492.0],  mm: 23, rollDeg: 635 }, // Far side orbit before dive
  { u: 0.742, pos: [-6.0, 64.0, -512.0],  look: [-2.0, 34.0, -536.0],   mm: 21, rollDeg: 702 }, // Diving back down through clouds

  // 10. Back in City: Airplane Window/Wing -> Continuously Moving HOLLYWOOD SUNSHINE 3D Blimp
  { u: 0.758, pos: [-9.2, 36.8, -516.0],  look: [-1.2, 38.2, -538.0],   mm: 23, rollDeg: 718 },
  { u: 0.778, pos: [-4.2, 37.8, -521.0],  look: [0.0, 38.5, -540.0],    mm: 29, rollDeg: 720 }, // 3D Blimp

  // 11. Arena Show (Alexander Clark + Multi-Tier Stage) -> Dense Crowd Pit -> lottydarko -> Directed by Jolaade Adeleye -> Written and Composed by lottydarko
  { u: 0.806, pos: [-0.8, 5.6, -553.5],   look: [0.0, 4.5, -568.0],     mm: 27, rollDeg: 720 }, // Alex Clark + Upgraded Stage
  { u: 0.828, pos: [1.1, 3.6, -575.5],    look: [0.0, 2.4, -586.0],     mm: 25, rollDeg: 719 }, // Packed Pit Crowd
  { u: 0.848, pos: [0.4, 4.0, -590.5],    look: [0.0, 5.0, -604.0],     mm: 28, rollDeg: 720 }, // lottydarko
  { u: 0.862, pos: [-2.0, 4.7, -606.2],   look: [-3.0, 4.8, -616.5],    mm: 27, rollDeg: 720 }, // Directed by Jolaade Adeleye
  { u: 0.875, pos: [2.8, 4.5, -616.8],    look: [3.4, 4.6, -626.5],     mm: 27, rollDeg: 720 }, // Written and Composed by lottydarko

  // 12. VIP Dinner Booth — Intimate close-up slow-mo on VIP Baddie (one phone in her hand + rhythmic flash)
  { u: 0.888, pos: [4.62, 1.82, -629.9],  look: [5.68, 1.66, -633.1],   mm: 36, rollDeg: 720 }, // Dinner VIP Baddie

  // 13. Courtside Hoops -> RAINDROPS IN THE NIGHT Finale
  { u: 0.910, pos: [-4.8, 2.9, -645.0],   look: [0.2, 2.6, -660.0],     mm: 24, rollDeg: 718 }, // Courtside
  { u: 0.938, pos: [0.0, 5.4, -661.0],    look: [0.0, 11.4, -686.0],    mm: 24, rollDeg: 720 }, // Raindrops Finale

  // 14. TV in the Dark -> TV Static -> Eye Room emergence
  { u: 0.964, pos: [0.0, 3.2, -708.2],    look: [0.0, 2.9, -716.0],     mm: 27, rollDeg: 720 }, // CRT TV in Dark
  { u: 0.982, pos: [0.0, 2.85, -714.8],   look: [0.0, 2.75, -732.0],    mm: 24, rollDeg: 720 }, // TV Static Morph
  { u: 1.000, pos: [0.0, 1.75, -727.2],   look: [0.0, 1.9, -736.5],     mm: 28, rollDeg: 720 }, // Dark Eye Room
];

// Slow-mo around faces, titles, dirt bike tricks, and peak highlights!
const LABEL_SLOW_ANCHORS: readonly { u: number; width: number; dip: number }[] = [
  { u: 0.145, width: 0.015, dip: 0.64 }, // Slow-mo drift & dirtbike wheelie/whip close pass
  { u: 0.210, width: 0.016, dip: 0.68 }, // Slow-mo aerial dirtbike trick + dirt specks + rack focus
  { u: 0.335, width: 0.018, dip: 0.64 }, // Rooftop leap & building-jumping stunt riders slow-mo
  { u: 0.380, width: 0.018, dip: 0.78 }, // EMPIRE billboard
  { u: 0.408, width: 0.018, dip: 0.78 }, // ARG Management
  { u: 0.468, width: 0.020, dip: 0.64 }, // Subway Supertube reveal
  { u: 0.566, width: 0.022, dip: 0.68 }, // Deep Underwater Mall
  { u: 0.648, width: 0.018, dip: 0.64 }, // Scary-Cool Giant Butterfly Ride
  { u: 0.708, width: 0.022, dip: 0.66 }, // Space Earth horizon orbit
  { u: 0.778, width: 0.022, dip: 0.82 }, // Hollywood Sunshine 3D blimp
  { u: 0.806, width: 0.024, dip: 0.84 }, // Stage Performer + Alexander Clark
  { u: 0.828, width: 0.016, dip: 0.68 }, // Packed Pit Crowd
  { u: 0.848, width: 0.018, dip: 0.80 }, // lottydarko
  { u: 0.862, width: 0.016, dip: 0.80 }, // Directed by Jolaade Adeleye
  { u: 0.875, width: 0.017, dip: 0.82 }, // Written and Composed by lottydarko
  { u: 0.888, width: 0.020, dip: 0.86 }, // VIP Dinner Booth (intimate slow-mo baddie close-up + flash)
  { u: 0.910, width: 0.016, dip: 0.64 }, // Courtside
  { u: 0.938, width: 0.022, dip: 0.84 }, // Raindrops in the Night finale
  { u: 0.964, width: 0.016, dip: 0.74 }, // TV in the dark
  { u: 0.986, width: 0.020, dip: 0.82 }, // TV static into Eye Room
];

const WARP_SAMPLES = 1280;
const TIME_TO_U_LUT = (() => {
  const rawT = new Float32Array(WARP_SAMPLES + 1);
  let acc = 0;
  for (let i = 0; i <= WARP_SAMPLES; i++) {
    const u = i / WARP_SAMPLES;
    let speed = 1.0;
    for (let k = 0; k < LABEL_SLOW_ANCHORS.length; k++) {
      const a = LABEL_SLOW_ANCHORS[k];
      const d = (u - a.u) / a.width;
      speed -= a.dip * Math.exp(-d * d);
    }
    speed = Math.max(0.14, speed);
    if (i > 0) acc += (1 / WARP_SAMPLES) / speed;
    rawT[i] = acc;
  }
  const total = rawT[WARP_SAMPLES];
  for (let i = 0; i <= WARP_SAMPLES; i++) rawT[i] /= total;
  return rawT;
})();

export function introTimeForSplineU(targetU: number): number {
  const idx = Math.max(0, Math.min(WARP_SAMPLES, Math.round(clamp01(targetU) * WARP_SAMPLES)));
  return TIME_TO_U_LUT[idx] * INTRO_CYCLE_SEC;
}

export function evalWarpedIntroU(cycleTimeSec: number): number {
  const normT = clamp01(cycleTimeSec / INTRO_CYCLE_SEC);
  let lo = 0;
  let hi = WARP_SAMPLES;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (TIME_TO_U_LUT[mid] <= normT) lo = mid;
    else hi = mid;
  }
  const t0 = TIME_TO_U_LUT[lo];
  const t1 = TIME_TO_U_LUT[hi];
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
    float scan = 0.92 + 0.08 * sin(vUv.y * 120.0);
    vec3 col = tex.rgb * scan * (0.94 + 0.18 * uBeat);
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

const MARQUEE_FRAG = `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uBeat;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    // Flat full-bleed dark LED panel with subtle LED matrix diodes & beat glow (no billboard border/frame!)
    float scanBand = exp(-pow((fract(vUv.x * 1.15 - uTime * 0.55) - 0.5) * 4.2, 2.0));
    float pixelGrid = 0.93 + 0.07 * sin(vUv.x * 260.0) * sin(vUv.y * 120.0);
    vec3 col = tex.rgb * pixelGrid * (1.0 + 0.14 * scanBand + 0.10 * uBeat);
    gl_FragColor = vec4(col, tex.a);
  }
`;

const TV_STATIC_FRAG = `
  uniform float uTime;
  uniform float uMorph; // 0 = TV static signal, 1 = dissolving into darkness/eyes
  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 cell = floor(vUv * vec2(180.0, 120.0));
    float snow = hash12(cell + fract(uTime * 19.7) * 97.0);
    float bar = 0.72 + 0.28 * sin(vUv.y * 28.0 - uTime * 18.0);
    float scan = 0.82 + 0.18 * sin(vUv.y * 240.0);
    vec2 d = (vUv - 0.5) * vec2(1.4, 1.0);
    float radial = length(d);
    // Faint iris halo emerging inside the static as camera enters!
    float eyeGlow = smoothstep(0.32, 0.08, abs(radial - 0.22)) * smoothstep(0.25, 0.9, uMorph);
    vec3 snowCol = mix(vec3(snow * 0.92), vec3(0.75, 0.35, 1.0) * snow, 0.28) * bar * scan;
    vec3 col = snowCol + vec3(0.88, 0.42, 1.0) * eyeGlow * 0.75;
    float alpha = clamp(1.0 - smoothstep(0.45, 0.98, uMorph), 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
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

export class RaindropsIntroSimulation implements RoomSimulation {
  public readonly id = 24;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];

  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;

  private posCurve!: THREE.CatmullRomCurve3;
  private lookCurve!: THREE.CatmullRomCurve3;

  private gifShaderMats: THREE.ShaderMaterial[] = [];
  private marqueeShaderMats: THREE.ShaderMaterial[] = [];
  private tvStaticMat!: THREE.ShaderMaterial;

  private elevatorRails: THREE.Mesh[] = [];
  private supertubeChevrons: THREE.Mesh[] = [];
  private empireSweepBeams: THREE.Mesh[] = [];
  private empireFaceMat!: THREE.MeshBasicMaterial;
  private empireMissingTex!: THREE.CanvasTexture;
  private blankLedTex!: THREE.CanvasTexture;
  private brickMats: THREE.MeshStandardMaterial[] = [];
  private arcadeMat!: THREE.MeshStandardMaterial;
  private rooftopMat!: THREE.MeshStandardMaterial;
  private roadMat!: THREE.MeshStandardMaterial;
  private sidewalkMat!: THREE.MeshStandardMaterial;
  private subTileMat!: THREE.MeshStandardMaterial;
  private mallFacadeMat!: THREE.MeshStandardMaterial;
  private stageDeckMat!: THREE.MeshStandardMaterial;
  private dirtbikeMat!: THREE.MeshStandardMaterial;
  private wingMat!: THREE.MeshBasicMaterial;
  private earthMat!: THREE.MeshStandardMaterial;

  // Exact Sign Zip LED marquee slots (words unchanged — basketball COURTSIDE varsity LED style!)
  private argManagementMat!: THREE.ShaderMaterial;
  private blimpSignMat!: THREE.ShaderMaterial;
  private alexSignMat!: THREE.ShaderMaterial;
  private directorSignMat!: THREE.ShaderMaterial;
  private writtenSignMat!: THREE.ShaderMaterial;
  private lottyFaceMat!: THREE.ShaderMaterial;
  private finaleSignMat!: THREE.ShaderMaterial;
  private argRepeatMats: THREE.ShaderMaterial[] = [];
  private subwaySignMats: THREE.ShaderMaterial[] = [];
  private underwaterMallSignMats: THREE.ShaderMaterial[] = [];
  private arcadeSignMats: THREE.ShaderMaterial[] = [];
  private mallSignMats: THREE.ShaderMaterial[] = [];
  private courtsideSignMats: THREE.ShaderMaterial[] = [];
  private citySetSignMats: THREE.ShaderMaterial[] = [];
  private restyledSignCache = new Map<string, THREE.CanvasTexture>();

  private heroRacers: RallyCarRig[] = [];
  private trafficSignals: {
    redMat: THREE.MeshBasicMaterial;
    amberMat: THREE.MeshBasicMaterial;
    greenMat: THREE.MeshBasicMaterial;
    phase: number;
  }[] = [];

  private argSignGroup!: THREE.Group;
  private subwayTrains: { group: THREE.Group; x: number; z0: number; speed: number }[] = [];
  private underwaterBubbles: THREE.InstancedMesh | null = null;
  private bubbleData: { x: number; y0: number; z: number; speed: number; s: number }[] = [];
  private underwaterCausticLight!: THREE.PointLight;

  private butterflyGroup!: THREE.Group;
  private wingL!: THREE.Group;
  private wingR!: THREE.Group;

  private cloudDeckGroup!: THREE.Group;
  private earthGlobe!: THREE.Mesh;
  private satelliteGroup!: THREE.Group;
  private starMesh: THREE.InstancedMesh | null = null;

  private blimpGroup!: THREE.Group;
  private blimpProps: THREE.Mesh[] = [];
  private blimpPackMat!: THREE.MeshBasicMaterial;
  private blimpPackPlane!: THREE.Mesh;
  private blimpAnchorTime = introTimeForSplineU(0.778);

  private rallyCars: RallyCarRig[] = [];
  private dirtbikes: DirtbikeRig[] = [];
  private stuntJumpBikes: DirtbikeRig[] = [];
  private trafficMesh: THREE.InstancedMesh | null = null;
  private trafficData: { x: number; y: number; z0: number; speed: number }[] = [];

  private rainMesh: THREE.InstancedMesh | null = null;
  private rainData: { x: number; y0: number; z: number; speed: number }[] = [];

  // Real character slots (ONLY real .vsplat and crowd-*.glb / baddie-*.glb; zero fake mannequins!)
  private stagePerformer: ManActor | null = null;
  private eyeRoomActor: ManActor | null = null;
  private realCrowdContainer = new THREE.Group();
  private realPropsContainer = new THREE.Group();
  private realCourtContainer = new THREE.Group();
  private realCrowdSlots: CrowdGlbSlot[] = [];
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

  private tvStaticScreen!: THREE.Mesh;
  private introEyes: { group: THREE.Group; eyeball: THREE.Mesh; phase: number }[] = [];
  private darknessMask!: THREE.Mesh;

  private readonly nightBg = new THREE.Color(0x060312);
  private readonly underBg = new THREE.Color(0x061b3a);
  private readonly spaceBg = new THREE.Color(0x020209);
  private readonly darkEyeBg = new THREE.Color(0x000000);
  private readonly workColor = new THREE.Color();

  private readonly _pOut = new THREE.Vector3();
  private readonly _lOut = new THREE.Vector3();
  private readonly _tmpMat = new THREE.Matrix4();
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly _tmpEuler = new THREE.Euler();

  public init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
    isSoftwareGl: boolean,
  ): void {
    this.scene = scene;
    this.camRef = camera;
    this.origCamFar = camera.far;
    camera.far = 790;
    camera.updateProjectionMatrix();

    scene.background = new THREE.Color(0x060312);
    scene.fog = new THREE.FogExp2(0x100522, 0.0034);
    scene.add(this.root);

    this.brickMats = [];
    this.argRepeatMats = [];
    this.subwaySignMats = [];
    this.underwaterMallSignMats = [];
    this.arcadeSignMats = [];
    this.mallSignMats = [];
    this.courtsideSignMats = [];
    this.citySetSignMats = [];
    this.heroRacers = [];
    this.trafficSignals = [];

    this.gifShaderMats = [];
    this.marqueeShaderMats = [];
    this.elevatorRails = [];
    this.supertubeChevrons = [];
    this.empireSweepBeams = [];
    this.subwayTrains = [];
    this.bubbleData = [];
    this.blimpProps = [];
    this.rallyCars = [];
    this.dirtbikes = [];
    this.stuntJumpBikes = [];
    this.trafficData = [];
    this.rainData = [];
    this.realCrowdSlots = [];
    this.laserBeams = [];
    this.confettiData = [];
    this.introEyes = [];

    this.root.add(this.realPropsContainer);

    this.posCurve = new THREE.CatmullRomCurve3(
      WAYPOINTS.map((w) => new THREE.Vector3(w.pos[0], w.pos[1], w.pos[2])),
      false,
      'centripetal',
      0.5,
    );
    this.lookCurve = new THREE.CatmullRomCurve3(
      WAYPOINTS.map((w) => new THREE.Vector3(w.look[0], w.look[1], w.look[2])),
      false,
      'centripetal',
      0.5,
    );

    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const boxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));

    const chromeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeaf0ff, metalness: 0.94, roughness: 0.16 }),
    );
    const goldMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf4c45a, metalness: 0.88, roughness: 0.24 }),
    );
    const darkMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1d162c, metalness: 0.72, roughness: 0.36 }),
    );
    const clearGlassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x261248,
        metalness: 0.12,
        roughness: 0.08,
        transparent: true,
        opacity: isSoftwareGl ? 0.34 : 0.4,
        clearcoat: 1.0,
        depthWrite: false,
      }),
    );
    const waterGlassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x2898d8,
        metalness: 0.18,
        roughness: 0.08,
        transparent: true,
        opacity: isSoftwareGl ? 0.32 : 0.38,
        depthWrite: false,
      }),
    );
    const pinkGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xff36bd }));
    const violetGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x9b44ff }));
    const goldGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffd356 }));
    const cyanGlowMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x4de6ff }));
    const redLedMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xff2244 }));
    this.blankLedTex = this.createBlankLedMatrixTexture(maxAniso);

    // Global chromatic lighting
    this.root.add(new THREE.HemisphereLight(0xb874ff, 0x160a2a, 0.98));
    const key = new THREE.DirectionalLight(0xff78dd, 1.42);
    key.position.set(22, 68, 24);
    this.root.add(key);
    const rim = new THREE.DirectionalLight(0x7c48ff, 1.28);
    rim.position.set(-28, 52, -220);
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
      new THREE.MeshStandardMaterial({ map: stairTex, roughness: 0.42, metalness: 0.48 }),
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
        s % 2 === 0 ? pinkGlowMat : violetGlowMat,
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
        rx < 0 ? pinkGlowMat : violetGlowMat,
      );
      led.position.set(rx * 0.94, 30, rz * 0.94);
      shaftGroup.add(led);
    }

    const floorYList = [6, 13.6, 21.2, 28.8, 36.4, 44.0, 51.6];
    for (let i = 0; i < floorYList.length; i++) {
      const fy = floorYList[i];
      const frameBar = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(5.6, 0.16, 0.14)),
        i % 2 === 0 ? pinkGlowMat : violetGlowMat,
      );
      frameBar.position.set(0, fy, -2.82);
      this.elevatorRails.push(frameBar);
      shaftGroup.add(frameBar);

      const { mesh: fSign, mat: fSignMat } = this.createLedMarqueeSign(2.8, 1.05);
      fSign.position.set(0, fy + 1.15, -2.72);
      shaftGroup.add(fSign);
      if (i % 2 === 0) this.mallSignMats.push(fSignMat);
      else this.arcadeSignMats.push(fSignMat);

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
      new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.12, metalness: 0.48 }),
    );
    const road1 = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(26, 294)), this.roadMat);
    road1.rotation.x = -Math.PI * 0.5;
    road1.position.set(0, 0.01, -155); // z = -8 .. -302
    const road2 = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(26, 264)), this.roadMat);
    road2.rotation.x = -Math.PI * 0.5;
    road2.position.set(0, 0.01, -568); // z = -436 .. -700
    this.root.add(road1, road2);

    const sidewalkTex = this.createSidewalkConcreteTexture(maxAniso);
    this.sidewalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: sidewalkTex, roughness: 0.72, metalness: 0.12 }),
    );
    for (const side of [-1, 1]) {
      const walk1 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.0, 0.22, 294)), this.sidewalkMat);
      walk1.position.set(side * 18.0, 0.1, -155);
      const walk2 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.0, 0.22, 264)), this.sidewalkMat);
      walk2.position.set(side * 18.0, 0.1, -568);
      this.root.add(walk1, walk2);
    }

    // Physical street-racing Jersey concrete barriers + metal crowd-control rails keeping spectators safely behind sides
    const barrierTex = this.createSidewalkConcreteTexture(maxAniso);
    const barrierMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: barrierTex, color: 0x3b3352, roughness: 0.72, metalness: 0.22 }),
    );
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
          Math.abs(Math.round(bz)) % 14 < 7 ? pinkGlowMat : goldGlowMat,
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
        Math.abs(z) % 9 < 4 ? pinkGlowMat : violetGlowMat,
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
    this.arcadeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.createBuildingFacadeTexture(1, maxAniso),
        roughness: 0.62,
        metalness: 0.18,
      }),
    );
    const brickMats = [
      this.trackMat(new THREE.MeshStandardMaterial({ map: this.createBuildingFacadeTexture(0, maxAniso), roughness: 0.72, metalness: 0.14 })),
      this.arcadeMat,
      this.trackMat(new THREE.MeshStandardMaterial({ map: this.createBuildingFacadeTexture(2, maxAniso), roughness: 0.62, metalness: 0.24 })),
    ];
    this.brickMats = brickMats;
    const rng = seededRand(2424);

    for (let i = 0; i < 92; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const bz = -14 - i * 7.4;
      for (let tier = 0; tier < 4; tier++) {
        const bx = side * (22.5 + tier * 12.2 + (tier % 2) * 1.4);
        const bw = 9.2 + ((i + tier) % 3) * 2.2;
        const bh = 16 + (((i * 7 + tier * 11) % 36));
        const bd = 6.8 + ((i + tier) % 2) * 1.5;

        const bldg = new THREE.Mesh(boxGeo, brickMats[(i + tier) % brickMats.length]);
        bldg.scale.set(bw, bh, bd);
        bldg.position.set(bx, bh * 0.5, bz);
        this.root.add(bldg);

        if (tier === 0 || (i + tier) % 2 === 0) {
          if ((i + tier) % 2 === 0) {
            const tank = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.15, 1.15, 2.3, 8)), darkMetalMat);
            tank.position.set(bx - side * 1.1, bh + 1.4, bz);
            this.root.add(tank);
          } else {
            const crown = new THREE.Mesh(boxGeo, tier % 2 === 0 ? pinkGlowMat : violetGlowMat);
            crown.scale.set(bw * 0.88, 0.22, bd * 0.88);
            crown.position.set(bx, bh + 0.12, bz);
            this.root.add(crown);
          }
        }

        if (tier === 0) {
          const edge = new THREE.Mesh(boxGeo, i % 3 === 0 ? pinkGlowMat : i % 3 === 1 ? violetGlowMat : goldGlowMat);
          edge.scale.set(0.16, bh * 0.92, 0.16);
          edge.position.set(bx - side * (bw * 0.5 + 0.08), bh * 0.5, bz + bd * 0.42);
          this.root.add(edge);

          // Storefront sign — bound strictly to real Sign Zip files (city-set / arcade / mall / arg-repeat)
          if (bz > -625) {
            const { mesh: sMesh, mat: sMat } = this.createLedMarqueeSign(6.0, 2.1);
            sMesh.position.set(bx - side * (bw * 0.5 + 0.18), 4.8, bz);
            sMesh.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            this.root.add(sMesh);
            if (i % 5 === 0) this.arcadeSignMats.push(sMat);
            else if (i % 5 === 2) this.mallSignMats.push(sMat);
            else this.citySetSignMats.push(sMat);
          }

          // Animated Red LED Marquee Strips along avenue (bound to sign-arg-repeat.png / sign-city-set.png)
          if (i % 4 === 1 && bz > -650) {
            const { mesh: redMarquee, mat: mqMat } = this.createLedMarqueeSign(7.2, 2.2);
            redMarquee.position.set(bx - side * (bw * 0.5 + 0.24), 9.6, bz);
            redMarquee.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            this.root.add(redMarquee);
            if (i % 8 === 1) this.argRepeatMats.push(mqMat);
            else this.citySetSignMats.push(mqMat);
          }

          if (i % 2 === 0 && i < 66) {
            const gif = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(5.2, 3.2)), this.gifShaderMats[i % 3]);
            gif.position.set(bx - side * (bw * 0.5 + 0.15), 2.1, bz);
            gif.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            this.root.add(gif);
          }

          // Storefront canopies/awnings + illuminated shop windows along avenue blocks
          if ((bz > -298 || bz < -442) && bz > -615) {
            const awning = new THREE.Mesh(
              boxGeo,
              i % 3 === 0 ? pinkGlowMat : i % 3 === 1 ? violetGlowMat : cyanGlowMat,
            );
            awning.scale.set(0.95, 0.16, 4.6);
            awning.position.set(side * 16.4, 3.1, bz);
            this.root.add(awning);
            const curbBollard = new THREE.Mesh(boxGeo, chromeMat);
            curbBollard.scale.set(0.22, 0.85, 0.22);
            curbBollard.position.set(side * 13.15, 0.52, bz - 1.5);
            this.root.add(curbBollard);
          }

          // Streetlamp poles (kept outside subway/mall open trench and diner glass window)
          if ((bz > -298 || bz < -442) && !(side > 0 && bz < -610 && bz > -648)) {
            const pole = new THREE.Mesh(boxGeo, darkMetalMat);
            pole.scale.set(0.18, 5.8, 0.18);
            pole.position.set(side * 13.0, 2.9, bz + 2.0);
            this.root.add(pole);
            const lampHead = new THREE.Mesh(boxGeo, i % 2 === 0 ? pinkGlowMat : cyanGlowMat);
            lampHead.scale.set(0.9, 0.18, 0.35);
            lampHead.position.set(side * 12.2, 5.75, bz + 2.0);
            this.root.add(lampHead);
          }
        }
      }
    }

    // Wet painted zebra crosswalks + cycling 3-color overhead traffic light gantries at major intersections
    const crosswalkGeo = this.trackGeo(new THREE.BoxGeometry(1.45, 0.014, 3.2));
    const crosswalkMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xeaf4ff }));
    const stopLineGeo = this.trackGeo(new THREE.BoxGeometry(11.4, 0.015, 0.42));
    const intersections = [-46, -98, -150, -202, -504, -640];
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

            const redM = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xff2238 }));
            const amberM = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffb824 }));
            const greenM = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x36ff88 }));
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

    // Elevated overhead transit viaduct bridges crossing above the avenue & visible through glass subway tube
    for (const bz of [-56, -128, -196, -298, -338, -356, -448, -546, -674]) {
      const bridge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(62, 1.4, 3.2)), darkMetalMat);
      bridge.position.set(0, 18.5, bz);
      this.root.add(bridge);
      const bridgeLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(62, 0.16, 0.18)), violetGlowMat);
      bridgeLed.position.set(0, 17.9, bz + 1.65);
      this.root.add(bridgeLed);
    }

    // Horizon skyline backdrop at far end (-698)
    for (let hx = -48; hx <= 48; hx += 12) {
      const bh = 28 + Math.abs((hx * 3) % 34);
      const hb = new THREE.Mesh(boxGeo, brickMats[Math.abs(hx) % brickMats.length]);
      hb.scale.set(10.5, bh, 9.5);
      hb.position.set(hx, bh * 0.5, -698);
      this.root.add(hb);
    }

    // -------------------------------------------------------------------------
    // 3C. HERO 3RD-PERSON MOVIE RACER CARS (NO FPS car hood, NO speedometer!)
    // -------------------------------------------------------------------------
    const heroCarColors = [0xff2ee0, 0x45d6ff, 0xffd148, 0x9b44ff];
    for (let h = 0; h < 4; h++) {
      const racer = this.buildRallyCar(heroCarColors[h], chromeMat, darkMetalMat, maxAniso, h + 20, -1);
      this.root.add(racer.group, racer.spray, racer.trail);
      this.heroRacers.push(racer);
    }

    // -------------------------------------------------------------------------
    // 4B. ROOFTOP CHASE DECKS (`z: -214 .. -260`, `y: 22.8`)
    // -------------------------------------------------------------------------
    this.rooftopMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.createSidewalkConcreteTexture(maxAniso),
        roughness: 0.78,
        metalness: 0.16,
      }),
    );
    const roofDecks: { x: number; w: number; z0: number; z1: number; y: number }[] = [
      { x: -3.2, w: 12.6, z0: -214, z1: -234, y: 22.4 },
      { x: 1.8,  w: 13.6, z0: -240, z1: -260, y: 22.4 },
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
        const edgeGlow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.12, len)), rIdx === 0 ? pinkGlowMat : cyanGlowMat);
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
        map: this.createRallyLiveryTexture(0xff2ee0, maxAniso),
        roughness: 0.28,
        metalness: 0.52,
      }),
    );
    const rallyColors = [
      0xff2eb8, 0x7c3eff, 0xffd148, 0x45d6ff, 0xff3b5c, 0x38ffbe, 0xff8c2a, 0xc248ff,
      0xff4ee0, 0x4ad4ff, 0x9b54ff, 0xffcf40, 0xe844ff, 0x34f0ff, 0xff4c66, 0xffe066,
    ];
    for (let c = 0; c < 16; c++) {
      const dir: 1 | -1 = c >= 10 ? 1 : -1;
      const car = this.buildRallyCar(rallyColors[c], chromeMat, darkMetalMat, maxAniso, c, dir);
      this.root.add(car.group);
      this.root.add(car.spray);
      this.root.add(car.trail);
      this.rallyCars.push(car);
    }

    const bikeColors = [0xff2ee0, 0x52d8ff, 0x9b4dff, 0xffcf4a, 0xff3668, 0x4effc4, 0xff7042, 0xd84cff, 0x58e0ff, 0xff28a8, 0xffe45c, 0x62f2ff];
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
      { from: [-10.5, 16.5, -72], to: [10.5, 16.5, -82], color: 0xff2ee0 },
      { from: [11.0, 18.0, -130], to: [-11.0, 17.5, -142], color: 0x52d8ff },
      { from: [-10.0, 17.0, -184], to: [10.0, 18.5, -196], color: 0xffcf4a },
      { from: [-3.8, 22.6, -228], to: [1.4, 22.6, -244], color: 0xff3668 },
      { from: [2.8, 22.6, -234], to: [-2.4, 22.6, -249], color: 0x9b4dff },
      { from: [-11.5, 22.5, -252], to: [11.5, 22.0, -264], color: 0x4effc4 },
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

    // High-altitude hover traffic + rain
    const trafGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.18, 4.6));
    this.trafficMesh = new THREE.InstancedMesh(trafGeo, pinkGlowMat, 88);
    for (let i = 0; i < 88; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.trafficData.push({
        x: side * (5.2 + (i % 5) * 4.2),
        y: 7.5 + (i % 7) * 4.6,
        z0: -((i * 19) % 660),
        speed: (i % 2 === 0 ? 1 : -1) * (26 + (i % 5) * 6),
      });
    }
    this.root.add(this.trafficMesh);

    const rainGeo = this.trackGeo(new THREE.BoxGeometry(0.032, 0.9, 0.032));
    const rainMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xcbe8ff, transparent: true, opacity: 0.44 }),
    );
    this.rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, 340);
    for (let i = 0; i < 340; i++) {
      this.rainData.push({
        x: (rng() - 0.5) * 42,
        y0: rng() * 38,
        z: -16 - rng() * 660,
        speed: 24 + rng() * 14,
      });
    }
    this.root.add(this.rainMesh);

    // -------------------------------------------------------------------------
    // LABEL 1: HUGE EMPIRE VIDEO BILLBOARD (`empire-intro-v2.mp4` ONLY, NO Studio text!)
    // -------------------------------------------------------------------------
    const empireGroup = new THREE.Group();
    empireGroup.position.set(0, 20.5, -272.0);
    this.root.add(empireGroup);

    const empireTower = new THREE.Mesh(boxGeo, brickMats[2]);
    empireTower.scale.set(17.5, 25.0, 6.4);
    empireTower.position.set(0, -10.5, -3.6);
    empireGroup.add(empireTower);

    const empireFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.4, 8.4, 0.58)), chromeMat);
    empireFrame.position.set(0, 0, -0.34);
    empireGroup.add(empireFrame);

    const empireRedRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.7, 8.7, 0.25)), redLedMat);
    empireRedRim.position.set(0, 0, -0.45);
    empireGroup.add(empireRedRim);

    this.empireMissingTex = this.createEmpireBillboardTexture(maxAniso);
    this.empireFaceMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: assets.empireVideoTexture ?? assets.brandTextures.empire ?? this.empireMissingTex,
      }),
    );
    const empireFace = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(15.4, 7.4)), this.empireFaceMat);
    empireFace.position.set(0, 0, 0.04);
    empireGroup.add(empireFace);

    const sweepGeo = this.trackGeo(new THREE.ConeGeometry(2.2, 22, 12, 1, true));
    sweepGeo.translate(0, 11, 0);
    for (let s = 0; s < 2; s++) {
      const beam = new THREE.Mesh(
        sweepGeo,
        this.trackMat(
          new THREE.MeshBasicMaterial({
            color: s === 0 ? 0xff44cc : 0xff2848,
            transparent: true,
            opacity: 0.15,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
          }),
        ),
      );
      beam.position.set(s === 0 ? -6.8 : 6.8, 3.8, -0.4);
      this.empireSweepBeams.push(beam);
      empireGroup.add(beam);
    }

    // -------------------------------------------------------------------------
    // LABEL 2: ARG MANAGEMENT MARQUEE (`sign-arg-management.png`, z = -294) — flat full-bleed LED face
    // -------------------------------------------------------------------------
    this.argSignGroup = new THREE.Group();
    this.argSignGroup.position.set(8.8, 14.8, -294.0);
    this.root.add(this.argSignGroup);

    const argBuilt = this.createLedMarqueeSign(11.6, 4.64);
    this.argManagementMat = argBuilt.mat;
    this.argSignGroup.add(argBuilt.mesh);

    // -------------------------------------------------------------------------
    // 6. DEEP VISIBLE SUBWAY STATION -> GLASS/CHROME SUPERTUBE (`z: -302 .. -366`)
    // Zero ceiling road above -302..-366 so lit skyscrapers & sky shine straight through the glass tube!
    // -------------------------------------------------------------------------
    const subwayGroup = new THREE.Group();
    subwayGroup.position.set(0, -8.5, -334.0);
    this.root.add(subwayGroup);

    const diveRamp = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(14.5, 0.45, 19.0)),
      this.roadMat,
    );
    diveRamp.position.set(0, 4.3, 25.0);
    diveRamp.rotation.x = 0.44;
    subwayGroup.add(diveRamp);
    const portalArch = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(19.2, 1.1, 1.1)), chromeMat);
    portalArch.position.set(0, 9.2, 31.0);
    const portalBuilt = this.createLedMarqueeSign(13.6, 2.8);
    portalBuilt.mesh.position.set(0, 10.8, 31.2);
    this.subwaySignMats.push(portalBuilt.mat);
    subwayGroup.add(portalArch, portalBuilt.mesh);

    const subTileTex = this.createSubwayTileTexture(maxAniso);
    this.subTileMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: subTileTex, roughness: 0.22, metalness: 0.24 }),
    );
    const subFloor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(19.5, 0.45, 64)), this.subTileMat);
    subFloor.position.set(0, -0.22, 0);
    subwayGroup.add(subFloor);

    // Raised station boarding curbs along left/right track edges + safety yellow strip
    for (const side of [-1, 1]) {
      const curb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 0.65, 28)), this.subTileMat);
      curb.position.set(side * 7.6, 0.32, 14);
      const yellowEdge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 0.1, 28)), goldGlowMat);
      yellowEdge.position.set(side * 5.75, 0.68, 14);
      subwayGroup.add(curb, yellowEdge);

      const stWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 6.2, 28)), this.subTileMat);
      stWall.position.set(side * 9.5, 3.1, 14);
      subwayGroup.add(stWall);

      const tubeGlassSide = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(36, 9.8)), clearGlassMat);
      tubeGlassSide.position.set(side * 9.3, 4.9, -14);
      tubeGlassSide.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      subwayGroup.add(tubeGlassSide);

      const routeBuilt = this.createLedMarqueeSign(20, 2.2);
      routeBuilt.mesh.position.set(side * 9.0, 5.2, 4);
      routeBuilt.mesh.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      this.subwaySignMats.push(routeBuilt.mat);
      subwayGroup.add(routeBuilt.mesh);
    }

    // Translucent glass supertube curved roof + chrome supertube ribs + bright LED chevrons
    const subSkyRoof = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(18.8, 62)), clearGlassMat);
    subSkyRoof.rotation.x = Math.PI * 0.5;
    subSkyRoof.position.set(0, 9.8, 0);
    subwayGroup.add(subSkyRoof);

    for (let rz = -30; rz <= 26; rz += 4.5) {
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
        Math.abs(Math.round(rz)) % 9 === 0 ? cyanGlowMat : pinkGlowMat,
      );
      ribLed.position.set(0, 9.45, rz);
      subwayGroup.add(ribLed);
    }

    // Bright interior station/tube illumination so tiles, glass ribs & speeding trains never look dark
    for (const lz of [16, 0, -18]) {
      const stLight = new THREE.PointLight(0x8be4ff, 34, 42);
      stLight.position.set(0, 7.2, lz);
      subwayGroup.add(stLight);
    }

    // Underground concrete/brick flanking foundation walls below street level (y: -11.5..0.0) so side views stay solid
    for (const side of [-1, 1]) {
      const retaining = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.0, 12.0, 140.0)), brickMats[1]);
      retaining.position.set(side * 15.5, 2.5, -34.0);
      subwayGroup.add(retaining);
    }

    // Two sleek chrome/neon express subway trains zooming past in opposite tracks
    for (let tr = 0; tr < 2; tr++) {
      const tGrp = new THREE.Group();
      const body = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 3.1, 20.0)), chromeMat);
      body.position.y = 1.65;
      tGrp.add(body);
      const stripe = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(2.86, 0.45, 19.8)),
        tr === 0 ? pinkGlowMat : cyanGlowMat,
      );
      stripe.position.y = 1.4;
      tGrp.add(stripe);
      const head = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, 0.5, 0.14)), goldGlowMat);
      head.position.set(0, 1.5, tr === 0 ? 10.05 : -10.05);
      tGrp.add(head);

      const tx = tr === 0 ? -4.1 : 4.1;
      tGrp.position.set(tx, 0.1, tr === 0 ? -8 : 10);
      subwayGroup.add(tGrp);
      this.subwayTrains.push({ group: tGrp, x: tx, z0: tr === 0 ? -8 : 10, speed: tr === 0 ? 18 : -18 });
    }

    // -------------------------------------------------------------------------
    // 7. DEEP MULTI-BAY UNDERWATER MALL (`z: -370 .. -434`, `y: -12.0 .. 0`)
    // -------------------------------------------------------------------------
    const mallGroup = new THREE.Group();
    mallGroup.position.set(0, -11.5, -402.0);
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
        color: 0x62d8ff,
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
    for (const side of [-1, 1]) {
      const storeWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 9.8, 56)), waterGlassMat);
      storeWall.position.set(side * 11.8, 4.9, 0);
      mallGroup.add(storeWall);

      const texturedBay = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(16, 7.6)), this.mallFacadeMat);
      texturedBay.position.set(side * 12.1, 4.6, -12);
      texturedBay.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      mallGroup.add(texturedBay);

      const mallBuilt = this.createLedMarqueeSign(10.0, 2.8);
      mallBuilt.mesh.position.set(side * 11.3, 6.5, 3);
      mallBuilt.mesh.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      this.underwaterMallSignMats.push(mallBuilt.mat);
      mallGroup.add(mallBuilt.mesh);

      const gifFront = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(7.2, 4.0)), this.gifShaderMats[side < 0 ? 0 : 1]);
      gifFront.position.set(side * 11.3, 2.5, 14.0);
      gifFront.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      mallGroup.add(gifFront);

      // Slanted chrome & glowing cyan escalators
      for (const ez of [-7, 9]) {
        const esc = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, 0.35, 11.0)), chromeMat);
        esc.position.set(side * 5.6, 3.2, ez);
        esc.rotation.x = ez < 0 ? -0.45 : 0.45;
        mallGroup.add(esc);
        const escLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.26, 0.12, 11.0)), side < 0 ? cyanGlowMat : pinkGlowMat);
        escLed.position.set(side * 5.6, 3.45, ez);
        escLed.rotation.x = esc.rotation.x;
        mallGroup.add(escLed);
      }
    }

    this.underwaterCausticLight = new THREE.PointLight(0x46e6ff, 26, 62);
    this.underwaterCausticLight.position.set(0, 8.5, -402.0);
    this.root.add(this.underwaterCausticLight);

    // Rising translucent air bubbles inside underwater mall
    const bubGeo = this.trackGeo(new THREE.SphereGeometry(0.14, 8, 6));
    const bubMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xb6f4ff, transparent: true, opacity: 0.65 }),
    );
    this.underwaterBubbles = new THREE.InstancedMesh(bubGeo, bubMat, 200);
    for (let i = 0; i < 200; i++) {
      this.bubbleData.push({
        x: (rng() - 0.5) * 20,
        y0: rng() * 11.2,
        z: -373 - rng() * 58,
        speed: 2.2 + rng() * 2.8,
        s: 0.55 + rng() * 1.4,
      });
    }
    this.root.add(this.underwaterBubbles);

    // -------------------------------------------------------------------------
    // 8. SCARY-COOL GIANT BUTTERFLY / DRAGONFLY RIDE (`y: 31, z: -454`)
    // -------------------------------------------------------------------------
    this.butterflyGroup = new THREE.Group();
    this.butterflyGroup.position.set(0, 31.0, -454.0);
    this.root.add(this.butterflyGroup);

    const thorax = new THREE.Mesh(
      this.trackGeo(new THREE.CapsuleGeometry(0.46, 3.6, 6, 12)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x160a28, metalness: 0.78, roughness: 0.22 })),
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
    const bflyGlow = new THREE.PointLight(0xff428a, 18, 34);
    bflyGlow.position.set(0, 2.2, 0);
    this.butterflyGroup.add(bflyGlow);

    // -------------------------------------------------------------------------
    // 9. CLOUD DECK TRANSITION + SPACE TRAVEL SEQUENCE (`y: 148, z: -492`)
    // Strictly hidden while in the city — Earth & stars only appear once above clouds in space!
    // -------------------------------------------------------------------------
    this.cloudDeckGroup = new THREE.Group();
    this.cloudDeckGroup.position.set(0, 62, -482);
    this.cloudDeckGroup.visible = false;
    this.root.add(this.cloudDeckGroup);
    const cloudMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.createCloudPuffTexture(maxAniso),
        transparent: true,
        opacity: 0.72,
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

    const earthTex = this.createEarthNightTexture(maxAniso);
    this.earthMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: earthTex,
        emissiveMap: earthTex,
        emissive: new THREE.Color(0xc4b8ff),
        emissiveIntensity: 1.25,
        roughness: 0.34,
        metalness: 0.14,
      }),
    );
    this.earthGlobe = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(36.0, 42, 30)),
      this.earthMat,
    );
    this.earthGlobe.position.set(0, 148, -492);
    this.earthGlobe.visible = false;
    this.root.add(this.earthGlobe);

    const atmo = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(37.8, 36, 26)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x5aa8ff,
          transparent: true,
          opacity: 0.24,
          side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    );
    this.earthGlobe.add(atmo);

    // Orbiting relay satellite
    this.satelliteGroup = new THREE.Group();
    this.satelliteGroup.position.set(-28, 162, -464);
    this.satelliteGroup.visible = false;
    const satCore = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.4, 1.4, 1.8)), goldMat);
    const satPanel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.08, 1.8)), cyanGlowMat);
    this.satelliteGroup.add(satCore, satPanel);
    this.root.add(this.satelliteGroup);

    // 700 crisp stars surrounding orbital space (strictly hidden when in the city!)
    const starGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.36, 0.36));
    const starMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xeaf4ff }));
    this.starMesh = new THREE.InstancedMesh(starGeo, starMat, 700);
    for (let i = 0; i < 700; i++) {
      const th = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      const rad = 72 + rng() * 95;
      const sx = Math.sin(phi) * Math.cos(th) * rad;
      const sy = 148 + Math.cos(phi) * rad;
      const sz = -492 + Math.sin(phi) * Math.sin(th) * rad;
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
    // 10. AIRPLANE WING + CONTINUOUSLY FLYING HOLLYWOOD SUNSHINE BLIMP (`z: -540`)
    // -------------------------------------------------------------------------
    const airplaneGroup = new THREE.Group();
    airplaneGroup.position.set(-9.2, 36.8, -516.0);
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
    const wingLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.2, 0.45)), pinkGlowMat);
    wingLed.position.set(-3.7, -1.2, -5.8);
    airplaneGroup.add(winFrameTop, winFrameBot, jetWing, wingLed);

    this.blimpGroup = new THREE.Group();
    this.blimpGroup.position.set(0, 38.5, -540.0);
    this.root.add(this.blimpGroup);

    const hullGeo = this.trackGeo(new THREE.SphereGeometry(1, 24, 16));
    hullGeo.scale(11.4, 3.85, 3.85);
    this.blimpGroup.add(
      new THREE.Mesh(hullGeo, this.trackMat(new THREE.MeshStandardMaterial({ color: 0xded4ff, metalness: 0.85, roughness: 0.22 }))),
    );
    // Flat full-bleed LED Hollywood Sunshine Sign (`z = ±4.06`, no billboard frame protruding around edges)
    const blimpBuilt = this.createLedMarqueeSign(14.2, 3.6);
    this.blimpSignMat = blimpBuilt.mat;
    const blimpFrameGeo = this.trackGeo(new THREE.BoxGeometry(13.8, 3.3, 0.16));
    for (const s of [1, -1]) {
      const pod = new THREE.Mesh(blimpFrameGeo, darkMetalMat);
      pod.position.set(0, 0, s * 3.92);
      this.blimpGroup.add(pod);
      const b = s > 0 ? blimpBuilt.mesh : new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(14.2, 3.6)), this.blimpSignMat);
      b.position.set(0, 0, s * 4.06);
      b.rotation.y = s > 0 ? 0 : Math.PI;
      this.blimpGroup.add(b);
    }

    // Optional real dropped 3.png Hollywood Sunshine Pack slot cleanly offset next to LED banner
    this.blimpPackMat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: assets.brandTextures.hollywoodPack ?? null, transparent: true }),
    );
    this.blimpPackPlane = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(2.4, 3.4)), this.blimpPackMat);
    this.blimpPackPlane.position.set(-9.4, 0, 4.02);
    this.blimpPackPlane.visible = Boolean(assets.brandTextures.hollywoodPack);
    this.blimpGroup.add(this.blimpPackPlane);

    const gondola = new THREE.Mesh(boxGeo, chromeMat);
    gondola.scale.set(4.8, 1.0, 1.5);
    gondola.position.set(0, -3.9, 0);
    this.blimpGroup.add(gondola);
    for (const pz of [-1.5, 1.5]) {
      const prop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 1.9, 0.14)), pinkGlowMat);
      prop.position.set(2.3, -3.8, pz);
      this.blimpProps.push(prop);
      this.blimpGroup.add(prop);
    }
    for (const fy of [-2.3, 2.3]) {
      const fin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 2.5, 0.14)), pinkGlowMat);
      fin.position.set(9.2, fy, 0);
      this.blimpGroup.add(fin);
    }

    // -------------------------------------------------------------------------
    // 11. LIVE ARENA SHOW: MULTI-TIER RETROFUTURIST STAGE, THRUST CATWALK, GROUNDED ARTIST (NO floating Lotty!)
    // -------------------------------------------------------------------------
    const showGroup = new THREE.Group();
    showGroup.position.set(0, 0, -568.0);
    this.root.add(showGroup);

    const stageDeckTex = this.createStageDeckTexture(maxAniso);
    this.stageDeckMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: stageDeckTex, roughness: 0.32, metalness: 0.38 }),
    );
    // Main wide concert stage deck (24m wide, 2.0m high, 10.6m deep) + lower apron skirt + side wings
    const stageDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(24.0, 2.0, 10.6)), this.stageDeckMat);
    stageDeck.position.set(0, 1.0, 0);
    showGroup.add(stageDeck);
    const stageApron = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(24.4, 0.22, 10.9)), pinkGlowMat);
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
    const djRiserRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.92, 0.1, 2.9)), violetGlowMat);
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
      // Side LED video wing screens
      const wingScreen = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(5.8, 7.6)), this.gifShaderMats[tx < 0 ? 0 : 1]);
      wingScreen.position.set(tx + Math.sign(tx) * 3.4, 6.2, -1.6);
      wingScreen.rotation.y = tx < 0 ? 0.22 : -0.22;
      showGroup.add(wingScreen);
    }
    for (const tz of [-4.2, -0.4, 3.4]) {
      const trussCross = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(22.8, 0.46, 0.46)), chromeMat);
      trussCross.position.set(0, 13.8, tz);
      showGroup.add(trussCross);
    }
    for (let b = 0; b < 6; b++) {
      const can = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.3, 0.65, 10)), darkMetalMat);
      can.position.set(-7.5 + b * 3.0, 13.4, -0.4);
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
        const wooferLed = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 0.08, 16)), w === 1 ? pinkGlowMat : violetGlowMat);
        wooferLed.rotation.x = Math.PI * 0.5;
        wooferLed.position.set(sx, 3.6 + w * 1.75, -0.06);
        showGroup.add(wooferRim, wooferLed);
      }
    }

    const stageBackwall = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(18.5, 8.2)), this.gifShaderMats[2]);
    stageBackwall.position.set(0, 6.2, -4.4);
    showGroup.add(stageBackwall);

    // Real Grounded Lotty Performer standing cleanly on the catwalk stage deck (y = 2.00, ZERO floating Lotty!)
    this.stagePerformer = new ManActor(assets, maxAniso, { lotty: true, modelSlot: 'lotty', cloneMaterials: true });
    this.stagePerformer.root.position.set(0, 2.00, -5.8);
    this.stagePerformer.root.rotation.y = Math.PI;
    this.stagePerformer.root.scale.setScalar(1.38);
    showGroup.add(this.stagePerformer.root);

    // Executive Produced By Alexander Clark Sign (`sign-executive-produced-alexander-clark.png`)
    const alexBuilt = this.createLedMarqueeSign(12.8, 4.0);
    this.alexSignMat = alexBuilt.mat;
    alexBuilt.mesh.position.set(0, 10.9, -1.8);
    showGroup.add(alexBuilt.mesh);

    const beamGeo = this.trackGeo(new THREE.ConeGeometry(2.6, 19, 14, 1, true));
    beamGeo.translate(0, -9.5, 0);
    for (let b = 0; b < 6; b++) {
      const beam = new THREE.Mesh(
        beamGeo,
        this.trackMat(
          new THREE.MeshBasicMaterial({
            color: b % 2 === 0 ? 0xff42c8 : 0x7b48ff,
            transparent: true, opacity: 0.13, depthWrite: false,
            blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
          }),
        ),
      );
      beam.position.set(-7.5 + b * 3.0, 13.3, -0.4);
      this.laserBeams.push(beam);
      showGroup.add(beam);
    }
    const stageSpot = new THREE.SpotLight(0xe4d4ff, 26, 38, 0.56, 0.62, 1.2);
    stageSpot.position.set(0, 14.2, -558);
    stageSpot.target.position.set(0, 3.0, -573);
    this.root.add(stageSpot, stageSpot.target);

    this.root.add(this.realCrowdContainer);

    const confGeo = this.trackGeo(new THREE.PlaneGeometry(0.16, 0.16));
    this.confettiMesh = new THREE.InstancedMesh(confGeo, pinkGlowMat, 110);
    for (let i = 0; i < 110; i++) {
      this.confettiData.push({
        x: ((i * 23) % 24) - 12,
        y0: (i * 0.7) % 12,
        z: -562 - ((i * 1.35) % 115),
        speed: 1.9 + (i % 5) * 0.6,
        ph: i * 0.85,
      });
    }
    this.root.add(this.confettiMesh);

    // lottydarko flat full-bleed LED sign (`sign-lottydarko.png`, z = -604)
    this.lottyPrism = new THREE.Group();
    this.lottyPrism.position.set(0, 5.0, -604.0);
    this.root.add(this.lottyPrism);
    const lottyBuilt = this.createLedMarqueeSign(10.0, 4.0);
    this.lottyFaceMat = lottyBuilt.mat;
    this.lottyPrism.add(lottyBuilt.mesh);

    // Directed by Jolaade Adeleye — flat full-bleed LED sign face (`sign-directed-by-jolaade-adeleye.png`, z = -616.5)
    this.directorPrism = new THREE.Group();
    this.directorPrism.position.set(-3.0, 4.8, -616.5);
    this.directorPrism.rotation.y = 0.12;
    this.root.add(this.directorPrism);
    const directorBuilt = this.createLedMarqueeSign(10.88, 3.4);
    this.directorSignMat = directorBuilt.mat;
    this.directorPrism.add(directorBuilt.mesh);

    // Written and Composed by lottydarko — flat full-bleed LED sign face (`sign-written-and-composed-by-lottydarko.png`, z = -626.5)
    this.writtenPrism = new THREE.Group();
    this.writtenPrism.position.set(3.4, 4.6, -626.5);
    this.writtenPrism.rotation.y = -0.10;
    this.root.add(this.writtenPrism);
    const writtenBuilt = this.createLedMarqueeSign(10.88, 3.4);
    this.writtenSignMat = writtenBuilt.mat;
    this.writtenPrism.add(writtenBuilt.mesh);

    // -------------------------------------------------------------------------
    // 12. VIP DINNER BOOTH (ONE PHONE ONLY — in real baddie-blonde-phone-meshy.glb's hand!)
    // -------------------------------------------------------------------------
    const dinnerGroup = new THREE.Group();
    dinnerGroup.position.set(5.5, 0, -632.2);
    dinnerGroup.rotation.y = -0.22;
    this.root.add(dinnerGroup);

    const dinerMarbleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2a1444, metalness: 0.38, roughness: 0.18 }),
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
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x5c1878, roughness: 0.55 })),
    );
    boothSeat.position.set(0, 0.72, -1.55);
    dinnerGroup.add(boothSeat);

    const boothBack = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(4.0, 2.8, 0.28)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x220c38, roughness: 0.65, metalness: 0.18 })),
    );
    boothBack.position.set(0, 1.5, -2.18);
    dinnerGroup.add(boothBack);
    const boothTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.06, 0.08, 0.32)), goldGlowMat);
    boothTrim.position.set(0, 2.88, -2.18);
    dinnerGroup.add(boothTrim);

    this.baddieMount.position.set(0, 0.45, -1.08);
    dinnerGroup.add(this.baddieMount);

    this.igPhoneFlash = new THREE.PointLight(0xffcaf8, 14, 10);
    this.igPhoneFlash.position.set(0.15, 1.85, -0.2);
    dinnerGroup.add(this.igPhoneFlash);

    const dinerWarm = new THREE.PointLight(0xffb86b, 11, 11);
    dinerWarm.position.set(0, 2.8, 0);
    dinnerGroup.add(dinerWarm);

    // -------------------------------------------------------------------------
    // 13. LIVE COURTSIDE ARENA + RAINDROPS IN THE NIGHT SKYLINE FINALE (`z: -660..-686`)
    // -------------------------------------------------------------------------
    const courtGroup = new THREE.Group();
    courtGroup.position.set(0, 0, -660.0);
    this.root.add(courtGroup);
    courtGroup.add(this.realCourtContainer);

    const courtFloor = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(24, 28)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: this.createCourtHardwoodTexture(maxAniso),
          roughness: 0.2,
          metalness: 0.12,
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
      const bbRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.28, 1.48, 0.06)), pinkGlowMat);
      bbRim.position.set(0, 3.35, hz + dir * 0.74);
      const hoop = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.28, 0.036, 8, 16)), goldGlowMat);
      hoop.rotation.x = Math.PI * 0.5;
      hoop.position.set(0, 3.05, hz + dir * 1.15);
      courtGroup.add(post, bboard, bbRim, hoop);
    }

    this.basketball = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.22, 12, 10)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0xff7b28, roughness: 0.5 })),
    );
    this.basketball.position.set(0, 1.2, -660.0);
    this.root.add(this.basketball);

    for (const sx of [-12.2, 12.2]) {
      const ribBuilt = this.createLedMarqueeSign(24, 1.55);
      ribBuilt.mesh.position.set(sx, 0.78, 0);
      ribBuilt.mesh.rotation.y = sx < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      this.courtsideSignMats.push(ribBuilt.mat);
      courtGroup.add(ribBuilt.mesh);
      for (let tier = 0; tier < 3; tier++) {
        const bleacher = new THREE.Mesh(boxGeo, darkMetalMat);
        bleacher.scale.set(2.4, 0.6, 24);
        bleacher.position.set(sx + Math.sign(sx) * (1.8 + tier * 1.9), 0.7 + tier * 0.75, 0);
        courtGroup.add(bleacher);
      }
    }

    const courtLight = new THREE.PointLight(0xffe0ff, 22, 42);
    courtLight.position.set(0, 12, -660);
    this.root.add(courtLight);

    // Monumental Finale Title (`sign-raindrops-in-the-night.png`, z = -686) — flat full-bleed LED sign face, NO gold plaque, NO frame!
    this.finaleGroup = new THREE.Group();
    this.finaleGroup.position.set(0, 11.4, -686.0);
    this.root.add(this.finaleGroup);

    const finaleBuilt = this.createLedMarqueeSign(18.6, 5.35);
    this.finaleSignMat = finaleBuilt.mat;
    this.finaleGroup.add(finaleBuilt.mesh);

    // -------------------------------------------------------------------------
    // 14. TV IN THE DARK -> TV STATIC -> PITCH-BLACK EYE ROOM (`z: -704 .. -746`)
    // -------------------------------------------------------------------------
    const darkChamber = new THREE.Group();
    this.root.add(darkChamber);

    const voidMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide }));
    const blackShell = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(44, 34, 52)), voidMat);
    blackShell.position.set(0, 8, -730);
    darkChamber.add(blackShell);

    this.darknessMask = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(28, 20, 0.3)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0x000000 })),
    );
    this.darknessMask.position.set(0, 6, -700);
    darkChamber.add(this.darknessMask);

    const tvHousing = new THREE.Group();
    tvHousing.position.set(0, 2.9, -716.0);
    darkChamber.add(tvHousing);

    const crtPlasticTex = this.createCrtPlasticTexture(maxAniso);
    const crtPlasticMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: crtPlasticTex, roughness: 0.72, metalness: 0.14 }),
    );
    const tvBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.4, 3.3, 2.2)), crtPlasticMat);
    tvBody.position.z = -1.1;
    tvHousing.add(tvBody);

    this.tvStaticMat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uMorph: { value: 0 } },
        vertexShader: GIF_ATLAS_VERT,
        fragmentShader: TV_STATIC_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.tvStaticScreen = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(3.85, 2.75)), this.tvStaticMat);
    this.tvStaticScreen.position.set(0, 0.05, 0.04);
    tvHousing.add(this.tvStaticScreen);

    const tvStand = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 1.3, 1.6)), darkMetalMat);
    tvStand.position.set(0, -2.25, -0.9);
    tvHousing.add(tvStand);

    const tvGlow = new THREE.PointLight(0xb288ff, 6.5, 11);
    tvGlow.position.set(0, 3.0, -713.5);
    darkChamber.add(tvGlow);

    const eyeGraze = new THREE.DirectionalLight(0xc8bedc, 0.28);
    eyeGraze.position.set(0.4, 3.8, -722);
    darkChamber.add(eyeGraze);

    const eyeBallGeo = this.trackGeo(this.buildFrontPlanarEyeballGeo());
    const skinTex = createEyelidSkinTextures(maxAniso);
    this.disposableTexs.push(skinTex.map, skinTex.bumpMap);
    const lidMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: skinTex.map,
        bumpMap: skinTex.bumpMap,
        bumpScale: 0.014,
        color: 0x0b0b0f,
        roughness: 0.92,
      }),
    );

    const eyeMats = [0, 1, 2].map((k) => {
      const tex = this.createOrganicEyeTexture(910 + k * 37, maxAniso);
      return this.trackMat(
        new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.22,
          clearcoat: 0.68,
          clearcoatRoughness: 0.14,
        }),
      );
    });

    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 6; c++) {
        const ex = (c - 2.5) * 1.48;
        const ey = 0.65 + r * 1.06;
        const eGroup = this.spawnEyeDome(eyeBallGeo, eyeMats[(r + c) % 3], lidMat, 0.72, 0.46, 0.44);
        eGroup.group.position.set(ex, ey, -738.2);
        darkChamber.add(eGroup.group);
        this.introEyes.push(eGroup);
      }
    }
    for (const side of [-1, 1]) {
      for (let depth = 0; depth < 3; depth++) {
        const f = depth / 2;
        const ez = -736.5 + f * 6.0;
        const ex = side * (4.6 + f * 1.55);
        const scale = 0.85 + f * 0.42;
        for (let r = 0; r < 3; r++) {
          const eGroup = this.spawnEyeDome(eyeBallGeo, eyeMats[(r + depth) % 3], lidMat, 0.74 * scale, 0.48 * scale, 0.46 * scale);
          eGroup.group.position.set(ex, 0.85 + r * 1.28, ez);
          eGroup.group.rotation.y = side * (-Math.PI * 0.5 + 0.28);
          darkChamber.add(eGroup.group);
          this.introEyes.push(eGroup);
        }
      }
    }

    this.eyeRoomActor = new ManActor(assets, maxAniso, { lotty: true, modelSlot: 'lotty', cloneMaterials: true });
    this.eyeRoomActor.root.position.set(0, 0, -732.2);
    darkChamber.add(this.eyeRoomActor.root);

    const eyeSpot = new THREE.SpotLight(0xf6f0ea, 9.5, 10, 0.36, 0.75, 1.5);
    eyeSpot.position.set(0.6, 4.2, -728.8);
    eyeSpot.target.position.set(0, 1.0, -732.2);
    darkChamber.add(eyeSpot, eyeSpot.target);

    this.syncRealPeopleAndBrands(assets);
  }

  private spawnEyeDome(
    geo: THREE.SphereGeometry,
    eyeMat: THREE.Material,
    lidMat: THREE.Material,
    rx: number,
    ry: number,
    rz: number,
  ): { group: THREE.Group; eyeball: THREE.Mesh; phase: number } {
    const g = new THREE.Group();
    const eyeball = new THREE.Mesh(geo, eyeMat);
    eyeball.scale.set(rx, ry, rz);
    g.add(eyeball);

    // Very thin retracted lid rim (barely eyelids)
    const rim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(1.0, 0.045, 6, 20)), lidMat);
    rim.scale.set(rx * 1.01, ry * 0.98, rz * 0.55);
    rim.position.z = rz * 0.12;
    g.add(rim);

    return { group: g, eyeball, phase: Math.random() * Math.PI * 2 };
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
      geminiKeys,
    ].join('|');

    if (sig === this.lastPeopleSignature) return;
    this.lastPeopleSignature = sig;

    // 1) Bind Gemini PS2-poly graphics AND cycle ALL loaded custom tex-* textures across city/stage surfaces
    const g = assets.geminiTextures;
    const texCycle = (idx: number): THREE.Texture | null =>
      assets.customTextures.length > 0 ? assets.customTextures[idx % assets.customTextures.length].texture : null;

    if (this.brickMats.length >= 3) {
      const m0 = texCycle(1) ?? g['ps2_ghetto_storefronts.jpg'];
      const m2 = texCycle(0) ?? g['ps2_ghetto_neon_mural.jpg'] ?? g['ps2_ghetto_storefronts.jpg'];
      if (m0) { this.brickMats[0].map = m0; this.brickMats[0].needsUpdate = true; }
      if (m2) { this.brickMats[2].map = m2; this.brickMats[2].needsUpdate = true; }
    }
    const arcTex = texCycle(2) ?? g['ps2_arcade_mall_front.jpg'];
    if (arcTex && this.arcadeMat) { this.arcadeMat.map = arcTex; this.arcadeMat.needsUpdate = true; }
    const roofTex = texCycle(3) ?? g['ps2_rooftop_alley_grime.jpg'];
    if (roofTex && this.rooftopMat) { this.rooftopMat.map = roofTex; this.rooftopMat.needsUpdate = true; }
    const subTex = texCycle(4) ?? g['ps2_subway_supertube.jpg'];
    if (subTex && this.subTileMat) { this.subTileMat.map = subTex; this.subTileMat.needsUpdate = true; }
    const mallTex = texCycle(5) ?? g['ps2_underwater_mall.jpg'];
    if (mallTex && this.mallFacadeMat) { this.mallFacadeMat.map = mallTex; this.mallFacadeMat.needsUpdate = true; }
    const stgTex = texCycle(6) ?? texCycle(0);
    if (stgTex && this.stageDeckMat) { this.stageDeckMat.map = stgTex; this.stageDeckMat.needsUpdate = true; }
    const rdTex = texCycle(7);
    if (rdTex && this.roadMat) { this.roadMat.map = rdTex; this.roadMat.needsUpdate = true; }
    const swTex = texCycle(8);
    if (swTex && this.sidewalkMat) { this.sidewalkMat.map = swTex; this.sidewalkMat.needsUpdate = true; }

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

    // 3) EMPIRE Video Texture Slot ONLY (empire-intro-v2.mp4 -> official empire image -> clean dark LED screen, ZERO Studio text)
    if (this.empireFaceMat) {
      this.empireFaceMat.map =
        assets.empireVideoTexture ?? assets.brandTextures.empire ?? this.empireMissingTex;
      this.empireFaceMat.needsUpdate = true;
      if (assets.empireVideoElement && assets.empireVideoElement.paused) {
        assets.empireVideoElement.play().catch(() => {});
      }
    }

    // 4) EXACT SIGN WIRING — ALL signs normalized to basketball COURTSIDE varsity LED style (pink & blue LEDs on dark LED panel, flat full-bleed face, words unchanged!)
    const findSign = (...needles: string[]): THREE.Texture | null => {
      for (const n of needles) {
        const match = assets.signTextures.find((s) => s.key.includes(n));
        if (match) return match.texture;
      }
      return null;
    };
    const findFlatArgSign = (preferRepeat = false): THREE.Texture | null => {
      const argCandidates = assets.signTextures.filter(
        (s) =>
          s.key.includes('arg') &&
          !/(billboard|perspective|frame|photo|street|services)/.test(s.key),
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
    const bindMarqueeList = (mats: THREE.ShaderMaterial[], tex: THREE.Texture | null) => {
      const resolved = tex ? this.restylizeSignToCourtsideLed(tex) : this.blankLedTex;
      for (const m of mats) {
        m.uniforms.uMap.value = resolved;
        m.needsUpdate = true;
      }
    };

    // Generic city sign fallback MUST NEVER leak blimp, ARG, credits, or EMPIRE onto street billboards!
    const genericCityPool = assets.signTextures.filter(
      (s) =>
        !/(blimp|hollywood[-_ ]?sunshine|arg|alexander|clark|jolaade|adeleye|directed|written|composed|lottydarko|raindrops|empire|billboard)/i.test(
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
    const tBlimp = findSign('hollywood-sunshine-blimp', 'hollywood-sunshine', 'blimp');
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
    const tCourt = findSign('courtside');
    const tCitySet = findSign('city-set', 'city set', 'city') ?? fallbackCitySign;

    bindMarqueeList([this.argManagementMat], tArgMgmt);
    bindMarqueeList(this.argRepeatMats, tArgRep);
    bindMarqueeList([this.blimpSignMat], tBlimp);
    bindMarqueeList([this.alexSignMat], tAlex);
    bindMarqueeList([this.directorSignMat], tDirector);
    bindMarqueeList([this.writtenSignMat], tWritten);
    bindMarqueeList([this.lottyFaceMat], tLotty);
    bindMarqueeList([this.finaleSignMat], tFinale);
    bindMarqueeList(this.subwaySignMats, tSubway);
    bindMarqueeList(this.underwaterMallSignMats, tUnderwater);
    bindMarqueeList(this.arcadeSignMats, tArcade ?? tCitySet);
    bindMarqueeList(this.mallSignMats, tMall ?? tCitySet);
    bindMarqueeList(this.courtsideSignMats, tCourt ?? tCitySet);
    bindMarqueeList(this.citySetSignMats, tCitySet);

    if (this.blimpPackMat && this.blimpPackPlane) {
      this.blimpPackMat.map = assets.brandTextures.hollywoodPack ?? null;
      this.blimpPackMat.needsUpdate = true;
      this.blimpPackPlane.visible = Boolean(assets.brandTextures.hollywoodPack);
    }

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
        [-8.0, -11.3, -396, 0.3], [8.0, -11.3, -412, -0.3],
        [-6.2, 2.0, -567, 0.2], [6.2, 2.0, -567, -0.2],
        [4.2, 0.22, -630, -0.25], [-10.5, 0.22, -652, 0.4], [10.5, 0.22, -668, -0.4],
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

      // Dense street-racing spectators strictly BEHIND barricades on both sides (never inside car/bike lanes!)
      const raceCrosswalks = [-46, -98, -150, -202];
      for (let i = 0; i < 84; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const row = i % 3;
        const pz = -18 - Math.floor(i / 2) * 6.5;
        if (raceCrosswalks.some((iz) => Math.abs(pz - iz) < 5.0)) continue;
        mountClone(
          i,
          [side * (13.6 + row * 1.15), 0.22, pz],
          side > 0 ? -Math.PI * 0.42 : Math.PI * 0.42,
          'cheer',
        );
      }
      // Rooftop stunt spectators behind parapets
      for (let i = 0; i < 14; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const isSecond = i >= 6;
        mountClone(
          i + 3,
          [(isSecond ? 1.8 : -3.2) + side * 4.9, 22.4, -216 - i * 3.1],
          side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
          'cheer',
        );
      }
      // Subway station platform commuters (boarding curb at z = -308..-336)
      for (let i = 0; i < 16; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        mountClone(i + 2, [side * (7.1 + (i % 2) * 0.8), -7.85, -308 - i * 1.9], side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5, 'walk');
      }
      // Underwater mall shoppers (`z = -384..-424`)
      for (let i = 0; i < 12; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        mountClone(i + 3, [side * (7.9 + (i % 2) * 0.9), -11.3, -384 - i * 3.6], side > 0 ? -0.35 : 0.35, 'walk');
      }
      // Densely packed arena pit crowd in front of upgraded stage & around thrust catwalk
      for (let i = 0; i < 64; i++) {
        const row = Math.floor(i / 8);
        const col = i % 8;
        const px = (col - 3.5) * 1.85 + (row % 2 === 0 ? 0.35 : -0.35);
        const pz = -573.8 - row * 2.05;
        if (Math.abs(px) < 2.6 && pz > -580.2) continue; // keep catwalk footprint clear
        mountClone(i, [px, 0.02, pz], Math.PI, 'cheer', 1.0);
      }
      // Courtside players & full bleacher spectators
      const players: [number, number][] = [[-2.4, -656], [1.9, -658], [-0.4, -662], [2.9, -664], [-3.0, -666]];
      players.forEach(([px, pz], idx) => mountClone(idx + 5, [px, 0.04, pz], idx % 2 === 0 ? 0.4 : -0.4, 'court'));
      for (let s = 0; s < 26; s++) {
        const side = s % 2 === 0 ? -1 : 1;
        mountClone(s + 8, [side * (13.8 + (s % 3) * 0.95), 0.95 + (s % 3) * 0.72, -670 + Math.floor(s / 2) * 1.9], side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 'cheer');
      }
    }

    if (assets.baddieGlbs.length > 0) {
      const bModel = cloneSkeleton(assets.baddieGlbs[0].scene) as THREE.Group;
      this.baddieMount.add(bModel);
    }
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.stagePerformer?.rebuildVisual(4);
    this.eyeRoomActor?.rebuildVisual(4);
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

    const cycleT = song.isSilence ? introTimeForSplineU(0.935) : song.time % INTRO_CYCLE_SEC;
    const u = evalWarpedIntroU(cycleT);
    const beat = song.beatPulse;
    const t = song.time;

    if (this.camRef && this.camRef.far !== 790) {
      this.camRef.far = 790;
      this.camRef.updateProjectionMatrix();
    }

    // Dynamic atmospheric sky/fog morph: City -> Underwater Mall -> Cloud Deck -> Black Space (Earth) -> City -> Eye Room
    const inUnder = clamp01(1.0 - Math.abs((u - 0.562) / 0.052));
    const inSpace = smoothstep(0.674, 0.690, u) * (1.0 - smoothstep(0.728, 0.744, u));
    const inSpaceEnv = u >= 0.676 && u <= 0.742;
    const inClouds = u >= 0.654 && u <= 0.756;
    const inDarkRoom = smoothstep(0.946, 0.976, u);

    this.cloudDeckGroup.visible = inClouds;
    this.earthGlobe.visible = inSpaceEnv;
    this.satelliteGroup.visible = inSpaceEnv;
    if (this.starMesh) this.starMesh.visible = inSpaceEnv;

    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (this.scene.background instanceof THREE.Color) {
      this.workColor.copy(this.nightBg).lerp(this.underBg, inUnder * 0.92).lerp(this.spaceBg, inSpace * 0.98).lerp(this.darkEyeBg, inDarkRoom);
      this.scene.background.copy(this.workColor);
    }
    if (fog) {
      fog.color.copy(this.nightBg).lerp(this.underBg, inUnder * 0.95).lerp(this.spaceBg, inSpace * 0.98).lerp(this.darkEyeBg, inDarkRoom);
      fog.density = 0.0032 + inUnder * 0.011 - inSpace * 0.0026 + inDarkRoom * 0.018;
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

    // Slow-mo time-warp factor during dirtbike stunts & rooftop jumps (slows wheel spin + flying dirt specks visibly!)
    const stuntSlowA = Math.exp(-Math.pow((u - 0.145) / 0.016, 2)) * 0.68;
    const stuntSlowB = Math.exp(-Math.pow((u - 0.210) / 0.016, 2)) * 0.74;
    const stuntSlowC = Math.exp(-Math.pow((u - 0.335) / 0.018, 2)) * 0.68;
    const stuntTimeScale = Math.max(0.22, 1.0 - stuntSlowA - stuntSlowB - stuntSlowC);
    const safeDt = Math.min(0.05, Math.max(0, dt));

    for (let b = 0; b < this.dirtbikes.length; b++) {
      const bike = this.dirtbikes[b];
      const offset = ((Math.abs(bike.baseZ) - 18 + t * bike.speed) % 278);
      const z = -18 - offset;
      const swayX = bike.laneX + Math.sin(t * 2.7 + bike.phase) * 1.65;
      const bankRoll = -Math.cos(t * 2.7 + bike.phase) * 0.28;
      // Dramatic balance-point wheelies + periodic aerial stunt jumps & whip rotations
      const stuntCycle = (t * 0.72 + bike.phase) % 3.2;
      const jumpLift = stuntCycle < 0.85 ? Math.sin((stuntCycle / 0.85) * Math.PI) * 1.45 : 0;
      const whipYaw = stuntCycle < 0.85 ? Math.sin((stuntCycle / 0.85) * Math.PI) * (b % 2 === 0 ? 0.58 : -0.58) : 0;
      const wheeliePitch = Math.max(0, Math.sin(t * 2.3 + bike.phase)) * 0.44 + (jumpLift > 0.1 ? 0.24 : 0);
      bike.group.position.set(swayX, 0.2 + wheeliePitch * 0.34 + jumpLift, z);
      bike.group.rotation.set(wheeliePitch, Math.cos(t * 2.7 + bike.phase) * 0.18 + whipYaw, bankRoll);
      bike.trail.position.set(swayX, 0.26 + jumpLift * 0.4, z + 3.4);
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

    // 4. High traffic + rain across 660m boulevard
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
    if (this.rainMesh) {
      for (let i = 0; i < this.rainData.length; i++) {
        const r = this.rainData[i];
        const y = 38.0 - ((r.y0 + t * r.speed) % 38.0);
        this._tmpPos.set(r.x, y, r.z);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(1);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.rainMesh.setMatrixAt(i, this._tmpMat);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    }

    // 5. Subway trains & Deep Underwater Mall bubbles + caustic light
    for (let i = 0; i < this.subwayTrains.length; i++) {
      const tr = this.subwayTrains[i];
      let tz = ((tr.z0 + t * tr.speed + 32) % 64) - 32;
      if (tz < -32) tz += 64;
      tr.group.position.set(tr.x, 0.1, tz);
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

    // 6. Scary-Cool Giant Butterfly / Dragonfly wing flap + bank over filled city (z = -454)
    const flap = Math.sin(t * 6.2) * 0.44 + 0.12;
    this.wingL.rotation.z = flap;
    this.wingR.rotation.z = -flap;
    this.butterflyGroup.position.set(
      Math.sin(t * 0.9) * 1.8,
      30.8 + Math.sin(t * 2.2) * 0.65,
      -454.0 + Math.cos(t * 0.7) * 1.4,
    );
    this.butterflyGroup.rotation.z = -Math.cos(t * 0.9) * 0.14;

    // 7. EMPIRE, ARG, Space Earth + Satellite, Continuously Moving HOLLYWOOD SUNSHINE Blimp (z = -540)
    for (let s = 0; s < this.empireSweepBeams.length; s++) {
      this.empireSweepBeams[s].rotation.z = (s === 0 ? 0.3 : -0.3) + Math.sin(t * 2.1 + s) * 0.25;
    }
    this.argSignGroup.rotation.y = -0.32 + Math.sin(t * 0.85) * 0.14;
    this.earthGlobe.rotation.y = t * 0.35;
    this.satelliteGroup.rotation.y = t * 0.65;

    const blimpAng = ((cycleT - this.blimpAnchorTime) / INTRO_CYCLE_SEC) * Math.PI * 2;
    this.blimpGroup.position.set(
      Math.sin(blimpAng) * 28.0,
      38.5 + Math.sin(t * 1.4) * 0.45,
      -540.0 - (1.0 - Math.cos(blimpAng)) * 12.0,
    );
    this.blimpGroup.rotation.y = Math.cos(blimpAng) * 0.16;
    this.blimpGroup.rotation.z = -Math.sin(blimpAng) * 0.05;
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
    if (this.eyeRoomActor) {
      this.eyeRoomActor.setPose(
        { clipKind: 'standingIdle', stripHorizontalRootMotion: true, breath: 0.25 },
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

    this.basketball.position.set(
      Math.sin(t * 2.2) * 2.1,
      1.35 + Math.abs(Math.sin(t * 4.4)) * 2.1,
      -660.0 + Math.cos(t * 1.9) * 3.2,
    );
    this.lottyPrism.position.y = 5.0 + Math.sin(t * 2.6) * 0.18;
    this.lottyPrism.rotation.y = Math.sin(t * 1.1) * 0.1;
    this.directorPrism.position.y = 4.8 + Math.sin(t * 2.1 + 0.8) * 0.14;
    this.writtenPrism.position.y = 4.6 + Math.sin(t * 2.3 + 1.6) * 0.14;

    const flashCycle = (t * 0.95) % 1.0;
    const flashBurst = Math.exp(-Math.pow((flashCycle - 0.18) / 0.06, 2));
    this.igPhoneFlash.intensity = 2.2 + flashBurst * 9.5;

    // 9. TV Static -> Eye Room transition + Eye tracking
    this.tvStaticMat.uniforms.uTime.value = t;
    this.tvStaticMat.uniforms.uMorph.value = smoothstep(0.968, 0.994, u);
    this.tvStaticScreen.visible = u < 0.996;

    for (let i = 0; i < this.introEyes.length; i++) {
      const e = this.introEyes[i];
      e.eyeball.rotation.y = Math.sin(t * 0.7 + e.phase) * 0.12;
      e.eyeball.rotation.x = Math.cos(t * 0.55 + e.phase) * 0.08;
    }

    // 10. Continuous C² Catmull-Rom flight with eased 360 rolls & flips + Rack focus on slow-mo stunts
    if (this.camRef) {
      this.evaluateSmoothSplineCamera(u, this.camRef);
    }

    const inDirtRack = u >= 0.115 && u <= 0.355;
    const rackMix = Math.sin(t * 1.7) * 0.5 + 0.5;
    const focusDistance = inDirtRack
      ? THREE.MathUtils.lerp(4.6, 12.2, rackMix)
      : u < 0.14
        ? 8.5
        : u > 0.95
          ? 6.5
          : 15.0;
    const aperture = inDirtRack ? THREE.MathUtils.lerp(0.36, 0.50, Math.min(1, (1 - stuntTimeScale) * 1.4)) : 0.06;

    return {
      cameraOverride: true,
      focusDistance,
      aperture,
      exposure: u > 0.95 ? 1.24 : 1.15,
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
      new THREE.MeshPhysicalMaterial({ color: 0x160b2a, roughness: 0.08, metalness: 0.76, clearcoat: 1.0 }),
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
      this.trackMat(new THREE.MeshBasicMaterial({ color: bodyHex, transparent: true, opacity: 0.32, depthWrite: false })),
    );
    neonUnder.rotation.x = -Math.PI * 0.5;
    neonUnder.position.set(0, 0.04, 0);
    const plate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.42, 0.14, 0.05)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff6d0 })),
    );
    plate.position.set(0, 0.44, 2.11);
    grp.add(chassis, cabin, spoiler, grille, hoodScoop, neonUnder, plate);

    const headMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff6da }));
    const tailMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xff1e42 }));
    const beamMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xdcf4ff,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const beamGeo = this.trackGeo(new THREE.PlaneGeometry(1.8, 7.2));
    beamGeo.rotateX(-Math.PI * 0.5);
    const roadGlow = new THREE.Mesh(beamGeo, beamMat);
    roadGlow.position.set(0, 0.06, -5.8);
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

    const sprayMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xa6e6ff, transparent: true, opacity: 0.48 }));
    const spray = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.18)), sprayMat, 12);

    const trailMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: dir > 0 ? 0xd8f4ff : 0xff2868,
        transparent: true,
        opacity: 0.44,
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
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff8d8 })),
    );
    head.position.set(0, 1.0, -0.82);
    const tail = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.22, 0.12, 0.09)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0xff2878 })),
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

    const sprayMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x9ce2ff, transparent: true, opacity: 0.5 }));
    const spray = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.13, 0.13, 0.18)), sprayMat, 10);

    const dirtMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xb9854c, transparent: true, opacity: 0.78 }));
    const dirtSpecks = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.065, 0.065, 0.065)), dirtMat, 18);

    const trailMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: paintHex, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false }),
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

  private evaluateSmoothSplineCamera(u: number, cam: THREE.PerspectiveCamera): void {
    const cu = clamp01(u);

    let idx = 0;
    for (let i = 0; i < WAYPOINTS.length - 1; i++) {
      if (cu >= WAYPOINTS[i].u && cu <= WAYPOINTS[i + 1].u) {
        idx = i;
        break;
      }
      if (cu > WAYPOINTS[i + 1].u) idx = i + 1;
    }
    const segIdx = Math.min(idx, WAYPOINTS.length - 2);
    const w0 = WAYPOINTS[Math.max(0, segIdx - 1)];
    const w1 = WAYPOINTS[segIdx];
    const w2 = WAYPOINTS[segIdx + 1];
    const w3 = WAYPOINTS[Math.min(WAYPOINTS.length - 1, segIdx + 2)];
    const span = Math.max(0.0001, w2.u - w1.u);
    const localU = clamp01((cu - w1.u) / span);
    const curveU = clamp01((segIdx + localU) / (WAYPOINTS.length - 1));
    this.posCurve.getPoint(curveU, this._pOut);

    // Smooth look target slightly across adjacent curve window so course & pitch turns never snap
    const lPrev = this.lookCurve.getPoint(clamp01(curveU - 0.006));
    const lCurr = this.lookCurve.getPoint(curveU);
    const lNext = this.lookCurve.getPoint(clamp01(curveU + 0.006));
    this._lOut.set(
      lPrev.x * 0.22 + lCurr.x * 0.56 + lNext.x * 0.22,
      lPrev.y * 0.22 + lCurr.y * 0.56 + lNext.y * 0.22,
      lPrev.z * 0.22 + lCurr.z * 0.56 + lNext.z * 0.22,
    );

    // Smooth Catmull-Rom with cosine blend for gentle aerodynamic rolls & focal lengths
    const easedU = THREE.MathUtils.lerp(localU, localU * localU * (3 - 2 * localU), 0.28);
    const t2 = easedU * easedU;
    const t3 = t2 * easedU;
    const catmull = (p0: number, p1: number, p2: number, p3: number) =>
      0.5 *
      (2 * p1 +
        (-p0 + p2) * easedU +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3);

    const rollDeg = catmull(w0.rollDeg, w1.rollDeg, w2.rollDeg, w3.rollDeg);
    const mm = THREE.MathUtils.clamp(catmull(w0.mm, w1.mm, w2.mm, w3.mm), 15, 36);

    cam.position.copy(this._pOut);
    cam.up.set(0, 1, 0);
    cam.lookAt(this._lOut);
    cam.rotateZ(THREE.MathUtils.degToRad(rollDeg));

    const fov = focalMmToFovDeg(mm);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private restylizeSignToCourtsideLed(tex: THREE.Texture): THREE.Texture {
    if (tex === this.blankLedTex || tex instanceof THREE.VideoTexture) return tex;
    const cached = this.restyledSignCache.get(tex.uuid);
    if (cached) return cached;

    const img = tex.image as (HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined);
    if (!img) return tex;
    const iw = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width || 0;
    const ih = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height || 0;
    if (iw <= 0 || ih <= 0) return tex;

    const scale = Math.min(1, 1024 / Math.max(iw, ih));
    const w = Math.max(64, Math.round(iw * scale));
    const h = Math.max(32, Math.round(ih * scale));

    const srcCv = document.createElement('canvas');
    srcCv.width = w;
    srcCv.height = h;
    const sCtx = srcCv.getContext('2d');
    if (!sCtx) return tex;
    sCtx.drawImage(img as CanvasImageSource, 0, 0, w, h);
    const data = sCtx.getImageData(0, 0, w, h).data;

    // Sample outer border pixels and detect if texture is ALREADY flat dark LED + pink/blue varsity style
    let edgeSum = 0;
    let edgeCnt = 0;
    let edgeR = 0;
    let edgeG = 0;
    let edgeB = 0;
    let pinkBlueFg = 0;
    let warmOtherFg = 0;

    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const isEdge = x < w * 0.04 || x > w * 0.96 || y < h * 0.06 || y > h * 0.94;
        if (isEdge) {
          edgeSum += luma;
          edgeR += r;
          edgeG += g;
          edgeB += b;
          edgeCnt++;
        } else if (luma > 75) {
          const isBlueOrPink = b > r * 0.72 || (r > 180 && b > 140);
          if (isBlueOrPink) pinkBlueFg++;
          else warmOtherFg++;
        }
      }
    }

    const avgEdgeLuma = edgeCnt > 0 ? edgeSum / edgeCnt : 0;
    if (avgEdgeLuma < 36 && pinkBlueFg > warmOtherFg * 4) {
      // Already basketball COURTSIDE dark LED + pink/blue style — preserve crisp original pixels!
      return tex;
    }

    // Legacy sign (gold plaque / white/grey wall / billboard photo / red LED): preserve exact words, restyle to pink & blue varsity LEDs on dark LED panel
    const bgR = edgeCnt > 0 ? edgeR / edgeCnt : 12;
    const bgG = edgeCnt > 0 ? edgeG / edgeCnt : 12;
    const bgB = edgeCnt > 0 ? edgeB / edgeCnt : 18;
    const bgLuma = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

    const fgMask = new Float32Array(w * h);
    const rowActivity = new Float32Array(h);
    const padX = Math.max(2, Math.floor(w * 0.03));
    const padY = Math.max(2, Math.floor(h * 0.05));

    for (let y = padY; y < h - padY; y++) {
      let rowSum = 0;
      for (let x = padX; x < w - padX; x++) {
        const idx = (y * w + x) * 4;
        const a = data[idx + 3] / 255;
        if (a < 0.12) continue;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
        const contrast = bgLuma > 130 ? Math.max(0, bgLuma - luma) : Math.max(0, luma - bgLuma);
        const strength = Math.max(0, Math.min(1, (Math.max(dist * 0.85, contrast * 1.15) - 34) / 72)) * a;
        fgMask[y * w + x] = strength;
        rowSum += strength;
      }
      rowActivity[y] = rowSum / w;
    }

    // Find split row between upper & lower lines (for two-tone blue top / pink bottom varsity LED look)
    let minY = h;
    let maxY = 0;
    for (let y = padY; y < h - padY; y++) {
      if (rowActivity[y] > 0.025) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    let splitY = Math.round(h * 0.46);
    if (maxY - minY > h * 0.25) {
      let bestGapY = Math.round((minY + maxY) * 0.5);
      let bestGapVal = Infinity;
      const searchStart = Math.round(minY + (maxY - minY) * 0.25);
      const searchEnd = Math.round(minY + (maxY - minY) * 0.65);
      for (let y = searchStart; y <= searchEnd; y++) {
        if (rowActivity[y] < bestGapVal) {
          bestGapVal = rowActivity[y];
          bestGapY = y;
        }
      }
      splitY = bestGapY;
    }

    const outCv = document.createElement('canvas');
    outCv.width = w;
    outCv.height = h;
    const ctx = outCv.getContext('2d')!;
    const outImg = ctx.createImageData(w, h);
    const out = outImg.data;
    const step = Math.max(3, Math.round(Math.min(w, h) / 72));

    for (let y = 0; y < h; y++) {
      const isTopBand = y < splitY;
      const dy = (y % step) / step - 0.5;
      for (let x = 0; x < w; x++) {
        const dx = (x % step) / step - 0.5;
        const diodeDist = Math.hypot(dx, dy);
        const diodeMask = diodeDist < 0.34 ? 1.0 : diodeDist < 0.48 ? 0.55 : 0.24;

        const fg = fgMask[y * w + x];
        // Soft neighbor glow check
        let halo = fg;
        if (fg < 0.5 && x >= 2 && x < w - 2 && y >= 2 && y < h - 2) {
          halo = Math.max(
            fg,
            fgMask[y * w + (x - 2)] * 0.55,
            fgMask[y * w + (x + 2)] * 0.55,
            fgMask[(y - 2) * w + x] * 0.55,
            fgMask[(y + 2) * w + x] * 0.55,
          );
        }

        const idx = (y * w + x) * 4;
        // Dark LED panel base
        const baseR = 6 + (x % step === 0 || y % step === 0 ? 0 : 4);
        const baseG = 7 + (x % step === 0 || y % step === 0 ? 0 : 4);
        const baseB = 18 + (x % step === 0 || y % step === 0 ? 0 : 8);

        if (halo <= 0.02) {
          out[idx] = baseR;
          out[idx + 1] = baseG;
          out[idx + 2] = baseB;
          out[idx + 3] = 255;
        } else if (fg > 0.22) {
          // Varsity LED core + contrasting outline
          const coreR = isTopBand ? 140 : 255;
          const coreG = isTopBand ? 245 : 142;
          const coreB = isTopBand ? 255 : 244;
          const mix = fg * diodeMask;
          out[idx] = Math.min(255, Math.round(baseR + (coreR - baseR) * mix + 30 * fg));
          out[idx + 1] = Math.min(255, Math.round(baseG + (coreG - baseG) * mix + 22 * fg));
          out[idx + 2] = Math.min(255, Math.round(baseB + (coreB - baseB) * mix + 30 * fg));
          out[idx + 3] = 255;
        } else {
          // Glowing varsity trim outline (pink/blue contrast)
          const rimR = isTopBand ? 210 : 120;
          const rimG = isTopBand ? 130 : 195;
          const rimB = 255;
          out[idx] = Math.min(255, Math.round(baseR + rimR * halo * 0.85));
          out[idx + 1] = Math.min(255, Math.round(baseG + rimG * halo * 0.85));
          out[idx + 2] = Math.min(255, Math.round(baseB + rimB * halo * 0.92));
          out[idx + 3] = 255;
        }
      }
    }
    ctx.putImageData(outImg, 0, 0);

    const outTex = new THREE.CanvasTexture(outCv);
    outTex.colorSpace = THREE.SRGBColorSpace;
    outTex.minFilter = THREE.LinearFilter;
    outTex.magFilter = THREE.LinearFilter;
    outTex.needsUpdate = true;
    this.restyledSignCache.set(tex.uuid, outTex);
    return outTex;
  }

  private createLedMarqueeSign(w: number, h: number): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
    const mat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: { uMap: { value: this.blankLedTex }, uTime: { value: 0 }, uBeat: { value: 0 } },
        vertexShader: MARQUEE_VERT,
        fragmentShader: MARQUEE_FRAG,
        transparent: true,
        side: THREE.DoubleSide,
      }),
    );
    this.marqueeShaderMats.push(mat);
    return { mesh: new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(w, h)), mat), mat };
  }

  private createBlankLedMatrixTexture(maxAniso: number): THREE.CanvasTexture {
    // Clean flat full-bleed dark LED panel (no billboard border/frame, no Studio-made text)
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#060712';
    ctx.fillRect(0, 0, 512, 256);
    for (let y = 4; y < 256; y += 8) {
      for (let x = 4; x < 512; x += 8) {
        ctx.fillStyle = (x + y) % 16 === 0 ? 'rgba(92, 188, 255, 0.08)' : 'rgba(255, 88, 214, 0.07)';
        ctx.fillRect(x, y, 3, 3);
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createStageDeckTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#181422';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 32) {
      ctx.fillStyle = y % 64 === 0 ? '#1f192d' : '#15111f';
      ctx.fillRect(0, y, 512, 28);
      ctx.fillStyle = 'rgba(255, 92, 210, 0.14)';
      ctx.fillRect(0, y + 28, 512, 4);
    }
    for (let x = 0; x < 512; x += 64) {
      ctx.fillStyle = 'rgba(200, 210, 245, 0.12)';
      ctx.fillRect(x, 0, 2, 512);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 2);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createEmpireBillboardTexture(maxAniso: number): THREE.CanvasTexture {
    // Clean dark video slot frame when empire-intro-v2.mp4 is unloaded — zero Studio text!
    const w = 1024;
    const h = 512;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;

    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#090414');
    bg.addColorStop(0.5, '#150826');
    bg.addColorStop(1, '#080312');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#ff2e48';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = 'rgba(255,214,107,0.45)';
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
      ['#240844', '#ff3ec4', '#ffd356'],
      ['#11123a', '#a148ff', '#5ae2ff'],
      ['#220438', '#ff4ad2', '#ffffff'],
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
      grad.addColorStop(0, '#ffd46b');
      grad.addColorStop(0.45, hue1);
      grad.addColorStop(0.82, hue2);
      grad.addColorStop(1, '#120420');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(504, (y0 + y1) * 0.5);
      ctx.quadraticCurveTo(220, y0, 36, y0 + 48);
      ctx.quadraticCurveTo(18, (y0 + y1) * 0.5, 72, y1 - 24);
      ctx.quadraticCurveTo(260, y1, 504, (y0 + y1) * 0.5);
      ctx.fill();

      ctx.strokeStyle = '#180528';
      ctx.lineWidth = 7;
      for (let v = 0; v < 6; v++) {
        ctx.beginPath();
        ctx.moveTo(496, (y0 + y1) * 0.5);
        ctx.lineTo(68 + v * 28, y0 + 40 + v * ((y1 - y0 - 70) / 5));
        ctx.stroke();
      }
    };
    drawWingHalf(24, 290, '#ff48c8', '#7d2eff');
    drawWingHalf(260, 488, '#a04cff', '#34d8ff');

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createSubwayTileTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#141c38';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      const off = (y / 32) % 2 === 0 ? 0 : 32;
      for (let x = -32; x < 256; x += 64) {
        ctx.fillStyle = y > 160 ? '#1b264e' : '#263464';
        ctx.fillRect(x + off + 2, y + 2, 60, 28);
      }
    }
    ctx.fillStyle = '#ff3fc8';
    ctx.fillRect(0, 96, 256, 12);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 2);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createMallCausticFloorTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#092448';
    ctx.fillRect(0, 0, 512, 512);
    const rand = seededRand(441);
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(84,232,255,0.22)' : 'rgba(255,68,210,0.18)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(rand() * 512, rand() * 512, 18 + rand() * 44, 0, Math.PI * 2);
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

  private createCrtPlasticTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#14121a';
    ctx.fillRect(0, 0, 256, 256);
    const rand = seededRand(772);
    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(rand() * 256, rand() * 256, 3, 2);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private buildFrontPlanarEyeballGeo(): THREE.SphereGeometry {
    const geo = new THREE.SphereGeometry(1, 24, 18);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) > -0.1) uv.setXY(i, 0.5 + pos.getX(i) * 0.48, 0.5 + pos.getY(i) * 0.48);
      else uv.setXY(i, 0.02, 0.02);
    }
    uv.needsUpdate = true;
    return geo;
  }

  private createOrganicEyeTexture(seed: number, maxAniso: number): THREE.CanvasTexture {
    const size = 256;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d')!;
    const rand = seededRand(seed);
    const c = size / 2;
    const R = size * 0.48;
    ctx.fillStyle = '#181a22';
    ctx.fillRect(0, 0, size, size);

    const sc = ctx.createRadialGradient(c, c, R * 0.25, c, c, R);
    sc.addColorStop(0, '#a8adb8');
    sc.addColorStop(0.7, '#7c828e');
    sc.addColorStop(1, '#1a1c24');
    ctx.fillStyle = sc;
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.fill();

    for (let v = 0; v < 24; v++) {
      let ang = rand() * Math.PI * 2;
      let r = R * 0.95;
      ctx.strokeStyle = 'rgba(138,52,66,0.42)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(ang) * r, c + Math.sin(ang) * r);
      for (let s = 0; s < 4; s++) {
        r -= R * 0.06;
        ang += (rand() - 0.5) * 0.22;
        ctx.lineTo(c + Math.cos(ang) * r, c + Math.sin(ang) * r);
      }
      ctx.stroke();
    }

    const irisR = R * 0.54;
    const ig = ctx.createRadialGradient(c, c, R * 0.2, c, c, irisR);
    ig.addColorStop(0, '#6a4c8e');
    ig.addColorStop(0.8, '#281c38');
    ig.addColorStop(1, '#120e1c');
    ctx.fillStyle = ig;
    ctx.beginPath();
    ctx.arc(c, c, irisR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#07070b';
    ctx.beginPath();
    ctx.arc(c, c, R * 0.24, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createBuildingFacadeTexture(kind: number, maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    const rand = seededRand(500 + kind * 97);

    const bases = ['#25162b', '#1c1830', '#181428'];
    ctx.fillStyle = bases[kind % bases.length];
    ctx.fillRect(0, 0, 256, 512);

    for (let y = 0; y < 512; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, y, 256, 12);
    }

    const winPalette = ['#ffd578', '#ff64d2', '#9b64ff', '#6edaff', '#140c20'];
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 4; c++) {
        const wx = 18 + c * 58;
        const wy = 20 + r * 48;
        const wcol = winPalette[Math.floor(rand() * winPalette.length)];
        ctx.fillStyle = '#090510';
        ctx.fillRect(wx - 2, wy - 2, 40, 34);
        ctx.fillStyle = wcol;
        ctx.fillRect(wx, wy, 36, 30);
        if (rand() > 0.45) {
          ctx.fillStyle = 'rgba(14,8,24,0.45)';
          ctx.fillRect(wx, wy, 14, 30);
        }
      }
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createWetStreetTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#0d0917';
    ctx.fillRect(0, 0, 512, 512);

    // Glossy wet asphalt puddle reflections & tire-track sheen
    const rand = seededRand(812);
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(92,164,255,0.08)' : i % 2 === 0 ? 'rgba(255,58,154,0.09)' : 'rgba(130,68,255,0.08)';
      ctx.beginPath();
      ctx.ellipse(rand() * 512, rand() * 512, 16 + rand() * 44, 6 + rand() * 14, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Double amber center divider + dashed white lane stripes
    ctx.fillStyle = '#ffcf4d';
    ctx.fillRect(247, 0, 6, 512);
    ctx.fillRect(259, 0, 6, 512);

    ctx.fillStyle = 'rgba(242,248,255,0.72)';
    for (const lx of [126, 386]) {
      for (let y = 16; y < 512; y += 64) {
        ctx.fillRect(lx, y, 5, 34);
      }
    }
    // Road shoulder lines
    ctx.fillStyle = 'rgba(255,96,214,0.5)';
    ctx.fillRect(14, 0, 5, 512);
    ctx.fillRect(493, 0, 5, 512);

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 28);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createSidewalkConcreteTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#241b36';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(10,6,18,0.75)';
    ctx.lineWidth = 3;
    for (let y = 0; y < 256; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 58);
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createStairMetalTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#261a3c';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#3a2c56';
    for (let y = 0; y < 256; y += 16) ctx.fillRect(0, y, 256, 4);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createRallyLiveryTexture(accentHex: number, maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 256;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#180d2c';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#' + accentHex.toString(16).padStart(6, '0');
    ctx.fillRect(0, 76, 256, 52);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 128, 256, 16);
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
    ocean.addColorStop(0, '#14265a');
    ocean.addColorStop(0.5, '#0c1842');
    ocean.addColorStop(1, '#101d4d');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, 512, 256);

    ctx.fillStyle = '#281648';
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
      ctx.fillStyle = i % 3 === 0 ? '#ffd86b' : i % 2 === 0 ? '#ff6ad8' : '#7ae4ff';
      ctx.fillRect(gx, gy, 3, 3);
    }
    ctx.fillStyle = 'rgba(210, 224, 255, 0.22)';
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
    g.addColorStop(0, 'rgba(130, 95, 195, 0.72)');
    g.addColorStop(0.55, 'rgba(65, 38, 118, 0.42)');
    g.addColorStop(1, 'rgba(20, 10, 44, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
    this.disposableTexs.push(tex);
    return tex;
  }



  private createCourtHardwoodTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 1024;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#381e46';
    ctx.fillRect(0, 0, 1024, 1024);

    for (let y = 0; y < 1024; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? 'rgba(255, 195, 128, 0.14)' : 'rgba(130, 58, 175, 0.18)';
      ctx.fillRect(0, y, 1024, 14);
    }

    ctx.strokeStyle = '#ff52d8';
    ctx.lineWidth = 10;
    ctx.strokeRect(56, 56, 912, 912);
    ctx.beginPath();
    ctx.arc(512, 512, 130, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#ffd356';
    ctx.beginPath();
    ctx.arc(512, 110, 260, 0.15, Math.PI - 0.15);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(512, 914, 260, Math.PI + 0.15, Math.PI * 2 - 0.15);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAniso;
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
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    for (const t of this.disposableTexs) t.dispose();
    for (const t of this.restyledSignCache.values()) t.dispose();
    this.restyledSignCache.clear();
  }
}
