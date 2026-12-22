// AI 的全域設定（M3-01）：更新分頻、活躍上限、聽覺、警報分享、預警規則、除錯顯示。各敵人的數值在 EnemyDef（ai/EnemyDef.ts）。
// 全部可在調參面板「AI」調整（不存檔）。
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';
import type { ConfigSchema } from '@/debug/DebugPanel';

export interface AiConfig {
  /** AI 運作中（關閉時敵人停在原地、不思考、不攻擊；除錯用）。 */
  enabled: boolean;
  /** 同時活躍（存在）的敵人上限；超過時生成請求被拒絕（M3-03 的導演會排隊）。 */
  maxActive: number;
  /** 近處判定距離（m）：近處以 nearHz 思考（感知與決策），遠處以 farHz。 */
  nearDistance: number;
  nearHz: number;
  farHz: number;
  /** 超過這個距離只畫靜態姿勢（不播腳步、浮動、旋轉等程序動畫）。 */
  animLodDistance: number;
  /** 槍聲的聽覺半徑（m；乘上各敵人的 hearingMult）。 */
  gunshotHearing: number;
  /** 爆炸的聽覺半徑 = 爆炸半徑 × 這個倍率（m）。 */
  explosionHearingMult: number;
  /** 一個敵人發現玩家時，這個半徑內的同伴也進入警戒（m）。 */
  alertShareRadius: number;
  /** 「強力攻擊」的傷害門檻：達到門檻的攻擊必須有預警（EnemyDef 驗證）。 */
  strongAttackDamage: number;
  /** 強力攻擊的最短預警時間（s）。 */
  minTelegraphTime: number;
  /** 被擊毀後屍體（閃光與縮小）保留的時間（s）。 */
  corpseTime: number;
  /** 擊毀時呼叫掉落（LootSpawner.drop，EnemyDef.loot）。 */
  lootDrops: boolean;
  /** 有敵人時暫停訓練無人機（避免 AI 測試時互相干擾）。 */
  pauseDronesWithEnemies: boolean;
  /** 和玩家保持的最小水平距離（m，加在雙方半徑之外；近戰敵人也不會擠進玩家）。 */
  playerSpacing: number;
  /** 群體分離權重與避障品質（0–3）。 */
  separationWeight: number;
  avoidanceQuality: number;
  /** 敵方投射物池容量。 */
  boltCapacity: number;
  /** 敵方拋射物（手雷、火箭）池容量（M3-02）。 */
  ordnanceCapacity: number;
  /** 難度階級（M3-02：0 標準、1 困難、2 專家、3 大師；倍率見 ai/difficulty.ts，只影響之後生成的敵人）。 */
  difficulty: number;
}

export const AI_CONFIG: AiConfig = {
  enabled: true,
  maxActive: 40,
  nearDistance: 25,
  nearHz: 30,
  farHz: 10,
  animLodDistance: 35,
  gunshotHearing: 45,
  explosionHearingMult: 5,
  alertShareRadius: 14,
  strongAttackDamage: 25,
  minTelegraphTime: 0.45,
  corpseTime: 0.6,
  lootDrops: true,
  pauseDronesWithEnemies: true,
  playerSpacing: 0.8,
  separationWeight: 2,
  avoidanceQuality: 2,
  boltCapacity: 128,
  ordnanceCapacity: 48,
  difficulty: 0,
};

export const AI_PANEL: ConfigSchema<AiConfig> = {
  enabled: { label: 'AI 運作', description: '關閉時敵人停在原地、不思考、不攻擊' },
  maxActive: { label: '活躍上限', min: 1, max: 64, step: 1 },
  nearDistance: { label: '近處距離 m', min: 5, max: 100, step: 1, description: '近處以近處頻率思考，遠處以遠處頻率' },
  nearHz: { label: '近處思考 Hz', min: 1, max: 120, step: 1 },
  farHz: { label: '遠處思考 Hz', min: 1, max: 60, step: 1 },
  animLodDistance: { label: '簡化動畫距離 m', min: 5, max: 200, step: 1 },
  gunshotHearing: { label: '槍聲聽覺 m', min: 0, max: 150, step: 1 },
  explosionHearingMult: { label: '爆炸聽覺倍率', min: 0, max: 20, step: 0.5, description: '× 爆炸半徑' },
  alertShareRadius: { label: '警報分享半徑 m', min: 0, max: 60, step: 1 },
  strongAttackDamage: { label: '強力攻擊門檻', min: 1, max: 200, step: 1, description: '達到這個傷害的攻擊必須有預警' },
  minTelegraphTime: { label: '最短預警 s', min: 0.1, max: 2, step: 0.05 },
  corpseTime: { label: '屍體保留 s', min: 0, max: 5, step: 0.05 },
  lootDrops: { label: '擊毀掉落' },
  pauseDronesWithEnemies: { label: '有敵人時暫停無人機' },
  playerSpacing: { label: '與玩家間距 m', min: 0, max: 5, step: 0.1 },
  separationWeight: { label: '群體分離權重', min: 0, max: 10, step: 0.1 },
  avoidanceQuality: { label: '避障品質', min: 0, max: 3, step: 1 },
  boltCapacity: { label: '投射物池（重新載入生效）', readonly: true },
  ordnanceCapacity: { label: '拋射物池（重新載入生效）', readonly: true },
  difficulty: { label: '難度（之後生成）', options: Object.fromEntries(ENEMY_DIFFICULTY.tiers.map((x, i) => [x.name, i])), description: '血量、傷害、速度、反應、精準度的倍率（AI/難度）' },
};

/** 除錯顯示（調參面板「AI/除錯顯示」）。 */
export interface AiDebugFlags {
  navMesh: boolean;
  links: boolean;
  flyGraph: boolean;
  cones: boolean;
  paths: boolean;
  states: boolean;
  hearing: boolean;
}

export const AI_DEBUG: AiDebugFlags = {
  navMesh: false,
  links: false,
  flyGraph: false,
  cones: false,
  paths: false,
  states: false,
  hearing: false,
};

export const AI_DEBUG_PANEL: ConfigSchema<AiDebugFlags> = {
  navMesh: { label: '導航網格' },
  links: { label: '跳躍連結' },
  flyGraph: { label: '飛行路點圖' },
  cones: { label: '視野錐' },
  paths: { label: '路徑與目標點' },
  states: { label: '目前狀態' },
  hearing: { label: '聽覺事件' },
};
