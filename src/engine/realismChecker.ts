import * as THREE from 'three';
import { AssetStore } from './AssetStore';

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

export interface RealismCheckResult {
  passed: boolean;
  sceneId: number;
  problems: RealismCheckProblem[];
  summaryLine: string;
  formattedLines: string[];
  checkedAtMs: number;
  stats: {
    buildings: number;
    signs: number;
    trains: number;
    cropsChecked: number;
    purpleHits: number;
  };
}

function fmtPos(v: THREE.Vector3): string {
  return `(${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)})`;
}

function isPurpleOrPinkHex(c: THREE.Color): boolean {
  // Normalized sRGB components catch lavender, violet, purple, hot pink, and magenta washes
  const srgb = c.clone().convertLinearToSRGB();
  const r = srgb.r;
  const g = srgb.g;
  const b = srgb.b;
  if (Math.max(r, g, b) < 0.04) return false;
  // Purple/violet: both blue and red substantially exceed green
  const isVioletPurple = b > g * 1.28 + 0.045 && r > g * 1.12 + 0.035 && b >= r * 0.72;
  // Hot pink / neon magenta: high red + blue significantly > green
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

export function runRealismCheck(opts: {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  assets: AssetStore;
  sceneId: number;
  proofCameras?: ProofCameraSpec[];
}): RealismCheckResult {
  const { scene, camera, assets, sceneId, proofCameras } = opts;
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const problems: RealismCheckProblem[] = [];
  const buildings: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3 }[] = [];
  const signs: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3; role: string }[] = [];
  const trains: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3 }[] = [];
  const tracks: THREE.Object3D[] = [];
  const groundedObjects: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3; expectedY: number }[] = [];

  let purpleHits = 0;

  scene.traverse((obj) => {
    const role = obj.userData?.checkerRole as string | undefined;

    // Check lights for purple/pink tints (check REALISM FLOOR across whole scene)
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
        // Check texture rotation for buildings/signs/billboards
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

    if (!role) return;

    if (role === 'building') {
      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      buildings.push({ obj, box, center });

      // Building realism: must have lit windows + facade texture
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

      // Building UV upright verification on vertical faces
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const pos = mesh.geometry?.attributes?.position as THREE.BufferAttribute | undefined;
        const norm = mesh.geometry?.attributes?.normal as THREE.BufferAttribute | undefined;
        const uv = mesh.geometry?.attributes?.uv as THREE.BufferAttribute | undefined;
        if (pos && norm && uv && obj.scale.y > 0) {
          let badVerticalUv = false;
          let minVy = Infinity;
          let maxVy = -Infinity;
          let uvSpanV = 0;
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
          uvSpanV = maxVy - minVy;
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

      // Grounding check for buildings (ground y=0 or explicit setback roof y=expectedFloorY)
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
    } else if (role === 'prop' && obj.userData?.supportType === 'grounded') {
      const box = new THREE.Box3().setFromObject(obj);
      const center = box.getCenter(new THREE.Vector3());
      const expectedY = typeof obj.userData?.expectedFloorY === 'number' ? obj.userData.expectedFloorY : 0;
      groundedObjects.push({ obj, box, center, expectedY });
    }
  });

  // Check scene fog for purple wash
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
        problems.push({
          code: 'CLIP',
          objectName: s.obj.name || 'Sign',
          whatIsWrong: `intersects building ${b.obj.name || 'Building'}`,
          where: `${fmtPos(s.center)} overlaps ${fmtPos(b.center)}`,
        });
      }
      // Also ensure billboards are not mounted mid-facade over lit windows (must be above roofline or offset away)
      if (s.role === 'billboard') {
        const overlapsXZ =
          s.box.max.x > b.box.min.x + 0.1 &&
          s.box.min.x < b.box.max.x - 0.1 &&
          s.box.max.z > b.box.min.z - 5.5 &&
          s.box.min.z < b.box.max.z + 5.5;
        const midWindowY = s.box.min.y < b.box.max.y - 1.5 && s.box.max.y > b.box.min.y + 4.0;
        if (overlapsXZ && midWindowY && s.center.distanceTo(b.center) < Math.max(b.box.max.x - b.box.min.x, b.box.max.z - b.box.min.z) * 0.75) {
          // If it sits right in front of windows on the building instead of cantilevered out or above roofline
          const gapZ = Math.max(b.box.min.z - s.box.max.z, s.box.min.z - b.box.max.z);
          if (gapZ < 1.2 && s.box.min.y < b.box.max.y - 0.2) {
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

  // g. GROUNDING check for grounded props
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

  // b. CROP: Verify hero & framed signs fit inside camera frame without cut-off edges
  let cropsChecked = 0;
  const checkSignInCamera = (s: { obj: THREE.Object3D; box: THREE.Box3; center: THREE.Vector3 }, cam: THREE.PerspectiveCamera, label: string, required: boolean) => {
    if (!isEffectivelyVisible(s.obj)) return;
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
    const inCentralView = Math.abs(centerNdc.x) <= 0.72 && Math.abs(centerNdc.y) <= 0.72 && centerNdc.z >= -1 && centerNdc.z <= 1;
    if (!required && !inCentralView) return;

    cropsChecked++;
    const corners = boxCorners(s.box);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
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

  if (proofCameras && proofCameras.length > 0) {
    for (const pc of proofCameras) {
      for (const s of signs) {
        const name = s.obj.name || '';
        const labelText = String(s.obj.userData?.heroLabel || '');
        const isTarget = pc.targetNames.some((t) => name.includes(t) || labelText.includes(t));
        if (isTarget) {
          checkSignInCamera(s, pc.camera, pc.label, true);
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

  // d. ONE TRAIN check (Scene 24)
  if (sceneId === 24) {
    if (trains.length !== 1) {
      problems.push({
        code: 'ONE TRAIN',
        objectName: 'MetroExpressTrain',
        whatIsWrong: `expected exactly 1 train on track, found ${trains.length}`,
        where: `Scene 24 elevated viaduct`,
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
        where: `Scene 24 elevated viaduct`,
      });
    }
  }

  // e. ASSETS check
  if (assets.status.failedFiles.length > 0) {
    for (const f of assets.status.failedFiles) {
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
      whatIsWrong: 'unsupported .hdr asset loaded',
      where: 'AssetStore',
    });
  }
  if (sceneId === 26 && !assets.empireStudio.glb && !assets.empireStudio.maskImg && !assets.empireStudio.alphaImg) {
    problems.push({
      code: 'ASSETS',
      objectName: 'empire-logo-3d.glb / empire-logo-mask-2048.png / empire-logo-alpha-2048.png',
      whatIsWrong: 'missing EMPIRE studio 3D GLB or alpha/mask shape authority',
      where: 'Scene 26 (EMPIRE 3D)',
    });
  }

  const passed = problems.length === 0;
  const summaryLine = `REALISM CHECK: ${passed ? 'PASS' : 'FAIL'} (${problems.length} ${problems.length === 1 ? 'problem' : 'problems'})`;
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
    sceneId,
    problems,
    summaryLine,
    formattedLines,
    checkedAtMs: Date.now(),
    stats: {
      buildings: buildings.length,
      signs: signs.length,
      trains: trains.length,
      cropsChecked,
      purpleHits,
    },
  };
}
