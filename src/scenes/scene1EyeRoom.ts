import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import {
  createBlackEyeTextures,
  createContactShadowTexture,
} from '../engine/proceduralTextures';

interface EyeUnit {
  group: THREE.Group;
  eyeball: THREE.Mesh;
  upperLid: THREE.Mesh;
  lowerLid: THREE.Mesh;
  videoDisc: THREE.Mesh;
  videoMat: THREE.MeshBasicMaterial;
  basePos: THREE.Vector3;
  phaseOffset: number;
  isCenterEye: boolean;
}

function hash01(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Almond-shaped curved eyelid frame that wraps around the eyeball recess so eyes
 * read as real human almond eyes with lashes and tear line — never exposed spheres.
 */
function buildAlmondLidGeometry(radius: number, isUpper: boolean): THREE.BufferGeometry {
  const geom = new THREE.PlaneGeometry(radius * 2.55, radius * 1.45, 28, 12);
  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (radius * 1.28);
    // Taper to pointed almond corners at left/right canthus
    const archFactor = Math.max(0, 1 - nx * nx);
    const almondEdge = (isUpper ? 1 : -1) * Math.pow(archFactor, 0.72) * radius * 0.42;
    const ny = y / (radius * 0.725);
    // Inner margin follows the almond curve; outer margin merges smoothly into dark socket wall
    const edgeT = THREE.MathUtils.clamp((isUpper ? ny + 1 : 1 - ny) * 0.5, 0, 1);
    const finalY = isUpper
      ? THREE.MathUtils.lerp(almondEdge - radius * 0.05, radius * 0.92, edgeT)
      : THREE.MathUtils.lerp(almondEdge + radius * 0.05, -radius * 0.92, edgeT);
    const radialD = Math.sqrt(x * x + finalY * finalY);
    const bulgeZ = Math.max(0.08, Math.cos(Math.min(1.4, radialD / (radius * 1.15))) * radius * 0.96);
    pos.setXYZ(i, x, finalY, bulgeZ);
  }
  geom.computeVertexNormals();
  return geom;
}

function buildLashFringeGeometry(radius: number, isUpper: boolean): THREE.BufferGeometry {
  const lashes = 24;
  const positions: number[] = [];
  for (let i = 0; i < lashes; i++) {
    const t = i / (lashes - 1);
    const nx = (t - 0.5) * 1.78;
    const x = nx * radius * 1.04;
    const arch = Math.max(0, 1 - (nx / 0.95) * (nx / 0.95));
    const y0 = (isUpper ? 1 : -1) * Math.pow(arch, 0.72) * radius * 0.42;
    const z0 = Math.sqrt(Math.max(0.02, radius * radius - x * x - y0 * y0)) + 0.02;
    const len = radius * (isUpper ? 0.24 : 0.14) * (0.4 + 0.6 * arch);
    const w = radius * 0.016;
    const tipY = y0 + (isUpper ? len * 0.52 : -len * 0.55);
    const tipZ = z0 + len * 0.85;
    const tipX = x + nx * len * 0.22;

    positions.push(x - w, y0, z0, x + w, y0, z0, tipX, tipY, tipZ);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

export class EyeRoomSimulation implements RoomSimulation {
  public readonly id = 1;
  public blurAmount = 0;

  private camera!: THREE.PerspectiveCamera;
  private eyes: EyeUnit[] = [];
  private man!: ManActor;
  private rainMesh!: THREE.InstancedMesh;
  private rainDummy = new THREE.Object3D();
  private rainSeeds: { x: number; y: number; z: number; speed: number }[] = [];
  private dustMesh!: THREE.Points;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private fallbackReflectTex!: THREE.CanvasTexture;
  private eyeAlbedo!: THREE.CanvasTexture;
  private eyeBump!: THREE.CanvasTexture;
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  private readonly _camPos = new THREE.Vector3();
  private readonly _lookTarget = new THREE.Vector3();

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    scene.background = new THREE.Color(0x030304);
    scene.fog = new THREE.FogExp2(0x030304, 0.048);

    const eyeTex = createBlackEyeTextures(this.maxAniso);
    const shadowTex = createContactShadowTexture();
    this.eyeAlbedo = eyeTex.albedo;
    this.eyeBump = eyeTex.bump;

    // Fallback pupil video reflection if no MP4 loaded
    const rCanvas = document.createElement('canvas');
    rCanvas.width = 256;
    rCanvas.height = 256;
    const rCtx = rCanvas.getContext('2d')!;
    rCtx.fillStyle = '#050507';
    rCtx.fillRect(0, 0, 256, 256);
    const rGrad = rCtx.createRadialGradient(128, 110, 12, 128, 128, 118);
    rGrad.addColorStop(0, '#c8ccd4');
    rGrad.addColorStop(0.28, '#4e5258');
    rGrad.addColorStop(0.65, '#151618');
    rGrad.addColorStop(1, '#020203');
    rCtx.fillStyle = rGrad;
    rCtx.fillRect(0, 0, 256, 256);
    rCtx.fillStyle = '#050506';
    rCtx.beginPath();
    rCtx.arc(128, 108, 16, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.fillStyle = '#d4d4d8';
    rCtx.fillRect(110, 126, 36, 42);
    this.fallbackReflectTex = new THREE.CanvasTexture(rCanvas);
    this.fallbackReflectTex.colorSpace = THREE.SRGBColorSpace;
    this.disposables.push(this.fallbackReflectTex, this.eyeAlbedo, this.eyeBump, shadowTex);

    // Gallery spotlighting + rim for photoreal wet-eye catchlights
    const hemi = new THREE.HemisphereLight(0x525761, 0x050506, 0.55);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xeef2f7, 1.45);
    this.keyLight.position.set(1.8, 4.6, 6.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xcdd5e2, 1.05);
    this.rimLight.position.set(-1.6, 4.2, -0.6);
    scene.add(this.rimLight);

    // Architectural dark gallery room (plastered black back wall, concrete floor, recessed baseboards)
    const wallGeo = new THREE.PlaneGeometry(24, 14);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x070709,
      roughness: 0.9,
      metalness: 0.03,
    });
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(0, 3.2, -1.72);
    wall.receiveShadow = true;
    scene.add(wall);

    const sideGeo = new THREE.PlaneGeometry(16, 14);
    const leftWall = new THREE.Mesh(sideGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-6.5, 3.2, 2.5);
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(6.5, 3.2, 2.5);
    scene.add(rightWall);

    const floorGeo = new THREE.PlaneGeometry(24, 18);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0a0a0c,
      roughness: 0.36,
      metalness: 0.14,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    this.disposables.push(wallGeo, wallMat, sideGeo, floorGeo, floorMat);

    // Subtle foreground column framing edges for cinematic depth
    const colGeo = new THREE.BoxGeometry(0.45, 7, 0.45);
    const colMat = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.85 });
    [-3.65, 3.65].forEach((cx) => {
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.set(cx, 3.5, 3.85);
      col.castShadow = true;
      scene.add(col);
    });
    this.disposables.push(colGeo, colMat);

    // Photoreal almond eyes embedded behind eyelid apertures
    const eyeRadius = 0.56;
    const eyeGeo = new THREE.SphereGeometry(eyeRadius, 40, 32);
    const posAttr = eyeGeo.attributes.position;
    const uvAttr = eyeGeo.attributes.uv;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i) / eyeRadius;
      const vy = posAttr.getY(i) / eyeRadius;
      const vz = posAttr.getZ(i) / eyeRadius;
      if (vz > -0.1) {
        uvAttr.setXY(i, 0.5 + vx * 0.48, 0.5 + vy * 0.48);
      } else {
        uvAttr.setXY(i, 0.02, 0.02);
      }
    }
    uvAttr.needsUpdate = true;

    const eyeMat = new THREE.MeshPhysicalMaterial({
      map: this.eyeAlbedo,
      bumpMap: this.eyeBump,
      bumpScale: 0.015,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      reflectivity: 1.0,
    });

    const upperLidGeo = buildAlmondLidGeometry(eyeRadius * 1.03, true);
    const lowerLidGeo = buildAlmondLidGeometry(eyeRadius * 1.03, false);
    const upperLashGeo = buildLashFringeGeometry(eyeRadius * 1.04, true);
    const lowerLashGeo = buildLashFringeGeometry(eyeRadius * 1.04, false);
    const tearGeo = new THREE.TorusGeometry(eyeRadius * 0.92, 0.014, 8, 28, Math.PI * 0.58);

    const lidMat = new THREE.MeshStandardMaterial({
      color: 0x0a0a0c,
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const lashMat = new THREE.MeshStandardMaterial({
      color: 0x040405,
      roughness: 0.65,
      side: THREE.DoubleSide,
    });
    const tearMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e2024,
      roughness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.01,
    });

    const discGeo = new THREE.CircleGeometry(eyeRadius * 0.135, 24);
    this.disposables.push(
      eyeGeo,
      eyeMat,
      upperLidGeo,
      lowerLidGeo,
      upperLashGeo,
      lowerLashGeo,
      tearGeo,
      lidMat,
      lashMat,
      tearMat,
      discGeo,
    );

    const cols = 5;
    const rows = 4;
    const spacingX = 2.02;
    const spacingY = 1.56;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const isCenterEye = r === 1 && c === 2;
        const staggerX = (r % 2 === 0 ? 0 : 0.34) + (hash01(idx + 3) - 0.5) * 0.2;
        const staggerY = (hash01(idx + 17) - 0.5) * 0.16;
        const x = isCenterEye ? 0 : (c - (cols - 1) / 2) * spacingX + staggerX;
        const y = isCenterEye ? 2.85 : 0.95 + r * spacingY + staggerY;
        const z = -1.68;

        const group = new THREE.Group();
        group.position.set(x, y, z);
        const scale = isCenterEye ? 1.22 : 0.8 + hash01(idx + 9) * 0.28;
        group.scale.setScalar(scale);

        const eyeball = new THREE.Mesh(eyeGeo, eyeMat);
        group.add(eyeball);

        const videoMat = new THREE.MeshBasicMaterial({
          map: assets.videoTexture ?? this.fallbackReflectTex,
          transparent: true,
          opacity: 0.16,
          color: 0xd0d4dc,
          depthWrite: false,
        });
        const videoDisc = new THREE.Mesh(discGeo, videoMat);
        videoDisc.position.z = eyeRadius * 1.006;
        eyeball.add(videoDisc);
        this.disposables.push(videoMat);

        // Almond eyelids + lashes + wet tear line
        const upperLid = new THREE.Mesh(upperLidGeo, lidMat);
        const uLash = new THREE.Mesh(upperLashGeo, lashMat);
        upperLid.add(uLash);
        group.add(upperLid);

        const lowerLid = new THREE.Mesh(lowerLidGeo, lidMat);
        const lLash = new THREE.Mesh(lowerLashGeo, lashMat);
        lowerLid.add(lLash);
        const tearLine = new THREE.Mesh(tearGeo, tearMat);
        tearLine.rotation.z = -Math.PI * 0.79;
        tearLine.position.set(0, -eyeRadius * 0.16, eyeRadius * 0.54);
        lowerLid.add(tearLine);
        group.add(lowerLid);

        scene.add(group);
        this.eyes.push({
          group,
          eyeball,
          upperLid,
          lowerLid,
          videoDisc,
          videoMat,
          basePos: new THREE.Vector3(x, y, z),
          phaseOffset: hash01(idx * 7 + 1) * Math.PI * 2,
          isCenterEye,
        });
      }
    }

    // Man facing 3/4 toward the camera (never his back!)
    this.man = new ManActor(assets, this.maxAniso);
    this.man.root.position.set(0, 0, 1.25);
    this.man.root.rotation.y = 0.22;
    scene.add(this.man.root);

    // Floor contact shadow under his shoes
    const shGeo = new THREE.PlaneGeometry(1.1, 1.1);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shGeo, shMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.004, 1.25);
    scene.add(shadow);
    this.disposables.push(shGeo, shMat);

    // Quiet impossible detail: sparse condensation drops rising slowly upward off the dark floor
    const dropGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.08, 6);
    const dropMat = new THREE.MeshBasicMaterial({
      color: 0x9aa4b2,
      transparent: true,
      opacity: 0.22,
    });
    this.rainMesh = new THREE.InstancedMesh(dropGeo, dropMat, 90);
    for (let i = 0; i < 90; i++) {
      this.rainSeeds.push({
        x: (hash01(i * 3) - 0.5) * 8.5,
        y: hash01(i * 7 + 1) * 5.2,
        z: -1.1 + hash01(i * 11 + 2) * 5.2,
        speed: 0.22 + hash01(i * 19) * 0.35,
      });
    }
    scene.add(this.rainMesh);
    this.disposables.push(dropGeo, dropMat);

    // Atmospheric dust motes
    const dCount = 140;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (hash01(i * 5 + 1) - 0.5) * 7.5;
      dPos[i * 3 + 1] = 0.3 + hash01(i * 9 + 2) * 4.5;
      dPos[i * 3 + 2] = -1.2 + hash01(i * 13 + 3) * 6.0;
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xc2c8d4,
      size: 0.022,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);
    this.disposables.push(dGeo, dMat);

    camera.position.set(0, 1.68, 6.8);
    camera.lookAt(0, 2.4, -1.65);
  }

  onAssetsChanged(assets: AssetStore): void {
    const tex = assets.videoTexture ?? this.fallbackReflectTex;
    for (const eye of this.eyes) {
      eye.videoMat.map = tex;
      eye.videoMat.needsUpdate = true;
    }
    this.man.rebuildVisual(this.maxAniso);
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const videoTex = assets.videoTexture ?? this.fallbackReflectTex;

    // 1. One-Take camera push + handheld motion (ignored when Sequence overrides camera)
    const buildPush = smoothstep(10, 72, t) * 1.1;
    const climaxPush = song.climaxFactor * 1.85;
    const surgePush = song.surgeFactor * 0.75;
    const valleyDrift = song.valleyFactor * 0.4;
    const camZ = 6.9 - buildPush - climaxPush - surgePush + valleyDrift;

    const shakeAmp = song.isSilence
      ? 0
      : (0.015 + 0.05 * song.intensity) * (1 - song.peakWindowFactor * 0.75);
    const sx =
      Math.sin(t * 2.3) * shakeAmp +
      Math.sin(t * 6.7) * shakeAmp * 0.45 +
      Math.cos(t * 11.3) * shakeAmp * 0.18;
    const sy =
      Math.cos(t * 1.9) * shakeAmp * 0.8 + Math.sin(t * 5.4) * shakeAmp * 0.35;

    this._camPos.set(sx, 1.72 + sy - climaxPush * 0.16, camZ);
    this._lookTarget.set(sx * 0.22, 2.55 + climaxPush * 0.15, -1.65);
    if (cameraMode === 'one-take') {
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._lookTarget);
    }

    // 2. Breathing soft-focus blur (sharp at 1:18 and downbeats)
    if (song.isSilence) {
      this.blurAmount = 0;
    } else {
      const breathWave = Math.sin((t * Math.PI) / 0.606061) * 0.5 + 0.5;
      const baseBlur = (0.3 + 0.55 * breathWave) * (1 - song.climaxFactor * 0.9);
      const sharpSnap = song.downbeatPulse * 0.75 + song.peakWindowFactor * 1.0;
      this.blurAmount = clamp01(baseBlur * (1 - clamp01(sharpSnap)));
    }

    // 3. Light creep on key/rim
    const lightCreep = song.isSilence ? 0 : Math.sin(t * 0.55) * 0.14;
    this.keyLight.position.x = 1.8 + lightCreep * 2.4;
    this.keyLight.intensity = 1.45 * (1 - song.valleyFactor * 0.35 + song.beatPulse * 0.18);
    this.rimLight.intensity = 1.05 * (0.85 + song.climaxFactor * 0.55);

    // 4. Upward rising droplets & drifting dust motes (freeze in silence)
    const activeCamPos = cameraMode === 'sequence' ? this.camera.position : this._camPos;
    const flowScale = song.isSilence ? 0 : 0.45 + song.intensity * 1.1;
    for (let i = 0; i < this.rainSeeds.length; i++) {
      const rs = this.rainSeeds[i];
      const y = (rs.y + t * rs.speed * (song.isSilence ? 0 : 0.75 + song.intensity)) % 5.4;
      this.rainDummy.position.set(rs.x, y, rs.z);
      this.rainDummy.scale.set(1, 0.7 + flowScale * 0.5, 1);
      this.rainDummy.updateMatrix();
      this.rainMesh.setMatrixAt(i, this.rainDummy.matrix);
    }
    this.rainMesh.instanceMatrix.needsUpdate = true;

    if (!song.isSilence) {
      this.dustMesh.rotation.y = t * 0.025;
      this.dustMesh.position.y = Math.sin(t * 0.4) * 0.08;
    }

    // 5. Eyes learning the beat, locking at 1:18, valley patch closing, final center reopen
    const learnProgress = smoothstep(8, 72, t);
    const climaxLock = song.climaxFactor;
    const surgeLock = song.surgeFactor * 0.7;
    const syncStrength = clamp01(
      Math.max(climaxLock, surgeLock, learnProgress * 0.45 * (1 - smoothstep(82.5, 110, t))),
    );

    const outroClose = smoothstep(218, 222.95, t);
    const centerSilenceReopen = smoothstep(224.0, 225.2, t);
    const pupilClarity = song.isSilence
      ? centerSilenceReopen * 0.25
      : 0.08 + learnProgress * 0.25 + song.climaxFactor * 0.65 + song.surgeFactor * 0.25;

    for (let i = 0; i < this.eyes.length; i++) {
      const eye = this.eyes[i];
      if (eye.videoMat.map !== videoTex) {
        eye.videoMat.map = videoTex;
        eye.videoMat.needsUpdate = true;
      }

      let openness = 1;
      if (song.isSilence) {
        openness = eye.isCenterEye ? centerSilenceReopen : 0;
      } else if (eye.isCenterEye) {
        openness = 1 - outroClose * 0.98;
      } else {
        const asyncWave = Math.sin(t * 0.85 + eye.phaseOffset) * 0.5 + 0.5;
        const asyncBlink = Math.pow(Math.sin(t * 1.7 + eye.phaseOffset * 1.9), 12);
        const asyncOpen = clamp01(asyncWave * 0.85 + 0.15 - asyncBlink * 0.9);
        const valleyPatch =
          song.valleyFactor * (0.4 + 0.55 * clamp01(Math.sin(t * 0.35 + eye.phaseOffset)));
        const beatOpen = clamp01(0.88 + song.beatPulse * 0.12);
        openness = THREE.MathUtils.lerp(asyncOpen, beatOpen, syncStrength) * (1 - valleyPatch);
        openness *= 1 - outroClose;
      }

      // Close almond eyelids by converging lid vertical pivot toward horizontal eye midline
      const openTilt = 0;
      const closedUpperY = -0.22;
      const closedLowerY = 0.22;
      eye.upperLid.position.y = THREE.MathUtils.lerp(closedUpperY, openTilt, openness);
      eye.lowerLid.position.y = THREE.MathUtils.lerp(closedLowerY, openTilt, openness);

      const trackAmount = song.isSilence
        ? eye.isCenterEye
          ? 1
          : 0
        : clamp01(0.15 + learnProgress * 0.55 + climaxLock * 0.3);

      const dx = activeCamPos.x - eye.basePos.x;
      const dy = activeCamPos.y - eye.basePos.y;
      const dz = Math.max(1.5, activeCamPos.z - eye.basePos.z);
      const targetYaw = Math.atan2(dx, dz) * trackAmount;
      const targetPitch = -Math.atan2(dy, dz) * trackAmount;

      const wanderX = (1 - trackAmount) * Math.sin(t * 0.9 + eye.phaseOffset) * 0.22;
      const wanderY = (1 - trackAmount) * Math.cos(t * 0.7 + eye.phaseOffset) * 0.16;

      eye.eyeball.rotation.y = THREE.MathUtils.clamp(targetYaw + wanderX, -0.38, 0.38);
      eye.eyeball.rotation.x = THREE.MathUtils.clamp(targetPitch + wanderY, -0.3, 0.3);

      const pupilScale = 0.72 + pupilClarity * 0.45;
      eye.videoDisc.scale.setScalar(pupilScale);
      eye.videoMat.opacity = clamp01(pupilClarity) * openness;
    }

    // 6. Man facing camera slightly 3/4, performing restrained rhythmic vocal rap
    const vocal = assets.evaluateVocalAndJaw(t);
    const gestureCycle: ('point' | 'chop' | 'beatChest' | 'nod')[] = [
      'nod',
      'chop',
      'beatChest',
      'point',
    ];
    const gMode =
      !song.isSilence && vocal.inPhrase
        ? gestureCycle[vocal.phraseIndex % gestureCycle.length]
        : 'none';
    this.man.setPose(
      {
        breath: song.isSilence ? 0 : song.beatPulse * 0.6,
        headPitchDeg: song.isSilence
          ? 0
          : -2 - song.climaxFactor * 4 + Math.sin(t * Math.PI / 0.606061) * (vocal.inPhrase ? 3.5 : 0.8),
        headYawDeg: song.isSilence ? 0 : Math.sin(t * 0.45) * 4,
        jawDeg: song.isSilence ? 0 : vocal.jawDeg,
        shoulderBounce: song.isSilence ? 0 : song.beatPulse * 0.45,
        gestureMode: gMode,
        gesturePhase: t * 2.8,
        gestureIntensity: song.climaxFactor > 0.2 ? 0.9 : 0.55,
        clipKind: 'standingIdle',
      },
      song.isSilence ? 0 : dt,
    );

    return {
      globalBlur: this.blurAmount * 0.45,
      focusDistance: activeCamPos.distanceTo(this.man.root.position),
      aperture: 0.14,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.eyes = [];
  }
}
