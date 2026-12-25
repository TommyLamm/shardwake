// 遭遇戰系統（M3-03，GameSystem 'encounters'，order ai 之前）：把預算分配（budget）、導演（Director）、安全生成點（spawnPoints）
// 接到 EnemyManager。
//
// - start(def, 難度, 種子)：分配預算 → 建立導演；導演放出的生成先找安全的位置並預警 warnTime 秒（傳送閃光／空投艙，
//   畫在 EnemyManager 的預警層），時間到才 EnemyManager.spawn（難度、精英詞綴、標籤 = 遭遇戰 id）。
// - 擊毀與移除（enemy:killed／enemy:removed）回報導演；分裂子體（同標籤、不是自己生成的）當作計畫外的敵人計入壓力。
// - 玩家受傷（player:damaged）計入強度；強度每 0.25 s 發一次 encounter:intensity（M5-06 的音樂使用），結束時發 0。
// - 全部擊毀（cleared）：在最後擊毀的位置發放獎勵（onReward → LootSpawner.drop，帶難度與等級加成）。
// - stop()：移除這場遭遇戰的敵人與預警（重新開始訓練、離開關卡時）。
import RAPIER from '@dimforge/rapier3d-compat';
import { difficultyTier } from '@/ai/difficulty';
import type { EnemyDef } from '@/ai/EnemyDef';
import { enemyDefById } from '@/ai/enemies/roster';
import type { EnemyManager } from '@/ai/EnemyManager';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { planEncounter, type EncounterPlan } from '@/encounters/budget';
import { Director, type DirectorPhase, type DirectorSpawn } from '@/encounters/Director';
import { enemyThreat, type EncounterDef, type EncounterRewards, type SpawnMethod } from '@/encounters/EncounterDef';
import { DIRECTOR_CONFIG, DIRECTOR_PROFILES, SPAWN_RULES, type DirectorConfig, type DirectorProfile, type SpawnRules } from '@/encounters/encounters';
import { pickSpawnPoint, type SpawnArea, type SpawnEnv, type SpawnViewer } from '@/encounters/spawnPoints';
import type { EncounterIntensity } from '@/encounters/EncounterDef';

export interface EncounterRewardContext {
  difficulty: number;
  levelBonus: number;
}

export interface EncounterSystemOptions {
  manager: EnemyManager;
  bus?: EventBus<GameEvents>;
  physics?: Physics | null;
  getPlayer: () => SpawnViewer | null;
  /** 目前關卡的遭遇戰區域（null = 不能開始）。 */
  getArea: () => SpawnArea | null;
  onReward?: (rewards: Readonly<EncounterRewards>, at: Readonly<Vec3Like>, ctx: Readonly<EncounterRewardContext>) => void;
  rules?: SpawnRules;
  config?: DirectorConfig;
  profiles?: Record<EncounterIntensity, DirectorProfile>;
}

interface Pending {
  spawn: DirectorSpawn;
  def: EnemyDef;
  method: SpawnMethod;
  readonly pos: Vec3Like;
  /** 地面圈的高度（飛行敵人畫在下方地面）。 */
  floorY: number;
  t: number;
  duration: number;
}

/** HUD 讀取的狀態（每個固定步更新）。 */
export interface EncounterHudState {
  active: boolean;
  name: string;
  difficulty: string;
  wave: number;
  waves: number;
  remaining: number;
  phase: DirectorPhase | 'idle';
  intensity: number;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class EncounterSystem implements GameSystem {
  readonly name = 'encounters';
  readonly order = SystemOrder.ai - 10;
  readonly rules: SpawnRules;
  readonly config: DirectorConfig;
  readonly profiles: Record<EncounterIntensity, DirectorProfile>;
  director: Director | null = null;
  plan: EncounterPlan | null = null;
  readonly pending: Pending[] = [];
  readonly hud: EncounterHudState = { active: false, name: '', difficulty: '', wave: 0, waves: 0, remaining: 0, phase: 'idle', intensity: 0 };
  /** 最近一場的結果（監看、瀏覽器檢查）。 */
  last: { id: string; result: 'cleared' | 'stopped'; time: number; kills: number; elites: number; maxAlive: number; maxPressure: number } | null = null;
  /** 累計（監看）：可見備案生成、生成被拒。 */
  readonly stats = { visibleSpawns: 0, hiddenSpawns: 0, rejected: 0, warnings: 0 };
  private tag = '';
  private difficulty = 0;
  private rng = new Rng(1);
  private spawningOwn = false;
  private intensityTimer = 0;
  private readonly lastKill = v3();
  private hasLastKill = false;
  private kills = 0;
  private eliteKills = 0;
  /** 從什麼時候開始找不到看不見的生成點（null = 最近一次有找到）；等滿 visibleFallbackTime 才允許可見備案。 */
  private hiddenMissSince: number | null = null;
  private readonly offs: (() => void)[] = [];
  private readonly reserved: Vec3Like[] = [];
  private readonly balls = new Map<number, RAPIER.Ball>();
  private readonly snapTmp = v3();
  private readonly top = v3();
  private readonly mid = v3();
  private readonly ground = v3();
  private readonly evIntensity: GameEvents['encounter:intensity'] = { intensity: 0, pressure: 0, cap: 0, phase: 'idle' };
  private readonly evWarn: GameEvents['encounter:spawnWarn'] = { method: 'warp', defId: '', elite: false, duration: 0, position: v3() };
  private readonly evSpawn: GameEvents['encounter:spawn'] = { method: 'warp', enemyId: '', defId: '', elite: false, position: v3() };
  private readonly env: SpawnEnv;

  constructor(private readonly options: EncounterSystemOptions) {
    this.rules = options.rules ?? SPAWN_RULES;
    this.config = options.config ?? DIRECTOR_CONFIG;
    this.profiles = options.profiles ?? DIRECTOR_PROFILES;
    const m = options.manager;
    this.env = {
      player: null,
      lineOfSight: m.lineOfSight,
      snapGround: (p) => {
        const nav = m.nav;
        if (!nav.available || !nav.closestPoint(p, this.snapTmp)) return false;
        if (Math.hypot(this.snapTmp.x - p.x, this.snapTmp.z - p.z) > 1.2) return false;
        p.x = this.snapTmp.x;
        p.y = this.snapTmp.y - nav.config.cellHeight;
        p.z = this.snapTmp.z;
        return true;
      },
      clearAir: (p, r) => {
        const ph = options.physics;
        if (!ph) return true;
        const key = Math.round((r + 0.3) * 20);
        let ball = this.balls.get(key);
        if (!ball) this.balls.set(key, (ball = new RAPIER.Ball(key / 20)));
        return ph.overlap(ball, p, QueryMask.world, undefined, null, 1) === 0;
      },
      reserved: this.reserved,
    };
    m.telegraphHooks.push(this.drawWarnings);
    const bus = options.bus;
    if (bus) {
      this.offs.push(
        bus.on('enemy:killed', (e) => {
          const d = this.director;
          if (!d || !d.owns(e.id)) return;
          if (d.onKilled(e.id)) {
            this.kills++;
            if (m.get(e.id)?.isElite) this.eliteKills++;
            this.lastKill.x = e.point.x;
            this.lastKill.y = e.point.y;
            this.lastKill.z = e.point.z;
            this.hasLastKill = true;
          }
        }),
        bus.on('enemy:removed', (e) => {
          const d = this.director;
          if (d && d.owns(e.id)) d.onKilled(e.id);
        }),
        bus.on('enemy:spawned', (e) => {
          const d = this.director;
          if (!d || this.spawningOwn) return;
          const en = m.get(e.id);
          if (en && en.tag === this.tag && this.tag !== '') d.addExtra(e.id, enemyThreat(en.def.id));
        }),
        bus.on('player:damaged', (e) => {
          if (!e.blocked) this.director?.onPlayerDamaged(e.shieldDamage + e.healthDamage);
        }),
        bus.on('level:unloaded', () => this.stop()),
      );
    }
  }

  get active(): boolean {
    return this.director !== null;
  }

  /** 開始一場遭遇戰（已有進行中的會先停止）。回傳預算分配結果；沒有區域時回傳 null。 */
  start(def: EncounterDef, difficulty: number, seed = (Date.now() >>> 0) ^ 0x5eed): EncounterPlan | null {
    this.stop();
    const area = this.options.getArea();
    if (!area) return null;
    const plan = planEncounter(def, difficulty, seed);
    this.plan = plan;
    this.difficulty = plan.difficulty;
    this.tag = `encounter:${def.id}:${plan.seed}`;
    this.rng = new Rng((plan.seed ^ 0xa5a5a5a5) >>> 0);
    this.kills = 0;
    this.eliteKills = 0;
    this.hasLastKill = false;
    this.intensityTimer = 0;
    this.hiddenMissSince = null;
    const tier = difficultyTier(plan.difficulty);
    this.director = new Director(plan, {
      release: (s) => this.release(s),
      onWave: (index, count) => this.options.bus?.emit('encounter:wave', { id: def.id, index, total: plan.waves.length, count }),
      onPhase: (phase) => this.options.bus?.emit('encounter:phase', { id: def.id, phase }),
      onCleared: () => this.finish('cleared'),
    }, { profile: this.profiles[def.intensity], config: this.config, pressureMult: tier?.pressure ?? 1 });
    const h = this.hud;
    h.active = true;
    h.name = def.name;
    h.difficulty = tier?.name ?? '';
    h.waves = plan.waves.length;
    h.wave = 0;
    h.remaining = plan.enemies;
    h.phase = 'build';
    h.intensity = 0;
    this.options.bus?.emit('encounter:start', { id: def.id, name: def.name, difficulty: plan.difficulty, waves: plan.waves.length, enemies: plan.enemies, seed: plan.seed });
    return plan;
  }

  /** 停止並移除這場遭遇戰的敵人與預警。 */
  stop(): void {
    if (!this.director) return;
    const d = this.director;
    this.finish('stopped');
    const m = this.options.manager;
    for (let i = m.enemies.length - 1; i >= 0; i--) {
      const e = m.enemies[i]!;
      if (e.tag === this.tag || d.owns(e.id)) m.remove(e);
    }
  }

  private finish(result: 'cleared' | 'stopped'): void {
    const d = this.director;
    const plan = this.plan;
    if (!d || !plan) return;
    this.last = { id: plan.def.id, result, time: d.time, kills: this.kills, elites: this.eliteKills, maxAlive: d.stats.maxAlive, maxPressure: d.stats.maxPressure };
    // 獎勵：全部擊毀且至少擊毀一個（被調參面板清除而結束的不給）。
    if (result === 'cleared' && this.kills > 0 && this.options.onReward && plan.def.rewards.rolls > 0) {
      const at = this.hasLastKill ? this.lastKill : this.areaCenter();
      this.options.onReward(plan.def.rewards, at, { difficulty: plan.difficulty, levelBonus: difficultyTier(plan.difficulty)?.levelBonus ?? 0 });
    }
    this.director = null;
    this.pending.length = 0;
    this.reserved.length = 0;
    const h = this.hud;
    h.active = false;
    h.phase = 'idle';
    h.intensity = 0;
    h.remaining = 0;
    const ev = this.evIntensity;
    ev.intensity = 0;
    ev.pressure = 0;
    ev.cap = 0;
    ev.phase = 'idle';
    this.options.bus?.emit('encounter:intensity', ev);
    this.options.bus?.emit('encounter:end', { id: plan.def.id, result, time: d.time, kills: this.kills, elites: this.eliteKills });
  }

  private areaCenter(): Vec3Like {
    const a = this.options.getArea();
    return { x: a?.center[0] ?? 0, y: (a?.y ?? 0) + 1, z: a?.center[1] ?? 0 };
  }

  /** 導演放出一個生成：找安全的位置並開始預警。 */
  private release(s: DirectorSpawn): boolean {
    const d = this.director;
    const area = this.options.getArea();
    const def = enemyDefById(s.plan.defId);
    if (!d || !area || !def) return false;
    if (this.pending.length >= this.rules.maxWarnings) return false;
    const m = this.options.manager;
    if (m.count + this.pending.length >= m.config.maxActive) {
      this.stats.rejected++;
      return false;
    }
    this.env.player = this.options.getPlayer();
    const allowVisible = this.hiddenMissSince !== null && d.time - this.hiddenMissSince >= this.rules.visibleFallbackTime;
    const wave = this.plan!.waves[s.wave]!.def;
    const pos = v3();
    const flying = def.locomotion === 'flying';
    const pick = pickSpawnPoint(this.rng, area, wave.spawnPoints, flying, def.movement.radius, this.env, this.rules, allowVisible, pos);
    if (pick !== 'hidden') this.hiddenMissSince ??= d.time;
    if (!pick) {
      this.stats.rejected++;
      return false;
    }
    if (pick === 'visible') this.stats.visibleSpawns++;
    else {
      this.stats.hiddenSpawns++;
      this.hiddenMissSince = null;
    }
    const p: Pending = { spawn: s, def, method: wave.method, pos, floorY: flying ? area.y : pos.y, t: this.rules.warnTime, duration: this.rules.warnTime };
    this.pending.push(p);
    this.reserved.push(pos);
    this.stats.warnings++;
    const ev = this.evWarn;
    ev.method = p.method;
    ev.defId = def.id;
    ev.elite = s.plan.elite !== null;
    ev.duration = p.duration;
    copy(ev.position, pos);
    this.options.bus?.emit('encounter:spawnWarn', ev);
    return true;
  }

  /** 世界時間倍率（M5-02 時間緩流；1 = 正常）。只縮放這個系統，固定步長與玩家不變。 */
  timeScale = 1;

  fixedUpdate(dt: number): void {
    dt *= this.timeScale;
    const d = this.director;
    if (!d) return;
    // 預警結束 → 生成。
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      p.t -= dt;
      if (p.t > 0) continue;
      this.pending.splice(i, 1);
      const r = this.reserved.indexOf(p.pos);
      if (r >= 0) this.reserved.splice(r, 1);
      this.spawningOwn = true;
      const e = this.options.manager.spawn(p.def, p.pos, { difficulty: this.difficulty, elite: p.spawn.plan.elite, tag: this.tag });
      this.spawningOwn = false;
      if (!e) {
        d.onFailed(p.spawn);
        continue;
      }
      d.onSpawned(p.spawn, e.id);
      const ev = this.evSpawn;
      ev.method = p.method;
      ev.enemyId = e.id;
      ev.defId = p.def.id;
      ev.elite = e.isElite;
      copy(ev.position, e.position);
      this.options.bus?.emit('encounter:spawn', ev);
    }
    d.update(dt);
    if (!this.director) return; // cleared（finish 已處理）
    const h = this.hud;
    h.wave = d.wavesStarted;
    h.remaining = d.remaining;
    h.phase = d.phase;
    h.intensity = d.intensity;
    this.intensityTimer -= dt;
    if (this.intensityTimer <= 0) {
      this.intensityTimer += 1 / Math.max(0.5, this.config.intensityHz);
      const ev = this.evIntensity;
      ev.intensity = d.intensity;
      ev.pressure = d.pressure;
      ev.cap = d.cap;
      ev.phase = d.phase;
      this.options.bus?.emit('encounter:intensity', ev);
    }
  }

  /** 生成預警的外觀（EnemyManager 的預警層）：傳送閃光 = 地面圈 + 光球 + 升起的光柱；空投艙 = 地面圈 + 從天而降的光束。 */
  private readonly drawWarnings = (tg: TelegraphVisuals, time: number): void => {
    const r = this.rules;
    for (const p of this.pending) {
      const prog = 1 - Math.max(0, p.t) / Math.max(0.05, p.duration);
      // M7-14：從石板升起（飛行：從傳送環落下）的石像，預警結束時剛好站好。
      this.options.manager.visuals?.rise(p.def, p.pos, prog, Math.min(3, p.spawn.plan.elite?.length ?? 0));
      const color = p.method === 'pod' ? r.podColor : r.warpColor;
      const g = this.ground;
      g.x = p.pos.x;
      g.y = p.floorY;
      g.z = p.pos.z;
      const radius = Math.max(r.markerRadius, p.def.movement.radius * 1.6) * (p.spawn.plan.elite ? 1.3 : 1);
      tg.ground(g, radius, prog, color, time);
      if (p.method === 'pod') {
        const t = this.top;
        t.x = p.pos.x;
        t.y = p.pos.y + r.podHeight * (1 - prog * 0.85);
        t.z = p.pos.z;
        tg.laser(t, p.pos, prog, prog > 0.7, color, time, r.beamWidthMult);
      } else {
        // 傳送閃光：光球 + 從地面升起的光柱（遠處也看得到）。
        const c = this.mid;
        c.x = p.pos.x;
        c.y = p.def.locomotion === 'flying' ? p.pos.y : p.pos.y + p.def.movement.centerY;
        c.z = p.pos.z;
        tg.charge(c, prog, color, time, 2.2 + p.def.movement.radius);
        const t = this.top;
        t.x = p.pos.x;
        t.y = Math.max(c.y, p.floorY + r.warpColumnHeight * (0.35 + 0.65 * prog));
        t.z = p.pos.z;
        tg.laser(g, t, prog, prog > 0.7, color, time, r.beamWidthMult);
      }
    }
  };

  dispose(): void {
    this.stop();
    const hooks = this.options.manager.telegraphHooks;
    const i = hooks.indexOf(this.drawWarnings);
    if (i >= 0) hooks.splice(i, 1);
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}
