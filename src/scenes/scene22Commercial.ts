import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { RoboticCrane } from '../engine/craneRig';
import { ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDarkWoodPlankTextures,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';

/**
 * 22. THE COMMERCIAL
 *
 * 2:47 AM late-night television infomercial ("LOTTY").
 * A warm, cozy late-night living room built for television — wood paneling,
 * warm cream plaster, rug, couch with folded blanket, armchair, coffee table,
 * bookshelf with plant, glowing table lamps, warm fireplace hearth, curtains,
 * rainy night window, slightly crooked pictures, corner CRT + monitors playing
 * the synced Raindrops video, and a lived-in kitchen corner — invaded by
 * rotating game-show display pedestals, a warm sunburst arch, marquee LOTTY
 * bulbs, stacked LOTTY unboxing boxes, Before/After booths, durability test,
 * and "Operators Standing By" phone desks.
 *
 * Standing Lottys stay planted and deadpan with varied natural idles (no weird
 * turning animation); only the display pedestals rotate beneath their feet.
 * At the end, the studio lamps dim to warm late-night table lamps, rain falls
 * on the window, confetti rests on the wood floor, and one lone Lotty turns
 * slowly on the center pedestal forever.
 */

const ACTOR_SCALE = 0.86;
const PEDESTAL_TOP_Y = 0.36;

interface PedestalRig {
  group: THREE.Group;
  turntable: THREE.Group;
  rimMat: THREE.MeshStandardMaterial;
  actor: ManActor;
  shadow: THREE.Mesh;
  basePos: THREE.Vector3;
  spinSpeed: number;
  appearAt: number;
  retireAt: number;
  seed: number;
  facingYaw: number;
}

interface CommShot {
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

const SEQ_SHOTS: CommShot[] = [
  // 0-10s: Warm living-room wide push onto center game-show pedestal & LOTTY marquee
  { t0: 0, t1: 10, posA: [-1.85, 2.25, 6.0], posB: [0.3, 1.78, 4.35], lookA: [0, 1.38, -0.2], lookB: [0, 1.44, 0.0], mmA: 25, mmB: 32, crane: true },
  // 10-20s: Medium-close arc past flanking Raindrops CRT & warm lamps (for feature callouts)
  { t0: 10, t1: 20, posA: [1.35, 1.72, 2.85], posB: [-1.15, 1.78, 2.75], lookA: [0, 1.48, 0.0], lookB: [0, 1.5, 0.0], mmA: 38, mmB: 44 },
  // 20-35s: BUT WAIT, THERE'S MORE! Pull right to reveal the 2nd Free Lotty pedestal rising beside hero
  { t0: 20, t1: 35, posA: [-0.45, 1.76, 3.95], posB: [1.95, 1.84, 3.85], lookA: [0.68, 1.38, 0.12], lookB: [0.78, 1.42, 0.12], mmA: 30, mmB: 34 },
  // 35-44s: Cozy Living Room demo bay — sofa, blanket, coffee table, fireplace glow, rainy window
  { t0: 35, t1: 44, posA: [-1.45, 1.72, 3.65], posB: [-2.45, 1.65, 3.15], lookA: [-3.7, 1.24, 0.55], lookB: [-3.7, 1.32, 0.55], mmA: 30, mmB: 36 },
  // 44-53s: Lived-in Kitchen corner + durability test
  { t0: 44, t1: 53, posA: [1.35, 1.82, 3.75], posB: [2.45, 1.68, 3.1], lookA: [3.65, 1.28, 0.5], lookB: [3.65, 1.34, 0.5], mmA: 30, mmB: 38 },
  // 53-62s: Rear-left BEFORE / AFTER twin rooms
  { t0: 53, t1: 62, posA: [-1.25, 1.88, -0.35], posB: [-2.55, 1.76, -0.65], lookA: [-2.45, 1.36, -3.25], lookB: [-2.15, 1.38, -3.25], mmA: 30, mmB: 35 },
  // 62-72.7s: Rear-right OPERATORS STANDING BY phone bank row & stacked LOTTY boxes
  { t0: 62, t1: 72.7, posA: [3.45, 1.85, -0.55], posB: [1.45, 2.05, 1.25], lookA: [2.35, 1.28, -3.25], lookB: [0.25, 1.45, -0.45], mmA: 32, mmB: 28, crane: true },
  // 72.7-84s: 1:18 SHOWROOM BLOWOUT — soaring crane sweep around every turning pedestal & confetti
  { t0: 72.7, t1: 84, posA: [-3.4, 3.35, 5.2], posB: [3.15, 2.65, 4.95], lookA: [0, 1.45, -0.45], lookB: [0.15, 1.5, -0.3], mmA: 24, mmB: 27, crane: true, rollDeg: 1.8 },
  // 84-99s: Low hero infomercial power angle framed above bottom 1-800 banner
  { t0: 84, t1: 99, posA: [-1.05, 1.28, 2.95], posB: [0.95, 1.35, 2.85], lookA: [0, 1.46, 0.0], lookB: [0.15, 1.48, -0.1], mmA: 34, mmB: 38 },
  // 99-114s: Studio monitor + showroom semi-circle pan + stacked boxes
  { t0: 99, t1: 114, posA: [-2.45, 2.15, 3.55], posB: [2.25, 2.25, 3.75], lookA: [-0.85, 1.5, -1.6], lookB: [0.85, 1.5, -1.6], mmA: 28, mmB: 30 },
  // 114-126s: Testimonial medium close-up on deadpan hero & 2nd Free Lotty
  { t0: 114, t1: 126, posA: [0.85, 1.72, 2.75], posB: [0.45, 1.68, 2.55], lookA: [0.35, 1.52, 0.08], lookB: [0.1, 1.54, 0.02], mmA: 42, mmB: 48 },
  // 126-152s: Valley — quiet 2:47 AM cozy living-room glow drifting across wide floor
  { t0: 126, t1: 152, posA: [3.2, 2.75, 5.4], posB: [-3.1, 2.45, 5.2], lookA: [0, 1.35, -0.4], lookB: [0, 1.35, -0.4], mmA: 25, mmB: 27, crane: true },
  // 152-175s: Quiet push on center pedestal, Raindrops CRT & rainy window
  { t0: 152, t1: 175, posA: [-1.45, 1.68, 3.4], posB: [0.95, 1.65, 2.95], lookA: [0, 1.48, -0.1], lookB: [0, 1.5, -0.05], mmA: 34, mmB: 40 },
  // 175-191s: Rebuild — sweep past Living Room & Operators toward main stage
  { t0: 175, t1: 191, posA: [-2.85, 2.35, 4.15], posB: [1.85, 2.05, 4.2], lookA: [-1.2, 1.35, -0.6], lookB: [0.3, 1.42, -0.2], mmA: 26, mmB: 30, crane: true },
  // 191-204s: 3:15 Surge — celebratory high arc across full showroom
  { t0: 191, t1: 204, posA: [2.95, 2.85, 4.65], posB: [-2.35, 2.25, 4.45], lookA: [0.1, 1.42, -0.35], lookB: [0, 1.46, -0.15], mmA: 26, mmB: 29, crane: true },
  // 204-228s: Warm 2:47 AM ending — lamps only, rain on window, confetti on floor, one Lotty turning slowly
  { t0: 204, t1: 228, posA: [-0.95, 1.72, 3.55], posB: [0.22, 1.92, 5.45], lookA: [0, 1.46, 0], lookB: [0, 1.4, 0], mmA: 35, mmB: 26, crane: true },
];

function createWarmSunburstArchTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  const cx = cv.width * 0.5;
  const cy = cv.height * 0.88;

  ctx.fillStyle = '#f6dfb2';
  ctx.fillRect(0, 0, cv.width, cv.height);

  const rays = 18;
  for (let i = 0; i < rays; i++) {
    const a0 = Math.PI + (i / rays) * Math.PI;
    const a1 = Math.PI + ((i + 0.5) / rays) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a0) * 620, cy + Math.sin(a0) * 620);
    ctx.lineTo(cx + Math.cos(a1) * 620, cy + Math.sin(a1) * 620);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#f0b849' : '#d96b38';
    ctx.fill();
  }

  const grad = ctx.createRadialGradient(cx, cy * 0.72, 15, cx, cy * 0.72, 280);
  grad.addColorStop(0, 'rgba(255, 246, 210, 0.85)');
  grad.addColorStop(1, 'rgba(130, 62, 24, 0.18)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, cv.width, cv.height);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMarqueeLottyTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 144;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#401a0e';
  ctx.fillRect(0, 0, 512, 144);
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 128);
  ctx.fillStyle = '#fff5cf';
  ctx.font = '900 84px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LOTTY', 256, 76);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWovenRugTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#6f2e24';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#d4a65a';
  ctx.lineWidth = 18;
  ctx.strokeRect(26, 26, 460, 460);
  ctx.strokeStyle = '#334854';
  ctx.lineWidth = 10;
  ctx.strokeRect(56, 56, 400, 400);
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,230,190,0.06)' : 'rgba(20,10,6,0.08)';
    ctx.fillRect((i * 137) % 512, (i * 251) % 512, 3, 2);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCardboardLottyTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#b98d59';
  ctx.fillRect(0, 0, 256, 512);
  for (let y = 0; y < 512; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(70,45,20,0.06)' : 'rgba(255,225,185,0.04)';
    ctx.fillRect(0, y, 256, 2);
  }
  ctx.strokeStyle = '#2c1c0e';
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 86, 220, 110);
  ctx.fillStyle = '#1f1309';
  ctx.font = '900 50px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('LOTTY', 128, 150);
  ctx.font = '700 18px sans-serif';
  ctx.fillText('THIS SIDE UP ↑', 128, 234);
  ctx.fillText('FRAGILE: STARE', 128, 262);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBaySignTexture(
  title: string,
  subtitle: string,
  bg: string,
  fg: string,
  accent: string,
): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 160;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.font = '900 50px sans-serif';
  ctx.fillText(title, 256, 74);
  ctx.fillStyle = accent;
  ctx.font = '700 26px sans-serif';
  ctx.fillText(subtitle, 256, 122);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMonitorFallbackTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 320;
  cv.height = 240;
  const ctx = cv.getContext('2d')!;
  const bars = ['#f0f0f0', '#ffe135', '#27e5e5', '#4ae54a', '#e84ae8', '#f03b3b', '#2b55f0'];
  const bw = cv.width / bars.length;
  bars.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(i * bw, 0, bw + 1, 180);
  });
  ctx.fillStyle = '#14100d';
  ctx.fillRect(0, 180, cv.width, 60);
  ctx.fillStyle = '#ffe135';
  ctx.font = '900 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('LOTTY · 2:47 AM', cv.width / 2, 218);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRainWindowTexture(): [HTMLCanvasElement, CanvasRenderingContext2D, THREE.CanvasTexture] {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return [cv, ctx, tex];
}

export class CommercialSimulation implements RoomSimulation {
  public readonly id = 22;

  private camera!: THREE.PerspectiveCamera;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  private pedestals: PedestalRig[] = [];
  private demoActors: {
    actor: ManActor;
    seed: number;
    jawScale: number;
    hasHeadset?: boolean;
    headsetGroup?: THREE.Group;
  }[] = [];

  private monitorScreenMats: THREE.MeshBasicMaterial[] = [];
  private fallbackMonitorTex!: THREE.CanvasTexture;

  private studioKey!: THREE.DirectionalLight;
  private studioFill!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private fireplaceLight!: THREE.PointLight;
  private lampLights: THREE.PointLight[] = [];
  private chaseLights: THREE.PointLight[] = [];
  private chaseBulbs: THREE.MeshStandardMaterial[] = [];
  private phoneLedMats: THREE.MeshBasicMaterial[] = [];
  private malletPivot = new THREE.Group();
  private rockingBoxGroup = new THREE.Group();

  private rainWinCtx!: CanvasRenderingContext2D;
  private rainWinTex!: THREE.CanvasTexture;
  private lastRainDraw = -999;

  private confettiMesh!: THREE.InstancedMesh;
  private confettiData: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    rz: number;
    phase: number;
    landed: boolean;
  }[] = [];
  private _dummy = new THREE.Object3D();

  private crane!: RoboticCrane;
  private _camPos = new THREE.Vector3();
  private _camLook = new THREE.Vector3();
  private _tmpHead = new THREE.Vector3();

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x281b12);
    scene.fog = new THREE.FogExp2(0x281b12, 0.014);

    // Warm amber & cream television living-room illumination (softened studio lights + practical warm lamps)
    this.hemiLight = new THREE.HemisphereLight(0xffe9c7, 0x452c1b, 1.15);
    scene.add(this.hemiLight);

    this.studioKey = new THREE.DirectionalLight(0xffefd6, 1.55);
    this.studioKey.position.set(3.2, 6.2, 5.8);
    this.studioKey.castShadow = true;
    this.studioKey.shadow.mapSize.set(1024, 1024);
    this.studioKey.shadow.bias = -0.0005;
    scene.add(this.studioKey);

    this.studioFill = new THREE.DirectionalLight(0xffd7ab, 0.88);
    this.studioFill.position.set(-4.8, 4.4, 3.8);
    scene.add(this.studioFill);

    this.fireplaceLight = new THREE.PointLight(0xff7d29, 2.2, 7.5, 1.4);
    this.fireplaceLight.position.set(-4.6, 0.72, -1.35);
    scene.add(this.fireplaceLight);

    // Practical table lamp lights (stay glowing warmly at 2:47 AM ending)
    const lampCoords: [number, number, number][] = [
      [-1.95, 1.38, -0.35],
      [1.95, 1.38, -0.35],
      [-4.1, 1.25, 1.65],
    ];
    lampCoords.forEach(([lx, ly, lz]) => {
      const lp = new THREE.PointLight(0xffcb82, 1.75, 5.5, 1.5);
      lp.position.set(lx, ly, lz);
      scene.add(lp);
      this.lampLights.push(lp);
    });

    const chaseColors = [0xffcf56, 0xff7052, 0xffe49c];
    chaseColors.forEach((col, i) => {
      const pl = new THREE.PointLight(col, 0.55, 11, 1.25);
      pl.position.set((i - 1) * 3.4, 3.9, 0.9);
      scene.add(pl);
      this.chaseLights.push(pl);
    });

    const D = this.disposables;
    const mat = (color: number, roughness = 0.55, metalness = 0.1, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
      D.push(m);
      return m;
    };

    const contactTex = createContactShadowTexture();
    const woodTex = createDarkWoodPlankTextures(this.maxAniso, 6, 5);
    const archTex = createWarmSunburstArchTexture();
    const marqueeTex = createMarqueeLottyTexture();
    const rugTex = createWovenRugTexture();
    const boxTex = createCardboardLottyTexture();
    this.fallbackMonitorTex = createMonitorFallbackTexture();
    const [, rCtx, rTex] = createRainWindowTexture();
    this.rainWinCtx = rCtx;
    this.rainWinTex = rTex;
    D.push(
      contactTex,
      woodTex.map,
      woodTex.bumpMap,
      archTex,
      marqueeTex,
      rugTex,
      boxTex,
      this.fallbackMonitorTex,
      rTex,
    );
    const brushedSet = getSharedBrushedMetalTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();

    // ---- Polished hardwood living-room floor + cozy woven center rug
    const floorGeo = new THREE.PlaneGeometry(22, 18);
    const floorMat = new THREE.MeshStandardMaterial({
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.015,
      color: 0x7c5338,
      roughness: 0.28, // reflections pool softly on hardwood
      metalness: 0.08,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    D.push(floorGeo, floorMat);

    const rugMat = new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.9 });
    const mainRug = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.02, 3.8), rugMat);
    mainRug.position.set(0, 0.01, 0.25);
    mainRug.receiveShadow = true;
    scene.add(mainRug);
    D.push(rugMat, mainRug.geometry);

    // ---- Warm cream plaster walls + walnut wood wainscoting + baseboards + corner grime
    const plasterMat = mat(0xe6d3b3, 0.85, 0.02);
    const woodPanelMat = mat(0x4b2c1a, 0.48, 0.06, {
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.009,
    });
    const trimMat = mat(0x361e11, 0.42, 0.08);

    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(18, 6.2), plasterMat);
    backWall.position.set(0, 3.1, -5.2);
    backWall.receiveShadow = true;
    scene.add(backWall);
    const backWainscot = new THREE.Mesh(new THREE.BoxGeometry(18, 1.35, 0.08), woodPanelMat);
    backWainscot.position.set(0, 0.675, -5.16);
    const backBaseboard = new THREE.Mesh(new THREE.BoxGeometry(18, 0.14, 0.11), trimMat);
    backBaseboard.position.set(0, 0.07, -5.15);
    scene.add(backWainscot, backBaseboard);
    D.push(backWall.geometry, backWainscot.geometry, backBaseboard.geometry);

    [-6.6, 6.6].forEach((wx) => {
      const sideWall = new THREE.Mesh(new THREE.PlaneGeometry(14, 6.2), plasterMat);
      sideWall.position.set(wx, 3.1, -0.5);
      sideWall.rotation.y = wx < 0 ? Math.PI / 2 : -Math.PI / 2;
      sideWall.receiveShadow = true;
      scene.add(sideWall);
      const sideWain = new THREE.Mesh(new THREE.BoxGeometry(14, 1.35, 0.08), woodPanelMat);
      sideWain.position.set(wx < 0 ? wx + 0.04 : wx - 0.04, 0.675, -0.5);
      sideWain.rotation.y = wx < 0 ? Math.PI / 2 : -Math.PI / 2;
      const sideBase = new THREE.Mesh(new THREE.BoxGeometry(14, 0.14, 0.11), trimMat);
      sideBase.position.set(wx < 0 ? wx + 0.055 : wx - 0.055, 0.07, -0.5);
      sideBase.rotation.y = wx < 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(sideWain, sideBase);
      D.push(sideWall.geometry, sideWain.geometry, sideBase.geometry);
    });

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const backGrime = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 0.7), grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.004, -4.82);
    scene.add(backGrime);
    D.push(grimeMat, backGrime.geometry);

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(18, 16), mat(0xcfbba0, 0.92, 0));
    ceiling.position.set(0, 5.4, -0.5);
    ceiling.rotation.x = Math.PI / 2;
    scene.add(ceiling);
    D.push(ceiling.geometry);

    // ---- Warm painted sunburst arch + LOTTY theater-marquee bulb sign behind hero pedestal
    const archGroup = new THREE.Group();
    archGroup.position.set(0, 0, -1.95);
    scene.add(archGroup);

    const archMat = new THREE.MeshStandardMaterial({
      map: archTex,
      emissive: new THREE.Color(0xffb85c),
      emissiveMap: archTex,
      emissiveIntensity: 0.28,
      roughness: 0.62,
    });
    const archDisc = new THREE.Mesh(new THREE.CircleGeometry(2.15, 36, 0, Math.PI), archMat);
    archDisc.position.set(0, 0.45, 0);
    archGroup.add(archDisc);
    const archBase = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.45, 0.14), trimMat);
    archBase.position.set(0, 0.225, -0.02);
    archGroup.add(archBase);

    const marqueeMat = new THREE.MeshBasicMaterial({ map: marqueeTex });
    const marqueeSign = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 0.66), marqueeMat);
    marqueeSign.position.set(0, 2.92, 0.05);
    archGroup.add(marqueeSign);

    const bulbGeo = new THREE.SphereGeometry(0.055, 8, 8);
    D.push(archMat, archDisc.geometry, archBase.geometry, marqueeMat, marqueeSign.geometry, bulbGeo);
    for (let i = -6; i <= 6; i++) {
      const bMat = new THREE.MeshStandardMaterial({
        color: 0xfff5d6,
        emissive: 0xffc845,
        emissiveIntensity: 1.0,
        roughness: 0.2,
      });
      this.chaseBulbs.push(bMat);
      D.push(bMat);
      const bulb = new THREE.Mesh(bulbGeo, bMat);
      bulb.position.set(i * 0.19, 3.28, 0.08);
      archGroup.add(bulb);
    }

    // ---- Rainy Night Window with Velvet Curtains (center-left back wall)
    const curtainMat = mat(0x7c2e28, 0.86);
    const winGroup = new THREE.Group();
    winGroup.position.set(-4.35, 2.35, -5.08);
    scene.add(winGroup);
    const winGlassMat = new THREE.MeshBasicMaterial({ map: this.rainWinTex });
    const winGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.85), winGlassMat);
    winGroup.add(winGlass);
    const winFrame = new THREE.Mesh(new THREE.BoxGeometry(1.66, 2.0, 0.08), trimMat);
    winFrame.position.z = -0.05;
    winGroup.add(winFrame);
    [-0.92, 0.92].forEach((cx) => {
      const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.35, 0.14), curtainMat);
      curtain.position.set(cx, -0.08, 0.08);
      winGroup.add(curtain);
      D.push(curtain.geometry);
    });
    D.push(winGlassMat, winGlass.geometry, winFrame.geometry);

    // ---- Practical Cozy Living-Room Props: Fireplace Hearth, Bookshelf, Table Lamps, Crooked Frames
    const hearth = new THREE.Group();
    hearth.position.set(-5.35, 0, -1.35);
    hearth.rotation.y = Math.PI / 2;
    scene.add(hearth);
    const brickMat = mat(0x5a281d, 0.88);
    const mantle = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.35, 0.42), trimMat);
    mantle.position.y = 0.675;
    hearth.add(mantle);
    const firebox = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.3), mat(0x160c07, 0.95));
    firebox.position.set(0, 0.42, 0.1);
    hearth.add(firebox);
    const emberMat = new THREE.MeshBasicMaterial({ color: 0xff7b24 });
    const ember = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.14), emberMat);
    ember.position.set(0, 0.2, 0.18);
    hearth.add(ember);
    D.push(brickMat, mantle.geometry, firebox.geometry, emberMat, ember.geometry);

    // Bookshelf + books + plant
    const shelf = new THREE.Group();
    shelf.position.set(-2.3, 0, -4.82);
    scene.add(shelf);
    const shelfBody = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.05, 0.38), woodPanelMat);
    shelfBody.position.y = 1.025;
    shelfBody.castShadow = true;
    shelf.add(shelfBody);
    const bookColors = [0x9e3b33, 0x3b6e8c, 0xd4a65a, 0x4b7748];
    for (let r = 0; r < 3; r++) {
      for (let b = 0; b < 5; b++) {
        const bMat = mat(bookColors[(r + b) % bookColors.length], 0.75);
        const bk = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.22), bMat);
        bk.position.set(-0.42 + b * 0.14, 0.56 + r * 0.52, 0.08);
        shelf.add(bk);
        D.push(bk.geometry);
      }
    }
    const potMat = mat(0xb85b3b, 0.72);
    const plantMat = mat(0x3a6b35, 0.8);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.18, 12), potMat);
    pot.position.set(0.36, 2.14, 0);
    shelf.add(pot);
    const leaves = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), plantMat);
    leaves.position.set(0.36, 2.36, 0);
    shelf.add(leaves);
    D.push(shelfBody.geometry, pot.geometry, leaves.geometry);

    // Crooked framed wall pictures with painted inner mat & glass reflection sheen
    const picInnerMat = mat(0xd8c8ae, 0.65, 0.05);
    const picGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.14,
      clearcoat: 1.0,
    });
    D.push(picGlassMat);
    [[-0.85, 2.45, -5.15, 0.06], [1.45, 2.5, -5.15, -0.05]].forEach(([px, py, pz, rot]) => {
      const pic = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.48, 0.04), trimMat);
      pic.position.set(px, py, pz);
      pic.rotation.z = rot;
      const matBoard = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), picInnerMat);
      matBoard.position.z = 0.022;
      const glassOverlay = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.38), picGlassMat);
      glassOverlay.position.z = 0.026;
      pic.add(matBoard, glassOverlay);
      scene.add(pic);
      D.push(pic.geometry, matBoard.geometry, glassOverlay.geometry);
    });

    // Practical glowing table lamps flanking the hero pedestal + floor bounce pools & contact shadows
    const propShMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    const warmPoolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffc46b,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    D.push(propShMat, warmPoolMat);
    const hearthPool = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.4), warmPoolMat);
    hearthPool.rotation.x = -Math.PI / 2;
    hearthPool.position.set(-4.5, 0.006, -1.35);
    scene.add(hearthPool);
    D.push(hearthPool.geometry);

    const lampShadeMat = new THREE.MeshStandardMaterial({
      color: 0xffe6b3,
      emissive: 0xffb852,
      emissiveIntensity: 0.9,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    D.push(lampShadeMat);
    [[-1.95, -0.35], [1.95, -0.35]].forEach(([lx, lz]) => {
      const table = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.72, 16), woodPanelMat);
      table.position.set(lx, 0.36, lz);
      table.castShadow = true;
      scene.add(table);
      const tSh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), propShMat);
      tSh.rotation.x = -Math.PI / 2;
      tSh.position.set(lx, 0.023, lz);
      const tPool = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), warmPoolMat);
      tPool.rotation.x = -Math.PI / 2;
      tPool.position.set(lx, 0.025, lz);
      scene.add(tSh, tPool);
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.36, 12), mat(0xd4a455, 0.25, 0.75));
      stand.position.set(lx, 0.9, lz);
      scene.add(stand);
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.28, 18, 1, true), lampShadeMat);
      shade.position.set(lx, 1.18, lz);
      scene.add(shade);
      D.push(table.geometry, tSh.geometry, tPool.geometry, stand.geometry, shade.geometry);
    });

    // ---- Corner CRT + Flanking Broadcast Monitors playing synced Raindrops video
    const activeTex = assets.videoTexture ?? this.fallbackMonitorTex;
    const monitorCaseMat = mat(0x28221e, 0.36, 0.38, {
      roughnessMap: brushedSet.roughnessMap,
    });
    const trussMat = mat(0x7c6f63, 0.3, 0.72, {
      roughnessMap: brushedSet.roughnessMap,
      bumpMap: brushedSet.bumpMap,
      bumpScale: 0.006,
    });
    const monitorPositions: { x: number; y: number; z: number; ry: number; s: number }[] = [
      { x: -1.62, y: 1.56, z: -1.22, ry: 0.24, s: 0.88 },
      { x: 1.62, y: 1.56, z: -1.22, ry: -0.24, s: 0.88 },
      { x: -4.45, y: 1.15, z: -1.65, ry: 0.95, s: 0.76 }, // cozy CRT in living room corner
    ];
    monitorPositions.forEach((mp) => {
      const stand = new THREE.Group();
      stand.position.set(mp.x, 0, mp.z);
      stand.rotation.y = mp.ry;
      stand.scale.setScalar(mp.s);
      scene.add(stand);

      const mSh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), propShMat);
      mSh.rotation.x = -Math.PI / 2;
      mSh.position.y = 0.023;
      stand.add(mSh);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, mp.y - 0.35, 12), trussMat);
      post.position.y = (mp.y - 0.35) * 0.5;
      stand.add(post);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 16), monitorCaseMat);
      base.position.y = 0.03;
      stand.add(base);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.04, 0.24), monitorCaseMat);
      frame.position.y = mp.y;
      frame.castShadow = true;
      stand.add(frame);

      const scrMat = new THREE.MeshBasicMaterial({ map: activeTex });
      this.monitorScreenMats.push(scrMat);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 0.9), scrMat);
      scr.position.set(0, mp.y, 0.125);
      stand.add(scr);

      D.push(mSh.geometry, post.geometry, base.geometry, frame.geometry, scr.geometry, scrMat);
    });

    // ---- Stacked Cardboard LOTTY Boxes in warehouse rows behind showroom
    const boxMat = new THREE.MeshStandardMaterial({ map: boxTex, roughness: 0.85 });
    const boxGeo = new THREE.BoxGeometry(0.62, 1.48, 0.62);
    D.push(boxMat, boxGeo);
    const boxCoords: [number, number, number, number][] = [
      [-1.05, 0.74, -3.75, 0.12],
      [-0.35, 0.74, -4.15, -0.06],
      [0.45, 0.74, -3.85, 0.08],
      [1.15, 0.74, -4.15, -0.14],
      [-0.65, 2.22, -4.15, 0.05],
    ];
    boxCoords.forEach(([bx, by, bz, ry], idx) => {
      const m = new THREE.Mesh(boxGeo, boxMat);
      m.position.set(bx, by, bz);
      m.rotation.y = ry;
      m.castShadow = true;
      if (by < 1.2) {
        const bSh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), propShMat);
        bSh.rotation.x = -Math.PI / 2;
        bSh.position.set(bx, 0.005, bz);
        scene.add(bSh);
        D.push(bSh.geometry);
      }
      if (idx === 2) {
        // One slightly moving/breathing unboxing crate behind the showroom
        this.rockingBoxGroup.position.set(bx, 0, bz);
        m.position.set(0, by, 0);
        this.rockingBoxGroup.add(m);
        scene.add(this.rockingBoxGroup);
      } else {
        scene.add(m);
      }
    });

    // ---- Rotating Display Pedestals (Hero + 2nd Free + 4 Multiplying Showroom Pedestals)
    const pedSpecs: {
      x: number;
      z: number;
      appearAt: number;
      retireAt: number;
      spinSpeed: number;
      isHero: boolean;
      facingYaw: number;
      rimColor: number;
    }[] = [
      { x: 0, z: 0.15, appearAt: -1, retireAt: 999, spinSpeed: 0.48, isHero: true, facingYaw: 0, rimColor: 0xffd23f },
      { x: 1.42, z: 0.28, appearAt: 19.5, retireAt: 204, spinSpeed: -0.58, isHero: false, facingYaw: -0.1, rimColor: 0xff6b4a },
      { x: -1.42, z: -0.52, appearAt: 32, retireAt: 202, spinSpeed: 0.54, isHero: false, facingYaw: 0.14, rimColor: 0xffd23f },
      { x: -0.78, z: -1.55, appearAt: 45, retireAt: 201, spinSpeed: -0.52, isHero: false, facingYaw: 0.08, rimColor: 0xffa62b },
      { x: 0.88, z: -1.55, appearAt: 58, retireAt: 200, spinSpeed: 0.58, isHero: false, facingYaw: -0.08, rimColor: 0xffe49c },
      { x: 0.02, z: -2.2, appearAt: 71, retireAt: 199, spinSpeed: -0.66, isHero: false, facingYaw: 0, rimColor: 0xff5a5f },
    ];

    const pedBaseGeo = new THREE.CylinderGeometry(0.56, 0.64, 0.24, 28);
    const pedTurnGeo = new THREE.CylinderGeometry(0.54, 0.56, 0.12, 28);
    const pedStripeGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.03, 28);
    const shadowGeo = new THREE.PlaneGeometry(1.1, 1.1);
    D.push(pedBaseGeo, pedTurnGeo, pedStripeGeo, shadowGeo);

    const pedBodyMat = mat(0xf6ecd8, 0.24, 0.12);
    const pedTopMat = mat(0xfff7e3, 0.2, 0.15);

    pedSpecs.forEach((spec, idx) => {
      const group = new THREE.Group();
      group.position.set(spec.x, 0, spec.z);
      scene.add(group);

      const baseMesh = new THREE.Mesh(pedBaseGeo, pedBodyMat);
      baseMesh.position.y = 0.12;
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      group.add(baseMesh);
      const baseSh = new THREE.Mesh(shadowGeo, propShMat);
      baseSh.rotation.x = -Math.PI / 2;
      baseSh.scale.setScalar(1.38);
      baseSh.position.y = 0.025;
      group.add(baseSh);
      D.push(baseSh.geometry);

      const turntable = new THREE.Group();
      turntable.position.y = 0.24;
      group.add(turntable);

      const turnDisc = new THREE.Mesh(pedTurnGeo, pedTopMat);
      turnDisc.position.y = 0.06;
      turnDisc.castShadow = true;
      turnDisc.receiveShadow = true;
      turntable.add(turnDisc);

      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        const notch = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, 0.11, 0.04),
          k % 2 === 0 ? monitorCaseMat : pedBodyMat,
        );
        notch.position.set(Math.cos(ang) * 0.545, 0.06, Math.sin(ang) * 0.545);
        notch.rotation.y = -ang;
        turntable.add(notch);
        D.push(notch.geometry);
      }

      const rimMat = new THREE.MeshStandardMaterial({
        color: spec.rimColor,
        emissive: spec.rimColor,
        emissiveIntensity: 0.72,
        roughness: 0.25,
      });
      D.push(rimMat);
      const rimRing = new THREE.Mesh(pedStripeGeo, rimMat);
      rimRing.position.y = 0.11;
      turntable.add(rimRing);

      // Planted deadpan Lotty facing camera (ONLY pedestals rotate)
      const actor = new ManActor(assets, this.maxAniso, {
        lotty: true,
        usePerfTier: !spec.isHero,
        modelSlot: spec.isHero ? 'lotty' : 'man',
      });
      actor.root.scale.setScalar(ACTOR_SCALE);
      actor.root.position.set(0, PEDESTAL_TOP_Y, 0);
      actor.root.rotation.y = spec.facingYaw;
      group.add(actor.root);

      const shMat = new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      D.push(shMat);
      const shadow = new THREE.Mesh(shadowGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(0, PEDESTAL_TOP_Y + 0.004, 0);
      group.add(shadow);

      this.pedestals.push({
        group,
        turntable,
        rimMat,
        actor,
        shadow,
        basePos: new THREE.Vector3(spec.x, 0, spec.z),
        spinSpeed: spec.spinSpeed,
        appearAt: spec.appearAt,
        retireAt: spec.retireAt,
        seed: 100 + idx * 17,
        facingYaw: spec.facingYaw,
      });
    });

    // ---- BAY 1 (Left, x = -3.7, z = 0.55): COZY LIVING ROOM DEMO BAY
    this.buildLivingRoomBay(scene, assets, contactTex);

    // ---- BAY 2 (Right, x = +3.7, z = 0.55): LIVED-IN KITCHEN + DURABILITY TEST
    this.buildKitchenBay(scene, assets, contactTex);

    // ---- BAY 3 (Rear-Left, x = -2.45, z = -3.25): BEFORE / AFTER TWIN ROOMS
    this.buildBeforeAfterBay(scene, assets, contactTex);

    // ---- BAY 4 (Rear-Right, x = +2.35, z = -3.25): OPERATORS STANDING BY PHONE ROW
    this.buildOperatorsBay(scene, assets, contactTex);

    // ---- 1:18 Studio Confetti (single InstancedMesh; settles cleanly onto floor after 1:25)
    const confGeo = new THREE.PlaneGeometry(0.08, 0.13);
    const confMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    const COUNT = 220;
    this.confettiMesh = new THREE.InstancedMesh(confGeo, confMat, COUNT);
    this.confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const palette = [
      new THREE.Color(0xffd23f),
      new THREE.Color(0xff5a5f),
      new THREE.Color(0xffe9b5),
      new THREE.Color(0xff9b42),
      new THREE.Color(0xffffff),
    ];
    for (let i = 0; i < COUNT; i++) {
      this.confettiMesh.setColorAt(i, palette[i % palette.length]);
      const angle = (i * 2.3999) % (Math.PI * 2);
      const rad = 0.6 + ((i * 37) % 100) / 100 * 4.4;
      this.confettiData.push({
        x: Math.cos(angle) * rad,
        y: 3.4 + ((i * 53) % 100) / 100 * 2.8,
        z: Math.sin(angle) * rad * 0.72 - 0.2,
        vx: (((i * 19) % 100) / 100 - 0.5) * 0.45,
        vy: -(0.75 + ((i * 29) % 100) / 100 * 0.85),
        vz: (((i * 41) % 100) / 100 - 0.5) * 0.45,
        rx: (i * 0.7) % 6.28,
        ry: (i * 1.1) % 6.28,
        rz: (i * 1.7) % 6.28,
        phase: (i * 0.31) % 6.28,
        landed: false,
      });
    }
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }
    this.confettiMesh.visible = false;
    scene.add(this.confettiMesh);
    D.push(confGeo, confMat);

    this.crane = new RoboticCrane([0, 0, 7.6], [
      { t: 0, pos: [-1.85, 2.25, 6.0], look: [0, 1.38, -0.2], mm: 25 },
      { t: 16, pos: [1.25, 1.75, 2.95], look: [0, 1.48, 0.05], mm: 36 },
      { t: 28, pos: [1.95, 1.84, 3.85], look: [0.78, 1.42, 0.12], mm: 33 },
      { t: 40, pos: [-2.35, 1.72, 3.35], look: [-3.65, 1.32, 0.55], mm: 34 },
      { t: 50, pos: [2.35, 1.74, 3.25], look: [3.65, 1.34, 0.5], mm: 34 },
      { t: 58, pos: [-2.45, 1.82, -0.55], look: [-2.25, 1.38, -3.25], mm: 34 },
      { t: 68, pos: [3.35, 1.88, -0.45], look: [2.25, 1.32, -3.25], mm: 32 },
      { t: 78, pos: [-3.2, 3.35, 5.1], look: [0, 1.46, -0.4], mm: 24, rollDeg: 1.8 },
      { t: 92, pos: [2.65, 2.25, 4.45], look: [0, 1.48, -0.15], mm: 29 },
      { t: 118, pos: [0.55, 1.72, 2.75], look: [0.1, 1.52, 0.02], mm: 42 },
      { t: 145, pos: [-3.05, 2.55, 5.2], look: [0, 1.38, -0.35], mm: 26 },
      { t: 170, pos: [1.05, 1.68, 3.15], look: [0, 1.48, -0.05], mm: 36 },
      { t: 196, pos: [2.85, 2.75, 4.6], look: [0.05, 1.44, -0.25], mm: 27 },
      { t: 227.8, pos: [0.22, 1.92, 5.45], look: [0, 1.4, 0], mm: 26 },
    ]);
    this.applyCamera(0, 'sequence');
  }

  private buildLivingRoomBay(
    scene: THREE.Scene,
    assets: AssetStore,
    contactTex: THREE.Texture,
  ): void {
    const D = this.disposables;
    const bay = new THREE.Group();
    bay.position.set(-3.7, 0, 0.55);
    bay.rotation.y = 0.55;
    scene.add(bay);

    const rugMat = new THREE.MeshStandardMaterial({ color: 0x8f3f30, roughness: 0.92 });
    const rug = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.025, 1.95), rugMat);
    rug.position.y = 0.012;
    rug.receiveShadow = true;
    bay.add(rug);
    D.push(rug.geometry, rugMat);

    // Warm fabric couch with cushions & folded throw blanket
    const sofaMat = new THREE.MeshStandardMaterial({ color: 0x70513b, roughness: 0.82 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: 0x9b704e, roughness: 0.85 });
    const blanketMat = new THREE.MeshStandardMaterial({ color: 0xc97b42, roughness: 0.88 });
    const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.42, 0.76), sofaMat);
    sofaBase.position.set(-0.2, 0.22, -0.42);
    sofaBase.castShadow = true;
    bay.add(sofaBase);
    const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.52, 0.2), sofaMat);
    sofaBack.position.set(-0.2, 0.58, -0.7);
    sofaBack.castShadow = true;
    bay.add(sofaBack);
    [-0.65, 0.25].forEach((cx) => {
      const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.16), cushionMat);
      cushion.position.set(cx, 0.52, -0.52);
      cushion.rotation.x = -0.18;
      bay.add(cushion);
      D.push(cushion.geometry);
    });
    const foldedBlanket = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.1, 0.55), blanketMat);
    foldedBlanket.position.set(-0.85, 0.46, -0.38);
    bay.add(foldedBlanket);
    [-0.98, 0.58].forEach((ax) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.52, 0.76), sofaMat);
      arm.position.set(ax, 0.34, -0.42);
      bay.add(arm);
      D.push(arm.geometry);
    });
    D.push(sofaMat, cushionMat, blanketMat, sofaBase.geometry, sofaBack.geometry, foldedBlanket.geometry);

    // Armchair & coffee table
    const armChair = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.58, 0.72), cushionMat);
    armChair.position.set(-1.35, 0.29, 0.35);
    armChair.rotation.y = 0.55;
    armChair.castShadow = true;
    bay.add(armChair);

    const tableMat = new THREE.MeshStandardMaterial({ color: 0x5c361e, roughness: 0.36 });
    const table = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.52), tableMat);
    table.position.set(-0.2, 0.34, 0.38);
    bay.add(table);
    D.push(tableMat, armChair.geometry, table.geometry);

    const signTex = createBaySignTexture('IN THE LIVING ROOM!', 'FAMILY DELIGHTED', '#ffe135', '#151515', '#e52521');
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.52), signMat);
    sign.position.set(-0.15, 2.25, -0.75);
    bay.add(sign);
    D.push(signTex, signMat, sign.geometry);

    const actor = new ManActor(assets, this.maxAniso, {
      lotty: true,
      usePerfTier: true,
      modelSlot: 'man',
    });
    actor.root.scale.setScalar(ACTOR_SCALE);
    actor.root.position.set(0.88, 0, 0.1);
    actor.root.rotation.y = -0.15;
    bay.add(actor.root);

    const shMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), shMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0.88, 0.028, 0.1);
    bay.add(shadow);
    D.push(shMat, shadow.geometry);

    this.demoActors.push({ actor, seed: 301, jawScale: 0.45 });
  }

  private buildKitchenBay(
    scene: THREE.Scene,
    assets: AssetStore,
    contactTex: THREE.Texture,
  ): void {
    const D = this.disposables;
    const bay = new THREE.Group();
    bay.position.set(3.7, 0, 0.55);
    bay.rotation.y = -0.55;
    scene.add(bay);

    const cabMat = new THREE.MeshStandardMaterial({ color: 0x6f4327, roughness: 0.44 });
    const topMat = new THREE.MeshStandardMaterial({ color: 0xdccbb2, roughness: 0.25, metalness: 0.1 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.2, metalness: 0.85 });
    const fridgeMat = new THREE.MeshStandardMaterial({ color: 0xede6d8, roughness: 0.34, metalness: 0.18 });

    const counter = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.84, 0.72), cabMat);
    counter.position.set(0, 0.42, 0.18);
    counter.castShadow = true;
    counter.receiveShadow = true;
    bay.add(counter);
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.06, 0.78), topMat);
    counterTop.position.set(0, 0.87, 0.18);
    bay.add(counterTop);

    // Lived-in fridge beside counter + kettle & mugs + under-cabinet warm light strip
    const fridge = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.88, 0.74), fridgeMat);
    fridge.position.set(1.38, 0.94, 0.08);
    fridge.castShadow = true;
    bay.add(fridge);

    const kettle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.2, 14), chromeMat);
    kettle.position.set(-0.52, 1.0, 0.16);
    bay.add(kettle);
    const mugMat = new THREE.MeshStandardMaterial({ color: 0xc9523b, roughness: 0.35 });
    [-0.12, 0.05].forEach((mx) => {
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.04, 0.1, 12), mugMat);
      mug.position.set(mx, 0.95, 0.25);
      bay.add(mug);
      D.push(mug.geometry);
    });
    const cerealMat = new THREE.MeshStandardMaterial({ color: 0xffc833, roughness: 0.45 });
    const cereal = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.08), cerealMat);
    cereal.position.set(0.52, 1.05, 0.2);
    cereal.rotation.y = -0.25;
    bay.add(cereal);

    const underCabinetMat = new THREE.MeshBasicMaterial({ color: 0xffd58f });
    const underLight = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.03, 0.05), underCabinetMat);
    underLight.position.set(0, 1.48, -0.45);
    bay.add(underLight);

    const signTex = createBaySignTexture('IN THE KITCHEN!', 'NEXT TO THE FRIDGE', '#ffad42', '#1a0e05', '#ffe135');
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.52), signMat);
    sign.position.set(0, 2.25, -0.52);
    bay.add(sign);

    // Durability test bumper + oscillating foam mallet
    const testStandMat = new THREE.MeshStandardMaterial({ color: 0xe52521, roughness: 0.45 });
    const testPad = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), testStandMat);
    testPad.position.set(-1.38, 0.66, 0.28);
    testPad.castShadow = true;
    bay.add(testPad);

    const durSignTex = createBaySignTexture('BUILT TO LAST', 'DURABILITY TESTED!', '#ffe135', '#111111', '#e52521');
    const durSignMat = new THREE.MeshBasicMaterial({ map: durSignTex });
    const durSign = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.32), durSignMat);
    durSign.position.set(-1.28, 1.62, 0.16);
    bay.add(durSign);

    this.malletPivot.position.set(-1.12, 1.32, 0.28);
    bay.add(this.malletPivot);
    const armRod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.66, 10), chromeMat);
    armRod.position.y = -0.33;
    this.malletPivot.add(armRod);
    const foamMat = new THREE.MeshStandardMaterial({ color: 0xffdf35, roughness: 0.65 });
    const foamHead = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.34, 14), foamMat);
    foamHead.rotation.z = Math.PI / 2;
    foamHead.position.y = -0.66;
    this.malletPivot.add(foamHead);

    D.push(
      cabMat,
      topMat,
      chromeMat,
      fridgeMat,
      mugMat,
      cerealMat,
      underCabinetMat,
      foamMat,
      testStandMat,
      durSignTex,
      durSignMat,
      signTex,
      signMat,
      counter.geometry,
      counterTop.geometry,
      fridge.geometry,
      kettle.geometry,
      cereal.geometry,
      underLight.geometry,
      sign.geometry,
      testPad.geometry,
      durSign.geometry,
      armRod.geometry,
      foamHead.geometry,
    );

    const actor = new ManActor(assets, this.maxAniso, {
      lotty: true,
      usePerfTier: true,
      modelSlot: 'man',
    });
    actor.root.scale.setScalar(ACTOR_SCALE);
    actor.root.position.set(0, 0, -0.45);
    bay.add(actor.root);

    const shMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), shMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.015, -0.45);
    bay.add(shadow);
    D.push(shMat, shadow.geometry);

    this.demoActors.push({ actor, seed: 412, jawScale: 0.4 });
  }

  private buildBeforeAfterBay(
    scene: THREE.Scene,
    assets: AssetStore,
    contactTex: THREE.Texture,
  ): void {
    const D = this.disposables;
    const bay = new THREE.Group();
    bay.position.set(-2.45, 0, -3.25);
    bay.rotation.y = 0.24;
    scene.add(bay);

    const dullMat = new THREE.MeshStandardMaterial({ color: 0x5c6068, roughness: 0.92 });
    const brightMat = new THREE.MeshStandardMaterial({
      color: 0xffefc9,
      emissive: 0xffbe54,
      emissiveIntensity: 0.22,
      roughness: 0.38,
    });

    const beforeBooth = new THREE.Mesh(new THREE.BoxGeometry(1.32, 2.35, 0.12), dullMat);
    beforeBooth.position.set(-0.74, 1.175, -0.48);
    bay.add(beforeBooth);

    const afterBooth = new THREE.Mesh(new THREE.BoxGeometry(1.32, 2.35, 0.12), brightMat);
    afterBooth.position.set(0.74, 1.175, -0.48);
    bay.add(afterBooth);

    const divider = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 0.72), dullMat);
    divider.position.set(0, 1.2, -0.18);
    bay.add(divider);

    const bSignTex = createBaySignTexture('BEFORE', 'EMPTY GRAY ROOM', '#42464f', '#d5d8de', '#8a919e');
    const aSignTex = createBaySignTexture('AFTER', 'WITH LOTTY!', '#ffe135', '#111111', '#e52521');
    const bMat = new THREE.MeshBasicMaterial({ map: bSignTex });
    const aMat = new THREE.MeshBasicMaterial({ map: aSignTex });
    const bSign = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 0.38), bMat);
    bSign.position.set(-0.74, 2.12, -0.4);
    const aSign = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 0.38), aMat);
    aSign.position.set(0.74, 2.12, -0.4);
    bay.add(bSign, aSign);

    D.push(
      dullMat,
      brightMat,
      bSignTex,
      aSignTex,
      bMat,
      aMat,
      beforeBooth.geometry,
      afterBooth.geometry,
      divider.geometry,
      bSign.geometry,
      aSign.geometry,
    );

    const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.42, 14), dullMat);
    stool.position.set(-0.74, 0.21, 0);
    bay.add(stool);
    D.push(stool.geometry);

    const actor = new ManActor(assets, this.maxAniso, {
      lotty: true,
      usePerfTier: true,
      modelSlot: 'man',
    });
    actor.root.scale.setScalar(ACTOR_SCALE);
    actor.root.position.set(0.74, 0, 0);
    bay.add(actor.root);

    const shMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), shMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0.74, 0.015, 0);
    bay.add(shadow);
    D.push(shMat, shadow.geometry);

    this.demoActors.push({ actor, seed: 523, jawScale: 0.5 });
  }

  private buildOperatorsBay(
    scene: THREE.Scene,
    assets: AssetStore,
    contactTex: THREE.Texture,
  ): void {
    const D = this.disposables;
    const bay = new THREE.Group();
    bay.position.set(2.35, 0, -3.25);
    bay.rotation.y = -0.24;
    scene.add(bay);

    const deskMat = new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 0.48 });
    const phoneMat = new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.35 });
    const headsetMat = new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.3, metalness: 0.35 });

    const signTex = createBaySignTexture(
      'OPERATORS STANDING BY',
      'CALL 1-800-LOTTY NOW!',
      '#e52521',
      '#ffffff',
      '#ffe135',
    );
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 0.62), signMat);
    sign.position.set(0, 2.28, -0.58);
    bay.add(sign);
    D.push(deskMat, phoneMat, headsetMat, signTex, signMat, sign.geometry);

    const xs = [-0.95, 0, 0.95];
    const deskTopGeo = new THREE.BoxGeometry(0.84, 0.05, 0.48);
    const deskFrontGeo = new THREE.BoxGeometry(0.82, 0.72, 0.05);
    const phoneGeo = new THREE.BoxGeometry(0.22, 0.08, 0.18);
    const ledGeo = new THREE.BoxGeometry(0.035, 0.02, 0.02);
    const shadowGeo = new THREE.PlaneGeometry(0.82, 0.82);
    D.push(deskTopGeo, deskFrontGeo, phoneGeo, ledGeo, shadowGeo);

    xs.forEach((dx, i) => {
      const desk = new THREE.Mesh(deskTopGeo, deskMat);
      desk.position.set(dx, 0.76, 0.25);
      desk.castShadow = true;
      bay.add(desk);

      const apron = new THREE.Mesh(deskFrontGeo, deskMat);
      apron.position.set(dx, 0.38, 0.47);
      bay.add(apron);

      const phone = new THREE.Mesh(phoneGeo, phoneMat);
      phone.position.set(dx + 0.16, 0.82, 0.25);
      bay.add(phone);

      const ledMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
      this.phoneLedMats.push(ledMat);
      D.push(ledMat);
      const led = new THREE.Mesh(ledGeo, ledMat);
      led.position.set(dx + 0.16, 0.87, 0.32);
      bay.add(led);

      const actor = new ManActor(assets, this.maxAniso, {
        lotty: true,
        usePerfTier: true,
        modelSlot: 'man',
      });
      actor.root.scale.setScalar(ACTOR_SCALE);
      actor.root.position.set(dx, 0, -0.15);
      bay.add(actor.root);

      const headset = new THREE.Group();
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 8, 18, Math.PI), headsetMat);
      band.position.y = 0.04;
      headset.add(band);
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.024, 12), headsetMat);
      ear.rotation.z = Math.PI / 2;
      ear.position.set(-0.11, 0.0, 0);
      headset.add(ear);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.13), headsetMat);
      boom.position.set(-0.08, -0.04, 0.06);
      boom.rotation.y = 0.45;
      headset.add(boom);
      scene.add(headset);
      D.push(band.geometry, ear.geometry, boom.geometry);

      const shMat = new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      });
      const shadow = new THREE.Mesh(shadowGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(dx, 0.015, -0.15);
      bay.add(shadow);
      D.push(shMat);

      this.demoActors.push({
        actor,
        seed: 640 + i * 23,
        jawScale: 0.85,
        hasHeadset: true,
        headsetGroup: headset,
      });
    });
  }

  private drawRainWindow(t: number): void {
    if (Math.abs(t - this.lastRainDraw) < 0.07) return;
    this.lastRainDraw = t;
    const ctx = this.rainWinCtx;
    ctx.fillStyle = '#09111f';
    ctx.fillRect(0, 0, 256, 256);
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#0b1628');
    g.addColorStop(1, '#1a2738');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(180, 215, 255, 0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 42; i++) {
      const rx = ((i * 59 + Math.floor(t * 14)) % 256);
      const ry = ((i * 83 + t * 240) % 280) - 24;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 4, ry + 18);
      ctx.stroke();
    }
    // Window muntin crossbars
    ctx.fillStyle = '#24140b';
    ctx.fillRect(123, 0, 10, 256);
    ctx.fillRect(0, 123, 256, 10);
    this.rainWinTex.needsUpdate = true;
  }

  onAssetsChanged(assets: AssetStore): void {
    this.pedestals.forEach((p) => p.actor.rebuildVisual(this.maxAniso));
    this.demoActors.forEach((d) => d.actor.rebuildVisual(this.maxAniso));
    const tex = assets.videoTexture ?? this.fallbackMonitorTex;
    this.monitorScreenMats.forEach((m) => {
      m.map = tex;
      m.needsUpdate = true;
    });
  }

  private applyCamera(time: number, mode: CameraMode): void {
    let mm = 32;
    let rollDeg = 0;

    if (mode === 'one-take') {
      const state = this.crane.evaluate(time, this._camPos, this._camLook);
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
      mm = state.mm;
      rollDeg = state.rollDeg;
    } else {
      let shot = SEQ_SHOTS[SEQ_SHOTS.length - 1];
      for (let i = 0; i < SEQ_SHOTS.length; i++) {
        if (time >= SEQ_SHOTS[i].t0 && time < SEQ_SHOTS[i].t1) {
          shot = SEQ_SHOTS[i];
          break;
        }
      }
      const localU = clamp01((time - shot.t0) / Math.max(0.01, shot.t1 - shot.t0));
      const easeU = shot.crane
        ? localU * localU * localU * (localU * (localU * 6 - 15) + 10)
        : localU * localU * (3 - 2 * localU);

      this._camPos.set(
        THREE.MathUtils.lerp(shot.posA[0], shot.posB[0], easeU),
        THREE.MathUtils.lerp(shot.posA[1], shot.posB[1], easeU),
        THREE.MathUtils.lerp(shot.posA[2], shot.posB[2], easeU),
      );
      if (shot.crane) {
        this._camPos.y += Math.sin(localU * Math.PI) * 0.16;
      }
      this._camLook.set(
        THREE.MathUtils.lerp(shot.lookA[0], shot.lookB[0], easeU),
        THREE.MathUtils.lerp(shot.lookA[1], shot.lookB[1], easeU),
        THREE.MathUtils.lerp(shot.lookA[2], shot.lookB[2], easeU),
      );
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camLook);
      mm = THREE.MathUtils.lerp(shot.mmA, shot.mmB, easeU);
      rollDeg = (shot.rollDeg ?? 0) * Math.sin(localU * Math.PI);
    }

    this.camera.rotation.z += THREE.MathUtils.degToRad(rollDeg);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const { jawDeg } = assets.evaluateVocalAndJaw(t);

    this.drawRainWindow(t);

    const desiredTex = assets.videoTexture ?? this.fallbackMonitorTex;
    for (let i = 0; i < this.monitorScreenMats.length; i++) {
      if (this.monitorScreenMats[i].map !== desiredTex) {
        this.monitorScreenMats[i].map = desiredTex;
        this.monitorScreenMats[i].needsUpdate = true;
      }
    }

    // Rotate pedestals ONLY; actors stand deadpan and planted
    const climaxBoost = 1 + song.climaxFactor * 1.45;
    const outroSlow = 1 - song.outroFactor * 0.48;
    this.pedestals.forEach((p, idx) => {
      const enter = p.appearAt < 0 ? 1 : smoothstep(p.appearAt, p.appearAt + 1.1, t);
      const exit = p.retireAt > 500 ? 1 : 1 - smoothstep(p.retireAt, p.retireAt + 2.2, t);
      const vis = enter * exit;
      p.group.visible = vis > 0.01;
      if (!p.group.visible) return;

      const yLift = (1 - vis) * -0.45;
      p.group.position.set(p.basePos.x, yLift, p.basePos.z);
      p.turntable.rotation.y += p.spinSpeed * climaxBoost * outroSlow * Math.max(dt, 0);
      p.rimMat.emissiveIntensity = 0.55 + song.beatPulse * 0.55 + song.climaxFactor * 0.7;

      p.actor.root.rotation.y = p.facingYaw;
      p.actor.setPose(
        {
          clipKind: 'standingIdle',
          stripHorizontalRootMotion: true,
          idleSeed: p.seed,
          idleStyle: 'standing',
          jawDeg: idx === 0 ? jawDeg * 0.9 : jawDeg * 0.45,
          eyeClosed: ((t * 0.35 + idx * 0.9) % 4.3) < 0.12 ? 1 : 0,
        },
        dt,
      );
    });

    this.demoActors.forEach((d, idx) => {
      const bayFade = 1 - smoothstep(205, 212, t);
      d.actor.root.visible = bayFade > 0.05;
      if (!d.actor.root.visible) {
        if (d.headsetGroup) d.headsetGroup.visible = false;
        return;
      }
      d.actor.setPose(
        {
          clipKind: 'standingIdle',
          stripHorizontalRootMotion: true,
          idleSeed: d.seed,
          idleStyle: 'standing',
          jawDeg: jawDeg * d.jawScale,
          eyeClosed: ((t * 0.4 + idx * 1.15) % 4.7) < 0.12 ? 1 : 0,
        },
        dt,
      );
      if (d.hasHeadset && d.headsetGroup) {
        d.headsetGroup.visible = true;
        if (d.actor.getBoneWorldPosition('head', this._tmpHead)) {
          d.headsetGroup.position.copy(this._tmpHead);
        } else {
          d.actor.root.getWorldPosition(this._tmpHead);
          d.headsetGroup.position.set(this._tmpHead.x, this._tmpHead.y + 1.56, this._tmpHead.z);
        }
        d.headsetGroup.rotation.y = -0.24;
      }
    });

    // Subtle rocking unboxing crate behind showroom
    this.rockingBoxGroup.rotation.z = Math.sin(t * 1.7) * 0.025;

    // Durability mallet + blinking operator phone LEDs
    this.malletPivot.rotation.z = Math.sin(t * 2.6) * 0.48;
    this.phoneLedMats.forEach((m, i) => {
      const on = Math.sin(t * (7 + i * 2.3) + i) > 0;
      m.color.setHex(on ? 0xff3b30 : 0x34c759);
    });

    // Dim studio overheads at the 2:47 AM ending so practical lamps & hearth remain
    const lampEndDim = smoothstep(206, 222, t);
    this.studioKey.intensity = THREE.MathUtils.lerp(1.55, 0.22, lampEndDim);
    this.studioFill.intensity = THREE.MathUtils.lerp(0.88, 0.16, lampEndDim);
    this.hemiLight.intensity = THREE.MathUtils.lerp(1.15, 0.36, lampEndDim);
    this.fireplaceLight.intensity = 1.9 + Math.sin(t * 9.5) * 0.32;
    this.lampLights.forEach((lp, i) => {
      lp.intensity = THREE.MathUtils.lerp(1.75, 2.35, lampEndDim) + Math.sin(t * 3 + i) * 0.08;
    });

    this.chaseLights.forEach((pl, i) => {
      const pulse = 0.5 + 0.5 * Math.sin(t * 8.0 + i * 2.1);
      pl.intensity = (0.35 + song.climaxFactor * 2.2 * (0.4 + pulse * 0.8) + song.beatPulse * 0.5) * (1 - lampEndDim);
    });
    this.chaseBulbs.forEach((bm, i) => {
      const wave = 0.5 + 0.5 * Math.sin(t * 10 - i * 0.7);
      bm.emissiveIntensity = (0.65 + wave * 0.6 + song.climaxFactor * 1.4) * (1 - lampEndDim * 0.7);
    });

    // 1:18 Studio Confetti Shower; rests on floor at ending
    const showConfetti = t >= 72.5;
    this.confettiMesh.visible = showConfetti;
    if (showConfetti) {
      const settling = t >= 84.5;
      const count = this.confettiData.length;
      for (let i = 0; i < count; i++) {
        const c = this.confettiData[i];
        if (!settling) {
          c.landed = false;
          c.y += c.vy * dt;
          c.x += Math.sin(t * 2.2 + c.phase) * 0.35 * dt + c.vx * dt;
          c.z += Math.cos(t * 1.9 + c.phase) * 0.25 * dt + c.vz * dt;
          if (c.y < 0.03) {
            c.y = 4.4 + (i % 5) * 0.35;
          }
          this._dummy.rotation.set(c.rx + t * 3.1, c.ry + t * 2.4, c.rz + t * 1.8);
        } else {
          if (!c.landed) {
            c.y += c.vy * 1.1 * dt;
            if (c.y <= 0.024) {
              c.y = 0.024;
              c.landed = true;
            }
          }
          this._dummy.rotation.set(-Math.PI / 2, c.ry, 0);
        }
        this._dummy.position.set(c.x, c.y, c.z);
        this._dummy.scale.setScalar(1);
        this._dummy.updateMatrix();
        this.confettiMesh.setMatrixAt(i, this._dummy.matrix);
      }
      this.confettiMesh.instanceMatrix.needsUpdate = true;
    }

    this.applyCamera(t, cameraMode);

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._camLook),
      aperture: 0.08,
      exposure: 1.08 + song.climaxFactor * 0.08 - lampEndDim * 0.14,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.pedestals = [];
    this.demoActors = [];
    this.disposables = [];
  }
}
