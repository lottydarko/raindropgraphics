import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import {
  createContactShadowTexture,
  getSharedCornerGrimeTexture,
} from '../engine/proceduralTextures';
import {
  addAirVent,
  addBaseboardBox,
  addChromeJewelryCables,
  addElectricalOutlet,
  addFrostedPinkPanel,
  addHologramButterflies,
  addIndustrialPumpTower,
  addLedStrip,
  addRealAlbumPlaques,
  addRetroLoungeBanquette,
  addServerTelemetryRack,
  addSmokedGlassPartition,
  addWallTelemetryScreen,
  createRetroMaterials,
  HologramButterflySystem,
} from '../engine/roomDetails';

const WATER_VERT = `
  uniform float uTime;
  uniform float uRippleAmp;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float d = length(wp.xz);
    float wave1 = sin(d * 18.0 - uTime * 4.2) * exp(-d * 0.42);
    float wave2 = sin(wp.x * 5.2 + uTime * 1.9) * cos(wp.z * 4.8 - uTime * 1.5);
    float disp = (wave1 * 0.022 + wave2 * 0.008) * uRippleAmp;
    wp.y += disp;

    float dWave = cos(d * 18.0 - uTime * 4.2) * 18.0 * exp(-d * 0.42) * 0.022 * uRippleAmp;
    vec2 dir = d > 0.001 ? wp.xz / d : vec2(0.0);
    vec3 n = normalize(vec3(-dir.x * dWave - cos(wp.x * 5.2 + uTime * 1.9) * 0.032 * uRippleAmp,
                            1.0,
                            -dir.y * dWave + sin(wp.z * 4.8 - uTime * 1.5) * 0.032 * uRippleAmp));
    vNormal = n;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAG = `
  uniform vec3 uCamPos;
  uniform float uTime;
  uniform float uRippleAmp;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  vec3 ledLineGlow(float dist, vec3 baseCol) {
    float core = exp(-dist * dist * 520.0);
    float halo = exp(-dist * dist * 32.0) * 0.34;
    return baseCol * (core * 1.65 + halo);
  }

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(uCamPos - vWorldPos);
    float fresnel = pow(1.0 - max(0.0, dot(n, v)), 2.6);

    vec3 refl = reflect(-v, n);
    float sky = smoothstep(-0.08, 0.82, refl.y);
    float d = length(vWorldPos.xz);
    float bodyShadow = 1.0 - smoothstep(0.12, 0.72, d);

    // Deep indigo/violet water reflecting retrofuturist LED grid
    vec3 deepCol = vec3(0.024, 0.022, 0.075);
    vec3 skyCol = vec3(0.24, 0.16, 0.44) * (0.45 + 0.55 * sky);
    vec3 col = mix(deepCol, skyCol, clamp(0.12 + 0.68 * fresnel, 0.0, 0.85));
    col *= mix(1.0, 0.48, bodyShadow * (1.0 - fresnel));

    // Glowing retrofuturist LED grid reflections on back wall, side walls & skylight
    vec3 ledRefl = vec3(0.0);

    // Back wall (z = -3.42)
    if (refl.z < -0.02) {
      float tb = (-3.42 - vWorldPos.z) / refl.z;
      if (tb > 0.0 && tb < 28.0) {
        vec3 hb = vWorldPos + refl * tb;
        if (hb.y > vWorldPos.y - 0.1 && hb.y < 5.7 && abs(hb.x) < 4.0) {
          ledRefl += ledLineGlow(abs(hb.x + 2.4), vec3(1.0, 0.24, 0.74));
          ledRefl += ledLineGlow(abs(hb.x + 1.2), vec3(0.68, 0.34, 1.0));
          ledRefl += ledLineGlow(abs(hb.x - 0.0), vec3(1.0, 0.78, 0.28));
          ledRefl += ledLineGlow(abs(hb.x - 1.2), vec3(0.68, 0.34, 1.0));
          ledRefl += ledLineGlow(abs(hb.x - 2.4), vec3(1.0, 0.24, 0.74));
          ledRefl += ledLineGlow(abs(hb.y - 2.16), vec3(0.32, 0.84, 1.0));
          ledRefl += ledLineGlow(abs(hb.y - 4.35), vec3(1.0, 0.78, 0.28));
        }
      }
    }

    // Side walls (x = +/-3.72)
    if (abs(refl.x) > 0.02) {
      float sx = refl.x > 0.0 ? 3.72 : -3.72;
      float ts = (sx - vWorldPos.x) / refl.x;
      if (ts > 0.0 && ts < 28.0) {
        vec3 hs = vWorldPos + refl * ts;
        if (hs.y > vWorldPos.y - 0.1 && hs.y < 5.7 && hs.z > -3.6 && hs.z < 5.2) {
          ledRefl += ledLineGlow(abs(hs.z + 2.2), vec3(1.0, 0.24, 0.74));
          ledRefl += ledLineGlow(abs(hs.z + 0.4), vec3(0.68, 0.34, 1.0));
          ledRefl += ledLineGlow(abs(hs.z - 1.4), vec3(0.32, 0.84, 1.0));
          ledRefl += ledLineGlow(abs(hs.y - 2.16), vec3(1.0, 0.78, 0.28));
        }
      }
    }

    // Skylight frame LED strips overhead (y = 5.56)
    if (refl.y > 0.08) {
      float tc = (5.56 - vWorldPos.y) / refl.y;
      if (tc > 0.0 && tc < 32.0) {
        vec3 hc = vWorldPos + refl * tc;
        if (abs(hc.x) < 2.8 && hc.z > -2.4 && hc.z < 2.6) {
          ledRefl += ledLineGlow(abs(abs(hc.x) - 2.58), vec3(1.0, 0.26, 0.74)) * 0.85;
          ledRefl += ledLineGlow(abs(hc.z + 1.98), vec3(0.68, 0.34, 1.0)) * 0.78;
        }
      }
    }

    col += ledRefl * (0.48 + 0.9 * fresnel);

    // Crisp animated concentric ripples & meniscus collar around his submerged torso/legs
    float ringWave = pow(max(0.0, sin(d * 18.0 - uTime * 4.2) * 0.5 + 0.5), 4.0) * exp(-d * 0.55);
    col += vec3(0.95, 0.55, 0.92) * ringWave * (0.28 + 0.24 * uRippleAmp);
    float meniscus = exp(-pow((d - 0.22) * 14.0, 2.0)) * 0.58;
    col += vec3(1.0, 0.72, 0.94) * meniscus;

    // Keep alpha semi-translucent around center so his real underwater reflection reads clearly!
    float centerWindow = smoothstep(0.18, 1.45, length(vWorldPos.xz));
    float alpha = clamp(mix(0.46, 0.74, centerWindow) + fresnel * 0.22, 0.42, 0.92);
    gl_FragColor = vec4(col, alpha);
  }
`;

export class FloodSimulation implements RoomSimulation {
  public readonly id = 9;

  private camera!: THREE.PerspectiveCamera;
  private man!: ManActor;
  private reflectionMan!: ManActor;
  private waterLevelUniform = { value: 0.42 };
  private waterTimeUniform = { value: 0 };
  private waterMesh!: THREE.Mesh;
  private waterMat!: THREE.ShaderMaterial;
  private waterShadow!: THREE.Mesh;
  private lightSpot!: THREE.DirectionalLight;
  private dustMesh!: THREE.Points;
  private specksMesh!: THREE.InstancedMesh;
  private rainMesh!: THREE.InstancedMesh;
  private butterflies!: HologramButterflySystem;
  private rainDummy = new THREE.Object3D();
  private rainSeeds: { x: number; y: number; z: number; speed: number }[] = [];
  private speckDummy = new THREE.Object3D();
  private speckAngles: number[] = [];
  private speckRadii: number[] = [];
  private maxAniso = 1;
  private disposables: { dispose(): void }[] = [];

  private applyWaterModifiers(): void {
    this.man.setColorModifier({
      uniforms: {
        uWaterY: this.waterLevelUniform,
        uTime: this.waterTimeUniform,
      },
      glsl: `
        void modifySplatColor(vec3 center, vec3 modelCenter, vec3 restCenter, uint splatIndex, inout vec4 color) {
          float d = length(center.xz);
          float ripple = sin(d * 18.0 - uTime * 4.2) * exp(-d * 0.42) * 0.018;
          float wy = uWaterY + ripple;
          float diff = center.y - wy;
          if (diff < 0.0) {
            // Wet below waterline: darker, saturated indigo/violet tint
            color.rgb *= vec3(0.42, 0.44, 0.56);
          }
          // Sharp luminous waterline meniscus right where water cuts the body
          float lineGlow = exp(-pow(diff * 48.0, 2.0));
          color.rgb += vec3(0.28, 0.16, 0.34) * lineGlow;
        }
      `,
    });

    this.reflectionMan.setColorModifier({
      uniforms: {
        uWaterY: this.waterLevelUniform,
        uTime: this.waterTimeUniform,
      },
      glsl: `
        void modifySplatColor(vec3 center, vec3 modelCenter, vec3 restCenter, uint splatIndex, inout vec4 color) {
          if (center.y > uWaterY - 0.01) {
            color.a = 0.0;
          } else {
            float depthFade = smoothstep(uWaterY - 1.35, uWaterY - 0.04, center.y);
            color.rgb = mix(color.rgb * vec3(0.68, 0.62, 0.92), vec3(0.32, 0.2, 0.52), 0.25);
            color.a *= 0.42 * (0.28 + 0.72 * depthFade);
          }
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

    // Retrofuturist flooded pavilion: deep royal navy base, pink/purple/gold glow, iridescent floor
    scene.background = new THREE.Color(0x141736);
    scene.fog = new THREE.Fog(0x141736, 9.5, 24);

    const shadowTex = createContactShadowTexture();
    const retroKit = createRetroMaterials(this.maxAniso);
    this.disposables.push(shadowTex, retroKit);

    const hemi = new THREE.HemisphereLight(0xd99cff, 0x161a3b, 1.12);
    scene.add(hemi);

    this.lightSpot = new THREE.DirectionalLight(0xffe6f7, 1.55);
    this.lightSpot.position.set(1.4, 5.2, 3.6);
    this.lightSpot.castShadow = true;
    this.lightSpot.shadow.mapSize.set(1024, 1024);
    this.lightSpot.shadow.bias = -0.0005;
    scene.add(this.lightSpot);

    const fill = new THREE.DirectionalLight(0xa27bff, 0.85);
    fill.position.set(-2.6, 3.4, 2.2);
    scene.add(fill);

    const wallMat = retroKit.navyWallMat;
    const wetBandMat = retroKit.wetBlackTileMat;
    const trimMat = retroKit.brushedGoldMat;
    const steelMat = retroKit.chromeMat;

    const floorGeo = new THREE.PlaneGeometry(10, 10);
    const floor = new THREE.Mesh(floorGeo, retroKit.oilSlickFloorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallGeo = new THREE.PlaneGeometry(10, 5.8);
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(0, 2.9, -3.5);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sideWallGeo = new THREE.PlaneGeometry(10, 5.8);
    const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-3.8, 2.9, 1.0);
    leftWall.receiveShadow = true;
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(3.8, 2.9, 1.0);
    rightWall.receiveShadow = true;
    scene.add(rightWall);

    // Ceiling + frosted pink backlit skylight coffer
    const ceil = new THREE.Mesh(floorGeo, wallMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, 5.65, 0.5);
    scene.add(ceil);
    const skyPanelGeo = new THREE.PlaneGeometry(5.2, 4.4);
    const skyPanelMat = new THREE.MeshBasicMaterial({ color: 0xffa6de });
    const skyPanel = new THREE.Mesh(skyPanelGeo, skyPanelMat);
    skyPanel.rotation.x = Math.PI / 2;
    skyPanel.position.set(0, 5.62, 0.2);
    scene.add(skyPanel);
    addLedStrip(scene, 0.022, 0.022, 4.4, -2.58, 5.56, 0.2, 0xff3ca4, 0, 0, 0, false);
    addLedStrip(scene, 0.022, 0.022, 4.4, 2.58, 5.56, 0.2, 0xff3ca4, 0, 0, 0, false);
    addLedStrip(scene, 5.2, 0.022, 0.022, 0, 5.56, -1.98, 0xb254ff, 0, 0, 0, false);

    // Wet reflective lower-wall band + corner grime
    const wetBackGeo = new THREE.PlaneGeometry(8.2, 1.44);
    const wetBack = new THREE.Mesh(wetBackGeo, wetBandMat);
    wetBack.position.set(0, 0.72, -3.48);
    scene.add(wetBack);
    const wetSideGeo = new THREE.PlaneGeometry(9.6, 1.44);
    for (const sx of [-1, 1]) {
      const ws = new THREE.Mesh(wetSideGeo, wetBandMat);
      ws.rotation.y = -sx * Math.PI / 2;
      ws.position.set(sx * 3.78, 0.72, 1.0);
      scene.add(ws);
    }
    const grimeMat = new THREE.MeshBasicMaterial({
      map: getSharedCornerGrimeTexture(),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const grimeGeo = new THREE.PlaneGeometry(8.4, 0.65);
    const backGrime = new THREE.Mesh(grimeGeo, grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.003, -3.16);
    scene.add(backGrime);
    this.disposables.push(skyPanelGeo, skyPanelMat, wetBackGeo, wetSideGeo, grimeMat, grimeGeo);

    // Vertical brushed gold pilasters + glowing chromatic LED grid lines matching water reflections
    const pilGeo = new THREE.BoxGeometry(0.18, 5.6, 0.1);
    const backLedPalette = [
      { x: -2.4, col: 0xff3ea5 },
      { x: -1.2, col: 0xae56ff },
      { x: 0.0, col: 0xffcc48 },
      { x: 1.2, col: 0xae56ff },
      { x: 2.4, col: 0xff3ea5 },
    ];
    backLedPalette.forEach(({ x, col }) => {
      const p = new THREE.Mesh(pilGeo, trimMat);
      p.position.set(x, 2.8, -3.46);
      scene.add(p);
      addLedStrip(scene, 0.026, 5.2, 0.026, x, 2.85, -3.39, col);
    });
    addLedStrip(scene, 7.6, 0.026, 0.026, 0, 2.16, -3.39, 0x4be2ff);
    addLedStrip(scene, 7.6, 0.024, 0.024, 0, 4.35, -3.39, 0xffcc48);

    for (const sx of [-1, 1]) {
      const sideLeds = [
        { z: -2.2, col: 0xff3ea5 },
        { z: -0.4, col: 0xae56ff },
        { z: 1.4, col: 0x4be2ff },
      ];
      sideLeds.forEach(({ z, col }) => {
        const sp = new THREE.Mesh(pilGeo, trimMat);
        sp.rotation.y = Math.PI / 2;
        sp.position.set(sx * 3.76, 2.8, z);
        scene.add(sp);
        addLedStrip(scene, 0.026, 5.2, 0.026, sx * 3.69, 2.85, z, col, 0, -sx * Math.PI / 2);
      });
      addLedStrip(scene, 0.026, 0.026, 8.6, sx * 3.69, 2.16, 0.8, 0xffcc48, 0, 0, 0, false);
    }

    // Elevated maintenance catwalks, smoked glass partitions, brushed gold rails, lounge & frosted pink panels
    const backCatGeo = new THREE.BoxGeometry(7.5, 0.1, 0.72);
    const backCat = new THREE.Mesh(backCatGeo, steelMat);
    backCat.position.set(0, 2.12, -3.14);
    backCat.castShadow = true;
    backCat.receiveShadow = true;
    scene.add(backCat);
    const backRailGeo = new THREE.BoxGeometry(7.5, 0.04, 0.04);
    const backRail = new THREE.Mesh(backRailGeo, trimMat);
    backRail.position.set(0, 3.05, -2.8);
    scene.add(backRail);
    const railPostGeo = new THREE.BoxGeometry(0.04, 0.92, 0.04);
    for (let rx = -3.2; rx <= 3.21; rx += 1.28) {
      const post = new THREE.Mesh(railPostGeo, trimMat);
      post.position.set(rx, 2.6, -2.8);
      scene.add(post);
    }
    const sideCatGeo = new THREE.BoxGeometry(0.62, 0.09, 6.8);
    const sideRailGeo = new THREE.BoxGeometry(0.04, 0.04, 6.8);
    for (const sx of [-1, 1]) {
      const sc = new THREE.Mesh(sideCatGeo, steelMat);
      sc.position.set(sx * 3.46, 2.12, 0.6);
      sc.castShadow = true;
      scene.add(sc);
      const sr = new THREE.Mesh(sideRailGeo, trimMat);
      sr.position.set(sx * 3.17, 3.05, 0.6);
      scene.add(sr);
    }
    const grateGeo = new THREE.BoxGeometry(1.1, 0.06, 6.4);
    for (const gx of [-1.85, 1.85]) {
      const gr = new THREE.Mesh(grateGeo, steelMat);
      gr.position.set(gx, 0.03, 0.2);
      gr.receiveShadow = true;
      scene.add(gr);
    }
    this.disposables.push(backCatGeo, backRailGeo, railPostGeo, sideCatGeo, sideRailGeo, grateGeo);

    // Rich Japanese retrofuturist details: frosted pink panels, smoked glass, corduroy banquette, chrome cables, plaques & butterflies
    addFrostedPinkPanel(scene, retroKit, -1.8, 3.3, -3.44, 0, 1.0, 1.4);
    addFrostedPinkPanel(scene, retroKit, 1.8, 3.3, -3.44, 0, 1.0, 1.4);
    addSmokedGlassPartition(scene, retroKit, -2.4, 2.85, -2.78, 0, 1.8, 1.2);
    addSmokedGlassPartition(scene, retroKit, 2.4, 2.85, -2.78, 0, 1.8, 1.2);
    addRetroLoungeBanquette(scene, retroKit, -1.8, 2.17, -3.12, 0, 'corduroy');
    addRetroLoungeBanquette(scene, retroKit, 1.8, 2.17, -3.12, 0, 'velvet');
    addRealAlbumPlaques(scene, [
      { x: -3.72, y: 3.35, z: 0.45, ry: Math.PI / 2, size: 0.65 },
      { x: 3.72, y: 3.35, z: 0.45, ry: -Math.PI / 2, size: 0.65 },
    ], assets, retroKit);
    addChromeJewelryCables(
      scene,
      [
        new THREE.Vector3(-2.95, 1.72, -2.25),
        new THREE.Vector3(-2.6, 2.35, -2.75),
        new THREE.Vector3(-2.95, 3.1, -3.14),
      ],
      0.018,
      retroKit.chromeMat,
      retroKit.brushedGoldMat,
    );
    addChromeJewelryCables(
      scene,
      [
        new THREE.Vector3(2.95, 1.72, -2.25),
        new THREE.Vector3(2.6, 2.35, -2.75),
        new THREE.Vector3(2.95, 3.1, -3.14),
      ],
      0.018,
      retroKit.chromeMat,
      retroKit.brushedGoldMat,
    );
    this.butterflies = addHologramButterflies(scene, 14, [0, 2.1, -0.4], [3.1, 1.2, 2.6], 909);

    addServerTelemetryRack(scene, -2.95, 2.17, -3.14, 0, 0xff3ea5, 0xae56ff, 0.68, 1.85, 0.52);
    addServerTelemetryRack(scene, 2.95, 2.17, -3.14, 0, 0xae56ff, 0xffcc48, 0.68, 1.85, 0.52);
    addWallTelemetryScreen(scene, -0.62, 3.35, -3.42, 0, 0.94, 0.56, '#ff48b0', '#b462ff');
    addWallTelemetryScreen(scene, 0.62, 3.35, -3.42, 0, 0.94, 0.56, '#ffd24d', '#ff48b0');
    addWallTelemetryScreen(scene, -3.72, 3.3, -1.25, Math.PI / 2, 0.9, 0.54, '#ff48b0', '#48e6ff');
    addWallTelemetryScreen(scene, 3.72, 3.3, -1.25, -Math.PI / 2, 0.9, 0.54, '#b462ff', '#ffd24d');
    addIndustrialPumpTower(scene, -2.95, 0, -2.25, 0.35, 0xff3ea5);
    addIndustrialPumpTower(scene, 2.95, 0, -2.25, -0.35, 0xae56ff);
    addIndustrialPumpTower(scene, -2.98, 0, 1.85, 0.45, 0xffcc48);
    addIndustrialPumpTower(scene, 2.98, 0, 1.85, -0.45, 0xff3ea5);

    const baseGeo = new THREE.BoxGeometry(10, 0.16, 0.09);
    const base = new THREE.Mesh(baseGeo, trimMat);
    base.position.set(0, 0.08, -3.45);
    scene.add(base);
    for (const sx of [-1, 1]) {
      addBaseboardBox(scene, 0.06, 0.16, 10, sx * 3.77, 0.08, 1.0, 0, 0x26313e, this.disposables);
      addElectricalOutlet(scene, sx * 3.78, 2.48, -1.4, -sx * Math.PI / 2);
      addAirVent(scene, sx * 3.78, 3.85, -0.8, -sx * Math.PI / 2, 1.2);
    }
    addElectricalOutlet(scene, -1.8, 2.48, -3.48, 0);
    addAirVent(scene, 1.65, 3.9, -3.48, 0, 1.25);

    // Real ManActor standing calmly IN the rising water + mirrored submerged splat reflection beneath water
    this.man = new ManActor(assets, this.maxAniso);
    this.man.root.position.set(0, 0, 0);
    this.man.root.rotation.y = 0;
    scene.add(this.man.root);

    this.reflectionMan = new ManActor(assets, this.maxAniso, { usePerfTier: true, cloneMaterials: true });
    this.reflectionMan.root.position.set(0, 0.84, 0);
    this.reflectionMan.root.scale.set(1, -1, 1);
    scene.add(this.reflectionMan.root);
    this.applyWaterModifiers();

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
    const waterGeo = new THREE.PlaneGeometry(7.8, 8.6, 80, 80);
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
    this.waterMesh.position.set(0, 0.42, 0.8);
    this.waterMesh.renderOrder = 3;
    scene.add(this.waterMesh);

    const spGeo = new THREE.CircleGeometry(0.012, 8);
    spGeo.rotateX(-Math.PI / 2);
    const spMat = new THREE.MeshBasicMaterial({
      color: 0xffbfe8,
      transparent: true,
      opacity: 0.56,
    });
    this.specksMesh = new THREE.InstancedMesh(spGeo, spMat, 28);
    for (let i = 0; i < 28; i++) {
      this.speckAngles.push((i / 28) * Math.PI * 2);
      this.speckRadii.push(0.45 + ((i * 0.23) % 1.4));
    }
    scene.add(this.specksMesh);

    const dCount = 100;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 15.3) * 0.5) * 5.8;
      dPos[i * 3 + 1] = 0.55 + ((i * 0.41) % 2.8);
      dPos[i * 3 + 2] = -2.2 + ((i * 0.67) % 4.4);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xffd0ee,
      size: 0.018,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    const rainGeo = new THREE.CylinderGeometry(0.0025, 0.0025, 0.26, 4);
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xd9c2ff,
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

    camera.position.set(0, 1.38, 4.35);
    camera.lookAt(0, 1.0, 0);
  }

  onAssetsChanged(): void {
    this.man.rebuildVisual(this.maxAniso);
    this.reflectionMan.rebuildVisual(this.maxAniso);
    this.applyWaterModifiers();
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // Starts knee-deep (0.42m) so waterline ALWAYS cuts his body, rises to chest-deep (1.22m) by 1:18
    const riseEarly = smoothstep(4, 77.6, t) * 0.8;
    const surgeSwell = song.surgeFactor * 0.08;
    const beatSwell = song.isSilence ? 0 : song.beatPulse * 0.012 * (1 - song.valleyFactor * 0.9);
    const waterY = 0.42 + riseEarly + surgeSwell + beatSwell;
    this.waterMesh.position.y = waterY;
    this.waterLevelUniform.value = waterY;
    this.waterTimeUniform.value = t;
    this.reflectionMan.root.position.set(0, waterY * 2, 0);

    const rippleAmp = song.isSilence
      ? 0.25
      : clamp01((0.45 + song.intensity * 0.75) * (1 - song.valleyFactor * 0.85));

    this.waterMat.uniforms.uTime.value = t;
    this.waterMat.uniforms.uRippleAmp.value = rippleAmp;
    this.waterMat.uniforms.uCamPos.value.copy(this.camera.position);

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
    this.butterflies.update(t, song.beatPulse);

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

    const pose = {
      breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.35,
      headPitchDeg: 0,
      clipKind: 'standingIdle' as const,
      idleSeed: 897,
      idleAmount: 0.45,
      idleStyle: 'settled' as const,
    };
    const poseDt = song.isSilence ? 0 : dt;
    this.man.setPose(pose, poseDt);
    this.reflectionMan.setPose(pose, poseDt);

    if (cameraMode === 'one-take') {
      const push = song.climaxFactor * 1.45 + song.valleyFactor * 0.7;
      const cyc = Math.sin(t * ((Math.PI * 2) / 40) + 1.1) * 0.5 + 0.5;
      this.camera.position.set(
        Math.sin(t * 0.12) * 1.3,
        Math.max(1.45, waterY + 0.35) + cyc * 2.0,
        4.35 + cyc * 0.7 - push,
      );
      this.camera.lookAt(0, Math.max(0.95, waterY + 0.14) - cyc * 0.1, 0);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.man.root.position),
      aperture: 0.16,
      exposure: 1.04,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}

