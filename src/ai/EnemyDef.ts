// 敵人資料格式（M3-01；M3-02 填入 7 種敵人，M3-03 的精英與 M5-04 的變體沿用）。
//
// 一個敵人 = 組件的組合：
//   Health      defense（護盾／裝甲／機體，M2-02 的防禦層）
//   Perception  perception（視野錐、視線、聽覺、反應時間、記憶）
//   Locomotion  locomotion + movement（地面：導航網格與 Detour 群體；飛行：轉向、射線避障、3D 路點圖）
//   WeaponMount attacks（投射物或範圍重擊；強力攻擊必須有預警 telegraph）
//   Brain       brain（分層狀態機的參數與位置效用評分的權重）
// 受擊範圍 hitboxes 與外觀 visual 用同一組本地座標：原點在腳底（地面）或中心（飛行），-Z 為前方、+X 為右、+Y 為上。
// 所有數值都是設定資料（調參面板「AI/敵人」可調），邏輯不寫死數字。
// M3-02 擴充：跳撲（leap）、拋射（lob：手雷、火箭）、俯衝（dive）、支援能力（ward 護盾、deploy 砲台）；正面能量盾（frontShield）、
// 固定式（stationary）、壽命（lifetime）、掉落機率（lootChance）；決策的追擊（chase）、繞飛（orbitStep）、射擊後換位、保持距離（kiteDistance）。
import type { HitZone } from '@/combat/Damage';
import type { ResponseId } from '@/fx/language/VisualLanguage';
import type { DropSource } from '@/loot/LootTables';

export type Vec3T = [number, number, number];
export type LocomotionKind = 'ground' | 'flying';

export interface DefenseDef {
  shield: number;
  armor: number;
  hull: number;
  /** 護盾在最後一次受傷後多久開始回復（s）與回復速度（每秒；0 = 不回復）。 */
  shieldRegenDelay: number;
  shieldRegenRate: number;
}

export interface PerceptionDef {
  /** 視野距離（m）與水平視野角（度，全角）。 */
  sightRange: number;
  fovDeg: number;
  /** 垂直視野（度，上下各半）。 */
  fovVerticalDeg: number;
  /** 近距離感知（m）：這個距離內不論方向都看得到（仍需視線）。 */
  closeRange: number;
  /** 反應時間（s）：在近距離持續看到玩家這麼久才確認（越遠越久，見 Perception）。 */
  reactionTime: number;
  /** 遠距離反應倍率：在視野距離邊緣的反應時間 = reactionTime × farReactionMult。 */
  farReactionMult: number;
  /** 失去視線後記住最後已知位置的時間（s）；之後回到警戒、前往最後已知位置搜尋。 */
  memoryTime: number;
  /** 聽覺倍率（× AI_CONFIG 的槍聲與爆炸半徑）。 */
  hearingMult: number;
  /** 眼睛高度（m；飛行為相對中心）。 */
  eyeHeight: number;
}

export interface MovementDef {
  /** 巡邏／一般移動速度與交戰時的速度（m/s）。 */
  speed: number;
  combatSpeed: number;
  /** 加速度（m/s²）。 */
  acceleration: number;
  /** 轉向速度（度/s）。 */
  turnRate: number;
  /** 體型（m）：導航半徑與高度（飛行：碰撞球半徑）。 */
  radius: number;
  height: number;
  /** 飛行高度範圍（m，地面以上；只有飛行）。 */
  flyHeightMin: number;
  flyHeightMax: number;
  /** 腳底到中心的高度（m；範圍傷害、瞄準點；飛行為 0）。 */
  centerY: number;
}

export interface BrainDef {
  /** 偏好的交戰距離（m）。 */
  preferredMin: number;
  preferredMax: number;
  /** 選位置的權重：掩體、側翼、保持視線。 */
  coverWeight: number;
  flankWeight: number;
  losWeight: number;
  /** 護盾被打破時去找掩體。 */
  coverOnShieldBreak: boolean;
  /** 在掩體停留的時間（s）。 */
  coverTime: number;
  /** 生命（機體）比例低於這個值時撤退一次（0 = 不撤退）。 */
  retreatHealth: number;
  /** 交戰中重新選位置的間隔（s）。 */
  repositionMin: number;
  repositionMax: number;
  /** 巡邏範圍（m，以生成點為中心）。 */
  patrolRadius: number;
  /** 警戒時在可疑位置搜尋的時間（s）。 */
  searchTime: number;
  /** 追擊（M3-02）：交戰時直接朝玩家衝（蟎雷、獵犬），不以效用評分選位置。 */
  chase?: boolean;
  /** 繞飛（M3-02，度；0 = 不繞）：交戰選位置時沿固定方向繞著玩家前進這個角度左右（蜂刺）。 */
  orbitStep?: number;
  /** 射擊後換位（M3-02，長眼）：每次出手後移到另一個位置，到位前不再攻擊。 */
  relocateAfterAttack?: boolean;
  /** 保持距離（M3-02，m；0 = 不保持）：玩家進到這個距離內時往後退（長眼、織網者）。 */
  kiteDistance?: number;
}

export type TelegraphKind = 'charge' | 'ground' | 'laser';

export interface TelegraphDef {
  kind: TelegraphKind;
  /** 預警時間（s）：開始預警到出手。 */
  duration: number;
  /** 雷射：出手前這段時間停止追蹤（鎖定，s），讓玩家有機會閃開。 */
  lockTime: number;
  /** 攻擊的識別色（圖鑑與投射物的資料用）。預警一律是黑芯加訊號紅，不讀這個值（M7-19）。 */
  color: number;
  /** 應對形狀（省略 = 由攻擊種類推導，見 fx/threat/responses.ts）。 */
  shape?: ResponseId;
  /** 預警開始的音效 id（M3-02；省略 = 依種類：蓄力 enemy.charge、其他 enemy.warn）。 */
  sound?: string;
}

/**
 * 攻擊種類：
 *   projectile 投射物（HostileBolts）。
 *   slam       範圍重擊（中心在自己或目標腳下；selfDestruct = 自爆後毀滅，蟎雷）。
 *   leap       跳撲（M3-02，獵犬）：預警時在玩家腳下標出落點，出手後沿拋物線跳過去，落地時以 radius 造成範圍傷害。
 *   lob        拋射（M3-02，哨兵手雷、堡壘火箭）：沿拋物線飛向玩家腳下（± scatter），飛行中地面標出落點，落地 fuse 秒後爆炸。
 *   dive       俯衝（M3-02，蜂刺）：飛行敵人以 diveSpeed 直線衝向玩家，穿過玩家（radius 內）時造成近戰傷害。
 *   ward       支援（M3-02，織網者）：替 radius 內最多 wardTargets 個同伴加上 wardShield 護盾，持續 wardTime 秒。
 *   deploy     部署（M3-02，織網者）：在附近的導航網格上生成 deployDef（砲台），同時最多 deployMax 個。
 */
export type AttackKind = 'projectile' | 'slam' | 'leap' | 'lob' | 'dive' | 'ward' | 'deploy';

/** 不造成傷害的支援能力（不需要看得到玩家，只要在交戰中）。 */
export function isAbility(kind: AttackKind): boolean {
  return kind === 'ward' || kind === 'deploy';
}

export interface AttackDef {
  id: string;
  name: string;
  kind: AttackKind;
  /** 每發傷害（重擊：中心傷害）。 */
  damage: number;
  /** 使用距離（m）。 */
  rangeMin: number;
  rangeMax: number;
  /** 冷卻（s，從出手結束起算）。 */
  cooldown: number;
  /** 投射物：速度、碰撞半徑、存在時間、連發數與間隔、散布（度）、預判（0 = 不預判，1 = 完全預判）。 */
  projectileSpeed: number;
  projectileRadius: number;
  projectileLifetime: number;
  burst: number;
  burstInterval: number;
  spreadDeg: number;
  lead: number;
  /** 槍口（本地座標）。 */
  muzzle: Vec3T;
  /** 重擊：半徑（m）、邊緣傷害倍率、中心位置（自己或目標腳下）、可跳過的高度（玩家腳底高於地面這麼多就躲過）。 */
  radius: number;
  edgeMult: number;
  target: 'self' | 'target';
  jumpClear: number;
  /** 預警（強力攻擊必填）。 */
  telegraph: TelegraphDef | null;
  /** 有多個攻擊可用時的選擇權重。 */
  weight: number;
  /** 出手後的收招時間（s；< 0 = 用 ATTACK_CONFIG.recoverTime）。獵犬跳撲後較長，露出背部散熱口。 */
  recover: number;
  /** 預警與出手期間的移動倍率（< 0 = 依預警種類用 ATTACK_CONFIG；蜂刺的掃射 = 1，邊繞邊射）。 */
  moveMult: number;
  /** 投射物外觀：拖尾長度（m）。 */
  trail: number;
  /** 開火音效 id（空字串 = enemy.fire）。 */
  fireSound: string;
  /** slam：自爆（出手後自己毀滅，不掉落）。 */
  selfDestruct: boolean;
  /** 預警到收招期間關閉正面能量盾（堡壘的震地：露出正面的破綻）。 */
  dropsShield: boolean;
  /** leap：飛行時間（s）與弧線高度（m）。 */
  leapTime: number;
  leapHeight: number;
  /** lob：飛行時間（s）、落地到爆炸的延遲（s）、落點散布半徑（m）。 */
  lobTime: number;
  fuse: number;
  scatter: number;
  /** dive：俯衝速度（m/s）與最長時間（s）；碰撞半徑用 radius。 */
  diveSpeed: number;
  diveTime: number;
  /** ward：每個同伴加上的護盾、持續時間（s）、最多幾個同伴；範圍用 radius。 */
  wardShield: number;
  wardTime: number;
  wardTargets: number;
  /** deploy：生成的敵人、同時最多幾個、離自己的距離（m）。 */
  deployDef: EnemyDef | null;
  deployMax: number;
  deployDistance: number;
}

export type HitShape = 'ball' | 'capsule' | 'box';

export interface HitboxDef {
  id: string;
  zone: HitZone;
  multiplier: number;
  shape: HitShape;
  /** ball：[半徑, 0, 0]；capsule：[半徑, 半長, 0]（直立）；box：半邊長。 */
  size: Vec3T;
  offset: Vec3T;
}

/**
 * 部件形狀。前五種是 M3-01 的基本體；後五種是 M7-14 的守陵者部件：
 *   lathe  車削輪廓（罐、柱、冠、尖刺）；loft 截面放樣（軀幹、肢體、槍管）；plate 帶厚度與倒角、可彎曲的多邊形甲片；
 *   cloth  會擺動的薄片（低、中畫質不畫）；glyph 貼在表面的晶紋。
 */
export type PartShape = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'lathe' | 'plate' | 'loft' | 'cloth' | 'glyph';
/**
 * 部件材質：
 *   body 深色機體、trim 金屬飾條、plate 外甲（受擊時會掉）、mask 面具（死亡時裂成兩半，精英有金色裂紋）、cloth 布、crystal 冰晶與葉片（邊緣亮）；
 *   eye 眼縫（敵方訊號紅，發現玩家時由中央往外張開）、seam 全身的紅色縫隙（蓄力時往 focus 集中）、ember 爐火（變體）；
 *   weak 弱點（琥珀色，1 Hz 呼吸）；shield 半透明能量盾（M3-02，堡壘正面）；glow = eye 的舊名（測試敵人）。
 * 眼縫、縫隙與弱點的顏色一律由 fx/language/VisualLanguage 決定，跟著色盲模式換；敵人資料不能另外指定。
 */
export type PartMaterial = 'body' | 'trim' | 'plate' | 'mask' | 'cloth' | 'crystal' | 'eye' | 'seam' | 'ember' | 'glow' | 'weak' | 'shield';
/**
 * 程序動畫群組（= 一根骨頭；樞紐點取 EnemyVisualDef.pivots，沒寫時取群組第一個部件）：
 *   legL／legR 雙足的左右腿（反相擺動）；legFL／legFR／legBL／legBR 四足（M3-02：對角同相的小跑步態）；
 *   bob 上身起伏；head 頭（起伏、低頭）；spin 旋轉環；wheel 履帶輪（依移動距離轉動，M3-02）；flapL／flapR 翅膀（高頻拍動，M3-02）；
 *   crown 冠與背鰭（發現玩家時展開）；armL／armR 手臂（蓄力時抬起）；maskL／maskR 面具的左右半（平常跟著頭，死亡時裂開）；tail 尾。
 */
export type PartAnim = 'none' | 'legL' | 'legR' | 'legFL' | 'legFR' | 'legBL' | 'legBR' | 'bob' | 'spin' | 'head' | 'wheel' | 'flapL' | 'flapR' | 'crown' | 'armL' | 'armR' | 'maskL' | 'maskR' | 'tail';

/** 放樣的一個截面：中心 x、y、z，半寬、半高，形狀指數（2 = 橢圓，4 以上接近倒角方形；省略 = 2.6）。 */
export type LoftSection = readonly [x: number, y: number, z: number, w: number, h: number, pow?: number];

export interface VisualPart {
  shape: PartShape;
  /**
   * box：寬高深；sphere：[直徑, 直徑, 直徑]；cylinder／cone：[直徑, 高, 直徑]；torus：[外徑, 管徑, 外徑]（環面在 XZ 平面）；
   * lathe／loft／plate：整體縮放；cloth：[上緣寬, 長, 下緣寬]；glyph：[邊長, 筆畫寬, 厚度]。
   */
  size: Vec3T;
  offset: Vec3T;
  /** 旋轉（度，Euler XYZ）。 */
  rot?: Vec3T;
  material: PartMaterial;
  anim?: PartAnim;
  /** lathe：由下往上的 [半徑, 高]；軸是本地 Y。 */
  profile?: readonly (readonly [number, number])[];
  /** loft：截面。 */
  sections?: readonly LoftSection[];
  /** plate：外框（本地 XY 平面，正面朝 −Z；逆時針或順時針都可以）、厚度、倒角、繞 Y 軸彎曲的半徑（0 = 平的，正 = 包住後方）。 */
  outline?: readonly (readonly [number, number])[];
  thickness?: number;
  bevel?: number;
  bend?: number;
  /** 圓周的段數（近級；省略依形狀）。 */
  sides?: number;
  /** 不平滑（一面一面的石頭、晶體）。 */
  flat?: boolean;
  /** 左右對調。 */
  flip?: boolean;
  /** 出現在哪幾級細節（0 極致、1 近、2 中、3 遠；省略 = 全部）。 */
  lod?: readonly [number, number];
  /** 細飾件（翼、尾針、冠、鰭、簷）：可以超出受擊範圍 0.15 m 以上，但至少有一個方向要細。 */
  fine?: boolean;
  /** 顏色（省略依材質取 body／trim／plate／cloth 色）與明度倍率。 */
  color?: number;
  shade?: number;
  roughness?: number;
  metalness?: number;
  /** 精英冠冕：只有詞綴數量剛好是這個數字（1–3）時才出現（M7-14）。 */
  crown?: 1 | 2 | 3;
  /** glyph：字形編號（0–23，world/glyphs.ts）。 */
  glyph?: number;
}

/** 精英詞綴外觀的掛點（M7-20 使用；敵人本地座標，m）。 */
export interface AffixSlots {
  /** 頭後、左肩、右肩、腳下。 */
  crown: Vec3T;
  shoulderL: Vec3T;
  shoulderR: Vec3T;
  feet: Vec3T;
}

export interface EnemyVisualDef {
  /** 機體（深色受光）、飾條（金屬）、外甲（石白或黃銅，約占表面三成）、布的顏色。 */
  bodyColor: number;
  trimColor: number;
  plateColor?: number;
  clothColor?: number;
  /** 外甲的 [粗糙度, 金屬度]（省略 = 石頭；黃銅約 [0.45, 0.7]）。 */
  plateFinish?: readonly [number, number];
  /** 正面能量盾的顏色（shield 材質；省略 = 盾的角色色）。 */
  shieldColor?: number;
  /** 沒有預警的投射物、護盾光束的顏色（省略 = 敵方訊號色）。 */
  boltColor?: number;
  /** 蓄力時紅色縫隙集中的地方（武器、撲擊的嘴；省略 = 正前方）。 */
  focus?: Vec3T;
  /** 骨頭的樞紐點（省略取群組第一個部件）。 */
  pivots?: Partial<Record<PartAnim, Vec3T>>;
  /** 冠掛在哪裡（省略 = head）。 */
  crownOn?: 'head' | 'bob';
  /** 巡邏時冠收起的角度（度，預設 26）與大小（預設 0.82）。 */
  crownFold?: number;
  crownRest?: number;
  /** 蓄力時手臂抬起的角度（度，預設 0：拿槍的手不動，槍口才會對準）。 */
  armRaise?: number;
  slots?: AffixSlots;
  parts: VisualPart[];
}

/** 正面能量盾（M3-02，堡壘）：從正面 arcDeg 角度內打來的傷害 × damageMult（狀態持續傷害不算）。 */
export interface FrontShieldDef {
  arcDeg: number;
  damageMult: number;
}

export interface EnemyDef {
  id: string;
  name: string;
  /** 類型與一句話說明（面板、文件；M3-02）。 */
  role?: string;
  locomotion: LocomotionKind;
  defense: DefenseDef;
  perception: PerceptionDef;
  movement: MovementDef;
  brain: BrainDef;
  attacks: AttackDef[];
  hitboxes: HitboxDef[];
  visual: EnemyVisualDef;
  /** 擊毀時的掉落來源（M2-03 的掉落表；null = 不掉落）。 */
  loot: DropSource | null;
  /** 掉落機率（M3-02；省略 = 1）：成群的小型敵人（蟎雷、蜂刺）較低。 */
  lootChance?: number;
  /** 正面能量盾（M3-02；省略 = 沒有）。 */
  frontShield?: FrontShieldDef | null;
  /** 固定式（M3-02，砲台）：不移動，只轉向。 */
  stationary?: boolean;
  /** 奇點手雷的拉扯倍率（M5-02；預設 1，0 = 不受拉扯；精英另乘 ELITE_DRAG_MULT）。 */
  dragMult?: number;
  /** 壽命（M3-02，s；省略或 0 = 無限）：時間到自己停機（不掉落）。 */
  lifetime?: number;
}

/** 預設值（M3-02 的資料只寫和預設不同的欄位也可以，用 defineEnemy 補齊）。 */
export const ATTACK_DEFAULTS: Omit<AttackDef, 'id' | 'name' | 'kind' | 'damage'> = {
  rangeMin: 0,
  rangeMax: 40,
  cooldown: 2,
  projectileSpeed: 30,
  projectileRadius: 0.2,
  projectileLifetime: 3,
  burst: 1,
  burstInterval: 0.12,
  spreadDeg: 1.5,
  lead: 0,
  muzzle: [0, 1.3, -0.5],
  radius: 4,
  edgeMult: 0.5,
  target: 'self',
  jumpClear: 1.1,
  telegraph: null,
  weight: 1,
  recover: -1,
  moveMult: -1,
  trail: 1.6,
  fireSound: '',
  selfDestruct: false,
  dropsShield: false,
  leapTime: 0.5,
  leapHeight: 1.2,
  lobTime: 1.1,
  fuse: 0.2,
  scatter: 0,
  diveSpeed: 22,
  diveTime: 0.8,
  wardShield: 60,
  wardTime: 10,
  wardTargets: 3,
  deployDef: null,
  deployMax: 2,
  deployDistance: 3,
};

export function attack(a: Pick<AttackDef, 'id' | 'name' | 'kind' | 'damage'> & Partial<AttackDef>): AttackDef {
  return {
    ...ATTACK_DEFAULTS,
    ...a,
    muzzle: [...(a.muzzle ?? ATTACK_DEFAULTS.muzzle)] as Vec3T,
    telegraph: a.telegraph ? { ...a.telegraph } : null,
  };
}

/** 一次出手的總傷害（強力攻擊判定）：投射物 × 連發、拋射 × 連發、其他 = 單次。 */
export function attackTotalDamage(a: Readonly<AttackDef>): number {
  return a.kind === 'projectile' || a.kind === 'lob' ? a.damage * Math.max(1, a.burst) : a.damage;
}

/**
 * 驗證敵人資料：數值範圍、受擊範圍、強力攻擊必須有足夠長的預警。回傳錯誤訊息（空陣列 = 合法）。
 */
export function validateEnemyDef(def: EnemyDef, rules: { strongAttackDamage: number; minTelegraphTime: number }): string[] {
  const e: string[] = [];
  const where = `敵人「${def.id}」`;
  if (!def.id) e.push('缺少 id');
  if (!(def.defense.hull > 0)) e.push(`${where}：機體必須 > 0`);
  if (def.defense.shield < 0 || def.defense.armor < 0) e.push(`${where}：護盾與裝甲不可為負`);
  if (!(def.movement.speed > 0) || !(def.movement.radius > 0)) e.push(`${where}：速度與半徑必須 > 0`);
  if (def.locomotion === 'flying' && !(def.movement.flyHeightMax >= def.movement.flyHeightMin)) e.push(`${where}：飛行高度範圍不合法`);
  if (!(def.perception.sightRange > 0) || !(def.perception.fovDeg > 0 && def.perception.fovDeg <= 360)) e.push(`${where}：視野不合法`);
  if (!(def.perception.reactionTime >= 0)) e.push(`${where}：反應時間不可為負`);
  if (!(def.brain.preferredMax >= def.brain.preferredMin)) e.push(`${where}：偏好距離不合法`);
  if (def.hitboxes.length === 0) e.push(`${where}：沒有受擊範圍`);
  if (!def.hitboxes.some((h) => h.zone === 'body')) e.push(`${where}：至少需要一個身體受擊範圍`);
  if (def.attacks.length === 0) e.push(`${where}：沒有攻擊`);
  const ids = new Set<string>();
  for (const a of def.attacks) {
    const aw = `${where} 的攻擊「${a.id}」`;
    if (ids.has(a.id)) e.push(`${aw}：id 重複`);
    ids.add(a.id);
    if (!isAbility(a.kind) && !(a.damage > 0)) e.push(`${aw}：傷害必須 > 0`);
    if (!(a.rangeMax >= a.rangeMin)) e.push(`${aw}：距離不合法`);
    if (a.kind === 'projectile' && (!(a.projectileSpeed > 0) || !(a.burst >= 1))) e.push(`${aw}：投射物速度與連發數不合法`);
    if ((a.kind === 'slam' || a.kind === 'leap' || a.kind === 'lob' || a.kind === 'dive' || a.kind === 'ward') && !(a.radius > 0)) e.push(`${aw}：半徑必須 > 0`);
    if (a.kind === 'leap' && !(a.leapTime > 0)) e.push(`${aw}：跳撲時間必須 > 0`);
    if (a.kind === 'lob' && (!(a.lobTime > 0) || !(a.burst >= 1))) e.push(`${aw}：拋射時間與連發數不合法`);
    if (a.kind === 'dive' && (!(a.diveSpeed > 0) || !(a.diveTime > 0) || def.locomotion !== 'flying')) e.push(`${aw}：俯衝只給飛行敵人，速度與時間必須 > 0`);
    if (a.kind === 'deploy' && (!a.deployDef || a.deployDef.id === def.id || !(a.deployMax >= 1))) e.push(`${aw}：部署要指定其他敵人且上限 ≥ 1`);
    if (a.kind === 'ward' && (!(a.wardShield > 0) || !(a.wardTime > 0) || !(a.wardTargets >= 1))) e.push(`${aw}：護盾量、時間與目標數必須 > 0`);
    if (a.selfDestruct && a.kind !== 'slam') e.push(`${aw}：只有範圍重擊可以自爆`);
    const total = attackTotalDamage(a);
    if (total >= rules.strongAttackDamage) {
      if (!a.telegraph) e.push(`${aw}：強力攻擊（${total}）沒有預警`);
      else if (a.telegraph.duration < rules.minTelegraphTime) e.push(`${aw}：預警 ${a.telegraph.duration} s 短於 ${rules.minTelegraphTime} s`);
    }
    if (a.telegraph && a.telegraph.kind === 'laser' && !(a.telegraph.lockTime >= 0 && a.telegraph.lockTime < a.telegraph.duration)) {
      e.push(`${aw}：雷射鎖定時間必須在 0 與預警時間之間`);
    }
    if ((a.kind === 'slam' || a.kind === 'leap') && a.telegraph && a.telegraph.kind !== 'ground') e.push(`${aw}：範圍重擊與跳撲要用地面範圍預警`);
    // 拋射物的落點標示（飛行 + 引信）也是預警：強力拋射的落點至少要顯示 minTelegraphTime。
    if (a.kind === 'lob' && total >= rules.strongAttackDamage && a.lobTime + a.fuse < rules.minTelegraphTime) e.push(`${aw}：拋射落點標示 ${a.lobTime + a.fuse} s 短於 ${rules.minTelegraphTime} s`);
  }
  if (def.frontShield && !(def.frontShield.arcDeg > 0 && def.frontShield.arcDeg <= 360 && def.frontShield.damageMult >= 0 && def.frontShield.damageMult <= 1)) {
    e.push(`${where}：正面能量盾角度或倍率不合法`);
  }
  if (def.lootChance !== undefined && !(def.lootChance >= 0 && def.lootChance <= 1)) e.push(`${where}：掉落機率必須在 0–1`);
  if (def.stationary && def.attacks.some((a) => a.kind === 'leap' || a.kind === 'dive')) e.push(`${where}：固定式敵人不能跳撲或俯衝`);
  return e;
}
