// 曳光（M1-11；M7-18 改成五種畫法）：從槍口到命中點的拉長發光四邊形（面向相機），一個 draw call。
// speed > 0 時是一段往前飛的光束（長度 length；0 = 從起點畫到頭），speed = 0 時整條立即出現（磁軌狙擊、光束槍）；都在 life 內快速淡出。
// 顏色分兩層：芯（象牙白，永遠不換）與外緣（淡金；有元素時換成元素色）。
//   streak 亮頭短尾　shock 粗、一節一節的壓縮波　rail 整條亮線，淡掉時斷成一節一節（環另外用 ring 畫）
//   beam 內芯加兩股外螺旋（時間用共用的時鐘，所以重寫同一個槽位也連續）　trio 細長、留著淡淡的尾跡　ring 垂直於彈道的淡環
// 自己的彈道在離起點 near 公尺內不畫，之後 0.8 m 淡入（不擋準星）；range = 幾公尺外消失。
import * as THREE from 'three';
import { FX_LOOK_UNIFORMS, GLSL_BILLBOARD_SIDE, GLSL_CULL, GLSL_FX_RIM, InstancedAttributes, createQuadGeometry, writeColor } from '@/fx/instanced';
import { RingAllocator } from '@/fx/ring';
import type { Vec3Like } from '@/physics/Physics';

export const TRACER_STYLE = { streak: 0, shock: 1, rail: 2, beam: 3, trio: 4, ring: 5 } as const;
export type TracerStyle = keyof typeof TRACER_STYLE;
/** near 之後幾公尺內淡入。 */
export const TRACER_NEAR_FADE = 0.8;
/** 四邊形比芯寬幾倍（外緣、螺旋與深色外緣都畫在裡面）。 */
const EXTENT = 3.2;
/** 軌道線斷開與環的間隔（m）。 */
export const RAIL_STEP = 2.4;

const vertexShader = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aEnd;
attribute vec4 aParams; // 出生時間、存在時間、寬度、速度
attribute vec4 aColor;  // rgb、拖尾長度（0 = 從起點畫到頭）
attribute vec4 aEdge;   // 外緣 rgb、畫法
attribute vec4 aMore;   // 起點淨空（m）、消失距離（m；0 = 不消失）、亂數、整體亮度
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vEdge;
varying vec3 vRun;  // 沿線的位置（m）、頭的位置（m）、進度 0–1
flat varying vec4 vKind; // 畫法、淨空、消失距離、亂數
${GLSL_BILLBOARD_SIDE}
void main() {
  float age = uTime - aParams.x;
  float life = max( aParams.y, 1e-4 );
  if (age < 0.0 || age >= life) { ${GLSL_CULL} }
  vec3 d = aEnd - aStart;
  float dist = length(d);
  vec3 axis = dist > 1e-4 ? d / dist : vec3(0.0, 0.0, -1.0);
  float t = age / life;
  float style = aEdge.w;
  vec3 world;
  if (style > 4.5) {
    // 垂直於彈道的環：由內往外張開。
    vec3 up = abs(axis.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 a = normalize(cross(up, axis));
    vec3 b = cross(axis, a);
    float r = aParams.z * (0.35 + 0.65 * (1.0 - (1.0 - t) * (1.0 - t)));
    vec2 q = vec2(position.x * 2.0 - 1.0, position.y);
    // 永遠讓正面朝向相機（不做雙面材質）。
    if (dot(cameraPosition - aStart, axis) < 0.0) q.x = -q.x;
    world = aStart + (a * q.x + b * q.y) * r;
    vUv = q;
    vRun = vec3(0.0, 0.0, t);
  } else {
    float speed = aParams.w;
    float head = speed > 0.0 ? min(dist, age * speed) : dist;
    float tail = aColor.w > 0.0 && speed > 0.0 ? clamp(age * speed - aColor.w, 0.0, dist) : 0.0;
    if (head - tail < 1e-4) { ${GLSL_CULL} }
    float s = mix(tail, head, position.x);
    vec3 p = aStart + axis * s;
    vec3 side = billboardSide(axis, p);
    vec4 view = viewMatrix * vec4(p, 1.0);
    // 遠處至少 1.4 px 寬（以 1080p 估計），細的彈道才不會斷斷續續。
    float w = max(aParams.z * 0.5, -view.z * 1.3e-3 / max(projectionMatrix[1][1], 1e-3));
    world = p + side * (position.y * w * ${EXTENT.toFixed(1)});
    vUv = position.xy;
    vRun = vec3(s, head, t);
  }
  vKind = vec4(style, aMore.xyz);
  vColor = aColor.rgb * aMore.w;
  vEdge = aEdge.rgb * aMore.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vEdge;
varying vec3 vRun;
flat varying vec4 vKind;
${GLSL_FX_RIM}
void main() {
  float style = vKind.x;
  float t = vRun.z;
  float near = vKind.y > 0.0 ? smoothstep(vKind.y, vKind.y + ${TRACER_NEAR_FADE.toFixed(1)}, vRun.x) : 1.0;
  float far = vKind.z > 0.0 ? 1.0 - smoothstep(vKind.z * 0.6, vKind.z, vRun.x) : 1.0;
  float show = near * far;
  float core;
  float edge;
  if (style > 4.5) {
    float r = length(vUv);
    float w = 0.05 + 0.1 * (1.0 - t);
    float line = 1.0 - smoothstep(0.0, w, abs(r - 0.86));
    float fade = (1.0 - t) * smoothstep(0.0, 0.08, t);
    core = line * line * fade * 0.55;
    edge = line * fade * 0.7;
    show = 1.0;
  } else {
    float y = abs(vUv.y) * ${EXTENT.toFixed(1)};  // 芯的半寬 = 1
    float s = vRun.x;
    float back = max(0.0, vRun.y - s);   // 離頭多遠（m）
    float fade = 1.0 - t * t;
    core = 1.0 - smoothstep(0.35, 1.0, y);
    edge = exp(-max(0.0, y - 0.5) * 1.7) * (1.0 - smoothstep(2.4, 3.1, y));
    if (style < 0.5) {
      float along = mix(0.12, 1.0, vUv.x * vUv.x);
      float head = 1.0 + 1.3 * exp(-back * 3.0);
      core *= along * head * fade;
      edge *= along * 0.75 * fade;
    } else if (style < 1.5) {
      // 壓縮波：一節一節的菱形，越後面越淡。
      float cell = abs(fract(s / 1.5 - 0.5) * 2.0 - 1.0);
      float lobe = 1.0 - smoothstep(0.0, 0.35 + 2.4 * cell * cell, y);
      float tail = exp(-back * 0.05) * (1.0 - t) * (1.0 - 0.45 * t);
      core *= (0.45 + 0.55 * cell) * tail * 1.25;
      edge = lobe * tail * 0.95;
    } else if (style < 2.5) {
      // 軌道：先整條亮，之後斷成一節一節。
      float cell = abs(fract(s / ${RAIL_STEP.toFixed(1)}) * 2.0 - 1.0);
      float cut = mix(1.0, smoothstep(0.25, 0.75, cell), smoothstep(0.18, 0.5, t));
      float glow = pow(max(1.0 - t, 0.0), 2.4);
      core *= cut * min(1.0, glow * 1.6);
      edge *= cut * (0.25 + 0.75 * glow) * (1.0 - t);
    } else if (style < 3.5) {
      // 光束：內芯 + 兩股反相的螺旋。
      float ph = s * 3.0 - uTime * 30.0;
      float yy = vUv.y * ${EXTENT.toFixed(1)};
      float a = 1.0 - smoothstep(0.12, 0.55, abs(yy - 2.0 * sin(ph)));
      float b = 1.0 - smoothstep(0.12, 0.55, abs(yy + 2.0 * sin(ph)));
      float za = 0.55 + 0.45 * cos(ph);
      float helix = max(a * za, b * (1.1 - za));
      float hold = 1.0 - smoothstep(0.6, 1.0, t);
      core = (1.0 - smoothstep(0.2, 0.62, y)) * (0.85 + 0.15 * fxFlicker(sin(s * 9.0 - uTime * 60.0))) * hold;
      edge = max(edge * 0.55, helix * 0.95) * hold;
    } else {
      // 點放：亮頭飛過之後整條留著淡淡的線。
      float head = exp(-back * 0.35);
      float stay = pow(max(1.0 - t, 0.0), 1.2);
      core *= max(head, 0.5 * stay) * fade;
      edge *= max(head, 0.42 * stay) * fade;
    }
  }
  core = clamp(core * show, 0.0, 1.6);
  edge = clamp(edge * show, 0.0, 1.0);
  float a = min(1.0, max(core, edge));
  vec3 hot = vColor * core + vEdge * edge * (1.0 - 0.8 * min(core, 1.0));
  gl_FragColor = fxRim(hot, a, min(1.0, edge * 1.6));
}
`;

const _c = new THREE.Color();

export interface TracerSpawn {
  color: THREE.ColorRepresentation;
  intensity: number;
  width: number;
  life: number;
  /** m/s；0 = 整條立即出現。 */
  speed: number;
  /** 拖尾長度（m；0 = 從起點畫到頭）。 */
  length: number;
  /** 外緣色（省略 = 和芯相同）與亮度。 */
  edge?: THREE.ColorRepresentation | undefined;
  edgeIntensity?: number | undefined;
  style?: number | undefined;
  /** 離起點幾公尺內不畫（0 = 都畫）、幾公尺外消失（0 = 不消失）。 */
  near?: number | undefined;
  range?: number | undefined;
  /** 整體亮度倍率。 */
  gain?: number | undefined;
}

/** 彈道在離起點 s 公尺處的不透明度倍率（與著色器相同；測試用）。 */
export function tracerShow(s: number, near: number, range: number): number {
  const st = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return (near > 0 ? st(near, near + TRACER_NEAR_FADE, s) : 1) * (range > 0 ? 1 - st(range * 0.6, range, s) : 1);
}

/** 曳光的實際存在時間：飛行的光束至少要飛完全程（上限 0.6 s）。 */
export function tracerLife(distance: number, s: Readonly<Pick<TracerSpawn, 'life' | 'speed' | 'length'>>): number {
  if (!(s.speed > 0)) return s.life;
  return Math.min(0.6, Math.max(s.life, (distance + s.length) / s.speed));
}

export class Tracers {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly ring: RingAllocator;
  readonly attrs: InstancedAttributes;
  private aliveUntil = -Infinity;

  constructor(capacity: number) {
    const geometry = createQuadGeometry(true);
    this.attrs = new InstancedAttributes(geometry, capacity, { aStart: 3, aEnd: 3, aParams: 4, aColor: 4, aEdge: 4, aMore: 4 });
    this.ring = new RingAllocator(capacity);
    this.material = new THREE.ShaderMaterial({
      name: 'fx:tracers',
      vertexShader,
      fragmentShader,
      uniforms: { uTime: { value: 0 }, ...FX_LOOK_UNIFORMS },
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.name = 'fx:tracers';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
  }

  spawn(time: number, from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, s: Readonly<TracerSpawn>): number {
    const i = this.ring.next();
    this.write(i, time, from, to, s);
    return i;
  }

  /** 改寫一個槽位（光束：同一條一直接下去）。 */
  write(i: number, time: number, from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, s: Readonly<TracerSpawn>): void {
    const st = this.attrs.array('aStart');
    const en = this.attrs.array('aEnd');
    const par = this.attrs.array('aParams');
    const col = this.attrs.array('aColor');
    st[i * 3] = from.x;
    st[i * 3 + 1] = from.y;
    st[i * 3 + 2] = from.z;
    en[i * 3] = to.x;
    en[i * 3 + 1] = to.y;
    en[i * 3 + 2] = to.z;
    const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    const life = tracerLife(dist, s);
    par[i * 4] = time;
    par[i * 4 + 1] = life;
    par[i * 4 + 2] = s.width;
    par[i * 4 + 3] = s.speed;
    _c.set(s.color);
    writeColor(col, i * 4, _c, s.intensity);
    col[i * 4 + 3] = s.length;
    const edge = this.attrs.array('aEdge');
    const more = this.attrs.array('aMore');
    if (s.edge !== undefined) _c.set(s.edge);
    writeColor(edge, i * 4, _c, s.edgeIntensity ?? s.intensity * 0.5);
    edge[i * 4 + 3] = s.style ?? 0;
    more[i * 4] = s.near ?? 0;
    more[i * 4 + 1] = s.range ?? 0;
    more[i * 4 + 2] = (this.ring.total * 0.618) % 1;
    more[i * 4 + 3] = s.gain ?? 1;
    this.attrs.touch(i);
    if (time + life > this.aliveUntil) this.aliveUntil = time + life;
  }

  /** 移動一個槽位的起點（光束跟著槍口）。 */
  moveStart(i: number, from: Readonly<Vec3Like>): void {
    const st = this.attrs.array('aStart');
    st[i * 3] = from.x;
    st[i * 3 + 1] = from.y;
    st[i * 3 + 2] = from.z;
    this.attrs.touch(i);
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
