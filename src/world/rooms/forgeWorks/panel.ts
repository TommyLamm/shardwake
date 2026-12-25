// 調參面板「熔爐工區」（M5-04b）：遠景、環境音、料斗車、模組設定、霧與天空。機關在 hazards/forgeSetup.ts，敵人變體比例沿用「冷卻核心/敵人變體」。
import type { DebugPanel } from '@/debug/DebugPanel';
import { invalidateRoomLibrary } from '@/missions/generator/library';
import { HEAT_CONFIG, HEAT_LOOKS } from '@/world/HeatVolume';
import { FORGE_LOOK } from '@/world/looks/forgeLook';
import { FORGE_AMBIENCE, FORGE_TRAINS } from '@/world/rooms/forgeWorks/ambience';
import { FORGE_BACKDROP } from '@/world/rooms/forgeWorks/backdrop';
import { FORGE_PARAMS, FORGE_ROOM_IDS } from '@/world/rooms/forgeWorks/params';

export function bindForgePanel(panel: DebugPanel, o: { onBiomeChange: () => void; onLookChange: () => void }): void {
  panel.bindConfig('熔爐工區/高架軌道（重新載入關卡後生效）', FORGE_BACKDROP, {
    enabled: { label: '啟用' },
    tracks: { label: '高架軌道數量', min: 0, max: 4, step: 1 },
    carSpeed: { label: '料斗車速度 m/s', min: 1, max: 60, step: 1 },
    carCount: { label: '料斗車節數', min: 1, max: 12, step: 1 },
  }, { expanded: false });
  panel.bindConfig('熔爐工區/環境音', FORGE_AMBIENCE, {
    windGain: { label: '爐火低吼音量', min: 0, max: 1, step: 0.01 },
    trainRange: { label: '料斗車聲距離 m', min: 20, max: 500, step: 10 },
    trainGainDb: { label: '料斗車聲 dB', min: -30, max: 6, step: 1 },
    chimeMin: { label: '鍛打間隔（最短）s', min: 1, max: 60, step: 1 },
    chimeMax: { label: '鍛打間隔（最長）s', min: 1, max: 120, step: 1 },
    chimeGainDb: { label: '鍛打 dB', min: -30, max: 6, step: 1 },
    announceMin: { label: '警鈴間隔（最短）s', min: 1, max: 120, step: 1 },
    announceMax: { label: '警鈴間隔（最長）s', min: 1, max: 180, step: 1 },
    announceGainDb: { label: '警鈴 dB', min: -30, max: 6, step: 1 },
  }, { onChange: o.onBiomeChange });
  panel.bindConfig('熔爐工區/料斗車', FORGE_TRAINS, {
    carLength: { label: '車長 m', min: 2, max: 20, step: 0.5 },
    carGap: { label: '間距 m', min: 0, max: 10, step: 0.1 },
    headway: { label: '下一班空檔 s', min: 0, max: 60, step: 1 },
  }, { onChange: o.onBiomeChange });
  // 熱光（M7-11）：強度與閃動立即生效；顏色與照得到多遠在載入關卡時算，重新載入後生效。
  panel.bindConfig('熔爐工區/熱光', HEAT_CONFIG, {
    strength: { label: '強度（0 = 關）', min: 0, max: 2, step: 0.05 },
    flicker: { label: '忽明忽暗的幅度', min: 0, max: 0.3, step: 0.01 },
    flickerRate: { label: '閃動 Hz', min: 0.05, max: 2, step: 0.05 },
  }, { expanded: false });
  for (const [id, h] of Object.entries(HEAT_LOOKS)) {
    const name = id === 'forgeWorks' ? '熔爐工區' : '冷卻核心（冰的內光）';
    panel.bindConfig(`熔爐工區/熱光・${name}（重新載入關卡後生效）`, h, { color: { label: '顏色', params: { view: 'color' } }, intensity: { label: '照度', min: 0, max: 10, step: 0.05 } }, { expanded: false });
  }
  for (const id of FORGE_ROOM_IDS) {
    panel.bindConfig('熔爐工區/模組設定（遭遇戰預算）', FORGE_PARAMS[id], { encounterBudget: { label: FORGE_PARAMS[id].name, min: 0, max: 80, step: 1 } }, { onChange: () => invalidateRoomLibrary() });
  }
  panel.bindConfig('熔爐工區/霧與天空', FORGE_LOOK.sky, {
    fogColor: { label: '霧色', params: { view: 'color' } },
    fogDensity: { label: '霧濃度', min: 0, max: 0.02, step: 0.0001 },
    zenith: { label: '天頂', params: { view: 'color' } },
    horizon: { label: '地平線', params: { view: 'color' } },
  }, { onChange: o.onLookChange });
}
