import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type CrowdPersonMode = 'cheer' | 'walk' | 'sit';

export interface CrowdPersonSpec {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale?: number;
  phase?: number;
  mode?: CrowdPersonMode;
  walkSpan?: number;
  foreground?: boolean;
}

const JACKET_COLORS = [
  0xc41826, 0x4c5a70, 0x48b8d6, 0xd8a236, 0x961420,
  0x2e8e82, 0x707888, 0xd8dce2, 0x627082, 0xd8742c,
];

const PANTS_COLORS = [
  0x2a3444, 0x363e4a, 0x242832, 0x4a443c, 0x2e3640, 0x585046,
];

const SKIN_HEAD_COLORS = [
  0x6a422c, 0x865638, 0xa87652, 0xca9872, 0x4d2e1e, 0xdcb28c,
];

function prepPart(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  geo.dispose();
  if (!nonIdx.getAttribute('normal')) nonIdx.computeVertexNormals();
  if (nonIdx.getAttribute('uv')) nonIdx.deleteAttribute('uv');
  return nonIdx;
}

function buildMergedLegsGeo(): THREE.BufferGeometry {
  const legL = new THREE.CylinderGeometry(0.088, 0.072, 0.78, 7);
  legL.translate(-0.11, 0.42, 0);
  const legR = new THREE.CylinderGeometry(0.088, 0.072, 0.78, 7);
  legR.translate(0.11, 0.42, 0);
  const shoeL = new THREE.BoxGeometry(0.14, 0.1, 0.24);
  shoeL.translate(-0.11, 0.05, 0.04);
  const shoeR = new THREE.BoxGeometry(0.14, 0.1, 0.24);
  shoeR.translate(0.11, 0.05, 0.04);
  const hips = new THREE.BoxGeometry(0.38, 0.18, 0.22);
  hips.translate(0, 0.82, 0);
  return mergeGeometries([prepPart(legL), prepPart(legR), prepPart(shoeL), prepPart(shoeR), prepPart(hips)], false)!;
}

function buildMergedTorsoGeo(): THREE.BufferGeometry {
  const chest = new THREE.CylinderGeometry(0.21, 0.18, 0.56, 8);
  chest.scale(1.12, 1, 0.68);
  chest.translate(0, 1.16, 0);
  const shoulders = new THREE.BoxGeometry(0.48, 0.16, 0.22);
  shoulders.translate(0, 1.38, 0);
  const hood = new THREE.BoxGeometry(0.22, 0.14, 0.14);
  hood.translate(0, 1.47, -0.09);
  return mergeGeometries([prepPart(chest), prepPart(shoulders), prepPart(hood)], false)!;
}

function buildMergedHeadGeo(): THREE.BufferGeometry {
  const head = new THREE.SphereGeometry(0.135, 9, 8);
  head.scale(0.92, 1.06, 0.96);
  head.translate(0, 1.62, 0.01);
  const crown = new THREE.CylinderGeometry(0.135, 0.14, 0.09, 8);
  crown.translate(0, 1.71, 0.0);
  return mergeGeometries([prepPart(head), prepPart(crown)], false)!;
}

function buildMergedArmsGeo(): THREE.BufferGeometry {
  // Pivot at shoulder height (~1.38m) so rotating or pulsing arms waves naturally overhead
  const armL = new THREE.CylinderGeometry(0.058, 0.048, 0.54, 6);
  armL.rotateZ(-0.34);
  armL.translate(-0.31, 0.18, 0.05);
  const armR = new THREE.CylinderGeometry(0.058, 0.048, 0.54, 6);
  armR.rotateZ(0.34);
  armR.translate(0.31, 0.18, 0.05);
  return mergeGeometries([prepPart(armL), prepPart(armR)], false)!;
}

export class InstancedCrowdSystem {
  public readonly group = new THREE.Group();

  private readonly legsGeo: THREE.BufferGeometry;
  private readonly torsoGeo: THREE.BufferGeometry;
  private readonly headGeo: THREE.BufferGeometry;
  private readonly armsGeo: THREE.BufferGeometry;

  private readonly legsMat: THREE.MeshStandardMaterial;
  private readonly torsoMat: THREE.MeshStandardMaterial;
  private readonly headMat: THREE.MeshStandardMaterial;
  private readonly armsMat: THREE.MeshStandardMaterial;

  private legsMesh: THREE.InstancedMesh | null = null;
  private torsoMesh: THREE.InstancedMesh | null = null;
  private headMesh: THREE.InstancedMesh | null = null;
  private armsMesh: THREE.InstancedMesh | null = null;

  private specs: CrowdPersonSpec[] = [];
  private showForeground = true;

  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _euler = new THREE.Euler();
  private readonly _mat = new THREE.Matrix4();
  private readonly _armPos = new THREE.Vector3();
  private readonly _armQuat = new THREE.Quaternion();

  constructor() {
    this.legsGeo = buildMergedLegsGeo();
    this.torsoGeo = buildMergedTorsoGeo();
    this.headGeo = buildMergedHeadGeo();
    this.armsGeo = buildMergedArmsGeo();

    this.legsMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.08 });
    this.torsoMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.16 });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.05 });
    this.armsMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.64, metalness: 0.15 });
  }

  public setCrowd(specs: CrowdPersonSpec[]): void {
    this.clearMeshes();
    this.specs = specs.slice();
    const count = this.specs.length;
    if (count === 0) return;

    this.legsMesh = new THREE.InstancedMesh(this.legsGeo, this.legsMat, count);
    this.torsoMesh = new THREE.InstancedMesh(this.torsoGeo, this.torsoMat, count);
    this.headMesh = new THREE.InstancedMesh(this.headGeo, this.headMat, count);
    this.armsMesh = new THREE.InstancedMesh(this.armsGeo, this.armsMat, count);

    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      col.setHex(PANTS_COLORS[(i * 7 + 3) % PANTS_COLORS.length]);
      this.legsMesh.setColorAt(i, col);

      col.setHex(JACKET_COLORS[(i * 11 + 5) % JACKET_COLORS.length]);
      this.torsoMesh.setColorAt(i, col);
      this.armsMesh.setColorAt(i, col);

      col.setHex(SKIN_HEAD_COLORS[(i * 5 + 1) % SKIN_HEAD_COLORS.length]);
      this.headMesh.setColorAt(i, col);
    }

    if (this.legsMesh.instanceColor) this.legsMesh.instanceColor.needsUpdate = true;
    if (this.torsoMesh.instanceColor) this.torsoMesh.instanceColor.needsUpdate = true;
    if (this.headMesh.instanceColor) this.headMesh.instanceColor.needsUpdate = true;
    if (this.armsMesh.instanceColor) this.armsMesh.instanceColor.needsUpdate = true;

    this.group.add(this.legsMesh, this.torsoMesh, this.headMesh, this.armsMesh);
    this.update(0, 0);
  }

  public setShowForeground(show: boolean): void {
    if (this.showForeground === show) return;
    this.showForeground = show;
  }

  public update(t: number, beat: number): void {
    if (!this.legsMesh || !this.torsoMesh || !this.headMesh || !this.armsMesh) return;
    const count = this.specs.length;

    for (let i = 0; i < count; i++) {
      const s = this.specs[i];
      if (!this.showForeground && s.foreground) {
        this._scale.setScalar(0.0001);
        this._pos.set(s.x, -500, s.z);
        this._quat.identity();
        this._mat.compose(this._pos, this._quat, this._scale);
        this.legsMesh.setMatrixAt(i, this._mat);
        this.torsoMesh.setMatrixAt(i, this._mat);
        this.headMesh.setMatrixAt(i, this._mat);
        this.armsMesh.setMatrixAt(i, this._mat);
        continue;
      }

      const ph = s.phase ?? i * 0.73;
      const sc = s.scale ?? (0.94 + ((i * 37) % 13) * 0.011);
      const mode = s.mode ?? 'cheer';

      let px = s.x;
      let py = s.y;
      let pz = s.z;
      let rotY = s.rotY;
      let swayZ = 0;
      let armPitch = 0;

      if (mode === 'cheer') {
        const bounce = Math.max(0, Math.sin(t * 5.2 + ph)) * (0.11 + beat * 0.14);
        py += bounce;
        swayZ = Math.sin(t * 2.6 + ph) * 0.06;
        armPitch = -0.35 + Math.sin(t * 6.4 + ph) * 0.42;
      } else if (mode === 'walk') {
        const span = s.walkSpan ?? 1.2;
        const step = Math.sin(t * 0.85 + ph);
        pz += step * span;
        py += Math.abs(Math.sin(t * 5.8 + ph)) * 0.045;
        rotY += Math.cos(t * 0.85 + ph) >= 0 ? 0 : Math.PI;
        armPitch = 2.6 + Math.sin(t * 5.8 + ph) * 0.28;
      } else {
        // Seated / bleacher cheer
        py += Math.max(0, Math.sin(t * 4.4 + ph)) * (0.06 + beat * 0.08);
        armPitch = -0.25 + Math.sin(t * 5.4 + ph) * 0.35;
      }

      this._pos.set(px, py, pz);
      this._euler.set(0, rotY, swayZ);
      this._quat.setFromEuler(this._euler);
      this._scale.setScalar(sc);
      this._mat.compose(this._pos, this._quat, this._scale);

      this.legsMesh.setMatrixAt(i, this._mat);
      this.torsoMesh.setMatrixAt(i, this._mat);
      this.headMesh.setMatrixAt(i, this._mat);

      // Transform shoulder anchor into person's space for cheering/waving arms
      this._armPos.set(0, 1.38 * sc, 0).applyQuaternion(this._quat).add(this._pos);
      this._euler.set(armPitch, rotY, swayZ);
      this._armQuat.setFromEuler(this._euler);
      this._mat.compose(this._armPos, this._armQuat, this._scale);
      this.armsMesh.setMatrixAt(i, this._mat);
    }

    this.legsMesh.instanceMatrix.needsUpdate = true;
    this.torsoMesh.instanceMatrix.needsUpdate = true;
    this.headMesh.instanceMatrix.needsUpdate = true;
    this.armsMesh.instanceMatrix.needsUpdate = true;
  }

  private clearMeshes(): void {
    for (const m of [this.legsMesh, this.torsoMesh, this.headMesh, this.armsMesh]) {
      if (m) this.group.remove(m);
    }
    this.legsMesh = null;
    this.torsoMesh = null;
    this.headMesh = null;
    this.armsMesh = null;
  }

  public dispose(): void {
    this.clearMeshes();
    this.legsGeo.dispose();
    this.torsoGeo.dispose();
    this.headGeo.dispose();
    this.armsGeo.dispose();
    this.legsMat.dispose();
    this.torsoMat.dispose();
    this.headMat.dispose();
    this.armsMat.dispose();
  }
}
