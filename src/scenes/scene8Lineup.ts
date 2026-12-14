import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, easeInOutCubic, smoothstep } from '../engine/songMap';
import { AssetStore, ClipKey } from '../engine/AssetStore';
import { CameraMode, CrashZoomEvent, evaluateCrashZoomMultiplier, focalMmToFovDeg } from '../engine/cinematicDirector';
import { GestureMode, ManActor, idleRootYawRad } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDampConcreteTextures,
  getSharedCornerGrimeTexture,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addElectricalOutlet,
  addFloorCable,
} from '../engine/roomDetails';

const LINEUP_CRASH_ZOOMS: readonly CrashZoomEvent[] = [
  { atSec: 17.2, mult: 2.05, holdSec: 1.45 },
  { atSec: 36.8, mult: 2.15, holdSec: 1.55 },
  { atSec: 69.5, mult: 2.2, holdSec: 1.5 },
  { atSec: 108.4, mult: 2.1, holdSec: 1.6 },
  { atSec: 148.5, mult: 2.25, holdSec: 1.75 },
  { atSec: 189.0, mult: 2.1, holdSec: 1.5 },
];

interface LineupSlot {
  actor: ManActor;
  shadow: THREE.Mesh;
  x: number;
  phaseOffset: number;
  personaGestures: GestureMode[];
  cockyLean: number;
  headSnapBias: number;
}

const PERSONAS: { gestures: GestureMode[]; lean: number; snap: number }[] = [
  { gestures: ['point', 'waveOff', 'nod'], lean: 6, snap: 1 }, // 0: cocky smirk & point
  { gestures: ['chop', 'point', 'beatChest'], lean: 10, snap: 1.2 }, // 1: aggressive bars
  { gestures: ['preacher', 'chop', 'count'], lean: 4, snap: 0.9 }, // 2: preacher wide arms
  { gestures: ['beatChest', 'point', 'beckon'], lean: 8, snap: 1.1 }, // 3: center commander
  { gestures: ['beckon', 'waveOff', 'count'], lean: -3, snap: 0.95 }, // 4: almost laughing taunt
  { gestures: ['count', 'chop', 'point'], lean: 7, snap: 1.15 }, // 5: rhythmic bar counter
  { gestures: ['waveOff', 'beckon', 'beatChest'], lean: 5, snap: 1.05 }, // 6: dismissive swagger
];

const HOP_ORDER = [0, 5, 2, 6, 1, 4, 3];

export class LineupSimulation implements RoomSimulation {
  public readonly id = 8;

  private camera!: THREE.PerspectiveCamera;
  private slots: LineupSlot[] = [];
  private sweepSpot!: THREE.SpotLight;
  private sweepCone!: THREE.Mesh;
  private spotFloorPool!: THREE.Mesh;
  private spotHousing!: THREE.Mesh;
  private surgeSpots: THREE.PointLight[] = [];
  private dustMesh!: THREE.Points;
  private camPosSmooth = new THREE.Vector3(-1.6, 3.3, 6.5); // opens on the crane, descends
  private lookSmooth = new THREE.Vector3(0, 1.38, -0.5);
  private fovSmooth = focalMmToFovDeg(26);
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

    scene.background = new THREE.Color(0x07080a);
    scene.fog = new THREE.FogExp2(0x07080a, 0.068);

    const concrete = createDampConcreteTextures(this.maxAniso, 5, 2);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(concrete.map, concrete.roughnessMap, concrete.bumpMap, shadowTex);

    const hemi = new THREE.HemisphereLight(0x454b57, 0x060709, 0.3);
    scene.add(hemi);

    // One hard picking spotlight
    this.sweepSpot = new THREE.SpotLight(0xfafcff, 5.4, 12, Math.PI * 0.13, 0.32, 1.4);
    this.sweepSpot.position.set(0, 3.6, 3.3);
    this.sweepSpot.target.position.set(0, 1.35, -0.45);
    this.sweepSpot.castShadow = true;
    this.sweepSpot.shadow.mapSize.set(1024, 1024);
    this.sweepSpot.shadow.bias = -0.0005;
    scene.add(this.sweepSpot);
    scene.add(this.sweepSpot.target);

    const coneGeo = new THREE.ConeGeometry(0.88, 4.1, 24, 1, true);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xe6edf6,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.sweepCone = new THREE.Mesh(coneGeo, coneMat);
    scene.add(this.sweepCone);

    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x353940,
      map: concrete.map,
      roughnessMap: concrete.roughnessMap,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.012,
      roughness: 0.78,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x202329,
      map: concrete.map,
      roughnessMap: concrete.roughnessMap,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.008,
      roughness: 0.28,
      metalness: 0.16,
    });

    const floorGeo = new THREE.PlaneGeometry(16, 12);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallGeo = new THREE.PlaneGeometry(16, 5.2);
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(0, 2.6, -1.05);
    backWall.receiveShadow = true;
    scene.add(backWall);

    // Enclosing side walls, ceiling, baseboard & corner grime
    const sideWallGeo = new THREE.PlaneGeometry(12, 5.2);
    for (const sx of [-1, 1]) {
      const sw = new THREE.Mesh(sideWallGeo, wallMat);
      sw.position.set(sx * 6.8, 2.6, 3.2);
      sw.rotation.y = -sx * Math.PI / 2;
      sw.receiveShadow = true;
      scene.add(sw);
    }
    const ceilGeo = new THREE.PlaneGeometry(16, 12);
    const ceil = new THREE.Mesh(ceilGeo, wallMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, 5.1, 3.0);
    scene.add(ceil);

    const baseGeo = new THREE.BoxGeometry(14, 0.14, 0.06);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.8 });
    const baseboard = new THREE.Mesh(baseGeo, baseMat);
    baseboard.position.set(0, 0.07, -1.03);
    scene.add(baseboard);

    const markGeo = new THREE.PlaneGeometry(8.8, 0.045);
    const markMat = new THREE.MeshBasicMaterial({ color: 0x9aa0a8, transparent: true, opacity: 0.45 });
    const standLine = new THREE.Mesh(markGeo, markMat);
    standLine.rotation.x = -Math.PI / 2;
    standLine.position.set(0, 0.003, -0.05);
    scene.add(standLine);

    const grimeMat = new THREE.MeshBasicMaterial({
      map: getSharedCornerGrimeTexture(), transparent: true, opacity: 0.7, depthWrite: false,
    });
    const grimeGeo = new THREE.PlaneGeometry(14, 0.85);
    const backGrime = new THREE.Mesh(grimeGeo, grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.004, -0.62);
    scene.add(backGrime);

    // Practical overhead light rail & spotlight housing + floor bounce decal
    const rigPipeGeo = new THREE.CylinderGeometry(0.028, 0.028, 9.6, 10);
    rigPipeGeo.rotateZ(Math.PI / 2);
    const rigPipe = new THREE.Mesh(rigPipeGeo, baseMat);
    rigPipe.position.set(0, 3.92, 3.25);
    scene.add(rigPipe);
    const spotHousingGeo = new THREE.CylinderGeometry(0.11, 0.16, 0.34, 14);
    this.spotHousing = new THREE.Mesh(spotHousingGeo, baseMat);
    this.spotHousing.position.set(0, 3.74, 3.25);
    scene.add(this.spotHousing);
    const poolGeo = new THREE.PlaneGeometry(2.6, 2.6);
    const poolMat = new THREE.MeshBasicMaterial({
      map: getSharedSoftGlowTexture(), color: 0xdbe6f6, transparent: true, opacity: 0.16,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.spotFloorPool = new THREE.Mesh(poolGeo, poolMat);
    this.spotFloorPool.rotation.x = -Math.PI / 2;
    this.spotFloorPool.position.set(0, 0.005, -0.35);
    scene.add(this.spotFloorPool);
    this.disposables.push(
      sideWallGeo, ceilGeo, baseGeo, baseMat, markGeo, markMat, grimeMat, grimeGeo,
      rigPipeGeo, spotHousingGeo, poolGeo, poolMat,
    );
    addElectricalOutlet(scene, -4.2, 0.42, -1.03, 0);
    addElectricalOutlet(scene, 4.2, 0.42, -1.03, 0);
    addAirVent(scene, -4.6, 3.3, -1.03, 0, 1.25);
    addAirVent(scene, 4.6, 3.3, -1.03, 0, 1.25);
    addFloorCable(
      scene,
      [
        [4.2, 0.015, -1.0],
        [4.65, 0.013, 0.4],
        [4.4, 0.013, 2.2],
      ],
      0.012,
      this.disposables,
    );

    const lineGeo = new THREE.BoxGeometry(10.5, 0.006, 0.004);
    const lineMat = new THREE.MeshStandardMaterial({ color: 0x565c64, roughness: 0.8 });
    for (let h = 1.4; h <= 2.1; h += 0.12) {
      const line = new THREE.Mesh(lineGeo, lineMat);
      line.position.set(0, h, -1.03);
      scene.add(line);
    }

    const shGeo = new THREE.PlaneGeometry(0.9, 0.9);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });

    const dCount = 120;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 13.7) * 0.5) * 8.2;
      dPos[i * 3 + 1] = 0.25 + ((i * 0.37) % 2.9);
      dPos[i * 3 + 2] = -0.8 + ((i * 0.53) % 3.0);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xd0d6e0,
      size: 0.019,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    this.disposables.push(
      coneMat,
      wallMat,
      floorMat,
      lineMat,
      shMat,
      dMat,
      coneGeo,
      floorGeo,
      wallGeo,
      lineGeo,
      shGeo,
      dGeo,
    );

    // 7 clones with distinct braggadocious rap personas (all facing camera sharply)
    const count = 7;
    const spacing = 1.05;
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * spacing;
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: false,
        cloneMaterials: true,
      });
      actor.root.position.set(x, 0, -0.5);
      actor.root.rotation.y = idleRootYawRad(800 + i, 3.5);
      scene.add(actor.root);

      const shadow = new THREE.Mesh(shGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(x, 0.004, -0.5);
      scene.add(shadow);

      const pl = new THREE.PointLight(0xf6f8fc, 0, 4.4, 1.7);
      pl.position.set(x, 2.75, 0.72);
      scene.add(pl);
      this.surgeSpots.push(pl);

      const p = PERSONAS[i % PERSONAS.length];
      this.slots.push({
        actor,
        shadow,
        x,
        phaseOffset: i * 0.87,
        personaGestures: p.gestures,
        cockyLean: p.lean,
        headSnapBias: p.snap,
      });
    }

    camera.position.set(0, 1.48, 5.8);
    camera.lookAt(0, 1.38, -0.5);
  }

  onAssetsChanged(): void {
    this.slots.forEach((sl) => sl.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const vocal = assets.evaluateVocalAndJaw(t);

    // Valley (2:06-2:54): ONE man alone in hard overhead light (center clone #3 visible/lit)
    const inValleySolo = song.valleyFactor > 0.35;
    // Climax 1:18 (76.0..82.5s): all clones snap lit together rapping & taunting
    const allClimaxLit =
      smoothstep(76.2, 77.2, t) * (1 - smoothstep(81.8, 83.2, t));
    const allSurge =
      smoothstep(191.2, 192.0, t) * (1 - smoothstep(195.0, 196.2, t)) * 0.45;
    const allLit = clamp01(Math.max(allClimaxLit, allSurge));

    // Active clone selection synced to vocal phrase index (non-adjacent jumps!)
    const activePhraseIdx = vocal.phraseIndex;
    const curSlotIdx = inValleySolo
      ? 3
      : HOP_ORDER[activePhraseIdx % HOP_ORDER.length];
    const nextSlotIdx = inValleySolo
      ? 3
      : HOP_ORDER[(activePhraseIdx + 1) % HOP_ORDER.length];

    // Anticipate whip-pan 0.28s before next vocal line starts; occasional late catch-up breath!
    let camFocusX = this.slots[curSlotIdx].x;
    let spotX = this.slots[curSlotIdx].x;
    if (!inValleySolo && vocal.nextPhrase) {
      const timeToNext = vocal.nextPhrase.startSec - t;
      const isLateCatch = activePhraseIdx % 3 === 1;
      const whipLead = isLateCatch ? -0.14 : 0.28;
      if (timeToNext < whipLead) {
        const u = easeInOutCubic(clamp01((whipLead - timeToNext) / 0.36));
        spotX = THREE.MathUtils.lerp(this.slots[curSlotIdx].x, this.slots[nextSlotIdx].x, u);
        camFocusX = THREE.MathUtils.lerp(this.slots[curSlotIdx].x, this.slots[nextSlotIdx].x, u);
      }
    }

    this.sweepSpot.target.position.set(spotX, 1.38, -0.35);
    this.sweepSpot.position.set(spotX * 0.55, 3.65, 3.25);
    this.sweepSpot.intensity = song.isSilence ? 2.2 : 5.4 * (1 - allLit * 0.35);

    this.spotHousing.position.set(spotX * 0.55, 3.74, 3.25);
    this.spotHousing.lookAt(this.sweepSpot.target.position);
    this.spotHousing.rotateX(Math.PI / 2);
    this.spotFloorPool.position.set(spotX, 0.005, -0.35);
    (this.spotFloorPool.material as THREE.MeshBasicMaterial).opacity = allLit > 0.4 ? 0.06 : 0.17;

    this.sweepCone.position.lerpVectors(this.sweepSpot.position, this.sweepSpot.target.position, 0.5);
    this.sweepCone.lookAt(this.sweepSpot.target.position);
    this.sweepCone.rotateX(Math.PI / 2);
    this.sweepCone.visible = allLit < 0.75;

    for (let i = 0; i < this.surgeSpots.length; i++) {
      this.surgeSpots[i].intensity = allLit * 2.4;
    }

    if (!song.isSilence) {
      this.dustMesh.rotation.y = t * 0.025;
    }

    for (let i = 0; i < this.slots.length; i++) {
      const sl = this.slots[i];
      if (inValleySolo && i !== 3) {
        sl.actor.root.visible = false;
        sl.shadow.visible = false;
        continue;
      }
      sl.actor.root.visible = true;
      sl.shadow.visible = true;

      const isActive =
        allLit > 0.4 ||
        (i === curSlotIdx && !song.isSilence) ||
        (inValleySolo && i === 3);

      const distToSpot = Math.abs(sl.x - spotX);
      const spotFactor = clamp01(1 - distToSpot / 0.95);
      const brightness = inValleySolo
        ? 1.0
        : Math.max(allLit, 0.14 + spotFactor * 0.86);

      // Highlighted clone steps aggressively forward toward lens while rapping, then steps back
      const stepFwd = isActive && !song.isSilence ? 0.24 : 0;
      const curZ = THREE.MathUtils.lerp(sl.actor.root.position.z, -0.5 + stepFwd, 0.16);
      sl.actor.root.position.set(sl.x, 0, curZ);
      sl.shadow.position.set(sl.x, 0.004, curZ);

      const accent = song.isSilence ? 0 : song.beatPulse;
      const gIdx = (song.barIndex + i) % sl.personaGestures.length;
      const activeGesture: GestureMode =
        isActive && (vocal.inPhrase || allLit > 0.4) && !song.isSilence
          ? sl.personaGestures[gIdx]
          : 'none';

      const jawDeg =
        isActive && !song.isSilence
          ? vocal.jawDeg
          : 0;

      const desiredClip: ClipKey =
        isActive && !song.isSilence
          ? activeGesture === 'point'
            ? 'pointForward'
            : activeGesture === 'nod'
              ? 'nod'
              : 'standingIdle'
          : 'standingIdle';

      sl.actor.setPose(
        {
          jawDeg,
          headPitchDeg: isActive && !song.isSilence ? -3 + accent * 6 * sl.headSnapBias : 2,
          headYawDeg: isActive ? Math.sin(t * 2.1 + i) * 6 : 0,
          headRollDeg: isActive && !song.isSilence ? Math.sin(t * 1.6 + i) * 4 : 0,
          torsoLeanDeg: isActive && !song.isSilence ? sl.cockyLean + accent * 4 : 0,
          shoulderBounce: isActive && !song.isSilence ? accent * 0.85 : 0,
          gestureMode: activeGesture,
          gesturePhase: t * 2.6 + i * 0.4,
          gestureIntensity: allLit > 0.4 ? 1.05 : 0.92,
          brightness,
          breath: song.isSilence ? 0 : song.beatPulse * 0.28,
          clipKind: desiredClip,
          clipPhaseOffset: sl.phaseOffset,
          // The ones waiting their turn stand like seven different men.
          // The rig hard-guards idle off under any gesture or scripted
          // clip, so the highlighted rapper is never touched.
          idleSeed: 800 + i,
          idleAmount: 0.95,
          idleStyle: 'standing',
        },
        song.isSilence ? 0 : dt,
      );
    }

    // Found-footage handheld whip-pan chase camera when cameraMode === 'sequence'
    if (cameraMode === 'sequence') {
      const isEstablishing = t < 5.0;
      let targetCamX = 0;
      let targetCamY = 1.48;
      let targetCamZ = 5.8;
      let targetLookX = 0;
      let targetLookY = 1.38;
      let targetMm = 26;

      // Robotic-crane windows meshed into the handheld chase: the boom
      // (slow, inertia-smoothed below) lifts to a high tracking angle that
      // still follows the spotlighted man, then hands back to the whip-pan.
      const craneWin = [[18, 27], [56, 65], [96, 106], [144, 154], [200, 210]]
        .find(([a, b]) => t >= a && t < b);
      const craneMode = !!craneWin || isEstablishing || allLit > 0.5;
      if (isEstablishing || allLit > 0.5 || song.isSilence) {
        // Opening crane descent; 1:18 boom high over all 7 taunting clones
        const orbit = allLit > 0.5 && !song.isSilence ? Math.sin(t * 0.9) * 2.2 : 0;
        const descend = smoothstep(0, 5, t);
        targetCamX = allLit > 0.5 ? orbit : -1.6 * (1 - descend);
        targetCamY = song.isSilence ? 1.48 : allLit > 0.5 ? 3.05 : THREE.MathUtils.lerp(3.3, 1.62, descend);
        targetCamZ = allLit > 0.5 ? 5.7 : THREE.MathUtils.lerp(6.5, 5.7, descend);
        targetLookX = 0;
        targetLookY = allLit > 0.5 ? 1.15 : 1.3;
        targetMm = allLit > 0.5 ? 24 : 26;
      } else if (craneWin) {
        const u = clamp01((t - craneWin[0]) / (craneWin[1] - craneWin[0]));
        const swing = (craneWin[0] % 40 < 20 ? 1 : -1) * THREE.MathUtils.lerp(-1.7, 1.7, u * u * (3 - 2 * u));
        targetCamX = camFocusX * 0.5 + swing;
        targetCamY = 3.4;
        targetCamZ = 5.0;
        targetLookX = camFocusX * 0.75;
        targetLookY = 1.12;
        targetMm = 30;
      } else if (inValleySolo) {
        // Solo center man close-up/medium push
        targetCamX = Math.sin(t * 0.4) * 0.22;
        targetCamY = 1.54;
        targetCamZ = 2.65;
        targetLookX = 0;
        targetLookY = 1.54;
        targetMm = 48;
      } else {
        // Whip-pan to highlighted face + push in during bar
        const phraseU = vocal.currentPhrase
          ? clamp01(
              (t - vocal.currentPhrase.startSec) /
                Math.max(0.2, vocal.currentPhrase.endSec - vocal.currentPhrase.startSec),
            )
          : 0.5;
        const overshoot = Math.sin(phraseU * Math.PI) * 0.14 * (activePhraseIdx % 2 === 0 ? 1 : -1);
        targetCamX = camFocusX * 0.85 + overshoot;
        targetCamY = 1.56 + Math.sin(t * 2.2) * 0.025;
        targetCamZ = THREE.MathUtils.lerp(2.75, 1.95, phraseU);
        targetLookX = camFocusX;
        targetLookY = 1.54;
        targetMm = THREE.MathUtils.lerp(36, 48, phraseU);
      }

      // Crane axes spool/brake slowly; handheld chase stays whip-fast.
      const followAlpha = song.isSilence ? 1 : craneMode ? Math.min(1, dt * 2.3 + 0.035) : Math.min(1, dt * 8.5 + 0.14);
      this.camPosSmooth.lerp(new THREE.Vector3(targetCamX, targetCamY, targetCamZ), followAlpha);
      this.lookSmooth.lerp(new THREE.Vector3(targetLookX, targetLookY, -0.32), followAlpha);
      this.fovSmooth = THREE.MathUtils.lerp(this.fovSmooth, focalMmToFovDeg(targetMm), followAlpha);

      this.camera.position.copy(this.camPosSmooth);
      this.camera.lookAt(this.lookSmooth);
      const zMult = song.isSilence ? 1 : evaluateCrashZoomMultiplier(t, LINEUP_CRASH_ZOOMS);
      const baseMm = 12 / Math.tan(THREE.MathUtils.degToRad(this.fovSmooth) * 0.5);
      const finalFov = zMult > 1.001 ? focalMmToFovDeg(Math.min(180, baseMm * zMult)) : this.fovSmooth;
      if (Math.abs(this.camera.fov - finalFov) > 0.02) {
        this.camera.fov = finalFov;
        this.camera.updateProjectionMatrix();
      }
    } else {
      const push = song.climaxFactor * 1.4 + song.surgeFactor * 0.25;
      const cyc = Math.sin(t * ((Math.PI * 2) / 42) + 0.8) * 0.5 + 0.5; // crane cycle
      this.camera.position.set(spotX * 0.22 + Math.sin(t * 0.12) * 1.3, 1.48 + cyc * 1.85 + song.climaxFactor * 0.7, 5.4 + cyc * 0.7 - push);
      this.camera.lookAt(spotX * 0.35, 1.42 - cyc * 0.28, -0.4);
    }

    return {
      cameraOverride: cameraMode === 'sequence',
      focusDistance: this.camera.position.distanceTo(this.lookSmooth),
      aperture: 0.12,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.slots = [];
    this.surgeSpots = [];
  }
}
