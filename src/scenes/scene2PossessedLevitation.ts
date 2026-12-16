import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { applyCraneCameraOrientation } from '../engine/craneRig';
import { CENTERED_SUPINE_HALF_LEN, ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDarkWoodPlankTextures,
  getSharedCornerGrimeTexture,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';

/**
 * 2. POSSESSED LEVITATION — Readable Dark Horror Bedroom
 *
 * Every shot reads the entire dark bedroom (walls, ceiling, wood floor,
 * woven rug, window with cold night moonlight coming through horizontal
 * blinds, bedroom door ajar with warm hallway spill light, framed wall
 * gallery, tall bookshelves, books flipping open with turning pages,
 * nightstand + glowing lamp, real bed directly under him with rumpled
 * sheets & blanket falling off the edge) plus seamless Interstellar /
 * Inception camera choreography (direct over-the-top shots, underneath
 * bed-POV shots looking up beneath his suspended body, and smooth horizon rolls).
 */
interface LevKeyframe {
  t: number;
  pos: [number, number, number];
  look: [number, number, number];
  mm: number;
  rollDeg: number;
  follow?: number; // fraction of liftHeight added to look.y
}

interface AnimatedBook {
  root: THREE.Group;
  leftPivot: THREE.Group;
  rightPivot: THREE.Group;
  pages: { pivot: THREE.Group; phase: number; speed: number }[];
  basePos: THREE.Vector3;
  baseRot: [number, number, number];
  floatGain: number;
  phase: number;
}

// Bedroom bounds keep every camera cleanly inside the walls & furniture
// (room x in [-3.4, 3.4], z in [-2.45, 3.75], ceiling y = 3.25).
// Continuous, seamless Catmull-Rom / smootherstep trajectories so there are zero abrupt cuts.
const LEV_KEYS: LevKeyframe[] = [
  // Opening 3/4 wide bedroom reveal showing walls, pictures, bookshelf, blinds & ajar door
  { t: 0.0,   pos: [2.25, 1.78, 1.95],  look: [0.0, 0.88, -0.35],  mm: 21, rollDeg: 0,    follow: 0.35 },
  { t: 10.0,  pos: [2.52, 1.56, 0.25],  look: [0.0, 0.94, -0.35],  mm: 22, rollDeg: 0,    follow: 0.42 },
  // Calm upright slow-mo focus across 22.8-29.2s framing Levitating Lotty + Hero Magical Book
  { t: 16.5,  pos: [1.15, 1.62, 1.88],  look: [0.04, 1.08, -0.25], mm: 23, rollDeg: 18,   follow: 0.42 },
  { t: 22.8,  pos: [-0.28, 1.54, 1.56], look: [0.16, 1.24, -0.06], mm: 25, rollDeg: 0,    follow: 0.28 },
  { t: 26.2,  pos: [-0.22, 1.53, 1.50], look: [0.18, 1.25, -0.04], mm: 25, rollDeg: 2,    follow: 0.28 },
  { t: 29.2,  pos: [-0.30, 1.56, 1.58], look: [0.16, 1.24, -0.06], mm: 25, rollDeg: 4,    follow: 0.28 },
  // Smooth Inception horizon roll -> 180° -> Direct Over-The-Top ceiling view
  { t: 34.5,  pos: [-1.45, 1.72, 2.32], look: [0.0, 1.06, -0.35],  mm: 23, rollDeg: 148,  follow: 0.50 },
  { t: 39.5,  pos: [-1.85, 2.58, 0.55], look: [0.0, 0.88, -0.35],  mm: 21, rollDeg: 95,   follow: 0.38 },
  { t: 45.0,  pos: [0.06, 2.94, -0.32], look: [0.0, 0.62, -0.36],  mm: 20, rollDeg: 0,    follow: 0.15 },
  // Hold/drift directly overhead looking straight down onto arched body, bed, rug & flipping books
  { t: 52.5,  pos: [-0.08, 2.92, -0.4], look: [0.0, 0.62, -0.35],  mm: 21, rollDeg: -65,  follow: 0.15 },
  // Seamless swoop down side of bed into Underneath Bed-POV looking straight up at floating Lotty!
  { t: 60.0,  pos: [-1.42, 1.16, 0.88], look: [0.0, 1.28, -0.35],  mm: 21, rollDeg: -22,  follow: 0.72 },
  { t: 66.5,  pos: [0.34, 0.72, 0.52],  look: [-0.22, 1.46, -0.78], mm: 19, rollDeg: 0,    follow: 0.72 },
  { t: 72.5,  pos: [-0.28, 0.72, 0.36], look: [0.16, 1.54, -0.82],  mm: 19, rollDeg: 22,   follow: 0.72 },
  // 1:18 Climax emergence: pull smoothly out from beneath him into grand sweeping side/room reveal
  { t: 78.0,  pos: [2.56, 1.44, -0.18], look: [0.0, 1.06, -0.35],  mm: 22, rollDeg: 0,    follow: 0.62 },
  { t: 87.5,  pos: [2.25, 2.18, 1.88],  look: [0.0, 1.02, -0.42],  mm: 21, rollDeg: -36,  follow: 0.55 },
  // Mind-bending Interstellar 180° inverted room glide across bookshelves & framed gallery
  { t: 98.0,  pos: [-0.25, 2.52, 2.48], look: [0.0, 1.14, -0.38],  mm: 21, rollDeg: -180, follow: 0.45 },
  { t: 109.0, pos: [-2.28, 2.12, 1.15], look: [0.0, 1.12, -0.35],  mm: 22, rollDeg: -95,  follow: 0.48 },
  // Second Direct Over-The-Top spiral pass rotating overhead
  { t: 118.0, pos: [0.04, 2.94, -0.35], look: [0.0, 0.64, -0.35],  mm: 20, rollDeg: 0,    follow: 0.18 },
  { t: 128.0, pos: [-0.06, 2.94, -0.38], look: [0.0, 0.64, -0.35], mm: 21, rollDeg: 180,  follow: 0.18 },
  // Valley serene drift unwinding back to eye-level wide framing & bookshelves
  { t: 138.0, pos: [1.92, 1.88, -1.32], look: [0.0, 1.08, -0.32],  mm: 22, rollDeg: 68,   follow: 0.52 },
  { t: 147.0, pos: [2.38, 1.38, 0.72],  look: [0.0, 1.05, -0.35],  mm: 22, rollDeg: 0,    follow: 0.55 },
  // Second Underneath Bed-POV pass gliding lengthwise from foot-mattress toward headboard
  { t: 156.0, pos: [0.0, 0.68, 0.34],   look: [0.0, 1.84, -0.36],  mm: 20, rollDeg: 0,    follow: 0.82 },
  { t: 165.0, pos: [-0.04, 0.67, -0.46], look: [0.0, 2.02, -0.22], mm: 20, rollDeg: -24,  follow: 0.85 },
  // Late Inception slow roll & soaring high diagonal crane back out
  { t: 175.0, pos: [-2.35, 1.62, 0.82], look: [0.0, 1.05, -0.35],  mm: 22, rollDeg: 0,    follow: 0.52 },
  { t: 186.0, pos: [-1.15, 2.58, 2.38], look: [0.0, 1.08, -0.35],  mm: 21, rollDeg: 145,  follow: 0.48 },
  { t: 197.0, pos: [1.65, 2.45, 2.15],  look: [0.0, 1.12, -0.35],  mm: 21, rollDeg: 0,    follow: 0.52 },
  { t: 208.0, pos: [2.42, 1.56, 0.65],  look: [0.0, 0.98, -0.35],  mm: 22, rollDeg: 0,    follow: 0.45 },
  // Final peaceful descent as he settles onto mattress
  { t: 218.0, pos: [1.95, 1.68, 1.72],  look: [0.0, 0.84, -0.35],  mm: 21, rollDeg: 0,    follow: 0.25 },
  { t: 228.0, pos: [2.15, 1.76, 1.98],  look: [0.0, 0.78, -0.35],  mm: 21, rollDeg: 0,    follow: 0.2 },
];

const LEV_ONE_TAKE_KEYS: LevKeyframe[] = [
  { t: 0.0,   pos: [2.25, 1.78, 1.95],  look: [0.0, 0.88, -0.35],  mm: 21, rollDeg: 0,    follow: 0.35 },
  { t: 13.5,  pos: [2.15, 1.58, 0.55],  look: [0.0, 0.98, -0.35],  mm: 22, rollDeg: 14,   follow: 0.40 },
  { t: 22.8,  pos: [-0.28, 1.54, 1.56], look: [0.16, 1.24, -0.06], mm: 25, rollDeg: 0,    follow: 0.28 },
  { t: 29.2,  pos: [-0.24, 1.55, 1.52], look: [0.18, 1.24, -0.05], mm: 25, rollDeg: 4,    follow: 0.28 },
  { t: 36.0,  pos: [0.25, 2.86, -0.35], look: [0.0, 0.65, -0.35],  mm: 20, rollDeg: 120,  follow: 0.18 },
  { t: 42.0,  pos: [-2.18, 1.74, 0.85], look: [0.0, 1.04, -0.35],  mm: 22, rollDeg: 180,  follow: 0.48 },
  { t: 56.0,  pos: [-0.04, 0.67, -0.18], look: [0.0, 1.88, -0.38], mm: 20, rollDeg: 64,   follow: 0.85 },
  { t: 68.0,  pos: [0.05, 0.68, -0.52], look: [0.0, 1.98, -0.25],  mm: 20, rollDeg: 0,    follow: 0.85 },
  { t: 78.0,  pos: [2.52, 1.44, -0.22], look: [0.0, 1.08, -0.35],  mm: 21, rollDeg: 0,    follow: 0.62 },
  { t: 95.0,  pos: [1.45, 2.48, 2.15],  look: [0.0, 1.06, -0.35],  mm: 21, rollDeg: -145, follow: 0.48 },
  { t: 114.0, pos: [0.02, 2.94, -0.36], look: [0.0, 0.64, -0.35],  mm: 20, rollDeg: -180, follow: 0.18 },
  { t: 132.0, pos: [-2.15, 1.82, -1.25], look: [0.0, 1.06, -0.32], mm: 22, rollDeg: -45,  follow: 0.5 },
  { t: 150.0, pos: [0.0, 0.68, 0.28],   look: [0.0, 1.86, -0.35],  mm: 20, rollDeg: 0,    follow: 0.82 },
  { t: 168.0, pos: [2.28, 1.56, 1.25],  look: [0.0, 1.04, -0.35],  mm: 22, rollDeg: 0,    follow: 0.52 },
  { t: 188.0, pos: [-1.35, 2.52, 2.28], look: [0.0, 1.08, -0.35],  mm: 21, rollDeg: 180,  follow: 0.48 },
  { t: 206.0, pos: [2.25, 1.62, 0.85],  look: [0.0, 0.98, -0.35],  mm: 22, rollDeg: 0,    follow: 0.45 },
  { t: 228.0, pos: [2.15, 1.76, 1.98],  look: [0.0, 0.78, -0.35],  mm: 21, rollDeg: 0,    follow: 0.2 },
];

function makeCanvasTexture(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D, w: number, h: number) => void,
  maxAniso = 2,
  repeat = false,
): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw(cv.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(4, maxAniso);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class PossessedLevitationSimulation implements RoomSimulation {
  public readonly id = 2;

  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private man!: ManActor;
  private supineOuter = new THREE.Group();
  private supineWrapper = new THREE.Group();
  private bedroomGroup = new THREE.Group();
  private bedGroup!: THREE.Group;
  private nightstandGroup!: THREE.Group;
  private chairGroup!: THREE.Group;
  private orbitProps: { mesh: THREE.Object3D; basePos: THREE.Vector3; radius: number; phase: number }[] = [];
  private animatedBooks: AnimatedBook[] = [];
  private sheetCorner!: THREE.Mesh;
  private headphoneCord!: THREE.Mesh;
  private dustMesh!: THREE.Points;
  private manShadow!: THREE.Mesh;
  private manShadowMat!: THREE.MeshBasicMaterial;
  private moonRays: THREE.MeshBasicMaterial[] = [];

  private lampLight!: THREE.PointLight;
  private hallwayLight!: THREE.SpotLight;
  private roomFillLight!: THREE.PointLight;
  private keyLight!: THREE.DirectionalLight;
  private moonLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private lampShadeMat!: THREE.MeshStandardMaterial;
  private heroBookRoot!: THREE.Group;
  private heroBookLeftCov!: THREE.Group;
  private heroBookRightCov!: THREE.Group;
  private heroBookLeftMat!: THREE.MeshStandardMaterial;
  private heroBookRightMat!: THREE.MeshStandardMaterial;
  private heroBookLeafPivot!: THREE.Group;
  private heroBookLeafFrontMat!: THREE.MeshStandardMaterial;
  private heroBookLeafBackMat!: THREE.MeshStandardMaterial;
  private heroBookLight!: THREE.PointLight;
  private heroSpreadTexIdleL!: THREE.CanvasTexture;
  private heroSpreadTexIdleR!: THREE.CanvasTexture;
  private heroSpreadTex1L!: THREE.CanvasTexture;
  private heroSpreadTex1R!: THREE.CanvasTexture;
  private heroSpreadTex2L!: THREE.CanvasTexture;
  private heroSpreadTex2R!: THREE.CanvasTexture;
  private maxAniso = 1;
  private stormBackdropMat!: THREE.MeshBasicMaterial;
  private stormFlashMat!: THREE.MeshBasicMaterial;
  private stormBoltMesh!: THREE.Mesh;
  private stormRainMesh!: THREE.InstancedMesh;
  private stormBounceLight!: THREE.PointLight;
  private stormRainData: { x: number; y: number; z: number; speed: number; phase: number; len: number }[] = [];
  private readonly _stormMat = new THREE.Matrix4();
  private readonly _stormPos = new THREE.Vector3();
  private readonly _stormQuat = new THREE.Quaternion();
  private readonly _stormScale = new THREE.Vector3(1, 1, 1);
  private disposables: { dispose(): void }[] = [];

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.scene = scene;
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.moonRays = [];
    this.orbitProps = [];
    this.animatedBooks = [];

    scene.background = new THREE.Color(0x0a0e16);
    scene.fog = new THREE.FogExp2(0x0a0e16, 0.022);

    const woodTex = createDarkWoodPlankTextures(this.maxAniso, 5, 5);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(woodTex.map, woodTex.bumpMap, shadowTex);

    // Spooky nocturnal chiaroscuro: deep dark shadows + raking cold moonlight through blinds + warm bedside lamp & hallway crack
    this.hemiLight = new THREE.HemisphereLight(0x88a8dc, 0x1d1714, 0.56);
    scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xd2e6ff, 1.65);
    this.keyLight.position.set(-2.6, 2.95, -0.35); // cold key from left window blinds
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.left = -4;
    this.keyLight.shadow.camera.right = 4;
    this.keyLight.shadow.camera.top = 4;
    this.keyLight.shadow.camera.bottom = -4;
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    // Raking moonlight carving out mattress edge, air gap & arched silhouette
    this.moonLight = new THREE.DirectionalLight(0xa2c3f8, 2.15);
    this.moonLight.position.set(2.2, 2.9, 1.2);
    scene.add(this.moonLight);

    this.fillLight = new THREE.DirectionalLight(0xa6badb, 0.42);
    this.fillLight.position.set(1.5, 2.2, 2.8);
    scene.add(this.fillLight);

    this.roomFillLight = new THREE.PointLight(0x6e8bbd, 0.72, 14, 1.35);
    this.roomFillLight.position.set(0.9, 2.55, 0.55);
    scene.add(this.roomFillLight);

    this.lampLight = new THREE.PointLight(0xffbd6b, 2.35, 8.5, 1.45);
    this.lampLight.position.set(-1.22, 1.12, -0.94);
    scene.add(this.lampLight);

    this.stormBounceLight = new THREE.PointLight(0x9bc6ff, 0, 7.5, 1.5);
    this.stormBounceLight.position.set(-2.85, 1.85, -0.35);
    scene.add(this.stormBounceLight);

    // Warm hallway spill from cracked bedroom door on back-left wall (-1.95), visible in side-profile shots
    this.hallwayLight = new THREE.SpotLight(0xffb563, 3.8, 10.0, 0.8, 0.68, 1.25);
    this.hallwayLight.position.set(-1.95, 1.72, -2.25);
    this.hallwayLight.target.position.set(-0.3, 0.12, -0.35);
    scene.add(this.hallwayLight);
    scene.add(this.hallwayLight.target);

    this.buildBedroom(woodTex, shadowTex);
    scene.add(this.bedroomGroup);

    // Centered-pelvis supine wrapper directly over the bed (z = -0.35)
    this.supineWrapper.rotation.x = -Math.PI / 2;
    this.man = new ManActor(assets, this.maxAniso, { cloneMaterials: true });
    this.man.root.position.set(0, -CENTERED_SUPINE_HALF_LEN, 0);
    this.supineWrapper.add(this.man.root);
    this.supineOuter.add(this.supineWrapper);
    this.supineOuter.position.set(0, 0.72, -0.35);
    scene.add(this.supineOuter);

    // Contact shadow beneath his body on the mattress
    const msGeo = new THREE.PlaneGeometry(1.05, 1.75);
    this.manShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.manShadow = new THREE.Mesh(msGeo, this.manShadowMat);
    this.manShadow.rotation.x = -Math.PI / 2;
    this.manShadow.position.set(0, 0.608, -0.35);
    scene.add(this.manShadow);

    // Subtle floating dust particles caught in moonlight shafts
    const dCount = 130;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = Math.sin(i * 19.3) * 2.6;
      dPos[i * 3 + 1] = 0.35 + ((i * 0.41) % 2.9);
      dPos[i * 3 + 2] = -2.4 + ((i * 0.77) % 4.6);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xd0def5,
      size: 0.02,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    this.disposables.push(msGeo, this.manShadowMat, dGeo, dMat);

    camera.position.set(2.75, 1.72, 0.65);
    camera.lookAt(0, 0.9, -0.35);
  }

  private buildBedroom(
    woodTex: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture },
    shadowTex: THREE.CanvasTexture,
  ): void {
    const D = this.disposables;

    // Moody slate-navy bedroom plaster wall texture with wainscot shadow & plaster grain
    const wallTex = makeCanvasTexture(
      512,
      512,
      (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#465166');
        g.addColorStop(0.68, '#353d4e');
        g.addColorStop(1, '#242a37');
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        // Subtle wainscot shadow band along lower wall
        c.fillStyle = 'rgba(12, 15, 22, 0.32)';
        c.fillRect(0, h * 0.72, w, h * 0.28);
        c.fillStyle = 'rgba(160, 178, 210, 0.12)';
        c.fillRect(0, h * 0.715, w, 4);
        for (let i = 0; i < 3600; i++) {
          c.fillStyle = i % 2 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.045)';
          c.fillRect((i * 137) % w, (i * 251) % h, 2, 2);
        }
      },
      this.maxAniso,
      true,
    );
    wallTex.repeat.set(3, 1);
    D.push(wallTex);

    // Readable dark walnut wood plank texture
    const warmWoodMap = makeCanvasTexture(
      512,
      512,
      (c, w, h) => {
        c.fillStyle = '#4e3829';
        c.fillRect(0, 0, w, h);
        const planks = 8;
        const pw = w / planks;
        let s = 3141;
        const rand = () => {
          s = (s * 48271) % 2147483647;
          return (s - 1) / 2147483646;
        };
        for (let p = 0; p < planks; p++) {
          const x0 = p * pw;
          const base = 74 + Math.floor(rand() * 22);
          c.fillStyle = `rgb(${base + 18}, ${Math.floor(base * 0.82)}, ${Math.floor(base * 0.6)})`;
          c.fillRect(x0, 0, pw, h);
          for (let y = 0; y < h; y += 2) {
            const grain = Math.sin(y * 0.08 + p * 2.1) * 9 + (rand() - 0.5) * 7;
            const gLum = Math.max(42, Math.min(122, Math.floor(base + grain)));
            c.fillStyle = `rgba(${gLum + 18}, ${Math.floor(gLum * 0.8)}, ${Math.floor(gLum * 0.58)}, 0.48)`;
            c.fillRect(x0 + 1, y, pw - 2, 2);
          }
          c.fillStyle = '#24170f';
          c.fillRect(x0, 0, 2, h);
        }
      },
      this.maxAniso,
      true,
    );
    warmWoodMap.repeat.set(4, 4);
    D.push(warmWoodMap);

    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: wallTex,
      roughness: 0.88,
      metalness: 0.02,
    });
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0x2a3140,
      roughness: 0.92,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xa4886c,
      map: warmWoodMap,
      roughness: 0.62,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xa68366,
      map: warmWoodMap,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.014,
      roughness: 0.5,
      metalness: 0.06,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0xd6ae88,
      map: warmWoodMap,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.015,
      roughness: 0.52,
      metalness: 0.06,
    });

    // Woven area rug texture beneath the bed
    const rugTex = makeCanvasTexture(512, 512, (c, w, h) => {
      c.fillStyle = '#535c73';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#8b97b3';
      c.lineWidth = 14;
      c.strokeRect(24, 24, w - 48, h - 48);
      c.strokeStyle = '#99746a';
      c.lineWidth = 7;
      c.strokeRect(46, 46, w - 92, h - 92);
      for (let y = 0; y < h; y += 6) {
        c.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.05)';
        c.fillRect(0, y, w, 2);
      }
    });
    D.push(rugTex);
    const rugMat = new THREE.MeshStandardMaterial({
      map: rugTex,
      roughness: 0.94,
    });

    // Mattress & rumpled bedding textures (rich woven textile so bed never blows out white)
    const mattressTex = makeCanvasTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#a8b2c4';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(72,82,102,0.42)';
      c.lineWidth = 2;
      for (let i = 0; i < w; i += 32) {
        c.beginPath(); c.moveTo(i, 0); c.lineTo(w, h - i); c.stroke();
        c.beginPath(); c.moveTo(0, i); c.lineTo(w - i, h); c.stroke();
      }
      c.fillStyle = 'rgba(255,255,255,0.06)';
      for (let y = 0; y < h; y += 6) c.fillRect(0, y, w, 2);
    });
    const sheetTex = makeCanvasTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#9aa6ba';
      c.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 8) {
        c.fillStyle = y % 16 === 0 ? 'rgba(42,50,68,0.12)' : 'rgba(220,228,242,0.08)';
        c.fillRect(0, y, w, 4);
      }
      for (let x = 0; x < w; x += 4) {
        c.fillStyle = 'rgba(25,30,45,0.05)';
        c.fillRect(x, 0, 1, h);
      }
    });
    D.push(mattressTex, sheetTex);

    const mattressMat = new THREE.MeshStandardMaterial({
      color: 0xc2cbd9,
      map: mattressTex,
      roughness: 0.88,
    });
    const sheetMat = new THREE.MeshStandardMaterial({
      color: 0xa2aec2,
      map: sheetTex,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    const blanketMat = new THREE.MeshStandardMaterial({
      color: 0x3f5070,
      map: sheetTex,
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const pillowMat = new THREE.MeshStandardMaterial({
      color: 0xb6c0d1,
      map: sheetTex,
      roughness: 0.86,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb89a64,
      roughness: 0.35,
      metalness: 0.8,
    });
    const blindsMat = new THREE.MeshStandardMaterial({
      color: 0xc2d0e6,
      roughness: 0.48,
      side: THREE.DoubleSide,
    });

    // ---- Intimate cinematic bedroom shell: floor, ceiling, 4 walls, baseboards & chair rail
    const roomW = 6.8;
    const roomD = 6.2;
    const wallH = 3.25;
    const centerZ = 0.65;
    const backZ = centerZ - roomD / 2;  // -2.45
    const frontZ = centerZ + roomD / 2; // +3.75
    const halfW = roomW / 2;            // 3.4

    const floorGeo = new THREE.PlaneGeometry(roomW, roomD);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, centerZ);
    floor.receiveShadow = true;
    this.bedroomGroup.add(floor);

    const ceiling = new THREE.Mesh(floorGeo, ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, wallH, centerZ);
    this.bedroomGroup.add(ceiling);

    const backWallGeo = new THREE.PlaneGeometry(roomW, wallH);
    const backWall = new THREE.Mesh(backWallGeo, wallMat);
    backWall.position.set(0, wallH / 2, backZ);
    backWall.receiveShadow = true;
    this.bedroomGroup.add(backWall);

    const frontWall = new THREE.Mesh(backWallGeo, wallMat);
    frontWall.rotation.y = Math.PI;
    frontWall.position.set(0, wallH / 2, frontZ);
    frontWall.receiveShadow = true;
    this.bedroomGroup.add(frontWall);

    // Left wall with genuine window opening around `z: -1.09 .. +0.39`, `y: 0.95 .. 2.73` so exterior storm sky, lightning & rain shine inside
    const winZ0 = -1.09;
    const winZ1 = 0.39;
    const winY0 = 0.95;
    const winY1 = 2.73;
    const leftWallSegs: { w: number; h: number; y: number; z: number }[] = [
      { w: winZ0 - backZ, h: wallH, y: wallH / 2, z: (backZ + winZ0) / 2 },
      { w: frontZ - winZ1, h: wallH, y: wallH / 2, z: (winZ1 + frontZ) / 2 },
      { w: winZ1 - winZ0, h: winY0, y: winY0 / 2, z: (winZ0 + winZ1) / 2 },
      { w: winZ1 - winZ0, h: wallH - winY1, y: (wallH + winY1) / 2, z: (winZ0 + winZ1) / 2 },
    ];
    for (const seg of leftWallSegs) {
      if (seg.w <= 0.01 || seg.h <= 0.01) continue;
      const segGeo = new THREE.PlaneGeometry(seg.w, seg.h);
      const segMesh = new THREE.Mesh(segGeo, wallMat);
      segMesh.rotation.y = Math.PI / 2;
      segMesh.position.set(-halfW, seg.y, seg.z);
      segMesh.receiveShadow = true;
      this.bedroomGroup.add(segMesh);
      D.push(segGeo);
    }

    const rightSideWallGeo = new THREE.PlaneGeometry(roomD, wallH);
    const rightWall = new THREE.Mesh(rightSideWallGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(halfW, wallH / 2, centerZ);
    rightWall.receiveShadow = true;
    this.bedroomGroup.add(rightWall);
    D.push(rightSideWallGeo);

    // Baseboards & chair rail molding so walls & corners read clearly
    const baseBackGeo = new THREE.BoxGeometry(roomW, 0.14, 0.04);
    const baseBack = new THREE.Mesh(baseBackGeo, trimMat);
    baseBack.position.set(0, 0.07, backZ + 0.02);
    this.bedroomGroup.add(baseBack);

    const railBackGeo = new THREE.BoxGeometry(roomW, 0.05, 0.03);
    const railBack = new THREE.Mesh(railBackGeo, trimMat);
    railBack.position.set(0, 0.92, backZ + 0.015);
    this.bedroomGroup.add(railBack);

    const baseSideGeo = new THREE.BoxGeometry(0.04, 0.14, roomD);
    const railSideGeo = new THREE.BoxGeometry(0.03, 0.05, roomD);
    [-halfW + 0.02, halfW - 0.02].forEach((bx) => {
      const bb = new THREE.Mesh(baseSideGeo, trimMat);
      bb.position.set(bx, 0.07, centerZ);
      const rb = new THREE.Mesh(railSideGeo, trimMat);
      rb.position.set(bx, 0.92, centerZ);
      this.bedroomGroup.add(bb, rb);
    });

    // Woven area rug under bed
    const rugGeo = new THREE.PlaneGeometry(2.7, 3.25);
    const rug = new THREE.Mesh(rugGeo, rugMat);
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.004, -0.32);
    rug.receiveShadow = true;
    this.bedroomGroup.add(rug);

    // Wall-floor perimeter corner grime & warm doorway/lamp floor bounce pools
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();
    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const backGrime = new THREE.Mesh(new THREE.PlaneGeometry(roomW, 0.45), grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.003, backZ + 0.22);
    this.bedroomGroup.add(backGrime);

    const doorPoolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffc074,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const doorPool = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.6), doorPoolMat);
    doorPool.rotation.x = -Math.PI / 2;
    doorPool.position.set(-1.65, 0.005, -1.25);
    this.bedroomGroup.add(doorPool);

    const lampPool = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), doorPoolMat);
    lampPool.rotation.x = -Math.PI / 2;
    lampPool.position.set(-1.22, 0.005, -0.94);
    this.bedroomGroup.add(lampPool);
    D.push(floorMat, grimeMat, backGrime.geometry, doorPoolMat, doorPool.geometry, lampPool.geometry, railBackGeo, railSideGeo);

    // ---- Left-wall bedroom window with cold night moonlight & horizontal Venetian blinds
    const winGroup = new THREE.Group();
    winGroup.position.set(-halfW + 0.03, 1.84, -0.35);
    winGroup.rotation.y = Math.PI / 2;

    const winPaneGeo = new THREE.PlaneGeometry(1.48, 1.78);
    const stormSkyTex = makeCanvasTexture(256, 256, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#101829');
      g.addColorStop(0.55, '#1b2b47');
      g.addColorStop(1, '#09101c');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      // Storm cloud mass
      for (let ci = 0; ci < 7; ci++) {
        const cx = 35 + ci * 34;
        const cy = 48 + (ci % 3) * 28;
        const cg = c.createRadialGradient(cx, cy, 4, cx, cy, 52);
        cg.addColorStop(0, 'rgba(62, 84, 122, 0.45)');
        cg.addColorStop(1, 'rgba(16, 24, 41, 0)');
        c.fillStyle = cg;
        c.beginPath();
        c.arc(cx, cy, 52, 0, Math.PI * 2);
        c.fill();
      }
      // Dark tree branch silhouettes outside window
      c.strokeStyle = 'rgba(6, 9, 16, 0.88)';
      c.lineWidth = 7;
      c.beginPath(); c.moveTo(0, h); c.quadraticCurveTo(80, 140, 195, 48); c.stroke();
      c.lineWidth = 3.5;
      c.beginPath(); c.moveTo(110, 120); c.lineTo(155, 25); c.stroke();
      c.beginPath(); c.moveTo(85, 140); c.lineTo(42, 70); c.stroke();
    });
    const boltTex = makeCanvasTexture(256, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.strokeStyle = '#cfe4ff';
      c.lineWidth = 4;
      c.shadowColor = '#7fb6ff';
      c.shadowBlur = 14;
      c.beginPath();
      c.moveTo(138, 8);
      c.lineTo(116, 56);
      c.lineTo(146, 82);
      c.lineTo(104, 134);
      c.lineTo(128, 158);
      c.lineTo(88, 226);
      c.stroke();
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(116, 56);
      c.lineTo(76, 94);
      c.lineTo(58, 128);
      c.stroke();
      c.beginPath();
      c.moveTo(104, 134);
      c.lineTo(154, 178);
      c.lineTo(168, 212);
      c.stroke();
    });
    D.push(stormSkyTex, boltTex);

    const stormBackdropGeo = new THREE.PlaneGeometry(1.92, 2.24);
    this.stormBackdropMat = new THREE.MeshBasicMaterial({ map: stormSkyTex, color: 0xd2e4ff });
    const stormBackdrop = new THREE.Mesh(stormBackdropGeo, this.stormBackdropMat);
    stormBackdrop.position.set(0, 0, -0.58);
    winGroup.add(stormBackdrop);

    const stormBoltGeo = new THREE.PlaneGeometry(1.42, 1.72);
    this.stormFlashMat = new THREE.MeshBasicMaterial({
      map: boltTex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.stormBoltMesh = new THREE.Mesh(stormBoltGeo, this.stormFlashMat);
    this.stormBoltMesh.position.set(0, 0.04, -0.44);
    winGroup.add(this.stormBoltMesh);

    // Wind-driven exterior rain streaks strictly outside the bedroom glass (`z = -0.36 .. -0.07` in winGroup)
    const rainGeo = new THREE.BoxGeometry(0.007, 0.16, 0.007);
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xaed0ff,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    this.stormRainMesh = new THREE.InstancedMesh(rainGeo, rainMat, 96);
    this.stormRainData = [];
    for (let r = 0; r < 96; r++) {
      this.stormRainData.push({
        x: ((r * 37) % 100) / 100 * 1.56 - 0.78,
        y: ((r * 61) % 100) / 100 * 1.8 - 0.9,
        z: -0.34 + ((r * 19) % 10) * 0.026,
        speed: 3.1 + (r % 5) * 0.42,
        phase: r * 0.37,
        len: 0.75 + (r % 4) * 0.25,
      });
    }
    winGroup.add(this.stormRainMesh);
    D.push(stormBackdropGeo, this.stormBackdropMat, stormBoltGeo, this.stormFlashMat, rainGeo, rainMat);

    // Translucent storm window glass so exterior rain & lightning read clearly behind blinds
    const winPaneMat = new THREE.MeshBasicMaterial({
      color: 0x263957,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const winPane = new THREE.Mesh(winPaneGeo, winPaneMat);
    winGroup.add(winPane);

    // Window wood casing & sill
    const wSideGeo = new THREE.BoxGeometry(0.09, 1.9, 0.08);
    const wTopGeo = new THREE.BoxGeometry(1.66, 0.09, 0.08);
    const wSillGeo = new THREE.BoxGeometry(1.74, 0.055, 0.14);
    for (const sx of [-0.78, 0.78]) {
      const wf = new THREE.Mesh(wSideGeo, trimMat);
      wf.position.set(sx, 0, 0.02);
      winGroup.add(wf);
    }
    const wTop = new THREE.Mesh(wTopGeo, trimMat);
    wTop.position.set(0, 0.91, 0.02);
    const wSill = new THREE.Mesh(wSillGeo, trimMat);
    wSill.position.set(0, -0.91, 0.04);
    winGroup.add(wTop, wSill);

    // Horizontal Venetian blinds slats tilted open so storm lightning & rain read clearly from inside bedroom
    const slatGeo = new THREE.BoxGeometry(1.42, 0.007, 0.036);
    for (let i = 0; i < 12; i++) {
      const slat = new THREE.Mesh(slatGeo, blindsMat);
      slat.position.set(0, 0.78 - i * 0.132, 0.05);
      slat.rotation.x = 0.16;
      winGroup.add(slat);
    }
    // Blinds pull cord & valances
    const headRailGeo = new THREE.BoxGeometry(1.48, 0.06, 0.07);
    const headRail = new THREE.Mesh(headRailGeo, blindsMat);
    headRail.position.set(0, 0.86, 0.05);
    winGroup.add(headRail);
    this.bedroomGroup.add(winGroup);

    // Translucent cold moonlight beam sheets slanting from blinds across bed
    const rayGeo = new THREE.PlaneGeometry(3.2, 1.35);
    for (let i = 0; i < 3; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xa6cbff,
        transparent: true,
        opacity: 0.065,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.moonRays.push(rMat);
      D.push(rMat);
      const ray = new THREE.Mesh(rayGeo, rMat);
      ray.position.set(-1.75, 1.38 - i * 0.12, -0.35 + (i - 1) * 0.25);
      ray.rotation.y = (i - 1) * 0.1;
      ray.rotation.z = -0.34;
      this.bedroomGroup.add(ray);
    }

    // ---- Bedroom Door Ajar on Back-Left Wall (warm amber hallway crack visible in side profile!)
    const doorGroup = new THREE.Group();
    doorGroup.position.set(-1.95, 0, backZ + 0.03);

    const hallGlowTex = makeCanvasTexture(128, 256, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, '#ffe0a8');
      g.addColorStop(0.55, '#e2984e');
      g.addColorStop(1, '#4f301d');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    });
    D.push(hallGlowTex);
    const hallMat = new THREE.MeshBasicMaterial({ map: hallGlowTex });
    const hallPlaneGeo = new THREE.PlaneGeometry(0.92, 2.15);
    const hallPlane = new THREE.Mesh(hallPlaneGeo, hallMat);
    hallPlane.position.set(0, 1.075, 0.005);
    doorGroup.add(hallPlane);

    // Door jambs
    const jambGeo = new THREE.BoxGeometry(0.08, 2.22, 0.08);
    for (const dx of [-0.5, 0.5]) {
      const jm = new THREE.Mesh(jambGeo, trimMat);
      jm.position.set(dx, 1.11, 0.02);
      doorGroup.add(jm);
    }
    const headerGeo = new THREE.BoxGeometry(1.08, 0.08, 0.08);
    const header = new THREE.Mesh(headerGeo, trimMat);
    header.position.set(0, 2.18, 0.02);
    doorGroup.add(header);

    // Swung-ajar bedroom door leaf leaving a bright vertical amber crack
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-0.46, 0, 0.03);
    doorPivot.rotation.y = 0.36; // ajar inward into room
    const doorLeafGeo = new THREE.BoxGeometry(0.92, 2.14, 0.045);
    const doorLeaf = new THREE.Mesh(doorLeafGeo, darkWoodMat);
    doorLeaf.position.set(0.46, 1.07, 0);
    doorLeaf.castShadow = true;
    doorPivot.add(doorLeaf);
    const knobGeo = new THREE.SphereGeometry(0.032, 12, 10);
    const knob = new THREE.Mesh(knobGeo, brassMat);
    knob.position.set(0.82, 1.0, 0.045);
    doorPivot.add(knob);
    doorGroup.add(doorPivot);
    this.bedroomGroup.add(doorGroup);

    // ---- Curated Framed Wall Pictures Gallery: intricate archaic woodcut/engraving plates (NO placeholder moons/targets)
    const drawVellumBase = (c: CanvasRenderingContext2D, w: number, h: number) => {
      c.fillStyle = '#181310';
      c.fillRect(0, 0, w, h);
      const grad = c.createRadialGradient(w * 0.5, h * 0.48, w * 0.12, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      grad.addColorStop(0, '#cfc2a9');
      grad.addColorStop(0.72, '#a79579');
      grad.addColorStop(1, '#584836');
      c.fillStyle = grad;
      c.fillRect(16, 16, w - 32, h - 32);
      c.strokeStyle = 'rgba(42, 29, 18, 0.85)';
      c.lineWidth = 3;
      c.strokeRect(22, 22, w - 44, h - 44);
      c.lineWidth = 1.2;
      c.strokeRect(28, 28, w - 56, h - 56);
      // Fine antique engraving grain & foxing
      for (let i = 0; i < 420; i++) {
        const px = 26 + ((i * 73) % (w - 52));
        const py = 26 + ((i * 137) % (h - 52));
        c.fillStyle = i % 3 === 0 ? 'rgba(45,30,18,0.08)' : 'rgba(255,244,220,0.06)';
        c.fillRect(px, py, 2, 1.5);
      }
    };

    const posterTex1 = makeCanvasTexture(384, 512, (c, w, h) => {
      drawVellumBase(c, w, h);
      const cx = w * 0.5;
      const cy = h * 0.48;
      c.strokeStyle = 'rgba(32, 22, 14, 0.88)';
      // Armillary sphere & ecliptic astrolabe plate
      for (const r of [124, 114, 92, 68, 42]) {
        c.lineWidth = r === 124 ? 2.6 : 1.3;
        c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
      }
      for (let a = 0; a < 36; a++) {
        const ang = (a / 36) * Math.PI * 2;
        const inner = a % 3 === 0 ? 104 : 110;
        c.lineWidth = a % 3 === 0 ? 1.8 : 0.9;
        c.beginPath();
        c.moveTo(cx + Math.cos(ang) * inner, cy + Math.sin(ang) * inner);
        c.lineTo(cx + Math.cos(ang) * 124, cy + Math.sin(ang) * 124);
        c.stroke();
      }
      // 12-pointed radiant compass star & tilted orbital ellipses
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const rOut = i % 2 === 0 ? 112 : 84;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(cx + Math.cos(a - 0.14) * 18, cy + Math.sin(a - 0.14) * 18);
        c.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
        c.lineTo(cx + Math.cos(a + 0.14) * 18, cy + Math.sin(a + 0.14) * 18);
        c.stroke();
      }
      c.save();
      c.translate(cx, cy);
      for (const tilt of [-0.42, 0.42]) {
        c.save();
        c.rotate(tilt);
        c.lineWidth = 1.5;
        c.beginPath(); c.ellipse(0, 0, 118, 38, 0, 0, Math.PI * 2); c.stroke();
        c.restore();
      }
      c.restore();
      // Archaic botanical/stellar corner sigils + pediments
      c.lineWidth = 1.6;
      for (const sy of [66, h - 66]) {
        c.beginPath();
        c.moveTo(64, sy); c.lineTo(cx, sy + (sy < cy ? -18 : 18)); c.lineTo(w - 64, sy);
        c.stroke();
        c.beginPath(); c.arc(cx, sy + (sy < cy ? 10 : -10), 12, 0, Math.PI * 2); c.stroke();
      }
    }, this.maxAniso);

    const posterTex2 = makeCanvasTexture(512, 384, (c, w, h) => {
      drawVellumBase(c, w, h);
      const cx = w * 0.5;
      const cy = h * 0.5;
      c.strokeStyle = 'rgba(32, 22, 14, 0.88)';
      // Horizontal hermetic sphere-tree & celestial horizon engraving
      for (let y = 52; y < h - 52; y += 6) {
        if (y < cy + 40) {
          c.lineWidth = 0.7;
          c.strokeStyle = 'rgba(42, 29, 18, 0.18)';
          c.beginPath(); c.moveTo(38, y); c.lineTo(w - 38, y); c.stroke();
        }
      }
      c.strokeStyle = 'rgba(30, 20, 12, 0.9)';
      // Sacred solar wheel & wings in center
      c.lineWidth = 2.0;
      c.beginPath(); c.arc(cx, cy - 18, 56, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.arc(cx, cy - 18, 36, 0, Math.PI * 2); c.stroke();
      for (let r = 0; r < 16; r++) {
        const a = (r / 16) * Math.PI * 2;
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * 56, cy - 18 + Math.sin(a) * 56);
        c.lineTo(cx + Math.cos(a) * (r % 2 === 0 ? 86 : 70), cy - 18 + Math.sin(a) * (r % 2 === 0 ? 86 : 70));
        c.stroke();
      }
      // Arching wing quills flanking center emblem
      for (const s of [-1, 1]) {
        for (let f = 0; f < 7; f++) {
          c.lineWidth = 1.5;
          c.beginPath();
          c.moveTo(cx + s * 56, cy - 22 + f * 5);
          c.quadraticCurveTo(cx + s * (120 + f * 8), cy - 72 + f * 12, cx + s * (182 - f * 6), cy - 36 + f * 18);
          c.stroke();
        }
      }
      // Ten Kabbalistic/Alchemical nodes linked below
      const nodes: [number, number][] = [
        [cx, cy - 18], [cx - 72, cy + 42], [cx + 72, cy + 42],
        [cx, cy + 56], [cx - 56, cy + 98], [cx + 56, cy + 98], [cx, cy + 124],
      ];
      c.lineWidth = 1.3;
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          if (Math.hypot(nodes[i][0] - nodes[j][0], nodes[i][1] - nodes[j][1]) < 115) {
            c.beginPath(); c.moveTo(nodes[i][0], nodes[i][1]); c.lineTo(nodes[j][0], nodes[j][1]); c.stroke();
          }
        }
      }
      for (const [nx, ny] of nodes) {
        c.fillStyle = '#cfc2a9';
        c.beginPath(); c.arc(nx, ny, 9, 0, Math.PI * 2); c.fill();
        c.stroke();
      }
    }, this.maxAniso);

    const posterTex3 = makeCanvasTexture(384, 512, (c, w, h) => {
      drawVellumBase(c, w, h);
      const cx = w * 0.5;
      const cy = h * 0.5;
      c.strokeStyle = 'rgba(30, 20, 12, 0.9)';
      // Intricate Heptagram & Vesica Piscis geometric grimoire plate
      for (const r of [136, 126, 98, 62]) {
        c.lineWidth = r === 136 ? 2.4 : 1.3;
        c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
      }
      // Intersecting 7-pointed star (Heptagram)
      c.lineWidth = 1.7;
      for (let i = 0; i < 7; i++) {
        const a0 = (i / 7) * Math.PI * 2 - Math.PI * 0.5;
        const a1 = (((i + 3) % 7) / 7) * Math.PI * 2 - Math.PI * 0.5;
        c.beginPath();
        c.moveTo(cx + Math.cos(a0) * 126, cy + Math.sin(a0) * 126);
        c.lineTo(cx + Math.cos(a1) * 126, cy + Math.sin(a1) * 126);
        c.stroke();
      }
      // Vesica Piscis upright & inverted triangles
      c.lineWidth = 1.6;
      for (const dir of [-1, 1]) {
        c.beginPath();
        c.moveTo(cx, cy + dir * 134);
        c.lineTo(cx - 108, cy - dir * 64);
        c.lineTo(cx + 108, cy - dir * 64);
        c.closePath();
        c.stroke();
      }
      // Alchemical triple-arch crown above & roots below
      for (const dy of [-174, 174]) {
        c.beginPath();
        c.arc(cx, cy + dy, 22, 0, Math.PI * 2);
        c.moveTo(cx - 56, cy + dy);
        c.lineTo(cx + 56, cy + dy);
        c.stroke();
      }
    }, this.maxAniso);

    const posterTex4 = makeCanvasTexture(384, 384, (c, w, h) => {
      drawVellumBase(c, w, h);
      const cx = w * 0.5;
      const cy = h * 0.5;
      c.strokeStyle = 'rgba(30, 20, 12, 0.9)';
      // Archaic Eye-in-Ouroboros & Compass Engraving
      c.lineWidth = 2.2;
      c.beginPath(); c.arc(cx, cy, 122, 0, Math.PI * 2); c.stroke();
      c.lineWidth = 1.4;
      c.beginPath(); c.arc(cx, cy, 108, 0, Math.PI * 2); c.stroke();
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        c.lineWidth = i % 2 === 0 ? 1.5 : 0.9;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * 66, cy + Math.sin(a) * 66);
        c.lineTo(cx + Math.cos(a) * (i % 2 === 0 ? 105 : 88), cy + Math.sin(a) * (i % 2 === 0 ? 105 : 88));
        c.stroke();
      }
      // Engraved almond eye with striated iris
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(cx - 68, cy);
      c.quadraticCurveTo(cx, cy - 48, cx + 68, cy);
      c.quadraticCurveTo(cx, cy + 48, cx - 68, cy);
      c.stroke();
      c.lineWidth = 1.8;
      c.beginPath(); c.arc(cx, cy, 24, 0, Math.PI * 2); c.stroke();
      c.fillStyle = 'rgba(28, 18, 10, 0.92)';
      c.beginPath(); c.arc(cx, cy, 10, 0, Math.PI * 2); c.fill();
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        c.lineWidth = 0.9;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11);
        c.lineTo(cx + Math.cos(a) * 23, cy + Math.sin(a) * 23);
        c.stroke();
      }
    }, this.maxAniso);
    D.push(posterTex1, posterTex2, posterTex3, posterTex4);

    const glassArtMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.14,
      clearcoat: 1.0,
    });
    const pMat1 = new THREE.MeshStandardMaterial({ map: posterTex1, roughness: 0.7 });
    const pMat2 = new THREE.MeshStandardMaterial({ map: posterTex2, roughness: 0.7 });
    const pMat3 = new THREE.MeshStandardMaterial({ map: posterTex3, roughness: 0.7 });
    const pMat4 = new THREE.MeshStandardMaterial({ map: posterTex4, roughness: 0.7 });
    D.push(glassArtMat, pMat3, pMat4);

    const addFramedPicture = (
      px: number,
      py: number,
      pz: number,
      ry: number,
      pw: number,
      ph: number,
      mat: THREE.Material,
      frameMat: THREE.Material,
    ) => {
      const grp = new THREE.Group();
      grp.position.set(px, py, pz);
      grp.rotation.y = ry;
      const fGeo = new THREE.BoxGeometry(pw + 0.08, ph + 0.08, 0.035);
      const aGeo = new THREE.PlaneGeometry(pw, ph);
      const fm = new THREE.Mesh(fGeo, frameMat);
      fm.castShadow = true;
      const art = new THREE.Mesh(aGeo, mat);
      art.position.z = 0.02;
      const gl = new THREE.Mesh(aGeo, glassArtMat);
      gl.position.z = 0.024;
      grp.add(fm, art, gl);
      this.bedroomGroup.add(grp);
      D.push(fGeo, aGeo);
    };

    // Back wall pictures (above headboard + flanks)
    addFramedPicture(-0.72, 1.88, backZ + 0.03, 0, 0.62, 0.82, pMat1, trimMat);
    addFramedPicture(0.02, 1.98, backZ + 0.03, 0, 0.54, 0.72, pMat3, brassMat);
    addFramedPicture(0.76, 1.86, backZ + 0.03, 0, 0.56, 0.56, pMat4, trimMat);
    // Left wall pictures flanking window & above dresser
    addFramedPicture(-halfW + 0.03, 1.86, -1.72, Math.PI / 2, 0.84, 0.62, pMat2, trimMat);
    addFramedPicture(-halfW + 0.03, 1.92, 1.48, Math.PI / 2, 0.62, 0.84, pMat1, brassMat);
    addFramedPicture(-halfW + 0.03, 1.82, 2.38, Math.PI / 2, 0.56, 0.56, pMat4, trimMat);
    // Right wall gallery framing the bookshelves & bed
    addFramedPicture(halfW - 0.03, 1.88, -0.32, -Math.PI / 2, 0.86, 0.64, pMat2, trimMat);
    addFramedPicture(halfW - 0.03, 2.04, 0.62, -Math.PI / 2, 0.52, 0.68, pMat3, brassMat);
    // Front wall pictures visible in head-on / inverted mirror passes
    addFramedPicture(-1.25, 1.86, frontZ - 0.03, Math.PI, 0.72, 0.92, pMat1, trimMat);
    addFramedPicture(1.18, 1.82, frontZ - 0.03, Math.PI, 0.82, 0.62, pMat2, trimMat);

    // Unused legacy geos replaced cleanly; keep empty placeholders out of disposables
    const frameOuterGeo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    const artPlaneGeo = new THREE.PlaneGeometry(0.01, 0.01);
    const frameOuterGeo2 = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    const artPlaneGeo2 = new THREE.PlaneGeometry(0.01, 0.01);

    // Architectural bedroom details: duplex wall outlet + braided lamp cord + metal HVAC vent
    const outletPlateGeo = new THREE.BoxGeometry(0.085, 0.13, 0.014);
    const outletPlateMat = new THREE.MeshStandardMaterial({ color: 0xcfd6e2, roughness: 0.45 });
    const outletSlotMat = new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.8 });
    const outletSlotGeo = new THREE.BoxGeometry(0.036, 0.026, 0.018);
    const outlet = new THREE.Group();
    outlet.position.set(-0.82, 0.34, backZ + 0.015);
    outlet.add(new THREE.Mesh(outletPlateGeo, outletPlateMat));
    for (const sy of [-0.025, 0.025]) {
      const slot = new THREE.Mesh(outletSlotGeo, outletSlotMat);
      slot.position.set(0, sy, 0.002);
      outlet.add(slot);
    }
    this.bedroomGroup.add(outlet);

    const lampCordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.22, 0.65, -1.16),
      new THREE.Vector3(-1.08, 0.46, -1.78),
      new THREE.Vector3(-0.92, 0.24, -2.18),
      new THREE.Vector3(-0.82, 0.32, backZ + 0.03),
    ]);
    const lampCordGeo = new THREE.TubeGeometry(lampCordCurve, 14, 0.007, 6, false);
    const lampCordMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.65 });
    this.bedroomGroup.add(new THREE.Mesh(lampCordGeo, lampCordMat));

    const ventFrameGeo = new THREE.BoxGeometry(0.32, 0.18, 0.02);
    const ventMetalMat = new THREE.MeshStandardMaterial({ color: 0x7e8796, roughness: 0.42, metalness: 0.65 });
    const vent = new THREE.Group();
    vent.position.set(1.12, 0.22, backZ + 0.015);
    vent.add(new THREE.Mesh(ventFrameGeo, ventMetalMat));
    const ventSlatGeo = new THREE.BoxGeometry(0.26, 0.012, 0.025);
    for (let vi = -2; vi <= 2; vi++) {
      const vs = new THREE.Mesh(ventSlatGeo, outletSlotMat);
      vs.position.set(0, vi * 0.026, 0.003);
      vent.add(vs);
    }
    this.bedroomGroup.add(vent);
    D.push(outletPlateGeo, outletPlateMat, outletSlotMat, outletSlotGeo, lampCordGeo, lampCordMat, ventFrameGeo, ventMetalMat, ventSlatGeo);

    // ---- Real Bed directly beneath Lotty (z = -0.35)
    this.bedGroup = new THREE.Group();
    this.bedGroup.position.set(0, 0, -0.35);

    const frameGeo = new THREE.BoxGeometry(1.42, 0.18, 2.3);
    const frame = new THREE.Mesh(frameGeo, darkWoodMat);
    frame.position.y = 0.28;
    frame.castShadow = true;
    frame.receiveShadow = true;
    this.bedGroup.add(frame);

    // Bed legs
    const legGeo = new THREE.BoxGeometry(0.08, 0.22, 0.08);
    for (const [lx, lz] of [[-0.64, -1.08], [0.64, -1.08], [-0.64, 1.08], [0.64, 1.08]]) {
      const leg = new THREE.Mesh(legGeo, darkWoodMat);
      leg.position.set(lx, 0.11, lz);
      leg.castShadow = true;
      this.bedGroup.add(leg);
    }

    // Paneled headboard at -Z (low footboard rail at +Z so side shots never clip his shins)
    const headBoardGeo = new THREE.BoxGeometry(1.48, 1.32, 0.08);
    const headBoard = new THREE.Mesh(headBoardGeo, darkWoodMat);
    headBoard.position.set(0, 0.84, -1.13);
    headBoard.castShadow = true;
    this.bedGroup.add(headBoard);

    const footBoardGeo = new THREE.BoxGeometry(1.46, 0.56, 0.07);
    const footBoard = new THREE.Mesh(footBoardGeo, darkWoodMat);
    footBoard.position.set(0, 0.44, 1.13);
    footBoard.castShadow = true;
    this.bedGroup.add(footBoard);

    const postGeo = new THREE.CylinderGeometry(0.044, 0.05, 1.56, 12);
    [[-0.68, -1.12], [0.68, -1.12]].forEach(([px, pz]) => {
      const post = new THREE.Mesh(postGeo, darkWoodMat);
      post.position.set(px, 0.88, pz);
      post.castShadow = true;
      this.bedGroup.add(post);
    });

    // Mattress directly under him
    const mattressGeo = new THREE.BoxGeometry(1.32, 0.24, 2.16);
    const mattress = new THREE.Mesh(mattressGeo, mattressMat);
    mattress.position.y = 0.49;
    mattress.castShadow = true;
    mattress.receiveShadow = true;
    this.bedGroup.add(mattress);

    // Rumpled top sheet across bed + sculpted folds
    const sheetGeo = new THREE.PlaneGeometry(1.36, 1.52, 14, 14);
    const sPos = sheetGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sPos.count; i++) {
      const x = sPos.getX(i);
      const y = sPos.getY(i);
      const fold = Math.sin(x * 8.5 + y * 3.2) * 0.018 + Math.cos(y * 6.0) * 0.012;
      sPos.setZ(i, fold);
    }
    sheetGeo.computeVertexNormals();
    this.sheetCorner = new THREE.Mesh(sheetGeo, sheetMat);
    this.sheetCorner.rotation.x = -Math.PI / 2;
    this.sheetCorner.position.set(0, 0.618, 0.24);
    this.sheetCorner.receiveShadow = true;
    this.bedGroup.add(this.sheetCorner);

    // Sculpted dark duvet / blanket draped and falling off the mattress edge!
    const blanketTopGeo = new THREE.PlaneGeometry(1.36, 1.24, 12, 12);
    const bPos = blanketTopGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bPos.count; i++) {
      const x = bPos.getX(i);
      const y = bPos.getY(i);
      bPos.setZ(i, Math.sin(x * 7 + y * 5) * 0.022 + 0.015);
    }
    blanketTopGeo.computeVertexNormals();
    const blanketTop = new THREE.Mesh(blanketTopGeo, blanketMat);
    blanketTop.rotation.x = -Math.PI / 2;
    blanketTop.position.set(0, 0.625, 0.42);
    blanketTop.castShadow = true;
    blanketTop.receiveShadow = true;
    this.bedGroup.add(blanketTop);

    // Hanging blanket/sheet drape spilling over BOTH mattress sides toward the floor
    const drapeEdgeGeo = new THREE.PlaneGeometry(1.35, 0.44, 10, 8);
    const dVerts = drapeEdgeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < dVerts.count; i++) {
      const x = dVerts.getX(i);
      const y = dVerts.getY(i); // +0.22 top, -0.22 bottom
      const flare = (0.22 - y) * 0.24 + Math.sin(x * 11) * 0.024;
      dVerts.setZ(i, flare);
    }
    drapeEdgeGeo.computeVertexNormals();
    const drapeRight = new THREE.Mesh(drapeEdgeGeo, blanketMat);
    drapeRight.position.set(0.675, 0.41, 0.36);
    drapeRight.rotation.y = Math.PI / 2;
    drapeRight.castShadow = true;
    const drapeLeft = new THREE.Mesh(drapeEdgeGeo, blanketMat);
    drapeLeft.position.set(-0.675, 0.41, 0.36);
    drapeLeft.rotation.y = -Math.PI / 2;
    drapeLeft.castShadow = true;
    this.bedGroup.add(drapeRight, drapeLeft);

    // Indented pillow at headboard
    const pillowGeo = new THREE.BoxGeometry(0.72, 0.13, 0.44);
    const pillow = new THREE.Mesh(pillowGeo, pillowMat);
    pillow.position.set(0, 0.66, -0.78);
    pillow.rotation.x = 0.08;
    pillow.castShadow = true;
    this.bedGroup.add(pillow);

    // Floating coiled headphone cord beside bed
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.2, 0.63, -0.58),
      new THREE.Vector3(0.5, 0.56, -0.45),
      new THREE.Vector3(0.7, 0.36, -0.35),
      new THREE.Vector3(0.78, 0.14, -0.22),
    ]);
    const cordGeo = new THREE.TubeGeometry(cordCurve, 16, 0.0085, 6, false);
    const cordMat = new THREE.MeshStandardMaterial({ color: 0x8d95a4, roughness: 0.48 });
    this.headphoneCord = new THREE.Mesh(cordGeo, cordMat);
    this.bedGroup.add(this.headphoneCord);

    const bedShadowGeo = new THREE.PlaneGeometry(1.75, 2.45);
    const bedShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const bedShadow = new THREE.Mesh(bedShadowGeo, bedShadowMat);
    bedShadow.rotation.x = -Math.PI / 2;
    bedShadow.position.y = 0.006;
    this.bedGroup.add(bedShadow);
    this.bedroomGroup.add(this.bedGroup);

    // ---- Nightstand + Practical Bedside Lamp (left of bed headboard)
    this.nightstandGroup = new THREE.Group();
    this.nightstandGroup.position.set(-1.22, 0, -0.94);
    const nsBodyGeo = new THREE.BoxGeometry(0.56, 0.64, 0.5);
    const nsBody = new THREE.Mesh(nsBodyGeo, darkWoodMat);
    nsBody.position.y = 0.32;
    nsBody.castShadow = true;
    nsBody.receiveShadow = true;
    this.nightstandGroup.add(nsBody);

    const lampBaseGeo = new THREE.CylinderGeometry(0.062, 0.1, 0.28, 16);
    const lampBase = new THREE.Mesh(lampBaseGeo, brassMat);
    lampBase.position.y = 0.78;
    this.nightstandGroup.add(lampBase);

    this.lampShadeMat = new THREE.MeshStandardMaterial({
      color: 0xf4e8d4,
      emissive: 0xffc67d,
      emissiveIntensity: 1.35,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const shadeGeo = new THREE.CylinderGeometry(0.12, 0.18, 0.25, 20, 1, true);
    const shade = new THREE.Mesh(shadeGeo, this.lampShadeMat);
    shade.position.y = 1.02;
    this.nightstandGroup.add(shade);
    this.bedroomGroup.add(this.nightstandGroup);

    // ---- Wooden armchair & dresser in corners for clear room depth
    this.chairGroup = new THREE.Group();
    this.chairGroup.position.set(-2.35, 0, 1.15);
    this.chairGroup.rotation.y = 0.72;
    const seatGeo = new THREE.BoxGeometry(0.5, 0.05, 0.5);
    const backGeo = new THREE.BoxGeometry(0.5, 0.58, 0.045);
    const chairLegGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.44, 10);
    const seat = new THREE.Mesh(seatGeo, darkWoodMat);
    seat.position.y = 0.44;
    seat.castShadow = true;
    this.chairGroup.add(seat);
    const back = new THREE.Mesh(backGeo, darkWoodMat);
    back.position.set(0, 0.73, -0.22);
    back.castShadow = true;
    this.chairGroup.add(back);
    [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].forEach(([cx, cz]) => {
      const cLeg = new THREE.Mesh(chairLegGeo, darkWoodMat);
      cLeg.position.set(cx, 0.22, cz);
      cLeg.castShadow = true;
      this.chairGroup.add(cLeg);
    });
    this.bedroomGroup.add(this.chairGroup);

    const dresserGeo = new THREE.BoxGeometry(1.15, 0.86, 0.48);
    const dresser = new THREE.Mesh(dresserGeo, darkWoodMat);
    dresser.position.set(-2.75, 0.43, -1.78);
    dresser.rotation.y = Math.PI / 2;
    dresser.castShadow = true;
    dresser.receiveShadow = true;
    this.bedroomGroup.add(dresser);

    // Contact shadows grounding dresser, nightstand, and armchair
    const furnShMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const dresserSh = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.45), furnShMat);
    dresserSh.rotation.x = -Math.PI / 2;
    dresserSh.position.set(-2.75, 0.005, -1.78);
    const nsSh = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.8), furnShMat);
    nsSh.rotation.x = -Math.PI / 2;
    nsSh.position.set(-1.22, 0.005, -0.94);
    const chSh = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 0.82), furnShMat);
    chSh.rotation.x = -Math.PI / 2;
    chSh.position.set(-2.35, 0.005, 1.15);
    this.bedroomGroup.add(dresserSh, nsSh, chSh);
    D.push(furnShMat, dresserSh.geometry, nsSh.geometry, chSh.geometry);

    // ---- Tall Dark-Walnut Bookshelves packed with books (kept strictly clear of camera paths)
    const spinePalette = [0x6f2d2a, 0x30455e, 0x5c4a32, 0x395144, 0x4b3556, 0x86673d, 0x262f3b, 0x73422b];
    const spineMats = spinePalette.map((col) => {
      const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.68, metalness: 0.05 });
      D.push(m);
      return m;
    });
    const shelfBackMat = new THREE.MeshStandardMaterial({ color: 0x251b14, roughness: 0.85 });
    D.push(shelfBackMat);

    const buildBookshelf = (bx: number, bz: number, ry: number, width: number, height: number, depth: number, shelvesCount: number, seedBase: number) => {
      const bs = new THREE.Group();
      bs.position.set(bx, 0, bz);
      bs.rotation.y = ry;

      const sideGeo = new THREE.BoxGeometry(0.04, height, depth);
      const backGeo = new THREE.BoxGeometry(width, height, 0.02);
      const plankGeo = new THREE.BoxGeometry(width - 0.06, 0.032, depth - 0.01);
      D.push(sideGeo, backGeo, plankGeo);

      const leftSide = new THREE.Mesh(sideGeo, darkWoodMat);
      leftSide.position.set(-width / 2 + 0.02, height / 2, 0);
      leftSide.castShadow = true;
      leftSide.receiveShadow = true;
      const rightSide = new THREE.Mesh(sideGeo, darkWoodMat);
      rightSide.position.set(width / 2 - 0.02, height / 2, 0);
      rightSide.castShadow = true;
      rightSide.receiveShadow = true;
      const backPanel = new THREE.Mesh(backGeo, shelfBackMat);
      backPanel.position.set(0, height / 2, -depth / 2 + 0.01);
      bs.add(leftSide, rightSide, backPanel);

      const tierStep = (height - 0.16) / shelvesCount;
      let rng = seedBase;
      const nextR = () => {
        rng = (rng * 48271) % 2147483647;
        return (rng - 1) / 2147483646;
      };

      for (let s = 0; s <= shelvesCount; s++) {
        const sy = 0.08 + s * tierStep;
        const plank = new THREE.Mesh(plankGeo, darkWoodMat);
        plank.position.set(0, sy, 0);
        plank.castShadow = true;
        plank.receiveShadow = true;
        bs.add(plank);

        if (s < shelvesCount) {
          let cursorX = -width / 2 + 0.07;
          const maxCursorX = width / 2 - 0.08;
          while (cursorX < maxCursorX) {
            if (nextR() < 0.11) {
              cursorX += 0.08; // breathing gap
              continue;
            }
            const bThick = 0.026 + nextR() * 0.028;
            const bH = Math.min(tierStep - 0.06, 0.19 + nextR() * (tierStep - 0.26));
            const bD = depth - 0.06 - nextR() * 0.04;
            if (cursorX + bThick > maxCursorX) break;
            const bGeo = new THREE.BoxGeometry(bThick, bH, bD);
            const bMesh = new THREE.Mesh(bGeo, spineMats[Math.floor(nextR() * spineMats.length)]);
            bMesh.position.set(cursorX + bThick / 2, sy + 0.016 + bH / 2, (depth - bD) * 0.25);
            bMesh.castShadow = true;
            bs.add(bMesh);
            D.push(bGeo);
            cursorX += bThick + 0.004;
          }
        }
      }

      const sh = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.35, depth + 0.45), furnShMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.set(0, 0.005, 0.06);
      bs.add(sh);
      D.push(sh.geometry);

      this.bedroomGroup.add(bs);
    };

    // Back-right bookcase & right-wall bookcase (depth 0.32 keeps x <= 3.06 clear for camera)
    buildBookshelf(2.12, backZ + 0.2, 0, 1.32, 2.38, 0.32, 5, 1103);
    buildBookshelf(halfW - 0.18, 1.62, -Math.PI / 2, 1.36, 2.32, 0.3, 5, 2907);
    buildBookshelf(halfW - 0.18, -1.42, -Math.PI / 2, 1.06, 1.48, 0.3, 3, 4419);

    // ---- Animated Books Flipping Open & Turning Pages (archaic drawings/symbols only, zero words)
    const pageTextTex = makeCanvasTexture(384, 384, (c, w, h) => {
      const grad = c.createRadialGradient(w * 0.5, h * 0.5, 24, w * 0.5, h * 0.5, w * 0.65);
      grad.addColorStop(0, '#e6dac1');
      grad.addColorStop(1, '#c3b293');
      c.fillStyle = grad;
      c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(54, 34, 18, 0.78)';
      c.lineWidth = 2.6;
      c.strokeRect(20, 20, w - 40, h - 40);
      c.lineWidth = 1.1;
      c.strokeRect(28, 28, w - 56, h - 56);
      const cx = w * 0.5;
      const cy = h * 0.44;
      for (const r of [76, 64, 44, 22]) {
        c.lineWidth = r === 76 ? 2.0 : 1.2;
        c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * 22, cy + Math.sin(a) * 22);
        c.lineTo(cx + Math.cos(a) * 76, cy + Math.sin(a) * 76);
        c.stroke();
      }
      // Interlaced hexagram & crescent lunar sigils below
      for (const dir of [-1, 1]) {
        c.beginPath();
        c.moveTo(cx, cy + dir * 64);
        c.lineTo(cx - 55, cy - dir * 32);
        c.lineTo(cx + 55, cy - dir * 32);
        c.closePath();
        c.stroke();
      }
      c.beginPath(); c.arc(cx, h * 0.80, 24, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.arc(cx - 56, h * 0.80, 12, 0.4, Math.PI * 1.6); c.stroke();
      c.beginPath(); c.arc(cx + 56, h * 0.80, 12, -0.4, Math.PI * 0.8, true); c.stroke();
      c.beginPath(); c.moveTo(64, h * 0.80); c.lineTo(w - 64, h * 0.80); c.stroke();
    }, this.maxAniso);
    const pageMat = new THREE.MeshStandardMaterial({
      color: 0xf4ecd9,
      map: pageTextTex,
      roughness: 0.78,
      side: THREE.DoubleSide,
    });
    const pageBlockMat = new THREE.MeshStandardMaterial({ color: 0xddd2bd, roughness: 0.82 });
    D.push(pageTextTex, pageMat, pageBlockMat);

    const createAnimatedBook = (
      bx: number,
      by: number,
      bz: number,
      rot: [number, number, number],
      coverHex: number,
      floatGain: number,
      phase: number,
    ): AnimatedBook => {
      const root = new THREE.Group();
      root.position.set(bx, by, bz);
      root.rotation.set(rot[0], rot[1], rot[2]);

      const coverMat = new THREE.MeshStandardMaterial({ color: coverHex, roughness: 0.62 });
      const coverGeo = new THREE.BoxGeometry(0.17, 0.012, 0.24);
      const blockGeo = new THREE.BoxGeometry(0.155, 0.016, 0.222);
      const spineGeo = new THREE.BoxGeometry(0.03, 0.014, 0.24);
      const pageGeo = new THREE.PlaneGeometry(0.152, 0.218, 6, 2);
      pageGeo.translate(0.076, 0, 0); // pivot along spine edge
      D.push(coverMat, coverGeo, blockGeo, spineGeo, pageGeo);

      const spine = new THREE.Mesh(spineGeo, coverMat);
      spine.castShadow = true;
      root.add(spine);

      const leftPivot = new THREE.Group();
      leftPivot.position.set(-0.01, 0, 0);
      const leftCov = new THREE.Mesh(coverGeo, coverMat);
      leftCov.position.set(-0.085, 0, 0);
      leftCov.castShadow = true;
      const leftBlk = new THREE.Mesh(blockGeo, pageBlockMat);
      leftBlk.position.set(-0.082, 0.014, 0);
      leftPivot.add(leftCov, leftBlk);
      root.add(leftPivot);

      const rightPivot = new THREE.Group();
      rightPivot.position.set(0.01, 0, 0);
      const rightCov = new THREE.Mesh(coverGeo, coverMat);
      rightCov.position.set(0.085, 0, 0);
      rightCov.castShadow = true;
      const rightBlk = new THREE.Mesh(blockGeo, pageBlockMat);
      rightBlk.position.set(0.082, 0.014, 0);
      rightPivot.add(rightCov, rightBlk);
      root.add(rightPivot);

      const pages: { pivot: THREE.Group; phase: number; speed: number }[] = [];
      for (let p = 0; p < 5; p++) {
        const pPivot = new THREE.Group();
        pPivot.position.set(0, 0.022 + p * 0.001, 0);
        const pMesh = new THREE.Mesh(pageGeo, pageMat);
        pMesh.rotation.x = -Math.PI / 2;
        pMesh.castShadow = true;
        pPivot.add(pMesh);
        root.add(pPivot);
        pages.push({ pivot: pPivot, phase: p * 0.2 + phase * 0.13, speed: 0.42 + p * 0.04 });
      }

      this.bedroomGroup.add(root);
      const ab: AnimatedBook = {
        root,
        leftPivot,
        rightPivot,
        pages,
        basePos: new THREE.Vector3(bx, by, bz),
        baseRot: rot,
        floatGain,
        phase,
      };
      this.animatedBooks.push(ab);
      return ab;
    };

    // Books resting & levitating around room: nightstand, beside bed, foot-left, and rising near shelf
    createAnimatedBook(-1.22, 0.655, -0.84, [0, 0.32, 0], 0x6b2824, 0.42, 0.2);
    createAnimatedBook(1.08, 1.32, -0.45, [0.22, -0.42, -0.14], 0x263b52, 0.56, 1.4);
    createAnimatedBook(-0.98, 1.46, 0.42, [-0.18, 0.58, 0.16], 0x3b4d38, 0.62, 2.7);
    createAnimatedBook(1.88, 1.48, -1.42, [0.16, -0.65, 0.1], 0x5c3c28, 0.48, 4.1);

    // ---- Hero Magical Open Book synced to 0:24.06-0:28.86 (ARCHAIC DRAWINGS & SYMBOLS ONLY — ZERO WORDS!)
    type SpreadDrawingKind = 'idleL' | 'idleR' | 'scales1L' | 'eclipse1R' | 'wheel2L' | 'pinnacle2R';
    const makeParchmentSpreadTex = (
      side: 'L' | 'R',
      kind: SpreadDrawingKind,
    ): THREE.CanvasTexture =>
      makeCanvasTexture(
        512,
        640,
        (c, w, h) => {
          const grad = c.createRadialGradient(w * 0.5, h * 0.46, 36, w * 0.5, h * 0.5, h * 0.75);
          grad.addColorStop(0, '#c8b48e');
          grad.addColorStop(0.7, '#ab946b');
          grad.addColorStop(1, '#846b45');
          c.fillStyle = grad;
          c.fillRect(0, 0, w, h);

          // Aged foxing & parchment blotches
          for (let i = 0; i < 24; i++) {
            const px = ((i * 97) % (w - 80)) + 40;
            const py = ((i * 151) % (h - 80)) + 40;
            c.fillStyle = i % 2 === 0 ? 'rgba(64, 40, 18, 0.09)' : 'rgba(220, 200, 165, 0.08)';
            c.beginPath();
            c.arc(px, py, 8 + (i % 5) * 6, 0, Math.PI * 2);
            c.fill();
          }

          // Spine inner shadow
          const spGrad = c.createLinearGradient(side === 'R' ? 0 : w - 58, 0, side === 'R' ? 58 : w, 0);
          if (side === 'R') {
            spGrad.addColorStop(0, 'rgba(32, 20, 10, 0.46)');
            spGrad.addColorStop(1, 'rgba(32, 20, 10, 0)');
          } else {
            spGrad.addColorStop(0, 'rgba(32, 20, 10, 0)');
            spGrad.addColorStop(1, 'rgba(32, 20, 10, 0.46)');
          }
          c.fillStyle = spGrad;
          c.fillRect(side === 'R' ? 0 : w - 58, 0, 58, h);

          // Hand-inked archaic double border & corner rosette diamonds
          c.strokeStyle = '#3b2410';
          c.lineWidth = 4.5;
          c.strokeRect(24, 24, w - 48, h - 48);
          c.strokeStyle = '#9a6b24';
          c.lineWidth = 2;
          c.strokeRect(34, 34, w - 68, h - 68);

          c.fillStyle = '#8b5c1a';
          for (const [cx, cy] of [
            [34, 34],
            [w - 34, 34],
            [34, h - 34],
            [w - 34, h - 34],
          ]) {
            c.beginPath();
            c.moveTo(cx, cy - 11);
            c.lineTo(cx + 11, cy);
            c.lineTo(cx, cy + 11);
            c.lineTo(cx - 11, cy);
            c.closePath();
            c.fill();
          }

          const ink = '#1a0e06';
          const crimsonInk = '#5c0b08';
          const goldInk = '#966318';

          // Helper for 8-point archaic star sigil
          const drawStarSigil = (sx: number, sy: number, r: number, col: string) => {
            c.strokeStyle = col;
            c.lineWidth = 2.5;
            for (let k = 0; k < 4; k++) {
              const a = (k * Math.PI) / 4;
              c.beginPath();
              c.moveTo(sx - Math.cos(a) * r, sy - Math.sin(a) * r);
              c.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
              c.stroke();
            }
            c.beginPath();
            c.arc(sx, sy, r * 0.28, 0, Math.PI * 2);
            c.fillStyle = col;
            c.fill();
          };

          const cx = w * 0.5;
          const cy = h * 0.48;

          if (kind === 'idleL' || kind === 'idleR') {
            // Arcane astrolabe & triple crescent moon sigil
            c.strokeStyle = ink;
            c.lineWidth = 3.5;
            c.beginPath();
            c.arc(cx, cy - 20, 124, 0, Math.PI * 2);
            c.stroke();
            c.beginPath();
            c.arc(cx, cy - 20, 96, 0, Math.PI * 2);
            c.stroke();
            c.strokeStyle = goldInk;
            c.lineWidth = 2.5;
            c.beginPath();
            c.arc(cx + (side === 'L' ? -18 : 18), cy - 20, 64, 0.35, Math.PI * 1.65);
            c.stroke();
            // Hexagram woodcut
            c.strokeStyle = ink;
            c.lineWidth = 2.8;
            for (const dir of [-1, 1]) {
              c.beginPath();
              for (let i = 0; i < 3; i++) {
                const a = (i * Math.PI * 2) / 3 + (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
                const vx = cx + Math.cos(a) * 86;
                const vy = cy - 20 + Math.sin(a) * 86;
                if (i === 0) c.moveTo(vx, vy);
                else c.lineTo(vx, vy);
              }
              c.closePath();
              c.stroke();
            }
            drawStarSigil(cx, cy + 162, 26, crimsonInk);
            drawStarSigil(cx - 95, cy + 162, 14, ink);
            drawStarSigil(cx + 95, cy + 162, 14, ink);
          } else if (kind === 'scales1L') {
            // 0:24.06 Left Page: Archaic alchemical balance scales & waning hourglass/coin symbols (expenses)
            c.strokeStyle = ink;
            c.lineWidth = 4;
            c.beginPath();
            c.moveTo(cx, cy - 150);
            c.lineTo(cx, cy + 135);
            c.moveTo(cx - 64, cy + 135);
            c.lineTo(cx + 64, cy + 135);
            c.stroke();
            // Tilted crossbeam
            c.save();
            c.translate(cx, cy - 108);
            c.rotate(-0.14);
            c.lineWidth = 5;
            c.beginPath();
            c.moveTo(-132, 0);
            c.lineTo(132, 0);
            c.stroke();
            for (const sx of [-122, 122]) {
              c.lineWidth = 2.2;
              c.beginPath();
              c.moveTo(sx, 0);
              c.lineTo(sx - 38, 122);
              c.moveTo(sx, 0);
              c.lineTo(sx + 38, 122);
              c.stroke();
              c.fillStyle = sx < 0 ? crimsonInk : goldInk;
              c.beginPath();
              c.arc(sx, 122, 40, 0, Math.PI, false);
              c.fill();
              c.strokeStyle = ink;
              c.stroke();
              // Mystical sphere weights in each pan
              c.beginPath();
              c.arc(sx, 108, sx < 0 ? 18 : 13, 0, Math.PI * 2);
              c.stroke();
            }
            c.restore();
            // Hourglass motif below scales
            c.strokeStyle = ink;
            c.lineWidth = 3;
            c.beginPath();
            c.moveTo(cx - 32, cy + 150);
            c.lineTo(cx + 32, cy + 150);
            c.lineTo(cx - 32, cy + 206);
            c.lineTo(cx + 32, cy + 206);
            c.closePath();
            c.stroke();
            drawStarSigil(cx, cy - 185, 22, goldInk);
          } else if (kind === 'eclipse1R') {
            // 0:24.06 Right Page: Darkening eclipse crescent overshadowing crowned solar disc & chalice sigil
            c.strokeStyle = goldInk;
            c.lineWidth = 3;
            for (let r = 0; r < 16; r++) {
              const a = (r * Math.PI * 2) / 16;
              c.beginPath();
              c.moveTo(cx + Math.cos(a) * 102, cy - 44 + Math.sin(a) * 102);
              c.lineTo(cx + Math.cos(a) * (r % 2 === 0 ? 156 : 132), cy - 44 + Math.sin(a) * (r % 2 === 0 ? 156 : 132));
              c.stroke();
            }
            // Radiant solar disc
            c.fillStyle = '#a87220';
            c.beginPath();
            c.arc(cx, cy - 44, 92, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = ink;
            c.lineWidth = 4;
            c.stroke();
            // Dark shadow sphere eclipsing it ("overshadow")
            c.fillStyle = '#180c08';
            c.beginPath();
            c.arc(cx - 28, cy - 44, 82, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = crimsonInk;
            c.lineWidth = 3.5;
            c.stroke();
            // Etched shadow hatch lines
            c.strokeStyle = 'rgba(200,165,110,0.28)';
            c.lineWidth = 1.6;
            for (let hy = -60; hy <= 60; hy += 12) {
              c.beginPath();
              c.moveTo(cx - 88, cy - 44 + hy);
              c.lineTo(cx + 32, cy - 44 + hy);
              c.stroke();
            }
            // Crowned chalice / sigil beneath
            c.strokeStyle = ink;
            c.lineWidth = 3.5;
            c.beginPath();
            c.moveTo(cx - 48, cy + 92);
            c.lineTo(cx + 48, cy + 92);
            c.lineTo(cx + 22, cy + 148);
            c.lineTo(cx - 22, cy + 148);
            c.closePath();
            c.stroke();
            c.beginPath();
            c.moveTo(cx, cy + 148);
            c.lineTo(cx, cy + 188);
            c.moveTo(cx - 34, cy + 188);
            c.lineTo(cx + 34, cy + 188);
            c.stroke();
            drawStarSigil(cx - 108, cy + 148, 16, crimsonInk);
            drawStarSigil(cx + 108, cy + 148, 16, crimsonInk);
          } else if (kind === 'wheel2L') {
            // 0:26.46 Left Page: Archaic turning Wheel of Fortune / Ouroboros spiral ("on a roll")
            c.strokeStyle = ink;
            c.lineWidth = 4.5;
            c.beginPath();
            c.arc(cx, cy - 18, 134, 0, Math.PI * 2);
            c.stroke();
            c.lineWidth = 3;
            c.beginPath();
            c.arc(cx, cy - 18, 98, 0, Math.PI * 2);
            c.stroke();
            // 8 spokes + orbital phase glyphs
            for (let s = 0; s < 8; s++) {
              const a = (s * Math.PI) / 4;
              c.strokeStyle = s % 2 === 0 ? crimsonInk : ink;
              c.lineWidth = 3;
              c.beginPath();
              c.moveTo(cx + Math.cos(a) * 26, cy - 18 + Math.sin(a) * 26);
              c.lineTo(cx + Math.cos(a) * 134, cy - 18 + Math.sin(a) * 134);
              c.stroke();
              c.fillStyle = s % 2 === 0 ? goldInk : ink;
              c.beginPath();
              c.arc(cx + Math.cos(a) * 116, cy - 18 + Math.sin(a) * 116, 10, 0, Math.PI * 2);
              c.fill();
            }
            // Inner Archimedes spiral
            c.strokeStyle = crimsonInk;
            c.lineWidth = 3.2;
            c.beginPath();
            for (let t = 0; t < Math.PI * 6; t += 0.12) {
              const rr = t * 4.4;
              const px = cx + Math.cos(t) * rr;
              const py = cy - 18 + Math.sin(t) * rr;
              if (t === 0) c.moveTo(px, py);
              else c.lineTo(px, py);
            }
            c.stroke();
            drawStarSigil(cx, cy + 168, 22, ink);
          } else {
            // 0:26.46 Right Page: Soaring Winged Alchemical Pinnacle Spire + Haloed Celestial Eye ("pinnacle")
            // Wings behind pyramid
            c.strokeStyle = ink;
            c.lineWidth = 3.2;
            for (const dir of [-1, 1]) {
              for (let f = 0; f < 4; f++) {
                c.beginPath();
                c.moveTo(cx + dir * 24, cy + 28 - f * 16);
                c.quadraticCurveTo(cx + dir * 132, cy - 42 - f * 22, cx + dir * (166 - f * 12), cy - 86 - f * 10);
                c.stroke();
              }
            }
            // Stepped archaic pinnacle pyramid
            c.fillStyle = 'rgba(130, 82, 22, 0.28)';
            c.beginPath();
            c.moveTo(cx, cy - 148);
            c.lineTo(cx + 122, cy + 124);
            c.lineTo(cx - 122, cy + 124);
            c.closePath();
            c.fill();
            c.strokeStyle = ink;
            c.lineWidth = 4.5;
            c.stroke();
            // Internal horizontal woodcut tiers
            c.lineWidth = 2.4;
            for (let tier = 1; tier <= 4; tier++) {
              const ty = cy - 148 + (tier * 272) / 5;
              const hw = (tier * 122) / 5;
              c.beginPath();
              c.moveTo(cx - hw, ty);
              c.lineTo(cx + hw, ty);
              c.stroke();
            }
            // Haloed all-seeing eye inside capstone
            c.strokeStyle = crimsonInk;
            c.lineWidth = 3.5;
            c.beginPath();
            c.moveTo(cx - 34, cy - 38);
            c.quadraticCurveTo(cx, cy - 68, cx + 34, cy - 38);
            c.quadraticCurveTo(cx, cy - 8, cx - 34, cy - 38);
            c.stroke();
            c.fillStyle = ink;
            c.beginPath();
            c.arc(cx, cy - 38, 12, 0, Math.PI * 2);
            c.fill();
            // Radiant crown halo above apex
            drawStarSigil(cx, cy - 178, 28, goldInk);
            drawStarSigil(cx - 98, cy + 168, 16, crimsonInk);
            drawStarSigil(cx + 98, cy + 168, 16, crimsonInk);
          }
        },
        this.maxAniso,
      );

    this.heroSpreadTexIdleL = makeParchmentSpreadTex('L', 'idleL');
    this.heroSpreadTexIdleR = makeParchmentSpreadTex('R', 'idleR');
    this.heroSpreadTex1L = makeParchmentSpreadTex('L', 'scales1L');
    this.heroSpreadTex1R = makeParchmentSpreadTex('R', 'eclipse1R');
    this.heroSpreadTex2L = makeParchmentSpreadTex('L', 'wheel2L');
    this.heroSpreadTex2R = makeParchmentSpreadTex('R', 'pinnacle2R');

    this.heroBookRoot = new THREE.Group();
    this.heroBookRoot.position.set(0.50, 1.24, 0.44);
    const hbPageW = 0.255;
    const hbPageH = 0.34;
    const hbCovMat = new THREE.MeshStandardMaterial({ color: 0x3b1815, roughness: 0.56, metalness: 0.14 });
    const hbBrassMat = new THREE.MeshStandardMaterial({ color: 0xc29848, roughness: 0.35, metalness: 0.8 });
    const hbSpineGeo = new THREE.BoxGeometry(0.036, 0.018, hbPageH + 0.02);
    const hbCovGeo = new THREE.BoxGeometry(hbPageW + 0.018, 0.014, hbPageH + 0.02);
    const hbBlkGeo = new THREE.BoxGeometry(hbPageW, 0.018, hbPageH);
    const hbSheetGeo = new THREE.PlaneGeometry(hbPageW, hbPageH);
    const hbTurnLeafGeo = new THREE.PlaneGeometry(hbPageW, hbPageH, 8, 2);
    hbTurnLeafGeo.translate(hbPageW * 0.5, 0, 0);

    const hbSpine = new THREE.Mesh(hbSpineGeo, hbCovMat);
    const hbBoss = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.02, 0.07), hbBrassMat);
    this.heroBookRoot.add(hbSpine, hbBoss);

    this.heroBookLeftMat = new THREE.MeshStandardMaterial({
      map: this.heroSpreadTexIdleL,
      color: 0xc4b190,
      roughness: 0.94,
      metalness: 0.0,
    });
    this.heroBookRightMat = new THREE.MeshStandardMaterial({
      map: this.heroSpreadTexIdleR,
      color: 0xc4b190,
      roughness: 0.94,
      metalness: 0.0,
    });
    this.heroBookLeafFrontMat = new THREE.MeshStandardMaterial({
      map: this.heroSpreadTexIdleR,
      color: 0xc4b190,
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.FrontSide,
    });
    this.heroBookLeafBackMat = new THREE.MeshStandardMaterial({
      map: this.heroSpreadTex1L,
      color: 0xc4b190,
      roughness: 0.94,
      metalness: 0.0,
      side: THREE.FrontSide,
    });

    this.heroBookLeftCov = new THREE.Group();
    this.heroBookLeftCov.position.set(-0.014, 0, 0);
    const hbLCov = new THREE.Mesh(hbCovGeo, hbCovMat);
    hbLCov.position.set(-hbPageW * 0.5 - 0.008, 0, 0);
    const hbLBlk = new THREE.Mesh(hbBlkGeo, pageBlockMat);
    hbLBlk.position.set(-hbPageW * 0.5 - 0.004, 0.016, 0);
    const hbLSheet = new THREE.Mesh(hbSheetGeo, this.heroBookLeftMat);
    hbLSheet.rotation.x = -Math.PI / 2;
    hbLSheet.position.set(-hbPageW * 0.5 - 0.004, 0.0265, 0);
    this.heroBookLeftCov.add(hbLCov, hbLBlk, hbLSheet);
    this.heroBookRoot.add(this.heroBookLeftCov);

    this.heroBookRightCov = new THREE.Group();
    this.heroBookRightCov.position.set(0.014, 0, 0);
    const hbRCov = new THREE.Mesh(hbCovGeo, hbCovMat);
    hbRCov.position.set(hbPageW * 0.5 + 0.008, 0, 0);
    const hbRBlk = new THREE.Mesh(hbBlkGeo, pageBlockMat);
    hbRBlk.position.set(hbPageW * 0.5 + 0.004, 0.016, 0);
    const hbRSheet = new THREE.Mesh(hbSheetGeo, this.heroBookRightMat);
    hbRSheet.rotation.x = -Math.PI / 2;
    hbRSheet.position.set(hbPageW * 0.5 + 0.004, 0.0265, 0);
    this.heroBookRightCov.add(hbRCov, hbRBlk, hbRSheet);
    this.heroBookRoot.add(this.heroBookRightCov);

    // Turning leaf with separate front/back faces so ink is never mirrored
    this.heroBookLeafPivot = new THREE.Group();
    this.heroBookLeafPivot.position.set(0, 0.029, 0);
    const hbLeafFront = new THREE.Mesh(hbTurnLeafGeo, this.heroBookLeafFrontMat);
    hbLeafFront.rotation.x = -Math.PI / 2;
    hbLeafFront.position.y = 0.0005;
    const hbLeafBack = new THREE.Mesh(hbTurnLeafGeo, this.heroBookLeafBackMat);
    hbLeafBack.rotation.set(Math.PI / 2, 0, 0);
    hbLeafBack.position.y = -0.0005;
    // Mirror back UV horizontally so after +PI flip the left page reads cleanly L-to-R
    hbLeafBack.scale.x = -1;
    hbLeafBack.position.x = hbPageW;
    this.heroBookLeafPivot.add(hbLeafFront, hbLeafBack);
    this.heroBookRoot.add(this.heroBookLeafPivot);

    this.heroBookLight = new THREE.PointLight(0xffdca0, 0.85, 1.75, 1.85);
    this.heroBookLight.position.set(0.32, 1.56, 0.78);
    this.bedroomGroup.add(this.heroBookLight);
    this.bedroomGroup.add(this.heroBookRoot);

    D.push(
      this.heroSpreadTexIdleL,
      this.heroSpreadTexIdleR,
      this.heroSpreadTex1L,
      this.heroSpreadTex1R,
      this.heroSpreadTex2L,
      this.heroSpreadTex2R,
      hbCovMat,
      hbBrassMat,
      hbSpineGeo,
      hbBoss.geometry,
      hbCovGeo,
      hbBlkGeo,
      hbSheetGeo,
      hbTurnLeafGeo,
      this.heroBookLeftMat,
      this.heroBookRightMat,
      this.heroBookLeafFrontMat,
      this.heroBookLeafBackMat,
    );

    // Floating mug beside nightstand
    const mugGeo = new THREE.CylinderGeometry(0.044, 0.038, 0.1, 14);
    const mugMat = new THREE.MeshStandardMaterial({ color: 0xd0d8e6, roughness: 0.35 });
    const mug = new THREE.Mesh(mugGeo, mugMat);
    mug.position.set(-1.06, 0.69, -1.04);
    mug.castShadow = true;
    this.bedroomGroup.add(mug);
    this.orbitProps = [
      { mesh: mug, basePos: mug.position.clone(), radius: 0.2, phase: 2.1 },
    ];

    D.push(
      wallMat, ceilingMat, trimMat, darkWoodMat, rugMat, mattressMat,
      sheetMat, blanketMat, pillowMat, brassMat, blindsMat, winPaneMat,
      hallMat, pMat1, pMat2, cordMat, bedShadowMat, this.lampShadeMat,
      mugMat,
      floorGeo, backWallGeo, baseBackGeo, baseSideGeo, rugGeo,
      winPaneGeo, wSideGeo, wTopGeo, wSillGeo, slatGeo, headRailGeo, rayGeo,
      hallPlaneGeo, jambGeo, headerGeo, doorLeafGeo, knobGeo,
      frameOuterGeo, artPlaneGeo, frameOuterGeo2, artPlaneGeo2,
      frameGeo, legGeo, headBoardGeo, footBoardGeo, postGeo, mattressGeo,
      sheetGeo, blanketTopGeo, drapeEdgeGeo, pillowGeo, cordGeo, bedShadowGeo,
      nsBodyGeo, lampBaseGeo, shadeGeo, seatGeo, backGeo, chairLegGeo, dresserGeo,
      mugGeo,
    );
  }

  onAssetsChanged(_assets: AssetStore): void {
    this.man.rebuildVisual(this.maxAniso);
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    const preLiftCreep = smoothstep(8, 43, t) * 0.14;
    const firstLift = song.firstLiftFactor * 0.42;
    const secondBuild = smoothstep(52, 72.7, t) * (1 - smoothstep(72.7, 74.5, t)) * 0.48;
    const dropGap = smoothstep(50.5, 52.0, t) * (1 - smoothstep(52.0, 54.0, t));
    const worstLift = song.climaxFactor * 0.62;
    const postClimaxDrop =
      smoothstep(82.0, 88.0, t) * (1 - smoothstep(115, 126, t)) * 0.28;
    const valleyHang = song.valleyFactor * 0.36;
    const finalLift = song.surgeFactor * 0.54;
    const settleMask = 1 - smoothstep(218, 226.5, t);

    // Always maintain an unmistakable visible air gap between grounded mattress (0.62m) and arched body
    const liftHeight = song.isSilence
      ? 0.46
      : Math.max(
          0.46 * settleMask,
          (0.46 +
            preLiftCreep +
            firstLift +
            secondBuild +
            worstLift +
            postClimaxDrop +
            valleyHang +
            finalLift) *
            (1 - dropGap * 0.32) *
            settleMask,
        );

    const opis = song.isSilence
      ? 0.72
      : Math.max(
          0.74 * settleMask,
          clamp01(
            0.74 +
              preLiftCreep * 0.8 +
              song.firstLiftFactor * 0.14 +
              secondBuild * 0.12 +
              song.climaxFactor * 0.26 +
              song.valleyFactor * 0.12 +
              song.surgeFactor * 0.22,
          ) * settleMask,
        );

    const archDeg = opis * 84;
    const slowFloatTurn = song.isSilence ? 0 : Math.sin(t * 0.32) * 0.08 * clamp01(liftHeight);
    const finalHeadTurn = song.surgeFactor * 24;

    this.supineOuter.position.set(0, 0.76 + liftHeight, -0.35);
    this.supineOuter.rotation.set(0, slowFloatTurn, 0);

    this.man.setPose(
      {
        supineAmount: 0,
        spineArchDeg: archDeg,
        opisthotonus: opis,
        kneeBendDeg: 0,
        armHangFactor: 0,
        handReach: 0,
        headPitchDeg: -archDeg * 0.34,
        headYawDeg: finalHeadTurn,
        breath: song.isSilence ? 0 : 0.35 + song.beatPulse * 0.5,
        brightness: 1,
        clipKind: 'none',
      },
      song.isSilence ? 0 : dt,
    );

    // Contact shadow softens & widens on the grounded mattress beneath the air gap
    this.manShadow.position.y = 0.616;
    const shScale = 1 + liftHeight * 0.32;
    this.manShadow.scale.set(shScale, shScale, 1);
    this.manShadowMat.opacity = clamp01(0.48 - liftHeight * 0.22);

    const floatDetail = song.isSilence ? 0.35 : clamp01(smoothstep(6, 44, t) + liftHeight);
    this.sheetCorner.position.y = 0.618 + floatDetail * 0.045;
    this.sheetCorner.rotation.z = floatDetail * 0.04;
    this.headphoneCord.position.y = floatDetail * 0.22;
    this.headphoneCord.rotation.x = -floatDetail * 0.15;

    // Keep real bed firmly grounded on floor so air gap stays crystal clear
    this.bedGroup.position.y = 0;
    this.bedGroup.rotation.set(0, 0, 0);

    const furnLift = song.isSilence ? 0 : song.climaxFactor;
    const shudder = song.isSilence ? 0 : song.beatPulse * song.firstLiftFactor * 0.018;
    this.nightstandGroup.position.y = furnLift * 0.22 + shudder;
    this.nightstandGroup.rotation.z = furnLift * 0.06;
    this.chairGroup.position.y = furnLift * 0.34 + shudder;
    this.chairGroup.rotation.set(-furnLift * 0.06, 0.72, -furnLift * 0.08);

    for (let i = 0; i < this.orbitProps.length; i++) {
      const op = this.orbitProps[i];
      op.mesh.visible = true;
      const orb = furnLift;
      op.mesh.position.set(
        op.basePos.x + Math.cos(t * 0.9 + op.phase) * op.radius * orb,
        op.basePos.y + orb * (0.55 + i * 0.14),
        op.basePos.z + Math.sin(t * 0.9 + op.phase) * op.radius * orb,
      );
      op.mesh.rotation.set(orb * 0.4, t * orb * 0.6, orb * 0.3);
    }

    // Physical magical books: floaty drifting arcs & accidental supernatural multi-page gusts
    const bookOpenAmt = song.isSilence
      ? 0.92
      : clamp01(smoothstep(1.0, 7.5, t) * 0.90 + song.firstLiftFactor * 0.10) * settleMask;
    for (let bi = 0; bi < this.animatedBooks.length; bi++) {
      const bk = this.animatedBooks[bi];
      const hover = song.isSilence
        ? 0.30 * bk.floatGain
        : (smoothstep(2.5, 22.0, t) * 0.56 + liftHeight * 0.68 + Math.sin(t * 0.68 + bk.phase) * 0.14) * bk.floatGain * settleMask;
      const swayX = song.isSilence ? 0 : (Math.sin(t * 0.52 + bk.phase) * 0.11 + Math.cos(t * 0.29 + bi) * 0.06) * (0.65 + furnLift);
      const swayZ = song.isSilence ? 0 : (Math.cos(t * 0.44 + bk.phase) * 0.11 + Math.sin(t * 0.24 + bi) * 0.05) * (0.65 + furnLift);
      bk.root.position.set(bk.basePos.x + swayX, bk.basePos.y + hover, bk.basePos.z + swayZ);
      bk.root.rotation.set(
        bk.baseRot[0] + (song.isSilence ? 0 : Math.sin(t * 0.62 + bk.phase) * 0.18 * (0.5 + hover)),
        bk.baseRot[1] + (song.isSilence ? 0 : Math.sin(t * 0.34 + bk.phase) * 0.28 + Math.cos(t * 0.17 + bi) * 0.14),
        bk.baseRot[2] + (song.isSilence ? 0 : Math.cos(t * 0.51 + bk.phase) * 0.18 * (0.5 + hover)),
      );

      // Covers breathe open & shut in phantom wind
      const wingBreath = song.isSilence ? 0 : Math.sin(t * 1.15 + bk.phase) * 0.11;
      const hingeAngle = THREE.MathUtils.lerp(1.48, -0.10, bookOpenAmt) + wingBreath;
      bk.leftPivot.rotation.z = -hingeAngle;
      bk.rightPivot.rotation.z = hingeAngle;

      // Way more accidental & magical gusts: sudden fluttering cascades + half-turn hesitations
      const gustEnv = song.isSilence ? 0 : Math.pow(Math.max(0, Math.sin(t * 0.55 + bk.phase * 1.7)), 3.0);
      for (let pi = 0; pi < bk.pages.length; pi++) {
        const pg = bk.pages[pi];
        const baseSpeed = 0.26 + gustEnv * 0.48 + (pi % 2 === 0 ? 0.09 : 0.0);
        const phaseJitter = Math.sin(t * 0.85 + pg.phase * 3.1) * 0.12;
        const cycle = song.isSilence
          ? (pi < 2 ? 1.0 : 0.0)
          : (((t * baseSpeed + pg.phase * 1.37 + phaseJitter) % 1) + 1) % 1;
        const turnU = cycle < 0.42 ? clamp01(cycle / 0.42) : 1.0 - Math.max(0, Math.sin((cycle - 0.42) * 5.2)) * 0.14;
        const smoothU = clamp01(turnU * turnU * (3 - 2 * turnU));
        const flutter = song.isSilence ? 0 : Math.sin(t * 7.8 + pi * 1.4 + bk.phase) * (0.08 + gustEnv * 0.18);
        const angle = THREE.MathUtils.clamp((THREE.MathUtils.lerp(0.08, Math.PI - 0.08, smoothU) + flutter) * bookOpenAmt, 0.04, Math.PI - 0.04);
        pg.pivot.rotation.z = angle;
      }
    }

    // ---- Hero Magical Open Book synced precisely to 0:24.06 and 0:26.46 (symbols only, floaty & magical)
    const heroActive = smoothstep(20.6, 22.6, t) * (1 - smoothstep(30.4, 32.2, t));
    const heroFloatWaveY = Math.sin(t * 0.95) * 0.042 + Math.cos(t * 1.55) * 0.018;
    const heroFloatWaveX = Math.sin(t * 0.62) * 0.048;
    const heroFloatWaveZ = Math.cos(t * 0.54) * 0.036;
    const heroHoverY = THREE.MathUtils.lerp(0.84, 1.28, heroActive) + heroFloatWaveY * heroActive;
    const heroPosX = THREE.MathUtils.lerp(0.92, 0.49, heroActive) + heroFloatWaveX * heroActive;
    const heroPosZ = THREE.MathUtils.lerp(0.28, 0.46, heroActive) + heroFloatWaveZ * heroActive;
    this.heroBookRoot.position.set(heroPosX, heroHoverY, heroPosZ);
    // Airy buoyant tilt oriented cleanly toward camera [-0.28, 1.54, 1.56]
    this.heroBookRoot.rotation.set(
      THREE.MathUtils.lerp(0.18, 0.72, heroActive) + Math.sin(t * 0.88) * 0.065 * heroActive,
      THREE.MathUtils.lerp(-0.22, -0.46, heroActive) + Math.cos(t * 0.64) * 0.075 * heroActive,
      THREE.MathUtils.lerp(0.04, 0.14, heroActive) + Math.sin(t * 0.74) * 0.055 * heroActive,
    );
    const hbHinge = THREE.MathUtils.lerp(0.18, -0.06, heroActive) + Math.sin(t * 1.9) * 0.03 * heroActive;
    this.heroBookLeftCov.rotation.z = -hbHinge;
    this.heroBookRightCov.rotation.z = hbHinge;

    // Subtle sigil luminescence pulse synced to 0:24.06-0:26.06 & 0:26.46-0:28.50
    const overshadowGlow = Math.exp(-Math.pow((t - 25.40) / 0.45, 2));
    const revenueGlow = Math.exp(-Math.pow((t - 26.06) / 0.40, 2));
    const pinnacleGlow = Math.exp(-Math.pow((t - 28.48) / 0.55, 2));
    const wordPulse = Math.max(overshadowGlow, revenueGlow, pinnacleGlow);
    this.heroBookLight.position.set(heroPosX - 0.18, heroHoverY + 0.34, heroPosZ + 0.36);
    this.heroBookLight.intensity = heroActive * (0.85 + wordPulse * 0.55);

    const setHeroSpread = (
      baseL: THREE.CanvasTexture,
      baseR: THREE.CanvasTexture,
      leafFront: THREE.CanvasTexture,
      leafBack: THREE.CanvasTexture,
      turnFrac: number,
      showLeaf: boolean,
    ) => {
      if (this.heroBookLeftMat.map !== baseL) {
        this.heroBookLeftMat.map = baseL;
        this.heroBookLeftMat.needsUpdate = true;
      }
      if (this.heroBookRightMat.map !== baseR) {
        this.heroBookRightMat.map = baseR;
        this.heroBookRightMat.needsUpdate = true;
      }
      if (this.heroBookLeafFrontMat.map !== leafFront) {
        this.heroBookLeafFrontMat.map = leafFront;
        this.heroBookLeafFrontMat.needsUpdate = true;
      }
      if (this.heroBookLeafBackMat.map !== leafBack) {
        this.heroBookLeafBackMat.map = leafBack;
        this.heroBookLeafBackMat.needsUpdate = true;
      }
      this.heroBookRightMat.emissiveIntensity = 0.28 + wordPulse * 0.22;
      this.heroBookLeafPivot.visible = showLeaf;
      const su = turnFrac * turnFrac * (3 - 2 * turnFrac);
      this.heroBookLeafPivot.rotation.z = THREE.MathUtils.lerp(0.03, Math.PI - 0.03, su);
    };

    // Accidental magical micro-gust flutter mid-hold (~24.9s and ~28.1s) so pages feel haunted & alive!
    const accidentalGust1 = Math.exp(-Math.pow((t - 24.92) / 0.22, 2)) * 0.18;
    const accidentalGust2 = Math.exp(-Math.pow((t - 28.12) / 0.22, 2)) * 0.16;

    if (t < 22.8) {
      const preLift = smoothstep(21.4, 22.8, t) * 0.08 + Math.max(0, Math.sin(t * 3.1)) * 0.04 * heroActive;
      setHeroSpread(this.heroSpreadTexIdleL, this.heroSpreadTexIdleR, this.heroSpreadTexIdleR, this.heroSpreadTex1L, preLift, preLift > 0.01);
    } else if (t < 23.6) {
      setHeroSpread(
        this.heroSpreadTexIdleL,
        this.heroSpreadTex1R,
        this.heroSpreadTexIdleR,
        this.heroSpreadTex1L,
        clamp01((t - 22.8) / 0.8),
        true,
      );
    } else if (t < 26.38) {
      // Hold archaic Scales/Eclipse spread across 0:24.06-0:26.38 with subtle phantom wind lift
      setHeroSpread(this.heroSpreadTex1L, this.heroSpreadTex1R, this.heroSpreadTex1R, this.heroSpreadTex2L, accidentalGust1, accidentalGust1 > 0.015);
    } else if (t < 27.10) {
      // Flip cleanly right at 0:26.46 transition
      setHeroSpread(
        this.heroSpreadTex1L,
        this.heroSpreadTex2R,
        this.heroSpreadTex1R,
        this.heroSpreadTex2L,
        clamp01((t - 26.38) / 0.72),
        true,
      );
    } else if (t < 29.4) {
      // Hold archaic Wheel/Pinnacle spread across 0:27.10-0:29.40 with subtle phantom wind lift
      setHeroSpread(this.heroSpreadTex2L, this.heroSpreadTex2R, this.heroSpreadTex2R, this.heroSpreadTexIdleL, accidentalGust2, accidentalGust2 > 0.015);
    } else if (t < 30.2) {
      setHeroSpread(
        this.heroSpreadTex2L,
        this.heroSpreadTexIdleR,
        this.heroSpreadTex2R,
        this.heroSpreadTexIdleL,
        clamp01((t - 29.4) / 0.8),
        true,
      );
    } else {
      setHeroSpread(this.heroSpreadTexIdleL, this.heroSpreadTexIdleR, this.heroSpreadTexIdleR, this.heroSpreadTexIdleL, 0, false);
    }

    // Outside thunderstorm cycle: forked lightning double-strikes + wind-blown exterior rain + synced cool room bounce
    const stormPeriod = 8.4;
    const stormPhase = ((t % stormPeriod) + stormPeriod) % stormPeriod;
    const strike1 = Math.exp(-Math.pow((stormPhase - 1.35) / 0.11, 2));
    const strike2 = Math.exp(-Math.pow((stormPhase - 1.62) / 0.16, 2)) * 0.85;
    const strike3 = Math.exp(-Math.pow((stormPhase - 5.85) / 0.14, 2)) * (0.45 + song.climaxFactor * 0.45);
    const lightningFlash = song.isSilence ? 0 : Math.min(0.95, strike1 + strike2 + strike3);

    this.stormFlashMat.opacity = lightningFlash * 0.92;
    this.stormBoltMesh.scale.x = Math.floor(t / stormPeriod) % 2 === 0 ? 1 : -1;
    const skyBright = 0.72 + lightningFlash * 1.15;
    this.stormBackdropMat.color.setRGB(skyBright * 0.72, skyBright * 0.84, skyBright * 1.05);
    this.stormBounceLight.intensity = lightningFlash * 3.6;

    // Continuous diagonal storm rain falling outside window glass
    this._stormQuat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.24);
    for (let r = 0; r < this.stormRainData.length; r++) {
      const rd = this.stormRainData[r];
      const travel = (((t * rd.speed + rd.phase) % 1.8) + 1.8) % 1.8;
      const ry = 0.9 - travel;
      const rx = rd.x + travel * 0.22 - 0.18;
      this._stormPos.set(rx, ry, rd.z);
      this._stormScale.set(1, rd.len, 1);
      this._stormMat.compose(this._stormPos, this._stormQuat, this._stormScale);
      this.stormRainMesh.setMatrixAt(r, this._stormMat);
    }
    this.stormRainMesh.instanceMatrix.needsUpdate = true;

    // Spooky horror-dark yet ALWAYS readable: bedside lamp flicker + cold storm lightning through blinds + warm ajar door
    const stormDip = 1 - lightningFlash * 0.28;
    const lampFlicker = song.isSilence
      ? 1
      : (1 - song.climaxFactor * (0.34 + Math.max(0, Math.sin(t * 19)) * 0.28)) * stormDip;
    const lightLevel = song.isSilence
      ? 0.92
      : clamp01(1 - song.firstLiftFactor * 0.18 - song.peakWindowFactor * 0.36 - song.surgeFactor * 0.22);

    this.lampLight.intensity = 2.05 * lightLevel * lampFlicker;
    this.lampShadeMat.emissiveIntensity = 1.15 * lightLevel * lampFlicker;
    this.hallwayLight.intensity = 3.5 + (1 - lightLevel) * 1.2;
    this.keyLight.intensity = 1.32 + (1 - lightLevel) * 0.48 + lightningFlash * 1.05;
    this.moonLight.intensity = 1.65 + (1 - lightLevel) * 0.72 + lightningFlash * 0.62;
    this.fillLight.intensity = 0.44 + (1 - lightLevel) * 0.16 + lightningFlash * 0.22;
    this.roomFillLight.intensity = 0.68 * (0.85 + 0.15 * lightLevel) + lightningFlash * 0.35;
    this.hemiLight.intensity = 0.52 * (0.85 + 0.15 * lightLevel) + lightningFlash * 0.22;

    for (let i = 0; i < this.moonRays.length; i++) {
      this.moonRays[i].opacity = 0.075 + (1 - lightLevel) * 0.045 + lightningFlash * 0.11;
    }

    if (!song.isSilence) {
      this.dustMesh.rotation.y = t * 0.025;
      this.dustMesh.position.y = Math.sin(t * 0.5) * 0.05;
    }

    const mm = this.driveCamera(t, liftHeight, cameraMode, song);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._levLook),
      aperture: 0.045,
      exposure: 1.04 + lightLevel * 0.06,
    };
  }

  private _levLook = new THREE.Vector3(0, 0.92, -0.35);

  private driveCamera(
    t: number,
    lift: number,
    mode: CameraMode,
    _song: SongState,
  ): number {
    const keys = mode === 'one-take' ? LEV_ONE_TAKE_KEYS : LEV_KEYS;
    let i = 0;
    for (let k = 0; k < keys.length - 1; k++) {
      if (t >= keys[k].t && t <= keys[k + 1].t) {
        i = k;
        break;
      }
      if (t > keys[k + 1].t) i = k + 1;
    }

    const k0 = keys[Math.max(0, i - 1)];
    const k1 = keys[i];
    const k2 = keys[Math.min(keys.length - 1, i + 1)];
    const k3 = keys[Math.min(keys.length - 1, i + 2)];

    const span = Math.max(0.001, k2.t - k1.t);
    const rawU = clamp01((t - k1.t) / span);
    // Smooth Catmull-Rom spline with C1 velocity continuity across segments (never abruptly jerks!)
    const u = rawU;
    const u2 = u * u;
    const u3 = u2 * u;
    const catmull = (p0: number, p1: number, p2: number, p3: number) =>
      0.5 *
      (2 * p1 +
        (-p0 + p2) * u +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * u3);

    const cx = THREE.MathUtils.clamp(catmull(k0.pos[0], k1.pos[0], k2.pos[0], k3.pos[0]), -2.88, 2.88);
    const cy = THREE.MathUtils.clamp(catmull(k0.pos[1], k1.pos[1], k2.pos[1], k3.pos[1]), 0.65, 2.98);
    const cz = THREE.MathUtils.clamp(catmull(k0.pos[2], k1.pos[2], k2.pos[2], k3.pos[2]), -1.95, 3.35);

    const smoothU = u * u * u * (u * (u * 6 - 15) + 10);
    const follow = THREE.MathUtils.lerp(k1.follow ?? 0.45, k2.follow ?? 0.45, smoothU);
    const lx = catmull(k0.look[0], k1.look[0], k2.look[0], k3.look[0]);
    const ly = catmull(k0.look[1], k1.look[1], k2.look[1], k3.look[1]) + lift * follow;
    const lz = catmull(k0.look[2], k1.look[2], k2.look[2], k3.look[2]);

    this.camera.position.set(cx, cy, cz);
    this._levLook.set(lx, ly, lz);

    const rollDeg = catmull(k0.rollDeg, k1.rollDeg, k2.rollDeg, k3.rollDeg);
    applyCraneCameraOrientation(this.camera, this._levLook, rollDeg);

    return THREE.MathUtils.clamp(catmull(k1.mm, k1.mm, k2.mm, k2.mm), 18, 42);
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.animatedBooks = [];
  }
}
