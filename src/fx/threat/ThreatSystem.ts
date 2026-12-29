// 預警系統（M7-19）：每畫面向敵人、Boss、機關收集「威脅」，排序、限量之後交給 ThreatMesh 一次畫完，並算出畫面外的指示。
// 只讀取狀態，不參與判定：時間、位置與大小都由各系統的判定值傳進來（換算見 footprints.ts）。
//
// 一個畫面的流程：begin() → 各轉接呼叫 add()／ground()／charge()… → end()。物件全部重複使用，不配置記憶體。
//   排序    還沒生效的威脅裡，最先生效的填滿最亮，其餘較暗（一眼看出先躲哪一個）。
//   限量    同時最多 48 個；超過時從最遠的開始省略（40 m 以外的一定先省略）。常駐的機關邊線與蓄力光不算在內。
//   畫面外  看不到、但會打到自己的威脅 → 最多 4 個方向（ui/ThreatIndicators.ts 畫三角）。
import type * as THREE from 'three';
import { createTimeState, threatEnvelope, type CombatRole, type ResponseId, type TimeState } from '@/fx/language/VisualLanguage';
import { ThreatMesh, createShapeDraw, resetShapeDraw, type ShapeDraw } from '@/fx/threat/ThreatShapes';
import { THREAT_STYLE, type ThreatStyle } from '@/fx/threat/ThreatStyle';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';

/** 波牆分成幾段。 */
const WALL_SEGMENTS = 28;
/** 收集時的容量（超過 maxThreats 的在 end() 省略）。 */
const POOL = 160;
/** 差這麼短的時間內生效，算同一批（都用最亮的填滿）。 */
const SAME_BEAT = 0.12;
/** 畫面外指示：最多幾個、合併的角度、只提示邊緣離自己這麼近的（m）、不到這麼久就提示（s）。 */
export const INDICATOR = { slots: 4, mergeDeg: 30, reach: 9, lead: 1.6 } as const;

export interface Threat {
  readonly draw: ShapeDraw;
  /** 幾秒後生效（0 = 正在生效；Infinity = 常駐）。 */
  remaining: number;
  /** 會傷到玩家、有時限：計入上限與亮度排序。 */
  main: boolean;
  /** 圓的外緣另外畫一圈這麼高的波牆（0 = 沒有）。 */
  wall: number;
  /** 看不到時要不要在畫面邊緣提示；targeted = 針對玩家（不管多遠都提示）。 */
  offscreen: boolean;
  targeted: boolean;
  /** 到玩家的水平距離（m）。 */
  distance: number;
  skip: boolean;
}

export interface ThreatIndicator {
  active: boolean;
  /** 在畫面上的方向（弧度；0 = 上方／正前方，正值 = 右邊）。 */
  angle: number;
  /** 急迫程度 0–1（1 = 馬上生效）。 */
  urgency: number;
}

export interface GroundOptions {
  /** 生效後持續多久（s；瞬間攻擊省略）。 */
  active?: number;
  element?: CombatRole;
  /** 環境機關（斷續的邊）。 */
  environment?: boolean;
  offscreen?: boolean;
  /** 這個高度（m）以上算跳過：外緣加一圈波牆。 */
  jump?: number;
}

/** 掛在 EnemyManager.telegraphHooks 的畫法；測試可以只實作其中幾個。 */
export interface ThreatSink {
  /** 新增一個有時限的威脅：先依時間語法填好亮度與填滿，呼叫端再填形狀。 */
  add(elapsed: number, warn: number, active?: number): Threat;
  ground(center: Readonly<Vec3Like>, radius: number, elapsed: number, warn: number, o?: GroundOptions): void;
  charge(pos: Readonly<Vec3Like>, progress: number, role?: CombatRole, scale?: number): Threat;
  laser(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, progress: number, locked: boolean): void;
  summon(center: Readonly<Vec3Like>, radius: number, elapsed: number, warn: number): void;
  floor(p: Readonly<Vec3Like>, fallback: number): number;
}

export interface ThreatView {
  /** 玩家的腳底。 */
  readonly feet: Readonly<Vec3Like>;
}

const DOWN: Readonly<Vec3Like> = { x: 0, y: -1, z: 0 };
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class ThreatSystem implements ThreatSink {
  readonly gfx: ThreatMesh;
  /** 畫面外的威脅（最急的在前）。 */
  readonly indicators: readonly ThreatIndicator[] = Array.from({ length: INDICATOR.slots }, () => ({ active: false, angle: 0, urgency: 0 }));
  readonly stats = { threats: 0, culled: 0 };
  /** 這一畫面畫出來的應對形狀與位置（新手提示用，M7-20）；前 sightingCount 個有效。 */
  readonly sightings: { id: ResponseId; x: number; y: number; z: number }[] = [];
  sightingCount = 0;
  /** 細節（低畫質 = false：只留外框與填滿）；每畫面開始時由 getDetail 更新。 */
  detail = true;
  getDetail: (() => boolean) | null = null;
  /** 算畫面外指示用的鏡頭（null = 不算）。 */
  camera: THREE.PerspectiveCamera | null = null;
  /** 找地面高度用（EnemyManager 設定）。 */
  physics: Physics | null = null;
  private readonly pool: Threat[] = [];
  private used = 0;
  private readonly env: TimeState = createTimeState();
  private readonly order: Threat[] = [];
  private readonly feet = { x: 0, y: 0, z: 0 };
  private hasView = false;
  private readonly seg = createShapeDraw();
  private readonly byDistance = (a: Threat, b: Threat): number => b.distance - a.distance;

  constructor(readonly style: ThreatStyle = THREAT_STYLE) {
    this.gfx = new ThreatMesh(512, style);
    for (let i = 0; i < POOL; i++) this.pool.push({ draw: createShapeDraw(), remaining: 0, main: true, wall: 0, offscreen: false, targeted: false, distance: 0, skip: false });
  }

  get mesh(): THREE.Mesh {
    return this.gfx.mesh;
  }

  /** 這一畫面的威脅數（動態解析度：有威脅時不降解析度）。 */
  get count(): number {
    return this.stats.threats;
  }

  /** 玩家的腳底（沒有玩家時 null）。 */
  get playerFeet(): Readonly<Vec3Like> | null {
    return this.hasView ? this.feet : null;
  }

  /** 這一畫面收集到的威脅（測試與除錯）。 */
  each(fn: (t: Readonly<Threat>) => void): void {
    for (let i = 0; i < this.used; i++) fn(this.pool[i]!);
  }

  begin(time: number, view: Readonly<ThreatView> | null): void {
    this.used = 0;
    this.sightingCount = 0;
    if (this.getDetail) this.detail = this.getDetail();
    this.gfx.begin(time, this.detail);
    this.hasView = view !== null;
    if (view) {
      this.feet.x = view.feet.x;
      this.feet.y = view.feet.y;
      this.feet.z = view.feet.z;
    }
  }

  // ── 收集 ─────────────────────────────────────────────

  add(elapsed: number, warn: number, active = 0): Threat {
    const e = threatEnvelope(elapsed, warn, active, this.style.flashFraction <= 0, this.env);
    const t = this.take();
    const d = t.draw;
    d.fill = e.fill;
    // 剛生效的瞬間結束就收掉（後面由命中的特效接手）；持續型在作用期間保留邊框。
    d.frame = e.phase === 'linger' ? 0 : e.frame;
    d.frameScale = e.frameScale;
    d.bright = e.brightness;
    t.remaining = Math.max(0, warn - elapsed);
    return t;
  }

  /** 記下畫了哪一種應對形狀（不影響畫面）。 */
  saw(id: ResponseId, at: Readonly<Vec3Like>): void {
    if (this.sightingCount >= 16) return;
    const s = (this.sightings[this.sightingCount++] ??= { id, x: 0, y: 0, z: 0 });
    s.id = id;
    s.x = at.x;
    s.y = at.y;
    s.z = at.z;
  }

  private take(): Threat {
    const t = this.pool[Math.min(this.used, POOL - 1)]!;
    if (this.used < POOL) this.used++;
    resetShapeDraw(t.draw);
    t.remaining = 0;
    t.main = true;
    t.wall = 0;
    t.offscreen = false;
    t.targeted = false;
    t.skip = false;
    return t;
  }

  ground(center: Readonly<Vec3Like>, radius: number, elapsed: number, warn: number, o?: GroundOptions): void {
    const t = this.add(elapsed, warn, o?.active ?? 0);
    const d = t.draw;
    d.x = center.x;
    d.y = center.y;
    d.z = center.z;
    d.a = radius;
    d.element = o?.element ?? 'kinetic';
    d.dashed = o?.environment ?? false;
    d.glyph = o?.jump ? 'none' : 'leave';
    t.offscreen = o?.offscreen ?? true;
    t.wall = o?.jump ?? 0;
  }

  charge(pos: Readonly<Vec3Like>, progress: number, role: CombatRole = 'threat', scale = 1): Threat {
    const t = this.aux('charge', pos);
    const d = t.draw;
    d.role = role;
    d.a = this.style.chargeRadius * scale;
    d.fill = progress;
    return t;
  }

  laser(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, progress: number, locked: boolean): void {
    const d = this.beam(from, to, this.style.beamWidth * (locked ? this.style.beamLockMult : 1), locked ? 'lock' : 'track');
    d.fill = progress;
    d.bright = locked ? 1.6 : 1;
  }

  /** 召喚、傳送：不會傷人，所以不是紅色，也沒有尖齒；框往中心收攏，收到底 = 出現。 */
  summon(center: Readonly<Vec3Like>, radius: number, elapsed: number, warn: number): void {
    const t = this.add(elapsed, warn);
    const d = t.draw;
    d.x = center.x;
    d.y = center.y;
    d.z = center.z;
    d.a = radius;
    d.role = 'kinetic';
    d.neutral = true;
    d.bright = 1;
    d.glyph = 'summon';
    t.main = false;
    t.remaining = Infinity;
  }

  /** 由別處繪製的威脅（Boss 的場地攻擊）：不畫，只算畫面外的指示。remaining = 幾秒後打到。 */
  watch(x: number, y: number, z: number, radius: number, remaining: number, targeted: boolean): void {
    const t = this.take();
    const d = t.draw;
    d.x = x;
    d.y = y;
    d.z = z;
    d.a = radius;
    d.frame = 0;
    t.main = false;
    t.distance = this.hasView ? Math.hypot(x - this.feet.x, z - this.feet.z) : 0;
    t.remaining = remaining;
    t.offscreen = true;
    t.targeted = targeted;
  }

  /** 一段射線（瞄準、連線、拋物線、光柱）；回傳的物件可以再改顏色。 */
  beam(from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, width: number, style: ShapeDraw['beam']): ShapeDraw {
    const d = this.aux('beam', from).draw;
    d.tx = to.x;
    d.ty = to.y;
    d.tz = to.z;
    d.a = width;
    d.beam = style;
    return d;
  }

  /** 面向鏡頭的記號：鎖定的 X、擦身的環。 */
  mark(form: 'cross' | 'graze', pos: Readonly<Vec3Like>, radius: number, alpha = 1): void {
    const d = this.aux(form, pos).draw;
    d.a = radius;
    d.frame = alpha;
  }

  /** 常駐的圓形邊線：危險（訊號紅、斷續、尖齒）或互動（role = interact，平滑的細線）。離玩家太遠時不畫，回傳 null。 */
  border(x: number, y: number, z: number, radius: number, bright: number, role: CombatRole = 'threat'): ShapeDraw | null {
    if (this.hasView && Math.hypot(x - this.feet.x, z - this.feet.z) - radius > this.style.hazardRange) return null;
    const t = this.take();
    const d = t.draw;
    d.x = x;
    d.y = y;
    d.z = z;
    d.a = radius;
    d.role = role;
    d.neutral = role !== 'threat';
    d.dashed = !d.neutral;
    d.hollow = true;
    d.bright = bright;
    t.main = false;
    t.remaining = Infinity;
    return d;
  }

  /** p 正下方的地面高度（查不到時用 fallback）。 */
  floor(p: Readonly<Vec3Like>, fallback: number): number {
    const hit = this.physics?.raycast(p, DOWN, 8, QueryMask.world) ?? null;
    return hit ? p.y - hit.distance : fallback;
  }

  /** 常駐的危險邊線：中心、半長、朝向（局部 +z = 安全的那一側）。 */
  edge(x: number, y: number, z: number, half: number, yaw: number, bright: number): void {
    const t = this.take();
    const d = t.draw;
    d.form = 'edge';
    d.x = x;
    d.y = y;
    d.z = z;
    d.a = half;
    d.b = this.style.frameWidth * 1.4;
    d.yaw = yaw;
    d.dashed = true;
    d.bright = bright;
    t.main = false;
    t.remaining = Infinity;
  }

  private aux(form: ShapeDraw['form'], pos: Readonly<Vec3Like>): Threat {
    const t = this.take();
    const d = t.draw;
    d.form = form;
    d.x = pos.x;
    d.y = pos.y;
    d.z = pos.z;
    t.main = false;
    t.remaining = Infinity;
    return t;
  }

  // ── 排序、限量、寫入 ─────────────────────────────────

  end(): void {
    const s = this.style;
    const order = this.order;
    order.length = 0;
    let first = Infinity;
    for (let i = 0; i < this.used; i++) {
      const t = this.pool[i]!;
      if (!t.main) continue;
      t.distance = this.hasView ? Math.hypot(t.draw.x - this.feet.x, t.draw.z - this.feet.z) : 0;
      order.push(t);
    }
    this.stats.culled = 0;
    if (order.length > s.maxThreats) {
      order.sort(this.byDistance);
      for (let i = 0; i < order.length - s.maxThreats; i++) {
        order[i]!.skip = true;
        this.stats.culled++;
      }
    }
    this.stats.threats = order.length - this.stats.culled;
    for (const t of order) if (!t.skip && t.remaining > 0) first = Math.min(first, t.remaining);
    this.indicate();
    for (let i = 0; i < this.used; i++) {
      const t = this.pool[i]!;
      const d = t.draw;
      if (t.skip || d.frame <= 0) continue;
      if (t.main && t.remaining > first + SAME_BEAT) d.bright *= s.laterDim;
      this.gfx.write(d);
      if (t.wall > 0) this.writeWall(d, t.wall);
    }
    this.gfx.end();
  }

  private writeWall(c: Readonly<ShapeDraw>, height: number): void {
    const w = resetShapeDraw(this.seg);
    w.form = 'wall';
    w.a = height;
    w.fill = c.fill;
    w.frame = c.frame;
    w.frameScale = c.frameScale;
    w.bright = c.bright;
    const step = (Math.PI * 2) / WALL_SEGMENTS;
    w.x = c.x;
    w.z = c.z + c.a;
    w.y = w.ty = c.y;
    for (let i = 0; i < WALL_SEGMENTS; i++) {
      const a = (i + 1) * step;
      w.tx = c.x + Math.sin(a) * c.a;
      w.tz = c.z + Math.cos(a) * c.a;
      w.b = i * step * c.a;
      this.gfx.write(w);
      w.x = w.tx;
      w.z = w.tz;
    }
  }

  // ── 畫面外 ───────────────────────────────────────────

  private indicate(): void {
    for (const q of this.indicators) q.active = false;
    const cam = this.camera;
    if (!cam || !this.hasView) return;
    const e = cam.matrixWorld.elements;
    // 水平的前方。
    const l = Math.hypot(e[8]!, e[10]!) || 1;
    const fx = -e[8]! / l;
    const fz = -e[10]! / l;
    for (let i = 0; i < this.used; i++) {
      const t = this.pool[i]!;
      if (!t.offscreen || t.skip || t.remaining > INDICATOR.lead || t.draw.fill >= 1) continue;
      const d = t.draw;
      if (!t.targeted && t.distance - d.a > INDICATOR.reach) continue;
      // 看得到中心、圈的前緣或長條的任何一端，畫面裡就已經有外框，不用再提示。
      if (this.onScreen(d.x, d.y, d.z)) continue;
      if (d.form === 'circle' && this.onScreen(d.x + fx * d.a * 0.95, d.y, d.z + fz * d.a * 0.95)) continue;
      if (d.form === 'lane') {
        const k = d.b + Math.max(d.c, d.d) * 0.5;
        const sn = Math.sin(d.yaw) * k;
        const cs = Math.cos(d.yaw) * k;
        if (this.onScreen(d.x + sn, d.y, d.z + cs) || this.onScreen(d.x - sn, d.y, d.z - cs)) continue;
      }
      const dx = d.x - e[12]!;
      const dz = d.z - e[14]!;
      const f = dx * fx + dz * fz;
      const r = dz * fx - dx * fz;
      // 就在腳下時沒有左右可言：指向下方。
      this.push(d.form === 'circle' && Math.hypot(f, r) < d.a * 0.4 ? Math.PI : Math.atan2(r, f), 1 - t.remaining / INDICATOR.lead);
    }
  }

  private onScreen(x: number, y: number, z: number): boolean {
    const cam = this.camera!;
    const e = cam.matrixWorld.elements;
    const p = cam.projectionMatrix.elements;
    const dx = x - e[12]!;
    const dy = y - e[13]!;
    const dz = z - e[14]!;
    const vx = dx * e[0]! + dy * e[1]! + dz * e[2]!;
    const vy = dx * e[4]! + dy * e[5]! + dz * e[6]!;
    const vz = -(dx * e[8]! + dy * e[9]! + dz * e[10]!);
    return vz > 0.1 && Math.abs(vx * p[0]!) < vz && Math.abs(vy * p[5]!) < vz;
  }

  private push(angle: number, urgency: number): void {
    const list = this.indicators;
    const merge = (INDICATOR.mergeDeg * Math.PI) / 180;
    let slot: ThreatIndicator | null = null;
    for (const q of list) {
      if (!q.active || Math.abs(wrap(q.angle - angle)) > merge) continue;
      // 相近的方向合成一個：角度取比較急的那個。
      if (urgency > q.urgency) {
        q.angle = angle;
        q.urgency = urgency;
      }
      return;
    }
    for (const q of list) {
      if (!q.active) {
        slot = q;
        break;
      }
      if (q.urgency < urgency && (!slot || q.urgency < slot.urgency)) slot = q;
    }
    if (!slot) return;
    slot.active = true;
    slot.angle = angle;
    slot.urgency = urgency;
  }

  dispose(): void {
    this.gfx.dispose();
  }
}
