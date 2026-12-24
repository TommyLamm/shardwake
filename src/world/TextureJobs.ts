// 程序貼圖的生成排程（M4-01）：優先在 Web Worker 生成（不阻塞主執行緒），Worker 不可用或失敗時退回主執行緒分批生成。
// - Worker：Vite 打包成 assets/ 下的獨立檔案、以相對路徑載入；像素以可轉移的 ArrayBuffer 傳回（不使用 SharedArrayBuffer）。
//   小型 Worker 池（預設 CPU 執行緒數 − 1，最多 6 個）：每個 Worker 一次做一件，做完再領最費時的下一件（M7-04），
//   整組貼圖平行生成、最後不會只剩一個 Worker 在忙。
// - 主執行緒備援：同一個 generator（patterns.ts 的 generatePackedSteps）每次最多跑 sliceMs 毫秒就讓出主執行緒，
//   不產生超過 50 ms 的長任務；結果與 Worker 逐位元相同（同一份純函式）。
// - 統計：生成次數、累計與最長生成時間、主執行緒上最長的連續區段（maxSliceMs）。
import { sheetSteps, type SheetJob } from '@/fx/vfx/sheets';
import { generatePackedSteps, hashBytes, type PackedPixels, type PatternSpec } from '@/world/patterns';
import type { SheetJobReply, SheetJobRequest, TextureJobReply, TextureJobRequest } from '@/world/textureJob';

export type GenerationMode = 'worker' | 'main';

export interface GenerationResult extends PackedPixels {
  /** 生成時間（毫秒；Worker 內的計算時間或主執行緒累計的切片時間）。 */
  ms: number;
  via: GenerationMode;
}

export interface TextureJobsConfig {
  /** 是否使用 Worker（false = 一律主執行緒）。 */
  useWorker: boolean;
  /** 主執行緒每個切片的時間上限（毫秒）。 */
  sliceMs: number;
  /** Worker 數上限（實際 = min(此值, CPU 執行緒數 − 1)，至少 1）。 */
  maxWorkers: number;
}

export const TEXTURE_JOBS_CONFIG: TextureJobsConfig = {
  useWorker: true,
  sliceMs: 8,
  maxWorkers: 6,
};

/** Worker 池大小：min(上限, CPU 執行緒數 − 1)，至少 1。 */
export function workerPoolSize(maxWorkers: number, hardwareConcurrency: number | undefined): number {
  const hc = Number.isFinite(hardwareConcurrency) && hardwareConcurrency! > 0 ? hardwareConcurrency! : 2;
  return Math.max(1, Math.min(Math.floor(maxWorkers), hc - 1));
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** 讓出主執行緒（MessageChannel 比 setTimeout(0) 快，沒有時退回 setTimeout）。 */
export function yieldToEventLoop(): Promise<void> {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => {
        ch.port1.close();
        resolve();
      };
      ch.port2.postMessage(0);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** 建立貼圖 Worker（瀏覽器；不支援時回傳 null）。 */
export function createTextureWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('./textureWorker.ts', import.meta.url), { type: 'module', name: 'shardwake-textures' });
  } catch {
    return null;
  }
}

interface Pending {
  req: TextureJobRequest;
  /** 正在做的 Worker（還在排隊時為 null）。 */
  slot: WorkerSlot | null;
  resolve: (r: GenerationResult) => void;
  reject: (err: Error) => void;
}

/** 排隊中的序列圖（M7-06）：沒有圖樣要做時才輪到它，不和關卡的貼圖搶 Worker。 */
interface PendingSheet {
  req: SheetJobRequest;
  slot: WorkerSlot | null;
  resolve: (frames: Uint8Array) => void;
  reject: (err: Error) => void;
}

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
}

/** 各種圖樣的相對成本（2026-12-24 實測每像素的時間，slab = 1；沒列的約 0.5）。只影響排隊順序。 */
const COST: Readonly<Partial<Record<PatternSpec['kind'], number>>> = { slab: 1, facade: 1, concrete: 0.8, worn: 0.7, relief: 0.8 };
const costOf = (r: Readonly<TextureJobRequest>): number => r.size * r.size * (COST[r.spec.kind] ?? 0.5);

export class TextureJobs {
  /** 目前的生成方式（Worker 失敗後改為 main）。 */
  mode: GenerationMode;
  /** 統計。 */
  readonly stats = { jobs: 0, worker: 0, main: 0, totalMs: 0, maxJobMs: 0, maxSliceMs: 0, workerErrors: 0 };
  private workers: WorkerSlot[] | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly sheets = new Map<number, PendingSheet>();
  private mainQueue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly config: TextureJobsConfig = TEXTURE_JOBS_CONFIG,
    private readonly makeWorker: () => Worker | null = createTextureWorker,
  ) {
    // 沒有 Worker 的環境（Node 測試）直接用主執行緒，不發出警告。
    this.mode = config.useWorker && typeof Worker !== 'undefined' ? 'worker' : 'main';
  }

  /** 生成打包像素。 */
  generate(spec: PatternSpec, size: number, tileMeters: number, relief = false): Promise<GenerationResult> {
    const req: TextureJobRequest = { id: this.nextId++, spec: JSON.parse(JSON.stringify(spec)) as PatternSpec, size, tileMeters, relief };
    this.stats.jobs++;
    if (this.mode === 'worker' && this.config.useWorker) {
      if (this.ensureWorkers()) {
        return new Promise((resolve, reject) => {
          this.pending.set(req.id, { req, slot: null, resolve, reject });
          this.dispatch();
        });
      }
    }
    return this.onMain(req);
  }

  /** 生成特效序列圖的一段（M7-06）；回傳直向相接的 RGBA。 */
  generateSheet(sheet: Readonly<SheetJob>): Promise<Uint8Array> {
    const req: SheetJobRequest = { id: this.nextId++, sheet: { ...sheet } };
    this.stats.jobs++;
    if (this.mode === 'worker' && this.config.useWorker && this.ensureWorkers())
      return new Promise((resolve, reject) => {
        this.sheets.set(req.id, { req, slot: null, resolve, reject });
        this.dispatch();
      });
    return this.sheetOnMain(req);
  }

  private async sheetOnMain(req: SheetJobRequest): Promise<Uint8Array> {
    const it = sheetSteps(req.sheet);
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
      await yieldToEventLoop();
    }
  }

  /** 主執行緒分批生成（測試與 Worker 備援；排隊依序執行）。 */
  generateOnMain(spec: PatternSpec, size: number, tileMeters: number): Promise<GenerationResult> {
    return this.onMain({ id: this.nextId++, spec, size, tileMeters });
  }

  /**
   * Worker 與主執行緒對同一個規格的結果是否逐位元相同（#debug 與 npm run textures 用）。
   * Worker 不可用時 worker 欄位為 null。
   */
  async verify(spec: PatternSpec, size: number, tileMeters: number): Promise<{ same: boolean | null; worker: string | null; main: string; mode: GenerationMode }> {
    const main = await this.generateOnMain(spec, size, tileMeters);
    const mainHash = hashBytes(main.a) + (main.b ? hashBytes(main.b) : '');
    let workerHash: string | null = null;
    if (this.config.useWorker && this.mode === 'worker') {
      const r = await this.generate(spec, size, tileMeters);
      if (r.via === 'worker') workerHash = hashBytes(r.a) + (r.b ? hashBytes(r.b) : '');
    }
    return { same: workerHash === null ? null : workerHash === mainHash, worker: workerHash, main: mainHash, mode: this.mode };
  }

  /** Worker 數（尚未建立時為 0）。 */
  get workerCount(): number {
    return this.workers?.length ?? 0;
  }

  dispose(): void {
    for (const s of this.workers ?? []) s.worker.terminate();
    this.workers = null;
    for (const p of this.pending.values()) p.reject(new Error('貼圖生成已取消'));
    this.pending.clear();
    for (const p of this.sheets.values()) p.reject(new Error('貼圖生成已取消'));
    this.sheets.clear();
  }

  /** 第一次呼叫時建立整個池；一個都建立不了時退回主執行緒。 */
  private ensureWorkers(): boolean {
    if (this.workers) return true;
    const n = workerPoolSize(this.config.maxWorkers, typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined);
    const slots: WorkerSlot[] = [];
    for (let i = 0; i < n; i++) {
      const w = this.makeWorker();
      if (!w) break;
      w.onmessage = (e: MessageEvent<TextureJobReply | SheetJobReply>) => this.onReply(e.data);
      w.onerror = (e: ErrorEvent) => {
        e.preventDefault?.();
        this.fallback(new Error(e.message || 'Worker 錯誤'));
      };
      w.onmessageerror = () => this.fallback(new Error('Worker 訊息錯誤'));
      slots.push({ worker: w, busy: false });
    }
    if (slots.length === 0) {
      this.fallback(new Error('Worker 不可用'));
      return false;
    }
    this.workers = slots;
    return true;
  }

  /** 把排隊中最費時的工作交給空閒的 Worker。 */
  private dispatch(): void {
    for (const slot of this.workers ?? []) {
      if (slot.busy) continue;
      let next: Pending | null = null;
      for (const p of this.pending.values()) if (!p.slot && (!next || costOf(p.req) > costOf(next.req))) next = p;
      if (!next) {
        // 沒有圖樣在排隊才做序列圖，而且最多佔一半的 Worker：關卡突然要貼圖時，其他的都還空著。
        let sheet: PendingSheet | null = null;
        let running = 0;
        for (const p of this.sheets.values()) {
          if (p.slot) running++;
          else sheet ??= p;
        }
        if (!sheet || running >= Math.max(1, this.workerCount >> 1)) return;
        sheet.slot = slot;
        slot.busy = true;
        slot.worker.postMessage(sheet.req);
        return;
      }
      next.slot = slot;
      slot.busy = true;
      try {
        slot.worker.postMessage(next.req);
      } catch (err) {
        this.fallback(err);
        return;
      }
    }
  }

  private onReply(r: TextureJobReply | SheetJobReply): void {
    const s = this.sheets.get(r.id);
    if (s) {
      this.sheets.delete(r.id);
      if (s.slot) s.slot.busy = false;
      this.dispatch();
      if (r.ok && 'frames' in r) s.resolve(r.frames);
      else s.reject(new Error(r.ok ? '格式不符' : r.error));
      return;
    }
    if (r.ok && 'frames' in r) return;
    const p = this.pending.get(r.id);
    if (!p) return;
    this.pending.delete(r.id);
    if (p.slot) p.slot.busy = false;
    this.dispatch();
    if (!r.ok) {
      // 圖樣本身的錯誤：主執行緒也會失敗，直接回報。
      p.reject(new Error(r.error));
      return;
    }
    this.stats.worker++;
    this.stats.totalMs += r.ms;
    this.stats.maxJobMs = Math.max(this.stats.maxJobMs, r.ms);
    p.resolve({ size: r.size, a: r.a, b: r.b, aLinear: r.aLinear, hasGlow: r.hasGlow, h: r.h, ms: r.ms, via: 'worker' });
  }

  /** Worker 失敗：改用主執行緒，未完成的工作重新在主執行緒生成。 */
  private fallback(err: unknown): void {
    if (this.mode === 'main') return;
    this.mode = 'main';
    this.stats.workerErrors++;
    console.warn('[shardwake] 貼圖 Worker 不可用，改在主執行緒分批生成', err);
    for (const s of this.workers ?? []) s.worker.terminate();
    this.workers = null;
    const list = [...this.pending.values()];
    this.pending.clear();
    for (const p of list) this.onMain(p.req).then(p.resolve, p.reject);
    const sheets = [...this.sheets.values()];
    this.sheets.clear();
    for (const p of sheets) this.sheetOnMain(p.req).then(p.resolve, p.reject);
  }

  private onMain(req: TextureJobRequest): Promise<GenerationResult> {
    const run = async (): Promise<GenerationResult> => {
      const it = generatePackedSteps(req.spec, req.size, req.tileMeters, req.relief);
      let total = 0;
      for (;;) {
        const t0 = now();
        let r = it.next();
        while (!r.done && now() - t0 < this.config.sliceMs) r = it.next();
        const dt = now() - t0;
        total += dt;
        if (dt > this.stats.maxSliceMs) this.stats.maxSliceMs = dt;
        if (r.done) {
          this.stats.main++;
          this.stats.totalMs += total;
          this.stats.maxJobMs = Math.max(this.stats.maxJobMs, total);
          return { ...r.value, ms: total, via: 'main' };
        }
        await yieldToEventLoop();
      }
    };
    const p = this.mainQueue.then(run, run);
    this.mainQueue = p.catch(() => undefined);
    return p;
  }
}
