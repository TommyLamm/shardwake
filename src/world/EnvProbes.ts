// 關卡環境貼圖（M7-03，高與極致）：載入時在入口與最大的戰鬥區各拍一張環境（天空 + 關卡幾何），取代共用的室內環境，
// 石材與金屬反射到的才是這個地方的顏色。
// - 只拍靜態的東西：關卡網格、天空、遠景與燈光；敵人、特效、掉落物、恆星光盤（太亮，會變成一堆亮點）暫時隱藏。
// - 清楚的層（反射）用關卡，最模糊的層（漫反射的間接光）仍以共用的室內環境為主：環境光的亮度與顏色由色調檔決定，
//   不能因為拍到暗的院子就變暗或染色。亮度另外對齊室內環境的平均值，所以亮度定標與敵人的亮度不受影響。
// - 兩張依玩家的位置混合到一張固定的貼圖（live）：scene.environment 不換物件，材質不會重新檢查著色器；
//   混合比例改變時每個畫面只更新一層 mipmap（6 個 draw call）。
// - 低、中與槍模維持共用的室內環境。three 的環境貼圖一律是 256，所以換用不增加著色器程式。
import * as THREE from 'three';

/** 混合比例改變多少才更新。 */
const MIX_STEP = 0.03;
const AVERAGE_W = 16;
const AVERAGE_H = 8;

const CUBE_VERTEX = /* glsl */ `
varying vec3 vWorldDirection;
#include <common>
void main() {
  vWorldDirection = transformDirection( position, modelMatrix );
  #include <begin_vertex>
  #include <project_vertex>
  gl_Position.z = gl_Position.w;
}
`;

const MIX_FRAGMENT = /* glsl */ `
varying vec3 vWorldDirection;
uniform samplerCube tA;
uniform samplerCube tB;
uniform samplerCube tRoom;
uniform vec4 uMix; // A 的倍率、B 的倍率、層、室內環境的倍率
void main() {
  vec3 d = normalize( vWorldDirection );
  // 招牌與燈具很亮，夾住後金屬的反射才不會超過 Bloom 閾值。
  vec3 level = min( textureLod( tA, d, uMix.z ).rgb * uMix.x + textureLod( tB, d, uMix.z ).rgb * uMix.y, vec3( 2.5 ) );
  gl_FragColor = vec4( level + textureLod( tRoom, d, uMix.z ).rgb * uMix.w, 1.0 );
}
`;

const AVERAGE_FRAGMENT = /* glsl */ `
uniform samplerCube tA;
varying vec2 vUv;
void main() {
  float phi = vUv.x * 6.2831853;
  float y = vUv.y * 2.0 - 1.0; // 等面積：高度均勻分佈
  float r = sqrt( max( 0.0, 1.0 - y * y ) );
  gl_FragColor = vec4( textureLod( tA, vec3( cos( phi ) * r, y, sin( phi ) * r ), 3.0 ).rgb, 1.0 );
}
`;

/** 選第二張的位置：面積最大的區域（中心）。沒有區域時為 null。 */
export function largestArea(zones: readonly { pos: readonly [number, number, number]; size: readonly [number, number, number] }[]): THREE.Vector3 | null {
  let best: (typeof zones)[number] | null = null;
  for (const z of zones) if (!best || z.size[0] * z.size[2] > best.size[0] * best.size[2]) best = z;
  return best ? new THREE.Vector3(best.pos[0], best.pos[1] - best.size[1] / 2, best.pos[2]) : null;
}

/** 從地面往上找比較開闊的高度（避免拍在柱子或平台裡面）。 */
export function probeHeight(ground: Readonly<THREE.Vector3>, openness: (p: THREE.Vector3) => number): THREE.Vector3 {
  const p = new THREE.Vector3();
  const best = new THREE.Vector3(ground.x, ground.y + 2.5, ground.z);
  let score = -1;
  for (const h of [2.5, 4, 6, 9]) {
    const o = openness(p.set(ground.x, ground.y + h, ground.z)) - h * 0.02;
    if (o > score + 0.05) {
      score = o;
      best.copy(p);
    }
  }
  return best;
}

/** 兩張的混合比例（0 = 只用 A）：依距離，中段漸變。 */
export function probeWeight(p: Readonly<THREE.Vector3>, a: Readonly<THREE.Vector3>, b: Readonly<THREE.Vector3>): number {
  const da = p.distanceTo(a);
  const db = p.distanceTo(b);
  if (da + db < 1e-3) return 0;
  const t = Math.min(1, Math.max(0, (da / (da + db) - 0.3) / 0.4));
  return t * t * (3 - 2 * t);
}

/** 最模糊的一層（漫反射）與最清楚的一層各有多少比例來自關卡。 */
export const PROBE_SHARE = { sharp: 1, diffuse: 0.15 };

/** 第 lod 層（共 lods 層）來自關卡的比例。 */
export function levelShare(lod: number, lods: number): number {
  const t = lods > 1 ? Math.min(1, lod / (lods - 1)) : 0;
  return PROBE_SHARE.sharp + (PROBE_SHARE.diffuse - PROBE_SHARE.sharp) * t ** 1.5;
}

interface Probe {
  position: THREE.Vector3;
  map: THREE.WebGLRenderTarget | null;
  /** 對齊亮度的倍率。 */
  gain: number;
}

export interface EnvProbesOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** 拍攝前後：隱藏不拍的東西、還原。 */
  prepare: () => () => void;
  /** 每個位置拍之前：把跟著相機的天空移過去。 */
  place: (position: Readonly<THREE.Vector3>) => void;
}

export class EnvProbes {
  size = 0;
  ready = false;
  lastCaptureMs = 0;
  /** 目前混合比例（除錯）。 */
  weight = 0;
  readonly probes: [Probe, Probe] = [
    { position: new THREE.Vector3(), map: null, gain: 1 },
    { position: new THREE.Vector3(), map: null, gain: 1 },
  ];
  private readonly pmrem: THREE.PMREMGenerator;
  private cube: THREE.WebGLCubeRenderTarget | null = null;
  private live: THREE.WebGLRenderTarget | null = null;
  private readonly mixMaterial: THREE.ShaderMaterial;
  private readonly averageMaterial: THREE.ShaderMaterial;
  private readonly box: THREE.Mesh;
  private readonly boxScene = new THREE.Scene();
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mixCamera = new THREE.CubeCamera(0.1, 10, null as unknown as THREE.WebGLCubeRenderTarget);
  private averageTarget: THREE.WebGLRenderTarget | null = null;
  private roomAverage = 0;
  private room: THREE.Texture | null = null;
  /** 還沒更新的層（−1 = 全部完成）。 */
  private pendingLod = -1;
  private applied = -1;
  /** 預熱用：混合與平均的材質（沒有燈光的場景）。 */
  readonly warmScene = new THREE.Scene();

  constructor(private readonly o: EnvProbesOptions) {
    this.pmrem = new THREE.PMREMGenerator(o.renderer);
    this.mixMaterial = new THREE.ShaderMaterial({
      name: 'env:mix',
      vertexShader: CUBE_VERTEX,
      fragmentShader: MIX_FRAGMENT,
      uniforms: { tA: { value: null }, tB: { value: null }, tRoom: { value: null }, uMix: { value: new THREE.Vector4(1, 0, 0, 0) } },
      side: THREE.BackSide,
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.averageMaterial = new THREE.ShaderMaterial({
      name: 'env:average',
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy * 2.0, 0.0, 1.0 ); }',
      fragmentShader: AVERAGE_FRAGMENT,
      uniforms: { tA: { value: null } },
      blending: THREE.NoBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.box = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5), this.mixMaterial);
    this.box.frustumCulled = false;
    this.boxScene.add(this.box);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.averageMaterial);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  /** 目前給場景用的環境貼圖（沒有拍時為 null）。 */
  get texture(): THREE.Texture | null {
    return this.ready ? (this.live?.texture ?? null) : null;
  }

  /** 邊長（0 = 關閉：釋放全部）；改變後要重拍。 */
  setSize(size: number): boolean {
    if (size === this.size) return false;
    this.size = size;
    this.ready = false;
    this.cube?.dispose();
    this.cube = null;
    if (size === 0) this.release();
    this.warmScene.clear();
    if (size > 0) this.warmScene.add(this.box.clone(), new THREE.Mesh(this.box.geometry, this.averageMaterial));
    return true;
  }

  private release(): void {
    for (const p of this.probes) {
      p.map?.dispose();
      p.map = null;
    }
    this.live?.dispose();
    this.live = null;
    this.averageTarget?.dispose();
    this.averageTarget = null;
    this.mixMaterial.dispose();
    this.averageMaterial.dispose();
    this.pmrem.dispose();
  }

  /** WebGL 環境恢復之後：GPU 上的內容已經遺失，重新配置。 */
  invalidate(): void {
    this.ready = false;
    this.roomAverage = 0;
    this.cube?.dispose();
    this.cube = null;
    this.release();
  }

  private average(map: THREE.Texture): number {
    const r = this.o.renderer;
    this.averageTarget ??= new THREE.WebGLRenderTarget(AVERAGE_W, AVERAGE_H, { type: THREE.HalfFloatType, depthBuffer: false });
    this.averageMaterial.uniforms.tA!.value = map;
    r.setRenderTarget(this.averageTarget);
    r.render(this.quadScene, this.quadCamera);
    const px = new Uint16Array(AVERAGE_W * AVERAGE_H * 4);
    r.readRenderTargetPixels(this.averageTarget, 0, 0, AVERAGE_W, AVERAGE_H, px);
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) {
      const l = 0.2126 * THREE.DataUtils.fromHalfFloat(px[i]!) + 0.7152 * THREE.DataUtils.fromHalfFloat(px[i + 1]!) + 0.0722 * THREE.DataUtils.fromHalfFloat(px[i + 2]!);
      if (Number.isFinite(l)) sum += l;
    }
    return sum / (AVERAGE_W * AVERAGE_H);
  }

  /** 在兩個位置各拍一張。room：共用的室內環境（亮度的基準）。回傳花費的毫秒數。 */
  capture(room: THREE.Texture, a: Readonly<THREE.Vector3>, b: Readonly<THREE.Vector3> | null): number {
    if (this.size === 0) return 0;
    const { renderer: r, scene } = this.o;
    const t0 = performance.now();
    this.room = room;
    const prevTarget = r.getRenderTarget();
    const autoClear = r.autoClear;
    const shadows = r.shadowMap.autoUpdate;
    const environment = scene.environment;
    const restore = this.o.prepare();
    r.autoClear = true;
    r.shadowMap.autoUpdate = false;
    // 拍的時候一律用室內環境：不把上一次的結果又反射進來。
    scene.environment = room;
    try {
      this.cube ??= new THREE.WebGLCubeRenderTarget(this.size, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      if (this.roomAverage <= 0) this.roomAverage = this.average(room);
      [a, b ?? a].forEach((pos, i) => {
        const p = this.probes[i]!;
        p.position.copy(pos);
        if (i === 1 && !b) {
          p.gain = this.probes[0].gain;
          return;
        }
        const cam = new THREE.CubeCamera(0.1, 900, this.cube!);
        cam.position.copy(pos);
        this.o.place(pos);
        cam.update(r, scene);
        p.map = this.pmrem.fromCubemap(this.cube!.texture, p.map as THREE.WebGLCubeRenderTarget | null) as unknown as THREE.WebGLRenderTarget;
        const avg = this.average(p.map.texture);
        p.gain = avg > 1e-4 ? Math.min(4, Math.max(0.3, this.roomAverage / avg)) : 1;
      });
      this.live ??= this.pmrem.fromCubemap(this.cube.texture) as unknown as THREE.WebGLRenderTarget;
      this.ready = true;
      this.applied = -1;
      this.weight = 0;
    } finally {
      restore();
      scene.environment = environment;
      r.autoClear = autoClear;
      r.shadowMap.autoUpdate = shadows;
      r.setRenderTarget(prevTarget);
    }
    this.lastCaptureMs = performance.now() - t0;
    return this.lastCaptureMs;
  }

  private get lods(): number {
    return this.live ? Math.max(1, (this.live.texture as THREE.Texture & { mipmaps: unknown[] }).mipmaps.length) : 0;
  }

  private renderLod(lod: number): void {
    const { live } = this;
    if (!live) return;
    const r = this.o.renderer;
    const [a, b] = this.probes;
    const m = this.mixMaterial.uniforms;
    m.tA!.value = a.map?.texture ?? null;
    m.tB!.value = b.map?.texture ?? a.map?.texture ?? null;
    m.tRoom!.value = this.room;
    const level = levelShare(lod, this.lods);
    (m.uMix!.value as THREE.Vector4).set(a.gain * (1 - this.applied) * level, b.gain * this.applied * level, lod, 1 - level);
    const size = live.width >> lod;
    const prev = r.getRenderTarget();
    live.viewport.set(0, 0, size, size);
    const cam = this.mixCamera;
    cam.renderTarget = live as unknown as THREE.WebGLCubeRenderTarget;
    cam.activeMipmapLevel = lod;
    cam.update(r, this.boxScene);
    live.viewport.set(0, 0, live.width, live.height);
    r.setRenderTarget(prev);
  }

  /** 每畫面：依位置更新混合。immediate：一次更新全部的層（剛拍完、傳送）。 */
  update(position: Readonly<THREE.Vector3>, immediate = false): void {
    if (!this.ready) return;
    const [a, b] = this.probes;
    this.weight = b.map && !a.position.equals(b.position) ? probeWeight(position, a.position, b.position) : 0;
    if (this.pendingLod < 0 && (this.applied < 0 || Math.abs(this.weight - this.applied) >= MIX_STEP)) {
      immediate ||= this.applied < 0;
      this.applied = this.weight;
      this.pendingLod = this.lods - 1;
    }
    while (this.pendingLod >= 0) {
      this.renderLod(this.pendingLod--);
      if (!immediate) break;
    }
  }

  dispose(): void {
    this.setSize(0);
    this.pmrem.dispose();
    this.mixMaterial.dispose();
    this.averageMaterial.dispose();
    this.box.geometry.dispose();
  }
}
