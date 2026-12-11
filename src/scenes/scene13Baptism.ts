import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { CENTERED_SUPINE_HALF_LEN, ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDampConcreteTextures,
} from '../engine/proceduralTextures';

const POOL_VERT = `
  uniform float uTime;
  uniform float uRipple;
  varying vec3 vWorldPos;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float d = length(wp.xz);
    wp.y += sin(d * 18.0 - uTime * 3.6) * 0.012 * uRipple * exp(-d * 0.65);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const POOL_FRAG = `
  uniform float uTime;
  uniform float uRipple;
  uniform vec3 uCamPos;
  varying vec3 vWorldPos;

  void main() {
    float d = length(vWorldPos.xz);
    float ring = sin(d * 22.0 - uTime * 4.2) * 0.5 + 0.5;
    float aura = exp(-d * 0.75) * pow(ring, 3.0) * (0.28 + 0.55 * uRipple);
    vec3 v = normalize(uCamPos - vWorldPos);
    float fres = pow(1.0 - max(0.0, v.y), 2.8);
    vec3 col = mix(vec3(0.05, 0.08, 0.11), vec3(0.55, 0.68, 0.82), fres * 0.72 + aura * 0.45);
    float alpha = clamp(0.76 + fres * 0.2, 0.74, 0.94);
    gl_FragColor = vec4(col, alpha);
  }
`;

export class BaptismSimulation implements RoomSimulation {
  public readonly id = 13;

  private camera!: THREE.PerspectiveCamera;
  private man!: ManActor;
  private supineOuter = new THREE.Group();
  private supineWrapper = new THREE.Group();
  private poolMat!: THREE.ShaderMaterial;
  private poolMesh!: THREE.Mesh;
  private skylight!: THREE.SpotLight;
  private candleFlames: { mesh: THREE.Mesh; light: THREE.PointLight; phase: number }[] = [];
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

    scene.background = new THREE.Color(0x07090d);
    scene.fog = new THREE.FogExp2(0x07090d, 0.055);

    const concrete = createDampConcreteTextures(this.maxAniso, 4, 4);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(concrete.map, concrete.roughnessMap, concrete.bumpMap, shadowTex);

    const hemi = new THREE.HemisphereLight(0x7488a6, 0x0b0c10, 0.55);
    scene.add(hemi);

    this.skylight = new THREE.SpotLight(0xdceaff, 4.4, 14, Math.PI * 0.24, 0.52, 1.3);
    this.skylight.position.set(0, 5.2, 0.4);
    this.skylight.target.position.set(0, 0.1, 0);
    this.skylight.castShadow = true;
    this.skylight.shadow.mapSize.set(1024, 1024);
    this.skylight.shadow.bias = -0.0005;
    scene.add(this.skylight);
    scene.add(this.skylight.target);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x1a1d22,
      map: concrete.map,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.014,
      roughness: 0.72,
    });

    // Sanctuary stone floor surround + sunken pool rim
    const floorGeo = new THREE.PlaneGeometry(16, 16);
    const floor = new THREE.Mesh(floorGeo, stoneMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallGeo = new THREE.PlaneGeometry(16, 7);
    const backWall = new THREE.Mesh(wallGeo, stoneMat);
    backWall.position.set(0, 3.5, -4.8);
    scene.add(backWall);

    // Sunken stone pool curbs
    const curbLongGeo = new THREE.BoxGeometry(3.2, 0.24, 0.22);
    const curbShortGeo = new THREE.BoxGeometry(0.22, 0.24, 2.0);
    [-0.95, 0.95].forEach((cz) => {
      const c = new THREE.Mesh(curbLongGeo, stoneMat);
      c.position.set(0, 0.12, cz);
      c.castShadow = true;
      c.receiveShadow = true;
      scene.add(c);
    });
    [-1.55, 1.55].forEach((cx) => {
      const c = new THREE.Mesh(curbShortGeo, stoneMat);
      c.position.set(cx, 0.12, 0);
      c.castShadow = true;
      scene.add(c);
    });

    // Animated ring-ripple water surface inside pool
    const poolGeo = new THREE.PlaneGeometry(2.9, 1.75, 48, 32);
    poolGeo.rotateX(-Math.PI / 2);
    this.poolMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRipple: { value: 0.6 },
        uCamPos: { value: new THREE.Vector3() },
      },
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.poolMesh = new THREE.Mesh(poolGeo, this.poolMat);
    this.poolMesh.position.set(0, 0.14, 0);
    scene.add(this.poolMesh);

    // Perimeter sanctuary candles around pool corners
    const candleGeo = new THREE.CylinderGeometry(0.025, 0.028, 0.24, 8);
    const flameGeo = new THREE.ConeGeometry(0.014, 0.055, 6);
    const waxMat = new THREE.MeshStandardMaterial({ color: 0xe6e2d8, roughness: 0.65 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd28c });
    [
      [-1.55, -0.95],
      [1.55, -0.95],
      [-1.55, 0.95],
      [1.55, 0.95],
    ].forEach(([cx, cz], idx) => {
      const c = new THREE.Mesh(candleGeo, waxMat);
      c.position.set(cx, 0.36, cz);
      scene.add(c);
      const fl = new THREE.Mesh(flameGeo, flameMat);
      fl.position.set(cx, 0.51, cz);
      scene.add(fl);
      const pt = new THREE.PointLight(0xffcb82, 0.45, 3.2, 2);
      pt.position.set(cx, 0.54, cz);
      scene.add(pt);
      this.candleFlames.push({ mesh: fl, light: pt, phase: idx * 1.6 });
    });

    // Centered-pelvis supine wrapper aligned along -X (head left, matching shot lookA: [-0.58, 0.14, 0])
    this.supineWrapper.rotation.x = -Math.PI / 2;
    this.man = new ManActor(assets, this.maxAniso);
    this.man.root.position.set(0, -CENTERED_SUPINE_HALF_LEN, 0);
    this.supineWrapper.add(this.man.root);
    this.supineOuter.rotation.set(0, Math.PI / 2, 0);
    this.supineOuter.position.set(0, 0.12, 0);
    this.supineOuter.add(this.supineWrapper);
    scene.add(this.supineOuter);

    this.disposables.push(
      stoneMat,
      this.poolMat,
      waxMat,
      flameMat,
      floorGeo,
      wallGeo,
      curbLongGeo,
      curbShortGeo,
      poolGeo,
      candleGeo,
      flameGeo,
    );

    camera.position.set(-1.8, 2.55, 3.8);
    camera.lookAt(0, 0.08, 0);
  }

  onAssetsChanged(): void {
    this.man.rebuildVisual(this.maxAniso);
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;
    const surgeLift = song.climaxFactor * 0.14 + song.surgeFactor * 0.07;
    const breathFloat = song.isSilence ? 0 : Math.sin(t * 1.1) * 0.015;
    this.supineOuter.position.set(0, 0.12 + surgeLift + breathFloat, 0);

    const wakeEyes = smoothstep(73.5, 77.5, t);
    this.man.setPose(
      {
        supineAmount: 0,
        spineArchDeg: song.climaxFactor * 16 + song.surgeFactor * 8,
        eyeClosed: 1 - wakeEyes,
        breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.45,
        clipKind: 'none',
      },
      song.isSilence ? 0 : dt,
    );

    this.poolMat.uniforms.uTime.value = t;
    this.poolMat.uniforms.uRipple.value = song.isSilence
      ? 0
      : clamp01((0.28 + song.intensity * 0.72) * (1 - song.valleyFactor * 0.85));
    this.poolMat.uniforms.uCamPos.value.copy(this.camera.position);

    for (let i = 0; i < this.candleFlames.length; i++) {
      const cf = this.candleFlames[i];
      cf.mesh.rotation.z = song.isSilence ? 0 : Math.sin(t * 7.4 + cf.phase) * 0.08;
      cf.light.intensity = 0.45 + (song.isSilence ? 0 : Math.sin(t * 6.5 + cf.phase) * 0.08);
    }

    if (cameraMode === 'one-take') {
      const push = song.climaxFactor * 0.85;
      const cyc = Math.sin(t * ((Math.PI * 2) / 40) + 1.2) * 0.5 + 0.5; // robotic-crane lift cycle
      this.camera.position.set(Math.sin(t * 0.11) * 1.2, 1.7 + cyc * 2.6 - push * 0.3, 3.9 - cyc * 1.1 - push * 0.4);
      this.camera.lookAt(0, 0.12, 0);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.supineOuter.position),
      aperture: 0.14,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.candleFlames = [];
  }
}
