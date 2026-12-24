// 任務地圖生成器（M4-04）：generateMission(seed, params) → 可載入的任務（版面、內容、LevelData；M4-05 使用）。
//
//   const mission = generateMission(0x1a2b3c4d);        // 相同種子 + 相同設定 = 完全相同的地圖與內容
//   levels.load(new MissionLevel(mission));             // 或 SceneFlow 的目的地 'mission:<種子>'
//
// 流程：模組庫（快取）→ 版面（路徑圖、擺放、回溯、支線、封牆）→ 驗證（重疊、連接、可達、長度）→ 內容填入 → 組成 LevelData。
// 驗證失敗不應該發生（擺放時已經檢查）；萬一發生就丟出錯誤，由場景切換回到出發的關卡。
import { ROOM_KIT_CONFIG, type RoomKitConfig } from '@/world/rooms/RoomFormat';
import { assembleMission, type MissionLevelData } from '@/missions/generator/assemble';
import { MISSION_GEN_CONFIG, cloneGenConfig, type MissionGenConfig } from '@/missions/generator/config';
import { fillContent, type MissionContent } from '@/missions/generator/content';
import { biomeLibrary, type RoomLibrary } from '@/missions/generator/library';
import { DEFAULT_BIOME, isBiome } from '@/world/rooms/biomes';
import { missionEpic, missionLook } from '@/world/looks/variants';
import { applyEnemyVariants } from '@/encounters/variants';
import { styleArena, styleHidden } from '@/missions/generator/biomeStyle';
import { layoutMission, MissionGenError, type MissionLayout } from '@/missions/generator/layout';
import { formatSeed, seedKey } from '@/missions/generator/seed';
import { reachability, validateLayout } from '@/missions/generator/validate';
import { missionArena, type MissionArena } from '@/world/levels/BossArena';

export * from '@/missions/generator/assemble';
export * from '@/missions/generator/config';
export * from '@/missions/generator/content';
export * from '@/missions/generator/layout';
export * from '@/missions/generator/library';
export * from '@/missions/generator/seed';
export * from '@/missions/generator/validate';

export interface MissionParams {
  /** 生態區（BIOMES 登記的 id；省略 = 晴空市區）。 */
  biome?: string;
  /** 難度階級（M3-03 的難度表，0 = 標準；M4-05 的任務終端傳入，遭遇戰開始時用）。 */
  difficulty?: number;
  /** 覆寫部分生成設定（測試與除錯用；省略 = 調參面板的 MISSION_GEN_CONFIG）。 */
  config?: Partial<MissionGenConfig>;
  /** 指定模組庫（測試用；省略 = 晴空市區）。 */
  library?: RoomLibrary;
  /** 房間模組規格（省略 = ROOM_KIT_CONFIG）。 */
  kit?: RoomKitConfig;
  /** 加上生態區遠景（預設 true）。 */
  backdrop?: boolean;
  /** M4-05：在 Boss 大門外接上競技場（預設 true；false = M4-04 的鐵捲門）。 */
  arena?: boolean;
}

export interface MissionTimings {
  library: number;
  layout: number;
  validate: number;
  content: number;
  assemble: number;
  total: number;
}

export interface Mission {
  seed: number;
  /** 顯示用的種子（1A2B-3C4D）。 */
  seedText: string;
  biome: string;
  difficulty: number;
  config: MissionGenConfig;
  layout: MissionLayout;
  content: MissionContent;
  data: MissionLevelData;
  /** Boss 大門的最短路徑（房間序號）。 */
  route: number[];
  /** M4-05：Boss 大門外的競技場（arena: false 時 null）。 */
  arena: MissionArena | null;
  ms: MissionTimings;
}

export const MISSION_LEVEL_PREFIX = 'mission-';

/** 關卡 id → 種子（不是任務關卡回傳 null）。 */
export function missionSeedOfLevel(id: string | null | undefined): number | null {
  if (!id || !id.startsWith(MISSION_LEVEL_PREFIX)) return null;
  const hex = id.slice(MISSION_LEVEL_PREFIX.length);
  return /^[0-9a-f]{8}$/.test(hex) ? Number.parseInt(hex, 16) >>> 0 : null;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function generateMission(seed: number, params: MissionParams = {}): Mission {
  const t0 = now();
  const s = seed >>> 0;
  const cfg = params.config ? { ...cloneGenConfig(MISSION_GEN_CONFIG), ...params.config } : cloneGenConfig(MISSION_GEN_CONFIG);
  const kit = params.kit ?? ROOM_KIT_CONFIG;
  const biome = params.biome ?? DEFAULT_BIOME;
  if (!isBiome(biome) && !params.library) throw new MissionGenError(`未知的生態區「${biome}」`);
  const lib = params.library ?? biomeLibrary(biome, cfg, kit);
  const t1 = now();
  const layout = layoutMission(s, lib, cfg);
  const t2 = now();
  const errors = validateLayout(layout, lib, cfg);
  if (errors.length > 0) throw new MissionGenError(`種子 ${formatSeed(s)} 的版面驗證失敗：${errors.slice(0, 4).join('；')}`);
  const route = reachability(layout, lib).path;
  const t3 = now();
  // 生態區的敵人變體與材質在內容填入之後才替換：亂數的消耗與晴空市區完全相同。
  const content = fillContent(layout, lib, cfg);
  for (const e of content.encounters) e.def = applyEnemyVariants(e.def, lib.biome);
  styleHidden(content.hidden, lib.biome);
  const t4 = now();
  const seedText = formatSeed(s);
  const arena = params.arena === false ? null : styleArena(missionArena(layout.bossDoor.world), lib.biome);
  const data = assembleMission(layout, content, lib, { id: `${MISSION_LEVEL_PREFIX}${seedKey(s)}`, name: `碎片區 ${seedText}`, kit, backdrop: params.backdrop, arena });
  const look = missionLook(lib.biome, s);
  if (look) data.look = look;
  // M7-08：史詩天候另外抽、另外存，data.look 維持原本抽到的天候。
  const epic = missionEpic(lib.biome, s);
  if (epic) data.epic = epic;
  const t5 = now();
  return {
    seed: s,
    seedText,
    biome: lib.biome,
    difficulty: params.difficulty ?? 0,
    config: cfg,
    layout,
    content,
    data,
    route,
    arena,
    ms: { library: t1 - t0, layout: t2 - t1, validate: t3 - t2, content: t4 - t3, assemble: t5 - t4, total: t5 - t0 },
  };
}
