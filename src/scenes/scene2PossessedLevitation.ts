import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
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
 * art/posters, nightstand + glowing lamp, real bed directly under him
 * with rumpled sheets & blanket falling off the edge, pillow) plus the
 * clear air gap beneath his arched body as he rises.
 */
interface LevShot {
  t0: number;
  t1: number;
  angA: number; // degrees off +X side profile (+ = feet side, - = head side)
  angB: number;
  radA: number;
  radB: number;
  hA: number;
  hB: number;
  mmA: number;
  mmB: number;
  lookY: number;
  lookZ?: number;
  follow?: number;
}

// Bedroom bounds keep every camera comfortably inside the walls
// (room x in [-3.4, 3.4], z in [-2.45, 3.75], ceiling y = 3.25).
const LEV_SHOTS: LevShot[] = [
  // Opening 3/4 wide reveal: whole bedroom, window blinds, ajar glowing door, nightstand, rug & bed
  { t0: 0,    t1: 7.5,  angA: 42,  angB: 16,  radA: 3.15, radB: 2.95, hA: 1.92, hB: 1.72, mmA: 21, mmB: 22, lookY: 0.72, follow: 0.26 },
  { t0: 7.5,  t1: 16,   angA: 16,  angB: -28, radA: 2.95, radB: 2.85, hA: 1.72, hB: 1.82, mmA: 22, mmB: 23, lookY: 0.74, follow: 0.26 },
  // Medium-wide 3/4 passes showing bed directly beneath + moonlight blinds & glowing doorway
  { t0: 16,   t1: 26,   angA: -36, angB: -14, radA: 2.85, radB: 2.75, hA: 1.82, hB: 1.66, mmA: 22, mmB: 24, lookY: 0.74, follow: 0.28 },
  { t0: 26,   t1: 38,   angA: 38,  angB: 12,  radA: 3.05, radB: 2.88, hA: 1.64, hB: 1.74, mmA: 21, mmB: 23, lookY: 0.74, follow: 0.28 },
  // First lift (43.6s): full 3/4 side silhouette + air gap + rumpled bedsheets & headboard
  { t0: 38,   t1: 52,   angA: 18,  angB: 44,  radA: 2.95, radB: 2.85, hA: 1.68, hB: 1.86, mmA: 21, mmB: 23, lookY: 0.76, follow: 0.28 },
  { t0: 52,   t1: 64,   angA: -24, angB: -46, radA: 2.85, radB: 2.95, hA: 1.88, hB: 1.72, mmA: 22, mmB: 23, lookY: 0.78, follow: 0.28 },
  { t0: 64,   t1: 72.7, angA: 26,  angB: -16, radA: 3.0,  radB: 3.05, hA: 1.62, hB: 1.74, mmA: 21, mmB: 21, lookY: 0.78, follow: 0.28 },
  // 1:18 climax: crisp wide 3/4 profile showing high arch, full body, bed directly below & moonlit bedroom
  { t0: 72.7, t1: 84,   angA: 34,  angB: -18, radA: 3.15, radB: 3.05, hA: 1.76, hB: 1.98, mmA: 20, mmB: 22, lookY: 0.82, follow: 0.28 },
  { t0: 84,   t1: 98,   angA: -44, angB: -16, radA: 2.95, radB: 2.85, hA: 2.24, hB: 1.88, mmA: 21, mmB: 23, lookY: 0.78, follow: 0.28 },
  // High angle crane-like pass looking down across floating body onto bed, rug & floor
  { t0: 98,   t1: 112,  angA: -14, angB: 40,  radA: 2.85, radB: 3.05, hA: 2.42, hB: 1.86, mmA: 21, mmB: 22, lookY: 0.72, follow: 0.26 },
  { t0: 112,  t1: 126,  angA: 36,  angB: 8,   radA: 3.0,  radB: 2.88, hA: 1.68, hB: 1.78, mmA: 21, mmB: 23, lookY: 0.74, follow: 0.28 },
  // Valley: eerie suspended hover lit by blinds & hallway spill with bed framed below
  { t0: 126,  t1: 142,  angA: 12,  angB: 42,  radA: 2.9,  radB: 2.85, hA: 1.68, hB: 1.86, mmA: 22, mmB: 23, lookY: 0.74, follow: 0.28 },
  { t0: 142,  t1: 156,  angA: -42, angB: -18, radA: 2.8,  radB: 2.75, hA: 1.94, hB: 1.78, mmA: 22, mmB: 23, lookY: 0.74, follow: 0.28 },
  { t0: 156,  t1: 174,  angA: 32,  angB: -22, radA: 2.98, radB: 2.88, hA: 1.72, hB: 1.88, mmA: 21, mmB: 22, lookY: 0.74, follow: 0.28 },
  { t0: 174,  t1: 188,  angA: -34, angB: 22,  radA: 3.0,  radB: 2.9,  hA: 1.96, hB: 1.68, mmA: 21, mmB: 22, lookY: 0.76, follow: 0.28 },
  // Late surge
  { t0: 188,  t1: 204,  angA: 30,  angB: -20, radA: 3.05, radB: 2.95, hA: 1.68, hB: 1.9,  mmA: 21, mmB: 22, lookY: 0.8,  follow: 0.28 },
  { t0: 204,  t1: 215,  angA: -28, angB: 16,  radA: 2.9,  radB: 2.95, hA: 1.92, hB: 1.74, mmA: 21, mmB: 22, lookY: 0.74, follow: 0.26 },
  // Settle/end: whole bedroom + bed + returned body clearly readable
  { t0: 215,  t1: 228,  angA: 16,  angB: 38,  radA: 3.0,  radB: 3.12, hA: 1.76, hB: 1.88, mmA: 21, mmB: 21, lookY: 0.7,  follow: 0.24 },
];

const LEV_ONE_TAKE: { t: number; ang: number; rad: number; h: number; mm: number; lookY: number; follow: number }[] = [
  { t: 0,    ang: 42,  rad: 3.15, h: 1.92, mm: 21, lookY: 0.72, follow: 0.26 },
  { t: 7.5,  ang: 16,  rad: 2.95, h: 1.72, mm: 22, lookY: 0.74, follow: 0.26 },
  { t: 22,   ang: -32, rad: 2.85, h: 1.82, mm: 23, lookY: 0.74, follow: 0.28 },
  { t: 36,   ang: 24,  rad: 2.95, h: 1.68, mm: 22, lookY: 0.74, follow: 0.28 },
  { t: 48,   ang: 40,  rad: 2.88, h: 1.82, mm: 22, lookY: 0.76, follow: 0.28 },
  { t: 62,   ang: -34, rad: 2.9,  h: 1.84, mm: 22, lookY: 0.78, follow: 0.28 },
  { t: 78,   ang: 26,  rad: 3.08, h: 1.8,  mm: 20, lookY: 0.82, follow: 0.28 },
  { t: 94,   ang: -38, rad: 2.88, h: 2.12, mm: 21, lookY: 0.78, follow: 0.28 },
  { t: 112,  ang: 32,  rad: 2.98, h: 1.78, mm: 21, lookY: 0.74, follow: 0.28 },
  { t: 140,  ang: -28, rad: 2.85, h: 1.86, mm: 22, lookY: 0.74, follow: 0.28 },
  { t: 168,  ang: 30,  rad: 2.95, h: 1.74, mm: 21, lookY: 0.74, follow: 0.28 },
  { t: 195,  ang: -18, rad: 3.0,  h: 1.84, mm: 21, lookY: 0.8,  follow: 0.28 },
  { t: 215,  ang: 18,  rad: 2.98, h: 1.8,  mm: 21, lookY: 0.74, follow: 0.26 },
  { t: 228,  ang: 38,  rad: 3.12, h: 1.88, mm: 21, lookY: 0.7,  follow: 0.24 },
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

    scene.background = new THREE.Color(0x232d3f);
    scene.fog = new THREE.FogExp2(0x232d3f, 0.006);

    const woodTex = createDarkWoodPlankTextures(this.maxAniso, 5, 5);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(woodTex.map, woodTex.bumpMap, shadowTex);

    // Readable nocturnal bedroom illumination: cold silver-blue moonlight + warm bedside lamp + amber hallway crack
    this.hemiLight = new THREE.HemisphereLight(0xcce0ff, 0x74604f, 1.95);
    scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xe6f1ff, 1.9);
    this.keyLight.position.set(-2.6, 2.95, -0.35); // cold key from left window blinds
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.left = -4;
    this.keyLight.shadow.camera.right = 4;
    this.keyLight.shadow.camera.top = 4;
    this.keyLight.shadow.camera.bottom = -4;
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    // Raking moonlight across the mattress, air gap & right-facing side profile
    this.moonLight = new THREE.DirectionalLight(0xbcd6ff, 2.05);
    this.moonLight.position.set(2.2, 2.9, 1.2);
    scene.add(this.moonLight);

    this.fillLight = new THREE.DirectionalLight(0xd9e4f8, 1.4);
    this.fillLight.position.set(1.5, 2.2, 2.8);
    scene.add(this.fillLight);

    this.roomFillLight = new THREE.PointLight(0x90abdb, 2.4, 15, 1.1);
    this.roomFillLight.position.set(0.9, 2.55, 0.55);
    scene.add(this.roomFillLight);

    this.lampLight = new THREE.PointLight(0xffd294, 3.3, 10.0, 1.35);
    this.lampLight.position.set(-1.22, 1.12, -0.94);
    scene.add(this.lampLight);

    // Warm hallway spill from cracked bedroom door on back-left wall (-1.95), visible in side-profile shots
    this.hallwayLight = new THREE.SpotLight(0xffc37d, 4.8, 10.5, 0.85, 0.65, 1.15);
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
      opacity: 0.48,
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

    // Plaster bedroom wall texture (readable slate plaster with subtle grain & wainscot band)
    const wallTex = makeCanvasTexture(
      512,
      512,
      (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#7888a3');
        g.addColorStop(0.68, '#62708a');
        g.addColorStop(1, '#4b566b');
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        // Subtle wainscot shadow band along lower wall
        c.fillStyle = 'rgba(26, 32, 44, 0.22)';
        c.fillRect(0, h * 0.72, w, h * 0.28);
        c.fillStyle = 'rgba(210, 222, 244, 0.14)';
        c.fillRect(0, h * 0.715, w, 4);
        for (let i = 0; i < 3600; i++) {
          c.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.035)';
          c.fillRect((i * 137) % w, (i * 251) % h, 2, 2);
        }
      },
      this.maxAniso,
      true,
    );
    wallTex.repeat.set(3, 1);
    D.push(wallTex);

    // Readable warm aged oak/walnut wood plank texture (avoids crushed 0.003 linear black)
    const warmWoodMap = makeCanvasTexture(
      512,
      512,
      (c, w, h) => {
        c.fillStyle = '#6c4f3a';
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
          const base = 92 + Math.floor(rand() * 26);
          c.fillStyle = `rgb(${base + 24}, ${Math.floor(base * 0.84)}, ${Math.floor(base * 0.62)})`;
          c.fillRect(x0, 0, pw, h);
          for (let y = 0; y < h; y += 2) {
            const grain = Math.sin(y * 0.08 + p * 2.1) * 10 + (rand() - 0.5) * 8;
            const gLum = Math.max(58, Math.min(148, Math.floor(base + grain)));
            c.fillStyle = `rgba(${gLum + 22}, ${Math.floor(gLum * 0.82)}, ${Math.floor(gLum * 0.6)}, 0.45)`;
            c.fillRect(x0 + 1, y, pw - 2, 2);
          }
          c.fillStyle = '#332216';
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
      roughness: 0.86,
      metalness: 0.02,
    });
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0x59647a,
      roughness: 0.9,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xc8aa8c,
      map: warmWoodMap,
      roughness: 0.62,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xc8a484,
      map: warmWoodMap,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.014,
      roughness: 0.55,
      metalness: 0.04,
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

    // Mattress & rumpled bedding textures (high readability against wood/rug)
    const mattressTex = makeCanvasTexture(256, 256, (c, w, h) => {
      c.fillStyle = '#dce2ec';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(92,102,122,0.36)';
      c.lineWidth = 2;
      for (let i = 0; i < w; i += 32) {
        c.beginPath(); c.moveTo(i, 0); c.lineTo(w, h - i); c.stroke();
        c.beginPath(); c.moveTo(0, i); c.lineTo(w - i, h); c.stroke();
      }
    });
    D.push(mattressTex);

    const mattressMat = new THREE.MeshStandardMaterial({
      color: 0xe6ebf2,
      map: mattressTex,
      roughness: 0.82,
    });
    const sheetMat = new THREE.MeshStandardMaterial({
      color: 0xc2cde0,
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
    const blanketMat = new THREE.MeshStandardMaterial({
      color: 0x526585,
      roughness: 0.88,
      side: THREE.DoubleSide,
    });
    const pillowMat = new THREE.MeshStandardMaterial({
      color: 0xe2e7f0,
      roughness: 0.8,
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

    // ---- Framed Wall Art / Posters on back & left walls
    const posterTex1 = makeCanvasTexture(192, 256, (c, w, h) => {
      c.fillStyle = '#313847'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#b4c0d4'; c.lineWidth = 5; c.strokeRect(14, 14, w - 28, h - 28);
      c.fillStyle = '#8b9cb8';
      c.beginPath(); c.arc(w / 2, h * 0.44, 48, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#1f2530';
      c.fillRect(36, h * 0.68, w - 72, 18);
    });
    const posterTex2 = makeCanvasTexture(256, 192, (c, w, h) => {
      c.fillStyle = '#38343d'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#858fa1'; c.fillRect(18, 18, w - 36, h - 36);
      c.fillStyle = '#252933';
      c.beginPath(); c.moveTo(28, h - 26); c.lineTo(108, 66); c.lineTo(174, 118); c.lineTo(228, h - 26); c.fill();
    });
    D.push(posterTex1, posterTex2);

    const glassArtMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.14,
      clearcoat: 1.0,
    });
    D.push(glassArtMat);

    const frameOuterGeo = new THREE.BoxGeometry(0.76, 0.96, 0.035);
    const artPlaneGeo = new THREE.PlaneGeometry(0.66, 0.86);
    const pMat1 = new THREE.MeshStandardMaterial({ map: posterTex1, roughness: 0.72 });
    const poster1 = new THREE.Group();
    poster1.position.set(-0.72, 1.86, backZ + 0.03);
    const pf1 = new THREE.Mesh(frameOuterGeo, trimMat);
    const pa1 = new THREE.Mesh(artPlaneGeo, pMat1);
    pa1.position.z = 0.02;
    const pg1 = new THREE.Mesh(artPlaneGeo, glassArtMat);
    pg1.position.z = 0.024;
    poster1.add(pf1, pa1, pg1);
    this.bedroomGroup.add(poster1);

    const frameOuterGeo2 = new THREE.BoxGeometry(0.92, 0.7, 0.035);
    const artPlaneGeo2 = new THREE.PlaneGeometry(0.82, 0.6);
    const pMat2 = new THREE.MeshStandardMaterial({ map: posterTex2, roughness: 0.72 });
    const poster2 = new THREE.Group();
    poster2.position.set(-halfW + 0.03, 1.84, -1.72);
    poster2.rotation.y = Math.PI / 2;
    const pf2 = new THREE.Mesh(frameOuterGeo2, trimMat);
    const pa2 = new THREE.Mesh(artPlaneGeo2, pMat2);
    pa2.position.z = 0.02;
    const pg2 = new THREE.Mesh(artPlaneGeo2, glassArtMat);
    pg2.position.z = 0.024;
    poster2.add(pf2, pa2, pg2);
    this.bedroomGroup.add(poster2);

    const poster3 = new THREE.Group();
    poster3.position.set(1.55, 1.86, backZ + 0.03);
    const pf3 = new THREE.Mesh(frameOuterGeo2, trimMat);
    const pa3 = new THREE.Mesh(artPlaneGeo2, pMat1);
    pa3.position.z = 0.02;
    const pg3 = new THREE.Mesh(artPlaneGeo2, glassArtMat);
    pg3.position.z = 0.024;
    poster3.add(pf3, pa3, pg3);
    this.bedroomGroup.add(poster3);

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

    // Orbiting nightstand props during climax
    const bookGeo = new THREE.BoxGeometry(0.18, 0.036, 0.24);
    const bookMat = new THREE.MeshStandardMaterial({ color: 0x7a5143, roughness: 0.72 });
    const mugGeo = new THREE.CylinderGeometry(0.044, 0.038, 0.1, 14);
    const mugMat = new THREE.MeshStandardMaterial({ color: 0xd0d8e6, roughness: 0.35 });
    const book = new THREE.Mesh(bookGeo, bookMat);
    book.position.set(-1.2, 0.66, -0.86);
    book.castShadow = true;
    this.bedroomGroup.add(book);
    const mug = new THREE.Mesh(mugGeo, mugMat);
    mug.position.set(-1.06, 0.69, -1.04);
    mug.castShadow = true;
    this.bedroomGroup.add(mug);
    this.orbitProps = [
      { mesh: book, basePos: book.position.clone(), radius: 0.24, phase: 0.4 },
      { mesh: mug, basePos: mug.position.clone(), radius: 0.2, phase: 2.1 },
    ];

    D.push(
      wallMat, ceilingMat, trimMat, darkWoodMat, rugMat, mattressMat,
      sheetMat, blanketMat, pillowMat, brassMat, blindsMat, winPaneMat,
      hallMat, pMat1, pMat2, cordMat, bedShadowMat, this.lampShadeMat,
      bookMat, mugMat,
      floorGeo, backWallGeo, sideWallGeo, baseBackGeo, baseSideGeo, rugGeo,
      winPaneGeo, wSideGeo, wTopGeo, wSillGeo, slatGeo, headRailGeo, rayGeo,
      hallPlaneGeo, jambGeo, headerGeo, doorLeafGeo, knobGeo,
      frameOuterGeo, artPlaneGeo, frameOuterGeo2, artPlaneGeo2,
      frameGeo, legGeo, headBoardGeo, footBoardGeo, postGeo, mattressGeo,
      sheetGeo, blanketTopGeo, drapeEdgeGeo, pillowGeo, cordGeo, bedShadowGeo,
      nsBodyGeo, lampBaseGeo, shadeGeo, seatGeo, backGeo, chairLegGeo, dresserGeo,
      bookGeo, mugGeo,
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

    // Horror-dark yet ALWAYS readable: bedside lamp + cold moonlight through blinds + warm ajar door
    const lampFlicker = song.isSilence
      ? 1
      : 1 - song.climaxFactor * (0.24 + Math.max(0, Math.sin(t * 17)) * 0.2);
    const lightLevel = song.isSilence
      ? 0.98
      : clamp01(1 - song.firstLiftFactor * 0.1 - song.peakWindowFactor * 0.22 - song.surgeFactor * 0.12);

    this.lampLight.intensity = 3.3 * lightLevel * lampFlicker;
    this.lampShadeMat.emissiveIntensity = 1.45 * lightLevel * lampFlicker;
    this.hallwayLight.intensity = 4.8 + (1 - lightLevel) * 1.8;
    this.keyLight.intensity = 1.9 + (1 - lightLevel) * 0.75;
    this.moonLight.intensity = 2.05 + (1 - lightLevel) * 1.1;
    this.fillLight.intensity = 1.4 + (1 - lightLevel) * 0.35;
    this.roomFillLight.intensity = 2.4 * (0.9 + 0.1 * lightLevel);
    this.hemiLight.intensity = 1.95 * (0.92 + 0.08 * lightLevel);

    for (let i = 0; i < this.moonRays.length; i++) {
      this.moonRays[i].opacity = 0.06 + (1 - lightLevel) * 0.045;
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
      exposure: 1.56 + lightLevel * 0.14,
    };
  }

  private _levLook = new THREE.Vector3(0, 0.92, -0.35);

  private driveCamera(
    t: number,
    lift: number,
    mode: CameraMode,
    song: SongState,
  ): number {
    const lerp = THREE.MathUtils.lerp;
    let ang: number, rad: number, h: number, mm: number, lookY: number, lookZ = -0.35, follow: number;
    if (mode === 'one-take') {
      let a = LEV_ONE_TAKE[0], b = LEV_ONE_TAKE[LEV_ONE_TAKE.length - 1];
      for (let i = 0; i < LEV_ONE_TAKE.length - 1; i++) {
        if (t >= LEV_ONE_TAKE[i].t && t <= LEV_ONE_TAKE[i + 1].t) {
          a = LEV_ONE_TAKE[i];
          b = LEV_ONE_TAKE[i + 1];
          break;
        }
      }
      const u = clamp01((t - a.t) / Math.max(0.001, b.t - a.t));
      const e = u * u * (3 - 2 * u);
      ang = lerp(a.ang, b.ang, e);
      rad = lerp(a.rad, b.rad, e);
      h = lerp(a.h, b.h, e);
      mm = lerp(a.mm, b.mm, e);
      lookY = lerp(a.lookY, b.lookY, e);
      follow = lerp(a.follow, b.follow, e);
    } else {
      const s = LEV_SHOTS.find((x) => t >= x.t0 && t < x.t1) ?? LEV_SHOTS[LEV_SHOTS.length - 1];
      const u = clamp01((t - s.t0) / (s.t1 - s.t0));
      const e = u * u * (3 - 2 * u);
      ang = lerp(s.angA, s.angB, e);
      rad = lerp(s.radA, s.radB, e);
      h = lerp(s.hA, s.hB, e);
      mm = lerp(s.mmA, s.mmB, e);
      lookY = s.lookY;
      lookZ = s.lookZ ?? -0.35;
      follow = s.follow ?? 0.3;
    }

    const a = THREE.MathUtils.degToRad(ang);
    this.camera.position.set(Math.cos(a) * rad, h, -0.35 + Math.sin(a) * rad);
    this._levLook.set(0, lookY + lift * follow, lookZ);

    // Strictly keep camera inside room walls (never behind rightWall or ceiling!)
    this.camera.position.x = THREE.MathUtils.clamp(this.camera.position.x, -3.05, 3.05);
    this.camera.position.y = THREE.MathUtils.clamp(this.camera.position.y, 0.85, 2.95);
    this.camera.position.z = THREE.MathUtils.clamp(this.camera.position.z, -2.1, 3.35);

    if (!song.isSilence) {
      this.camera.position.y += Math.sin(t * 0.85) * 0.014 + song.beatPulse * song.climaxFactor * 0.012;
      this.camera.position.x += Math.sin(t * 0.57) * 0.012;
    }
    this.camera.lookAt(this._levLook);
    return mm;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}
