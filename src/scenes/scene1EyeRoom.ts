import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import { createEyelidSkinTextures } from '../engine/proceduralTextures';

/**
 * Scene 1 — THE EYE ROOM.
 *
 * A crowded living wall of bulging eyes with creased matte skin lids,
 * textured organic sclera and irises (no black blobs, no eyelashes, no
 * specular catchlight reflections). Some eyes track slowly while others hold a
 * fixed unblinking stare, with subtle organic blinks across the grid.
 */

type EyeKind = 'almond' | 'slit' | 'round' | 'tall' | 'asymmetric' | 'tilted';

interface EyeSpec {
  kind: EyeKind;
  radiusX: number; // ellipsoid radii; the unit sphere and caps are scaled to these
  radiusY: number;
  radiusZ: number; // how far the dome bulges out of the wall
  tilt: number; // radians, whole eye canted in the wall
  upperOpen: number; // radians the upper cap rotates back from shut to open
  lowerOpen: number; // radians the lower cap rotates back; always the smaller travel
  gazeYaw: number; // resting gaze offset, so no two eyes sit quite straight
  gazePitch: number;
}

interface EyeUnit {
  group: THREE.Group;
  eyeball: THREE.Mesh;
  upperLid: THREE.Mesh;
  lowerLid: THREE.Mesh;
  spec: EyeSpec;
  basePos: THREE.Vector3;
  phaseOffset: number;
  barBlinkAmt: number;
  isCenterEye: boolean;
  staresFixed: boolean;
}

function hash01(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** Small deterministic RNG so every texture is different but stable. */
function makeRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ---------------------------------------------------------------------------
// Eye shapes — one ellipsoid and one pair of lid travels per kind. The
// opening an eye shows comes from how far its caps rotate back, so a slit
// is a flattened dome whose lids barely part and a round is a ball whose
// lids roll almost out of sight.
// ---------------------------------------------------------------------------

const KIND_BASE: Record<EyeKind, Omit<EyeSpec, 'kind' | 'gazeYaw' | 'gazePitch'>> = {
  // Wide open domes with barely-visible retracted lids
  almond: { radiusX: 0.8, radiusY: 0.52, radiusZ: 0.5, tilt: 0.03, upperOpen: 1.48, lowerOpen: 0.78 },
  slit: { radiusX: 0.82, radiusY: 0.42, radiusZ: 0.44, tilt: -0.04, upperOpen: 1.24, lowerOpen: 0.58 },
  round: { radiusX: 0.62, radiusY: 0.62, radiusZ: 0.58, tilt: 0, upperOpen: 1.62, lowerOpen: 0.88 },
  tall: { radiusX: 0.56, radiusY: 0.7, radiusZ: 0.54, tilt: 0.05, upperOpen: 1.54, lowerOpen: 0.84 },
  asymmetric: { radiusX: 0.76, radiusY: 0.56, radiusZ: 0.5, tilt: -0.13, upperOpen: 1.46, lowerOpen: 0.72 },
  tilted: { radiusX: 0.78, radiusY: 0.5, radiusZ: 0.48, tilt: 0.28, upperOpen: 1.44, lowerOpen: 0.74 },
};

/** Jitter a kind per eye so no two domes, tilts or openings match. */
function specFor(kind: EyeKind, idx: number): EyeSpec {
  const b = KIND_BASE[kind];
  const s = 0.9 + hash01(idx * 13 + 5) * 0.16; // 0.90 .. 1.06 overall size
  const j = (n: number, amt: number) => (hash01(idx * 29 + n) - 0.5) * 2 * amt;
  const mirror = hash01(idx * 7 + 3) > 0.5 ? 1 : -1;
  return {
    kind,
    radiusX: b.radiusX * s * (1 + j(1, 0.05)),
    radiusY: b.radiusY * s * (1 + j(2, 0.07)),
    radiusZ: b.radiusZ * s * (1 + j(3, 0.08)),
    tilt: b.tilt * mirror + j(7, kind === 'tilted' ? 0.06 : 0.05),
    upperOpen: b.upperOpen + j(4, 0.07),
    lowerOpen: b.lowerOpen + j(5, 0.05),
    gazeYaw: j(10, 0.07),
    gazePitch: j(11, 0.05),
  };
}

// ---------------------------------------------------------------------------
// Eyeball texture, painted flat-on and planar-mapped onto the front of
// the sphere: a dim grey ring of white, an oversized black iris taking
// up most of the dome, a black pupil taking up most of that. Nothing
// bright is painted in — the catchlights are the lights on the clearcoat.
// ---------------------------------------------------------------------------

function createOrganicEyeTexture(seed: number, maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeRand(seed);
  const c = size / 2;
  const R = size * 0.48;

  // Rim blends gently into shadowed orbital skin (never harsh pitch-black void)
  ctx.fillStyle = '#1b1d24';
  ctx.fillRect(0, 0, size, size);

  // Readable warm-grey matte sclera with organic edge shading (no black blobs)
  const sclera = ctx.createRadialGradient(c, c, R * 0.25, c, c, R);
  sclera.addColorStop(0, '#a6abb4');
  sclera.addColorStop(0.62, '#8b909a');
  sclera.addColorStop(0.82, '#626772');
  sclera.addColorStop(0.95, '#363a44');
  sclera.addColorStop(1, '#1b1d24');
  ctx.fillStyle = sclera;
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.clip();

  // Subtle sclera capillaries & depth shading
  for (let i = 0; i < 65; i++) {
    const a = rand() * Math.PI * 2;
    const r = R * (0.58 + rand() * 0.4);
    const x = c + Math.cos(a) * r;
    const y = c + Math.sin(a) * r;
    const rad = 10 + rand() * 36;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(38,32,42,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let v = 0; v < 42; v++) {
    let ang = rand() * Math.PI * 2;
    let r = R * (0.94 + rand() * 0.05);
    ctx.strokeStyle = `rgba(${132 + Math.floor(rand() * 35)},${54 + Math.floor(rand() * 20)},${68 + Math.floor(rand() * 18)},${0.32 + rand() * 0.26})`;
    ctx.lineWidth = 0.7 + rand() * 1.3;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(ang) * r, c + Math.sin(ang) * r);
    const steps = 6 + Math.floor(rand() * 6);
    for (let sIdx = 0; sIdx < steps; sIdx++) {
      r -= R * (0.024 + rand() * 0.032);
      ang += (rand() - 0.5) * 0.16;
      ctx.lineTo(c + Math.cos(ang) * r, c + Math.sin(ang) * r);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Detailed textured iris (muted amber-hazel, slate-violet, or mossy indigo — distinct from pupil!)
  const irisPalettes = [
    { base: '#342c24', mid: '#6e543a', rim: '#1d1917' },
    { base: '#2b2842', mid: '#5d5284', rim: '#191728' },
    { base: '#2a3834', mid: '#567569', rim: '#18211f' },
  ];
  const pal = irisPalettes[Math.abs(seed) % irisPalettes.length];
  const irisR = R * 0.56;
  const irisGrad = ctx.createRadialGradient(c, c, R * 0.22, c, c, irisR);
  irisGrad.addColorStop(0, pal.mid);
  irisGrad.addColorStop(0.75, pal.base);
  irisGrad.addColorStop(1, pal.rim);
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(c, c, irisR, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 420; i++) {
    const theta = (i / 420) * Math.PI * 2 + (rand() - 0.5) * 0.03;
    const inner = R * (0.24 + rand() * 0.05);
    const outer = irisR * (0.88 + rand() * 0.1);
    const bright = rand() > 0.42;
    ctx.strokeStyle = bright
      ? `rgba(176,162,148,${0.14 + rand() * 0.2})`
      : `rgba(22,20,26,${0.25 + rand() * 0.3})`;
    ctx.lineWidth = 0.7 + rand() * 1.4;
    const wobble = (rand() - 0.5) * 0.07;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(theta) * inner, c + Math.sin(theta) * inner);
    ctx.quadraticCurveTo(
      c + Math.cos(theta + wobble) * (inner + outer) * 0.5,
      c + Math.sin(theta + wobble) * (inner + outer) * 0.5,
      c + Math.cos(theta) * outer,
      c + Math.sin(theta) * outer,
    );
    ctx.stroke();
  }

  // Limbus edge & deep pupil (distinct inner circle, never swallowing the whole dome)
  ctx.strokeStyle = 'rgba(20,20,26,0.75)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(c, c, irisR * 0.98, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#09090d';
  ctx.beginPath();
  ctx.arc(c, c, R * 0.25, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

// ---------------------------------------------------------------------------
// Geometry. One unit sphere and two unit caps, shared by all twenty eyes
// and scaled per eye into its ellipsoid — scaling a rotated sphere or
// cap keeps it on the same ellipsoid, so tracking and blinking never
// change an eye's silhouette or lift a lid off its surface.
// ---------------------------------------------------------------------------

/** Unit eyeball, texture planar-mapped onto the front (+Z) of the sphere. */
function buildEyeballGeometry(): THREE.SphereGeometry {
  const geo = new THREE.SphereGeometry(1, 36, 24);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) > -0.12) {
      uv.setXY(i, 0.5 + pos.getX(i) * 0.48, 0.5 + pos.getY(i) * 0.48);
    } else {
      // Hidden back of the ball: the texture's rim colour.
      uv.setXY(i, 0.015, 0.015);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * One bare lid: a spherical cap a hair proud of the eyeball, authored in
 * its SHUT position. Its seam is a curve on the sphere — low across the
 * front, rising to the corners — and the cap runs from that seam over
 * the pole and past the silhouette on both sides, so its only visible
 * edge is the seam itself. Opening is a rotation about the eyeball's
 * centre: the front of the seam rolls up (or down) while the corners,
 * sitting near the rotation axis, stay pinned at the eye's corners,
 * which is what makes the opening an almond instead of a slot. The
 * upper seam shuts below the lower seam everywhere, so a closed eye has
 * no gap at the corners, and the upper cap sits slightly prouder so the
 * overlap never z-fights.
 */
function buildLidCapGeometry(side: 1 | -1): THREE.BufferGeometry {
  const upper = side > 0;
  const radius = upper ? 1.035 : 1.022;
  const seamCenter = upper ? -0.38 : -0.26; // seam latitude (rad) at the front, shut
  const seamCorner = upper ? -0.05 : 0.02; // seam latitude at the corners, shut
  const pole = (side * Math.PI) / 2;
  const nx = 44;
  const ny = 12;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  for (let j = 0; j <= ny; j++) {
    const v = j / ny; // 0 = seam, 1 = pole
    for (let i = 0; i <= nx; i++) {
      const u = (i / nx) * 2 - 1;
      const lambda = u * 1.92; // longitude, past the silhouette on both sides
      const seam =
        seamCorner +
        (seamCenter - seamCorner) * Math.pow(Math.max(0, Math.cos((u * Math.PI) / 2)), 0.9);
      const lat = THREE.MathUtils.lerp(seam, pole, v);
      const cosLat = Math.cos(lat);
      const nxv = cosLat * Math.sin(lambda);
      const nyv = Math.sin(lat);
      const nzv = cosLat * Math.cos(lambda);
      positions.push(nxv * radius, nyv * radius, nzv * radius);
      normals.push(nxv, nyv, nzv); // exact sphere normals, pole included
      uvs.push(i / nx, v);
    }
  }

  const idx: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const cc = a + nx + 1;
      const d = cc + 1;
      // The lower cap runs seam-to-bottom-pole, so its winding flips.
      if (upper) idx.push(a, b, d, a, d, cc);
      else idx.push(a, d, b, a, cc, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

// Crowded 5x7 organic eye wall (no big empty gaps between domes).
const WALL_PATTERN: EyeKind[][] = [
  ['round', 'slit', 'almond', 'tall', 'asymmetric', 'round', 'tilted'],
  ['tilted', 'tall', 'asymmetric', 'slit', 'round', 'almond', 'tall'],
  ['asymmetric', 'round', 'almond', 'tall', 'tilted', 'slit', 'round'],
  ['slit', 'almond', 'tall', 'slit', 'almond', 'asymmetric', 'tilted'],
  ['round', 'tilted', 'asymmetric', 'round', 'tall', 'slit', 'almond'],
];

// ---------------------------------------------------------------------------
// Camera — this scene drives its own in both modes (cameraOverride, like
// scene14), because he only idles and the camera has to carry the scene.
// Constant smooth dollies in and out, lateral tracks across the wall,
// front-hemisphere arcs around the still man, low-to-high reveals, push-ins
// on individual domes and pullbacks to the full wall, with a big low arc
// through 1:18. Coverage stays in front of him (front / three-quarter, the
// old director 190-degree orbit is gone) so the idle never reads as him
// turning, and every path clears the man (z 1.25), the columns
// (x +/-3.65, z 3.85) and the domes. Eye targets are the real wall
// coordinates: left tall (-2.10, 2.56), centre (0, 2.85), high almond
// (2.13, 4.16), low tall (2.27, 0.94), high round (-2.03, 4.14).
// ---------------------------------------------------------------------------

type V3 = [number, number, number];
interface EyeShot { t0: number; t1: number; posA: V3; posB: V3; lookA: V3; lookB: V3; mmA: number; mmB: number }

const EYE_SHOTS: EyeShot[] = [
  // Slow, dark, hypnotic corridor glides showing the big back eye wall + outward-slanting bigger side eyes + Lotty
  { t0: 0, t1: 12, posA: [0, 1.35, 7.6], posB: [-0.9, 1.55, 6.2], lookA: [0, 1.9, -1.2], lookB: [0, 1.85, -1.0], mmA: 24, mmB: 27 },
  { t0: 12, t1: 25, posA: [-1.8, 1.65, 5.8], posB: [1.8, 1.7, 5.6], lookA: [0, 1.85, -1.0], lookB: [0, 1.85, -1.0], mmA: 26, mmB: 28 },
  { t0: 25, t1: 38, posA: [1.6, 1.9, 5.4], posB: [-1.4, 1.45, 4.4], lookA: [0, 1.75, -0.4], lookB: [0, 1.65, 0.2], mmA: 28, mmB: 34 },
  { t0: 38, t1: 52, posA: [-1.3, 1.35, 4.4], posB: [0.85, 1.85, 3.8], lookA: [0, 1.55, 0.6], lookB: [0, 1.65, 0.4], mmA: 34, mmB: 38 },
  { t0: 52, t1: 65, posA: [1.1, 1.95, 4.0], posB: [-1.2, 1.75, 6.8], lookA: [0, 2.0, -1.2], lookB: [0, 2.05, -1.2], mmA: 30, mmB: 24 },
  { t0: 65, t1: 79, posA: [-2.1, 1.25, 6.6], posB: [2.0, 2.05, 5.4], lookA: [0, 1.95, -0.9], lookB: [0, 1.95, -0.9], mmA: 24, mmB: 30 },
  { t0: 79, t1: 93, posA: [2.0, 2.1, 5.4], posB: [-1.9, 1.6, 6.8], lookA: [0, 2.0, -1.1], lookB: [0, 2.0, -1.1], mmA: 28, mmB: 24 },
  { t0: 93, t1: 108, posA: [-1.5, 1.5, 6.4], posB: [1.4, 1.55, 4.6], lookA: [0, 1.65, 0.3], lookB: [0, 1.65, 0.3], mmA: 28, mmB: 36 },
  { t0: 108, t1: 124, posA: [1.4, 1.55, 4.6], posB: [-1.1, 2.15, 6.4], lookA: [0, 1.95, -1.0], lookB: [0, 2.0, -1.0], mmA: 34, mmB: 25 },
  { t0: 124, t1: 142, posA: [-1.1, 2.15, 6.4], posB: [1.3, 1.35, 5.8], lookA: [0, 1.95, -1.0], lookB: [0, 1.85, -0.8], mmA: 25, mmB: 28 },
  { t0: 142, t1: 162, posA: [1.3, 1.35, 5.8], posB: [-1.6, 1.75, 4.8], lookA: [0, 1.7, 0.2], lookB: [0, 1.75, -0.4], mmA: 28, mmB: 34 },
  { t0: 162, t1: 182, posA: [-1.6, 1.75, 4.8], posB: [1.5, 1.9, 6.6], lookA: [0, 1.9, -1.0], lookB: [0, 1.95, -1.2], mmA: 32, mmB: 24 },
  { t0: 182, t1: 204, posA: [1.5, 1.9, 6.6], posB: [-1.1, 1.45, 5.2], lookA: [0, 1.9, -1.0], lookB: [0, 1.8, -0.6], mmA: 24, mmB: 32 },
  { t0: 204, t1: 228, posA: [-1.1, 1.45, 5.2], posB: [0, 1.6, 7.2], lookA: [0, 1.8, -0.8], lookB: [0, 2.0, -1.3], mmA: 32, mmB: 24 },
];

// One-take: slow continuous dark sweep through the slanted eye corridor
const EYE_ONE_TAKE: { t: number; pos: V3; look: V3; mm: number }[] = [
  { t: 0, pos: [0, 1.35, 7.6], look: [0, 1.9, -1.2], mm: 24 },
  { t: 18, pos: [-1.9, 1.65, 6.0], look: [0, 1.85, -1.0], mm: 26 },
  { t: 36, pos: [1.7, 1.8, 5.4], look: [0, 1.75, -0.4], mm: 29 },
  { t: 54, pos: [-1.2, 1.45, 4.2], look: [0, 1.6, 0.5], mm: 36 },
  { t: 74, pos: [1.9, 1.95, 5.8], look: [0, 1.95, -1.0], mm: 26 },
  { t: 96, pos: [-1.8, 1.7, 6.4], look: [0, 1.95, -1.0], mm: 26 },
  { t: 120, pos: [1.3, 1.4, 4.6], look: [0, 1.65, 0.3], mm: 34 },
  { t: 146, pos: [-1.3, 2.1, 6.4], look: [0, 1.95, -1.0], mm: 25 },
  { t: 174, pos: [1.5, 1.8, 6.2], look: [0, 1.9, -1.0], mm: 27 },
  { t: 202, pos: [-1.0, 1.45, 5.2], look: [0, 1.8, -0.7], mm: 31 },
  { t: 228, pos: [0, 1.6, 7.2], look: [0, 2.0, -1.3], mm: 24 },
];

/** Smooth continuous slow travel. */
function travel(u: number): number {
  const c = clamp01(u);
  return c * c * (3 - 2 * c);
}

export class EyeRoomSimulation implements RoomSimulation {
  public readonly id = 1;
  public blurAmount = 0;

  private camera!: THREE.PerspectiveCamera;
  private eyes: EyeUnit[] = [];
  private man!: ManActor;
  private heroSpot!: THREE.SpotLight;
  private eyeGrazeLight!: THREE.DirectionalLight;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  private readonly _camPos = new THREE.Vector3();
  private readonly _lookTarget = new THREE.Vector3();

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.FogExp2(0x000000, 0.045);

    // Extremely faint ambient/graze so textured eyeballs barely catch light out of pure pitch blackness
    const hemi = new THREE.HemisphereLight(0x3a324d, 0x000000, 0.14);
    scene.add(hemi);

    this.eyeGrazeLight = new THREE.DirectionalLight(0xc8bedc, 0.24);
    this.eyeGrazeLight.position.set(0.5, 3.8, 4.5);
    scene.add(this.eyeGrazeLight);

    // Dedicated tight hero spotlight illuminating ONLY Lotty in the pitch-black abyss
    this.heroSpot = new THREE.SpotLight(0xf6f0ea, 4.8, 5.2, 0.34, 0.78, 1.8);
    this.heroSpot.position.set(0.55, 3.65, 2.75);
    this.heroSpot.target.position.set(0, 1.05, 1.25);
    scene.add(this.heroSpot);
    scene.add(this.heroSpot.target);

    // Pure pitch-black abyss surfaces (ZERO visible separation between wall, floor, and ceiling)
    const voidMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const wallGeo = new THREE.PlaneGeometry(34, 18);
    const backWall = new THREE.Mesh(wallGeo, voidMat);
    backWall.position.set(0, 3.2, -1.85);
    scene.add(backWall);

    const floorGeo = new THREE.PlaneGeometry(34, 28);
    const floor = new THREE.Mesh(floorGeo, voidMat);
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const ceiling = new THREE.Mesh(floorGeo, voidMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 8.0, 2.5);
    scene.add(ceiling);

    // Left and right pitch-black slanting walls flaring outward toward camera (+Z)
    const sideGeo = new THREE.PlaneGeometry(18, 14);
    const sideSkew = 0.29; // flares outward from +-5.1 at z=-1.75 to +-7.9 at z=+7.5
    const leftWall = new THREE.Mesh(sideGeo, voidMat);
    leftWall.rotation.y = Math.PI / 2 - sideSkew;
    leftWall.position.set(-6.5, 3.2, 2.8);
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideGeo, voidMat);
    rightWall.rotation.y = -Math.PI / 2 + sideSkew;
    rightWall.position.set(6.5, 3.2, 2.8);
    scene.add(rightWall);

    this.disposables.push(voidMat, wallGeo, sideGeo, floorGeo);

    // --- Eyes ONLY: crisp organic sclera & iris textures, barely lit, barely eyelids ---
    const eyeMats: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 3; i++) {
      const tex = createOrganicEyeTexture(4001 + i * 7919, this.maxAniso);
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.0,
        emissiveMap: tex,
        emissive: new THREE.Color(0x20242a),
        emissiveIntensity: 0.24,
      });
      eyeMats.push(mat);
      this.disposables.push(tex, mat);
    }

    // Minimal pitch-dark rim eyelids so lids stay barely perceptible against the abyss
    const lidTex = createEyelidSkinTextures(this.maxAniso);
    this.disposables.push(lidTex.map, lidTex.bumpMap, lidTex.roughnessMap);
    const lidMat = new THREE.MeshStandardMaterial({
      color: 0x09080c,
      map: lidTex.map,
      bumpMap: lidTex.bumpMap,
      bumpScale: 0.01,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.0,
      side: THREE.DoubleSide,
    });
    const eyeballGeo = buildEyeballGeometry();
    const upperLidGeo = buildLidCapGeometry(1);
    const lowerLidGeo = buildLidCapGeometry(-1);
    this.disposables.push(lidMat, eyeballGeo, upperLidGeo, lowerLidGeo);

    const spawnEye = (
      x: number,
      y: number,
      z: number,
      spec: EyeSpec,
      idx: number,
      isCenterEye: boolean,
      wallYaw: number,
      sizeScale: number,
    ) => {
      const scaledSpec: EyeSpec = {
        ...spec,
        radiusX: spec.radiusX * sizeScale,
        radiusY: spec.radiusY * sizeScale,
        radiusZ: spec.radiusZ * sizeScale,
      };
      const group = new THREE.Group();
      group.position.set(x, y, z);
      group.rotation.order = 'YXZ';
      group.rotation.y = wallYaw;
      group.rotation.z = scaledSpec.tilt;
      group.scale.set(scaledSpec.radiusX, scaledSpec.radiusY, scaledSpec.radiusZ);

      const eyeball = new THREE.Mesh(eyeballGeo, eyeMats[idx % eyeMats.length]);
      group.add(eyeball);

      const upperLid = new THREE.Mesh(upperLidGeo, lidMat);
      group.add(upperLid);

      const lowerLid = new THREE.Mesh(lowerLidGeo, lidMat);
      group.add(lowerLid);

      scene.add(group);
      this.eyes.push({
        group,
        eyeball,
        upperLid,
        lowerLid,
        spec: scaledSpec,
        basePos: new THREE.Vector3(x, y, z),
        phaseOffset: hash01(idx * 7 + 1) * Math.PI * 2,
        barBlinkAmt: hash01(idx * 11 + 4) > 0.5 ? 0.16 + hash01(idx * 17) * 0.2 : 0,
        isCenterEye,
        staresFixed: !isCenterEye && hash01(idx * 23 + 9) > 0.62,
      });
    };

    // 1. Big back eye wall behind Lotty (5 rows x 7 columns)
    const cols = 7;
    const spacingX = 1.48;
    const rowY = [0.65, 1.88, 3.1, 4.32, 5.52];
    const rowOffsetX = [0.14, -0.1, 0.08, -0.12, 0.06];

    for (let r = 0; r < WALL_PATTERN.length; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const isCenterEye = r === 2 && c === 3;
        const spec: EyeSpec = isCenterEye
          ? {
              kind: 'tall', radiusX: 0.66, radiusY: 0.72, radiusZ: 0.62,
              tilt: 0.02, upperOpen: 1.56, lowerOpen: 0.86, gazeYaw: 0, gazePitch: 0,
            }
          : specFor(WALL_PATTERN[r][c], idx);

        const x = isCenterEye
          ? 0
          : (c - (cols - 1) / 2) * spacingX + rowOffsetX[r] + (hash01(idx + 3) - 0.5) * 0.12;
        const y = isCenterEye ? 2.85 : rowY[r] + (hash01(idx + 17) - 0.5) * 0.1;
        spawnEye(x, y, -1.78, spec, idx, isCenterEye, 0, 1.0);
      }
    }

    // 2. Left & Right slanting walls flaring out toward camera — eyes everywhere,
    // scaling progressively from big at the back to BIGGER coming toward us!
    const sideColsZ = [-0.65, 0.65, 2.05, 3.55, 5.15];
    const sideRowsY = [0.75, 2.05, 3.4, 4.85];
    let sideIdx = 100;
    for (const side of [-1, 1]) {
      const wallYaw = side < 0 ? Math.PI / 2 - sideSkew : -Math.PI / 2 + sideSkew;
      for (let c = 0; c < sideColsZ.length; c++) {
        const z = sideColsZ[c];
        // u goes 0 (back) -> 1 (closest to camera), scaling eyes 1.08 -> 2.18!
        const u = (z + 1.75) / 7.5;
        const wallX = side * (5.0 + u * 2.8);
        const scaleGrow = THREE.MathUtils.lerp(1.06, 2.18, clamp01(u));
        for (let r = 0; r < sideRowsY.length; r++) {
          sideIdx++;
          const kind = WALL_PATTERN[(r + c) % WALL_PATTERN.length][(c + r * 2) % 7];
          const spec = specFor(kind, sideIdx);
          const y = sideRowsY[r] * THREE.MathUtils.lerp(0.95, 1.15, clamp01(u)) + (hash01(sideIdx + 5) - 0.5) * 0.18;
          spawnEye(wallX, y, z, spec, sideIdx, false, wallYaw, scaleGrow);
        }
      }
    }

    // Man illuminated cleanly in pitch blackness facing 3/4 toward camera
    this.man = new ManActor(assets, this.maxAniso);
    this.man.root.position.set(0, 0, 1.25);
    this.man.root.rotation.y = 0.22;
    scene.add(this.man.root);

    camera.position.set(0, 1.35, 7.6);
    camera.lookAt(0, 1.9, -1.2);
  }

  onAssetsChanged(_assets: AssetStore): void {
    this.man.rebuildVisual(this.maxAniso);
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // 1. Scene-driven camera in both modes (see EYE_SHOTS / EYE_ONE_TAKE):
    //    he idles, so the camera is always travelling — dollies, tracks,
    //    front arcs, cranes, dome push-ins, pullbacks — plus a little
    //    handheld life. Readable, never blurry or spinning.
    let mm: number;
    if (cameraMode === 'one-take') {
      let a = EYE_ONE_TAKE[0];
      let b = EYE_ONE_TAKE[EYE_ONE_TAKE.length - 1];
      for (let i = 0; i < EYE_ONE_TAKE.length - 1; i++) {
        if (t >= EYE_ONE_TAKE[i].t && t <= EYE_ONE_TAKE[i + 1].t) {
          a = EYE_ONE_TAKE[i];
          b = EYE_ONE_TAKE[i + 1];
          break;
        }
      }
      const e = travel((t - a.t) / Math.max(0.001, b.t - a.t));
      this._camPos.set(
        THREE.MathUtils.lerp(a.pos[0], b.pos[0], e),
        THREE.MathUtils.lerp(a.pos[1], b.pos[1], e),
        THREE.MathUtils.lerp(a.pos[2], b.pos[2], e),
      );
      this._lookTarget.set(
        THREE.MathUtils.lerp(a.look[0], b.look[0], e),
        THREE.MathUtils.lerp(a.look[1], b.look[1], e),
        THREE.MathUtils.lerp(a.look[2], b.look[2], e),
      );
      mm = THREE.MathUtils.lerp(a.mm, b.mm, e);
    } else {
      const s2 = EYE_SHOTS.find((x) => t >= x.t0 && t < x.t1) ?? EYE_SHOTS[EYE_SHOTS.length - 1];
      const e = travel((t - s2.t0) / (s2.t1 - s2.t0));
      this._camPos.set(
        THREE.MathUtils.lerp(s2.posA[0], s2.posB[0], e),
        THREE.MathUtils.lerp(s2.posA[1], s2.posB[1], e),
        THREE.MathUtils.lerp(s2.posA[2], s2.posB[2], e),
      );
      this._lookTarget.set(
        THREE.MathUtils.lerp(s2.lookA[0], s2.lookB[0], e),
        THREE.MathUtils.lerp(s2.lookA[1], s2.lookB[1], e),
        THREE.MathUtils.lerp(s2.lookA[2], s2.lookB[2], e),
      );
      mm = THREE.MathUtils.lerp(s2.mmA, s2.mmB, e);
    }
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._lookTarget);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // 2. Sharp, always.
    this.blurAmount = 0;

    // 3. Faint grazing light on eyes, Lotty crisp in isolated spotlight
    this.eyeGrazeLight.intensity = 0.22 * (1 - song.valleyFactor * 0.25);
    this.heroSpot.intensity = 4.6 + song.climaxFactor * 0.65;

    const activeCamPos = this.camera.position;

    // 5. Eyes learning the beat, every one wide open and locked on the
    //    camera at 1:18, valley patch closing, final centre reopen.
    const learnProgress = smoothstep(8, 72, t);
    const climaxLock = song.climaxFactor;
    const surgeLock = song.surgeFactor * 0.7;
    const syncStrength = clamp01(
      Math.max(climaxLock, surgeLock, learnProgress * 0.45 * (1 - smoothstep(82.5, 110, t))),
    );

    const outroClose = smoothstep(218, 222.95, t);
    const centerSilenceReopen = smoothstep(224.0, 225.2, t);

    for (const eye of this.eyes) {
      let openness = 1;
      if (song.isSilence) {
        openness = eye.isCenterEye ? centerSilenceReopen : 0;
      } else if (eye.isCenterEye) {
        openness = 1 - outroClose * 0.98;
      } else {
        // Subtle, slow breathing & occasional unhurried blinks (some open/shut gently, not fast)
        const asyncWave = Math.sin(t * 0.42 + eye.phaseOffset) * 0.5 + 0.5;
        const slowBlinkCycle = Math.max(0, Math.sin(t * 0.52 + eye.phaseOffset * 1.7));
        const subtleBlink = Math.pow(slowBlinkCycle, 22) * 0.85;
        const asyncOpen = clamp01(0.72 + asyncWave * 0.24 - subtleBlink);
        const valleyPatch =
          song.valleyFactor * (0.28 + 0.45 * clamp01(Math.sin(t * 0.26 + eye.phaseOffset)));
        const beatOpen = clamp01(0.88 + song.beatPulse * 0.08);
        openness = THREE.MathUtils.lerp(asyncOpen, beatOpen, syncStrength) * (1 - valleyPatch);
        openness *= 1 - song.downbeatPulse * eye.barBlinkAmt * 0.55 * (1 - syncStrength);
        openness *= 1 - outroClose;
      }
      if (!song.isSilence) {
        openness = THREE.MathUtils.lerp(openness, 1, song.peakWindowFactor * 0.85);
      }
      openness = clamp01(openness);

      const lidOpen = openness * openness * (3 - 2 * openness);
      eye.upperLid.rotation.x = -eye.spec.upperOpen * lidOpen;
      eye.lowerLid.rotation.x = eye.spec.lowerOpen * lidOpen;

      // Some eyes look around slowly; others hold a fixed stare
      const trackAmount = song.isSilence
        ? eye.isCenterEye
          ? 1
          : 0
        : eye.staresFixed
          ? 0.06
          : clamp01(0.14 + learnProgress * 0.42 + climaxLock * 0.25 + song.peakWindowFactor * 0.25);

      const dx = activeCamPos.x - eye.basePos.x;
      const dy = activeCamPos.y - eye.basePos.y;
      const dz = Math.max(1.5, activeCamPos.z - eye.basePos.z);
      const wander = eye.staresFixed ? 0.08 : 1 - trackAmount * 0.55;
      eye.eyeball.rotation.y = THREE.MathUtils.clamp(
        Math.atan2(dx, dz) * trackAmount +
          Math.sin(t * 0.34 + eye.phaseOffset) * 0.14 * wander +
          eye.spec.gazeYaw * (eye.staresFixed ? 1.0 : 1 - trackAmount * 0.65),
        -0.32,
        0.32,
      );
      eye.eyeball.rotation.x = THREE.MathUtils.clamp(
        -Math.atan2(dy, dz) * trackAmount +
          Math.cos(t * 0.27 + eye.phaseOffset) * 0.09 * wander +
          eye.spec.gazePitch * (eye.staresFixed ? 1.0 : 1 - trackAmount * 0.65),
        -0.22,
        0.22,
      );

      // The domes swell a little at 1:18.
      const swell = 1 + song.peakWindowFactor * 0.045 + song.surgeFactor * 0.02;
      eye.group.scale.set(
        eye.spec.radiusX * swell,
        eye.spec.radiusY * swell,
        eye.spec.radiusZ * swell,
      );
    }

    // 6. He simply idles (Lotty: "my guy just keeps doing a random turning
    //    animation let him idle"). The turning had three sources, all cut:
    //    the standingIdle clip itself swings its pelvis yaw about 36 degrees
    //    across its 5s loop (measured in standing-idle.glb: pelvis yaw
    //    11.7..48.0 deg, root fixed), the vocal gesture cycle
    //    (nod/chop/beatChest/point) plus head yaw rode on top of it, and the
    //    old director coverage orbited 190 degrees around him at 1:18.
    //    Here the clip is held on its first, front-facing frame (dt 0 — the
    //    rig would auto-play standingIdle for clipKind 'none' anyway, and
    //    stripHorizontalRootMotion only pins pelvis XZ, not yaw), the root
    //    facing/position never move, and the only life is quiet song-time
    //    breathing and a degree or so of head pitch/roll. No gestures, no
    //    jaw, no yaw anywhere. Dimmed with the room, still readable.
    this.man.root.position.set(0, 0, 1.25);
    this.man.root.rotation.y = 0.22;
    const breathPhase = Math.sin(t * ((Math.PI * 2) / 4.6));
    const life = song.isSilence ? 0 : 1;
    this.man.setPose(
      {
        breath: 0.18 + breathPhase * 0.08 * life,
        torsoLeanDeg: breathPhase * 0.7 * life,
        headPitchDeg: 1.5 + Math.sin(t * 0.41 + 1.3) * 1.1 * life - breathPhase * 0.4 * life,
        headYawDeg: 0,
        headRollDeg: Math.sin(t * 0.27) * 0.9 * life,
        jawDeg: 0,
        shoulderBounce: 0,
        gestureMode: 'none',
        brightness: 1.05,
        clipKind: 'standingIdle',
        stripHorizontalRootMotion: true,
      },
      0,
    );

    return {
      globalBlur: 0,
      focusDistance: activeCamPos.distanceTo(this._lookTarget),
      aperture: 0,
      exposure: 0.84,
      cameraOverride: true,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.eyes = [];
  }
}
