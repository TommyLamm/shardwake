// 精英象徵物的光（M7-20）：一個實例化四邊形網格（一個 draw call），每片自己帶中心與兩個軸，形狀由編號決定。
//   plate   反射護盾的鏡面六角片：天空與地面的倒影、移動的反光、紅邊
//   bounce  彈回：一條淡色的線打進來，在鏡面折成一支往外的紅色箭——「打了會彈回來」
//   hold    頭上的停火牌：六角框裡一道橫杠
//   streak  迅捷的殘影　arc 天線之間的電弧　ring 傳送留下的碎環
// 全部是到筆畫的距離＋深色外緣（亮背景也看得到）；沒有除以零、負數的次方或零長度的正規化。
import * as THREE from 'three';
import { FX_LOOK_UNIFORMS, GLSL_CULL, InstancedAttributes, createQuadGeometry } from '@/fx/instanced';

export const ELITE_FORM = { plate: 0, bounce: 1, hold: 2, streak: 3, arc: 4, ring: 5 } as const;
export type EliteForm = keyof typeof ELITE_FORM;

const vertex = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iX;
attribute vec3 iY;
attribute vec3 iCol;
attribute vec4 iB;    // 形狀、不透明度、參數、亂數
varying vec2 vP;
varying vec3 vCol;
varying vec4 vB;
varying vec3 vN;
varying vec3 vView;
varying float vPx;
void main() {
  if (iB.y <= 0.003) { ${GLSL_CULL} }
  vP = position.xy;
  vCol = iCol;
  vB = iB;
  vec3 world = iPos + iX * position.x + iY * position.y;
  vN = cross(iX, iY);
  vView = world - cameraPosition;
  // 一個像素約是四邊形的多少（細線不閃爍）。
  vPx = length(cameraPosition - iPos) * 0.0011 / max(length(iY), 1e-3);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragment = /* glsl */ `
uniform float uTime;
uniform vec3 uRim;
uniform float uFlicker;
varying vec2 vP;
varying vec3 vCol;
varying vec4 vB;
varying vec3 vN;
varying vec3 vView;
varying float vPx;
vec3 unit(vec3 v) { return v / max(length(v), 1e-5); }
float hexD(vec2 p, float r) { p = abs(p); return max(p.x * 0.866 + p.y * 0.5, p.y) - r; }
float seg(vec2 p, vec2 a, vec2 b) { vec2 e = b - a; float h = clamp(dot(p - a, e) / max(dot(e, e), 1e-5), 0.0, 1.0); return length(p - a - e * h); }
float hash1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
vec4 ink(float d, float w, vec3 hot) {
  float core = 1.0 - smoothstep(-w * 0.4, w * 0.15, d);
  float rim = 1.0 - smoothstep(w * 0.5, w * 1.6 + 0.01, d);
  return vec4(mix(uRim, hot, core), max(core, rim * 0.75));
}
void over(inout vec4 a, vec4 b) { a = vec4(mix(a.rgb, b.rgb, b.a), max(a.a, b.a)); }
void main() {
  float form = vB.x;
  vec4 c = vec4(0.0);
  float w = 0.05 + vPx;
  if (form < 0.5) {
    float d = hexD(vP, 0.88);
    if (d > 0.12) discard;
    // 倒影：反射方向往上是亮的天、水平一道暗線、往下是暖的地。
    vec3 n = unit(vN);
    vec3 v = unit(vView);
    if (dot(n, v) > 0.0) n = -n;
    vec3 r = reflect(v, n);
    float y = r.y + vP.y * 0.22 + vP.x * 0.1;
    vec3 sky = mix(vec3(0.42, 0.5, 0.58), vec3(1.15, 1.2, 1.25), smoothstep(0.05, 0.7, y));
    vec3 ground = mix(vec3(0.1, 0.09, 0.09), vec3(0.4, 0.34, 0.28), smoothstep(-0.02, -0.6, y));
    vec3 mirror = mix(ground, sky, smoothstep(-0.03, 0.03, y));
    // 斜著掃過的反光。
    float sweep = fract(uTime * 0.35 + vB.w) * 4.0 - 2.0;
    float glint = 1.0 - smoothstep(0.0, 0.16, abs(vP.x * 0.8 + vP.y * 0.6 - sweep));
    mirror += vec3(1.3) * glint;
    float fill = 1.0 - smoothstep(-0.01, 0.01, d);
    float close = vB.z;
    c = vec4(mirror, fill * (0.42 + 0.3 * glint + 0.25 * (1.0 - close)));
    over(c, ink(abs(d + 0.05) - 0.025, w, vCol));
  } else if (form < 1.5) {
    // 進來的線（左上 → 鏡面）與彈回的箭（鏡面 → 左下）；鏡面在右邊 x = 0.8。
    vec2 hit = vec2(0.72, 0.0);
    vec2 from = vec2(-0.8, 0.72);
    vec2 to = vec2(-0.78, -0.66);
    float cyc = fract(uTime * 1.1 + vB.w);
    float dIn = seg(vP, from, hit) - 0.02 - vPx * 0.4;
    float along = clamp(dot(vP - from, hit - from) / dot(hit - from, hit - from), 0.0, 1.0);
    float dash = step(0.45, fract(along * 5.0 - uTime * 3.0));
    vec4 a = ink(dIn, w * 0.8, vec3(1.0, 0.95, 0.85));
    a.a *= 0.35 + 0.55 * dash;
    c = a;
    vec2 dir = normalize(to - hit);
    vec2 side = vec2(-dir.y, dir.x);
    vec2 q = vec2(dot(vP - to, side), dot(vP - to, -dir));
    float head = max(abs(q.x) * 0.9 - q.y * 0.55, q.y - 0.42);
    float dOut = min(seg(vP, hit, to - dir * 0.3) - 0.055 - vPx * 0.5, head);
    vec4 b = ink(dOut, w, vCol);
    float run = 1.0 - smoothstep(0.0, 0.35, abs(length(vP - hit) - cyc * 2.0));
    b.rgb *= 0.8 + 0.7 * run;
    over(c, b);
    // 命中點的閃光。
    float star = length(vP - hit) - 0.05 - 0.09 * (1.0 - cyc);
    over(c, ink(star, w, vec3(1.8, 1.7, 1.6)));
  } else if (form < 2.5) {
    float d = hexD(vP, 0.8);
    float back = 1.0 - smoothstep(-0.02, 0.02, d);
    c = vec4(uRim, back * 0.7);
    over(c, ink(abs(d + 0.07) - 0.055, w, vCol));
    vec2 q = abs(vP) - vec2(0.42, 0.1);
    over(c, ink(max(q.x, q.y), w * 0.7, vec3(1.7)));
  } else if (form < 3.5) {
    // 殘影：頭亮尾淡的三道線。
    float t = vP.x * 0.5 + 0.5;
    float d = min(abs(vP.y), min(abs(vP.y - 0.6) + 0.02, abs(vP.y + 0.6) + 0.02)) - 0.06 * t;
    c = ink(d, 0.09 + vPx, vCol);
    c.a *= t * t;
  } else if (form < 4.5) {
    // 電弧：每 0.09 s 換一條折線（減少閃爍時不跳）。
    float k = uFlicker > 0.5 ? floor(uTime * 11.0) : 0.0;
    float x = (vP.x * 0.5 + 0.5) * 6.0;
    float i = floor(x);
    float y0 = i < 0.5 ? 0.0 : hash1(i + k * 7.0 + vB.w * 31.0) - 0.5;
    float y1 = i > 4.5 ? 0.0 : hash1(i + 1.0 + k * 7.0 + vB.w * 31.0) - 0.5;
    float d = abs(vP.y - mix(y0, y1, fract(x)) * 1.3) * 0.7 - 0.05;
    c = ink(d, 0.12 + vPx, vCol);
  } else {
    // 碎環：六段，留著的時候往外散、變淡。
    float r = length(vP);
    float a = r > 1e-4 ? atan(vP.y, vP.x) / 6.2831853 + 0.5 : 0.0;
    float s = fract(a * 6.0 + vB.w);
    float R = 0.55 + 0.35 * vB.z;
    float d = max(abs(r - R - 0.06 * (hash1(floor(a * 6.0 + vB.w)) - 0.5)) - 0.03, (abs(s - 0.5) - 0.32) * r);
    c = ink(d, w, vCol);
  }
  c.a *= vB.y;
  if (c.a < 0.004) discard;
  gl_FragColor = c;
}
`;

export class EliteFx {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  count = 0;
  private readonly attrs: InstancedAttributes;
  private readonly geometry: THREE.InstancedBufferGeometry;

  constructor(readonly capacity = 256) {
    this.geometry = createQuadGeometry(false);
    this.attrs = new InstancedAttributes(this.geometry, capacity, { iPos: 3, iX: 3, iY: 3, iCol: 3, iB: 4 });
    this.material = new THREE.ShaderMaterial({
      name: 'elite:fx',
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: { uTime: { value: 0 }, uRim: { value: new THREE.Color(0x0b1118) }, uFlicker: FX_LOOK_UNIFORMS.uFlicker },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'elite:fx';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
  }

  begin(time: number): void {
    this.material.uniforms.uTime!.value = time;
    this.count = 0;
  }

  /** x、y 是四邊形的半軸（m）。 */
  add(form: EliteForm, pos: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, color: THREE.Color, alpha = 1, param = 0, seed = 0): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    const a = this.attrs;
    pos.toArray(a.array('iPos'), i * 3);
    x.toArray(a.array('iX'), i * 3);
    y.toArray(a.array('iY'), i * 3);
    color.toArray(a.array('iCol'), i * 3);
    const b = a.array('iB');
    b[i * 4] = ELITE_FORM[form];
    b[i * 4 + 1] = alpha;
    b[i * 4 + 2] = param;
    b[i * 4 + 3] = seed;
    a.touch(i);
  }

  end(): void {
    this.attrs.flush();
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
