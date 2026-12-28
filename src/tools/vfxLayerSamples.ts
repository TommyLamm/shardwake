// 展示台用的圖層樣品與壓力測試（M7-06）。樣品只示範「一種圖層長什麼樣子」，不是遊戲特效，所以不登記在 bindings.ts。
import type { CombatRole } from '@/fx/language/VisualLanguage';
import type { VfxLayer, VfxRecipe } from '@/fx/vfx/VfxRecipe';
import type { VfxHandle, VfxSystem } from '@/fx/vfx/VfxSystem';

export interface LayerSample {
  name: string;
  recipe: VfxRecipe;
  /** 拍照的時間（s）。 */
  t: number;
}

const sample = (name: string, element: CombatRole, t: number, ...layers: VfxLayer[]): LayerSample => ({
  name,
  t,
  recipe: { id: `sample.${name}`, name, owner: 'player', element, priority: 'P2', radius: 3, duration: 4, phases: { burst: { layers }, end: { layers: [] } } },
});

export const LAYER_SAMPLES: readonly LayerSample[] = [
  sample('煙火 blast', 'thermal', 0.2, { flipbook: 'blast', count: 1, size: [0.4, 0.95], pos: [0, 0.6, 0], life: 0.6, glow: 4 }),
  sample('煙火 flame', 'thermal', 0.8, { flipbook: 'flame', count: 7, size: [0.3, 0.4], area: [0, 0.5], height: [0.28, 0.34], life: 0.9, glow: 2 }),
  sample('煙火 smoke', 'kinetic', 0.8, { flipbook: 'smoke', count: 7, size: [0.25, 0.6], area: [0, 0.3], height: [0.2, 0.5], rise: 0.4, out: 0.2, life: 2 }),
  sample('煙火 mist', 'cryo', 1.4, { flipbook: 'mist', count: 14, size: [0.3, 0.45], area: [0.1, 0.8], height: [0.08, 0.16], life: 3 }),
  sample('碎片 stone', 'kinetic', 0.35, { shard: 'stone', count: 40, sizeM: [0.08, 0.36], reach: [0.3, 1], pitch: [25, 80], life: 2 }),
  sample('碎片 metal', 'kinetic', 0.35, { shard: 'metal', count: 40, sizeM: [0.08, 0.3], reach: [0.3, 1], pitch: [25, 80], life: 2 }),
  sample('碎片 ice（尖柱）', 'cryo', 0.6, { shard: 'ice', count: 22, sizeM: [0.7, 1.9], reach: [0.2, 0.8], pitch: [58, 85], spike: true, life: 'hold', glow: 0.8 }),
  sample('碎片 crystal', 'aegis', 0.35, { shard: 'crystal', count: 36, sizeM: [0.08, 0.26], reach: [0.3, 1], pitch: [25, 80], life: 2, glow: 1.6 }),
  sample('碎片 drop', 'corrosive', 0.35, { shard: 'drop', count: 30, sizeM: [0.08, 0.2], reach: [0.3, 1], pitch: [25, 80], life: 2, glow: 1.6 }),
  sample('碎片 drip（滴落）', 'corrosive', 1.3, { shard: 'drop', count: 26, sizeM: [0.07, 0.15], reach: [0.2, 0.7], height: [0.3, 0.9], drip: true, life: 1, glow: 1.6 }),
  sample('碎片 hex', 'shield', 0.35, { shard: 'hex', count: 34, sizeM: [0.1, 0.26], reach: [0.3, 1], pitch: [25, 80], life: 2, glow: 1.8 }),
  sample('彩帶 bolt', 'arc', 0.12, { ribbon: 'bolt', path: 'radial', count: 9, reach: [0.05, 1], height: [0.4, 0.05], width: 0.12, jitter: 0.12, life: 0.5, glow: 3 }),
  sample('彩帶 streak', 'aegis', 0.22, { ribbon: 'streak', path: 'spiral', count: 10, reach: [0.1, 1], height: [0.1, 0.5], width: 0.09, grow: 0.4, tail: 0.7, life: 0.6, glow: 3 }),
  sample('彩帶 sweep', 'aegis', 0.2, { ribbon: 'sweep', path: 'ring', count: 1, reach: [0.9, 0.9], height: [0.35, 0.35], width: 0.5, grow: 0.3, tail: 0.6, life: 0.6, glow: 2.4 }),
  sample('彩帶 vine', 'corrosive', 0.9, { ribbon: 'vine', path: 'radial', count: 9, reach: [0.05, 1], height: [0.03, 0.03], width: 0.16, jitter: 0.1, grow: 0.7, life: 2, glow: 1.4 }),
  sample('殼 sphere', 'shield', 0.6, { shell: 'sphere', r: 0.75, pos: [0, 0.5, 0], pattern: 'hex', life: 'hold', glow: 1.6 }),
  sample('殼 dome', 'aegis', 0.6, { shell: 'dome', r: 0.95, pattern: 'plain', life: 'hold', glow: 1.6 }),
  sample('殼 cylinder', 'cryo', 0.6, { shell: 'cylinder', r: 0.9, height: 0.6, pattern: 'flow', life: 'hold', glow: 1.6 }),
  sample('光柱 column', 'aegis', 0.5, { beam: 'column', r: 0.3, height: 1.4, life: 'hold', glow: 2.4 }),
  sample('光柱 cone', 'thermal', 0.5, { beam: 'cone', r: 0.2, height: 1.2, life: 'hold', glow: 2 }),
  sample('光柱 lance', 'arc', 0.4, { beam: 'lance', r: 0.08, height: 1.5, life: 'hold', glow: 3 }),
  sample('環 glyph', 'aegis', 0.8, { ring: 'glyph', r: 1, width: 0.5, life: 'hold', glow: 2 }),
  sample('環 teeth', 'threat', 0.8, { ring: 'teeth', r: 1, width: 0.42, life: 'hold', glow: 2 }),
  sample('環 shock', 'kinetic', 0.2, { ring: 'shock', r: [0.1, 1], grow: 0.35, width: 0.9, life: 0.5, glow: 3 }),
  sample('環 dial', 'aegis', 0.8, { ring: 'dial', r: 0.95, width: 0.4, life: 'hold', glow: 2 }),
  sample('地面 fill', 'threat', 0.8, { ground: 'fill', r: 0.98, life: 'hold', glow: 1.2 }),
  sample('地面 scorch', 'thermal', 0.8, { ground: 'scorch', r: 0.95, life: 'hold', glow: 1.4 }),
  sample('地面 frost', 'cryo', 0.8, { ground: 'frost', r: 0.98, life: 'hold', glow: 1.4 }),
  sample('地面 etch', 'corrosive', 0.8, { ground: 'etch', r: 0.95, life: 'hold', glow: 1.4 }),
  sample('地面 crack', 'thermal', 0.4, { ground: 'crack', r: 0.98, life: 'hold', glow: 2 }),
  sample('環 dash（自傷範圍）', 'threat', 0.8, { ring: 'dash', r: 1, width: 0.2, life: 'hold', glow: 2 }),
  sample('環 lock（鎖定）', 'aegis', 0.8, { ring: 'lock', r: 0.8, width: 0.16, life: 'hold', glow: 2 }),
  sample('環 fuse（引信）', 'thermal', 0.8, { ring: 'fuse', r: 0.8, width: 0.3, life: 'hold', glow: 2 }),
  sample('環 hex（護盾）', 'shield', 0.15, { ring: 'hex', r: [0.2, 1], grow: 0.3, width: 0.5, life: 0.6, glow: 2.4 }),
  sample('環 ward（擋下）', 'kinetic', 0.4, { ring: 'ward', r: 0.7, width: 0.16, facing: 'camera', pos: [0, 0.5, 0], life: 'hold', glow: 2 }),
  sample('環 air（懸空）', 'aegis', 0.8, { ring: 'glyph', r: 0.7, width: 0.4, facing: 'air', pos: [0, 0.4, 0], life: 'hold', glow: 2 }),
  sample('殼 hole＋disc', 'void', 0.8, { shell: 'hole', r: 0.2, pos: [0, 0.4, 0], life: 'hold', glow: 3, solid: true }, { shell: 'disc', r: 0.9, height: 0.2, pos: [0, 0.4, 0], life: 'hold', glow: 2.6 }),
  sample('碎片 pull（吸入）', 'void', 1.2, { shard: 'stone', count: 40, sizeM: [0.08, 0.26], reach: [0.4, 1], pull: true, pos: [0, 0.4, 0], life: 0.9 }),
  sample('彩帶 up（噴發）', 'thermal', 0.1, { ribbon: 'streak', path: 'up', count: 16, reach: [0.05, 0.6], height: [0.05, 1.2], width: 0.07, grow: 0.12, tail: 0.5, life: 0.5, glow: 3 }),
  sample('地面 web', 'arc', 0.5, { ground: 'web', r: 0.98, life: 'hold', glow: 3 }),
  sample('地面 dent', 'thermal', 0.4, { ground: 'dent', r: 0.95, life: 'hold', glow: 3 }),
  sample('地面 hand', 'aegis', 0.6, { ground: 'hand', r: 0.95, life: 'hold', glow: 2 }),
  sample('地面 dust', 'kinetic', 0.5, { ground: 'dust', r: 0.98, life: 'hold' }),
];

/** 壓力測試：維持 count 個隨機配方同時播放；位置與種類由自己的亂數決定。 */
export class VfxStress {
  readonly count: number;
  private readonly live: { h: VfxHandle; stopAt: number }[] = [];
  private time = 0;
  private seed = 7;

  constructor(private readonly vfx: VfxSystem, count = 20) {
    this.count = count;
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  step(dt: number): void {
    this.time += dt;
    const ids = this.vfx.list().filter((r) => !r.id.startsWith('sample.'));
    for (let i = this.live.length - 1; i >= 0; i--) {
      const e = this.live[i]!;
      if (this.time >= e.stopAt) e.h.stop();
      if (!e.h.alive) this.live.splice(i, 1);
    }
    while (this.live.length < this.count && ids.length > 0) {
      const r = ids[Math.floor(this.rand() * ids.length)]!;
      const a = this.rand() * Math.PI * 2;
      const d = Math.sqrt(this.rand()) * 13;
      const h = this.vfx.play(r.id, { pos: { x: Math.cos(a) * d, y: 0, z: Math.sin(a) * d }, radius: 3 + this.rand() * 3 });
      // 被合併的回傳同一個句柄；也佔一格，之後一起結束。
      if (!h.alive) break;
      this.live.push({ h, stopAt: this.time + 1.5 + this.rand() * 2.5 });
    }
  }

  get active(): number {
    return this.live.length;
  }

  stop(): void {
    for (const e of this.live) e.h.stop(true);
    this.live.length = 0;
  }
}
