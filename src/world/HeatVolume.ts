// 熱光（M7-11）：熔融、爐口、火盆與發光的冰照亮附近的牆、柱與掩體——沒有真的燈。
// 關卡載入時把光源畫進環境光遮蔽的同一張 3D 貼圖（OcclusionVolume 的 G、B、A ＝ 光來的方向 × 強度），表面著色器原本就取樣一次，不多一次取樣，也不多一個著色器程式。
// - 強度依距離衰減，再沿實心格步進：牆後面照不到。純函式，不依賴渲染器，可測試。
// - 只作用在場景表面；敵人與槍模不吃熱光，輪廓維持清楚。顏色與強度由 SURFACE_SHARED.swHeat 控制（面板「熔爐工區/熱光」），全部是 0 時完全不計算。
import type { MoltenZone } from '@/hazards/forgeMarkers';
import type { RuinSlot } from '@/world/ruins/mesh';
import type { DecorGlow } from '@/world/ruins/RuinDecor';

/** 一個光源：水平的長方形（中心、半寬、半深）、照得到多遠（m）與強度。 */
export interface HeatSource {
  pos: readonly [number, number, number];
  hx: number;
  hy: number;
  hz: number;
  range: number;
  strength: number;
}

export interface HeatLook {
  color: number;
  /** 照度（乘上體積裡的 0–1）。 */
  intensity: number;
  /** 碰得到的熔融：範圍（m）與強度。 */
  zone: { range: number; strength: number };
  /** 構件裡發光的部分（molten 槽）：爐口、熔流、火盆；範圍隨大小在 min–max 之間。 */
  glow: { min: number; max: number; strength: number };
  /** 多算哪些材質槽（預設只有 molten）與最小的面積（m²，預設 0.15）。 */
  slots?: readonly RuinSlot[];
  minArea?: number;
}

/** 有熱光的生態區（或 LevelData.heat 指定的）；沒有列的不計算（貼圖維持單通道）。 */
export const HEAT_LOOKS: Readonly<Record<string, HeatLook>> = {
  forgeWorks: { color: 0xff9a62, intensity: 5, zone: { range: 6.5, strength: 1 }, glow: { min: 3, max: 7, strength: 0.75 } },
  // 冰封陵寢：封著東西的冰照在旁邊的雪與石頭上（M7-10 留下的「冰的內光」）。
  coolantCore: { color: 0x8fc4dc, intensity: 1, zone: { range: 0, strength: 0 }, glow: { min: 2.5, max: 5, strength: 0.6 } },
  // 聖林：樹心、種子燈與眼角的樹脂照在旁邊的樹皮與石頭上（M7-12）。
  domeGarden: { color: 0xf2d28a, intensity: 1.7, zone: { range: 0, strength: 0 }, glow: { min: 2.5, max: 6.5, strength: 0.75 } },
  // 錨點站：燈串、吊燈、火盆與鍛爐照在人身邊的石頭與木頭上（M7-13）。
  station: { color: 0xffb070, intensity: 2.6, zone: { range: 0, strength: 0 }, glow: { min: 3.2, max: 6.5, strength: 0.8 }, slots: ['molten', 'lamp'], minArea: 0.02 },
};

/** 這一關用哪一組熱光：LevelData.heat 優先，其次生態區。 */
export const heatKey = (data: Readonly<{ biome?: string | undefined; heat?: string }> | null): string => data?.heat ?? data?.biome ?? '';

export const HEAT_CONFIG = {
  /** 1 = 開、0 = 關；忽明忽暗的幅度與速度（Hz）。 */
  strength: 1,
  flicker: 0.05,
  flickerRate: 0.35,
};

/** 這一關的光源：熔融地面與構件裡發光的部分。 */
export function heatSources(data: Readonly<{ biome?: string | undefined; heat?: string; moltenZones?: readonly Pick<MoltenZone, 'pos' | 'size'>[] }>, glows: readonly DecorGlow[]): HeatSource[] {
  const look = HEAT_LOOKS[heatKey(data)];
  if (!look) return [];
  const out: HeatSource[] = [];
  if (look.zone.strength > 0) for (const z of data.moltenZones ?? []) out.push({ pos: [z.pos[0], z.pos[1] + 0.05, z.pos[2]], hx: z.size[0] / 2, hy: 0, hz: z.size[2] / 2, range: look.zone.range, strength: look.zone.strength });
  for (const g of glows) {
    const [w, h, d] = [g.max[0] - g.min[0], g.max[1] - g.min[1], g.max[2] - g.min[2]];
    // 面積越大照得越遠；一扇小爐門約 3 m、整面熔流 7 m。
    const area = Math.max(w * h, h * d, w * d);
    if (area < (look.minArea ?? 0.15)) continue;
    out.push({
      pos: [(g.min[0] + g.max[0]) / 2, (g.min[1] + g.max[1]) / 2, (g.min[2] + g.max[2]) / 2],
      hx: w / 2, hy: h / 2, hz: d / 2,
      range: Math.min(look.glow.max, look.glow.min + Math.sqrt(area) * 0.6),
      strength: look.glow.strength * Math.min(1, 0.35 + area / 6),
    });
  }
  return out;
}

export interface HeatGrid {
  nx: number;
  ny: number;
  nz: number;
  min: readonly [number, number, number];
  cell: readonly [number, number, number];
}

/** 把光源畫進體積：data 每格 4 個位元組，寫入第 2–4 個（128 + 127 × 方向 × 強度）。solid = 每格的實心比例。 */
export function writeHeat(data: Uint8Array, g: HeatGrid, solid: Float32Array, sources: readonly HeatSource[]): void {
  const n = g.nx * g.ny * g.nz;
  const L = new Float32Array(n * 3);
  const [cx, cy, cz] = g.cell;
  const at = (x: number, y: number, z: number): number => x + g.nx * (y + g.ny * z);
  for (const s of sources) {
    const lo = [s.pos[0] - s.hx, s.pos[1] - s.hy, s.pos[2] - s.hz] as const;
    const hi = [s.pos[0] + s.hx, s.pos[1] + s.hy, s.pos[2] + s.hz] as const;
    const from = (v: number, i: 0 | 1 | 2, m: number): number => Math.min(m - 1, Math.max(0, Math.floor((v - g.min[i]) / g.cell[i])));
    const [x0, x1] = [from(lo[0] - s.range, 0, g.nx), from(hi[0] + s.range, 0, g.nx)];
    const [y0, y1] = [from(lo[1] - s.range, 1, g.ny), from(hi[1] + s.range, 1, g.ny)];
    const [z0, z1] = [from(lo[2] - s.range, 2, g.nz), from(hi[2] + s.range, 2, g.nz)];
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = at(x, y, z);
      const px = g.min[0] + (x + 0.5) * cx;
      const py = g.min[1] + (y + 0.5) * cy;
      const pz = g.min[2] + (z + 0.5) * cz;
      const qx = Math.min(hi[0], Math.max(lo[0], px));
      const qy = Math.min(hi[1], Math.max(lo[1], py));
      const qz = Math.min(hi[2], Math.max(lo[2], pz));
      const d = Math.hypot(qx - px, qy - py, qz - pz);
      if (d >= s.range) continue;
      // 沿著光走回去：碰到實心格就變暗（自己與光源那一格不算）。
      const steps = Math.ceil(d / 1.1);
      let open = 1;
      for (let k = 1; k < steps && open > 0.05; k++) {
        const t = k / steps;
        const j = at(from(px + (qx - px) * t, 0, g.nx), from(py + (qy - py) * t, 1, g.ny), from(pz + (qz - pz) * t, 2, g.nz));
        if (j !== i) open *= 1 - solid[j]!;
      }
      if (open <= 0.05) continue;
      // 方向在最近點與中心之間：大面積的光不會只從邊緣來。
      const dx = qx + (s.pos[0] - qx) * 0.35 - px;
      const dy = qy + (s.pos[1] - qy) * 0.35 - py;
      const dz = qz + (s.pos[2] - qz) * 0.35 - pz;
      const l = Math.hypot(dx, dy, dz);
      const f = (1 - d / s.range) ** 2 * s.strength * open;
      if (l < 1e-3) {
        L[i * 3 + 1] = L[i * 3 + 1]! - f;
        continue;
      }
      L[i * 3] = L[i * 3]! + (dx / l) * f;
      L[i * 3 + 1] = L[i * 3 + 1]! + (dy / l) * f;
      L[i * 3 + 2] = L[i * 3 + 2]! + (dz / l) * f;
    }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(L[i * 3]!, L[i * 3 + 1]!, L[i * 3 + 2]!);
    const k = l > 1 ? 1 / l : 1;
    for (let c = 0; c < 3; c++) data[i * 4 + 1 + c] = Math.round(128 + L[i * 3 + c]! * k * 127);
  }
}
