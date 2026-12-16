import * as THREE from 'three';
import { RoomSimulation, LensSettings } from '../engine/RoomStage';
import { SongState, smoothstep } from '../engine/songMap';
import { AssetStore } from '../engine/AssetStore';
import { CameraMode } from '../engine/cinematicDirector';

export const EMPIRE_CYCLE_SEC = 12.0;

interface PolyContour {
  pts: [number, number][];
  area: number;
  depth: number;
  parentIdx: number;
}

interface DripInstance {
  group: THREE.Group;
  stem: THREE.Mesh;
  bead: THREE.Mesh | null;
  baseLen: number;
  phase: number;
  speed: number;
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
 * 26. EMPIRE 3D — Rigid 3D Dark Satin-Red Wet Bloody Paint Sculpture over Deep Red Backing
 *
 * Keeps the exact whole EMPIRE emblem + wordmark as ONE rigid 3D object (`empire-logo-3d.glb`
 * primary, with contour-extruded alpha/mask support) with smooth 3D rotation, light camera bob,
 * deep blood-red studio cyclorama backing, glossy legible bevel edges, and viscous downward paint
 * drips originating strictly from bottom silhouette edges so they never cover or crop the logo.
 */
export class Empire3dSimulation implements RoomSimulation {
  public readonly id = 26;

  private scene!: THREE.Scene;
  private root = new THREE.Group();
  private logoPivot = new THREE.Group();
  private logoModelGroup: THREE.Group | null = null;
  private dripGroup: THREE.Group | null = null;
  private drips: DripInstance[] = [];
  private sharedDripStemGeo!: THREE.LatheGeometry;
  private sharedBeadGeo!: THREE.SphereGeometry;

  private keyStripLight!: THREE.DirectionalLight;
  private kickerLight!: THREE.DirectionalLight;
  private camRef: THREE.PerspectiveCamera | null = null;
  private origCamFar = 120;

  private disposableGeos: THREE.BufferGeometry[] = [];
  private disposableMats: THREE.Material[] = [];

  private builtSourceKey = '';
  private loadErrorMsg: string | null = null;
  private capMat!: THREE.MeshPhysicalMaterial;
  private wallMat!: THREE.MeshPhysicalMaterial;
  private dripMat!: THREE.MeshPhysicalMaterial;
  private readonly wetUniforms = {
    uTime: { value: 0 },
  };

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
    camera.position.set(0, 0, 9.2);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();

    // Rich deep oxblood/crimson studio backdrop (zero purple, zero flat card)
    scene.background = new THREE.Color(0x160103);
    scene.fog = null;
    scene.add(this.root);

    this.buildDeepRedBacking();
    this.buildSharedDripGeometries();

    this.logoPivot = new THREE.Group();
    this.logoPivot.name = 'Empire3DLogo';
    this.logoPivot.userData = {
      checkerRole: 'logo',
      supportType: 'aerial',
      heroLabel: 'EMPIRE',
    };
    this.root.add(this.logoPivot);

    // Dark satin blood-red primary finish + wet dripping lacquer & crisp glossy edges (no front white blowout)
    this.capMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x520408,
        metalness: 0.06,
        roughness: 0.54,
        clearcoat: 0.38,
        clearcoatRoughness: 0.24,
        ior: 1.54,
        reflectivity: 0.78,
        specularIntensity: 0.75,
        specularColor: new THREE.Color(0xffb8b0),
        envMapIntensity: 0.28,
      }),
    );
    this.applyWetBloodPaintShader(this.capMat, 1.25);

    // Extruded walls & bevel edges: glossy dark crimson wet paint for crisp separation
    this.wallMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x62050a,
        metalness: 0.16,
        roughness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        ior: 1.6,
        reflectivity: 0.98,
        specularIntensity: 1.0,
        specularColor: new THREE.Color(0xffe0da),
        envMapIntensity: 1.15,
      }),
    );
    this.applyWetBloodPaintShader(this.wallMat, 1.55);

    // Liquid dark-blood hanging drip material (mirror-wet clearcoat over rich crimson core)
    this.dripMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x5a0308,
        emissive: new THREE.Color(0x140001),
        metalness: 0.05,
        roughness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        ior: 1.58,
        reflectivity: 0.98,
        specularIntensity: 1.0,
        specularColor: new THREE.Color(0xffd2cc),
        envMapIntensity: 1.15,
      }),
    );

    // Studio grazing strip lighting angled off-axis to catch bevel edges & wet drips without blowing out front faces
    this.root.add(new THREE.AmbientLight(0x460508, 0.92));

    this.keyStripLight = new THREE.DirectionalLight(0xffeae4, 1.85);
    this.keyStripLight.position.set(-6.4, 5.2, 2.8);
    this.root.add(this.keyStripLight);

    this.kickerLight = new THREE.DirectionalLight(0xf6d4ce, 1.45);
    this.kickerLight.position.set(6.4, -2.2, 3.0);
    this.root.add(this.kickerLight);

    const crimsonFill = new THREE.DirectionalLight(0xaa0b14, 1.05);
    crimsonFill.position.set(-1.8, -1.0, 5.4);
    this.root.add(crimsonFill);

    const topCrownLight = new THREE.DirectionalLight(0xffdcd4, 1.25);
    topCrownLight.position.set(0.2, 7.6, -0.5);
    this.root.add(topCrownLight);

    const rimLeft = new THREE.DirectionalLight(0xde0c17, 2.55);
    rimLeft.position.set(-6.8, 2.0, -4.2);
    this.root.add(rimLeft);

    const rimRight = new THREE.DirectionalLight(0xcc0a14, 2.45);
    rimRight.position.set(6.8, -1.5, -4.2);
    this.root.add(rimRight);

    this.syncAssets(assets);
  }

  private buildDeepRedBacking(): void {
    const domeGeo = this.trackGeo(new THREE.SphereGeometry(28, 48, 32));
    const domeMat = this.trackMat(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTime: this.wetUniforms.uTime,
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            // Center rich deep blood-crimson radial studio cove behind logo, fading to dark oxblood edges
            float radial = clamp(length(d.xy * vec2(0.86, 1.08)), 0.0, 1.0);
            float halo = exp(-radial * radial * 3.1);
            float midGlow = exp(-radial * radial * 1.15);
            float fold = sin(d.x * 6.0 + uTime * 0.14) * cos(d.y * 4.5 - uTime * 0.1) * 0.008;

            vec3 edgeCol = vec3(0.042, 0.002, 0.003);
            vec3 midCol = vec3(0.145, 0.006, 0.008);
            vec3 coreCol = vec3(0.285, 0.012, 0.016);

            vec3 col = mix(edgeCol, midCol, midGlow);
            col = mix(col, coreCol, halo * 0.85) + vec3(fold, 0.0, 0.0);
            gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
          }
        `,
      }),
    );
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.name = 'EmpireDeepRedBackdrop';
    this.root.add(dome);
  }

  private buildSharedDripGeometries(): void {
    // Sculpted viscous paint drip profile from wide flared meniscus at y=0 down to rounded droplet bulb at y=-1
    const profile: THREE.Vector2[] = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(1.85, 0.0),
      new THREE.Vector2(1.26, -0.075),
      new THREE.Vector2(0.70, -0.19),
      new THREE.Vector2(0.42, -0.37),
      new THREE.Vector2(0.36, -0.58),
      new THREE.Vector2(0.58, -0.78),
      new THREE.Vector2(0.84, -0.89),
      new THREE.Vector2(0.70, -0.96),
      new THREE.Vector2(0.34, -0.992),
      new THREE.Vector2(0.0, -1.0),
    ];
    this.sharedDripStemGeo = this.trackGeo(new THREE.LatheGeometry(profile, 18));
    this.sharedDripStemGeo.computeVertexNormals();

    this.sharedBeadGeo = this.trackGeo(new THREE.SphereGeometry(1.0, 14, 12));
  }

  private applyWetBloodPaintShader(mat: THREE.MeshPhysicalMaterial, edgeBoost: number): void {
    mat.customProgramCacheKey = () => `empire_wet_blood_v2_${edgeBoost.toFixed(2)}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.wetUniforms.uTime;
      shader.uniforms.uEdgeBoost = { value: edgeBoost };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute vec3 aLogoPos;
           varying vec3 vLogoPos;
           varying vec3 vLogoNorm;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vLogoPos = aLogoPos;
           vLogoNorm = normalize(objectNormal);`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uTime;
           uniform float uEdgeBoost;
           varying vec3 vLogoPos;
           varying vec3 vLogoNorm;

           float computeWetDripMask(vec3 p, float t) {
             float c1 = sin(p.x * 4.8 + cos(p.z * 7.0) * 0.65);
             float c2 = sin(p.x * 12.6 + 1.35 + sin(p.y * 1.45) * 0.42);
             float c3 = sin(p.x * 24.7 - 0.7);
             float col = smoothstep(0.24, 0.84, c1 * 0.48 + c2 * 0.35 + c3 * 0.17 + 0.38);
             float flow = 0.64 + 0.36 * sin(p.y * 4.2 + t * 0.72 + c2 * 2.4);
             float lower = smoothstep(1.9, -1.65, p.y);
             return clamp(col * flow * (0.64 + 0.44 * lower), 0.0, 1.0);
           }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float wetColMask = computeWetDripMask(vLogoPos, uTime);
           float bevelColCatch = smoothstep(0.20, 0.78, 1.0 - abs(vLogoNorm.z));
           // Wet rivulets deepen to dark glossy blood crimson; bevel contours lift clearly for readability
           diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.24, 0.24), wetColMask * 0.62);
           diffuseColor.rgb += vec3(0.085, 0.005, 0.006) * bevelColCatch * uEdgeBoost;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float wetMask = computeWetDripMask(vLogoPos, uTime);
           float bevelEdge = smoothstep(0.20, 0.76, 1.0 - abs(vLogoNorm.z));
           roughnessFactor = clamp(roughnessFactor, 0.04, 0.90);
           // Wet paint trails & beveled contours turn mirror-wet over the satin paint body
           roughnessFactor = mix(roughnessFactor, 0.055, wetMask * 0.88);
           roughnessFactor = mix(roughnessFactor, 0.075, bevelEdge * 0.82);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           float wetRelief = computeWetDripMask(vLogoPos, uTime);
           vec3 dPosX = dFdx( vViewPosition );
           vec3 dPosY = dFdy( vViewPosition );
           float dHx = dFdx( wetRelief );
           float dHy = dFdy( wetRelief );
           vec3 r1 = cross( dPosY, normal );
           vec3 r2 = cross( normal, dPosX );
           float det = dot( dPosX, r1 );
           if ( abs( det ) > 1e-6 ) {
             vec3 surfGrad = sign( det ) * ( dHx * r1 + dHy * r2 );
             normal = normalize( abs( det ) * normal - surfGrad * 0.018 );
           }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float bevelRim = smoothstep(0.22, 0.82, 1.0 - abs(vLogoNorm.z));
           float fresnelRim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 2.5);
           // Crisp dark-ruby bevel sheen & glossy Fresnel rim keep emblem wings & EMPIRE clearly readable
           totalEmissiveRadiance += vec3(0.095, 0.006, 0.007) * bevelRim * uEdgeBoost;
           totalEmissiveRadiance += vec3(0.185, 0.010, 0.013) * fresnelRim;`,
        );
    };
  }

  public onAssetsChanged(assets: AssetStore): void {
    this.syncAssets(assets);
  }

  private disposeLogoObjects(): void {
    if (this.logoModelGroup) {
      this.logoPivot.remove(this.logoModelGroup);
      this.logoModelGroup.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          (child as THREE.Mesh).geometry?.dispose();
        }
      });
      this.logoModelGroup = null;
    }
    if (this.dripGroup) {
      this.logoPivot.remove(this.dripGroup);
      this.dripGroup = null;
    }
    this.drips = [];
  }

  private syncAssets(assets: AssetStore): void {
    const glbModel = assets.empireStudio.glb;
    const img = assets.empireStudio.maskImg ?? assets.empireStudio.alphaImg;
    const isMask = Boolean(assets.empireStudio.maskImg);
    const sourceName =
      glbModel?.filename ||
      (isMask ? assets.empireStudio.maskName : assets.empireStudio.alphaName) ||
      '';
    const key = glbModel
      ? `glb:${glbModel.filename}`
      : img
        ? `img:${sourceName}:${img.naturalWidth}x${img.naturalHeight}`
        : 'missing';
    if (key === this.builtSourceKey) return;
    this.builtSourceKey = key;

    this.disposeLogoObjects();

    if (glbModel) {
      try {
        this.buildRigidGlbEmblem(glbModel.scene);
        this.loadErrorMsg = null;
        return;
      } catch (err) {
        this.loadErrorMsg = `EMPIRE 3D GLB build failed on ${glbModel.filename}: ${String(err)}`;
        console.error(`[FAIL] Empire3DLogo — ${this.loadErrorMsg}`);
      }
    }

    if (!img) {
      this.loadErrorMsg =
        'EMPIRE 3D missing studio source: empire-logo-3d.glb / empire-logo-mask-2048.png / empire-logo-alpha-2048.png';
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

  private buildRigidGlbEmblem(sourceScene: THREE.Group): void {
    const cloned = sourceScene.clone(true);
    cloned.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(cloned);
    if (rawBox.isEmpty()) {
      throw new Error('EMPIRE 3D GLB contains empty bounding box');
    }
    const rawSize = new THREE.Vector3();
    const rawCenter = new THREE.Vector3();
    rawBox.getSize(rawSize);
    rawBox.getCenter(rawCenter);
    const rawW = Math.max(0.01, rawSize.x);
    const rawH = Math.max(0.01, rawSize.y);

    // Preserve exact 1:1 proportions with generous vertical headroom so underside drips never crop
    const finalScale = Math.min(3.55 / rawH, 5.85 / rawW);

    const wrap = new THREE.Group();
    wrap.name = 'Empire3DGlbEmblem';
    cloned.position.sub(rawCenter);
    wrap.add(cloned);
    wrap.position.y = 0.16;
    wrap.scale.setScalar(finalScale);
    wrap.updateMatrixWorld(true);

    const allPts: [number, number, number][] = [];
    const tmpV = new THREE.Vector3();
    cloned.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry = mesh.geometry.clone();
        if (!mesh.geometry.attributes.normal) {
          mesh.geometry.computeVertexNormals();
        }

        const pos = mesh.geometry.attributes.position as THREE.BufferAttribute | undefined;
        if (pos && pos.count > 0) {
          const logoPosArr = new Float32Array(pos.count * 3);
          for (let i = 0; i < pos.count; i++) {
            tmpV.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
            logoPosArr[i * 3] = tmpV.x;
            logoPosArr[i * 3 + 1] = tmpV.y;
            logoPosArr[i * 3 + 2] = tmpV.z;
            allPts.push([tmpV.x, tmpV.y, tmpV.z]);
          }
          mesh.geometry.setAttribute('aLogoPos', new THREE.BufferAttribute(logoPosArr, 3));
        }
        mesh.material = this.capMat;
      }
    });

    this.logoModelGroup = wrap;
    this.logoPivot.add(wrap);

    if (allPts.length > 0) {
      this.buildUndersideDripsFromCoords(allPts);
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
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const on = isMask ? data[idx] > 128 : data[idx + 3] > 128;
        if (on) {
          bin[y * w + x] = 1;
        }
      }
    }

    const rawLoops = traceBinaryContours(bin, w, h);
    if (rawLoops.length === 0) {
      throw new Error('Zero closed contours detected in EMPIRE studio image');
    }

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

    if (shapes.length === 0) {
      throw new Error('No valid outer shapes constructed');
    }

    const rawGeo = new THREE.ExtrudeGeometry(shapes, {
      depth: iw * 0.082,
      bevelEnabled: true,
      bevelThickness: iw * 0.012,
      bevelSize: iw * 0.0095,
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

    const finalScale = Math.min(3.55 / rawH, 5.85 / rawW);

    rawGeo.translate(-cx, -cy, -cz);
    rawGeo.scale(finalScale, finalScale, finalScale);
    rawGeo.translate(0, 0.16, 0);
    rawGeo.computeVertexNormals();

    const pos = rawGeo.attributes.position as THREE.BufferAttribute;
    const logoPosArr = new Float32Array(pos.count * 3);
    const allPts: [number, number, number][] = [];
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      logoPosArr[i * 3] = vx;
      logoPosArr[i * 3 + 1] = vy;
      logoPosArr[i * 3 + 2] = vz;
      allPts.push([vx, vy, vz]);
    }
    rawGeo.setAttribute('aLogoPos', new THREE.BufferAttribute(logoPosArr, 3));
    this.trackGeo(rawGeo);

    const extrudedMesh = new THREE.Mesh(rawGeo, [this.capMat, this.wallMat]);
    extrudedMesh.name = 'Empire3DExtrudedEmblem';
    const wrap = new THREE.Group();
    wrap.add(extrudedMesh);
    this.logoModelGroup = wrap;
    this.logoPivot.add(wrap);

    this.buildUndersideDripsFromCoords(allPts);
  }

  /**
   * Finds strictly the lowest silhouette Y contour per horizontal bin so every 3D paint drip
   * clings flush underneath the bottom bevel of the wordmark/wings and flows straight down into
   * empty space—never covering the emblem/EMPIRE face and never cropping at the frame bottom.
   */
  private buildUndersideDripsFromCoords(coords: [number, number, number][]): void {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of coords) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const spanX = Math.max(0.2, maxX - minX);
    const spanY = Math.max(0.2, maxY - minY);
    const numBins = 44;

    const binMinY = new Float32Array(numBins).fill(Infinity);
    const binX = new Float32Array(numBins);
    const binSumZ = new Float32Array(numBins);
    const binZCount = new Int32Array(numBins);

    for (const [x, y] of coords) {
      const bi = Math.min(numBins - 1, Math.max(0, Math.floor(((x - minX) / spanX) * numBins)));
      if (y < binMinY[bi]) {
        binMinY[bi] = y;
        binX[bi] = x;
      }
    }

    // Average Z strictly along each bin's bottom rim so drips anchor centered on underside thickness
    for (const [x, y, z] of coords) {
      const bi = Math.min(numBins - 1, Math.max(0, Math.floor(((x - minX) / spanX) * numBins)));
      if (Number.isFinite(binMinY[bi]) && y <= binMinY[bi] + 0.045) {
        binSumZ[bi] += z;
        binZCount[bi]++;
      }
    }

    const dripRoot = new THREE.Group();
    dripRoot.name = 'Empire3DPaintDrips';
    this.dripGroup = dripRoot;
    this.logoPivot.add(dripRoot);

    const minTipFloorY = -2.42; // Safe vertical margin inside 4:3 frame (cam z=9.2, fov=42 => ±3.53m)
    let lastX = -Infinity;

    for (let bi = 1; bi < numBins - 1; bi++) {
      const vy = binMinY[bi];
      if (!Number.isFinite(vy)) continue;
      const vx = binX[bi];
      const inCenterWordmark = Math.abs(vx) < spanX * 0.42;
      // Anchor drips strictly to lowest baseline strokes in the wordmark or outer lower wing tips
      if (vy > minY + (inCenterWordmark ? spanY * 0.14 : spanY * 0.52)) continue;
      if (vx - lastX < 0.24) continue;

      // Deterministic pseudo-random selector so drips cluster naturally across letters & outer tips
      const seed = Math.abs(Math.sin(bi * 12.9898 + 4.1414) * 43758.5453) % 1;
      if (seed < 0.44) continue;

      const vz = binZCount[bi] > 0 ? binSumZ[bi] / binZCount[bi] : 0;
      const desiredLen = 0.16 + ((seed * 3.7) % 1) * 0.34;
      const maxSafeLen = Math.max(0.11, vy - minTipFloorY);
      const baseLen = Math.min(desiredLen, maxSafeLen);
      if (baseLen < 0.11) continue;

      const radius = 0.022 + ((seed * 7.1) % 1) * 0.021;
      const anchorY = vy + 0.022; // Slight meniscus embed into bottom bevel (zero gap)

      const dGroup = new THREE.Group();
      dGroup.position.set(vx, anchorY, vz);

      const stem = new THREE.Mesh(this.sharedDripStemGeo, this.dripMat);
      stem.scale.set(radius, baseLen, radius);
      dGroup.add(stem);

      let bead: THREE.Mesh | null = null;
      if (baseLen > 0.24) {
        bead = new THREE.Mesh(this.sharedBeadGeo, this.dripMat);
        const br = radius * 0.78;
        bead.scale.set(br, br * 1.28, br);
        bead.position.set(0, -baseLen * 0.35, 0);
        dGroup.add(bead);
      }

      dripRoot.add(dGroup);
      this.drips.push({
        group: dGroup,
        stem,
        bead,
        baseLen,
        phase: seed * Math.PI * 2.0,
        speed: 0.42 + ((seed * 5.3) % 1) * 0.35,
      });
      lastX = vx;
    }
  }

  public update(
    song: SongState,
    _dt: number,
    assets: AssetStore,
    _cameraMode: CameraMode = 'sequence',
  ): LensSettings | void {
    this.syncAssets(assets);
    this.wetUniforms.uTime.value = song.time;

    const cyc = ((song.time % EMPIRE_CYCLE_SEC) + EMPIRE_CYCLE_SEC) % EMPIRE_CYCLE_SEC;

    // Smooth single-object 360° 3D spin:
    //  - 0.0..1.1s  : crisp dead-front
    //  - ~2.75s     : clean three-quarter (~38°)
    //  - ~3.775s    : exact 90° edge-on
    //  - 9.3..12.0s : dead-front final hold
    const rotU = smoothstep(1.1, 9.3, cyc);
    this.logoPivot.rotation.y = rotU * Math.PI * 2.0;
    this.logoPivot.rotation.x = Math.sin(rotU * Math.PI * 2.0) * 0.032;
    this.logoPivot.position.y = Math.sin(song.time * 0.72) * 0.035;

    // Gentle viscous downward trickle & bead gravity pulse cleanly confined to underside drips
    for (let i = 0; i < this.drips.length; i++) {
      const d = this.drips[i];
      const wave = 0.5 + 0.5 * Math.sin(song.time * d.speed + d.phase);
      const lenScale = d.baseLen * (0.9 + 0.18 * wave);
      d.stem.scale.y = lenScale;
      if (d.bead) {
        const dropFrac = ((song.time * d.speed * 0.24 + d.phase / (Math.PI * 2)) % 1 + 1) % 1;
        const slideT = smoothstep(0.05, 0.92, dropFrac);
        d.bead.position.y = -THREE.MathUtils.lerp(lenScale * 0.14, lenScale * 0.92, slideT);
        const bulge = 1.0 - Math.abs(slideT - 0.8) * 0.25;
        d.bead.visible = dropFrac > 0.06 && dropFrac < 0.94;
        d.bead.scale.y = d.bead.scale.x * 1.32 * bulge;
      }
    }

    // Sweep grazing key & kicker softbox strips at off-axis angles so glossy bevels & wet drips gleam without front blowout
    if (this.keyStripLight) {
      this.keyStripLight.position.set(
        -5.6 + Math.sin(song.time * 0.74) * 2.2,
        5.2 + Math.cos(song.time * 0.46) * 0.9,
        2.8,
      );
    }
    if (this.kickerLight) {
      this.kickerLight.position.set(
        5.6 + Math.cos(song.time * 0.55) * 1.8,
        -2.2,
        3.0,
      );
    }

    // Light camera bob with clean centered framing (never cropping emblem or underside drips)
    if (this.camRef) {
      const dollyZ = THREE.MathUtils.lerp(9.35, 8.95, smoothstep(0.0, 11.4, cyc));
      this.camRef.position.set(
        Math.sin(song.time * 0.36) * 0.14,
        Math.sin(song.time * 0.72) * 0.045,
        dollyZ,
      );
      this.camRef.lookAt(0, 0, 0);
    }

    return {
      cameraOverride: true,
      focusDistance: 9.1,
      aperture: 0.015,
      exposure: 1.08,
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
    this.disposeLogoObjects();
    if (this.camRef) {
      this.camRef.far = this.origCamFar;
      this.camRef.updateProjectionMatrix();
    }
    this.scene.remove(this.root);
    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
  }
}
