// 任務紀錄與任務終端的選擇（M4-05；存檔參與者 'missions'）。
// - 種子序列：任務終端的「新種子」用 Rng（狀態存在存檔的 seedState），不用 Math.random 或時間；新存檔從固定的起點開始。
// - 計數：完成／失敗／放棄、累計任務經驗（M5-01 的等級讀取）、任務獎勵晶幣、最快完成時間；上次的結算摘要。
// - 任務進行中的狀態不寫進存檔（重新整理 = 回到錨點站，沒有完成獎勵；已拾取的物品早已在背包裡存檔）。
import { Rng, hashSeed } from '@/core/Rng';
import type { JsonObject } from '@/save/migrations';
import { emptyMissions, type SaveData, type SavedMissions } from '@/save/schema';
import type { SaveParticipant } from '@/save/SaveSystem';
import { DEFAULT_SELECTION, cloneSelection, isModifierId, isObjectiveKind, type MissionSelection } from '@/missions/flow/config';
import type { DebriefData } from '@/missions/flow/MissionFlow';
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';
import { BIOME_IDS, isBiome } from '@/world/rooms/biomes';
import { leastRepeated, VARIETY_CONFIG } from '@/missions/flow/variety';
import { formatSeed } from '@/missions/generator/seed';

/** 新存檔的種子序列起點。 */
export const MISSION_SEED_ORIGIN = hashSeed('shardwake:missions:v1');

export class MissionProgress {
  completed = 0;
  failed = 0;
  abandoned = 0;
  xp = 0;
  credits = 0;
  bestTime = 0;
  seed = 0;
  selection: MissionSelection = cloneSelection(DEFAULT_SELECTION);
  last: JsonObject | null = null;
  private seedState = MISSION_SEED_ORIGIN;
  private extra: JsonObject = {};
  private hasSeed = false;
  /** 每次改變遞增（存檔觸發）。 */
  version = 0;
  /**
   * M6-04：種子 → 地圖用到的房型（setup.ts 接上生成器；null = 不比較，種子照順序取）。
   * recent 是這次開啟遊戲以來最近幾場的房型，不寫進存檔。
   */
  roomsOf: ((biome: string, seed: number) => readonly string[]) | null = null;
  private recent: (readonly string[])[] = [];

  /** 目前的種子（第一次呼叫時從序列取一個）。 */
  currentSeed(): number {
    if (!this.hasSeed) this.nextSeed();
    return this.seed;
  }

  /** 從種子序列取下一個種子；有最近的紀錄時多取幾個，選重複最少的那張地圖。 */
  nextSeed(): number {
    const rng = new Rng(this.seedState);
    const rooms = this.roomsOf;
    if (rooms && this.recent.length > 0) {
      const list = Array.from({ length: VARIETY_CONFIG.candidates }, () => rng.nextUint32());
      this.seed = leastRepeated(list, (s) => rooms(this.selection.biome, s), this.recent);
    } else this.seed = rng.nextUint32();
    this.seedState = rng.getState();
    this.hasSeed = true;
    this.version++;
    return this.seed;
  }

  setSeed(seed: number): void {
    this.seed = seed >>> 0;
    this.hasSeed = true;
    this.version++;
  }

  setSelection(sel: Readonly<MissionSelection>): void {
    this.selection = sanitizeSelection(sel);
    this.version++;
  }

  /** 結算：計數、經驗與晶幣、最快時間、摘要。 */
  record(d: Readonly<DebriefData>, retrying = false): void {
    if (d.result === 'success') {
      this.completed++;
      this.xp += d.reward.xp;
      this.credits += d.reward.credits;
      if (this.bestTime <= 0 || d.stats.time < this.bestTime) this.bestTime = d.stats.time;
    } else if (d.result === 'failed') this.failed++;
    else this.abandoned++;
    this.last = {
      seed: d.seedText,
      objective: d.selection.objective,
      difficulty: d.selection.difficulty,
      modifiers: [...d.selection.modifiers],
      result: d.result,
      time: Math.round(d.stats.time * 10) / 10,
      kills: d.stats.kills,
      xp: d.reward.xp,
      credits: d.reward.credits,
    };
    // 任務終端換下一個種子（再挑戰同一張圖用結算畫面的「再挑戰」或輸入種子）。
    if (!retrying && this.hasSeed && d.seedText === formatSeed(this.seed)) {
      this.remember(d.selection.biome, this.seed);
      // M6-04：完成之後，預設的生態區換到下一區（玩家可以在終端點回來）；失敗或放棄時留在原地。
      if (d.result === 'success') this.selection.biome = nextBiome(d.selection.biome);
      this.nextSeed();
    }
    this.version++;
  }

  private remember(biome: string, seed: number): void {
    if (this.roomsOf) this.recent = [this.roomsOf(biome, seed), ...this.recent].slice(0, VARIETY_CONFIG.memory);
  }

  /** 這個種子用完了：任務終端換下一個（一般任務在 record 裡處理；深潛的種子不是任務地圖的種子）。 */
  finishSeed(seed: number): void {
    if (this.hasSeed && this.seed === seed >>> 0) this.nextSeed();
  }

  /** 深潛撤離發放的晶幣（M5-03；各層的 record 記 0）。 */
  addCredits(n: number): void {
    this.credits += Math.max(0, Math.round(n));
    this.version++;
  }

  snapshot(): SavedMissions {
    return {
      completed: this.completed,
      failed: this.failed,
      abandoned: this.abandoned,
      xp: this.xp,
      credits: this.credits,
      bestTime: this.bestTime,
      seed: this.hasSeed ? this.seed : 0,
      seedState: this.seedState,
      selection: { ...this.selection, modifiers: [...this.selection.modifiers] },
      last: this.last ? { ...this.last } : null,
      extra: { ...this.extra },
    };
  }

  restore(m: Readonly<SavedMissions> | null): void {
    const d = m ?? emptyMissions();
    this.completed = d.completed;
    this.failed = d.failed;
    this.abandoned = d.abandoned;
    this.xp = d.xp;
    this.credits = d.credits;
    this.bestTime = d.bestTime;
    this.seedState = m && d.seedState > 0 ? d.seedState >>> 0 : MISSION_SEED_ORIGIN;
    this.hasSeed = Boolean(m && (d.seed > 0 || d.seedState > 0));
    this.seed = this.hasSeed ? d.seed >>> 0 : 0;
    this.selection = d.selection
      ? sanitizeSelection({ biome: d.selection.biome, difficulty: d.selection.difficulty, objective: d.selection.objective as MissionSelection['objective'], modifiers: d.selection.modifiers as MissionSelection['modifiers'] })
      : cloneSelection(DEFAULT_SELECTION);
    this.last = d.last ? { ...d.last } : null;
    this.extra = { ...d.extra };
    this.version++;
  }

  /** 有沒有任何紀錄（沒有時不寫進存檔）。 */
  get empty(): boolean {
    return this.completed + this.failed + this.abandoned === 0 && !this.hasSeed && this.last === null && Object.keys(this.extra).length === 0;
  }
}

/** 輪替的下一個生態區（任務終端的順序）。 */
export function nextBiome(id: string): string {
  return BIOME_IDS[(BIOME_IDS.indexOf(id) + 1) % BIOME_IDS.length]!;
}

/** 不認得的值改用預設（較新版本的目標類型、修飾詞、超出範圍的難度）。 */
export function sanitizeSelection(sel: Readonly<{ biome: string; difficulty: number; objective: string; modifiers: readonly string[] }>): MissionSelection {
  const maxTier = ENEMY_DIFFICULTY.tiers.length - 1;
  return {
    biome: isBiome(sel.biome) ? sel.biome : DEFAULT_SELECTION.biome,
    difficulty: Number.isFinite(sel.difficulty) ? Math.max(0, Math.min(maxTier, Math.round(sel.difficulty))) : 0,
    objective: isObjectiveKind(sel.objective) ? sel.objective : DEFAULT_SELECTION.objective,
    modifiers: [...new Set(sel.modifiers.filter(isModifierId))],
  };
}

export function missionsParticipant(progress: MissionProgress): SaveParticipant {
  return {
    id: 'missions',
    write(data: SaveData): void {
      data.missions = progress.empty ? (data.missions ?? null) : progress.snapshot();
    },
    read(data: Readonly<SaveData>): void {
      progress.restore(data.missions ?? null);
    },
  };
}
