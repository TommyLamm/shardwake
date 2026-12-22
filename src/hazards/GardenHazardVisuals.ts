// 穹頂花園機關的外觀（M5-04c）：移動平台（InstancedMesh ×2：本體與發光邊）、孢子霧（貼地的薄霧層，一個 draw call）。
// 霧的規則：最高只到膝蓋附近、最濃處的不透明度 ≤ alpha（預設 0.16），畫在所有預警之前（renderOrder 較小），所以地面圈、蓄力光都看得到。
import * as THREE from 'three';
import type { SporeCloud } from '@/hazards/gardenHazards';
import type { Mover } from '@/hazards/MoverSystem';
import type { ParamSpec } from '@/debug/DebugPanel';

export interface SporeVisualConfig {
  color: number;
  /** 單層最高不透明度、層數、最高一層離地的高度（m）。 */
  alpha: number;
  top: number;
}

export const SPORE_VISUAL: SporeVisualConfig = { color: 0xf2e2a8, alpha: 0.16, top: 0.75 };

export const SPORE_VISUAL_PANEL: Partial<Record<keyof SporeVisualConfig, ParamSpec>> = {
  color: { label: '霧色', params: { view: 'color' } },
  alpha: { label: '最高不透明度', min: 0, max: 0.4, step: 0.01 },
  top: { label: '霧高 m', min: 0.1, max: 2, step: 0.05 },
};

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
  float a = uAlpha * smoothstep(0.25, 0.75, n) * (1.0 - smoothstep(0.75, 1.0, r));
  gl_FragColor = vec4(uColor, a);
}
`;

export class GardenHazardVisuals {
  readonly root = new THREE.Group();
  readonly config: SporeVisualConfig;
  private readonly mistMat: THREE.ShaderMaterial;
  private mist: THREE.InstancedMesh | null = null;
  private body: THREE.InstancedMesh | null = null;
  private rim: THREE.InstancedMesh | null = null;
  private clouds: readonly SporeCloud[] = [];
  private movers: readonly Mover[] = [];
  private builtTop = 0;
  private readonly m = new THREE.Matrix4();

  constructor(
    scene: THREE.Object3D,
    /** 關卡材質（owner = 關卡 id，隨關卡釋放）。 */
    private readonly material: (id: string, owner: string) => THREE.Material,
    config: SporeVisualConfig = SPORE_VISUAL,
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
  rebuild(owner: string, clouds: readonly SporeCloud[], movers: readonly Mover[]): void {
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
    if (movers.length > 0) {
      const unit = (): THREE.BufferGeometry => {
        const g = new THREE.BoxGeometry(1, 1, 1);
        // 世界 UV 的近似：3 m 平台、5 m 一格。
        const uv = g.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.6, uv.getY(i) * 0.6);
        return g;
      };
      this.body = new THREE.InstancedMesh(unit(), this.material('gardenDeck', owner), movers.length);
      this.rim = new THREE.InstancedMesh(unit(), this.material('glowOrange', owner), movers.length);
      this.body.name = 'garden:movers';
      this.rim.name = 'garden:mover-rims';
      this.body.castShadow = this.body.receiveShadow = true;
      for (const mesh of [this.body, this.rim]) {
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.root.add(mesh);
      }
      this.update(1, 0);
    }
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

  /** 每畫面：平台以上一步 → 這一步插值（和玩家的插值同步）；霧的流動用畫面時間。 */
  update(alpha: number, time: number): void {
    if (this.mist) {
      if (this.builtTop !== this.config.top) this.placeMist();
      const u = this.mistMat.uniforms;
      (u.uColor!.value as THREE.Color).setHex(this.config.color);
      u.uAlpha!.value = this.config.alpha;
      u.uTime!.value = time;
    }
    if (!this.body || !this.rim) return;
    for (let i = 0; i < this.movers.length; i++) {
      const o = this.movers[i]!;
      const [w, h, d] = o.marker.size;
      const x = o.previous.x + (o.current.x - o.previous.x) * alpha;
      const y = o.previous.y + (o.current.y - o.previous.y) * alpha;
      const z = o.previous.z + (o.current.z - o.previous.z) * alpha;
      this.body.setMatrixAt(i, this.m.makeScale(w, h, d).setPosition(x, y - h / 2, z));
      this.rim.setMatrixAt(i, this.m.makeScale(w + 0.06, 0.08, d + 0.06).setPosition(x, y - h * 0.4, z));
    }
    this.body.instanceMatrix.needsUpdate = true;
    this.rim.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    // 離開花園後釋放霧的著色器（下次進入時在載入畫面重新編譯）。
    if (this.mist) this.mistMat.dispose();
    for (const mesh of [this.mist, this.body, this.rim]) {
      if (!mesh) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.mist = this.body = this.rim = null;
    this.clouds = [];
    this.movers = [];
  }

  dispose(): void {
    this.clear();
    this.mistMat.dispose();
    this.root.removeFromParent();
  }
}
