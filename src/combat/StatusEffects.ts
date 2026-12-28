// 狀態效果（M2-02；Game 系統 name 'status'、order combat − 10，在命中確認之前）：燃燒、腐蝕、緩速／凍結、電弧連鎖與弱點標記。
//
// - 觸發：Ballistics 每筆武器傷害之後呼叫 onWeaponDamage(info, raw, element)：依元素的觸發機率（WeaponDef.element.chance，
//   多彈丸武器已換算成每顆彈丸）套用狀態。raw 是防禦層之前的傷害（持續傷害依它計算，避免和防禦層倍率重複計算）。
// - 燃燒（熱能）：每層 = raw × ratio × 強度，在 duration 秒內平均造成；最多 maxStacks 層，滿了取代最弱的一層。
// - 腐蝕：同上（ratio 較低、時間較長），另外每層讓裝甲層倍率 + shredPerStack（DamageStatusView.armorShred）。
// - 冷凍：每次觸發累積 buildPerProc × 強度的寒氣（0..1），移動速度 × (1 − maxSlow × 寒氣)；滿了凍結 freezeTime 秒
//   （不能移動、爆頭 × frozenCritMult），解凍後寒氣歸零並有 immunity 秒不再累積（不會被永久凍住）。停止累積 decayDelay 秒後消退。
// - 電弧：觸發時排入連鎖，這一步結束前跳到 radius 內最近的 jumps 個其他目標，各造成 raw × ratio × 強度的電弧傷害（套用防禦層倍率）。
// - 弱點標記（詞綴）：applyMark(target, 倍率, 時間)，受到的所有傷害 × 倍率。
// 持續傷害每 tickInterval 秒結算一次，經 `combat:damage`（kind 'status'）發出，所以 DPS 計、傷害數字與擊殺都照常運作；
// 狀態傷害不會觸發武器的詞綴 hook，也不會再觸發狀態（不會連鎖爆量）。所有數值在 STATUS_CONFIG，調參面板「戰鬥/狀態效果」可調。
import { type DamageInfo, type Damageable, type DamageStatusView, type ElementId, createDamageInfo } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { ConfigSchema } from '@/debug/DebugPanel';
import type { Vec3Like } from '@/physics/Physics';

export type StatusType = 'burn' | 'corrode' | 'chill' | 'freeze' | 'shock' | 'mark';

export interface DotConfig {
  /** 每層持續時間（s）。 */
  duration: number;
  /** 每層的總傷害 = 觸發那一下的原始傷害 × ratio × 強度。 */
  ratio: number;
  /** 疊加上限。 */
  maxStacks: number;
}

export interface StatusConfig {
  /** 持續傷害的結算間隔（s）。 */
  tickInterval: number;
  burn: DotConfig;
  corrode: DotConfig & { shredPerStack: number };
  cryo: {
    buildPerProc: number;
    decayDelay: number;
    decayRate: number;
    maxSlow: number;
    freezeTime: number;
    immunity: number;
    frozenCritMult: number;
  };
  arc: { jumps: number; radius: number; ratio: number; shockTime: number };
  mark: { maxVulnerability: number };
}

/** 疊加上限的上限（預先配置的層數；面板的 maxStacks 不超過這個值）。 */
export const MAX_STACKS_LIMIT = 10;

export const STATUS_CONFIG: StatusConfig = {
  tickInterval: 0.5,
  burn: { duration: 3, ratio: 0.6, maxStacks: 5 },
  corrode: { duration: 4, ratio: 0.4, maxStacks: 5, shredPerStack: 0.12 },
  cryo: { buildPerProc: 0.25, decayDelay: 1.2, decayRate: 0.35, maxSlow: 0.6, freezeTime: 2, immunity: 1.5, frozenCritMult: 1.5 },
  arc: { jumps: 2, radius: 8, ratio: 0.5, shockTime: 0.45 },
  mark: { maxVulnerability: 1.6 },
};

export const STATUS_PANEL = {
  root: { tickInterval: { label: '持續傷害結算間隔 s', min: 0.1, max: 2, step: 0.05 } } as ConfigSchema<Pick<StatusConfig, 'tickInterval'>>,
  burn: {
    duration: { label: '燃燒時間 s', min: 0.5, max: 10, step: 0.1 },
    ratio: { label: '燃燒總傷害 × 命中', min: 0, max: 3, step: 0.05 },
    maxStacks: { label: '燃燒疊加上限', min: 1, max: MAX_STACKS_LIMIT, step: 1 },
  } as ConfigSchema<DotConfig>,
  corrode: {
    duration: { label: '腐蝕時間 s', min: 0.5, max: 10, step: 0.1 },
    ratio: { label: '腐蝕總傷害 × 命中', min: 0, max: 3, step: 0.05 },
    maxStacks: { label: '腐蝕疊加上限', min: 1, max: MAX_STACKS_LIMIT, step: 1 },
    shredPerStack: { label: '每層裝甲削弱 +', min: 0, max: 1, step: 0.01, description: '加在裝甲層倍率上' },
  } as ConfigSchema<StatusConfig['corrode']>,
  cryo: {
    buildPerProc: { label: '每次觸發寒氣', min: 0.01, max: 1, step: 0.01, description: '寒氣滿 1 凍結' },
    decayDelay: { label: '寒氣消退延遲 s', min: 0, max: 5, step: 0.1 },
    decayRate: { label: '寒氣消退 /s', min: 0, max: 2, step: 0.01 },
    maxSlow: { label: '最大緩速', min: 0, max: 0.95, step: 0.01 },
    freezeTime: { label: '凍結時間 s', min: 0.2, max: 6, step: 0.1 },
    immunity: { label: '解凍後免疫 s', min: 0, max: 6, step: 0.1 },
    frozenCritMult: { label: '凍結爆頭倍率', min: 1, max: 4, step: 0.05 },
  } as ConfigSchema<StatusConfig['cryo']>,
  arc: {
    jumps: { label: '連鎖跳躍數', min: 0, max: 6, step: 1 },
    radius: { label: '連鎖半徑 m', min: 1, max: 20, step: 0.5 },
    ratio: { label: '連鎖傷害 × 命中', min: 0, max: 2, step: 0.05 },
    shockTime: { label: '電擊特效 s', min: 0.05, max: 2, step: 0.05 },
  } as ConfigSchema<StatusConfig['arc']>,
  mark: { maxVulnerability: { label: '弱點標記倍率上限', min: 1, max: 3, step: 0.05 } } as ConfigSchema<StatusConfig['mark']>,
};

/** 武器的元素資料（WeaponDef.element 的形狀；這裡只需要型別）。 */
export interface ElementSpec {
  type: ElementId;
  /** 每顆彈丸的觸發機率（0..1）。 */
  chance: number;
  /** 強度倍率（詞綴等級）：乘在持續傷害、寒氣與連鎖傷害上。 */
  potency: number;
}

interface DotStack {
  /** 每秒傷害與剩餘時間（s）。 */
  dps: number;
  time: number;
}

/** 一個目標的狀態（DamageStatusView 的實作；寫在 target.status）。 */
export class TargetStatus implements DamageStatusView {
  readonly burn: DotStack[] = [];
  burnCount = 0;
  readonly corrode: DotStack[] = [];
  corrodeCount = 0;
  chill = 0;
  /** 距離上一次累積寒氣（s）。 */
  chillIdle = 0;
  frozenTime = 0;
  immunity = 0;
  markTime = 0;
  markValue = 1;
  shockTime = 0;
  tickTimer = 0;
  /** 持續傷害的來源（最後一次觸發的武器）。 */
  burnSource = { source: 'player', weaponId: '' };
  corrodeSource = { source: 'player', weaponId: '' };
  /** DamageStatusView（每步更新）。 */
  vulnerability = 1;
  armorShred = 0;
  speedMult = 1;

  constructor(readonly target: Damageable) {
    for (let i = 0; i < MAX_STACKS_LIMIT; i++) {
      this.burn.push({ dps: 0, time: 0 });
      this.corrode.push({ dps: 0, time: 0 });
    }
  }

  get frozen(): boolean {
    return this.frozenTime > 0;
  }

  /** 還有任何效果（含解凍免疫）。 */
  get active(): boolean {
    return (
      this.burnCount > 0 ||
      this.corrodeCount > 0 ||
      this.chill > 0 ||
      this.frozenTime > 0 ||
      this.immunity > 0 ||
      this.markTime > 0 ||
      this.shockTime > 0
    );
  }

  /** 燃燒／腐蝕目前的每秒傷害總和。 */
  dotDps(kind: 'burn' | 'corrode'): number {
    const list = kind === 'burn' ? this.burn : this.corrode;
    const n = kind === 'burn' ? this.burnCount : this.corrodeCount;
    let s = 0;
    for (let i = 0; i < n; i++) s += list[i]!.dps;
    return s;
  }

  clear(): void {
    this.burnCount = 0;
    this.corrodeCount = 0;
    this.chill = 0;
    this.chillIdle = 0;
    this.frozenTime = 0;
    this.immunity = 0;
    this.markTime = 0;
    this.markValue = 1;
    this.shockTime = 0;
    this.tickTimer = 0;
    this.vulnerability = 1;
    this.armorShred = 0;
    this.speedMult = 1;
  }
}

/**
 * 加一層持續傷害（dps、time）：未滿直接加；滿了取代剩餘總傷害最少的一層（新的一層比它強時）。回傳層數。
 * 純函式（測試疊加上限）。
 */
export function addDotStack(list: DotStack[], count: number, max: number, dps: number, time: number): number {
  const cap = Math.max(1, Math.min(MAX_STACKS_LIMIT, Math.floor(max)));
  if (count > cap) count = cap;
  if (count < cap) {
    const s = list[count]!;
    s.dps = dps;
    s.time = time;
    return count + 1;
  }
  let weakest = 0;
  for (let i = 1; i < count; i++) if (list[i]!.dps * list[i]!.time < list[weakest]!.dps * list[weakest]!.time) weakest = i;
  const w = list[weakest]!;
  if (dps * time > w.dps * w.time) {
    w.dps = dps;
    w.time = time;
  }
  return count;
}

/** 推進一組持續傷害 dt 秒：回傳這段時間的傷害量，並移除到期的層。count 由呼叫端更新（回傳 [傷害, 新層數]）。 */
export function stepDotStacks(list: DotStack[], count: number, dt: number): [number, number] {
  let dmg = 0;
  let n = count;
  for (let i = 0; i < n; ) {
    const s = list[i]!;
    const t = Math.min(dt, s.time);
    dmg += s.dps * t;
    s.time -= dt;
    if (s.time <= 1e-9) {
      // 與最後一層交換（順序不重要）。
      const last = list[n - 1]!;
      const tmpD = s.dps;
      const tmpT = s.time;
      s.dps = last.dps;
      s.time = last.time;
      last.dps = tmpD;
      last.time = tmpT;
      n--;
      continue;
    }
    i++;
  }
  return [dmg, n];
}

export interface StatusEffectsOptions {
  /** 玩家造成的元素狀態的強度與觸發機率倍率（M5-01：玩家數值 elementPower、elementChance）；省略為 1。 */
  playerElement?: { power(): number; chance(): number };
  bus?: EventBus<GameEvents> | undefined;
  config?: StatusConfig;
  /** 找 center 周圍 radius 內存活的目標（電弧連鎖）；寫入 out，回傳數量。 */
  findNearby?: (center: Readonly<Vec3Like>, radius: number, out: Damageable[]) => number;
  seed?: number | string;
}

interface ArcJob {
  from: Damageable | null;
  readonly point: Vec3Like;
  damage: number;
  source: string;
  weaponId: string;
}

const MAX_ARC_JOBS = 32;
const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class StatusEffects implements GameSystem {
  readonly name = 'status';
  readonly order = SystemOrder.combat - 10;
  readonly config: StatusConfig;
  readonly rng: Rng;
  /** 有狀態的目標（含已結束但還沒移除的）。 */
  readonly active: TargetStatus[] = [];
  /** 統計（監看、測試）。 */
  readonly stats = { procs: 0, ticks: 0, arcs: 0, freezes: 0, dotDamage: 0 };
  time = 0;
  /** 世界時間倍率（M5-02 時間緩流；1 = 正常）。只縮放這個系統，固定步長與玩家不變。 */
  timeScale = 1;
  private readonly byTarget = new WeakMap<Damageable, TargetStatus>();
  private readonly rngStart: number;
  private readonly info: DamageInfo = createDamageInfo();
  private readonly arcJobs: ArcJob[] = [];
  private arcCount = 0;
  private readonly nearby: Damageable[] = [];
  private readonly evApplied: GameEvents['status:applied'] = { targetId: '', type: 'burn', stacks: 0, element: null, point: v3() };
  private readonly evEnded: GameEvents['status:ended'] = { targetId: '', type: 'burn', point: v3() };
  private readonly evArc: GameEvents['status:arc'] = { targetId: '', from: v3(), to: v3() };
  private readonly tmp = v3();
  private readonly tmpB = v3();

  constructor(private readonly options: StatusEffectsOptions = {}) {
    this.config = options.config ?? STATUS_CONFIG;
    this.rng = new Rng(options.seed ?? 'shardwake:status');
    this.rngStart = this.rng.getState();
    for (let i = 0; i < MAX_ARC_JOBS; i++) this.arcJobs.push({ from: null, point: v3(), damage: 0, source: '', weaponId: '' });
  }

  /** 目標的狀態（沒有時建立並寫入 target.status）。 */
  statusOf(target: Damageable): TargetStatus {
    let st = this.byTarget.get(target);
    if (!st) {
      st = new TargetStatus(target);
      this.byTarget.set(target, st);
    }
    // 重打時 Boss 會重用物件並清掉狀態參照，即使快取命中也要重新連結。
    target.status = st;
    if (!this.active.includes(st)) this.active.push(st);
    return st;
  }

  /** 已存在的狀態（不建立）。 */
  peek(target: Damageable): TargetStatus | null {
    return this.byTarget.get(target) ?? null;
  }

  /**
   * 武器傷害之後（Ballistics 呼叫）：依元素機率套用狀態。raw 為防禦層之前的傷害。狀態傷害（kind 'status'）不會再觸發。
   * 回傳是否觸發。
   */
  onWeaponDamage(info: Readonly<DamageInfo>, raw: number, element: Readonly<ElementSpec> | null): boolean {
    if (!element || info.kind === 'status' || !info.target || !(raw > 0)) return false;
    const chance = info.source === 'player' ? element.chance * (this.options.playerElement?.chance() ?? 1) : element.chance;
    if (!(this.rng.float() < chance)) return false;
    return this.apply(info.target, element.type, raw, element.potency, info.source, info.weaponId, info.point, info.isKill);
  }

  /** 直接套用一個元素的狀態（詞綴、測試）。killed：這一下已擊殺（只有電弧仍會連鎖）。 */
  apply(
    target: Damageable,
    type: ElementId,
    raw: number,
    potency: number,
    source: string,
    weaponId: string,
    point: Readonly<Vec3Like> | null = null,
    killed = false,
  ): boolean {
    const c = this.config;
    const p = Math.max(0, potency) * (source === 'player' ? (this.options.playerElement?.power() ?? 1) : 1);
    if (type === 'arc') {
      if (this.arcCount >= MAX_ARC_JOBS) return false;
      const job = this.arcJobs[this.arcCount++]!;
      job.from = target;
      if (point) Object.assign(job.point, point);
      else target.getCenter(job.point);
      job.damage = raw * c.arc.ratio * p;
      job.source = source;
      job.weaponId = weaponId;
      this.stats.procs++;
      if (!killed) {
        const st = this.statusOf(target);
        st.shockTime = c.arc.shockTime;
        this.emitApplied(target, 'shock', 1, 'arc');
      }
      return true;
    }
    if (killed || !target.alive) return false;
    const st = this.statusOf(target);
    this.stats.procs++;
    if (type === 'thermal') {
      const d = Math.max(0.05, c.burn.duration);
      const before = st.burnCount;
      st.burnCount = addDotStack(st.burn, st.burnCount, c.burn.maxStacks, (raw * c.burn.ratio * p) / d, d);
      st.burnSource.source = source;
      st.burnSource.weaponId = weaponId;
      if (before === 0) st.tickTimer = 0;
      this.emitApplied(target, 'burn', st.burnCount, 'thermal');
    } else if (type === 'corrosive') {
      const d = Math.max(0.05, c.corrode.duration);
      const before = st.corrodeCount;
      st.corrodeCount = addDotStack(st.corrode, st.corrodeCount, c.corrode.maxStacks, (raw * c.corrode.ratio * p) / d, d);
      st.corrodeSource.source = source;
      st.corrodeSource.weaponId = weaponId;
      if (before === 0 && st.burnCount === 0) st.tickTimer = 0;
      st.armorShred = st.corrodeCount * c.corrode.shredPerStack;
      this.emitApplied(target, 'corrode', st.corrodeCount, 'corrosive');
    } else if (type === 'cryo') {
      if (st.frozenTime > 0 || st.immunity > 0) return true;
      st.chill = Math.min(1, st.chill + c.cryo.buildPerProc * p);
      st.chillIdle = 0;
      if (st.chill >= 1 - 1e-9) {
        st.chill = 1;
        st.frozenTime = c.cryo.freezeTime;
        this.stats.freezes++;
        this.emitApplied(target, 'freeze', 1, 'cryo');
      } else this.emitApplied(target, 'chill', Math.round(st.chill * 100), 'cryo');
      this.updateView(st);
    }
    return true;
  }

  /** 弱點標記：duration 秒內受到的傷害 × vulnerability（取較大值並刷新時間；上限 mark.maxVulnerability）。 */
  applyMark(target: Damageable, vulnerability: number, duration: number): void {
    if (!target.alive || !(duration > 0) || !(vulnerability > 1)) return;
    const st = this.statusOf(target);
    const v = Math.min(this.config.mark.maxVulnerability, vulnerability);
    const fresh = st.markTime <= 0;
    st.markValue = fresh ? v : Math.max(st.markValue, v);
    st.markTime = Math.max(st.markTime, duration);
    this.updateView(st);
    if (fresh) this.emitApplied(target, 'mark', 1, null);
  }

  fixedUpdate(dt: number): void {
    this.step(dt * this.timeScale);
  }

  /** 推進一個固定步（無頭測試直接呼叫）：先處理電弧連鎖，再結算持續傷害與計時。 */
  step(dt: number): void {
    if (!(dt > 0)) return;
    this.time += dt;
    this.processArcs();
    const c = this.config;
    const list = this.active;
    for (let i = 0; i < list.length; ) {
      const st = list[i]!;
      const target = st.target;
      if (!target.alive) {
        if (st.active) this.endAll(st);
        st.clear();
        list[i] = list[list.length - 1]!;
        list.pop();
        continue;
      }
      // 持續傷害：每 tickInterval 結算一次（不足一次的部分留到下一步）。
      if (st.burnCount > 0 || st.corrodeCount > 0) {
        st.tickTimer += dt;
        const tick = Math.max(0.05, c.tickInterval);
        while (st.tickTimer >= tick - 1e-9 && (st.burnCount > 0 || st.corrodeCount > 0) && target.alive) {
          st.tickTimer -= tick;
          if (st.burnCount > 0) {
            const [dmg, n] = stepDotStacks(st.burn, st.burnCount, tick);
            st.burnCount = n;
            if (dmg > 0) this.dealStatus(target, dmg, 'thermal', st.burnSource.source, st.burnSource.weaponId);
            if (n === 0) this.emitEnded(target, 'burn');
          }
          if (st.corrodeCount > 0 && target.alive) {
            const [dmg, n] = stepDotStacks(st.corrode, st.corrodeCount, tick);
            st.corrodeCount = n;
            st.armorShred = n * c.corrode.shredPerStack;
            if (dmg > 0) this.dealStatus(target, dmg, 'corrosive', st.corrodeSource.source, st.corrodeSource.weaponId);
            if (n === 0) this.emitEnded(target, 'corrode');
          }
        }
      }
      // 寒氣、凍結、免疫。
      if (st.frozenTime > 0) {
        st.frozenTime -= dt;
        if (st.frozenTime <= 0) {
          st.frozenTime = 0;
          st.chill = 0;
          st.immunity = c.cryo.immunity;
          this.emitEnded(target, 'freeze');
        }
      } else {
        if (st.immunity > 0) st.immunity = Math.max(0, st.immunity - dt);
        if (st.chill > 0) {
          st.chillIdle += dt;
          if (st.chillIdle > c.cryo.decayDelay) {
            st.chill = Math.max(0, st.chill - c.cryo.decayRate * dt);
            if (st.chill === 0) this.emitEnded(target, 'chill');
          }
        }
      }
      if (st.markTime > 0) {
        st.markTime -= dt;
        if (st.markTime <= 0) {
          st.markTime = 0;
          st.markValue = 1;
          this.emitEnded(target, 'mark');
        }
      }
      if (st.shockTime > 0) st.shockTime = Math.max(0, st.shockTime - dt);
      this.updateView(st);
      if (!st.active) {
        list[i] = list[list.length - 1]!;
        list.pop();
        continue;
      }
      i++;
    }
  }

  /** 清除全部狀態並把亂數回到起始狀態（換關卡、錄影重播的起點：同樣的輸入 → 同樣的觸發）。 */
  clear(): void {
    for (const st of this.active) st.clear();
    this.active.length = 0;
    this.arcCount = 0;
    this.rng.setState(this.rngStart);
  }

  /** 清除一個目標的狀態（目標重置、重生）。 */
  clearTarget(target: Damageable): void {
    const st = this.byTarget.get(target);
    if (!st) return;
    st.clear();
    const i = this.active.indexOf(st);
    if (i >= 0) {
      this.active[i] = this.active[this.active.length - 1]!;
      this.active.pop();
    }
  }

  /** 每個有狀態的目標（特效）。 */
  forEachActive(fn: (st: TargetStatus) => void): void {
    for (const st of this.active) if (st.target.alive) fn(st);
  }

  // ── 內部 ─────────────────────────────────────────────

  private updateView(st: TargetStatus): void {
    const c = this.config;
    st.vulnerability = st.markTime > 0 ? st.markValue : 1;
    st.armorShred = st.corrodeCount * c.corrode.shredPerStack;
    st.speedMult = st.frozenTime > 0 ? 0 : 1 - Math.min(0.95, c.cryo.maxSlow) * st.chill;
  }

  private processArcs(): void {
    const n = this.arcCount;
    if (n === 0) return;
    this.arcCount = 0;
    const c = this.config.arc;
    const find = this.options.findNearby;
    for (let j = 0; j < n; j++) {
      const job = this.arcJobs[j]!;
      const from = job.from;
      job.from = null;
      if (!find || c.jumps <= 0 || !(job.damage > 0)) continue;
      const list = this.nearby;
      list.length = 0;
      const count = find(job.point, c.radius, list);
      // 依距離排序（插入排序；數量很少）。
      const center = this.tmp;
      const dist = (t: Damageable): number => {
        t.getCenter(center);
        return Math.hypot(center.x - job.point.x, center.y - job.point.y, center.z - job.point.z);
      };
      const cand: [Damageable, number][] = [];
      for (let i = 0; i < count; i++) {
        const t = list[i]!;
        if (t === from || !t.alive) continue;
        cand.push([t, dist(t)]);
      }
      cand.sort((a, b) => a[1] - b[1]);
      const jumps = Math.min(cand.length, Math.max(0, Math.floor(c.jumps)));
      for (let k = 0; k < jumps; k++) {
        const t = cand[k]![0];
        if (!t.alive) continue;
        t.getCenter(this.tmpB);
        const ev = this.evArc;
        ev.targetId = t.id;
        Object.assign(ev.from, job.point);
        Object.assign(ev.to, this.tmpB);
        this.options.bus?.emit('status:arc', ev);
        this.stats.arcs++;
        const st = this.statusOf(t);
        st.shockTime = c.shockTime;
        this.dealStatus(t, job.damage, 'arc', job.source, job.weaponId);
      }
    }
  }

  private dealStatus(target: Damageable, amount: number, element: ElementId, source: string, weaponId: string): void {
    if (!target.alive || !(amount > 0)) return;
    const info = this.info;
    const vul = target.status?.vulnerability ?? 1;
    info.amount = amount * vul;
    info.isCrit = false;
    target.getCenter(info.point as Vec3Like);
    Object.assign(info.normal, { x: 0, y: 1, z: 0 });
    Object.assign(info.dir, { x: 0, y: -1, z: 0 });
    info.source = source;
    info.weaponId = weaponId;
    info.isKill = false;
    info.target = target;
    info.zone = 'body';
    info.kind = 'status';
    info.shotId = 0;
    info.distance = 0;
    info.element = element;
    info.layer = null;
    const out = target.applyDamage(info);
    if (out.amount !== undefined) info.amount = out.amount;
    info.layer = out.layer ?? null;
    info.isKill = out.killed;
    this.stats.ticks++;
    this.stats.dotDamage += info.amount;
    this.options.bus?.emit('combat:damage', info);
  }

  private emitApplied(target: Damageable, type: StatusType, stacks: number, element: ElementId | null): void {
    const bus = this.options.bus;
    if (!bus) return;
    const ev = this.evApplied;
    ev.targetId = target.id;
    ev.type = type;
    ev.stacks = stacks;
    ev.element = element;
    target.getCenter(ev.point);
    bus.emit('status:applied', ev);
  }

  private emitEnded(target: Damageable, type: StatusType): void {
    const bus = this.options.bus;
    if (!bus) return;
    const ev = this.evEnded;
    ev.targetId = target.id;
    ev.type = type;
    target.getCenter(ev.point);
    bus.emit('status:ended', ev);
  }

  private endAll(st: TargetStatus): void {
    if (st.burnCount > 0) this.emitEnded(st.target, 'burn');
    if (st.corrodeCount > 0) this.emitEnded(st.target, 'corrode');
    if (st.frozenTime > 0) this.emitEnded(st.target, 'freeze');
  }
}
