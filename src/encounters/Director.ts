// 遭遇戰導演（M3-03）：依強度曲線（增壓 → 高峰 → 喘息）控制波次節奏、限制同時的壓力上限。純邏輯（不碰物理與渲染），可以無頭測試。
//
// - 每個計畫中的生成（PlannedSpawn）有狀態：queued（排隊）→ released（交給生成器，預警中）→ alive → dead；
//   生成器找不到安全的位置或被活躍上限拒絕時 failed → 回到 queued，retryDelay 秒後再試。
// - 壓力 = released + alive 的威脅值總和（加上分裂子體 × splitThreatMult）。只在 pressure + cost ≤ 上限（或場上沒有敵人）時放出下一個，
//   兩次放出之間至少 spawnInterval × 0.7–1.3 秒。
// - 波次觸發：start（開始後 value 秒）、timer（上一波開始後 value 秒）、killPercent（之前各波的擊毀比例 ≥ value）；依序開始。
// - 節奏：build（可以放出）→ 強度 ≥ peakIntensity 進入 peak（仍可放出）→ peakHold 秒後 relax（停止放出、新的波次也等待）
//   → 至少 minRest 秒且強度 ≤ relaxIntensity（或 maxRest 秒）回到 build。某一波全部擊毀、還有下一波時也進入 relax（至少 waveRest 秒）。
// - 強度：見 encounters.ts 的 DirectorConfig（壓力、玩家受傷速率、擊毀速率，平滑）。
// - 全部波次開始、沒有排隊或場上的敵人時 cleared。
import { Rng } from '@/core/Rng';
import type { EncounterPlan, PlannedSpawn } from '@/encounters/budget';
import { DIRECTOR_CONFIG, DIRECTOR_PROFILES, type DirectorConfig, type DirectorProfile } from '@/encounters/encounters';

export type SpawnState = 'queued' | 'released' | 'alive' | 'dead';
export type DirectorPhase = 'build' | 'peak' | 'relax';

export interface DirectorSpawn {
  readonly plan: PlannedSpawn;
  readonly wave: number;
  /** 在計畫中的序號（全遭遇戰）。 */
  readonly index: number;
  state: SpawnState;
  /** 生成後的敵人 id。 */
  enemyId: string;
  /** 失敗後再試的倒數（s）。 */
  retry: number;
}

/** 導演對外的通知（EncounterSystem 實作；測試用假的）。 */
export interface DirectorHost {
  /** 放出一個生成（開始預警）；回傳 false = 現在不行（沒有安全的位置、預警數已滿），稍後再試。 */
  release(spawn: DirectorSpawn): boolean;
  onWave?(index: number, count: number): void;
  onPhase?(phase: DirectorPhase): void;
  onCleared?(): void;
}

export interface DirectorOptions {
  profile?: DirectorProfile;
  config?: DirectorConfig;
  /** 壓力上限倍率（難度表）。 */
  pressureMult?: number;
}

export class Director {
  readonly spawns: DirectorSpawn[] = [];
  readonly profile: DirectorProfile;
  readonly config: DirectorConfig;
  readonly cap: number;
  time = 0;
  phase: DirectorPhase = 'build';
  phaseTime = 0;
  intensity = 0;
  /** 已開始的波數。 */
  wavesStarted = 0;
  readonly waveStartTime: number[];
  cleared = false;
  /** 統計。 */
  readonly stats = { released: 0, spawned: 0, killed: 0, failed: 0, peaks: 0, rests: 0, extras: 0, maxPressure: 0, maxAlive: 0 };
  /** 強度的歷史（每 0.25 s 一筆；測試與調參面板）。 */
  readonly history: { t: number; intensity: number; pressure: number; phase: DirectorPhase }[] = [];
  private cooldown = 0;
  private damageAcc = 0;
  private killAcc = 0;
  private restMin = 0;
  private sampleTimer = 0;
  private readonly extras = new Map<string, number>();
  private readonly rng: Rng;
  private readonly byEnemy = new Map<string, DirectorSpawn>();

  constructor(
    readonly plan: EncounterPlan,
    private readonly host: DirectorHost,
    opts: DirectorOptions = {},
  ) {
    this.profile = opts.profile ?? DIRECTOR_PROFILES[plan.def.intensity];
    this.config = opts.config ?? DIRECTOR_CONFIG;
    this.cap = Math.max(0.5, this.profile.pressureCap * Math.max(0.1, opts.pressureMult ?? 1));
    this.rng = new Rng((plan.seed ^ 0x9e3779b9) >>> 0);
    let n = 0;
    for (const w of plan.waves) for (const s of w.spawns) this.spawns.push({ plan: s, wave: w.index, index: n++, state: 'queued', enemyId: '', retry: 0 });
    this.waveStartTime = plan.waves.map(() => -1);
  }

  get waveCount(): number {
    return this.plan.waves.length;
  }

  /** 目前的壓力（預警中 + 場上的威脅值）。 */
  get pressure(): number {
    let p = 0;
    for (const s of this.spawns) if (s.state === 'released' || s.state === 'alive') p += s.plan.cost;
    for (const c of this.extras.values()) p += c;
    return p;
  }

  /** 場上（存活）的敵人數（含分裂子體）。 */
  get aliveCount(): number {
    let n = this.extras.size;
    for (const s of this.spawns) if (s.state === 'alive') n++;
    return n;
  }

  /** 還沒擊毀的敵人數（排隊 + 預警 + 場上 + 分裂子體）。 */
  get remaining(): number {
    let n = this.extras.size;
    for (const s of this.spawns) if (s.state !== 'dead' && this.waveStarted(s.wave)) n++;
    return n;
  }

  waveStarted(i: number): boolean {
    return i < this.wavesStarted;
  }

  /** 某些波的擊毀比例（dead ÷ 計畫數；沒有敵人時為 1）。 */
  killFraction(upToWave: number): number {
    let total = 0;
    let dead = 0;
    for (const s of this.spawns) {
      if (s.wave >= upToWave) continue;
      total++;
      if (s.state === 'dead') dead++;
    }
    return total > 0 ? dead / total : 1;
  }

  // ── 通知 ───────────────────────────────────────────

  /** 生成完成（預警結束、敵人出現）。 */
  onSpawned(spawn: DirectorSpawn, enemyId: string): void {
    if (spawn.state !== 'released') return;
    spawn.state = 'alive';
    spawn.enemyId = enemyId;
    this.byEnemy.set(enemyId, spawn);
    this.stats.spawned++;
  }

  /** 生成失敗（預警中被拒絕）：回到排隊。 */
  onFailed(spawn: DirectorSpawn): void {
    if (spawn.state !== 'released') return;
    spawn.state = 'queued';
    spawn.retry = this.config.retryDelay;
    this.stats.failed++;
  }

  /** 敵人被擊毀或移除。 */
  onKilled(enemyId: string): boolean {
    const x = this.extras.get(enemyId);
    if (x !== undefined) {
      this.extras.delete(enemyId);
      this.killAcc += 1;
      return true;
    }
    const s = this.byEnemy.get(enemyId);
    if (!s || s.state !== 'alive') return false;
    s.state = 'dead';
    this.byEnemy.delete(enemyId);
    this.stats.killed++;
    this.killAcc += 1;
    this.checkWaveDone(s.wave);
    return true;
  }

  /** 計畫外的敵人（分裂子體）：計入壓力，擊毀前不算 cleared。 */
  addExtra(enemyId: string, threat: number): void {
    this.extras.set(enemyId, Math.max(0, threat) * this.config.splitThreatMult);
    this.stats.extras++;
  }

  /** 玩家受到傷害（強度用）。 */
  onPlayerDamaged(amount: number): void {
    if (amount > 0) this.damageAcc += amount;
  }

  /** 這個敵人屬於這場遭遇戰。 */
  owns(enemyId: string): boolean {
    return this.byEnemy.has(enemyId) || this.extras.has(enemyId);
  }

  // ── 更新 ───────────────────────────────────────────

  update(dt: number): void {
    if (this.cleared || !(dt > 0)) return;
    this.time += dt;
    this.phaseTime += dt;
    this.updateIntensity(dt);
    this.updatePhase();
    this.updateWaves();
    this.releaseNext(dt);
    const p = this.pressure;
    if (p > this.stats.maxPressure) this.stats.maxPressure = p;
    const alive = this.aliveCount;
    if (alive > this.stats.maxAlive) this.stats.maxAlive = alive;
    this.sampleTimer -= dt;
    if (this.sampleTimer <= 0) {
      this.sampleTimer += 0.25;
      this.history.push({ t: this.time, intensity: this.intensity, pressure: p, phase: this.phase });
      if (this.history.length > 2400) this.history.splice(0, this.history.length - 2400);
    }
    if (this.wavesStarted >= this.waveCount && this.extras.size === 0 && this.spawns.every((s) => s.state === 'dead')) {
      this.cleared = true;
      this.host.onCleared?.();
    }
  }

  /** 目標強度（未平滑）。 */
  targetIntensity(): number {
    const c = this.config;
    const mem = Math.max(0.1, c.memory);
    const dmgRate = this.damageAcc / mem;
    const killRate = this.killAcc / mem;
    const v =
      c.pressureWeight * Math.min(1.2, this.pressure / this.cap) +
      c.damageWeight * Math.min(1, dmgRate / Math.max(1e-3, c.damageRef)) +
      c.killWeight * Math.min(1, killRate / Math.max(1e-3, c.killRef));
    return Math.max(0, Math.min(1, v));
  }

  private updateIntensity(dt: number): void {
    const c = this.config;
    const decay = Math.exp(-dt / Math.max(0.1, c.memory));
    this.damageAcc *= decay;
    this.killAcc *= decay;
    const target = this.targetIntensity();
    const tau = target > this.intensity ? c.riseTime : c.fallTime;
    this.intensity += (target - this.intensity) * (1 - Math.exp(-dt / Math.max(0.01, tau)));
  }

  private setPhase(p: DirectorPhase): void {
    if (this.phase === p) return;
    this.phase = p;
    this.phaseTime = 0;
    if (p === 'peak') this.stats.peaks++;
    if (p === 'relax') this.stats.rests++;
    this.host.onPhase?.(p);
  }

  private updatePhase(): void {
    const pr = this.profile;
    if (this.phase === 'build') {
      if (this.intensity >= pr.peakIntensity) this.setPhase('peak');
    } else if (this.phase === 'peak') {
      if (this.phaseTime >= pr.peakHold) {
        this.restMin = pr.minRest;
        this.setPhase('relax');
      }
    } else if (this.phaseTime >= Math.max(pr.maxRest, this.restMin) || (this.phaseTime >= this.restMin && this.intensity <= pr.relaxIntensity)) {
      this.setPhase('build');
    }
  }

  /** 某一波全部擊毀：還有下一波就進入喘息。 */
  private checkWaveDone(wave: number): void {
    if (wave + 1 >= this.waveCount) return;
    for (const s of this.spawns) if (s.wave <= wave && s.state !== 'dead') return;
    // 之前的波都清空了：喘息。
    this.restMin = Math.max(this.profile.waveRest, this.phase === 'relax' ? this.restMin : 0);
    if (this.phase === 'relax') this.phaseTime = Math.min(this.phaseTime, 0);
    else this.setPhase('relax');
  }

  private updateWaves(): void {
    while (this.wavesStarted < this.waveCount) {
      const i = this.wavesStarted;
      const w = this.plan.waves[i]!.def;
      let ready: boolean;
      if (w.trigger === 'start') ready = this.time >= w.value;
      else if (w.trigger === 'timer') ready = this.time - (i > 0 ? this.waveStartTime[i - 1]! : 0) >= w.value;
      else ready = this.killFraction(i) >= w.value - 1e-9;
      // 喘息中不開始新的一波（第一波除外）。
      if (!ready || (i > 0 && this.phase === 'relax')) return;
      this.waveStartTime[i] = this.time;
      this.wavesStarted++;
      this.host.onWave?.(i, this.plan.waves[i]!.spawns.length);
    }
  }

  private releaseNext(dt: number): void {
    this.cooldown -= dt;
    for (const s of this.spawns) if (s.retry > 0) s.retry -= dt;
    if (this.phase === 'relax' || this.cooldown > 0) return;
    const pressure = this.pressure;
    for (const s of this.spawns) {
      if (s.state !== 'queued' || !this.waveStarted(s.wave) || s.retry > 0) continue;
      if (pressure > 1e-6 && pressure + s.plan.cost > this.cap + 1e-6) return;
      s.state = 'released';
      if (!this.host.release(s)) {
        s.state = 'queued';
        s.retry = this.config.retryDelay;
        this.stats.failed++;
        return;
      }
      this.stats.released++;
      this.cooldown = this.profile.spawnInterval * this.rng.range(0.7, 1.3);
      return;
    }
  }
}
