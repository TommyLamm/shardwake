// Boss 框架的資料格式（M3-04；M5-04 的新 Boss 沿用）：一份 BossDef = 防禦層、階段、攻擊、演出時間、接觸傷害、掉落與通關時間模型。
// 純資料 + 驗證（validateBossDef）；數值全部在資料表（例如 gatekeeper.ts），調參面板「Boss」直接改這些物件。
//
// 座標慣例：Boss 的「位置」是機體中心（懸浮點）；攻擊的角度、半徑都以競技場中心或 Boss 正下方的地面為原點（xz 平面）。
// 時間單位一律為秒、角度為度、距離為公尺。
import type { DamageInfo, DefenseLayer } from '@/combat/Damage';

/** 攻擊種類：旋轉雷射牆、追蹤飛彈、地面電弧區域、能量彈齊射、召喚護衛；霜環、落冰（M5-04a）；交替澆注、鍛擊、爐心爆燃（M5-04b）；根列、花區（M5-04c）。一個 Boss 每種最多一個。 */
export type BossAttackKind = 'laserWalls' | 'missiles' | 'arcZones' | 'volley' | 'summon' | 'ringWave' | 'icefall' | 'pourLanes' | 'hammerfall' | 'heatBurst' | 'rootLanes' | 'bloomField';
export const BOSS_ATTACK_KINDS: readonly BossAttackKind[] = ['laserWalls', 'missiles', 'arcZones', 'volley', 'summon', 'ringWave', 'icefall', 'pourLanes', 'hammerfall', 'heatBurst', 'rootLanes', 'bloomField'];

/**
 * 攻擊頻道：同一個頻道同時只有一個攻擊（預警 → 作用 → 收招）。
 *   field       場地型（雷射牆、電弧區域）：兩者不會同時出現，保證永遠有一種閃避方式。
 *   projectile  投射物（飛彈、齊射）：可以疊在場地型攻擊上。
 *   summon      召喚護衛。
 */
export type BossChannel = 'field' | 'projectile' | 'summon';
export const BOSS_CHANNELS: readonly BossChannel[] = ['field', 'projectile', 'summon'];

interface BossAttackBase {
  id: string;
  /** 顯示名稱（HUD 預警文字）。 */
  name: string;
  /** 閃避提示（HUD 預警的第二行，例如「跳過或 Dash 穿過」）。 */
  hint: string;
  channel: BossChannel;
  /** 預警時間（s）：出手前的地面標記、蓄力光、鎖定線。難度不縮短。 */
  warn: number;
  /** 收招（s）：作用結束後這個頻道的空檔。 */
  recover: number;
  /** 冷卻（s）：從出手起算，同一個攻擊再次可用的時間。 */
  cooldown: number;
  /** 預警與作用的顏色（sRGB hex；發光強度由外觀依 M2-00 定標）。 */
  color: number;
}

/** 旋轉雷射牆：從 Boss 正下方往外放射的低矮光牆，繞著原點旋轉。用跳（高度 < 跳躍高度）或 Dash（無敵）跨越。 */
export interface LaserWallsAttack extends BossAttackBase {
  kind: 'laserWalls';
  /** 牆數（平均分布在 360°）。 */
  walls: number;
  /** 角速度（度／s）；每次施放交替方向。 */
  angularSpeed: number;
  /** 作用時間（s）。 */
  duration: number;
  /** 牆高（m，地面以上；必須低於玩家跳躍高度）與厚度（m）。 */
  height: number;
  thickness: number;
  /** 牆的內外半徑（m，從原點算；外端被牆面或柱子擋住時縮短）。 */
  innerRadius: number;
  outerRadius: number;
  /** 每次碰到的傷害與同一道牆再次造成傷害的間隔（s）。 */
  damage: number;
  hitCooldown: number;
}

/** 追蹤飛彈齊射：先鎖定（預警），再依序發射；轉向速度有限，最後一刻 Dash 就追不上。 */
export interface MissilesAttack extends BossAttackBase {
  kind: 'missiles';
  count: number;
  /** 每發之間的間隔（s）。 */
  interval: number;
  /** 發射初速（m/s，往上往外）與巡航速度、加速度。 */
  launchSpeed: number;
  speed: number;
  accel: number;
  /** 轉向速度（度／s）、發射後多久開始追蹤（s）、最長追蹤時間（s）。 */
  turnRate: number;
  homingDelay: number;
  homingTime: number;
  /** 近炸距離（m）、爆炸半徑（m）、中心傷害與邊緣倍率、壽命（s）。 */
  proximity: number;
  radius: number;
  damage: number;
  edgeMult: number;
  lifetime: number;
}

/** 地面電弧區域的形狀（極座標，相對競技場中心）：半徑 r0..r1、角度 a0..a1（度，0 = +X、逆時針；a1 − a0 ≥ 360 為整圈）。 */
export interface ArcZoneShape {
  r0: number;
  r1: number;
  a0: number;
  a1: number;
}

export interface ArcPattern {
  id: string;
  name: string;
  zones: ArcZoneShape[];
}

/** 地面電弧區域：預警後地面通電一段時間，站在地面上（腳底接近地面）就持續受傷；跑牆、抓鉤上高處、空中都安全。 */
export interface ArcZonesAttack extends BossAttackBase {
  kind: 'arcZones';
  /** 輪流使用的圖樣（依權重抽，不連續抽到同一個）。 */
  patterns: (ArcPattern & { weight: number })[];
  /** 通電時間（s）、傷害間隔（s）與每次傷害。 */
  active: number;
  tick: number;
  damage: number;
  /** 腳底在地面以上這個高度內算「站在地面」（m）。 */
  groundHeight: number;
}

/** 能量彈齊射：扇形能量彈（HostileBolts），橫移或 Dash 閃避，柱子擋得住。 */
export interface VolleyAttack extends BossAttackBase {
  kind: 'volley';
  bursts: number;
  perBurst: number;
  /** 扇形總角度（度）與每輪間隔（s）。 */
  spreadDeg: number;
  interval: number;
  speed: number;
  damage: number;
  radius: number;
}

/** 召喚護衛：在競技場上空預警後生成敵人（M3-02 的 EnemyDef id）。 */
export interface SummonAttack extends BossAttackBase {
  kind: 'summon';
  enemy: string;
  count: number;
  /** 場上護衛數 ≥ maxAlive 時不召喚。 */
  maxAlive: number;
}

/** 霜環（M5-04a）：從 Boss 正下方往外擴散的低矮環，一道接一道。跳過（高度 < 跳躍高度）或 Dash 穿過；高處安全。 */
export interface RingWaveAttack extends BossAttackBase {
  kind: 'ringWave';
  rings: number;
  /** 兩道環的間隔（s，要大於一次跳躍的滯空時間）與擴散速度（m/s，要明顯快於衝刺）。 */
  interval: number;
  speed: number;
  height: number;
  thickness: number;
  innerRadius: number;
  maxRadius: number;
  damage: number;
}

/** 落冰（M5-04a）：每根冰柱鎖定玩家當下的位置，fallTime 後落下。離開範圍圈就閃得掉。 */
export interface IcefallAttack extends BossAttackBase {
  kind: 'icefall';
  count: number;
  interval: number;
  /** 每根的預警（s；範圍圈出現到落地，≥ BOSS_MIN_WARN）。 */
  fallTime: number;
  radius: number;
  /** 落點偏移的上限（m）與有效高度（m，腳底離落點這麼高就打不到）。 */
  scatter: number;
  height: number;
  damage: number;
  edgeMult: number;
}

/** 交替澆注（M5-04b）：地板切成等寬的平行道，奇數道與偶數道輪流澆注。站到還沒輪到的道上，下一拍換邊；空中與高處安全。 */
export interface PourLanesAttack extends BossAttackBase {
  kind: 'pourLanes';
  laneWidth: number;
  beats: number;
  /** 兩拍的間隔（s）；下一拍從上一拍開始時就有預警，所以必須 ≥ BOSS_MIN_WARN 且大於 active。 */
  interval: number;
  /** 每一拍的澆注時間（s）、傷害間隔（s）與每次傷害。 */
  active: number;
  tick: number;
  damage: number;
  groundHeight: number;
}

/** 鍛擊（M5-04b）：每組先砸圓（半徑 radius，fallTime 後），再震外圈（radius–ringRadius，再 ringDelay 後）。先出去、再回來，或跳過外圈。 */
export interface HammerfallAttack extends BossAttackBase {
  kind: 'hammerfall';
  sets: number;
  setInterval: number;
  fallTime: number;
  radius: number;
  height: number;
  damage: number;
  ringDelay: number;
  ringRadius: number;
  /** 震波的有效高度（m，必須低於跳躍高度）。 */
  ringHeight: number;
  ringDamage: number;
}

/** 爐心爆燃（M5-04b）：長預警後一次全場熱浪，與爐心之間有掩體就不受傷。晶核暴露期間不使用。 */
export interface HeatBurstAttack extends BossAttackBase {
  kind: 'heatBurst';
  /** 熱浪的顯示時間（s；傷害只在放出的那一步判定）。 */
  active: number;
  damage: number;
}

/** 根列（M5-04c）：場地切成等寬的列，奇數列與偶數列輪流竄出根刺。每一拍橫移到旁邊的列；高處安全。 */
export interface RootLanesAttack extends BossAttackBase {
  kind: 'rootLanes';
  laneWidth: number;
  /** 拍數與每拍的間隔（s；第一拍在 warn 之後）。 */
  beats: number;
  interval: number;
  /** 根刺停在地面上的時間（s）與高度（m）。 */
  linger: number;
  height: number;
  damage: number;
}

/** 花區（M5-04c）：一批一批的花，長滿（grow）後同時綻放。花與花之間保證留出 gap 公尺的空隙。 */
export interface BloomFieldAttack extends BossAttackBase {
  kind: 'bloomField';
  waves: number;
  count: number;
  /** 每批的間隔（s，≥ grow：同時只有一批）與生長預警（s，≥ BOSS_MIN_WARN）。 */
  interval: number;
  grow: number;
  radius: number;
  gap: number;
  height: number;
  damage: number;
  edgeMult: number;
}

export type BossAttackDef =
  | LaserWallsAttack
  | MissilesAttack
  | ArcZonesAttack
  | VolleyAttack
  | SummonAttack
  | RingWaveAttack
  | IcefallAttack
  | PourLanesAttack
  | HammerfallAttack
  | HeatBurstAttack
  | RootLanesAttack
  | BloomFieldAttack;

/** 核心暴露循環（第三階段）：關閉 → 開啟預警 → 暴露 → 關閉中 → 關閉…（s）。 */
export interface CoreCycleDef {
  closed: number;
  opening: number;
  open: number;
  closing: number;
  /** 暴露時的懸浮高度（m，競技場地面以上；核心開口朝上，從高處才看得到）。 */
  exposedHeight: number;
  /** 暴露（開啟預警到關閉中）期間仍可出手的頻道：站在高台上 Dash 容易掉下去，所以預設不發射投射物。 */
  openChannels: BossChannel[];
}

export interface BossPhaseDef {
  id: string;
  /** 顯示名稱（HUD、轉換訊息）。 */
  name: string;
  /** 這個階段在什麼時候結束：某一層防禦打光，或總血量比例 ≤ 數值。最後一個階段寫 'hull'（擊毀）。 */
  until: DefenseLayer | number;
  /** 可用的攻擊與權重。 */
  attacks: { id: string; weight: number }[];
  /** 每個頻道兩次攻擊之間的空檔（s，在 [gapMin, gapMax] 之間擲骰；狂暴時 × enrage.cooldownMult）。 */
  gapMin: number;
  gapMax: number;
  /** 機體受到的傷害倍率（第三階段核心關閉時只剩一點點）與弱點（雷射發射器或核心）的額外倍率。 */
  bodyMult: number;
  weakMult: number;
  /** 弱點在哪：發射器（第一、二階段）或核心（第三階段，暴露時才打得到）。 */
  weak: 'emitters' | 'core';
  coreCycle: CoreCycleDef | null;
  /** 懸浮：高度（m，地面以上）、漂移半徑（m，繞競技場中心）、漂移速度（m/s）。 */
  hover: { height: number; radius: number; speed: number };
  /** 進入這個階段時立即召喚的護衛數（召喚攻擊的 enemy）。 */
  guardsOnEnter: number;
}

export interface BossLootDef {
  /** 掉落來源（M2-03 的掉落表：保證史詩、計數不計入保底）與擲幾次。 */
  source: 'boss';
  rolls: number;
  /** 額外的傳說武器機率。 */
  legendaryChance: number;
  /** Boss 專屬原型武器（uniques.ts 的 id）與機率。 */
  uniqueId: string;
  uniqueChance: number;
}

/** 通關時間的估算模型（純粹的估算，用來設定血量；實際手感要實機遊玩確認）。 */
export interface BossTimeModel {
  /** 參考裝備的持續 DPS（M2-05 的 estimateWeapon；等級 10、稀有的平均約 240）。 */
  referenceDps: number;
  /** 各階段的有效輸出比例（閃避、移動、轉換、護衛分心後真正打在 Boss 身上的時間 × 命中率）。 */
  uptime: number[];
  /** 第一、二階段打在弱點（發射器）上的比例。 */
  weakShare: number;
  /** 打到弱點的平均爆頭倍率（武器的弱點倍率）。 */
  critMult: number;
  /** 核心暴露時真正打到核心的比例（要先抓鉤上高處）。 */
  coreHitRate: number;
}

export interface BossDef {
  id: string;
  name: string;
  /** 英文代號（HUD 副標）。 */
  latin: string;
  /** 場地攻擊的元素（受擊畫面用；省略 = 電弧）。 */
  element?: DamageInfo['element'];
  /** 防禦層（標準難度；難度倍率乘在上面）。 */
  defense: { shield: number; armor: number; hull: number };
  phases: BossPhaseDef[];
  attacks: BossAttackDef[];
  /** 狂暴：最後一個階段的機體 ≤ hullFraction 時進入；空檔與冷卻 × cooldownMult、雷射牆與飛彈速度 × speedMult、飛彈與雷射牆加量。 */
  enrage: { hullFraction: number; cooldownMult: number; speedMult: number; extraMissiles: number; extraWalls: number };
  intro: { duration: number; fromHeight: number };
  transition: { duration: number; rise: number; trauma: number };
  death: { duration: number };
  /** 碰到機體：傷害、推開速度（m/s）、間隔（s）；半徑以機體中心算（m）。 */
  contact: { radius: number; damage: number; knockback: number; cooldown: number };
  /** 掉進墜落區（競技場外圈的深坑）回到入口時的傷害。 */
  fallDamage: number;
  loot: BossLootDef;
  timeModel: BossTimeModel;
}

/** 最短預警時間（s）：所有強力攻擊都必須至少有這麼久的預警。 */
export const BOSS_MIN_WARN = 0.6;

export function bossAttack(def: Readonly<BossDef>, id: string): BossAttackDef | undefined {
  return def.attacks.find((a) => a.id === id);
}

/** 階段結束的總血量比例（0..1；最後一個階段為 0）。layer：那一層打光時剩下的比例（護盾 → 裝甲 → 機體的順序）。 */
export function phaseThreshold(def: Readonly<BossDef>, index: number): number {
  const p = def.phases[index];
  if (!p) return 0;
  const d = def.defense;
  const total = Math.max(1e-6, d.shield + d.armor + d.hull);
  if (typeof p.until === 'number') return Math.min(1, Math.max(0, p.until));
  if (p.until === 'shield') return (d.armor + d.hull) / total;
  if (p.until === 'armor') return d.hull / total;
  return 0;
}

/** 資料合法性（測試與載入時檢查）。回傳錯誤訊息（空 = 合法）。 */
export function validateBossDef(def: Readonly<BossDef>, knownEnemies: readonly string[] = []): string[] {
  const errors: string[] = [];
  const pos = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x) && x > 0;
  const nonNeg = (x: unknown): boolean => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  if (!def.id) errors.push('缺少 id');
  for (const k of ['shield', 'armor', 'hull'] as const) if (!nonNeg(def.defense[k])) errors.push(`defense.${k} 必須 ≥ 0`);
  if (!pos(def.defense.hull)) errors.push('defense.hull 必須 > 0');
  if (def.phases.length === 0) errors.push('至少要有一個階段');
  const ids = new Set<string>();
  for (const a of def.attacks) {
    if (ids.has(a.id)) errors.push(`攻擊 id 重複：${a.id}`);
    ids.add(a.id);
    if (!(BOSS_ATTACK_KINDS as readonly string[]).includes(a.kind)) errors.push(`${a.id}：未知的攻擊種類 ${a.kind}`);
    if (!(BOSS_CHANNELS as readonly string[]).includes(a.channel)) errors.push(`${a.id}：未知的頻道 ${a.channel}`);
    if (!(a.warn >= BOSS_MIN_WARN)) errors.push(`${a.id}：預警 ${a.warn} s 少於 ${BOSS_MIN_WARN} s`);
    if (!nonNeg(a.recover) || !nonNeg(a.cooldown)) errors.push(`${a.id}：收招與冷卻必須 ≥ 0`);
    switch (a.kind) {
      case 'laserWalls':
        if (!(a.walls >= 1)) errors.push(`${a.id}：牆數必須 ≥ 1`);
        if (!pos(a.duration) || !pos(a.angularSpeed) || !pos(a.height) || !pos(a.thickness)) errors.push(`${a.id}：時間、角速度、高度、厚度必須 > 0`);
        if (!(a.outerRadius > a.innerRadius)) errors.push(`${a.id}：外半徑必須大於內半徑`);
        if (!pos(a.hitCooldown)) errors.push(`${a.id}：傷害間隔必須 > 0`);
        break;
      case 'missiles':
        if (!(a.count >= 1)) errors.push(`${a.id}：飛彈數必須 ≥ 1`);
        if (!pos(a.speed) || !pos(a.turnRate) || !pos(a.lifetime) || !pos(a.radius)) errors.push(`${a.id}：速度、轉向、壽命、半徑必須 > 0`);
        if (!nonNeg(a.homingDelay) || !pos(a.homingTime)) errors.push(`${a.id}：追蹤時間必須 > 0`);
        break;
      case 'arcZones':
        if (a.patterns.length === 0) errors.push(`${a.id}：至少要有一個圖樣`);
        for (const p of a.patterns) {
          if (p.zones.length === 0) errors.push(`${a.id}/${p.id}：沒有區域`);
          for (const z of p.zones) if (!(z.r1 > z.r0) || !(z.a1 > z.a0)) errors.push(`${a.id}/${p.id}：區域範圍不合法`);
        }
        if (!pos(a.active) || !pos(a.tick)) errors.push(`${a.id}：通電時間與傷害間隔必須 > 0`);
        break;
      case 'volley':
        if (!(a.bursts >= 1) || !(a.perBurst >= 1) || !pos(a.speed)) errors.push(`${a.id}：輪數、每輪發數、速度不合法`);
        break;
      case 'ringWave':
        if (!(a.rings >= 1) || !pos(a.speed) || !pos(a.interval) || !pos(a.height) || !pos(a.thickness)) errors.push(`${a.id}：環數、速度、間隔、高度、厚度必須 > 0`);
        if (!(a.maxRadius > a.innerRadius)) errors.push(`${a.id}：最大半徑必須大於起始半徑`);
        break;
      case 'icefall':
        if (!(a.count >= 1) || !pos(a.interval) || !pos(a.radius) || !pos(a.height)) errors.push(`${a.id}：數量、間隔、半徑、高度必須 > 0`);
        if (!(a.fallTime >= BOSS_MIN_WARN)) errors.push(`${a.id}：落下預警 ${a.fallTime} s 少於 ${BOSS_MIN_WARN} s`);
        break;
      case 'pourLanes':
        if (!(a.beats >= 1) || !pos(a.laneWidth) || !pos(a.active) || !pos(a.tick)) errors.push(`${a.id}：拍數、道寬、澆注時間、傷害間隔必須 > 0`);
        if (!(a.interval >= BOSS_MIN_WARN) || !(a.interval > a.active)) errors.push(`${a.id}：每拍間隔必須 ≥ ${BOSS_MIN_WARN} s 且大於澆注時間`);
        break;
      case 'hammerfall':
        if (!(a.sets >= 1) || !pos(a.radius) || !pos(a.height) || !pos(a.ringHeight)) errors.push(`${a.id}：組數、半徑、高度必須 > 0`);
        if (!(a.ringRadius > a.radius)) errors.push(`${a.id}：外圈半徑必須大於圓半徑`);
        if (!(a.fallTime >= BOSS_MIN_WARN) || !(a.ringDelay >= BOSS_MIN_WARN)) errors.push(`${a.id}：落下與震波的預警必須 ≥ ${BOSS_MIN_WARN} s`);
        if (!(a.setInterval >= a.fallTime + a.ringDelay)) errors.push(`${a.id}：每組間隔必須 ≥ 落下 + 震波延遲`);
        break;
      case 'heatBurst':
        if (!pos(a.active) || !nonNeg(a.damage)) errors.push(`${a.id}：顯示時間必須 > 0、傷害必須 ≥ 0`);
        break;
      case 'rootLanes':
        if (!(a.beats >= 1) || !(a.laneWidth >= 2) || !pos(a.linger) || !pos(a.height)) errors.push(`${a.id}：拍數、列寬（≥ 2 m）、停留、高度不合法`);
        if (!(a.interval - a.linger >= BOSS_MIN_WARN)) errors.push(`${a.id}：兩拍之間的移動時間少於 ${BOSS_MIN_WARN} s`);
        break;
      case 'bloomField':
        if (!(a.waves >= 1) || !(a.count >= 1) || !pos(a.radius) || !pos(a.height)) errors.push(`${a.id}：批數、朵數、半徑、高度必須 > 0`);
        if (!(a.grow >= BOSS_MIN_WARN) || !(a.interval >= a.grow)) errors.push(`${a.id}：生長預警必須 ≥ ${BOSS_MIN_WARN} s，間隔不能短於生長時間`);
        if (!(a.gap >= 1)) errors.push(`${a.id}：花與花之間的空隙必須 ≥ 1 m`);
        break;
      case 'summon':
        if (!(a.count >= 1) || !(a.maxAlive >= 1)) errors.push(`${a.id}：召喚數不合法`);
        if (knownEnemies.length > 0 && !knownEnemies.includes(a.enemy)) errors.push(`${a.id}：未知的敵人 ${a.enemy}`);
        break;
    }
  }
  let prev = 1;
  def.phases.forEach((p, i) => {
    if (p.attacks.length === 0) errors.push(`${p.id}：沒有攻擊`);
    for (const a of p.attacks) {
      if (!ids.has(a.id)) errors.push(`${p.id}：未知的攻擊 ${a.id}`);
      if (!(a.weight > 0)) errors.push(`${p.id}/${a.id}：權重必須 > 0`);
    }
    if (!(p.gapMax >= p.gapMin) || !nonNeg(p.gapMin)) errors.push(`${p.id}：空檔範圍不合法`);
    if (!nonNeg(p.bodyMult) || !nonNeg(p.weakMult)) errors.push(`${p.id}：傷害倍率必須 ≥ 0`);
    if (!pos(p.hover.height)) errors.push(`${p.id}：懸浮高度必須 > 0`);
    const th = phaseThreshold(def, i);
    if (th > prev + 1e-9) errors.push(`${p.id}：門檻 ${th.toFixed(3)} 高於前一階段`);
    prev = th;
    if (i === def.phases.length - 1 && th !== 0) errors.push('最後一個階段必須打到機體歸零（until: hull）');
    if (p.coreCycle) {
      const c = p.coreCycle;
      if (!pos(c.open) || !pos(c.closed) || !(c.opening >= BOSS_MIN_WARN) || !nonNeg(c.closing)) errors.push(`${p.id}：核心循環時間不合法（開啟預警 ≥ ${BOSS_MIN_WARN} s）`);
      if (p.weak !== 'core') errors.push(`${p.id}：有核心循環時弱點必須是核心`);
    }
  });
  if (!(def.loot.rolls >= 1)) errors.push('loot.rolls 必須 ≥ 1');
  for (const k of ['legendaryChance', 'uniqueChance'] as const) if (!(def.loot[k] >= 0 && def.loot[k] <= 1)) errors.push(`loot.${k} 必須在 0..1`);
  if (def.timeModel.uptime.length !== def.phases.length) errors.push('timeModel.uptime 的長度必須等於階段數');
  return errors;
}
