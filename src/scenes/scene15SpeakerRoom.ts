import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import {
  BAR_INTERVAL,
  BEAT_INTERVAL,
  SongState,
  clamp01,
  easeInOutCubic,
  smoothstep,
} from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, CameraShot, focalMmToFovDeg, roboticCranePosition } from '../engine/cinematicDirector';
import { applyCraneCameraOrientation } from '../engine/craneRig';
import { ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAcousticBassTrapPillar,
  addAirVent,
  addBaseboardBox,
  addChromeJewelryCables,
  addElectricalOutlet,
  addFlightCaseCluster,
  addFrostedPinkPanel,
  addHologramButterflies,
  addIndustrialPumpTower,
  addLedStrip,
  addRealAlbumPlaques,
  addRetroLoungeBanquette,
  addServerTelemetryRack,
  addSmokedGlassPartition,
  addWallTelemetryScreen,
  createRetroMaterials,
  getSharedAcousticDiffuserTextures,
  HologramButterflySystem,
} from '../engine/roomDetails';

/**
 * 15. THE SPEAKER ROOM (Lotty, Dec 10 punch-up)
 *
 * A huge, empty, pale hall. One small real Lotty dead center, nodding to the
 * beat, in front of a stepped wall of massive PA towers — plus side and rear
 * towers so the 1:18 full 360 reveals he is encircled, not just backed.
 *
 * Speakers are built like speakers, not decorated boxes: the cabinet front
 * is a real baffle plate with circular/rectangular holes cut in it, a dark
 * cavity behind, paper cones (curved lathe profile, concentric-ridge
 * texture) recessed into the hole, rubber half-roll surrounds that flex at
 * half the cone's excursion, dust caps, steel mounting flanges with
 * instanced screws, port tubes with depth, rectangular horn flares, tolex,
 * aluminium edge extrusion, corner protectors, badges, LEDs, dolly boards
 * and thick cables snaking to amp racks.
 *
 * Bass is a kick envelope (fast attack, decay, rebound oscillation), not a
 * sine wobble: cones pump in phase, floor dust jumps with a travel-time
 * delay, faint air rings leave the big subs on every beat, ceiling lights
 * sag under load, and at 1:18 the whole wall surges and shakes the handheld
 * camera. He keeps nodding through all of it.
 *
 * Camera: this scene drives its own camera (cameraOverride, same convention
 * as scene 8) using the cinematicDirector shot shape — bar-timed shots,
 * eased dolly/orbit, focalMmToFovDeg, MK-ULTRA handheld on top (breathing,
 * footsteps, late reframe, Dutch roll, zoom hunt) — because the bass shake
 * has to be summed with the handheld, and the director's table has no
 * scene-15 entry yet. A director entry, if added for the Record<SceneId>
 * type, is only a fallback.
 */

// ---------------------------------------------------------------------------
// Small deterministic helpers (no Math.random: scrub-safe, stills match)
// ---------------------------------------------------------------------------

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function canvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: { srgb?: boolean; repeat?: boolean; aniso?: number } = {},
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const tex = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = opts.aniso ?? 1;
  return tex;
}

/**
 * Kick/bass envelope for a beat fraction: ~40ms attack, exponential decay,
 * then a smaller rebound oscillation as the cone settles. Peaks at 1.
 */
function kickEnvelope(beatFrac: number): number {
  const f = clamp01(beatFrac);
  const attack = smoothstep(0, 0.07, f);
  const decay = Math.exp(-3.4 * Math.max(0, f - 0.07));
  const rebound =
    -0.3 * Math.sin(clamp01((f - 0.07) / 0.93) * Math.PI * 2.2) * Math.exp(-2.6 * f);
  return attack * (decay + rebound);
}

/** Kick envelope at an absolute song time (for dust travel-time delays). */
function kickAtTime(t: number): number {
  if (t < 0) return 0;
  const beat = t / BEAT_INTERVAL;
  const idx = Math.floor(beat);
  return kickEnvelope(beat - idx) * (idx % 4 === 0 ? 1.18 : 1);
}

// ---------------------------------------------------------------------------
// Shot table — bars, same shape/conventions as cinematicDirector.
// Wide dominates; proof times land on hero frames:
//   0:10 extreme wide · 1:18 spin start, wall surging behind him ·
//   2:30 valley extreme wide · 3:15 surge wide · 3:45 final symmetric wide.
// ---------------------------------------------------------------------------

const SHOTS: CameraShot[] = [
  // Smooth cinematic glides slightly above eye level (y ~ 1.9..2.4m), going cleanly in and out
  { startBar: 0, endBar: 6, focalMm: 23, focalMmB: 28, posA: [-3.2, 2.35, 12.2], posB: [0.6, 2.05, 8.6], lookA: [0, 1.85, -2.5], lookB: [0, 1.75, -1.6], crane: { base: [0, 0.6, 16.8] }, aperture: 0 },
  { startBar: 6, endBar: 10, focalMm: 28, focalMmB: 32, posA: [-4.6, 1.98, 7.2], posB: [3.6, 2.15, 5.8], lookA: [0, 1.72, -1.2], lookB: [0, 1.72, -1.2], aperture: 0 },
  { startBar: 10, endBar: 14, focalMm: 36, focalMmB: 48, posA: [2.4, 2.05, 5.4], posB: [0.95, 1.92, 3.2], lookA: [0, 1.56, 0], lookB: [0, 1.56, 0], aperture: 0.1 },
  // Smooth push toward center subs & back out
  { startBar: 14, endBar: 18, focalMm: 34, posA: [-1.8, 2.05, -2.8], posB: [1.6, 2.15, -4.4], lookA: [-0.2, 1.7, -7.6], lookB: [0.2, 1.85, -7.6], aperture: 0.08 },
  { startBar: 18, endBar: 23, focalMm: 25, posA: [-5.4, 2.15, 9.2], posB: [-2.4, 2.4, 7.2], lookA: [0, 1.9, -2.4], lookB: [0, 1.85, -2.0], crane: { base: [0, 0.6, 16.8] }, aperture: 0 },
  { startBar: 23, endBar: 27, focalMm: 30, posA: [0, 2.12, 7.4], posB: [0, 2.25, 5.6], lookA: [0, 1.65, -0.6], lookB: [0, 1.65, -0.6], orbitDeg: [-44, 44], orbitCenter: [0, 0, 0], aperture: 0 },
  { startBar: 27, endBar: 30, focalMm: 24, posA: [2.8, 1.95, 5.6], posB: [0.8, 2.05, 7.8], lookA: [0, 1.8, -2.0], lookB: [0, 1.8, -2.0], aperture: 0 },
  { startBar: 30, endBar: 32, focalMm: 26, focalMmB: 24, posA: [0.9, 1.95, 4.4], posB: [0, 2.2, 9.2], lookA: [0, 1.8, -1.6], lookB: [0, 1.9, -1.8], aperture: 0 },
  // 1:18 Climax smooth full 360 around him slightly above eye level
  { startBar: 32, endBar: 35, focalMm: 24, posA: [0, 2.1, 6.8], posB: [0, 2.35, 6.2], lookA: [0, 1.58, 0], lookB: [0, 1.58, 0], orbitDeg: [0, 360], orbitCenter: [0, 0, 0], aperture: 0 },
  // Mind-bending smooth crane inversion (0 -> 180 -> 0)
  { startBar: 35, endBar: 42, focalMm: 26, posA: [5.2, 2.4, 9.6], posB: [-4.8, 2.15, 9.2], lookA: [0, 1.75, -1.2], lookB: [0, 1.8, -1.4], crane: { base: [0, 0.6, 16.8] }, rollDeg: [0, 180], aperture: 0 },
  { startBar: 42, endBar: 48, focalMm: 42, posA: [-2.8, 2.02, 4.8], posB: [-1.1, 1.9, 3.0], lookA: [0, 1.56, 0], lookB: [0, 1.56, 0], rollDeg: [180, 0], aperture: 0.1 },
  { startBar: 48, endBar: 54, focalMm: 25, posA: [4.5, 2.35, 10.2], posB: [2.2, 2.1, 7.6], lookA: [0, 1.9, -2.5], lookB: [0, 1.9, -2.5], crane: { base: [0, 0.6, 16.8] }, aperture: 0 },
  // Valley: quiet close glide in, then long above-eye pullback out
  { startBar: 54, endBar: 58, focalMm: 46, posA: [1.6, 1.96, 3.8], posB: [0.7, 1.88, 2.8], lookA: [0, 1.55, 0], lookB: [0, 1.55, 0], aperture: 0.14 },
  { startBar: 58, endBar: 66, focalMm: 22, posA: [-1.8, 2.15, 9.2], posB: [1.8, 2.45, 12.8], lookA: [0, 2.1, -2.5], lookB: [0, 2.1, -2.5], crane: { base: [0, 0.6, 16.8] }, aperture: 0 },
  { startBar: 66, endBar: 72, focalMm: 34, posA: [2.2, 2.25, -3.6], posB: [-1.4, 2.05, -4.8], lookA: [0.2, 2.1, -7.6], lookB: [-0.2, 2.0, -7.6], aperture: 0.08 },
  { startBar: 72, endBar: 79, focalMm: 26, posA: [-5.6, 2.1, 8.2], posB: [4.4, 2.35, 8.8], lookA: [0, 1.9, -2.0], lookB: [0, 1.9, -2.0], crane: { base: [0, 0.6, 16.8] }, aperture: 0 },
  { startBar: 79, endBar: 84, focalMm: 24, posA: [1.8, 2.25, 10.6], posB: [-0.6, 2.02, 7.6], lookA: [0, 1.9, -2.0], lookB: [0, 1.9, -1.8], crane: { base: [0, 0.6, 16.8] }, aperture: 0 },
  { startBar: 84, endBar: 89, focalMm: 34, posA: [-3.8, 2.04, 6.0], posB: [3.5, 2.12, 6.2], lookA: [0, 1.65, -0.8], lookB: [0, 1.65, -0.8], aperture: 0.08 },
  { startBar: 89, endBar: 93, focalMm: 22, posA: [1.8, 2.2, 9.8], posB: [0, 2.25, 12.6], lookA: [0, 2.0, -2.5], lookB: [0, 2.0, -2.5], aperture: 0 },
  { startBar: 93, endBar: 96, focalMm: 22, posA: [0, 2.25, 12.6], posB: [0, 2.28, 13.0], lookA: [0, 2.0, -2.5], lookB: [0, 2.0, -2.5], aperture: 0 },
];

// ---------------------------------------------------------------------------
// Speaker layout data
// ---------------------------------------------------------------------------

type DriverKind = 'sub' | 'woofer' | 'mid';

interface DriverSpec { x: number; y: number; r: number; kind: DriverKind }
interface PortSpec { x: number; y: number; r: number }
interface HornSpec { x: number; y: number; w: number; h: number }

interface CabinetSpec {
  h: number;
  drivers: DriverSpec[];
  ports: PortSpec[];
  horn?: HornSpec;
}

const CAB_W = 2.5;
const CAB_D = 1.15;

const CABINETS: Record<string, CabinetSpec> = {
  // One 1.6m sub driver, twin round ports low in the corners
  sub: {
    h: 1.95,
    drivers: [{ x: 0, y: 0.08, r: 0.8, kind: 'sub' }],
    ports: [
      { x: -0.98, y: -0.72, r: 0.145 },
      { x: 0.98, y: -0.72, r: 0.145 },
    ],
  },
  // Twin woofers
  dual: {
    h: 1.75,
    drivers: [
      { x: -0.62, y: 0.02, r: 0.56, kind: 'woofer' },
      { x: 0.62, y: 0.02, r: 0.56, kind: 'woofer' },
    ],
    ports: [{ x: 0, y: -0.68, r: 0.1 }],
  },
  // Mids flanking a rectangular horn
  top: {
    h: 1.55,
    drivers: [
      { x: -0.82, y: -0.08, r: 0.38, kind: 'mid' },
      { x: 0.82, y: -0.08, r: 0.38, kind: 'mid' },
    ],
    ports: [],
    horn: { x: 0, y: 0.14, w: 0.78, h: 0.56 },
  },
};

interface LiveDriver {
  cone: THREE.Group;       // cone + dust cap, full excursion
  surround: THREE.Mesh;    // half-roll, ~half excursion + flex
  baseZ: number;
  r: number;
  amp: number;             // by kind: subs move, mids barely
  variance: number;        // tiny per-driver tolerance, still in phase
}

interface RingEmitter {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  normal: THREE.Vector3;
  r: number;
}

interface InstanceRequest { obj: THREE.Object3D; local: THREE.Matrix4 }

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m1 = new THREE.Matrix4();

export class SpeakerRoomSimulation implements RoomSimulation {
  public readonly id = 15;

  private camera!: THREE.PerspectiveCamera;
  private man!: ManActor;
  private root = new THREE.Group();
  private maxAniso = 1;
  private software = false;
  private textures: THREE.Texture[] = [];

  private drivers: LiveDriver[] = [];
  private towers: { group: THREE.Group; baseY: number; phase: number }[] = [];
  private emitters: RingEmitter[] = [];
  private rings: THREE.Mesh[] = [];

  private keyLight!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private stripMat!: THREE.MeshStandardMaterial;
  private ledMat!: THREE.MeshStandardMaterial;
  private ledRingMat!: THREE.MeshBasicMaterial;
  private meterMats: THREE.MeshBasicMaterial[] = [];

  private dust!: THREE.Points;
  private dustBase = new Float32Array(0);
  private dustMeta = new Float32Array(0); // per particle: kind, delay, amp, seed

  // Nod-clip phase bookkeeping
  private prevSongTime = -1;
  private rephaseFrames = 0;

  // Shared speaker materials / geometries, built once in init
  private mats!: Record<string, THREE.Material>;
  private cabBoxMats!: THREE.Material[];
  private geos!: Record<string, THREE.BufferGeometry>;
  private baffleCache = new Map<string, THREE.BufferGeometry>();
  private screwReqs: InstanceRequest[] = [];
  private cornerReqs: InstanceRequest[] = [];
  private ledReqs: InstanceRequest[] = [];
  private ledRingReqs: InstanceRequest[] = [];
  private extraGroup = new THREE.Group();
  private butterflies!: HologramButterflySystem;
  private assetsRef!: AssetStore;

  // -------------------------------------------------------------------------
  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
    isSoftwareGl: boolean,
  ): void {
    this.camera = camera;
    this.assetsRef = assets;
    this.software = isSoftwareGl;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.root = new THREE.Group();
    this.extraGroup = new THREE.Group();
    scene.add(this.root);
    scene.add(this.extraGroup);

    // Japanese retrofuturist speaker cathedral: deep navy-violet hall, pink/purple/gold LED speaker rings & iridescent floor
    scene.background = new THREE.Color(0x0c0b22);
    scene.fog = new THREE.FogExp2(0x0c0b22, 0.015);

    this.buildSpeakerAssets();
    this.buildRoom();
    this.buildLights();

    // --- The wall: 7 stepped towers on a shallow arc, aimed partly at him
    const towerGroups: { group: THREE.Group; back: boolean }[] = [];
    for (let i = -3; i <= 3; i++) {
      const x = i * 2.72;
      const z = -8.2 + i * i * 0.32;
      const aim = Math.atan2(-x, -z) * 0.38;
      const stack =
        i === 0
          ? ['sub', 'sub', 'dual', 'top', 'top']
          : Math.abs(i) === 3
            ? ['sub', 'sub', 'dual']
            : ['sub', 'sub', 'dual', 'top'];
      const g = this.buildTower(stack, Math.abs(i) <= 1);
      g.position.set(x, 0, z);
      g.rotation.y = aim;
      this.root.add(g);
      towerGroups.push({ group: g, back: true });
    }
    // Side towers, turned in — the room is a trap, not a backdrop
    for (const s of [-1, 1]) {
      const g = this.buildTower(['sub', 'sub', 'dual', 'top'], false);
      g.position.set(s * 11.8, 0, -0.5);
      g.rotation.y = -s * 1.08;
      this.root.add(g);
      towerGroups.push({ group: g, back: false });
    }
    // Rear towers: what the 1:18 spin finds behind the operator
    for (const s of [-1, 1]) {
      const g = this.buildTower(['sub', 'dual', 'top'], false);
      g.position.set(s * 10.8, 0, 12.8);
      g.rotation.y = Math.PI + s * 0.42;
      this.root.add(g);
      towerGroups.push({ group: g, back: false });
    }
    towerGroups.forEach((t, i) =>
      this.towers.push({ group: t.group, baseY: 0, phase: i * 1.7 }),
    );

    this.buildAmpRacksAndCables(towerGroups);

    // --- One small real Lotty, dead center
    this.man = new ManActor(assets, this.maxAniso);
    this.man.root.position.set(0, 0, 0);
    this.man.root.rotation.y = 0;
    scene.add(this.man.root);

    const shadowTex = createContactShadowTexture();
    this.textures.push(shadowTex);
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({
        map: shadowTex, transparent: true, opacity: 0.55, depthWrite: false,
      }),
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(0, 0.006, 0);
    this.root.add(sh);

    // Instanced hardware + air-ring emitters need final world transforms
    this.root.updateMatrixWorld(true);
    this.finalizeInstances();
    this.finalizeEmitters();
    this.buildDust();

    camera.position.set(-3.0, 2.7, 14.6);
    camera.lookAt(0, 3.1, -3);
    this.prevSongTime = -1;
    this.rephaseFrames = 0;
  }

  onAssetsChanged(_assets: AssetStore): void {
    this.man.rebuildVisual(this.maxAniso);
    this.prevSongTime = -1; // next update re-phases the nod clip
  }

  // -------------------------------------------------------------------------
  // Procedural speaker materials & shared geometries
  // -------------------------------------------------------------------------
  private buildSpeakerAssets(): void {
    const aniso = this.maxAniso;

    const tolexTex = canvasTexture(256, 256, (ctx, w, h) => {
      const rand = seededRand(1501);
      ctx.fillStyle = '#17181a';
      ctx.fillRect(0, 0, w, h);
      // Pebbled vinyl grain
      for (let i = 0; i < 9000; i++) {
        const v = 18 + Math.floor(rand() * 26);
        ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
        ctx.beginPath();
        ctx.ellipse(rand() * w, rand() * h, 1 + rand() * 2.2, 0.8 + rand() * 1.6, rand() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      // Scuffs and road wear
      for (let i = 0; i < 60; i++) {
        ctx.strokeStyle = `rgba(150,150,145,${0.04 + rand() * 0.1})`;
        ctx.lineWidth = 0.6 + rand();
        const x = rand() * w, y = rand() * h;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 70, y + (rand() - 0.5) * 24);
        ctx.stroke();
      }
    }, { repeat: true, aniso });

    const baffleTex = canvasTexture(256, 256, (ctx, w, h) => {
      const rand = seededRand(1502);
      ctx.fillStyle = '#1d1e20';
      ctx.fillRect(0, 0, w, h);
      // Textured paint over plywood: fine orange-peel + faint grain
      for (let i = 0; i < 7000; i++) {
        const v = 24 + Math.floor(rand() * 22);
        ctx.fillStyle = `rgb(${v},${v},${v + 1})`;
        ctx.fillRect(rand() * w, rand() * h, 2, 2);
      }
      for (let i = 0; i < 46; i++) {
        ctx.strokeStyle = `rgba(12,12,13,${0.12 + rand() * 0.16})`;
        ctx.lineWidth = 1 + rand() * 2;
        const y = rand() * h;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(w * 0.3, y + (rand() - 0.5) * 9, w * 0.7, y + (rand() - 0.5) * 9, w, y);
        ctx.stroke();
      }
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = `rgba(165,160,150,${0.05 + rand() * 0.09})`;
        ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 9, 1.4);
      }
    }, { repeat: true, aniso });

    // Cone paper: lathe UVs run u around, v along the profile, so horizontal
    // canvas lines become the concentric stiffening ridges of a real cone.
    const coneTex = canvasTexture(256, 256, (ctx, w, h) => {
      const rand = seededRand(1503);
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#34363a');
      g.addColorStop(0.55, '#282a2e');
      g.addColorStop(1, '#1c1d20');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (let y = 4; y < h; y += 7) {
        ctx.fillStyle = 'rgba(10,10,12,0.55)';
        ctx.fillRect(0, y, w, 2);
        ctx.fillStyle = 'rgba(190,195,205,0.16)';
        ctx.fillRect(0, y + 2, w, 1.4);
      }
      // Paper fibre
      for (let i = 0; i < 5200; i++) {
        const v = 34 + Math.floor(rand() * 42);
        ctx.fillStyle = `rgba(${v},${v},${v + 4},0.7)`;
        ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1);
      }
      // Faint radial seams
      for (let i = 0; i < 28; i++) {
        ctx.fillStyle = `rgba(12,12,14,${0.08 + rand() * 0.1})`;
        ctx.fillRect(rand() * w, 0, 1.2, h);
      }
    }, { repeat: true, aniso });

    const badgeTex = canvasTexture(128, 48, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#8d9299');
      g.addColorStop(0.5, '#c9ced4');
      g.addColorStop(1, '#767c84');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(30,32,36,0.8)';
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      // Engraved bars only — no invented brand, no gibberish text
      ctx.fillStyle = '#26282c';
      ctx.fillRect(14, 13, 62, 7);
      ctx.fillRect(14, 26, 40, 4);
      ctx.beginPath();
      ctx.arc(w - 20, h / 2, 9, 0, Math.PI * 2);
      ctx.strokeStyle = '#26282c';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w - 20, h / 2, 3.4, 0, Math.PI * 2);
      ctx.fill();
    }, { aniso });

    this.textures.push(tolexTex, baffleTex, coneTex, badgeTex);

    this.ledMat = new THREE.MeshStandardMaterial({
      color: 0x2a0d08, emissive: 0xff7b24, emissiveIntensity: 0.9, roughness: 0.4,
    });
    this.ledRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
    });

    this.mats = {
      tolex: new THREE.MeshStandardMaterial({
        map: tolexTex, bumpMap: tolexTex, bumpScale: 0.008, roughness: 0.82, metalness: 0.04,
      }),
      baffle: new THREE.MeshStandardMaterial({
        map: baffleTex, bumpMap: baffleTex, bumpScale: 0.006, roughness: 0.88, metalness: 0.02,
      }),
      cavity: new THREE.MeshStandardMaterial({
        color: 0x070708, roughness: 1, side: THREE.BackSide,
      }),
      cone: new THREE.MeshStandardMaterial({
        map: coneTex, bumpMap: coneTex, bumpScale: 0.012,
        roughness: 0.58, metalness: 0.05, side: THREE.DoubleSide,
      }),
      dustCap: new THREE.MeshStandardMaterial({
        color: 0x222327, roughness: 0.42, metalness: 0.08,
      }),
      rubber: new THREE.MeshStandardMaterial({
        color: 0x131416, roughness: 0.94, metalness: 0,
      }),
      flange: new THREE.MeshStandardMaterial({
        color: 0x3a3e44,
        roughnessMap: getSharedBrushedMetalTextures(aniso).roughnessMap,
        bumpMap: getSharedBrushedMetalTextures(aniso).bumpMap,
        bumpScale: 0.004,
        roughness: 0.38,
        metalness: 0.82,
      }),
      aluminium: new THREE.MeshStandardMaterial({
        color: 0x9ba1a9,
        roughnessMap: getSharedBrushedMetalTextures(aniso).roughnessMap,
        bumpMap: getSharedBrushedMetalTextures(aniso).bumpMap,
        bumpScale: 0.005,
        roughness: 0.3,
        metalness: 0.9,
      }),
      steelDark: new THREE.MeshStandardMaterial({
        color: 0x555b63,
        roughnessMap: getSharedBrushedMetalTextures(aniso).roughnessMap,
        bumpMap: getSharedBrushedMetalTextures(aniso).bumpMap,
        bumpScale: 0.004,
        roughness: 0.34,
        metalness: 0.88,
      }),
      horn: new THREE.MeshStandardMaterial({
        color: 0x1e2023, roughness: 0.32, metalness: 0.12, side: THREE.DoubleSide,
      }),
      portTube: new THREE.MeshStandardMaterial({
        color: 0x0c0c0e, roughness: 0.92, side: THREE.DoubleSide,
      }),
      badge: new THREE.MeshStandardMaterial({
        map: badgeTex, roughness: 0.32, metalness: 0.75,
      }),
      cable: new THREE.MeshStandardMaterial({
        color: 0x141518, roughness: 0.62, metalness: 0.05,
      }),
      hidden: new THREE.MeshBasicMaterial({ visible: false }),
    };
    // Cabinet shell: tolex everywhere except the front (+Z), which is the
    // holed baffle plate. BoxGeometry groups: +x -x +y -y +z -z.
    const t = this.mats.tolex;
    this.cabBoxMats = [t, t, t, t, this.mats.hidden, t];

    const seg = this.software ? 24 : 40;

    // Curved (exponential-ish) cone profile, unit radius, mouth at z=0,
    // voice-coil end recessed to z=-0.30. Lathe is around Y; rotate to +Z.
    const profile = [
      [0.16, -0.3], [0.3, -0.286], [0.45, -0.248], [0.6, -0.188],
      [0.73, -0.118], [0.82, -0.052], [0.885, 0.0],
    ].map(([r, z]) => new THREE.Vector2(r, z));
    const coneGeo = new THREE.LatheGeometry(profile, seg);
    coneGeo.rotateX(Math.PI / 2);

    const capGeo = new THREE.SphereGeometry(0.345, seg, Math.max(8, seg / 3), 0, Math.PI * 2, 0, Math.PI / 2);
    capGeo.rotateX(Math.PI / 2); // dome toward +Z
    capGeo.scale(1, 1, 0.55);

    const screwGeo = new THREE.CylinderGeometry(0.017, 0.017, 0.014, 10);
    screwGeo.rotateX(Math.PI / 2);
    const ledGeo = new THREE.SphereGeometry(0.016, 10, 8);
    ledGeo.scale(1, 1, 0.6);

    // Rectangular horn flare: 4-sided open cone, flat sides, mouth at +Z
    const hornGeo = new THREE.CylinderGeometry(0.72, 0.13, 0.62, 4, 1, true, Math.PI / 4);
    hornGeo.rotateX(Math.PI / 2);

    const portGeo = new THREE.CylinderGeometry(1, 1, 0.5, Math.max(14, seg / 2), 1, true);
    portGeo.rotateX(Math.PI / 2);

    this.geos = {
      box: new THREE.BoxGeometry(1, 1, 1),
      plane: new THREE.PlaneGeometry(1, 1),
      cone: coneGeo,
      cap: capGeo,
      surround: new THREE.TorusGeometry(0.885, 0.105, 12, seg),
      flange: new THREE.RingGeometry(0.93, 1.075, seg),
      gasket: new THREE.RingGeometry(0.86, 0.95, seg),
      screw: screwGeo,
      led: ledGeo,
      horn: hornGeo,
      throat: new THREE.CircleGeometry(0.11, 20),
      port: portGeo,
      portRim: new THREE.TorusGeometry(1, 0.09, 10, Math.max(16, seg / 2)),
      corner: new THREE.BoxGeometry(0.17, 0.17, 0.05),
      caster: (() => {
        const g = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 16);
        g.rotateZ(Math.PI / 2);
        return g;
      })(),
      ring: new THREE.RingGeometry(0.965, 1, 48),
      ledRing: new THREE.TorusGeometry(1.09, 0.018, 8, seg),
    };
  }

  /** Baffle plate with real holes for one cabinet kind (cached). */
  private baffleGeometry(kind: string, spec: CabinetSpec): THREE.BufferGeometry {
    const hit = this.baffleCache.get(kind);
    if (hit) return hit;
    const w = CAB_W - 0.1;
    const h = spec.h - 0.1;
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, -h / 2);
    shape.lineTo(w / 2, -h / 2);
    shape.lineTo(w / 2, h / 2);
    shape.lineTo(-w / 2, h / 2);
    shape.closePath();
    for (const d of spec.drivers) {
      const p = new THREE.Path();
      p.absarc(d.x, d.y, d.r * 0.94, 0, Math.PI * 2, true);
      shape.holes.push(p);
    }
    for (const p0 of spec.ports) {
      const p = new THREE.Path();
      p.absarc(p0.x, p0.y, p0.r, 0, Math.PI * 2, true);
      shape.holes.push(p);
    }
    if (spec.horn) {
      const { x, y, w: hw, h: hh } = spec.horn;
      const p = new THREE.Path();
      p.moveTo(x - hw / 2, y - hh / 2);
      p.lineTo(x - hw / 2, y + hh / 2);
      p.lineTo(x + hw / 2, y + hh / 2);
      p.lineTo(x + hw / 2, y - hh / 2);
      p.closePath();
      shape.holes.push(p);
    }
    const geo = new THREE.ShapeGeometry(shape, this.software ? 20 : 36);
    this.baffleCache.set(kind, geo);
    return geo;
  }

  private buildDriver(spec: DriverSpec, frontZ: number, rand: () => number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(spec.x, spec.y, frontZ);
    const r = spec.r;

    const gasket = new THREE.Mesh(this.geos.gasket, this.mats.rubber);
    gasket.scale.setScalar(r);
    gasket.position.z = 0.004;
    g.add(gasket);

    const flange = new THREE.Mesh(this.geos.flange, this.mats.flange);
    flange.scale.setScalar(r);
    flange.position.z = 0.012;
    g.add(flange);

    // Chromatic glowing LED ring framing every speaker driver
    this.ledRingReqs.push({
      obj: g,
      local: new THREE.Matrix4().compose(
        new THREE.Vector3(0, 0, 0.018),
        new THREE.Quaternion(),
        new THREE.Vector3(r, r, 1),
      ),
    });

    // Mounting screws around the flange (instanced later, world space)
    const n = spec.kind === 'sub' ? 10 : 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.PI / n;
      const local = new THREE.Matrix4().compose(
        new THREE.Vector3(Math.cos(a) * r * 1.005, Math.sin(a) * r * 1.005, 0.018),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, rand() * Math.PI)),
        new THREE.Vector3(1, 1, 1).multiplyScalar(THREE.MathUtils.clamp(r / 0.6, 0.75, 1.3)),
      );
      this.screwReqs.push({ obj: g, local });
    }

    const surround = new THREE.Mesh(this.geos.surround, this.mats.rubber);
    surround.scale.set(r, r, r * 0.62);
    surround.position.z = 0.01;
    g.add(surround);

    const cone = new THREE.Group();
    cone.scale.setScalar(r);
    cone.position.z = 0.012;
    const coneMesh = new THREE.Mesh(this.geos.cone, this.mats.cone);
    coneMesh.castShadow = !this.software;
    cone.add(coneMesh);
    const cap = new THREE.Mesh(this.geos.cap, this.mats.dustCap);
    cap.position.z = -0.298;
    cone.add(cap);
    g.add(cone);

    this.drivers.push({
      cone,
      surround,
      baseZ: 0.012,
      r,
      amp: spec.kind === 'sub' ? 1 : spec.kind === 'woofer' ? 0.52 : 0.26,
      variance: 0.94 + rand() * 0.12,
    });
    // Tag big subs so finalizeEmitters can pick ring sources after layout
    if (spec.kind === 'sub') g.userData.subR = r;
    return g;
  }

  private buildCabinet(kind: string, rand: () => number): THREE.Group {
    const spec = CABINETS[kind];
    const g = new THREE.Group();
    const frontZ = CAB_D / 2;

    const shell = new THREE.Mesh(this.geos.box, this.cabBoxMats);
    shell.scale.set(CAB_W, spec.h, CAB_D);
    shell.castShadow = true;
    shell.receiveShadow = true;
    g.add(shell);

    const cavity = new THREE.Mesh(this.geos.box, this.mats.cavity);
    cavity.scale.set(CAB_W - 0.05, spec.h - 0.05, CAB_D - 0.04);
    g.add(cavity);

    const baffle = new THREE.Mesh(this.baffleGeometry(kind, spec), this.mats.baffle);
    baffle.position.z = frontZ + 0.002;
    baffle.receiveShadow = true;
    g.add(baffle);

    // Aluminium edge extrusion down both front edges
    for (const s of [-1, 1]) {
      const edge = new THREE.Mesh(this.geos.box, this.mats.aluminium);
      edge.scale.set(0.035, spec.h - 0.04, 0.035);
      edge.position.set(s * (CAB_W / 2 - 0.018), 0, frontZ - 0.01);
      g.add(edge);
    }
    // Steel corner protectors (instanced)
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        this.cornerReqs.push({
          obj: g,
          local: new THREE.Matrix4().makeTranslation(
            sx * (CAB_W / 2 - 0.085), sy * (spec.h / 2 - 0.085), frontZ + 0.004,
          ),
        });
      }
    }

    for (const d of spec.drivers) g.add(this.buildDriver(d, frontZ + 0.004, rand));

    for (const p of spec.ports) {
      const tube = new THREE.Mesh(this.geos.port, this.mats.portTube);
      tube.scale.set(p.r, p.r, 1);
      tube.position.set(p.x, p.y, frontZ - 0.24);
      g.add(tube);
      const rim = new THREE.Mesh(this.geos.portRim, this.mats.rubber);
      rim.scale.set(p.r, p.r, p.r);
      rim.position.set(p.x, p.y, frontZ + 0.006);
      g.add(rim);
    }

    if (spec.horn) {
      const { x, y, w, h } = spec.horn;
      const horn = new THREE.Mesh(this.geos.horn, this.mats.horn);
      // Unit flare mouth is ~1.02 across the flats; fit it to the cut-out
      horn.scale.set(w / 1.02, h / 1.02, 1);
      horn.position.set(x, y, frontZ - 0.3);
      g.add(horn);
      const throat = new THREE.Mesh(this.geos.throat, this.mats.portTube);
      throat.position.set(x, y, frontZ - 0.6);
      g.add(throat);
      // Screwed-on horn flange: four strips, never a plate over the mouth
      for (const [fx, fy, fw, fh] of [
        [x, y + h / 2 + 0.025, w + 0.1, 0.05], [x, y - h / 2 - 0.025, w + 0.1, 0.05],
        [x - w / 2 - 0.025, y, 0.05, h], [x + w / 2 + 0.025, y, 0.05, h],
      ]) {
        const strip = new THREE.Mesh(this.geos.box, this.mats.flange);
        strip.scale.set(fw, fh, 0.018);
        strip.position.set(fx, fy, frontZ + 0.008);
        g.add(strip);
      }
    }

    // Badge + power LED, top corner
    const badge = new THREE.Mesh(this.geos.plane, this.mats.badge);
    badge.scale.set(0.3, 0.112, 1);
    badge.position.set(CAB_W / 2 - 0.32, spec.h / 2 - 0.17, frontZ + 0.008);
    g.add(badge);
    this.ledReqs.push({
      obj: g,
      local: new THREE.Matrix4().makeTranslation(
        CAB_W / 2 - 0.32, spec.h / 2 - 0.3, frontZ + 0.012,
      ),
    });
    return g;
  }

  private buildTower(stack: string[], ringSource: boolean): THREE.Group {
    const rand = seededRand(1600 + this.towers.length * 37 + stack.length * 101 + this.drivers.length);
    const g = new THREE.Group();
    g.userData.ringSource = ringSource;

    // Dolly board + casters: these were wheeled in and aimed at him
    const board = new THREE.Mesh(this.geos.box, this.mats.tolex);
    board.scale.set(CAB_W + 0.14, 0.07, CAB_D + 0.16);
    board.position.y = 0.145;
    board.castShadow = true;
    board.receiveShadow = true;
    g.add(board);
    const towerSh = new THREE.Mesh(
      this.geos.plane,
      new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(),
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      }),
    );
    towerSh.rotation.x = -Math.PI / 2;
    towerSh.scale.set(CAB_W + 0.65, CAB_D + 0.65, 1);
    towerSh.position.y = 0.006;
    g.add(towerSh);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const c = new THREE.Mesh(this.geos.caster, this.mats.rubber);
        c.position.set(sx * (CAB_W / 2 - 0.16), 0.075, sz * (CAB_D / 2 - 0.1));
        c.rotation.y = rand() * 0.7 - 0.35;
        g.add(c);
      }
    }

    let y = 0.18;
    for (const kind of stack) {
      const cab = this.buildCabinet(kind, rand);
      // Stacked by hand: a centimetre or two of imperfect alignment
      cab.position.set((rand() - 0.5) * 0.035, y + CABINETS[kind].h / 2, (rand() - 0.5) * 0.03);
      cab.rotation.y = (rand() - 0.5) * 0.012;
      g.add(cab);
      y += CABINETS[kind].h + 0.035;
    }
    g.userData.topY = y;
    return g;
  }

  // -------------------------------------------------------------------------
  private buildRoom(): void {
    const aniso = this.maxAniso;
    const floorTex = canvasTexture(512, 512, (ctx, w, h) => {
      const rand = seededRand(1510);
      ctx.fillStyle = '#23262d';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        const x = rand() * w, y = rand() * h, r = 16 + rand() * 80;
        const dark = rand() > 0.45;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, dark ? `rgba(12,14,18,${0.12 + rand() * 0.14})` : `rgba(62,66,76,${0.08 + rand() * 0.1})`);
        g.addColorStop(1, 'rgba(35,38,45,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 6500; i++) {
        const v = 26 + Math.floor(rand() * 34);
        ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.65)`;
        ctx.fillRect(rand() * w, rand() * h, 2, 2);
      }
      // Tyre / caster scuff arcs
      for (let i = 0; i < 24; i++) {
        ctx.strokeStyle = `rgba(10,11,14,${0.18 + rand() * 0.18})`;
        ctx.lineWidth = 2 + rand() * 3;
        ctx.beginPath();
        ctx.arc(rand() * w, rand() * h, 30 + rand() * 130, rand() * 3, rand() * 3 + 0.7);
        ctx.stroke();
      }
      // Saw-cut expansion joint on the slab edge
      ctx.fillStyle = 'rgba(10,11,14,0.9)';
      ctx.fillRect(0, 0, w, 3);
      ctx.fillRect(0, 0, 3, h);
      ctx.fillStyle = 'rgba(84,88,96,0.35)';
      ctx.fillRect(0, 3, w, 1.6);
      ctx.fillRect(3, 0, 1.6, h);
    }, { repeat: true, aniso });
    floorTex.repeat.set(7, 6);
    this.textures.push(floorTex);

    const diffSet = getSharedAcousticDiffuserTextures(aniso);
    const retroKit = createRetroMaterials(aniso);

    const floorMat = retroKit.oilSlickFloorMat;
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x16193b,
      map: diffSet.map,
      bumpMap: diffSet.bumpMap,
      roughnessMap: diffSet.roughnessMap,
      bumpScale: 0.014,
      roughness: 0.72,
      metalness: 0.18,
    });
    const darkMat = retroKit.brushedGoldMat;

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(38, 32), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.z = 2;
    floor.receiveShadow = true;
    this.root.add(floor);

    const mkWall = (w: number, h: number, x: number, y: number, z: number, ry: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      m.receiveShadow = true;
      this.root.add(m);
      return m;
    };
    mkWall(38, 12, 0, 6, -10.5, 0);
    mkWall(38, 12, 0, 6, 17.5, Math.PI);
    mkWall(32, 12, -17, 6, 2, Math.PI / 2);
    mkWall(32, 12, 17, 6, 2, -Math.PI / 2);

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(38, 32), wallMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 12, 2);
    this.root.add(ceiling);

    // Ceiling beams + pink/violet/gold luminaire strips + overhead stage trusses
    this.stripMat = new THREE.MeshStandardMaterial({
      color: 0xff66cc, emissive: 0xd938b8, emissiveIntensity: 1.5, roughness: 0.45,
    });
    for (let i = 0; i < 6; i++) {
      const z = -8.5 + i * 4.6;
      const beam = new THREE.Mesh(this.geos.box, darkMat);
      beam.scale.set(34, 0.42, 0.3);
      beam.position.set(0, 11.7, z);
      this.root.add(beam);
      for (const x of [-9, 0, 9]) {
        const strip = new THREE.Mesh(this.geos.box, this.stripMat);
        strip.scale.set(6.4, 0.05, 0.22);
        strip.position.set(x, 11.46, z);
        this.root.add(strip);
      }
    }

    // Lighting rigging truss bridges + glowing pink/violet truss rails
    for (const tz of [-4.2, 4.2]) {
      const truss = new THREE.Mesh(this.geos.box, darkMat);
      truss.scale.set(28, 0.36, 0.42);
      truss.position.set(0, 9.6, tz);
      this.root.add(truss);
      addLedStrip(this.extraGroup, 26, 0.032, 0.036, 0, 9.39, tz, tz < 0 ? 0xff3ea5 : 0x9b4dff, 0, 0, 0, false);
    }

    // Retrofuturist acoustic lounge furniture, smoked glass dividers, frosted pink panels, chrome jewelry cables, plaques & butterflies
    addFrostedPinkPanel(this.extraGroup, retroKit, -16.86, 4.2, 1.5, Math.PI / 2, 2.8, 3.8);
    addFrostedPinkPanel(this.extraGroup, retroKit, 16.86, 4.2, 1.5, -Math.PI / 2, 2.8, 3.8);
    addSmokedGlassPartition(this.extraGroup, retroKit, -8.8, 1.4, 2.2, 0.45, 2.6, 2.6);
    addSmokedGlassPartition(this.extraGroup, retroKit, 8.8, 1.4, 2.2, -0.45, 2.6, 2.6);
    addRetroLoungeBanquette(this.extraGroup, retroKit, -9.2, 0, 4.8, 0.72, 'velvet');
    addRetroLoungeBanquette(this.extraGroup, retroKit, 9.2, 0, 4.8, -0.72, 'corduroy');
    addRealAlbumPlaques(this.extraGroup, [
      { x: -16.85, y: 3.4, z: -6.8, ry: Math.PI / 2, size: 1.1 },
      { x: 16.85, y: 3.4, z: -6.8, ry: -Math.PI / 2, size: 1.1 },
      { x: -9.5, y: 3.6, z: -10.35, ry: 0, size: 1.05 },
      { x: 9.5, y: 3.6, z: -10.35, ry: 0, size: 1.05 },
    ], this.assetsRef, retroKit);
    addChromeJewelryCables(
      this.extraGroup,
      [
        new THREE.Vector3(-4.7, 1.2, -6.5),
        new THREE.Vector3(-3.0, 0.35, -3.2),
        new THREE.Vector3(0.0, 0.08, 2.6),
        new THREE.Vector3(3.0, 0.35, -3.2),
        new THREE.Vector3(4.7, 1.2, -6.5),
      ],
      0.024,
      retroKit.chromeMat,
      retroKit.brushedGoldMat,
    );
    this.butterflies = addHologramButterflies(this.extraGroup, 18, [0, 3.0, 1.2], [7.8, 2.2, 5.2], 1515);

    for (const sx of [-1, 1]) {
      for (const z of [-7, 1.5, 10]) {
        const col = new THREE.Mesh(this.geos.box, wallMat);
        col.scale.set(0.76, 12, 0.76);
        col.position.set(sx * 14.6, 6, z);
        col.castShadow = true;
        col.receiveShadow = true;
        this.root.add(col);
        addAcousticBassTrapPillar(this.extraGroup, sx * 15.8, 0, z, 11.5, z === 1.5 ? 0x9b4dff : 0xff3ea5);
      }
      addWallTelemetryScreen(this.extraGroup, sx * 16.9, 3.6, -3.0, -sx * Math.PI / 2, 2.2, 1.25, '#ff45b4', '#b460ff');
      addWallTelemetryScreen(this.extraGroup, sx * 16.9, 3.6, 5.8, -sx * Math.PI / 2, 2.2, 1.25, '#ffd24d', '#ff45b4');
      addServerTelemetryRack(this.extraGroup, sx * 16.0, 0, -5.0, -sx * Math.PI / 2, 0xff3ea5, 0x9b4dff, 0.9, 2.6, 0.72);
      addServerTelemetryRack(this.extraGroup, sx * 16.0, 0, 3.8, -sx * Math.PI / 2, 0x9b4dff, 0xffcc48, 0.9, 2.6, 0.72);
      addIndustrialPumpTower(this.extraGroup, sx * 15.6, 0, -0.6, -sx * Math.PI / 2, 0xff3ea5);
      addFlightCaseCluster(this.extraGroup, sx * 13.6, 0, 5.4, -sx * 0.55, 0x9b4dff);
      addFlightCaseCluster(this.extraGroup, sx * 13.8, 0, -4.4, sx * 0.45, 0xffcc48);
      addLedStrip(this.extraGroup, 0.03, 0.03, 28, sx * 16.92, 0.28, 2, 0xff3ea5, 0, 0, 0, false);
      addLedStrip(this.extraGroup, 0.03, 0.03, 28, sx * 16.92, 6.8, 2, 0x9b4dff, 0, 0, 0, false);
    }

    for (const bx of [-12.2, -5.5, 5.5, 12.2]) {
      addAcousticBassTrapPillar(this.extraGroup, bx, 0, -10.1, 11.5, Math.abs(bx) > 8 ? 0x9b4dff : 0xff3ea5);
    }
    addWallTelemetryScreen(this.extraGroup, -12.6, 4.2, -10.42, 0, 2.2, 1.25, '#ff45b4', '#b460ff');
    addWallTelemetryScreen(this.extraGroup, 12.6, 4.2, -10.42, 0, 2.2, 1.25, '#ffd24d', '#ff45b4');
    addServerTelemetryRack(this.extraGroup, -13.4, 0, -9.4, 0.32, 0xff3ea5, 0x9b4dff, 0.95, 2.7, 0.74);
    addServerTelemetryRack(this.extraGroup, 13.4, 0, -9.4, -0.32, 0x9b4dff, 0xffcc48, 0.95, 2.7, 0.74);
    addFlightCaseCluster(this.extraGroup, -8.2, 0, 14.4, 0.35, 0xff3ea5);
    addFlightCaseCluster(this.extraGroup, 8.2, 0, 14.4, -0.35, 0x9b4dff);
    addWallTelemetryScreen(this.extraGroup, -5.2, 3.8, 17.42, Math.PI, 2.2, 1.25, '#ff45b4', '#ffd24d');
    addWallTelemetryScreen(this.extraGroup, 5.2, 3.8, 17.42, Math.PI, 2.2, 1.25, '#b460ff', '#ff45b4');
    addLedStrip(this.extraGroup, 34, 0.032, 0.032, 0, 0.28, -10.42, 0xff3ea5, 0, 0, 0, false);
    addLedStrip(this.extraGroup, 34, 0.032, 0.032, 0, 6.8, -10.42, 0x9b4dff, 0, 0, 0, false);
    addLedStrip(this.extraGroup, 34, 0.032, 0.032, 0, 0.28, 17.42, 0xffcc48, 0, 0, 0, false);

    const skirt = new THREE.Mesh(this.geos.box, darkMat);
    skirt.scale.set(38, 0.22, 0.06);
    skirt.position.set(0, 0.11, -10.44);
    this.root.add(skirt);
    addBaseboardBox(this.root, 32, 0.22, 0.06, -16.96, 0.11, 2, Math.PI / 2, 0x181a20);
    addBaseboardBox(this.root, 32, 0.22, 0.06, 16.96, 0.11, 2, -Math.PI / 2, 0x181a20);
    for (const ox of [-10.2, -3.4, 3.4, 10.2]) {
      addElectricalOutlet(this.root, ox, 0.44, -10.45);
    }
    for (const sx of [-1, 1]) {
      addAirVent(this.root, sx * 16.94, 9.6, -4.5, sx < 0 ? Math.PI / 2 : -Math.PI / 2, 2.2);
      addAirVent(this.root, sx * 16.94, 9.6, 5.5, sx < 0 ? Math.PI / 2 : -Math.PI / 2, 2.2);
    }
    addAirVent(this.root, -8.5, 10.2, -10.46, 0, 2.4);
    addAirVent(this.root, 8.5, 10.2, -10.46, 0, 2.4);

    const grimeTex = getSharedCornerGrimeTexture();
    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const backGrime = new THREE.Mesh(new THREE.PlaneGeometry(36, 1.0), grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.008, -10.0);
    this.root.add(backGrime);
    for (const sx of [-1, 1]) {
      const sideGrime = new THREE.Mesh(new THREE.PlaneGeometry(32, 1.0), grimeMat);
      sideGrime.rotation.x = -Math.PI / 2;
      sideGrime.rotation.z = sx < 0 ? -Math.PI / 2 : Math.PI / 2;
      sideGrime.position.set(sx * 16.5, 0.008, 2);
      this.root.add(sideGrime);
    }

    const warmPoolMat = new THREE.MeshBasicMaterial({
      map: getSharedSoftGlowTexture(),
      color: 0xff9b38,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const x of [-4.8, 0, 4.8]) {
      const wp = new THREE.Mesh(this.geos.plane, warmPoolMat);
      wp.rotation.x = -Math.PI / 2;
      wp.scale.set(6.4, 5.2, 1);
      wp.position.set(x, 0.01, -3.4);
      this.root.add(wp);
    }
  }

  private buildLights(): void {
    this.hemi = new THREE.HemisphereLight(0xffb868, 0x161412, 0.42);
    this.root.add(this.hemi);

    this.keyLight = new THREE.DirectionalLight(0xffa94d, 1.95);
    this.keyLight.position.set(-10, 12, 8);
    this.keyLight.castShadow = !this.software;
    this.keyLight.shadow.mapSize.set(this.software ? 1024 : 2048, this.software ? 1024 : 2048);
    this.keyLight.shadow.camera.left = -16;
    this.keyLight.shadow.camera.right = 16;
    this.keyLight.shadow.camera.top = 16;
    this.keyLight.shadow.camera.bottom = -16;
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 45;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.target.position.set(0, 1.5, -3);
    this.root.add(this.keyLight);
    this.root.add(this.keyLight.target);

    const fill = new THREE.DirectionalLight(0xff922e, 0.48);
    fill.position.set(11, 7, 6);
    this.root.add(fill);

    // Center warm amber overhead accent so Lotty reads crisply in the dark charcoal hall
    const heroLight = new THREE.PointLight(0xffbe74, 16, 12, 1.8);
    heroLight.position.set(0, 4.4, 1.6);
    this.root.add(heroLight);

    // Low warm amber bounce off the charcoal floor in front of the speaker wall
    for (const x of [-5.5, 5.5]) {
      const p = new THREE.PointLight(0xff9636, 18, 15, 2);
      p.position.set(x, 0.75, -3.4);
      this.root.add(p);
    }
  }

  // -------------------------------------------------------------------------
  private buildAmpRacksAndCables(
    towers: { group: THREE.Group; back: boolean }[],
  ): void {
    const rackTex = canvasTexture(256, 256, (ctx, w, h) => {
      const rand = seededRand(1520);
      ctx.fillStyle = '#191a1c';
      ctx.fillRect(0, 0, w, h);
      // Stacked amp faces: vent slots, handles, knobs, meter windows
      for (let u = 0; u < 5; u++) {
        const y = 8 + u * 50;
        ctx.fillStyle = u % 2 ? '#222428' : '#1e2023';
        ctx.fillRect(8, y, w - 16, 44);
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeRect(8, y, w - 16, 44);
        ctx.fillStyle = '#0c0d0e';
        for (let i = 0; i < 22; i++) ctx.fillRect(58 + i * 5, y + 9, 2.6, 26);
        ctx.fillStyle = '#101214';
        ctx.fillRect(178, y + 8, 52, 13); // meter window (live bar sits over it)
        for (let k = 0; k < 3; k++) {
          const x = 188 + k * 20;
          const g = ctx.createRadialGradient(x - 2, y + 31, 1, x, y + 33, 8);
          g.addColorStop(0, '#6a7078');
          g.addColorStop(1, '#22252a');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y + 33, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#c8ccd2';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x, y + 33);
          ctx.lineTo(x + Math.cos(rand() * 4 - 2) * 6, y + 33 + Math.sin(rand() * 4 - 2) * 6);
          ctx.stroke();
        }
        ctx.fillStyle = '#3a3e44';
        ctx.fillRect(16, y + 7, 6, 30);
        ctx.fillRect(w - 22, y + 7, 6, 30);
      }
    }, { aniso: this.maxAniso });
    this.textures.push(rackTex);

    const rackFront = new THREE.MeshStandardMaterial({ map: rackTex, roughness: 0.55, metalness: 0.35 });
    const t = this.mats.tolex;
    const rackMats = [t, t, t, t, rackFront, t];

    const rackTops: THREE.Vector3[] = [];
    for (const s of [-1, 1]) {
      const rack = new THREE.Group();
      const body = new THREE.Mesh(this.geos.box, rackMats);
      body.scale.set(1.15, 1.12, 0.72);
      body.position.y = 0.64;
      body.castShadow = true;
      body.receiveShadow = true;
      rack.add(body);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const c = new THREE.Mesh(this.geos.caster, this.mats.rubber);
          c.position.set(sx * 0.44, 0.075, sz * 0.26);
          rack.add(c);
        }
      }
      // Live level meters, one per amp face
      for (let u = 0; u < 5; u++) {
        const mat = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.8 });
        this.meterMats.push(mat);
        const bar = new THREE.Mesh(this.geos.plane, mat);
        bar.scale.set(0.2, 0.035, 1);
        bar.position.set(0.33, 1.1 - u * 0.218, 0.365);
        bar.userData.meter = true;
        rack.add(bar);
      }
      rack.position.set(s * 4.7, 0, -6.55);
      rack.rotation.y = -s * 0.22;
      this.root.add(rack);
      const rackSh = new THREE.Mesh(
        this.geos.plane,
        new THREE.MeshBasicMaterial({
          map: createContactShadowTexture(),
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
        }),
      );
      rackSh.rotation.x = -Math.PI / 2;
      rackSh.scale.set(1.55, 1.1, 1);
      rackSh.position.set(s * 4.7, 0.007, -6.55);
      rackSh.rotation.z = -s * 0.22;
      this.root.add(rackSh);
      rackTops.push(new THREE.Vector3(s * 4.7, 0.1, -6.9));
    }

    // Cables: out of each tower's low back corner, down, then snaking across
    // the concrete to the nearest rack. Two runs per back tower, one each
    // for the side/rear towers (theirs run off toward the walls).
    const rand = seededRand(1530);
    const addCable = (pts: THREE.Vector3[], radius: number) => {
      const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.35);
      const geo = new THREE.TubeGeometry(curve, this.software ? 28 : 48, radius, 7, false);
      const mesh = new THREE.Mesh(geo, this.mats.cable);
      mesh.castShadow = !this.software;
      mesh.receiveShadow = true;
      this.root.add(mesh);
    };

    for (const { group, back } of towers) {
      group.updateMatrixWorld(true);
      const runs = back ? 2 : 1;
      for (let r = 0; r < runs; r++) {
        const side = r === 0 ? -1 : 1;
        const start = group.localToWorld(
          new THREE.Vector3(side * (CAB_W / 2 - 0.12), 0.85 + r * 0.5, -CAB_D / 2 + 0.06),
        );
        const drop = group.localToWorld(
          new THREE.Vector3(side * (CAB_W / 2 + 0.22), 0.05, -CAB_D / 2 - 0.15),
        );
        const end = back
          ? rackTops[group.position.x < 0 ? 0 : 1].clone()
          : new THREE.Vector3(
              Math.sign(group.position.x) * 15.5, 0.05, group.position.z + (rand() - 0.5) * 3,
            );
        end.x += (rand() - 0.5) * 0.5;
        end.z += (rand() - 0.5) * 0.3;
        const pts = [start, start.clone().lerp(drop, 0.45).setY(0.42), drop];
        // Lazy S-curves along the floor, never a straight CG line
        const steps = 4;
        for (let i = 1; i < steps; i++) {
          const u = i / steps;
          const p = drop.clone().lerp(end, u);
          const sway = Math.sin(u * Math.PI * (1.4 + rand())) * (0.35 + rand() * 0.5);
          p.x += sway * 0.6;
          p.z += sway;
          p.y = 0.035 + rand() * 0.02;
          pts.push(p);
        }
        pts.push(end.setY(0.06));
        addCable(pts, 0.026 + rand() * 0.01);
      }
    }

    // One thick feeder crossing the floor in front of him — foreground
    // leading line for the low dolly shots, kept clear of his feet.
    addCable([
      new THREE.Vector3(-11.2, 0.05, 1.8),
      new THREE.Vector3(-6.5, 0.04, 3.1),
      new THREE.Vector3(-2.4, 0.04, 2.2),
      new THREE.Vector3(1.8, 0.04, 3.4),
      new THREE.Vector3(6.2, 0.04, 2.4),
      new THREE.Vector3(11.2, 0.05, 1.6),
    ], 0.034);
  }

  // -------------------------------------------------------------------------
  private finalizeInstances(): void {
    const build = (
      reqs: InstanceRequest[],
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
    ) => {
      if (!reqs.length) return null;
      const inst = new THREE.InstancedMesh(geo, mat, reqs.length);
      reqs.forEach((r, i) => {
        _m1.multiplyMatrices(r.obj.matrixWorld, r.local);
        inst.setMatrixAt(i, _m1);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.root.add(inst);
      return inst;
    };
    build(this.screwReqs, this.geos.screw, this.mats.steelDark);
    build(this.cornerReqs, this.geos.corner, this.mats.steelDark);
    build(this.ledReqs, this.geos.led, this.ledMat);
    const ringInst = build(this.ledRingReqs, this.geos.ledRing, this.ledRingMat);
    if (ringInst) {
      const ringPalette = [0xff3ea5, 0xa84dff, 0xffcc48, 0x4be2ff, 0xff62d4];
      const col = new THREE.Color();
      for (let i = 0; i < this.ledRingReqs.length; i++) {
        col.setHex(ringPalette[i % ringPalette.length]);
        ringInst.setColorAt(i, col);
      }
      if (ringInst.instanceColor) ringInst.instanceColor.needsUpdate = true;
    }
    this.screwReqs = [];
    this.cornerReqs = [];
    this.ledReqs = [];
    this.ledRingReqs = [];
  }

  private finalizeEmitters(): void {
    // Air rings leave only the centre wall's low subs — six sources read as
    // pressure, forty would read as a screensaver.
    this.root.traverse((o) => {
      if (!o.userData.ringSource) return;
      o.traverse((d) => {
        if (d.userData.subR === undefined) return;
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        d.getWorldPosition(pos);
        d.getWorldQuaternion(quat);
        if (pos.y > 3.6) return; // low subs only
        this.emitters.push({
          pos,
          quat,
          normal: new THREE.Vector3(0, 0, 1).applyQuaternion(quat),
          r: d.userData.subR as number,
        });
      });
    });
    // Three beats of rings alive at once, assigned deterministically by beat
    for (let i = 0; i < this.emitters.length * 3; i++) {
      const ring = new THREE.Mesh(
        this.geos.ring,
        new THREE.MeshBasicMaterial({
          color: 0xffffff, transparent: true, opacity: 0,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        }),
      );
      ring.visible = false;
      ring.renderOrder = 5;
      this.root.add(ring);
      this.rings.push(ring);
    }
  }

  private buildDust(): void {
    const sprite = canvasTexture(64, 64, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 1, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,250,238,1)');
      g.addColorStop(0.4, 'rgba(240,232,216,0.45)');
      g.addColorStop(1, 'rgba(240,232,216,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    this.textures.push(sprite);

    const rand = seededRand(1540);
    const floorN = this.software ? 380 : 750;
    const airN = this.software ? 220 : 450;
    const n = floorN + airN;
    this.dustBase = new Float32Array(n * 3);
    this.dustMeta = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const isFloor = i < floorN;
      // Floor dust concentrates in front of the wall and around him
      const x = (rand() - 0.5) * (isFloor ? 19 : 22);
      const z = isFloor ? -7.4 + Math.pow(rand(), 1.35) * 13 : -8 + rand() * 17;
      const y = isFloor ? 0.02 + rand() * 0.03 : 0.3 + rand() * 6.5;
      this.dustBase.set([x, y, z], i * 3);
      const distFromWall = Math.max(0, z + 7.6);
      this.dustMeta.set([
        isFloor ? 0 : 1,
        distFromWall / 13,                                   // travel delay, s (exaggerated)
        isFloor ? THREE.MathUtils.clamp(1.15 - distFromWall / 11, 0.18, 1) : 0.3 + rand() * 0.5,
        rand() * Math.PI * 2,
      ], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.dustBase), 3));
    this.dust = new THREE.Points(geo, new THREE.PointsMaterial({
      map: sprite, size: 0.045, transparent: true, opacity: 0.55,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    }));
    this.dust.renderOrder = 6;
    this.dust.frustumCulled = false;
    this.root.add(this.dust);
  }

  // -------------------------------------------------------------------------
  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const kick = song.isSilence ? 0 : kickAtTime(t);
    // Overall drive: song intensity, with the 1:18 surge and the late surge
    // on top. Valley stays audible in the cones — he is still nodding to it.
    const drive = song.isSilence
      ? 0
      : 0.34 + 0.72 * song.intensity + 0.75 * song.climaxFactor + 0.45 * song.surgeFactor;

    // --- Cones pump, surrounds flex at half excursion, all in phase
    const excursion = 0.135 * drive * kick
      + (song.isSilence ? 0 : 0.012 * song.intensity * Math.sin(t * (Math.PI * 2 / BEAT_INTERVAL) - 0.7));
    for (const d of this.drivers) {
      const e = excursion * d.amp * d.variance;
      d.cone.position.z = d.baseZ + e;
      d.surround.position.z = 0.01 + e * 0.45;
      d.surround.scale.z = d.r * (0.62 + e * 0.9);
    }

    // --- Towers shudder under load; lights sag; LEDs and meters climb
    const shudder = Math.max(0, kick) * drive;
    for (const tw of this.towers) {
      tw.group.position.y = tw.baseY + shudder * 0.003;
      tw.group.rotation.z = Math.sin(t * 61 + tw.phase) * 0.0007 * shudder;
    }
    const sag = Math.max(0, kick) * (0.25 + song.climaxFactor * 0.9 + song.surgeFactor * 0.5);
    this.keyLight.intensity = 1.95 * (1 - 0.13 * sag);
    this.hemi.intensity = 0.42 * (1 - 0.1 * sag);
    this.stripMat.emissiveIntensity = 1.45 * (1 - 0.34 * sag) + song.peakWindowFactor * 0.25;
    this.ledMat.emissiveIntensity = 0.8 + Math.max(0, kick) * drive * 1.6;
    this.ledRingMat.color.setScalar(song.isSilence ? 0.65 : 0.85 + Math.max(0, kick) * drive * 0.45);
    this.meterMats.forEach((m, i) => {
      const lvl = clamp01(Math.max(0, kick) * drive * (0.75 + ((i * 37) % 10) / 22));
      m.opacity = song.isSilence ? 0.08 : 0.25 + lvl * 0.75;
      m.color.setHSL(0.09 - lvl * 0.09, 1, 0.5 + lvl * 0.08);
    });

    this.updateRings(song, drive);
    this.updateDust(song, drive);
    this.updateMan(song, dt, assets);
    this.butterflies.update(t, song.beatPulse);

    const look = cameraMode === 'one-take'
      ? this.oneTakeCamera(song)
      : this.sequenceCamera(song);

    return {
      cameraOverride: true,
      focusDistance: Math.max(0.6, this.camera.position.distanceTo(look)),
      aperture: 0.12,
      exposure: 1.06 - sag * 0.035 + song.peakWindowFactor * 0.05,
    };
  }

  private updateRings(song: SongState, drive: number): void {
    const life = 1.35;
    const per = this.emitters.length;
    if (!per) return;
    this.rings.forEach((ring, i) => {
      const emitter = this.emitters[i % per];
      const beatsAgo = Math.floor(i / per);
      const beatIdx = song.beatIndex - beatsAgo;
      const age = song.time - beatIdx * BEAT_INTERVAL;
      const mat = ring.material as THREE.MeshBasicMaterial;
      if (song.isSilence || beatIdx < 0 || age < 0.02 || age > life || drive < 0.42) {
        ring.visible = false;
        return;
      }
      const u = age / life;
      ring.visible = true;
      ring.position.copy(emitter.pos)
        .addScaledVector(emitter.normal, 0.15 + age * 3.1);
      ring.quaternion.copy(emitter.quat);
      const s = emitter.r * (1.04 + u * 1.7);
      ring.scale.set(s, s, 1);
      mat.opacity = Math.pow(1 - u, 2) * 0.085 * Math.min(1.7, drive)
        * (beatIdx % 4 === 0 ? 1.25 : 1);
    });
  }

  private updateDust(song: SongState, drive: number): void {
    const pos = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const t = song.time;
    for (let i = 0; i < this.dustMeta.length / 4; i++) {
      const [kind, delay, amp, seed] = [
        this.dustMeta[i * 4], this.dustMeta[i * 4 + 1],
        this.dustMeta[i * 4 + 2], this.dustMeta[i * 4 + 3],
      ];
      const bx = this.dustBase[i * 3];
      const by = this.dustBase[i * 3 + 1];
      const bz = this.dustBase[i * 3 + 2];
      if (kind === 0) {
        const k = song.isSilence ? 0 : Math.max(0, kickAtTime(t - delay));
        const hop = Math.pow(k, 1.4) * drive * amp * (0.05 + 0.05 * Math.sin(seed * 7));
        arr[i * 3] = bx + Math.sin(seed * 13) * hop * 0.5;
        arr[i * 3 + 1] = by + hop;
        arr[i * 3 + 2] = bz + hop * 0.7;
      } else {
        const k = song.isSilence ? 0 : kickAtTime(t - delay);
        arr[i * 3] = bx + Math.sin(t * 0.14 + seed) * 0.35;
        arr[i * 3 + 1] = by + Math.sin(t * 0.1 + seed * 2.3) * 0.22 + Math.max(0, k) * drive * amp * 0.05;
        arr[i * 3 + 2] = bz + Math.cos(t * 0.12 + seed) * 0.3 + k * drive * amp * 0.09;
      }
    }
    pos.needsUpdate = true;
    (this.dust.material as THREE.PointsMaterial).opacity =
      0.4 + Math.min(0.3, drive * 0.16);
  }

  // -------------------------------------------------------------------------
  private updateMan(song: SongState, dt: number, assets: AssetStore): void {
    const t = song.time;
    if (this.prevSongTime >= 0 && Math.abs(t - (this.prevSongTime + dt)) > 0.35) {
      this.rephaseFrames = 1;
    }
    this.prevSongTime = t;

    const nodClip = assets.clips.nod;
    const hasNod = Boolean(nodClip && nodClip.duration > 0.2);

    let clipDt = dt;
    let phaseOffset = 0.001;
    if (hasNod && nodClip) {
      const beats = Math.max(1, Math.round(nodClip.duration / BEAT_INTERVAL));
      const loopSec = beats * BEAT_INTERVAL;
      clipDt = dt * (nodClip.duration / loopSec);
      phaseOffset = ((t % loopSec) / loopSec) * nodClip.duration + 0.001;
    }

    const nodWave = song.isSilence
      ? 0
      : Math.pow(0.5 + 0.5 * Math.cos((song.beatFrac - 0.1) * Math.PI * 2), 1.25);
    const nodAmp = (0.45 + 0.55 * song.intensity + 0.3 * song.climaxFactor)
      * (1 - song.outroFactor * 0.55);
    const headPitch = 3.5 + nodWave * nodAmp * (hasNod ? 4.5 : 11);
    const bounce = nodWave * nodAmp;

    const rephasing = this.rephaseFrames > 0;
    if (rephasing) this.rephaseFrames--;

    this.man.setPose(
      {
        clipKind: rephasing ? 'standingIdle' : hasNod ? 'nod' : 'standingIdle',
        clipPhaseOffset: phaseOffset,
        stripHorizontalRootMotion: true,
        headPitchDeg: headPitch,
        eyeClosed: THREE.MathUtils.clamp(
          0.62 - song.peakWindowFactor * 0.4 + song.valleyFactor * 0.18, 0, 0.85,
        ),
        torsoLeanDeg: 2.5 + bounce * 3.2,
        shoulderBounce: bounce * 0.8,
        kneeBendDeg: 2 + bounce * 4.5,
        headRollDeg: song.isSilence ? 0 : Math.sin(t * (Math.PI / BEAT_INTERVAL)) * 1.6 * nodAmp,
        breath: song.isSilence ? 0 : 0.25 + song.intensity * 0.35,
        jawDeg: song.peakWindowFactor * 2.5,
      },
      song.isSilence ? 0 : hasNod && !rephasing ? clipDt : dt,
    );
  }

  // -------------------------------------------------------------------------
  // Smooth cinematic glides slightly above eye level (y ~ 1.95..2.35m), zero bouncy shake
  // -------------------------------------------------------------------------
  private finishCamera(look: THREE.Vector3, rollDeg: number, focalMm: number): THREE.Vector3 {
    applyCraneCameraOrientation(this.camera, look, rollDeg);
    const fov = focalMmToFovDeg(Math.max(17, focalMm));
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    return look;
  }

  private sequenceCamera(song: SongState): THREE.Vector3 {
    const barFloat = song.time / BAR_INTERVAL;
    let shot = SHOTS[SHOTS.length - 1];
    for (const s of SHOTS) {
      if (barFloat >= s.startBar && barFloat < s.endBar) {
        shot = s;
        break;
      }
    }
    const rawU = clamp01((barFloat - shot.startBar) / Math.max(1, shot.endBar - shot.startBar));
    const u = easeInOutCubic(rawU);

    _v1.set(...shot.posA);
    _v2.set(...shot.posB);
    if (!roboticCranePosition(shot, song.isSilence ? 1 : rawU, this.camera.position)) {
      this.camera.position.lerpVectors(_v1, _v2, u);
    }

    if (shot.orbitDeg && !song.isSilence) {
      const oc = shot.orbitCenter ?? [0, 0, 0];
      const rad = THREE.MathUtils.degToRad(
        THREE.MathUtils.lerp(shot.orbitDeg[0], shot.orbitDeg[1], u),
      );
      const dx = this.camera.position.x - oc[0];
      const dz = this.camera.position.z - oc[2];
      this.camera.position.x = oc[0] + dx * Math.cos(rad) - dz * Math.sin(rad);
      this.camera.position.z = oc[2] + dx * Math.sin(rad) + dz * Math.cos(rad);
    }

    _v1.set(...shot.lookA);
    _v2.set(...shot.lookB);
    const look = _v3.lerpVectors(_v1, _v2, u).clone();
    const rollDeg = shot.rollDeg
      ? THREE.MathUtils.lerp(shot.rollDeg[0], shot.rollDeg[1], u)
      : 0;
    const mm = shot.focalMmB
      ? THREE.MathUtils.lerp(shot.focalMm, shot.focalMmB, u)
      : shot.focalMm;
    return this.finishCamera(look, rollDeg, mm);
  }

  private oneTakeCamera(song: SongState): THREE.Vector3 {
    const t = song.time;
    // Smooth unbroken cinema dolly-crane slightly above eye level, moving steadily in & out
    const inOut = Math.sin(t * 0.22) * 2.4;
    const radius =
      9.4 -
      smoothstep(8, 70, t) * 2.6 +
      inOut +
      song.valleyFactor * 2.2 +
      song.outroFactor * 2.6;
    const angle = Math.sin(t * 0.085) * 0.58;
    this.camera.position.set(
      Math.sin(angle) * radius,
      2.05 + Math.sin(t * 0.16) * 0.28 + song.valleyFactor * 0.22,
      Math.cos(angle) * radius,
    );
    const look = new THREE.Vector3(0, 1.72, -1.2);
    return this.finishCamera(look, 0, 26 + song.climaxFactor * 4);
  }

  // -------------------------------------------------------------------------
  dispose(): void {
    const seen = new Set<{ dispose(): void }>();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) seen.add(mesh.geometry);
      const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => seen.add(m));
      else if (mat) seen.add(mat);
    });
    Object.values(this.geos ?? {}).forEach((g) => seen.add(g));
    this.baffleCache.forEach((g) => seen.add(g));
    this.textures.forEach((t) => seen.add(t));
    seen.forEach((d) => d.dispose());
    this.extraGroup.clear();
    this.baffleCache.clear();
    this.drivers = [];
    this.towers = [];
    this.emitters = [];
    this.rings = [];
    this.meterMats = [];
    this.textures = [];
  }
}
