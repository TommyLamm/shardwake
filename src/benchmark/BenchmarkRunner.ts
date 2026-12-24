// 效能測試的流程（M7-02）：依序載入固定場景、沿固定路徑移動、預熱後錄製每畫面的時間，最後回到原本的畫面。
//
// - 只負責流程與量測；場景怎麼載入、存檔怎麼暫停、輸入怎麼接，由 BenchmarkHost 提供（main.ts 接線）。
// - 主迴圈每畫面呼叫 beginFrame(now)／endFrame()；GPU 計時的結果由 gpuSample() 交進來（會晚幾個畫面）。
// - 取消（Esc、失焦、離開全螢幕）在任何階段都會走同一段還原流程。
// - 錄製中不配置記憶體：樣本寫進預先配置的陣列。
import { samplePath, type BenchmarkConfig, type BenchmarkScene, type PathPose } from '@/benchmark/config';
import { distribution, median, type BenchmarkResult, type SceneResult } from '@/benchmark/report';
import type { InputFrame } from '@/input/InputFrame';

/** 錄製一段最多的畫面數（8 秒內 2000 FPS 以下都夠）。 */
const MAX_SAMPLES = 16384;
/** 量螢幕更新率：略過前幾個畫面後取幾個間隔的中位數。 */
const REFRESH_SKIP = 6;
const REFRESH_FRAMES = 45;
/** 快轉模擬：一步的長度，以及每個畫面最多用掉的時間（避免卡住頁面）。 */
const FORWARD_STEP = 1 / 60;
const FORWARD_BUDGET_MS = 24;
/** 錄完之後最多再等幾個畫面收 GPU 計時結果。 */
const DRAIN_FRAMES = 12;

export type BenchmarkStage = 'load' | 'prepare' | 'warm' | 'record' | 'sync' | 'return';

export interface BenchmarkProgress {
  stage: BenchmarkStage;
  /** 第幾個場景（1 起算；0 = 還沒開始）。 */
  index: number;
  total: number;
  scene: string;
  /** 這一段剩下的秒數（錄製時）。 */
  seconds: number;
}

/** 結果裡不屬於個別場景的欄位。 */
export type BenchmarkInfo = Omit<BenchmarkResult, 'scenes' | 'refreshHz' | 'resized'>;

export interface BenchmarkHost {
  /** 進入測試狀態（暫停存檔、固定武器、無敵、關閉掉落、開始遊玩）。 */
  enter(): void;
  /** 還原（不論完成、取消或失敗都會呼叫一次；enter 失敗時也會呼叫）。 */
  leave(): Promise<void>;
  /** 切換到場景的關卡；失敗時丟出。 */
  load(scene: BenchmarkScene): Promise<void>;
  /** 放到路徑起點，開始遭遇戰或 Boss 戰。 */
  setup(scene: BenchmarkScene): void;
  /** 場景準備好了沒（敵人進場、Boss 到第三階段）；快轉期間每一步呼叫，elapsed = 已快轉的模擬秒數。 */
  ready(scene: BenchmarkScene, elapsed: number): boolean;
  /** 每畫面（錄製中也呼叫）：維持場景的內容，例如讓 Boss 接著施放攻擊。 */
  tick(scene: BenchmarkScene): void;
  /** 停止場景的內容。 */
  teardown(scene: BenchmarkScene): void;
  /** 推進模擬但不繪製。 */
  advance(dt: number): void;
  /** 模擬時間（秒）。 */
  simTime(): number;
  /** 不繪製新畫面（量更新率、快轉時）。 */
  hold(on: boolean): void;
  /** 是否有 GPU 計時器；開關與標記（之後的查詢帶著這個標記）。 */
  readonly gpuSupported: boolean;
  gpuTag(tag: number): void;
  /** 等 GPU 做完目前的工作（同步量測）。 */
  finishGpu(): void;
  drawInfo(): { calls: number; triangles: number };
  info(): BenchmarkInfo;
  player(): { x: number; y: number; z: number };
  teleport(pose: Readonly<PathPose>): void;
  /** 玩家的眼睛高度與走路速度（公尺／秒）。 */
  eyeHeight(): number;
  walkSpeed(): number;
  setInput(source: ((out: InputFrame) => boolean) | null): void;
  /** 開火動作的位元。 */
  readonly fireBit: number;
  now(): number;
  progress(p: Readonly<BenchmarkProgress>): void;
}

export type BenchmarkOutcome = { ok: true; result: BenchmarkResult } | { ok: false; cancelled: boolean; error: string };

class Cancelled extends Error {}

type FrameTask = (now: number) => boolean;

export class BenchmarkRunner {
  private _active = false;
  private cancelled = false;
  private task: FrameTask | null = null;
  private settle: { resolve: () => void; reject: (e: unknown) => void } | null = null;
  private recording = false;
  private syncing = false;
  private frameStart = 0;
  private lastNow = 0;
  private count = 0;
  private gpuCount = 0;
  private syncCount = 0;
  private hitches = 0;
  private calls = 0;
  private triangles = 0;
  private tag = 0;
  private readonly interval = new Float64Array(MAX_SAMPLES);
  private readonly cpu = new Float64Array(MAX_SAMPLES);
  private readonly gpu = new Float64Array(MAX_SAMPLES);
  private readonly sync = new Float64Array(MAX_SAMPLES);
  private readonly pose: PathPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  /** 路徑經過的模擬時間（秒）與開火狀態。 */
  private pathTime = 0;
  private pathMoving = false;
  private firing = false;
  private readonly prog: BenchmarkProgress = { stage: 'load', index: 0, total: 0, scene: '', seconds: 0 };

  constructor(
    private readonly host: BenchmarkHost,
    /** 模擬步長（秒）：推進路徑時間用。 */
    private readonly stepSeconds: () => number,
  ) {}

  get active(): boolean {
    return this._active;
  }

  cancel(): void {
    if (!this._active || this.cancelled) return;
    this.cancelled = true;
    const s = this.settle;
    this.task = null;
    this.settle = null;
    s?.reject(new Cancelled());
  }

  // ── 主迴圈 ─────────────────────────────────────────────

  beginFrame(now: number): void {
    if (!this._active) return;
    if (this.recording && this.lastNow > 0 && this.count < MAX_SAMPLES) {
      const ms = now - this.lastNow;
      this.interval[this.count] = ms;
      if (ms > this.cfg.hitchMs) this.hitches++;
    }
    this.frameStart = performance.now();
  }

  endFrame(now: number): void {
    if (!this._active) return;
    if (this.recording) {
      if (this.lastNow > 0 && this.count < MAX_SAMPLES) this.cpu[this.count++] = performance.now() - this.frameStart;
      const d = this.host.drawInfo();
      this.calls = Math.max(this.calls, d.calls);
      this.triangles = Math.max(this.triangles, d.triangles);
    }
    if (this.syncing && this.syncCount < MAX_SAMPLES) {
      this.host.finishGpu();
      this.sync[this.syncCount++] = performance.now() - this.frameStart;
    }
    this.lastNow = now;
    if (this.scene) this.host.tick(this.scene);
    const task = this.task;
    if (!task) return;
    let done: boolean;
    try {
      done = task(now);
    } catch (err) {
      this.task = null;
      this.settle?.reject(err);
      this.settle = null;
      return;
    }
    if (done && this.task === task) {
      this.task = null;
      const s = this.settle;
      this.settle = null;
      s?.resolve();
    }
  }

  /** GPU 計時結果（只收標記相符的，前一段與預熱期間的不算）。 */
  gpuSample(ms: number, tag: number): void {
    if (tag === this.tag && tag !== 0 && this.gpuCount < MAX_SAMPLES) this.gpu[this.gpuCount++] = ms;
  }

  // ── 流程 ───────────────────────────────────────────────

  private cfg!: BenchmarkConfig;
  private scene: BenchmarkScene | null = null;

  async run(cfg: BenchmarkConfig, scenes: readonly BenchmarkScene[]): Promise<BenchmarkOutcome> {
    if (this._active) return { ok: false, cancelled: false, error: '測試進行中' };
    this._active = true;
    this.cancelled = false;
    this.cfg = cfg;
    const h = this.host;
    this.prog.total = scenes.length;
    this.prog.index = 0;
    this.prog.scene = '';
    let outcome: BenchmarkOutcome;
    try {
      this.report('load');
      const refreshHz = await this.measureRefresh();
      h.enter();
      const info = h.info();
      let tag = 0;
      const results: SceneResult[] = [];
      for (const scene of scenes) {
        this.prog.index++;
        this.prog.scene = scene.name;
        results.push(await this.runScene(scene, ++tag));
      }
      const after = h.info();
      const resized = after.width !== info.width || after.height !== info.height;
      outcome = { ok: true, result: { ...info, refreshHz, resized, scenes: results } };
    } catch (err) {
      outcome = { ok: false, cancelled: err instanceof Cancelled, error: err instanceof Error ? err.message : String(err) };
    }
    this.tag = 0;
    this.recording = this.syncing = false;
    this.scene = null;
    this.task = null;
    this.settle = null;
    try {
      this.report('return');
      h.setInput(null);
      h.gpuTag(0);
      h.hold(false);
      await h.leave();
    } finally {
      this._active = false;
    }
    return outcome;
  }

  /** 跑一段：每畫面呼叫 task，回傳 true 時結束。 */
  private frames(task: FrameTask): Promise<void> {
    if (this.cancelled) return Promise.reject(new Cancelled());
    return new Promise((resolve, reject) => {
      this.settle = { resolve, reject };
      this.task = task;
    });
  }

  private seconds(duration: number, stage: BenchmarkStage): Promise<void> {
    let start = 0;
    return this.frames((now) => {
      if (start === 0) start = now;
      const left = duration - (now - start) / 1000;
      this.report(stage, left);
      return left <= 0;
    });
  }

  private report(stage: BenchmarkStage, seconds = 0): void {
    this.prog.stage = stage;
    this.prog.seconds = Math.max(0, seconds);
    this.host.progress(this.prog);
  }

  private async measureRefresh(): Promise<number> {
    const gaps: number[] = [];
    let skip = REFRESH_SKIP;
    let last = 0;
    this.host.hold(true);
    try {
      await this.frames((now) => {
        if (last > 0 && skip-- <= 0) gaps.push(now - last);
        last = now;
        return gaps.length >= REFRESH_FRAMES;
      });
    } finally {
      this.host.hold(false);
    }
    const ms = median(gaps);
    return ms > 0 ? 1000 / ms : 0;
  }

  private async runScene(scene: BenchmarkScene, tag: number): Promise<SceneResult> {
    const h = this.host;
    const cfg = this.cfg;
    this.report('load');
    await h.load(scene);
    if (this.cancelled) throw new Cancelled();
    this.report('prepare');
    samplePath(scene.path, 0, h.eyeHeight(), this.pose);
    h.teleport(this.pose);
    this.pathTime = 0;
    this.pathMoving = false;
    this.firing = false;
    h.setInput((out) => this.drive(scene, out));
    h.setup(scene);
    await this.forward(scene);
    this.scene = scene;
    this.pathMoving = true;
    await this.seconds(cfg.warm, 'warm');
    // 錄製。
    this.count = this.gpuCount = this.syncCount = this.hitches = this.calls = this.triangles = 0;
    this.lastNow = 0;
    this.tag = tag;
    h.gpuTag(tag);
    this.recording = true;
    await this.seconds(cfg.record, 'record');
    this.recording = false;
    h.gpuTag(0);
    if (h.gpuSupported) {
      let left = DRAIN_FRAMES;
      await this.frames(() => --left <= 0);
    } else if (cfg.sync > 0) {
      this.syncing = true;
      await this.seconds(cfg.sync, 'sync');
      this.syncing = false;
    }
    this.scene = null;
    h.setInput(null);
    h.teardown(scene);
    const n = this.count;
    let total = 0;
    for (let i = 0; i < n; i++) total += this.interval[i]!;
    return {
      id: scene.id,
      name: scene.name,
      fps: total > 0 ? (n * 1000) / total : 0,
      interval: distribution(this.interval, n),
      cpu: distribution(this.cpu, n),
      gpu: this.gpuCount > 0 ? distribution(this.gpu, this.gpuCount) : null,
      sync: this.syncCount > 0 ? distribution(this.sync, this.syncCount) : null,
      hitches: this.hitches,
      calls: this.calls,
      triangles: this.triangles,
    };
  }

  /** 快轉模擬到場景準備好（不繪製）。 */
  private async forward(scene: BenchmarkScene): Promise<void> {
    const h = this.host;
    if (h.ready(scene, 0)) return;
    // 用模擬時間計算：兩批快轉之間主迴圈也會推進一點，不能只數自己的步數。
    const start = h.simTime();
    h.hold(true);
    try {
      await this.frames(() => {
        const until = h.now() + FORWARD_BUDGET_MS;
        do {
          h.advance(FORWARD_STEP);
          const elapsed = h.simTime() - start;
          if (h.ready(scene, elapsed)) return true;
          if (elapsed > 60) throw new Error(`${scene.name}：場景沒有準備好`);
        } while (h.now() < until);
        return false;
      });
    } finally {
      h.hold(false);
    }
  }

  /** 每個固定步的輸入：朝路徑上的位置移動、看向路徑的方向。 */
  private drive(scene: BenchmarkScene, out: InputFrame): boolean {
    const h = this.host;
    if (this.pathMoving) this.pathTime += this.stepSeconds();
    const pose = samplePath(scene.path, this.pathTime, h.eyeHeight(), this.pose);
    const p = h.player();
    const dx = pose.x - p.x;
    const dz = pose.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist > this.cfg.maxDrift) h.teleport(pose);
    // 比例控制：離目標越遠越快，最快為走路速度。前方 = (−sin yaw, −cos yaw)、右方 = (cos yaw, −sin yaw)。
    const k = dist > 0.02 ? Math.min(1, (dist * 4) / Math.max(1, h.walkSpeed())) / dist : 0;
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    out.move.x = (dx * cos - dz * sin) * k;
    out.move.y = (-dx * sin - dz * cos) * k;
    out.yaw = pose.yaw;
    out.pitch = pose.pitch;
    const f = scene.fire;
    const fire = this.pathMoving && f !== undefined && this.pathTime % (f.on + f.off) < f.on;
    out.held = fire ? h.fireBit : 0;
    out.pressed = fire && !this.firing ? h.fireBit : 0;
    out.released = !fire && this.firing ? h.fireBit : 0;
    this.firing = fire;
    return true;
  }
}
