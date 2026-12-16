import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore, MonarchStill } from '../engine/AssetStore';
import { CameraMode, CrashZoomEvent, evaluateCrashZoomMultiplier, focalMmToFovDeg } from '../engine/cinematicDirector';
import { RoboticCrane } from '../engine/craneRig';
import { ManActor } from '../engine/characterRig';
import {
  createDarkWoodPlankTextures,
  getSharedBrushedMetalTextures,
  getSharedCarpetTextures,
  getSharedContactShadowTexture,
  getSharedCornerGrimeTexture,
  getSharedMasonryStoneTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addElectricalOutlet,
  addFloorCable,
  addLedStrip,
  addRealAlbumPlaques,
  createRetroMaterials,
} from '../engine/roomDetails';

const HOTLOTTY_CRASH_ZOOMS: readonly CrashZoomEvent[] = [
  { atSec: 24.5, mult: 2.3, holdSec: 1.65 },
  { atSec: 49.0, mult: 2.25, holdSec: 1.55 },
  { atSec: 78.5, mult: 2.35, holdSec: 1.7 },
  { atSec: 112.0, mult: 2.2, holdSec: 1.6 },
  { atSec: 162.0, mult: 2.15, holdSec: 1.55 },
  { atSec: 196.0, mult: 2.25, holdSec: 1.6 },
];

/**
 * 23. HOT LOTTY NEAR YOU
 *
 * Dark 2:47 AM bedroom computer nook inspired by `hot-lotty-website-bw.jpg`
 * and `hot-lotty-near-you-bw.jpg`. One Lotty sits at a glowing monitor
 * browsing `hotlottynearyou.com` ("LOTTYS IN YOUR AREA WANT TO MEET NOW",
 * 4 local profile cards ticking down from 0.3 mi -> 0.0 mi, escalating
 * "1 NEW MESSAGE" popup alerts toward 1:18). Real screen light lives on
 * his face and reflects across the dark desk while deadpan Lottys calmly
 * materialize in the ajar bedroom doorway, corner shadow, and window alcove.
 */

const lerp = THREE.MathUtils.lerp;

const ACTOR_POS = new THREE.Vector3(0, -0.42, 0.32);
const SCREEN_CENTER = new THREE.Vector3(0, 1.07, -0.55);
const SCREEN_W = 0.88;
const SCREEN_H = 0.56;

interface BedroomShot {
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

const SEQ_SHOTS: BedroomShot[] = [
  // 0-10s: Establish dark 2:47 AM bedroom nook from wide left, desk lamp + glowing screen
  { t0: 0, t1: 10, posA: [-2.35, 1.78, 2.05], posB: [-1.45, 1.52, 1.48], lookA: [0.05, 1.02, -0.55], lookB: [0, 1.08, -0.52], mmA: 26, mmB: 32, crane: true },
  // 10-22s: Over-the-shoulder right onto hotlottynearyou.com browser page & 4 cards
  { t0: 10, t1: 22, posA: [0.48, 1.29, 0.42], posB: [0.34, 1.24, 0.22], lookA: [-0.02, 1.07, -0.55], lookB: [0, 1.07, -0.55], mmA: 42, mmB: 52 },
  // 22-34s: Reverse tight desk-angle on Hero's screen-lit deadpan face & eyes
  { t0: 22, t1: 34, posA: [-0.36, 1.12, -0.28], posB: [0.28, 1.16, -0.22], lookA: [0, 1.16, 0.32], lookB: [0, 1.18, 0.32], mmA: 50, mmB: 56 },
  // 34-44s: Side profile connecting monitor light beam, glossy desk, keyboard, and face
  { t0: 34, t1: 44, posA: [-1.62, 1.18, -0.02], posB: [-1.32, 1.14, 0.28], lookA: [0, 1.08, -0.18], lookB: [0.05, 1.1, -0.22], mmA: 36, mmB: 42 },
  // 44-56s: Tight over-left-shoulder read as 1 NEW MESSAGE (0.2 -> 0.1 mi) popup fires
  { t0: 44, t1: 56, posA: [-0.42, 1.27, 0.36], posB: [-0.3, 1.22, 0.14], lookA: [0.02, 1.07, -0.55], lookB: [0, 1.07, -0.55], mmA: 46, mmB: 56 },
  // 56-72.7s: Pull diagonally across room — lamp dies, ajar doorway behind Hero reveals silhouette
  { t0: 56, t1: 72.7, posA: [-2.15, 1.48, 1.35], posB: [1.55, 1.68, 1.85], lookA: [0.4, 1.06, -0.95], lookB: [0.65, 1.15, -1.65], mmA: 28, mmB: 25, crane: true },
  // 72.7-84s: 1:18 CLIMAX — rapid intense push past Hero onto flashing 0.0 mi popup & doorway Lotty
  { t0: 72.7, t1: 84, posA: [-1.85, 1.28, 1.65], posB: [0.42, 1.22, 0.25], lookA: [0.75, 1.12, -1.55], lookB: [0, 1.08, -0.55], mmA: 24, mmB: 48, crane: true, rollDeg: 1.6 },
  // 84-98s: Reverse low wide from behind monitor showing Hero surrounded by corner & window Lottys
  { t0: 84, t1: 98, posA: [0.78, 1.16, -0.45], posB: [-0.82, 1.32, -0.35], lookA: [0.15, 1.16, 0.45], lookB: [0.45, 1.18, 0.45], mmA: 26, mmB: 28 },
  // 98-114s: Tight over-shoulder screen punch onto rapid popup + B&W stills
  { t0: 98, t1: 114, posA: [0.36, 1.25, 0.24], posB: [0.28, 1.18, 0.04], lookA: [0, 1.07, -0.55], lookB: [0, 1.07, -0.55], mmA: 48, mmB: 60 },
  // 114-126s: Close reverse on Hero's pale blue/white screen-lit face glancing toward doorway
  { t0: 114, t1: 126, posA: [-0.32, 1.14, -0.25], posB: [-0.18, 1.17, -0.18], lookA: [0, 1.16, 0.32], lookB: [0.06, 1.16, 0.32], mmA: 54, mmB: 60 },
  // 126-152s: Valley — quiet 2:47 AM wide drift across dark bedroom, clock & bed in foreground/midground
  { t0: 126, t1: 152, posA: [-2.65, 1.56, -0.55], posB: [-1.95, 1.62, 1.85], lookA: [0.35, 1.08, -0.75], lookB: [0.15, 1.12, -0.55], mmA: 26, mmB: 28, crane: true },
  // 152-175s: Still low desk-level reflection pass — monitor glow sliding across wood grain & face
  { t0: 152, t1: 175, posA: [1.18, 0.96, -0.15], posB: [-1.12, 1.04, 0.12], lookA: [0, 1.08, -0.18], lookB: [0, 1.12, 0.12], mmA: 38, mmB: 44 },
  // 175-191s: Rebuild — rising crane diagonal framing doorway Lotty & Hero at screen
  { t0: 175, t1: 191, posA: [-1.75, 1.38, 1.85], posB: [0.52, 1.95, 1.45], lookA: [0.55, 1.12, -1.2], lookB: [0.4, 1.1, -1.1], mmA: 26, mmB: 28, crane: true },
  // 191-204s: 3:15 Surge — tight dramatic alternate between screen & face reflection
  { t0: 191, t1: 204, posA: [0.4, 1.24, 0.25], posB: [-0.38, 1.16, -0.2], lookA: [0, 1.07, -0.55], lookB: [0, 1.16, 0.32], mmA: 50, mmB: 54, crane: true },
  // 204-228s: Clean eerie closing pull-back through the dark bedroom as distance hits 0.00 mi
  { t0: 204, t1: 228, posA: [0.36, 1.24, 0.35], posB: [-2.45, 1.82, 2.25], lookA: [0, 1.08, -0.55], lookB: [0.35, 1.12, -1.15], mmA: 42, mmB: 24, crane: true },
];

export class HotLottyNearYouSimulation implements RoomSimulation {
  public readonly id = 23;

  private camera!: THREE.PerspectiveCamera;
  private hero!: ManActor;
  private visitors: { actor: ManActor; shadow: THREE.Mesh; seed: number; basePos: THREE.Vector3; yaw: number; appearAt: number }[] = [];

  private screenCanvas!: HTMLCanvasElement;
  private screenCtx!: CanvasRenderingContext2D;
  private screenTex!: THREE.CanvasTexture;
  private screenMat!: THREE.MeshBasicMaterial;
  private sampleCanvas!: HTMLCanvasElement;
  private sampleCtx!: CanvasRenderingContext2D;

  private clockCanvas!: HTMLCanvasElement;
  private clockCtx!: CanvasRenderingContext2D;
  private clockTex!: THREE.CanvasTexture;

  private screenSpot!: THREE.SpotLight;
  private screenBounce!: THREE.PointLight;
  private deskLampLight!: THREE.PointLight;
  private hallLight!: THREE.PointLight;
  private hemi!: THREE.HemisphereLight;

  private deskLampShadeMat!: THREE.MeshStandardMaterial;
  private lampPoolMat!: THREE.MeshBasicMaterial;
  private doorwaySpillMat!: THREE.MeshBasicMaterial;

  private websiteStill: MonarchStill | null = null;
  private popupStill: MonarchStill | null = null;
  private allStills: MonarchStill[] = [];

  private lastScreenDraw = -999;
  private lastSampleTime = -999;
  private smoothScreenCol = new THREE.Color(0xd2dce8);
  private targetScreenCol = new THREE.Color(0xd2dce8);
  private smoothScreenLuma = 0.6;
  private targetScreenLuma = 0.6;

  private crane!: RoboticCrane;
  private _camPos = new THREE.Vector3();
  private _camLook = new THREE.Vector3();
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x060608);
    scene.fog = new THREE.FogExp2(0x070709, 0.048);

    this.resolveStills(assets);

    // 2:47 AM Bedroom Lighting — noir obsidian, warm sodium lamp & restrained crimson glow
    this.hemi = new THREE.HemisphereLight(0xb8c0d0, 0x10080a, 0.56);
    scene.add(this.hemi);

    this.screenSpot = new THREE.SpotLight(0xeef2fa, 3.2, 4.4, 0.96, 0.78, 1.4);
    this.screenSpot.position.set(SCREEN_CENTER.x, SCREEN_CENTER.y, SCREEN_CENTER.z + 0.04);
    this.screenSpot.target.position.set(0, 1.15, 0.32);
    this.screenSpot.castShadow = true;
    this.screenSpot.shadow.mapSize.set(1024, 1024);
    this.screenSpot.shadow.bias = -0.0004;
    scene.add(this.screenSpot);
    scene.add(this.screenSpot.target);

    this.screenBounce = new THREE.PointLight(0xd4dae8, 1.15, 3.4, 1.5);
    this.screenBounce.position.set(SCREEN_CENTER.x, SCREEN_CENTER.y, SCREEN_CENTER.z + 0.14);
    scene.add(this.screenBounce);

    // Warm amber accent desk lamp + restrained blood-red room washes
    this.deskLampLight = new THREE.PointLight(0xd8882a, 1.35, 4.2, 1.7);
    this.deskLampLight.position.set(-0.68, 1.06, -0.52);
    scene.add(this.deskLampLight);

    this.hallLight = new THREE.PointLight(0x9a101b, 1.85, 6.8, 1.5);
    this.hallLight.position.set(2.25, 2.05, -4.05);
    scene.add(this.hallLight);

    const crimsonBackGlow = new THREE.PointLight(0x8b0a14, 2.0, 5.4, 1.6);
    crimsonBackGlow.position.set(0.0, 1.45, -1.85);
    scene.add(crimsonBackGlow);

    const amberCornerGlow = new THREE.PointLight(0xb86c20, 1.55, 5.2, 1.6);
    amberCornerGlow.position.set(-2.3, 1.55, 1.15);
    scene.add(amberCornerGlow);

    const steelRightGlow = new THREE.PointLight(0x6e8098, 1.45, 5.0, 1.6);
    steelRightGlow.position.set(2.45, 1.65, 0.45);
    scene.add(steelRightGlow);

    const D = this.disposables;
    const mat = (color: number, roughness = 0.85, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, ...extra });
      D.push(m);
      return m;
    };
    const box = (
      parent: THREE.Object3D,
      w: number,
      h: number,
      d: number,
      m: THREE.Material,
      x: number,
      y: number,
      z: number,
      ry = 0,
    ) => {
      const g = new THREE.BoxGeometry(w, h, d);
      D.push(g);
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.rotation.y = ry;
      o.castShadow = true;
      o.receiveShadow = true;
      parent.add(o);
      return o;
    };

    const wood = createDarkWoodPlankTextures(this.maxAniso, 3.5, 3.5);
    D.push(wood.map, wood.bumpMap);
    const carpet = getSharedCarpetTextures(this.maxAniso);
    const brushed = getSharedBrushedMetalTextures(this.maxAniso);
    const masonry = getSharedMasonryStoneTextures(this.maxAniso);
    const retroKit = createRetroMaterials(this.maxAniso);
    D.push(retroKit);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();
    const contactTex = getSharedContactShadowTexture();

    // Procedural dark textured wallpaper + woven bedding textures so walls & fabrics have rich surface grain
    const makeWallpaperTex = () => {
      const cv = document.createElement('canvas');
      cv.width = 256;
      cv.height = 256;
      const cx = cv.getContext('2d')!;
      cx.fillStyle = '#251c32';
      cx.fillRect(0, 0, 256, 256);
      for (let x = 0; x < 256; x += 16) {
        cx.fillStyle = x % 32 === 0 ? 'rgba(255,90,190,0.06)' : 'rgba(130,70,220,0.05)';
        cx.fillRect(x, 0, 4, 256);
      }
      for (let i = 0; i < 1800; i++) {
        const px = (i * 73) % 256;
        const py = (i * 137) % 256;
        cx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.08)';
        cx.fillRect(px, py, 2, 2);
      }
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(4, 2.5);
      tex.anisotropy = this.maxAniso;
      D.push(tex);
      return tex;
    };
    const makeBeddingTex = () => {
      const cv = document.createElement('canvas');
      cv.width = 256;
      cv.height = 256;
      const cx = cv.getContext('2d')!;
      cx.fillStyle = '#26181c';
      cx.fillRect(0, 0, 256, 256);
      cx.strokeStyle = 'rgba(184,32,42,0.14)';
      cx.lineWidth = 3;
      for (let y = 0; y < 256; y += 24) {
        cx.beginPath();
        cx.moveTo(0, y);
        cx.lineTo(256, y);
        cx.stroke();
      }
      for (let x = 0; x < 256; x += 24) {
        cx.beginPath();
        cx.moveTo(x, 0);
        cx.lineTo(x, 256);
        cx.stroke();
      }
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2.5, 2.5);
      tex.anisotropy = this.maxAniso;
      D.push(tex);
      return tex;
    };
    const wallPaperTex = makeWallpaperTex();
    const beddingTex = makeBeddingTex();

    // Bedroom floor, textured rug, textured walls, ceiling
    const floorGeo = new THREE.PlaneGeometry(6.8, 6.8);
    D.push(floorGeo);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x452d36,
      map: wood.map,
      roughnessMap: brushed.roughnessMap,
      bumpMap: wood.bumpMap,
      bumpScale: 0.015,
      roughness: 0.38,
      metalness: 0.1,
    });
    D.push(floorMat);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -0.3);
    floor.receiveShadow = true;
    scene.add(floor);

    const rugGeo = new THREE.PlaneGeometry(3.4, 2.65);
    D.push(rugGeo);
    const rugMat = mat(0x2a1418, 0.92, {
      map: carpet.map,
      roughnessMap: carpet.roughnessMap,
      bumpMap: carpet.bumpMap,
      bumpScale: 0.012,
    });
    const rug = new THREE.Mesh(rugGeo, rugMat);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(-0.15, 0.004, -0.15);
    rug.receiveShadow = true;
    scene.add(rug);

    const wallMat = mat(0x241c20, 0.88, {
      map: wallPaperTex,
      bumpMap: masonry.bumpMap,
      bumpScale: 0.014,
      roughnessMap: masonry.roughnessMap,
    });
    const trimMat = mat(0x141215, 0.65);
    // Back wall (split around ajar bedroom door on right side x = 1.6..2.5)
    box(scene, 4.8, 2.95, 0.14, wallMat, -0.9, 1.475, -3.45);
    box(scene, 0.9, 2.95, 0.14, wallMat, 2.95, 1.475, -3.45);
    box(scene, 1.0, 0.8, 0.14, wallMat, 2.05, 2.55, -3.45);
    // Side walls, front wall, ceiling
    box(scene, 0.14, 2.95, 6.8, wallMat, -3.25, 1.475, -0.3);
    box(scene, 0.14, 2.95, 6.8, wallMat, 3.25, 1.475, -0.3);
    box(scene, 6.8, 2.95, 0.14, wallMat, 0, 1.475, 2.85);
    box(scene, 6.8, 0.14, 6.8, mat(0x181024, 0.92, { bumpMap: masonry.bumpMap, bumpScale: 0.01 }), 0, 2.98, -0.3);
    // Baseboards & crown trim
    box(scene, 4.75, 0.12, 0.04, trimMat, -0.9, 0.06, -3.37);
    box(scene, 0.85, 0.12, 0.04, trimMat, 2.92, 0.06, -3.37);
    box(scene, 0.04, 0.12, 6.6, trimMat, -3.17, 0.06, -0.3);
    box(scene, 0.04, 0.12, 6.6, trimMat, 3.17, 0.06, -0.3);

    // Crimson & warm amber LED perimeter cove strips along ceiling, headboard & desk back edge
    addLedStrip(scene, 4.5, 0.028, 0.028, -0.9, 2.86, -3.35, 0xa80b18, 0, 0, 0, false);
    addLedStrip(scene, 0.028, 0.028, 6.2, -3.15, 2.86, -0.3, 0xd8882a, 0, 0, 0, false);
    addLedStrip(scene, 0.028, 0.028, 6.2, 3.15, 2.86, -0.3, 0x8b0a14, 0, 0, 0, false);
    addLedStrip(scene, 1.56, 0.024, 0.024, 0, 0.72, -0.82, 0xa80b18, 0, 0, 0, false);
    addLedStrip(scene, 1.48, 0.024, 0.024, -2.28, 1.05, -3.15, 0xc26820, 0, 0, 0, false);

    // Corner grime along walls
    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const grimePlaneGeo = new THREE.PlaneGeometry(1, 1);
    D.push(grimeMat, grimePlaneGeo);
    const addGrime = (x: number, z: number, sx: number, sz: number, rz = 0) => {
      const m = new THREE.Mesh(grimePlaneGeo, grimeMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = rz;
      m.scale.set(sx, sz, 1);
      m.position.set(x, 0.006, z);
      scene.add(m);
    };
    addGrime(-0.9, -3.2, 4.7, 0.48, 0);
    addGrime(-3.0, -0.3, 6.4, 0.48, -Math.PI / 2);
    addGrime(3.0, -0.3, 6.4, 0.48, Math.PI / 2);

    // Ajar bedroom door + hallway beyond
    const hallMat = mat(0x1c2538, 0.88);
    box(scene, 2.2, 2.9, 0.12, hallMat, 2.1, 1.45, -4.45);
    box(scene, 2.2, 0.1, 1.2, mat(0x161d2b, 0.7), 2.1, 0.0, -3.9);
    // Door frame + ajar wood door slab
    box(scene, 0.08, 2.18, 0.2, trimMat, 1.56, 1.09, -3.45);
    box(scene, 0.08, 2.18, 0.2, trimMat, 2.54, 1.09, -3.45);
    box(scene, 1.06, 0.08, 0.2, trimMat, 2.05, 2.18, -3.45);
    const doorPivot = new THREE.Group();
    doorPivot.position.set(1.6, 0, -3.38);
    doorPivot.rotation.y = 0.56; // cracked open into bedroom
    scene.add(doorPivot);
    box(doorPivot, 0.9, 2.14, 0.045, mat(0x281e18, 0.65), 0.45, 1.07, 0);
    const knobGeo = new THREE.SphereGeometry(0.03, 10, 8);
    D.push(knobGeo);
    const knob = new THREE.Mesh(
      knobGeo,
      mat(0x9b8b6a, 0.35, { metalness: 0.75, roughnessMap: brushed.roughnessMap }),
    );
    knob.position.set(0.8, 1.0, 0.045);
    doorPivot.add(knob);

    // Hallway spill glow on floor (blood crimson)
    this.doorwaySpillMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xa80b18,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    D.push(this.doorwaySpillMat);
    const spill = new THREE.Mesh(grimePlaneGeo, this.doorwaySpillMat);
    spill.rotation.x = -Math.PI / 2;
    spill.scale.set(2.4, 3.2, 1);
    spill.position.set(2.05, 0.008, -2.55);
    scene.add(spill);

    // Grounding shadow helper
    const furnShMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    D.push(furnShMat);
    const addShadow = (x: number, z: number, sx: number, sz: number, ry = 0) => {
      const m = new THREE.Mesh(grimePlaneGeo, furnShMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = ry;
      m.scale.set(sx, sz, 1);
      m.position.set(x, 0.007, z);
      scene.add(m);
      return m;
    };

    // Unmade bed + textured quilt + pillows + nightstand in background left
    const darkWalnut = new THREE.MeshPhysicalMaterial({
      color: 0x3b2420,
      map: wood.map,
      roughness: 0.3,
      clearcoat: 0.42,
      clearcoatRoughness: 0.24,
    });
    D.push(darkWalnut);
    box(scene, 1.48, 0.34, 2.02, mat(0x181a20, 0.9, { map: beddingTex }), -2.28, 0.24, -2.15);
    box(scene, 1.54, 0.92, 0.08, darkWalnut, -2.28, 0.56, -3.2);
    box(scene, 1.46, 0.14, 1.45, mat(0x3a1016, 0.9, { map: beddingTex, bumpMap: carpet.bumpMap, bumpScale: 0.008 }), -2.28, 0.43, -1.85);
    box(scene, 0.56, 0.18, 0.38, mat(0x7c828e, 0.92, { map: carpet.map }), -2.6, 0.48, -2.92, 0.12);
    box(scene, 0.56, 0.18, 0.38, mat(0x7c828e, 0.92, { map: carpet.map }), -1.96, 0.48, -2.88, -0.08);
    addShadow(-2.28, -2.15, 1.85, 2.35);

    // Tall bookshelf against back wall (between bed nightstand & doorway) filled with books & decor
    const shelfMat = darkWalnut;
    box(scene, 0.95, 2.05, 0.34, shelfMat, 0.35, 1.025, -3.2);
    addShadow(0.35, -3.2, 1.1, 0.45);
    const bookColors = [0xa8101c, 0x3b4454, 0x587088, 0x1a1c22, 0xd4a448, 0x72121a, 0x8a5824];
    const bookMats = bookColors.map((col) => mat(col, 0.72, { map: carpet.map }));
    for (let row = 0; row < 4; row++) {
      const sy = 0.28 + row * 0.44;
      box(scene, 0.9, 0.03, 0.32, trimMat, 0.35, sy, -3.18);
      for (let bi = 0; bi < 8; bi++) {
        const bw = 0.045 + ((row + bi) % 3) * 0.015;
        const bh = 0.22 + ((row * 3 + bi) % 4) * 0.032;
        box(
          scene,
          bw,
          bh,
          0.22,
          bookMats[(row * 5 + bi) % bookMats.length],
          -0.02 + bi * 0.1,
          sy + bh * 0.5 + 0.015,
          -3.16,
          bi === 7 ? 0.18 : 0,
        );
      }
    }

    // Dresser + framed mirror & glowing crimson/amber lamp on right wall
    box(scene, 0.52, 0.88, 1.25, darkWalnut, 2.92, 0.44, -1.75);
    addShadow(2.92, -1.75, 0.7, 1.4);
    box(scene, 0.04, 0.82, 0.68, mat(0x161920, 0.25, { metalness: 0.75 }), 3.16, 1.5, -1.75);
    // Glowing neon frame accent on right wall + tall floor lamp in back-right corner
    addLedStrip(scene, 0.026, 0.86, 0.026, 3.14, 1.5, -2.11, 0xa80b18, 0, 0, 0, false);
    addLedStrip(scene, 0.026, 0.86, 0.026, 3.14, 1.5, -1.39, 0xd8882a, 0, 0, 0, false);
    const lampPostMat = mat(0x16181e, 0.42, { metalness: 0.8 });
    box(scene, 0.04, 1.58, 0.04, lampPostMat, 2.75, 0.79, 1.35);
    box(scene, 0.26, 0.28, 0.26, mat(0xc85828, 0.55, { emissive: 0xa80b18, emissiveIntensity: 1.35 }), 2.75, 1.68, 1.35);
    addShadow(2.75, 1.35, 0.45, 0.45);

    // Real B&W framed album plaques & posters filling bedroom walls
    addRealAlbumPlaques(
      scene,
      [
        { x: -2.28, y: 1.62, z: -3.36, ry: 0, size: 0.68 },
        { x: -1.18, y: 1.68, z: -3.36, ry: 0, size: 0.56 },
        { x: 0.35, y: 2.38, z: -3.36, ry: 0, size: 0.62 },
        { x: -3.16, y: 1.68, z: -2.05, ry: Math.PI / 2, size: 0.66 },
        { x: 3.16, y: 1.68, z: 0.15, ry: -Math.PI / 2, size: 0.7 },
      ],
      assets,
      retroKit,
    );

    // Nightstand + digital 2:47 AM alarm clock + stacked notebooks
    box(scene, 0.48, 0.52, 0.44, darkWalnut, -1.16, 0.26, -3.02);
    addShadow(-1.16, -3.02, 0.65, 0.6);
    box(scene, 0.18, 0.09, 0.1, mat(0x141519, 0.5), -1.14, 0.565, -3.02, 0.2);
    this.clockCanvas = document.createElement('canvas');
    this.clockCanvas.width = 128;
    this.clockCanvas.height = 64;
    this.clockCtx = this.clockCanvas.getContext('2d')!;
    this.clockTex = new THREE.CanvasTexture(this.clockCanvas);
    this.clockTex.colorSpace = THREE.SRGBColorSpace;
    D.push(this.clockTex);
    this.drawAlarmClock();
    const clockFaceGeo = new THREE.PlaneGeometry(0.14, 0.065);
    const clockFaceMat = new THREE.MeshBasicMaterial({ map: this.clockTex });
    D.push(clockFaceGeo, clockFaceMat);
    const clockFace = new THREE.Mesh(clockFaceGeo, clockFaceMat);
    clockFace.position.set(-1.13, 0.565, -2.968);
    clockFace.rotation.y = 0.2;
    scene.add(clockFace);

    // Night window on left wall with steel-slate blinds & crimson ambient spill
    box(scene, 0.08, 1.42, 1.38, trimMat, -3.17, 1.58, -0.45);
    box(scene, 0.04, 1.3, 1.24, mat(0x161820, 0.45, { emissive: 0x3b485c, emissiveIntensity: 0.75 }), -3.14, 1.58, -0.45);
    for (let i = 0; i < 11; i++) {
      box(scene, 0.03, 0.024, 1.22, mat(0x1b1e24, 0.8), -3.11, 0.98 + i * 0.115, -0.45);
    }

    // Computer desk + dual studio monitor speakers + desk lamp + clutter
    const deskTop = box(scene, 1.66, 0.055, 0.78, darkWalnut, 0, 0.74, -0.42);
    deskTop.castShadow = true;
    const metalLegMat = mat(0x22262e, 0.42, {
      metalness: 0.8,
      roughnessMap: brushed.roughnessMap,
      bumpMap: brushed.bumpMap,
      bumpScale: 0.004,
    });
    for (const dx of [-0.75, 0.75]) {
      for (const dz of [-0.74, -0.1]) {
        box(scene, 0.05, 0.72, 0.05, metalLegMat, dx, 0.36, dz);
      }
    }
    addShadow(0, -0.42, 1.9, 1.0);
    addElectricalOutlet(scene, -0.55, 0.32, -3.35, 0);
    addElectricalOutlet(scene, -3.14, 0.32, -2.4, Math.PI / 2);
    addAirVent(scene, -0.4, 2.58, -3.37, 0, 1.0);
    addFloorCable(
      scene,
      [
        [-0.22, 0.72, -0.62],
        [-0.35, 0.16, -0.82],
        [-0.44, 0.014, -1.75],
        [-0.55, 0.014, -3.32],
        [-0.55, 0.3, -3.34],
      ],
      0.01,
      D,
    );

    // Dual studio speakers on desk with crimson/amber tweeter rings + notebook stack + energy cans
    for (const sx of [-0.62, 0.62]) {
      box(scene, 0.18, 0.28, 0.2, mat(0x141518, 0.6, { map: carpet.map }), sx, 0.91, -0.52, sx < 0 ? 0.18 : -0.18);
      addLedStrip(scene, 0.09, 0.014, 0.012, sx, 0.82, -0.415, sx < 0 ? 0xa80b18 : 0xd8882a, 0, sx < 0 ? 0.18 : -0.18, 0, false);
    }
    box(scene, 0.22, 0.025, 0.28, bookMats[0], 0.52, 0.78, -0.22, -0.16);
    box(scene, 0.2, 0.02, 0.26, bookMats[1], 0.53, 0.805, -0.21, 0.1);
    const canGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.11, 12);
    D.push(canGeo);
    const can1 = new THREE.Mesh(canGeo, mat(0xa8101c, 0.25, { metalness: 0.75 }));
    can1.position.set(-0.46, 0.82, -0.18);
    scene.add(can1);

    // Keyboard, mouse pad, mouse, ceramic coffee mug
    box(scene, 0.44, 0.022, 0.15, mat(0x1a1c22, 0.55), -0.04, 0.78, -0.22);
    box(scene, 0.28, 0.006, 0.24, mat(0x141518, 0.92), 0.36, 0.77, -0.22);
    box(scene, 0.065, 0.03, 0.11, mat(0x22262e, 0.38), 0.36, 0.79, -0.22);
    const mugGeo = new THREE.CylinderGeometry(0.042, 0.038, 0.095, 14);
    D.push(mugGeo);
    const mug = new THREE.Mesh(mugGeo, mat(0xc4c8cf, 0.4));
    mug.position.set(-0.56, 0.815, -0.28);
    scene.add(mug);

    // Amber-crimson desk lamp left of monitor
    const lampBaseGeo = new THREE.CylinderGeometry(0.08, 0.095, 0.025, 16);
    const lampStemGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.32, 10);
    const lampShadeGeo = new THREE.CylinderGeometry(0.085, 0.125, 0.14, 16);
    D.push(lampBaseGeo, lampStemGeo, lampShadeGeo);
    const lampBase = new THREE.Mesh(lampBaseGeo, metalLegMat);
    lampBase.position.set(-0.68, 0.78, -0.54);
    scene.add(lampBase);
    const lampStem = new THREE.Mesh(lampStemGeo, metalLegMat);
    lampStem.position.set(-0.68, 0.94, -0.54);
    scene.add(lampStem);
    this.deskLampShadeMat = new THREE.MeshStandardMaterial({
      color: 0xd8882a,
      emissive: 0xa83814,
      emissiveIntensity: 1.0,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    D.push(this.deskLampShadeMat);
    const lampShade = new THREE.Mesh(lampShadeGeo, this.deskLampShadeMat);
    lampShade.position.set(-0.68, 1.09, -0.54);
    scene.add(lampShade);

    this.lampPoolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xd8882a,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    D.push(this.lampPoolMat);
    const lampPool = new THREE.Mesh(grimePlaneGeo, this.lampPoolMat);
    lampPool.rotation.x = -Math.PI / 2;
    lampPool.scale.set(0.95, 0.75, 1);
    lampPool.position.set(-0.48, 0.772, -0.45);
    scene.add(lampPool);

    // Rolling desk chair behind Hero
    const chairMat = mat(0x221b30, 0.85, { map: carpet.map });
    box(scene, 0.48, 0.075, 0.46, chairMat, 0, 0.44, 0.34);
    box(scene, 0.46, 0.58, 0.075, chairMat, 0, 0.78, 0.56);
    box(scene, 0.06, 0.38, 0.06, metalLegMat, 0, 0.22, 0.34);
    box(scene, 0.56, 0.04, 0.06, metalLegMat, 0, 0.04, 0.34);
    box(scene, 0.06, 0.04, 0.56, metalLegMat, 0, 0.04, 0.34);
    addShadow(0, 0.34, 0.85, 0.85);

    // The Monitor (hotlottynearyou.com browser + popups + B&W stills)
    box(scene, 0.28, 0.025, 0.22, metalLegMat, 0, 0.78, -0.62);
    box(scene, 0.09, 0.26, 0.05, metalLegMat, 0, 0.91, -0.64);
    box(scene, SCREEN_W + 0.06, SCREEN_H + 0.06, 0.06, mat(0x16181e, 0.36, { metalness: 0.45 }), 0, SCREEN_CENTER.y, SCREEN_CENTER.z - 0.036);

    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 1024;
    this.screenCanvas.height = 640;
    this.screenCtx = this.screenCanvas.getContext('2d')!;
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenTex.minFilter = THREE.LinearFilter;
    this.screenTex.magFilter = THREE.LinearFilter;
    D.push(this.screenTex);

    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = 32;
    this.sampleCanvas.height = 20;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true })!;

    const scrGeo = new THREE.PlaneGeometry(SCREEN_W, SCREEN_H);
    this.screenMat = new THREE.MeshBasicMaterial({ map: this.screenTex });
    D.push(scrGeo, this.screenMat);
    const scrMesh = new THREE.Mesh(scrGeo, this.screenMat);
    scrMesh.position.copy(SCREEN_CENTER);
    scene.add(scrMesh);

    const scrGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
    });
    D.push(scrGlassMat);
    const scrGlass = new THREE.Mesh(scrGeo, scrGlassMat);
    scrGlass.position.set(SCREEN_CENTER.x, SCREEN_CENTER.y, SCREEN_CENTER.z + 0.003);
    scene.add(scrGlass);

    // Seated Hero facing screen (-Z)
    this.hero = new ManActor(assets, this.maxAniso, {
      lotty: true,
      modelSlot: 'lotty',
      cloneMaterials: true,
    });
    this.hero.root.position.copy(ACTOR_POS);
    this.hero.root.rotation.y = Math.PI;
    scene.add(this.hero.root);

    // 3 deadpan Lottys appearing quietly as distance hits 0.0 mi
    const visitorSpecs: { pos: [number, number, number]; yaw: number; appearAt: number; seed: number }[] = [
      { pos: [1.96, 0, -3.12], yaw: -0.45, appearAt: 52, seed: 2301 }, // ajar bedroom doorway
      { pos: [-2.35, 0, -1.05], yaw: 1.05, appearAt: 70, seed: 2302 }, // shadow beside bed
      { pos: [2.25, 0, 0.65], yaw: -1.68, appearAt: 74, seed: 2303 },  // dark corner near right wall
    ];
    for (const vs of visitorSpecs) {
      const a = new ManActor(assets, this.maxAniso, {
        lotty: true,
        modelSlot: 'lotty',
        usePerfTier: true,
        cloneMaterials: true,
      });
      a.root.position.set(...vs.pos);
      a.root.rotation.y = vs.yaw;
      a.root.visible = false;
      scene.add(a.root);
      const sh = addShadow(vs.pos[0], vs.pos[2], 0.85, 0.85);
      sh.visible = false;
      this.visitors.push({
        actor: a,
        shadow: sh,
        seed: vs.seed,
        basePos: new THREE.Vector3(...vs.pos),
        yaw: vs.yaw,
        appearAt: vs.appearAt,
      });
    }

    this.drawWebsiteScreen(0, 0, 0);

    // Continuous One-Take Crane strictly inside bedroom bounds
    this.crane = new RoboticCrane(
      [-0.4, 0.75, 2.35],
      [
        { t: 0, pos: [-2.2, 1.72, 1.95], look: [0, 1.08, -0.55], mm: 27 },
        { t: 18, pos: [0.46, 1.25, 0.34], look: [0, 1.07, -0.55], mm: 46 },
        { t: 36, pos: [-0.42, 1.15, -0.25], look: [0, 1.16, 0.32], mm: 50 },
        { t: 54, pos: [-1.7, 1.38, 0.65], look: [0, 1.08, -0.35], mm: 34 },
        { t: 74, pos: [1.35, 1.56, 1.75], look: [0.45, 1.12, -1.2], mm: 26, rollDeg: 1.4 },
        { t: 88, pos: [0.38, 1.24, 0.25], look: [0, 1.07, -0.55], mm: 48 },
        { t: 112, pos: [-0.36, 1.16, -0.22], look: [0, 1.16, 0.32], mm: 52 },
        { t: 140, pos: [-2.45, 1.55, 1.65], look: [0.2, 1.1, -0.8], mm: 26 },
        { t: 170, pos: [1.15, 1.12, 0.35], look: [0, 1.1, -0.25], mm: 38 },
        { t: 196, pos: [0.42, 1.26, 0.28], look: [0, 1.07, -0.55], mm: 46 },
        { t: 227.8, pos: [-2.3, 1.75, 2.1], look: [0.3, 1.1, -1.0], mm: 25 },
      ],
      { limits: { minReach: 0.7, maxReach: 4.8, maxLiftDeg: 45, maxSwingDeg: 110 } },
    );

    camera.position.set(-2.2, 1.72, 1.95);
    camera.lookAt(0, 1.08, -0.55);
  }

  private resolveStills(assets: AssetStore): void {
    this.allStills = assets.monarchStills;
    this.websiteStill =
      this.allStills.find((s) => s.key.toLowerCase().includes('hot-lotty-website')) ??
      this.allStills[0] ??
      null;
    this.popupStill =
      this.allStills.find((s) => s.key.toLowerCase().includes('hot-lotty-near-you')) ??
      this.websiteStill;
  }

  onAssetsChanged(assets: AssetStore): void {
    this.resolveStills(assets);
    this.hero.rebuildVisual(this.maxAniso);
    this.visitors.forEach((v) => v.actor.rebuildVisual(this.maxAniso));
    this.lastScreenDraw = -999;
  }

  private drawAlarmClock(): void {
    const c = this.clockCtx;
    c.fillStyle = '#08090c';
    c.fillRect(0, 0, 128, 64);
    c.fillStyle = '#ff3838';
    c.font = 'bold 34px monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('2:47', 64, 34);
    this.clockTex.needsUpdate = true;
  }

  private drawStillBox(
    ctx: CanvasRenderingContext2D,
    still: MonarchStill | null,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(x, y, w, h);
    if (still && still.image && still.image.complete && still.image.naturalWidth > 0) {
      const iw = still.image.naturalWidth;
      const ih = still.image.naturalHeight;
      // Crop portrait card cleanly from the uploaded composite or render crisp photo fit
      const isWebsiteSheet = still.key.toLowerCase().includes('hot-lotty-website');
      const isPopupSheet = still.key.toLowerCase().includes('hot-lotty-near-you');
      if (isWebsiteSheet) {
        // First portrait panel in hot-lotty-website-bw.jpg occupies left card region
        const sx = iw * 0.078;
        const sy = ih * 0.345;
        const sw = iw * 0.184;
        const sh = ih * 0.425;
        ctx.drawImage(still.image, sx, sy, sw, sh, x, y, w, h);
      } else if (isPopupSheet) {
        const sx = iw * 0.105;
        const sy = ih * 0.22;
        const sw = iw * 0.305;
        const sh = ih * 0.64;
        ctx.drawImage(still.image, sx, sy, sw, sh, x, y, w, h);
      } else {
        const scale = Math.max(w / iw, h / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        ctx.drawImage(still.image, x + (w - dw) * 0.5, y + (h - dh) * 0.35, dw, dh);
        ctx.restore();
      }
    } else {
      // Never draw a fake person; show clean monochrome loading frame if stills aren't present
      ctx.strokeStyle = '#666';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);
      ctx.fillStyle = '#444';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('LOTTY', x + w * 0.5, y + h * 0.52);
    }
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, w, h);
  }

  private drawWebsiteScreen(t: number, beatPulse: number, climax: number): void {
    const c = this.screenCtx;
    const W = 1024;
    const H = 640;

    // Distance ticks down relentlessly from 0.3 mi toward 0.00 mi
    const miles =
      t < 42
        ? 0.3
        : t < 68
          ? 0.2
          : t < 77.5
            ? 0.1
            : t < 160
              ? 0.01
              : 0.0;
    const mileStr = miles === 0 ? '0.00 mi' : `${miles.toFixed(miles < 0.05 ? 2 : 1)} mi`;
    const mileCaps =
      miles === 0 ? '0.00 MILES AWAY' : `${miles.toFixed(miles < 0.05 ? 2 : 1)} MILES AWAY`;
    const onlineCount = Math.round(1247 + Math.sin(t * 0.7) * 6 + t * 0.4).toLocaleString();

    // Browser Chrome
    c.fillStyle = '#24262b';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#a4a6aa';
    c.fillRect(16, 12, W - 32, 46);
    for (let i = 0; i < 3; i++) {
      c.fillStyle = '#525458';
      c.beginPath();
      c.arc(46 + i * 26, 35, 9, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#f8f8f8';
    c.fillRect(148, 20, W - 260, 30);
    c.strokeStyle = '#4a4c50';
    c.lineWidth = 2;
    c.strokeRect(148, 20, W - 260, 30);
    c.fillStyle = '#111';
    c.font = 'bold 18px sans-serif';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('hotlottynearyou.com', 164, 36);

    // Header bar
    c.fillStyle = '#070709';
    c.fillRect(16, 58, W - 32, 74);
    c.fillStyle = '#ffffff';
    c.font = '900 44px sans-serif';
    c.fillText('HOT LOTTY NEAR YOU', 38, 97);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(715, 95, 8, 0, Math.PI * 2);
    c.fill();
    c.font = 'bold 24px sans-serif';
    c.fillText(`${onlineCount} ONLINE`, 734, 96);

    // Main light gray body
    c.fillStyle = '#ededed';
    c.fillRect(16, 132, W - 32, H - 148);
    c.fillStyle = '#0c0c0e';
    c.font = '900 25px sans-serif';
    c.fillText('LOTTYS IN YOUR AREA WANT TO MEET NOW', 38, 166);

    // 4 Profile Cards
    const cardW = 216;
    const gap = 24;
    const startX = 38;
    for (let i = 0; i < 4; i++) {
      const cx = startX + i * (cardW + gap);
      const cy = 194;
      this.drawStillBox(c, this.websiteStill, cx, cy, cardW, 268);

      c.fillStyle = '#09090b';
      c.font = '900 24px sans-serif';
      c.textAlign = 'left';
      c.fillText(`lotty, ${mileStr}`, cx + 4, cy + 294);

      c.fillStyle = '#4a4c52';
      c.beginPath();
      c.arc(cx + 12, cy + 322, 6, 0, Math.PI * 2);
      c.fill();
      c.font = 'bold 18px sans-serif';
      c.fillText('online now', cx + 26, cy + 323);

      const hovered = Math.floor(t * 0.9) % 4 === i;
      c.fillStyle = hovered && beatPulse > 0.4 ? '#2d2d34' : '#050507';
      c.fillRect(cx, cy + 340, cardW, 44);
      c.fillStyle = '#ffffff';
      c.font = '900 21px sans-serif';
      c.textAlign = 'center';
      c.fillText('MESSAGE', cx + cardW * 0.5, cy + 363);
    }
    c.textAlign = 'left';

    // Popup overlay ("1 NEW MESSAGE · HOT LOTTY NEAR YOU · WANTS TO MEET NOW!! · CLICK NOW")
    const showPopup =
      (t >= 28 && t < 38) ||
      (t >= 44 && Math.floor(t * 0.45) % 2 === 0) ||
      t >= 72.5;
    if (showPopup) {
      const pulseScale = climax > 0.35 && beatPulse > 0.55 ? 1.02 : 1.0;
      const pw = 800 * pulseScale;
      const ph = 456 * pulseScale;
      const px = (W - pw) * 0.5 + (climax > 0.3 ? Math.sin(t * 17) * 6 : 0);
      const py = (H - ph) * 0.5 + 16 + (climax > 0.3 ? Math.cos(t * 13) * 4 : 0);

      c.fillStyle = 'rgba(0,0,0,0.68)';
      c.fillRect(16, 58, W - 32, H - 74);

      c.fillStyle = '#dfdfdf';
      c.fillRect(px, py, pw, ph);
      c.strokeStyle = '#050505';
      c.lineWidth = 6;
      c.strokeRect(px, py, pw, ph);

      // Popup Title Bar
      c.fillStyle = '#070709';
      c.fillRect(px, py, pw, 54);
      c.fillStyle = '#ffffff';
      c.font = '900 26px sans-serif';
      c.fillText('1 NEW MESSAGE', px + 22, py + 29);
      c.fillStyle = '#dcdcdc';
      c.fillRect(px + pw - 52, py + 10, 38, 34);
      c.fillStyle = '#070709';
      c.font = '900 22px sans-serif';
      c.textAlign = 'center';
      c.fillText('X', px + pw - 33, py + 28);
      c.textAlign = 'left';

      // Popup Portrait + Ad Copy
      this.drawStillBox(c, this.popupStill, px + 34, py + 82, 260, 340);

      c.fillStyle = '#070709';
      c.font = '900 54px sans-serif';
      c.fillText('HOT LOTTY', px + 324, py + 132);
      c.fillText('NEAR YOU', px + 324, py + 190);

      c.fillStyle = '#2d2d30';
      c.font = '900 28px sans-serif';
      c.fillText(mileCaps, px + 324, py + 246);
      c.fillText('WANTS TO MEET NOW!!', px + 324, py + 284);

      const flashBtn = beatPulse > 0.45 && climax > 0.2;
      c.fillStyle = flashBtn ? '#1c1c22' : '#050507';
      c.fillRect(px + 324, py + 318, 410, 74);
      c.fillStyle = '#ffffff';
      c.font = '900 38px sans-serif';
      c.textAlign = 'center';
      c.fillText('CLICK NOW', px + 324 + 205, py + 357);

      c.textAlign = 'left';
      c.fillStyle = '#4c4c52';
      c.font = 'bold 20px sans-serif';
      c.fillText('no sign up  •  100% real', px + 328, py + 416);
    }

    // Subtle CRT scanline & flicker sheen
    c.fillStyle = 'rgba(20, 28, 38, 0.06)';
    for (let y = 0; y < H; y += 4) {
      c.fillRect(0, y, W, 1);
    }

    this.screenTex.needsUpdate = true;
  }

  private sampleScreenLight(t: number, dt: number): void {
    const jumped = Math.abs(t - this.lastSampleTime) > 0.4;
    if (jumped || t - this.lastSampleTime > 0.08) {
      this.lastSampleTime = t;
      this.sampleCtx.drawImage(this.screenCanvas, 0, 0, 32, 20);
      const data = this.sampleCtx.getImageData(0, 0, 32, 20).data;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      const n = 32 * 20;
      for (let i = 0; i < n; i++) {
        rSum += data[i * 4];
        gSum += data[i * 4 + 1];
        bSum += data[i * 4 + 2];
      }
      const inv = 1 / (n * 255);
      const r = rSum * inv;
      const g = gSum * inv;
      const b = bSum * inv;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      this.targetScreenLuma = clamp01(luma);
      const peak = Math.max(0.1, Math.max(r, g, b));
      this.targetScreenCol.setRGB(
        lerp(r / peak, 0.88, 0.25),
        lerp(g / peak, 0.92, 0.25),
        lerp(b / peak, 1.0, 0.25),
        THREE.SRGBColorSpace,
      );
    }
    const alpha = jumped || dt <= 0 ? 1 : 1 - Math.exp(-10 * dt);
    this.smoothScreenCol.lerp(this.targetScreenCol, alpha);
    this.smoothScreenLuma = lerp(this.smoothScreenLuma, this.targetScreenLuma, alpha);
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // Redraw monitor texture at ~15 fps (Chromebook friendly, snaps on seek)
    if (Math.abs(t - this.lastScreenDraw) > 0.066) {
      this.lastScreenDraw = t;
      this.drawWebsiteScreen(t, song.beatPulse, song.climaxFactor);
    }
    this.sampleScreenLight(t, dt);

    // Desk lamp warms early room, fades out into pure 2:47 AM screen glow by 1:18
    const darkFactor = smoothstep(26, 76, t);
    const lampLevel = 1 - darkFactor * 0.88;
    this.deskLampLight.intensity = 0.9 * lampLevel;
    this.deskLampShadeMat.emissiveIntensity = 0.78 * lampLevel;
    this.lampPoolMat.opacity = 0.22 * lampLevel;

    // Real screen illumination living on Hero's face & bedroom
    const screenGain = (0.75 + this.smoothScreenLuma * 1.45) * (1 + song.climaxFactor * 0.45 + song.beatPulse * 0.15);
    this.screenSpot.color.copy(this.smoothScreenCol);
    this.screenSpot.intensity = 2.6 * screenGain;
    this.screenBounce.color.copy(this.smoothScreenCol);
    this.screenBounce.intensity = 0.95 * screenGain;

    // Hallway doorway light stays ominous & cool
    this.hallLight.intensity = 1.15 + smoothstep(48, 78, t) * 0.75;
    this.doorwaySpillMat.opacity = 0.2 + smoothstep(48, 78, t) * 0.14;

    // Hero seated at desk watching hotlottynearyou.com
    const leanIn = smoothstep(20, 72, t) * 5.5 + song.climaxFactor * 3;
    const glanceDoor = smoothstep(74, 82, t) * (1 - smoothstep(106, 118, t)) * 18;
    this.hero.root.position.copy(ACTOR_POS);
    this.hero.root.rotation.y = Math.PI;
    this.hero.setPose(
      {
        clipKind: 'standingIdle',
        clipPhaseOffset: 0.001,
        stripHorizontalRootMotion: true,
        seatedFactor: 1,
        torsoLeanDeg: 4 + leanIn,
        torsoYawDeg: glanceDoor * 0.35,
        headPitchDeg: 3 - song.climaxFactor * 2.5,
        headYawDeg: glanceDoor + Math.sin(t * 0.31) * 4,
        headRollDeg: Math.sin(t * 0.23) * 2.2,
        eyeClosed: Math.max(0, song.valleyFactor * 0.15 - song.climaxFactor * 0.2),
        browExpr: clamp01(0.2 + song.climaxFactor * 0.65),
        jawDeg: song.peakWindowFactor * 3.5,
        breath: song.isSilence ? 0 : 0.22 + song.beatPulse * 0.25,
        screenReflect: clamp01(0.5 + this.smoothScreenLuma * 0.65),
      },
      song.isSilence ? 0 : dt,
    );

    // Deadpan bedroom visitors calmly standing planted in doorway & dark corners
    for (let i = 0; i < this.visitors.length; i++) {
      const v = this.visitors[i];
      const vis = t >= v.appearAt;
      v.actor.root.visible = vis;
      v.shadow.visible = vis;
      if (!vis) continue;

      v.actor.root.position.copy(v.basePos);
      v.actor.root.rotation.y = v.yaw;
      v.actor.setPose(
        {
          clipKind: 'standingIdle',
          stripHorizontalRootMotion: true,
          idleSeed: v.seed,
          idleStyle: i === 0 ? 'alert' : 'standing',
          idleAmount: 1,
          headPitchDeg: 2,
          eyeClosed: 0.05,
          breath: song.isSilence ? 0 : 0.18 + song.beatPulse * 0.12,
          brightness: i === 0 ? 0.72 : 0.42 + smoothstep(78, 110, t) * 0.22,
        },
        song.isSilence ? 0 : dt,
      );
    }

    // Camera Coverage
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
        lerp(shot.posA[0], shot.posB[0], u),
        lerp(shot.posA[1], shot.posB[1], u),
        lerp(shot.posA[2], shot.posB[2], u),
      );
      this._camLook.set(
        lerp(shot.lookA[0], shot.lookB[0], u),
        lerp(shot.lookA[1], shot.lookB[1], u),
        lerp(shot.lookA[2], shot.lookB[2], u),
      );
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
      mm = lerp(shot.mmA, shot.mmB, u);
      rollDeg = (shot.rollDeg ?? 0) * Math.sin(rawU * Math.PI);
    }

    this.camera.rotation.z += THREE.MathUtils.degToRad(rollDeg);
    if (cameraMode === 'sequence' && !song.isSilence) {
      mm = Math.min(180, mm * evaluateCrashZoomMultiplier(t, HOTLOTTY_CRASH_ZOOMS));
    }
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._camLook),
      aperture: 0.05,
      exposure: 1.05 + song.climaxFactor * 0.08,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.visitors = [];
  }
}
