// 調參面板「冷卻核心」（M5-04a）：遠景、環境音、管道艙、模組設定、敵人變體比例、霧與天空。冰面與噴口在 hazards/setup.ts。
import type { DebugPanel } from '@/debug/DebugPanel';
import { VARIANT_CONFIG, VARIANT_PANEL } from '@/encounters/variants';
import { invalidateRoomLibrary } from '@/missions/generator/library';
import { COOLANT_LOOK } from '@/world/looks/coolantLook';
import { COOLANT_AMBIENCE, COOLANT_TRAINS } from '@/world/rooms/coolantCore/ambience';
import { COOLANT_BACKDROP } from '@/world/rooms/coolantCore/backdrop';
import { COOLANT_PARAMS, COOLANT_ROOM_IDS } from '@/world/rooms/coolantCore/params';

export function bindCoolantPanel(panel: DebugPanel, o: { onBiomeChange: () => void; onLookChange: () => void }): void {
  panel.bindConfig('冷卻核心/敵人變體（下次生成任務時生效）', VARIANT_CONFIG, VARIANT_PANEL, { expanded: false });
  panel.bindConfig('冷卻核心/遠景（重新載入關卡後生效）', COOLANT_BACKDROP, {
    enabled: { label: '啟用' },
    towers: { label: '冷卻塔數量', min: 0, max: 120, step: 1 },
    ringGap: { label: '最近距離 m', min: 10, max: 150, step: 1 },
    ringDepth: { label: '環帶深度 m', min: 50, max: 600, step: 10 },
    heightMin: { label: '塔高（最低）m', min: 5, max: 100, step: 1 },
    heightMax: { label: '塔高（最高）m', min: 30, max: 250, step: 5 },
    pipes: { label: '管線數量', min: 0, max: 4, step: 1 },
    podSpeed: { label: '液艙速度 m/s', min: 1, max: 60, step: 1 },
    podCount: { label: '液艙節數', min: 1, max: 12, step: 1 },
    signs: { label: '標示數量', min: 0, max: 6, step: 1 },
  });
  panel.bindConfig('冷卻核心/環境音', COOLANT_AMBIENCE, {
    windGain: { label: '機組低鳴音量', min: 0, max: 1, step: 0.01 },
    trainRange: { label: '液艙聲距離 m', min: 20, max: 500, step: 10 },
    trainGainDb: { label: '液艙聲 dB', min: -30, max: 6, step: 1 },
    chimeMin: { label: '冰裂間隔（最短）s', min: 1, max: 60, step: 1 },
    chimeMax: { label: '冰裂間隔（最長）s', min: 1, max: 120, step: 1 },
    chimeGainDb: { label: '冰裂 dB', min: -30, max: 6, step: 1 },
    announceMin: { label: '洩壓間隔（最短）s', min: 1, max: 120, step: 1 },
    announceMax: { label: '洩壓間隔（最長）s', min: 1, max: 180, step: 1 },
    announceGainDb: { label: '洩壓 dB', min: -30, max: 6, step: 1 },
  }, { onChange: o.onBiomeChange });
  panel.bindConfig('冷卻核心/管道艙', COOLANT_TRAINS, {
    carLength: { label: '艙長 m', min: 2, max: 20, step: 0.5 },
    carGap: { label: '間距 m', min: 0, max: 10, step: 0.1 },
    headway: { label: '下一班空檔 s', min: 0, max: 60, step: 1 },
  }, { onChange: o.onBiomeChange });
  for (const id of COOLANT_ROOM_IDS) {
    panel.bindConfig('冷卻核心/模組設定（遭遇戰預算）', COOLANT_PARAMS[id], { encounterBudget: { label: COOLANT_PARAMS[id].name, min: 0, max: 80, step: 1 } }, { onChange: () => invalidateRoomLibrary() });
  }
  panel.bindConfig('冷卻核心/霧與天空', COOLANT_LOOK.sky, {
    fogColor: { label: '霧色', params: { view: 'color' } },
    fogDensity: { label: '霧濃度', min: 0, max: 0.02, step: 0.0001 },
    zenith: { label: '天頂', params: { view: 'color' } },
    horizon: { label: '地平線', params: { view: 'color' } },
  }, { onChange: o.onLookChange });
}