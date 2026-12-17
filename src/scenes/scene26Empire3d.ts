import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';

export const EMPIRE_CYCLE_SEC = 8.5;

interface PolyContour {
  pts: [number, number][];
  area: number;
  depth: number;
  parentIdx: number;
}

function signedArea(pts: [number, number][]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

function pointInPoly(px: number, py: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function rdpSimplify(pts: [number, number][], eps: number): [number, number][] {
  if (pts.length <= 4) return pts;
  const sqEps = eps * eps;
  const simplifySeg = (start: number, end: number, out: [number, number][]) => {
    let maxDistSq = 0;
    let maxIdx = start;
    const [ax, ay] = pts[start];
    const [bx, by] = pts[end];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    for (let i = start + 1; i < end; i++) {
      const [px, py] = pts[i];
      let dSq: number;
      if (lenSq < 1e-8) {
        dSq = (px - ax) * (px - ax) + (py - ay) * (py - ay);
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
        const cx = ax + t * dx;
        const cy = ay + t * dy;
        dSq = (px - cx) * (px - cx) + (py - cy) * (py - cy);
      }
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        maxIdx = i;
      }
    }
    if (maxDistSq > sqEps && maxIdx > start && maxIdx < end) {
      simplifySeg(start, maxIdx, out);
      out.push(pts[maxIdx]);
      simplifySeg(maxIdx, end, out);
    }
  };
  const out: [number, number][] = [pts[0]];
  simplifySeg(0, pts.length - 1, out);
  return out;
}

/**
 * Marching-squares closed contour extractor over padded binary image bitmap (`w x h`).
 * Recovers all outer islands AND inner holes/counters cleanly without self-intersections.
 */
function traceBinaryContours(bin: Uint8Array, w: number, h: number): [number, number][][] {
  type Seg = [number, number, number, number];
  const segs: Seg[] = [];

  const at = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    return bin[y * w + x];
  };

  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const a = at(x, y);
      const b = at(x + 1, y);
      const c = at(x + 1, y + 1);
      const d = at(x, y + 1);
      const code = (a << 3) | (b << 2) | (c << 1) | d;
      if (code === 0 || code === 15) continue;

      const top: [number, number] = [x + 0.5, y];
      const right: [number, number] = [x + 1, y + 0.5];
      const bot: [number, number] = [x + 0.5, y + 1];
      const left: [number, number] = [x, y + 0.5];

      switch (code) {
        case 1: segs.push([left[0], left[1], bot[0], bot[1]]); break;
        case 2: segs.push([bot[0], bot[1], right[0], right[1]]); break;
        case 3: segs.push([left[0], left[1], right[0], right[1]]); break;
        case 4: segs.push([right[0], right[1], top[0], top[1]]); break;
        case 5:
          segs.push([left[0], left[1], top[0], top[1]]);
          segs.push([right[0], right[1], bot[0], bot[1]]);
          break;
        case 6: segs.push([bot[0], bot[1], top[0], top[1]]); break;
        case 7: segs.push([left[0], left[1], top[0], top[1]]); break;
        case 8: segs.push([top[0], top[1], left[0], left[1]]); break;
        case 9: segs.push([top[0], top[1], bot[0], bot[1]]); break;
        case 10:
          segs.push([top[0], top[1], right[0], right[1]]);
          segs.push([bot[0], bot[1], left[0], left[1]]);
          break;
        case 11: segs.push([top[0], top[1], right[0], right[1]]); break;
        case 12: segs.push([right[0], right[1], left[0], left[1]]); break;
        case 13: segs.push([right[0], right[1], bot[0], bot[1]]); break;
        case 14: segs.push([bot[0], bot[1], left[0], left[1]]); break;
      }
    }
  }

  const key = (x: number, y: number) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
  const adj = new Map<string, number[]>();
  for (let i = 0; i < segs.length; i++) {
    const k = key(segs[i][0], segs[i][1]);
    const list = adj.get(k);
    if (list) list.push(i);
    else adj.set(k, [i]);
  }

  const used = new Uint8Array(segs.length);
  const loops: [number, number][][] = [];

  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    const loop: [number, number][] = [];
    let cur = i;
    while (cur >= 0 && !used[cur]) {
      used[cur] = 1;
      const s = segs[cur];
      loop.push([s[0], s[1]]);
      const nk = key(s[2], s[3]);
      const candidates = adj.get(nk);
      let next = -1;
      if (candidates) {
        for (const c of candidates) {
          if (!used[c]) {
            next = c;
            break;
          }
        }
      }
      cur = next;
    }
    if (loop.length >= 6) {
      loops.push(loop);
    }
  }
  return loops;
}

function deterministicRand(seed: number): () => number {
  let s = seed >>> 0 || 2626;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ATOM_VERT = `
  attribute vec3 aTargetPos;
  attribute vec3 aDustPos;
  attribute vec2 aAtomMeta;
  uniform float uTime;
  uniform float uGather;
  uniform float uSolidify;
  uniform float uPixelRatio;
  varying float vSeed;
  varying float vGather;
  varying float vSolidify;

  void main() {
    vSeed = aAtomMeta.x;
    float stagger = aAtomMeta.y;
    float localGather = smoothstep(stagger * 0.28, 0.72 + stagger * 0.28, uGather);
    localGather = localGather * localGather * (3.0 - 2.0 * localGather);
    vGather = localGather;
    vSolidify = uSolidify;

    // Gentle suspended molecular drift in dust state; tapers to zero as points lock onto the EMPIRE surface
    float driftWeight = (1.0 - localGather) * 0.22;
    vec3 drift = vec3(
      sin(uTime * 0.55 + vSeed * 19.3) * 0.28,
      cos(uTime * 0.48 + vSeed * 27.1) * 0.22,
      sin(uTime * 0.42 + vSeed * 31.7) * 0.20
    ) * driftWeight;

    vec3 pos = mix(aDustPos + drift, aTargetPos, localGather);
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float baseSize = mix(15.0, 11.0, localGather) * mix(1.0, 0.55, uSolidify);
    gl_PointSize = clamp(baseSize * uPixelRatio / max(1.0, -mvPos.z), 1.4, 5.2);
  }
`;

const ATOM_FRAG = `
  uniform float uAlpha;
  uniform float uRimRed;
  varying float vSeed;
  varying float vGather;
  varying float vSolidify;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.08, d);

    // Silver-white point dust that catches restrained dark red edge rim right as it solidifies
    vec3 silverWhite = vec3(0.84, 0.88, 0.94);
    vec3 darkCrimsonRim = vec3(0.58, 0.04, 0.05);
    float rimMix = clamp(uRimRed * (0.28 + 0.35 * sin(vSeed * 43.0)), 0.0, 0.45);
    vec3 col = mix(silverWhite, darkCrimsonRim, rimMix);

    float intensity = mix(0.68, 0.96, vGather) * (1.0 - vSolidify);
    gl_FragColor = vec4(col, core * uAlpha * intensity);
  }
`;

/**
 * 26. EMPIRE 3D — Pure Black Space Simulation + Atomization
 *
 * One physical rigid 3D EMPIRE object (circular emblem + EMPIRE wordmark locked as ONE piece):
 *   0.0 .. 1.3s  : Thousands of quiet silver-white atoms drift like dust in pure #000000 black space
 *   1.3 .. 3.4s  : Dust pulls together cleanly onto exact surface points of the loaded EMPIRE mesh
 *   3.4 .. 4.4s  : Holds crystal-clear and readable as pure particle emblem + wordmark
 *   4.4 .. 5.2s  : Solidifies into the one rigid polished gunmetal / black-chrome 3D sculpture
 *                  (particles fade to 0 before solid completion so particles NEVER cover the solid logo)
 *   5.2 .. 12.2s : Full smooth 360° vertical-axis rotation with clean 90° edge-on bevel gleam,
 *                  controlled sweeping white strip highlights, and restrained dark-dark-red rim light
 *   12.2 .. 14.0s: Settles dead-front
 */
export class Empire3dSimulation implements RoomSimulation {
  public readonly id = 26;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private logoPivot = new THREE.Group();
  private atomPivot = new THREE.Group();
  private logoModelGroup: THREE.Group | null = null;
  private atomPoints: THREE.Points | null = null;

  private keyStripLight!: THREE.DirectionalLight;
  private kickerLight!: THREE.DirectionalLight;
  private rimLeft!: THREE.DirectionalLight;
  private rimRight!: THREE.DirectionalLight;
  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];
  private dripDropsGroup = new THREE.Group();
  private dripDropStates: { mesh: THREE.Mesh; x: number; yStart: number; yDrop: number; z: number; phase: number; speed: number }[] = [];
  private dripFlowUniform = { value: 0 };
  private dripActiveUniform = { value: 1 };
  private holdGlowUniform = { value: 0 };

  private builtSourceKey = '';
  private loadErrorMsg: string | null = null;
  private capMat!: THREE.MeshPhysicalMaterial;
  private wallMat!: THREE.MeshPhysicalMaterial;
  private atomMat!: THREE.ShaderMaterial;

  public getLoadError(): string | null {
    return this.loadErrorMsg;
  }

  public init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.scene = scene;
    this.camRef = camera;
    this.origCamFar = camera.far;
    camera.far = 120;
    camera.fov = 42;
    camera.position.set(0, 0, 9.2);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();

    // Deep blood-red studio backing (#140204) with subtle radial crimson backdrop gradient — zero purple
    scene.background = new THREE.Color(0x140204);
    scene.fog = new THREE.FogExp2(0x180205, 0.014);
    scene.add(this.root);

    const backdropCv = document.createElement('canvas');
    backdropCv.width = 512;
    backdropCv.height = 512;
    const bCtx = backdropCv.getContext('2d')!;
    const grad = bCtx.createRadialGradient(256, 240, 24, 256, 256, 290);
    grad.addColorStop(0, '#46050b');
    grad.addColorStop(0.45, '#260307');
    grad.addColorStop(1, '#100103');
    bCtx.fillStyle = grad;
    bCtx.fillRect(0, 0, 512, 512);
    const backdropTex = new THREE.CanvasTexture(backdropCv);
    backdropTex.colorSpace = THREE.SRGBColorSpace;
    this.disposableTexs.push(backdropTex);
    const studioWall = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(42, 32)),
      this.trackMat(new THREE.MeshBasicMaterial({ map: backdropTex, depthWrite: false })),
    );
    studioWall.position.set(0, 0, -14);
    studioWall.name = 'EmpireDeepRedBackdrop';
    this.root.add(studioWall);

    this.logoPivot = new THREE.Group();
    this.logoPivot.name = 'Empire3DLogo';
    this.logoPivot.userData = {
      checkerRole: 'logo',
      supportType: 'aerial',
      heroLabel: 'EMPIRE',
    };
    this.root.add(this.logoPivot);

    // Separate pivot for atom dust so Empire3DLogo's exact rigid Box3 stays clean
    this.atomPivot = new THREE.Group();
    this.atomPivot.name = 'EmpireAtomField';
    this.root.add(this.atomPivot);

    // Dark satin red wet dripping almost-bloody clearcoat front face — high contrast & sharp silhouette
    this.capMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x42040a,
        metalness: 0.42,
        roughness: 0.24,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        ior: 1.64,
        reflectivity: 0.98,
        specularIntensity: 1.0,
        specularColor: new THREE.Color(0xffc6c8),
        envMapIntensity: 1.15,
      }),
    );
    this.applyBlackChromeEdgeShader(this.capMat, 1.0);

    // Side walls & chamfered bevels: slightly richer dark crimson satin alloy for crisp 360° & edge-on readability
    this.wallMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x56060e,
        metalness: 0.56,
        roughness: 0.19,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        ior: 1.68,
        reflectivity: 0.98,
        specularIntensity: 1.0,
        specularColor: new THREE.Color(0xffffff),
        envMapIntensity: 1.25,
      }),
    );
    this.applyBlackChromeEdgeShader(this.wallMat, 1.35);

    this.atomMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: ATOM_VERT,
        fragmentShader: ATOM_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uGather: { value: 0 },
          uSolidify: { value: 0 },
          uAlpha: { value: 1 },
          uRimRed: { value: 0 },
          uPixelRatio: { value: Math.min(2, renderer.getPixelRatio() || 1) },
        },
      }),
    );

    // Crisp off-white specular key + warm steel kicker + deep crimson rim lights (zero purple)
    this.root.add(new THREE.AmbientLight(0x280508, 0.85));

    this.keyStripLight = new THREE.DirectionalLight(0xfff4f4, 2.45);
    this.keyStripLight.position.set(-5.8, 4.6, 4.6);
    this.root.add(this.keyStripLight);

    this.kickerLight = new THREE.DirectionalLight(0xe8edf5, 1.55);
    this.kickerLight.position.set(5.8, -2.4, 3.8);
    this.root.add(this.kickerLight);

    const topCrownLight = new THREE.DirectionalLight(0xfaf0f2, 1.45);
    topCrownLight.position.set(0.0, 7.8, 1.6);
    this.root.add(topCrownLight);

    // Deep blood-crimson rim/edge lights
    this.rimLeft = new THREE.DirectionalLight(0x9e0610, 1.75);
    this.rimLeft.position.set(-6.8, 1.8, -4.6);
    this.root.add(this.rimLeft);

    this.rimRight = new THREE.DirectionalLight(0x88040c, 1.65);
    this.rimRight.position.set(6.8, -1.5, -4.6);
    this.root.add(this.rimRight);

    this.syncAssets(assets);
    this.buildLiquidDripBeads();
  }

  private buildLiquidDripBeads(): void {
    this.dripDropsGroup.name = 'EmpireLiquidDrips';
    this.logoPivot.add(this.dripDropsGroup);
    const dropGeo = this.trackGeo(new THREE.SphereGeometry(0.036, 10, 12));
    dropGeo.scale(0.68, 2.1, 0.72);
    const dropMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x3b0206,
        emissive: new THREE.Color(0x52040a),
        emissiveIntensity: 0.45,
        metalness: 0.2,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
      }),
    );
    const rand = deterministicRand(2677);
    this.dripDropStates = [];
    const xs = [-2.25, -1.72, -1.18, -0.58, 0.05, 0.68, 1.24, 1.85, 2.32, -1.42, 0.42, 1.56];
    for (let i = 0; i < xs.length; i++) {
      const mesh = new THREE.Mesh(dropGeo, dropMat);
      const yStart = i % 3 === 0 ? 0.62 : i % 3 === 1 ? -0.18 : -0.82;
      const yDrop = 0.85 + rand() * 0.85;
      const z = (rand() - 0.5) * 0.16;
      mesh.position.set(xs[i], yStart, z);
      this.dripDropsGroup.add(mesh);
      this.dripDropStates.push({
        mesh,
        x: xs[i],
        yStart,
        yDrop,
        z,
        phase: rand(),
        speed: 0.55 + rand() * 0.35,
      });
    }
  }

  private applyBlackChromeEdgeShader(mat: THREE.MeshPhysicalMaterial, edgeBoost: number): void {
    mat.customProgramCacheKey = () => `empire_satin_crimson_wet_v3_${edgeBoost.toFixed(2)}`;
    const dripFlow = this.dripFlowUniform;
    const dripActive = this.dripActiveUniform;
    const holdGlow = this.holdGlowUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uSweepX = { value: 0 };
      shader.uniforms.uEdgeBoost = { value: edgeBoost };
      shader.uniforms.uDripFlow = dripFlow;
      shader.uniforms.uDripActive = dripActive;
      shader.uniforms.uHoldGlow = holdGlow;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vLogoNorm;
           varying vec3 vLogoLocal;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vLogoLocal = position;
           vLogoNorm = normalize(objectNormal);`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uEdgeBoost;
           uniform float uDripFlow;
           uniform float uDripActive;
           uniform float uHoldGlow;
           varying vec3 vLogoNorm;
           varying vec3 vLogoLocal;`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float bevelEdge = smoothstep(0.22, 0.84, 1.0 - abs(vLogoNorm.z));
           float fresnel = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.3);
           // Viscous dark crimson wet paint drips running down the logo surface
           float lane = sin(vLogoLocal.x * 9.5 + cos(vLogoLocal.x * 3.1) * 1.4) * 0.5 + 0.5;
           float slideA = fract((1.8 - vLogoLocal.y) * 0.42 - uDripFlow * (0.65 + 0.35 * lane));
           float dropHead = smoothstep(0.84, 0.98, slideA) * smoothstep(0.45, 0.95, lane);
           float wetStreak = smoothstep(0.68, 0.96, lane) * smoothstep(0.18, 0.92, slideA) * uDripActive;
           totalEmissiveRadiance += vec3(0.085, 0.008, 0.012) * bevelEdge * uEdgeBoost * (1.0 + 0.9 * uHoldGlow);
           totalEmissiveRadiance += vec3(0.18, 0.014, 0.018) * fresnel * (1.0 + 1.15 * uHoldGlow);
           totalEmissiveRadiance += vec3(0.22, 0.012, 0.016) * (wetStreak * 0.45 + dropHead * 0.85) * uDripActive;`,
        );
    };
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.syncAssets(assets);
  }

  private disposeLogoObjects(): void {
    if (this.logoModelGroup) {
      this.logoPivot.remove(this.logoModelGroup);
      this.logoModelGroup.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          (child as THREE.Mesh).geometry?.dispose();
        }
      });
      this.logoModelGroup = null;
    }
    if (this.atomPoints) {
      this.atomPivot.remove(this.atomPoints);
      this.atomPoints.geometry?.dispose();
      this.atomPoints = null;
    }
  }

  private syncAssets(assets: AssetStore): void {
    const glbModel = assets.empireStudio.glb;
    const img = assets.empireStudio.maskImg ?? assets.empireStudio.alphaImg;
    const isMask = Boolean(assets.empireStudio.maskImg);
    const sourceName =
      glbModel?.filename ||
      (isMask ? assets.empireStudio.maskName : assets.empireStudio.alphaName) ||
      '';
    const key = glbModel
      ? `glb:${glbModel.filename}`
      : img
        ? `img:${sourceName}:${img.naturalWidth}x${img.naturalHeight}`
        : 'missing';
    if (key === this.builtSourceKey) return;
    this.builtSourceKey = key;

    this.disposeLogoObjects();

    if (glbModel) {
      try {
        this.buildRigidGlbEmblem(glbModel.scene);
        this.loadErrorMsg = null;
        return;
      } catch (err) {
        this.loadErrorMsg = `EMPIRE 3D GLB build failed on ${glbModel.filename}: ${String(err)}`;
        console.error(`[FAIL] Empire3DLogo — ${this.loadErrorMsg}`);
      }
    }

    if (!img) {
      this.loadErrorMsg =
        'EMPIRE 3D missing studio source: empire-logo-3d.glb / empire-logo-mask-2048.png / empire-logo-alpha-2048.png';
      console.error(`[FAIL] Empire3DLogo — ${this.loadErrorMsg}`);
      return;
    }

    try {
      this.buildExtrudedEmblemFromImage(img, isMask);
      this.loadErrorMsg = null;
    } catch (err) {
      this.loadErrorMsg = `Contour trace failed on ${sourceName}: ${String(err)}`;
      console.error(`[FAIL] Empire3DLogo — ${this.loadErrorMsg}`);
    }
  }

  private buildRigidGlbEmblem(sourceScene: THREE.Group): void {
    const cloned = sourceScene.clone(true);
    cloned.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(cloned);
    if (rawBox.isEmpty()) {
      throw new Error('EMPIRE 3D GLB contains empty bounding box');
    }
    const rawSize = new THREE.Vector3();
    const rawCenter = new THREE.Vector3();
    rawBox.getSize(rawSize);
    rawBox.getCenter(rawCenter);
    const rawW = Math.max(0.01, rawSize.x);
    const rawH = Math.max(0.01, rawSize.y);

    const finalScale = Math.min(3.55 / rawH, 5.85 / rawW);

    const wrap = new THREE.Group();
    wrap.name = 'Empire3DGlbEmblem';
    cloned.position.sub(rawCenter);
    wrap.add(cloned);
    wrap.scale.setScalar(finalScale);
    wrap.updateMatrixWorld(true);

    const meshes: THREE.Mesh[] = [];
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry = mesh.geometry.clone();
        if (!mesh.geometry.attributes.normal) {
          mesh.geometry.computeVertexNormals();
        }
        mesh.material = this.capMat;
        meshes.push(mesh);
      }
    });

    this.logoModelGroup = wrap;
    this.logoPivot.add(wrap);
    this.buildAtomCloudFromMeshes(meshes, wrap);
  }

  private buildExtrudedEmblemFromImage(img: HTMLImageElement, isMask: boolean): void {
    const maxDim = 340;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const iw = Math.max(32, Math.round(img.naturalWidth * scale));
    const ih = Math.max(32, Math.round(img.naturalHeight * scale));
    const w = iw + 4;
    const h = ih + 4;

    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 2, 2, iw, ih);
    const data = ctx.getImageData(0, 0, w, h).data;

    const bin = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const on = isMask ? data[idx] > 128 : data[idx + 3] > 128;
        if (on) bin[y * w + x] = 1;
      }
    }

    const rawLoops = traceBinaryContours(bin, w, h);
    if (rawLoops.length === 0) {
      throw new Error('Zero closed contours detected in EMPIRE studio image');
    }

    const polys: PolyContour[] = [];
    for (const loop of rawLoops) {
      const flipped: [number, number][] = loop.map(([x, y]) => [x, h - y]);
      const simp = rdpSimplify(flipped, 0.72);
      if (simp.length < 3) continue;
      const area = Math.abs(signedArea(simp));
      if (area < 6.0) continue;
      polys.push({ pts: simp, area, depth: 0, parentIdx: -1 });
    }
    if (polys.length === 0) {
      throw new Error('All contours collapsed after simplification');
    }

    polys.sort((a, b) => b.area - a.area);
    for (let i = 0; i < polys.length; i++) {
      const testPt = polys[i].pts[0];
      let depth = 0;
      let parentIdx = -1;
      for (let j = 0; j < i; j++) {
        if (pointInPoly(testPt[0], testPt[1], polys[j].pts)) {
          depth++;
          parentIdx = j;
        }
      }
      polys[i].depth = depth;
      polys[i].parentIdx = parentIdx;
    }

    const shapeByIdx = new Map<number, THREE.Shape>();
    const shapes: THREE.Shape[] = [];
    for (let i = 0; i < polys.length; i++) {
      const p = polys[i];
      if (p.depth % 2 === 0) {
        const pts = p.pts.slice();
        if (signedArea(pts) < 0) pts.reverse();
        const shape = new THREE.Shape();
        shape.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) shape.lineTo(pts[k][0], pts[k][1]);
        shape.closePath();
        shapeByIdx.set(i, shape);
        shapes.push(shape);
      } else if (p.parentIdx >= 0) {
        const parentShape = shapeByIdx.get(p.parentIdx);
        if (parentShape) {
          const pts = p.pts.slice();
          if (signedArea(pts) > 0) pts.reverse();
          const hole = new THREE.Path();
          hole.moveTo(pts[0][0], pts[0][1]);
          for (let k = 1; k < pts.length; k++) hole.lineTo(pts[k][0], pts[k][1]);
          hole.closePath();
          parentShape.holes.push(hole);
        }
      }
    }

    if (shapes.length === 0) {
      throw new Error('No valid outer shapes constructed');
    }

    const rawGeo = new THREE.ExtrudeGeometry(shapes, {
      depth: iw * 0.082,
      bevelEnabled: true,
      bevelThickness: iw * 0.012,
      bevelSize: iw * 0.0095,
      bevelSegments: 3,
      curveSegments: 4,
    });
    rawGeo.computeBoundingBox();
    const bb = rawGeo.boundingBox!;
    const cx = (bb.min.x + bb.max.x) * 0.5;
    const cy = (bb.min.y + bb.max.y) * 0.5;
    const cz = (bb.min.z + bb.max.z) * 0.5;
    const rawW = Math.max(1, bb.max.x - bb.min.x);
    const rawH = Math.max(1, bb.max.y - bb.min.y);

    const finalScale = Math.min(3.55 / rawH, 5.85 / rawW);
    rawGeo.translate(-cx, -cy, -cz);
    rawGeo.scale(finalScale, finalScale, finalScale);
    rawGeo.computeVertexNormals();
    this.trackGeo(rawGeo);

    const extrudedMesh = new THREE.Mesh(rawGeo, [this.capMat, this.wallMat]);
    extrudedMesh.name = 'Empire3DExtrudedEmblem';
    const wrap = new THREE.Group();
    wrap.add(extrudedMesh);
    wrap.updateMatrixWorld(true);
    this.logoModelGroup = wrap;
    this.logoPivot.add(wrap);

    this.buildAtomCloudFromMeshes([extrudedMesh], wrap);
  }

  /**
   * Area-weighted triangle sampling over the EXACT loaded EMPIRE mesh geometry so atom
   * dust points pull cleanly onto the true circular emblem + wordmark silhouette—never invented letters.
   */
  private buildAtomCloudFromMeshes(meshes: THREE.Mesh[], rootWrap: THREE.Group): void {
    rootWrap.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(this.logoPivot.matrixWorld).invert();

    interface TriRecord {
      ax: number; ay: number; az: number;
      bx: number; by: number; bz: number;
      cx: number; cy: number; cz: number;
      cumArea: number;
    }

    const tris: TriRecord[] = [];
    let totalArea = 0;
    const va = new THREE.Vector3();
    const vb = new THREE.Vector3();
    const vc = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const cross = new THREE.Vector3();
    const xf = new THREE.Matrix4();

    for (const m of meshes) {
      const pos = m.geometry.attributes.position as THREE.BufferAttribute | undefined;
      if (!pos || pos.count < 3) continue;
      xf.multiplyMatrices(rootInv, m.matrixWorld);
      const index = m.geometry.index;
      const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);

      for (let t = 0; t < triCount; t++) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
        va.fromBufferAttribute(pos, i0).applyMatrix4(xf);
        vb.fromBufferAttribute(pos, i1).applyMatrix4(xf);
        vc.fromBufferAttribute(pos, i2).applyMatrix4(xf);
        ab.subVectors(vb, va);
        ac.subVectors(vc, va);
        cross.crossVectors(ab, ac);
        const area = 0.5 * cross.length();
        if (area <= 1e-8) continue;
        totalArea += area;
        tris.push({
          ax: va.x, ay: va.y, az: va.z,
          bx: vb.x, by: vb.y, bz: vb.z,
          cx: vc.x, cy: vc.y, cz: vc.z,
          cumArea: totalArea,
        });
      }
    }

    if (tris.length === 0 || totalArea <= 0) return;

    const POINT_COUNT = 6400;
    const basePos = new Float32Array(POINT_COUNT * 3);
    const targetPos = new Float32Array(POINT_COUNT * 3);
    const dustPos = new Float32Array(POINT_COUNT * 3);
    const meta = new Float32Array(POINT_COUNT * 2);
    const rand = deterministicRand(2609);

    for (let i = 0; i < POINT_COUNT; i++) {
      const targetA = rand() * totalArea;
      let lo = 0;
      let hi = tris.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (tris[mid].cumArea < targetA) lo = mid + 1;
        else hi = mid;
      }
      const tr = tris[lo];
      let r1 = rand();
      let r2 = rand();
      if (r1 + r2 > 1) {
        r1 = 1 - r1;
        r2 = 1 - r2;
      }
      const r0 = 1 - r1 - r2;
      const tx = r0 * tr.ax + r1 * tr.bx + r2 * tr.cx;
      const ty = r0 * tr.ay + r1 * tr.by + r2 * tr.cy;
      const tz = r0 * tr.az + r1 * tr.bz + r2 * tr.cz;

      targetPos[i * 3] = tx;
      targetPos[i * 3 + 1] = ty;
      targetPos[i * 3 + 2] = tz;

      // Quiet wide cloud distribution around black space (no radial explosion burst)
      const dx = (rand() - 0.5) * 11.2;
      const dy = (rand() - 0.5) * 6.8;
      const dz = (rand() - 0.5) * 4.4;
      dustPos[i * 3] = dx;
      dustPos[i * 3 + 1] = dy;
      dustPos[i * 3 + 2] = dz;

      basePos[i * 3] = tx;
      basePos[i * 3 + 1] = ty;
      basePos[i * 3 + 2] = tz;

      meta[i * 2] = rand();
      meta[i * 2 + 1] = clamp01(Math.abs(tx) / 3.2 * 0.65 + rand() * 0.35);
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
    pGeo.setAttribute('aTargetPos', new THREE.BufferAttribute(targetPos, 3));
    pGeo.setAttribute('aDustPos', new THREE.BufferAttribute(dustPos, 3));
    pGeo.setAttribute('aAtomMeta', new THREE.BufferAttribute(meta, 2));

    this.atomPoints = new THREE.Points(pGeo, this.atomMat);
    this.atomPoints.name = 'EmpireAtomParticles';
    this.atomPivot.add(this.atomPoints);
  }

  public update(
    song: SongState,
    _dt: number,
    assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    this.syncAssets(assets);
    const cyc = ((song.time % EMPIRE_CYCLE_SEC) + EMPIRE_CYCLE_SEC) % EMPIRE_CYCLE_SEC;

    // Fast 8.5s sequence:
    //  - 0.0 .. 1.6s : atomized crimson/steel dust pulls fast into exact EMPIRE logo
    //  - 1.6 .. 2.2s : rapid solidification into rigid dark satin red wet clearcoat 3D logo
    //  - 2.6 .. 5.8s : glossy dark blood-red drips run actively down faces while camera dollies forward
    //  - 2.4 .. 6.2s : smooth 360-degree vertical rotation with crisp edge-on highlight
    //  - 5.9 .. 6.6s : dripping stops cleanly as subtle crimson rim/edge glow blooms across bevels
    //  - 6.6 .. 8.5s : brief locked dead-front hold before loop
    const gather = smoothstep(0.15, 1.55, cyc);
    const solidify = smoothstep(1.55, 2.2, cyc);
    const dripPresence = smoothstep(2.45, 2.85, cyc) * (1.0 - smoothstep(5.85, 6.55, cyc));
    const holdGlow = smoothstep(5.95, 7.1, cyc);

    this.dripFlowUniform.value = Math.max(0, cyc - 2.35) * 0.92;
    this.dripActiveUniform.value = dripPresence;
    this.holdGlowUniform.value = holdGlow;

    if (this.atomMat) {
      this.atomMat.uniforms.uTime.value = song.time;
      this.atomMat.uniforms.uGather.value = gather;
      this.atomMat.uniforms.uSolidify.value = solidify;
      this.atomMat.uniforms.uAlpha.value = smoothstep(0.0, 0.2, cyc);
      this.atomMat.uniforms.uRimRed.value = smoothstep(1.1, 2.0, cyc);
    }

    if (this.atomPoints) {
      this.atomPoints.visible = solidify < 0.985;
    }

    if (this.logoModelGroup) {
      const solidAlpha = smoothstep(1.55, 2.15, cyc);
      this.logoModelGroup.visible = solidAlpha > 0.01;
      const isFading = solidAlpha < 0.995;
      for (const m of [this.capMat, this.wallMat]) {
        if (m.transparent !== isFading || Math.abs(m.opacity - solidAlpha) > 0.005) {
          m.transparent = isFading;
          m.opacity = solidAlpha;
          m.needsUpdate = true;
        }
      }
    }

    // Physical wet blood-red droplets gliding down vertical strokes during drip window, then stopping cleanly
    this.dripDropsGroup.visible = dripPresence > 0.02 && solidify > 0.5;
    if (this.dripDropsGroup.visible) {
      for (let i = 0; i < this.dripDropStates.length; i++) {
        const d = this.dripDropStates[i];
        const cycleU = (((cyc - 2.4) * d.speed + d.phase) % 1.0 + 1.0) % 1.0;
        const dropEase = cycleU * cycleU * (3 - 2 * cycleU);
        d.mesh.position.set(d.x, d.yStart - dropEase * d.yDrop, d.z);
        const dropScale = dripPresence * Math.sin(cycleU * Math.PI);
        d.mesh.scale.set(
          0.75 * dropScale,
          (0.9 + 0.65 * cycleU) * dropScale,
          0.75 * dropScale,
        );
      }
    }

    // Restrained dark crimson rim + edge glow swell on final hold
    const rimPresence = smoothstep(1.4, 2.3, cyc) * (1.0 + holdGlow * 0.55);
    if (this.rimLeft) this.rimLeft.intensity = 1.65 * rimPresence;
    if (this.rimRight) this.rimRight.intensity = 1.55 * rimPresence;

    const rotU = smoothstep(2.4, 6.2, cyc);
    const rotY = rotU * Math.PI * 2.0;
    const rotX = Math.sin(rotU * Math.PI * 2.0) * 0.032;
    const bobY = Math.sin(song.time * 0.95) * 0.024;

    this.logoPivot.rotation.set(rotX, rotY, 0);
    this.logoPivot.position.set(0, bobY, 0);
    this.atomPivot.rotation.set(rotX, rotY, 0);
    this.atomPivot.position.set(0, bobY, 0);

    // Controlled off-white specular strip lights sweeping wet crimson clearcoat bevels
    if (this.keyStripLight) {
      this.keyStripLight.position.set(
        -5.6 + Math.sin(song.time * 0.95) * 2.6,
        4.6 + Math.cos(song.time * 0.65) * 0.85,
        4.6,
      );
    }
    if (this.kickerLight) {
      this.kickerLight.position.set(
        5.6 + Math.cos(song.time * 0.8) * 1.9,
        -2.4,
        3.8,
      );
    }

    // Active continuous dolly forward locking clean dead-front composition
    if (this.camRef) {
      const dollyZ = THREE.MathUtils.lerp(9.65, 8.25, smoothstep(0.0, 7.6, cyc));
      this.camRef.position.set(
        Math.sin(song.time * 0.48) * 0.09,
        Math.sin(song.time * 0.78) * 0.032,
        dollyZ,
      );
      this.camRef.lookAt(0, 0, 0);
    }

    return {
      cameraOverride: true,
      focusDistance: 8.6,
      aperture: 0.015,
      exposure: 1.12,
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
    this.disposeLogoObjects();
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
