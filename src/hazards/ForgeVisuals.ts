// 熔爐機關的外觀（M5-04b）：移動的壓板（每台一個網格）與輸送帶上流動的箭頭（InstancedMesh）。熔融表面與機座是關卡幾何。
// 只在載入熔爐工區的關卡時建立，材質由 MaterialLibrary 提供（owner 'forge-hazards'，卸載時釋放）。
import * as THREE from 'three';
import { PRESS_PLATE_EXTRA, type ForgeHazards } from '@/hazards/ForgeHazards';

export const FORGE_VISUAL_OWNER = 'forge-hazards';

export interface ForgeVisualConfig {
  /** 箭頭間距（m）與亮度倍率。 */
  chevronGap: number;
}
export const FORGE_VISUAL_CONFIG: ForgeVisualConfig = { chevronGap: 1.6 };

/** 指向 +Z 的 V 形箭頭（平面，寬 1、長約 0.5）。 */
function chevron(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const p = [-0.5, 0, -0.25, -0.5, 0, 0, 0, 0, 0.25, 0, 0, 0, 0.5, 0, -0.25, 0.5, 0, 0];
  // 左臂與右臂兩個四邊形（逆時針朝上）。
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 5, 3, 5, 4]);
  g.computeVertexNormals();
  return g;
}

export class ForgeHazardVisuals {
  readonly root = new THREE.Group();
  private plates: THREE.Mesh[] = [];
  private arrows: THREE.InstancedMesh | null = null;
  private version = -1;
  private beltTime = 0;
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly sys: ForgeHazards,
    private readonly o: { material: (id: string, owner: string) => THREE.Material; release: (owner: string) => void; config?: ForgeVisualConfig },
  ) {
    this.root.name = 'forge-hazards';
  }

  private get gap(): number {
    return Math.max(0.5, (this.o.config ?? FORGE_VISUAL_CONFIG).chevronGap);
  }

  private clear(): void {
    if (this.plates.length === 0 && !this.arrows) return;
    for (const p of this.plates) p.geometry.dispose();
    this.plates = [];
    if (this.arrows) {
      this.arrows.geometry.dispose();
      this.arrows.dispose();
      this.arrows = null;
    }
    this.root.clear();
    this.o.release(FORGE_VISUAL_OWNER);
  }

  private rebuild(): void {
    this.clear();
    this.version = this.sys.version;
    for (const r of this.sys.presses) {
      const m = r.marker;
      const h = m.size[1] + PRESS_PLATE_EXTRA;
      const g = new THREE.BoxGeometry(m.size[0], h, m.size[2]);
      const mesh = new THREE.Mesh(g, this.o.material('hazard', FORGE_VISUAL_OWNER));
      mesh.name = `press:${m.id}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.set(m.pos[0], r.bottom + h / 2, m.pos[2]);
      this.root.add(mesh);
      this.plates.push(mesh);
    }
    let n = 0;
    for (const b of this.sys.belts) n += this.count(b.size, b.dir);
    if (n > 0) {
      this.arrows = new THREE.InstancedMesh(chevron(), this.o.material('glowCyan', FORGE_VISUAL_OWNER), n);
      this.arrows.name = 'forge-belts';
      this.arrows.frustumCulled = false;
      this.arrows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(this.arrows);
    }
  }

  private count(size: readonly number[], dir: readonly number[]): number {
    const len = Math.abs(dir[0]!) > 0.5 ? size[0]! : size[2]!;
    return Math.max(1, Math.floor(len / this.gap));
  }

  render(alpha: number, dt: number): void {
    const s = this.sys;
    if (this.version !== s.version) this.rebuild();
    for (let i = 0; i < this.plates.length; i++) {
      const r = s.presses[i]!;
      const h = r.marker.size[1] + PRESS_PLATE_EXTRA;
      this.plates[i]!.position.y = r.prevBottom + (r.bottom - r.prevBottom) * alpha + h / 2;
    }
    const a = this.arrows;
    if (!a) return;
    if (s.belt.enabled) this.beltTime += dt * s.timeScale * s.belt.speedMult;
    let k = 0;
    for (const b of s.belts) {
      const alongX = Math.abs(b.dir[0]) > 0.5;
      const len = alongX ? b.size[0] : b.size[2];
      const width = alongX ? b.size[2] : b.size[0];
      const n = this.count(b.size, b.dir);
      const step = len / n;
      this.q.setFromAxisAngle(this.up, Math.atan2(b.dir[0], b.dir[2]));
      for (let i = 0; i < n && k < a.count; i++) {
        const t = (((i * step + this.beltTime * b.speed) % len) + len) % len;
        const d = t - len / 2;
        // 頭尾 0.6 m 內縮小（從滾輪下冒出、收進去）。
        const fade = Math.min(1, Math.min(t, len - t) / 0.6);
        this.pos.set(b.pos[0] + b.dir[0] * d, b.pos[1] + 0.055, b.pos[2] + b.dir[2] * d);
        this.scl.set(width * 0.45 * fade, 1, fade);
        a.setMatrixAt(k++, this.m4.compose(this.pos, this.q, this.scl));
      }
    }
    a.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }
}
