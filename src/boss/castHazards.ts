// Boss「鑄核巨像」的場地與投射物邏輯（M5-04b）：交替的平行澆道（兩拍換邊）、鍛擊（先離開落點、再回到圈內）、爐心爆燃（躲到掩體後面）。
// 與 hazards.ts 相同的規則：純邏輯、不碰 three，傷害由 BossSystem 套用（Dash 無敵照常生效）。數值都在 BossDef。
import type { HammerfallAttack, HeatBurstAttack, PourLanesAttack } from '@/boss/BossDef';
import type { ArcFloor, HazardPlayer, WorldRay } from '@/boss/hazards';
import type { Vec3Like } from '@/physics/Physics';

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export interface CastHit {
  point: Vec3Like;
  /** 傷害來源的位置（受擊方向指示；null = 腳下）。 */
  from: Vec3Like | null;
  damage: number;
}

export interface LaneView {
  mode: 'off' | 'warn' | 'hot';
  progress: number;
}

/** 平行澆道：地板沿一個軸切成等寬的道，奇數道與偶數道輪流澆注。每一拍開始前整段時間都有預警。 */
export class PourField {
  stage: 'idle' | 'warn' | 'active' = 'idle';
  /** 出手起算的時間（s）。 */
  time = 0;
  /** 道的編號沿哪個軸增加。 */
  axis: 'x' | 'z' = 'x';
  /** 第一拍澆注的道的奇偶（0／1）。 */
  offset = 0;
  beats = 0;
  attack: PourLanesAttack | null = null;
  hitCount = 0;
  /** 這一步開始澆注的拍（音效；沒有時 -1）。 */
  started = -1;
  private beat = -1;
  private tickTimer = 0;
  private damage = 0;
  private readonly out: CastHit = { point: v3(), from: null, damage: 0 };

  constructor(private readonly floorOf: () => ArcFloor) {}

  get busy(): boolean {
    return this.stage !== 'idle';
  }

  get floor(): ArcFloor {
    return this.floorOf();
  }

  start(a: Readonly<PourLanesAttack>, axis: 'x' | 'z', offset: number, damageMult = 1, extra = 0): void {
    this.attack = a as PourLanesAttack;
    this.axis = axis;
    this.offset = offset & 1;
    this.beats = Math.max(1, Math.floor(a.beats + extra));
    this.damage = a.damage * damageMult;
    this.stage = 'warn';
    this.time = 0;
    this.beat = -1;
    this.tickTimer = 0;
    this.started = -1;
  }

  stop(): void {
    this.stage = 'idle';
    this.time = 0;
    this.attack = null;
    this.started = -1;
  }

  get laneCount(): number {
    const a = this.attack;
    if (!a) return 0;
    const f = this.floor;
    const i = this.axis === 'x' ? 0 : 1;
    return Math.max(1, Math.ceil((f.max[i]! - f.min[i]!) / a.laneWidth - 1e-6));
  }

  /** 地板上的點在第幾道（不在地板上 -1）。 */
  laneAt(x: number, z: number): number {
    const a = this.attack;
    const f = this.floor;
    if (!a || x < f.min[0] || x > f.max[0] || z < f.min[1] || z > f.max[1]) return -1;
    return Math.min(this.laneCount - 1, Math.floor(((this.axis === 'x' ? x - f.min[0] : z - f.min[1]) + 1e-9) / a.laneWidth));
  }

  /** 第 k 拍開始澆注的時間（出手起算）。 */
  beatStart(k: number): number {
    const a = this.attack!;
    return a.warn + k * a.interval;
  }

  /** 某一組道（奇偶）目前的狀態：澆注中，或下一拍的預警（進度 0..1）。 */
  view(parity: number, out: LaneView = { mode: 'off', progress: 0 }): LaneView {
    out.mode = 'off';
    out.progress = 0;
    const a = this.attack;
    if (!a || this.stage === 'idle') return out;
    for (let k = 0; k < this.beats; k++) {
      if (((k + this.offset) & 1) !== (parity & 1)) continue;
      const s = this.beatStart(k);
      if (this.time >= s && this.time < s + a.active) {
        out.mode = 'hot';
        out.progress = (this.time - s) / a.active;
        return out;
      }
      const w = k === 0 ? 0 : this.beatStart(k - 1);
      if (this.time >= w && this.time < s) {
        out.mode = 'warn';
        out.progress = (this.time - w) / Math.max(1e-3, s - w);
        return out;
      }
    }
    return out;
  }

  /** 推進一步；回傳這一步的傷害（沒有時 null）。空中、跑牆、抓鉤與高台上不受傷。 */
  step(dt: number, player: HazardPlayer | null): CastHit | null {
    this.started = -1;
    const a = this.attack;
    if (this.stage === 'idle' || !a || !(dt > 0)) return null;
    this.time += dt;
    if (this.time < a.warn) return null;
    this.stage = 'active';
    const k = Math.min(this.beats - 1, Math.floor((this.time - a.warn) / a.interval));
    if (k > this.beat) {
      this.beat = k;
      this.started = k;
      this.tickTimer = 0;
    }
    if (this.time >= this.beatStart(this.beats - 1) + a.active) {
      this.stop();
      return null;
    }
    if (this.time - this.beatStart(k) >= a.active || !player) return null;
    this.tickTimer -= dt;
    const lane = player.grounded && player.feet.y - this.floor.y <= a.groundHeight ? this.laneAt(player.feet.x, player.feet.z) : -1;
    if (lane < 0 || (lane & 1) !== ((k + this.offset) & 1) || this.tickTimer > 0) return null;
    this.tickTimer = a.tick;
    this.hitCount++;
    const o = this.out;
    o.point.x = player.feet.x;
    o.point.y = player.feet.y + 0.2;
    o.point.z = player.feet.z;
    o.damage = this.damage;
    return o;
  }
}

/** 鍛擊：每一組鎖定玩家當下的位置，先砸中心（離開圓圈），接著外圈的震波（回到剛砸過的圓圈裡，或跳過）。 */
export class HammerField {
  stage: 'idle' | 'warn' | 'active' = 'idle';
  time = 0;
  attack: HammerfallAttack | null = null;
  sets = 0;
  /** 目前的一組（-1 = 還沒鎖定）與鎖定後經過的時間（s）。 */
  set = -1;
  setTime = 0;
  readonly pos = v3();
  hitCount = 0;
  /** 這一步砸下的部分（音效與震動；沒有時 null）。 */
  impact: 'core' | 'ring' | null = null;
  private damageMult = 1;
  private readonly out: CastHit & { from: Vec3Like } = { point: v3(), from: v3(), damage: 0 };

  get busy(): boolean {
    return this.stage !== 'idle';
  }

  start(a: Readonly<HammerfallAttack>, damageMult = 1, extra = 0): void {
    this.attack = a as HammerfallAttack;
    this.sets = Math.max(1, Math.floor(a.sets + extra));
    this.damageMult = damageMult;
    this.stage = 'warn';
    this.time = 0;
    this.set = -1;
    this.setTime = 0;
    this.impact = null;
  }

  stop(): void {
    this.stage = 'idle';
    this.time = 0;
    this.set = -1;
    this.attack = null;
    this.impact = null;
  }

  get warnProgress(): number {
    const a = this.attack;
    return this.stage === 'warn' && a ? Math.min(1, this.time / Math.max(1e-3, a.warn)) : this.stage === 'idle' ? 0 : 1;
  }

  /** 中心與外圈的倒數進度（0..1；已經砸下或還沒開始時 -1）。 */
  progress(part: 'core' | 'ring'): number {
    const a = this.attack;
    if (this.stage !== 'active' || !a || this.set < 0) return -1;
    if (part === 'core') return this.setTime < a.fallTime ? this.setTime / a.fallTime : -1;
    return this.setTime < a.fallTime + a.ringDelay ? this.setTime / (a.fallTime + a.ringDelay) : -1;
  }

  step(dt: number, player: HazardPlayer | null, floorY: number): CastHit | null {
    this.impact = null;
    const a = this.attack;
    if (this.stage === 'idle' || !a || !(dt > 0)) return null;
    this.time += dt;
    if (this.stage === 'warn') {
      if (this.time < a.warn) return null;
      this.stage = 'active';
      this.lock(player, floorY);
      return null;
    }
    const was = this.setTime;
    this.setTime += dt;
    const ringAt = a.fallTime + a.ringDelay;
    let hit: CastHit | null = null;
    if (was < a.fallTime && this.setTime >= a.fallTime) {
      this.impact = 'core';
      hit = this.test(player, 0, a.radius, a.height, a.damage);
    } else if (was < ringAt && this.setTime >= ringAt) {
      this.impact = 'ring';
      hit = this.test(player, a.radius, a.ringRadius, a.ringHeight, a.ringDamage);
    }
    if (this.setTime >= a.setInterval) {
      if (this.set + 1 >= this.sets) this.stop();
      else this.lock(player, floorY);
    }
    return hit;
  }

  private lock(player: HazardPlayer | null, floorY: number): void {
    this.set++;
    this.setTime = 0;
    if (!player) return;
    this.pos.x = player.feet.x;
    this.pos.y = player.grounded ? player.feet.y : floorY;
    this.pos.z = player.feet.z;
  }

  /** 玩家膠囊碰到半徑 [r0, r1] 的環（r0 = 0 為圓）。環的內緣給玩家膠囊半徑的寬容。 */
  private test(p: HazardPlayer | null, r0: number, r1: number, height: number, damage: number): CastHit | null {
    if (!p || Math.abs(p.feet.y - this.pos.y) >= height) return null;
    const d = Math.hypot(p.feet.x - this.pos.x, p.feet.z - this.pos.z);
    if (d - p.radius >= r1 || (r0 > 0 && d <= r0)) return null;
    this.hitCount++;
    const o = this.out;
    o.point.x = p.feet.x;
    o.point.y = p.feet.y + 0.6;
    o.point.z = p.feet.z;
    o.from.x = this.pos.x;
    o.from.y = this.pos.y + 0.6;
    o.from.z = this.pos.z;
    o.damage = damage * this.damageMult;
    return o;
  }
}

/** 爐心爆燃：長預警後從機體往四面八方放出一次熱浪；身體中心與爐心之間有掩體（柱子、牆）就不受傷。 */
export class BurstField {
  stage: 'idle' | 'warn' | 'active' = 'idle';
  time = 0;
  attack: HeatBurstAttack | null = null;
  readonly origin = v3();
  /** 玩家目前沒有掩體（鎖定線與提示用）。 */
  exposed = false;
  hitCount = 0;
  /** 這一步放出（音效）。 */
  released = false;
  private damage = 0;
  private readonly dir = v3();
  private readonly out: CastHit & { from: Vec3Like } = { point: v3(), from: v3(), damage: 0 };

  get busy(): boolean {
    return this.stage !== 'idle';
  }

  get warnProgress(): number {
    const a = this.attack;
    return this.stage === 'warn' && a ? Math.min(1, this.time / Math.max(1e-3, a.warn)) : this.stage === 'idle' ? 0 : 1;
  }

  start(a: Readonly<HeatBurstAttack>, origin: Readonly<Vec3Like>, damageMult = 1): void {
    this.attack = a as HeatBurstAttack;
    this.damage = a.damage * damageMult;
    this.origin.x = origin.x;
    this.origin.y = origin.y;
    this.origin.z = origin.z;
    this.stage = 'warn';
    this.time = 0;
    this.exposed = false;
    this.released = false;
  }

  stop(): void {
    this.stage = 'idle';
    this.time = 0;
    this.attack = null;
    this.exposed = false;
    this.released = false;
  }

  /** 爐心 → 玩家身體中心之間有沒有掩體。 */
  covered(p: Pick<HazardPlayer, 'feet' | 'height'>, ray: WorldRay): boolean {
    const d = this.dir;
    d.x = p.feet.x - this.origin.x;
    d.y = p.feet.y + p.height * 0.5 - this.origin.y;
    d.z = p.feet.z - this.origin.z;
    const l = Math.hypot(d.x, d.y, d.z);
    if (l < 1e-3) return false;
    d.x /= l;
    d.y /= l;
    d.z /= l;
    const hit = ray(this.origin, d, l);
    return hit !== null && hit < l - 0.05;
  }

  /** origin：機體目前的位置（預警期間跟著機體）。 */
  step(dt: number, player: HazardPlayer | null, origin: Readonly<Vec3Like>, ray: WorldRay): CastHit | null {
    this.released = false;
    const a = this.attack;
    if (this.stage === 'idle' || !a || !(dt > 0)) return null;
    this.time += dt;
    if (this.stage === 'active') {
      if (this.time >= a.active) this.stop();
      return null;
    }
    this.origin.x = origin.x;
    this.origin.y = origin.y;
    this.origin.z = origin.z;
    this.exposed = player !== null && !this.covered(player, ray);
    if (this.time < a.warn) return null;
    this.stage = 'active';
    this.time = 0;
    this.released = true;
    if (!player || !this.exposed) return null;
    this.exposed = false;
    this.hitCount++;
    const o = this.out;
    o.point.x = player.feet.x;
    o.point.y = player.feet.y + player.height * 0.5;
    o.point.z = player.feet.z;
    o.from.x = this.origin.x;
    o.from.y = this.origin.y;
    o.from.z = this.origin.z;
    o.damage = this.damage;
    return o;
  }
}
