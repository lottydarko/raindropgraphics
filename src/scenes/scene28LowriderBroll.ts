import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { BEAT_INTERVAL, SongState, TOTAL_DURATION, clamp01 } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import {
  LowriderSharedTextures,
  createLowriderSharedTextures,
} from '../engine/lowriderTextures';
import { HeroCarRig, createHeroCar } from '../engine/lowriderCarModel';

export const LOWRIDER_CYCLE_SEC = TOTAL_DURATION; // Full 3:47.8 (227.83s) non-repeating blockbuster race
const BLOCK_LEN = 36.0;
const BLOCK_COUNT = 16;
const BELT_LEN = BLOCK_LEN * BLOCK_COUNT; // 576m (-360m ahead to +216m behind cars!)
const CRUISE_SPEED_MPS = (BELT_LEN * 36) / LOWRIDER_CYCLE_SEC; // ~91.02 m/s (~203 mph blazing run, exact 36x belt seam!)
const CYCLE_OMEGA = (Math.PI * 2) / LOWRIDER_CYCLE_SEC;


function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const STORM_SKY_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const STORM_SKY_FRAG = `
  uniform sampler2D uSkyTex;
  uniform float uHasSkyTex;
  uniform float uTime;
  varying vec3 vDir;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * vnoise(p);
      p = p * 2.04 + vec2(17.1, 9.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float u = atan(d.z, d.x) / 6.2831853 + 0.5;
    float v = clamp(d.y * 0.5 + 0.5, 0.02, 0.98);
    float elev = max(0.0, d.y);

    // Apocalyptic swirling cyclone vortex anchored high above the distant -Z avenue
    vec3 vortexCenter = normalize(vec3(0.0, 0.34, -1.0));
    vec3 tangentRight = normalize(cross(vec3(0.0, 1.0, 0.0), vortexCenter));
    vec3 tangentUp = cross(vortexCenter, tangentRight);
    float px = dot(d, tangentRight);
    float py = dot(d, tangentUp);
    float frontMask = smoothstep(-0.15, 0.45, dot(d, vortexCenter));

    float vr = length(vec2(px, py * 1.15));
    float vAngle = atan(py, px);
    // Strong logarithmic spiral suction into the eye of the storm
    float swirlAngle = vAngle + 5.6 / (vr + 0.24) - uTime * 0.52;
    vec2 swirlUv = vec2(cos(swirlAngle) * vr * 3.8, sin(swirlAngle) * vr * 3.8);

    float stormArmA = fbm(swirlUv * 1.55 + vec2(uTime * 0.08, -uTime * 0.06));
    float stormArmB = fbm(swirlUv * 3.4 - vec2(uTime * 0.14, uTime * 0.10) + stormArmA * 1.1);
    float radialBands = smoothstep(0.22, 0.85, stormArmA * 0.62 + stormArmB * 0.38);

    // Deep obsidian-charcoal storm sky with swirling silver-ash storm arms & faint noir crimson rim
    vec3 voidBlack = vec3(0.002, 0.003, 0.005);
    vec3 cloudAsh = vec3(0.075, 0.088, 0.115);
    vec3 crimsonEdge = vec3(0.18, 0.009, 0.012);

    float upperMask = smoothstep(-0.04, 0.25, elev);
    vec3 col = mix(voidBlack, cloudAsh, radialBands * upperMask * (0.42 + 0.58 * frontMask));

    // Faint crimson horizon bleed & sinister red rim deep inside the cyclone clouds
    float horizon = exp(-abs(d.y - 0.03) * 5.2);
    float eyeGlow = exp(-vr * 4.5) * frontMask;
    col += crimsonEdge * (horizon * (0.28 + 0.45 * stormArmA) + eyeGlow * (0.45 + 0.55 * stormArmB));

    // Distant funnel atmospheric lightning flicker
    float zap = pow(max(0.0, sin(uTime * 1.45) * sin(uTime * 3.7 + 0.4) * sin(uTime * 6.3)), 10.0);
    col += vec3(0.58, 0.66, 0.80) * zap * exp(-vr * 3.0) * frontMask;

    if (uHasSkyTex > 0.5) {
      vec3 samp = texture2D(uSkyTex, vec2(u + vr * 0.08 * sin(swirlAngle), v)).rgb;
      float texLum = dot(samp, vec3(0.299, 0.587, 0.114));
      float peak = smoothstep(0.08, 0.58, texLum);
      vec3 texStorm = mix(vec3(0.008, 0.009, 0.012), vec3(0.15, 0.17, 0.21), peak);
      col = mix(col, texStorm + col * 0.45, 0.42 * upperMask);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

const CYCLONE_FUNNEL_VERT = `
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CYCLONE_FUNNEL_FRAG = `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uTwist;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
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

  void main() {
    // Rising helical cloud tendrils being pulled upward into the sky
    float spinU = vUv.x * 6.2831853 + vUv.y * uTwist - uTime * 2.4;
    vec2 np = vec2(spinU * 1.4, vUv.y * 5.2 - uTime * 1.35);
    float wisp1 = noise2(np);
    float wisp2 = noise2(np * 2.4 + vec2(uTime * 0.9, -uTime * 1.6));
    float density = smoothstep(0.28, 0.85, wisp1 * 0.6 + wisp2 * 0.4);

    float ndv = abs(dot(normalize(vNormalV), normalize(vViewDir)));
    float edgeFade = pow(ndv, 0.85);
    float vertFade = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));

    vec3 dustDark = vec3(0.08, 0.09, 0.12);
    vec3 rimCrimson = vec3(0.46, 0.024, 0.028);
    vec3 flashSilver = vec3(0.26, 0.29, 0.36);

    vec3 col = mix(dustDark, flashSilver, wisp2 * 0.72);
    col = mix(col, rimCrimson, smoothstep(0.35, 0.95, 1.0 - ndv) * 0.82 + (1.0 - vUv.y) * 0.35);

    float alpha = clamp(density * edgeFade * vertFade * uOpacity, 0.0, 0.92);
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

interface ConveyorBlock {
  group: THREE.Group;
  baseIdx: number;
  beaconSprites: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; localZ: number; phase: number }[];
}

interface VortexDebrisSlot {
  radiusBase: number;
  heightBase: number;
  angleOffset: number;
  angSpeed: number;
  riseSpeed: number;
  tumbleX: number;
  tumbleY: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

interface StreetDebrisSlot {
  x0: number;
  y0: number;
  z0: number;
  speedMult: number;
  windSensitivity: number;
  bobPhase: number;
  bobAmp: number;
  tumbleX: number;
  tumbleY: number;
  tumbleZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

interface TireSpraySlot {
  carIdx: number;
  wheelSide: -1 | 1;
  phase: number;
  spreadX: number;
  liftRate: number;
  driftBack: number;
  size: number;
}

interface CashStackSlot {
  x0: number;
  z0: number;
  fallPeriod: number;
  fallPhase: number;
  startY: number;
  driftZ: number;
  windMult: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  scale: number;
  restitution: number;
}

interface CashBillSlot {
  x0: number;
  z0: number;
  fallPeriod: number;
  fallPhase: number;
  startY: number;
  driftZ: number;
  flutterFreq: number;
  flutterAmp: number;
  spinY: number;
  scale: number;
}

interface SkyDebrisSlot {
  x0: number;
  z0: number;
  fallPeriod: number;
  fallPhase: number;
  startY: number;
  driftZ: number;
  windMult: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  sx: number;
  sy: number;
  sz: number;
  restitution: number;
}

interface VapeSlot {
  x0: number;
  z0: number;
  fallPeriod: number;
  fallPhase: number;
  startY: number;
  driftZ: number;
  windMult: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  scale: number;
  restitution: number;
}

// [hitSec, ampH, ampP, natFreq, dampRate, phaseSeed]
type BounceHit = [number, number, number, number, number, number];

export interface LowriderProofStatus {
  carsCount: number;
  boxGeometryPartsInCars: number;
  crowdCount: number;
  loadedSkyTexture: string | null;
  loadedAsphaltMaps: string[];
  loadedFacadeMaps: string[];
  wheelAnglesRad: [number, number, number];
  seamDeltaMeters: number;
  computerScreenActive: boolean;
}

function createCashTextures(): {
  faceTex: THREE.CanvasTexture;
  edgeTex: THREE.CanvasTexture;
} {
  // 1. Dark noir photoreal $100 currency bill face with tan bank strap
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#5f6f58';
  ctx.fillRect(0, 0, 256, 128);

  // Subtle weathered paper grain
  for (let i = 0; i < 650; i++) {
    const gx = (i * 73) % 256;
    const gy = (i * 41) % 128;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(20,30,18,0.14)' : 'rgba(215,224,202,0.10)';
    ctx.fillRect(gx, gy, 2, 1);
  }

  // Engraved dark ink border & oval vignette
  ctx.strokeStyle = '#253122';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 240, 112);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(14, 14, 228, 100);

  ctx.fillStyle = '#33402f';
  ctx.beginPath();
  ctx.ellipse(128, 64, 34, 42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1f291c';
  ctx.stroke();

  // Corner 100 numerals & guilloche seals
  ctx.fillStyle = '#1e281b';
  ctx.font = 'bold 18px serif';
  ctx.textAlign = 'left';
  ctx.fillText('100', 20, 32);
  ctx.textAlign = 'right';
  ctx.fillText('100', 236, 110);
  ctx.font = 'bold 15px serif';
  ctx.textAlign = 'left';
  ctx.fillText('100', 20, 110);
  ctx.textAlign = 'right';
  ctx.fillText('100', 236, 32);

  // Federal bank currency wrapper band across the fat stack
  ctx.fillStyle = '#b49862';
  ctx.fillRect(102, 0, 52, 128);
  ctx.fillStyle = '#3b2c15';
  ctx.fillRect(102, 0, 3, 128);
  ctx.fillRect(151, 0, 3, 128);
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('$10,000', 128, 68);

  const faceTex = new THREE.CanvasTexture(cv);
  faceTex.colorSpace = THREE.SRGBColorSpace;

  // 2. Stacked crisp layered bill edges + bank wrapper continuation
  const ev = document.createElement('canvas');
  ev.width = 128;
  ev.height = 64;
  const ectx = ev.getContext('2d')!;
  ectx.fillStyle = '#6f7965';
  ectx.fillRect(0, 0, 128, 64);
  for (let y = 0; y < 64; y += 2) {
    ectx.fillStyle = y % 4 === 0 ? '#2b3326' : '#8d9680';
    ectx.fillRect(0, y, 128, 1);
  }
  ectx.fillStyle = '#b49862';
  ectx.fillRect(46, 0, 36, 64);
  ectx.fillStyle = '#3b2c15';
  ectx.fillRect(46, 0, 2, 64);
  ectx.fillRect(80, 0, 2, 64);

  const edgeTex = new THREE.CanvasTexture(ev);
  edgeTex.colorSpace = THREE.SRGBColorSpace;
  return { faceTex, edgeTex };
}

function createVapeTextures(): {
  bodyTex: THREE.CanvasTexture;
  screenTex: THREE.CanvasTexture;
} {
  // 1. Vibrant Bright Yellow Geek Bar Pulse acrylic/metallic shell wrap
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 128, 0);
  grad.addColorStop(0.0, '#eab000');
  grad.addColorStop(0.28, '#ffd900');
  grad.addColorStop(0.55, '#ffea3a');
  grad.addColorStop(0.82, '#ffcf00');
  grad.addColorStop(1.0, '#d89b00');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);

  // Subtle side seam & glossy highlight band
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(20, 0, 10, 256);
  ctx.fillStyle = 'rgba(130,82,0,0.38)';
  ctx.fillRect(0, 48, 128, 4);
  ctx.fillRect(0, 224, 128, 3);

  // Signature curved glossy black smart-screen window on front wrap
  ctx.fillStyle = '#07080d';
  ctx.beginPath();
  ctx.roundRect(24, 62, 80, 146, 22);
  ctx.fill();
  ctx.strokeStyle = '#ffec6e';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Digital Geek Bar Pulse telemetry dots & cyan/gold bar inside screen
  ctx.fillStyle = '#00e5ff';
  ctx.beginPath();
  ctx.arc(64, 112, 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('99', 64, 118);
  ctx.fillStyle = '#ffd500';
  ctx.fillRect(42, 148, 44, 8);
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(42, 166, 36, 8);

  const bodyTex = new THREE.CanvasTexture(cv);
  bodyTex.colorSpace = THREE.SRGBColorSpace;

  // 2. Dedicated high-contrast black smart-screen glass texture for hero Geek Bar
  const sv = document.createElement('canvas');
  sv.width = 128;
  sv.height = 256;
  const sctx = sv.getContext('2d')!;
  sctx.fillStyle = '#05060a';
  sctx.fillRect(0, 0, 128, 256);
  sctx.strokeStyle = '#00e5ff';
  sctx.lineWidth = 4;
  sctx.beginPath();
  sctx.arc(64, 96, 28, 0, Math.PI * 2);
  sctx.stroke();
  sctx.fillStyle = '#ffe119';
  sctx.font = 'bold 28px monospace';
  sctx.textAlign = 'center';
  sctx.fillText('100', 64, 105);
  sctx.fillStyle = '#00e5ff';
  sctx.fillRect(30, 152, 68, 12);
  sctx.fillStyle = '#ffaa00';
  sctx.fillRect(30, 178, 54, 12);
  sctx.fillStyle = '#ff3848';
  sctx.beginPath();
  sctx.arc(64, 218, 8, 0, Math.PI * 2);
  sctx.fill();

  const screenTex = new THREE.CanvasTexture(sv);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  return { bodyTex, screenTex };
}

function createGeekBarChassisGeo(): THREE.BufferGeometry {
  // Smooth pebble-oval extruded chassis matching a Geek Bar Pulse silhouette
  const w = 0.021;
  const d = 0.011;
  const shape = new THREE.Shape();
  shape.moveTo(-w + d, -d);
  shape.lineTo(w - d, -d);
  shape.absarc(w - d, 0, d, -Math.PI * 0.5, Math.PI * 0.5, false);
  shape.lineTo(-w + d, d);
  shape.absarc(-w + d, 0, d, Math.PI * 0.5, Math.PI * 1.5, false);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.078,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 4,
    curveSegments: 14,
  });
  geo.rotateX(-Math.PI * 0.5);
  geo.center();
  return geo;
}

function createRedGlowSpriteTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 128;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(255, 65, 50, 0.95)');
  g.addColorStop(0.25, 'rgba(220, 18, 22, 0.65)');
  g.addColorStop(0.62, 'rgba(130, 8, 12, 0.18)');
  g.addColorStop(1.0, 'rgba(40, 2, 4, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * 28. ENDLESS LOWRIDER B-ROLL — Nocturnal Cyclone Ride & Cascading Red Lights (People-Free / Sign-Free)
 *
 *  0.0 .. 24.0s : Pure moody, dark rain-drenched boulevard cruise with 3 parametric lowriders covered in
 *                 glistening condensation droplets. No people, no highway signs, no computer screen.
 *                 Varied dark brutalist/glass/brick/corrugated city facades recede into darkness while
 *                 rhythmic red lights cascade across wet black asphalt & curved bodywork, and a colossal
 *                 apocalyptic cyclone vortex sucks distant debris skyward ahead.
 */
export class LowriderBrollSimulation implements RoomSimulation {
  public readonly id = 28;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private beltGroup = new THREE.Group();
  private heroGroup = new THREE.Group();
  private cycloneGroup = new THREE.Group();
  private blocks: ConveyorBlock[] = [];
  private cars: { rig: HeroCarRig; laneX: number; baseZ: number; phase: number }[] = [];

  private textures!: LowriderSharedTextures;
  private roadMat!: THREE.MeshPhysicalMaterial;
  private roadCascadeUniform = { value: 0 };
  private sidewalkMat!: THREE.MeshStandardMaterial;
  private facadeMats: THREE.MeshStandardMaterial[] = [];
  private roofCapMat!: THREE.MeshStandardMaterial;
  private darkSteelMat!: THREE.MeshStandardMaterial;
  private crimsonLedMat!: THREE.MeshBasicMaterial;
  private redGlowTex!: THREE.CanvasTexture;

  private sweepingRedLights: { light: THREE.PointLight; sideX: number; phase: number }[] = [];

  private skyMat!: THREE.ShaderMaterial;
  private funnelMats: THREE.ShaderMaterial[] = [];
  private debrisInst: THREE.InstancedMesh | null = null;
  private debrisSlots: VortexDebrisSlot[] = [];
  private streetDebrisInst: THREE.InstancedMesh | null = null;
  private streetDebrisSlots: StreetDebrisSlot[] = [];
  private cashStacksInst: THREE.InstancedMesh | null = null;
  private cashStackSlots: CashStackSlot[] = [];
  private cashBillsInst: THREE.InstancedMesh | null = null;
  private cashBillSlots: CashBillSlot[] = [];
  private skyDebrisInst: THREE.InstancedMesh | null = null;
  private skyDebrisSlots: SkyDebrisSlot[] = [];
  private vapesInst: THREE.InstancedMesh | null = null;
  private vapeSlots: VapeSlot[] = [];
  private heroSmackVape: THREE.Group | null = null;
  private sprayInst: THREE.InstancedMesh | null = null;
  private spraySlots: TireSpraySlot[] = [];

  private carCtrlPts: THREE.Vector3[][] = [[], [], []];
  private camPosCurve!: THREE.CatmullRomCurve3;
  private camLookCurve!: THREE.CatmullRomCurve3;
  private camFovKeyframes: number[] = [];
  private camFocusCarKeyframes: number[] = [];
  private bounceEvents: BounceHit[][] = [[], [], []];
  private smoothFocusDist = 7.5;
  private cashFaceMat!: THREE.MeshStandardMaterial;
  private cashEdgeMat!: THREE.MeshStandardMaterial;
  private vapeMat!: THREE.MeshPhysicalMaterial;
  private vapeScreenMat!: THREE.MeshPhysicalMaterial;
  private vapeGoldMat!: THREE.MeshStandardMaterial;
  private readonly _tmpCamPos = new THREE.Vector3();
  private readonly _tmpCamLook = new THREE.Vector3();
  private readonly _tmpCamFwd = new THREE.Vector3();
  private readonly _tmpCamRight = new THREE.Vector3();
  private readonly _tmpCamUp = new THREE.Vector3();
  private readonly _tmpCarXs: [number, number, number] = [0, -3.5, 3.5];
  private readonly _tmpCarZs: [number, number, number] = [-18.8, -12.4, -6.2];
  private readonly _tmpFocusTarget = new THREE.Vector3();

  private rainMesh: THREE.InstancedMesh | null = null;
  private rainData: { x: number; y0: number; z: number; speed: number }[] = [];

  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;
  private maxAniso = 4;
  private lastAssetSig = '';
  private disposed = false;

  private lastLoadedSky: string | null = null;
  private lastAsphaltMaps: string[] = [];
  private lastFacadeMaps: string[] = [];

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];

  private readonly _tmpMat = new THREE.Matrix4();
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpEuler = new THREE.Euler();
  private readonly _tmpScale = new THREE.Vector3(1, 1, 1);

  public init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.disposed = false;
    this.scene = scene;
    this.camRef = camera;
    this.origCamFar = camera.far;
    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4);

    camera.far = 480;
    camera.fov = 38;
    camera.updateProjectionMatrix();

    // Pitch-dark film-noir obsidian backdrop — horizon fog reaches well past trailing +216m city blocks
    scene.background = new THREE.Color(0x010102);
    scene.fog = new THREE.FogExp2(0x020203, 0.0086);
    scene.add(this.root);

    this.textures = createLowriderSharedTextures(this.maxAniso);
    this.redGlowTex = createRedGlowSpriteTex();
    this.disposableTexs.push(this.redGlowTex);
    this.facadeMats = [];
    this.funnelMats = [];
    this.sweepingRedLights = [];

    // 1. Apocalyptic Swirling Cyclone Storm Skydome
    this.skyMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: STORM_SKY_VERT,
        fragmentShader: STORM_SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uSkyTex: { value: null },
          uHasSkyTex: { value: 0 },
          uTime: { value: 0 },
        },
      }),
    );
    const skySphere = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(320, 36, 24)), this.skyMat);
    skySphere.name = 'LowriderStormSky';
    this.root.add(skySphere);

    // 2. Deep Noir City Lighting — ink-black shadows, crisp moonlight wet highlights, subtle red rim
    this.root.add(new THREE.HemisphereLight(0x101620, 0x010102, 0.11));
    const moonKey = new THREE.DirectionalLight(0x8ea4c4, 0.44);
    moonKey.position.set(18, 28, 12);
    this.root.add(moonKey);
    const cycloneRim = new THREE.DirectionalLight(0x5a060c, 0.34);
    cycloneRim.position.set(-16, 22, -48);
    this.root.add(cycloneRim);

    // Restrained red lights barely grazing wet clearcoat beads & asphalt pools
    for (let i = 0; i < 3; i++) {
      const sideX = i === 0 ? -5.6 : i === 1 ? 5.6 : 0.0;
      const pl = new THREE.PointLight(0xb80a14, i === 2 ? 3.2 : 4.6, 15, 1.85);
      pl.position.set(sideX, i === 2 ? 4.2 : 2.2, -8);
      this.root.add(pl);
      this.sweepingRedLights.push({ light: pl, sideX, phase: i * 0.34 });
    }

    // 3. Pure Dark Obsidian Wet Mirror Asphalt with Crisp Rain Puddle Reflections
    this.roadMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: this.textures.wetAsphaltMap,
        roughnessMap: this.textures.wetAsphaltRoughness,
        normalMap: this.textures.wetAsphaltNormal,
        normalScale: new THREE.Vector2(1.05, 1.05),
        color: 0x0b0c10,
        roughness: 0.075,
        metalness: 0.36,
        clearcoat: 1.0,
        clearcoatRoughness: 0.024,
        ior: 1.62,
        reflectivity: 1.0,
        envMapIntensity: 1.9,
      }),
    );
    this.roadMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCascadeOffset = this.roadCascadeUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vRoadWorldPos;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uCascadeOffset;
          varying vec3 vRoadWorldPos;`,
        )
        .replace(
          '#include <dithering_fragment>',
          `float laneDistL = abs(vRoadWorldPos.x + 8.6);
          float laneDistR = abs(vRoadWorldPos.x - 8.6);
          float curbGlow = exp(-laneDistL * 0.56) + exp(-laneDistR * 0.56);
          float zTravel = vRoadWorldPos.z - uCascadeOffset;
          float band = pow(0.5 + 0.5 * sin(zTravel * 0.523598), 3.0);
          float puddleNoise = sin(vRoadWorldPos.x * 1.35 + sin(zTravel * 0.28) * 1.8) * cos(zTravel * 0.42);
          float puddleSheet = smoothstep(0.05, 0.72, puddleNoise);
          // Crisp wet raindrop ripple shimmer inside slick dark puddles
          float ripple = pow(0.5 + 0.5 * sin(length(fract(vec2(vRoadWorldPos.x * 0.9, zTravel * 0.45)) - 0.5) * 34.0 - uCascadeOffset * 0.18), 6.0);
          vec3 viewDirR = normalize(cameraPosition - vRoadWorldPos);
          float fresnelWet = pow(1.0 - max(0.0, viewDirR.y), 4.2);
          // Keep asphalt ink-black while wet puddles catch crisp rain-slick & barely-there crimson reflections
          gl_FragColor.rgb *= 0.48;
          vec3 wetMoonSheen = vec3(0.075, 0.095, 0.13) * fresnelWet * (0.28 + 0.72 * puddleSheet) + vec3(0.035, 0.045, 0.065) * ripple * puddleSheet;
          vec3 redCascade = vec3(0.052, 0.0018, 0.003) * (curbGlow * (0.3 + 0.7 * band) + puddleSheet * 0.14 * smoothstep(9.5, 2.2, abs(vRoadWorldPos.x)));
          gl_FragColor.rgb += wetMoonSheen + redCascade;
          #include <dithering_fragment>`,
        );
    };

    this.sidewalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x030305,
        roughness: 0.22,
        metalness: 0.28,
        normalMap: this.textures.wetAsphaltNormal,
        normalScale: new THREE.Vector2(0.45, 0.45),
      }),
    );

    const texSets = [
      this.textures.facadeGlass,
      this.textures.facadeLoft,
      this.textures.facadeRibbedConcrete,
      this.textures.facadeIndustrialSteel,
    ];
    for (let m = 0; m < texSets.length; m++) {
      const ts = texSets[m];
      this.facadeMats.push(
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: m === 2 ? 0x4c5058 : 0x3e424a,
            map: ts.map,
            emissiveMap: ts.emissiveMap,
            emissive: new THREE.Color(0xffffff),
            emissiveIntensity: 0.06, // dark brooding noir towers
            roughnessMap: ts.roughnessMap,
            roughness: m === 0 ? 0.20 : 0.48,
            metalness: m === 3 ? 0.64 : 0.34,
          }),
        ),
      );
    }

    this.roofCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x020304, roughness: 0.92, metalness: 0.16 }),
    );
    this.darkSteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0b0d11, roughness: 0.28, metalness: 0.86 }),
    );
    this.crimsonLedMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x78060c }));

    const cashTex = createCashTextures();
    this.disposableTexs.push(cashTex.faceTex, cashTex.edgeTex);
    this.cashFaceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: cashTex.faceTex,
        color: 0xaab49e,
        roughness: 0.78,
        metalness: 0.05,
        emissive: new THREE.Color(0x0c140e),
        emissiveIntensity: 0.18,
      }),
    );
    this.cashEdgeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: cashTex.edgeTex,
        color: 0x9aa48f,
        roughness: 0.82,
        metalness: 0.04,
        emissive: new THREE.Color(0x0a100c),
        emissiveIntensity: 0.14,
      }),
    );

    const vapeTex = createVapeTextures();
    this.disposableTexs.push(vapeTex.bodyTex, vapeTex.screenTex);
    this.vapeMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: vapeTex.bodyTex,
        color: 0xffdf1a,
        roughness: 0.18,
        metalness: 0.22,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        emissive: new THREE.Color(0x4a3800),
        emissiveIntensity: 0.42,
      }),
    );
    this.vapeScreenMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        map: vapeTex.screenTex,
        color: 0x101218,
        roughness: 0.04,
        metalness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        emissiveMap: vapeTex.screenTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 1.15,
      }),
    );
    this.vapeGoldMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffc400,
        roughness: 0.24,
        metalness: 0.86,
        emissive: new THREE.Color(0x302200),
        emissiveIntensity: 0.25,
      }),
    );

    // 4. Endless 12-Block Varied Dark Metropolis Belt (NO highway signs, NO people!)
    this.root.add(this.beltGroup);
    this.buildModularCityBelt();

    // 5. Three Hero Parametric Lowriders with Heavy Wet Condensation (Zero BoxGeometry, Zero Drivers!)
    this.root.add(this.heroGroup);
    const carConfigs: {
      variant: 'obsidian' | 'satin-crimson' | 'gunmetal';
      wheelStyle: 'wire-whitewall' | 'deep-dish' | 'turbine';
      laneX: number;
      baseZ: number;
      phase: number;
      spots: boolean;
    }[] = [
      { variant: 'obsidian', wheelStyle: 'wire-whitewall', laneX: 0.0, baseZ: -6.4, phase: 0.0, spots: true },
      { variant: 'satin-crimson', wheelStyle: 'deep-dish', laneX: -3.45, baseZ: -12.6, phase: 1.4, spots: false },
      { variant: 'gunmetal', wheelStyle: 'wire-whitewall', laneX: 3.5, baseZ: -14.4, phase: 2.7, spots: false },
    ];
    this.cars = carConfigs.map((cfg) => {
      const rig = createHeroCar({
        variant: cfg.variant,
        wheelStyle: cfg.wheelStyle,
        textures: this.textures,
        enableSpotLights: cfg.spots,
        enableUnderglowLight: true,
      });
      rig.root.name = `HeroLowrider_${cfg.variant}`;
      rig.root.userData = { checkerRole: 'lowrider', supportType: 'grounded', variant: cfg.variant };
      rig.root.position.set(cfg.laneX, 0, cfg.baseZ);
      this.heroGroup.add(rig.root);
      return { rig, laneX: cfg.laneX, baseZ: cfg.baseZ, phase: cfg.phase };
    });

    // 5b. Full 3:47.8 (227.83s) 76-Beat Blockbuster Street Race Choreography (zero repeated beats!)
    this.buildFullRaceChoreography();

    // 6. Distant Swirling Cyclone + Flying Sky Debris + Falling Fat Cash Stacks + Loose Bills + Street Debris + Tire Mist
    this.buildApocalypseCyclone();
    this.buildStreetDebris();
    this.buildFallingCashAndSkyDebris();
    this.buildTireSpray();

    // 7. Wind-Sheared High-Speed Rain Streaks
    this.buildRainStreaks();

    this.syncAssets(assets);
  }

  private buildFullRaceChoreography(): void {
    // 114 intense ~2.0s AI-strategized racing beats across 0..227.83s (rapid overtakes, draft slingshots,
    // defensive blocks, 3-wide sprints, zero repeated beats, and camera chasing whoever is catching P1!)
    const N = 114;
    const rng = seededRand(28099);

    // Safe 3-car formation templates (car widths 2.1m, lengths 5.25m):
    // Depth tiers: F=-19.2, M=-12.6, R=-6.0 (dz = 6.6m > 5.3m)
    // Side lanes: L2=-4.3, L1=-3.5, C=0.0, R1=+3.5, R2=+4.3 (dx >= 3.5m > 2.2m)
    interface CarSlot { x: number; z: number }
    const formations: [CarSlot, CarSlot, CarSlot][] = [
      // 0: Tight staggered chevron behind Obsidian P1
      [{ x: 0.0, z: -18.8 }, { x: -3.5, z: -12.4 }, { x: 3.5, z: -6.2 }],
      // 1: Wide 3-wide drag battle (Obsidian left, Crimson mid P1, Gunmetal right)
      [{ x: -4.2, z: -14.2 }, { x: 0.0, z: -15.0 }, { x: 4.2, z: -13.6 }],
      // 2: Left-gutter draft attack + outside flanker
      [{ x: -3.6, z: -18.8 }, { x: -3.7, z: -12.0 }, { x: 3.6, z: -14.0 }],
      // 3: Crimson slingshots right into P1, Obsidian drafts center
      [{ x: 0.0, z: -12.5 }, { x: 3.6, z: -19.2 }, { x: -3.8, z: -6.4 }],
      // 4: Middle split — Obsidian threads gap between flanking rivals
      [{ x: 0.0, z: -18.6 }, { x: -4.1, z: -13.0 }, { x: 4.1, z: -12.2 }],
      // 5: Gunmetal steals right-curb P1 lead, Obsidian counter-attacks left
      [{ x: -3.5, z: -13.0 }, { x: 0.2, z: -6.2 }, { x: 3.8, z: -19.2 }],
      // 6: Diagonal echelon drift sweep right-to-left
      [{ x: 3.8, z: -18.8 }, { x: 0.0, z: -12.6 }, { x: -3.9, z: -6.2 }],
      // 7: 3-wide reverse split (Gunmetal P1 center, Obsidian right, Crimson left)
      [{ x: 4.2, z: -15.2 }, { x: -4.2, z: -14.0 }, { x: 0.0, z: -16.2 }],
      // 8: Twin-lane bumper lock right + Gunmetal leading outer right
      [{ x: 3.6, z: -12.4 }, { x: -3.6, z: -13.8 }, { x: 3.5, z: -19.0 }],
      // 9: Obsidian sweeps wide into center P1 ahead of twin pursuers
      [{ x: 0.0, z: -19.2 }, { x: -3.5, z: -6.4 }, { x: 3.5, z: -12.6 }],
      // 10: High-pressure center sandwich (Crimson P1, Obsidian pressing right)
      [{ x: 3.6, z: -14.2 }, { x: 0.0, z: -19.0 }, { x: -3.8, z: -11.8 }],
      // 11: Wide outer pincer (Obsidian & Gunmetal front flanks, Crimson surging center)
      [{ x: -4.1, z: -18.6 }, { x: 0.0, z: -11.8 }, { x: 4.1, z: -18.2 }],
    ];

    const carWps: THREE.Vector3[][] = [[], [], []];
    const camPosWps: THREE.Vector3[] = [];
    const camLookWps: THREE.Vector3[] = [];
    this.camFovKeyframes = [];
    this.camFocusCarKeyframes = [];
    this.bounceEvents = [[], [], []];

    const isTransitionSafe = (prev: CarSlot[], next: CarSlot[]): boolean => {
      for (let a = 0; a < 3; a++) {
        for (let b = a + 1; b < 3; b++) {
          for (let s = 0; s <= 12; s++) {
            const f = s / 12;
            const xa = THREE.MathUtils.lerp(prev[a].x, next[a].x, f);
            const za = THREE.MathUtils.lerp(prev[a].z, next[a].z, f);
            const xb = THREE.MathUtils.lerp(prev[b].x, next[b].x, f);
            const zb = THREE.MathUtils.lerp(prev[b].z, next[b].z, f);
            if (Math.abs(xa - xb) < 3.25 && Math.abs(za - zb) < 6.55) {
              return false;
            }
          }
        }
      }
      return true;
    };

    // AI Competitive Race Strategist: selects next tactical formation based on draft slingshots,
    // defensive lane blocks, lead challenges, and 3-wide drag battles (zero repeats).
    const formSeq: number[] = [0];
    let targetChallenger = 1; // rotates AI tactical spotlight across rivals
    for (let k = 1; k < N; k++) {
      const prevIdx = formSeq[k - 1];
      const prev2Idx = k >= 2 ? formSeq[k - 2] : -1;
      const prev = formations[prevIdx];

      // Identify current P1 leader (most negative Z)
      let p1Car = 0;
      for (let c = 1; c < 3; c++) {
        if (prev[c].z < prev[p1Car].z) p1Car = c;
      }
      if (k % 3 === 0) targetChallenger = (p1Car + 1 + (k % 2)) % 3;

      const scored: { fIdx: number; score: number }[] = [];
      for (let fIdx = 0; fIdx < formations.length; fIdx++) {
        if (fIdx === prevIdx || fIdx === prev2Idx) continue;
        const cand = formations[fIdx];
        if (!isTransitionSafe(prev, cand)) continue;
        if (k === N - 1 && !isTransitionSafe(cand, formations[0])) continue;

        let score = rng() * 0.45;
        // Strategy 1: Reward aggressive forward surge by challenger trying to catch P1
        const challengerAdvance = prev[targetChallenger].z - cand[targetChallenger].z;
        if (challengerAdvance > 2.0) score += 2.2;
        // Strategy 2: Reward true P1 lead swaps & wheel-to-wheel close battles
        let nextP1 = 0;
        for (let c = 1; c < 3; c++) {
          if (cand[c].z < cand[nextP1].z) nextP1 = c;
        }
        if (nextP1 !== p1Car) score += 1.65;
        // Strategy 3: Reward lateral drift switches (lane changes across wet asphalt)
        let lateralEnergy = 0;
        for (let c = 0; c < 3; c++) lateralEnergy += Math.abs(cand[c].x - prev[c].x);
        score += Math.min(2.4, lateralEnergy * 0.28);
        // Strategy 4: Bias 3-wide drag sprints during high-intensity song sections
        const beatTime = (k / N) * LOWRIDER_CYCLE_SEC;
        if (((beatTime >= 43 && beatTime <= 52) || (beatTime >= 72 && beatTime <= 83) || (beatTime >= 191 && beatTime <= 200)) && (fIdx === 1 || fIdx === 7 || fIdx === 11)) {
          score += 1.8;
        }
        scored.push({ fIdx, score });
      }
      scored.sort((a, b) => b.score - a.score);
      const topPool = scored.slice(0, Math.min(3, scored.length));
      const chosen =
        topPool.length > 0
          ? topPool[Math.floor(rng() * topPool.length)].fIdx
          : prevIdx;
      formSeq.push(chosen);
    }

    for (let k = 0; k < N; k++) {
      const f = formations[formSeq[k]];
      for (let c = 0; c < 3; c++) {
        const jx = (rng() - 0.5) * 0.22;
        const jz = (rng() - 0.5) * 0.30;
        carWps[c].push(new THREE.Vector3(f[c].x + jx, 0, f[c].z + jz));
      }

      // Selective, well-spaced suspension & hydraulic hits (~42 across 227.83s: ~5-7s between hits per car)
      // with 4 distinct physical profiles so bounces never feel repetitive or metronomic
      const beatTime = (k / N) * LOWRIDER_CYCLE_SEC;
      const quantBeat = (sec: number): number =>
        Math.round(sec / (BEAT_INTERVAL * 0.5)) * (BEAT_INTERVAL * 0.5);
      const intensityPhase =
        (beatTime >= 70 && beatTime <= 84) || (beatTime >= 190 && beatTime <= 200)
          ? 1.24
          : beatTime >= 126 && beatTime <= 174
            ? 0.78
            : 1.0;

      // Only ~34% of choreography segments fire a suspension hit, rotating organically across cars
      if (k % 3 === 1 || ((beatTime >= 43 && beatTime <= 52) || (beatTime >= 72 && beatTime <= 83) || (beatTime >= 191 && beatTime <= 200)) && k % 2 === 0) {
        const hitCar = (Math.floor(k / 3) + (rng() > 0.65 ? 1 : 0)) % 3;
        const tHit = quantBeat(beatTime + BEAT_INTERVAL * (0.5 + Math.floor(rng() * 3) * 0.5));
        const profile = (k + Math.floor(rng() * 4)) % 4;
        if (profile === 0) {
          // Soft asphalt undulation / bridge crest (slow, floaty heave & gentle pitch)
          const ampH = (0.042 + rng() * 0.032) * intensityPhase;
          const ampP = (rng() > 0.5 ? 1 : -1) * (0.012 + rng() * 0.012) * intensityPhase;
          this.bounceEvents[hitCar].push([tHit, ampH, ampP, 3.8 + rng() * 1.4, 1.35 + rng() * 0.45, rng() * 6.28]);
        } else if (profile === 1) {
          // Deep dip / brake-compression settle (smooth downward squat, plush rebound)
          const ampH = -(0.042 + rng() * 0.034) * intensityPhase;
          const ampP = -(0.018 + rng() * 0.015) * intensityPhase;
          this.bounceEvents[hitCar].push([tHit, ampH, ampP, 4.6 + rng() * 1.6, 1.95 + rng() * 0.65, 0.25 + rng() * 0.9]);
        } else if (profile === 2) {
          // Asymmetric single-corner road-seam roll (fluid weight shift, zero harsh snap)
          const ampH = (0.020 + rng() * 0.022) * intensityPhase;
          const ampP = (rng() > 0.5 ? 1 : -1) * (0.022 + rng() * 0.016) * intensityPhase;
          this.bounceEvents[hitCar].push([tHit, ampH, ampP, 5.4 + rng() * 1.8, 2.15 + rng() * 0.75, rng() * 6.28]);
        } else {
          // Rare dramatic hydraulic lift on high-energy phrases (tall floaty crest & damped settle)
          const ampH = (0.064 + rng() * 0.042) * intensityPhase;
          const ampP = (0.022 + rng() * 0.016) * intensityPhase;
          this.bounceEvents[hitCar].push([tHit, ampH, ampP, 4.8 + rng() * 1.6, 1.75 + rng() * 0.55, 0.1 + rng() * 0.5]);
        }
      }
    }

    // Orbiting camera perimeter angles (heavy front-of-pack focus, always above car hulls, sky always in upper frame)
    const ringSlots: {
      pos: [number, number, number];
      mmRange: [number, number];
      neighbors: number[];
      frontBias: number;
    }[] = [
      { pos: [-2.8, 0.44, -23.6], mmRange: [28, 36], neighbors: [1, 10, 11, 12], frontBias: 1.8 }, // 0 front_low_L
      { pos: [0.0, 0.40, -24.2], mmRange: [28, 36], neighbors: [0, 2, 11, 12, 13], frontBias: 2.0 }, // 1 front_low_C
      { pos: [2.8, 0.44, -23.6], mmRange: [28, 36], neighbors: [1, 3, 11, 13], frontBias: 1.8 }, // 2 front_low_R
      { pos: [7.0, 0.82, -21.6], mmRange: [24, 32], neighbors: [2, 4, 11, 13], frontBias: 1.4 }, // 3 front_3q_R
      { pos: [8.2, 0.56, -13.4], mmRange: [30, 38], neighbors: [3, 5], frontBias: 0.9 }, // 4 side_wheel_R
      { pos: [6.4, 0.78, -2.8], mmRange: [24, 32], neighbors: [4, 6, 7], frontBias: 0.8 }, // 5 rear_3q_R
      { pos: [1.6, 0.52, -1.6], mmRange: [26, 36], neighbors: [5, 7, 8], frontBias: 0.9 }, // 6 rear_draft
      { pos: [2.4, 2.45, -3.2], mmRange: [22, 27], neighbors: [5, 6, 8], frontBias: 1.0 }, // 7 high_crane_R
      { pos: [-6.4, 0.78, -2.8], mmRange: [24, 32], neighbors: [6, 7, 9], frontBias: 0.8 }, // 8 rear_3q_L
      { pos: [-8.2, 0.56, -13.4], mmRange: [30, 38], neighbors: [8, 10], frontBias: 0.9 }, // 9 side_wheel_L
      { pos: [-7.0, 0.82, -21.6], mmRange: [24, 32], neighbors: [0, 9, 11, 12], frontBias: 1.4 }, // 10 front_3q_L
      { pos: [0.0, 2.25, -24.4], mmRange: [22, 28], neighbors: [0, 1, 2, 3, 10, 12, 13], frontBias: 1.6 }, // 11 front_gantry
      { pos: [-1.5, 0.82, -25.4], mmRange: [32, 38], neighbors: [0, 1, 10, 11, 13], frontBias: 1.7 }, // 12 front_tele_L
      { pos: [1.5, 0.82, -25.4], mmRange: [32, 38], neighbors: [1, 2, 3, 11, 12], frontBias: 1.7 }, // 13 front_tele_R
    ];

    const isCamChordClear = (pA: THREE.Vector3, pB: THREE.Vector3): boolean => {
      for (let s = 0; s <= 12; s++) {
        const f = s / 12;
        const px = THREE.MathUtils.lerp(pA.x, pB.x, f);
        const py = THREE.MathUtils.lerp(pA.y, pB.y, f);
        const pz = THREE.MathUtils.lerp(pA.z, pB.z, f);
        if (Math.abs(px) < 6.85 && py < 2.15 && pz > -22.2 && pz < -3.2) {
          return false;
        }
      }
      return true;
    };

    // Shortest-path helper so camera ALWAYS routes cleanly around the perimeter toward slot 1 (front_low_C)
    const nextHopToward = (from: number, target: number): number => {
      if (from === target) return target;
      const q: number[][] = [[from]];
      const seen = new Set<number>([from]);
      while (q.length > 0) {
        const path = q.shift()!;
        const tail = path[path.length - 1];
        for (const nb of ringSlots[tail].neighbors) {
          if (nb === target) return path.length === 1 ? nb : path[1];
          if (!seen.has(nb)) {
            seen.add(nb);
            q.push([...path, nb]);
          }
        }
      }
      return ringSlots[from].neighbors[0];
    };

    // Beat 23..24 corresponds to ~46..48s (HeroCameraSmackVape at 47.15s)
    // Hold each camera tracking position for 2-3 beats (4-6s) so camera glides naturally without whipping!
    const SMACK_BEAT_A = Math.floor((46.0 / LOWRIDER_CYCLE_SEC) * N); // beat 23
    const SMACK_BEAT_B = SMACK_BEAT_A + 1; // beat 24
    const camSlots: number[] = [1];
    let holdLeft = 2;
    let prevAngle = 1;
    for (let k = 1; k < N; k++) {
      const cur = camSlots[k - 1];
      const spec = ringSlots[cur];
      // Reserve beats SMACK_BEAT_A-4 .. SMACK_BEAT_A-1 to walk cleanly around the perimeter to front_low_C (1)
      if (k >= SMACK_BEAT_A - 4 && k < SMACK_BEAT_A) {
        camSlots.push(nextHopToward(cur, 1));
        holdLeft = 1;
        continue;
      }
      if (k === SMACK_BEAT_A || k === SMACK_BEAT_B) {
        camSlots.push(1);
        holdLeft = 1;
        continue;
      }
      // Route cleanly back around the perimeter to slot 1 near the end of the 227.83s loop
      if (k >= N - 5) {
        camSlots.push(nextHopToward(cur, 1));
        continue;
      }
      if (holdLeft > 0) {
        camSlots.push(cur);
        holdLeft--;
        continue;
      }
      const cands = spec.neighbors.filter((nb) => nb !== prevAngle || spec.neighbors.length <= 1);
      const pool = cands.length > 0 ? cands : spec.neighbors;
      let totalW = 0;
      const weights = pool.map((idx) => {
        const w = ringSlots[idx].frontBias;
        totalW += w;
        return w;
      });
      let pick = rng() * totalW;
      let chosen = pool[0];
      for (let i = 0; i < pool.length; i++) {
        pick -= weights[i];
        if (pick <= 0) {
          chosen = pool[i];
          break;
        }
      }
      prevAngle = cur;
      holdLeft = rng() > 0.45 ? 2 : 1; // 4-6 seconds per camera angle
      camSlots.push(chosen);
    }

    for (let k = 0; k < N; k++) {
      const slotIdx = camSlots[k];
      const rs = ringSlots[slotIdx];
      const isHeld = k > 0 && camSlots[k - 1] === slotIdx;
      const jx = (rng() - 0.5) * (isHeld ? 0.24 : 0.36);
      const jy = (rng() - 0.5) * 0.06;
      const jz = (rng() - 0.5) * (isHeld ? 0.26 : 0.40);
      const candPos = new THREE.Vector3(
        rs.pos[0] + jx,
        Math.max(0.36, rs.pos[1] + jy),
        rs.pos[2] + jz,
      );
      if (k > 0 && !isCamChordClear(camPosWps[k - 1], candPos)) {
        candPos.set(rs.pos[0], rs.pos[1], rs.pos[2]);
      }
      camPosWps.push(candPos);

      // Smooth lead-catcher tracking: gentle softmax weighting across leader & overtaking challenger
      const kNext = (k + 1) % N;
      let focusIdx = 0;
      let bestChaseScore = -Infinity;
      let leadZ = Infinity;
      for (let c = 0; c < 3; c++) {
        if (carWps[c][kNext].z < leadZ) leadZ = carWps[c][kNext].z;
      }
      const scores: number[] = [];
      for (let c = 0; c < 3; c++) {
        const surgeGain = carWps[c][k].z - carWps[c][kNext].z;
        const gapToP1 = carWps[c][kNext].z - leadZ;
        const cs = surgeGain * 0.65 - gapToP1 * 0.35;
        scores.push(cs);
        if (cs > bestChaseScore) {
          bestChaseScore = cs;
          focusIdx = c;
        }
      }
      this.camFocusCarKeyframes.push(focusIdx);

      let wSum = 0;
      let targetX = 0;
      let targetZ = 0;
      for (let c = 0; c < 3; c++) {
        const w = Math.exp(THREE.MathUtils.clamp((scores[c] - bestChaseScore) * 0.28, -6, 0));
        wSum += w;
        targetX += carWps[c][k].x * w;
        targetZ += carWps[c][k].z * w;
      }
      targetX /= wSum;
      targetZ /= wSum;

      const lookY = Math.max(0.98 + rng() * 0.08, candPos.y * 0.96 + 0.36);
      const lookX = THREE.MathUtils.lerp(0, targetX, 0.65);
      const lookZ = THREE.MathUtils.lerp(-13.8, targetZ, 0.72);
      camLookWps.push(new THREE.Vector3(lookX, lookY, lookZ));

      const rawMm = THREE.MathUtils.lerp(rs.mmRange[0], rs.mmRange[1], 0.35 + rng() * 0.45);
      const prevMm = k > 0 ? this.camFovKeyframes[k - 1] : rawMm;
      this.camFovKeyframes.push(THREE.MathUtils.lerp(prevMm, rawMm, 0.35));
    }

    this.carCtrlPts = carWps;
    this.camPosCurve = new THREE.CatmullRomCurve3(camPosWps, true, 'centripetal', 0.5);
    this.camLookCurve = new THREE.CatmullRomCurve3(camLookWps, true, 'centripetal', 0.5);
  }

  private createUprightBuilding(
    w: number,
    h: number,
    d: number,
    matIdx: number,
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
      if (Math.abs(norm.getY(i)) > 0.5) continue;
      const py = (pos.getY(i) + h * 0.5) / h;
      const vCoord = py * vTileH;
      let uCoord = 0;
      if (norm.getX(i) > 0.5) uCoord = ((d * 0.5 - pos.getZ(i)) / d) * uTileD;
      else if (norm.getX(i) < -0.5) uCoord = ((pos.getZ(i) + d * 0.5) / d) * uTileD;
      else if (norm.getZ(i) > 0.5) uCoord = ((pos.getX(i) + w * 0.5) / w) * uTileW;
      else uCoord = ((w * 0.5 - pos.getX(i)) / w) * uTileW;
      uv.setXY(i, uCoord, vCoord);
    }
    uv.needsUpdate = true;
    if (geo.groups.length >= 6) {
      geo.groups[0].materialIndex = 0;
      geo.groups[1].materialIndex = 0;
      geo.groups[2].materialIndex = 1;
      geo.groups[3].materialIndex = 1;
      geo.groups[4].materialIndex = 0;
      geo.groups[5].materialIndex = 0;
    }
    const mesh = new THREE.Mesh(geo, [this.facadeMats[matIdx % this.facadeMats.length], this.roofCapMat]);
    mesh.name = name;
    mesh.userData = { checkerRole: 'building', hasWindows: true, isRoofCapped: true, expectedFloorY: 0 };
    return mesh;
  }

  private buildModularCityBelt(): void {
    const dashMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0x33270d }));
    const curbMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.36, metalness: 0.3 }));

    const rng = seededRand(2828);
    this.blocks = [];
    for (let i = 0; i < BLOCK_COUNT; i++) {
      const grp = new THREE.Group();
      const beaconSprites: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial; localZ: number; phase: number }[] = [];

      // Dark wet asphalt avenue roadbed
      const road = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(19.6, BLOCK_LEN)), this.roadMat);
      road.rotation.x = -Math.PI * 0.5;
      road.position.y = 0;
      grp.add(road);

      // Muted nocturnal road dashes
      for (const lx of [-1.85, 1.85]) {
        for (let dz = -13.5; dz <= 13.5; dz += 9.0) {
          const dash = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.12, 3.4)), dashMat);
          dash.rotation.x = -Math.PI * 0.5;
          dash.position.set(lx, 0.012, dz);
          grp.add(dash);
        }
      }

      // Flanking wet sidewalks + raised curbs + spilled curb cash stacks + cascading crimson streetlamps every 12m
      for (const side of [-1, 1]) {
        const sidewalk = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.22, BLOCK_LEN)), this.sidewalkMat);
        sidewalk.position.set(side * 13.2, 0.11, 0);
        const curb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.24, BLOCK_LEN)), curbMat);
        curb.position.set(side * 9.95, 0.12, 0);
        grp.add(sidewalk, curb);

        // Fat bound cash stacks + sleek pocket vapes piled cleanly inside the wet storm gutters (|x| < 9.5)
        for (let p = 0; p < 5; p++) {
          const pileBaseZ = -14.0 + p * 7.2 + (rng() - 0.5) * 2.5;
          const pileBaseX = side * (8.3 + rng() * 0.85);
          const stackCount = 3 + Math.floor(rng() * 4);
          for (let s = 0; s < stackCount; s++) {
            const brick = new THREE.Mesh(
              this.trackGeo(new THREE.BoxGeometry(0.24, 0.082, 0.115)),
              [this.cashEdgeMat, this.cashEdgeMat, this.cashFaceMat, this.cashFaceMat, this.cashEdgeMat, this.cashEdgeMat],
            );
            brick.position.set(
              pileBaseX + (rng() - 0.5) * 0.28,
              0.046 + (s % 3) * 0.082,
              pileBaseZ + (rng() - 0.5) * 0.28,
            );
            brick.rotation.set(
              0.0,
              rng() * Math.PI * 2,
              0.0,
            );
            grp.add(brick);
          }
          // 1-2 bright yellow Geek Bar pocket vapes resting flat inside every curbside cash pile
          const vapeCount = 1 + (p % 2);
          const curbGeekGeo = this.trackGeo(createGeekBarChassisGeo());
          for (let v = 0; v < vapeCount; v++) {
            const vape = new THREE.Mesh(curbGeekGeo, this.vapeMat);
            vape.scale.setScalar(1.35);
            vape.position.set(
              pileBaseX + (rng() - 0.5) * 0.34,
              0.025 + (v % 2) * 0.042,
              pileBaseZ + (rng() - 0.5) * 0.34,
            );
            vape.rotation.set(
              Math.PI * 0.5,
              0.0,
              rng() * Math.PI * 2,
            );
            grp.add(vape);
          }
        }

        for (let lIdx = 0; lIdx < 3; lIdx++) {
          const lz = -12.0 + lIdx * 12.0;
          const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.075, 0.095, 6.4, 8)), this.darkSteelMat);
          pole.position.set(side * 10.4, 3.2, lz);
          const arm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.0, 0.07, 0.11)), this.darkSteelMat);
          arm.position.set(side * 9.5, 6.32, lz);
          const lamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.08, 0.22)), this.crimsonLedMat);
          lamp.position.set(side * 8.6, 6.24, lz);
          grp.add(pole, arm, lamp);

          // Red light halo sprite arranged to cascade in a rhythmic wave along the block
          const spMat = this.trackMat(
            new THREE.SpriteMaterial({
              map: this.redGlowTex,
              color: 0xff1c24,
              transparent: true,
              opacity: 0.72,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            }),
          );
          const sp = new THREE.Sprite(spMat);
          sp.position.set(side * 8.6, 6.18, lz);
          sp.scale.set(2.4, 2.4, 1);
          grp.add(sp);
          beaconSprites.push({ sprite: sp, mat: spMat, localZ: lz, phase: i * 3 + lIdx });
        }

        // Two varied dark textured urban structures per side (mixing 4 dark materials + setback silhouettes!)
        for (let b = 0; b < 2; b++) {
          const bw = 11.4 + rng() * 3.8;
          const bh = 24 + rng() * 36;
          const bd = 15.2;
          const bx = side * (16.4 + bw * 0.5);
          const bz = b === 0 ? -9.0 : 9.0;
          const matIdx = (i * 3 + b * 2 + (side > 0 ? 1 : 0)) % 4;

          const bldg = this.createUprightBuilding(
            bw,
            bh,
            bd,
            matIdx,
            `LowriderTower_${i}_${side > 0 ? 'R' : 'L'}_${b}`,
          );
          bldg.position.set(bx, bh * 0.5, bz);
          grp.add(bldg);

          // Varied dark architectural setback top / rooftop mechanical house / vertical crimson accent fin
          if ((i + b) % 2 === 0) {
            const topW = bw * 0.68;
            const topH = 8 + rng() * 14;
            const topTier = this.createUprightBuilding(
              topW,
              topH,
              bd * 0.72,
              (matIdx + 2) % 4,
              `LowriderTowerTop_${i}_${side > 0 ? 'R' : 'L'}_${b}`,
            );
            topTier.position.set(bx + side * 0.8, bh + topH * 0.5, bz);
            topTier.userData.expectedFloorY = bh;
            grp.add(topTier);
          }

          // Vertical crimson architectural light strip edge on alternating street facades for cascading red depth
          if ((i + b) % 2 === 1) {
            const strip = new THREE.Mesh(
              this.trackGeo(new THREE.BoxGeometry(0.14, Math.min(26, bh * 0.78), 0.14)),
              this.crimsonLedMat,
            );
            strip.position.set(side * 16.35, Math.min(14, bh * 0.42), bz + (b === 0 ? 6.8 : -6.8));
            grp.add(strip);
          }
        }
      }

      // Elevated Concrete Viaduct Overpass every 4 blocks (no highway signage, pure brutalist shadow)
      if (i % 4 === 2) {
        const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(44.0, 1.4, 7.2)), curbMat);
        deck.position.set(0, 12.6, 0);
        grp.add(deck);
        for (const px of [-14.2, 14.2]) {
          const pier = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.62, 0.72, 12.4, 12)), curbMat);
          pier.position.set(px, 6.2, 0);
          grp.add(pier);
        }
      }

      this.beltGroup.add(grp);
      this.blocks.push({ group: grp, baseIdx: i, beaconSprites });
    }
    this.positionBeltBlocks(0);
  }

  private buildApocalypseCyclone(): void {
    this.cycloneGroup.name = 'ApocalypseCycloneVortex';
    this.cycloneGroup.position.set(0, 0, -148);
    this.cycloneGroup.rotation.z = -0.14;
    this.root.add(this.cycloneGroup);

    // 3 Nested swirling funnel cloud sleeves suctioning skyward over the distant boulevard
    const funnelSpecs = [
      { rTop: 28, rBot: 3.4, h: 112, twist: 9.0, opacity: 0.62 },
      { rTop: 38, rBot: 5.8, h: 118, twist: -7.5, opacity: 0.42 },
      { rTop: 52, rBot: 9.2, h: 124, twist: 6.2, opacity: 0.28 },
    ];
    for (let i = 0; i < funnelSpecs.length; i++) {
      const f = funnelSpecs[i];
      const geo = this.trackGeo(new THREE.CylinderGeometry(f.rTop, f.rBot, f.h, 36, 14, true));
      const mat = this.trackMat(
        new THREE.ShaderMaterial({
          vertexShader: CYCLONE_FUNNEL_VERT,
          fragmentShader: CYCLONE_FUNNEL_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          uniforms: {
            uTime: { value: 0 },
            uOpacity: { value: f.opacity },
            uTwist: { value: f.twist },
          },
        }),
      );
      this.funnelMats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, f.h * 0.5 + 2.0, 0);
      mesh.frustumCulled = false;
      this.cycloneGroup.add(mesh);
    }

    // 180 Swirling debris shards / structural panels / embers sucked upward into the sky
    const debrisCount = 180;
    const debGeo = this.trackGeo(new THREE.BoxGeometry(1.0, 0.14, 0.65));
    const debMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e222b,
        emissive: new THREE.Color(0x3a060a),
        emissiveIntensity: 0.45,
        roughness: 0.55,
        metalness: 0.65,
      }),
    );
    this.debrisInst = new THREE.InstancedMesh(debGeo, debMat, debrisCount);
    this.debrisInst.name = 'CycloneFlyingDebris';
    this.debrisInst.frustumCulled = false;

    const rng = seededRand(2844);
    this.debrisSlots = [];
    for (let i = 0; i < debrisCount; i++) {
      this.debrisSlots.push({
        radiusBase: 5.0 + rng() * 34.0,
        heightBase: rng(),
        angleOffset: rng() * Math.PI * 2,
        angSpeed: (1.2 + rng() * 2.4) * (rng() > 0.2 ? 1 : 0.7),
        riseSpeed: 0.045 + rng() * 0.085,
        tumbleX: (rng() - 0.5) * 4.5,
        tumbleY: (rng() - 0.5) * 4.5,
        scaleX: 0.6 + rng() * 2.2,
        scaleY: 0.6 + rng() * 1.4,
        scaleZ: 0.6 + rng() * 2.0,
      });
    }
    this.cycloneGroup.add(this.debrisInst);
  }

  private buildStreetDebris(): void {
    const count = 280;
    const geo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.04, 0.34));
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x20242c,
        emissive: new THREE.Color(0x240406),
        emissiveIntensity: 0.25,
        roughness: 0.68,
        metalness: 0.38,
      }),
    );
    this.streetDebrisInst = new THREE.InstancedMesh(geo, mat, count);
    this.streetDebrisInst.name = 'StreetWindDebris';
    this.streetDebrisInst.frustumCulled = false;

    const rng = seededRand(2866);
    this.streetDebrisSlots = [];
    for (let i = 0; i < count; i++) {
      this.streetDebrisSlots.push({
        x0: (rng() - 0.5) * 20.0,
        y0: 0.05 + Math.pow(rng(), 1.9) * 3.2,
        z0: rng() * 72.0,
        speedMult: 0.72 + rng() * 0.52,
        windSensitivity: 0.55 + rng() * 1.35,
        bobPhase: rng() * Math.PI * 2,
        bobAmp: 0.04 + rng() * 0.38,
        tumbleX: (rng() - 0.5) * 14.0,
        tumbleY: (rng() - 0.5) * 16.0,
        tumbleZ: (rng() - 0.5) * 12.0,
        scaleX: 0.32 + rng() * 1.15,
        scaleY: 0.4 + rng() * 0.85,
        scaleZ: 0.35 + rng() * 1.1,
      });
    }
    this.root.add(this.streetDebrisInst);
  }

  private buildFallingCashAndSkyDebris(): void {
    // 1. 160 Fat Bound Stacks of Cash ($10,000 bricks) raining down from the sky & bouncing along wet asphalt
    const stackCount = 160;
    const stackGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.078, 0.105));
    const stackMats = [
      this.cashEdgeMat,
      this.cashEdgeMat,
      this.cashFaceMat,
      this.cashFaceMat,
      this.cashEdgeMat,
      this.cashEdgeMat,
    ];
    this.cashStacksInst = new THREE.InstancedMesh(stackGeo, stackMats, stackCount);
    this.cashStacksInst.name = 'FallingFatCashStacks';
    this.cashStacksInst.frustumCulled = false;

    const rng = seededRand(2888);
    this.cashStackSlots = [];
    for (let i = 0; i < stackCount; i++) {
      this.cashStackSlots.push({
        x0: (rng() - 0.5) * 18.0,
        z0: -48.0 + rng() * 34.0,
        fallPeriod: 2.0 + rng() * 2.1,
        fallPhase: rng(),
        startY: 19.0 + rng() * 14.0,
        driftZ: 22.0 + rng() * 22.0,
        windMult: 0.65 + rng() * 1.35,
        spinX: (rng() - 0.5) * 9.5,
        spinY: (rng() - 0.5) * 11.0,
        spinZ: (rng() - 0.5) * 8.5,
        scale: 0.88 + rng() * 0.78,
        restitution: 0.24 + rng() * 0.36,
      });
    }
    this.root.add(this.cashStacksInst);

    // 2. 220 Loose Fluttering Currency Bills swirling violently in the 161 mph slipstream
    const billCount = 220;
    const billGeo = this.trackGeo(new THREE.PlaneGeometry(0.20, 0.095));
    const billMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.cashFaceMat.map,
        color: 0xaab49e,
        roughness: 0.8,
        metalness: 0.04,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(0x0c140e),
        emissiveIntensity: 0.16,
      }),
    );
    this.cashBillsInst = new THREE.InstancedMesh(billGeo, billMat, billCount);
    this.cashBillsInst.name = 'FallingLooseCashBills';
    this.cashBillsInst.frustumCulled = false;
    this.cashBillSlots = [];
    for (let i = 0; i < billCount; i++) {
      this.cashBillSlots.push({
        x0: (rng() - 0.5) * 20.0,
        z0: -46.0 + rng() * 32.0,
        fallPeriod: 2.6 + rng() * 2.4,
        fallPhase: rng(),
        startY: 18.0 + rng() * 14.0,
        driftZ: 28.0 + rng() * 24.0,
        flutterFreq: 6.5 + rng() * 8.5,
        flutterAmp: 0.65 + rng() * 0.85,
        spinY: (rng() - 0.5) * 12.0,
        scale: 0.85 + rng() * 0.7,
      });
    }
    this.root.add(this.cashBillsInst);

    // 3. 200 Storm Debris Shards / Twisted Metal / Torn Fragments plummeting from the storm sky
    const skyDebCount = 200;
    const skyDebGeo = this.trackGeo(new THREE.BoxGeometry(0.55, 0.045, 0.36));
    const skyDebMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x22262e,
        emissive: new THREE.Color(0x280406),
        emissiveIntensity: 0.22,
        roughness: 0.62,
        metalness: 0.45,
      }),
    );
    this.skyDebrisInst = new THREE.InstancedMesh(skyDebGeo, skyDebMat, skyDebCount);
    this.skyDebrisInst.name = 'SkyFallingStormDebris';
    this.skyDebrisInst.frustumCulled = false;
    this.skyDebrisSlots = [];
    for (let i = 0; i < skyDebCount; i++) {
      this.skyDebrisSlots.push({
        x0: (rng() - 0.5) * 22.0,
        z0: -56.0 + rng() * 44.0,
        fallPeriod: 1.9 + rng() * 2.0,
        fallPhase: rng(),
        startY: 22.0 + rng() * 16.0,
        driftZ: 26.0 + rng() * 26.0,
        windMult: 0.6 + rng() * 1.4,
        spinX: (rng() - 0.5) * 13.0,
        spinY: (rng() - 0.5) * 14.0,
        spinZ: (rng() - 0.5) * 11.0,
        sx: 0.4 + rng() * 1.35,
        sy: 0.45 + rng() * 0.85,
        sz: 0.4 + rng() * 1.2,
        restitution: 0.26 + rng() * 0.30,
      });
    }
    this.root.add(this.skyDebrisInst);

    // 4. 90 Bright Yellow Geek Bar Vapes pouring down from the sky with the cash & debris
    const vapeCount = 90;
    const vapeGeo = this.trackGeo(createGeekBarChassisGeo());
    this.vapesInst = new THREE.InstancedMesh(vapeGeo, this.vapeMat, vapeCount);
    this.vapesInst.name = 'FallingStormVapes';
    this.vapesInst.frustumCulled = false;
    this.vapeSlots = [];
    for (let i = 0; i < vapeCount; i++) {
      this.vapeSlots.push({
        x0: (rng() - 0.5) * 18.0,
        z0: -48.0 + rng() * 34.0,
        fallPeriod: 1.9 + rng() * 2.0,
        fallPhase: rng(),
        startY: 18.5 + rng() * 13.0,
        driftZ: 22.0 + rng() * 22.0,
        windMult: 0.65 + rng() * 1.25,
        spinX: (rng() - 0.5) * 11.0,
        spinY: (rng() - 0.5) * 12.5,
        spinZ: (rng() - 0.5) * 10.0,
        scale: 1.15 + rng() * 0.6,
        restitution: 0.22 + rng() * 0.34,
      });
    }
    this.root.add(this.vapesInst);

    // 5. Hero Bright Yellow Geek Bar Camera-Smack Vape (composite 6-part model: pebble yellow shell,
    //    curved glowing Pulse screen, tapered duckbill mouthpiece, gold trim collar, bottom airflow LED)
    const heroVape = new THREE.Group();
    heroVape.name = 'HeroCameraSmackVape';
    const geekBody = new THREE.Mesh(this.trackGeo(createGeekBarChassisGeo()), this.vapeMat);

    // Signature glossy curved black smart-screen face with glowing digital Pulse telemetry
    const screenPanel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.032, 0.068, 0.004)),
      this.vapeScreenMat,
    );
    screenPanel.position.set(0, -0.003, 0.0155);

    // Gold/chrome collar bezel right beneath the ergonomic duckbill mouthpiece
    const collarGeo = this.trackGeo(new THREE.CylinderGeometry(0.017, 0.020, 0.009, 16));
    collarGeo.scale(1.25, 1.0, 0.68);
    const collar = new THREE.Mesh(collarGeo, this.vapeGoldMat);
    collar.position.set(-0.008, 0.044, 0);

    // Tapered yellow ergonomic Geek Bar duckbill mouthpiece + dark vapor bore
    const mouthGeo = this.trackGeo(new THREE.CylinderGeometry(0.0075, 0.014, 0.026, 14));
    mouthGeo.scale(1.35, 1.0, 0.62);
    const mouthpiece = new THREE.Mesh(mouthGeo, this.vapeMat);
    mouthpiece.position.set(-0.009, 0.058, 0);
    mouthpiece.rotation.z = 0.08;
    const bore = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.0042, 0.0042, 0.006, 10)),
      this.darkSteelMat,
    );
    bore.position.set(-0.010, 0.070, 0);

    // Glowing bottom Pulse LED ring
    const pulseLed = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.008, 10, 10)),
      this.trackMat(new THREE.MeshBasicMaterial({ color: 0x00e5ff })),
    );
    pulseLed.position.set(0, -0.046, 0.014);

    heroVape.add(geekBody, screenPanel, collar, mouthpiece, bore, pulseLed);
    heroVape.scale.setScalar(1.85);
    heroVape.visible = false;
    this.heroSmackVape = heroVape;
    this.root.add(heroVape);
  }

  private buildTireSpray(): void {
    const count = 120;
    const geo = this.trackGeo(new THREE.PlaneGeometry(0.42, 0.32));
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x768292,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.sprayInst = new THREE.InstancedMesh(geo, mat, count);
    this.sprayInst.name = 'LowriderTireSpray';
    this.sprayInst.frustumCulled = false;
    const rng = seededRand(2877);
    this.spraySlots = [];
    for (let i = 0; i < count; i++) {
      this.spraySlots.push({
        carIdx: i % 3,
        wheelSide: i % 2 === 0 ? -1 : 1,
        phase: rng(),
        spreadX: (rng() - 0.5) * 0.24,
        liftRate: 0.35 + rng() * 0.75,
        driftBack: 1.6 + rng() * 3.8,
        size: 0.65 + rng() * 1.15,
      });
    }
    this.root.add(this.sprayInst);
  }

  private buildRainStreaks(): void {
    const count = 840;
    const geo = this.trackGeo(new THREE.PlaneGeometry(0.032, 1.45));
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x9aa8ba,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.rainMesh = new THREE.InstancedMesh(geo, mat, count);
    const rng = seededRand(2899);
    this.rainData = [];
    for (let i = 0; i < count; i++) {
      this.rainData.push({
        x: (rng() - 0.5) * 36,
        y0: rng() * 18,
        z: 8 - rng() * 64,
        speed: 32 + rng() * 18,
      });
    }
    this.root.add(this.rainMesh);
  }

  private positionBeltBlocks(offsetZ: number): void {
    const startZ = -BELT_LEN + 216.0; // -360m ahead to +216m BEHIND cars so rear city never vanishes!
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      const rawZ = i * BLOCK_LEN + offsetZ;
      const wrapped = ((rawZ % BELT_LEN) + BELT_LEN) % BELT_LEN;
      b.group.position.z = startZ + wrapped;
    }
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.syncAssets(assets);
  }

  private syncAssets(assets: AssetStore): void {
    const pbrEntries = Object.entries(assets.pbrTextures).map(([k, v]) => ({
      key: k.toLowerCase(),
      filename: v.filename,
      texture: v.texture,
    }));
    const sig = [
      assets.skyTextures.map((s) => s.filename).join(','),
      pbrEntries.map((p) => p.filename).sort().join(','),
    ].join('|');
    if (sig === this.lastAssetSig) return;
    this.lastAssetSig = sig;

    const skyHit =
      assets.skyTextures.find((s) => /kloofendal|storm|overcast/i.test(s.key)) ??
      assets.skyTextures[0];
    if (skyHit && this.skyMat) {
      skyHit.texture.colorSpace = THREE.SRGBColorSpace;
      skyHit.texture.needsUpdate = true;
      this.skyMat.uniforms.uSkyTex.value = skyHit.texture;
      this.skyMat.uniforms.uHasSkyTex.value = 1;
      this.lastLoadedSky = skyHit.filename;
    } else if (this.skyMat) {
      this.skyMat.uniforms.uHasSkyTex.value = 0;
      this.lastLoadedSky = null;
    }

    const prepLinearOrColor = (entry: { filename: string; texture: THREE.Texture } | undefined, isColor: boolean, rx: number, ry: number) => {
      if (!entry) return null;
      const t = entry.texture;
      t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.rotation = 0;
      t.repeat.set(rx, ry);
      t.anisotropy = this.maxAniso;
      t.needsUpdate = true;
      return t;
    };

    this.lastAsphaltMaps = [];
    const roadDiff = pbrEntries.find((e) => /(dark[-_ ]?asphalt|ground|road|asphalt).*?(diffuse|albedo|basecolor|color)/i.test(e.key));
    const roadNorm = pbrEntries.find((e) => /(dark[-_ ]?asphalt|ground|road|asphalt).*?(normal|_nor|_nrm)/i.test(e.key));
    const roadRough = pbrEntries.find((e) => /(dark[-_ ]?asphalt|ground|road|asphalt).*?(rough|_rgh)/i.test(e.key));
    const rdT = prepLinearOrColor(roadDiff, true, 1, 2);
    const rdN = prepLinearOrColor(roadNorm, false, 1, 2);
    const rdR = prepLinearOrColor(roadRough, false, 1, 2);
    if (rdT) { this.roadMat.map = rdT; this.lastAsphaltMaps.push(roadDiff!.filename); }
    if (rdN) { this.roadMat.normalMap = rdN; this.lastAsphaltMaps.push(roadNorm!.filename); }
    if (rdR) { this.roadMat.roughnessMap = rdR; this.lastAsphaltMaps.push(roadRough!.filename); }
    this.roadMat.needsUpdate = true;

    this.lastFacadeMaps = [];
    const facA =
      pbrEntries.find((e) => /facade-night-glass-009.*?(diffuse|albedo|color)/i.test(e.key)) ??
      pbrEntries.find((e) => /facade.*?(01|glass|night).*?(diffuse|albedo|color)/i.test(e.key));
    const facAEms = pbrEntries.find((e) => /facade-night-glass-009.*?emissive/i.test(e.key));
    const facANrm = pbrEntries.find((e) => /facade-night-glass-009.*?(normal|_nrm|_nor)/i.test(e.key));
    const facARgh = pbrEntries.find((e) => /facade-night-glass-009.*?(rough|_rgh)/i.test(e.key));

    const facB =
      pbrEntries.find((e) => /facade-night-litwindows-017.*?(diffuse|albedo|color)/i.test(e.key)) ??
      pbrEntries.find((e) => /facade.*?(02|loft|brick|litwindows|017).*?(diffuse|albedo|color)/i.test(e.key));
    const facBEms = pbrEntries.find((e) => /facade-night-litwindows-017.*?emissive/i.test(e.key));
    const facBNrm = pbrEntries.find((e) => /facade-night-litwindows-017.*?(normal|_nrm|_nor)/i.test(e.key));
    const facBRgh = pbrEntries.find((e) => /facade-night-litwindows-017.*?(rough|_rgh)/i.test(e.key));

    if (facA && this.facadeMats[0]) {
      const faT = prepLinearOrColor(facA, true, 1, 1);
      const faE = prepLinearOrColor(facAEms, true, 1, 1);
      const faN = prepLinearOrColor(facANrm, false, 1, 1);
      const faR = prepLinearOrColor(facARgh, false, 1, 1);
      if (faT) { this.facadeMats[0].map = faT; this.lastFacadeMaps.push(facA.filename); }
      if (faE) { this.facadeMats[0].emissiveMap = faE; this.lastFacadeMaps.push(facAEms!.filename); }
      if (faN) this.facadeMats[0].normalMap = faN;
      if (faR) this.facadeMats[0].roughnessMap = faR;
      this.facadeMats[0].needsUpdate = true;
    }

    if (facB && this.facadeMats[1]) {
      const fbT = prepLinearOrColor(facB, true, 1, 1);
      const fbE = prepLinearOrColor(facBEms, true, 1, 1);
      const fbN = prepLinearOrColor(facBNrm, false, 1, 1);
      const fbR = prepLinearOrColor(facBRgh, false, 1, 1);
      if (fbT) { this.facadeMats[1].map = fbT; this.lastFacadeMaps.push(facB.filename); }
      if (fbE) { this.facadeMats[1].emissiveMap = fbE; this.lastFacadeMaps.push(facBEms!.filename); }
      if (fbN) this.facadeMats[1].normalMap = fbN;
      if (fbR) this.facadeMats[1].roughnessMap = fbR;
      this.facadeMats[1].needsUpdate = true;
    }

    const rainSprite = assets.spriteTextures.find((s) => /rain[-_ ]?streak/i.test(s.key));
    if (rainSprite && this.rainMesh) {
      const rm = this.rainMesh.material as THREE.MeshBasicMaterial;
      rm.map = rainSprite.texture;
      rm.alphaTest = 0.04;
      rm.needsUpdate = true;
    }
  }

  public getCrowdCount(): number {
    return 0;
  }

  public getProofStatus(): LowriderProofStatus {
    let boxParts = 0;
    for (const c of this.cars) {
      c.rig.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const geo = (obj as THREE.Mesh).geometry;
          if (geo && geo.type === 'BoxGeometry') boxParts++;
        }
      });
    }
    const z0 = ((0 * CRUISE_SPEED_MPS) % BELT_LEN);
    const z24 = ((LOWRIDER_CYCLE_SEC * CRUISE_SPEED_MPS) % BELT_LEN);
    return {
      carsCount: this.cars.length,
      boxGeometryPartsInCars: boxParts,
      crowdCount: 0,
      loadedSkyTexture: this.lastLoadedSky,
      loadedAsphaltMaps: [...this.lastAsphaltMaps],
      loadedFacadeMaps: [...this.lastFacadeMaps],
      wheelAnglesRad: [
        this.cars[0]?.rig.wheelFL.rotation.x ?? 0,
        this.cars[1]?.rig.wheelFL.rotation.x ?? 0,
        this.cars[2]?.rig.wheelFL.rotation.x ?? 0,
      ],
      seamDeltaMeters: Math.abs(z0 - z24),
      computerScreenActive: false,
    };
  }

  private evaluateCycloneWind(cyc: number): number {
    // Smooth periodic crosswind gusts across the full 227.83s race (f(0) === f(227.83), zero snappy jitter)
    const a = cyc * CYCLE_OMEGA;
    return (
      0.42 * Math.sin(a * 11.0 + 0.4) +
      0.34 * Math.sin(a * 17.0 - 0.8) +
      0.22 * Math.cos(a * 29.0 + 1.1)
    );
  }

  private evaluateCycloneWindDerivs(cyc: number): { w: number; dw: number; ddw: number } {
    const a = cyc * CYCLE_OMEGA;
    const o1 = 11.0 * CYCLE_OMEGA;
    const o2 = 17.0 * CYCLE_OMEGA;
    const o3 = 29.0 * CYCLE_OMEGA;
    const s1 = Math.sin(a * 11.0 + 0.4);
    const c1 = Math.cos(a * 11.0 + 0.4);
    const s2 = Math.sin(a * 17.0 - 0.8);
    const c2 = Math.cos(a * 17.0 - 0.8);
    const c3 = Math.cos(a * 29.0 + 1.1);
    const s3 = Math.sin(a * 29.0 + 1.1);
    const w = 0.42 * s1 + 0.34 * s2 + 0.22 * c3;
    const dw = 0.42 * o1 * c1 + 0.34 * o2 * c2 - 0.22 * o3 * s3;
    const ddw = -0.42 * o1 * o1 * s1 - 0.34 * o2 * o2 * s2 - 0.22 * o3 * o3 * c3;
    return { w, dw, ddw };
  }

  private evalCarBSplineC2(
    carIdx: number,
    u: number,
    fallbackX: number,
    fallbackZ: number,
  ): { x: number; z: number; vx: number; vz: number; ax: number; az: number } {
    const pts = this.carCtrlPts[carIdx];
    if (!pts || pts.length < 4) {
      return { x: fallbackX, z: fallbackZ, vx: 0, vz: 0, ax: 0, az: 0 };
    }
    const n = pts.length;
    const uu = ((u % 1) + 1) % 1;
    const scaled = uu * n;
    const idx = Math.floor(scaled) % n;
    const s = scaled - Math.floor(scaled);
    const oms = 1 - s;

    const p0 = pts[(idx - 1 + n) % n];
    const p1 = pts[idx];
    const p2 = pts[(idx + 1) % n];
    const p3 = pts[(idx + 2) % n];

    // Closed Uniform Cubic B-Spline basis: strictly C2-continuous everywhere (zero knot snaps!)
    const b0 = (oms * oms * oms) / 6;
    const b1 = (3 * s * s * s - 6 * s * s + 4) / 6;
    const b2 = (-3 * s * s * s + 3 * s * s + 3 * s + 1) / 6;
    const b3 = (s * s * s) / 6;

    const d0 = -(oms * oms) / 2;
    const d1 = (3 * s * s - 4 * s) / 2;
    const d2 = (-3 * s * s + 2 * s + 1) / 2;
    const d3 = (s * s) / 2;

    const dd0 = oms;
    const dd1 = 3 * s - 2;
    const dd2 = -3 * s + 1;
    const dd3 = s;

    const k1 = n / LOWRIDER_CYCLE_SEC;
    const k2 = k1 * k1;

    return {
      x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
      z: b0 * p0.z + b1 * p1.z + b2 * p2.z + b3 * p3.z,
      vx: k1 * (d0 * p0.x + d1 * p1.x + d2 * p2.x + d3 * p3.x),
      vz: k1 * (d0 * p0.z + d1 * p1.z + d2 * p2.z + d3 * p3.z),
      ax: k2 * (dd0 * p0.x + dd1 * p1.x + dd2 * p2.x + dd3 * p3.x),
      az: k2 * (dd0 * p0.z + dd1 * p1.z + dd2 * p2.z + dd3 * p3.z),
    };
  }

  private getStreetSurfaceY(x: number): number {
    const ax = Math.abs(x);
    if (ax <= 9.76) return 0.0;
    if (ax <= 10.14) return 0.24; // raised curbstone
    return 0.22; // flanking concrete sidewalk
  }

  private getRotatedBoxHalfY(q: THREE.Quaternion, hx: number, hy: number, hz: number): number {
    // Exact Y projection of rotated half-extents so no vertex ever penetrates street or curb
    const m10 = 2.0 * (q.x * q.y + q.w * q.z);
    const m11 = 1.0 - 2.0 * (q.x * q.x + q.z * q.z);
    const m12 = 2.0 * (q.y * q.z - q.w * q.x);
    return Math.abs(m10) * hx + Math.abs(m11) * hy + Math.abs(m12) * hz;
  }

  private resolveCarDebrisCollision(
    pos: THREE.Vector3,
    carXs: [number, number, number],
    carZs: [number, number, number],
    objRadius = 0.08,
  ): number {
    // Parametric aerodynamic hull check against all 3 lowriders so debris/cash/vapes NEVER go through cars!
    // Car footprint: hw=1.20m + objRadius, hl=2.82m + objRadius, hood/cabin/trunk profile height 0.96..1.48m
    let hitSpinBoost = 0;
    const hw = 1.20 + objRadius;
    const hl = 2.82 + objRadius;
    for (let pass = 0; pass < 3; pass++) {
      let anyHit = false;
      for (let c = 0; c < 3; c++) {
        const cx = carXs[c];
        const cz = carZs[c];
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        if (Math.abs(dx) < hw && Math.abs(dz) < hl) {
          // Curved hood -> windshield/roof -> trunk height envelope along local Z
          const cabinT = 1.0 - clamp01(Math.abs(dz - 0.12) / 1.45);
          const hullH = 0.96 + 0.52 * (cabinT * cabinT * (3 - 2 * cabinT)) + objRadius;
          if (pos.y < hullH + 0.08) {
            const sideSign = dx >= 0 ? 1 : -1;
            // Top / center-hood hits ski upward over the windshield & roof; low fender hits ricochet laterally!
            if (pass >= 1 || pos.y >= hullH * 0.42 || Math.abs(dx) < 0.84) {
              const rampZ = clamp01((dz + hl) / (2 * hl));
              const nextCabinT = 1.0 - clamp01(Math.abs(dz + 0.35 - 0.12) / 1.45);
              const nextHullH = 0.96 + 0.52 * (nextCabinT * nextCabinT * (3 - 2 * nextCabinT)) + objRadius;
              const roofSafe = pass >= 2 ? 1.62 + objRadius : Math.max(hullH, nextHullH) + 0.16;
              pos.y = Math.max(pos.y, roofSafe + Math.sin(rampZ * Math.PI) * 0.42);
              pos.x += sideSign * (0.24 + (hw - Math.abs(dx)) * 0.25);
              pos.z += 0.35;
            } else {
              const penX = hw - Math.abs(dx);
              pos.x = cx + sideSign * (hw + 0.18 + penX * 0.65);
              pos.y = Math.max(pos.y + 0.26 + penX * 0.22, 1.56 + objRadius);
              pos.z += 0.28;
            }
            hitSpinBoost = 1.0;
            anyHit = true;
          }
        }
      }
      if (!anyHit) break;
    }
    return hitSpinBoost;
  }

  private evaluateCarMotion(
    cyc: number,
    carIdx: number,
    laneX: number,
    baseZ: number,
    _phase: number,
    wind: { w: number; dw: number; ddw: number },
  ): { x: number; z: number; vx: number; vz: number; ax: number; az: number; heaveHit: number; pitchHit: number; rollHit: number } {
    const u = ((cyc / LOWRIDER_CYCLE_SEC) % 1 + 1) % 1;
    const sp = this.evalCarBSplineC2(carIdx, u, laneX, baseZ);

    // Subtle cyclone crosswind drift (driver smoothly counter-steers against it; cars stay dead-level)
    const windGain = carIdx === 0 ? 0.12 : 0.10;
    const x = sp.x + wind.w * windGain;
    const z = sp.z;
    const vx = sp.vx + wind.dw * windGain;
    const vz = sp.vz;
    const ax = sp.ax + wind.ddw * windGain;
    const az = sp.az;

    return { x, z, vx, vz, ax, az, heaveHit: 0, pitchHit: 0, rollHit: 0 };
  }

  private sampleCamFovMm(u: number): number {
    const n = this.camFovKeyframes.length || 1;
    const scaled = (((u % 1) + 1) % 1) * n;
    const i0 = Math.floor(scaled) % n;
    const i1 = (i0 + 1) % n;
    const frac = scaled - Math.floor(scaled);
    const s = frac * frac * (3 - 2 * frac);
    return THREE.MathUtils.lerp(this.camFovKeyframes[i0] ?? 32, this.camFovKeyframes[i1] ?? 32, s);
  }

  public update(
    song: SongState,
    _dt: number,
    assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    this.syncAssets(assets);
    const t = song.time;
    const cyc = ((t % LOWRIDER_CYCLE_SEC) + LOWRIDER_CYCLE_SEC) % LOWRIDER_CYCLE_SEC;
    const beat = song.beatPulse;
    const windCross = this.evaluateCycloneWind(cyc);

    // 1. High-Speed Continuous Endless Conveyor Belt (exact 38x belt loop over 227.83s, zero seam!)
    const offsetZ = cyc * CRUISE_SPEED_MPS;
    this.positionBeltBlocks(offsetZ);
    this.roadCascadeUniform.value = offsetZ;

    // Subtle muted crimson streetlamp halos (low-key noir, never overpowering)
    for (let b = 0; b < this.blocks.length; b++) {
      const blk = this.blocks[b];
      const baseZ = blk.group.position.z;
      for (let k = 0; k < blk.beaconSprites.length; k++) {
        const sp = blk.beaconSprites[k];
        const worldZ = baseZ + sp.localZ;
        const cascadeWave = 0.5 + 0.5 * Math.sin(worldZ * 0.24 - t * 9.5 + sp.phase * 0.4);
        const pulse = 0.22 + 0.55 * Math.pow(cascadeWave, 2.4) + 0.1 * beat;
        sp.mat.opacity = clamp01(pulse * 0.36);
        const sc = 0.85 + 0.65 * clamp01(cascadeWave);
        sp.sprite.scale.set(sc, sc, 1);
      }
    }

    // Subtle sweeping red edge lights — barely kiss wet clearcoat & asphalt puddles
    for (let i = 0; i < this.sweepingRedLights.length; i++) {
      const sr = this.sweepingRedLights[i];
      const sweepZ = -28.0 + (((t * 28.0 + sr.phase * 36.0) % 38.0 + 38.0) % 38.0);
      sr.light.position.set(sr.sideX, i === 2 ? 4.2 : 2.1, sweepZ);
      sr.light.intensity = (i === 2 ? 2.8 : 4.2) + beat * 1.6;
    }

    if (this.skyMat) this.skyMat.uniforms.uTime.value = t;

    // 2. Apocalyptic Swirling Cyclone Funnel & Rising Debris Vortex
    for (let i = 0; i < this.funnelMats.length; i++) {
      this.funnelMats[i].uniforms.uTime.value = t;
    }
    if (this.debrisInst) {
      for (let i = 0; i < this.debrisSlots.length; i++) {
        const d = this.debrisSlots[i];
        const hU = (((d.heightBase + t * d.riseSpeed) % 1.0) + 1.0) % 1.0;
        const y = 3.0 + hU * 116.0;
        const coneR = d.radiusBase * (0.28 + 1.15 * Math.pow(hU, 1.35));
        const theta = d.angleOffset + t * d.angSpeed + (1.0 - hU) * 3.5;
        this._tmpPos.set(Math.cos(theta) * coneR, y, Math.sin(theta) * coneR);
        this._tmpEuler.set(t * d.tumbleX, t * d.tumbleY, theta);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        const fadeScale = Math.sin(hU * Math.PI);
        this._tmpScale.set(d.scaleX * fadeScale, d.scaleY * fadeScale, d.scaleZ * fadeScale);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.debrisInst.setMatrixAt(i, this._tmpMat);
      }
      this.debrisInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Aggressive AI-Driven Swerving, Subtle Controlled Wet Drifting & 99 BPM Groove
    // Updated BEFORE airborne debris so every piece resolves true collision against live car hulls!
    const distance = t * CRUISE_SPEED_MPS;
    const windDerivs = this.evaluateCycloneWindDerivs(cyc);
    let heroX = 0;
    let heroHeave = 0;
    const catchScores: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const mNow = this.evaluateCarMotion(cyc, i, c.laneX, c.baseZ, c.phase, windDerivs);
      const { vx, ax, vz, az } = mNow;

      // Subtle controlled wet-asphalt drifting: analytical C2 derivatives keep yaw & steering silky smooth!
      // Cars remain strictly flat & level horizontally on the asphalt (zero bounce, zero pitch, zero roll).
      const slipFactor = THREE.MathUtils.clamp(vx * 0.036 + ax * 0.008, -0.11, 0.11);
      const yawRad = THREE.MathUtils.clamp(-Math.atan2(vx, CRUISE_SPEED_MPS * 0.30) - slipFactor * 0.65, -0.16, 0.16);
      const steerAngleRad = THREE.MathUtils.clamp(
        ax * 0.024 + vx * 0.036 + slipFactor * 1.15 - windCross * 0.032,
        -0.30,
        0.30,
      );
      const brakeAmount = THREE.MathUtils.clamp(0.06 + Math.max(0, az * 0.22) + Math.max(0, -vz * 0.05), 0.04, 1.0);

      // Smooth lead-catcher tracking score (used with gentle softmax weights — zero snaps!)
      catchScores[i] = -vz * 0.60 - mNow.z * 0.32;

      this._tmpCarXs[i] = mNow.x;
      this._tmpCarZs[i] = mNow.z;
      if (i === 0) {
        heroX = mNow.x;
        heroHeave = 0;
      }

      c.rig.root.position.set(mNow.x, 0, mNow.z);
      c.rig.updateVisuals({
        speedMps: CRUISE_SPEED_MPS - vz,
        distanceTraveled: distance - (mNow.z - c.baseZ),
        steerAngleRad,
        brakeAmount,
        heave: 0,
        pitchRad: 0,
        rollRad: 0,
        yawRad,
        windCross,
        headlightsOn: true,
        underglowBoost: 0.26 + beat * 0.26,
      });
    }

    // Gentle continuous softmax blend across racers so camera pan glides smoothly onto whoever is catching P1
    const maxCS = Math.max(catchScores[0], catchScores[1], catchScores[2]);
    let wSum = 0;
    let catcherX = 0;
    let catcherZ = 0;
    for (let i = 0; i < 3; i++) {
      const w = Math.exp(THREE.MathUtils.clamp((catchScores[i] - maxCS) * 0.28, -6, 0));
      wSum += w;
      catcherX += this._tmpCarXs[i] * w;
      catcherZ += this._tmpCarZs[i] * w;
    }
    catcherX /= wSum;
    catcherZ /= wSum;

    // 3b. Street-Level Storm Debris, Falling Fat Cash Stacks (Gravity + Multi-Bounce Restitution),
    //     Aerodynamic Fluttering Loose Cash Bills, Sky Debris & Bright Yellow Geek Bar Vapes
    if (this.streetDebrisInst) {
      const zSpan = 82.0;
      for (let i = 0; i < this.streetDebrisSlots.length; i++) {
        const d = this.streetDebrisSlots[i];
        const travel = (d.z0 + t * CRUISE_SPEED_MPS * d.speedMult) % zSpan;
        const pz = -68.0 + ((travel + zSpan) % zSpan);
        const px =
          ((((d.x0 + windCross * d.windSensitivity * 2.6 + Math.sin(t * 2.4 + d.bobPhase) * 0.7) + 10.5) % 21.0 + 21.0) % 21.0) -
          10.5;
        const py = d.y0 + Math.abs(Math.sin(t * 5.2 + d.bobPhase)) * d.bobAmp + Math.abs(windCross) * 0.38;
        this._tmpPos.set(px, py, pz);
        const maxHalf = Math.max(0.23 * d.scaleX, 0.17 * d.scaleZ);
        const hitSpin = this.resolveCarDebrisCollision(this._tmpPos, this._tmpCarXs, this._tmpCarZs, maxHalf * 0.55);
        const spinMult = 1.0 + hitSpin * 1.95;
        this._tmpEuler.set(t * d.tumbleX * spinMult, t * d.tumbleY * spinMult, t * d.tumbleZ * spinMult);
        this._tmpQuat.setFromEuler(this._tmpEuler);
        const halfY = this.getRotatedBoxHalfY(this._tmpQuat, 0.23 * d.scaleX, 0.02 * d.scaleY, 0.17 * d.scaleZ);
        this._tmpPos.y = Math.max(this._tmpPos.y, this.getStreetSurfaceY(this._tmpPos.x) + halfY + 0.008);
        this._tmpScale.set(d.scaleX, d.scaleY, d.scaleZ);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.streetDebrisInst.setMatrixAt(i, this._tmpMat);
      }
      this.streetDebrisInst.instanceMatrix.needsUpdate = true;
    }

    if (this.cashStacksInst) {
      const G = 12.8;
      for (let i = 0; i < this.cashStackSlots.length; i++) {
        const d = this.cashStackSlots[i];
        const fallU = (((d.fallPhase + t / d.fallPeriod) % 1.0) + 1.0) % 1.0;
        const localT = fallU * d.fallPeriod;
        const restY = 0.039 * d.scale;
        const estX = d.x0 + windCross * d.windMult * 1.4;
        const floorY = this.getStreetSurfaceY(estX) + restY;
        const dropH = Math.max(2.0, d.startY - floorY);
        const tHit = Math.sqrt((2.0 * dropH) / G);

        let py = floorY;
        let rotDamp = 1.0;
        let slipDragZ = 0.0;
        let settled = false;
        if (localT < tHit) {
          py = d.startY - 0.5 * G * localT * localT;
        } else {
          // Varied per-brick restitution & energy loss so cash stacks don't bounce uniformly
          let bt = localT - tHit;
          slipDragZ = bt * (11.5 + d.restitution * 9.0);
          let vB = Math.sqrt(2.0 * G * dropH) * d.restitution;
          let bounced = false;
          for (let b = 0; b < 3; b++) {
            const tb = (2.0 * vB) / G;
            if (bt < tb) {
              py = floorY + vB * bt - 0.5 * G * bt * bt;
              rotDamp = Math.pow(0.42, b + 1);
              bounced = true;
              break;
            }
            bt -= tb;
            vB *= d.restitution * 0.85;
          }
          if (!bounced) {
            py = floorY;
            rotDamp = 0.0;
            settled = true;
          }
        }
        const pz = d.z0 + fallU * (d.driftZ * 0.45) + slipDragZ;
        const px = d.x0 + windCross * d.windMult * (0.35 + Math.min(1.0, localT / tHit) * 2.2);
        this._tmpPos.set(px, py, pz);
        const hitSpin = this.resolveCarDebrisCollision(this._tmpPos, this._tmpCarXs, this._tmpCarZs, 0.11 * d.scale);
        const spinFactor = rotDamp + hitSpin * 1.85;
        const airTilt = settled && hitSpin === 0 ? 0.0 : rotDamp;
        this._tmpEuler.set(
          t * d.spinX * airTilt + (hitSpin > 0 ? t * d.spinX * 1.4 : 0),
          t * d.spinY * (0.35 + spinFactor * 0.65),
          t * d.spinZ * airTilt + (hitSpin > 0 ? t * d.spinZ * 1.4 : 0),
        );
        this._tmpQuat.setFromEuler(this._tmpEuler);
        const halfY = this.getRotatedBoxHalfY(this._tmpQuat, 0.11 * d.scale, 0.039 * d.scale, 0.0525 * d.scale);
        this._tmpPos.y = Math.max(this._tmpPos.y, this.getStreetSurfaceY(this._tmpPos.x) + halfY + 0.004);
        this._tmpScale.setScalar(d.scale);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.cashStacksInst.setMatrixAt(i, this._tmpMat);
      }
      this.cashStacksInst.instanceMatrix.needsUpdate = true;
    }

    if (this.cashBillsInst) {
      for (let i = 0; i < this.cashBillSlots.length; i++) {
        const b = this.cashBillSlots[i];
        const fallU = (((b.fallPhase + t / b.fallPeriod) % 1.0) + 1.0) % 1.0;
        const flAng = t * b.flutterFreq + b.fallPhase * 6.283;
        // Paper aerodynamics: lift slows descent during horizontal bank angles + slipstream eddy bounce near asphalt
        const aeroLift = 0.42 + 0.58 * Math.abs(Math.sin(flAng));
        const rawY = b.startY * (1.0 - Math.pow(fallU, 0.85)) + Math.sin(flAng * 1.3) * 0.42 * aeroLift;
        const px =
          b.x0 +
          Math.sin(flAng * 0.72) * b.flutterAmp * 1.25 +
          Math.cos(flAng * 0.35) * 0.55 +
          windCross * fallU * 3.5;
        const baseFloor = this.getStreetSurfaceY(px) + 0.10 * b.scale;
        const py =
          rawY > baseFloor
            ? rawY
            : baseFloor + Math.abs(Math.sin((baseFloor - rawY) * 4.2 + b.fallPhase * 9.0)) * 0.85;
        const wakeBoost = rawY < baseFloor + 0.35 ? (baseFloor + 0.35 - rawY) * 16.0 : 0.0;
        const pz = b.z0 + fallU * b.driftZ + wakeBoost;
        this._tmpPos.set(px, py, pz);
        const hitSpin = this.resolveCarDebrisCollision(this._tmpPos, this._tmpCarXs, this._tmpCarZs, 0.09 * b.scale);
        this._tmpEuler.set(
          Math.sin(flAng) * 1.25 + hitSpin * 1.6,
          t * b.spinY * (1.0 + hitSpin * 1.6),
          Math.cos(flAng * 0.92) * 0.95,
        );
        this._tmpQuat.setFromEuler(this._tmpEuler);
        const halfY = this.getRotatedBoxHalfY(this._tmpQuat, 0.10 * b.scale, 0.0475 * b.scale, 0.002 * b.scale);
        this._tmpPos.y = Math.max(this._tmpPos.y, this.getStreetSurfaceY(this._tmpPos.x) + halfY + 0.008);
        this._tmpScale.setScalar(b.scale);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.cashBillsInst.setMatrixAt(i, this._tmpMat);
      }
      this.cashBillsInst.instanceMatrix.needsUpdate = true;
    }

    if (this.skyDebrisInst) {
      const GD = 13.4;
      for (let i = 0; i < this.skyDebrisSlots.length; i++) {
        const d = this.skyDebrisSlots[i];
        const fallU = (((d.fallPhase + t / d.fallPeriod) % 1.0) + 1.0) % 1.0;
        const localT = fallU * d.fallPeriod;
        const restY = 0.0225 * d.sy;
        const estX = d.x0 + windCross * d.windMult * 1.5;
        const floorY = this.getStreetSurfaceY(estX) + restY;
        const dropH = Math.max(2.0, d.startY - floorY);
        const tHit = Math.sqrt((2.0 * dropH) / GD);

        let py = floorY;
        let rotDamp = 1.0;
        let slipDragZ = 0.0;
        let settled = false;
        if (localT < tHit) {
          py = d.startY - 0.5 * GD * localT * localT;
        } else {
          // Real parabolic street bounces & forward skid for falling debris shards (zero ground clipping!)
          let bt = localT - tHit;
          slipDragZ = bt * (14.0 + d.restitution * 10.0);
          let vB = Math.sqrt(2.0 * GD * dropH) * d.restitution;
          let bounced = false;
          for (let b = 0; b < 3; b++) {
            const tb = (2.0 * vB) / GD;
            if (bt < tb) {
              py = floorY + vB * bt - 0.5 * GD * bt * bt;
              rotDamp = Math.pow(0.45, b + 1);
              bounced = true;
              break;
            }
            bt -= tb;
            vB *= d.restitution * 0.82;
          }
          if (!bounced) {
            py = floorY;
            rotDamp = 0.0;
            settled = true;
          }
        }
        const pz = d.z0 + fallU * (d.driftZ * 0.5) + slipDragZ;
        const px = d.x0 + windCross * d.windMult * (0.35 + Math.min(1.0, localT / tHit) * 2.5);
        this._tmpPos.set(px, py, pz);
        const maxHalf = Math.max(0.275 * d.sx, 0.18 * d.sz);
        const hitSpin = this.resolveCarDebrisCollision(this._tmpPos, this._tmpCarXs, this._tmpCarZs, maxHalf * 0.6);
        const airTilt = settled && hitSpin === 0 ? 0.0 : rotDamp;
        this._tmpEuler.set(
          t * d.spinX * (airTilt + hitSpin * 1.6),
          t * d.spinY * (0.4 + (rotDamp + hitSpin * 1.6) * 0.6),
          t * d.spinZ * (airTilt + hitSpin * 1.6),
        );
        this._tmpQuat.setFromEuler(this._tmpEuler);
        const halfY = this.getRotatedBoxHalfY(this._tmpQuat, 0.275 * d.sx, 0.0225 * d.sy, 0.18 * d.sz);
        this._tmpPos.y = Math.max(this._tmpPos.y, this.getStreetSurfaceY(this._tmpPos.x) + halfY + 0.006);
        this._tmpScale.set(d.sx, d.sy, d.sz);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.skyDebrisInst.setMatrixAt(i, this._tmpMat);
      }
      this.skyDebrisInst.instanceMatrix.needsUpdate = true;
    }

    if (this.vapesInst) {
      const GV = 12.2;
      for (let i = 0; i < this.vapeSlots.length; i++) {
        const v = this.vapeSlots[i];
        const fallU = (((v.fallPhase + t / v.fallPeriod) % 1.0) + 1.0) % 1.0;
        const localT = fallU * v.fallPeriod;
        const flatRestY = 0.016 * v.scale;
        const estX = v.x0 + windCross * v.windMult * 1.4;
        const floorY = this.getStreetSurfaceY(estX) + flatRestY;
        const dropH = Math.max(2.0, v.startY - floorY);
        const tHit = Math.sqrt((2.0 * dropH) / GV);
        let py = floorY;
        let rotDamp = 1.0;
        let slipDragZ = 0.0;
        let settled = false;
        if (localT < tHit) {
          py = v.startY - 0.5 * GV * localT * localT;
        } else {
          let bt = localT - tHit;
          slipDragZ = bt * (11.0 + v.restitution * 7.5);
          let vB = Math.sqrt(2.0 * GV * dropH) * v.restitution;
          let bounced = false;
          for (let b = 0; b < 2; b++) {
            const tb = (2.0 * vB) / GV;
            if (bt < tb) {
              py = floorY + vB * bt - 0.5 * GV * bt * bt;
              rotDamp = Math.pow(0.45, b + 1);
              bounced = true;
              break;
            }
            bt -= tb;
            vB *= v.restitution * 0.8;
          }
          if (!bounced) {
            py = floorY;
            rotDamp = 0.0;
            settled = true;
          }
        }
        const pz = v.z0 + fallU * (v.driftZ * 0.55) + slipDragZ;
        const px = v.x0 + windCross * v.windMult * (0.35 + Math.min(1.0, localT / tHit) * 2.4);
        this._tmpPos.set(px, py, pz);
        const hitSpin = this.resolveCarDebrisCollision(this._tmpPos, this._tmpCarXs, this._tmpCarZs, 0.045 * v.scale);
        if (settled && hitSpin === 0) {
          // Rest flat on its broad face on wet asphalt instead of spinning vertically underground!
          this._tmpEuler.set(Math.PI * 0.5, 0.0, t * v.spinY * 0.25);
        } else {
          const spinMult = rotDamp + hitSpin * 2.0;
          this._tmpEuler.set(t * v.spinX * spinMult, t * v.spinY * (0.4 + spinMult * 0.6), t * v.spinZ * spinMult);
        }
        this._tmpQuat.setFromEuler(this._tmpEuler);
        const halfY = this.getRotatedBoxHalfY(this._tmpQuat, 0.026 * v.scale, 0.045 * v.scale, 0.016 * v.scale);
        this._tmpPos.y = Math.max(this._tmpPos.y, this.getStreetSurfaceY(this._tmpPos.x) + halfY + 0.004);
        this._tmpScale.setScalar(v.scale);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.vapesInst.setMatrixAt(i, this._tmpMat);
      }
      this.vapesInst.instanceMatrix.needsUpdate = true;
    }

    // 3c. High-Speed Rear-Tire Wet Water Spray Mist
    if (this.sprayInst) {
      for (let i = 0; i < this.spraySlots.length; i++) {
        const s = this.spraySlots[i];
        const car = this.cars[s.carIdx];
        const life = (((s.phase + t * 3.8) % 1.0) + 1.0) % 1.0;
        const wx = car.rig.root.position.x + s.wheelSide * 0.91 + s.spreadX * (0.4 + life * 1.5) + windCross * life * 0.65;
        const sc = s.size * (0.45 + life * 1.7) * (1.0 - life * 0.68);
        const wy = Math.max(0.08 + life * s.liftRate * 1.15, sc * 0.165);
        const wz = car.rig.root.position.z + 1.55 + life * (s.driftBack + 1.2);
        this._tmpPos.set(wx, wy, wz);
        this._tmpQuat.identity();
        this._tmpScale.setScalar(Math.max(0.01, sc));
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.sprayInst.setMatrixAt(i, this._tmpMat);
      }
      this.sprayInst.instanceMatrix.needsUpdate = true;
    }

    // 4. Wind-Sheared High-Speed Rain Streaks (faster intense 200+ mph wind shear)
    if (this.rainMesh) {
      const windTiltZ = -0.56;
      const windTiltX = -windCross * 0.18;
      this._tmpEuler.set(windTiltZ, 0, windTiltX);
      this._tmpQuat.setFromEuler(this._tmpEuler);
      for (let i = 0; i < this.rainData.length; i++) {
        const r = this.rainData[i];
        const py = 18.0 - ((r.y0 + t * (r.speed * 1.35)) % 18.0);
        const px = ((((r.x + windCross * t * 2.2) + 18.0) % 36.0 + 36.0) % 36.0) - 18.0;
        const pz = 8.0 - (((8.0 - r.z + t * 58.0) % 64.0 + 64.0) % 64.0);
        this._tmpPos.set(px, py, pz);
        this._tmpScale.setScalar(1);
        this._tmpMat.compose(this._tmpPos, this._tmpQuat, this._tmpScale);
        this.rainMesh.setMatrixAt(i, this._tmpMat);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    }

    // 5. Full 3:47.8 Choreographed Blockbuster Camera + Lead-Catcher Tracking + Speed Shake + Geek Bar Lens Smack
    let currentMm = 32;
    if (this.camRef && this.camPosCurve && this.camLookCurve) {
      const u = cyc / LOWRIDER_CYCLE_SEC; // 0..1 seamless full-song race orbit
      const rad = u * Math.PI * 2.0;

      // Uniform getPoint(u) matches carCurves segment-for-segment
      this.camPosCurve.getPoint(u, this._tmpCamPos);
      this.camLookCurve.getPoint(u, this._tmpCamLook);

      // Moderate camera rig wobble (arm flex + wind buffeting) & asphalt speed shake
      // Strictly integer harmonics of rad -> exact zero seam delta between t = 0 and t = 227.83s
      const shakeAmp =
        0.95 +
        0.35 * Math.sin(rad * 29.0 + 0.6) +
        0.25 * Math.cos(rad * 53.0 - 0.4) +
        0.30 * Math.min(1.4, Math.abs(windCross));
      const wobbleX =
        0.028 * Math.sin(rad * 24.0 + 0.2) +
        0.018 * Math.cos(rad * 43.0 - 0.9) +
        windCross * 0.024;
      const wobbleY =
        0.020 * Math.cos(rad * 31.0 - 0.4) +
        0.014 * Math.sin(rad * 57.0 + 1.3);
      const wobbleRoll =
        0.014 * Math.sin(rad * 21.0 + 0.5) +
        0.009 * Math.cos(rad * 38.0 - 1.1) +
        windCross * 0.008;

      let shakeX =
        wobbleX +
        (0.018 * Math.sin(rad * 113.0 + 0.3) +
          0.012 * Math.cos(rad * 197.0 + 1.4) +
          0.007 * Math.sin(rad * 311.0 - 0.7)) *
          shakeAmp;
      let shakeY =
        wobbleY +
        (0.015 * Math.cos(rad * 139.0 - 0.5) +
          0.010 * Math.sin(rad * 233.0 + 0.9) +
          0.006 * Math.cos(rad * 359.0 + 1.8)) *
          shakeAmp;
      let shakeRoll =
        wobbleRoll +
        (0.006 * Math.sin(rad * 89.0 + 1.1) + 0.004 * Math.cos(rad * 167.0 - 0.8)) * shakeAmp;

      // Impact shudder across the lens face when the bright yellow Geek Bar smacks the camera at t = 47.15s
      const SMACK_T = 47.15;
      const dtSmack = cyc - SMACK_T;
      if (dtSmack >= 0 && dtSmack < 0.38) {
        const joltEnv = Math.exp(-dtSmack * 12.5);
        shakeX += Math.sin(dtSmack * 72.0) * 0.088 * joltEnv;
        shakeY += Math.cos(dtSmack * 60.0) * 0.070 * joltEnv;
        shakeRoll += Math.sin(dtSmack * 48.0) * 0.042 * joltEnv;
      }

      const camY = Math.max(0.34, this._tmpCamPos.y + shakeY);
      const centerTrackWeight = Math.max(0, 1.0 - Math.abs(this._tmpCamPos.x) / 6.0);
      const heroTrackX = heroX * 0.12 * centerTrackWeight;
      this.camRef.position.set(
        this._tmpCamPos.x + heroTrackX + shakeX,
        camY,
        this._tmpCamPos.z,
      );
      // Aim blends choreographed lead look with smooth softmax lead-catcher gaze (never snappy!)
      const aimFloatX = 0.045 * Math.sin(rad * 27.0 + 1.2) + 0.024 * Math.cos(rad * 51.0 - 0.3);
      const aimFloatY = 0.030 * Math.cos(rad * 33.0 - 0.7) + 0.016 * Math.sin(rad * 61.0 + 0.9);
      const aimX = THREE.MathUtils.lerp(this._tmpCamLook.x, catcherX, 0.22) + heroTrackX + shakeX * 0.35 + aimFloatX;
      const aimZ = THREE.MathUtils.lerp(this._tmpCamLook.z, catcherZ, 0.22);
      const aimY = Math.max(
        camY * 0.94 + 0.28,
        this._tmpCamLook.y + heroHeave * 0.20 + shakeY * 0.35 + aimFloatY,
      );
      this.camRef.lookAt(aimX, aimY, aimZ);
      this.camRef.rotateZ(shakeRoll);
      currentMm = this.sampleCamFovMm(u);
      this.camRef.fov = focalMmToFovDeg(currentMm);
      this.camRef.updateProjectionMatrix();

      // Animate Bright Yellow Geek Bar Camera-Smack Vape (45.95s -> smacks camera glass at 47.15s -> spins off!)
      if (this.heroSmackVape) {
        if (cyc >= 45.95 && cyc <= 48.35) {
          this.heroSmackVape.visible = true;
          this.camRef.getWorldDirection(this._tmpCamFwd);
          this._tmpCamRight.crossVectors(this._tmpCamFwd, this.camRef.up).normalize();
          this._tmpCamUp.crossVectors(this._tmpCamRight, this._tmpCamFwd).normalize();

          if (cyc < SMACK_T) {
            const p = (cyc - 45.95) / (SMACK_T - 45.95);
            const easeP = p * p;
            const fwdDist = THREE.MathUtils.lerp(10.5, 0.30, easeP);
            const rx = THREE.MathUtils.lerp(1.5, 0.0, easeP);
            const ry = THREE.MathUtils.lerp(0.95, 0.0, easeP);
            this.heroSmackVape.position
              .copy(this.camRef.position)
              .addScaledVector(this._tmpCamFwd, fwdDist)
              .addScaledVector(this._tmpCamRight, rx)
              .addScaledVector(this._tmpCamUp, ry);
            // Keep screen face glancing toward camera at peak impact so Geek Bar & glowing screen are crystal clear!
            this.heroSmackVape.rotation.set(
              (1 - easeP) * 10.5 + 0.12,
              (1 - easeP) * 12.6 + 0.18,
              (1 - easeP) * 8.4 + 0.35,
            );
          } else {
            const r = (cyc - SMACK_T) / (48.35 - SMACK_T);
            const fwdDist = 0.30 + r * 2.6;
            const rx = -r * 1.95;
            const ry = Math.sin(r * Math.PI * 0.7) * 0.60 - r * 0.38;
            this.heroSmackVape.position
              .copy(this.camRef.position)
              .addScaledVector(this._tmpCamFwd, fwdDist)
              .addScaledVector(this._tmpCamRight, rx)
              .addScaledVector(this._tmpCamUp, ry);
            this.heroSmackVape.rotation.set(
              0.12 - r * 26.0,
              0.18 + r * 22.0,
              0.35 - r * 28.0,
            );
          }
        } else {
          this.heroSmackVape.visible = false;
        }
      }

      // Dynamic optical rack-focus locking smoothly onto the car catching/holding P1
      const nF = this.camFocusCarKeyframes.length || 1;
      const scaledF = (((u % 1) + 1) % 1) * nF;
      const fi0 = Math.floor(scaledF) % nF;
      const fi1 = (fi0 + 1) % nF;
      const fFrac = scaledF - Math.floor(scaledF);
      const fSmooth = fFrac * fFrac * (3 - 2 * fFrac);
      const c0 = this.cars[this.camFocusCarKeyframes[fi0] ?? 0]?.rig.root.position;
      const c1 = this.cars[this.camFocusCarKeyframes[fi1] ?? 0]?.rig.root.position;
      if (c0 && c1) {
        this._tmpFocusTarget.lerpVectors(c0, c1, fSmooth);
        this._tmpFocusTarget.y += 0.72;
        this.smoothFocusDist = Math.max(1.8, this.camRef.position.distanceTo(this._tmpFocusTarget));
      }
    }

    // Subtle Gaussian/bokeh scaled smoothly by lens focal length (crisper on 24mm cranes, creamier on 56mm front/side shots)
    const subtleAperture = THREE.MathUtils.clamp(0.46 + ((currentMm - 22) / 38) * 0.20, 0.46, 0.66);
    return {
      cameraOverride: true,
      focusDistance: this.smoothFocusDist,
      aperture: subtleAperture,
      exposure: 0.98,
      starburstBoost: 0,
    };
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
    this.disposed = true;
    if (this.camRef) {
      this.camRef.far = this.origCamFar;
      this.camRef.updateProjectionMatrix();
    }
    for (const c of this.cars) c.rig.dispose();
    this.textures?.dispose();
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    for (const t of this.disposableTexs) t.dispose();
  }
}
