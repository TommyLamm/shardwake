// 任務目標的光（M7-20）：進度刻度環、撤離星圖、通天光柱、晶核與收集區的圈、目標導引線與刺殺目標的字形。
// 全部是同一個實例化四邊形網格＋一支著色器（一個 draw call）；刺殺目標的字形要穿牆看得到，另用一個關掉深度測試的網格，只有目標在場時才畫。
//
// 每種形狀都是「到筆畫的距離（m）」：發光的芯、飽和的色帶、深色外緣（亮地面、白天空前都看得到）。顏色只有兩種：
//   interact 可以去、可以按的地方      aegis 進行中的進度與完成
// 線條最細不小於螢幕上約 1.5 px，遠看不會閃爍或消失。
import * as THREE from 'three';
import { GLSL_GLYPH, GLYPH_TEXTURE } from '@/fx/glyphTexture';
import { GLSL_CULL, InstancedAttributes, createQuadGeometry } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';
import { watchProps } from '@/world/PropBatch';

export const OBJECTIVE_FORM = { progress: 0, star: 1, beam: 2, link: 3, guide: 4, zone: 5, glyph: 6 } as const;
export type ObjectiveForm = keyof typeof OBJECTIVE_FORM;

const vertex = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iDir;   // 沿線的向量（m）、已走過的長度
attribute vec3 iHot;   // 主色（線性 HDR）
attribute vec3 iFill;  // 進度的顏色
attribute vec4 iA;     // 形狀、半徑或半寬、高度、不透明度
attribute vec4 iB;     // 進度 0–1、中斷 0–1、旋轉（rad）、字形或開始時間
uniform float uTime;
varying vec2 vPos;     // 四邊形內的位置（m）
varying vec3 vHot;
varying vec3 vFill;
varying vec4 vA;
varying vec4 vB;
varying float vPx;
varying float vAlong;
void main() {
  float form = iA.x;
  if (iA.w <= 0.002) { ${GLSL_CULL} }
  float dist = length(cameraPosition - iPos);
  vHot = iHot;
  vFill = iFill;
  vA = iA;
  vB = iB;
  vPx = dist * 0.0011;
  vAlong = 0.0;
  vec3 world;
  vec3 toCam = cameraPosition - iPos;
  float xz = length(toCam.xz);
  vec3 side = xz > 1e-4 ? vec3(toCam.z, 0.0, -toCam.x) / xz : vec3(1.0, 0.0, 0.0);
  if (form < 1.5 || (form > 4.5 && form < 5.5)) {
    float r = iA.y * 1.06 + vPx * 4.0;
    vPos = position.xy * r;
    // 遠處把貼地的圈抬高一點，不會和地面閃爍。
    world = iPos + vec3(vPos.x, 0.03 + min(0.12, dist * 0.002), vPos.y);
  } else if (form < 2.5) {
    float w = iA.y + vPx * 3.0;
    vPos = vec2(position.x * w, (position.y * 0.5 + 0.5) * iA.z);
    world = iPos + side * vPos.x + vec3(0.0, vPos.y, 0.0);
  } else if (form < 4.5) {
    float len = max(length(iDir.xyz), 1e-3);
    vec3 axis = iDir.xyz / len;
    vec3 s = form < 3.5 ? cross(toCam, axis) : cross(vec3(0.0, 1.0, 0.0), axis);
    float sl = length(s);
    s = sl > 1e-4 ? s / sl : vec3(1.0, 0.0, 0.0);
    float w = iA.y + vPx * 3.0;
    float y = position.y * 0.5 + 0.5;
    vPos = vec2(position.x * w, y * len);
    vAlong = iDir.w + y * len;
    world = iPos + iDir.xyz * y + s * vPos.x + vec3(0.0, form < 3.5 ? 0.0 : 0.05, 0.0);
  } else {
    // 朝向鏡頭的字形：再遠也至少有這麼大。
    float r = max(iA.y, dist * 0.016);
    vPos = position.xy;
    vA.y = r;
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    world = iPos + (right * position.x + up * position.y) * r + vec3(0.0, r, 0.0);
  }
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragment = /* glsl */ `
uniform float uTime;
uniform vec3 uRimColor;
varying vec2 vPos;
varying vec3 vHot;
varying vec3 vFill;
varying vec4 vA;
varying vec4 vB;
varying float vPx;
varying float vAlong;
${GLSL_GLYPH}
const float TAU = 6.2831853;
float angleOf(vec2 p) { return dot(p, p) > 1e-8 ? atan(p.x, -p.y) : 0.0; }
float hash1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
/** 芯、色帶、深色外緣。 */
vec4 ink(float d, float w, vec3 hot) {
  float core = 1.0 - smoothstep(-w * 0.5, 0.0, d);
  float body = 1.0 - smoothstep(w * 0.5, w * 0.9 + 0.01, d);
  float rim = 1.0 - smoothstep(w * 0.9, w * 2.0 + 0.03, d);
  vec3 col = mix(uRimColor, hot * 0.2, body);
  return vec4(mix(col, hot, core), max(core, max(body * 0.9, rim * 0.6)));
}
void over(inout vec4 a, vec4 b) { a = vec4(mix(a.rgb, b.rgb, b.a), max(a.a, b.a)); }
float bar(float x, float at, float w) { return abs(x - at) - w; }
void main() {
  float form = vA.x;
  float R = vA.y;
  float r = length(vPos);
  vec4 c = vec4(uRimColor, 0.0);
  float w = 0.035 + vPx;
  if (form < 0.5) {
    // 刻度環：外圈 60 格刻度依進度由北順時針填滿；中斷時整圈碎成幾段、不再轉。
    float ang = angleOf(vPos) + 3.14159265;
    float turn = ang + vB.z;
    float cut = vB.y;
    float seg = TAU / 9.0;
    float i = floor(turn / seg);
    float la = abs(turn - (i + 0.5) * seg) / (seg * 0.5);
    float gap = cut > 0.5 ? (la - 0.52) * r * seg * 0.5 : -1.0;
    float shift = cut > 0.5 ? (hash1(i + 3.0) - 0.5) * 0.36 : 0.0;
    over(c, ink(max(bar(r, R - 0.06 + shift, 0.045 + vPx * 0.6), gap), w, vHot));
    // 三道內弧，跟著轉。
    float arcSeg = TAU / 3.0;
    float k = floor(turn / arcSeg);
    float lk = abs(turn - (k + 0.5) * arcSeg) / (arcSeg * 0.5);
    if (cut < 0.5) over(c, ink(max(bar(r, R * 0.9, 0.02), (lk - 0.62) * r), w * 0.8, vHot * 0.6));
    // 刻度。
    float tick = TAU / 60.0;
    float ti = floor(ang / tick);
    float ta = (ang - (ti + 0.5) * tick) * r;
    float on = step(ti + 0.5, vB.x * 60.0);
    float big = mod(ti, 5.0) < 0.5 ? 0.42 : 0.26;
    float td = max(abs(ta) - (on > 0.5 ? 0.2 : 0.03), bar(r, R - 0.24 - big * 0.5, big * 0.5));
    over(c, ink(td, w * 0.9, on > 0.5 ? vFill : vHot * 0.45));
    c.a = max(c.a, (1.0 - smoothstep(R * 0.55, R, r)) * 0.0);
  } else if (form < 1.5) {
    // 撤離星圖：兩道圈、八顆連線的星，停留時外圈填滿。
    float ang = angleOf(vPos) + 3.14159265;
    float on = step(ang / TAU, vB.x);
    over(c, ink(bar(r, R - 0.09, 0.07), w, on > 0.5 ? vFill : vHot * 0.55));
    over(c, ink(bar(r, R * 0.8, 0.012), w * 0.8, vHot * 0.7));
    vec2 prev = vec2(0.0);
    for (int i = 0; i < 9; i++) {
      float f = float(i);
      float a = f * 2.39996 + 0.4 + uTime * 0.04;
      vec2 q = i == 0 ? vec2(0.0) : vec2(cos(a), sin(a)) * R * (0.2 + 0.062 * f);
      vec2 e = q - prev;
      float h = clamp(dot(vPos - prev, e) / max(dot(e, e), 1e-4), 0.0, 1.0);
      if (i > 0) over(c, ink(length(vPos - prev - e * h) - 0.004, w * 0.6, vHot * 0.45));
      vec2 s = abs(vPos - q);
      float star = min(s.x + s.y * 5.0, s.y + s.x * 5.0) * 0.45 - (0.07 + 0.03 * hash1(f));
      over(c, ink(max(star, length(s) - 0.3), w * 0.7, i == 0 ? vFill : vHot));
      prev = q;
    }
  } else if (form < 2.5) {
    // 通天光柱：細芯、兩條繞著上升的線，頂端不收尖（接到碎晶航跡）。
    float t = vPos.y / vA.z;
    float x = abs(vPos.x);
    float s = sin(vPos.y * 0.55 - uTime * 2.2) * R * 0.55;
    float near = 1.0 - smoothstep(20.0, 60.0, vPos.y);
    float d = min(x - 0.07 - vPx, near > 0.01 ? min(abs(vPos.x - s), abs(vPos.x + s)) - 0.02 - vPx * 0.5 : 10.0);
    c = ink(d, w * 1.4, vHot);
    float veil = (1.0 - smoothstep(0.0, R, x)) * 0.16;
    c = vec4(c.a > veil ? c.rgb : vHot * 0.35, max(c.a, veil));
    c.a *= smoothstep(0.0, 0.8, vPos.y) * (1.0 - 0.45 * t);
  } else if (form < 3.5) {
    // 連到碎晶航跡的一道光：越遠越細，沿線有往上流的碎晶。
    float len = max(vA.z, 1.0);
    float t = clamp(vPos.y / len, 0.0, 1.0);
    float cell = floor(vPos.y / 5.0 - uTime * 1.6);
    float yy = (fract(vPos.y / 5.0 - uTime * 1.6) - 0.5) * 5.0;
    vec2 q = vec2(vPos.x - (hash1(cell) - 0.5) * R * 1.2, yy);
    float shard = (abs(q.x) / 0.2 + abs(q.y) / 1.1 - 1.0) * 0.12 - vPx * 0.4;
    c = ink(min(abs(vPos.x) - 0.05 - vPx * (1.0 - t), shard), w * 1.2, vHot);
    c.a *= (1.0 - t) * (1.0 - t * 0.5);
  } else if (form < 4.5) {
    // 導引線：淡晶紋——細線上每 1.5 m 一個往前指的箭形，從腳下往前亮過去再淡掉。
    float age = uTime - vB.w;
    float head = age * 14.0;
    float life = 1.0 - smoothstep(1.3, 2.0, age);
    float y = fract(vAlong / 1.5 - age * 0.5) * 1.5 - 0.75;
    float arrow = abs(abs(vPos.x) + (y - 0.12) * 0.9) * 0.74 - 0.035;
    arrow = max(arrow, abs(vPos.x) - 0.3);
    float d = min(arrow, abs(vPos.x) - 0.008);
    c = ink(d, 0.03 + vPx, vHot);
    c.a *= life * (1.0 - smoothstep(head - 1.0, head, vAlong)) * smoothstep(0.0, 1.0, vAlong) * (1.0 - smoothstep(vB.x - 2.5, vB.x, vAlong));
  } else if (form < 5.5) {
    // 晶核與收集區：一道圈加四個往中央指的箭形（和抓鉤提示的雙環不同）。
    over(c, ink(bar(r, R - 0.05, 0.022 + vPx * 0.4), w, vHot));
    vec2 q = abs(vPos.x) > abs(vPos.y) ? vec2(vPos.y, abs(vPos.x)) : vec2(vPos.x, abs(vPos.y));
    float size = min(0.5, R * 0.22);
    float y = q.y - (R - size * (1.35 + 0.25 * sin(uTime * 2.4)));
    float arrow = max(abs(y - abs(q.x) * 0.9) * 0.74 - 0.03 - vPx * 0.4, abs(q.x) - size * 0.7);
    over(c, ink(arrow, w, vHot));
    float on = step((angleOf(vPos) + 3.14159265) / TAU, vB.x);
    if (vB.x > 0.0) over(c, ink(bar(r, R - 0.22, 0.05), w, on > 0.5 ? vFill : vHot * 0.3));
  } else {
    // 刺殺目標：菱形框裡的字形。
    float px = vPx / max(R, 0.01);
    float d = abs(abs(vPos.x) + abs(vPos.y) - 0.9) * 0.707 - 0.035 - px * 0.5;
    d = min(d, glyphEdge(vB.w, vPos / 0.6) * 0.6 - 0.02);
    float back = 1.0 - smoothstep(0.86, 0.9, abs(vPos.x) + abs(vPos.y));
    c = ink(d, 0.07 + px, vHot);
    if (back * 0.55 > c.a) c = vec4(uRimColor, back * 0.55);
  }
  c.a *= vA.w;
  if (c.a < 0.004) discard;
  gl_FragColor = c;
}
`;

const CAPACITY = 48;
const _c = new THREE.Color();
const _at = new THREE.Vector3();
const _sphere = new THREE.Sphere();

/** 發光色：角色色 × 定標強度（線性 HDR）。 */
export function objectiveGlow(hex: number, out: THREE.Color, k = 1): THREE.Color {
  return out.set(hex).multiplyScalar(calibratedGlow(hex, 0, GLOW_TARGET) * k);
}

export interface ObjectiveQuad {
  form: ObjectiveForm;
  pos: Readonly<Vec3Like>;
  /** 主色、進度色（角色色）。 */
  color: number;
  fill?: number;
  /** 半徑或半寬、高度（m）。 */
  size: number;
  height?: number;
  alpha?: number;
  /** 沿線的向量與起點已走過的長度。 */
  dir?: Readonly<Vec3Like>;
  along?: number;
  /** 進度 0–1、中斷、旋轉、字形編號或開始時間。 */
  progress?: number;
  broken?: boolean;
  spin?: number;
  extra?: number;
}

/** 每畫面重寫一次的小清單：begin() → add(…)… → end()。 */
export class ObjectiveFx {
  readonly root = new THREE.Group();
  readonly mesh: THREE.Mesh;
  /** 穿牆的字形（刺殺目標）。 */
  readonly through: THREE.Mesh;
  private readonly sets: { attrs: InstancedAttributes; geometry: THREE.InstancedBufferGeometry; n: number; cap: number }[];
  private readonly materials: THREE.ShaderMaterial[];
  private readonly unwatch: () => void;

  constructor() {
    this.root.name = 'mission:fx';
    const uniforms = { uTime: { value: 0 }, uRimColor: { value: new THREE.Color(0x0b1118) }, tGlyph: GLYPH_TEXTURE };
    const make = (name: string, cap: number, depthTest: boolean): THREE.Mesh => {
      const geometry = createQuadGeometry(false);
      const attrs = new InstancedAttributes(geometry, cap, { iPos: 3, iDir: 4, iHot: 3, iFill: 3, iA: 4, iB: 4 });
      const material = new THREE.ShaderMaterial({ name, vertexShader: vertex, fragmentShader: fragment, uniforms, transparent: true, depthWrite: false, depthTest, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.renderOrder = depthTest ? 5 : 30;
      mesh.visible = false;
      this.root.add(mesh);
      this.sets.push({ attrs, geometry, n: 0, cap });
      this.materials.push(material);
      return mesh;
    };
    this.sets = [];
    this.materials = [];
    this.mesh = make('mission:fx', CAPACITY, true);
    this.through = make('mission:through', 2, false);
    this.unwatch = watchProps(this);
  }

  fresh = false;

  /** 這個畫面有東西要畫。 */
  get visible(): boolean {
    return this.mesh.visible || this.through.visible;
  }

  begin(time: number): void {
    this.materials[0]!.uniforms.uTime!.value = time;
    for (const s of this.sets) s.n = 0;
  }

  add(q: Readonly<ObjectiveQuad>): void {
    const s = this.sets[q.form === 'glyph' ? 1 : 0]!;
    if (s.n >= s.cap) return;
    const i = s.n++;
    const a = s.attrs;
    const put = (name: string, x: number, y: number, z: number, w?: number): void => {
      const arr = a.array(name);
      const n = w === undefined ? 3 : 4;
      arr[i * n] = x;
      arr[i * n + 1] = y;
      arr[i * n + 2] = z;
      if (w !== undefined) arr[i * n + 3] = w;
    };
    put('iPos', q.pos.x, q.pos.y, q.pos.z);
    put('iDir', q.dir?.x ?? 0, q.dir?.y ?? 0, q.dir?.z ?? 0, q.along ?? 0);
    objectiveGlow(q.color, _c);
    put('iHot', _c.r, _c.g, _c.b);
    objectiveGlow(q.fill ?? q.color, _c, 1.15);
    put('iFill', _c.r, _c.g, _c.b);
    put('iA', OBJECTIVE_FORM[q.form], q.size, q.height ?? 0, q.alpha ?? 1);
    put('iB', q.progress ?? 0, q.broken ? 1 : 0, q.spin ?? 0, q.extra ?? 0);
    a.touch(i);
  }

  end(): void {
    this.sets.forEach((s, k) => {
      s.attrs.flush();
      s.geometry.instanceCount = s.n;
      (k === 0 ? this.mesh : this.through).visible = s.n > 0;
    });
    this.fresh = true;
  }

  /** 主要的一批：全部在視野外就不畫（繪製前，cullProps）。 */
  cull(frustum: THREE.Frustum): void {
    this.fresh = false;
    const s = this.sets[0]!;
    if (s.n === 0) return;
    const pos = s.attrs.array('iPos');
    const dir = s.attrs.array('iDir');
    const a = s.attrs.array('iA');
    let seen = false;
    for (let i = 0; i < s.n && !seen; i++) {
      // 尺寸、高度與沿線的長度都算進半徑：寧可多畫，不會少畫。
      const r = (a[i * 4 + 1]! + a[i * 4 + 2]! + Math.hypot(dir[i * 4]!, dir[i * 4 + 1]!, dir[i * 4 + 2]!)) * 1.5 + 0.5;
      seen = frustum.intersectsSphere(_sphere.set(_at.set(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!), r));
    }
    this.mesh.visible = seen;
  }

  dispose(): void {
    this.unwatch();
    this.root.removeFromParent();
    for (const s of this.sets) s.geometry.dispose();
    for (const m of this.materials) m.dispose();
  }
}
