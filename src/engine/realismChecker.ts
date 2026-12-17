import * as THREE from 'three';
import { AssetStore } from './AssetStore';
import { focalMmToFovDeg } from './cinematicDirector';

export interface RealismCheckProblem {
  code: 'CLIP' | 'CROP' | 'UPRIGHT' | 'ONE TRAIN' | 'ASSETS' | 'REALISM FLOOR' | 'GROUNDING';
  objectName: string;
  whatIsWrong: string;
  where: string;
}

export interface ProofCameraSpec {
  label: string;
  camera: THREE.PerspectiveCamera;
  targetNames: string[];
}

export interface SignBreakdown {
  elevator: number;
  storefront: number;
  roofMarquee: number;
  roofSkyTicker: number;
  highwayGantry: number;
  heroAndVenue: number;
}

export interface TrainRideMetrics {
  startSec: number;
  endSec: number;
  durationSec: number;
  trackLenMeters: number;
  travelMeters: number;
  avgSpeedMps: number;
  peakSpeedMps: number;
  stationsPassed: string[];
  tunnelsPassed: string[];
}

export interface RealismCheckResult {
  passed: boolean;
  geometryPassed: boolean;
  sceneId: number;
  problems: RealismCheckProblem[];
  missingAssets: string[];
  summaryLine: string;
  formattedLines: string[];
  checkedAtMs: number;
  trainRideMetrics?: TrainRideMetrics;
  stats: {
    buildings: number;
    signs: number;
    signBreakdown: SignBreakdown;
    trains: number;
    cropsChecked: number;
    clipIntersections: number;
    purpleHits: number;
    crowdCount: number;
    skyVisibleInFrame: boolean;
  };
}

export const TRAIN_PBR_REQUIRED_FILES = [
  'subway-car-side-8k-diffuse.jpg',
  'subway-car-side-8k-emissive.jpg',
  'train-steel-plate-4k-diffuse.jpg',
  'train-steel-plate-4k-normal.jpg',
  'train-steel-plate-4k-roughness.jpg',
  'train-grime-rusty-4k-diffuse.jpg',
  'train-grime-rusty-4k-normal.jpg',
  'train-grime-rusty-4k-roughness.jpg',
  'tunnel-cracked-concrete-4k-diffuse.jpg',
  'tunnel-cracked-concrete-4k-normal.jpg',
  'tunnel-cracked-concrete-4k-roughness.jpg',
  'tunnel-factory-wall-4k-diffuse.jpg',
  'tunnel-factory-wall-4k-normal.jpg',
  'tunnel-factory-wall-4k-roughness.jpg',
] as const;

export const LOWRIDER_REQUIRED_FILES = [
  'sky-storm-overcast-kloofendal-skydome-4k.jpg',
  'tex-dark-asphalt-diffuse.jpg',
  'tex-dark-asphalt-normal.jpg',
  'tex-dark-asphalt-roughness.jpg',
  'facade-night-glass-009-diffuse.jpg',
  'facade-night-litwindows-017-diffuse.jpg',
  'sprite-rain-streak-trace-01.png',
  'sprite-red-glow-dark.png',
  'crowd-*.glb',
] as const;

function fmtPos(v: THREE.Vector3): string {
  return `(${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)})`;
}

function isPurpleOrPinkHex(c: THREE.Color): boolean {
  const srgb = c.clone().convertLinearToSRGB();
  const r = srgb.r;
  const g = srgb.g;
  const b = srgb.b;
  if (Math.max(r, g, b) < 0.04) return false;
  const isVioletPurple = b > g * 1.28 + 0.045 && r > g * 1.12 + 0.035 && b >= r * 0.72;
  const isPinkMagenta = r > 0.45 && b > 0.28 && g < Math.min(r, b) * 0.62;
  return isVioletPurple || isPinkMagenta;
}

function collectMaterials(obj: THREE.Object3D): THREE.Material[] {
  const mat = (obj as THREE.Mesh).material;
  if (!mat) return [];
  return Array.isArray(mat) ? mat : [mat];
}

function boxCorners(box: THREE.Box3): THREE.Vector3[] {
  const { min, max } = box;
  return [
    new THREE.Vector3(min.x, min.y, min.z),
    new THREE.Vector3(min.x, min.y, max.z),
    new THREE.Vector3(min.x, max.y, min.z),
    new THREE.Vector3(min.x, max.y, max.z),
    new THREE.Vector3(max.x, min.y, min.z),
    new THREE.Vector3(max.x, min.y, max.z),
    new THREE.Vector3(max.x, max.y, min.z),
    new THREE.Vector3(max.x, max.y, max.z),
  ];
}

function isEffectivelyVisible(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

function makeProofCamera(
  pos: [number, number, number],
  look: [number, number, number],
  mm: number,
  aspect = 4 / 3,
): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(focalMmToFovDeg(mm), aspect, 0.25, 960);
  cam.position.set(pos[0], pos[1], pos[2]);
  cam.lookAt(look[0], look[1], look[2]);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

export function buildSceneProofCameras(sceneId: number, aspect = 4 / 3): ProofCameraSpec[] {
  if (sceneId === 24) {
    return [
      {
        label: 'ProofCam 01 EMPIRE Hero',
        camera: makeProofCamera([0.0, 22.8, -248.5], [0.0, 22.8, -271.5], 25, aspect),
        targetNames: ['EmpireHeroBillboard'],
      },
      {
        label: 'ProofCam 02 ARG Management',
        camera: makeProofCamera([0.0, 14.8, -278.5], [0.0, 14.8, -296.5], 25, aspect),
        targetNames: ['ArgManagementSign'],
      },
      {
        label: 'ProofCam 03 Subway Supertube',
        camera: makeProofCamera([0.0, 2.4, -284.0], [0.0, 2.4, -302.6], 25, aspect),
        targetNames: ['SubwaySupertubeSign'],
      },
      {
        label: 'ProofCam 04 Subway Route Left',
        camera: makeProofCamera([8.0, -3.3, -328.0], [-9.0, -3.3, -328.0], 20, aspect),
        targetNames: ['SubwayRouteSign_L'],
      },
      {
        label: 'ProofCam 05 Subway Route Right',
        camera: makeProofCamera([-8.0, -3.3, -328.0], [9.0, -3.3, -328.0], 20, aspect),
        targetNames: ['SubwayRouteSign_R'],
      },
      {
        label: 'ProofCam 06 Underwater Mall Left',
        camera: makeProofCamera([7.5, -5.0, -499.0], [-11.3, -5.0, -499.0], 24, aspect),
        targetNames: ['UnderwaterMallSign_L'],
      },
      {
        label: 'ProofCam 07 Underwater Mall Right',
        camera: makeProofCamera([-7.5, -5.0, -499.0], [11.3, -5.0, -499.0], 24, aspect),
        targetNames: ['UnderwaterMallSign_R'],
      },
      {
        label: 'ProofCam 08 Alexander Clark',
        camera: makeProofCamera([0.0, 13.7, -646.0], [0.0, 13.7, -667.8], 24, aspect),
        targetNames: ['AlexanderClarkSign'],
      },
      {
        label: 'ProofCam 09 lottydarko',
        camera: makeProofCamera([-4.2, 5.2, -684.5], [-4.2, 5.2, -701.0], 25, aspect),
        targetNames: ['LottydarkoCreditSign'],
      },
      {
        label: 'ProofCam 10 Directed by Jolaade Adeleye',
        camera: makeProofCamera([4.2, 5.2, -699.5], [4.2, 5.2, -716.5], 24, aspect),
        targetNames: ['DirectorCreditSign'],
      },
      {
        label: 'ProofCam 11 Written & Composed by lottydarko',
        camera: makeProofCamera([-4.2, 5.2, -717.0], [-4.2, 5.2, -734.0], 24, aspect),
        targetNames: ['WrittenComposedCreditSign'],
      },
      {
        label: 'ProofCam 12 RAINDROPS IN THE NIGHT Finale',
        camera: makeProofCamera([0.0, 12.2, -759.5], [0.0, 12.2, -786.0], 23, aspect),
        targetNames: ['RaindropsFinaleSign'],
      },
      {
        label: 'ProofCam 13 Intro Computer Screen Workstation',
        camera: makeProofCamera([0.0, 2.0, -804.8], [0.0, 1.92, -812.0], 30, aspect),
        targetNames: ['IntroComputerScreen'],
      },
    ];
  }
  if (sceneId === 26) {
    return [
      {
        label: 'ProofCam Scene 26 EMPIRE 3D Dead-Front',
        camera: makeProofCamera([0.0, 0.0, 8.95], [0.0, 0.0, 0.0], 31, aspect),
        targetNames: ['Empire3DLogo'],
      },
    ];
  }
  if (sceneId === 27) {
    return [
      {
        label: 'ProofCam Scene 27 UP THE STAIRS Marquee + Storm Sky',
        camera: makeProofCamera([0.0, 9.35, -19.2], [0.0, 12.05, -31.8], 26, aspect),
        targetNames: ['UpTheStairsMarquee'],
      },
    ];
  }
  return [];
}

function classifySignName(name: string, breakdown: SignBreakdown): void {
  if (name.startsWith('ElevatorSign_')) breakdown.elevator++;
  else if (name.startsWith('StoreSign_')) breakdown.storefront++;
  else if (name.startsWith('RoofMarquee_')) breakdown.roofMarquee++;
  else if (name.startsWith('RoofSkyTicker_')) breakdown.roofSkyTicker++;
  else if (name.startsWith('HighwayGantrySign_')) breakdown.highwayGantry++;
  else breakdown.heroAndVenue++;
}

export function runRealismCheck(opts: {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  assets: AssetStore;
  sceneId: number;
  proofCameras?: ProofCameraSpec[];
  trainRideMetrics?: TrainRideMetrics;
  crowdCount?: number;
}): RealismCheckResult {
  const { scene, camera, assets, sceneId, trainRideMetrics } = opts;
  const aspect = camera.aspect || 4 / 3;
  const activeProofCams =
    opts.proofCameras && opts.proofCameras.length > 0
      ? opts.proofCameras
      : buildSceneProofCameras(sceneId, aspect);

  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const problems: RealismCheckProblem[] = [];
  const missingAssets: string[] = [];
  const buildings: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3 }[] = [];
  const signs: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3; role: string }[] = [];
  const trains: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3 }[] = [];
  const tracks: THREE.Object3D[] = [];
  const lowriders: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3 }[] = [];
  const groundedObjects: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3; expectedY: number }[] = [];
  const signBreakdown: SignBreakdown = {
    elevator: 0,
    storefront: 0,
    roofMarquee: 0,
    roofSkyTicker: 0,
    highwayGantry: 0,
    heroAndVenue: 0,
  };

  let purpleHits = 0;
  let clipIntersections = 0;
  let inferredCrowdCount = 0;
  const skyDomeObjs: THREE.Mesh[] = [];

  scene.traverse((obj) => {
    const role = obj.userData?.checkerRole as string | undefined;

    if ((obj as THREE.InstancedMesh).isInstancedMesh && /crowd/i.test(obj.name || '')) {
      inferredCrowdCount += (obj as THREE.InstancedMesh).count;
    }

    if ((obj as THREE.Light).isLight) {
      const light = obj as THREE.Light;
      if (light.color && isPurpleOrPinkHex(light.color)) {
        purpleHits++;
        const wp = new THREE.Vector3();
        obj.getWorldPosition(wp);
        problems.push({
          code: 'REALISM FLOOR',
          objectName: obj.name || 'SceneLight',
          whatIsWrong: `purple/pink light color (#${light.color.getHexString()})`,
          where: `Scene ${sceneId} at ${fmtPos(wp)}`,
        });
      }
      if ((obj as THREE.HemisphereLight).isHemisphereLight) {
        const hemi = obj as THREE.HemisphereLight;
        if (hemi.groundColor && isPurpleOrPinkHex(hemi.groundColor)) {
          purpleHits++;
          problems.push({
            code: 'REALISM FLOOR',
            objectName: obj.name || 'HemisphereLight',
            whatIsWrong: `purple hemisphere groundColor (#${hemi.groundColor.getHexString()})`,
            where: `Scene ${sceneId}`,
          });
        }
      }
    }

    if ((obj as THREE.Mesh).isMesh) {
      const mats = collectMaterials(obj);
      for (const m of mats) {
        const sm = m as THREE.MeshStandardMaterial;
        if (sm.color && isPurpleOrPinkHex(sm.color)) {
          purpleHits++;
          const wp = new THREE.Vector3();
          obj.getWorldPosition(wp);
          problems.push({
            code: 'REALISM FLOOR',
            objectName: obj.name || m.name || 'Mesh',
            whatIsWrong: `flat purple/pink material color (#${sm.color.getHexString()})`,
            where: `Scene ${sceneId} at ${fmtPos(wp)}`,
          });
        }
        if (sm.emissive && sm.emissiveIntensity !== 0 && isPurpleOrPinkHex(sm.emissive)) {
          purpleHits++;
          const wp = new THREE.Vector3();
          obj.getWorldPosition(wp);
          problems.push({
            code: 'REALISM FLOOR',
            objectName: obj.name || m.name || 'Mesh',
            whatIsWrong: `purple/pink emissive tint (#${sm.emissive.getHexString()})`,
            where: `Scene ${sceneId} at ${fmtPos(wp)}`,
          });
        }
        if (role === 'building' || role === 'sign' || role === 'billboard') {
          const checkTex = (tex: THREE.Texture | null | undefined, slot: string) => {
            if (!tex) return;
            if (Math.abs(tex.rotation) > 0.002) {
              const wp = new THREE.Vector3();
              obj.getWorldPosition(wp);
              problems.push({
                code: 'UPRIGHT',
                objectName: obj.name || 'TexturedMesh',
                whatIsWrong: `rotated ${slot} texture (${THREE.MathUtils.radToDeg(tex.rotation).toFixed(1)} deg)`,
                where: fmtPos(wp),
              });
            }
          };
          checkTex(sm.map, 'map');
          checkTex(sm.emissiveMap, 'emissiveMap');
          checkTex(sm.bumpMap, 'bumpMap');
        }
      }
    }

    if (
      (obj as THREE.Mesh).isMesh &&
      /^(NoirSkyDome|StairsStormSky|LowriderStormSky)$/.test(obj.name || '')
    ) {
      skyDomeObjs.push(obj as THREE.Mesh);
    }

    if (!role) return;

    if (role === 'building') {
      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      buildings.push({ obj, box, center });

      const hasWindows = Boolean(obj.userData?.hasWindows);
      const mats = collectMaterials(obj);
      const sideMat = mats[0] as THREE.MeshStandardMaterial | undefined;
      if (!hasWindows || !sideMat || !sideMat.map) {
        problems.push({
          code: 'REALISM FLOOR',
          objectName: obj.name || 'Building',
          whatIsWrong: !hasWindows ? 'building has no windows' : 'building missing facade texture map',
          where: fmtPos(center),
        });
      }

      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const pos = mesh.geometry?.attributes?.position as THREE.BufferAttribute | undefined;
        const norm = mesh.geometry?.attributes?.normal as THREE.BufferAttribute | undefined;
        const uv = mesh.geometry?.attributes?.uv as THREE.BufferAttribute | undefined;
        if (pos && norm && uv && obj.scale.y > 0) {
          let badVerticalUv = false;
          let minVy = Infinity;
          let maxVy = -Infinity;
          for (let i = 0; i < pos.count; i += 3) {
            if (Math.abs(norm.getY(i)) > 0.5) continue;
            const yA = pos.getY(i);
            const vA = uv.getY(i);
            minVy = Math.min(minVy, vA);
            maxVy = Math.max(maxVy, vA);
            for (let k = 1; k < 3 && i + k < pos.count; k++) {
              const dy = pos.getY(i + k) - yA;
              const dv = uv.getY(i + k) - vA;
              if (Math.abs(dy) > 0.5 && dv * dy < -0.001) {
                badVerticalUv = true;
              }
            }
          }
          const uvSpanV = maxVy - minVy;
          if (badVerticalUv || uvSpanV <= 0.001) {
            problems.push({
              code: 'UPRIGHT',
              objectName: obj.name || 'Building',
              whatIsWrong: badVerticalUv ? 'upside-down vertical facade UVs' : 'degenerate/sideways facade UVs',
              where: fmtPos(center),
            });
          }
        }
      }

      const expectedY = typeof obj.userData?.expectedFloorY === 'number' ? obj.userData.expectedFloorY : 0;
      if (Math.abs(box.min.y - expectedY) > 0.35) {
        problems.push({
          code: 'GROUNDING',
          objectName: obj.name || 'Building',
          whatIsWrong: `building base at y=${box.min.y.toFixed(2)} instead of ground y=${expectedY}`,
          where: fmtPos(center),
        });
      }
    } else if (role === 'sign' || role === 'billboard' || role === 'logo') {
      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      signs.push({ obj, box, center, role });
      classifySignName(obj.name || '', signBreakdown);

      const supportType = obj.userData?.supportType as string | undefined;
      if (!supportType) {
        problems.push({
          code: 'GROUNDING',
          objectName: obj.name || 'Sign',
          whatIsWrong: 'sign has no structural mount/ground supportType declared',
          where: fmtPos(center),
        });
      } else if (supportType === 'grounded' && Math.abs(box.min.y) > 0.25) {
        problems.push({
          code: 'GROUNDING',
          objectName: obj.name || 'Sign',
          whatIsWrong: `grounded sign floating at y=${box.min.y.toFixed(2)}`,
          where: fmtPos(center),
        });
      }
    } else if (role === 'train') {
      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      trains.push({ obj, box, center });
    } else if (role === 'track') {
      tracks.push(obj);
    } else if (role === 'lowrider') {
      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      lowriders.push({ obj, box, center });
    } else if (role === 'prop' && obj.userData?.supportType === 'grounded') {
      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      const expectedY = typeof obj.userData?.expectedFloorY === 'number' ? obj.userData.expectedFloorY : 0;
      groundedObjects.push({ obj, box, center, expectedY });
    }
  });

  if (scene.fog instanceof THREE.FogExp2 || scene.fog instanceof THREE.Fog) {
    if (isPurpleOrPinkHex(scene.fog.color)) {
      purpleHits++;
      problems.push({
        code: 'REALISM FLOOR',
        objectName: 'SceneFog',
        whatIsWrong: `purple fog color (#${scene.fog.color.getHexString()})`,
        where: `Scene ${sceneId}`,
      });
    }
  }
  if (scene.background instanceof THREE.Color && isPurpleOrPinkHex(scene.background)) {
    purpleHits++;
    problems.push({
      code: 'REALISM FLOOR',
      objectName: 'SceneBackground',
      whatIsWrong: `purple background color (#${scene.background.getHexString()})`,
      where: `Scene ${sceneId}`,
    });
  }

  // a. CLIP: Signs/Billboards/Logos vs Buildings
  for (const s of signs) {
    if (s.obj.userData?.supportType === 'aerial') continue;
    for (const b of buildings) {
      if (s.box.intersectsBox(b.box)) {
        clipIntersections++;
        problems.push({
          code: 'CLIP',
          objectName: s.obj.name || 'Sign',
          whatIsWrong: `intersects building ${b.obj.name || 'Building'}`,
          where: `${fmtPos(s.center)} overlaps ${fmtPos(b.center)}`,
        });
      }
      if (s.role === 'billboard') {
        const overlapsXZ =
          s.box.max.x > b.box.min.x + 0.1 &&
          s.box.min.x < b.box.max.x - 0.1 &&
          s.box.max.z > b.box.min.z - 5.5 &&
          s.box.min.z < b.box.max.z + 5.5;
        const midWindowY = s.box.min.y < b.box.max.y - 1.5 && s.box.max.y > b.box.min.y + 4.0;
        if (
          overlapsXZ &&
          midWindowY &&
          s.center.distanceTo(b.center) < Math.max(b.box.max.x - b.box.min.x, b.box.max.z - b.box.min.z) * 0.75
        ) {
          const gapZ = Math.max(b.box.min.z - s.box.max.z, s.box.min.z - b.box.max.z);
          if (gapZ < 1.2 && s.box.min.y < b.box.max.y - 0.2) {
            clipIntersections++;
            problems.push({
              code: 'CLIP',
              objectName: s.obj.name || 'Billboard',
              whatIsWrong: `mounted across windows of ${b.obj.name} instead of roof frame or cantilevered clear span`,
              where: fmtPos(s.center),
            });
          }
        }
      }
    }
  }

  for (const gp of groundedObjects) {
    if (Math.abs(gp.box.min.y - gp.expectedY) > 0.28) {
      problems.push({
        code: 'GROUNDING',
        objectName: gp.obj.name || 'Prop',
        whatIsWrong: `floating/sunk at min.y=${gp.box.min.y.toFixed(2)} (expected y=${gp.expectedY})`,
        where: fmtPos(gp.center),
      });
    }
  }

  // b. CROP: Verify every hero/venue sign fits uncropped in its front-on proof camera
  let cropsChecked = 0;
  const checkSignInCamera = (
    s: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3 },
    cam: THREE.PerspectiveCamera,
    label: string,
    required: boolean,
  ) => {
    if (!isEffectivelyVisible(s.obj)) {
      if (required) {
        problems.push({
          code: 'CROP',
          objectName: s.obj.name || 'Sign',
          whatIsWrong: `invisible during proof camera (${label})`,
          where: fmtPos(s.center),
        });
      }
      return;
    }
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    const camPos = cam.position;
    const camForward = new THREE.Vector3();
    cam.getWorldDirection(camForward);
    const toSign = s.center.clone().sub(camPos);
    const dist = toSign.length();
    if (dist > 140 || toSign.dot(camForward) <= 0) {
      if (required) {
        problems.push({
          code: 'CROP',
          objectName: s.obj.name || 'Sign',
          whatIsWrong: `not in front of proof camera (${label})`,
          where: fmtPos(s.center),
        });
      }
      return;
    }

    const centerNdc = s.center.clone().project(cam);
    const inCentralView =
      Math.abs(centerNdc.x) <= 0.72 && Math.abs(centerNdc.y) <= 0.72 && centerNdc.z >= -1 && centerNdc.z <= 1;
    if (!required && !inCentralView) return;

    cropsChecked++;
    const corners = boxCorners(s.box);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of corners) {
      c.project(cam);
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x);
      minY = Math.min(minY, c.y);
      maxY = Math.max(maxY, c.y);
    }
    const margin = 0.99;
    if (minX < -margin || maxX > margin || minY < -margin || maxY > margin) {
      problems.push({
        code: 'CROP',
        objectName: s.obj.name || 'Sign',
        whatIsWrong: `cropped at frame edge (${label}: NDC x=[${minX.toFixed(2)}, ${maxX.toFixed(2)}], y=[${minY.toFixed(2)}, ${maxY.toFixed(2)}])`,
        where: fmtPos(s.center),
      });
    }
  };

  if (sceneId === 28) {
    for (const s of signs) {
      if (!isEffectivelyVisible(s.obj)) continue;
      if ((s.obj.name || '').startsWith('LowriderMarquee_')) {
        const proofCam = makeProofCamera(
          [s.center.x, s.center.y, s.center.z + 14.5],
          [s.center.x, s.center.y, s.center.z],
          26,
          aspect,
        );
        checkSignInCamera(s, proofCam, `LowriderMarquee (${s.obj.name})`, true);
      } else if ((s.obj.name || '') === 'LowriderComputerScreen') {
        const proofCam = makeProofCamera([0.0, 1.65, -9.8], [0.0, 1.48, -16.0], 29, aspect);
        checkSignInCamera(s, proofCam, 'LowriderComputerScreen Ending', true);
      }
    }
  } else if (activeProofCams.length > 0) {
    for (const pc of activeProofCams) {
      for (const target of pc.targetNames) {
        const matched = signs.filter(
          (s) => (s.obj.name || '').includes(target) || String(s.obj.userData?.heroLabel || '').includes(target),
        );
        if (matched.length === 0) {
          problems.push({
            code: 'CROP',
            objectName: target,
            whatIsWrong: `proof target not found in Scene ${sceneId} graph (${pc.label})`,
            where: pc.label,
          });
        } else {
          for (const s of matched) {
            checkSignInCamera(s, pc.camera, pc.label, true);
          }
        }
      }
    }
  } else {
    for (const s of signs) {
      const isHero = Boolean(s.obj.userData?.heroLabel) || s.role === 'billboard' || s.role === 'logo';
      if (isHero) {
        checkSignInCamera(s, camera, 'active camera', false);
      }
    }
  }

  // c. SCENE 28 LOWRIDER GEOMETRY & TIRE GROUNDING CHECK
  if (sceneId === 28) {
    if (lowriders.length < 3) {
      problems.push({
        code: 'REALISM FLOOR',
        objectName: 'HeroLowriderPack',
        whatIsWrong: `expected 3 parametric hero lowriders, found ${lowriders.length}`,
        where: 'Scene 28',
      });
    }
    for (const lr of lowriders) {
      let boxGeoCount = 0;
      lr.obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh && (child as THREE.Mesh).geometry?.type === 'BoxGeometry') {
          boxGeoCount++;
        }
      });
      if (boxGeoCount > 0) {
        problems.push({
          code: 'REALISM FLOOR',
          objectName: lr.obj.name || 'HeroLowrider',
          whatIsWrong: `contains ${boxGeoCount} BoxGeometry meshes (curved lofted shell required)`,
          where: fmtPos(lr.center),
        });
      }
      if (Math.abs(lr.box.min.y) > 0.14) {
        problems.push({
          code: 'GROUNDING',
          objectName: lr.obj.name || 'HeroLowrider',
          whatIsWrong: `tire bottom at min.y=${lr.box.min.y.toFixed(3)} (expected grounded at y=0.0)`,
          where: fmtPos(lr.center),
        });
      }
    }
  }

  // d. ONE TRAIN check (Scene 24)
  if (sceneId === 24) {
    if (trains.length !== 1) {
      problems.push({
        code: 'ONE TRAIN',
        objectName: 'MetroExpressTrain',
        whatIsWrong: `expected exactly 1 train on track, found ${trains.length}`,
        where: `Scene 24 subway tunnel`,
      });
    } else {
      const tr = trains[0];
      const railTopY = typeof tr.obj.userData?.railTopY === 'number' ? tr.obj.userData.railTopY : -8.36;
      const wheelDiff = Math.abs(tr.box.min.y - railTopY);
      if (wheelDiff > 0.12) {
        problems.push({
          code: 'ONE TRAIN',
          objectName: tr.obj.name || 'MetroExpressTrain',
          whatIsWrong: `train wheel bottom min.y=${tr.box.min.y.toFixed(2)} off rail height ${railTopY.toFixed(2)}`,
          where: fmtPos(tr.center),
        });
      }
    }
    if (tracks.length !== 1) {
      problems.push({
        code: 'ONE TRAIN',
        objectName: 'SubwayBallastedTrack',
        whatIsWrong: `expected 1 continuous rail track, found ${tracks.length}`,
        where: `Scene 24 subway tunnel`,
      });
    }
  }

  const resolvedCrowdCount = opts.crowdCount ?? inferredCrowdCount;
  if ((sceneId === 24 || sceneId === 27 || sceneId === 28) && resolvedCrowdCount <= 0) {
    problems.push({
      code: 'REALISM FLOOR',
      objectName: 'SceneCrowd',
      whatIsWrong: 'no active crowd characters detected in scene',
      where: `Scene ${sceneId}`,
    });
  }

  let skyVisibleInFrame = true;
  if (sceneId === 24 || sceneId === 27 || sceneId === 28) {
    const skyDomeObj = skyDomeObjs[0] ?? null;
    if (!skyDomeObj || !isEffectivelyVisible(skyDomeObj)) {
      skyVisibleInFrame = false;
      problems.push({
        code: 'REALISM FLOOR',
        objectName: skyDomeObj?.name || 'SkyDome',
        whatIsWrong: `freakish storm sky dome missing or hidden in Scene ${sceneId}`,
        where: `Scene ${sceneId}`,
      });
    } else {
      const geo = skyDomeObj.geometry as THREE.SphereGeometry;
      const radius = geo?.boundingSphere?.radius ?? 260;
      const skyWorldPos = new THREE.Vector3();
      skyDomeObj.getWorldPosition(skyWorldPos);
      const farNeeded = skyWorldPos.distanceTo(camera.position) + radius * 0.5;
      if (camera.far < farNeeded * 0.65) {
        skyVisibleInFrame = false;
        problems.push({
          code: 'REALISM FLOOR',
          objectName: skyDomeObj.name,
          whatIsWrong: `camera.far=${camera.far.toFixed(0)} clips sky dome (needs >= ${Math.ceil(farNeeded)})`,
          where: `Scene ${sceneId}`,
        });
      }
      // Verify upper center of viewport points above horizon into open sky/upper skyline
      const topRay = new THREE.Vector3(0, 0.55, 0.2).unproject(camera).sub(camera.position).normalize();
      if (topRay.y < 0.02 && activeProofCams.length === 0) {
        skyVisibleInFrame = false;
        problems.push({
          code: 'REALISM FLOOR',
          objectName: skyDomeObj.name,
          whatIsWrong: `camera pitched downward (topRay.y=${topRay.y.toFixed(2)}); storm sky not visible in upper frame`,
          where: `Scene ${sceneId}`,
        });
      }
    }
  }

  const geomProblemsCount = problems.length;
  const geometryPassed = geomProblemsCount === 0;

  // e. ASSETS check (Fail loud with exact missing filenames!)
  if (assets.status.failedFiles.length > 0) {
    for (const f of assets.status.failedFiles) {
      missingAssets.push(f.name);
      problems.push({
        code: 'ASSETS',
        objectName: f.name,
        whatIsWrong: f.reason || 'asset failed to load',
        where: 'AssetStore',
      });
    }
  }
  if (assets.status.hdriCount > 0) {
    problems.push({
      code: 'ASSETS',
      objectName: assets.status.hdriNames.join(', ') || 'HDR',
      whatIsWrong: 'unsupported .hdr asset loaded — JPG sky domes only',
      where: 'AssetStore',
    });
  }

  const pbrKeys = Object.keys(assets.pbrTextures).map((k) => k.toLowerCase());

  if (sceneId === 24) {
    const signKeys = assets.signTextures.map((s) => s.key);
    if (!assets.status.empireVideoName && !assets.status.brandTextureNames.empire) {
      missingAssets.push('empire-intro-v2.mp4');
      problems.push({
        code: 'ASSETS',
        objectName: 'empire-intro-v2.mp4',
        whatIsWrong: 'EMPIRE intro video missing (import raindrops-ALL-FILES-FLAT-v4-2026-12-15.zip)',
        where: 'Scene 24 (EMPIRE Hero Billboard)',
      });
    }
    if (!assets.status.argVideoName) {
      missingAssets.push('sign-arg-management-90s.mp4');
      problems.push({
        code: 'ASSETS',
        objectName: 'sign-arg-management-90s.mp4',
        whatIsWrong: 'ARG Management 90s video missing (import v4 zip)',
        where: 'Scene 24 (ARG Management Sign)',
      });
    }
    if (!signKeys.some((k) => k.includes('directed-by') || k.includes('jolaade'))) {
      missingAssets.push('sign-directed-by-jolaade-adeleye.png');
      problems.push({
        code: 'ASSETS',
        objectName: 'sign-directed-by-jolaade-adeleye.png',
        whatIsWrong: 'Director scoreboard face not imported (import v4 zip)',
        where: 'Scene 24 (DirectorCreditSign)',
      });
    }
    if (!signKeys.some((k) => k.includes('raindrops-in-the-night'))) {
      missingAssets.push('sign-raindrops-in-the-night.png');
      problems.push({
        code: 'ASSETS',
        objectName: 'sign-raindrops-in-the-night.png',
        whatIsWrong: 'Raindrops finale scoreboard face not imported (import v4 zip)',
        where: 'Scene 24 (RaindropsFinaleSign)',
      });
    }
    if (!signKeys.some((k) => k.includes('lottydarko') && !k.includes('written')) && !assets.status.brandTextureNames.lottydarko) {
      missingAssets.push('sign-lottydarko.png');
      problems.push({
        code: 'ASSETS',
        objectName: 'sign-lottydarko.png',
        whatIsWrong: 'lottydarko scoreboard face not imported (import v4 zip)',
        where: 'Scene 24 (LottydarkoCreditSign)',
      });
    }
    if (assets.status.dirtbikeCount === 0) {
      missingAssets.push('dirtbike-*.glb (v4 zip)');
      problems.push({
        code: 'ASSETS',
        objectName: 'dirtbike-*.glb',
        whatIsWrong: 'no dirtbike GLBs loaded yet (import raindrops-ALL-FILES-FLAT-v4-2026-12-15.zip)',
        where: 'Scene 24 (Dirt Bikes)',
      });
    }
    if (assets.status.crowdGlbCount === 0) {
      missingAssets.push('crowd-*.glb (v4 zip)');
      problems.push({
        code: 'ASSETS',
        objectName: 'crowd-*.glb',
        whatIsWrong: 'no crowd character GLBs loaded yet (import v4 zip)',
        where: 'Scene 24 (Crowd)',
      });
    }
    if (assets.status.skyCount === 0 || assets.status.pbrCount === 0) {
      missingAssets.push('raindrops-REALISM-ASSETS-FLAT-2026-12-16.zip');
      problems.push({
        code: 'ASSETS',
        objectName: 'raindrops-REALISM-ASSETS-FLAT-2026-12-16.zip',
        whatIsWrong: 'Realism Pack JPG sky dome / PBR facades / infra GLBs not imported yet',
        where: 'Scene 24 (Realism Pack)',
      });
    }

    // 14-map Express Subway PBR Texture Upgrade audit
    const missingTrainMaps: string[] = [];
    for (const file of TRAIN_PBR_REQUIRED_FILES) {
      const stem = file.replace(/\.(jpg|jpeg|png|ktx2)$/i, '');
      if (!pbrKeys.some((k) => k.includes(stem))) {
        missingTrainMaps.push(file);
        missingAssets.push(file);
      }
    }
    if (missingTrainMaps.length > 0) {
      problems.push({
        code: 'ASSETS',
        objectName: `Train/Tunnel 8K & 4K PBR (${missingTrainMaps.length}/14 missing)`,
        whatIsWrong: `missing ${missingTrainMaps.join(', ')}`,
        where: 'Scene 24 (Express Subway)',
      });
    }
  }

  if (sceneId === 26 && !assets.empireStudio.glb && !assets.empireStudio.maskImg && !assets.empireStudio.alphaImg) {
    missingAssets.push('empire-logo-3d.glb', 'empire-logo-mask-2048.png', 'empire-logo-alpha-2048.png');
    problems.push({
      code: 'ASSETS',
      objectName: 'empire-logo-3d.glb / empire-logo-mask-2048.png / empire-logo-alpha-2048.png',
      whatIsWrong: 'missing EMPIRE 3D Studio zip/GLB (import empire-3D-BLACK-STUDIO-FLAT-2026-12-16.zip + empire-logo-3d.glb)',
      where: 'Scene 26 (EMPIRE 3D)',
    });
  }

  if (sceneId === 27) {
    const missingStairs: string[] = [];
    if (assets.status.skyCount === 0) {
      missingStairs.push('sky-storm-overcast-kloofendal-skydome-4k.jpg');
    }
    if (assets.status.skylineCount === 0) {
      missingStairs.push('skyline-dark-night-manila.jpg');
    }
    for (const fid of ['009', '017', '013', '024a']) {
      if (!pbrKeys.some((k) => k.includes('facade') && k.includes(fid))) {
        missingStairs.push(`facade-*${fid}*.jpg`);
      }
    }
    if (!pbrKeys.some((k) => k.includes('asphalt') || k.includes('concrete'))) {
      missingStairs.push('tex-dark-asphalt-diffuse.jpg / tex-concrete-*.jpg');
    }
    if (assets.status.spriteCount === 0) {
      missingStairs.push('sprite-rain-streak-trace-01.png', 'sprite-red-glow-dark.png');
    }
    if (assets.status.crowdGlbCount === 0) {
      missingStairs.push('crowd-*.glb');
    }
    if (missingStairs.length > 0) {
      missingAssets.push(...missingStairs);
      problems.push({
        code: 'ASSETS',
        objectName: `UP THE STAIRS Realism Pack (${missingStairs.length} missing)`,
        whatIsWrong: `missing ${missingStairs.join(', ')}`,
        where: 'Scene 27 (UP THE STAIRS)',
      });
    }
  }

  if (sceneId === 28) {
    const missingLowrider: string[] = [];
    if (assets.status.skyCount === 0) missingLowrider.push('sky-storm-overcast-kloofendal-skydome-4k.jpg');
    for (const rf of ['tex-dark-asphalt-diffuse', 'tex-dark-asphalt-normal', 'tex-dark-asphalt-roughness']) {
      if (!pbrKeys.some((k) => k.includes(rf))) missingLowrider.push(`${rf}.jpg`);
    }
    if (!pbrKeys.some((k) => k.includes('facade-night-glass-009'))) missingLowrider.push('facade-night-glass-009-diffuse.jpg');
    if (!pbrKeys.some((k) => k.includes('facade-night-litwindows-017'))) missingLowrider.push('facade-night-litwindows-017-diffuse.jpg');
    if (assets.status.spriteCount === 0) missingLowrider.push('sprite-rain-streak-trace-01.png');
    if (assets.status.crowdGlbCount === 0) missingLowrider.push('crowd-*.glb');
    if (missingLowrider.length > 0) {
      missingAssets.push(...missingLowrider);
      problems.push({
        code: 'ASSETS',
        objectName: `Lowrider B-Roll Realism Pack (${missingLowrider.length} missing)`,
        whatIsWrong: `missing ${missingLowrider.join(', ')}`,
        where: 'Scene 28 (Lowrider B-Roll)',
      });
    }
  }

  const passed = problems.length === 0;
  const statusTag = passed ? 'PASS' : geometryPassed ? 'FAIL (MISSING ASSETS)' : 'FAIL';
  const signNote =
    sceneId === 24
      ? ` [hero:${signBreakdown.heroAndVenue} store:${signBreakdown.storefront} marquee:${signBreakdown.roofMarquee} ticker:${signBreakdown.roofSkyTicker} gantry:${signBreakdown.highwayGantry} elev:${signBreakdown.elevator}]`
      : '';
  const skyNote =
    sceneId === 24 || sceneId === 27 || sceneId === 28 ? ` sky:${skyVisibleInFrame ? 'OK' : 'HIDDEN'}` : '';
  const summaryLine = `SCENE ${sceneId} CHECK: ${statusTag} — crops:${cropsChecked} clips:${clipIntersections} signs:${signs.length}${signNote} bldgs:${buildings.length} trains:${trains.length} crowd:${resolvedCrowdCount}${skyNote} purple:${purpleHits} (${problems.length} issue${problems.length === 1 ? '' : 's'})`;
  const formattedLines = [
    summaryLine,
    ...problems.map((p) => `[FAIL] ${p.objectName} (${p.code}) — ${p.whatIsWrong} — ${p.where}`),
  ];

  if (passed) {
    console.log(summaryLine);
  } else {
    console.warn(formattedLines.join('\n'));
  }

  return {
    passed,
    geometryPassed,
    sceneId,
    problems,
    missingAssets,
    summaryLine,
    formattedLines,
    checkedAtMs: Date.now(),
    trainRideMetrics,
    stats: {
      buildings: buildings.length,
      signs: signs.length,
      signBreakdown,
      trains: trains.length,
      cropsChecked,
      clipIntersections,
      purpleHits,
      crowdCount: resolvedCrowdCount,
      skyVisibleInFrame,
    },
  };
}
