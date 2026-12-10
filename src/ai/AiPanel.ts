// 調參面板「AI」（M3-01）：全域設定、攻擊時序、移動、預警外觀、導航網格與飛行路點圖（重新生成）、除錯顯示、
// 各測試敵人的數值（感知、移動、決策、攻擊與預警），以及 AI 測試區的生成按鈕與監看。
// 敵人數值直接綁定 EnemyDef 物件：感知、決策、攻擊與預警立即對所有敵人生效；防禦與體型在下一次生成時生效。
import { AI_CONFIG, AI_DEBUG, AI_DEBUG_PANEL, AI_PANEL } from '@/ai/AiConfig';
import { ATTACK_PANEL } from '@/ai/attacks';
import type { EnemyDef } from '@/ai/EnemyDef';
import type { EnemyManager } from '@/ai/EnemyManager';
import { LOCOMOTION_CONFIG, type LocomotionConfig } from '@/ai/locomotion';
import { FLY_GRAPH_PANEL } from '@/ai/nav/FlyGraph';
import { NAV_PANEL } from '@/ai/nav/NavMesh';
import { TELEGRAPH_PANEL } from '@/ai/Telegraphs';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { ConfigSchema, DebugPanel } from '@/debug/DebugPanel';
import type { Vec3Like } from '@/physics/Physics';

export const LOCOMOTION_PANEL: ConfigSchema<LocomotionConfig> = {
  arriveDistance: { label: '抵達距離 m', min: 0.05, max: 3, step: 0.05 },
  stuckSpeed: { label: '卡住速度 m/s', min: 0, max: 2, step: 0.05 },
  stuckTime: { label: '卡住判定 s', min: 0.2, max: 10, step: 0.1 },
  jumpArcHeight: { label: '跳躍弧線高 m', min: 0, max: 4, step: 0.05 },
  flyArriveRadius: { label: '飛行減速距離 m', min: 0.1, max: 10, step: 0.1 },
  flyWaypointRadius: { label: '飛行路點半徑 m', min: 0.2, max: 8, step: 0.1 },
  flyLookAhead: { label: '飛行避障前瞻 s', min: 0, max: 3, step: 0.05 },
  flyAvoidStrength: { label: '飛行避障強度', min: 0, max: 5, step: 0.05 },
  flySeparation: { label: '飛行分離距離 m', min: 0, max: 10, step: 0.1 },
  flySeparationStrength: { label: '飛行分離強度', min: 0, max: 20, step: 0.5 },
  flyBobAmplitude: { label: '浮動幅度 m', min: 0, max: 1, step: 0.01 },
  flyBobHz: { label: '浮動頻率 Hz', min: 0, max: 3, step: 0.05 },
};

/** AI 測試區：地面生成點（xz）、地面高度與飛行高度範圍。 */
export interface AiSpawnArea {
  ground: readonly (readonly [number, number])[];
  y: number;
  flyHeight: readonly [number, number];
}

/**
 * 在測試區生成 n 個敵人（defs 輪流；rng 打散生成點）。回傳實際生成的數量。
 * 地面敵人在生成點附近 2 m 內隨機；飛行敵人在生成點上方飛行高度內。
 */
export function spawnInArea(manager: EnemyManager, defs: readonly EnemyDef[], n: number, area: AiSpawnArea, rng: Rng): number {
  let made = 0;
  const p: Vec3Like = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    const def = defs[i % defs.length]!;
    const s = area.ground[rng.int(0, area.ground.length - 1)]!;
    p.x = s[0] + rng.range(-2, 2);
    p.z = s[1] + rng.range(-2, 2);
    p.y = def.locomotion === 'flying' ? area.y + rng.range(area.flyHeight[0], area.flyHeight[1]) : area.y;
    if (manager.spawn(def, p)) made++;
  }
  return made;
}

export interface AiPanelOptions {
  panel: DebugPanel;
  manager: EnemyManager;
  defs: readonly EnemyDef[];
  /** 目前關卡的 AI 測試區（不在訓練場時回傳 null：改在玩家附近生成）。 */
  getArea: () => AiSpawnArea | null;
  /** 玩家腳底（不在測試區時的生成中心）。 */
  getPlayerFeet: () => Readonly<Vec3Like> | null;
  /** 重新生成導航網格與飛行路點圖。 */
  rebuildNav: () => void;
  /** 玩家累計閃避次數（監看）。 */
  getDodges?: () => number;
}

export function bindAiPanel(o: AiPanelOptions): GameSystem {
  const { panel, manager } = o;
  const rng = new Rng(0xa1_7e57);
  panel.bindConfig('AI', AI_CONFIG, AI_PANEL);
  panel.bindConfig('AI/攻擊時序', manager.attackConfig, ATTACK_PANEL);
  panel.bindConfig('AI/移動', LOCOMOTION_CONFIG, LOCOMOTION_PANEL);
  const vis = manager.visuals;
  if (vis) panel.bindConfig('AI/預警外觀', vis.telegraphs.style, TELEGRAPH_PANEL);
  panel.bindConfig('AI/導航網格', manager.nav.config, NAV_PANEL);
  if (manager.flyGraph) panel.bindConfig('AI/導航網格/飛行路點圖', manager.flyGraph.config, FLY_GRAPH_PANEL);
  panel.bindButtons('AI/導航網格', [{ title: '重新生成導航網格與飛行路點圖', onClick: () => o.rebuildNav() }]);
  panel.bindConfig('AI/除錯顯示', AI_DEBUG, AI_DEBUG_PANEL);

  const area = (): AiSpawnArea => {
    const a = o.getArea();
    if (a) return a;
    // 不在訓練場：在玩家周圍 12–18 m 的一圈生成。
    const f = o.getPlayerFeet() ?? { x: 0, y: 0, z: 0 };
    const ground: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      ground.push([f.x + Math.cos(ang) * 15, f.z + Math.sin(ang) * 15]);
    }
    return { ground, y: f.y, flyHeight: [5, 9] };
  };
  const spawn = (defs: readonly EnemyDef[], n: number): void => {
    spawnInArea(manager, defs, n, area(), rng);
  };
  const buttons = [];
  for (const def of o.defs) {
    buttons.push({ title: `生成 ${def.name} ×1`, onClick: () => spawn([def], 1) });
    buttons.push({ title: `生成 ${def.name} ×5`, onClick: () => spawn([def], 5) });
  }
  buttons.push({ title: '生成混合 ×30（壓力測試）', onClick: () => spawn(o.defs, 30) });
  buttons.push({ title: '清除全部敵人', onClick: () => manager.clear() });
  panel.bindButtons('AI/測試區', buttons, { expanded: true });

  for (const def of o.defs) bindEnemyDef(panel, def);

  const m = {
    active: 0,
    alive: 0,
    thinks: 0,
    stepMs: 0,
    bolts: 0,
    navMs: 0,
    navTris: 0,
    links: 0,
    flyNodes: 0,
    rejected: 0,
    kills: 0,
    stuck: 0,
    dodges: 0,
  };
  panel.bindConfig('AI/監看', m, {
    active: { label: '敵人數', readonly: true },
    alive: { label: '存活', readonly: true },
    thinks: { label: '思考次數／秒', readonly: true },
    stepMs: { label: 'AI 每步 ms（平均）', readonly: true },
    bolts: { label: '敵方投射物', readonly: true },
    navMs: { label: '導航網格生成 ms', readonly: true },
    navTris: { label: '導航三角形', readonly: true },
    links: { label: '跳躍連結', readonly: true },
    flyNodes: { label: '飛行路點', readonly: true },
    rejected: { label: '生成被拒', readonly: true },
    kills: { label: '擊毀', readonly: true },
    stuck: { label: '卡住次數', readonly: true },
    dodges: { label: '閃避次數', readonly: true },
  });
  return {
    name: 'aiMonitor',
    order: SystemOrder.debug,
    update() {
      if (!panel.isOpen) return;
      m.active = manager.count;
      m.alive = manager.aliveCount;
      m.thinks = Math.round(manager.stats.thinksPerSec);
      m.stepMs = Math.round(manager.stats.stepMsAvg * 1000) / 1000;
      m.bolts = manager.bolts.activeCount;
      const r = manager.nav.report;
      m.navMs = r ? Math.round(r.ms) : 0;
      m.navTris = r?.navTriangles ?? 0;
      m.links = r?.links ?? 0;
      m.flyNodes = manager.flyGraph?.report?.nodes ?? 0;
      m.rejected = manager.stats.rejected;
      m.kills = manager.stats.killed;
      let stuck = 0;
      for (const e of manager.enemies) stuck += e.loco.stuckCount;
      m.stuck = stuck;
      m.dodges = o.getDodges?.() ?? 0;
    },
  };
}

/** 一種敵人的數值（感知、移動、決策、攻擊與預警）。 */
function bindEnemyDef(panel: DebugPanel, def: EnemyDef): void {
  const root = `AI/敵人/${def.name}`;
  panel.bindConfig(`${root}/防禦（下次生成）`, def.defense, {
    shield: { label: '護盾', min: 0, max: 2000, step: 5 },
    armor: { label: '裝甲', min: 0, max: 2000, step: 5 },
    hull: { label: '機體', min: 1, max: 5000, step: 5 },
    shieldRegenDelay: { label: '護盾回復延遲 s', min: 0, max: 20, step: 0.1 },
    shieldRegenRate: { label: '護盾回復／秒', min: 0, max: 500, step: 1 },
  });
  panel.bindConfig(`${root}/感知`, def.perception, {
    sightRange: { label: '視野距離 m', min: 1, max: 150, step: 1 },
    fovDeg: { label: '水平視野°', min: 10, max: 360, step: 1 },
    fovVerticalDeg: { label: '垂直視野°', min: 10, max: 180, step: 1 },
    closeRange: { label: '近距離感知 m', min: 0, max: 30, step: 0.5 },
    reactionTime: { label: '反應時間 s', min: 0, max: 5, step: 0.05 },
    farReactionMult: { label: '遠距離反應倍率', min: 1, max: 10, step: 0.1 },
    memoryTime: { label: '記憶時間 s', min: 0, max: 60, step: 0.5 },
    hearingMult: { label: '聽覺倍率', min: 0, max: 5, step: 0.05 },
    eyeHeight: { label: '眼睛高度 m', min: -2, max: 4, step: 0.05 },
  });
  panel.bindConfig(`${root}/移動`, def.movement, {
    speed: { label: '速度 m/s', min: 0.5, max: 30, step: 0.1 },
    combatSpeed: { label: '交戰速度 m/s', min: 0.5, max: 30, step: 0.1 },
    acceleration: { label: '加速度（下次生成）', min: 1, max: 100, step: 0.5 },
    turnRate: { label: '轉向°/s', min: 10, max: 1080, step: 5 },
    flyHeightMin: { label: '最低飛行高度 m', min: 0, max: 30, step: 0.5 },
    flyHeightMax: { label: '最高飛行高度 m', min: 0, max: 40, step: 0.5 },
  });
  panel.bindConfig(`${root}/決策`, def.brain, {
    preferredMin: { label: '偏好距離（近）m', min: 0, max: 80, step: 0.5 },
    preferredMax: { label: '偏好距離（遠）m', min: 0, max: 100, step: 0.5 },
    coverWeight: { label: '掩體權重', min: 0, max: 3, step: 0.05 },
    flankWeight: { label: '側翼權重', min: 0, max: 3, step: 0.05 },
    losWeight: { label: '視線權重', min: 0, max: 3, step: 0.05 },
    coverOnShieldBreak: { label: '破盾找掩體' },
    coverTime: { label: '掩體停留 s', min: 0, max: 10, step: 0.1 },
    retreatHealth: { label: '撤退機體比例', min: 0, max: 1, step: 0.05 },
    repositionMin: { label: '換位間隔（短）s', min: 0.2, max: 20, step: 0.1 },
    repositionMax: { label: '換位間隔（長）s', min: 0.2, max: 20, step: 0.1 },
    patrolRadius: { label: '巡邏半徑 m', min: 0, max: 60, step: 0.5 },
    searchTime: { label: '搜尋時間 s', min: 0, max: 30, step: 0.5 },
  });
  for (const a of def.attacks) {
    const path = `${root}/攻擊：${a.name}`;
    panel.bindConfig(path, a, {
      damage: { label: '傷害', min: 1, max: 300, step: 1 },
      rangeMin: { label: '最近距離 m', min: 0, max: 100, step: 0.5 },
      rangeMax: { label: '最遠距離 m', min: 0, max: 150, step: 0.5 },
      cooldown: { label: '冷卻 s', min: 0, max: 30, step: 0.05 },
      ...(a.kind === 'projectile'
        ? {
            projectileSpeed: { label: '彈速 m/s', min: 1, max: 200, step: 1 },
            burst: { label: '連發數', min: 1, max: 20, step: 1 },
            burstInterval: { label: '連發間隔 s', min: 0.02, max: 1, step: 0.01 },
            spreadDeg: { label: '散布°', min: 0, max: 20, step: 0.1 },
            lead: { label: '預判', min: 0, max: 1, step: 0.05 },
          }
        : {
            radius: { label: '半徑 m', min: 0.5, max: 20, step: 0.1 },
            edgeMult: { label: '邊緣倍率', min: 0, max: 1, step: 0.05 },
            jumpClear: { label: '跳過高度 m', min: 0, max: 5, step: 0.05 },
          }),
    } as ConfigSchema<typeof a>);
    if (a.telegraph)
      panel.bindConfig(`${path}/預警`, a.telegraph, {
        duration: { label: '預警時間 s', min: 0.05, max: 5, step: 0.05 },
        lockTime: { label: '雷射鎖定 s', min: 0, max: 3, step: 0.05 },
      });
  }
}
