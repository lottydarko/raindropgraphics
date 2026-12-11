import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';
import { ManActor } from '../engine/characterRig';
import {
  createClinicalWhiteTexture,
  createContactShadowTexture,
} from '../engine/proceduralTextures';

interface TubeUnit {
  actor: ManActor;
  glassMat: THREE.MeshPhysicalMaterial;
  bubbleMesh: THREE.InstancedMesh;
  bubbleSeeds: { angle: number; r: number; y: number; speed: number; scale: number }[];
  x: number;
  isAwakeUnit: boolean;
  phaseOffset: number;
}

export class TubeRowSimulation implements RoomSimulation {
  public readonly id = 6;

  private camera!: THREE.PerspectiveCamera;
  private tubes: TubeUnit[] = [];
  private bubbleDummy = new THREE.Object3D();
  private dustMesh!: THREE.Points;
  private keyLight!: THREE.DirectionalLight;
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

    scene.background = new THREE.Color(0xedf0f4);
    scene.fog = new THREE.Fog(0xedf0f4, 9, 23);

    const whiteTex = createClinicalWhiteTexture(this.maxAniso);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(whiteTex.map, whiteTex.bumpMap, shadowTex);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xd4d9e0, 1.35);
    scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.42);
    this.keyLight.position.set(1.5, 5.2, 4.5);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    scene.add(this.keyLight);

    const rim = new THREE.DirectionalLight(0xf6f8fb, 0.85);
    rim.position.set(-2, 4.5, -3.5);
    scene.add(rim);

    // Pure white clinical architectural room (walls, recessed joints, baseboards, floor cables)
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xf1f3f6,
      map: whiteTex.map,
      bumpMap: whiteTex.bumpMap,
      bumpScale: 0.003,
      roughness: 0.8,
      metalness: 0.02,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xdfe3e9,
      roughness: 0.6,
      metalness: 0.08,
    });

    const floorGeo = new THREE.PlaneGeometry(30, 18);
    const floor = new THREE.Mesh(floorGeo, whiteMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const wallGeo = new THREE.PlaneGeometry(30, 8);
    const backWall = new THREE.Mesh(wallGeo, whiteMat);
    backWall.position.set(0, 4, -3.2);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const baseGeo = new THREE.BoxGeometry(30, 0.14, 0.08);
    const baseBoard = new THREE.Mesh(baseGeo, trimMat);
    baseBoard.position.set(0, 0.07, -3.16);
    scene.add(baseBoard);

    const cableMat = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.55 });
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0xe7e9ed,
      roughness: 0.34,
      metalness: 0.08,
    });
    const innerRingMat = new THREE.MeshStandardMaterial({
      color: 0xd0d4da,
      roughness: 0.25,
      metalness: 0.55,
    });
    const shMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });

    const baseTubeGeo = new THREE.CylinderGeometry(0.56, 0.58, 0.14, 36);
    const topTubeGeo = new THREE.CylinderGeometry(0.58, 0.56, 0.16, 36);
    const trimGeo = new THREE.TorusGeometry(0.55, 0.015, 10, 36);
    trimGeo.rotateX(Math.PI / 2);
    const cylGeo = new THREE.CylinderGeometry(0.52, 0.52, 2.28, 36, 1, true);
    const bubbleGeo = new THREE.SphereGeometry(0.011, 6, 6);
    const bubbleMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.05,
      transparent: true,
      opacity: 0.65,
    });
    const shGeo = new THREE.PlaneGeometry(1.5, 1.5);

    // Subtle floating laboratory motes
    const dCount = 120;
    const dPos = new Float32Array(dCount * 3);
    for (let i = 0; i < dCount; i++) {
      dPos[i * 3] = (Math.sin(i * 19.7) * 0.5) * 11;
      dPos[i * 3 + 1] = 0.25 + ((i * 0.43) % 2.8);
      dPos[i * 3 + 2] = -2.2 + ((i * 0.71) % 6.0);
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dMat = new THREE.PointsMaterial({
      color: 0xd0d7e2,
      size: 0.018,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    this.dustMesh = new THREE.Points(dGeo, dMat);
    scene.add(this.dustMesh);

    this.disposables.push(
      whiteMat,
      trimMat,
      cableMat,
      collarMat,
      innerRingMat,
      shMat,
      bubbleMat,
      dMat,
      floorGeo,
      wallGeo,
      baseGeo,
      baseTubeGeo,
      topTubeGeo,
      trimGeo,
      cylGeo,
      bubbleGeo,
      shGeo,
      dGeo,
    );

    const count = 7;
    const spacing = 1.65;
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * spacing;
      const isAwakeUnit = i === 3;

      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xf7fbff,
        roughness: 0.05,
        metalness: 0.0,
        transmission: isSoftwareGl ? 0 : 0.88,
        transparent: true,
        opacity: isSoftwareGl ? 0.24 : 0.94,
        ior: 1.5,
        thickness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.disposables.push(glassMat);

      const tubeGroup = new THREE.Group();
      tubeGroup.position.set(x, 0, 0);

      const base = new THREE.Mesh(baseTubeGeo, collarMat);
      base.position.y = 0.07;
      base.castShadow = true;
      base.receiveShadow = true;
      tubeGroup.add(base);

      const top = new THREE.Mesh(topTubeGeo, collarMat);
      top.position.y = 2.45;
      top.castShadow = true;
      tubeGroup.add(top);

      const trimBot = new THREE.Mesh(trimGeo, innerRingMat);
      trimBot.position.y = 0.145;
      tubeGroup.add(trimBot);

      const trimTop = new THREE.Mesh(trimGeo, innerRingMat);
      trimTop.position.y = 2.36;
      tubeGroup.add(trimTop);

      const glass = new THREE.Mesh(cylGeo, glassMat);
      glass.position.y = 1.26;
      glass.renderOrder = 2;
      tubeGroup.add(glass);

      const sh = new THREE.Mesh(shGeo, shMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.004;
      tubeGroup.add(sh);

      // Floor power cable snaking to back wall
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.015, -0.52),
        new THREE.Vector3(0.08 * (i % 2 === 0 ? 1 : -1), 0.015, -1.6),
        new THREE.Vector3(0, 0.015, -3.15),
      ]);
      const cableGeo = new THREE.TubeGeometry(curve, 12, 0.014, 6, false);
      const cable = new THREE.Mesh(cableGeo, cableMat);
      cable.castShadow = true;
      tubeGroup.add(cable);
      this.disposables.push(cableGeo);

      // Rising bubbles inside glass cylinder
      const bCount = 24;
      const bubbleMesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, bCount);
      const bubbleSeeds = [];
      for (let b = 0; b < bCount; b++) {
        bubbleSeeds.push({
          angle: ((b * 2.399) % (Math.PI * 2)),
          r: 0.24 + ((b * 0.13) % 0.2),
          y: 0.2 + ((b * 0.37) % 2.05),
          speed: 0.28 + ((b * 0.19) % 0.34),
          scale: 0.6 + ((b * 0.29) % 0.9),
        });
      }
      tubeGroup.add(bubbleMesh);

      const isCenterThree = Math.abs(i - 3) <= 1;
      if (isCenterThree) {
        const hudArcGeo = new THREE.TorusGeometry(0.525, 0.0035, 6, 32, Math.PI * 0.34);
        const hudArcMat = new THREE.MeshBasicMaterial({
          color: i === 3 ? 0xaee8ff : 0xcbd8e4,
          transparent: true,
          opacity: i === 3 ? 0.55 : 0.3,
        });
        const hudArc = new THREE.Mesh(hudArcGeo, hudArcMat);
        hudArc.rotation.x = Math.PI / 2;
        hudArc.rotation.z = Math.PI * 0.33;
        hudArc.position.y = 1.62;
        tubeGroup.add(hudArc);
        this.disposables.push(hudArcGeo, hudArcMat);
      }

      scene.add(tubeGroup);

      // Men facing +Z camera, relaxed arms (Standing Idle phase offset), slight float; center 3 full hero tier
      const actor = new ManActor(assets, this.maxAniso, {
        usePerfTier: !isCenterThree,
        cloneMaterials: !isAwakeUnit,
      });
      actor.root.position.set(x, 0.18, 0);
      actor.root.rotation.y = 0;
      scene.add(actor.root);

      this.tubes.push({
        actor,
        glassMat,
        bubbleMesh,
        bubbleSeeds,
        x,
        isAwakeUnit,
        phaseOffset: i * 0.72,
      });
    }

    camera.position.set(-2.6, 1.35, 5.2);
    camera.lookAt(-1.4, 1.25, 0);
  }

  onAssetsChanged(): void {
    this.tubes.forEach((tu) => tu.actor.rebuildVisual(this.maxAniso));
  }

  update(
    song: SongState,
    dt: number,
    _assets: AssetStore,
    cameraMode: CameraMode = 'sequence',
  ): LensSettings {
    const t = song.time;

    // One-Take pulled back enough so the row clearly reads
    if (cameraMode === 'one-take') {
      const arriveAtCenter = smoothstep(0, 74.0, t);
      const valleyDrift = song.valleyFactor * 1.15;
      const surgeReturn = song.surgeFactor * 0.95;

      let camX = -3.1 * (1 - arriveAtCenter) + valleyDrift * (1 - surgeReturn);
      if (t > 198.8) {
        const endCenter = smoothstep(199, 218, t);
        camX *= 1 - endCenter;
      }

      const beatMicro = song.isSilence ? 0 : song.beatPulse * 0.015;
      const pushZ = song.climaxFactor * 1.45 + song.surgeFactor * 0.45;
      const camZ = 5.15 - pushZ - beatMicro;
      const camY = 1.34 + song.climaxFactor * 0.1;

      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(camX * 0.4, 1.28 + song.climaxFactor * 0.06, 0);
    }

    if (!song.isSilence) {
      this.keyLight.position.x = 1.5 + Math.sin(t * 0.38) * 0.35;
      this.dustMesh.rotation.y = t * 0.02;
    }

    // Center tube wakes ONLY at 1:18 (starts stirring ~72s, open eyes straight at camera at 78s)
    const wakeProgress = smoothstep(72.5, 77.6, t);
    // Quiet impossible detail: center tube's rising bubbles stop abruptly 2 seconds before 1:18!
    const centerBubblesFreeze = smoothstep(75.2, 76.2, t) * (1 - smoothstep(118, 128, t));
    // Final surge/outro: awake center man slowly reaches one hand toward the glass
    const handReach = song.isSilence ? 0.55 : smoothstep(191.5, 206, t) * 0.55;

    for (let i = 0; i < this.tubes.length; i++) {
      const tu = this.tubes[i];

      // Slight surreal suspension float inside the fluid
      const floatY = song.isSilence
        ? 0.2
        : 0.2 + Math.sin(t * 1.1 + tu.phaseOffset) * 0.032;
      tu.actor.root.position.y = floatY;

      // Update rising bubbles inside each tube
      const bSpeedScale = song.isSilence
        ? 0
        : tu.isAwakeUnit
          ? (1 - centerBubblesFreeze) * (1 + song.beatPulse * 0.65)
          : 0.85 + song.intensity * 0.4 + song.beatPulse * 0.35;
      for (let b = 0; b < tu.bubbleSeeds.length; b++) {
        const bs = tu.bubbleSeeds[b];
        const curY = 0.22 + ((bs.y + t * bs.speed * bSpeedScale) % 2.05);
        this.bubbleDummy.position.set(
          Math.cos(bs.angle + t * 0.2) * bs.r,
          curY,
          Math.sin(bs.angle + t * 0.2) * bs.r,
        );
        this.bubbleDummy.scale.setScalar(bs.scale);
        this.bubbleDummy.updateMatrix();
        tu.bubbleMesh.setMatrixAt(b, this.bubbleDummy.matrix);
      }
      tu.bubbleMesh.instanceMatrix.needsUpdate = true;

      if (tu.isAwakeUnit) {
        const eyeClosed = 1 - wakeProgress;
        const headPitch = THREE.MathUtils.lerp(12, 0, wakeProgress);
        tu.actor.setPose(
          {
            eyeClosed,
            headPitchDeg: headPitch,
            handReach,
            breath: song.isSilence ? 0 : song.beatPulse * 0.32,
            clipKind: 'standingIdle',
            clipPhaseOffset: tu.phaseOffset,
          },
          song.isSilence ? 0 : dt,
        );
      } else {
        // Valley: other tubes dim darker while asleep
        const valleyDim = 1 - song.valleyFactor * 0.65;
        tu.glassMat.color.setScalar(0.7 + 0.28 * valleyDim);
        tu.actor.setPose(
          {
            eyeClosed: 1,
            headPitchDeg: 12,
            brightness: valleyDim,
            breath: song.isSilence ? 0 : song.beatPulse * 0.16,
            clipKind: 'standingIdle',
            clipPhaseOffset: tu.phaseOffset,
          },
          song.isSilence ? 0 : dt,
        );
      }
    }

    return {
      focusDistance: this.camera.position.distanceTo(this.tubes[3].actor.root.position),
      aperture: 0.16,
    };
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    this.tubes = [];
  }
}
