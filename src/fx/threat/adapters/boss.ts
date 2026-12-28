// Boss 的預警（M7-19）：場地型攻擊的外形由 boss/visuals/LightConstruct 用同一套語法、直接讀判定值畫（牆、波、扇區、澆道、根列、花區）；
// 這裡把它們的倒數交給預警系統：看不到的來源在畫面邊緣提示，轉動的光牆多一條「0.4 秒後的位置」。只讀，不參與判定。
import type { BossArenaGeometry, BossSystem } from '@/boss/BossSystem';
import { drawEdges, pitEdges, type HazardEdge } from '@/fx/threat/adapters/hazards';
import { INDICATOR, type ThreatSystem } from '@/fx/threat/ThreatSystem';
import type { Vec3Like } from '@/physics/Physics';

/** 光牆：地面上淡淡的線畫在幾秒後的位置。 */
export const WALL_AHEAD = 0.4;
/** 墜落區：離坑緣這麼近（m）才疊上亮的邊線（平常是地上的斷續刻線）。 */
const PIT_NEAR = 4;
/** 判定 = 膠囊碰到。 */
const PAD = 0.35;

const TAU = Math.PI * 2;
const v3 = (): Vec3Like => ({ x: 0, y: 0, z: 0 });

/** 競技場主地板的四邊（外面是坑）；入口的橋留空。沒有坑的場地（展示台）回傳空的。 */
export function arenaPit(g: Readonly<BossArenaGeometry>): HazardEdge[] {
  const [x0, z0] = g.floorMin;
  const [x1, z1] = g.floorMax;
  if (g.wallMin[0] > x0 - 1 || g.wallMin[1] > z0 - 1) return [];
  const [bx, , bz] = g.barrier.pos;
  const [sx, , sz] = g.barrier.size;
  // 橋：從入口的屏障一直到主地板。
  const ax0 = Math.min(bx - sx / 2, x1);
  const ax1 = Math.max(bx + sx / 2, x0);
  const az0 = Math.min(bz - sz / 2, z1);
  const az1 = Math.max(bz + sz / 2, z0);
  return pitEdges({ pos: [(x0 + x1) / 2, g.floorY - 0.5, (z0 + z1) / 2], size: [x1 - x0, 1, z1 - z0] }, { pos: [(ax0 + ax1) / 2, g.floorY, (az0 + az1) / 2], size: [ax1 - ax0, 1, az1 - az0] });
}

export class BossThreats {
  private arena: BossArenaGeometry | null = null;
  private pit: HazardEdge[] = [];

  /** 坑緣（和戰鬥狀態無關）。feet = 玩家的腳底。 */
  edges(tg: ThreatSystem, g: BossArenaGeometry, feet: Readonly<Vec3Like>): void {
    if (g !== this.arena) {
      this.arena = g;
      this.pit = arenaPit(g);
    }
    drawEdges(tg, this.pit, feet, 0, PIT_NEAR);
  }

  private readonly a = v3();
  private readonly b = v3();

  draw(tg: ThreatSystem, s: BossSystem): void {
    const p = s.aim;
    this.walls(tg, s, p);
    const w = s.rings;
    if (w.stage === 'active') {
      const d = Math.hypot(p.x - w.origin.x, p.z - w.origin.z);
      for (const r of w.rings) if (!r.done && !r.hit && r.radius >= 0 && r.radius < d) tg.watch(w.origin.x, w.origin.y + 1, w.origin.z, 1, (d - r.radius) / Math.max(1, w.speed), true);
    }
    for (const q of s.icefall.drops) if (!q.landed) tg.watch(q.pos.x, q.pos.y, q.pos.z, s.icefall.attack!.radius + PAD, q.left, false);
    const h = s.hammer;
    if (h.attack && h.stage === 'active' && h.set >= 0 && h.setTime < h.attack.fallTime) tg.watch(h.pos.x, h.pos.y, h.pos.z, h.attack.radius + PAD, h.attack.fallTime - h.setTime, false);
    const f = s.burst;
    if (f.attack && f.stage === 'warn' && f.exposed) tg.watch(f.origin.x, f.origin.y, f.origin.z, 1, f.attack.warn - f.time, true);
    const m = s.sprout.bloom;
    if (m.attack) for (const q of m.blooms) if (!q.burst && Math.hypot(q.pos.x - p.x, q.pos.z - p.z) < m.attack.radius + PAD) tg.watch(q.pos.x, q.pos.y, q.pos.z, m.attack.radius + PAD, q.left, false);
    for (const q of s.missiles.missiles) {
      if (!q.alive || q.overshot) continue;
      const d = Math.hypot(p.x - q.position.x, p.y - q.position.y, p.z - q.position.z);
      tg.watch(q.position.x, q.position.y, q.position.z, q.radius, d / Math.max(1, q.speed), true);
    }
  }

  /** 旋轉的光牆：前進方向的地面畫一條 0.4 秒後的位置；從看不到的那一側掃過來時提示。 */
  private walls(tg: ThreatSystem, s: BossSystem, p: Readonly<Vec3Like>): void {
    const f = s.lasers;
    if (f.stage !== 'active' && f.stage !== 'warn') return;
    const o = f.origin;
    const r = Math.hypot(p.x - o.x, p.z - o.z);
    const phi = Math.atan2(p.z - o.z, p.x - o.x);
    const dir = Math.sign(f.omega) || 1;
    const speed = Math.max(0.05, Math.abs(f.omega));
    for (let i = 0; i < f.walls; i++) {
      const w = f.wallAngle(i);
      const len = f.lengths[i] ?? f.outerRadius;
      const at = w + f.omega * WALL_AHEAD;
      const c = Math.cos(at);
      const n = Math.sin(at);
      this.a.x = o.x + c * f.innerRadius;
      this.b.x = o.x + c * len;
      this.a.y = this.b.y = o.y + 0.06;
      this.a.z = o.z + n * f.innerRadius;
      this.b.z = o.z + n * len;
      const d = tg.beam(this.a, this.b, 0.1, 'path');
      d.fill = f.warnProgress;
      d.frame = f.stage === 'active' ? 1 : f.warnProgress;
      if (r < f.innerRadius || r > len + PAD) continue;
      // 沿著轉動的方向還差多少角度掃到玩家。
      const gap = ((((phi - w) * dir) % TAU) + TAU) % TAU;
      const left = gap / speed + (f.stage === 'warn' ? f.warnTime - f.time : 0);
      if (left < INDICATOR.lead) tg.watch(o.x + Math.cos(w) * r, o.y + 0.5, o.z + Math.sin(w) * r, 0.5, left, true);
    }
  }
}
