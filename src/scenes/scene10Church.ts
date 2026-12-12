import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor, idleRootYawRad } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDarkWoodPlankTextures,
  createStainedGlassTexture,
  getSharedCarpetTextures,
  getSharedCornerGrimeTexture,
  getSharedMasonryStoneTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';

interface PewCloneSlot {
  actor: ManActor;
  shadow: THREE.Mesh;
  appearTime: number;
  phaseOffset: number;
  isFirstOne: boolean;
}

export class ChurchSimulation implements RoomSimulation {
  public readonly id = 10;

  private camera!: THREE.PerspectiveCamera;
  private clones: PewCloneSlot[] = [];
  private dustMesh!: THREE.Points;
  private shaftMats: THREE.MeshBasicMaterial[] = [];
  private candleFlames: { mesh: THREE.Mesh; light: THREE.PointLight; phase: number }[] = [];
  private altarLight!: THREE.SpotLight;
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

    scene.background = new THREE.Color(0x0a0b0e);
    scene.fog = new THREE.FogExp2(0x0a0b0e, 0.058);

    const woodTex = createDarkWoodPlankTextures(this.maxAniso, 4, 4);
    const glassTex = createStainedGlassTexture(this.maxAniso);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(woodTex.map, woodTex.bumpMap, glassTex, shadowTex);

    const hemi = new THREE.HemisphereLight(0x5c687c, 0x100e0c, 0.55);
    scene.add(hemi);

    this.altarLight = new THREE.SpotLight(0xcdd8ea, 2.2, 16, Math.PI * 0.28, 0.65, 1.4);
    this.altarLight.position.set(0, 5.2, -3.5);
    this.altarLight.target.position.set(0, 1.0, 0);
    this.altarLight.castShadow = true;
    this.altarLight.shadow.mapSize.set(1024, 1024);
    this.altarLight.shadow.bias = -0.0005;
    scene.add(this.altarLight);
    scene.add(this.altarLight.target);

    const stoneTex = getSharedMasonryStoneTextures(this.maxAniso);
    const carpetTex = getSharedCarpetTextures(this.maxAniso);
    const glowPoolTex = getSharedSoftGlowTexture();
    const grimeTex = getSharedCornerGrimeTexture();

    const darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0x2a1f18,
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.015,
      roughness: 0.56,
      metalness: 0.05,
    });
    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x272a30,
      map: stoneTex.map,
      roughnessMap: stoneTex.roughnessMap,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.024,
      roughness: 0.88,
      metalness: 0.04,
    });
    const runnerMat = new THREE.MeshStandardMaterial({
      color: 0x4b1d1d,
      map: carpetTex.map,
      roughnessMap: carpetTex.roughnessMap,
      bumpMap: carpetTex.bumpMap,
      bumpScale: 0.012,
      roughness: 0.92,
    });
    const stainedMat = new THREE.MeshBasicMaterial({
      map: glassTex,
      transparent: true,
      opacity: 0.85,
    });

    // Nave floor, stone side walls, altar back wall & timbered ceiling
    const floorGeo = new THREE.PlaneGeometry(14, 22);
    const floor = new THREE.Mesh(floorGeo, darkWoodMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const runnerGeo = new THREE.PlaneGeometry(1.16, 13.5);
    const runner = new THREE.Mesh(runnerGeo, runnerMat);
    runner.rotation.x = -Math.PI / 2;
    runner.position.set(0, 0.003, 0.6);
    runner.receiveShadow = true;
    scene.add(runner);

    const backWallGeo = new THREE.PlaneGeometry(14, 9);
    const backWall = new THREE.Mesh(backWallGeo, stoneMat);
    backWall.position.set(0, 4.5, -5.8);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(22, 9);
    const leftWall = new THREE.Mesh(sideWallGeo, stoneMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-4.8, 4.5, 1.5);
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, stoneMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(4.8, 4.5, 1.5);
    scene.add(rightWall);

    const ceilGeo = new THREE.PlaneGeometry(14, 22);
    const ceil = new THREE.Mesh(ceilGeo, stoneMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, 8.75, 1.0);
    scene.add(ceil);

    const pierGeo = new THREE.BoxGeometry(0.38, 8.8, 0.42);
    const rafterGeo = new THREE.BoxGeometry(9.8, 0.28, 0.28);
    for (const pz of [-4.6, -2.0, 0.6, 3.2]) {
      for (const sx of [-1, 1]) {
        const pier = new THREE.Mesh(pierGeo, stoneMat);
        pier.position.set(sx * 4.68, 4.4, pz);
        scene.add(pier);
      }
      const rafter = new THREE.Mesh(rafterGeo, darkWoodMat);
      rafter.position.set(0, 8.55, pz);
      scene.add(rafter);
    }

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex, transparent: true, opacity: 0.68, depthWrite: false,
    });
    const grimeBackGeo = new THREE.PlaneGeometry(10, 0.9);
    const grimeBack = new THREE.Mesh(grimeBackGeo, grimeMat);
    grimeBack.rotation.x = -Math.PI / 2;
    grimeBack.position.set(0, 0.004, -5.35);
    scene.add(grimeBack);

    this.disposables.push(
      runnerMat, runnerGeo, ceilGeo, pierGeo, rafterGeo, grimeMat, grimeBackGeo,
    );

    // Tall stained glass lancet windows + angled volumetric light shafts + floor light pools
    const winGeo = new THREE.PlaneGeometry(0.95, 3.2);
    const shaftGeo = new THREE.ConeGeometry(1.15, 6.2, 16, 1, true);
    const stainedPoolGeo = new THREE.PlaneGeometry(2.1, 2.8);
    [-1.4, 0, 1.4].forEach((wx, idx) => {
      const win = new THREE.Mesh(winGeo, stainedMat);
      win.position.set(wx, 3.85, -5.76);
      scene.add(win);

      const shaftColors = [0x5c7ca8, 0x8c5646, 0x9c8248];
      const sMat = new THREE.MeshBasicMaterial({
        color: shaftColors[idx % shaftColors.length],
        transparent: true,
        opacity: 0.095,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const shaft = new THREE.Mesh(shaftGeo, sMat);
      shaft.position.set(wx * 0.72, 2.25, -2.5);
      shaft.rotation.x = -0.52;
      scene.add(shaft);
      this.shaftMats.push(sMat);
      this.disposables.push(sMat);

      const poolMat = new THREE.MeshBasicMaterial({
        map: glowPoolTex,
        color: shaftColors[idx % shaftColors.length],
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sp = new THREE.Mesh(stainedPoolGeo, poolMat);
      sp.rotation.x = -Math.PI / 2;
      sp.position.set(wx * 0.65, 0.005, -2.1);
      scene.add(sp);
      this.disposables.push(poolMat);
    });
    this.disposables.push(stainedPoolGeo);

    // Altar table + brass candlesticks + contact shadow
    const altarGeo = new THREE.BoxGeometry(2.4, 1.0, 0.9);
    const altar = new THREE.Mesh(altarGeo, darkWoodMat);
    altar.position.set(0, 0.5, -4.4);
    altar.castShadow = true;
    altar.receiveShadow = true;
    scene.add(altar);

    const candleGeo = new THREE.CylinderGeometry(0.025, 0.028, 0.28, 10);
    const flameGeo = new THREE.ConeGeometry(0.015, 0.06, 8);
    const waxMat = new THREE.MeshStandardMaterial({ color: 0xece8df, roughness: 0.65 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd084 });
    [-0.75, 0.75].forEach((cx, idx) => {
      const c = new THREE.Mesh(candleGeo, waxMat);
      c.position.set(cx, 1.14, -4.4);
      scene.add(c);
      const fl = new THREE.Mesh(flameGeo, flameMat);
      fl.position.set(cx, 1.31, -4.4);
      scene.add(fl);
      const pl = new THREE.PointLight(0xffc97d, 0.75, 4.5, 2);
      pl.position.set(cx, 1.34, -4.35);
      scene.add(pl);
      this.candleFlames.push({ mesh: fl, light: pl, phase: idx * 2.3 });
    });

    // Low aisle candle pools flanking central nave (with contact shadow + warm amber floor pool)
    const candlePoolGeo = new THREE.PlaneGeometry(1.15, 1.15);
    const candlePoolMat = new THREE.MeshBasicMaterial({
      map: glowPoolTex,
      color: 0xffb866,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.disposables.push(candlePoolGeo, candlePoolMat);
    [
      [-0.68, 1.42],
      [0.68, 1.42],
      [-0.68, -1.0],
      [0.68, -1.0],
    ].forEach(([ax, az], idx) => {
      const c = new THREE.Mesh(candleGeo, waxMat);
      c.position.set(ax, 0.14, az);
      scene.add(c);
      const fl = new THREE.Mesh(flameGeo, flameMat);
      fl.position.set(ax, 0.31, az);
      scene.add(fl);
      const pl = new THREE.PointLight(0xffcb82, 0.42, 3.2, 2);
      pl.position.set(ax, 0.34, az);
      scene.add(pl);
      const cp = new THREE.Mesh(candlePoolGeo, candlePoolMat);
      cp.rotation.x = -Math.PI / 2;
      cp.position.set(ax, 0.005, az);
      scene.add(cp);
      this.candleFlames.push({ mesh: fl, light: pl, phase: (idx + 3) * 1.4 });
    });

    // Dark wooden pews in 5 rows on both sides of the central aisle
    const benchGeo = new THREE.BoxGeometry(2.65, 0.07, 0.48);
    const backRestGeo = new THREE.BoxGeometry(2.65, 0.52, 0.06);
    const pewEndGeo = new THREE.BoxGeometry(0.08, 0.92, 0.54);

    const pewRowZs = [1.4, 0.2, -1.0, -2.2, -3.4];
    const sideXs = [-1.95, 1.95];

    const shGeo = new THREE.PlaneGeometry(0.78, 0.78);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });

    pewRowZs.forEach((pz) => {
      sideXs.forEach((sx) => {
        const pew = new THREE.Group();
        pew.position.set(sx, 0, pz);

        const bench = new THREE.Mesh(benchGeo, darkWoodMat);
        bench.position.set(0, 0.45, 0);
        bench.castShadow = true;
        bench.receiveShadow = true;
        pew.add(bench);

        const backRest = new THREE.Mesh(backRestGeo, darkWoodMat);
        backRest.position.set(0, 0.72, 0.22);
        backRest.castShadow = true;
        pew.add(backRest);

        [-1.3, 1.3].forEach((ex) => {
          const end = new THREE.Mesh(pewEndGeo, darkWoodMat);
          end.position.set(ex, 0.46, 0);
          end.castShadow = true;
          pew.add(end);
        });
        scene.add(pew);
      });
    });

    // Populate pew seats: 1 appears at 0:00, section by section until all 20 pew spots filled at 1:18!
    const seatOffsets = [-0.82, 0.82];
    const spawnCoords: { x: number; z: number; sectionOrder: number }[] = [];
    pewRowZs.forEach((pz, rIdx) => {
      sideXs.forEach((sx, sIdx) => {
        seatOffsets.forEach((ox, oIdx) => {
          const x = sx + ox;
          const z = pz + 0.02;
          // Front left aisle is index 0 (visible from 0:00), rest fill section-by-section up to 74s
          const order = rIdx === 0 && sIdx === 0 && oIdx === 1
            ? 0
            : 1 + rIdx * 3 + sIdx * 2 + oIdx;
          spawnCoords.push({ x, z, sectionOrder: order });
        });
      });
    });
    spawnCoords.sort((a, b) => a.sectionOrder - b.sectionOrder);

    spawnCoords.forEach((sc, idx) => {
      const isHeroPew = idx === 0;
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: !isHeroPew,
      });
      // Standing quietly in their pew spaces facing the altar (-Z -> Math.PI,Wait! Let's ensure camera faces or 3/4 altar!)
      // Look toward aisle / camera 3/4 so faces & headphones & bowed heads read cleanly without showing backs!
      const faceYaw = (sc.x < 0 ? 0.36 : -0.36) + idleRootYawRad(1000 + idx, 6);
      actor.root.position.set(sc.x, 0, sc.z);
      actor.root.rotation.y = faceYaw;
      actor.root.visible = idx === 0;
      scene.add(actor.root);

      const shadow = new THREE.Mesh(shGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(sc.x, 0.004, sc.z);
      shadow.visible = idx === 0;
      scene.add(shadow);

      // Spread appearance timestamps across 0..74s (climax fills every seat!)
      const appearTime = idx === 0 ? -1 : 4 + (idx / spawnCoords.length) * 69;
      this.clones.push({
        actor,
        shadow,
        appearTime,
        phaseOffset: idx * 0.77,
        isFirstOne: isHeroPew,
      });
    });

    // Cathedral dust motes in stained light shafts
    const dCount = 180;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 19.1) * 0.5) * 6.5;
      dPos[i * 3 + 1] = 0.4 + ((i * 0.33) % 4.1);
      dPos[i * 3 + 2] = -4.2 + ((i * 0.71) % 7.5);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xd0daea,
      size: 0.022,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    this.disposables.push(
      darkWoodMat,
      stoneMat,
      stainedMat,
      waxMat,
      flameMat,
      shMat,
      dMat,
      floorGeo,
      backWallGeo,
      sideWallGeo,
      winGeo,
      shaftGeo,
      altarGeo,
      candleGeo,
      flameGeo,
      benchGeo,
      backRestGeo,
      pewEndGeo,
      shGeo,
      dGeo,
    );

    camera.position.set(0, 1.62, 5.4);
    camera.lookAt(0, 1.35, -3.5);
  }

  onAssetsChanged(): void {
    this.clones.forEach((c) => c.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // Every pew fills section by section by 1:18; stays filled after
    // Quiet impossible detail: during final surge, ONLY the first clone slowly raises his eyes toward the camera; nobody sings
    const firstRaisesHead = smoothstep(191.5, 197.5, t);

    for (let i = 0; i < this.clones.length; i++) {
      const cl = this.clones[i];
      const show = t >= cl.appearTime;
      cl.actor.root.visible = show;
      cl.shadow.visible = show;
      if (!show) continue;

      const headPitch = cl.isFirstOne
        ? THREE.MathUtils.lerp(26, 2, firstRaisesHead)
        : 26;

      cl.actor.setPose(
        {
          headPitchDeg: headPitch,
          breath: song.isSilence ? 0 : song.beatPulse * 0.25,
          clipKind: 'standingIdle',
          clipPhaseOffset: cl.phaseOffset,
          // Bowed and settled, each in his own way. The first one goes
          // nearly still as he raises his eyes to the camera.
          idleSeed: 1000 + i,
          idleAmount: cl.isFirstOne ? 0.5 - 0.3 * firstRaisesHead : 0.85,
          idleStyle: 'settled',
        },
        song.isSilence ? 0 : dt,
      );
    }

    // Light shafts breathe subtly with intensity & flicker candles
    for (let i = 0; i < this.shaftMats.length; i++) {
      this.shaftMats[i].opacity = song.isSilence
        ? 0.065
        : 0.055 + song.climaxFactor * 0.045 + song.beatPulse * 0.012;
    }
    for (let i = 0; i < this.candleFlames.length; i++) {
      const cf = this.candleFlames[i];
      const flk = song.isSilence ? 0 : Math.sin(t * 7.2 + cf.phase) * 0.05;
      cf.mesh.rotation.z = (i === 0 ? -0.15 : 0.15) + flk;
      cf.light.intensity = 0.75 + flk * 1.4;
    }

    if (!song.isSilence) {
      this.dustMesh.rotation.y = t * 0.018;
      this.dustMesh.position.y = Math.sin(t * 0.45) * 0.08;
      this.altarLight.position.x = Math.sin(t * 0.3) * 0.35;
    }

    if (cameraMode === 'one-take') {
      const push = song.climaxFactor * 1.7 + song.valleyFactor * 0.75;
      const cyc = Math.sin(t * ((Math.PI * 2) / 44) + 0.4) * 0.5 + 0.5; // robotic-crane lift cycle
      this.camera.position.set(Math.sin(t * 0.1) * 0.35, 1.56 + cyc * 3.1 - song.valleyFactor * 0.15, 5.4 + cyc * 0.9 - push);
      this.camera.lookAt(0, 1.28 - cyc * 0.25, -2.5);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.clones[0].actor.root.position),
      aperture: 0.16,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.clones = [];
    this.shaftMats = [];
    this.candleFlames = [];
  }
}
