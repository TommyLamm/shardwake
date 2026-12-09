// 調參面板「戰鬥/元素」與「戰鬥/狀態效果」（M2-02）：防禦層倍率表、狀態效果數值、元素特效、防禦層假人的護盾與裝甲、
// 監看（觸發、跳數、凍結、持續傷害）與測試按鈕（對全部假人套用一種元素的狀態）。
import { DAMAGE_TYPES, ELEMENTS, LAYER_MULTIPLIERS, LAYER_ROW_PANEL, type LayerMultipliers } from '@/combat/DamagePipeline';
import type { ElementId } from '@/combat/Damage';
import { STATUS_PANEL, type StatusEffects } from '@/combat/StatusEffects';
import { DEFENSE_DUMMY_PANEL } from '@/combat/targets/TargetConfig';
import type { TargetManager } from '@/combat/targets/TargetManager';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import { STATUS_FX_PANEL, type StatusFx } from '@/fx/StatusFx';

export interface ElementPanelOptions {
  panel: DebugPanel;
  status: StatusEffects;
  targets: TargetManager;
  fx?: StatusFx | null;
  table?: LayerMultipliers;
}

const TYPE_NAMES: Record<string, string> = { kinetic: '動能（無元素）', arc: '電弧', thermal: '熱能', corrosive: '腐蝕', cryo: '冷凍' };

export function bindElementPanel(o: ElementPanelOptions): GameSystem {
  const { panel, status, targets } = o;
  const table = o.table ?? LAYER_MULTIPLIERS;
  for (const type of DAMAGE_TYPES) panel.bindConfig(`戰鬥/元素/倍率：${TYPE_NAMES[type] ?? type}`, table[type], LAYER_ROW_PANEL);
  panel.bindConfig('戰鬥/元素/防禦層假人', targets.config.defense, DEFENSE_DUMMY_PANEL, { onChange: () => targets.applyConfig() });
  if (o.fx) panel.bindConfig('戰鬥/元素/特效', o.fx.config, STATUS_FX_PANEL);
  const c = status.config;
  panel.bindConfig('戰鬥/狀態效果', c, STATUS_PANEL.root);
  panel.bindConfig('戰鬥/狀態效果/燃燒', c.burn, STATUS_PANEL.burn);
  panel.bindConfig('戰鬥/狀態效果/腐蝕', c.corrode, STATUS_PANEL.corrode);
  panel.bindConfig('戰鬥/狀態效果/寒氣與凍結', c.cryo, STATUS_PANEL.cryo);
  panel.bindConfig('戰鬥/狀態效果/電弧連鎖', c.arc, STATUS_PANEL.arc);
  panel.bindConfig('戰鬥/狀態效果/弱點標記', c.mark, STATUS_PANEL.mark);
  const m = { active: 0, procs: 0, arcs: 0, freezes: 0, dot: 0 };
  panel.bindConfig('戰鬥/狀態效果/監看', m, {
    active: { label: '有狀態的目標', readonly: true },
    procs: { label: '觸發次數', readonly: true },
    arcs: { label: '電弧跳數', readonly: true },
    freezes: { label: '凍結次數', readonly: true },
    dot: { label: '持續傷害累計', readonly: true },
  });
  const applyAll = (type: ElementId): void => {
    for (const t of targets.dummies) if (t.alive) status.apply(t, type, 200, 1, 'player', 'debug');
  };
  panel.bindButtons(
    '戰鬥/狀態效果/測試',
    (Object.keys(ELEMENTS) as ElementId[]).map((type) => ({
      title: `全部假人：${ELEMENTS[type].name}（${ELEMENTS[type].status}，命中 200）`,
      onClick: () => applyAll(type),
    })),
  );
  panel.bindButtons('戰鬥/狀態效果/測試', [{ title: '清除全部狀態', onClick: () => status.clear() }]);
  return {
    name: 'elementMonitor',
    order: SystemOrder.debug,
    update() {
      if (!panel.isOpen) return;
      m.active = status.active.length;
      m.procs = status.stats.procs;
      m.arcs = status.stats.arcs;
      m.freezes = status.stats.freezes;
      m.dot = Math.round(status.stats.dotDamage);
    },
  };
}
