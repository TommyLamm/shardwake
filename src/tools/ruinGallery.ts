// 遺跡構件樣品間（M7-04，room:ruin-gallery；只在 #debug 或 #room=ruin-gallery 時動態載入）。
// 每一種構件的完整與破損版本依類別排成一列一列，旁邊各有一個 1.8 m 的人形參考；巨像四尊各排三種狀態與剪影級。
// npm run look -- --group ruins 依 GALLERY_ENTRIES 逐件拍四個角度。這裡的東西不受放置規則限制（只是展示）。
import type * as THREE from 'three';
import type { ConfigBinding, ConfigSchema, DebugPanel } from '@/debug/DebugPanel';
import type { LevelVisuals } from '@/world/Greybox';
import { DataLevel, type LevelContext } from '@/world/Level';
import type { DecorItem, LevelData, LevelPrimitive, Vec3Tuple } from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import { RUINS, ruinBounds, ruinDef, ruinParams } from '@/world/ruins/catalog';
import { RUIN_GROUPS } from '@/world/ruins/kit';
import { RUIN_QUALITY, RuinDecor } from '@/world/ruins/RuinDecor';
import { RUIN_THEMES } from '@/world/ruins/themes';
import { ALTAR } from '@/world/ruins/altar';
import { CRYPT } from '@/world/ruins/crypt';
import { FLORA } from '@/world/ruins/flora';
import { FORGE } from '@/world/ruins/forge';
import { GROVE } from '@/world/ruins/grove';
import { GROVE_HEROES } from '@/world/ruins/groveHeroes';
import { SANCTUM } from '@/world/ruins/sanctum';
import { TOMB } from '@/world/ruins/tomb';

export const RUIN_GALLERY_ID = 'ruin-gallery';

/** 樣品間的一件（取景用）：中心、半徑與高度。 */
export interface GalleryEntry {
  id: string;
  label: string;
  group: string;
  center: Vec3Tuple;
  radius: number;
  height: number;
  item: DecorItem;
}

/** 只屬於某一區的構件用那一區的主題（冰封陵寢 M7-10、鍛神祭壇 M7-11、聖林 M7-12；聖林的葉片只有它的主題會畫）。 */
const ZONE_KINDS = new Map<string, string>([
  ...[...TOMB, ...CRYPT].map((d) => [d.kind, 'coolantCore'] as const),
  ...[...ALTAR, ...FORGE].map((d) => [d.kind, 'forgeWorks'] as const),
  ...[...FLORA, ...GROVE, ...GROVE_HEROES].map((d) => [d.kind, 'domeGarden'] as const),
]);

/** 依構件決定主題：柱頭、自然物與巨像用自己的守序者，其餘用市區。 */
function themeOf(kind: string, params: DecorItem['params'], i: number): string {
  const ids = Object.keys(RUIN_THEMES);
  const w = String(params?.pose ?? params?.capital ?? '');
  const byWarden = Object.values(RUIN_THEMES).find((t) => t.warden === w);
  if (byWarden) return byWarden.id;
  if (typeof params?.biome === 'string') return params.biome;
  const zone = ZONE_KINDS.get(kind);
  if (zone) return zone;
  return kind === 'colossus' ? ids[i % 4]! : 'skyCity';
}

function layout(): { items: DecorItem[]; entries: GalleryEntry[]; depth: number; width: number } {
  const items: DecorItem[] = [];
  const entries: GalleryEntry[] = [];
  let z = -8;
  let width = 0;
  const row = (group: string, list: { kind: string; label: string; params: DecorItem['params'] }[]): void => {
    let x = 0;
    let deep = 0;
    const placed: { item: DecorItem; b: ReturnType<typeof ruinBounds>; label: string }[] = [];
    list.forEach(({ kind, label, params }, i) => {
      const probe = { kind, ...(params ? { params } : {}) };
      const b = ruinBounds(probe);
      const w = b.max[0] - b.min[0];
      const y = lift(kind, params, b.min[1]);
      placed.push({ item: { ...probe, pos: [x - b.min[0], y, 0], seed: 3 + i, theme: themeOf(kind, params, i) }, b, label });
      x += w + Math.max(3, w * 0.35);
      deep = Math.max(deep, b.max[2] - b.min[2]);
    });
    z -= deep / 2;
    for (const { item, b, label } of placed) {
      const pos: Vec3Tuple = [item.pos[0] - x / 2, item.pos[1], z];
      const it = { ...item, pos };
      items.push(it);
      const c: Vec3Tuple = [pos[0] + (b.min[0] + b.max[0]) / 2, pos[1] + (b.min[1] + b.max[1]) / 2, z + (b.min[2] + b.max[2]) / 2];
      const hx = (b.max[0] - b.min[0]) / 2;
      const hz = (b.max[2] - b.min[2]) / 2;
      entries.push({ id: `${it.kind}-${entries.filter((e) => e.item.kind === it.kind).length + 1}`, label, group, center: c, radius: Math.hypot(hx, (b.max[1] - b.min[1]) / 2, hz), height: b.max[1] - b.min[1], item: it });
    }
    width = Math.max(width, x);
    z -= deep / 2 + Math.max(8, deep * 0.6);
  };
  for (const g of RUIN_GROUPS) {
    if (g === 'colossus') continue;
    const list = RUINS.filter((d) => d.group === g).flatMap((d) => d.variants.map((v) => ({ kind: d.kind, label: v.label, params: v.params as DecorItem['params'] })));
    if (list.length > 0) row(g, list);
  }
  const col = RUINS.find((d) => d.kind === 'colossus');
  if (col) {
    z -= 45;
    const poses = Object.values(RUIN_THEMES).map((t) => ({ pose: t.warden, name: t.name }));
    row('colossus', poses.map((p) => ({ kind: 'colossus', label: p.name, params: { pose: p.pose } })));
    row('colossus', poses.map((p) => ({ kind: 'colossus', label: `${p.name}・斷臂`, params: { pose: p.pose, state: 'armless' } })));
    row('colossus', poses.map((p) => ({ kind: 'colossus', label: `${p.name}・剪影級`, params: { pose: p.pose, detail: 0 } })));
    row('colossus', poses.map((p) => ({ kind: 'colossus', label: `${p.name}・頭與肩`, params: { pose: p.pose, state: 'buried', size: 14 } })));
    row('colossus', [{ kind: 'colossusHand', label: '掉落的手', params: {} }]);
    // 各區的主角一區一排。
    for (const list of [SANCTUM, CRYPT, [...ALTAR, ...FORGE], GROVE_HEROES]) row('colossus', list.filter((d) => d.group === 'colossus' && d.kind !== 'colossus' && d.kind !== 'colossusHand').flatMap((d) => d.variants.map((v) => ({ kind: d.kind, label: v.label, params: v.params as DecorItem['params'] }))));
  }
  return { items, entries, depth: -z, width };
}

const LAYOUT = layout();
export const GALLERY_ENTRIES: readonly GalleryEntry[] = LAYOUT.entries;

function box(id: string, material: LevelMaterialId, min: Vec3Tuple, max: Vec3Tuple, noCollide = false): LevelPrimitive {
  return { id, type: 'box', material, pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], ...(noCollide ? { flags: { noCollide: true } } : {}) };
}

/** 1.8 m 的人形參考：頭、身體、腿（警示橘，不會和構件混淆）。 */
function human(id: string, x: number, y: number, z: number): LevelPrimitive[] {
  return [
    box(`${id}-legs`, 'cityAccent', [x - 0.17, y, z - 0.1], [x + 0.17, y + 0.85, z + 0.1], true),
    box(`${id}-body`, 'cityAccent', [x - 0.24, y + 0.85, z - 0.13], [x + 0.24, y + 1.5, z + 0.13], true),
    box(`${id}-head`, 'cityAccent', [x - 0.11, y + 1.55, z - 0.12], [x + 0.11, y + 1.8, z + 0.12], true),
  ];
}

/** 要靠著牆展示的構件（z = 0 是牆面）。 */
const ON_WALL = new Set(['niche', 'blindArch', 'portico', 'buttress', 'plates', 'roots', 'vine', 'banner', 'icicles', 'strut', 'slag', 'rivets']);

/** 展示用的背景：牆、柱芯。 */
function backing(e: GalleryEntry): LevelPrimitive[] {
  const { item } = e;
  const [x, y, z] = item.pos;
  const p = { ...item.params } as Record<string, number | string | boolean>;
  const b = ruinBounds(item);
  if (ON_WALL.has(item.kind)) {
    const back = item.kind === 'strut' ? z + b.min[2] + 0.02 : z;
    const hang = item.kind === 'vine' || item.kind === 'icicles' || item.kind === 'roots';
    const top = item.kind === 'roots' ? b.max[1] - 0.2 : hang ? y : y + b.max[1] + 0.8;
    return [box(`back-${e.id}`, 'trimStone', [x + b.min[0] - 0.6, item.kind === 'icicles' ? y : 0, back - 0.6], [x + b.max[0] + 0.6, item.kind === 'icicles' ? y + 0.8 : top, back])];
  }
  if (item.kind === 'snow') return p.edge === 'drift' ? [box(`back-${e.id}`, 'trimStone', [x + b.min[0], 0, z - 0.6], [x + b.max[0], 2.4, z])] : [box(`back-${e.id}`, 'trimStone', [x + b.min[0], 0, z - 0.45], [x + b.max[0], y, z + 0.45])];
  if (item.kind === 'hoop') return p.square ? [box(`back-${e.id}`, 'trimStone', [x - 0.8, 0, z - 0.8], [x + 0.8, 2.2, z + 0.8])] : [{ id: `back-${e.id}`, type: 'cylinder', material: 'trimStone', pos: [x, 1.1, z], size: [1.6, 2.2, 1.6], segments: 24 }];
  return [];
}

/** 展示時離地的高度：懸掛的往上抬，箍抬到柱子中段，牆頂的雪放在矮牆上。 */
function lift(kind: string, params: DecorItem['params'], low: number): number {
  if (kind === 'hoop') return 1.2;
  if (kind === 'rivets') return 1.4;
  if (kind === 'icicles') return 0.8 - low;
  if (kind === 'snow' && params?.edge !== 'drift') return 1.2;
  return low < -0.2 ? 0.3 - low : 0;
}

/**
 * 光束廳：22 m 見方、只有一道門的石廳，屋頂開洞、上面蓋著破穹頂（缺口朝太陽），確認透光開口在高（面片）與極致（光線步進）都成束。
 * 開闊的地方霧均勻受光，只會整片泛白；要有暗的室內當底，光束才看得出來。
 */
export const GALLERY_HALL = { center: [0, 0, 44] as Vec3Tuple, half: 11, height: 9, hole: 7 } as const;

function hall(): { primitives: LevelPrimitive[]; decor: DecorItem[] } {
  const { center: [cx, , cz], half: h, height: H, hole } = GALLERY_HALL;
  const B = (id: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): LevelPrimitive => box(`hall-${id}`, 'trimStone', [cx + x0, y0, cz + z0], [cx + x1, y1, cz + z1]);
  const primitives = [
    B('s', -h, 0, h - 1, h, H, h),
    B('w', -h, 0, -h, 1 - h, H, h - 1),
    B('e', h - 1, 0, -h, h, H, h - 1),
    B('n0', 1 - h, 0, -h, -2.5, H, 1 - h),
    B('n1', 2.5, 0, -h, h - 1, H, 1 - h),
    B('n2', -2.5, 5, -h, 2.5, H, 1 - h),
    B('r0', -h, H, -h, h, H + 0.8, -hole),
    B('r1', -h, H, hole, h, H + 0.8, h),
    B('r2', -h, H, -hole, -hole, H + 0.8, hole),
    B('r3', hole, H, -hole, h, H + 0.8, hole),
  ];
  const wall = h - 1;
  const decor: DecorItem[] = [
    { kind: 'dome', pos: [cx, H + 0.8, cz], params: { radius: 10, gap: 95, face: 28 }, seed: 5, beam: { length: 21, strength: 1.7 } },
    { kind: 'blindArch', pos: [cx, 0, cz + wall], rot: [0, 180, 0], params: { width: 12, height: 5, bays: 3 }, seed: 2 },
    { kind: 'niche', pos: [cx - wall, 0, cz], rot: [0, 90, 0], seed: 3 },
    { kind: 'niche', pos: [cx + wall, 0, cz], rot: [0, -90, 0], params: { broken: true }, seed: 4 },
    { kind: 'disc', pos: [cx, 0, cz], params: { radius: 5, damage: 0.2, live: true }, seed: 6 },
    { kind: 'rubble', pos: [cx + 5, 0, cz + 6], params: { radius: 2 }, seed: 7 },
  ];
  // 廳前的柱廊：八支完全相同的柱子（3 件以上會走實例化）。
  for (const x of [-5.5, 5.5]) for (let i = 0; i < 4; i++) decor.push({ kind: 'column', pos: [cx + x, 0, cz - h - 4 - i * 5], params: { height: 8 }, seed: 9 });
  return { primitives, decor };
}

export function galleryLevelData(): LevelData {
  const hw = LAYOUT.width / 2 + 40;
  const primitives: LevelPrimitive[] = [box('floor', 'cityPaving', [-hw, -1, -LAYOUT.depth - 60], [hw, 0, 70])];
  const beams = hall();
  primitives.push(...beams.primitives);
  for (const e of LAYOUT.entries) primitives.push(...backing(e), ...human(`man-${e.id}`, e.center[0] - Math.min(e.radius, 8) * 0.55 - 0.8, 0, e.center[2] + (e.item.kind === 'colossus' ? e.radius * 0.3 : Math.min(e.radius * 0.6, 3) + 0.8)));
  return {
    id: RUIN_GALLERY_ID,
    name: '遺跡構件樣品間',
    version: 1,
    primitives,
    spawnPoints: [{ id: 'default', pos: [0, 0, 6], yaw: 0 }],
    checkpoints: [{ id: 'cp', pos: [0, 0, 6], yaw: 0 }],
    killVolumes: [{ id: 'void', pos: [0, -60, 0], size: [4000, 60, 4000] }],
    zones: [],
    labels: [],
    navigation: false,
    biome: 'skyCity',
    decor: [...LAYOUT.items, ...beams.decor],
  };
}

/** 調參用的展示位置：出生點右側的空地。 */
const PREVIEW_AT: Vec3Tuple = [20, 0, 6];

export class RuinGalleryLevel extends DataLevel {
  private preview: RuinDecor | null = null;
  private visuals: LevelVisuals | null = null;
  private root: THREE.Object3D | null = null;

  constructor() {
    super(galleryLevelData());
  }

  override build(ctx: LevelContext): void {
    super.build(ctx);
    this.visuals = ctx.visuals ?? null;
    this.root = ctx.root;
  }

  /** 換掉調參用的那一件；回傳面數（還沒載入時 0）。 */
  show(item: DecorItem): number {
    if (!this.visuals || !this.root) return 0;
    this.preview?.dispose();
    this.preview = new RuinDecor({ id: this.id, biome: 'skyCity', decor: [item] }, this.visuals);
    this.root.add(this.preview.root);
    return this.preview.stats.triangles;
  }

  override dispose(): void {
    this.preview?.dispose();
    this.preview = null;
    this.visuals = null;
    this.root = null;
    super.dispose();
  }
}

// ── 調參面板「遺跡/構件」──────────────────────────────────

/** 各種類代表「破損程度」的參數名稱：同一根 0–1 的滑桿換算到各自的範圍。 */
const DAMAGE: readonly string[] = ['ruin', 'damage', 'broken', 'tear', 'cut', 'gap'];

export interface RuinPanelOptions {
  panel: DebugPanel;
  /** 目前的關卡（不是樣品間時按鈕才需要 travel）。 */
  level: () => unknown;
  travel: () => void;
}

/** 種類、主題、種子、破損與大小即時重建；其餘參數依種類換一組滑桿。 */
export function bindRuinPanel(o: RuinPanelOptions): void {
  const state = { kind: 'arch', theme: 'skyCity', seed: 1, damage: 0, scale: 1, mirror: false };
  const monitor = { triangles: '0', bounds: '' };
  let params: Record<string, number | string | boolean> = {};
  let detail: ConfigBinding | null = null;
  const info = o.panel.bindConfig('遺跡/監看', monitor, { triangles: { label: '三角形', readonly: true }, bounds: { label: '尺寸（m）', readonly: true } });
  const rebuild = (): void => {
    const def = ruinDef(state.kind);
    const level = o.level();
    if (!(level instanceof RuinGalleryLevel)) return;
    const b = ruinBounds({ kind: state.kind, params });
    const item: DecorItem = { kind: state.kind, pos: [PREVIEW_AT[0], Math.max(0, -b.min[1]) * state.scale, PREVIEW_AT[2]], params: { ...params }, seed: state.seed, theme: state.theme, scale: state.scale, ...(state.mirror ? { mirror: true } : {}) };
    const n = level.show(item);
    monitor.triangles = `${n}／${def.limit(ruinParams(state.kind, params), RUIN_QUALITY.detail)}`;
    monitor.bounds = b.max.map((v, i) => ((v - b.min[i]!) * state.scale).toFixed(1)).join(' × ');
    info.refresh();
  };
  const setDamage = (): void => {
    const def = ruinDef(state.kind);
    for (const k of DAMAGE) {
      if (!(k in params)) continue;
      const r = def.ranges?.[k];
      params[k] = typeof params[k] === 'boolean' ? state.damage > 0.5 : r ? r[0] + (r[1] - r[0]) * state.damage : state.damage;
    }
    const states = def.options?.state;
    if (states) params.state = states[Math.min(states.length - 1, Math.floor(state.damage * states.length))]!;
    detail?.refresh();
  };
  const bindKind = (): void => {
    const def = ruinDef(state.kind);
    params = ruinParams(state.kind) as Record<string, number | string | boolean>;
    params = { ...params };
    const schema: ConfigSchema<typeof params> = {};
    for (const k of Object.keys(def.defaults)) {
      const opts = def.options?.[k];
      const r = def.ranges?.[k];
      schema[k] = opts ? { options: Object.fromEntries(opts.map((v) => [v, v])) } : r ? { min: r[0], max: r[1], step: r[2] } : {};
    }
    detail?.dispose();
    detail = o.panel.bindConfig('遺跡/構件/參數', params, schema, { expanded: true, onChange: rebuild });
  };
  o.panel.bindConfig(
    '遺跡/構件',
    state,
    {
      kind: { label: '種類', options: Object.fromEntries(RUINS.map((d) => [d.label, d.kind])) },
      theme: { label: '主題', options: Object.fromEntries(Object.values(RUIN_THEMES).map((t) => [t.name, t.id])) },
      seed: { label: '種子', min: 0, max: 999, step: 1 },
      damage: { label: '破損', min: 0, max: 1, step: 0.05, description: '同時調整這一種構件代表破損的參數' },
      scale: { label: '大小', min: 0.25, max: 4, step: 0.05 },
      mirror: { label: '鏡像' },
    },
    {
      expanded: true,
      onChange: (key) => {
        if (key === 'kind') bindKind();
        if (key === 'damage') setDamage();
        rebuild();
      },
    },
  );
  o.panel.bindButtons('遺跡/構件', [
    { title: '前往樣品間', onClick: o.travel },
    { title: '重建展示的構件', onClick: rebuild },
    { title: '複製參數（主控台）', onClick: () => console.info(JSON.stringify({ kind: state.kind, params, seed: state.seed, theme: state.theme, scale: state.scale })) },
  ]);
  bindKind();
}
