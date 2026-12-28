// 視覺語言（M7-01）：所有戰鬥特效共用的語法。純資料，不匯入任何遊戲模組，任何系統都可以引用。
//
// 四個通道各管一件事，不能混用：
//   邊框 FRAMES     誰的？      敵方 = 黑芯 + 訊號紅、朝內的尖齒；己方 = 象牙白晶紋環；環境機關 = 訊號紅虛線。
//   填色 ROLES      什麼屬性？  只用這裡的角色色；敵方的屬性色只能出現在邊框以內；沒有屬性用動能的灰白。
//   形狀 RESPONSES  我該怎麼做？形狀不同就代表應對方式不同，不能為了好看換形狀。
//   節奏 TIMING     還有多久？  預兆 → 臨界 → 生效 → 殘留，填滿 = 生效；失去邊框 = 已經安全。
// 任何特效轉成灰階後，仍要能靠邊框、形狀與節奏分辨敵我與應對方式。
//
// 規則：
//   - 這是唯一的戰鬥色來源。要用顏色時呼叫 roleColor()／roleHex()，不要抄色碼：色盲模式會改寫 ROLE_PALETTE（palettes.ts）。
//     在 GPU 上快取顏色的特效以 ROLE_PALETTE.version 判斷要不要重新上傳。
//   - 稀有度六色（loot/tables/rarity.ts）是另一個系統，只用在掉落物、物品卡與介面；兩邊不得互用。
//   - 新顏色先加進這裡（validate.ts 檢查色差），再使用。
//   - 目前各系統的顏色對應到哪個角色、哪些還沒轉換，見 bindings.ts。

// ── 角色（填色）──────────────────────────────────────────

/** void（奇點）沒有自己的顏色：黑芯加 aegis 的吸積環。 */
export const COMBAT_ROLE_IDS = ['threat', 'weak', 'aegis', 'interact', 'thermal', 'arc', 'corrosive', 'cryo', 'kinetic', 'void', 'shield', 'armor'] as const;
export type CombatRole = (typeof COMBAT_ROLE_IDS)[number];

/** 有自己顏色的角色（色差檢查的對象）。 */
export type ColorRole = Exclude<CombatRole, 'void'>;
export const COLOR_ROLE_IDS: readonly ColorRole[] = COMBAT_ROLE_IDS.filter((r): r is ColorRole => r !== 'void');

/** 屬性角色：可以當作攻擊或技能的填色。 */
export const ELEMENT_ROLE_IDS = ['thermal', 'arc', 'corrosive', 'cryo', 'kinetic', 'void'] as const satisfies readonly CombatRole[];
export type ElementRole = (typeof ELEMENT_ROLE_IDS)[number];

/** 形狀母題：粒子、圖示與填充紋樣的基本形。每個角色一種，色盲與灰階時靠它分辨。 */
export type MotifId = 'teeth' | 'diamond' | 'glyphRing' | 'shardRings' | 'flame' | 'bolt' | 'droplet' | 'crystal' | 'fragment' | 'accretion' | 'hexCell' | 'plate';

/** 運動方式：特效怎麼動。 */
export type MotionId = 'tighten' | 'breathe' | 'unfold' | 'slowSpin' | 'rise' | 'jump' | 'drip' | 'snapFreeze' | 'scatter' | 'spiralIn' | 'ripple' | 'peel';

/** 殘留：結束後留下什麼（null = 沒有）。 */
export type ResidueId = 'scorch' | 'paleDust' | 'embers' | 'microArcs' | 'etchedStain' | 'frost' | 'bulletDust' | 'dustRing' | 'glassShards' | 'metalFlakes';

export interface RoleDef {
  readonly id: CombatRole;
  /** 顯示名稱（繁體中文；展示台、識別教學）。 */
  readonly name: string;
  /** 基本色（sRGB hex）。執行期請用 roleColor()，色盲模式會替換。 */
  readonly color: string;
  /** 中心的顏色（黑芯；省略 = 沒有）。 */
  readonly core?: string;
  readonly motif: MotifId;
  readonly motifText: string;
  readonly motion: MotionId;
  /** 呼吸頻率（Hz，只有 breathe）。 */
  readonly motionHz?: number;
  readonly residue: ResidueId | null;
}

/** 黑芯：敵方邊框與奇點的中心。 */
export const CORE_BLACK = '#07080b';
/** 己方能量的象牙白，奇點的吸積環也用它。 */
const IVORY = '#fff3d0';

export const ROLES: Readonly<Record<CombatRole, RoleDef>> = {
  threat: { id: 'threat', name: '敵方危險', color: '#ff2438', core: CORE_BLACK, motif: 'teeth', motifText: '尖齒、三角', motion: 'tighten', residue: 'scorch' },
  weak: { id: 'weak', name: '弱點', color: '#ffc24a', motif: 'diamond', motifText: '菱形', motion: 'breathe', motionHz: 1, residue: null },
  aegis: { id: 'aegis', name: '己方能量', color: IVORY, motif: 'glyphRing', motifText: '晶紋環、同心圓', motion: 'unfold', residue: 'paleDust' },
  interact: { id: 'interact', name: '互動、抓鉤', color: '#2fe0b8', motif: 'shardRings', motifText: '碎晶、雙環', motion: 'slowSpin', residue: null },
  thermal: { id: 'thermal', name: '熱能', color: '#ff7a1a', motif: 'flame', motifText: '火舌、往上的尖葉', motion: 'rise', residue: 'embers' },
  arc: { id: 'arc', name: '電弧', color: '#9a6cff', motif: 'bolt', motifText: '折線、分岔', motion: 'jump', residue: 'microArcs' },
  corrosive: { id: 'corrosive', name: '腐蝕', color: '#9be21e', motif: 'droplet', motifText: '液滴、孔洞', motion: 'drip', residue: 'etchedStain' },
  cryo: { id: 'cryo', name: '冷凍', color: '#9fe9ff', motif: 'crystal', motifText: '直角晶柱', motion: 'snapFreeze', residue: 'frost' },
  kinetic: { id: 'kinetic', name: '動能', color: '#b8b2a6', motif: 'fragment', motifText: '碎片、直線', motion: 'scatter', residue: 'bulletDust' },
  void: { id: 'void', name: '重力', color: IVORY, core: CORE_BLACK, motif: 'accretion', motifText: '黑芯、向內的弧線', motion: 'spiralIn', residue: 'dustRing' },
  shield: { id: 'shield', name: '護盾層', color: '#2f7dff', motif: 'hexCell', motifText: '六角格', motion: 'ripple', residue: 'glassShards' },
  armor: { id: 'armor', name: '裝甲層', color: '#8f7440', motif: 'plate', motifText: '重疊的甲片', motion: 'peel', residue: 'metalFlakes' },
};

/**
 * 目前生效的角色色（可變）。預設等於 ROLES；色盲模式由 AccessibilityVisuals 暫時改寫、關閉時還原，每次改寫後 version + 1。
 * void 不在這裡：它永遠跟著 aegis。
 */
export const ROLE_PALETTE: { readonly colors: Record<ColorRole, string>; version: number } = {
  colors: Object.fromEntries(COLOR_ROLE_IDS.map((r) => [r, ROLES[r].color])) as Record<ColorRole, string>,
  version: 0,
};

/** 角色目前的顏色（'#rrggbb'；CSS 與 THREE.Color 都能用）。 */
export function roleColor(role: CombatRole): string {
  return ROLE_PALETTE.colors[role === 'void' ? 'aegis' : role];
}

/** 角色目前的顏色（0xrrggbb；給 InstancedAttributes、EnemyDef 等用數字的地方）。 */
export function roleHex(role: CombatRole): number {
  return Number.parseInt(roleColor(role).slice(1), 16);
}

/** 文字用的顏色：太暗的角色色（青銅、護盾藍、電弧紫）往白色提亮到看得清楚（相對亮度 ≥ min），色相不變。 */
export function inkColor(color: string, min = 0.34): string {
  const c = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16) / 255);
  const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (k: number): number => c.reduce((s, v, i) => s + lin(v + (1 - v) * k) * [0.2126, 0.7152, 0.0722][i]!, 0);
  let k = 0;
  while (k < 1 && lum(k) < min) k += 0.02;
  return `#${c.map((v) => Math.round((v + (1 - v) * Math.min(1, k)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

// ── 邊框（誰的）──────────────────────────────────────────

export type Owner = 'enemy' | 'player' | 'environment' | 'neutral';

export interface FrameDef {
  readonly owner: Owner;
  readonly name: string;
  /** 外緣的角色色（null = 沒有邊框：不危險也不屬於玩家的東西，例如輸送帶、結冰地面）。 */
  readonly color: ColorRole | null;
  /** 外緣以內的深色底（null = 沒有）。 */
  readonly core: string | null;
  /** 邊緣形狀：inwardTeeth 朝內的尖齒、glyphRing 圓滑的晶紋環、plain 平滑。 */
  readonly edge: 'inwardTeeth' | 'glyphRing' | 'plain';
  /** 斷續（不針對任何人的環境危險）。 */
  readonly dashed: boolean;
}

export const FRAMES: Readonly<Record<Owner, FrameDef>> = {
  enemy: { owner: 'enemy', name: '敵方', color: 'threat', core: CORE_BLACK, edge: 'inwardTeeth', dashed: false },
  player: { owner: 'player', name: '己方', color: 'aegis', core: null, edge: 'glyphRing', dashed: false },
  environment: { owner: 'environment', name: '環境機關', color: 'threat', core: CORE_BLACK, edge: 'inwardTeeth', dashed: true },
  neutral: { owner: 'neutral', name: '中性', color: null, core: null, edge: 'plain', dashed: false },
};

/** 地面標記與邊框在畫面上的最小線寬（px）。 */
export const FRAME_MIN_PIXELS = 3;

// ── 應對形狀（我該怎麼做）────────────────────────────────

export const RESPONSE_IDS = ['leave', 'jump', 'air', 'gap', 'cover', 'lane', 'sight', 'hold', 'focus'] as const;
export type ResponseId = (typeof RESPONSE_IDS)[number];

export type ResponseShape = 'circleOutwardArrows' | 'lowWaveWall' | 'groundGridSpikes' | 'filledWithSafeDashes' | 'radialRaysWithShadow' | 'arrowLane' | 'trackingLine' | 'mirrorHexShell' | 'linkArrow';

export interface ResponseDef {
  readonly id: ResponseId;
  /** 兩三個字的指示（識別教學、第一次遇到時的提示）。 */
  readonly name: string;
  /** 玩家該做的事。 */
  readonly action: string;
  readonly shape: ResponseShape;
  readonly shapeText: string;
  /** 畫在哪裡：地面標記、空間中的東西、或兩者的連線。 */
  readonly space: 'ground' | 'volume' | 'line';
  /** 是否另外標出安全區（己方象牙白虛線）。 */
  readonly marksSafeArea: boolean;
  /** 立體部分的高度（m）；'gameplay' = 用攻擊的判定高度。 */
  readonly height?: number | 'gameplay';
}

export const RESPONSES: Readonly<Record<ResponseId, ResponseDef>> = {
  leave: { id: 'leave', name: '離開', action: '走出範圍', shape: 'circleOutwardArrows', shapeText: '圓形，外緣一圈朝外的箭齒', space: 'ground', marksSafeArea: false },
  jump: { id: 'jump', name: '跳過', action: '起跳', shape: 'lowWaveWall', shapeText: '低矮的波牆，上緣亮線標出要跳過的高度，牆面有朝上的箭紋', space: 'volume', marksSafeArea: false, height: 'gameplay' },
  air: { id: 'air', name: '離地', action: '跳、跑牆或抓鉤', shape: 'groundGridSpikes', shapeText: '貼地的網格加朝上的短刺', space: 'ground', marksSafeArea: false, height: 0.4 },
  gap: { id: 'gap', name: '站空隙', action: '換到安全的地方', shape: 'filledWithSafeDashes', shapeText: '危險處填滿，安全處用象牙白虛線框出', space: 'ground', marksSafeArea: true },
  cover: { id: 'cover', name: '躲掩體', action: '站到柱子後', shape: 'radialRaysWithShadow', shapeText: '從來源放射的光線，被柱子擋住的扇形是乾淨的', space: 'volume', marksSafeArea: true },
  lane: { id: 'lane', name: '讓開直線', action: '往側面移動', shape: 'arrowLane', shapeText: '長條箭道，箭頭指向攻擊方向', space: 'ground', marksSafeArea: false },
  sight: { id: 'sight', name: '斷視線', action: '找遮蔽物', shape: 'trackingLine', shapeText: '一條細線連到玩家，鎖定時變粗', space: 'line', marksSafeArea: false },
  hold: { id: 'hold', name: '停火', action: '停止射擊', shape: 'mirrorHexShell', shapeText: '鏡面六角殼，中間有橫杠', space: 'volume', marksSafeArea: false },
  focus: { id: 'focus', name: '優先處理', action: '先打這個', shape: 'linkArrow', shapeText: '從施放者連到受益者的線，箭頭指向受益者', space: 'line', marksSafeArea: false },
};

// ── 時間語法（還有多久）──────────────────────────────────

export const PHASE_IDS = ['omen', 'critical', 'burst', 'linger'] as const;
/** omen 預兆、critical 臨界（預兆的最後一段）、burst 生效、linger 殘留。 */
export type PhaseId = (typeof PHASE_IDS)[number];
export const PHASE_NAMES: Readonly<Record<PhaseId, string>> = { omen: '預兆', critical: '臨界', burst: '生效', linger: '殘留' };

export const TIMING = {
  /** 外框在這個時間內完整出現（s）：先讓玩家知道範圍，再由中心往外填滿。 */
  frameIn: 0.1,
  /** 臨界：預兆的最後這個比例，亮度跳一階（不閃爍）、聲音升高半音；減少閃光時改成邊框加粗。 */
  criticalFraction: 0.2,
  criticalBrightness: 1.6,
  criticalSemitones: 1,
  criticalFrameScale: 1.8,
  /** 生效：最亮的瞬間最長幾秒；之後 burstHalf 秒內降到一半。 */
  burstPeak: 0.12,
  burstHalf: 0.3,
} as const;

/** 一次攻擊或技能在某個時刻的外觀（threatEnvelope 的輸出；同一個物件可以重複使用）。 */
export interface TimeState {
  phase: PhaseId;
  /** 邊框的不透明度（0–1）；殘留時立刻為 0 = 已經安全。 */
  frame: number;
  /** 邊框寬度倍率（減少閃光時的臨界 > 1）。 */
  frameScale: number;
  /** 由中心往外的填滿比例（0–1）；1 = 生效。 */
  fill: number;
  /** 亮度倍率（1 = 平常）。 */
  brightness: number;
}

export function createTimeState(): TimeState {
  return { phase: 'omen', frame: 0, frameScale: 1, fill: 0, brightness: 1 };
}

/**
 * 時間語法的唯一實作：elapsed = 預警開始後的秒數、warn = 預警時間、active = 持續傷害的時間（瞬間攻擊為 0）。
 * 寫進 out 並回傳（不配置記憶體）。
 */
export function threatEnvelope(elapsed: number, warn: number, active: number, reduceFlash: boolean, out: TimeState): TimeState {
  const t = Math.max(0, elapsed);
  const w = Math.max(1e-3, warn);
  out.frameScale = 1;
  if (t < w) {
    const p = t / w;
    const critical = p >= 1 - TIMING.criticalFraction;
    out.phase = critical ? 'critical' : 'omen';
    out.frame = Math.min(1, t / Math.min(TIMING.frameIn, w));
    out.fill = p;
    out.brightness = critical && !reduceFlash ? TIMING.criticalBrightness : 1;
    if (critical && reduceFlash) out.frameScale = TIMING.criticalFrameScale;
    return out;
  }
  const since = t - w;
  const hold = Math.max(TIMING.burstPeak, active);
  out.fill = 1;
  if (since <= hold) {
    out.phase = 'burst';
    out.frame = 1;
    // 持續型攻擊：最亮的瞬間之後，在作用期間維持平常的亮度。
    out.brightness = reduceFlash ? 1 : since <= TIMING.burstPeak ? 2 : Math.max(1, 2 * 0.5 ** ((since - TIMING.burstPeak) / TIMING.burstHalf));
    return out;
  }
  out.phase = 'linger';
  out.frame = 0;
  out.brightness = 0.5 ** ((since - hold) / TIMING.burstHalf);
  return out;
}

// ── 物質（受光、不發光）──────────────────────────────────
// 煙、塵、石塊、金屬、冰沒有「屬性」：它們是場景的東西，靠光照看見，不泛光，也不帶任何戰鬥資訊，所以不算角色色、
// 不列入色差檢查、色盲模式也不替換。要表達屬性時，用角色色的光照在它上面，不要替物質染色（M7-06）。

export const MATTER_IDS = ['soot', 'smoke', 'dust', 'steam', 'stone', 'metal', 'ice', 'glass', 'pollen'] as const;
export type MatterId = (typeof MATTER_IDS)[number];

/** 物質的反照率（sRGB）。 */
export const MATTER: Readonly<Record<MatterId, string>> = {
  soot: '#2b2724',
  smoke: '#8b857d',
  dust: '#b7aea0',
  steam: '#dfe9ee',
  stone: '#b3a78f',
  metal: '#8b8f96',
  ice: '#bfe3ee',
  glass: '#a9bfd6',
  pollen: '#dcc78a',
};

// ── 優先級與亮度階 ───────────────────────────────────────

export const PRIORITY_IDS = ['P0', 'P1', 'P2', 'P3'] as const;
export type PriorityId = (typeof PRIORITY_IDS)[number];

export interface PriorityDef {
  readonly id: PriorityId;
  readonly name: string;
  /** 亮度（Bloom 閾值的倍數）；P3 < 1 = 不泛光。 */
  readonly glow: number;
  /** 維持這個亮度的最長時間（s；null = 不限）。 */
  readonly glowMaxTime: number | null;
  /** 繪製順序的基準（renderOrder；大的畫在上面）。現有的敵方預警是 7。 */
  readonly renderOrder: number;
  /** 特效預算不足時可不可以刪減；數字小的先刪（null = 永遠不刪）。 */
  readonly cutOrder: number | null;
}

export const PRIORITIES: Readonly<Record<PriorityId, PriorityDef>> = {
  P0: { id: 'P0', name: '敵方危險', glow: 3, glowMaxTime: null, renderOrder: 30, cutOrder: null },
  P1: { id: 'P1', name: '弱點、互動、目標、掉落物', glow: 2, glowMaxTime: null, renderOrder: 20, cutOrder: null },
  P2: { id: 'P2', name: '自己的技能、命中、擊殺', glow: 4, glowMaxTime: 0.12, renderOrder: 10, cutOrder: 2 },
  P3: { id: 'P3', name: '環境氣氛', glow: 0.7, glowMaxTime: null, renderOrder: 0, cutOrder: 1 },
};

/** 準星保護：P2 在準星周圍這個角度內，超過這段時間後不透明度壓到上限。 */
export const RETICLE_GUARD = { radiusDeg: 6, afterSeconds: 0.25, maxAlpha: 0.35 } as const;
/** P1 最多被 P2、P3 完全蓋住這麼久（s）。 */
export const P1_MAX_COVER_SECONDS = 0.3;
/** 戰鬥中 P3 的數量倍率。 */
export const P3_COMBAT_SCALE = 0.5;

// ── 色差規則（validate.ts）────────────────────────────────

/** OKLab 距離 × 100：同一組內的最小色差；低於 cvdConfusable 的配對必須靠形狀或邊框分辨。 */
export const COLOR_RULES = { minDistance: 12, cvdConfusable: 10 } as const;
