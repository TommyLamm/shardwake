// 單一模組的預覽關卡（M4-03）：模組 + （選擇性）封住連接點 + 下方的 killVolume + 生態區的遠景。
// 用途：調參面板「房間模組」與網址 #room=<id> 單獨載入一個模組遊玩；M4-04 的任務地圖會用同樣的方式組合多個模組。
import { DataLevel } from '@/world/Level';
import { ROOM_KIT_CONFIG, roomPreviewData, type RoomKitConfig, type RoomModule, type TrainLine } from '@/world/rooms/RoomFormat';
import { biomeOf } from '@/world/rooms/biomes';
import { mainDecor, roomVista } from '@/world/vista/levels';
import type { VistaSpec } from '@/world/vista/spec';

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
  const lines = biome.backdrop({ min: [-module.size[0] / 2, -module.size[2] / 2], max: [module.size[0] / 2, module.size[2] / 2] });
  const vista = roomVista(module, lines);
  return { ...data, trainLines: [...(data.trainLines ?? []), ...lines], vista, decor: [...(data.decor ?? []), ...mainDecor(vista)] };
}

export class RoomLevel extends DataLevel {
  readonly module: RoomModule;
  constructor(module: RoomModule, options: RoomLevelOptions = {}) {
    super(roomLevelData(module, options));
    this.module = module;
  }
}

/** 關卡資料上的列車路線（房間模組與 M4-04 的任務地圖）；遠景的路線改用避開神像之後的版本（VistaSpec.lines）。 */
export function trainLinesOf(data: unknown): readonly TrainLine[] {
  const d = data as { trainLines?: readonly TrainLine[]; vista?: VistaSpec | null } | null;
  if (!Array.isArray(d?.trainLines)) return [];
  const moved = new Map((d.vista?.lines ?? []).map((l) => [l.id, l]));
  return moved.size > 0 ? d.trainLines.map((l) => moved.get(l.id) ?? l) : d.trainLines;
}
