import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { CENTERED_SUPINE_HALF_LEN, ManActor, idleRootYawRad } from '../engine/characterRig';
import {
  createClinicalWhiteTexture,
  createContactShadowTexture,
  createMahoganyTexture,
  getSharedCornerGrimeTexture,
  getSharedScuffedTileTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';

export class FuneralSimulation implements RoomSimulation {
  public readonly id = 5;

  private camera!: THREE.PerspectiveCamera;
  private resurrected!: ManActor;
  private supineOuter = new THREE.Group();
  private supineWrapper = new THREE.Group();
  private mourners: ManActor[] = [];
  private casketLid!: THREE.Group;
  private bodyShadow!: THREE.Mesh;
  private bodyShadowMat!: THREE.MeshBasicMaterial;
  private candleFlames: { mesh: THREE.Mesh; light: THREE.PointLight; phase: number }[] = [];
  private keyLight!: THREE.DirectionalLight;
  private dustMesh!: THREE.Points;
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

    scene.background = new THREE.Color(0xcbd0d7);
    scene.fog = new THREE.Fog(0xcbd0d7, 7.5, 18);

    const whiteTex = createClinicalWhiteTexture(this.maxAniso);
    const woodTex = createMahoganyTexture(this.maxAniso);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(whiteTex.map, whiteTex.bumpMap, woodTex, shadowTex);

    const hemi = new THREE.HemisphereLight(0xeef2f7, 0x9aa0aa, 0.85);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    this.keyLight.position.set(1.8, 5.2, 3.8);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    const tileSet = getSharedScuffedTileTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();

    // Matte architectural chapel gallery with pilasters, ceiling beams & polished stone floor
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xd2d7de,
      map: whiteTex.map,
      bumpMap: whiteTex.bumpMap,
      bumpScale: 0.005,
      roughness: 0.84,
      metalness: 0.02,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xc9ced6,
      map: tileSet.map,
      roughnessMap: tileSet.roughnessMap,
      bumpMap: tileSet.bumpMap,
      bumpScale: 0.008,
      roughness: 0.28,
      metalness: 0.12,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xb0b6c0,
      roughness: 0.72,
    });
    this.disposables.push(floorMat);

    const floorGeo = new THREE.PlaneGeometry(16, 16);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const ceiling = new THREE.Mesh(floorGeo, whiteMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 6.2;
    scene.add(ceiling);

    const wallGeo = new THREE.PlaneGeometry(16, 7);
    const backWall = new THREE.Mesh(wallGeo, whiteMat);
    backWall.position.set(0, 3.5, -3.6);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(12, 7);
    const leftWall = new THREE.Mesh(sideWallGeo, whiteMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-4.6, 3.5, 0);
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, whiteMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(4.6, 3.5, 0);
    scene.add(rightWall);

    // Vertical pilasters, ceiling beams, baseboard molding & corner grime
    const pilasterGeo = new THREE.BoxGeometry(0.18, 6.8, 0.08);
    [-3.4, -1.7, 1.7, 3.4].forEach((px) => {
      const pil = new THREE.Mesh(pilasterGeo, trimMat);
      pil.position.set(px, 3.4, -3.56);
      pil.receiveShadow = true;
      scene.add(pil);
    });
    const beamGeo = new THREE.BoxGeometry(9.6, 0.22, 0.24);
    [-2.0, 0, 2.0].forEach((bz) => {
      const beam = new THREE.Mesh(beamGeo, trimMat);
      beam.position.set(0, 6.08, bz);
      scene.add(beam);
    });
    const baseTrimGeo = new THREE.BoxGeometry(16, 0.16, 0.09);
    const baseTrim = new THREE.Mesh(baseTrimGeo, trimMat);
    baseTrim.position.set(0, 0.08, -3.55);
    scene.add(baseTrim);

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    const backGrime = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 0.6), grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.003, -3.28);
    scene.add(backGrime);
    this.disposables.push(beamGeo, grimeMat, backGrime.geometry);

    // Dark mahogany casket with clearcoat varnish gloss, tufted black lining, brass rails
    const woodMat = new THREE.MeshPhysicalMaterial({
      map: woodTex,
      roughness: 0.24,
      metalness: 0.06,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
    });
    const liningMat = new THREE.MeshStandardMaterial({
      color: 0x070709,
      roughness: 0.94,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb99d62,
      roughness: 0.24,
      metalness: 0.88,
    });

    const casketGroup = new THREE.Group();
    casketGroup.position.set(0, 0, 0);

    const basePlinthGeo = new THREE.BoxGeometry(2.22, 0.09, 0.9);
    const basePlinth = new THREE.Mesh(basePlinthGeo, woodMat);
    basePlinth.position.y = 0.045;
    basePlinth.castShadow = true;
    basePlinth.receiveShadow = true;
    casketGroup.add(basePlinth);

    const sideLongGeo = new THREE.BoxGeometry(2.1, 0.4, 0.07);
    const sideShortGeo = new THREE.BoxGeometry(0.07, 0.4, 0.82);
    const bottomGeo = new THREE.BoxGeometry(1.98, 0.08, 0.7);
    const pillowGeo = new THREE.BoxGeometry(0.32, 0.08, 0.56);

    const frontWall = new THREE.Mesh(sideLongGeo, woodMat);
    frontWall.position.set(0, 0.29, 0.375);
    frontWall.castShadow = true;
    casketGroup.add(frontWall);

    const backCasketWall = new THREE.Mesh(sideLongGeo, woodMat);
    backCasketWall.position.set(0, 0.29, -0.375);
    backCasketWall.castShadow = true;
    casketGroup.add(backCasketWall);

    const leftEnd = new THREE.Mesh(sideShortGeo, woodMat);
    leftEnd.position.set(-1.015, 0.29, 0);
    leftEnd.castShadow = true;
    casketGroup.add(leftEnd);

    const rightEnd = new THREE.Mesh(sideShortGeo, woodMat);
    rightEnd.position.set(1.015, 0.29, 0);
    rightEnd.castShadow = true;
    casketGroup.add(rightEnd);

    const interior = new THREE.Mesh(bottomGeo, liningMat);
    interior.position.y = 0.16;
    casketGroup.add(interior);

    const cPillow = new THREE.Mesh(pillowGeo, liningMat);
    cPillow.position.set(0.75, 0.22, 0);
    casketGroup.add(cPillow);

    // Fluted corner pilasters + 3 brass rails on front
    const cornerGeo = new THREE.CylinderGeometry(0.045, 0.05, 0.46, 12);
    [
      [-1.02, 0.38],
      [1.02, 0.38],
      [-1.02, -0.38],
      [1.02, -0.38],
    ].forEach(([cx, cz]) => {
      const col = new THREE.Mesh(cornerGeo, woodMat);
      col.position.set(cx, 0.27, cz);
      col.castShadow = true;
      casketGroup.add(col);
    });

    const handleGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.34, 10);
    handleGeo.rotateZ(Math.PI / 2);
    const plateGeo = new THREE.BoxGeometry(0.16, 0.09, 0.025);
    [-0.66, 0, 0.66].forEach((hx) => {
      const plate = new THREE.Mesh(plateGeo, woodMat);
      plate.position.set(hx, 0.29, 0.42);
      casketGroup.add(plate);
      const bar = new THREE.Mesh(handleGeo, brassMat);
      bar.position.set(hx, 0.28, 0.45);
      casketGroup.add(bar);
    });

    // Hinged casket lid pivoted from back edge (z = -0.4)
    this.casketLid = new THREE.Group();
    this.casketLid.position.set(0, 0.49, -0.4);
    const lidBaseGeo = new THREE.BoxGeometry(2.14, 0.08, 0.84);
    const lidCrownGeo = new THREE.BoxGeometry(1.94, 0.09, 0.66);
    const lidBase = new THREE.Mesh(lidBaseGeo, woodMat);
    lidBase.position.set(0, 0.04, 0.4);
    lidBase.castShadow = true;
    this.casketLid.add(lidBase);
    const lidCrown = new THREE.Mesh(lidCrownGeo, woodMat);
    lidCrown.position.set(0, 0.12, 0.4);
    lidCrown.castShadow = true;
    this.casketLid.add(lidCrown);
    casketGroup.add(this.casketLid);

    // Contact shadow under casket
    const cShGeo = new THREE.PlaneGeometry(2.6, 1.35);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const casketShadow = new THREE.Mesh(cShGeo, shMat);
    casketShadow.rotation.x = -Math.PI / 2;
    casketShadow.position.y = 0.004;
    casketGroup.add(casketShadow);

    // Contact shadow cast onto floor/casket from levitating body
    const bShGeo = new THREE.PlaneGeometry(1.85, 0.95);
    this.bodyShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.bodyShadow = new THREE.Mesh(bShGeo, this.bodyShadowMat);
    this.bodyShadow.rotation.x = -Math.PI / 2;
    this.bodyShadow.position.set(0, 0.21, 0);
    casketGroup.add(this.bodyShadow);

    scene.add(casketGroup);

    // Tall brass altar candles flanking casket whose flames lean quietly toward center
    const standGeo = new THREE.CylinderGeometry(0.025, 0.09, 0.82, 12);
    const waxGeo = new THREE.CylinderGeometry(0.022, 0.024, 0.24, 10);
    const flameGeo = new THREE.ConeGeometry(0.014, 0.065, 8);
    const waxMat = new THREE.MeshStandardMaterial({ color: 0xf0ede6, roughness: 0.6 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd28c });

    const cGlowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffc66e,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cBaseShGeo = new THREE.PlaneGeometry(0.45, 0.45);
    const cGlowGeo = new THREE.PlaneGeometry(1.15, 1.15);
    this.disposables.push(cGlowMat, cBaseShGeo, cGlowGeo);

    [
      [-1.32, -0.62],
      [1.32, -0.62],
    ].forEach(([cx, cz], idx) => {
      const stand = new THREE.Mesh(standGeo, brassMat);
      stand.position.set(cx, 0.41, cz);
      stand.castShadow = true;
      scene.add(stand);

      const cSh = new THREE.Mesh(cBaseShGeo, shMat);
      cSh.rotation.x = -Math.PI / 2;
      cSh.position.set(cx, 0.004, cz);
      const cGl = new THREE.Mesh(cGlowGeo, cGlowMat);
      cGl.rotation.x = -Math.PI / 2;
      cGl.position.set(cx, 0.006, cz);
      scene.add(cSh, cGl);

      const wax = new THREE.Mesh(waxGeo, waxMat);
      wax.position.set(cx, 0.94, cz);
      scene.add(wax);

      const flame = new THREE.Mesh(flameGeo, flameMat);
      flame.position.set(cx, 1.09, cz);
      scene.add(flame);

      const pt = new THREE.PointLight(0xffcb82, 0.5, 3.2, 2);
      pt.position.set(cx, 1.12, cz);
      scene.add(pt);

      this.candleFlames.push({ mesh: flame, light: pt, phase: idx * 1.9 });
    });

    // Low aisle candle sconces flanking chapel approach
    [
      [-2.35, 1.35],
      [2.35, 1.35],
    ].forEach(([sx, sz], idx) => {
      const sStand = new THREE.Mesh(standGeo, brassMat);
      sStand.scale.set(0.85, 0.55, 0.85);
      sStand.position.set(sx, 0.23, sz);
      scene.add(sStand);
      const sSh = new THREE.Mesh(cBaseShGeo, shMat);
      sSh.rotation.x = -Math.PI / 2;
      sSh.position.set(sx, 0.004, sz);
      const sGl = new THREE.Mesh(cGlowGeo, cGlowMat);
      sGl.rotation.x = -Math.PI / 2;
      sGl.position.set(sx, 0.006, sz);
      scene.add(sSh, sGl);
      const sWax = new THREE.Mesh(waxGeo, waxMat);
      sWax.position.set(sx, 0.55, sz);
      scene.add(sWax);
      const sFlame = new THREE.Mesh(flameGeo, flameMat);
      sFlame.position.set(sx, 0.7, sz);
      scene.add(sFlame);
      const sPt = new THREE.PointLight(0xffcf88, 0.36, 2.8, 2);
      sPt.position.set(sx, 0.72, sz);
      scene.add(sPt);
      this.candleFlames.push({ mesh: sFlame, light: sPt, phase: (idx + 2) * 1.7 });
    });

    // Subtle floating dust in chapel air
    const dCount = 100;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 15.1) * 0.5) * 5.8;
      dPos[i * 3 + 1] = 0.35 + ((i * 0.39) % 2.9);
      dPos[i * 3 + 2] = -2.2 + ((i * 0.67) % 4.0);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xd0d4dc,
      size: 0.018,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    const mShGeo = new THREE.PlaneGeometry(0.85, 0.85);

    this.disposables.push(
      whiteMat,
      trimMat,
      woodMat,
      liningMat,
      brassMat,
      waxMat,
      flameMat,
      shMat,
      this.bodyShadowMat,
      dMat,
      floorGeo,
      wallGeo,
      sideWallGeo,
      pilasterGeo,
      baseTrimGeo,
      basePlinthGeo,
      sideLongGeo,
      sideShortGeo,
      bottomGeo,
      pillowGeo,
      cornerGeo,
      handleGeo,
      plateGeo,
      lidBaseGeo,
      lidCrownGeo,
      cShGeo,
      bShGeo,
      standGeo,
      waxGeo,
      flameGeo,
      dGeo,
      mShGeo,
    );

    // 6 Mourners facing the casket calmly (never turning their backs, never reacting!)
    const mournerSpecs = [
      { x: -1.9, z: 0.48, yaw: Math.PI * 0.44 },
      { x: -1.52, z: -0.25, yaw: Math.PI * 0.38 },
      { x: -1.12, z: -0.95, yaw: Math.PI * 0.24 },
      { x: 1.12, z: -0.95, yaw: -Math.PI * 0.24 },
      { x: 1.52, z: -0.25, yaw: -Math.PI * 0.38 },
      { x: 1.9, z: 0.48, yaw: -Math.PI * 0.44 },
    ];
    mournerSpecs.forEach((ms, idx) => {
      const m = new ManActor(assets, this.maxAniso, { usePerfTier: true });
      m.root.position.set(ms.x, 0, ms.z);
      m.root.rotation.y = ms.yaw + idleRootYawRad(500 + idx, 4);
      scene.add(m.root);
      this.mourners.push(m);

      const mSh = new THREE.Mesh(mShGeo, shMat);
      mSh.rotation.x = -Math.PI / 2;
      mSh.position.set(ms.x, 0.004, ms.z);
      scene.add(mSh);
    });

    // Centered-pelvis supine wrapper: -Math.PI/2 outer Y yaw puts head at +X (toward cPillow), face +Y up, torso dead center
    this.supineWrapper.rotation.x = -Math.PI / 2;
    this.resurrected = new ManActor(assets, this.maxAniso);
    this.resurrected.root.position.set(0, -CENTERED_SUPINE_HALF_LEN, 0);
    this.supineWrapper.add(this.resurrected.root);
    this.supineOuter.rotation.set(0, -Math.PI / 2, 0);
    this.supineOuter.position.set(0, 0.38, 0);
    this.supineOuter.add(this.supineWrapper);
    scene.add(this.supineOuter);

    camera.position.set(0, 1.32, 4.45);
    camera.lookAt(0, 1.02, 0);
  }

  onAssetsChanged(): void {
    this.resurrected.rebuildVisual(this.maxAniso);
    this.mourners.forEach((m) => m.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // 1. First lift: lid cracks slightly; >50s: lid opens smoothly open-hinged back; stays open
    const lidFirstCrack = song.firstLiftFactor * 0.14;
    const lidOpen = smoothstep(50.5, 60.0, t);
    this.casketLid.rotation.x = -(lidFirstCrack + lidOpen * 1.48);

    // 2. Body emerges horizontally above open casket — strictly horizontal opisthotonus arch, NO spin, NO flip!
    const emerge = smoothstep(57.0, 72.5, t);
    const settle = 1 - smoothstep(206.0, 222.2, t);
    const activeLev = emerge * settle;

    const climaxLift = song.climaxFactor * 1.1;
    const valleyHover = song.valleyFactor * 0.52;
    const surgeLift = song.surgeFactor * 0.78;
    const floatBreath = song.isSilence ? 0 : Math.sin(t * 1.25) * 0.025 * activeLev;

    const liftY = song.isSilence
      ? 0.24
      : 0.24 + activeLev * (0.48 + climaxLift + valleyHover + surgeLift) + floatBreath;

    // Smooth horizontal opisthotonus arch: stomach highest, head & legs draping gracefully above casket
    const archDeg = song.isSilence
      ? 0
      : activeLev * (22 + song.climaxFactor * 28 + song.valleyFactor * 14 + song.surgeFactor * 24);
    const kneeBendDeg = song.isSilence
      ? 0
      : activeLev * (24 + song.climaxFactor * 30 + song.surgeFactor * 20);

    this.supineOuter.visible = t >= 51.0 && !song.isSilence;
    this.supineOuter.position.set(0, liftY + 0.3, 0);
    this.supineOuter.rotation.set(0, -Math.PI / 2, 0);

    this.resurrected.setPose(
      {
        supineAmount: 0,
        spineArchDeg: archDeg,
        kneeBendDeg,
        armHangFactor: activeLev * (0.55 + song.climaxFactor * 0.42),
        headPitchDeg: -archDeg * 0.4,
        eyeClosed: song.climaxFactor > 0.3 ? 0 : 1,
        breath: song.isSilence ? 0 : song.beatPulse * 0.42,
        clipKind: 'none',
      },
      song.isSilence ? 0 : dt,
    );

    this.bodyShadowMat.opacity = this.resurrected.root.visible ? clamp01(0.65 - (liftY - 0.5) * 0.22) : 0;
    const bScale = 1 + (liftY - 0.24) * 0.25;
    this.bodyShadow.scale.set(bScale, bScale, 1);

    // 3. Mourners: phase-offset Standing Idle facing the casket calmly, NEVER reacting
    this.mourners.forEach((m, idx) => {
      m.setPose(
        {
          headPitchDeg: 18,
          breath: song.isSilence ? 0 : song.beatPulse * 0.24,
          clipKind: 'standingIdle',
          clipPhaseOffset: idx * 0.85,
          // Still never reacting -- just six men grieving in six postures
          idleSeed: 500 + idx,
          idleAmount: 0.8,
          idleStyle: 'settled',
        },
        song.isSilence ? 0 : dt,
      );
    });

    // 4. Candle flames lean gently inward toward the casket, freeze in silence
    for (let i = 0; i < this.candleFlames.length; i++) {
      const cf = this.candleFlames[i];
      const inwardSign = i === 0 ? -1 : 1; // tilt tip slightly toward center x=0
      const flicker = song.isSilence ? 0 : Math.sin(t * 7.5 + cf.phase) * 0.04;
      const pull = clamp01(0.18 + activeLev * 0.55);
      cf.mesh.rotation.z = inwardSign * pull * 0.34 + flicker;
      cf.light.intensity = 0.5 + (song.isSilence ? 0 : Math.sin(t * 6.2 + cf.phase) * 0.08);
    }

    if (!song.isSilence) {
      this.keyLight.position.x = 1.8 + Math.sin(t * 0.4) * 0.25;
      this.dustMesh.rotation.y = t * 0.02;
    }

    if (cameraMode === 'one-take') {
      const push = song.climaxFactor * 0.52 + song.surgeFactor * 0.22;
      const cyc = Math.sin(t * ((Math.PI * 2) / 44) + 1.4) * 0.5 + 0.5; // robotic-crane lift cycle
      this.camera.position.set(Math.sin(t * 0.1) * 1.5, 1.3 + cyc * 2.3 + song.climaxFactor * 0.14, 4.45 + cyc * 0.8 - push);
      this.camera.lookAt(0, 1.05 - cyc * 0.12 + song.climaxFactor * 0.34, 0);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.supineOuter.position),
      aperture: 0.16,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.mourners = [];
    this.candleFlames = [];
  }
}
