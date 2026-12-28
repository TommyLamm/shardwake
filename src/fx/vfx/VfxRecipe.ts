// 特效配方（M7-06）：一個特效 = 一份資料，列出每個圖層在四個階段的出現方式。純資料與驗證，不匯入 three，可無頭測試。
//
// 單位（最容易寫錯的地方）：
//   - 長度一律是「半徑的倍數」（1 = 判定範圍的邊緣），所以同一份配方放大縮小都對得上判定。例外只有三種，名稱都寫明是公尺：
//     width（線與帶的粗細，m）、sizeM（碎片的大小，m）、lightM（光照距離，m）。
//   - 時間是秒；at = 階段開始後幾秒；life: 'hold' = 直到特效結束（stop() 或到了 end 階段）。
//   - glow 是 Bloom 閾值的倍數（省略 = 優先級的上限，見 PRIORITIES）；顏色只寫角色名稱，不寫色碼。
//   - 區域座標：+Y = 表面的法線，原點 = 特效的中心（貼著表面）。
//
// 四個階段對應 M7-01 的時間語法：
//   omen   預兆：從 play() 開始，長度 = 呼叫端的 warn（或配方的 warn；0 = 沒有預兆）
//   burst  爆發：預兆結束的瞬間（at 從這裡起算）
//   linger 殘留：at 從爆發起算；邊框在 active 秒之後消失 = 已經安全
//   end    結束：duration 秒之後，或 stop() 時
import { QUALITY_LEVELS, type QualityLevel } from '@/core/quality';
import { SHEET_IDS, type SheetId } from '@/fx/vfx/sheets';
import { FRAMES, MATTER_IDS, PRIORITIES, ROLES, type CombatRole, type MatterId, type Owner, type PriorityId } from '@/fx/language/VisualLanguage';

export const VFX_PHASES = ['omen', 'burst', 'linger', 'end'] as const;
export type VfxPhase = (typeof VFX_PHASES)[number];
export const VFX_PHASE_NAMES: Readonly<Record<VfxPhase, string>> = { omen: '預兆', burst: '爆發', linger: '殘留', end: '結束' };

export type Range = readonly [number, number];

/** 每種圖層都有的欄位。 */
export interface LayerBase {
  /** 階段開始後幾秒出現（預設 0）。 */
  at?: number;
  /** 存在幾秒；'hold' = 直到特效結束。 */
  life: number | 'hold';
  /** 顏色的角色（預設 = 配方的 element；frame 圖層預設 = 邊框的顏色）。 */
  role?: CombatRole;
  /** 發光強度：Bloom 閾值的倍數（預設 = 優先級的上限）。 */
  glow?: number;
  /** 不透明度（預設 1）。 */
  alpha?: number;
  /** 位移（半徑的倍數；+Y = 法線方向）。 */
  pos?: readonly [number, number, number];
  /** 次要圖層：預算不足時先減半（煙、碎片、餘燼）。 */
  secondary?: boolean;
  /** 至少要這個畫質才畫。 */
  min?: QualityLevel;
  /** 閃光：「減少閃光」時不畫。 */
  flash?: boolean;
  /** 大幅移動：「減少動態」時不畫。 */
  motion?: boolean;
  /** 不受準星保護（預設受保護）：只給很小、壓淡就認不出來的主體（奇點的黑芯）。 */
  solid?: boolean;
}

export interface FlipbookLayer extends LayerBase {
  /** 煙火序列圖：blast 爆炸火球、flame 火舌（循環）、smoke 煙或塵、mist 貼地的霧（循環）。 */
  flipbook: SheetId;
  count: number;
  /** 大小（面片半徑）：出生 → 結束。 */
  size: Range;
  /** 分布：離中心的距離範圍（預設 [0, 0]）。 */
  area?: Range;
  /** 離地高度範圍（預設 [0, 0]）。 */
  height?: Range;
  /** 存在期間往外、往上移動多少。 */
  out?: number;
  rise?: number;
  /** 前幾秒就移動、長大完（之後停住；預設 = 整個 life）。衝出去後瞬間靜止的冷霧用。 */
  rush?: number;
  /** 煙的材質（預設 smoke）；發光的部分用 role。 */
  matter?: MatterId;
  /** 一直在原地重生（預設：flame、mist 為 true；life 是一次循環的秒數，整體存在到特效結束）。 */
  loop?: boolean;
}

export const SHARD_STYLES = ['stone', 'metal', 'ice', 'crystal', 'drop', 'hex'] as const;
export type ShardStyle = (typeof SHARD_STYLES)[number];

export interface ShardLayer extends LayerBase {
  /** 有厚度的碎片：stone 石塊、metal 薄片、ice 冰柱、crystal 發光的碎晶、drop 液滴（深色外緣、亮芯；glow 0 = 黑油）、hex 六角薄片（護盾的碎片）。 */
  shard: ShardStyle;
  count: number;
  /** 大小（m）。 */
  sizeM: Range;
  /** 飛多遠（半徑的倍數）；spike 時 = 立在離中心多遠。 */
  reach: Range;
  /** 從離中心多遠的地方起飛（半徑的倍數；預設都從中心）。 */
  area?: Range;
  /** 往上的角度（度；預設 [15, 65]）。 */
  pitch?: Range;
  /** 不飛：從地面長出來的尖柱，朝外傾斜（冰晶）。 */
  spike?: boolean;
  /** 不飛：由 reach 的距離沿弧線被吸進 pos（life = 一趟的秒數，循環到特效結束）。 */
  pull?: boolean;
  /** 起飛的高度範圍（半徑的倍數；加在 pos 上）。 */
  height?: Range;
  /** 不飛：掛在離軸 reach 遠、height 高的地方，拉長後滴落到地面（life = 一輪的秒數，循環到特效結束；M7-17）。 */
  drip?: boolean;
}

export const RIBBON_STYLES = ['bolt', 'streak', 'sweep', 'vine'] as const;
export type RibbonStyle = (typeof RIBBON_STYLES)[number];
export const RIBBON_PATHS = ['radial', 'up', 'ring', 'spiral', 'link'] as const;
export type RibbonPath = (typeof RIBBON_PATHS)[number];

export interface RibbonLayer extends LayerBase {
  /** 彩帶：bolt 電弧（抖動）、streak 飛散的光條、sweep 刀光或軌跡、vine 藤與裂縫。 */
  ribbon: RibbonStyle;
  /** 路徑：radial 由中心往外、up 往上（reach 的第二個值 = 頂端離軸多遠）、ring 繞圈、spiral 往內旋、link 連到 play() 給的 targets。 */
  path: RibbonPath;
  count: number;
  /** 走到多遠。 */
  reach: Range;
  /** 高度（起點 → 終點）。 */
  height?: Range;
  /** 寬度（m）。 */
  width: number;
  /** 從頭畫到尾要幾秒（預設 0 = 立刻）。 */
  grow?: number;
  /** 尾巴的長度（0–1；1 = 整條留著）。 */
  tail?: number;
  /** 橫向抖動（半徑的倍數）。 */
  jitter?: number;
  /** 反過來：由外往中心（link、radial）。 */
  inward?: boolean;
}

export const SHELL_STYLES = ['sphere', 'dome', 'cylinder', 'hole', 'disc'] as const;
export type ShellStyle = (typeof SHELL_STYLES)[number];
export const VOLUME_PATTERNS = ['plain', 'hex', 'flow'] as const;
export type VolumePattern = (typeof VOLUME_PATTERNS)[number];

export interface ShellLayer extends LayerBase {
  /**
   * 殼：sphere 球、dome 半球、cylinder 圓柱牆。邊緣亮、與場景的交線發亮。
   * hole 全黑的球（邊緣一圈光）、disc 繞著它傾斜旋轉的吸積盤（height = 黑球的半徑）；兩者隨進度（setProgress）縮成一點。
   */
  shell: ShellStyle;
  r: number | Range;
  /** 圓柱的高度（預設 0.5）；disc = 黑球的半徑。 */
  height?: number;
  /** 長到 r 的第二個值要幾秒（預設 = life）。 */
  grow?: number;
  /** plain 只有邊緣光、hex 六角格（護盾）、flow 往上流的紋理。 */
  pattern?: VolumePattern;
  /** 結束時以噪聲溶解（否則淡出）。 */
  dissolve?: boolean;
}

export const BEAM_STYLES = ['column', 'cone', 'lance'] as const;
export type BeamStyle = (typeof BEAM_STYLES)[number];

export interface BeamLayer extends LayerBase {
  /** 光柱：column 柱、cone 往上張開的錐、lance 細而亮的光矛。 */
  beam: BeamStyle;
  /** 底部半徑。 */
  r: number;
  /** 高度。 */
  height: number;
  grow?: number;
}

export const RING_STYLES = ['glyph', 'teeth', 'shock', 'dial', 'line', 'dash', 'lock', 'fuse', 'hex', 'ward'] as const;
export type RingStyle = (typeof RING_STYLES)[number];

export interface RingLayer extends LayerBase {
  /**
   * 環：glyph 己方的晶紋環、teeth 敵方的黑芯紅齒、shock 衝擊環、dial 刻度盤（隨進度點亮）、line 細線、
   * dash 斷續的粗線（範圍內會傷到自己）、lock 菱形框（鎖定）、fuse 三段環（隨進度燒掉）、
   * hex 往外盪開的六角格（打在護盾上；width = 一格的大小）、ward 盾形的輪廓（擋下、免疫）。
   */
  ring: RingStyle;
  /** 外緣的半徑（1 = 判定範圍的邊緣）；兩個值 = 由前者長到後者。 */
  r: number | Range;
  grow?: number;
  /** 帶寬（m；預設 0.42）。 */
  width?: number;
  /** 邊框：不透明度跟著時間語法（預兆 0.1 s 內出現、作用結束立刻消失）。 */
  frame?: boolean;
  /** 貼地（預設）、面向鏡頭，或懸空（垂直於特效的法線，不投影；字形環隨進度放大）。後兩種的高度用 pos 的 y。 */
  facing?: 'ground' | 'camera' | 'air';
  /** 內、外圈的轉速（弧度／秒）。 */
  spin?: Range;
  /** dial：進度降到這個比例以下，刻度才開始逐一熄滅（預設 1 = 全程）。 */
  late?: number;
}

export const GROUND_STYLES = ['fill', 'scorch', 'frost', 'etch', 'crack', 'dust', 'web', 'dent', 'hand'] as const;
export type GroundStyle = (typeof GROUND_STYLES)[number];

export interface GroundLayer extends LayerBase {
  /**
   * 地面貼花（投影到不平的地面）：fill 預兆的填滿、scorch 焦痕、frost 霜、etch 蝕斑、crack 發光的裂縫、dust 塵、
   * web 爬行的電紋、dent 紅熱邊緣的凹痕、hand 隨進度轉動的日晷指針。
   */
  ground: GroundStyle;
  r: number | Range;
  grow?: number;
}

export interface DistortLayer extends LayerBase {
  /** 扭曲：pulse 衝擊環、heat 熱氣、lens 往中心吸（高、極致；減少動態時關閉）。 */
  distort: 'pulse' | 'heat' | 'lens';
  r: number;
  strength: number;
}

export interface LightLayer extends LayerBase {
  /** 點光源的強度（取用 FxLightPool；低、中畫質沒有位置時不亮，畫面不能只靠它）。 */
  light: number;
  /** 照多遠（m，上限 14）。 */
  lightM?: number;
  /** 變暗的曲線（預設 2）。 */
  fade?: number;
}

export interface SparkLayer extends LayerBase {
  /** 沿用 M1-11 的命中火花（WeaponFx.sparks）：初速 m/s。 */
  sparks: number;
  speed: number;
  /** 大小（m）。 */
  sizeM: number;
  spread?: number;
}

export type VfxLayer = FlipbookLayer | ShardLayer | RibbonLayer | ShellLayer | BeamLayer | RingLayer | GroundLayer | DistortLayer | LightLayer | SparkLayer;

export const LAYER_KINDS = ['flipbook', 'shard', 'ribbon', 'shell', 'ring', 'ground', 'beam', 'distort', 'light', 'sparks'] as const;
export type LayerKind = (typeof LAYER_KINDS)[number];
export const LAYER_NAMES: Readonly<Record<LayerKind, string>> = {
  flipbook: '煙火', shard: '碎片', ribbon: '彩帶', shell: '殼', ring: '環與字形', ground: '地面貼花', beam: '光柱', distort: '扭曲', light: '光', sparks: '火花（舊）',
};

export function layerKind(l: Readonly<VfxLayer>): LayerKind {
  for (const k of LAYER_KINDS) if (k in l) return k;
  throw new Error('圖層沒有種類（需要 flipbook、shard、ribbon、shell、ring、ground、beam、distort、light 或 sparks 其中一個欄位）');
}

export interface VfxPhaseDef {
  /** 階段開始的時間：linger、end 從爆發起算（預設 0；end 的預設是 duration）。omen、burst 不填。 */
  at?: number;
  layers: readonly VfxLayer[];
}

export type VfxPhases = Partial<Record<VfxPhase, VfxPhaseDef>>;

export interface VfxRecipe {
  /** 與 bindings.ts、展示台相同的 id。 */
  id: string;
  name: string;
  /** 誰的：決定邊框的形狀、顏色與使用哪個時鐘。 */
  owner: Owner;
  /** 什麼屬性：填色與母題。 */
  element: CombatRole;
  priority: PriorityId;
  /** 'gameplay' = 由呼叫端傳入判定半徑（一定要有 r = 1 的邊框）；數字 = 固定的公尺數（沒有判定的裝飾）。 */
  radius: 'gameplay' | number;
  /** 預兆的秒數（呼叫端可以覆寫）。 */
  warn?: number;
  /** 作用時間：爆發後邊框再留幾秒（預設 0.12 = 瞬間）。 */
  active?: number;
  /** 爆發後幾秒進入 end；'hold' = 直到 stop()（預設 = linger 的圖層都結束）。 */
  duration?: number | 'hold';
  /** 掛在目標身上的持續特效：同一個目標最多兩種（VfxDirector）。 */
  sustained?: boolean;
  /** 0.1 秒內在同一處重複播放時合成一個（預設：P2、P3 為 true）。 */
  merge?: boolean;
  phases: VfxPhases;
  /** 無障礙的替代：該階段整個換掉。沒寫的階段照原樣，但標記 flash／motion 的圖層會拿掉。 */
  reduced?: { flash?: VfxPhases; motion?: VfxPhases };
}

/** 編譯配方時的條件。 */
export interface VfxContext {
  quality: QualityLevel;
  particleScale: number;
  reduceFlash: boolean;
  reduceMotion: boolean;
  /** 己方技能的數量倍率（VFX_STYLE.density；預設 1）。 */
  density?: number;
}

/** 各圖層在某個畫質的數量（粒子才有）：碎片依倍率、煙火與彩帶增加得少（填色量）、低與中的煙火減半。 */
export function scaledCount(kind: LayerKind, count: number, c: Readonly<Pick<VfxContext, 'quality' | 'particleScale' | 'reduceMotion'>>): number {
  const s = c.particleScale;
  const low = c.quality === 'low' || c.quality === 'medium';
  const k = kind === 'shard' || kind === 'sparks' ? s : kind === 'flipbook' ? (low ? s * 0.72 : Math.pow(s, 0.45)) : kind === 'ribbon' ? Math.pow(s, 0.5) : 1;
  const motion = c.reduceMotion && (kind === 'shard' || kind === 'sparks' || kind === 'ribbon') ? 0.4 : 1;
  return Math.max(1, Math.round(count * k * motion));
}

/** 編譯後的一個圖層：已經挑過畫質與無障礙設定、數量算好。 */
export interface CompiledLayer {
  kind: LayerKind;
  layer: VfxLayer;
  count: number;
  at: number;
  /** 估計的填色面積（半徑 1 m 時的 m²，正對鏡頭）。 */
  area: number;
  /** 貼著表面：斜看時面積變小。 */
  flat: boolean;
  /** 從出生起存在幾秒（Infinity = 直到特效結束）。 */
  span: number;
}

export interface CompiledRecipe {
  recipe: VfxRecipe;
  /** 每個階段的圖層，依 at 排序。 */
  phases: Record<VfxPhase, CompiledLayer[]>;
  lingerAt: number;
  /** 爆發後幾秒結束（Infinity = 直到 stop()）。 */
  duration: number;
  merge: boolean;
}

const pair = (v: number | Range | undefined, def: number): Range => (v === undefined ? [def, def] : typeof v === 'number' ? [v, v] : v);
/** 半徑欄位的最後一個值。 */
export const finalRadius = (v: number | Range): number => (typeof v === 'number' ? v : v[1]);

/** 一個圖層大約蓋住多少面積（半徑 = 1 時的 m²；粗估，只用來排預算）。 */
export function layerArea(kind: LayerKind, l: Readonly<VfxLayer>, count: number): number {
  switch (kind) {
    case 'flipbook': {
      const s = (l as FlipbookLayer).size;
      const m = (s[0] + s[1]) / 2;
      return count * m * m * 3.3;
    }
    case 'shard': return count * 0.004;
    case 'ribbon': return count * ((l as RibbonLayer).reach[1] * (l as RibbonLayer).width * 0.4);
    case 'shell': return pair((l as ShellLayer).r, 1)[1] ** 2 * ((l as ShellLayer).shell === 'disc' ? 1.5 : 4);
    case 'beam': return (l as BeamLayer).r * (l as BeamLayer).height * 3;
    case 'ring':
    case 'ground': return finalRadius((l as RingLayer | GroundLayer).r) ** 2 * 4.8;
    default: return 0;
  }
}

/** 依畫質與無障礙設定挑出要播放的圖層（換設定、改配方時才重算；play() 不配置記憶體）。 */
export function compileRecipe(r: VfxRecipe, c: Readonly<VfxContext>): CompiledRecipe {
  const q = QUALITY_LEVELS.indexOf(c.quality);
  const phases = { omen: [], burst: [], linger: [], end: [] } as Record<VfxPhase, CompiledLayer[]>;
  const lingerAt = r.phases.linger?.at ?? 0;
  let last = 0;
  for (const p of VFX_PHASES) {
    const alt = (c.reduceFlash ? r.reduced?.flash?.[p] : undefined) ?? (c.reduceMotion ? r.reduced?.motion?.[p] : undefined);
    const def = alt ?? r.phases[p];
    for (const layer of def?.layers ?? []) {
      if (layer.min && q < QUALITY_LEVELS.indexOf(layer.min)) continue;
      if ((layer.flash && c.reduceFlash) || (layer.motion && c.reduceMotion)) continue;
      const kind = layerKind(layer);
      if (kind === 'distort' && c.reduceMotion) continue;
      const base = 'count' in layer ? layer.count : kind === 'sparks' ? (layer as SparkLayer).sparks : 1;
      const count = 'count' in layer || kind === 'sparks' ? scaledCount(kind, base * (r.owner === 'player' ? (c.density ?? 1) : 1), c) : 1;
      const at = Math.max(0, layer.at ?? 0);
      const loops = ('flipbook' in layer && (layer.loop ?? (layer.flipbook === 'flame' || layer.flipbook === 'mist'))) || ('shard' in layer && (layer.pull === true || layer.drip === true));
      const flat = kind === 'ground' || (kind === 'ring' && (layer as RingLayer).facing !== 'camera');
      phases[p].push({ kind, layer, count, at, area: layerArea(kind, layer, count), flat, span: layer.life === 'hold' || loops ? Infinity : layer.life });
      if (p !== 'end' && p !== 'omen' && typeof layer.life === 'number') last = Math.max(last, (p === 'linger' ? lingerAt : 0) + at + layer.life);
    }
    phases[p].sort((a, b) => a.at - b.at);
  }
  const duration = r.duration === 'hold' ? Infinity : (r.duration ?? r.phases.end?.at ?? last);
  return { recipe: r, phases, lingerAt, duration, merge: r.merge ?? (r.priority === 'P2' || r.priority === 'P3') };
}

// ── 驗證 ─────────────────────────────────────────────────

/** 單一圖層的數量上限（高畫質；超過就該換做法）。 */
export const LAYER_LIMITS: Readonly<Partial<Record<LayerKind, number>>> = { flipbook: 32, shard: 64, ribbon: 32, sparks: 60 };

/** 配方的問題（空陣列 = 合格）。規則來自 VisualLanguage：邊框、優先級、亮度、半徑。 */
export function validateRecipe(r: Readonly<VfxRecipe>): string[] {
  const out: string[] = [];
  const err = (m: string): void => void out.push(`配方「${r.id}」：${m}`);
  if (!/^[a-z][\w-]*(\.[\w-]+)+$/i.test(r.id)) err('id 的格式是「群組.名稱」');
  if (!r.name) err('缺少名稱');
  if (!ROLES[r.element] || !FRAMES[r.owner] || !PRIORITIES[r.priority]) return [...out, `配方「${r.id}」：owner、element 或 priority 不存在`];
  const hostile = r.owner === 'enemy' || r.owner === 'environment';
  if (r.priority === 'P0' && !hostile) err('P0 只給敵方與環境的危險');
  if (hostile && r.radius === 'gameplay' && r.priority !== 'P0') err('敵方會傷到玩家的特效必須是 P0');
  if (typeof r.radius === 'number' && !(r.radius > 0)) err('radius 必須 > 0');
  if (!r.phases.burst) err('一定要有 burst 階段');
  if (r.duration === 'hold' && !r.phases.end) err('duration 是 hold 時要有 end 階段（stop() 之後的收尾）');
  const P = PRIORITIES[r.priority];
  const check = (phases: VfxPhases, where: string): boolean => {
    let framed = false;
    for (const p of VFX_PHASES) {
      const def = phases[p];
      if (!def) continue;
      def.layers.forEach((l, i) => {
        const at = `${where}${VFX_PHASE_NAMES[p]} #${i + 1}`;
        const kinds = LAYER_KINDS.filter((k) => k in l);
        if (kinds.length !== 1) return err(`${at}：一個圖層只能有一種（${kinds.join('、') || '沒有種類'}）`);
        const k = kinds[0]!;
        if (l.life !== 'hold' && !(l.life > 0)) err(`${at}：life 必須 > 0`);
        // 預兆的 hold = 直到爆發，不需要收尾。
        if (l.life === 'hold' && p !== 'omen' && r.duration === undefined && !r.phases.end) err(`${at}：life 是 hold 時要有 duration 或 end 階段`);
        if (l.life === 'hold' && p === 'end') err(`${at}：結束階段不能有 hold`);
        if (l.role && !ROLES[l.role]) err(`${at}：角色「${l.role}」不存在`);
        if (l.glow !== undefined && l.glow > P.glow) err(`${at}：glow ${l.glow} 超過 ${P.id} 的上限 ${P.glow}`);
        if (l.alpha !== undefined && !(l.alpha > 0 && l.alpha <= 1)) err(`${at}：alpha 必須在 (0, 1]`);
        const limit = LAYER_LIMITS[k];
        const count = 'count' in l ? l.count : 'sparks' in l ? l.sparks : 0;
        if (limit && !(count >= 1 && count <= limit)) err(`${at}：數量 ${count} 必須在 1–${limit}`);
        if ('flipbook' in l && !(SHEET_IDS as readonly string[]).includes(l.flipbook)) err(`${at}：沒有序列圖「${l.flipbook}」`);
        if ('matter' in l && l.matter && !(MATTER_IDS as readonly string[]).includes(l.matter)) err(`${at}：沒有物質「${l.matter}」`);
        if ('ring' in l) {
          if (l.frame && Math.abs(finalRadius(l.r) - 1) < 1e-6 && (p === 'omen' || p === 'burst')) framed = true;
          if (l.frame && finalRadius(l.r) !== 1) err(`${at}：邊框的外緣必須等於判定範圍（r = 1）`);
          if (l.frame && l.role && l.role !== FRAMES[r.owner].color) err(`${at}：邊框的顏色由 owner 決定，不要指定 role`);
          if (l.ring === 'teeth' && !hostile) err(`${at}：尖齒邊框只給敵方與環境`);
          if (l.ring === 'glyph' && hostile) err(`${at}：晶紋環只給己方`);
          if (l.frame && l.ring !== (hostile ? 'teeth' : 'glyph')) err(`${at}：${FRAMES[r.owner].name}的邊框要用 ${hostile ? 'teeth' : 'glyph'}`);
        }
        // 敵方的填色只能在邊框以內。
        if (hostile && ('ring' in l || 'ground' in l || 'shell' in l) && !('frame' in l && l.frame) && finalRadius(l.r) > 1) err(`${at}：敵方的填色不能超出邊框`);
      });
    }
    return framed;
  };
  const framed = check(r.phases, '');
  if (r.radius === 'gameplay' && !framed) err('radius 是 gameplay 時，omen 或 burst 要有一個 r = 1 的邊框（ring，frame: true）');
  for (const k of ['flash', 'motion'] as const) if (r.reduced?.[k]) check(r.reduced[k], k === 'flash' ? '減少閃光・' : '減少動態・');
  return out;
}

/** 邊框外緣的半徑（m）：判定半徑 × r。沒有邊框時為 null。 */
export function frameRadius(r: Readonly<VfxRecipe>, radius: number): number | null {
  for (const p of ['burst', 'omen'] as const) for (const l of r.phases[p]?.layers ?? []) if ('ring' in l && l.frame) return finalRadius(l.r) * radius;
  return null;
}
