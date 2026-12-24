// GPU 計時器（M7-02）：以 EXT_disjoint_timer_query_webgl2 量 GPU 真正花在繪製上的時間（ms），不受螢幕更新率限制。
//
// begin()／end() 包住要量的繪製；結果晚幾個畫面才會出來，由 poll() 依先後交給呼叫端（tag 分辨是哪一次量測或哪一個 pass）。
// WebGL 規定同一時間只能有一個計時查詢，所以不能巢狀。沒有這個擴充（部分瀏覽器預設關閉）時 supported 為 false，全部不動作。
// 查詢物件固定數量、重複使用；全部在等結果時略過這一次（不卡住畫面）。頻率改變、裝置重設等情況（disjoint）的結果不可信，整批丟棄。

/** TIME_ELAPSED_EXT、GPU_DISJOINT_EXT（擴充的常數，型別定義沒有）。 */
const TIME_ELAPSED = 0x88bf;
const GPU_DISJOINT = 0x8fbb;

export type GpuTimerGl = Pick<
  WebGL2RenderingContext,
  'getExtension' | 'createQuery' | 'deleteQuery' | 'beginQuery' | 'endQuery' | 'getQueryParameter' | 'getParameter' | 'QUERY_RESULT' | 'QUERY_RESULT_AVAILABLE'
>;

export type GpuTimerCallback = (ms: number, tag: number) => void;

export class GpuTimer {
  /** 是否量測（預設關閉；沒有人用時不送出查詢）。 */
  enabled = false;
  /** 之後的量測帶著的標記（呼叫端用來分段）。 */
  tag = 0;
  private ok: boolean;
  private free: WebGLQuery[] = [];
  /** 等結果的查詢（先進先出）。 */
  private readonly waiting: { query: WebGLQuery; tag: number }[] = [];
  private active: { query: WebGLQuery; tag: number } | null = null;

  constructor(
    private readonly gl: GpuTimerGl,
    private readonly capacity = 16,
  ) {
    this.ok = false;
    this.restore();
  }

  get supported(): boolean {
    return this.ok;
  }

  get pending(): number {
    return this.waiting.length;
  }

  /** 建立查詢物件（建構時，以及 WebGL 環境恢復之後：舊的物件已失效）。 */
  restore(): void {
    this.free = [];
    this.waiting.length = 0;
    this.active = null;
    this.ok = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') !== null;
    if (!this.ok) return;
    for (let i = 0; i < this.capacity; i++) {
      const q = this.gl.createQuery();
      if (q) this.free.push(q);
    }
    this.ok = this.free.length > 0;
  }

  begin(tag = this.tag): boolean {
    if (!this.enabled || !this.ok || this.active) return false;
    const query = this.free.pop();
    if (!query) return false;
    this.gl.beginQuery(TIME_ELAPSED, query);
    this.active = { query, tag };
    return true;
  }

  end(): void {
    if (!this.active) return;
    this.gl.endQuery(TIME_ELAPSED);
    this.waiting.push(this.active);
    this.active = null;
  }

  /** 取出已經有結果的查詢（每畫面呼叫一次）。 */
  poll(cb: GpuTimerCallback): void {
    const { gl, waiting } = this;
    if (waiting.length === 0 || !gl.getQueryParameter(waiting[0]!.query, gl.QUERY_RESULT_AVAILABLE)) return;
    const bad = Boolean(gl.getParameter(GPU_DISJOINT));
    while (waiting.length > 0 && gl.getQueryParameter(waiting[0]!.query, gl.QUERY_RESULT_AVAILABLE)) {
      const w = waiting.shift()!;
      const ns = gl.getQueryParameter(w.query, gl.QUERY_RESULT) as number;
      this.free.push(w.query);
      if (!bad) cb(ns / 1e6, w.tag);
    }
  }

  dispose(): void {
    for (const q of this.free) this.gl.deleteQuery(q);
    for (const w of this.waiting) this.gl.deleteQuery(w.query);
    this.free = [];
    this.waiting.length = 0;
    this.ok = false;
  }
}
