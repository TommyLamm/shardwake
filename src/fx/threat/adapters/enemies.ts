// 敵人的預警（M7-19）：AttackRunner、Ordnance、精英傳送的狀態 → 威脅。只讀，每畫面由 EnemyManager 呼叫。
//   範圍重擊、跳撲、自爆  圓（中心與半徑 = 判定；跳撲維持到落地）     震地  圓＋波牆（牆高 = 跳過的高度）
//   俯衝                  地面的長條，寬度 = 身體 + 玩家的半徑          拋射  淡的拋物線＋落點圓（填滿 = 爆炸）
//   狙擊                  虛線追蹤 → 鎖定後變粗的實線與 X                支援  往同伴走的箭頭、召喚圈（不會傷人，不用紅色）
import type { Enemy } from '@/ai/Enemy';
import type { AttackDef } from '@/ai/EnemyDef';
import type { Ordnance, Shell } from '@/ai/Ordnance';
import type { HostileBolts, HostileBolt } from '@/combat/HostileBolts';
import type { CombatRole } from '@/fx/language/VisualLanguage';
import { blastRadius, diveLane, STANDING } from '@/fx/threat/footprints';
import { enemyElement, enemyResponse } from '@/fx/threat/responses';
import type { ThreatSystem } from '@/fx/threat/ThreatSystem';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';

export interface EnemyThreatSource {
  readonly enemies: readonly Enemy[];
  readonly bolts: HostileBolts;
  readonly ordnance: Ordnance;
  readonly physics: Physics | null;
  readonly player: { readonly center: Readonly<Vec3Like>; readonly feet: Readonly<Vec3Like>; readonly radius: number } | null;
}

/** 擦身提示：玩家中心這個距離內、最近點會比 pass 近的敵彈，多一圈紅環（同時最多 max 個）。 */
export const GRAZE = { distance: 3, pass: 1.1, radius: 0.28, max: 6 } as const;
/** 拋物線分成幾段。 */
const ARC_STEPS = 12;
/** 引信（落地 → 爆炸）開始時填到多少：落地後加速填完。 */
const LANDED_FILL = 0.7;

const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

/** 拋射物的填滿（發射 0 → 爆炸 1）：有引信時，落地後加速。 */
export function shellFill(s: Readonly<Pick<Shell, 'age' | 'flight' | 'fuse'>>): number {
  const total = Math.max(1e-3, s.flight + s.fuse);
  if (!(s.fuse > 0.05)) return Math.min(1, s.age / total);
  const k = (LANDED_FILL * s.flight) / total;
  if (s.age < s.flight) return k * (s.age / Math.max(1e-3, s.flight));
  return Math.min(1, k + (1 - k) * ((s.age - s.flight) / s.fuse));
}

export class EnemyThreats {
  private readonly a = v3();
  private readonly b = v3();
  private readonly base = v3();
  private readonly dir = v3();
  private readonly body = { radius: STANDING.radius, height: STANDING.height };
  private tg!: ThreatSystem;
  private src!: EnemyThreatSource;
  private grazes = 0;

  /** 一般敵人的預警與拋射物。 */
  draw(tg: ThreatSystem, src: EnemyThreatSource, alpha: number): void {
    this.tg = tg;
    this.src = src;
    const pl = src.player;
    // 蹲下與滑鏟時身體變矮，但判定的範圍以站著的為準（只會更大）。
    this.body.radius = pl?.radius ?? STANDING.radius;
    for (const e of src.enemies) {
      const r = e.attacks;
      const a = r.current;
      if (!e.alive || !a) continue;
      if (r.phase === 'windup' && a.telegraph) this.windup(e, a, alpha);
      else if (r.phase === 'firing') this.firing(e, a, alpha);
    }
    src.ordnance.pool.forEachActive(this.shell);
    this.grazes = 0;
    if (pl) src.bolts.pool.forEachActive(this.graze);
  }

  private muzzle(e: Enemy, a: AttackDef, alpha: number): Vec3Like {
    const lp = e.loco.previous;
    const p = e.loco.position;
    const base = this.base;
    base.x = lp.x + (p.x - lp.x) * alpha;
    base.y = lp.y + (p.y - lp.y) * alpha;
    base.z = lp.z + (p.z - lp.z) * alpha;
    return e.localToWorld(a.muzzle, this.a, e.yaw, base);
  }

  private windup(e: Enemy, a: AttackDef, alpha: number): void {
    const { tg } = this;
    const r = e.attacks;
    const t = a.telegraph!;
    const el = enemyElement(e.def.id);
    if (a.kind === 'slam') {
      tg.saw(enemyResponse(a), r.origin);
      this.circle(r.origin, a.radius, r.phaseTime, t.duration, el, enemyResponse(a) === 'jump' ? a.jumpClear : 0);
      return;
    }
    if (a.kind === 'leap') {
      // 填滿 = 落地（傷害在落地時結算）。
      tg.saw('leave', r.origin);
      this.circle(r.origin, a.radius, r.phaseTime, t.duration + a.leapTime, el, 0);
      return;
    }
    const m = this.muzzle(e, a, alpha);
    if (t.kind === 'laser') {
      tg.saw('sight', m);
      this.sight(m, r.aim, r.windupProgress, r.locked, t.duration - r.phaseTime);
      return;
    }
    if (a.kind === 'deploy') {
      // 砲台從腳下附近升起：不會傷人。
      const g = this.b;
      g.x = this.base.x;
      g.y = e.def.locomotion === 'flying' ? this.tg.floor(this.base, this.base.y - 3) : this.base.y;
      g.z = this.base.z;
      tg.summon(g, Math.max(1, a.deployDistance), r.phaseTime, t.duration);
      return;
    }
    if (a.kind === 'dive') this.dive(e, a, m, r.phaseTime, t.duration, 0);
    const c = tg.charge(m, r.windupProgress, a.kind === 'ward' ? 'shield' : 'threat', Math.max(0.8, a.projectileRadius * 3));
    if (a.kind !== 'ward' && a.kind !== 'dive') {
      c.offscreen = c.targeted = true;
      c.remaining = Math.max(0, t.duration - r.phaseTime);
    }
  }

  private firing(e: Enemy, a: AttackDef, alpha: number): void {
    const r = e.attacks;
    const warn = a.telegraph?.duration ?? 0;
    if (a.kind === 'leap') this.circle(r.origin, a.radius, warn + r.phaseTime, warn + a.leapTime, enemyElement(e.def.id), 0);
    else if (a.kind === 'dive') this.dive(e, a, r.origin, warn + r.phaseTime, warn, a.diveTime);
    else if (a.kind === 'projectile') {
      // 槍口的三角焰：每發閃一下。
      const k = 1 - (r.phaseTime % Math.max(0.05, a.burstInterval)) / 0.06;
      if (k > 0) this.tg.charge(this.muzzle(e, a, alpha), 0.55, 'threat', 0.7 + 0.5 * k);
    }
  }

  private circle(at: Readonly<Vec3Like>, radius: number, elapsed: number, warn: number, el: CombatRole, jump: number): void {
    const t = this.tg.add(elapsed, warn);
    const d = t.draw;
    d.x = at.x;
    d.y = at.y;
    d.z = at.z;
    d.a = radius;
    d.element = el;
    d.glyph = jump > 0 ? 'none' : 'leave';
    t.wall = jump;
    t.offscreen = true;
  }

  /** 俯衝：from = 出手的位置（預警時是目前的位置）。 */
  private dive(e: Enemy, a: AttackDef, from: Readonly<Vec3Like>, elapsed: number, warn: number, active: number): void {
    const aim = e.attacks.aim;
    const d = Math.hypot(aim.x - from.x, aim.y - from.y, aim.z - from.z);
    const speed = a.diveSpeed * e.scale.speed;
    const length = speed * Math.min(a.diveTime, (d + 4) / Math.max(1, a.diveSpeed));
    const t = this.tg.add(elapsed, warn, active);
    this.tg.saw('lane', from);
    diveLane(t.draw, from, aim, length, this.tg.floor(aim, aim.y - 0.9), a.radius, e.def.movement.radius, this.body);
    t.offscreen = t.targeted = true;
  }

  private sight(m: Readonly<Vec3Like>, aim: Readonly<Vec3Like>, progress: number, locked: boolean, left: number): void {
    const { tg } = this;
    const d = this.dir;
    d.x = aim.x - m.x;
    d.y = aim.y - m.y;
    d.z = aim.z - m.z;
    const l = Math.hypot(d.x, d.y, d.z) || 1;
    // 槍口 → 瞄準點，延伸到第一個世界表面。
    const range = tg.style.beamRange;
    const hit = this.src.physics?.raycast(m, d, range, QueryMask.world) ?? null;
    const k = (hit ? hit.distance : range) / l;
    const end = this.b;
    end.x = m.x + d.x * k;
    end.y = m.y + d.y * k;
    end.z = m.z + d.z * k;
    tg.laser(m, end, progress, locked);
    const c = tg.charge(m, progress, 'threat', 0.9);
    c.offscreen = c.targeted = true;
    c.remaining = Math.max(0, left);
    if (locked) tg.mark('cross', m, 0.5);
  }

  private readonly shell = (s: Shell): void => {
    const { tg } = this;
    const total = s.flight + s.fuse;
    const t = tg.add(s.age, total);
    const d = t.draw;
    tg.saw('leave', s.landing);
    d.x = s.landing.x;
    d.y = s.landing.y;
    d.z = s.landing.z;
    d.a = blastRadius(s.radius, this.body);
    d.element = enemyElement(s.weaponId.slice(0, s.weaponId.indexOf(':')));
    d.glyph = 'leave';
    d.fill = shellFill(s);
    t.offscreen = true;
    if (s.landed || !tg.detail) return;
    // 還沒飛的那一段弧線（淡）。
    const { ordnance } = this.src;
    let from = this.a;
    let to = this.b;
    ordnance.at(s, s.age, from);
    for (let i = 1; i <= ARC_STEPS; i++) {
      ordnance.at(s, s.age + ((s.flight - s.age) * i) / ARC_STEPS, to);
      tg.beam(from, to, 0.035, 'path').frame = 0.7;
      [from, to] = [to, from];
    }
  };

  private readonly graze = (b: HostileBolt): void => {
    if (this.grazes >= GRAZE.max) return;
    const c = this.src.player!.center;
    const x = c.x - b.position.x;
    const y = c.y - b.position.y;
    const z = c.z - b.position.z;
    const v = b.velocity;
    const vv = v.x * v.x + v.y * v.y + v.z * v.z;
    const dot = x * v.x + y * v.y + z * v.z;
    const d2 = x * x + y * y + z * z;
    if (dot <= 0 || vv < 1e-6 || d2 > GRAZE.distance * GRAZE.distance) return;
    if (d2 - (dot * dot) / vv > GRAZE.pass * GRAZE.pass) return;
    this.grazes++;
    this.tg.mark('graze', b.position, GRAZE.radius);
  };

  /** 精英的傳送：起點收攏、落點一個召喚圈（不會傷人）。 */
  blink(tg: ThreatSystem, e: Enemy): void {
    const el = e.elite!;
    const warn = Math.max(0.1, el.config.blink.warnTime);
    const elapsed = warn - Math.max(0, el.blinkTimer);
    tg.charge(e.getCenter(this.a), elapsed / warn, 'kinetic', 1.6 * e.sizeScale);
    tg.summon(el.blinkTarget, Math.max(0.9, e.def.movement.radius * 1.6), elapsed, warn);
  }

  /** 織網者的護盾：施放者 → 同伴的連線，箭頭往同伴走（護盾色；不會傷人）。 */
  ward(tg: ThreatSystem, e: Enemy): void {
    const r = e.attacks;
    const casting = r.phase === 'windup' && r.current?.kind === 'ward';
    if (!casting && !(e.wardFlash > 0)) return;
    const m = e.getCenter(this.a);
    for (const o of e.wardList) {
      if (!o.alive) continue;
      tg.saw('focus', m);
      const d = tg.beam(m, o.getCenter(this.b), casting ? 0.1 + 0.08 * r.windupProgress : 0.22, 'link');
      d.role = 'shield';
      d.fill = casting ? r.windupProgress : 1;
    }
  }
}
