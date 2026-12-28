// 特效工具箱（M7-06）：play(id, …) 依配方在時間軸上生成圖層，句柄可以移動、改進度、停止。
//
// 每畫面的工作（沒有特效時只剩一個判斷）：
//   1. 推進每個句柄的時間（敵方與環境用世界時間：時間緩流時變慢；己方用遊戲時間）、跟隨目標、換階段、生成到期的圖層
//   2. VfxDirector 估計填色量並決定刪減
//   3. 把句柄狀態寫進一張 5 × 128 的貼圖；粒子的位置與淡出全部在著色器裡依句柄時間計算
// 繪製由世界效果（高、極致：有深度貼圖，軟粒子與投影貼花）或 VfxPass（低、中：沒有深度貼圖，改用離地高度與貼地平面）觸發，
// 兩者都在主場景之後、槍模之前。
import * as THREE from 'three';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import type { QualityLevel } from '@/core/quality';
import { Rng } from '@/core/Rng';
import type { DistortionField } from '@/fx/Distortion';
import type { FxLightPool, FxLightPriority } from '@/fx/FxLightPool';
import { FX_LOOK_UNIFORMS } from '@/fx/instanced';
import { COLOR_ROLE_IDS, COMBAT_ROLE_IDS, createTimeState, MATTER, MATTER_IDS, PRIORITIES, ROLE_PALETTE, roleColor, threatEnvelope, type CombatRole, type PriorityId } from '@/fx/language/VisualLanguage';
import { BOLT_PIXEL } from '@/fx/PlasmaBolts';
import type { Sparks, SparkSpawn } from '@/fx/Sparks';
import { HANDLE_TEXELS, HOLD_FADE, SHARED_LOOK } from '@/fx/vfx/glsl';
import { layerRole, spawnLayer, type SpawnContext, type VfxPools } from '@/fx/vfx/spawn';
import { FLIPBOOK_FRAGMENT, FLIPBOOK_VERTEX, MARK_FRAGMENT, MARK_VERTEX, RIBBON_FRAGMENT, RIBBON_VERTEX, SHARD_FRAGMENT, SHARD_VERTEX, VOLUME_FRAGMENT, VOLUME_VERTEX } from '@/fx/vfx/shaders';
import { budgetFor, RIBBON_SEGMENTS, VFX_CAPACITY, VFX_HANDLES, VFX_MAX_SCALE, VFX_STYLE, type PoolKind, type VfxStyle } from '@/fx/vfx/VfxConfig';
import { pickSustained, VfxDirector, type SustainedEntry } from '@/fx/vfx/VfxDirector';
import { VfxPool, type SlotClock } from '@/fx/vfx/VfxPool';
import { compileRecipe, LAYER_KINDS, VFX_PHASES, type CompiledLayer, type CompiledRecipe, type DistortLayer, type LayerKind, type LightLayer, type SparkLayer, type VfxContext, type VfxPhase, type VfxRecipe } from '@/fx/vfx/VfxRecipe';
import { VfxTextures, type SheetSource } from '@/fx/vfx/VfxTextures';
import type { Vec3Like } from '@/physics/Physics';
import { LIT_LIMIT } from '@/world/LookProfile';

/** 特效跟著走的東西：每畫面讀 position；alive 變成 false 時特效自己結束。 */
export interface VfxTarget {
  readonly position: Readonly<Vec3Like>;
  readonly alive?: boolean;
}

export interface VfxPlayOptions {
  pos?: Readonly<Vec3Like>;
  /** 表面的法線（預設朝上）。 */
  normal?: Readonly<Vec3Like>;
  /** 判定半徑（m）：配方是 radius: 'gameplay' 時必填，直接傳遊戲數值，不要自己加減。 */
  radius?: number;
  /** 只有固定半徑的配方可以縮放。 */
  scale?: number;
  /** 跟隨並在它消失時回收；持續特效的「每個目標最多兩種」也以它計算。 */
  target?: VfxTarget;
  /** 相對於目標的位移（m）。 */
  offset?: Readonly<Vec3Like>;
  /** 預兆與作用的秒數（覆寫配方）。 */
  warn?: number;
  active?: number;
  duration?: number;
  /** 固定的種子（預設 = 遞增的編號）。特效的亂數與遊戲的亂數無關。 */
  seed?: number;
  /** ribbon 的 path: 'link' 要連到的點（世界座標，最多 8 個）。 */
  links?: readonly Readonly<Vec3Like>[];
  /** 整個特效的不透明度 0–1（預設 1）：跑牆的晶紋隨剩餘時間變暗（M7-18）。 */
  gain?: number;
}

const MAX_LINKS = 8;

/** 一次播放。特效結束後，所有方法都沒有作用（可以放心留著參考）。 */
export class VfxHandle {
  /** 同一個目標已經有兩種更重要的持續特效，這一種沒有播放：改用圖示顯示（M7-20）。 */
  suppressed = false;

  constructor(private readonly vfx: VfxSystem, readonly id: string, readonly slot: number, readonly gen: number) {}

  get alive(): boolean {
    return this.slot >= 0 && this.vfx.isAlive(this.slot, this.gen);
  }

  move(pos: Readonly<Vec3Like>, normal?: Readonly<Vec3Like>): void {
    if (this.alive) this.vfx.moveHandle(this.slot, pos, normal);
  }

  /** 刻度盤（ring: 'dial'）的進度 0–1。 */
  setProgress(v: number): void {
    if (this.alive) this.vfx.records[this.slot]!.progress = Math.min(1, Math.max(0, v));
  }

  /** 火舌往哪裡拖（世界座標；每公尺高偏多少公尺）。跟著移動的目標每畫面設定。 */
  setDrag(x: number, y: number, z: number): void {
    if (this.alive) this.vfx.records[this.slot]!.drag.set(x, y, z);
  }

  /** 進入結束階段；now = 立刻消失，不播放收尾。 */
  stop(now = false): void {
    if (this.alive) this.vfx.stopHandle(this.slot, now);
  }
}

interface HandleRecord {
  gen: number;
  live: boolean;
  id: string;
  recipe: CompiledRecipe;
  priority: PriorityId;
  world: boolean;
  age: number;
  warn: number;
  active: number;
  /** 爆發後幾秒結束。 */
  duration: number;
  stopAt: number;
  /** 最後一個實例的結束時間（句柄時間）。 */
  lastEnd: number;
  next: Record<VfxPhase, number>;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  radius: number;
  progress: number;
  drag: THREE.Vector3;
  /** 超支時殘留提早淡出（1 = 正常）。 */
  fade: number;
  sun: number;
  target: VfxTarget | null;
  offset: THREE.Vector3;
  rng: Rng;
  variant: number;
  links: number;
  linkEnds: Float32Array;
  lightKeys: string[];
  /** 播放時的遊戲時間（合併重複用）。 */
  started: number;
}

interface HeldDistort {
  slot: number;
  gen: number;
  layer: DistortLayer | null;
  birth: number;
  end: number;
}

interface HeldLight {
  slot: number;
  gen: number;
  layer: LightLayer | null;
  key: string;
  next: number;
}

export interface VfxSystemOptions {
  camera: THREE.PerspectiveCamera;
  textures: SheetSource;
  /** 上傳序列圖用；無頭測試省略。 */
  renderer?: THREE.WebGLRenderer;
  lights: FxLightPool;
  distortion?: DistortionField;
  sun?: { light: THREE.DirectionalLight; hemi: THREE.HemisphereLight; direction: () => Readonly<THREE.Vector3> };
  /** 某個位置照不照得到太陽（MaterialLibrary.openness）。 */
  openness?: (p: Readonly<THREE.Vector3>) => number;
  getBloomThreshold: () => number;
  /** 世界的時間倍率（時間緩流，OverdriveSystem.timeScale）。 */
  getWorldScale?: () => number;
  /** 舊的火花（配方的 sparks 圖層）；只有 WeaponFx 建立之後才有。 */
  sparks?: { sparks: Sparks; readonly time: number };
  style?: VfxStyle;
  director?: VfxDirector;
}

/** 測試用的最小 renderer 介面。 */
type Draws = Pick<THREE.WebGLRenderer, 'setRenderTarget' | 'render'>;

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Color();
const _q = new THREE.Quaternion();
const _spark: SparkSpawn = { count: 0, speed: 0, size: 0, life: 0, color: 0, intensity: 1 };
const FX_LIGHT_PRIORITY: Readonly<Record<PriorityId, FxLightPriority>> = { P0: 0, P1: 1, P2: 1, P3: 3 };
/** 每種圖層在同一個優先級內的先後（後面的畫在上面）；邊框一定最上面。 */
const LAYER_ORDER: Readonly<Record<PoolKind, number>> = { ground: 0, volume: 1, shard: 2, flipbook: 3, ribbon: 4, ring: 5 };
const PATH_W = (RIBBON_SEGMENTS + 1) * 4;
/** 敵方預警（移到這個場景之後）的繪製順序：蓋在所有特效上面。 */
const TELEGRAPH_ORDER = PRIORITIES.P0.renderOrder + 9;

export class VfxSystem implements GameSystem {
  readonly name = 'vfx';
  /** 在武器與狀態特效之後、渲染升級（光源、扭曲）之前。 */
  readonly order = SystemOrder.fx + 15;
  readonly scene = new THREE.Scene();
  readonly pools: VfxPools;
  readonly textures: VfxTextures;
  readonly director: VfxDirector;
  readonly style: VfxStyle;
  readonly records: HandleRecord[] = [];
  readonly stats = { played: 0, dropped: 0, live: 0, cpuMs: 0 };
  /** 展示台：單獨關掉光與扭曲（其他圖層在 pools 的 enabled）。 */
  readonly show = { light: true, distort: true, sparks: true };
  private readonly recipes = new Map<string, VfxRecipe>();
  private readonly compiled = new Map<string, CompiledRecipe>();
  private context: VfxContext = { quality: 'high', particleScale: 1, reduceFlash: false, reduceMotion: false };
  private readonly table: Float32Array;
  private readonly tableTexture: THREE.DataTexture;
  private readonly paths: Float32Array;
  private readonly pathTexture: THREE.DataTexture;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly palette: THREE.Vector3[] = [];
  private paletteVersion = -1;
  private readonly adopted: THREE.Mesh[] = [];
  private readonly overlays: THREE.Object3D[] = [];
  /** 敵方預警現在掛在哪個場景（見 lend）。 */
  private host: THREE.Scene;
  private lent = false;
  /** 共用 uniform 與混合狀態的外部材質（敵方預警，見 share）。 */
  private readonly shared: THREE.ShaderMaterial[] = [];
  private readonly distorts: HeldDistort[] = [];
  private readonly lights: HeldLight[] = [];
  private readonly env = createTimeState();
  private readonly spawnCtx: SpawnContext;
  private readonly sustained: SustainedEntry[] = [];
  private readonly sustainedSlots: number[] = [];
  private readonly live: number[] = [];
  private readonly unsource: (() => void) | undefined;
  private rng: Rng | null = null;
  private readonly rand = (): number => this.rng!.float();
  private seq = 0;
  private time = 0;
  private dirty = false;

  constructor(private readonly o: VfxSystemOptions) {
    this.host = this.scene;
    this.style = o.style ?? VFX_STYLE;
    this.director = o.director ?? new VfxDirector();
    this.textures = new VfxTextures(o.textures);
    this.scene.name = 'vfx';
    this.table = new Float32Array(HANDLE_TEXELS * VFX_HANDLES * 4);
    this.tableTexture = floatTexture(this.table, HANDLE_TEXELS, VFX_HANDLES, 'vfx:handles');
    for (let i = 0; i < COLOR_ROLE_IDS.length + 1 + MATTER_IDS.length; i++) this.palette.push(new THREE.Vector3(1, 1, 1));
    const rows = Math.ceil((VFX_CAPACITY.ribbon.back + VFX_CAPACITY.ribbon.front) * capacityScale('ribbon'));
    this.paths = new Float32Array(PATH_W * rows);
    this.pathTexture = floatTexture(this.paths, RIBBON_SEGMENTS + 1, rows, 'vfx:paths');
    const v4 = (): THREE.IUniform => ({ value: new THREE.Vector4() });
    const v3 = (): THREE.IUniform => ({ value: new THREE.Vector3() });
    const sunDir = v3();
    this.uniforms = {
      tHandle: { value: this.tableTexture },
      tPath: { value: this.pathTexture },
      tSheets: this.textures.sheets,
      tNoise: this.textures.noise,
      tGlyph: this.textures.glyph,
      tLinear: { value: null },
      uDepthOn: { value: 0 },
      uRes: v4(),
      uPixel: { value: 0 },
      uProjInv: { value: new THREE.Vector2(1, 1) },
      uCamWorld: { value: o.camera.matrixWorld },
      uGuard: v4(),
      uStyle: v4(),
      uSoft: { value: 0.5 },
      uMinPx: { value: 3 },
      uPal: { value: this.palette },
      uBloom: v4(),
      uSunDir: sunDir,
      uSunDirV: sunDir,
      uSunCol: v3(),
      uSkyCol: v3(),
      uGroundCol: v3(),
      ...SHARED_LOOK,
    };
    this.pools = this.buildPools();
    for (let i = 0; i < VFX_HANDLES; i++) this.records.push(createRecord());
    for (let i = 0; i < 32; i++) this.distorts.push({ slot: 0, gen: -1, layer: null, birth: 0, end: 0 });
    for (let i = 0; i < 16; i++) this.lights.push({ slot: 0, gen: -1, layer: null, key: '', next: 0 });
    this.unsource = o.distortion?.addSource((f) => this.writeDistortion(f));
    this.spawnCtx = {
      ...{ pools: this.pools, recipe: null as unknown as VfxRecipe, slot: 0, gen: 0, birth: 0, radius: 1, bounce: true, variant: 0, glow: 1, rand: this.rand, paths: this.paths },
      ...{ linkEnds: new Float32Array(0), links: 0 },
      touchPath: (row) => {
        this.pathTexture.addUpdateRange(row * PATH_W, PATH_W);
        this.pathTexture.needsUpdate = true;
      },
    };
  }

  private buildPools(): VfxPools {
    const clock: SlotClock = { generation: (s) => (this.records[s]!.live ? this.records[s]!.gen : -2), age: (s) => this.records[s]!.age };
    const mat = (name: string, vertexShader: string, fragmentShader: string, o: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial => {
      const m = new THREE.ShaderMaterial({
        ...{ name: `vfx:${name}`, vertexShader, fragmentShader, uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false },
        // 預乘 alpha；緩衝的 alpha 加上覆蓋率（世界效果的合成用它把遮蔽蓋掉，見 worldEffectShaders）。
        ...{ blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor },
        ...o,
      });
      return m;
    };
    const mark = mat('mark', MARK_VERTEX, MARK_FRAGMENT, { side: THREE.BackSide });
    const pool = (kind: PoolKind, g: THREE.BufferGeometry, m: THREE.ShaderMaterial): VfxPool => {
      const c = VFX_CAPACITY[kind];
      const k = capacityScale(kind);
      return new VfxPool(kind, g, m, { front: Math.ceil(c.front * k), back: Math.ceil(c.back * k) }, { front: PRIORITIES.P0.renderOrder + LAYER_ORDER[kind], back: PRIORITIES.P2.renderOrder + LAYER_ORDER[kind] }, clock);
    };
    const box = boxGeometry();
    const pools: VfxPools = {
      ground: pool('ground', box, mark),
      volume: pool('volume', gridGeometry(48, 20), mat('volume', VOLUME_VERTEX, VOLUME_FRAGMENT)),
      shard: pool('shard', rockGeometry(), mat('shard', SHARD_VERTEX, SHARD_FRAGMENT, { depthWrite: true })),
      flipbook: pool('flipbook', octagonGeometry(), mat('flipbook', FLIPBOOK_VERTEX, FLIPBOOK_FRAGMENT)),
      ribbon: pool('ribbon', stripGeometry(), mat('ribbon', RIBBON_VERTEX, RIBBON_FRAGMENT)),
      ring: pool('ring', box, mark),
    };
    for (const p of Object.values(pools)) this.scene.add((p as VfxPool).back.mesh, (p as VfxPool).front.mesh);
    return pools;
  }

  // ── 配方 ──

  /** 註冊配方（同樣的 id 會取代，展示台即時編輯用）。 */
  register(list: readonly VfxRecipe[]): void {
    for (const r of list) {
      this.recipes.set(r.id, r);
      this.compiled.delete(r.id);
    }
  }

  has(id: string): boolean {
    return this.recipes.has(id);
  }

  list(): VfxRecipe[] {
    return [...this.recipes.values()];
  }

  /** 改過配方的內容後呼叫；省略 id = 全部重新編譯。 */
  invalidate(id?: string): void {
    if (id === undefined) this.compiled.clear();
    else this.compiled.delete(id);
  }

  compile(id: string): CompiledRecipe {
    let c = this.compiled.get(id);
    if (!c) {
      const r = this.recipes.get(id);
      if (!r) throw new Error(`沒有特效配方「${id}」`);
      c = compileRecipe(r, { ...this.context, density: this.style.density });
      this.compiled.set(id, c);
    }
    return c;
  }

  /** 畫質與無障礙設定；只影響之後生成的圖層。 */
  setContext(c: Partial<VfxContext>): void {
    const next = { ...this.context, ...c };
    if (Object.keys(next).every((k) => next[k as keyof VfxContext] === this.context[k as keyof VfxContext])) return;
    this.context = next;
    this.compiled.clear();
    this.applyBudget();
  }

  get quality(): QualityLevel {
    return this.context.quality;
  }

  get reduced(): Readonly<VfxContext> {
    return this.context;
  }

  // ── 播放 ──

  play(id: string, o: Readonly<VfxPlayOptions> = {}): VfxHandle {
    const c = this.compile(id);
    const r = c.recipe;
    const pos = o.pos ?? o.target?.position;
    if (!pos) throw new Error(`特效「${id}」：需要 pos 或 target`);
    if (r.radius === 'gameplay' && !(o.radius! > 0)) throw new Error(`特效「${id}」：radius 是 gameplay，呼叫端要傳入判定半徑`);
    const radius = r.radius === 'gameplay' ? o.radius! : r.radius * (o.scale ?? 1);
    this.stats.played++;
    const none = (suppressed: boolean): VfxHandle => {
      const h = new VfxHandle(this, id, -1, 0);
      h.suppressed = suppressed;
      return h;
    };
    if (!this.director.allows(r.priority)) return none(false);
    if (c.merge && !o.target) {
      const slot = this.mergeInto(id, pos, radius);
      if (slot >= 0) return new VfxHandle(this, id, slot, this.records[slot]!.gen);
    }
    if (r.sustained && o.target) {
      const drop = this.makeRoom(id, r.priority, o.target);
      if (drop === -2) {
        this.director.stats.suppressed++;
        return none(true);
      }
      if (drop >= 0) this.stopHandle(drop, false);
    }
    const slot = this.allocate(r.priority);
    if (slot < 0) {
      this.stats.dropped++;
      return none(false);
    }
    const h = this.records[slot]!;
    h.live = true;
    h.id = id;
    h.recipe = c;
    h.priority = r.priority;
    h.world = r.owner === 'enemy' || r.owner === 'environment';
    h.age = 0;
    h.warn = Math.max(0, o.warn ?? r.warn ?? 0);
    h.active = Math.max(0, o.active ?? r.active ?? 0);
    h.duration = o.duration ?? c.duration;
    h.stopAt = Infinity;
    h.lastEnd = 0;
    h.next.omen = h.next.burst = h.next.linger = h.next.end = 0;
    h.radius = radius;
    h.progress = 0;
    h.drag.set(0, 0, 0);
    h.fade = o.gain ?? 1;
    h.target = o.target ?? null;
    h.offset.set(o.offset?.x ?? 0, o.offset?.y ?? 0, o.offset?.z ?? 0);
    h.pos.set(pos.x, pos.y, pos.z);
    if (h.target) h.pos.add(h.offset);
    orient(h.quat, o.normal);
    const seed = o.seed ?? ++this.seq;
    h.rng = new Rng(seed);
    h.variant = Math.abs(seed) % 6;
    h.started = this.time;
    h.sun = this.o.openness ? smooth(0.35, 0.75, this.o.openness(_v.copy(h.pos).setY(h.pos.y + 1.2))) : 1;
    h.links = 0;
    if (o.links) {
      _q.copy(h.quat).invert();
      for (const p of o.links) {
        if (h.links >= MAX_LINKS) break;
        _v.set(p.x, p.y, p.z).sub(h.pos).applyQuaternion(_q).divideScalar(radius).toArray(h.linkEnds, h.links++ * 3);
      }
    }
    this.advanceHandle(slot, h, 0);
    this.dirty = true;
    return new VfxHandle(this, id, slot, h.gen);
  }

  /** 立刻合成一個：剛剛在附近播過同一種，就把它的範圍擴大到兩個都包得住。 */
  private mergeInto(id: string, pos: Readonly<Vec3Like>, radius: number): number {
    const win = this.director.mergeWindow;
    for (const i of this.live) {
      const h = this.records[i]!;
      if (!h.live || h.id !== id || h.target || this.time - h.started > win || h.stopAt !== Infinity) continue;
      const u = mergeCircle(h.pos, h.radius, pos, radius, this.director.config.mergeDistance);
      if (!u) continue;
      h.pos.set(u.x, u.y, u.z);
      h.radius = u.radius;
      this.director.stats.merged++;
      return i;
    }
    return -1;
  }

  private makeRoom(id: string, priority: PriorityId, target: VfxTarget): number {
    this.sustained.length = 0;
    this.sustainedSlots.length = 0;
    for (const i of this.live) {
      const h = this.records[i]!;
      if (!h.live || h.target !== target || !h.recipe.recipe.sustained || h.stopAt !== Infinity) continue;
      if (h.id === id) return i; // 同一種重播：換掉舊的。
      this.sustained.push(h);
      this.sustainedSlots.push(i);
    }
    const k = pickSustained(this.sustained, { id, priority }, this.director.config.perTarget);
    return k >= 0 ? this.sustainedSlots[k]! : k;
  }

  /** 空的句柄；滿了就取代最不重要、最舊的（不會為了 P2 取代 P0、P1）。 */
  private allocate(priority: PriorityId): number {
    let worst = -1;
    for (let i = 0; i < VFX_HANDLES; i++) {
      const h = this.records[i]!;
      if (!h.live) {
        // 這一畫面剛收掉的句柄還在清單裡：不重複加入，否則時間會走兩倍快。
        if (!this.live.includes(i)) this.live.push(i);
        return i;
      }
      if (h.priority < priority) continue;
      const w = worst < 0 ? null : this.records[worst]!;
      if (!w || h.priority > w.priority || (h.priority === w.priority && h.started < w.started)) worst = i;
    }
    if (worst >= 0) this.records[worst]!.gen = nextGen(this.records[worst]!.gen);
    return worst;
  }

  isAlive(slot: number, gen: number): boolean {
    const h = this.records[slot]!;
    return h.live && h.gen === gen;
  }

  moveHandle(slot: number, pos: Readonly<Vec3Like>, normal?: Readonly<Vec3Like>): void {
    const h = this.records[slot]!;
    h.pos.set(pos.x, pos.y, pos.z);
    if (normal) orient(h.quat, normal);
  }

  stopHandle(slot: number, now: boolean): void {
    const h = this.records[slot]!;
    if (now) this.release(h);
    else if (h.stopAt === Infinity) h.stopAt = h.age;
  }

  /** 停掉某個目標身上的全部特效。 */
  stopTarget(target: VfxTarget, now = false): void {
    for (const i of this.live) if (this.records[i]!.live && this.records[i]!.target === target) this.stopHandle(i, now);
  }

  private release(h: HandleRecord): void {
    h.live = false;
    h.gen = nextGen(h.gen);
    h.target = null;
  }

  // ── 時間軸 ──

  /** 推進一個句柄：到了時間的圖層以「排定的時間」出生，所以畫面更新率不影響外觀。 */
  private advanceHandle(slot: number, h: HandleRecord, dt: number): void {
    h.age += dt;
    const c = h.recipe;
    const burst = h.warn;
    if (h.stopAt === Infinity && h.age >= burst + h.duration) h.stopAt = burst + h.duration;
    for (const p of VFX_PHASES) {
      const list = c.phases[p];
      let k = h.next[p];
      if (k >= list.length) continue;
      const start = p === 'omen' ? 0 : p === 'burst' ? burst : p === 'linger' ? burst + c.lingerAt : h.stopAt;
      if (p === 'omen' && burst <= 0) {
        h.next[p] = list.length;
        continue;
      }
      while (k < list.length && h.age >= start + list[k]!.at) {
        const birth = start + list[k]!.at;
        // 停止之後不再生成新的（除了收尾）；預兆在爆發時結束。
        if (p === 'end' || birth <= h.stopAt) this.spawn(slot, h, list[k]!, birth, p);
        k++;
      }
      h.next[p] = k;
    }
  }

  private spawn(slot: number, h: HandleRecord, cl: CompiledLayer, birth: number, phase: VfxPhase): void {
    const r = h.recipe.recipe;
    const l = cl.layer;
    // 預兆的 hold = 直到爆發。
    if (phase === 'omen' && l.life === 'hold') {
      // 爆發沒有自己的邊框時，預兆的邊框留到作用時間結束。
      const keep = 'frame' in l && l.frame === true && !h.recipe.phases.burst.some((x) => 'frame' in x.layer && x.layer.frame);
      cl = { ...cl, layer: { ...l, life: Math.max(0.01, h.warn - birth) + (keep ? Math.max(0.12, h.active) : 0) } };
    } else if ('frame' in l && l.frame && phase === 'burst' && r.duration !== 'hold') {
      // 邊框在作用時間結束時消失（threatEnvelope 控制），實例留到那之後即可。
      const life = Math.max(0.12, h.active) + 0.02;
      cl = { ...cl, layer: { ...l, life } };
    }
    if (cl.kind === 'light') return this.spawnLight(slot, h, l as LightLayer, birth);
    if (cl.kind === 'distort') return this.spawnDistort(slot, h, l as DistortLayer, birth);
    if (cl.kind === 'sparks') return this.spawnSparks(h, l as SparkLayer, cl.count);
    if (cl.kind === 'flipbook' && !this.textures.ready) return;
    const s = this.spawnCtx;
    s.recipe = r;
    s.slot = slot;
    s.gen = h.gen;
    s.birth = birth;
    s.radius = h.radius;
    s.bounce = this.context.quality === 'high' || this.context.quality === 'ultra';
    s.variant = h.variant;
    s.glow = r.owner === 'player' ? this.style.glow : 1;
    s.linkEnds = h.linkEnds;
    s.links = h.links;
    this.rng = h.rng;
    const end = spawnLayer(s, cl);
    if (end !== Infinity && end > h.lastEnd) h.lastEnd = end;
  }

  private spawnLight(slot: number, h: HandleRecord, l: LightLayer, birth: number): void {
    if (!this.show.light) return;
    if (l.life !== 'hold') return this.requestLight(h, l, l.life, `${slot}`, l.fade ?? 2);
    for (const q of this.lights) {
      if (q.layer && this.isAlive(q.slot, q.gen)) continue;
      Object.assign(q, { slot, gen: h.gen, layer: l, key: `vfx:${slot}:${h.gen}`, next: birth });
      return;
    }
  }

  private requestLight(h: HandleRecord, l: LightLayer, life: number, key: string, fade: number): void {
    // 光在表面上方：貼著地面的光只照得到一小圈。
    _v.set(l.pos?.[0] ?? 0, l.pos?.[1] ?? 0.3, l.pos?.[2] ?? 0).multiplyScalar(h.radius).applyQuaternion(h.quat).add(h.pos);
    const power = l.light * (this.context.reduceFlash ? this.style.calmLight : 1) * (h.world ? 1 : this.style.glow);
    // 低、中畫質沒有位置：回傳 null，畫面靠圖層自己的發光。
    this.o.lights.request(FX_LIGHT_PRIORITY[h.priority], _v, roleColor(layerRole(h.recipe.recipe, l)), power, life, { distance: l.lightM ?? 12, fade, key: `vfx:${key}` });
  }

  private spawnDistort(slot: number, h: HandleRecord, l: DistortLayer, birth: number): void {
    const field = this.o.distortion;
    if (!field || !this.show.distort || this.context.quality === 'low' || this.context.quality === 'medium') return;
    if (l.distort === 'pulse') {
      _v.copy(h.pos);
      field.pulse(_v, l.r * h.radius, l.strength, l.life === 'hold' ? 0.5 : l.life);
      return;
    }
    for (const q of this.distorts) {
      if (q.layer && this.isAlive(q.slot, q.gen) && this.records[q.slot]!.age < q.end) continue;
      q.slot = slot;
      q.gen = h.gen;
      q.layer = l;
      q.birth = birth;
      q.end = l.life === 'hold' ? Infinity : birth + l.life;
      if (q.end !== Infinity) h.lastEnd = Math.max(h.lastEnd, q.end);
      return;
    }
  }

  private writeDistortion(field: DistortionField): void {
    if (this.live.length === 0) return;
    for (const q of this.distorts) {
      if (!q.layer) continue;
      if (!this.isAlive(q.slot, q.gen)) {
        q.layer = null;
        continue;
      }
      const h = this.records[q.slot]!;
      if (h.age >= q.end) continue;
      const age = h.age - q.birth;
      const out = q.end === Infinity ? 1 - smooth(0, HOLD_FADE, h.age - h.stopAt) : smooth(0, 0.3, q.end - h.age);
      const k = q.layer.strength * smooth(0, 0.2, age) * out * h.fade;
      const r = q.layer.r * h.radius;
      if (q.layer.distort === 'heat') field.heat(h.pos, r, r * 0.8, k);
      else field.lens(_v.set(q.layer.pos?.[0] ?? 0, q.layer.pos?.[1] ?? 0, q.layer.pos?.[2] ?? 0).multiplyScalar(h.radius).add(h.pos), r, k);
    }
  }

  private spawnSparks(h: HandleRecord, l: SparkLayer, count: number): void {
    const s = this.o.sparks;
    if (!s || !this.show.sparks) return;
    _spark.count = count;
    _spark.speed = l.speed;
    _spark.speedJitter = 0.7;
    _spark.spread = l.spread ?? 1;
    _spark.size = l.sizeM;
    _spark.life = l.life === 'hold' ? 0.6 : l.life;
    _spark.color = roleColor(layerRole(h.recipe.recipe, l));
    _spark.intensity = (l.glow ?? 2) * this.o.getBloomThreshold() * 1.6;
    _n.copy(_up).applyQuaternion(h.quat);
    _v.copy(h.pos).addScaledVector(_n, 0.1);
    s.sparks.spawn(s.time, _v, _n, _spark);
  }

  // ── 每畫面 ──

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    if (this.o.renderer) this.textures.upload(this.o.renderer);
    this.advance(frame.dt);
  }

  /** 推進 dt 秒（遊戲時間；無頭測試與展示台直接呼叫）。 */
  advance(dt: number): void {
    const { live, director } = this;
    this.time += Math.max(0, dt);
    if (live.length === 0) {
      if (this.dirty) this.settle();
      return;
    }
    const t0 = performance.now();
    const world = Math.max(0, dt) * (this.o.getWorldScale?.() ?? 1);
    director.beginFrame();
    let n = 0;
    for (let k = 0; k < live.length; k++) {
      const slot = live[k]!;
      const h = this.records[slot]!;
      if (h.live) this.stepHandle(slot, h, h.world ? world : Math.max(0, dt));
      if (h.live) live[n++] = slot;
      // 已經收掉的句柄不再寫整列：只更新世代，還沒過期的實例才會立刻消失（stop(true)、提早淡出）。
      else this.table[slot * HANDLE_TEXELS * 4 + 8] = h.gen;
    }
    live.length = n;
    director.endFrame();
    for (let k = 0; k < n; k++) this.writeRow(live[k]!);
    this.tableTexture.needsUpdate = true;
    this.updateLights();
    this.updatePools();
    this.stats.live = n;
    this.dirty = true;
    this.stats.cpuMs += (performance.now() - t0 - this.stats.cpuMs) * 0.1;
  }

  /** 最後一個特效剛結束：把實例池歸零，之後每畫面沒有成本。 */
  private settle(): void {
    this.dirty = false;
    this.stats.live = 0;
    this.stats.cpuMs = 0;
    this.director.reset();
    this.updatePools();
  }

  private updatePools(): void {
    const p = this.pools;
    p.ground.update();
    p.volume.update();
    p.shard.update();
    p.flipbook.update();
    p.ribbon.update();
    p.ring.update();
  }

  private stepHandle(slot: number, h: HandleRecord, dt: number): void {
    const { target, recipe } = h;
    if (target) {
      if (target.alive === false) {
        h.target = null;
        if (h.stopAt === Infinity) h.stopAt = h.age;
      } else h.pos.set(target.position.x + h.offset.x, target.position.y + h.offset.y, target.position.z + h.offset.z);
    }
    this.advanceHandle(slot, h, dt);
    const since = h.age - h.stopAt;
    // 超支：P2 的殘留提早淡出。
    const linger = h.age > h.warn + Math.max(0.25, h.active);
    if (this.director.fadeLinger && h.priority === 'P2' && linger && h.duration !== Infinity) {
      if (h.fade === 1) this.director.stats.fadedEarly++;
      h.fade = Math.max(0, h.fade - dt / this.director.config.lingerFade);
    }
    const done = since >= HOLD_FADE && h.age >= h.lastEnd && h.next.end >= recipe.phases.end.length;
    if (done || h.fade <= 0) {
      this.release(h);
      return;
    }
    this.addCost(h, linger);
  }

  /** 目前正在畫的圖層的填色量（畫面的幾倍）：貼地的依視角變扁，單一片最多蓋滿一個畫面。 */
  private addCost(h: HandleRecord, linger: boolean): void {
    const c = h.recipe;
    const cover = this.coverage(h) * h.fade;
    _n.copy(_up).applyQuaternion(h.quat);
    const slant = Math.max(0.15, Math.abs(_v.copy(this.o.camera.position).sub(h.pos).normalize().dot(_n)));
    // 貼花畫的是投影用的方盒：俯視的底面加上側面（環的中空部分也要讀深度）。
    const box = slant + Math.sqrt(1 - slant * slant) * (this.style.projectHeight / h.radius);
    let main = 0;
    let secondary = 0;
    for (const p of VFX_PHASES) {
      const start = p === 'omen' ? 0 : p === 'burst' ? h.warn : p === 'linger' ? h.warn + c.lingerAt : h.stopAt;
      const list = c.phases[p];
      for (let i = 0; i < h.next[p]; i++) {
        const l = list[i]!;
        const until = Math.min(start + l.at + l.span, p === 'omen' && l.span === Infinity ? h.warn : l.span === Infinity ? h.stopAt + HOLD_FADE : Infinity);
        if (h.age >= until) continue;
        const a = l.area * cover * (l.flat ? box : 1);
        const v = Math.min(l.count * MAX_FILL, a);
        if (l.layer.secondary) secondary += v;
        else main += v;
      }
    }
    this.director.add(h.priority, main, secondary, linger);
  }

  /** 1 m² 在這個特效的位置佔畫面多少 × 半徑²；鏡頭後面的為 0。 */
  private coverage(h: HandleRecord): number {
    const { camera } = this.o;
    _v.copy(h.pos).applyMatrix4(camera.matrixWorldInverse);
    if (_v.z > h.radius * 1.5) return 0;
    const d = Math.max(h.radius * 0.6, 1, -_v.z);
    const e = camera.projectionMatrix.elements;
    // 只算在畫面內的部分。
    const seen = inView((_v.x * e[0]!) / d, (h.radius * e[0]!) / d) * inView((_v.y * e[5]!) / d, (h.radius * e[5]!) / d);
    return Math.min(0.3, (h.radius * h.radius * e[0]! * e[5]!) / (4 * d * d)) * seen;
  }

  private writeRow(slot: number): void {
    const h = this.records[slot]!;
    const t = this.table;
    const o = slot * HANDLE_TEXELS * 4;
    const e = threatEnvelope(h.age, h.warn, h.active, this.context.reduceFlash, this.env);
    // 提早停止：邊框立刻消失 = 已經安全。
    const held = h.recipe.recipe.duration === 'hold';
    const frame = held && h.age >= h.warn ? (h.age >= h.stopAt ? 0 : 1) : e.frame;
    t[o] = h.pos.x;
    t[o + 1] = h.pos.y;
    t[o + 2] = h.pos.z;
    t[o + 3] = h.radius;
    h.quat.toArray(t, o + 4);
    t[o + 8] = h.gen;
    t[o + 9] = h.fade;
    t[o + 10] = h.age;
    t[o + 11] = Math.min(h.stopAt, 1e6);
    t[o + 12] = h.warn > 0 ? e.fill : 1;
    t[o + 13] = frame;
    t[o + 14] = e.frameScale;
    // 殘留的亮度由各圖層自己的淡出決定，這裡只給預兆與爆發的倍率（爆發的 2 倍已含在 glow 的上限裡）。
    t[o + 15] = h.age < h.warn ? (0.45 * e.brightness) : e.phase === 'burst' ? 1 : held ? 0.6 : 0.8;
    t[o + 16] = h.sun;
    t[o + 17] = h.pos.y;
    t[o + 18] = h.progress;
    t[o + 19] = this.director.thin(h.priority);
    h.drag.toArray(t, o + 20);
  }

  private updateLights(): void {
    for (const q of this.lights) {
      if (!q.layer) continue;
      const h = this.records[q.slot]!;
      if (!this.isAlive(q.slot, q.gen) || h.age >= h.stopAt) {
        q.layer = null;
        continue;
      }
      if (h.age < q.next) continue;
      q.next = h.age + 0.2;
      this.requestLight(h, q.layer, 0.45, q.key, 0.5);
    }
  }

  // ── 繪製 ──

  /** 把別的網格移到這個場景一起畫（敵方預警：一定在自己的特效上面）。 */
  adopt(mesh: THREE.Mesh): void {
    mesh.removeFromParent();
    mesh.renderOrder = TELEGRAPH_ORDER;
    this.host.add(mesh);
    this.adopted.push(mesh);
  }

  /** 一組敵方危險（Boss 的場地攻擊，M7-19）改畫在所有特效之上，仍在小兵的預警之下；彼此的順序不變。 */
  overlay(group: THREE.Object3D): void {
    group.removeFromParent();
    group.children.forEach((m) => {
      m.renderOrder = TELEGRAPH_ORDER - 1 + m.renderOrder / 100;
    });
    this.host.add(group);
    this.overlays.push(group);
  }

  /** 讓外部的材質使用這裡的深度、鏡頭與角色色（名稱相同的 uniform 換成同一個物件），混合與深度狀態也跟著切換。要在第一次編譯之前呼叫。 */
  share(material: THREE.ShaderMaterial): void {
    Object.assign(material.uniforms, this.uniforms);
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneMinusSrcAlphaFactor;
    material.blendDstAlpha = THREE.OneFactor;
    this.shared.push(material);
    this.setDepthMode(this.uniforms.uDepthOn!.value === 1);
  }

  /** 這一畫面有沒有東西要畫。 */
  get active(): boolean {
    if (this.lent) return false;
    for (const m of this.adopted) if (m.visible) return true;
    return this.live.length > 0 || this.danger;
  }

  private get danger(): boolean {
    for (const g of this.overlays) for (const m of g.children) if (m.visible) return true;
    return false;
  }

  /**
   * 沒有深度貼圖（低、中畫質）而且沒有特效在播放時，敵方預警交給主場景一起畫：結果相同，省掉另一個 pass（M7-19）。
   * 每畫面在畫主場景之前呼叫；main = null 表示一定要留在這裡（世界效果會處理）。
   */
  lend(main: THREE.Scene | null, width = 0, height = 0): void {
    for (let i = this.overlays.length - 1; i >= 0; i--) {
      // 重建外觀時整組被移走：不再管它。
      if (this.overlays[i]!.parent !== this.host) this.overlays.splice(i, 1);
    }
    const lent = main !== null && this.live.length === 0;
    const host = lent ? main : this.scene;
    if (host !== this.host) {
      for (const m of this.adopted) host.add(m);
      for (const g of this.overlays) host.add(g);
      this.host = host;
    }
    this.lent = lent;
    if (lent) this.frame(width, height, null);
  }

  /** 低、中沒有深度貼圖：貼花改用深度測試的平面，緩衝的 alpha 不動。只改狀態，不重新編譯。 */
  private setDepthMode(on: boolean): void {
    this.uniforms.uDepthOn!.value = on ? 1 : 0;
    this.pools.ring.material.depthTest = !on;
    for (const p of Object.values(this.pools) as VfxPool[]) p.material.blendSrcAlpha = on ? THREE.OneFactor : THREE.ZeroFactor;
    for (const m of this.shared) {
      // 有深度貼圖：地面是投影盒的背面，只留下「場景在盒子裡或前面」的像素，其他由硬體剔除；直立的形狀把深度推到最遠，自己淡出。
      m.depthFunc = on ? THREE.GreaterEqualDepth : THREE.LessEqualDepth;
      m.blendSrcAlpha = on ? THREE.OneFactor : THREE.ZeroFactor;
    }
  }

  /** 畫進 target（主場景的緩衝，保留顏色與深度）；linear = 半解析度線性深度（沒有時為 null）。 */
  draw(renderer: Draws, target: THREE.WebGLRenderTarget, linear: THREE.Texture | null): void {
    this.frame(target.width, target.height, linear);
    // 有 Boss 的危險圖形時碎石不寫深度：不然擋在前面的飛石會把光牆、澆道挖掉。
    this.pools.shard.material.depthWrite = !this.danger;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.o.camera);
    this.uniforms.tLinear!.value = null;
  }

  private frame(width: number, height: number, linear: THREE.Texture | null): void {
    const u = this.uniforms;
    if ((u.uDepthOn!.value === 1) !== (linear !== null)) this.setDepthMode(linear !== null);
    u.tLinear!.value = linear;
    (u.uRes!.value as THREE.Vector4).set(width, height, 1 / width, 1 / height);
    u.uPixel!.value = 1 / height;
    BOLT_PIXEL.value = 2 / height;
    const e = this.o.camera.projectionMatrix.elements;
    (u.uProjInv!.value as THREE.Vector2).set(1 / e[0]!, 1 / e[5]!);
    this.updateLook();
  }

  private updateLook(): void {
    const u = this.uniforms;
    const s = this.style;
    (u.uGuard!.value as THREE.Vector4).set(s.guardDeg, s.guardAfter, s.guardAlpha, 0);
    (u.uStyle!.value as THREE.Vector4).set(s.maxScreen, s.nearFade, s.farFade, s.projectHeight);
    u.uSoft!.value = s.softness;
    u.uMinPx!.value = s.minPixels;
    const threshold = this.o.getBloomThreshold();
    (u.uBloom!.value as THREE.Vector4).set(threshold, threshold * LIT_LIMIT, FX_LOOK_UNIFORMS.uRim.value * s.rim, this.context.reduceFlash ? s.calmGlow : 0);
    const sun = this.o.sun;
    if (sun) {
      const k = 1 / Math.PI;
      setRgb(u.uSunCol!.value as THREE.Vector3, sun.light.color, sun.light.intensity * k);
      // 半球光 + 環境反射的漫射（約等於再加六成）。
      // 環境反射沒有半球光那麼飽和：混七成灰，煙的底部才不會偏橘、石塊不會偏藍。
      ambient(u.uSkyCol!.value as THREE.Vector3, sun.hemi.color, sun.hemi.intensity * k * 1.6);
      ambient(u.uGroundCol!.value as THREE.Vector3, sun.hemi.groundColor, sun.hemi.intensity * k * 1.6);
      (u.uSunDir!.value as THREE.Vector3).copy(sun.direction() as THREE.Vector3);
    }
    if (this.paletteVersion === ROLE_PALETTE.version) return;
    this.paletteVersion = ROLE_PALETTE.version;
    COMBAT_ROLE_IDS.forEach((r: CombatRole, i) => {
      _c.set(roleColor(r));
      const lum = _c.r * 0.2126 + _c.g * 0.7152 + _c.b * 0.0722;
      // 亮度正規化成 1；飽和的深色（紅、藍）不完全補足，否則單一頻道太亮，色調映射後會變白。
      setRgb(this.palette[i]!, _c, 1 / Math.max(lum, 0.45 * Math.max(_c.r, _c.g, _c.b), 1e-3));
    });
    MATTER_IDS.forEach((m, i) => setRgb(this.palette[COLOR_ROLE_IDS.length + 1 + i]!, _c.set(MATTER[m]), 1));
  }

  // ── 監看與回收 ──

  /** 每種圖層使用中的實例數。 */
  usage(): Record<PoolKind, number> {
    const p = this.pools;
    return { flipbook: p.flipbook.live(), shard: p.shard.live(), ribbon: p.ribbon.live(), volume: p.volume.live(), ground: p.ground.live(), ring: p.ring.live() };
  }

  /** 全部圖層池（監看用）。 */
  layers(): readonly VfxPool[] {
    return Object.values(this.pools) as VfxPool[];
  }

  /** 改過預算的數值後呼叫。 */
  applyBudget(): void {
    this.director.budget = budgetFor(this.context.quality, this.director.config);
  }

  /** 展示台：單獨開關一種圖層。 */
  setLayerVisible(kind: LayerKind, on: boolean): void {
    if (kind === 'light' || kind === 'distort' || kind === 'sparks') this.show[kind] = on;
    else this.pools[kind === 'shell' || kind === 'beam' ? 'volume' : kind].enabled = on;
  }

  static readonly layerKinds = LAYER_KINDS;

  /** 換關卡、任務結束：全部回收。 */
  clear(): void {
    for (const h of this.records) if (h.live) this.release(h);
    this.live.length = 0;
    this.seq = 0;
    for (const p of Object.values(this.pools) as VfxPool[]) p.clear();
    for (const q of this.distorts) q.layer = null;
    for (const q of this.lights) q.layer = null;
    this.settle();
  }

  contextRestored(): void {
    this.textures.contextRestored();
    this.tableTexture.needsUpdate = true;
    this.pathTexture.clearUpdateRanges();
    this.pathTexture.needsUpdate = true;
  }

  dispose(): void {
    this.unsource?.();
    this.clear();
    for (const p of Object.values(this.pools) as VfxPool[]) p.dispose();
    this.tableTexture.dispose();
    this.pathTexture.dispose();
    this.textures.dispose();
  }
}

/** 兩個同樣的特效合成一個：相距夠近時，回傳兩個範圍的外接圓（半徑最多多四成）。 */
export function mergeCircle(a: Readonly<Vec3Like>, ra: number, b: Readonly<Vec3Like>, rb: number, distance: number): { x: number; y: number; z: number; radius: number } | null {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  if (d > Math.max(ra, rb) * distance) return null;
  if (d + rb <= ra) return { x: a.x, y: a.y, z: a.z, radius: ra };
  if (d + ra <= rb) return { x: b.x, y: b.y, z: b.z, radius: rb };
  const radius = (d + ra + rb) / 2;
  const k = d > 1e-6 ? (radius - ra) / d : 0;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, radius };
}

/** 緩衝的容量倍率：會隨 particleScale 增加的圖層才放大。 */
export function capacityScale(kind: PoolKind): number {
  return kind === 'shard' ? VFX_MAX_SCALE : kind === 'flipbook' ? Math.pow(VFX_MAX_SCALE, 0.45) : kind === 'ribbon' ? Math.sqrt(VFX_MAX_SCALE) : 1;
}

/** 單一片最多蓋住畫面的比例（uStyle.maxScreen 與畫面邊界的限制）。 */
const MAX_FILL = 0.8;
/** 中心 c、半寬 r（NDC）有多少比例在 −1–1 之內。 */
const inView = (c: number, r: number): number => Math.max(0, Math.min(1, c + r) - Math.max(-1, c - r)) / (2 * r);
const nextGen = (g: number): number => (g + 1) % 60000;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function orient(q: THREE.Quaternion, normal: Readonly<Vec3Like> | undefined): void {
  if (!normal || normal.y > 0.9999) q.identity();
  else q.setFromUnitVectors(_up, _n.set(normal.x, normal.y, normal.z).normalize());
}

function setRgb(v: THREE.Vector3, c: THREE.Color, k: number): void {
  v.set(c.r * k, c.g * k, c.b * k);
}

function ambient(v: THREE.Vector3, c: THREE.Color, k: number): void {
  const l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  v.set((c.r * 0.3 + l * 0.7) * k, (c.g * 0.3 + l * 0.7) * k, (c.b * 0.3 + l * 0.7) * k);
}

const EMPTY: CompiledRecipe = { recipe: null as unknown as VfxRecipe, phases: { omen: [], burst: [], linger: [], end: [] }, lingerAt: 0, duration: 0, merge: false };

function createRecord(): HandleRecord {
  return {
    ...{ gen: 0, live: false, id: '', recipe: EMPTY, priority: 'P3' as PriorityId, world: false, age: 0, warn: 0, active: 0, duration: 0, stopAt: Infinity, lastEnd: 0 },
    ...{ next: { omen: 0, burst: 0, linger: 0, end: 0 }, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), radius: 1, progress: 0, drag: new THREE.Vector3(), fade: 1, sun: 1 },
    ...{ target: null, offset: new THREE.Vector3(), rng: new Rng(0), variant: 0, links: 0, linkEnds: new Float32Array(MAX_LINKS * 3), lightKeys: [], started: 0 },
  };
}

function floatTexture(data: Float32Array, w: number, h: number, name: string): THREE.DataTexture {
  const t = new THREE.DataTexture(data as Float32Array<ArrayBuffer>, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.name = name;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

// ── 幾何 ─────────────────────────────────────────────────

const geometry = (pos: number[], index: number[]): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(index);
  return g;
};

/** 八邊形：比方形少畫 17% 的空白角落。 */
function octagonGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const k = Math.tan(Math.PI / 8);
  for (const [x, y] of [[1, -k], [1, k], [k, 1], [-k, 1], [-1, k], [-1, -k], [-k, -1], [k, -1]]) pos.push(x!, y!, 0);
  return geometry(pos, [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
}

/** 正二十面體（12 頂點）：頂點著色器再各自變形成石塊、薄片或晶體。 */
function rockGeometry(): THREE.BufferGeometry {
  const ico = new THREE.IcosahedronGeometry(1, 0).getAttribute('position');
  const pos: number[] = [];
  const index: number[] = [];
  const seen = new Map<string, number>();
  for (let i = 0; i < ico.count; i++) {
    const p = [ico.getX(i), ico.getY(i), ico.getZ(i)];
    const key = p.map((v) => v.toFixed(3)).join();
    if (!seen.has(key)) {
      seen.set(key, pos.length / 3);
      pos.push(...p);
    }
    index.push(seen.get(key)!);
  }
  return geometry(pos, index);
}

/** 參數面：x = 繞一圈 0–1、y = 由下到上 0–1。 */
function gridGeometry(around: number, up: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= up; j++) for (let i = 0; i <= around; i++) pos.push(i / around, j / up, 0);
  const w = around + 1;
  for (let j = 0; j < up; j++)
    for (let i = 0; i < around; i++) {
      const a = j * w + i;
      index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  return geometry(pos, index);
}

function stripGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= RIBBON_SEGMENTS; i++) pos.push(i / RIBBON_SEGMENTS, -1, 0, i / RIBBON_SEGMENTS, 1, 0);
  for (let i = 0; i < RIBBON_SEGMENTS; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  return geometry(pos, index);
}

/** 方盒（只畫背面）：投影貼花用；平面模式時壓扁成一面。 */
function boxGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const y of [-1, 1]) for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pos.push(x!, y, z!);
  // 逆時針 = 朝外。
  return geometry(pos, [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 5, 1, 0, 4, 5, 1, 6, 2, 1, 5, 6, 2, 7, 3, 2, 6, 7, 3, 4, 0, 3, 7, 4]);
}
