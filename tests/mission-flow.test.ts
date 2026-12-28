// M4-05：任務流程——目標擺放（多種子、可重現）、狀態機（5 種目標、重生與失敗、放棄、限時、撤離、結算）、修飾詞與獎勵、
// 種子序列（Rng，不用 Math.random）、任務紀錄的存檔欄位（舊存檔相容、不認得的欄位保留、往返）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateMission, type Mission } from '@/missions/generator';
import { MISSION_FLOW_CONFIG, MODIFIER_IDS, OBJECTIVE_KINDS, modifierBonus, type MissionFlowConfig, type MissionSelection, type ObjectiveKind } from '@/missions/flow/config';
import { MissionFlow, type DebriefData, type MissionWorld } from '@/missions/flow/MissionFlow';
import { coreClear, planMission } from '@/missions/flow/plan';
import { MISSION_SEED_ORIGIN, MissionProgress, missionsParticipant, sanitizeSelection } from '@/missions/flow/progress';
import { computeReward, estimateReward } from '@/missions/flow/rewards';
import { createSaveData, parseSave, serializeSave } from '@/save';
import { nearestCheckpoint, type Vec3Tuple } from '@/world/LevelData';

const cfg = (): MissionFlowConfig => JSON.parse(JSON.stringify(MISSION_FLOW_CONFIG)) as MissionFlowConfig;
const sel = (objective: ObjectiveKind, patch: Partial<MissionSelection> = {}): MissionSelection => ({ biome: 'skyCity', difficulty: 0, objective, modifiers: [], ...patch });

const missions = new Map<number, Mission>();
function mission(seed: number): Mission {
  let m = missions.get(seed);
  if (!m) {
    m = generateMission(seed);
    missions.set(seed, m);
  }
  return m;
}

const inBox = (p: readonly number[], b: { min: readonly number[]; max: readonly number[] }, pad = 0.01): boolean =>
  p[0]! >= b.min[0]! - pad && p[0]! <= b.max[0]! + pad && p[2]! >= b.min[2]! - pad && p[2]! <= b.max[2]! + pad;

describe('目標擺放（planMission）', () => {
  it.each([
    [0, [94, 0, 70]], [28, [180, 0, -35]], [49, [58, 0, -53]], [55, [-73, 3, 21]],
  ] as [number, Vec3Tuple][])('種子 %i 排除舊版埋入牆柱的回收點', (seed, buried) => {
    const m = mission(seed);
    expect(coreClear(m, buried)).toBe(false);
    const { cores } = planMission(m, 'cores');
    expect(cores.map(c => c.pos)).not.toContainEqual(buried);
    expect(cores.every(c => coreClear(m, c.pos))).toBe(true);
  });

  it('100 個種子 × 5 種目標都能擺放，位置合理', { timeout: 120_000 }, () => {
    for (let seed = 0; seed < 100 * 73; seed += 73) {
      const m = mission(seed);
      for (const k of OBJECTIVE_KINDS) {
        const p = planMission(m, k);
        expect(p.combatRooms.length, `${seed} ${k}`).toBeGreaterThan(0);
        expect(inBox(p.extract, p.arena.bounds), `${seed} 撤離點在競技場內`).toBe(true);
        const rooms = m.layout.rooms;
        if (k === 'uplink') {
          expect(p.uplink).not.toBeNull();
          expect(p.combatRooms).toContain(p.uplink!.room);
          expect(inBox(p.uplink!.pos, rooms[p.uplink!.room]!.bounds), `${seed} 信標在房間內`).toBe(true);
        }
        if (k === 'cores') {
          expect(p.cores.length).toBe(MISSION_FLOW_CONFIG.cores.count);
          expect(new Set(p.cores.map((c) => c.id)).size).toBe(p.cores.length);
          for (const c of p.cores) {
            expect(m.layout.mainPath).toContain(c.room);
            expect(coreClear(m, c.pos), String(seed)).toBe(true);
            expect(inBox(c.pos, rooms[c.room]!.bounds), `${seed} 晶核在房間內`).toBe(true);
          }
          expect(p.collector).not.toBeNull();
          expect(inBox(p.collector!, rooms[p.antechamber]!.bounds), `${seed} 收集器在前廳`).toBe(true);
        }
        if (k === 'assassinate') {
          expect(p.target).not.toBeNull();
          expect(p.combatRooms).toContain(p.target!.room);
        }
      }
    }
  });

  it('相同種子 + 目標 → 完全相同；目標類型不同時晶核位置各自衍生', () => {
    for (const seed of [1, 99, 0x1a2b3c4d]) {
      const m = mission(seed);
      for (const k of OBJECTIVE_KINDS) {
        const a = planMission(m, k);
        const b = planMission(generateMission(seed), k);
        expect(JSON.stringify({ ...b, arena: null })).toBe(JSON.stringify({ ...a, arena: null }));
      }
    }
  });
});

// ── 假世界 ─────────────────────────────────────────────

interface Rig {
  flow: MissionFlow;
  world: MissionWorld;
  player: { pos: { x: number; y: number; z: number }; alive: boolean };
  log: string[];
  carry: number[];
  gate: boolean[];
  results: DebriefData[];
  debriefs: DebriefData[];
  onFloor: { v: boolean };
  m: Mission;
}

function rig(seed = 5, c: MissionFlowConfig = cfg()): Rig {
  const m = mission(seed);
  const player = { pos: { x: 0, y: 0, z: 0 }, alive: true };
  const log: string[] = [];
  const carry: number[] = [];
  const gate: boolean[] = [];
  const results: DebriefData[] = [];
  const debriefs: DebriefData[] = [];
  const onFloor = { v: false };
  let nextId = 0;
  const world: MissionWorld = {
    player: () => player,
    startEncounter: (room, kind) => {
      log.push(`start:${kind}:${room}`);
      return true;
    },
    stopEncounter: () => void log.push('stop'),
    spawnTarget: () => {
      log.push('target');
      return `t${nextId++}`;
    },
    removeEnemy: (id) => void log.push(`remove:${id}`),
    setCarry: (n) => void carry.push(n),
    setGate: (open) => void gate.push(open),
    startBoss: (d) => {
      log.push(`boss:${d}`);
      return true;
    },
    stopBoss: () => void log.push('bossStop'),
    onArenaFloor: () => onFloor.v,
    uplinkReward: (room) => void log.push(`reward:${room}`),
    message: () => undefined,
  };
  const flow = new MissionFlow({ world, config: c, onResult: (_r, d) => void results.push(d), onDebrief: (_r, d) => void debriefs.push(d) });
  return { flow, world, player, log, carry, gate, results, debriefs, onFloor, m };
}

function moveTo(r: Rig, p: readonly number[]): void {
  r.player.pos.x = p[0]!;
  r.player.pos.y = p[1]!;
  r.player.pos.z = p[2]!;
}

function roomCenter(m: Mission, i: number): Vec3Tuple {
  const b = m.layout.rooms[i]!.bounds;
  return [(b.min[0] + b.max[0]) / 2, b.min[1] + 0.5, (b.min[2] + b.max[2]) / 2];
}

function start(r: Rig, s: MissionSelection): void {
  r.flow.deploy(r.m.seed, s);
  expect(r.flow.state).toBe('deploy');
  r.flow.arrive(r.m, planMission(r.m, s.objective, r.flow.cfg), s);
  moveTo(r, r.m.data.spawnPoints[0]!.pos);
}

/** Boss 戰 → 撤離 → 結算。 */
function finishBossAndExtract(r: Rig): void {
  const run = r.flow.run!;
  expect(run.stageKind).toBe('boss');
  expect(run.gateOpen).toBe(true);
  r.onFloor.v = true;
  for (let i = 0; i < 200 && !run.bossActive; i++) r.flow.step(1 / 60);
  expect(run.bossActive).toBe(true);
  expect(r.log).toContain(`boss:${run.selection.difficulty}`);
  r.flow.bossEnded('victory', 95);
  expect(run.stageKind).toBe('extract');
  expect(r.flow.state).toBe('extract');
  moveTo(r, run.plan.extract);
  for (let i = 0; i < 600 && r.flow.state !== 'debrief'; i++) r.flow.step(1 / 60);
  expect(r.flow.state).toBe('debrief');
}

describe('墜落重生點', () => {
  it('Boss 戰中掉進坑裡一律回到競技場入口，不會被送到離得比較近的別的房間；房間內只用同一個房間的檢查點', () => {
    let elsewhere = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = rig(seed);
      start(r, sel('boss'));
      const arena = r.flow.run!.plan.arena;
      const b = arena.bounds;
      const kill = r.m.data.killVolumes.at(-1)!;
      const y = kill.pos[1] + kill.size[1] / 2 - 0.1;
      moveTo(r, arena.checkpoint.pos);
      r.flow.step(1 / 60);
      for (let i = 0; i <= 8; i++) {
        for (let k = 0; k <= 8; k++) {
          const p = { x: b.min[0]! + ((b.max[0]! - b.min[0]!) * i) / 8, y, z: b.min[2]! + ((b.max[2]! - b.min[2]!) * k) / 8 };
          moveTo(r, [p.x, p.y, p.z]);
          r.flow.step(1 / 60);
          expect(r.flow.fallRespawnPoint(p)?.pos, `種子 ${seed}`).toEqual(arena.checkpoint.pos);
          if (nearestCheckpoint(r.m.data, p)?.id.startsWith('r')) elsewhere++;
        }
      }
      const c = roomCenter(r.m, 1);
      moveTo(r, c);
      r.flow.step(1 / 60);
      expect(r.flow.fallRespawnPoint({ x: c[0], y: c[1] - 20, z: c[2] })?.id, `種子 ${seed}`).toMatch(/^r1-/);
    }
    // 整張地圖最近的檢查點確實會選到別的房間（修正前的行為）。
    expect(elsewhere).toBeGreaterThan(0);
  });
});

describe('任務狀態機（MissionFlow）', () => {
  it('殲滅：進房間自動開始遭遇戰 → 全部清除 → 閘門打開 → Boss（任務難度）→ 撤離 → 結算（完成、有獎勵）', () => {
    const r = rig();
    start(r, sel('exterminate', { difficulty: 2 }));
    expect(r.gate).toEqual([false]);
    const run = r.flow.run!;
    for (const room of run.plan.combatRooms) {
      moveTo(r, roomCenter(r.m, room));
      r.flow.step(1 / 60);
      expect(r.log[r.log.length - 1]).toBe(`start:room:${room}`);
      expect(run.encounterRoom).toBe(room);
      // 再走一步不會重複開始。
      r.flow.step(1 / 60);
      expect(r.log.filter((l) => l === `start:room:${room}`).length).toBe(1);
      for (let k = 0; k < 4; k++) r.flow.enemyKilled(`e${room}-${k}`, true);
      r.flow.encounterEnded('cleared');
      // 清除的房間不再觸發。
      r.flow.step(1 / 60);
      expect(run.encounterRoom).toBeNull();
    }
    r.flow.step(1 / 60);
    expect(r.gate).toEqual([false, true]);
    finishBossAndExtract(r);
    const d = r.debriefs[0]!;
    expect(d.result).toBe('success');
    expect(d.stats.kills).toBe(run.plan.combatRooms.length * 4);
    expect(d.stats.bossDefeated).toBe(true);
    expect(d.reward.xp).toBeGreaterThan(0);
    expect(d.reward.credits).toBeGreaterThan(0);
    expect(d.reward.difficultyMult).toBe(MISSION_FLOW_CONFIG.rewards.difficulty[2]);
    expect(r.results).toHaveLength(1);
  });

  it('重生 3 次，第 4 次死亡任務失敗：沒有完成獎勵、進行中的遭遇戰停止、debriefDelay 後進結算', () => {
    const r = rig();
    start(r, sel('exterminate'));
    const run = r.flow.run!;
    const room = run.plan.combatRooms[0]!;
    moveTo(r, roomCenter(r.m, room));
    r.flow.step(1 / 60);
    // 進房間：重生點換成這個房間的檢查點。
    expect(run.checkpoint?.id.startsWith(`r${room}-`)).toBe(true);
    for (let i = 0; i < 3; i++) {
      r.flow.playerDied();
      expect(run.respawnsLeft).toBe(2 - i);
    }
    expect(r.log.filter((l) => l === 'stop').length).toBe(1);
    expect(run.encounterRoom).toBeNull();
    // 遭遇戰中斷的房間再進去重新開始。
    r.flow.step(1 / 60);
    expect(r.log.filter((l) => l === `start:room:${room}`).length).toBe(2);
    r.flow.playerDied();
    expect(r.flow.state).toBe('failed');
    expect(r.results[0]!.result).toBe('failed');
    expect(r.results[0]!.reason).toBe('deaths');
    expect(r.results[0]!.reward.xp).toBe(0);
    expect(r.results[0]!.reward.credits).toBe(0);
    expect(r.flow.inProgress).toBe(false);
    expect(r.flow.abandon()).toBe(false);
    for (let i = 0; i < 120; i++) r.flow.step(1 / 60);
    expect(r.flow.state).toBe('debrief');
    expect(r.debriefs).toHaveLength(1);
  });

  it('放棄任務：立即結算、沒有獎勵、清掉 Boss 與攜帶', () => {
    const r = rig();
    start(r, sel('boss'));
    expect(r.gate).toEqual([true]);
    r.onFloor.v = true;
    for (let i = 0; i < 200; i++) r.flow.step(1 / 60);
    expect(r.flow.run!.bossActive).toBe(true);
    expect(r.flow.abandon()).toBe(true);
    expect(r.log).toContain('bossStop');
    expect(r.flow.state).toBe('debrief');
    expect(r.debriefs[0]!.result).toBe('abandoned');
    expect(r.debriefs[0]!.reward.xp).toBe(0);
    r.flow.end();
    expect(r.flow.state).toBe('idle');
    expect(r.flow.run).toBeNull();
  });

  it('Boss 戰類型：沒有主要目標；Boss 戰失敗（玩家死亡）後重生再開始', () => {
    const r = rig();
    start(r, sel('boss', { difficulty: 1 }));
    const run = r.flow.run!;
    expect(run.stages).toEqual(['boss', 'extract']);
    r.onFloor.v = true;
    for (let i = 0; i < 200 && !run.bossActive; i++) r.flow.step(1 / 60);
    r.flow.playerDied();
    r.flow.bossEnded('failed', 30);
    expect(run.bossActive).toBe(false);
    expect(run.respawnsLeft).toBe(2);
    for (let i = 0; i < 200 && !run.bossActive; i++) r.flow.step(1 / 60);
    expect(r.log.filter((l) => l === 'boss:1').length).toBe(2);
    r.flow.bossEnded('victory', 60);
    moveTo(r, run.plan.extract);
    for (let i = 0; i < 600 && r.flow.state !== 'debrief'; i++) r.flow.step(1 / 60);
    expect(r.debriefs[0]!.result).toBe('success');
    expect(r.debriefs[0]!.reward.lifeFactor).toBeCloseTo(1 - MISSION_FLOW_CONFIG.rewards.perRespawnPenalty);
  });

  it('上傳防守：長按啟動 → 只有在範圍內才推進 → 完成時停止波次並發獎勵', () => {
    const c = cfg();
    c.uplink.duration = 10;
    const r = rig(5, c);
    start(r, sel('uplink'));
    const run = r.flow.run!;
    const up = run.plan.uplink!;
    // 上傳房間不會自動開始一般遭遇戰。
    moveTo(r, up.pos);
    r.flow.step(1 / 60);
    expect(r.log.some((l) => l === `start:room:${up.room}`)).toBe(false);
    expect(r.flow.activateUplink()).toBe(true);
    expect(r.log).toContain(`start:uplink:${up.room}`);
    for (let i = 0; i < 300; i++) r.flow.step(1 / 60);
    expect(run.uplinkProgress).toBeCloseTo(5, 1);
    // 離開範圍：暫停。
    moveTo(r, [up.pos[0] + c.uplink.radius + 5, up.pos[1], up.pos[2]]);
    r.flow.step(1);
    expect(run.uplinkProgress).toBeCloseTo(5, 1);
    expect(run.uplinkInside).toBe(false);
    moveTo(r, up.pos);
    for (let i = 0; i < 400 && run.uplinkState !== 'done'; i++) r.flow.step(1 / 60);
    expect(run.uplinkState).toBe('done');
    expect(r.log).toContain('stop');
    expect(r.log).toContain(`reward:${up.room}`);
    r.flow.step(1 / 60);
    expect(run.stageKind).toBe('boss');
    finishBossAndExtract(r);
  });

  it('上傳防守：死亡時上傳中斷（進度保留），重新啟動接著推進', () => {
    const c = cfg();
    c.uplink.duration = 10;
    const r = rig(5, c);
    start(r, sel('uplink'));
    const run = r.flow.run!;
    moveTo(r, run.plan.uplink!.pos);
    r.flow.activateUplink();
    for (let i = 0; i < 120; i++) r.flow.step(1 / 60);
    r.flow.playerDied();
    expect(run.uplinkState).toBe('idle');
    const kept = run.uplinkProgress;
    expect(kept).toBeGreaterThan(1.5);
    expect(r.flow.activateUplink()).toBe(true);
    r.flow.step(1 / 60);
    expect(run.uplinkProgress).toBeGreaterThan(kept);
  });

  it('回收晶核：拾取 → 攜帶減速 → 死亡時回到原位 → 帶到收集器 → 主要目標完成', () => {
    const r = rig();
    start(r, sel('cores'));
    const run = r.flow.run!;
    const [a, b] = run.cores;
    expect(r.flow.pickCore(a!.id)).toBe(true);
    expect(r.flow.pickCore(a!.id)).toBe(false);
    expect(r.flow.pickCore(b!.id)).toBe(true);
    expect(r.carry.slice(-2)).toEqual([1, 2]);
    r.flow.playerDied();
    expect(run.carried).toBe(0);
    expect(r.carry[r.carry.length - 1]).toBe(0);
    for (const c of run.cores) expect(r.flow.pickCore(c.id)).toBe(true);
    expect(run.carried).toBe(run.cores.length);
    moveTo(r, run.plan.collector!);
    r.flow.step(1 / 60);
    expect(run.deposited).toBe(run.cores.length);
    r.flow.step(1 / 60);
    expect(run.stageKind).toBe('boss');
  });

  it('刺殺精英：進入目標房間時生成目標，擊毀後主要目標完成；死亡時目標移除、再進房間重新生成', () => {
    const r = rig();
    start(r, sel('assassinate'));
    const run = r.flow.run!;
    const room = run.plan.target!.room;
    moveTo(r, roomCenter(r.m, room));
    r.flow.step(1 / 60);
    expect(r.log.filter((l) => l === 'target').length).toBe(1);
    expect(run.targetId).toBe('t0');
    r.flow.playerDied();
    expect(r.log).toContain('remove:t0');
    expect(run.targetId).toBeNull();
    moveTo(r, r.m.data.spawnPoints[0]!.pos);
    r.flow.step(1 / 60);
    moveTo(r, roomCenter(r.m, room));
    r.flow.step(1 / 60);
    expect(run.targetId).toBe('t1');
    r.flow.enemyKilled('t1', true);
    expect(run.targetKilled).toBe(true);
    r.flow.step(1 / 60);
    expect(run.stageKind).toBe('boss');
  });

  it('限時：超過時間任務失敗', () => {
    const c = cfg();
    c.modifiers.timeLimit.seconds = 2;
    const r = rig(5, c);
    start(r, sel('boss', { modifiers: ['timeLimit'] }));
    expect(r.flow.run!.timeLimit).toBe(2);
    for (let i = 0; i < 180; i++) r.flow.step(1 / 60);
    expect(r.results[0]!.result).toBe('failed');
    expect(r.results[0]!.reason).toBe('time');
  });

  it('撤離不會卡住（M5-08）：站到一半被推出範圍、掉進坑裡或死亡重生，回到範圍內都能完成', () => {
    for (const away of ['pushed', 'fell', 'died'] as const) {
      const r = rig(9);
      start(r, sel('boss'));
      const run = r.flow.run!;
      r.onFloor.v = true;
      for (let i = 0; i < 200 && !run.bossActive; i++) r.flow.step(1 / 60);
      r.flow.bossEnded('victory', 95);
      const e = run.plan.extract;
      const hold = (s: number): void => {
        for (let i = 0; i < s * 60; i++) r.flow.step(1 / 60);
      };
      moveTo(r, e);
      hold(r.flow.cfg.extractHold - 0.5);
      expect(r.flow.state).toBe('extract');
      if (away === 'pushed') moveTo(r, [e[0] + r.flow.cfg.extractRadius + 2, e[1], e[2]]);
      if (away === 'fell') moveTo(r, r.flow.fallRespawnPoint({ x: e[0], y: e[1] - 8, z: e[2] })!.pos);
      if (away === 'died') {
        r.player.alive = false;
        r.flow.playerDied();
        hold(2);
        r.player.alive = true;
        moveTo(r, r.flow.respawnPoint()!.pos);
      }
      hold(away === 'pushed' ? 30 : 0);
      expect(r.flow.state, away).toBe('extract');
      moveTo(r, e);
      hold(r.flow.cfg.extractHold + r.flow.cfg.debriefDelay + 0.5);
      expect(r.flow.state, away).toBe('debrief');
      expect(r.results[0]!.result).toBe('success');
    }
  });

  it('完成補發與終端預估均遵守整場擊毀上限', () => {
    const xp = (kills: number) => estimateReward(sel('boss'), kills).xp;
    expect(xp(79)).toBeLessThan(xp(80));
    expect(xp(81)).toBe(xp(80));
    expect(xp(1000)).toBe(xp(80));
  });

  it.each([0, 2])('撤離期剩 %i 次重生，連續死亡不扣次數或獎勵', (remaining) => {
    const r = rig(9);
    start(r, sel('boss'));
    const run = r.flow.run!;
    r.onFloor.v = true;
    for (let i = 0; i < 200 && !run.bossActive; i++) r.flow.step(1 / 60);
    r.flow.bossEnded('victory', 95);
    run.respawnsLeft = remaining;
    const used = run.stats.respawnsUsed;
    for (let i = 0; i < 2; i++) {
      r.player.alive = false;
      r.flow.playerDied();
      r.flow.step(1 / 60);
      expect(r.flow.state).toBe('extract');
      expect(run.respawnsLeft).toBe(remaining);
      expect(run.stats.respawnsUsed).toBe(used);
      r.player.alive = true;
      moveTo(r, r.flow.respawnPoint()!.pos);
    }
    expect(run.stats.deaths).toBe(2);
    moveTo(r, run.plan.extract);
    for (let i = 0; i < 600; i++) r.flow.step(1 / 60);
    expect(r.results).toHaveLength(1);
    expect(r.results[0]!.reward.lifeFactor).toBe(1);
    expect(r.results[0]!.reward.xp).toBeGreaterThan(0);
    expect(r.results[0]!.reward.credits).toBeGreaterThan(0);
  });

  it('除錯：略過主要目標時只剩 Boss 與撤離', () => {
    const c = cfg();
    c.debugSkipPrimary = true;
    const r = rig(5, c);
    start(r, sel('cores'));
    expect(r.flow.run!.stages).toEqual(['boss', 'extract']);
  });

  it('統計：爆頭率、拾取（只列武器與模組，晶幣加總）；結算後的事件不再計入', () => {
    const r = rig();
    start(r, sel('boss'));
    r.flow.hit(10, 3);
    r.flow.pickup({ kind: 'weapon', name: '槍', rarity: 'rare', amount: 1 });
    r.flow.pickup({ kind: 'credits', name: '晶幣', rarity: null, amount: 40 });
    r.flow.pickup({ kind: 'ammo', name: '彈藥', rarity: null, amount: 30 });
    r.flow.abandon();
    const d = r.debriefs[0]!;
    expect(d.headshotRate).toBeCloseTo(0.3);
    expect(d.stats.pickups.map((p) => p.name)).toEqual(['槍']);
    expect(d.stats.credits).toBe(40);
    r.flow.enemyKilled('x', true);
    expect(d.stats.kills).toBe(0);
  });

  it('目標清單與羅盤標記依階段改變', () => {
    const r = rig();
    start(r, sel('exterminate'));
    const lines = r.flow.objectiveLines();
    expect(lines.map((l) => l.key)).toEqual(['mission.obj.exterminate', 'mission.obj.bossLocked', 'mission.obj.extract']);
    expect(lines[0]!.active).toBe(true);
    expect(r.flow.markers()[0]!.kind).toBe('objective');
    for (const room of r.flow.run!.plan.combatRooms) r.flow.run!.cleared.add(room);
    r.flow.step(1 / 60);
    expect(r.flow.objectiveLines()[0]!.done).toBe(true);
    expect(r.flow.objectiveLines()[1]!.key).toBe('mission.obj.boss');
    expect(r.flow.markers()[0]!.kind).toBe('boss');
  });
});

describe('獎勵與修飾詞', () => {
  it('倍率相乘、修飾詞加成相加、失敗與放棄為 0、重生扣減有下限', () => {
    const s = sel('uplink', { difficulty: 3, modifiers: ['lowGravity', 'shieldBoost'] });
    const ok = computeReward(s, { result: 'success', kills: 50, respawnsUsed: 0, bossDefeated: true });
    const mods = MISSION_FLOW_CONFIG.modifiers;
    expect(ok.modifierMult).toBeCloseTo(1 + mods.lowGravity.rewardBonus + mods.shieldBoost.rewardBonus);
    expect(ok.objectiveMult).toBe(MISSION_FLOW_CONFIG.rewards.objective.uplink);
    const base = computeReward(sel('uplink'), { result: 'success', kills: 50, respawnsUsed: 0, bossDefeated: true });
    expect(ok.xp).toBeGreaterThan(base.xp * 3);
    expect(ok.credits % 5).toBe(0);
    for (const result of ['failed', 'abandoned'] as const) {
      const r = computeReward(s, { result, kills: 50, respawnsUsed: 0, bossDefeated: true });
      expect(r.xp + r.credits).toBe(0);
    }
    const many = computeReward(s, { result: 'success', kills: 0, respawnsUsed: 99, bossDefeated: false });
    expect(many.lifeFactor).toBe(MISSION_FLOW_CONFIG.rewards.minLifeFactor);
    expect(modifierBonus([...MODIFIER_IDS, ...MODIFIER_IDS])).toBeCloseTo(MODIFIER_IDS.reduce((a, m) => a + mods[m].rewardBonus, 0));
    const est = estimateReward(s, 30);
    expect(est.xp).toBeGreaterThan(0);
  });
});

describe('種子序列與任務紀錄（存檔 missions 欄位）', () => {
  afterEach(() => vi.restoreAllMocks());

  it('種子序列從固定起點開始、可重現，不呼叫 Math.random 或時間', () => {
    const rnd = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('不可使用 Math.random');
    });
    const now = vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('不可使用 Date.now');
    });
    const a = new MissionProgress();
    const b = new MissionProgress();
    const sa = [a.currentSeed(), a.nextSeed(), a.nextSeed()];
    const sb = [b.currentSeed(), b.nextSeed(), b.nextSeed()];
    expect(sa).toEqual(sb);
    expect(new Set(sa).size).toBe(3);
    expect(rnd).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
    expect(MISSION_SEED_ORIGIN).toBeGreaterThan(0);
  });

  it('存讀往返：計數、經驗、最快時間、種子與序列狀態、選擇、上次的結算', () => {
    const a = new MissionProgress();
    a.currentSeed();
    a.setSelection(sel('cores', { difficulty: 2, modifiers: ['eliteSurge'] }));
    const r = rig();
    start(r, sel('boss'));
    r.flow.abandon();
    a.record(r.debriefs[0]!);
    const d = createSaveData(1);
    missionsParticipant(a).write(d);
    const json = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 2, gameVersion: '0.4.0' })));
    expect(json.format).toBe(1);
    expect(json.missions.abandoned).toBe(1);
    const p = parseSave(json);
    expect(p.kind).toBe('ok');
    if (p.kind !== 'ok') return;
    expect(p.warnings).toEqual([]);
    const b = new MissionProgress();
    missionsParticipant(b).read(p.data, 'load');
    expect(b.snapshot()).toEqual(a.snapshot());
    // 序列接著走：兩邊下一個種子相同。
    expect(b.nextSeed()).toBe(a.nextSeed());
  });

  it('舊存檔（沒有 missions）照常讀取：空紀錄、序列從起點開始；沒有新內容時不寫出欄位', () => {
    const d = createSaveData(1, 3);
    d.currencies.credits = 55;
    const old = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 1, gameVersion: '0.3.0' }))) as Record<string, unknown>;
    expect('missions' in old).toBe(false);
    const p = parseSave(old);
    expect(p.kind).toBe('ok');
    if (p.kind !== 'ok') return;
    expect(p.warnings).toEqual([]);
    expect(p.data.missions).toBeNull();
    const m = new MissionProgress();
    missionsParticipant(m).read(p.data, 'load');
    expect(m.completed).toBe(0);
    expect(m.currentSeed()).toBe(new MissionProgress().currentSeed());
    const fresh = new MissionProgress();
    missionsParticipant(fresh).write(p.data);
    expect('missions' in serializeSave(p.data, { savedAt: 2, gameVersion: '0.4.0' })).toBe(false);
  });

  it('不認得的欄位與值：保留未知欄位、略過壞數值、選擇改用預設；不是物件時整個欄位原樣保留', () => {
    const d = createSaveData(1);
    const json = JSON.parse(JSON.stringify(serializeSave(d, { savedAt: 1, gameVersion: '0.4.0' })));
    json.missions = { completed: 3, failed: -1, xp: 'x', future: { a: 1 }, selection: { biome: 'moon', difficulty: 99, objective: 'heist', modifiers: ['lowGravity', 'warp'] }, last: { result: 'success' } };
    const p = parseSave(json);
    expect(p.kind).toBe('ok');
    if (p.kind !== 'ok') return;
    expect(p.warnings.length).toBe(2);
    const m = new MissionProgress();
    missionsParticipant(m).read(p.data, 'load');
    expect(m.completed).toBe(3);
    expect(m.failed).toBe(0);
    expect(m.selection).toEqual({ biome: 'skyCity', difficulty: 9, objective: 'exterminate', modifiers: ['lowGravity'] });
    missionsParticipant(m).write(p.data);
    const back = serializeSave(p.data, { savedAt: 2, gameVersion: '0.4.0' }) as Record<string, any>;
    expect(back.missions.future).toEqual({ a: 1 });
    expect(back.missions.last).toEqual({ result: 'success' });

    json.missions = [1, 2, 3];
    const q = parseSave(json);
    expect(q.kind).toBe('ok');
    if (q.kind !== 'ok') return;
    expect(q.data.missions).toBeNull();
    expect(serializeSave(q.data, { savedAt: 3, gameVersion: '0.4.0' }).missions).toEqual([1, 2, 3]);
  });

  it.each([0, 1, 3])('重打 %i 次後成功，只在成功時輪替終端', (times) => {
    const p = new MissionProgress();
    const r = rig();
    p.setSeed(r.m.seed);
    const next = vi.spyOn(p, 'nextSeed');
    for (let i = 0; i < times; i++) {
      const attempt = rig();
      start(attempt, sel('boss'));
      attempt.flow.abandon();
      p.record(attempt.debriefs[0]!, true);
      expect(p.seed).toBe(r.m.seed);
    }
    start(r, sel('boss'));
    finishBossAndExtract(r);
    p.record(r.debriefs[0]!);
    expect(p.completed).toBe(1);
    expect(next).toHaveBeenCalledTimes(1);
    expect(p.seed).not.toBe(r.m.seed);
  });

  it('結算目前的種子後，任務終端換下一個種子（序列接著走）', () => {
    const p = new MissionProgress();
    const r = rig();
    p.setSeed(r.m.seed);
    start(r, sel('boss'));
    r.flow.abandon();
    p.record(r.debriefs[0]!);
    expect(p.seed).not.toBe(r.m.seed);
    expect(p.abandoned).toBe(1);
  });

  it('sanitizeSelection：重複的修飾詞去掉、難度夾在範圍內', () => {
    expect(sanitizeSelection({ biome: 'skyCity', difficulty: -3, objective: 'uplink', modifiers: ['timeLimit', 'timeLimit'] })).toEqual(sel('uplink', { modifiers: ['timeLimit'] }));
  });
});
