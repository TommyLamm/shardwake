// 分層狀態機（M3-01）：狀態可以有父狀態（例如 combat.engage 的父狀態是 combat）。
// - go(id)：從目前的葉狀態往上 exit 到共同祖先，再往下 enter 到目標（父狀態先 enter、子狀態後 enter）。
// - update(dt)：從根往葉依序呼叫 update；任何一層呼叫了 go()，這一輪剩下的（較深的）update 不再執行。
// - 轉換在 update 之中發生時，新狀態的 update 留到下一輪（避免同一輪連續跳很多次）。
// 純邏輯，不依賴遊戲；context 由呼叫端提供。

export interface HState<C> {
  readonly id: string;
  /** 父狀態 id（沒有時為根層）。 */
  readonly parent?: string;
  enter?(ctx: C, from: string | null): void;
  exit?(ctx: C, to: string): void;
  update?(ctx: C, dt: number): void;
}

export class HStateMachine<C> {
  private readonly states = new Map<string, HState<C>>();
  private leaf: HState<C> | null = null;
  private changedThisUpdate = false;
  /** 目前葉狀態進入後經過的時間（s；update 累加）。 */
  stateTime = 0;
  /** 狀態轉換紀錄（最近幾筆；除錯與測試）。 */
  readonly history: string[] = [];
  /** 轉換時呼叫（事件、除錯）。 */
  onChange: ((from: string | null, to: string) => void) | null = null;

  constructor(
    private readonly ctx: C,
    states: readonly HState<C>[],
  ) {
    for (const s of states) {
      if (this.states.has(s.id)) throw new Error(`狀態 id 重複：${s.id}`);
      this.states.set(s.id, s);
    }
    for (const s of states) if (s.parent && !this.states.has(s.parent)) throw new Error(`狀態「${s.id}」的父狀態「${s.parent}」不存在`);
  }

  get current(): string | null {
    return this.leaf?.id ?? null;
  }

  /** 目前狀態（或它的祖先）是否為 id。 */
  isIn(id: string): boolean {
    for (let s = this.leaf; s; s = s.parent ? this.states.get(s.parent)! : null) if (s.id === id) return true;
    return false;
  }

  /** 從根到 id 的路徑（含 id；快取，不要修改）。 */
  private path(id: string): readonly HState<C>[] {
    let out = this.paths.get(id);
    if (!out) {
      out = [];
      for (let s: HState<C> | undefined = this.states.get(id); s; s = s.parent ? this.states.get(s.parent) : undefined) out.push(s);
      out.reverse();
      this.paths.set(id, out);
    }
    return out;
  }
  private readonly paths = new Map<string, HState<C>[]>();

  /** 轉換到 id（相同狀態時不動作，除非 force）。 */
  go(id: string, force = false): void {
    const target = this.states.get(id);
    if (!target) throw new Error(`未知狀態：${id}`);
    if (this.leaf === target && !force) return;
    const from = this.leaf;
    const fromPath = from ? this.path(from.id) : [];
    const toPath = this.path(id);
    let common = 0;
    while (common < fromPath.length && common < toPath.length && fromPath[common] === toPath[common]) common++;
    if (force && from === target) common = Math.max(0, common - 1);
    for (let i = fromPath.length - 1; i >= common; i--) fromPath[i]!.exit?.(this.ctx, id);
    this.leaf = target;
    this.stateTime = 0;
    this.changedThisUpdate = true;
    this.history.push(id);
    if (this.history.length > 16) this.history.shift();
    for (let i = common; i < toPath.length; i++) toPath[i]!.enter?.(this.ctx, from?.id ?? null);
    this.onChange?.(from?.id ?? null, id);
  }

  update(dt: number): void {
    if (!this.leaf) return;
    this.stateTime += dt;
    this.changedThisUpdate = false;
    const p = this.path(this.leaf.id);
    for (const s of p) {
      s.update?.(this.ctx, dt);
      if (this.changedThisUpdate) return;
    }
  }
}
