import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SceneId, SongState } from './songMap';
import { AssetStore } from './AssetStore';
import { CameraMode, evaluateSequenceShot } from './cinematicDirector';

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
      // Restrained camcorder/CCTV bottom tracking band & slight handheld tape flutter
      float band = smoothstep(0.08, 0.0, abs(vUv.y - fract(uTime * 0.11)));
      float track = (hash12(vec2(floor(vUv.y * 180.0), floor(uTime * 24.0))) - 0.5) * 0.004 * band * uFoundFootage;
      baseUv.x = clamp(baseUv.x + track, 0.001, 0.999);
    }

    float centerDepth = getLinearDepth(baseUv);
    float depthDiff = abs(centerDepth - uFocusDist);
    // Keep hero & crowd sharp by default; bokeh activates smoothly only when aperture > 0.25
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

    // Found-footage subtle chromatic edge bleed + scanlines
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
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(hOff.x, 0.0), 0.0, 1.0)).rgb - 0.85);
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv - vec2(hOff.x, 0.0), 0.0, 1.0)).rgb - 0.85);
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv + vec2(0.0, hOff.y), 0.0, 1.0)).rgb - 0.85);
    halo += max(vec3(0.0), texture2D(tDiffuse, clamp(baseUv - vec2(0.0, hOff.y), 0.0, 1.0)).rgb - 0.85);
    col += halo * 0.06;

    // Crisp ELEMENT film grade preserving shadow & facial detail
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 0.82);
    col = max(vec3(0.0), (col - 0.006) * 1.025);
    col = pow(col, vec3(1.01));

    // Restrained vignette
    vec2 vigUv = (vUv - 0.5) * vec2(1.0, 0.75);
    float vig = 1.0 - smoothstep(0.32, 0.86, dot(vigUv, vigUv)) * (0.2 + uFoundFootage * 0.14);
    col *= vig;

    // 35mm film grain (frozen in silence)
    float grainSeed = uFreezeGrain > 0.5 ? 12.34 : fract(uTime * 24.0);
    float n = hash12(gl_FragCoord.xy + grainSeed * 137.0) - 0.5;
    col += n * (0.018 + uFoundFootage * 0.025);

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

export class RoomStage {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly isSoftwareGl: boolean;

  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly postTarget: THREE.WebGLRenderTarget;
  private readonly postScene: THREE.Scene;
  private readonly postCamera: THREE.OrthographicCamera;
  private readonly postMaterial: THREE.ShaderMaterial;

  private activeSim: RoomSimulation | null = null;
  private width = 1440;
  private height = 1080;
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
      },
      vertexShader: POST_VERTEX,
      fragmentShader: POST_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMaterial);
    this.postScene.add(quad);

    this.resize(container.clientWidth, container.clientHeight);
  }

  public resize(containerW: number, containerH: number): void {
    if (containerW <= 0 || containerH <= 0) return;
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
    this.renderer.setSize(this.width, this.height, false);

    const pr = this.renderer.getPixelRatio();
    const bw = Math.max(320, Math.round(this.width * pr));
    const bh = Math.max(240, Math.round(this.height * pr));
    this.postTarget.setSize(bw, bh);
    this.postMaterial.uniforms.uTexelSize.value.set(1 / bw, 1 / bh);
  }

  public setSimulation(sim: RoomSimulation, assets: AssetStore): void {
    if (this.activeSim) {
      this.activeSim.dispose();
    }
    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }
    this.scene.fog = null;
    this.scene.background = new THREE.Color(0x050505);
    this.camera.fov = 42;
    this.camera.aspect = 4 / 3;
    this.camera.rotation.z = 0;
    this.camera.updateProjectionMatrix();

    this.activeSim = sim;
    sim.init(this.scene, this.camera, this.renderer, assets, this.isSoftwareGl);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  public notifyAssetsChanged(assets: AssetStore): void {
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
      const spzCapH =
        this.activeSim.id === 2 && assets.roomSplat
          ? assets.status.roomCaptureHeight
          : undefined;
      const evaluated = evaluateSequenceShot(
        this.activeSim.id as SceneId,
        song,
        this.camera,
        spzCapH,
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

  public dispose(): void {
    this.disposed = true;
    this.activeSim?.dispose();
    this.envRT.dispose();
    this.postTarget.depthTexture?.dispose();
    this.postTarget.dispose();
    this.postMaterial.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
