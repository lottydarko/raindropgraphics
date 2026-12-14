import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createMahoganyTexture,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addBaseboardBox,
  addElectricalOutlet,
  addFlightCaseCluster,
  addFloorCable,
  addLedStrip,
  addServerTelemetryRack,
  addWallTelemetryScreen,
  getSharedFuturisticPanelTextures,
} from '../engine/roomDetails';

/**
 * 14. THE PHONE — mundane mockumentary office (Lotty, Dec 10: "that scene
 * should look like the office / like comedic zoomed cam", and "we never get
 * to see the phone's actual screen and the phone ain't in his hand").
 *
 * Fix, in order:
 *  - The real vsplat is posed two-handed (characterRig phoneHold, measured
 *    bone axes) and the phone is placed every frame from the measured
 *    hand_l / hand_r world positions, so it cannot float or drift.
 *  - The phone is landscape, screen physically facing Lotty (-Z, single
 *    sided, never mirrored), the actual loaded 16:9 video letterboxed by
 *    black bezel — not stretched.
 *  - Coverage is a documentary crew spying through cubicles: long-lens
 *    handheld, late reframing, crash zooms, repeated over-shoulder shots
 *    where the real screen reads, reverse shock face at 1:18, deadpan
 *    direct look to camera at the end. This scene drives its own camera
 *    (cameraOverride) in both modes so the screen is seen either way.
 *  - Lotty, on the 0:23 still: "make sure u really zoom in comedically to
 *    see the video on the screen for a good little bit of time." So the
 *    screen shots are now ANCHORED to the live phone (posA/posB are offsets
 *    from phoneGroup, look is the actual screen centre, both recomputed
 *    from the hand bones every frame) and the crash zooms are real
 *    telephoto punches that HOLD: 302mm for ~8s early, 315mm for ~6.2s
 *    after the shock. No overlay, no fake fullscreen — the same physical,
 *    unmirrored screen, bezel and fingers included, just 300mm of it.
 *    The old angle's ray to the phone passed through (0.25, 1.59) at the
 *    body plane — straight through the shoulder, which is why the shoulder
 *    ate the still. The anchored offsets sit high and to the side instead:
 *    every screen-corner ray crosses the body plane at y >= 1.66 and
 *    |x| >= 0.16, over the shoulder and clear of the headphone, ~26-34
 *    degrees off the screen normal so the video stays readable.
 */

type V3 = [number, number, number];
interface DocShot {
  t0: number; t1: number;
  posA: V3; posB: V3; lookA: V3; lookB: V3;
  mmA: number; mmB: number;
  crashAt?: number; crashMm?: number; // comedic punch-in inside the shot
  // Screen shot: posA/posB are OFFSETS from the live phoneGroup position
  // (not world points) and the look is the actual screen centre, so the
  // framing tracks the hand bones instead of a remembered spot in space.
  anchorPhone?: boolean;
  holdUntil?: number; // crash zoom stays punched in until here...
  outMm?: number;     // ...then crash-zooms back out to this over 0.5s
}

const PHONE_LOOK: V3 = [-0.02, 1.44, 0.38];
const FACE_LOOK: V3 = [-0.03, 1.72, 0.05];

// Sequence: bored -> screen reveal -> recognition -> 1:18 shock -> screen ->
// can't look away -> deadpan direct look.
const SHOTS: DocShot[] = [
  // Wide office, crew far down the aisle on a long lens, crash in late
  { t0: 0, t1: 14, posA: [-2.9, 1.78, 5.6], posB: [-2.4, 1.72, 5.0], lookA: [0.2, 1.35, 0], lookB: [0, 1.42, 0.1], mmA: 42, mmB: 48, crashAt: 9.5, crashMm: 85 },
  // Over-shoulder, then THE crash zoom (Lotty's 0:23 note): 3.4s to find
  // him over the left shoulder at ~70mm, 0.42s punch to 302mm at 17.4,
  // and HOLD there 17.82-25.8 (~8s) so you actually watch the loaded
  // video — screen ~66-68% of frame width, phone body ~83-85%, bezel and
  // gripping fingers still in frame — before a 0.5s crash back out to
  // 118mm and the cut. ~2.10->2.04m out, so the near plane is a non-issue
  // and the shoulder, ~0.45m nearer the lens, stays small and below frame.
  { t0: 14, t1: 27, posA: [-0.90, 1.10, -1.56], posB: [-0.85, 1.13, -1.47], lookA: PHONE_LOOK, lookB: PHONE_LOOK, mmA: 66, mmB: 76, crashAt: 17.4, crashMm: 302, anchorPhone: true, holdUntil: 25.8, outMm: 118 },
  // Front bored, through the cubicle gap
  { t0: 27, t1: 41, posA: [1.9, 1.66, 3.4], posB: [1.5, 1.7, 3.0], lookA: [0, 1.5, 0.1], lookB: [0, 1.54, 0.1], mmA: 70, mmB: 78 },
  // Side profile, screen glowing toward his face
  { t0: 41, t1: 53, posA: [2.6, 1.62, -0.5], posB: [2.2, 1.66, -0.25], lookA: [0, 1.52, 0.15], lookB: [0, 1.54, 0.15], mmA: 75, mmB: 88 },
  // Over-shoulder again, crew realizes what he's watching — same clearing
  // anchored angle, medium 158mm punch (screen ~35%), not the full hold
  { t0: 53, t1: 65, posA: [-0.92, 1.09, -1.60], posB: [-0.88, 1.12, -1.52], lookA: PHONE_LOOK, lookB: PHONE_LOOK, mmA: 62, mmB: 70, crashAt: 57.5, crashMm: 158, anchorPhone: true },
  // Recognition, front
  { t0: 65, t1: 74.5, posA: [-1.2, 1.7, 2.9], posB: [-0.9, 1.72, 2.6], lookA: [0, 1.58, 0.1], lookB: FACE_LOOK, mmA: 72, mmB: 80, crashAt: 69, crashMm: 115 },
  // 1:18 SHOCK — the big comedic crash zoom onto the face
  { t0: 74.5, t1: 84, posA: [0.7, 1.72, 3.1], posB: [0.55, 1.74, 2.9], lookA: [0, 1.56, 0.1], lookB: FACE_LOOK, mmA: 62, mmB: 66, crashAt: 76.8, crashMm: 135 },
  // Whip to what he saw: the shorter repeat, from the OTHER shoulder.
  // 1.7s over-shoulder, crash 85.7 -> 315mm, hold 86.12-92.3 (~6.2s,
  // screen ~62-63% of width at ~2.19->2.14m), crash out to 122mm by 92.8.
  { t0: 84, t1: 96, posA: [1.03, 1.10, -1.60], posB: [0.98, 1.14, -1.50], lookA: PHONE_LOOK, lookB: PHONE_LOOK, mmA: 76, mmB: 84, crashAt: 85.7, crashMm: 315, anchorPhone: true, holdUntil: 92.3, outMm: 122 },
  // Can't look away, front medium, operator drifting
  { t0: 96, t1: 122, posA: [-2.0, 1.68, 3.6], posB: [1.4, 1.7, 3.2], lookA: [0, 1.52, 0.1], lookB: [0, 1.56, 0.1], mmA: 66, mmB: 82, crashAt: 112, crashMm: 112 },
  // Wide mundane office again — nobody else cares
  { t0: 122, t1: 144, posA: [3.1, 1.9, 5.4], posB: [2.5, 1.82, 4.8], lookA: [0, 1.35, 0], lookB: [0, 1.42, 0.1], mmA: 40, mmB: 50 },
  // Screen once more, valley — anchored, 178mm check-in (screen ~39%)
  // from 152 to 162.5, then back out to the over-shoulder
  { t0: 144, t1: 166, posA: [-0.91, 1.10, -1.58], posB: [-0.87, 1.13, -1.50], lookA: PHONE_LOOK, lookB: PHONE_LOOK, mmA: 72, mmB: 82, crashAt: 152, crashMm: 178, anchorPhone: true, holdUntil: 162.5, outMm: 112 },
  // Front, final surge building
  { t0: 166, t1: 191.5, posA: [1.1, 1.7, 3.0], posB: [0.5, 1.73, 2.7], lookA: [0, 1.56, 0.1], lookB: FACE_LOOK, mmA: 74, mmB: 88, crashAt: 184, crashMm: 120 },
  // Phone lowers. Deadpan direct look into the lens. Crash, then hold.
  { t0: 191.5, t1: 230, posA: [0.25, 1.74, 3.2], posB: [0.05, 1.76, 2.9], lookA: [0, 1.58, 0.08], lookB: FACE_LOOK, mmA: 68, mmB: 76, crashAt: 203, crashMm: 128 },
];

// One-take: one operator creeping around him — front, behind for the screen,
// back around for the shock, behind again, front for the direct look. The
// behind-him keys use the same high, shoulder-clearing angles as the
// sequence (nominal world points; oneTake() re-anchors them to the live
// phone and runs the same 315mm crash-zoom hold, 38.5-46.8).
const ONE_TAKE: { t: number; pos: V3; look: V3; mm: number }[] = [
  { t: 0, pos: [-2.6, 1.75, 5.0], look: [0, 1.4, 0], mm: 50 },
  { t: 18, pos: [2.4, 1.68, 2.2], look: [0, 1.5, 0.15], mm: 70 },
  { t: 34, pos: [1.03, 2.52, -1.24], look: PHONE_LOOK, mm: 76 },
  { t: 54, pos: [0.98, 2.58, -1.14], look: PHONE_LOOK, mm: 90 },
  { t: 70, pos: [2.2, 1.68, 1.6], look: [0, 1.58, 0.1], mm: 80 },
  { t: 78, pos: [0.6, 1.74, 2.9], look: FACE_LOOK, mm: 130 },
  { t: 100, pos: [-1.6, 1.7, 3.2], look: [0, 1.54, 0.1], mm: 80 },
  { t: 130, pos: [-0.90, 2.54, -1.16], look: PHONE_LOOK, mm: 108 },
  { t: 162, pos: [-2.3, 1.68, 1.4], look: [0, 1.54, 0.12], mm: 78 },
  { t: 192, pos: [0.3, 1.74, 3.1], look: [0, 1.6, 0.08], mm: 85 },
  { t: 228, pos: [0.05, 1.76, 2.9], look: FACE_LOOK, mm: 125 },
];

/**
 * Comedic crash zoom, focal length only — the camera itself never lunges,
 * which is the whole joke. 0.42s punch-in with a small overshoot in the
 * throw, then the lens just STAYS at crashMm until holdUntil (omit it to
 * stay punched in for the rest of the shot), then a 0.5s crash back out.
 */
function crashZoomMm(
  t: number, baseMm: number, crashAt: number, crashMm: number,
  holdUntil?: number, outMm?: number,
): number {
  const c = clamp01((t - crashAt) / 0.42);
  const over = c > 0 && c < 1 ? Math.sin(c * Math.PI) * Math.max(6, crashMm * 0.04) : 0;
  let mm = THREE.MathUtils.lerp(baseMm, crashMm, c * c * (3 - 2 * c)) + over;
  if (holdUntil !== undefined && t > holdUntil) {
    const o = clamp01((t - holdUntil) / 0.5);
    mm = THREE.MathUtils.lerp(mm, outMm ?? baseMm, o * o * (3 - 2 * o));
  }
  return mm;
}

function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class PhoneSimulation implements RoomSimulation {
  public readonly id = 14;

  private camera!: THREE.PerspectiveCamera;
  private lotty!: ManActor;
  private phoneGroup = new THREE.Group();
  private phoneScreenMat!: THREE.MeshBasicMaterial;
  private fallbackPhoneCanvas!: HTMLCanvasElement;
  private fallbackPhoneCtx!: CanvasRenderingContext2D;
  private fallbackPhoneTex!: THREE.CanvasTexture;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];
  private _hl = new THREE.Vector3(); private _hr = new THREE.Vector3();
  private _mid = new THREE.Vector3(); private _look = new THREE.Vector3();
  private _screen = new THREE.Vector3(); private _tmp = new THREE.Vector3();
  // 0..1 how punched-in on the screen we are this frame: steadies the
  // handheld sway and kills the aperture so a 300mm hold stays readable.
  private screenHold = 0;

  init(scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, assets: AssetStore): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    scene.background = new THREE.Color(0x161c24);
    scene.fog = new THREE.FogExp2(0x161c24, 0.034);

    // Sleek late-night futuristic office: crisp cool key on Lotty + cyan/amber LED depth
    scene.add(new THREE.HemisphereLight(0x90badc, 0x181e28, 0.68));
    const key = new THREE.DirectionalLight(0xf6efe6, 1.44);
    key.position.set(2.4, 5.2, 2.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -6; key.shadow.camera.right = 6;
    key.shadow.camera.top = 6; key.shadow.camera.bottom = -6;
    key.shadow.bias = -0.0004;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x46c8e8, 0.48);
    fill.position.set(-3.2, 3.6, -2.8);
    scene.add(fill);
    const warmEdge = new THREE.PointLight(0xffa44c, 0.85, 11, 1.6);
    warmEdge.position.set(3.8, 2.4, -3.2);
    scene.add(warmEdge);

    const D = this.disposables;
    const mat = (color: number, roughness = 0.82, extra: object = {}) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, ...extra }); D.push(m); return m;
    };
    const box = (parent: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const g = new THREE.BoxGeometry(w, h, d); D.push(g);
      const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.y = ry;
      o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
    };

    // Dark charcoal woven carpet tile
    const carpet = canvasTex(256, 256, (c) => {
      c.fillStyle = '#20242c'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 5200; i++) {
        c.fillStyle = ['#1a1e26', '#282d37', '#232830', '#2d3340'][i % 4];
        c.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
      }
      c.strokeStyle = 'rgba(12,14,18,.7)'; c.strokeRect(0, 0, 256, 256);
    });
    carpet.repeat.set(9, 8); D.push(carpet);
    const floorGeo = new THREE.PlaneGeometry(18, 16); D.push(floorGeo);
    const floor = new THREE.Mesh(floorGeo, mat(0xffffff, 0.9, { map: carpet }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

    // Dark acoustic slate ceiling + slim architectural LED linear troffers
    const tiles = canvasTex(256, 256, (c) => {
      c.fillStyle = '#1b2029'; c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 900; i++) { c.fillStyle = 'rgba(54,62,76,.45)'; c.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
      c.strokeStyle = '#0e1117'; c.lineWidth = 4; c.strokeRect(0, 0, 256, 128); c.strokeRect(0, 128, 256, 128);
    });
    tiles.repeat.set(7, 7); D.push(tiles);
    const ceilGeo = new THREE.PlaneGeometry(18, 16); D.push(ceilGeo);
    const ceil = new THREE.Mesh(ceilGeo, mat(0xffffff, 0.9, { map: tiles }));
    ceil.rotation.x = Math.PI / 2; ceil.position.y = 3.05; scene.add(ceil);
    const panelMat = new THREE.MeshBasicMaterial({ color: 0xb8e8f8 }); D.push(panelMat);
    const frameMat = mat(0x28303c, 0.45, { metalness: 0.65 });
    for (let x = -6; x <= 6; x += 3) for (let z = -5.4; z <= 5.4; z += 2.7) {
      box(scene, 1.32, 0.04, 0.36, frameMat, x, 3.03, z);
      const p = box(scene, 1.22, 0.028, 0.24, panelMat, x, 3.0, z); p.castShadow = false;
      addLedStrip(scene, 1.28, 0.014, 0.022, x, 2.99, z + 0.17, Math.abs(x) === 3 ? 0xffa648 : 0x26e8ff, 0, 0, 0, false);
    }

    const brushed = getSharedBrushedMetalTextures(this.maxAniso);
    const panelTex = getSharedFuturisticPanelTextures(this.maxAniso);
    const walnutTex = createMahoganyTexture(this.maxAniso);
    D.push(walnutTex);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();
    const sharedContactTex = createContactShadowTexture();
    D.push(sharedContactTex);
    const propShadowGeo = new THREE.PlaneGeometry(1.0, 1.0);
    const propShadowMat = new THREE.MeshBasicMaterial({
      map: sharedContactTex,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    D.push(propShadowGeo, propShadowMat);
    const floorShadow = (x: number, z: number, sx: number, sz: number, parent: THREE.Object3D = scene) => {
      const m = new THREE.Mesh(propShadowGeo, propShadowMat);
      m.rotation.x = -Math.PI / 2;
      m.scale.set(sx, sz, 1);
      m.position.set(x, 0.004, z);
      parent.add(m);
    };

    const wallMat = mat(0x3a4656, 0.56, {
      map: panelTex.map,
      bumpMap: panelTex.bumpMap,
      bumpScale: 0.01,
      roughnessMap: panelTex.roughnessMap,
      metalness: 0.28,
    });
    const walnutColMat = mat(0x6b4733, 0.52, { map: walnutTex });
    const partMat = mat(0x283240, 0.88);          // deep slate acoustic cubicle fabric
    const partMat2 = mat(0x243438, 0.88);         // deep slate-teal alternate
    const trimMat = mat(0x222832, 0.42, { roughnessMap: brushed.roughnessMap, bumpMap: brushed.bumpMap, bumpScale: 0.004, metalness: 0.72 });
    const deskMat = mat(0x4a3528, 0.54, { map: walnutTex });
    const darkMat = mat(0x181c24, 0.42, { roughnessMap: brushed.roughnessMap, metalness: 0.55 });
    const paperMat = mat(0x9ca4ae, 0.92);
    const screenTex = canvasTex(128, 80, (c) => {
      c.fillStyle = '#0a121c'; c.fillRect(0, 0, 128, 80);
      c.strokeStyle = '#28e6ff'; c.lineWidth = 2; c.strokeRect(4, 4, 120, 72);
      c.fillStyle = '#18506c'; c.fillRect(10, 12, 46, 24);
      c.fillStyle = '#d458ff'; c.fillRect(62, 12, 54, 10);
      c.fillStyle = '#2cf2cc'; c.fillRect(62, 28, 42, 8);
      for (let i = 0; i < 6; i++) {
        c.fillStyle = i % 2 === 0 ? '#28e6ff' : '#ffaa44';
        c.fillRect(10 + i * 18, 48, 12, 20 - (i % 3) * 4);
      }
    });
    D.push(screenTex);
    const screenMat = new THREE.MeshBasicMaterial({ map: screenTex });
    D.push(screenMat);
    const chairMat = mat(0x1f242c, 0.85);
    const boxMat = mat(0x52483c, 0.88);

    // Back + front walls with dark smoked city-glow blinds (set reads both directions)
    const blinds = canvasTex(128, 256, (c) => {
      c.fillStyle = '#141a24'; c.fillRect(0, 0, 128, 256);
      for (let y = 0; y < 256; y += 9) {
        c.fillStyle = '#283444'; c.fillRect(0, y, 128, 6);
        c.fillStyle = y % 27 === 0 ? 'rgba(62,196,232,0.55)' : 'rgba(18,24,34,0.9)';
        c.fillRect(0, y + 6, 128, 3);
      }
    });
    D.push(blinds);
    const blindMat = mat(0x98bed6, 0.45, { map: blinds, emissive: 0x162b3d, emissiveIntensity: 0.42 });
    for (const wz of [-6.4, 7.2]) {
      box(scene, 18, 3.05, 0.15, wallMat, 0, 1.52, wz);
      for (let x = -6.4; x <= 6.4; x += 2.15) {
        box(scene, 1.7, 1.65, 0.06, trimMat, x, 1.85, wz + (wz < 0 ? 0.1 : -0.1));
        box(scene, 1.58, 1.53, 0.05, blindMat, x, 1.85, wz + (wz < 0 ? 0.14 : -0.14));
        addLedStrip(scene, 1.66, 0.02, 0.02, x, 0.99, wz + (wz < 0 ? 0.14 : -0.14), 0x26d8ff, 0, 0, 0, false);
      }
    }
    for (const wx of [-8.2, 8.2]) box(scene, 0.15, 3.05, 16, wallMat, wx, 1.52, 0);
    // Walnut architectural structural columns + vertical amber LED edge trim
    for (const [x, z] of [[-3.6, -3.4], [3.6, -3.4], [-3.6, 3.8], [3.6, 3.8]] as const) {
      box(scene, 0.44, 3.05, 0.44, walnutColMat, x, 1.52, z);
      addLedStrip(scene, 0.024, 2.75, 0.024, x + (x < 0 ? 0.23 : -0.23), 1.52, z, 0xffa648, 0, 0, 0, false);
    }
    addBaseboardBox(scene, 16.4, 0.11, 0.04, 0, 0.055, -6.32, 0, 0x5d5a52, D);
    for (const sx of [-1, 1]) {
      addBaseboardBox(scene, 0.04, 0.11, 14, sx * 8.12, 0.055, 0.2, 0, 0x5d5a52, D);
      addElectricalOutlet(scene, sx * 8.12, 0.38, -2.1, -sx * Math.PI / 2);
      addElectricalOutlet(scene, sx * 8.12, 0.38, 1.4, -sx * Math.PI / 2);
      addAirVent(scene, sx * 8.12, 2.55, -0.4, -sx * Math.PI / 2, 1.15);
    }
    addFloorCable(
      scene,
      [
        [-1.65, 0.012, -1.5],
        [-2.05, 0.012, -0.8],
        [-1.65, 0.012, 0.6],
      ],
      0.01,
      D,
    );
    addFloorCable(
      scene,
      [
        [1.65, 0.012, -1.5],
        [2.02, 0.012, -0.5],
        [1.65, 0.012, 0.9],
      ],
      0.01,
      D,
    );

    const partition = (x: number, z: number, len: number, ry: number, m = partMat, ledHex = 0x22e4f2) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
      box(g, len, 1.52, 0.07, m, 0, 0.86, 0);
      box(g, len + 0.04, 0.05, 0.11, trimMat, 0, 1.645, 0);
      box(g, len, 0.1, 0.09, trimMat, 0, 0.05, 0);
      addLedStrip(g, len - 0.12, 0.014, 0.016, 0, 1.615, 0.055, ledHex, 0, 0, 0, false);
      return g;
    };
    const deskUnit = (x: number, z: number, ry: number, clutter = 1) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; scene.add(g);
      box(g, 1.7, 0.05, 0.78, deskMat, 0, 0.74, 0);
      box(g, 0.5, 0.68, 0.7, mat(0x232934, 0.55, { metalness: 0.4 }), -0.56, 0.36, 0);   // pedestal drawers
      box(g, 0.44, 0.03, 0.03, trimMat, -0.56, 0.58, 0.37);
      box(g, 0.44, 0.03, 0.03, trimMat, -0.56, 0.36, 0.37);
      box(g, 0.06, 0.72, 0.06, trimMat, 0.78, 0.36, 0.32);
      box(g, 0.06, 0.72, 0.06, trimMat, 0.78, 0.36, -0.32);
      // Monitor + keyboard + phone + papers
      box(g, 0.24, 0.03, 0.2, darkMat, 0.08, 0.78, -0.2);
      box(g, 0.07, 0.3, 0.05, darkMat, 0.08, 0.93, -0.24);
      const mon = box(g, 0.56, 0.35, 0.04, darkMat, 0.08, 1.14, -0.22); mon.rotation.x = -0.06;
      const scr = box(g, 0.52, 0.31, 0.012, screenMat, 0.08, 1.14, -0.195); scr.rotation.x = -0.06; scr.castShadow = false;
      box(g, 0.46, 0.025, 0.17, mat(0x1f242e, 0.65, { metalness: 0.35 }), 0.06, 0.785, 0.08);
      box(g, 0.2, 0.06, 0.24, darkMat, 0.66, 0.8, -0.12);
      if (clutter) {
        box(g, 0.3, 0.035, 0.22, paperMat, -0.5, 0.785, 0.12, 0.18);
        box(g, 0.28, 0.012, 0.2, paperMat, 0.55, 0.775, 0.18, -0.3);
        box(g, 0.09, 0.13, 0.09, mat(0x7d3b34, 0.6), -0.78, 0.83, -0.22); // mug-ish
        box(g, 0.34, 0.42, 0.3, boxMat, 0.95, 0.21, 0.45, 0.2);           // file box on floor
      }
      // Office chair
      const ch = new THREE.Group(); ch.position.set(0.05, 0, 0.72); ch.rotation.y = Math.PI + 0.35; g.add(ch);
      box(ch, 0.5, 0.09, 0.48, chairMat, 0, 0.48, 0);
      const back = box(ch, 0.48, 0.62, 0.09, chairMat, 0, 0.92, -0.26); back.rotation.x = 0.1;
      box(ch, 0.07, 0.42, 0.07, trimMat, 0, 0.24, 0);
      box(ch, 0.62, 0.05, 0.1, trimMat, 0, 0.05, 0);
      box(ch, 0.1, 0.05, 0.62, trimMat, 0, 0.05, 0);
      box(ch, 0.07, 0.05, 0.3, darkMat, -0.3, 0.68, 0);
      box(ch, 0.07, 0.05, 0.3, darkMat, 0.3, 0.68, 0);
      floorShadow(-0.54, 0, 0.66, 0.82, g);
      floorShadow(0.05, 0.72, 0.72, 0.72, g);
      return g;
    };

    // Cubicle rows either side of the aisle he stands in, plus depth both ways
    for (const sx of [-1, 1]) {
      partition(sx * 1.55, -0.4, 4.6, Math.PI / 2, sx < 0 ? partMat : partMat2, sx < 0 ? 0x22e4f2 : 0xff9e44);
      partition(sx * 2.75, -2.7, 2.5, 0, partMat, 0x2cf2cc);
      partition(sx * 2.75, 1.9, 2.5, 0, partMat2, 0xd84cff);
      deskUnit(sx * 2.7, -1.5, sx < 0 ? Math.PI / 2 : -Math.PI / 2);
      deskUnit(sx * 2.7, 0.9, sx < 0 ? Math.PI / 2 : -Math.PI / 2);
      deskUnit(sx * 4.9, -3.9, 0);
      deskUnit(sx * 4.9, 3.2, Math.PI);
      partition(sx * 4.9, -4.55, 3.4, 0, partMat, 0x26d8ff);
      partition(sx * 4.9, 3.85, 3.4, 0, partMat2, 0xffa648);
    }
    deskUnit(-1.9, -4.6, 0); deskUnit(1.4, -4.6, 0, 0);
    partition(0, -5.25, 5.2, 0, partMat, 0x2cf2cc);
    deskUnit(-2.2, 5.6, Math.PI); deskUnit(2.0, 5.6, Math.PI, 0);
    partition(0, 6.25, 5.6, 0, partMat2, 0xd84cff);

    // Sleek dark water cooler + futuristic copier + server racks + wall telemetry displays
    box(scene, 0.36, 1.0, 0.36, mat(0x202630, 0.45, { metalness: 0.55 }), -1.7, 0.5, -3.3);
    addLedStrip(scene, 0.24, 0.02, 0.02, -1.7, 0.88, -3.11, 0x28e8ff, 0, 0, 0, false);
    const jugGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.42, 14); D.push(jugGeo);
    const jug = new THREE.Mesh(jugGeo, mat(0x46b8e0, 0.2, { transparent: true, opacity: 0.72, emissive: 0x104458, emissiveIntensity: 0.45 }));
    jug.position.set(-1.7, 1.22, -3.3); scene.add(jug);
    box(scene, 1.15, 0.95, 0.65, mat(0x232934, 0.5, { metalness: 0.5 }), 2.1, 0.48, -3.5);
    box(scene, 0.9, 0.1, 0.55, darkMat, 2.1, 1.0, -3.5);
    box(scene, 0.3, 0.02, 0.22, paperMat, 2.1, 1.07, -3.5, 0.1);
    addLedStrip(scene, 0.72, 0.018, 0.02, 2.1, 0.94, -3.16, 0x2ef2cc, 0, 0, 0, false);
    const potGeo = new THREE.CylinderGeometry(0.2, 0.16, 0.38, 12); D.push(potGeo);
    const pot = new THREE.Mesh(potGeo, mat(0x282d34, 0.7)); pot.position.set(1.75, 0.19, 2.9); scene.add(pot);
    const leafMat = mat(0x385838, 0.88);
    for (let i = 0; i < 9; i++) {
      const lg = new THREE.ConeGeometry(0.07, 0.85, 5); D.push(lg);
      const leaf = new THREE.Mesh(lg, leafMat);
      const a = (i / 9) * Math.PI * 2;
      leaf.position.set(1.75 + Math.cos(a) * 0.13, 0.8, 2.9 + Math.sin(a) * 0.13);
      leaf.rotation.set(Math.sin(a) * 0.45, 0, Math.cos(a) * 0.45);
      scene.add(leaf);
    }

    // Wall clock + telemetry consoles + perimeter server racks + flight cases
    const clockGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.045, 24); D.push(clockGeo);
    const clock = new THREE.Mesh(clockGeo, mat(0x28323e, 0.4, { emissive: 0x10222d, emissiveIntensity: 0.35 }));
    clock.rotation.x = Math.PI / 2; clock.position.set(0, 2.62, -6.28); scene.add(clock);
    box(scene, 0.025, 0.13, 0.02, mat(0x26e8ff, 0.3, { emissive: 0x26e8ff }), 0.03, 2.66, -6.24);
    addWallTelemetryScreen(scene, -4.4, 1.75, -6.28, 0, 1.55, 0.95, '#26e8ff', '#ff9e44');
    addWallTelemetryScreen(scene, 4.4, 1.75, -6.28, 0, 1.35, 0.82, '#d84cff', '#2ef2cc');
    addWallTelemetryScreen(scene, -8.08, 1.8, -1.8, Math.PI / 2, 1.4, 0.85, '#2cf2cc', '#ff9e44');
    addWallTelemetryScreen(scene, 8.08, 1.8, 1.2, -Math.PI / 2, 1.4, 0.85, '#ff9e44', '#26e8ff');
    addServerTelemetryRack(scene, -6.8, 0, -5.5, 0, 0x26e8ff, 0xd84cff);
    addServerTelemetryRack(scene, 6.8, 0, -5.5, 0, 0xffa648, 0x26e8ff);
    addServerTelemetryRack(scene, -6.8, 0, 5.8, Math.PI, 0x2cf2cc, 0xd84cff);
    addServerTelemetryRack(scene, 6.8, 0, 5.8, Math.PI, 0x26e8ff, 0xffa648);
    addFlightCaseCluster(scene, -2.5, 0, -3.7, 0.4, 0x26e8ff);
    addFlightCaseCluster(scene, 2.6, 0, 3.8, -0.5, 0xffa648);

    floorShadow(-1.7, -3.3, 0.55, 0.55);
    floorShadow(2.1, -3.5, 1.35, 0.85);
    floorShadow(1.75, 2.9, 0.52, 0.52);

    // Baseboard corner grime + subtle cool-teal overhead bounce pools along the aisle
    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const grimeWallGeo = new THREE.PlaneGeometry(16.4, 0.55);
    D.push(grimeMat, grimeWallGeo);
    for (const gz of [-6.3, 7.1]) {
      const gMesh = new THREE.Mesh(grimeWallGeo, grimeMat);
      gMesh.rotation.x = -Math.PI / 2;
      if (gz > 0) gMesh.rotation.z = Math.PI;
      gMesh.position.set(0, 0.004, gz);
      scene.add(gMesh);
    }

    const fluorPoolGeo = new THREE.PlaneGeometry(2.6, 2.6);
    const fluorPoolMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x3ec8e8,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    D.push(fluorPoolGeo, fluorPoolMat);
    for (const fz of [-2.7, 0.0, 2.7]) {
      const fp = new THREE.Mesh(fluorPoolGeo, fluorPoolMat);
      fp.rotation.x = -Math.PI / 2;
      fp.position.set(0, 0.003, fz);
      scene.add(fp);
    }

    // Lotty, standing in the aisle
    this.lotty = new ManActor(assets, this.maxAniso, { lotty: true, modelSlot: 'lotty', cloneMaterials: true });
    this.lotty.root.position.set(0, 0, 0);
    scene.add(this.lotty.root);
    const shadowTex = sharedContactTex;
    const shGeo = new THREE.PlaneGeometry(0.9, 0.9); D.push(shGeo);
    const shMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.4, depthWrite: false }); D.push(shMat);
    const sh = new THREE.Mesh(shGeo, shMat);
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.005; scene.add(sh);

    // Landscape phone. Screen on the -Z face only, facing Lotty.
    this.fallbackPhoneCanvas = document.createElement('canvas');
    this.fallbackPhoneCanvas.width = 256; this.fallbackPhoneCanvas.height = 144;
    this.fallbackPhoneCtx = this.fallbackPhoneCanvas.getContext('2d')!;
    this.fallbackPhoneTex = new THREE.CanvasTexture(this.fallbackPhoneCanvas);
    this.fallbackPhoneTex.colorSpace = THREE.SRGBColorSpace; D.push(this.fallbackPhoneTex);

    box(this.phoneGroup, 0.188, 0.092, 0.011, mat(0x1c1e22, 0.35, { metalness: 0.6 }), 0, 0, 0);
    box(this.phoneGroup, 0.03, 0.03, 0.005, mat(0x2c2f36, 0.4, { metalness: 0.5 }), -0.072, 0.024, 0.007); // camera bump, back
    const scrGeo = new THREE.PlaneGeometry(0.148, 0.08325); D.push(scrGeo); // exact 16:9
    this.phoneScreenMat = new THREE.MeshBasicMaterial({ map: assets.videoTexture ?? this.fallbackPhoneTex });
    D.push(this.phoneScreenMat);
    const scr = new THREE.Mesh(scrGeo, this.phoneScreenMat);
    scr.position.z = -0.0062;
    scr.rotation.y = Math.PI; // single-sided, toward Lotty, unmirrored from his side
    this.phoneGroup.add(scr);
    scene.add(this.phoneGroup);

    camera.position.set(-2.6, 1.75, 5.0);
    camera.lookAt(0, 1.4, 0);
  }

  onAssetsChanged(assets: AssetStore): void {
    this.phoneScreenMat.map = assets.videoTexture ?? this.fallbackPhoneTex;
    this.phoneScreenMat.needsUpdate = true;
    this.lotty.rebuildVisual(this.maxAniso);
  }

  update(song: SongState, dt: number, assets: AssetStore, cameraMode: CameraMode = 'sequence'): LensSettings {
    const t = song.time;
    const targetTex = assets.videoTexture ?? this.fallbackPhoneTex;
    if (this.phoneScreenMat.map !== targetTex) {
      this.phoneScreenMat.map = targetTex;
      this.phoneScreenMat.needsUpdate = true;
    }
    if (!assets.videoTexture) this.drawFallbackPhoneScreen(song);

    const rec = smoothstep(50, 72, t);
    const shock = smoothstep(74.2, 77.6, t) * (1 - smoothstep(83.5, 94.0, t));
    const lower = smoothstep(191.5, 201.0, t);
    const hold = 1 - lower * 0.78; // arms drop, phone stays in his right hand

    this.lotty.setPose(
      {
        phoneHold: hold,
        headPitchDeg: (THREE.MathUtils.lerp(17, 8, rec) * (1 - shock) + shock * -3) * (1 - lower),
        eyeClosed: shock > 0.2 ? -0.32 * shock : THREE.MathUtils.lerp(0.28, 0.04, rec) * (1 - lower),
        browExpr: clamp01(rec * 0.35 + shock * 0.95),
        jawDeg: shock * 12,
        screenReflect: clamp01((0.12 + shock * 0.25) * (1 - lower)),
        breath: song.isSilence ? 0 : 0.22 + song.beatPulse * 0.3 + shock * 0.25,
        clipKind: 'standingIdle',
        stripHorizontalRootMotion: true,
      },
      song.isSilence ? 0 : dt,
    );

    // Phone from the measured hands: between the wrists while watching,
    // settling into the right hand as he lowers it for the direct look.
    const hl = this.lotty.getBoneWorldPosition('hand_l', this._hl);
    const hr = this.lotty.getBoneWorldPosition('hand_r', this._hr);
    if (hl && hr) {
      this._mid.addVectors(hl, hr).multiplyScalar(0.5);
      this._mid.y += 0.025; this._mid.z += 0.035;
      const inRight = this._look.set(hr.x + 0.01, hr.y - 0.02, hr.z + 0.05);
      this.phoneGroup.position.lerpVectors(this._mid, inRight, lower);
    } else {
      this.phoneGroup.position.set(-0.02, 1.44 - lower * 0.35, 0.38);
    }
    this.phoneGroup.rotation.set(
      THREE.MathUtils.lerp(0.38 + shock * 0.08, 0.9, lower),
      THREE.MathUtils.lerp(0.05, -0.35, lower),
      THREE.MathUtils.lerp(0, 0.5, lower),
    );

    // Actual screen centre this frame (the -Z face of the live phone), so
    // anchored shots track the hands rather than a remembered coordinate.
    this._screen.set(0, 0, -0.0062).applyEuler(this.phoneGroup.rotation).add(this.phoneGroup.position);
    this.screenHold = 0;
    const mm = cameraMode === 'one-take' ? this.oneTake(t) : this.sequence(t);
    // Handheld operator: breathing sway + small late reframe, never chaos.
    // At 300mm the full sway would throw the phone ~10% of frame width, so
    // a punched-in hold keeps only the operator's small corrections
    // (~4mm of look drift, ~2% of frame) — alive, but you can watch it.
    const sway = 1 - this.screenHold * 0.82;
    if (!song.isSilence) {
      this.camera.position.x += (Math.sin(t * 1.7) * 0.018 + Math.sin(t * 0.62) * 0.03) * sway;
      this.camera.position.y += Math.sin(t * 2.3 + 1.2) * 0.012 * sway;
      this._look.x += Math.sin(t * 1.25 - 0.7) * 0.02 * sway;
      this._look.y += Math.cos(t * 1.8 - 0.5) * 0.012 * sway;
    }
    this.camera.lookAt(this._look);
    if (!song.isSilence) this.camera.rotation.z += Math.sin(t * 1.1) * 0.006 * (1 - this.screenHold * 0.5);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    return {
      cameraOverride: true,
      // Focus rides the screen itself while punched in; aperture drops to
      // zero (it was already under the post pass's 0.22 bokeh threshold),
      // so the video, bezel and fingers are all sharp at 300mm.
      focusDistance: THREE.MathUtils.lerp(
        this.camera.position.distanceTo(this._look),
        this.camera.position.distanceTo(this._screen),
        this.screenHold,
      ),
      aperture: 0.08 * (1 - this.screenHold),
      exposure: 1.0,
    };
  }

  private sequence(t: number): number {
    const s = SHOTS.find((x) => t >= x.t0 && t < x.t1) ?? SHOTS[SHOTS.length - 1];
    const u = clamp01((t - s.t0) / (s.t1 - s.t0));
    const e = u * u * (3 - 2 * u);
    this.camera.position.set(
      THREE.MathUtils.lerp(s.posA[0], s.posB[0], e),
      THREE.MathUtils.lerp(s.posA[1], s.posB[1], e),
      THREE.MathUtils.lerp(s.posA[2], s.posB[2], e),
    );
    this._look.set(
      THREE.MathUtils.lerp(s.lookA[0], s.lookB[0], e),
      THREE.MathUtils.lerp(s.lookA[1], s.lookB[1], e),
      THREE.MathUtils.lerp(s.lookA[2], s.lookB[2], e),
    );
    if (s.anchorPhone) {
      // Offsets, not world points: ride the phone the hand bones are
      // holding, and look at its screen. Breathing and idle sway move the
      // camera with the phone, so an 8s telephoto hold cannot drift off it.
      this.camera.position.add(this.phoneGroup.position);
      this._look.copy(this._screen);
    }
    let mm = THREE.MathUtils.lerp(s.mmA, s.mmB, e);
    if (s.crashAt !== undefined && s.crashMm) {
      mm = crashZoomMm(t, mm, s.crashAt, s.crashMm, s.holdUntil, s.outMm);
      if (t > s.crashAt && !s.anchorPhone) { // operator recenters, slightly late
        const r = clamp01((t - s.crashAt - 0.15) / 0.6);
        this._look.lerp(this._tmp.set(s.lookB[0], s.lookB[1], s.lookB[2]), r * 0.85);
      }
    }
    if (s.anchorPhone) this.screenHold = clamp01((mm - 120) / 160);
    return mm;
  }

  private oneTake(t: number): number {
    let a = ONE_TAKE[0], b = ONE_TAKE[ONE_TAKE.length - 1];
    for (let i = 0; i < ONE_TAKE.length - 1; i++)
      if (t >= ONE_TAKE[i].t && t <= ONE_TAKE[i + 1].t) { a = ONE_TAKE[i]; b = ONE_TAKE[i + 1]; break; }
    const u = clamp01((t - a.t) / Math.max(0.001, b.t - a.t));
    const e = u * u * (3 - 2 * u);
    // Arc around him instead of cutting through his body
    const angA = Math.atan2(a.pos[0], a.pos[2]), angB = Math.atan2(b.pos[0], b.pos[2]);
    let d = angB - angA;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const ang = angA + d * e;
    const rad = THREE.MathUtils.lerp(Math.hypot(a.pos[0], a.pos[2]), Math.hypot(b.pos[0], b.pos[2]), e);
    this.camera.position.set(Math.sin(ang) * rad, THREE.MathUtils.lerp(a.pos[1], b.pos[1], e), Math.cos(ang) * rad);
    this._look.set(
      THREE.MathUtils.lerp(a.look[0], b.look[0], e),
      THREE.MathUtils.lerp(a.look[1], b.look[1], e),
      THREE.MathUtils.lerp(a.look[2], b.look[2], e),
    );
    let mm = THREE.MathUtils.lerp(a.mm, b.mm, e);
    // Behind him (34-54): re-anchor the nominal arc to the live phone —
    // camera shifted by however far the real phone is from PHONE_LOOK, look
    // eased onto the actual screen — then the same comedic hold as the
    // sequence, so the one-take gets to watch the video too: crash 38.5 ->
    // 315mm, hold 38.92-46.8 (~7.9s), crash out to 90mm by 47.3, which is
    // where the 54s key already sits, so the take never jumps.
    const anchor = smoothstep(34, 37, t) * (1 - smoothstep(51, 54, t));
    if (anchor > 0) {
      this._tmp.copy(this.phoneGroup.position).sub(this._mid.set(...PHONE_LOOK));
      this.camera.position.addScaledVector(this._tmp, anchor);
      this._look.lerp(this._screen, anchor);
      if (t >= 38.5) mm = crashZoomMm(t, mm, 38.5, 315, 46.8, 90);
      this.screenHold = anchor * clamp01((mm - 120) / 160);
    }
    for (const ct of [76.8, 203]) { // shock + deadpan punch-ins, continuous take
      const c = clamp01((t - ct) / 0.42) * (1 - clamp01((t - ct - 7) / 3));
      mm += c * 22;
    }
    return mm;
  }

  private drawFallbackPhoneScreen(song: SongState): void {
    const ctx = this.fallbackPhoneCtx;
    ctx.fillStyle = '#141a24'; ctx.fillRect(0, 0, 256, 144);
    const g = ctx.createRadialGradient(128, 66, 6, 128, 66, 110);
    g.addColorStop(0, `rgba(210,228,255,${0.45 + song.intensity * 0.4})`);
    g.addColorStop(1, 'rgba(16,22,36,1)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 144);
    this.fallbackPhoneTex.needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}
