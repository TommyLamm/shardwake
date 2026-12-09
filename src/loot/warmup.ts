// 槍模預熱清單（M2-01）：9 種原型範本 + 每家廠商一把生成的武器（傳說稀有度：細節部件最多；PULSE 帶散熱鰭片）。
// main.ts 把它們隱藏地放進 viewmodel 場景後由著色器預熱一併編譯，第一次撿到新原型或新廠商時不會編譯著色器。
import { MANUFACTURER_IDS } from '@/loot/tables/manufacturers';
import { generate, toWeaponDef } from '@/loot/WeaponGenerator';
import { ALL_ARCHETYPES } from '@/weapons/archetypes';
import type { WeaponModelDef } from '@/weapons/WeaponDef';

export function warmupWeaponModels(): WeaponModelDef[] {
  const out: WeaponModelDef[] = ALL_ARCHETYPES.map((d) => d.model);
  MANUFACTURER_IDS.forEach((manufacturer, i) => {
    out.push(toWeaponDef(generate({ level: 1, seed: 0x5eed + i, manufacturer, rarity: 'legendary' })).model);
  });
  return out;
}
