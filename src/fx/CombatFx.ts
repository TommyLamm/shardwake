// 戰鬥特效（M7-17；取代 M2-02 的 StatusFx）：把傷害、狀態與擊殺的事件換成配方（recipes/layers、elements、kills）。
//
// - 命中：先播打到的那一層（護盾、裝甲、機體），元素子彈再加上元素的母題。相剋讀 LAYER_MULTIPLIERS：有效時放大 30%，
//   抗性時縮小、不播母題，改成灰色的鈍環。被擋下（正面能量盾、反射、Boss 免疫）只有盾形輪廓。
// - 持續：每個目標最多同時兩種，留最近觸發的；先停掉較舊的再播新的，所以不會被特效系統的優先級擋掉。
//   表面的燒黑、蝕孔、霜、冰殼與跳電由 EnemyVisuals 讀同一份狀態畫，這裡是火舌、滴液、晶柱、對地放電與地上的痕跡。
// - 擊殺：死因由 EnemyVisuals.onShatter 帶進來。連續擊殺只閃第一次。
// 只有外觀：不改傷害、狀態與亂數（自己的亂數序列）。每畫面不配置記憶體：每個目標的紀錄在第一次有狀態時建立，之後重複使用。
import { Enemy } from '@/ai/Enemy';
import type { DeathCause } from '@/ai/deathCause';
import type { EnemyVisuals } from '@/ai/EnemyVisuals';
import { FlyingLocomotion } from '@/ai/locomotion';
import type { DamageInfo, Damageable, DefenseLayer, ElementId } from '@/combat/Damage';
import { LAYER_ROLES, layerMultiplier } from '@/combat/DamagePipeline';
import { isPlayerHit } from '@/combat/HitConfirm';
import type { StatusEffects, TargetStatus } from '@/combat/StatusEffects';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { roleHex } from '@/fx/language/VisualLanguage';
import type { VfxHandle, VfxPlayOptions, VfxSystem } from '@/fx/vfx/VfxSystem';
import type { WeaponFx } from '@/fx/WeaponFx';
import type { Vec3Like } from '@/physics/Physics';

export interface CombatFxConfig {
  /** 命中特效的大小（m）；相剋有效與抗性的倍率。 */
  hitScale: number;
  effectiveScale: number;
  resistScale: number;
  /** 離鏡頭越遠放大一點，遠處仍看得到：每公尺加多少、最多幾倍。 */
  hitGrow: number;
  hitGrowMax: number;
  /** 同一個目標的同一種命中特效最短間隔（s）。 */
  hitInterval: number;
  /** 超過幾公尺改用只有兩片火舌的燃燒。 */
  farBurn: number;
  /** 火舌往後拖：每 m/s 的偏移與上限。 */
  drag: number;
  dragMax: number;
  /** 移動多少公尺留下一處火星／蝕斑。 */
  emberStep: number;
  etchStep: number;
  /** 電擊時對地放電的間隔（s）。 */
  leakMin: number;
  leakMax: number;
  /** 機體低於多少比例開始冒煙、間隔（s）、多遠以內。 */
  lowHull: number;
  lowInterval: number;
  lowRange: number;
  /** 兩次擊殺閃光的最短間隔（s）。 */
  flashGap: number;
}

export const COMBAT_FX_CONFIG: CombatFxConfig = {
  hitScale: 0.42,
  effectiveScale: 1.3,
  resistScale: 0.8,
  hitGrow: 0.025,
  hitGrowMax: 1.9,
  hitInterval: 0.06,
  farBurn: 22,
  drag: 0.16,
  dragMax: 1.1,
  emberStep: 0.9,
  etchStep: 1,
  leakMin: 0.35,
  leakMax: 0.6,
  lowHull: 0.25,
  lowInterval: 0.55,
  lowRange: 32,
  flashGap: 0.4,
};

/** 每種武器打在敵人身上的大小倍率與最短間隔（s；省略 = config.hitInterval）。特效本身由防禦層與元素決定（M7-17），武器只決定大小與節奏。 */
export const WEAPON_HIT_LOOK: Readonly<Record<string, { scale: number; interval?: number }>> = {
  assaultRifle: { scale: 1 },
  smg: { scale: 0.75 },
  burstRifle: { scale: 0.95 },
  machineGun: { scale: 1.15 },
  shotgun: { scale: 0.7, interval: 0.02 },
  handCannon: { scale: 1.5 },
  railSniper: { scale: 1.6 },
  plasmaLauncher: { scale: 1 },
  beamGun: { scale: 0.8, interval: 0.12 },
};

export const COMBAT_FX_PANEL: ConfigSchema<CombatFxConfig> = {
  hitScale: { label: '命中大小 m', min: 0.1, max: 1.5, step: 0.01 },
  effectiveScale: { label: '相剋有效 ×', min: 1, max: 2, step: 0.05 },
  resistScale: { label: '抗性 ×', min: 0.3, max: 1, step: 0.05 },
  hitGrow: { label: '每公尺放大', min: 0, max: 0.1, step: 0.005 },
  hitGrowMax: { label: '最多放大 ×', min: 1, max: 4, step: 0.1 },
  hitInterval: { label: '命中最短間隔 s', min: 0, max: 0.3, step: 0.01 },
  farBurn: { label: '遠處燃燒的距離 m', min: 5, max: 80, step: 1 },
  drag: { label: '火舌拖曳', min: 0, max: 0.6, step: 0.01 },
  dragMax: { label: '火舌拖曳上限', min: 0, max: 3, step: 0.05 },
  emberStep: { label: '火星間距 m', min: 0.3, max: 5, step: 0.1 },
  etchStep: { label: '蝕斑間距 m', min: 0.3, max: 5, step: 0.1 },
  leakMin: { label: '對地放電最短 s', min: 0.05, max: 2, step: 0.05 },
  leakMax: { label: '對地放電最長 s', min: 0.05, max: 3, step: 0.05 },
  lowHull: { label: '冒煙的機體比例', min: 0, max: 1, step: 0.05 },
  lowInterval: { label: '冒煙間隔 s', min: 0.1, max: 3, step: 0.05 },
  lowRange: { label: '冒煙的距離 m', min: 5, max: 100, step: 1 },
  flashGap: { label: '擊殺閃光間隔 s', min: 0, max: 2, step: 0.05 },
};

export interface CombatFxOptions {
  bus: EventBus<GameEvents>;
  vfx: VfxSystem;
  status: StatusEffects;
  weaponFx: Pick<WeaponFx, 'tintNextHit'>;
  visuals?: EnemyVisuals | null;
  enemies: { readonly enemies: readonly Enemy[] };
  getCamera: () => Readonly<Vec3Like>;
  /** 玩家自己（自傷不算命中）。 */
  getSelf?: () => Damageable | null;
  /** 武器 id → 原型（決定命中特效的大小）。 */
  getArchetype?: (weaponId: string) => string | undefined;
  config?: CombatFxConfig;
}

/** 四種持續狀態；順序對應 Track 的陣列。 */
const KINDS = ['burn', 'corrode', 'shock', 'frozen'] as const;
const HELD_ID = ['element.thermal', 'element.corrosive', 'element.arc', 'element.cryo'] as const;
const TRIGGER_ID = ['element.thermal.trigger', 'element.corrosive.trigger', null, 'element.cryo.trigger'] as const;
const BURN = 0;
const CORRODE = 1;
const SHOCK = 2;
const FROZEN = 3;
/** 同一個目標最多同時顯示幾種持續特效。 */
export const MAX_SUSTAINED = 2;

/** 一個有狀態的目標：特效跟著 body 走（腳底，畫面插值後的位置）。 */
interface Track {
  readonly status: TargetStatus;
  readonly body: { position: Vec3Like; alive: boolean };
  size: number;
  grounded: boolean;
  /** 每種狀態：上一畫面在不在、最近觸發的時間、播放中的特效。 */
  readonly on: boolean[];
  readonly last: number[];
  readonly handles: (VfxHandle | null)[];
  ember: Vec3Like;
  etch: Vec3Like;
  leakAt: number;
  listed: boolean;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });
const set = (o: Vec3Like, x: number, y: number, z: number): Vec3Like => {
  o.x = x;
  o.y = y;
  o.z = z;
  return o;
};
const HIT_KINDS = ['shield', 'armor', 'hull', 'arc', 'thermal', 'corrosive', 'cryo', 'weak', 'resist', 'block'] as const;
type HitKind = (typeof HIT_KINDS)[number];
const HIT_ID: Readonly<Record<HitKind, string>> = {
  ...{ shield: 'layer.shield', armor: 'layer.armor', hull: 'layer.hull', weak: 'hit.weak', resist: 'hit.resist', block: 'hit.block' },
  ...{ arc: 'element.arc.hit', thermal: 'element.thermal.hit', corrosive: 'element.corrosive.hit', cryo: 'element.cryo.hit' },
};

/** 選出要顯示的持續狀態（最近觸發的 MAX_SUSTAINED 種），寫進 out。純函式。 */
export function pickRecent(on: readonly boolean[], last: readonly number[], out: boolean[]): void {
  for (let i = 0; i < on.length; i++) {
    let newer = 0;
    for (let j = 0; j < on.length; j++) if (j !== i && on[j] && (last[j]! > last[i]! || (last[j] === last[i] && j > i))) newer++;
    out[i] = on[i]! && newer < MAX_SUSTAINED;
  }
}

export class CombatFx implements GameSystem {
  readonly name = 'combatFx';
  /** 在特效系統（fx + 15）之前：這一畫面的位置與新特效都算進去。 */
  readonly order = SystemOrder.fx + 14;
  readonly config: CombatFxConfig;
  readonly stats = { hits: 0, kills: 0, arcs: 0, breaks: 0, blocks: 0, sustained: 0 };
  time = 0;
  private readonly rng = new Rng('shardwake:combatFx');
  private readonly offs: (() => void)[] = [];
  private readonly tracks = new WeakMap<TargetStatus, Track>();
  private readonly listed: Track[] = [];
  /** 每個目標每種命中特效上次播放的時間。 */
  private readonly hitTimes = new WeakMap<object, Float64Array>();
  private readonly want = [false, false, false, false];
  private readonly play: { pos: Vec3Like; normal: Vec3Like; scale: number } = { pos: v3(), normal: v3(), scale: 1 };
  private readonly linkPlay: { pos: Vec3Like; links: Vec3Like[] } = { pos: v3(), links: [v3(), v3()] };
  private readonly leakPlay: { pos: Vec3Like; links: Vec3Like[] } = { pos: v3(), links: [v3()] };
  private readonly dirUp = { x: 0, y: 1, z: 0 };
  private blockedId = '';
  private flashAt = -Infinity;
  private alpha = 1;
  private readonly see = (st: TargetStatus): void => this.track(st);

  constructor(private readonly o: CombatFxOptions) {
    this.config = o.config ?? COMBAT_FX_CONFIG;
    const bus = o.bus;
    this.offs.push(
      bus.on('combat:damage', (d) => this.onDamage(d)),
      bus.on('enemy:blocked', (e) => {
        this.blockedId = e.id;
        this.block(e.point, e.normal);
      }),
      // 牆外的神軀（M7-15）：打不穿，和其他擋下的東西同一個樣子。
      bus.on('weapon:backdrop', (e) => this.block(e.point, e.normal)),
      bus.on('target:layerBroken', (e) => this.onBroken(e.id, e.layer, e.point)),
      bus.on('status:applied', (e) => this.onApplied(e.targetId, e.type)),
      bus.on('status:arc', (e) => this.chain(e.from, e.to)),
      bus.on('weapon:ricochet', (e) => {
        this.link('hit.ricochet', e.from, e.to, e.to);
      }),
      bus.on('level:unloaded', () => this.clear()),
    );
    if (o.visuals) o.visuals.onShatter = (e, cause, feet, height) => this.onKill(e, cause, feet, height);
  }

  // ── 命中 ──

  /** 離鏡頭越遠放大一點。 */
  private hitSize(p: Readonly<Vec3Like>): number {
    const c = this.config;
    const cam = this.o.getCamera();
    const d = Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z);
    return c.hitScale * Math.min(c.hitGrowMax, 1 + d * c.hitGrow);
  }

  private hit(target: object, kind: HitKind, p: Readonly<Vec3Like>, n: Readonly<Vec3Like>, scale: number, interval = this.config.hitInterval): void {
    let t = this.hitTimes.get(target);
    if (!t) this.hitTimes.set(target, (t = new Float64Array(HIT_KINDS.length).fill(-1)));
    const k = HIT_KINDS.indexOf(kind);
    if (this.time - t[k]! < interval) return;
    t[k] = this.time;
    const q = this.play;
    set(q.pos, p.x, p.y, p.z);
    if (n.x * n.x + n.y * n.y + n.z * n.z > 0.01) set(q.normal, n.x, n.y, n.z);
    else set(q.normal, 0, 1, 0);
    q.scale = scale;
    this.o.vfx.play(HIT_ID[kind], q);
    this.stats.hits++;
  }

  private block(p: Readonly<Vec3Like>, n: Readonly<Vec3Like>): void {
    this.hit(this, 'block', p, n, this.hitSize(p) * 1.25);
    this.stats.blocks++;
  }

  private onDamage(d: Readonly<DamageInfo>): void {
    const target = d.target;
    if (!target) return;
    const status = d.kind === 'status';
    const enemy = target instanceof Enemy ? target : null;
    // 護盾的漣漪與元素蔓延的起點：任何來源都算（持續傷害沒有命中點，不移動起點）。
    if (enemy) this.o.visuals?.struck(enemy, d.point, d.layer, status ? null : d.element);
    if (!isPlayerHit(d, this.o.getSelf?.() ?? null)) return;
    const blocked = this.blockedId !== '' && this.blockedId === target.id;
    this.blockedId = '';
    // 擊殺有自己的特效；爆炸的傷害打在中心點，範圍本身已經有特效。
    if (status || blocked || d.isKill || d.kind === 'splash') return;
    if (!(d.amount > 0) || enemy?.elite?.reflect === 'on') return this.block(d.point, d.normal);
    const c = this.config;
    const layer: DefenseLayer = d.layer ?? 'hull';
    // 相剋只對元素子彈標示：沒有元素的子彈沒有得選，打裝甲不需要一直提醒。
    const mult = d.element ? layerMultiplier(d.element, layer) : 1;
    const look = WEAPON_HIT_LOOK[this.o.getArchetype?.(d.weaponId) ?? ''];
    const gap = look?.interval ?? c.hitInterval;
    const size = this.hitSize(d.point) * (look?.scale ?? 1) * (mult > 1 ? c.effectiveScale : mult < 1 ? c.resistScale : 1);
    this.hit(target, layer, d.point, d.normal, size, gap);
    if (mult < 1) this.hit(target, 'resist', d.point, d.normal, size * 1.2, gap);
    else if (d.element) this.hit(target, d.element, d.point, d.normal, size, gap);
    if (d.isCrit) this.hit(target, 'weak', d.point, d.normal, size, gap);
    // 槍械原本的命中火花換成同一個顏色（Boss 由 main 決定）。
    if (enemy && d.kind === 'hitscan') {
      this.o.weaponFx.tintNextHit(roleHex(d.isCrit ? 'weak' : mult < 1 ? 'kinetic' : (d.element ?? LAYER_ROLES[layer])), mult > 1 ? 0.6 : 0.4);
    }
  }

  private onBroken(id: string, layer: DefenseLayer, point: Readonly<Vec3Like>): void {
    if (layer === 'hull') return;
    let size = 1;
    for (const e of this.o.enemies.enemies) if (e.id === id) size = Math.max(0.5, bodySize(e) * 0.55);
    if (id.startsWith('boss')) size = 3;
    const q = this.play;
    set(q.pos, point.x, point.y, point.z);
    set(q.normal, 0, 1, 0);
    q.scale = size;
    this.o.vfx.play(layer === 'shield' ? 'layer.shield.break' : 'layer.armor.break', q);
    this.stats.breaks++;
  }

  // ── 電弧連鎖 ──

  private link(id: string, from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, fork: Readonly<Vec3Like>): void {
    const q = this.linkPlay;
    set(q.pos, from.x, from.y, from.z);
    set(q.links[0]!, to.x, to.y, to.z);
    set(q.links[1]!, fork.x, fork.y, fork.z);
    this.o.vfx.play(id, q as VfxPlayOptions);
  }

  /** 每跳一次分岔一次：第二條岔到終點旁邊的空處。 */
  private chain(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>): void {
    const d = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (!(d > 1e-3)) return;
    const side = (this.rng.float() < 0.5 ? -1 : 1) * d * 0.28;
    _fork.x = from.x + (to.x - from.x) * 0.68 - ((to.z - from.z) / d) * side;
    _fork.y = from.y + (to.y - from.y) * 0.68 + (this.rng.float() - 0.3) * d * 0.25;
    _fork.z = from.z + (to.z - from.z) * 0.68 + ((to.x - from.x) / d) * side;
    this.link('element.arc.trigger', from, to, _fork);
    this.stats.arcs++;
  }

  // ── 擊殺 ──

  private onKill(e: Enemy, cause: Readonly<DeathCause>, feet: Readonly<Vec3Like>, height: number): void {
    const q = this.play;
    const size = Math.max(0.7, height, e.def.movement.radius * 2 * e.sizeScale);
    set(q.pos, feet.x, feet.y, feet.z);
    set(q.normal, 0, 1, 0);
    q.scale = size;
    this.stats.kills++;
    if (cause.over) this.o.vfx.play('kill.over', q);
    if (this.time - this.flashAt > this.config.flashGap) {
      this.flashAt = this.time;
      this.o.vfx.play('kill.flash', q);
    }
    const l = Math.hypot(cause.dx, cause.dy, cause.dz);
    if (cause.style === 'melee' && l > 0.1) {
      q.pos.y += height * 0.55;
      set(q.normal, cause.dx / l, (cause.dy / l) * 0.4 + 0.12, cause.dz / l);
    }
    this.o.vfx.play(`kill.${cause.style}`, q);
  }

  // ── 狀態 ──

  private onApplied(id: string, type: string): void {
    const k = type === 'burn' ? BURN : type === 'corrode' ? CORRODE : type === 'shock' ? SHOCK : type === 'freeze' ? FROZEN : -1;
    if (k < 0) return;
    for (const t of this.listed) if (t.status.target.id === id) t.last[k] = this.time;
  }

  private track(st: TargetStatus): void {
    let t = this.tracks.get(st);
    if (!t) {
      t = {
        ...{ status: st, body: { position: v3(), alive: true }, size: 1.8, grounded: true },
        ...{ on: [false, false, false, false], last: [0, 0, 0, 0], handles: [null, null, null, null] },
        ...{ ember: v3(), etch: v3(), leakAt: 0, listed: false },
      };
      this.tracks.set(st, t);
    }
    if (t.listed) return;
    t.listed = true;
    t.body.alive = true;
    this.listed.push(t);
  }

  /** 腳底的位置（畫面插值）與身體的大小。 */
  private follow(t: Track): void {
    const target = t.status.target;
    const p = t.body.position;
    if (target instanceof Enemy) {
      const a = target.loco.previous;
      const b = target.loco.position;
      const k = this.alpha;
      const flying = target.loco instanceof FlyingLocomotion;
      t.size = bodySize(target);
      t.grounded = !flying;
      set(p, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k - (flying ? target.def.movement.radius * target.sizeScale : 0), a.z + (b.z - a.z) * k);
      return;
    }
    target.getCenter(p);
    t.size = target.id.startsWith('boss') ? 4 : 1.8;
    t.grounded = !target.id.startsWith('boss');
    p.y -= t.size * 0.5;
  }

  private spot(id: string, p: Readonly<Vec3Like>, scale: number): void {
    const q = this.play;
    set(q.pos, p.x, p.y + 0.02, p.z);
    set(q.normal, 0, 1, 0);
    q.scale = scale;
    this.o.vfx.play(id, q);
  }

  /** 推進一個目標；回傳 false = 沒有任何狀態，從清單移除。 */
  private step(t: Track): boolean {
    const st = t.status;
    const vfx = this.o.vfx;
    const alive = st.target.alive;
    if (!alive) {
      // 擊殺特效接手：不播收尾。
      t.body.alive = false;
      for (let i = 0; i < KINDS.length; i++) {
        t.handles[i]?.stop(true);
        t.handles[i] = null;
        t.on[i] = false;
      }
      return false;
    }
    this.follow(t);
    const c = this.config;
    const p = t.body.position;
    let any = false;
    for (let i = 0; i < KINDS.length; i++) {
      const now = i === BURN ? st.burnCount > 0 : i === CORRODE ? st.corrodeCount > 0 : i === SHOCK ? st.shockTime > 0 : st.frozenTime > 0;
      if (now && !t.on[i]) {
        t.last[i] = this.time;
        const id = TRIGGER_ID[i];
        if (id) this.spot(id, p, t.size);
        if (i === BURN) set(t.ember, p.x, p.y, p.z);
        if (i === CORRODE) {
          set(t.etch, p.x, p.y, p.z);
          if (t.grounded) this.spot('element.corrosive.ground', p, t.size * 0.55);
        }
        if (i === SHOCK) t.leakAt = this.time;
      } else if (!now && t.on[i] && i === FROZEN && t.grounded) this.spot('element.cryo.ground', p, t.size * 0.55);
      t.on[i] = now;
      any ||= now;
    }
    pickRecent(t.on, t.last, this.want);
    // 先停舊的，再播新的。
    for (let i = 0; i < KINDS.length; i++) {
      if (this.want[i]) continue;
      t.handles[i]?.stop();
      t.handles[i] = null;
    }
    for (let i = 0; i < KINDS.length; i++) {
      if (!this.want[i] || t.handles[i]?.alive) continue;
      const cam = this.o.getCamera();
      const far = i === BURN && Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z) > c.farBurn;
      t.handles[i] = vfx.play(far ? 'element.thermal.far' : HELD_ID[i]!, { target: t.body, scale: t.size });
      this.stats.sustained++;
    }
    if (t.on[BURN]) this.burning(t);
    if (t.on[CORRODE] && t.grounded && Math.hypot(p.x - t.etch.x, p.z - t.etch.z) > c.etchStep) {
      set(t.etch, p.x, p.y, p.z);
      this.spot('element.corrosive.ground', p, t.size * 0.4);
    }
    if (t.on[SHOCK] && this.time >= t.leakAt) {
      t.leakAt = this.time + c.leakMin + (c.leakMax - c.leakMin) * this.rng.float();
      this.leak(t);
    }
    return any;
  }

  private burning(t: Track): void {
    const c = this.config;
    const p = t.body.position;
    const target = t.status.target;
    if (target instanceof Enemy) {
      const v = target.loco.velocity;
      const speed = Math.hypot(v.x, v.z);
      const k = speed > 0.01 ? -Math.min(c.dragMax, speed * c.drag) / speed : 0;
      t.handles[BURN]?.setDrag(v.x * k, 0, v.z * k);
    }
    if (t.grounded && Math.hypot(p.x - t.ember.x, p.z - t.ember.z) > c.emberStep) {
      set(t.ember, p.x, p.y, p.z);
      this.spot('element.thermal.ground', p, t.size * 0.35);
    }
  }

  /** 身體到地面的一道放電，落點留下分岔的焦痕。 */
  private leak(t: Track): void {
    if (!t.grounded) return;
    const p = t.body.position;
    const a = this.rng.float() * Math.PI * 2;
    const r = t.size * (0.35 + 0.25 * this.rng.float());
    const q = this.leakPlay;
    set(q.pos, p.x + Math.cos(a) * r * 0.35, p.y + t.size * 0.55, p.z + Math.sin(a) * r * 0.35);
    set(q.links[0]!, p.x + Math.cos(a) * r, p.y + 0.03, p.z + Math.sin(a) * r);
    this.o.vfx.play('element.arc.ground', q as VfxPlayOptions);
    this.spot('element.arc.scar', q.links[0]!, 0.45);
  }

  render(alpha: number, frame: Readonly<FrameInfo>): void {
    const dt = Math.min(0.1, Math.max(0, frame.dt));
    this.alpha = alpha;
    const before = this.time;
    this.time += dt;
    this.o.status.forEachActive(this.see);
    for (let i = this.listed.length - 1; i >= 0; i--) {
      const t = this.listed[i]!;
      if (this.step(t)) continue;
      // 免疫、寒氣或標記還在：下一畫面會再加回來，只是不用推進特效。
      t.listed = false;
      this.listed[i] = this.listed[this.listed.length - 1]!;
      this.listed.pop();
    }
    this.smoke(before);
  }

  /** 快要擊毀的敵人：每隔一段時間冒一口煙（每隻錯開）。 */
  private smoke(before: number): void {
    const c = this.config;
    const cam = this.o.getCamera();
    const every = Math.max(0.1, c.lowInterval);
    let i = 0;
    for (const e of this.o.enemies.enemies) {
      const shift = (i++ * 0.37) % 1;
      if (!e.alive || !(e.hull < e.maxHull * c.lowHull)) continue;
      if (Math.floor(this.time / every + shift) === Math.floor(before / every + shift)) continue;
      const p = e.loco.position;
      if (Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z) > c.lowRange) continue;
      e.getCenter(_center);
      this.spot('layer.hull.low', _center, bodySize(e) * 0.6);
    }
  }

  clear(): void {
    for (const t of this.listed) {
      t.listed = false;
      for (let i = 0; i < KINDS.length; i++) {
        t.handles[i]?.stop(true);
        t.handles[i] = null;
        t.on[i] = false;
      }
    }
    this.listed.length = 0;
    this.blockedId = '';
    this.flashAt = -Infinity;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    if (this.o.visuals) this.o.visuals.onShatter = null;
    this.clear();
  }
}

const _center = v3();
const _fork = v3();

/** 身體的大小（m）：身高與寬度取大的。 */
export function bodySize(e: Enemy): number {
  const m = e.def.movement;
  return Math.max(e.loco instanceof FlyingLocomotion ? m.radius * 2 : m.height, m.radius * 2) * e.sizeScale;
}

/** 元素的持續配方（展示台與測試用）。 */
export const HELD_RECIPE: Readonly<Record<ElementId, string>> = { thermal: 'element.thermal', corrosive: 'element.corrosive', arc: 'element.arc', cryo: 'element.cryo' };
