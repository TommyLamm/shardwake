// 任務地圖的除錯俯瞰圖（M4-04）：房間（依角色上色）、房間編號與模組名稱、入口到 Boss 大門的路徑、支線、封牆的連接點、
// Boss 競技場的預留空間、隱藏區與寶箱、玩家位置。只在調參面板開著且「俯瞰圖」打開時顯示（不影響正式遊玩）。
// missionMapShapes 是純函式（可測試）；MissionMap 把它畫在一個 2D canvas 上（-Z 為北 = 上）。
import { drawIcon } from '@/ui/icons';
import type { Mission } from '@/missions/generator';
import { connectorWorld, dirVector } from '@/world/rooms/RoomFormat';
import { biomeLibrary } from '@/missions/generator/library';
import { roomParams } from '@/world/rooms/biomeRooms';

export interface MapRoom {
  index: number;
  rect: [number, number, number, number];
  role: string;
  kind: string;
  label: string;
  y: number;
}

export interface MissionMapShapes {
  bounds: [number, number, number, number];
  rooms: MapRoom[];
  /** 入口 → Boss 大門的路徑（xz）。 */
  path: [number, number][];
  /** 支線（xz 折線）。 */
  branches: [number, number][][];
  /** 封牆的連接點（xz 與朝外方向）。 */
  sealed: { x: number; z: number; dx: number; dz: number }[];
  bossDoor: [number, number];
  reserve: [number, number, number, number];
  hidden: [number, number][];
  chests: { x: number; z: number; secret: boolean }[];
  encounters: number[];
}

export const MAP_COLORS: Record<string, string> = {
  entry: '#50e090',
  transit: '#9aa6b4',
  combat: '#ff6a4d',
  antechamber: '#b05cff',
  loot: '#ffd040',
  elite: '#ff4df0',
  path: '#39e6ff',
  branch: '#ffd040',
  sealed: '#ff9a3d',
  reserve: '#b05cff',
  player: '#ffffff',
};

function center(r: { bounds: { min: readonly number[]; max: readonly number[] } }): [number, number] {
  return [(r.bounds.min[0]! + r.bounds.max[0]!) / 2, (r.bounds.min[2]! + r.bounds.max[2]!) / 2];
}

export function missionMapShapes(m: Mission): MissionMapShapes {
  const L = m.layout;
  const lib = biomeLibrary(m.biome, m.config);
  const name = (id: string): string => roomParams(id)?.name ?? id;
  const rooms: MapRoom[] = L.rooms.map((r) => ({
    index: r.index,
    rect: [r.bounds.min[0], r.bounds.min[2], r.bounds.max[0], r.bounds.max[2]],
    role: r.role === 'branch' ? (r.branch ?? 'loot') : r.role,
    kind: r.kind,
    label: `${r.index} ${name(r.moduleId)}`,
    y: r.transform.pos[1],
  }));
  const connAt = (a: number, b: number): [number, number] | null => {
    const c = L.connections.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    return c ? [c.pos[0], c.pos[2]] : null;
  };
  const chain = (list: readonly number[], from: number | null): [number, number][] => {
    const pts: [number, number][] = [];
    let prev = from;
    if (prev !== null) pts.push(center(L.rooms[prev]!));
    for (const i of list) {
      if (prev !== null) {
        const c = connAt(prev, i);
        if (c) pts.push(c);
      }
      pts.push(center(L.rooms[i]!));
      prev = i;
    }
    return pts;
  };
  const path = chain(m.route.length > 0 ? m.route : L.mainPath, null);
  path.push([L.bossDoor.world.pos[0], L.bossDoor.world.pos[2]]);
  const branches = L.branches.map((b) => chain(b.rooms, L.rooms[b.rooms[0]!]!.parent));
  const sealed = L.sealed.map((s) => {
    const r = L.rooms[s.room]!;
    const c = lib.byId.get(r.moduleId)?.module.connectors.find((x) => x.id === s.connector);
    if (!c) return { x: 0, z: 0, dx: 0, dz: 0 };
    const w = connectorWorld(c, r.transform);
    const [dx, dz] = dirVector(w.dir);
    return { x: w.pos[0], z: w.pos[2], dx, dz };
  });
  const b = L.bounds;
  return {
    bounds: [b.min[0], b.min[2], b.max[0], b.max[2]],
    rooms,
    path,
    branches,
    sealed,
    bossDoor: [L.bossDoor.world.pos[0], L.bossDoor.world.pos[2]],
    reserve: [L.bossReserve.min[0], L.bossReserve.min[2], L.bossReserve.max[0], L.bossReserve.max[2]],
    hidden: m.content.hidden.map((h) => [h.pos[0], h.pos[2]]),
    chests: m.content.chests.map((c) => ({ x: c.pos[0], z: c.pos[2], secret: c.tier === 'secret' })),
    encounters: m.content.encounters.map((e) => e.room),
  };
}

/** 畫在 canvas 上的俯瞰圖。 */
export class MissionMap {
  readonly canvas: HTMLCanvasElement;
  private shapes: MissionMapShapes | null = null;
  private mission: Mission | null = null;
  private lastDraw = -1;

  constructor(container: HTMLElement, readonly size = 420) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'sw-mission-map';
    this.canvas.width = size;
    this.canvas.height = size;
    Object.assign(this.canvas.style, {
      position: 'absolute',
      left: '12px',
      top: '96px',
      width: `${size}px`,
      height: `${size}px`,
      zIndex: '40',
      pointerEvents: 'none',
      background: 'rgba(10, 16, 24, 0.82)',
      border: '1px solid rgba(57, 230, 255, 0.6)',
      borderRadius: '4px',
    });
    this.show(false);
    container.append(this.canvas);
  }

  get visible(): boolean {
    return !this.canvas.hidden;
  }

  /** 全域樣式把 canvas 設成 display: block，hidden 屬性蓋不過，所以同時設定 style.display。 */
  private show(on: boolean): void {
    this.canvas.hidden = !on;
    this.canvas.style.display = on ? 'block' : 'none';
  }

  set(mission: Mission | null): void {
    if (mission === this.mission) return;
    this.mission = mission;
    this.shapes = mission ? missionMapShapes(mission) : null;
    this.lastDraw = -1;
  }

  /** 顯示並重畫（time 秒；10 Hz 更新玩家位置）。 */
  update(show: boolean, time: number, player: { x: number; z: number; yaw: number } | null, currentRoom: number | null): void {
    const on = show && this.shapes !== null;
    if (this.canvas.hidden === on) this.show(on);
    if (!on || (this.lastDraw >= 0 && time - this.lastDraw < 0.1)) return;
    this.lastDraw = time;
    this.draw(player, currentRoom);
  }

  private draw(player: { x: number; z: number; yaw: number } | null, currentRoom: number | null): void {
    const s = this.shapes!;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const W = this.size;
    const pad = 18;
    const [x0, z0, x1, z1] = s.bounds;
    const k = Math.min((W - pad * 2) / Math.max(1, x1 - x0), (W - pad * 2 - 16) / Math.max(1, z1 - z0));
    const ox = pad + ((W - pad * 2) - (x1 - x0) * k) / 2;
    const oz = pad + 16 + ((W - pad * 2 - 16) - (z1 - z0) * k) / 2;
    const X = (x: number): number => ox + (x - x0) * k;
    const Z = (z: number): number => oz + (z - z0) * k;
    ctx.clearRect(0, 0, W, W);
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = '#e8f2ff';
    ctx.fillText(`${this.mission!.seedText}・${s.rooms.length} 間・戰鬥區 ${this.mission!.layout.combatZones}・約 ${this.mission!.layout.minutes.toFixed(1)} 分`, 8, 14);
    // 預留空間。
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = MAP_COLORS.reserve!;
    ctx.strokeRect(X(s.reserve[0]), Z(s.reserve[1]), (s.reserve[2] - s.reserve[0]) * k, (s.reserve[3] - s.reserve[1]) * k);
    ctx.setLineDash([]);
    // 房間。
    for (const r of s.rooms) {
      const c = MAP_COLORS[r.role] ?? '#9aa6b4';
      ctx.fillStyle = `${c}${r.index === currentRoom ? '66' : '2a'}`;
      ctx.strokeStyle = c;
      ctx.lineWidth = r.index === currentRoom ? 2 : 1;
      const w = (r.rect[2] - r.rect[0]) * k;
      const h = (r.rect[3] - r.rect[1]) * k;
      ctx.fillRect(X(r.rect[0]), Z(r.rect[1]), w, h);
      ctx.strokeRect(X(r.rect[0]), Z(r.rect[1]), w, h);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(r.index), X(r.rect[0]) + 3, Z(r.rect[1]) + 12);
      if (w > 60) {
        ctx.fillStyle = '#c8d4e0';
        ctx.fillText(r.label.split(' ')[1] ?? '', X(r.rect[0]) + 3, Z(r.rect[1]) + 24);
      }
      if (r.y !== 0) {
        ctx.fillStyle = '#9fb3c8';
        ctx.fillText(`y${r.y > 0 ? '+' : ''}${r.y}`, X(r.rect[0]) + 3, Z(r.rect[3]) - 4);
      }
      if (s.encounters.includes(r.index)) {
        ctx.strokeStyle = '#ff6a4d';
        drawIcon(ctx, 'obj.objective', X(r.rect[2]) - 17, Z(r.rect[1]) + 3, 14);
      }
    }
    ctx.lineWidth = 2;
    const poly = (pts: readonly [number, number][], color: string, dash: number[]): void => {
      if (pts.length < 2) return;
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(X(pts[0]![0]), Z(pts[0]![1]));
      for (const p of pts.slice(1)) ctx.lineTo(X(p[0]), Z(p[1]));
      ctx.stroke();
      ctx.setLineDash([]);
    };
    for (const b of s.branches) poly(b, MAP_COLORS.branch!, [5, 4]);
    poly(s.path, MAP_COLORS.path!, []);
    // 封牆。
    ctx.strokeStyle = MAP_COLORS.sealed!;
    ctx.lineWidth = 3;
    for (const c of s.sealed) {
      ctx.beginPath();
      ctx.moveTo(X(c.x - c.dz * 3), Z(c.z + c.dx * 3));
      ctx.lineTo(X(c.x + c.dz * 3), Z(c.z - c.dx * 3));
      ctx.stroke();
    }
    // Boss 大門、寶箱、隱藏區。
    ctx.fillStyle = MAP_COLORS.antechamber!;
    ctx.beginPath();
    ctx.arc(X(s.bossDoor[0]), Z(s.bossDoor[1]), 5, 0, Math.PI * 2);
    ctx.fill();
    for (const c of s.chests) {
      ctx.fillStyle = c.secret ? MAP_COLORS.elite! : MAP_COLORS.loot!;
      ctx.fillRect(X(c.x) - 2.5, Z(c.z) - 2.5, 5, 5);
    }
    ctx.strokeStyle = MAP_COLORS.elite!;
    ctx.lineWidth = 1.5;
    for (const h of s.hidden) {
      ctx.beginPath();
      ctx.arc(X(h[0]), Z(h[1]), 6, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (player) {
      const px = X(player.x);
      const pz = Z(player.z);
      ctx.fillStyle = MAP_COLORS.player!;
      ctx.beginPath();
      ctx.arc(px, pz, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = MAP_COLORS.player!;
      ctx.beginPath();
      ctx.moveTo(px, pz);
      ctx.lineTo(px - Math.sin(player.yaw) * 12, pz - Math.cos(player.yaw) * 12);
      ctx.stroke();
    }
  }

  dispose(): void {
    this.canvas.remove();
  }
}
