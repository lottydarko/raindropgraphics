import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor, idleRootYawRad } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDampConcreteTextures,
} from '../engine/proceduralTextures';

interface AudienceSlot {
  actor: ManActor;
  shadow: THREE.Mesh;
  basePos: THREE.Vector3;
  baseYaw: number;
  phaseOffset: number;
  isHero: boolean;
}

export class LectureSimulation implements RoomSimulation {
  public readonly id = 11;

  private camera!: THREE.PerspectiveCamera;
  private audience: AudienceSlot[] = [];
  private screenMat!: THREE.MeshBasicMaterial;
  private fallbackCanvas!: HTMLCanvasElement;
  private fallbackCtx!: CanvasRenderingContext2D;
  private fallbackTex!: THREE.CanvasTexture;
  private screenBounce!: THREE.PointLight;
  private beamMat!: THREE.MeshBasicMaterial;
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

    scene.background = new THREE.Color(0x05070a);
    scene.fog = new THREE.FogExp2(0x05070a, 0.055);

    const concrete = createDampConcreteTextures(this.maxAniso, 4, 3);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(concrete.map, concrete.roughnessMap, concrete.bumpMap, shadowTex);

    const hemi = new THREE.HemisphereLight(0x52647d, 0x050608, 0.35);
    scene.add(hemi);

    this.screenBounce = new THREE.PointLight(0x9ec0ff, 2.6, 13, 1.4);
    this.screenBounce.position.set(0, 2.25, -3.9);
    scene.add(this.screenBounce);

    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x16181c,
      map: concrete.map,
      roughness: 0.72,
      metalness: 0.08,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x0d0f13,
      roughness: 0.9,
    });

    // Cinema auditorium floor & stepped seating tiers
    const floorGeo = new THREE.PlaneGeometry(16, 16);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const tierGeo = new THREE.BoxGeometry(10.5, 0.24, 1.45);
    [
      { z: 0.7, y: 0.12 },
      { z: 2.15, y: 0.36 },
    ].forEach((t) => {
      const tier = new THREE.Mesh(tierGeo, wallMat);
      tier.position.set(0, t.y, t.z);
      tier.receiveShadow = true;
      scene.add(tier);
    });

    const backWallGeo = new THREE.PlaneGeometry(16, 8);
    const screenWall = new THREE.Mesh(backWallGeo, wallMat);
    screenWall.position.set(0, 4.0, -4.75);
    scene.add(screenWall);

    // Giant cinema screen synced to music video (or monochrome signal fallback)
    this.fallbackCanvas = document.createElement('canvas');
    this.fallbackCanvas.width = 512;
    this.fallbackCanvas.height = 256;
    this.fallbackCtx = this.fallbackCanvas.getContext('2d')!;
    this.fallbackTex = new THREE.CanvasTexture(this.fallbackCanvas);
    this.fallbackTex.colorSpace = THREE.SRGBColorSpace;

    const screenGeo = new THREE.PlaneGeometry(7.4, 3.6);
    this.screenMat = new THREE.MeshBasicMaterial({
      map: assets.videoTexture ?? this.fallbackTex,
      color: 0xdce6f5,
    });
    const screen = new THREE.Mesh(screenGeo, this.screenMat);
    screen.position.set(0, 2.35, -4.65);
    scene.add(screen);

    // Volumetric projector beam overhead
    const beamGeo = new THREE.ConeGeometry(3.4, 9.6, 24, 1, true);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xaec8f0,
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(beamGeo, this.beamMat);
    beam.position.set(0, 3.1, 0.2);
    beam.rotation.x = -Math.PI / 2 + 0.14;
    scene.add(beam);

    // Floating dust motes in projector beam
    const dCount = 150;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 15.7) * 0.5) * 6.8;
      dPos[i * 3 + 1] = 0.6 + ((i * 0.41) % 3.2);
      dPos[i * 3 + 2] = -4.2 + ((i * 0.77) % 7.2);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xc2d4f0,
      size: 0.022,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    const shGeo = new THREE.PlaneGeometry(0.85, 0.85);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    // Hero at (-0.7, 0, -0.75) + 12 audience clones seated/standing in rows facing the screen (-Z = Math.PI)
    const positions: { x: number; y: number; z: number; hero: boolean }[] = [
      { x: -0.7, y: 0, z: -0.75, hero: true },
      { x: 0.7, y: 0, z: -0.75, hero: false },
      { x: -2.1, y: 0, z: -0.75, hero: false },
      { x: 2.1, y: 0, z: -0.75, hero: false },
      { x: -1.4, y: 0.24, z: 0.7, hero: false },
      { x: 0, y: 0.24, z: 0.7, hero: false },
      { x: 1.4, y: 0.24, z: 0.7, hero: false },
      { x: -2.6, y: 0.24, z: 0.7, hero: false },
      { x: 2.6, y: 0.24, z: 0.7, hero: false },
      { x: -1.8, y: 0.48, z: 2.15, hero: false },
      { x: -0.5, y: 0.48, z: 2.15, hero: false },
      { x: 0.8, y: 0.48, z: 2.15, hero: false },
      { x: 2.1, y: 0.48, z: 2.15, hero: false },
    ];

    positions.forEach((pt, idx) => {
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: idx >= 5,
        cloneMaterials: true,
      });
      actor.root.position.set(pt.x, pt.y, pt.z);
      actor.root.rotation.y = Math.PI + idleRootYawRad(1100 + idx, 7);
      scene.add(actor.root);

      const shadow = new THREE.Mesh(shGeo, shMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(pt.x, pt.y + 0.004, pt.z);
      scene.add(shadow);

      this.audience.push({
        actor,
        shadow,
        basePos: new THREE.Vector3(pt.x, pt.y, pt.z),
        baseYaw: Math.PI,
        phaseOffset: idx * 0.65,
        isHero: pt.hero,
      });
    });

    this.disposables.push(
      floorMat,
      wallMat,
      this.screenMat,
      this.fallbackTex,
      this.beamMat,
      dMat,
      shMat,
      floorGeo,
      tierGeo,
      backWallGeo,
      screenGeo,
      beamGeo,
      dGeo,
      shGeo,
    );

    camera.position.set(2.4, 1.72, 3.4);
    camera.lookAt(0, 1.65, -3.2);
  }

  onAssetsChanged(assets: AssetStore): void {
    this.screenMat.map = assets.videoTexture ?? this.fallbackTex;
    this.screenMat.needsUpdate = true;
    this.audience.forEach((a) => a.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const targetTex = assets.videoTexture ?? this.fallbackTex;
    if (this.screenMat.map !== targetTex) {
      this.screenMat.map = targetTex;
      this.screenMat.needsUpdate = true;
    }
    if (!assets.videoTexture) {
      this.drawFallbackProjector(song);
    }

    const flicker = song.isSilence ? 0.45 : 0.72 + song.beatPulse * 0.35 + song.climaxFactor * 0.45;
    this.screenBounce.intensity = 2.6 * flicker;
    this.beamMat.opacity = song.isSilence ? 0.03 : 0.045 + song.climaxFactor * 0.04 + song.beatPulse * 0.015;

    if (!song.isSilence) {
      this.dustMesh.rotation.y = t * 0.022;
      this.dustMesh.position.y = Math.sin(t * 0.35) * 0.06;
    }

    // At 1:18 climax, subtle collective head lift & eye lock toward screen/front camera
    const turnIn = smoothstep(74.0, 77.8, t) * (1 - smoothstep(83.0, 88.0, t));

    for (let i = 0; i < this.audience.length; i++) {
      const slot = this.audience[i];
      const yawToCam = turnIn * (slot.basePos.x < 0 ? -10 : 10);
      slot.actor.setPose(
        {
          headPitchDeg: -4 + turnIn * 3,
          headYawDeg: yawToCam,
          screenReflect: clamp01(0.42 + flicker * 0.38),
          breath: song.isSilence ? 0 : song.beatPulse * 0.25,
          clipKind: 'standingIdle',
          clipPhaseOffset: slot.phaseOffset,
          // Settled, attentive, still thirteen different silhouettes;
          // quiets down for the collective 1:18 head lift.
          idleSeed: 1100 + i,
          idleAmount: 0.9 - 0.35 * turnIn,
          idleStyle: 'settled',
        },
        song.isSilence ? 0 : dt,
      );
    }

    if (cameraMode === 'one-take') {
      const push = song.climaxFactor * 1.4;
      const cyc = Math.sin(t * ((Math.PI * 2) / 42) + 0.9) * 0.5 + 0.5; // robotic-crane lift cycle
      // Behind the tiers always (back row z=2.15); crane rises over rows to screen.
      this.camera.position.set(1.4 + Math.sin(t * 0.1) * 1.4 - push * 0.5, 1.95 + cyc * 2.1, 4.9 + cyc * 0.5 - push * 0.35);
      this.camera.lookAt(0, 1.7 - cyc * 0.45, -3.0 + cyc * 1.2);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.audience[0].actor.root.position),
      aperture: 0.16,
    };
  }

  private drawFallbackProjector(song: SongState): void {
    const ctx = this.fallbackCtx;
    const w = 512;
    const h = 256;
    ctx.fillStyle = '#121824';
    ctx.fillRect(0, 0, w, h);

    const pulse = song.isSilence ? 0.35 : 0.6 + song.intensity * 0.35 + song.beatPulse * 0.22;
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, 22, w * 0.5, h * 0.5, 250);
    grad.addColorStop(0, `rgba(240, 246, 255, ${Math.min(0.95, pulse)})`);
    grad.addColorStop(0.55, `rgba(128, 154, 192, ${pulse * 0.65})`);
    grad.addColorStop(1, 'rgba(18, 24, 34, 1)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // High-contrast monochrome silhouette & cinema frame bars
    ctx.fillStyle = `rgba(20, 24, 32, ${0.48 + song.climaxFactor * 0.32})`;
    const sway = Math.sin(song.time * 1.4) * 18;
    ctx.beginPath();
    ctx.arc(w * 0.5 + sway, h * 0.42, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(w * 0.5 - 42 + sway, h * 0.54, 84, 118);

    ctx.strokeStyle = 'rgba(235, 242, 255, 0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(12, 12, w - 24, h - 24);
    this.fallbackTex.needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.audience = [];
  }
}
