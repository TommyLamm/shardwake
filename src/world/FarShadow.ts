// 遠距陰影與雲影（M7-03）：關卡載入時用太陽方向對整張地圖的靜態幾何拍一張深度貼圖，之後不再更新。
// - 近距陰影（Lighting.ts）只涵蓋相機周圍 90 × 90 m；表面著色器在它的邊緣 10 m 內換成這張（SurfaceShader 的 swFarShadow），
//   巨像與高樓的影子不會在走近時突然出現。敵人、槍模與特效不取樣。
// - 只收關卡本身的網格中會投射陰影的（LevelBuilder 依材質合併）；會移動的東西（門、列車）不收。
// - 太陽方向由色調檔決定，換關卡或換色調檔就重拍（RenderFx 決定時機）。
// - 雲影：一張可拼接的雜訊圖沿太陽光投影到場景，緩慢移動；強度在 LookProfile.atmosphere.cloudShadow。
import * as THREE from 'three';
import type { QualityPreset } from '@/core/quality';
import { RENDER_FX_CONFIG, type RenderFxConfig } from '@/fx/RenderFxConfig';
import { SURFACE_SHARED } from '@/world/SurfaceShader';

const CLOUD_SIZE = 128;

/** 可拼接的雲圖（值雜訊疊四層，0–255；純函式）。 */
export function cloudPixels(size = CLOUD_SIZE, seed = 7): Uint8Array {
  const hash = (x: number, y: number, k: number): number => {
    let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(seed + k * 31, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const sum = new Float32Array(size * size);
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let amp = 1;
      for (let o = 0, cells = 4; o < 4; o++, cells *= 2, amp *= 0.55) {
        const fx = (x / size) * cells;
        const fy = (y / size) * cells;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const u = fx - ix;
        const w = fy - iy;
        const su = u * u * (3 - 2 * u);
        const sw = w * w * (3 - 2 * w);
        const a = hash(ix, iy, o);
        const b = hash((ix + 1) % cells, iy, o);
        const c = hash(ix, (iy + 1) % cells, o);
        const d = hash((ix + 1) % cells, (iy + 1) % cells, o);
        v += amp * (a + (b - a) * su + (c - a) * sw + (a - b - c + d) * su * sw);
      }
      sum[y * size + x] = v;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  const out = new Uint8Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(((sum[i]! - lo) / Math.max(1e-6, hi - lo)) * 255);
  return out;
}

/** 葉影的遮罩（M7-12，可拼接，0–255；255 = 葉子擋住）：大小不一的橢圓疊成一片，中間漏下圓圓的光斑。純函式。 */
export function dapplePixels(size = CLOUD_SIZE, seed = 5): Uint8Array {
  const out = new Uint8Array(size * size).fill(235);
  let s = seed;
  const r = (): number => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 150; i++) {
    const [cx, cy, a] = [r() * size, r() * size, r() * Math.PI];
    const rx = size * (0.018 + 0.05 * r() * r() + (i % 9 === 0 ? 0.05 : 0));
    const ry = rx * (0.55 + 0.45 * r());
    const R = Math.ceil(Math.max(rx, ry)) + 1;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const [u, v] = [(x * Math.cos(a) + y * Math.sin(a)) / rx, (y * Math.cos(a) - x * Math.sin(a)) / ry];
      const k = Math.min(1, Math.max(0, (1.15 - Math.hypot(u, v)) / 0.4));
      const o = ((Math.floor(cy + y) % size) + size) % size * size + (((Math.floor(cx + x) % size) + size) % size);
      out[o] = Math.min(out[o]!, Math.round(235 * (1 - k)));
    }
  }
  return out;
}

/** 雲影貼圖的像素：R = 雲、G = 葉影。 */
function shadePixels(): Uint8Array {
  const [cloud, leaf] = [cloudPixels(), dapplePixels()];
  const out = new Uint8Array(cloud.length * 2);
  for (let i = 0; i < cloud.length; i++) {
    out[i * 2] = cloud[i]!;
    out[i * 2 + 1] = leaf[i]!;
  }
  return out;
}

const _m = new THREE.Matrix4();
const _box = new THREE.Box3();
const _p = new THREE.Vector3();

/**
 * 把正交相機對準太陽方向，剛好包住 bounds 的八個角（純計算，可測試）。
 * dir：光的行進方向（單位向量）。回傳畫面一格代表的公尺數。
 */
export function fitSunCamera(cam: THREE.OrthographicCamera, bounds: readonly THREE.Box3[], dir: Readonly<THREE.Vector3>, size: number): number {
  cam.position.set(0, 0, 0);
  cam.up.set(0, 1, 0);
  if (Math.abs(dir.y) > 0.999) cam.up.set(0, 0, 1);
  cam.lookAt(dir.x, dir.y, dir.z);
  cam.updateMatrixWorld();
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
  const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const b of bounds) {
    for (let i = 0; i < 8; i++) {
      _p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(cam.matrixWorldInverse);
      lo.min(_p);
      hi.max(_p);
    }
  }
  // 邊緣留 2 格，取樣時不會碰到貼圖邊界。
  const extent = Math.max(hi.x - lo.x, hi.y - lo.y, 1);
  const pad = (extent / size) * 2;
  cam.left = lo.x - pad;
  cam.right = hi.x + pad;
  cam.bottom = lo.y - pad;
  cam.top = hi.y + pad;
  cam.near = -hi.z - 1;
  cam.far = -lo.z + 1;
  cam.updateProjectionMatrix();
  return (extent + pad * 2) / size;
}

/** 日蝕的星盤影子：掃過的速度（m/s）與環的半徑（m）。 */
const RING_SPEED = 2.6;
const RING_RADIUS = 26;

export class FarShadow {
  readonly config: RenderFxConfig;
  /** 目前畫質的邊長（0 = 關閉）。 */
  size = 0;
  target: THREE.WebGLRenderTarget | null = null;
  /** 深度貼圖是否已經拍好（沒有關卡或畫質關閉時為 false）。 */
  ready = false;
  /** 一格代表幾公尺。 */
  texel = 0;
  lastCaptureMs = 0;
  /** 遠景主角的影子有沒有落進地圖。 */
  backdropCast = false;
  readonly camera = new THREE.OrthographicCamera();
  private readonly scene = new THREE.Scene();
  private readonly material: THREE.MeshBasicMaterial;
  private readonly cloud: THREE.DataTexture;
  private ringT = 0;
  private cloudX = 0;
  private cloudZ = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    config: RenderFxConfig = RENDER_FX_CONFIG,
  ) {
    this.config = config;
    // 畫背面（與近距陰影相同）：受光面不會因為深度誤差出現條紋。
    this.material = new THREE.MeshBasicMaterial({ name: 'farShadow:depth', side: THREE.BackSide, fog: false });
    this.scene.name = 'farShadow:scene';
    this.scene.matrixWorldAutoUpdate = false;
    this.cloud = new THREE.DataTexture(shadePixels(), CLOUD_SIZE, CLOUD_SIZE, THREE.RGFormat);
    this.cloud.name = 'farShadow:cloud';
    this.cloud.wrapS = this.cloud.wrapT = THREE.RepeatWrapping;
    this.cloud.minFilter = THREE.LinearMipmapLinearFilter;
    this.cloud.magFilter = THREE.LinearFilter;
    this.cloud.generateMipmaps = true;
    this.cloud.needsUpdate = true;
    SURFACE_SHARED.swCloudMap.value = this.cloud;
  }

  applyQuality(q: Pick<QualityPreset, 'farShadow' | 'shadows'>): void {
    const size = q.shadows ? q.farShadow : 0;
    if (size === this.size) return;
    this.size = size;
    this.ready = false;
    this.target?.dispose();
    this.target = null;
    SURFACE_SHARED.swFarMap.value = null;
    if (size === 0) return;
    // 顏色附件用不到，取最小的格式；深度 16 位元（300 m 的範圍約 5 mm 一階）。
    const rt = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: true });
    rt.texture.name = 'farShadow:color';
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedShortType);
    depth.name = 'farShadow:depth';
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = THREE.LinearFilter;
    depth.magFilter = THREE.LinearFilter;
    rt.depthTexture = depth;
    this.target = rt;
  }

  /**
   * 拍一張（root 之下會投射陰影的網格）；dir：光的行進方向。回傳花費的毫秒數（CPU；GPU 只有幾個 draw call）。
   * backdrop：遠景的主角（M7-08）。不影響範圍與解析度；影子落在關卡範圍內時才畫進去，並把近平面往太陽拉到包得住它。
   */
  capture(root: THREE.Object3D | null, dir: Readonly<THREE.Vector3>, backdrop: THREE.Mesh | null = null): number {
    this.ready = false;
    const rt = this.target;
    if (!rt || !root) return 0;
    const t0 = performance.now();
    root.updateWorldMatrix(true, true);
    const bounds: THREE.Box3[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.castShadow || !m.visible) return;
      m.geometry.boundingBox ?? m.geometry.computeBoundingBox();
      const inst = m as unknown as THREE.InstancedMesh;
      // 只收遺跡構件的實例（M7-04）：每個實例一個代理，和一般網格同一個著色器程式。列車等會動的實例不拍。
      if (inst.isInstancedMesh && !m.name.includes(':decor:')) return;
      for (let i = 0; i < (inst.isInstancedMesh ? inst.count : 1); i++) {
        const proxy = new THREE.Mesh(m.geometry, this.material);
        proxy.matrixAutoUpdate = false;
        proxy.matrixWorld.copy(m.matrixWorld);
        if (inst.isInstancedMesh) {
          inst.getMatrixAt(i, _m);
          proxy.matrixWorld.multiply(_m);
        }
        bounds.push(_box.copy(m.geometry.boundingBox!).applyMatrix4(proxy.matrixWorld).clone());
        proxy.frustumCulled = false;
        this.scene.add(proxy);
      }
    });
    if (bounds.length > 0) {
      this.texel = fitSunCamera(this.camera, bounds, dir, rt.width);
      this.backdropCast = backdrop !== null && this.includeBackdrop(backdrop);
      const r = this.renderer;
      const prev = r.getRenderTarget();
      const shadows = r.shadowMap.autoUpdate;
      r.shadowMap.autoUpdate = false;
      r.setRenderTarget(rt);
      r.clear(true, true, false);
      r.render(this.scene, this.camera);
      r.setRenderTarget(prev);
      r.shadowMap.autoUpdate = shadows;
      const m = SURFACE_SHARED.swFarMat.value;
      m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      m.multiply(this.camera.projectionMatrix).multiply(this.camera.matrixWorldInverse);
      SURFACE_SHARED.swFarMap.value = rt.depthTexture;
      this.ready = true;
    }
    this.scene.clear();
    this.lastCaptureMs = performance.now() - t0;
    return this.lastCaptureMs;
  }

  /** 遠景主角的影子落得到這張貼圖的範圍嗎？落得到就加進場景。 */
  private includeBackdrop(mesh: THREE.Mesh): boolean {
    const cam = this.camera;
    mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
    _box.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld).applyMatrix4(cam.matrixWorldInverse);
    if (_box.max.x < cam.left || _box.min.x > cam.right || _box.max.y < cam.bottom || _box.min.y > cam.top || _box.min.z < -cam.far) return false;
    cam.near = Math.min(cam.near, -_box.max.z - 1);
    cam.updateProjectionMatrix();
    const proxy = new THREE.Mesh(mesh.geometry, this.material);
    proxy.matrixAutoUpdate = false;
    proxy.matrixWorld.copy(mesh.matrixWorld);
    proxy.frustumCulled = false;
    this.scene.add(proxy);
    return true;
  }

  /** 每畫面更新共用的 uniform：開關、混合距離與雲影（strength：色調檔的 cloudShadow；sunDir：從場景指向太陽；ring：日蝕的星盤影子）。 */
  update(dt: number, shadowExtent: number, strength: number, sunDir: Readonly<THREE.Vector3>, ring = 0): void {
    const c = this.config;
    const on = this.size > 0;
    const w = c.cloudSpeed * Math.max(0, dt);
    this.cloudX = (this.cloudX + (w * 0.86) / c.cloudMeters) % 1;
    this.cloudZ = (this.cloudZ + (w * 0.51) / c.cloudMeters) % 1;
    SURFACE_SHARED.swSunFx.value.set(
      on && this.ready && c.farShadow ? 1 : 0,
      (shadowExtent * 2) / Math.max(0.1, c.farBlend),
      on ? Math.min(0.9, Math.max(0, strength * c.cloudAmount)) : 0,
      0,
    );
    SURFACE_SHARED.swFarTexel.value.set(1 / Math.max(1, this.size), this.texel * c.farOffset);
    SURFACE_SHARED.swCloud.value.set(1 / Math.max(1, c.cloudMeters), this.cloudX, this.cloudZ, 0);
    // 星盤影子跟著雲的方向走，每秒 RING_SPEED 公尺。
    this.ringT = (this.ringT + (RING_SPEED * Math.max(0, dt)) / 170) % 1000;
    SURFACE_SHARED.swRing.value.set((this.ringT * 0.86) % 1, (this.ringT * 0.51) % 1, RING_RADIUS, on ? Math.min(0.6, Math.max(0, ring)) : 0);
    const y = Math.max(0.15, sunDir.y);
    SURFACE_SHARED.swCloudDir.value.set(sunDir.x / y, sunDir.z / y);
  }

  dispose(): void {
    this.target?.dispose();
    this.target = null;
    this.ready = false;
    this.material.dispose();
    this.cloud.dispose();
    SURFACE_SHARED.swFarMap.value = null;
    SURFACE_SHARED.swCloudMap.value = null;
    SURFACE_SHARED.swSunFx.value.set(0, 0, 0, 0);
  }
}
