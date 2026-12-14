import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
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
  addSurgicalCart,
  addWallTelemetryScreen,
  getSharedFuturisticPanelTextures,
} from '../engine/roomDetails';

const FROST_VERT = `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FROST_FRAG = `
  uniform float uFrost;
  uniform float uPulse;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vViewPos);
    float fresnel = pow(1.0 - abs(dot(n, v)), 2.2);
    float edgeMask = smoothstep(0.62, 1.04, max(abs(vLocalPos.x), abs(vLocalPos.z) * 0.95));
    float frostBand = clamp(edgeMask * uFrost + fresnel * (0.28 + uPulse * 0.2), 0.0, 0.85);
    vec3 col = mix(vec3(0.75, 0.86, 0.96), vec3(0.95, 0.98, 1.0), fresnel);
    float alpha = clamp(0.08 + frostBand * 0.55, 0.06, 0.68);
    gl_FragColor = vec4(col, alpha);
  }
`;

export class GlassBoxSimulation implements RoomSimulation {
  public readonly id = 12;

  private camera!: THREE.PerspectiveCamera;
  private man!: ManActor;
  private frostMat!: THREE.ShaderMaterial;
  private overheadSpot!: THREE.SpotLight;
  private rimLight!: THREE.DirectionalLight;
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

    scene.background = new THREE.Color(0x0b0d11);
    scene.fog = new THREE.FogExp2(0x0b0d11, 0.052);

    const concrete = createDampConcreteTextures(this.maxAniso, 4, 4);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(concrete.map, concrete.roughnessMap, concrete.bumpMap, shadowTex);

    const hemi = new THREE.HemisphereLight(0x889ab5, 0x0c0e12, 0.58);
    scene.add(hemi);

    this.overheadSpot = new THREE.SpotLight(0xeef5ff, 4.2, 12, Math.PI * 0.22, 0.45, 1.4);
    this.overheadSpot.position.set(0.4, 4.8, 1.6);
    this.overheadSpot.target.position.set(0, 1.1, 0);
    this.overheadSpot.castShadow = true;
    this.overheadSpot.shadow.mapSize.set(1024, 1024);
    this.overheadSpot.shadow.bias = -0.0005;
    scene.add(this.overheadSpot);
    scene.add(this.overheadSpot.target);

    this.rimLight = new THREE.DirectionalLight(0xaac8f0, 1.25);
    this.rimLight.position.set(-2.4, 3.2, -2.8);
    scene.add(this.rimLight);

    const metalTex = getSharedBrushedMetalTextures(this.maxAniso);
    const panelTex = getSharedFuturisticPanelTextures(this.maxAniso);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x1b222c,
      map: concrete.map,
      roughnessMap: concrete.roughnessMap,
      bumpMap: concrete.bumpMap,
      bumpScale: 0.008,
      roughness: 0.2,
      metalness: 0.28,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x222c38,
      map: panelTex.map,
      bumpMap: panelTex.bumpMap,
      bumpScale: 0.012,
      roughnessMap: panelTex.roughnessMap,
      roughness: 0.56,
      metalness: 0.34,
    });

    const floorGeo = new THREE.PlaneGeometry(18, 18);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallGeo = new THREE.PlaneGeometry(18, 8);
    const backWall = new THREE.Mesh(wallGeo, wallMat);
    backWall.position.set(0, 4, -5.2);
    scene.add(backWall);

    // Enclosing concrete side walls, ceiling & structural pilasters + corner grime
    for (const sx of [-1, 1]) {
      const sw = new THREE.Mesh(wallGeo, wallMat);
      sw.position.set(sx * 7.6, 4, 0.8);
      sw.rotation.y = -sx * Math.PI / 2;
      scene.add(sw);
    }
    const ceil = new THREE.Mesh(floorGeo, wallMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, 5.6, 0.5);
    scene.add(ceil);

    const grimeMat = new THREE.MeshBasicMaterial({
      map: getSharedCornerGrimeTexture(), transparent: true, opacity: 0.65, depthWrite: false,
    });
    const grimeGeo = new THREE.PlaneGeometry(15.2, 0.9);
    const backGrime = new THREE.Mesh(grimeGeo, grimeMat);
    backGrime.rotation.x = -Math.PI / 2;
    backGrime.position.set(0, 0.004, -4.75);
    scene.add(backGrime);

    // Steel containment plinth + brushed metal + corner bolts + plinth contact shadow
    const steelMat = new THREE.MeshPhysicalMaterial({
      color: 0xa2acb8,
      metalness: 0.9,
      roughness: 0.24,
      roughnessMap: metalTex.roughnessMap,
      bumpMap: metalTex.bumpMap,
      bumpScale: 0.003,
      clearcoat: 0.25,
    });
    const plinthGeo = new THREE.BoxGeometry(2.26, 0.08, 2.26);
    const plinth = new THREE.Mesh(plinthGeo, steelMat);
    plinth.position.y = 0.04;
    plinth.receiveShadow = true;
    scene.add(plinth);

    const plinthShGeo = new THREE.PlaneGeometry(3.2, 3.2);
    const plinthShMat = new THREE.MeshBasicMaterial({
      map: shadowTex, transparent: true, opacity: 0.72, depthWrite: false,
    });
    const plinthSh = new THREE.Mesh(plinthShGeo, plinthShMat);
    plinthSh.rotation.x = -Math.PI / 2;
    plinthSh.position.y = 0.003;
    scene.add(plinthSh);

    const floorPoolGeo = new THREE.PlaneGeometry(4.4, 4.4);
    const floorPoolMat = new THREE.MeshBasicMaterial({
      map: getSharedSoftGlowTexture(), color: 0xbfd8ff, transparent: true, opacity: 0.14,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const floorPool = new THREE.Mesh(floorPoolGeo, floorPoolMat);
    floorPool.rotation.x = -Math.PI / 2;
    floorPool.position.y = 0.005;
    scene.add(floorPool);

    // Overhead spotlight truss & heavy floor power conduit to rear wall
    const trussGeo = new THREE.BoxGeometry(6.8, 0.16, 0.16);
    const truss = new THREE.Mesh(trussGeo, steelMat);
    truss.position.set(0, 4.95, 1.6);
    scene.add(truss);
    const lampCanGeo = new THREE.CylinderGeometry(0.14, 0.19, 0.34, 14);
    const lampCan = new THREE.Mesh(lampCanGeo, steelMat);
    lampCan.position.set(0.4, 4.78, 1.6);
    lampCan.lookAt(0, 1.1, 0);
    lampCan.rotateX(Math.PI / 2);
    scene.add(lampCan);
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.95, 0.03, -1.1),
      new THREE.Vector3(-1.35, 0.022, -2.2),
      new THREE.Vector3(-0.85, 0.022, -3.6),
      new THREE.Vector3(-1.1, 0.025, -5.15),
    ]);
    const cableGeo = new THREE.TubeGeometry(cableCurve, 24, 0.024, 8, false);
    const cableMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.65 });
    scene.add(new THREE.Mesh(cableGeo, cableMat));

    this.disposables.push(
      grimeMat, grimeGeo, plinthShGeo, plinthShMat, floorPoolGeo, floorPoolMat,
      trussGeo, lampCanGeo, cableGeo, cableMat,
    );
    addBaseboardBox(scene, 15.5, 0.14, 0.06, 0, 0.07, -5.17, 0, 0x1b2028, this.disposables);
    for (const sx of [-1, 1]) {
      addBaseboardBox(scene, 0.06, 0.14, 18, sx * 7.57, 0.07, 0.8, 0, 0x1b2028, this.disposables);
      addElectricalOutlet(scene, sx * 7.58, 0.42, -1.6, -sx * Math.PI / 2);
      addAirVent(scene, sx * 7.58, 3.85, -1.2, -sx * Math.PI / 2, 1.3);
    }
    addElectricalOutlet(scene, -1.1, 0.42, -5.18, 0);
    addAirVent(scene, 2.8, 3.9, -5.18, 0, 1.35);

    // Chromatic LED containment trims + perimeter cryo machinery & telemetry bays
    addLedStrip(scene, 6.4, 0.025, 0.025, 0, 4.86, 1.6, 0x32e8ff, 0, 0, 0, false);
    addLedStrip(scene, 14.4, 0.025, 0.025, 0, 0.2, -5.14, 0x2de0ff);
    addLedStrip(scene, 14.4, 0.025, 0.025, 0, 4.45, -5.14, 0x9c62ff);
    for (const bx of [-5.8, -2.8, 2.8, 5.8]) {
      addLedStrip(scene, 0.025, 4.2, 0.025, bx, 2.3, -5.14, bx < 0 ? 0x32e8ff : 0x9c62ff);
    }
    for (const sx of [-1, 1]) {
      addCryoMorgueWallBay(scene, sx * 4.5, 0, -5.04, 0, 0x32e8ff, 0x9c62ff);
      addServerTelemetryRack(scene, sx * 6.4, 0, -4.6, -sx * 0.25, 0x32e8ff, 0x9c62ff);
      addIndustrialPumpTower(scene, sx * 3.45, 0, -3.15, -sx * 0.4, 0x32e8ff);
      addIndustrialPumpTower(scene, sx * 5.05, 0, -0.75, -sx * 0.65, 0x9c62ff);
      addWallTelemetryScreen(scene, sx * 7.52, 2.15, -2.4, -sx * Math.PI / 2, 1.25, 0.78, '#32e8ff', '#a868ff');
      addWallTelemetryScreen(scene, sx * 7.52, 2.15, 1.2, -sx * Math.PI / 2, 1.25, 0.78, '#a868ff', '#32e8ff');
      addFloorCable(
        scene,
        [
          [sx * 1.12, 0.025, -0.6],
          [sx * 2.25, 0.018, -1.8],
          [sx * 3.45, 0.022, -3.15],
        ],
        0.02,
        this.disposables,
      );
    }
    addWallTelemetryScreen(scene, -1.65, 2.35, -5.14, 0, 1.35, 0.82, '#32e8ff', '#a868ff');
    addWallTelemetryScreen(scene, 1.65, 2.35, -5.14, 0, 1.35, 0.82, '#a868ff', '#32e8ff');
    addSurgicalCart(scene, -3.55, 0, 1.75, 0.48, 0x32e8ff);
    addFlightCaseCluster(scene, 3.85, 0, 1.75, -0.52, 0x9c62ff);

    const topFrameGeo = new THREE.BoxGeometry(2.26, 0.08, 2.26);
    const topFrame = new THREE.Mesh(topFrameGeo, steelMat);
    topFrame.position.y = 2.66;
    scene.add(topFrame);

    const postGeo = new THREE.BoxGeometry(0.05, 2.62, 0.05);
    [
      [-1.08, -1.08],
      [1.08, -1.08],
      [-1.08, 1.08],
      [1.08, 1.08],
    ].forEach(([px, pz]) => {
      const p = new THREE.Mesh(postGeo, steelMat);
      p.position.set(px, 1.35, pz);
      scene.add(p);
    });

    // Optical containment glass box (ShaderMaterial Fresnel + frost edge condensation)
    const glassGeo = new THREE.BoxGeometry(2.12, 2.54, 2.12);
    this.frostMat = new THREE.ShaderMaterial({
      uniforms: {
        uFrost: { value: 0 },
        uPulse: { value: 0 },
      },
      vertexShader: FROST_VERT,
      fragmentShader: FROST_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const glassBox = new THREE.Mesh(glassGeo, this.frostMat);
    glassBox.position.y = 1.35;
    glassBox.renderOrder = 2;
    scene.add(glassBox);

    // Man centered inside Glass Box
    this.man = new ManActor(assets, this.maxAniso);
    this.man.root.position.set(0, 0.08, 0);
    this.man.root.rotation.y = 0;
    scene.add(this.man.root);

    const shGeo = new THREE.PlaneGeometry(1.1, 1.1);
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shGeo, shMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.084, 0);
    scene.add(shadow);

    const dCount = 120;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 19.3) * 0.5) * 6.5;
      dPos[i * 3 + 1] = 0.25 + ((i * 0.37) % 3.1);
      dPos[i * 3 + 2] = -2.2 + ((i * 0.67) % 5.0);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xc2d2ea,
      size: 0.02,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    this.disposables.push(
      floorMat,
      wallMat,
      steelMat,
      this.frostMat,
      shMat,
      dMat,
      floorGeo,
      wallGeo,
      plinthGeo,
      topFrameGeo,
      postGeo,
      glassGeo,
      shGeo,
      dGeo,
    );

    camera.position.set(-2.2, 1.48, 4.9);
    camera.lookAt(0, 1.32, 0);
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
    const frostBuild = smoothstep(8, 76, t) * (1 - smoothstep(180, 218, t) * 0.4);
    this.frostMat.uniforms.uFrost.value = frostBuild;
    this.frostMat.uniforms.uPulse.value = song.isSilence ? 0 : song.beatPulse + song.climaxFactor * 0.6;

    if (!song.isSilence) {
      this.overheadSpot.position.x = 0.4 + Math.sin(t * 0.45) * 0.55;
      this.dustMesh.rotation.y = t * 0.02;
    }

    const touchGlass = smoothstep(74, 78, t) * (1 - smoothstep(84, 92, t)) * 0.55 + song.surgeFactor * 0.4;
    this.man.setPose(
      {
        breath: song.isSilence ? 0 : 0.25 + song.beatPulse * 0.42,
        handReach: touchGlass,
        headPitchDeg: -2 + song.climaxFactor * 3,
        headYawDeg: song.isSilence ? 0 : Math.sin(t * 0.35) * 5,
        clipKind: 'standingIdle',
        // Standing in the box looking around it; idle cuts out entirely
        // while the hand is reaching for the glass.
        idleSeed: 1206,
        idleAmount: 0.75,
        idleStyle: 'standing',
      },
      song.isSilence ? 0 : dt,
    );

    if (cameraMode === 'one-take') {
      const ang = Math.sin(t * 0.09) * 1.15; // boom swing, front hemisphere
      const cyc = Math.sin(t * ((Math.PI * 2) / 38) + 0.6) * 0.5 + 0.5; // robotic-crane lift cycle
      const r = 4.4 + cyc * 0.35;
      this.camera.position.set(Math.sin(ang) * r, 1.5 + cyc * 1.9, Math.cos(ang) * r);
      this.camera.lookAt(0, 1.35 - cyc * 0.2, 0);
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.man.root.position),
      aperture: 0.14,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }
}
