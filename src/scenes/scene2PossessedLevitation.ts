import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { CENTERED_SUPINE_HALF_LEN, ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDarkWoodPlankTextures,
} from '../engine/proceduralTextures';


/**
 * 2. POSSESSED LEVITATION coverage (Lotty, Dec 10: "lets fix the framing of
 * the possession over the bed" + "a little faster rotation on the bed scene
 * so we can see faster what's going on").
 *
 * The bed/body run along Z (head -Z), so the old +Z sequence cameras shot
 * him feet-first and foreshortened. This scene now drives its own camera
 * (cameraOverride, same convention as scene14) from the +X side hemisphere
 * only: angle 0 = pure side profile (full horizontal body, bed and air gap
 * in one read), positive swings toward the feet, negative toward the head.
 * The opening arcs 38deg -> side in 7s so the room/bed/body read is complete
 * almost immediately, and every shot keeps rotating/tracking at that brisker
 * pace -- but it always returns to, and lingers in, the wide/medium side
 * silhouette. Close shots are brief head/torso details, never cropped torsos.
 * lookY is a base height; `follow` is how much of the live lift the frame
 * rises with, so the gap stays in frame instead of the body leaving it.
 */
interface LevShot {
  t0: number; t1: number;
  angA: number; angB: number;   // degrees off pure side (+X), + = feet side
  radA: number; radB: number;   // metres from bed centre (0, -0.35)
  hA: number; hB: number;       // camera height
  mmA: number; mmB: number;
  lookY: number; lookZ?: number; follow?: number;
}
const LEV_SHOTS: LevShot[] = [
  // Fast opening reveal: foot-side three-quarter arcs to pure side in 7s
  { t0: 0,    t1: 7,    angA: 38,  angB: 5,   radA: 3.45, radB: 3.15, hA: 1.7,  hB: 1.34, mmA: 29, mmB: 33, lookY: 0.84 },
  { t0: 7,    t1: 16,   angA: 5,   angB: -19, radA: 3.15, radB: 2.95, hA: 1.34, hB: 1.52, mmA: 33, mmB: 35, lookY: 0.86 },
  // Brief head/torso detail while he is still on the bed
  { t0: 16,   t1: 26,   angA: -30, angB: -13, radA: 2.3, radB: 2.12, hA: 1.42, hB: 1.3, mmA: 39, mmB: 43, lookY: 0.82, lookZ: -0.68, follow: 0.85 },
  { t0: 26,   t1: 38,   angA: 22,  angB: -6,  radA: 3.25, radB: 3.05, hA: 1.22, hB: 1.3,  mmA: 31, mmB: 34, lookY: 0.88, follow: 0.4 },
  // First lift (43.6s) held in the hero side wide
  { t0: 38,   t1: 52,   angA: -8,  angB: 15,  radA: 3.1,  radB: 2.92, hA: 1.18, hB: 1.42, mmA: 32, mmB: 35, lookY: 0.9, follow: 0.5 },
  { t0: 52,   t1: 64,   angA: 26,  angB: -17, radA: 2.78, radB: 2.7,  hA: 1.5,  hB: 1.34, mmA: 36, mmB: 38, lookY: 0.94, follow: 0.55 },
  { t0: 64,   t1: 72.7, angA: -17, angB: 12,  radA: 3.05, radB: 3.12, hA: 1.02, hB: 1.16, mmA: 31, mmB: 32, lookY: 0.96, follow: 0.5 },
  // 1:18 climax: one continuous hero arc, pure side right at the peak
  { t0: 72.7, t1: 84,   angA: 17,  angB: -15, radA: 3.32, radB: 3.14, hA: 1.24, hB: 1.54, mmA: 31, mmB: 33, lookY: 0.96, follow: 0.46 },
  { t0: 84,   t1: 98,   angA: -32, angB: -8,  radA: 2.95, radB: 2.85, hA: 1.92, hB: 1.6,  mmA: 33, mmB: 36, lookY: 0.94, follow: 0.55 },
  // Suspended face/torso detail, then straight back to the silhouette
  { t0: 98,   t1: 110,  angA: -14, angB: -34, radA: 2.28, radB: 2.1,  hA: 1.56, hB: 1.48, mmA: 40, mmB: 44, lookY: 0.84, lookZ: -0.68, follow: 0.9 },
  { t0: 110,  t1: 126,  angA: 20,  angB: -5,  radA: 3.2,  radB: 3.05, hA: 1.26, hB: 1.38, mmA: 31, mmB: 34, lookY: 0.92, follow: 0.5 },
  { t0: 126,  t1: 140,  angA: -6,  angB: 18,  radA: 2.95, radB: 2.85, hA: 1.2,  hB: 1.44, mmA: 34, mmB: 36, lookY: 0.92, follow: 0.5 },
  { t0: 140,  t1: 152,  angA: -32, angB: -14, radA: 2.25, radB: 2.08, hA: 1.62, hB: 1.52, mmA: 40, mmB: 44, lookY: 0.84, lookZ: -0.68, follow: 0.9 },
  { t0: 152,  t1: 170,  angA: 16,  angB: -14, radA: 3.1,  radB: 2.95, hA: 1.3,  hB: 1.5,  mmA: 32, mmB: 35, lookY: 0.92, follow: 0.5 },
  { t0: 170,  t1: 186,  angA: -24, angB: 10,  radA: 3.2,  radB: 3.05, hA: 1.62, hB: 1.24, mmA: 31, mmB: 33, lookY: 0.92, follow: 0.5 },
  // Final surge back in the low hero side
  { t0: 186,  t1: 202,  angA: 14,  angB: -13, radA: 3.12, radB: 2.95, hA: 1.16, hB: 1.46, mmA: 32, mmB: 34, lookY: 0.96, follow: 0.48 },
  { t0: 202,  t1: 214,  angA: -20, angB: 4,   radA: 2.9,  radB: 3.0,  hA: 1.55, hB: 1.36, mmA: 35, mmB: 33, lookY: 0.9, follow: 0.5 },
  // Settle/end: readable wide side, never a fade to black or a cropped torso
  { t0: 214,  t1: 228,  angA: -10, angB: 9,   radA: 3.15, radB: 3.25, hA: 1.32, hB: 1.42, mmA: 32, mmB: 30, lookY: 0.86, follow: 0.4 },
];
// One-take: same side hemisphere, continuous -- fast opening reveal, then
// breathing arcs that keep returning through pure side at every lift.
const LEV_ONE_TAKE: { t: number; ang: number; rad: number; h: number; mm: number; lookY: number; follow: number }[] = [
  { t: 0,    ang: 40,  rad: 3.5,  h: 1.72, mm: 29, lookY: 0.84, follow: 0.4 },
  { t: 7,    ang: 4,   rad: 3.12, h: 1.32, mm: 33, lookY: 0.86, follow: 0.45 },
  { t: 20,   ang: -24, rad: 2.7,  h: 1.5,  mm: 37, lookY: 0.88, follow: 0.5 },
  { t: 34,   ang: 12,  rad: 3.1,  h: 1.22, mm: 32, lookY: 0.9,  follow: 0.5 },
  { t: 47,   ang: -4,  rad: 2.95, h: 1.3,  mm: 34, lookY: 0.92, follow: 0.5 },
  { t: 62,   ang: 22,  rad: 2.8,  h: 1.48, mm: 36, lookY: 0.94, follow: 0.55 },
  { t: 78,   ang: 0,   rad: 3.08, h: 1.3,  mm: 33, lookY: 0.98, follow: 0.48 },
  { t: 92,   ang: -26, rad: 2.75, h: 1.72, mm: 36, lookY: 0.94, follow: 0.55 },
  { t: 112,  ang: 14,  rad: 3.1,  h: 1.3,  mm: 32, lookY: 0.92, follow: 0.5 },
  { t: 140,  ang: -16, rad: 2.85, h: 1.44, mm: 35, lookY: 0.92, follow: 0.5 },
  { t: 168,  ang: 16,  rad: 3.05, h: 1.3,  mm: 33, lookY: 0.92, follow: 0.5 },
  { t: 195,  ang: -2,  rad: 3.0,  h: 1.28, mm: 33, lookY: 0.96, follow: 0.48 },
  { t: 214,  ang: -18, rad: 3.0,  h: 1.48, mm: 33, lookY: 0.88, follow: 0.45 },
  { t: 228,  ang: 8,   rad: 3.25, h: 1.42, mm: 30, lookY: 0.86, follow: 0.4 },
];

export class PossessedLevitationSimulation implements RoomSimulation {
  public readonly id = 2;

  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private man!: ManActor;
  private supineOuter = new THREE.Group();
  private supineWrapper = new THREE.Group();
  private fallbackRoomGroup = new THREE.Group();
  private spzContainer = new THREE.Group();
  private bedGroup!: THREE.Group;
  private nightstandGroup!: THREE.Group;
  private chairGroup!: THREE.Group;
  private orbitProps: { mesh: THREE.Object3D; basePos: THREE.Vector3; radius: number; phase: number }[] = [];
  private sheetCorner!: THREE.Mesh;
  private headphoneCord!: THREE.Mesh;
  private dustMesh!: THREE.Points;
  private manShadow!: THREE.Mesh;
  private manShadowMat!: THREE.MeshBasicMaterial;
  private lampLight!: THREE.PointLight;
  private keyLight!: THREE.DirectionalLight;
  private moonLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private lampShadeMat!: THREE.MeshStandardMaterial;
  private currentAssets!: AssetStore;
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
    this.currentAssets = assets;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x1d232e);
    scene.fog = new THREE.FogExp2(0x1d232e, 0.022);

    const woodTex = createDarkWoodPlankTextures(this.maxAniso, 4, 4);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(woodTex.map, woodTex.bumpMap, shadowTex);

    this.hemiLight = new THREE.HemisphereLight(0xb8c8e2, 0x2c2722, 0.92);
    scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xf3ece0, 1.6);
    this.keyLight.position.set(3.4, 3.6, 0.8);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    // Strong cool moonlight key/rim replacing warm lamp cleanly at 1:18
    this.moonLight = new THREE.DirectionalLight(0xb8d0f4, 1.45);
    this.moonLight.position.set(-2.4, 3.8, -1.8);
    scene.add(this.moonLight);

    this.fillLight = new THREE.DirectionalLight(0xdce6f6, 0.85);
    this.fillLight.position.set(3.2, 1.9, -1.4);
    scene.add(this.fillLight);

    this.lampLight = new THREE.PointLight(0xffdca8, 2.25, 8.5, 1.7);
    this.lampLight.position.set(-1.35, 1.08, -0.55);
    scene.add(this.lampLight);

    // Build detailed dark Gothic Bedroom fallback (no grey boxes, no white slab bed)
    this.buildGothicFallbackRoom(woodTex, shadowTex);
    scene.add(this.fallbackRoomGroup);
    scene.add(this.spzContainer);

    // Centered-pelvis supine wrapper above the bed: head toward -Z pillow, face +Y up, torso centered at (0,0,0)
    this.supineWrapper.rotation.x = -Math.PI / 2;
    this.man = new ManActor(assets, this.maxAniso, { cloneMaterials: true });
    this.man.root.position.set(0, -CENTERED_SUPINE_HALF_LEN, 0);
    this.supineWrapper.add(this.man.root);
    this.supineOuter.add(this.supineWrapper);
    this.supineOuter.position.set(0, 0.72, -0.35);
    scene.add(this.supineOuter);

    // Contact shadow beneath his body on the dark duvet/floor
    const msGeo = new THREE.PlaneGeometry(1.1, 1.85);
    this.manShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.manShadow = new THREE.Mesh(msGeo, this.manShadowMat);
    this.manShadow.rotation.x = -Math.PI / 2;
    this.manShadow.position.set(0, 0.605, -0.35);
    scene.add(this.manShadow);

    // Quiet impossible drift dust in moonlight beam
    const dCount = 120;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 19.3) * 0.5) * 4.5;
      dPos[i * 3 + 1] = 0.25 + ((i * 0.37) % 3.1);
      dPos[i * 3 + 2] = -2.2 + ((i * 0.73) % 4.5);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xc2cad6,
      size: 0.018,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    this.disposables.push(msGeo, this.manShadowMat, dGeo, dMat);

    this.syncRoomSource();

    camera.position.set(0.35, 1.52, 2.25);
    camera.lookAt(0, 0.85, -0.35);
  }

  private buildGothicFallbackRoom(
    woodTex: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture },
    shadowTex: THREE.CanvasTexture,
  ): void {
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x454c5a,
      roughness: 0.86,
      metalness: 0.04,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0x6b5340,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.014,
      roughness: 0.68,
      metalness: 0.06,
    });
    const velvetMat = new THREE.MeshStandardMaterial({
      color: 0x2c3242,
      roughness: 0.94,
    });
    const darkSheetMat = new THREE.MeshStandardMaterial({
      color: 0x434a58,
      roughness: 0.86,
      side: THREE.DoubleSide,
    });
    const pillowMat = new THREE.MeshStandardMaterial({
      color: 0x6d727e,
      roughness: 0.88,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0x8d7648,
      roughness: 0.35,
      metalness: 0.82,
    });

    const floorGeo = new THREE.PlaneGeometry(9, 9);
    const floor = new THREE.Mesh(floorGeo, darkWoodMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.fallbackRoomGroup.add(floor);

    const wallGeo = new THREE.PlaneGeometry(9, 4.8);
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(0, 2.4, -2.55);
    backWall.receiveShadow = true;
    this.fallbackRoomGroup.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(9, 4.8);
    const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-3.3, 2.4, 0.5);
    leftWall.receiveShadow = true;
    this.fallbackRoomGroup.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(3.3, 2.4, 0.5);
    rightWall.receiveShadow = true;
    this.fallbackRoomGroup.add(rightWall);

    // Dark wainscoting panels & molding along walls
    const wainGeo = new THREE.BoxGeometry(8.8, 1.05, 0.06);
    const wain = new THREE.Mesh(wainGeo, darkWoodMat);
    wain.position.set(0, 0.52, -2.51);
    wain.receiveShadow = true;
    this.fallbackRoomGroup.add(wain);

    // Tall recessed gothic window with moonlight panes & dark drapes behind bed left
    const paneGeo = new THREE.PlaneGeometry(1.15, 2.35);
    const paneMat = new THREE.MeshBasicMaterial({ color: 0x4d6484 });
    const pane = new THREE.Mesh(paneGeo, paneMat);
    pane.position.set(-1.75, 2.15, -2.52);
    this.fallbackRoomGroup.add(pane);

    const drapeGeo = new THREE.CylinderGeometry(0.14, 0.17, 2.8, 12);
    [-2.42, -1.08].forEach((dx) => {
      const drape = new THREE.Mesh(drapeGeo, velvetMat);
      drape.position.set(dx, 1.95, -2.42);
      drape.castShadow = true;
      this.fallbackRoomGroup.add(drape);
    });

    // Dark oak 4-poster gothic bed (no white slab!)
    this.bedGroup = new THREE.Group();
    this.bedGroup.position.set(0, 0, -0.35);

    const frameGeo = new THREE.BoxGeometry(1.36, 0.18, 2.28);
    const frame = new THREE.Mesh(frameGeo, darkWoodMat);
    frame.position.y = 0.28;
    frame.castShadow = true;
    frame.receiveShadow = true;
    this.bedGroup.add(frame);

    const headBoardGeo = new THREE.BoxGeometry(1.42, 1.38, 0.08);
    const headBoard = new THREE.Mesh(headBoardGeo, darkWoodMat);
    headBoard.position.set(0, 0.85, -1.12);
    headBoard.castShadow = true;
    this.bedGroup.add(headBoard);

    const postGeo = new THREE.CylinderGeometry(0.042, 0.048, 1.95, 12);
    [
      [-0.64, -1.1],
      [0.64, -1.1],
      [-0.64, 1.1],
      [0.64, 1.1],
    ].forEach(([px, pz]) => {
      const post = new THREE.Mesh(postGeo, darkWoodMat);
      post.position.set(px, 0.98, pz);
      post.castShadow = true;
      this.bedGroup.add(post);
    });

    const mattressGeo = new THREE.BoxGeometry(1.26, 0.22, 2.14);
    const mattress = new THREE.Mesh(mattressGeo, darkSheetMat);
    mattress.position.y = 0.48;
    mattress.castShadow = true;
    mattress.receiveShadow = true;
    this.bedGroup.add(mattress);

    // Dark folded sheet edge that floats upward slightly before the body lifts
    const sheetGeo = new THREE.PlaneGeometry(1.28, 1.45, 10, 10);
    this.sheetCorner = new THREE.Mesh(sheetGeo, darkSheetMat);
    this.sheetCorner.rotation.x = -Math.PI / 2;
    this.sheetCorner.position.set(0, 0.602, 0.28);
    this.bedGroup.add(this.sheetCorner);

    // Floating coiled headphone cord beside bed
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.18, 0.62, -0.55),
      new THREE.Vector3(0.48, 0.56, -0.45),
      new THREE.Vector3(0.68, 0.36, -0.35),
      new THREE.Vector3(0.75, 0.14, -0.25),
    ]);
    const cordGeo = new THREE.TubeGeometry(cordCurve, 16, 0.008, 6, false);
    const cordMat = new THREE.MeshStandardMaterial({ color: 0x767c88, roughness: 0.5 });
    this.headphoneCord = new THREE.Mesh(cordGeo, cordMat);
    this.bedGroup.add(this.headphoneCord);

    const pillowGeo = new THREE.BoxGeometry(0.68, 0.12, 0.42);
    const pillow = new THREE.Mesh(pillowGeo, pillowMat);
    pillow.position.set(0, 0.64, -0.78);
    pillow.castShadow = true;
    this.bedGroup.add(pillow);

    const bedShadowGeo = new THREE.PlaneGeometry(1.9, 2.7);
    const bedShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const bedShadow = new THREE.Mesh(bedShadowGeo, bedShadowMat);
    bedShadow.rotation.x = -Math.PI / 2;
    bedShadow.position.y = 0.005;
    this.bedGroup.add(bedShadow);
    this.fallbackRoomGroup.add(this.bedGroup);

    // Nightstand + Antique Brass Lamp
    this.nightstandGroup = new THREE.Group();
    this.nightstandGroup.position.set(-1.35, 0, -0.85);
    const nsBodyGeo = new THREE.BoxGeometry(0.54, 0.62, 0.48);
    const nsBody = new THREE.Mesh(nsBodyGeo, darkWoodMat);
    nsBody.position.y = 0.31;
    nsBody.castShadow = true;
    nsBody.receiveShadow = true;
    this.nightstandGroup.add(nsBody);

    const lampBaseGeo = new THREE.CylinderGeometry(0.06, 0.1, 0.28, 16);
    const lampBase = new THREE.Mesh(lampBaseGeo, brassMat);
    lampBase.position.y = 0.76;
    this.nightstandGroup.add(lampBase);

    this.lampShadeMat = new THREE.MeshStandardMaterial({
      color: 0xc8bfa8,
      emissive: 0xffc884,
      emissiveIntensity: 0.85,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    const shadeGeo = new THREE.CylinderGeometry(0.11, 0.17, 0.24, 20, 1, true);
    const shade = new THREE.Mesh(shadeGeo, this.lampShadeMat);
    shade.position.y = 0.99;
    this.nightstandGroup.add(shade);
    this.fallbackRoomGroup.add(this.nightstandGroup);

    // Wooden armchair in corner
    this.chairGroup = new THREE.Group();
    this.chairGroup.position.set(-2.45, 0, 0.9); // background wall: never between side camera and his head
    this.chairGroup.rotation.y = 0.65;
    const seatGeo = new THREE.BoxGeometry(0.48, 0.05, 0.48);
    const backGeo = new THREE.BoxGeometry(0.48, 0.56, 0.045);
    const chairLegGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.44, 10);
    const seat = new THREE.Mesh(seatGeo, darkWoodMat);
    seat.position.y = 0.44;
    seat.castShadow = true;
    this.chairGroup.add(seat);
    const back = new THREE.Mesh(backGeo, darkWoodMat);
    back.position.set(0, 0.72, -0.22);
    back.castShadow = true;
    this.chairGroup.add(back);
    [
      [-0.2, -0.2],
      [0.2, -0.2],
      [-0.2, 0.2],
      [0.2, 0.2],
    ].forEach(([cx, cz]) => {
      const cLeg = new THREE.Mesh(chairLegGeo, darkWoodMat);
      cLeg.position.set(cx, 0.22, cz);
      cLeg.castShadow = true;
      this.chairGroup.add(cLeg);
    });
    this.fallbackRoomGroup.add(this.chairGroup);

    // Subtle floating bedroom objects (book, mug, frame) orbiting when levitation peaks
    const bookGeo = new THREE.BoxGeometry(0.18, 0.035, 0.24);
    const bookMat = new THREE.MeshStandardMaterial({ color: 0x3b2c25, roughness: 0.72 });
    const mugGeo = new THREE.CylinderGeometry(0.042, 0.038, 0.1, 14);
    const mugMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.35 });
    const book = new THREE.Mesh(bookGeo, bookMat);
    book.position.set(-1.32, 0.64, -0.78);
    book.castShadow = true;
    this.fallbackRoomGroup.add(book);
    const mug = new THREE.Mesh(mugGeo, mugMat);
    mug.position.set(-1.18, 0.67, -0.96);
    mug.castShadow = true;
    this.fallbackRoomGroup.add(mug);
    this.orbitProps = [
      { mesh: book, basePos: book.position.clone(), radius: 0.22, phase: 0.4 },
      { mesh: mug, basePos: mug.position.clone(), radius: 0.18, phase: 2.1 },
    ];
    this.disposables.push(bookGeo, bookMat, mugGeo, mugMat);

    this.disposables.push(
      wallMat,
      darkWoodMat,
      velvetMat,
      darkSheetMat,
      pillowMat,
      brassMat,
      paneMat,
      cordMat,
      bedShadowMat,
      this.lampShadeMat,
      floorGeo,
      wallGeo,
      sideWallGeo,
      wainGeo,
      paneGeo,
      drapeGeo,
      frameGeo,
      headBoardGeo,
      postGeo,
      mattressGeo,
      sheetGeo,
      cordGeo,
      pillowGeo,
      bedShadowGeo,
      nsBodyGeo,
      lampBaseGeo,
      shadeGeo,
      seatGeo,
      backGeo,
      chairLegGeo,
    );
  }

  private syncRoomSource(): void {
    while (this.spzContainer.children.length > 0) {
      this.spzContainer.remove(this.spzContainer.children[0]);
    }
    const spz = this.currentAssets.roomSplat;
    if (spz) {
      spz.renderOrder = -1;
      spz.position.set(0, this.currentAssets.roomFloorOffsetY, 0);
      this.spzContainer.add(spz);
      this.fallbackRoomGroup.visible = false;
      this.scene.fog = null;
    } else {
      this.fallbackRoomGroup.visible = true;
      this.scene.fog = new THREE.FogExp2(0x1d232e, 0.022);
    }
  }

  onAssetsChanged(assets: AssetStore): void {
    this.currentAssets = assets;
    this.man.rebuildVisual(this.maxAniso);
    this.syncRoomSource();
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const hasSpz = Boolean(assets.roomSplat);

    // Piecewise gravity failure timeline (never clones here)
    const earlyWindow = 1 - smoothstep(42, 46, t);
    const twitch = earlyWindow * song.rawDownbeatPulse;
    const preLiftCreep = smoothstep(14, 43, t) * 0.08;

    const firstLift = song.firstLiftFactor * 0.34;
    const secondBuild = smoothstep(52, 72.7, t) * (1 - smoothstep(72.7, 74.5, t)) * 0.45;
    const dropGap = smoothstep(50.5, 52.0, t) * (1 - smoothstep(52.0, 54.0, t));
    const worstLift = song.climaxFactor * 0.86;
    const postClimaxDrop =
      smoothstep(82.0, 88.0, t) * (1 - smoothstep(115, 126, t)) * 0.28;
    // Valley: body hangs suspended low, NEVER lands cleanly until outro settle
    const valleyHang = song.valleyFactor * 0.42;
    const finalLift = song.surgeFactor * 0.68;
    const settleMask = 1 - smoothstep(208, 222.5, t);

    const liftHeight = song.isSilence
      ? 0
      : (preLiftCreep + firstLift + secondBuild + worstLift + postClimaxDrop + valleyHang + finalLift) *
          (1 - dropGap * 0.65) *
          settleMask +
        twitch * 0.04;

    // Stomach-up possessed arch (Lotty, Dec 10: "hands back more stomach
    // arch if u can without fucking it up"). Spine arch is distributed over
    // five spine bones by the rig; ~74deg total at 1:18 was the strongest
    // clean value in side stills -- chest/stomach highest, head thrown back,
    // knees bent and feet trailing, no snapped spine or stretched splats.
    const archDeg = song.isSilence
      ? 0
      : twitch * 14 +
        preLiftCreep * 70 +
        song.firstLiftFactor * 30 +
        secondBuild * 38 +
        song.climaxFactor * 68 +
        song.valleyFactor * 28 +
        song.surgeFactor * 48;
    // Hands BACK, not up: armHangFactor is abduction on the measured splat
    // axes (positive = arms out toward a T, the old hands-up read), so it is
    // kept small -- just enough to clear the torso -- and negative handReach
    // pitches both arms backward/down toward the bed as he rises.
    const handsBack = song.isSilence ? 0 : clamp01(liftHeight / 0.85);

    // Very slow ominous yaw + final surge head turn toward camera
    const slowFloatTurn = song.isSilence ? 0 : Math.sin(t * 0.32) * 0.14 * clamp01(liftHeight);
    const finalHeadTurn = song.surgeFactor * 28;

    this.supineOuter.position.set(0, 0.72 + liftHeight, -0.35);
    this.supineOuter.rotation.set(0, slowFloatTurn, 0);

    this.man.setPose(
      {
        supineAmount: 0,
        spineArchDeg: archDeg,
        kneeBendDeg: clamp01(archDeg / 78) * 54,
        armHangFactor: 0.02 + handsBack * 0.28,
        handReach: -0.18 * handsBack, // probed-safe: stronger values hang the far arm past its shoulder range
        headPitchDeg: -archDeg * 0.24,
        headYawDeg: finalHeadTurn,
        breath: song.isSilence ? 0 : 0.35 + song.beatPulse * 0.5,
        brightness: 1, // never crush the real capture toward black at the peak
        clipKind: 'none',
      },
      song.isSilence ? 0 : dt,
    );

    // Contact shadow fades & softens as body rises
    this.manShadow.position.y = (this.bedGroup?.position.y ?? 0) + 0.605;
    const shScale = 1 + liftHeight * 0.35;
    this.manShadow.scale.set(shScale, shScale, 1);
    this.manShadowMat.opacity = clamp01(0.75 - liftHeight * 0.36);

    // Quiet impossible detail before lift: sheet edge & headphone cord drift upward gradually
    const floatDetail = song.isSilence ? 0 : clamp01(smoothstep(6, 44, t) + liftHeight);
    this.sheetCorner.position.y = 0.602 + floatDetail * 0.07;
    this.sheetCorner.rotation.z = floatDetail * 0.08;
    this.headphoneCord.position.y = floatDetail * 0.22;
    this.headphoneCord.rotation.x = -floatDetail * 0.15;

    // Furniture levitates only in procedural fallback (never alter static SPZ mesh geometry)
    const furnLift = song.isSilence || hasSpz ? 0 : song.climaxFactor;
    const shudder = song.isSilence || hasSpz ? 0 : song.beatPulse * song.firstLiftFactor * 0.025;
    this.bedGroup.position.y = furnLift * 0.42 + shudder;
    this.bedGroup.rotation.set(
      furnLift * 0.05,
      furnLift * 0.03,
      Math.sin(t * 1.6) * furnLift * 0.04,
    );
    this.nightstandGroup.position.y = furnLift * 0.58 + shudder;
    this.nightstandGroup.rotation.z = furnLift * 0.12;
    this.chairGroup.position.y = furnLift * 0.72 + shudder;
    this.chairGroup.rotation.set(-furnLift * 0.1, 0.65, -furnLift * 0.14);

    for (let i = 0; i < this.orbitProps.length; i++) {
      const op = this.orbitProps[i];
      op.mesh.visible = !hasSpz;
      if (!hasSpz) {
        const orb = furnLift;
        op.mesh.position.set(
          op.basePos.x + Math.cos(t * 0.9 + op.phase) * op.radius * orb,
          op.basePos.y + orb * (0.85 + i * 0.18),
          op.basePos.z + Math.sin(t * 0.9 + op.phase) * op.radius * orb,
        );
        op.mesh.rotation.set(orb * 0.4, t * orb * 0.6, orb * 0.3);
      }
    }

    // Lamp dying at 1:18 — moonlight immediately replaces warm lamp so room & body stay readable
    const lightLevel = song.isSilence
      ? 0.8 // the end stays a readable room, never a fade to black
      : clamp01(1 - song.firstLiftFactor * 0.35 - song.peakWindowFactor * 0.8 - song.surgeFactor * 0.4);

    this.lampLight.intensity = 3.2 * lightLevel;
    this.keyLight.intensity = 2.3 * (0.55 + 0.45 * lightLevel);
    this.hemiLight.intensity = 1.25 * (0.7 + 0.3 * lightLevel);
    this.moonLight.intensity = 1.7 + (1 - lightLevel) * 1.5;
    this.fillLight.intensity = 1.15 + (1 - lightLevel) * 0.5;
    this.lampShadeMat.emissiveIntensity = 0.85 * lightLevel;

    if (assets.roomSplat) {
      // Gentle readable tint at 1:18 without crushing baked splat blacks
      assets.roomSplat.splat.setTintMultiply((1 - lightLevel) * 0.38, { r: 0.14, g: 0.19, b: 0.28 });
      assets.roomSplat.splat.setGrade(1.06, 0.96 - (1 - lightLevel) * 0.08);
    }

    if (!song.isSilence) {
      this.dustMesh.rotation.y = t * 0.03;
      this.dustMesh.position.y = Math.sin(t * 0.5) * 0.06;
    }

    const mm = this.driveCamera(t, liftHeight, cameraMode, hasSpz, assets, song);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this._levLook),
      aperture: 0.08,
      exposure: 1.22 + lightLevel * 0.14,
    };
  }

  private _levLook = new THREE.Vector3(0, 0.9, -0.35);

  /** Side-hemisphere coverage for both modes; returns the lens in mm. */
  private driveCamera(
    t: number,
    lift: number,
    mode: CameraMode,
    hasSpz: boolean,
    assets: AssetStore,
    song: SongState,
  ): number {
    const lerp = THREE.MathUtils.lerp;
    let ang: number, rad: number, h: number, mm: number, lookY: number, lookZ = -0.35, follow: number;
    if (mode === 'one-take') {
      let a = LEV_ONE_TAKE[0], b = LEV_ONE_TAKE[LEV_ONE_TAKE.length - 1];
      for (let i = 0; i < LEV_ONE_TAKE.length - 1; i++)
        if (t >= LEV_ONE_TAKE[i].t && t <= LEV_ONE_TAKE[i + 1].t) { a = LEV_ONE_TAKE[i]; b = LEV_ONE_TAKE[i + 1]; break; }
      const u = clamp01((t - a.t) / Math.max(0.001, b.t - a.t));
      const e = u * u * (3 - 2 * u);
      ang = lerp(a.ang, b.ang, e); rad = lerp(a.rad, b.rad, e); h = lerp(a.h, b.h, e);
      mm = lerp(a.mm, b.mm, e); lookY = lerp(a.lookY, b.lookY, e); follow = lerp(a.follow, b.follow, e);
    } else {
      const s = LEV_SHOTS.find((x) => t >= x.t0 && t < x.t1) ?? LEV_SHOTS[LEV_SHOTS.length - 1];
      const u = clamp01((t - s.t0) / (s.t1 - s.t0));
      const e = u * u * (3 - 2 * u);
      ang = lerp(s.angA, s.angB, e); rad = lerp(s.radA, s.radB, e); h = lerp(s.hA, s.hB, e);
      mm = lerp(s.mmA, s.mmB, e); lookY = s.lookY; lookZ = s.lookZ ?? -0.35; follow = s.follow ?? 0.45;
    }
    const a = THREE.MathUtils.degToRad(ang);
    this.camera.position.set(Math.cos(a) * rad, h, -0.35 + Math.sin(a) * rad);
    this._levLook.set(0, lookY + lift * follow, lookZ);

    if (hasSpz) {
      // SPZ bedroom, honest support: the splat was captured at (0, capY, 0),
      // so the same side coverage is compressed toward that point (never
      // more than 1.7m from it) and the lens widened to keep the whole body
      // in frame. The old +-0.4m clamp sat inside his torso; this trades
      // some splat solidity at the room edges for a readable levitation.
      const cap = new THREE.Vector3(0, assets.status.roomCaptureHeight, 0);
      const off = this.camera.position.clone().sub(cap);
      const d = off.length();
      if (d > 1.7) {
        this.camera.position.copy(cap).addScaledVector(off, 1.7 / d);
        mm = Math.max(20, mm * (1.7 / d) * 1.18);
      }
    }
    if (!song.isSilence) {
      // Quiet operator breathing, a touch of beat at the peaks
      this.camera.position.y += Math.sin(t * 0.85) * 0.014 + song.beatPulse * song.climaxFactor * 0.012;
      this.camera.position.x += Math.sin(t * 0.57) * 0.012;
    }
    this.camera.lookAt(this._levLook);
    return mm;
  }

  dispose(): void {
    if (this.currentAssets?.roomSplat && this.currentAssets.roomSplat.parent) {
      this.currentAssets.roomSplat.parent.remove(this.currentAssets.roomSplat);
    }
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}
