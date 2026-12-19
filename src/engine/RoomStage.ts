import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SceneId, SongState } from './songMap';
import { AssetStore } from './AssetStore';
import { CameraMode, evaluateSequenceShot, focalMmToFovDeg } from './cinematicDirector';
import {
  createSharedSurfaceMicroTextures,
  getSharedBrushedMetalTextures,
} from './proceduralTextures';
import { evaluateSphereReveal, SphereHologramOverlay } from './sphereHologram';

export type QualityMode = 'auto' | 'fast' | 'high';

export interface LensSettings {
  focusDistance?: number;
  aperture?: number;
  exposure?: number;
  globalBlur?: number;
  cameraOverride?: boolean;
  foundFootage?: number;
  bloodDrip?: number;
  starburstBoost?: number;
}

export interface RoomSimulation {
  readonly id: number;
  readonly blurAmount?: number;
  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
    isSoftwareGl: boolean,
  ): void;
  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode?: CameraMode,
  ): LensSettings | void;
  setSeed?(seed: number): void;
  getSequenceSummary?(): { seed: number; beats: string[] } | null;
  onAssetsChanged?(assets: AssetStore): void;
  dispose(): void;
}

interface FilmGrade {
  tint: [number, number, number];
  lift: [number, number, number];
  contrast: number;
  sat: number;
  vignette: number;
  grain: number;
}

const DEFAULT_GRADE: FilmGrade = {
  tint: [1.0, 1.0, 1.0],
  lift: [0.0, 0.0, 0.0],
  contrast: 1.03,
  sat: 0.86,
  vignette: 0.22,
  grain: 0.018,
};

// Film-still color grades per scene (zero extra passes — runs inside single post quad)
const SCENE_GRADES: Record<SceneId, FilmGrade> = {
  1: { tint: [1.0, 0.98, 1.01], lift: [0.002, 0.002, 0.006], contrast: 1.08, sat: 0.94, vignette: 0.24, grain: 0.019 }, // Obsidian Eye Room
  2: { tint: [0.99, 0.98, 1.02], lift: [0.006, 0.006, 0.012], contrast: 1.08, sat: 0.95, vignette: 0.24, grain: 0.02 }, // Dark Spooky Storm Bedroom
  3: { tint: [0.98, 0.99, 1.03], lift: [0.004, 0.005, 0.010], contrast: 1.09, sat: 0.98, vignette: 0.22, grain: 0.017 }, // Obsidian/Steel/Crimson Clone Corridor
  4: { tint: [0.96, 1.02, 1.02], lift: [0.002, 0.004, 0.008], contrast: 1.09, sat: 1.0, vignette: 0.22, grain: 0.017 }, // Green-Black/Steel Morgue
  5: { tint: [1.04, 0.97, 0.95], lift: [0.006, 0.003, 0.004], contrast: 1.08, sat: 0.98, vignette: 0.22, grain: 0.016 }, // Nocturnal Walnut & Blood Crimson Funeral Chapel
  6: { tint: [0.96, 1.00, 1.04], lift: [0.003, 0.004, 0.010], contrast: 1.09, sat: 1.02, vignette: 0.22, grain: 0.017 }, // Teal/Amber/Charcoal Futuristic Lab
  7: { tint: [0.98, 1.01, 1.02], lift: [0.003, 0.005, 0.01], contrast: 1.08, sat: 0.92, vignette: 0.24, grain: 0.021 }, // MK-U Lab VHS
  8: { tint: [0.99, 0.98, 1.02], lift: [0.004, 0.003, 0.008], contrast: 1.08, sat: 0.94, vignette: 0.24, grain: 0.019 }, // Noir Precinct Lineup
  9: { tint: [0.97, 0.98, 1.04], lift: [0.004, 0.005, 0.012], contrast: 1.08, sat: 1.0, vignette: 0.2, grain: 0.016 }, // Royal Navy & Slate Flood
  10: { tint: [1.04, 0.98, 0.91], lift: [0.005, 0.003, 0.002], contrast: 1.07, sat: 0.88, vignette: 0.28, grain: 0.02 }, // Pure Gothic Cathedral
  11: { tint: [1.0, 0.98, 1.01], lift: [0.004, 0.003, 0.008], contrast: 1.08, sat: 0.96, vignette: 0.23, grain: 0.018 }, // Noir Lecture Hall
  12: { tint: [0.98, 0.98, 1.03], lift: [0.003, 0.004, 0.010], contrast: 1.08, sat: 0.98, vignette: 0.22, grain: 0.017 }, // Smoked Glass & Crimson/Amber Box
  13: { tint: [1.05, 0.95, 0.94], lift: [0.008, 0.002, 0.003], contrast: 1.08, sat: 1.02, vignette: 0.24, grain: 0.018 }, // Baptism Water->Blood Pool
  14: { tint: [0.99, 0.98, 1.02], lift: [0.003, 0.004, 0.010], contrast: 1.08, sat: 0.98, vignette: 0.19, grain: 0.015 }, // Noir Navy Office
  15: { tint: [1.03, 0.97, 0.96], lift: [0.004, 0.003, 0.006], contrast: 1.1, sat: 1.02, vignette: 0.21, grain: 0.017 }, // Crimson/Amber Speaker Hall
  16: { tint: [1.01, 0.97, 1.02], lift: [0.004, 0.003, 0.01], contrast: 1.06, sat: 0.96, vignette: 0.22, grain: 0.017 }, // Suburban Doorway Twilight
  17: { tint: [1.03, 0.97, 0.98], lift: [0, 0, 0], contrast: 1.05, sat: 0.92, vignette: 0.24, grain: 0.02 }, // Red->Black Monarch Room (pure black floor preserved)
  18: { tint: [0.99, 0.99, 1.02], lift: [0.004, 0.004, 0.008], contrast: 1.08, sat: 0.96, vignette: 0.22, grain: 0.018 }, // Noir Industrial Assembly
  19: { tint: [1.02, 0.97, 0.96], lift: [0.004, 0.003, 0.006], contrast: 1.09, sat: 1.02, vignette: 0.2, grain: 0.016 }, // Chrome/Glass/Amber-Crimson Vending Lounge
  20: { tint: [1.03, 0.97, 0.95], lift: [0.004, 0.003, 0.004], contrast: 1.08, sat: 1.0, vignette: 0.21, grain: 0.017 }, // Gold & Obsidian Lift
  21: { tint: [1.03, 0.97, 0.95], lift: [0.005, 0.003, 0.004], contrast: 1.07, sat: 1.0, vignette: 0.2, grain: 0.016 }, // Noir Atelier Dollhouse
  22: { tint: [1.04, 0.97, 0.94], lift: [0.005, 0.003, 0.004], contrast: 1.09, sat: 1.04, vignette: 0.19, grain: 0.017 }, // Crimson/Gold/Black 2:47 AM Studio
  23: { tint: [0.98, 0.98, 1.02], lift: [0.002, 0.002, 0.006], contrast: 1.08, sat: 0.94, vignette: 0.25, grain: 0.02 }, // Late-Night CRT Noir Bedroom Nook
  24: { tint: [1.01, 0.97, 0.97], lift: [0.001, 0.001, 0.002], contrast: 1.13, sat: 0.96, vignette: 0.24, grain: 0.017 }, // Raindrops Noir Photorealism Intro
  25: { tint: [1.03, 0.98, 0.95], lift: [0.002, 0.002, 0.003], contrast: 1.08, sat: 1.04, vignette: 0.2, grain: 0.016 }, // South LA Night Court Dirt Bikes
  26: { tint: [1.0, 1.0, 1.0], lift: [0.0, 0.0, 0.0], contrast: 1.04, sat: 1.0, vignette: 0.06, grain: 0.01 }, // EMPIRE 3D Pure Black Studio
  27: { tint: [1.01, 0.97, 0.97], lift: [0.001, 0.001, 0.002], contrast: 1.12, sat: 0.98, vignette: 0.24, grain: 0.017 }, // TAKE THE STAIRS Skyscraper Ascent
  28: { tint: [1.0, 0.99, 1.01], lift: [0.0, 0.0, 0.001], contrast: 1.11, sat: 0.98, vignette: 0.24, grain: 0.016 }, // Endless Lowrider B-Roll Wet Crimson Noir
};

const POST_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const POST_FRAGMENT = `
  #include <packing>

  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform vec2 uTexelSize;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uFocusDist;
  uniform float uAperture;
  uniform float uGlobalBlur;
  uniform float uFoundFootage;
  uniform float uTime;
  uniform float uFreezeGrain;
  uniform float uSampleCount;
  uniform vec3 uGradeTint;
  uniform vec3 uGradeLift;
  uniform float uGradeContrast;
  uniform float uGradeSat;
  uniform float uVignette;
  uniform float uGrain;
  uniform float uHalationBoost;
  uniform float uBloomStrength;
  uniform float uStarburst;
  uniform float uBloodDrip;

  varying vec2 vUv;

  float getLinearDepth(vec2 uv) {
    float fragCoordZ = texture2D(tDepth, uv).x;
    float viewZ = perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
    return -viewZ;
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 baseUv = vUv;
    if (uFoundFootage > 0.05) {
      float band = smoothstep(0.08, 0.0, abs(vUv.y - fract(uTime * 0.11)));
      float track = (hash12(vec2(floor(vUv.y * 180.0), floor(uTime * 24.0))) - 0.5) * 0.004 * band * uFoundFootage;
      baseUv.x = clamp(baseUv.x + track, 0.001, 0.999);
    }

    float centerDepth = getLinearDepth(baseUv);
    float depthDiff = abs(centerDepth - uFocusDist);
    float activeAp = max(0.0, uAperture - 0.22);
    float highAp = smoothstep(0.18, 0.48, activeAp);
    float maxCoc = mix(0.72, 1.45, highAp);
    float coc = clamp((depthDiff / max(1.3, uFocusDist * 1.05)) * activeAp * mix(1.0, 1.32, highAp), 0.0, maxCoc);
    float radiusPx = max(coc * mix(3.4, 4.6, highAp), uGlobalBlur * 3.2);

    vec4 centerCol = texture2D(tDiffuse, baseUv);
    vec3 col = centerCol.rgb;

    if (radiusPx > 0.45) {
      vec3 acc = centerCol.rgb;
      float wAcc = 1.0;
      const float GOLDEN = 2.39996323;
      int taps = int(uSampleCount);
      for (int i = 1; i <= 10; i++) {
        if (i > taps) break;
        float fi = float(i);
        float rn = sqrt(fi / float(taps));
        float r = rn * radiusPx;
        float theta = fi * GOLDEN;
        vec2 offset = vec2(cos(theta), sin(theta)) * r * uTexelSize;
        vec2 suv = clamp(baseUv + offset, vec2(0.002), vec2(0.998));
        vec3 s = texture2D(tDiffuse, suv).rgb;
        float sDepth = getLinearDepth(suv);
        float sCoc = clamp((abs(sDepth - uFocusDist) / max(1.3, uFocusDist * 1.05)) * activeAp * mix(1.0, 1.32, highAp), 0.0, maxCoc);
        float bleedGuard = sDepth > centerDepth ? smoothstep(0.02, 0.28, max(coc, sCoc * 0.85)) : 1.0;
        float gaussW = mix(1.0, exp(-rn * rn * 1.35), highAp);
        float lumW = 1.0 + max(0.0, dot(s, vec3(0.299, 0.587, 0.114)) - 0.64) * mix(0.85, 1.55, highAp);
        float w = gaussW * lumW * bleedGuard;
        acc += s * w;
        wAcc += w;
      }
      col = acc / wAcc;
    }

    if (uFoundFootage > 0.05) {
      float shift = 0.0014 * uFoundFootage;
      float rCh = texture2D(tDiffuse, clamp(baseUv + vec2(shift, 0.0), 0.0, 1.0)).r;
      float bCh = texture2D(tDiffuse, clamp(baseUv - vec2(shift, 0.0), 0.0, 1.0)).b;
      col.r = mix(col.r, rCh, 0.36 * uFoundFootage);
      col.b = mix(col.b, bCh, 0.36 * uFoundFootage);
      float scanline = sin(vUv.y * 540.0) * 0.022 * uFoundFootage;
      col -= scanline;
    }

    // Soft chromatic retrofuturist bloom + optical halation
    vec3 halo = vec3(0.0);
    vec2 hOff = uTexelSize * 8.0;
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(hOff.x, 0.0), 0.0, 1.0)).rgb - 0.58);
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv - vec2(hOff.x, 0.0), 0.0, 1.0)).rgb - 0.58);
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(0.0, hOff.y), 0.0, 1.0)).rgb - 0.58);
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv - vec2(0.0, hOff.y), 0.0, 1.0)).rgb - 0.58);

    vec2 wOff = uTexelSize * 19.0;
    vec3 wideBloom = vec3(0.0);
    wideBloom += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(wOff.x, wOff.y), 0.0, 1.0)).rgb - 0.52);
    wideBloom += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(-wOff.x, wOff.y), 0.0, 1.0)).rgb - 0.52);
    wideBloom += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(wOff.x, -wOff.y), 0.0, 1.0)).rgb - 0.52);
    wideBloom += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(-wOff.x, -wOff.y), 0.0, 1.0)).rgb - 0.52);

    vec3 bloomCol = halo * (0.08 * uHalationBoost) + wideBloom * (0.12 * uBloomStrength);
    // Restrained neutral silver & sodium-amber atmospheric bloom (zero purple/magenta cast)
    vec3 mysticTint = mix(vec3(0.95, 1.0, 1.03), vec3(1.06, 0.96, 0.88), 0.5 + 0.5 * sin(vUv.x * 3.1415 + uTime * 0.35));
    bloomCol *= mix(vec3(1.0), mysticTint, clamp(uBloomStrength, 0.0, 1.0) * 0.55);
    col += bloomCol;

    // Bright yellow starburst diffraction ONLY on transient song hits, NEVER covering center subject (Lotty)
    if (uStarburst > 0.02) {
      vec2 sp = (vUv - 0.5) * vec2(1.333, 1.0);
      float sr = length(sp);
      float ang = atan(sp.y, sp.x);
      float clearSubject = smoothstep(0.20, 0.48, sr);
      float rays = pow(abs(cos(ang * 4.0 + uTime * 1.2)), 16.0) * 0.85
                 + pow(abs(cos(ang * 6.0 - uTime * 0.9)), 22.0) * 0.55;
      float streak = exp(-sr * 1.8) * rays * clearSubject;
      // Anchor glints strictly to off-center bright highlights (never a center chest glow)
      float hi = max(0.0, dot(halo + wideBloom, vec3(0.35)) - 0.14) * clearSubject;
      vec3 yellowStar = vec3(1.0, 0.88, 0.16);
      col += yellowStar * uStarburst * (streak * 0.28 + hi * 0.42);
    }

    // Film-still color grade (tailored per scene, preserving pure blacks where authored)
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, uGradeSat);
    col *= uGradeTint;
    col = max(vec3(0.0), (col - 0.005) * uGradeContrast) + uGradeLift * smoothstep(0.01, 0.14, luma);
    col = pow(col, vec3(1.01));

    // Baptism camera blood-dip: a few sparse dark viscous drips sliding down the lens (zero red stripes, subject always clear)
    if (uBloodDrip > 0.01) {
      float dripMask = 0.0;
      float rimMask = 0.0;
      float yFromTop = 1.0 - vUv.y;

      float xPos[4];
      xPos[0] = 0.11; xPos[1] = 0.24; xPos[2] = 0.78; xPos[3] = 0.91;
      float reachScale[4];
      reachScale[0] = 0.68; reachScale[1] = 0.36; reachScale[2] = 0.74; reachScale[3] = 0.44;
      float widthScale[4];
      widthScale[0] = 0.011; widthScale[1] = 0.0085; widthScale[2] = 0.012; widthScale[3] = 0.009;

      for (int i = 0; i < 4; i++) {
        float fi = float(i);
        float sway = sin(yFromTop * 8.0 + fi * 2.4 + uTime * 0.55) * 0.0035;
        float dx = abs(vUv.x - (xPos[i] + sway));
        float tip = clamp(uBloodDrip * reachScale[i], 0.0, 0.88);
        float atHead = exp(-pow((yFromTop - tip) / 0.024, 2.0));
        float w = mix(widthScale[i] * 0.36, widthScale[i] * 1.55, atHead);
        float inLen = step(yFromTop, tip + 0.022) * smoothstep(tip + 0.022, tip - 0.014, yFromTop);
        float body = smoothstep(w, w * 0.32, dx) * inLen;
        float rim = smoothstep(w * 1.38, w * 0.78, dx) * (1.0 - smoothstep(w * 0.78, w * 0.32, dx)) * inLen;
        dripMask = max(dripMask, body);
        rimMask = max(rimMask, rim);
      }

      vec3 darkCrimson = vec3(0.028, 0.001, 0.003);
      vec3 darkSheen = vec3(0.14, 0.007, 0.011);
      vec3 dripCol = mix(darkCrimson, darkSheen, rimMask * 0.82);
      col = mix(col, dripCol, clamp(dripMask * 0.92 + rimMask * 0.32, 0.0, 0.95));
    }

    // Scene-matched vignette
    vec2 vigUv = (vUv - 0.5) * vec2(1.0, 0.75);
    float vig = 1.0 - smoothstep(0.30, 0.86, dot(vigUv, vigUv)) * (uVignette + uFoundFootage * 0.12);
    col *= vig;

    // 35mm film grain (frozen in silence)
    float grainSeed = uFreezeGrain > 0.5 ? 12.34 : fract(uTime * 24.0);
    float n = hash12(gl_FragCoord.xy + grainSeed * 137.0) - 0.5;
    col += n * (uGrain + uFoundFootage * 0.022);

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

export function detectSoftwareWebGL(): boolean {
  const probe = document.createElement('canvas');
  const gl = probe.getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

interface PrewarmedEntry {
  id: number;
  sim: RoomSimulation;
  threeScene: THREE.Scene;
  camFov: number;
}

export class RoomStage {
  public readonly renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly isSoftwareGl: boolean;

  private qualityMode: QualityMode = 'auto';
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly postTarget: THREE.WebGLRenderTarget;
  private readonly postScene: THREE.Scene;
  private readonly postCamera: THREE.OrthographicCamera;
  private readonly postMaterial: THREE.ShaderMaterial;
  private readonly sharedMicro: { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
  private readonly sharedMetal: { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };

  private activeSim: RoomSimulation | null = null;
  private prewarmed: PrewarmedEntry | null = null;
  private readonly sphereOverlay = new SphereHologramOverlay();
  private sphereForce: number | null = null;
  private width = 1440;
  private height = 1080;
  private liveContainerW = 1440;
  private liveContainerH = 1080;
  private exporting = false;
  private disposed = false;

  private fpsFrames = 0;
  private fpsLastCheck = performance.now();
  public currentFps = 60;
  public onFpsUpdate?: (fps: number) => void;

  constructor(container: HTMLElement) {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.75),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 4 / 3, 0.08, 120);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const depthTex = new THREE.DepthTexture(720, 540);
    depthTex.format = THREE.DepthFormat;
    depthTex.type = THREE.UnsignedIntType;

    this.postTarget = new THREE.WebGLRenderTarget(720, 540, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      depthTexture: depthTex,
    });

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.postTarget.texture },
        tDepth: { value: depthTex },
        uTexelSize: { value: new THREE.Vector2(1 / 720, 1 / 540) },
        uCameraNear: { value: this.camera.near },
        uCameraFar: { value: this.camera.far },
        uFocusDist: { value: 3.5 },
        uAperture: { value: 0 },
        uGlobalBlur: { value: 0 },
        uFoundFootage: { value: 0 },
        uTime: { value: 0 },
        uFreezeGrain: { value: 0 },
        uSampleCount: { value: this.isSoftwareGl ? 5 : 10 },
        uGradeTint: { value: new THREE.Vector3(1, 1, 1) },
        uGradeLift: { value: new THREE.Vector3(0, 0, 0) },
        uGradeContrast: { value: DEFAULT_GRADE.contrast },
        uGradeSat: { value: DEFAULT_GRADE.sat },
        uVignette: { value: DEFAULT_GRADE.vignette },
        uGrain: { value: DEFAULT_GRADE.grain },
        uHalationBoost: { value: 1.0 },
        uBloomStrength: { value: 0.75 },
        uStarburst: { value: 0.0 },
        uBloodDrip: { value: 0.0 },
      },
      vertexShader: POST_VERTEX,
      fragmentShader: POST_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    this.postScene.add(quad);

    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    this.sharedMicro = createSharedSurfaceMicroTextures(maxAniso);
    this.sharedMetal = getSharedBrushedMetalTextures(maxAniso);

    (window as unknown as { __lottyStage?: RoomStage }).__lottyStage = this;
    this.resize(container.clientWidth, container.clientHeight);
  }

  private activeSeed = 2409;

  public setSeed(seed: number): void {
    const clean = Math.max(1, Math.floor(Math.abs(seed)) % 999999) || 1;
    if (this.activeSeed === clean) return;
    this.activeSeed = clean;
    this.clearPrewarm();
    this.activeSim?.setSeed?.(clean);
  }

  public getSeed(): number {
    return this.activeSeed;
  }

  public getActiveSequenceSummary(): { seed: number; beats: string[] } | null {
    return this.activeSim?.getSequenceSummary?.() ?? null;
  }

  public setSphereForce(value: number | null | 'on' | 'off' | 'auto'): void {
    if (value === null || value === 'auto') {
      this.sphereForce = null;
    } else if (value === 'on') {
      this.sphereForce = 1;
    } else if (value === 'off') {
      this.sphereForce = 0;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      this.sphereForce = Math.max(0, Math.min(1, value));
    } else {
      this.sphereForce = null;
    }
  }

  public getQualityMode(): QualityMode {
    return this.qualityMode;
  }

  public setQualityMode(mode: QualityMode): void {
    if (this.qualityMode === mode) return;
    this.qualityMode = mode;
    if (!this.exporting) {
      this.applyLiveQualitySettings();
      this.resize(this.liveContainerW, this.liveContainerH);
    }
  }

  private applyLiveQualitySettings(): void {
    if (this.qualityMode === 'fast') {
      this.renderer.shadowMap.enabled = false;
      this.postMaterial.uniforms.uSampleCount.value = 4;
    } else if (this.qualityMode === 'high') {
      this.renderer.shadowMap.enabled = true;
      this.postMaterial.uniforms.uSampleCount.value = 10;
    } else {
      this.renderer.shadowMap.enabled = !this.isSoftwareGl;
      this.postMaterial.uniforms.uSampleCount.value = this.isSoftwareGl ? 5 : 10;
    }
  }

  private applySceneGrade(sceneId: number): void {
    const grade = SCENE_GRADES[sceneId as SceneId] ?? DEFAULT_GRADE;
    this.postMaterial.uniforms.uGradeTint.value.set(grade.tint[0], grade.tint[1], grade.tint[2]);
    this.postMaterial.uniforms.uGradeLift.value.set(grade.lift[0], grade.lift[1], grade.lift[2]);
    this.postMaterial.uniforms.uGradeContrast.value = grade.contrast;
    this.postMaterial.uniforms.uGradeSat.value = grade.sat;
    this.postMaterial.uniforms.uVignette.value = grade.vignette;
    this.postMaterial.uniforms.uGrain.value = grade.grain;
  }

  public resize(containerW: number, containerH: number): void {
    if (containerW <= 0 || containerH <= 0) return;
    this.liveContainerW = containerW;
    this.liveContainerH = containerH;
    if (this.exporting) return;
    let w = containerW;
    let h = Math.round((w * 3) / 4);
    if (h > containerH) {
      h = containerH;
      w = Math.round((h * 4) / 3);
    }
    this.width = Math.max(320, w);
    this.height = Math.max(240, Math.round((this.width * 3) / 4));
    this.camera.aspect = 4 / 3;
    this.camera.updateProjectionMatrix();

    const pr =
      this.qualityMode === 'fast'
        ? 1
        : this.qualityMode === 'high'
          ? Math.min(window.devicePixelRatio, 1.75)
          : this.isSoftwareGl
            ? 1
            : Math.min(window.devicePixelRatio, 1.75);

    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.width, this.height, false);
    this.applyLiveQualitySettings();

    let bw = Math.max(320, Math.round(this.width * pr));
    let bh = Math.max(240, Math.round(this.height * pr));
    if (this.qualityMode === 'fast' && bw > 768) {
      bw = 768;
      bh = 576;
    }
    this.postTarget.setSize(bw, bh);
    this.postMaterial.uniforms.uTexelSize.value.set(1 / bw, 1 / bh);
  }

  public checkExportHardwareLimits(exportW: number, exportH: number): {
    ok: boolean;
    reason?: string;
    maxTextureSize: number;
    maxRenderbufferSize: number;
    deviceMemoryGb: number | null;
    isSoftwareGl: boolean;
  } {
    const gl = this.renderer.getContext();
    const deviceMemoryGb =
      typeof navigator !== 'undefined' &&
      typeof (navigator as { deviceMemory?: number }).deviceMemory === 'number'
        ? (navigator as { deviceMemory?: number }).deviceMemory!
        : null;

    if (this.disposed || gl.isContextLost()) {
      return {
        ok: false,
        reason: 'WebGL context is lost or unavailable.',
        maxTextureSize: 0,
        maxRenderbufferSize: 0,
        deviceMemoryGb,
        isSoftwareGl: this.isSoftwareGl,
      };
    }

    const maxTextureSize =
      this.renderer.capabilities.maxTextureSize ||
      Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) ||
      0;
    const maxRenderbufferSize = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 0;
    const maxViewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | number[] | null;
    const maxVpW = maxViewport ? Number(maxViewport[0]) : maxTextureSize;
    const maxVpH = maxViewport ? Number(maxViewport[1]) : maxTextureSize;

    if (this.isSoftwareGl && Math.max(exportW, exportH) > 4096) {
      return {
        ok: false,
        reason: 'Software WebGL renderer active (cannot natively render 5760x4320 4:3).',
        maxTextureSize,
        maxRenderbufferSize,
        deviceMemoryGb,
        isSoftwareGl: true,
      };
    }

    if (
      exportW > maxTextureSize ||
      exportH > maxTextureSize ||
      exportW > maxRenderbufferSize ||
      exportH > maxRenderbufferSize ||
      exportW > maxVpW ||
      exportH > maxVpH
    ) {
      return {
        ok: false,
        reason: `GPU limits (${maxTextureSize}px texture / ${maxRenderbufferSize}px renderbuffer / ${maxVpW}x${maxVpH} viewport) are below ${exportW}x${exportH}.`,
        maxTextureSize,
        maxRenderbufferSize,
        deviceMemoryGb,
        isSoftwareGl: this.isSoftwareGl,
      };
    }

    if (Math.max(exportW, exportH) > 4096 && deviceMemoryGb !== null && deviceMemoryGb < 8) {
      return {
        ok: false,
        reason: `Reported browser memory (${deviceMemoryGb} GB) is below 8 GB required for native 5760x4320 (4:3) framebuffers.`,
        maxTextureSize,
        maxRenderbufferSize,
        deviceMemoryGb,
        isSoftwareGl: this.isSoftwareGl,
      };
    }

    return {
      ok: true,
      maxTextureSize,
      maxRenderbufferSize,
      deviceMemoryGb,
      isSoftwareGl: this.isSoftwareGl,
    };
  }

  public verifyNativeExportSize(exportW: number, exportH: number): {
    ok: boolean;
    reason?: string;
  } {
    const gl = this.renderer.getContext();
    if (this.disposed || gl.isContextLost()) {
      return { ok: false, reason: 'WebGL context was lost during buffer allocation.' };
    }

    // Drain any prior unrelated GL error flag before allocating/testing the target
    while (gl.getError() !== gl.NO_ERROR) {
      // clear queue
    }

    const dbW = gl.drawingBufferWidth;
    const dbH = gl.drawingBufferHeight;
    if (dbW !== exportW || dbH !== exportH) {
      return {
        ok: false,
        reason: `GPU drawing buffer clamped to ${dbW}x${dbH} instead of native ${exportW}x${exportH}.`,
      };
    }

    this.renderer.setRenderTarget(this.postTarget);
    this.renderer.clear(true, true, false);
    const fbStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    const glErr = gl.getError();
    this.renderer.setRenderTarget(null);

    if (gl.isContextLost()) {
      return { ok: false, reason: 'WebGL context lost while allocating 8K render target.' };
    }
    if (fbStatus !== gl.FRAMEBUFFER_COMPLETE) {
      return {
        ok: false,
        reason: `GPU framebuffer incomplete for ${exportW}x${exportH} (status 0x${fbStatus.toString(16)}).`,
      };
    }
    if (glErr !== gl.NO_ERROR) {
      return {
        ok: false,
        reason:
          glErr === gl.OUT_OF_MEMORY
            ? `GPU ran out of memory allocating native ${exportW}x${exportH}.`
            : `WebGL error 0x${glErr.toString(16)} allocating ${exportW}x${exportH}.`,
      };
    }

    return { ok: true };
  }

  public checkNativeExportHealth(expectedW: number, expectedH: number): string | null {
    const gl = this.renderer.getContext();
    if (this.disposed || gl.isContextLost()) {
      return 'WebGL context was lost during render.';
    }
    if (gl.drawingBufferWidth !== expectedW || gl.drawingBufferHeight !== expectedH) {
      return `GPU resized drawing buffer to ${gl.drawingBufferWidth}x${gl.drawingBufferHeight} instead of ${expectedW}x${expectedH}.`;
    }
    const err = gl.getError();
    if (err === gl.OUT_OF_MEMORY) {
      return `GPU ran out of memory rendering ${expectedW}x${expectedH}.`;
    }
    return null;
  }

  public beginExportSize(exportW: number, exportH: number): void {
    this.exporting = true;
    this.camera.aspect = exportW / exportH;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(exportW, exportH, false);
    this.renderer.shadowMap.enabled = true;
    this.postTarget.setSize(exportW, exportH);
    this.postMaterial.uniforms.uTexelSize.value.set(1 / exportW, 1 / exportH);
    this.postMaterial.uniforms.uSampleCount.value = 10;
  }

  public endExportSize(): void {
    this.exporting = false;
    this.applyLiveQualitySettings();
    this.resize(this.liveContainerW, this.liveContainerH);
  }

  private polishEnvironmentMaterials(targetScene: THREE.Scene, sceneId: number): void {
    // Scene 1 (pitch-black eye abyss), Scene 17 (Monarch room), Scene 26 (EMPIRE 3D), and Scene 28 (Lowrider rain-beaded clearcoat) manage their own material finish/env
    if (sceneId === 17 || sceneId === 1 || sceneId === 26 || sceneId === 28) return;
    const isDarkRoom = sceneId === 13 || sceneId === 16 || sceneId === 23;
    const seen = new Set<THREE.Material>();

    targetScene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (seen.has(m)) continue;
        seen.add(m);
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        if (m.transparent || !m.depthWrite) continue;

        const isMetal = m.metalness > 0.45;
        if (isMetal) {
          if (!m.roughnessMap) {
            m.roughnessMap = this.sharedMetal.roughnessMap;
            m.needsUpdate = true;
          }
          if (!m.bumpMap) {
            m.bumpMap = this.sharedMetal.bumpMap;
            m.bumpScale = Math.max(m.bumpScale, 0.004);
            m.needsUpdate = true;
          }
        } else {
          // Give flat untextured surfaces tactile micro-grain & wear variation (zero extra draw calls)
          if (!m.map && !m.bumpMap) {
            m.bumpMap = this.sharedMicro.bumpMap;
            m.bumpScale = Math.max(m.bumpScale, 0.008);
            m.needsUpdate = true;
          }
          if (!m.roughnessMap && m.roughness > 0.22 && m.roughness < 0.94) {
            m.roughnessMap = this.sharedMicro.roughnessMap;
            m.needsUpdate = true;
          }
        }

        // Crisp reflections on glass, wet concrete, polished wood, chrome, and instruments
        if (isMetal || m.roughness < 0.36) {
          m.envMapIntensity = Math.max(m.envMapIntensity, isDarkRoom ? 0.85 : 1.15);
        } else if (m.roughness <= 0.72) {
          m.envMapIntensity = Math.max(m.envMapIntensity, isDarkRoom ? 0.24 : 0.48);
        } else if (isDarkRoom) {
          m.envMapIntensity = Math.min(m.envMapIntensity, 0.22);
        }
      }
    });
  }

  public clearPrewarm(): void {
    if (!this.prewarmed) return;
    this.prewarmed.sim.dispose();
    while (this.prewarmed.threeScene.children.length > 0) {
      this.prewarmed.threeScene.remove(this.prewarmed.threeScene.children[0]);
    }
    this.prewarmed = null;
  }

  public prewarmSimulation(
    sceneId: number,
    createSim: () => RoomSimulation,
    assets: AssetStore,
  ): void {
    if (this.disposed || this.isSoftwareGl || this.qualityMode === 'fast') return;
    if (this.activeSim?.id === sceneId) return;
    if (this.prewarmed?.id === sceneId) return;

    this.clearPrewarm();

    const preScene = new THREE.Scene();
    preScene.environment = this.envRT.texture;
    preScene.background = new THREE.Color(0x050505);

    const preCam = new THREE.PerspectiveCamera(42, this.camera.aspect, 0.08, 120);
    const sim = createSim();
    sim.setSeed?.(this.activeSeed);
    sim.init(preScene, preCam, this.renderer, assets, this.isSoftwareGl);
    this.polishEnvironmentMaterials(preScene, sim.id);
    this.renderer.compile(preScene, preCam);

    this.prewarmed = {
      id: sceneId,
      sim,
      threeScene: preScene,
      camFov: preCam.fov,
    };
  }

  public activateScene(
    sceneId: number,
    createSim: () => RoomSimulation,
    assets: AssetStore,
  ): void {
    if (this.activeSim?.id === sceneId) return;

    if (this.prewarmed && this.prewarmed.id === sceneId) {
      const next = this.prewarmed;
      this.prewarmed = null;

      if (this.activeSim) {
        this.activeSim.dispose();
      }
      while (this.scene.children.length > 0) {
        this.scene.remove(this.scene.children[0]);
      }

      this.scene = next.threeScene;
      this.scene.environment = this.envRT.texture;
      this.camera.fov = next.camFov;
      this.camera.aspect = this.exporting ? this.camera.aspect : 4 / 3;
      this.camera.rotation.z = 0;
      this.camera.updateProjectionMatrix();
      this.activeSim = next.sim;
      this.activeSim.setSeed?.(this.activeSeed);
      this.applySceneGrade(next.sim.id);
      return;
    }

    this.setSimulation(createSim(), assets);
  }

  public setSimulation(sim: RoomSimulation, assets: AssetStore): void {
    if (this.prewarmed && this.prewarmed.id === sim.id) {
      const id = this.prewarmed.id;
      this.activateScene(id, () => sim, assets);
      return;
    }
    this.clearPrewarm();
    if (this.activeSim) {
      this.activeSim.dispose();
    }
    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }
    this.scene.fog = null;
    this.scene.background = new THREE.Color(0x050505);
    this.camera.fov = 42;
    this.camera.aspect = this.exporting ? this.camera.aspect : 4 / 3;
    this.camera.rotation.z = 0;
    this.camera.updateProjectionMatrix();

    this.activeSim = sim;
    sim.setSeed?.(this.activeSeed);
    sim.init(this.scene, this.camera, this.renderer, assets, this.isSoftwareGl);
    this.polishEnvironmentMaterials(this.scene, sim.id);
    this.applySceneGrade(sim.id);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public notifyAssetsChanged(assets: AssetStore): void {
    this.clearPrewarm();
    this.activeSim?.onAssetsChanged?.(assets);
  }

  public renderFrame(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
    mixZoomMult = 1,
  ): void {
    if (this.disposed || !this.activeSim) return;

    this.camera.up.set(0, 1, 0);
    const simLens = this.activeSim.update(song, dt, assets, cameraMode) ?? {};

    let focusDistance = simLens.focusDistance ?? 3.5;
    let aperture = simLens.aperture ?? 0;
    let exposureBoost = simLens.exposure ?? 1.05;

    if (cameraMode === 'sequence' && !simLens.cameraOverride) {
      const evaluated = evaluateSequenceShot(
        this.activeSim.id as SceneId,
        song,
        this.camera,
      );
      if (evaluated) {
        focusDistance = simLens.focusDistance ?? evaluated.focusDistance;
        aperture = Math.max(evaluated.aperture, simLens.aperture ?? 0);
        exposureBoost = (simLens.exposure ?? 1.05) * evaluated.exposureBoost;
      }
    } else if (cameraMode === 'one-take' && !simLens.cameraOverride) {
      this.camera.rotation.z = 0;
      if (Math.abs(this.camera.fov - 42) > 0.01) {
        this.camera.fov = 42;
        this.camera.updateProjectionMatrix();
      }
    }

    if (mixZoomMult > 1.001 && this.activeSim.id !== 2 && this.activeSim.id !== 17) {
      const curMm = 12 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5);
      const dampedMult = curMm > 75 ? 1 + (mixZoomMult - 1) * 0.45 : mixZoomMult;
      const zoomedFov = focalMmToFovDeg(Math.min(185, curMm * dampedMult));
      if (Math.abs(this.camera.fov - zoomedFov) > 0.01) {
        this.camera.fov = zoomedFov;
        this.camera.updateProjectionMatrix();
      }
    }

    const globalBlur = simLens.globalBlur ?? this.activeSim.blurAmount ?? 0;
    const foundFootage = simLens.foundFootage ?? 0;
    const activeSceneId = this.activeSim.id;

    // Bright yellow starburst ONLY when the song hits a transient peak (never continuous, never covering Lotty)
    const isHitMoment =
      !song.isSilence &&
      activeSceneId !== 10 &&
      song.beatPulse > 0.74 &&
      (song.rawBeatPulse > 0.72 || song.downbeatPulse > 0.76);
    const starburstAmt =
      activeSceneId === 10 || song.isSilence
        ? 0
        : isHitMoment
          ? Math.max(
              simLens.starburstBoost ?? 0,
              Math.min(
                0.85,
                Math.max(0, song.beatPulse - 0.7) * 2.2 +
                  song.climaxFactor * 0.25 +
                  song.surgeFactor * 0.2,
              ),
            )
          : 0;

    // Sphere hologram is ONLY for Computer Room (scene 17)
    const sphereReveal =
      activeSceneId === 17
        ? evaluateSphereReveal(activeSceneId, song, this.sphereForce)
        : 0;
    if (this.sphereOverlay.group.parent !== this.scene) {
      this.scene.add(this.sphereOverlay.group);
    }
    this.sphereOverlay.update(this.camera.position, song, sphereReveal, starburstAmt);

    this.renderer.toneMappingExposure = exposureBoost;
    this.postMaterial.uniforms.uCameraNear.value = this.camera.near;
    this.postMaterial.uniforms.uCameraFar.value = this.camera.far;
    this.postMaterial.uniforms.uFocusDist.value = focusDistance;
    this.postMaterial.uniforms.uAperture.value = aperture;
    this.postMaterial.uniforms.uGlobalBlur.value = globalBlur;
    this.postMaterial.uniforms.uFoundFootage.value = foundFootage;
    this.postMaterial.uniforms.uTime.value = song.time;
    this.postMaterial.uniforms.uFreezeGrain.value = song.isSilence ? 1 : 0;
    this.postMaterial.uniforms.uHalationBoost.value =
      activeSceneId === 10 || activeSceneId === 1 ? 0.45 : 1.15;
    this.postMaterial.uniforms.uBloomStrength.value =
      activeSceneId === 10
        ? 0.12
        : activeSceneId === 1
          ? 0.16
          : activeSceneId === 17
            ? 0.55 + sphereReveal * 0.42
            : 0.72;
    this.postMaterial.uniforms.uStarburst.value = activeSceneId === 1 ? starburstAmt * 0.25 : starburstAmt;
    this.postMaterial.uniforms.uBloodDrip.value = simLens.bloodDrip ?? 0;

    this.renderer.setRenderTarget(this.postTarget);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCamera);

    this.fpsFrames++;
    const now = performance.now();
    const elapsed = now - this.fpsLastCheck;
    if (elapsed >= 450) {
      this.currentFps = Math.round((this.fpsFrames * 1000) / elapsed);
      this.fpsFrames = 0;
      this.fpsLastCheck = now;
      this.onFpsUpdate?.(this.currentFps);
    }
  }

  public renderSupersampledStill(params: {
    width: number;
    height: number;
    song: SongState;
    assets: AssetStore;
    cameraMode?: CameraMode;
    stillSpec?: {
      pos: [number, number, number];
      look: [number, number, number];
      mm: number;
      aperture: number;
      exposure: number;
      rollDeg?: number;
      focusDist?: number;
      keyMult?: number;
      fillMult?: number;
      keyDir?: [number, number, number];
      keyColor?: number;
      contrast?: number;
      sat?: number;
      vignette?: number;
      grain?: number;
      halation?: number;
      liftMult?: number;
    };
  }): HTMLCanvasElement {
    const { width, height, song, assets, cameraMode = 'sequence', stillSpec } = params;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    if (!ctx || this.disposed || !this.activeSim) return out;

    const maxTex = Math.min(4096, this.renderer.capabilities.maxTextureSize || 4096);
    const scale = Math.min(2, maxTex / Math.max(width, height));
    const ssW = Math.max(width, Math.round(width * scale));
    const ssH = Math.max(height, Math.round(height * scale));

    // Sync scene actors & animations cleanly to requested time
    const simLens = this.activeSim.update(song, 0, assets, cameraMode) ?? {};

    // Snapshot all scene lights so film-still motivated relighting restores cleanly
    const savedLights: {
      light: THREE.Light;
      intensity: number;
      color: THREE.Color;
      pos: THREE.Vector3;
    }[] = [];
    let primaryKey: THREE.DirectionalLight | THREE.SpotLight | null = null;
    let bestScore = -1;

    this.scene.traverse((obj) => {
      if ((obj as THREE.Light).isLight) {
        const l = obj as THREE.Light;
        savedLights.push({
          light: l,
          intensity: l.intensity,
          color: l.color.clone(),
          pos: l.position.clone(),
        });
        if (l instanceof THREE.DirectionalLight || l instanceof THREE.SpotLight) {
          const score = l.intensity * (l.castShadow ? 2.5 : 1.0);
          if (score > bestScore) {
            bestScore = score;
            primaryKey = l;
          }
        }
      }
    });
    const resolvedKey = primaryKey as THREE.Light | null;

    const sceneId = this.activeSim.id as SceneId;
    const baseGrade = SCENE_GRADES[sceneId] ?? DEFAULT_GRADE;

    this.beginExportSize(ssW, ssH);
    try {
      if (stillSpec) {
        const keyMult = stillSpec.keyMult ?? 1.18;
        const fillMult = stillSpec.fillMult ?? 0.42;

        for (const sl of savedLights) {
          const l = sl.light;
          if (resolvedKey && l === resolvedKey) {
            l.intensity = sl.intensity * keyMult;
            if (stillSpec.keyColor !== undefined) l.color.setHex(stillSpec.keyColor);
            if (stillSpec.keyDir && l instanceof THREE.DirectionalLight) {
              l.position.set(stillSpec.keyDir[0], stillSpec.keyDir[1], stillSpec.keyDir[2]);
            }
          } else if (l instanceof THREE.HemisphereLight || l instanceof THREE.AmbientLight) {
            l.intensity = sl.intensity * fillMult;
          } else if (l instanceof THREE.DirectionalLight) {
            l.intensity = sl.intensity * Math.max(0.25, fillMult * 1.1);
          } else if (l instanceof THREE.SpotLight || l instanceof THREE.PointLight) {
            // Keep practical/motivated point lights expressive while tightening wash
            l.intensity = sl.intensity * THREE.MathUtils.lerp(0.55, 1.05, fillMult);
          }
        }

        this.camera.up.set(0, 1, 0);
        this.camera.aspect = width / height;
        this.camera.position.set(stillSpec.pos[0], stillSpec.pos[1], stillSpec.pos[2]);
        this.camera.lookAt(stillSpec.look[0], stillSpec.look[1], stillSpec.look[2]);
        this.camera.rotation.z += THREE.MathUtils.degToRad(stillSpec.rollDeg ?? 0);
        this.camera.fov = focalMmToFovDeg(stillSpec.mm);
        this.camera.updateProjectionMatrix();

        const lookVec = new THREE.Vector3(
          stillSpec.look[0],
          stillSpec.look[1],
          stillSpec.look[2],
        );
        const focusDist =
          stillSpec.focusDist ?? this.camera.position.distanceTo(lookVec);

        const liftMult = stillSpec.liftMult ?? 0.55;
        this.postMaterial.uniforms.uGradeTint.value.set(
          baseGrade.tint[0],
          baseGrade.tint[1],
          baseGrade.tint[2],
        );
        this.postMaterial.uniforms.uGradeLift.value.set(
          baseGrade.lift[0] * liftMult,
          baseGrade.lift[1] * liftMult,
          baseGrade.lift[2] * liftMult,
        );
        this.postMaterial.uniforms.uGradeContrast.value =
          stillSpec.contrast ?? baseGrade.contrast + 0.08;
        this.postMaterial.uniforms.uGradeSat.value =
          stillSpec.sat ?? baseGrade.sat;
        this.postMaterial.uniforms.uVignette.value =
          stillSpec.vignette ?? Math.min(0.36, baseGrade.vignette + 0.08);
        this.postMaterial.uniforms.uGrain.value =
          stillSpec.grain ?? baseGrade.grain + 0.005;
        this.postMaterial.uniforms.uHalationBoost.value = stillSpec.halation ?? (sceneId === 1 ? 0.45 : 1.5);
        this.postMaterial.uniforms.uBloomStrength.value =
          sceneId === 10 ? 0.12 : sceneId === 1 ? 0.16 : sceneId === 17 ? 0.65 : 0.72;
        this.postMaterial.uniforms.uStarburst.value =
          sceneId === 10 || song.isSilence ? 0 : simLens.starburstBoost ?? 0;
        this.postMaterial.uniforms.uBloodDrip.value = simLens.bloodDrip ?? 0;

        const sphereReveal =
          sceneId === 17
            ? evaluateSphereReveal(sceneId, song, this.sphereForce)
            : 0;
        if (this.sphereOverlay.group.parent !== this.scene) {
          this.scene.add(this.sphereOverlay.group);
        }
        this.sphereOverlay.update(this.camera.position, song, sphereReveal, this.postMaterial.uniforms.uStarburst.value);

        this.renderer.toneMappingExposure = stillSpec.exposure;
        this.postMaterial.uniforms.uCameraNear.value = this.camera.near;
        this.postMaterial.uniforms.uCameraFar.value = this.camera.far;
        this.postMaterial.uniforms.uFocusDist.value = Math.max(0.35, focusDist);
        this.postMaterial.uniforms.uAperture.value = stillSpec.aperture;
        this.postMaterial.uniforms.uGlobalBlur.value = 0;
        this.postMaterial.uniforms.uFoundFootage.value = sceneId === 7 ? 0.32 : 0;
        this.postMaterial.uniforms.uTime.value = song.time;
        this.postMaterial.uniforms.uFreezeGrain.value = 1;

        this.renderer.setRenderTarget(this.postTarget);
        this.renderer.render(this.scene, this.camera);
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.postScene, this.postCamera);
      } else {
        this.renderFrame(song, 0, assets, cameraMode, 1);
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.renderer.domElement, 0, 0, width, height);
    } finally {
      for (const sl of savedLights) {
        sl.light.intensity = sl.intensity;
        sl.light.color.copy(sl.color);
        sl.light.position.copy(sl.pos);
      }
      void simLens;
      this.applySceneGrade(sceneId);
      this.postMaterial.uniforms.uHalationBoost.value = 1.0;
      this.endExportSize();
    }
    return out;
  }

  public getActiveSceneId(): number {
    return this.activeSim?.id ?? 1;
  }

  public getActiveSimulation(): RoomSimulation | null {
    return this.activeSim;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearPrewarm();
    this.activeSim?.dispose();
    this.envRT.dispose();
    this.sharedMicro.bumpMap.dispose();
    this.sharedMicro.roughnessMap.dispose();
    this.sphereOverlay.dispose();
    this.postTarget.depthTexture?.dispose();
    this.postTarget.dispose();
    this.postMaterial.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
