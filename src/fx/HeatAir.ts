// 熔爐工區的空氣（M7-11）：熔融上方的餘燼與低矮的黑煙。只在有熔融資料的熔爐工區關卡啟用；全部走特效工具箱的 P3（預算不足時最先停），不影響玩法。
// 熱氣的扭曲在 fx/distortionSources.ts（只在熔融上方 2 m 內）。只跟著最近的幾塊熔融，走遠了就收掉。
import type { GameSystem } from '@/core/Game';
import type { ParamSpec } from '@/debug/DebugPanel';
import { fogSpots } from '@/fx/ColdAir';
import { HEAT_SCALE } from '@/fx/recipes/heatAir';
import type { VfxHandle, VfxPlayOptions } from '@/fx/vfx/VfxSystem';
import type { MoltenZone } from '@/hazards/forgeMarkers';
import type { Vec3Like } from '@/physics/Physics';

export interface HeatAirConfig {
  enabled: boolean;
  /** 同時最多幾團、多近才出現（m）。 */
  spots: number;
  range: number;
  /** 黑煙要不要（餘燼一律有）。 */
  soot: boolean;
}
export const HEAT_AIR_CONFIG: HeatAirConfig = { enabled: true, spots: 4, range: 26, soot: true };
export const HEAT_AIR_PANEL: Partial<Record<keyof HeatAirConfig, ParamSpec>> = {
  enabled: { label: '啟用' },
  spots: { label: '餘燼與黑煙上限', min: 0, max: 8, step: 1 },
  range: { label: '距離 m', min: 6, max: 60, step: 1 },
  soot: { label: '黑煙' },
};

export interface HeatAirPorts {
  play: (id: string, o: Readonly<VfxPlayOptions>) => VfxHandle;
  /** 玩家的腳底；沒有玩家（選單）時為 null。 */
  feet: () => Readonly<Vec3Like> | null;
  config?: HeatAirConfig;
}

export class HeatAir implements GameSystem {
  readonly name = 'heatAir';
  readonly order = 907;
  readonly config: HeatAirConfig;
  private places: Vec3Like[] = [];
  private readonly live = new Map<number, VfxHandle[]>();
  private wait = 0;

  constructor(private readonly o: HeatAirPorts) {
    this.config = o.config ?? HEAT_AIR_CONFIG;
  }

  get count(): number {
    return this.live.size;
  }

  /** 換關卡：null = 不是熔爐工區。 */
  setLevel(zones: readonly Pick<MoltenZone, 'pos' | 'size'>[] | null): void {
    this.stop();
    this.places = fogSpots(zones ?? []);
    this.wait = 0;
  }

  private stop(): void {
    for (const list of this.live.values()) for (const h of list) h.stop(true);
    this.live.clear();
  }

  render(_alpha: number, frame: Readonly<{ dt: number }>): void {
    if (this.places.length === 0) return;
    const c = this.config;
    const p = this.o.feet();
    if (!c.enabled || !p) {
      if (this.live.size > 0) this.stop();
      return;
    }
    this.wait -= frame.dt;
    if (this.wait > 0) return;
    this.wait = 0.4;
    // 最近的幾團；已經在的要遠 3 m 才換掉，走在兩池之間不會來回閃。
    const near = this.places
      .map((s, i) => ({ i, d: Math.hypot(s.x - p.x, s.z - p.z, (s.y - p.y) * 2) - (this.live.has(i) ? 3 : 0) }))
      .filter((q) => q.d < c.range)
      .sort((a, b) => a.d - b.d)
      .slice(0, c.spots);
    const keep = new Set(near.map((q) => q.i));
    for (const [i, list] of this.live) {
      if (keep.has(i) && list.some((h) => h.alive)) continue;
      for (const h of list) h.stop();
      this.live.delete(i);
    }
    for (const q of near) {
      if (this.live.has(q.i)) continue;
      const pos = this.places[q.i]!;
      const list = (c.soot ? ['air.ember', 'air.soot'] : ['air.ember']).map((id) => this.o.play(id, { pos, scale: HEAT_SCALE, seed: q.i + 1 })).filter((h) => h.alive);
      // 預算不足被擋下的不留著，下一輪再試。
      if (list.length > 0) this.live.set(q.i, list);
    }
  }

  dispose(): void {
    this.stop();
  }
}
