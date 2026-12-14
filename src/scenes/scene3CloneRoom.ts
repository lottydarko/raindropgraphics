import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor, idleRootYawRad } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDampConcreteTextures,
  getSharedBrushedMetalTextures,
  getSharedCornerGrimeTexture,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addBaseboardBox,
  addCryoMorgueWallBay,
  addElectricalOutlet,
  addFlightCaseCluster,
  addFloorCable,
  addIndustrialPumpTower,
  addLedStrip,
  addServerTelemetryRack,
  addWallTelemetryScreen,
} from '../engine/roomDetails';

interface CloneSlot {
  actor: ManActor;
  shadow: THREE.Mesh;
  appearBeat: number;
  desyncDelay: number;
  phaseOffset: number;
  breathRate: number;
  basePos: THREE.Vector3;
  isFastBreather: boolean;
  isBlinker: boolean;
}

function hash01(i: number): number {
  const x = Math.sin(i * 91.7 + 19.3) * 43758.5453;
  return x - Math.floor(x);
}

export class CloneRoomSimulation implements RoomSimulation {
  public readonly id = 3;

  private camera!: THREE.PerspectiveCamera;
  private clones: CloneSlot[] = [];
  private stripLights: THREE.Mesh[] = [];
  private stripMats: THREE.MeshBasicMaterial[] = [];
  private stripPointLights: THREE.PointLight[] = [];
  private hazeMesh!: THREE.Points;
  private keyLight!: THREE.DirectionalLight;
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

    const fogColor = 0x161d19;
    scene.background = new THREE.Color(fogColor);
    scene.fog = new THREE.FogExp2(fogColor, 0.082);

    const concrete = createDampConcreteTextures(this.maxAniso, 4, 3);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(concrete.map, concrete.roughnessMap, concrete.bumpMap, shadowTex);

    const hemi = new THREE.HemisphereLight(0xa3bfb0, 0x141916, 0.88);
    scene.add(hemi);

    const rearGlow = new THREE.PointLight(0x28d6b4, 2.2, 12, 1.5);
    rearGlow.position.set(0, 2.5, -16.5);
    scene.add(rearGlow);

    this.keyLight = new THREE.DirectionalLight(0xdaf0e2, 1.55);
    this.keyLight.position.set(0, 3.3, 3.8);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    const wallMat = new THREE.MeshStandardMaterial({
      map: concrete.map,
      roughnessMap: concrete.roughnessMap,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.015,
      roughness: 0.72,
      metalness: 0.08,
    });
    // Damp reflective concrete corridor floor
    const floorMat = new THREE.MeshStandardMaterial({
      map: concrete.map,
      roughnessMap: concrete.roughnessMap,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.009,
      roughness: 0.28,
      metalness: 0.22,
    });

    const floorGeo = new THREE.PlaneGeometry(7.2, 26);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, -6.5);
    floor.receiveShadow = true;
    scene.add(floor);

    const ceiling = new THREE.Mesh(floorGeo, wallMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 3.55, -6.5);
    scene.add(ceiling);

    const sideWallGeo = new THREE.PlaneGeometry(26, 3.6);
    const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-3.45, 1.8, -6.5);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(3.45, 1.8, -6.5);
    rightWall.receiveShadow = true;
    scene.add(rightWall);

    const backWallGeo = new THREE.PlaneGeometry(7.2, 3.6);
    const backWall = new THREE.Mesh(backWallGeo, wallMat);
    backWall.position.set(0, 1.8, -19.2);
    scene.add(backWall);

    const brushed = getSharedBrushedMetalTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();

    const ductGeo = new THREE.BoxGeometry(0.65, 0.45, 26);
    const ductMat = new THREE.MeshStandardMaterial({
      color: 0x262d29,
      roughnessMap: brushed.roughnessMap,
      bumpMap: brushed.bumpMap,
      bumpScale: 0.008,
      roughness: 0.48,
      metalness: 0.58,
    });
    [-3.12, 3.12].forEach((dx) => {
      const duct = new THREE.Mesh(ductGeo, ductMat);
      duct.position.set(dx, 3.3, -6.5);
      scene.add(duct);
    });

    // Concrete wall pilaster ribs, baseboards & damp floor-wall grime
    const pilasterGeo = new THREE.BoxGeometry(0.16, 3.55, 0.24);
    const pilMat = new THREE.MeshStandardMaterial({
      color: 0x2b312d,
      roughnessMap: concrete.roughnessMap,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.014,
      roughness: 0.78,
    });
    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    for (let z = 1.5; z >= -16.5; z -= 4.5) {
      [-3.38, 3.38].forEach((px, pIdx) => {
        const pil = new THREE.Mesh(pilasterGeo, pilMat);
        pil.position.set(px, 1.775, z);
        scene.add(pil);
        const accent = Math.abs(Math.round(z)) % 2 === 1 ? 0x26f2bd : 0x3896ff;
        addLedStrip(scene, 0.022, 3.1, 0.024, px + (pIdx === 0 ? 0.09 : -0.09), 1.65, z, accent, 0, 0, 0, false);
      });
    }
    // High side-wall telemetry screens & rear corridor bay machinery behind clones (z <= -13.6)
    for (const [sz, col1, col2] of [[-3.6, '#26f2bd', '#d448ff'], [-8.6, '#3896ff', '#26f2bd'], [-13.6, '#d448ff', '#26f2bd']] as const) {
      addWallTelemetryScreen(scene, -3.41, 2.05, sz, Math.PI / 2, 0.92, 0.56, col1, col2);
      addWallTelemetryScreen(scene, 3.41, 2.05, sz, -Math.PI / 2, 0.92, 0.56, col2, col1);
    }
    for (const sx of [-1, 1]) {
      addServerTelemetryRack(scene, sx * 2.9, 0, -14.8, -sx * Math.PI / 2, 0x26f2bd, 0xd448ff);
      addIndustrialPumpTower(scene, sx * 2.85, 0, -17.2, -sx * Math.PI / 2, 0x3896ff);
      addCryoMorgueWallBay(scene, sx * 1.45, 0, -18.95, 0, 0x26f2bd, 0xd448ff);
    }
    addFlightCaseCluster(scene, 0, 0, -17.6, 0.12, 0x26f2bd);
    addLedStrip(scene, 6.2, 0.028, 0.028, 0, 3.35, -19.12, 0x26f2bd, 0, 0, 0, false);
    addLedStrip(scene, 6.2, 0.022, 0.022, 0, 0.16, -19.12, 0xd448ff, 0, 0, 0, false);

    [-3.15, 3.15].forEach((gx) => {
      const grime = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 26), grimeMat);
      grime.rotation.x = -Math.PI / 2;
      grime.rotation.z = gx < 0 ? -Math.PI / 2 : Math.PI / 2;
      grime.position.set(gx, 0.003, -6.5);
      scene.add(grime);
      this.disposables.push(grime.geometry);
    });

    // Glossy damp puddle specular patches catching fluorescent strips
    const puddleMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e2823,
      roughness: 0.08,
      metalness: 0.12,
      transparent: true,
      opacity: 0.36,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      alphaMap: glowTex,
      depthWrite: false,
    });
    const puddleCoords: [number, number, number, number][] = [
      [-0.6, -1.2, 2.2, 1.6],
      [1.1, -4.4, 2.5, 1.9],
      [-0.8, -8.2, 2.8, 2.0],
      [0.4, -12.0, 2.4, 1.7],
    ];
    puddleCoords.forEach(([px, pz, pw, pd]) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd), puddleMat);
      p.rotation.x = -Math.PI / 2;
      p.position.set(px, 0.003, pz);
      scene.add(p);
      this.disposables.push(p.geometry);
    });
    // Corridor baseboards, wall electrical boxes, air vents & damp floor cable runs
    for (const sx of [-1, 1]) {
      addBaseboardBox(scene, 0.05, 0.14, 24, sx * 3.42, 0.07, -6.5, 0, 0x1e2420, this.disposables);
      for (const ez of [-1.2, -5.8, -10.5]) {
        addElectricalOutlet(scene, sx * 3.43, 0.42, ez, -sx * Math.PI / 2);
      }
      addAirVent(scene, sx * 3.43, 2.75, -3.6, -sx * Math.PI / 2, 1.15);
      addAirVent(scene, sx * 3.43, 2.75, -9.8, -sx * Math.PI / 2, 1.15);
    }
    addFloorCable(
      scene,
      [
        [-3.4, 0.015, -1.2],
        [-2.75, 0.014, -2.1],
        [-2.95, 0.014, -4.4],
        [-3.4, 0.015, -5.8],
      ],
      0.013,
      this.disposables,
    );
    addFloorCable(
      scene,
      [
        [3.4, 0.015, -10.5],
        [2.75, 0.014, -13.2],
        [2.9, 0.014, -15.8],
        [1.4, 0.015, -18.8],
      ],
      0.014,
      this.disposables,
    );
    this.disposables.push(pilasterGeo, pilMat, grimeMat, puddleMat);

    // Fluorescent ceiling tubes front to back + aluminum fixture hoods
    const tubeGeo = new THREE.BoxGeometry(1.5, 0.06, 0.16);
    const hoodGeo = new THREE.BoxGeometry(1.62, 0.05, 0.28);
    this.disposables.push(hoodGeo);
    const tubeZs = [1.5, -2.0, -5.5, -9.0, -12.5, -16.0];
    tubeZs.forEach((z, idx) => {
      const hood = new THREE.Mesh(hoodGeo, ductMat);
      hood.position.set(0, 3.52, z);
      scene.add(hood);
      const tMat = new THREE.MeshBasicMaterial({ color: 0xdff6ea });
      const tube = new THREE.Mesh(tubeGeo, tMat);
      tube.position.set(0, 3.48, z);
      scene.add(tube);
      this.stripLights.push(tube);
      this.stripMats.push(tMat);
      this.disposables.push(tMat);

      if (idx < 3) {
        const pl = new THREE.PointLight(0xd9f2e4, 0.9, 6.5, 2);
        pl.position.set(0, 3.25, z);
        scene.add(pl);
        this.stripPointLights.push(pl);
      }
    });

    // Subtle rising damp mist particles in corridor
    const hCount = 150;
    const hPos = new Float32Array(hCount * 3);
    for (let i = 0; i < hCount; i++) {
      hPos[i * 3] = (hash01(i * 3 + 1) - 0.5) * 6.2;
      hPos[i * 3 + 1] = 0.08 + hash01(i * 7 + 2) * 3.1;
      hPos[i * 3 + 2] = 2.0 - hash01(i * 11 + 3) * 18.0;
    }
    const hGeo = new THREE.BufferGeometry();
    hGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
    const hMat = new THREE.PointsMaterial({
      color: 0xaac4b4,
      size: 0.025,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.hazeMesh = new THREE.Points(hGeo, hMat);
    scene.add(this.hazeMesh);

    const shGeo = new THREE.PlaneGeometry(0.85, 0.85);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });

    this.disposables.push(
      wallMat,
      floorMat,
      ductMat,
      floorGeo,
      sideWallGeo,
      backWallGeo,
      ductGeo,
      tubeGeo,
      hGeo,
      hMat,
      shGeo,
      shMat,
    );

    const coords: { row: number; col: number; x: number; z: number; dist: number }[] = [];
    const cols = 5;
    const rows = 9;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const stagger = r % 2 === 1 ? 0.46 : 0;
        const x = (c - 2) * 0.98 + stagger - (r % 2 === 1 ? 0.22 : 0);
        const z = -r * 1.35;
        const dist = r * 1.4 + Math.abs(c - 2) * 0.55;
        coords.push({ row: r, col: c, x, z, dist });
      }
    }
    coords.sort((a, b) => a.dist - b.dist);

    coords.forEach((pt, idx) => {
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: idx >= 6,
      });
      actor.root.position.set(pt.x, 0, pt.z);
      // Uncanny grid, but nobody squared to the exact same degree
      actor.root.rotation.y = idleRootYawRad(300 + idx, 4);
      actor.root.visible = idx === 0;
      scene.add(actor.root);

      const shadow = new THREE.Mesh(shGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(pt.x, 0.004, pt.z);
      shadow.visible = idx === 0;
      scene.add(shadow);

      this.clones.push({
        actor,
        shadow,
        appearBeat: idx,
        desyncDelay: hash01(idx * 13 + 5),
        phaseOffset: hash01(idx * 29 + 2) * 5.0,
        breathRate: idx === 2 ? 2.4 : 0.75 + hash01(idx * 17) * 0.5,
        basePos: new THREE.Vector3(pt.x, 0, pt.z),
        isFastBreather: idx === 2,
        isBlinker: idx === 0,
      });
    });

    camera.position.set(0, 1.54, 3.6);
    camera.lookAt(0, 1.42, -2.5);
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

    const visibleCount = song.isSilence
      ? this.clones.length
      : Math.min(this.clones.length, song.beatIndex + 1);

    const turnIn = smoothstep(72.5, 73.1, t);
    const afterClimax = t > 82.424;

    if (cameraMode === 'one-take') {
      const introPull = smoothstep(0, 35, t) * 0.45;
      const climaxZoom = song.climaxFactor * 1.58;
      const surgeZoom = song.surgeFactor * 0.48;
      const beatMicro = song.isSilence ? 0 : song.beatPulse * 0.018;
      const cyc = Math.sin(t * ((Math.PI * 2) / 40) + 1) * 0.5 + 0.5; // robotic-crane lift cycle
      this.camera.position.set(
        Math.sin(t * 0.13) * 1.25 * (1 - song.climaxFactor * 0.5),
        1.56 + cyc * 1.38 - climaxZoom * 0.04,
        3.45 + introPull + cyc * 1.25 - climaxZoom - surgeZoom - beatMicro,
      );
      this.camera.lookAt(0, 1.46 - cyc * 0.55 - climaxZoom * 0.02, -2.0 - cyc);
    }

    // Back-to-front fluorescent tubes dim out during the quiet valley, stay low into surge
    for (let i = 0; i < this.stripMats.length; i++) {
      const depthIdx = this.stripMats.length - 1 - i; // 0 = farthest back
      const shutWave = smoothstep(118 + depthIdx * 5, 130 + depthIdx * 5, t);
      const returnWave = smoothstep(186, 194, t);
      const level = song.isSilence
        ? i === 0
          ? 0.55
          : 0.1
        : clamp01(1 - shutWave * 0.92 * (1 - returnWave * 0.55));
      const flicker =
        !song.isSilence && level > 0.08 && level < 0.9
          ? 0.85 + 0.15 * Math.sin(t * 28 + i * 3.1)
          : 1;
      const finalL = level * flicker;
      this.stripMats[i].color.setRGB(0.87 * finalL, 0.96 * finalL, 0.91 * finalL);
      if (i < this.stripPointLights.length) {
        this.stripPointLights[i].intensity = 0.9 * finalL;
      }
    }

    if (!song.isSilence) {
      this.hazeMesh.position.y = Math.sin(t * 0.35) * 0.08;
      this.hazeMesh.position.x = Math.cos(t * 0.24) * 0.06;
    }

    // Quiet impossible detail in final surge: nearest front clone steps 0.32m closer toward camera
    const frontStep = song.isSilence
      ? 0.32
      : smoothstep(191.5, 198.0, t) * 0.32;

    const silenceBlink =
      t >= 224.2 && t <= 224.6 ? Math.sin(((t - 224.2) / 0.4) * Math.PI) : 0;

    for (let i = 0; i < this.clones.length; i++) {
      const slot = this.clones[i];
      const shouldShow = i < visibleCount;
      slot.actor.root.visible = shouldShow;
      slot.shadow.visible = shouldShow;
      if (!shouldShow) continue;

      const zOff = i === 0 ? frontStep : 0;
      slot.actor.root.position.set(slot.basePos.x, 0, slot.basePos.z + zOff);
      slot.shadow.position.set(slot.basePos.x, 0.004, slot.basePos.z + zOff);

      let headYaw = 0;
      if (t >= 72.5 && t <= 82.424) {
        headYaw = turnIn * 54;
      } else if (afterClimax && t < 120) {
        const returnStart = 83.0 + slot.desyncDelay * 26.0;
        const returnFrac = 1 - smoothstep(returnStart, returnStart + 2.2, t);
        headYaw = returnFrac * 54;
      }

      const headRoll = song.isSilence ? 0 : song.surgeFactor * 7;
      // Out-of-sync breathing + one fast breather
      const asyncBreath = song.isSilence
        ? 0
        : (Math.sin(t * slot.breathRate * 2.2 + slot.phaseOffset) * 0.5 + 0.5) *
          (slot.isFastBreather ? 0.95 : 0.45);

      const beatWave = song.isSilence
        ? 0
        : Math.sin((t * Math.PI) / 0.606061 - slot.basePos.z * 0.35) * (0.4 + song.intensity * 1.1);
      slot.actor.setPose(
        {
          headYawDeg: headYaw,
          headPitchDeg: beatWave * 1.4,
          headRollDeg: headRoll,
          shoulderBounce: song.isSilence ? 0 : Math.max(0, beatWave) * 0.35,
          eyeClosed: slot.isBlinker ? silenceBlink : 0,
          breath: asyncBreath,
          clipKind: 'standingIdle',
          clipPhaseOffset: slot.phaseOffset,
          // Each clone his own posture; it pulls back while the whole room
          // does the synchronized head turn, then the people come back.
          idleSeed: 300 + i,
          idleAmount: 0.78 - 0.45 * clamp01(Math.abs(headYaw) / 54),
          idleStyle: 'standing',
        },
        song.isSilence ? 0 : dt,
      );
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.clones[0].actor.root.position),
      aperture: 0.18,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.clones = [];
    this.stripLights = [];
    this.stripMats = [];
    this.stripPointLights = [];
  }
}
