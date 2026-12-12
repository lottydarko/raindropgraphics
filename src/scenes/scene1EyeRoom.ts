import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import { getSharedMasonryStoneTextures } from '../engine/proceduralTextures';

/**
 * Scene 1 — THE EYE ROOM.
 *
 * A black wall of huge glossy alien eyes bulging out of it: wet black
 * domes with real catchlights, a dim grey ring of white around an
 * oversized black iris, and bare matte lids. Rounds, wide almonds, tall
 * verticals, flattened slits, lopsided and tilted eyes, all at different
 * sizes, tracking and blinking on their own clocks while he simply idles in
 * front of the wall and the camera carries all the motion (Lotty, Dec 10:
 * no turning animation, pitch-black floor, darker in general, more
 * camera movement).
 *
 * Every eye is three pieces of curved geometry and nothing else: one
 * ellipsoid eyeball and two spherical-cap lids that lie on that same
 * ellipsoid, a hair proud of it. There are no planes, cards, masks,
 * discs or fringes anywhere near an eye, so there is no rectangle, seam
 * or box silhouette to catch the light from any angle — a lid's only
 * edges are the curved seam over the eyeball and the eye's own
 * silhouette where it dies into the wall. A blink is the caps rotating
 * about the eyeball's centre, which keeps them exactly on its surface
 * for the whole travel.
 */

/** Layer carrying only the eyeballs and their glint lights (see init). */
const EYE_GLINT_LAYER = 1;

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
  // Wide dome, lids parted to a heavy-lidded almond.
  almond: { radiusX: 0.8, radiusY: 0.5, radiusZ: 0.5, tilt: 0.03, upperOpen: 1.15, lowerOpen: 0.5 },
  // Flattened dome, lids barely parted: a glossy cut in the wall.
  slit: { radiusX: 0.82, radiusY: 0.36, radiusZ: 0.42, tilt: -0.04, upperOpen: 0.82, lowerOpen: 0.22 },
  // Near ball, lids rolled well back, the most white showing.
  round: { radiusX: 0.6, radiusY: 0.6, radiusZ: 0.58, tilt: 0, upperOpen: 1.45, lowerOpen: 0.68 },
  // Vertical alien oval, taller than it is wide, wide open.
  tall: { radiusX: 0.54, radiusY: 0.7, radiusZ: 0.54, tilt: 0.05, upperOpen: 1.35, lowerOpen: 0.62 },
  // Big, canted a little, upper lid hanging lower than its neighbours'.
  asymmetric: { radiusX: 0.76, radiusY: 0.54, radiusZ: 0.5, tilt: -0.13, upperOpen: 1.22, lowerOpen: 0.46 },
  // Canted hard in the wall.
  tilted: { radiusX: 0.78, radiusY: 0.48, radiusZ: 0.48, tilt: 0.28, upperOpen: 1.18, lowerOpen: 0.52 },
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

function createBlackDomeEyeTexture(seed: number, maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeRand(seed);
  const c = size / 2;
  const R = size * 0.48; // eyeball radius in the planar UV map

  // The rim colour, also what the sphere's hidden back samples.
  ctx.fillStyle = '#0c0d0f';
  ctx.fillRect(0, 0, size, size);

  // Dim grey white, darkening out to the rim so the dome melts into the wall.
  const sclera = ctx.createRadialGradient(c, c, R * 0.3, c, c, R);
  sclera.addColorStop(0, '#33363c');
  sclera.addColorStop(0.68, '#30333a');
  sclera.addColorStop(0.84, '#26292e');
  sclera.addColorStop(0.95, '#17191c');
  sclera.addColorStop(1, '#0c0d0f');
  ctx.fillStyle = sclera;
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.clip();

  // Mottled staining, all of it darker than the white.
  for (let i = 0; i < 70; i++) {
    const a = rand() * Math.PI * 2;
    const r = R * (0.55 + rand() * 0.45);
    const x = c + Math.cos(a) * r;
    const y = c + Math.sin(a) * r;
    const rad = 8 + rand() * 40;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(10,10,12,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Veins creeping in from the rim, muted to near-grey. The iris is
  // painted over their ends.
  for (let v = 0; v < 36; v++) {
    let ang = rand() * Math.PI * 2;
    let r = R * (0.94 + rand() * 0.05);
    ctx.strokeStyle = `rgba(${62 + Math.floor(rand() * 20)},${38 + Math.floor(rand() * 10)},38,${0.25 + rand() * 0.3})`;
    ctx.lineWidth = 0.7 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(ang) * r, c + Math.sin(ang) * r);
    const steps = 6 + Math.floor(rand() * 6);
    for (let sIdx = 0; sIdx < steps; sIdx++) {
      r -= R * (0.025 + rand() * 0.035);
      ang += (rand() - 0.5) * 0.16;
      ctx.lineTo(c + Math.cos(ang) * r, c + Math.sin(ang) * r);
    }
    ctx.stroke();
  }
  ctx.restore();

  // The iris: most of the dome, near black, charcoal fibres in it.
  const irisR = R * 0.74;
  ctx.fillStyle = '#060607';
  ctx.beginPath();
  ctx.arc(c, c, irisR, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 440; i++) {
    const theta = (i / 440) * Math.PI * 2 + (rand() - 0.5) * 0.03;
    const inner = R * (0.4 + rand() * 0.06);
    const outer = irisR * (0.9 + rand() * 0.09);
    const shade = Math.floor(12 + rand() * 30); // charcoal, never bright
    ctx.strokeStyle = `rgba(${shade},${shade},${shade + 3},${0.35 + rand() * 0.45})`;
    ctx.lineWidth = 0.7 + rand() * 1.5;
    const wobble = (rand() - 0.5) * 0.08;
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

  // A faint collarette ridge inside the black.
  ctx.strokeStyle = 'rgba(52,55,60,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let a = 0; a <= 110; a++) {
    const ang = (a / 110) * Math.PI * 2;
    const r = R * 0.52 + Math.sin(ang * 13 + seed) * 2.4 + Math.cos(ang * 7) * 1.8;
    const px = c + Math.cos(ang) * r;
    const py = c + Math.sin(ang) * r;
    if (a === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Black limbus rim, with a hair of grey outside it so the iris reads
  // as an edge against the white instead of bleeding into it.
  ctx.strokeStyle = 'rgba(74,78,85,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(c, c, irisR * 1.02, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.92)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(c, c, irisR * 0.99, 0, Math.PI * 2);
  ctx.stroke();

  // The pupil is simply black, and it is huge.
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.arc(c, c, R * 0.42, 0, Math.PI * 2);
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
  g.setIndex(idx);
  return g;
}

// Bottom row first. The centre eye (row 1, column 2) is built separately;
// a slit sits above it so the big eye never collides with its neighbours.
const WALL_PATTERN: EyeKind[][] = [
  ['round', 'slit', 'almond', 'tall', 'asymmetric'],
  ['tilted', 'tall', 'tall', 'slit', 'round'],
  ['asymmetric', 'round', 'slit', 'almond', 'tilted'],
  ['slit', 'almond', 'tall', 'asymmetric', 'round'],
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
  // Low wide dolly-in, rising
  { t0: 0, t1: 9, posA: [0, 0.85, 8.2], posB: [-1.2, 1.35, 6.6], lookA: [0, 2.3, -1.5], lookB: [0, 2.2, -1.2], mmA: 22, mmB: 27 },
  // Full lateral track across the wall
  { t0: 9, t1: 18, posA: [-2.9, 1.6, 6.0], posB: [2.6, 1.7, 5.6], lookA: [-0.3, 2.1, -1], lookB: [0.2, 2.1, -1], mmA: 28, mmB: 32 },
  // Front arc back the other way, settling near-frontal wide
  { t0: 18, t1: 27, posA: [2.4, 2.2, 6.4], posB: [-2.0, 1.45, 6.0], lookA: [0, 2.15, -1.2], lookB: [0, 2.15, -1.2], mmA: 25, mmB: 29 },
  // Low-to-high crane push on the idle man
  { t0: 27, t1: 36, posA: [-1.7, 0.65, 5.2], posB: [1.0, 2.6, 4.2], lookA: [0, 1.7, 0.2], lookB: [0, 1.9, -0.4], mmA: 30, mmB: 38 },
  // Push-in on the left tall dome
  { t0: 36, t1: 46, posA: [-0.9, 2.2, 2.6], posB: [-1.55, 2.65, 0.55], lookA: [-2.1, 2.56, -1.68], lookB: [-2.1, 2.56, -1.68], mmA: 34, mmB: 42 },
  // Pullback to the full wall, sweeping down
  { t0: 46, t1: 55, posA: [1.8, 3.0, 3.4], posB: [-1.4, 1.6, 7.4], lookA: [0, 2.4, -1.5], lookB: [0, 2.4, -1.5], mmA: 30, mmB: 22 },
  // Arc around him, three-quarter to three-quarter, never behind
  { t0: 55, t1: 64, posA: [-2.7, 1.5, 4.6], posB: [2.7, 1.6, 4.4], lookA: [0, 1.45, 1.0], lookB: [0, 1.45, 1.0], mmA: 36, mmB: 42 },
  // Rise and push to the centre dome over his shoulder
  { t0: 64, t1: 73, posA: [1.4, 2.0, 4.8], posB: [0.75, 3.0, 2.0], lookA: [0, 2.5, -1], lookB: [0, 2.85, -1.68], mmA: 35, mmB: 55 },
  // 1:18 — the big one: low left, fast arc in and up, every eye locked
  { t0: 73, t1: 83, posA: [-3.0, 0.7, 6.8], posB: [2.2, 2.3, 4.7], lookA: [0, 2.2, -1], lookB: [0, 2.2, -1], mmA: 24, mmB: 34 },
  // High pullback track
  { t0: 83, t1: 92, posA: [2.4, 3.2, 4.6], posB: [-2.4, 2.0, 7.2], lookA: [0, 2.3, -1.4], lookB: [0, 2.3, -1.4], mmA: 32, mmB: 23 },
  // Push-in on the high almond
  { t0: 92, t1: 102, posA: [1.0, 3.2, 2.8], posB: [1.7, 4.0, 0.7], lookA: [2.13, 4.16, -1.68], lookB: [2.13, 4.16, -1.68], mmA: 36, mmB: 48 },
  // Low lateral track
  { t0: 102, t1: 112, posA: [2.9, 0.8, 5.8], posB: [-2.8, 1.1, 5.4], lookA: [0, 2.0, -1], lookB: [0, 2.0, -1], mmA: 27, mmB: 31 },
  // Medium arc on him, reverse direction
  { t0: 112, t1: 122, posA: [2.4, 1.7, 4.2], posB: [-2.4, 1.5, 4.6], lookA: [0, 1.5, 0.8], lookB: [0, 1.5, 0.8], mmA: 40, mmB: 36 },
  // Crane down to a wide
  { t0: 122, t1: 132, posA: [-1.2, 3.6, 6.8], posB: [1.6, 1.0, 6.0], lookA: [0, 2.2, -1.3], lookB: [0, 2.1, -1.3], mmA: 23, mmB: 28 },
  // Push-in on the low tall dome
  { t0: 132, t1: 142, posA: [0.8, 1.4, 2.8], posB: [1.75, 1.05, 0.6], lookA: [2.27, 0.94, -1.68], lookB: [2.27, 0.94, -1.68], mmA: 36, mmB: 46 },
  // Pullback track to the full wall
  { t0: 142, t1: 152, posA: [-2.0, 1.2, 3.6], posB: [2.2, 1.9, 7.0], lookA: [0, 2.2, -1.4], lookB: [0, 2.3, -1.4], mmA: 34, mmB: 24 },
  // Long front arc while he stands still
  { t0: 152, t1: 163, posA: [-2.8, 1.9, 5.0], posB: [2.8, 1.3, 4.8], lookA: [0, 1.6, 0.5], lookB: [0, 1.6, 0.5], mmA: 32, mmB: 38 },
  // Dolly in from the full wall to man + centre dome
  { t0: 163, t1: 173, posA: [0, 1.2, 7.2], posB: [-0.7, 2.4, 3.6], lookA: [0, 2.2, -1], lookB: [0, 2.6, -1.4], mmA: 24, mmB: 42 },
  // High lateral sweep
  { t0: 173, t1: 183, posA: [3.0, 3.4, 6.2], posB: [-3.0, 2.6, 5.8], lookA: [0, 2.2, -1.3], lookB: [0, 2.2, -1.3], mmA: 26, mmB: 30 },
  // Low reveal, rising out
  { t0: 183, t1: 193, posA: [-2.2, 0.6, 4.8], posB: [1.2, 2.0, 5.6], lookA: [0, 2.0, -0.8], lookB: [0, 2.1, -1], mmA: 30, mmB: 26 },
  // Surge arc in
  { t0: 193, t1: 204, posA: [2.6, 0.9, 6.6], posB: [-1.6, 2.0, 4.8], lookA: [0, 2.1, -1], lookB: [0, 2.1, -1], mmA: 25, mmB: 36 },
  // Last dome close-up, the high round
  { t0: 204, t1: 214, posA: [-0.6, 3.4, 2.6], posB: [-1.5, 4.05, 0.7], lookA: [-2.03, 4.14, -1.68], lookB: [-2.03, 4.14, -1.68], mmA: 36, mmB: 46 },
  // Final pullback: wall closes, centre eye reopens in the silence
  { t0: 214, t1: 228, posA: [1.4, 2.6, 3.8], posB: [0, 1.6, 7.6], lookA: [0, 2.4, -1.5], lookB: [0, 2.4, -1.5], mmA: 38, mmB: 24 },
];

// One-take: the same geography as one continuous move — no cuts, every leg
// routed in front of the man or offset to one side of him.
const EYE_ONE_TAKE: { t: number; pos: V3; look: V3; mm: number }[] = [
  { t: 0, pos: [0, 0.85, 8.2], look: [0, 2.3, -1.5], mm: 22 },
  { t: 12, pos: [-2.8, 1.6, 6.0], look: [-0.2, 2.1, -1], mm: 28 },
  { t: 24, pos: [2.4, 1.8, 5.8], look: [0, 2.1, -1], mm: 30 },
  { t: 36, pos: [1.0, 2.6, 4.0], look: [0, 1.8, 0.2], mm: 38 },
  { t: 46, pos: [-1.2, 2.5, 2.4], look: [-2.1, 2.56, -1.68], mm: 38 },
  { t: 53, pos: [-1.55, 2.65, 0.7], look: [-2.1, 2.56, -1.68], mm: 44 },
  { t: 65, pos: [-1.4, 1.6, 7.0], look: [0, 2.3, -1.4], mm: 23 },
  { t: 76, pos: [-2.8, 0.8, 6.4], look: [0, 2.2, -1], mm: 25 },
  { t: 84, pos: [2.0, 2.2, 4.8], look: [0, 2.2, -1], mm: 34 },
  { t: 96, pos: [1.7, 3.8, 1.2], look: [2.13, 4.16, -1.68], mm: 46 },
  { t: 108, pos: [2.4, 1.2, 6.8], look: [0, 2.1, -1.3], mm: 24 },
  { t: 120, pos: [-2.6, 1.7, 4.8], look: [0, 1.6, 0.5], mm: 36 },
  { t: 134, pos: [-1.0, 3.4, 6.6], look: [0, 2.2, -1.3], mm: 25 },
  { t: 146, pos: [1.6, 1.2, 3.2], look: [2.27, 0.94, -1.68], mm: 38 },
  { t: 152, pos: [1.75, 1.05, 0.8], look: [2.27, 0.94, -1.68], mm: 46 },
  { t: 164, pos: [2.2, 1.9, 7.0], look: [0, 2.3, -1.4], mm: 24 },
  { t: 178, pos: [-2.8, 2.8, 5.6], look: [0, 2.1, -1], mm: 29 },
  { t: 192, pos: [-1.5, 0.7, 5.0], look: [0, 2.0, -0.8], mm: 30 },
  { t: 202, pos: [1.6, 2.0, 4.8], look: [0, 2.1, -1], mm: 36 },
  { t: 214, pos: [0.7, 2.9, 2.4], look: [0, 2.85, -1.68], mm: 50 },
  { t: 228, pos: [0, 1.6, 7.6], look: [0, 2.4, -1.5], mm: 24 },
];

/** Mostly eased, part linear: the camera is always travelling, never parked at a shot's ends. */
function travel(u: number): number {
  const c = clamp01(u);
  return 0.35 * c + 0.65 * c * c * (3 - 2 * c);
}

export class EyeRoomSimulation implements RoomSimulation {
  public readonly id = 1;
  public blurAmount = 0;

  private camera!: THREE.PerspectiveCamera;
  private eyes: EyeUnit[] = [];
  private man!: ManActor;
  private rainMesh!: THREE.InstancedMesh;
  private rainDummy = new THREE.Object3D();
  private rainSeeds: { x: number; y: number; z: number; speed: number }[] = [];
  private dustMesh!: THREE.Points;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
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
    scene.background = new THREE.Color(0x010101);
    scene.fog = new THREE.FogExp2(0x010101, 0.048);

    // Gallery light for the room and the man; the domes get their own
    // glint lights below.
    const hemi = new THREE.HemisphereLight(0x707682, 0x030304, 0.42);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xeef2f7, 0.88);
    this.keyLight.position.set(1.8, 4.6, 6.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xcdd5e2, 0.66);
    this.rimLight.position.set(-1.6, 4.2, -0.6);
    scene.add(this.rimLight);

    // Black room: dark masonry wall with subtle stone relief & pilasters (floor stays pitch-black unlit)
    const wallGeo = new THREE.PlaneGeometry(24, 14);
    const masonry = getSharedMasonryStoneTextures(this.maxAniso);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x090a0d,
      map: masonry.map,
      roughnessMap: masonry.roughnessMap,
      bumpMap: masonry.bumpMap,
      bumpScale: 0.022,
      roughness: 0.78,
      metalness: 0.06,
    });
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(0, 3.2, -1.72);
    wall.receiveShadow = true;
    scene.add(wall);

    const sideGeo = new THREE.PlaneGeometry(16, 14);
    const leftWall = new THREE.Mesh(sideGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-6.5, 3.2, 2.5);
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(6.5, 3.2, 2.5);
    scene.add(rightWall);

    const ceilMat = new THREE.MeshLambertMaterial({ color: 0x020203 });
    const ceiling = new THREE.Mesh(wallGeo, ceilMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 7.2, 2.5);
    scene.add(ceiling);

    const floorGeo = new THREE.PlaneGeometry(24, 18);
    // Literally pitch black (Lotty): unlit, so no grey plane, horizon,
    // reflection or texture can ever come up out of it.
    const floorMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    this.disposables.push(wallGeo, wallMat, ceilMat, sideGeo, floorGeo, floorMat);

    // Subtle foreground column framing edges + architectural pilaster ribs
    const colGeo = new THREE.BoxGeometry(0.45, 7, 0.45);
    const colMat = new THREE.MeshStandardMaterial({
      color: 0x060709,
      roughnessMap: masonry.roughnessMap,
      roughness: 0.72,
      metalness: 0.12,
    });
    [-3.65, 3.65].forEach((cx) => {
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.set(cx, 3.5, 3.85);
      col.castShadow = true;
      scene.add(col);
    });
    const ribGeo = new THREE.BoxGeometry(0.24, 8, 0.14);
    [-5.35, 5.35].forEach((rx) => {
      const rib = new THREE.Mesh(ribGeo, colMat);
      rib.position.set(rx, 3.5, -1.68);
      scene.add(rib);
    });
    this.disposables.push(colGeo, colMat, ribGeo);

    // --- The wall of eyes -------------------------------------------------
    // Glint lights for the domes alone: they live on EYE_GLINT_LAYER with
    // the eyeballs, so the clearcoat gets a hard upper-left catchlight and
    // a cooler low fill without washing the wall or the man. Directionals,
    // so the spots are the same in a headless still as live.
    const glintKey = new THREE.DirectionalLight(0xffffff, 2.8);
    glintKey.position.set(-4.5, 7.5, 6.5);
    glintKey.target.position.set(0, 2.6, -1.7);
    glintKey.layers.set(EYE_GLINT_LAYER);
    scene.add(glintKey, glintKey.target);

    const glintFill = new THREE.DirectionalLight(0xcfe0ff, 0.95);
    glintFill.position.set(6, 0.2, 5);
    glintFill.target.position.set(0, 2.6, -1.7);
    glintFill.layers.set(EYE_GLINT_LAYER);
    scene.add(glintFill, glintFill.target);

    // Wet black domes: clearcoat over a near-black eye, room environment
    // left in the coat so the sheen has something to bend. Three texture
    // seeds shared across the wall.
    const eyeMats: THREE.MeshPhysicalMaterial[] = [];
    for (let i = 0; i < 3; i++) {
      const tex = createBlackDomeEyeTexture(4001 + i * 7919, this.maxAniso);
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.12,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        ior: 1.45,
        specularIntensity: 1.15,
        envMapIntensity: 1.2,
      });
      eyeMats.push(mat);
      this.disposables.push(tex, mat);
    }
    // Lids a shade off the wall with a little of their own sheen, so the
    // lid bulk reads around the dome instead of vanishing into the black.
    const lidMat = new THREE.MeshStandardMaterial({
      color: 0x101114,
      roughness: 0.62,
      metalness: 0.0,
      envMapIntensity: 0.35,
      side: THREE.DoubleSide,
    });
    const lowerLidMat = new THREE.MeshStandardMaterial({
      color: 0x0c0d10,
      roughness: 0.68,
      metalness: 0.0,
      envMapIntensity: 0.3,
      side: THREE.DoubleSide,
    });
    const eyeballGeo = buildEyeballGeometry();
    const upperLidGeo = buildLidCapGeometry(1);
    const lowerLidGeo = buildLidCapGeometry(-1);
    this.disposables.push(lidMat, lowerLidMat, eyeballGeo, upperLidGeo, lowerLidGeo);

    const cols = 5;
    const spacingX = 2.08;
    const rowY = [0.92, 2.52, 4.18, 5.7];
    const rowOffsetX = [0.12, -0.08, 0.1, -0.12];

    for (let r = 0; r < WALL_PATTERN.length; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const isCenterEye = r === 1 && c === 2;
        // The centre eye: the biggest dome on the wall, tall, wide open.
        const spec: EyeSpec = isCenterEye
          ? {
              kind: 'tall', radiusX: 0.68, radiusY: 0.74, radiusZ: 0.66,
              tilt: 0.02, upperOpen: 1.42, lowerOpen: 0.66, gazeYaw: 0, gazePitch: 0,
            }
          : specFor(WALL_PATTERN[r][c], idx);

        const x = isCenterEye
          ? 0
          : (c - (cols - 1) / 2) * spacingX + rowOffsetX[r] + (hash01(idx + 3) - 0.5) * 0.14;
        const y = isCenterEye ? 2.85 : rowY[r] + (hash01(idx + 17) - 0.5) * 0.1;
        // Centre a hair in front of the wall face (-1.72): the whole dome
        // bulges out of it, the back of the ball stays buried.
        const z = -1.68;

        const group = new THREE.Group();
        group.position.set(x, y, z);
        group.rotation.z = spec.tilt;
        group.scale.set(spec.radiusX, spec.radiusY, spec.radiusZ);

        const eyeball = new THREE.Mesh(eyeballGeo, eyeMats[idx % eyeMats.length]);
        eyeball.layers.enable(EYE_GLINT_LAYER);
        eyeball.castShadow = true;
        group.add(eyeball);

        const upperLid = new THREE.Mesh(upperLidGeo, lidMat);
        group.add(upperLid);

        const lowerLid = new THREE.Mesh(lowerLidGeo, lowerLidMat);
        group.add(lowerLid);

        scene.add(group);
        this.eyes.push({
          group,
          eyeball,
          upperLid,
          lowerLid,
          spec,
          basePos: new THREE.Vector3(x, y, z),
          phaseOffset: hash01(idx * 7 + 1) * Math.PI * 2,
          // Only some eyes blink on the bar, so the wave reads across the wall.
          barBlinkAmt: hash01(idx * 11 + 4) > 0.45 ? 0.35 + hash01(idx * 17) * 0.4 : 0,
          isCenterEye,
        });
      }
    }

    // Man facing 3/4 toward the camera (never his back!)
    this.man = new ManActor(assets, this.maxAniso);
    this.man.root.position.set(0, 0, 1.25);
    this.man.root.rotation.y = 0.22;
    scene.add(this.man.root);

    // Quiet impossible detail: sparse condensation drops rising slowly upward off the dark floor
    const dropGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.08, 6);
    const dropMat = new THREE.MeshBasicMaterial({
      color: 0x9aa4b2,
      transparent: true,
      opacity: 0.13,
    });
    this.rainMesh = new THREE.InstancedMesh(dropGeo, dropMat, 90);
    for (let i = 0; i < 90; i++) {
      this.rainSeeds.push({
        x: (hash01(i * 3) - 0.5) * 8.5,
        y: hash01(i * 7 + 1) * 5.2,
        z: -1.1 + hash01(i * 11 + 2) * 5.2,
        speed: 0.22 + hash01(i * 19) * 0.35,
      });
    }
    scene.add(this.rainMesh);
    this.disposables.push(dropGeo, dropMat);

    // Atmospheric dust motes
    const dCount = 140;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (hash01(i * 5 + 1) - 0.5) * 7.5;
      dPos[i * 3 + 1] = 0.3 + hash01(i * 9 + 2) * 4.5;
      dPos[i * 3 + 2] = -1.2 + hash01(i * 13 + 3) * 6.0;
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xc2c8d4,
      size: 0.022,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);
    this.disposables.push(dGeo, dMat);

    camera.position.set(0, 1.68, 6.8);
    camera.lookAt(0, 2.4, -1.65);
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
    if (!song.isSilence) {
      const amp = 0.012 + 0.02 * song.intensity;
      this._camPos.x += Math.sin(t * 1.7) * amp + Math.sin(t * 0.53) * amp * 1.4;
      this._camPos.y += Math.cos(t * 1.31 + 1.2) * amp * 0.8;
      this._lookTarget.x += Math.sin(t * 1.13 - 0.7) * 0.014;
      this._lookTarget.y += Math.cos(t * 1.57 - 0.5) * 0.009;
    }
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._lookTarget);
    if (!song.isSilence) this.camera.rotation.z += Math.sin(t * 0.9) * 0.004;
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // 2. Sharp, always. The wall and the man never go soft.
    this.blurAmount = 0;

    // 3. Light creep on key/rim
    const lightCreep = song.isSilence ? 0 : Math.sin(t * 0.55) * 0.14;
    this.keyLight.position.x = 1.8 + lightCreep * 2.4;
    this.keyLight.intensity = 0.88 * (1 - song.valleyFactor * 0.35 + song.beatPulse * 0.18);
    this.rimLight.intensity = 0.66 * (0.85 + song.climaxFactor * 0.55);

    // 4. Upward rising droplets & drifting dust motes (freeze in silence)
    const activeCamPos = this.camera.position;
    const flowScale = song.isSilence ? 0 : 0.45 + song.intensity * 1.1;
    for (let i = 0; i < this.rainSeeds.length; i++) {
      const rs = this.rainSeeds[i];
      const y = (rs.y + t * rs.speed * (song.isSilence ? 0 : 0.75 + song.intensity)) % 5.4;
      this.rainDummy.position.set(rs.x, y, rs.z);
      this.rainDummy.scale.set(1, 0.7 + flowScale * 0.5, 1);
      this.rainDummy.updateMatrix();
      this.rainMesh.setMatrixAt(i, this.rainDummy.matrix);
    }
    this.rainMesh.instanceMatrix.needsUpdate = true;

    if (!song.isSilence) {
      this.dustMesh.rotation.y = t * 0.025;
      this.dustMesh.position.y = Math.sin(t * 0.4) * 0.08;
    }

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
        const asyncWave = Math.sin(t * 0.85 + eye.phaseOffset) * 0.5 + 0.5;
        const asyncBlink = Math.pow(Math.sin(t * 1.7 + eye.phaseOffset * 1.9), 12);
        // Resting eyes stay readable domes; the blink spike still shuts them.
        const asyncOpen = clamp01(0.58 + asyncWave * 0.42 - asyncBlink * 1.05);
        const valleyPatch =
          song.valleyFactor * (0.4 + 0.55 * clamp01(Math.sin(t * 0.35 + eye.phaseOffset)));
        const beatOpen = clamp01(0.88 + song.beatPulse * 0.12);
        openness = THREE.MathUtils.lerp(asyncOpen, beatOpen, syncStrength) * (1 - valleyPatch);
        // Blink wave on the bar, fading out as the wall locks together.
        openness *= 1 - song.downbeatPulse * eye.barBlinkAmt * (1 - syncStrength);
        openness *= 1 - outroClose;
      }
      // 1:18 — every eye on the wall open, no exceptions.
      if (!song.isSilence) {
        openness = THREE.MathUtils.lerp(openness, 1, song.peakWindowFactor);
      }
      openness = clamp01(openness);

      // The caps rotate about the eyeball's centre, so they stay exactly
      // on its surface for the whole blink. Eased, so a lid settles
      // instead of snapping at the ends of its travel.
      const lidOpen = openness * openness * (3 - 2 * openness);
      eye.upperLid.rotation.x = -eye.spec.upperOpen * lidOpen;
      eye.lowerLid.rotation.x = eye.spec.lowerOpen * lidOpen;

      // The ball itself rolls inside the lids to follow the camera, so
      // the black iris travels over the dome and the catchlights stay
      // where the lights put them.
      const trackAmount = song.isSilence
        ? eye.isCenterEye
          ? 1
          : 0
        : clamp01(0.15 + learnProgress * 0.55 + climaxLock * 0.3 + song.peakWindowFactor * 0.3);

      const dx = activeCamPos.x - eye.basePos.x;
      const dy = activeCamPos.y - eye.basePos.y;
      const dz = Math.max(1.5, activeCamPos.z - eye.basePos.z);
      const wander = 1 - trackAmount;
      eye.eyeball.rotation.y = THREE.MathUtils.clamp(
        Math.atan2(dx, dz) * trackAmount +
          Math.sin(t * 0.9 + eye.phaseOffset) * 0.18 * wander +
          eye.spec.gazeYaw * (1 - trackAmount * 0.7),
        -0.34,
        0.34,
      );
      eye.eyeball.rotation.x = THREE.MathUtils.clamp(
        -Math.atan2(dy, dz) * trackAmount +
          Math.cos(t * 0.7 + eye.phaseOffset) * 0.12 * wander +
          eye.spec.gazePitch * (1 - trackAmount * 0.7),
        -0.24,
        0.24,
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
        brightness: 0.66,
        clipKind: 'standingIdle',
        stripHorizontalRootMotion: true,
      },
      0,
    );

    return {
      globalBlur: 0,
      focusDistance: activeCamPos.distanceTo(this._lookTarget),
      aperture: 0,
      exposure: 0.94,
      cameraOverride: true,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.eyes = [];
  }
}
