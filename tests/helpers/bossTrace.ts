// 一整場 Boss 戰的逐步紀錄（M7-15）：固定種子、固定的玩家走位與傷害，把每一步的玩法狀態滾成雜湊。
// 用途：改外觀前後（或有沒有外觀）跑同一場，逐步相同 = 外觀沒有碰到玩法、也沒有多抽遊戲亂數。
import { createHash } from 'node:crypto';
import type { BossDef } from '@/boss/BossDef';
import { BossRecords } from '@/boss/records';
import { BossSystem, type BossGuard, type BossPlayerPort } from '@/boss/BossSystem';
import { createDamageInfo, type Damageable } from '@/combat/Damage';
import { PLAYER_HEALTH_CONFIG, PlayerHealth } from '@/combat/PlayerHealth';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { BOSS_ARENA } from '@/world/levels/BossArena';

const DT = 1 / 120;

export interface BossTraceHooks {
  /** 開戰前（system 已建立、還沒開始）。 */
  setup?(sys: BossSystem, bus: EventBus<GameEvents>): void;
  /** 每兩步一個畫面（60 fps）。 */
  frame?(sys: BossSystem, time: number, dt: number): void;
}

/** 跑一場（每階段 fightSeconds 秒 + 演出），回傳每 60 步一個雜湊與最後的雜湊。 */
export function bossTrace(def: BossDef, seed: number, hooks: BossTraceHooks = {}, fightSeconds = 26): string[] {
  const bus = new EventBus<GameEvents>();
  const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG, invulnerable: true } });
  const feet = { x: BOSS_ARENA.center[0] + 14, y: 0, z: BOSS_ARENA.center[1] as number };
  const prev = { ...feet };
  const port: BossPlayerPort = { feet, prevFeet: prev, radius: 0.35, height: 1.8, grounded: true, alive: true, target: health as unknown as Damageable, impulse: () => {} };
  const log: string[] = [];
  const guards: (BossGuard & { alive: boolean })[] = [];
  const sys = new BossSystem({
    def,
    arena: BOSS_ARENA,
    bus,
    getPlayer: () => port,
    world: {
      spawnGuard: (id, at, difficulty) => {
        const g = { alive: true, killSelf: () => void (g.alive = false) };
        guards.push(g);
        log.push(`guard ${id} ${at.x} ${at.y} ${at.z} ${difficulty}`);
        return g;
      },
      fireBolt: (_s, origin, dir, speed, damage) => void log.push(`bolt ${origin.x} ${origin.y} ${origin.z} ${dir.x} ${dir.y} ${dir.z} ${speed} ${damage}`),
    },
    records: new BossRecords(),
    onVictory: (ctx) => log.push(`victory ${ctx.time}`),
    config: { enabled: true, difficulty: 0, immortal: false, passive: false, leaveGrace: 3 },
    seed,
    now: () => 1_700_000_000_000,
  });
  for (const name of ['boss:start', 'boss:phase', 'boss:defeated', 'boss:end', 'boss:core', 'boss:enrage', 'boss:barrier', 'boss:attack', 'boss:missile'] as const) {
    bus.on(name, (e: unknown) => log.push(`${name} ${JSON.stringify(e)}`));
  }
  hooks.setup?.(sys, bus);
  const out: string[] = [];
  let h = createHash('sha256');
  let step = 0;
  let time = 0;
  const V = { x: 0, y: 0, z: 0 };
  const tick = (): void => {
    // 走位：繞場心轉，每 1.7 s 跳一次。
    const a = time * 0.35;
    Object.assign(prev, feet);
    const r = 14 + 4 * Math.sin(time * 0.23);
    const j = (time % 1.7) / 0.6;
    feet.x = BOSS_ARENA.center[0] + Math.cos(a) * r;
    feet.z = BOSS_ARENA.center[1] + Math.sin(a) * r;
    feet.y = j < 1 ? 1.4 * 4 * j * (1 - j) : 0;
    (port as { grounded: boolean }).grounded = j >= 1;
    sys.fixedUpdate(DT);
    time += DT;
    const b = sys.boss;
    h.update(JSON.stringify([b.state, b.phaseIndex, b.core, b.stateTime, b.position, b.spin, b.open01, b.emitters01, b.defense.shield, b.defense.armor, b.hull, b.coreCenter(V), sys.lasers.stage, sys.lasers.angle, sys.arcs.stage, sys.missiles.missiles.map((m) => [m.alive, m.position]), sys.icefall.drops.map((d) => [d.pos, d.left]), sys.stats, log]));
    log.length = 0;
    if (++step % 60 === 0) {
      out.push(h.digest('hex').slice(0, 12));
      h = createHash('sha256').update(out[out.length - 1]!);
    }
    if (step % 2 === 0) hooks.frame?.(sys, time, DT * 2);
  };
  const run = (s: number): void => {
    for (let n = Math.round(s / DT); n > 0; n--) tick();
  };
  const hit = (amount: number): void => {
    const i = createDamageInfo();
    i.amount = amount;
    i.zone = 'body';
    sys.boss.coreCenter(i.point);
    sys.boss.applyDamage(i);
  };
  sys.start();
  run(def.intro.duration + 0.1);
  for (let p = 0; p < def.phases.length; p++) {
    for (let k = 0; k < 4; k++) {
      run(fightSeconds / 4);
      hit(sys.boss.maxHull * 0.02);
    }
    if (p < def.phases.length - 1) {
      sys.boss.forcePhaseClear();
      run(def.transition.duration + 0.1);
    }
  }
  sys.boss.hull = sys.boss.maxHull * def.enrage.hullFraction * 1.001;
  hit(sys.boss.maxHull);
  run(def.death.duration + 0.5);
  out.push(h.digest('hex').slice(0, 12), sys.state);
  return out;
}
