// 遠景構圖（M7-08）：規格 → 每一件東西放哪裡。純函式、固定種子可重現；不產生網格（vistaMesh.ts 才建）。
//
// 三個層次：主角（守序者巨像，一尊）、配角（兩到三件，站在主角兩側）、群眾（往主角越來越高的天際線）。
// 淨空規則（每一件放下去之前都檢查，tests/vista.test.ts 以實際網格再驗一次）：
//   1. 佔地在關卡範圍外 MARGIN 公尺以上，也不和軌道、其他東西重疊。
//   2. 主角前方 60 度扇形（頂點在主角、朝向關卡）與主角背後：頂端不高過膝蓋；從觀看點看去也不高過膝蓋。
//   3. 天際線由遠側的低樓往主角兩側升高，單件的高度有亂數，不等高也不等距。
// 給場景計畫用：composeVista(spec, quality) 直接得到整組；要多放一件就用 place()，它會套用同樣的規則。
import { Rng, hashSeed } from '@/core/Rng';
import type { Vec3Tuple } from '@/world/LevelData';
import { RB_RING } from '@/world/ruins/colossus';
import type { PieceParams, VistaDetail, VistaPieceId } from '@/world/vista/pieces';
import { VISTA_CONFIG, bearingOff, dirOf, farthest, inFront, levelDistance, vistaMain, type VistaMain, type VistaSpec } from '@/world/vista/spec';

export type VistaGroup = 'main' | 'support' | 'crowd' | 'shell' | 'rail' | 'ship';

/** 頂點著色器的動態：繞軸旋轉（世界座標的軸心與軸、弧度／秒）或擺動（公尺）。 */
export type VistaMotion = { spin: { pivot: Vec3Tuple; axis: Vec3Tuple; speed: number } } | { sway: number };

export interface VistaItem {
  id: string;
  piece: VistaPieceId | 'colossus' | 'colossus:ring';
  params: PieceParams;
  /** 底部中心、方位（度，正面 +z）、額外的傾斜（度，先傾斜再轉方位）、縮放。 */
  pos: Vec3Tuple;
  yaw: number;
  tilt?: readonly [pitch: number, roll: number];
  scale: number;
  seed: number;
  detail: VistaDetail;
  palette: 'main' | 'crowd' | 'shell';
  group: VistaGroup;
  /** 佔地半徑與頂端高度（世界座標）：淨空規則用。 */
  radius: number;
  top: number;
  motion?: VistaMotion;
}

/** 數量與細節：低、中只有輪廓，極致更多。 */
export interface VistaQuality {
  detail: VistaDetail;
  /** 群眾的倍率。 */
  crowd: number;
  /** 近處翻滾的碎晶（顆）。 */
  shards: number;
  /** 天空著色器的細節（0–3）。 */
  sky: number;
}

export const VISTA_QUALITY = {
  low: { detail: 0, crowd: 0.45, shards: 60, sky: 0 },
  medium: { detail: 0, crowd: 0.6, shards: 110, sky: 1 },
  high: { detail: 1, crowd: 1, shards: 220, sky: 2 },
  ultra: { detail: 1, crowd: 1.5, shards: 300, sky: 3 },
} satisfies Record<string, VistaQuality>;

/** 群眾的基本數量、離關卡的環帶、高度範圍（觀看點地面起算）與底部。 */
export const VISTA_CROWD = {
  count: 58,
  margin: 44,
  depth: 300,
  low: 26,
  high: 165,
  baseY: -150,
  /** 高、矮各幾種造型。 */
  variants: 5,
};

const MARGIN = 34;

/** 所有東西的底部：在雲海、地形以下。 */
const floorY = (spec: VistaSpec): number => Math.min(VISTA_CROWD.baseY, spec.focus[1] - 120);

interface Scene {
  spec: VistaSpec;
  main: VistaMain | null;
  q: VistaQuality;
  items: VistaItem[];
  center: [number, number];
}

/** 從觀看點看過去，(x, z) 的東西多高才不會高過主角某個高度 y（主角高度的視線）。 */
function sightCap(s: Scene, x: number, z: number, y: number): number {
  const { main, spec } = s;
  if (!main) return y;
  const d = Math.hypot(x - spec.focus[0], z - spec.focus[2]);
  return spec.focus[1] + 1.7 + (y - spec.focus[1] - 1.7) * Math.min(1.15, d / main.distance);
}

const railGap = (s: Scene, x: number, z: number): number => {
  let g = Infinity;
  for (const l of s.spec.lines ?? []) {
    const alongX = Math.abs(l.a[0] - l.b[0]) > Math.abs(l.a[2] - l.b[2]);
    const [p, a, b, off] = alongX ? [x, l.a[0], l.b[0], z - l.a[2]] : [z, l.a[2], l.b[2], x - l.a[0]];
    const out = Math.max(Math.min(a, b) - p, 0, p - Math.max(a, b));
    g = Math.min(g, Math.hypot(out, off));
  }
  return g;
};

/** 這個位置能不能放（半徑 r、頂端 top）；回傳 null = 可以，否則是原因。 */
export function blocked(s: { spec: VistaSpec; main: VistaMain | null; items: readonly VistaItem[] }, x: number, z: number, r: number, top: number, gap = 8): string | null {
  const { spec, main } = s;
  if (levelDistance(spec, x, z) < r + MARGIN) return '關卡範圍';
  if (farthest(spec.area, x, z, r) > VISTA_CONFIG.reach) return '太遠';
  if (main) {
    if (Math.hypot(x - main.pos[0], z - main.pos[2]) < r + main.foot * 1.75) return '主角的佔地';
    if (top > main.kneeY && inFront(main, x, z, r)) return '主角前方';
  }
  if (railGap(s as Scene, x, z) < r + 5) return '軌道';
  for (const o of s.items) {
    if (o.group === 'ship' || o.group === 'rail' || o.group === 'main') continue;
    if (Math.hypot(o.pos[0] - x, o.pos[2] - z) < o.radius + r + gap) return o.id;
  }
  return null;
}

type Draft = Omit<VistaItem, 'pos' | 'seed' | 'scale'> & { y: number };

/**
 * 放一件配角：side = 主角的左（−1）右（+1），從主角旁邊 lateral 公尺（佔地之外）開始，擋到就往外、往後挪，還是放不下就縮小，直到規則都過。
 * forward > 0 = 往關卡這一側。放不下時回傳 null。
 */
export function place(s: Scene, d: Draft, side: number, lateral: number, forward: number): VistaItem | null {
  const { main, spec } = s;
  if (!main) return null;
  const [hx, hz] = dirOf(main.heading);
  const [rx, rz] = [-hz, hx];
  for (const scale of [1, 0.8, 0.64]) {
    const radius = d.radius * scale;
    const top = d.y + (d.top - d.y) * scale;
    for (let i = 0; i < 72; i++) {
      const out = main.foot * 1.75 + radius + lateral * scale + (i % 12) * 12;
      const back = forward - Math.floor(i / 12) * 34;
      const x = main.pos[0] + rx * side * out - hx * back;
      const z = main.pos[2] + rz * side * out - hz * back;
      if (blocked(s, x, z, radius, top) !== null) continue;
      const { y, ...rest } = d;
      // drop：腳要往下伸多長才到底部的雲或地面（構件自己的單位）。
      const params = { ...rest.params, drop: Math.max(0, (y - floorY(spec)) / scale) };
      const item: VistaItem = { seed: hashSeed(`${s.spec.seed}:${d.id}`), ...rest, params, scale, radius, top, pos: [x, y, z] };
      s.items.push(item);
      return item;
    }
  }
  return null;
}

const towardFocus = (s: Scene, x: number, z: number): number => (Math.atan2(s.spec.focus[0] - x, s.spec.focus[2] - z) * 180) / Math.PI;

// ── 主角 ────────────────────────────────────────────────

/** 主角座標（單位 = 身高比例 × 巨像自己的單位）→ 世界座標。 */
export function mainPoint(m: VistaMain, local: Vec3Tuple): Vec3Tuple {
  const a = (m.yaw * Math.PI) / 180;
  const [x, y, z] = local;
  return [m.pos[0] + x * Math.cos(a) + z * Math.sin(a), m.pos[1] + y, m.pos[2] - x * Math.sin(a) + z * Math.cos(a)];
}

/** colossus.ts 各姿態的全高（單位）：把姿態的座標換成公尺。 */
const POSE_TOTAL = { ringbearer: 1.352, sleeper: 0.835, smith: 0.985, grower: 1.3 } as const;
/** 台座頂面 ÷ 佔地：任務地圖從牆內仰望，台緣要窄，才不會擋住神像的身體。 */
const PEDESTAL_LOW = { ringbearer: 0.72, sleeper: 0.5, smith: 0.54, grower: 0.62 } as const;
const PEDESTAL_KIND = { ringbearer: 0, sleeper: 1, smith: 2, grower: 3 } as const;

function mainItems(s: Scene): void {
  const m = s.main!;
  const S = m.height / POSE_TOTAL[m.pose];
  const add = (id: string, piece: VistaItem['piece'], params: PieceParams, pos: Vec3Tuple, o: Partial<VistaItem> = {}): void => {
    s.items.push({ id: `main-${id}`, piece, params, pos, yaw: m.yaw, scale: 1, seed: 7, detail: 1, palette: 'main', group: 'main', radius: 0, top: 0, ...o });
  };
  add('body', 'colossus', { size: m.height }, m.pos, { radius: m.foot, top: m.pos[1] + m.height });
  if (m.pose === 'ringbearer') {
    const pivot = mainPoint(m, [RB_RING.c[0] * S, RB_RING.c[1] * S, RB_RING.c[2] * S]);
    // 十分鐘一圈：盯著看才發現它在動。
    add('ring', 'colossus:ring', { size: m.height }, m.pos, { motion: { spin: { pivot, axis: [Math.sin((m.yaw * Math.PI) / 180), 0, Math.cos((m.yaw * Math.PI) / 180)], speed: (Math.PI * 2) / 600 } } });
  }
  if (m.pose === 'sleeper') add('tomb', 'icetomb', { h: m.height }, m.pos);
  const baseY = floorY(s.spec);
  add('pedestal', 'pedestal', { r: m.foot * (s.spec.eye && !s.spec.gate ? PEDESTAL_LOW[m.pose] : 0.9), h: m.pos[1] - baseY, kind: PEDESTAL_KIND[m.pose] }, [m.pos[0], baseY, m.pos[2]], { detail: s.q.detail });
  // 比例參考：肩上的鷹架與腳邊的燈塔架（真實大小：一層 8 m）。
  const shoulder: Record<typeof m.pose, Vec3Tuple> = { ringbearer: [0.13, 0.755, -0.01], sleeper: [0.13, 0.545, -0.02], smith: [-0.16, 0.5, -0.05], grower: [0.12, 0.745, -0.02] };
  const at = shoulder[m.pose];
  // 燈塔架站在台座上：任務地圖的台緣比較窄。
  const feet = m.foot * (s.spec.eye && !s.spec.gate ? 0.46 : 0.62);
  add('scaffold', 'scaffold', { w: m.height * 0.05, h: m.height * 0.11 }, mainPoint(m, [at[0] * S, at[1] * S, at[2] * S]));
  for (const k of [-1, 1]) add(`lights${k}`, 'scaffold', { w: m.height * 0.045, h: m.height * 0.13 }, mainPoint(m, [k * feet, 0, feet * 0.88]));
  // 繞著飛的運輸船：長 24 m，三個高度，兩個方向。
  const ships = Math.min(10, Math.max(0, Math.round(VISTA_CONFIG.ships * (s.q.crowd < 0.5 ? 0.5 : 1))));
  const rng = new Rng(hashSeed(`${s.spec.seed}:ships`));
  for (let i = 0; i < ships; i++) {
    const a = (i / ships) * 360 + rng.range(-14, 14);
    // 軌道不伸進關卡上空：離關卡近的時候就飛小圈一點。
    const r = Math.min(m.height * rng.range(0.48, 0.72) + m.foot * 0.4, levelDistance(s.spec, m.pos[0], m.pos[2]) - 20 - rng.range(0, 10));
    const y = m.pos[1] + m.height * rng.range(0.32, 0.86);
    const [dx, dz] = dirOf(a);
    const cw = i % 3 === 0 ? -1 : 1;
    if (r < m.foot) continue;
    s.items.push({
      id: `ship-${i}`, piece: 'ship', params: { l: 24 }, pos: [m.pos[0] + dx * r, y, m.pos[2] + dz * r],
      yaw: cw > 0 ? -a - 90 + 180 : -a - 90, scale: 1, seed: 1, detail: s.q.detail, palette: 'crowd', group: 'ship', radius: r + 14, top: y + 10,
      motion: { spin: { pivot: [m.pos[0], y, m.pos[2]], axis: [0, 1, 0], speed: (-cw * rng.range(11, 17)) / r } },
    });
  }
}

// ── 配角 ────────────────────────────────────────────────

function supports(s: Scene): void {
  const m = s.main!;
  const k = m.height / 200;
  const flip = hashSeed(`${s.spec.seed}:side`) % 2 ? 1 : -1;
  const base = floorY(s.spec);
  const common = { detail: s.q.detail, palette: 'crowd', group: 'support' } as const;
  const face = (it: VistaItem | null, turn = 0): void => {
    if (it) it.yaw = towardFocus(s, it.pos[0], it.pos[2]) + turn;
  };
  switch (s.spec.biome) {
    case 'coolantCore': {
      face(place(s, { id: 'icefall', piece: 'icefall', params: { w: 78 * k, h: 170 * k }, y: m.pos[1] - 90 * k, yaw: 0, radius: 62 * k, top: m.pos[1] + 96 * k, ...common }, flip, 10, 20));
      face(place(s, { id: 'coffins', piece: 'coffins', params: { w: 170 * k, h: 120 * k, n: 6 }, y: m.pos[1] - 30 * k, yaw: 0, radius: 96 * k, top: m.pos[1] + 104 * k, ...common }, -flip, 6, 30));
      break;
    }
    case 'forgeWorks': {
      face(place(s, { id: 'lavafall-a', piece: 'lavafall', params: { w: 34 * k, h: 150 * k }, y: m.pos[1] - 70 * k, yaw: 0, radius: 62 * k, top: m.pos[1] + 124 * k, ...common }, flip, 4, 6));
      face(place(s, { id: 'lavafall-b', piece: 'lavafall', params: { w: 24 * k, h: 104 * k }, y: m.pos[1] - 60 * k, yaw: 0, radius: 44 * k, top: m.pos[1] + 76 * k, ...common }, flip, 60, -20));
      // 浮在半空的巨劍：劍尖朝下，稍微歪著。
      face(place(s, { id: 'sword', piece: 'sword', params: { h: 200 * k }, y: m.pos[1] + 14 * k, yaw: 0, tilt: [3, -flip * 9], radius: 34 * k, top: m.pos[1] + 214 * k, ...common }, -flip, 22, 24), 12);
      // 拴住神像的鎖鏈：從兩隻手腕拉到兩側的高爐。
      const S = m.height / POSE_TOTAL.smith;
      for (const [i, wrist] of ([[0.25, 0.655, 0], [-0.2, 0.27, 0.16]] as const).entries()) {
        const from = mainPoint(m, [wrist[0] * S, wrist[1] * S, wrist[2] * S]);
        const h = m.height * (i === 0 ? 0.95 : 0.7);
        const post = place(s, { id: `anchor-${i}`, piece: 'furnace', params: { r: 30 * k, h: m.pos[1] + h * 0.72 - base, stacks: 1 }, y: base, yaw: 0, radius: 48 * k, top: m.pos[1] + h * 0.8, ...common }, i === 0 ? -1 : 1, 2, -30 * k);
        if (!post) continue;
        const to: Vec3Tuple = [post.pos[0], post.pos[1] + (post.top - post.pos[1]) * 0.86, post.pos[2]];
        const span = Math.hypot(to[0] - from[0], to[2] - from[2]);
        s.items.push({ id: `chain-${i}`, piece: 'chain', params: { x: to[0] - from[0], y: to[1] - from[1], z: to[2] - from[2], sag: span * 0.13, link: 15 * k }, pos: from, yaw: 0, scale: 1, seed: i, detail: s.q.detail, palette: 'crowd', group: 'main', radius: 0, top: from[1], motion: { sway: 0.8 } });
      }
      break;
    }
    case 'domeGarden': {
      const d = place(s, { id: 'dome', piece: 'dome', params: { r: 88 * k, tilt: -12 }, y: m.pos[1] - 42 * k, yaw: 0, radius: 96 * k, top: m.pos[1] + 44 * k, ...common }, flip, 0, 24);
      face(d);
      if (d) {
        s.items.push({ id: 'dome-hill', piece: 'pedestal', params: { r: 66 * k * d.scale, h: d.pos[1] - base + 6, kind: 3 }, pos: [d.pos[0], base, d.pos[2]], yaw: 0, scale: 1, seed: 21, detail: s.q.detail, palette: 'crowd', group: 'main', radius: 0, top: d.pos[1] });
        s.items.push({ id: 'dome-tree', piece: 'forest', params: { r: 58 * k * d.scale }, pos: [d.pos[0], d.pos[1] + 62 * k * d.scale, d.pos[2]], yaw: 0, scale: 1, seed: 22, detail: s.q.detail, palette: 'crowd', group: 'main', radius: 0, top: d.pos[1] + 100 * k * d.scale });
        d.top = d.pos[1] + 100 * k * d.scale;
      }
      face(place(s, { id: 'rootbridge', piece: 'rootbridge', params: { span: 210 * k, h: 74 * k }, y: m.pos[1] - 34 * k, yaw: 0, radius: 116 * k, top: m.pos[1] + 62 * k, ...common }, -flip, 0, 30), -flip * 14);
      break;
    }
    default: {
      const st = place(s, { id: 'stairway', piece: 'stairway', params: { w: 40 * k, h: 150 * k, run: 170 * k, steps: 30 }, y: m.pos[1] - 40 * k, yaw: 0, radius: 100 * k, top: m.pos[1] + 112 * k, ...common }, flip, 0, 10);
      if (st) {
        // 側面朝觀看點，階梯往主角的方向升高；原點移到佔地中央。
        const yaw = towardFocus(s, st.pos[0], st.pos[2]) + flip * 78;
        const a = (yaw * Math.PI) / 180;
        st.yaw = yaw;
        st.pos = [st.pos[0] + Math.sin(a) * 85 * k * st.scale, st.pos[1], st.pos[2] + Math.cos(a) * 85 * k * st.scale];
      }
      // 倒向鄰棟的神殿尖塔：靠著的高樓在它傾倒的那一側。
      const host = place(s, { id: 'spire-host', piece: 'tower', params: { w: 40 * k, l: 36 * k, h: m.pos[1] + 96 * k - base, from: m.pos[1] - 70 * k - base, tear: 0.6 }, y: base, yaw: 0, radius: 98 * k, top: m.pos[1] + 96 * k, ...common }, -flip, 0, 0);
      face(host, flip * 8);
      if (host) {
        const a = (host.yaw * Math.PI) / 180;
        const kk = k * host.scale;
        const len = 170 * kk;
        // 靠著的高樓縮小之後變矮：尖塔的高度跟著它的頂端走。
        const y = host.top - 132 * kk;
        const lean = 36;
        const reach = Math.sin((lean * Math.PI) / 180) * len * 0.62 + 18 * kk;
        const dir = -flip;
        const [px, pz] = [host.pos[0] + Math.cos(a) * dir * reach, host.pos[2] - Math.sin(a) * dir * reach];
        const part = { yaw: host.yaw, scale: 1, detail: s.q.detail, palette: 'crowd', group: 'main', radius: 0 } as const;
        s.items.push({ ...part, id: 'spire', piece: 'spire', params: { r: 21 * kk, h: len }, pos: [px, y, pz], tilt: [0, dir * lean], seed: 31, top: host.top + 8 * kk });
        s.items.push({ ...part, id: 'spire-base', piece: 'pedestal', params: { r: 19 * kk, h: y + 10 * kk - base, kind: 0 }, pos: [px, base, pz], seed: 32, top: y + 10 * kk });
      }
      // 通往神像的列柱大道（在前方的扇形裡，高度壓在膝蓋以下）。
      const [hx, hz] = dirOf(m.heading);
      const h = 58 * k;
      const gap = m.foot * 1.5;
      // 兩排柱子的每一根都要離房間夠遠：太擠就縮短，短到不像一條路時不放。
      const clear = (length: number): boolean => {
        for (const side of [-0.5, 0.5]) for (let t = 0; t <= 1; t += 0.25) {
          const out = m.foot * 1.3 + length * t;
          if (levelDistance(s.spec, m.pos[0] - hx * out - hz * gap * side, m.pos[2] - hz * out + hx * gap * side) < MARGIN * 0.6) return false;
        }
        return true;
      };
      let L = 200 * k;
      while (L >= 50 && !clear(L)) L -= 10;
      if (L < 50) break;
      const c = m.foot * 1.3 + L / 2;
      // 從牆內仰望時，近的柱子看起來比較高：壓到視線的膝蓋以下。
      const cap = s.spec.eye && !s.spec.gate ? sightCap(s, m.pos[0] - hx * (c + L / 2), m.pos[2] - hz * (c + L / 2), m.kneeY) : m.kneeY;
      const avenueY = Math.min(m.pos[1] - 10 * k, cap - h * 1.2);
      s.items.push({ id: 'avenue', piece: 'colonnade', params: { len: L, gap, h, n: 5, drop: avenueY - base }, pos: [m.pos[0] - hx * c, avenueY, m.pos[2] - hz * c], yaw: m.yaw, scale: 1, seed: 41, detail: s.q.detail, palette: 'crowd', group: 'main', radius: 0, top: m.kneeY });
    }
  }
}

// ── 晶格外殼 ────────────────────────────────────────────

function shells(s: Scene): void {
  const n = Math.max(0, Math.round(VISTA_CONFIG.shells * (s.q.crowd < 0.5 ? 0.75 : 1)));
  const rng = new Rng(hashSeed(`${s.spec.seed}:shell`));
  const [cx, cz] = s.center;
  const heading = s.main?.heading ?? s.spec.heading;
  // 方位（相對主角）：兩片在兩側當畫框，其餘在背後；大小與傾斜各自不同。
  const spots = [74, -96, 148, -158, 118, -124];
  for (let i = 0; i < Math.min(n, spots.length); i++) {
    // 兩種殘片，靠大小、左右、傾斜變化。
    const shape = i % 2 ? { radius: 178, h: 240, arc: 72, cell: 17, tear: 0.62 } : { radius: 166, h: 260, arc: 84, cell: 17, tear: 0.45 };
    const scale = rng.range(0.86, 1.14);
    const h = shape.h * scale;
    const half = shape.radius * scale * Math.sin((shape.arc * Math.PI) / 360) + 8;
    for (let k = 0; k < 24; k++) {
      const az = heading + spots[i]! + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 6;
      const [dx, dz] = dirOf(az);
      // 沿著方位往外推到最遠還看得清楚的地方。
      let d = 760 - (k % 4) * 24;
      while (d > 200 && farthest(s.spec.area, cx + dx * d, cz + dz * d, half) > VISTA_CONFIG.reach - 6) d -= 10;
      const x = cx + dx * d;
      const z = cz + dz * d;
      if (blocked(s, x, z, half, 9999) !== null) continue;
      s.items.push({ id: `shell-${i}`, piece: 'shell', params: shape, pos: [x, -95, z], yaw: (Math.atan2(cx - x, cz - z) * 180) / Math.PI + rng.range(-16, 16), tilt: [rng.range(-4, 8), rng.range(-9, 9)], scale, seed: 5 + (i % 2), detail: s.q.detail, palette: 'shell', group: 'shell', radius: half, top: h });
      break;
    }
  }
}

// ── 群眾 ────────────────────────────────────────────────

/** 天際線的高度（0–1）：主角兩側最高，往側面降到最低，背後回到中間。off = 離主角方位幾度。 */
export function skylineProfile(off: number): number {
  if (off < 34) return 0.5 + 0.5 * (off / 34);
  if (off < 112) {
    const t = (off - 34) / 78;
    return 1 - 0.82 * t * t * (3 - 2 * t);
  }
  const t = Math.min(1, (off - 112) / 60);
  return 0.18 + 0.34 * t * t * (3 - 2 * t);
}

function crowd(s: Scene): void {
  const c = VISTA_CROWD;
  const { spec, main } = s;
  const want = Math.round(c.count * s.q.crowd * VISTA_CONFIG.crowd * (spec.crowd ?? 1));
  const rng = new Rng(hashSeed(`${spec.seed}:crowd:${spec.biome}`));
  const [cx, cz] = s.center;
  const hx = (spec.area.max[0] - spec.area.min[0]) / 2;
  const hz = (spec.area.max[1] - spec.area.min[1]) / 2;
  const ground = spec.focus[1];
  let made = 0;
  for (let i = 0; made < want && i < want * 14; i++) {
    // 每次固定用掉同樣多的亂數：畫質只影響做到第幾個，前面的位置相同。
    const [ra, rd, rh, rs, rp, ry, rt] = [rng.float(), rng.float(), rng.float(), rng.float(), rng.float(), rng.float(), rng.float()];
    const [dx, dz] = dirOf(ra * 360);
    const edge = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz)));
    const d = edge + c.margin + 20 + rd ** 0.8 * c.depth;
    const x = cx + dx * d;
    const z = cz + dz * d;
    const off = main ? bearingOff(spec, x, z) : 180;
    const far = Math.min(1, rd * 0.6 + 0.4);
    let top = ground + c.low + (c.high - c.low) * skylineProfile(off) * (0.62 + 0.5 * rh) * far;
    const r = 13 + rs * 14;
    if (main) {
      if (inFront(main, x, z, r) || off < 22) top = Math.min(top, main.kneeY - 8, sightCap(s, x, z, main.kneeY - 8));
      else top = Math.min(top, sightCap(s, x, z, main.pos[1] + main.height * 0.72));
    }
    if (spec.crowdTop !== undefined) top = Math.min(top, spec.crowdTop - rh * 26);
    // 太矮的只剩一截在霧裡，不放。
    if (top < ground - 14) continue;
    if (blocked(s, x, z, r * 1.2, top, 5) !== null) continue;
    // 同一區的群眾只有十幾種造型，靠大小、方位與高度變化：高的一組、矮的一組，底部都埋在雲或霧裡。
    const tall = top > ground + 62;
    // 樹的造型最費三角形：聖林少兩種，靠方位與大小變化。
    const v = Math.floor(rp * Math.max(1, c.variants - (spec.biome === 'domeGarden' ? 2 : 0)));
    const vr = new Rng(hashSeed(`${spec.biome}:${tall ? 'tall' : 'short'}:${v}`));
    const [va, vb, vc] = [vr.float(), vr.float(), vr.float()];
    const R = 20;
    const h = tall ? 400 : 260;
    const from = tall ? 170 : 120;
    const scale = r / R;
    // 遠的只留輪廓。
    const detail = rd > (spec.biome === 'domeGarden' ? 0.3 : 0.45) ? 0 : s.q.detail;
    const it = { id: `crowd-${made}`, pos: [x, top - h * scale, z] as Vec3Tuple, yaw: Math.round(ry * 8) * 45 + (ry - 0.5) * 12, scale, seed: v + 1, detail, palette: 'crowd', group: 'crowd', radius: r * 1.2, top } as const;
    const facing = towardFocus(s, x, z) + (rt - 0.5) * 30;
    if (spec.biome === 'coolantCore') {
      s.items.push(v % 4 !== 3 ? { ...it, piece: 'organ', params: { r: R * 1.05, h, n: 3 + (v % 4) }, yaw: facing } : { ...it, piece: 'tower', params: { w: R * 1.5, l: R * 1.3, h, from, tear: 0.35 } });
    } else if (spec.biome === 'forgeWorks') {
      s.items.push(v % 3 !== 2 ? { ...it, piece: 'furnace', params: { r: R * 0.62, h, stacks: 1 + (v % 2) }, yaw: facing } : { ...it, piece: 'tower', params: { w: R * 1.7, l: R * 1.2, h, from, tear: 0.75 } });
    } else if (spec.biome === 'domeGarden') {
      s.items.push({ ...it, piece: 'grove', params: { w: R * (1.2 + va * 0.4), l: R * (1 + vb * 0.3), h: h - R * 1.1, tree: R * (1.3 + vc * 0.4) } });
    } else {
      s.items.push({ ...it, piece: 'tower', params: { w: R * (1.35 + va * 0.5), l: R * (1.05 + vb * 0.5), h, from, tear: 0.2 + vc * 0.65 } });
    }
    made++;
  }
  // 樹海：填在腳下的低處。
  if (spec.biome === 'domeGarden') {
    const m = Math.round(46 * s.q.crowd);
    for (let i = 0; i < m; i++) {
      const [ra, rd, rr, rh] = [rng.float(), rng.float(), rng.float(), rng.float()];
      const [dx, dz] = dirOf(ra * 360);
      const edge = Math.min(hx / Math.max(1e-6, Math.abs(dx)), hz / Math.max(1e-6, Math.abs(dz)));
      const r = 26 + rr * 34;
      const d = edge + r + 24 + rd * 320;
      const y = ground - 92 + rh * 26;
      if (farthest(spec.area, cx + dx * d, cz + dz * d, r) > VISTA_CONFIG.reach) continue;
      s.items.push({ id: `forest-${i}`, piece: 'forest', params: { r: 40 }, pos: [cx + dx * d, y, cz + dz * d], yaw: ra * 720, scale: r / 40, seed: i % 2, detail: rd > 0.12 ? 0 : s.q.detail, palette: 'crowd', group: 'crowd', radius: 0, top: y + r });
    }
  }
}

function rails(s: Scene): void {
  const seg = 76;
  for (const l of s.spec.lines ?? []) {
    const dx = l.b[0] - l.a[0];
    const dz = l.b[2] - l.a[2];
    const length = Math.hypot(dx, dz);
    const n = Math.max(1, Math.round(length / seg));
    const y = l.a[1] - 1.5;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      s.items.push({ id: `${l.id}-${i}`, piece: 'rail', params: { l: length / n, drop: y - floorY(s.spec), w: 5 }, pos: [l.a[0] + dx * t, y, l.a[2] + dz * t], yaw: (Math.atan2(-dz, dx) * 180) / Math.PI, scale: 1, seed: 0, detail: s.q.detail, palette: 'crowd', group: 'rail', radius: seg / 2, top: y });
    }
  }
}

export interface VistaPlan {
  spec: VistaSpec;
  main: VistaMain | null;
  items: VistaItem[];
}

export function composeVista(spec: VistaSpec, q: VistaQuality = VISTA_QUALITY.high): VistaPlan {
  const main = vistaMain(spec);
  const s: Scene = { spec, main, q, items: [], center: [(spec.area.min[0] + spec.area.max[0]) / 2, (spec.area.min[1] + spec.area.max[1]) / 2] };
  if (!VISTA_CONFIG.enabled) return { spec, main: null, items: [] };
  rails(s);
  if (main) {
    mainItems(s);
    if (!spec.bare) supports(s);
  }
  shells(s);
  crowd(s);
  return { spec, main, items: s.items };
}
