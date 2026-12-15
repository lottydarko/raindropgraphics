import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { BEAT_INTERVAL, SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { GestureMode, ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  getSharedContactShadowTexture,
  getSharedCornerGrimeTexture,
  getSharedMasonryStoneTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  RetroMaterialKit,
  addAirVent,
  addElectricalOutlet,
  addFloorCable,
  addRealAlbumPlaques,
  createRetroMaterials,
  getSharedBarkTextures,
  getSharedClapboardTextures,
  getSharedFoliageLeafTexture,
  getSharedShingleTextures,
} from '../engine/roomDetails';

/**
 * 16. THE DOOR — Lotty: "I wanna see a door get knocked with just the hand
 * in frame then we see a man get up to answer the door and its me then
 * through the door from the inside of the house we see like a billion of
 * me outside just waiting to hang out."
 *
 * The joke is played completely straight and casually. Nobody out there is
 * a zombie, an army or a threat — it is a billion of him on the porch, the
 * lawn, the street and the hill beyond, killing time until he comes out.
 *
 * Choreography (both camera modes share it; this scene drives its own
 * camera with cameraOverride, like 14 The Phone):
 *   0:00-0:07.6  ECU, outside: ONLY the real vsplat hand/forearm in frame,
 *                knocking on the beat (two groups of three). The actor is
 *                placed from the measured hand_r bone, so the fist really
 *                lands on the panel; the door rattles on every hit.
 *   0:07.6-0:12.6 inside, behind the couch: a man, a TV, the door. A second
 *                knock shakes the door and he turns.
 *   0:12.6-0:17.2 front: he gets up off the couch. It is Lotty.
 *   0:17.2-0:21.6 walk to the door (real walk clip when loaded, root speed
 *                matched to it; staged code travel with a bob otherwise).
 *   0:21.6-0:25.2 peephole. Whatever he saw, it did not cover this.
 *   0:25.2-0:30.5 door opens over his shoulder: the reveal.
 *   0:30.5-1:10   scale keeps arriving — front clones, reaction, wider.
 *   1:10-1:25     push through the doorway; at 1:18 the crowd is at full
 *                density, full frame, bouncing on the beat to the horizon.
 *   1:25-2:06     beckoning, over-shoulder, the street.
 *   2:06-2:54     valley: he leans in the jamb, a billion of him breathe.
 *   2:54-3:23     build and surge, everybody nodding again.
 *   3:23-3:47.8   he steps out, turns, deadpan direct look. Fine. He's out.
 *
 * Performance (Chromebook): full hero + full knocker (ECU hand), 7 perf clones
 * with deterministic idle personalities, and the billion is ~2,000
 * alpha-tested instanced impostors (3 canvas-painted Lottys) whose sway,
 * beat bounce and arriving-density all happen in the vertex shader. The
 * exterior crowd is hidden until the door is about to open, there are no
 * shadow maps (contact shadows + painted light), and update() allocates
 * nothing per frame beyond the pose objects every scene already passes.
 *
 * Clips: 'walk' is used when loaded. 'standingUp' deliberately is not —
 * AssetStore also maps that key from up-from-back / getting-up floor clips
 * and the rig loops clips, so on a couch it could levitate or repeat; the
 * get-up is deterministic root + knee/torso posing instead. Same reasoning
 * for 'openDoorPush': the hand, handle and swing are synced in code.
 */

// Door plane is z = 0. Interior z > 0, the billion z < 0.
const DOOR_W = 1.1;
const DOOR_H = 2.25;
const DOOR_FACE_Z = -0.055; // exterior skin of the slab
const KNOCK_HAND: [number, number] = [-0.24, 1.44]; // x, y of the fist (clear of the brass)
// Two groups of three knocks, exactly on beats, plus the muffled repeat
// that gets him off the couch (door shake only, camera is inside by then).
const KNOCK_BEATS = [2, 3, 4, 8, 9, 10];
const INSIDE_KNOCK_BEATS = [16, 17, 18];

const lerp = THREE.MathUtils.lerp;

/** Keyframe track, smoothstep between keys, clamped at both ends. */
function track(t: number, keys: readonly (readonly [number, number])[]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    if (t < t1) return lerp(v0, v1, smoothstep(t0, t1, t));
  }
  return keys[keys.length - 1][1];
}

/** Mostly-linear travel with soft ends, so feet and root agree. */
function travelU(t: number, t0: number, t1: number): number {
  const u = clamp01((t - t0) / (t1 - t0));
  return u + (u * u * (3 - 2 * u) - u) * 0.38;
}

/** walking.glb measured: pelvis travels 15.88 m in 10.23 s. */
const WALK_CLIP_MS = 1.552;
/** Instantaneous d(travelU)/dt, so clip rate can track the root exactly. */
function travelRate(t: number, t0: number, t1: number): number {
  const u = clamp01((t - t0) / (t1 - t0));
  return (1 + 0.38 * (6 * u - 6 * u * u - 1)) / (t1 - t0);
}

/** Distance of the fist from the door skin. Contact lands on the beat. */
function knockGap(t: number): number {
  let gap = 0.17;
  for (const b of KNOCK_BEATS) {
    const d = t - b * BEAT_INTERVAL;
    if (d < -0.3 || d > 0.42) continue;
    // Wind up slowly, arrive fast, rebound and settle — a real knock.
    const g = d < 0
      ? lerp(0.19, 0.004, Math.pow(clamp01((d + 0.3) / 0.3), 2.4))
      : 0.004 + 0.166 * (1 - Math.exp(-d * 8.5)) + Math.sin(d * 26) * 0.008 * Math.exp(-d * 9);
    gap = Math.min(gap, g);
  }
  // Hand drops away after the last knock; the cut inside takes it.
  return gap + smoothstep(6.6, 7.6, t) * 0.22;
}

/** Door rattle: a short decaying shudder after every hit. */
function doorShake(t: number): number {
  let s = 0;
  for (const b of KNOCK_BEATS) {
    const d = t - b * BEAT_INTERVAL;
    if (d >= 0 && d < 0.5) s += Math.sin(d * 58) * Math.exp(-d * 11);
  }
  for (const b of INSIDE_KNOCK_BEATS) {
    const d = t - b * BEAT_INTERVAL;
    if (d >= 0 && d < 0.5) s += Math.sin(d * 52) * Math.exp(-d * 10) * 0.8;
  }
  return s;
}

/** Ground height outside: stoop, lawn, street, then the hill they fill. */
function groundY(z: number): number {
  const d = -z;
  if (d <= 1.7) return 0.0;                    // stoop
  if (d <= 12.5) return -0.13;                 // lawn
  if (d <= 17.5) return -0.17;                 // street
  const u = clamp01((d - 17.5) / 30.5);        // far hill, to the horizon
  return -0.17 + Math.pow(u, 1.45) * 10.6;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTex(
  w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = false,
): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}



type V3 = [number, number, number];
interface DoorShot {
  t0: number; t1: number;
  posA: V3; posB: V3; lookA: V3; lookB: V3;
  mmA: number; mmB: number;
  trackHero?: number; // blend the look point onto his chest
  still?: number;     // handheld scale (ECU stays almost locked)
}

const SHOTS: DoorShot[] = [
  // ECU: the hand, the panel, the knocker. Nobody else exists yet.
  { t0: 0, t1: 7.6, posA: [0.58, 1.59, -0.48], posB: [0.47, 1.55, -0.54], lookA: [-0.2, 1.43, -0.07], lookB: [-0.21, 1.43, -0.07], mmA: 48, mmB: 55, still: 0.25 },
  // Inside, behind the couch: a man, the TV, and that door again
  { t0: 7.6, t1: 12.6, posA: [1.1, 1.96, 6.5], posB: [0.8, 1.9, 6.35], lookA: [-0.05, 1.12, 2.0], lookB: [-0.05, 1.14, 1.6], mmA: 22, mmB: 24 },
  // Front: he gets up. It's Lotty.
  { t0: 12.6, t1: 17.2, posA: [-1.45, 1.58, 3.15], posB: [-1.75, 1.62, 2.65], lookA: [0, 1.08, 5.35], lookB: [0.05, 1.12, 5.0], mmA: 38, mmB: 33 },
  // The walk, panned with him
  { t0: 17.2, t1: 21.6, posA: [-2.3, 1.68, 1.45], posB: [-2.1, 1.64, 1.05], lookA: [0, 1.2, 3.4], lookB: [0.15, 1.2, 1.2], mmA: 29, mmB: 32, trackHero: 0.82 },
  // Peephole profile
  { t0: 21.6, t1: 25.2, posA: [-1.65, 1.64, 1.9], posB: [-1.42, 1.62, 1.62], lookA: [0.15, 1.32, 0.3], lookB: [0.18, 1.34, 0.25], mmA: 37, mmB: 41 },
  // Over his shoulder as it opens
  { t0: 25.2, t1: 30.5, posA: [1.08, 1.78, 2.55], posB: [0.92, 1.76, 2.18], lookA: [-0.1, 1.32, -3], lookB: [-0.1, 1.36, -4], mmA: 24, mmB: 24 },
  // Through the doorway, the scale arriving
  { t0: 30.5, t1: 38, posA: [0.28, 1.74, 1.95], posB: [0.1, 1.76, 1.4], lookA: [0, 1.45, -8], lookB: [0, 1.55, -9], mmA: 22, mmB: 23 },
  // The front of the billion, close enough to talk to
  { t0: 38, t1: 48, posA: [-0.28, 1.68, 1.15], posB: [-0.14, 1.66, 0.85], lookA: [-0.1, 1.3, -3], lookB: [0.05, 1.3, -3.2], mmA: 35, mmB: 38 },
  // His face, the crowd in the doorway behind him
  { t0: 48, t1: 58, posA: [-1.75, 1.68, 2.0], posB: [-1.5, 1.66, 1.8], lookA: [0.42, 1.36, 0.6], lookB: [0.45, 1.38, 0.55], mmA: 36, mmB: 42 },
  // Wider. It keeps being more of him.
  { t0: 58, t1: 70, posA: [0.12, 1.82, 1.85], posB: [0.0, 1.86, 1.35], lookA: [0, 1.6, -10], lookB: [0, 1.75, -11], mmA: 22, mmB: 23 },
  // The push through the doorway into it
  { t0: 70, t1: 77.6, posA: [0.0, 1.86, 1.35], posB: [-0.08, 2.16, -0.22], lookA: [0, 1.75, -11], lookB: [0, 1.95, -13], mmA: 23, mmB: 25 },
  // 1:18 — full frame, full density, to the horizon
  { t0: 77.6, t1: 85, posA: [-0.08, 2.16, -0.22], posB: [0.14, 2.24, -0.42], lookA: [0, 1.95, -13], lookB: [0, 2.05, -14], mmA: 25, mmB: 26, still: 0.5 },
  // The knocker, beckoning: come on, man
  { t0: 85, t1: 98, posA: [0.32, 1.72, 1.25], posB: [0.16, 1.7, 0.95], lookA: [-0.3, 1.32, -2.6], lookB: [-0.25, 1.32, -2.8], mmA: 37, mmB: 41 },
  // Over-shoulder again, nobody in a hurry
  { t0: 98, t1: 112, posA: [1.02, 1.8, 2.45], posB: [0.86, 1.78, 2.12], lookA: [-0.1, 1.38, -4], lookB: [-0.05, 1.45, -6], mmA: 24, mmB: 25 },
  // The crane: a smooth rise over the porch until porch, lawn, street
  // and hill are one field of him (Lotty's higher angles, meshed in where
  // the scale is the subject -- the front clones stay big in the bottom)
  { t0: 112, t1: 126, posA: [-0.4, 3.05, -1.25], posB: [0.4, 4.35, -1.8], lookA: [0, 1.1, -10], lookB: [0, 0.9, -11], mmA: 25, mmB: 24 },
  // Valley: he leans in the jamb and looks at himself
  { t0: 126, t1: 150, posA: [-1.4, 1.64, 1.85], posB: [-1.12, 1.62, 1.55], lookA: [0.3, 1.3, 0.2], lookB: [0.32, 1.32, 0.1], mmA: 33, mmB: 37, still: 0.6 },
  // Valley wide: a billion people breathing at dusk
  { t0: 150, t1: 174, posA: [0.16, 1.8, 1.55], posB: [-0.1, 1.88, 1.15], lookA: [0, 1.7, -10], lookB: [0, 1.85, -12], mmA: 24, mmB: 25, still: 0.6 },
  // Build: faces first, then the scale behind them
  { t0: 174, t1: 191, posA: [-0.22, 1.72, 1.05], posB: [0.0, 1.98, 0.6], lookA: [-0.05, 1.35, -3.4], lookB: [0, 1.8, -10], mmA: 31, mmB: 24 },
  // Surge: everybody nodding, seen from up over the stoop
  { t0: 191, t1: 203, posA: [-0.15, 2.65, -1.15], posB: [0.2, 3.35, -1.55], lookA: [0, 1.5, -12], lookB: [0, 1.3, -13], mmA: 25, mmB: 25 },
  // He steps out into himself
  { t0: 203, t1: 212, posA: [0.58, 1.74, 2.25], posB: [0.3, 1.72, 1.85], lookA: [0.1, 1.3, 0], lookB: [-0.05, 1.3, -1.2], mmA: 27, mmB: 29, trackHero: 0.55 },
  // Deadpan. Fine. He's out.
  { t0: 212, t1: 230, posA: [0.08, 1.7, 1.5], posB: [0.02, 1.68, 1.28], lookA: [-0.05, 1.36, -1.5], lookB: [-0.05, 1.4, -1.4], mmA: 31, mmB: 34, still: 0.35 },
];

// One-take: the knock, a drift through the frosted sidelight, and the same
// story found in one continuous move. Keys are eased per segment.
const ONE_TAKE: { t: number; pos: V3; look: V3; mm: number }[] = [
  { t: 0, pos: [0.58, 1.59, -0.48], look: [-0.2, 1.43, -0.07], mm: 48 },
  { t: 7.4, pos: [0.45, 1.55, -0.6], look: [-0.21, 1.43, -0.07], mm: 54 },
  { t: 9.6, pos: [-0.74, 1.52, -0.75], look: [-0.72, 1.45, 0.4], mm: 26 },
  { t: 11.4, pos: [-0.9, 1.58, 1.1], look: [-0.1, 1.15, 4.6], mm: 24 },
  { t: 14, pos: [-1.9, 1.64, 2.5], look: [0.08, 1.05, 5.1], mm: 30 },
  { t: 17.4, pos: [-2.1, 1.66, 1.7], look: [0.02, 1.2, 4.2], mm: 29 },
  { t: 21.4, pos: [-1.95, 1.64, 1.25], look: [0.18, 1.28, 0.7], mm: 32 },
  { t: 24.6, pos: [-0.7, 1.7, 2.3], look: [0.2, 1.32, 0.3], mm: 28 },
  { t: 27.5, pos: [0.95, 1.78, 2.3], look: [-0.1, 1.34, -3.5], mm: 24 },
  { t: 36, pos: [0.15, 1.76, 1.5], look: [0, 1.55, -9], mm: 23 },
  { t: 48, pos: [-0.18, 1.68, 0.95], look: [0, 1.32, -3.2], mm: 36 },
  { t: 62, pos: [0.05, 1.86, 1.4], look: [0, 1.75, -11], mm: 23 },
  { t: 77.6, pos: [-0.08, 2.16, -0.22], look: [0, 1.95, -13], mm: 25 },
  { t: 86, pos: [0.1, 2.2, -0.3], look: [0, 2.0, -13], mm: 26 },
  { t: 100, pos: [0.3, 1.74, 1.1], look: [-0.2, 1.34, -3], mm: 36 },
  { t: 115, pos: [0.2, 3.9, -1.65], look: [0, 1.0, -11], mm: 24 },
  { t: 128, pos: [-1.2, 1.64, 1.7], look: [0.3, 1.3, 0.15], mm: 34 },
  { t: 156, pos: [0.05, 1.84, 1.3], look: [0, 1.8, -11], mm: 24 },
  { t: 194, pos: [0.05, 3.1, -1.4], look: [0, 1.4, -12], mm: 25 },
  { t: 206, pos: [0.4, 1.74, 2.0], look: [0, 1.3, -0.6], mm: 28 },
  { t: 228, pos: [0.02, 1.68, 1.28], look: [-0.05, 1.4, -1.4], mm: 34 },
];

// Front clones: knocker first, then the porch and lawn. Casual, not a rank.
const CLONES: { x: number; z: number; yaw: number }[] = [
  { x: -0.38, z: -2.4, yaw: 0.1 },
  { x: 0.88, z: -2.75, yaw: -0.22 },
  { x: -1.62, z: -3.15, yaw: 0.3 },
  { x: 1.95, z: -3.65, yaw: -0.35 },
  { x: -0.72, z: -4.35, yaw: 0.12 },
  { x: 0.5, z: -4.75, yaw: -0.08 },
  { x: -2.7, z: -4.9, yaw: 0.42 },
  { x: 2.85, z: -5.3, yaw: -0.45 },
];

export class DoorSimulation implements RoomSimulation {
  public readonly id = 16;

  private camera!: THREE.PerspectiveCamera;
  private hero!: ManActor;
  private heroShadow!: THREE.Mesh;
  private clones: ManActor[] = [];
  private cloneShadows: THREE.Mesh[] = [];
  private crowdActors: { actor: ManActor; x: number; y: number; z: number; yaw: number; scale: number; seed: number; arriveAt: number; shadow: THREE.Mesh }[] = [];
  private doorPivot = new THREE.Group();
  private leverOut!: THREE.Group;
  private leverIn!: THREE.Group;
  private crowdGroup = new THREE.Group();
  private isSoftwareGl = false;
  private crowdFrameTick = 0;
  private tvMat!: THREE.MeshBasicMaterial;
  private tvFallback!: THREE.CanvasTexture;
  private porchLight!: THREE.PointLight;
  private hemi!: THREE.HemisphereLight;
  private maxAniso = 1;
  private sceneRef!: THREE.Scene;
  private plaqueGroup: THREE.Group | null = null;
  private plaqueKit: RetroMaterialKit | null = null;
  private disposables: { dispose(): void }[] = [];
  private _look = new THREE.Vector3();
  private _v = new THREE.Vector3();
  // Measured hand_r offset in knocker-root space, captured once in the knock
  // pose so the fist can be placed on the panel exactly (scene 14's trick).
  private knockHandOffset: THREE.Vector3 | null = null;
  private prevSongTime = -1;
  private rephaseFrames = 0;

  init(
    scene: THREE.Scene, camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer, assets: AssetStore, isSoftwareGl = false,
  ): void {
    this.camera = camera;
    this.sceneRef = scene;
    this.isSoftwareGl = isSoftwareGl;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.plaqueGroup = null;
    this.plaqueKit?.dispose();
    this.plaqueKit = createRetroMaterials(this.maxAniso);
    this.crowdActors = [];
    scene.background = new THREE.Color(0x8d7a74);
    // Dusk atmospheric fog sells neighborhood depth & army scale without flat cutouts
    scene.fog = new THREE.Fog(0xc99a7c, 13, 48);

    this.hemi = new THREE.HemisphereLight(0xf2cf9f, 0x4c4438, 0.98);
    scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffc184, 1.55);
    sun.position.set(-14, 7, -18);
    scene.add(sun);
    const lamp = new THREE.PointLight(0xffb36b, 14, 9, 1.9);
    lamp.position.set(-1.35, 1.62, 5.7);
    scene.add(lamp);
    const hall = new THREE.PointLight(0xffc98c, 3.5, 7, 1.9);
    hall.position.set(0.4, 2.55, 2.6);
    scene.add(hall);
    this.porchLight = new THREE.PointLight(0xffbe78, 9, 7, 1.8);
    this.porchLight.position.set(0.95, 2.35, -0.55);
    scene.add(this.porchLight);

    const D = this.disposables;
    const mat = (color: number, roughness = 0.92, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, ...extra });
      D.push(m); return m;
    };
    const box = (
      parent: THREE.Object3D, w: number, h: number, d: number,
      m: THREE.Material, x: number, y: number, z: number, ry = 0,
    ) => {
      const g = new THREE.BoxGeometry(w, h, d); D.push(g);
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z); o.rotation.y = ry;
      parent.add(o); return o;
    };
    const cyl = (
      parent: THREE.Object3D, r0: number, r1: number, h: number,
      m: THREE.Material, x: number, y: number, z: number, seg = 14,
    ) => {
      const g = new THREE.CylinderGeometry(r0, r1, h, seg); D.push(g);
      const o = new THREE.Mesh(g, m); o.position.set(x, y, z);
      parent.add(o); return o;
    };

    const shadowTex = createContactShadowTexture(); D.push(shadowTex);
    const shGeo = new THREE.PlaneGeometry(0.95, 0.95); D.push(shGeo);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex, transparent: true, opacity: 0.42, depthWrite: false,
    });
    D.push(shMat);
    const contact = (parent: THREE.Object3D) => {
      const s = new THREE.Mesh(shGeo, shMat);
      s.rotation.x = -Math.PI / 2; s.position.y = 0.006;
      parent.add(s); return s;
    };

    this.buildInterior(scene, assets, mat, box, cyl);
    this.buildDoor(scene, mat, box, cyl);
    this.buildExterior(scene, mat, box, cyl);
    this.buildCrowd(assets, contact);

    this.hero = new ManActor(assets, this.maxAniso, {
      lotty: true, modelSlot: 'lotty', cloneMaterials: true,
    });
    scene.add(this.hero.root);
    this.heroShadow = contact(scene);

    for (let i = 0; i < CLONES.length; i++) {
      // Front rows: hero quality real .vsplat actors
      const a = new ManActor(assets, this.maxAniso, i < 3
        ? { lotty: true, modelSlot: 'lotty', cloneMaterials: true }
        : { usePerfTier: true, cloneMaterials: true });
      a.root.position.set(CLONES[i].x, groundY(CLONES[i].z), CLONES[i].z);
      a.root.rotation.y = CLONES[i].yaw;
      scene.add(a.root);
      this.clones.push(a);
      const s = contact(scene);
      s.position.set(CLONES[i].x, groundY(CLONES[i].z) + 0.006, CLONES[i].z);
      this.cloneShadows.push(s);
    }
    scene.add(this.crowdGroup);

    camera.position.set(0.58, 1.59, -0.48);
    camera.lookAt(-0.2, 1.43, -0.07);
  }

  // -- set building ---------------------------------------------------------
  // Local helper types, so the builders can share init's material factories.
  private buildInterior(
    scene: THREE.Scene, assets: AssetStore,
    mat: MatFn, box: BoxFn, cyl: CylFn,
  ): void {
    const D = this.disposables;
    const rng = mulberry(1616);
    // Warm plank floor
    const wood = canvasTex(512, 512, (c) => {
      c.fillStyle = '#6e4f33'; c.fillRect(0, 0, 512, 512);
      for (let r = 0; r < 8; r++) {
        c.fillStyle = ['#775737', '#684a30', '#7d5c3a', '#62452c'][r % 4];
        c.fillRect(0, r * 64, 512, 62);
        for (let i = 0; i < 46; i++) {
          c.strokeStyle = `rgba(46,30,17,${0.1 + rng() * 0.2})`;
          c.lineWidth = 1 + rng() * 1.6;
          const y = r * 64 + rng() * 60;
          c.beginPath(); c.moveTo(0, y);
          c.bezierCurveTo(150, y + rng() * 5 - 2.5, 360, y + rng() * 5 - 2.5, 512, y);
          c.stroke();
        }
        c.fillStyle = 'rgba(30,19,10,.8)'; c.fillRect(0, r * 64 + 62, 512, 2);
        c.fillRect(((r * 197) % 512), r * 64, 2, 62);
      }
    }, true);
    wood.repeat.set(3, 3); D.push(wood);
    const floorGeo = new THREE.PlaneGeometry(7.6, 6.9); D.push(floorGeo);
    const floor = new THREE.Mesh(floorGeo, mat(0xffffff, 0.72, { map: wood }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, 3.42);
    scene.add(floor);
    // Rug under the couch half of the room (his path stays on wood)
    const rugTex = canvasTex(256, 256, (c) => {
      c.fillStyle = '#5c3a34'; c.fillRect(0, 0, 256, 256);
      c.strokeStyle = '#a97d55'; c.lineWidth = 5; c.strokeRect(14, 14, 228, 228);
      c.strokeStyle = '#7d5a48'; c.lineWidth = 2; c.strokeRect(30, 30, 196, 196);
      for (let i = 0; i < 2600; i++) {
        c.fillStyle = ['#66423a', '#53332e', '#6e4a3c'][i % 3];
        c.fillRect(rng() * 256, rng() * 256, 2, 2);
      }
    });
    D.push(rugTex);
    const rugGeo = new THREE.PlaneGeometry(3.6, 2.5); D.push(rugGeo);
    const rug = new THREE.Mesh(rugGeo, mat(0xffffff, 1, { map: rugTex }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(0.45, 0.008, 4.75);
    scene.add(rug);

    const wallMat = mat(0xcbb59a, 0.96);
    const wallDark = mat(0xb49c7e, 0.96);
    const trimMat = mat(0xe6dcc8, 0.8);
    // Far and side walls, ceiling
    box(scene, 7.6, 2.88, 0.14, wallDark, 0, 1.44, 6.86);
    box(scene, 0.14, 2.88, 6.9, wallMat, -3.82, 1.44, 3.42);
    box(scene, 0.14, 2.88, 6.9, wallMat, 3.82, 1.44, 3.42);
    box(scene, 7.6, 0.12, 6.9, mat(0xd9cbb2, 1), 0, 2.94, 3.42);
    for (const sx of [-1, 1]) box(scene, 0.05, 0.14, 6.8, trimMat, sx * 3.73, 0.07, 3.42);
    box(scene, 7.5, 0.14, 0.05, trimMat, 0, 0.07, 6.77);
    // Door wall, interior skin: segments around door + frosted sidelights
    const openHalf = 0.92; // door 0.55 + sidelights to 0.92
    for (const s of [-1, 1]) {
      const w = 3.82 - openHalf;
      box(scene, w, 2.88, 0.1, wallMat, s * (openHalf + w / 2), 1.44, 0.1);
      box(scene, w, 0.14, 0.05, trimMat, s * (openHalf + w / 2), 0.07, 0.17);
    }
    box(scene, openHalf * 2, 2.88 - DOOR_H - 0.08, 0.1, wallMat, 0, (2.88 + DOOR_H + 0.08) / 2, 0.1);

    // The couch he is sunk into: deep rust fabric, rolled arms, loose cushions
    const fabric = canvasTex(128, 128, (c) => {
      c.fillStyle = '#71463a'; c.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 1800; i++) {
        c.fillStyle = ['#7a4e40', '#684035', '#7f5546'][i % 3];
        c.fillRect(rng() * 128, rng() * 128, 2, 1.4);
      }
    }, true);
    fabric.repeat.set(3, 2); D.push(fabric);
    const couchMat = mat(0xffffff, 1, { map: fabric });
    const couch = new THREE.Group();
    couch.position.set(0.45, 0, 5.5);
    scene.add(couch);
    box(couch, 2.24, 0.34, 0.98, couchMat, 0, 0.24, 0);              // base
    box(couch, 2.24, 0.72, 0.24, couchMat, 0, 0.66, 0.42);           // back
    for (const s of [-1, 1]) {
      box(couch, 0.26, 0.34, 0.98, couchMat, s * 1.0, 0.52, 0);      // arms
      const roll = cyl(couch, 0.14, 0.14, 0.98, couchMat, s * 1.0, 0.72, 0);
      roll.rotation.x = Math.PI / 2;
      const seat = box(couch, 0.82, 0.17, 0.72, couchMat, s * 0.44, 0.47, -0.06);
      seat.rotation.x = 0.045;
      const backC = box(couch, 0.82, 0.5, 0.16, couchMat, s * 0.44, 0.78, 0.3);
      backC.rotation.x = -0.13;
      box(couch, 0.07, 0.09, 0.07, mat(0x3a2a1c, 0.7), s * 1.02, 0.045, -0.42);
      box(couch, 0.07, 0.09, 0.07, mat(0x3a2a1c, 0.7), s * 1.02, 0.045, 0.42);
    }
    const pillow = box(couch, 0.42, 0.42, 0.13, mat(0xc7a15e, 1), 0.78, 0.72, 0.22);
    pillow.rotation.set(-0.18, 0.2, 0.12);
    const throwB = box(couch, 0.55, 0.05, 0.8, mat(0x44514d, 1), -0.98, 0.78, -0.02);
    throwB.rotation.z = 0.06;

    // Coffee table, offset so his line to the door is clear
    const darkWood = mat(0x4a3524, 0.65);
    box(scene, 1.05, 0.05, 0.55, darkWood, 1.15, 0.42, 4.35);
    for (const dx of [-0.46, 0.46]) for (const dz of [-0.21, 0.21])
      box(scene, 0.055, 0.4, 0.055, darkWood, 1.15 + dx, 0.2, 4.35 + dz);
    box(scene, 0.3, 0.035, 0.22, mat(0x2e3d4a, 0.8), 0.92, 0.465, 4.3, 0.24); // book
    box(scene, 0.16, 0.025, 0.05, mat(0x1b1c20, 0.5), 1.38, 0.46, 4.42, -0.4); // remote
    cyl(scene, 0.045, 0.038, 0.1, mat(0xd8d2c4, 0.5), 1.24, 0.5, 4.18);

    // Floor lamp, lit
    cyl(scene, 0.16, 0.18, 0.03, mat(0x2c2620, 0.5, { metalness: 0.5 }), -1.35, 0.015, 5.7);
    cyl(scene, 0.016, 0.016, 1.5, mat(0x3a332a, 0.4, { metalness: 0.6 }), -1.35, 0.78, 5.7);
    const shadeMat = new THREE.MeshStandardMaterial({
      color: 0xf3cf9a, roughness: 0.9, emissive: 0xffa95e, emissiveIntensity: 0.85,
      side: THREE.DoubleSide,
    });
    D.push(shadeMat);
    cyl(scene, 0.17, 0.22, 0.3, shadeMat, -1.35, 1.64, 5.7, 18);

    // Grounded interior furniture contact shadows + warm lamp/hall pools + corner grime
    const sharedContact = getSharedContactShadowTexture();
    const glowTex = getSharedSoftGlowTexture();
    const grimeTex = getSharedCornerGrimeTexture();
    const furnShGeo = new THREE.PlaneGeometry(1, 1);
    const furnShMat = new THREE.MeshBasicMaterial({
      map: sharedContact,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    D.push(furnShGeo, furnShMat);
    const addFurnSh = (x: number, z: number, sx: number, sz: number) => {
      const m = new THREE.Mesh(furnShGeo, furnShMat);
      m.rotation.x = -Math.PI / 2;
      m.scale.set(sx, sz, 1);
      m.position.set(x, 0.005, z);
      scene.add(m);
    };
    addFurnSh(0.45, 5.5, 2.55, 1.3);
    addFurnSh(1.15, 4.35, 1.3, 0.78);
    addFurnSh(2.35, 0.38, 1.75, 0.65);
    addFurnSh(-1.55, 0.34, 1.2, 0.52);
    addFurnSh(-3.55, 4.4, 0.65, 1.7);
    addFurnSh(3.25, 5.9, 0.58, 0.58);

    const warmPoolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffbe74,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    D.push(warmPoolMat);
    const lampPool = new THREE.Mesh(furnShGeo, warmPoolMat);
    lampPool.rotation.x = -Math.PI / 2;
    lampPool.scale.set(2.3, 2.3, 1);
    lampPool.position.set(-1.35, 0.007, 5.7);
    scene.add(lampPool);

    const hallPool = new THREE.Mesh(furnShGeo, warmPoolMat);
    hallPool.rotation.x = -Math.PI / 2;
    hallPool.scale.set(2.6, 2.6, 1);
    hallPool.position.set(0.4, 0.006, 2.6);
    scene.add(hallPool);

    const intGrimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    D.push(intGrimeMat);
    const backGrime = new THREE.Mesh(furnShGeo, intGrimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.rotation.z = Math.PI;
    backGrime.scale.set(7.4, 0.45, 1);
    backGrime.position.set(0, 0.004, 6.62);
    scene.add(backGrime);
    for (const sx of [-1, 1]) {
      const sGrime = new THREE.Mesh(furnShGeo, intGrimeMat);
      sGrime.rotation.x = -Math.PI / 2;
      sGrime.rotation.z = sx < 0 ? -Math.PI / 2 : Math.PI / 2;
      sGrime.scale.set(6.7, 0.45, 1);
      sGrime.position.set(sx * 3.56, 0.004, 3.42);
      scene.add(sGrime);
    }

    // TV beside the door, playing the actual video when it is loaded
    this.tvFallback = canvasTex(256, 144, (c) => {
      const g = c.createRadialGradient(128, 66, 8, 128, 66, 150);
      g.addColorStop(0, '#7d94a8'); g.addColorStop(0.55, '#33414f'); g.addColorStop(1, '#141a21');
      c.fillStyle = g; c.fillRect(0, 0, 256, 144);
      c.fillStyle = 'rgba(230,238,244,.16)';
      c.beginPath(); c.ellipse(128, 58, 26, 34, 0, 0, Math.PI * 2); c.fill();
    });
    D.push(this.tvFallback);
    box(scene, 1.42, 0.84, 0.06, mat(0x141519, 0.4), 2.35, 1.52, 0.2);
    const tvGeo = new THREE.PlaneGeometry(1.32, 0.7425); D.push(tvGeo);
    this.tvMat = new THREE.MeshBasicMaterial({ map: assets.videoTexture ?? this.tvFallback });
    D.push(this.tvMat);
    const tv = new THREE.Mesh(tvGeo, this.tvMat);
    tv.position.set(2.35, 1.52, 0.235);
    scene.add(tv);
    const tvGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.08,
      clearcoat: 0.92,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    });
    D.push(tvGlassMat);
    const tvGlass = new THREE.Mesh(tvGeo, tvGlassMat);
    tvGlass.position.set(2.35, 1.52, 0.239);
    scene.add(tvGlass);
    box(scene, 1.5, 0.42, 0.4, darkWood, 2.35, 0.21, 0.38); // media console
    box(scene, 0.34, 0.07, 0.24, mat(0x1d1e22, 0.5), 2.05, 0.46, 0.38);

    // Window with blinds, left of the door; dusk leaking through the slats
    const blinds = canvasTex(128, 256, (c) => {
      c.fillStyle = '#cbb693'; c.fillRect(0, 0, 128, 256);
      for (let y = 0; y < 256; y += 10) {
        c.fillStyle = '#e3d3b2'; c.fillRect(0, y, 128, 6);
        c.fillStyle = '#b97e4e'; c.fillRect(0, y + 6, 128, 2.4);
        c.fillStyle = 'rgba(90,70,50,.7)'; c.fillRect(0, y + 8.4, 128, 1.6);
      }
    });
    D.push(blinds);
    box(scene, 1.34, 1.72, 0.07, trimMat, -2.45, 1.62, 0.16);
    box(scene, 1.2, 1.58, 0.05, mat(0xffffff, 0.9, { map: blinds }), -2.45, 1.62, 0.19);
    box(scene, 1.44, 0.05, 0.14, trimMat, -2.45, 0.74, 0.2);

    // Bookshelf, records, plant, pictures, entry hooks: a person lives here
    const shelf = new THREE.Group();
    shelf.position.set(-3.55, 0, 4.4); shelf.rotation.y = Math.PI / 2;
    scene.add(shelf);
    box(shelf, 1.5, 2.0, 0.3, darkWood, 0, 1.0, -0.04);
    const bookCols = [0x6d3a2e, 0x2e4453, 0xc0a061, 0x46523e, 0x7a6a8a, 0xd6cbb4, 0x3a3a42];
    for (let r = 0; r < 4; r++) {
      box(shelf, 1.38, 0.035, 0.3, darkWood, 0, 0.28 + r * 0.46, 0.02);
      let x = -0.64;
      while (x < 0.6) {
        const w = 0.025 + rng() * 0.035;
        if (rng() > 0.14)
          box(shelf, w, 0.26 + rng() * 0.1, 0.2, mat(bookCols[Math.floor(rng() * 7)], 0.9),
            x + w / 2, 0.45 + r * 0.46, 0.04);
        x += w + 0.004;
      }
    }
    const pot = cyl(scene, 0.19, 0.15, 0.36, mat(0x8a5c42, 0.9), 3.25, 0.18, 5.9);
    void pot;
    const leafMat = mat(0x3f5c3a, 1);
    for (let i = 0; i < 11; i++) {
      const g = new THREE.ConeGeometry(0.065, 0.95, 5); D.push(g);
      const leaf = new THREE.Mesh(g, leafMat);
      const a = (i / 11) * Math.PI * 2;
      leaf.position.set(3.25 + Math.cos(a) * 0.14, 0.82, 5.9 + Math.sin(a) * 0.14);
      leaf.rotation.set(Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5);
      scene.add(leaf);
    }
    const art = (x: number, y: number, z: number, w: number, h: number, c0: string, c1: string, ry = 0) => {
      const tex = canvasTex(128, 160, (c) => {
        const g = c.createLinearGradient(0, 0, 0, 160);
        g.addColorStop(0, c0); g.addColorStop(1, c1);
        c.fillStyle = g; c.fillRect(0, 0, 128, 160);
        c.fillStyle = 'rgba(240,230,210,.75)';
        c.beginPath(); c.arc(88, 46, 17, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(30,28,34,.8)';
        c.beginPath(); c.moveTo(0, 160); c.lineTo(38, 96); c.lineTo(74, 128);
        c.lineTo(102, 88); c.lineTo(128, 160); c.closePath(); c.fill();
      });
      D.push(tex);
      const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
      box(g, w + 0.07, h + 0.07, 0.04, mat(0x35281c, 0.6), 0, 0, 0);
      box(g, w, h, 0.045, mat(0xffffff, 0.9, { map: tex }), 0, 0, 0.004);
    };
    art(0.45, 1.98, 6.76, 1.15, 0.78, '#c98d5f', '#4a3a4d', Math.PI);
    art(-3.73, 1.8, 2.2, 0.62, 0.8, '#7d94a0', '#33302e', Math.PI / 2);
    art(3.73, 1.74, 3.4, 0.7, 0.9, '#a86a4c', '#2e3440', -Math.PI / 2);
    // Coat hooks + a jacket, entry bench, shoes by the door
    box(scene, 0.9, 0.09, 0.05, darkWood, -1.55, 1.78, 0.2);
    for (let i = 0; i < 4; i++)
      cyl(scene, 0.012, 0.012, 0.12, mat(0x8a7a52, 0.35, { metalness: 0.8 }), -1.88 + i * 0.22, 1.78, 0.27)
        .rotation.x = Math.PI / 2.4;
    const jacket = box(scene, 0.44, 0.78, 0.13, mat(0x333a44, 1), -1.66, 1.3, 0.27);
    jacket.rotation.z = 0.04;
    box(scene, 1.0, 0.07, 0.34, darkWood, -1.55, 0.44, 0.34);
    for (const dx of [-0.42, 0.42]) box(scene, 0.06, 0.42, 0.3, darkWood, -1.55 + dx, 0.21, 0.34);
    for (let i = 0; i < 3; i++)
      box(scene, 0.11, 0.09, 0.3, mat([0x22242a, 0xd8d4ca, 0x5c3226][i], 0.8),
        -1.82 + i * 0.17, 0.045, 0.62, (i - 1) * 0.14);
    // Ceiling fixture over the hall
    cyl(scene, 0.012, 0.012, 0.22, mat(0x2c2620, 0.5), 0.4, 2.78, 2.6);
    const globeMat = new THREE.MeshStandardMaterial({
      color: 0xf6dcb2, emissive: 0xffb36b, emissiveIntensity: 0.9, roughness: 0.6,
    });
    D.push(globeMat);
    const globeGeo = new THREE.SphereGeometry(0.14, 18, 12); D.push(globeGeo);
    const globe = new THREE.Mesh(globeGeo, globeMat);
    globe.position.set(0.4, 2.6, 2.6);
    scene.add(globe);

    // Living room architectural trim: outlets, floor cords, HVAC register
    addElectricalOutlet(scene, 2.08, 0.36, 0.16, 0);
    addElectricalOutlet(scene, -1.68, 0.36, 6.77, Math.PI);
    addAirVent(scene, -2.7, 0.24, 0.16, 0);
    addFloorCable(scene, [[2.08, 0.34, 0.18], [2.14, 0.02, 0.32], [2.25, 0.42, 0.35]], 0.009, D);
    addFloorCable(scene, [[-1.35, 0.03, 5.7], [-1.52, 0.012, 6.32], [-1.68, 0.34, 6.75]], 0.008, D);

    // Physical framed album plaques mounted on living room / hallway walls
    this.rebuildPlaques(assets);
  }

  private rebuildPlaques(assets: AssetStore): void {
    if (!this.plaqueKit) return;
    if (this.plaqueGroup) {
      this.sceneRef.remove(this.plaqueGroup);
    }
    this.plaqueGroup = addRealAlbumPlaques(
      this.sceneRef,
      [
        { x: 3.4, y: 1.66, z: 0.21, ry: 0, size: 0.54 },
        { x: 3.7, y: 1.78, z: 1.45, ry: -Math.PI / 2, size: 0.66 },
        { x: -1.1, y: 1.94, z: 6.73, ry: Math.PI, size: 0.68 },
        { x: -3.7, y: 1.82, z: 0.92, ry: Math.PI / 2, size: 0.64 },
      ],
      assets,
      this.plaqueKit,
    );
  }

  private buildDoor(scene: THREE.Scene, mat: MatFn, box: BoxFn, cyl: CylFn): void {
    const D = this.disposables;
    const trimMat = mat(0xe2d7c0, 0.78);
    const brass = mat(0xb08a48, 0.32, { metalness: 0.85 });
    const darkMetal = mat(0x2b2b30, 0.38, { metalness: 0.7 });

    // Frame, threshold, frosted sidelights glowing with the other side
    for (const s of [-1, 1]) {
      box(scene, 0.1, DOOR_H + 0.1, 0.24, trimMat, s * 0.6, (DOOR_H + 0.1) / 2, 0.01);
      box(scene, 0.08, DOOR_H + 0.1, 0.2, trimMat, s * 0.9, (DOOR_H + 0.1) / 2, 0.01);
      const frostMat = new THREE.MeshStandardMaterial({
        color: 0xd9b384, roughness: 0.55, emissive: 0xc9834e, emissiveIntensity: 0.22,
      });
      D.push(frostMat);
      box(scene, 0.2, DOOR_H - 0.12, 0.035, frostMat, s * 0.755, DOOR_H / 2, 0.01);
      for (let i = 0; i < 4; i++)
        box(scene, 0.22, 0.035, 0.06, trimMat, s * 0.755, 0.34 + i * 0.53, 0.01);
    }
    box(scene, 1.9, 0.11, 0.24, trimMat, 0, DOOR_H + 0.055, 0.01);
    box(scene, 1.24, 0.035, 0.3, mat(0x6a655c, 0.5, { metalness: 0.4 }), 0, 0.017, 0);

    // The slab: deep green, painted panels, weather at the bottom. The ECU
    // lives on this texture, so it gets real grain, scuffs and edge light.
    const rng = mulberry(707);
    const doorTex = canvasTex(512, 1024, (c) => {
      const px = (x: number) => ((x + 0.55) / 1.1) * 512;
      const py = (y: number) => (1 - y / DOOR_H) * 1024;
      c.fillStyle = '#2d443c'; c.fillRect(0, 0, 512, 1024);
      for (let i = 0; i < 340; i++) { // vertical paint grain
        c.strokeStyle = `rgba(${rng() > 0.5 ? '18,30,26' : '74,98,88'},${0.08 + rng() * 0.16})`;
        c.lineWidth = 1 + rng() * 2;
        const x = rng() * 512;
        c.beginPath(); c.moveTo(x, 0); c.lineTo(x + rng() * 8 - 4, 1024); c.stroke();
      }
      const panel = (x0: number, x1: number, y0: number, y1: number) => {
        const a = px(x0), b = px(x1), t = py(y1), d = py(y0);
        c.fillStyle = 'rgba(12,20,17,.9)'; c.fillRect(a - 7, t - 7, b - a + 14, d - t + 14);
        c.fillStyle = '#3a554b'; c.fillRect(a - 3, t - 3, b - a + 6, d - t + 6);
        const g = c.createLinearGradient(a, t, b, d);
        g.addColorStop(0, '#314a41'); g.addColorStop(0.5, '#2a4038'); g.addColorStop(1, '#23362f');
        c.fillStyle = g; c.fillRect(a + 10, t + 10, b - a - 20, d - t - 20);
        c.fillStyle = 'rgba(190,220,200,.28)'; c.fillRect(a + 10, t + 10, b - a - 20, 3);
        c.fillRect(a + 10, t + 10, 3, d - t - 20);
        c.fillStyle = 'rgba(8,14,12,.55)'; c.fillRect(a + 10, d - 13, b - a - 20, 3);
      };
      for (const [x0, x1] of [[-0.43, -0.07], [0.07, 0.43]] as const) {
        panel(x0, x1, 1.68, 2.1);
        panel(x0, x1, 0.24, 1.22);
      }
      // A decade of knocks, keys and weather
      for (let i = 0; i < 130; i++) {
        c.fillStyle = `rgba(214,200,170,${0.05 + rng() * 0.22})`;
        const nearHandle = i < 55;
        const x = nearHandle ? px(0.36) + rng() * 60 - 18 : rng() * 512;
        const y = nearHandle ? py(1.18) + rng() * 130 : 760 + rng() * 264;
        c.fillRect(x, y, 1.5 + rng() * 7, 1.2 + rng() * 2.4);
      }
      const grime = c.createLinearGradient(0, 850, 0, 1024);
      grime.addColorStop(0, 'rgba(16,14,10,0)'); grime.addColorStop(1, 'rgba(16,14,10,.55)');
      c.fillStyle = grime; c.fillRect(0, 850, 512, 174);
    });
    D.push(doorTex);
    const doorMat = mat(0xffffff, 0.62, { map: doorTex });

    this.doorPivot.position.set(-DOOR_W / 2, 0, 0);
    scene.add(this.doorPivot);
    const slab = box(this.doorPivot, DOOR_W, DOOR_H, 0.055, doorMat, DOOR_W / 2, DOOR_H / 2, -0.0275);
    void slab;
    // Raised moldings around the painted panels, outside face
    const moldMat = mat(0x365046, 0.6);
    for (const [x0, x1] of [[-0.43, -0.07], [0.07, 0.43]] as const)
      for (const [y0, y1] of [[1.68, 2.1], [0.24, 1.22]] as const) {
        const cx = (x0 + x1) / 2 + DOOR_W / 2, cy = (y0 + y1) / 2;
        box(this.doorPivot, x1 - x0 + 0.035, 0.028, 0.016, moldMat, cx, y1 + 0.008, -0.06);
        box(this.doorPivot, x1 - x0 + 0.035, 0.028, 0.016, moldMat, cx, y0 - 0.008, -0.06);
        box(this.doorPivot, 0.028, y1 - y0, 0.016, moldMat, x0 + DOOR_W / 2 - 0.008, cy, -0.06);
        box(this.doorPivot, 0.028, y1 - y0, 0.016, moldMat, x1 + DOOR_W / 2 + 0.008, cy, -0.06);
      }
    // Brass knocker he is ignoring, peephole, deadbolt, kick plate
    const hp = DOOR_W / 2; // hinge-relative x of door center
    cyl(this.doorPivot, 0.03, 0.03, 0.012, brass, hp + 0.02, 1.36, -0.062).rotation.x = Math.PI / 2;
    const ringGeo = new THREE.TorusGeometry(0.04, 0.007, 8, 22); D.push(ringGeo);
    const ring = new THREE.Mesh(ringGeo, brass);
    ring.position.set(hp + 0.02, 1.285, -0.082);
    ring.rotation.x = 0.16;
    this.doorPivot.add(ring);
    cyl(this.doorPivot, 0.014, 0.014, 0.008, brass, hp + 0.02, 1.57, -0.058).rotation.x = Math.PI / 2;
    cyl(this.doorPivot, 0.007, 0.007, 0.006, darkMetal, hp + 0.02, 1.57, -0.06).rotation.x = Math.PI / 2;
    cyl(this.doorPivot, 0.02, 0.02, 0.018, brass, hp + 0.02, 1.57, 0.008).rotation.x = Math.PI / 2;
    box(this.doorPivot, 1.0, 0.17, 0.008, mat(0x8d774e, 0.42, { metalness: 0.75 }), hp, 0.1, -0.058);
    cyl(this.doorPivot, 0.032, 0.032, 0.02, brass, hp + 0.44, 1.3, -0.064).rotation.x = Math.PI / 2;
    box(this.doorPivot, 0.055, 0.055, 0.03, brass, hp + 0.44, 1.3, 0.012);
    // Lever handles, both sides, on pivots so the latch can turn
    const lever = (z: number, dir: number) => {
      cyl(this.doorPivot, 0.038, 0.038, 0.018, brass, hp + 0.44, 1.06, z).rotation.x = Math.PI / 2;
      const g = new THREE.Group();
      g.position.set(hp + 0.44, 1.06, z + dir * 0.035);
      this.doorPivot.add(g);
      const arm = cyl(g, 0.011, 0.013, 0.135, brass, -0.062, 0, 0);
      arm.rotation.z = Math.PI / 2;
      const neck = cyl(g, 0.013, 0.013, 0.045, brass, 0, 0, -dir * 0.018);
      neck.rotation.x = Math.PI / 2;
      return g;
    };
    this.leverOut = lever(-0.066, -1);
    this.leverIn = lever(0.01, 1);
    for (const y of [0.32, 1.12, 1.95])
      box(this.doorPivot, 0.035, 0.11, 0.02, darkMetal, 0.012, y, 0.012);

    // Brass 07 beside the door
    const numTex = canvasTex(128, 80, (c) => {
      c.fillStyle = '#2a241c'; c.fillRect(0, 0, 128, 80);
      c.strokeStyle = '#b08a48'; c.lineWidth = 3; c.strokeRect(5, 5, 118, 70);
      c.fillStyle = '#d3ab63';
      c.font = '600 46px Georgia, serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('07', 64, 43);
    });
    D.push(numTex);
    box(scene, 0.24, 0.15, 0.018, mat(0xffffff, 0.4, { map: numTex }), 1.12, 1.92, -0.14);
  }

  private buildExterior(scene: THREE.Scene, mat: MatFn, box: BoxFn, cyl: CylFn): void {
    const D = this.disposables;
    const rng = mulberry(4242);
    const clapboard = getSharedClapboardTextures(this.maxAniso);
    const shingles = getSharedShingleTextures(this.maxAniso);
    const barkTex = getSharedBarkTextures(this.maxAniso);
    const leafTex = getSharedFoliageLeafTexture(this.maxAniso);
    const stone = getSharedMasonryStoneTextures(this.maxAniso);
    const glowTex = getSharedSoftGlowTexture();

    // Dusk sky: rich twilight amber-violet gradient with layered sunset clouds
    const skyTex = canvasTex(1024, 384, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 384);
      g.addColorStop(0, '#2a3958'); g.addColorStop(0.36, '#6e657d');
      g.addColorStop(0.68, '#c68468'); g.addColorStop(0.88, '#eba568');
      g.addColorStop(1, '#f4bd7d');
      c.fillStyle = g; c.fillRect(0, 0, 1024, 384);
      const sun = c.createRadialGradient(300, 330, 4, 300, 330, 240);
      sun.addColorStop(0, 'rgba(255,226,170,.95)');
      sun.addColorStop(0.22, 'rgba(255,190,120,.55)');
      sun.addColorStop(1, 'rgba(255,180,110,0)');
      c.fillStyle = sun; c.fillRect(0, 50, 780, 334);
      c.fillStyle = 'rgba(255,236,196,.95)';
      c.beginPath(); c.arc(300, 332, 21, 0, Math.PI * 2); c.fill();
      for (let i = 0; i < 64; i++) {
        const y = 24 + rng() * 255, w = 80 + rng() * 280;
        const cx = rng() * 1024;
        c.fillStyle = y > 185 ? `rgba(222,148,116,${0.14 + rng() * 0.22})` : `rgba(56,60,88,${0.18 + rng() * 0.22})`;
        c.beginPath(); c.ellipse(cx, y, w / 2, 4 + rng() * 8, 0, 0, Math.PI * 2); c.fill();
        if (y > 180) {
          c.fillStyle = 'rgba(255,212,158,0.16)';
          c.beginPath(); c.ellipse(cx - 12, y + 3, w * 0.36, 2 + rng() * 3, 0, 0, Math.PI * 2); c.fill();
        }
      }
    });
    D.push(skyTex);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, fog: false });
    D.push(skyMat);
    const skyGeo = new THREE.PlaneGeometry(210, 62); D.push(skyGeo);
    const sky = new THREE.Mesh(skyGeo, skyMat);
    sky.position.set(0, 17, -68);
    scene.add(sky);

    // Hero house facade: beveled clapboard siding, corner trim, stone skirt, porch columns, shingle roof
    const heroSidingMat = new THREE.MeshStandardMaterial({
      color: 0xb29e88,
      map: clapboard.map,
      bumpMap: clapboard.bumpMap,
      bumpScale: 0.016,
      roughnessMap: clapboard.roughnessMap,
      roughness: 0.88,
    });
    const heroRoofMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: shingles.map,
      bumpMap: shingles.bumpMap,
      bumpScale: 0.022,
      roughnessMap: shingles.roughnessMap,
      roughness: 0.92,
    });
    const stoneBaseMat = new THREE.MeshStandardMaterial({
      color: 0x827d75,
      map: stone.map,
      bumpMap: stone.bumpMap,
      bumpScale: 0.018,
      roughness: 0.9,
    });
    const trimMat = mat(0xe2d7c0, 0.78);
    D.push(heroSidingMat, heroRoofMat, stoneBaseMat);

    for (const s of [-1, 1]) {
      const w = 5.4 - 0.92;
      box(scene, w, 3.3, 0.1, heroSidingMat, s * (0.92 + w / 2), 1.65, -0.1);
      box(scene, w, 0.36, 0.16, stoneBaseMat, s * (0.92 + w / 2), 0.18, -0.12);
      box(scene, 0.14, 3.35, 0.16, trimMat, s * 5.36, 1.66, -0.12); // corner boards
    }
    box(scene, 1.84, 3.3 - DOOR_H - 0.08, 0.1, heroSidingMat, 0, (3.3 + DOOR_H + 0.08) / 2, -0.1);
    box(scene, 11.2, 0.16, 0.36, trimMat, 0, 3.36, -0.16);
    const roof = box(scene, 11.6, 0.12, 3.5, heroRoofMat, 0, 4.08, 1.12);
    roof.rotation.x = -0.42;
    const hood = box(scene, 2.5, 0.09, 1.45, heroRoofMat, 0, 2.95, -0.72);
    hood.rotation.x = -0.28;
    box(scene, 2.56, 0.07, 1.48, trimMat, 0, 2.9, -0.72).rotation.x = -0.28;
    // Porch columns & rails framing the stoop cleanly outside the doorway swing
    for (const px of [-1.42, 1.42]) {
      box(scene, 0.13, 2.86, 0.13, trimMat, px, 1.42, -1.55);
      box(scene, 0.2, 0.16, 0.2, trimMat, px, 0.08, -1.55);
      box(scene, 0.08, 2.9, 0.08, mat(0x4b4a4e, 0.45, { metalness: 0.4 }), px * 3.6, 1.45, -0.22); // gutter downspout
    }
    for (const rx of [-1.42, 1.42]) {
      box(scene, 0.07, 0.06, 1.38, trimMat, rx, 0.82, -0.86);
      box(scene, 0.05, 0.05, 1.38, trimMat, rx, 0.14, -0.86);
      for (let bi = 0; bi < 4; bi++) {
        box(scene, 0.032, 0.68, 0.032, trimMat, rx, 0.48, -0.35 - bi * 0.32);
      }
    }

    const warmGlass = new THREE.MeshPhysicalMaterial({
      color: 0xf4cf94,
      emissive: 0xd98d4c,
      emissiveIntensity: 0.82,
      roughness: 0.14,
      metalness: 0.06,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
    });
    D.push(warmGlass);
    const facadeWindow = (x: number, w: number, h: number, y: number) => {
      box(scene, w + 0.16, h + 0.16, 0.08, trimMat, x, y, -0.16);
      box(scene, w + 0.24, 0.06, 0.14, trimMat, x, y - h / 2 - 0.05, -0.19);
      box(scene, w, h, 0.06, warmGlass, x, y, -0.18);
      box(scene, 0.045, h, 0.075, trimMat, x, y, -0.19);
      box(scene, w, 0.045, 0.075, trimMat, x, y, -0.19);
      for (const s of [-1, 1])
        box(scene, 0.32, h + 0.06, 0.04, mat(0x2d443c, 0.85), x + s * (w / 2 + 0.24), y, -0.15);
    };
    facadeWindow(-2.45, 1.2, 1.58, 1.62);
    facadeWindow(2.9, 1.05, 1.35, 1.7);

    // Porch lantern + mailbox
    box(scene, 0.05, 0.2, 0.05, mat(0x24221f, 0.5, { metalness: 0.6 }), 1.12, 2.42, -0.2);
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xffe0ae, emissive: 0xffb36b, emissiveIntensity: 1.6, roughness: 0.4,
    });
    D.push(lanternMat);
    box(scene, 0.13, 0.19, 0.13, lanternMat, 1.12, 2.32, -0.3);
    box(scene, 0.18, 0.04, 0.18, mat(0x24221f, 0.5), 1.12, 2.44, -0.3);
    box(scene, 0.34, 0.26, 0.11, mat(0x33363c, 0.45, { metalness: 0.55 }), -1.18, 1.28, -0.2);
    const mailTop = cyl(scene, 0.055, 0.055, 0.34, mat(0x3a3e45, 0.45, { metalness: 0.55 }), -1.18, 1.41, -0.2);
    mailTop.rotation.z = Math.PI / 2;

    // Stoop, walkway, lawn, sidewalk, street, hill
    const concrete = canvasTex(256, 256, (c) => {
      c.fillStyle = '#8d867c'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 3200; i++) {
        c.fillStyle = ['#968f84', '#827b71', '#a0998e'][i % 3];
        c.fillRect(rng() * 256, rng() * 256, 2.2, 2.2);
      }
      c.strokeStyle = 'rgba(60,55,48,.7)'; c.lineWidth = 3; c.strokeRect(0, 0, 256, 256);
    }, true);
    D.push(concrete);
    const concMat = mat(0xffffff, 0.96, { map: concrete });
    box(scene, 3.1, 0.14, 1.75, concMat, 0, -0.07, -0.88);
    box(scene, 2.2, 0.07, 0.42, concMat, 0, -0.105, -1.92);
    const porchPoolGeo = new THREE.PlaneGeometry(2.8, 2.2);
    const porchPoolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffb870,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    D.push(porchPoolGeo, porchPoolMat);
    const porchPool = new THREE.Mesh(porchPoolGeo, porchPoolMat);
    porchPool.rotation.x = -Math.PI / 2;
    porchPool.position.set(0.35, 0.005, -0.85);
    scene.add(porchPool);

    const flat = (w: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
      const g = new THREE.PlaneGeometry(w, d); D.push(g);
      const o = new THREE.Mesh(g, m);
      o.rotation.x = -Math.PI / 2; o.position.set(x, y, z);
      scene.add(o); return o;
    };
    const grass = canvasTex(256, 256, (c) => {
      c.fillStyle = '#3b4a2e'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 5200; i++) {
        c.fillStyle = ['#46563a', '#35442c', '#4f603c', '#5c6640'][i % 4];
        c.fillRect(rng() * 256, rng() * 256, 1.6, 3.4);
      }
    }, true);
    grass.repeat.set(16, 8); D.push(grass);
    const grassMat = mat(0xffffff, 1, { map: grass });
    flat(64, 11.2, grassMat, 0, -0.135, -7.1);
    const walkTex = concrete.clone(); walkTex.repeat.set(1, 7); D.push(walkTex);
    flat(1.35, 11.6, mat(0xffffff, 0.96, { map: walkTex }), 0, -0.118, -7.5);
    flat(64, 1.0, concMat, 0, -0.125, -13.0);
    // Concrete curb along street edge
    box(scene, 64, 0.12, 0.18, concMat, 0, -0.13, -13.45);
    const asphalt = canvasTex(256, 128, (c) => {
      c.fillStyle = '#333338'; c.fillRect(0, 0, 256, 128);
      for (let i = 0; i < 1800; i++) {
        c.fillStyle = ['#3a3a40', '#2c2c31', '#43434a'][i % 3];
        c.fillRect(rng() * 256, rng() * 128, 2, 2);
      }
      c.fillStyle = 'rgba(220,190,120,.85)'; c.fillRect(18, 61, 92, 5);
    }, true);
    asphalt.repeat.set(10, 1); D.push(asphalt);
    flat(80, 4.4, mat(0xffffff, 0.94, { map: asphalt }), 0, -0.175, -15.6);

    const hillGeo = new THREE.PlaneGeometry(110, 33, 20, 30); D.push(hillGeo);
    hillGeo.rotateX(-Math.PI / 2);
    const hp2 = hillGeo.attributes.position;
    for (let i = 0; i < hp2.count; i++) {
      const z = hp2.getZ(i) - 33.5;
      hp2.setY(i, groundY(z) - 0.02 + Math.abs(hp2.getX(i)) * 0.012);
    }
    hillGeo.computeVertexNormals();
    const hillTex = grass.clone(); hillTex.repeat.set(22, 9); D.push(hillTex);
    const hill = new THREE.Mesh(hillGeo, mat(0xb9c0a4, 1, { map: hillTex }));
    hill.position.set(0, 0, -33.5);
    scene.add(hill);

    // Real branching trees and botanical shrubs (layered leaf-cluster cards + furrowed bark, zero sphere blobs)
    const barkMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: barkTex.map,
      bumpMap: barkTex.bumpMap,
      bumpScale: 0.024,
      roughness: 0.94,
    });
    const leafCardMat = new THREE.MeshStandardMaterial({
      color: 0xb6c4a4,
      map: leafTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.86,
    });
    const darkLeafCardMat = new THREE.MeshStandardMaterial({
      color: 0x8ea082,
      map: leafTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.9,
    });
    D.push(barkMat, leafCardMat, darkLeafCardMat);

    const sharedLeafCardGeo = new THREE.PlaneGeometry(1, 1);
    D.push(sharedLeafCardGeo);

    const addFoliageCluster = (
      parent: THREE.Object3D,
      cx: number, cy: number, cz: number,
      radius: number,
      m: THREE.Material,
    ) => {
      for (let c = 0; c < 3; c++) {
        const card = new THREE.Mesh(sharedLeafCardGeo, m);
        card.position.set(cx, cy, cz);
        card.scale.setScalar(radius * 2);
        card.rotation.y = (c * Math.PI) / 3 + rng() * 0.35;
        card.rotation.x = (rng() - 0.5) * 0.32;
        parent.add(card);
      }
    };

    const bush = (x: number, z: number, s: number) => {
      const y = groundY(z);
      for (let i = 0; i < 4; i++) {
        addFoliageCluster(
          scene,
          x + (rng() - 0.5) * s * 0.75,
          y + s * (0.34 + rng() * 0.16),
          z + (rng() - 0.5) * 0.35,
          s * (0.44 + rng() * 0.2),
          i % 2 ? leafCardMat : darkLeafCardMat,
        );
      }
    };
    bush(-1.9, -0.75, 0.75); bush(1.85, -0.7, 0.65);
    bush(-3.6, -0.8, 0.9); bush(3.9, -0.75, 0.85);

    const tree = (x: number, z: number, s: number) => {
      const y = groundY(z);
      const tg = new THREE.Group();
      tg.position.set(x, y, z);
      scene.add(tg);
      cyl(tg, 0.1 * s, 0.18 * s, 2.5 * s, barkMat, 0, 1.25 * s, 0, 10);
      // Primary angled limbs branching out into canopy
      for (let b = 0; b < 4; b++) {
        const ang = (b / 4) * Math.PI * 2 + rng() * 0.5;
        const limb = cyl(tg, 0.04 * s, 0.085 * s, 1.6 * s, barkMat, Math.cos(ang) * 0.42 * s, 2.55 * s, Math.sin(ang) * 0.42 * s, 7);
        limb.rotation.z = -Math.cos(ang) * 0.58;
        limb.rotation.x = Math.sin(ang) * 0.58;
        addFoliageCluster(
          tg,
          Math.cos(ang) * 0.95 * s,
          (3.25 + rng() * 0.55) * s,
          Math.sin(ang) * 0.95 * s,
          (0.95 + rng() * 0.35) * s,
          b % 2 ? leafCardMat : darkLeafCardMat,
        );
      }
      addFoliageCluster(tg, 0, 3.85 * s, 0, 1.15 * s, leafCardMat);
    };
    tree(-6.4, -5.5, 1.15); tree(6.8, -6.5, 1.3);
    tree(-11, -14.5, 1.2); tree(12.5, -13.5, 1.05);
    tree(-17, -26, 1.4); tree(18, -29, 1.5); tree(-8, -40, 1.6); tree(10, -43, 1.5);

    // Real residential houses: stone foundation, clapboard siding, pitched shingled gable roofs, eaves, chimneys, porches, paned windows
    const brickMat = mat(0x6e433a, 0.9);
    const doorWoodMat = mat(0x2f2520, 0.78);
    const gableCache = new Map<string, THREE.ExtrudeGeometry>();
    const house = (x: number, z: number, w: number, h: number, bodyTint: number, ry = 0) => {
      const g = new THREE.Group();
      g.position.set(x, groundY(z), z); g.rotation.y = ry;
      scene.add(g);
      const d = w * 0.76;
      const bodyMat = mat(bodyTint, 0.9, {
        map: clapboard.map,
        bumpMap: clapboard.bumpMap,
        bumpScale: 0.015,
        roughnessMap: clapboard.roughnessMap,
      });

      // Stone foundation plinth + clapboard main walls + corner trim boards
      box(g, w + 0.12, 0.42, d + 0.12, stoneBaseMat, 0, 0.21, 0);
      box(g, w, h, d, bodyMat, 0, 0.42 + h / 2, 0);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          box(g, 0.14, h + 0.04, 0.14, trimMat, sx * (w / 2 - 0.03), 0.42 + h / 2, sz * (d / 2 - 0.03));
        }
      }

      // Gable triangular walls
      const ridgeH = h * 0.42;
      const gKey = `${w.toFixed(1)}_${ridgeH.toFixed(1)}_${d.toFixed(1)}`;
      let gableGeo = gableCache.get(gKey);
      if (!gableGeo) {
        const sh = new THREE.Shape();
        sh.moveTo(-w / 2, 0);
        sh.lineTo(w / 2, 0);
        sh.lineTo(0, ridgeH);
        sh.closePath();
        gableGeo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false });
        gableGeo.translate(0, 0, -d / 2);
        gableCache.set(gKey, gableGeo);
        D.push(gableGeo);
      }
      const gable = new THREE.Mesh(gableGeo, bodyMat);
      gable.position.y = 0.42 + h;
      g.add(gable);

      // Pitched shingle roof slopes + fascia overhang
      const halfSpan = w / 2 + 0.35;
      const slopeLen = Math.hypot(halfSpan, ridgeH);
      const slopeAng = Math.atan2(ridgeH, w / 2);
      const roofYBase = 0.42 + h + ridgeH / 2 + 0.04;
      for (const side of [-1, 1]) {
        const slope = box(g, slopeLen, 0.1, d + 0.65, heroRoofMat, side * (halfSpan * 0.48), roofYBase, 0);
        slope.rotation.z = -side * slopeAng;
        const fascia = box(g, slopeLen + 0.02, 0.08, 0.08, trimMat, side * (halfSpan * 0.48), roofYBase - 0.04, d / 2 + 0.32);
        fascia.rotation.z = -side * slopeAng;
      }

      // Brick chimney with cap
      box(g, 0.56, ridgeH + 0.9, 0.56, brickMat, w * 0.24, 0.42 + h + ridgeH * 0.6, -d * 0.14);
      box(g, 0.66, 0.09, 0.66, concMat, w * 0.24, 0.42 + h + ridgeH + 0.45, -d * 0.14);

      // Covered front porch (facing +Z toward street/house)
      const porchW = w * 0.46;
      const porchD = 1.25;
      const pz = d / 2 + porchD / 2;
      box(g, porchW, 0.22, porchD, concMat, -w * 0.12, 0.11, pz);
      box(g, porchW * 0.55, 0.12, 0.42, concMat, -w * 0.12, 0.06, pz + porchD / 2 + 0.18);
      const porchRoof = box(g, porchW + 0.25, 0.09, porchD + 0.25, heroRoofMat, -w * 0.12, 2.55, pz);
      porchRoof.rotation.x = 0.16;
      for (const px of [-porchW / 2 + 0.1, porchW / 2 - 0.1]) {
        box(g, 0.11, 2.25, 0.11, trimMat, -w * 0.12 + px, 1.32, pz + porchD / 2 - 0.12);
      }

      // Front door & multi-paned recessed windows
      const frontZ = d / 2 + 0.02;
      box(g, 0.92, 1.98, 0.07, trimMat, -w * 0.14, 1.42, frontZ);
      box(g, 0.78, 1.88, 0.08, doorWoodMat, -w * 0.14, 1.4, frontZ + 0.01);
      for (const [wx, wy] of [[-0.32, 0.7], [0.06, 0.7], [0.34, 0.7], [0.24, 0.34]] as const) {
        if (rng() > 0.18) {
          const cx = wx * w, cy = wy * h + 0.42;
          box(g, 0.76, 0.96, 0.07, trimMat, cx, cy, frontZ);
          box(g, 0.64, 0.84, 0.05, warmGlass, cx, cy, frontZ + 0.02);
          box(g, 0.04, 0.84, 0.07, trimMat, cx, cy, frontZ + 0.03);
          box(g, 0.64, 0.04, 0.07, trimMat, cx, cy, frontZ + 0.03);
        }
      }
      return g;
    };
    house(-9.6, -2.5, 6.4, 3.6, 0xb8ad9e, 0.1);
    house(10.2, -3.2, 6.8, 3.9, 0xc2b29e, -0.08);
    house(-16.5, -20, 7, 4, 0xa89b94, 0.22);
    house(17.5, -22, 7.4, 4.2, 0xb0a094, -0.18);
    house(-12, -33, 7.6, 4.4, 0x9b9396, 0.12);
    house(13.5, -36, 8, 4.6, 0xa49690, -0.1);
    house(-24, -40, 8.4, 4.8, 0x948c96, 0.2);
    house(25, -43, 8.4, 4.8, 0x998e94, -0.16);
    house(-4, -47, 8, 4.6, 0x928a94, 0.05);
    house(7, -49, 8.6, 5, 0x968c92, -0.04);

    // Streetlights with sodium light cones & road pools
    const poleMat = mat(0x2e2e33, 0.45, { metalness: 0.65 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
    const streetPoolGeo = new THREE.PlaneGeometry(5.2, 5.2);
    const streetPoolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffbe74,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    D.push(bulbMat, streetPoolGeo, streetPoolMat);
    for (const x of [-15, -7.2, 7.2, 15]) {
      cyl(scene, 0.035, 0.05, 4.6, poleMat, x, 2.15, -13.2);
      const arm = cyl(scene, 0.025, 0.025, 1.1, poleMat, x, 4.5, -13.7);
      arm.rotation.x = Math.PI / 2.25;
      const g = new THREE.SphereGeometry(0.11, 12, 9); D.push(g);
      const b = new THREE.Mesh(g, bulbMat);
      b.position.set(x, 4.42, -14.15);
      scene.add(b);
      const sPool = new THREE.Mesh(streetPoolGeo, streetPoolMat);
      sPool.rotation.x = -Math.PI / 2;
      sPool.position.set(x, -0.165, -14.4);
      scene.add(sPool);
    }
  }

  private buildCrowd(assets: AssetStore, contact: (parent: THREE.Object3D) => THREE.Mesh): void {
    // NO FAKES: 48 real perfSplat clones staged deep across lawn, street & hill + 8 hero clones = 56 real men total.
    const rng = mulberry(22783);
    const anchors: { x: number; z: number; yaw: number }[] = [
      // Close lawn rows (filling directly behind CLONES)
      { x: -1.65, z: -5.4, yaw: 0.22 }, { x: -0.25, z: -5.9, yaw: 0.04 }, { x: 1.25, z: -5.8, yaw: -0.16 },
      { x: 2.9, z: -6.4, yaw: -0.28 }, { x: -3.4, z: -6.8, yaw: 0.32 }, { x: -1.1, z: -7.2, yaw: 0.08 },
      { x: 0.75, z: -7.5, yaw: -0.05 }, { x: 2.3, z: -7.9, yaw: -0.2 }, { x: -2.4, z: -8.3, yaw: 0.24 },
      { x: -0.1, z: -8.8, yaw: 0.02 }, { x: 1.8, z: -9.2, yaw: -0.14 }, { x: 3.9, z: -9.5, yaw: -0.34 },
      { x: -4.2, z: -9.8, yaw: 0.36 }, { x: -1.6, z: -10.5, yaw: 0.14 }, { x: 0.6, z: -10.8, yaw: -0.04 },
      { x: 2.9, z: -11.4, yaw: -0.22 },
      // Sidewalk & across the street
      { x: -5.4, z: -12.8, yaw: 0.28 }, { x: -3.2, z: -13.1, yaw: 0.18 }, { x: -1.2, z: -13.4, yaw: 0.08 },
      { x: 0.9, z: -13.3, yaw: -0.06 }, { x: 3.4, z: -13.6, yaw: -0.2 }, { x: 5.8, z: -13.8, yaw: -0.32 },
      { x: -6.8, z: -15.4, yaw: 0.3 }, { x: -4.1, z: -15.8, yaw: 0.2 }, { x: -1.8, z: -16.1, yaw: 0.1 },
      { x: 0.4, z: -16.2, yaw: -0.03 }, { x: 2.6, z: -16.4, yaw: -0.14 }, { x: 5.1, z: -16.5, yaw: -0.26 },
      // Rising dusk hillside silhouettes sold by atmosphere + long lens
      { x: -8.5, z: -19.2, yaw: 0.26 }, { x: -5.2, z: -19.6, yaw: 0.18 }, { x: -2.2, z: -20.1, yaw: 0.08 },
      { x: 0.8, z: -20.4, yaw: -0.04 }, { x: 3.8, z: -20.8, yaw: -0.14 }, { x: 7.4, z: -21.2, yaw: -0.24 },
      { x: -10.4, z: -24.5, yaw: 0.28 }, { x: -6.2, z: -24.8, yaw: 0.18 }, { x: -2.4, z: -25.2, yaw: 0.08 },
      { x: 1.5, z: -25.6, yaw: -0.06 }, { x: 5.6, z: -25.9, yaw: -0.18 }, { x: 9.8, z: -26.4, yaw: -0.28 },
      { x: -8.8, z: -31.0, yaw: 0.22 }, { x: -3.8, z: -31.4, yaw: 0.1 }, { x: 1.4, z: -31.8, yaw: -0.05 },
      { x: 6.4, z: -32.2, yaw: -0.16 }, { x: -5.5, z: -37.2, yaw: 0.14 }, { x: 0.2, z: -37.6, yaw: 0 },
      { x: 5.8, z: -38.0, yaw: -0.14 }, { x: 11.2, z: -34.5, yaw: -0.26 },
    ];

    for (let i = 0; i < anchors.length; i++) {
      const p = anchors[i];
      const y = groundY(p.z);
      const sc = 0.96 + rng() * 0.08;
      const actor = new ManActor(assets, this.maxAniso, { usePerfTier: true, cloneMaterials: true });
      actor.root.position.set(p.x, y, p.z);
      actor.root.rotation.y = p.yaw;
      actor.root.scale.setScalar(sc);
      this.crowdGroup.add(actor.root);

      const shadow = contact(this.crowdGroup);
      shadow.position.set(p.x, y + 0.006, p.z);

      this.crowdActors.push({
        actor,
        x: p.x,
        y,
        z: p.z,
        yaw: p.yaw,
        scale: sc,
        seed: 2200 + i * 7,
        arriveAt: i < 16 ? 24 : 24 + clamp01((-p.z - 5) / 34) * 34,
        shadow,
      });
    }
  }

  onAssetsChanged(assets: AssetStore): void {
    this.tvMat.map = assets.videoTexture ?? this.tvFallback;
    this.tvMat.needsUpdate = true;
    this.hero.rebuildVisual(this.maxAniso);
    this.clones.forEach((c) => c.rebuildVisual(this.maxAniso));
    for (let i = 0; i < this.crowdActors.length; i++) {
      this.crowdActors[i].actor.rebuildVisual(this.maxAniso);
    }
    this.knockHandOffset = null; // re-measure the new capture's hand
    this.rebuildPlaques(assets);
  }

  update(
    song: SongState, dt: number, assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    if (this.tvMat.map !== (assets.videoTexture ?? this.tvFallback)) {
      this.tvMat.map = assets.videoTexture ?? this.tvFallback;
      this.tvMat.needsUpdate = true;
    }
    // Seek detection: the rig applies clipPhaseOffset only on a clip
    // (re)start, so a jump forces one idle frame (scene 15's trick).
    if (this.prevSongTime >= 0 && Math.abs(t - (this.prevSongTime + dt)) > 0.35)
      this.rephaseFrames = 1;
    this.prevSongTime = t;
    const liveDt = song.isSilence ? 0 : dt;

    // The door itself: rattle, latch, swing, settle
    const openU = smoothstep(25.7, 28.4, t);
    const shake = doorShake(t) * (1 - openU);
    const settle = t > 28.4 ? Math.sin((t - 28.4) * 5.2) * Math.exp(-(t - 28.4) * 1.7) * 0.035 : 0;
    this.doorPivot.rotation.y = -1.84 * openU + settle + shake * 0.007;
    this.doorPivot.position.z = shake * 0.0045;
    const latch = smoothstep(25.1, 25.6, t) * (1 - smoothstep(28.6, 29.6, t));
    this.leverIn.rotation.z = latch * 0.55;
    this.leverOut.rotation.z = latch * 0.55;

    // Nobody outside is drawn until the door is about to open
    const crowdOn = t >= 23.6;
    this.crowdGroup.visible = crowdOn;
    this.hemi.intensity = 0.98 - song.valleyFactor * 0.12 + song.climaxFactor * 0.09;
    this.porchLight.intensity = 9 + openU * 4 + song.valleyFactor * 3;

    this.updateHero(song, liveDt, assets);
    this.updateClones(song, liveDt, crowdOn);
    this.updateCrowdActors(song, liveDt, crowdOn);

    const { mm, handheld } = cameraMode === 'one-take' ? this.oneTake(t) : this.sequence(t);
    if (!song.isSilence && handheld > 0) {
      // A person holding the camera, not an earthquake
      this.camera.position.x += (Math.sin(t * 1.55) * 0.012 + Math.sin(t * 0.57) * 0.02) * handheld;
      this.camera.position.y += Math.sin(t * 2.1 + 1.1) * 0.009 * handheld;
      this._look.x += Math.sin(t * 1.15 - 0.6) * 0.016 * handheld;
      this._look.y += Math.cos(t * 1.7 - 0.4) * 0.01 * handheld;
    }
    this.camera.lookAt(this._look);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    return {
      cameraOverride: true,
      focusDistance: Math.max(0.4, this.camera.position.distanceTo(this._look)),
      aperture: 0.08,
      exposure: 1.04,
      // One-take only: the breath of frosted glass as we pass through it
      globalBlur: cameraMode === 'one-take'
        ? smoothstep(9.7, 10.4, t) * (1 - smoothstep(10.7, 11.6, t)) * 0.85
        : 0,
    };
  }

  private updateHero(song: SongState, dt: number, assets: AssetStore): void {
    const t = song.time;
    const rise = smoothstep(13.0, 16.1, t);
    const walking = (t >= 17 && t < 21.3) || (t >= 204 && t < 208);
    let x = 0, y = 0, z = 0;

    if (t < 17) {
      // Sunk in the couch, then up out of it: root, knees and a forward
      // hunch that peaks mid-rise, the way a person actually stands.
      y = -0.48 * (1 - rise);
      z = lerp(5.48, 4.92, rise);
    } else if (t < 21.3) {
      const u = travelU(t, 17, 21.3); // 4 m in 4.3 s, matched to the clip
      z = lerp(4.92, 0.94, u);
      x = lerp(0, 0.22, smoothstep(0.5, 1, u));
    } else if (t < 204) {
      x = track(t, [
        [21.3, 0.22], [25.2, 0.22], [28.4, 0.58], [31, 0.5], [40, 0.68],
        [54, 0.68], [60, 0.5], [92, 0.56], [126, 0.58], [174, 0.58],
        [182, 0.3], [204, 0.3],
      ]);
      z = track(t, [
        [21.3, 0.94], [22.4, 0.58], [23.6, 0.58], [24.6, 0.84], [28.4, 1.16],
        [31, 0.58], [40, 1.02], [54, 1.02], [60, 0.52], [126, 0.55],
        [174, 0.55], [182, 0.38], [204, 0.38],
      ]);
    } else if (t < 208) {
      const u = travelU(t, 204, 208); // out onto the stoop, among himself
      x = lerp(0.3, -0.05, u);
      z = lerp(0.38, -1.28, u);
    } else {
      x = -0.05; z = -1.28;
    }
    const yaw = track(t, [
      [0, Math.PI], [25, Math.PI], [28.4, Math.PI + 0.38], [44, Math.PI + 0.3],
      [50, Math.PI + 1.1], [58, Math.PI + 1.1], [66, Math.PI + 0.25],
      [126, Math.PI + 0.35], [136, Math.PI + 0.85], [174, Math.PI + 0.85],
      [184, Math.PI + 0.12], [204, Math.PI], [208.2, Math.PI], [211.2, 0], [228, 0],
    ]);

    const hasWalk = Boolean(assets.clips.walk);
    if (walking && !hasWalk) y += Math.abs(Math.sin(t * 6.4)) * 0.032; // fallback gait
    this.hero.root.position.set(x, y, z);
    this.hero.root.rotation.y = yaw;
    this.heroShadow.position.set(x, Math.max(0.006, y + 0.006), z);
    this.heroShadow.visible = t >= 16.4; // not under the couch

    const alert = smoothstep(9.4, 11.2, t);
    const peep = smoothstep(21.8, 22.6, t) * (1 - smoothstep(23.6, 24.6, t));
    const reveal = smoothstep(26.5, 28.6, t);
    const scan = smoothstep(30, 36, t) * (1 - smoothstep(196, 206, t));
    const nod = song.isSilence ? 0
      : song.rawBeatPulse * clamp01(song.climaxFactor * 0.7 + song.surgeFactor);
    const rephasing = this.rephaseFrames > 0;
    if (rephasing) this.rephaseFrames--;
    // Seated is played sunk and couch-hidden on purpose: render probes
    // showed a pelvis-pitch "real" sit slouches the splat diagonally and
    // dangles the shins, while the sunk torso + couch front reads clean.
    // Walk clip locked to the root by measurement, not by feel: the clip
    // strides at 1.552 m/s, the root averages 0.93 m/s indoors (0.42 for
    // the step out), and travelU eases its ends -- so the rate is the
    // root's instantaneous speed over the clip's, and the seek phase is
    // distance actually travelled. Feet plant instead of skating.
    const seg = t < 100 ? { t0: 17, t1: 21.3, d: 3.99 } : { t0: 204, t1: 208, d: 1.7 };
    const walkRate = (seg.d * travelRate(t, seg.t0, seg.t1)) / WALK_CLIP_MS;
    const walkPhase = (seg.d * travelU(t, seg.t0, seg.t1)) / WALK_CLIP_MS;

    this.hero.setPose(
      {
        clipKind: rephasing ? 'standingIdle' : walking && hasWalk ? 'walk' : 'standingIdle',
        clipPhaseOffset: walking ? walkPhase + 0.001 : 0.001,
        stripHorizontalRootMotion: true,
        kneeBendDeg: lerp(84, 6, rise) + peep * 7 + song.valleyFactor * 4 * reveal,
        torsoLeanDeg:
          (-8 + alert * 6) * (1 - rise) + Math.sin(rise * Math.PI) * 17 +
          peep * 13 + (walking && !hasWalk ? 5 : 0) +
          reveal * 2 + song.valleyFactor * 3.5 * reveal + nod * 3,
        headPitchDeg:
          (7 - alert * 8) * (1 - rise) + peep * 5 -
          reveal * 4 * (1 - smoothstep(200, 210, t)) + nod * 7 +
          // One small nod at the end, to us
          smoothstep(216.5, 217.4, t) * (1 - smoothstep(217.8, 219, t)) * 9,
        headYawDeg:
          // Ear toward the door, then two minutes of looking at himself
          alert * (1 - rise) * -14 + Math.sin(t * 0.32) * 17 * scan * (1 - song.valleyFactor * 0.4),
        headRollDeg: song.valleyFactor * 4 * reveal,
        eyeClosed: 0.42 * (1 - alert),
        browExpr: clamp01(peep * 0.5 + reveal * (1 - smoothstep(40, 70, t)) * 0.8),
        jawDeg:
          smoothstep(27, 28.6, t) * (1 - smoothstep(34, 41, t)) * 7 +
          song.peakWindowFactor * 3,
        handReach:
          peep * 0.32 +
          smoothstep(24.3, 25.2, t) * (1 - smoothstep(28.4, 30, t)) * 0.92,
        shoulderBounce: nod * 0.7,
        breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.3 + reveal * 0.1,
      },
      walking && hasWalk && !rephasing ? dt * walkRate : dt,
    );
  }

  private updateClones(song: SongState, dt: number, crowdOn: boolean): void {
    const t = song.time;
    const nod = song.isSilence ? 0
      : song.rawBeatPulse * clamp01(
          song.peakWindowFactor + song.climaxFactor * 0.6 + song.surgeFactor * 0.9,
        );

    for (let i = 0; i < this.clones.length; i++) {
      const a = this.clones[i];
      const isKnocker = i === 0;

      if (isKnocker && t < 7.6) {
        // Just the hand in frame: the real capture, arm raised to the panel,
        // root servoed from the measured wrist so the fist lands on the wood.
        a.root.visible = true;
        this.cloneShadows[i].visible = false;
        a.root.rotation.y = 0;
        const drop = smoothstep(6.6, 7.6, t);
        // Wrist target: render-tuned -- 8.5 cm left a visible gap, 3 cm
        // buried the fingers in the slab; 6.5 lands the knuckles on it
        const hx = KNOCK_HAND[0], hy = KNOCK_HAND[1] - drop * 0.2;
        const hz = DOOR_FACE_Z - 0.065 - knockGap(t);
        if (this.knockHandOffset) {
          a.root.position.set(
            hx - this.knockHandOffset.x,
            hy - this.knockHandOffset.y,
            hz - this.knockHandOffset.z,
          );
        } else if (a.root.position.z < -1.4) {
          a.root.position.set(0.16, 0, -0.74); // first frame: plausible, then measured
        }
        a.setPose(
          {
            clipKind: 'standingIdle',
            stripHorizontalRootMotion: true,
            handReach: 1 - drop * 0.35,
            torsoLeanDeg: 6,
            headPitchDeg: 4,
            breath: 0.2,
          },
          dt,
        );
        if (!this.knockHandOffset && t < 6.6) {
          const hand = a.getBoneWorldPosition('hand_r', this._v);
          if (hand) {
            this.knockHandOffset = hand.clone().sub(a.root.position);
            a.root.position.set(
              hx - this.knockHandOffset.x,
              hy - this.knockHandOffset.y,
              hz - this.knockHandOffset.z,
            );
          } else {
            a.root.position.set(0.16, -drop * 0.04, -0.6 - knockGap(t));
          }
        } else if (!this.knockHandOffset) {
          a.root.position.set(0.16, -drop * 0.04, -0.6 - knockGap(t));
        }
        continue;
      }

      a.root.visible = crowdOn;
      this.cloneShadows[i].visible = crowdOn;
      if (!crowdOn) continue;
      const home = CLONES[i];
      // The knocker steps back into the front of the crowd while we are inside
      a.root.position.set(home.x, groundY(home.z), home.z);
      a.root.rotation.y = home.yaw + (t > 208 ? (i % 2 ? -0.12 : 0.1) : 0);

      // One casual gesture at a time, each starting on a cut
      let gesture: GestureMode = 'none';
      if (isKnocker && t >= 85 && t < 98) gesture = 'beckon';
      else if (i === 1 && t >= 38 && t < 48) gesture = 'waveOff';
      else if (i === 2 && t >= 58 && t < 66) gesture = 'point';
      else if (i === 4 && t >= 174 && t < 184) gesture = 'beckon';

      a.setPose(
        {
          clipKind: 'standingIdle',
          clipPhaseOffset: i * 0.83 + 0.001,
          stripHorizontalRootMotion: true,
          idleSeed: 1616 + i,
          idleAmount: 1 - song.valleyFactor * 0.22,
          idleStyle: 'standing',
          gestureMode: gesture,
          gesturePhase: t * 0.9 + i * 1.7,
          gestureIntensity: 0.8,
          headPitchDeg: nod * (6 + (i % 3) * 1.6),
          shoulderBounce: nod * 0.75,
          jawDeg: song.peakWindowFactor * (i % 2 ? 3.5 : 1.5),
          breath: song.isSilence ? 0 : 0.24 + song.beatPulse * 0.26,
        },
        dt,
      );
    }
  }

  private updateCrowdActors(song: SongState, dt: number, crowdOn: boolean): void {
    if (!crowdOn) return;
    const t = song.time;
    const nod = song.isSilence ? 0
      : song.rawBeatPulse * clamp01(
          song.peakWindowFactor + song.climaxFactor * 0.55 + song.surgeFactor * 0.85,
        );
    this.crowdFrameTick++;
    const stepAll = dt === 0 || this.rephaseFrames > 0 || !this.isSoftwareGl;

    for (let i = 0; i < this.crowdActors.length; i++) {
      const c = this.crowdActors[i];
      const arrived = t >= c.arriveAt;
      c.actor.root.visible = arrived;
      c.shadow.visible = arrived;
      if (!arrived) continue;

      if (!stepAll && (this.crowdFrameTick + i) % 2 !== 0) continue;

      c.actor.setPose(
        {
          clipKind: 'standingIdle',
          clipPhaseOffset: (i % 13) * 0.61 + 0.001,
          stripHorizontalRootMotion: true,
          idleSeed: c.seed,
          idleAmount: 1 - song.valleyFactor * 0.25,
          idleStyle: 'standing',
          headPitchDeg: nod * (5 + (i % 3) * 1.5),
          shoulderBounce: nod * 0.65,
          breath: song.isSilence ? 0 : 0.22 + song.beatPulse * 0.24,
        },
        stepAll ? dt : dt * 2,
      );
    }
  }

  private sequence(t: number): { mm: number; handheld: number } {
    const s = SHOTS.find((x) => t >= x.t0 && t < x.t1) ?? SHOTS[SHOTS.length - 1];
    const e = smoothstep(s.t0, s.t1, t);
    this.camera.position.set(
      lerp(s.posA[0], s.posB[0], e),
      lerp(s.posA[1], s.posB[1], e),
      lerp(s.posA[2], s.posB[2], e),
    );
    this._look.set(
      lerp(s.lookA[0], s.lookB[0], e),
      lerp(s.lookA[1], s.lookB[1], e),
      lerp(s.lookA[2], s.lookB[2], e),
    );
    if (s.trackHero) {
      const p = this.hero.root.position;
      this._look.lerp(this._v.set(p.x, p.y + 1.28, p.z), s.trackHero);
    }
    return { mm: lerp(s.mmA, s.mmB, e), handheld: s.still ?? 1 };
  }

  private oneTake(t: number): { mm: number; handheld: number } {
    let a = ONE_TAKE[0], b = ONE_TAKE[ONE_TAKE.length - 1];
    for (let i = 0; i < ONE_TAKE.length - 1; i++)
      if (t >= ONE_TAKE[i].t && t <= ONE_TAKE[i + 1].t) {
        a = ONE_TAKE[i]; b = ONE_TAKE[i + 1]; break;
      }
    const e = smoothstep(a.t, b.t, t);
    this.camera.position.set(
      lerp(a.pos[0], b.pos[0], e),
      lerp(a.pos[1], b.pos[1], e),
      lerp(a.pos[2], b.pos[2], e),
    );
    this._look.set(
      lerp(a.look[0], b.look[0], e),
      lerp(a.look[1], b.look[1], e),
      lerp(a.look[2], b.look[2], e),
    );
    // The operator keeps him in frame while he walks
    const trackAmt = smoothstep(16.5, 18, t) * (1 - smoothstep(21, 23, t)) * 0.7;
    if (trackAmt > 0.01) {
      const p = this.hero.root.position;
      this._look.lerp(this._v.set(p.x, p.y + 1.28, p.z), trackAmt);
    }
    return { mm: lerp(a.mm, b.mm, e), handheld: t < 7.6 ? 0.25 : 0.9 };
  }

  dispose(): void {
    this.plaqueKit?.dispose();
    this.plaqueKit = null;
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.clones = [];
    this.crowdActors = [];
  }
}

type MatFn = (color: number, roughness?: number, extra?: object) => THREE.MeshStandardMaterial;
type BoxFn = (
  parent: THREE.Object3D, w: number, h: number, d: number,
  m: THREE.Material, x: number, y: number, z: number, ry?: number,
) => THREE.Mesh;
type CylFn = (
  parent: THREE.Object3D, r0: number, r1: number, h: number,
  m: THREE.Material, x: number, y: number, z: number, seg?: number,
) => THREE.Mesh;
