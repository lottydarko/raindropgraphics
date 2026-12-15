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
  // First smooth Inception horizon-shift arc around foot of bed (rolls 0 -> 90 -> 180)
  { t: 19.0,  pos: [1.55, 1.62, 2.35],  look: [0.0, 1.02, -0.35],  mm: 23, rollDeg: 58,   follow: 0.48 },
  { t: 28.0,  pos: [-1.45, 1.72, 2.32], look: [0.0, 1.06, -0.35],  mm: 23, rollDeg: 180,  follow: 0.52 },
  // Rising inverted -> upright sweep straight to Direct Over-The-Top ceiling view
  { t: 37.5,  pos: [-1.85, 2.58, 0.55], look: [0.0, 0.88, -0.35],  mm: 21, rollDeg: 95,   follow: 0.38 },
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
  { t: 14.0,  pos: [2.48, 1.52, -0.35], look: [0.0, 0.96, -0.35],  mm: 22, rollDeg: 24,   follow: 0.45 },
  { t: 28.0,  pos: [0.25, 2.86, -0.35], look: [0.0, 0.65, -0.35],  mm: 20, rollDeg: 120,  follow: 0.18 },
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
  private maxAniso = 1;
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

    const sideWallGeo = new THREE.PlaneGeometry(roomD, wallH);
    const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-halfW, wallH / 2, centerZ);
    leftWall.receiveShadow = true;
    this.bedroomGroup.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(halfW, wallH / 2, centerZ);
    rightWall.receiveShadow = true;
    this.bedroomGroup.add(rightWall);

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
    const nightTex = makeCanvasTexture(256, 256, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#6a93cf');
      g.addColorStop(0.55, '#a1c6fa');
      g.addColorStop(1, '#445e8c');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      // Distant tree branch silhouettes outside window
      c.strokeStyle = 'rgba(14,20,34,0.65)';
      c.lineWidth = 6;
      c.beginPath(); c.moveTo(0, h); c.quadraticCurveTo(80, 140, 190, 50); c.stroke();
      c.lineWidth = 3;
      c.beginPath(); c.moveTo(110, 120); c.lineTo(155, 25); c.stroke();
      c.beginPath(); c.moveTo(85, 140); c.lineTo(42, 70); c.stroke();
    });
    D.push(nightTex);
    const winPaneMat = new THREE.MeshBasicMaterial({ map: nightTex });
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

    // Horizontal Venetian blinds slats casting cold light bands
    const slatGeo = new THREE.BoxGeometry(1.42, 0.008, 0.042);
    for (let i = 0; i < 16; i++) {
      const slat = new THREE.Mesh(slatGeo, blindsMat);
      slat.position.set(0, 0.78 - i * 0.098, 0.05);
      slat.rotation.x = 0.42;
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

    // ---- Curated Framed Wall Pictures Gallery (back, left, right & front walls)
    const posterTex1 = makeCanvasTexture(192, 256, (c, w, h) => {
      c.fillStyle = '#252b38'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#d3c8b8'; c.fillRect(18, 18, w - 36, h - 36);
      c.fillStyle = '#2e384b'; c.fillRect(28, 28, w - 56, h - 56);
      c.fillStyle = '#a8b7d0';
      c.beginPath(); c.arc(w / 2, h * 0.42, 42, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#181e28';
      c.beginPath(); c.arc(w / 2 + 16, h * 0.42 - 6, 36, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#9aa8be';
      c.fillRect(46, h * 0.7, w - 92, 8);
      c.fillRect(58, h * 0.76, w - 116, 4);
    });
    const posterTex2 = makeCanvasTexture(256, 192, (c, w, h) => {
      c.fillStyle = '#2b2832'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#c8bca9'; c.fillRect(14, 14, w - 28, h - 28);
      c.fillStyle = '#40485c'; c.fillRect(22, 22, w - 44, h - 44);
      c.fillStyle = '#1b202b';
      c.beginPath(); c.moveTo(22, h - 22); c.lineTo(96, 62); c.lineTo(154, 112); c.lineTo(202, 74); c.lineTo(w - 22, h - 22); c.fill();
      c.fillStyle = 'rgba(220, 230, 248, 0.35)';
      c.beginPath(); c.arc(185, 52, 18, 0, Math.PI * 2); c.fill();
    });
    const posterTex3 = makeCanvasTexture(192, 256, (c, w, h) => {
      c.fillStyle = '#1e242c'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#d4cab9'; c.fillRect(16, 16, w - 32, h - 32);
      c.fillStyle = '#272f38'; c.fillRect(26, 26, w - 52, h - 52);
      c.strokeStyle = '#9db2c9'; c.lineWidth = 3;
      for (let r = 18; r <= 60; r += 14) {
        c.beginPath(); c.arc(w / 2, h * 0.45, r, 0, Math.PI * 2); c.stroke();
      }
      c.strokeStyle = '#d9b578'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(w / 2, 38); c.lineTo(w / 2, h - 46); c.stroke();
      c.beginPath(); c.moveTo(36, h * 0.45); c.lineTo(w - 36, h * 0.45); c.stroke();
    });
    const posterTex4 = makeCanvasTexture(192, 192, (c, w, h) => {
      c.fillStyle = '#2a2427'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#ccbda8'; c.fillRect(14, 14, w - 28, h - 28);
      c.fillStyle = '#3b2e33'; c.fillRect(22, 22, w - 44, h - 44);
      c.fillStyle = '#c88c6b';
      c.beginPath(); c.ellipse(w / 2, h * 0.48, 34, 52, 0.18, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#1f191b';
      c.beginPath(); c.ellipse(w / 2, h * 0.48, 22, 34, 0.18, 0, Math.PI * 2); c.fill();
    });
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

    // ---- Animated Books Flipping Open & Turning Pages
    const pageTextTex = makeCanvasTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#ece3d0';
      c.fillRect(0, 0, w, h);
      c.fillStyle = 'rgba(42, 34, 28, 0.55)';
      for (let y = 26; y < h - 22; y += 11) {
        const lineW = w - 48 - ((y * 17) % 36);
        c.fillRect(24, y, lineW, 3);
      }
      c.strokeStyle = 'rgba(130, 108, 86, 0.25)';
      c.lineWidth = 2;
      c.strokeRect(14, 14, w - 28, h - 28);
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
      floorGeo, backWallGeo, sideWallGeo, baseBackGeo, baseSideGeo, rugGeo,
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

    // Animate books smoothly flipping open and turning pages continuously
    const bookOpenAmt = song.isSilence
      ? 0.92
      : clamp01(smoothstep(1.5, 9.5, t) * 0.88 + song.firstLiftFactor * 0.12) * settleMask;
    for (let bi = 0; bi < this.animatedBooks.length; bi++) {
      const bk = this.animatedBooks[bi];
      const hover = song.isSilence
        ? 0.18 * bk.floatGain
        : (smoothstep(4.0, 26.0, t) * 0.35 + liftHeight * 0.42) * bk.floatGain * settleMask;
      const swayX = song.isSilence ? 0 : Math.sin(t * 0.48 + bk.phase) * 0.045 * (0.4 + furnLift);
      const swayZ = song.isSilence ? 0 : Math.cos(t * 0.37 + bk.phase) * 0.045 * (0.4 + furnLift);
      bk.root.position.set(bk.basePos.x + swayX, bk.basePos.y + hover, bk.basePos.z + swayZ);
      bk.root.rotation.set(
        bk.baseRot[0] + (song.isSilence ? 0 : Math.sin(t * 0.42 + bk.phase) * 0.08 * hover),
        bk.baseRot[1] + (song.isSilence ? 0 : Math.sin(t * 0.25 + bk.phase) * 0.18 * (bi > 0 ? 1 : 0.2)),
        bk.baseRot[2] + (song.isSilence ? 0 : Math.cos(t * 0.36 + bk.phase) * 0.08 * hover),
      );

      // Left & right covers hinge flat/wide open (-1.42 rad / +1.42 rad) from closed (+1.48 / -1.48 folded up)
      const hingeAngle = THREE.MathUtils.lerp(1.48, -0.08, bookOpenAmt);
      bk.leftPivot.rotation.z = -hingeAngle;
      bk.rightPivot.rotation.z = hingeAngle;

      // Pages turn in smooth staggered waves from right side (0) across to left side (PI)
      for (let pi = 0; pi < bk.pages.length; pi++) {
        const pg = bk.pages[pi];
        const cycle = song.isSilence ? (pi * 0.22) % 1 : (t * pg.speed + pg.phase) % 1;
        const turnU = cycle < 0.72 ? clamp01(cycle / 0.72) : 1.0;
        const smoothU = turnU * turnU * (3 - 2 * turnU);
        const angle = THREE.MathUtils.lerp(0.08, Math.PI - 0.08, smoothU) * bookOpenAmt;
        pg.pivot.rotation.z = angle;
      }
    }

    // Spooky horror-dark yet ALWAYS readable: bedside lamp flicker + cold moonlight through blinds + warm ajar door
    const lampFlicker = song.isSilence
      ? 1
      : 1 - song.climaxFactor * (0.34 + Math.max(0, Math.sin(t * 19)) * 0.28);
    const lightLevel = song.isSilence
      ? 0.92
      : clamp01(1 - song.firstLiftFactor * 0.18 - song.peakWindowFactor * 0.36 - song.surgeFactor * 0.22);

    this.lampLight.intensity = 2.05 * lightLevel * lampFlicker;
    this.lampShadeMat.emissiveIntensity = 1.15 * lightLevel * lampFlicker;
    this.hallwayLight.intensity = 3.5 + (1 - lightLevel) * 1.2;
    this.keyLight.intensity = 1.32 + (1 - lightLevel) * 0.48;
    this.moonLight.intensity = 1.65 + (1 - lightLevel) * 0.72;
    this.fillLight.intensity = 0.44 + (1 - lightLevel) * 0.16;
    this.roomFillLight.intensity = 0.68 * (0.85 + 0.15 * lightLevel);
    this.hemiLight.intensity = 0.52 * (0.85 + 0.15 * lightLevel);

    for (let i = 0; i < this.moonRays.length; i++) {
      this.moonRays[i].opacity = 0.075 + (1 - lightLevel) * 0.045;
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
