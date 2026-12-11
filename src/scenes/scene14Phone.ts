import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDarkWoodPlankTextures,
} from '../engine/proceduralTextures';

export class PhoneSimulation implements RoomSimulation {
  public readonly id = 14;

  private camera!: THREE.PerspectiveCamera;
  private lotty!: ManActor;
  private phoneGroup = new THREE.Group();
  private phoneScreenMat!: THREE.MeshBasicMaterial;
  private phoneGlowLight!: THREE.PointLight;
  private fallbackPhoneCanvas!: HTMLCanvasElement;
  private fallbackPhoneCtx!: CanvasRenderingContext2D;
  private fallbackPhoneTex!: THREE.CanvasTexture;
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

    scene.background = new THREE.Color(0x0a0b10);
    scene.fog = new THREE.FogExp2(0x0a0b10, 0.055);

    const woodTex = createDarkWoodPlankTextures(this.maxAniso, 3, 3);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(woodTex.map, woodTex.bumpMap, shadowTex);

    const hemi = new THREE.HemisphereLight(0x6e7b94, 0x101014, 0.55);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xd0dcf0, 0.92);
    this.keyLight.position.set(-1.6, 2.8, 2.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    const rim = new THREE.DirectionalLight(0xffcf9a, 0.62);
    rim.position.set(1.8, 2.2, -1.8);
    scene.add(rim);

    // Nocturnal bedroom walls, floor & dark nightstand behind Lotty
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x1f1915,
      map: woodTex.map,
      roughness: 0.72,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x13151b,
      roughness: 0.9,
    });

    const floorGeo = new THREE.PlaneGeometry(10, 10);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallGeo = new THREE.PlaneGeometry(10, 5);
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(0, 2.5, -2.4);
    scene.add(backWall);

    const bedEdgeGeo = new THREE.BoxGeometry(1.8, 0.56, 1.3);
    const bedMat = new THREE.MeshStandardMaterial({ color: 0x1e2026, roughness: 0.9 });
    const bedEdge = new THREE.Mesh(bedEdgeGeo, bedMat);
    bedEdge.position.set(-1.25, 0.28, -1.25);
    bedEdge.receiveShadow = true;
    scene.add(bedEdge);

    // 3D Lotty portrait character facing camera (+Z)
    this.lotty = new ManActor(assets, this.maxAniso, {
      female: true,
      lotty: true,
      modelSlot: 'lotty',
      cloneMaterials: true,
    });
    this.lotty.root.position.set(0, 0, 0);
    this.lotty.root.rotation.y = 0;
    scene.add(this.lotty.root);

    const shGeo = new THREE.PlaneGeometry(0.95, 0.95);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const sh = new THREE.Mesh(shGeo, shMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(0, 0.004, 0);
    scene.add(sh);

    // 3D Smartphone prop illuminated with music video / dynamic canvas + glow PointLight on her face
    this.fallbackPhoneCanvas = document.createElement('canvas');
    this.fallbackPhoneCanvas.width = 128;
    this.fallbackPhoneCanvas.height = 256;
    this.fallbackPhoneCtx = this.fallbackPhoneCanvas.getContext('2d')!;
    this.fallbackPhoneTex = new THREE.CanvasTexture(this.fallbackPhoneCanvas);
    this.fallbackPhoneTex.colorSpace = THREE.SRGBColorSpace;

    const bodyGeo = new THREE.BoxGeometry(0.084, 0.168, 0.012);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x20232a, roughness: 0.26, metalness: 0.72 });
    const phoneBody = new THREE.Mesh(bodyGeo, bodyMat);
    this.phoneGroup.add(phoneBody);

    const scrGeo = new THREE.PlaneGeometry(0.074, 0.152);
    this.phoneScreenMat = new THREE.MeshBasicMaterial({
      map: assets.videoTexture ?? this.fallbackPhoneTex,
      side: THREE.DoubleSide,
    });
    const scr = new THREE.Mesh(scrGeo, this.phoneScreenMat);
    scr.position.z = -0.007;
    scr.rotation.y = Math.PI;
    this.phoneGroup.add(scr);

    // Thin illuminated bezel edge on back so silhouette pops cleanly against dark sweater
    const edgeRimGeo = new THREE.BoxGeometry(0.088, 0.172, 0.004);
    const edgeRimMat = new THREE.MeshBasicMaterial({ color: 0x627c9e });
    const edgeRim = new THREE.Mesh(edgeRimGeo, edgeRimMat);
    edgeRim.position.z = -0.003;
    this.phoneGroup.add(edgeRim);
    this.disposables.push(edgeRimGeo, edgeRimMat);

    this.phoneGlowLight = new THREE.PointLight(0xa8ccff, 1.65, 2.4, 2);
    this.phoneGlowLight.position.set(0, 0.03, -0.09);
    this.phoneGroup.add(this.phoneGlowLight);

    this.phoneGroup.position.set(0, 1.24, 0.31);
    this.phoneGroup.rotation.set(0.32, 0.12, 0);
    scene.add(this.phoneGroup);

    this.disposables.push(
      floorMat,
      wallMat,
      bedMat,
      shMat,
      bodyMat,
      this.phoneScreenMat,
      this.fallbackPhoneTex,
      floorGeo,
      wallGeo,
      bedEdgeGeo,
      shGeo,
      bodyGeo,
      scrGeo,
    );

    camera.position.set(-0.65, 1.52, 2.25);
    camera.lookAt(0, 1.48, 0.08);
  }

  onAssetsChanged(assets: AssetStore): void {
    this.phoneScreenMat.map = assets.videoTexture ?? this.fallbackPhoneTex;
    this.phoneScreenMat.needsUpdate = true;
    this.lotty.rebuildVisual(this.maxAniso);
  }

  update(
    song: SongState,
    dt: number,
    assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const targetTex = assets.videoTexture ?? this.fallbackPhoneTex;
    if (this.phoneScreenMat.map !== targetTex) {
      this.phoneScreenMat.map = targetTex;
      this.phoneScreenMat.needsUpdate = true;
    }
    if (!assets.videoTexture) {
      this.drawFallbackPhoneScreen(song);
    }

    // Arc:
    // 0..50s: bored looking down at phone
    // 50..74s: recognition dawning
    // 74..83s (1:18): shocked wide eyes + parted jaw + blue glow flare
    // 191.5s+: slowly lowers phone for final direct eye-line into camera
    const rec = smoothstep(50, 72, t);
    const shock = smoothstep(74.2, 77.6, t) * (1 - smoothstep(83.5, 94.0, t));
    const lowerPhone = smoothstep(191.5, 200.0, t);
    const phoneHold = 1 - lowerPhone;

    const headPitchDeg =
      THREE.MathUtils.lerp(15, 6, rec) * (1 - shock) * phoneHold +
      shock * -2;
    const eyeClosed =
      shock > 0.2
        ? -0.32 * shock
        : THREE.MathUtils.lerp(0.28, 0.04, rec) * phoneHold;
    const browExpr = clamp01(rec * 0.35 + shock * 0.95);
    const jawDeg = shock * 9.5;
    const screenReflect = clamp01((0.35 + shock * 0.65) * phoneHold);

    this.phoneGroup.position.set(
      0,
      THREE.MathUtils.lerp(0.95, 1.24 + shock * 0.04, phoneHold),
      THREE.MathUtils.lerp(0.24, 0.31, phoneHold),
    );
    this.phoneGroup.rotation.set(THREE.MathUtils.lerp(0.95, 0.32, phoneHold), 0.12, 0);
    this.phoneGlowLight.intensity = (1.25 + shock * 1.15) * phoneHold;

    this.lotty.setPose(
      {
        phoneHold,
        headPitchDeg,
        eyeClosed,
        browExpr,
        jawDeg,
        screenReflect,
        breath: song.isSilence ? 0 : 0.22 + song.beatPulse * 0.3 + shock * 0.25,
        clipKind: 'standingIdle',
      },
      song.isSilence ? 0 : dt,
    );

    if (cameraMode === 'one-take') {
      const push = smoothstep(10, 80, t) * 0.9;
      this.camera.position.set(-0.35 * (1 - lowerPhone), 1.54, 2.25 - push);
      this.camera.lookAt(0, 1.52, 0.06);
    }

    return {
      focusDistance: this.camera.position.distanceTo(new THREE.Vector3(0, 1.52, 0.05)),
      aperture: 0.22,
    };
  }

  private drawFallbackPhoneScreen(song: SongState): void {
    const ctx = this.fallbackPhoneCtx;
    const w = 128;
    const h = 256;
    ctx.fillStyle = '#090e18';
    ctx.fillRect(0, 0, w, h);
    const glow = 0.45 + song.intensity * 0.45 + song.climaxFactor * 0.35;
    const g = ctx.createRadialGradient(w * 0.5, h * 0.45, 6, w * 0.5, h * 0.45, 86);
    g.addColorStop(0, `rgba(215, 234, 255, ${glow})`);
    g.addColorStop(1, 'rgba(12, 20, 38, 1)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `rgba(255,255,255,${0.25 + song.beatPulse * 0.3})`;
    ctx.fillRect(24, 96, 80, 56);
    this.fallbackPhoneTex.needsUpdate = true;
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}
