// 晴空市區的遠景地標（M7-05 臨時版）：正北的持環者巨像，前面一段半倒的列柱大道。
// 給 M7-08 接手的約定：
//   - 地標、太陽、巨星是「一組」：巨像在正北、巨星在它背後偏東、太陽從東南照亮它的正面（LookProfile 的 sunAzimuth、planetAzimuth）。
//     三者都固定在世界方位，不跟著房間旋轉，所以任務中途不會換光線，從任何一間房抬頭看到的構圖都一樣。
//     M7-08 要讓地標指向 Boss 房時，三個方位角一起加同一個角度即可（landmarkPlace 換算位置、色調檔的方位角加上偏移）。
//   - 地標放在關卡資料的 decor（far: true）：不投影、不進遠距陰影與環境光遮蔽、不進任務雜湊。
//   - 高度的算式：站在離北牆 D1 的地方、牆高 H，看得到離眼睛 D2 的巨像在 H × D2 / D1 以上的部分（眼高忽略）。
import type { DecorItem, Vec3Tuple } from '@/world/LevelData';
import { PLAZA_LANDMARK } from '@/world/rooms/skyCity/plazaConfig';

export interface LandmarkArea {
  min: [number, number];
  max: [number, number];
  /** 主角房間（天穹廣場）中心的地面；有的話地標對準它，沒有就對準地圖北緣往南 28 m（單獨預覽廣場時剛好是廣場中心）。 */
  focus?: Vec3Tuple;
}

export interface LandmarkPlace {
  x: number;
  y: number;
  z: number;
  /** 整組的放大倍率（離主角房間越遠越大，視角大小不變）。 */
  scale: number;
  /** 視線走廊的半寬（以 x 為中心）。 */
  clear: number;
}

export function landmarkPlace(area: LandmarkArea, cfg = PLAZA_LANDMARK): LandmarkPlace | null {
  if (!cfg.enabled) return null;
  const [fx, fy, fz] = area.focus ?? [(area.min[0] + area.max[0]) / 2, 0, area.min[1] + 28];
  const away = Math.max(cfg.distance, fz - area.min[1] + cfg.edge);
  const scale = away / cfg.distance;
  return { x: fx + cfg.offset * scale, y: fy + cfg.base * scale, z: fz - away, scale, clear: cfg.clear * scale };
}

export function landmarkDecor(area: LandmarkArea, cfg = PLAZA_LANDMARK): DecorItem[] {
  const at = landmarkPlace(area, cfg);
  if (!at) return [];
  const out: DecorItem[] = [
    { kind: 'colossus', params: { pose: 'ringbearer', size: cfg.size, detail: cfg.detail, human: false }, pos: [at.x, at.y, at.z], scale: at.scale, seed: 7, theme: 'skyCity', far: true },
  ];
  // 列柱大道：兩排 60–80 m 的巨柱往巨像延伸，越近越矮、有的斷了一半。
  for (let i = 0; i < cfg.columns; i++) {
    for (const s of [-1, 1]) {
      const near = i / Math.max(1, cfg.columns - 1);
      const whole = (i * 2 + (s > 0 ? 1 : 0)) % 3 !== 0;
      out.push({
        kind: 'column',
        params: { type: 'fluted', state: whole ? 'whole' : 'broken', height: 36, dia: 4.4, breakAt: 0.7, patched: false },
        pos: [at.x + s * (38 + 10 * (1 - near)) * at.scale, at.y - 24 * at.scale, at.z + (18 + near * 44) * at.scale],
        scale: (2.3 - near * 0.35) * at.scale,
        seed: 11 + i * 2 + (s > 0 ? 1 : 0),
        theme: 'skyCity',
        far: true,
      });
    }
  }
  return out;
}
