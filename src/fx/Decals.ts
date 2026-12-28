// 彈孔貼花（M1-11）：貼在命中表面的四邊形（沿法線抬起一點 + polygonOffset，不與牆面 z-fighting），一個 draw call。
// 上限固定（預設 96），滿了循環覆蓋最舊的。外觀在片段著色器程序生成，每種表面一種畫法（M7-18；DECAL_STYLE）：
// 石的裂紋、金屬的熱邊、玻璃的放射裂紋、冰的白裂紋、熔融的黑殼、布的裂口；爆炸焦痕、光束的熔斑與重落地的淺裂紋也用它。
// 剛打上時的高溫橘光依每個彈孔自己的時間冷卻；套用場景的霧，遠處不會變成黑點。
import * as THREE from 'three';
import { DECAL_STYLE } from '@/fx/impactLooks';
import { InstancedAttributes, createQuadGeometry } from '@/fx/instanced';
import { RingAllocator } from '@/fx/ring';
import type { Vec3Like } from '@/physics/Physics';

const vertexShader = /* glsl */ `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec4 aParams; // 出生時間、大小、旋轉、高溫（0..1）
attribute vec2 aLook;   // 畫法（DECAL_STYLE）、幾秒冷掉（0 = 用 uHeatTime）
uniform float uTime;
uniform float uHeatTime;
uniform float uLift;
varying vec2 vUv;
varying float vHeat;
varying float vSeed;
varying float vAge;
flat varying float vStyle;
#include <fog_pars_vertex>
void main() {
  vec3 n = normalize(aNormal);
  vec3 up = abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t = normalize(cross(up, n));
  vec3 b = cross(n, t);
  float c = cos(aParams.z);
  float s = sin(aParams.z);
  vec3 tt = t * c + b * s;
  vec3 bb = -t * s + b * c;
  vec3 p = aPos + n * uLift + (tt * position.x + bb * position.y) * (aParams.y * 0.5);
  vUv = position.xy;
  float age = max(0.0, uTime - aParams.x);
  vHeat = aParams.w * exp(-age / max(aLook.y > 0.0 ? aLook.y : uHeatTime, 1e-3));
  vAge = age;
  vStyle = aLook.x;
  vSeed = aParams.z;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uHeatColor;
varying vec2 vUv;
varying float vHeat;
varying float vSeed;
varying float vAge;
flat varying float vStyle;
#include <fog_pars_fragment>
float hash1(float n) { return fract(sin(n * 78.233 + vSeed * 12.9898) * 43758.5453); }
/** 放射狀的裂紋：n 條，每條角度與長度不同；回傳 0–1。 */
float cracks(vec2 p, float r, float a, float n, float width, float bend) {
  float k = a / 6.2831853 * n;
  float id = floor(k);
  float best = 0.0;
  for (int i = 0; i < 2; i++) {
    float c = mod(id + float(i), n);
    float at = (c + 0.2 + 0.6 * hash1(c)) / n * 6.2831853;
    float d = a - at - bend * sin(r * 9.0 + c * 4.0);
    d = abs(mod(d + 3.14159265, 6.2831853) - 3.14159265) * r;
    float len = 0.45 + 0.55 * hash1(c + 17.0);
    float w = width * (1.0 - r / len);
    best = max(best, r < len ? 1.0 - smoothstep(w * 0.5, w + 0.006, d) : 0.0);
  }
  return best;
}
void main() {
  // 中心點沒有方向：避開 atan(0, 0)。
  vec2 uv = abs(vUv.x) + abs(vUv.y) < 1e-4 ? vec2(1e-4, 0.0) : vUv;
  float a0 = atan(uv.y, uv.x);
  float ap = a0 < 0.0 ? a0 + 6.2831853 : a0;
  float jag = 0.12 * sin(a0 * 7.0 + vSeed * 3.0) + 0.08 * sin(a0 * 13.0 - vSeed * 5.0);
  float flatR = length(uv);
  if (flatR > 1.0) discard;
  float r = flatR * (1.0 + jag);
  vec3 col = vec3(0.05, 0.05, 0.06);
  float alpha = 0.0;
  float glowRim = 0.0;
  if (vStyle < 0.5) {
    // 石：小的深孔、外面一圈敲掉的淺色斷面、幾條裂紋。
    float hole = 1.0 - smoothstep(0.1, 0.17, r);
    float chip = 1.0 - smoothstep(0.24, 0.42, r + 0.1 * sin(a0 * 5.0 + vSeed));
    float line = cracks(uv, flatR, ap, 6.0, 0.035, 0.12);
    col = mix(vec3(0.62, 0.58, 0.5), vec3(0.03), hole);
    col = mix(vec3(0.07, 0.065, 0.06), col, max(chip, hole));
    alpha = max(max(hole * 0.95, chip * 0.62), line * 0.8);
  } else if (vStyle < 1.5) {
    // 金屬：圓孔、往外翻的亮邊，剛打上時燒紅。
    float hole = 1.0 - smoothstep(0.24, 0.32, r);
    float lip = smoothstep(0.24, 0.34, r) * (1.0 - smoothstep(0.42, 0.56, r));
    float soot = 1.0 - smoothstep(0.4, 1.0, r);
    col = mix(vec3(0.03), vec3(0.5, 0.5, 0.52) * (0.5 + 0.5 * sin(a0 + vSeed)), lip);
    col = mix(col, vec3(0.006), hole);
    alpha = max(hole * 0.96, max(lip * 0.85, soot * 0.4));
    glowRim = lip + hole * 0.3;
  } else if (vStyle < 2.5) {
    // 玻璃：細白的放射裂紋與兩圈同心的斷線。
    float line = cracks(uv, flatR, ap, 11.0, 0.022, 0.03);
    float seg = step(0.35, hash1(floor(ap / 6.2831853 * 11.0) + 31.0));
    float web = (1.0 - smoothstep(0.004, 0.018, abs(flatR - 0.3 - 0.04 * sin(a0 * 5.0)))) * seg + (1.0 - smoothstep(0.004, 0.018, abs(flatR - 0.55 - 0.05 * sin(a0 * 4.0 + 2.0)))) * (1.0 - seg);
    float hole = 1.0 - smoothstep(0.04, 0.07, r);
    col = mix(vec3(0.85, 0.93, 1.0), vec3(0.02), hole);
    alpha = max(hole, max(line, web * 0.7) * 0.85) * (1.0 - smoothstep(0.8, 1.0, flatR));
    alpha = max(alpha, (1.0 - smoothstep(0.05, 0.16, r)) * 0.5);
  } else if (vStyle < 3.5) {
    // 冰：白色的裂紋與中心的白霜。
    float line = cracks(uv, flatR, ap, 7.0, 0.06, 0.2);
    float fine = cracks(uv, flatR * 1.35, mod(ap + 0.45, 6.2831853), 9.0, 0.025, 0.1);
    float bruise = 1.0 - smoothstep(0.08, 0.36, r);
    col = vec3(0.93, 0.97, 1.0);
    alpha = max(max(line * 0.9, fine * 0.55), bruise * 0.75);
  } else if (vStyle < 4.5) {
    // 熔融：打中的地方結成一塊黑殼，邊緣還是亮的，幾秒後融回去。
    float crust = 1.0 - smoothstep(0.35, 0.6, r);
    float fade = 1.0 - smoothstep(1.4, 3.2, vAge);
    col = mix(vec3(0.03, 0.018, 0.012), vec3(0.09, 0.04, 0.02), smoothstep(0.1, 0.5, r));
    alpha = crust * 0.9 * fade;
    glowRim = smoothstep(0.34, 0.5, r) * (1.0 - smoothstep(0.5, 0.75, r)) * fade;
  } else if (vStyle < 5.5) {
    // 布：直向的裂口與往外翻的布邊。
    vec2 q = vec2(uv.x * 1.9, uv.y);
    float tear = 1.0 - smoothstep(0.26, 0.34, length(q) * (1.0 + 0.3 * sin(a0 * 9.0 + vSeed * 7.0)));
    float hem = (1.0 - smoothstep(0.36, 0.58, length(q))) * (1.0 - tear);
    col = mix(vec3(0.3, 0.27, 0.22), vec3(0.006), tear);
    alpha = max(tear * 0.96, hem * 0.55);
  } else if (vStyle < 6.5) {
    // 爆炸的焦痕（M1-11 原本的畫法）。
    if (r > 1.0) discard;
    float hole = 1.0 - smoothstep(0.18, 0.34, r);
    float crater = 1.0 - smoothstep(0.34, 1.0, r);
    alpha = max(hole * 0.95, crater * 0.6);
    col = mix(vec3(0.05, 0.05, 0.06), vec3(0.008), hole);
    glowRim = smoothstep(0.15, 0.3, r) * (1.0 - smoothstep(0.3, 0.55, r)) * 1.4 + hole * 0.4;
  } else if (vStyle < 7.5) {
    // 光束熔出的亮斑：中心白熱，外面一圈暗殼。
    float pool = 1.0 - smoothstep(0.2, 0.46, r);
    float shell = 1.0 - smoothstep(0.45, 0.95, r);
    col = vec3(0.025, 0.018, 0.014);
    alpha = max(pool * 0.9, shell * 0.65);
    glowRim = pool * (1.4 - r) * 1.6;
  } else {
    // 重落地：淺裂紋，中間一圈壓碎的粉。
    float line = cracks(uv, flatR, ap, 9.0, 0.03, 0.16);
    float dust = (1.0 - smoothstep(0.1, 0.5, r)) * 0.22;
    col = mix(vec3(0.05), vec3(0.5, 0.47, 0.42), step(line, 0.05));
    alpha = max(line * 0.6, dust) * (1.0 - smoothstep(4.0, 7.0, vAge));
  }
  col += uHeatColor * vHeat * glowRim;
  alpha = min(1.0, max(alpha, vHeat * glowRim));
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
  #include <fog_fragment>
}
`;

export class Decals {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly ring: RingAllocator;
  readonly attrs: InstancedAttributes;

  constructor(
    capacity: number,
    private readonly rand: () => number = Math.random,
  ) {
    const geometry = createQuadGeometry(false);
    this.attrs = new InstancedAttributes(geometry, capacity, { aPos: 3, aNormal: 3, aParams: 4, aLook: 2 });
    this.ring = new RingAllocator(capacity);
    this.material = new THREE.ShaderMaterial({
      name: 'fx:decals',
      vertexShader,
      fragmentShader,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uHeatTime: { value: 1.2 },
          uLift: { value: 0.004 },
          uHeatColor: { value: new THREE.Color(4, 1.3, 0.35) },
        },
      ]),
      fog: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'fx:decals';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 1;
  }

  /** 貼一個彈孔（size 為直徑，m；heat 0..1 為剛打上時的高溫光）。回傳槽位。 */
  spawn(time: number, point: Readonly<Vec3Like>, normal: Readonly<Vec3Like>, size: number, heat = 1, style: number = DECAL_STYLE.scorch, heatTime = 0): number {
    const i = this.ring.next();
    this.write(i, time, point, normal, size * (0.85 + 0.3 * this.rand()), heat, this.rand() * Math.PI * 2, style, heatTime);
    return i;
  }

  /** 改寫一個槽位（光束停留的熔斑：同一處越來越大）。 */
  write(i: number, time: number, point: Readonly<Vec3Like>, normal: Readonly<Vec3Like>, size: number, heat: number, turn: number, style: number, heatTime: number): void {
    const pos = this.attrs.array('aPos');
    const nor = this.attrs.array('aNormal');
    const par = this.attrs.array('aParams');
    pos[i * 3] = point.x;
    pos[i * 3 + 1] = point.y;
    pos[i * 3 + 2] = point.z;
    nor[i * 3] = normal.x;
    nor[i * 3 + 1] = normal.y;
    nor[i * 3 + 2] = normal.z;
    par[i * 4] = time;
    par[i * 4 + 1] = size;
    par[i * 4 + 2] = turn;
    par[i * 4 + 3] = heat;
    const look = this.attrs.array('aLook');
    look[i * 2] = style;
    look[i * 2 + 1] = heatTime;
    this.attrs.touch(i);
  }

  update(time: number, heatTime: number, lift: number): void {
    this.attrs.flush();
    const u = this.material.uniforms;
    u.uTime!.value = time;
    u.uHeatTime!.value = heatTime;
    u.uLift!.value = lift;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.ring.filled;
    this.mesh.visible = this.ring.filled > 0;
  }

  /** 目前留在場上的彈孔數（≤ 上限）。 */
  get count(): number {
    return this.ring.filled;
  }

  clear(): void {
    this.ring.reset();
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
