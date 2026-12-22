// 調參面板「穹頂花園」（M5-04c）：遠景、環境音、接駁車、模組設定、霧與天空。藤蔓、孢子霧、移動平台在 hazards/gardenSetup.ts；
// 敵人變體比例與冷卻核心共用（「冷卻核心/敵人變體」）。
import type { DebugPanel } from '@/debug/DebugPanel';
import { invalidateRoomLibrary } from '@/missions/generator/library';
import { GARDEN_LOOK } from '@/world/looks/gardenLook';
import { GARDEN_AMBIENCE, GARDEN_TRAINS } from '@/world/rooms/domeGarden/ambience';
import { GARDEN_BACKDROP } from '@/world/rooms/domeGarden/backdrop';
import { GARDEN_PARAMS, GARDEN_ROOM_IDS } from '@/world/rooms/domeGarden/params';

export function bindGardenPanel(panel: DebugPanel, o: { onBiomeChange: () => void; onLookChange: () => void }): void {
  panel.bindConfig('穹頂花園/遠景（重新載入關卡後生效）', GARDEN_BACKDROP, {
    enabled: { label: '啟用' },
    domes: { label: '穹頂數量', min: 0, max: 60, step: 1 },
    ringGap: { label: '最近距離 m', min: 10, max: 150, step: 1 },
    ringDepth: { label: '環帶深度 m', min: 50, max: 600, step: 10 },
    radiusMin: { label: '半徑（最小）m', min: 5, max: 60, step: 1 },
    radiusMax: { label: '半徑（最大）m', min: 10, max: 100, step: 1 },
    grovesChance: { label: '有樹丘的比例', min: 0, max: 1, step: 0.05 },
    rails: { label: '接駁軌數量', min: 0, max: 4, step: 1 },
    tramSpeed: { label: '接駁車速度 m/s', min: 1, max: 60, step: 1 },
    tramCars: { label: '接駁車節數', min: 1, max: 12, step: 1 },
    signs: { label: '標示數量', min: 0, max: 5, step: 1 },
  }, { expanded: false });
  panel.bindConfig('穹頂花園/環境音', GARDEN_AMBIENCE, {
    windGain: { label: '林間風音量', min: 0, max: 1, step: 0.01 },
    trainRange: { label: '接駁車聲距離 m', min: 20, max: 500, step: 10 },
    trainGainDb: { label: '接駁車聲 dB', min: -30, max: 6, step: 1 },
    chimeMin: { label: '鳥鳴間隔（最短）s', min: 1, max: 60, step: 1 },
    chimeMax: { label: '鳥鳴間隔（最長）s', min: 1, max: 120, step: 1 },
    chimeGainDb: { label: '鳥鳴 dB', min: -30, max: 6, step: 1 },
    announceMin: { label: '灑水間隔（最短）s', min: 1, max: 120, step: 1 },
    announceMax: { label: '灑水間隔（最長）s', min: 1, max: 180, step: 1 },
    announceGainDb: { label: '灑水 dB', min: -30, max: 6, step: 1 },
  }, { onChange: o.onBiomeChange });
  panel.bindConfig('穹頂花園/接駁車', GARDEN_TRAINS, {
    carLength: { label: '車長 m', min: 2, max: 20, step: 0.5 },
    carGap: { label: '間距 m', min: 0, max: 10, step: 0.1 },
    headway: { label: '下一班空檔 s', min: 0, max: 60, step: 1 },
  }, { onChange: o.onBiomeChange });
  for (const id of GARDEN_ROOM_IDS) {
    panel.bindConfig('穹頂花園/模組設定（遭遇戰預算）', GARDEN_PARAMS[id], { encounterBudget: { label: GARDEN_PARAMS[id].name, min: 0, max: 80, step: 1 } }, { onChange: () => invalidateRoomLibrary() });
  }
  panel.bindConfig('穹頂花園/霧與天空', GARDEN_LOOK.sky, {
    fogColor: { label: '霧色', params: { view: 'color' } },
    fogDensity: { label: '霧濃度', min: 0, max: 0.02, step: 0.0001 },
    zenith: { label: '天頂', params: { view: 'color' } },
    horizon: { label: '地平線', params: { view: 'color' } },
  }, { onChange: o.onLookChange });
}
