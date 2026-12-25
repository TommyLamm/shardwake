// 穹頂花園的敵人變體（M5-04c）：沿用 M3-02 的蜂刺與獵犬（移動、導航、受擊範圍與動畫都不變），只改數值、攻擊與配色。
//   花粉蜂 Pollen Stinger：護盾較薄、機體較厚；掃射改成三發慢速花粉彈（側移就能閃），俯衝較慢、蓄力更久。
//   棘犬 Thorn Hound：撲擊範圍較大但預警更久（0.75 s），落地後的空檔也更長；離開範圍圈或跳起就能閃。
// 發光用紫色：和綠葉互補，植物前面也看得清楚；弱點維持暖橘色。威脅值與原型相同。
import type { AttackDef, EnemyDef } from '@/ai/EnemyDef';
import { HOUND } from '@/ai/enemies/hound';
import { STINGER } from '@/ai/enemies/stinger';
import { houndVisual } from '@/ai/warden/models/hound';
import { stingerVisual } from '@/ai/warden/models/stinger';

export const GARDEN_GLOW = 0xb884ff;
export const GARDEN_TRIM = 0x7a8468;

/** 以原型的攻擊為基礎改數值（id 必須存在）。 */
function tune(def: EnemyDef, id: string, over: Partial<AttackDef>): AttackDef {
  const a = def.attacks.find((x) => x.id === id);
  if (!a) throw new Error(`${def.id} 沒有攻擊 ${id}`);
  return { ...a, ...over, ...(a.telegraph ? { telegraph: { ...a.telegraph, color: GARDEN_GLOW, ...(over.telegraph ?? {}) } } : {}) };
}

export const POLLEN_STINGER: EnemyDef = {
  ...STINGER,
  id: 'pollenStinger',
  name: '花粉蜂',
  role: '飛行變體：慢速花粉彈、較慢的俯衝',
  defense: { ...STINGER.defense, shield: 10, hull: 58 },
  attacks: [
    tune(STINGER, 'strafe', { name: '花粉彈', damage: 5, burst: 3, burstInterval: 0.16, projectileSpeed: 22, projectileRadius: 0.18, projectileLifetime: 2.4, cooldown: 1.8 }),
    tune(STINGER, 'dive', { name: '採蜜俯衝', diveSpeed: 21, telegraph: { ...STINGER.attacks.find((a) => a.id === 'dive')!.telegraph!, duration: 0.65, color: GARDEN_GLOW } }),
  ],
  visual: { ...stingerVisual(true), boltColor: GARDEN_GLOW },
};

export const THORN_HOUND: EnemyDef = {
  ...HOUND,
  id: 'thornHound',
  name: '棘犬',
  role: '獵犬變體：撲擊範圍較大、預警較久',
  movement: { ...HOUND.movement, combatSpeed: 8 },
  attacks: [
    tune(HOUND, 'pounce', { name: '荊棘撲擊', damage: 24, radius: 2.5, cooldown: 3.6, recover: 1.2, telegraph: { ...HOUND.attacks.find((a) => a.id === 'pounce')!.telegraph!, duration: 0.75, color: GARDEN_GLOW } }),
    tune(HOUND, 'bite', {}),
  ],
  visual: { ...houndVisual('thorn'), boltColor: GARDEN_GLOW },
};

export const GARDEN_VARIANTS: readonly EnemyDef[] = [POLLEN_STINGER, THORN_HOUND];
