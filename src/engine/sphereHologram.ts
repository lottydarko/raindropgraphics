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

  void main() {
    vec3 dir = normalize(vLocalDir);
    float phi = atan(dir.z, dir.x);
    float theta = asin(clamp(dir.y, -1.0, 1.0));

    // Geodesic LED lattice (Lat/Lon + diagonal hex-ribbed vault like Las Vegas Sphere)
    float latLine = smoothstep(0.92, 0.985, abs(sin(theta * 14.0)));
    float lonLine = smoothstep(0.92, 0.985, abs(sin(phi * 18.0 + uTime * 0.25)));
    float diagA = smoothstep(0.94, 0.99, abs(sin((phi * 12.0 + theta * 12.0) - uTime * 0.4)));
    float diagB = smoothstep(0.94, 0.99, abs(sin((phi * 12.0 - theta * 12.0) + uTime * 0.35)));
    float grid = clamp(latLine * 0.65 + lonLine * 0.65 + (diagA + diagB) * 0.5, 0.0, 1.0);

    // Sweeping retrofuturist Japanese neon bands across the dome
    float band1 = 0.5 + 0.5 * sin(theta * 5.0 - uTime * 1.4 + sin(phi * 3.0) * 1.1);
    float band2 = 0.5 + 0.5 * cos(phi * 4.0 + uTime * 0.9 + cos(theta * 6.0));
    float ringWave = smoothstep(0.75, 0.99, sin(theta * 9.0 + uTime * 2.1));

    vec3 deepNavy = vec3(0.03, 0.05, 0.24);
    vec3 deepPurple = vec3(0.28, 0.05, 0.48);
    vec3 neonPink = vec3(1.0, 0.16, 0.62);
    vec3 violet = vec3(0.55, 0.18, 1.0);
    vec3 goldAccent = vec3(1.0, 0.84, 0.26);

    vec3 sky = mix(deepNavy, deepPurple, smoothstep(-0.3, 0.65, dir.y));
    sky = mix(sky, violet, band1 * 0.48);
    sky = mix(sky, neonPink, pow(band2, 2.2) * 0.52);

    vec3 latticeColor = mix(violet, neonPink, 0.5 + 0.5 * sin(phi * 2.0 + uTime));
    latticeColor = mix(latticeColor, goldAccent, clamp(ringWave * 0.7 + uStarburst * 0.75, 0.0, 1.0));

    vec3 col = sky * 0.68 + latticeColor * grid * (1.25 + uPulse * 0.75);
    col += goldAccent * ringWave * 0.45 * (0.4 + uStarburst * 1.2);

    float alpha = uReveal * (0.38 + grid * 0.48 + ringWave * 0.16);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.94));
  }
`;

/**
 * Evaluates when the Las Vegas Sphere interior hologram flashes up automatically
 * across the song ("flashes up every once in a while"), excluding Church (10)
 * and Monochrome blackout (17).
 */
export function evaluateSphereReveal(
  sceneId: number,
  song: SongState,
  forcedValue: number | null,
): number {
  if (sceneId === 10 || sceneId === 17) return 0;
  if (forcedValue !== null) return clamp01(forcedValue);
  if (song.isSilence) return 0;

  const t = song.time;
  // Recurring showcase pulses aligned to musical moments (bars 12-16, 32-36, 56-60, 74-79)
  const win = (a: number, b: number) =>
    smoothstep(a, a + 1.1, t) * (1 - smoothstep(b - 1.2, b, t));

  const auto = Math.max(
    win(28, 36),
    win(74, 84.5),
    win(134, 144),
    win(180, 192),
  );
  // Subtle flash swell on strong climax/surge hits
  const hitFlash = Math.max(0, song.climaxFactor - 0.35) * 0.85 * song.beatPulse;
  return clamp01(Math.max(auto, hitFlash));
}

/**
 * Enveloping spherical hologram dome seen from the inside ("we in it with him,
 * trapped inside a Las Vegas Sphere"). Uses an inner additive dome so it reads
 * cleanly both inside enclosed rooms and wide arenas.
 */
export class SphereHologramOverlay {
  public readonly group = new THREE.Group();
  private readonly mat: THREE.ShaderMaterial;
  private readonly innerDome: THREE.Mesh;
  private readonly wireRingA: THREE.Mesh;
  private readonly wireRingB: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;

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
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });

    const domeGeo = new THREE.SphereGeometry(12, 42, 28);
    this.innerDome = new THREE.Mesh(domeGeo, this.mat);
    this.innerDome.renderOrder = -2;
    this.innerDome.frustumCulled = false;

    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xff3cb0,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.wireRingA = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.035, 8, 64), this.ringMat);
    this.wireRingA.rotation.x = Math.PI * 0.38;
    this.wireRingB = new THREE.Mesh(new THREE.TorusGeometry(5.8, 0.028, 8, 64), this.ringMat);
    this.wireRingB.rotation.y = Math.PI * 0.25;
    this.wireRingB.rotation.x = -Math.PI * 0.28;

    this.group.add(this.innerDome, this.wireRingA, this.wireRingB);
    this.group.visible = false;
  }

  public update(
    cameraPos: THREE.Vector3,
    song: SongState,
    reveal: number,
    starburst: number,
  ): void {
    if (reveal <= 0.01) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    // Center the holographic dome around the camera/subject space so we are unmistakably INSIDE it
    this.group.position.set(cameraPos.x * 0.35, 1.35, cameraPos.z * 0.35);
    this.mat.uniforms.uTime.value = song.time;
    this.mat.uniforms.uReveal.value = reveal;
    this.mat.uniforms.uPulse.value = song.beatPulse;
    this.mat.uniforms.uStarburst.value = starburst;

    this.wireRingA.rotation.z = song.time * 0.18;
    this.wireRingB.rotation.z = -song.time * 0.24;
    this.ringMat.opacity = reveal * (0.28 + song.beatPulse * 0.25);
    this.ringMat.color.setHex(starburst > 0.35 ? 0xffe44a : 0xff38b8);
  }

  public dispose(): void {
    this.innerDome.geometry.dispose();
    this.wireRingA.geometry.dispose();
    this.wireRingB.geometry.dispose();
    this.mat.dispose();
    this.ringMat.dispose();
  }
}
