// 扭曲的持續來源（M7-03）：奇點手雷、時間緩流的畫面邊緣、軌道打擊的落點、熔融表面上方的熱氣。每畫面由 DistortionField 呼叫。
import type { DistortionField } from '@/fx/Distortion';
import type { GrenadeSystem } from '@/grenades/GrenadeSystem';
import type { MoltenZone } from '@/hazards/forgeMarkers';
import type { OverdriveSystem } from '@/overdrive/OverdriveSystem';
import type { Vec3Like } from '@/physics/Physics';

export const DISTORTION_SOURCES = {
  /** 熱氣：最多幾塊、距離（m）、一塊的寬（m）、高度（m）、強度。 */
  heatCells: 12,
  heatRange: 38,
  heatCell: 5,
  heatHeight: 2.6,
  heatStrength: 0.2,
  /** 奇點：半徑相對於拉扯範圍的比例、強度。 */
  lensScale: 0.55,
  lensStrength: 0.85,
  /** 時間緩流的畫面邊緣。 */
  slowStrength: 0.55,
  /** 軌道打擊：落點的衝擊環。 */
  strikeRadius: 6,
  strikeStrength: 0.9,
};

export interface DistortionSourceDeps {
  camera: { readonly position: Readonly<Vec3Like> };
  grenades: Pick<GrenadeSystem, 'pool'>;
  overdrive: Pick<OverdriveSystem, 'active' | 'current' | 'elapsed' | 'duration' | 'shells' | 'shellCount'>;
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
  let lastShells = 0;
  const p = { x: 0, y: 0, z: 0 };
  return field.addSource((f) => {
    d.grenades.pool.forEachActive((g) => {
      if (g.state !== 'field') return;
      p.x = g.position.x;
      p.y = g.position.y + 0.55;
      p.z = g.position.z;
      f.lens(p, Math.max(1.5, g.fieldRadius * cfg.lensScale), cfg.lensStrength * Math.min(1, g.timer * 4));
    });
    const o = d.overdrive;
    if (o.active && o.current.kind === 'slow') {
      const edge = Math.min(1, o.elapsed * 3, Math.max(0, o.duration - o.elapsed) * 2);
      f.border(cfg.slowStrength * edge);
    }
    // 軌道打擊：每一發落下的那個畫面加一個衝擊環。
    let landed = 0;
    if (o.active && o.current.kind === 'strike') {
      for (let i = 0; i < o.shellCount; i++) {
        const s = o.shells[i]!;
        if (o.elapsed < s.at) continue;
        landed++;
        if (landed > lastShells) f.pulse(s.position, cfg.strikeRadius, cfg.strikeStrength, 0.5);
      }
    }
    lastShells = landed;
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
