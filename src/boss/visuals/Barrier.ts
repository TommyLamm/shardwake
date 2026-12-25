// 競技場入口的閘門（M7-15）：開戰後關上（碰撞體在 BossSystem），所有 Boss 共用。斜格光欄加敵方的尖齒字形，和 Boss 的光構同一支著色器。
import * as THREE from 'three';
import type { BossSystem } from '@/boss/BossSystem';
import { LIGHT_MODE, lightMaterial } from '@/boss/visuals/LightConstruct';

/** 開關的速度（1/s）與最大不透明度。 */
export const GATE_LOOK = { rate: 7, alpha: 0.85 };

export class ArenaBarrier {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private alpha = 0;

  constructor(private readonly sys: BossSystem) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lightMaterial(LIGHT_MODE.gate));
    this.mesh.name = 'boss:barrier';
    this.mesh.renderOrder = 25;
    this.mesh.visible = false;
    this.sync();
  }

  private get param(): THREE.Vector4 {
    return this.mesh.material.uniforms.uParam!.value as THREE.Vector4;
  }

  /** 依目前的競技場擺放（任務地圖的競技場可能旋轉 90° 的倍數）。 */
  sync(): void {
    const b = this.sys.arenaGeometry.barrier;
    // 薄的方向是 x（入口朝 ±x）時平面轉 90°，寬度取 z；否則不轉，寬度取 x。
    const thinX = b.size[0] <= b.size[2];
    this.mesh.scale.set(thinX ? b.size[2] : b.size[0], b.size[1], 1);
    this.mesh.rotation.y = thinX ? Math.PI / 2 : 0;
    this.mesh.position.set(b.pos[0], b.pos[1], b.pos[2]);
    this.param.set(this.mesh.scale.x, this.mesh.scale.y, 0, 0);
  }

  render(_time: number, dt: number, warming: boolean): void {
    const target = this.sys.barrierClosed || warming ? 1 : 0;
    this.alpha = warming ? 1 : this.alpha + (target - this.alpha) * (1 - Math.exp(-dt * GATE_LOOK.rate));
    if (Math.abs(this.alpha - target) < 0.01) this.alpha = target;
    this.param.z = this.alpha * GATE_LOOK.alpha;
    this.mesh.visible = this.alpha > 0.01;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
