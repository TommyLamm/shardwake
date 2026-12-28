// 既有特效 → 視覺語言的對照表（M7-01）：每個帶遊戲功能的特效目前的顏色，以及它屬於誰（邊框）、什麼屬性（填色）、玩家該做什麼（應對形狀）、
// 優先級，還有由哪一份計畫轉換。顏色直接讀各系統的資料，所以改了資料，這張表就跟著更新。
//
// 「尚未轉換」= 目前的顏色還不是目標色（敵方與環境機關的目標色是邊框的訊號紅，其餘是填色的角色色）。M7-07、M7-17～M7-20 逐一清空，
// 清單由 unconvertedBindings() 算出，不另外維護。資料表新增攻擊而這裡沒有對應時，validateVisualLanguage 會報錯。
//
// 這個檔案匯入許多遊戲模組，只給測試、展示台與文件用；遊戲程式引用 VisualLanguage.ts，不要匯入這裡（會循環相依）。
import type { AttackDef, AttackKind, EnemyDef } from '@/ai/EnemyDef';
import { ALL_ENEMY_DEFS } from '@/ai/enemies/roster';
import type { BossAttackKind, BossDef } from '@/boss/BossDef';
import { BIOME_BOSSES } from '@/boss/bosses';
import { CAST_COLOSSUS_ID } from '@/boss/castColossus';
import { FROST_VEIN_ID } from '@/boss/frostVein';
import { GATEKEEPER_ID } from '@/boss/gatekeeper';
import { ELEMENTS, LAYERS } from '@/combat/DamagePipeline';
import { ELITE_AFFIXES, type EliteAffixId } from '@/elites/EliteAffixes';
import { SPAWN_RULES } from '@/encounters/encounters';
import { TERMINAL_COLORS } from '@/encounters/Terminals';
import { FX_CONFIG, WEAPON_FX_STYLES } from '@/fx/FxConfig';
import { COLD_AIR_RECIPES } from '@/fx/recipes/coldAir';
import { DEMO_RECIPES } from '@/fx/recipes/demo';
import { ELEMENT_RECIPES } from '@/fx/recipes/elements';
import { GRENADE_RECIPES } from '@/fx/recipes/grenades';
import { MOVEMENT_RECIPES } from '@/fx/recipes/movement';
import { IMPACT_RECIPES } from '@/fx/recipes/impacts';
import { KILL_RECIPES } from '@/fx/recipes/kills';
import { LAYER_RECIPES } from '@/fx/recipes/layers';
import { LESSON_RECIPES } from '@/fx/recipes/lessons';
import { BOSS_RECIPES } from '@/fx/recipes/boss';
import { WARDEN_RECIPES } from '@/fx/recipes/wardens';
import { GARDEN_AIR_RECIPES } from '@/fx/recipes/gardenAir';
import { HEAT_AIR_RECIPES } from '@/fx/recipes/heatAir';
import { OVERDRIVE_RECIPES } from '@/fx/recipes/overdrives';
import { VENT_RECIPES } from '@/fx/recipes/vents';
import { ROLES, roleHex, type CombatRole, type ElementRole, type Owner, type PriorityId, type ResponseId } from '@/fx/language/VisualLanguage';
import { GRENADE_TYPES } from '@/grenades/GrenadeConfig';
import { PRESS_CONFIG } from '@/hazards/ForgeHazards';
import { SPORE_CONFIG } from '@/hazards/SporeSystem';
import { VENT_CONFIG } from '@/hazards/VentSystem';
import { MISSION_COLORS } from '@/missions/flow/MissionVisuals';
import { OVERDRIVE_TYPES } from '@/overdrive/OverdriveConfig';
import { LEVEL_MATERIALS } from '@/world/MaterialDefs';

export type BindingGroup = 'grenade' | 'overdrive' | 'element' | 'layer' | 'enemyAttack' | 'bossAttack' | 'hazard' | 'weak' | 'elite' | 'encounter' | 'weapon' | 'objective' | 'demo' | 'part';

export interface FxBinding {
  /** 固定的 id（展示台、對照表、之後的配方都用它）：'grenade.frag'、'enemy.hound.pounce'、'boss.frost-vein.icefall'。 */
  id: string;
  group: BindingGroup;
  name: string;
  /** 目前的顏色（sRGB，0xrrggbb）。 */
  current: number;
  /** 邊框：誰的。 */
  owner: Owner;
  /** 填色與母題：什麼屬性。 */
  role: CombatRole;
  priority: PriorityId;
  /** 應對形狀：會傷到玩家的東西必填；不會傷到玩家的是 null。 */
  response: ResponseId | null;
  /** 第二段的應對形狀（鍛擊：先離開圓，再跳過外圈）。 */
  then?: ResponseId;
  /** 負責轉換的計畫。 */
  plan: string;
}

/** 對照表裡的顏色轉換後應該是什麼：敵方與環境 = 邊框的訊號紅，其餘 = 角色色。 */
export function targetColor(b: Pick<FxBinding, 'owner' | 'role'>): number {
  return roleHex(b.owner === 'enemy' || b.owner === 'environment' ? 'threat' : b.role);
}

export function isConverted(b: FxBinding): boolean {
  return b.current === targetColor(b);
}

const hex = (c: string): number => Number.parseInt(c.slice(1), 16);

// ── 敵人攻擊 ─────────────────────────────────────────────

/** 由攻擊種類推導應對形狀（M7-19 的 EnemyDef.telegraph.shape 省略時沿用這張表）。 */
export const ENEMY_RESPONSE: Readonly<Record<AttackKind, ResponseId>> = {
  projectile: 'lane',
  slam: 'leave',
  leap: 'leave',
  lob: 'leave',
  dive: 'lane',
  ward: 'focus',
  deploy: 'focus',
};

/** 攻擊的應對形狀：雷射瞄準 = 斷視線；跳得過而且是重擊的震地 = 跳過；其餘依種類。 */
export function enemyResponse(a: Readonly<AttackDef>): ResponseId {
  if (a.telegraph?.kind === 'laser') return 'sight';
  if (a.kind === 'slam' && a.dropsShield) return 'jump';
  return ENEMY_RESPONSE[a.kind];
}

/** 變體的屬性；沒列出的都是動能（沒有元素）。 */
const ENEMY_ELEMENT: Readonly<Record<string, ElementRole>> = { frostMite: 'cryo', frostSentinel: 'cryo', slagHound: 'thermal', slagBulwark: 'thermal' };

function enemyBindings(defs: readonly EnemyDef[]): FxBinding[] {
  return defs.flatMap((d) => {
    const role = ENEMY_ELEMENT[d.id] ?? 'kinetic';
    return d.attacks.map<FxBinding>((a) => ({
      id: `enemy.${d.id}.${a.id}`,
      group: 'enemyAttack',
      name: `${d.name}・${a.name}`,
      current: a.telegraph?.color ?? d.visual.boltColor ?? roleHex('threat'),
      owner: 'enemy',
      role,
      priority: 'P0',
      response: enemyResponse(a),
      plan: 'M7-19',
    }));
  });
}

// ── Boss 攻擊 ────────────────────────────────────────────

/** 同一種攻擊在不同 Boss 有不同應對時，在 BOSS_RESPONSE_OVERRIDE 以攻擊 id 覆寫。 */
export const BOSS_RESPONSE: Readonly<Record<BossAttackKind, readonly [ResponseId, ResponseId?]>> = {
  laserWalls: ['jump'],
  missiles: ['leave'],
  arcZones: ['air'],
  volley: ['lane'],
  summon: ['focus'],
  ringWave: ['jump'],
  icefall: ['leave'],
  pourLanes: ['gap'],
  hammerfall: ['leave', 'jump'],
  heatBurst: ['cover'],
  rootLanes: ['gap'],
  bloomField: ['gap'],
};
/** 永凍領域與地面電弧是同一種程式，但永凍的圖樣一定留安全區，教玩家換位置而不是離地。 */
export const BOSS_RESPONSE_OVERRIDE: Readonly<Record<string, readonly [ResponseId, ResponseId?]>> = { permafrost: ['gap'] };

/** Boss 攻擊的屬性；沒列出的都是動能。 */
const BOSS_ELEMENT: Readonly<Record<string, ElementRole>> = {
  'laserWalls': 'thermal',
  'arcZones': 'arc',
  'frostRing': 'cryo',
  'permafrost': 'cryo',
  'icefall': 'cryo',
  'shardVolley': 'cryo',
  'pourLanes': 'thermal',
  'heatBurst': 'thermal',
  'slagVolley': 'thermal',
  'bloomField': 'corrosive',
  'pollen': 'corrosive',
};

export function bossResponse(a: Readonly<{ id: string; kind: BossAttackKind }>): readonly [ResponseId, ResponseId?] {
  return BOSS_RESPONSE_OVERRIDE[a.id] ?? BOSS_RESPONSE[a.kind];
}

/** 外觀已經重做的 Boss：預警一律訊號紅的邊加屬性填色，不再使用資料裡的 color（那個只剩 HUD 的警告文字在用）。 */
const REBUILT_BOSSES: ReadonlyMap<string, string> = new Map([[GATEKEEPER_ID, 'M7-15'], [FROST_VEIN_ID, 'M7-16'], [CAST_COLOSSUS_ID, 'M7-16']]);

function bossBindings(bosses: readonly BossDef[]): FxBinding[] {
  return bosses.flatMap((b) =>
    b.attacks.map<FxBinding>((a) => {
      const [response, then] = bossResponse(a);
      return { id: `boss.${b.id}.${a.id}`, group: 'bossAttack', name: `${b.name}・${a.name}`, current: REBUILT_BOSSES.has(b.id) ? roleHex('threat') : a.color, owner: 'enemy', role: BOSS_ELEMENT[a.id] ?? 'kinetic', priority: 'P0', response, ...(then ? { then } : {}), plan: REBUILT_BOSSES.get(b.id) ?? 'M7-16' };
    }),
  );
}

// ── 精英詞綴 ─────────────────────────────────────────────

/** 詞綴的屬性與應對：只有會傷到玩家、或要玩家改變打法的詞綴有應對形狀。 */
const ELITE_LANGUAGE: Readonly<Record<EliteAffixId, readonly [CombatRole, ResponseId | null]>> = {
  swift: ['kinetic', null],
  armored: ['armor', null],
  regen: ['threat', 'focus'],
  reflect: ['threat', 'hold'],
  volatile: ['thermal', 'leave'],
  emp: ['arc', null],
  splitter: ['kinetic', null],
  berserk: ['threat', null],
  blink: ['void', null],
};

// ── 整張表 ───────────────────────────────────────────────

/** 完整的對照表（每次呼叫重新讀取資料）。 */
export function fxBindings(): FxBinding[] {
  const out: FxBinding[] = [];
  // 己方手雷：填色 = 屬性；自己站在範圍內也會受傷，所以範圍圈是「離開」的圓，邊框是象牙白。
  for (const g of Object.values(GRENADE_TYPES))
    out.push({ id: `grenade.${g.id}`, group: 'grenade', name: g.name, current: roleHex(g.role), owner: 'player', role: g.role, priority: 'P2', response: 'leave', plan: 'M7-07' });
  for (const o of Object.values(OVERDRIVE_TYPES))
    out.push({ id: `overdrive.${o.id}`, group: 'overdrive', name: o.name, current: roleHex(o.role), owner: 'player', role: o.role, priority: 'P2', response: o.kind === 'strike' ? 'leave' : null, plan: 'M7-07' });
  for (const e of Object.values(ELEMENTS)) out.push({ id: `element.${e.id}`, group: 'element', name: `${e.name}（${e.status}）`, current: hex(e.color), owner: 'player', role: e.id, priority: 'P2', response: null, plan: 'M7-17' });
  // 機體沒有自己的角色：打在機體上就是動能的灰白。
  for (const l of Object.values(LAYERS)) out.push({ id: `layer.${l.id}`, group: 'layer', name: l.name, current: hex(l.color), owner: 'player', role: l.id === 'hull' ? 'kinetic' : l.id, priority: 'P2', response: null, plan: 'M7-17' });
  out.push(...enemyBindings(ALL_ENEMY_DEFS), ...bossBindings(Object.values(BIOME_BOSSES)));

  out.push(
    { id: 'weak.enemy', group: 'weak', name: '敵人弱點', current: roleHex('weak'), owner: 'neutral', role: 'weak', priority: 'P1', response: null, plan: 'M7-14' },
    { id: 'weak.bossCore', group: 'weak', name: 'Boss 晶核', current: roleHex('weak'), owner: 'neutral', role: 'weak', priority: 'P1', response: null, plan: 'M7-15' },
    { id: 'weak.ward', group: 'weak', name: '織網者給的護盾', current: roleHex('shield'), owner: 'neutral', role: 'shield', priority: 'P1', response: null, plan: 'M7-17' },
  );

  const hz = (id: string, name: string, current: number, role: CombatRole, response: ResponseId): FxBinding => ({ id: `hazard.${id}`, group: 'hazard', name, current, owner: 'environment', role, priority: 'P0', response, plan: 'M7-19' });
  const field = (id: string, name: string, current: number, role: CombatRole): FxBinding => ({ id: `hazard.${id}`, group: 'hazard', name, current, owner: 'neutral', role, priority: 'P1', response: null, plan: 'M7-19' });
  out.push(
    hz('molten', '熔融地面', LEVEL_MATERIALS.glowMolten.color, 'thermal', 'air'),
    hz('press', '液壓機', PRESS_CONFIG.color, 'kinetic', 'leave'),
    hz('vent', '液氮噴口', VENT_CONFIG.color, 'cryo', 'lane'),
    hz('spore', '孢子霧', SPORE_CONFIG.color, 'corrosive', 'leave'),
    { ...hz('barrier', 'Boss 場閘門', roleHex('threat'), 'kinetic', 'leave'), plan: 'M7-15' },
    field('belt', '輸送帶', LEVEL_MATERIALS.trimBrass.color, 'kinetic'),
    field('ice', '結冰地面', LEVEL_MATERIALS.coolIce.color, 'cryo'),
    field('vine', '彈射藤蔓', LEVEL_MATERIALS.lampCool.color, 'interact'),
    field('mover', '移動平台', LEVEL_MATERIALS.interactLine.color, 'interact'),
  );

  for (const a of Object.values(ELITE_AFFIXES)) {
    const [role, response] = ELITE_LANGUAGE[a.id];
    out.push({ id: `elite.${a.id}`, group: 'elite', name: `精英・${a.name}`, current: a.color, owner: 'enemy', role, priority: response ? 'P0' : 'P1', response, plan: 'M7-20' });
  }
  out.push(
    { id: 'encounter.warp', group: 'encounter', name: '地面敵人傳送', current: SPAWN_RULES.warpColor, owner: 'enemy', role: 'kinetic', priority: 'P0', response: 'focus', plan: 'M7-19' },
    { id: 'encounter.pod', group: 'encounter', name: '空投生成', current: SPAWN_RULES.podColor, owner: 'enemy', role: 'kinetic', priority: 'P0', response: 'focus', plan: 'M7-19' },
  );

  // 己方武器（M7-18）：彈道的芯是動能的象牙白，外緣淡金或元素色；電漿彈與它的爆炸是己方能量。
  for (const [id, s] of Object.entries(WEAPON_FX_STYLES)) if (id !== 'default') out.push({ id: `weapon.${id}`, group: 'weapon', name: `開火・${id}`, current: hex(s.tracerColor), owner: 'player', role: 'kinetic', priority: 'P2', response: null, plan: 'M7-18' });
  out.push(
    { id: 'weapon.explosion', group: 'weapon', name: '爆炸', current: hex(FX_CONFIG.explosionColor), owner: 'player', role: 'aegis', priority: 'P2', response: null, plan: 'M7-18' },
    { id: 'weapon.plasmaBolt', group: 'weapon', name: '電漿彈', current: hex(FX_CONFIG.boltColor), owner: 'player', role: 'aegis', priority: 'P2', response: null, plan: 'M7-18' },
  );

  const obj = (id: string, name: string, current: number, role: CombatRole): FxBinding => ({ id: `objective.${id}`, group: 'objective', name, current, owner: 'neutral', role, priority: 'P1', response: null, plan: 'M7-20' });
  out.push(
    obj('grapple', '抓鉤點', LEVEL_MATERIALS.grapple.color, 'interact'),
    obj('terminal', '終端（待機）', TERMINAL_COLORS.idle, 'interact'),
    obj('terminalActive', '終端（進行中）', TERMINAL_COLORS.active, 'aegis'),
    obj('beacon', '信標與收集器', MISSION_COLORS.cyan, 'interact'),
    obj('beaconActive', '上傳進行中', MISSION_COLORS.orange, 'aegis'),
    obj('core', '晶核', MISSION_COLORS.magenta, 'interact'),
    obj('extract', '撤離點與完成', MISSION_COLORS.green, 'aegis'),
  );
  // 手雷與超載的陪襯（落點、引信、槍口環…；M7-07）：主特效在上面，展示台跟著主特效一起播。
  const main = new Set(out.map((b) => b.id));
  for (const r of [...GRENADE_RECIPES, ...OVERDRIVE_RECIPES])
    if (!main.has(r.id)) out.push({ id: r.id, group: 'part', name: r.name, current: roleHex(r.element), owner: r.owner, role: r.element, priority: r.priority, response: null, plan: 'M7-07' });
  // 冷卻核心噴口的冰霧與空氣（M7-10）：主項目 hazard.vent 仍由 M7-19 統一轉換，這裡只登記配方。噴流的邊框是環境的訊號紅，填色是冷凍。
  for (const r of [...VENT_RECIPES, ...COLD_AIR_RECIPES]) out.push({ id: r.id, group: 'part', name: r.name, current: targetColor({ owner: r.owner, role: r.element }), owner: r.owner, role: r.element, priority: r.priority, response: r.owner === 'environment' ? 'lane' : null, plan: 'M7-10' });
  // 熔爐工區的餘燼、黑煙與鍛錘的塵（M7-11）：都是中性的裝飾；主項目 hazard.press、hazard.molten 仍由 M7-19 統一轉換。
  for (const r of HEAT_AIR_RECIPES) out.push({ id: r.id, group: 'part', name: r.name, current: targetColor({ owner: r.owner, role: r.element }), owner: r.owner, role: r.element, priority: r.priority, response: null, plan: 'M7-11' });
  // 聖林的花粉、飛蟲與濕霧，花苞甩出的花粉（M7-12）：都是中性的裝飾；主項目 field.vine、hazard.spore 由 M7-19 統一轉換。
  for (const r of GARDEN_AIR_RECIPES) out.push({ id: r.id, group: 'part', name: r.name, current: targetColor({ owner: r.owner, role: r.element }), owner: r.owner, role: r.element, priority: r.priority, response: null, plan: 'M7-12' });
  // 識別教學的危險圈（M7-13）：只展示、不傷人；M7-19 做好正式的危險圈後換掉。
  for (const r of LESSON_RECIPES) out.push({ id: r.id, group: 'demo', name: r.name, current: roleHex(r.element), owner: r.owner, role: r.element, priority: r.priority, response: 'leave', plan: 'M7-13' });
  // 守陵者的登場（M7-14）：地面的紅色裂紋與傳送環；預警圈與光柱（encounter.warp／pod）仍由 M7-19 轉換。
  for (const r of WARDEN_RECIPES) out.push({ id: r.id, group: 'part', name: r.name, current: roleHex(r.element), owner: r.owner, role: r.element, priority: r.priority, response: null, plan: 'M7-14' });
  // 守門者的演出（M7-15）：登場、轉階段、受傷與死亡；沒有判定。
  for (const r of BOSS_RECIPES) out.push({ id: r.id, group: 'part', name: r.name, current: roleHex(r.element), owner: r.owner, role: r.element, priority: r.priority, response: null, plan: r.id.startsWith('boss.gate.') ? 'M7-15' : 'M7-16' });
  // 防禦層、元素與擊殺（M7-17）：主項目 layer.*、element.* 在上面，其餘是同一套的命中、觸發、殘留與八種擊殺。
  for (const r of [...LAYER_RECIPES, ...ELEMENT_RECIPES, ...KILL_RECIPES]) if (!main.has(r.id)) out.push({ id: r.id, group: 'part', name: r.name, current: roleHex(r.element), owner: r.owner, role: r.element, priority: r.priority, response: null, plan: 'M7-17' });
  // 移動技（M7-18）：己方能量；可抓鉤的提示用互動色。
  for (const r of MOVEMENT_RECIPES) out.push({ id: r.id, group: 'part', name: r.name, current: roleHex(r.element), owner: r.owner, role: r.element, priority: r.priority, response: null, plan: 'M7-18' });
  // 子彈打在八種表面上（M7-18）：物質的顏色為主，外觀由 fx/impactLooks.ts 的對照表選。
  for (const r of IMPACT_RECIPES) out.push({ id: r.id, group: 'part', name: r.name, current: roleHex(r.element), owner: r.owner, role: r.element, priority: r.priority, response: null, plan: 'M7-18' });
  // 特效工具箱的示範配方（M7-06）：配方直接用角色色，所以一定是已轉換。
  for (const r of DEMO_RECIPES) out.push({ id: r.id, group: 'demo', name: r.name, current: roleHex(r.element), owner: r.owner, role: r.element, priority: r.priority, response: null, plan: 'M7-06' });
  return out;
}

/** 尚未轉換的特效（M7-20 結束時必須是空的）。 */
export function unconvertedBindings(list: readonly FxBinding[] = fxBindings()): FxBinding[] {
  return list.filter((b) => !isConverted(b));
}

/** 除錯與文件用的一行說明。 */
export function describeBinding(b: FxBinding): string {
  const h = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
  return `${b.id}\t${b.name}\t${h(b.current)}\t${ROLES[b.role].name}\t${b.owner}\t${b.response ?? '—'}${b.then ? `＋${b.then}` : ''}\t${b.priority}\t${isConverted(b) ? '已轉換' : `尚未轉換（${b.plan}）`}`;
}
