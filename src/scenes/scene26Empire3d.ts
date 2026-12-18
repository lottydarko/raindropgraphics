import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';

export const EMPIRE_CYCLE_SEC = 14.0;

interface PolyContour {
  pts: [number, number][];
  area: number;
  depth: number;
  parentIdx: number;
}

interface ShineGlintSprite {
  sprite: THREE.Sprite;
  basePos: THREE.Vector3;
  baseScale: number;
  sweepCoord: number;
  phaseOffset: number;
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

function createStarburstGlintTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Soft cyan-silver retro commercial optical bloom halo (G > B*0.75, zero purple)
  const halo = ctx.createRadialGradient(128, 128, 2, 128, 128, 120);
  halo.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  halo.addColorStop(0.14, 'rgba(224, 245, 255, 0.92)');
  halo.addColorStop(0.34, 'rgba(130, 198, 242, 0.42)');
  halo.addColorStop(0.68, 'rgba(72, 140, 200, 0.12)');
  halo.addColorStop(1.0, 'rgba(30, 80, 130, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 256, 256);

  // Crisp 4-point optical starburst spikes (classic 80s SEGA / Panasonic / GBA hardware twinkle)
  const drawSpike = (angle: number, len: number, width: number, alpha: number) => {
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0.0, 'rgba(255,255,255,0)');
    g.addColorStop(0.35, `rgba(195,234,255,${alpha * 0.55})`);
    g.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.65, `rgba(195,234,255,${alpha * 0.55})`);
    g.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -width, len, 0);
    ctx.quadraticCurveTo(0, width, -len, 0);
    ctx.fill();
    ctx.restore();
  };

  drawSpike(0, 124, 7.5, 0.98);
  drawSpike(Math.PI * 0.5, 124, 7.5, 0.98);
  drawSpike(Math.PI * 0.25, 62, 4.0, 0.52);
  drawSpike(-Math.PI * 0.25, 62, 4.0, 0.52);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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

    float swirlAngle = (1.0 - localGather) * (0.45 + vSeed * 0.55) * sin(uTime * 0.4 + vSeed * 6.28);
    float cs = cos(swirlAngle);
    float sn = sin(swirlAngle);
    vec3 swirledDust = vec3(
      aDustPos.x * cs - aDustPos.z * sn,
      aDustPos.y + sin(uTime * 0.7 + vSeed * 15.0) * 0.24 * (1.0 - localGather),
      aDustPos.x * sn + aDustPos.z * cs
    );

    vec3 pos = mix(swirledDust, aTargetPos, localGather);
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;

    float baseSize = mix(17.0, 12.0, localGather) * mix(1.0, 0.45, uSolidify);
    gl_PointSize = clamp(baseSize * uPixelRatio / max(1.0, -mvPos.z), 1.5, 5.8);
  }
`;

const ATOM_FRAG = `
  uniform float uAlpha;
  uniform float uMagicWarmth;
  varying float vSeed;
  varying float vGather;
  varying float vSolidify;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;
    float core = smoothstep(0.5, 0.06, d);

    // Wholesome starlight ice-silver + gentle champagne/steel-blue sparkles (zero purple)
    vec3 iceSilver = vec3(0.84, 0.94, 1.0);
    vec3 warmGold = vec3(1.0, 0.91, 0.64);
    vec3 steelCyan = vec3(0.46, 0.76, 0.96);
    float pick = fract(vSeed * 17.3);
    vec3 tint = pick < 0.32 ? warmGold : (pick < 0.68 ? steelCyan : iceSilver);
    vec3 col = mix(iceSilver, tint, uMagicWarmth);

    float twinkle = 0.72 + 0.28 * sin(vSeed * 57.0 + vGather * 6.28);
    float intensity = mix(0.75, 1.0, vGather) * (1.0 - vSolidify) * twinkle;
    gl_FragColor = vec4(col, core * uAlpha * intensity);
  }
`;

const BUD_HALO_VERT = `
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BUD_HALO_FRAG = `
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 N = normalize(vNormalV);
    vec3 V = normalize(vViewPos);
    float ndv = abs(dot(N, V));
    float coreGlow = pow(ndv, 1.85);
    float fresnelRim = pow(1.0 - ndv, 2.4) * 0.85;
    float shimmer = 0.86 + 0.14 * sin(vLocalPos.y * 14.0 - uTime * 5.2 + vLocalPos.x * 8.0);

    vec3 iceCyan = vec3(0.52, 0.83, 1.0);
    vec3 champGold = vec3(1.0, 0.90, 0.62);
    vec3 col = mix(iceCyan, champGold, pow(ndv, 1.35) * 0.72) * shimmer;
    float alpha = clamp((coreGlow * 0.78 + fresnelRim * 0.65) * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

const EMPIRE_RING_VERT = `
  uniform float uInnerR;
  uniform float uOuterR;
  varying vec2 vLocalXY;
  varying float vRadial;
  varying float vWorldY;

  void main() {
    vLocalXY = position.xy;
    float r = length(position.xy);
    vRadial = clamp((r - uInnerR) / max(0.0001, uOuterR - uInnerR), 0.0, 1.0);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldY = wp.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const EMPIRE_RING_FRAG = `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uSpeed;
  uniform float uArcCount;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying vec2 vLocalXY;
  varying float vRadial;
  varying float vWorldY;

  void main() {
    float theta = atan(vLocalXY.y, vLocalXY.x);
    // Soft bell across radial thickness + sharp specular inner/outer edge filaments
    float bandMask = sin(vRadial * 3.14159265);
    bandMask = pow(clamp(bandMask, 0.0, 1.0), 0.85);
    float innerEdge = exp(-pow((vRadial - 0.14) * 9.5, 2.0));
    float outerEdge = exp(-pow((vRadial - 0.86) * 9.5, 2.0));

    // Counter-rotating sweeping orbital energy arcs
    float primaryArc = pow(0.5 + 0.5 * sin(theta * uArcCount - uTime * uSpeed), 4.0);
    float counterArc = pow(0.5 + 0.5 * sin(theta * (uArcCount + 1.0) + uTime * (uSpeed * 0.72)), 5.0);
    // Subtle retro Panasonic/GBA micro-scanlines
    float scanline = 0.86 + 0.14 * sin(vWorldY * 46.0 - uTime * 8.5);

    float energy = (0.24 * bandMask + 0.65 * innerEdge + 0.55 * outerEdge)
      * (0.45 + 0.95 * primaryArc + 0.55 * counterArc);

    vec3 col = mix(uColorA, uColorB, clamp(primaryArc * 0.7 + innerEdge * 0.45, 0.0, 1.0));
    col += vec3(0.95, 0.98, 1.0) * (primaryArc * innerEdge * 0.55);
    col *= scanline;

    float alpha = clamp(energy * bandMask * uOpacity, 0.0, 1.0);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * 26. EMPIRE 3D — Magical Budding Unfurl -> Exaggerated 80s SEGA / Panasonic / GBA Hardware Shine -> Blood Finale
 *
 * 14.0s wholesome-to-menacing arc:
 *   0.0 .. 1.8s  : Magical starlight seed + orbiting stardust in deep cobalt-obsidian space (wholesome opening)
 *   1.4 .. 4.8s  : EMPIRE 3D sculpture organically buds out & unfurls radially like glowing chrome petals
 *   4.6 .. 10.6s : Exaggerated 80s SEGA / Panasonic / Game Boy Advance metallic chrome-cobalt hardware sheen:
 *                  split-horizon reflection, diagonal sweeping sheen beams, handheld scanline luster,
 *                  4-point starburst optical glints, and full 360° showcase spin (zero blood)
 *   10.4 .. 14.0s: Saves the blood for the end — backdrop & finish crossfade to dark wet crimson clearcoat,
 *                  animated blood drips ooze down strokes before settling on final bevel hold.
 */
export class Empire3dSimulation implements RoomSimulation {
  public readonly id = 26;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private logoPivot = new THREE.Group();
  private glintPivot = new THREE.Group();
  private atomPivot = new THREE.Group();
  private logoModelGroup: THREE.Group | null = null;
  private atomPoints: THREE.Points | null = null;

  private magicBackdropMat!: THREE.MeshBasicMaterial;
  private bloodBackdropMat!: THREE.MeshBasicMaterial;
  private magicCoreGroup = new THREE.Group();
  private magicSeedMesh!: THREE.Mesh;
  private magicSeedHaloMesh!: THREE.Mesh;
  private magicSeedHaloMat!: THREE.ShaderMaterial;
  private gyroInnerPivot = new THREE.Group();
  private gyroOuterPivot = new THREE.Group();
  private astrolabePivot = new THREE.Group();
  private energyWaveInnerMat!: THREE.ShaderMaterial;
  private energyWaveInnerMesh!: THREE.Mesh;
  private energyWaveOuterMat!: THREE.ShaderMaterial;
  private energyWaveOuterMesh!: THREE.Mesh;
  private bloomShockMat!: THREE.ShaderMaterial;
  private bloomShockMesh!: THREE.Mesh;
  private ringHardwareMats: THREE.MeshPhysicalMaterial[] = [];
  private orbitBeadsInst: THREE.InstancedMesh | null = null;
  private readonly tmpBeadDummy = new THREE.Object3D();
  private shineGlintSprites: ShineGlintSprite[] = [];

  private keyStripLight!: THREE.DirectionalLight;
  private kickerLight!: THREE.DirectionalLight;
  private topCrownLight!: THREE.DirectionalLight;
  private rimLeft!: THREE.DirectionalLight;
  private rimRight!: THREE.DirectionalLight;
  private ambientLight!: THREE.AmbientLight;
  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];
  private disposableTexs: THREE.Texture[] = [];
  private dripDropsGroup = new THREE.Group();
  private dripDropStates: { mesh: THREE.Mesh; x: number; yStart: number; yDrop: number; z: number; phase: number; speed: number }[] = [];

  private unfurlUniform = { value: 1 };
  private retroMixUniform = { value: 1 };
  private shineSweepUniform = { value: -5 };
  private gbaScanUniform = { value: 0 };
  private bloodPhaseUniform = { value: 0 };
  private dripFlowUniform = { value: 0 };
  private dripActiveUniform = { value: 0 };
  private holdGlowUniform = { value: 0 };

  private builtSourceKey = '';
  private logoTargetScale = 1.0;
  private loadErrorMsg: string | null = null;
  private capMat!: THREE.MeshPhysicalMaterial;
  private wallMat!: THREE.MeshPhysicalMaterial;
  private atomMat!: THREE.ShaderMaterial;

  private readonly tmpColorA = new THREE.Color();
  private readonly tmpColorB = new THREE.Color();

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

    // Start in clean midnight-cobalt SEGA/Panasonic studio (#030812), crossfading to blood (#140204) only at the end
    scene.background = new THREE.Color(0x030812);
    scene.fog = new THREE.FogExp2(0x040b18, 0.012);
    scene.add(this.root);

    // 1. Wholesome / 80s SEGA-Panasonic Cobalt & Silver Starlight Studio Backdrop (zero purple)
    const magicCv = document.createElement('canvas');
    magicCv.width = 512;
    magicCv.height = 512;
    const mCtx = magicCv.getContext('2d')!;
    const mGrad = mCtx.createRadialGradient(256, 236, 18, 256, 256, 300);
    mGrad.addColorStop(0.0, '#184272');
    mGrad.addColorStop(0.32, '#0b2242');
    mGrad.addColorStop(0.68, '#051022');
    mGrad.addColorStop(1.0, '#02050c');
    mCtx.fillStyle = mGrad;
    mCtx.fillRect(0, 0, 512, 512);
    // Subtle retro 80s Panasonic/SEGA horizon grid accent lines near bottom & top glow
    mCtx.strokeStyle = 'rgba(130, 198, 245, 0.14)';
    mCtx.lineWidth = 1.5;
    for (let y = 320; y <= 512; y += 24) {
      mCtx.beginPath();
      mCtx.moveTo(0, y);
      mCtx.lineTo(512, y);
      mCtx.stroke();
    }
    const magicTex = new THREE.CanvasTexture(magicCv);
    magicTex.colorSpace = THREE.SRGBColorSpace;
    this.disposableTexs.push(magicTex);
    this.magicBackdropMat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: magicTex, transparent: true, opacity: 1, depthWrite: false }),
    );
    const magicWall = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(46, 34)), this.magicBackdropMat);
    magicWall.position.set(0, 0, -14.2);
    magicWall.name = 'EmpireMagicalBackdrop';
    this.root.add(magicWall);

    // 2. Deep Blood-Red Backing Layer (stays hidden until final blood act!)
    const bloodCv = document.createElement('canvas');
    bloodCv.width = 512;
    bloodCv.height = 512;
    const bCtx = bloodCv.getContext('2d')!;
    const bGrad = bCtx.createRadialGradient(256, 240, 24, 256, 256, 290);
    bGrad.addColorStop(0, '#46050b');
    bGrad.addColorStop(0.45, '#260307');
    bGrad.addColorStop(1, '#100103');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(0, 0, 512, 512);
    const bloodTex = new THREE.CanvasTexture(bloodCv);
    bloodTex.colorSpace = THREE.SRGBColorSpace;
    this.disposableTexs.push(bloodTex);
    this.bloodBackdropMat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: bloodTex, transparent: true, opacity: 0, depthWrite: false }),
    );
    const bloodWall = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(46, 34)), this.bloodBackdropMat);
    bloodWall.position.set(0, 0, -13.9);
    bloodWall.name = 'EmpireDeepRedBackdrop';
    this.root.add(bloodWall);

    this.logoPivot = new THREE.Group();
    this.logoPivot.name = 'Empire3DLogo';
    this.logoPivot.userData = {
      checkerRole: 'logo',
      supportType: 'aerial',
      heroLabel: 'EMPIRE',
    };
    this.root.add(this.logoPivot);

    this.atomPivot = new THREE.Group();
    this.atomPivot.name = 'EmpireAtomField';
    this.root.add(this.atomPivot);

    this.glintPivot = new THREE.Group();
    this.glintPivot.name = 'EmpireRetroGlints';
    this.root.add(this.glintPivot);

    // Build magical central bud core + luminous orbital starlight rings
    this.buildMagicalBudCore();

    // Brushed metallic titanium-silver / SEGA-Panasonic-GBA faceplate material (morphs to wet blood crimson at the end)
    this.capMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xd4e6f8,
        metalness: 0.94,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        ior: 1.72,
        reflectivity: 1.0,
        specularIntensity: 1.0,
        specularColor: new THREE.Color(0xffffff),
        envMapIntensity: 1.65,
      }),
    );
    this.applyRetroShineAndBloodShader(this.capMat, 1.05);

    // Anodized SEGA cobalt-steel / Game Boy Advance metallic bezel walls (zero purple: G >= B*0.69)
    this.wallMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x4c82bd,
        metalness: 0.92,
        roughness: 0.11,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        ior: 1.74,
        reflectivity: 1.0,
        specularIntensity: 1.0,
        specularColor: new THREE.Color(0xe6f4ff),
        envMapIntensity: 1.75,
      }),
    );
    this.applyRetroShineAndBloodShader(this.wallMat, 1.48);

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
          uMagicWarmth: { value: 1 },
          uPixelRatio: { value: Math.min(2, renderer.getPixelRatio() || 1) },
        },
      }),
    );

    // Crisp studio hardware commercial lights -> shift cleanly at blood finale
    this.ambientLight = new THREE.AmbientLight(0x162b46, 0.95);
    this.root.add(this.ambientLight);

    this.keyStripLight = new THREE.DirectionalLight(0xffffff, 2.75);
    this.keyStripLight.position.set(-5.8, 4.8, 4.8);
    this.root.add(this.keyStripLight);

    this.kickerLight = new THREE.DirectionalLight(0xffeec8, 1.85);
    this.kickerLight.position.set(5.8, -2.2, 4.0);
    this.root.add(this.kickerLight);

    this.topCrownLight = new THREE.DirectionalLight(0xe6f4ff, 1.65);
    this.topCrownLight.position.set(0.0, 7.8, 2.0);
    this.root.add(this.topCrownLight);

    this.rimLeft = new THREE.DirectionalLight(0x66a4e8, 1.95);
    this.rimLeft.position.set(-6.8, 1.8, -4.6);
    this.root.add(this.rimLeft);

    this.rimRight = new THREE.DirectionalLight(0x7cb8ec, 1.85);
    this.rimRight.position.set(6.8, -1.5, -4.6);
    this.root.add(this.rimRight);

    this.syncAssets(assets);
    this.buildShineGlints();
    this.buildLiquidDripBeads();
  }

  private createChamferedRingGeo(innerR: number, outerR: number, halfH: number, bevel: number, segs = 96): THREE.LatheGeometry {
    const b = Math.min(bevel, (outerR - innerR) * 0.32, halfH * 0.65);
    const pts = [
      new THREE.Vector2(innerR, -halfH + b),
      new THREE.Vector2(innerR + b, -halfH),
      new THREE.Vector2(outerR - b, -halfH),
      new THREE.Vector2(outerR, -halfH + b),
      new THREE.Vector2(outerR, halfH - b),
      new THREE.Vector2(outerR - b, halfH),
      new THREE.Vector2(innerR + b, halfH),
      new THREE.Vector2(innerR, halfH - b),
      new THREE.Vector2(innerR, -halfH + b),
    ];
    const geo = new THREE.LatheGeometry(pts, segs);
    // Align lathe symmetry axis (Y) onto local Z so rings face the camera cleanly
    geo.rotateX(Math.PI * 0.5);
    geo.computeVertexNormals();
    return this.trackGeo(geo);
  }

  private buildMagicalBudCore(): void {
    this.magicCoreGroup.name = 'EmpireMagicBudCore';
    this.root.add(this.magicCoreGroup);

    // 1. Multi-layered cosmic bud seed: crisp white-ice core + custom-GLSL plasma halo shell
    const seedMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf4fbff,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.magicSeedMesh = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.26, 28, 22)), seedMat);
    this.magicCoreGroup.add(this.magicSeedMesh);

    this.magicSeedHaloMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: BUD_HALO_VERT,
        fragmentShader: BUD_HALO_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0.9 },
        },
      }),
    );
    this.magicSeedHaloMesh = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.56, 32, 24)),
      this.magicSeedHaloMat,
    );
    this.magicCoreGroup.add(this.magicSeedHaloMesh);

    // 2. Sculpted metallic hardware ring materials (Panasonic / SEGA / GBA brushed chrome + anodized cobalt-steel + gold trim)
    const brushedPlatinumMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xe6f2ff,
        metalness: 0.95,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        ior: 1.75,
        reflectivity: 1.0,
        envMapIntensity: 1.75,
        transparent: true,
        opacity: 1.0,
      }),
    );
    const champagneGoldMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xffe494,
        emissive: new THREE.Color(0x523b08),
        emissiveIntensity: 0.48,
        metalness: 0.92,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.65,
        transparent: true,
        opacity: 1.0,
      }),
    );
    const cobaltBezelMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x5c96d4,
        emissive: new THREE.Color(0x0c2848),
        emissiveIntensity: 0.42,
        metalness: 0.93,
        roughness: 0.10,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        envMapIntensity: 1.75,
        transparent: true,
        opacity: 1.0,
      }),
    );
    this.ringHardwareMats = [brushedPlatinumMat, champagneGoldMat, cobaltBezelMat];

    // 3. Inner Precision Gyro Assembly (chamfered platinum band + gold inner collar + 4 cardinal optical studs)
    this.gyroInnerPivot.name = 'EmpireGyroInner';
    this.magicCoreGroup.add(this.gyroInnerPivot);

    const innerBand = new THREE.Mesh(
      this.createChamferedRingGeo(0.76, 0.85, 0.028, 0.014, 96),
      brushedPlatinumMat,
    );
    this.gyroInnerPivot.add(innerBand);

    const innerGoldCollar = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.755, 0.012, 12, 96)),
      champagneGoldMat,
    );
    this.gyroInnerPivot.add(innerGoldCollar);

    const studGeo = this.trackGeo(new THREE.OctahedronGeometry(0.038, 1));
    const studBaseGeo = this.trackGeo(new THREE.TorusGeometry(0.044, 0.009, 8, 20));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const sx = Math.cos(a) * 0.805;
      const sy = Math.sin(a) * 0.805;
      const stud = new THREE.Mesh(studGeo, champagneGoldMat);
      stud.position.set(sx, sy, 0.024);
      stud.rotation.z = a;
      this.gyroInnerPivot.add(stud);

      const collar = new THREE.Mesh(studBaseGeo, cobaltBezelMat);
      collar.position.set(sx, sy, 0.022);
      this.gyroInnerPivot.add(collar);
    }

    // Counter-rotating custom GLSL optical wave ribbon hugging the inner gyro
    this.energyWaveInnerMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: EMPIRE_RING_VERT,
        fragmentShader: EMPIRE_RING_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0.85 },
          uSpeed: { value: 3.1 },
          uArcCount: { value: 3.0 },
          uInnerR: { value: 0.86 },
          uOuterR: { value: 1.08 },
          uColorA: { value: new THREE.Color(0x70c7ff) },
          uColorB: { value: new THREE.Color(0xffe699) },
        },
      }),
    );
    this.energyWaveInnerMesh = new THREE.Mesh(
      this.trackGeo(new THREE.RingGeometry(0.86, 1.08, 96, 2)),
      this.energyWaveInnerMat,
    );
    this.gyroInnerPivot.add(this.energyWaveInnerMesh);

    // 4. Outer SEGA Cobalt-Steel Gimbal Assembly (chamfered cobalt ring + platinum edge rim + energy aura ribbon)
    this.gyroOuterPivot.name = 'EmpireGyroOuter';
    this.magicCoreGroup.add(this.gyroOuterPivot);

    const outerBand = new THREE.Mesh(
      this.createChamferedRingGeo(1.16, 1.25, 0.026, 0.013, 96),
      cobaltBezelMat,
    );
    this.gyroOuterPivot.add(outerBand);

    const outerRimWire = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(1.258, 0.011, 10, 96)),
      brushedPlatinumMat,
    );
    this.gyroOuterPivot.add(outerRimWire);

    this.energyWaveOuterMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: EMPIRE_RING_VERT,
        fragmentShader: EMPIRE_RING_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0.78 },
          uSpeed: { value: -2.4 },
          uArcCount: { value: 4.0 },
          uInnerR: { value: 1.27 },
          uOuterR: { value: 1.58 },
          uColorA: { value: new THREE.Color(0x88d4ff) },
          uColorB: { value: new THREE.Color(0xffeaad) },
        },
      }),
    );
    this.energyWaveOuterMesh = new THREE.Mesh(
      this.trackGeo(new THREE.RingGeometry(1.27, 1.58, 96, 2)),
      this.energyWaveOuterMat,
    );
    this.gyroOuterPivot.add(this.energyWaveOuterMesh);

    // 5. Precision Astrolabe Degree-Tick Dial + 6 Orbiting Specular Beads
    this.astrolabePivot.name = 'EmpireRingAstrolabe';
    this.magicCoreGroup.add(this.astrolabePivot);

    const tickGeo = this.trackGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.068, 6));
    const tickCount = 36;
    const tickInst = new THREE.InstancedMesh(tickGeo, champagneGoldMat, tickCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tickCount; i++) {
      const a = (i / tickCount) * Math.PI * 2;
      const isMajor = i % 3 === 0;
      const r = 1.41;
      dummy.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
      dummy.rotation.set(0, 0, a - Math.PI * 0.5);
      dummy.scale.set(isMajor ? 1.45 : 0.85, isMajor ? 1.45 : 0.75, 1.0);
      dummy.updateMatrix();
      tickInst.setMatrixAt(i, dummy.matrix);
    }
    tickInst.instanceMatrix.needsUpdate = true;
    this.astrolabePivot.add(tickInst);

    const beadGeo = this.trackGeo(new THREE.SphereGeometry(0.036, 12, 10));
    const beadMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf4fbff,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.orbitBeadsInst = new THREE.InstancedMesh(beadGeo, beadMat, 6);
    this.astrolabePivot.add(this.orbitBeadsInst);

    // 6. Blooming Iris Shockwave Ring that expands outward cleanly as EMPIRE unfolds
    this.bloomShockMat = this.trackMat(
      new THREE.ShaderMaterial({
        vertexShader: EMPIRE_RING_VERT,
        fragmentShader: EMPIRE_RING_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0.0 },
          uSpeed: { value: 1.9 },
          uArcCount: { value: 5.0 },
          uInnerR: { value: 1.15 },
          uOuterR: { value: 1.85 },
          uColorA: { value: new THREE.Color(0x7acbff) },
          uColorB: { value: new THREE.Color(0xfff0b8) },
        },
      }),
    );
    this.bloomShockMesh = new THREE.Mesh(
      this.trackGeo(new THREE.RingGeometry(1.15, 1.85, 96, 2)),
      this.bloomShockMat,
    );
    this.magicCoreGroup.add(this.bloomShockMesh);
  }

  private buildShineGlints(): void {
    const tex = createStarburstGlintTexture();
    this.disposableTexs.push(tex);
    const placements: { pos: [number, number, number]; scale: number; phase: number }[] = [
      { pos: [-1.85, 0.95, 0.42], scale: 1.55, phase: 0.0 },
      { pos: [0.02, 1.52, 0.42], scale: 1.72, phase: 0.25 },
      { pos: [1.98, 0.48, 0.42], scale: 1.48, phase: 0.52 },
      { pos: [-1.18, -0.82, 0.42], scale: 1.38, phase: 0.74 },
      { pos: [1.34, -0.82, 0.42], scale: 1.52, phase: 0.92 },
    ];
    this.shineGlintSprites = [];
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      const mat = this.trackMat(
        new THREE.SpriteMaterial({
          map: tex,
          color: i % 2 === 0 ? 0xffffff : 0xfff0c2,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          depthTest: false,
        }),
      );
      const sp = new THREE.Sprite(mat);
      sp.name = `EmpireRetroShineGlint_${i}`;
      sp.position.set(p.pos[0], p.pos[1], p.pos[2]);
      sp.scale.setScalar(0.01);
      this.glintPivot.add(sp);
      this.shineGlintSprites.push({
        sprite: sp,
        basePos: new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]),
        baseScale: p.scale,
        sweepCoord: p.pos[0] * 0.84 + p.pos[1] * 0.54,
        phaseOffset: p.phase,
      });
    }
  }

  private buildLiquidDripBeads(): void {
    this.dripDropsGroup.name = 'EmpireLiquidDrips';
    this.logoPivot.add(this.dripDropsGroup);
    const dropGeo = this.trackGeo(new THREE.SphereGeometry(0.038, 10, 12));
    dropGeo.scale(0.68, 2.15, 0.72);
    const dropMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x3b0206,
        emissive: new THREE.Color(0x52040a),
        emissiveIntensity: 0.5,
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

  private applyRetroShineAndBloodShader(mat: THREE.MeshPhysicalMaterial, edgeBoost: number): void {
    mat.customProgramCacheKey = () => `empire_sega_gba_blood_v4_${edgeBoost.toFixed(2)}`;
    const uUnfurl = this.unfurlUniform;
    const uRetroMix = this.retroMixUniform;
    const uShineSweep = this.shineSweepUniform;
    const uGbaScan = this.gbaScanUniform;
    const uBloodPhase = this.bloodPhaseUniform;
    const dripFlow = this.dripFlowUniform;
    const dripActive = this.dripActiveUniform;
    const holdGlow = this.holdGlowUniform;

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uEdgeBoost = { value: edgeBoost };
      shader.uniforms.uUnfurl = uUnfurl;
      shader.uniforms.uRetroMix = uRetroMix;
      shader.uniforms.uShineSweep = uShineSweep;
      shader.uniforms.uGbaScan = uGbaScan;
      shader.uniforms.uBloodPhase = uBloodPhase;
      shader.uniforms.uDripFlow = dripFlow;
      shader.uniforms.uDripActive = dripActive;
      shader.uniforms.uHoldGlow = holdGlow;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uUnfurl;
           varying vec3 vLogoNorm;
           varying vec3 vLogoLocal;
           varying float vBudStagger;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vLogoLocal = position;
           vLogoNorm = normalize(objectNormal);
           float rLen = length(position.xy);
           float ang = atan(position.y, position.x);
           // Organic petal/budding unfurl wave: center core opens first, outer strokes fan & unfurl cleanly
           float localUnfurl = smoothstep(clamp(rLen * 0.14, 0.0, 0.42), clamp(rLen * 0.14 + 0.58, 0.58, 1.0), uUnfurl);
           float bloomFold = 1.0 - localUnfurl;
           float cFold = cos(bloomFold * 1.15);
           float sFold = sin(bloomFold * 1.15);
           vec2 swirledXY = vec2(
             transformed.x * cFold - transformed.y * sFold * 0.42,
             transformed.x * sFold * 0.42 + transformed.y * cFold
           );
           transformed.xy = mix(swirledXY * (0.28 + 0.72 * localUnfurl), transformed.xy, localUnfurl);
           transformed.z += sin(ang * 4.0 + bloomFold * 4.5) * bloomFold * 0.28 - bloomFold * 0.45 * clamp(rLen * 0.35, 0.0, 1.0);
           vBudStagger = localUnfurl;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uEdgeBoost;
           uniform float uRetroMix;
           uniform float uShineSweep;
           uniform float uGbaScan;
           uniform float uBloodPhase;
           uniform float uDripFlow;
           uniform float uDripActive;
           uniform float uHoldGlow;
           varying vec3 vLogoNorm;
           varying vec3 vLogoLocal;
           varying float vBudStagger;`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float bevelEdge = smoothstep(0.20, 0.84, 1.0 - abs(vLogoNorm.z));
           float fresnel = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.15);

           // --- EXAGGERATED 80s SEGA / PANASONIC / GAME BOY ADVANCE RETRO CHROME SHINE ---
           // Split-horizon chrome airbrush band (high-contrast 80s metallic upper ice sky + sharp horizon cut + warm steel bounce)
           float skyAngle = vLogoNorm.y * 0.85 + vLogoNorm.x * 0.16;
           float horizonBand = smoothstep(0.02, 0.12, skyAngle) - smoothstep(0.32, 0.58, skyAngle);
           float groundBand = smoothstep(-0.18, -0.45, skyAngle);
           vec3 segaChrome = vec3(0.76, 0.91, 1.0) * horizonBand * 0.52
                           + vec3(0.95, 0.86, 0.64) * groundBand * 0.24
                           + vec3(0.26, 0.54, 0.86) * smoothstep(0.0, 0.65, abs(vLogoNorm.x)) * 0.34;

           // Exaggerated twin diagonal specular commercial sweeps
           float diagCoord = vLogoLocal.x * 0.84 + vLogoLocal.y * 0.54;
           float sweepPrimary = exp(-pow((diagCoord - uShineSweep) * 2.15, 2.0));
           float sweepRazor = exp(-pow((diagCoord - (uShineSweep - 0.38)) * 5.8, 2.0));
           // Secondary rapid Panasonic-GBA shimmer pass
           float sweepSub = exp(-pow((diagCoord - (uShineSweep * 1.45 + 1.8)) * 3.4, 2.0)) * 0.55;
           // Crisp micro brushed-metallic GBA LCD/cartridge scanline sheen
           float gbaScan = 0.84 + 0.16 * sin(vLogoLocal.y * 46.0 + uGbaScan * 2.5);

           vec3 shineGlintCol = (vec3(0.96, 0.99, 1.0) * sweepPrimary * 1.35
                              + vec3(1.0, 0.95, 0.78) * sweepRazor * 1.65
                              + vec3(0.66, 0.88, 1.0) * sweepSub) * gbaScan;

           // Wholesome budding petal luminescence right along emerging bud contours
           float budRim = (1.0 - vBudStagger) * (0.4 + 0.6 * bevelEdge);
           vec3 budMagicGlow = vec3(0.62, 0.88, 1.0) * budRim * 0.95;

           // Apply retro SEGA/GBA glow when not yet in final blood phase
           float retroWeight = uRetroMix * (1.0 - uBloodPhase * 0.92);
           totalEmissiveRadiance += (segaChrome + shineGlintCol + bevelEdge * vec3(0.32, 0.58, 0.88) * 0.48 * uEdgeBoost + fresnel * vec3(0.75, 0.92, 1.0) * 0.55) * retroWeight;
           totalEmissiveRadiance += budMagicGlow * (1.0 - uBloodPhase);

           // --- FINAL BLOOD ACT (SAVED FOR THE END) ---
           float lane = sin(vLogoLocal.x * 9.5 + cos(vLogoLocal.x * 3.1) * 1.4) * 0.5 + 0.5;
           float slideA = fract((1.8 - vLogoLocal.y) * 0.42 - uDripFlow * (0.65 + 0.35 * lane));
           float dropHead = smoothstep(0.84, 0.98, slideA) * smoothstep(0.45, 0.95, lane);
           float wetStreak = smoothstep(0.68, 0.96, lane) * smoothstep(0.18, 0.92, slideA) * uDripActive;
           vec3 bloodEmissive = vec3(0.085, 0.008, 0.012) * bevelEdge * uEdgeBoost * (1.0 + 0.9 * uHoldGlow)
                              + vec3(0.18, 0.014, 0.018) * fresnel * (1.0 + 1.15 * uHoldGlow)
                              + vec3(0.24, 0.012, 0.016) * (wetStreak * 0.48 + dropHead * 0.9) * uDripActive;
           totalEmissiveRadiance += bloodEmissive * uBloodPhase;`,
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
        : 'procedural-fallback';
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

    if (img) {
      try {
        this.buildExtrudedEmblemFromImage(img, isMask);
        this.loadErrorMsg = null;
        return;
      } catch (err) {
        this.loadErrorMsg = `Contour trace failed on ${sourceName}: ${String(err)}`;
        console.error(`[FAIL] Empire3DLogo — ${this.loadErrorMsg}`);
      }
    }

    // Crisp procedural extruded EMPIRE crest + bold architectural wordmark until ZIP assets drop
    this.buildProceduralEmpireFallback();
    this.loadErrorMsg = null;
  }

  private buildProceduralEmpireFallback(): void {
    const cv = document.createElement('canvas');
    cv.width = 480;
    cv.height = 290;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, cv.width, cv.height);

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 15;
    ctx.beginPath();
    ctx.arc(240, 92, 66, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(202, 56, 76, 15);
    ctx.fillRect(202, 85, 62, 14);
    ctx.fillRect(202, 113, 76, 15);
    ctx.fillRect(202, 56, 16, 72);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 84px "Arial Black", Impact, sans-serif';
    ctx.fillText('EMPIRE', 240, 224, 440);

    this.buildExtrudedEmblemFromCanvas(cv, true);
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
    this.logoTargetScale = finalScale;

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
    this.buildExtrudedEmblemFromCanvas(cv, isMask);
  }

  private buildExtrudedEmblemFromCanvas(cv: HTMLCanvasElement, isMask: boolean): void {
    const w = cv.width;
    const h = cv.height;
    const iw = w - 4;
    const ctx = cv.getContext('2d')!;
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
      depth: iw * 0.088,
      bevelEnabled: true,
      bevelThickness: iw * 0.013,
      bevelSize: iw * 0.010,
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
    this.logoTargetScale = 1.0;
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

    const POINT_COUNT = 6800;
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

      const dx = (rand() - 0.5) * 11.4;
      const dy = (rand() - 0.5) * 7.2;
      const dz = (rand() - 0.5) * 4.6;
      dustPos[i * 3] = dx;
      dustPos[i * 3 + 1] = dy;
      dustPos[i * 3 + 2] = dz;

      basePos[i * 3] = tx;
      basePos[i * 3 + 1] = ty;
      basePos[i * 3 + 2] = tz;

      meta[i * 2] = rand();
      meta[i * 2 + 1] = clamp01((Math.hypot(tx, ty) / 3.4) * 0.68 + rand() * 0.32);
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

    // 14.0s Wholesome-Magical -> Bud-Out/Unfurl -> Exaggerated 80s SEGA/Panasonic/GBA Shine -> Blood End:
    //  - 0.0 .. 1.8s  : Wholesome starlight dust gathers gently around glowing cosmic bud core
    //  - 1.4 .. 4.8s  : Sculpture buds out & unfurls radially like glowing hardware chrome petals
    //  - 4.6 .. 10.6s : Exaggerated 80s SEGA / Panasonic / Game Boy Advance retro chrome shine & starburst glints + 360° spin (zero blood)
    //  - 10.4 .. 14.0s: Saves the blood for the end — backdrop, alloy & rims shift to dark glossy blood-crimson + animated drips + final bevel hold
    const gather = smoothstep(0.15, 2.35, cyc);
    const unfurlRaw = smoothstep(1.35, 4.75, cyc);
    // Gentle spring overshoot at bloom completion (~4.6s) settling cleanly to 1.0
    const budOvershoot = Math.sin(unfurlRaw * Math.PI) * 0.075 * (1.0 - smoothstep(4.2, 5.1, cyc));
    const unfurl = clamp01(unfurlRaw);

    const solidify = smoothstep(2.0, 3.65, cyc);
    const bloodPhase = smoothstep(10.25, 11.35, cyc);
    const dripPresence = smoothstep(10.75, 11.35, cyc) * (1.0 - smoothstep(13.15, 13.75, cyc));
    const holdGlow = smoothstep(13.0, 13.85, cyc);
    const retroShowcase = smoothstep(4.1, 4.85, cyc) * (1.0 - smoothstep(10.1, 10.9, cyc));

    // Continuous exaggerated sweeping specular waves across the retro showcase window
    const sweepPeriod = 2.05;
    const sweepPhase = (((cyc - 3.6) % sweepPeriod) + sweepPeriod) % sweepPeriod;
    const shineSweep = THREE.MathUtils.lerp(-4.6, 4.6, sweepPhase / sweepPeriod);

    this.unfurlUniform.value = unfurl;
    this.retroMixUniform.value = smoothstep(1.6, 3.8, cyc);
    this.shineSweepUniform.value = shineSweep;
    this.gbaScanUniform.value = song.time;
    this.bloodPhaseUniform.value = bloodPhase;
    this.dripFlowUniform.value = Math.max(0, cyc - 10.65) * 0.96;
    this.dripActiveUniform.value = dripPresence;
    this.holdGlowUniform.value = holdGlow;

    // Crossfade studio atmosphere from clean midnight-cobalt/silver -> blood-red at finale
    this.magicBackdropMat.opacity = 1.0 - bloodPhase;
    this.bloodBackdropMat.opacity = bloodPhase;
    if (this.scene.background instanceof THREE.Color) {
      this.tmpColorA.setHex(0x030812);
      this.tmpColorB.setHex(0x140204);
      this.scene.background.copy(this.tmpColorA).lerp(this.tmpColorB, bloodPhase);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.tmpColorA.setHex(0x040b18);
      this.tmpColorB.setHex(0x180205);
      this.scene.fog.color.copy(this.tmpColorA).lerp(this.tmpColorB, bloodPhase);
    }

    // Crossfade hardware alloys: Brushed Chrome/SEGA Cobalt Steel -> Dark Satin Bloody Crimson
    this.tmpColorA.setHex(0xd4e6f8);
    this.tmpColorB.setHex(0x42040a);
    this.capMat.color.copy(this.tmpColorA).lerp(this.tmpColorB, bloodPhase);
    this.capMat.metalness = THREE.MathUtils.lerp(0.94, 0.44, bloodPhase);
    this.capMat.roughness = THREE.MathUtils.lerp(0.08, 0.22, bloodPhase);
    this.capMat.envMapIntensity = THREE.MathUtils.lerp(1.68, 1.15, bloodPhase);
    this.tmpColorA.setHex(0xffffff);
    this.tmpColorB.setHex(0xffc6c8);
    this.capMat.specularColor.copy(this.tmpColorA).lerp(this.tmpColorB, bloodPhase);

    this.tmpColorA.setHex(0x4c82bd);
    this.tmpColorB.setHex(0x56060e);
    this.wallMat.color.copy(this.tmpColorA).lerp(this.tmpColorB, bloodPhase);
    this.wallMat.metalness = THREE.MathUtils.lerp(0.92, 0.56, bloodPhase);
    this.wallMat.roughness = THREE.MathUtils.lerp(0.11, 0.19, bloodPhase);
    this.wallMat.envMapIntensity = THREE.MathUtils.lerp(1.75, 1.25, bloodPhase);
    this.tmpColorA.setHex(0xe6f4ff);
    this.tmpColorB.setHex(0xffffff);
    this.wallMat.specularColor.copy(this.tmpColorA).lerp(this.tmpColorB, bloodPhase);

    // Lights crossfade
    this.tmpColorA.setHex(0x162b46);
    this.tmpColorB.setHex(0x280508);
    this.ambientLight.color.copy(this.tmpColorA).lerp(this.tmpColorB, bloodPhase);

    this.tmpColorA.setHex(0x66a4e8);
    this.tmpColorB.setHex(0xb00612);
    this.rimLeft.color.copy(this.tmpColorA).lerp(this.tmpColorB, bloodPhase);
    this.rimLeft.intensity = THREE.MathUtils.lerp(1.95, 1.75 + holdGlow * 0.85, bloodPhase);

    this.tmpColorA.setHex(0x7cb8ec);
    this.tmpColorB.setHex(0x96040c);
    this.rimRight.color.copy(this.tmpColorA).lerp(this.tmpColorB, bloodPhase);
    this.rimRight.intensity = THREE.MathUtils.lerp(1.85, 1.65 + holdGlow * 0.8, bloodPhase);

    // Magical stardust particles fade out smoothly once bud completes
    if (this.atomMat) {
      this.atomMat.uniforms.uTime.value = song.time;
      this.atomMat.uniforms.uGather.value = gather;
      this.atomMat.uniforms.uSolidify.value = solidify;
      this.atomMat.uniforms.uAlpha.value = smoothstep(0.0, 0.25, cyc) * (1.0 - smoothstep(3.1, 4.15, cyc));
      this.atomMat.uniforms.uMagicWarmth.value = 1.0 - bloodPhase;
    }
    if (this.atomPoints) {
      this.atomPoints.visible = solidify < 0.99 && cyc < 4.2;
    }

    // Central luminous bud core + multi-layered metallic gyro & GLSL optical rings cradle the bud/unfurl, then clear cleanly before hero spin
    const coreVis = (1.0 - smoothstep(3.15, 4.95, cyc)) * smoothstep(0.0, 0.25, cyc);
    const seedCoreVis = (1.0 - smoothstep(2.35, 3.75, cyc)) * smoothstep(0.0, 0.22, cyc);
    this.magicCoreGroup.visible = coreVis > 0.01;
    if (this.magicCoreGroup.visible) {
      const pulse = 0.88 + 0.18 * Math.sin(song.time * 4.4);
      const seedScale = (0.38 + 0.95 * smoothstep(0.0, 1.9, cyc)) * pulse;
      this.magicSeedMesh.visible = seedCoreVis > 0.01;
      this.magicSeedMesh.scale.setScalar(seedScale);
      (this.magicSeedMesh.material as THREE.MeshBasicMaterial).opacity = 0.92 * seedCoreVis;

      this.magicSeedHaloMesh.visible = seedCoreVis > 0.01;
      this.magicSeedHaloMesh.scale.setScalar(seedScale * 1.15);
      this.magicSeedHaloMat.uniforms.uTime.value = song.time;
      this.magicSeedHaloMat.uniforms.uOpacity.value = 0.92 * seedCoreVis;

      for (let i = 0; i < this.ringHardwareMats.length; i++) {
        this.ringHardwareMats[i].opacity = coreVis;
      }

      // Inner chamfered platinum + gold gyro ring + optical energy ribbon
      const innerOpen = 0.56 + 0.88 * smoothstep(0.15, 3.25, cyc);
      this.gyroInnerPivot.scale.setScalar(innerOpen);
      this.gyroInnerPivot.rotation.set(
        0.34 + Math.sin(song.time * 0.85) * 0.26,
        Math.cos(song.time * 0.65) * 0.28,
        song.time * 0.52,
      );
      this.energyWaveInnerMat.uniforms.uTime.value = song.time;
      this.energyWaveInnerMat.uniforms.uOpacity.value = 0.90 * coreVis;

      // Outer anodized SEGA cobalt-steel gimbal + silver wire + counter-rotating aura ribbon
      const outerOpen = 0.48 + 0.98 * smoothstep(0.35, 3.75, cyc);
      this.gyroOuterPivot.scale.setScalar(outerOpen);
      this.gyroOuterPivot.rotation.set(
        -0.42 + Math.cos(song.time * 0.72) * 0.24,
        -Math.sin(song.time * 0.54) * 0.26,
        -song.time * 0.36,
      );
      this.energyWaveOuterMat.uniforms.uTime.value = song.time;
      this.energyWaveOuterMat.uniforms.uOpacity.value = 0.82 * coreVis;

      // Astrolabe degree dial & 6 orbiting specular beads
      const astroScale = 0.52 + 0.88 * smoothstep(0.45, 3.9, cyc);
      this.astrolabePivot.scale.setScalar(astroScale);
      this.astrolabePivot.rotation.set(0.22 * Math.sin(song.time * 0.6), -0.18 * Math.cos(song.time * 0.5), song.time * 0.24);
      if (this.orbitBeadsInst) {
        (this.orbitBeadsInst.material as THREE.MeshBasicMaterial).opacity = 0.92 * coreVis;
        for (let i = 0; i < 6; i++) {
          const theta = song.time * 1.45 + (i / 6) * Math.PI * 2;
          const r = 1.41 + 0.04 * Math.sin(song.time * 3.0 + i * 1.3);
          this.tmpBeadDummy.position.set(Math.cos(theta) * r, Math.sin(theta) * r, 0.025);
          const bs = 0.78 + 0.45 * Math.sin(song.time * 5.2 + i * 1.7);
          this.tmpBeadDummy.scale.setScalar(bs);
          this.tmpBeadDummy.updateMatrix();
          this.orbitBeadsInst.setMatrixAt(i, this.tmpBeadDummy.matrix);
        }
        this.orbitBeadsInst.instanceMatrix.needsUpdate = true;
      }

      // Blooming iris shockwave expanding radially as EMPIRE buds open (1.15 .. 4.7s)
      const shockU = smoothstep(1.1, 4.65, cyc);
      const shockEnv = Math.sin(shockU * Math.PI) * coreVis;
      this.bloomShockMesh.visible = shockEnv > 0.01;
      this.bloomShockMesh.scale.setScalar(0.55 + 0.72 * shockU);
      this.bloomShockMesh.rotation.set(0.14, -0.12, -song.time * 0.45);
      this.bloomShockMat.uniforms.uTime.value = song.time;
      this.bloomShockMat.uniforms.uOpacity.value = 0.78 * shockEnv;
    }

    // Rigid/unfurling EMPIRE 3D model scale & visibility (non-empty Box3 from t=0 for geometry health!)
    if (this.logoModelGroup) {
      this.logoModelGroup.visible = true;
      const budScale = THREE.MathUtils.lerp(0.30, 1.0, smoothstep(1.15, 4.35, cyc)) + budOvershoot;
      this.logoModelGroup.scale.setScalar(this.logoTargetScale * Math.max(0.28, budScale));

      const solidAlpha = smoothstep(0.75, 1.85, cyc);
      const isFading = solidAlpha < 0.995;
      for (const m of [this.capMat, this.wallMat]) {
        if (m.transparent !== isFading || Math.abs(m.opacity - solidAlpha) > 0.005) {
          m.transparent = isFading;
          m.opacity = solidAlpha;
          m.needsUpdate = true;
        }
      }
    }

    // Exaggerated 80s SEGA / Panasonic / Game Boy Advance 4-point optical starburst glints
    const glintWindow = smoothstep(3.3, 4.5, cyc) * (1.0 - smoothstep(10.1, 10.95, cyc));
    for (let i = 0; i < this.shineGlintSprites.length; i++) {
      const g = this.shineGlintSprites[i];
      const mat = g.sprite.material as THREE.SpriteMaterial;
      if (glintWindow <= 0.01) {
        g.sprite.visible = false;
        mat.opacity = 0;
        continue;
      }
      g.sprite.visible = true;
      // Trigger strong burst both when sweeping specular passes and on steady rhythmic GBA twinkle
      const sweepHit = Math.exp(-Math.pow((g.sweepCoord - shineSweep) * 1.35, 2.0));
      const twinkle = 0.45 + 0.55 * Math.max(0, Math.sin(song.time * 4.4 + g.phaseOffset * Math.PI * 2));
      const amp = clamp01(glintWindow * (0.28 + sweepHit * 0.95) * (0.55 + 0.45 * twinkle));
      mat.opacity = amp;
      mat.rotation = song.time * 0.65 + g.phaseOffset * Math.PI;
      const sc = g.baseScale * (0.45 + 0.95 * amp);
      g.sprite.scale.set(sc, sc, 1);
    }

    // Physical blood droplets saved ONLY for the end (10.75 .. 13.75s)
    this.dripDropsGroup.visible = dripPresence > 0.02 && bloodPhase > 0.35;
    if (this.dripDropsGroup.visible) {
      for (let i = 0; i < this.dripDropStates.length; i++) {
        const d = this.dripDropStates[i];
        const cycleU = (((cyc - 10.75) * d.speed + d.phase) % 1.0 + 1.0) % 1.0;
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

    // Heroic 360° vertical showcase rotation during retro SEGA/GBA shine act (4.8 .. 9.8s)
    const rotU = smoothstep(4.8, 9.8, cyc);
    const rotY = rotU * Math.PI * 2.0;
    const rotX = Math.sin(rotU * Math.PI * 2.0) * 0.042;
    const bobY = Math.sin(song.time * 0.95) * 0.028;

    this.logoPivot.rotation.set(rotX, rotY, 0);
    this.logoPivot.position.set(0, bobY, 0);
    this.glintPivot.rotation.set(rotX, rotY, 0);
    this.glintPivot.position.set(0, bobY, 0);
    this.atomPivot.rotation.set(rotX, rotY, 0);
    this.atomPivot.position.set(0, bobY, 0);

    // Sweeping white / champagne studio strip lights for hyper-metallic 80s commercial look
    if (this.keyStripLight) {
      this.keyStripLight.intensity = THREE.MathUtils.lerp(2.95, 2.45, bloodPhase);
      this.keyStripLight.position.set(
        -5.8 + Math.sin(song.time * 1.35) * 3.1,
        4.8 + Math.cos(song.time * 0.85) * 1.05,
        4.8,
      );
    }
    if (this.kickerLight) {
      this.kickerLight.intensity = THREE.MathUtils.lerp(1.95, 1.55, bloodPhase);
      this.kickerLight.position.set(
        5.8 + Math.cos(song.time * 1.05) * 2.2,
        -2.2,
        4.0,
      );
    }

    if (this.camRef) {
      const dollyZ = THREE.MathUtils.lerp(9.75, 8.2, smoothstep(0.0, 12.6, cyc));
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
      exposure: THREE.MathUtils.lerp(1.18, 1.12, bloodPhase),
      starburstBoost: 0.75 * retroShowcase,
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
