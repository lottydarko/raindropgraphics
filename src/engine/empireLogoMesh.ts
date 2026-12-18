import * as THREE from 'three';
import { AssetStore } from './AssetStore';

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

function traceBinaryContours(bin: Uint8Array, w: number, h: number): [number, number][][] {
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

function extrudeFromBitmapCanvas(
  cv: HTMLCanvasElement,
  isMask: boolean,
  frontMat: THREE.Material,
  sideMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group | null {
  const w = cv.width;
  const h = cv.height;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  const data = ctx.getImageData(0, 0, w, h).data;
  const bin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const on = isMask ? data[idx] > 128 : data[idx + 3] > 128;
      if (on) bin[y * w + x] = 1;
    }
  }
  const rawLoops = traceBinaryContours(bin, w, h);
  if (rawLoops.length === 0) return null;

  const polys: PolyContour[] = [];
  for (const loop of rawLoops) {
    const flipped: [number, number][] = loop.map(([x, y]) => [x, h - y]);
    const simp = rdpSimplify(flipped, 0.72);
    if (simp.length < 3) continue;
    const area = Math.abs(signedArea(simp));
    if (area < 6.0) continue;
    polys.push({ pts: simp, area, depth: 0, parentIdx: -1 });
  }
  if (polys.length === 0) return null;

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

  const shapeByIdx = new Map<number, THREE.Shape>();
  const shapes: THREE.Shape[] = [];
  for (let i = 0; i < polys.length; i++) {
    const p = polys[i];
    if (p.depth % 2 === 0) {
      const pts = p.pts.slice();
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
        const pts = p.pts.slice();
        if (signedArea(pts) > 0) pts.reverse();
        const hole = new THREE.Path();
        hole.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) hole.lineTo(pts[k][0], pts[k][1]);
        hole.closePath();
        parentShape.holes.push(hole);
      }
    }
  }
  if (shapes.length === 0) return null;

  const iw = w - 4;
  const rawGeo = new THREE.ExtrudeGeometry(shapes, {
    depth: iw * 0.088,
    bevelEnabled: true,
    bevelThickness: iw * 0.013,
    bevelSize: iw * 0.010,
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
  const finalScale = Math.min(3.8 / rawH, 6.4 / rawW);
  rawGeo.translate(-cx, -cy, -cz);
  rawGeo.scale(finalScale, finalScale, finalScale);
  rawGeo.computeVertexNormals();
  trackGeo(rawGeo);

  const mesh = new THREE.Mesh(rawGeo, [frontMat, sideMat]);
  mesh.name = 'EmpireRooftopEmblemMesh';
  const wrap = new THREE.Group();
  wrap.add(mesh);
  return wrap;
}

/**
 * Builds the still monumental 3D EMPIRE logo sculpture from imported studio GLB/mask/alpha,
 * or a crisp high-contrast architectural 3D extruded emblem + EMPIRE wordmark fallback.
 */
export function buildStillEmpireLogoModel(
  assets: AssetStore,
  frontMat: THREE.Material,
  sideMat: THREE.Material,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): THREE.Group {
  const glbModel = assets.empireStudio.glb;
  if (glbModel) {
    const cloned = glbModel.scene.clone(true);
    cloned.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(cloned);
    if (!rawBox.isEmpty()) {
      const rawSize = new THREE.Vector3();
      const rawCenter = new THREE.Vector3();
      rawBox.getSize(rawSize);
      rawBox.getCenter(rawCenter);
      const scale = Math.min(3.8 / Math.max(0.01, rawSize.y), 6.4 / Math.max(0.01, rawSize.x));
      const wrap = new THREE.Group();
      cloned.position.sub(rawCenter);
      cloned.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.material = frontMat;
        }
      });
      wrap.add(cloned);
      wrap.scale.setScalar(scale);
      return wrap;
    }
  }

  const img = assets.empireStudio.maskImg ?? assets.empireStudio.alphaImg;
  const isMask = Boolean(assets.empireStudio.maskImg);
  if (img) {
    const maxDim = 320;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const iw = Math.max(32, Math.round(img.naturalWidth * scale));
    const ih = Math.max(32, Math.round(img.naturalHeight * scale));
    const cv = document.createElement('canvas');
    cv.width = iw + 4;
    cv.height = ih + 4;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 2, 2, iw, ih);
    const built = extrudeFromBitmapCanvas(cv, isMask, frontMat, sideMat, trackGeo);
    if (built) return built;
  }

  // Fallback sculpted architectural 3D emblem + circular monogram + EMPIRE block wordmark
  const cv = document.createElement('canvas');
  cv.width = 480;
  cv.height = 290;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, cv.width, cv.height);

  // Upper circular crown ring emblem
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 15;
  ctx.beginPath();
  ctx.arc(240, 92, 66, 0, Math.PI * 2);
  ctx.stroke();

  // Bold crown E monogram inside circle
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(202, 56, 76, 15);
  ctx.fillRect(202, 85, 62, 14);
  ctx.fillRect(202, 113, 76, 15);
  ctx.fillRect(202, 56, 16, 72);

  // Architectural EMPIRE wordmark bar
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 84px "Arial Black", Impact, sans-serif';
  ctx.fillText('EMPIRE', 240, 224, 440);

  const fallback = extrudeFromBitmapCanvas(cv, true, frontMat, sideMat, trackGeo);
  if (fallback) return fallback;

  // Ultimate minimal geometric crest if canvas context fails
  const g = new THREE.Group();
  const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 1.4, 0.5)), frontMat);
  g.add(base);
  return g;
}
