import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { RoboticCrane } from '../engine/craneRig';
import { GestureMode, ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedScuffedTileTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addChromeJewelryCables,
  addElectricalOutlet,
  addFloorCable,
  addFrostedPinkPanel,
  addHologramButterflies,
  addRealAlbumPlaques,
  addSmokedGlassPartition,
  createRetroMaterials,
  HologramButterflySystem,
  RetroMaterialKit,
} from '../engine/roomDetails';

/**
 * 7. SCIENTIST TESTING — one test, done right.
 *
 * Lotty (Dec 10): "for the scientists scene the running of lotty it's great
 * but the other shiut ain't working remove the ladder and ladder animations
 * do just running and let the lady scientists face him and put more
 * computers" + "wires connected to his back ... a nice thick cord" + "we
 * need the wires really attached to him" + "the wires are thick" + "there
 * seems to be a liquid literally being PUMPED through the wires as if it
 * was a liquid of information ... information goop" + "a full sequence for
 * the scientists much more dynamic shots ... more camera dollying way more
 * and use an overhead crane and then come in down close and personal...
 * smooth and gradual but not sluggish" + "realistic crane movement with
 * expensive robotic arm crane simulation".
 *
 * So: he runs the real running clip on the treadmill for the ENTIRE song —
 * no ladder, no tank, no hurdle, no other apparatus or test animation
 * anywhere. Only the run's speed, the belt, the scientists, the screens,
 * the goop pump and the camera escalate with the song, biggest at 1:18.
 * The three scientists are planted in an arc facing HIM (body yaw solved to
 * him every frame, head on him, no colleague turn-aways ever), mesmerized
 * and happy and still working. The room is perimeter computers: two angled
 * console banks of monitors, a back workstation row, server racks, two
 * mounted telemetry displays and the main pump machine.
 *
 * THE WIRES: two heavy translucent hoses seated in a connector on his
 * back. The endpoint is NOT authored — it is the measured world position
 * of his real vsplat spine bone, read every frame after the running clip
 * is posed, so the connector rides his back exactly through every stride.
 * Inside each hose a glossy viscous core is being pumped INTO him:
 * peristaltic bulges travel machine -> back (the hose itself swells as a
 * slug of goop passes), with bubbles and bright data flecks riding the
 * exact cable curve the same way. Pump rate and bulge size are song-tied
 * and peak at 1:18.
 *
 * CAMERA: this scene drives its own full-song sequence (cameraOverride).
 * Dolly in/out, lateral tracking beside the run, arcs, over-shoulder
 * scientist/computer foregrounds, anchored reaction close-ups, anchored
 * back/cable detail, feet, screens, wide resets — and the signature moves
 * run on engine/craneRig.ts, a telescoping robotic arm: fixed base, swing
 * + lift + telescope solved per key and interpolated in arm space with
 * inertia easing and a mechanical settle. The main crane rises overhead,
 * travels the lab geometry, cranes down close and personal on him, then
 * makes the biggest move of the song at 1:18 (close -> high wide reveal ->
 * push back in). A second crane keeps the valley alive and lands on a
 * scientist.
 */

interface ScientistSlot {
  actor: ManActor;
  shadow: THREE.Mesh;
  basePos: THREE.Vector3;
  phaseOffset: number;
  currentYaw: number;
}

const TRAITS = [
  'RESILIENCE',
  'ENDURANCE',
  'FOCUS',
  'DISCIPLINE',
  'MEMORY',
  'RHYTHM',
  'BREATH CONTROL',
  'PAIN TOLERANCE',
  'CALM UNDER PRESSURE',
  'PATTERN RECOGNITION',
  'RECOVERY',
  'NO SURRENDER',
];

function windowEnv(t: number, start: number, end: number, fade = 0.7): number {
  return smoothstep(start, start + fade, t) * (1 - smoothstep(end - fade, end, t));
}
function envOf(t: number, windows: [number, number][], fade = 0.7): number {
  let e = 0;
  for (const [a, b] of windows) e = Math.max(e, windowEnv(t, a, b, fade));
  return e;
}
function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// Scientists: impressed, tasteful, still working — and always facing him.
// Pointing is at him / at his numbers; nobody turns to a colleague, ever.
const POINT_WINDOWS: [number, number][][] = [
  [[27, 33], [88, 94], [176, 182]], // left: points at him as the numbers climb
  [], // back-centre: the observer, never points
  [[44, 50], [108, 114], [184, 190]], // right: tablet up, then point
];
// Back-centre scientist, hand held to her chest in disbelief at the peaks.
// 'beatChest' at a frozen phase = a held hand, no thump.
const HAND_TO_CHEST: [number, number][] = [[74, 84], [193, 199]];
const NOD_BURSTS: [number, number][] = [
  [24, 28], [36, 40], [48, 53], [62, 67], [83, 88], [94, 98], [122, 126],
  [150, 155], [182, 187], [197, 202],
];

/**
 * The only test there is. Speed is the song: warm-up, steady, first lift,
 * building, the 1:18 overdrive (fastest he ever runs), sustained, a slower
 * breath-control run through the valley (still running), rebuild, final
 * surge, cool-down. The clip never changes and never stops.
 */
function runState(t: number, song: SongState): { speed: number; label: string } {
  const speed =
    0.84 +
    song.intensity * 0.42 +
    song.firstLiftFactor * 0.08 +
    song.climaxFactor * 0.3 +
    song.surgeFactor * 0.16 -
    song.valleyFactor * 0.14 -
    song.outroFactor * 0.1;
  const label =
    t < 12 ? 'TREADMILL // WARM-UP RUN'
    : t < 43.6 ? 'TREADMILL // STEADY RUN'
    : t < 50.9 ? 'RUN // FIRST LIFT'
    : t < 72.7 ? 'RUN // BUILDING'
    : t < 82.4 ? 'RUN // TRAIT LOCK OVERDRIVE'
    : t < 126.1 ? 'RUN // SUSTAINED'
    : t < 174.5 ? 'RUN // BREATH CONTROL'
    : t < 191.5 ? 'RUN // REBUILD'
    : t < 198.8 ? 'RUN // FINAL SURGE'
    : t < 223 ? 'RUN // COOL-DOWN'
    : 'RUN // SIGNAL HELD';
  return { speed: Math.max(0.58, speed), label };
}

/**
 * Pump phase, deterministic in song time (seek-safe). The smoothstep terms
 * are integrals in disguise: their slope is extra pump rate through the
 * climax and the final surge, so the goop literally pumps faster at 1:18
 * without the phase ever jumping.
 */
function pumpPhase(t: number): number {
  return (
    t * 0.52 +
    smoothstep(43.6, 50.9, t) * 1.2 +
    smoothstep(72.7, 82.4, t) * 4.2 +
    smoothstep(191.5, 198.8, t) * 2.0
  );
}
/** Peristaltic slug profile along a hose. u: 0 = his back, 1 = machine.
 *  Phase rising moves the slugs toward u=0 — pumped INTO him. */
function slugAt(u: number, phase: number, slugs: number): number {
  const s = 0.5 + 0.5 * Math.sin((u * slugs + phase) * Math.PI * 2);
  return s * s * s; // sharpened: distinct slugs with quiet hose between
}

/**
 * A tube whose rings are rewritten in place every frame (no per-frame
 * geometry allocation): the cable can sag, sway and swell with the goop
 * slugs passing through it for the cost of 41x10 vertices.
 */
class DynamicTube {
  readonly mesh: THREE.Mesh;
  private geo: THREE.BufferGeometry;
  private rings: number;
  private radial: number;
  private _tan = new THREE.Vector3();
  private _nor = new THREE.Vector3();
  private _bin = new THREE.Vector3();
  private _up = new THREE.Vector3(0, 1, 0);

  constructor(rings: number, radial: number, mat: THREE.Material) {
    this.rings = rings;
    this.radial = radial;
    this.geo = new THREE.BufferGeometry();
    const count = rings * radial;
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const idx: number[] = [];
    for (let r = 0; r < rings - 1; r++) {
      for (let s = 0; s < radial; s++) {
        const a = r * radial + s;
        const b = r * radial + ((s + 1) % radial);
        const c = a + radial;
        const d = b + radial;
        idx.push(a, c, b, b, c, d);
      }
    }
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  update(points: THREE.Vector3[], radiusAt: (u: number) => number): void {
    const pos = this.geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = this.geo.getAttribute('normal') as THREE.BufferAttribute;
    for (let r = 0; r < this.rings; r++) {
      const u = r / (this.rings - 1);
      const p = points[r];
      const pPrev = points[Math.max(0, r - 1)];
      const pNext = points[Math.min(this.rings - 1, r + 1)];
      this._tan.subVectors(pNext, pPrev).normalize();
      this._nor.crossVectors(this._up, this._tan);
      if (this._nor.lengthSq() < 0.001) this._nor.set(1, 0, 0);
      this._nor.normalize();
      this._bin.crossVectors(this._tan, this._nor).normalize();
      const radius = radiusAt(u);
      for (let s = 0; s < this.radial; s++) {
        const a = (s / this.radial) * Math.PI * 2;
        const cx = Math.cos(a);
        const cy = Math.sin(a);
        const nx = this._nor.x * cx + this._bin.x * cy;
        const ny = this._nor.y * cx + this._bin.y * cy;
        const nz = this._nor.z * cx + this._bin.z * cy;
        const i = r * this.radial + s;
        pos.setXYZ(i, p.x + nx * radius, p.y + ny * radius, p.z + nz * radius);
        nor.setXYZ(i, nx, ny, nz);
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
  }
}

// ---------------------------------------------------------------- camera --

type V3 = [number, number, number];
interface LabShot {
  t0: number;
  t1: number;
  posA?: V3; posB?: V3; lookA?: V3; lookB?: V3;
  mmA?: number; mmB?: number;
  /** Radial bulge away from the treadmill, so arcs bow instead of cutting corners. */
  arc?: number;
  /** Reaction close-up anchored to a live scientist: pos = [front, y, side]
   *  in her facing frame, look = offset from her root. */
  sci?: number;
  /** Back/cable detail anchored to the measured spine connector: pos/look
   *  are offsets from it, so the framing rides his running back. */
  back?: boolean;
  /** Robotic telescope crane move (engine/craneRig.ts). */
  crane?: RoboticCrane;
}

const LOTY: V3 = [0, 1.32, 0];
const FACE: V3 = [0, 1.56, 0.05];

// One base, in front of the lab, boom reaching in over the treadmill.
const CRANE_BASE: V3 = [0, 0, 9.0];

// Signature crane: front medium -> rise overhead left -> travel overhead
// (the lab geometry reveal) -> crane down close and personal -> small
// personal swing across his face -> 1:18, the biggest move of the song:
// telescope out and up to the high wide as the traits lock, then push
// straight back in low on the run. All one continuous arm move, no cuts.
const CRANE_MAIN = new RoboticCrane(CRANE_BASE, [
  { t: 52, pos: [1.15, 1.62, 3.3], look: LOTY, mm: 34 },
  { t: 57.5, pos: [-2.4, 5.5, 4.7], look: [0, 0.65, -0.9], mm: 23 },
  { t: 62.5, pos: [2.2, 6.1, 3.7], look: [0, 0.6, -0.9], mm: 23 },
  { t: 68.5, pos: [0.85, 1.68, 1.95], look: [0, 1.48, 0], mm: 44 },
  { t: 72.5, pos: [-0.7, 1.74, 1.8], look: FACE, mm: 56 },
  { t: 78.6, pos: [2.5, 2.75, 6.4], look: [0, 1.15, -0.7], mm: 23, rollDeg: 1.5 },
  { t: 84.5, pos: [0.75, 1.22, 2.65], look: [0, 1.18, 0], mm: 38 },
]);

// Valley crane: lifts off the left scientist, travels overhead while the
// run breathes, and descends onto the right scientist's face.
const CRANE_VALLEY = new RoboticCrane(CRANE_BASE, [
  { t: 133, pos: [-0.75, 1.66, 1.15], look: [-1.8, 1.42, -0.6], mm: 46 },
  { t: 139, pos: [-3.0, 4.9, 4.1], look: [0, 0.7, -0.8], mm: 24 },
  { t: 145, pos: [2.7, 5.3, 3.5], look: [0, 0.7, -0.8], mm: 24 },
  { t: 151, pos: [0.85, 1.64, 0.45], look: [1.85, 1.44, -0.65], mm: 48 },
]);

const SHOTS: LabShot[] = [
  // Establishing: the whole lab, dollying in
  { t0: 0, t1: 8, posA: [-3.6, 2.15, 7.0], posB: [-1.7, 1.7, 5.3], lookA: [0, 1.15, -0.7], lookB: [0, 1.25, -0.5], mmA: 23, mmB: 28 },
  // Front dolly in on the run
  { t0: 8, t1: 14, posA: [1.9, 1.58, 5.2], posB: [0.75, 1.52, 3.3], lookA: LOTY, lookB: [0, 1.4, 0], mmA: 30, mmB: 40 },
  // Lateral tracking beside the run, left profile, travelling with him
  { t0: 14, t1: 19.5, posA: [-2.85, 1.38, 2.3], posB: [-2.8, 1.32, -0.5], lookA: LOTY, lookB: LOTY, mmA: 34, mmB: 38 },
  // Reaction: left scientist, anchored to her live position and facing
  { t0: 19.5, t1: 24, sci: 0, posA: [1.65, 1.62, 0.55], posB: [1.35, 1.58, 0.35], lookA: [0, 1.42, 0], lookB: [0, 1.46, 0], mmA: 42, mmB: 52 },
  // Over the right scientist's shoulder onto him, her coat in foreground
  { t0: 24, t1: 29.5, posA: [2.95, 1.78, -1.75], posB: [2.6, 1.7, -1.35], lookA: LOTY, lookB: [0, 1.38, 0], mmA: 36, mmB: 44 },
  // Feet and belt, low dolly in
  { t0: 29.5, t1: 35, posA: [1.6, 0.5, 2.8], posB: [0.95, 0.38, 1.8], lookA: [0, 0.4, 0.2], lookB: [0, 0.32, 0.1], mmA: 32, mmB: 40 },
  // Screens: dolly across the right console bank, numbers climbing
  { t0: 35, t1: 40, posA: [1.7, 1.5, 1.1], posB: [2.45, 1.42, 0.05], lookA: [3.1, 1.3, -1.2], lookB: [3.35, 1.25, -1.4], mmA: 30, mmB: 38 },
  // First lift: front arc, dollying in and up to his face
  { t0: 40, t1: 46, posA: [-2.5, 1.45, 3.6], posB: [0.9, 1.66, 2.5], lookA: LOTY, lookB: FACE, mmA: 30, mmB: 46, arc: 0.55 },
  // The wires: anchored to the measured connector on his back, goop pumping in
  { t0: 46, t1: 52, back: true, posA: [2.0, 0.5, -1.7], posB: [1.42, 0.28, -1.28], lookA: [0.25, -0.1, -0.4], lookB: [0.12, -0.06, -0.2], mmA: 32, mmB: 42 },
  // SIGNATURE CRANE (52-84.5): overhead, down close, 1:18 biggest move
  { t0: 52, t1: 84.5, crane: CRANE_MAIN },
  // Reaction: right scientist in the afterglow
  { t0: 84.5, t1: 90, sci: 2, posA: [1.7, 1.64, -0.5], posB: [1.38, 1.6, -0.3], lookA: [0, 1.42, 0], lookB: [0, 1.47, 0], mmA: 42, mmB: 54 },
  // Wide reset, lateral dolly across the front
  { t0: 90, t1: 96, posA: [-3.1, 1.85, 5.6], posB: [2.6, 1.8, 5.4], lookA: [0, 1.2, -0.6], lookB: [0, 1.2, -0.6], mmA: 25, mmB: 27, arc: 0.4 },
  // Lateral tracking, right profile this time
  { t0: 96, t1: 102, posA: [2.85, 1.36, -0.4], posB: [2.8, 1.42, 2.4], lookA: LOTY, lookB: LOTY, mmA: 38, mmB: 34 },
  // Over the left console bank: monitors in foreground, him beyond
  { t0: 102, t1: 107.5, posA: [-3.95, 1.95, -2.35], posB: [-3.5, 1.85, -1.9], lookA: LOTY, lookB: [0, 1.36, 0], mmA: 32, mmB: 40 },
  // Reaction: back-centre scientist
  { t0: 107.5, t1: 113, sci: 1, posA: [1.75, 1.66, 0.6], posB: [1.42, 1.62, 0.38], lookA: [0, 1.42, 0], lookB: [0, 1.47, 0], mmA: 42, mmB: 52 },
  // Feet other side, rising up the body as it dollies
  { t0: 113, t1: 119, posA: [-1.35, 0.36, 2.2], posB: [-1.05, 1.35, 2.5], lookA: [0, 0.3, 0.1], lookB: [0, 1.35, 0], mmA: 36, mmB: 40 },
  // Behind arc: the hoses, the pump machine, him running away from us
  { t0: 119, t1: 126, posA: [2.5, 1.8, -2.5], posB: [2.9, 1.6, 0.6], lookA: [0.3, 1.2, -0.6], lookB: LOTY, mmA: 28, mmB: 34, arc: 0.5 },
  // Valley, alive: slow dolly in on his face while the run breathes
  { t0: 126, t1: 133, posA: [-1.3, 1.6, 4.4], posB: [-0.55, 1.68, 2.4], lookA: LOTY, lookB: FACE, mmA: 32, mmB: 50 },
  // VALLEY CRANE (133-151): off one scientist, overhead, down on another
  { t0: 133, t1: 151, crane: CRANE_VALLEY },
  // Left telemetry display, pulling out to the room
  { t0: 151, t1: 157, posA: [-1.15, 1.7, -0.7], posB: [-2.2, 1.85, 3.4], lookA: [-1.95, 1.95, -2.5], lookB: [0, 1.25, -0.6], mmA: 40, mmB: 26 },
  // Low lateral track, belt and stride
  { t0: 157, t1: 163, posA: [-2.6, 0.75, 2.0], posB: [-2.55, 0.85, -0.7], lookA: [0, 0.8, 0], lookB: [0, 0.95, 0], mmA: 34, mmB: 38 },
  // The wires again, other side: connector to pump machine
  { t0: 163, t1: 169, back: true, posA: [-1.75, 0.5, -1.5], posB: [-1.25, 0.32, -1.95], lookA: [0.1, -0.06, -0.2], lookB: [0.45, -0.18, -0.9], mmA: 36, mmB: 34 },
  // Wide reset, dollying out
  { t0: 169, t1: 175, posA: [1.2, 1.6, 3.6], posB: [2.8, 2.0, 6.2], lookA: LOTY, lookB: [0, 1.18, -0.7], mmA: 34, mmB: 24 },
  // Rebuild arc in
  { t0: 175, t1: 181, posA: [2.7, 1.5, 3.4], posB: [-0.8, 1.62, 2.6], lookA: LOTY, lookB: [0, 1.42, 0], mmA: 30, mmB: 44, arc: 0.6 },
  // Reaction: left scientist, she knows what's coming
  { t0: 181, t1: 186, sci: 0, posA: [1.6, 1.62, -0.45], posB: [1.32, 1.6, -0.25], lookA: [0, 1.43, 0], lookB: [0, 1.47, 0], mmA: 44, mmB: 54 },
  // Front dolly in on the face, surge loading
  { t0: 186, t1: 191.5, posA: [0.6, 1.6, 4.2], posB: [0.35, 1.7, 2.2], lookA: LOTY, lookB: FACE, mmA: 34, mmB: 52 },
  // Final surge: big sweeping arc with a push
  { t0: 191.5, t1: 199, posA: [-2.9, 1.35, 2.2], posB: [1.5, 1.75, 3.1], lookA: LOTY, lookB: [0, 1.38, 0], mmA: 28, mmB: 38, arc: 0.9 },
  // Pull out wide, everybody still watching him run
  { t0: 199, t1: 205, posA: [1.0, 1.65, 3.2], posB: [-2.4, 2.1, 6.4], lookA: LOTY, lookB: [0, 1.18, -0.7], mmA: 36, mmB: 24 },
  // Over the back-centre scientist's shoulder
  { t0: 205, t1: 211, posA: [-1.85, 1.82, -2.9], posB: [-1.55, 1.74, -2.45], lookA: LOTY, lookB: [0, 1.36, 0], mmA: 36, mmB: 44 },
  // Close on the run, cool-down
  { t0: 211, t1: 217, posA: [-0.95, 1.55, 2.7], posB: [0.55, 1.68, 2.05], lookA: [0, 1.4, 0], lookB: FACE, mmA: 42, mmB: 52, arc: 0.3 },
  // Final crane-ish rise and pull out: the lab, the run, held
  { t0: 217, t1: 230, posA: [0.8, 1.7, 3.4], posB: [0, 3.4, 7.4], lookA: LOTY, lookB: [0, 1.0, -0.8], mmA: 36, mmB: 23 },
];

// One-take: one continuous operator — wide, in, beside the run, up and
// over on the crane's path, down close for 1:18, out, beside, close, wide.
// Front hemisphere only, angular interpolation so it arcs, never cuts
// through a console bank.
const ONE_TAKE: { t: number; pos: V3; look: V3; mm: number }[] = [
  { t: 0, pos: [-3.2, 2.0, 6.6], look: [0, 1.18, -0.7], mm: 24 },
  { t: 16, pos: [0.8, 1.55, 3.4], look: LOTY, mm: 38 },
  { t: 34, pos: [-2.85, 1.36, 0.9], look: LOTY, mm: 36 },
  { t: 52, pos: [-1.4, 1.7, 3.2], look: LOTY, mm: 34 },
  { t: 64, pos: [0.4, 5.9, 4.2], look: [0, 0.65, -0.9], mm: 23 },
  { t: 74, pos: [0.8, 1.7, 2.0], look: FACE, mm: 50 },
  { t: 80, pos: [2.4, 2.6, 6.2], look: [0, 1.15, -0.7], mm: 24 },
  { t: 100, pos: [2.85, 1.38, 0.8], look: LOTY, mm: 36 },
  { t: 130, pos: [-0.7, 1.66, 2.6], look: FACE, mm: 48 },
  { t: 158, pos: [-2.6, 3.6, 4.6], look: [0, 0.9, -0.7], mm: 26 },
  { t: 188, pos: [0.5, 1.68, 2.3], look: FACE, mm: 52 },
  { t: 202, pos: [-2.2, 1.9, 5.4], look: [0, 1.2, -0.6], mm: 26 },
  { t: 228, pos: [0, 3.2, 7.2], look: [0, 1.0, -0.8], mm: 23 },
];

const CABLE_RINGS = 41;
const PORT_MAIN = new THREE.Vector3(1.04, 1.34, -2.28);
const PORT_SECOND = new THREE.Vector3(1.04, 1.08, -2.28);

export class ScientistTestingSimulation implements RoomSimulation {
  public readonly id = 7;

  private camera!: THREE.PerspectiveCamera;
  private subject!: ManActor;
  private scientists: ScientistSlot[] = [];
  private wallMat!: THREE.MeshBasicMaterial;
  private videoScreenMat!: THREE.MeshBasicMaterial;
  private fallbackWallCanvas!: HTMLCanvasElement;
  private fallbackWallCtx!: CanvasRenderingContext2D;
  private fallbackWallTex!: THREE.CanvasTexture;
  private hudLeftCanvas!: HTMLCanvasElement;
  private hudLeftCtx!: CanvasRenderingContext2D;
  private hudLeftTex!: THREE.CanvasTexture;
  private hudRightCanvas!: HTMLCanvasElement;
  private hudRightCtx!: CanvasRenderingContext2D;
  private hudRightTex!: THREE.CanvasTexture;
  private screenCanvases: HTMLCanvasElement[] = [];
  private screenTexs: THREE.CanvasTexture[] = [];
  private beltTex!: THREE.CanvasTexture;
  private scannerPlane!: THREE.Mesh;
  private scannerMat!: THREE.MeshBasicMaterial;
  private examSpot!: THREE.SpotLight;
  private flashLight!: THREE.PointLight;
  private tankLiquid!: THREE.Mesh;
  private lastHudUpdate = -1;
  private maxAniso = 1;
  private runPhase = 0;
  private runSpeed = 1;
  private retroKit!: RetroMaterialKit;
  private butterflies!: HologramButterflySystem;
  private disposables: { dispose(): void }[] = [];

  // The wires
  private hoseMain!: DynamicTube;
  private coreMain!: DynamicTube;
  private hoseSecond!: DynamicTube;
  private coreSecond!: DynamicTube;
  private connector!: THREE.Group;
  private flecks!: THREE.InstancedMesh;
  private cableCurve = new THREE.CatmullRomCurve3(
    Array.from({ length: 6 }, () => new THREE.Vector3()),
  );
  private cableCurve2 = new THREE.CatmullRomCurve3(
    Array.from({ length: 6 }, () => new THREE.Vector3()),
  );
  private cablePoints = Array.from({ length: CABLE_RINGS }, () => new THREE.Vector3());
  private cablePoints2 = Array.from({ length: CABLE_RINGS }, () => new THREE.Vector3());
  private spinePoint = new THREE.Vector3(0, 1.4, 0);
  private backPoint = new THREE.Vector3(0, 1.4, -0.15);
  private spineBone = 'none';

  private _look = new THREE.Vector3();
  private _tmp = new THREE.Vector3();
  private _tmp2 = new THREE.Vector3();
  private _mat4 = new THREE.Matrix4();
  private _quat = new THREE.Quaternion();
  private _scale = new THREE.Vector3();
  private _zAxis = new THREE.Vector3(0, 0, 1);

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
    _isSoftwareGl: boolean,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x0b0a22);
    scene.fog = new THREE.Fog(0x0b0a22, 9, 22);

    const shadowTex = createContactShadowTexture();
    this.retroKit = createRetroMaterials(this.maxAniso);
    this.disposables.push(shadowTex, this.retroKit);

    scene.add(new THREE.HemisphereLight(0xf2a4dc, 0x161238, 0.98));
    const key = new THREE.DirectionalLight(0xffd6ef, 0.95);
    key.position.set(3.5, 6.5, 5.5);
    scene.add(key);

    this.examSpot = new THREE.SpotLight(0xffe0f5, 3.9, 12, Math.PI * 0.24, 0.5, 1.3);
    this.examSpot.position.set(0, 4.3, 1.2);
    this.examSpot.target.position.set(0, 1.0, 0);
    this.examSpot.castShadow = true;
    this.examSpot.shadow.mapSize.set(1024, 1024);
    this.examSpot.shadow.bias = -0.0005;
    scene.add(this.examSpot);
    scene.add(this.examSpot.target);

    this.flashLight = new THREE.PointLight(0xffc864, 0, 10, 1.4);
    this.flashLight.position.set(0.8, 1.8, 2.4);
    scene.add(this.flashLight);

    const metalTex = getSharedBrushedMetalTextures(this.maxAniso);
    const tileTex = getSharedScuffedTileTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowPoolTex = getSharedSoftGlowTexture();

    // Shared everything: one unit box, one unit plane, Japanese retrofuturist kit
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const unitPlane = new THREE.PlaneGeometry(1, 1);
    const floorMat = this.retroKit.oilSlickFloorMat;
    const wallPanelMat = this.retroKit.navyWallMat;
    const steelMat = this.retroKit.chromeMat;
    const trimMat = this.retroKit.brushedGoldMat;
    const consoleMat = this.retroKit.navyLeatherMat;
    const deskTopMat = new THREE.MeshStandardMaterial({
      color: 0x24184a,
      roughness: 0.28,
      metalness: 0.55,
      roughnessMap: metalTex.roughnessMap,
    });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xff2da4 });
    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex, transparent: true, opacity: 0.55, depthWrite: false,
    });
    const cyanPoolMat = new THREE.MeshBasicMaterial({
      map: glowPoolTex, color: 0x3fe8a4, transparent: true, opacity: 0.18,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const screenPoolMat = new THREE.MeshBasicMaterial({
      map: glowPoolTex, color: 0xb64aff, transparent: true, opacity: 0.16,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x0b0d1b, roughness: 0.85, metalness: 0.1 });
    const propShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex, transparent: true, opacity: 0.55, depthWrite: false,
    });
    this.disposables.push(
      unitBox, unitPlane, deskTopMat, glowMat, grimeMat, cyanPoolMat, screenPoolMat, rubberMat, propShadowMat,
    );
    void tileTex;

    const box = (
      parent: THREE.Object3D, mat: THREE.Material,
      w: number, h: number, d: number, x: number, y: number, z: number,
      ry = 0, shadow = false,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(unitBox, mat);
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      if (shadow) { m.castShadow = true; m.receiveShadow = true; }
      parent.add(m);
      return m;
    };
    const plane = (
      parent: THREE.Object3D, mat: THREE.Material,
      w: number, h: number, x: number, y: number, z: number, ry = 0,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(unitPlane, mat);
      m.scale.set(w, h, 1);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      parent.add(m);
      return m;
    };

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(17, 15), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    this.disposables.push(floor.geometry);

    // Lab shell: back, side panels, ceiling (clears CRANE_MAIN max y=6.1) & overhead light fixtures
    box(scene, wallPanelMat, 15, 6.5, 0.15, 0, 3.25, -4.15);
    box(scene, wallPanelMat, 0.15, 6.5, 11, -6.2, 3.25, 0.6);
    box(scene, wallPanelMat, 0.15, 6.5, 11, 6.2, 3.25, 0.6);
    box(scene, wallPanelMat, 14, 0.14, 12, 0, 6.55, 1.0);
    for (let x = -5.4; x <= 5.4; x += 1.8) box(scene, trimMat, 0.05, 6.5, 0.05, x, 3.25, -4.05);
    box(scene, glowMat, 12.4, 0.025, 0.025, 0, 4.55, -4.04);
    // Baseboard trim + corner grime + overhead cable tray & recessed lab lights
    box(scene, trimMat, 12.4, 0.14, 0.06, 0, 0.07, -4.05);
    for (const sx of [-1, 1]) box(scene, trimMat, 0.06, 0.14, 11, sx * 6.1, 0.07, 0.6);
    const backGrime = plane(scene, grimeMat, 12.6, 0.9, 0, 0.004, -3.65);
    backGrime.rotation.x = -Math.PI / 2;
    for (const sx of [-1, 1]) {
      const sg = plane(scene, grimeMat, 11, 0.9, sx * 5.7, 0.004, 0.6, sx * Math.PI / 2);
      sg.rotation.x = -Math.PI / 2;
    }
    const fixtureMat = new THREE.MeshBasicMaterial({ color: 0xff82d2 });
    this.disposables.push(fixtureMat);
    for (const z of [-2.4, 0.4, 3.2]) {
      box(scene, trimMat, 7.6, 0.06, 0.26, 0, 6.45, z);
      box(scene, fixtureMat, 7.2, 0.03, 0.18, 0, 6.41, z);
    }
    // Retrofuturist frosted pink backlit panels, smoked glass partitions, chrome jewelry cables, plaques & butterflies
    addFrostedPinkPanel(scene, this.retroKit, -5.0, 2.75, -3.95, 0, 1.35, 2.35);
    addFrostedPinkPanel(scene, this.retroKit, 5.0, 2.75, -3.95, 0, 1.35, 2.35);
    addSmokedGlassPartition(scene, this.retroKit, -4.7, 1.3, 1.45, Math.PI * 0.28, 1.9, 2.4);
    addSmokedGlassPartition(scene, this.retroKit, 4.7, 1.3, 1.45, -Math.PI * 0.28, 1.9, 2.4);
    addChromeJewelryCables(
      scene,
      [
        new THREE.Vector3(-4.2, 4.5, -3.8),
        new THREE.Vector3(-1.8, 3.9, -3.55),
        new THREE.Vector3(0, 4.3, -3.65),
        new THREE.Vector3(1.8, 3.9, -3.55),
        new THREE.Vector3(4.2, 4.5, -3.8),
      ],
      0.018,
      this.retroKit.chromeMat,
      this.retroKit.brushedGoldMat,
    );
    addRealAlbumPlaques(
      scene,
      [
        { x: -6.08, y: 2.8, z: -2.2, ry: Math.PI / 2, size: 0.78 },
        { x: 6.08, y: 2.8, z: -2.2, ry: -Math.PI / 2, size: 0.78 },
      ],
      assets,
      this.retroKit,
    );
    this.butterflies = addHologramButterflies(scene, 14, [0, 2.15, -0.6], [3.2, 1.1, 2.4], 707);
    for (const sx of [-1, 1]) {
      addElectricalOutlet(scene, sx * 6.1, 0.42, -2.5, -sx * Math.PI / 2);
      addAirVent(scene, sx * 6.1, 4.6, -1.2, -sx * Math.PI / 2, 1.35);
      addFloorCable(
        scene,
        [
          [sx * 4.2, 0.015, -3.4],
          [sx * 3.8, 0.014, -2.6],
          [sx * 3.4, 0.014, -1.85],
        ],
        0.014,
        this.disposables,
      );
    }
    addAirVent(scene, -4.5, 4.8, -4.06, 0, 1.4);
    addAirVent(scene, 4.5, 4.8, -4.06, 0, 1.4);
    // Rubber anti-fatigue mat under treadmill + glow pools under screens & pump tank
    box(scene, rubberMat, 2.5, 0.012, 3.1, 0, 0.006, 0);
    const pumpPool = plane(scene, cyanPoolMat, 2.2, 2.2, 0.85, 0.005, -2.35);
    pumpPool.rotation.x = -Math.PI / 2;
    for (const sx of [-1, 1]) {
      const sp = plane(scene, screenPoolMat, 3.0, 2.2, sx * 3.1, 0.005, -1.1, -sx * 0.52);
      sp.rotation.x = -Math.PI / 2;
    }
    const wallBounce = plane(scene, screenPoolMat, 5.2, 2.4, 0, 0.005, -2.6);
    wallBounce.rotation.x = -Math.PI / 2;
    // Contact shadows under major lab stations
    for (const [cx, cz, sx, sz] of [
      [1.3, -2.62, 1.8, 1.3],
      [-1.95, -2.55, 1.35, 0.75],
      [2.35, -2.6, 1.35, 0.75],
      [-3.35, -1.35, 3.2, 1.25],
      [3.35, -1.35, 3.2, 1.25],
    ] as const) {
      const cs = plane(scene, propShadowMat, sx, sz, cx, 0.003, cz);
      cs.rotation.x = -Math.PI / 2;
    }

    // Video wall, now a mounted screen with room for computers around it
    this.fallbackWallCanvas = document.createElement('canvas');
    this.fallbackWallCanvas.width = 512;
    this.fallbackWallCanvas.height = 256;
    this.fallbackWallCtx = this.fallbackWallCanvas.getContext('2d')!;
    this.fallbackWallTex = new THREE.CanvasTexture(this.fallbackWallCanvas);
    this.fallbackWallTex.colorSpace = THREE.SRGBColorSpace;
    this.wallMat = new THREE.MeshBasicMaterial({ map: assets.videoTexture ?? this.fallbackWallTex, color: 0xc4d2e0 });
    this.videoScreenMat = new THREE.MeshBasicMaterial({ map: assets.videoTexture ?? this.fallbackWallTex });
    this.disposables.push(this.fallbackWallTex, this.wallMat, this.videoScreenMat);
    box(scene, trimMat, 7.9, 3.5, 0.1, 0, 2.78, -3.92);
    plane(scene, this.wallMat, 7.6, 3.2, 0, 2.78, -3.86);

    // Dynamic computer screens (3 small canvases, redrawn with the HUDs)
    const screenMats: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 3; i++) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 160;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.screenCanvases.push(c);
      this.screenTexs.push(tex);
      const m = new THREE.MeshBasicMaterial({ map: tex });
      screenMats.push(m);
      this.disposables.push(tex, m);
    }
    // Server rack face: vents and LEDs, painted once
    const serverCanvas = document.createElement('canvas');
    serverCanvas.width = 128; serverCanvas.height = 256;
    {
      const ctx = serverCanvas.getContext('2d')!;
      ctx.fillStyle = '#11161d'; ctx.fillRect(0, 0, 128, 256);
      for (let r = 0; r < 12; r++) {
        const y = 8 + r * 20.5;
        ctx.fillStyle = '#1b232e'; ctx.fillRect(6, y, 116, 16);
        ctx.fillStyle = '#0a0e13';
        for (let v = 0; v < 7; v++) ctx.fillRect(14 + v * 9, y + 4, 5, 8);
        for (let l = 0; l < 4; l++) {
          ctx.fillStyle = (r * 4 + l) % 5 === 0 ? '#ffb84d' : '#3fe8a4';
          ctx.fillRect(88 + l * 8, y + 6, 4, 4);
        }
      }
    }
    const serverTex = new THREE.CanvasTexture(serverCanvas);
    serverTex.colorSpace = THREE.SRGBColorSpace;
    const serverMat = new THREE.MeshBasicMaterial({ map: serverTex });
    this.disposables.push(serverTex, serverMat);

    const monitor = (
      parent: THREE.Object3D, x: number, y: number, z: number,
      w: number, h: number, mat: THREE.Material, ry = 0, standTo?: number,
    ): void => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = ry;
      parent.add(g);
      box(g, trimMat, w + 0.045, h + 0.045, 0.04, 0, 0, 0);
      plane(g, mat, w, h, 0, 0, 0.023);
      if (standTo !== undefined) {
        const drop = y - standTo;
        box(g, trimMat, 0.045, drop, 0.045, 0, -drop / 2, -0.03);
        box(g, trimMat, 0.24, 0.02, 0.17, 0, -drop + 0.01, 0);
      }
    };

    // Two angled console banks: long desks, two rows of monitors, PC towers,
    // keyboards. Screens face the treadmill so the numbers read on camera.
    let screenPick = 0;
    const nextScreen = (): THREE.Material => {
      screenPick++;
      return screenPick % 5 === 3 ? this.videoScreenMat : screenMats[screenPick % 3];
    };
    const consoleBank = (side: number): void => {
      const g = new THREE.Group();
      g.position.set(side * 3.35, 0, -1.35);
      g.rotation.y = -side * 0.52;
      scene.add(g);
      box(g, deskTopMat, 2.85, 0.05, 0.78, 0, 0.76, 0, 0, true);
      box(g, consoleMat, 2.85, 0.62, 0.06, 0, 0.42, -0.34);
      [-1.32, 1.32].forEach((x) => box(g, consoleMat, 0.06, 0.74, 0.72, x, 0.37, 0));
      box(g, glowMat, 2.85, 0.018, 0.018, 0, 0.8, 0.39);
      // Riser shelf for the top monitor row
      box(g, consoleMat, 2.3, 0.04, 0.3, 0, 1.24, -0.2);
      [-1.1, 1.1].forEach((x) => box(g, trimMat, 0.05, 0.46, 0.05, x, 1.0, -0.2));
      for (let i = 0; i < 4; i++) {
        const x = -1.05 + i * 0.7;
        monitor(g, x, 1.06, -0.12, 0.58, 0.35, nextScreen(), (i - 1.5) * -0.07, 0.79);
        box(g, trimMat, 0.42, 0.018, 0.15, x, 0.8, 0.18); // keyboard
        box(g, trimMat, 0.2, 0.52, 0.46, x + 0.22, 0.27, -0.05); // PC tower
        box(g, glowMat, 0.012, 0.3, 0.012, x + 0.22, 0.3, 0.19);
      }
      for (let i = 0; i < 3; i++) {
        monitor(g, -0.72 + i * 0.72, 1.5, -0.22, 0.6, 0.36, nextScreen(), (i - 1) * -0.06, 1.26);
      }
    };
    consoleBank(-1);
    consoleBank(1);

    // Back workstation row under the video wall
    [-2.55, -1.3, -0.05, 2.55].forEach((x, i) => {
      const g = new THREE.Group();
      g.position.set(x, 0, -3.05);
      scene.add(g);
      box(g, deskTopMat, 1.15, 0.05, 0.62, 0, 0.75, 0, 0, true);
      [-0.52, 0.52].forEach((lx) => box(g, consoleMat, 0.06, 0.73, 0.56, lx, 0.37, 0));
      monitor(g, -0.28, 1.05, -0.1, 0.52, 0.32, nextScreen(), 0.1, 0.78);
      monitor(g, 0.3, 1.05, -0.1, 0.52, 0.32, i === 1 ? this.videoScreenMat : nextScreen(), -0.1, 0.78);
      box(g, trimMat, 0.42, 0.018, 0.15, 0, 0.79, 0.14);
      box(g, trimMat, 0.2, 0.5, 0.44, 0.42, 0.26, -0.02);
    });

    // Server racks flanking the back wall
    [-4.65, -3.95, 3.95, 4.65].forEach((x) => {
      box(scene, trimMat, 0.62, 2.35, 0.55, x, 1.18, -3.35, 0, true);
      plane(scene, serverMat, 0.54, 2.2, x, 1.18, -3.07);
    });
    // And down both side walls, so the overhead reads computers everywhere
    [-1, 1].forEach((side) => {
      [-2.2, -0.6, 1.0].forEach((z) => {
        box(scene, trimMat, 0.55, 2.35, 0.62, side * 5.75, 1.18, z);
        plane(scene, serverMat, 0.54, 2.2, side * 5.46, 1.18, z, -side * Math.PI / 2);
      });
    });

    // Telemetry displays on stands (the old floating HUDs, now real kit)
    this.hudLeftCanvas = document.createElement('canvas');
    this.hudLeftCanvas.width = 512; this.hudLeftCanvas.height = 512;
    this.hudLeftCtx = this.hudLeftCanvas.getContext('2d')!;
    this.hudLeftTex = new THREE.CanvasTexture(this.hudLeftCanvas);
    this.hudLeftTex.colorSpace = THREE.SRGBColorSpace;
    this.hudRightCanvas = document.createElement('canvas');
    this.hudRightCanvas.width = 512; this.hudRightCanvas.height = 512;
    this.hudRightCtx = this.hudRightCanvas.getContext('2d')!;
    this.hudRightTex = new THREE.CanvasTexture(this.hudRightCanvas);
    this.hudRightTex.colorSpace = THREE.SRGBColorSpace;
    const hudLeftMat = new THREE.MeshBasicMaterial({ map: this.hudLeftTex });
    const hudRightMat = new THREE.MeshBasicMaterial({ map: this.hudRightTex });
    this.disposables.push(this.hudLeftTex, this.hudRightTex, hudLeftMat, hudRightMat);
    const displayStand = (x: number, z: number, ry: number, mat: THREE.Material): void => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      scene.add(g);
      box(g, trimMat, 1.14, 1.14, 0.07, 0, 2.02, 0, 0, true);
      plane(g, mat, 1.06, 1.06, 0, 2.02, 0.04);
      [-0.42, 0.42].forEach((lx) => box(g, steelMat, 0.05, 1.5, 0.05, lx, 0.75, -0.05));
      box(g, trimMat, 1.0, 0.05, 0.4, 0, 0.025, 0);
    };
    displayStand(-1.95, -2.55, 0.16, hudLeftMat);
    displayStand(2.35, -2.6, -0.16, hudRightMat);

    // THE PUMP MACHINE: cabinet, live screen, server guts, a translucent
    // reservoir of information goop, and the two hose ports.
    const machine = new THREE.Group();
    machine.position.set(1.3, 0, -2.62);
    scene.add(machine);
    box(machine, consoleMat, 0.9, 1.98, 0.58, 0, 0.99, 0, 0, true);
    box(machine, trimMat, 0.94, 0.07, 0.62, 0, 2.02, 0);
    monitor(machine, 0.05, 1.72, 0.3, 0.62, 0.38, screenMats[0]);
    plane(machine, serverMat, 0.34, 0.85, 0.24, 0.62, 0.3);
    box(machine, glowMat, 0.7, 0.02, 0.02, 0, 1.46, 0.3);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xbfe8d8, transparent: true, opacity: 0.22, roughness: 0.08,
      metalness: 0, depthWrite: false, side: THREE.DoubleSide,
    });
    const goopMat = new THREE.MeshStandardMaterial({
      color: 0x12c978, emissive: 0x065f36, emissiveIntensity: 0.85,
      roughness: 0.16, metalness: 0.05,
    });
    this.disposables.push(glassMat, goopMat);
    const tankGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.92, 20, 1, true);
    const liquidGeo = new THREE.CylinderGeometry(0.155, 0.155, 1, 18);
    const capGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.07, 20);
    this.disposables.push(tankGeo, liquidGeo, capGeo);
    const tank = new THREE.Mesh(tankGeo, glassMat);
    tank.position.set(-0.62, 1.05, 0.12);
    tank.renderOrder = 6;
    machine.add(tank);
    this.tankLiquid = new THREE.Mesh(liquidGeo, goopMat);
    this.tankLiquid.position.set(-0.62, 0.95, 0.12);
    machine.add(this.tankLiquid);
    [0.56, 1.54].forEach((y) => {
      const cap = new THREE.Mesh(capGeo, steelMat);
      cap.position.set(-0.62, y, 0.12);
      machine.add(cap);
    });
    box(machine, steelMat, 0.3, 0.06, 0.06, -0.45, 1.54, 0.12);
    // Hose ports: heavy sockets the cables physically plug into
    const socketGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.18, 16);
    const collarGeo = new THREE.TorusGeometry(0.082, 0.02, 10, 20);
    this.disposables.push(socketGeo, collarGeo);
    [PORT_MAIN, PORT_SECOND].forEach((p, i) => {
      const s = new THREE.Mesh(socketGeo, steelMat);
      s.scale.setScalar(i === 0 ? 1 : 0.72);
      s.rotation.x = Math.PI / 2;
      s.position.set(p.x - 1.3, p.y, p.z + 2.62 - 0.05);
      machine.add(s);
      const c = new THREE.Mesh(collarGeo, glowMat);
      c.scale.setScalar(i === 0 ? 1 : 0.72);
      c.position.set(p.x - 1.3, p.y, p.z + 2.62 + 0.03);
      machine.add(c);
    });

    // Treadmill: low deck, moving belt, glowing edges, motor hood. No tall
    // rails eating his legs, nothing else in the middle of the room.
    const beltCanvas = document.createElement('canvas');
    beltCanvas.width = 128; beltCanvas.height = 128;
    {
      const ctx = beltCanvas.getContext('2d')!;
      ctx.fillStyle = '#15181d'; ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#232932'; ctx.fillRect(0, 0, 128, 7);
      ctx.fillStyle = 'rgba(63,232,164,0.5)'; ctx.fillRect(61, 18, 6, 34);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      for (let y = 16; y < 128; y += 16) ctx.fillRect(6, y, 116, 2);
    }
    this.beltTex = new THREE.CanvasTexture(beltCanvas);
    this.beltTex.colorSpace = THREE.SRGBColorSpace;
    this.beltTex.wrapS = THREE.RepeatWrapping;
    this.beltTex.wrapT = THREE.RepeatWrapping;
    this.beltTex.repeat.set(1, 4);
    const beltMat = new THREE.MeshStandardMaterial({ map: this.beltTex, roughness: 0.7, metalness: 0.1 });
    this.disposables.push(this.beltTex, beltMat);
    box(scene, trimMat, 1.06, 0.09, 2.35, 0, 0.045, 0, 0, true);
    const belt = plane(scene, beltMat, 0.78, 2.2, 0, 0.093, 0);
    belt.rotation.x = -Math.PI / 2;
    [-0.47, 0.47].forEach((x) => box(scene, glowMat, 0.025, 0.02, 2.3, x, 0.095, 0));
    box(scene, consoleMat, 1.06, 0.2, 0.34, 0, 0.1, 1.28, 0, true); // motor hood
    const ringGeo = new THREE.RingGeometry(1.72, 1.78, 64);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x3fe8a4, transparent: true, opacity: 0.35, depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.006;
    scene.add(ring);
    this.disposables.push(ringGeo, ringMat);

    const shMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.65, depthWrite: false });
    const shGeo = new THREE.PlaneGeometry(0.95, 0.95);
    this.disposables.push(shMat, shGeo);

    // The test subject, on the belt, facing the room's front
    this.subject = new ManActor(assets, this.maxAniso);
    this.subject.root.position.set(0, 0.09, 0);
    this.subject.root.rotation.y = 0;
    scene.add(this.subject.root);
    const subjectShadow = new THREE.Mesh(shGeo, shMat);
    subjectShadow.rotation.x = -Math.PI / 2;
    subjectShadow.position.set(0, 0.1, 0);
    scene.add(subjectShadow);

    // 3 lady scientists in an arc, every one of them facing him
    const sciSpecs: { slot: 'scientist1' | 'scientist2' | 'scientist3'; x: number; z: number }[] = [
      { slot: 'scientist1', x: -1.88, z: -0.62 },
      { slot: 'scientist2', x: -0.98, z: -1.92 },
      { slot: 'scientist3', x: 1.94, z: -0.68 },
    ];
    sciSpecs.forEach((sc, idx) => {
      const actor = new ManActor(assets, this.maxAniso, {
        female: true, labCoat: true, modelSlot: sc.slot, cloneMaterials: true,
      });
      const yaw = Math.atan2(0 - sc.x, 0 - sc.z); // squared to him from frame one
      actor.root.position.set(sc.x, 0, sc.z);
      actor.root.rotation.y = yaw;
      scene.add(actor.root);
      const shadow = new THREE.Mesh(shGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(sc.x, 0.004, sc.z);
      scene.add(shadow);
      this.scientists.push({
        actor, shadow,
        basePos: new THREE.Vector3(sc.x, 0, sc.z),
        phaseOffset: idx * 1.15,
        currentYaw: yaw,
      });
    });

    // THE WIRES. Translucent heavy hoses, glossy viscous cores, data flecks.
    const hoseMat = new THREE.MeshPhysicalMaterial({
      color: 0xd8f2e6, transparent: true, opacity: 0.17, roughness: 0.12,
      metalness: 0, depthWrite: false, side: THREE.DoubleSide,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x07b45f, emissive: 0x045c30, emissiveIntensity: 0.75,
      roughness: 0.14, metalness: 0.05,
    });
    const core2Mat = new THREE.MeshStandardMaterial({
      color: 0x079e8e, emissive: 0x034f47, emissiveIntensity: 0.75,
      roughness: 0.14, metalness: 0.05,
    });
    this.disposables.push(hoseMat, coreMat, core2Mat);
    this.coreMain = new DynamicTube(CABLE_RINGS, 12, coreMat);
    this.hoseMain = new DynamicTube(CABLE_RINGS, 12, hoseMat);
    this.coreSecond = new DynamicTube(CABLE_RINGS, 10, core2Mat);
    this.hoseSecond = new DynamicTube(CABLE_RINGS, 10, hoseMat);
    this.hoseMain.mesh.renderOrder = 6;
    this.hoseSecond.mesh.renderOrder = 6;
    scene.add(this.coreMain.mesh, this.hoseMain.mesh, this.coreSecond.mesh, this.hoseSecond.mesh);
    this.disposables.push(this.hoseMain, this.coreMain, this.hoseSecond, this.coreSecond);

    // Bubbles + data flecks riding inside the main hose
    const fleckGeo = new THREE.SphereGeometry(1, 10, 8);
    const fleckMat = new THREE.MeshStandardMaterial({
      roughness: 0.1, metalness: 0.1, emissive: 0x222222, emissiveIntensity: 0.6,
    });
    this.flecks = new THREE.InstancedMesh(fleckGeo, fleckMat, 46);
    this.flecks.frustumCulled = false;
    this.flecks.renderOrder = 5;
    const fleckColors = [0xeafff2, 0x9ff5c8, 0xffffff, 0x8fe8ff, 0xc9ffe0];
    for (let i = 0; i < 46; i++) {
      this.flecks.setColorAt(i, new THREE.Color(fleckColors[i % fleckColors.length]));
    }
    scene.add(this.flecks);
    this.disposables.push(fleckGeo, fleckMat);

    // Back connector: harness plate seated on his back, two heavy sockets
    // with glowing collars and a little glass chamber of goop where the
    // main hose plugs in. Positioned from the spine bone every frame.
    this.connector = new THREE.Group();
    scene.add(this.connector);
    box(this.connector, trimMat, 0.21, 0.27, 0.055, 0, 0, 0);
    box(this.connector, consoleMat, 0.17, 0.23, 0.03, 0, 0, -0.035);
    box(this.connector, glowMat, 0.13, 0.016, 0.012, 0, 0.1, -0.055);
    const socket = new THREE.Mesh(socketGeo, steelMat);
    socket.scale.setScalar(0.8);
    socket.rotation.x = Math.PI / 2;
    socket.position.set(0, 0.045, -0.095);
    this.connector.add(socket);
    const collar = new THREE.Mesh(collarGeo, glowMat);
    collar.scale.setScalar(0.82);
    collar.position.set(0, 0.045, -0.155);
    this.connector.add(collar);
    const chamberGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.07, 16);
    this.disposables.push(chamberGeo);
    const chamber = new THREE.Mesh(chamberGeo, goopMat);
    chamber.rotation.x = Math.PI / 2;
    chamber.position.set(0, 0.045, -0.13);
    this.connector.add(chamber);
    const socket2 = new THREE.Mesh(socketGeo, steelMat);
    socket2.scale.setScalar(0.58);
    socket2.rotation.x = Math.PI / 2;
    socket2.position.set(0.02, -0.1, -0.085);
    this.connector.add(socket2);
    const collar2 = new THREE.Mesh(collarGeo, glowMat);
    collar2.scale.setScalar(0.6);
    collar2.position.set(0.02, -0.1, -0.135);
    this.connector.add(collar2);

    const scanGeo = new THREE.PlaneGeometry(1.15, 0.014);
    this.scannerMat = new THREE.MeshBasicMaterial({
      color: 0x76e8b8, transparent: true, opacity: 0.6,
      side: THREE.DoubleSide, depthWrite: false,
    });
    this.scannerPlane = new THREE.Mesh(scanGeo, this.scannerMat);
    this.scannerPlane.position.set(0, 1.0, 0.3);
    scene.add(this.scannerPlane);
    this.disposables.push(scanGeo, this.scannerMat);

    camera.position.set(-3.6, 2.15, 7.0);
    camera.lookAt(0, 1.15, -0.7);
  }

  onAssetsChanged(assets: AssetStore): void {
    const tex = assets.videoTexture ?? this.fallbackWallTex;
    this.wallMat.map = tex;
    this.wallMat.needsUpdate = true;
    this.videoScreenMat.map = tex;
    this.videoScreenMat.needsUpdate = true;
    this.subject.rebuildVisual(this.maxAniso);
    this.scientists.forEach((s) => s.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const targetTex = assets.videoTexture ?? this.fallbackWallTex;
    if (this.wallMat.map !== targetTex) {
      this.wallMat.map = targetTex;
      this.wallMat.needsUpdate = true;
      this.videoScreenMat.map = targetTex;
      this.videoScreenMat.needsUpdate = true;
    }
    if (!assets.videoTexture) this.drawProgrammingWallSignal(song);

    // ---- just running, the whole song -----------------------------------
    const run = runState(t, song);
    this.runSpeed = run.speed;
    this.runPhase += dt * run.speed;
    this.subject.root.position.set(0, 0.09, 0);
    this.subject.root.rotation.y = 0;
    this.subject.setPose(
      {
        breath: 0.3 + song.beatPulse * 0.45,
        // He leans into the run as it gets faster; the clip does the rest.
        torsoLeanDeg: THREE.MathUtils.clamp((run.speed - 0.85) * 8, 0, 6),
        headPitchDeg: -2 + song.climaxFactor * 4,
        headYawDeg: 0,
        clipKind: 'running',
        clipPhaseOffset: 0.42,
        gestureMode: 'run', // procedural fallback only; the splat runs the clip
        gesturePhase: this.runPhase,
        gestureIntensity: 0.9,
        stripHorizontalRootMotion: true,
      },
      dt * run.speed,
    );
    this.beltTex.offset.y -= dt * run.speed * 2.6;

    // ---- the wires, really attached --------------------------------------
    this.updateCables(song, dt);

    // ---- scientists, facing him ------------------------------------------
    const admiration = clamp01(
      0.22 + clamp01(t / 78) * 0.5 + song.intensity * 0.22 +
        song.climaxFactor * 0.45 + song.surgeFactor * 0.3 - song.valleyFactor * 0.28,
    );
    const nodEnv = Math.max(envOf(t, NOD_BURSTS, 0.9), song.climaxFactor * 0.7);
    for (let i = 0; i < this.scientists.length; i++) {
      const sc = this.scientists[i];
      // A small step IN toward him as he outperforms the model; never back,
      // never sideways, never enough to reach the belt or the hoses.
      const toSubject = this._tmp.set(-sc.basePos.x, 0, -sc.basePos.z).normalize();
      const stepIn = 0.05 + admiration * 0.17 + song.climaxFactor * 0.07;
      const px = sc.basePos.x + toSubject.x * stepIn;
      const pz = sc.basePos.z + toSubject.z * stepIn;
      sc.actor.root.position.set(px, 0, pz);
      sc.shadow.position.set(px, 0.004, pz);

      // Body squared to him, every frame. No exchanges, no turn-aways.
      const yawToSubject = Math.atan2(0 - px, 0 - pz);
      sc.currentYaw += wrapAngle(yawToSubject - sc.currentYaw) * 0.12;
      sc.actor.root.rotation.y = sc.currentYaw;

      const lean = 3 + admiration * 7 + song.climaxFactor * 5;
      const nod =
        Math.sin(t * (Math.PI / 0.606061) + sc.phaseOffset) *
        (1.5 + nodEnv * 5.5) * (0.35 + nodEnv * 0.65);
      const handToChest = i === 1 ? envOf(t, HAND_TO_CHEST, 1.0) : 0;
      const pointing = envOf(t, POINT_WINDOWS[i], 0.8);
      const gesture: GestureMode =
        handToChest > 0.35 ? 'beatChest'
        : pointing > 0.35 ? 'point'
        : i === 2 ? 'count' // right scientist works her tablet between points
        : 'none';

      sc.actor.setPose(
        {
          torsoLeanDeg: lean,
          torsoYawDeg: 0,
          headYawDeg: 0, // head on him; the alert idle's own drift is ~3 degrees
          headPitchDeg: -lean * 0.45 + nod,
          headRollDeg: (i === 0 ? -1 : 1) * admiration * 4.5,
          browExpr: admiration * 0.7 + song.climaxFactor * 0.3,
          eyeClosed: -admiration * 0.22 - song.climaxFactor * 0.13,
          jawDeg: handToChest * 3.5 + song.climaxFactor * 1.5,
          breath: 0.2 + admiration * 0.35 + song.beatPulse * 0.2,
          shoulderBounce: song.beatPulse * admiration * 0.35,
          gestureMode: gesture,
          gesturePhase: handToChest > 0.35 ? 0.6 : t * 1.4,
          gestureIntensity: 0.5,
          clipKind: 'standingIdle', // planted guard: this clip cannot turn her
          clipPhaseOffset: sc.phaseOffset,
          stripHorizontalRootMotion: true,
          brightness: 0.9 + song.beatPulse * 0.1,
          idleSeed: 700 + i,
          idleAmount: 0.62 * (1 - admiration * 0.3),
          idleStyle: 'alert',
        },
        dt,
      );
    }

    // Scanner line + found-footage flash
    const scanPhase = Math.sin(t * 0.92) * 0.5 + 0.5;
    this.scannerPlane.position.set(0, 0.2 + scanPhase * 1.66, 0.32);
    this.scannerMat.opacity = 0.32 + song.climaxFactor * 0.5;
    const isFlashBar = !song.isSilence && song.valleyFactor < 0.4 && song.barIndex % 2 === 1 && song.barIndex >= 2;
    const flashDecay = isFlashBar ? Math.exp(-song.barFrac * 18) * (0.4 + song.intensity * 0.7) : 0;
    this.flashLight.intensity = flashDecay * 3.6;
    this.butterflies.update(t, song.beatPulse);

    if (Math.abs(t - this.lastHudUpdate) > 0.07) {
      this.lastHudUpdate = t;
      this.drawHudLeft(song, run.label);
      this.drawHudRight(song);
      this.drawComputerScreens(song);
    }

    // ---- camera -----------------------------------------------------------
    const { mm, roll } = cameraMode === 'one-take' ? this.oneTake(t) : this.sequence(t);
    // Handheld life on top of the moves, small enough that dollies and the
    // crane still read smooth; a little more breath at the climax.
    if (!song.isSilence) {
      const amp = 0.012 + song.climaxFactor * 0.02;
      this.camera.position.x += Math.sin(t * 1.7) * amp + Math.sin(t * 0.62) * amp * 1.4;
      this.camera.position.y += Math.sin(t * 2.3 + 1.2) * amp * 0.7;
    }
    this.camera.lookAt(this._look);
    this.camera.rotation.z += roll + (song.isSilence ? 0 : Math.sin(t * 1.1) * 0.005);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // Diagnostics for the render-proof harness (bone, cable ends, facing).
    (window as unknown as Record<string, unknown>).__scene7 = {
      t, speed: +run.speed.toFixed(3), label: run.label, bone: this.spineBone,
      spine: this.spinePoint.toArray().map((v) => +v.toFixed(3)),
      back: this.backPoint.toArray().map((v) => +v.toFixed(3)),
      cableStart: this.cablePoints[0].toArray().map((v) => +v.toFixed(3)),
      cableEnd: this.cablePoints[CABLE_RINGS - 1].toArray().map((v) => +v.toFixed(3)),
      cam: this.camera.position.toArray().map((v) => +v.toFixed(2)),
      sciYaw: this.scientists.map((s) => +THREE.MathUtils.radToDeg(s.currentYaw).toFixed(1)),
    };

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._look),
      aperture: 0.08,
      exposure: 1.04 + flashDecay * 0.22,
      foundFootage: 0.66,
    };
  }

  /**
   * The wires. Endpoint = the measured world position of his real spine
   * bone, read after the running clip is posed this frame — no authored
   * anchor, no gap, no cheat. The harness plate is seated half into his
   * back at that point, the hoses leave its sockets with heavy sag and a
   * lagging sway, and plug into the pump machine. Goop slugs and flecks
   * travel machine -> back.
   */
  private updateCables(song: SongState, dt: number): void {
    const t = song.time;
    let spine: THREE.Vector3 | null = null;
    for (const name of ['spine_04', 'spine_03', 'Spine2', 'spine_05']) {
      spine = this.subject.getBoneWorldPosition(name, this._tmp);
      if (spine) { this.spineBone = name; break; }
    }
    if (spine) {
      this.spinePoint.copy(spine);
    } else {
      // No vsplat loaded (procedural fallback): bob with the run phase.
      this.spineBone = 'fallback';
      this.spinePoint.set(0, 1.42 + Math.abs(Math.sin(this.runPhase * 7.8)) * 0.05, 0);
    }
    // He faces +Z the whole scene, so his back is -Z of the spine bone.
    // 0.115m puts the plate's front face inside the torso surface, seated.
    this.backPoint.set(this.spinePoint.x, this.spinePoint.y + 0.02, this.spinePoint.z - 0.115);
    this.connector.position.copy(this.backPoint);
    // The plate pitches a little with his running lean, like kit strapped on.
    this.connector.rotation.x = -THREE.MathUtils.clamp((this.runSpeed - 0.85) * 0.14, 0, 0.1);

    const phase = pumpPhase(t);
    const pump = 0.55 + song.intensity * 0.55 + song.climaxFactor * 0.85 + song.surgeFactor * 0.4;
    // Reservoir level breathes with the pump strokes.
    const level = 0.72 + Math.sin(phase * Math.PI * 2) * 0.035 * pump - song.climaxFactor * 0.08;
    this.tankLiquid.scale.y = level;
    this.tankLiquid.position.y = 0.6 + level / 2;
    void dt;

    // Heavy cable sway: slow, lagging the stride, bigger when he runs hard.
    const swayAmp = 0.035 + (this.runSpeed - 0.7) * 0.07;
    const swayX = Math.sin(this.runPhase * 6.4 - 1.1) * swayAmp;
    const swayY = Math.cos(this.runPhase * 6.4 - 1.6) * swayAmp * 0.55;

    const buildCurve = (
      curve: THREE.CatmullRomCurve3,
      points: THREE.Vector3[],
      socket: THREE.Vector3,
      port: THREE.Vector3,
      sag: number,
      bow: number,
      swayScale: number,
    ): void => {
      const p = curve.points;
      p[0].copy(socket);
      // Leaves the socket straight back before the weight takes it
      p[1].set(socket.x + 0.13, socket.y - 0.03, socket.z - 0.34);
      p[2].set(
        socket.x + 0.6 + bow + swayX * swayScale,
        Math.max(0.72, socket.y - sag) + swayY * swayScale,
        -0.95,
      );
      p[3].set(
        0.9 + bow + swayX * 1.5 * swayScale,
        Math.max(0.6, socket.y - sag - 0.16) + swayY * 1.3 * swayScale,
        -1.68,
      );
      p[4].set(port.x - 0.04, port.y - 0.14, port.z + 0.34);
      p[5].copy(port);
      for (let i = 0; i < CABLE_RINGS; i++) curve.getPoint(i / (CABLE_RINGS - 1), points[i]);
      // CatmullRom passes through its end keys, but pin them anyway: the
      // cable start IS the socket on his back, exactly, every frame.
      points[0].copy(socket);
      points[CABLE_RINGS - 1].copy(port);
    };

    const socketMain = this._tmp.set(
      this.backPoint.x, this.backPoint.y + 0.045, this.backPoint.z - 0.14,
    ).clone();
    const socketSecond = new THREE.Vector3(
      this.backPoint.x + 0.02, this.backPoint.y - 0.1, this.backPoint.z - 0.11,
    );
    buildCurve(this.cableCurve, this.cablePoints, socketMain, PORT_MAIN, 0.42, 0, 1);
    buildCurve(this.cableCurve2, this.cablePoints2, socketSecond, PORT_SECOND, 0.52, 0.13, 1.25);

    // Thick: ~10cm main hose, ~6.5cm second. The core swells hard as a slug
    // passes, the hose wall swells with it; ends stay socket-sized.
    const swell = (u: number, slugs: number, ph: number): number =>
      slugAt(u, ph, slugs) * Math.sin(Math.min(1, Math.min(u, 1 - u) * 6) * Math.PI * 0.5);
    this.coreMain.update(this.cablePoints, (u) => 0.036 * (1 + swell(u, 3, phase) * 0.52 * pump));
    this.hoseMain.update(this.cablePoints, (u) => 0.052 * (1 + swell(u, 3, phase) * 0.3 * pump));
    this.coreSecond.update(this.cablePoints2, (u) => 0.023 * (1 + swell(u, 4, phase * 1.15 + 0.4) * 0.5 * pump));
    this.hoseSecond.update(this.cablePoints2, (u) => 0.034 * (1 + swell(u, 4, phase * 1.15 + 0.4) * 0.28 * pump));

    // Bubbles and data flecks, carried by the goop into him. Each rides the
    // exact curve at its own depth in the liquid; speed follows the pump.
    for (let i = 0; i < 46; i++) {
      const seed = i / 46;
      const u = ((seed - phase * 0.34) % 1 + 1) % 1;
      const f = u * (CABLE_RINGS - 1);
      const r0 = Math.min(CABLE_RINGS - 2, Math.floor(f));
      this._tmp.lerpVectors(this.cablePoints[r0], this.cablePoints[r0 + 1], f - r0);
      this._tmp2.subVectors(this.cablePoints[r0 + 1], this.cablePoints[r0]).normalize();
      // Sit in the liquid, off-axis, slowly tumbling round the core
      const ang = seed * 40 + t * (0.6 + (i % 5) * 0.22);
      const off = 0.02 + (i % 3) * 0.008;
      this._tmp.x += Math.cos(ang) * off;
      this._tmp.y += Math.sin(ang) * off * 0.8;
      const bubble = i % 3 !== 2;
      const s = bubble ? 0.006 + (i % 4) * 0.0022 : 0.0055;
      this._quat.setFromUnitVectors(this._zAxis, this._tmp2);
      // Flecks stretch along the flow; bubbles stay round
      this._scale.set(s, s, bubble ? s : s * 2.6);
      this._mat4.compose(this._tmp, this._quat, this._scale);
      this.flecks.setMatrixAt(i, this._mat4);
    }
    this.flecks.instanceMatrix.needsUpdate = true;
  }

  private sequence(t: number): { mm: number; roll: number } {
    const s = SHOTS.find((x) => t >= x.t0 && t < x.t1) ?? SHOTS[SHOTS.length - 1];
    if (s.crane) {
      const state = s.crane.evaluate(t, this.camera.position, this._look);
      return { mm: state.mm, roll: THREE.MathUtils.degToRad(state.rollDeg) };
    }
    const u = clamp01((t - s.t0) / (s.t1 - s.t0));
    const e = u * u * (3 - 2 * u); // smooth and gradual, not sluggish
    const lerp = THREE.MathUtils.lerp;
    const pos: V3 = [
      lerp(s.posA![0], s.posB![0], e),
      lerp(s.posA![1], s.posB![1], e),
      lerp(s.posA![2], s.posB![2], e),
    ];
    const look: V3 = [
      lerp(s.lookA![0], s.lookB![0], e),
      lerp(s.lookA![1], s.lookB![1], e),
      lerp(s.lookA![2], s.lookB![2], e),
    ];
    if (s.sci !== undefined) {
      // Anchored reaction: in front of her, in the direction she is facing
      // him, so we get her face and he is the reason for it.
      const root = this.scientists[s.sci].actor.root.position;
      const facing = this._tmp.set(-root.x, 0, -root.z).normalize();
      const side = this._tmp2.set(-facing.z, 0, facing.x);
      this.camera.position.copy(root)
        .addScaledVector(facing, pos[0])
        .addScaledVector(side, pos[2]);
      this.camera.position.y = pos[1];
      this._look.set(root.x + look[0], look[1], root.z + look[2]);
    } else if (s.back) {
      this.camera.position.set(
        this.backPoint.x + pos[0], this.backPoint.y + pos[1], this.backPoint.z + pos[2],
      );
      this._look.set(
        this.backPoint.x + look[0], this.backPoint.y + look[1], this.backPoint.z + look[2],
      );
    } else {
      this.camera.position.set(pos[0], pos[1], pos[2]);
      if (s.arc) {
        const radial = this._tmp.set(pos[0], 0, pos[2]);
        if (radial.lengthSq() > 0.01) {
          this.camera.position.addScaledVector(
            radial.normalize(), Math.sin(u * Math.PI) * s.arc,
          );
        }
      }
      this._look.set(look[0], look[1], look[2]);
    }
    return { mm: lerp(s.mmA!, s.mmB!, e), roll: 0 };
  }

  private oneTake(t: number): { mm: number; roll: number } {
    let a = ONE_TAKE[0];
    let b = ONE_TAKE[ONE_TAKE.length - 1];
    for (let i = 0; i < ONE_TAKE.length - 1; i++) {
      if (t >= ONE_TAKE[i].t && t <= ONE_TAKE[i + 1].t) { a = ONE_TAKE[i]; b = ONE_TAKE[i + 1]; break; }
    }
    if (t <= ONE_TAKE[0].t) b = a;
    if (t >= ONE_TAKE[ONE_TAKE.length - 1].t) a = b;
    const u = clamp01((t - a.t) / Math.max(0.001, b.t - a.t));
    const e = u * u * (3 - 2 * u);
    const angA = Math.atan2(a.pos[0], a.pos[2]);
    const angB = Math.atan2(b.pos[0], b.pos[2]);
    const ang = angA + wrapAngle(angB - angA) * e;
    const rad = THREE.MathUtils.lerp(Math.hypot(a.pos[0], a.pos[2]), Math.hypot(b.pos[0], b.pos[2]), e);
    this.camera.position.set(
      Math.sin(ang) * rad,
      THREE.MathUtils.lerp(a.pos[1], b.pos[1], e),
      Math.cos(ang) * rad,
    );
    this._look.set(
      THREE.MathUtils.lerp(a.look[0], b.look[0], e),
      THREE.MathUtils.lerp(a.look[1], b.look[1], e),
      THREE.MathUtils.lerp(a.look[2], b.look[2], e),
    );
    return { mm: THREE.MathUtils.lerp(a.mm, b.mm, e), roll: 0 };
  }

  private drawProgrammingWallSignal(song: SongState): void {
    const ctx = this.fallbackWallCtx;
    const w = 512;
    const h = 256;
    ctx.fillStyle = '#07090d';
    ctx.fillRect(0, 0, w, h);
    const bars = 24;
    const bw = w / bars;
    for (let i = 0; i < bars; i++) {
      const mag =
        (0.25 + 0.75 * Math.abs(Math.sin(i * 0.55 + song.time * 3.8))) *
        (0.3 + song.intensity * 0.7 + song.beatPulse * 0.35);
      const lum = Math.floor(40 + clamp01(mag) * 195);
      ctx.fillStyle = `rgb(${lum},${lum + 4},${lum + 8})`;
      const bh = h * clamp01(mag) * 0.85;
      ctx.fillRect(i * bw + 2, (h - bh) * 0.5, bw - 4, bh);
    }
    this.fallbackWallTex.needsUpdate = true;
  }

  /** The console monitors: gait, vitals, and the goop pump itself. */
  private drawComputerScreens(song: SongState): void {
    const t = song.time;
    const speed = this.runSpeed;
    const phase = pumpPhase(t);
    this.screenCanvases.forEach((canvas, kind) => {
      const ctx = canvas.getContext('2d')!;
      const w = 256;
      const h = 160;
      ctx.fillStyle = '#04120c';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(72,214,148,0.5)';
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#6cf4b6';
      ctx.font = 'bold 13px monospace';
      if (kind === 0) {
        ctx.fillText('GAIT // TREADMILL', 14, 24);
        ctx.fillStyle = '#caffea';
        ctx.font = 'bold 26px monospace';
        ctx.fillText(`${(speed * 13.5).toFixed(1)} KM/H`, 14, 58);
        ctx.font = '12px monospace';
        ctx.fillStyle = '#a4ffd4';
        ctx.fillText(`CADENCE ${Math.round(speed * 168)} SPM`, 14, 78);
        ctx.strokeStyle = '#7bffc4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 14; x < w - 14; x += 3) {
          const u = (x - 14) / (w - 28);
          const y = 122 - Math.abs(Math.sin(u * 18 + t * speed * 7)) * (16 + song.intensity * 22);
          if (x === 14) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (kind === 1) {
        ctx.fillText('VITALS // SUBJECT 07', 14, 24);
        const rows: [string, number, string][] = [
          ['HR', 0.45 + song.intensity * 0.55, `${Math.round(78 + song.intensity * 96)}`],
          ['VO2', 0.5 + song.intensity * 0.48, `${(48 + song.intensity * 46).toFixed(0)}`],
          ['O2', 0.92 - song.climaxFactor * 0.06, `${Math.round(99 - song.climaxFactor * 3)}%`],
          ['LOAD', clamp01((speed - 0.6) / 0.9), `${Math.round(clamp01((speed - 0.6) / 0.9) * 100)}%`],
        ];
        rows.forEach(([name, v, val], i) => {
          const y = 52 + i * 27;
          ctx.font = 'bold 12px monospace';
          ctx.fillStyle = '#7ae7b2';
          ctx.fillText(name, 14, y);
          ctx.fillStyle = 'rgba(30,74,54,0.7)';
          ctx.fillRect(66, y - 10, 128, 11);
          ctx.fillStyle = song.climaxFactor > 0.4 ? '#a8ffd2' : '#40c286';
          ctx.fillRect(66, y - 10, 128 * clamp01(v), 11);
          ctx.fillStyle = '#caffea';
          ctx.fillText(val, 202, y);
        });
      } else {
        ctx.fillText('INFUSION // INFORMATION', 14, 24);
        ctx.fillStyle = '#caffea';
        ctx.font = 'bold 20px monospace';
        const flow = 0.8 + song.intensity * 1.6 + song.climaxFactor * 2.4;
        ctx.fillText(`${flow.toFixed(2)} L/MIN`, 14, 52);
        // The hose in cross-section, slugs travelling the same way as the real one
        ctx.fillStyle = 'rgba(30,74,54,0.55)';
        ctx.fillRect(14, 78, w - 28, 22);
        for (let x = 14; x < w - 14; x += 4) {
          const u = 1 - (x - 14) / (w - 28); // left = him
          const s = slugAt(u, phase, 3);
          ctx.fillStyle = `rgba(${40 + s * 90},${190 + s * 65},${120 + s * 60},${0.35 + s * 0.65})`;
          const hh = 7 + s * 15;
          ctx.fillRect(x, 89 - hh / 2, 3.5, hh);
        }
        ctx.font = '11px monospace';
        ctx.fillStyle = '#a4ffd4';
        ctx.fillText(song.climaxFactor > 0.4 ? 'PUMP: OVERDRIVE >>> SUBJECT' : 'PUMP: NOMINAL >>> SUBJECT', 14, 128);
        ctx.fillText(`TRAITS ${song.time >= 77.6 ? '12/12 LOCKED' : `${Math.floor(clamp01(t / 77.6) * 12)}/12`}`, 14, 146);
      }
      this.screenTexs[kind].needsUpdate = true;
    });
  }

  private drawHudLeft(song: SongState, runLabel: string): void {
    const ctx = this.hudLeftCtx;
    const w = 512;
    const h = 512;
    ctx.fillStyle = '#04100c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = song.climaxFactor > 0.3 ? 'rgba(130, 255, 210, 0.9)' : 'rgba(72, 214, 148, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, w - 32, h - 32);

    ctx.fillStyle = '#6cf4b6';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('MK-U LAB // RUN TELEMETRY', 36, 56);
    ctx.font = '15px monospace';
    ctx.fillStyle = '#a4ffd4';
    ctx.fillText(`PHASE: ${runLabel}`, 36, 88);
    ctx.fillText(`BELT: ${(this.runSpeed * 13.5).toFixed(1)} KM/H  CADENCE: ${Math.round(this.runSpeed * 168)} SPM`, 36, 114);
    ctx.fillText(`HR: ${Math.round(78 + song.intensity * 96)} BPM   VO2: ${(48 + song.intensity * 46).toFixed(1)}`, 36, 140);

    // The score the team is reacting to: climbs with the run, never resets,
    // goes off their model at 1:18 and stays there.
    const score = Math.min(
      99.9,
      61 + clamp01(song.time / 78) * 35 + smoothstep(74, 78, song.time) * 3.4 +
        song.surgeFactor * 1.6 + song.beatPulse * 0.2,
    );
    const verdict =
      score >= 98.5 ? 'OFF MODEL' : score >= 92 ? 'EXCEPTIONAL' : score >= 80 ? 'ABOVE MODEL' : 'BASELINE+';
    ctx.font = 'bold 19px monospace';
    ctx.fillStyle = score >= 98.5 ? '#ffffff' : '#caffea';
    ctx.fillText(`PERFORMANCE ${score.toFixed(1)} / 100  ${verdict}`, 36, 172);
    ctx.fillStyle = 'rgba(30, 74, 54, 0.65)';
    ctx.fillRect(36, 180, w - 72, 8);
    ctx.fillStyle = '#78ffc0';
    ctx.fillRect(36, 180, ((w - 72) * score) / 100, 8);

    ctx.strokeStyle = '#7bffc4';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let x = 36; x < w - 36; x += 4) {
      const u = (x - 36) / (w - 72);
      const wave =
        Math.sin(u * 26 + song.time * 9.5) * (11 + song.intensity * 26) +
        Math.cos(u * 62 - song.time * 14) * 9;
      const y = 240 + wave;
      if (x === 36) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(98, 236, 168, 0.78)';
    ctx.font = '13px monospace';
    const seed = Math.floor(song.time * 12);
    for (let row = 0; row < 8; row++) {
      let line = '';
      for (let c = 0; c < 34; c++) {
        const v = ((seed * 17 + row * 31 + c * 13) % 16).toString(16).toUpperCase();
        line += v + (c % 4 === 3 ? ' ' : '');
      }
      ctx.fillText(line, 36, 295 + row * 24);
    }
    this.hudLeftTex.needsUpdate = true;
  }

  private drawHudRight(song: SongState): void {
    const ctx = this.hudRightCtx;
    const w = 512;
    const h = 512;
    ctx.fillStyle = '#04100c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = song.climaxFactor > 0.3 ? 'rgba(130, 255, 210, 0.9)' : 'rgba(72, 214, 148, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, w - 32, h - 32);

    ctx.fillStyle = '#6cf4b6';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('NEURAL CONDITIONING MATRIX', 36, 56);

    const lockedAtClimax = song.time >= 77.6;
    const progressGlobal = lockedAtClimax ? 1 : clamp01(song.time / 77.6);

    for (let i = 0; i < TRAITS.length; i++) {
      const y = 92 + i * 33;
      const pct = lockedAtClimax
        ? 100
        : Math.min(99, Math.round(clamp01(progressGlobal * 1.15 - i * 0.025) * 100));
      ctx.font = 'bold 13px monospace';
      ctx.fillStyle = pct === 100 ? '#caffea' : '#7ae7b2';
      ctx.fillText(TRAITS[i], 36, y);
      ctx.fillStyle = 'rgba(30, 74, 54, 0.65)';
      ctx.fillRect(265, y - 11, 130, 12);
      ctx.fillStyle = pct === 100 ? '#78ffc0' : '#40c286';
      ctx.fillRect(265, y - 11, (130 * pct) / 100, 12);
      ctx.fillStyle = pct === 100 ? '#ffffff' : '#8ef0c2';
      ctx.fillText(pct === 100 ? '100% LOCKED' : `${pct}%`, 405, y);
    }
    this.hudRightTex.needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.scientists = [];
  }
}
