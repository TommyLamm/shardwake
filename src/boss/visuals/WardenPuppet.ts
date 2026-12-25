// 用守陵者的管線畫一個 Boss 部件（M7-15）：一份合併網格、狀態貼圖借一列、和敵人共用受光材質與陰影材質——不增加著色器程式。
// 用法：new WardenPuppet(def, share, levels) → bone()/look() 每畫面寫狀態 → place() 擺放；顯示時借一列，藏起來歸還。
import * as THREE from 'three';
import type { EnemyVisualDef, PartAnim } from '@/ai/EnemyDef';
import { BONE_COUNT, WARDEN_BONES, boneOf, buildWarden, wardenBufferGeometry, type WardenGeometry, type WardenLevel } from '@/ai/warden/WardenMesh';
import type { WardenRows } from '@/ai/warden/WardenShader';

/** EnemyVisuals 提供的共用資源。 */
export interface WardenShare {
  readonly lit: THREE.MeshStandardMaterial;
  readonly depth: THREE.Material;
  readonly rows: WardenRows;
}

export class WardenPuppet {
  readonly mesh: THREE.InstancedMesh;
  readonly geometry: WardenGeometry;
  private readonly rowAttr: THREE.InstancedBufferAttribute;
  /** 借到的列（0 = 沒有）。 */
  row = 0;

  constructor(name: string, def: EnemyVisualDef, private readonly share: WardenShare, level: WardenLevel, radius = 8) {
    this.geometry = buildWarden(def, level);
    const geo = wardenBufferGeometry(this.geometry);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius);
    this.rowAttr = new THREE.InstancedBufferAttribute(new Float32Array([0, 1]), 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRow', this.rowAttr);
    this.mesh = new THREE.InstancedMesh(geo, share.lit, 1);
    this.mesh.name = name;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setMatrixAt(0, new THREE.Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.customDepthMaterial = share.depth;
    this.mesh.visible = false;
  }

  /** 顯示／藏起來（借列、還列）。 */
  show(on: boolean): boolean {
    if (on && this.row === 0) {
      this.row = this.share.rows.alloc();
      if (this.row === 0) return (this.mesh.visible = false);
      this.share.rows.neutral(this.row);
      this.rowAttr.setXY(0, this.row, 1);
      this.rowAttr.needsUpdate = true;
    } else if (!on && this.row > 0) {
      this.share.rows.release(this.row);
      this.row = 0;
    }
    return (this.mesh.visible = on);
  }

  place(m: THREE.Matrix4): void {
    this.mesh.setMatrixAt(0, m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** 骨頭：旋轉、位移、縮放（網格座標，繞原點）。 */
  bone(anim: PartAnim, q: THREE.Quaternion, x: number, y: number, z: number, s = 1): void {
    this.share.rows.bone(this.row, boneOf(anim), q.x, q.y, q.z, q.w, x, y, z, s);
  }

  /** 露出的比例（抖動；登場與消失）。 */
  fade(k: number): void {
    if (this.rowAttr.getY(0) === k) return;
    this.rowAttr.setY(0, k);
    this.rowAttr.needsUpdate = true;
  }

  get rows(): WardenRows {
    return this.share.rows;
  }

  /** 每畫面寫完狀態後呼叫一次。 */
  commit(): void {
    this.share.rows.upload();
  }

  dispose(): void {
    this.show(false);
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
export { BONE_COUNT, WARDEN_BONES };
