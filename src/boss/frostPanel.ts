// 調參面板「Boss/霜脈」（M5-04a）：防禦層、階段空檔、各攻擊。其他共通欄位（流程、外觀、監看）沿用「Boss」。
import { FROST_VEIN } from '@/boss/frostVein';
import type { DebugPanel } from '@/debug/DebugPanel';

export function bindFrostVeinPanel(panel: DebugPanel, cast: (id: string) => void): void {
  const d = FROST_VEIN;
  panel.bindConfig('Boss/霜脈/防禦層（標準難度）', d.defense, {
    shield: { label: '護盾', min: 0, max: 200000, step: 100 },
    armor: { label: '裝甲', min: 0, max: 200000, step: 100 },
    hull: { label: '機體', min: 100, max: 200000, step: 100 },
  }, { expanded: false });
  for (const p of d.phases) {
    panel.bindConfig(`Boss/霜脈/${p.name}`, p, {
      gapMin: { label: '出招空檔（最短）s', min: 0, max: 10, step: 0.1 },
      gapMax: { label: '出招空檔（最長）s', min: 0, max: 10, step: 0.1 },
      bodyMult: { label: '機體傷害倍率', min: 0, max: 2, step: 0.01 },
      weakMult: { label: '弱點傷害倍率', min: 0, max: 5, step: 0.05 },
    }, { expanded: false });
  }
  const common = {
    warn: { label: '預警 s（≥ 0.6）', min: 0.6, max: 5, step: 0.05 },
    recover: { label: '收招 s', min: 0, max: 10, step: 0.1 },
    cooldown: { label: '冷卻 s', min: 0, max: 60, step: 0.5 },
  };
  for (const a of d.attacks) {
    const path = `Boss/霜脈/攻擊/${a.name}`;
    if (a.kind === 'ringWave') {
      panel.bindConfig(path, a, {
        ...common,
        rings: { label: '環數', min: 1, max: 5, step: 1 },
        interval: { label: '間隔 s（> 滯空）', min: 0.7, max: 5, step: 0.05 },
        speed: { label: '擴散速度 m/s', min: 12, max: 40, step: 0.5 },
        height: { label: '高度 m（< 跳躍高度）', min: 0.3, max: 1.2, step: 0.05 },
        thickness: { label: '厚度 m', min: 0.1, max: 2, step: 0.05 },
        damage: { label: '傷害', min: 0, max: 200, step: 1 },
      });
    } else if (a.kind === 'arcZones') {
      panel.bindConfig(path, a, {
        ...common,
        active: { label: '凍結 s', min: 0.5, max: 20, step: 0.1 },
        tick: { label: '傷害間隔 s', min: 0.05, max: 2, step: 0.05 },
        damage: { label: '每次傷害', min: 0, max: 100, step: 1 },
      });
    } else if (a.kind === 'icefall') {
      panel.bindConfig(path, a, {
        ...common,
        count: { label: '冰柱數', min: 1, max: 20, step: 1 },
        interval: { label: '間隔 s', min: 0.1, max: 3, step: 0.05 },
        fallTime: { label: '落下預警 s（≥ 0.6）', min: 0.6, max: 4, step: 0.05 },
        radius: { label: '範圍半徑 m', min: 0.5, max: 6, step: 0.1 },
        scatter: { label: '落點偏移 m', min: 0, max: 6, step: 0.1 },
        damage: { label: '傷害', min: 0, max: 200, step: 1 },
        edgeMult: { label: '邊緣傷害倍率', min: 0, max: 1, step: 0.05 },
      });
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
  panel.bindButtons('Boss/霜脈', d.attacks.map((a) => ({ title: `施放：${a.name}`, onClick: () => cast(a.id) })));
  panel.bindConfig('Boss/霜脈/狂暴', d.enrage, {
    hullFraction: { label: '進入狂暴的機體比例', min: 0, max: 1, step: 0.01 },
    cooldownMult: { label: '空檔與冷卻倍率', min: 0.2, max: 1, step: 0.01 },
    speedMult: { label: '霜環速度倍率', min: 1, max: 2, step: 0.05 },
    extraMissiles: { label: '額外冰柱', min: 0, max: 10, step: 1 },
    extraWalls: { label: '額外霜環', min: 0, max: 2, step: 1 },
  });
}