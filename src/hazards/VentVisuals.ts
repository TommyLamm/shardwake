// 液氮噴口的外觀（M7-10）：獸口裡的晶格閥門（六片，InstancedMesh，全部噴口一個 draw call）與特效工具箱的冰霧。
//   靜止 閥門閉合／預警 閥片抖動、鬆開一條縫，口內冒霧／噴發 閥片縮到口緣，噴出錐形冰霧／結束 迅速合上
// 只讀 VentSystem 的狀態，不影響判定、週期與預警時間；石造獸口是房間裝飾（ruins/crypt.ts 的 maw）。
import * as THREE from 'three';
import { ventJetId } from '@/fx/recipes/vents';
import type { VfxHandle, VfxPlayOptions } from '@/fx/vfx/VfxSystem';
import type { VentStage, VentState, VentSystem } from '@/hazards/VentSystem';

export const VENT_VISUAL_OWNER = 'vent-visuals';

export interface VentVisualConfig {
  /** 閥片往外縮的距離（口徑的倍數）與傾斜角（度）。 */
  slide: number;
  tilt: number;
  /** 預警時鬆開多少（0–1）。 */
  crack: number;
}
export const VENT_VISUAL_CONFIG: VentVisualConfig = { slide: 0.5, tilt: 34, crack: 0.2 };

/** 閥門張開的程度（0 = 閉合、1 = 全開；純函式）。 */
export function valveOpen(s: Readonly<VentState>, crack = VENT_VISUAL_CONFIG.crack): number {
  if (s.stage === 'active') return Math.min(1, crack + (1 - crack) * Math.min(1, s.progress / 0.07));
  if (s.stage === 'idle') return Math.max(0, 1 - s.progress / 0.06);
  // 越接近噴發抖得越快、開得越多。
  return crack * s.progress * (0.75 + 0.25 * Math.sin(s.progress * s.progress * 70));
}

const BLADES = 6;

/** 一片閥片：六分之一的三角板，中央隆起一道稜（單位半徑；面朝 +z，尖端在原點）。 */
function blade(): THREE.BufferGeometry {
  const a = Math.PI / BLADES;
  const [w, r] = [Math.sin(a) * 0.96, Math.cos(a)];
  const T = 0.05;
  const top = [[0, 0.02, T * 1.5], [w, r, T * 0.6], [0, r, T * 1.5], [-w, r, T * 0.6]] as const;
  const p: number[] = [];
  const tri = (...q: readonly (readonly [number, number, number])[]): void => q.forEach((v) => p.push(...v));
  tri(top[0], top[1], top[2]);
  tri(top[0], top[2], top[3]);
  const low = top.map(([x, y]): [number, number, number] => [x, y, 0]);
  for (const [i, j] of [[1, 0], [2, 1], [3, 2], [0, 3]] as const) {
    tri(top[i]!, top[j]!, low[j]!);
    tri(top[i]!, low[j]!, low[i]!);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

export interface VentVisualPorts {
  material: (id: string, owner: string) => THREE.Material;
  release: (owner: string) => void;
  /** 特效工具箱（沒有時只有閥門）。 */
  play?: (id: string, o: Readonly<VfxPlayOptions>) => VfxHandle;
  config?: VentVisualConfig;
}

export class VentVisuals {
  readonly root = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private version = -1;
  private stages: VentStage[] = [];
  private jets: (VfxHandle | null)[] = [];
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly spin = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly off = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private static readonly X = new THREE.Vector3(1, 0, 0);
  private static readonly Z = new THREE.Vector3(0, 0, 1);

  constructor(private readonly sys: VentSystem, private readonly o: VentVisualPorts) {
    this.root.name = 'vents';
  }

  private clear(): void {
    for (const j of this.jets) j?.stop(true);
    this.jets = [];
    this.stages = [];
    if (!this.mesh) return;
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.mesh = null;
    this.root.clear();
    this.o.release(VENT_VISUAL_OWNER);
  }

  private rebuild(): void {
    this.clear();
    this.version = this.sys.version;
    const n = this.sys.count;
    if (n === 0) return;
    this.stages = this.sys.states().map((v) => v.state.stage);
    this.jets = this.stages.map(() => null);
    const mesh = new THREE.InstancedMesh(blade(), this.o.material('tombRail', VENT_VISUAL_OWNER), n * BLADES);
    mesh.name = 'vent-valves';
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh = mesh;
    this.root.add(mesh);
  }

  render(): void {
    const s = this.sys;
    if (this.version !== s.version) this.rebuild();
    const mesh = this.mesh;
    if (!mesh) return;
    const c = this.o.config ?? VENT_VISUAL_CONFIG;
    const list = s.states();
    for (let i = 0; i < list.length; i++) {
      const { marker: m, state } = list[i]!;
      if (state.stage !== this.stages[i]) this.enter(i, state.stage);
      // 噴到一半才走近（或剛載入）也看得到噴流。
      else if (state.stage === 'active' && !this.jets[i] && state.progress < 0.8) this.enter(i, 'active');
      const up = m.dir[1] > 0.5;
      const R = m.radius * (up ? 0.88 : 0.66);
      const open = valveOpen(state, c.crack);
      this.dir.set(m.dir[0], m.dir[1], m.dir[2]);
      this.q.setFromUnitVectors(VentVisuals.Z, this.dir);
      this.tilt.setFromAxisAngle(VentVisuals.X, (-c.tilt * open * Math.PI) / 180);
      for (let b = 0; b < BLADES; b++) {
        this.spin.setFromAxisAngle(VentVisuals.Z, (b / BLADES) * Math.PI * 2);
        this.off.set(0, c.slide * open * R, up ? -0.06 : -0.1).applyQuaternion(this.spin).applyQuaternion(this.q);
        this.pos.set(m.pos[0], m.pos[1], m.pos[2]).add(this.off);
        // 縮進口緣：越開越短，不會從石圈外面穿出來。
        this.scl.set(R, R * (1 - 0.55 * open), R);
        this.spin.premultiply(this.q).multiply(this.tilt);
        mesh.setMatrixAt(i * BLADES + b, this.m4.compose(this.pos, this.spin, this.scl));
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private enter(i: number, stage: VentStage): void {
    this.stages[i] = stage;
    this.jets[i]?.stop();
    this.jets[i] = null;
    const play = this.o.play;
    const m = this.sys.states()[i]!.marker;
    if (!play || !this.sys.near(m)) return;
    const at = { pos: { x: m.pos[0], y: m.pos[1], z: m.pos[2] }, normal: { x: m.dir[0], y: m.dir[1], z: m.dir[2] } };
    if (stage === 'warn') play('hazard.vent.breath', { ...at, scale: m.radius });
    else if (stage === 'active') this.jets[i] = play(ventJetId(m.length / m.radius), { ...at, radius: m.radius });
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
  }
}

