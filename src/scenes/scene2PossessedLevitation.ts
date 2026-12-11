import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { CENTERED_SUPINE_HALF_LEN, ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDarkWoodPlankTextures,
} from '../engine/proceduralTextures';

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

    scene.background = new THREE.Color(0x141821);
    scene.fog = new THREE.FogExp2(0x141821, 0.03);

    const woodTex = createDarkWoodPlankTextures(this.maxAniso, 4, 4);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(woodTex.map, woodTex.bumpMap, shadowTex);

    this.hemiLight = new THREE.HemisphereLight(0xb8c8e2, 0x2c2722, 0.92);
    scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xf3ece0, 1.6);
    this.keyLight.position.set(2.2, 3.8, 3.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    // Strong cool moonlight key/rim replacing warm lamp cleanly at 1:18
    this.moonLight = new THREE.DirectionalLight(0xb8d0f4, 1.45);
    this.moonLight.position.set(-2.4, 3.8, -1.8);
    scene.add(this.moonLight);

    this.fillLight = new THREE.DirectionalLight(0xdce6f6, 0.85);
    this.fillLight.position.set(0.5, 2.2, 3.6);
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
      color: 0x282b32,
      roughness: 0.86,
      metalness: 0.04,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0x261d17,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.014,
      roughness: 0.68,
      metalness: 0.06,
    });
    const velvetMat = new THREE.MeshStandardMaterial({
      color: 0x14171d,
      roughness: 0.94,
    });
    const darkSheetMat = new THREE.MeshStandardMaterial({
      color: 0x2a2c31,
      roughness: 0.86,
      side: THREE.DoubleSide,
    });
    const pillowMat = new THREE.MeshStandardMaterial({
      color: 0x3b3d42,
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
    const paneMat = new THREE.MeshBasicMaterial({ color: 0x263244 });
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
    const cordMat = new THREE.MeshStandardMaterial({ color: 0xe6e7eb, roughness: 0.4 });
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
    this.chairGroup.position.set(1.55, 0, -1.1);
    this.chairGroup.rotation.y = -0.52;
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
      this.scene.fog = new THREE.FogExp2(0x101319, 0.036);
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

    const archDeg = song.isSilence
      ? 0
      : twitch * 12 +
        preLiftCreep * 60 +
        song.firstLiftFactor * 20 +
        secondBuild * 28 +
        song.climaxFactor * 44 +
        song.valleyFactor * 18 +
        song.surgeFactor * 30;

    // Very slow ominous yaw + final surge head turn toward camera
    const slowFloatTurn = song.isSilence ? 0 : Math.sin(t * 0.32) * 0.14 * clamp01(liftHeight);
    const finalHeadTurn = song.surgeFactor * 28;

    this.supineOuter.position.set(0, 0.72 + liftHeight, -0.35);
    this.supineOuter.rotation.set(0, slowFloatTurn, 0);

    this.man.setPose(
      {
        supineAmount: 0,
        spineArchDeg: archDeg,
        kneeBendDeg: clamp01(archDeg / 60) * 42,
        armHangFactor: clamp01(liftHeight / 1.3) * 0.85,
        headPitchDeg: -archDeg * 0.42,
        headYawDeg: finalHeadTurn,
        breath: song.isSilence ? 0 : 0.35 + song.beatPulse * 0.5,
        brightness: 0.88 + 0.12 * (1 - song.peakWindowFactor),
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
    this.sheetCorner.position.y = 0.602 + floatDetail * 0.14;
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
    this.chairGroup.rotation.set(-furnLift * 0.1, -0.52, -furnLift * 0.14);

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
      ? 0.52
      : clamp01(1 - song.firstLiftFactor * 0.45 - song.peakWindowFactor * 0.95 - song.surgeFactor * 0.5);

    this.lampLight.intensity = 2.25 * lightLevel;
    this.keyLight.intensity = 1.55 * (0.42 + 0.58 * lightLevel);
    this.hemiLight.intensity = 0.78 * (0.55 + 0.45 * lightLevel);
    this.moonLight.intensity = 1.15 + (1 - lightLevel) * 1.1;
    this.fillLight.intensity = 0.65 + (1 - lightLevel) * 0.35;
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

    // One-Take camera: if SPZ loaded, stay strictly near capture point (0, captureHeight, 0) with slow small moves
    if (cameraMode === 'one-take') {
      const shake = song.isSilence ? 0 : song.beatPulse * 0.014;
      if (hasSpz) {
        const capY = assets.status.roomCaptureHeight;
        const swayX = Math.sin(t * 0.22) * 0.18;
        const swayY = Math.cos(t * 0.18) * 0.08 + liftHeight * 0.08;
        const swayZ = 0.18 - song.climaxFactor * 0.22;
        this.camera.position.set(swayX + shake, capY + swayY, swayZ);
        this.camera.lookAt(0, 0.82 + liftHeight * 0.45, -0.45);
      } else {
        const push = song.climaxFactor * 0.42 + song.surgeFactor * 0.2;
        this.camera.position.set(
          1.62 - push * 0.32 + shake,
          1.55 + liftHeight * 0.26,
          2.95 - push,
        );
        this.camera.lookAt(0, 0.82 + liftHeight * 0.46, -0.35);
      }
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.supineOuter.position),
      aperture: 0.18,
      exposure: 1.08 + lightLevel * 0.24,
    };
  }

  dispose(): void {
    if (this.currentAssets?.roomSplat && this.currentAssets.roomSplat.parent) {
      this.currentAssets.roomSplat.parent.remove(this.currentAssets.roomSplat);
    }
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}
