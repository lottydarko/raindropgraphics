import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore, ClipKey } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { GestureMode, ManActor } from '../engine/characterRig';
import {
  createClinicalWhiteTexture,
  createContactShadowTexture,
} from '../engine/proceduralTextures';

interface ScientistSlot {
  actor: ManActor;
  shadow: THREE.Mesh;
  basePos: THREE.Vector3;
  baseYaw: number;
  phaseOffset: number;
}

const TRAITS = [
  'RESILIENCE',
  'ENDURANCE',
  'FOCUS',
  'DISCIPLINE',
  'MEMORY',
  'RHYTHM',
  'BREATH CONTROL',
  'PAIN TOLERANCE',
  'CALM UNDER PRESSURE',
  'PATTERN RECOGNITION',
  'RECOVERY',
  'NO SURRENDER',
];

function selectLabDrill(t: number, song: SongState): {
  clip: ClipKey;
  gesture: GestureMode;
  label: string;
  targetPos: [number, number, number];
  speed: number;
} {
  if (song.isSilence || t >= 210) {
    return { clip: 'standingIdle', gesture: 'none', label: 'POST-TEST STABILIZED', targetPos: [0, 0, 0], speed: 1 };
  }
  if (t < 14) {
    return { clip: 'standingIdle', gesture: 'none', label: 'BASELINE CALIBRATION', targetPos: [0, 0, 0], speed: 1 };
  }
  if (t < 26) {
    return { clip: 'walk', gesture: 'walk', label: 'GAIT TELEMETRY', targetPos: [0, 0.08, 0], speed: 1 };
  }
  if (t < 38) {
    return { clip: 'running', gesture: 'run', label: 'TREADMILL AEROBIC', targetPos: [0, 0.08, 0], speed: 1.2 };
  }
  if (t < 50) {
    return {
      clip: t > 44 ? 'runJump' : 'sprintingForward',
      gesture: t > 44 ? 'jump' : 'sprint',
      label: 'SPRINT & HURDLE',
      targetPos: [0, 0.08, 0],
      speed: 1.4,
    };
  }
  if (t < 60) {
    return {
      clip: t > 55 ? 'crawlForward' : 'crouchWalk',
      gesture: t > 55 ? 'crawl' : 'crouch',
      label: 'LOW-PROFILE EXTRACTION',
      targetPos: [0, 0, 0.25],
      speed: 1.1,
    };
  }
  if (t < 70) {
    return {
      clip: t < 64 ? 'vaultObstacle' : t < 67 ? 'dodgeRoll' : 'hardLanding',
      gesture: t < 64 ? 'vault' : 'dodge',
      label: 'OBSTACLE / IMPACT',
      targetPos: [0.35, 0, 0.18],
      speed: 1.3,
    };
  }
  if (t < 83) {
    return {
      clip: t > 77 ? 'openDoorPush' : t > 74 ? 'jump' : 'sprintingForward',
      gesture: t > 77 ? 'preacher' : 'sprint',
      label: 'TRAIT LOCK OVERDRIVE',
      targetPos: [0, 0.08, 0],
      speed: 1.5,
    };
  }
  if (t < 96) {
    return {
      clip: t < 90 ? 'pickUpObject' : 'throwOverhand',
      gesture: t < 90 ? 'pickup' : 'throw',
      label: 'LOAD TRANSFER',
      targetPos: [-0.45, 0, 0.25],
      speed: 1.0,
    };
  }
  if (t < 112) {
    return {
      clip: 'climbLadder',
      gesture: 'climb',
      label: 'VERTICAL ASCENT',
      targetPos: [1.05, 0.15, -0.35],
      speed: 1.0,
    };
  }
  if (t < 126) {
    return {
      clip: 'swimForward',
      gesture: 'swim',
      label: 'IMMERSION TANK',
      targetPos: [-1.25, 0.1, -0.45],
      speed: 1.0,
    };
  }
  if (t < 175) {
    return {
      clip: 'crouchingIdle',
      gesture: 'crouch',
      label: 'RECOVERY / BREATH CONTROL',
      targetPos: [0, 0, 0],
      speed: 0.6,
    };
  }
  if (t < 199) {
    return {
      clip: t > 195 ? 'hardLanding' : 'sprintingForward',
      gesture: t > 195 ? 'dodge' : 'sprint',
      label: 'FINAL SURGE STRESS',
      targetPos: [0, 0.08, 0],
      speed: 1.35,
    };
  }
  return { clip: 'standingIdle', gesture: 'none', label: 'COOLDOWN', targetPos: [0, 0, 0], speed: 0.8 };
}

export class ScientistTestingSimulation implements RoomSimulation {
  public readonly id = 7;

  private camera!: THREE.PerspectiveCamera;
  private subject!: ManActor;
  private subjectShadow!: THREE.Mesh;
  private scientists: ScientistSlot[] = [];
  private wallMesh!: THREE.Mesh;
  private wallMat!: THREE.MeshBasicMaterial;
  private fallbackWallCanvas!: HTMLCanvasElement;
  private fallbackWallCtx!: CanvasRenderingContext2D;
  private fallbackWallTex!: THREE.CanvasTexture;
  private hudLeftCanvas!: HTMLCanvasElement;
  private hudLeftCtx!: CanvasRenderingContext2D;
  private hudLeftTex!: THREE.CanvasTexture;
  private hudRightCanvas!: HTMLCanvasElement;
  private hudRightCtx!: CanvasRenderingContext2D;
  private hudRightTex!: THREE.CanvasTexture;
  private scannerPlane!: THREE.Mesh;
  private scannerMat!: THREE.MeshBasicMaterial;
  private examSpot!: THREE.SpotLight;
  private flashLight!: THREE.PointLight;
  private lastHudUpdate = -1;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
    isSoftwareGl: boolean,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x0c1014);
    scene.fog = new THREE.Fog(0x0c1014, 7.5, 19);

    const whiteTex = createClinicalWhiteTexture(this.maxAniso);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(whiteTex.map, whiteTex.bumpMap, shadowTex);

    const hemi = new THREE.HemisphereLight(0xd9e4f2, 0x1b2128, 0.88);
    scene.add(hemi);

    this.examSpot = new THREE.SpotLight(0xf2f7ff, 3.8, 12, Math.PI * 0.24, 0.5, 1.3);
    this.examSpot.position.set(0, 4.3, 1.2);
    this.examSpot.target.position.set(0, 1.0, 0);
    this.examSpot.castShadow = true;
    this.examSpot.shadow.mapSize.set(1024, 1024);
    this.examSpot.shadow.bias = -0.0005;
    scene.add(this.examSpot);
    scene.add(this.examSpot.target);

    this.flashLight = new THREE.PointLight(0xffffff, 0, 10, 1.4);
    this.flashLight.position.set(0.8, 1.8, 2.4);
    scene.add(this.flashLight);

    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x2a2f36,
      map: whiteTex.map,
      bumpMap: whiteTex.bumpMap,
      bumpScale: 0.004,
      roughness: 0.42,
      metalness: 0.18,
    });
    const steelMat = new THREE.MeshPhysicalMaterial({
      color: 0xbcc4ce,
      metalness: 0.84,
      roughness: 0.28,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x171b21,
      roughness: 0.68,
      metalness: 0.25,
    });

    const floorGeo = new THREE.PlaneGeometry(16, 14);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Giant floor-to-ceiling programming wall synced to loaded music video (or dynamic telemetry signal)
    this.fallbackWallCanvas = document.createElement('canvas');
    this.fallbackWallCanvas.width = 512;
    this.fallbackWallCanvas.height = 256;
    this.fallbackWallCtx = this.fallbackWallCanvas.getContext('2d')!;
    this.fallbackWallTex = new THREE.CanvasTexture(this.fallbackWallCanvas);
    this.fallbackWallTex.colorSpace = THREE.SRGBColorSpace;

    this.wallMat = new THREE.MeshBasicMaterial({
      map: assets.videoTexture ?? this.fallbackWallTex,
      color: 0xdbe6f0,
    });
    const wallGeo = new THREE.PlaneGeometry(9.8, 4.9);
    this.wallMesh = new THREE.Mesh(wallGeo, this.wallMat);
    this.wallMesh.position.set(0, 2.45, -3.5);
    scene.add(this.wallMesh);

    // Observation glass mullions flanking foreground corners (camcorder peeking around glass)
    const mullionGeo = new THREE.BoxGeometry(0.14, 5.4, 0.14);
    [-3.1, 3.1].forEach((mx) => {
      const m = new THREE.Mesh(mullionGeo, trimMat);
      m.position.set(mx, 2.7, 2.65);
      scene.add(m);
    });

    // Test Apparatus: 1) Low motorized treadmill at center
    const treadmillGroup = new THREE.Group();
    const treadDeckGeo = new THREE.BoxGeometry(0.95, 0.08, 1.85);
    const treadDeck = new THREE.Mesh(treadDeckGeo, trimMat);
    treadDeck.position.set(0, 0.04, 0);
    treadDeck.receiveShadow = true;
    treadmillGroup.add(treadDeck);
    const treadRailGeo = new THREE.BoxGeometry(0.04, 0.9, 1.45);
    [-0.46, 0.46].forEach((rx) => {
      const rail = new THREE.Mesh(treadRailGeo, steelMat);
      rail.position.set(rx, 0.48, -0.15);
      treadmillGroup.add(rail);
    });
    scene.add(treadmillGroup);

    // 2) Hurdle/Vault bar + Crate + Climb Ladder + Swim Immersion Tank
    const hurdleGeo = new THREE.BoxGeometry(0.85, 0.05, 0.05);
    const postGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.72, 8);
    const hurdle = new THREE.Group();
    hurdle.position.set(0.95, 0, 0.35);
    const hBar = new THREE.Mesh(hurdleGeo, steelMat);
    hBar.position.y = 0.72;
    hurdle.add(hBar);
    [-0.38, 0.38].forEach((px) => {
      const p = new THREE.Mesh(postGeo, trimMat);
      p.position.set(px, 0.36, 0);
      hurdle.add(p);
    });
    scene.add(hurdle);

    const crateGeo = new THREE.BoxGeometry(0.42, 0.38, 0.42);
    const crate = new THREE.Mesh(crateGeo, trimMat);
    crate.position.set(-0.95, 0.19, 0.42);
    crate.castShadow = true;
    scene.add(crate);

    const ladderGroup = new THREE.Group();
    ladderGroup.position.set(1.55, 0, -0.55);
    const railGeo = new THREE.CylinderGeometry(0.018, 0.018, 2.5, 8);
    const rungGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.44, 8);
    rungGeo.rotateZ(Math.PI / 2);
    [-0.22, 0.22].forEach((rx) => {
      const r = new THREE.Mesh(railGeo, steelMat);
      r.position.set(rx, 1.25, 0);
      ladderGroup.add(r);
    });
    for (let y = 0.32; y <= 2.25; y += 0.32) {
      const rg = new THREE.Mesh(rungGeo, steelMat);
      rg.position.set(0, y, 0);
      ladderGroup.add(rg);
    }
    scene.add(ladderGroup);

    const tankGroup = new THREE.Group();
    tankGroup.position.set(-1.65, 0, -0.55);
    const tankGeo = new THREE.BoxGeometry(1.15, 1.35, 0.95);
    const tankGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x9cd4eb,
      transparent: true,
      opacity: isSoftwareGl ? 0.24 : 0.32,
      roughness: 0.08,
      depthWrite: false,
    });
    const tank = new THREE.Mesh(tankGeo, tankGlassMat);
    tank.position.y = 0.68;
    tankGroup.add(tank);
    scene.add(tankGroup);

    // Floating 3D Matrix HUD panels (vitals + 12 traits installing -> 100% LOCKED at 1:18)
    this.hudLeftCanvas = document.createElement('canvas');
    this.hudLeftCanvas.width = 512;
    this.hudLeftCanvas.height = 512;
    this.hudLeftCtx = this.hudLeftCanvas.getContext('2d')!;
    this.hudLeftTex = new THREE.CanvasTexture(this.hudLeftCanvas);
    this.hudLeftTex.colorSpace = THREE.SRGBColorSpace;

    this.hudRightCanvas = document.createElement('canvas');
    this.hudRightCanvas.width = 512;
    this.hudRightCanvas.height = 512;
    this.hudRightCtx = this.hudRightCanvas.getContext('2d')!;
    this.hudRightTex = new THREE.CanvasTexture(this.hudRightCanvas);
    this.hudRightTex.colorSpace = THREE.SRGBColorSpace;

    const hudGeo = new THREE.PlaneGeometry(1.25, 1.25);
    const hudLeftMat = new THREE.MeshBasicMaterial({
      map: this.hudLeftTex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const hudRightMat = new THREE.MeshBasicMaterial({
      map: this.hudRightTex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const hudLeft = new THREE.Mesh(hudGeo, hudLeftMat);
    hudLeft.position.set(-1.45, 1.55, 0.35);
    hudLeft.rotation.y = 0.26;
    scene.add(hudLeft);

    const hudRight = new THREE.Mesh(hudGeo, hudRightMat);
    hudRight.position.set(1.45, 1.55, 0.35);
    hudRight.rotation.y = -0.26;
    scene.add(hudRight);

    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const shGeo = new THREE.PlaneGeometry(0.95, 0.95);

    // Hero examination subject
    this.subject = new ManActor(assets, this.maxAniso);
    this.subject.root.position.set(0, 0.08, 0);
    this.subject.root.rotation.y = 0;
    scene.add(this.subject.root);

    this.subjectShadow = new THREE.Mesh(shGeo, shMat);
    this.subjectShadow.rotation.x = -Math.PI / 2;
    this.subjectShadow.position.set(0, 0.085, 0);
    scene.add(this.subjectShadow);

    // 3 Lady Scientists in lab coats (console, scanning, observing)
    const sciSpecs: {
      slot: 'scientist1' | 'scientist2' | 'scientist3';
      x: number;
      z: number;
      yaw: number;
    }[] = [
      { slot: 'scientist1', x: -2.25, z: -1.65, yaw: 0.56 },
      { slot: 'scientist2', x: 0.15, z: -2.15, yaw: 0.04 },
      { slot: 'scientist3', x: 2.25, z: -1.65, yaw: -0.56 },
    ];
    sciSpecs.forEach((sc, idx) => {
      const actor = new ManActor(assets, this.maxAniso, {
        female: true,
        labCoat: true,
        modelSlot: sc.slot,
        cloneMaterials: true,
      });
      actor.root.position.set(sc.x, 0, sc.z);
      actor.root.rotation.y = sc.yaw;
      scene.add(actor.root);

      const shadow = new THREE.Mesh(shGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(sc.x, 0.004, sc.z);
      scene.add(shadow);

      this.scientists.push({
        actor,
        shadow,
        basePos: new THREE.Vector3(sc.x, 0, sc.z),
        baseYaw: sc.yaw,
        phaseOffset: idx * 1.15,
      });
    });

    const scanGeo = new THREE.PlaneGeometry(1.3, 0.016);
    this.scannerMat = new THREE.MeshBasicMaterial({
      color: 0x76e8b8,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.scannerPlane = new THREE.Mesh(scanGeo, this.scannerMat);
    this.scannerPlane.position.set(0, 1.0, 0.25);
    scene.add(this.scannerPlane);

    this.disposables.push(
      floorMat,
      steelMat,
      trimMat,
      this.wallMat,
      this.fallbackWallTex,
      this.hudLeftTex,
      this.hudRightTex,
      hudLeftMat,
      hudRightMat,
      tankGlassMat,
      shMat,
      this.scannerMat,
      floorGeo,
      wallGeo,
      mullionGeo,
      treadDeckGeo,
      treadRailGeo,
      hurdleGeo,
      postGeo,
      crateGeo,
      railGeo,
      rungGeo,
      tankGeo,
      hudGeo,
      shGeo,
      scanGeo,
    );

    camera.position.set(0, 1.48, 4.95);
    camera.lookAt(0, 1.32, -0.5);
  }

  onAssetsChanged(assets: AssetStore): void {
    this.wallMat.map = assets.videoTexture ?? this.fallbackWallTex;
    this.wallMat.needsUpdate = true;
    this.subject.rebuildVisual(this.maxAniso);
    this.scientists.forEach((s) => s.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const targetTex = assets.videoTexture ?? this.fallbackWallTex;
    if (this.wallMat.map !== targetTex) {
      this.wallMat.map = targetTex;
      this.wallMat.needsUpdate = true;
    }
    if (!assets.videoTexture) {
      this.drawProgrammingWallSignal(song);
    }

    const drill = selectLabDrill(t, song);
    this.subject.root.position.lerp(
      new THREE.Vector3(drill.targetPos[0], drill.targetPos[1], drill.targetPos[2]),
      0.08,
    );
    this.subjectShadow.position.set(
      this.subject.root.position.x,
      Math.max(0.004, drill.targetPos[1] + 0.005),
      this.subject.root.position.z,
    );

    this.subject.setPose(
      {
        breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.45,
        headPitchDeg: song.isSilence ? 0 : -2 + song.climaxFactor * 5,
        headYawDeg: song.isSilence ? 0 : Math.sin(t * 0.6) * 6,
        clipKind: drill.clip,
        gestureMode: song.isSilence ? 'none' : drill.gesture,
        gesturePhase: t * drill.speed,
        gestureIntensity: 0.9,
        stripHorizontalRootMotion: true,
      },
      song.isSilence ? 0 : dt * drill.speed,
    );

    // 3 Lady Scientists observing, scanning, pointing at console & backing away nervously at 1:18
    const backAway = song.climaxFactor * 0.72;
    for (let i = 0; i < this.scientists.length; i++) {
      const sc = this.scientists[i];
      const backZ = sc.basePos.z - backAway;
      sc.actor.root.position.set(sc.basePos.x, 0, backZ);
      sc.shadow.position.set(sc.basePos.x, 0.004, backZ);

      const sciClip: ClipKey =
        i === 0
          ? song.beatIndex % 8 < 2
            ? 'pointForward'
            : 'standingIdle'
          : i === 1
            ? 'nod'
            : song.intensity > 0.45
              ? 'walk'
              : 'standingIdle';

      sc.actor.setPose(
        {
          headYawDeg: Math.sin(t * 0.4 + sc.phaseOffset) * 8,
          headPitchDeg: 4 + (i === 1 ? Math.sin(t * Math.PI / 0.606061) * 4 : 0),
          gestureMode: i === 0 && song.intensity > 0.35 ? 'point' : 'none',
          gesturePhase: t * 1.4,
          gestureIntensity: 0.45,
          clipKind: sciClip,
          clipPhaseOffset: sc.phaseOffset,
          stripHorizontalRootMotion: true,
          brightness: 0.86 + song.beatPulse * 0.14,
        },
        song.isSilence ? 0 : dt,
      );
    }

    // Optical scanner & camera flash strobe
    const scanPhase = Math.sin(t * 0.92) * 0.5 + 0.5;
    this.scannerPlane.position.set(
      this.subject.root.position.x,
      0.16 + scanPhase * 1.72,
      this.subject.root.position.z + 0.28,
    );
    this.scannerMat.opacity = song.isSilence ? 0 : 0.4 + song.climaxFactor * 0.5;

    const isFlashBar = !song.isSilence && song.valleyFactor < 0.4 && song.barIndex % 2 === 1 && song.barIndex >= 2;
    const flashDecay = isFlashBar ? Math.exp(-song.barFrac * 18) * (0.4 + song.intensity * 0.7) : 0;
    this.flashLight.intensity = flashDecay * 3.6;

    // Refresh Matrix HUDs ~15fps or on seek
    if (Math.abs(t - this.lastHudUpdate) > 0.065) {
      this.lastHudUpdate = t;
      this.drawHudLeft(song, drill.label);
      this.drawHudRight(song);
    }

    if (cameraMode === 'one-take') {
      const panic = song.climaxFactor;
      const shakeX = song.isSilence ? 0 : Math.sin(t * 2.4) * (0.04 + panic * 0.08);
      const shakeY = song.isSilence ? 0 : Math.abs(Math.sin(t * 4.5)) * (0.02 + panic * 0.04);
      this.camera.position.set(shakeX, 1.48 + shakeY, 4.95 - song.climaxFactor * 1.15);
      this.camera.lookAt(this.subject.root.position.x * 0.4, 1.32, -0.4);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.subject.root.position),
      aperture: 0.14,
      exposure: 1.02 + flashDecay * 0.25,
      foundFootage: 0.72,
    };
  }

  private drawProgrammingWallSignal(song: SongState): void {
    const ctx = this.fallbackWallCtx;
    const w = 512;
    const h = 256;
    ctx.fillStyle = '#07090d';
    ctx.fillRect(0, 0, w, h);

    // Monochrome rhythmic programming bars & silhouette waveform
    const bars = 24;
    const bw = w / bars;
    for (let i = 0; i < bars; i++) {
      const mag =
        (0.25 + 0.75 * Math.abs(Math.sin(i * 0.55 + song.time * 3.8))) *
        (0.3 + song.intensity * 0.7 + song.beatPulse * 0.35);
      const lum = Math.floor(40 + clamp01(mag) * 195);
      ctx.fillStyle = `rgb(${lum},${lum + 4},${lum + 8})`;
      const bh = h * clamp01(mag) * 0.85;
      ctx.fillRect(i * bw + 2, (h - bh) * 0.5, bw - 4, bh);
    }
    this.fallbackWallTex.needsUpdate = true;
  }

  private drawHudLeft(song: SongState, drillLabel: string): void {
    const ctx = this.hudLeftCtx;
    const w = 512;
    const h = 512;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(4, 16, 12, 0.78)';
    ctx.fillRect(16, 16, w - 32, h - 32);
    ctx.strokeStyle = song.climaxFactor > 0.3 ? 'rgba(130, 255, 210, 0.85)' : 'rgba(72, 214, 148, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, w - 32, h - 32);

    ctx.fillStyle = '#6cf4b6';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('MK-U LAB // MATRIX TELEMETRY', 36, 56);
    ctx.font = '15px monospace';
    ctx.fillStyle = '#a4ffd4';
    ctx.fillText(`PHASE: ${drillLabel}`, 36, 88);
    ctx.fillText(`TEMPO: 99.0 BPM  PULSE: ${(song.beatPulse * 100).toFixed(0)}%`, 36, 114);
    ctx.fillText(`HR: ${Math.round(78 + song.intensity * 96)} BPM   VO2: ${(48 + song.intensity * 46).toFixed(1)}`, 36, 140);

    // Live waveform plot
    ctx.strokeStyle = '#7bffc4';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let x = 36; x < w - 36; x += 4) {
      const u = (x - 36) / (w - 72);
      const wave =
        Math.sin(u * 26 + song.time * 9.5) * (18 + song.intensity * 42) +
        Math.cos(u * 62 - song.time * 14) * 9;
      const y = 215 + wave;
      if (x === 36) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Streaming binary/hex code stream into subject
    ctx.fillStyle = 'rgba(98, 236, 168, 0.78)';
    ctx.font = '13px monospace';
    const seed = Math.floor(song.time * 12);
    for (let row = 0; row < 8; row++) {
      let line = '';
      for (let c = 0; c < 34; c++) {
        const v = ((seed * 17 + row * 31 + c * 13) % 16).toString(16).toUpperCase();
        line += v + (c % 4 === 3 ? ' ' : '');
      }
      ctx.fillText(line, 36, 295 + row * 24);
    }
    this.hudLeftTex.needsUpdate = true;
  }

  private drawHudRight(song: SongState): void {
    const ctx = this.hudRightCtx;
    const w = 512;
    const h = 512;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(4, 16, 12, 0.78)';
    ctx.fillRect(16, 16, w - 32, h - 32);
    ctx.strokeStyle = song.climaxFactor > 0.3 ? 'rgba(130, 255, 210, 0.85)' : 'rgba(72, 214, 148, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, w - 32, h - 32);

    ctx.fillStyle = '#6cf4b6';
    ctx.font = 'bold 20px monospace';
    ctx.fillText('NEURAL CONDITIONING MATRIX', 36, 56);

    const lockedAtClimax = song.time >= 77.6;
    const progressGlobal = lockedAtClimax ? 1 : clamp01(song.time / 77.6);

    for (let i = 0; i < TRAITS.length; i++) {
      const y = 92 + i * 33;
      const pct = lockedAtClimax
        ? 100
        : Math.min(99, Math.round(clamp01(progressGlobal * 1.15 - i * 0.025) * 100));

      ctx.font = 'bold 13px monospace';
      ctx.fillStyle = pct === 100 ? '#caffea' : '#7ae7b2';
      ctx.fillText(TRAITS[i], 36, y);

      ctx.fillStyle = 'rgba(30, 74, 54, 0.65)';
      ctx.fillRect(265, y - 11, 130, 12);
      ctx.fillStyle = pct === 100 ? '#78ffc0' : '#40c286';
      ctx.fillRect(265, y - 11, (130 * pct) / 100, 12);

      ctx.fillStyle = pct === 100 ? '#ffffff' : '#8ef0c2';
      ctx.fillText(pct === 100 ? '100% LOCKED' : `${pct}%`, 405, y);
    }
    this.hudRightTex.needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.scientists = [];
  }
}
