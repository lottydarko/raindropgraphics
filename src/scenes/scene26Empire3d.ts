import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, clamp01, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';

export const EMPIRE_CYCLE_SEC = 12.0;

interface PolyContour {
  pts: [number, number][];
  area: number;
  depth: number;
  parentIdx: number;
}

function signedArea(pts: [number, number][]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

function pointInPoly(px: number, py: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function rdpSimplify(pts: [number, number][], eps: number): [number, number][] {
  if (pts.length <= 4) return pts;
  const sqEps = eps * eps;
  const simplifySeg = (start: number, end: number, out: [number, number][]) => {
    let maxDistSq = 0;
    let maxIdx = start;
    const [ax, ay] = pts[start];
    const [bx, by] = pts[end];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;

    for (let i = start + 1; i < end; i++) {
      const [px, py] = pts[i];
      let dSq: number;
      if (lenSq < 1e-8) {
        dSq = (px - ax) * (px - ax) + (py - ay) * (py - ay);
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
        const cx = ax + t * dx;
        const cy = ay + t * dy;
        dSq = (px - cx) * (px - cx) + (py - cy) * (py - cy);
      }
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        maxIdx = i;
      }
    }
    if (maxDistSq > sqEps && maxIdx > start && maxIdx < end) {
      simplifySeg(start, maxIdx, out);
      out.push(pts[maxIdx]);
      simplifySeg(maxIdx, end, out);
    }
  };
  const out: [number, number][] = [pts[0]];
  simplifySeg(0, pts.length - 1, out);
  return out;
}

/**
 * Marching-squares closed contour extractor over padded binary image bitmap (`w x h`).
 * Recovers all outer islands AND inner holes/counters cleanly without self-intersections.
 */
function traceBinaryContours(bin: Uint8Array, w: number, h: number): [number, number][][] {
  // Edges encoded on pixel corners (0..w, 0..h): walk directed boundary segments around foreground pixels
  // Using mid-edge marching squares table for subpixel-smooth closed loops
  type Seg = [number, number, number, number];
  const segs: Seg[] = [];

  const at = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    return bin[y * w + x];
  };

  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const a = at(x, y);
      const b = at(x + 1, y);
      const c = at(x + 1, y + 1);
      const d = at(x, y + 1);
      const code = (a << 3) | (b << 2) | (c << 1) | d;
      if (code === 0 || code === 15) continue;

      const top: [number, number] = [x + 0.5, y];
      const right: [number, number] = [x + 1, y + 0.5];
      const bot: [number, number] = [x + 0.5, y + 1];
      const left: [number, number] = [x, y + 0.5];

      switch (code) {
        case 1: segs.push([left[0], left[1], bot[0], bot[1]]); break;
        case 2: segs.push([bot[0], bot[1], right[0], right[1]]); break;
        case 3: segs.push([left[0], left[1], right[0], right[1]]); break;
        case 4: segs.push([right[0], right[1], top[0], top[1]]); break;
        case 5:
          segs.push([left[0], left[1], top[0], top[1]]);
          segs.push([right[0], right[1], bot[0], bot[1]]);
          break;
        case 6: segs.push([bot[0], bot[1], top[0], top[1]]); break;
        case 7: segs.push([left[0], left[1], top[0], top[1]]); break;
        case 8: segs.push([top[0], top[1], left[0], left[1]]); break;
        case 9: segs.push([top[0], top[1], bot[0], bot[1]]); break;
        case 10:
          segs.push([top[0], top[1], right[0], right[1]]);
          segs.push([bot[0], bot[1], left[0], left[1]]);
          break;
        case 11: segs.push([top[0], top[1], right[0], right[1]]); break;
        case 12: segs.push([right[0], right[1], left[0], left[1]]); break;
        case 13: segs.push([right[0], right[1], bot[0], bot[1]]); break;
        case 14: segs.push([bot[0], bot[1], left[0], left[1]]); break;
      }
    }
  }

  const key = (x: number, y: number) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
  const adj = new Map<string, number[]>();
  for (let i = 0; i < segs.length; i++) {
    const k = key(segs[i][0], segs[i][1]);
    const list = adj.get(k);
    if (list) list.push(i);
    else adj.set(k, [i]);
  }

  const used = new Uint8Array(segs.length);
  const loops: [number, number][][] = [];

  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    const loop: [number, number][] = [];
    let cur = i;
    while (cur >= 0 && !used[cur]) {
      used[cur] = 1;
      const s = segs[cur];
      loop.push([s[0], s[1]]);
      const nk = key(s[2], s[3]);
      const candidates = adj.get(nk);
      let next = -1;
      if (candidates) {
        for (const c of candidates) {
          if (!used[c]) {
            next = c;
            break;
          }
        }
      }
      cur = next;
    }
    if (loop.length >= 6) {
      loops.push(loop);
    }
  }
  return loops;
}

/**
 * 26. EMPIRE 3D — Contour-Extruded Black Chrome 3D Studio Emblem in Pitch-Black Void
 *
 * Strictly traces the supplied studio contour mask/alpha (`empire-logo-mask-2048.png` /
 * `empire-logo-alpha-2048.png`), never falling back to a flat video plane or font E.
 */
export class Empire3dSimulation implements RoomSimulation {
  public readonly id = 26;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private logoPivot = new THREE.Group();
  private logoMesh: THREE.Mesh | null = null;
  private particlePoints: THREE.Points | null = null;
  private particleBasePos: Float32Array | null = null;
  private particleScatterPos: Float32Array | null = null;
  private keyStripLight!: THREE.DirectionalLight;

  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];

  private builtSourceKey = '';
  private loadErrorMsg: string | null = null;
  private capMat!: THREE.MeshPhysicalMaterial;
  private wallMat!: THREE.MeshStandardMaterial;

  public getLoadError(): string | null {
    return this.loadErrorMsg;
  }

  public init(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    _renderer: THREE.WebGLRenderer,
    assets: AssetStore,
  ): void {
    this.scene = scene;
    this.camRef = camera;
    this.origCamFar = camera.far;
    camera.far = 120;
    camera.fov = 42;
    camera.position.set(0, 0, 9.0);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();

    scene.background = new THREE.Color(0x000000);
    scene.fog = null;
    scene.add(this.root);

    this.logoPivot = new THREE.Group();
    this.logoPivot.name = 'Empire3DLogo';
    this.logoPivot.userData = {
      checkerRole: 'logo',
      supportType: 'aerial',
      heroLabel: 'EMPIRE',
    };
    this.root.add(this.logoPivot);

    // Black chrome / gunmetal caps + darker bevel walls
    this.capMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x181a1f,
        metalness: 0.94,
        roughness: 0.16,
        clearcoat: 0.92,
        clearcoatRoughness: 0.12,
        reflectivity: 0.95,
      }),
    );
    this.wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0b0c10,
        metalness: 0.88,
        roughness: 0.28,
      }),
    );

    // Studio key strip light (sweeping white reflection) + low neutral fill + dark blood-red rear rim lights
    this.root.add(new THREE.AmbientLight(0x16181c, 0.35));
    this.keyStripLight = new THREE.DirectionalLight(0xf6f8fc, 2.55);
    this.keyStripLight.position.set(-2.5, 6.5, 7.2);
    this.root.add(this.keyStripLight);

    const softFill = new THREE.DirectionalLight(0xc2c8d2, 0.32);
    softFill.position.set(0, -3.5, 5.5);
    this.root.add(softFill);

    const rimLeft = new THREE.DirectionalLight(0x82060e, 1.55);
    rimLeft.position.set(-6.5, 1.4, -4.8);
    this.root.add(rimLeft);

    const rimRight = new THREE.DirectionalLight(0x74060c, 1.45);
    rimRight.position.set(6.5, -1.0, -4.8);
    this.root.add(rimRight);

    this.syncAssets(assets);
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.syncAssets(assets);
  }

  private syncAssets(assets: AssetStore): void {
    const img = assets.empireStudio.maskImg ?? assets.empireStudio.alphaImg;
    const isMask = Boolean(assets.empireStudio.maskImg);
    const sourceName = (isMask ? assets.empireStudio.maskName : assets.empireStudio.alphaName) || '';
    const key = img ? `${sourceName}:${img.naturalWidth}x${img.naturalHeight}` : 'missing';
    if (key === this.builtSourceKey) return;
    this.builtSourceKey = key;

    if (this.logoMesh) {
      this.logoPivot.remove(this.logoMesh);
      this.logoMesh.geometry.dispose();
      this.logoMesh = null;
    }
    if (this.particlePoints) {
      this.logoPivot.remove(this.particlePoints);
      this.particlePoints.geometry.dispose();
      this.particlePoints = null;
    }

    if (!img) {
      this.loadErrorMsg =
        'EMPIRE 3D missing studio source: empire-logo-mask-2048.png / empire-logo-alpha-2048.png';
      console.error(`[FAIL] Empire3DLogo — ${this.loadErrorMsg}`);
      return;
    }

    try {
      this.buildExtrudedEmblemFromImage(img, isMask);
      this.loadErrorMsg = null;
    } catch (err) {
      this.loadErrorMsg = `Contour trace failed on ${sourceName}: ${String(err)}`;
      console.error(`[FAIL] Empire3DLogo — ${this.loadErrorMsg}`);
    }
  }

  private buildExtrudedEmblemFromImage(img: HTMLImageElement, isMask: boolean): void {
    const maxDim = 340;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const iw = Math.max(32, Math.round(img.naturalWidth * scale));
    const ih = Math.max(32, Math.round(img.naturalHeight * scale));
    const w = iw + 4;
    const h = ih + 4;

    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 2, 2, iw, ih);
    const data = ctx.getImageData(0, 0, w, h).data;

    const bin = new Uint8Array(w * h);
    const fgCoords: [number, number][] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const on = isMask ? data[idx] > 128 : data[idx + 3] > 128;
        if (on) {
          bin[y * w + x] = 1;
          fgCoords.push([x, h - y]);
        }
      }
    }

    const rawLoops = traceBinaryContours(bin, w, h);
    if (rawLoops.length === 0) {
      throw new Error('Zero closed contours detected in EMPIRE studio image');
    }

    // Flip Y so canvas top maps upward in Three.js Shape space, simplify smoothly
    const polys: PolyContour[] = [];
    for (const loop of rawLoops) {
      const flipped: [number, number][] = loop.map(([x, y]) => [x, h - y]);
      const simp = rdpSimplify(flipped, 0.72);
      if (simp.length < 3) continue;
      const area = Math.abs(signedArea(simp));
      if (area < 6.0) continue;
      polys.push({ pts: simp, area, depth: 0, parentIdx: -1 });
    }
    if (polys.length === 0) {
      throw new Error('All contours collapsed after simplification');
    }

    // Sort largest area first so strict containment nesting depth works cleanly
    polys.sort((a, b) => b.area - a.area);
    for (let i = 0; i < polys.length; i++) {
      const testPt = polys[i].pts[0];
      let depth = 0;
      let parentIdx = -1;
      for (let j = 0; j < i; j++) {
        if (pointInPoly(testPt[0], testPt[1], polys[j].pts)) {
          depth++;
          parentIdx = j;
        }
      }
      polys[i].depth = depth;
      polys[i].parentIdx = parentIdx;
    }

    // Even depth = solid outer THREE.Shape (CCW); odd depth = inner hole Path (CW)
    const shapeByIdx = new Map<number, THREE.Shape>();
    const shapes: THREE.Shape[] = [];
    for (let i = 0; i < polys.length; i++) {
      const p = polys[i];
      if (p.depth % 2 === 0) {
        let pts = p.pts.slice();
        if (signedArea(pts) < 0) pts.reverse();
        const shape = new THREE.Shape();
        shape.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) shape.lineTo(pts[k][0], pts[k][1]);
        shape.closePath();
        shapeByIdx.set(i, shape);
        shapes.push(shape);
      } else if (p.parentIdx >= 0) {
        const parentShape = shapeByIdx.get(p.parentIdx);
        if (parentShape) {
          let pts = p.pts.slice();
          if (signedArea(pts) > 0) pts.reverse();
          const hole = new THREE.Path();
          hole.moveTo(pts[0][0], pts[0][1]);
          for (let k = 1; k < pts.length; k++) hole.lineTo(pts[k][0], pts[k][1]);
          hole.closePath();
          parentShape.holes.push(hole);
        }
      }
    }

    if (shapes.length === 0) {
      throw new Error('No valid outer shapes constructed');
    }

    // Extrude with real meaningful depth (~7.5% of silhouette width) and crisp studio bevel
    const rawGeo = new THREE.ExtrudeGeometry(shapes, {
      depth: iw * 0.075,
      bevelEnabled: true,
      bevelThickness: iw * 0.011,
      bevelSize: iw * 0.0085,
      bevelSegments: 3,
      curveSegments: 4,
    });
    rawGeo.computeBoundingBox();
    const bb = rawGeo.boundingBox!;
    const cx = (bb.min.x + bb.max.x) * 0.5;
    const cy = (bb.min.y + bb.max.y) * 0.5;
    const cz = (bb.min.z + bb.max.z) * 0.5;
    const rawW = Math.max(1, bb.max.x - bb.min.x);
    const rawH = Math.max(1, bb.max.y - bb.min.y);

    // At camera z=9.0, fov=42deg -> vertical span = 6.91m; target ~66% frame height (~4.55m)
    const uniformScale = 4.55 / rawH;
    // Clamp width so wide emblem also never exceeds 76% of 16:9 viewport width (~9.3m)
    const finalScale = Math.min(uniformScale, 9.2 / rawW);

    rawGeo.translate(-cx, -cy, -cz);
    rawGeo.scale(finalScale, finalScale, finalScale);
    rawGeo.computeVertexNormals();
    this.trackGeo(rawGeo);

    this.logoMesh = new THREE.Mesh(rawGeo, [this.capMat, this.wallMat]);
    this.logoMesh.name = 'Empire3DExtrudedEmblem';
    this.logoPivot.add(this.logoMesh);

    // Build mask-sampled metallic/crimson atomization cloud for the 0..3.6s coalesce beat
    const pCount = Math.min(1800, Math.max(400, fgCoords.length));
    const basePos = new Float32Array(pCount * 3);
    const scatterPos = new Float32Array(pCount * 3);
    const colors = new Float32Array(pCount * 3);
    const step = Math.max(1, Math.floor(fgCoords.length / pCount));
    for (let i = 0; i < pCount; i++) {
      const [fx, fy] = fgCoords[(i * step) % fgCoords.length];
      const lx = (fx - cx) * finalScale;
      const ly = (fy - cy) * finalScale;
      const lz = ((i % 9) - 4) * 0.045;
      basePos[i * 3] = lx;
      basePos[i * 3 + 1] = ly;
      basePos[i * 3 + 2] = lz;

      const ang = i * 2.39996;
      const rad = 1.6 + ((i * 73) % 100) * 0.032;
      scatterPos[i * 3] = lx + Math.cos(ang) * rad;
      scatterPos[i * 3 + 1] = ly + Math.sin(ang) * rad * 0.72;
      scatterPos[i * 3 + 2] = lz + Math.sin(ang * 1.7) * 2.4;

      const isRim = i % 5 === 0;
      colors[i * 3] = isRim ? 0.62 : 0.72;
      colors[i * 3 + 1] = isRim ? 0.04 : 0.75;
      colors[i * 3 + 2] = isRim ? 0.06 : 0.80;
    }
    this.particleBasePos = basePos;
    this.particleScatterPos = scatterPos;
    const pGeo = this.trackGeo(new THREE.BufferGeometry());
    pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(scatterPos), 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const pMat = this.trackMat(
      new THREE.PointsMaterial({
        size: 0.055,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    this.particlePoints = new THREE.Points(pGeo, pMat);
    this.logoPivot.add(this.particlePoints);
  }

  public update(
    song: SongState,
    _dt: number,
    assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    this.syncAssets(assets);
    const cyc = ((song.time % EMPIRE_CYCLE_SEC) + EMPIRE_CYCLE_SEC) % EMPIRE_CYCLE_SEC;

    // 0.0..3.6s atomized coalesce into rigid black-chrome 3D emblem; 3.6..12.0s smooth majestic spin
    const form = smoothstep(0.4, 3.5, cyc);
    if (this.particlePoints && this.particleBasePos && this.particleScatterPos) {
      const posAttr = this.particlePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const disperse = 1.0 - form;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] = THREE.MathUtils.lerp(this.particleScatterPos[i], this.particleBasePos[i], form);
        arr[i + 1] = THREE.MathUtils.lerp(this.particleScatterPos[i + 1], this.particleBasePos[i + 1], form);
        arr[i + 2] = THREE.MathUtils.lerp(this.particleScatterPos[i + 2], this.particleBasePos[i + 2], form);
      }
      posAttr.needsUpdate = true;
      (this.particlePoints.material as THREE.PointsMaterial).opacity = disperse * 0.92;
      this.particlePoints.visible = disperse > 0.02;
    }

    if (this.logoMesh) {
      this.logoMesh.visible = form > 0.15;
    }

    // One rigid studio object transform: steady slow showcase yaw + gentle vertical breath
    const rotPhase = smoothstep(2.8, 4.0, cyc);
    this.logoPivot.rotation.y = THREE.MathUtils.lerp(-0.22, Math.sin((cyc - 3.6) * 0.55) * 0.48, rotPhase);
    this.logoPivot.rotation.x = Math.sin(song.time * 0.45) * 0.04;
    this.logoPivot.position.y = Math.sin(song.time * 0.9) * 0.05;

    // Sweep soft key strip light so specular travels continuously across bevels
    if (this.keyStripLight) {
      this.keyStripLight.position.set(
        Math.sin(song.time * 0.72) * 5.2,
        6.2 + Math.cos(song.time * 0.48) * 1.4,
        7.2,
      );
    }

    if (this.camRef) {
      this.camRef.position.set(Math.sin(song.time * 0.35) * 0.25, Math.cos(song.time * 0.42) * 0.14, 9.0);
      this.camRef.lookAt(0, 0, 0);
    }

    return {
      cameraOverride: true,
      focusDistance: 9.0,
      aperture: 0.02,
      exposure: 1.06,
      starburstBoost: 0,
    };
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposableGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposableMats.push(m);
    return m;
  }

  public dispose(): void {
    if (this.camRef) {
      this.camRef.far = this.origCamFar;
      this.camRef.updateProjectionMatrix();
    }
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
  }
}
