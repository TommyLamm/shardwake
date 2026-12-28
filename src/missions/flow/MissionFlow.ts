// 任務狀態機（M4-05）：出發 → 進行 → 撤離 → 結算（失敗與放棄也進結算）。純邏輯：外部世界（遭遇戰、敵人、Boss、閘門、玩家）以
// MissionWorld 介面注入，事件由 setup.ts 轉進來，可在 Node 測試裡完整跑一個任務。
//
// 狀態：
//   idle     不在任務中（錨點站、訓練場）。
//   deploy   已從任務終端出發，正在載入任務地圖（SceneFlow）。
//   active   主要目標或 Boss 戰進行中。
//   extract  目標完成，前往撤離點（站在範圍內 extractHold 秒）。
//   failed   失敗（重生用完、限時到了），debriefDelay 秒後進結算。
//   debrief  結算畫面（結果固定，不再改變）；回到錨點站後 idle。
//
// 目標順序：主要目標（殲滅／上傳防守／回收晶核／刺殺精英；「Boss 戰」類型沒有主要目標）→ Boss 戰 → 撤離。
// - Boss 大門的閘門在 Boss 戰階段打開。玩家站上競技場地板 bossStartDelay 秒後 Boss 甦醒（難度 = 任務難度）。
// - 遭遇戰：進入有遭遇戰的房間（房間邊界往內 encounterInset）時自動開始；一次一場；清光的房間不再觸發。
// - 死亡：每個任務 respawns 次重生（在最後到達的檢查點；Boss 戰中在競技場入口），用完再死 = 失敗。
//   死亡時進行中的房間遭遇戰停止（房間回到未清除，再進去重新開始）、上傳暫停（進度保留）、攜帶的晶核回到原位、刺殺目標移除（再進房間重新出現）。
// - 結算：完成才有經驗與晶幣（rewards.ts）；失敗與放棄沒有完成獎勵，任務中拾取的物品與晶幣照常保留。
import { t, type StringKey } from '@/i18n';
import type { Vec3Like } from '@/physics/Physics';
import { nearestCheckpoint, type Checkpoint, type Vec3Tuple } from '@/world/LevelData';
import type { Mission } from '@/missions/generator';
import { MISSION_FLOW_CONFIG, cloneSelection, type MissionFlowConfig, type MissionSelection, type ObjectiveKind } from '@/missions/flow/config';
import type { MissionPlan } from '@/missions/flow/plan';
import { computeReward, type MissionResult, type RewardBreakdown } from '@/missions/flow/rewards';

export type FlowState = 'idle' | 'deploy' | 'active' | 'extract' | 'failed' | 'debrief';
export type StageKind = 'primary' | 'boss' | 'extract';
export type FailReason = 'deaths' | 'time';
export type MessageTone = 'good' | 'warn' | undefined;

export interface MissionPlayer {
  readonly pos: Readonly<Vec3Like>;
  readonly alive: boolean;
}

/** 外部世界（setup.ts 接到遊戲；測試用假的）。 */
export interface MissionWorld {
  player(): MissionPlayer | null;
  /** 開始房間的遭遇戰（uplink = 上傳防守的計時波次）；失敗回傳 false。 */
  startEncounter(room: number, kind: 'room' | 'uplink'): boolean;
  stopEncounter(): void;
  /** 生成刺殺目標（回傳敵人 id；失敗 null）、移除敵人。 */
  spawnTarget(pos: Readonly<Vec3Tuple>): string | null;
  removeEnemy(id: string): void;
  /** 攜帶的晶核數（移動受限）。 */
  setCarry(n: number): void;
  /** Boss 大門的閘門。 */
  setGate(open: boolean): void;
  /** Boss：開始（任務難度）、停止、玩家是否站在競技場地板上。 */
  startBoss(difficulty: number): boolean;
  stopBoss(): void;
  onArenaFloor(p: Readonly<Vec3Like>): boolean;
  /** 上傳完成的獎勵掉落（房間遭遇戰的獎勵）。 */
  uplinkReward?(room: number): void;
  message(key: StringKey, params?: Readonly<Record<string, string | number>>, tone?: MessageTone): void;
}

export interface PickupEntry {
  kind: string;
  name: string;
  rarity: string | null;
  amount: number;
}

export interface RunStats {
  time: number;
  kills: number;
  hits: number;
  crits: number;
  deaths: number;
  respawnsUsed: number;
  credits: number;
  pickups: PickupEntry[];
  bossDefeated: boolean;
  bossTime: number;
}

export interface CoreState {
  id: string;
  room: number;
  pos: Vec3Tuple;
  state: 'ground' | 'carried' | 'deposited';
}

export interface DebriefData {
  result: MissionResult;
  reason: FailReason | null;
  seedText: string;
  selection: MissionSelection;
  stats: RunStats;
  reward: RewardBreakdown;
  headshotRate: number;
}

export interface CompassMarker {
  kind: 'objective' | 'boss' | 'extract' | 'core' | 'collector' | 'target' | 'uplink';
  pos: Vec3Tuple;
}

export interface ObjectiveLine {
  key: StringKey;
  params: Record<string, string | number>;
  done: boolean;
  active: boolean;
}

function dist2d(a: Readonly<Vec3Like>, b: readonly [number, number, number]): number {
  return Math.hypot(a.x - b[0], a.z - b[2]);
}

export class MissionRun {
  readonly stages: StageKind[];
  stage = 0;
  readonly stats: RunStats = { time: 0, kills: 0, hits: 0, crits: 0, deaths: 0, respawnsUsed: 0, credits: 0, pickups: [], bossDefeated: false, bossTime: 0 };
  respawnsLeft: number;
  /** 清光的房間（遭遇戰）。 */
  readonly cleared = new Set<number>();
  /** 目前的房間遭遇戰（null = 沒有）。 */
  encounterRoom: number | null = null;
  encounterKind: 'room' | 'uplink' | null = null;
  /** 上傳：idle → running → done；progress 秒。 */
  uplinkState: 'idle' | 'running' | 'done' = 'idle';
  uplinkProgress = 0;
  uplinkInside = false;
  readonly cores: CoreState[];
  /** 刺殺目標的敵人 id（null = 還沒生成）。 */
  targetId: string | null = null;
  targetKilled = false;
  bossTimer = 0;
  bossActive = false;
  extractProgress = 0;
  gateOpen = false;
  /** 最後到達的檢查點。 */
  checkpoint: Checkpoint | null = null;
  room: number | null = null;
  inArena = false;
  result: MissionResult | null = null;
  reason: FailReason | null = null;
  endTimer = 0;
  debrief: DebriefData | null = null;

  constructor(
    readonly mission: Mission,
    readonly plan: MissionPlan,
    readonly selection: MissionSelection,
    readonly cfg: MissionFlowConfig,
  ) {
    this.stages = selection.objective === 'boss' || cfg.debugSkipPrimary ? ['boss', 'extract'] : ['primary', 'boss', 'extract'];
    this.respawnsLeft = Math.max(0, Math.round(cfg.respawns));
    this.cores = plan.cores.map((c) => ({ id: c.id, room: c.room, pos: c.pos, state: 'ground' }));
  }

  get stageKind(): StageKind {
    return this.stages[Math.min(this.stage, this.stages.length - 1)]!;
  }

  get objective(): ObjectiveKind {
    return this.selection.objective;
  }

  get carried(): number {
    let n = 0;
    for (const c of this.cores) if (c.state === 'carried') n++;
    return n;
  }

  get deposited(): number {
    let n = 0;
    for (const c of this.cores) if (c.state === 'deposited') n++;
    return n;
  }

  get timeLimit(): number | null {
    return this.selection.modifiers.includes('timeLimit') ? this.cfg.modifiers.timeLimit.seconds : null;
  }

  /** 主要目標的進度（目前、總數）。 */
  primaryProgress(): { current: number; total: number } {
    const p = this.plan;
    switch (this.objective) {
      case 'exterminate':
        return { current: p.combatRooms.filter((r) => this.cleared.has(r)).length, total: p.combatRooms.length };
      case 'uplink':
        return { current: Math.min(100, Math.floor((this.uplinkProgress / Math.max(1e-3, this.cfg.uplink.duration)) * 100)), total: 100 };
      case 'cores':
        return { current: this.deposited, total: this.cores.length };
      case 'assassinate':
        return { current: this.targetKilled ? 1 : 0, total: 1 };
      case 'boss':
        return { current: 1, total: 1 };
    }
  }

  primaryDone(): boolean {
    const pr = this.primaryProgress();
    if (this.objective === 'uplink') return this.uplinkState === 'done';
    return pr.current >= pr.total;
  }
}

export interface MissionFlowOptions {
  world: MissionWorld;
  config?: MissionFlowConfig;
  /** 結果確定（結算前）：發放獎勵、存檔。 */
  onResult?: (run: MissionRun, data: DebriefData) => void;
  /** 完成一個階段（M5-01：階段目標的經驗）：primary 主要目標、boss 守門者。 */
  onStage?: (run: MissionRun, stage: 'primary' | 'boss') => void;
  /** 任務中由玩家擊毀一個敵人（M5-01：擊毀經驗）。 */
  onKill?: (run: MissionRun, enemyId: string) => void;
  /** 獎勵的額外倍率（M5-03 深潛的層數；省略 = 1）。 */
  rewardScale?: (run: MissionRun) => number;
  /** 進入結算（顯示畫面）。 */
  onDebrief?: (run: MissionRun, data: DebriefData) => void;
}

export class MissionFlow {
  state: FlowState = 'idle';
  run: MissionRun | null = null;
  /** 出發中的選擇（deploy 期間；任務地圖載入後 arrive）。 */
  pending: { seed: number; selection: MissionSelection } | null = null;
  readonly cfg: MissionFlowConfig;

  constructor(private readonly o: MissionFlowOptions) {
    this.cfg = o.config ?? MISSION_FLOW_CONFIG;
  }

  get active(): boolean {
    return this.state === 'active' || this.state === 'extract' || this.state === 'failed';
  }

  /** 進行中（結果還沒確定；可以放棄）。 */
  get inProgress(): boolean {
    return (this.state === 'active' || this.state === 'extract') && !this.run?.result;
  }

  // ── 流程 ─────────────────────────────────────────────

  /** 任務終端出發：記下選擇，等任務地圖載入（arrive）。 */
  deploy(seed: number, selection: MissionSelection): void {
    this.end();
    this.pending = { seed: seed >>> 0, selection: cloneSelection(selection) };
    this.state = 'deploy';
  }

  /** 任務地圖載入完成：開始任務。 */
  arrive(mission: Mission, plan: MissionPlan, selection?: MissionSelection): MissionRun {
    const sel = cloneSelection(selection ?? this.pending?.selection ?? { biome: mission.biome, difficulty: mission.difficulty, objective: plan.objective, modifiers: [] });
    this.pending = null;
    const run = new MissionRun(mission, plan, sel, this.cfg);
    this.run = run;
    this.state = 'active';
    const w = this.o.world;
    w.setCarry(0);
    run.gateOpen = run.stageKind === 'boss';
    w.setGate(run.gateOpen);
    const start = mission.data.spawnPoints[0];
    run.checkpoint = start ? { id: 'start', pos: [...start.pos], yaw: start.yaw } : null;
    w.message(`mission.msg.start.${sel.objective}` as StringKey, {}, undefined);
    return run;
  }

  /** 載入失敗等：回到 idle（不結算）。 */
  cancelDeploy(): void {
    if (this.state === 'deploy') {
      this.pending = null;
      this.state = 'idle';
    }
  }

  /** 放棄任務（暫停選單）：沒有完成獎勵，直接結算。 */
  abandon(): boolean {
    const run = this.run;
    if (!run || !this.inProgress) return false;
    this.cleanupWorld(run);
    this.finish(run, 'abandoned', null);
    this.enterDebrief(run);
    return true;
  }

  /** 離開任務地圖（回到錨點站、重新開始）：結束（不結算）。 */
  end(): void {
    const run = this.run;
    if (run && this.state !== 'debrief' && this.state !== 'idle') this.cleanupWorld(run);
    this.run = null;
    this.pending = null;
    this.state = 'idle';
    this.o.world.setCarry(0);
  }

  // ── 每步 ─────────────────────────────────────────────

  step(dt: number): void {
    const run = this.run;
    if (!run) return;
    if (this.state === 'failed' || (this.state === 'extract' && run.result)) {
      run.endTimer += dt;
      if (run.endTimer >= this.cfg.debriefDelay) this.enterDebrief(run);
      return;
    }
    if (!this.inProgress) return;
    const w = this.o.world;
    run.stats.time += dt;
    const limit = run.timeLimit;
    if (limit !== null && run.stats.time >= limit) {
      this.fail(run, 'time');
      return;
    }
    const pl = w.player();
    const alive = Boolean(pl && pl.alive);
    if (pl && alive) this.track(run, pl.pos);
    // 遭遇戰自動開始。
    if (alive && pl && this.cfg.autoEncounters && run.encounterRoom === null) {
      const room = this.roomAt(pl.pos, this.cfg.encounterInset);
      if (room !== null && this.canStartRoomEncounter(run, room) && w.startEncounter(room, 'room')) {
        run.encounterRoom = room;
        run.encounterKind = 'room';
      }
    }
    switch (run.stageKind) {
      case 'primary':
        this.stepPrimary(run, pl, alive, dt);
        if (run.primaryDone()) this.advance(run);
        break;
      case 'boss':
        if (!run.bossActive && alive && pl && w.onArenaFloor(pl.pos)) {
          run.bossTimer += dt;
          if (run.bossTimer >= this.cfg.bossStartDelay && w.startBoss(run.selection.difficulty)) {
            run.bossActive = true;
            run.bossTimer = 0;
          }
        } else if (!run.bossActive) run.bossTimer = 0;
        break;
      case 'extract': {
        const inside = alive && pl !== null && dist2d(pl.pos, run.plan.extract) <= this.cfg.extractRadius && Math.abs(pl.pos.y - run.plan.extract[1]) < 3;
        if (inside) run.extractProgress += dt;
        else run.extractProgress = Math.max(0, run.extractProgress - dt * 2);
        if (run.extractProgress >= this.cfg.extractHold) {
          this.finish(run, 'success', null);
          w.message('mission.msg.extracted', {}, 'good');
        }
        break;
      }
    }
  }

  private stepPrimary(run: MissionRun, pl: MissionPlayer | null, alive: boolean, dt: number): void {
    const w = this.o.world;
    const p = run.plan;
    switch (run.objective) {
      case 'uplink': {
        if (run.uplinkState !== 'running' || !p.uplink) break;
        const u = this.cfg.uplink;
        const inside = alive && pl !== null && dist2d(pl.pos, p.uplink.pos) <= u.radius && Math.abs(pl.pos.y - p.uplink.pos[1]) <= u.heightTolerance;
        run.uplinkInside = inside;
        if (inside) run.uplinkProgress = Math.min(u.duration, run.uplinkProgress + dt);
        if (run.uplinkProgress >= u.duration) {
          run.uplinkState = 'done';
          if (run.encounterKind === 'uplink') {
            w.stopEncounter();
            run.encounterRoom = null;
            run.encounterKind = null;
          }
          run.cleared.add(p.uplink.room);
          w.uplinkReward?.(p.uplink.room);
          w.message('mission.msg.uplinkDone', {}, 'good');
        }
        break;
      }
      case 'cores': {
        if (!alive || !pl || !p.collector || run.carried === 0) break;
        if (dist2d(pl.pos, p.collector) <= this.cfg.cores.depositRadius && Math.abs(pl.pos.y - p.collector[1]) < 3) {
          let n = 0;
          for (const c of run.cores) {
            if (c.state === 'carried') {
              c.state = 'deposited';
              n++;
            }
          }
          w.setCarry(0);
          w.message('mission.msg.coresDeposited', { n, done: run.deposited, total: run.cores.length }, 'good');
        }
        break;
      }
      case 'assassinate': {
        if (!p.target || run.targetKilled || run.targetId !== null || !alive || !pl) break;
        if (run.room === p.target.room) {
          run.targetId = w.spawnTarget(p.target.pos);
          if (run.targetId) w.message('mission.msg.targetSpotted', {}, 'warn');
        }
        break;
      }
      default:
        break;
    }
  }

  /** 下一個階段。 */
  private advance(run: MissionRun): void {
    const w = this.o.world;
    const done = run.stageKind;
    if (done === 'primary' || done === 'boss') this.o.onStage?.(run, done);
    run.stage++;
    if (run.stageKind === 'boss') {
      run.gateOpen = true;
      w.setGate(true);
      w.message('mission.msg.gateOpen', {}, 'good');
    } else if (run.stageKind === 'extract') {
      this.state = 'extract';
      w.message('mission.msg.extract', { seconds: this.cfg.extractHold }, 'good');
    }
  }

  /** 玩家位置：房間與檢查點。 */
  private track(run: MissionRun, p: Readonly<Vec3Like>): void {
    const room = this.roomAt(p, 0);
    const arena = run.plan.arena.bounds;
    const inArena = p.x >= arena.min[0] && p.x <= arena.max[0] && p.z >= arena.min[2] && p.z <= arena.max[2] && p.y >= arena.min[1] - 2;
    if (inArena && !run.inArena) run.checkpoint = { ...run.plan.arena.checkpoint, pos: [...run.plan.arena.checkpoint.pos] };
    run.inArena = inArena;
    if (room === run.room) return;
    run.room = room;
    if (room === null) return;
    if (!run.gateOpen && room === run.plan.antechamber) this.o.world.message('mission.msg.gateLocked', {}, 'warn');
    // 進入房間：這個房間最靠近玩家的檢查點（RoomKit 在每個連接點內側 3 m 放一個，就是剛走進來的門）。
    const prefix = `r${room}-`;
    let best: Checkpoint | null = null;
    let bd = Infinity;
    for (const c of run.mission.data.checkpoints) {
      if (!c.id.startsWith(prefix) || c.respawn === false) continue;
      const d = dist2d(p, c.pos);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    if (best) run.checkpoint = best;
  }

  /** p 所在的房間（房間的世界 AABB 往內縮 inset；不在任何房間內 null）。 */
  roomAt(p: Readonly<Vec3Like>, inset: number): number | null {
    const run = this.run;
    if (!run) return null;
    for (const r of run.mission.layout.rooms) {
      const b = r.bounds;
      if (p.x >= b.min[0] + inset && p.x <= b.max[0] - inset && p.y >= b.min[1] - 1 && p.y <= b.max[1] && p.z >= b.min[2] + inset && p.z <= b.max[2] - inset) return r.index;
    }
    return null;
  }

  private canStartRoomEncounter(run: MissionRun, room: number): boolean {
    if (run.cleared.has(room)) return false;
    if (run.plan.uplink && run.plan.uplink.room === room && run.objective === 'uplink') return false;
    return run.mission.content.encounters.some((e) => e.room === room);
  }

  // ── 事件 ─────────────────────────────────────────────

  /** 上傳信標長按：開始上傳防守。 */
  activateUplink(): boolean {
    const run = this.run;
    const w = this.o.world;
    if (!run || run.stageKind !== 'primary' || run.objective !== 'uplink' || run.uplinkState !== 'idle' || !run.plan.uplink) return false;
    if (run.encounterRoom !== null) {
      w.message(run.encounterRoom === run.plan.uplink.room ? 'mission.msg.uplinkBusy' : 'mission.msg.uplinkElsewhere', {}, 'warn');
      return false;
    }
    if (!w.startEncounter(run.plan.uplink.room, 'uplink')) return false;
    run.encounterRoom = run.plan.uplink.room;
    run.encounterKind = 'uplink';
    run.uplinkState = 'running';
    w.message('mission.msg.uplinkStart', {}, 'warn');
    return true;
  }

  /** 拾取晶核。 */
  pickCore(id: string): boolean {
    const run = this.run;
    if (!run || run.stageKind !== 'primary' || run.objective !== 'cores') return false;
    const c = run.cores.find((x) => x.id === id);
    if (!c || c.state !== 'ground') return false;
    c.state = 'carried';
    this.o.world.setCarry(run.carried);
    this.o.world.message('mission.msg.corePicked', { n: run.carried }, undefined);
    return true;
  }

  encounterEnded(result: 'cleared' | 'stopped'): void {
    const run = this.run;
    if (!run || run.encounterRoom === null) return;
    const room = run.encounterRoom;
    const kind = run.encounterKind;
    run.encounterRoom = null;
    run.encounterKind = null;
    if (result !== 'cleared') return;
    if (kind === 'room') {
      run.cleared.add(room);
      if (run.objective === 'exterminate' && run.stageKind === 'primary' && run.plan.combatRooms.includes(room)) {
        const pr = run.primaryProgress();
        this.o.world.message('mission.msg.roomCleared', { done: pr.current, total: pr.total }, 'good');
      }
    }
    // 上傳的波次打完但進度還沒滿：繼續站在範圍內（沒有新的敵人）。
  }

  enemyKilled(id: string, byPlayer: boolean): void {
    const run = this.run;
    if (!run || !this.active) return;
    if (byPlayer) {
      run.stats.kills++;
      if (this.inProgress) this.o.onKill?.(run, id);
    }
    if (run.targetId === id) {
      run.targetId = null;
      run.targetKilled = true;
      this.o.world.message('mission.msg.targetDown', {}, 'good');
    }
  }

  enemyRemoved(id: string): void {
    const run = this.run;
    if (run && run.targetId === id && !run.targetKilled) run.targetId = null;
  }

  bossEnded(result: 'victory' | 'failed' | 'stopped', time: number): void {
    const run = this.run;
    if (!run) return;
    run.bossActive = false;
    run.bossTimer = 0;
    if (result === 'victory' && run.stageKind === 'boss' && this.inProgress) {
      run.stats.bossDefeated = true;
      run.stats.bossTime = time;
      this.advance(run);
    }
  }

  playerDied(): void {
    const run = this.run;
    if (!run || !this.inProgress) return;
    run.stats.deaths++;
    const w = this.o.world;
    if (run.encounterRoom !== null) {
      w.stopEncounter();
      run.encounterRoom = null;
      run.encounterKind = null;
    }
    if (run.uplinkState === 'running') run.uplinkState = 'idle';
    if (run.carried > 0) {
      for (const c of run.cores) if (c.state === 'carried') c.state = 'ground';
      w.setCarry(0);
      w.message('mission.msg.coresLost', {}, 'warn');
    }
    if (run.targetId) {
      w.removeEnemy(run.targetId);
      run.targetId = null;
    }
    run.bossTimer = 0;
    // 撤離途中死亡仍回檢查點，但不再消耗戰鬥重生次數或折減獎勵。
    if (this.state === 'extract') return;
    if (run.respawnsLeft > 0) {
      run.respawnsLeft--;
      run.stats.respawnsUsed++;
      w.message('mission.msg.respawn', { n: run.respawnsLeft }, 'warn');
    } else this.fail(run, 'deaths');
  }

  hit(hits: number, crits: number): void {
    const run = this.run;
    if (!run || !this.active) return;
    run.stats.hits += hits;
    run.stats.crits += crits;
  }

  pickup(e: PickupEntry): void {
    const run = this.run;
    if (!run || !this.active) return;
    if (e.kind === 'credits') run.stats.credits += e.amount;
    if (e.kind === 'weapon' || e.kind === 'module') run.stats.pickups.push({ ...e });
  }

  /** 重生地點（任務中：最後到達的檢查點；null = 用關卡預設）。 */
  respawnPoint(): Checkpoint | null {
    return this.run && this.active ? this.run.checkpoint : null;
  }

  /**
   * 掉進墜落區時的重生地點：目前房間裡最近的檢查點，競技場內一律是競技場入口（null = 用關卡預設）。
   * 不能直接用整張地圖最近的檢查點：競技場邊緣可能離別的房間比較近，玩家會被送出競技場，Boss 戰因此取消、Boss 回滿血（M5-08）。
   */
  fallRespawnPoint(p: Readonly<Vec3Like>): Checkpoint | null {
    const cp = this.respawnPoint();
    const prefix = cp ? /^r\d+-/.exec(cp.id)?.[0] : undefined;
    if (!cp || !prefix) return cp;
    return nearestCheckpoint({ checkpoints: this.run!.mission.data.checkpoints.filter((c) => c.id.startsWith(prefix)) }, p) ?? cp;
  }

  // ── 結果 ─────────────────────────────────────────────

  private fail(run: MissionRun, reason: FailReason): void {
    if (run.result) return;
    this.cleanupWorld(run);
    this.finish(run, 'failed', reason);
    this.state = 'failed';
    this.o.world.message(reason === 'time' ? 'mission.msg.failedTime' : 'mission.msg.failedDeaths', {}, 'warn');
  }

  private finish(run: MissionRun, result: MissionResult, reason: FailReason | null): void {
    run.result = result;
    run.reason = reason;
    run.endTimer = 0;
    const s = run.stats;
    const reward = computeReward(run.selection, { result, kills: s.kills, respawnsUsed: s.respawnsUsed, bossDefeated: s.bossDefeated, depthMult: this.o.rewardScale?.(run) ?? 1 }, this.cfg);
    run.debrief = {
      result,
      reason,
      seedText: run.mission.seedText,
      selection: cloneSelection(run.selection),
      stats: { ...s, pickups: s.pickups.map((p) => ({ ...p })) },
      reward,
      headshotRate: s.hits > 0 ? s.crits / s.hits : 0,
    };
    this.o.onResult?.(run, run.debrief);
  }

  private enterDebrief(run: MissionRun): void {
    if (this.state === 'debrief' || !run.debrief) return;
    this.state = 'debrief';
    this.o.onDebrief?.(run, run.debrief);
  }

  /** 結束時清掉世界裡的任務狀態（遭遇戰、目標、攜帶、Boss）。 */
  private cleanupWorld(run: MissionRun): void {
    const w = this.o.world;
    if (run.encounterRoom !== null) {
      w.stopEncounter();
      run.encounterRoom = null;
      run.encounterKind = null;
    }
    if (run.targetId) {
      w.removeEnemy(run.targetId);
      run.targetId = null;
    }
    if (run.bossActive) {
      w.stopBoss();
      run.bossActive = false;
    }
    w.setCarry(0);
  }

  // ── HUD ─────────────────────────────────────────────

  /** 目標清單（HUD 右上）。 */
  objectiveLines(): ObjectiveLine[] {
    const run = this.run;
    if (!run) return [];
    const lines: ObjectiveLine[] = [];
    run.stages.forEach((st, i) => {
      const done = i < run.stage || (st === 'extract' && run.result === 'success');
      const active = i === run.stage && !run.result;
      if (st === 'primary') {
        const pr = run.primaryProgress();
        const extra: Record<string, string | number> = { done: pr.current, total: pr.total };
        let key = `mission.obj.${run.objective}` as StringKey;
        if (run.objective === 'uplink' && run.uplinkState === 'idle') key = run.uplinkProgress > 0 ? 'mission.obj.uplinkResume' : 'mission.obj.uplinkIdle';
        if (run.objective === 'uplink' && run.uplinkState === 'running' && !run.uplinkInside) key = 'mission.obj.uplinkOutside';
        if (run.objective === 'uplink' && done) key = 'mission.msg.uplinkDone';
        if (run.objective === 'cores') extra.carried = run.carried;
        lines.push({ key, params: extra, done, active });
      } else if (st === 'boss') {
        lines.push({ key: run.gateOpen ? 'mission.obj.boss' : 'mission.obj.bossLocked', params: { boss: t(`mission.boss.${run.mission.biome}` as StringKey) }, done, active });
      } else {
        lines.push({ key: 'mission.obj.extract', params: { seconds: this.cfg.extractHold, pct: Math.floor((run.extractProgress / Math.max(1e-3, this.cfg.extractHold)) * 100) }, done, active });
      }
    });
    return lines;
  }

  /** 羅盤標記（目前階段的目標位置）。 */
  markers(out: CompassMarker[] = []): CompassMarker[] {
    out.length = 0;
    const run = this.run;
    if (!run || !this.inProgress) return out;
    const p = run.plan;
    const roomCenter = (i: number): Vec3Tuple => {
      const b = run.mission.layout.rooms[i]!.bounds;
      return [(b.min[0] + b.max[0]) / 2, b.min[1] + 1, (b.min[2] + b.max[2]) / 2];
    };
    switch (run.stageKind) {
      case 'primary':
        switch (run.objective) {
          case 'exterminate': {
            const next = p.combatRooms.find((r) => !run.cleared.has(r));
            if (next !== undefined) out.push({ kind: 'objective', pos: roomCenter(next) });
            break;
          }
          case 'uplink':
            if (p.uplink) out.push({ kind: 'uplink', pos: p.uplink.pos });
            break;
          case 'cores':
            for (const c of run.cores) if (c.state === 'ground') out.push({ kind: 'core', pos: c.pos });
            if (run.carried > 0 && p.collector) out.push({ kind: 'collector', pos: p.collector });
            break;
          case 'assassinate':
            if (p.target) out.push({ kind: 'target', pos: p.target.pos });
            break;
          default:
            break;
        }
        break;
      case 'boss': {
        const c = p.arena.geometry.center;
        out.push({ kind: 'boss', pos: [c[0], p.arena.geometry.floorY, c[1]] });
        break;
      }
      case 'extract':
        out.push({ kind: 'extract', pos: p.extract });
        break;
    }
    return out;
  }
}
