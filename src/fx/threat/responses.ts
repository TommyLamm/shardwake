// 敵人攻擊 → 應對形狀與屬性（M7-19）。EnemyDef 的 telegraph.shape 有填時以它為準，沒有填時由攻擊種類推導。
// 只匯入型別：遊戲程式與對照表（fx/language/bindings.ts）都從這裡取。
import type { BossAttackKind } from '@/boss/BossDef';
import type { AttackDef, AttackKind } from '@/ai/EnemyDef';
import type { ElementRole, ResponseId } from '@/fx/language/VisualLanguage';

export const ENEMY_RESPONSE: Readonly<Record<AttackKind, ResponseId>> = {
  projectile: 'lane',
  slam: 'leave',
  leap: 'leave',
  lob: 'leave',
  dive: 'lane',
  ward: 'focus',
  deploy: 'focus',
};

/** 攻擊的應對形狀：雷射瞄準 = 斷視線；跳得過而且是重擊的震地 = 跳過；其餘依種類。 */
export function enemyResponse(a: Readonly<AttackDef>): ResponseId {
  if (a.telegraph?.shape) return a.telegraph.shape;
  if (a.telegraph?.kind === 'laser') return 'sight';
  if (a.kind === 'slam' && a.dropsShield) return 'jump';
  return ENEMY_RESPONSE[a.kind];
}

/** 變體的屬性；沒列出的都是動能（沒有元素）。 */
const ENEMY_ELEMENT: Readonly<Record<string, ElementRole>> = { frostMite: 'cryo', frostSentinel: 'cryo', slagHound: 'thermal', slagBulwark: 'thermal' };

export function enemyElement(defId: string): ElementRole {
  return ENEMY_ELEMENT[defId] ?? 'kinetic';
}

/** 同一種攻擊在不同 Boss 有不同應對時，在 BOSS_RESPONSE_OVERRIDE 以攻擊 id 覆寫。 */
export const BOSS_RESPONSE: Readonly<Record<BossAttackKind, readonly [ResponseId, ResponseId?]>> = {
  laserWalls: ['jump'],
  missiles: ['leave'],
  arcZones: ['air'],
  volley: ['lane'],
  summon: ['focus'],
  ringWave: ['jump'],
  icefall: ['leave'],
  pourLanes: ['gap'],
  hammerfall: ['leave', 'jump'],
  heatBurst: ['cover'],
  rootLanes: ['gap'],
  bloomField: ['gap'],
};
/** 永凍領域與地面電弧是同一種程式，但永凍的圖樣一定留安全區，教玩家換位置而不是離地。 */
export const BOSS_RESPONSE_OVERRIDE: Readonly<Record<string, readonly [ResponseId, ResponseId?]>> = { permafrost: ['gap'] };

export function bossResponse(a: Readonly<{ id: string; kind: BossAttackKind }>): readonly [ResponseId, ResponseId?] {
  return BOSS_RESPONSE_OVERRIDE[a.id] ?? BOSS_RESPONSE[a.kind];
}
