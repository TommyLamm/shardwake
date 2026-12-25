// 熔爐工區的敵人變體（M5-04b）：沿用 M3-02 的獵犬與堡壘（移動方式、導航、受擊範圍與動畫都不變），只改數值、攻擊與配色。
//   爐犬 Slag Hound：追得較慢、裝甲較厚；跳撲距離較遠、落點範圍較大，但預警更久（0.8 s），離開範圍圈或跳過 0.9 m 都能閃。
//   爐堡 Slag Bulwark：裝甲較厚、機體較薄；火箭改成五發熔渣彈（落點圈更早出現、飛行較久），震地範圍較大但預警更久（1.25 s）。
// 弱點維持暖橘色（與全遊戲的弱點語言一致）；自己的發光用偏紅的深橘，和弱點分開。威脅值與原型相同。
import type { AttackDef, EnemyDef } from '@/ai/EnemyDef';
import { BULWARK } from '@/ai/enemies/bulwark';
import { HOUND } from '@/ai/enemies/hound';
import { bulwarkVisual } from '@/ai/warden/models/bulwark';
import { houndVisual } from '@/ai/warden/models/hound';

export const SLAG_GLOW = 0xff4a1c;
export const SLAG_TRIM = 0x8e857c;

/** 以原型的攻擊為基礎改數值（id 必須存在）；預警改用爐渣色。 */
function tune(def: EnemyDef, id: string, over: Partial<AttackDef>, warn?: number): AttackDef {
  const a = def.attacks.find((x) => x.id === id);
  if (!a) throw new Error(`${def.id} 沒有攻擊 ${id}`);
  const out: AttackDef = { ...a, ...over };
  if (a.telegraph) out.telegraph = { ...a.telegraph, color: SLAG_GLOW, duration: warn ?? a.telegraph.duration };
  return out;
}

export const SLAG_HOUND: EnemyDef = {
  ...HOUND,
  id: 'slagHound',
  name: '爐犬',
  role: '突擊變體：較慢、裝甲厚、遠距跳撲',
  defense: { ...HOUND.defense, armor: 85, hull: 115 },
  movement: { ...HOUND.movement, speed: 5, combatSpeed: 7.4 },
  attacks: [tune(HOUND, 'pounce', { name: '熔爪跳撲', damage: 28, rangeMax: 13, radius: 2.4, leapTime: 0.5, leapHeight: 1.7, cooldown: 3.6, recover: 1.1 }, 0.8), tune(HOUND, 'bite', { name: '灼咬' })],
  visual: { ...houndVisual('slag'), boltColor: SLAG_GLOW },
};

export const SLAG_BULWARK: EnemyDef = {
  ...BULWARK,
  id: 'slagBulwark',
  name: '爐堡',
  role: '重裝變體：熔渣齊射、大範圍震地',
  defense: { ...BULWARK.defense, armor: 460, hull: 340 },
  attacks: [
    tune(BULWARK, 'salvo', { name: '熔渣齊射', damage: 15, burst: 5, burstInterval: 0.3, radius: 2.8, lobTime: 1.5, scatter: 3, lead: 0.4, cooldown: 7 }),
    tune(BULWARK, 'cannon', { projectileSpeed: 23, burst: 2, burstInterval: 0.35, damage: 12 }),
    tune(BULWARK, 'quake', { name: '熔地震擊', radius: 7.2, damage: 40, cooldown: 6, recover: 1.3 }, 1.25),
  ],
  visual: { ...bulwarkVisual(true), boltColor: SLAG_GLOW, shieldColor: 0xffb27a },
};

/** 熔爐工區變體（不在 ENEMY_ROSTER；外觀登記、預熱與 enemyDefById 都找得到）。 */
export const FORGE_VARIANTS: readonly EnemyDef[] = [SLAG_HOUND, SLAG_BULWARK];
