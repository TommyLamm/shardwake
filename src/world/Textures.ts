// 程序貼圖（M1-09；M4-01 改為打包貼圖、Worker 生成、各畫質解析度與參照計數的釋放）。
// - 像素由純函式產生（world/patterns.ts，不需要 Canvas／DOM，可無頭測試、結果可重現）；這個模組只管 GPU 貼圖與快取。
//   一張環境貼圖代表 tileMeters（5 m）見方，與 LevelBuilder 的「公尺 / tileMeters」世界 UV 對齊。
// - 通道打包（M4-01）：每個圖樣 2 張貼圖。A = albedo RGB（sRGB）+ 粗糙度（alpha，線性）；B = 法線 XY + 金屬度 + 發光遮罩（線性）。
//   細節層只有 A（線性：細節法線 XY、粗糙度變化、細刮痕）。解開的方式見 world/SurfaceShader.ts。
// - TextureCache：
//   - acquire(spec, owner, sizeClass)：同一個規格只建立一組貼圖物件、只生成一次（key = 規格欄位排序後的 JSON，不含尺寸）；
//     owner 是使用者（材質 id、'detail'、物件表面），release(owner) 後沒有使用者的貼圖先保留（M7-04，見 setKeep）：
//     回到去過的生態區不必重新生成；超過保留上限時丟掉最久沒用的。上限 0 = 立即 dispose。
//   - 貼圖物件是穩定的 handle：先放 1 × 1 的中性像素，生成完成後換成正式像素（dispose 舊的 GPU 資源、下次使用時重新上傳）；
//     切換畫質時以新解析度重新生成，同一組物件換內容，材質不用重建。
//   - 生成在 Worker（world/TextureJobs.ts），不可用時退回主執行緒分批；whenReady() 等待全部完成。
//   - stats()：貼圖數、估計記憶體（RGBA8 × 4/3 mipmap）、解析度、anisotropy、生成時間與方式、主執行緒最長區段。
// 文字類貼圖（全息看板）需要字型，改用 Canvas（見 world/HoloBoards.ts）；面板上的標誌字樣用 patterns.ts 的點陣字型。
import * as THREE from 'three';
import { GREYBOX_CONFIG } from '@/world/Greybox';
import { TextureJobs, type GenerationMode, type GenerationResult } from '@/world/TextureJobs';
import { generatePacked, patternTile, specKey, type PackedPixels, type PatternSpec } from '@/world/patterns';

export * from '@/world/patterns';

export interface TextureConfig {
  /** 環境貼圖邊長（像素，2 的次方；畫質預設會覆寫）。 */
  size: number;
  /** 一張貼圖代表幾公尺（必須與 LevelVisuals.uvTileMeters 相同）。 */
  tileMeters: number;
  /** anisotropy 上限（0 = 使用顯示卡最大值）。 */
  maxAnisotropy: number;
  /** 沒有使用者的貼圖最多保留多少（畫質貼圖預算的比例；M7-04）。使用中加保留不超過預算。 */
  keepRatio?: number;
}

export const TEXTURE_CONFIG: TextureConfig = {
  size: 1024,
  tileMeters: GREYBOX_CONFIG.tileMeters,
  maxAnisotropy: 0,
  keepRatio: 0.375,
};

/** 貼圖尺寸類別：env = 環境（5 m 一張）、detail = 細節層、object = 槍模／敵人等物件表面、relief = 雕刻紋樣與沒有細節的布、雪（M7-04；環境的一半）。 */
export type SizeClass = 'env' | 'detail' | 'object' | 'relief';

/** 環境材質的圖樣用哪一類尺寸。 */
export const sizeClassOf = (spec: PatternSpec): SizeClass => (spec.kind === 'relief' || (spec.kind === 'foliage' && (spec.mat || spec.water)) || (spec.kind === 'concrete' && spec.half) ? 'relief' : 'env');

export interface TextureSizes {
  env: number;
  detail: number;
  object: number;
  relief: number;
}

export interface PackedTextures {
  key: string;
  /** A：albedo + 粗糙度（細節層：線性的細節資料）。 */
  a: THREE.DataTexture;
  /** B：法線 XY + 金屬度 + 發光（細節層為 null）。 */
  b: THREE.DataTexture | null;
  /** 高度圖（M7-03 浮雕視差；沒有要求或關閉時為 null）。 */
  h: THREE.DataTexture | null;
  sizeClass: SizeClass;
  /** 目前像素的邊長（0 = 還是 1 × 1 的中性像素）。 */
  size: number;
  hasGlow: boolean;
  /** 生成完成的 Promise（沒有進行中的工作時為 null）。 */
  pending: Promise<void> | null;
}

/** 生成函式（預設用 TextureJobs；測試可傳同步函式）。 */
export type PatternGenerator = (spec: PatternSpec, size: number, tileMeters: number, relief?: boolean) => Promise<GenerationResult> | GenerationResult;

export interface TextureStats {
  /** GPU 貼圖數（不含 1 × 1 的占位）。 */
  textures: number;
  /** 圖樣數（快取項目）。 */
  patterns: number;
  /** 估計記憶體（位元組，RGBA8 含 mipmap）。 */
  bytes: number;
  mib: number;
  /** 其中沒有使用者、保留給下次換關的（MiB；M7-04）。 */
  keptMiB: number;
  /** 保留的 GPU 貼圖數（M7-05：洩漏檢查要先扣掉，走過用更多圖樣的房間後會變多）。 */
  keptTextures: number;
  /** 各類別的目前解析度。 */
  sizes: TextureSizes;
  anisotropy: number;
  /** 累計生成次數與時間（毫秒）、最近一次批次的牆鐘時間。 */
  generated: number;
  generateMs: number;
  lastBatchMs: number;
  /** 生成方式（worker／main）與主執行緒上最長的連續區段（毫秒）。 */
  mode: GenerationMode;
  /** Worker 數（main 模式為 0）。 */
  workers: number;
  maxSliceMs: number;
  /** 進行中的生成工作。 */
  pending: number;
}

const BYTES_PER_PIXEL = 4;
const MIP_FACTOR = 4 / 3;

/** 一張 size × size 的 RGBA8 貼圖（含 mipmap）的估計記憶體（位元組）。 */
export function textureBytes(size: number): number {
  return size * size * BYTES_PER_PIXEL * MIP_FACTOR;
}

/** 估計記憶體：各類別的貼圖張數 × 該類別的解析度。 */
export function estimateTextureMemory(counts: Readonly<Partial<Record<SizeClass, number>>>, sizes: Readonly<Partial<TextureSizes>>): number {
  return (['env', 'detail', 'object', 'relief'] as const).reduce((sum, k) => sum + (counts[k] ?? 0) * textureBytes(sizes[k] ?? 0), 0);
}

/** 預算檢查（MiB）。 */
export function checkTextureBudget(bytes: number, budgetMiB: number): { mib: number; budgetMiB: number; ok: boolean; ratio: number } {
  const mib = bytes / 1048576;
  return { mib, budgetMiB, ok: mib <= budgetMiB, ratio: budgetMiB > 0 ? mib / budgetMiB : Infinity };
}

// 1 × 1 中性像素：A = 淺灰、粗糙度 0.7；B = 法線朝上、金屬度 1、無發光；細節層 = 中性。
const NEUTRAL_A = new Uint8Array([200, 200, 200, 180]);
const NEUTRAL_B = new Uint8Array([128, 128, 255, 0]);
const NEUTRAL_DETAIL = new Uint8Array([128, 128, 128, 0]);

export function makeDataTexture(data: Uint8Array, size: number, colorSpace: THREE.ColorSpace, anisotropy: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.colorSpace = colorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 換掉 DataTexture 的像素（尺寸可能不同：先釋放舊的 GPU 資源，下次使用時重新配置並上傳）。 */
export function replacePixels(tex: THREE.DataTexture, data: Uint8Array, size: number): void {
  const resized = tex.image.width !== size || tex.image.height !== size;
  tex.image = { data, width: size, height: size };
  if (resized) tex.dispose();
  tex.needsUpdate = true;
}

let sharedJobs: TextureJobs | null = null;

/** 預設生成函式：共用的 TextureJobs（Worker 優先）。 */
export function defaultJobs(): TextureJobs {
  sharedJobs ??= new TextureJobs();
  return sharedJobs;
}

export const defaultGenerator: PatternGenerator = (spec, size, tile, relief) => defaultJobs().generate(spec, size, tile, relief);

/** 同步生成（測試、工具用）。 */
export const syncGenerator: PatternGenerator = (spec, size, tile, relief) => {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const px: PackedPixels = generatePacked(spec, size, tile, relief);
  return { ...px, ms: (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0, via: 'main' };
};

interface Entry extends PackedTextures {
  spec: PatternSpec;
  owners: Set<string>;
  /** 要求的尺寸（進行中或已完成）。 */
  want: number;
  /** 有材質要用浮雕視差。 */
  relief: boolean;
  disposed: boolean;
}

/** 一組貼圖目前佔的記憶體（位元組）；高度圖邊長一半、單通道 = 一張的 1 / 16。 */
function entryBytes(e: Readonly<Entry>): number {
  return textureBytes(e.size) * ((e.b ? 2 : 1) + (e.h ? 1 / 16 : 0));
}

function isPromise<T>(x: unknown): x is Promise<T> {
  return typeof (x as Promise<T> | null)?.then === 'function';
}

/** 程序貼圖快取：相同規格只生成一次；依使用者參照計數釋放。 */
export class TextureCache {
  private readonly entries = new Map<string, Entry>();
  /** 沒有使用者、先留著的貼圖（最久沒用的在最前面）。 */
  private readonly kept = new Map<string, Entry>();
  private keepBytes = 0;
  private budgetBytes = Infinity;
  private readonly sizes: TextureSizes;
  private gpuMaxAnisotropy = 16;
  private anisotropyCap: number;
  private anisotropy: number;
  /** 實際生成次數（測試、除錯用）。 */
  generated = 0;
  /** 累計生成時間（毫秒；Worker 內或主執行緒切片的計算時間）。 */
  generateMs = 0;
  /** 最近一批（同時進行的工作）從開始到完成的牆鐘時間。 */
  lastBatchMs = 0;
  /** 高度圖生成完成（材質庫把它接到材質上）。 */
  onRelief: (() => void) | null = null;
  private batchStart = 0;
  private inFlight = 0;

  constructor(
    readonly config: TextureConfig = TEXTURE_CONFIG,
    anisotropy = 1,
    private readonly generator: PatternGenerator = defaultGenerator,
    private readonly jobs: TextureJobs | null = generator === defaultGenerator ? defaultJobs() : null,
  ) {
    this.sizes = { env: config.size, detail: Math.max(64, config.size / 2), object: Math.max(64, config.size / 2), relief: Math.max(64, config.size / 2) };
    this.anisotropyCap = config.maxAnisotropy > 0 ? config.maxAnisotropy : 16;
    this.anisotropy = Math.max(1, Math.min(this.anisotropyCap, anisotropy));
  }

  /** 顯示卡的最大 anisotropy（config.maxAnisotropy > 0 時取較小者）。 */
  setMaxAnisotropy(max: number): void {
    this.gpuMaxAnisotropy = Math.max(1, max);
    this.applyAnisotropy(Math.min(this.gpuMaxAnisotropy, this.config.maxAnisotropy > 0 ? this.config.maxAnisotropy : this.gpuMaxAnisotropy));
  }

  /** 目前的 anisotropy（已夾在顯示卡最大值內）。 */
  get currentAnisotropy(): number {
    return this.anisotropy;
  }

  get size(): number {
    return this.entries.size;
  }

  /** 各類別的目前解析度。 */
  get currentSizes(): Readonly<TextureSizes> {
    return this.sizes;
  }

  /**
   * 套用畫質（解析度、anisotropy 上限）：解析度改變的貼圖以新尺寸重新生成（同一組貼圖物件換內容）。
   * 回傳是否有任何改變。
   */
  setQuality(q: Partial<TextureSizes> & { anisotropy?: number }): boolean {
    let changed = false;
    if (q.env !== undefined && q.relief === undefined) q = { ...q, relief: Math.max(64, q.env / 2) };
    for (const k of ['env', 'detail', 'object', 'relief'] as const) {
      const v = q[k];
      if (v !== undefined && v > 0 && v !== this.sizes[k]) {
        this.sizes[k] = v;
        changed = true;
      }
    }
    if (changed) this.dropKept(0);
    if (q.anisotropy !== undefined) {
      const cap = this.config.maxAnisotropy > 0 ? Math.min(this.config.maxAnisotropy, q.anisotropy) : q.anisotropy;
      this.anisotropyCap = Math.max(1, cap);
      const a = Math.max(1, Math.min(this.anisotropyCap, this.gpuMaxAnisotropy));
      if (a !== this.anisotropy) {
        this.applyAnisotropy(a);
        changed = true;
      }
    }
    if (changed) for (const e of this.entries.values()) this.ensure(e);
    return changed;
  }

  /**
   * 保留沒有使用者的貼圖（M7-04）：最多 keepMiB，而且和使用中的合計不超過 budgetMiB。0 = 釋放時立即 dispose。
   */
  setKeep(keepMiB: number, budgetMiB = Infinity): void {
    this.keepBytes = Math.max(0, keepMiB) * 1048576;
    this.budgetBytes = budgetMiB * 1048576;
    this.trimKept();
  }

  private bytesOf(map: ReadonlyMap<string, Entry>): number {
    let n = 0;
    for (const e of map.values()) if (e.size > 0) n += entryBytes(e);
    return n;
  }

  private trimKept(): void {
    if (this.kept.size > 0) this.dropKept(Math.min(this.keepBytes, this.budgetBytes - this.bytesOf(this.entries)));
  }

  /** 從最久沒用的開始丟，直到保留的量 ≤ limit。 */
  private dropKept(limit: number): void {
    let total = this.bytesOf(this.kept);
    for (const [key, e] of this.kept) {
      if (total <= limit && limit > 0) break;
      total -= entryBytes(e);
      this.kept.delete(key);
      this.disposeEntry(e);
    }
  }

  private applyAnisotropy(a: number): void {
    const next = Math.max(1, Math.min(a, this.anisotropyCap));
    if (next === this.anisotropy) return;
    this.anisotropy = next;
    for (const e of [...this.entries.values(), ...this.kept.values()]) {
      for (const t of [e.a, e.b]) {
        if (!t) continue;
        t.anisotropy = next;
        t.needsUpdate = true;
      }
    }
  }

  /** 取得（必要時建立）圖樣的貼圖，並記錄使用者。relief = 新建立時一開始就要高度圖（不必先生成一次沒有高度圖的）。 */
  acquire(spec: PatternSpec, owner = 'shared', sizeClass: SizeClass = 'env', relief = false): PackedTextures {
    const key = `${sizeClass}|${specKey(spec)}`;
    let e = this.entries.get(key);
    if (!e && (e = this.kept.get(key))) {
      this.kept.delete(key);
      this.entries.set(key, e);
    }
    if (!e) {
      const detail = spec.kind === 'detail';
      const a = makeDataTexture(new Uint8Array(detail ? NEUTRAL_DETAIL : NEUTRAL_A), 1, detail ? THREE.NoColorSpace : THREE.SRGBColorSpace, this.anisotropy);
      const b = detail ? null : makeDataTexture(new Uint8Array(NEUTRAL_B), 1, THREE.NoColorSpace, this.anisotropy);
      a.name = `${spec.kind}:a`;
      if (b) b.name = `${spec.kind}:b`;
      e = {
        key,
        spec: JSON.parse(JSON.stringify(spec)) as PatternSpec,
        a,
        b,
        sizeClass,
        size: 0,
        hasGlow: false,
        pending: null,
        owners: new Set(),
        want: 0,
        h: null,
        relief,
        disposed: false,
      };
      this.entries.set(key, e);
      this.ensure(e);
    }
    e.owners.add(owner);
    return e;
  }

  /**
   * 浮雕視差（M7-03）：這個圖樣要不要高度圖。需要而還沒有時以同樣的規格重新生成（a、b 不變，多一張 R8、邊長一半）；
   * 不需要時釋放。
   */
  setRelief(p: PackedTextures, on: boolean): void {
    const e = p as Entry;
    if (!e.b || e.relief === on) return;
    e.relief = on;
    if (on) {
      e.want = 0;
      this.ensure(e);
    } else {
      e.h?.dispose();
      e.h = null;
    }
  }

  /** 舊介面（M1-09）：以 'shared' 使用者取得環境貼圖。 */
  get(spec: PatternSpec): PackedTextures {
    return this.acquire(spec, 'shared', 'env');
  }

  /** 是否已有這個規格（任何尺寸類別）。 */
  has(spec: PatternSpec, sizeClass: SizeClass = 'env'): boolean {
    return this.entries.has(`${sizeClass}|${specKey(spec)}`);
  }

  /** 移除使用者；沒有使用者的貼圖立即釋放。回傳釋放的圖樣數。 */
  release(owner: string, only?: PackedTextures): number {
    let n = 0;
    for (const [key, e] of this.entries) {
      if (only && e !== only) continue;
      if (!e.owners.delete(owner)) continue;
      if (e.owners.size === 0) {
        this.entries.delete(key);
        // 已經生成好的先留著；還在生成的直接丟（結果回來時 disposed）。
        if (this.keepBytes > 0 && e.size > 0 && !e.pending) this.kept.set(key, e);
        else this.disposeEntry(e);
        n++;
      }
    }
    if (n > 0) this.trimKept();
    return n;
  }

  /** 使用者數（除錯）。 */
  owners(p: PackedTextures): string[] {
    return [...((p as Entry).owners ?? [])];
  }

  /** 等待全部生成完成。 */
  async whenReady(): Promise<void> {
    for (;;) {
      const list = [...this.entries.values()].map((e) => e.pending).filter((p): p is Promise<void> => p !== null);
      if (list.length === 0) return;
      await Promise.all(list);
    }
  }

  /** 進行中的生成工作數。 */
  get pendingCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.pending) n++;
    return n;
  }

  private ensure(e: Entry): void {
    const want = this.sizes[e.sizeClass];
    if (e.want === want && (e.size === want || e.pending)) return;
    e.want = want;
    if (this.inFlight === 0) this.batchStart = performance.now();
    this.inFlight++;
    const tile = patternTile(e.spec, this.config.tileMeters);
    const done = (r: GenerationResult): void => {
      this.generated++;
      this.generateMs += r.ms;
      if (e.disposed || e.want !== want) return; // 已釋放或又換了解析度：丟掉
      replacePixels(e.a, r.a, r.size);
      if (e.b && r.b) replacePixels(e.b, r.b, r.size);
      if (e.relief && r.h) {
        const n = Math.max(1, r.size >> 1);
        if (!e.h) {
          e.h = new THREE.DataTexture(r.h, n, n, THREE.RedFormat);
          e.h.name = `${e.spec.kind}:h`;
          e.h.wrapS = e.h.wrapT = THREE.RepeatWrapping;
          e.h.magFilter = THREE.LinearFilter;
          e.h.minFilter = THREE.LinearMipmapLinearFilter;
          e.h.generateMipmaps = true;
          e.h.unpackAlignment = 1;
          e.h.needsUpdate = true;
        } else replacePixels(e.h, r.h, n);
        this.onRelief?.();
      }
      e.size = r.size;
      e.hasGlow = r.hasGlow;
      this.trimKept();
    };
    const finish = (): void => {
      this.inFlight--;
      if (this.inFlight === 0) this.lastBatchMs = performance.now() - this.batchStart;
    };
    let result: Promise<GenerationResult> | GenerationResult;
    try {
      result = this.generator(e.spec, want, tile, e.relief);
    } catch (err) {
      finish();
      throw err;
    }
    if (!isPromise<GenerationResult>(result)) {
      done(result);
      finish();
      e.pending = null;
      return;
    }
    const p = result.then(done, (err: unknown) => console.warn(`[shardwake] 程序貼圖生成失敗：${e.spec.kind}`, err)).finally(finish);
    const tracked = p.then(() => {
      if (e.pending === tracked) e.pending = null;
    });
    e.pending = tracked;
  }

  /** 所有貼圖（預熱時先上傳到 GPU）。 */
  textures(): THREE.Texture[] {
    const out: THREE.Texture[] = [];
    for (const e of this.entries.values()) {
      out.push(e.a);
      if (e.b) out.push(e.b);
      if (e.h) out.push(e.h);
    }
    return out;
  }

  /** 統計（面板監看、探針）。 */
  stats(): TextureStats {
    let textures = 0;
    let bytes = 0;
    for (const e of this.entries.values()) {
      if (e.size <= 0) continue;
      textures += (e.b ? 2 : 1) + (e.h ? 1 : 0);
      bytes += entryBytes(e);
    }
    const kept = this.bytesOf(this.kept);
    let keptTextures = 0;
    for (const e of this.kept.values()) if (e.size > 0) keptTextures += (e.b ? 2 : 1) + (e.h ? 1 : 0);
    const jobs = this.jobs;
    return {
      textures,
      patterns: this.entries.size,
      bytes: Math.round(bytes),
      mib: +(bytes / 1048576).toFixed(2),
      keptMiB: +(kept / 1048576).toFixed(2),
      keptTextures,
      sizes: { ...this.sizes },
      anisotropy: this.anisotropy,
      generated: this.generated,
      generateMs: +this.generateMs.toFixed(1),
      lastBatchMs: +this.lastBatchMs.toFixed(1),
      mode: jobs?.mode ?? 'main',
      workers: jobs?.workerCount ?? 0,
      maxSliceMs: +(jobs?.stats.maxSliceMs ?? 0).toFixed(1),
      pending: this.pendingCount,
    };
  }

  /** Worker 與主執行緒對同一個規格的結果是否相同（#debug）。 */
  async verifyWorker(spec?: PatternSpec, size = 256): Promise<{ same: boolean | null; mode: GenerationMode } | null> {
    const jobs = this.jobs;
    if (!jobs) return null;
    const s = spec ?? [...this.entries.values()].find((e) => e.sizeClass === 'env')?.spec;
    if (!s) return null;
    const r = await jobs.verify(s, size, patternTile(s, this.config.tileMeters));
    return { same: r.same, mode: r.mode };
  }

  /** 丟掉某個規格的快取（舊介面；回傳是否存在）。 */
  invalidate(spec: PatternSpec, sizeClass: SizeClass = 'env'): boolean {
    const key = `${sizeClass}|${specKey(spec)}`;
    const e = this.entries.get(key);
    if (!e) return false;
    this.disposeEntry(e);
    this.entries.delete(key);
    return true;
  }

  private disposeEntry(e: Entry): void {
    e.disposed = true;
    e.a.dispose();
    e.b?.dispose();
    e.h?.dispose();
    e.h = null;
  }

  dispose(): void {
    this.dropKept(0);
    for (const e of this.entries.values()) this.disposeEntry(e);
    this.entries.clear();
  }
}
