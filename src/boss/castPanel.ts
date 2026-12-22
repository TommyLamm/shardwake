// 調參面板「Boss/鑄核巨像」（M5-04b）：防禦層、階段空檔、各攻擊。其他共通欄位（流程、外觀、監看）沿用「Boss」。
import { CAST_COLOSSUS } from '@/boss/castColossus';
import type { DebugPanel } from '@/debug/DebugPanel';

export function bindCastColossusPanel(panel: DebugPanel, cast: (id: string) => void): void {
  const d = CAST_COLOSSUS;
  panel.bindConfig('Boss/鑄核巨像/防禦層（標準難度）', d.defense, {
    shield: { label: '護盾', min: 0, max: 200000, step: 100 },
    armor: { label: '裝甲', min: 0, max: 200000, step: 100 },
    hull: { label: '機體', min: 100, max: 200000, step: 100 },
  }, { expanded: false });
  for (const p of d.phases) {
    panel.bindConfig(`Boss/鑄核巨像/${p.name}`, p, {
      gapMin: { label: '出招空檔（最短）s', min: 0, max: 10, step: 0.1 },
      gapMax: { label: '出招空檔（最長）s', min: 0, max: 10, step: 0.1 },
      bodyMult: { label: '機體傷害倍率', min: 0, max: 2, step: 0.01 },
      weakMult: { label: '弱點傷害倍率', min: 0, max: 5, step: 0.05 },
    }, { expanded: false });
  }
  const common = {
    warn: { label: '預警 s（≥ 0.6）', min: 0.6, max: 8, step: 0.05 },
    recover: { label: '收招 s', min: 0, max: 10, step: 0.1 },
    cooldown: { label: '冷卻 s', min: 0, max: 60, step: 0.5 },
  };
  for (const a of d.attacks) {
    const path = `Boss/鑄核巨像/攻擊/${a.name}`;
    if (a.kind === 'pourLanes') {
      panel.bindConfig(path, a, {
        ...common,
        laneWidth: { label: '道寬 m', min: 3, max: 12, step: 0.5 },
        beats: { label: '拍數', min: 1, max: 10, step: 1 },
        interval: { label: '每拍間隔 s', min: 1, max: 5, step: 0.05 },
        active: { label: '澆注 s', min: 0.2, max: 4, step: 0.05 },
        tick: { label: '傷害間隔 s', min: 0.05, max: 2, step: 0.05 },
        damage: { label: '每次傷害', min: 0, max: 100, step: 1 },
      });
    } else if (a.kind === 'hammerfall') {
      panel.bindConfig(path, a, {
        ...common,
        sets: { label: '組數', min: 1, max: 8, step: 1 },
        setInterval: { label: '每組間隔 s', min: 1.5, max: 6, step: 0.05 },
        fallTime: { label: '落下預警 s（≥ 0.6）', min: 0.6, max: 4, step: 0.05 },
        radius: { label: '圓半徑 m', min: 1, max: 8, step: 0.1 },
        damage: { label: '圓傷害', min: 0, max: 200, step: 1 },
        ringDelay: { label: '震波延遲 s（≥ 0.6）', min: 0.6, max: 4, step: 0.05 },
        ringRadius: { label: '震波外半徑 m', min: 2, max: 20, step: 0.1 },
        ringHeight: { label: '震波高度 m（< 跳躍高度）', min: 0.3, max: 1.2, step: 0.05 },
        ringDamage: { label: '震波傷害', min: 0, max: 200, step: 1 },
      });
    } else if (a.kind === 'heatBurst') {
      panel.bindConfig(path, a, { ...common, damage: { label: '傷害', min: 0, max: 200, step: 1 } });
    } else if (a.kind === 'volley') {
      panel.bindConfig(path, a, {
        ...common,
        bursts: { label: '輪數', min: 1, max: 10, step: 1 },
        perBurst: { label: '每輪發數', min: 1, max: 20, step: 1 },
        spreadDeg: { label: '扇形角度 °', min: 0, max: 180, step: 1 },
        speed: { label: '彈速 m/s', min: 5, max: 120, step: 1 },
        damage: { label: '傷害', min: 0, max: 100, step: 1 },
      });
    } else panel.bindConfig(path, a, common);
  }
  panel.bindButtons('Boss/鑄核巨像', d.attacks.map((a) => ({ title: `施放：${a.name}`, onClick: () => cast(a.id) })));
  panel.bindConfig('Boss/鑄核巨像/狂暴', d.enrage, {
    hullFraction: { label: '進入狂暴的機體比例', min: 0, max: 1, step: 0.01 },
    cooldownMult: { label: '空檔與冷卻倍率', min: 0.2, max: 1, step: 0.01 },
    extraMissiles: { label: '額外鍛擊組數', min: 0, max: 5, step: 1 },
    extraWalls: { label: '額外澆注拍數', min: 0, max: 6, step: 1 },
  });
}
