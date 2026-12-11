// 決策（M3-01）：分層狀態機 + 位置效用評分。
//
//   calm（平靜）
//     calm.patrol   巡邏：在生成點附近隨機走動、停留。警覺值升高或聽到聲音 → 警戒。
//     calm.alert    警戒：前往可疑位置（聲音或最後已知位置），到了之後原地搜尋 searchTime 秒；沒發現就回到巡邏。
//   combat（交戰；確認玩家後進入，記憶到期回到警戒）
//     combat.engage 交戰：定期以效用評分選位置（偏好距離、視線、側翼、掩體），可以攻擊。
//     combat.cover  找掩體：護盾被打破時去最近的好掩體，停留 coverTime 秒（到位後可以探頭射擊），再回到交戰。
//     combat.retreat 撤退：機體低於 retreatHealth 時（每條命一次）往遠離玩家、有掩體的地方退，之後回到交戰。
//
// M3-02 交戰中的變化（BrainDef 的選填欄位）：
//   chase                直接追向玩家（蟎雷、獵犬），每 repositionMin–Max 秒更新目標點。
//   relocateAfterAttack  每次出手後換到另一個位置（長眼），到位前不攻擊。
//   kiteDistance         玩家太近時往遠離玩家、有掩體的地方退（長眼、織網者），每 2 秒最多一次。
//
// Brain 只決定「要去哪、看哪、能不能攻擊」；移動由 Locomotion、攻擊的時序（預警、連發、冷卻）由 AttackRunner 負責。
// 以思考頻率呼叫 update(dt)（近處 30 Hz、遠處 10 Hz）。
import { HStateMachine, type HState } from '@/ai/brain/StateMachine';
import type { PositionMode } from '@/ai/brain/utility';
import type { EnemyDef } from '@/ai/EnemyDef';
import type { Perception } from '@/ai/perception';
import type { Rng } from '@/core/Rng';
import type { Vec3Like } from '@/physics/Physics';

/** Brain 需要的敵人能力（Enemy 實作；測試可用假的）。 */
export interface BrainHost {
  readonly def: EnemyDef;
  readonly perception: Perception;
  readonly rng: Rng;
  /** 機體比例 0..1。 */
  readonly healthFraction: number;
  /** 移動到 p（combat = 用交戰速度）；回傳是否接受（有路徑）。 */
  moveTo(p: Readonly<Vec3Like>, combat: boolean): boolean;
  stop(): void;
  /** 已到達目標（或沒有目標）。 */
  readonly arrived: boolean;
  /** 選一個巡邏點、交戰位置（寫入 out）；找不到時回傳 false。 */
  pickPatrolPoint(out: Vec3Like): boolean;
  pickCombatPosition(mode: PositionMode, out: Vec3Like): boolean;
  /** 注視點（null = 面向移動方向）。 */
  setFocus(p: Readonly<Vec3Like> | null): void;
  /** 護盾這段時間內被打破過（讀取後清除）。 */
  consumeShieldBroken(): boolean;
  /** 到玩家的距離（m；M3-02 保持距離）。 */
  readonly targetDistance?: number;
  /** 追擊的目標點（看得到時是玩家腳下，否則最後已知位置；M3-02）。 */
  pickChasePoint?(out: Vec3Like): boolean;
  /** 上次讀取後有出手過（讀取後清除；M3-02 射擊後換位）。 */
  consumeAttackReleased?(): boolean;
}

export type BrainStateId = 'calm.patrol' | 'calm.alert' | 'combat.engage' | 'combat.cover' | 'combat.retreat';

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class Brain {
  readonly machine: HStateMachine<Brain>;
  /** 這一輪允許攻擊（AttackRunner 讀取）。 */
  allowAttacks = false;
  /** 目前的移動目標（除錯顯示）。 */
  readonly goal = v3();
  hasGoal = false;
  /** 這條命已經撤退過。 */
  retreated = false;
  private waitTimer = 0;
  private repositionTimer = 0;
  private noLosTime = 0;
  private searchTimer = 0;
  private coverTimer = 0;
  private lookAngle = 0;
  private readonly investigate = v3();
  private readonly look = v3();
  private lastHeard = 1e6;
  /** 射擊後換位中（M3-02）。 */
  relocating = false;
  private relocateTimer = 0;
  private chaseTimer = 0;
  private kiteCooldown = 0;

  constructor(readonly host: BrainHost) {
    this.machine = new HStateMachine<Brain>(this, BRAIN_STATES);
  }

  get state(): string {
    return this.machine.current ?? '';
  }

  /** 開始（生成時）：巡邏。 */
  start(): void {
    this.retreated = false;
    this.machine.go('calm.patrol', true);
  }

  update(dt: number): void {
    this.machine.update(dt);
  }

  // ── 狀態用的小工具 ───────────────────────────────────

  moveTo(p: Readonly<Vec3Like>, combat: boolean): boolean {
    const ok = this.host.moveTo(p, combat);
    if (ok) {
      this.goal.x = p.x;
      this.goal.y = p.y;
      this.goal.z = p.z;
      this.hasGoal = true;
    }
    return ok;
  }

  /** 選交戰位置並前往；失敗時回傳 false（留在原地）。 */
  reposition(mode: PositionMode): boolean {
    const out = this.tmp;
    if (!this.host.pickCombatPosition(mode, out)) return false;
    return this.moveTo(out, true);
  }
  private readonly tmp = v3();

  // 狀態實作（在 BRAIN_STATES 中呼叫）。
  /** @internal */ s = {
    calm: {
      update: (dt: number): void => {
        void dt;
        const p = this.host.perception;
        if (p.detected) this.machine.go('combat.engage');
      },
    },
    patrol: {
      enter: (): void => {
        this.allowAttacks = false;
        this.waitTimer = this.host.rng.range(0.3, 1.5);
        this.lastHeard = this.host.perception.sinceHeard;
        this.host.setFocus(null);
      },
      update: (dt: number): void => {
        const p = this.host.perception;
        if (p.awareness >= 0.5 || (p.hasHeard && p.sinceHeard < this.lastHeard)) {
          this.machine.go('calm.alert');
          return;
        }
        this.lastHeard = p.sinceHeard;
        if (!this.host.arrived) return;
        this.waitTimer -= dt;
        if (this.waitTimer > 0) return;
        const out = this.tmp;
        if (this.host.pickPatrolPoint(out)) this.moveTo(out, false);
        this.waitTimer = this.host.rng.range(1.5, 3.5);
      },
    },
    alert: {
      enter: (): void => {
        this.allowAttacks = false;
        this.pickInvestigate();
        this.searchTimer = this.host.def.brain.searchTime;
        this.lookAngle = 0;
      },
      update: (dt: number): void => {
        const p = this.host.perception;
        // 搜尋途中又聽到聲音或瞥見：位置差很多時改往新的位置。
        if (p.hasHeard && p.sinceHeard < this.lastHeard && dist2(p.heardPos, this.investigate) > 4) this.pickInvestigate();
        this.lastHeard = p.sinceHeard;
        if (!this.host.arrived) {
          this.host.setFocus(this.investigate);
          return;
        }
        // 到了：原地環顧（注視點繞著自己轉）。
        this.lookAngle += dt * 1.6;
        const g = this.hasGoal ? this.goal : this.investigate;
        this.look.x = g.x + Math.sin(this.lookAngle) * 6;
        this.look.y = g.y + 1.2;
        this.look.z = g.z + Math.cos(this.lookAngle) * 6;
        this.host.setFocus(this.look);
        this.searchTimer -= dt;
        if (this.searchTimer <= 0) {
          p.awareness = Math.min(p.awareness, 0.3);
          this.machine.go('calm.patrol');
        }
      },
    },
    combat: {
      enter: (): void => {
        this.noLosTime = 0;
      },
      update: (): void => {
        const h = this.host;
        const p = h.perception;
        if (!p.detected) {
          this.machine.go('calm.alert');
          return;
        }
        h.setFocus(p.lastKnown);
        const r = h.def.brain.retreatHealth;
        if (r > 0 && !this.retreated && h.healthFraction <= r && !this.machine.isIn('combat.retreat')) {
          this.retreated = true;
          this.machine.go('combat.retreat');
        }
      },
    },
    engage: {
      enter: (): void => {
        this.repositionTimer = 0;
        this.noLosTime = 0;
        this.chaseTimer = 0;
        this.relocating = false;
      },
      update: (dt: number): void => {
        const h = this.host;
        const b = h.def.brain;
        this.allowAttacks = true;
        if (h.consumeShieldBroken() && b.coverOnShieldBreak && b.coverWeight > 0) {
          this.machine.go('combat.cover');
          return;
        }
        this.kiteCooldown -= dt;
        // 射擊後換位（長眼）：到位或 5 秒前不攻擊。
        if (b.relocateAfterAttack && (h.consumeAttackReleased?.() ?? false)) {
          this.relocating = this.reposition('relocate');
          this.relocateTimer = 0;
        }
        if (this.relocating) {
          this.allowAttacks = false;
          this.relocateTimer += dt;
          if (this.relocateTimer > 0.2 && (h.arrived || this.relocateTimer > 5)) {
            this.relocating = false;
            this.repositionTimer = h.rng.range(b.repositionMin, Math.max(b.repositionMin, b.repositionMax));
          }
          return;
        }
        // 追擊（蟎雷、獵犬）：直接朝玩家衝。
        if (b.chase && h.pickChasePoint) {
          this.chaseTimer -= dt;
          if (this.chaseTimer <= 0 || h.arrived) {
            const out = this.tmp;
            if (h.pickChasePoint(out)) this.moveTo(out, true);
            this.chaseTimer = h.rng.range(b.repositionMin, Math.max(b.repositionMin, b.repositionMax));
          }
          return;
        }
        // 保持距離（長眼、織網者）：玩家太近就退開。
        const kite = b.kiteDistance ?? 0;
        if (kite > 0 && this.kiteCooldown <= 0 && (h.targetDistance ?? Infinity) < kite) {
          this.kiteCooldown = 2;
          if (this.reposition('retreat')) {
            this.repositionTimer = h.rng.range(b.repositionMin, Math.max(b.repositionMin, b.repositionMax));
            return;
          }
        }
        this.noLosTime = h.perception.canSee ? 0 : this.noLosTime + dt;
        this.repositionTimer -= dt;
        if (this.repositionTimer <= 0 || (this.noLosTime > 1.5 && h.arrived)) {
          this.reposition('attack');
          this.repositionTimer = h.rng.range(b.repositionMin, Math.max(b.repositionMin, b.repositionMax));
          this.noLosTime = 0;
        }
      },
    },
    cover: {
      enter: (): void => {
        this.allowAttacks = false;
        this.coverTimer = 0;
        if (!this.reposition('cover')) this.machine.go('combat.engage');
      },
      update: (dt: number): void => {
        const h = this.host;
        // 到位後可以探頭射擊；停留 coverTime 秒後回到交戰（最多 8 秒，避免卡住）。
        this.allowAttacks = h.arrived;
        if (h.arrived) this.coverTimer += dt;
        if (this.coverTimer >= h.def.brain.coverTime || this.machine.stateTime > 8) this.machine.go('combat.engage');
      },
    },
    retreat: {
      enter: (): void => {
        this.allowAttacks = false;
        if (!this.reposition('retreat')) this.machine.go('combat.engage');
      },
      update: (): void => {
        if (this.host.arrived || this.machine.stateTime > 6) this.machine.go('combat.engage');
      },
    },
  };

  private pickInvestigate(): void {
    const p = this.host.perception;
    const src = p.hasHeard && (!p.hasLastKnown || p.sinceHeard <= p.sinceSeen) ? p.heardPos : p.hasLastKnown ? p.lastKnown : null;
    if (!src) return;
    this.investigate.x = src.x;
    this.investigate.y = src.y;
    this.investigate.z = src.z;
    this.moveTo(this.investigate, false);
    this.searchTimer = this.host.def.brain.searchTime;
  }
}

function dist2(a: Readonly<Vec3Like>, b: Readonly<Vec3Like>): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}

const BRAIN_STATES: readonly HState<Brain>[] = [
  { id: 'calm', update: (b, dt) => b.s.calm.update(dt) },
  { id: 'calm.patrol', parent: 'calm', enter: (b) => b.s.patrol.enter(), update: (b, dt) => b.s.patrol.update(dt) },
  { id: 'calm.alert', parent: 'calm', enter: (b) => b.s.alert.enter(), update: (b, dt) => b.s.alert.update(dt) },
  { id: 'combat', enter: (b) => b.s.combat.enter(), update: (b) => b.s.combat.update() },
  { id: 'combat.engage', parent: 'combat', enter: (b) => b.s.engage.enter(), update: (b, dt) => b.s.engage.update(dt) },
  { id: 'combat.cover', parent: 'combat', enter: (b) => b.s.cover.enter(), update: (b, dt) => b.s.cover.update(dt) },
  { id: 'combat.retreat', parent: 'combat', enter: (b) => b.s.retreat.enter(), update: (b) => b.s.retreat.update() },
];

/** 狀態的中文名稱（除錯顯示）。 */
export const BRAIN_STATE_NAMES: Readonly<Record<string, string>> = {
  'calm.patrol': '巡邏',
  'calm.alert': '警戒',
  'combat.engage': '交戰',
  'combat.cover': '找掩體',
  'combat.retreat': '撤退',
};
