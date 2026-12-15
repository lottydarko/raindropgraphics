import * as THREE from 'three';
import { SongState, clamp01, smoothstep } from './songMap';

const SPHERE_VERTEX = `
  varying vec3 vLocalDir;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vLocalDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SPHERE_FRAGMENT = `
  uniform float uTime;
  uniform float uReveal;
  uniform float uPulse;
  uniform float uStarburst;

  varying vec3 vLocalDir;
  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 dir = normalize(vLocalDir);
    float phi = atan(dir.z, dir.x);
    float theta = asin(clamp(dir.y, -1.0, 1.0));

    // Matrix digital code streams cascading along meridian columns inside the sphere
    float colIdx = floor(phi * 28.0);
    float colSeed = hash12(vec2(colIdx, 3.7));
    float colFrac = abs(fract(phi * 28.0) - 0.5) * 2.0;
    float colThin = smoothstep(0.46, 0.06, colFrac);
    float streamSpeed = 0.55 + colSeed * 0.85;
    float streamPhase = fract(theta * 1.45 + uTime * streamSpeed + colSeed * 19.0);
    float codeHead = smoothstep(0.08, 0.0, streamPhase);
    float codeTail = smoothstep(0.65, 0.0, streamPhase) * (0.45 + 0.55 * step(0.32, hash12(vec2(colIdx, floor((theta * 12.0 + uTime * 3.0))))));
    float matrixStream = colThin * clamp(codeHead * 1.35 + codeTail * 0.72, 0.0, 1.0);

    // Subtle geodesic Matrix/tech grid lines
    float latLine = smoothstep(0.955, 0.994, abs(sin(theta * 12.0)));
    float lonLine = smoothstep(0.955, 0.994, abs(sin(phi * 16.0 + uTime * 0.12)));
    float techGrid = max(latLine, lonLine) * 0.55;

    // Digital streams & sacred geometry span full upper/lower hemisphere so inside view always reads cleanly
    float ringBand1 = exp(-pow((theta - 0.36 * sin(phi * 2.0 + uTime * 0.45)) * 10.5, 2.0));
    float ringBand2 = exp(-pow((theta + 0.42 * cos(phi * 3.0 - uTime * 0.32)) * 12.0, 2.0));
    float upperCrown = exp(-pow((abs(theta) - 0.62) * 11.0, 2.0));
    float mandalaTicks = smoothstep(0.82, 0.98, abs(sin(phi * 24.0 - uTime * 0.7)));
    float mysticSigil = (ringBand1 + ringBand2 * 0.85 + upperCrown * 0.7) * (0.48 + 0.52 * mandalaTicks);

    // Colors: Matrix emerald-cyan + Doctor Strange warm amber-gold mystic energy
    vec3 matrixGreen = vec3(0.10, 0.96, 0.52);
    vec3 mysticCyan = vec3(0.14, 0.84, 0.95);
    vec3 strangeGold = vec3(1.0, 0.72, 0.18);
    vec3 strangeEmber = vec3(1.0, 0.46, 0.10);

    vec3 streamCol = mix(matrixGreen, mysticCyan, 0.28 + 0.25 * sin(phi * 2.0 + uTime * 0.6));
    vec3 sigilCol = mix(strangeEmber, strangeGold, 0.55 + 0.45 * sin(phi * 4.0 - uTime));

    vec3 col = vec3(0.0);
    col += streamCol * (matrixStream * (0.85 + uPulse * 0.32) + techGrid * 0.52);
    col += sigilCol * (mysticSigil * (1.05 + uPulse * 0.35 + uStarburst * 0.4));

    // Keep background pure transparent black so the room & subject stay 100% crisp
    float energy = clamp(matrixStream * 0.62 + techGrid * 0.38 + mysticSigil * 0.85, 0.0, 1.0);
    float alpha = uReveal * energy * 0.92;
    gl_FragColor = vec4(col * uReveal, alpha);
  }
`;

/**
 * Evaluates when the mystic-tech Sphere hologram flashes up from INSIDE
 * — strictly exclusive to the Computer Room (scene 17).
 */
export function evaluateSphereReveal(
  sceneId: number,
  song: SongState,
  forcedValue: number | null,
): number {
  if (sceneId !== 17) return 0;
  if (forcedValue !== null) {
    return Number.isFinite(forcedValue) ? clamp01(forcedValue) : 0;
  }
  if (song.isSilence) return 0;

  const t = song.time;
  // Flashes up periodically every ~30-35s while trapped inside the Computer Room
  const win = (a: number, b: number) =>
    smoothstep(a, a + 1.4, t) * (1 - smoothstep(b - 1.6, b, t));

  const auto = Math.max(
    win(7.0, 15.5),
    win(32.0, 41.0),
    win(66.0, 82.0),
    win(106.0, 117.0),
    win(143.0, 157.0),
    win(183.0, 199.0),
  );
  // Subtle surge breath when the beat peaks while already close to a flash
  const subtlePulse = Math.max(0, song.climaxFactor - 0.52) * 0.42 * song.beatPulse;
  return clamp01(Math.max(auto, subtlePulse));
}

/**
 * Enveloping mystic-tech holographic sphere seen strictly from the INSIDE
 * in the Computer Room (scene 17): Matrix digital lattice + Doctor Strange golden rings.
 */
export class SphereHologramOverlay {
  public readonly group = new THREE.Group();
  private readonly mat: THREE.ShaderMaterial;
  private readonly innerDome: THREE.Mesh;
  private readonly wireRingA: THREE.Mesh;
  private readonly wireRingB: THREE.Mesh;
  private readonly wireRingC: THREE.Mesh;
  private readonly ringMatGold: THREE.MeshBasicMaterial;
  private readonly ringMatEmerald: THREE.MeshBasicMaterial;

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uReveal: { value: 0 },
        uPulse: { value: 0 },
        uStarburst: { value: 0 },
      },
      vertexShader: SPHERE_VERTEX,
      fragmentShader: SPHERE_FRAGMENT,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    // Sized strictly inside Room 17's 5.7m..7.2m perimeter & 5.2m ceiling and outside max 4.45m camera orbit
    const domeGeo = new THREE.SphereGeometry(4.85, 56, 36);
    this.innerDome = new THREE.Mesh(domeGeo, this.mat);
    this.innerDome.scale.set(1, 0.78, 1);
    this.innerDome.renderOrder = 2;
    this.innerDome.frustumCulled = false;

    this.ringMatGold = new THREE.MeshBasicMaterial({
      color: 0xffb638,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });
    this.ringMatEmerald = new THREE.MeshBasicMaterial({
      color: 0x24f296,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });

    this.wireRingA = new THREE.Mesh(new THREE.TorusGeometry(4.52, 0.026, 8, 96), this.ringMatGold);
    this.wireRingA.rotation.x = Math.PI * 0.36;

    this.wireRingB = new THREE.Mesh(new THREE.TorusGeometry(4.46, 0.022, 8, 96), this.ringMatEmerald);
    this.wireRingB.rotation.y = Math.PI * 0.25;
    this.wireRingB.rotation.x = -Math.PI * 0.31;

    this.wireRingC = new THREE.Mesh(new THREE.TorusGeometry(4.62, 0.022, 8, 8), this.ringMatGold);
    this.wireRingC.rotation.x = Math.PI * 0.5;

    this.group.add(this.innerDome, this.wireRingA, this.wireRingB, this.wireRingC);
    this.group.visible = false;
  }

  public update(
    _cameraPos: THREE.Vector3,
    song: SongState,
    reveal: number,
    starburst: number,
  ): void {
    if (reveal <= 0.01) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    // Locked around Lotty + the CRT in Room 17 so the viewer is trapped inside with him
    this.group.position.set(0, 1.35, 0.45);
    this.mat.uniforms.uTime.value = song.time;
    this.mat.uniforms.uReveal.value = reveal;
    this.mat.uniforms.uPulse.value = song.beatPulse;
    this.mat.uniforms.uStarburst.value = starburst;

    this.wireRingA.rotation.z = song.time * 0.14;
    this.wireRingA.rotation.y = Math.sin(song.time * 0.12) * 0.25;
    this.wireRingB.rotation.z = -song.time * 0.19;
    this.wireRingC.rotation.z = song.time * 0.09;

    this.ringMatGold.opacity = reveal * (0.58 + song.beatPulse * 0.22);
    this.ringMatEmerald.opacity = reveal * (0.48 + song.beatPulse * 0.2);
  }

  public dispose(): void {
    this.innerDome.geometry.dispose();
    this.wireRingA.geometry.dispose();
    this.wireRingB.geometry.dispose();
    this.wireRingC.geometry.dispose();
    this.mat.dispose();
    this.ringMatGold.dispose();
    this.ringMatEmerald.dispose();
  }
}
