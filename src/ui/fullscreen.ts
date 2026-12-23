// 全螢幕按鈕（M1-14）：只在沒有嵌入 iframe 時顯示（嵌入平台時交給平台的全螢幕按鈕），
// 而且只在玩家點擊的事件處理中呼叫 requestFullscreen（瀏覽器要求使用者手勢）。
// 進入全螢幕後以 Keyboard Lock 鎖定 Escape（M6-01，與平台頁相同）：短按 Esc 留給遊戲（關閉視窗、暫停），長按才由瀏覽器退出全螢幕。
// 瀏覽器不支援或不是安全環境（一般 HTTP）時沒有這個 API，短按 Esc 仍會退出全螢幕。
// fullscreenchange 時通知 UI 更新按鈕文字。

type Listenable = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

export interface FullscreenDocument extends Listenable {
  readonly fullscreenEnabled?: boolean;
  readonly fullscreenElement?: unknown;
  exitFullscreen?(): Promise<void>;
}

export interface FullscreenTarget {
  requestFullscreen?(options?: { navigationUI?: 'auto' | 'hide' | 'show' }): Promise<void>;
}

/** navigator.keyboard（只在安全環境存在）。 */
export interface KeyboardLockApi {
  lock?(codes?: string[]): Promise<void>;
  unlock?(): void;
}

/** 是否顯示遊戲自己的全螢幕按鈕。 */
export function fullscreenButtonVisible(embedded: boolean, enabled: boolean, hasApi: boolean): boolean {
  return !embedded && enabled && hasApi;
}

export interface FullscreenControlOptions {
  embedded: boolean;
  doc?: FullscreenDocument;
  target?: FullscreenTarget;
  /** 預設 navigator.keyboard；null = 不使用。 */
  keyboard?: KeyboardLockApi | null;
}

export class FullscreenControl {
  readonly embedded: boolean;
  private readonly doc: FullscreenDocument;
  private readonly target: FullscreenTarget;
  private readonly listeners = new Set<(active: boolean) => void>();
  private readonly keyboard: KeyboardLockApi | null;
  lastError: string | null = null;
  /** 全螢幕中 Escape 已鎖定（短按不會退出）。 */
  escapeLocked = false;

  constructor(options: FullscreenControlOptions) {
    this.embedded = options.embedded;
    this.doc = options.doc ?? (document as unknown as FullscreenDocument);
    this.target = options.target ?? (document.documentElement as unknown as FullscreenTarget);
    const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as { keyboard?: KeyboardLockApi } | undefined;
    this.keyboard = options.keyboard !== undefined ? options.keyboard : (nav?.keyboard ?? null);
    this.doc.addEventListener('fullscreenchange', this.handleChange);
  }

  /** 遊戲自己的全螢幕按鈕是否可用（沒有嵌入、瀏覽器允許）。 */
  get available(): boolean {
    return fullscreenButtonVisible(this.embedded, this.doc.fullscreenEnabled === true, typeof this.target.requestFullscreen === 'function');
  }

  get active(): boolean {
    return this.doc.fullscreenElement != null;
  }

  onChange(listener: (active: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 切換全螢幕（必須在玩家點擊的事件處理中同步呼叫）。回傳是否成功。 */
  async toggle(): Promise<boolean> {
    this.lastError = null;
    try {
      if (this.active) {
        await this.doc.exitFullscreen?.();
        return true;
      }
      if (!this.available) return false;
      await this.target.requestFullscreen!({ navigationUI: 'hide' });
      await this.lockEscape();
      return true;
    } catch (err) {
      this.lastError = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      return false;
    }
  }

  /** 鎖定失敗不影響全螢幕本身（退回瀏覽器預設：短按 Esc 退出）。 */
  private async lockEscape(): Promise<void> {
    if (!this.keyboard?.lock) return;
    try {
      await this.keyboard.lock(['Escape']);
      this.escapeLocked = this.active;
    } catch (err) {
      console.info('[shardwake] 無法鎖定 Esc，短按會退出全螢幕', err);
    }
  }

  dispose(): void {
    this.doc.removeEventListener('fullscreenchange', this.handleChange);
    this.listeners.clear();
  }

  private readonly handleChange = (): void => {
    const a = this.active;
    if (!a && this.escapeLocked) {
      this.escapeLocked = false;
      this.keyboard?.unlock?.();
    }
    for (const l of this.listeners) l(a);
  };
}
