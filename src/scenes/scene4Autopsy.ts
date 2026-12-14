import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { BAR_INTERVAL, SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { CENTERED_SUPINE_HALF_LEN, ManActor, idleRootYawRad } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createPolaroidDossierTexture,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedScuffedTileTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addBaseboardBox,
  addCryoMorgueWallBay,
  addElectricalOutlet,
  addFloorCable,
  addIndustrialPumpTower,
  addLedStrip,
  addServerTelemetryRack,
  addSurgicalCart,
  addWallTelemetryScreen,
  getSharedFuturisticPanelTextures,
} from '../engine/roomDetails';

interface HologramOrgan {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  riseTime: number;
  targetOffset: THREE.Vector3;
  peakHeight: number;
  isHeart: boolean;
}

const HOLO_VERT = `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const HOLO_FRAG = `
  uniform float uOpacity;
  uniform float uPulse;
  uniform vec3 uColor;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewPos);
    float fresnel = pow(1.0 - abs(dot(n, v)), 1.9);
    float scan = 0.88 + 0.12 * sin(vLocalPos.y * 85.0);
    vec3 col = uColor * (0.45 + 0.75 * fresnel + uPulse * 0.25) * scan;
    float alpha = clamp((0.16 + 0.78 * fresnel) * uOpacity, 0.0, 0.92);
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

function createHoloMat(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0 },
      uPulse: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: HOLO_VERT,
    fragmentShader: HOLO_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export class AutopsySimulation implements RoomSimulation {
  public readonly id = 4;

  private camera!: THREE.PerspectiveCamera;
  private patient!: ManActor;
  private supineOuter = new THREE.Group();
  private supineWrapper = new THREE.Group();
  private watchers: { actor: ManActor; shadow: THREE.Mesh; basePos: THREE.Vector3; leaveStart: number }[] = [];
  private organs: HologramOrgan[] = [];
  private lampPivot!: THREE.Group;
  private scanBar!: THREE.Mesh;
  private ecgCanvas!: HTMLCanvasElement;
  private ecgCtx!: CanvasRenderingContext2D;
  private ecgTex!: THREE.CanvasTexture;
  private sheetDrape!: THREE.Mesh;
  private mistMesh!: THREE.Points;
  private surgicalSpot!: THREE.SpotLight;
  private surgicalTarget = new THREE.Object3D();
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

    // Cold green-black futuristic morgue atmosphere (DARK, no clinical white)
    scene.background = new THREE.Color(0x050e0c);
    scene.fog = new THREE.FogExp2(0x050e0c, 0.088);

    const dossierTex = createPolaroidDossierTexture(this.maxAniso);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(dossierTex, shadowTex);

    // Low cold morgue ambient + faint green-teal floor bounce so room reads in deep shadow
    const hemi = new THREE.HemisphereLight(0x4b746b, 0x050b09, 0.34);
    scene.add(hemi);

    const rimBounce = new THREE.DirectionalLight(0x28d6b4, 0.28);
    rimBounce.position.set(-2.8, 1.4, -2.5);
    scene.add(rimBounce);

    // ONE surgical light overhead slicing down onto the patient & steel table
    this.surgicalTarget.position.set(0, 0.85, 0);
    scene.add(this.surgicalTarget);
    this.surgicalSpot = new THREE.SpotLight(0xeefcf8, 28, 12, Math.PI * 0.26, 0.48, 1.35);
    this.surgicalSpot.position.set(0, 3.14, 0.08);
    this.surgicalSpot.target = this.surgicalTarget;
    this.surgicalSpot.castShadow = true;
    this.surgicalSpot.shadow.mapSize.set(1024, 1024);
    this.surgicalSpot.shadow.bias = -0.0004;
    scene.add(this.surgicalSpot);

    const brushed = getSharedBrushedMetalTextures(this.maxAniso);
    const panelSet = getSharedFuturisticPanelTextures(this.maxAniso);
    const tileSet = getSharedScuffedTileTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();

    // Cold green-black futuristic modular bulkhead walls & wet dark terrazzo floor
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x1b2e2a,
      map: panelSet.map,
      bumpMap: panelSet.bumpMap,
      roughnessMap: panelSet.roughnessMap,
      bumpScale: 0.012,
      roughness: 0.56,
      metalness: 0.32,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x182724,
      map: tileSet.map,
      roughnessMap: tileSet.roughnessMap,
      bumpMap: tileSet.bumpMap,
      bumpScale: 0.009,
      roughness: 0.2,
      metalness: 0.28,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d4a,
      roughness: 0.36,
      metalness: 0.72,
    });
    const darkRubberMat = new THREE.MeshStandardMaterial({
      color: 0x0d1514,
      roughness: 0.84,
      metalness: 0.08,
    });
    this.disposables.push(wallMat, floorMat, trimMat, darkRubberMat);

    const floorGeo = new THREE.PlaneGeometry(16, 16);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const ceiling = new THREE.Mesh(floorGeo, wallMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 4.5;
    scene.add(ceiling);

    const backWallGeo = new THREE.PlaneGeometry(16, 6.5);
    const backWall = new THREE.Mesh(backWallGeo, wallMat);
    backWall.position.set(0, 3.25, -4.4);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(14, 6.5);
    const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-4.8, 3.25, 0);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(4.8, 3.25, 0);
    rightWall.receiveShadow = true;
    scene.add(rightWall);

    // Structural dark steel wall ribs, ceiling surgical gantry frame & glowing chromatic LED strips
    const ribGeo = new THREE.BoxGeometry(0.11, 6.2, 0.09);
    [-3.6, -1.6, 0, 1.6, 3.6].forEach((rx, idx) => {
      const rib = new THREE.Mesh(ribGeo, trimMat);
      rib.position.set(rx, 3.1, -4.36);
      scene.add(rib);
      addLedStrip(scene, 0.022, 3.8, 0.024, rx, 2.25, -4.3, idx % 2 === 0 ? 0x26f2ca : 0xd648ff);
    });
    // Horizontal glowing chromatic LED cove strips along back & side walls + ceiling ribs
    addLedStrip(scene, 9.4, 0.024, 0.024, 0, 0.17, -4.34, 0x24efc6);
    addLedStrip(scene, 9.4, 0.024, 0.024, 0, 4.38, -4.34, 0x20d6b8);
    for (const sx of [-1, 1]) {
      addLedStrip(scene, 0.024, 0.024, 11.5, sx * 4.74, 0.17, -0.4, 0x24efc6, 0, 0, 0, false);
      addLedStrip(scene, 0.024, 0.024, 11.5, sx * 4.74, 4.38, -0.4, 0xd648ff, 0, 0, 0, false);
      addLedStrip(scene, 0.022, 3.6, 0.024, sx * 4.74, 2.2, -2.6, 0x26f2ca, 0, -sx * Math.PI / 2);
      addLedStrip(scene, 0.022, 3.6, 0.024, sx * 4.74, 2.2, 1.4, 0xd648ff, 0, -sx * Math.PI / 2);
    }

    // Back & side wall futuristic cryo morgue drawer bays, wall telemetry screens & cooling towers
    // (kept clear of watcher exit lane z = -1.6..-2.2 near x = ±2.2..±4.6)
    addCryoMorgueWallBay(scene, -2.6, 0, -4.25, 0, 0x26f2ca, 0xd848ff);
    addCryoMorgueWallBay(scene, 2.6, 0, -4.25, 0, 0x26f2ca, 0xd848ff);
    addWallTelemetryScreen(scene, -0.78, 2.08, -4.34, 0, 1.05, 0.64, '#2af2ca', '#d848ff');
    addWallTelemetryScreen(scene, 0.78, 2.08, -4.34, 0, 1.05, 0.64, '#d848ff', '#2af2ca');
    addCryoMorgueWallBay(scene, -4.64, 0, 0.45, Math.PI / 2, 0x26f2ca, 0xd848ff);
    addCryoMorgueWallBay(scene, 4.64, 0, 0.45, -Math.PI / 2, 0x26f2ca, 0xd848ff);
    addWallTelemetryScreen(scene, -4.74, 1.92, -1.8, Math.PI / 2, 0.92, 0.54, '#2af2ca', '#39a0ff');
    addWallTelemetryScreen(scene, 4.74, 1.92, -1.8, -Math.PI / 2, 0.92, 0.54, '#d848ff', '#2af2ca');

    addIndustrialPumpTower(scene, -4.2, 0, -3.55, 0.45, 0x24efc6);
    addIndustrialPumpTower(scene, 4.2, 0, -3.55, -0.45, 0xd848ff);
    addServerTelemetryRack(scene, -4.22, 0, 2.35, Math.PI / 2, 0x24efc6, 0xd848ff);
    addServerTelemetryRack(scene, 4.22, 0, 2.35, -Math.PI / 2, 0xd848ff, 0x24efc6);
    addSurgicalCart(scene, -2.75, 0, 1.05, 0.48, 0x26f2ca);
    addSurgicalCart(scene, 2.85, 0, -0.75, -0.62, 0xd848ff);

    // Anti-fatigue ribbed rubber surgical mat beneath the autopsy table
    const floorMatPadGeo = new THREE.BoxGeometry(2.85, 0.018, 1.38);
    const floorMatPad = new THREE.Mesh(floorMatPadGeo, darkRubberMat);
    floorMatPad.position.set(0, 0.009, 0);
    floorMatPad.receiveShadow = true;
    scene.add(floorMatPad);
    this.disposables.push(floorMatPadGeo);

    const baseGeo = new THREE.BoxGeometry(16, 0.14, 0.08);
    const baseboard = new THREE.Mesh(baseGeo, trimMat);
    baseboard.position.set(0, 0.07, -4.37);
    scene.add(baseboard);

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const backGrime = new THREE.Mesh(new THREE.PlaneGeometry(10, 0.6), grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.003, -4.08);
    scene.add(backGrime);
    for (const sx of [-1, 1]) {
      addBaseboardBox(scene, 0.06, 0.14, 14, sx * 4.77, 0.07, 0, 0, 0x233330, this.disposables);
      addElectricalOutlet(scene, sx * 4.78, 0.42, -1.4, -sx * Math.PI / 2);
      addAirVent(scene, sx * 4.78, 3.25, -1.8, -sx * Math.PI / 2, 1.2);
    }
    addElectricalOutlet(scene, -2.1, 0.45, -4.38, 0);
    addElectricalOutlet(scene, 2.2, 0.45, -4.38, 0);
    addAirVent(scene, 0, 3.65, -4.38, 0, 1.35);
    addFloorCable(
      scene,
      [
        [-2.1, 0.014, -4.32],
        [-1.95, 0.012, -3.2],
        [-1.55, 0.012, -2.2],
        [-1.35, 0.012, -1.2],
      ],
      0.014,
      this.disposables,
    );
    addFloorCable(
      scene,
      [
        [4.1, 0.014, -3.35],
        [3.2, 0.012, -1.8],
        [2.75, 0.012, -0.75],
      ],
      0.012,
      this.disposables,
    );
    addFloorCable(
      scene,
      [
        [-4.1, 0.014, 2.1],
        [-3.2, 0.012, 1.45],
        [-2.65, 0.012, 1.0],
      ],
      0.012,
      this.disposables,
    );
    this.disposables.push(grimeMat, backGrime.geometry);

    // Swinging overhead surgical lamp arm + brushed steel luminaire + chromatic ring + volumetric beam
    const steelMat = new THREE.MeshPhysicalMaterial({
      color: 0x899996,
      roughnessMap: brushed.roughnessMap,
      bumpMap: brushed.bumpMap,
      bumpScale: 0.005,
      metalness: 0.92,
      roughness: 0.24,
      anisotropy: 0.65,
    });
    this.lampPivot = new THREE.Group();
    this.lampPivot.position.set(0, 4.4, 0);
    const rodGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.15, 12);
    const rod = new THREE.Mesh(rodGeo, steelMat);
    rod.position.y = -0.575;
    this.lampPivot.add(rod);

    const lampDomeGeo = new THREE.CylinderGeometry(0.55, 0.72, 0.14, 32);
    const lampDome = new THREE.Mesh(lampDomeGeo, steelMat);
    lampDome.position.set(0, -1.16, 0);
    lampDome.castShadow = true;
    this.lampPivot.add(lampDome);

    const lampFaceMat = new THREE.MeshBasicMaterial({ color: 0xeafcf7 });
    const lampFaceGeo = new THREE.CircleGeometry(0.66, 32);
    const lampFace = new THREE.Mesh(lampFaceGeo, lampFaceMat);
    lampFace.rotation.x = Math.PI / 2;
    lampFace.position.set(0, -1.235, 0);
    this.lampPivot.add(lampFace);

    const lampLedRingGeo = new THREE.TorusGeometry(0.73, 0.015, 10, 36);
    const lampLedRingMat = new THREE.MeshBasicMaterial({ color: 0x26f2ca });
    const lampLedRing = new THREE.Mesh(lampLedRingGeo, lampLedRingMat);
    lampLedRing.rotation.x = Math.PI / 2;
    lampLedRing.position.set(0, -1.22, 0);
    this.lampPivot.add(lampLedRing);

    const beamGeo = new THREE.CylinderGeometry(0.64, 1.48, 2.38, 32, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x8efae4,
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamCone = new THREE.Mesh(beamGeo, beamMat);
    beamCone.position.set(0, -2.42, 0);
    this.lampPivot.add(beamCone);
    this.disposables.push(lampLedRingGeo, lampLedRingMat, beamGeo, beamMat);
    scene.add(this.lampPivot);

    // Stainless steel autopsy table centered at origin
    const tableGroup = new THREE.Group();
    const topGeo = new THREE.BoxGeometry(2.25, 0.07, 0.88);
    const pedGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.82, 20);
    const baseGeo2 = new THREE.BoxGeometry(0.95, 0.05, 0.56);

    const top = new THREE.Mesh(topGeo, steelMat);
    top.position.y = 0.85;
    top.castShadow = true;
    top.receiveShadow = true;
    tableGroup.add(top);

    const ped = new THREE.Mesh(pedGeo, steelMat);
    ped.position.y = 0.43;
    ped.castShadow = true;
    tableGroup.add(ped);

    const base = new THREE.Mesh(baseGeo2, steelMat);
    base.position.y = 0.025;
    base.receiveShadow = true;
    tableGroup.add(base);

    const tShGeo = new THREE.PlaneGeometry(2.4, 1.25);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    const tableShadow = new THREE.Mesh(tShGeo, shMat);
    tableShadow.rotation.x = -Math.PI / 2;
    tableShadow.position.y = 0.004;
    tableGroup.add(tableShadow);
    scene.add(tableGroup);

    // Dark cold surgical drape across lower torso/legs of supine patient
    const drapeGeo = new THREE.BoxGeometry(0.96, 0.09, 0.68);
    const drapeMat = new THREE.MeshStandardMaterial({
      color: 0x1a312e,
      roughness: 0.88,
    });
    this.sheetDrape = new THREE.Mesh(drapeGeo, drapeMat);
    this.sheetDrape.position.set(0.32, 0.92, 0);
    this.sheetDrape.castShadow = true;
    this.sheetDrape.receiveShadow = true;
    scene.add(this.sheetDrape);

    // Side trolley with taped Polaroids (zero text)
    const sideTable = new THREE.Group();
    sideTable.position.set(1.68, 0, 0.25);
    sideTable.rotation.y = -0.35;
    const stTopGeo = new THREE.BoxGeometry(0.78, 0.04, 0.52);
    const stLegGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.76, 10);
    const stTop = new THREE.Mesh(stTopGeo, steelMat);
    stTop.position.y = 0.76;
    stTop.castShadow = true;
    stTop.receiveShadow = true;
    sideTable.add(stTop);
    [
      [-0.34, -0.21],
      [0.34, -0.21],
      [-0.34, 0.21],
      [0.34, 0.21],
    ].forEach(([lx, lz]) => {
      const l = new THREE.Mesh(stLegGeo, steelMat);
      l.position.set(lx, 0.38, lz);
      l.castShadow = true;
      sideTable.add(l);
    });

    const folderGeo = new THREE.PlaneGeometry(0.46, 0.46);
    const folderMat = new THREE.MeshStandardMaterial({
      map: dossierTex,
      roughness: 0.8,
    });
    const folder = new THREE.Mesh(folderGeo, folderMat);
    folder.rotation.x = -Math.PI / 2;
    folder.position.set(-0.08, 0.783, 0);
    sideTable.add(folder);
    const tray = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.018, 0.28), steelMat);
    tray.position.set(0.24, 0.789, 0.02);
    sideTable.add(tray);
    const stShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.68), shMat);
    stShadow.rotation.x = -Math.PI / 2;
    stShadow.position.y = 0.004;
    sideTable.add(stShadow);
    scene.add(sideTable);
    this.disposables.push(tray.geometry, stShadow.geometry);

    // Bedside live ECG monitor cart facing camera (diegetic clinical telemetry, no screen labels)
    const monitorStand = new THREE.Group();
    monitorStand.position.set(-1.55, 0, -0.55);
    monitorStand.rotation.y = 0.28;
    const mPostGeo = new THREE.CylinderGeometry(0.02, 0.025, 1.38, 10);
    const mPost = new THREE.Mesh(mPostGeo, steelMat);
    mPost.position.y = 0.69;
    monitorStand.add(mPost);

    const mShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), shMat);
    mShadow.rotation.x = -Math.PI / 2;
    mShadow.position.y = 0.004;
    monitorStand.add(mShadow);
    const mGlowPool = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 1.1),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        color: 0x55d8b2,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    mGlowPool.rotation.x = -Math.PI / 2;
    mGlowPool.position.set(0, 0.006, 0.35);
    monitorStand.add(mGlowPool);
    this.disposables.push(mShadow.geometry, mGlowPool.geometry, mGlowPool.material);

    const mFrameGeo = new THREE.BoxGeometry(0.54, 0.36, 0.06);
    const mFrameMat = new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.45, metalness: 0.4 });
    const mFrame = new THREE.Mesh(mFrameGeo, mFrameMat);
    mFrame.position.set(0, 1.44, 0);
    monitorStand.add(mFrame);

    this.ecgCanvas = document.createElement('canvas');
    this.ecgCanvas.width = 256;
    this.ecgCanvas.height = 160;
    this.ecgCtx = this.ecgCanvas.getContext('2d')!;
    this.ecgTex = new THREE.CanvasTexture(this.ecgCanvas);
    this.ecgTex.colorSpace = THREE.SRGBColorSpace;
    const mScreenGeo = new THREE.PlaneGeometry(0.48, 0.3);
    const mScreenMat = new THREE.MeshBasicMaterial({ map: this.ecgTex });
    const mScreen = new THREE.Mesh(mScreenGeo, mScreenMat);
    mScreen.position.set(0, 1.44, 0.032);
    monitorStand.add(mScreen);
    scene.add(monitorStand);

    // Subtle hologram scan curtain bar sweeping head-to-toe over the autopsy table
    const scanGeo = new THREE.BoxGeometry(0.015, 0.72, 0.96);
    const scanMat = new THREE.MeshBasicMaterial({
      color: 0xaadfff,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.scanBar = new THREE.Mesh(scanGeo, scanMat);
    this.scanBar.position.set(0, 1.25, 0);
    scene.add(this.scanBar);
    this.disposables.push(
      mPostGeo,
      mFrameGeo,
      mFrameMat,
      mScreenGeo,
      mScreenMat,
      this.ecgTex,
      scanGeo,
      scanMat,
    );

    // Subtle clinical air mist/condensation drifting in light
    const mCount = 110;
    const mPos = new Float32Array(mCount * 3);
    for (let i = 0; i < mCount; i++) {
      mPos[i * 3] = (Math.sin(i * 11.7) * 0.5) * 5.2;
      mPos[i * 3 + 1] = 0.25 + ((i * 0.41) % 2.6);
      mPos[i * 3 + 2] = -2.2 + ((i * 0.79) % 4.5);
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    const mMat = new THREE.PointsMaterial({
      color: 0xdce4ee,
      size: 0.02,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.mistMesh = new THREE.Points(mGeo, mMat);
    scene.add(this.mistMesh);

    const wShGeo = new THREE.PlaneGeometry(0.85, 0.85);

    this.disposables.push(
      steelMat,
      lampFaceMat,
      folderMat,
      drapeMat,
      shMat,
      mMat,
      floorGeo,
      backWallGeo,
      sideWallGeo,
      ribGeo,
      baseGeo,
      rodGeo,
      lampDomeGeo,
      lampFaceGeo,
      topGeo,
      pedGeo,
      baseGeo2,
      tShGeo,
      drapeGeo,
      stTopGeo,
      stLegGeo,
      folderGeo,
      mGeo,
      wShGeo,
    );

    // Centered-pelvis supine patient aligned flat ON stainless table (head -X, feet +X, face +Y)
    this.supineWrapper.rotation.x = -Math.PI / 2;
    this.patient = new ManActor(assets, this.maxAniso);
    this.patient.root.position.set(0, -CENTERED_SUPINE_HALF_LEN, 0);
    this.supineWrapper.add(this.patient.root);
    this.supineOuter.rotation.set(0, Math.PI / 2, 0);
    this.supineOuter.position.set(0, 1.015, 0);
    this.supineOuter.add(this.supineWrapper);
    scene.add(this.supineOuter);

    // Silent watchers facing the autopsy table in background (leave one by one in valley until one remains)
    const watcherSpecs = [
      { x: -1.85, z: -1.75, yaw: 0.45, leaveStart: 128 },
      { x: -0.65, z: -2.05, yaw: 0.14, leaveStart: 142 },
      { x: 0.65, z: -2.05, yaw: -0.14, leaveStart: 158 },
      { x: 1.85, z: -1.75, yaw: -0.45, leaveStart: 999 }, // One remains
    ];
    watcherSpecs.forEach((ws, idx) => {
      const w = new ManActor(assets, this.maxAniso, { usePerfTier: true });
      w.root.position.set(ws.x, 0, ws.z);
      w.root.rotation.y = ws.yaw + idleRootYawRad(400 + idx, 5);
      scene.add(w.root);

      const shadow = new THREE.Mesh(wShGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(ws.x, 0.004, ws.z);
      scene.add(shadow);

      this.watchers.push({
        actor: w,
        shadow,
        basePos: new THREE.Vector3(ws.x, 0, ws.z),
        leaveStart: ws.leaveStart,
      });
    });

    this.buildHologramOrgans(scene);

    camera.position.set(0.35, 1.78, 3.45);
    camera.lookAt(0.05, 1.05, 0);
  }

  private buildHologramOrgans(scene: THREE.Scene): void {
    const specs = [
      { name: 'stomach', riseBar: 4, x: 0.06, z: 0.08, peakY: 1.52, color: 0xa4c9d8, isHeart: false },
      { name: 'liver', riseBar: 10, x: 0.02, z: -0.14, peakY: 1.65, color: 0x9ec0d4, isHeart: false },
      { name: 'kidneys', riseBar: 16, x: 0.14, z: 0.0, peakY: 1.48, color: 0xb2d2e0, isHeart: false },
      { name: 'lungs', riseBar: 22, x: -0.18, z: 0.0, peakY: 1.78, color: 0xb8d9e8, isHeart: false },
      { name: 'brain', riseBar: 27, x: -0.56, z: 0.0, peakY: 1.7, color: 0xc2e2ef, isHeart: false },
      { name: 'heart', riseBar: 32, x: -0.18, z: 0.04, peakY: 2.04, color: 0xd9f0fa, isHeart: true },
    ];

    specs.forEach((sp) => {
      const group = new THREE.Group();
      const mat = createHoloMat(sp.color);
      this.disposables.push(mat);

      if (sp.name === 'heart') {
        const mainGeo = new THREE.SphereGeometry(0.115, 22, 18);
        mainGeo.scale(0.9, 1.22, 0.82);
        const main = new THREE.Mesh(mainGeo, mat);
        main.rotation.z = 0.28;
        group.add(main);
        const aortaGeo = new THREE.TorusGeometry(0.065, 0.022, 10, 20, Math.PI * 1.1);
        const aorta = new THREE.Mesh(aortaGeo, mat);
        aorta.position.set(0.01, 0.13, 0);
        group.add(aorta);
        const ringGeo = new THREE.TorusGeometry(0.19, 0.004, 8, 36);
        const ring = new THREE.Mesh(ringGeo, mat);
        ring.rotation.x = Math.PI / 2;
        group.add(ring);
        this.disposables.push(mainGeo, aortaGeo, ringGeo);
      } else if (sp.name === 'lungs') {
        const lobeGeo = new THREE.SphereGeometry(0.095, 18, 16);
        lobeGeo.scale(0.82, 1.45, 0.78);
        const left = new THREE.Mesh(lobeGeo, mat);
        left.position.set(0, 0, -0.095);
        const right = new THREE.Mesh(lobeGeo, mat);
        right.position.set(0, 0, 0.095);
        const tracheaGeo = new THREE.CylinderGeometry(0.016, 0.018, 0.16, 12);
        const trachea = new THREE.Mesh(tracheaGeo, mat);
        trachea.position.y = 0.12;
        group.add(left, right, trachea);
        this.disposables.push(lobeGeo, tracheaGeo);
      } else if (sp.name === 'brain') {
        const hemiGeo = new THREE.SphereGeometry(0.085, 20, 16);
        hemiGeo.scale(1.18, 0.88, 0.75);
        const lH = new THREE.Mesh(hemiGeo, mat);
        lH.position.z = -0.042;
        const rH = new THREE.Mesh(hemiGeo, mat);
        rH.position.z = 0.042;
        group.add(lH, rH);
        this.disposables.push(hemiGeo);
      } else if (sp.name === 'kidneys') {
        const kGeo = new THREE.CapsuleGeometry(0.036, 0.055, 8, 12);
        const k1 = new THREE.Mesh(kGeo, mat);
        k1.position.z = -0.09;
        const k2 = new THREE.Mesh(kGeo, mat);
        k2.position.z = 0.09;
        group.add(k1, k2);
        this.disposables.push(kGeo);
      } else {
        const orgGeo = new THREE.SphereGeometry(0.088, 18, 14);
        orgGeo.scale(1.25, 0.75, 0.85);
        group.add(new THREE.Mesh(orgGeo, mat));
        this.disposables.push(orgGeo);
      }

      group.position.set(sp.x, 1.0, sp.z);
      scene.add(group);
      this.organs.push({
        group,
        material: mat,
        riseTime: sp.riseBar * BAR_INTERVAL,
        targetOffset: new THREE.Vector3(sp.x, 1.0, sp.z),
        peakHeight: sp.peakY,
        isHeart: sp.isHeart,
      });
    });
  }

  onAssetsChanged(): void {
    this.patient.rebuildVisual(this.maxAniso);
    this.watchers.forEach((w) => w.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // 1. Quiet impossible anomaly: patient chest takes one deep involuntary breath at 1:18 + subtle hand opening at finale
    const suddenBreath = song.isSilence ? 0 : song.climaxFactor * 0.95 + song.beatPulse * 0.14;
    const handOpen = song.isSilence ? 0.85 : smoothstep(192, 206, t);

    this.patient.setPose(
      {
        supineAmount: 0,
        eyeClosed: 1,
        breath: suddenBreath,
        handOpen,
        clipKind: 'none',
      },
      0,
    );

    // Sweeping optical scanner bar across patient length + live ECG monitor waveform
    this.scanBar.position.x = song.isSilence ? 0 : Math.sin(t * 0.72) * 0.92;
    this.scanBar.visible = !song.isSilence;
    this.drawEcgWaveform(song);

    // Sheet edge gently breathes with air currents / patient breath
    this.sheetDrape.position.y = 0.92 + suddenBreath * 0.014;
    this.sheetDrape.rotation.z = song.isSilence ? 0 : Math.sin(t * 0.9) * 0.008;

    // 2. Overhead surgical light gently sways & sweeps focused beam across steel table
    if (!song.isSilence) {
      this.lampPivot.rotation.z = Math.sin(t * 0.55) * 0.028;
      this.lampPivot.rotation.x = Math.cos(t * 0.42) * 0.018;
      this.surgicalSpot.position.x = Math.sin(t * 0.55) * 0.09;
      this.surgicalTarget.position.x = -Math.sin(t * 0.55) * 0.12;
      this.mistMesh.rotation.y = t * 0.02;
    }

    // 3. Watchers stand in Standing Idle with phase offset, drifting out one by one in the valley until 1 stays
    for (let i = 0; i < this.watchers.length; i++) {
      const w = this.watchers[i];
      const leaveProg = smoothstep(w.leaveStart, w.leaveStart + 10, t);
      const slideX = w.basePos.x + (w.basePos.x < 0 ? -leaveProg * 3.8 : leaveProg * 3.8);
      w.actor.root.position.set(slideX, 0, w.basePos.z);
      w.shadow.position.set(slideX, 0.004, w.basePos.z);
      w.actor.root.visible = leaveProg < 0.98;
      w.shadow.visible = leaveProg < 0.98;

      w.actor.setPose(
        {
          headPitchDeg: 10 - song.climaxFactor * 6,
          breath: song.isSilence ? 0 : song.beatPulse * 0.25,
          clipKind: 'standingIdle',
          clipPhaseOffset: i * 1.1,
          idleSeed: 400 + i,
          idleAmount: 0.85,
          idleStyle: 'standing',
        },
        song.isSilence ? 0 : dt,
      );
    }

    // 4. Holograms
    const sinkOut = 1 - smoothstep(206, 222.2, t);
    for (let i = 0; i < this.organs.length; i++) {
      const org = this.organs[i];
      const riseEnv = smoothstep(org.riseTime, org.riseTime + 3.2, t) * sinkOut;
      const climaxBoost = org.isHeart ? song.climaxFactor * 0.42 : song.climaxFactor * 0.14;
      const surgeBoost = song.surgeFactor * (org.isHeart ? 0.16 : 0.08);
      const bob = song.isSilence ? 0 : Math.sin(t * 1.1 + i) * 0.018 * (1 - song.valleyFactor * 0.7);

      const y = THREE.MathUtils.lerp(0.98, org.peakHeight, riseEnv) + climaxBoost + surgeBoost + bob;
      org.group.position.set(org.targetOffset.x, y, org.targetOffset.z);

      const rotSpeed = song.isSilence ? 0 : song.valleyFactor > 0.5 ? 0.08 : 0.34;
      org.group.rotation.y = (t - org.riseTime) * rotSpeed + i * 0.9;

      const scale = org.isHeart
        ? 1.0 + song.climaxFactor * 0.32 + song.beatPulse * 0.06
        : 0.92 + riseEnv * 0.12;
      org.group.scale.setScalar(scale);

      org.material.uniforms.uOpacity.value = song.isSilence ? 0 : riseEnv;
      org.material.uniforms.uPulse.value = song.isSilence ? 0 : song.beatPulse;
      org.group.visible = !song.isSilence && riseEnv > 0.01;
    }

    if (cameraMode === 'one-take') {
      const push = song.climaxFactor * 0.95 + song.surgeFactor * 0.35;
      const cyc = Math.sin(t * ((Math.PI * 2) / 38) + 0.5) * 0.5 + 0.5; // robotic-crane lift cycle
      this.camera.position.set(0.35 + Math.sin(t * 0.11) * 1.5 - push * 0.25, 1.72 + cyc * 1.95 - push * 0.12, 3.45 + cyc * 0.7 - push);
      this.camera.lookAt(-0.1, 1.12 - cyc * 0.15 + song.climaxFactor * 0.38, 0);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.supineOuter.position),
      aperture: 0.16,
    };
  }

  private drawEcgWaveform(song: SongState): void {
    const ctx = this.ecgCtx;
    const w = 256;
    const h = 160;
    ctx.fillStyle = '#071014';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = song.climaxFactor > 0.35 ? '#d8f4ff' : '#4ec29b';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    const flatline = song.isSilence || song.peakWindowFactor > 0.75;
    for (let x = 0; x < w; x += 2) {
      const phase = ((x / w) * 2.2 + song.time * 1.1) % 1;
      let y = h * 0.56;
      if (!flatline) {
        const spike =
          Math.exp(-Math.pow((phase - 0.35) * 32, 2)) * 46 -
          Math.exp(-Math.pow((phase - 0.39) * 36, 2)) * 22 +
          Math.exp(-Math.pow((phase - 0.52) * 18, 2)) * 12;
        y -= spike * (0.45 + song.intensity * 0.75);
      }
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    this.ecgTex.needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.watchers = [];
    this.organs = [];
  }
}
