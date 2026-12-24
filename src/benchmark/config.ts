// 效能測試（M7-02）的設定資料：場景、鏡頭路徑、時間與建議文字的門檻。
// 場景定案後不要改位置與內容，否則和之前（包含使用者電腦）的結果不能比較；要量新的東西就加新的場景。
import type { TravelTarget } from '@/hub/SceneFlow';

/** 路徑上的一點：t 秒時腳底在 pos、看向 look（世界座標，中間線性內插）。 */
export interface PathPoint {
  readonly t: number;
  readonly pos: readonly [number, number, number];
  readonly look: readonly [number, number, number];
}

export interface BenchmarkScene {
  readonly id: string;
  /** 結果卡上的名稱。 */
  readonly name: string;
  readonly target: TravelTarget;
  readonly path: readonly PathPoint[];
  /** 遭遇戰（固定種子）；seconds：先快轉幾秒，讓敵人都進場。 */
  readonly encounter?: { readonly id: string; readonly difficulty: number; readonly seed: number; readonly seconds: number };
  /** 守門者：直接進入第三階段（狂暴），場地攻擊與追蹤飛彈一結束就再施放。 */
  readonly boss?: { readonly difficulty: number };
  /** 開火節奏（秒）；省略 = 不開火。 */
  readonly fire?: { readonly on: number; readonly off: number };
}

export interface BenchmarkConfig {
  /** 每一段：預熱、錄製的秒數。 */
  warm: number;
  record: number;
  /** 沒有 GPU 計時器時另外錄幾秒「同步量測」。 */
  sync: number;
  /** 超過幾毫秒算一次卡頓。 */
  hitchMs: number;
  /** GPU 平均占更新間隔的比例：低於 raise 可以再往上，高於 lower 建議降一級。 */
  raiseBelow: number;
  lowerAbove: number;
  /** 離路徑超過幾公尺就直接拉回（被擋住或推開時）。 */
  maxDrift: number;
}

export const BENCHMARK_CONFIG: BenchmarkConfig = {
  warm: 2,
  record: 8,
  sync: 2,
  hitchMs: 50,
  raiseBelow: 0.75,
  lowerAbove: 0.95,
  maxDrift: 2.5,
};

export const BENCHMARK_SCENES: readonly BenchmarkScene[] = [
  {
    id: 'plaza',
    name: '天穹廣場',
    target: 'room:city-plaza',
    path: [
      { t: 0, pos: [0, 0, 24], look: [0, 6, 0] },
      { t: 5, pos: [9, 0, 22], look: [-4, 7, -10] },
      { t: 10, pos: [15, 0, 17], look: [-12, 6, -8] },
    ],
  },
  {
    id: 'reactor',
    name: '主冷卻機房',
    target: 'room:cool-reactor',
    path: [
      // 南機台上（高 3 m），看著中央槽道與北側夾層。
      { t: 0, pos: [16, 3, 7.6], look: [-6, 2, -5] },
      { t: 5, pos: [10, 3, 7.4], look: [-10, 3, -8] },
      { t: 10, pos: [3, 3, 7.6], look: [-6, 4, -12] },
    ],
    encounter: { id: 'siege', difficulty: 3, seed: 7, seconds: 14 },
    fire: { on: 1.2, off: 0.8 },
  },
  {
    id: 'crucible',
    name: '坩堝大廳',
    target: 'room:forge-crucible',
    path: [
      { t: 0, pos: [0, 0, 24], look: [0, 6, 0] },
      { t: 5, pos: [-3, 0, 21], look: [6, 6, -6] },
      { t: 10, pos: [3, 0, 18], look: [-6, 7, -6] },
    ],
  },
  {
    id: 'grove',
    name: '大樹穹頂',
    target: 'room:dome-grove',
    path: [
      { t: 0, pos: [0, 0, 24], look: [0, 8, 0] },
      { t: 5, pos: [6, 0, 22], look: [-4, 9, -6] },
      { t: 10, pos: [11, 0, 18], look: [-8, 8, -6] },
    ],
  },
  {
    id: 'gatekeeper',
    name: '守門者第三階段',
    target: 'training',
    path: [
      { t: 0, pos: [105, 0, -62], look: [124, 7, -62] },
      { t: 5, pos: [106, 0, -56], look: [124, 7, -62] },
      { t: 10, pos: [106, 0, -66], look: [124, 7, -62] },
    ],
    boss: { difficulty: 3 },
    fire: { on: 1.2, off: 0.8 },
  },
];

/** 路徑在 t 秒的位置與視角（弧度；yaw 0 朝 −z、往左為正）；超出範圍時停在兩端。寫入 out，不配置記憶體。 */
export interface PathPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export function samplePath(path: readonly PathPoint[], t: number, eyeHeight: number, out: PathPose): PathPose {
  let i = 0;
  while (i < path.length - 2 && t > path[i + 1]!.t) i++;
  const a = path[i]!;
  const b = path[Math.min(i + 1, path.length - 1)]!;
  const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
  const mix = (p: number, q: number): number => p + (q - p) * k;
  out.x = mix(a.pos[0], b.pos[0]);
  out.y = mix(a.pos[1], b.pos[1]);
  out.z = mix(a.pos[2], b.pos[2]);
  const dx = mix(a.look[0], b.look[0]) - out.x;
  const dy = mix(a.look[1], b.look[1]) - (out.y + eyeHeight);
  const dz = mix(a.look[2], b.look[2]) - out.z;
  out.yaw = Math.atan2(-dx, -dz);
  out.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  return out;
}
