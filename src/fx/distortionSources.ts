// 扭曲的持續來源（M7-03）：熔融表面上方的熱氣。每畫面由 DistortionField 呼叫。手雷與超載的扭曲寫在各自的特效配方裡（M7-07）。
import type { DistortionField } from '@/fx/Distortion';
import type { MoltenZone } from '@/hazards/forgeMarkers';
import type { Vec3Like } from '@/physics/Physics';

export const DISTORTION_SOURCES = {
  /** 熱氣：最多幾塊、距離（m）、一塊的寬（m）、高度（m）、強度。 */
  heatCells: 12,
  heatRange: 38,
  heatCell: 5,
  heatHeight: 2.6,
  heatStrength: 0.2,
};

export interface DistortionSourceDeps {
  camera: { readonly position: Readonly<Vec3Like> };
  /** 目前關卡的熔融地面。 */
  molten: () => readonly MoltenZone[];
}

/** 把熔融地面切成固定大小的格子（中心與半寬；純函式）。 */
export function heatCells(zones: readonly MoltenZone[], cell = DISTORTION_SOURCES.heatCell): { x: number; y: number; z: number; half: number }[] {
  const out: { x: number; y: number; z: number; half: number }[] = [];
  for (const z of zones) {
    const nx = Math.max(1, Math.round(z.size[0] / cell));
    const nz = Math.max(1, Math.round(z.size[2] / cell));
    const sx = z.size[0] / nx;
    const sz = z.size[2] / nz;
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) out.push({ x: z.pos[0] + (i + 0.5 - nx / 2) * sx, y: z.pos[1], z: z.pos[2] + (j + 0.5 - nz / 2) * sz, half: Math.max(sx, sz) * 0.55 });
  }
  return out;
}

/** 註冊全部來源；回傳取消函式。 */
export function bindDistortionSources(field: DistortionField, d: DistortionSourceDeps, cfg = DISTORTION_SOURCES): () => void {
  let zones: readonly MoltenZone[] | null = null;
  let cells: ReturnType<typeof heatCells> = [];
  const nearest: { cell: (typeof cells)[number]; d2: number }[] = [];
  return field.addSource((f) => {
    const z = d.molten();
    if (z !== zones) {
      zones = z;
      cells = heatCells(z);
    }
    if (cells.length === 0) return;
    const c = d.camera.position;
    nearest.length = 0;
    for (const cell of cells) {
      const d2 = (cell.x - c.x) ** 2 + (cell.y - c.y) ** 2 + (cell.z - c.z) ** 2;
      if (d2 < cfg.heatRange ** 2) nearest.push({ cell, d2 });
    }
    nearest.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < Math.min(cfg.heatCells, nearest.length); i++) {
      const n = nearest[i]!;
      f.heat(n.cell, n.cell.half, cfg.heatHeight, cfg.heatStrength * Math.min(1, (1 - Math.sqrt(n.d2) / cfg.heatRange) * 3));
    }
  });
}
