// 單一模組的預覽關卡（M4-03）：模組 + （選擇性）封住連接點 + 下方的 killVolume + 生態區的遠景。
// 用途：調參面板「房間模組」與網址 #room=<id> 單獨載入一個模組遊玩；M4-04 的任務地圖會用同樣的方式組合多個模組。
import { DataLevel } from '@/world/Level';
import { ROOM_KIT_CONFIG, roomPreviewData, type RoomKitConfig, type RoomModule, type TrainLine } from '@/world/rooms/RoomFormat';
import { biomeOf } from '@/world/rooms/biomes';

export interface RoomLevelOptions {
  /** 封住所有連接點（預設依 ROOM_KIT_CONFIG.previewSeals）。 */
  seals?: boolean;
  /** 加上生態區的遠景（預設 true）。 */
  backdrop?: boolean;
  config?: RoomKitConfig;
}

/** 模組 → 預覽用的 LevelData（含遠景；模組本身的資料不變）。 */
export function roomLevelData(module: RoomModule, options: RoomLevelOptions = {}): RoomModule {
  const cfg = options.config ?? ROOM_KIT_CONFIG;
  const data = roomPreviewData(module, cfg, options.seals ?? cfg.previewSeals);
  const biome = biomeOf(module.biome);
  if (!biome || options.backdrop === false) return data;
  const hx = module.size[0] / 2;
  const hz = module.size[2] / 2;
  const bd = biome.backdrop({ min: [-hx, -hz], max: [hx, hz] });
  const trainLines: TrainLine[] = [...(data.trainLines ?? []), ...bd.trainLines];
  const decor = [...(data.decor ?? []), ...(bd.decor ?? [])];
  return { ...data, primitives: [...data.primitives, ...bd.primitives], labels: [...data.labels, ...bd.labels], trainLines, ...(decor.length > 0 ? { decor } : {}) };
}

export class RoomLevel extends DataLevel {
  readonly module: RoomModule;
  constructor(module: RoomModule, options: RoomLevelOptions = {}) {
    super(roomLevelData(module, options));
    this.module = module;
  }
}

/** 關卡資料上的列車路線（房間模組與 M4-04 的任務地圖）。 */
export function trainLinesOf(data: unknown): readonly TrainLine[] {
  const t = (data as { trainLines?: readonly TrainLine[] } | null)?.trainLines;
  return Array.isArray(t) ? t : [];
}
