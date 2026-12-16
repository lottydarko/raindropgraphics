import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, CrashZoomEvent, evaluateCrashZoomMultiplier, focalMmToFovDeg } from '../engine/cinematicDirector';
import { RoboticCrane } from '../engine/craneRig';
import { ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDarkWoodPlankTextures,
  getSharedBrushedMetalTextures,
  getSharedCarpetTextures,
  getSharedCornerGrimeTexture,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addBaseboardBox,
  addChromeJewelryCables,
  addElectricalOutlet,
  addFloorCable,
  addFrostedPinkPanel,
  addHologramButterflies,
  addRealAlbumPlaques,
  createRetroMaterials,
  getSharedClapboardTextures,
  getSharedShingleTextures,
  HologramButterflySystem,
  RetroMaterialKit,
} from '../engine/roomDetails';

const DOLLHOUSE_CRASH_ZOOMS: readonly CrashZoomEvent[] = [
  { atSec: 18.0, mult: 2.1, holdSec: 1.5 },
  { atSec: 40.5, mult: 2.2, holdSec: 1.55 },
  { atSec: 86.0, mult: 2.25, holdSec: 1.6 },
  { atSec: 136.0, mult: 2.1, holdSec: 1.5 },
  { atSec: 186.0, mult: 2.15, holdSec: 1.5 },
];

/**
 * 21. THE DOLLHOUSE
 *
 * Cutaway two-story architectural dollhouse sitting on a warm wooden atelier
 * table inside a softly lit nursery room. Tiny Lottys chill across five
 * furnished rooms (including a miniature retro TV playing the real loaded
 * video). A Giant Lotty towers behind the table, lifts the hinged roof open,
 * reaches cleanly in with his measured right-hand bone, holds Tiny Hero up
 * before his own giant face at the 1:18 peak, and sets him gently back down
 * in the upper study while everyone else keeps chilling.
 */

const TABLE_Y = 0.74;
const GROUND_FLOOR_Y = TABLE_Y + 0.04; // 0.78
const UPPER_FLOOR_Y = 1.42;
const ATTIC_FLOOR_Y = 2.04;
const TINY_SCALE = 0.24;
const GIANT_SCALE = 1.65;

interface TinyResident {
  actor: ManActor;
  shadow: THREE.Mesh;
  basePos: [number, number, number];
  yaw: number;
  seed: number;
  isHero: boolean;
}

interface DollhouseShot {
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
}

const SEQ_SHOTS: DollhouseShot[] = [
  // Opening high crane: warm room, dollhouse on table, Giant Lotty towering behind
  { t0: 0, t1: 11, posA: [-2.4, 2.75, 4.1], posB: [0.3, 1.85, 3.2], lookA: [0, 1.55, -0.2], lookB: [0, 1.5, -0.15], mmA: 26, mmB: 30, crane: true },
  // Ground-floor Living Room dolly past tiny Lottys + miniature CRT TV playing actual video
  { t0: 11, t1: 23, posA: [-0.82, 1.05, 1.15], posB: [-0.12, 1.06, 0.92], lookA: [-0.42, 0.98, 0.02], lookB: [-0.38, 0.98, -0.05], mmA: 42, mmB: 54 },
  // Horizontal track into Ground-Floor Kitchen + Upper Bedroom
  { t0: 23, t1: 35, posA: [0.85, 1.12, 1.25], posB: [-0.45, 1.68, 1.28], lookA: [0.38, 0.98, -0.05], lookB: [-0.36, 1.62, -0.05], mmA: 36, mmB: 42 },
  // Low tiny-person POV looking up through the cutaway at Giant peering through back window
  { t0: 35, t1: 46, posA: [-0.35, 1.02, 0.62], posB: [0.18, 1.08, 0.74], lookA: [0.12, 1.88, -0.65], lookB: [0.12, 2.15, -0.65], mmA: 24, mmB: 28 },
  // First lift (0:46-0:55): hinged roof lifts cleanly open, warm light floods attic & upper floor
  { t0: 46, t1: 56, posA: [1.55, 2.25, 2.55], posB: [-1.15, 2.38, 2.35], lookA: [0, 1.78, -0.15], lookB: [-0.15, 1.72, -0.1], mmA: 28, mmB: 32, crane: true },
  // Giant's hand reaches into Upper Bedroom to pick up Tiny Hero
  { t0: 56, t1: 72, posA: [1.1, 1.92, 1.75], posB: [0.65, 2.12, 1.48], lookA: [-0.28, 1.66, -0.05], lookB: [0.05, 2.02, -0.25], mmA: 36, mmB: 44 },
  // 1:18 Climax: Dramatic crane sweep framing Giant Lotty's face & Tiny Hero held palm-level
  { t0: 72, t1: 84, posA: [-1.35, 2.15, 2.15], posB: [1.25, 2.55, 1.95], lookA: [0.1, 2.25, -0.45], lookB: [0.14, 2.32, -0.45], mmA: 30, mmB: 36, crane: true, rollDeg: 2.0 },
  // Tight close-up of Tiny Hero dangling calmly before Giant's giant curious gaze
  { t0: 84, t1: 93, posA: [-0.58, 2.42, 0.72], posB: [0.48, 2.38, 0.75], lookA: [0.12, 2.34, -0.48], lookB: [0.12, 2.34, -0.48], mmA: 44, mmB: 52 },
  // Giant gently sets Tiny Hero down in the Upper-Right Study
  { t0: 93, t1: 106, posA: [1.25, 1.88, 1.65], posB: [0.85, 1.72, 1.28], lookA: [0.38, 1.62, -0.05], lookB: [0.38, 1.62, -0.05], mmA: 34, mmB: 42 },
  // High wide reset showing all 5 rooms alive & roof open
  { t0: 106, t1: 126, posA: [-2.1, 2.65, 3.3], posB: [1.8, 2.45, 3.1], lookA: [0, 1.5, -0.15], lookB: [0, 1.55, -0.2], mmA: 26, mmB: 30, crane: true },
  // Valley (2:06-2:54): quiet horizontal dollhouse cruise past rooms + glowing TV
  { t0: 126, t1: 148, posA: [-0.95, 1.15, 1.35], posB: [0.75, 1.25, 1.35], lookA: [-0.35, 1.02, -0.05], lookB: [0.35, 1.12, -0.05], mmA: 34, mmB: 38 },
  { t0: 148, t1: 175, posA: [0.95, 1.72, 1.55], posB: [-1.05, 1.82, 1.65], lookA: [0.35, 1.62, -0.05], lookB: [0.05, 1.85, -0.35], mmA: 34, mmB: 30 },
  // 3:15 Surge: Giant leans close again as roof hinges gently back down
  { t0: 175, t1: 204, posA: [-1.45, 2.35, 2.45], posB: [1.15, 1.95, 2.35], lookA: [0.05, 1.82, -0.25], lookB: [0, 1.65, -0.2], mmA: 28, mmB: 34, crane: true },
  // Outro: warm slow pull-back framing full dollhouse and Giant watching calmly behind
  { t0: 204, t1: 228, posA: [0.4, 1.75, 2.45], posB: [-2.2, 2.45, 4.15], lookA: [0, 1.55, -0.2], lookB: [0, 1.52, -0.25], mmA: 32, mmB: 26, crane: true },
];

function createFallbackScreenTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 192;
  const ctx = cv.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 192);
  grad.addColorStop(0, '#10243d');
  grad.addColorStop(1, '#244e70');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 192);
  ctx.fillStyle = 'rgba(200,240,255,0.22)';
  for (let y = 0; y < 192; y += 6) ctx.fillRect(0, y, 256, 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class DollhouseSimulation implements RoomSimulation {
  public readonly id = 21;

  private camera!: THREE.PerspectiveCamera;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  private giant!: ManActor;
  private residents: TinyResident[] = [];
  private roofPivot = new THREE.Group();
  private tvScreenMat!: THREE.MeshBasicMaterial;
  private fallbackScreenTex!: THREE.CanvasTexture;

  private roomKeyLight!: THREE.DirectionalLight;
  private houseWarmLight!: THREE.PointLight;
  private tvGlowLight!: THREE.PointLight;

  private crane!: RoboticCrane;
  private retroKit!: RetroMaterialKit;
  private butterflies!: HologramButterflySystem;
  private _camPos = new THREE.Vector3();
  private _camLook = new THREE.Vector3();
  private _handPos = new THREE.Vector3();

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x060709);
    scene.fog = new THREE.FogExp2(0x060709, 0.04);

    const hemi = new THREE.HemisphereLight(0xb2c0d2, 0x101014, 1.0);
    scene.add(hemi);

    this.roomKeyLight = new THREE.DirectionalLight(0xeef2f6, 1.55);
    this.roomKeyLight.position.set(3.4, 5.4, 4.2);
    this.roomKeyLight.castShadow = true;
    this.roomKeyLight.shadow.mapSize.set(1024, 1024);
    this.roomKeyLight.shadow.bias = -0.0005;
    scene.add(this.roomKeyLight);

    const rim = new THREE.DirectionalLight(0x8b0a14, 0.85);
    rim.position.set(-4.2, 3.6, -2.5);
    scene.add(rim);

    this.houseWarmLight = new THREE.PointLight(0xd8882a, 2.35, 4.8, 1.4);
    this.houseWarmLight.position.set(0, 1.95, 0.45);
    scene.add(this.houseWarmLight);

    this.tvGlowLight = new THREE.PointLight(0x52e0ff, 0.95, 1.4, 1.6);
    this.tvGlowLight.position.set(-0.48, 0.96, 0.02);
    scene.add(this.tvGlowLight);

    const D = this.disposables;
    this.retroKit = createRetroMaterials(this.maxAniso);
    D.push(this.retroKit);
    const mat = (color: number, roughness = 0.7, metalness = 0.08, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
      D.push(m);
      return m;
    };

    const shadowTex = createContactShadowTexture();
    const woodTex = createDarkWoodPlankTextures(this.maxAniso, 6, 6);
    D.push(shadowTex, woodTex.map, woodTex.bumpMap);
    const brushedSet = getSharedBrushedMetalTextures(this.maxAniso);
    const carpetSet = getSharedCarpetTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();
    void carpetSet;

    // ---- Japanese Retrofuturist Atelier Nursery Room (Iridescent Oil Floor + Royal Navy Walls + Velvet Rug)
    const floorGeo = new THREE.PlaneGeometry(16, 14);
    const floorMat = this.retroKit.oilSlickFloorMat;
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    D.push(floorGeo);

    // Deep purple velvet nursery area rug under atelier table
    const roomRug = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.016, 3.0), this.retroKit.purpleVelvetMat);
    roomRug.position.set(0, 0.008, 0.05);
    roomRug.receiveShadow = true;
    scene.add(roomRug);
    D.push(roomRug.geometry);

    const roomWallMat = this.retroKit.navyWallMat;
    const wainscotMat = this.retroKit.navyLeatherMat;
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(16, 6.8), roomWallMat);
    backWall.position.set(0, 3.4, -3.4);
    backWall.receiveShadow = true;
    scene.add(backWall);
    const backWain = new THREE.Mesh(new THREE.BoxGeometry(16, 1.15, 0.06), wainscotMat);
    backWain.position.set(0, 0.575, -3.37);
    scene.add(backWain);
    D.push(backWall.geometry, backWain.geometry);

    [-5.5, 5.5].forEach((wx) => {
      const sw = new THREE.Mesh(new THREE.PlaneGeometry(14, 6.8), roomWallMat);
      sw.position.set(wx, 3.4, 1.5);
      sw.rotation.y = wx < 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(sw);
      const swWain = new THREE.Mesh(new THREE.BoxGeometry(14, 1.15, 0.06), wainscotMat);
      swWain.position.set(wx < 0 ? wx + 0.03 : wx - 0.03, 0.575, 1.5);
      swWain.rotation.y = wx < 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(swWain);
      D.push(sw.geometry, swWain.geometry);
    });
    const nurseryCeil = new THREE.Mesh(new THREE.PlaneGeometry(16, 14), mat(0x0c0d10, 0.88, 0.14));
    nurseryCeil.rotation.x = Math.PI / 2;
    nurseryCeil.position.set(0, 5.2, 1.5);
    scene.add(nurseryCeil);
    D.push(nurseryCeil.geometry);

    // Real album plaques, frosted pink panels, chrome jewelry cables & hologram butterflies in the nursery room
    addRealAlbumPlaques(
      scene,
      [
        { x: -2.2, y: 2.25, z: -3.35, ry: 0, size: 0.78 },
        { x: 2.4, y: 2.2, z: -3.35, ry: 0, size: 0.78 },
      ],
      assets,
      this.retroKit,
    );
    addFrostedPinkPanel(scene, this.retroKit, -3.85, 2.35, -3.33, 0, 1.1, 1.85);
    addFrostedPinkPanel(scene, this.retroKit, 3.95, 2.35, -3.33, 0, 1.1, 1.85);
    addChromeJewelryCables(
      scene,
      [
        new THREE.Vector3(-3.8, 3.45, -3.28),
        new THREE.Vector3(-1.4, 2.9, -3.15),
        new THREE.Vector3(0, 3.3, -3.22),
        new THREE.Vector3(1.4, 2.9, -3.15),
        new THREE.Vector3(3.8, 3.45, -3.28),
      ],
      0.015,
      this.retroKit.chromeMat,
      this.retroKit.brushedGoldMat,
    );
    this.butterflies = addHologramButterflies(scene, 14, [0, 1.85, 0.0], [2.2, 0.9, 1.6], 2121);

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const backGrime = new THREE.Mesh(new THREE.PlaneGeometry(12, 0.65), grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.004, -3.08);
    scene.add(backGrime);
    D.push(grimeMat, backGrime.geometry);

    // Architectural dressing: nursery baseboards, wall outlets, upper HVAC vent, and floor power cable
    addBaseboardBox(scene, 16, 0.12, 0.08, 0, 0.06, -3.34, 0, 0x1b1410, D);
    addBaseboardBox(scene, 14, 0.12, 0.08, -5.45, 0.06, 1.5, Math.PI / 2, 0x1b1410, D);
    addBaseboardBox(scene, 14, 0.12, 0.08, 5.45, 0.06, 1.5, -Math.PI / 2, 0x1b1410, D);
    addElectricalOutlet(scene, -1.9, 0.34, -3.33, 0);
    addElectricalOutlet(scene, 2.2, 0.34, -3.33, 0);
    addAirVent(scene, 3.1, 3.65, -3.37, 0, 1.25);
    addFloorCable(
      scene,
      [
        [-0.62, 0.012, -0.05],
        [-0.95, 0.012, -0.85],
        [-1.45, 0.012, -2.1],
        [-1.9, 0.012, -3.31],
        [-1.9, 0.32, -3.32],
      ],
      0.01,
      D,
    );

    // Wooden Atelier Table (y = 0 .. 0.74) with rich oak grain + grounded leg contact shadows
    const tableOak = mat(0x765139, 0.44, 0.08, {
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.01,
    });
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.07, 1.24), tableOak);
    tableTop.position.set(0, TABLE_Y - 0.035, 0);
    tableTop.receiveShadow = true;
    tableTop.castShadow = true;
    scene.add(tableTop);
    const legGeo = new THREE.BoxGeometry(0.09, TABLE_Y - 0.07, 0.09);
    const legShGeo = new THREE.PlaneGeometry(0.32, 0.32);
    const legShMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    });
    for (const [lx, lz] of [[-0.96, -0.48], [0.96, -0.48], [-0.96, 0.48], [0.96, 0.48]]) {
      const leg = new THREE.Mesh(legGeo, tableOak);
      leg.position.set(lx, (TABLE_Y - 0.07) * 0.5, lz);
      leg.castShadow = true;
      scene.add(leg);
      const lsh = new THREE.Mesh(legShGeo, legShMat);
      lsh.rotation.x = -Math.PI / 2;
      lsh.position.set(lx, 0.018, lz);
      scene.add(lsh);
    }
    const houseTableSh = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.92), legShMat);
    houseTableSh.rotation.x = -Math.PI / 2;
    houseTableSh.position.set(0, TABLE_Y + 0.002, -0.03);
    scene.add(houseTableSh);
    D.push(tableTop.geometry, legGeo, legShGeo, legShMat, houseTableSh.geometry);

    const clapboardSet = getSharedClapboardTextures(this.maxAniso);
    const shingleSet = getSharedShingleTextures(this.maxAniso);

    // ---- Cutaway Japanese Retrofuturist Dollhouse (width 1.56, depth 0.62, open +Z)
    const creamPaint = this.retroKit.frostedPinkGlassMat;
    const sidingPaint = mat(0x281e20, 0.55, 0.25, {
      map: clapboardSet.map,
      bumpMap: clapboardSet.bumpMap,
      bumpScale: 0.012,
      roughnessMap: clapboardSet.roughnessMap,
    });
    const sageWall = this.retroKit.greenCorduroyMat;
    const butterWall = this.retroKit.navyLeatherMat;
    const slateTrim = this.retroKit.chromeMat;
    const oakTrim = this.retroKit.brushedGoldMat;
    const roofShingle = mat(0x181a20, 0.65, 0.22, {
      map: shingleSet.map,
      bumpMap: shingleSet.bumpMap,
      bumpScale: 0.018,
      roughnessMap: shingleSet.roughnessMap,
    });

    const house = new THREE.Group();
    scene.add(house);

    // Base plinth + Ground floor deck (y = TABLE_Y .. TABLE_Y + 0.04)
    const baseDeck = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.04, 0.66), oakTrim);
    baseDeck.position.set(0, TABLE_Y + 0.02, -0.03);
    baseDeck.receiveShadow = true;
    baseDeck.castShadow = true;
    house.add(baseDeck);

    // Upper floor & Attic floor slabs
    const midSlab = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.04, 0.62), oakTrim);
    midSlab.position.set(0, UPPER_FLOOR_Y - 0.02, -0.03);
    midSlab.receiveShadow = true;
    midSlab.castShadow = true;
    house.add(midSlab);

    const atticSlab = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.04, 0.62), oakTrim);
    atticSlab.position.set(0, ATTIC_FLOOR_Y - 0.02, -0.03);
    atticSlab.receiveShadow = true;
    house.add(atticSlab);

    // Outer left & right gable walls + center divider partitions
    const sideWallGeo = new THREE.BoxGeometry(0.035, 1.26, 0.62);
    [-0.765, 0.765].forEach((x) => {
      const sw = new THREE.Mesh(sideWallGeo, sidingPaint);
      sw.position.set(x, GROUND_FLOOR_Y + 0.63, -0.03);
      sw.castShadow = true;
      sw.receiveShadow = true;
      house.add(sw);
    });
    const centerDivGeo = new THREE.BoxGeometry(0.03, 0.60, 0.60);
    [GROUND_FLOOR_Y + 0.30, UPPER_FLOOR_Y + 0.30].forEach((cy) => {
      const div = new THREE.Mesh(centerDivGeo, creamPaint);
      div.position.set(0, cy, -0.03);
      div.receiveShadow = true;
      house.add(div);
    });

    // Back wall (-Z = -0.34) with 4 open framed windows so Giant Lotty is clearly visible peering through!
    const backPillarGeo = new THREE.BoxGeometry(0.22, 1.26, 0.035);
    [-0.67, 0.0, 0.67].forEach((x) => {
      const p = new THREE.Mesh(backPillarGeo, sageWall);
      p.position.set(x, GROUND_FLOOR_Y + 0.63, -0.33);
      house.add(p);
    });
    const backRailGeo = new THREE.BoxGeometry(1.56, 0.16, 0.035);
    [GROUND_FLOOR_Y + 0.08, GROUND_FLOOR_Y + 0.56, UPPER_FLOOR_Y + 0.08, ATTIC_FLOOR_Y - 0.08].forEach((ry) => {
      const r = new THREE.Mesh(backRailGeo, butterWall);
      r.position.set(0, ry, -0.33);
      house.add(r);
    });

    // Hinged Pitched Shingle Roof pivoted on left eave (-0.78, ATTIC_FLOOR_Y, -0.03) so it opens up cleanly at 1:18!
    this.roofPivot.position.set(-0.78, ATTIC_FLOOR_Y, -0.03);
    const roofSlopeGeo = new THREE.BoxGeometry(1.65, 0.04, 0.72);
    const roofFront = new THREE.Mesh(roofSlopeGeo, roofShingle);
    roofFront.position.set(0.78, 0.25, 0.18);
    roofFront.rotation.x = 0.56;
    const roofBack = new THREE.Mesh(roofSlopeGeo, roofShingle);
    roofBack.position.set(0.78, 0.25, -0.18);
    roofBack.rotation.x = -0.56;
    const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.06, 0.08), slateTrim);
    ridgeCap.position.set(0.78, 0.45, 0);
    this.roofPivot.add(roofFront, roofBack, ridgeCap);
    house.add(this.roofPivot);

    // ---- Miniature Room Furnishings + Working Retro CRT Television
    // 1. Living Room (Bottom-Left): green corduroy sofa, purple velvet rug, brushed gold coffee table
    const rug = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.008, 0.36), this.retroKit.purpleVelvetMat);
    rug.position.set(-0.38, GROUND_FLOOR_Y + 0.004, -0.02);
    house.add(rug);

    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.14), this.retroKit.greenCorduroyMat);
    sofaBase.position.set(-0.22, GROUND_FLOOR_Y + 0.04, -0.18);
    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.04), this.retroKit.greenCorduroyMat);
    sofaBack.position.set(-0.22, GROUND_FLOOR_Y + 0.11, -0.23);
    const coffeeTbl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.1), oakTrim);
    coffeeTbl.position.set(-0.22, GROUND_FLOOR_Y + 0.025, -0.01);
    house.add(sofaBase, sofaBack, coffeeTbl);
    D.push(coffeeTbl.geometry);

    // Retro CRT Television on mini stand facing into Living Room (+X / +Z slightly)
    const tvStand = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.14), oakTrim);
    tvStand.position.set(-0.62, GROUND_FLOOR_Y + 0.06, 0.02);
    const tvShell = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.16, 0.16), slateTrim);
    tvShell.position.set(-0.62, GROUND_FLOOR_Y + 0.20, 0.02);
    this.fallbackScreenTex = createFallbackScreenTex();
    this.tvScreenMat = new THREE.MeshBasicMaterial({
      map: assets.videoTexture ?? this.fallbackScreenTex,
    });
    const tvScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.095), this.tvScreenMat);
    tvScreen.position.set(-0.543, GROUND_FLOOR_Y + 0.205, 0.02);
    tvScreen.rotation.y = Math.PI / 2;
    const tvBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(0.45, 0.4),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        color: 0xa80b18,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    tvBounce.rotation.x = -Math.PI / 2;
    tvBounce.position.set(-0.42, GROUND_FLOOR_Y + 0.01, 0.02);
    house.add(tvStand, tvShell, tvScreen, tvBounce);
    D.push(tvBounce.geometry, tvBounce.material);

    // 2. Kitchen (Bottom-Right): purple velvet/gold island counter, chrome fridge
    const island = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.14), this.retroKit.purpleVelvetMat);
    island.position.set(0.32, GROUND_FLOOR_Y + 0.08, -0.02);
    const fridge = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.36, 0.16),
      this.retroKit.chromeMat,
    );
    fridge.position.set(0.62, GROUND_FLOOR_Y + 0.18, -0.18);
    house.add(island, fridge);

    // 3. Bedroom (Top-Left): mini gold bed + navy leather quilt + frosted pink pillow
    const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.22), oakTrim);
    bedFrame.position.set(-0.52, UPPER_FLOOR_Y + 0.045, -0.14);
    const quilt = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.18), this.retroKit.navyLeatherMat);
    quilt.position.set(-0.52, UPPER_FLOOR_Y + 0.10, -0.13);
    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.12), creamPaint);
    pillow.position.set(-0.61, UPPER_FLOOR_Y + 0.115, -0.14);
    house.add(bedFrame, quilt, pillow);
    D.push(pillow.geometry);

    // 4. Study (Top-Right): desk + glowing green banker lamp + desk glow pool
    const desk = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.14), oakTrim);
    desk.position.set(0.54, UPPER_FLOOR_Y + 0.07, -0.16);
    const shadeMat = new THREE.MeshBasicMaterial({ color: 0x6ce89c });
    const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.035, 12), shadeMat);
    lampShade.position.set(0.60, UPPER_FLOOR_Y + 0.19, -0.16);
    const studyGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.22),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        color: 0x7effb0,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    studyGlow.rotation.x = -Math.PI / 2;
    studyGlow.position.set(0.56, UPPER_FLOOR_Y + 0.142, -0.16);
    house.add(desk, lampShade, studyGlow);
    D.push(studyGlow.geometry, studyGlow.material);

    D.push(
      baseDeck.geometry,
      midSlab.geometry,
      atticSlab.geometry,
      sideWallGeo,
      centerDivGeo,
      backPillarGeo,
      backRailGeo,
      roofSlopeGeo,
      ridgeCap.geometry,
      rug.geometry,
      sofaBase.geometry,
      sofaBack.geometry,
      tvStand.geometry,
      tvShell.geometry,
      this.fallbackScreenTex,
      this.tvScreenMat,
      tvScreen.geometry,
      island.geometry,
      fridge.geometry,
      bedFrame.geometry,
      quilt.geometry,
      desk.geometry,
      shadeMat,
      lampShade.geometry,
    );

    // ---- Giant Lotty standing behind the dollhouse table (full tier)
    this.giant = new ManActor(assets, this.maxAniso, {
      usePerfTier: false,
      cloneMaterials: true,
      lotty: true,
      modelSlot: 'lotty',
    });
    this.giant.root.scale.setScalar(GIANT_SCALE);
    this.giant.root.position.set(0.12, 0.0, -0.78);
    scene.add(this.giant.root);

    const giantSh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 1.2),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    giantSh.rotation.x = -Math.PI / 2;
    giantSh.position.set(0.12, 0.006, -0.78);
    scene.add(giantSh);
    D.push(giantSh.geometry, giantSh.material);

    // ---- 7 Tiny Lottys inside the dollhouse rooms (Hero full tier, others perf tier)
    const tinySpec: { pos: [number, number, number]; yaw: number; seed: number; isHero: boolean }[] = [
      { pos: [-0.28, UPPER_FLOOR_Y, -0.02], yaw: 0.2, seed: 2100, isHero: true }, // Hero in Upper Bedroom
      { pos: [-0.34, GROUND_FLOOR_Y, 0.05], yaw: -1.15, seed: 2101, isHero: false }, // Living Room watching TV
      { pos: [-0.15, GROUND_FLOOR_Y, 0.01], yaw: -1.35, seed: 2102, isHero: false }, // Living Room watching TV
      { pos: [0.22, GROUND_FLOOR_Y, 0.06], yaw: 0.35, seed: 2103, isHero: false }, // Kitchen left
      { pos: [0.48, GROUND_FLOOR_Y, -0.04], yaw: -0.45, seed: 2104, isHero: false }, // Kitchen right
      { pos: [0.24, UPPER_FLOOR_Y, 0.04], yaw: -0.25, seed: 2105, isHero: false }, // Study guest
      { pos: [0.02, ATTIC_FLOOR_Y, 0.02], yaw: 0.05, seed: 2106, isHero: false }, // Attic nook
    ];

    const tinyShGeo = new THREE.PlaneGeometry(0.18, 0.16);
    const tinyShMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    D.push(tinyShGeo, tinyShMat);

    for (const ts of tinySpec) {
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: !ts.isHero,
        cloneMaterials: ts.isHero,
        lotty: true,
        modelSlot: 'lotty',
      });
      actor.root.scale.setScalar(TINY_SCALE);
      actor.root.position.set(ts.pos[0], ts.pos[1], ts.pos[2]);
      actor.root.rotation.y = ts.yaw;
      scene.add(actor.root);

      const sh = new THREE.Mesh(tinyShGeo, tinyShMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.set(ts.pos[0], ts.pos[1] + 0.004, ts.pos[2]);
      scene.add(sh);

      this.residents.push({
        actor,
        shadow: sh,
        basePos: ts.pos,
        yaw: ts.yaw,
        seed: ts.seed,
        isHero: ts.isHero,
      });
    }

    // ---- One-Take Continuous RoboticCrane
    this.crane = new RoboticCrane(
      [0, 0.55, 5.2],
      [
        { t: 0, pos: [-2.2, 2.75, 4.1], look: [0, 1.55, -0.2], mm: 26 },
        { t: 18, pos: [-0.45, 1.08, 1.18], look: [-0.42, 0.98, 0.0], mm: 42 },
        { t: 38, pos: [0.2, 1.15, 1.05], look: [0.12, 1.95, -0.6], mm: 26 },
        { t: 54, pos: [1.4, 2.3, 2.45], look: [-0.1, 1.75, -0.1], mm: 30 },
        { t: 78, pos: [-1.25, 2.35, 2.05], look: [0.12, 2.32, -0.45], mm: 34, rollDeg: 1.8 },
        { t: 98, pos: [1.05, 1.78, 1.45], look: [0.38, 1.62, -0.05], mm: 38 },
        { t: 132, pos: [-0.85, 1.25, 1.55], look: [-0.35, 1.05, -0.05], mm: 34 },
        { t: 162, pos: [1.1, 1.95, 2.1], look: [0, 1.6, -0.2], mm: 30 },
        { t: 195, pos: [-1.3, 2.2, 2.3], look: [0.05, 1.75, -0.2], mm: 28 },
        { t: 227.8, pos: [-2.1, 2.45, 4.1], look: [0, 1.52, -0.25], mm: 26 },
      ],
      { limits: { minReach: 1.4, maxReach: 7.5, maxLiftDeg: 58, maxSwingDeg: 105 } },
    );

    camera.position.set(-2.2, 2.7, 4.0);
    camera.lookAt(0, 1.55, -0.2);
  }

  onAssetsChanged(assets: AssetStore): void {
    this.giant.rebuildVisual(this.maxAniso);
    this.residents.forEach((r) => r.actor.rebuildVisual(this.maxAniso));
    const tex = assets.videoTexture ?? this.fallbackScreenTex;
    if (this.tvScreenMat.map !== tex) {
      this.tvScreenMat.map = tex;
      this.tvScreenMat.needsUpdate = true;
    }
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // Bind live video texture cleanly to tiny CRT TV
    const liveTex = assets.videoTexture ?? this.fallbackScreenTex;
    if (this.tvScreenMat.map !== liveTex) {
      this.tvScreenMat.map = liveTex;
      this.tvScreenMat.needsUpdate = true;
    }
    this.tvGlowLight.intensity = 0.75 + song.beatPulse * 0.35 + song.climaxFactor * 0.45;
    this.houseWarmLight.intensity = 2.1 + song.intensity * 0.5;
    this.butterflies.update(t, song.beatPulse);

    // ---- Hinged Roof Lid opens cleanly (46s..54s), stays open for lift, closes gently after 188s
    const roofOpen =
      smoothstep(45.5, 53.5, t) * (1 - smoothstep(188.0, 200.0, t));
    this.roofPivot.rotation.z = roofOpen * THREE.MathUtils.degToRad(68);

    // ---- Giant Lotty Pose & Bone-Tracked Hand Lift
    const reachIn = smoothstep(54.0, 62.5, t);
    const liftUp = smoothstep(63.0, 72.5, t);
    const holdHigh = 1 - smoothstep(88.0, 96.5, t);
    const carryBlend = reachIn * holdHigh;

    // Giant leans over table to reach bedroom (-0.28, 1.42, -0.02), then straightens slightly to examine Tiny Hero at face height (~2.35m)
    const leanForReach =
      (smoothstep(34.0, 56.0, t) * 20 - liftUp * 10 * holdHigh) *
      (1 - smoothstep(104.0, 125.0, t)) +
      smoothstep(130.0, 185.0, t) * 14 * (1 - smoothstep(200.0, 220.0, t));
    const handReachAmt =
      reachIn * (1 - smoothstep(94.0, 102.0, t)) * (0.78 - liftUp * 0.14 * holdHigh);

    this.giant.setPose(
      {
        torsoLeanDeg: Math.max(0, leanForReach),
        torsoYawDeg: liftUp * holdHigh * -8 + smoothstep(88, 96, t) * (1 - smoothstep(98, 106, t)) * -18,
        headPitchDeg: 18 + smoothstep(64, 78, t) * holdHigh * 8,
        headYawDeg: Math.sin(t * 0.32) * 8 * (1 - carryBlend) + holdHigh * liftUp * -6,
        handReach: handReachAmt,
        armHangFactor: handReachAmt * 0.18,
        browExpr: carryBlend * 0.45 + song.climaxFactor * 0.3,
        breath: song.isSilence ? 0 : 0.22 + song.beatPulse * 0.14,
        idleSeed: 2199,
        idleStyle: 'settled',
        idleAmount: handReachAmt > 0.08 ? 0 : 1,
      },
      song.isSilence ? 0 : dt,
    );

    // Measure Giant's right hand bone AFTER posing so Tiny Hero locks directly into his grip
    this.giant.root.updateMatrixWorld(true);
    const measuredHand = this.giant.getBoneWorldPosition('hand_r', this._handPos);
    const handWorld =
      measuredHand ??
      this._handPos.set(
        THREE.MathUtils.lerp(-0.28, 0.14, liftUp * holdHigh),
        THREE.MathUtils.lerp(1.66, 2.38, liftUp * holdHigh),
        THREE.MathUtils.lerp(-0.02, -0.34, liftUp * holdHigh),
      );

    // ---- Pose all 7 Tiny Lottys
    const heroSettledStudy = smoothstep(92.0, 99.0, t);
    const heroStart: [number, number, number] = [-0.28, UPPER_FLOOR_Y, -0.02];
    const heroStudy: [number, number, number] = [0.40, UPPER_FLOOR_Y, -0.02];

    for (const res of this.residents) {
      if (res.isHero) {
        const pickU = smoothstep(61.0, 64.5, t) * (1 - smoothstep(91.5, 97.5, t));
        // Hold Tiny Hero just beneath Giant's measured palm so his chest/shoulders meet hand_r cleanly
        const holdX = handWorld.x;
        const holdY = Math.max(UPPER_FLOOR_Y, handWorld.y - 0.26);
        const holdZ = handWorld.z + 0.04;

        const baseDestX = THREE.MathUtils.lerp(heroStart[0], heroStudy[0], heroSettledStudy);
        const baseDestY = THREE.MathUtils.lerp(heroStart[1], heroStudy[1], heroSettledStudy);
        const baseDestZ = THREE.MathUtils.lerp(heroStart[2], heroStudy[2], heroSettledStudy);

        const px = THREE.MathUtils.lerp(baseDestX, holdX, pickU);
        const py = THREE.MathUtils.lerp(baseDestY, holdY, pickU);
        const pz = THREE.MathUtils.lerp(baseDestZ, holdZ, pickU);

        res.actor.root.position.set(px, py, pz);
        res.actor.root.rotation.y =
          res.yaw + pickU * Math.sin(t * 1.4) * 0.35;
        res.shadow.position.set(px, py + 0.004, pz);
        res.shadow.visible = pickU < 0.08;

        res.actor.setPose(
          {
            headPitchDeg: pickU * -18,
            headYawDeg: pickU * Math.sin(t * 2.2) * 28,
            handReach: pickU * 0.45,
            browExpr: pickU * 0.65,
            jawDeg: pickU * song.peakWindowFactor * 6,
            breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.2,
            idleSeed: res.seed,
            idleStyle: 'standing',
            idleAmount: pickU > 0.1 ? 0 : 1,
          },
          song.isSilence ? 0 : dt,
        );
      } else {
        // Other 6 tiny Lottys chill in their rooms cleanly
        res.actor.setPose(
          {
            breath: song.isSilence ? 0 : 0.2 + song.beatPulse * 0.16,
            idleSeed: res.seed,
            idleStyle: 'settled',
            idleAmount: 1,
          },
          song.isSilence ? 0 : dt,
        );
      }
    }

    // ---- Camera: Sequence Shots & Continuous RoboticCrane One-Take
    let mm = 32;
    let rollDeg = 0;

    if (cameraMode === 'one-take') {
      const state = this.crane.evaluate(t, this._camPos, this._camLook);
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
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
        this._camPos.y += Math.sin(rawU * Math.PI) * 0.15;
      }
      this._camLook.set(
        THREE.MathUtils.lerp(shot.lookA[0], shot.lookB[0], u),
        THREE.MathUtils.lerp(shot.lookA[1], shot.lookB[1], u),
        THREE.MathUtils.lerp(shot.lookA[2], shot.lookB[2], u),
      );
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
      mm = THREE.MathUtils.lerp(shot.mmA, shot.mmB, u);
      rollDeg = (shot.rollDeg ?? 0) * Math.sin(rawU * Math.PI);
    }

    this.camera.rotation.z += THREE.MathUtils.degToRad(rollDeg);
    if (cameraMode === 'sequence' && !song.isSilence) {
      mm = Math.min(180, mm * evaluateCrashZoomMultiplier(t, DOLLHOUSE_CRASH_ZOOMS));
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
      exposure: 1.08 + song.climaxFactor * 0.1,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.residents = [];
  }
}
