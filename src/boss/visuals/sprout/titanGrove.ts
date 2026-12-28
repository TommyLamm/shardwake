// 育者的神軀（M7-16）：蹲坐在競技場後面，兩條手臂沿著左右兩面牆的外側往前伸，十根手指越過牆頂往內彎，把整座場地捧在手裡。
//   食指到無名指搭在左右兩面牆、拇指搭在入口對面的牆、小指搭在入口上方，所以四面牆頂都看得到指尖。
//   頭在樹冠裡：葉冠往外張開、前緣垂下一排葉簾蓋住臉，只從縫裡看得到眼睛。
// 座標以大門朝前（+z）的競技場為準；外牆內面在 ±30、牆頂 16 m（側牆的殘拱到 24 m）。手臂全部在牆外，不穿進場內。
import type { TitanJoints, TitanSpec } from '@/boss/visuals/titan/TitanFigure';
import { TitanMeshBuilder } from '@/boss/visuals/titan/titanMesh';
import { IDENTITY, lathe, tube, type V3 } from '@/world/ruins/mesh';
import { vistaPalette } from '@/world/vista/palette';

const joints: TitanJoints = {
  chest: [0, 22, -46], head: [0, 34, -45], dial: [0, 44, -54],
  shoulderL: [15, 27, -46], elbowL: [41, 9, -31], wristL: [38, 9, -6],
  shoulderR: [-15, 27, -46], elbowR: [-41, 9, -31], wristR: [-38, 9, -6],
};

/** 左手五指的關節（由掌緣到指尖）；右手鏡射。 */
const FINGERS: readonly { readonly path: readonly V3[]; readonly r: number }[] = [
  // 拇指：繞過轉角，搭在入口對面的牆頂。
  { path: [[38, 10, -10], [38, 18, -24], [32, 23, -34], [22, 23, -34.5], [16, 19.6, -28.5]], r: 2.5 },
  { path: [[38, 12, -5], [39, 22, -7.4], [35, 29, -7.6], [27.4, 28.6, -7.4], [23.8, 23.4, -7]], r: 2.9 },
  { path: [[38, 12, 1], [39.5, 23.5, 0], [35, 31, 0], [26.6, 30.6, 0], [22.8, 24.8, 0]], r: 3 },
  { path: [[38, 12, 7], [39, 22, 7.4], [35, 29, 7.6], [27.4, 28.4, 7.4], [24, 23.2, 7]], r: 2.8 },
  // 小指：搭在入口上方。
  { path: [[37, 10, 14], [37, 19, 25], [31, 25.5, 34], [21, 25.5, 34.5], [15, 22.4, 28.5]], r: 1.9 },
];
/** 中指的指尖（脈與召喚的藤從這裡牽出來）。 */
export const GROVE_TIPS = { L: [22.8, 24.8, 0], R: [-22.8, 24.8, 0] } as const;

function build(detail: 1 | 2) {
  const b = new TitanMeshBuilder(vistaPalette('domeGarden'));
  const n = detail === 2 ? 12 : 8;
  const at = (z: number, x: number, y: number): V3 => [x, y, z];
  b.part('chest', (m) => {
    lathe(m, 'bark', [[13, -10], [10, 14], [16, 26], [12, 30], [6, 34]], n * 2, { frame: { ...IDENTITY, o: [0, 0, -47] } });
    // 胸前交錯的粗根與苔。
    for (let i = 0; i < n; i++) {
      const x = 2 * i / (n - 1) - 1;
      tube(m, i % 3 === 1 ? 'leaf' : 'stone', [[x * 12, 5, -37.5], [x * 8, 18, -36.5], [x * 15, 28, -35], [x * 7, 34, -44]], (t) => 1.7 - t, 6);
    }
    // 肩上的菌蓋與樹叢，把肩膀和背後的林冠接起來。
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) lathe(m, i === 1 ? 'leafLight' : 'leaf', [[0.6, 0], [5.5 - i, 1.2], [4 - i, 3.4], [0.4, 4.6]], n, { frame: { ...IDENTITY, o: [s * (10 + i * 5), 28 - i * 1.6, -45 + i * 2] } });
  });
  b.part('head', (m) => {
    lathe(m, 'stone', [[1, 30], [6, 34], [7, 40], [5, 45], [0.5, 46]], n * 2, { frame: { ...IDENTITY, o: [0, 0, -44] } });
    tube(m, 'core', [[0, 39, -37], [0, 35, -36.6], [0, 34, -37]], 0.8, 5);
    // 葉冠覆過額頭，長短交錯，伸到視野兩側。
    for (let i = 0; i < n * 3; i++) {
      const a = Math.PI * 2 * i / (n * 3);
      const [x, z] = [Math.cos(a), Math.sin(a)];
      const r = 22 + 7 * Math.sin(i * 13);
      tube(m, i % 2 ? 'leaf' : 'leafLight', [[x * 4, 40, -44 + z * 4], [x * 10, 47, -44 + z * 11],
        [x * r, 46 + 4 * Math.sin(i), -44 + z * r], [x * (r + 6), 39, -44 + z * (r + 6)]],
        (t) => 0.14 + 4.2 * Math.sin(t * Math.PI), 5);
    }
    // 臉前的葉簾：由冠緣垂下，長短不一；眼睛的高度只留幾道縫。
    const strands = detail === 2 ? 17 : 13;
    for (let i = 0; i < strands; i++) {
      const u = 2 * i / (strands - 1) - 1;
      const x = u * 9.4;
      const low = 31.4 + 2.6 * Math.abs(Math.sin(i * 2.3)) + 2.2 * u * u;
      const z = -33.4 - 5 * u * u;
      tube(m, i % 3 === 0 ? 'leafLight' : 'leaf', [[x * 0.72, 48, z - 5], [x * 0.94, 44, z], [x + 0.5 * Math.sin(i * 3), 40, z + 0.7], [x, 36, z + 0.5], [x * 1.03, low, z]], (t) => (0.24 + 0.8 * Math.abs(Math.sin(t * Math.PI * 5.5 + i))) * (1.05 - 0.6 * t), 5);
    }
  });
  // 裂縫：每掉四分之一血多亮一批；胸口、額頭、手臂各有一道。
  const crack = (kind: 'wound1' | 'wound2' | 'wound3' | 'wound4', bone: 'chest' | 'head' | 'foreL' | 'foreR' | 'handL' | 'handR', path: readonly V3[]): void => b.part(bone, (m) => tube(m, 'bandLive', path, 0.24, 4), kind);
  crack('wound1', 'chest', [at(-35.6, 2, 31), at(-35.2, 4, 28), at(-35.4, 2.6, 25), at(-35.6, 5, 21)]);
  crack('wound2', 'chest', [at(-35.8, -4, 30), at(-35.2, -6.4, 27), at(-35.4, -4.6, 23), at(-35.8, -7, 19)]);
  crack('wound3', 'head', [at(-36.8, 1.6, 44), at(-36, 0.4, 41.6), at(-35.9, 1.9, 40), at(-35.8, 0.9, 38.8)]);
  crack('wound4', 'chest', [at(-35.6, -1, 27), at(-35.2, 0.8, 24), at(-35.4, -1.2, 20), at(-35.8, 0.4, 16)]);
  for (const s of [1, -1] as const) {
    const side = s === 1 ? 'L' : 'R';
    const X = (p: V3): V3 => [p[0] * s, p[1], p[2]];
    b.part('head', (m) => tube(m, 'bandLive', [X([1.2, 37, -37.2]), X([3, 37.2, -37.4]), X([5, 38.1, -39])], 0.27, 6), 'eye');
    b.part(`upper${side}`, (m) => {
      tube(m, 'bark', [X([13, 27, -46]), X([30, 24, -44]), X([41, 9, -31])], 5, n);
      for (let i = 0; i < 4; i++) tube(m, 'leaf', [X([18 + i * 5, 28 - i * 2.6, -45 + i * 2]), X([19 + i * 5, 34 - i * 3, -43 + i * 2]), X([22 + i * 5, 35 - i * 4, -41 + i * 2])], (t) => 2.4 - t * 2.2, 5);
    });
    b.part(`fore${side}`, (m) => {
      tube(m, 'bark', [X([41, 9, -31]), X([41, 11, -20]), X([38, 9, -6])], (t) => 5.4 - 1.4 * t, n);
      for (let i = 0; i < 6; i++) {
        const z = -28 + 4 * i;
        tube(m, i % 2 ? 'leafLight' : 'leaf', [X([39.5, 13.6, z]), X([38.5, 18.5, z + 1]), X([36, 21, z + 3])], (t) => 1.9 - t * 1.75, 5);
      }
    });
    b.part(`hand${side}`, (m) => {
      tube(m, 'core', [X([38, 9, -9]), X([39, 9.5, 2]), X([38, 9.5, 14])], 4.6, n);
      for (const { path, r } of FINGERS) {
        const q = path.map(X);
        // 老樹幹一樣的手指：指節鼓起、往指尖收細；背上兩道樹皮的脊。
        tube(m, 'stone', q, (t) => r * (1 - 0.5 * t) * (1 + 0.16 * Math.cos(t * Math.PI * 8)), n);
        for (const o of [-0.5, 0.5]) tube(m, 'bark', q.map((v, i): V3 => [v[0] + s * (i < 3 ? 1 : 0.2) * r * 0.62, v[1] + (i < 2 ? 0.1 : 0.62) * r * (1 - 0.12 * i), v[2] + o * r * (1 - 0.1 * i)]), (t) => r * (0.36 - 0.24 * t), 5);
        const [e, f] = [q[3]!, q[4]!];
        const d: V3 = [(f[0] - e[0]) * 0.42, (f[1] - e[1]) * 0.42, (f[2] - e[2]) * 0.42];
        tube(m, 'leafLight', [f, [f[0] + d[0], f[1] + d[1], f[2] + d[2]]], (t) => r * 0.6 * (1.04 - t), 6);
        const top = q[2]!;
        for (let i = 0; i < 3; i++) tube(m, 'leaf', [[top[0] + s * (1 - i * 2), top[1] + r * 0.6, top[2] + (i - 1)], [top[0] + s * (0.6 - i * 2.4), top[1] + r + 1.8, top[2] + (i - 1) * 1.8]], (t) => 0.95 - t * 0.9, 5);
      }
    });
    crack('wound2', `hand${side}`, [X([37, 29.6, 2.6]), X([34, 31.8, 2.2]), X([30, 32.6, 1.6])]);
    crack('wound3', `hand${side}`, [X([29, 24.4, -31.6]), X([25.6, 25, -31.8]), X([22, 24.4, -32])]);
  }
  return b.build();
}

export const GROVE_TITAN: TitanSpec = {
  id: 'sproutMind', joints, mesh: build, crackColor: [0.28, 0.5, 0.16],
  bounds: { center: [0, 22, -14], radius: 84 },
  capsules: [
    { bone: 'chest', a: [0, 3, -46], b: [0, 28, -46], r: 10 },
    { bone: 'head', a: [0, 34, -44], b: [0, 40, -44], r: 6 },
    ...([1, -1] as const).flatMap((s) => {
      const bone = s === 1 ? 'handL' as const : 'handR' as const;
      return [
        { bone, a: [s * 38, 9, -6] as V3, b: [s * 38, 9.5, 14] as V3, r: 4 },
        // 食指到無名指的指節。
        ...FINGERS.slice(1, 4).map(({ path, r }) => ({ bone, a: [path[1]![0] * s, path[1]![1], path[1]![2]] as V3, b: [path[2]![0] * s, path[2]![1], path[2]![2]] as V3, r: r * 0.9 })),
      ];
    }),
  ],
};
