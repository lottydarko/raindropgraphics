import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SceneId, SongState } from './songMap';
import { AssetStore } from './AssetStore';
import { CameraMode, evaluateSequenceShot } from './cinematicDirector';
import {
  createSharedSurfaceMicroTextures,
  getSharedBrushedMetalTextures,
} from './proceduralTextures';

export type QualityMode = 'auto' | 'fast' | 'high';

export interface LensSettings {
  focusDistance?: number;
  aperture?: number;
  exposure?: number;
  globalBlur?: number;
  cameraOverride?: boolean;
  foundFootage?: number;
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
  1: { tint: [0.98, 0.99, 1.04], lift: [0, 0, 0], contrast: 1.06, sat: 0.8, vignette: 0.28, grain: 0.022 }, // Obsidian Eye Room
  2: { tint: [1.02, 0.99, 0.98], lift: [0.018, 0.016, 0.022], contrast: 1.01, sat: 0.9, vignette: 0.12, grain: 0.018 }, // Possessed Bedroom (horror-dark yet readable)
  3: { tint: [0.94, 1.02, 0.96], lift: [0.003, 0.006, 0.004], contrast: 1.06, sat: 0.78, vignette: 0.25, grain: 0.021 }, // Damp Clone Corridor
  4: { tint: [0.95, 1.01, 1.04], lift: [0.0, 0.002, 0.004], contrast: 1.04, sat: 0.82, vignette: 0.2, grain: 0.016 }, // Clinical Autopsy
  5: { tint: [1.03, 0.98, 0.92], lift: [0.005, 0.003, 0.001], contrast: 1.06, sat: 0.86, vignette: 0.27, grain: 0.019 }, // Mahogany Funeral Chapel
  6: { tint: [0.95, 0.99, 1.05], lift: [0.002, 0.003, 0.006], contrast: 1.05, sat: 0.84, vignette: 0.22, grain: 0.017 }, // Cleanroom Tube Row
  7: { tint: [0.96, 1.03, 0.96], lift: [0.002, 0.005, 0.002], contrast: 1.07, sat: 0.78, vignette: 0.26, grain: 0.024 }, // MK-U Lab VHS
  8: { tint: [0.96, 0.99, 1.03], lift: [0.002, 0.002, 0.004], contrast: 1.07, sat: 0.8, vignette: 0.26, grain: 0.021 }, // Precinct Lineup
  9: { tint: [0.93, 0.99, 1.06], lift: [0.001, 0.003, 0.007], contrast: 1.06, sat: 0.82, vignette: 0.25, grain: 0.02 }, // Flooded Chamber
  10: { tint: [1.04, 0.98, 0.91], lift: [0.005, 0.003, 0.002], contrast: 1.07, sat: 0.88, vignette: 0.28, grain: 0.02 }, // Gothic Cathedral
  11: { tint: [0.98, 0.99, 1.03], lift: [0.002, 0.002, 0.005], contrast: 1.06, sat: 0.84, vignette: 0.27, grain: 0.019 }, // Dark Lecture Hall
  12: { tint: [0.93, 0.99, 1.06], lift: [0.001, 0.004, 0.006], contrast: 1.06, sat: 0.82, vignette: 0.25, grain: 0.018 }, // Frosted Glass Box
  13: { tint: [1.02, 0.98, 0.93], lift: [0.004, 0.003, 0.002], contrast: 1.06, sat: 0.84, vignette: 0.27, grain: 0.02 }, // Candlelit Baptism Pool
  14: { tint: [0.97, 1.01, 1.03], lift: [0.002, 0.003, 0.003], contrast: 1.03, sat: 0.86, vignette: 0.18, grain: 0.015 }, // Fluorescent Mockumentary Office
  15: { tint: [1.02, 0.99, 0.95], lift: [0.003, 0.002, 0.001], contrast: 1.06, sat: 0.82, vignette: 0.24, grain: 0.021 }, // Sub-Bass Speaker Hall
  16: { tint: [1.01, 0.98, 0.97], lift: [0.003, 0.002, 0.004], contrast: 1.04, sat: 0.88, vignette: 0.23, grain: 0.018 }, // Suburban Doorway Twilight
  17: { tint: [1.03, 0.97, 0.98], lift: [0, 0, 0], contrast: 1.05, sat: 0.92, vignette: 0.24, grain: 0.02 }, // Red->Black Monarch Room (pure black floor preserved)
  18: { tint: [0.98, 1.01, 0.97], lift: [0.002, 0.003, 0.002], contrast: 1.06, sat: 0.85, vignette: 0.24, grain: 0.019 }, // Industrial Assembly Plant
  19: { tint: [0.94, 0.99, 1.05], lift: [0.001, 0.003, 0.006], contrast: 1.06, sat: 0.86, vignette: 0.24, grain: 0.018 }, // Late-Night Concrete Vending Alcove
  20: { tint: [1.02, 0.99, 0.94], lift: [0.003, 0.002, 0.002], contrast: 1.05, sat: 0.85, vignette: 0.24, grain: 0.018 }, // Warm Bronze & Brushed Steel Lift
  21: { tint: [1.04, 0.99, 0.93], lift: [0.005, 0.003, 0.001], contrast: 1.04, sat: 0.9, vignette: 0.22, grain: 0.017 }, // Warm Atelier Dollhouse
  22: { tint: [1.05, 0.99, 0.92], lift: [0.005, 0.003, 0.001], contrast: 1.05, sat: 0.92, vignette: 0.22, grain: 0.019 }, // 2:47 AM Tungsten Infomercial
  23: { tint: [0.95, 0.98, 1.05], lift: [0.0, 0.001, 0.004], contrast: 1.07, sat: 0.84, vignette: 0.29, grain: 0.022 }, // 2:47 AM Screen-Lit Bedroom Nook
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
    float coc = clamp((depthDiff / max(1.3, uFocusDist * 1.15)) * activeAp, 0.0, 0.72);
    float radiusPx = max(coc * 3.4, uGlobalBlur * 3.2);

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
        float r = sqrt(fi / float(taps)) * radiusPx;
        float theta = fi * GOLDEN;
        vec2 offset = vec2(cos(theta), sin(theta)) * r * uTexelSize;
        vec2 suv = clamp(baseUv + offset, vec2(0.002), vec2(0.998));
        vec3 s = texture2D(tDiffuse, suv).rgb;
        float lumW = 1.0 + max(0.0, dot(s, vec3(0.299, 0.587, 0.114)) - 0.72) * 0.85;
        acc += s * lumW;
        wAcc += lumW;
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

    // Subtle optical halation
    vec3 halo = vec3(0.0);
    vec2 hOff = uTexelSize * 8.0;
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(hOff.x, 0.0), 0.0, 1.0)).rgb - 0.84);
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv - vec2(hOff.x, 0.0), 0.0, 1.0)).rgb - 0.84);
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(0.0, hOff.y), 0.0, 1.0)).rgb - 0.84);
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv - vec2(0.0, hOff.y), 0.0, 1.0)).rgb - 0.84);
    col += halo * 0.065;

    // Film-still color grade (tailored per scene, preserving pure blacks where authored)
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, uGradeSat);
    col *= uGradeTint;
    col = max(vec3(0.0), (col - 0.005) * uGradeContrast) + uGradeLift * smoothstep(0.01, 0.14, luma);
    col = pow(col, vec3(1.01));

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

    this.resize(container.clientWidth, container.clientHeight);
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
    // Scene 17 dynamically drives all room surface colors & envMapIntensity toward pitch black
    if (sceneId === 17) return;
    const isDarkRoom =
      sceneId === 1 || sceneId === 13 || sceneId === 16 || sceneId === 23;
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
  ): void {
    if (this.disposed || !this.activeSim) return;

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

    const globalBlur = simLens.globalBlur ?? this.activeSim.blurAmount ?? 0;
    const foundFootage = simLens.foundFootage ?? 0;

    this.renderer.toneMappingExposure = exposureBoost;
    this.postMaterial.uniforms.uCameraNear.value = this.camera.near;
    this.postMaterial.uniforms.uCameraFar.value = this.camera.far;
    this.postMaterial.uniforms.uFocusDist.value = focusDistance;
    this.postMaterial.uniforms.uAperture.value = aperture;
    this.postMaterial.uniforms.uGlobalBlur.value = globalBlur;
    this.postMaterial.uniforms.uFoundFootage.value = foundFootage;
    this.postMaterial.uniforms.uTime.value = song.time;
    this.postMaterial.uniforms.uFreezeGrain.value = song.isSilence ? 1 : 0;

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

  public getActiveSceneId(): number {
    return this.activeSim?.id ?? 1;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearPrewarm();
    this.activeSim?.dispose();
    this.envRT.dispose();
    this.sharedMicro.bumpMap.dispose();
    this.sharedMicro.roughnessMap.dispose();
    this.postTarget.depthTexture?.dispose();
    this.postTarget.dispose();
    this.postMaterial.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
