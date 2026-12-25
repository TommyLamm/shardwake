// 守陵者的試煉場（M7-13）：訓練場的裝飾。全部沒有碰撞，只讀關卡的位置常數；幾何、碰撞與區域 ID 在 TrainingGround.ts。
// - 四種練習各有一座小石門，門楣上的石牌刻著動作：跑牆（長廊入口）、滑鏟（長坡底）、抓鉤（20 m 高塔）、連跳（浮台的斜坡）。
// - 可以互動的面（跑牆面、滑鏟坡、抓鉤的塔面）用同一種刻線：深色的槽、互動色的線、朝前進方向的箭頭。
// - 靶場的射擊線與距離是嵌在石板裡的黃銅線與數字；四面外牆的牆頂是斷牆。
// 近身的柱子都貼著既有的碰撞或場地邊緣；戰區（AI 測試區）不放裝飾，敵人的背後保持乾淨的深色石牆。
import { Rng } from '@/core/Rng';
import type { DecorItem, Vec3Tuple } from '@/world/LevelData';
import { PLATFORM_TOP, RANGE_DISTANCES, RANGE_FIRING_LINE_Z, SLIDE_SLOPE, TOWER_HEIGHTS, ZIGZAG } from '@/world/levels/TrainingGround';
import type { RuinParams } from '@/world/ruins/kit';

/** 識別教學的三個石台（出生平台西側一排）：中心與半徑。 */
export const TRAINING_LESSONS = [
  { role: 'threat', pos: [-13.6, 0, 66.6], radius: 1.35 },
  { role: 'aegis', pos: [-13.6, 0, 62], radius: 1.35 },
  { role: 'weak', pos: [-13.6, 0, 57.4], radius: 1.35 },
] as const satisfies readonly { role: 'threat' | 'aegis' | 'weak'; pos: Vec3Tuple; radius: number }[];

type Extra = Partial<Omit<DecorItem, 'kind' | 'pos' | 'params'>>;

export function trainingDecor(): DecorItem[] {
  const D: DecorItem[] = [];
  let seed = 300;
  const add = (kind: string, pos: Vec3Tuple, params: RuinParams = {}, yaw = 0, o: Extra = {}): void => {
    D.push({ kind, params, pos, rot: [0, yaw, 0], seed: seed++, theme: 'trial', room: 0, ...o });
  };

  // ── 跑牆長廊：入口的石門、兩面牆的刻線 ──
  add('trialGate', [-34, 0, 30.32], { width: 8.04, height: 6.3, icon: 'run' });
  add('carveLine', [-36.995, 2.5, 10], { length: 39, width: 1, step: 2.6, dir: 1 }, 90);
  add('carveLine', [-31.005, 2.5, 10], { length: 39, width: 1, step: 2.6, dir: -1 }, -90);
  // ── Z 字牆板：每片內側一段同樣的刻線 ──
  const zz = ZIGZAG;
  for (let i = 0; i < zz.count; i++) {
    const left = i % 2 === 0;
    const yaw = (left ? 90 : -90) + (left ? -zz.tiltDeg : zz.tiltDeg);
    const a = (yaw * Math.PI) / 180;
    const cx = left ? zz.leftFaceX - zz.thickness / 2 : zz.rightFaceX + zz.thickness / 2;
    const d = zz.thickness / 2 + 0.005;
    add('carveLine', [cx + Math.sin(a) * d, 2.5, zz.firstZ - i * zz.spacing + Math.cos(a) * d], { length: zz.length - 0.6, width: 1, step: 2.6, dir: left ? 1 : -1 }, yaw);
  }

  // ── 滑鏟長坡：坡底的石門與坡面上兩道往下的刻線 ──
  const s = SLIDE_SLOPE;
  add('trialGate', [s.x, 0, s.lowZ - 1.4], { width: s.width + 0.04, height: 4.4, icon: 'slide' });
  for (const dx of [-3.6, 3.6]) add('carveLine', [s.x + dx, s.rise / 2 + 0.012, s.lowZ - s.run / 2], { length: s.length - 1.6, width: 1, step: 2.6, dir: -1, pitch: s.angleDeg });

  // ── 抓鉤：20 m 高塔南面的浮雕門、三座塔面上的環紋 ──
  add('trialGate', [32, 0, -46.995], { width: 4.4, height: 4.2, icon: 'grapple', relief: true });
  for (const [x, z, h] of [[32, -50, TOWER_HEIGHTS[0]], [50, -62, TOWER_HEIGHTS[1]], [68, -48, TOWER_HEIGHTS[2]]] as const) {
    for (const y of [h - 3, h * 0.5 + 1]) add('hookMark', [x, y, z + 3.005], { radius: 1.4 });
    add('hookMark', [x - 3.005, h - 3, z], { radius: 1.4 }, -90);
  }

  // ── 連跳：浮台斜坡下的石門 ──
  add('trialGate', [26.5, 0, 43.9], { width: 5.04, height: PLATFORM_TOP + 0.9, icon: 'jump' });

  // ── 靶場：黃銅線與距離的刻字、擋牆前的木靶與沙包 ──
  for (const d of [0, ...RANGE_DISTANCES]) {
    const z = RANGE_FIRING_LINE_Z - d;
    add('laneLine', [-64, 0.002, z], { length: 28, ticks: 14 });
    if (d > 0) for (const x of [-73, -53.4]) add('floorNumber', [x, 0.012, z + 1.5], { value: d, size: 1.5 });
  }
  add('targetBoards', [-65, 0, -42.96], { width: 24, height: 3.4 });
  add('sandbags', [-65, 0, -42.5], { length: 26, rows: 2 });

  // ── 牆頂：斷牆，偶爾缺一段 ──
  const rng = new Rng(0x7e57);
  const types = ['wall', 'merlon', 'wall', 'slab', 'merlon'] as const;
  for (const [axis, side] of [['x', -81], ['x', 81], ['z', -81], ['z', 81]] as const) {
    for (let i = 0; i < 10; i++) {
      const u = -72 + i * 16;
      const [skip, kind, ruin, h] = [rng.float(), rng.pick(types)!, rng.range(0.35, 0.8), rng.range(2.4, 4.4)];
      if (skip < 0.22) continue;
      add('crown', axis === 'x' ? [u, 12, side] : [side, 12, u], { type: kind, length: 13.5, height: Math.round(h * 10) / 10, depth: 1.5, ruin, lattice: i % 4 === 1 }, axis === 'x' ? 0 : 90);
    }
  }
  // 牆腳：半埋的柱與碎石（貼著南、北外牆與西側走道的邊緣）。
  for (const [x, z, state, h] of [[-16, 78.6, 'broken', 9], [17, 78.6, 'whole', 11], [-44.6, 78.6, 'whole', 11], [28, 78.6, 'broken', 6.5], [74, 78.6, 'whole', 11], [-18, -78.6, 'whole', 11], [16, -78.6, 'broken', 8], [30, -78.6, 'whole', 11], [74, -78.6, 'broken', 7]] as const) {
    add('column', [x, 0, z], { type: 'fluted', state, height: h, dia: 1.7, patched: false });
    add('rubble', [x + 1.6, 0, z + (z > 0 ? -0.6 : 0.6)], { radius: 1.3, height: 0.2, count: 12 }, 0, { minor: true });
  }

  // ── 出生平台與中央廣場：鑲嵌圓盤 ──
  add('disc', [0, 0.302, 62], { radius: 4.6, live: true });
  add('disc', [-1, 0.002, 21], { radius: 8, damage: 0.3 });

  // ── 識別教學：三個石台 ──
  for (const l of TRAINING_LESSONS) add('lessonDais', [...l.pos], { radius: l.radius });
  return D;
}
