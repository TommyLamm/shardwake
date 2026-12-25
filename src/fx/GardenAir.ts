// 聖林的空氣與葉片的擾動（M7-12）：花粉、飛蟲、濕霧（P3，只跟著最近的幾株植物與水邊），以及玩家與爆炸撥動的葉子（Foliage 的 LeafPush）。
// 只在有植物的穹頂花園關卡啟用，不影響玩法。
import type { GameSystem } from '@/core/Game';
import type { ParamSpec } from '@/debug/DebugPanel';
import { GARDEN_SCALE } from '@/fx/recipes/gardenAir';
import type { VfxHandle, VfxPlayOptions } from '@/fx/vfx/VfxSystem';
import type { Vec3Like } from '@/physics/Physics';
import { LeafPush } from '@/world/Foliage';
import type { DecorItem } from '@/world/LevelData';

export interface GardenAirConfig {
  enabled: boolean;
  /** 同時最多幾團、多近才出現（m）。 */
  spots: number;
  range: number;
  gnats: boolean;
  dew: boolean;
  /** 玩家與爆炸撥動葉子。 */
  push: boolean;
}
export const GARDEN_AIR_CONFIG: GardenAirConfig = { enabled: true, spots: 4, range: 24, gnats: true, dew: true, push: true };
export const GARDEN_AIR_PANEL: Partial<Record<keyof GardenAirConfig, ParamSpec>> = {
  enabled: { label: '花粉、飛蟲與濕霧' },
  spots: { label: '團數上限', min: 0, max: 8, step: 1 },
  range: { label: '距離 m', min: 6, max: 60, step: 1 },
  gnats: { label: '飛蟲' },
  dew: { label: '濕霧' },
  push: { label: '葉片擾動' },
};

export interface GardenSpot extends Vec3Like {
  id: 'air.pollen' | 'air.gnats' | 'air.dew';
}

/** 哪一種植物旁邊有哪一種空氣。 */
const SOURCES: Readonly<Record<string, GardenSpot['id']>> = {
  sacredTree: 'air.pollen', worldTree: 'air.pollen', treeArch: 'air.pollen', stoneFlower: 'air.pollen', wisteria: 'air.pollen', planter: 'air.pollen',
  greenPod: 'air.gnats', mossMound: 'air.gnats',
  waterFall: 'air.dew', waterHands: 'air.dew',
};

/** 相近（5 m 內）的同一種只留一團。瀑布的霧在水落下的地方。 */
export function gardenSpots(decor: readonly DecorItem[]): GardenSpot[] {
  const out: GardenSpot[] = [];
  for (const d of decor) {
    const id = SOURCES[d.kind];
    // 細細的一股（石花下面的花莖）不會起霧。
    if (!id || (d.kind === 'waterFall' && Number(d.params?.width ?? 0) < 1.5)) continue;
    const drop = d.kind === 'waterFall' || d.kind === 'waterHands' ? Number(d.params?.length ?? d.params?.fall ?? 0) : 0;
    const s: GardenSpot = { id, x: d.pos[0], y: d.pos[1] - drop, z: d.pos[2] };
    if (!out.some((q) => q.id === id && Math.hypot(q.x - s.x, q.y - s.y, q.z - s.z) < 5)) out.push(s);
  }
  return out;
}

export interface GardenAirPorts {
  play: (id: string, o: Readonly<VfxPlayOptions>) => VfxHandle;
  /** 玩家的腳底；沒有玩家（選單）時為 null。 */
  feet: () => Readonly<Vec3Like> | null;
  config?: GardenAirConfig;
}

export class GardenAir implements GameSystem {
  readonly name = 'gardenAir';
  readonly order = 908;
  readonly config: GardenAirConfig;
  readonly push = new LeafPush();
  private active = false;
  private spots: readonly GardenSpot[] = [];
  private readonly live = new Map<number, VfxHandle>();
  private wait = 0;

  constructor(private readonly o: GardenAirPorts) {
    this.config = o.config ?? GARDEN_AIR_CONFIG;
  }

  get count(): number {
    return this.live.size;
  }

  /** 換關卡：null = 不是穹頂花園。 */
  setLevel(decor: readonly DecorItem[] | null): void {
    this.stop();
    this.push.clear();
    this.active = decor !== null;
    this.spots = gardenSpots(decor ?? []);
    this.wait = 0;
  }

  /** 爆炸：撥動附近的葉子。 */
  burst(at: Readonly<Vec3Like>, radius: number): void {
    if (this.active && this.config.push) this.push.burst(at.x, at.y, at.z, radius);
  }

  private stop(): void {
    for (const h of this.live.values()) h.stop(true);
    this.live.clear();
  }

  render(_alpha: number, frame: Readonly<{ dt: number }>): void {
    if (!this.active) return;
    const c = this.config;
    const p = this.o.feet();
    if (c.push) this.push.update(frame.dt, p);
    else this.push.clear();
    if (!c.enabled || !p) {
      if (this.live.size > 0) this.stop();
      return;
    }
    this.wait -= frame.dt;
    if (this.wait > 0) return;
    this.wait = 0.5;
    // 最近的幾團；已經在的要遠 3 m 才換掉，走在兩團之間不會來回閃。
    const near = this.spots
      .map((s, i) => ({ i, id: s.id, d: Math.hypot(s.x - p.x, s.z - p.z, (s.y - p.y) * 1.5) - (this.live.has(i) ? 3 : 0) }))
      .filter((q) => q.d < c.range && (c.gnats || q.id !== 'air.gnats') && (c.dew || q.id !== 'air.dew'))
      .sort((a, b) => a.d - b.d)
      .slice(0, c.spots);
    for (const [i, h] of this.live) {
      if (h.alive && near.some((q) => q.i === i)) continue;
      h.stop();
      this.live.delete(i);
    }
    for (const q of near) {
      if (this.live.has(q.i)) continue;
      // 預算不足被擋下的不留著，下一輪再試。
      const h = this.o.play(q.id, { pos: this.spots[q.i]!, scale: GARDEN_SCALE, seed: q.i + 1 });
      if (h.alive) this.live.set(q.i, h);
    }
  }

  dispose(): void {
    this.stop();
    this.push.clear();
  }
}
