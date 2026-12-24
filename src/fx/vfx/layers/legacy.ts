// 舊的武器特效（M1-11）包成圖層池的介面（M7-06）：外觀、容量與呼叫點都不變（WeaponFx.spawnImpact／spawnExplosion… 照舊），
// 只是可以和新的圖層一起監看、開關與清除。之後的計畫每轉換一種特效就刪掉對應的一個，M7-20 結束時這個檔案應該是空的。
import type * as THREE from 'three';
import type { RingAllocator } from '@/fx/ring';
import type { WeaponFx } from '@/fx/WeaponFx';
import type { VfxLayerPool } from '@/fx/vfx/VfxPool';

/** 舊特效類別的共同外形（Sparks、Tracers、Decals、Explosions 都符合）。 */
export interface LegacyFx {
  readonly mesh: THREE.Mesh;
  readonly ring: RingAllocator;
  clear(): void;
}

export class LegacyLayer implements VfxLayerPool {
  constructor(readonly name: string, private readonly fx: LegacyFx, private readonly count: () => number) {}

  get capacity(): number {
    return this.fx.ring.capacity;
  }

  get overwritten(): number {
    return this.fx.ring.overwritten;
  }

  /** 顯示與否由舊類別每畫面決定，所以這裡用 three 的圖層遮罩開關。 */
  get enabled(): boolean {
    return this.fx.mesh.layers.isEnabled(0);
  }

  set enabled(on: boolean) {
    if (on) this.fx.mesh.layers.enable(0);
    else this.fx.mesh.layers.disable(0);
  }

  live(): number {
    return this.count();
  }

  clear(): void {
    this.fx.clear();
  }
}

/** 正在顯示的舊特效；隱藏時為 0（全部過期）。貼花不會過期，直到被覆蓋。 */
const shown = (fx: LegacyFx): number => (fx.mesh.visible ? fx.ring.filled : 0);

export function legacyLayers(w: Pick<WeaponFx, 'sparks' | 'tracers' | 'decals' | 'explosions' | 'time'>): LegacyLayer[] {
  return [
    new LegacyLayer('火花（舊）', w.sparks, () => w.sparks.activeCount(w.time)),
    new LegacyLayer('曳光（舊）', w.tracers, () => shown(w.tracers)),
    new LegacyLayer('彈孔（舊）', w.decals, () => shown(w.decals)),
    new LegacyLayer('爆炸（舊）', w.explosions, () => shown(w.explosions)),
  ];
}
