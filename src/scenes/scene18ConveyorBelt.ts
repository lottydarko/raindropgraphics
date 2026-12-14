import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, CrashZoomEvent, evaluateCrashZoomMultiplier, focalMmToFovDeg } from '../engine/cinematicDirector';
import { RoboticCrane } from '../engine/craneRig';
import { CENTERED_SUPINE_HALF_LEN, ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addBaseboardBox,
  addElectricalOutlet,
  addFloorCable,
} from '../engine/roomDetails';

const CONVEYOR_CRASH_ZOOMS: readonly CrashZoomEvent[] = [
  { atSec: 24.5, mult: 2.15, holdSec: 1.6 },
  { atSec: 47.0, mult: 2.2, holdSec: 1.55 },
  { atSec: 75.5, mult: 2.3, holdSec: 1.65 },
  { atSec: 138.0, mult: 2.05, holdSec: 1.55 },
  { atSec: 194.0, mult: 2.15, holdSec: 1.5 },
];

/**
 * 18. THE CONVEYOR BELT
 *
 * Endless industrial assembly line carrying dormant Lotty units on padded
 * inspection pallets past scanner arches, robotic arms, and an overhead
 * I-beam trolley feeding viscous information goop into the hero unit.
 * One Lotty wakes too early (0:20 onward, peak confusion & surge at 1:18)
 * and looks around at the sleeping line while the factory keeps treating
 * him like product. Belt slats, pallet trays, and bodies advance at the
 * exact analytical integral `beltDist(t)` so nothing ever slips or floats.
 */

const BELT_Y = 0.72;
const TRAY_TOP_Y = 0.785;
const BODY_SUPINE_Y = TRAY_TOP_Y + 0.125;
const SLAT_PITCH = 0.32;
const SLAT_COUNT = 82;
const TRAY_SPACING = 3.2;
const TRAY_COUNT = 7; // index 3 = hero (center)
const HERO_INDEX = 3;
const BAY_SPACING = 12.0;

/** Deterministic continuous integral of conveyor travel (meters). */
function beltDist(t: number): number {
  return (
    t * 0.42 +
    smoothstep(43.6, 50.9, t) * 1.4 +
    smoothstep(72.7, 82.4, t) * 4.2 +
    smoothstep(191.5, 198.8, t) * 2.1
  );
}

/** Instantaneous belt speed (m/s) for trolley inertia & scanner pulses. */
function beltSpeed(t: number): number {
  const dt = 0.05;
  return (beltDist(t + dt) - beltDist(Math.max(0, t - dt))) / (t < dt ? t + dt : dt * 2);
}

function wrapAround(val: number, center: number, span: number): number {
  const half = span * 0.5;
  return center + ((((val - center + half) % span) + span) % span) - half;
}

class DynamicTube {
  readonly mesh: THREE.Mesh;
  private geo: THREE.BufferGeometry;
  private rings = 36;
  private radial = 10;
  private pts: THREE.Vector3[];
  private _tan = new THREE.Vector3();
  private _nor = new THREE.Vector3();
  private _bin = new THREE.Vector3();
  private _up = new THREE.Vector3(0, 1, 0);

  constructor(mat: THREE.Material) {
    const count = this.rings * this.radial;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const idx: number[] = [];
    for (let r = 0; r < this.rings - 1; r++) {
      for (let s = 0; s < this.radial; s++) {
        const a = r * this.radial + s;
        const b = r * this.radial + ((s + 1) % this.radial);
        const c = a + this.radial;
        const d = b + this.radial;
        idx.push(a, c, b, b, c, d);
      }
    }
    this.geo.setIndex(idx);
    this.pts = Array.from({ length: this.rings }, () => new THREE.Vector3());
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  update(curve: THREE.CatmullRomCurve3, radiusAt: (u: number) => number): void {
    const pos = this.geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = this.geo.getAttribute('normal') as THREE.BufferAttribute;
    for (let r = 0; r < this.rings; r++) {
      curve.getPoint(r / (this.rings - 1), this.pts[r]);
    }
    for (let r = 0; r < this.rings; r++) {
      const u = r / (this.rings - 1);
      const p = this.pts[r];
      const pPrev = this.pts[Math.max(0, r - 1)];
      const pNext = this.pts[Math.min(this.rings - 1, r + 1)];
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

interface BeltTray {
  group: THREE.Group;
  supineOuter: THREE.Group;
  actor: ManActor;
  isHero: boolean;
  offsetX: number;
  seed: number;
}

interface ConveyorShot {
  t0: number;
  t1: number;
  offA: [number, number, number];
  offB: [number, number, number];
  lookA: [number, number, number];
  lookB: [number, number, number];
  mmA: number;
  mmB: number;
  crane?: boolean;
  rollDeg?: number;
}

const SEQ_SHOTS: ConveyorShot[] = [
  // Opening high robotic crane sweeping down onto the moving conveyor line
  { t0: 0, t1: 11, offA: [-2.8, 3.2, 4.6], offB: [0.8, 1.55, 3.4], lookA: [0.4, 0.9, 0], lookB: [0.2, 0.95, 0], mmA: 24, mmB: 32, crane: true },
  // Low belt-level lateral glide alongside dormant clones
  { t0: 11, t1: 21, offA: [2.4, 1.05, 2.1], offB: [-0.4, 1.12, 1.9], lookA: [0.3, 0.92, 0], lookB: [0.45, 0.95, 0], mmA: 35, mmB: 42 },
  // Hero wakes (0:20-0:33): closer three-quarter profile as eyes blink open
  { t0: 21, t1: 34, offA: [1.35, 1.38, 1.65], offB: [0.55, 1.48, 1.25], lookA: [0.52, 0.95, 0], lookB: [0.62, 0.96, 0], mmA: 46, mmB: 62 },
  // Confused look at neighboring clones & robotic inspection arm
  { t0: 34, t1: 45, offA: [-1.4, 1.65, 2.5], offB: [1.8, 1.52, 2.2], lookA: [0.1, 0.96, 0], lookB: [0.5, 1.02, 0], mmA: 30, mmB: 36 },
  // First lift (0:44-0:52): crane rises over scanner arch pass-through
  { t0: 45, t1: 54, offA: [2.2, 1.35, 3.2], offB: [-1.2, 2.95, 3.6], lookA: [0.3, 0.98, 0], lookB: [0, 0.92, 0], mmA: 28, mmB: 26, crane: true },
  // Detail on goop connector + hose pumping into his back/neck
  { t0: 54, t1: 65, offA: [0.25, 1.62, -1.35], offB: [0.85, 1.48, -1.15], lookA: [0.32, 1.06, -0.04], lookB: [0.48, 1.0, -0.02], mmA: 52, mmB: 68 },
  // Build before 1:18: tight lateral push down the line
  { t0: 65, t1: 72.7, offA: [3.2, 1.45, 1.75], offB: [1.45, 1.32, 1.5], lookA: [0.4, 0.95, 0], lookB: [0.55, 0.96, 0], mmA: 34, mmB: 48 },
  // 1:18 Climax: dramatic low-to-high overhead crane boom swing as belt & pump surge
  { t0: 72.7, t1: 84, offA: [1.1, 1.1, 2.1], offB: [-2.4, 3.1, 4.0], lookA: [0.5, 0.96, 0], lookB: [0.0, 0.9, 0], mmA: 32, mmB: 24, crane: true, rollDeg: 2.5 },
  // Post-climax recovery: close face look as he tries to sit up slightly
  { t0: 84, t1: 98, offA: [1.2, 1.44, 1.35], offB: [0.45, 1.38, 1.18], lookA: [0.62, 0.96, 0], lookB: [0.58, 0.96, 0], mmA: 54, mmB: 64 },
  // High conveyor corridor overview showing ahead + behind units
  { t0: 98, t1: 114, offA: [-3.4, 2.7, 3.8], offB: [3.0, 2.55, 3.7], lookA: [0, 0.9, 0], lookB: [0.4, 0.9, 0], mmA: 24, mmB: 28, crane: true },
  // Front-down-the-line telephoto compression
  { t0: 114, t1: 128, offA: [4.6, 1.52, 0.72], offB: [3.6, 1.42, 0.55], lookA: [0.3, 0.95, 0], lookB: [0.5, 0.95, 0], mmA: 56, mmB: 68 },
  // Valley (2:06-2:54): quiet lateral tracking, slow hypnotic passes
  { t0: 128, t1: 146, offA: [-1.5, 1.25, 2.3], offB: [1.6, 1.28, 2.2], lookA: [0.2, 0.92, 0], lookB: [0.5, 0.95, 0], mmA: 34, mmB: 38 },
  { t0: 146, t1: 162, offA: [0.95, 1.56, 1.3], offB: [0.35, 1.5, 1.2], lookA: [0.58, 0.96, 0], lookB: [0.55, 0.96, 0], mmA: 54, mmB: 66 },
  { t0: 162, t1: 176, offA: [2.6, 2.6, -2.7], offB: [-1.6, 2.2, -2.5], lookA: [0.2, 0.95, 0], lookB: [0.3, 0.95, 0], mmA: 28, mmB: 32, crane: true },
  // Rebuild toward 3:15 surge
  { t0: 176, t1: 191, offA: [-2.2, 1.35, 2.8], offB: [1.5, 1.38, 2.0], lookA: [0.3, 0.95, 0], lookB: [0.5, 0.96, 0], mmA: 28, mmB: 40 },
  // 3:15 Surge: close crane dive past scanner beam & pulsing hose
  { t0: 191, t1: 204, offA: [1.7, 2.8, 2.8], offB: [0.55, 1.34, 1.45], lookA: [0.35, 0.96, 0], lookB: [0.58, 0.96, 0], mmA: 28, mmB: 48, crane: true },
  // Outro: pulling back steadily to wide industrial vista
  { t0: 204, t1: 228, offA: [0.8, 1.42, 2.1], offB: [-3.2, 2.35, 4.4], lookA: [0.4, 0.95, 0], lookB: [0, 0.92, 0], mmA: 36, mmB: 25, crane: true },
];

export class ConveyorBeltSimulation implements RoomSimulation {
  public readonly id = 18;

  private camera!: THREE.PerspectiveCamera;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  private trays: BeltTray[] = [];
  private slatMesh!: THREE.InstancedMesh;
  private slatDummy = new THREE.Object3D();
  private rollerMeshes: THREE.Mesh[] = [];
  private legFrames: THREE.Group[] = [];
  private hallBays: {
    group: THREE.Group;
    archGlowMat: THREE.MeshBasicMaterial;
    laserBar: THREE.Mesh;
    armBase: THREE.Group;
    armUpper: THREE.Group;
    armHead: THREE.Group;
    beaconMat: THREE.MeshBasicMaterial;
  }[] = [];
  private bayCount = 4;

  private trolleyGroup = new THREE.Group();
  private hoseOuter!: DynamicTube;
  private hoseCore!: DynamicTube;
  private portConnector = new THREE.Group();
  private flecks: THREE.Mesh[] = [];
  private curvePts = Array.from({ length: 6 }, () => new THREE.Vector3());
  private curve = new THREE.CatmullRomCurve3(this.curvePts, false, 'centripetal');

  private floorGroup = new THREE.Group();
  private overheadTrack!: THREE.Mesh;
  private scannerPool!: THREE.Mesh;
  private scannerPoolMat!: THREE.MeshBasicMaterial;
  private keyLight!: THREE.DirectionalLight;
  private scannerSpot!: THREE.PointLight;
  private followLight!: THREE.PointLight;

  private crane!: RoboticCrane;
  private _camPos = new THREE.Vector3();
  private _camLook = new THREE.Vector3();
  private _bonePos = new THREE.Vector3();
  private _neckPos = new THREE.Vector3();
  private _fleckPos = new THREE.Vector3();

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x0f1319);
    scene.fog = new THREE.FogExp2(0x0f1319, 0.042);

    const hemi = new THREE.HemisphereLight(0xb8d0e8, 0x1e2228, 0.85);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xeef6ff, 1.35);
    this.keyLight.position.set(4, 7, 5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    const rimLight = new THREE.DirectionalLight(0x8fd6f0, 0.65);
    rimLight.position.set(-4, 4, -5);
    scene.add(rimLight);

    this.followLight = new THREE.PointLight(0xdaf0ff, 2.2, 9.5, 1.5);
    scene.add(this.followLight);

    this.scannerSpot = new THREE.PointLight(0x52e0ff, 2.0, 6.5, 1.6);
    scene.add(this.scannerSpot);

    const D = this.disposables;
    const mat = (color: number, roughness = 0.65, metalness = 0.35, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
      D.push(m);
      return m;
    };

    const shadowTex = createContactShadowTexture();
    D.push(shadowTex);

    // ---- Textured industrial concrete floor + hazard markings (slides with hero chunk)
    const floorCv = document.createElement('canvas');
    floorCv.width = 512;
    floorCv.height = 512;
    const fc = floorCv.getContext('2d')!;
    fc.fillStyle = '#171b22';
    fc.fillRect(0, 0, 512, 512);
    fc.strokeStyle = 'rgba(255,255,255,0.06)';
    fc.lineWidth = 2;
    fc.strokeRect(2, 2, 508, 508);
    for (let i = 0; i < 16; i++) {
      fc.fillStyle = i % 2 === 0 ? '#a88422' : '#181a1f';
      fc.fillRect(i * 32, 165, 32, 12);
      fc.fillRect(i * 32, 335, 32, 12);
    }
    const floorTex = new THREE.CanvasTexture(floorCv);
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(14, 6);
    floorTex.colorSpace = THREE.SRGBColorSpace;
    D.push(floorTex);

    const brushed = getSharedBrushedMetalTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();

    const floorGeo = new THREE.PlaneGeometry(46, 22);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughnessMap: brushed.roughnessMap,
      bumpMap: brushed.bumpMap,
      bumpScale: 0.01,
      roughness: 0.4,
      metalness: 0.18,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.floorGroup.add(floor);

    // Side safety walls / dark acoustic panels + ceiling deck + structural pilasters
    const wallGeo = new THREE.PlaneGeometry(46, 6.2);
    const wallMat = mat(0x181e26, 0.88, 0.12);
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(0, 3.1, -6.2);
    backWall.receiveShadow = true;
    this.floorGroup.add(backWall);

    const ceilGeo = new THREE.PlaneGeometry(46, 20);
    const ceil = new THREE.Mesh(ceilGeo, mat(0x10141a, 0.9, 0.15));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, 4.65, 1.5);
    this.floorGroup.add(ceil);

    const pilGeo = new THREE.BoxGeometry(0.45, 4.7, 0.38);
    const pilMat = mat(0x202733, 0.62, 0.45);
    for (let px = -20; px <= 20; px += 8) {
      const pil = new THREE.Mesh(pilGeo, pilMat);
      pil.position.set(px, 2.35, -6.02);
      pil.receiveShadow = true;
      this.floorGroup.add(pil);
    }
    addBaseboardBox(this.floorGroup, 46, 0.16, 0.08, 0, 0.08, -6.16, 0, 0x161b23, D);
    for (let px = -16; px <= 16; px += 8) {
      addElectricalOutlet(this.floorGroup, px + 1.2, 0.48, -6.17, 0);
      addAirVent(this.floorGroup, px - 1.5, 3.85, -6.17, 0, 1.45);
      addFloorCable(
        this.floorGroup,
        [
          [px + 1.2, 0.016, -6.12],
          [px + 1.6, 0.014, -4.4],
          [px + 1.0, 0.014, -2.5],
        ],
        0.016,
        D,
      );
    }

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });
    const grimeBackGeo = new THREE.PlaneGeometry(46, 0.9);
    const grimeBack = new THREE.Mesh(grimeBackGeo, grimeMat);
    grimeBack.rotation.x = -Math.PI / 2;
    grimeBack.position.set(0, 0.008, -5.75);
    this.floorGroup.add(grimeBack);

    const scannerPoolGeo = new THREE.PlaneGeometry(3.4, 3.4);
    this.scannerPoolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x45dcff,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.scannerPool = new THREE.Mesh(scannerPoolGeo, this.scannerPoolMat);
    this.scannerPool.rotation.x = -Math.PI / 2;
    this.scannerPool.position.set(0, 0.01, 0);
    scene.add(this.scannerPool);
    D.push(ceilGeo, pilGeo, grimeMat, grimeBackGeo, scannerPoolGeo, this.scannerPoolMat);

    const overheadTrackGeo = new THREE.BoxGeometry(46, 0.14, 0.22);
    const darkSteel = mat(0x232933, 0.45, 0.75);
    const brightSteel = mat(0x7c8694, 0.35, 0.8);
    const safetyYellow = mat(0xc7921e, 0.55, 0.25);
    const trayPadMat = mat(0x282e38, 0.86, 0.08);

    this.overheadTrack = new THREE.Mesh(overheadTrackGeo, darkSteel);
    this.overheadTrack.position.set(0, 2.75, -0.04);
    this.floorGroup.add(this.overheadTrack);

    // Conveyor bed frame rails (continuous moving along floorGroup)
    const railGeo = new THREE.BoxGeometry(46, 0.14, 0.08);
    [-0.56, 0.56].forEach((z) => {
      const rail = new THREE.Mesh(railGeo, darkSteel);
      rail.position.set(0, BELT_Y - 0.06, z);
      rail.castShadow = true;
      rail.receiveShadow = true;
      this.floorGroup.add(rail);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(46, 0.025, 0.02), safetyYellow);
      trim.position.set(0, BELT_Y - 0.01, z + (z > 0 ? 0.042 : -0.042));
      this.floorGroup.add(trim);
      D.push(trim.geometry);
    });
    const bedDeck = new THREE.Mesh(new THREE.BoxGeometry(46, 0.05, 1.04), mat(0x161a20, 0.8, 0.4));
    bedDeck.position.set(0, BELT_Y - 0.045, 0);
    this.floorGroup.add(bedDeck);
    scene.add(this.floorGroup);
    D.push(floorGeo, floorMat, wallGeo, overheadTrackGeo, railGeo, bedDeck.geometry);

    // Support legs & guide rollers snapped modulo 2.4m
    const legGeo = new THREE.BoxGeometry(0.11, BELT_Y - 0.06, 0.11);
    const crossGeo = new THREE.BoxGeometry(0.08, 0.08, 1.12);
    const rollerGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.04, 14);
    rollerGeo.rotateX(Math.PI / 2);
    D.push(legGeo, crossGeo, rollerGeo);
    for (let i = 0; i < 14; i++) {
      const lg = new THREE.Group();
      [-0.52, 0.52].forEach((z) => {
        const post = new THREE.Mesh(legGeo, darkSteel);
        post.position.set(0, (BELT_Y - 0.06) * 0.5, z);
        post.castShadow = true;
        lg.add(post);
      });
      const cross = new THREE.Mesh(crossGeo, darkSteel);
      cross.position.set(0, 0.25, 0);
      lg.add(cross);
      const roller = new THREE.Mesh(rollerGeo, brightSteel);
      roller.position.set(0, BELT_Y - 0.08, 0);
      lg.add(roller);
      this.rollerMeshes.push(roller);
      scene.add(lg);
      this.legFrames.push(lg);
    }

    // ---- Instanced Belt Slats (strictly synced with beltDist(t))
    const slatGeo = new THREE.BoxGeometry(0.28, 0.024, 1.02);
    const slatMat = mat(0x2a303a, 0.78, 0.35);
    this.slatMesh = new THREE.InstancedMesh(slatGeo, slatMat, SLAT_COUNT);
    this.slatMesh.receiveShadow = true;
    this.slatMesh.frustumCulled = false;
    scene.add(this.slatMesh);
    D.push(slatGeo);

    // ---- Stationary Modular Inspection Bays (Scanner Arches + Robotic Assembly Arms)
    const archPillarGeo = new THREE.BoxGeometry(0.22, 2.55, 0.22);
    const archHeaderGeo = new THREE.BoxGeometry(0.36, 0.34, 2.24);
    const stripGeo = new THREE.BoxGeometry(0.08, 0.04, 1.65);
    const armSegGeo = new THREE.BoxGeometry(0.14, 0.72, 0.14);
    const armHeadGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.22, 16);
    const ceilingLampGeo = new THREE.BoxGeometry(3.2, 0.06, 0.22);
    const ceilingLampMat = new THREE.MeshBasicMaterial({ color: 0xdff2ff });
    D.push(archPillarGeo, archHeaderGeo, stripGeo, armSegGeo, armHeadGeo, ceilingLampGeo, ceilingLampMat);

    for (let i = 0; i < this.bayCount; i++) {
      const g = new THREE.Group();
      [-1.02, 1.02].forEach((z) => {
        const p = new THREE.Mesh(archPillarGeo, darkSteel);
        p.position.set(0, 1.275, z);
        p.castShadow = true;
        g.add(p);
      });
      const header = new THREE.Mesh(archHeaderGeo, darkSteel);
      header.position.set(0, 2.48, 0);
      header.castShadow = true;
      g.add(header);

      const archGlowMat = new THREE.MeshBasicMaterial({ color: 0x35c9eb });
      D.push(archGlowMat);
      const laserBar = new THREE.Mesh(stripGeo, archGlowMat);
      laserBar.position.set(0, 2.28, 0);
      g.add(laserBar);

      const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffaa33 });
      D.push(beaconMat);
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 12), beaconMat);
      beacon.position.set(0, 2.7, 0.85);
      g.add(beacon);
      D.push(beacon.geometry);

      // Articulated robotic QC inspection arm mounted beside conveyor
      const armBase = new THREE.Group();
      armBase.position.set(1.6, 0.0, -1.25);
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.15, 16), darkSteel);
      ped.position.y = 0.575;
      armBase.add(ped);
      D.push(ped.geometry);

      const armUpper = new THREE.Group();
      armUpper.position.set(0, 1.15, 0);
      const upperMesh = new THREE.Mesh(armSegGeo, safetyYellow);
      upperMesh.position.y = 0.36;
      armUpper.add(upperMesh);

      const armHead = new THREE.Group();
      armHead.position.set(0, 0.72, 0);
      const foreMesh = new THREE.Mesh(armSegGeo, brightSteel);
      foreMesh.position.set(0, 0.12, 0.24);
      foreMesh.rotation.x = Math.PI * 0.42;
      armHead.add(foreMesh);
      const sensor = new THREE.Mesh(armHeadGeo, darkSteel);
      sensor.position.set(0, 0.04, 0.56);
      armHead.add(sensor);
      armUpper.add(armHead);
      armBase.add(armUpper);
      g.add(armBase);

      // Overhead factory lamp tube
      const lamp = new THREE.Mesh(ceilingLampGeo, ceilingLampMat);
      lamp.position.set(3.5, 4.15, 0);
      g.add(lamp);

      scene.add(g);
      this.hallBays.push({ group: g, archGlowMat, laserBar, armBase, armUpper, armHead, beaconMat });
    }

    // ---- Product Pallets + Real ManActor Bodies
    const trayBaseGeo = new THREE.BoxGeometry(1.96, 0.055, 0.78);
    const bolsterGeo = new THREE.BoxGeometry(0.28, 0.05, 0.32);
    const sideGuardGeo = new THREE.BoxGeometry(1.4, 0.075, 0.04);
    const trayShadowGeo = new THREE.PlaneGeometry(2.05, 0.92);
    const trayShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    D.push(trayBaseGeo, bolsterGeo, sideGuardGeo, trayShadowGeo, trayShadowMat);

    for (let i = 0; i < TRAY_COUNT; i++) {
      const isHero = i === HERO_INDEX;
      const g = new THREE.Group();
      const base = new THREE.Mesh(trayBaseGeo, darkSteel);
      base.position.y = BELT_Y + 0.028;
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);

      const pad = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.022, 0.7), trayPadMat);
      pad.position.y = BELT_Y + 0.062;
      pad.receiveShadow = true;
      g.add(pad);
      D.push(pad.geometry);

      const headRest = new THREE.Mesh(bolsterGeo, trayPadMat);
      headRest.position.set(0.68, TRAY_TOP_Y + 0.025, 0);
      g.add(headRest);

      [-0.35, 0.35].forEach((z) => {
        const guard = new THREE.Mesh(sideGuardGeo, isHero ? safetyYellow : brightSteel);
        guard.position.set(-0.05, BELT_Y + 0.065, z);
        g.add(guard);
      });

      const sh = new THREE.Mesh(trayShadowGeo, trayShadowMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = TRAY_TOP_Y + 0.004;
      g.add(sh);

      const supineOuter = new THREE.Group();
      const supineWrapper = new THREE.Group();
      // Rotate -90deg around Y so supine head (-Z local) points +X along the belt
      supineWrapper.rotation.order = 'YXZ';
      supineWrapper.rotation.set(-Math.PI / 2, -Math.PI / 2, 0);
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: !isHero,
        cloneMaterials: isHero,
        lotty: true,
        modelSlot: 'lotty',
      });
      actor.root.position.set(0, -CENTERED_SUPINE_HALF_LEN, 0);
      supineWrapper.add(actor.root);
      supineOuter.add(supineWrapper);
      supineOuter.position.set(-0.04, BODY_SUPINE_Y, 0);
      g.add(supineOuter);

      scene.add(g);
      this.trays.push({
        group: g,
        supineOuter,
        actor,
        isHero,
        offsetX: (i - HERO_INDEX) * TRAY_SPACING,
        seed: 1800 + i * 17,
      });
    }

    // ---- Overhead Rail Carriage + Bone-Tracked Goop Hose
    const trolleyBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.34), safetyYellow);
    trolleyBody.position.set(0, 2.66, -0.04);
    this.trolleyGroup.add(trolleyBody);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.24, 18), darkSteel);
    nozzle.position.set(0, 2.48, -0.04);
    this.trolleyGroup.add(nozzle);
    const nozzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 8, 20), brightSteel);
    nozzleRing.rotation.x = Math.PI / 2;
    nozzleRing.position.set(0, 2.38, -0.04);
    this.trolleyGroup.add(nozzleRing);
    scene.add(this.trolleyGroup);
    D.push(trolleyBody.geometry, nozzle.geometry, nozzleRing.geometry);

    // Connector cap seated at hero's upper torso / chest port
    const capMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.06, 0.045, 20), brightSteel);
    const ledMat = new THREE.MeshBasicMaterial({ color: 0x52f2ff });
    const capLed = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), ledMat);
    capLed.position.set(0, 0.028, 0.032);
    this.portConnector.add(capMesh, capLed);
    scene.add(this.portConnector);
    D.push(capMesh.geometry, capLed.geometry, ledMat);

    const hoseOuterMat = new THREE.MeshPhysicalMaterial({
      color: 0xd0f5ff,
      roughness: 0.16,
      transparent: true,
      opacity: 0.18,
      clearcoat: 1.0,
      depthWrite: false,
    });
    const hoseCoreMat = new THREE.MeshPhysicalMaterial({
      color: 0x16b8cc,
      roughness: 0.38,
      emissive: 0x0a7284,
      emissiveIntensity: 0.85,
    });
    D.push(hoseOuterMat, hoseCoreMat);
    this.hoseCore = new DynamicTube(hoseCoreMat);
    this.hoseOuter = new DynamicTube(hoseOuterMat);
    this.hoseCore.mesh.castShadow = true;
    this.hoseOuter.mesh.renderOrder = 4;
    scene.add(this.hoseCore.mesh, this.hoseOuter.mesh);

    const fleckGeo = new THREE.SphereGeometry(1, 8, 8);
    const fleckMat = new THREE.MeshBasicMaterial({ color: 0xc2fbff });
    D.push(fleckGeo, fleckMat);
    for (let i = 0; i < 24; i++) {
      const f = new THREE.Mesh(fleckGeo, fleckMat);
      f.frustumCulled = false;
      scene.add(f);
      this.flecks.push(f);
    }

    // ---- One-Take Continuous RoboticCrane (relative to heroX)
    this.crane = new RoboticCrane(
      [0, 0.55, 6.4],
      [
        { t: 0, pos: [-2.4, 3.0, 4.4], look: [0.3, 0.92, 0], mm: 25 },
        { t: 16, pos: [1.4, 1.48, 2.7], look: [0.45, 0.95, 0], mm: 34 },
        { t: 32, pos: [0.65, 1.38, 1.55], look: [0.6, 0.96, 0], mm: 50 },
        { t: 50, pos: [-1.8, 2.4, 3.3], look: [0.2, 0.95, 0], mm: 30 },
        { t: 66, pos: [1.2, 1.25, 2.2], look: [0.5, 0.95, 0], mm: 42 },
        { t: 78, pos: [-2.2, 3.1, 3.9], look: [0.1, 0.92, 0], mm: 24, rollDeg: 2.0 },
        { t: 96, pos: [1.1, 1.4, 1.95], look: [0.55, 0.96, 0], mm: 48 },
        { t: 126, pos: [-2.0, 1.85, 3.1], look: [0.3, 0.94, 0], mm: 32 },
        { t: 152, pos: [1.3, 1.55, 1.85], look: [0.52, 0.96, 0], mm: 46 },
        { t: 178, pos: [-1.7, 2.6, 3.4], look: [0.25, 0.94, 0], mm: 28 },
        { t: 195, pos: [1.4, 1.38, 2.3], look: [0.5, 0.95, 0], mm: 38 },
        { t: 227.8, pos: [-2.8, 2.35, 4.3], look: [0, 0.92, 0], mm: 25 },
      ],
      { limits: { minReach: 1.8, maxReach: 9.2, maxLiftDeg: 58, maxSwingDeg: 110 } },
    );

    camera.position.set(-2.4, 2.8, 4.2);
    camera.lookAt(0.2, 0.95, 0);
  }

  onAssetsChanged(assets: AssetStore): void {
    this.trays.forEach((tr) => tr.actor.rebuildVisual(this.maxAniso));
    void assets;
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const dist = beltDist(t);
    const speed = beltSpeed(t);
    const heroX = dist;

    // Anchor conveyor corridor & lights around heroX
    const chunkX = Math.round(heroX / 4.0) * 4.0;
    this.floorGroup.position.x = chunkX;
    this.keyLight.position.set(heroX + 4, 7, 5);
    this.keyLight.target.position.set(heroX, 0.9, 0);
    this.keyLight.target.updateMatrixWorld();

    this.followLight.position.set(heroX + 0.5, 2.75, 1.2);
    this.followLight.intensity = 2.0 + song.intensity * 1.1 + song.climaxFactor * 1.6;

    // Support legs & rollers tiled cleanly every 2.4m
    const legSpan = 2.4 * this.legFrames.length;
    for (let i = 0; i < this.legFrames.length; i++) {
      const lx = wrapAround(i * 2.4, heroX, legSpan);
      this.legFrames[i].position.x = lx;
      this.rollerMeshes[i].rotation.z = -dist / 0.06;
    }

    // Belt slats move at exact `dist` so trays never slip
    const slatSpan = SLAT_PITCH * SLAT_COUNT;
    for (let i = 0; i < SLAT_COUNT; i++) {
      const sx = wrapAround(dist + i * SLAT_PITCH, heroX, slatSpan);
      this.slatDummy.position.set(sx, BELT_Y - 0.012, 0);
      this.slatDummy.updateMatrix();
      this.slatMesh.setMatrixAt(i, this.slatDummy.matrix);
    }
    this.slatMesh.instanceMatrix.needsUpdate = true;

    // Stationary inspection bays snapped to world multiples of BAY_SPACING
    const baySpan = BAY_SPACING * this.bayCount;
    let nearestScannerX = heroX;
    let nearestDist = 999;
    for (let i = 0; i < this.bayCount; i++) {
      const bx = wrapAround(i * BAY_SPACING + 4.5, heroX, baySpan);
      const bay = this.hallBays[i];
      bay.group.position.x = bx;
      const proximity = Math.exp(-Math.pow((heroX - bx) / 1.4, 2));
      const scanColor = song.climaxFactor > 0.35 ? 0x9cf6ff : 0x35c9eb;
      bay.archGlowMat.color.setHex(scanColor);
      bay.laserBar.position.z = Math.sin(t * 2.4 + i) * 0.14;
      bay.beaconMat.color.setHex(
        song.beatPulse > 0.45 && !song.isSilence ? 0xffd26a : 0x995a14,
      );
      const armReachAngle = 0.32 + proximity * 0.45 + Math.sin(t * 1.1 + i * 2) * 0.14;
      bay.armBase.rotation.y = Math.sin(t * 0.65 + i) * 0.25 + (heroX - bx) * 0.12;
      bay.armUpper.rotation.x = armReachAngle;
      bay.armHead.rotation.x = -0.35 - proximity * 0.25;
      if (Math.abs(heroX - bx) < nearestDist) {
        nearestDist = Math.abs(heroX - bx);
        nearestScannerX = bx;
      }
    }
    this.scannerSpot.position.set(nearestScannerX, 2.25, 0.2);
    this.scannerSpot.intensity = 1.6 + song.climaxFactor * 2.8 + song.beatPulse * 0.9;
    this.scannerPool.position.set(nearestScannerX, 0.012, 0);
    this.scannerPoolMat.opacity = clamp01(0.14 + song.climaxFactor * 0.2 + song.beatPulse * 0.08);

    // ---- Pose Hero (wakes early at 0:20, looks around confused while riding the belt)
    // and Dormant Clone Trays
    const wake = smoothstep(18, 28, t);
    const alert = smoothstep(28, 46, t);
    const strain = song.climaxFactor + song.surgeFactor * 0.55;
    const lookSweep =
      Math.sin(t * 0.68) * 32 * alert +
      Math.sin(t * 1.55) * 14 * song.climaxFactor;
    const liftLookUp = -10 * wake - 8 * strain;

    for (let i = 0; i < this.trays.length; i++) {
      const tr = this.trays[i];
      tr.group.position.x = heroX + tr.offsetX;

      if (tr.isHero) {
        const reach =
          wake * (0.08 + 0.12 * Math.max(0, Math.sin(t * 0.9)) + strain * 0.16);
        tr.actor.setPose(
          {
            supineAmount: 0,
            eyeClosed: 1 - wake * 1.15 - strain * 0.15,
            browExpr: wake * 0.45 + strain * 0.4,
            jawDeg: song.peakWindowFactor * 5 + wake * 1.5,
            spineArchDeg: wake * 3.5 + strain * 9,
            headPitchDeg: liftLookUp + Math.sin(t * 1.1) * 4 * wake,
            headYawDeg: lookSweep,
            headRollDeg: Math.sin(t * 0.52) * 8 * wake,
            handReach: reach,
            breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.25 + strain * 0.3,
            idleSeed: tr.seed,
            idleStyle: 'sleep',
            idleAmount: 1 - wake,
          },
          song.isSilence ? 0 : dt,
        );
      } else {
        tr.actor.setPose(
          {
            supineAmount: 0,
            eyeClosed: 1,
            headPitchDeg: 4,
            headYawDeg: Math.sin(tr.seed + t * 0.12) * 6,
            breath: song.isSilence ? 0 : 0.15 + song.beatPulse * 0.08,
            brightness: 0.85 - song.valleyFactor * 0.22,
            idleSeed: tr.seed,
            idleStyle: 'sleep',
            idleAmount: 1,
          },
          song.isSilence ? 0 : dt,
        );
      }
    }

    // ---- Overhead Rail Carriage & Bone-Tracked Goop Hose
    const heroTray = this.trays[HERO_INDEX];
    heroTray.group.updateMatrixWorld(true);
    const chestPos =
      heroTray.actor.getBoneWorldPosition('spine_04', this._bonePos) ??
      heroTray.actor.getBoneWorldPosition('spine_03', this._bonePos) ??
      this._bonePos.set(heroX + 0.32, 0.98, 0);
    const neckPos =
      heroTray.actor.getBoneWorldPosition('neck_01', this._neckPos) ??
      this._neckPos.set(heroX + 0.46, 0.99, 0);

    // Seat connector cleanly on top of his upper torso / collar area
    this.portConnector.position.set(
      THREE.MathUtils.lerp(chestPos.x, neckPos.x, 0.35),
      Math.max(BODY_SUPINE_Y + 0.08, chestPos.y + 0.095),
      chestPos.z,
    );

    const trolleyLag = -Math.min(0.32, speed * 0.14) + Math.sin(t * 0.8) * 0.04;
    this.trolleyGroup.position.x = heroX + trolleyLag;
    const nozzleTipX = this.trolleyGroup.position.x;
    const nozzleTipY = 2.37;

    const sag = Math.sin(t * 1.4) * 0.03 * (1 + strain);
    const pts = this.curvePts;
    pts[0].set(this.portConnector.position.x, this.portConnector.position.y + 0.02, this.portConnector.position.z);
    pts[1].set(this.portConnector.position.x - 0.14, this.portConnector.position.y + 0.28, -0.12);
    pts[2].set(heroX - 0.32, 1.38 + sag, -0.22);
    pts[3].set(heroX - 0.25, 1.78 + sag * 0.7, -0.18);
    pts[4].set(nozzleTipX - 0.06, 2.12, -0.09);
    pts[5].set(nozzleTipX, nozzleTipY, -0.04);

    const pump = t * 0.45 + smoothstep(71, 83, t) * 2.2 + smoothstep(190, 200, t) * 1.1;
    const amp = 0.65 + song.beatPulse * 0.45 + song.climaxFactor * 0.85 + song.surgeFactor * 0.45;
    const pulses = [0, 1, 2, 3].map((k) => 1 - ((pump + k / 4) % 1));
    const swell = (u: number) => {
      let s = 0;
      for (const p of pulses) {
        const d = (u - p) / 0.065;
        s += Math.exp(-d * d);
      }
      return s * amp * smoothstep(0, 0.06, u) * smoothstep(1, 0.94, u);
    };
    this.hoseCore.update(this.curve, (u) => 0.026 + swell(u) * 0.017);
    this.hoseOuter.update(this.curve, (u) => 0.039 + swell(u) * 0.012);

    for (let i = 0; i < this.flecks.length; i++) {
      const u = 1 - ((t * 0.48 + i / this.flecks.length + smoothstep(71, 83, t) * 1.8) % 1);
      this.curve.getPoint(u, this._fleckPos);
      const a = i * 2.4 + t * 0.9;
      this.flecks[i].position.set(
        this._fleckPos.x + Math.cos(a) * 0.025,
        this._fleckPos.y + Math.sin(a) * 0.025,
        this._fleckPos.z + Math.sin(a * 1.5) * 0.018,
      );
      this.flecks[i].scale.setScalar(0.0055 + (i % 3) * 0.0018 + song.climaxFactor * 0.0025);
    }

    // ---- Camera: Sequence Shots & Continuous RoboticCrane One-Take
    let mm = 32;
    let rollDeg = 0;

    if (cameraMode === 'one-take') {
      const state = this.crane.evaluate(t, this._camPos, this._camLook);
      this.camera.position.set(heroX + this._camPos.x, this._camPos.y, this._camPos.z);
      this._camLook.x += heroX;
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
        heroX + THREE.MathUtils.lerp(shot.offA[0], shot.offB[0], u),
        THREE.MathUtils.lerp(shot.offA[1], shot.offB[1], u),
        THREE.MathUtils.lerp(shot.offA[2], shot.offB[2], u),
      );
      if (shot.crane) {
        this._camPos.y += Math.sin(rawU * Math.PI) * 0.22;
      }
      this._camLook.set(
        heroX + THREE.MathUtils.lerp(shot.lookA[0], shot.lookB[0], u),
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
      mm = Math.min(180, mm * evaluateCrashZoomMultiplier(t, CONVEYOR_CRASH_ZOOMS));
    }
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._camLook),
      aperture: 0.08,
      exposure: 1.06 + song.climaxFactor * 0.14,
    };
  }

  dispose(): void {
    this.hoseOuter.dispose();
    this.hoseCore.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.trays = [];
    this.hallBays = [];
    this.legFrames = [];
    this.rollerMeshes = [];
    this.flecks = [];
  }
}
