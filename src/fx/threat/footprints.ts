// 判定 → 地面上的範圍（M7-19）：玩家的「腳底」站在畫出來的形狀裡 = 會被打到。
// 每個函式都直接從判定用的數值（半徑、長度、玩家的膠囊）算，沒有另外存的範圍；checkThreatCoverage() 逐點和判定比對。
// 純函式，不匯入遊戲模組（只有型別），機關系統與轉接共用。
import type { PressConfig } from '@/hazards/ForgeHazards';
import type { PressMarker } from '@/hazards/forgeMarkers';
import type { VentMarker } from '@/hazards/roomHazards';
import type { ShapeDraw } from '@/fx/threat/ThreatShapes';
import type { Vec3Like } from '@/physics/Physics';

export interface Body {
  readonly radius: number;
  readonly height: number;
}
/** 沒有玩家資料時用的身材（PlayerController 的預設：半徑 0.35 m、身高 1.8 m）。 */
export const STANDING: Body = { radius: 0.35, height: 1.8 };

/** 拋射物爆炸（Ordnance.detonate：爆點沿法線抬高 0.3 m，到玩家中心的 3D 距離 ≤ 半徑 + 玩家半徑的一半）→ 站在同一個平面上的水平半徑。 */
export function blastRadius(radius: number, body: Body = STANDING): number {
  const reach = radius + body.radius * 0.5;
  const dy = body.height * 0.5 - 0.3;
  return Math.sqrt(Math.max(0.01, reach * reach - dy * dy));
}

/** 俯衝（球形的身體沿直線掃過，碰到玩家的膠囊就中）→ 地面上的長條。from = 起點、aim = 瞄準點、length = 最遠飛多遠、floorY = 玩家站的高度、clearance = 離地多近會停。 */
export function diveLane(d: ShapeDraw, from: Readonly<Vec3Like>, aim: Readonly<Vec3Like>, length: number, floorY: number, radius: number, clearance: number, body: Body = STANDING): void {
  const dx = aim.x - from.x;
  const dy = aim.y - from.y;
  const dz = aim.z - from.z;
  const flat = Math.hypot(dx, dz);
  const dist = Math.max(1e-3, Math.hypot(flat, dy));
  const reach = radius + body.radius;
  const cos = Math.max(0.05, flat / dist);
  const drop = -dy / dist;
  // 高過頭頂的那一段打不到人：從高度降到膠囊頂端的地方開始，前面是逐漸變寬的橢圓。
  const top = floorY + body.height - body.radius;
  const over = Math.max(0, from.y - top);
  let end = length;
  if (drop > 1e-3) end = Math.min(end, Math.max(0.1, (from.y - floorY - clearance) / drop));
  const begin = drop > 1e-3 ? Math.min(end, over / drop) : 0;
  const u0 = begin * cos;
  const u1 = end * cos;
  d.form = 'lane';
  d.fillMode = 'along';
  d.glyph = 'lane';
  d.a = over > 0 && drop <= 1e-3 ? 0.01 : reach;
  d.b = Math.max(0.05, (u1 - u0) / 2);
  d.c = over > 0 && drop > 1e-3 ? Math.min(reach / drop, u0 + reach) : reach;
  d.d = reach;
  d.yaw = Math.atan2(dx, dz);
  const mid = (u0 + u1) / 2;
  d.x = from.x + (dx / Math.max(1e-3, flat)) * mid;
  d.y = floorY;
  d.z = from.z + (dz / Math.max(1e-3, flat)) * mid;
}

/** 往上的噴口（膠囊形的噴流碰到玩家的膠囊）→ 圓的半徑。 */
export function jetRadius(v: Readonly<VentMarker>, body: Body = STANDING): number {
  return v.radius + body.radius;
}

/** 水平的噴口 → 地面上的長條（兩端是圓的）；離地太高、打不到站著的人時半寬為 0。 */
export function jetLane(d: ShapeDraw, v: Readonly<VentMarker>, floorY: number, body: Body = STANDING): void {
  const lo = floorY + body.radius;
  const hi = floorY + Math.max(body.radius, body.height - body.radius);
  const gap = Math.max(0, v.pos[1] - hi, lo - v.pos[1]);
  const reach = v.radius + body.radius;
  const w = Math.sqrt(Math.max(0, reach * reach - gap * gap));
  d.form = 'lane';
  d.fillMode = 'along';
  d.glyph = 'lane';
  d.a = w;
  d.b = v.length / 2;
  d.c = d.d = w;
  d.yaw = Math.atan2(v.dir[0], v.dir[2]);
  d.x = v.pos[0] + v.dir[0] * v.length * 0.5;
  d.y = floorY;
  d.z = v.pos[2] + v.dir[2] * v.length * 0.5;
}

/** 液壓機（玩家的膠囊外框在壓板下，見 ForgeHazards.under）→ 方框；填滿由邊緣往內。 */
export function pressBox(d: ShapeDraw, m: Readonly<PressMarker>, body: Body = STANDING): void {
  const pad = body.radius + 0.03;
  d.form = 'lane';
  d.fillMode = 'inward';
  d.a = m.size[0] / 2 + pad;
  d.b = m.size[2] / 2 + pad;
  d.c = d.d = 0;
  d.x = m.pos[0];
  d.y = m.pos[1];
  d.z = m.pos[2];
}

/** 液壓機：壓下開始後幾秒碰到站著的玩家的頭（壓板離地 = 行程 × (1 − 進度²)）。 */
export function pressImpact(m: Readonly<PressMarker>, cfg: Readonly<PressConfig>, floorGap: number, body: Body = STANDING): number {
  const lift = (body.height + cfg.headGap - floorGap) / Math.max(0.01, m.size[1] - floorGap);
  return cfg.slam * Math.sqrt(Math.min(1, Math.max(0, 1 - lift)));
}
