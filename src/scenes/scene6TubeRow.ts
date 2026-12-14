import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, BAR_INTERVAL, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedScuffedTileTextures,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addBaseboardBox,
  addCryoMorgueWallBay,
  addElectricalOutlet,
  addFlightCaseCluster,
  addFloorCable,
  addIndustrialPumpTower,
  addLedStrip,
  addServerTelemetryRack,
  addSurgicalCart,
  addWallTelemetryScreen,
  getSharedFuturisticPanelTextures,
} from '../engine/roomDetails';

/**
 * SCENE 6 — THE TUBE ROW (punch-up 2026-12-10)
 *
 * A giant MAIN COMPUTER towers at the center/end of the row, behind the
 * tubes, playing the actual loaded Raindrops music video
 * (assets.videoTexture; dark compiling-code feed when no video is loaded).
 * Umbilical cables + glowing light streams run from its distribution hub
 * to every tube cap, then split inside the glass to both headphone cups —
 * the video itself is feeding their brains. Code pulses travel down the
 * cables on the 99 BPM beat. Every tube carries a diegetic brain/traits
 * HUD (traits install one by one, all LOCKED at 1:18). The video reflects
 * curved across the glass (additive video-textured cylinder segment with a
 * soft falloff mask, slowly sliding) and sheens across the floor.
 * Occasional bar-aligned close-ups are purely the reflection sliding over
 * curved glass with his face behind it. At 1:18 the main computer surges,
 * every tube flashes the video, and the center clone wakes.
 *
 * Preserved: real vsplat clones (ManActor, hero center three), the wide
 * clinical-white room and director wide shots, physical glass + bubbles,
 * the center bubbles freezing just before 1:18 (released in the surge).
 */

// Traits installing into the clones (Lotty, Dec 10 — hero words stay readable)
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

const CODE_LINES = [
  'signal.lock(raindrops, 99.0bpm)',
  'feed.brain(unit, channel=L+R)',
  'compile(traits) >> headphones',
  'sync.clock = song.time',
  'liquid.pressure nominal',
  'tremor.monitor(subject_07)',
  'video.frame -> cortex',
  'pulse.onBeat(cable[*])',
  'memory.write(chorus)',
  'breath.rate = 12.0',
  'do_not_wake(until=78.0)',
  'reflection.glass.curved',
  'oxygen 98.2 // temp 36.6',
  'pattern.recognition++',
  'no_surrender = true',
  'stream.open(main -> tubes)',
];

// Bar-aligned reflection close-ups (Sequence mode only): 2 bars each, the
// rest of the scene stays on the director's wide tracking shots.
const REFLECTION_CLOSEUPS = [
  { startBar: 16, endBar: 18, tube: 2 },
  { startBar: 44, endBar: 46, tube: 3 },
  { startBar: 70, endBar: 72, tube: 4 },
];

const PULSES_PER_CABLE = 5;

/** Soft falloff alpha mask so reflections have no hard plane/cylinder edges. */
function makeFalloffTexture(kind: 'band' | 'ellipse'): THREE.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = x / (s - 1);
      const v = y / (s - 1);
      let a: number;
      if (kind === 'band') {
        // Curved-glass sheen: bright spine across the arc, soft top/bottom
        a =
          Math.pow(Math.sin(u * Math.PI), 1.6) *
          smoothstep(0, 0.22, v) *
          (1 - smoothstep(0.78, 1, v));
      } else {
        const dx = (u - 0.5) * 2;
        const dy = (v - 0.5) * 2;
        a = Math.pow(clamp01(1 - (dx * dx + dy * dy)), 1.4);
      }
      const idx = (y * s + x) * 4;
      const g = Math.round(clamp01(a) * 255);
      img.data[idx] = g;
      img.data[idx + 1] = g; // alphaMap reads the green channel
      img.data[idx + 2] = g;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

interface TubeUnit {
  actor: ManActor;
  glassMat: THREE.MeshPhysicalMaterial;
  bubbleMesh: THREE.InstancedMesh;
  bubbleSeeds: { angle: number; r: number; y: number; speed: number; scale: number }[];
  x: number;
  index: number;
  isAwakeUnit: boolean;
  phaseOffset: number;
  // Main-computer feed
  streamCurve: THREE.CatmullRomCurve3;
  streamMat: THREE.MeshBasicMaterial;
  cupNodes: THREE.Mesh[];
  cupNodeMat: THREE.MeshBasicMaterial;
  reflectMesh: THREE.Mesh;
  reflectMat: THREE.MeshBasicMaterial;
  hudCanvas: HTMLCanvasElement;
  hudCtx: CanvasRenderingContext2D;
  hudTex: THREE.CanvasTexture;
  hudMesh: THREE.Mesh;
}

export class TubeRowSimulation implements RoomSimulation {
  public readonly id = 6;

  private camera!: THREE.PerspectiveCamera;
  private tubes: TubeUnit[] = [];
  private bubbleDummy = new THREE.Object3D();
  private pulseDummy = new THREE.Object3D();
  private dustMesh!: THREE.Points;
  private keyLight!: THREE.DirectionalLight;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  // Main computer
  private screenMat!: THREE.MeshBasicMaterial;
  private fallbackCanvas!: HTMLCanvasElement;
  private fallbackCtx!: CanvasRenderingContext2D;
  private fallbackTex!: THREE.CanvasTexture;
  private consoleCanvas!: HTMLCanvasElement;
  private consoleCtx!: CanvasRenderingContext2D;
  private consoleTex!: THREE.CanvasTexture;
  private screenGlow!: THREE.PointLight;
  private ledMat!: THREE.MeshBasicMaterial;
  private floorReflectMat!: THREE.MeshBasicMaterial;
  private pulseMesh!: THREE.InstancedMesh;
  private pulseMat!: THREE.MeshBasicMaterial;
  private lastHudUpdate = -10;
  private hasVideo = false;

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
    isSoftwareGl: boolean,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Black futuristic lab with glowing teal tubes and chromatic LED architecture (DARK)
    scene.background = new THREE.Color(0x04070b);
    scene.fog = new THREE.FogExp2(0x04070b, 0.052);

    const shadowTex = createContactShadowTexture();
    const bandAlpha = makeFalloffTexture('band');
    const floorAlpha = makeFalloffTexture('ellipse');
    this.disposables.push(shadowTex, bandAlpha, floorAlpha);

    const hemi = new THREE.HemisphereLight(0x3a6474, 0x05080c, 0.46);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xe2f6ff, 1.28);
    this.keyLight.position.set(1.5, 5.2, 4.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    const rim = new THREE.DirectionalLight(0x2ce6dc, 0.85);
    rim.position.set(-2.5, 4.2, -3.5);
    scene.add(rim);

    const brushed = getSharedBrushedMetalTextures(this.maxAniso);
    const panelSet = getSharedFuturisticPanelTextures(this.maxAniso);
    const tileSet = getSharedScuffedTileTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();

    // Black carbon-graphite futuristic bulkhead lab + dark wet specular epoxy floor
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x111720,
      map: panelSet.map,
      bumpMap: panelSet.bumpMap,
      roughnessMap: panelSet.roughnessMap,
      bumpScale: 0.011,
      roughness: 0.5,
      metalness: 0.42,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0e141c,
      map: tileSet.map,
      roughnessMap: tileSet.roughnessMap,
      bumpMap: tileSet.bumpMap,
      bumpScale: 0.008,
      roughness: 0.16,
      metalness: 0.3,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x242d3b,
      roughness: 0.36,
      metalness: 0.72,
    });
    this.disposables.push(wallMat, floorMat, trimMat);

    const floorGeo = new THREE.PlaneGeometry(30, 18);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const ceiling = new THREE.Mesh(floorGeo, wallMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 6.4;
    scene.add(ceiling);

    const wallGeo = new THREE.PlaneGeometry(30, 8);
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(0, 4, -3.2);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(18, 8);
    [-8.4, 8.4].forEach((wx) => {
      const sw = new THREE.Mesh(sideWallGeo, wallMat);
      sw.position.set(wx, 4, 2.5);
      sw.rotation.y = wx < 0 ? Math.PI / 2 : -Math.PI / 2;
      sw.receiveShadow = true;
      scene.add(sw);
    });
    const trussGeo = new THREE.BoxGeometry(17.2, 0.18, 0.24);
    const trussPalette = [0x1ef2df, 0xe042ff, 0x2f88ff];
    [-1.8, 0.8, 3.4].forEach((tz, ti) => {
      const tr = new THREE.Mesh(trussGeo, trimMat);
      tr.position.set(0, 6.2, tz);
      scene.add(tr);
      addLedStrip(scene, 16.4, 0.028, 0.032, 0, 6.08, tz, trussPalette[ti % trussPalette.length], 0, 0, 0, false);
    });

    // Glowing chromatic LED architecture everywhere: back & side wall vertical columns, baseboards, floor rails
    const chromaColors = [0x1ef2df, 0xe042ff, 0x2f88ff, 0x24ffbd];
    [-7.6, -5.8, -4.0, 4.0, 5.8, 7.6].forEach((cx, ci) => {
      addLedStrip(scene, 0.026, 5.8, 0.026, cx, 3.0, -3.14, chromaColors[ci % chromaColors.length]);
    });
    addLedStrip(scene, 16.8, 0.026, 0.026, 0, 0.19, -3.14, 0x1ef2df);
    addLedStrip(scene, 16.8, 0.026, 0.026, 0, 5.95, -3.14, 0xe042ff);
    addLedStrip(scene, 11.4, 0.014, 0.024, 0, 0.008, -0.72, 0x1ef2df, 0, 0, 0, false);
    addLedStrip(scene, 11.4, 0.014, 0.024, 0, 0.008, 0.72, 0x2f88ff, 0, 0, 0, false);
    for (const sx of [-1, 1]) {
      addLedStrip(scene, 0.026, 0.026, 17, sx * 8.34, 0.19, 2.4, 0x1ef2df, 0, 0, 0, false);
      addLedStrip(scene, 0.026, 0.026, 17, sx * 8.34, 5.95, 2.4, 0x2f88ff, 0, 0, 0, false);
      [-3.2, -0.8, 1.6, 4.0].forEach((lz, li) => {
        addLedStrip(scene, 0.024, 5.5, 0.026, sx * 8.34, 3.0, lz, chromaColors[(li + (sx > 0 ? 1 : 0)) % chromaColors.length], 0, -sx * Math.PI / 2);
      });
    }

    // Fill back flanking bays & side corridors with servers, coolant towers, cryo bays, screens, carts & flight cases
    addServerTelemetryRack(scene, -4.45, 0, -2.78, 0.08, 0x1ef2df, 0xe042ff, 0.84, 2.6, 0.68);
    addServerTelemetryRack(scene, 4.45, 0, -2.78, -0.08, 0xe042ff, 0x1ef2df, 0.84, 2.6, 0.68);
    addIndustrialPumpTower(scene, -5.85, 0, -2.65, 0.3, 0x1ef2df);
    addIndustrialPumpTower(scene, 5.85, 0, -2.65, -0.3, 0x2f88ff);
    addServerTelemetryRack(scene, -7.25, 0, -2.7, 0.38, 0x2f88ff, 0x1ef2df, 0.82, 2.4, 0.64);
    addServerTelemetryRack(scene, 7.25, 0, -2.7, -0.38, 0xe042ff, 0x2f88ff, 0.82, 2.4, 0.64);
    addWallTelemetryScreen(scene, -5.35, 3.1, -3.12, 0, 1.35, 0.78, '#1ef2df', '#e042ff');
    addWallTelemetryScreen(scene, 5.35, 3.1, -3.12, 0, 1.35, 0.78, '#e042ff', '#2f88ff');

    // Left & right walls + floor machinery bays (outside tube row x = ±4.95)
    addCryoMorgueWallBay(scene, -8.22, 0, 0.3, Math.PI / 2, 0x1ef2df, 0xe042ff);
    addCryoMorgueWallBay(scene, 8.22, 0, 0.3, -Math.PI / 2, 0x2f88ff, 0xe042ff);
    addWallTelemetryScreen(scene, -8.32, 2.45, -1.6, Math.PI / 2, 1.15, 0.68, '#1ef2df', '#2f88ff');
    addWallTelemetryScreen(scene, 8.32, 2.45, -1.6, -Math.PI / 2, 1.15, 0.68, '#e042ff', '#1ef2df');
    addIndustrialPumpTower(scene, -7.1, 0, -0.9, 0.4, 0x1ef2df);
    addIndustrialPumpTower(scene, 7.1, 0, -0.9, -0.4, 0xe042ff);
    addSurgicalCart(scene, -6.25, 0, 1.55, 0.55, 0x1ef2df);
    addSurgicalCart(scene, 6.25, 0, 1.55, -0.55, 0x2f88ff);
    addServerTelemetryRack(scene, -7.5, 0, 2.8, Math.PI / 2, 0x1ef2df, 0xe042ff);
    addServerTelemetryRack(scene, 7.5, 0, 2.8, -Math.PI / 2, 0xe042ff, 0x2f88ff);
    addFlightCaseCluster(scene, -6.65, 0, 3.9, 0.42, 0x1ef2df);
    addFlightCaseCluster(scene, 6.65, 0, 3.9, -0.42, 0xe042ff);

    addBaseboardBox(scene, 17, 0.15, 0.06, 0, 0.075, -3.17, 0, 0x18202c, this.disposables);
    for (const sx of [-1, 1]) {
      addBaseboardBox(scene, 0.06, 0.15, 18, sx * 8.37, 0.075, 2.5, 0, 0x18202c, this.disposables);
      addElectricalOutlet(scene, sx * 8.38, 0.45, 0.4, -sx * Math.PI / 2);
      addAirVent(scene, sx * 8.38, 4.4, -0.5, -sx * Math.PI / 2, 1.35);
      addFloorCable(
        scene,
        [
          [sx * 7.0, 0.014, -0.8],
          [sx * 6.0, 0.012, -0.3],
          [sx * 5.2, 0.012, 0.0],
        ],
        0.016,
        this.disposables,
      );
    }
    addAirVent(scene, -4.4, 4.5, -3.18, 0, 1.4);
    addAirVent(scene, 4.4, 4.5, -3.18, 0, 1.4);

    const baseGeo = new THREE.BoxGeometry(30, 0.14, 0.08);
    const baseBoard = new THREE.Mesh(baseGeo, trimMat);
    baseBoard.position.set(0, 0.07, -3.16);
    scene.add(baseBoard);

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const wallGrime = new THREE.Mesh(new THREE.PlaneGeometry(17, 0.6), grimeMat);
    wallGrime.rotation.x = -Math.PI / 2;
    wallGrime.position.set(0, 0.003, -2.86);
    scene.add(wallGrime);
    this.disposables.push(sideWallGeo, trussGeo, grimeMat, wallGrime.geometry);

    const cableMat = new THREE.MeshStandardMaterial({ color: 0x12151a, roughness: 0.55 });
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0x1a212b,
      roughnessMap: brushed.roughnessMap,
      roughness: 0.3,
      metalness: 0.68,
    });
    const innerRingMat = new THREE.MeshStandardMaterial({
      color: 0x627788,
      roughnessMap: brushed.roughnessMap,
      bumpMap: brushed.bumpMap,
      bumpScale: 0.005,
      roughness: 0.22,
      metalness: 0.85,
    });
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    // ------------------------------------------------------------------
    // THE MAIN COMPUTER — dark monolith at the center/end of the row,
    // towering over the tubes, playing the actual music video.
    // ------------------------------------------------------------------
    this.fallbackCanvas = document.createElement('canvas');
    this.fallbackCanvas.width = 640;
    this.fallbackCanvas.height = 360;
    this.fallbackCtx = this.fallbackCanvas.getContext('2d')!;
    this.fallbackTex = new THREE.CanvasTexture(this.fallbackCanvas);
    this.fallbackTex.colorSpace = THREE.SRGBColorSpace;

    this.consoleCanvas = document.createElement('canvas');
    this.consoleCanvas.width = 512;
    this.consoleCanvas.height = 96;
    this.consoleCtx = this.consoleCanvas.getContext('2d')!;
    this.consoleTex = new THREE.CanvasTexture(this.consoleCanvas);
    this.consoleTex.colorSpace = THREE.SRGBColorSpace;
    this.disposables.push(this.fallbackTex, this.consoleTex);

    const monolithMat = new THREE.MeshStandardMaterial({
      color: 0x14181e,
      roughnessMap: brushed.roughnessMap,
      bumpMap: brushed.bumpMap,
      bumpScale: 0.006,
      roughness: 0.36,
      metalness: 0.62,
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({
      color: 0x232a33,
      roughnessMap: brushed.roughnessMap,
      roughness: 0.3,
      metalness: 0.75,
    });
    const slotMat = new THREE.MeshStandardMaterial({
      color: 0x07090c,
      roughness: 0.7,
      metalness: 0.3,
    });
    this.ledMat = new THREE.MeshBasicMaterial({ color: 0x53e6c8 });
    this.disposables.push(monolithMat, darkTrimMat, slotMat, this.ledMat);

    // Grounding contact shadow beneath monolith & server towers
    const monoSh = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.9), shMat);
    monoSh.rotation.x = -Math.PI / 2;
    monoSh.position.set(0, 0.004, -2.8);
    scene.add(monoSh);
    this.disposables.push(monoSh.geometry);

    const main = new THREE.Group();
    scene.add(main);
    const addBox = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
    ) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      main.add(mesh);
      this.disposables.push(geo);
      return mesh;
    };

    // Body, plinth, crown, flanking server towers
    addBox(4.9, 5.5, 0.55, 0, 2.75, -2.9, monolithMat);
    addBox(5.3, 0.18, 0.95, 0, 0.09, -2.82, darkTrimMat);
    addBox(5.1, 0.14, 0.7, 0, 5.57, -2.88, darkTrimMat);
    [-3.05, 3.05].forEach((tx) => {
      addBox(1.0, 3.9, 0.6, tx, 1.95, -2.9, monolithMat);
      addBox(1.14, 0.14, 0.8, tx, 0.07, -2.84, darkTrimMat);
      addBox(1.1, 0.1, 0.68, tx, 3.95, -2.88, darkTrimMat);
    });
    // Vertical light seams down the monolith edges
    [-2.38, 2.38].forEach((sx) => addBox(0.025, 5.3, 0.02, sx, 2.75, -2.61, this.ledMat));

    // The screen: actual video if loaded, dark code feed otherwise.
    // Bottom edge sits just above the tube caps so the picture reads over
    // the row in every wide shot.
    addBox(4.42, 2.58, 0.08, 0, 3.78, -2.62, slotMat);
    this.screenMat = new THREE.MeshBasicMaterial({
      map: assets.videoTexture ?? this.fallbackTex,
    });
    const screenGeo = new THREE.PlaneGeometry(4.24, 2.385); // 16:9
    const screen = new THREE.Mesh(screenGeo, this.screenMat);
    screen.position.set(0, 3.78, -2.575);
    main.add(screen);
    this.disposables.push(this.screenMat, screenGeo);

    // Compiling console strip under the screen (always live, video or not)
    const consoleMat = new THREE.MeshBasicMaterial({ map: this.consoleTex });
    const consoleGeo = new THREE.PlaneGeometry(3.9, 0.62);
    const consoleMesh = new THREE.Mesh(consoleGeo, consoleMat);
    consoleMesh.position.set(0, 2.12, -2.615);
    main.add(consoleMesh);
    this.disposables.push(consoleMat, consoleGeo);

    // Distribution hub bar the umbilicals leave from
    addBox(3.6, 0.12, 0.18, 0, 1.66, -2.56, darkTrimMat);
    addBox(3.6, 0.02, 0.02, 0, 1.66, -2.46, this.ledMat);

    // Server slots + status LEDs (instanced)
    const slotPos: [number, number, number, number][] = [];
    const ledPos: [number, number, number][] = [];
    [-3.05, 3.05].forEach((tx) => {
      for (let r = 0; r < 12; r++) {
        const y = 0.45 + r * 0.29;
        slotPos.push([tx, y, -2.59, 0.8]);
        ledPos.push([tx - 0.34, y + 0.07, -2.575]);
        if (r % 2 === 0) ledPos.push([tx + 0.3, y + 0.07, -2.575]);
      }
    });
    for (let r = 0; r < 4; r++) {
      slotPos.push([-1.55, 0.42 + r * 0.26, -2.615, 1.5]);
      slotPos.push([1.55, 0.42 + r * 0.26, -2.615, 1.5]);
      ledPos.push([-2.2, 0.49 + r * 0.26, -2.6]);
      ledPos.push([2.2, 0.49 + r * 0.26, -2.6]);
    }
    const slotGeo = new THREE.BoxGeometry(1, 0.13, 0.03);
    const slots = new THREE.InstancedMesh(slotGeo, slotMat, slotPos.length);
    const dummy = new THREE.Object3D();
    slotPos.forEach(([x, y, z, w], i) => {
      dummy.position.set(x, y, z);
      dummy.scale.set(w, 1, 1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      slots.setMatrixAt(i, dummy.matrix);
    });
    main.add(slots);
    const ledGeo = new THREE.BoxGeometry(0.035, 0.035, 0.02);
    const leds = new THREE.InstancedMesh(ledGeo, this.ledMat, ledPos.length);
    ledPos.forEach(([x, y, z], i) => {
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      leds.setMatrixAt(i, dummy.matrix);
    });
    main.add(leds);
    this.disposables.push(slotGeo, ledGeo);

    // Video light washing forward over the tubes
    this.screenGlow = new THREE.PointLight(0x9fd8e8, 2.6, 11, 1.6);
    this.screenGlow.position.set(0, 3.5, -1.7);
    scene.add(this.screenGlow);

    // Floor reflection-ish sheen: the picture smeared across the polished
    // clinical floor in front of the row (additive, elliptical falloff).
    this.floorReflectMat = new THREE.MeshBasicMaterial({
      map: assets.videoTexture ?? this.fallbackTex,
      alphaMap: floorAlpha,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const floorReflectGeo = new THREE.PlaneGeometry(9.5, 3.4);
    const floorReflect = new THREE.Mesh(floorReflectGeo, this.floorReflectMat);
    floorReflect.rotation.x = -Math.PI / 2;
    floorReflect.rotation.z = Math.PI; // mirrored, like a reflection
    floorReflect.position.set(0, 0.009, 1.05);
    floorReflect.renderOrder = 1;
    scene.add(floorReflect);
    this.disposables.push(this.floorReflectMat, floorReflectGeo);

    const baseTubeGeo = new THREE.CylinderGeometry(0.56, 0.58, 0.14, 36);
    const topTubeGeo = new THREE.CylinderGeometry(0.58, 0.56, 0.16, 36);
    const trimGeo = new THREE.TorusGeometry(0.55, 0.015, 10, 36);
    trimGeo.rotateX(Math.PI / 2);
    const cylGeo = new THREE.CylinderGeometry(0.52, 0.52, 2.28, 36, 1, true);
    // Curved glass reflection: cylinder segment hugging the glass (r .532),
    // front-centered (theta 0 = +Z), video-textured, additive + falloff mask.
    // Rotating the mesh slides the reflection around the curve — the shared
    // VideoTexture itself is never offset/cloned.
    const reflectGeo = new THREE.CylinderGeometry(0.532, 0.532, 1.3, 36, 1, true, -1.0, 2.0);
    const hudGeo = new THREE.PlaneGeometry(0.47, 0.59);
    const cupNodeGeo = new THREE.SphereGeometry(0.022, 10, 10);
    const bubbleGeo = new THREE.SphereGeometry(0.011, 6, 6);
    const bubbleMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.05,
      transparent: true,
      opacity: 0.65,
    });
    const shGeo = new THREE.PlaneGeometry(1.5, 1.5);

    // Subtle floating laboratory motes
    const dCount = 120;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 19.7) * 0.5) * 11;
      dPos[i * 3 + 1] = 0.25 + ((i * 0.43) % 2.8);
      dPos[i * 3 + 2] = -2.2 + ((i * 0.71) % 6.0);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xd0d7e2,
      size: 0.018,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    const tealAuraGeo = new THREE.CylinderGeometry(0.505, 0.505, 2.24, 32, 1, true);
    const tealAuraMat = new THREE.MeshBasicMaterial({
      color: 0x18f0dc,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    const tealRingGeo = new THREE.TorusGeometry(0.57, 0.013, 8, 36);
    tealRingGeo.rotateX(Math.PI / 2);
    const tealRingMat = new THREE.MeshBasicMaterial({ color: 0x1ef2df });
    const floorRingGeo = new THREE.RingGeometry(0.57, 0.63, 36);
    floorRingGeo.rotateX(-Math.PI / 2);
    const floorRingMat = new THREE.MeshBasicMaterial({
      color: 0x19e8d4,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });

    this.disposables.push(
      tealAuraGeo,
      tealAuraMat,
      tealRingGeo,
      tealRingMat,
      floorRingGeo,
      floorRingMat,
      cableMat,
      collarMat,
      innerRingMat,
      shMat,
      bubbleMat,
      dMat,
      floorGeo,
      wallGeo,
      baseGeo,
      baseTubeGeo,
      topTubeGeo,
      trimGeo,
      cylGeo,
      reflectGeo,
      hudGeo,
      cupNodeGeo,
      bubbleGeo,
      shGeo,
      dGeo,
    );

    const count = 7;
    const spacing = 1.65;
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * spacing;
      const isAwakeUnit = i === 3;

      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0x4af2e4,
        attenuationColor: new THREE.Color(0x0ea8a0),
        attenuationDistance: 1.4,
        roughness: 0.05,
        metalness: 0.0,
        transmission: isSoftwareGl ? 0 : 0.86,
        transparent: true,
        opacity: isSoftwareGl ? 0.28 : 0.94,
        ior: 1.5,
        thickness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.disposables.push(glassMat);

      const tubeGroup = new THREE.Group();
      tubeGroup.position.set(x, 0, 0);

      const base = new THREE.Mesh(baseTubeGeo, collarMat);
      base.position.y = 0.07;
      base.castShadow = true;
      base.receiveShadow = true;
      tubeGroup.add(base);

      const top = new THREE.Mesh(topTubeGeo, collarMat);
      top.position.y = 2.45;
      top.castShadow = true;
      tubeGroup.add(top);

      const trimBot = new THREE.Mesh(trimGeo, innerRingMat);
      trimBot.position.y = 0.145;
      tubeGroup.add(trimBot);

      const trimTop = new THREE.Mesh(trimGeo, innerRingMat);
      trimTop.position.y = 2.36;
      tubeGroup.add(trimTop);

      const ledRingBot = new THREE.Mesh(tealRingGeo, tealRingMat);
      ledRingBot.position.y = 0.145;
      tubeGroup.add(ledRingBot);

      const ledRingTop = new THREE.Mesh(tealRingGeo, tealRingMat);
      ledRingTop.position.y = 2.38;
      tubeGroup.add(ledRingTop);

      const floorHalo = new THREE.Mesh(floorRingGeo, floorRingMat);
      floorHalo.position.y = 0.008;
      tubeGroup.add(floorHalo);

      const tealAura = new THREE.Mesh(tealAuraGeo, tealAuraMat);
      tealAura.position.y = 1.26;
      tealAura.renderOrder = 2;
      tubeGroup.add(tealAura);

      const glass = new THREE.Mesh(cylGeo, glassMat);
      glass.position.y = 1.26;
      glass.renderOrder = 2;
      tubeGroup.add(glass);

      // The music video reflected curved across the glass, over his face
      const reflectMat = new THREE.MeshBasicMaterial({
        map: assets.videoTexture ?? this.fallbackTex,
        alphaMap: bandAlpha,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.FrontSide,
      });
      const reflectMesh = new THREE.Mesh(reflectGeo, reflectMat);
      reflectMesh.position.y = 1.52;
      reflectMesh.renderOrder = 3;
      tubeGroup.add(reflectMesh);
      this.disposables.push(reflectMat);

      const sh = new THREE.Mesh(shGeo, shMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.004;
      tubeGroup.add(sh);

      // Floor power cable snaking to back wall
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.015, -0.52),
        new THREE.Vector3(0.08 * (i % 2 === 0 ? 1 : -1), 0.015, -1.6),
        new THREE.Vector3(0, 0.015, -3.15),
      ]);
      const cableGeo = new THREE.TubeGeometry(curve, 12, 0.014, 6, false);
      const cable = new THREE.Mesh(cableGeo, cableMat);
      cable.castShadow = true;
      tubeGroup.add(cable);
      this.disposables.push(cableGeo);

      // Rising bubbles inside glass cylinder
      const bCount = 24;
      const bubbleMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, bCount);
      const bubbleSeeds = [];
      for (let b = 0; b < bCount; b++) {
        bubbleSeeds.push({
          angle: ((b * 2.399) % (Math.PI * 2)),
          r: 0.24 + ((b * 0.13) % 0.2),
          y: 0.2 + ((b * 0.37) % 2.05),
          speed: 0.28 + ((b * 0.19) % 0.34),
          scale: 0.6 + ((b * 0.29) % 0.9),
        });
      }
      tubeGroup.add(bubbleMesh);

      const isCenterThree = Math.abs(i - 3) <= 1;
      if (isCenterThree) {
        const hudArcGeo = new THREE.TorusGeometry(0.525, 0.0035, 6, 32, Math.PI * 0.34);
        const hudArcMat = new THREE.MeshBasicMaterial({
          color: i === 3 ? 0xaee8ff : 0xcbd8e4,
          transparent: true,
          opacity: i === 3 ? 0.55 : 0.3,
        });
        const hudArc = new THREE.Mesh(hudArcGeo, hudArcMat);
        hudArc.rotation.x = Math.PI / 2;
        hudArc.rotation.z = Math.PI * 0.33;
        hudArc.position.y = 1.62;
        tubeGroup.add(hudArc);
        this.disposables.push(hudArcGeo, hudArcMat);
      }

      scene.add(tubeGroup);

      // --------------------------------------------------------------
      // Umbilical: main-computer hub -> tube cap -> split to both
      // headphone cups. Thick dark cable + parallel glowing stream.
      // --------------------------------------------------------------
      const hubX = x * 0.32;
      const umbilicalPts = [
        new THREE.Vector3(hubX, 1.66, -2.5),
        new THREE.Vector3(x * 0.5, 2.35, -2.05),
        new THREE.Vector3(x * 0.78, 2.92, -1.25),
        new THREE.Vector3(x, 2.86, -0.55),
        new THREE.Vector3(x, 2.56, -0.16),
      ];
      const umbilical = new THREE.CatmullRomCurve3(umbilicalPts);
      const umbilicalGeo = new THREE.TubeGeometry(umbilical, 40, 0.024, 8, false);
      const umbilicalMesh = new THREE.Mesh(umbilicalGeo, cableMat);
      umbilicalMesh.castShadow = true;
      scene.add(umbilicalMesh);

      const streamCurve = new THREE.CatmullRomCurve3(
        umbilicalPts.map((p) => new THREE.Vector3(p.x, p.y + 0.062, p.z + 0.03)),
      );
      const streamMat = new THREE.MeshBasicMaterial({
        color: isAwakeUnit ? 0x7df0ff : 0x3fc9d8,
        transparent: true,
        opacity: 0.4,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const streamGeo = new THREE.TubeGeometry(streamCurve, 40, 0.007, 6, false);
      const stream = new THREE.Mesh(streamGeo, streamMat);
      stream.renderOrder = 3;
      scene.add(stream);
      this.disposables.push(umbilicalGeo, streamGeo, streamMat);

      // Inside the glass: cap drop-lead splitting to both headphone cups
      // (actor floats at y~0.2, cups at y~1.86, x +/-0.12)
      const cupNodeMat = new THREE.MeshBasicMaterial({
        color: 0x8ff2ff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const cupNodes: THREE.Mesh[] = [];
      const junction = new THREE.Vector3(x, 2.16, -0.13);
      const dropCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, 2.4, -0.16),
        new THREE.Vector3(x, 2.28, -0.15),
        junction,
      ]);
      const dropGeo = new THREE.TubeGeometry(dropCurve, 10, 0.009, 6, false);
      scene.add(new THREE.Mesh(dropGeo, cableMat));
      this.disposables.push(dropGeo, cupNodeMat);
      [-1, 1].forEach((side) => {
        const cup = new THREE.Vector3(x + side * 0.125, 1.88, -0.05);
        const leadCurve = new THREE.CatmullRomCurve3([
          junction,
          new THREE.Vector3(x + side * 0.1, 2.05, -0.12),
          cup,
        ]);
        const leadGeo = new THREE.TubeGeometry(leadCurve, 12, 0.006, 6, false);
        scene.add(new THREE.Mesh(leadGeo, cableMat));
        this.disposables.push(leadGeo);
        const node = new THREE.Mesh(cupNodeGeo, cupNodeMat);
        node.position.copy(cup);
        node.renderOrder = 4;
        scene.add(node);
        cupNodes.push(node);
      });

      // --------------------------------------------------------------
      // Per-tube brain / traits HUD, floating in the gap at his shoulder
      // --------------------------------------------------------------
      const hudCanvas = document.createElement('canvas');
      hudCanvas.width = 256;
      hudCanvas.height = 320;
      const hudCtx = hudCanvas.getContext('2d')!;
      const hudTex = new THREE.CanvasTexture(hudCanvas);
      hudTex.colorSpace = THREE.SRGBColorSpace;
      hudTex.anisotropy = Math.min(4, this.maxAniso);
      const hudMat = new THREE.MeshBasicMaterial({
        map: hudTex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const hudMesh = new THREE.Mesh(hudGeo, hudMat);
      hudMesh.position.set(x + 0.68, 1.42, 0.4);
      hudMesh.rotation.y = -0.22;
      hudMesh.renderOrder = 5;
      scene.add(hudMesh);
      this.disposables.push(hudTex, hudMat);

      // Men facing +Z camera, relaxed arms (Standing Idle phase offset), slight float; center 3 full hero tier
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: !isCenterThree,
        cloneMaterials: !isAwakeUnit,
      });
      actor.root.position.set(x, 0.18, 0);
      actor.root.rotation.y = 0;
      scene.add(actor.root);

      this.tubes.push({
        actor,
        glassMat,
        bubbleMesh,
        bubbleSeeds,
        x,
        index: i,
        isAwakeUnit,
        phaseOffset: i * 0.72,
        streamCurve,
        streamMat,
        cupNodes,
        cupNodeMat,
        reflectMesh,
        reflectMat,
        hudCanvas,
        hudCtx,
        hudTex,
        hudMesh,
      });
    }

    // Code pulses riding every light stream, launched on the beat
    const pulseGeo = new THREE.SphereGeometry(0.03, 10, 10);
    this.pulseMat = new THREE.MeshBasicMaterial({
      color: 0xbdf6ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.pulseMesh = new THREE.InstancedMesh(
      pulseGeo,
      this.pulseMat,
      this.tubes.length * PULSES_PER_CABLE,
    );
    this.pulseMesh.renderOrder = 4;
    this.pulseMesh.frustumCulled = false;
    scene.add(this.pulseMesh);
    this.disposables.push(pulseGeo, this.pulseMat);

    camera.position.set(-2.6, 1.35, 5.2);
    camera.lookAt(-1.4, 1.25, 0);
  }

  /** Screen, glass reflections and floor sheen all show the same picture. */
  private applyVideoTexture(assets: AssetStore): void {
    const target = assets.videoTexture ?? this.fallbackTex;
    this.hasVideo = !!assets.videoTexture;
    const mats = [this.screenMat, this.floorReflectMat, ...this.tubes.map((t) => t.reflectMat)];
    mats.forEach((m) => {
      if (m.map !== target) {
        m.map = target;
        m.needsUpdate = true;
      }
    });
  }

  onAssetsChanged(assets: AssetStore): void {
    this.applyVideoTexture(assets);
    this.tubes.forEach((tu) => tu.actor.rebuildVisual(this.maxAniso));
  }

  /** Trait j of tube i: installs over ~30s, staggered, everything 100% by 1:18. */
  private traitProgress(tube: number, j: number, t: number): number {
    if (t >= 78) return 1;
    // Center tube finishes last, exactly as he wakes
    const order = tube === 3 ? 18 + j : ((tube * 3 + j * 7) % 18);
    const end = 34 + (order / 20) * 44; // 34s .. 78s
    return clamp01((t - (end - 30)) / 30);
  }

  private tubeTraits(tube: number): string[] {
    if (tube === 3) return ['RESILIENCE', 'PATTERN RECOGNITION', 'NO SURRENDER'];
    return [0, 1, 2].map((j) => TRAITS[(tube * 2 + j * 5) % TRAITS.length]);
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    this.applyVideoTexture(assets);

    // 1:18 surge: hard flash on the downbeat, sustained through the peak
    const flash78 = t >= 78 ? Math.exp(-(t - 78) * 1.6) : 0;
    const surge = clamp01(song.peakWindowFactor * 0.85 + flash78 * 0.9 + song.climaxFactor * 0.35);

    // Main computer reacts: screen blooms, video light floods the row,
    // LEDs go white-hot, floor reflection flares
    const screenGain = 1 + surge * 0.9 + song.beatPulse * 0.06;
    this.screenMat.color.setScalar(screenGain);
    this.screenGlow.intensity = song.isSilence
      ? 1.2
      : 2.2 + song.intensity * 1.6 + song.beatPulse * 0.9 + surge * 7.5;
    this.screenGlow.color.setHex(surge > 0.45 ? 0xd8fbff : 0x9fd8e8);
    this.ledMat.color
      .setHex(0x53e6c8)
      .lerp(new THREE.Color(0xffffff), surge * 0.85)
      .multiplyScalar(0.75 + song.beatPulse * 0.5 + surge);
    this.floorReflectMat.opacity = song.isSilence
      ? 0.07
      : 0.1 + song.intensity * 0.08 + song.beatPulse * 0.05 + surge * 0.38;
    this.pulseMat.opacity = song.isSilence ? 0.15 : 0.65 + song.beatPulse * 0.35;

    // Reflection close-up window (Sequence only; director owns the rest)
    const barFloat = t / BAR_INTERVAL;
    const closeup =
      cameraMode === 'sequence' && !song.isSilence
        ? REFLECTION_CLOSEUPS.find((c) => barFloat >= c.startBar && barFloat < c.endBar)
        : undefined;
    const closeupU = closeup
      ? clamp01((barFloat - closeup.startBar) / (closeup.endBar - closeup.startBar))
      : 0;

    // One-Take pulled back enough so the row clearly reads
    if (cameraMode === 'one-take') {
      const arriveAtCenter = smoothstep(0, 74.0, t);
      const valleyDrift = song.valleyFactor * 1.15;
      const surgeReturn = song.surgeFactor * 0.95;

      let camX = -3.1 * (1 - arriveAtCenter) + valleyDrift * (1 - surgeReturn);
      if (t > 198.8) {
        const endCenter = smoothstep(199, 218, t);
        camX *= 1 - endCenter;
      }

      const beatMicro = song.isSilence ? 0 : song.beatPulse * 0.015;
      const pushZ = song.climaxFactor * 1.45 + song.surgeFactor * 0.45;
      const cyc = Math.sin(t * ((Math.PI * 2) / 42) + 0.7) * 0.5 + 0.5; // robotic-crane lift cycle
      const camZ = 5.15 + cyc * 1.5 - pushZ - beatMicro;
      const camY = 1.34 + cyc * 2.55 + song.climaxFactor * 0.35;

      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(camX * 0.4, 1.28 + song.climaxFactor * 0.06, 0);
    } else if (closeup) {
      // Pure reflection shot: slow lateral slide across the curved glass,
      // the video sweeping over his face behind it. Handheld breath on top.
      const tu = this.tubes[closeup.tube];
      const e = closeupU * closeupU * (3 - 2 * closeupU);
      const dir = closeup.tube % 2 === 0 ? 1 : -1;
      if (Math.abs(this.camera.fov - 34) > 0.01) {
        this.camera.fov = 34;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.set(
        tu.x + dir * THREE.MathUtils.lerp(-0.66, 0.66, e) + Math.sin(t * 1.9) * 0.012,
        1.88 - e * 0.1 + Math.abs(Math.sin(t * 3.4)) * 0.008,
        1.32 - Math.sin(e * Math.PI) * 0.2,
      );
      this.camera.lookAt(tu.x + dir * THREE.MathUtils.lerp(0.1, -0.1, e), 1.74, 0);
      this.camera.rotation.z += Math.sin(t * 1.35) * 0.018;
    }

    if (!song.isSilence) {
      this.keyLight.position.x = 1.5 + Math.sin(t * 0.38) * 0.35;
      this.dustMesh.rotation.y = t * 0.02;
    }

    // HUD / console / fallback-code canvases at ~8fps (and on seek)
    if (Math.abs(t - this.lastHudUpdate) > 0.12) {
      this.lastHudUpdate = t;
      if (!this.hasVideo) this.drawFallbackScreen(song, surge);
      this.drawConsole(song, surge);
      this.tubes.forEach((tu) => this.drawTubeHud(tu, song, surge));
    }

    // Center tube wakes ONLY at 1:18 (starts stirring ~72s, open eyes straight at camera at 78s)
    const wakeProgress = smoothstep(72.5, 77.6, t);
    // Quiet impossible detail: center tube's rising bubbles stop abruptly
    // 2 seconds before 1:18 — then the surge releases them as he wakes.
    const centerBubblesFreeze =
      smoothstep(75.2, 76.2, t) * (1 - smoothstep(77.9, 79.0, t));
    // Final surge/outro: awake center man slowly reaches one hand toward the
    // glass (a first, smaller reach in the 1:18 surge itself)
    const handReach = song.isSilence
      ? 0.55
      : Math.max(smoothstep(191.5, 206, t) * 0.55, song.climaxFactor * wakeProgress * 0.32);

    const beatFloat = song.beatIndex + song.beatFrac;

    for (let i = 0; i < this.tubes.length; i++) {
      const tu = this.tubes[i];

      // Slight surreal suspension float inside the fluid
      const floatY = song.isSilence
        ? 0.2
        : 0.2 + Math.sin(t * 1.1 + tu.phaseOffset) * 0.032;
      tu.actor.root.position.y = floatY;

      // Light stream + headphone nodes pulse with the beat, flare at 1:18
      tu.streamMat.opacity = song.isSilence
        ? 0.12
        : 0.28 + song.beatPulse * 0.5 + song.intensity * 0.18 + surge * 0.6;
      tu.cupNodeMat.opacity = song.isSilence ? 0.25 : 0.55 + song.beatPulse * 0.45 + surge * 0.5;
      const nodeScale = 1 + song.beatPulse * 0.7 + surge * 1.6;
      tu.cupNodes.forEach((n) => n.scale.setScalar(nodeScale));

      // Code pulses: one launched per beat, ~2 beats hub -> cap, elongated
      // along the cable; faster and fatter in the surge
      for (let k = 0; k < PULSES_PER_CABLE; k++) {
        const travel = 2 - surge * 0.9; // beats per trip
        const u = ((beatFloat / travel + k / PULSES_PER_CABLE - i * 0.035) % 1 + 1) % 1;
        const p = tu.streamCurve.getPointAt(u);
        const tan = tu.streamCurve.getTangentAt(u);
        this.pulseDummy.position.copy(p);
        this.pulseDummy.lookAt(p.clone().add(tan));
        const fade = Math.sin(u * Math.PI); // born at hub, absorbed at cap
        const s = song.isSilence ? 0.001 : (0.55 + song.beatPulse * 0.6 + surge * 1.1) * (0.35 + fade * 0.65);
        this.pulseDummy.scale.set(s * 0.7, s * 0.7, s * 2.4);
        this.pulseDummy.updateMatrix();
        this.pulseMesh.setMatrixAt(i * PULSES_PER_CABLE + k, this.pulseDummy.matrix);
      }

      // Curved video reflection: drifts slowly around the glass with the
      // camera's energy; in its close-up it slides right across his face.
      // All tubes flash the video at 1:18.
      if (closeup && closeup.tube === i) {
        const e = closeupU * closeupU * (3 - 2 * closeupU);
        const dir = i % 2 === 0 ? 1 : -1;
        tu.reflectMesh.rotation.y = dir * THREE.MathUtils.lerp(0.62, -0.62, e);
        tu.reflectMat.opacity = 0.38 + song.beatPulse * 0.1;
      } else {
        tu.reflectMesh.rotation.y = song.isSilence
          ? 0.15 * Math.sin(tu.phaseOffset)
          : Math.sin(t * 0.22 + tu.phaseOffset * 1.7) * 0.42 + song.beatPulse * 0.05;
        tu.reflectMat.opacity = song.isSilence
          ? 0.14
          : 0.24 + song.intensity * 0.14 + song.beatPulse * 0.1 + surge * 0.22;
      }

      // HUD panels track in 3D, breathe, and turn toward camera at 1:18
      tu.hudMesh.position.y = 1.42 + (song.isSilence ? 0 : Math.sin(t * 0.9 + tu.phaseOffset) * 0.02);
      const toCam = Math.atan2(
        this.camera.position.x - tu.hudMesh.position.x,
        this.camera.position.z - tu.hudMesh.position.z,
      );
      tu.hudMesh.rotation.y = THREE.MathUtils.lerp(-0.22, toCam, 0.35 + surge * 0.65);

      // Update rising bubbles inside each tube (surge = bubble burst)
      const bSpeedScale = song.isSilence
        ? 0
        : tu.isAwakeUnit
          ? (1 - centerBubblesFreeze) * (1 + song.beatPulse * 0.65 + surge * 0.8)
          : 0.85 + song.intensity * 0.4 + song.beatPulse * 0.35 + surge * 0.8;
      for (let b = 0; b < tu.bubbleSeeds.length; b++) {
        const bs = tu.bubbleSeeds[b];
        const curY = 0.22 + ((bs.y + t * bs.speed * bSpeedScale) % 2.05);
        this.bubbleDummy.position.set(
          Math.cos(bs.angle + t * 0.2) * bs.r,
          curY,
          Math.sin(bs.angle + t * 0.2) * bs.r,
        );
        this.bubbleDummy.scale.setScalar(bs.scale * (1 + surge * 0.9));
        this.bubbleDummy.updateMatrix();
        tu.bubbleMesh.setMatrixAt(b, this.bubbleDummy.matrix);
      }
      tu.bubbleMesh.instanceMatrix.needsUpdate = true;

      if (tu.isAwakeUnit) {
        const eyeClosed = 1 - wakeProgress;
        const headPitch = THREE.MathUtils.lerp(12, 0, wakeProgress);
        tu.actor.setPose(
          {
            eyeClosed,
            headPitchDeg: headPitch,
            handReach,
            breath: song.isSilence ? 0 : song.beatPulse * 0.32,
            clipKind: 'standingIdle',
            clipPhaseOffset: tu.phaseOffset,
            // Asleep like the rest until he wakes; the rig guard also cuts
            // idle the moment the hand reach starts.
            idleSeed: 600 + tu.index,
            idleAmount: 1 - wakeProgress,
            idleStyle: 'sleep',
          },
          song.isSilence ? 0 : dt,
        );
      } else {
        // Valley: other tubes dim darker while asleep
        const valleyDim = 1 - song.valleyFactor * 0.65;
        const tScale = 0.72 + 0.28 * valleyDim;
        tu.glassMat.color.setRGB(0.28 * tScale, 0.95 * tScale, 0.89 * tScale);
        tu.actor.setPose(
          {
            eyeClosed: 1,
            headPitchDeg: 12,
            brightness: valleyDim,
            breath: song.isSilence ? 0 : song.beatPulse * 0.16,
            clipKind: 'standingIdle',
            clipPhaseOffset: tu.phaseOffset,
            // Tiny variation only: head lolled his own way, slow personal
            // breathing, a rare stir. No root yaw -- the cups are pinned.
            idleSeed: 600 + tu.index,
            idleAmount: 1,
            idleStyle: 'sleep',
          },
          song.isSilence ? 0 : dt,
        );
      }
    }
    this.pulseMesh.instanceMatrix.needsUpdate = true;

    if (closeup) {
      const tu = this.tubes[closeup.tube];
      return {
        cameraOverride: true,
        focusDistance: this.camera.position.distanceTo(new THREE.Vector3(tu.x, 1.74, 0)),
        aperture: 0.12, // face and reflection both sharp
        exposure: 1.05 + surge * 0.1,
      };
    }
    return {
      focusDistance: this.camera.position.distanceTo(this.tubes[3].actor.root.position),
      aperture: 0.16,
      exposure: 1.05 + surge * 0.12,
    };
  }

  /** Dark code feed when no video is loaded — never a blank or fake picture. */
  private drawFallbackScreen(song: SongState, surge: number): void {
    const ctx = this.fallbackCtx;
    const w = 640;
    const h = 360;
    const t = song.time;
    ctx.fillStyle = surge > 0.4 ? '#0a1a20' : '#060a0e';
    ctx.fillRect(0, 0, w, h);

    // Rapid code columns streaming into the tubes (faster toward 1:18)
    const speed = 26 + song.intensity * 90 + surge * 220;
    ctx.font = '13px monospace';
    for (let col = 0; col < 3; col++) {
      const x = 24 + col * 212;
      for (let r = 0; r < 17; r++) {
        const line = CODE_LINES[(r + col * 5 + Math.floor(t * 2)) % CODE_LINES.length];
        const y = ((r * 22 + t * speed * (0.7 + col * 0.25)) % (h + 22)) - 8;
        ctx.fillStyle =
          r % 6 === 0 ? 'rgba(150,245,220,0.95)' : 'rgba(70,190,170,0.55)';
        ctx.fillText(line.slice(0, 26), x, y);
      }
    }
    // Waveform spine
    ctx.strokeStyle = 'rgba(140,240,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 4) {
      const y =
        h * 0.52 +
        Math.sin(x * 0.05 + t * 6) * (8 + song.intensity * 42 + surge * 60) *
          Math.sin((x / w) * Math.PI);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(4,10,13,0.82)';
    ctx.fillRect(0, 0, w, 46);
    ctx.fillStyle = '#a8f4ff';
    ctx.font = 'bold 19px monospace';
    ctx.fillText('MAIN // RAINDROPS.SIGNAL', 24, 30);
    ctx.font = '13px monospace';
    ctx.fillStyle = surge > 0.4 ? '#ffffff' : '#6fd8c8';
    ctx.fillText(
      surge > 0.4 ? 'SURGE — ALL TRAITS LOCKED' : 'NO VIDEO LOADED · CODE FEED',
      360,
      30,
    );
    this.fallbackTex.needsUpdate = true;
  }

  private drawConsole(song: SongState, surge: number): void {
    const ctx = this.consoleCtx;
    const w = 512;
    const h = 96;
    const t = song.time;
    ctx.fillStyle = '#070c10';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = surge > 0.4 ? 'rgba(200,250,255,0.9)' : 'rgba(80,200,190,0.5)';
    ctx.strokeRect(3, 3, w - 6, h - 6);

    const overall =
      this.tubes.reduce(
        (sum, tu) => sum + [0, 1, 2].reduce((s, j) => s + this.traitProgress(tu.index, j, t), 0),
        0,
      ) / 21;
    ctx.fillStyle = '#8ff2d8';
    ctx.font = 'bold 17px monospace';
    ctx.fillText(
      t >= 78 ? 'PROGRAMMING COMPLETE — SUBJECT 07 AWAKE' : 'PROGRAMMING 7 UNITS // 99.0 BPM',
      18,
      30,
    );
    ctx.font = '14px monospace';
    ctx.fillStyle = '#5fc9bb';
    const line = CODE_LINES[Math.floor(t * 3) % CODE_LINES.length];
    ctx.fillText(`> ${line}`, 18, 56);
    ctx.fillText(`${Math.round(overall * 100)}%`, w - 62, 56);
    // Master install bar
    ctx.fillStyle = 'rgba(90,220,200,0.22)';
    ctx.fillRect(18, 70, w - 36, 10);
    ctx.fillStyle = surge > 0.4 ? '#ffffff' : '#54e6c8';
    ctx.fillRect(18, 70, (w - 36) * overall, 10);
    this.consoleTex.needsUpdate = true;
  }

  private drawTubeHud(tu: TubeUnit, song: SongState, surge: number): void {
    const ctx = tu.hudCtx;
    const w = 256;
    const h = 320;
    const t = song.time;
    const center = tu.isAwakeUnit;
    const warning = center && t > 68 && t < 86;
    const flicker = 0.92 + 0.08 * Math.sin(t * 23 + tu.phaseOffset * 9);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = `rgba(4,14,16,${0.8 * flicker})`;
    ctx.fillRect(4, 4, w - 8, h - 8);
    ctx.strokeStyle = warning
      ? `rgba(255,210,140,${0.65 + surge * 0.35})`
      : `rgba(90,220,205,${(center ? 0.85 : 0.55) * flicker})`;
    ctx.lineWidth = center ? 2.4 : 1.6;
    ctx.strokeRect(4, 4, w - 8, h - 8);

    ctx.fillStyle = center ? '#b8f6ff' : '#7fe8d4';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(center ? 'SUBJECT 07' : `UNIT 0${tu.index + 1}`, 16, 30);
    ctx.font = '11px monospace';
    ctx.fillStyle = '#5fc9bb';
    ctx.fillText(center ? 'CENTER TUBE // PRIME' : 'TUBE FEED // MAIN', 16, 48);

    // Brain scan: outline, hemispheres, nodes lighting as traits install
    const traits = this.tubeTraits(tu.index);
    const progress = [0, 1, 2].map((j) => this.traitProgress(tu.index, j, t));
    const brainFill = progress.reduce((a, b) => a + b, 0) / 3;
    const bx = 70;
    const by = 104;
    ctx.strokeStyle = 'rgba(140,240,255,0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(bx, by, 46, 34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx, by - 34);
    ctx.bezierCurveTo(bx - 6, by - 12, bx + 6, by + 12, bx, by + 34);
    ctx.stroke();
    for (let n = 0; n < 22; n++) {
      const a = n * 2.399 + tu.phaseOffset;
      const r = 8 + ((n * 13) % 30);
      const nx = bx + Math.cos(a) * r * 1.15;
      const ny = by + Math.sin(a) * r * 0.82;
      const lit = n / 22 <= brainFill;
      ctx.fillStyle = lit
        ? surge > 0.4
          ? '#ffffff'
          : '#6ff2d8'
        : 'rgba(90,160,160,0.3)';
      ctx.beginPath();
      ctx.arc(nx, ny, lit ? 2.6 : 1.6, 0, Math.PI * 2);
      ctx.fill();
      if (lit && n > 0) {
        ctx.strokeStyle = 'rgba(110,230,210,0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(nx, ny);
        ctx.stroke();
      }
    }
    // Headphone feed arcs into the brain
    ctx.strokeStyle = `rgba(140,240,255,${0.4 + song.beatPulse * 0.6})`;
    [-1, 1].forEach((s) => {
      ctx.beginPath();
      ctx.arc(bx + s * 52, by, 12, s > 0 ? Math.PI * 0.6 : -Math.PI * 0.4, s > 0 ? Math.PI * 1.4 : Math.PI * 0.4);
      ctx.stroke();
    });

    // Vitals beside the brain
    const hr = Math.round(
      (center && t >= 78 ? 96 : 54) + song.intensity * 34 + surge * 30 + Math.sin(t + tu.phaseOffset) * 3,
    );
    ctx.font = '12px monospace';
    ctx.fillStyle = '#a4e8dc';
    ctx.fillText(`HR ${hr}`, 158, 82);
    ctx.fillText(`O2 ${(97.6 + Math.sin(t * 0.7 + tu.index) * 0.8).toFixed(1)}`, 158, 102);
    ctx.fillText(`${(36.4 + song.intensity * 0.7).toFixed(1)}C`, 158, 122);
    ctx.fillText(`${(1.18 + surge * 0.34 + song.beatPulse * 0.03).toFixed(2)}bar`, 158, 142);

    // Traits installing one by one
    traits.forEach((name, j) => {
      const y = 176 + j * 34;
      const p = progress[j];
      ctx.font = 'bold 12px monospace';
      ctx.fillStyle = p >= 1 ? '#d8fff4' : '#7fe8d4';
      ctx.fillText(name.length > 19 ? name.slice(0, 19) : name, 16, y);
      ctx.font = '11px monospace';
      ctx.fillStyle = p >= 1 ? '#ffffff' : '#5fc9bb';
      ctx.fillText(p >= 1 ? 'LOCKED' : `${Math.round(p * 100)}%`, 196, y);
      ctx.fillStyle = 'rgba(90,220,200,0.2)';
      ctx.fillRect(16, y + 6, w - 32, 6);
      ctx.fillStyle = p >= 1 && surge > 0.4 ? '#ffffff' : '#54e6c8';
      ctx.fillRect(16, y + 6, (w - 32) * p, 6);
    });

    // Status line
    ctx.font = 'bold 12px monospace';
    if (center && t >= 78) {
      ctx.fillStyle = '#ffffff';
      ctx.fillText('>> AWAKE — EYES OPEN', 16, 300);
    } else if (warning) {
      ctx.fillStyle = '#ffd28c';
      ctx.fillText(t > 74 ? '!! TREMOR PRESENT' : '!! SIGNAL SPIKING', 16, 300);
    } else {
      ctx.fillStyle = '#5fc9bb';
      ctx.fillText(
        song.isSilence ? 'SIGNAL HELD' : `SIGNAL LOCKED ${this.hasVideo ? '// VIDEO' : '// CODE'}`,
        16,
        300,
      );
    }
    tu.hudTex.needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.tubes = [];
  }
}
