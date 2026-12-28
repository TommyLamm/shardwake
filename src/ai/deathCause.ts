// 死因 → 擊殺外觀（M7-17）：純函式，只決定畫面，不影響傷害、掉落與亂數。
import type { DamageInfo } from '@/combat/Damage';

/** 八種擊殺：前七種擇一；過度傷害（over）疊加在上面。 */
export const DEATH_STYLES = ['plain', 'weak', 'thermal', 'arc', 'corrosive', 'cryo', 'melee'] as const;
export type DeathStyle = (typeof DEATH_STYLES)[number];

export interface DeathCause {
  style: DeathStyle;
  /** 過度傷害：致命一擊本身 ≥ 最大機體的 1.5 倍。 */
  over: boolean;
  /** 打擊的方向（單位向量；自己倒下時是 0）。 */
  dx: number;
  dy: number;
  dz: number;
}

/** 過度傷害的門檻（× 最大機體）。 */
export const OVERKILL_RATIO = 1.5;
/** 機體太小（蟎雷只有 1）時怎麼打都過量，不算。 */
const OVERKILL_MIN_HULL = 20;

/**
 * 元素優先（換對元素要看得出來），其次弱點、近戰；都沒有是一般。
 * hullHit = 致命一擊打在機體上的傷害（扣血之前，含溢出）；frozen = 死亡時凍結中：不管用什麼打死，都碎成冰塊。
 */
export function deathCause(info: Readonly<DamageInfo>, hullHit: number, maxHull: number, frozen: boolean, out: DeathCause): DeathCause {
  out.style = frozen ? 'cryo' : (info.element ?? (info.kind === 'melee' ? 'melee' : info.isCrit ? 'weak' : 'plain'));
  out.over = maxHull >= OVERKILL_MIN_HULL && hullHit >= maxHull * OVERKILL_RATIO;
  const byHit = info.kind !== 'status';
  out.dx = byHit ? info.dir.x : 0;
  out.dy = byHit ? info.dir.y : 0;
  out.dz = byHit ? info.dir.z : 0;
  return out;
}
