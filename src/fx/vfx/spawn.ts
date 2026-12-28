// 圖層 → 實例（M7-06）：把配方的一個圖層寫進實例池。亂數來自這一次播放自己的種子，不碰遊戲的亂數。
import { COMBAT_ROLE_IDS, FRAMES, MATTER_IDS, PRIORITIES, type CombatRole, type MatterId } from '@/fx/language/VisualLanguage';
import { FLAG } from '@/fx/vfx/glsl';
import { SHEET_IDS } from '@/fx/vfx/sheets';
import { RIBBON_SEGMENTS } from '@/fx/vfx/VfxConfig';
import type { VfxBank, VfxPool } from '@/fx/vfx/VfxPool';
import {
  BEAM_STYLES, GROUND_STYLES, RIBBON_STYLES, RING_STYLES, SHARD_STYLES, VOLUME_PATTERNS,
  type BeamLayer, type CompiledLayer, type FlipbookLayer, type GroundLayer, type LayerBase, type Range, type RibbonLayer, type RingLayer, type ShardLayer, type ShellLayer, type VfxRecipe,
} from '@/fx/vfx/VfxRecipe';
import { playerRing } from '@/world/glyphs';

export interface VfxPools {
  flipbook: VfxPool;
  shard: VfxPool;
  ribbon: VfxPool;
  volume: VfxPool;
  ground: VfxPool;
  ring: VfxPool;
}

export interface SpawnContext {
  pools: VfxPools;
  recipe: VfxRecipe;
  slot: number;
  gen: number;
  /** 出生的句柄時間（s）。 */
  birth: number;
  radius: number;
  bounce: boolean;
  /** 播放的編號：決定晶紋環用哪一組字形。 */
  variant: number;
  /** 發光的倍率（VFX_STYLE.glow；邊框與敵方的特效固定為 1）。 */
  glow: number;
  rand: () => number;
  /** 彩帶的路徑表（每列 RIBBON_SEGMENTS + 1 個 RGBA）；touch(列) 標記要上傳。 */
  paths: Float32Array;
  touchPath: (row: number) => void;
  /** link 路徑的終點（區域座標，半徑倍數；x、y、z 連續）；數量 = links。 */
  linkEnds: Float32Array;
  links: number;
}

export const roleIndex = (r: CombatRole): number => COMBAT_ROLE_IDS.indexOf(r);
const matterIndex = (m: MatterId): number => MATTER_IDS.indexOf(m);

/** 標記著色器的樣式編號：環 0–9、地面 10 起（加新的環不會動到地面的編號）。 */
export const GROUND_BASE = 10;
/** 體積著色器的形狀編號：光柱是 3–5。 */
const SHELL_KIND = { sphere: 0, dome: 1, cylinder: 2, hole: 6, disc: 7 } as const;

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
/** 碎片的重力（m/s²；與著色器相同）：比真實大，落下來乾脆。 */
const SHARD_GRAVITY = 15;

/** 圖層的顏色：邊框由 owner 決定，其他預設是配方的屬性。 */
export function layerRole(r: Readonly<VfxRecipe>, l: Readonly<LayerBase>): CombatRole {
  if ('frame' in l && l.frame) return FRAMES[r.owner].color ?? r.element;
  return l.role ?? r.element;
}

const range = (v: number | Range | undefined, def: Range): Range => (v === undefined ? def : typeof v === 'number' ? [v, v] : v);

function write(b: VfxBank, i: number, name: string, x: number, y: number, z: number, w: number): void {
  const a = b.attrs.array(name);
  const o = i * 4;
  a[o] = x;
  a[o + 1] = y;
  a[o + 2] = z;
  a[o + 3] = w;
}

/** 生成一個圖層的全部實例；回傳最晚的結束時間（句柄時間；Infinity = 直到特效結束）。 */
export function spawnLayer(c: SpawnContext, cl: Readonly<CompiledLayer>): number {
  const { recipe, rand } = c;
  const l = cl.layer;
  const front = recipe.priority === 'P0' || recipe.priority === 'P1';
  const isFrame = 'frame' in l && l.frame === true;
  // 貼在地面的痕跡擋不到目標，不必壓淡；其他 P2 一律受準星保護。
  const guarded = !front && !isFrame && cl.kind !== 'ground' && !l.solid;
  const role = roleIndex(layerRole(recipe, l));
  const glow = (l.glow ?? (cl.kind === 'flipbook' || cl.kind === 'shard' ? 0 : PRIORITIES[recipe.priority].glow)) * (isFrame ? 1 : c.glow);
  const alpha = l.alpha ?? 1;
  const px = l.pos?.[0] ?? 0;
  const py = l.pos?.[1] ?? 0;
  const pz = l.pos?.[2] ?? 0;
  const flags = (guarded ? FLAG.guard : 0) + (l.secondary ? FLAG.secondary : 0) + (isFrame ? FLAG.frame : 0);
  const hold = l.life === 'hold';
  let end = 0;
  const add = (pool: VfxPool, life: number, birth = c.birth): number => {
    const until = life < 0 ? Infinity : birth + life;
    if (until > end) end = until;
    const b = pool.bank(front);
    const i = b.alloc(c.slot, c.gen, until);
    write(b, i, 'aRef', c.slot + c.gen * 128, birth, life, rand());
    return i;
  };
  switch (cl.kind) {
    case 'flipbook': {
      const f = l as FlipbookLayer;
      const looped = f.loop ?? (f.flipbook === 'flame' || f.flipbook === 'mist');
      const upright = f.flipbook === 'flame' || f.flipbook === 'mist';
      const area = f.area ?? [0, 0];
      const height = f.height ?? [0, 0];
      const b = c.pools.flipbook.bank(front);
      const spin = rand() * TAU;
      for (let k = 0; k < cl.count; k++) {
        const life = typeof f.life === 'number' ? f.life * (looped ? 1 : 0.75 + 0.25 * rand()) : 1.2;
        const i = add(c.pools.flipbook, hold || looped ? -life : life);
        const a = spin + ((k + 0.7 * rand()) / cl.count) * TAU;
        const d = area[0] + (area[1] - area[0]) * Math.sqrt(rand());
        const s = 0.8 + 0.4 * rand();
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        write(b, i, 'aA', SHEET_IDS.indexOf(f.flipbook), f.size[0] * s, f.size[1] * s, looped ? rand() : (f.rush ?? 0));
        write(b, i, 'aB', px + dx * d, py + height[0] + (height[1] - height[0]) * rand(), pz + dz * d, glow);
        write(b, i, 'aC', role, matterIndex(f.matter ?? (f.flipbook === 'mist' ? 'steam' : 'smoke')), flags + (looped ? FLAG.loop : 0) + (upright ? FLAG.a : 0) + (looped && f.flipbook !== 'flame' ? FLAG.b : 0), alpha);
        const out = (f.out ?? 0) * (0.35 + 0.8 * rand());
        write(b, i, 'aD', dx * out, (f.rise ?? 0) * (0.7 + 0.6 * rand()), dz * out, rand() * TAU);
      }
      break;
    }
    case 'shard': {
      const s = l as ShardLayer;
      const style = SHARD_STYLES.indexOf(s.shard);
      const matter = s.shard === 'stone' ? 'stone' : s.shard === 'metal' ? 'metal' : s.shard === 'drop' ? 'soot' : 'ice';
      const b = c.pools.shard.bank(front);
      const pitch = s.pitch ?? [15, 65];
      const spin = rand() * TAU;
      for (let k = 0; k < cl.count; k++) {
        const life = hold ? -1 : (l.life as number) * (0.7 + 0.3 * rand()) * (s.pull || s.drip ? -1 : 1);
        // 尖柱依序長出，不是同時。
        const birth = c.birth + (s.spike ? 0.09 * rand() : 0);
        const i = add(c.pools.shard, life, birth);
        const a = spin + ((k + 0.8 * rand()) / cl.count) * TAU;
        const dx = Math.cos(a);
        const dz = Math.sin(a);
        const q = rand();
        const size = s.sizeM[0] + (s.sizeM[1] - s.sizeM[0]) * q * q;
        const reach = s.reach[0] + (s.reach[1] - s.reach[0]) * rand();
        const el = (pitch[0] + (pitch[1] - pitch[0]) * rand()) * DEG;
        write(b, i, 'aC', role, matterIndex(matter), flags + (s.spike ? FLAG.a : 0) + (s.pull ? FLAG.b : 0) + (s.drip ? FLAG.c : 0), alpha);
        // 沒有設高度就不抽亂數：既有配方的碎片排列不變。
        const up = s.height ? s.height[0] + (s.height[1] - s.height[0]) * rand() : 0;
        if (s.pull) {
          write(b, i, 'aA', style, size, reach, py);
          write(b, i, 'aB', a, 1.6 + 0.9 * rand(), rand(), glow);
          write(b, i, 'aD', px, 0, pz, 4 + 8 * rand());
        } else if (s.drip) {
          write(b, i, 'aA', style, size, reach, up);
          write(b, i, 'aB', a, rand(), 0, glow);
          write(b, i, 'aD', px, py, pz, 0);
        } else if (s.spike) {
          write(b, i, 'aA', style, size, 0, 0);
          write(b, i, 'aB', dx * Math.cos(el), Math.sin(el), dz * Math.cos(el), glow);
          write(b, i, 'aD', px + dx * reach, py + up, pz + dz * reach, 0);
        } else {
          const v = Math.sqrt((reach * c.radius * SHARD_GRAVITY) / Math.max(0.3, Math.sin(2 * el)));
          write(b, i, 'aA', style, size, 0, c.bounce ? 1 : 0);
          write(b, i, 'aB', dx * Math.cos(el) * v, Math.sin(el) * v, dz * Math.cos(el) * v, glow);
          const from = s.area ? s.area[0] + (s.area[1] - s.area[0]) * rand() : 0.06;
          write(b, i, 'aD', px + dx * from, (s.area || s.height ? py : py + 0.05) + up, pz + dz * from, (6 + 12 * rand()) * (rand() < 0.5 ? -1 : 1));
        }
      }
      break;
    }
    case 'ribbon': {
      const r = l as RibbonLayer;
      const pool = c.pools.ribbon;
      const b = pool.bank(front);
      const style = RIBBON_STYLES.indexOf(r.ribbon);
      const n = r.path === 'link' ? Math.min(c.links, cl.count) : cl.count;
      const spin = rand() * TAU;
      for (let k = 0; k < n; k++) {
        const life = hold ? -1 : (l.life as number) * (0.75 + 0.25 * rand());
        const i = add(pool, life);
        const row = i + (front ? pool.back.capacity : 0);
        writePath(c, r, row, spin + ((k + 0.6 * rand()) / Math.max(1, n)) * TAU, k, px, py, pz);
        write(b, i, 'aA', style, r.width * (0.7 + 0.6 * rand()), r.grow ?? 0, r.tail ?? 1);
        write(b, i, 'aB', r.jitter ?? 0, row, 0, glow);
        write(b, i, 'aC', role, -1, flags, alpha);
      }
      break;
    }
    case 'shell': {
      const s = l as ShellLayer;
      const b = c.pools.volume.bank(front);
      const life = hold ? -1 : (l.life as number);
      const i = add(c.pools.volume, life);
      const r = range(s.r, [1, 1]);
      write(b, i, 'aA', SHELL_KIND[s.shell], r[0], r[1], s.grow ?? (life > 0 ? life : 0.2));
      write(b, i, 'aB', s.height ?? 0.5, VOLUME_PATTERNS.indexOf(s.pattern ?? 'plain'), s.dissolve ? 1 : 0, glow);
      write(b, i, 'aC', role, -1, flags, alpha);
      write(b, i, 'aD', px, py, pz, 0);
      break;
    }
    case 'beam': {
      const s = l as BeamLayer;
      const b = c.pools.volume.bank(front);
      const i = add(c.pools.volume, hold ? -1 : (l.life as number));
      write(b, i, 'aA', 3 + BEAM_STYLES.indexOf(s.beam), s.r * 0.3, s.r, s.grow ?? 0.08);
      write(b, i, 'aB', s.height, 2, 0, glow);
      write(b, i, 'aC', role, -1, flags, alpha);
      write(b, i, 'aD', px, py, pz, 0);
      break;
    }
    case 'ring':
    case 'ground': {
      const m = l as RingLayer | GroundLayer;
      const ring = 'ring' in m ? m : null;
      const pool = ring ? c.pools.ring : c.pools.ground;
      const b = pool.bank(front);
      const life = hold ? -1 : (l.life as number);
      const i = add(pool, life);
      const r = range(m.r, [1, 1]);
      const style = ring ? RING_STYLES.indexOf(ring.ring) : GROUND_BASE + GROUND_STYLES.indexOf((m as GroundLayer).ground);
      write(b, i, 'aA', style, r[0], r[1], m.grow ?? (r[0] === r[1] ? 0 : life > 0 ? life : 0.3));
      write(b, i, 'aB', ring?.width ?? 0.42, ring?.spin?.[0] ?? 0, ring?.spin?.[1] ?? 0, glow);
      const up = ring?.facing === 'camera' || ring?.facing === 'air' ? py : 0;
      write(b, i, 'aC', role, up, flags + (ring?.facing === 'camera' ? FLAG.a : ring?.facing === 'air' ? FLAG.c : 0) + (recipe.owner === 'environment' ? FLAG.b : 0), alpha);
      const g = playerRing(c.variant);
      if (ring?.ring === 'dial') write(b, i, 'aD', ring.late ?? 1, 0, 0, 0);
      else write(b, i, 'aD', g[0]!.index, g[1]!.index, g[2]!.index, g[3]!.index);
      break;
    }
    default:
      break;
  }
  return end;
}

/** 產生彩帶的路徑（區域座標，半徑倍數；w = 寬度倍率）。只在生成時算一次。 */
function writePath(c: SpawnContext, r: Readonly<RibbonLayer>, row: number, a: number, index: number, px: number, py: number, pz: number): void {
  const { paths, rand } = c;
  const W = (RIBBON_SEGMENTS + 1) * 4;
  const o = row * W;
  const near = r.reach[0];
  const far = near + (r.reach[1] - near) * (0.7 + 0.3 * rand());
  const h0 = r.height?.[0] ?? 0.02;
  const h1 = r.height?.[1] ?? h0;
  const bend = (rand() - 0.5) * (r.ribbon === 'vine' ? 1.4 : 0.35);
  const wave = rand() * TAU;
  const arc = 0.6 + 0.5 * rand();
  for (let i = 0; i <= RIBBON_SEGMENTS; i++) {
    const u = r.inward ? 1 - i / RIBBON_SEGMENTS : i / RIBBON_SEGMENTS;
    let x: number;
    let y: number;
    let z: number;
    let w = Math.min(1, (1 - u) * 5) * Math.min(1, 0.25 + u * 5);
    if (r.path === 'link') {
      x = c.linkEnds[index * 3]! * u;
      y = c.linkEnds[index * 3 + 1]! * u + Math.sin(u * Math.PI) * 0.06;
      z = c.linkEnds[index * 3 + 2]! * u;
      w = 1;
    } else if (r.path === 'up') {
      const t = a + bend * u;
      // 往上時離軸越來越遠（噴發、分岔的閃電）。
      const d = near + (far - near) * u * u;
      x = Math.cos(t) * d;
      z = Math.sin(t) * d;
      y = h0 + (h1 - h0) * u;
    } else if (r.path === 'ring') {
      const t = a + u * TAU * arc;
      x = Math.cos(t) * far;
      z = Math.sin(t) * far;
      y = h0 + (h1 - h0) * u;
    } else if (r.path === 'spiral') {
      const t = a + u * TAU * arc * 0.8;
      const d = far + (near - far) * Math.pow(u, 0.7);
      x = Math.cos(t) * d;
      z = Math.sin(t) * d;
      y = h0 + (h1 - h0) * u;
    } else {
      const d = near + (far - near) * u;
      const t = a + bend * u + (r.ribbon === 'vine' ? 0.22 * Math.sin(u * 9 + wave) * (1 - u * 0.5) : 0);
      x = Math.cos(t) * d;
      z = Math.sin(t) * d;
      // 飛散的光條走拋物線。
      y = h0 + (h1 - h0) * (r.ribbon === 'streak' ? 1.6 * u - 0.8 * u * u : u);
    }
    paths[o + i * 4] = px + x;
    paths[o + i * 4 + 1] = py + y;
    paths[o + i * 4 + 2] = pz + z;
    paths[o + i * 4 + 3] = w;
  }
  c.touchPath(row);
}
