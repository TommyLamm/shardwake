// 熔爐機關的外觀（M5-04b；M7-11 改成鍛神祭壇的錘與祭品）：會動的錘頭（底面燒紅、砸下後在砧座留下餘熱）、輸送帶上的方向齒與劍胚、胸甲。
// 熔融表面、渣堤、砧座與握著錘柄的石臂是關卡幾何與構件（rooms/forgeWorks）。這裡只讀機關的狀態，不改判定；外形和碰撞盒相同（錘頭的切角 ≤ 0.1 m）。
// 只在載入熔爐工區的關卡時建立，材質由 MaterialLibrary 提供（owner 'forge-hazards'，卸載時釋放）。
import * as THREE from 'three';
import { PRESS_PLATE_EXTRA, type ForgeHazards, type PressState } from '@/hazards/ForgeHazards';
import type { Vec3Like } from '@/physics/Physics';
import { pieceGeometry } from '@/world/ruins/RuinDecor';

export const FORGE_VISUAL_OWNER = 'forge-hazards';

export interface ForgeVisualConfig {
  /** 方向齒的間距（m）、一組祭品（劍胚＋胸甲）的間距（m）。 */
  chevronGap: number;
  cargoGap: number;
}
export const FORGE_VISUAL_CONFIG: ForgeVisualConfig = { chevronGap: 1.6, cargoGap: 5 };

/** 錘面的熱（0–1）：預警時漸漸燒紅，砸下與停住時最亮，升起後冷卻。 */
export function faceHeat(s: Readonly<Pick<PressState, 'stage' | 'progress'>>): number {
  switch (s.stage) {
    case 'warn':
      return 0.12 + 0.88 * s.progress ** 1.4;
    case 'slam':
    case 'hold':
      return 1;
    case 'rise':
      return 1 - 0.55 * s.progress;
    default:
      return Math.max(0.12, 0.45 * (1 - s.progress * 1.6));
  }
}

/** 砧座上的餘熱（0–1）：砸到底才出現，下一次預警前就冷掉。 */
export function markHeat(s: Readonly<Pick<PressState, 'stage' | 'progress'>>): number {
  switch (s.stage) {
    case 'hold':
      return 1;
    case 'rise':
      return 1 - 0.3 * s.progress;
    case 'idle':
      return Math.max(0, 0.7 * (1 - s.progress * 1.5));
    default:
      return 0;
  }
}

/** 熱 → 顏色（線性）：黑 → 暗紅 → 橘 → 帶白的橘。 */
export function heatColor(h: number, out: THREE.Color): THREE.Color {
  return out.setRGB(0.012 + 1.9 * h ** 1.5, 0.01 + 0.62 * h ** 2.6, 0.009 + 0.16 * h ** 5);
}

/** 錘面最熱時的比例（M7-19）：停在橘紅；再熱會被色調映射洗成一片粉白，搶走地面的預警。 */
const FACE_PEAK = 0.58;

interface PressParts {
  /** 跟著錘頭移動的群組（原點 = 錘頭的底面）。 */
  head: THREE.Group;
  face: THREE.MeshBasicMaterial;
  mark: THREE.Mesh;
  markMaterial: THREE.MeshBasicMaterial;
  last: PressState['stage'];
}

export interface ForgeVisualPorts {
  material: (id: string, owner: string) => THREE.Material;
  release: (owner: string) => void;
  /** 關卡貼圖座標的單位（m）。 */
  uvTileMeters?: number;
  /** 錘頭砸到底的那一刻（揚起塵土）；size = 錘面較長的一邊。 */
  slam?: (at: Readonly<Vec3Like>, size: number) => void;
  config?: ForgeVisualConfig;
}

export class ForgeHazardVisuals {
  readonly root = new THREE.Group();
  private presses: PressParts[] = [];
  private teeth: THREE.InstancedMesh | null = null;
  private cargo: THREE.InstancedMesh | null = null;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private version = -1;
  private beltTime = 0;
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly sys: ForgeHazards,
    private readonly o: ForgeVisualPorts,
  ) {
    this.root.name = 'forge-hazards';
  }

  private get config(): ForgeVisualConfig {
    return this.o.config ?? FORGE_VISUAL_CONFIG;
  }

  private clear(): void {
    if (this.presses.length === 0 && !this.teeth) return;
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    for (const p of this.presses) {
      p.face.dispose();
      p.markMaterial.dispose();
    }
    this.presses = [];
    this.teeth?.dispose();
    this.cargo?.dispose();
    this.teeth = null;
    this.cargo = null;
    this.root.clear();
    this.o.release(FORGE_VISUAL_OWNER);
  }

  private keep<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private piece(kind: string, params: Record<string, number>): { material: THREE.Material; geometry: THREE.BufferGeometry } {
    const [p] = pieceGeometry(kind, params, 'forgeWorks', this.o.uvTileMeters ?? 1);
    return { material: this.o.material(p!.material, FORGE_VISUAL_OWNER), geometry: this.keep(p!.geometry) };
  }

  private rebuild(): void {
    this.clear();
    this.version = this.sys.version;
    for (const r of this.sys.presses) {
      const m = r.marker;
      const [w, , d] = m.size;
      const h = m.size[1] + PRESS_PLATE_EXTRA;
      const head = new THREE.Group();
      head.name = `press:${m.id}`;
      const body = this.piece('pressHead', { width: w, depth: d, height: h });
      const mesh = new THREE.Mesh(body.geometry, body.material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // 警示條紋留在錘身下段，遠處也認得出是會砸下來的東西。
      const band = new THREE.Mesh(this.keep(new THREE.BoxGeometry(w - 0.1, 0.5, d - 0.1)), this.o.material('hazard', FORGE_VISUAL_OWNER));
      band.position.y = 1.15;
      band.receiveShadow = true;
      // 燒紅的錘面：底面與下緣一圈。
      const face = new THREE.MeshBasicMaterial({ name: 'forge:press-face' });
      const hot = new THREE.Mesh(this.keep(new THREE.BoxGeometry(w - 0.12, 0.05, d - 0.12)), face);
      hot.position.y = 0.02;
      const lip = new THREE.Mesh(this.keep(new THREE.BoxGeometry(w + 0.012, 0.14, d + 0.012)), face);
      lip.position.y = 0.2;
      head.add(mesh, band, hot, lip);
      head.position.set(m.pos[0], r.bottom, m.pos[2]);
      const markMaterial = new THREE.MeshBasicMaterial({ name: 'forge:press-mark' });
      const mark = new THREE.Mesh(this.keep(new THREE.CircleGeometry(0.42, 8, Math.PI / 8).rotateX(-Math.PI / 2).scale(w, 1, d)), markMaterial);
      mark.name = `press-mark:${m.id}`;
      mark.position.set(m.pos[0], m.pos[1] + 0.03, m.pos[2]);
      mark.visible = false;
      this.root.add(head, mark);
      this.presses.push({ head, face, mark, markMaterial, last: r.state.stage });
    }
    const c = this.config;
    const teeth = this.total(c.chevronGap);
    if (teeth === 0) return;
    this.teeth = this.instances('beltTooth', { width: 1 }, teeth, 'forge-belts');
    this.cargo = this.instances('beltCargo', { size: 1 }, this.total(c.cargoGap), 'forge-cargo');
  }

  private instances(kind: string, params: Record<string, number>, n: number, name: string): THREE.InstancedMesh {
    const p = this.piece(kind, params);
    const mesh = new THREE.InstancedMesh(p.geometry, p.material, n);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(mesh);
    return mesh;
  }

  private count(size: readonly number[], dir: readonly number[], gap: number): number {
    const len = Math.abs(dir[0]!) > 0.5 ? size[0]! : size[2]!;
    return Math.max(1, Math.floor(len / Math.max(0.5, gap)));
  }

  private total(gap: number): number {
    let n = 0;
    for (const b of this.sys.belts) n += this.count(b.size, b.dir, gap);
    return n;
  }

  render(alpha: number, dt: number): void {
    const s = this.sys;
    if (this.version !== s.version) this.rebuild();
    for (let i = 0; i < this.presses.length; i++) {
      const r = s.presses[i]!;
      const p = this.presses[i]!;
      p.head.position.y = r.prevBottom + (r.bottom - r.prevBottom) * alpha;
      heatColor(s.press.enabled ? faceHeat(r.state) * FACE_PEAK : 0.12, p.face.color);
      const mark = s.press.enabled && !r.blocked ? markHeat(r.state) : 0;
      p.mark.visible = mark > 0.02;
      heatColor(mark * 0.8, p.markMaterial.color);
      if (r.state.stage !== p.last) {
        if (r.state.stage === 'hold' && s.press.enabled && !r.blocked) this.o.slam?.(this.pos.set(r.marker.pos[0], r.marker.pos[1] + 0.05, r.marker.pos[2]), Math.max(r.marker.size[0], r.marker.size[2]));
        p.last = r.state.stage;
      }
    }
    if (!this.teeth || !this.cargo) return;
    if (s.belt.enabled) this.beltTime += dt * s.timeScale * s.belt.speedMult;
    const c = this.config;
    this.place(this.teeth, c.chevronGap, 0.045, 0.8, 0.6);
    this.place(this.cargo, c.cargoGap, 0.045, 0, 1.4);
  }

  /** 沿著帶子等距排開、跟著帶速走；頭尾 edge 公尺內縮小（從滾輪下冒出、收進去）。stretch > 0 = 寬度撐到帶寬的幾成。 */
  private place(mesh: THREE.InstancedMesh, gap: number, y: number, stretch: number, edge: number): void {
    let k = 0;
    for (const b of this.sys.belts) {
      const alongX = Math.abs(b.dir[0]) > 0.5;
      const len = alongX ? b.size[0] : b.size[2];
      const width = alongX ? b.size[2] : b.size[0];
      const n = this.count(b.size, b.dir, gap);
      const step = len / n;
      this.q.setFromAxisAngle(this.up, Math.atan2(b.dir[0], b.dir[2]));
      for (let i = 0; i < n && k < mesh.count; i++) {
        const t = ((((i + 0.35) * step + this.beltTime * b.speed) % len) + len) % len;
        const d = t - len / 2;
        const fade = Math.max(0.001, Math.min(1, Math.min(t, len - t) / edge));
        this.pos.set(b.pos[0] + b.dir[0] * d, b.pos[1] + y, b.pos[2] + b.dir[2] * d);
        this.scl.set(stretch > 0 ? width * stretch * fade : fade, stretch > 0 ? 1 : fade, fade);
        mesh.setMatrixAt(k++, this.m4.compose(this.pos, this.q, this.scl));
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }
}
