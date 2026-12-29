// 第一次遇到一種應對形狀時的提示（M7-20）：「跳過低矮的光牆」這一類一句話，畫面下方停三秒。
// 只有戰鬥中真的看得到那個形狀才提示；一次一則，兩則之間隔幾秒。最難猜的三種（跳起來、躲到柱子後、停火）優先，
// 正在顯示別的提示時會換掉它（被換掉的那一則如果還沒看清楚，下次遇到再提示）。
// 看過的寫在本機 `shardwake:tips:v1`（不進雲端存檔）；儲存不可用時 GameStorage 退回記憶體，等於每次啟動重新提示。
import type { ResponseId } from '@/fx/language/VisualLanguage';
import { RESPONSE_IDS } from '@/fx/language/VisualLanguage';
import type { ConfigSchema } from '@/debug/DebugPanel';

export const TIPS_KEY = 'tips:v1';

export interface TipsConfig {
  /** 一則停留（s）與兩則之間的空檔（s）。 */
  hold: number;
  gap: number;
  /** 至少顯示這麼久才算看過（s）。 */
  readTime: number;
  /** 多近才算看到（m）。 */
  range: number;
}
export const TIPS_CONFIG: TipsConfig = { hold: 3, gap: 5, readTime: 1.2, range: 34 };
export const TIPS_PANEL: ConfigSchema<TipsConfig> = {
  hold: { label: '停留 s', min: 1, max: 8, step: 0.5 },
  gap: { label: '間隔 s', min: 0, max: 20, step: 0.5 },
  readTime: { label: '算看過 s', min: 0, max: 3, step: 0.1 },
  range: { label: '距離上限 m', min: 10, max: 80, step: 1 },
};

/** 一定要提示的三種：形狀本身最難猜（M7-19 盲測）。 */
export const KEY_TIPS: readonly ResponseId[] = ['jump', 'cover', 'hold'];

export interface TipsStorage {
  getString(key: string): string | null;
  setString(key: string, value: string): unknown;
}

const isResponse = (x: unknown): x is ResponseId => typeof x === 'string' && (RESPONSE_IDS as readonly string[]).includes(x);

export class ResponseTips {
  private readonly seen = new Set<ResponseId>();
  private readonly offered = new Set<ResponseId>();
  private current: ResponseId | null = null;
  private shown = 0;
  private cooldown = 0;

  constructor(
    private readonly storage: TipsStorage | null = null,
    readonly config: TipsConfig = TIPS_CONFIG,
  ) {
    try {
      const data = JSON.parse(storage?.getString(TIPS_KEY) ?? 'null') as { seen?: unknown } | null;
      if (Array.isArray(data?.seen)) for (const id of data.seen) if (isResponse(id)) this.seen.add(id);
    } catch {
      // 讀不懂的內容當作沒有看過。
    }
  }

  get showing(): ResponseId | null {
    return this.current;
  }

  has(id: ResponseId): boolean {
    return this.seen.has(id);
  }

  /** 還需要提示嗎（收集端先問，省掉看不看得到的檢查）。 */
  wants(id: ResponseId): boolean {
    return !this.seen.has(id) && this.current !== id;
  }

  /** 這一步看得到這個形狀。 */
  offer(id: ResponseId): void {
    if (this.wants(id)) this.offered.add(id);
  }

  /** 每畫面（遊玩中的時間）；enabled = false 時收起來，什麼都不記。 */
  update(dt: number, enabled = true): void {
    if (!enabled) {
      this.current = null;
      this.offered.clear();
      return;
    }
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.current) {
      this.shown += dt;
      if (this.shown >= this.config.readTime) this.markSeen(this.current);
      if (this.shown >= this.config.hold) {
        this.current = null;
        this.cooldown = this.config.gap;
      }
    }
    if (this.offered.size > 0) {
      const key = KEY_TIPS.find((id) => this.offered.has(id));
      if (key && (!this.current || !KEY_TIPS.includes(this.current))) this.show(key);
      else if (!this.current && this.cooldown <= 0) this.show(RESPONSE_IDS.find((id) => this.offered.has(id))!);
      this.offered.clear();
    }
  }

  /** 設定頁的「重新顯示提示」。 */
  reset(): void {
    this.seen.clear();
    this.current = null;
    this.cooldown = 0;
    this.save();
  }

  /** 離開場景。 */
  clear(): void {
    this.current = null;
    this.offered.clear();
    this.cooldown = 0;
  }

  private show(id: ResponseId): void {
    this.current = id;
    this.shown = 0;
  }

  private markSeen(id: ResponseId): void {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    this.save();
  }

  private save(): void {
    try {
      this.storage?.setString(TIPS_KEY, JSON.stringify({ version: 1, seen: [...this.seen] }));
    } catch {
      // 不能存檔：這次啟動仍記在記憶體。
    }
  }
}
