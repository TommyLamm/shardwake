// 爆炸（M1-11；M7-18 改成「爆開後往內塌」）：發光的球殼先撐開，表面有流動的紋路，之後往中心縮、外緣碎開，一個 draw call、固定容量。
// 兩層顏色：芯（自己的 = 象牙白；敵方的 = 黑）與外緣（自己的 = 淡金或元素色；敵方的 = 威脅色）。
// 搭配火花、焦痕貼花、世界點光源與鏡頭震動（在 WeaponFx 組合）。
import * as THREE from 'three';
import { FX_LOOK_UNIFORMS, GLSL_CULL, GLSL_FX_RIM, InstancedAttributes, writeColor } from '@/fx/instanced';
import { RingAllocator } from '@/fx/ring';
import type { Vec3Like } from '@/physics/Physics';

/** 佔全長多少的時間撐到最大，之後往內塌到這個比例。 */
const OPEN = 0.34;
const COLLAPSE = 0.42;

const vertexShader = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aParams; // 出生時間、存在時間、半徑、-
attribute vec3 aColor;
attribute vec3 aCore;
uniform float uTime;
varying vec3 vNormal;
varying vec3 vView;
varying float vT;
varying vec3 vColor;
varying vec3 vCore;
void main() {
  float age = uTime - aParams.x;
  float life = max(aParams.y, 1e-4);
  if (age < 0.0 || age >= life) { ${GLSL_CULL} }
  float t = age / life;
  float open = min(1.0, t / ${OPEN.toFixed(2)});
  float grow = 1.0 - pow(1.0 - open, 3.0);
  float fold = smoothstep(${OPEN.toFixed(2)}, 1.0, t);
  // 表面起伏：往內塌時越來越碎。
  float bump = sin(position.x * 9.0 + position.y * 5.0 + uTime * 9.0) * sin(position.z * 8.0 - position.y * 6.0 - uTime * 7.0);
  float scale = aParams.z * (0.2 + 0.8 * grow) * mix(1.0, ${COLLAPSE.toFixed(2)}, fold * fold) * (1.0 + bump * (0.04 + 0.16 * fold));
  vec3 world = aCenter + position * scale;
  vNormal = normal;
  vView = cameraPosition - world;
  vT = t;
  vColor = aColor;
  vCore = aCore;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
varying vec3 vNormal;
varying vec3 vView;
varying float vT;
varying vec3 vColor;
varying vec3 vCore;
${GLSL_FX_RIM}
void main() {
  vec3 n = normalize(vNormal);
  float facing = abs(dot(n, normalize(vView)));
  float rim = pow(max(0.0, 1.0 - facing), 1.6);
  float fold = smoothstep(${OPEN.toFixed(2)}, 1.0, vT);
  // 流動的紋路：兩層正弦互相扭曲，越塌越密。
  vec3 q = n * (3.2 + 2.0 * fold) + vec3(0.0, fold * 2.4, 0.0);
  q += 0.7 * sin(q.yzx * 2.1 + uTime * 3.0);
  float vein = 1.0 - smoothstep(0.0, 0.42, abs(sin(q.x + 1.3 * sin(q.y * 1.4)) * cos(q.z)));
  float flash = 1.0 - smoothstep(0.0, 0.2, vT);
  // 塌陷時外緣沿著紋路破開。
  float hole = 1.0 - smoothstep(0.35, 0.95, fold) * (1.0 - vein * 0.85);
  float fade = 1.0 - smoothstep(0.55, 1.0, vT);
  float edge = clamp((rim * 1.15 + vein * 0.3) * hole, 0.0, 1.0) * fade;
  float core = clamp(flash * (0.35 + 0.65 * facing) + vein * rim * 0.5 * fade, 0.0, 1.0);
  // 深色的煙：閃光之後在球殼內擴散、慢慢淡出（亮背景上也看得出爆炸的範圍）。
  float smoke = (1.0 - vT) * smoothstep(0.04, 0.4, vT) * (0.25 + 0.5 * facing);
  float a = min(1.0, max(core, edge));
  gl_FragColor = fxRim(vColor * edge * (1.0 - 0.6 * core) + vCore * core, a, smoke);
}
`;

const _c = new THREE.Color();

/** 撐開的曲線（著色器在前 OPEN 的時間走完，之後往內塌）：t 0..1 → 半徑比例。 */
export function explosionScale(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return 0.2 + 0.8 * (1 - Math.pow(1 - x, 3));
}

export class Explosions {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly ring: RingAllocator;
  readonly attrs: InstancedAttributes;
  private aliveUntil = -Infinity;

  constructor(capacity: number) {
    const sphere = new THREE.IcosahedronGeometry(1, 5);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', sphere.getAttribute('position'));
    geometry.setAttribute('normal', sphere.getAttribute('normal'));
    if (sphere.index) geometry.setIndex(sphere.index);
    geometry.instanceCount = 0;
    this.attrs = new InstancedAttributes(geometry, capacity, { aCenter: 3, aParams: 4, aColor: 3, aCore: 3 });
    this.ring = new RingAllocator(capacity);
    this.material = new THREE.ShaderMaterial({
      name: 'fx:explosions',
      vertexShader,
      fragmentShader,
      uniforms: { uTime: { value: 0 }, ...FX_LOOK_UNIFORMS },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'fx:explosions';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 7;
  }

  spawn(time: number, center: Readonly<Vec3Like>, radius: number, life: number, color: THREE.ColorRepresentation, intensity: number, core: THREE.ColorRepresentation = color, coreIntensity = intensity): number {
    const i = this.ring.next();
    const c = this.attrs.array('aCenter');
    const p = this.attrs.array('aParams');
    const col = this.attrs.array('aColor');
    c[i * 3] = center.x;
    c[i * 3 + 1] = center.y;
    c[i * 3 + 2] = center.z;
    p[i * 4] = time;
    p[i * 4 + 1] = life;
    p[i * 4 + 2] = radius;
    _c.set(color);
    writeColor(col, i * 3, _c, intensity);
    _c.set(core);
    writeColor(this.attrs.array('aCore'), i * 3, _c, coreIntensity);
    this.attrs.touch(i);
    if (time + life > this.aliveUntil) this.aliveUntil = time + life;
    return i;
  }

  update(time: number): void {
    this.attrs.flush();
    this.material.uniforms.uTime!.value = time;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.ring.filled;
    this.mesh.visible = time < this.aliveUntil && this.ring.filled > 0;
  }

  clear(): void {
    this.aliveUntil = -Infinity;
    this.ring.reset();
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
