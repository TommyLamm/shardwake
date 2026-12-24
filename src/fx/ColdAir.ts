// 冷卻核心的空氣（M7-10）：貼在冰面上的冷霧、玩家四周飄落的霜晶、站定時呼出的白氣。只在有冰面資料的冷卻核心關卡啟用；
// 全部走特效工具箱的 P3（預算不足時最先停），不影響玩法。霧只跟著最近的幾塊冰面，走遠了就收掉。
import type { GameSystem } from '@/core/Game';
import type { ParamSpec } from '@/debug/DebugPanel';
import { FOG_SCALE } from '@/fx/recipes/coldAir';
import type { VfxHandle, VfxPlayOptions } from '@/fx/vfx/VfxSystem';
import type { IceZone } from '@/hazards/roomHazards';
import type { Vec3Like } from '@/physics/Physics';

export interface ColdAirConfig {
  enabled: boolean;
  /** 同時最多幾團冷霧、多近才出現（m）。 */
  fogs: number;
  range: number;
  /** 霜晶的範圍半徑（m）；玩家離開這麼遠的一半就移過去。 */
  frostRadius: number;
  /** 幾秒呼一口氣；移動或開火時不呼。 */
  breathEvery: number;
}
export const COLD_AIR_CONFIG: ColdAirConfig = { enabled: true, fogs: 4, range: 24, frostRadius: 10, breathEvery: 4.5 };
export const COLD_AIR_PANEL: Partial<Record<keyof ColdAirConfig, ParamSpec>> = {
  enabled: { label: '啟用' },
  fogs: { label: '冷霧上限', min: 0, max: 8, step: 1 },
  range: { label: '冷霧距離 m', min: 6, max: 60, step: 1 },
  frostRadius: { label: '霜晶半徑 m', min: 4, max: 20, step: 1 },
  breathEvery: { label: '呼氣間隔 s', min: 1, max: 20, step: 0.5 },
};

export interface ColdAirPorts {
  play: (id: string, o: Readonly<VfxPlayOptions>) => VfxHandle;
  /** 玩家的腳底；沒有玩家（選單）時為 null。 */
  feet: () => Readonly<Vec3Like> | null;
  /** 站定而且沒有開火時，嘴前的位置；否則 null。 */
  mouth: () => Readonly<Vec3Like> | null;
  config?: ColdAirConfig;
}

/** 冰面上放霧的位置：每 5 m 一團，離邊緣半團以上（小塊的只有中央一團），霧不會漫到冰外面太多。 */
export function fogSpots(zones: readonly Pick<IceZone, 'pos' | 'size'>[]): Vec3Like[] {
  const out: Vec3Like[] = [];
  for (const z of zones) {
    const line = (size: number): number[] => {
      const free = Math.max(0, size - FOG_SCALE * 1.4);
      const n = Math.floor(free / 5) + 1;
      return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : (i / (n - 1) - 0.5) * free));
    };
    for (const x of line(z.size[0])) for (const d of line(z.size[2])) out.push({ x: z.pos[0] + x, y: z.pos[1], z: z.pos[2] + d });
  }
  return out;
}

export class ColdAir implements GameSystem {
  readonly name = 'coldAir';
  readonly order = 906;
  readonly config: ColdAirConfig;
  private spots: Vec3Like[] = [];
  private active = false;
  private readonly fogs = new Map<number, VfxHandle>();
  private frost: VfxHandle | null = null;
  private readonly frostAt: Vec3Like = { x: 0, y: 0, z: 0 };
  private wait = 0;
  private still = 0;

  constructor(private readonly o: ColdAirPorts) {
    this.config = o.config ?? COLD_AIR_CONFIG;
  }

  get fogCount(): number {
    return this.fogs.size;
  }

  /** 換關卡：null = 不是冷卻核心。 */
  setLevel(zones: readonly Pick<IceZone, 'pos' | 'size'>[] | null): void {
    this.stop();
    this.active = zones !== null;
    this.spots = fogSpots(zones ?? []);
    this.wait = 0;
    this.still = 0;
  }

  private stop(): void {
    for (const h of this.fogs.values()) h.stop(true);
    this.fogs.clear();
    this.frost?.stop(true);
    this.frost = null;
  }

  render(_alpha: number, frame: Readonly<{ dt: number }>): void {
    const c = this.config;
    if (!this.active) return;
    const p = this.o.feet();
    if (!c.enabled || !p) {
      if (this.fogs.size > 0 || this.frost) this.stop();
      return;
    }
    const mouth = this.o.mouth();
    this.still = mouth ? this.still + frame.dt : 0;
    if (mouth && this.still >= c.breathEvery) {
      this.still = 0;
      this.o.play('air.breath', { pos: mouth });
    }
    this.wait -= frame.dt;
    if (this.wait > 0) return;
    this.wait = 0.4;
    // 最近的幾團；已經在的要遠 3 m 才換掉，走在兩塊冰中間不會來回閃。
    const near = this.spots
      .map((s, i) => ({ i, d: Math.hypot(s.x - p.x, s.z - p.z, (s.y - p.y) * 2) - (this.fogs.has(i) ? 3 : 0) }))
      .filter((q) => q.d < c.range)
      .sort((a, b) => a.d - b.d)
      .slice(0, c.fogs);
    const keep = new Set(near.map((q) => q.i));
    for (const [i, h] of this.fogs) {
      if (keep.has(i) && h.alive) continue;
      h.stop();
      this.fogs.delete(i);
    }
    for (const q of near) if (!this.fogs.has(q.i)) this.hold(this.o.play('air.fog', { pos: this.spots[q.i]!, scale: FOG_SCALE, seed: q.i + 1 }), (h) => this.fogs.set(q.i, h));
    if (!this.frost?.alive || Math.hypot(this.frostAt.x - p.x, this.frostAt.y - p.y, this.frostAt.z - p.z) > c.frostRadius / 2) {
      this.frost?.stop();
      this.frost = null;
      Object.assign(this.frostAt, { x: p.x, y: p.y, z: p.z });
      this.hold(this.o.play('air.frost', { pos: this.frostAt, scale: c.frostRadius }), (h) => (this.frost = h));
    }
  }

  /** 預算不足被擋下的不留著，下一輪再試。 */
  private hold(h: VfxHandle, keep: (h: VfxHandle) => void): void {
    if (h.alive) keep(h);
  }

  dispose(): void {
    this.stop();
  }
}
