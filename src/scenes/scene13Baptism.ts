import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode, focalMmToFovDeg } from '../engine/cinematicDirector';
import { applyCraneCameraOrientation, RoboticCrane } from '../engine/craneRig';
import { CENTERED_SUPINE_HALF_LEN, ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  createDampConcreteTextures,
  getSharedCornerGrimeTexture,
  getSharedMasonryStoneTextures,
  getSharedSoftGlowTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addBaseboardBox,
  addChromeJewelryCables,
  addFrostedPinkPanel,
  addHologramButterflies,
  addLedStrip,
  addRealAlbumPlaques,
  addRetroLoungeBanquette,
  addSmokedGlassPartition,
  createRetroMaterials,
  HologramButterflySystem,
} from '../engine/roomDetails';

const POOL_VERT = `
  uniform float uTime;
  uniform float uRipple;
  uniform float uBlood;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // Elliptical distance hugging supine Lotty lying along X axis
    float dBody = max(0.0, length(vec2(wp.x * 0.68, wp.z * 1.45)) - 0.26);
    float speed = mix(3.8, 2.2, uBlood);
    float amp = mix(0.015, 0.0085, uBlood) * (0.42 + 0.58 * uRipple);
    float w1 = sin(dBody * 11.5 - uTime * speed) * exp(-dBody * 0.72);
    float w2 = sin(wp.x * 3.8 + uTime * 1.6) * cos(wp.z * 3.4 - uTime * 1.3) * 0.34;
    wp.y += (w1 + w2) * amp;

    float dw1 = cos(dBody * 11.5 - uTime * speed) * 11.5 * exp(-dBody * 0.72) * amp * 0.58;
    vec2 eGrad = length(vec2(wp.x * 0.68, wp.z * 1.45)) > 0.001
      ? normalize(vec2(wp.x * 0.68 * 0.68, wp.z * 1.45 * 1.45))
      : vec2(0.0);
    float nx = -eGrad.x * dw1 - cos(wp.x * 3.8 + uTime * 1.6) * cos(wp.z * 3.4 - uTime * 1.3) * 3.8 * 0.24 * amp;
    float nz = -eGrad.y * dw1 + sin(wp.x * 3.8 + uTime * 1.6) * sin(wp.z * 3.4 - uTime * 1.3) * 3.4 * 0.24 * amp;
    vNormal = normalize(vec3(nx, 1.0, nz));
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const POOL_FRAG = `
  uniform float uTime;
  uniform float uRipple;
  uniform float uBlood;
  uniform vec3 uCamPos;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(uCamPos - vWorldPos);
    float ndv = max(0.0, dot(n, v));
    float fres = pow(1.0 - ndv, 3.2);

    float d = length(vWorldPos.xz);
    float dBody = max(0.0, length(vec2(vWorldPos.x * 0.68, vWorldPos.z * 1.45)) - 0.26);
    float ring = sin(dBody * 12.0 - uTime * 3.1) * 0.5 + 0.5;
    float waveCaustic = exp(-dBody * 0.85) * pow(ring, 5.0) * (0.36 + 0.54 * uRipple);

    float swirl = vnoise(vWorldPos.xz * 3.4 + vec2(sin(uTime * 0.65) * 0.35, cos(uTime * 0.55) * 0.35));
    float swirl2 = vnoise(vWorldPos.xz * 7.8 - vec2(uTime * 0.22, -uTime * 0.18));
    float rNorm = clamp(d / 1.72, 0.0, 1.0);
    float frontPos = uBlood * 1.24;
    float localBlood = uBlood <= 0.001
      ? 0.0
      : uBlood >= 0.999
        ? 1.0
        : smoothstep(frontPos, frontPos - 0.16, rNorm + (swirl - 0.5) * 0.14);

    vec3 refl = reflect(-v, n);
    vec3 lightDir = normalize(vec3(0.0, 1.0, 0.08));
    vec3 halfVec = normalize(lightDir + v);
    float specPower = mix(96.0, 180.0, localBlood);
    float spotSpec = pow(max(0.0, dot(n, halfVec)), specPower);
    float skylightBand = smoothstep(0.45, 0.96, refl.y) * exp(-length(refl.xz) * 2.6);

    vec3 candleSpec = vec3(0.0);
    vec2 candles[4];
    candles[0] = vec2(-1.55, -0.95);
    candles[1] = vec2( 1.55, -0.95);
    candles[2] = vec2(-1.55,  0.95);
    candles[3] = vec2( 1.55,  0.95);
    for (int i = 0; i < 4; i++) {
      vec3 cPos = vec3(candles[i].x, 0.51, candles[i].y);
      vec3 cDir = normalize(cPos - vWorldPos);
      vec3 ch = normalize(cDir + v);
      float distC = length(cPos - vWorldPos);
      candleSpec += vec3(1.0, 0.58, 0.28) * pow(max(0.0, dot(n, ch)), 96.0) / (0.85 + distC * distC * 0.6);
    }

    // 1) CLEAR SANCTUARY WATER (elliptical ripples + bright body meniscus + clear underwater shimmer)
    vec3 waterDeep = vec3(0.03, 0.09, 0.18);
    vec3 waterRefl = vec3(0.58, 0.45, 0.84);
    vec3 waterCol = mix(waterDeep, waterRefl, clamp(fres * 0.72 + skylightBand * 0.34, 0.0, 0.88));
    waterCol += vec3(0.58, 0.78, 1.0) * waveCaustic * 0.48;
    waterCol += vec3(0.92, 0.94, 1.0) * spotSpec * 0.72;
    waterCol += candleSpec * 0.48;
    float meniscusWater = exp(-pow(dBody * 14.0, 2.0)) * 0.42;
    waterCol += vec3(0.75, 0.88, 1.0) * meniscusWater;
    float waterAlpha = clamp(0.42 + fres * 0.42 + waveCaustic * 0.16, 0.38, 0.88);

    // 2) THICK DARK GLOSSY VISCOUS BLOOD (deep oxblood pool, crisp wet specular glints, ZERO red stripes)
    float bodyShade = 1.0 - smoothstep(0.18, 0.85, d);
    float spotPool = exp(-dot(vWorldPos.xz, vWorldPos.xz) * 0.44);
    float clotVar = mix(0.68, 1.24, swirl * 0.60 + swirl2 * 0.40);
    vec3 bloodDark = vec3(0.010, 0.0004, 0.0012);
    vec3 bloodLit = vec3(0.095, 0.0025, 0.0042) * clotVar;
    vec3 bloodCol = mix(bloodDark, bloodLit, clamp(0.12 + spotPool * 0.65, 0.0, 1.0));
    bloodCol *= mix(1.0, 0.38, bodyShade);
    float grazing = pow(1.0 - ndv, 4.2);
    bloodCol = mix(bloodCol, vec3(0.065, 0.005, 0.014), grazing * 0.32 + skylightBand * 0.18);
    bloodCol += vec3(0.92, 0.72, 0.68) * spotSpec * 0.46;
    bloodCol += candleSpec * vec3(0.92, 0.28, 0.14) * 0.24;
    bloodCol += vec3(0.09, 0.002, 0.003) * waveCaustic * 0.08;
    float meniscusBlood = exp(-pow(dBody * 18.0, 2.0)) * 0.10;
    bloodCol += vec3(0.12, 0.004, 0.006) * meniscusBlood;
    float bloodAlpha = clamp(0.97 + grazing * 0.025, 0.965, 0.996);

    float frontEdge = exp(-pow((rNorm + (swirl - 0.5) * 0.14 - frontPos + 0.08) * 14.0, 2.0)) * step(0.002, uBlood) * step(uBlood, 0.998);
    vec3 finalCol = mix(waterCol, bloodCol, localBlood) + vec3(0.16, 0.005, 0.007) * frontEdge * 0.18;
    float finalAlpha = mix(waterAlpha, bloodAlpha, localBlood);
    gl_FragColor = vec4(finalCol, finalAlpha);
  }
`;

// Slow, gradual camera dip-into-blood windows (after blood turn at t=52s)
const BLOOD_DIP_WINDOWS: readonly [number, number][] = [
  [56.5, 64.5],
  [84.0, 92.0],
  [134.0, 142.0],
  [193.5, 201.5],
];

export class BaptismSimulation implements RoomSimulation {
  public readonly id = 13;

  private camera!: THREE.PerspectiveCamera;
  private man!: ManActor;
  private bloodYUniform = { value: 0.16 };
  private bloodMixUniform = { value: 0.0 };
  private supineOuter = new THREE.Group();
  private supineWrapper = new THREE.Group();
  private poolMat!: THREE.ShaderMaterial;
  private poolMesh!: THREE.Mesh;
  private skylight!: THREE.SpotLight;
  private bloodBounce!: THREE.PointLight;
  private candleFlames: { mesh: THREE.Mesh; light: THREE.PointLight; phase: number }[] = [];
  private butterflies!: HologramButterflySystem;
  private crane!: RoboticCrane;
  private _camPos = new THREE.Vector3();
  private _camLook = new THREE.Vector3();
  private _dipPos = new THREE.Vector3();
  private _dipLook = new THREE.Vector3();
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  private applyBloodSplatModifier(): void {
    this.man.setColorModifier({
      uniforms: {
        uBloodY: this.bloodYUniform,
        uBloodMix: this.bloodMixUniform,
      },
      glsl: `
        void modifySplatColor(vec3 center, vec3 modelCenter, vec3 restCenter, uint splatIndex, inout vec4 color) {
          float diff = center.y - uBloodY;
          float below = 1.0 - smoothstep(-0.025, 0.04, diff);
          // Wet darkening & glossy waterline meniscus (subtle dark crimson, zero neon red stripe)
          vec3 wetWater = color.rgb * vec3(0.32, 0.38, 0.54);
          vec3 crimson = color.rgb * vec3(0.32, 0.03, 0.04) + vec3(0.075, 0.002, 0.004);
          vec3 submergedCol = mix(wetWater, crimson, clamp(uBloodMix, 0.0, 1.0));
          color.rgb = mix(color.rgb, submergedCol, clamp(below * 0.86, 0.0, 0.90));
          float lineGlow = exp(-pow(diff * 54.0, 2.0));
          color.rgb += mix(vec3(0.28, 0.44, 0.68), vec3(0.14, 0.008, 0.012), uBloodMix) * lineGlow * 0.65;
        }
      `,
    });
  }

  init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.camera = camera;
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();

    scene.background = new THREE.Color(0x090818);
    scene.fog = new THREE.FogExp2(0x090818, 0.042);

    const concrete = createDampConcreteTextures(this.maxAniso, 4, 4);
    const shadowTex = createContactShadowTexture();
    const retroKit = createRetroMaterials(this.maxAniso);
    this.disposables.push(concrete.map, concrete.roughnessMap, concrete.bumpMap, shadowTex, retroKit);

    const hemi = new THREE.HemisphereLight(0xb288ff, 0x161026, 0.72);
    scene.add(hemi);

    this.skylight = new THREE.SpotLight(0xffdbf2, 4.6, 15, Math.PI * 0.28, 0.52, 1.3);
    this.skylight.position.set(0, 5.4, 0.4);
    this.skylight.target.position.set(0, 0.12, 0);
    this.skylight.castShadow = true;
    this.skylight.shadow.mapSize.set(1024, 1024);
    this.skylight.shadow.bias = -0.0005;
    scene.add(this.skylight);
    scene.add(this.skylight.target);

    const masonry = getSharedMasonryStoneTextures(this.maxAniso);
    const grimeTex = getSharedCornerGrimeTexture();
    const glowTex = getSharedSoftGlowTexture();

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x181c36,
      map: masonry.map,
      roughnessMap: masonry.roughnessMap,
      bumpMap: masonry.bumpMap,
      bumpScale: 0.02,
      roughness: 0.78,
    });

    // Wet black tile & iridescent reflective floor surround
    const floorGeo = new THREE.PlaneGeometry(16, 16);
    const floor = new THREE.Mesh(floorGeo, retroKit.wetBlackTileMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallGeo = new THREE.PlaneGeometry(16, 7);
    const backWall = new THREE.Mesh(wallGeo, stoneMat);
    backWall.position.set(0, 3.5, -4.8);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(16, 7);
    for (const sx of [-1, 1]) {
      const sideWall = new THREE.Mesh(sideWallGeo, stoneMat);
      sideWall.position.set(sx * 6.2, 3.5, 0.2);
      sideWall.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
      sideWall.receiveShadow = true;
      scene.add(sideWall);
    }

    const ceilingGeo = new THREE.PlaneGeometry(14, 14);
    const ceiling = new THREE.Mesh(ceilingGeo, stoneMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 6.2, 0.2);
    scene.add(ceiling);

    // Pink frosted skylight oculus + brushed gold trim
    const skyFrameGeo = new THREE.BoxGeometry(3.2, 0.28, 2.15);
    const skyGlassGeo = new THREE.PlaneGeometry(2.75, 1.75);
    const skyGlassMat = new THREE.MeshBasicMaterial({ color: 0xffa6df });
    const skyFrame = new THREE.Mesh(skyFrameGeo, retroKit.brushedGoldMat);
    skyFrame.position.set(0, 6.08, 0.35);
    scene.add(skyFrame);
    const skyGlass = new THREE.Mesh(skyGlassGeo, skyGlassMat);
    skyGlass.rotation.x = Math.PI / 2;
    skyGlass.position.set(0, 5.93, 0.35);
    scene.add(skyGlass);

    // Deep purple velvet perimeter drapes & pilasters
    const pilasterGeo = new THREE.BoxGeometry(0.45, 6.2, 0.36);
    for (const px of [-4.2, -1.9, 1.9, 4.2]) {
      const pil = new THREE.Mesh(pilasterGeo, stoneMat);
      pil.position.set(px, 3.1, -4.64);
      pil.castShadow = true;
      pil.receiveShadow = true;
      scene.add(pil);
      addLedStrip(scene, 0.022, 5.2, 0.024, px, 3.1, -4.44, Math.abs(px) > 3 ? 0xff3ea5 : 0xa64dff);
    }

    // Japanese retrofuturist sanctuary props: smoked glass partitions, pink lightboxes, velvet/corduroy pews, chrome jewelry cables, plaques, butterflies
    addFrostedPinkPanel(scene, retroKit, -3.05, 2.8, -4.68, 0, 1.4, 2.8);
    addFrostedPinkPanel(scene, retroKit, 3.05, 2.8, -4.68, 0, 1.4, 2.8);
    addSmokedGlassPartition(scene, retroKit, -3.4, 1.4, -2.1, Math.PI / 6, 2.2, 2.5);
    addSmokedGlassPartition(scene, retroKit, 3.4, 1.4, -2.1, -Math.PI / 6, 2.2, 2.5);
    addRetroLoungeBanquette(scene, retroKit, -4.3, 0, -0.4, Math.PI / 2, 'velvet');
    addRetroLoungeBanquette(scene, retroKit, 4.3, 0, -0.4, -Math.PI / 2, 'corduroy');
    addRealAlbumPlaques(scene, [
      { x: 0, y: 2.9, z: -4.74, ry: 0, size: 0.9 },
      { x: -6.12, y: 2.8, z: -1.8, ry: Math.PI / 2, size: 0.82 },
      { x: 6.12, y: 2.8, z: -1.8, ry: -Math.PI / 2, size: 0.82 },
    ], assets, retroKit);
    addChromeJewelryCables(
      scene,
      [
        new THREE.Vector3(-4.2, 5.4, -4.4),
        new THREE.Vector3(-2.6, 4.3, -2.4),
        new THREE.Vector3(-1.55, 0.45, -0.95),
      ],
      0.018,
      retroKit.chromeMat,
      retroKit.brushedGoldMat,
    );
    addChromeJewelryCables(
      scene,
      [
        new THREE.Vector3(4.2, 5.4, -4.4),
        new THREE.Vector3(2.6, 4.3, -2.4),
        new THREE.Vector3(1.55, 0.45, -0.95),
      ],
      0.018,
      retroKit.chromeMat,
      retroKit.brushedGoldMat,
    );
    this.butterflies = addHologramButterflies(scene, 14, [0, 2.0, -0.2], [3.6, 1.2, 2.8], 1313);

    const grimeMat = new THREE.MeshBasicMaterial({
      map: grimeTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const grimeBackGeo = new THREE.PlaneGeometry(12.6, 0.85);
    const grimeBack = new THREE.Mesh(grimeBackGeo, grimeMat);
    grimeBack.rotation.x = -Math.PI / 2;
    grimeBack.position.set(0, 0.008, -4.38);
    scene.add(grimeBack);

    // Submerged basin floor (visible under clear water, disappears under blood)
    const basinGeo = new THREE.PlaneGeometry(2.94, 1.78);
    const basinMat = new THREE.MeshStandardMaterial({
      color: 0x1a263a,
      map: masonry.map,
      bumpMap: masonry.bumpMap,
      bumpScale: 0.014,
      roughness: 0.36,
      metalness: 0.08,
    });
    const basin = new THREE.Mesh(basinGeo, basinMat);
    basin.rotation.x = -Math.PI / 2;
    basin.position.set(0, 0.018, 0);
    basin.receiveShadow = true;
    scene.add(basin);

    const wetCopingMat = retroKit.brushedGoldMat;

    // Pool curbs & brushed gold coping rim
    const curbLongGeo = new THREE.BoxGeometry(3.2, 0.24, 0.22);
    const curbShortGeo = new THREE.BoxGeometry(0.22, 0.24, 2.0);
    const capLongGeo = new THREE.BoxGeometry(3.26, 0.035, 0.26);
    const capShortGeo = new THREE.BoxGeometry(0.26, 0.035, 2.04);
    [-0.95, 0.95].forEach((cz) => {
      const c = new THREE.Mesh(curbLongGeo, retroKit.wetBlackTileMat);
      c.position.set(0, 0.12, cz);
      c.castShadow = true;
      c.receiveShadow = true;
      scene.add(c);
      const cap = new THREE.Mesh(capLongGeo, wetCopingMat);
      cap.position.set(0, 0.245, cz);
      cap.receiveShadow = true;
      scene.add(cap);
    });
    [-1.55, 1.55].forEach((cx) => {
      const c = new THREE.Mesh(curbShortGeo, retroKit.wetBlackTileMat);
      c.position.set(cx, 0.12, 0);
      c.castShadow = true;
      scene.add(c);
      const cap = new THREE.Mesh(capShortGeo, wetCopingMat);
      cap.position.set(cx, 0.245, 0);
      cap.receiveShadow = true;
      scene.add(cap);
    });
    addBaseboardBox(scene, 12.6, 0.16, 0.08, 0, 0.08, -4.76, 0, 0x1a1632, this.disposables);
    for (const sx of [-1, 1]) {
      addBaseboardBox(scene, 0.08, 0.16, 16, sx * 6.16, 0.08, 0.2, 0, 0x1a1632, this.disposables);
      addAirVent(scene, sx * 6.17, 0.48, -1.5, -sx * Math.PI / 2, 1.15);
    }

    const splashMat = new THREE.MeshPhysicalMaterial({
      color: 0x1c142e,
      roughness: 0.08,
      metalness: 0.12,
      transparent: true,
      opacity: 0.36,
      clearcoat: 1.0,
      alphaMap: glowTex,
      depthWrite: false,
    });
    const splashGeo = new THREE.PlaneGeometry(3.8, 2.55);
    const splash = new THREE.Mesh(splashGeo, splashMat);
    splash.rotation.x = -Math.PI / 2;
    splash.position.set(0, 0.005, 0.15);
    scene.add(splash);
    this.disposables.push(splashMat, splashGeo);

    // Animated clear water -> sudden crimson blood surface inside pool
    const poolGeo = new THREE.PlaneGeometry(2.9, 1.75, 56, 36);
    poolGeo.rotateX(-Math.PI / 2);
    this.poolMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRipple: { value: 0.6 },
        uBlood: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
      },
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.poolMesh = new THREE.Mesh(poolGeo, this.poolMat);
    this.poolMesh.position.set(0, 0.16, 0);
    scene.add(this.poolMesh);

    this.bloodBounce = new THREE.PointLight(0xb80814, 0, 5.2, 1.6);
    this.bloodBounce.position.set(0, 0.42, 0);
    scene.add(this.bloodBounce);

    // Corner sanctuary candles
    const candleGeo = new THREE.CylinderGeometry(0.025, 0.028, 0.24, 8);
    const flameGeo = new THREE.ConeGeometry(0.014, 0.055, 6);
    const waxMat = new THREE.MeshStandardMaterial({ color: 0xe6d8f0, roughness: 0.65 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd28c });
    const candleGlowGeo = new THREE.PlaneGeometry(0.95, 0.95);
    const candleGlowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0xffa65c,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const candleShGeo = new THREE.PlaneGeometry(0.16, 0.16);
    const candleShMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    [
      [-1.55, -0.95],
      [1.55, -0.95],
      [-1.55, 0.95],
      [1.55, 0.95],
    ].forEach(([cx, cz], idx) => {
      const c = new THREE.Mesh(candleGeo, waxMat);
      c.position.set(cx, 0.36, cz);
      scene.add(c);
      const cSh = new THREE.Mesh(candleShGeo, candleShMat);
      cSh.rotation.x = -Math.PI / 2;
      cSh.position.set(cx, 0.262, cz);
      scene.add(cSh);
      const cGlow = new THREE.Mesh(candleGlowGeo, candleGlowMat);
      cGlow.rotation.x = -Math.PI / 2;
      cGlow.position.set(cx * 1.12, 0.008, cz * 1.12);
      scene.add(cGlow);
      const fl = new THREE.Mesh(flameGeo, flameMat);
      fl.position.set(cx, 0.51, cz);
      scene.add(fl);
      const pt = new THREE.PointLight(0xffb878, 0.62, 3.6, 2);
      pt.position.set(cx, 0.54, cz);
      scene.add(pt);
      this.candleFlames.push({ mesh: fl, light: pt, phase: idx * 1.6 });
    });

    // Floating supine hero in possessed arch pose (opisthotonus)
    this.supineWrapper.rotation.x = -Math.PI / 2;
    this.man = new ManActor(assets, this.maxAniso);
    this.man.root.position.set(0, -CENTERED_SUPINE_HALF_LEN, 0);
    this.supineWrapper.add(this.man.root);
    this.supineOuter.rotation.set(0, Math.PI / 2, 0);
    this.supineOuter.position.set(0, 0.12, 0);
    this.supineOuter.add(this.supineWrapper);
    scene.add(this.supineOuter);
    this.applyBloodSplatModifier();

    // Continuous top-down robotic crane over the basin (gradual arcs + smooth inversions)
    this.crane = new RoboticCrane(
      [0, 0.4, 5.4],
      [
        { t: 0, pos: [-1.4, 3.85, 1.9], look: [0, 0.22, 0], mm: 27, rollDeg: 0 },
        { t: 18, pos: [0.15, 4.45, 0.65], look: [0, 0.22, 0], mm: 28, rollDeg: 14 },
        { t: 36, pos: [1.55, 4.05, 1.35], look: [0, 0.22, 0], mm: 29, rollDeg: 28 },
        { t: 52, pos: [0.0, 4.55, 0.42], look: [0, 0.23, 0], mm: 27, rollDeg: 0 },
        { t: 74, pos: [0.12, 4.6, 0.45], look: [0, 0.24, 0], mm: 27, rollDeg: 180 },
        { t: 98, pos: [-1.35, 4.1, 1.05], look: [0, 0.24, 0], mm: 28, rollDeg: 90 },
        { t: 122, pos: [1.25, 4.3, 0.85], look: [0, 0.24, 0], mm: 29, rollDeg: 0 },
        { t: 150, pos: [-0.22, 4.5, 0.48], look: [0, 0.24, 0], mm: 28, rollDeg: -90 },
        { t: 178, pos: [1.15, 3.95, 1.25], look: [0, 0.24, 0], mm: 29, rollDeg: -180 },
        { t: 204, pos: [0.0, 4.5, 0.52], look: [0, 0.23, 0], mm: 27, rollDeg: 0 },
        { t: 228, pos: [-1.1, 4.2, 1.8], look: [0, 0.22, 0], mm: 25, rollDeg: 0 },
      ],
      { limits: { minReach: 2.2, maxReach: 9.2, maxLiftDeg: 86, maxSwingDeg: 115 } },
    );

    this.disposables.push(
      stoneMat,
      skyGlassMat,
      grimeMat,
      basinMat,
      candleGlowMat,
      candleShMat,
      this.poolMat,
      waxMat,
      flameMat,
      floorGeo,
      wallGeo,
      sideWallGeo,
      ceilingGeo,
      skyFrameGeo,
      skyGlassGeo,
      pilasterGeo,
      grimeBackGeo,
      basinGeo,
      curbLongGeo,
      curbShortGeo,
      capLongGeo,
      capShortGeo,
      poolGeo,
      candleGeo,
      flameGeo,
      candleGlowGeo,
      candleShGeo,
    );

    camera.position.set(0, 4.2, 0.9);
    applyCraneCameraOrientation(camera, new THREE.Vector3(0, 0.15, 0), 0);
  }

  onAssetsChanged(): void {
    this.man.rebuildVisual(this.maxAniso);
    this.applyBloodSplatModifier();
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // Sudden crimson blood turn at 51.4..52.0s!
    const bloodTurn = smoothstep(51.4, 52.0, t);
    this.bloodMixUniform.value = bloodTurn;
    this.bloodYUniform.value = 0.16;

    // Calm suspended possessed hover — always visible, slow and weightless, zero head banging
    const slowHover = song.isSilence ? 0 : Math.sin(t * 0.34) * 0.018;
    const archSurge = song.climaxFactor * 0.025 + song.surgeFactor * 0.015;
    this.supineOuter.position.set(0, 0.22 + slowHover + archSurge, 0);

    const wakeEyes = smoothstep(51.5, 54.0, t);
    const archDeg = 26 + bloodTurn * 5 + song.climaxFactor * 3;
    this.man.setPose(
      {
        supineAmount: 0,
        spineArchDeg: archDeg,
        headPitchDeg: -15,
        eyeClosed: 1 - wakeEyes * 0.85,
        breath: song.isSilence ? 0 : 0.2 + Math.sin(t * 0.45) * 0.08,
        clipKind: 'none',
      },
      song.isSilence ? 0 : dt,
    );

    this.poolMat.uniforms.uTime.value = t;
    this.poolMat.uniforms.uRipple.value = song.isSilence
      ? 0.25
      : clamp01((0.35 + song.intensity * 0.5) * (1 - song.valleyFactor * 0.72));
    this.poolMat.uniforms.uBlood.value = bloodTurn;
    this.poolMat.uniforms.uCamPos.value.copy(this.camera.position);
    this.bloodBounce.intensity = bloodTurn * (1.25 + song.beatPulse * 0.25);

    for (let i = 0; i < this.candleFlames.length; i++) {
      const cf = this.candleFlames[i];
      cf.mesh.rotation.z = song.isSilence ? 0 : Math.sin(t * 4.5 + cf.phase) * 0.06;
      cf.light.intensity = 0.55 + (song.isSilence ? 0 : Math.sin(t * 4.0 + cf.phase) * 0.07);
    }
    this.butterflies.update(t, song.beatPulse);

    // Continuous top-down robotic crane + slow dip down into the blood and slow emergence with sparse lens drips
    const state = this.crane.evaluate(t, this._camPos, this._camLook);
    let mm = state.mm;
    let rollDeg = state.rollDeg;
    if (cameraMode === 'one-take') {
      this._camPos.y = Math.max(this._camPos.y, 3.85);
    }

    let dipBlend = 0;
    let bloodDrip = 0;
    for (const [w0, w1] of BLOOD_DIP_WINDOWS) {
      const enter = smoothstep(w0, w0 + 2.7, t);
      const exit = 1 - smoothstep(w1 - 2.9, w1, t);
      dipBlend = Math.max(dipBlend, enter * exit);
      if (t >= w0 + 1.4 && t <= w1 + 7.5) {
        const dripGrow = smoothstep(w0 + 1.4, w0 + 3.4, t);
        const afterExit = t < w1 - 0.5 ? 1.0 : 1 - smoothstep(w1 - 0.5, w1 + 7.5, t);
        bloodDrip = Math.max(bloodDrip, dripGrow * afterExit * 0.78);
      }
    }

    if (dipBlend > 0.001) {
      // Slowly skim down toward the crimson meniscus with Lotty clearly framed above the dark viscous pool
      this._dipPos.set(Math.sin(t * 0.22) * 0.42, 0.34, 0.98);
      this._dipLook.set(-0.14, 0.26, 0.0);
      this._camPos.lerp(this._dipPos, dipBlend);
      this._camLook.lerp(this._dipLook, dipBlend);
      mm = THREE.MathUtils.lerp(mm, 31, dipBlend);
      rollDeg = THREE.MathUtils.lerp(rollDeg, 0, dipBlend);
    }

    this.camera.position.copy(this._camPos);
    applyCraneCameraOrientation(this.camera, this._camLook, rollDeg);
    const fov = focalMmToFovDeg(mm);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    return {
      cameraOverride: true,
      focusDistance: this.camera.position.distanceTo(this.supineOuter.position),
      aperture: 0.12,
      exposure: 1.08,
      bloodDrip,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.candleFlames = [];
  }
}

