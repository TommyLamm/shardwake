// 場景切換流程（M4-02）：錨點站 ↔ 訓練室；M4-05 的出發（錨點站 → 任務地圖）與返回沿用同一個流程。
//
// 流程（載入畫面顯示進度與提示，期間模擬暫停（timeScale 0），玩家不會在半建好的世界裡掉落）：
//   1. 存檔（立即寫入）           5%
//   2. 停止進行中的活動（遭遇戰、Boss、敵人、地面物品）
//   3. LevelManager.load：卸載舊關卡（releaseOwner 釋放關卡專屬材質與貼圖）→ 重建物理世界 → 建構新關卡
//      → 等程序貼圖（Worker）→ level:loaded（靶標、導航網格、終端、寶箱依關卡重建）   5% → 80%
//   4. 玩家移到新關卡的出生點（背包、武器欄、模組、晶幣、備彈都保留；生命與護盾回滿）
//   5. 著色器預熱（新材質的程式、貼圖上傳）  80% → 100%
// 失敗時嘗試回到出發的關卡（再失敗由呼叫端顯示錯誤畫面）。
import type { Level } from '@/world/Level';
import { TRAVEL_CONFIG, type TravelConfig } from '@/hub/HubConfig';

/**
 * 目的地：錨點站、訓練室、房間模組預覽（M4-03：'room:<模組 id>'，調參面板與 #room=<id>）、
 * 任務地圖（M4-04：'mission:<8 位十六進位種子>'，調參面板「任務生成器」與 #mission=<種子>；M4-05 的任務終端出發）。
 */
export type TravelTarget = 'hub' | 'training' | `room:${string}` | `mission:${string}`;

/** 'room:<id>' → 模組 id；其他目的地 null。 */
export function roomOfTarget(target: TravelTarget | null): string | null {
  return target && target.startsWith('room:') ? target.slice(5) : null;
}

/** 'mission:<種子>' → 種子（十六進位字串）；其他目的地 null。 */
export function missionOfTarget(target: TravelTarget | null): string | null {
  return target && target.startsWith('mission:') ? target.slice(8) : null;
}

export interface TravelResult {
  ok: boolean;
  from: string | null;
  to: string;
  /** 從開始到可以遊玩的時間（ms；不含載入畫面的最短顯示時間與淡出）。 */
  ms: number;
  /** 各階段耗時（ms）。 */
  stages: { save: number; load: number; warmup: number };
  error?: string;
}

export interface LoadingView {
  show(destination: string, fadeIn: number): void;
  set(progress: number, stage: string): void;
  hide(fadeOut: number): void;
}

export interface SceneFlowOptions {
  levels: { readonly current: Level | null; load(level: Level, options?: { waitForVisuals?: boolean }): Promise<Level> };
  /** 建立目的地關卡。 */
  create(target: TravelTarget): Level;
  nameOf(target: TravelTarget): string;
  /** 關卡 id → 目的地（目前在哪裡）。 */
  targetOf(levelId: string | null): TravelTarget | null;
  /** 程序貼圖進度（完成數、總數）。 */
  textures(): { done: number; total: number };
  saveFlush(): void;
  /** 卸載前：停止遭遇戰、Boss、清掉敵人與特效等。 */
  beforeUnload(): void;
  /** 載入後：玩家移到出生點（spawnId 省略時用關卡的第一個出生點）。 */
  place(level: Level, spawnId: string | undefined, from: TravelTarget | null): void;
  warmup(): Promise<void>;
  /** 暫停／恢復模擬。 */
  freeze(on: boolean): void;
  loading?: LoadingView;
  stageText?: (stage: 'save' | 'unload' | 'build' | 'textures' | 'shaders' | 'done', p: { name: string; done?: number; total?: number }) => string;
  config?: TravelConfig;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  onDone?: (r: TravelResult) => void;
}

const defaultWait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class SceneFlow {
  readonly config: TravelConfig;
  private _busy = false;
  /** 最近的切換結果（新的在後，最多 64 筆；自動化測試與調參面板讀取）。 */
  readonly history: TravelResult[] = [];

  constructor(private readonly o: SceneFlowOptions) {
    this.config = o.config ?? TRAVEL_CONFIG;
  }

  get busy(): boolean {
    return this._busy;
  }

  get last(): TravelResult | null {
    return this.history[this.history.length - 1] ?? null;
  }

  /** 目前所在的目的地（錨點站或訓練室；其他關卡為 null）。 */
  get here(): TravelTarget | null {
    return this.o.targetOf(this.o.levels.current?.id ?? null);
  }

  /**
   * 前往目的地；已在目的地或切換中時不動作（回傳 null）。
   * force：已在目的地時也重新載入（M4-05「重新開始任務」：同一個種子重新生成並重新開始）。
   */
  async travel(target: TravelTarget, spawnId?: string, opts: { force?: boolean } = {}): Promise<TravelResult | null> {
    if (this._busy) return null;
    const o = this.o;
    const fromLevel = o.levels.current?.id ?? null;
    const from = o.targetOf(fromLevel);
    if (from === target && !opts.force) return null;
    this._busy = true;
    const now = o.now ?? (() => performance.now());
    const wait = o.wait ?? defaultWait;
    const text = o.stageText ?? ((s) => s);
    const name = o.nameOf(target);
    const fromName = from ? o.nameOf(from) : '';
    const t0 = now();
    const stages = { save: 0, load: 0, warmup: 0 };
    const result: TravelResult = { ok: false, from: fromLevel, to: target, ms: 0, stages };
    o.freeze(true);
    o.loading?.show(name, this.config.fadeIn);
    try {
      // 1. 存檔。
      o.loading?.set(0.02, text('save', { name }));
      let ts = now();
      o.saveFlush();
      stages.save = now() - ts;
      // 讓載入畫面先畫出來（淡入），再開始會卡住主執行緒的建構。
      await wait(Math.max(16, this.config.fadeIn * 1000));
      // 2–3. 卸載、建構、貼圖。
      o.loading?.set(0.05, text('unload', { name: fromName }));
      o.beforeUnload();
      ts = now();
      const level = o.create(target);
      o.loading?.set(0.1, text('build', { name }));
      let loaded = false;
      const loadP = o.levels.load(level, { waitForVisuals: true }).finally(() => {
        loaded = true;
      });
      // 貼圖在 Worker 生成：輪詢進度。
      while (!loaded) {
        const tx = o.textures();
        const frac = tx.total > 0 ? tx.done / tx.total : 1;
        o.loading?.set(0.1 + 0.7 * frac, tx.total > tx.done ? text('textures', { name, done: tx.done, total: tx.total }) : text('build', { name }));
        await Promise.race([loadP.catch(() => undefined), wait(50)]);
      }
      await loadP;
      stages.load = now() - ts;
      // 4. 出生點。
      o.place(level, spawnId, from);
      // 5. 預熱。
      o.loading?.set(0.82, text('shaders', { name }));
      ts = now();
      await o.warmup();
      stages.warmup = now() - ts;
      result.ok = true;
      result.ms = now() - t0;
      o.loading?.set(1, text('done', { name }));
      const left = this.config.minShow * 1000 - (now() - t0);
      if (left > 0) await wait(left);
    } catch (err) {
      result.error = err instanceof Error ? err.message : String(err);
      result.ms = now() - t0;
      console.warn('[shardwake] 切換關卡失敗，回到出發的關卡', err);
      // 回到出發的關卡（沒有出發關卡或再失敗就丟出，由呼叫端顯示錯誤畫面）；重新載入同一個目的地失敗時回到錨點站。
      const back: TravelTarget | null = from && from !== target ? from : opts.force ? 'hub' : null;
      if (back) {
        try {
          const lvl = o.create(back);
          await o.levels.load(lvl, { waitForVisuals: true });
          o.place(lvl, undefined, target);
          await o.warmup();
        } catch (err2) {
          this.finish(result);
          throw err2;
        }
      }
    }
    this.finish(result);
    return result;
  }

  private finish(r: TravelResult): void {
    this.o.freeze(false);
    this.o.loading?.hide(this.config.fadeOut);
    this.history.push(r);
    if (this.history.length > 64) this.history.shift();
    this._busy = false;
    this.o.onDone?.(r);
  }
}
