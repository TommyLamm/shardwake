// 敵方拋射物（M3-02）：哨兵的手雷、堡壘的火箭齊射。固定容量物件池（滿了回收最舊的）。
//
// - 發射時依飛行時間解出拋物線初速（重力 ORDNANCE_CONFIG.gravity），並把整條弧線切成 arcSamples 段逐段 raycast：
//   碰到世界幾何就在那裡提早落地（不會穿牆）；之後每步只沿預先算好的弧線內插位置，不再查詢物理。
// - 落點從發射起就有地面範圍標記（EnemyManager 畫成 ground 預警，進度 = 經過時間 ÷（飛行 + 引信）），
//   落地後 fuse 秒爆炸：以落點為球心，玩家身體中心在 radius（+ 玩家半徑的一半）內、且球心到玩家沒有牆才受傷，
//   中心 damage → 邊緣 × edgeMult。傷害種類為 splash（Dash 無敵可躲，PlayerHealth 處理）。
// - 事件：`enemy:ordnance`（launch／detonate），特效與音效在 main 與 AudioEvents。
import { createDamageInfo, type Damageable, type DamageInfo } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { Pool } from '@/core/Pool';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';

export interface OrdnanceConfig {
  /** 拋射物的重力（m/s²；越大弧線越高）。 */
  gravity: number;
  /** 發射時檢查弧線碰撞的分段數。 */
  arcSamples: number;
}

export const ORDNANCE_CONFIG: OrdnanceConfig = {
  gravity: 18,
  arcSamples: 20,
};

export const ORDNANCE_PANEL: ConfigSchema<OrdnanceConfig> = {
  gravity: { label: '拋射重力 m/s²', min: 1, max: 60, step: 0.5, description: '越大弧線越高（飛行時間不變）' },
  arcSamples: { label: '弧線碰撞分段', min: 4, max: 64, step: 1 },
};

export interface Shell {
  id: number;
  source: string;
  weaponId: string;
  damage: number;
  radius: number;
  edgeMult: number;
  /** 外觀：顏色、半徑、拖尾。 */
  color: number;
  size: number;
  trail: number;
  /** 弧線：起點、初速、落地時間（s）、引信（s）、經過時間。 */
  readonly start: Vec3Like;
  readonly v0: Vec3Like;
  flight: number;
  fuse: number;
  age: number;
  landed: boolean;
  /** 落點與表面法線。 */
  readonly landing: Vec3Like;
  readonly normal: Vec3Like;
  /** BoltSource（PlasmaBolts 外觀）。 */
  readonly position: Vec3Like;
  readonly previousPosition: Vec3Like;
  readonly velocity: Vec3Like;
  readonly origin: Vec3Like;
}

export interface LaunchParams {
  source: string;
  weaponId: string;
  from: Readonly<Vec3Like>;
  to: Readonly<Vec3Like>;
  flightTime: number;
  fuse: number;
  damage: number;
  radius: number;
  edgeMult: number;
  color: number;
  size: number;
  trail: number;
}

export interface OrdnancePlayer {
  readonly center: Readonly<Vec3Like>;
  readonly radius: number;
  readonly target: Damageable | null;
}

export interface OrdnanceOptions {
  physics?: Physics | null;
  bus?: EventBus<GameEvents> | undefined;
  capacity?: number;
  config?: OrdnanceConfig;
  getPlayer?: () => OrdnancePlayer | null;
}

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

export class Ordnance {
  readonly pool: Pool<Shell>;
  readonly config: OrdnanceConfig;
  readonly stats = { launched: 0, detonated: 0, hitPlayer: 0, early: 0 };
  private nextId = 1;
  private readonly info: DamageInfo = createDamageInfo();
  private readonly done: Shell[] = [];
  private readonly a = v3();
  private readonly b = v3();
  private readonly seg = v3();
  private readonly ev: GameEvents['enemy:ordnance'] = { id: 0, source: '', weaponId: '', phase: 'launch', position: v3(), landing: v3(), radius: 0, hitPlayer: false };

  constructor(private readonly options: OrdnanceOptions = {}) {
    this.config = options.config ?? ORDNANCE_CONFIG;
    this.pool = new Pool<Shell>({
      max: Math.max(1, Math.floor(options.capacity ?? 48)),
      create: () => ({
        id: 0,
        source: '',
        weaponId: '',
        damage: 0,
        radius: 0,
        edgeMult: 0.5,
        color: 0xffffff,
        size: 0.2,
        trail: 1,
        start: v3(),
        v0: v3(),
        flight: 1,
        fuse: 0,
        age: 0,
        landed: false,
        landing: v3(),
        normal: { x: 0, y: 1, z: 0 },
        position: v3(),
        previousPosition: v3(),
        velocity: v3(),
        origin: v3(),
      }),
      whenExhausted: 'recycleOldest',
    });
  }

  get activeCount(): number {
    return this.pool.activeCount;
  }

  /** 發射一顆：解出弧線、檢查碰撞（提早落地）。 */
  launch(p: Readonly<LaunchParams>): Shell | null {
    const T = Math.max(0.05, p.flightTime);
    const s = this.pool.acquire();
    if (!s) return null;
    const g = Math.max(0.1, this.config.gravity);
    s.id = this.nextId++;
    s.source = p.source;
    s.weaponId = p.weaponId;
    s.damage = p.damage;
    s.radius = p.radius;
    s.edgeMult = p.edgeMult;
    s.color = p.color;
    s.size = p.size;
    s.trail = p.trail;
    s.fuse = Math.max(0, p.fuse);
    s.age = 0;
    s.landed = false;
    copy(s.start, p.from);
    copy(s.origin, p.from);
    copy(s.position, p.from);
    copy(s.previousPosition, p.from);
    s.v0.x = (p.to.x - p.from.x) / T;
    s.v0.z = (p.to.z - p.from.z) / T;
    s.v0.y = (p.to.y - p.from.y + 0.5 * g * T * T) / T;
    copy(s.velocity, s.v0);
    // 沿弧線逐段 raycast：碰到幾何就提早落地。
    s.flight = T;
    copy(s.landing, p.to);
    s.normal.x = 0;
    s.normal.y = 1;
    s.normal.z = 0;
    const ph = this.options.physics;
    if (ph) {
      const n = Math.max(2, Math.floor(this.config.arcSamples));
      this.at(s, 0, this.a);
      for (let i = 1; i <= n; i++) {
        const t1 = (T * i) / n;
        this.at(s, t1, this.b);
        const seg = this.seg;
        seg.x = this.b.x - this.a.x;
        seg.y = this.b.y - this.a.y;
        seg.z = this.b.z - this.a.z;
        // 最後一段多延伸一點，讓落點貼在地面上。
        const len = Math.hypot(seg.x, seg.y, seg.z);
        const extra = i === n ? 0.6 : 0;
        if (len > 1e-6) {
          const hit = ph.raycast(this.a, seg, len + extra, QueryMask.world);
          if (hit) {
            const f = Math.min(1, hit.distance / len);
            s.flight = (T * (i - 1)) / n + (T / n) * f;
            s.landing.x = this.a.x + (seg.x / len) * hit.distance;
            s.landing.y = this.a.y + (seg.y / len) * hit.distance;
            s.landing.z = this.a.z + (seg.z / len) * hit.distance;
            copy(s.normal, hit.normal);
            if (i < n) this.stats.early++;
            break;
          }
        }
        copy(this.a, this.b);
      }
    }
    this.stats.launched++;
    this.emit('launch', s, false);
    return s;
  }

  /** 弧線上 t 秒的位置。 */
  at(s: Readonly<Shell>, t: number, out: Vec3Like): Vec3Like {
    const g = Math.max(0.1, this.config.gravity);
    out.x = s.start.x + s.v0.x * t;
    out.y = s.start.y + s.v0.y * t - 0.5 * g * t * t;
    out.z = s.start.z + s.v0.z * t;
    return out;
  }

  step(dt: number): void {
    if (this.pool.activeCount === 0 || !(dt > 0)) return;
    const done = this.done;
    done.length = 0;
    const g = Math.max(0.1, this.config.gravity);
    this.pool.forEachActive((s) => {
      copy(s.previousPosition, s.position);
      s.age += dt;
      if (!s.landed) {
        if (s.age >= s.flight) {
          s.landed = true;
          s.position.x = s.landing.x + s.normal.x * s.size;
          s.position.y = s.landing.y + s.normal.y * s.size;
          s.position.z = s.landing.z + s.normal.z * s.size;
          s.velocity.x = s.velocity.y = s.velocity.z = 0;
        } else {
          this.at(s, s.age, s.position);
          s.velocity.x = s.v0.x;
          s.velocity.y = s.v0.y - g * s.age;
          s.velocity.z = s.v0.z;
        }
      }
      if (s.landed && s.age >= s.flight + s.fuse) done.push(s);
    });
    for (const s of done) {
      this.detonate(s);
      this.pool.release(s);
    }
    done.length = 0;
  }

  /** 標記進度 0..1（發射 → 爆炸）。 */
  progress(s: Readonly<Shell>): number {
    return Math.min(1, s.age / Math.max(1e-3, s.flight + s.fuse));
  }

  clear(): void {
    this.pool.releaseAll();
  }

  private detonate(s: Shell): void {
    this.stats.detonated++;
    let hit = false;
    const pl = this.options.getPlayer?.() ?? null;
    const target = pl?.target ?? null;
    if (pl && target && target.alive) {
      const c = this.a;
      c.x = s.landing.x + s.normal.x * 0.3;
      c.y = s.landing.y + s.normal.y * 0.3;
      c.z = s.landing.z + s.normal.z * 0.3;
      const pc = pl.center;
      const dx = pc.x - c.x;
      const dy = pc.y - c.y;
      const dz = pc.z - c.z;
      const d = Math.hypot(dx, dy, dz);
      const reach = s.radius + pl.radius * 0.5;
      if (d <= reach) {
        const ph = this.options.physics;
        const dir = this.seg;
        dir.x = dx;
        dir.y = dy;
        dir.z = dz;
        const blocked = ph && d > 1e-3 ? ph.raycast(c, dir, d, QueryMask.world) !== null : false;
        if (!blocked) {
          hit = true;
          this.stats.hitPlayer++;
          const info = this.info;
          const t = Math.min(1, d / Math.max(1e-3, reach));
          info.amount = s.damage * (1 + (s.edgeMult - 1) * t);
          info.isCrit = false;
          copy(info.point, pc);
          const nl = d > 1e-6 ? d : 1;
          info.dir.x = d > 1e-6 ? dx / nl : 0;
          info.dir.y = d > 1e-6 ? dy / nl : 1;
          info.dir.z = d > 1e-6 ? dz / nl : 0;
          info.normal.x = -info.dir.x;
          info.normal.y = -info.dir.y;
          info.normal.z = -info.dir.z;
          info.source = s.source;
          info.weaponId = s.weaponId;
          info.isKill = false;
          info.target = target;
          info.zone = 'body';
          info.kind = 'splash';
          info.shotId = -s.id;
          info.distance = d;
          info.element = null;
          info.layer = null;
          const out = target.applyDamage(info);
          info.isKill = out.killed;
          this.options.bus?.emit('combat:damage', info);
        }
      }
    }
    this.emit('detonate', s, hit);
  }

  private emit(phase: 'launch' | 'detonate', s: Readonly<Shell>, hitPlayer: boolean): void {
    const bus = this.options.bus;
    if (!bus) return;
    const ev = this.ev;
    ev.id = s.id;
    ev.source = s.source;
    ev.weaponId = s.weaponId;
    ev.phase = phase;
    copy(ev.position, phase === 'launch' ? s.start : s.landing);
    copy(ev.landing, s.landing);
    ev.radius = s.radius;
    ev.hitPlayer = hitPlayer;
    bus.emit('enemy:ordnance', ev);
  }
}

function copy(dst: Vec3Like, src: Readonly<Vec3Like>): void {
  dst.x = src.x;
  dst.y = src.y;
  dst.z = src.z;
}
