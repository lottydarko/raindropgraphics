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
 * Continuous C² Catmull-Rom Need-for-Speed / TV-intro flight in 20.5s (< 24s):
 * 1. Futuristic Glass Lobby & Sky-Stairs
 * 2. Express Glass Elevator Drop past Malls, Arcades & GIF Crowds
 * 3. Filled Multi-Block Neon City + Drifting Rally Cars & Dirtbikes (with eased 360 roll)
 *    past Animated Red LED Marquees, EMPIRE & ARG MANAGEMENT
 * 4. Subway Supertube (tiled station, LED route lights, racing trains, glass sky tube)
 * 5. Underwater Mall (storefronts, escalators, rising bubbles, cyan-pink caustic muffle)
 * 6. Giant Iridescent Butterfly Ride over the filled city
 * 7. Space Travel (deep starfield, rotating night-lit Earth, eased barrel roll & dive back)
 * 8. Airplane Window/Wing + Continuously Moving HOLLYWOOD SUNSHINE Blimp
 * 9. Live Arena Show + EXECUTIVE PRODUCED BY ALEXANDER CLARK + Crowd Surf + lottydarko
 * 10. VIP Dinner Booth + IG Live Phone (mounts real baddie-*.glb when loaded; zero fake mannequin)
 * 11. Courtside Hoops + RAINDROPS IN THE NIGHT Skyline Finale
 * 12. TV in the Dark -> TV Static morphing into the Pitch-Dark Eye Room
 */

export const INTRO_CYCLE_SEC = 20.5;

interface SplineWaypoint {
  u: number;
  pos: [number, number, number];
  look: [number, number, number];
  mm: number;
  rollDeg: number;
}

const WAYPOINTS: readonly SplineWaypoint[] = [
  // 1. Futuristic glass lobby & stairs
  { u: 0.000, pos: [0.0, 39.5, 11.5],     look: [0.0, 43.2, 0.5],      mm: 20, rollDeg: 0 },
  { u: 0.032, pos: [-0.8, 46.0, 1.5],     look: [0.2, 51.5, -7.5],     mm: 19, rollDeg: -5 },
  { u: 0.058, pos: [0.2, 55.2, -6.4],     look: [0.0, 42.5, -10.2],    mm: 18, rollDeg: 4 },

  // 2. Fast Express Glass Elevator drop past malls & arcades
  { u: 0.092, pos: [0.0, 29.0, -9.2],     look: [0.0, 17.5, -18.0],    mm: 16, rollDeg: 2 },
  { u: 0.125, pos: [0.0, 7.6, -10.5],     look: [0.0, 5.4, -29.0],     mm: 18, rollDeg: -3 },

  // 3. Wet-Street Rally + Dirtbike Chase + Eased 360 Roll -> EMPIRE -> ARG
  { u: 0.160, pos: [-0.8, 3.2, -32.0],    look: [0.6, 2.7, -54.0],     mm: 20, rollDeg: 140 },
  { u: 0.195, pos: [1.0, 2.7, -48.5],     look: [-0.4, 2.8, -68.0],    mm: 21, rollDeg: 360 },
  { u: 0.240, pos: [0.8, 5.6, -57.0],     look: [0.0, 11.2, -74.0],    mm: 26, rollDeg: 360 }, // EMPIRE
  { u: 0.285, pos: [6.4, 11.8, -84.0],    look: [9.4, 12.6, -102.0],   mm: 27, rollDeg: 356 }, // ARG Management

  // 4. Dive down into Subway Supertube (tiled station, LED maps, racing trains)
  { u: 0.315, pos: [0.6, 1.4, -116.5],    look: [0.0, -5.8, -134.0],   mm: 19, rollDeg: 348 },
  { u: 0.345, pos: [-1.2, -5.8, -133.5],  look: [0.2, -5.4, -155.0],   mm: 20, rollDeg: 365 },

  // 5. Burst into Underwater Mall (glass atrium, escalators, bubbles, signs)
  { u: 0.382, pos: [0.4, -5.4, -171.0],   look: [-0.4, -6.2, -190.0],  mm: 20, rollDeg: 356 },
  { u: 0.418, pos: [1.8, -7.2, -187.5],   look: [-0.6, -5.0, -206.0],  mm: 22, rollDeg: 364 },

  // 6. Burst out onto Giant Butterfly Ride over the filled city
  { u: 0.452, pos: [-3.5, 29.0, -214.0],  look: [0.0, 25.0, -238.0],   mm: 21, rollDeg: 346 },
  { u: 0.488, pos: [-2.2, 34.4, -225.5],  look: [0.0, 26.8, -245.0],   mm: 23, rollDeg: 372 },

  // 7. Rocket into Space Travel around Earth's lit horizon & barrel roll back
  { u: 0.528, pos: [-18.0, 78.0, -246.0], look: [20.0, 96.0, -278.0],  mm: 22, rollDeg: 430 },
  { u: 0.562, pos: [-14.0, 102.0, -296.0],look: [24.0, 95.0, -278.0],  mm: 24, rollDeg: 720 },

  // 8. Dive past Airplane Window/Wing -> Continuously Moving HOLLYWOOD SUNSHINE Blimp
  { u: 0.598, pos: [-9.2, 36.8, -298.0],  look: [-1.2, 38.2, -320.0],  mm: 23, rollDeg: 716 },
  { u: 0.635, pos: [-4.6, 37.4, -304.0],  look: [0.0, 38.5, -322.0],   mm: 28, rollDeg: 720 }, // Blimp

  // 9. Arena Show (Alexander Clark + Lotty Stage) -> Crowd Surf -> lottydarko
  { u: 0.685, pos: [-0.9, 6.9, -333.5],   look: [0.0, 6.8, -350.0],    mm: 26, rollDeg: 720 }, // Alex Clark + Stage
  { u: 0.720, pos: [0.9, 3.6, -356.5],    look: [0.0, 2.5, -366.5],    mm: 24, rollDeg: 718 }, // Crowd Surf
  { u: 0.755, pos: [0.4, 4.0, -372.5],    look: [0.0, 5.0, -386.0],    mm: 28, rollDeg: 720 }, // lottydarko

  // 10. VIP Dinner Booth + Glowing IG Live Phone
  { u: 0.798, pos: [3.9, 2.15, -408.8],   look: [5.55, 1.85, -414.4],  mm: 29, rollDeg: 720 }, // Dinner IG

  // 11. Courtside Hoops -> RAINDROPS IN THE NIGHT Finale
  { u: 0.848, pos: [-4.8, 2.9, -427.0],   look: [0.2, 2.6, -442.0],    mm: 24, rollDeg: 718 }, // Courtside
  { u: 0.895, pos: [0.0, 5.4, -443.0],    look: [0.0, 11.4, -468.0],   mm: 24, rollDeg: 720 }, // Raindrops Finale

  // 12. TV in the Dark -> TV Static -> Eye Room emergence
  { u: 0.945, pos: [0.0, 3.2, -490.2],    look: [0.0, 2.9, -498.0],    mm: 27, rollDeg: 720 }, // CRT TV in Dark
  { u: 0.975, pos: [0.0, 2.85, -496.8],   look: [0.0, 2.75, -514.0],   mm: 24, rollDeg: 720 }, // TV Static Morph
  { u: 1.000, pos: [0.0, 1.75, -509.2],   look: [0.0, 1.9, -518.5],    mm: 28, rollDeg: 720 }, // Dark Eye Room
];

// Slow-mo around faces, titles, and peak highlights; Need-for-Speed velocity everywhere else!
const LABEL_SLOW_ANCHORS: readonly { u: number; width: number; dip: number }[] = [
  { u: 0.240, width: 0.020, dip: 0.84 }, // EMPIRE billboard
  { u: 0.285, width: 0.020, dip: 0.84 }, // ARG Management
  { u: 0.345, width: 0.018, dip: 0.62 }, // Subway Supertube reveal
  { u: 0.418, width: 0.020, dip: 0.70 }, // Underwater Mall
  { u: 0.488, width: 0.020, dip: 0.68 }, // Giant Butterfly Ride
  { u: 0.562, width: 0.020, dip: 0.66 }, // Space Earth horizon
  { u: 0.635, width: 0.022, dip: 0.84 }, // Hollywood Sunshine blimp
  { u: 0.685, width: 0.024, dip: 0.86 }, // Stage Performer + Alexander Clark
  { u: 0.720, width: 0.020, dip: 0.78 }, // Crowd Surf highlight / face
  { u: 0.755, width: 0.022, dip: 0.85 }, // lottydarko
  { u: 0.798, width: 0.022, dip: 0.82 }, // VIP Dinner Booth + IG Phone
  { u: 0.848, width: 0.020, dip: 0.72 }, // Courtside
  { u: 0.895, width: 0.024, dip: 0.86 }, // Raindrops in the Night finale
  { u: 0.945, width: 0.020, dip: 0.76 }, // TV in the dark
  { u: 0.985, width: 0.024, dip: 0.84 }, // TV static into Eye Room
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
    // Animated red LED matrix shimmer + scanning light wave + perimeter marquee chaser bulbs
    float scanBand = exp(-pow((fract(vUv.x * 1.2 - uTime * 0.65) - 0.5) * 4.5, 2.0));
    float borderX = min(vUv.x, 1.0 - vUv.x);
    float borderY = min(vUv.y, 1.0 - vUv.y);
    float isRim = step(min(borderX, borderY), 0.055);
    float bulbPhase = fract((vUv.x * 26.0 + vUv.y * 12.0) - uTime * 4.5);
    float bulb = smoothstep(0.65, 0.96, sin(bulbPhase * 6.28318) * 0.5 + 0.5);
    vec3 rimGlow = vec3(1.0, 0.14, 0.22) * (0.45 + 1.35 * bulb) + vec3(1.0, 0.72, 0.24) * bulb * 0.55;
    float pixelGrid = 0.88 + 0.12 * sin(vUv.x * 210.0) * sin(vUv.y * 96.0);
    vec3 col = tex.rgb * pixelGrid * (1.0 + 0.28 * scanBand + 0.18 * uBeat);
    col = mix(col, max(col, rimGlow), isRim);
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
}

interface DirtbikeRig {
  group: THREE.Group;
  wheelF: THREE.Mesh;
  wheelR: THREE.Mesh;
  spray: THREE.InstancedMesh;
  trail: THREE.Mesh;
  laneX: number;
  baseZ: number;
  speed: number;
  phase: number;
}

interface CrowdGlbSlot {
  wrapper: THREE.Group;
  baseY: number;
  phase: number;
  mode: 'cheer' | 'walk' | 'court' | 'surf';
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
  private defaultEmpireTex!: THREE.CanvasTexture;

  private argSignGroup!: THREE.Group;
  private subwayTrains: { group: THREE.Group; x: number; z0: number; speed: number }[] = [];
  private underwaterBubbles: THREE.InstancedMesh | null = null;
  private bubbleData: { x: number; y0: number; z: number; speed: number; s: number }[] = [];
  private underwaterCausticLight!: THREE.PointLight;

  private butterflyGroup!: THREE.Group;
  private wingL!: THREE.Group;
  private wingR!: THREE.Group;

  private earthGlobe!: THREE.Mesh;
  private satelliteGroup!: THREE.Group;
  private starMesh: THREE.InstancedMesh | null = null;

  private blimpGroup!: THREE.Group;
  private blimpProps: THREE.Mesh[] = [];
  private blimpPackMat!: THREE.MeshBasicMaterial;
  private blimpPackPlane!: THREE.Mesh;
  private blimpAnchorTime = introTimeForSplineU(0.635);

  private rallyCars: RallyCarRig[] = [];
  private dirtbikes: DirtbikeRig[] = [];
  private trafficMesh: THREE.InstancedMesh | null = null;
  private trafficData: { x: number; y: number; z0: number; speed: number }[] = [];

  private rainMesh: THREE.InstancedMesh | null = null;
  private rainData: { x: number; y0: number; z: number; speed: number }[] = [];

  // Real character slots (ONLY real .vsplat and crowd-*.glb / baddie-*.glb; zero fake mannequins!)
  private stagePerformer: ManActor | null = null;
  private surfActor: ManActor | null = null;
  private eyeRoomActor: ManActor | null = null;
  private realCrowdContainer = new THREE.Group();
  private realCrowdSlots: CrowdGlbSlot[] = [];
  private baddieMount = new THREE.Group();
  private lastPeopleSignature = '';

  private laserBeams: THREE.Mesh[] = [];
  private confettiMesh: THREE.InstancedMesh | null = null;
  private confettiData: { x: number; y0: number; z: number; speed: number; ph: number }[] = [];

  private lottyPrism!: THREE.Group;
  private lottyFaceMat!: THREE.MeshBasicMaterial;
  private defaultLottyTex!: THREE.CanvasTexture;
  private igPhoneGroup!: THREE.Group;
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
    camera.far = 520;
    camera.updateProjectionMatrix();

    scene.background = new THREE.Color(0x060312);
    scene.fog = new THREE.FogExp2(0x100522, 0.0036);
    scene.add(this.root);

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
    this.trafficData = [];
    this.rainData = [];
    this.realCrowdSlots = [];
    this.laserBeams = [];
    this.confettiData = [];
    this.introEyes = [];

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

    const floorFloors = ['G', '08F', '16F', '24F', '32F', '40F', '48F'];
    for (let i = 0; i < floorFloors.length; i++) {
      const fy = 6 + i * 7.6;
      const frameBar = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(5.6, 0.16, 0.14)),
        i % 2 === 0 ? pinkGlowMat : violetGlowMat,
      );
      frameBar.position.set(0, fy, -2.82);
      this.elevatorRails.push(frameBar);
      shaftGroup.add(frameBar);

      const fSign = this.makeSignMesh(
        {
          w: 440, h: 170, bgTop: '#160628', bgBot: '#080212',
          border: i % 2 === 0 ? '#ff3fc8' : '#a24aff',
          title: floorFloors[i], subtitle: i % 2 === 0 ? 'LUXE MALL' : 'ARCADE 99',
          fontSize: 86, aniso: maxAniso,
        },
        2.3, 0.9,
      );
      fSign.position.set(0, fy + 1.1, -2.72);
      shaftGroup.add(fSign);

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
    // 3. BIGGER FILLED MULTI-BLOCK FUTURISTIC-GHETTO CITY (`z: -8 -> -490`)
    // -------------------------------------------------------------------------
    const roadTex = this.createWetStreetTexture(maxAniso);
    const roadMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.12, metalness: 0.48 }),
    );
    const road = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(24, 490)), roadMat);
    road.rotation.x = -Math.PI * 0.5;
    road.position.set(0, 0.01, -242);
    this.root.add(road);

    const sidewalkTex = this.createSidewalkConcreteTexture(maxAniso);
    const sidewalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: sidewalkTex, roughness: 0.72, metalness: 0.12 }),
    );
    for (const side of [-1, 1]) {
      const walk = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.0, 0.22, 490)), sidewalkMat);
      walk.position.set(side * 17.0, 0.1, -242);
      this.root.add(walk);
    }

    // Glass/chrome city gallery portals (`z: -14 .. -30`, zero circular rings)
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
    const brickMats = [
      this.trackMat(new THREE.MeshStandardMaterial({ map: this.createBuildingFacadeTexture(0, maxAniso), roughness: 0.72, metalness: 0.14 })),
      this.trackMat(new THREE.MeshStandardMaterial({ map: this.createBuildingFacadeTexture(1, maxAniso), roughness: 0.68, metalness: 0.18 })),
      this.trackMat(new THREE.MeshStandardMaterial({ map: this.createBuildingFacadeTexture(2, maxAniso), roughness: 0.62, metalness: 0.24 })),
    ];
    const storeNames = ['CORNER MART', 'ARCADE 99', 'EMPIRE', 'ARG', 'LUXE MALL', 'NEON LIQUOR', 'CYBER PARTS', 'CLUB 24H'];
    const rng = seededRand(2424);

    for (let i = 0; i < 64; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const bz = -14 - i * 7.2;
      // Inner block + 3 outer skyline block tiers so city NEVER ends at a few towers!
      for (let tier = 0; tier < 4; tier++) {
        const bx = side * (20.5 + tier * 12.2 + (tier % 2) * 1.4);
        const bw = 9.2 + ((i + tier) % 3) * 2.2;
        const bh = 16 + (((i * 7 + tier * 11) % 34));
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

          // Storefront sign (repeating EMPIRE & ARG + neighborhood spots)
          const storeTitle = storeNames[i % storeNames.length];
          const sMesh = this.makeSignMesh(
            {
              w: 512, h: 160, bgTop: '#1b0634', bgBot: '#090214',
              border: storeTitle === 'EMPIRE' ? '#ff3a52' : storeTitle === 'ARG' ? '#5ae2ff' : '#ff3dc8',
              title: storeTitle,
              subtitle: storeTitle === 'EMPIRE' || storeTitle === 'ARG' ? 'WORLDWIDE' : 'OPEN 24 HRS',
              fontSize: 64, aniso: maxAniso,
            },
            5.6, 1.8,
          );
          sMesh.position.set(bx - side * (bw * 0.5 + 0.16), 4.6, bz);
          sMesh.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
          this.root.add(sMesh);

          // Animated Red LED Marquee Strip every 4th building!
          if (i % 4 === 1 && bz > -440) {
            const redMarquee = this.createMarqueeMesh(
              i % 8 === 1 ? 'LIVE SHOW · TONIGHT' : '24H NEON EXPRESS',
              'RAINDROPS DISTRICT',
              6.4,
              1.9,
              maxAniso,
            );
            redMarquee.position.set(bx - side * (bw * 0.5 + 0.22), 9.4, bz);
            redMarquee.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            this.root.add(redMarquee);
          }

          if (i % 2 === 0 && i < 42) {
            const gif = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(5.2, 3.2)), this.gifShaderMats[i % 3]);
            gif.position.set(bx - side * (bw * 0.5 + 0.15), 2.1, bz);
            gif.rotation.y = side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
            this.root.add(gif);
          }

          // Streetlamp poles (kept clear of diner glass window)
          if (!(side > 0 && bz < -396 && bz > -426)) {
            const pole = new THREE.Mesh(boxGeo, darkMetalMat);
            pole.scale.set(0.18, 5.8, 0.18);
            pole.position.set(side * 12.1, 2.9, bz + 2.0);
            this.root.add(pole);
            const lampHead = new THREE.Mesh(boxGeo, i % 2 === 0 ? pinkGlowMat : cyanGlowMat);
            lampHead.scale.set(0.9, 0.18, 0.35);
            lampHead.position.set(side * 11.4, 5.75, bz + 2.0);
            this.root.add(lampHead);
          }
        }
      }
    }

    // Elevated overhead transit viaduct bridges crossing above the city skyline
    for (const bz of [-42, -96, -238, -335, -455]) {
      const bridge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(58, 1.4, 3.2)), darkMetalMat);
      bridge.position.set(0, 18.5, bz);
      this.root.add(bridge);
      const bridgeLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(58, 0.16, 0.18)), violetGlowMat);
      bridgeLed.position.set(0, 17.9, bz + 1.65);
      this.root.add(bridgeLed);
    }

    // Horizon skyline backdrop at far end (-486) so city never vanishes into black void
    for (let hx = -48; hx <= 48; hx += 12) {
      const bh = 28 + Math.abs((hx * 3) % 34);
      const hb = new THREE.Mesh(boxGeo, brickMats[Math.abs(hx) % brickMats.length]);
      hb.scale.set(10.5, bh, 9.5);
      hb.position.set(hx, bh * 0.5, -488);
      this.root.add(hb);
    }

    // -------------------------------------------------------------------------
    // 3B. DRIFTING PS2-POLY RALLY CARS & DIRTBIKES IN THE CHASE (`z: -24..-124`)
    // -------------------------------------------------------------------------
    const rallyColors = [0xff2eb8, 0x7c3eff, 0xffd148, 0x45d6ff, 0xff3b5c];
    for (let c = 0; c < 5; c++) {
      const car = this.buildRallyCar(rallyColors[c], chromeMat, darkMetalMat, maxAniso, c);
      this.root.add(car.group);
      this.root.add(car.spray);
      this.root.add(car.trail);
      this.rallyCars.push(car);
    }

    const bikeColors = [0xff2ee0, 0x52d8ff, 0x9b4dff, 0xffcf4a, 0xff3668];
    for (let b = 0; b < 5; b++) {
      const bike = this.buildDirtbike(bikeColors[b], chromeMat, darkMetalMat, maxAniso, b);
      this.root.add(bike.group);
      this.root.add(bike.spray);
      this.root.add(bike.trail);
      this.dirtbikes.push(bike);
    }

    // High-altitude hover traffic + rain
    const trafGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.18, 4.6));
    this.trafficMesh = new THREE.InstancedMesh(trafGeo, pinkGlowMat, 72);
    for (let i = 0; i < 72; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.trafficData.push({
        x: side * (5.2 + (i % 5) * 4.2),
        y: 7.5 + (i % 7) * 4.6,
        z0: -((i * 17) % 450),
        speed: (i % 2 === 0 ? 1 : -1) * (26 + (i % 5) * 6),
      });
    }
    this.root.add(this.trafficMesh);

    const rainGeo = this.trackGeo(new THREE.BoxGeometry(0.032, 0.9, 0.032));
    const rainMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xcbe8ff, transparent: true, opacity: 0.44 }),
    );
    this.rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, 280);
    for (let i = 0; i < 280; i++) {
      this.rainData.push({
        x: (rng() - 0.5) * 42,
        y0: rng() * 38,
        z: -16 - rng() * 465,
        speed: 24 + rng() * 14,
      });
    }
    this.root.add(this.rainMesh);

    // -------------------------------------------------------------------------
    // LABEL 1: HUGE EMPIRE BILLBOARD + ANIMATED RED MARQUEE (`z = -74`)
    // -------------------------------------------------------------------------
    const empireGroup = new THREE.Group();
    empireGroup.position.set(0, 11.4, -74.0);
    this.root.add(empireGroup);

    const empireTower = new THREE.Mesh(boxGeo, brickMats[2]);
    empireTower.scale.set(17.5, 14.0, 6.4);
    empireTower.position.set(0, -6.5, -3.6);
    empireGroup.add(empireTower);

    const empireFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.2, 8.2, 0.58)), chromeMat);
    empireFrame.position.set(0, 0, -0.34);
    empireGroup.add(empireFrame);

    // Animated Red LED perimeter border bars around EMPIRE billboard
    const empireRedRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.5, 8.5, 0.25)), redLedMat);
    empireRedRim.position.set(0, 0, -0.45);
    empireGroup.add(empireRedRim);

    this.defaultEmpireTex = this.createEmpireBillboardTexture(maxAniso);
    this.empireFaceMat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: assets.brandTextures.empire ?? this.defaultEmpireTex }),
    );
    const empireFace = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(15.2, 7.2)), this.empireFaceMat);
    empireFace.position.set(0, 0, 0.04);
    empireGroup.add(empireFace);

    // Animated Red LED Marquee header directly above EMPIRE
    const empireMarquee = this.createMarqueeMesh('NOW STREAMING · EMPIRE', 'RAINDROPS IN THE NIGHT', 14.2, 1.55, maxAniso);
    empireMarquee.position.set(0, 4.95, 0.1);
    empireGroup.add(empireMarquee);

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
    // LABEL 2: ARG MANAGEMENT MARQUEE (`z = -102`)
    // -------------------------------------------------------------------------
    this.argSignGroup = new THREE.Group();
    this.argSignGroup.position.set(9.4, 12.6, -102.0);
    this.root.add(this.argSignGroup);

    const argMarquee = this.createMarqueeMesh('ARG MANAGEMENT', 'ARTIST REPRESENTATION · WORLDWIDE', 11.4, 4.6, maxAniso);
    this.argSignGroup.add(argMarquee);
    const argBack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.6, 4.8, 0.48)), chromeMat);
    argBack.position.z = -0.28;
    this.argSignGroup.add(argBack);

    // -------------------------------------------------------------------------
    // 4. SUBWAY SUPERTUBE (`z: -118 .. -162`, `y: -8.5 .. +1`)
    // -------------------------------------------------------------------------
    const subwayGroup = new THREE.Group();
    subwayGroup.position.set(0, -8.5, -138.0);
    this.root.add(subwayGroup);

    const subTileTex = this.createSubwayTileTexture(maxAniso);
    const subTileMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: subTileTex, roughness: 0.25, metalness: 0.22 }),
    );
    const subFloor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18, 0.4, 46)), subTileMat);
    subFloor.position.set(0, -0.2, 0);
    subwayGroup.add(subFloor);

    for (const sx of [-8.8, 8.8]) {
      const subWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.4, 8.2, 46)), subTileMat);
      subWall.position.set(sx, 4.0, 0);
      subwayGroup.add(subWall);
      // Glowing LED route map strip running along tiled subway walls
      const routeStrip = this.makeSignMesh(
        { w: 1024, h: 160, bgTop: '#100824', bgBot: '#060312', border: '#52e0ff', title: 'SUBWAY SUPERTUBE · EXPRESS', subtitle: 'LOBBY -> CITY -> OCEANIC MALL -> SKYLINE', fontSize: 52, aniso: maxAniso },
        18, 1.35,
      );
      routeStrip.position.set(sx - Math.sign(sx) * 0.24, 4.6, 0);
      routeStrip.rotation.y = sx < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      subwayGroup.add(routeStrip);
    }

    // Skylight glass roof + chrome supertube ribs so city lights remain visible overhead
    const subSkyRoof = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(17.6, 46)), clearGlassMat);
    subSkyRoof.rotation.x = Math.PI * 0.5;
    subSkyRoof.position.set(0, 8.1, 0);
    subwayGroup.add(subSkyRoof);

    for (let rz = -20; rz <= 20; rz += 5) {
      const ribTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(17.6, 0.25, 0.28)), chromeMat);
      ribTop.position.set(0, 8.0, rz);
      subwayGroup.add(ribTop);
      const ribLed = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(17.2, 0.08, 0.08)),
        Math.abs(rz) % 10 === 0 ? cyanGlowMat : pinkGlowMat,
      );
      ribLed.position.set(0, 7.82, rz);
      subwayGroup.add(ribLed);
    }

    // Two sleek chrome/neon subway trains zooming past in opposite lanes
    for (let tr = 0; tr < 2; tr++) {
      const tGrp = new THREE.Group();
      const body = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 3.1, 18.0)), chromeMat);
      body.position.y = 1.65;
      tGrp.add(body);
      const stripe = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(2.86, 0.45, 17.8)),
        tr === 0 ? pinkGlowMat : cyanGlowMat,
      );
      stripe.position.y = 1.4;
      tGrp.add(stripe);
      const head = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, 0.5, 0.14)), goldGlowMat);
      head.position.set(0, 1.5, tr === 0 ? 9.05 : -9.05);
      tGrp.add(head);

      const tx = tr === 0 ? -4.8 : 4.8;
      tGrp.position.set(tx, 0.1, tr === 0 ? -12 : 12);
      subwayGroup.add(tGrp);
      this.subwayTrains.push({ group: tGrp, x: tx, z0: tr === 0 ? -18 : 18, speed: tr === 0 ? 34 : -34 });
    }

    // -------------------------------------------------------------------------
    // 5. UNDERWATER MALL (`z: -168 .. -214`, `y: -12.0 .. 0`)
    // -------------------------------------------------------------------------
    const mallGroup = new THREE.Group();
    mallGroup.position.set(0, -11.5, -190.0);
    this.root.add(mallGroup);

    const mallTileTex = this.createMallCausticFloorTexture(maxAniso);
    const mallFloor = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(24, 0.4, 46)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: mallTileTex, roughness: 0.16, metalness: 0.42 })),
    );
    mallFloor.position.set(0, -0.2, 0);
    mallGroup.add(mallFloor);

    // Translucent water surface ceiling shimmering overhead
    const waterCeiling = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(24, 46)), waterGlassMat);
    waterCeiling.rotation.x = Math.PI * 0.5;
    waterCeiling.position.set(0, 11.2, 0);
    mallGroup.add(waterCeiling);

    // Underwater glass storefronts & escalators
    for (const side of [-1, 1]) {
      const storeWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.4, 9.6, 44)), waterGlassMat);
      storeWall.position.set(side * 11.4, 4.8, 0);
      mallGroup.add(storeWall);

      const mallSign = this.makeSignMesh(
        {
          w: 720, h: 200, bgTop: '#08264c', bgBot: '#090928', border: '#54e8ff',
          title: side < 0 ? 'OCEANIC PLAZA' : 'SUBMERGED ARCADE',
          subtitle: 'LEVEL B2 · UNDERWATER MALL', fontSize: 56, aniso: maxAniso,
        },
        9.4, 2.5,
      );
      mallSign.position.set(side * 10.9, 6.2, -2);
      mallSign.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      mallGroup.add(mallSign);

      const gifFront = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(7.2, 4.0)), this.gifShaderMats[side < 0 ? 0 : 1]);
      gifFront.position.set(side * 10.9, 2.4, 5.5);
      gifFront.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      mallGroup.add(gifFront);

      // Slanted chrome & glowing cyan escalators
      const esc = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, 0.35, 11.0)), chromeMat);
      esc.position.set(side * 5.2, 3.2, 0);
      esc.rotation.x = -0.45;
      mallGroup.add(esc);
      const escLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.26, 0.12, 11.0)), side < 0 ? cyanGlowMat : pinkGlowMat);
      escLed.position.set(side * 5.2, 3.45, 0);
      escLed.rotation.x = -0.45;
      mallGroup.add(escLed);
    }

    this.underwaterCausticLight = new THREE.PointLight(0x46e6ff, 24, 48);
    this.underwaterCausticLight.position.set(0, 8.5, -190.0);
    this.root.add(this.underwaterCausticLight);

    // Rising translucent air bubbles inside underwater mall
    const bubGeo = this.trackGeo(new THREE.SphereGeometry(0.14, 8, 6));
    const bubMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xb6f4ff, transparent: true, opacity: 0.65 }),
    );
    this.underwaterBubbles = new THREE.InstancedMesh(bubGeo, bubMat, 160);
    for (let i = 0; i < 160; i++) {
      this.bubbleData.push({
        x: (rng() - 0.5) * 18,
        y0: rng() * 11,
        z: -170 - rng() * 42,
        speed: 2.2 + rng() * 2.8,
        s: 0.55 + rng() * 1.4,
      });
    }
    this.root.add(this.underwaterBubbles);

    // -------------------------------------------------------------------------
    // 6. GIANT IRIDESCENT BUTTERFLY RIDE OVER THE FILLED CITY (`y: 31, z: -238`)
    // -------------------------------------------------------------------------
    this.butterflyGroup = new THREE.Group();
    this.butterflyGroup.position.set(0, 31.0, -238.0);
    this.root.add(this.butterflyGroup);

    const thorax = new THREE.Mesh(
      this.trackGeo(new THREE.CapsuleGeometry(0.42, 3.2, 6, 12)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: 0x160a28, metalness: 0.72, roughness: 0.25 })),
    );
    thorax.rotation.x = Math.PI * 0.5;
    this.butterflyGroup.add(thorax);

    const wingTex = this.createMonarchWingTexture(maxAniso);
    const wingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: wingTex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      }),
    );
    const wingGeo = this.trackGeo(new THREE.PlaneGeometry(8.2, 6.4));
    this.wingL = new THREE.Group();
    this.wingR = new THREE.Group();
    const wingMeshL = new THREE.Mesh(wingGeo, wingMat);
    wingMeshL.rotation.x = -Math.PI * 0.5;
    wingMeshL.position.set(-4.1, 0, 0);
    this.wingL.add(wingMeshL);

    const wingMeshR = new THREE.Mesh(wingGeo, wingMat);
    wingMeshR.rotation.x = -Math.PI * 0.5;
    wingMeshR.scale.x = -1;
    wingMeshR.position.set(4.1, 0, 0);
    this.wingR.add(wingMeshR);

    this.butterflyGroup.add(this.wingL, this.wingR);
    const bflyGlow = new THREE.PointLight(0xff52d9, 16, 30);
    bflyGlow.position.set(0, 2.2, 0);
    this.butterflyGroup.add(bflyGlow);

    // -------------------------------------------------------------------------
    // 7. SPACE TRAVEL SEQUENCE (`y: 96, z: -278`, stars + night Earth, ZERO pink ball)
    // -------------------------------------------------------------------------
    const earthTex = this.createEarthNightTexture(maxAniso);
    this.earthGlobe = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(34.0, 42, 30)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          map: earthTex,
          emissiveMap: earthTex,
          emissive: new THREE.Color(0xb88eff),
          emissiveIntensity: 1.25,
          roughness: 0.34,
          metalness: 0.14,
        }),
      ),
    );
    this.earthGlobe.position.set(20, 96, -278);
    this.root.add(this.earthGlobe);

    const atmo = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(35.6, 36, 26)),
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x5aa8ff,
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
    this.satelliteGroup.position.set(-18, 98, -268);
    const satCore = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.4, 1.4, 1.8)), goldMat);
    const satPanel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.08, 1.8)), cyanGlowMat);
    this.satelliteGroup.add(satCore, satPanel);
    this.root.add(this.satelliteGroup);

    // 700 crisp stars filling upper space hemisphere (only prominent at high y > 65)
    const starGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.32, 0.32));
    const starMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xeaf4ff }));
    this.starMesh = new THREE.InstancedMesh(starGeo, starMat, 700);
    for (let i = 0; i < 700; i++) {
      const th = rng() * Math.PI * 2;
      const rad = 60 + rng() * 110;
      const sx = Math.cos(th) * rad;
      const sz = -278 + Math.sin(th) * rad;
      const sy = 68 + rng() * 95;
      this._tmpPos.set(sx, sy, sz);
      this._tmpQuat.identity();
      this._tmpScale.setScalar(0.6 + rng() * 1.6);
      this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
      this.starMesh.setMatrixAt(i, this._tmpMat);
    }
    this.starMesh.instanceMatrix.needsUpdate = true;
    this.root.add(this.starMesh);

    // -------------------------------------------------------------------------
    // 8. AIRPLANE WING + CONTINUOUSLY FLYING HOLLYWOOD SUNSHINE BLIMP (`z: -322`)
    // -------------------------------------------------------------------------
    const airplaneGroup = new THREE.Group();
    airplaneGroup.position.set(-9.2, 36.8, -298.0);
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
    this.blimpGroup.position.set(0, 38.5, -322.0);
    this.root.add(this.blimpGroup);

    const hullGeo = this.trackGeo(new THREE.SphereGeometry(1, 24, 16));
    hullGeo.scale(11.4, 3.85, 3.85);
    this.blimpGroup.add(
      new THREE.Mesh(hullGeo, this.trackMat(new THREE.MeshStandardMaterial({ color: 0xded4ff, metalness: 0.85, roughness: 0.22 }))),
    );
    const blimpTex = this.createSignTexture({
      w: 1280, h: 340, bgTop: '#240548', bgBot: '#0f021f', border: '#ffd670',
      title: 'HOLLYWOOD SUNSHINE', subtitle: 'SKYLINE AIRSHIP',
      fontSize: 82, aniso: maxAniso, titleColor: '#fff2ba',
    });
    const blimpMat = this.trackMat(new THREE.MeshBasicMaterial({ map: blimpTex }));
    const bannerGeo = this.trackGeo(new THREE.PlaneGeometry(13.8, 3.5));
    for (const s of [1, -1]) {
      const b = new THREE.Mesh(bannerGeo, blimpMat);
      b.position.set(0, 0, s * 3.9);
      b.rotation.y = s > 0 ? 0 : Math.PI;
      this.blimpGroup.add(b);
    }

    // Optional real dropped cigarette-pack texture slot (ONLY visible if user drops real asset — never faked!)
    this.blimpPackMat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: assets.brandTextures.hollywoodPack ?? null, transparent: true }),
    );
    this.blimpPackPlane = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(2.6, 3.8)), this.blimpPackMat);
    this.blimpPackPlane.position.set(-8.6, 0, 3.92);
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
    // 9. LIVE ARENA SHOW + EXECUTIVE PRODUCED BY ALEXANDER CLARK + CROWD SURF + lottydarko
    // -------------------------------------------------------------------------
    const showGroup = new THREE.Group();
    showGroup.position.set(0, 0, -350.0);
    this.root.add(showGroup);

    const stageDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(21, 1.9, 8.8)), darkMetalMat);
    stageDeck.position.set(0, 0.95, 0);
    showGroup.add(stageDeck);
    const stageRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(21.2, 0.16, 8.95)), pinkGlowMat);
    stageRim.position.set(0, 1.88, 0);
    showGroup.add(stageRim);

    for (const sx of [-8.8, 8.8]) {
      const spk = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.4, 5.4, 2.2)), darkMetalMat);
      spk.position.set(sx, 4.6, -1.2);
      showGroup.add(spk);
      const cone = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.8, 4.6, 0.18)), violetGlowMat);
      cone.position.set(sx, 4.6, 0.0);
      showGroup.add(cone);
    }

    const stageBackwall = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(16, 7.6)), this.gifShaderMats[2]);
    stageBackwall.position.set(0, 5.8, -3.4);
    showGroup.add(stageBackwall);

    // Real Lotty Performer (ZERO fake mannequin fallback!)
    this.stagePerformer = new ManActor(assets, maxAniso, { lotty: true, modelSlot: 'lotty', cloneMaterials: true });
    this.stagePerformer.root.position.set(0, 1.9, -0.8);
    this.stagePerformer.root.scale.setScalar(1.35);
    showGroup.add(this.stagePerformer.root);

    const alexBanner = this.makeSignMesh(
      {
        w: 1280, h: 280, bgTop: '#1a0634', bgBot: '#090216', border: '#ff52d9',
        title: 'ALEXANDER CLARK', subtitle: 'EXECUTIVE PRODUCED BY', subtitleTop: true,
        fontSize: 78, aniso: maxAniso,
      },
      12.4, 2.7,
    );
    alexBanner.position.set(0, 9.8, -2.1);
    showGroup.add(alexBanner);

    const beamGeo = this.trackGeo(new THREE.ConeGeometry(2.8, 19, 14, 1, true));
    beamGeo.translate(0, -9.5, 0);
    for (let b = 0; b < 6; b++) {
      const beam = new THREE.Mesh(
        beamGeo,
        this.trackMat(
          new THREE.MeshBasicMaterial({
            color: b % 2 === 0 ? 0xff42c8 : 0x9b44ff,
            transparent: true, opacity: 0.16, depthWrite: false,
            blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
          }),
        ),
      );
      beam.position.set(-7.5 + b * 3.0, 12.6, -1.2);
      this.laserBeams.push(beam);
      showGroup.add(beam);
    }
    const stageSpot = new THREE.SpotLight(0xff6ee2, 42, 34, 0.56, 0.5, 1.3);
    stageSpot.position.set(0, 13.5, -341);
    stageSpot.target.position.set(0, 3.2, -350);
    this.root.add(stageSpot, stageSpot.target);

    // Crowd-surfing real ManActor (ZERO fake mannequin!)
    this.surfActor = new ManActor(assets, maxAniso, { lotty: true, modelSlot: 'lotty', cloneMaterials: true });
    this.surfActor.root.position.set(0, 2.35, -366.5);
    this.surfActor.root.rotation.set(-Math.PI * 0.44, 0.15, 0);
    this.surfActor.root.scale.setScalar(1.22);
    this.root.add(this.surfActor.root);

    // Container for real loaded crowd-*.glb models across city, subway, pit, bleachers & court
    this.root.add(this.realCrowdContainer);

    const confGeo = this.trackGeo(new THREE.PlaneGeometry(0.16, 0.16));
    this.confettiMesh = new THREE.InstancedMesh(confGeo, pinkGlowMat, 110);
    for (let i = 0; i < 110; i++) {
      this.confettiData.push({
        x: ((i * 23) % 24) - 12,
        y0: (i * 0.7) % 12,
        z: -344 - ((i * 1.35) % 115),
        speed: 1.9 + (i % 5) * 0.6,
        ph: i * 0.85,
      });
    }
    this.root.add(this.confettiMesh);

    // lottydarko prism marquee (`z = -386`)
    this.lottyPrism = new THREE.Group();
    this.lottyPrism.position.set(0, 5.0, -386.0);
    this.root.add(this.lottyPrism);
    this.defaultLottyTex = this.createSignTexture({
      w: 1024, h: 420, bgTop: '#29064a', bgBot: '#090218', border: '#ff36d1',
      title: 'lottydarko', subtitle: 'RAINDROPS VISUAL', fontSize: 120, aniso: maxAniso, lowercase: true,
    });
    this.lottyFaceMat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: assets.brandTextures.lottydarko ?? this.defaultLottyTex, side: THREE.DoubleSide }),
    );
    const lottyFace = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(8.4, 3.45)), this.lottyFaceMat);
    this.lottyPrism.add(lottyFace);
    for (const s of [-1, 1]) {
      const fin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.2, 4.1, 0.18)), s < 0 ? pinkGlowMat : violetGlowMat);
      fin.position.set(s * 5.0, 0, 0);
      fin.rotation.z = s * -0.2;
      this.lottyPrism.add(fin);
    }

    // -------------------------------------------------------------------------
    // 10. VIP DINNER BOOTH + IG PHONE (mounts real baddie-*.glb ONLY; zero fake body!)
    // -------------------------------------------------------------------------
    const dinnerGroup = new THREE.Group();
    dinnerGroup.position.set(5.5, 0, -414.2);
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

    // Mount slot for real Meshy baddie-*.glb when loaded
    this.baddieMount.position.set(0, 0.45, -1.12);
    dinnerGroup.add(this.baddieMount);

    // Hovering luminous IG Live phone on sleek chrome stand + selfie flash
    this.igPhoneGroup = new THREE.Group();
    this.igPhoneGroup.position.set(0.32, 1.48, -0.45);
    dinnerGroup.add(this.igPhoneGroup);
    const phoneBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.58, 0.04)), darkMetalMat);
    const phoneScreen = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(0.28, 0.52)),
      this.trackMat(new THREE.MeshBasicMaterial({ map: this.createIgPhoneTexture(maxAniso) })),
    );
    phoneScreen.position.z = 0.025;
    this.igPhoneGroup.add(phoneBody, phoneScreen);
    this.igPhoneGroup.rotation.y = -0.32;

    this.igPhoneFlash = new THREE.PointLight(0xffb8f6, 12, 10);
    this.igPhoneFlash.position.set(0.32, 1.54, -0.38);
    dinnerGroup.add(this.igPhoneFlash);

    const dinerWarm = new THREE.PointLight(0xffb86b, 10, 11);
    dinerWarm.position.set(0, 2.8, 0);
    dinnerGroup.add(dinerWarm);

    // -------------------------------------------------------------------------
    // 11. LIVE COURTSIDE ARENA + RAINDROPS IN THE NIGHT SKYLINE FINALE
    // -------------------------------------------------------------------------
    const courtGroup = new THREE.Group();
    courtGroup.position.set(0, 0, -442.0);
    this.root.add(courtGroup);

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
    this.basketball.position.set(0, 1.2, -442.0);
    this.root.add(this.basketball);

    const ribbonMarquee = this.createMarqueeMesh('ARENA NIGHTS · LIVE', 'SOUTH LA COURTSIDE', 24, 1.4, maxAniso);
    for (const sx of [-12.2, 12.2]) {
      const b = ribbonMarquee.clone();
      b.position.set(sx, 0.72, 0);
      b.rotation.y = sx < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      courtGroup.add(b);
      for (let tier = 0; tier < 3; tier++) {
        const bleacher = new THREE.Mesh(boxGeo, darkMetalMat);
        bleacher.scale.set(2.4, 0.6, 24);
        bleacher.position.set(sx + Math.sign(sx) * (1.8 + tier * 1.9), 0.7 + tier * 0.75, 0);
        courtGroup.add(bleacher);
      }
    }

    const courtLight = new THREE.PointLight(0xffe0ff, 22, 42);
    courtLight.position.set(0, 12, -442);
    this.root.add(courtLight);

    // Monumental RAINDROPS IN THE NIGHT Finale Title (`z = -468`)
    this.finaleGroup = new THREE.Group();
    this.finaleGroup.position.set(0, 11.4, -468.0);
    this.root.add(this.finaleGroup);

    const finaleSign = this.makeSignMesh(
      {
        w: 1600, h: 360, bgTop: '#180530', bgBot: '#070112', border: '#ff42d6',
        title: 'RAINDROPS IN THE NIGHT', subtitle: 'A 3D VISUAL ALBUM', fontSize: 92, aniso: maxAniso,
      },
      18.5, 4.2,
    );
    const finaleFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(19.2, 4.7, 0.45)), goldMat);
    finaleFrame.position.z = -0.28;
    this.finaleGroup.add(finaleSign, finaleFrame);
    for (const fx of [-9.8, 9.8]) {
      const pylon = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 16.0, 0.42)), chromeMat);
      pylon.position.set(fx, -6.2, -0.35);
      this.finaleGroup.add(pylon);
    }

    // -------------------------------------------------------------------------
    // 12. TV IN THE DARK -> TV STATIC -> PITCH-BLACK EYE ROOM (`z: -494 .. -528`)
    // -------------------------------------------------------------------------
    const darkChamber = new THREE.Group();
    this.root.add(darkChamber);

    // Pitch-black blackout shell enclosing the TV & Eye Room seamlessly (zero wall/floor edge!)
    const voidMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide }));
    const blackShell = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(44, 34, 48)), voidMat);
    blackShell.position.set(0, 8, -512);
    darkChamber.add(blackShell);

    // Subtle dark-void gate curtain behind finale so camera flies cleanly into darkness
    this.darknessMask = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(28, 20, 0.3)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0x000000 })),
    );
    this.darknessMask.position.set(0, 6, -482);
    darkChamber.add(this.darknessMask);

    // Textured retro CRT Television in the dark (`z = -498`)
    const tvHousing = new THREE.Group();
    tvHousing.position.set(0, 2.9, -498.0);
    darkChamber.add(tvHousing);

    const crtPlasticTex = this.createCrtPlasticTexture(maxAniso);
    const crtPlasticMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: crtPlasticTex, roughness: 0.72, metalness: 0.14 }),
    );
    const tvBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.4, 3.3, 2.2)), crtPlasticMat);
    tvBody.position.z = -1.1;
    tvHousing.add(tvBody);

    // Subtle CRT static glow screen (facing camera at z = -497.9)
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
    tvGlow.position.set(0, 3.0, -495.5);
    darkChamber.add(tvGlow);

    // Pitch-black Eye Room behind the CRT static (`z: -512 .. -522`): eyes only, slanting wider toward viewer, plus Lotty spotlit!
    const eyeGraze = new THREE.DirectionalLight(0xc8bedc, 0.28);
    eyeGraze.position.set(0.4, 3.8, -504);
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

    // Big back wall of eyes (`z = -521`) + left/right walls slanting outward toward camera with larger foreground eyes
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 6; c++) {
        const ex = (c - 2.5) * 1.48;
        const ey = 0.65 + r * 1.06;
        const eGroup = this.spawnEyeDome(eyeBallGeo, eyeMats[(r + c) % 3], lidMat, 0.72, 0.46, 0.44);
        eGroup.group.position.set(ex, ey, -520.2);
        darkChamber.add(eGroup.group);
        this.introEyes.push(eGroup);
      }
    }
    for (const side of [-1, 1]) {
      for (let depth = 0; depth < 3; depth++) {
        const f = depth / 2;
        const ez = -518.5 + f * 6.0;
        const ex = side * (4.6 + f * 1.55); // flares outward as it comes forward
        const scale = 0.85 + f * 0.42; // gets bigger as it comes towards us
        for (let r = 0; r < 3; r++) {
          const eGroup = this.spawnEyeDome(eyeBallGeo, eyeMats[(r + depth) % 3], lidMat, 0.74 * scale, 0.48 * scale, 0.46 * scale);
          eGroup.group.position.set(ex, 0.85 + r * 1.28, ez);
          eGroup.group.rotation.y = side * (-Math.PI * 0.5 + 0.28);
          darkChamber.add(eGroup.group);
          this.introEyes.push(eGroup);
        }
      }
    }

    // Dedicated Lotty Spotlit in the dark Eye Room (real .vsplat ManActor)
    this.eyeRoomActor = new ManActor(assets, maxAniso, { lotty: true, modelSlot: 'lotty', cloneMaterials: true });
    this.eyeRoomActor.root.position.set(0, 0, -514.2);
    darkChamber.add(this.eyeRoomActor.root);

    const eyeSpot = new THREE.SpotLight(0xf6f0ea, 9.5, 10, 0.36, 0.75, 1.5);
    eyeSpot.position.set(0.6, 4.2, -510.8);
    eyeSpot.target.position.set(0, 1.0, -514.2);
    darkChamber.add(eyeSpot, eyeSpot.target);

    // Mount any preloaded real people GLBs right away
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
    const sig = [
      assets.crowdGlbs.map((m) => m.filename).join(','),
      assets.baddieGlbs.map((m) => m.filename).join(','),
      assets.status.brandTextureNames.empire ?? '',
      assets.status.brandTextureNames.hollywoodPack ?? '',
      assets.status.brandTextureNames.lottydarko ?? '',
    ].join('|');

    if (sig === this.lastPeopleSignature) return;
    this.lastPeopleSignature = sig;

    // Update optional authentic brand textures without ever faking them
    if (this.empireFaceMat) {
      this.empireFaceMat.map = assets.brandTextures.empire ?? this.defaultEmpireTex;
      this.empireFaceMat.needsUpdate = true;
    }
    if (this.blimpPackMat && this.blimpPackPlane) {
      this.blimpPackMat.map = assets.brandTextures.hollywoodPack ?? null;
      this.blimpPackMat.needsUpdate = true;
      this.blimpPackPlane.visible = Boolean(assets.brandTextures.hollywoodPack);
    }
    if (this.lottyFaceMat) {
      this.lottyFaceMat.map = assets.brandTextures.lottydarko ?? this.defaultLottyTex;
      this.lottyFaceMat.needsUpdate = true;
    }

    // Clear previous mounted real GLB crowd & baddie clones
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

      // Sidewalk pedestrians along city
      for (let i = 0; i < 16; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        mountClone(i, [side * 13.4, 0.22, -26 - i * 18], side > 0 ? -0.4 : 0.4, 'walk');
      }
      // Subway commuters
      for (let i = 0; i < 6; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        mountClone(i + 2, [side * 7.2, -8.3, -124 - i * 5.2], side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5, 'walk');
      }
      // Arena pit & bleachers
      for (let i = 0; i < 28; i++) {
        const row = Math.floor(i / 7);
        const col = i % 7;
        mountClone(i, [(col - 3) * 2.1, 0.02, -342 - row * 2.4], 0, 'cheer');
      }
      // Courtside players & bleacher spectators
      const players: [number, number][] = [[-2.4, -438], [1.9, -440], [-0.4, -444], [2.9, -446], [-3.0, -448]];
      players.forEach(([px, pz], idx) => mountClone(idx + 5, [px, 0.04, pz], idx % 2 === 0 ? 0.4 : -0.4, 'court'));
      for (let s = 0; s < 12; s++) {
        const side = s % 2 === 0 ? -1 : 1;
        mountClone(s + 8, [side * 14.0, 1.0 + (s % 3) * 0.75, -451 + Math.floor(s / 2) * 3.6], side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, 'cheer');
      }
    }

    if (assets.baddieGlbs.length > 0) {
      const bModel = cloneSkeleton(assets.baddieGlbs[0].scene) as THREE.Group;
      this.baddieMount.add(bModel);
    }
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.stagePerformer?.rebuildVisual(4);
    this.surfActor?.rebuildVisual(4);
    this.eyeRoomActor?.rebuildVisual(4);
    this.syncRealPeopleAndBrands(assets);
  }

  public update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    const cycleT = song.isSilence ? introTimeForSplineU(0.895) : song.time % INTRO_CYCLE_SEC;
    const u = evalWarpedIntroU(cycleT);
    const beat = song.beatPulse;
    const t = song.time;

    if (this.camRef && this.camRef.far !== 520) {
      this.camRef.far = 520;
      this.camRef.updateProjectionMatrix();
    }

    // Dynamic atmospheric sky/fog morph across City -> Underwater Mall -> Space -> Pitch-Dark Eye Room
    const inUnder = clamp01(1.0 - Math.abs((u - 0.405) / 0.042));
    const inSpace = clamp01(1.0 - Math.abs((u - 0.55) / 0.048));
    const inDarkRoom = smoothstep(0.915, 0.96, u);
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (this.scene.background instanceof THREE.Color) {
      this.workColor.copy(this.nightBg).lerp(this.underBg, inUnder * 0.92).lerp(this.spaceBg, inSpace * 0.92).lerp(this.darkEyeBg, inDarkRoom);
      this.scene.background.copy(this.workColor);
    }
    if (fog) {
      fog.color.copy(this.nightBg).lerp(this.underBg, inUnder * 0.95).lerp(this.spaceBg, inSpace * 0.92).lerp(this.darkEyeBg, inDarkRoom);
      fog.density = 0.0036 + inUnder * 0.011 - inSpace * 0.002 + inDarkRoom * 0.018;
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

    // 3. Drifting Rally Cars + Dirtbikes (confined inside city avenue z: -22 .. -128)
    for (let c = 0; c < this.rallyCars.length; c++) {
      const car = this.rallyCars[c];
      const offset = ((Math.abs(car.baseZ) - 22 + t * car.speed) % 106);
      const z = -22 - offset;
      const swayX = car.laneX + Math.sin(t * 2.5 + car.phase) * 1.1;
      const driftYaw = Math.cos(t * 2.5 + car.phase) * 0.22;
      car.group.position.set(swayX, 0.14 + Math.sin(t * 24 + c) * 0.015, z);
      car.group.rotation.y = driftYaw;
      car.trail.position.set(swayX, 0.22, z + 3.8);
      car.trail.rotation.y = driftYaw * 0.45;
      for (let w = 0; w < car.wheels.length; w++) {
        car.wheels[w].rotation.x = -t * car.speed * 1.4;
      }
      for (let p = 0; p < 12; p++) {
        const life = ((t * 4.5 + p * 0.19) % 1);
        this._tmpPos.set(swayX + (p % 2 === 0 ? -0.9 : 0.9), 0.18 + life * 0.85, z + 1.85 + life * 2.4);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(1.0 - life * 0.6);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        car.spray.setMatrixAt(p, this._tmpMat);
      }
      car.spray.instanceMatrix.needsUpdate = true;
    }

    for (let b = 0; b < this.dirtbikes.length; b++) {
      const bike = this.dirtbikes[b];
      const offset = ((Math.abs(bike.baseZ) - 22 + t * bike.speed) % 106);
      const z = -22 - offset;
      const swayX = bike.laneX + Math.sin(t * 3.1 + bike.phase) * 1.45;
      const bankRoll = -Math.cos(t * 3.1 + bike.phase) * 0.28;
      const wheeliePitch = Math.max(0, Math.sin(t * 2.2 + bike.phase)) * 0.34;
      bike.group.position.set(swayX, 0.18 + wheeliePitch * 0.35, z);
      bike.group.rotation.set(wheeliePitch, Math.cos(t * 3.1 + bike.phase) * 0.16, bankRoll);
      bike.trail.position.set(swayX, 0.28, z + 3.2);
      bike.wheelF.rotation.x = -t * bike.speed * 1.65;
      bike.wheelR.rotation.x = -t * bike.speed * 1.65;
      for (let p = 0; p < 10; p++) {
        const life = ((t * 5.2 + p * 0.21) % 1);
        this._tmpPos.set(swayX + Math.sin(p * 2.1) * 0.18, 0.2 + life * 0.75, z + 1.1 + life * 2.1);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(1.0 - life * 0.65);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        bike.spray.setMatrixAt(p, this._tmpMat);
      }
      bike.spray.instanceMatrix.needsUpdate = true;
    }

    // 4. High traffic + rain
    if (this.trafficMesh) {
      for (let i = 0; i < this.trafficData.length; i++) {
        const d = this.trafficData[i];
        let z = (d.z0 + t * d.speed) % 450;
        if (z > 0) z -= 450;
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

    // 5. Subway trains & Underwater Mall bubbles + caustic light
    for (let i = 0; i < this.subwayTrains.length; i++) {
      const tr = this.subwayTrains[i];
      let tz = ((tr.z0 + t * tr.speed + 22) % 44) - 22;
      if (tz < -22) tz += 44;
      tr.group.position.set(tr.x, 0.1, tz);
    }
    this.underwaterCausticLight.intensity = 18 + Math.sin(t * 4.2) * 6;
    if (this.underwaterBubbles) {
      for (let i = 0; i < this.bubbleData.length; i++) {
        const b = this.bubbleData[i];
        const by = -11.5 + ((b.y0 + t * b.speed) % 11.2);
        this._tmpPos.set(b.x + Math.sin(t * 2.5 + i) * 0.25, by, b.z);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(b.s);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.underwaterBubbles.setMatrixAt(i, this._tmpMat);
      }
      this.underwaterBubbles.instanceMatrix.needsUpdate = true;
    }

    // 6. Giant Butterfly wing flap + bank over filled city
    const flap = Math.sin(t * 6.2) * 0.44 + 0.12;
    this.wingL.rotation.z = flap;
    this.wingR.rotation.z = -flap;
    this.butterflyGroup.position.set(
      Math.sin(t * 0.9) * 1.8,
      30.8 + Math.sin(t * 2.2) * 0.65,
      -238.0 + Math.cos(t * 0.7) * 1.4,
    );
    this.butterflyGroup.rotation.z = -Math.cos(t * 0.9) * 0.14;

    // 7. EMPIRE, ARG, Space Earth + Satellite, Continuously Moving HOLLYWOOD SUNSHINE Blimp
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
      -322.0 - (1.0 - Math.cos(blimpAng)) * 12.0,
    );
    this.blimpGroup.rotation.y = Math.cos(blimpAng) * 0.16;
    this.blimpGroup.rotation.z = -Math.sin(blimpAng) * 0.05;
    for (let p = 0; p < this.blimpProps.length; p++) {
      this.blimpProps[p].rotation.x = t * 22.0;
    }

    // 8. Real Performers + Real Loaded Crowd GLBs (zero fake mannequins)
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
    if (this.surfActor) {
      this.surfActor.root.position.set(
        Math.sin(t * 2.1) * 0.55,
        2.35 + Math.sin(t * 5.2) * 0.18 + beat * 0.12,
        -366.5,
      );
      this.surfActor.setPose(
        { clipKind: 'standingIdle', stripHorizontalRootMotion: true, handReach: 0.65, shoulderBounce: 0.4, breath: 0.3 },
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

    // Lasers, confetti, basketball, lottydarko, IG flash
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
      -442.0 + Math.cos(t * 1.9) * 3.2,
    );
    this.lottyPrism.position.y = 5.0 + Math.sin(t * 2.6) * 0.18;
    this.lottyPrism.rotation.y = Math.sin(t * 1.1) * 0.1;

    this.igPhoneGroup.position.y = 1.48 + Math.sin(t * 2.2) * 0.04;
    const flashCycle = (t * 1.15) % 1.0;
    const flashBurst = Math.exp(-Math.pow((flashCycle - 0.2) / 0.07, 2));
    this.igPhoneFlash.intensity = 6.0 + flashBurst * 22.0;

    // 9. TV Static -> Eye Room transition + Eye tracking
    this.tvStaticMat.uniforms.uTime.value = t;
    this.tvStaticMat.uniforms.uMorph.value = smoothstep(0.955, 0.992, u);
    this.tvStaticScreen.visible = u < 0.995;

    for (let i = 0; i < this.introEyes.length; i++) {
      const e = this.introEyes[i];
      e.eyeball.rotation.y = Math.sin(t * 0.7 + e.phase) * 0.12;
      e.eyeball.rotation.x = Math.cos(t * 0.55 + e.phase) * 0.08;
    }

    // 10. Continuous C² Catmull-Rom flight with eased 360 rolls & flips
    if (this.camRef) {
      this.evaluateSmoothSplineCamera(u, this.camRef);
    }

    return {
      cameraOverride: true,
      focusDistance: u < 0.14 ? 8.5 : u > 0.94 ? 6.5 : 15.0,
      aperture: 0.06,
      exposure: u > 0.94 ? 1.24 : 1.15,
      starburstBoost: beat > 0.68 && u < 0.91 ? 0.32 : 0.06,
    };
  }

  private buildRallyCar(
    bodyHex: number,
    chromeMat: THREE.Material,
    darkMat: THREE.Material,
    maxAniso: number,
    idx: number,
  ): RallyCarRig {
    const grp = new THREE.Group();
    const liveryTex = this.createRallyLiveryTexture(bodyHex, maxAniso);
    const bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: liveryTex, roughness: 0.24, metalness: 0.58 }),
    );
    const glassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({ color: 0x160b2a, roughness: 0.08, metalness: 0.76, clearcoat: 1.0 }),
    );

    const chassis = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.94, 0.68, 4.15)), bodyMat);
    chassis.position.y = 0.52;
    const cabin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.56, 0.55, 1.95)), glassMat);
    cabin.position.set(0, 1.08, 0.15);
    const spoiler = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.85, 0.08, 0.36)), chromeMat);
    spoiler.position.set(0, 1.18, 1.82);
    grp.add(chassis, cabin, spoiler);

    const headMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff4d4 }));
    const tailMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xff2476 }));
    for (const sx of [-0.68, 0.68]) {
      const hl = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.34, 0.14, 0.08)), headMat);
      hl.position.set(sx, 0.56, -2.08);
      const tl = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.38, 0.14, 0.08)), tailMat);
      tl.position.set(sx, 0.62, 2.08);
      grp.add(hl, tl);
    }

    const wheels: THREE.Mesh[] = [];
    const wGeo = this.trackGeo(new THREE.CylinderGeometry(0.37, 0.37, 0.27, 12));
    wGeo.rotateZ(Math.PI * 0.5);
    for (const [wx, wz] of [[-0.98, -1.26], [0.98, -1.26], [-0.98, 1.26], [0.98, 1.26]] as const) {
      const w = new THREE.Mesh(wGeo, darkMat);
      w.position.set(wx, 0.37, wz);
      wheels.push(w);
      grp.add(w);
    }

    const sprayMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x9ce2ff, transparent: true, opacity: 0.45 }));
    const spray = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.14, 0.18)), sprayMat, 12);

    const trailMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: bodyHex, transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    const trail = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.5, 5.2)), trailMat);
    trail.rotation.x = -Math.PI * 0.5;

    return {
      group: grp,
      wheels,
      spray,
      trail,
      laneX: idx % 2 === 0 ? -4.2 : 4.2,
      baseZ: -30 - idx * 20,
      speed: 28 + idx * 4.2,
      phase: idx * 1.4,
    };
  }

  private buildDirtbike(
    paintHex: number,
    chromeMat: THREE.Material,
    darkMat: THREE.Material,
    maxAniso: number,
    idx: number,
  ): DirtbikeRig {
    const grp = new THREE.Group();
    const tex = this.createRallyLiveryTexture(paintHex, maxAniso);
    const paintMat = this.trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.32, metalness: 0.45 }));

    const frame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.48, 1.55)), paintMat);
    frame.position.set(0, 0.72, 0);
    const frontFender = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 0.08, 0.62)), paintMat);
    frontFender.position.set(0, 0.86, -0.78);
    frontFender.rotation.x = -0.25;
    const fork = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.92, 0.1)), chromeMat);
    fork.position.set(0, 0.78, -0.62);
    fork.rotation.x = 0.38;
    const bars = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.84, 0.06, 0.08)), chromeMat);
    bars.position.set(0, 1.16, -0.45);
    const exhaust = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.05, 0.07, 0.85, 8)), chromeMat);
    exhaust.rotation.x = Math.PI * 0.46;
    exhaust.position.set(0.18, 0.56, 0.55);

    const head = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.22, 0.18, 0.08)), this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfff8d8 })));
    head.position.set(0, 0.96, -0.78);
    const tail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 0.1, 0.08)), this.trackMat(new THREE.MeshBasicMaterial({ color: 0xff2878 })));
    tail.position.set(0, 0.88, 0.85);
    grp.add(frame, frontFender, fork, bars, exhaust, head, tail);

    const tireGeo = this.trackGeo(new THREE.TorusGeometry(0.32, 0.09, 8, 14));
    tireGeo.rotateY(Math.PI * 0.5);
    const wheelF = new THREE.Mesh(tireGeo, darkMat);
    wheelF.position.set(0, 0.38, -0.74);
    const wheelR = new THREE.Mesh(tireGeo, darkMat);
    wheelR.position.set(0, 0.38, 0.72);
    grp.add(wheelF, wheelR);

    const sprayMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x9ce2ff, transparent: true, opacity: 0.48 }));
    const spray = new THREE.InstancedMesh(this.trackGeo(new THREE.BoxGeometry(0.12, 0.12, 0.16)), sprayMat, 10);

    const trailMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xb642ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    const trail = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.45, 4.6)), trailMat);
    trail.rotation.x = -Math.PI * 0.5;

    return {
      group: grp,
      wheelF,
      wheelR,
      spray,
      trail,
      laneX: (idx % 2 === 0 ? -1.4 : 1.4) + (idx - 2) * 0.7,
      baseZ: -26 - idx * 18,
      speed: 31 + idx * 3.8,
      phase: idx * 1.15,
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
    const a = WAYPOINTS[segIdx];
    const b = WAYPOINTS[segIdx + 1];
    const span = Math.max(0.0001, b.u - a.u);
    const localU = clamp01((cu - a.u) / span);
    const curveU = clamp01((segIdx + localU) / (WAYPOINTS.length - 1));
    this.posCurve.getPoint(curveU, this._pOut);
    this.lookCurve.getPoint(curveU, this._lOut);
    const s = localU * localU * (3 - 2 * localU);

    cam.position.copy(this._pOut);
    cam.up.set(0, 1, 0);
    cam.lookAt(this._lOut);
    cam.rotateZ(THREE.MathUtils.degToRad(THREE.MathUtils.lerp(a.rollDeg, b.rollDeg, s)));

    const mm = THREE.MathUtils.lerp(a.mm, b.mm, s);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private createMarqueeMesh(
    title: string,
    subtitle: string,
    w: number,
    h: number,
    maxAniso: number,
  ): THREE.Mesh {
    const tex = this.createSignTexture({
      w: 1024, h: 320, bgTop: '#32040a', bgBot: '#140208', border: '#ff2e48',
      title, subtitle, fontSize: 78, aniso: maxAniso, titleColor: '#fff4d4',
    });
    const mat = this.trackMat(
      new THREE.ShaderMaterial({
        uniforms: { uMap: { value: tex }, uTime: { value: 0 }, uBeat: { value: 0 } },
        vertexShader: MARQUEE_VERT,
        fragmentShader: MARQUEE_FRAG,
        side: THREE.DoubleSide,
      }),
    );
    this.marqueeShaderMats.push(mat);
    return new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(w, h)), mat);
  }

  private makeSignMesh(
    opts: Parameters<RaindropsIntroSimulation['createSignTexture']>[0],
    w: number,
    h: number,
  ): THREE.Mesh {
    const tex = this.createSignTexture(opts);
    return new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(w, h)),
      this.trackMat(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })),
    );
  }

  private createEmpireBillboardTexture(maxAniso: number): THREE.CanvasTexture {
    const w = 1024;
    const h = 512;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;

    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#090414');
    bg.addColorStop(0.5, '#17082c');
    bg.addColorStop(1, '#080312');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#ff2e48';
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = '#ffd66b';
    ctx.lineWidth = 4;
    ctx.strokeRect(32, 32, w - 64, h - 64);

    // Official wordmark text only (no invented logo symbol/crest)
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#b460ff';
    ctx.shadowBlur = 24;
    ctx.font = '800 164px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('EMPIRE', w * 0.5, h * 0.48);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#ffd97a';
    ctx.font = '600 26px "IBM Plex Mono", monospace';
    ctx.fillText('DISTRIBUTION · RECORDS', w * 0.5, h * 0.77);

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
    ctx.fillStyle = '#110b1c';
    ctx.fillRect(0, 0, 512, 512);

    const rand = seededRand(812);
    for (let i = 0; i < 1800; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,44,96,0.09)' : 'rgba(130,68,255,0.07)';
      ctx.fillRect(rand() * 512, rand() * 512, 6 + rand() * 24, 2 + rand() * 5);
    }

    ctx.fillStyle = '#ffcf4d';
    ctx.fillRect(248, 0, 6, 512);
    ctx.fillRect(258, 0, 6, 512);
    ctx.fillStyle = 'rgba(240,245,255,0.55)';
    for (let x = 34; x < 480; x += 48) ctx.fillRect(x, 420, 26, 68);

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

  private createSignTexture(opts: {
    w: number;
    h: number;
    bgTop: string;
    bgBot: string;
    border: string;
    title: string;
    subtitle: string;
    fontSize: number;
    aniso: number;
    titleColor?: string;
    subtitleTop?: boolean;
    lowercase?: boolean;
  }): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = opts.w;
    cv.height = opts.h;
    const ctx = cv.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, 0, opts.h);
    grad.addColorStop(0, opts.bgTop);
    grad.addColorStop(1, opts.bgBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, opts.w, opts.h);

    ctx.strokeStyle = opts.border;
    ctx.lineWidth = Math.max(6, Math.round(opts.h * 0.03));
    ctx.strokeRect(10, 10, opts.w - 20, opts.h - 20);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const mainText = opts.lowercase ? opts.title : opts.title.toUpperCase();
    const hasSub = opts.subtitle.length > 0;
    const titleY = hasSub ? (opts.subtitleTop ? opts.h * 0.62 : opts.h * 0.44) : opts.h * 0.52;
    const subY = opts.subtitleTop ? opts.h * 0.26 : opts.h * 0.77;

    ctx.shadowColor = opts.border;
    ctx.shadowBlur = 20;
    ctx.fillStyle = opts.titleColor ?? '#ffffff';
    ctx.font = `800 ${opts.fontSize}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillText(mainText, opts.w * 0.5, titleY, opts.w * 0.9);
    ctx.shadowBlur = 0;

    if (hasSub) {
      ctx.fillStyle = '#e8c4ff';
      ctx.font = `600 ${Math.max(22, Math.round(opts.fontSize * 0.28))}px "IBM Plex Mono", monospace`;
      ctx.fillText(opts.subtitle, opts.w * 0.5, subY, opts.w * 0.88);
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = opts.aniso;
    this.disposableTexs.push(tex);
    return tex;
  }

  private createIgPhoneTexture(maxAniso: number): THREE.CanvasTexture {
    const cv = document.createElement('canvas');
    cv.width = 256;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    const bg = ctx.createLinearGradient(0, 0, 256, 512);
    bg.addColorStop(0, '#ff48ce');
    bg.addColorStop(0.5, '#7a2bff');
    bg.addColorStop(1, '#1b0736');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 512);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.strokeRect(14, 14, 228, 484);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath();
    ctx.arc(128, 444, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('IG LIVE', 128, 56);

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
  }
}
