// 錨點站的存檔參與者（M4-02）：倉庫（stash）、軍需官的庫存與買回清單（vendor）。
// - 寫入：倉庫物品、商人的批次號／庫存／買回；vendor 裡不認得的欄位（較新版本寫的）原樣寫回。
// - 讀取：沒有這兩個欄位的舊存檔 → 空倉庫、商人未生成（進錨點站時依任務返回次數生成）。
// - 任務返回次數存在 stats.missionReturns（M4-05 的任務流程在回到錨點站時加 1，商人依此補貨）。
import type { Stash } from '@/hub/Stash';
import type { Vendor } from '@/hub/Vendor';
import type { JsonObject } from '@/save/migrations';
import type { SaveData } from '@/save/schema';
import type { SaveParticipant } from '@/save/SaveSystem';

export const MISSION_RETURNS_STAT = 'missionReturns';

/** 存檔裡的任務返回次數（商人刷新的種子）。 */
export function missionReturns(data: Readonly<SaveData>): number {
  const n = data.stats[MISSION_RETURNS_STAT];
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

export function hubParticipant(stash: Stash, vendor: Vendor): SaveParticipant {
  let vendorExtra: JsonObject = {};
  return {
    id: 'hub',
    write(data: SaveData): void {
      data.stash = [...stash.items];
      const s = vendor.snapshot();
      data.vendor =
        s.refresh < 0 && s.stock.length === 0 && s.buyback.length === 0
          ? null
          : { refresh: s.refresh, stock: s.stock, buyback: s.buyback.map((e) => ({ item: e.item, price: e.price })), extra: vendorExtra };
    },
    read(data: Readonly<SaveData>): void {
      stash.restore(data.stash ?? []);
      const v = data.vendor ?? null;
      vendorExtra = v ? { ...v.extra } : {};
      vendor.restore(v ? { refresh: v.refresh, stock: [...v.stock], buyback: v.buyback.map((e) => ({ ...e })) } : null);
    },
  };
}
