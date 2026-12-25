// 冷卻核心的敵人變體（M5-04a）：沿用 M3-02 的蟎雷與哨兵（移動、導航、受擊範圍與動畫都不變），只改數值、攻擊與配色。
//   霜雷 Frost Mite：跑得較慢、爆炸範圍較大但預警更久（0.8 s）；離開範圍圈或跳過 1.1 m 都能閃。
//   霜衛 Frost Sentinel：護盾較厚、機體較薄；五連發彈速較慢（側移就能閃），改丟會留得較久的冷凝罐（落點圈更早出現）。
// 弱點維持暖橘色（與全遊戲的弱點語言一致）；威脅值與原型相同。
import type { AttackDef, EnemyDef } from '@/ai/EnemyDef';
import { MITE } from '@/ai/enemies/mite';
import { SENTINEL } from '@/ai/enemies/sentinel';
import { miteVisual } from '@/ai/warden/models/mite';
import { sentinelVisual } from '@/ai/warden/models/sentinel';

export const FROST_GLOW = 0x7fdcff;
export const FROST_TRIM = 0x6f8797;

/** 以原型的攻擊為基礎改數值（id 必須存在）。 */
function tune(def: EnemyDef, id: string, over: Partial<AttackDef>): AttackDef {
  const a = def.attacks.find((x) => x.id === id);
  if (!a) throw new Error(`${def.id} 沒有攻擊 ${id}`);
  return { ...a, ...over };
}

const detonate = tune(MITE, 'detonate', {});
const grenade = tune(SENTINEL, 'grenade', {});

export const FROST_MITE: EnemyDef = {
  ...MITE,
  id: 'frostMite',
  name: '霜雷',
  role: '自爆變體：較慢、範圍較大、預警較久',
  movement: { ...MITE.movement, speed: 4.5, combatSpeed: 7.8 },
  attacks: [{ ...detonate, name: '霜爆', damage: 30, radius: 4, telegraph: { ...detonate.telegraph!, duration: 0.8, color: FROST_GLOW } }],
  visual: { ...miteVisual(true), boltColor: FROST_GLOW },
};

export const FROST_SENTINEL: EnemyDef = {
  ...SENTINEL,
  id: 'frostSentinel',
  name: '霜衛',
  role: '步兵變體：厚護盾、慢速五連發、冷凝罐',
  defense: { ...SENTINEL.defense, shield: 95, hull: 95 },
  attacks: [
    tune(SENTINEL, 'burst', { name: '冰晶五連發', damage: 4.4, burst: 5, burstInterval: 0.15, projectileSpeed: 25, projectileRadius: 0.2, cooldown: 1.9 }),
    { ...grenade, name: '冷凝罐', damage: 26, radius: 3.8, fuse: 0.6, cooldown: 8, telegraph: { ...grenade.telegraph!, color: FROST_GLOW } },
  ],
  visual: { ...sentinelVisual(true), boltColor: FROST_GLOW },
};

/** 所有生態區變體（不在 ENEMY_ROSTER；外觀登記、預熱與 enemyDefById 都找得到）。 */
export const ENEMY_VARIANTS: readonly EnemyDef[] = [FROST_MITE, FROST_SENTINEL];