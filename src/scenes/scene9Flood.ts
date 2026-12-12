import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import {
  createClinicalWhiteTexture,
  createContactShadowTexture,
  getSharedCornerGrimeTexture,
  getSharedScuffedTileTextures,
} from '../engine/proceduralTextures';

const WATER_VERT = `
  uniform float uTime;
  uniform float uRippleAmp;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float d = length(wp.xz);
    float wave1 = sin(d * 14.0 - uTime * 3.8) * exp(-d * 0.55);
    float wave2 = sin(wp.x * 5.2 + uTime * 1.9) * cos(wp.z * 4.8 - uTime * 1.5);
    float disp = (wave1 * 0.016 + wave2 * 0.008) * uRippleAmp;
    wp.y += disp;

    // Analytic gentle ripple normal
    float dWave = cos(d * 14.0 - uTime * 3.8) * 14.0 * exp(-d * 0.55) * 0.016 * uRippleAmp;
    vec2 dir = d > 0.001 ? wp.xz / d : vec2(0.0);
    vec3 n = normalize(vec3(-dir.x * dWave - cos(wp.x * 5.2 + uTime * 1.9) * 0.03 * uRippleAmp,
                            1.0,
                            -dir.y * dWave + sin(wp.z * 4.8 - uTime * 1.5) * 0.03 * uRippleAmp));
    vNormal = n;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAG = `
  uniform vec3 uCamPos;
  uniform float uRippleAmp;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(uCamPos - vWorldPos);
    float fresnel = pow(1.0 - max(0.0, dot(n, v)), 3.2);

    // Subtle specular reflection of overhead white studio skylight + torso dark reflection
    vec3 refl = reflect(-v, n);
    float sky = smoothstep(-0.1, 0.75, refl.y);
    float bodyShadow = 1.0 - smoothstep(0.08, 0.55, length(vWorldPos.xz));

    vec3 deepCol = vec3(0.09, 0.11, 0.13);
    vec3 skyCol = vec3(0.76, 0.80, 0.85) * (0.45 + 0.55 * sky);
    vec3 col = mix(deepCol, skyCol, clamp(0.18 + 0.78 * fresnel, 0.0, 0.92));
    col *= mix(1.0, 0.42, bodyShadow * (1.0 - fresnel));

    // Meniscus highlight ring around standing torso/legs
    float d = length(vWorldPos.xz);
    float meniscus = exp(-pow((d - 0.24) * 16.0, 2.0)) * 0.28;
    col += vec3(meniscus);

    float alpha = clamp(0.72 + fresnel * 0.24, 0.68, 0.95);
    gl_FragColor = vec4(col, alpha);
  }
`;

export class FloodSimulation implements RoomSimulation {
  public readonly id = 9;

  private camera!: THREE.PerspectiveCamera;
  private man!: ManActor;
  private waterMesh!: THREE.Mesh;
  private waterMat!: THREE.ShaderMaterial;
  private waterShadow!: THREE.Mesh;
  private lightSpot!: THREE.DirectionalLight;
  private dustMesh!: THREE.Points;
  private specksMesh!: THREE.InstancedMesh;
  private rainMesh!: THREE.InstancedMesh;
  private rainDummy = new THREE.Object3D();
  private rainSeeds: { x: number; y: number; z: number; speed: number }[] = [];
  private speckDummy = new THREE.Object3D();
  private speckAngles: number[] = [];
  private speckRadii: number[] = [];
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

    scene.background = new THREE.Color(0xedf0f4);
    scene.fog = new THREE.Fog(0xedf0f4, 7, 18);

    const whiteTex = createClinicalWhiteTexture(this.maxAniso);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(whiteTex.map, whiteTex.bumpMap, shadowTex);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xcad0d8, 1.25);
    scene.add(hemi);

    this.lightSpot = new THREE.DirectionalLight(0xffffff, 1.55);
    this.lightSpot.position.set(1.4, 5.2, 3.6);
    this.lightSpot.castShadow = true;
    this.lightSpot.shadow.mapSize.set(1024, 1024);
    this.lightSpot.shadow.bias = -0.0005;
    scene.add(this.lightSpot);

    const fill = new THREE.DirectionalLight(0xeef3f8, 0.65);
    fill.position.set(-2.5, 3.0, 2.0);
    scene.add(fill);

    const tileTex = getSharedScuffedTileTextures(this.maxAniso);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xf0f3f7,
      map: tileTex.map,
      roughnessMap: tileTex.roughnessMap,
      bumpMap: tileTex.bumpMap,
      bumpScale: 0.006,
      roughness: 0.28,
      metalness: 0.08,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xf1f3f6,
      map: whiteTex.map,
      bumpMap: whiteTex.bumpMap,
      bumpScale: 0.004,
      roughness: 0.78,
      metalness: 0.02,
    });
    const wetBandMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4dae0,
      map: whiteTex.map,
      bumpMap: whiteTex.bumpMap,
      bumpScale: 0.005,
      roughness: 0.24,
      metalness: 0.04,
      clearcoat: 0.65,
      clearcoatRoughness: 0.14,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xdce0e6,
      roughness: 0.62,
    });

    const floorGeo = new THREE.PlaneGeometry(10, 10);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallGeo = new THREE.PlaneGeometry(10, 5.8);
    const backWall = new THREE.Mesh(wallGeo, whiteMat);
    backWall.position.set(0, 2.9, -3.5);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(10, 5.8);
    const leftWall = new THREE.Mesh(sideWallGeo, whiteMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-3.8, 2.9, 1.0);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, whiteMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(3.8, 2.9, 1.0);
    rightWall.receiveShadow = true;
    scene.add(rightWall);

    // Ceiling & glowing architectural skylight coffer motivating the water reflection
    const ceil = new THREE.Mesh(floorGeo, whiteMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, 5.65, 0.5);
    scene.add(ceil);
    const skyPanelGeo = new THREE.PlaneGeometry(5.2, 4.4);
    const skyPanelMat = new THREE.MeshBasicMaterial({ color: 0xf7faff });
    const skyPanel = new THREE.Mesh(skyPanelGeo, skyPanelMat);
    skyPanel.rotation.x = Math.PI / 2;
    skyPanel.position.set(0, 5.62, 0.2);
    scene.add(skyPanel);

    // Damp lower-wall waterline band + corner grime
    const wetBackGeo = new THREE.PlaneGeometry(8.2, 1.38);
    const wetBack = new THREE.Mesh(wetBackGeo, wetBandMat);
    wetBack.position.set(0, 0.69, -3.48);
    scene.add(wetBack);
    const wetSideGeo = new THREE.PlaneGeometry(9.6, 1.38);
    for (const sx of [-1, 1]) {
      const ws = new THREE.Mesh(wetSideGeo, wetBandMat);
      ws.rotation.y = -sx * Math.PI / 2;
      ws.position.set(sx * 3.78, 0.69, 1.0);
      scene.add(ws);
    }
    const grimeMat = new THREE.MeshBasicMaterial({
      map: getSharedCornerGrimeTexture(), transparent: true, opacity: 0.28, depthWrite: false,
    });
    const grimeGeo = new THREE.PlaneGeometry(8.4, 0.65);
    const backGrime = new THREE.Mesh(grimeGeo, grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.003, -3.16);
    scene.add(backGrime);
    this.disposables.push(floorMat, wetBandMat, skyPanelGeo, skyPanelMat, wetBackGeo, wetSideGeo, grimeMat, grimeGeo);

    const pilGeo = new THREE.BoxGeometry(0.18, 5.6, 0.08);
    [-2.4, 0, 2.4].forEach((px) => {
      const p = new THREE.Mesh(pilGeo, trimMat);
      p.position.set(px, 2.8, -3.46);
      scene.add(p);
    });
    const baseGeo = new THREE.BoxGeometry(10, 0.16, 0.09);
    const base = new THREE.Mesh(baseGeo, trimMat);
    base.position.set(0, 0.08, -3.45);
    scene.add(base);

    // Man dead center, calm, motionless, white headphones on
    this.man = new ManActor(assets, this.maxAniso);
    this.man.root.position.set(0, 0, 0);
    this.man.root.rotation.y = 0;
    scene.add(this.man.root);

    const shGeo = new THREE.PlaneGeometry(1.1, 1.1);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.waterShadow = new THREE.Mesh(shGeo, shMat);
    this.waterShadow.rotation.x = -Math.PI / 2;
    this.waterShadow.position.y = 0.004;
    scene.add(this.waterShadow);

    // Custom reflective animated flood water plane
    const waterGeo = new THREE.PlaneGeometry(7.8, 8.6, 72, 72);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRippleAmp: { value: 1 },
        uCamPos: { value: new THREE.Vector3() },
      },
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.position.set(0, 0.02, 0.8);
    scene.add(this.waterMesh);

    // Quiet impossible detail: sparse bright specks orbiting slowly on water surface around him
    const spGeo = new THREE.CircleGeometry(0.012, 8);
    spGeo.rotateX(-Math.PI / 2);
    const spMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.48,
    });
    this.specksMesh = new THREE.InstancedMesh(spGeo, spMat, 28);
    for (let i = 0; i < 28; i++) {
      this.speckAngles.push((i / 28) * Math.PI * 2);
      this.speckRadii.push(0.45 + ((i * 0.23) % 1.4));
    }
    scene.add(this.specksMesh);

    // Subtle airborne motes
    const dCount = 100;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 15.3) * 0.5) * 5.8;
      dPos[i * 3 + 1] = 0.35 + ((i * 0.41) % 2.8);
      dPos[i * 3 + 2] = -2.2 + ((i * 0.67) % 4.4);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xd0d7e2,
      size: 0.018,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    // Falling indoor rain streak curtain
    const rainGeo = new THREE.CylinderGeometry(0.0025, 0.0025, 0.26, 4);
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xbac6d4,
      transparent: true,
      opacity: 0.28,
    });
    this.rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, 110);
    for (let i = 0; i < 110; i++) {
      this.rainSeeds.push({
        x: (Math.sin(i * 19.7) * 0.5) * 6.8,
        y: (i * 0.37) % 4.6,
        z: -2.2 + ((i * 0.61) % 4.8),
        speed: 3.2 + (i % 7) * 0.35,
      });
    }
    scene.add(this.rainMesh);

    this.disposables.push(
      whiteMat,
      trimMat,
      shMat,
      this.waterMat,
      spMat,
      dMat,
      rainGeo,
      rainMat,
      floorGeo,
      wallGeo,
      sideWallGeo,
      pilGeo,
      baseGeo,
      shGeo,
      waterGeo,
      spGeo,
      dGeo,
    );

    camera.position.set(0, 1.25, 4.35);
    camera.lookAt(0, 1.0, 0);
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

    // Water rises steadily an inch a verse -> chest-high (1.26m) at 1:18 (78s), holds calm in valley
    const riseEarly = smoothstep(4, 77.6, t) * 1.24;
    const surgeSwell = song.surgeFactor * 0.08;
    const beatSwell = song.isSilence ? 0 : song.beatPulse * 0.012 * (1 - song.valleyFactor * 0.9);
    const waterY = 0.02 + riseEarly + surgeSwell + beatSwell;
    this.waterMesh.position.y = waterY;

    // Valley (2:06-2:54): water goes STILL like glass!
    const rippleAmp = song.isSilence
      ? 0
      : clamp01((0.35 + song.intensity * 0.85) * (1 - song.valleyFactor * 0.96));

    this.waterMat.uniforms.uTime.value = t;
    this.waterMat.uniforms.uRippleAmp.value = rippleAmp;
    this.waterMat.uniforms.uCamPos.value.copy(this.camera.position);

    // Orbiting surface specks freeze in silence & slow nearly to stillness in valley
    const orbitRate = song.isSilence ? 0 : 0.14 * (1 - song.valleyFactor * 0.85);
    for (let i = 0; i < this.speckAngles.length; i++) {
      const ang = this.speckAngles[i] + t * orbitRate;
      const rad = this.speckRadii[i];
      this.speckDummy.position.set(Math.cos(ang) * rad, waterY + 0.004, Math.sin(ang) * rad);
      this.speckDummy.updateMatrix();
      this.specksMesh.setMatrixAt(i, this.speckDummy.matrix);
    }
    this.specksMesh.instanceMatrix.needsUpdate = true;

    if (!song.isSilence) {
      this.lightSpot.position.x = 1.4 + Math.sin(t * 0.35) * 0.28;
      this.dustMesh.rotation.y = t * 0.02;
    }

    const rainGate = song.isSilence ? 0 : clamp01(0.2 + song.intensity * 0.8) * (1 - song.valleyFactor * 0.88);
    this.rainMesh.visible = rainGate > 0.05;
    for (let i = 0; i < this.rainSeeds.length; i++) {
      const rs = this.rainSeeds[i];
      const ry = 4.6 - ((rs.y + t * rs.speed * (song.isSilence ? 0 : 1)) % 4.6);
      this.rainDummy.position.set(rs.x, Math.max(waterY, ry), rs.z);
      this.rainDummy.scale.set(1, rainGate, 1);
      this.rainDummy.updateMatrix();
      this.rainMesh.setMatrixAt(i, this.rainDummy.matrix);
    }
    this.rainMesh.instanceMatrix.needsUpdate = true;

    // He NEVER flinches or reacts to rising water — calm Standing Idle, white headphones on
    this.man.setPose(
      {
        breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.35,
        headPitchDeg: 0,
        clipKind: 'standingIdle',
        // He never flinches; this is only a calm man standing in his own
        // weight, breathing, while the water comes up.
        idleSeed: 897,
        idleAmount: 0.45,
        idleStyle: 'settled',
      },
      song.isSilence ? 0 : dt,
    );

    if (cameraMode === 'one-take') {
      const push = song.climaxFactor * 1.45 + song.valleyFactor * 0.7;
      const cyc = Math.sin(t * ((Math.PI * 2) / 40) + 1.1) * 0.5 + 0.5; // robotic-crane lift cycle
      this.camera.position.set(
        Math.sin(t * 0.12) * 1.3,
        Math.max(1.45, waterY + 0.25) + cyc * 2.0,
        4.35 + cyc * 0.7 - push,
      );
      this.camera.lookAt(0, Math.max(0.95, waterY + 0.16) - cyc * 0.1, 0);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.man.root.position),
      aperture: 0.16,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}
