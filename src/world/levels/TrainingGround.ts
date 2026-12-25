// 訓練場（約 160 × 160 m，地面頂面 y = 0，-Z 為北）。所有數值都是 LevelData。
// M1-09：套用正式材質與中文看板（含中央廣場的方向指示）。
// M7-13「守陵者的試煉場」：各分區改成石材（trial*），邊緣收黃銅；石門、刻線、靶場的黃銅線、斷牆冠與識別教學的石台是裝飾
// （TrainingDressing.ts，沒有碰撞）。這裡的幾何、碰撞、區域與檢查點不變。
//
// 分區（x 由西到東、z 由北到南）：
//   靶場          x[-80,-46]  射擊線 z = 40，10／25／50／75 m 標線，北端擋牆
//   跑牆長廊      x[-46,-22]  z[30,-10]：兩面平行牆（長 40 m、高 6 m、內距 6 m）
//   Z 字牆板      x[-46,-22]  z[-18,-70]：深坑（無底，y < -30 回到檢查點）上方的交錯牆板
//   中央廣場      x[-22,20]   z[0,40]
//   出生平台      x[-22,20]   z[40,80]：出生平台與看板
//   滑鏟長坡      x[-22,0]    z[-5,-56]：15°、長 40 m，坡頂平台高約 10.35 m
//   半管          x[0,20]     z[-5,-45]：半徑 5 m、長 40 m（trimesh）
//   攀爬測試牆    x[20,80]    z[50,80]：0.8／1.2／2.0／3.0／4.0 m
//   浮台群        x[20,80]    z[24,50]：高 3 m，間距 4／7／10／14 m
//   無人機戰區    x[20,80]    z[-34,24]：開放空間 + 掩體（M1-12）；也是 AI 測試區（M3-01：跳台與跳躍連結、敵人生成點）
//   高塔          x[20,80]    z[-34,-80]：20／30／40 m，塔頂與塔間為抓鉤練習區
//   Boss 競技場   x[82,155]   z[-93,-31]：東牆開口（z[-66,-58]）外的附屬區（M3-04，見 BossArena.ts）
import type {
  Checkpoint,
  CylinderPrimitive,
  LevelData,
  LevelLabel,
  LevelPrimitive,
  PrimitiveFlags,
  Vec3Tuple,
  Zone,
} from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import { DataLevel } from '@/world/Level';
import { arenaDecor } from '@/boss/visuals/ArenaDress';
import { trainingDecor } from '@/world/levels/TrainingDressing';
import { halfPipe } from '@/world/LevelShapes';
import { BOSS_ARENA, BOSS_CHECKPOINT, BOSS_ZONE, bossArenaLabels, bossArenaPrimitives } from '@/world/levels/BossArena';

export const TRAINING_GROUND_ID = 'training-ground';

/** 由兩個角點建立軸對齊 box。 */
function boxMinMax(
  id: string,
  material: LevelMaterialId,
  min: Vec3Tuple,
  max: Vec3Tuple,
  flags?: PrimitiveFlags,
): LevelPrimitive {
  return {
    id,
    type: 'box',
    material,
    pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    ...(flags ? { flags } : {}),
  };
}

/** 地板磚（頂面 y = 0、厚 1 m）。 */
function floor(id: string, material: LevelMaterialId, x0: number, x1: number, z0: number, z1: number): LevelPrimitive {
  return boxMinMax(id, material, [x0, -1, z0], [x1, 0, z1]);
}

/** 站在地面上的 box（底面 y = base）。 */
function block(
  id: string,
  material: LevelMaterialId,
  x: number,
  z: number,
  size: Vec3Tuple,
  yawDeg = 0,
  base = 0,
  flags?: PrimitiveFlags,
): LevelPrimitive {
  return {
    id,
    type: 'box',
    material,
    pos: [x, base + size[1] / 2, z],
    size,
    ...(yawDeg ? { rot: [0, yawDeg, 0] as Vec3Tuple } : {}),
    ...(flags ? { flags } : {}),
  };
}

function pillar(id: string, material: LevelMaterialId, x: number, z: number, diameter: number, height: number, base = 0): CylinderPrimitive {
  return { id, type: 'cylinder', material, pos: [x, base + height / 2, z], size: [diameter, height, diameter] };
}

/** 15° × 40 m 的滑鏟坡。 */
export const SLIDE_SLOPE = (() => {
  const angleDeg = 15;
  const length = 40;
  const a = (angleDeg * Math.PI) / 180;
  return { angleDeg, length, rise: length * Math.sin(a), run: length * Math.cos(a), lowZ: -5, x: -8, width: 12 };
})();

export const CLIMB_WALL_HEIGHTS = [0.8, 1.2, 2.0, 3.0, 4.0] as const;
export const PLATFORM_GAPS = [4, 7, 10, 14] as const;
export const TOWER_HEIGHTS = [20, 30, 40] as const;
export const PLATFORM_TOP = 3;
export const RANGE_DISTANCES = [10, 25, 50, 75] as const;
export const RANGE_FIRING_LINE_Z = 40;
export const RANGE_LANE_X = -64;
export const KILL_Y = -30;
/** 測試寶箱（M2-03）：出生平台東側一排，正面朝西（朝出生平台）。由 loot/Chests.ts 建立網格與碰撞。 */
export const TRAINING_CHESTS = [
  { id: 'chest-1', pos: [13, 0, 57], yaw: -90 },
  { id: 'chest-2', pos: [13, 0, 62], yaw: -90 },
  { id: 'chest-3', pos: [13, 0, 67], yaw: -90 },
] as const satisfies readonly { id: string; pos: readonly [number, number, number]; yaw: number }[];
/** 戰區低掩體（x, z, yaw°）。 */
const ARENA_COVERS: readonly (readonly [number, number, number])[] = [
  [30, -20, 0],
  [42, -8, 30],
  [55, -22, -15],
  [66, -6, 0],
  [36, 10, -30],
  [50, 4, 90],
  [62, 14, 20],
  [72, -26, 45],
];
/**
 * AI 測試區（M3-01）：在無人機戰區內。跳台（2.2 m，沒有斜坡，地面敵人只能走跳躍連結上下）、
 * 地面敵人生成點（戰區北半部，玩家從南側的戰區入口進來）與飛行敵人的生成高度。
 */
export const AI_TEST_AREA = {
  zoneId: 'arena',
  /** 生成範圍（x、z 的最小／最大）。 */
  min: [24, -31] as const,
  max: [77, 20] as const,
  ledge: { min: [60, -18] as const, max: [66, -12] as const, height: 2.2 },
  groundSpawns: [
    [28, -27],
    [38, -28],
    [44, -22],
    [60, -24],
    [68, -16],
    [74, -12],
    [36, -12],
    [56, -10],
  ] as readonly (readonly [number, number])[],
  /** 飛行敵人的生成高度（地面以上，m）。 */
  flyHeight: [6, 10] as const,
} as const;

/**
 * 遭遇戰區域（M3-03）：AI 測試區內的生成點群組（xz；避開掩體與柱子），遭遇戰資料以群組名稱指定生成位置。
 * 玩家從南側入口（z ≈ 22）進來，南側群組離入口較遠的部分才會被選到（生成點必須在玩家視線外、≥ 3 m）。
 * 遭遇戰終端（點按切換遭遇戰、長按開始／停止；另一台點按切換難度）放在南側入口兩旁。
 */
export const TRAINING_ENCOUNTER_AREA = {
  id: 'training-arena',
  y: 0,
  flyHeight: [6, 10] as const,
  center: [50, -5] as const,
  groups: {
    north: [
      [28, -28],
      [38, -27],
      [46, -24],
      [62, -28],
      [67, -20],
    ],
    east: [
      [75, -12],
      [75, 0],
      [74, 12],
    ],
    west: [
      [26, -12],
      [26, 2],
      [28, 13],
    ],
    south: [
      [46, 17],
      [56, 18],
      [68, 18],
    ],
    center: [
      [38, -14],
      [54, -12],
      [46, 8],
    ],
    ledge: [[63, -15]],
  } as Record<string, readonly (readonly [number, number])[]>,
};

/** 遭遇戰終端的位置（腳底 xyz）與朝向（度；0 = 正面朝 +Z）。 */
export const ENCOUNTER_TERMINALS = {
  encounter: { pos: [45, 0, 21.2] as const, yaw: 0 },
  difficulty: { pos: [55, 0, 21.2] as const, yaw: 0 },
} as const;

/** 跳台的跳躍連結（南側、西側各一條，雙向）：地面點在跳台外 1.4 m、台上點在台緣內 0.8 m（避開導航網格的邊緣內縮）。 */
const AI_LEDGE_LINKS = (() => {
  const l = AI_TEST_AREA.ledge;
  const cx = (l.min[0] + l.max[0]) / 2;
  const cz = (l.min[1] + l.max[1]) / 2;
  return [
    { id: 'ai-ledge-south', start: [cx, 0, l.max[1] + 1.4] as Vec3Tuple, end: [cx, l.height, l.max[1] - 0.8] as Vec3Tuple, bidirectional: true },
    { id: 'ai-ledge-west', start: [l.min[0] - 1.4, 0, cz] as Vec3Tuple, end: [l.min[0] + 0.8, l.height, cz] as Vec3Tuple, bidirectional: true },
  ];
})();

/** 高塔（x, z, 高度）。 */
const TOWERS: readonly (readonly [number, number, number])[] = [
  [32, -50, TOWER_HEIGHTS[0]],
  [50, -62, TOWER_HEIGHTS[1]],
  [68, -48, TOWER_HEIGHTS[2]],
];
/**
 * Z 字牆板（深坑上方）：左右交錯的可跑牆板，內側牆面 x = -36.5／-31.5（內距 5 m，比長廊窄 1 m），
 * 每片長 9 m、間隔 9.5 m，遠端往中線內傾 tiltDeg（M1-06 依跑牆／蹬牆跳數值調整；原本各向外偏 20°，
 * 蹬牆跳的橫向速度不夠跨到對面）。
 */
export const ZIGZAG = { count: 5, leftFaceX: -36.5, rightFaceX: -31.5, firstZ: -24, spacing: 9.5, length: 9, thickness: 0.6, height: 9, baseY: -2, tiltDeg: 5 } as const;

function buildPrimitives(): LevelPrimitive[] {
  const P: LevelPrimitive[] = [];

  // ── 地板（各區不同底色；中間挖出深坑 x[-46,-22] z[-70,-18]）──
  P.push(
    floor('floor-range', 'range', -80, -46, -80, 80),
    floor('floor-wallrun', 'wallrun', -46, -22, -18, 80),
    floor('floor-pit-end', 'wallrun', -46, -22, -80, -70),
    floor('floor-spawn', 'spawn', -22, 20, 40, 80),
    floor('floor-slide', 'slide', -22, 20, -80, 40),
    floor('floor-climb', 'climb', 20, 80, 50, 80),
    floor('floor-platform', 'trialPlatform', 20, 80, 24, 50),
    floor('floor-arena', 'trialArena', 20, 80, -34, 24),
    floor('floor-tower', 'trialTower', 20, 80, -80, -34),
  );
  // 外牆（高 12 m，可跑牆、可抓鉤）。
  P.push(
    boxMinMax('wall-north', 'trialWall', [-82, -1, -82], [82, 12, -80]),
    boxMinMax('wall-south', 'trialWall', [-82, -1, 80], [82, 12, 82]),
    boxMinMax('wall-west', 'trialWall', [-82, -1, -80], [-80, 12, 80]),
    // 東牆在高塔區留一個通往 Boss 競技場的開口（M3-04：z[-66,-58]、高 7 m，上方門楣）。
    boxMinMax('wall-east', 'trialWall', [80, -1, BOSS_ARENA.entranceZ[1]], [82, 12, 80]),
    boxMinMax('wall-east-n', 'trialWall', [80, -1, -80], [82, 12, BOSS_ARENA.entranceZ[0]]),
    boxMinMax('wall-east-lintel', 'trialWall', [80, 7, BOSS_ARENA.entranceZ[0]], [82, 12, BOSS_ARENA.entranceZ[1]]),
  );
  // 深坑內壁（往下 24 m，看得出深度；無底）。
  P.push(
    boxMinMax('pit-liner-n', 'pit', [-46, -25, -71], [-22, -1, -70]),
    boxMinMax('pit-liner-s', 'pit', [-46, -25, -18], [-22, -1, -17]),
    boxMinMax('pit-liner-w', 'pit', [-47, -25, -70], [-46, -1, -18]),
    boxMinMax('pit-liner-e', 'pit', [-22, -25, -70], [-21, -1, -18]),
  );
  // 坑緣警示條（裝飾，無碰撞）：四邊都有（M2-00 補上東西兩側，亮色地板上一眼看得出危險）。
  P.push(
    boxMinMax('pit-edge-s', 'hazard', [-46, 0, -18.6], [-22, 0.03, -18], { noCollide: true }),
    boxMinMax('pit-edge-n', 'hazard', [-46, 0, -70], [-22, 0.03, -69.4], { noCollide: true }),
    boxMinMax('pit-edge-w', 'hazard', [-46.6, 0, -70], [-46, 0.03, -18], { noCollide: true }),
    boxMinMax('pit-edge-e', 'hazard', [-22, 0, -70], [-21.4, 0.03, -18], { noCollide: true }),
  );

  // ── 出生平台 ──
  P.push(block('spawn-pad', 'spawn', 0, 62, [12, 0.3, 12]));
  P.push(pillar('spawn-board-post-l', 'spawn', -5.5, 46, 0.4, 5), pillar('spawn-board-post-r', 'spawn', 5.5, 46, 0.4, 5));

  // ── 靶場 ──
  const fz = RANGE_FIRING_LINE_Z;
  P.push(
    boxMinMax('range-line-fire', 'trimBrass', [-78, 0, fz - 0.2], [-50, 0.03, fz + 0.2], { noCollide: true }),
    ...RANGE_DISTANCES.map((d) =>
      boxMinMax(`range-line-${d}`, 'trimBrass', [-78, 0, fz - d - 0.15], [-50, 0.03, fz - d + 0.15], { noCollide: true }),
    ),
  );
  P.push(
    block('range-counter-w', 'range', -71, fz + 1, [10, 1.1, 0.6]),
    block('range-counter-e', 'range', -57, fz + 1, [10, 1.1, 0.6]),
    boxMinMax('range-divider', 'range', [-50.5, 0, -42], [-49.5, 4, fz - 2]),
    boxMinMax('range-backstop', 'range', [-80, 0, -46], [-46, 10, -43]),
  );

  // ── 跑牆長廊（長 40 m、高 6 m、內距 6 m）──
  P.push(
    boxMinMax('wallrun-wall-w', 'wallrun', [-38, 0, -10], [-37, 6, 30]),
    boxMinMax('wallrun-wall-e', 'wallrun', [-31, 0, -10], [-30, 6, 30]),
  );
  // ── Z 字牆板（深坑上方，左右交錯、遠端往中線內傾；見 ZIGZAG）──
  const zz = ZIGZAG;
  for (let i = 0; i < zz.count; i++) {
    const left = i % 2 === 0;
    P.push({
      id: `zigzag-${i}`,
      type: 'box',
      material: 'wallrun',
      pos: [left ? zz.leftFaceX - zz.thickness / 2 : zz.rightFaceX + zz.thickness / 2, zz.baseY + zz.height / 2, zz.firstZ - i * zz.spacing],
      size: [zz.thickness, zz.height, zz.length],
      // rot y 為負時遠端（-Z）往 +X 偏：左板往中線內傾用負角度，右板用正角度。
      rot: [0, left ? -zz.tiltDeg : zz.tiltDeg, 0],
    });
  }

  // ── 滑鏟長坡與坡頂平台 ──
  const s = SLIDE_SLOPE;
  P.push({
    id: 'slide-ramp',
    type: 'ramp',
    material: 'slide',
    pos: [s.x, 0, s.lowZ - s.run / 2],
    size: [s.width, s.rise, s.run],
    thickness: 0.6,
  });
  P.push(boxMinMax('slide-deck', 'slide', [s.x - s.width / 2, 0, -56], [s.x + s.width / 2, s.rise, s.lowZ - s.run]));
  // ── 半管（trimesh）──
  const hp = halfPipe({ radius: 5, length: 40, lip: 1.5, lipHeight: 0.5, sink: 0.5, segments: 16 });
  P.push({ id: 'halfpipe', type: 'trimesh', material: 'slide', pos: [9, 0, -25], vertices: hp.vertices, indices: hp.indices, uvs: hp.uvs });

  // ── 攀爬測試牆 ──
  CLIMB_WALL_HEIGHTS.forEach((h, i) => {
    P.push(block(`climb-${h}`, 'climb', 30 + i * 10, 62, [6, h, 2]));
  });

  // ── 浮台群（頂面 y = 3，厚 1 m）──
  P.push({ id: 'platform-ramp', type: 'ramp', material: 'trialPlatform', pos: [26.5, 0, 40], size: [5, PLATFORM_TOP, 8] });
  P.push(boxMinMax('platform-start', 'trialPlatform', [24, PLATFORM_TOP - 1, 30], [29, PLATFORM_TOP, 36]));
  let x = 29;
  PLATFORM_GAPS.forEach((gap, i) => {
    x += gap;
    P.push(boxMinMax(`platform-${i + 1}`, 'trialPlatform', [x, PLATFORM_TOP - 1, 30], [x + 3, PLATFORM_TOP, 36]));
    x += 3;
  });

  // ── 無人機戰區：低掩體、柱子、高牆 ──
  ARENA_COVERS.forEach(([cx, cz, yaw], i) => P.push(block(`arena-cover-${i}`, 'trialCover', cx, cz, [4, 1.2, 1], yaw)));
  P.push(
    pillar('arena-pillar-0', 'trialCover', 46, -16, 2.4, 5),
    pillar('arena-pillar-1', 'trialCover', 58, 6, 2.4, 5),
    pillar('arena-pillar-2', 'trialCover', 34, -4, 2.4, 5),
    pillar('arena-pillar-3', 'trialCover', 70, 6, 2.4, 5),
    block('arena-wall-0', 'trialCover', 52, -30, [10, 4, 1]),
    block('arena-wall-1', 'trialCover', 40, 18, [1, 4, 8]),
  );
  // AI 測試區的跳台（M3-01）。
  const ledge = AI_TEST_AREA.ledge;
  P.push(boxMinMax('ai-ledge', 'trialCover', [ledge.min[0], 0, ledge.min[1]], [ledge.max[0], ledge.height, ledge.max[1]]));

  // ── 高塔（6 × 6 m）與抓鉤練習 ──
  TOWERS.forEach(([tx, tz, h]) => {
    P.push(block(`tower-${h}`, 'trialTower', tx, tz, [6, h, 6]));
    // 塔頂抓鉤柱。
    P.push(pillar(`tower-${h}-anchor`, 'grapple', tx, tz, 0.8, 2.5, h));
  });
  // 塔間懸空抓鉤點（無支撐）。
  P.push(
    block('grapple-float-0', 'grapple', 41, -57, [2, 1, 2], 0, 25),
    block('grapple-float-1', 'grapple', 59, -55, [2, 1, 2], 0, 35),
    block('grapple-float-2', 'grapple', 50, -44, [2, 1, 2], 0, 15),
  );
  P.push(...buildGlowStrips());
  // ── Boss 競技場（M3-04）──
  P.push(...bossArenaPrimitives());
  return P;
}

/** 無碰撞的收邊條（軸對齊）。 */
function strip(id: string, material: LevelMaterialId, min: Vec3Tuple, max: Vec3Tuple): LevelPrimitive {
  return boxMinMax(id, material, min, max, { noCollide: true });
}

/**
 * 邊緣的黃銅收邊（M1-09 的發光條，M6-03、M7-13 改成黃銅；全部 noCollide，不影響移動與抓鉤判定）：
 * 外牆頂與牆腳、跑牆長廊與 Z 字牆板、滑鏟坡、半管、攀爬牆頂緣、浮台、高塔四角、出生平台、跳台與掩體頂。
 */
function buildGlowStrips(): LevelPrimitive[] {
  const P: LevelPrimitive[] = [];
  const t = 0.06; // 突出牆面的厚度
  // 外牆內側：頂緣與牆腳。
  for (const [y0, y1, tag] of [
    [11.72, 11.9, 'top'],
    [0.22, 0.3, 'base'],
  ] as const) {
    P.push(
      strip(`glow-wall-n-${tag}`, 'trimBrass', [-80, y0, -80], [80, y1, -80 + t]),
      strip(`glow-wall-s-${tag}`, 'trimBrass', [-80, y0, 80 - t], [80, y1, 80]),
      strip(`glow-wall-w-${tag}`, 'trimBrass', [-80, y0, -80], [-80 + t, y1, 80]),
      strip(`glow-wall-e-${tag}`, 'trimBrass', [80 - t, y0, tag === 'base' ? BOSS_ARENA.entranceZ[1] : -80], [80, y1, 80]),
      ...(tag === 'base' ? [strip('glow-wall-e-base-n', 'trimBrass', [80 - t, y0, -80], [80, y1, BOSS_ARENA.entranceZ[0]])] : []),
    );
  }
  // 跑牆長廊（內側牆面 x = -37／-31）：頂緣與牆腳。
  for (const [y0, y1, tag] of [
    [5.82, 5.96, 'top'],
    [0.3, 0.38, 'base'],
  ] as const) {
    P.push(
      strip(`glow-wallrun-w-${tag}`, 'trimBrass', [-37, y0, -10], [-37 + t, y1, 30]),
      strip(`glow-wallrun-e-${tag}`, 'trimBrass', [-31 - t, y0, -10], [-31, y1, 30]),
    );
  }
  // Z 字牆板：包住頂緣的細條（與牆板同旋轉）。
  const zz = ZIGZAG;
  for (let i = 0; i < zz.count; i++) {
    const left = i % 2 === 0;
    const x = left ? zz.leftFaceX - zz.thickness / 2 : zz.rightFaceX + zz.thickness / 2;
    P.push({
      id: `glow-zigzag-${i}`,
      type: 'box',
      material: 'trimBrass',
      pos: [x, zz.baseY + zz.height - 0.05, zz.firstZ - i * zz.spacing],
      size: [zz.thickness + 0.04, 0.12, zz.length + 0.02],
      rot: [0, left ? -zz.tiltDeg : zz.tiltDeg, 0],
      flags: { noCollide: true },
    });
  }
  // 滑鏟長坡：兩側邊緣（貼在坡面上的薄坡板）與坡頂平台前緣。
  const s = SLIDE_SLOPE;
  for (const side of [-1, 1] as const) {
    P.push({
      id: `glow-slide-${side < 0 ? 'w' : 'e'}`,
      type: 'ramp',
      material: 'trimBrass',
      pos: [s.x + side * (s.width / 2 - 0.08), 0.03, s.lowZ - s.run / 2],
      size: [0.16, s.rise, s.run],
      thickness: 0.06,
      flags: { noCollide: true },
    });
  }
  P.push(strip('glow-slide-deck', 'trimBrass', [s.x - s.width / 2, s.rise, s.lowZ - s.run - 0.16], [s.x + s.width / 2, s.rise + 0.03, s.lowZ - s.run]));
  // 半管：兩側唇緣的內緣（x = 9 ± 5，高 5.5 m）。
  for (const side of [-1, 1] as const) {
    const x0 = side < 0 ? 9 - 5 - 0.14 : 9 + 5;
    P.push(strip(`glow-halfpipe-${side < 0 ? 'w' : 'e'}`, 'trimBrass', [x0, 5.5, -45], [x0 + 0.14, 5.53, -5]));
  }
  // 攀爬測試牆：南側（面向出生點）的頂緣，標出可攀的邊緣。
  CLIMB_WALL_HEIGHTS.forEach((h, i) => {
    const cx = 30 + i * 10;
    P.push(strip(`glow-climb-${h}`, 'trimBrass', [cx - 3, h - 0.1, 63], [cx + 3, h + 0.01, 63 + t]));
  });
  // 浮台：南北兩側的上緣。
  const plat = (id: string, x0: number, x1: number): void => {
    P.push(
      strip(`glow-${id}-s`, 'trimBrass', [x0, PLATFORM_TOP - 0.1, 36], [x1, PLATFORM_TOP + 0.01, 36 + t]),
      strip(`glow-${id}-n`, 'trimBrass', [x0, PLATFORM_TOP - 0.1, 30 - t], [x1, PLATFORM_TOP + 0.01, 30]),
    );
  };
  plat('platform-start', 24, 29);
  let px = 29;
  PLATFORM_GAPS.forEach((gap, i) => {
    px += gap;
    plat(`platform-${i + 1}`, px, px + 3);
    px += 3;
  });
  // 高塔四角的垂直收邊。
  for (const [tx, tz, h] of TOWERS) {
    for (const [cx, cz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const x = tx + cx * 3;
      const z = tz + cz * 3;
      P.push(strip(`glow-tower-${h}-${cx}${cz}`, 'trimBrass', [x - 0.08, 0, z - 0.08], [x + 0.08, h, z + 0.08]));
    }
  }
  // 出生平台外緣（平台 12 × 12、高 0.3）。
  P.push(
    strip('glow-spawn-s', 'trimBrass', [-6, 0.22, 68], [6, 0.31, 68 + t]),
    strip('glow-spawn-n', 'trimBrass', [-6, 0.22, 56 - t], [6, 0.31, 56]),
    strip('glow-spawn-w', 'trimBrass', [-6 - t, 0.22, 56], [-6, 0.31, 68]),
    strip('glow-spawn-e', 'trimBrass', [6, 0.22, 56], [6 + t, 0.31, 68]),
  );
  // AI 測試區跳台的頂緣：南、西兩側有跳躍連結。
  const ledge = AI_TEST_AREA.ledge;
  P.push(
    strip('glow-ai-ledge-s', 'trimBrass', [ledge.min[0], ledge.height - 0.1, ledge.max[1]], [ledge.max[0], ledge.height + 0.01, ledge.max[1] + t]),
    strip('glow-ai-ledge-w', 'trimBrass', [ledge.min[0] - t, ledge.height - 0.1, ledge.min[1]], [ledge.min[0], ledge.height + 0.01, ledge.max[1]]),
  );
  // 戰區掩體頂緣（與掩體同旋轉）。
  ARENA_COVERS.forEach(([cx, cz, yaw], i) => {
    P.push({
      id: `glow-cover-${i}`,
      type: 'box',
      material: 'trimBrass',
      pos: [cx, 1.2 - 0.03, cz],
      size: [4.04, 0.08, 1.04],
      ...(yaw ? { rot: [0, yaw, 0] as Vec3Tuple } : {}),
      flags: { noCollide: true },
    });
  });
  return P;
}

function buildLabels(): LevelLabel[] {
  const fz = RANGE_FIRING_LINE_Z;
  const L: LevelLabel[] = [
    { text: '碎晶航跡 SHARDWAKE', sub: '疾行者訓練場', pos: [0, 6, 46], yaw: 0, height: 1.4, color: 0xeadfc8 },
    { text: '靶場', sub: '10／25／50／75 m', pos: [RANGE_LANE_X, 7, fz + 4], yaw: 0, height: 1.4 },
    { text: '射擊線', pos: [-75, 1.4, fz - 0.5], yaw: 0, height: 0.6, color: 0xe8b070 },
    ...RANGE_DISTANCES.map(
      (d): LevelLabel => ({ text: `${d} m`, pos: [-75, 1.4, fz - d], yaw: 0, height: 0.8, color: 0xe8b070 }),
    ),
    { text: '跑牆長廊', sub: '長 40 m・高 6 m', pos: [-34, 10.4, 31], yaw: 0, height: 1.2 },
    { text: 'Z 字牆板', sub: '下方深坑：掉落會回到檢查點', pos: [-34, 8, -16], yaw: 0, height: 1.2 },
    { text: '滑鏟長坡', sub: '15°・40 m', pos: [SLIDE_SLOPE.x, 9, -5.5], yaw: 0, height: 1.1 },
    { text: '半管', sub: '半徑 5 m', pos: [9, 8, -3], yaw: 0, height: 1.1 },
    { text: '攀爬測試牆', pos: [50, 7.5, 62], yaw: 0, height: 1.2 },
    { text: '識別教學', sub: '走近看說明', pos: [-15.9, 3.2, 62], yaw: 90, height: 0.45 },
    { text: '測試寶箱', sub: '按 E 開啟・20 秒後重置', pos: [15, 3.2, 62], yaw: -90, height: 0.45 },
    ...CLIMB_WALL_HEIGHTS.map(
      (h, i): LevelLabel => ({ text: `${h.toFixed(1)} m`, pos: [30 + i * 10, h + 0.9, 63.2], yaw: 0, height: 0.7 }),
    ),
    { text: '浮台群', sub: '間距 4／7／10／14 m（二段跳或 Dash）', pos: [50, 9, 33], yaw: 0, height: 1.2 },
    { text: '無人機戰區', sub: 'AI 測試區：調參面板「AI」生成敵人', pos: [50, 7, 23], yaw: 0, height: 1.4 },
    { text: '跳台', sub: '跳躍連結（南、西）', pos: [63, 3.6, -11.9], yaw: 0, height: 0.6, color: 0xe8b070 },
    { text: '高塔', sub: '20／30／40 m・頂端抓鉤練習', pos: [50, 7, -35], yaw: 0, height: 1.3 },
    // 中央廣場的方向指示（面向出生平台）。
    { text: '◀ 跑牆長廊・靶場', pos: [-14, 3.2, 30], yaw: 30, height: 0.8, color: 0xa8cfca },
    { text: '滑鏟長坡・半管 ▲', pos: [0, 3.6, 26], yaw: 0, height: 0.8, color: 0xeadfc8 },
    { text: '戰區・浮台・高塔 ▶', pos: [14, 3.2, 30], yaw: -30, height: 0.8, color: 0xe8b070 },
    ...bossArenaLabels(),
  ];
  let x = 29;
  PLATFORM_GAPS.forEach((gap) => {
    x += gap;
    L.push({ text: `${gap} m`, pos: [x + 1.5, PLATFORM_TOP + 1.6, 36.2], yaw: 0, height: 0.7 });
    x += 3;
  });
  ([
    [32, -50, TOWER_HEIGHTS[0]],
    [50, -62, TOWER_HEIGHTS[1]],
    [68, -48, TOWER_HEIGHTS[2]],
  ] as const).forEach(([tx, tz, h]) => L.push({ text: `${h} m`, pos: [tx, 8.6, tz + 3.1], yaw: 0, height: 0.9 }));
  return L;
}

/** 各分區（傳送、計時賽、無人機戰區使用）。zoneAt 取第一個符合者，所以塔頂排在高塔前面。 */
export const TRAINING_ZONES: readonly Zone[] = [
  { id: 'spawn', name: '出生平台', pos: [-1, 10, 60], size: [42, 24, 40], spawn: { pos: [0, 0.3, 62], yaw: 0 } },
  { id: 'hub', name: '中央廣場', pos: [-1, 10, 20], size: [42, 24, 40], spawn: { pos: [0, 0, 22], yaw: 0 } },
  { id: 'range', name: '靶場', pos: [-63, 10, 2], size: [34, 24, 96], event: 'range:enter', spawn: { pos: [RANGE_LANE_X, 0, 44], yaw: 0 } },
  { id: 'wallrun', name: '跑牆長廊', pos: [-34, 10, 13], size: [24, 24, 54], spawn: { pos: [-34, 0, 36], yaw: 0 } },
  { id: 'zigzag', name: 'Z 字牆板與深坑', pos: [-34, 0, -47], size: [24, 60, 66], spawn: { pos: [-34, 0, -15], yaw: 0 } },
  { id: 'slide', name: '滑鏟長坡', pos: [-11, 12, -40], size: [22, 26, 80], spawn: { pos: [SLIDE_SLOPE.x, SLIDE_SLOPE.rise, -50], yaw: 180 } },
  { id: 'halfpipe', name: '半管', pos: [10, 12, -40], size: [20, 26, 80], spawn: { pos: [9, 0, -1], yaw: 0 } },
  { id: 'climb', name: '攀爬測試牆', pos: [50, 10, 65], size: [60, 24, 30], spawn: { pos: [50, 0, 70], yaw: 0 } },
  { id: 'platforms', name: '浮台群', pos: [50, 10, 37], size: [60, 24, 26], spawn: { pos: [26.5, 0, 46], yaw: 0 } },
  { id: 'arena', name: '無人機戰區', pos: [50, 15, -5], size: [60, 34, 58], event: 'arena:enter', spawn: { pos: [50, 0, 22], yaw: 0 } },
  { id: 'tower-top', name: '塔頂抓鉤區', pos: [50, 35, -57], size: [60, 32, 46], event: 'grapple:enter', spawn: { pos: [32, TOWER_HEIGHTS[0], -51], yaw: 0 } },
  { id: 'towers', name: '高塔', pos: [50, 8.5, -57], size: [60, 21, 46], spawn: { pos: [50, 0, -38], yaw: 0 } },
  BOSS_ZONE,
];

/** 重生檢查點（每區一個）與跑酷路線（course 'parkour'，M1-15 計時賽使用）。 */
export const TRAINING_CHECKPOINTS: readonly Checkpoint[] = [
  { id: 'cp-spawn', pos: [0, 0.3, 62], yaw: 0 },
  { id: 'cp-hub', pos: [0, 0, 22], yaw: 0 },
  { id: 'cp-range', pos: [RANGE_LANE_X, 0, 44], yaw: 0 },
  { id: 'cp-wallrun', pos: [-34, 0, 36], yaw: 0 },
  { id: 'cp-pit', pos: [-34, 0, -15], yaw: 0 },
  { id: 'cp-slide', pos: [SLIDE_SLOPE.x, SLIDE_SLOPE.rise, -50], yaw: 180 },
  { id: 'cp-halfpipe', pos: [9, 0, -1], yaw: 0 },
  { id: 'cp-climb', pos: [50, 0, 70], yaw: 0 },
  { id: 'cp-platforms', pos: [26.5, 0, 46], yaw: 0 },
  { id: 'cp-arena', pos: [50, 0, 22], yaw: 0 },
  { id: 'cp-towers', pos: [50, 0, -38], yaw: 0 },
  BOSS_CHECKPOINT,
  // 跑酷路線（M1-15 定案；pos 為環的中心）：出生平台 → 跑牆長廊（南進北出）→ Z 字牆板越過深坑 → 沿北側往東 →
  // 抓鉤上 20 m 高塔 → 跳下進半管北端 → 半管滑到南端 → 浮台群（起點台到最後一台）→ 攀爬牆前的終點。
  // 原本的「坡頂 → 滑下」要先跑上 40 m 長坡（坡頂平台沒有其他上去的方法），改成半管段；yaw 只是重生面向，環的朝向依前後檢查點決定。
  ...(
    [
      ['start', [0, 1.5, 52], 0],
      ['wallrun-in', [-34, 2.5, 29], 0],
      ['wallrun-out', [-34, 2.5, -9], 0],
      ['zigzag-out', [-34, 2.5, -73], -90],
      ['tower-20', [30.5, TOWER_HEIGHTS[0] + 2, -50], 90],
      ['halfpipe-in', [9, 2, -44], 180],
      ['halfpipe-out', [9, 2, -6], 180],
      ['platform-start', [26.5, PLATFORM_TOP + 1.5, 33], -90],
      ['platform-end', [74.5, PLATFORM_TOP + 1.5, 33], 180],
      ['finish', [50, 1.5, 56], 0],
    ] as const
  ).map(
    ([id, pos, yaw], order): Checkpoint => ({
      id: `parkour-${id}`,
      pos,
      yaw,
      radius: 3,
      course: 'parkour',
      order,
      respawn: false,
    }),
  ),
];

/** 跑酷計時賽（M1-15）：路線 id、名稱、各檢查點顯示名稱與重來位置（出生平台上、起點門南方 8 m，面向北）。 */
export const PARKOUR_COURSE = {
  id: 'parkour',
  name: '跑酷計時賽',
  restart: { pos: [0, 0.3, 60] as Vec3Tuple, yaw: 0 },
  labels: {
    'parkour-start': '起點',
    'parkour-wallrun-in': '跑牆長廊',
    'parkour-wallrun-out': '長廊出口',
    'parkour-zigzag-out': 'Z 字牆板',
    'parkour-tower-20': '20 m 塔頂',
    'parkour-halfpipe-in': '半管入口',
    'parkour-halfpipe-out': '半管出口',
    'parkour-platform-start': '浮台起點',
    'parkour-platform-end': '浮台終點',
    'parkour-finish': '終點',
  } as Readonly<Record<string, string>>,
} as const;

export function createTrainingGroundData(): LevelData {
  return {
    id: TRAINING_GROUND_ID,
    name: '訓練場',
    version: 1,
    primitives: buildPrimitives(),
    spawnPoints: [{ id: 'spawn', pos: [0, 0.3, 62], yaw: 0 }],
    checkpoints: TRAINING_CHECKPOINTS,
    killVolumes: [{ id: 'void', pos: [0, KILL_Y - 30, 0], size: [400, 60, 400] }],
    zones: TRAINING_ZONES,
    labels: buildLabels(),
    navLinks: AI_LEDGE_LINKS,
    decor: [...trainingDecor(), ...arenaDecor('skyCity', { theme: 'trial', room: 1 })],
  };
}

/** 訓練場關卡。 */
export class TrainingGround extends DataLevel {
  constructor() {
    super(createTrainingGroundData());
  }
}
