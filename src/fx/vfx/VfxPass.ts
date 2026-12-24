// 低、中畫質的特效繪製（M7-06）：緊接在主場景之後，畫進同一個緩衝（硬體深度測試）。
// 高、極致由 WorldEffects 在算出半解析度深度之後呼叫 VfxSystem.draw（軟粒子、投影貼花），這個 pass 不執行。沒有特效時也不執行。
import type * as THREE from 'three';
import { Pass } from 'postprocessing';
import type { VfxSystem } from '@/fx/vfx/VfxSystem';

export class VfxPass extends Pass {
  constructor(private readonly vfx: VfxSystem) {
    super('vfx');
    this.needsSwap = false;
    this.enabled = false;
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget): void {
    this.vfx.draw(renderer, inputBuffer, null);
  }
}
