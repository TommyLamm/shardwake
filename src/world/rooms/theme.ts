// 房間的主題介面（M7-09）：外殼與方柱「長什麼樣子」由主題決定，RoomKit 與共用房型的骨架只決定碰撞與動線。
// - 門、牆、牆頂、方柱在骨架建立的同時就地呼叫（預設主題 CLASSIC_THEME = M6-03 的石框、壁柱與腰線）；
//   late 主題改成骨架全部完成之後才一次呼叫（applyTheme）：這時才知道哪面牆前面有平台、跑牆面板與坡道，能依高度分格。
// - 主題只能加沒有碰撞的東西、換材質（表面種類與旗標相同）或把方塊設成不畫：碰撞、導航與任務雜湊不變。
import type { ConnectorDir, RoomConnector } from '@/world/rooms/RoomFormat';
import type { RoomKit } from '@/world/rooms/RoomKit';

/** 登記過的方柱：中心 (x, z)、邊長、柱身高；`${id}-cap` 是柱頭的碰撞盒。 */
export interface PierMark {
  id: string;
  x: number;
  z: number;
  w: number;
  h: number;
}

export interface RoomTheme<K extends RoomKit = RoomKit> {
  /** 骨架完成後才套用（見檔頭）。 */
  late?: boolean;
  /** late 主題的第一步：拿掉舊裝飾、換材質。 */
  prepare?(k: K, key: string): void;
  /** 門框：神殿層的大門洞包著晶格層的小門。 */
  door(k: K, c: RoomConnector): void;
  /** 牆面分段：壁龕、盲拱與浮雕。 */
  wall(k: K, dir: ConnectorDir): void;
  /** 這面牆頂端（H 以上）長什麼。 */
  crown(k: K, dir: ConnectorDir): void;
  /** 方柱的外衣（可跑牆的平面側要保留）。 */
  column(k: K, p: PierMark): void;
  /** 這間房的主角。 */
  hero(k: K, key: string): void;
  /** 地面鑲嵌、裂縫、碎石。 */
  ground(k: K, key: string): void;
  /** late 主題的最後一步：平台、坡道、掩體、植被、看板與路標。 */
  finish?(k: K, key: string): void;
}

const DIRS: readonly ConnectorDir[] = ['N', 'S', 'W', 'E'];

/** late 主題：骨架完成後呼叫一次。就地主題只補上主角與地面。 */
export function applyTheme<K extends RoomKit>(k: K, key: string): void {
  const th = k.theme as RoomTheme<K>;
  if (th.late) {
    th.prepare?.(k, key);
    for (const c of k.connectors) th.door(k, c);
    for (const d of DIRS) th.wall(k, d);
    for (const d of DIRS) th.crown(k, d);
    for (const p of k.piers) th.column(k, p);
  }
  th.hero(k, key);
  th.ground(k, key);
  if (th.late) th.finish?.(k, key);
}

/** M6-03 的外觀：石造門框、基座、壁柱、腰線與簷口下的石帶。四區共用；晴空市區在 M7-09 換成神殿，其他三區等各自的計畫。 */
export const CLASSIC_THEME: RoomTheme = {
  door(k, c) {
    // 石造門柱與門楣、黃銅內緣、門楣上的一盞暖色燈。都在門洞外側，無碰撞。
    const u = k.along(c.dir) === 'x' ? c.pos[0] : c.pos[2];
    const [u0, u1] = [u - c.width / 2, u + c.width / 2];
    const y0 = c.pos[1];
    const y1 = c.pos[1] + c.height;
    const J = 0.6;
    k.relief(c.dir, u0 - J, u0 - 0.06, y0, y1 + 0.1, 0.3, 'trimStone');
    k.relief(c.dir, u1 + 0.06, u1 + J, y0, y1 + 0.1, 0.3, 'trimStone');
    k.relief(c.dir, u0 - J - 0.2, u1 + J + 0.2, y1 + 0.1, y1 + 0.75, 0.4, 'trimStone');
    k.relief(c.dir, u0 - J - 0.35, u1 + J + 0.35, y1 + 0.75, y1 + 0.9, 0.5, 'trimDark');
    k.relief(c.dir, u0 - 0.06, u0, y0, y1, 0.12, 'trimBrass');
    k.relief(c.dir, u1, u1 + 0.06, y0, y1, 0.12, 'trimBrass');
    k.relief(c.dir, u0 - 0.06, u1 + 0.06, y1, y1 + 0.06, 0.12, 'trimBrass');
    k.relief(c.dir, u - 1.1, u + 1.1, y1 + 0.36, y1 + 0.46, 0.44, 'lampWarm');
  },
  crown(k, dir) {
    const h = k.corniceHeight;
    const [lo, hi] = k.wallSpan(dir);
    if (h > 0) k.relief(dir, lo, hi, k.H - h - 0.35, k.H - h, 0.2, 'trimStone');
  },
  wall(k, dir) {
    // 石材基座、每 6–10 m 一道壁柱、每 5 m 一道腰線；門洞兩側各留一段。
    const [lo, hi] = k.wallSpan(dir);
    const inside = k.along(dir) === 'x' ? [lo + k.t, hi - k.t] : [lo, hi];
    const opens = k.openings(dir);
    const top = k.H - Math.max(k.corniceHeight, 0.2) - 0.35;
    const G = 1.3;
    const segment = (a0: number, a1: number, y0: number, y1: number): void => {
      if (a1 - a0 < 1.2 || y1 - y0 < 1) return;
      if (y0 < 0.01) k.relief(dir, a0, a1, 0, 0.75, 0.13, 'trimStone');
      for (let y = 5; y < y1 - 1; y += 5) if (y > y0 + 0.2) k.relief(dir, a0, a1, y, y + 0.4, 0.13, 'trimStone');
    };
    let cur = inside[0]!;
    for (const { c, u } of opens) {
      const g0 = u - c.width / 2 - G;
      const g1 = u + c.width / 2 + G;
      segment(cur, g0, 0, top);
      segment(g0, g1, c.pos[1] + c.height + 1.2, top);
      if (c.pos[1] > 2) segment(g0, g1, 0, c.pos[1] - 0.8);
      cur = g1;
    }
    segment(cur, inside[1]!, 0, top);
    const n = Math.max(2, Math.round((inside[1]! - inside[0]!) / 8));
    for (let i = 0; i <= n; i++) {
      const u = inside[0]! + 0.55 + ((inside[1]! - inside[0]! - 1.1) * i) / n;
      const door = opens.find(({ c, u: du }) => Math.abs(u - du) < c.width / 2 + G + 0.5);
      if (!door) k.relief(dir, u - 0.5, u + 0.5, 0, top, 0.2, 'trimStone');
      else k.relief(dir, u - 0.5, u + 0.5, door.c.pos[1] + door.c.height + 1.2, top, 0.2, 'trimStone');
    }
  },
  column(k, { x, z, w, h }) {
    k.deco(null, 'trimStone', [x - w / 2 - 0.12, 0, z - w / 2 - 0.12], [x + w / 2 + 0.12, 0.6, z + w / 2 + 0.12]);
    k.deco(null, 'trimBrass', [x - w / 2 - 0.04, h - 0.5, z - w / 2 - 0.04], [x + w / 2 + 0.04, h - 0.3, z + w / 2 + 0.04]);
  },
  hero() {},
  ground() {},
};
