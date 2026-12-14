import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import {
  CameraMode,
  CrashZoomEvent,
  evaluateCrashZoomMultiplier,
  focalMmToFovDeg,
} from '../engine/cinematicDirector';
import { RoboticCrane, applyCraneCameraOrientation } from '../engine/craneRig';
import { GestureMode, ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  HologramButterflySystem,
  RetroMaterialKit,
  addAirVent,
  addChromeJewelryCables,
  addElectricalOutlet,
  addFrostedPinkPanel,
  addHologramButterflies,
  addLedStrip,
  addRealAlbumPlaques,
  addRetroLoungeBanquette,
  addSmokedGlassPartition,
  createRetroMaterials,
} from '../engine/roomDetails';

const VENDING_CRASH_ZOOMS: readonly CrashZoomEvent[] = [
  { atSec: 29.0, mult: 2.15, holdSec: 1.5 },
  { atSec: 47.5, mult: 2.25, holdSec: 1.55 },
  { atSec: 77.0, mult: 2.25, holdSec: 1.6 },
  { atSec: 102.0, mult: 2.2, holdSec: 1.65 },
  { atSec: 192.5, mult: 2.15, holdSec: 1.5 },
];

/**
 * 19. VENDING MACHINE
 *
 * Chrome, smoked-glass, and frosted-pink-backlit Japanese retrofuturist vending
 * alcove. Stocked shelves packed with colorful chrome cans, glowing bottles, and
 * retro snack boxes surround nine lively, animated Lottys grooving inside a
 * 3x3 bay grid over an iridescent oil-slick and wet black tile floor.
 * Around 0:45 the illuminated keypad selects B2; the helical coil spins him into
 * the front drop channel so at 1:18 he drops into the bin and steps out while
 * the remaining eight clones react behind the glass.
 */

const ACTOR_SCALE = 0.72;
const COL_XS = [-1.15, -0.35, 0.45] as const;
const ROW_YS = [4.1, 2.68, 1.26] as const; // A, B, C shelf surfaces
const ROW_LABELS = ['A', 'B', 'C'] as const;
const SLOT_Z = -0.36;
const CHUTE_Z = 0.24;
const GLASS_Z = 0.62;
const HERO_INDEX = 4; // B2 (row 1, col 1)

interface BaySlot {
  actor: ManActor;
  shadow: THREE.Mesh;
  coilMesh: THREE.Mesh;
  tagMat: THREE.MeshBasicMaterial;
  row: number;
  col: number;
  code: string;
  isHero: boolean;
  seed: number;
  baseX: number;
  baseY: number;
}

interface VendingShot {
  t0: number;
  t1: number;
  posA: [number, number, number];
  posB: [number, number, number];
  lookA: [number, number, number];
  lookB: [number, number, number];
  mmA: number;
  mmB: number;
  crane?: boolean;
  rollDeg?: number;
  upsideDownFactor?: number;
}

const SEQ_SHOTS: VendingShot[] = [
  // Opening high robotic crane down onto full giant chrome/glass glowing vending machine & alcove
  { t0: 0, t1: 11, posA: [-3.4, 5.1, 7.6], posB: [0.45, 3.1, 6.1], lookA: [0, 2.85, -0.2], lookB: [-0.2, 2.8, -0.25], mmA: 24, mmB: 28, crane: true },
  // Horizontal pan across stocked Row A behind the glossy glass
  { t0: 11, t1: 21, posA: [-1.85, 4.65, 2.55], posB: [1.15, 4.65, 2.55], lookA: [-1.1, 4.55, -0.35], lookB: [0.45, 4.55, -0.35], mmA: 36, mmB: 42 },
  // Closer framing on B2 Hero & stocked shelves in center bay
  { t0: 21, t1: 33, posA: [-1.35, 3.35, 2.55], posB: [-0.15, 3.32, 2.05], lookA: [-0.35, 3.25, -0.35], lookB: [-0.35, 3.32, -0.35], mmA: 42, mmB: 54 },
  // Low wide looking up through chromatic floor reflections & banquettes
  { t0: 33, t1: 44, posA: [2.4, 0.95, 4.9], posB: [-1.8, 1.3, 4.7], lookA: [-0.15, 3.0, -0.2], lookB: [-0.25, 3.0, -0.2], mmA: 24, mmB: 28 },
  // First lift (0:44-0:53): push onto illuminated keypad & LED readout selecting B2
  { t0: 44, t1: 53, posA: [2.45, 2.6, 3.0], posB: [1.35, 2.92, 1.9], lookA: [1.22, 2.82, 0.56], lookB: [1.22, 2.88, 0.56], mmA: 36, mmB: 52 },
  // Medium angle across B-row as helical coil engages behind Hero
  { t0: 53, t1: 65, posA: [-1.95, 3.45, 2.65], posB: [-0.85, 3.42, 2.1], lookA: [-0.35, 3.25, -0.35], lookB: [-0.35, 3.22, -0.25], mmA: 40, mmB: 50 },
  // Build before 1:18: smooth diagonal anticipating dispense
  { t0: 65, t1: 73, posA: [1.55, 4.1, 3.85], posB: [0.45, 3.55, 2.75], lookA: [-0.35, 3.1, -0.2], lookB: [-0.35, 2.95, 0.05], mmA: 30, mmB: 38, crane: true },
  // 1:18 Climax: crane follows B2 sliding off shelf, dropping down chute into pickup bin
  { t0: 73, t1: 83, posA: [1.25, 3.35, 3.25], posB: [1.35, 1.15, 2.85], lookA: [-0.35, 2.85, 0.15], lookB: [-0.35, 0.88, 0.45], mmA: 32, mmB: 35, crane: true, rollDeg: 2.0 },
  // 1:23-1:38: Low floor angle watching pickup flap swing open & Hero step out onto oil-slick floor
  { t0: 83, t1: 98, posA: [-1.8, 0.85, 3.3], posB: [1.65, 1.15, 3.2], lookA: [-0.35, 0.72, 0.85], lookB: [-0.35, 0.85, 1.35], mmA: 32, mmB: 36 },
  // Wide room reset: Hero standing outside beside retro banquettes & 8 grooving trapped Lottys
  { t0: 98, t1: 115, posA: [-3.5, 3.4, 6.5], posB: [2.9, 2.4, 5.9], lookA: [-0.2, 2.35, 0.1], lookB: [-0.25, 2.2, 0.2], mmA: 24, mmB: 28, crane: true },
  // Close-up of Hero outside glancing back up at his empty B2 slot
  { t0: 115, t1: 128, posA: [-1.45, 1.25, 2.65], posB: [-0.75, 1.18, 2.42], lookA: [-0.35, 1.05, 1.4], lookB: [-0.35, 1.08, 1.3], mmA: 46, mmB: 58 },
  // Valley (2:06-2:54): quiet chilling outside while clones groove in glowing glass bays
  { t0: 128, t1: 146, posA: [1.85, 1.85, 4.45], posB: [-1.95, 1.8, 4.25], lookA: [-0.3, 2.0, 0.3], lookB: [-0.25, 1.9, 0.3], mmA: 30, mmB: 34 },
  { t0: 146, t1: 162, posA: [-2.0, 3.1, 3.45], posB: [1.45, 2.85, 3.35], lookA: [-0.35, 2.6, -0.3], lookB: [0.1, 2.4, 0.1], mmA: 34, mmB: 40 },
  { t0: 162, t1: 176, posA: [2.45, 4.5, 5.1], posB: [-2.25, 4.1, 5.3], lookA: [-0.2, 2.3, 0.2], lookB: [-0.25, 2.1, 0.2], mmA: 26, mmB: 30, crane: true },
  // Rebuild toward 3:15 surge
  { t0: 176, t1: 191, posA: [-2.35, 1.45, 4.65], posB: [1.55, 1.4, 3.85], lookA: [-0.35, 1.45, 0.5], lookB: [-0.25, 1.6, 0.4], mmA: 28, mmB: 36 },
  // 3:15 Surge: smooth mind-bending inversion arc across chrome alcove
  { t0: 191, t1: 204, posA: [2.25, 2.9, 3.65], posB: [-1.55, 2.1, 3.45], lookA: [0.4, 2.4, 0.2], lookB: [-0.35, 1.4, 0.8], mmA: 32, mmB: 34, crane: true, upsideDownFactor: 0.72 },
  // Outro clean wide pull-back
  { t0: 204, t1: 228, posA: [0.6, 1.9, 4.8], posB: [-3.1, 3.6, 7.2], lookA: [-0.2, 2.2, 0.2], lookB: [-0.1, 2.7, -0.1], mmA: 28, mmB: 24, crane: true },
];

function paintSlotTagCanvas(code: string, price: string, active: boolean): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 96;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = active ? '#320b2e' : '#0f1232';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = active ? '#ffd23f' : '#ff3da6';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = active ? '#ffe878' : '#ffb8eb';
  ctx.font = 'bold 42px monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 22, 50);
  ctx.fillStyle = active ? '#ff46b6' : '#85e4ff';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(price, 234, 50);
  return cv;
}

export class VendingMachineSimulation implements RoomSimulation {
  public readonly id = 19;

  private camera!: THREE.PerspectiveCamera;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];
  private retroKit!: RetroMaterialKit;
  private butterflies!: HologramButterflySystem;

  private bays: BaySlot[] = [];
  private flapPivot = new THREE.Group();
  private screenCtx!: CanvasRenderingContext2D;
  private screenTex!: THREE.CanvasTexture;
  private lastScreenMsg = '';
  private b2TagActive = false;
  private keypadMats: THREE.MeshBasicMaterial[] = [];

  private cabinetGlowLight!: THREE.PointLight;
  private pinkWashLight!: THREE.PointLight;
  private violetWashLight!: THREE.PointLight;
  private binLight!: THREE.PointLight;
  private keyLight!: THREE.DirectionalLight;

  private crane!: RoboticCrane;
  private _camPos = new THREE.Vector3();
  private _camLook = new THREE.Vector3();

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x0b0e28);
    scene.fog = new THREE.FogExp2(0x0d0b24, 0.028);

    this.retroKit = createRetroMaterials(this.maxAniso);
    const D = this.disposables;
    D.push(this.retroKit);

    const hemi = new THREE.HemisphereLight(0xc298ff, 0x161a42, 0.92);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xffe0f6, 1.38);
    this.keyLight.position.set(4.5, 8.2, 6.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    const rim = new THREE.DirectionalLight(0x8848ff, 0.85);
    rim.position.set(-5, 5, 4);
    scene.add(rim);

    // Chromatic interior cabinet glow + pink/violet floor spill lights
    this.cabinetGlowLight = new THREE.PointLight(0xff78d4, 4.6, 10.5, 1.15);
    this.cabinetGlowLight.position.set(-0.35, 3.3, 0.35);
    scene.add(this.cabinetGlowLight);

    this.pinkWashLight = new THREE.PointLight(0xff2da4, 3.4, 9.5, 1.25);
    this.pinkWashLight.position.set(-2.35, 2.2, 2.15);
    scene.add(this.pinkWashLight);

    this.violetWashLight = new THREE.PointLight(0x9b3dff, 3.2, 9.5, 1.25);
    this.violetWashLight.position.set(2.35, 2.2, 2.15);
    scene.add(this.violetWashLight);

    this.binLight = new THREE.PointLight(0xffd24a, 2.2, 4.5, 1.35);
    this.binLight.position.set(-0.35, 0.72, 0.45);
    scene.add(this.binLight);

    const mat = (color: number, roughness = 0.55, metalness = 0.35, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
      D.push(m);
      return m;
    };

    const shadowTex = createContactShadowTexture();
    D.push(shadowTex);
    const glowTex = getSharedSoftGlowTexture();

    // ---- Iridescent oil-slick floor + wet black tile walkway apron in front of machine
    const floorGeo = new THREE.PlaneGeometry(24, 20);
    const floor = new THREE.Mesh(floorGeo, this.retroKit.oilSlickFloorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    D.push(floorGeo);

    const wetApronGeo = new THREE.BoxGeometry(5.6, 0.016, 4.4);
    const wetApron = new THREE.Mesh(wetApronGeo, this.retroKit.wetBlackTileMat);
    wetApron.position.set(-0.15, 0.008, 1.75);
    wetApron.receiveShadow = true;
    scene.add(wetApron);
    const apronBorderGeo = new THREE.BoxGeometry(5.74, 0.02, 4.54);
    const apronBorder = new THREE.Mesh(apronBorderGeo, this.retroKit.brushedGoldMat);
    apronBorder.position.set(-0.15, 0.004, 1.75);
    scene.add(apronBorder);
    D.push(wetApronGeo, apronBorderGeo);

    // ---- Deep royal navy alcove walls with brushed gold cornice & baseboards
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(24, 9), this.retroKit.navyWallMat);
    backWall.position.set(0, 4.5, -2.5);
    backWall.receiveShadow = true;
    scene.add(backWall);
    D.push(backWall.geometry);

    [-6.2, 6.2].forEach((x) => {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), this.retroKit.navyWallMat);
      side.position.set(x, 4.5, 2.5);
      side.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      side.receiveShadow = true;
      scene.add(side);
      D.push(side.geometry);
    });

    const alcoveCeil = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), mat(0x0b0d24, 0.85, 0.25));
    alcoveCeil.rotation.x = Math.PI / 2;
    alcoveCeil.position.set(0, 7.15, 2.0);
    scene.add(alcoveCeil);
    D.push(alcoveCeil.geometry);

    // Brushed gold baseboards & chromatic cove runners
    const backBase = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.16, 0.07), this.retroKit.brushedGoldMat);
    backBase.position.set(0, 0.08, -2.47);
    scene.add(backBase);
    D.push(backBase.geometry);
    [-6.17, 6.17].forEach((bx) => {
      const sb = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 12), this.retroKit.brushedGoldMat);
      sb.position.set(bx, 0.08, 2.5);
      scene.add(sb);
      D.push(sb.geometry);
    });

    // ---- Frosted pink-backlit glass panels, smoked glass partitions & neon LED runners
    for (const sx of [-1, 1]) {
      addFrostedPinkPanel(scene, this.retroKit, sx * 3.85, 2.55, -2.42, 0, 1.85, 3.25);
      addFrostedPinkPanel(scene, this.retroKit, sx * 6.08, 2.75, 1.45, -sx * Math.PI / 2, 2.35, 3.15);
      addSmokedGlassPartition(scene, this.retroKit, sx * 3.65, 1.35, 1.45, -sx * 0.48, 2.15, 2.7);
      addLedStrip(scene, 11.4, 0.032, 0.032, sx * 6.05, 6.45, 2.2, sx < 0 ? 0xff2da4 : 0xa63cff, 0, Math.PI / 2, 0);
      addLedStrip(scene, 11.4, 0.026, 0.026, sx * 6.05, 0.22, 2.2, sx < 0 ? 0xa63cff : 0xff2da4, 0, Math.PI / 2, 0, false);
    }
    addLedStrip(scene, 12.2, 0.034, 0.034, 0, 6.45, -2.44, 0xffd23f);

    // ---- Retrofuturist lounge seating, side tables & glowing props filling the room
    addRetroLoungeBanquette(scene, this.retroKit, -4.45, 0, 0.75, Math.PI / 2 - 0.18, 'corduroy');
    addRetroLoungeBanquette(scene, this.retroKit, 4.45, 0, 0.75, -Math.PI / 2 + 0.18, 'velvet');
    addRetroLoungeBanquette(scene, this.retroKit, -3.8, 0, -1.75, 0.22, 'leather');
    addRetroLoungeBanquette(scene, this.retroKit, 3.8, 0, -1.75, -0.22, 'corduroy');

    // Chrome + smoked glass cocktail tables & glowing retro soda displays in front of banquettes
    const tblTopGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.035, 22);
    const tblStemGeo = new THREE.CylinderGeometry(0.055, 0.08, 0.48, 14);
    const tblBaseGeo = new THREE.CylinderGeometry(0.28, 0.3, 0.04, 18);
    D.push(tblTopGeo, tblStemGeo, tblBaseGeo);
    for (const [tx, tz, glowCol] of [
      [-3.35, 0.85, 0xff2da4],
      [3.35, 0.85, 0xa83cff],
    ] as const) {
      const top = new THREE.Mesh(tblTopGeo, this.retroKit.smokedGlassMat);
      top.position.set(tx, 0.5, tz);
      const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.014, 8, 28), this.retroKit.brushedGoldMat);
      rimRing.rotation.x = Math.PI / 2;
      rimRing.position.set(tx, 0.5, tz);
      const stem = new THREE.Mesh(tblStemGeo, this.retroKit.chromeMat);
      stem.position.set(tx, 0.25, tz);
      const base = new THREE.Mesh(tblBaseGeo, this.retroKit.brushedGoldMat);
      base.position.set(tx, 0.02, tz);
      const coaster = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.02, 16),
        new THREE.MeshBasicMaterial({ color: glowCol }),
      );
      coaster.position.set(tx, 0.53, tz);
      scene.add(top, rimRing, stem, base, coaster);
      D.push(rimRing.geometry, coaster.geometry, coaster.material);
    }

    // ---- Real Album Cover Plaques on alcove walls (ONLY loaded covers)
    addRealAlbumPlaques(
      scene,
      [
        { x: -2.4, y: 2.35, z: -2.44, ry: 0, size: 0.72 },
        { x: 2.4, y: 2.35, z: -2.44, ry: 0, size: 0.72 },
        { x: -6.12, y: 2.55, z: -0.7, ry: Math.PI / 2, size: 0.78 },
        { x: 6.12, y: 2.55, z: -0.7, ry: -Math.PI / 2, size: 0.78 },
      ],
      assets,
      this.retroKit,
    );

    // ---- Chrome jewelry cables draped overhead & down flanks + hologram butterflies
    addChromeJewelryCables(
      scene,
      [
        new THREE.Vector3(-6.05, 5.4, -1.8),
        new THREE.Vector3(-3.6, 4.35, -2.05),
        new THREE.Vector3(-1.85, 5.65, -0.9),
      ],
      0.022,
      this.retroKit.chromeMat,
      this.retroKit.brushedGoldMat,
    );
    addChromeJewelryCables(
      scene,
      [
        new THREE.Vector3(6.05, 5.4, -1.8),
        new THREE.Vector3(3.6, 4.35, -2.05),
        new THREE.Vector3(1.85, 5.65, -0.9),
      ],
      0.022,
      this.retroKit.chromeMat,
      this.retroKit.brushedGoldMat,
    );

    this.butterflies = addHologramButterflies(scene, 14, [0, 2.75, 1.2], [4.6, 1.85, 2.8], 1919);

    // Overhead smoked-glass & gold neon canopy light bars
    const lampGeo = new THREE.BoxGeometry(3.8, 0.08, 0.25);
    const housingGeo = new THREE.BoxGeometry(4.0, 0.1, 0.42);
    const rodGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.45, 8);
    D.push(lampGeo, housingGeo, rodGeo);
    [-2.4, 2.4].forEach((x, idx) => {
      const hood = new THREE.Mesh(housingGeo, this.retroKit.brushedGoldMat);
      hood.position.set(x, 6.86, 1.8);
      const lMat = new THREE.MeshBasicMaterial({ color: idx === 0 ? 0xff46b6 : 0xa84dff });
      const bar = new THREE.Mesh(lampGeo, lMat);
      bar.position.set(x, 6.8, 1.8);
      const rod = new THREE.Mesh(rodGeo, this.retroKit.chromeMat);
      rod.position.set(x, 7.05, 1.8);
      scene.add(hood, bar, rod);
      D.push(lMat);
    });

    addElectricalOutlet(scene, 1.95, 0.42, -2.46, 0);
    addElectricalOutlet(scene, -2.6, 0.42, -2.46, 0);
    addAirVent(scene, -3.4, 5.2, -2.46, 0, 1.45);
    addAirVent(scene, 3.4, 5.2, -2.46, 0, 1.45);

    // ---- Giant Chrome, Smoked Glass & Chromatic LED Vending Machine
    const shellMat = mat(0x141942, 0.26, 0.72, { clearcoat: 0.85, clearcoatRoughness: 0.14 });
    const innerMat = mat(0x1c1740, 0.35, 0.55);
    const shelfMat = this.retroKit.chromeMat;
    const chuteMat = this.retroKit.wetBlackTileMat;

    // Grounding contact shadow + multi-colored chromatic light spill pools onto wet tile & oil floor
    const cabShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 2.55),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.76, depthWrite: false }),
    );
    cabShadow.rotation.x = -Math.PI / 2;
    cabShadow.position.set(0, 0.018, -0.18);
    scene.add(cabShadow);
    D.push(cabShadow.geometry, cabShadow.material);

    for (const [px, pz, sx, sz, col, op] of [
      [-0.35, 1.45, 4.8, 3.8, 0xff3aa8, 0.28],
      [-1.55, 1.7, 3.2, 2.8, 0xa83cff, 0.24],
      [1.1, 1.55, 3.0, 2.6, 0xffcc48, 0.18],
    ] as const) {
      const pool = new THREE.Mesh(
        new THREE.PlaneGeometry(sx, sz),
        new THREE.MeshBasicMaterial({
          map: glowTex,
          color: col,
          transparent: true,
          opacity: op,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(px, 0.02, pz);
      scene.add(pool);
      D.push(pool.geometry, pool.material);
    }

    const machine = new THREE.Group();
    scene.add(machine);

    const cabBack = new THREE.Mesh(new THREE.BoxGeometry(3.52, 6.35, 0.16), shellMat);
    cabBack.position.set(0, 3.175, -1.04);
    cabBack.castShadow = true;
    cabBack.receiveShadow = true;
    machine.add(cabBack);

    // Chromatic frosted-pink & violet backlit liner behind shelves
    const innerBackMat = new THREE.MeshStandardMaterial({
      color: 0x3b185e,
      emissive: 0x8c1e74,
      emissiveIntensity: 0.92,
      roughness: 0.38,
      metalness: 0.25,
    });
    const innerBack = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 4.55), innerBackMat);
    innerBack.position.set(-0.35, 3.42, -0.94);
    machine.add(innerBack);
    D.push(innerBackMat);

    // Side cabinet walls clad in brushed chrome & royal navy panels
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 6.35, 1.72), this.retroKit.chromeMat);
    leftWall.position.set(-1.67, 3.175, -0.2);
    leftWall.castShadow = true;
    machine.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 6.35, 1.72), this.retroKit.chromeMat);
    rightWall.position.set(1.67, 3.175, -0.2);
    rightWall.castShadow = true;
    machine.add(rightWall);

    const topCap = new THREE.Mesh(new THREE.BoxGeometry(3.52, 0.65, 1.72), shellMat);
    topCap.position.set(0, 6.02, -0.2);
    topCap.castShadow = true;
    machine.add(topCap);

    // Top frosted pink backlit marquee header + gold/violet LED runners
    const headerMarquee = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.34, 0.08), this.retroKit.frostedPinkGlassMat);
    headerMarquee.position.set(0, 6.02, 0.67);
    machine.add(headerMarquee);
    const headerFrame = new THREE.Mesh(new THREE.BoxGeometry(3.24, 0.42, 0.05), this.retroKit.brushedGoldMat);
    headerFrame.position.set(0, 6.02, 0.64);
    machine.add(headerFrame);
    addLedStrip(machine, 0.04, 6.15, 0.04, -1.72, 3.15, 0.66, 0xff2da4);
    addLedStrip(machine, 0.04, 6.15, 0.04, 1.72, 3.15, 0.66, 0xa83cff);
    addLedStrip(machine, 0.03, 4.44, 0.03, 0.85, 3.42, 0.63, 0xffd23f);

    // Right control panel tower (x = +0.86 .. +1.58)
    const panelTower = new THREE.Mesh(new THREE.BoxGeometry(0.76, 6.0, 1.66), shellMat);
    panelTower.position.set(1.22, 3.0, -0.18);
    panelTower.castShadow = true;
    machine.add(panelTower);

    // Bottom plinth & pickup bin cavity
    const plinthBack = new THREE.Mesh(new THREE.BoxGeometry(2.44, 1.24, 1.05), chuteMat);
    plinthBack.position.set(-0.35, 0.62, -0.45);
    machine.add(plinthBack);

    const binFloor = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.14, 0.72), innerMat);
    binFloor.position.set(-0.35, 0.07, 0.34);
    binFloor.receiveShadow = true;
    machine.add(binFloor);

    // Front bevel around glass bay window (brushed gold & chrome)
    const glassTopTrim = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.16, 0.12), this.retroKit.brushedGoldMat);
    glassTopTrim.position.set(-0.35, 5.66, GLASS_Z);
    machine.add(glassTopTrim);
    const glassBotTrim = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.12, 0.12), this.retroKit.brushedGoldMat);
    glassBotTrim.position.set(-0.35, 1.18, GLASS_Z);
    machine.add(glassBotTrim);
    const sideBevelGeo = new THREE.BoxGeometry(0.08, 4.52, 0.1);
    [-1.57, 0.87].forEach((bx) => {
      const sb = new THREE.Mesh(sideBevelGeo, this.retroKit.chromeMat);
      sb.position.set(bx, 3.42, GLASS_Z);
      machine.add(sb);
    });
    D.push(sideBevelGeo);

    // Hinged smoked-glass pickup flap at bottom
    this.flapPivot.position.set(-0.35, 1.12, 0.62);
    const flapPane = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.96, 0.04),
      this.retroKit.smokedGlassMat,
    );
    flapPane.position.set(0, -0.48, 0);
    const flapHandle = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.06), this.retroKit.brushedGoldMat);
    flapHandle.position.set(0, -0.82, 0.03);
    this.flapPivot.add(flapPane, flapHandle);
    machine.add(this.flapPivot);
    D.push(
      cabBack.geometry,
      innerBack.geometry,
      leftWall.geometry,
      rightWall.geometry,
      topCap.geometry,
      headerMarquee.geometry,
      headerFrame.geometry,
      panelTower.geometry,
      plinthBack.geometry,
      binFloor.geometry,
      glassTopTrim.geometry,
      glassBotTrim.geometry,
      flapPane.geometry,
      flapHandle.geometry,
    );

    // ---- Illuminated Display + Keypad + Coin/Bill Hardware
    const screenCv = document.createElement('canvas');
    screenCv.width = 256;
    screenCv.height = 128;
    this.screenCtx = screenCv.getContext('2d')!;
    this.screenTex = new THREE.CanvasTexture(screenCv);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    D.push(this.screenTex);
    this.drawControlScreen('READY', 'CHOOSE SLOT');

    const dispMat = new THREE.MeshBasicMaterial({ map: this.screenTex });
    const dispMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.26), dispMat);
    dispMesh.position.set(1.22, 3.45, 0.665);
    machine.add(dispMesh);
    D.push(dispMat, dispMesh.geometry);

    const btnGeo = new THREE.BoxGeometry(0.11, 0.11, 0.04);
    D.push(btnGeo);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 3; c++) {
        const bm = new THREE.MeshBasicMaterial({ color: 0x3b2468 });
        D.push(bm);
        this.keypadMats.push(bm);
        const btn = new THREE.Mesh(btnGeo, bm);
        btn.position.set(1.06 + c * 0.16, 3.05 - r * 0.16, 0.665);
        machine.add(btn);
      }
    }

    const coinSlot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 0.05), this.retroKit.brushedGoldMat);
    coinSlot.position.set(1.08, 2.15, 0.665);
    const billSlot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.05), mat(0x0c1026, 0.4, 0.8));
    billSlot.position.set(1.34, 2.15, 0.665);
    const billGlow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 0.02), new THREE.MeshBasicMaterial({ color: 0xff3aa8 }));
    billGlow.position.set(1.34, 2.15, 0.685);
    machine.add(coinSlot, billSlot, billGlow);
    D.push(coinSlot.geometry, billSlot.geometry, billGlow.geometry, billGlow.material);

    // ---- Stocked Vending Shelf Item Geometries & Chromatic Retro Materials
    const canGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.15, 12);
    const bottleGeo = new THREE.CylinderGeometry(0.038, 0.048, 0.22, 12);
    const snackBoxGeo = new THREE.BoxGeometry(0.13, 0.22, 0.065);
    const itemMats = [
      mat(0xff2da4, 0.2, 0.72, { emissive: 0x5c0838, emissiveIntensity: 0.45 }),
      mat(0xa83cff, 0.2, 0.72, { emissive: 0x390c66, emissiveIntensity: 0.45 }),
      mat(0xffcf48, 0.18, 0.85, { emissive: 0x523905, emissiveIntensity: 0.32 }),
      mat(0x3be4ff, 0.22, 0.68, { emissive: 0x074659, emissiveIntensity: 0.42 }),
      mat(0x36b576, 0.28, 0.55, { emissive: 0x0b3d24, emissiveIntensity: 0.35 }),
    ];
    D.push(canGeo, bottleGeo, snackBoxGeo);

    // ---- 3 Shelves, Helical Spiral Coils, Price Tags, Stocked Goods & 9 Animated ManActors
    const shelfGeo = new THREE.BoxGeometry(2.44, 0.08, 0.88);
    const dividerGeo = new THREE.BoxGeometry(0.035, 1.32, 0.84);
    const tagGeo = new THREE.PlaneGeometry(0.32, 0.11);
    const shadowGeo = new THREE.PlaneGeometry(0.62, 0.56);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const coilGeo = new THREE.TorusGeometry(0.16, 0.022, 10, 26, Math.PI * 1.82);
    D.push(shelfGeo, dividerGeo, tagGeo, shadowGeo, shadowMat, coilGeo);

    const shelfEdgeColors = [0xff2da4, 0xa83cff, 0xffcf48] as const;

    for (let r = 0; r < 3; r++) {
      const sy = ROW_YS[r];
      const shelf = new THREE.Mesh(shelfGeo, shelfMat);
      shelf.position.set(-0.35, sy - 0.04, -0.44);
      shelf.receiveShadow = true;
      shelf.castShadow = true;
      machine.add(shelf);
      // Glowing chromatic LED strip along every shelf front lip
      addLedStrip(machine, 2.38, 0.022, 0.025, -0.35, sy - 0.04, 0.015, shelfEdgeColors[r], 0, 0, 0, false);

      // Smoked glass + gold divider fins separating cols
      [-0.75, 0.05].forEach((dx) => {
        const div = new THREE.Mesh(dividerGeo, this.retroKit.smokedGlassMat);
        div.position.set(dx, sy + 0.66, -0.44);
        machine.add(div);
      });

      for (let c = 0; c < 3; c++) {
        const idx = r * 3 + c;
        const isHero = idx === HERO_INDEX;
        const bx = COL_XS[c];
        const code = `${ROW_LABELS[r]}${c + 1}`;

        const tagCv = paintSlotTagCanvas(code, isHero ? '$1.18' : '$0.99', false);
        const tagTex = new THREE.CanvasTexture(tagCv);
        tagTex.colorSpace = THREE.SRGBColorSpace;
        const tagMat = new THREE.MeshBasicMaterial({ map: tagTex });
        D.push(tagTex, tagMat);

        const tag = new THREE.Mesh(tagGeo, tagMat);
        tag.position.set(bx, sy - 0.035, 0.022);
        machine.add(tag);

        // Helical coil in brushed gold behind shoulders
        const coil = new THREE.Mesh(coilGeo, this.retroKit.brushedGoldMat);
        coil.position.set(bx, sy + 0.72, -0.68);
        coil.rotation.y = Math.PI * 0.08;
        machine.add(coil);

        // Pack each bay's flanking ledges and rear corners with stocked cans, bottles & retro snack packs
        const flankPositions: [number, number, number][] = [
          [bx - 0.27, sy + 0.08, -0.18],
          [bx - 0.27, sy + 0.08, -0.34],
          [bx - 0.25, sy + 0.11, -0.52],
          [bx + 0.27, sy + 0.08, -0.18],
          [bx + 0.27, sy + 0.08, -0.34],
          [bx + 0.25, sy + 0.11, -0.52],
        ];
        flankPositions.forEach(([px, py, pz], pIdx) => {
          const itemKind = (idx + pIdx) % 3;
          const m = itemMats[(idx * 2 + pIdx) % itemMats.length];
          if (itemKind === 0) {
            const can = new THREE.Mesh(canGeo, m);
            can.position.set(px, py, pz);
            machine.add(can);
            // Stacked 2nd tier can on rear shelf edges
            if (pIdx % 2 === 1) {
              const topCan = new THREE.Mesh(canGeo, itemMats[(idx + pIdx + 1) % itemMats.length]);
              topCan.position.set(px, py + 0.15, pz);
              machine.add(topCan);
            }
          } else if (itemKind === 1) {
            const bot = new THREE.Mesh(bottleGeo, m);
            bot.position.set(px, py + 0.03, pz);
            machine.add(bot);
          } else {
            const box = new THREE.Mesh(snackBoxGeo, m);
            box.position.set(px, py + 0.03, pz);
            box.rotation.y = (pIdx % 2 === 0 ? 1 : -1) * 0.24;
            machine.add(box);
          }
        });

        const actor = new ManActor(assets, this.maxAniso, {
          usePerfTier: !isHero,
          cloneMaterials: isHero,
          lotty: true,
          modelSlot: 'lotty',
        });
        actor.root.scale.setScalar(ACTOR_SCALE);
        actor.root.position.set(bx, sy, SLOT_Z);
        scene.add(actor.root);

        const sh = new THREE.Mesh(shadowGeo, shadowMat);
        sh.rotation.x = -Math.PI / 2;
        sh.position.set(bx, sy + 0.004, SLOT_Z);
        scene.add(sh);

        this.bays.push({
          actor,
          shadow: sh,
          coilMesh: coil,
          tagMat,
          row: r,
          col: c,
          code,
          isHero,
          seed: 1900 + idx * 23,
          baseX: bx,
          baseY: sy,
        });
      }
    }

    // ---- Glossy Clear-Smoked Front Glass Pane (crystal face readability + real specular highlights)
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6d4ff,
      roughness: 0.06,
      metalness: 0.08,
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.6,
    });
    const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(2.44, 4.44), glassMat);
    glassPane.position.set(-0.35, 3.42, GLASS_Z);
    glassPane.renderOrder = 6;
    machine.add(glassPane);
    D.push(glassMat, glassPane.geometry);

    // ---- One-Take Continuous RoboticCrane (with smooth top-down / eye-level rhythmic glide)
    this.crane = new RoboticCrane(
      [0, 0.55, 8.6],
      [
        { t: 0, pos: [-3.0, 5.1, 7.4], look: [0, 2.9, -0.2], mm: 24 },
        { t: 18, pos: [-1.4, 4.4, 2.8], look: [-0.4, 4.5, -0.35], mm: 36 },
        { t: 36, pos: [-0.15, 3.25, 2.25], look: [-0.35, 3.25, -0.35], mm: 48 },
        { t: 49, pos: [1.55, 2.95, 2.15], look: [1.22, 2.86, 0.56], mm: 46 },
        { t: 68, pos: [1.3, 3.45, 3.3], look: [-0.35, 3.1, -0.1], mm: 32 },
        { t: 78, pos: [1.25, 1.35, 3.05], look: [-0.35, 1.15, 0.3], mm: 34, rollDeg: 2.0 },
        { t: 92, pos: [-1.6, 1.15, 3.35], look: [-0.35, 0.88, 1.35], mm: 36 },
        { t: 120, pos: [2.5, 2.4, 5.4], look: [-0.25, 2.1, 0.2], mm: 28 },
        { t: 152, pos: [-1.1, 1.25, 2.65], look: [-0.35, 1.1, 1.2], mm: 44 },
        { t: 184, pos: [2.1, 3.8, 5.2], look: [-0.2, 2.4, 0.1], mm: 28 },
        { t: 196, pos: [1.4, 2.2, 3.3], look: [-0.1, 1.9, 0.4], mm: 36 },
        { t: 227.8, pos: [-2.8, 3.4, 6.8], look: [-0.1, 2.6, -0.1], mm: 25 },
      ],
      { limits: { minReach: 1.8, maxReach: 9.8, maxLiftDeg: 62, maxSwingDeg: 105 } },
    );

    camera.position.set(-3.0, 5.0, 7.2);
    camera.lookAt(0, 2.9, -0.2);
  }

  private drawControlScreen(top: string, bottom: string): void {
    const key = `${top}|${bottom}`;
    if (key === this.lastScreenMsg) return;
    this.lastScreenMsg = key;
    const ctx = this.screenCtx;
    ctx.fillStyle = '#140826';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#ff3ca8';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 120);
    ctx.fillStyle = '#ffd248';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(top, 18, 50);
    ctx.fillStyle = '#ff9ee6';
    ctx.font = '24px monospace';
    ctx.fillText(bottom, 18, 96);
    this.screenTex.needsUpdate = true;
  }

  onAssetsChanged(): void {
    this.bays.forEach((b) => b.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    this.butterflies.update(t, song.beatPulse);

    // ---- Keypad + LCD Display Sequence
    const selectPhase = smoothstep(43.5, 49.5, t);
    const dispensePhase = smoothstep(71.5, 81.0, t);
    const outPhase = smoothstep(82.0, 88.5, t);

    if (t < 44.5) {
      this.drawControlScreen('READY', 'INSERT $1.18');
    } else if (t < 72.5) {
      this.drawControlScreen('SLOT: B2', 'PRESS START');
    } else if (t < 82.0) {
      this.drawControlScreen('VENDING...', 'B2 DROPPING');
    } else if (t < 191.5) {
      this.drawControlScreen('ENJOY!', 'B2 DISPENSED');
    } else if (t < 199.5) {
      this.drawControlScreen('ERROR 99', 'MOTOR HUM');
    } else {
      this.drawControlScreen('READY', 'VACANCY: B2');
    }

    // Highlight B (idx 3) and 2 (idx 1) buttons during selection
    for (let i = 0; i < this.keypadMats.length; i++) {
      const isB = i === 3;
      const is2 = i === 1;
      const lit =
        (isB && t >= 45.0 && t < 82.0) ||
        (is2 && t >= 47.0 && t < 82.0) ||
        (song.surgeFactor > 0.3 && i === (song.beatIndex % 12));
      this.keypadMats[i].color.setHex(lit ? 0xff46b6 : 0x382464);
    }

    const wantB2TagActive = t >= 45.0 && t < 84.0;
    if (wantB2TagActive !== this.b2TagActive) {
      this.b2TagActive = wantB2TagActive;
      const heroBay = this.bays[HERO_INDEX];
      const nextCv = paintSlotTagCanvas('B2', '$1.18', wantB2TagActive);
      const nextTex = new THREE.CanvasTexture(nextCv);
      nextTex.colorSpace = THREE.SRGBColorSpace;
      heroBay.tagMat.map?.dispose();
      heroBay.tagMat.map = nextTex;
      heroBay.tagMat.needsUpdate = true;
    }

    // ---- Chromatic cabinet & spill light pulse
    this.cabinetGlowLight.intensity =
      4.4 + song.intensity * 1.2 + song.climaxFactor * 1.9 - song.valleyFactor * 0.4;
    this.pinkWashLight.intensity = 3.0 + song.beatPulse * 1.4 + song.climaxFactor * 1.2;
    this.violetWashLight.intensity = 2.8 + song.beatPulse * 1.1 + song.surgeFactor * 1.1;
    this.binLight.intensity = 1.9 + dispensePhase * 2.4 - outPhase * 1.0;

    // ---- Hero Dispense Path (zero clipping: slides out to front channel CHUTE_Z = +0.24, drops to bin, pushes flap, steps to floor)
    const slideOut = smoothstep(71.5, 76.4, t);
    const dropDown = smoothstep(76.2, 79.4, t);
    const stepOut = smoothstep(82.4, 88.2, t);

    const heroX = COL_XS[1];
    let heroY: number = ROW_YS[1];
    let heroZ: number = SLOT_Z;

    if (t < 76.2) {
      heroZ = THREE.MathUtils.lerp(SLOT_Z, CHUTE_Z, slideOut);
    } else if (t < 82.4) {
      heroZ = CHUTE_Z;
      const dropEase = dropDown * dropDown;
      heroY = THREE.MathUtils.lerp(ROW_YS[1], 0.16, dropEase);
    } else {
      const zMid = THREE.MathUtils.lerp(CHUTE_Z, 1.48, stepOut);
      heroZ = zMid;
      const dropFloor = smoothstep(0.45, 0.78, stepOut);
      heroY = THREE.MathUtils.lerp(0.16, 0.0, dropFloor);
    }

    const flapOpen =
      smoothstep(82.2, 84.4, t) * (1 - smoothstep(86.6, 89.2, t));
    this.flapPivot.rotation.x = -flapOpen * THREE.MathUtils.degToRad(74);

    // ---- Pose all 9 Lottys: clones stay lively and grooving/reacting in every bay
    const cloneGestures: GestureMode[] = ['nod', 'waveOff', 'point', 'count'];
    for (let i = 0; i < this.bays.length; i++) {
      const b = this.bays[i];
      if (b.isHero) {
        b.coilMesh.rotation.z =
          slideOut * Math.PI * 4.0 + song.surgeFactor * Math.sin(t * 9) * 0.4;

        b.actor.root.position.set(heroX, heroY, heroZ);
        b.shadow.position.set(heroX, heroY + 0.004, heroZ);
        b.shadow.visible = t < 76.2 || t >= 82.4;

        const isWalkingOut = stepOut > 0.04 && stepOut < 0.96;
        const lookBack =
          outPhase *
          (smoothstep(94, 106, t) * Math.sin((t - 94) * 0.55) * 42);
        const dropSurprise =
          smoothstep(76.0, 77.6, t) * (1 - smoothstep(80.5, 83.0, t));

        b.actor.setPose(
          {
            clipKind: isWalkingOut ? 'walk' : 'none',
            stripHorizontalRootMotion: isWalkingOut,
            torsoLeanDeg: dropSurprise * -14 + selectPhase * 4 * (1 - outPhase),
            headPitchDeg:
              dropSurprise * 18 +
              outPhase * (-16 * smoothstep(108, 124, t) * (1 - smoothstep(140, 152, t))),
            headYawDeg: lookBack,
            handReach: dropSurprise * 0.55,
            browExpr: dropSurprise * 0.8 + selectPhase * 0.35,
            jawDeg: dropSurprise * 9,
            breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.22,
            idleSeed: b.seed,
            idleStyle: outPhase > 0.5 ? 'alert' : 'standing',
            idleAmount: isWalkingOut || dropSurprise > 0.2 ? 0 : 1,
          },
          song.isSilence ? 0 : dt,
        );
      } else {
        b.coilMesh.rotation.z =
          song.surgeFactor * Math.sin(t * 7 + b.seed) * 0.22;

        // Distinct lively groove, glancing at neighbor bays / camera / B2 drop
        const groovePhase = t * (2.2 + (i % 3) * 0.28) + b.seed * 0.37;
        const glanceToCenter =
          (smoothstep(74, 82, t) * (1 - smoothstep(92, 102, t)) +
            smoothstep(104, 118, t) * (1 - smoothstep(155, 175, t)) * 0.55) *
          (b.col === 0 ? 24 : b.col === 2 ? -24 : 0);
        const ambientScan = Math.sin(groovePhase * 0.55) * 18;
        const lookDown = b.row < 2 && outPhase > 0.5 ? 14 * outPhase : Math.sin(groovePhase * 0.7) * 5;

        const gestureActive =
          !song.isSilence && ((Math.floor(t * 0.35 + i * 1.7) % 3) === 0);
        const gMode = gestureActive ? cloneGestures[i % cloneGestures.length] : 'none';
        const gPhase = (t * 0.65 + i * 0.29) % 1;

        b.actor.setPose(
          {
            headYawDeg: glanceToCenter + ambientScan,
            headPitchDeg: lookDown,
            torsoLeanDeg: Math.sin(groovePhase) * 4.5,
            torsoYawDeg: Math.cos(groovePhase * 0.85) * 8.5,
            gestureMode: gMode,
            gesturePhase: gPhase,
            breath: song.isSilence ? 0 : 0.28 + song.beatPulse * 0.24,
            idleSeed: b.seed,
            idleStyle: i % 2 === 0 ? 'alert' : 'standing',
            idleAmount: 1,
          },
          song.isSilence ? 0 : dt,
        );
      }
    }

    // ---- Camera: Sequence Shots & Continuous RoboticCrane One-Take
    let mm = 32;
    let rollDeg = 0;
    let upsideDownFactor = 0;

    if (cameraMode === 'one-take') {
      const state = this.crane.evaluate(t, this._camPos, this._camLook);
      this.camera.position.copy(this._camPos);
      mm = state.mm;
      rollDeg = state.rollDeg;
    } else {
      let shot = SEQ_SHOTS[SEQ_SHOTS.length - 1];
      for (const s of SEQ_SHOTS) {
        if (t >= s.t0 && t < s.t1) {
          shot = s;
          break;
        }
      }
      const rawU = clamp01((t - shot.t0) / Math.max(0.1, shot.t1 - shot.t0));
      const u = shot.crane
        ? rawU * rawU * rawU * (rawU * (rawU * 6 - 15) + 10)
        : rawU * rawU * (3 - 2 * rawU);
      this._camPos.set(
        THREE.MathUtils.lerp(shot.posA[0], shot.posB[0], u),
        THREE.MathUtils.lerp(shot.posA[1], shot.posB[1], u),
        THREE.MathUtils.lerp(shot.posA[2], shot.posB[2], u),
      );
      if (shot.crane) {
        this._camPos.y += Math.sin(rawU * Math.PI) * 0.2;
      }
      this._camLook.set(
        THREE.MathUtils.lerp(shot.lookA[0], shot.lookB[0], u),
        THREE.MathUtils.lerp(shot.lookA[1], shot.lookB[1], u),
        THREE.MathUtils.lerp(shot.lookA[2], shot.lookB[2], u),
      );
      this.camera.position.copy(this._camPos);
      mm = THREE.MathUtils.lerp(shot.mmA, shot.mmB, u);
      rollDeg = (shot.rollDeg ?? 0) * Math.sin(rawU * Math.PI);
      upsideDownFactor = (shot.upsideDownFactor ?? 0) * Math.sin(rawU * Math.PI);
    }

    applyCraneCameraOrientation(this.camera, this._camLook, rollDeg + upsideDownFactor * 180);
    if (cameraMode === 'sequence' && !song.isSilence) {
      mm = Math.min(180, mm * evaluateCrashZoomMultiplier(t, VENDING_CRASH_ZOOMS));
    }
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._camLook),
      aperture: 0.07,
      exposure: 1.06 + song.climaxFactor * 0.12,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.bays = [];
    this.keypadMats = [];
  }
}
