import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { RoboticCrane } from '../engine/craneRig';
import { ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedMasonryStoneTextures,
  getSharedScuffedTileTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';

/**
 * 19. VENDING MACHINE
 *
 * Giant glass-front vending machine inside a lit late-night concrete alcove.
 * Nine Lottys occupy a 3x3 grid of stocked bays (A1..C3), chilling with
 * distinct idles behind clear glass. Around 0:45 the illuminated keypad selects
 * center bay B2; the silver helical coil spins him forward into the clear
 * front drop channel so at 1:18 he drops cleanly into the bottom pickup bin,
 * pushes open the hinged delivery flap, and steps onto the room floor while
 * the other eight Lottys watch from behind the glass.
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
}

const SEQ_SHOTS: VendingShot[] = [
  // Opening high robotic crane down onto full giant glowing vending machine
  { t0: 0, t1: 11, posA: [-3.2, 5.2, 7.6], posB: [0.4, 3.1, 6.2], lookA: [0, 2.9, -0.3], lookB: [-0.2, 2.8, -0.3], mmA: 24, mmB: 28, crane: true },
  // Horizontal pan across Row A behind the glass
  { t0: 11, t1: 21, posA: [-1.8, 4.65, 2.55], posB: [1.1, 4.65, 2.55], lookA: [-1.1, 4.6, -0.35], lookB: [0.45, 4.6, -0.35], mmA: 38, mmB: 42 },
  // Closer framing on B2 Hero chilling in center bay
  { t0: 21, t1: 33, posA: [-1.25, 3.35, 2.4], posB: [-0.15, 3.32, 1.95], lookA: [-0.35, 3.28, -0.35], lookB: [-0.35, 3.32, -0.35], mmA: 48, mmB: 60 },
  // Low wide looking up the 3x3 bay grid
  { t0: 33, t1: 44, posA: [2.2, 0.9, 4.8], posB: [-1.6, 1.25, 4.6], lookA: [-0.15, 3.1, -0.3], lookB: [-0.25, 3.1, -0.3], mmA: 25, mmB: 28 },
  // First lift (0:44-0:52): push onto illuminated keypad & LED readout selecting B2
  { t0: 44, t1: 53, posA: [2.4, 2.6, 2.9], posB: [1.35, 2.92, 1.85], lookA: [1.22, 2.82, 0.56], lookB: [1.22, 2.88, 0.56], mmA: 36, mmB: 54 },
  // Medium angle across B-row as helical coil engages behind Hero
  { t0: 53, t1: 65, posA: [-1.9, 3.45, 2.6], posB: [-0.85, 3.42, 2.05], lookA: [-0.35, 3.25, -0.35], lookB: [-0.35, 3.22, -0.25], mmA: 42, mmB: 52 },
  // Build before 1:18: slight high diagonal anticipating the dispense
  { t0: 65, t1: 73, posA: [1.5, 4.1, 3.8], posB: [0.45, 3.55, 2.7], lookA: [-0.35, 3.1, -0.2], lookB: [-0.35, 2.95, 0.05], mmA: 30, mmB: 38, crane: true },
  // 1:18 Climax: crane follows B2 sliding off shelf, dropping down chute into pickup bin
  { t0: 73, t1: 83, posA: [1.25, 3.35, 3.25], posB: [1.35, 1.15, 2.85], lookA: [-0.35, 2.85, 0.15], lookB: [-0.35, 0.88, 0.45], mmA: 32, mmB: 35, crane: true, rollDeg: 2.0 },
  // 1:23-1:38: Low floor angle watching pickup flap swing open & Hero step out onto floor
  { t0: 83, t1: 98, posA: [-1.75, 0.85, 3.2], posB: [1.55, 1.15, 3.1], lookA: [-0.35, 0.72, 0.85], lookB: [-0.35, 0.82, 1.35], mmA: 32, mmB: 36 },
  // Wide room reset: Hero standing outside next to the remaining 8 trapped Lottys
  { t0: 98, t1: 115, posA: [-3.4, 3.5, 6.4], posB: [2.8, 2.5, 5.8], lookA: [-0.2, 2.4, 0.1], lookB: [-0.25, 2.2, 0.2], mmA: 24, mmB: 28, crane: true },
  // Close-up of Hero outside glancing back up at his empty B2 slot
  { t0: 115, t1: 128, posA: [-1.45, 1.25, 2.65], posB: [-0.75, 1.18, 2.42], lookA: [-0.35, 1.05, 1.4], lookB: [-0.35, 1.08, 1.3], mmA: 46, mmB: 58 },
  // Valley (2:06-2:54): quiet chilling outside while Row C & Row A watch passively
  { t0: 128, t1: 146, posA: [1.8, 1.8, 4.4], posB: [-1.9, 1.75, 4.2], lookA: [-0.3, 2.0, 0.3], lookB: [-0.25, 1.9, 0.3], mmA: 30, mmB: 34 },
  { t0: 146, t1: 162, posA: [-1.95, 3.1, 3.4], posB: [1.4, 2.85, 3.3], lookA: [-0.35, 2.6, -0.3], lookB: [0.1, 2.4, 0.1], mmA: 36, mmB: 42 },
  { t0: 162, t1: 176, posA: [2.4, 4.6, 5.1], posB: [-2.2, 4.1, 5.3], lookA: [-0.2, 2.3, 0.2], lookB: [-0.25, 2.1, 0.2], mmA: 26, mmB: 30, crane: true },
  // Rebuild toward 3:15 surge
  { t0: 176, t1: 191, posA: [-2.3, 1.45, 4.6], posB: [1.5, 1.4, 3.8], lookA: [-0.35, 1.45, 0.5], lookB: [-0.25, 1.6, 0.4], mmA: 28, mmB: 36 },
  // 3:15 Surge: keypad flashes again + secondary coils hum while Hero chills outside
  { t0: 191, t1: 204, posA: [2.2, 2.9, 3.6], posB: [-1.5, 2.1, 3.4], lookA: [0.4, 2.4, 0.2], lookB: [-0.35, 1.4, 0.8], mmA: 32, mmB: 34, crane: true },
  // Outro clean wide pull-back
  { t0: 204, t1: 228, posA: [0.6, 1.9, 4.8], posB: [-3.1, 3.6, 7.2], lookA: [-0.2, 2.2, 0.2], lookB: [-0.1, 2.7, -0.1], mmA: 28, mmB: 24, crane: true },
];

function paintSlotTagCanvas(code: string, price: string, active: boolean): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 96;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = active ? '#14332a' : '#10141c';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = active ? '#49f7b6' : '#3a4659';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = active ? '#8cffd4' : '#d8e3f0';
  ctx.font = 'bold 42px monospace';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 22, 50);
  ctx.fillStyle = active ? '#ffe27a' : '#7ea8cc';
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

  private bays: BaySlot[] = [];
  private flapPivot = new THREE.Group();
  private screenCtx!: CanvasRenderingContext2D;
  private screenTex!: THREE.CanvasTexture;
  private lastScreenMsg = '';
  private b2TagActive = false;
  private keypadMats: THREE.MeshBasicMaterial[] = [];

  private cabinetGlowLight!: THREE.PointLight;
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

    scene.background = new THREE.Color(0x0f1218);
    scene.fog = new THREE.FogExp2(0x0f1218, 0.036);

    const hemi = new THREE.HemisphereLight(0xc2d5ea, 0x1c2028, 0.95);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xf6f9ff, 1.45);
    this.keyLight.position.set(4.5, 8.2, 6.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    const rim = new THREE.DirectionalLight(0x88bfff, 0.65);
    rim.position.set(-5, 5, 4);
    scene.add(rim);

    this.cabinetGlowLight = new THREE.PointLight(0xeef6ff, 4.2, 8.5, 1.2);
    this.cabinetGlowLight.position.set(-0.35, 3.2, 0.25);
    scene.add(this.cabinetGlowLight);

    this.binLight = new THREE.PointLight(0xaeeeff, 1.8, 3.5, 1.4);
    this.binLight.position.set(-0.35, 0.72, 0.35);
    scene.add(this.binLight);

    const D = this.disposables;
    const mat = (color: number, roughness = 0.55, metalness = 0.35, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
      D.push(m);
      return m;
    };

    const shadowTex = createContactShadowTexture();
    D.push(shadowTex);
    const tileSet = getSharedScuffedTileTextures(this.maxAniso);
    const masonrySet = getSharedMasonryStoneTextures(this.maxAniso);
    const brushedSet = getSharedBrushedMetalTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();

    // ---- Scuffed dark terrazzo concrete tile floor catching cabinet reflections
    const floorGeo = new THREE.PlaneGeometry(24, 20);
    const floorMat = new THREE.MeshStandardMaterial({
      map: tileSet.map,
      roughnessMap: tileSet.roughnessMap,
      bumpMap: tileSet.bumpMap,
      bumpScale: 0.012,
      color: 0x262d38,
      roughness: 0.38,
      metalness: 0.16,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    D.push(floorGeo, floorMat);

    // ---- Concrete masonry alcove walls, baseboards, corner grime, and ceiling
    const wallMat = new THREE.MeshStandardMaterial({
      map: masonrySet.map,
      roughnessMap: masonrySet.roughnessMap,
      bumpMap: masonrySet.bumpMap,
      bumpScale: 0.025,
      color: 0x272e3a,
      roughness: 0.88,
      metalness: 0.06,
    });
    D.push(wallMat);

    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(24, 9), wallMat);
    backWall.position.set(0, 4.5, -2.5);
    backWall.receiveShadow = true;
    scene.add(backWall);
    D.push(backWall.geometry);

    [-6.2, 6.2].forEach((x) => {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(16, 9), wallMat);
      side.position.set(x, 4.5, 2.5);
      side.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      side.receiveShadow = true;
      scene.add(side);
      D.push(side.geometry);
    });

    const alcoveCeil = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), mat(0x12161d, 0.9, 0.08));
    alcoveCeil.rotation.x = Math.PI / 2;
    alcoveCeil.position.set(0, 7.15, 2.0);
    scene.add(alcoveCeil);
    D.push(alcoveCeil.geometry);

    const baseTrimMat = mat(0x101319, 0.65, 0.2);
    const backBase = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.16, 0.06), baseTrimMat);
    backBase.position.set(0, 0.08, -2.47);
    scene.add(backBase);
    [-6.17, 6.17].forEach((bx) => {
      const sb = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 12), baseTrimMat);
      sb.position.set(bx, 0.08, 2.5);
      scene.add(sb);
      D.push(sb.geometry);
    });
    D.push(backBase.geometry);

    // Corner grime & wall-floor wear decals
    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    D.push(grimeMat);
    const backGrime = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 0.85), grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.004, -2.08);
    scene.add(backGrime);
    D.push(backGrime.geometry);

    // Recessed overhead alcove light fixtures + conduits
    const housingMat = mat(0x1d232c, 0.45, 0.65, {
      roughnessMap: brushedSet.roughnessMap,
      bumpMap: brushedSet.bumpMap,
      bumpScale: 0.008,
    });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xe6f2ff });
    const lampGeo = new THREE.BoxGeometry(3.8, 0.08, 0.25);
    const housingGeo = new THREE.BoxGeometry(4.0, 0.1, 0.42);
    const rodGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.45, 8);
    D.push(housingMat, lampMat, lampGeo, housingGeo, rodGeo);
    [-2.4, 2.4].forEach((x) => {
      const hood = new THREE.Mesh(housingGeo, housingMat);
      hood.position.set(x, 6.86, 1.8);
      const bar = new THREE.Mesh(lampGeo, lampMat);
      bar.position.set(x, 6.8, 1.8);
      const rod = new THREE.Mesh(rodGeo, housingMat);
      rod.position.set(x, 7.05, 1.8);
      scene.add(hood, bar, rod);
    });

    // Practical power conduit & junction box running down back alcove wall
    const pipeMat = mat(0x313946, 0.42, 0.78, {
      roughnessMap: brushedSet.roughnessMap,
    });
    const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 7.1, 10), pipeMat);
    conduit.position.set(2.25, 3.55, -2.44);
    const jBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.14), pipeMat);
    jBox.position.set(2.25, 1.35, -2.42);
    const powerCord = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.65, 8), mat(0x0b0d12, 0.7, 0.1));
    powerCord.rotation.x = Math.PI / 2;
    powerCord.position.set(1.85, 0.35, -1.7);
    scene.add(conduit, jBox, powerCord);
    D.push(conduit.geometry, jBox.geometry, powerCord.geometry);

    // ---- Giant Vending Machine Structure (brushed steel & powder-coat patina, zero logos)
    const shellMat = mat(0x1d232e, 0.34, 0.72, {
      roughnessMap: brushedSet.roughnessMap,
      bumpMap: brushedSet.bumpMap,
      bumpScale: 0.008,
    });
    const innerMat = mat(0x2d3544, 0.52, 0.45);
    const chromeMat = mat(0xcfd7e3, 0.2, 0.92, {
      roughnessMap: brushedSet.roughnessMap,
      bumpMap: brushedSet.bumpMap,
      bumpScale: 0.005,
    });
    const shelfMat = mat(0x3a4352, 0.3, 0.78, {
      roughnessMap: brushedSet.roughnessMap,
    });
    const chuteMat = mat(0x13171f, 0.62, 0.45);

    // Grounding contact shadow + soft floor bounce glow pools under vending machine
    const cabShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 2.55),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.76, depthWrite: false }),
    );
    cabShadow.rotation.x = -Math.PI / 2;
    cabShadow.position.set(0, 0.005, -0.18);
    scene.add(cabShadow);
    const cabGlowPool = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 3.2),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        color: 0xaad8ff,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    cabGlowPool.rotation.x = -Math.PI / 2;
    cabGlowPool.position.set(-0.35, 0.006, 1.35);
    scene.add(cabGlowPool);
    D.push(cabShadow.geometry, cabShadow.material, cabGlowPool.geometry, cabGlowPool.material);

    const machine = new THREE.Group();
    scene.add(machine);

    // Back cabinet wall
    const cabBack = new THREE.Mesh(new THREE.BoxGeometry(3.52, 6.35, 0.16), shellMat);
    cabBack.position.set(0, 3.175, -1.04);
    cabBack.castShadow = true;
    cabBack.receiveShadow = true;
    machine.add(cabBack);

    // Interior illuminated liner behind shelves
    const innerBack = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 4.55), mat(0x2f3a4c, 0.68, 0.15, { emissive: 0x162234, emissiveIntensity: 0.7 }));
    innerBack.position.set(-0.35, 3.42, -0.94);
    machine.add(innerBack);

    // Left / right / top cabinet walls & center mullion dividing bays from keypad column
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 6.35, 1.72), shellMat);
    leftWall.position.set(-1.67, 3.175, -0.2);
    leftWall.castShadow = true;
    machine.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 6.35, 1.72), shellMat);
    rightWall.position.set(1.67, 3.175, -0.2);
    rightWall.castShadow = true;
    machine.add(rightWall);

    const topCap = new THREE.Mesh(new THREE.BoxGeometry(3.52, 0.65, 1.72), shellMat);
    topCap.position.set(0, 6.02, -0.2);
    topCap.castShadow = true;
    machine.add(topCap);

    // Top illuminated light strip header (clean geometric bars, zero logos)
    const headerLedMat = new THREE.MeshBasicMaterial({ color: 0x76e8ff });
    const headerBar = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.14, 0.04), headerLedMat);
    headerBar.position.set(0, 6.02, 0.67);
    machine.add(headerBar);

    // Right control panel tower (x = +0.86 .. +1.58)
    const panelTower = new THREE.Mesh(new THREE.BoxGeometry(0.76, 6.0, 1.66), shellMat);
    panelTower.position.set(1.22, 3.0, -0.18);
    panelTower.castShadow = true;
    machine.add(panelTower);

    // Bottom plinth & pickup bin cavity (left bay section x = -1.58 .. +0.84)
    const plinthBack = new THREE.Mesh(new THREE.BoxGeometry(2.44, 1.24, 1.05), chuteMat);
    plinthBack.position.set(-0.35, 0.62, -0.45);
    machine.add(plinthBack);

    const binFloor = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.14, 0.72), innerMat);
    binFloor.position.set(-0.35, 0.07, 0.34);
    binFloor.receiveShadow = true;
    machine.add(binFloor);

    // Front bevel around glass bay window
    const glassTopTrim = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.16, 0.12), chromeMat);
    glassTopTrim.position.set(-0.35, 5.66, GLASS_Z);
    machine.add(glassTopTrim);
    const glassBotTrim = new THREE.Mesh(new THREE.BoxGeometry(2.52, 0.12, 0.12), chromeMat);
    glassBotTrim.position.set(-0.35, 1.18, GLASS_Z);
    machine.add(glassBotTrim);
    const sideBevelGeo = new THREE.BoxGeometry(0.08, 4.52, 0.1);
    [-1.57, 0.87].forEach((bx) => {
      const sb = new THREE.Mesh(sideBevelGeo, chromeMat);
      sb.position.set(bx, 3.42, GLASS_Z);
      machine.add(sb);
    });
    D.push(sideBevelGeo);

    // Hinged translucent pickup flap at bottom (rotates outward around y = 1.12, z = 0.62)
    this.flapPivot.position.set(-0.35, 1.12, 0.62);
    const flapPane = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.96, 0.04),
      new THREE.MeshPhysicalMaterial({
        color: 0xa2b6cc,
        roughness: 0.25,
        metalness: 0.1,
        transparent: true,
        opacity: 0.42,
      }),
    );
    flapPane.position.set(0, -0.48, 0);
    const flapHandle = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 0.06), chromeMat);
    flapHandle.position.set(0, -0.82, 0.03);
    this.flapPivot.add(flapPane, flapHandle);
    machine.add(this.flapPivot);
    D.push(
      cabBack.geometry,
      innerBack.geometry,
      leftWall.geometry,
      rightWall.geometry,
      topCap.geometry,
      headerLedMat,
      headerBar.geometry,
      panelTower.geometry,
      plinthBack.geometry,
      binFloor.geometry,
      glassTopTrim.geometry,
      glassBotTrim.geometry,
      flapPane.geometry,
      flapPane.material,
      flapHandle.geometry,
    );

    // ---- Illuminated Display + Keypad + Coin/Bill Hardware on Control Panel (z = 0.66)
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
        const bm = new THREE.MeshBasicMaterial({ color: 0x2d435c });
        D.push(bm);
        this.keypadMats.push(bm);
        const btn = new THREE.Mesh(btnGeo, bm);
        btn.position.set(1.06 + c * 0.16, 3.05 - r * 0.16, 0.665);
        machine.add(btn);
      }
    }

    const coinSlot = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.24, 0.05), chromeMat);
    coinSlot.position.set(1.08, 2.15, 0.665);
    const billSlot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.05), mat(0x0c1016, 0.4, 0.8));
    billSlot.position.set(1.34, 2.15, 0.665);
    const billGlow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 0.02), new THREE.MeshBasicMaterial({ color: 0x3bf29c }));
    billGlow.position.set(1.34, 2.15, 0.685);
    machine.add(coinSlot, billSlot, billGlow);
    D.push(coinSlot.geometry, billSlot.geometry, billGlow.geometry, billGlow.material);

    // ---- 3 Shelves, Helical Spiral Coils, Price/Code Tags, and 9 Real ManActors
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

    for (let r = 0; r < 3; r++) {
      const sy = ROW_YS[r];
      const shelf = new THREE.Mesh(shelfGeo, shelfMat);
      shelf.position.set(-0.35, sy - 0.04, -0.44);
      shelf.receiveShadow = true;
      shelf.castShadow = true;
      machine.add(shelf);

      // Clear divider fins separating cols
      [-0.75, 0.05].forEach((dx) => {
        const div = new THREE.Mesh(dividerGeo, chromeMat);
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
        tag.position.set(bx, sy - 0.035, 0.012);
        machine.add(tag);

        // Spiral coil positioned behind shoulders so it pushes without piercing torso
        const coil = new THREE.Mesh(coilGeo, chromeMat);
        coil.position.set(bx, sy + 0.72, -0.68);
        coil.rotation.y = Math.PI * 0.08;
        machine.add(coil);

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

    // ---- Clear Low-Opacity Front Glass Window (never obscures faces)
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdff2ff,
      roughness: 0.08,
      metalness: 0.04,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
      clearcoat: 1.0,
    });
    const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(2.44, 4.44), glassMat);
    glassPane.position.set(-0.35, 3.42, GLASS_Z);
    glassPane.renderOrder = 6;
    machine.add(glassPane);
    D.push(glassMat, glassPane.geometry);

    // ---- One-Take Continuous RoboticCrane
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
    ctx.fillStyle = '#071c19';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#1f6c5e';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 120);
    ctx.fillStyle = '#6bffd8';
    ctx.font = 'bold 34px monospace';
    ctx.fillText(top, 18, 50);
    ctx.fillStyle = '#b9fff0';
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
      this.keypadMats[i].color.setHex(lit ? 0x52ffcb : 0x26384d);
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

    // ---- Cabinet lighting pulse
    this.cabinetGlowLight.intensity =
      3.8 + song.intensity * 1.1 + song.climaxFactor * 1.8 - song.valleyFactor * 0.4;
    this.binLight.intensity = 1.6 + dispensePhase * 2.2 - outPhase * 1.1;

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
      // Step down from bin lip (0.16m) smoothly to floor (0.0m) once past flap
      const dropFloor = smoothstep(0.45, 0.78, stepOut);
      heroY = THREE.MathUtils.lerp(0.16, 0.0, dropFloor);
    }

    // Hinged pickup flap swings open as Hero walks through z = +0.42 .. +1.05
    const flapOpen =
      smoothstep(82.2, 84.4, t) * (1 - smoothstep(86.6, 89.2, t));
    this.flapPivot.rotation.x = -flapOpen * THREE.MathUtils.degToRad(74);

    // ---- Pose all 9 Lottys
    for (let i = 0; i < this.bays.length; i++) {
      const b = this.bays[i];
      if (b.isHero) {
        // Spin B2 coil aggressively during push-out and slightly at 3:15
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
            idleStyle: outPhase > 0.5 ? 'standing' : 'settled',
            idleAmount: isWalkingOut || dropSurprise > 0.2 ? 0 : 1,
          },
          song.isSilence ? 0 : dt,
        );
      } else {
        // Neighboring stocked Lottys chill in their bays, occasionally glancing toward B2 or the escaped Hero
        b.coilMesh.rotation.z =
          song.surgeFactor * Math.sin(t * 7 + b.seed) * 0.22;
        const glanceToCenter =
          (smoothstep(74, 82, t) * (1 - smoothstep(92, 102, t)) +
            smoothstep(104, 118, t) * (1 - smoothstep(155, 175, t)) * 0.55) *
          (b.col === 0 ? 22 : b.col === 2 ? -22 : 0);
        const lookDown = b.row < 2 && outPhase > 0.5 ? 12 * outPhase : 0;

        b.actor.setPose(
          {
            headYawDeg: glanceToCenter,
            headPitchDeg: lookDown,
            breath: song.isSilence ? 0 : 0.18 + song.beatPulse * 0.14,
            idleSeed: b.seed,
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
        this._camPos.y += Math.sin(rawU * Math.PI) * 0.2;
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
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._camLook),
      aperture: 0.07,
      exposure: 1.05 + song.climaxFactor * 0.1,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.bays = [];
    this.keypadMats = [];
  }
}
