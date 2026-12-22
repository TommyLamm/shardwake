// 深潛（M5-03）：層的內容（純函式）與一次下潛的狀態（Delve）。任務本身完全沿用 MissionFlow，這裡只決定「下一層是什麼任務」與獎金池。
//
// 狀態：none → layer（某一層進行中）→ choice（完成一層，結算畫面選擇）→ layer（繼續下潛）或 none（撤離，發放獎金池）；
//   layer → over（失敗、放棄、離開：獎金池全部失去；背包裡的物品與已發放的經驗不受影響）。
// 重新整理：狀態只在記憶體（與 M4-05 的任務相同），獎金池失去；最深層數在完成該層時已經存檔。
import { Rng, hashSeed } from '@/core/Rng';
import { DELVE_MODIFIERS, DELVE_OBJECTIVES, ENDGAME_CONFIG, type DelveConfig } from '@/endgame/config';
import type { ModifierId, MissionSelection, ObjectiveKind } from '@/missions/flow/config';
import { BIOME_IDS } from '@/world/rooms/biomes';

/** 收斂曲線：第 1 層 = 1，嚴格遞增，極限 1 + gain。 */
export function layerCurve(layer: number, gain: number, half: number): number {
  const x = Math.max(0, (Number.isFinite(layer) ? layer : 1) - 1);
  return 1 + Math.max(0, gain) * (x / (x + Math.max(1, half)));
}

export interface DelveLayer {
  layer: number;
  seed: number;
  selection: MissionSelection;
  /** 敵人的血量與傷害倍率（乘在難度上；傷害含 Boss）。 */
  health: number;
  /** Boss 的血量倍率（增益較小，避免 Boss 戰拖長；所有生態區的 Boss 都適用）。 */
  bossHealth: number;
  damage: number;
  /** 經驗、晶幣、碎片的倍率。 */
  reward: number;
}

/** 第 layer 層的修飾詞：由下潛種子決定的順序，第 2 層起每層加入一個，滿了之後換掉最舊的。 */
export function delveModifiers(rootSeed: number, layer: number, cfg: Readonly<DelveConfig> = ENDGAME_CONFIG.delve): ModifierId[] {
  const rng = new Rng(hashSeed(`shardwake:delve:mods:${rootSeed >>> 0}`));
  const order = rng.shuffle([...DELVE_MODIFIERS]);
  const max = Math.max(0, Math.min(order.length, Math.floor(cfg.maxModifiers)));
  const added = Math.max(0, Math.floor(layer) - 1);
  const n = Math.min(max, added);
  return Array.from({ length: n }, (_, i) => order[(added - n + i) % order.length]!);
}

/** 這次下潛的生態區順序：由下潛種子洗牌，之後依序輪替（相鄰兩層一定不同區，每一輪各區各一次）。 */
export function delveBiomes(rootSeed: number, biomes: readonly string[] = BIOME_IDS): string[] {
  return new Rng(hashSeed(`shardwake:delve:biomes:${rootSeed >>> 0}`)).shuffle([...biomes]);
}

/** 第 layer 層的任務（純函式：同一個下潛種子、難度、層數 → 完全相同）。 */
export function delveLayer(rootSeed: number, difficulty: number, layer: number, cfg: Readonly<DelveConfig> = ENDGAME_CONFIG.delve): DelveLayer {
  const n = Math.max(1, Math.floor(Number.isFinite(layer) ? layer : 1));
  const rng = new Rng(hashSeed(`shardwake:delve:${rootSeed >>> 0}:${n}`));
  const seed = rng.nextUint32();
  const objective: ObjectiveKind = rng.pick([...DELVE_OBJECTIVES]) ?? 'exterminate';
  const biomes = delveBiomes(rootSeed);
  return {
    layer: n,
    seed,
    selection: { biome: biomes[(n - 1) % biomes.length]!, difficulty, objective, modifiers: delveModifiers(rootSeed, n, cfg) },
    health: layerCurve(n, cfg.healthGain, cfg.half),
    bossHealth: layerCurve(n, cfg.bossHealthGain, cfg.half),
    damage: layerCurve(n, cfg.damageGain, cfg.half),
    reward: layerCurve(n, cfg.rewardGain, cfg.half),
  };
}

/** 完成一層放進獎金池的碎片。 */
export function delveShards(itemLevel: number, layer: number, cfg: Readonly<DelveConfig> = ENDGAME_CONFIG.delve): number {
  return Math.round(Math.max(0, cfg.shardsPerLayer) * (1 + Math.max(0, cfg.shardsPerLevel) * (Math.max(1, itemLevel) - 1)) * layerCurve(layer, cfg.rewardGain, cfg.half));
}

export type DelveState = 'none' | 'layer' | 'choice' | 'over';

export interface DelveBank {
  credits: number;
  shards: number;
}

export class Delve {
  state: DelveState = 'none';
  rootSeed = 0;
  difficulty = 0;
  current: DelveLayer | null = null;
  readonly bank: DelveBank = { credits: 0, shards: 0 };
  /** 失敗時失去的獎金池（結算顯示）。 */
  readonly lost: DelveBank = { credits: 0, shards: 0 };
  /** 這次下潛完成的層數。 */
  cleared = 0;

  constructor(private readonly cfg: DelveConfig = ENDGAME_CONFIG.delve) {}

  /** 這個種子是不是目前進行中的那一層。 */
  isLayer(seed: number): boolean {
    return this.state === 'layer' && this.current !== null && this.current.seed === seed >>> 0;
  }

  start(rootSeed: number, difficulty: number): DelveLayer {
    this.rootSeed = rootSeed >>> 0;
    this.difficulty = difficulty;
    this.bank.credits = this.bank.shards = this.lost.credits = this.lost.shards = 0;
    this.cleared = 0;
    return this.enter(1);
  }

  private enter(layer: number): DelveLayer {
    this.current = delveLayer(this.rootSeed, this.difficulty, layer, this.cfg);
    this.state = 'layer';
    return this.current;
  }

  /** 完成目前這一層：獎勵進獎金池，等待選擇。不是進行中時不動作（不會重複計算）。 */
  completeLayer(credits: number, itemLevel: number): DelveBank | null {
    if (this.state !== 'layer' || !this.current) return null;
    const got = { credits: Math.max(0, Math.round(credits)), shards: delveShards(itemLevel, this.current.layer, this.cfg) };
    this.bank.credits += got.credits;
    this.bank.shards += got.shards;
    this.cleared = this.current.layer;
    this.state = 'choice';
    return got;
  }

  /** 下一層（只有在選擇時）。 */
  next(): DelveLayer | null {
    return this.state === 'choice' && this.current ? this.enter(this.current.layer + 1) : null;
  }

  /** 下一層沒有載入成功：退回剛完成的那一層的選擇（獎金池不變）。第 1 層沒有可退的。 */
  revert(): boolean {
    if (this.state !== 'layer' || this.cleared < 1) return false;
    this.enter(this.cleared);
    this.state = 'choice';
    return true;
  }

  /** 預覽下一層（介面顯示）。 */
  peekNext(): DelveLayer | null {
    return this.current ? delveLayer(this.rootSeed, this.difficulty, this.current.layer + 1, this.cfg) : null;
  }

  /** 撤離：取出獎金池（只有一次）。 */
  extract(): DelveBank | null {
    if (this.state !== 'choice') return null;
    const out = { ...this.bank };
    this.bank.credits = this.bank.shards = 0;
    this.state = 'none';
    this.current = null;
    return out;
  }

  /** 失敗、放棄、離開：失去獎金池。 */
  fail(): boolean {
    if (this.state !== 'layer') return false;
    this.lost.credits = this.bank.credits;
    this.lost.shards = this.bank.shards;
    this.bank.credits = this.bank.shards = 0;
    this.state = 'over';
    return true;
  }

  clear(): void {
    this.state = 'none';
    this.current = null;
    this.bank.credits = this.bank.shards = 0;
  }
}
