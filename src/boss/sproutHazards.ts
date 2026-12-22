// Boss「萌芽主機」的場地攻擊邏輯（M5-04c）：交替竄出的根列（每一拍橫移一列）、成批綻放的花區（走進花與花之間的空隙）。
// 與 hazards.ts／frostHazards.ts 相同的規則：純邏輯、不碰 three，傷害由 BossSystem 套用（Dash 無敵照常生效）。數值都在 BossDef。
import type { BloomFieldAttack, BossAttackDef, BossDef, RootLanesAttack } from '@/boss/BossDef';
import type { FrostHit } from '@/boss/frostHazards';
import { blastDamage, type ArcFloor, type HazardPlayer } from '@/boss/hazards';
import type { Rng } from '@/core/Rng';
import type { Vec3Like } from '@/physics/Physics';

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

/** 根列：場地沿一個軸切成等寬的列，奇數列與偶數列輪流竄出根刺。一拍竄出的同時，下一拍（另一半的列）開始預警。 */
export class RootLaneField {
  stage: 'idle' | 'warn' | 'active' = 'idle';
  time = 0;
  /** 列沿哪個軸排列：0 = 沿 x 切（列平行 z），1 = 沿 z 切（列平行 x）。 */
  axis: 0 | 1 = 0;
  /** 已經竄出的拍數與總拍數。 */
  beat = 0;
  beats = 0;
  /** 第一拍竄出的列的奇偶（0／1）。 */
  parity: 0 | 1 = 0;
  interval = 1.3;
  /** 這一步竄出（音效、震動）。 */
  erupted = false;
  hitCount = 0;
  attack: RootLanesAttack | null = null;
  floor: Readonly<ArcFloor> | null = null;
  private damageMult = 1;
  private hitThisBeat = false;
  private readonly out: FrostHit = { point: v3(), from: v3(), damage: 0 };

  get busy(): boolean {
    return this.stage !== 'idle';
  }

  get laneCount(): number {
    const f = this.floor;
    const a = this.attack;
    return f && a ? Math.ceil((f.max[this.axis] - f.min[this.axis]) / a.laneWidth - 1e-6) : 0;
  }

  /** 下一拍（正在預警）的列的奇偶；沒有下一拍時 −1。 */
  get warnParity(): number {
    return this.busy && this.beat < this.beats ? (this.parity + this.beat) % 2 : -1;
  }

  /** 下一拍的預警進度 0–1。 */
  get warnProgress(): number {
    const a = this.attack;
    if (!a || !this.busy) return 0;
    const from = this.beat === 0 ? 0 : a.warn + (this.beat - 1) * this.interval;
    const to = a.warn + this.beat * this.interval;
    return Math.min(1, Math.max(0, (this.time - from) / (to - from)));
  }

  /** 正在地面上的根（奇偶與出現後的時間）；沒有時奇偶 −1。 */
  get upParity(): number {
    return this.upTime >= 0 ? (this.parity + this.beat - 1) % 2 : -1;
  }

  get upTime(): number {
    const a = this.attack;
    if (!a || !this.busy || this.beat === 0) return -1;
    const t = this.time - (a.warn + (this.beat - 1) * this.interval);
    return t <= a.linger ? t : -1;
  }

  start(a: Readonly<RootLanesAttack>, floor: Readonly<ArcFloor>, rng: Rng, damageMult = 1, speedMult = 1, extra = 0): void {
    this.attack = a as RootLanesAttack;
    this.floor = floor;
    this.stage = 'warn';
    this.time = 0;
    this.beat = 0;
    this.beats = Math.max(1, Math.floor(a.beats + extra));
    this.interval = a.interval / Math.max(0.1, speedMult);
    this.damageMult = damageMult;
    this.axis = rng.chance(0.5) ? 0 : 1;
    this.parity = rng.chance(0.5) ? 0 : 1;
    this.hitThisBeat = false;
    this.erupted = false;
  }

  stop(): void {
    this.stage = 'idle';
    this.time = 0;
    this.beat = 0;
    this.erupted = false;
    this.attack = null;
  }

  /** 位置所在的列（場地外 = −1）。 */
  laneAt(x: number, z: number): number {
    const f = this.floor;
    const a = this.attack;
    if (!f || !a || x < f.min[0] || x > f.max[0] || z < f.min[1] || z > f.max[1]) return -1;
    return Math.min(this.laneCount - 1, Math.floor(((this.axis === 0 ? x : z) - f.min[this.axis]) / a.laneWidth));
  }

  step(dt: number, player: HazardPlayer | null): FrostHit | null {
    this.erupted = false;
    const a = this.attack;
    if (this.stage === 'idle' || !a || !this.floor || !(dt > 0)) return null;
    this.time += dt;
    if (this.beat < this.beats && this.time >= a.warn + this.beat * this.interval) {
      this.beat++;
      this.stage = 'active';
      this.erupted = true;
      this.hitThisBeat = false;
    }
    let hit: FrostHit | null = null;
    const up = this.upParity;
    if (up >= 0 && player && !this.hitThisBeat && player.feet.y - this.floor.y < a.height) {
      const lane = this.laneAt(player.feet.x, player.feet.z);
      if (lane >= 0 && lane % 2 === up) {
        this.hitThisBeat = true;
        this.hitCount++;
        const o = this.out;
        o.point.x = player.feet.x;
        o.point.y = player.feet.y + 0.3;
        o.point.z = player.feet.z;
        o.from.x = player.feet.x;
        o.from.y = this.floor.y - 1;
        o.from.z = player.feet.z;
        o.damage = a.damage * this.damageMult;
        hit = o;
      }
    }
    if (this.beat >= this.beats && this.upTime < 0) this.stop();
    return hit;
  }
}

export interface Bloom {
  pos: Vec3Like;
  /** 綻放前的剩餘時間（s）；綻放後為 0。 */
  left: number;
  /** 綻放後經過的時間（外觀用）。 */
  age: number;
  burst: boolean;
}

const BURST_TIME = 0.35;

/** 花區：一批一批長出來的花，第一朵在玩家腳下，其他分散在場地上，彼此保證留出走得過去的空隙；長滿後同時綻放。 */
export class BloomField {
  stage: 'idle' | 'warn' | 'active' = 'idle';
  time = 0;
  readonly blooms: Bloom[] = [];
  /** 這一步綻放的中心（一批一次音效；下一步清空）。 */
  readonly bursts: Vec3Like[] = [];
  attack: BloomFieldAttack | null = null;
  hitCount = 0;
  private wave = 0;
  private count = 0;
  private damageMult = 1;
  private floor: Readonly<ArcFloor> | null = null;
  private readonly out: FrostHit = { point: v3(), from: v3(), damage: 0 };

  get busy(): boolean {
    return this.stage !== 'idle';
  }

  get warnProgress(): number {
    const a = this.attack;
    return this.stage === 'warn' && a ? Math.min(1, this.time / Math.max(1e-3, a.warn)) : this.stage === 'idle' ? 0 : 1;
  }

  start(a: Readonly<BloomFieldAttack>, floor: Readonly<ArcFloor>, damageMult = 1, extra = 0): void {
    this.attack = a as BloomFieldAttack;
    this.floor = floor;
    this.damageMult = damageMult;
    this.count = Math.max(1, Math.floor(a.count + extra));
    this.wave = 0;
    this.stage = 'warn';
    this.time = 0;
    this.blooms.length = 0;
    this.bursts.length = 0;
  }

  stop(): void {
    this.stage = 'idle';
    this.time = 0;
    this.blooms.length = 0;
    this.bursts.length = 0;
    this.attack = null;
  }

  step(dt: number, player: HazardPlayer | null, rng: Rng): FrostHit | null {
    this.bursts.length = 0;
    const a = this.attack;
    if (this.stage === 'idle' || !a || !this.floor || !(dt > 0)) return null;
    this.time += dt;
    if (this.stage === 'warn') {
      if (this.time < a.warn) return null;
      this.stage = 'active';
      this.time -= a.warn;
    }
    let hit: FrostHit | null = null;
    for (let i = this.blooms.length - 1; i >= 0; i--) {
      const b = this.blooms[i]!;
      if (b.burst) {
        b.age += dt;
        if (b.age >= BURST_TIME) this.blooms.splice(i, 1);
        continue;
      }
      b.left -= dt;
      if (b.left > 0) continue;
      b.left = 0;
      b.burst = true;
      this.bursts.push(b.pos);
      if (!player || hit || player.feet.y - b.pos.y >= a.height) continue;
      const dist = Math.max(0, Math.hypot(player.feet.x - b.pos.x, player.feet.z - b.pos.z) - player.radius);
      const dmg = blastDamage(dist, a.radius, a.damage * this.damageMult, a.edgeMult);
      if (dmg <= 0) continue;
      this.hitCount++;
      const o = this.out;
      o.point.x = player.feet.x;
      o.point.y = player.feet.y + 0.9;
      o.point.z = player.feet.z;
      o.from.x = b.pos.x;
      o.from.y = b.pos.y;
      o.from.z = b.pos.z;
      o.damage = dmg;
      hit = o;
    }
    while (this.wave < a.waves && this.time >= this.wave * a.interval) {
      this.plant(player, rng);
      this.wave++;
    }
    if (this.wave >= a.waves && this.blooms.length === 0) this.stop();
    return hit;
  }

  private plant(player: HazardPlayer | null, rng: Rng): void {
    const a = this.attack!;
    const f = this.floor!;
    const spacing = a.radius * 2 + a.gap;
    const placed: Vec3Like[] = [];
    const clamp = (x: number, i: 0 | 1): number => Math.min(f.max[i] - 1, Math.max(f.min[i] + 1, x));
    if (player) placed.push({ x: clamp(player.feet.x, 0), y: f.y, z: clamp(player.feet.z, 1) });
    for (let tries = 0; placed.length < this.count && tries < this.count * 30; tries++) {
      const p = { x: rng.range(f.min[0] + 1, f.max[0] - 1), y: f.y, z: rng.range(f.min[1] + 1, f.max[1] - 1) };
      if (placed.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= spacing)) placed.push(p);
    }
    for (const pos of placed) this.blooms.push({ pos, left: a.grow, age: 0, burst: false });
  }
}

/** BossSystem 給的回呼：傷害、每拍／每批的事件（音效）、整招結束。 */
export interface SproutPort {
  hit(kind: 'root' | 'bloom', h: Readonly<FrostHit>): void;
  impact(kind: 'rootLanes' | 'bloomField', at: Readonly<Vec3Like>): void;
  done(kind: 'rootLanes' | 'bloomField'): void;
}

/** 兩種場地攻擊的組合（BossSystem 只呼叫 start／step／stop）。兩者同屬 field 頻道，不會同時出現。 */
export class SproutAttacks {
  readonly roots = new RootLaneField();
  readonly bloom = new BloomField();
  private readonly at = v3();

  get busy(): boolean {
    return this.roots.busy || this.bloom.busy;
  }

  /** enrage：狂暴時傳入（根列加速並多幾拍、每批多幾朵花）。 */
  start(a: BossAttackDef, floor: Readonly<ArcFloor>, rng: Rng, damageMult: number, enrage: BossDef['enrage'] | null): void {
    if (a.kind === 'rootLanes') this.roots.start(a, floor, rng, damageMult, enrage?.speedMult ?? 1, enrage?.extraWalls ?? 0);
    else if (a.kind === 'bloomField') this.bloom.start(a, floor, damageMult, enrage?.extraMissiles ?? 0);
  }

  step(dt: number, player: HazardPlayer | null, rng: Rng, port: SproutPort): void {
    if (this.roots.busy) {
      const h = this.roots.step(dt, player);
      if (this.roots.erupted) {
        const f = this.roots.floor!;
        this.at.x = player?.feet.x ?? f.center.x;
        this.at.y = f.y;
        this.at.z = player?.feet.z ?? f.center.z;
        port.impact('rootLanes', this.at);
      }
      if (h) port.hit('root', h);
      if (!this.roots.busy) port.done('rootLanes');
    }
    if (this.bloom.busy) {
      const h = this.bloom.step(dt, player, rng);
      // 一批同時綻放：只發一次事件（第一朵是玩家腳下那朵，倒序處理所以在最後）。
      const last = this.bloom.bursts[this.bloom.bursts.length - 1];
      if (last) port.impact('bloomField', last);
      if (h) port.hit('bloom', h);
      if (!this.bloom.busy) port.done('bloomField');
    }
  }

  stop(): void {
    this.roots.stop();
    this.bloom.stop();
  }
}
