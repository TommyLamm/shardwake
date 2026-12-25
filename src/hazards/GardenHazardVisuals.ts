// 穹頂花園機關的外觀（M5-04c；M7-12 改成聖林的花苞與石板）：移動平台（石板＋倒掛的晶格引擎）、彈射花苞（靠近時收緊、彈射時往彈道甩出）、孢子霧（貼地的薄霧層，一個 draw call）。
// 每一種外形、每一個材質槽一個 InstancedMesh；每畫面只改矩陣，不配置記憶體。判定都在各自的系統，這裡只讀狀態。
// 霧的規則：最高只到膝蓋附近、最濃處的不透明度 ≤ alpha（預設 0.16），畫在所有預警之前（renderOrder 較小），所以地面圈、蓄力光都看得到。
import * as THREE from 'three';
import type { SporeCloud, VineMarker } from '@/hazards/gardenHazards';
import type { Mover } from '@/hazards/MoverSystem';
import type { ParamSpec } from '@/debug/DebugPanel';
import { pieceGeometry } from '@/world/ruins/RuinDecor';

export interface SporeVisualConfig {
  color: number;
  /** 單層最高不透明度、層數、最高一層離地的高度（m）。 */
  alpha: number;
  top: number;
}

export const SPORE_VISUAL: SporeVisualConfig = { color: 0xc6bd74, alpha: 0.19, top: 0.75 };

export const SPORE_VISUAL_PANEL: Partial<Record<keyof SporeVisualConfig, ParamSpec>> = {
  color: { label: '霧色', params: { view: 'color' } },
  alpha: { label: '最高不透明度', min: 0, max: 0.4, step: 0.01 },
  top: { label: '霧高 m', min: 0.1, max: 2, step: 0.05 },
};

/** 平台構件的尺寸（m；寬、厚、深）。 */
const RAFT: readonly [number, number, number] = [3, 0.4, 3];
const LAYERS = 3;
/** 敵人預警的 renderOrder 是 7；霧必須更早畫。 */
export const SPORE_RENDER_ORDER = 3;

const MIST_VS = /* glsl */ `
varying vec2 vP;
varying vec2 vW;
varying float vLayer;
void main() {
  vP = position.xz;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vW = w.xz;
  vLayer = float(gl_InstanceID % ${LAYERS});
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const MIST_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uTime;
varying vec2 vP;
varying vec2 vW;
varying float vLayer;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float r = length(vP) * 2.0;
  if (r > 1.0) discard;
  vec2 q = vW * 0.55 + vec2(uTime * 0.12, -uTime * 0.08) * (1.0 + vLayer * 0.6) + vLayer * 7.3;
  float n = vnoise(q) * 0.65 + vnoise(q * 2.3) * 0.35;
  float a = uAlpha * smoothstep(0.25, 0.75, n) * (1.0 - smoothstep(0.9, 1.0, r));
  gl_FragColor = vec4(uColor, a);
}
`;

/** 彈射花苞的動作：near = 多近開始收緊（m）、tighten = 收緊的速度、fling = 甩出到彈回的時間（s）。 */
export const BUD_CONFIG = { near: 4.5, tighten: 7, fling: 0.55, squeeze: 0.16, lift: 0.9, lean: 0.55 };
export const BUD_PANEL: Partial<Record<keyof typeof BUD_CONFIG, ParamSpec>> = {
  near: { label: '收緊距離 m', min: 1, max: 12, step: 0.5 },
  tighten: { label: '收緊速度', min: 1, max: 20, step: 0.5 },
  fling: { label: '甩出時間 s', min: 0.1, max: 2, step: 0.05 },
  squeeze: { label: '收緊幅度', min: 0, max: 0.4, step: 0.02 },
  lift: { label: '立起幅度', min: 0, max: 2, step: 0.05 },
  lean: { label: '前傾幅度', min: 0, max: 1.5, step: 0.05 },
};
/** 花苞外形的半徑（構件預設 1.2，花瓣伸到 1.06 倍）：花瓣的外緣剛好蓋住觸發圈。 */
const BUD_REACH = 1.2 * 1.06;

interface Bud {
  readonly marker: VineMarker;
  readonly yaw: number;
  /** 收緊 0–1、甩出剩下的時間（s）。 */
  tight: number;
  fling: number;
}

export class GardenHazardVisuals {
  readonly root = new THREE.Group();
  readonly config: SporeVisualConfig;
  private readonly mistMat: THREE.ShaderMaterial;
  private mist: THREE.InstancedMesh | null = null;
  private rafts: THREE.InstancedMesh[] = [];
  private budMeshes: THREE.InstancedMesh[] = [];
  private buds: Bud[] = [];
  private clouds: readonly SporeCloud[] = [];
  private movers: readonly Mover[] = [];
  private builtTop = 0;
  private readonly m = new THREE.Matrix4();

  constructor(
    scene: THREE.Object3D,
    /** 關卡材質（owner = 關卡 id，隨關卡釋放）。 */
    private readonly material: (id: string, owner: string) => THREE.Material,
    config: SporeVisualConfig = SPORE_VISUAL,
    /** 關卡貼圖座標的單位（m）。 */
    private readonly uvTileMeters = 5,
  ) {
    this.config = config;
    this.root.name = 'garden-hazards';
    this.mistMat = new THREE.ShaderMaterial({
      name: 'garden:mist',
      vertexShader: MIST_VS,
      fragmentShader: MIST_FS,
      uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: config.alpha }, uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    scene.add(this.root);
  }

  /** 換關卡：依標記重建（沒有機關時不留下任何網格）。 */
  rebuild(owner: string, clouds: readonly SporeCloud[], movers: readonly Mover[], vines: readonly VineMarker[] = []): void {
    this.clear();
    this.clouds = clouds;
    this.movers = movers;
    if (clouds.length > 0) {
      this.mist = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.mistMat, clouds.length * LAYERS);
      this.mist.name = 'garden:mist';
      this.mist.renderOrder = SPORE_RENDER_ORDER;
      this.mist.frustumCulled = false;
      this.root.add(this.mist);
      this.placeMist();
    }
    // 同一關的平台尺寸相同（3 × 0.4 × 3）；其他尺寸以縮放補足。
    if (movers.length > 0) this.rafts = this.piece('raft', { width: RAFT[0], depth: RAFT[2], height: RAFT[1] }, movers.length, owner, 'interactLine', 'garden:movers');
    if (vines.length > 0) {
      this.buds = vines.map((v) => ({ marker: v, yaw: Math.atan2(v.target[0] - v.pos[0], v.target[2] - v.pos[2]), tight: 0, fling: 0 }));
      this.budMeshes = this.piece('springBud', {}, vines.length, owner, 'groveSpring', 'garden:buds');
      this.placeBuds();
    }
    this.update(1, 0);
  }

  /** 一種構件的實例化網格：每個材質槽一個；燈的部分換成 lamp。 */
  private piece(kind: string, params: Record<string, number>, count: number, owner: string, lamp: string, name: string): THREE.InstancedMesh[] {
    return pieceGeometry(kind, params, 'domeGarden', this.uvTileMeters).map((p) => {
      const glow = p.material === 'lampWarm';
      const mesh = new THREE.InstancedMesh(p.geometry, this.material(glow ? lamp : p.material, owner), count);
      mesh.name = glow ? `${name}-glow` : name;
      mesh.castShadow = p.material === 'ruinStoneGarden';
      mesh.receiveShadow = !glow;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(mesh);
      return mesh;
    });
  }

  /** 彈射：這個墊子的花苞甩出去。 */
  launch(id: string): void {
    for (const b of this.buds) if (b.marker.id === id) b.fling = BUD_CONFIG.fling;
  }

  /** 花苞：靠近時收緊、蓄勢往後仰，彈射時往彈道的方向甩出再彈回。 */
  private placeBuds(): void {
    const c = BUD_CONFIG;
    for (let i = 0; i < this.buds.length; i++) {
      const b = this.buds[i]!;
      const f = b.fling > 0 ? Math.sin((b.fling / Math.max(0.01, c.fling)) * Math.PI) : 0;
      const k = (b.marker.radius / BUD_REACH) * (1 - c.squeeze * b.tight + 0.1 * f);
      const up = (b.marker.radius / BUD_REACH) * (1 + c.lift * b.tight + 1.4 * f);
      // 剪切：越高的花瓣往前（或往後）越多。
      const lean = c.lean * (3.2 * f - b.tight) * up;
      const [s, q] = [Math.sin(b.yaw), Math.cos(b.yaw)];
      const [x, y, z] = b.marker.pos;
      this.m.set(q * k, s * lean, s * k, x, 0, up, 0, y, -s * k, q * lean, q * k, z, 0, 0, 0, 1);
      for (const mesh of this.budMeshes) mesh.setMatrixAt(i, this.m);
    }
    for (const mesh of this.budMeshes) mesh.instanceMatrix.needsUpdate = true;
  }

  private placeMist(): void {
    const mesh = this.mist;
    if (!mesh) return;
    this.builtTop = this.config.top;
    this.clouds.forEach((c, i) => {
      for (let k = 0; k < LAYERS; k++) {
        this.m.makeScale(c.radius * 2, 1, c.radius * 2).setPosition(c.pos[0], c.pos[1] + 0.12 + (this.config.top - 0.12) * (k / (LAYERS - 1)), c.pos[2]);
        mesh.setMatrixAt(i * LAYERS + k, this.m);
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** 每畫面：平台以上一步 → 這一步插值（和玩家的插值同步）；霧的流動用畫面時間。feet = 玩家的腳底（花苞靠近時收緊）。 */
  update(alpha: number, time: number, dt = 0, feet: Readonly<{ x: number; y: number; z: number }> | null = null): void {
    if (this.mist) {
      if (this.builtTop !== this.config.top) this.placeMist();
      const u = this.mistMat.uniforms;
      (u.uColor!.value as THREE.Color).setHex(this.config.color);
      u.uAlpha!.value = this.config.alpha;
      u.uTime!.value = time;
    }
    if (this.buds.length > 0 && dt > 0) {
      for (const b of this.buds) {
        const [x, y, z] = b.marker.pos;
        const near = feet !== null && Math.abs(feet.y - y) < 3 && Math.hypot(feet.x - x, feet.z - z) < BUD_CONFIG.near;
        b.fling = Math.max(0, b.fling - dt);
        b.tight += ((near && b.fling <= 0 ? 1 : 0) - b.tight) * Math.min(1, dt * BUD_CONFIG.tighten);
      }
      this.placeBuds();
    }
    if (this.rafts.length === 0) return;
    for (let i = 0; i < this.movers.length; i++) {
      const o = this.movers[i]!;
      const [w, h, d] = o.marker.size;
      const x = o.previous.x + (o.current.x - o.previous.x) * alpha;
      const y = o.previous.y + (o.current.y - o.previous.y) * alpha;
      const z = o.previous.z + (o.current.z - o.previous.z) * alpha;
      this.m.makeScale(w / RAFT[0], h / RAFT[1], d / RAFT[2]).setPosition(x, y - h / 2, z);
      for (const mesh of this.rafts) mesh.setMatrixAt(i, this.m);
    }
    for (const mesh of this.rafts) mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    // 離開花園後釋放霧的著色器（下次進入時在載入畫面重新編譯）。
    if (this.mist) this.mistMat.dispose();
    for (const mesh of [this.mist, ...this.rafts, ...this.budMeshes]) {
      if (!mesh) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.mist = null;
    this.rafts = [];
    this.budMeshes = [];
    this.buds = [];
    this.clouds = [];
    this.movers = [];
  }

  dispose(): void {
    this.clear();
    this.mistMat.dispose();
    this.root.removeFromParent();
  }
}
