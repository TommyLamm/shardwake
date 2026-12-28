// 育者的前臂沿著場外兩側往前伸，手指在牆外向上彎曲。所有座標以大門朝前的競技場為準。
import type { TitanSpec, TitanJoints } from '@/boss/visuals/titan/TitanFigure';
import { TitanMeshBuilder } from '@/boss/visuals/titan/titanMesh';
import { IDENTITY, lathe, tube, type V3 } from '@/world/ruins/mesh';
import { vistaPalette } from '@/world/vista/palette';

const joints: TitanJoints = {
  chest: [0, 22, -44], head: [0, 34, -43], dial: [0, 44, -52],
  shoulderL: [15, 27, -44], elbowL: [30, 7, -29], wristL: [28, 6, -6],
  shoulderR: [-15, 27, -44], elbowR: [-30, 7, -29], wristR: [-28, 6, -6],
};

function build(detail: 1 | 2) {
  const b = new TitanMeshBuilder(vistaPalette('domeGarden'));
  const n = detail === 2 ? 12 : 8;
  b.part('chest', (m) => {
    lathe(m, 'bark', [[12, -10], [9, 14], [15, 26], [11, 30], [6, 34]], n * 2, { frame: { ...IDENTITY, o: [0, 0, -45] } });
    for (let i = 0; i < n; i++) {
      const x = 2 * i / (n - 1) - 1;
      tube(m, 'stone', [[x * 11, 5, -37], [x * 8, 18, -36], [x * 14, 28, -34], [x * 7, 34, -42]], t => 1.6 - t, 6);
    }
  });
  b.part('head', (m) => {
    lathe(m, 'stone', [[1, 30], [6, 34], [7, 40], [5, 45], [0.5, 46]], n * 2, { frame: { ...IDENTITY, o: [0, 0, -42] } });
    tube(m, 'core', [[0, 39, -35], [0, 35, -34.6], [0, 34, -35]], 0.8, 5);
    // 葉冠覆過額頭，長短交錯，伸到視野兩側。
    for (let i = 0; i < n * 3; i++) {
      const a = Math.PI * 2 * i / (n * 3);
      const x = Math.cos(a), z = Math.sin(a);
      const r = 22 + 7 * Math.sin(i * 13);
      tube(m, i % 2 ? 'leaf' : 'leafLight', [[x * 4, 40, -42 + z * 4], [x * 10, 47, -42 + z * 11],
        [x * r, 46 + 4 * Math.sin(i), -42 + z * r], [x * (r + 6), 39, -42 + z * (r + 6)]],
        t => 0.14 + 4.2 * Math.sin(t * Math.PI), 5);
    }
  });
  for (const s of [1, -1] as const) {
    const side = s === 1 ? 'L' : 'R';
    b.part('head', m => tube(m, 'bandLive', [[s * 1.2, 37, -35.2], [s * 3, 37.2, -35.4], [s * 5, 38.1, -37]], 0.27, 6), 'eye');
    b.part(`upper${side}`, m => tube(m, 'bark', [[13 * s, 27, -44], [24 * s, 21, -40], [30 * s, 7, -29]], 5, n));
    b.part(`fore${side}`, m => {
      tube(m, 'stone', [[30 * s, 7, -29], [30 * s, 9, -20], [28 * s, 6, -6]], t => 5.8 - 2.2 * t, n);
      for (let i = 0; i < 6; i++) {
        const z = -28 + 3 * i;
        tube(m, 'leaf', [[31 * s, 9, z], [34 * s, 15, z + 1], [33 * s, 19, z + 4]], t => 1.8 - t * 1.7, 5);
      }
    });
    b.part(`hand${side}`, m => {
      tube(m, 'core', [[28 * s, 6, -7], [29 * s, 5, 3], [30 * s, 8, 14]], 4.4, n);
      for (let i = 0; i < 5; i++) {
        const z = i * 5 - 6;
        const h = 21 - Math.abs(i - 2) * 2;
        const tip: V3 = [s * 23, h + 1, z * 1.65];
        tube(m, 'stone', [[29 * s, 6, z], [30 * s, 12, z * 1.3], [27 * s, h, z * 1.55], tip], t => 2.4 - t * 1.2, n);
        tube(m, 'leafLight', [tip, [s * 22, h + 2.4, z * 1.65], [s * 21, h + 4, z * 1.65]], t => 1.1 - t, 6);
      }
    });
  }
  return b.build();
}

export const GROVE_TITAN: TitanSpec = {
  id: 'sproutMind', joints, mesh: build, crackColor: [0.35, 0.65, 0.22],
  bounds: { center: [0, 22, -20], radius: 76 },
  capsules: [
    { bone: 'chest', a: [0, 3, -44], b: [0, 28, -44], r: 10 },
    { bone: 'head', a: [0, 34, -42], b: [0, 40, -42], r: 6 },
    ...([1, -1] as const).map(s => ({ bone: s === 1 ? 'handL' as const : 'handR' as const,
      a: [s * 29, 6, -6] as V3, b: [s * 30, 8, 14] as V3, r: 4 })),
  ],
};
