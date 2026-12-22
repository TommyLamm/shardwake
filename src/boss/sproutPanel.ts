// 調參面板「Boss/萌芽主機」（M5-04c）：防禦層、階段空檔、各攻擊、狂暴。其他共通欄位（流程、外觀、監看）沿用「Boss」。
import { SPROUT_MIND } from '@/boss/sproutMind';
import type { DebugPanel } from '@/debug/DebugPanel';

export function bindSproutPanel(panel: DebugPanel, cast: (id: string) => void): void {
  const d = SPROUT_MIND;
  panel.bindConfig('Boss/萌芽主機/防禦層（標準難度）', d.defense, {
    shield: { label: '護盾', min: 0, max: 200000, step: 100 },
    armor: { label: '裝甲', min: 0, max: 200000, step: 100 },
    hull: { label: '機體', min: 100, max: 200000, step: 100 },
  }, { expanded: false });
  for (const p of d.phases) {
    panel.bindConfig(`Boss/萌芽主機/${p.name}`, p, {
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
    const path = `Boss/萌芽主機/攻擊/${a.name}`;
    if (a.kind === 'rootLanes') {
      panel.bindConfig(path, a, {
        ...common,
        laneWidth: { label: '列寬 m', min: 2, max: 8, step: 0.5 },
        beats: { label: '拍數', min: 1, max: 12, step: 1 },
        interval: { label: '每拍 s', min: 1, max: 4, step: 0.05 },
        linger: { label: '根停留 s', min: 0.1, max: 0.6, step: 0.05 },
        height: { label: '根高 m', min: 0.5, max: 5, step: 0.1 },
        damage: { label: '傷害', min: 0, max: 200, step: 1 },
      });
    } else if (a.kind === 'bloomField') {
      panel.bindConfig(path, a, {
        ...common,
        waves: { label: '批數', min: 1, max: 8, step: 1 },
        count: { label: '每批朵數', min: 1, max: 20, step: 1 },
        interval: { label: '每批間隔 s（≥ 生長）', min: 0.6, max: 5, step: 0.05 },
        grow: { label: '生長預警 s（≥ 0.6）', min: 0.6, max: 4, step: 0.05 },
        radius: { label: '花半徑 m', min: 1, max: 5, step: 0.1 },
        gap: { label: '花間空隙 m', min: 1, max: 5, step: 0.1 },
        damage: { label: '傷害', min: 0, max: 200, step: 1 },
        edgeMult: { label: '邊緣傷害倍率', min: 0, max: 1, step: 0.05 },
      });
    } else if (a.kind === 'volley') {
      panel.bindConfig(path, a, {
        ...common,
        bursts: { label: '輪數', min: 1, max: 10, step: 1 },
        perBurst: { label: '每輪發數', min: 1, max: 24, step: 1 },
        spreadDeg: { label: '扇形角度 °', min: 0, max: 360, step: 1 },
        interval: { label: '每輪間隔 s', min: 0.1, max: 3, step: 0.05 },
        speed: { label: '彈速 m/s', min: 5, max: 120, step: 1 },
        damage: { label: '傷害', min: 0, max: 100, step: 1 },
      });
    } else panel.bindConfig(path, a, common);
  }
  panel.bindButtons('Boss/萌芽主機', d.attacks.map((a) => ({ title: `施放：${a.name}`, onClick: () => cast(a.id) })));
  panel.bindConfig('Boss/萌芽主機/狂暴', d.enrage, {
    hullFraction: { label: '進入狂暴的機體比例', min: 0, max: 1, step: 0.01 },
    cooldownMult: { label: '空檔與冷卻倍率', min: 0.2, max: 1, step: 0.01 },
    speedMult: { label: '根列拍子倍率', min: 1, max: 1.5, step: 0.05 },
    extraMissiles: { label: '每批額外花朵', min: 0, max: 8, step: 1 },
    extraWalls: { label: '額外拍數', min: 0, max: 6, step: 1 },
  });
}
