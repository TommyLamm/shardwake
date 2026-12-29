// 寶箱（M2-03 的訓練場測試寶箱；M4 的關卡寶箱沿用）：按互動鍵打開箱蓋、依「寶箱」來源掉落，resetTime 秒後關上可再開。
// 繪製（M7-20）：一組 PropBatch（受光、發光各一個 draw call，不論幾個寶箱）；外型依種類與生態區選（chestShapes.ts）。
// 未開啟時三個鎖的字形是可互動的顏色，每 glintEvery 秒淡淡反光一次（隱藏寶箱不反光，要自己找）；開過後變暗，重置倒數完再亮。
// 開啟分三段，合計不超過 openTime：字形逐一亮起 → 蓋子移開、光從縫裡射出（顏色 = 內容物的最高稀有度）→ 物品依序彈出（LootSpawner 的 from）。
// 掉落在按下的那一刻就決定並生成，三段都只是演出。碰撞：箱身一個靜態長方體（WORLD），關卡載入時建立、卸載時移除。
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { t } from '@/i18n';
import type { Interactable, InteractionSystem } from '@/interaction';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';
import { ROLE_PALETTE, roleHex } from '@/fx/language/VisualLanguage';
import type { LootBeams } from '@/fx/LootBeam';
import { chestGeometries, CHEST_LIDS, CHEST_SIZE as SIZE, LID_Z, LOCK_AT, type ChestShape, type ChestStyle } from '@/loot/chestShapes';
import type { DropSource } from '@/loot/LootTables';
import { WARDEN_IDS, type WardenId } from '@/world/glyphs';
import { PropBatch, propMaterial } from '@/world/PropBatch';

/** 寶箱的擺放（關卡資料）。yaw：正面朝向（度；0 = 正面朝 +Z，-90 = 朝 -X）。 */
export interface ChestDef {
  id: string;
  pos: readonly [number, number, number];
  yaw: number;
  /** M4-04：任務地圖的寶箱——掉落來源（預設 chest）、擲幾次（預設 1）、等級加成（隱藏區的寶箱較好）、種類。 */
  source?: DropSource;
  rolls?: number;
  levelBonus?: number;
  tier?: 'chest' | 'cache' | 'secret';
  /** 隱藏寶箱的外型（省略 = 目前生態區的守序者；展示台用）。 */
  warden?: WardenId;
  /** 只能開一次（任務地圖的寶箱；預設依 resetTime 重置）。 */
  once?: boolean;
}

export interface ChestConfig {
  /** 開啟後多久重置（s；0 = 不重置）。 */
  resetTime: number;
  /** 箱蓋打開的時間（s）與角度（度）。 */
  openTime: number;
  openAngle: number;
  /** 掉落點在正面前方多遠（m）。 */
  dropForward: number;
  /** 三段演出的時間點（s，都要 ≤ openTime）：三個字形亮完、蓋子開始移開、物品開始彈出。 */
  lockTime: number;
  lidStart: number;
  itemStart: number;
  /** 未開啟時幾秒反光一次、亮多久（s）與亮度倍率。 */
  glintEvery: number;
  glintTime: number;
  glintGain: number;
  /** 蓋縫的光停留多久（s）。 */
  seamTime: number;
}

export const CHEST_CONFIG: ChestConfig = {
  resetTime: 20, openTime: 0.45, openAngle: 105, dropForward: 0.9, lockTime: 0.12, lidStart: 0.1, itemStart: 0.12, glintEvery: 3, glintTime: 0.5, glintGain: 1.9, seamTime: 1.1,
};

interface ChestState {
  def: ChestDef;
  opened: boolean;
  /** 開啟後經過的時間（s）。 */
  sinceOpen: number;
  collider: RAPIER.Collider | null;
  generation: number;
  style: ChestStyle;
  /** PropBatch 的實例：箱身、蓋子、三個鎖、箱裡的光。 */
  /** niche：補給箱外面的石造壁龕（其他種類 −1）。 */
  parts: { body: number; lid: number; locks: number[]; well: number; niche: number };
  /** 內容物的最高稀有度色（開啟時決定）；光扇佔用的槽位。 */
  light: string | null;
  seam: number;
  interactable: Interactable;
  unregister: (() => void) | null;
}

export interface ChestsOptions {
  physics: Physics;
  parent: THREE.Object3D;
  interaction: InteractionSystem;
  bus?: EventBus<GameEvents>;
  /** 掉落（世界座標；from = 箱口）。回傳內容物最高稀有度的顏色（蓋縫的光）。 */
  onOpen: (def: ChestDef, dropAt: Vec3Like, from: Vec3Like) => string | null | void;
  /** 蓋縫的光扇畫在掉落物光柱的網格裡，不多一個 draw call（省略 = 沒有光扇）。 */
  beams?: LootBeams;
  /** 目前生態區的守序者（鎖的字形、隱藏寶箱的外型；省略 = 持環者）。 */
  warden?: () => WardenId;
  config?: ChestConfig;
}

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _m3 = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();
const _e = new THREE.Euler();
const _at = { x: 0, y: 0, z: 0 };
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

export class Chests implements GameSystem {
  readonly name = 'chests';
  readonly order = SystemOrder.world + 6;
  readonly config: ChestConfig;
  readonly root = new THREE.Group();
  readonly props: PropBatch<ChestShape>;
  readonly chests: ChestState[] = [];
  private readonly glow = new THREE.Color();
  private palette = -1;
  private time = 0;
  private dirty = true;
  static readonly MAX = 16;

  constructor(private readonly options: ChestsOptions) {
    this.config = options.config ?? CHEST_CONFIG;
    this.root.name = 'loot:chests';
    this.props = new PropBatch<ChestShape>('loot:chest', propMaterial(), chestGeometries(), Chests.MAX * 7 + 6);
    this.root.add(this.props.root);
    options.parent.add(this.root);
  }

  /** 種類與生態區 → 外型。 */
  private styleOf(def: ChestDef): ChestStyle {
    return def.tier === 'secret' ? (def.warden ?? this.options.warden?.() ?? 'ringbearer') : (def.tier ?? 'chest');
  }

  /** 換一組寶箱（關卡載入；空陣列 = 移除全部）。 */
  setChests(defs: readonly ChestDef[]): void {
    this.clear();
    for (const def of defs.slice(0, Chests.MAX)) {
      const st: ChestState = {
        def,
        opened: false,
        sinceOpen: 0,
        collider: null,
        generation: -1,
        style: this.styleOf(def),
        parts: null as unknown as ChestState['parts'],
        light: null,
        seam: -1,
        interactable: null as unknown as Interactable,
        unregister: null,
      };
      const fwd = this.forward(def);
      st.interactable = {
        kind: 'chest',
        radius: 0.55,
        holdTime: null,
        useRange: 2.8,
        getPosition: (out) => {
          out.x = def.pos[0] + fwd.x * 0.1;
          out.y = def.pos[1] + SIZE.h * 0.6;
          out.z = def.pos[2] + fwd.z * 0.1;
          return out;
        },
        enabled: () => !st.opened,
        prompt: () => ({ press: t('loot.open') }),
        onPress: () => this.open(st),
      };
      st.unregister = this.options.interaction.register(st.interactable);
      this.chests.push(st);
      this.buildCollider(st);
      this.addParts(st);
    }
    this.dirty = true;
  }

  private addParts(st: ChestState): void {
    const w = st.def.warden ?? this.options.warden?.() ?? WARDEN_IDS[0];
    const add = (k: ChestShape): number => this.props.add(k);
    st.parts = { body: add(`${st.style}.body`), lid: add(`${st.style}.lid`), locks: ([0, 1, 2] as const).map((i) => add(`lock.${w}.${i}`)), well: add('well'), niche: st.style === 'cache' ? add('niche') : -1 };
  }

  /** 載入時在出生點前方畫一個寶箱，讓主畫面與陰影的著色器先編譯（否則第一次進入有寶箱的地圖時才編譯）。 */
  warmup(at: Readonly<{ x: number; y: number; z: number }>): void {
    _m.makeTranslation(at.x, at.y, at.z);
    this.warm = [this.props.add('chest.body'), this.props.add('well')];
    for (const i of this.warm) this.props.transform(i, _m);
    this.props.warm(true);
  }

  endWarmup(): void {
    for (const i of this.warm) this.props.remove(i);
    this.warm = [];
    this.props.warm(false);
    this.dirty = true;
  }

  private warm: number[] = [];

  private forward(def: ChestDef): { x: number; z: number } {
    const yaw = (def.yaw * Math.PI) / 180;
    return { x: Math.sin(yaw), z: Math.cos(yaw) };
  }

  private buildCollider(st: ChestState): void {
    const physics = this.options.physics;
    const def = st.def;
    const yaw = (def.yaw * Math.PI) / 180;
    _q.setFromAxisAngle(AXIS_Y, yaw);
    const desc = RAPIER.ColliderDesc.cuboid(SIZE.w / 2, SIZE.h / 2, SIZE.d / 2)
      .setTranslation(def.pos[0], def.pos[1] + SIZE.h / 2, def.pos[2])
      .setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
    st.collider = physics.createStaticCollider(desc, { surface: 'metal', wallRunnable: false, grappleable: false, owner: st });
    st.generation = physics.generation;
  }

  /** 打開寶箱（互動系統呼叫；測試也可直接呼叫）。 */
  open(st: ChestState): void {
    if (st.opened) return;
    st.opened = true;
    st.sinceOpen = 0;
    this.dirty = true;
    const fwd = this.forward(st.def);
    const f = this.config.dropForward;
    const at = { x: st.def.pos[0] + fwd.x * f, y: st.def.pos[1] + SIZE.h + 0.3, z: st.def.pos[2] + fwd.z * f };
    this.options.bus?.emit('chest:open', { id: st.def.id, position: { x: st.def.pos[0], y: st.def.pos[1] + SIZE.h, z: st.def.pos[2] } });
    const mouth = { x: st.def.pos[0], y: st.def.pos[1] + SIZE.h * 0.7, z: st.def.pos[2] };
    st.light = this.options.onOpen(st.def, at, mouth) || null;
    if (st.seam < 0) st.seam = this.options.beams?.alloc() ?? -1;
  }

  /** 依 id 打開（面板、測試）。 */
  openById(id: string): boolean {
    const st = this.chests.find((c) => c.def.id === id);
    if (!st || st.opened) return false;
    this.open(st);
    return true;
  }

  fixedUpdate(dt: number): void {
    const reset = this.config.resetTime;
    this.time += dt;
    for (const st of this.chests) {
      if (!st.opened) continue;
      const before = st.sinceOpen;
      st.sinceOpen += dt;
      if (before < this.config.openTime + this.config.seamTime + 0.1) this.dirty = true;
      if (reset > 0 && !st.def.once && st.sinceOpen >= reset) {
        st.opened = false;
        st.sinceOpen = 0;
        this.dirty = true;
      }
    }
  }

  render(): void {
    const cfg = this.config;
    if (this.palette !== ROLE_PALETTE.version) {
      this.palette = ROLE_PALETTE.version;
      const hex = roleHex('interact');
      this.glow.set(hex).multiplyScalar(calibratedGlow(hex, 0, GLOW_TARGET * 1.05));
      this.dirty = true;
    }
    // 反光：每 glintEvery 秒掃過一次三個字形；只有那半秒要更新顏色。
    const beat = cfg.glintEvery > 0 ? this.time % cfg.glintEvery : Infinity;
    const glint = beat < cfg.glintTime + 0.05;
    if (!this.dirty && !glint) return;
    for (const st of this.chests) {
      if (glint && !st.opened && st.def.tier !== 'secret') this.lights(st, beat);
      else if (this.dirty) this.lights(st, Infinity);
      if (this.dirty) this.pose(st);
    }
    this.dirty = false;
  }

  /** 鎖與箱裡的光。beat = 這一輪反光過了幾秒。 */
  private lights(st: ChestState, beat: number): void {
    // 聖物匣蓋上的小光點：未開啟時微亮，開過就熄。
    this.props.color(st.parts.lid, _c.copy(this.glow).multiplyScalar(st.opened ? 0.05 : 0.45));
    if (st.parts.niche >= 0) this.props.color(st.parts.niche, _c.copy(this.glow).multiplyScalar(st.opened ? 0.04 : 0.7));
    const cfg = this.config;
    const t = st.sinceOpen;
    st.parts.locks.forEach((id, i) => {
      let k: number;
      if (st.opened) {
        // 逐一亮起，全亮後隨蓋子移開熄滅。
        const on = clamp01((t - (i * cfg.lockTime) / 3) / 0.04);
        k = 0.35 + on * 2.2;
        if (t > cfg.lockTime) k *= 1 - clamp01((t - cfg.lockTime) / 0.3) * 0.97;
        if (t > cfg.openTime + 0.1) k = 0.05;
      } else {
        const d = (beat - i * cfg.glintTime * 0.22) / (cfg.glintTime * 0.56);
        const secret = st.def.tier === 'secret' ? 0.4 : 1;
        k = secret * (1 + (d > 0 && d < 1 ? Math.sin(d * Math.PI) * (cfg.glintGain - 1) : 0));
      }
      this.props.color(id, _c.copy(this.glow).multiplyScalar(k));
    });
  }

  private pose(st: ChestState): void {
    const cfg = this.config;
    const def = st.def;
    const { parts, style } = st;
    _q.setFromAxisAngle(AXIS_Y, (def.yaw * Math.PI) / 180);
    _m.compose(_p.set(def.pos[0], def.pos[1], def.pos[2]), _q, _s);
    this.props.transform(parts.body, _m);
    if (parts.niche >= 0) this.props.transform(parts.niche, _m);
    const [ly, lz] = LOCK_AT[style];
    _m2.multiplyMatrices(_m, _m3.makeTranslation(0, ly, lz));
    for (const id of parts.locks) this.props.transform(id, _m2);
    // 蓋子：在 lidStart 之後移開，openTime 時到定位。
    const k = st.opened ? clamp01((st.sinceOpen - cfg.lidStart) / Math.max(0.05, cfg.openTime - cfg.lidStart)) : 0;
    const ease = 1 - (1 - k) * (1 - k);
    const lid = CHEST_LIDS[style];
    const angle = lid.angle === CHEST_LIDS.cache.angle ? cfg.openAngle : lid.angle;
    _q.setFromEuler(_e.set((-angle * ease * Math.PI) / 180, (lid.turn * ease * Math.PI) / 180, 0));
    _m3.compose(_p.set(0, SIZE.h + lid.lift * Math.min(1, ease * 1.6), LID_Z[style] - lid.back * ease), _q, _s);
    this.props.transform(parts.lid, _m2.multiplyMatrices(_m, _m3));
    // 箱裡的光與蓋縫的光扇：蓋子一動就亮，之後慢慢退到只剩箱底一點。
    const since = st.sinceOpen - cfg.lidStart;
    const lit = st.opened && since > 0 ? clamp01(since / 0.08) * (1 - 0.85 * clamp01((since - 0.35) / cfg.seamTime)) : 0;
    if (lit > 0 && st.light) {
      this.props.transform(parts.well, _m2.multiplyMatrices(_m, _m3.makeTranslation(0, 0.3, 0)));
      _c.set(st.light);
      this.props.color(parts.well, _c.multiplyScalar(calibratedGlow(_c.getHex(), 0, GLOW_TARGET * 1.05) * lit));
    } else this.props.hide(parts.well);
    const beams = this.options.beams;
    if (!beams || st.seam < 0) return;
    const fan = st.light && lit > 0 ? clamp01(since / 0.08) * (1 - clamp01((since - 0.2) / cfg.seamTime)) : 0;
    if (fan <= 0.01 && since > 0) {
      beams.release(st.seam);
      st.seam = -1;
      return;
    }
    _at.x = def.pos[0];
    _at.y = def.pos[1] + SIZE.h * 0.8;
    _at.z = def.pos[2];
    beams.setSeam(st.seam, _at, st.light ?? '#ffffff', 0.62, 1.5, fan * 0.8);
  }

  clear(): void {
    const physics = this.options.physics;
    for (const st of this.chests) {
      st.unregister?.();
      if (st.collider) physics.removeCollider(st.collider, st.generation);
      for (const id of [st.parts.body, st.parts.lid, ...st.parts.locks, st.parts.well, st.parts.niche]) if (id >= 0) this.props.remove(id);
      if (st.seam >= 0) this.options.beams?.release(st.seam);
    }
    this.chests.length = 0;
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
    this.props.dispose();
  }
}
