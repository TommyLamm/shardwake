// 敵人陣容（M3-02）：7 種監序機群的 EnemyDef（M3-03 的遭遇戰與精英、M5-04 的變體沿用），
// 以及 AI 測試區的預設戰鬥組合（單一種類、混合小隊、壓力測試）。
import type { EnemyDef } from '@/ai/EnemyDef';
import type { EnemyManager } from '@/ai/EnemyManager';
import type { AiSpawnArea } from '@/ai/AiPanel';
import { BULWARK } from '@/ai/enemies/bulwark';
import { ENEMY_VARIANTS } from '@/ai/enemies/frost';
import { FORGE_VARIANTS } from '@/ai/enemies/slag';
import { GARDEN_VARIANTS } from '@/ai/enemies/garden';
import { HOUND } from '@/ai/enemies/hound';
import { LONGSIGHT } from '@/ai/enemies/longsight';
import { MITE } from '@/ai/enemies/mite';
import { SENTINEL } from '@/ai/enemies/sentinel';
import { STINGER } from '@/ai/enemies/stinger';
import { WEAVER, WEAVER_TURRET } from '@/ai/enemies/weaver';
import type { Rng } from '@/core/Rng';
import type { Vec3Like } from '@/physics/Physics';


/** 7 種正式敵人（順序 = 設計表）。 */
export const ENEMY_ROSTER: readonly EnemyDef[] = [STINGER, SENTINEL, HOUND, BULWARK, LONGSIGHT, WEAVER, MITE];

/** 全部會出現在場上的 EnemyDef（含部署的砲台與生態區變體；外觀登記與預熱用）。 */
export const ALL_ENEMY_DEFS: readonly EnemyDef[] = [...ENEMY_ROSTER, WEAVER_TURRET, ...ENEMY_VARIANTS, ...FORGE_VARIANTS, ...GARDEN_VARIANTS];

export function enemyDefById(id: string): EnemyDef | null {
  return ALL_ENEMY_DEFS.find((d) => d.id === id) ?? null;
}

/** 預設戰鬥組合（AI 測試區）：成員 = [EnemyDef id, 數量]。 */
export interface EnemySquad {
  id: string;
  name: string;
  members: readonly (readonly [string, number])[];
}

export const ENEMY_SQUADS: readonly EnemySquad[] = [
  { id: 'roster', name: '全陣容（7 種各 1）', members: ENEMY_ROSTER.map((d) => [d.id, 1] as const) },
  { id: 'patrol', name: '哨兵小隊（哨兵 ×3、織網者、長眼）', members: [['sentinel', 3], ['weaver', 1], ['longsight', 1]] },
  { id: 'swarm', name: '蜂群（蜂刺 ×8）', members: [['stinger', 8]] },
  { id: 'pack', name: '獵犬群（獵犬 ×4）', members: [['hound', 4]] },
  { id: 'mites', name: '蟎雷潮（蟎雷 ×10）', members: [['mite', 10]] },
  { id: 'fortress', name: '堡壘陣地（堡壘、哨兵 ×2、織網者）', members: [['bulwark', 1], ['sentinel', 2], ['weaver', 1]] },
  { id: 'gauntlet', name: '混戰（獵犬 ×2、蜂刺 ×4、蟎雷 ×4、長眼）', members: [['hound', 2], ['stinger', 4], ['mite', 4], ['longsight', 1]] },
];

/** 壓力測試的混合比例（每輪的順序；30 個 ≈ 7 種都有、小型的多一些）。 */
export const STRESS_MIX: readonly EnemyDef[] = [STINGER, SENTINEL, MITE, HOUND, STINGER, LONGSIGHT, MITE, SENTINEL, WEAVER, BULWARK];

/** 組合的成員展開成清單（依序）。 */
export function squadDefs(squad: Readonly<EnemySquad>): EnemyDef[] {
  const out: EnemyDef[] = [];
  for (const [id, n] of squad.members) {
    const def = enemyDefById(id);
    if (!def) continue;
    for (let i = 0; i < n; i++) out.push(def);
  }
  return out;
}

/**
 * 在測試區生成一組敵人（依序，每個在不同的生成點附近 2 m 內；飛行敵人在生成點上方飛行高度內）。回傳實際生成的數量。
 * 長眼、織網者放在離玩家較遠的生成點（後排）。
 */
export function spawnSquad(manager: EnemyManager, defs: readonly EnemyDef[], area: AiSpawnArea, rng: Rng, playerFeet: Readonly<Vec3Like> | null = null): number {
  const pts = area.ground.slice();
  if (playerFeet) {
    const px = playerFeet.x;
    const pz = playerFeet.z;
    pts.sort((a, b) => Math.hypot(a[0] - px, a[1] - pz) - Math.hypot(b[0] - px, b[1] - pz));
  }
  const p: Vec3Like = { x: 0, y: 0, z: 0 };
  let made = 0;
  let front = 0;
  let back = 0;
  for (const def of defs) {
    const rear = def.brain.preferredMin >= 15;
    const s = rear ? pts[pts.length - 1 - (back++ % Math.max(1, Math.ceil(pts.length / 2)))]! : pts[front++ % pts.length]!;
    p.x = s[0] + rng.range(-2, 2);
    p.z = s[1] + rng.range(-2, 2);
    p.y = def.locomotion === 'flying' ? area.y + rng.range(area.flyHeight[0], area.flyHeight[1]) : area.y;
    if (manager.spawn(def, p)) made++;
  }
  return made;
}
