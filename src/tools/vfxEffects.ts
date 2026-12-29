// 特效展示台的節目表（M7-01，#vfx）：每個特效怎麼觸發、鏡頭多遠、四個時間點各在什麼時候。
// 一律走正式的遊戲系統（手雷、超載、敵人與 Boss 的攻擊、機關、掉落物），所以之後換掉特效時，展示台不用跟著改。
// id 和對照表 bindings.ts 相同；掉落物（稀有度）與層擊破以外的特效都必須在對照表裡（tests/vfx-stage.test.ts 檢查兩邊一致）。
import type { AttackDef, EnemyDef } from '@/ai/EnemyDef';
import type { Enemy } from '@/ai/Enemy';
import { ALL_ENEMY_DEFS, enemyDefById } from '@/ai/enemies/roster';
import type { BossAttackDef } from '@/boss/BossDef';
import { BIOME_BOSSES } from '@/boss/bosses';
import { createDamageInfo } from '@/combat/Damage';
import { ELEMENTS, ELEMENT_IDS, layerMultiplier, type DefenseLayer, type ElementId } from '@/combat/DamagePipeline';
import { ELITE_AFFIX_IDS, ELITE_AFFIXES, ELITE_BEHAVIOR, type EliteAffixId } from '@/elites/EliteAffixes';
import type { FxBinding } from '@/fx/language/bindings';
import { COLD_AIR_RECIPES } from '@/fx/recipes/coldAir';
import { ELEMENT_RECIPES } from '@/fx/recipes/elements';
import { LOOT_RECIPES } from '@/fx/recipes/loot';
import { MOVEMENT_RECIPES } from '@/fx/recipes/movement';
import { IMPACT_RECIPES } from '@/fx/recipes/impacts';
import { KILL_RECIPES } from '@/fx/recipes/kills';
import { LAYER_RECIPES } from '@/fx/recipes/layers';
import { BOSS_RECIPES } from '@/fx/recipes/boss';
import { WARDEN_RECIPES } from '@/fx/recipes/wardens';
import { GARDEN_AIR_RECIPES } from '@/fx/recipes/gardenAir';
import { HEAT_AIR_RECIPES } from '@/fx/recipes/heatAir';
import { DEMO_RECIPES } from '@/fx/recipes/demo';
import { GRENADE_RECIPES } from '@/fx/recipes/grenades';
import { OVERDRIVE_RECIPES } from '@/fx/recipes/overdrives';
import { VENT_RECIPES } from '@/fx/recipes/vents';
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';
import type { VfxHandle } from '@/fx/vfx/VfxSystem';
import { generateModule } from '@/gear/ModuleGenerator';
import { GRENADE_TYPES } from '@/grenades/GrenadeConfig';
import { PRESS_CONFIG } from '@/hazards/ForgeHazards';
import { VENT_CONFIG } from '@/hazards/VentSystem';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import type { ChestDef } from '@/loot/Chests';
import { generate } from '@/loot/WeaponGenerator';
import { WARDEN_IDS } from '@/world/glyphs';
import { RUIN_THEMES } from '@/world/ruins/themes';
import { OVERDRIVE_TYPES } from '@/overdrive/OverdriveConfig';
import type { VfxPort } from '@/tools/vfxStage';
import type { StageVariant } from '@/tools/vfxLevel';
import { ALL_ARCHETYPES } from '@/weapons/archetypes';

/** 一個時間點：from 'start' = 開始後 t 秒；'mark' = 關鍵時刻（生效、引爆、攻擊結束）後 t 秒。四個依序發生。 */
export interface StageShot {
  label: string;
  from: 'start' | 'mark';
  t: number;
}

export interface StageCamera {
  /** 看向的點、水平距離與高度（m，相對看向的點）。 */
  target: readonly [number, number, number];
  distance: number;
  height: number;
  /** 三個方向轉成正北、正東、正南（Boss 場：避開四根柱子）；省略 = 斜 18°，看得到立體感。 */
  square?: boolean;
}

export interface StageEffect {
  id: string;
  name: string;
  /** 對照表的群組，或 loot（掉落物，稀有度自成系統）。 */
  group: FxBinding['group'] | 'loot';
  variant: StageVariant;
  camera: StageCamera;
  /** 第一人稱：玩家面向三種背景各跑一次（開火要看到槍口與彈著）。 */
  firstPerson?: boolean;
  /** 清場、擺好角色與敵人。 */
  setup(p: VfxPort): void;
  /** 開始前每一步呼叫，回傳 true = 開始計時（省略 = 立刻開始）。 */
  begin?(p: VfxPort): boolean;
  /** 開始後每一步呼叫（關鍵時刻之前），回傳 true = 關鍵時刻。 */
  mark?(p: VfxPort): boolean;
  /** 開始後每一步（t = 開始後的秒數）。 */
  each?(p: VfxPort, t: number): void;
  shots: readonly [StageShot, StageShot, StageShot, StageShot];
}

const s = (label: string, from: 'start' | 'mark', t: number): StageShot => ({ label, from, t });
const cam = (distance: number, height: number, y = 1.2, x = 0, z = 0): StageCamera => ({ target: [x, y, z], distance, height });
const D = Math.PI / 180;

// ── 共用的擺設 ───────────────────────────────────────────

const placePlayer = (p: VfxPort, x: number, z: number, yaw = 0, pitch = 0): void => {
  p.player.teleport({ x, y: 0, z }, yaw, pitch);
  p.input.view.set(yaw, pitch);
};

/** 站著不動、不攻擊的敵人（當作受擊對象與尺度參考）。 */
const dummy = (p: VfxPort, id: string, x: number, z: number, elite?: EliteAffixId[]): Enemy | null => {
  p.ai.AI_CONFIG.enabled = false;
  const def = enemyDefById(id)!;
  const e = p.enemies.spawn(def, { x, y: def.locomotion === 'flying' ? 2.6 : 0.05, z }, { loot: false, difficulty: 0, ...(elite ? { elite } : {}) });
  if (e) e.yaw = Math.PI;
  return e;
};

const mute = (e: Enemy): void => {
  for (let i = 0; i < e.attacks.cooldowns.length; i++) e.attacks.cooldowns[i] = 99;
};

const once = (fn: (p: VfxPort) => void): ((p: VfxPort) => boolean) => (p) => {
  fn(p);
  return true;
};

/** 接管輸入：站著不動、依時間（s）按住開火。 */
function holdFire(p: VfxPort, firing: (t: number) => boolean): void {
  let t = 0;
  let prev = 0;
  const { yaw, pitch } = p.input.view;
  p.input.setFrameSource((out) => {
    t += 1 / p.game.loop.config.hz;
    const held = firing(t) ? p.actionBit.fire : 0;
    out.move.x = out.move.y = 0;
    out.yaw = yaw;
    out.pitch = pitch;
    out.held = held;
    out.pressed = held & ~prev;
    out.released = prev & ~held;
    prev = held;
    return true;
  });
}

const HOLD_SHOTS = [s('0.5 秒', 'start', 0.5), s('1.5 秒', 'start', 1.5), s('3 秒', 'start', 3), s('4.5 秒', 'start', 4.5)] as const;

// ── 己方技能 ─────────────────────────────────────────────

function grenades(): StageEffect[] {
  return Object.values(GRENADE_TYPES).map((g) => {
    let before = 0;
    const field = g.field?.duration ?? 0;
    return {
      id: `grenade.${g.id}`,
      name: g.name,
      group: 'grenade',
      variant: 'base',
      camera: cam(field > 0 ? 15 : 12, 5.5),
      setup(p) {
        p.loot.backpack.setModule('grenade', generateModule({ slot: 'grenade', variant: g.id, level: 1, seed: 7, rarity: 'rare' }));
        for (const [x, z] of [[-2.6, -1.4], [2.4, -1.8], [0.4, -3.4]] as const) dummy(p, 'sentinel', x, z);
        // 碎裂手雷會彈跳到引信結束：丟低一點，停在場中央。
        placePlayer(p, 0, 11, 0, g.id === 'frag' ? -0.16 : 0.03);
        p.support.grenades.clear();
        p.support.grenades.refill();
        before = p.support.grenades.stats.detonated;
      },
      begin: (p) => p.support.grenades.throwNow(),
      mark(p) {
        if (field === 0) return p.support.grenades.stats.detonated > before;
        let on = false;
        p.support.grenades.pool.forEachActive((x) => void (on ||= x.state === 'field'));
        return on;
      },
      shots:
        field > 0
          ? [s('飛行', 'start', 0.35), s('展開', 'mark', 0.3), s('拉扯', 'mark', field * 0.7), s('塌縮', 'mark', field + 0.06)]
          : [s('飛行', 'start', 0.35), s('爆發', 'mark', 0.04), s('展開', 'mark', 0.22), s('殘留', 'mark', 0.9)],
    } satisfies StageEffect;
  });
}

function overdrives(): StageEffect[] {
  return Object.values(OVERDRIVE_TYPES).map((o) => {
    const k = o.strike;
    return {
      id: `overdrive.${o.id}`,
      name: o.name,
      group: 'overdrive',
      variant: 'base',
      camera: k ? cam(19, 8) : cam(13, 5, 1.2, 0, 3),
      // 超頻的效果在槍上：第一人稱連射。
      firstPerson: o.rate !== undefined,
      setup(p) {
        p.loot.backpack.setModule('overdrive', generateModule({ slot: 'overdrive', variant: o.id, level: 1, seed: 7, rarity: 'rare' }));
        if (o.rate) {
          p.weapons.equip(0, ALL_ARCHETYPES[0]!);
          p.weapons.selectSlot(0);
          holdFire(p, (t) => t > 0.4 && t % 0.8 < 0.5);
        } else {
          for (const [x, z] of [[-3, -1], [3, -1.5], [0, -4]] as const) dummy(p, 'sentinel', x, z);
          placePlayer(p, 0, k ? 14 : 8, 0, k ? -Math.atan2(1.6, 14) : 0);
        }
        p.support.overdrive.reset();
        p.support.overdrive.addCharge(1);
      },
      begin: (p) => p.support.overdrive.activate(),
      shots: k
        ? [s('預兆', 'start', k.delay * 0.45), s('臨界', 'start', k.delay * 0.92), s('砲擊', 'start', k.delay + k.interval * 1.4), s('殘留', 'start', k.delay + k.shells * k.interval + 0.5)]
        : [s('啟動', 'start', 0.12), s('展開', 'start', 0.6), s('期間', 'start', o.duration * 0.6), s('結束', 'start', o.duration + 0.15)],
    } satisfies StageEffect;
  });
}

/** 真的打一下：和子彈一樣走 applyDamage 與 combat:damage（at = 命中點的高度；melee 從側面揮過去）。 */
function strike(p: VfxPort, e: Enemy, amount: number, o: { element?: ElementId | null; crit?: boolean; at?: number; melee?: boolean; kind?: 'status' } = {}): void {
  if (!e.alive) return;
  const { camera } = p;
  const m = e.def.movement;
  const c = e.getCenter({ x: 0, y: 0, z: 0 });
  if (o.at !== undefined) c.y = e.loco.position.y + o.at;
  // 朝著鏡頭的那一側，看得到命中的地方。
  const l = Math.hypot(camera.position.x - c.x, camera.position.z - c.z) || 1;
  const nx = (camera.position.x - c.x) / l;
  const nz = (camera.position.z - c.z) / l;
  const d = createDamageInfo();
  d.amount = amount;
  d.source = 'player';
  d.weaponId = 'vfx';
  d.target = e;
  d.isCrit = o.crit === true;
  d.zone = d.isCrit ? 'crit' : 'body';
  d.kind = o.kind ?? (o.melee ? 'melee' : 'hitscan');
  d.element = o.element ?? null;
  Object.assign(d.point, { x: c.x + nx * m.radius * 0.8, y: c.y, z: c.z + nz * m.radius * 0.8 });
  Object.assign(d.normal, { x: nx, y: 0, z: nz });
  // 近戰沿畫面橫向揮，看得出往哪裡碎。
  Object.assign(d.dir, o.melee ? { x: nz, y: 0, z: -nx } : { x: -nx, y: 0, z: -nz });
  const out = e.applyDamage(d);
  d.isKill = out.killed;
  d.amount = out.amount ?? d.amount;
  d.layer = out.layer ?? null;
  p.bus.emit('combat:damage', d);
}

/** 展示用的敵人：指定護盾與裝甲（和難度加成的敵人相同的欄位）。 */
function armored(p: VfxPort, id: string, x: number, z: number, shield: number, armor: number): Enemy | null {
  const e = dummy(p, id, x, z);
  if (e) {
    e.defense.setMax(shield, armor);
    e.hull = e.maxHull;
  }
  return e;
}

function elements(): StageEffect[] {
  return (Object.keys(ELEMENTS) as ElementId[]).map((id) => {
    let next = 0;
    return {
      id: `element.${id}`,
      name: `${ELEMENTS[id].name}（${ELEMENTS[id].status}）`,
      group: 'element',
      variant: 'base',
      camera: cam(4.6, 1.2, 1),
      setup(p) {
        next = 0;
        placePlayer(p, 0, 12);
        for (const [x, z] of [[0, 0], [-2.6, -0.8], [2.6, -1]] as const) armored(p, 'sentinel', x, z, 0, 0);
      },
      // 每 0.3 秒打一下並觸發，持續 1.5 秒（燃燒與腐蝕疊滿、冷凍凍結、電弧連鎖）。
      each(p, t) {
        const target = p.enemies.enemies[0];
        if (!target?.alive || t < next || t > 1.5) return;
        next += 0.3;
        strike(p, target, 1, { element: id, at: 1.25 });
        if (t > 0.2) p.statusEffects.apply(target, id, 1, 1, 'player', 'vfx');
      },
      shots: [s('命中', 'start', 0.1), s('觸發', 'start', 0.42), s('持續', 'start', 1.7), s('殘留', 'start', id === 'cryo' ? 3.6 : id === 'corrosive' ? 5.8 : id === 'thermal' ? 4.8 : 2.4)],
    } satisfies StageEffect;
  });
}

function layers(): StageEffect[] {
  return (['shield', 'armor', 'hull'] as const satisfies readonly DefenseLayer[]).map((layer) => {
    let next = 0;
    let n = 0;
    return {
      id: `layer.${layer}`,
      name: { shield: '護盾', armor: '裝甲', hull: '機體' }[layer],
      group: 'layer',
      variant: 'base',
      camera: cam(4.2, 1, 1.05),
      setup(p) {
        next = 0.2;
        n = 0;
        placePlayer(p, 0, 12);
        armored(p, 'sentinel', 0, 0, layer === 'shield' ? 100 : 0, layer === 'armor' ? 100 : 0);
      },
      // 打到剩 15%（快破），再打穿。
      each(p, t) {
        const e = p.enemies.enemies[0];
        if (!e || t < next) return;
        const step = [0.3, 0.3, 0.25, 0.6][n] ?? 0;
        if (step === 0) return;
        next += n === 2 ? 0.9 : 0.4;
        n++;
        strike(p, e, (layer === 'hull' ? e.maxHull * (n === 4 ? 2 : step) : step * 100) / (layer === 'armor' ? 0.8 : 1), { at: 0.9 + 0.25 * (n % 3) });
      },
      shots: [s('命中', 'start', 0.28), s('快破', 'start', 1.6), s(layer === 'hull' ? '擊毀' : '破裂', 'start', 1.98), s('之後', 'start', 2.4)],
    } satisfies StageEffect;
  });
}

/** 四種元素的命中：打在不抗性的那一層（電弧打護盾、腐蝕打裝甲，其他打機體），每 0.5 秒一下，不觸發狀態。 */
function elementHits(): StageEffect[] {
  return ELEMENT_IDS.map((id) => {
    let next = 0;
    return {
      id: `element.${id}.hit`,
      name: `${ELEMENTS[id].name}命中`,
      group: 'part',
      variant: 'base',
      camera: cam(3.2, 0.5, 1.2),
      setup(p) {
        next = 0.2;
        placePlayer(p, 0, 12);
        armored(p, 'sentinel', 0, 0, id === 'arc' ? 100 : 0, id === 'corrosive' ? 100 : 0);
      },
      each(p, t) {
        const e = p.enemies.enemies[0];
        if (!e || t < next) return;
        next += 0.5;
        strike(p, e, 1, { element: id, at: 1.2 });
      },
      shots: [s('命中', 'start', 0.24), s('0.1 秒', 'start', 0.3), s('0.2 秒', 'start', 0.4), s('第二下', 'start', 0.76)],
    } satisfies StageEffect;
  });
}

/** 弱點與擋下（Boss 免疫、能量盾、反射共用）：每 0.4 秒打一下。 */
function hits(): StageEffect[] {
  return (['weak', 'block'] as const).map((kind) => {
    let next = 0;
    return {
      id: `hit.${kind}`,
      name: kind === 'weak' ? '弱點' : '擋下',
      group: 'part',
      variant: 'base',
      camera: cam(4.2, 1, 1.05),
      setup(p) {
        next = 0.2;
        placePlayer(p, 0, 12);
        armored(p, 'sentinel', 0, 0, 0, 0);
      },
      each(p, t) {
        const e = p.enemies.enemies[0];
        if (!e || t < next) return;
        next += 0.4;
        strike(p, e, kind === 'weak' ? 0.5 : 0, { crit: kind === 'weak', at: kind === 'weak' ? 1.62 : 1.2 });
      },
      shots: [s('命中', 'start', 0.24), s('0.08 秒', 'start', 0.29), s('第二下', 'start', 0.66), s('之後', 'start', 0.85)],
    } satisfies StageEffect;
  });
}

/** 八種擊殺：真的打死一隻（過度傷害用一般武器打 2.5 倍機體）。 */
function kills(): StageEffect[] {
  return KILL_RECIPES.filter((r) => r.id !== 'kill.flash').map((r) => {
    const style = r.id.slice(5);
    const element = style in ELEMENTS ? (style as ElementId) : null;
    return {
      id: r.id,
      name: r.name,
      group: 'part',
      variant: 'base',
      camera: cam(5, 1.1, 0.95),
      setup(p) {
        placePlayer(p, 0, 12);
        const e = armored(p, 'sentinel', 0, 0, 0, 0);
        if (e && element) p.statusEffects.apply(e, element, 0.01, 1, 'player', 'vfx');
      },
      begin: once((p) => {
        const e = p.enemies.enemies[0];
        if (e) strike(p, e, style === 'over' ? e.maxHull * 2.5 : (e.hull * 1.02) / (element ? layerMultiplier(element, 'hull') : 1), { element, crit: style === 'weak', melee: style === 'melee', at: style === 'weak' ? 1.6 : 1.1 });
      }),
      shots: [s('擊殺', 'start', 0.05), s('0.18 秒', 'start', 0.18), s('0.35 秒', 'start', 0.35), s('0.7 秒', 'start', 0.7)],
    } satisfies StageEffect;
  });
}

function weak(): StageEffect[] {
  return [
    {
      id: 'weak.enemy',
      name: '敵人弱點',
      group: 'weak',
      variant: 'base',
      camera: cam(9, 2.4, 1.4),
      setup(p) {
        placePlayer(p, 0, 12);
        ['sentinel', 'hound', 'bulwark', 'stinger', 'longsight'].forEach((id, i) => dummy(p, id, (i - 2) * 2.8, 0));
      },
      shots: HOLD_SHOTS,
    },
    {
      id: 'weak.bossCore',
      name: 'Boss 晶核',
      group: 'weak',
      variant: 'boss:skyCity',
      camera: { ...cam(14, 9, 5), square: true },
      setup: (p) => startBoss(p),
      begin(p) {
        if (p.boss.system.boss.state !== 'fight') return false;
        // 晶核循環只有第二階段以後才有。
        if (!p.boss.system.boss.phase.coreCycle) {
          const i = p.boss.def.phases.findIndex((x) => x.coreCycle);
          if (i >= 0) p.boss.system.boss.enterPhase(i);
          p.boss.system.boss.defense.shield = 0;
        }
        p.boss.forceCore();
        return true;
      },
      // 花瓣翻開後晶核在機體上方，要從高處看。
      shots: [s('開啟中', 'start', 0.7), s('露出', 'start', 1.6), s('持續', 'start', 4), s('關閉中', 'start', 7.1)],
    },
    {
      id: 'weak.ward',
      name: '織網者給的護盾',
      group: 'weak',
      variant: 'base',
      camera: cam(8, 2.4, 1.3),
      setup(p) {
        placePlayer(p, 0, 12);
        dummy(p, 'sentinel', -1.8, 0);
        dummy(p, 'hound', 1.8, 0);
      },
      begin: once((p) => p.enemies.enemies.forEach((e) => e.grantWard(100, 5, e.id))),
      shots: [s('套上', 'start', 0.1), s('持續', 'start', 1), s('持續', 'start', 3), s('結束', 'start', 5.1)],
    },
  ];
}

// ── 敵人 ─────────────────────────────────────────────────

/** 出手之後，兩張「生效」與「殘留」各在幾秒：依攻擊種類的飛行或位移時間。 */
function afterRelease(a: Readonly<AttackDef>): readonly [number, number] {
  switch (a.kind) {
    case 'lob':
      return [a.lobTime * 0.6, a.lobTime + 0.08];
    case 'leap':
      return [a.leapTime * 0.6, a.leapTime + 0.08];
    case 'dive':
      return [a.diveTime * 0.5, a.diveTime + 0.1];
    case 'ward':
    case 'deploy':
      return [0.1, 0.8];
    case 'projectile':
      return [Math.max(0.05, (a.burst - 1) * a.burstInterval * 0.6), Math.max(0.35, a.burst * a.burstInterval + 0.1)];
    default:
      return [0.05, 0.35];
  }
}

function enemyAttacks(defs: readonly EnemyDef[]): StageEffect[] {
  return defs.flatMap((def) =>
    def.attacks.map((a, index): StageEffect => {
      const warn = a.telegraph?.duration ?? 0;
      const [burst, end] = afterRelease(a);
      const d = Math.min(Math.max(10, a.rangeMin + 1), Math.max(1.6, a.rangeMax * 0.85), 26);
      const support = a.kind === 'ward' || a.kind === 'deploy';
      const far = Math.min(23, Math.max(9.5, d * 1.3));
      return {
        id: `enemy.${def.id}.${a.id}`,
        name: `${def.name}・${a.name}`,
        group: 'enemyAttack',
        variant: 'base',
        camera: cam(far, far * 0.45, 0.8),
        setup(p) {
          placePlayer(p, 0, d / 2);
          p.ai.AI_CONFIG.enabled = true;
          const z = -d / 2;
          const e = p.enemies.spawn(def, { x: 0, y: def.locomotion === 'flying' ? 3 : 0.05, z }, { loot: false, difficulty: 0 });
          if (e) e.yaw = Math.PI;
          // 支援能力要有受益者。
          if (support) for (const x of [-3, 3]) p.enemies.spawn(enemyDefById('sentinel')!, { x, y: 0.05, z: z + 1 }, { loot: false, difficulty: 0 });
        },
        begin(p) {
          const e = p.enemies.enemies[0];
          if (!e) return true;
          for (const o of p.enemies.enemies) {
            mute(o);
            if (!o.perception.detected) o.perception.onDamaged(p.player.position);
          }
          e.attacks.cooldowns[index] = 0;
          e.attacks.delay = 0;
          return e.attacks.current === a;
        },
        mark: (p) => p.enemies.enemies[0]?.attacks.phase !== 'windup',
        each(p) {
          for (const o of p.enemies.enemies) if (o.attacks.phase === 'idle') mute(o);
        },
        shots:
          warn > 0
            ? [s('預兆', 'start', warn * 0.45), s('臨界', 'start', warn * 0.92), s('生效', 'mark', burst), s('殘留', 'mark', end)]
            : [s('出手', 'mark', 0.03), s('飛行', 'mark', 0.15), s('命中', 'mark', burst + 0.2), s('殘留', 'mark', end + 0.4)],
      };
    }),
  );
}

function elites(): StageEffect[] {
  const fuse = ELITE_BEHAVIOR.volatile.fuse;
  return Object.values(ELITE_AFFIXES).map((x): StageEffect => {
    const dying = x.id === 'volatile' || x.id === 'splitter';
    return {
      id: `elite.${x.id}`,
      name: `精英・${x.name}`,
      group: 'elite',
      variant: 'base',
      camera: cam(dying ? 11 : 7.5, 3, 1.2),
      setup(p) {
        placePlayer(p, 0, 11);
        dummy(p, 'sentinel', 0, 0, [x.id]);
      },
      // 反射、傳送在交戰中才運作；死亡類的詞綴直接擊毀。
      begin(p) {
        const e = p.enemies.enemies[0];
        e?.perception.onDamaged(p.player.position);
        if (dying) e?.killSelf('vfx');
        else if (x.id === 'berserk' && e) e.hull = e.maxHull * 0.2;
        return true;
      },
      shots: x.id === 'volatile' ? [s('預兆', 'start', fuse * 0.45), s('臨界', 'start', fuse * 0.92), s('生效', 'start', fuse + 0.14), s('殘留', 'start', fuse + 0.5)] : dying ? [s('擊毀', 'start', 0.1), s('0.7 秒', 'start', 0.7), s('1.2 秒', 'start', 1.2), s('2 秒', 'start', 2)] : HOLD_SHOTS,
    };
  });
}

/** 站著不動的精英（AI 停用）：每一種身形的取景用 json 的 camera 覆寫。 */
function eliteStill(id: string, name: string, affixes: EliteAffixId[], def = 'sentinel'): StageEffect {
  return {
    id: `elite.${id}`,
    name,
    group: 'elite',
    variant: 'base',
    camera: cam(7.5, 1.7, 1.2),
    setup(p) {
      placePlayer(p, 0, 11);
      dummy(p, def, 0, 0, affixes);
    },
    each(p, t) {
      const e = p.enemies.enemies[0];
      if (!e?.elite) return;
      const el = e.elite;
      if (affixes.includes('reflect')) {
        const warn = el.config.reflect.warnTime;
        el.reflect = t < 1 ? 'off' : t < 1 + warn ? 'warn' : 'on';
        el.reflectTimer = t < 1 ? 9 : t < 1 + warn ? 1 + warn - t : 9;
      }
      if (affixes.includes('berserk') && t > 1.4) el.berserk = true;
    },
    shots: HOLD_SHOTS,
  };
}

function encounterWarnings(): StageEffect[] {
  return (['warp', 'pod'] as const).map((method): StageEffect => {
    const def = enemyDefById('sentinel')!;
    type Pending = VfxPort['encounters']['encounters']['pending'][number];
    let item: Pending | null = null;
    return {
      id: `encounter.${method}`,
      name: method === 'warp' ? '地面敵人傳送' : '空投生成',
      group: 'encounter',
      variant: 'base',
      camera: cam(11, 3, 2.4),
      setup(p) {
        placePlayer(p, 0, 12);
        const t = p.encounters.encounters.rules.warnTime;
        // 只借用正式的預警外觀：沒有導演在跑，所以倒數與生成由這裡處理。
        item = { spawn: { plan: { elite: null } }, def, method, pos: { x: 0, y: 0, z: 0 }, floorY: 0, t, duration: t } as unknown as Pending;
        p.encounters.encounters.pending.push(item);
      },
      each(p, t) {
        if (!item) return;
        item.t = item.duration - t;
        if (item.t > 0) return;
        p.encounters.encounters.pending.length = 0;
        item = null;
        dummy(p, 'sentinel', 0, 0);
      },
      shots: [s('預兆', 'start', 0.4), s('臨界', 'start', 0.92), s('生成', 'start', 1.05), s('之後', 'start', 1.6)],
    };
  });
}

// ── Boss ─────────────────────────────────────────────────

function startBoss(p: VfxPort, z = 10): void {
  placePlayer(p, 0, z);
  // 只看指定的攻擊：進入階段時不召喚護衛（資料只在展示台的這次載入改寫）。
  for (const phase of p.boss.def.phases) phase.guardsOnEnter = 0;
  p.boss.system.config.passive = true;
  p.boss.start(0);
}

/** Boss 攻擊的四個時間點。落冰、鍛擊與花區在蓄力（warn）之後才出現範圍圈，圈的時間是 fallTime／grow；一瞬間生效的要拍在當下。 */
function bossShots(a: BossAttackDef): StageEffect['shots'] {
  const grow = a.kind === 'icefall' || a.kind === 'hammerfall' ? a.fallTime : a.kind === 'bloomField' ? a.grow : 0;
  const from = grow > 0 ? a.warn : 0;
  const warn = grow || a.warn;
  const after = grow > 0 || a.kind === 'heatBurst' ? 0.08 : 0.45;
  return [s('預兆', 'start', from + warn * 0.45), s('臨界', 'start', from + warn * 0.92), s('生效', 'start', from + warn + after), s('結束', 'mark', 0.15)];
}

function bossAttacks(): StageEffect[] {
  return Object.entries(BIOME_BOSSES).flatMap(([biome, def]) =>
    def.attacks.map((a: BossAttackDef): StageEffect => ({
      id: `boss.${def.id}.${a.id}`,
      name: `${def.name}・${a.name}`,
      group: 'bossAttack',
      variant: `boss:${biome}`,
      camera: { ...cam(27, 21, 0), square: true },
      setup: (p) => startBoss(p),
      begin(p) {
        p.boss.castAttack(a.id);
        return p.boss.system.scheduler.channels[a.channel].current === a;
      },
      mark: (p) => p.boss.system.scheduler.channels[a.channel].current !== a,
      shots: bossShots(a),
    })),
  );
}

// ── 機關 ─────────────────────────────────────────────────

function hazards(): StageEffect[] {
  const at = (id: string, name: string, camera: StageCamera, shots: StageEffect['shots'] = HOLD_SHOTS): StageEffect => ({
    id: `hazard.${id}`,
    name,
    group: 'hazard',
    variant: `hazard:${id}` as StageVariant,
    camera,
    // 時鐘歸零：預警永遠在同一個時刻開始。
    setup(p) {
      placePlayer(p, 0, 12);
      p.hazards.vents.clock = 0;
      p.hazards.forge.clock = 0;
      p.hazards.movers.clock = 0;
    },
    shots,
  });
  const v = VENT_CONFIG;
  const q = PRESS_CONFIG;
  return [
    at('molten', '熔融地面', cam(11, 4.5, 0.5)),
    at('press', '液壓機', cam(11, 3, 2.6), [s('預兆', 'start', q.idle + q.warn * 0.45), s('臨界', 'start', q.idle + q.warn * 0.92), s('壓下', 'start', q.idle + q.warn + q.slam + 0.1), s('升起', 'start', q.idle + q.warn + q.slam + q.hold + q.rise * 0.6)]),
    at('vent', '液氮噴口', cam(11, 3, 2.6), [s('預兆', 'start', v.idle + v.warn * 0.45), s('臨界', 'start', v.idle + v.warn * 0.92), s('噴發', 'start', v.idle + v.warn + v.active * 0.5), s('結束', 'start', v.idle + v.warn + v.active + 0.15)]),
    at('spore', '孢子霧', cam(10, 4, 0.8)),
    {
      ...at('barrier', 'Boss 場屏障', { target: [0, 3, 26], distance: 15, height: 2 }),
      variant: 'boss:skyCity',
      setup: (p) => startBoss(p),
    },
    at('belt', '輸送帶', cam(11, 4.5, 0.5)),
    at('ice', '結冰地面', cam(11, 4.5, 0.5)),
    at('vine', '彈射藤蔓', cam(12, 4, 1.5)),
    at('mover', '移動平台', cam(12, 3, 2)),
  ];
}

// ── 武器、目標與掉落物 ───────────────────────────────────

function weapons(): StageEffect[] {
  const fire = (id: string, name: string, archetype: string): StageEffect => {
    let t0 = 0;
    return {
      id,
      name,
      group: 'weapon',
      variant: 'base',
      camera: cam(9, 2),
      firstPerson: true,
      setup(p) {
        const def = ALL_ARCHETYPES.find((d) => d.archetype === archetype) ?? ALL_ARCHETYPES[0]!;
        p.weapons.equip(0, def);
        p.weapons.selectSlot(0);
        t0 = 0;
        // 先等收槍與舉槍的動作，再連射 0.9 秒。
        holdFire(p, (t) => {
          t0 = t;
          return t > 0.9 && t < 1.8;
        });
      },
      begin: () => t0 > 0.9,
      shots: [s('開火', 'start', 0.034), s('連射', 'start', 0.2), s('連射', 'start', 0.7), s('停火', 'start', 1.3)],
    };
  };
  return [
    ...ALL_ARCHETYPES.map((d) => fire(`weapon.${d.archetype}`, `開火・${d.name}`, d.archetype)),
    { ...fire('weapon.plasmaBolt', '電漿彈（飛行中）', 'plasmaLauncher'), shots: [s('0.08 秒', 'start', 0.08), s('0.16 秒', 'start', 0.16), s('0.3 秒', 'start', 0.3), s('0.5 秒', 'start', 0.5)] },
    {
      id: 'weapon.explosion',
      name: '爆炸',
      group: 'weapon',
      variant: 'base',
      camera: cam(11, 4),
      setup: (p) => placePlayer(p, 0, 12),
      begin: once((p) => p.weaponFx.spawnExplosion({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, 4)),
      shots: [s('爆發', 'start', 0.04), s('展開', 'start', 0.12), s('散去', 'start', 0.3), s('殘留', 'start', 1)],
    },
  ];
}

/** 任務目標的取景：正式的 MissionVisuals 加上假的任務狀態。 */
const mission = (id: string, name: string, camera: StageCamera, state: Parameters<VfxPort['mission']['show']>[0], biome?: string): StageEffect => ({
  id: `objective.${id}`,
  name,
  group: 'objective',
  variant: 'base',
  camera,
  setup(p) {
    placePlayer(p, 0, 12);
    p.mission.show(state, biome);
  },
  shots: HOLD_SHOTS,
});

function objectives(): StageEffect[] {
  const terminal = (id: string, name: string, active: boolean): StageEffect => ({
    id: `objective.${id}`,
    name,
    group: 'objective',
    variant: 'base',
    camera: cam(4.5, 1.4, 0.9),
    setup(p) {
      placePlayer(p, 0, 12);
      p.encounters.terminals.set([{ pos: [0, 0, 0], yaw: 0, prompt: () => ({ press: '' }), holdTime: null, onPress: () => {}, active: () => active }]);
      p.encounters.terminals.refresh();
    },
    shots: HOLD_SHOTS,
  });
  return [
    {
      id: 'objective.grapple',
      name: '抓鉤點',
      group: 'objective',
      variant: 'hazard:grapple',
      camera: cam(9, 1, 3.4),
      setup: (p) => placePlayer(p, 0, 12),
      shots: HOLD_SHOTS,
    },
    terminal('terminal', '終端（待機）', false),
    terminal('terminalActive', '終端（進行中）', true),
    mission('beacon', '上傳信標與收集器', cam(13, 5), 'beacon'),
    mission('beaconActive', '上傳進行中', cam(13, 5), 'uplink'),
    mission('core', '晶核', cam(6, 1.6, 1), 'cores'),
    mission('extract', '撤離點', cam(13, 4, 2.5), 'extract'),
    mission('gate', 'Boss 大門的字形', cam(15, 3, 3.6), 'gate'),
    mission('checkpoint', '檢查點的長明燈', cam(5, 1.6, 0.8), 'lamps'),
    mission('target', '刺殺目標', cam(9, 2, 1.8), 'target'),
  ];
}

function loot(): StageEffect[] {
  return [
    ...RARITY_IDS.map((r): StageEffect => ({
      id: `loot.${r}`,
      name: `掉落物・${RARITIES[r].name}`,
      group: 'loot',
      variant: 'base',
      camera: cam(8, 2.2, 1.2),
      setup: (p) => placePlayer(p, 0, 12),
      begin: once((p) => void p.loot.spawner.spawnWeapon(generate({ level: 10, seed: 11, rarity: r }), { x: 0, y: 1, z: 0 }, { eject: false, yaw: 0.6 })),
      shots: [s('落下', 'start', 0.15), s('落地', 'start', 1), s('1.5 秒', 'start', 1.5), s('3 秒', 'start', 3)],
    })),
    {
      id: 'loot.pickups',
      name: '彈藥、晶幣、護盾球',
      group: 'loot',
      variant: 'base',
      camera: cam(4, 1.3, 0.5),
      setup: (p) => placePlayer(p, 0, 14),
      begin: once((p) => (['ammo', 'credits', 'orb'] as const).forEach((k, i) => void p.loot.spawner.spawnPickup(k, { x: (i - 1) * 1.6, y: 0.6, z: 0 }, { eject: false }))),
      shots: HOLD_SHOTS,
    },
    chest('cache', '補給箱', { tier: 'cache' }),
    chest('chest', '寶箱', {}),
    ...WARDEN_IDS.map((w) => chest(w, `隱藏寶箱・${ruinName(w)}`, { tier: 'secret', warden: w })),
  ];
}

/** 展示台另外的取景（不是新的特效，不進對照表）：並排比較與吸取的動態。 */
export function stageExtras(): StageEffect[] {
  return [
    // 任務物件的其他狀態（顏色與形狀已在對照表的那幾項裡）。
    // 詞綴的靜止圖：站在 20 m 外、正面朝鏡頭（盲測與前後對照用）；反射護盾依秒數經過收起、合攏、展開。
    ...ELITE_AFFIX_IDS.map((x) => eliteStill(`still.${x}`, `靜止・${ELITE_AFFIXES[x].name}`, [x])),
    ...(['hound', 'bulwark', 'stinger', 'longsight', 'mite', 'weaver'] as const).flatMap((d) => [eliteStill(`body.${d}`, `身形・${d}`, ['armored', 'emp', 'splitter'], d), eliteStill(`body2.${d}`, `身形・${d} 之二`, ['volatile', 'berserk', 'swift'], d), eliteStill(`body3.${d}`, `身形・${d} 之三`, ['regen', 'reflect'], d)]),
    mission('beacon.broken', '上傳受干擾（玩家在圈外）', cam(13, 5), 'broken'),
    mission('beacon.done', '上傳完成', cam(13, 5), 'uplinkDone'),
    mission('collector', '收集器（放了一顆）', cam(7, 3), 'collector'),
    mission('collector.done', '收集器（完成）', cam(7, 3), 'collectorDone'),
    mission('extract.hold', '撤離停留中', cam(13, 5, 1), 'extractHold'),
    mission('gate.open', '大門開啟', cam(15, 3, 3.6), 'gateOpen'),
    ...Object.entries(RUIN_THEMES).filter(([b]) => ['coolantCore', 'forgeWorks', 'domeGarden'].includes(b)).map(([b, t]) => mission(`gate.${b}`, `大門・${t.name}`, cam(15, 3, 3.6), 'gate', b)),
    {
      id: 'loot.magnet',
      name: '拾取物被吸過來',
      group: 'loot',
      variant: 'base',
      camera: cam(4, 1.3, 0.5),
      setup: (p) => placePlayer(p, 0, 2.6),
      begin: once((p) => (['ammo', 'credits', 'orb'] as const).forEach((k, i) => void p.loot.spawner.spawnPickup(k, { x: (i - 1) * 0.9, y: 0.4, z: -0.2 }, { eject: false }))),
      shots: [s('落地', 'start', 0.4), s('吸起', 'start', 0.62), s('靠近', 'start', 0.7), s('收下', 'start', 1.2)],
    },
    {
      id: 'loot.lineup',
      name: '六級稀有度並排',
      group: 'loot',
      variant: 'base',
      camera: cam(11, 3, 1.6),
      setup: (p) => placePlayer(p, 0, 14),
      begin: once((p) => RARITY_IDS.forEach((r, i) => void p.loot.spawner.spawnWeapon(generate({ level: 10, seed: 11, rarity: r }), { x: (i - 2.5) * 2.4, y: 1, z: 0 }, { eject: false, yaw: 0.6 }))),
      shots: [s('落地', 'start', 0.7), s('1.5 秒', 'start', 1.5), s('3 秒', 'start', 3), s('5 秒', 'start', 5)],
    },
  ];
}

const ruinName = (w: string): string => Object.values(RUIN_THEMES).find((t) => t.warden === w)?.name ?? w;

/** 寶箱：未開啟 → 按下互動（開始條件成立的那一刻）。 */
function chest(id: string, name: string, def: Partial<ChestDef>): StageEffect {
  return {
    id: `objective.chest.${id}`,
    name,
    group: 'objective',
    variant: 'base',
    camera: cam(4.2, 1.7, 0.5),
    setup(p) {
      placePlayer(p, 0, 12);
      p.loot.chests.setChests([{ id: 'stage', pos: [0, 0, 0], yaw: 25, once: true, rolls: 2, ...def }]);
    },
    each(p, t) {
      if (t >= 0.5) p.loot.chests.openById('stage');
    },
    shots: [s('未開啟', 'start', 0.4), s('字形', 'start', 0.6), s('移開', 'start', 0.72), s('彈出', 'start', 0.9)],
  };
}

// ── 示範配方（M7-06）─────────────────────────────────────

/** 判定半徑（m）：外框必須對得上。 */
export const DEMO_RADIUS: Readonly<Record<string, number>> = { 'demo.shatter': 6, 'demo.mist': 6, 'demo.glyphRing': 4 };

/** 由配方播放的特效：預兆 → 爆發 → 殘留 → 結束。持續型的在爆發後 hold 秒停止。 */
export function recipeEffect(r: Readonly<VfxRecipe>, radius: number, group: StageEffect['group'], hold = 2.6, rise = 0): StageEffect {
  const warn = r.warn ?? 0;
  const held = r.duration === 'hold';
  let handle: VfxHandle | null = null;
  let time = 0;
  return {
    id: r.id,
    name: r.name,
    group,
    variant: 'base',
    camera: cam(radius * 2.5, radius * 0.95, 0.5),
    setup(p) {
      time = 0;
      placePlayer(p, 0, 16);
      for (const [x, z] of [[-0.55, -0.45], [0.62, -0.3]] as const) dummy(p, 'sentinel', x * radius, z * radius);
    },
    begin: once((p) => void (handle = p.vfx.play(r.id, { pos: { x: 0, y: rise, z: 0 }, radius, ...(typeof r.radius === 'number' ? { scale: radius / r.radius } : {}), seed: 7 }))),
    each(_p, t) {
      time = t;
      if (!held || !handle) return;
      handle.setProgress((t - warn) / hold);
      if (t >= warn + hold) handle.stop();
    },
    mark: () => time >= warn,
    shots: [s('預兆', 'start', Math.max(0.05, warn * 0.76)), s('爆發', 'mark', 0.08), s('殘留', 'mark', held ? hold * 0.7 : 0.85), s('結束', 'mark', held ? hold + 0.16 : 2.2)],
  };
}

const demos = (): StageEffect[] => DEMO_RECIPES.map((r) => recipeEffect(r, DEMO_RADIUS[r.id]!, 'demo'));

/** 手雷與超載的陪襯（落點、引信、槍口環…；M7-07）、冷卻核心的噴口與空氣（M7-10）、熔爐工區的空氣與鍛錘的塵（M7-11）：單獨播放，方便調整；實際的樣子看主特效。 */
/** 有自己的節目（真的打、真的觸發）的元素、防禦層與擊殺配方。 */
const LIVE = new Set([...ELEMENT_IDS.flatMap((id) => [`element.${id}`, `element.${id}.hit`]), 'layer.shield', 'layer.armor', 'layer.hull', 'hit.weak', 'hit.block', ...KILL_RECIPES.map((r) => r.id).filter((id) => id !== 'kill.flash')]);

function parts(): StageEffect[] {
  const main = new Set([...Object.keys(GRENADE_TYPES).map((id) => `grenade.${id}`), ...Object.keys(OVERDRIVE_TYPES).map((id) => `overdrive.${id}`)]);
  return [...[...GRENADE_RECIPES, ...OVERDRIVE_RECIPES].filter((r) => !main.has(r.id)).map((r) => recipeEffect(r, r.radius === 'gameplay' ? 5 : 3, 'part', 1.6)), ...VENT_RECIPES.map((r) => recipeEffect(r, 1.4, 'part', 1.4)), ...COLD_AIR_RECIPES.map((r) => recipeEffect(r, 3.2, 'part', 3)), ...HEAT_AIR_RECIPES.map((r) => recipeEffect(r, r.id === 'hazard.press.dust' ? 2 : 3, 'part', 3)), ...WARDEN_RECIPES.map((r) => recipeEffect(r, 1.4, 'part', 1.4)), ...BOSS_RECIPES.map((r) => recipeEffect(r, r.radius === 'gameplay' ? 3 : Math.min(3, r.radius), 'part', 2)), ...GARDEN_AIR_RECIPES.map((r) => recipeEffect(r, r.id === 'hazard.vine.pollen' ? 1.1 : 3, 'part', 3)), ...[...LAYER_RECIPES, ...ELEMENT_RECIPES, ...KILL_RECIPES].filter((r) => !LIVE.has(r.id)).map((r) => recipeEffect(r, 1.4, 'part', 1.6, /ground|scar/.test(r.id) ? 0 : 1.3)), ...IMPACT_RECIPES.map((r) => recipeEffect(r, 1, 'part', 1)), ...[...MOVEMENT_RECIPES, ...LOOT_RECIPES].map((r) => recipeEffect(r, 1, 'part', 1))];
}

/** 完整的節目表。依場地排序，同一個場地只載入一次。 */
export function stageEffects(): StageEffect[] {
  const list = [...grenades(), ...overdrives(), ...elements(), ...layers(), ...elementHits(), ...hits(), ...kills(), ...weak(), ...enemyAttacks(ALL_ENEMY_DEFS), ...elites(), ...encounterWarnings(), ...weapons(), ...objectives(), ...loot(), ...demos(), ...parts(), ...hazards(), ...bossAttacks()];
  const order = [...new Set(list.map((e) => e.variant))].sort((a, b) => rank(a) - rank(b));
  return list.sort((a, b) => order.indexOf(a.variant) - order.indexOf(b.variant));
}

const rank = (v: StageVariant): number => (v === 'base' ? 0 : v.startsWith('hazard:') ? 1 : 2);

/** 視角（度）：三種背景各在鏡頭的哪個方向。yaw 0 = 朝北（−Z）。 */
export const BACKDROPS = [
  { id: 'stone', name: '白石牆', yaw: 18 * D, square: 0, low: false },
  { id: 'steel', name: '暗鋼牆', yaw: -72 * D, square: -90 * D, low: false },
  { id: 'sky', name: '天空', yaw: 135 * D, square: 180 * D, low: true },
] as const;
