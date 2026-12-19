import * as THREE from 'three';
import * as fs from 'node:fs';
import * as path from 'node:path';

// Minimal headless browser/canvas mocks
const noop = () => {};
const gradientStub = () => ({ addColorStop: noop });
const makeCtx = () =>
  new Proxy(
    {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      font: '12px sans-serif',
      textAlign: 'center',
      textBaseline: 'middle',
      globalAlpha: 1,
      createLinearGradient: gradientStub,
      createRadialGradient: gradientStub,
      createImageData: (w: number, h: number) => ({
        data: new Uint8ClampedArray(Math.max(4, w * h * 4)),
        width: w,
        height: h,
      }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(Math.max(4, w * h * 4)),
      }),
    } as Record<string, unknown>,
    {
      get(target, prop: string) {
        if (prop in target) return target[prop];
        return noop;
      },
    },
  );

const g = globalThis as Record<string, unknown>;
g.window = g;
g.self = g;
g.document = {
  fonts: { ready: Promise.resolve() },
  createElement: () => ({
    width: 512,
    height: 512,
    style: {},
    getContext: makeCtx,
    addEventListener: noop,
    removeEventListener: noop,
  }),
  body: { appendChild: noop, removeChild: noop },
};
g.HTMLCanvasElement = class {};
g.HTMLVideoElement = class {};
g.ImageData = class {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(data: Uint8ClampedArray, w: number, h: number) {
    this.data = data;
    this.width = w;
    this.height = h;
  }
};

import { AssetStore } from './src/engine/AssetStore';
import { evaluateSongState } from './src/engine/songMap';
import { RaindropsIntroSimulation, INTRO_CYCLE_SEC } from './src/scenes/scene24Intro';
import { Empire3dSimulation, EMPIRE_CYCLE_SEC } from './src/scenes/scene26Empire3d';
import { TakeTheStairsSimulation, STAIRS_CYCLE_SEC } from './src/scenes/scene27TakeTheStairs';
import { LowriderBrollSimulation, LOWRIDER_CYCLE_SEC } from './src/scenes/scene28LowriderBroll';
import { RealismCheckResult, runRealismCheck } from './src/engine/realismChecker';
import {
  buildProjectBlueprintMarkdown,
  buildProjectBlueprintPayload,
} from './src/engine/blueprintExport';

const mockRenderer = {
  capabilities: { getMaxAnisotropy: () => 4 },
  extensions: { has: () => false },
  getContext: () => ({ getParameter: () => 'MockGL' }),
  getPixelRatio: () => 1,
} as unknown as THREE.WebGLRenderer;

async function main() {
  const assets = new AssetStore();
  const checks: Record<number, RealismCheckResult> = {};

  // --- SCENE 24 INTRO ---
  {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(44, 4 / 3, 0.25, 960);
    const sim = new RaindropsIntroSimulation();
    sim.init(scene, cam, mockRenderer, assets, false);
    sim.update(evaluateSongState(18), 1 / 24, assets);
    // Check monotonic -Z during street/subway/stage transitions (after lobby exit t=4.2..39)
    let prevZ = Infinity;
    let maxReverseJump = 0;
    for (let t = 4.5; t <= INTRO_CYCLE_SEC - 1.0; t += 0.5) {
      sim.update(evaluateSongState(t), 0.5, assets);
      if (cam.position.z > prevZ + 0.1) {
        const dz = cam.position.z - prevZ;
        console.log(`  [S24 reverseZ] t=${t.toFixed(1)}s prevZ=${prevZ.toFixed(2)} -> curZ=${cam.position.z.toFixed(2)} (+${dz.toFixed(2)})`);
        maxReverseJump = Math.max(maxReverseJump, dz);
      }
      prevZ = cam.position.z;
    }
    sim.update(evaluateSongState(39.8), 1 / 24, assets);
    const res = runRealismCheck({
      scene,
      camera: cam,
      assets,
      sceneId: 24,
      trainRideMetrics: sim.getTrainRideMetrics(),
      crowdCount: sim.getCrowdCount(),
    });
    checks[24] = res;
    console.log('[S24]', res.summaryLine, '| reverseZ:', maxReverseJump.toFixed(3), '| trainDist:', sim.getTrainRideMetrics().travelMeters.toFixed(1));
    sim.dispose();
  }

  // --- SCENE 26 EMPIRE 3D ---
  {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(42, 4 / 3, 0.25, 120);
    const sim = new Empire3dSimulation();
    sim.init(scene, cam, mockRenderer, assets);
    const zs: number[] = [];
    for (const t of [1.5, 4.0, 7.2]) {
      sim.update(evaluateSongState(t), 1 / 24, assets);
      zs.push(Number(cam.position.z.toFixed(3)));
    }
    const res = runRealismCheck({ scene, camera: cam, assets, sceneId: 26 });
    checks[26] = res;
    console.log('[S26]', res.summaryLine, '| cycleSec:', EMPIRE_CYCLE_SEC, '| dollyZ samples:', zs.join('->'));
    sim.dispose();
  }

  // --- SCENE 27 UP THE STAIRS ---
  {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(48, 4 / 3, 0.25, 420);
    const sim = new TakeTheStairsSimulation();
    sim.init(scene, cam, mockRenderer, assets);
    sim.update(evaluateSongState(6.0), 1 / 24, assets); // mid-climb
    const midTopRay = new THREE.Vector3(0, 0.55, 0.2).unproject(cam).sub(cam.position).normalize().y;
    sim.update(evaluateSongState(22.0), 1 / 24, assets); // rooftop hold
    const topRay = new THREE.Vector3(0, 0.55, 0.2).unproject(cam).sub(cam.position).normalize().y;
    const res = runRealismCheck({ scene, camera: cam, assets, sceneId: 27, crowdCount: sim.getCrowdCount() });
    checks[27] = res;
    console.log('[S27]', res.summaryLine, '| cycleSec:', STAIRS_CYCLE_SEC, '| midTopRayY:', midTopRay.toFixed(3), 'holdTopRayY:', topRay.toFixed(3));
    sim.dispose();
  }

  // --- SCENE 28 LOWRIDER B-ROLL ---
  {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(42, 4 / 3, 0.25, 420);
    const sim = new LowriderBrollSimulation();
    sim.init(scene, cam, mockRenderer, assets);
    sim.update(evaluateSongState(0.0), 1 / 24, assets);
    const pos0 = cam.position.clone();
    sim.update(evaluateSongState(LOWRIDER_CYCLE_SEC), 1 / 24, assets);
    const seamDelta = cam.position.distanceTo(pos0);
    sim.update(evaluateSongState(22.8), 1 / 24, assets); // Computer Screen ending
    const proof = sim.getProofStatus();
    const res = runRealismCheck({ scene, camera: cam, assets, sceneId: 28, crowdCount: sim.getCrowdCount() });
    checks[28] = res;
    console.log('[S28]', res.summaryLine, '| seamDelta:', seamDelta.toFixed(4), '| boxGeoInCars:', proof.boxGeometryPartsInCars);
    sim.dispose();
  }

  // Write synchronized static 14-section blueprint files to /public/
  const md = buildProjectBlueprintMarkdown(assets.status, checks[24], checks, checks[24].trainRideMetrics);
  const payload = buildProjectBlueprintPayload(assets.status, checks[24], checks, checks[24].trainRideMetrics);
  fs.writeFileSync(path.join(process.cwd(), 'public/raindrops-blueprint.md'), md, 'utf8');
  fs.writeFileSync(path.join(process.cwd(), 'public/raindrops-blueprint.json'), JSON.stringify(payload, null, 2), 'utf8');
  console.log('[BLUEPRINT]', `md=${md.split('\n').length} lines (${md.length} bytes), json=${JSON.stringify(payload).length} bytes`);

  const allGeomPassed = [24, 26, 27, 28].every((id) => checks[id]?.geometryPassed);
  const allPurpleZero = [24, 26, 27, 28].every((id) => checks[id]?.stats.purpleHits === 0);
  if (!allGeomPassed || !allPurpleZero) {
    console.error('VERIFICATION FAILED:', JSON.stringify(checks, null, 2));
    process.exit(1);
  }
  assets.dispose();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
