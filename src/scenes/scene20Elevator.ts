import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, CrashZoomEvent, evaluateCrashZoomMultiplier, focalMmToFovDeg } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedScuffedTileTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addElectricalOutlet,
} from '../engine/roomDetails';

const ELEVATOR_CRASH_ZOOMS: readonly CrashZoomEvent[] = [
  { atSec: 19.5, mult: 2.15, holdSec: 1.5 },
  { atSec: 46.5, mult: 2.25, holdSec: 1.55 },
  { atSec: 76.5, mult: 2.3, holdSec: 1.6 },
  { atSec: 118.0, mult: 2.2, holdSec: 1.65 },
  { atSec: 178.0, mult: 2.15, holdSec: 1.5 },
];

/**
 * 20. THE ELEVATOR
 *
 * Brushed stainless-steel and warm bronze elevator cab ascending through
 * lobby floors. Starts with 2 Lottys inside; at rhythmic floor stops between
 * 0:08 and 1:14 the sliding doors open onto a lit corridor and additional
 * Lottys calmly step in, turn to face the doors, and pack into a clean
 * 3x4 grid until 12 Lottys stand shoulder-to-shoulder at the 1:18 peak (18F)
 * with deadpan stares and awkward micro-glances.
 */

const CAB_W = 2.56;
const CAB_D = 2.52;
const CAB_H = 2.74;
const DOOR_Z = 1.24;

interface OccupantSpec {
  id: number;
  seed: number;
  /** Initial slot before crowd shifts (or corridor wait if boardStart > 0). */
  earlyPos: [number, number];
  /** Final packed 12-person grid slot [x, z]. */
  finalPos: [number, number];
  boardStart: number; // < 0 means already inside at t=0
  boardEnd: number;
  corridorX: number;
  yawJitter: number;
}

// 12 non-overlapping slots in 3 rows x 4 cols (spacing >= 0.56m X, 0.60m Z)
const OCCUPANTS: OccupantSpec[] = [
  // Already inside at t = 0
  { id: 0, seed: 2001, earlyPos: [-0.22, 0.25], finalPos: [-0.28, 0.40], boardStart: -1, boardEnd: -1, corridorX: 0, yawJitter: -0.04 }, // Hero (full tier)
  { id: 1, seed: 2009, earlyPos: [0.55, -0.62], finalPos: [0.84, -0.82], boardStart: -1, boardEnd: -1, corridorX: 0, yawJitter: 0.06 },
  // Floor 1 stop (8s..14s): door open 7.5..14.8
  { id: 2, seed: 2017, earlyPos: [-0.72, -0.68], finalPos: [-0.84, -0.82], boardStart: 8.4, boardEnd: 13.6, corridorX: -0.35, yawJitter: 0.05 },
  // Floor 3 stop (16s..22s): door open 15.6..22.8
  { id: 3, seed: 2029, earlyPos: [0.22, -0.68], finalPos: [0.28, -0.82], boardStart: 16.4, boardEnd: 21.6, corridorX: 0.28, yawJitter: -0.06 },
  // Floor 5 stop (24s..30s): door open 23.6..30.8
  { id: 4, seed: 2037, earlyPos: [-0.30, -0.68], finalPos: [-0.28, -0.82], boardStart: 24.4, boardEnd: 29.6, corridorX: -0.15, yawJitter: 0.03 },
  // Floor 7 stop (33s..39s): door open 32.5..39.8
  { id: 5, seed: 2045, earlyPos: [-0.80, -0.18], finalPos: [-0.84, -0.22], boardStart: 33.4, boardEnd: 38.6, corridorX: -0.4, yawJitter: 0.08 },
  // Floor 9 stop (42s..48s): door open 41.5..48.8
  { id: 6, seed: 2053, earlyPos: [0.78, -0.18], finalPos: [0.84, -0.22], boardStart: 42.4, boardEnd: 47.6, corridorX: 0.38, yawJitter: -0.07 },
  // Floor 11 stop (50s..56s): door open 49.5..56.8
  { id: 7, seed: 2061, earlyPos: [-0.26, -0.20], finalPos: [-0.28, -0.22], boardStart: 50.4, boardEnd: 55.6, corridorX: -0.1, yawJitter: 0.04 },
  { id: 8, seed: 2073, earlyPos: [0.30, -0.20], finalPos: [0.28, -0.22], boardStart: 51.0, boardEnd: 56.2, corridorX: 0.3, yawJitter: -0.05 },
  // Floor 14 stop (59s..65s): door open 58.5..65.8
  { id: 9, seed: 2081, earlyPos: [-0.82, 0.36], finalPos: [-0.84, 0.40], boardStart: 59.4, boardEnd: 64.5, corridorX: -0.38, yawJitter: 0.09 },
  // Floor 16 stop (67s..73.5s): door open 66.5..74.2
  { id: 10, seed: 2089, earlyPos: [0.28, 0.38], finalPos: [0.28, 0.40], boardStart: 67.3, boardEnd: 72.2, corridorX: 0.12, yawJitter: -0.04 },
  { id: 11, seed: 2097, earlyPos: [0.82, 0.40], finalPos: [0.84, 0.40], boardStart: 68.0, boardEnd: 73.2, corridorX: 0.45, yawJitter: -0.08 },
];

const DOOR_WINDOWS: readonly [number, number][] = [
  [7.4, 14.8],
  [15.4, 22.8],
  [23.4, 30.8],
  [32.4, 39.8],
  [41.4, 48.8],
  [49.4, 57.0],
  [58.4, 65.8],
  [66.4, 74.4],
  [210.0, 228.0],
];

interface ElevatorActor {
  spec: OccupantSpec;
  actor: ManActor;
  shadow: THREE.Mesh;
}

interface ElevatorShot {
  t0: number;
  t1: number;
  posA: [number, number, number];
  posB: [number, number, number];
  lookA: [number, number, number];
  lookB: [number, number, number];
  mmA: number;
  mmB: number;
}

// Sequence coverage strictly inside cab bounds when doors are shut, stepping out into corridor only during open-door windows!
const SEQ_SHOTS: ElevatorShot[] = [
  // Opening interior corner CCTV angle: only 2 Lottys riding peacefully
  { t0: 0, t1: 7.4, posA: [-1.06, 2.38, 1.08], posB: [-0.88, 2.32, 1.06], lookA: [0.05, 1.32, -0.25], lookB: [-0.08, 1.38, 0.1], mmA: 21, mmB: 24 },
  // Floor 1 stop (doors open 7.4..14.8): corridor angle looking in as #3 boards
  { t0: 7.4, t1: 14.8, posA: [0.65, 1.58, 3.65], posB: [-0.45, 1.54, 3.25], lookA: [0, 1.35, 0.4], lookB: [-0.1, 1.35, -0.2], mmA: 34, mmB: 38 },
  // Corridor wide -> floor 3 boarding
  { t0: 14.8, t1: 23.0, posA: [-1.02, 1.55, 1.08], posB: [0.55, 1.58, 3.3], lookA: [0.1, 1.38, -0.4], lookB: [0, 1.35, 0.2], mmA: 22, mmB: 32 },
  // Interior close-up of Hero as cab fills behind him
  { t0: 23.0, t1: 32.4, posA: [0.92, 1.68, 1.06], posB: [0.55, 1.62, 1.08], lookA: [-0.22, 1.55, 0.2], lookB: [-0.22, 1.56, 0.25], mmA: 32, mmB: 45 },
  // Floor 7 stop (open 32.4..39.8): corridor low wide showing half-full cab
  { t0: 32.4, t1: 40.0, posA: [-0.75, 1.15, 3.8], posB: [0.65, 1.38, 3.4], lookA: [0, 1.32, 0.1], lookB: [0, 1.35, 0], mmA: 28, mmB: 34 },
  // Upper-right interior CCTV angle as floors 9 & 11 board
  { t0: 40.0, t1: 50.0, posA: [1.08, 2.42, 1.08], posB: [-1.06, 2.42, 1.08], lookA: [0, 1.25, -0.2], lookB: [0, 1.28, -0.15], mmA: 20, mmB: 21 },
  // Eye-level lateral pan inside cab scanning the growing crowd
  { t0: 50.0, t1: 58.4, posA: [-1.05, 1.58, 1.08], posB: [1.02, 1.58, 1.08], lookA: [-0.15, 1.48, -0.15], lookB: [0.15, 1.48, -0.15], mmA: 24, mmB: 26 },
  // Floor 14 stop (open 58.4..65.8): corridor tight doorway push watching squeeze
  { t0: 58.4, t1: 66.2, posA: [0.35, 1.65, 3.3], posB: [-0.25, 1.62, 2.55], lookA: [0, 1.38, 0.2], lookB: [0, 1.42, 0.2], mmA: 34, mmB: 44 },
  // Floor 16 stop (open 66.4..74.4): last two squeeze into front row, doors slide shut
  { t0: 66.2, t1: 74.6, posA: [-0.65, 1.55, 3.1], posB: [0.45, 1.52, 2.45], lookA: [0.1, 1.4, 0.3], lookB: [0.2, 1.42, 0.35], mmA: 30, mmB: 38 },
  // 1:18 Climax (18F, doors shut): sweeping high interior corner -> tight Hero deadpan stare
  { t0: 74.6, t1: 83.5, posA: [1.08, 2.44, 1.08], posB: [-0.95, 1.62, 1.08], lookA: [0, 1.3, -0.15], lookB: [-0.25, 1.56, 0.35], mmA: 20, mmB: 26 },
  // Tight close-ups & side glances across the packed 12-person grid
  { t0: 83.5, t1: 98.0, posA: [-0.72, 1.66, 1.08], posB: [0.72, 1.66, 1.08], lookA: [-0.28, 1.58, 0.38], lookB: [0.28, 1.58, 0.38], mmA: 42, mmB: 48 },
  { t0: 98.0, t1: 114.0, posA: [1.06, 2.38, 1.06], posB: [0.98, 1.25, 1.08], lookA: [-0.1, 1.35, -0.25], lookB: [-0.2, 1.45, -0.2], mmA: 21, mmB: 24 },
  // Tight glance at glowing interior floor panel + Hero reflection
  { t0: 114.0, t1: 128.0, posA: [-0.65, 1.45, 0.98], posB: [0.18, 1.52, 1.02], lookA: [0.95, 1.45, 1.12], lookB: [0.85, 1.65, 0.9], mmA: 36, mmB: 42 },
  // Valley (2:06-2:54): quiet interior overhead + slow eye-level crawl across deadpan faces
  { t0: 128.0, t1: 148.0, posA: [-1.06, 2.42, 1.08], posB: [1.06, 2.42, 1.08], lookA: [0, 1.35, -0.18], lookB: [0, 1.35, -0.18], mmA: 20, mmB: 22 },
  { t0: 148.0, t1: 168.0, posA: [0.88, 1.62, 1.08], posB: [-0.88, 1.62, 1.08], lookA: [0.22, 1.56, 0.36], lookB: [-0.28, 1.56, 0.38], mmA: 38, mmB: 42 },
  { t0: 168.0, t1: 191.0, posA: [-1.04, 1.05, 1.08], posB: [0.95, 2.15, 1.08], lookA: [0, 1.45, -0.1], lookB: [0, 1.32, -0.2], mmA: 22, mmB: 21 },
  // 3:15 Express Surge (191-210s): tight rhythmic face scan + floor display zip
  { t0: 191.0, t1: 210.0, posA: [0.95, 2.38, 1.08], posB: [-0.95, 1.55, 1.08], lookA: [0, 1.38, -0.1], lookB: [0, 1.52, 0.1], mmA: 21, mmB: 28 },
  // Outro (210-228s): doors glide open onto 21F lobby; camera retreats smoothly down corridor
  { t0: 210.0, t1: 228.0, posA: [0.15, 1.56, 1.85], posB: [-0.55, 1.65, 4.35], lookA: [0, 1.42, 0.1], lookB: [0, 1.38, 0.0], mmA: 28, mmB: 24 },
];

export class ElevatorSimulation implements RoomSimulation {
  public readonly id = 20;

  private camera!: THREE.PerspectiveCamera;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  private actors: ElevatorActor[] = [];
  private doorL!: THREE.Mesh;
  private doorR!: THREE.Mesh;
  private corrDoorL!: THREE.Mesh;
  private corrDoorR!: THREE.Mesh;
  private cabCeilingLight!: THREE.PointLight;
  private cabFillLight!: THREE.PointLight;
  private floorReadoutCtx!: CanvasRenderingContext2D;
  private floorReadoutTex!: THREE.CanvasTexture;
  private lastFloorStr = '';
  private panelBtnMats: THREE.MeshBasicMaterial[] = [];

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

    scene.background = new THREE.Color(0x161920);
    scene.fog = new THREE.FogExp2(0x161920, 0.025);

    const hemi = new THREE.HemisphereLight(0xffeede, 0x2b2928, 0.85);
    scene.add(hemi);

    this.cabCeilingLight = new THREE.PointLight(0xfff0d6, 3.2, 5.2, 1.2);
    this.cabCeilingLight.position.set(0, 2.52, 0.05);
    this.cabCeilingLight.castShadow = true;
    this.cabCeilingLight.shadow.mapSize.set(1024, 1024);
    this.cabCeilingLight.shadow.bias = -0.0006;
    scene.add(this.cabCeilingLight);

    this.cabFillLight = new THREE.PointLight(0xd9e9ff, 1.5, 4.5, 1.3);
    this.cabFillLight.position.set(0, 1.75, 0.88);
    scene.add(this.cabFillLight);

    const corrLight1 = new THREE.PointLight(0xffe8cb, 2.4, 9.0, 1.4);
    corrLight1.position.set(0, 2.6, 2.8);
    scene.add(corrLight1);

    const D = this.disposables;
    const mat = (color: number, roughness = 0.4, metalness = 0.65, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
      D.push(m);
      return m;
    };

    const shadowTex = createContactShadowTexture();
    D.push(shadowTex);
    const brushedSet = getSharedBrushedMetalTextures(this.maxAniso);
    const tileSet = getSharedScuffedTileTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();

    // ---- Elevator Cab + Lobby Corridor Materials (real brushed stainless & bronze)
    const steelMat = mat(0x7c8490, 0.28, 0.88, {
      roughnessMap: brushedSet.roughnessMap,
      bumpMap: brushedSet.bumpMap,
      bumpScale: 0.006,
    });
    const darkTrimMat = mat(0x232730, 0.38, 0.72, {
      roughnessMap: brushedSet.roughnessMap,
    });
    const bronzeMat = mat(0xb08b50, 0.26, 0.9, {
      roughnessMap: brushedSet.roughnessMap,
      bumpMap: brushedSet.bumpMap,
      bumpScale: 0.005,
    });
    const cabWallMat = mat(0x5d6470, 0.36, 0.72, {
      roughnessMap: brushedSet.roughnessMap,
      bumpMap: brushedSet.bumpMap,
      bumpScale: 0.007,
    });
    const mirrorMat = new THREE.MeshPhysicalMaterial({
      color: 0xb6c8da,
      roughness: 0.08,
      metalness: 0.96,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    D.push(mirrorMat);

    // Scuffed polished lobby stone tile floor
    const cabFloorMat = new THREE.MeshStandardMaterial({
      map: tileSet.map,
      roughnessMap: tileSet.roughnessMap,
      bumpMap: tileSet.bumpMap,
      bumpScale: 0.01,
      color: 0x3b404b,
      roughness: 0.32,
      metalness: 0.18,
    });
    D.push(cabFloorMat);

    // Cab floor + ceiling
    const cabFloor = new THREE.Mesh(new THREE.PlaneGeometry(CAB_W, CAB_D), cabFloorMat);
    cabFloor.rotation.x = -Math.PI / 2;
    cabFloor.receiveShadow = true;
    scene.add(cabFloor);

    const cabCeiling = new THREE.Mesh(new THREE.PlaneGeometry(CAB_W, CAB_D), darkTrimMat);
    cabCeiling.rotation.x = Math.PI / 2;
    cabCeiling.position.y = CAB_H;
    scene.add(cabCeiling);

    // Warm frosted overhead light diffuser cove + bronze frame
    const coveMat = new THREE.MeshBasicMaterial({ color: 0xfff3dc });
    const cove = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.04, 1.72), coveMat);
    cove.position.set(0, CAB_H - 0.03, -0.05);
    const coveFrame = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.03, 1.82), bronzeMat);
    coveFrame.position.set(0, CAB_H - 0.015, -0.05);
    scene.add(coveFrame, cove);
    D.push(cabFloor.geometry, cabCeiling.geometry, coveMat, cove.geometry, coveFrame.geometry);

    // Side & rear cab walls
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(CAB_W, CAB_H, 0.08), cabWallMat);
    backWall.position.set(0, CAB_H / 2, -CAB_D / 2 - 0.04);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const backMirror = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 1.15), mirrorMat);
    backMirror.position.set(0, 1.68, -CAB_D / 2 + 0.008);
    const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.93, 1.23, 0.016), bronzeMat);
    mirrorFrame.position.set(0, 1.68, -CAB_D / 2 + 0.001);
    scene.add(mirrorFrame, backMirror);

    [-CAB_W / 2 - 0.04, CAB_W / 2 + 0.04].forEach((x) => {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(0.08, CAB_H, CAB_D), cabWallMat);
      sw.position.set(x, CAB_H / 2, 0);
      sw.receiveShadow = true;
      scene.add(sw);
      D.push(sw.geometry);
    });

    // Stainless kickplates, threshold brass track sill & corner wear grime
    const backKick = new THREE.Mesh(new THREE.BoxGeometry(CAB_W - 0.04, 0.14, 0.025), darkTrimMat);
    backKick.position.set(0, 0.07, -CAB_D / 2 + 0.012);
    scene.add(backKick);
    [-CAB_W / 2 + 0.012, CAB_W / 2 - 0.012].forEach((kx) => {
      const sk = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, CAB_D - 0.04), darkTrimMat);
      sk.position.set(kx, 0.07, 0);
      scene.add(sk);
      D.push(sk.geometry);
    });
    const doorSill = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.012, 0.16), bronzeMat);
    doorSill.position.set(0, 0.004, DOOR_Z);
    scene.add(doorSill);

    const cabGrimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const cabBackGrime = new THREE.Mesh(new THREE.PlaneGeometry(CAB_W - 0.04, 0.36), cabGrimeMat);
    cabBackGrime.rotation.x = -Math.PI / 2;
    cabBackGrime.position.set(0, 0.003, -CAB_D / 2 + 0.19);
    scene.add(cabBackGrime);
    addAirVent(scene, -0.78, 2.38, -CAB_D / 2 + 0.015, 0, 0.9);
    addAirVent(scene, 0.78, 2.38, -CAB_D / 2 + 0.015, 0, 0.9);
    addElectricalOutlet(scene, -1.65, 0.36, DOOR_Z + 0.16, 0);
    D.push(backKick.geometry, doorSill.geometry, cabGrimeMat, cabBackGrime.geometry, mirrorFrame.geometry);

    // Brass handrails (inset cleanly on back & side walls)
    const railBack = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, CAB_W - 0.24, 14), bronzeMat);
    railBack.rotation.z = Math.PI / 2;
    railBack.position.set(0, 0.94, -CAB_D / 2 + 0.07);
    scene.add(railBack);
    [-CAB_W / 2 + 0.07, CAB_W / 2 - 0.07].forEach((x) => {
      const sr = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, CAB_D - 0.34, 14), bronzeMat);
      sr.rotation.x = Math.PI / 2;
      sr.position.set(x, 0.94, -0.04);
      scene.add(sr);
      D.push(sr.geometry);
    });
    D.push(backWall.geometry, backMirror.geometry, railBack.geometry);

    // Front cab jamb panels framing doorway (opening x: -0.68..+0.68, y: 0..2.28)
    [-0.99, 0.99].forEach((x) => {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.62, CAB_H, 0.1), steelMat);
      jamb.position.set(x, CAB_H / 2, DOOR_Z);
      scene.add(jamb);
      D.push(jamb.geometry);
    });
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.46, 0.1), steelMat);
    lintel.position.set(0, 2.51, DOOR_Z);
    scene.add(lintel);
    D.push(lintel.geometry);

    // Sliding elevator doors (interior set + slight offset corridor doors)
    const doorGeo = new THREE.BoxGeometry(0.7, 2.28, 0.04);
    this.doorL = new THREE.Mesh(doorGeo, steelMat);
    this.doorR = new THREE.Mesh(doorGeo, steelMat);
    this.doorL.position.set(-0.35, 1.14, DOOR_Z - 0.03);
    this.doorR.position.set(0.35, 1.14, DOOR_Z - 0.03);
    scene.add(this.doorL, this.doorR);

    this.corrDoorL = new THREE.Mesh(doorGeo, darkTrimMat);
    this.corrDoorR = new THREE.Mesh(doorGeo, darkTrimMat);
    this.corrDoorL.position.set(-0.35, 1.14, DOOR_Z + 0.05);
    this.corrDoorR.position.set(0.35, 1.14, DOOR_Z + 0.05);
    scene.add(this.corrDoorL, this.corrDoorR);
    D.push(doorGeo);

    // Digital floor readout canvas (both inside cab above right jamb and outside lintel)
    const rCv = document.createElement('canvas');
    rCv.width = 256;
    rCv.height = 128;
    this.floorReadoutCtx = rCv.getContext('2d')!;
    this.floorReadoutTex = new THREE.CanvasTexture(rCv);
    this.floorReadoutTex.colorSpace = THREE.SRGBColorSpace;
    const readoutMat = new THREE.MeshBasicMaterial({ map: this.floorReadoutTex });
    D.push(this.floorReadoutTex, readoutMat);
    this.drawFloorReadout('01F', '▲');

    const innerReadout = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.16), readoutMat);
    innerReadout.position.set(0.98, 2.08, DOOR_Z - 0.055);
    innerReadout.rotation.y = Math.PI;
    scene.add(innerReadout);

    const outerReadout = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.18), readoutMat);
    outerReadout.position.set(0, 2.44, DOOR_Z + 0.06);
    scene.add(outerReadout);
    D.push(innerReadout.geometry, outerReadout.geometry);

    // Interior elevator button panel (on front-right return wall facing into cab)
    const panelPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.025), bronzeMat);
    panelPlate.position.set(0.98, 1.38, DOOR_Z - 0.055);
    scene.add(panelPlate);
    D.push(panelPlate.geometry);

    const btnGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.02, 12);
    btnGeo.rotateX(Math.PI / 2);
    D.push(btnGeo);
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 3; c++) {
        const bm = new THREE.MeshBasicMaterial({ color: 0x3b4859 });
        D.push(bm);
        this.panelBtnMats.push(bm);
        const btn = new THREE.Mesh(btnGeo, bm);
        btn.position.set(0.92 + c * 0.06, 1.12 + r * 0.08, DOOR_Z - 0.068);
        scene.add(btn);
      }
    }

    // ---- Illuminated Corridor Landing outside doorway (z = +1.3..+6.8)
    const corrFloor = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 6.2), cabFloorMat);
    corrFloor.rotation.x = -Math.PI / 2;
    corrFloor.position.set(0, 0, 4.35);
    corrFloor.receiveShadow = true;
    scene.add(corrFloor);

    const corrWallMat = mat(0x3a3f4a, 0.82, 0.08);
    const corrEndWall = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 3.2), corrWallMat);
    corrEndWall.position.set(0, 1.6, 7.4);
    corrEndWall.rotation.y = Math.PI;
    scene.add(corrEndWall);

    const corrWainscotMat = mat(0x282522, 0.52, 0.14);
    const sconceMat = new THREE.MeshBasicMaterial({ color: 0xffdfad });
    const sconceHaloMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffd296,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sconceGeo = new THREE.BoxGeometry(0.14, 0.24, 0.08);
    const sconceHaloGeo = new THREE.PlaneGeometry(0.95, 0.95);
    D.push(corrWainscotMat, sconceMat, sconceHaloMat, sconceGeo, sconceHaloGeo);

    [-2.4, 2.4].forEach((x) => {
      const cw = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.2), corrWallMat);
      cw.position.set(x, 1.6, 4.2);
      cw.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(cw);
      const cwWain = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.05, 6.4), corrWainscotMat);
      cwWain.position.set(x < 0 ? x + 0.03 : x - 0.03, 0.525, 4.2);
      scene.add(cwWain);
      const sconce = new THREE.Mesh(sconceGeo, sconceMat);
      sconce.position.set(x < 0 ? x + 0.05 : x - 0.05, 1.92, 2.95);
      const halo = new THREE.Mesh(sconceHaloGeo, sconceHaloMat);
      halo.position.set(x < 0 ? x + 0.02 : x - 0.02, 1.92, 2.95);
      halo.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(sconce, halo);
      D.push(cw.geometry, cwWain.geometry);
    });
    // Lobby door surround & warm elevator threshold spill
    const lobbyWallMat = mat(0x323640, 0.72, 0.18);
    [-1.85, 1.85].forEach((lx) => {
      const lw = new THREE.Mesh(new THREE.BoxGeometry(1.15, 3.1, 0.12), lobbyWallMat);
      lw.position.set(lx, 1.55, DOOR_Z + 0.06);
      scene.add(lw);
      D.push(lw.geometry);
    });
    const spillPool = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 1.85),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        color: 0xffdfa8,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    spillPool.rotation.x = -Math.PI / 2;
    spillPool.position.set(0, 0.004, 1.95);
    scene.add(spillPool);
    D.push(spillPool.geometry, spillPool.material);

    const corrCeil = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 6.2), darkTrimMat);
    corrCeil.rotation.x = Math.PI / 2;
    corrCeil.position.set(0, 3.1, 4.35);
    scene.add(corrCeil);
    const corrStrip = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 0.25), coveMat);
    corrStrip.position.set(0, 3.06, 2.9);
    scene.add(corrStrip);
    D.push(corrFloor.geometry, corrEndWall.geometry, corrCeil.geometry, corrStrip.geometry);

    // ---- Spawn 12 Real Lotty Actors (#0 full tier Hero, #1..11 perf tier)
    const shGeo = new THREE.PlaneGeometry(0.68, 0.62);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    D.push(shGeo, shMat);

    for (const spec of OCCUPANTS) {
      const isHero = spec.id === 0;
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: !isHero,
        cloneMaterials: isHero,
        lotty: true,
        modelSlot: 'lotty',
      });
      actor.root.position.set(spec.earlyPos[0], 0, spec.earlyPos[1]);
      scene.add(actor.root);

      const sh = new THREE.Mesh(shGeo, shMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.set(spec.earlyPos[0], 0.005, spec.earlyPos[1]);
      scene.add(sh);

      this.actors.push({ spec, actor, shadow: sh });
    }

    camera.position.set(-1.05, 2.38, 1.08);
    camera.lookAt(0, 1.32, -0.2);
  }

  private drawFloorReadout(floor: string, arrow: string): void {
    const key = `${floor}|${arrow}`;
    if (key === this.lastFloorStr) return;
    this.lastFloorStr = key;
    const ctx = this.floorReadoutCtx;
    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#6c5832';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 120);
    ctx.fillStyle = '#ffcf70';
    ctx.font = 'bold 64px monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(floor, 22, 68);
    ctx.fillStyle = '#ff9843';
    ctx.font = 'bold 48px sans-serif';
    ctx.fillText(arrow, 186, 66);
    this.floorReadoutTex.needsUpdate = true;
  }

  onAssetsChanged(): void {
    this.actors.forEach((a) => a.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // ---- Sliding Doors State across all 9 door windows
    let doorOpen = 0;
    for (const [d0, d1] of DOOR_WINDOWS) {
      const openIn = smoothstep(d0, d0 + 1.15, t);
      const closeOut = d1 >= 220 ? 1 : 1 - smoothstep(d1 - 1.15, d1, t);
      doorOpen = Math.max(doorOpen, openIn * closeOut);
    }

    const slideX = 0.35 + doorOpen * 0.72;
    this.doorL.position.x = -slideX;
    this.doorR.position.x = slideX;
    this.corrDoorL.position.x = -slideX;
    this.corrDoorR.position.x = slideX;

    // ---- Floor display progression (01F -> 18F at 1:18 -> 21F ending)
    let floorNum = 1;
    let arrow = '▲';
    if (t < 7.4) floorNum = 1;
    else if (t < 15.4) floorNum = 2;
    else if (t < 23.4) floorNum = 4;
    else if (t < 32.4) floorNum = 6;
    else if (t < 41.4) floorNum = 9;
    else if (t < 49.4) floorNum = 11;
    else if (t < 58.4) floorNum = 14;
    else if (t < 66.4) floorNum = 16;
    else if (t < 191.5) floorNum = 18;
    else if (t < 210.0) floorNum = Math.min(21, 18 + Math.floor((t - 191.5) / 5.5));
    else {
      floorNum = 21;
      arrow = '●';
    }
    this.drawFloorReadout(`${floorNum.toString().padStart(2, '0')}F`, arrow);

    // Highlight current floor LED button
    for (let i = 0; i < this.panelBtnMats.length; i++) {
      const active = i + 1 === floorNum || (song.climaxFactor > 0.4 && i === 17);
      this.panelBtnMats[i].color.setHex(active ? 0xffcf6a : 0x3b4859);
    }

    // Subtle elevator hum + fluorescent flicker dip during valley / surge
    const valleyDip = song.valleyFactor * (Math.sin(t * 2.1) * 0.14);
    this.cabCeilingLight.intensity = 3.1 + song.beatPulse * 0.35 + valleyDip;

    // ---- Crowd Packing & Boarding Progress
    const pack50 = smoothstep(42.0, 50.0, t);
    const pack70 = smoothstep(59.0, 74.0, t);

    for (const item of this.actors) {
      const s = item.spec;
      // Target packed slot inside cab
      const slotX = THREE.MathUtils.lerp(s.earlyPos[0], s.finalPos[0], 0.45 * pack50 + 0.55 * pack70);
      const slotZ = THREE.MathUtils.lerp(s.earlyPos[1], s.finalPos[1], 0.45 * pack50 + 0.55 * pack70);

      let px = slotX;
      let pz = slotZ;
      let yaw = s.yawJitter;
      let isWalking = false;

      if (s.boardStart > 0) {
        if (t < s.boardStart) {
          // Waiting outside in lit lobby corridor facing toward the cab
          px = s.corridorX;
          pz = 2.45;
          yaw = Math.PI;
        } else if (t < s.boardEnd) {
          const u = clamp01((t - s.boardStart) / (s.boardEnd - s.boardStart));
          // 0..0.72 walk calmly through open door to slot; 0.72..1.0 pivot smoothly to face front (+Z)
          const walkU = smoothstep(0, 0.72, u);
          const turnU = smoothstep(0.68, 0.98, u);
          px = THREE.MathUtils.lerp(s.corridorX, slotX, walkU);
          pz = THREE.MathUtils.lerp(2.45, slotZ, walkU);
          const walkAngle = Math.atan2(slotX - s.corridorX, slotZ - 2.45);
          // Shortest angle to face +Z (0 rad)
          let dYaw = s.yawJitter - walkAngle;
          while (dYaw > Math.PI) dYaw -= Math.PI * 2;
          while (dYaw < -Math.PI) dYaw += Math.PI * 2;
          yaw = walkAngle + dYaw * turnU;
          isWalking = walkU > 0.02 && walkU < 0.98;
        }
      }

      // Subtle cab floor settle during stops and 1:18 arrival jolt
      const jolt = song.peakWindowFactor * Math.sin(t * 9.0) * 0.012;
      item.actor.root.position.set(px, 0, pz);
      item.actor.root.rotation.y = yaw;
      item.shadow.position.set(px, 0.005, pz);

      // Awkward deadpan side-glances when packed shoulder-to-shoulder after 1:18
      const crowded = smoothstep(73.0, 80.0, t);
      const glanceWave = Math.sin(t * 0.42 + s.seed * 0.37);
      const awkwardGlance =
        crowded * (glanceWave > 0.65 ? (glanceWave - 0.65) * 75 * (s.id % 2 === 0 ? 1 : -1) : 0);

      item.actor.setPose(
        {
          clipKind: isWalking ? 'walk' : 'none',
          stripHorizontalRootMotion: isWalking,
          torsoLeanDeg: jolt * 180,
          headYawDeg: isWalking ? 0 : awkwardGlance,
          headPitchDeg: crowded * 4 * Math.max(0, Math.cos(t * 0.28 + s.seed)),
          breath: song.isSilence ? 0 : 0.2 + song.beatPulse * 0.14,
          idleSeed: s.seed,
          idleStyle: 'standing',
          idleAmount: isWalking ? 0 : 1,
        },
        song.isSilence ? 0 : dt,
      );
    }

    // ---- Camera: Sequence Shots & Continuous Interior/Doorway One-Take
    let mm = 24;
    if (cameraMode === 'one-take') {
      // Smooth continuous figure-8 sweep across front cab ceiling & eye-level,
      // gliding cleanly out into open corridor only after 212s when doors open!
      const exitOut = smoothstep(211.0, 224.0, t);
      const sweepX = Math.sin(t * 0.17) * 0.98;
      const sweepY = THREE.MathUtils.lerp(1.56, 2.38, 0.5 + 0.5 * Math.cos(t * 0.11));
      const sweepZ = 1.07;

      const outX = -0.55;
      const outY = 1.66;
      const outZ = 4.15;

      this._camPos.set(
        THREE.MathUtils.lerp(sweepX, outX, exitOut),
        THREE.MathUtils.lerp(sweepY, outY, exitOut),
        THREE.MathUtils.lerp(sweepZ, outZ, exitOut),
      );
      this._camLook.set(
        Math.sin(t * 0.09) * 0.18 * (1 - exitOut),
        THREE.MathUtils.lerp(1.42, 1.38, exitOut),
        THREE.MathUtils.lerp(-0.18, 0.0, exitOut),
      );
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
      mm = THREE.MathUtils.lerp(22, 28, 0.5 + 0.5 * Math.sin(t * 0.13)) + exitOut * 2;
    } else {
      let shot = SEQ_SHOTS[SEQ_SHOTS.length - 1];
      for (const s of SEQ_SHOTS) {
        if (t >= s.t0 && t < s.t1) {
          shot = s;
          break;
        }
      }
      const rawU = clamp01((t - shot.t0) / Math.max(0.1, shot.t1 - shot.t0));
      const u = rawU * rawU * (3 - 2 * rawU);
      this._camPos.set(
        THREE.MathUtils.lerp(shot.posA[0], shot.posB[0], u),
        THREE.MathUtils.lerp(shot.posA[1], shot.posB[1], u),
        THREE.MathUtils.lerp(shot.posA[2], shot.posB[2], u),
      );
      this._camLook.set(
        THREE.MathUtils.lerp(shot.lookA[0], shot.lookB[0], u),
        THREE.MathUtils.lerp(shot.lookA[1], shot.lookB[1], u),
        THREE.MathUtils.lerp(shot.lookA[2], shot.lookB[2], u),
      );
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
      mm = THREE.MathUtils.lerp(shot.mmA, shot.mmB, u);
    }

    if (cameraMode === 'sequence' && !song.isSilence) {
      mm = Math.min(180, mm * evaluateCrashZoomMultiplier(t, ELEVATOR_CRASH_ZOOMS));
    }
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._camLook),
      aperture: 0.06,
      exposure: 1.06 + song.climaxFactor * 0.08,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.actors = [];
    this.panelBtnMats = [];
  }
}
