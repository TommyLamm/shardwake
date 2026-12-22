// Boss「霜脈」的場地與投射物邏輯（M5-04a）：擴散的霜環（跳過或 Dash 穿過）、追著玩家落下的冰柱（離開範圍圈）。
// 與 hazards.ts 相同的規則：純邏輯、不碰 three，傷害由 BossSystem 套用（Dash 無敵照常生效）。數值都在 BossDef。
import type { IcefallAttack, RingWaveAttack } from '@/boss/BossDef';
import { blastDamage, type HazardPlayer } from '@/boss/hazards';
import type { Rng } from '@/core/Rng';
import type { Vec3Like } from '@/physics/Physics';

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export interface FrostRing {
  /** 目前與上一步的半徑（m）；< 0 = 還沒放出。 */
  radius: number;
  prevRadius: number;
  /** 已經判定過（每道環對玩家只判定一次，被 Dash 閃掉也算）。 */
  hit: boolean;
  done: boolean;
}

export interface FrostHit {
  point: Vec3Like;
  /** 傷害來源的位置（受擊方向指示）。 */
  from: Vec3Like;
  damage: number;
}

export class RingWaveField {
  stage: 'idle' | 'warn' | 'active' = 'idle';
  time = 0;
  readonly origin = v3();
  readonly rings: FrostRing[] = [];
  height = 0.8;
  thickness = 0.8;
  speed = 16;
  innerRadius = 1;
  maxRadius = 36;
  interval = 1.3;
  damage = 0;
  warnTime = 1;
  hitCount = 0;
  /** 這一步放出的環數（音效）。 */
  launched = 0;
  private readonly out: FrostHit = { point: v3(), from: v3(), damage: 0 };

  get busy(): boolean {
    return this.stage !== 'idle';
  }

  get warnProgress(): number {
    return this.stage === 'warn' ? Math.min(1, this.time / Math.max(1e-3, this.warnTime)) : this.stage === 'idle' ? 0 : 1;
  }

  start(a: Readonly<RingWaveAttack>, origin: Readonly<Vec3Like>, damageMult = 1, speedMult = 1, extra = 0): void {
    this.stage = 'warn';
    this.time = 0;
    this.origin.x = origin.x;
    this.origin.y = origin.y;
    this.origin.z = origin.z;
    this.height = a.height;
    this.thickness = a.thickness;
    this.speed = a.speed * speedMult;
    this.innerRadius = a.innerRadius;
    this.maxRadius = a.maxRadius;
    this.interval = a.interval;
    this.damage = a.damage * damageMult;
    this.warnTime = a.warn;
    this.rings.length = 0;
    const n = Math.max(1, Math.floor(a.rings + extra));
    for (let i = 0; i < n; i++) this.rings.push({ radius: -1, prevRadius: -1, hit: false, done: false });
  }

  stop(): void {
    this.stage = 'idle';
    this.time = 0;
    this.rings.length = 0;
    this.launched = 0;
  }

  /** 推進一步；回傳這一步打到玩家的傷害（一步最多一次；沒有時 null）。 */
  step(dt: number, player: HazardPlayer | null): FrostHit | null {
    this.launched = 0;
    if (this.stage === 'idle' || !(dt > 0)) return null;
    this.time += dt;
    if (this.stage === 'warn') {
      if (this.time < this.warnTime) return null;
      this.stage = 'active';
      this.time -= this.warnTime;
    }
    let hit: FrostHit | null = null;
    let left = 0;
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i]!;
      if (r.done) continue;
      left++;
      const t = this.time - i * this.interval;
      if (t < 0) continue;
      if (r.radius < 0) {
        this.launched++;
        r.prevRadius = this.innerRadius;
      } else r.prevRadius = r.radius;
      r.radius = this.innerRadius + this.speed * t;
      if (player && !r.hit && !hit && this.touches(r, player)) {
        r.hit = true;
        this.hitCount++;
        const o = this.out;
        o.point.x = player.feet.x;
        o.point.y = player.feet.y + 0.3;
        o.point.z = player.feet.z;
        o.from.x = this.origin.x;
        o.from.y = player.feet.y + 0.3;
        o.from.z = this.origin.z;
        o.damage = this.damage;
        hit = o;
      }
      if (r.radius > this.maxRadius) {
        r.done = true;
        left--;
      }
    }
    if (left === 0) this.stop();
    return hit;
  }

  /** 這一步環掃過玩家（相對半徑的連續判定，不會因為步長漏判），而且腳底低於環頂。 */
  private touches(r: Readonly<FrostRing>, p: HazardPlayer): boolean {
    if (Math.min(p.feet.y, p.prevFeet.y) - this.origin.y >= this.height) return false;
    const d = Math.hypot(p.feet.x - this.origin.x, p.feet.z - this.origin.z);
    const d0 = Math.hypot(p.prevFeet.x - this.origin.x, p.prevFeet.z - this.origin.z);
    const a = d0 - r.prevRadius;
    const b = d - r.radius;
    const half = this.thickness / 2 + p.radius;
    return Math.min(a, b) <= half && Math.max(a, b) >= -half;
  }
}

export interface Icicle {
  /** 落點（地面）。 */
  pos: Vec3Like;
  /** 落下前的剩餘時間（s）；落地後為 0。 */
  left: number;
  /** 落地後經過的時間（外觀用）。 */
  age: number;
  landed: boolean;
}

const LANDED_TIME = 0.3;

export class IcefallField {
  stage: 'idle' | 'warn' | 'active' = 'idle';
  time = 0;
  readonly drops: Icicle[] = [];
  /** 這一步落地的冰柱（音效與震動；下一步會清空）。 */
  readonly impacts: Vec3Like[] = [];
  attack: IcefallAttack | null = null;
  hitCount = 0;
  private spawned = 0;
  private total = 0;
  private damageMult = 1;
  private readonly out: FrostHit = { point: v3(), from: v3(), damage: 0 };

  get busy(): boolean {
    return this.stage !== 'idle';
  }

  /** 全部放出了（頻道可以收招；還在落下的繼續）。 */
  get warnProgress(): number {
    const a = this.attack;
    return this.stage === 'warn' && a ? Math.min(1, this.time / Math.max(1e-3, a.warn)) : this.stage === 'idle' ? 0 : 1;
  }

  start(a: Readonly<IcefallAttack>, damageMult = 1, extra = 0): void {
    this.attack = a as IcefallAttack;
    this.damageMult = damageMult;
    this.total = Math.max(1, Math.floor(a.count + extra));
    this.spawned = 0;
    this.stage = 'warn';
    this.time = 0;
    this.drops.length = 0;
    this.impacts.length = 0;
  }

  stop(): void {
    this.stage = 'idle';
    this.time = 0;
    this.drops.length = 0;
    this.impacts.length = 0;
    this.attack = null;
  }

  /**
   * 推進一步。每根冰柱出現時鎖定玩家當下的位置（之後不再追），fallTime 秒後落地；回傳這一步的傷害（沒有時 null）。
   * floorY：競技場地面（玩家在空中時落點放在地面）。
   */
  step(dt: number, player: HazardPlayer | null, floorY: number, rng: Rng): FrostHit | null {
    this.impacts.length = 0;
    const a = this.attack;
    if (this.stage === 'idle' || !a || !(dt > 0)) return null;
    this.time += dt;
    if (this.stage === 'warn') {
      if (this.time < a.warn) return null;
      this.stage = 'active';
      this.time -= a.warn;
    }
    let hit: FrostHit | null = null;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      if (d.landed) {
        d.age += dt;
        if (d.age >= LANDED_TIME) this.drops.splice(i, 1);
        continue;
      }
      d.left -= dt;
      if (d.left > 0) continue;
      d.left = 0;
      d.landed = true;
      this.impacts.push(d.pos);
      if (!player || hit || Math.abs(player.feet.y - d.pos.y) >= a.height) continue;
      const dist = Math.max(0, Math.hypot(player.feet.x - d.pos.x, player.feet.z - d.pos.z) - player.radius);
      const dmg = blastDamage(dist, a.radius, a.damage * this.damageMult, a.edgeMult);
      if (dmg <= 0) continue;
      this.hitCount++;
      const o = this.out;
      o.point.x = player.feet.x;
      o.point.y = player.feet.y + 0.9;
      o.point.z = player.feet.z;
      o.from.x = d.pos.x;
      o.from.y = d.pos.y + 6;
      o.from.z = d.pos.z;
      o.damage = dmg;
      hit = o;
    }
    while (this.spawned < this.total && this.time >= this.spawned * a.interval) {
      // 沒有玩家（死亡、離場）時照樣消耗次數，讓頻道正常收招。
      if (player) {
        const ang = rng.range(0, Math.PI * 2);
        const off = rng.range(0, a.scatter);
        this.drops.push({ pos: { x: player.feet.x + Math.cos(ang) * off, y: player.grounded ? player.feet.y : floorY, z: player.feet.z + Math.sin(ang) * off }, left: a.fallTime, age: 0, landed: false });
      }
      this.spawned++;
    }
    if (this.spawned >= this.total && this.drops.length === 0) this.stop();
    return hit;
  }
}