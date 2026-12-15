import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { CENTERED_SUPINE_HALF_LEN, ManActor, idleRootYawRad } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createMahoganyTexture,
  getSharedCornerGrimeTexture,
  getSharedScuffedTileTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addBaseboardBox,
  addChromeJewelryCables,
  addHologramButterflies,
  addLedStrip,
  createRetroMaterials,
  HologramButterflySystem,
  RetroMaterialKit,
} from '../engine/roomDetails';

export class FuneralSimulation implements RoomSimulation {
  public readonly id = 5;

  private camera!: THREE.PerspectiveCamera;
  private rendererRef!: THREE.WebGLRenderer;
  private resurrected!: ManActor;
  private portraitActor!: ManActor;
  private portraitScene!: THREE.Scene;
  private portraitCam!: THREE.PerspectiveCamera;
  private portraitTarget!: THREE.WebGLRenderTarget;
  private portraitRenderCount = 0;
  private readonly portraitHeadPos = new THREE.Vector3();
  private readonly portraitNeckPos = new THREE.Vector3();
  private fallbackPortraitCanvas!: HTMLCanvasElement;
  private fallbackPortraitCtx!: CanvasRenderingContext2D;
  private fallbackPortraitTex!: THREE.CanvasTexture;
  private portraitMat!: THREE.MeshBasicMaterial;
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
  private retroKit!: RetroMaterialKit;
  private butterflies!: HologramButterflySystem;
  private disposables: { dispose(): void }[] = [];

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.rendererRef = renderer;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Japanese retrofuturist memorial sanctuary: royal navy base, frosted pink lancets, purple velvet, brushed gold, iridescent floor
    scene.background = new THREE.Color(0x0c0b24);
    scene.fog = new THREE.Fog(0x0c0b24, 10.5, 24);

    const woodTex = createMahoganyTexture(this.maxAniso);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(woodTex, shadowTex);

    const hemi = new THREE.HemisphereLight(0xf8b4e6, 0x161234, 1.05);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xffdbf2, 1.42);
    this.keyLight.position.set(2.8, 5.4, 3.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    const windowFill = new THREE.DirectionalLight(0xb87cff, 0.78);
    windowFill.position.set(-4.2, 3.6, 0.8);
    scene.add(windowFill);

    const tileSet = getSharedScuffedTileTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();
    this.retroKit = createRetroMaterials(this.maxAniso);
    this.disposables.push(this.retroKit);

    // Royal navy walls, deep purple smoked floor, and walnut/gold trim (zero white/cream)
    const wallPlumMat = this.retroKit.navyWallMat;
    const darkWalnutMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b2248,
      map: woodTex,
      roughness: 0.3,
      metalness: 0.14,
      clearcoat: 0.72,
      clearcoatRoughness: 0.18,
    });
    const floorMat = this.retroKit.oilSlickFloorMat;
    const windowGlassMat = this.retroKit.frostedPinkGlassMat;
    const shaftMat = new THREE.MeshBasicMaterial({
      color: 0xff4cb8,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const velvetMat = this.retroKit.purpleVelvetMat;
    this.disposables.push(darkWalnutMat, shaftMat);

    const floorGeo = new THREE.PlaneGeometry(16, 16);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const ceiling = new THREE.Mesh(floorGeo, wallPlumMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 6.2;
    scene.add(ceiling);

    const wallGeo = new THREE.PlaneGeometry(16, 7);
    const backWall = new THREE.Mesh(wallGeo, wallPlumMat);
    backWall.position.set(0, 3.5, -3.6);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(12, 7);
    const leftWall = new THREE.Mesh(sideWallGeo, wallPlumMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-4.6, 3.5, 0);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, wallPlumMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(4.6, 3.5, 0);
    rightWall.receiveShadow = true;
    scene.add(rightWall);
    void tileSet;

    // Navy leather & violet wainscoting panels, brushed gold rails, fluted pilasters & glowing pink/violet/gold LED strips
    const backWainscotGeo = new THREE.BoxGeometry(9.3, 1.42, 0.07);
    const backWainscot = new THREE.Mesh(backWainscotGeo, this.retroKit.navyLeatherMat);
    backWainscot.position.set(0, 0.71, -3.57);
    backWainscot.receiveShadow = true;
    scene.add(backWainscot);
    const sideWainscotGeo = new THREE.BoxGeometry(0.07, 1.42, 12);
    for (const sx of [-1, 1]) {
      const sw = new THREE.Mesh(sideWainscotGeo, this.retroKit.navyLeatherMat);
      sw.position.set(sx * 4.565, 0.71, 0);
      sw.receiveShadow = true;
      scene.add(sw);
      addBaseboardBox(scene, 0.11, 0.08, 12, sx * 4.54, 1.44, 0, 0, 0x261448, this.disposables);
      addLedStrip(scene, 0.018, 0.018, 11.4, sx * 4.51, 1.49, 0, 0xff2da4, 0, 0, 0, false);
      addLedStrip(scene, 0.016, 0.016, 11.4, sx * 4.51, 5.92, 0, 0xa838ff, 0, 0, 0, false);
    }
    const backDadoGeo = new THREE.BoxGeometry(9.3, 0.09, 0.11);
    const backDado = new THREE.Mesh(backDadoGeo, this.retroKit.brushedGoldMat);
    backDado.position.set(0, 1.44, -3.55);
    scene.add(backDado);
    addLedStrip(scene, 9.1, 0.02, 0.02, 0, 1.5, -3.52, 0xff2da4);
    addLedStrip(scene, 9.1, 0.018, 0.02, 0, 5.92, -3.52, 0xa838ff);
    this.disposables.push(backWainscotGeo, sideWainscotGeo, backDadoGeo);

    const pilasterGeo = new THREE.BoxGeometry(0.24, 6.8, 0.14);
    [-3.4, -1.7, 1.7, 3.4].forEach((px, idx) => {
      const pil = new THREE.Mesh(pilasterGeo, darkWalnutMat);
      pil.position.set(px, 3.4, -3.54);
      pil.receiveShadow = true;
      scene.add(pil);
      addLedStrip(scene, 0.016, 4.1, 0.02, px, 3.65, -3.46, idx % 2 === 0 ? 0xff2da4 : 0xa838ff);
    });
    const beamGeo = new THREE.BoxGeometry(9.6, 0.28, 0.28);
    [-2.0, 0, 2.0].forEach((bz) => {
      const beam = new THREE.Mesh(beamGeo, darkWalnutMat);
      beam.position.set(0, 6.06, bz);
      scene.add(beam);
      addLedStrip(scene, 8.8, 0.016, 0.02, 0, 5.91, bz + 0.15, 0xffcf54, 0, 0, 0, false);
    });
    // Chrome jewelry cable drapes & real album plaques + hologram butterflies
    addChromeJewelryCables(
      scene,
      [
        new THREE.Vector3(-3.4, 4.45, -3.42),
        new THREE.Vector3(-1.7, 3.65, -3.28),
        new THREE.Vector3(0, 4.15, -3.38),
        new THREE.Vector3(1.7, 3.65, -3.28),
        new THREE.Vector3(3.4, 4.45, -3.42),
      ],
      0.016,
      this.retroKit.chromeMat,
      this.retroKit.brushedGoldMat,
    );
    // Animated Lotty Memorial Portrait (live 3D splat portrait when .vsplat loaded, animated canvas portrait fallback — NO vinyl discs!)
    this.portraitScene = new THREE.Scene();
    this.portraitScene.background = new THREE.Color(0x1b0f33);
    this.portraitCam = new THREE.PerspectiveCamera(26, 0.8, 0.08, 12);
    this.portraitCam.position.set(0, 1.66, 1.18);
    this.portraitCam.lookAt(0, 1.62, 0);
    const pHemi = new THREE.HemisphereLight(0xf6c6ff, 0x1e1238, 1.25);
    const pKey = new THREE.DirectionalLight(0xffe6d0, 1.75);
    pKey.position.set(1.2, 2.4, 2.0);
    const pRim = new THREE.DirectionalLight(0xff4ac8, 0.95);
    pRim.position.set(-1.5, 2.0, -1.2);
    this.portraitScene.add(pHemi, pKey, pRim);

    this.portraitActor = new ManActor(assets, this.maxAniso, { lotty: true, modelSlot: 'lotty', cloneMaterials: true });
    this.portraitActor.root.position.set(0, 0, 0);
    this.portraitScene.add(this.portraitActor.root);
    this.portraitRenderCount = 0;

    this.portraitTarget = new THREE.WebGLRenderTarget(512, 640, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.portraitTarget.texture.anisotropy = Math.min(4, this.maxAniso);
    this.fallbackPortraitCanvas = document.createElement('canvas');
    this.fallbackPortraitCanvas.width = 256;
    this.fallbackPortraitCanvas.height = 320;
    this.fallbackPortraitCtx = this.fallbackPortraitCanvas.getContext('2d')!;
    this.fallbackPortraitTex = new THREE.CanvasTexture(this.fallbackPortraitCanvas);
    this.fallbackPortraitTex.colorSpace = THREE.SRGBColorSpace;

    this.portraitMat = new THREE.MeshBasicMaterial({
      map: this.portraitActor.isSplat ? this.portraitTarget.texture : this.fallbackPortraitTex,
    });
    this.disposables.push(this.portraitTarget, this.fallbackPortraitTex, this.portraitMat);

    // 1) Centered Altar Gilded Memorial Portrait Frame on Sanctuary Back Wall
    const altarFrameGroup = new THREE.Group();
    altarFrameGroup.position.set(0, 2.46, -3.50);
    const altarOuterGeo = new THREE.BoxGeometry(1.36, 1.66, 0.06);
    const altarMatGeo = new THREE.BoxGeometry(1.18, 1.48, 0.065);
    const altarArtGeo = new THREE.PlaneGeometry(1.02, 1.32);
    const altarOuter = new THREE.Mesh(altarOuterGeo, this.retroKit.brushedGoldMat);
    const altarVelvet = new THREE.Mesh(altarMatGeo, velvetMat);
    altarVelvet.position.z = 0.008;
    const altarArt = new THREE.Mesh(altarArtGeo, this.portraitMat);
    altarArt.position.z = 0.045;
    altarFrameGroup.add(altarOuter, altarVelvet, altarArt);
    scene.add(altarFrameGroup);

    // 2) Brushed-Gold Memorial Easel with Animated Lotty Portrait beside the Casket
    const easelGroup = new THREE.Group();
    easelGroup.position.set(-1.54, 0, 0.68);
    easelGroup.rotation.y = 0.36;
    const legGeo = new THREE.CylinderGeometry(0.016, 0.018, 1.72, 8);
    const legL = new THREE.Mesh(legGeo, darkWalnutMat);
    legL.position.set(-0.24, 0.84, 0.06);
    legL.rotation.set(-0.14, 0, -0.14);
    const legR = new THREE.Mesh(legGeo, darkWalnutMat);
    legR.position.set(0.24, 0.84, 0.06);
    legR.rotation.set(-0.14, 0, 0.14);
    const legBack = new THREE.Mesh(legGeo, darkWalnutMat);
    legBack.position.set(0, 0.84, -0.24);
    legBack.rotation.x = 0.24;
    const shelfGeo = new THREE.BoxGeometry(0.68, 0.04, 0.09);
    const shelf = new THREE.Mesh(shelfGeo, this.retroKit.brushedGoldMat);
    shelf.position.set(0, 0.82, 0.09);
    shelf.rotation.x = -0.14;
    const easelFrameGroup = new THREE.Group();
    easelFrameGroup.position.set(0, 1.24, 0.03);
    easelFrameGroup.rotation.x = -0.14;
    const eOuterGeo = new THREE.BoxGeometry(0.64, 0.78, 0.04);
    const eArtGeo = new THREE.PlaneGeometry(0.52, 0.66);
    const eOuter = new THREE.Mesh(eOuterGeo, this.retroKit.brushedGoldMat);
    const eArt = new THREE.Mesh(eArtGeo, this.portraitMat);
    eArt.position.z = 0.024;
    easelFrameGroup.add(eOuter, eArt);
    easelGroup.add(legL, legR, legBack, shelf, easelFrameGroup);
    scene.add(easelGroup);

    this.disposables.push(
      altarOuterGeo,
      altarMatGeo,
      altarArtGeo,
      legGeo,
      shelfGeo,
      eOuterGeo,
      eArtGeo,
    );

    this.butterflies = addHologramButterflies(scene, 14, [0, 2.15, 0.1], [2.4, 0.9, 1.8], 505);
    const baseTrimGeo = new THREE.BoxGeometry(16, 0.18, 0.11);
    const baseTrim = new THREE.Mesh(baseTrimGeo, darkWalnutMat);
    baseTrim.position.set(0, 0.09, -3.54);
    scene.add(baseTrim);

    // Tall sunlit frosted architectural windows with walnut mullions + soft volumetric light shafts
    const winFrameGeo = new THREE.BoxGeometry(1.18, 3.35, 0.09);
    const winPaneGeo = new THREE.PlaneGeometry(0.98, 3.12);
    const winMullionGeo = new THREE.BoxGeometry(0.05, 3.16, 0.11);
    const winShaftGeo = new THREE.PlaneGeometry(1.4, 4.4);
    for (const sx of [-1, 1]) {
      for (const wz of [-1.45, 1.45]) {
        const wGrp = new THREE.Group();
        wGrp.position.set(sx * 4.54, 3.55, wz);
        wGrp.rotation.y = -sx * Math.PI / 2;
        wGrp.add(new THREE.Mesh(winFrameGeo, darkWalnutMat));
        const pane = new THREE.Mesh(winPaneGeo, windowGlassMat);
        pane.position.z = 0.05;
        wGrp.add(pane);
        const mul = new THREE.Mesh(winMullionGeo, darkWalnutMat);
        mul.position.z = 0.03;
        wGrp.add(mul);
        scene.add(wGrp);

        const shaft = new THREE.Mesh(winShaftGeo, shaftMat);
        shaft.position.set(sx * 2.95, 2.55, wz);
        shaft.rotation.y = -sx * Math.PI / 2;
        shaft.rotation.x = sx * 0.42;
        scene.add(shaft);
      }
    }
    for (const wx of [-2.55, 2.55]) {
      const bWin = new THREE.Group();
      bWin.position.set(wx, 3.65, -3.54);
      bWin.add(new THREE.Mesh(winFrameGeo, darkWalnutMat));
      const bPane = new THREE.Mesh(winPaneGeo, windowGlassMat);
      bPane.position.z = 0.05;
      bWin.add(bPane);
      const bMul = new THREE.Mesh(winMullionGeo, darkWalnutMat);
      bMul.position.z = 0.03;
      bWin.add(bMul);
      scene.add(bWin);
    }
    this.disposables.push(winFrameGeo, winPaneGeo, winMullionGeo, winShaftGeo);

    // Traditional architectural wall paneling frames on rear chapel wall (zero vinyls/screens/racks)
    const moldingHGeo = new THREE.BoxGeometry(1.42, 0.045, 0.04);
    const moldingVGeo = new THREE.BoxGeometry(0.045, 1.72, 0.04);
    for (const my of [1.62, 3.30]) {
      const mh = new THREE.Mesh(moldingHGeo, darkWalnutMat);
      mh.position.set(0, my, -3.55);
      scene.add(mh);
    }
    for (const ox of [-0.71, 0.71]) {
      const mv = new THREE.Mesh(moldingVGeo, darkWalnutMat);
      mv.position.set(ox, 2.46, -3.55);
      scene.add(mv);
    }
    this.disposables.push(moldingHGeo, moldingVGeo);

    // Dark walnut chapel benches / pews along back corners & outer side aisles
    const pewSeatGeo = new THREE.BoxGeometry(1.75, 0.07, 0.46);
    const pewBackGeo = new THREE.BoxGeometry(1.75, 0.48, 0.07);
    const pewLegGeo = new THREE.BoxGeometry(0.08, 0.44, 0.44);
    const pewSpecs = [
      { x: -2.65, z: -2.28, ry: 0.24 },
      { x: 2.65, z: -2.28, ry: -0.24 },
      { x: -3.55, z: 0.55, ry: Math.PI / 2 },
      { x: 3.55, z: 0.55, ry: -Math.PI / 2 },
    ];
    pewSpecs.forEach((ps, idx) => {
      const pew = new THREE.Group();
      pew.position.set(ps.x, 0, ps.z);
      pew.rotation.y = ps.ry;
      const seat = new THREE.Mesh(pewSeatGeo, idx % 2 === 0 ? velvetMat : this.retroKit.greenCorduroyMat);
      seat.position.set(0, 0.44, 0);
      seat.castShadow = true;
      seat.receiveShadow = true;
      pew.add(seat);
      const pBack = new THREE.Mesh(pewBackGeo, darkWalnutMat);
      pBack.position.set(0, 0.68, -0.2);
      pBack.castShadow = true;
      pew.add(pBack);
      for (const lx of [-0.78, 0.78]) {
        const leg = new THREE.Mesh(pewLegGeo, darkWalnutMat);
        leg.position.set(lx, 0.22, 0);
        leg.castShadow = true;
        pew.add(leg);
      }
      scene.add(pew);
    });
    this.disposables.push(pewSeatGeo, pewBackGeo, pewLegGeo);

    // Stepped dark walnut casket dais with recessed warm-amber perimeter LED cove
    const daisGeo = new THREE.BoxGeometry(2.95, 0.08, 1.56);
    const dais = new THREE.Mesh(daisGeo, this.retroKit.wetBlackTileMat);
    dais.position.set(0, 0.04, 0);
    dais.receiveShadow = true;
    scene.add(dais);
    addLedStrip(scene, 2.92, 0.018, 0.02, 0, 0.02, 0.79, 0xff2da4, 0, 0, 0, false);
    addLedStrip(scene, 2.92, 0.018, 0.02, 0, 0.02, -0.79, 0xa838ff, 0, 0, 0, false);
    this.disposables.push(daisGeo);

    // Memorial brass urn pedestals with dark cypress foliage cones flanking rear alcoves
    const urnPedGeo = new THREE.BoxGeometry(0.42, 0.95, 0.42);
    const foliageGeo = new THREE.ConeGeometry(0.28, 0.86, 12);
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x1e2c24, roughness: 0.85 });
    [
      [-3.55, -2.95],
      [3.55, -2.95],
    ].forEach(([ux, uz]) => {
      const ped = new THREE.Mesh(urnPedGeo, darkWalnutMat);
      ped.position.set(ux, 0.475, uz);
      ped.castShadow = true;
      scene.add(ped);
      const f = new THREE.Mesh(foliageGeo, foliageMat);
      f.position.set(ux, 1.38, uz);
      f.castShadow = true;
      scene.add(f);
    });
    this.disposables.push(urnPedGeo, foliageGeo, foliageMat);

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const backGrime = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 0.6), grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.003, -3.28);
    scene.add(backGrime);
    for (const sx of [-1, 1]) {
      addBaseboardBox(scene, 0.07, 0.18, 12, sx * 4.56, 0.09, 0, 0, 0x3b261b, this.disposables);
    }
    this.disposables.push(beamGeo, grimeMat, backGrime.geometry);

    // Rich mahogany casket with clearcoat varnish gloss, tufted black lining, brass rails
    const woodMat = new THREE.MeshPhysicalMaterial({
      color: 0x8f553b,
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
    casketGroup.position.set(0, 0.08, 0);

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
    const waxMat = new THREE.MeshStandardMaterial({ color: 0xe4d4f2, roughness: 0.6 });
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
    this.portraitActor.rebuildVisual(this.maxAniso);
    this.portraitRenderCount = 0;
    this.mourners.forEach((m) => m.rebuildVisual(this.maxAniso));
  }

  private drawFallbackAnimatedPortrait(song: SongState): void {
    const ctx = this.fallbackPortraitCtx;
    const t = song.time;
    const w = 256;
    const h = 320;
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.36, 16, w * 0.5, h * 0.48, 220);
    bg.addColorStop(0, '#3e1e68');
    bg.addColorStop(0.65, '#190c30');
    bg.addColorStop(1, '#0b0516');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Halo shimmer
    ctx.strokeStyle = `rgba(255, 198, 118, ${0.42 + song.beatPulse * 0.28})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w * 0.5, 108, 66 + Math.sin(t * 1.8) * 3, 0, Math.PI * 2);
    ctx.stroke();

    const breathY = song.isSilence ? 0 : Math.sin(t * 2.1) * 3.5;
    const headTilt = song.isSilence ? 0 : Math.sin(t * 0.9) * 0.04;
    ctx.save();
    ctx.translate(w * 0.5, 132 + breathY);
    ctx.rotate(headTilt);

    // Shoulders / silhouette
    ctx.fillStyle = '#0e0a1a';
    ctx.beginPath();
    ctx.ellipse(0, 128, 86, 68, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(86, 198);
    ctx.lineTo(-86, 198);
    ctx.closePath();
    ctx.fill();

    // Hood / hair locs contour + headphones
    ctx.fillStyle = '#181028';
    ctx.beginPath();
    ctx.arc(0, -18, 44, Math.PI * 0.85, Math.PI * 2.15);
    ctx.lineTo(44, 46);
    ctx.lineTo(-44, 46);
    ctx.closePath();
    ctx.fill();

    // Face
    ctx.fillStyle = '#8b5e4b';
    ctx.beginPath();
    ctx.ellipse(0, -10, 29, 36, 0, 0, Math.PI * 2);
    ctx.fill();

    // Animated eyes (blink & soft glow)
    const blink = (t % 4.3) > 4.14 ? 0.15 : 1.0;
    ctx.fillStyle = '#140c18';
    for (const ex of [-11, 11]) {
      ctx.beginPath();
      ctx.ellipse(ex, -14, 4.5, 3.2 * blink, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#583028';
    ctx.beginPath();
    ctx.ellipse(0, 6, 8, 2.2 + song.beatPulse * 2.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Brushed gold headphones
    ctx.strokeStyle = '#e7be6a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, -16, 38, Math.PI * 1.06, Math.PI * 1.94);
    ctx.stroke();
    ctx.fillStyle = '#24143c';
    for (const sx of [-38, 38]) {
      ctx.beginPath();
      ctx.ellipse(sx, -10, 8, 15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e7be6a';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = '#caa258';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    this.fallbackPortraitTex.needsUpdate = true;
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // Update animated memorial portrait (live 3D animated Lotty splat when loaded, animated canvas portrait otherwise)
    const liveDt = song.isSilence ? 0 : dt;
    this.portraitActor.setPose(
      {
        clipKind: 'standingIdle',
        stripHorizontalRootMotion: true,
        headPitchDeg: Math.sin(t * 0.7) * 3,
        headYawDeg: Math.sin(t * 0.45) * 5,
        jawDeg: assets.evaluateVocalAndJaw(t).jawDeg * 0.55,
        eyeClosed: (t % 4.5) > 4.35 ? 0.92 : 0.05,
        breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.22,
      },
      liveDt,
    );
    if (this.portraitActor.isSplat) {
      this.portraitScene.updateMatrixWorld(true);
      const headPos =
        this.portraitActor.getBoneWorldPosition('head', this.portraitHeadPos) ??
        this.portraitActor.getBoneWorldPosition('Head', this.portraitHeadPos);
      const neckPos =
        this.portraitActor.getBoneWorldPosition('neck_01', this.portraitNeckPos) ??
        this.portraitActor.getBoneWorldPosition('Neck', this.portraitNeckPos);

      // Anchor portrait camera dynamically to the actual head/face bone so the face is always centered inside the frame
      const headX = headPos && Number.isFinite(headPos.x) ? headPos.x : 0;
      const headY = headPos && Number.isFinite(headPos.y) && headPos.y > 0.4 ? headPos.y : 1.60;
      const headZ = headPos && Number.isFinite(headPos.z) ? headPos.z : 0;
      const faceLift =
        headPos && neckPos && Number.isFinite(neckPos.y)
          ? THREE.MathUtils.clamp(headPos.distanceTo(neckPos) * 0.45, 0.04, 0.085)
          : 0.055;
      const faceY = headY + faceLift;
      this.portraitCam.position.set(headX, faceY + 0.015, headZ + 1.18);
      this.portraitCam.lookAt(headX, faceY - 0.025, headZ);

      if (this.portraitMat.map !== this.portraitTarget.texture) {
        this.portraitMat.map = this.portraitTarget.texture;
        this.portraitMat.needsUpdate = true;
      }
      const prevRt = this.rendererRef.getRenderTarget();
      this.rendererRef.setRenderTarget(this.portraitTarget);
      // Warm up on first render after init/asset load because SplatMesh attaches its WebGL impl on first onBeforeRender
      const passes = this.portraitRenderCount < 2 ? 2 : 1;
      for (let p = 0; p < passes; p++) {
        this.portraitActor.root.traverse((obj) => {
          obj.frustumCulled = false;
        });
        this.rendererRef.clear();
        this.rendererRef.render(this.portraitScene, this.portraitCam);
      }
      this.portraitRenderCount++;
      this.rendererRef.setRenderTarget(prevRt);
    } else {
      if (this.portraitMat.map !== this.fallbackPortraitTex) {
        this.portraitMat.map = this.fallbackPortraitTex;
        this.portraitMat.needsUpdate = true;
      }
      this.drawFallbackAnimatedPortrait(song);
    }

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
    this.butterflies.update(t, song.beatPulse);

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
