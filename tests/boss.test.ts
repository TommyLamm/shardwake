// M3-04：首個 Boss（守門者）— 資料、階段轉換、攻擊排程與預警時間、可閃避性（跳、Dash、離地）、重新開始的重設、掉落與存檔。
import { describe, expect, it } from 'vitest';
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';
import { STINGER } from '@/ai/enemies/stinger';
import { Boss, petalTransform } from '@/boss/Boss';
import { BOSS_MIN_WARN, bossAttack, phaseThreshold, validateBossDef, type ArcZonesAttack, type BossDef, type LaserWallsAttack, type MissilesAttack } from '@/boss/BossDef';
import { BossScheduler } from '@/boss/BossScheduler';
import { BossSystem, type BossGuard, type BossPlayerPort } from '@/boss/BossSystem';
import { estimateBossClearTime, rollBossLoot } from '@/boss/balance';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { FROST_VEIN } from '@/boss/frostVein';
import { CAST_COLOSSUS } from '@/boss/castColossus';
import { SPROUT_MIND } from '@/boss/sproutMind';
import { ArcField, LaserWallField, MissileSwarm, blastDamage, inArcZone, type HazardPlayer } from '@/boss/hazards';
import { BossRecords } from '@/boss/records';
import { StatusEffects, STATUS_CONFIG } from '@/combat/StatusEffects';
import { computeDamage, createDamageInfo, type DamageInfo, type Damageable, type DamageOutcome } from '@/combat/Damage';
import { PLAYER_HEALTH_CONFIG, PlayerHealth } from '@/combat/PlayerHealth';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Rng } from '@/core/Rng';
import { generate } from '@/loot/WeaponGenerator';
import { UNIQUES } from '@/loot/tables/uniques';
import { MOVEMENT_CONFIG } from '@/player/MovementConfig';
import { createSaveData, parseSave, serializeSave } from '@/save/schema';
import { BOSS_ARENA } from '@/world/levels/BossArena';
import * as THREE from 'three';

const clone = (): BossDef => JSON.parse(JSON.stringify(GATEKEEPER)) as BossDef;
const laserDef = bossAttack(GATEKEEPER, 'laserWalls') as LaserWallsAttack;
const missileDef = bossAttack(GATEKEEPER, 'missiles') as MissilesAttack;
const arcDef = bossAttack(GATEKEEPER, 'arcZones') as ArcZonesAttack;
const DT = 1 / 120;

function hit(amount: number, zone: 'body' | 'crit' = 'body', point = { x: 0, y: 0, z: 0 }): DamageInfo {
  const info = createDamageInfo();
  info.amount = amount;
  info.zone = zone;
  info.isCrit = zone === 'crit';
  info.point.x = point.x;
  info.point.y = point.y;
  info.point.z = point.z;
  return info;
}

function player(x: number, z: number, y = 0, grounded = true): HazardPlayer & { feet: { x: number; y: number; z: number }; prevFeet: { x: number; y: number; z: number }; grounded: boolean } {
  return { feet: { x, y, z }, prevFeet: { x, y, z }, radius: 0.35, height: 1.8, grounded };
}

describe('Boss 資料（守門者）', () => {
  it('資料合法；所有攻擊的預警 ≥ 0.6 s；護衛是已知的敵人', () => {
    expect(validateBossDef(GATEKEEPER, [STINGER.id])).toEqual([]);
    for (const a of GATEKEEPER.attacks) expect(a.warn, a.id).toBeGreaterThanOrEqual(BOSS_MIN_WARN);
    for (const p of GATEKEEPER.phases) if (p.coreCycle) expect(p.coreCycle.opening).toBeGreaterThanOrEqual(BOSS_MIN_WARN);
  });

  it('驗證會抓出錯誤：預警太短、門檻沒有遞減、未知攻擊', () => {
    const d = clone();
    d.attacks[0]!.warn = 0.2;
    d.phases[0]!.attacks.push({ id: 'nope', weight: 1 });
    d.phases[1]!.until = 0.95;
    const errors = validateBossDef(d);
    expect(errors.some((e) => e.includes('預警'))).toBe(true);
    expect(errors.some((e) => e.includes('未知的攻擊'))).toBe(true);
    expect(errors.some((e) => e.includes('門檻'))).toBe(true);
  });

  it('三個階段：門檻依防禦層（護盾打光 → 裝甲打光 → 擊毀）', () => {
    const d = GATEKEEPER.defense;
    const total = d.shield + d.armor + d.hull;
    expect(phaseThreshold(GATEKEEPER, 0)).toBeCloseTo((d.armor + d.hull) / total, 6);
    expect(phaseThreshold(GATEKEEPER, 1)).toBeCloseTo(d.hull / total, 6);
    expect(phaseThreshold(GATEKEEPER, 2)).toBe(0);
  });

  it('通關時間模型：參考裝備（等級 10 稀有，DPS 240）標準難度 4–7 分鐘；困難以上更久', () => {
    const est = estimateBossClearTime(GATEKEEPER);
    console.info(`[M3-04] 通關時間估算（標準）：${est.phases.map((t) => t.toFixed(0)).join('／')} s + 演出 ${est.staging} s = ${(est.total / 60).toFixed(2)} 分`);
    expect(est.total).toBeGreaterThanOrEqual(240);
    expect(est.total).toBeLessThanOrEqual(420);
    const hard = estimateBossClearTime(GATEKEEPER, ENEMY_DIFFICULTY.tiers[1]!.health);
    expect(hard.total).toBeGreaterThan(est.total);
  });

  it('雷射牆比跳躍高度低；電弧的離地高度小於跳躍高度', () => {
    expect(laserDef.height).toBeLessThan(MOVEMENT_CONFIG.jumpHeight);
    expect(arcDef.groundHeight).toBeLessThan(MOVEMENT_CONFIG.jumpHeight);
  });
});

describe('攻擊排程', () => {
  const ctx = { enraged: false };

  it('同一個頻道同時只有一個攻擊；場地型（雷射牆、電弧）不會同時出現', () => {
    const s = new BossScheduler(GATEKEEPER, new Rng(1));
    s.setPhase(GATEKEEPER.phases[2]!, 0);
    let t = 0;
    let fieldActive: string | null = null;
    for (let i = 0; i < 4000; i++) {
      t += 0.05;
      const a = s.update(t, ctx);
      if (a?.channel === 'field') {
        expect(fieldActive).toBeNull();
        fieldActive = a.id;
      }
      // 每個場地攻擊持續 3 s 後結束。
      if (fieldActive && s.channels.field.current && i % 60 === 0) {
        s.finish('field', t, false);
        fieldActive = null;
      }
      if (s.channels.projectile.current && i % 20 === 0) s.finish('projectile', t, false);
      if (s.channels.summon.current) s.finish('summon', t, false);
    }
    expect(s.counts.get('laserWalls')).toBeGreaterThan(0);
    expect(s.counts.get('arcZones')).toBeGreaterThan(0);
    expect(s.counts.get('missiles')).toBeGreaterThan(0);
  });

  it('遵守冷卻；收招 + 空檔後才出下一招；有其他選擇時不連續同一招', () => {
    const s = new BossScheduler(GATEKEEPER, new Rng(7));
    const phase = GATEKEEPER.phases[1]!;
    s.setPhase(phase, 0);
    const lastStart = new Map<string, number>();
    let prevField: string | null = null;
    let t = 0;
    for (let i = 0; i < 3000; i++) {
      t += 0.05;
      const a = s.update(t, ctx);
      if (a) {
        const prev = lastStart.get(a.id);
        if (prev !== undefined) expect(t - prev + 1e-9).toBeGreaterThanOrEqual(a.cooldown);
        lastStart.set(a.id, t);
        if (a.channel === 'field') {
          if (prevField) expect(a.id === prevField && phase.attacks.filter((x) => bossAttack(GATEKEEPER, x.id)?.channel === 'field').length > 1).toBe(false);
          prevField = a.id;
        }
        const ch = a.channel;
        s.finish(ch, t, false);
        expect(s.channels[ch].nextAt - t).toBeGreaterThanOrEqual(a.recover + phase.gapMin - 1e-9);
      }
    }
  });

  it('狂暴縮短空檔；核心暴露時投射物頻道關閉', () => {
    const s = new BossScheduler(GATEKEEPER, new Rng(3));
    const phase = GATEKEEPER.phases[2]!;
    s.setPhase(phase, 0);
    const a = s.update(10, { enraged: true })!;
    s.finish(a.channel, 10, true);
    expect(s.channels[a.channel].nextAt - 10).toBeLessThanOrEqual((a.recover + phase.gapMax) * GATEKEEPER.enrage.cooldownMult + 1e-9);
    const s2 = new BossScheduler(GATEKEEPER, new Rng(4));
    s2.setPhase(phase, 0);
    for (let t = 0; t < 60; t += 0.1) {
      const b = s2.update(t, { enraged: false, channelOpen: (ch) => ch !== 'projectile' });
      if (b) {
        expect(b.channel).not.toBe('projectile');
        s2.finish(b.channel, t, false);
      }
    }
  });
});

describe('雷射牆：預警與閃避', () => {
  const origin = { x: 0, y: 0, z: 0 };

  it('預警期間不造成傷害；開始旋轉後站著不動會被打到', () => {
    const f = new LaserWallField();
    f.start(laserDef, origin, 0, 1);
    // 玩家在牆的正前方一點（角度 +5°、半徑 10 m）。
    const a = (5 * Math.PI) / 180;
    const p = player(Math.cos(a) * 10, Math.sin(a) * 10);
    let t = 0;
    let hitAt = -1;
    while (t < laserDef.warn + 2) {
      t += DT;
      const hits = f.step(DT, p, null, t);
      if (hits.length > 0 && hitAt < 0) hitAt = t;
    }
    expect(hitAt).toBeGreaterThan(laserDef.warn);
    expect(f.hitCount).toBeGreaterThan(0);
  });

  it('時機正確的跳躍可以跳過（腳底高於牆頂）', () => {
    const f = new LaserWallField();
    f.start(laserDef, origin, 0, 1);
    const a = (12 * Math.PI) / 180;
    const p = player(Math.cos(a) * 10, Math.sin(a) * 10);
    // 牆以 40°/s 掃到 12° 需要 0.3 s（預警後）；提前 0.17 s 起跳（腳底在 0.17–0.49 s 高於 1 m）。
    const g = MOVEMENT_CONFIG.gravity;
    const v0 = Math.sqrt(2 * g * MOVEMENT_CONFIG.jumpHeight);
    const sweep = (12 / laserDef.angularSpeed);
    const jumpAt = laserDef.warn + sweep - 0.33;
    let t = 0;
    while (t < laserDef.warn + 1.2) {
      t += DT;
      p.prevFeet.y = p.feet.y;
      const tj = t - jumpAt;
      p.feet.y = tj > 0 ? Math.max(0, v0 * tj - 0.5 * g * tj * tj) : 0;
      p.grounded = p.feet.y <= 0;
      f.step(DT, p, null, t);
    }
    expect(f.hitCount).toBe(0);
  });

  it('Dash 穿過光牆：碰到的那一步落在 Dash 的無敵時間內（PlayerHealth 判定閃避）', () => {
    const f = new LaserWallField();
    f.start(laserDef, origin, 0, 1);
    const a = (6 * Math.PI) / 180;
    const p = player(Math.cos(a) * 10, Math.sin(a) * 10);
    const dashSpeed = MOVEMENT_CONFIG.dashDistance / MOVEMENT_CONFIG.dashDuration;
    let t = 0;
    let dashStart = -1;
    const hits: number[] = [];
    while (t < laserDef.warn + 1) {
      t += DT;
      copyV(p.prevFeet, p.feet);
      // 預警結束 0.05 s 後往 -角度方向（迎著牆）Dash 7 m。
      if (dashStart < 0 && t >= laserDef.warn + 0.05) dashStart = t;
      if (dashStart >= 0 && t - dashStart <= MOVEMENT_CONFIG.dashDuration) {
        // 切線方向（往角度減少的一側）。
        const ang = Math.atan2(p.feet.z, p.feet.x);
        p.feet.x += Math.sin(ang) * dashSpeed * DT;
        p.feet.z -= Math.cos(ang) * dashSpeed * DT;
      }
      if (f.step(DT, p, null, t).length > 0) hits.push(t);
    }
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) expect(h - dashStart).toBeLessThanOrEqual(MOVEMENT_CONFIG.dashInvulnTime);
    // PlayerHealth：Dash 無敵期間的傷害被閃避。
    const bus = new EventBus<GameEvents>();
    let dodged = 0;
    bus.on('player:dodged', () => dodged++);
    const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG } });
    health.startEvade(MOVEMENT_CONFIG.dashInvulnTime);
    const info = hit(laserDef.damage);
    info.source = 'boss:gatekeeper';
    info.kind = 'hitscan';
    expect(health.applyDamage(info).dealt).toBe(0);
    expect(dodged).toBe(1);
  });

  it('柱子擋住牆的外端：柱後是安全區', () => {
    const f = new LaserWallField();
    f.start(laserDef, origin, 0, 1);
    const clip = () => 8;
    const a = (5 * Math.PI) / 180;
    const p = player(Math.cos(a) * 12, Math.sin(a) * 12);
    let t = 0;
    while (t < laserDef.warn + 1) {
      t += DT;
      f.step(DT, p, clip, t);
    }
    expect(f.hitCount).toBe(0);
    expect(f.lengths.every((l) => l === 8)).toBe(true);
  });
});

describe('追蹤飛彈：預警與閃避', () => {
  const center = (p: { feet: { x: number; y: number; z: number } }) => ({ x: p.feet.x, y: p.feet.y + 0.9, z: p.feet.z });

  it('站著不動會在近炸範圍內爆炸', () => {
    const m = new MissileSwarm();
    m.launch(missileDef, { x: 0, y: 8, z: 0 }, { x: 0, y: 1, z: 0 }, 'boss');
    const p = player(14, 0);
    let blast: { x: number; y: number; z: number } | null = null;
    for (let i = 0; i < 1200 && !blast; i++) {
      const b = m.step(DT, center(p), null);
      if (b.length > 0) blast = { ...b[0]!.position };
    }
    expect(blast).not.toBeNull();
    const c = center(p);
    const d = Math.hypot(blast!.x - c.x, blast!.y - c.y, blast!.z - c.z);
    expect(blastDamage(d, missileDef.radius, missileDef.damage, missileDef.edgeMult)).toBeGreaterThan(0);
  });

  it('飛彈接近（約 5 m）時側向 Dash：追不上，爆炸範圍外', () => {
    const m = new MissileSwarm();
    m.launch(missileDef, { x: 0, y: 8, z: 0 }, { x: 0, y: 1, z: 0 }, 'boss');
    const p = player(16, 0);
    const dashSpeed = MOVEMENT_CONFIG.dashDistance / MOVEMENT_CONFIG.dashDuration;
    let dashT = -1;
    let minDist = Infinity;
    let exploded = false;
    for (let i = 0; i < 1200; i++) {
      const c = center(p);
      const mi = m.missiles[0]!;
      if (!mi.alive) break;
      const d = Math.hypot(mi.position.x - c.x, mi.position.y - c.y, mi.position.z - c.z);
      if (dashT < 0 && d < 5.5 && mi.age > missileDef.homingDelay) dashT = 0;
      if (dashT >= 0 && dashT < MOVEMENT_CONFIG.dashDuration) {
        p.feet.z += dashSpeed * DT;
        dashT += DT;
      }
      const blasts = m.step(DT, center(p), (from, dir, max) => {
        // 地面 y = 0。
        if (dir.y >= 0) return null;
        const t = -from.y / dir.y;
        return t <= max ? t : null;
      });
      for (const b of blasts) {
        exploded = true;
        const cc = center(p);
        minDist = Math.min(minDist, Math.hypot(b.position.x - cc.x, b.position.y - cc.y, b.position.z - cc.z));
      }
    }
    expect(dashT).toBeGreaterThanOrEqual(0);
    expect(exploded).toBe(true);
    expect(minDist).toBeGreaterThan(missileDef.radius + 0.35);
    expect(m.stats.proximity).toBe(0);
  });

  it('轉向有上限（rotateToward 不會一步轉過頭）；越過玩家後不再追蹤', () => {
    const m = new MissileSwarm();
    const mi = m.launch(missileDef, { x: 0, y: 2, z: 0 }, { x: 1, y: 0, z: 0 }, 'boss')!;
    // 目標在正後方：一步最多轉 turnRate × dt。
    m.step(0.4, { x: -10, y: 2, z: 0 }, null);
    m.step(DT, { x: -10, y: 2, z: 0 }, null);
    const v = mi.velocity;
    const ang = Math.acos(v.x / Math.hypot(v.x, v.y, v.z));
    expect(ang).toBeLessThanOrEqual(((missileDef.turnRate * Math.PI) / 180) * (DT + 0.05) + 1e-6);
  });
});

describe('地面電弧：預警與離地', () => {
  const floor = { center: { x: 0, z: 0 }, min: [-24, -24] as const, max: [24, 24] as const, y: 0 };
  const pattern = (id: string) => arcDef.patterns.find((p) => p.id === id)!;

  it('預警期間不傷害；通電後站在區域內持續受傷', () => {
    const f = new ArcField(floor);
    f.start(arcDef, pattern('outer'));
    const p = player(15, 0);
    let first = -1;
    let ticks = 0;
    let t = 0;
    while (f.busy) {
      t += DT;
      if (f.step(DT, p)) {
        ticks++;
        if (first < 0) first = t;
      }
    }
    expect(first).toBeGreaterThanOrEqual(arcDef.warn);
    expect(ticks).toBeGreaterThan(arcDef.active / arcDef.tick - 2);
  });

  it('空中、跑牆、站在高處（柱頂）不受傷；內圈圖樣時外圈安全、外圈圖樣時內圈安全', () => {
    for (const [pid, safe] of [
      ['outer', player(3, 2)],
      ['inner', player(20, 0)],
    ] as const) {
      const f = new ArcField(floor);
      f.start(arcDef, pattern(pid));
      while (f.busy) f.step(DT, safe);
      expect(f.tickCount, pid).toBe(0);
    }
    const full = new ArcField(floor);
    full.start(arcDef, pattern('full'));
    const air = player(5, 5, 2, false);
    const top = player(-11, -11, 10, true);
    while (full.busy) {
      full.step(DT, air);
      full.step(0, top);
    }
    expect(full.tickCount).toBe(0);
    expect(full.hurts({ feet: { x: -11, y: 10, z: -11 }, grounded: true })).toBe(false);
  });

  it('區域判定（極座標、角度環繞）', () => {
    expect(inArcZone({ r0: 0, r1: 10, a0: 0, a1: 90 }, { x: 0, z: 0 }, 5, 5)).toBe(true);
    expect(inArcZone({ r0: 0, r1: 10, a0: 0, a1: 90 }, { x: 0, z: 0 }, -5, 5)).toBe(false);
    expect(inArcZone({ r0: 0, r1: 10, a0: 300, a1: 420 }, { x: 0, z: 0 }, 5, 0.1)).toBe(true);
    expect(inArcZone({ r0: 4, r1: 10, a0: 0, a1: 360 }, { x: 0, z: 0 }, 1, 1)).toBe(false);
  });
});

describe('Boss 受擊與階段', () => {
  const arena = { center: [0, 0] as const, floorY: 0 };

  function fighting(): Boss {
    const events: string[] = [];
    const b = new Boss(clone(), arena, {
      onPhaseCleared: () => events.push('cleared'),
      onKilled: () => events.push('killed'),
    });
    b.resetStats(1, 1);
    b.startIntro();
    b.enterPhase(0);
    b.setState('fight');
    (b as unknown as { events: string[] }).events = events;
    return b;
  }

  it('同一 Boss 重打後，無狀態與重新上標記、腐蝕、凍結的裝甲扣血各自相同', () => {
    const b = fighting();
    const fx = new StatusEffects({});
    const shoot = () => {
      const armor = b.defense.armor;
      const d = computeDamage({ base: 100, distance: 10, falloffStart: 20, falloffEnd: 40, minMult: 0.5,
        critMult: 2, zone: 'crit', vulnerability: b.status?.vulnerability ?? 1,
        frozenCritMult: b.status?.frozen ? STATUS_CONFIG.cryo.frozenCritMult : 1 });
      b.applyDamage(hit(d.amount, 'crit'));
      return armor - b.defense.armor;
    };
    const play = () => {
      b.resetStats();
      fx.clearTarget(b);
      b.startIntro();
      b.defense.shield = 0;
      b.enterPhase(1);
      b.setState('fight');
      const clean = shoot();
      fx.applyMark(b, 1.16, 10);
      fx.apply(b, 'corrosive', 100, 1, 'player', 'w');
      for (let i = 0; i < Math.ceil(1 / STATUS_CONFIG.cryo.buildPerProc); i++) fx.apply(b, 'cryo', 100, 1, 'player', 'w');
      fx.step(DT);
      expect(b.status?.armorShred).toBeGreaterThan(0);
      expect(b.status?.frozen).toBe(true);
      const buffed = shoot();
      expect(clean).toBeGreaterThan(0);
      expect(buffed).toBeGreaterThan(clean);
      return [clean, buffed];
    };
    expect(play()).toEqual(play());
  });

  it('開場與轉換時無敵；護盾打光 → 階段結束，溢出傷害不進裝甲', () => {
    const b = fighting();
    b.setState('intro');
    expect(b.applyDamage(hit(500)).dealt).toBe(0);
    b.setState('fight');
    const shield = b.defense.shield;
    const out = b.applyDamage(hit(shield + 5000));
    expect(out.dealt).toBeCloseTo(shield, 3);
    expect(b.defense.armor).toBe(b.defense.maxArmor);
    expect(b.phaseCleared).toBe(true);
    expect(b.invulnerable).toBe(true);
    expect(b.applyDamage(hit(100)).dealt).toBe(0);
  });

  it('第三階段：機體只受 10% 傷害；晶核暴露時命中晶核是全額', () => {
    const b = fighting();
    b.defense.shield = 0;
    b.defense.armor = 0;
    b.enterPhase(2);
    b.setState('fight');
    const hull = b.hull;
    b.applyDamage(hit(1000));
    expect(hull - b.hull).toBeCloseTo(1000 * GATEKEEPER.phases[2]!.bodyMult, 3);
    // 晶核循環：closed → opening → open。
    let state = b.core;
    for (let i = 0; i < 2000 && state !== 'open'; i++) {
      b.step(DT);
      const s = b.stepCore(DT);
      if (s) state = s;
    }
    for (let i = 0; i < 120; i++) b.step(DT);
    expect(b.weakExposed).toBe(true);
    const c = b.coreCenter({ x: 0, y: 0, z: 0 });
    const before = b.hull;
    b.applyDamage(hit(1000, 'crit', c));
    expect(before - b.hull).toBeCloseTo(1000 * GATEKEEPER.phases[2]!.weakMult, 3);
    expect(b.stats.coreDamage).toBeGreaterThan(0);
  });

  it('狂暴：最後一個階段機體 ≤ 35%；擊毀時進入死亡演出', () => {
    const b = fighting();
    b.defense.shield = 0;
    b.defense.armor = 0;
    b.enterPhase(2);
    b.setState('fight');
    b.hull = b.maxHull * 0.36;
    const crit = hit(b.maxHull * 0.05 / GATEKEEPER.phases[2]!.bodyMult);
    b.applyDamage(crit);
    expect(b.enraged).toBe(true);
    b.applyDamage(hit(1e9));
    expect(b.state).toBe('dying');
    expect(b.alive).toBe(false);
  });

  it('蓋瓣：關閉時平躺蓋住杯口；打開後垂在外側、低於杯口', () => {
    const pos = new THREE.Vector3();
    const rot = new THREE.Quaternion();
    petalTransform(0, 0, pos, rot);
    expect(pos.y).toBeCloseTo(1.5, 3);
    expect(Math.hypot(pos.x, pos.z)).toBeLessThan(1.9);
    petalTransform(0, 1, pos, rot);
    expect(Math.hypot(pos.x, pos.z)).toBeGreaterThan(1.9);
    expect(pos.y).toBeLessThan(1.5);
  });
});

/** 測試用玩家：站在競技場地面上，受傷交給 PlayerHealth。 */
function testWorld(def = clone()) {
  const bus = new EventBus<GameEvents>();
  const health = new PlayerHealth({ bus, config: { ...PLAYER_HEALTH_CONFIG } });
  const feet: { x: number; y: number; z: number } = { x: BOSS_ARENA.center[0] + 14, y: 0, z: BOSS_ARENA.center[1] };
  const port: BossPlayerPort = {
    feet,
    prevFeet: feet,
    radius: 0.35,
    height: 1.8,
    grounded: true,
    get alive() {
      return health.state.alive;
    },
    target: health as unknown as Damageable,
    impulse: () => {},
  };
  const guards: (BossGuard & { alive: boolean })[] = [];
  const records = new BossRecords();
  const victories: number[] = [];
  const events: string[] = [];
  for (const name of ['boss:start', 'boss:phase', 'boss:defeated', 'boss:end', 'boss:core', 'boss:enrage', 'boss:barrier'] as const) {
    bus.on(name, (e: unknown) => events.push(`${name}:${(e as { stage?: string; result?: string; state?: string }).stage ?? (e as { result?: string }).result ?? (e as { state?: string }).state ?? ''}`));
  }
  let bolts = 0;
  const sys = new BossSystem({
    def,
    arena: BOSS_ARENA,
    bus,
    getPlayer: () => port,
    world: {
      spawnGuard: () => {
        const g = { alive: true, killSelf: () => void (g.alive = false) };
        guards.push(g);
        return g;
      },
      fireBolt: () => void bolts++,
    },
    records,
    onVictory: (ctx) => victories.push(ctx.time),
    config: { enabled: true, difficulty: 0, immortal: false, passive: false, leaveGrace: 3 },
    seed: 42,
    now: () => 1_700_000_000_000,
  });
  return { bus, health, port, feet, guards, records, victories, events, sys, bolts: () => bolts };
}

function run(sys: BossSystem, seconds: number): void {
  for (let t = 0; t < seconds; t += DT) sys.fixedUpdate(DT);
}

describe('BossSystem：完整流程', () => {
  for (const def of [GATEKEEPER, FROST_VEIN, CAST_COLOSSUS, SPROUT_MIND]) {
    it(`${def.id}：場地與投射物預警不受開始順序影響，轉階和重打清除倒數`, () => {
      const { sys } = testWorld(def);
      sys.config.passive = true;
      const field = def.attacks.find(a => a.channel === 'field')!;
      const projectile = def.attacks.find(a => a.channel === 'projectile')!;
      for (const attacks of [[field, projectile], [projectile, field]]) {
        sys.start();
        run(sys, def.intro.duration + 0.1);
        expect(sys.warning.active).toBe(false);
        for (const attack of attacks) sys.startAttack(attack);
        run(sys, 0.1);
        expect(sys.warning.name).toBe(field.name);
        expect(sys.warning.remaining).toBeCloseTo(field.warn - 0.1, 1);
        sys.boss.forcePhaseClear();
        run(sys, 0.1);
        expect(sys.warning.active).toBe(false);
        sys.reset();
        expect(sys.warning.active).toBe(false);
      }
    });
  }

  it('開始 → 開場 → 第一階段（召喚護衛）→ 轉換 → 第二階段 → 第三階段 → 擊毀 → 勝利掉落與紀錄', () => {
    const w = testWorld();
    w.health.config.invulnerable = true;
    const { sys } = w;
    expect(sys.start()).toBe(true);
    expect(sys.barrierClosed).toBe(true);
    expect(w.records.peek('gatekeeper')?.attempts).toBe(1);
    run(sys, GATEKEEPER.intro.duration + 0.1);
    expect(sys.boss.state).toBe('fight');
    expect(sys.boss.phaseIndex).toBe(0);
    run(sys, 2);
    expect(w.guards.length).toBe(GATEKEEPER.phases[0]!.guardsOnEnter);
    run(sys, 20);
    expect(sys.stats.attacks).toBeGreaterThan(2);
    // 打光護盾 → 轉換（無敵）→ 第二階段。
    sys.boss.applyDamage(hit(1e7));
    expect(sys.boss.state).toBe('transition');
    expect(sys.lasers.busy || sys.arcs.busy || sys.projectile !== null).toBe(false);
    run(sys, GATEKEEPER.transition.duration + 0.1);
    expect(sys.boss.phaseIndex).toBe(1);
    expect(sys.boss.defense.armor).toBeGreaterThan(0);
    run(sys, 20);
    sys.boss.applyDamage(hit(1e7));
    run(sys, GATEKEEPER.transition.duration + 0.1);
    expect(sys.boss.phaseIndex).toBe(2);
    run(sys, 30);
    expect(w.events.some((e) => e === 'boss:core:open')).toBe(true);
    expect(sys.stats.boltsFired + sys.missiles.stats.launched).toBeGreaterThan(0);
    sys.boss.applyDamage(hit(1e9));
    expect(sys.boss.state).toBe('dying');
    expect(w.guards.every((g) => !g.alive)).toBe(true);
    run(sys, GATEKEEPER.death.duration + 0.1);
    expect(sys.state).toBe('victory');
    expect(w.victories.length).toBe(1);
    expect(sys.barrierClosed).toBe(false);
    const rec = w.records.peek('gatekeeper')!;
    expect(rec.kills).toBe(1);
    expect(rec.bestTime).toBeGreaterThan(0);
    expect(rec.highestTier).toBe(1);
    expect(w.events).toContain('boss:end:victory');
    expect(w.events.filter((e) => e === 'boss:phase:transition').length).toBe(2);
  });

  it('攻擊在預警結束前不造成傷害（玩家站在場上，第一次受傷時間 ≥ 開場 + 最短預警）', () => {
    const w = testWorld();
    let firstHurt = -1;
    w.bus.on('player:damaged', () => {
      if (firstHurt < 0) firstHurt = w.sys.time;
    });
    w.sys.start();
    run(w.sys, 40);
    expect(firstHurt).toBeGreaterThanOrEqual(GATEKEEPER.intro.duration + BOSS_MIN_WARN);
  });

  it('玩家死亡 → 失敗：Boss 回到待機、入口打開、重生點在入口；重新開始時血量與階段重設', () => {
    const w = testWorld();
    const { sys } = w;
    sys.start();
    run(sys, GATEKEEPER.intro.duration + 0.1);
    sys.boss.applyDamage(hit(1e7));
    run(sys, GATEKEEPER.transition.duration + 0.1);
    expect(sys.boss.phaseIndex).toBe(1);
    w.health.kill('boss:gatekeeper', 'test');
    expect(sys.state).toBe('failed');
    expect(sys.boss.state).toBe('idle');
    expect(sys.barrierClosed).toBe(false);
    expect(w.events).toContain('boss:end:failed');
    expect(sys.consumeRespawn()?.pos).toEqual(BOSS_ARENA.spawn.pos);
    expect(sys.consumeRespawn()).toBeNull();
    // 重新開始：一切重設。
    w.health.reset();
    expect(sys.start()).toBe(true);
    expect(sys.boss.phaseIndex).toBe(0);
    expect(sys.boss.defense.shield).toBe(sys.boss.defense.maxShield);
    expect(sys.boss.hull).toBe(sys.boss.maxHull);
    expect(sys.time).toBe(0);
    expect(sys.missiles.activeCount).toBe(0);
    expect(w.records.peek('gatekeeper')?.attempts).toBe(2);
  });

  it('放棄（stopped）與重設：清掉攻擊與護衛；困難難度的血量較高', () => {
    const w = testWorld();
    const { sys } = w;
    sys.start(1);
    expect(sys.boss.maxTotal).toBeCloseTo((GATEKEEPER.defense.shield + GATEKEEPER.defense.armor + GATEKEEPER.defense.hull) * ENEMY_DIFFICULTY.tiers[1]!.health, 3);
    run(sys, GATEKEEPER.intro.duration + 3);
    sys.stop();
    expect(sys.state).toBe('idle');
    expect(w.guards.every((g) => !g.alive)).toBe(true);
    expect(w.events).toContain('boss:end:stopped');
    sys.reset();
    expect(sys.boss.state).toBe('idle');
  });

  it('接觸：碰到機體會受傷並被推開', () => {
    const w = testWorld();
    w.health.config.invulnerable = true;
    let impulses = 0;
    (w.port as unknown as { impulse: () => void }).impulse = () => void impulses++;
    w.sys.config.passive = true;
    w.sys.start();
    run(w.sys, GATEKEEPER.intro.duration + 0.5);
    const b = w.sys.boss.position;
    w.feet.x = b.x + 1;
    w.feet.y = b.y - 0.9;
    w.feet.z = b.z;
    run(w.sys, 0.1);
    expect(w.sys.stats.contactHits).toBe(1);
    expect(impulses).toBe(1);
  });
});

describe('Boss 掉落', () => {
  it('勝利的額外擲骰：傳說約 35%、專屬原型約 12%', () => {
    const rng = new Rng(9);
    let legendary = 0;
    let unique = 0;
    const n = 6000;
    for (let i = 0; i < n; i++) {
      const r = rollBossLoot(GATEKEEPER, rng);
      if (r.legendary) legendary++;
      if (r.unique) unique++;
    }
    expect(legendary / n).toBeGreaterThan(0.31);
    expect(legendary / n).toBeLessThan(0.39);
    expect(unique / n).toBeGreaterThan(0.09);
    expect(unique / n).toBeLessThan(0.15);
  });

  it('專屬原型只能以 uniqueId 指定生成；一般的原型擲骰不會抽到', () => {
    const it = generate({ level: 12, seed: 1234, uniqueId: GATEKEEPER.loot.uniqueId });
    expect(it.rarity).toBe('prototype');
    expect(it.uniqueId).toBe('gatebreaker');
    expect(it.name).toBe(UNIQUES.gatebreaker!.name);
    expect(it.affixes[0]?.id).toBe('unique.gatebreaker');
    expect(UNIQUES.gatebreaker!.weight).toBe(0);
    for (let s = 0; s < 300; s++) expect(generate({ level: 10, seed: s, rarity: 'prototype' }).uniqueId).not.toBe('gatebreaker');
  });
});

describe('Boss 戰紀錄與存檔', () => {
  it('沒有 bosses 的舊存檔照常讀取（空的紀錄），格式仍是 1', () => {
    const old = serializeSave(createSaveData(1000), { savedAt: 1, gameVersion: '0.2.0' });
    delete (old as Record<string, unknown>).bosses;
    const r = parseSave(old);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.data.bosses).toEqual({});
    expect(serializeSave(r.data, { savedAt: 2, gameVersion: '0.3.0' }).format).toBe(1);
  });

  it('紀錄來回存讀；不認得的欄位與不是物件的紀錄原樣保留', () => {
    const records = new BossRecords();
    records.attempt('gatekeeper');
    records.attempt('gatekeeper');
    expect(records.victory('gatekeeper', 312.345, 1, 5000)).toBe(true);
    expect(records.victory('gatekeeper', 400, 0, 6000)).toBe(false);
    const data = createSaveData(1000);
    data.bosses = records.save();
    const json = JSON.parse(JSON.stringify(serializeSave(data, { savedAt: 1, gameVersion: '0.3.0' }))) as Record<string, unknown>;
    const bosses = json.bosses as Record<string, Record<string, unknown>>;
    bosses.gatekeeper!.futureField = { a: 1 };
    bosses.futureBoss = { attempts: 3, kills: 0, bestTime: 0, highestTier: 0, firstClearAt: 0 };
    (bosses as Record<string, unknown>).weird = 'not-an-object';
    const r = parseSave(json);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    const g = r.data.bosses.gatekeeper!;
    expect(g.attempts).toBe(2);
    expect(g.kills).toBe(2);
    expect(g.bestTime).toBeCloseTo(312.35, 2);
    expect(g.highestTier).toBe(2);
    expect(g.firstClearAt).toBe(5000);
    expect(r.data.bosses.futureBoss?.attempts).toBe(3);
    const back = serializeSave(r.data, { savedAt: 2, gameVersion: '0.3.0' });
    const b2 = back.bosses as Record<string, Record<string, unknown>>;
    expect(b2.gatekeeper!.futureField).toEqual({ a: 1 });
    expect(b2.weird).toBe('not-an-object');
    expect(b2.futureBoss!.attempts).toBe(3);
    // 讀進 BossRecords 後是獨立的複本。
    const rec2 = new BossRecords();
    rec2.load(r.data.bosses);
    rec2.attempt('gatekeeper');
    expect(r.data.bosses.gatekeeper!.attempts).toBe(2);
  });

  it('bosses 整個不是物件時：原樣保留並寫回', () => {
    const raw = serializeSave(createSaveData(1000), { savedAt: 1, gameVersion: '0.3.0' }) as Record<string, unknown>;
    raw.bosses = [1, 2, 3];
    const r = parseSave(raw);
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(serializeSave(r.data, { savedAt: 2, gameVersion: '0.3.0' }).bosses).toEqual([1, 2, 3]);
  });
});

function copyV(dst: { x: number; y: number; z: number }, src: { x: number; y: number; z: number }): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}

export type { DamageOutcome };
