// 技能樹資料（M5-01）：疾行、槍械（各 12 個節點、20 級）與科技（14 個節點、24 級；M5-02 加上手雷與超載充能）三條樹；每條樹 1 個終極節點。純資料 + 驗證。
//
// 節點的效果只有兩種：
// - mods：玩家數值的修正，寫入 StatAggregator 的 skill 層（來源 `skill:<節點>`）。數值是「每一級」的量：
//   add × 級數；倍率 1 + (mul − 1) × 級數。
// - perk：事件效果，沿用既有的 hook：kind 'gear' 為裝備模組的 hook（gear/GearPerks.ts：Dash、擊殺、破盾、每步…），
//   kind 'weapon' 為武器詞綴的 hook（weapons/perks.ts：命中、換彈…）。參數可以是每一級一個值的陣列。
// 名稱與說明在 i18n（`skill.<id>.name`、`skill.<id>.desc`；說明可用 {參數} 代入 perk 的參數）。
//
// 擴充（例：M5-02 的手雷、超載充能）：加一個玩家數值或 perk，再在這裡加節點即可；沒有實際效果的節點通不過 validateSkillTrees，
// 所以還沒做的系統不會先出現買得到卻沒用的節點。存檔裡不認得的節點（較新版本）原樣保留（Progression）。
import { GEAR_PERKS } from '@/gear/GearPerks';
import { isPlayerStatId, type PlayerStatId } from '@/stats/PlayerStats';
import type { StatMod } from '@/stats/StatAggregator';
import { hasPerk } from '@/weapons/perks';

export type SkillTreeId = 'swift' | 'guns' | 'tech';
export const SKILL_TREE_IDS: readonly SkillTreeId[] = ['swift', 'guns', 'tech'];

export interface SkillPerkRef {
  kind: 'gear' | 'weapon';
  id: string;
  /** 參數；陣列 = 每一級的值。 */
  params: Readonly<Record<string, number | readonly number[]>>;
}

export interface SkillNodeDef {
  id: string;
  tree: SkillTreeId;
  /** 最高級數（每級 1 點）。 */
  maxRank: number;
  /** 前置節點（全部至少 1 級）。 */
  requires: readonly string[];
  /** 在同一條樹已投入的點數門檻（終極節點）。 */
  treePoints?: number;
  /** 終極節點（每條樹 1 個）。 */
  capstone?: true;
  /** 樹狀圖的位置（欄、列）。 */
  pos: readonly [number, number];
  mods?: readonly StatMod<PlayerStatId>[];
  perk?: SkillPerkRef;
}

const node = (id: string, maxRank: number, pos: readonly [number, number], requires: readonly string[], fx: Pick<SkillNodeDef, 'mods' | 'perk' | 'treePoints' | 'capstone'>): SkillNodeDef => ({
  id,
  tree: id.slice(0, id.indexOf('.')) as SkillTreeId,
  maxRank,
  pos,
  requires,
  ...fx,
});

export const SKILL_NODES: readonly SkillNodeDef[] = [
  // ── 疾行：更多 Dash、更久的跑牆、更遠的抓鉤，速度換成護盾 ──
  node('swift.stride', 3, [1, 0], [], { mods: [{ stat: 'moveSpeed', mul: 1.03 }] }),
  node('swift.slide', 2, [0, 1], ['swift.stride'], { mods: [{ stat: 'slideBoost', mul: 1.25 }, { stat: 'slideBoostMaxSpeed', add: 1.5 }] }),
  node('swift.wall', 2, [1, 1], ['swift.stride'], { mods: [{ stat: 'wallRunMaxTime', add: 0.6 }] }),
  node('swift.air', 2, [2, 1], ['swift.stride'], { mods: [{ stat: 'airControlDegPerSec', mul: 1.25 }, { stat: 'airAccel', mul: 1.2 }, { stat: 'airSpeedSoftCap', add: 1.5 }] }),
  node('swift.glide', 1, [0, 2], ['swift.slide'], { mods: [{ stat: 'slideFriction', mul: 0.6 }] }),
  node('swift.wallJump', 1, [1, 2], ['swift.wall'], { mods: [{ stat: 'wallJumpUpSpeed', add: 1.2 }, { stat: 'wallJumpNormalSpeed', add: 1.5 }, { stat: 'wallRunEntrySpeed', add: 1 }] }),
  node('swift.jet', 2, [2, 2], ['swift.air'], { mods: [{ stat: 'jetFuel', mul: 1.15 }, { stat: 'jetRechargeRate', mul: 1.2 }] }),
  node('swift.hook', 2, [0, 3], ['swift.glide'], { mods: [{ stat: 'grappleCooldown', mul: 0.85 }, { stat: 'grappleMissCooldown', mul: 0.85 }] }),
  node('swift.dash', 1, [1, 3], ['swift.wallJump'], { mods: [{ stat: 'dashCharges', add: 1 }] }),
  node('swift.kinetic', 2, [2, 3], ['swift.jet'], { perk: { kind: 'gear', id: 'skill.kineticShield', params: { from: 7, to: 18, rate: [60, 120], delay: [20, 40] } } }),
  node('swift.reach', 1, [0, 4], ['swift.hook'], { mods: [{ stat: 'grappleRange', add: 8 }, { stat: 'grappleMaxSpeed', add: 3 }] }),
  node('swift.perpetual', 1, [1, 4], ['swift.dash'], { treePoints: 10, capstone: true, perk: { kind: 'gear', id: 'skill.perpetual', params: { pct: 25, duration: 2.5 } } }),

  // ── 槍械：換彈、彈匣、穩定、專精；連續爆頭不停火 ──
  node('guns.reload', 2, [1, 0], [], { mods: [{ stat: 'weaponReloadSpeed', mul: 1.1 }] }),
  node('guns.mag', 2, [0, 1], ['guns.reload'], { mods: [{ stat: 'weaponMagazine', mul: 1.12 }] }),
  node('guns.crit', 2, [1, 1], ['guns.reload'], { mods: [{ stat: 'weaponCrit', mul: 1.08 }] }),
  node('guns.steady', 2, [2, 1], ['guns.reload'], { mods: [{ stat: 'weaponRecoil', mul: 0.85 }, { stat: 'weaponSpread', mul: 0.9 }] }),
  node('guns.hunter', 1, [0, 2], ['guns.mag'], { perk: { kind: 'weapon', id: 'affix.killRefill', params: { pct: 15 } } }),
  node('guns.ads', 1, [1, 2], ['guns.crit'], { mods: [{ stat: 'weaponAdsSpeed', mul: 1.3 }] }),
  node('guns.swap', 2, [2, 2], ['guns.steady'], { mods: [{ stat: 'weaponSwapSpeed', mul: 1.2 }] }),
  node('guns.auto', 2, [0, 3], ['guns.hunter'], { mods: [{ stat: 'damageAutomatic', mul: 1.06 }] }),
  node('guns.precision', 2, [1, 3], ['guns.ads'], { mods: [{ stat: 'damagePrecision', mul: 1.06 }] }),
  node('guns.heavy', 2, [2, 3], ['guns.swap'], { mods: [{ stat: 'damageHeavy', mul: 1.06 }] }),
  node('guns.fresh', 1, [0, 4], ['guns.auto'], { perk: { kind: 'weapon', id: 'skill.freshMag', params: { pct: 15, duration: 3 } } }),
  node('guns.bulletRain', 1, [1, 4], ['guns.precision'], { treePoints: 10, capstone: true, perk: { kind: 'weapon', id: 'skill.bulletRain', params: { pct: 5, max: 6, duration: 4 } } }),

  // ── 科技：護盾與元素；站在近處用護盾當武器 ──
  node('tech.capacity', 3, [1, 0], [], { mods: [{ stat: 'maxShield', add: 10 }] }),
  node('tech.delay', 2, [0, 1], ['tech.capacity'], { mods: [{ stat: 'shieldRegenDelay', mul: 0.88 }] }),
  node('tech.element', 3, [1, 1], ['tech.capacity'], { mods: [{ stat: 'elementPower', mul: 1.12 }] }),
  node('tech.siphon', 2, [2, 1], ['tech.capacity'], { perk: { kind: 'gear', id: 'shield.killRestore', params: { amount: [4, 8] } } }),
  node('tech.rate', 2, [0, 2], ['tech.delay'], { mods: [{ stat: 'shieldRegenRate', mul: 1.2 }] }),
  node('tech.catalyst', 2, [1, 2], ['tech.element'], { mods: [{ stat: 'elementChance', mul: 1.2 }] }),
  node('tech.nova', 1, [2, 2], ['tech.siphon'], { perk: { kind: 'gear', id: 'shield.breakNova', params: { radius: 6, damage: 90, cooldown: 10 } } }),
  node('tech.secondWind', 1, [0, 3], ['tech.rate'], { perk: { kind: 'gear', id: 'shield.secondWind', params: { pct: 35, cooldown: 30 } } }),
  node('tech.burst', 1, [1, 3], ['tech.catalyst'], { perk: { kind: 'weapon', id: 'skill.elementBurst', params: { pct: 50, radius: 3, cooldown: 0.4 } } }),
  node('tech.overload', 1, [2, 3], ['tech.nova'], { perk: { kind: 'gear', id: 'shield.fullPower', params: { pct: 10 } } }),
  node('tech.mark', 1, [0, 4], ['tech.burst'], { perk: { kind: 'weapon', id: 'affix.mark', params: { pct: 8, duration: 3 } } }),
  node('tech.reactor', 1, [1, 4], ['tech.burst'], { treePoints: 10, capstone: true, perk: { kind: 'gear', id: 'skill.reactor', params: { pct: 80, radius: 6, restore: 8, cooldown: 1.5 } } }),
  // M5-02：手雷與超載充能（接在資料尾端，既有節點的 id、級數、前置與位置不變）。
  node('tech.ordnance', 2, [2, 4], ['tech.overload'], { mods: [{ stat: 'grenadeRechargeTime', mul: 0.9 }] }),
  node('tech.capacitor', 2, [2, 5], ['tech.ordnance'], { mods: [{ stat: 'overdriveCharge', mul: 1.08 }] }),
];

const BY_ID: ReadonlyMap<string, SkillNodeDef> = new Map(SKILL_NODES.map((n) => [n.id, n]));

export function skillNode(id: string): SkillNodeDef | null {
  return BY_ID.get(id) ?? null;
}

export function nodesOfTree(tree: SkillTreeId, nodes: readonly SkillNodeDef[] = SKILL_NODES): SkillNodeDef[] {
  return nodes.filter((n) => n.tree === tree);
}

/** 一條樹的總級數。 */
export function treeTotal(tree: SkillTreeId, nodes: readonly SkillNodeDef[] = SKILL_NODES): number {
  return nodes.reduce((s, n) => s + (n.tree === tree ? n.maxRank : 0), 0);
}

/** 某一級的數值修正（rank 0 = 空清單）。 */
export function nodeMods(def: Readonly<SkillNodeDef>, rank: number): StatMod<PlayerStatId>[] {
  if (!(rank > 0) || !def.mods) return [];
  return def.mods.map((m) => ({
    stat: m.stat,
    ...(m.add !== undefined ? { add: m.add * rank } : {}),
    ...(m.mul !== undefined ? { mul: 1 + (m.mul - 1) * rank } : {}),
  }));
}

/** 某一級的 perk 參數（沒有 perk 時為空物件）。 */
export function nodePerkParams(def: Readonly<SkillNodeDef>, rank: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(def.perk?.params ?? {})) {
    out[k] = typeof v === 'number' ? v : (v[Math.max(0, Math.min(v.length - 1, rank - 1))] ?? 0);
  }
  return out;
}

/** 資料驗證：回傳錯誤清單（空 = 正確）。 */
export function validateSkillTrees(nodes: readonly SkillNodeDef[] = SKILL_NODES): string[] {
  const errors: string[] = [];
  const byId = new Map<string, SkillNodeDef>();
  const cells = new Set<string>();
  for (const n of nodes) {
    if (byId.has(n.id)) errors.push(`${n.id}：id 重複`);
    byId.set(n.id, n);
    if (!SKILL_TREE_IDS.includes(n.tree)) errors.push(`${n.id}：未知的樹「${n.tree}」`);
    if (!Number.isInteger(n.maxRank) || n.maxRank < 1) errors.push(`${n.id}：級數必須是正整數`);
    const cell = `${n.tree}:${n.pos[0]},${n.pos[1]}`;
    if (cells.has(cell)) errors.push(`${n.id}：位置重疊`);
    cells.add(cell);
    // 實際效果：至少一個會改變數值的修正，或已註冊的 perk。
    const mods = n.mods ?? [];
    if (mods.length === 0 && !n.perk) errors.push(`${n.id}：沒有效果`);
    for (const m of mods) {
      if (!isPlayerStatId(m.stat)) errors.push(`${n.id}：未知的數值「${String(m.stat)}」`);
      const add = m.add ?? 0;
      const mul = m.mul ?? 1;
      if (!Number.isFinite(add) || !Number.isFinite(mul) || (add === 0 && mul === 1)) errors.push(`${n.id}：${m.stat} 的修正沒有作用`);
      if (1 + (mul - 1) * n.maxRank <= 0) errors.push(`${n.id}：${m.stat} 滿級倍率 ≤ 0`);
    }
    if (n.perk) {
      const known = n.perk.kind === 'gear' ? Object.hasOwn(GEAR_PERKS, n.perk.id) : hasPerk(n.perk.id);
      if (!known) errors.push(`${n.id}：未註冊的效果「${n.perk.id}」`);
      for (const [k, v] of Object.entries(n.perk.params)) {
        if (typeof v !== 'number' && v.length !== n.maxRank) errors.push(`${n.id}：參數 ${k} 的長度與級數不符`);
        if ((typeof v === 'number' ? [v] : v).some((x) => !Number.isFinite(x))) errors.push(`${n.id}：參數 ${k} 不是有限數字`);
      }
    }
    // 多級節點的每一級都要有差別。
    if (n.maxRank > 1 && mods.length === 0 && !Object.values(n.perk?.params ?? {}).some((v) => typeof v !== 'number')) errors.push(`${n.id}：多級但每級相同`);
  }
  for (const n of nodes) {
    for (const r of n.requires) {
      const p = byId.get(r);
      if (!p) errors.push(`${n.id}：前置「${r}」不存在`);
      else if (p.tree !== n.tree) errors.push(`${n.id}：前置「${r}」在別的樹`);
    }
  }
  // 可達（也代表無環）：從空配置開始能把每條樹點滿。
  for (const tree of SKILL_TREE_IDS) {
    const list = nodesOfTree(tree, nodes);
    if (list.filter((n) => n.capstone).length !== 1) errors.push(`${tree}：終極節點必須剛好 1 個`);
    const done = new Set<string>();
    let points = 0;
    for (let changed = true; changed; ) {
      changed = false;
      for (const n of list) {
        if (done.has(n.id) || !n.requires.every((r) => done.has(r)) || points < (n.treePoints ?? 0)) continue;
        done.add(n.id);
        points += n.maxRank;
        changed = true;
      }
    }
    for (const n of list) if (!done.has(n.id)) errors.push(`${n.id}：無法到達（前置成環或點數門檻過高）`);
  }
  return errors;
}
