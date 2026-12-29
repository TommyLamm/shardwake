// 圖示集（M7-20）：全部是自己畫的單色 SVG 路徑，24 px 格線、線寬 1.75、只用 currentColor，所以灰階與色盲模式靠外形分辨。
// 資料欄位存的是圖示名（IconId），不存文字符號。HUD、名牌、物品卡、背包、技能、任務地圖共用；手雷與超載的八個在 supportIcons.ts（M7-07）。
// 用內嵌 SVG，不用 CSS 背景或偽元素（M7-17 量過：會縮放的 SVG 背景每次都重新點陣化）。畫在 Canvas 上時用 drawIcon()。
import type { EliteAffixId } from '@/elites/EliteAffixes';
import type { ElementId } from '@/combat/Damage';
import type { StatusType } from '@/combat/StatusEffects';
import type { ArchetypeId } from '@/loot/tables/weaponTypes';
import type { RarityId } from '@/loot/tables/rarity';
import type { CompassMarker } from '@/missions/flow/MissionFlow';
import { h, svg } from '@/ui/dom';
import type { ResponseId } from '@/fx/language/VisualLanguage';
import { SUPPORT_ICONS, type SupportIconId } from '@/ui/supportIcons';

export type MiscIcon = 'up' | 'down' | 'check' | 'cross' | 'record' | 'play' | 'dash' | 'jet' | 'grapple';
export type IconId = `el.${ElementId}` | `affix.${EliteAffixId}` | `rarity.${RarityId}` | `obj.${CompassMarker['kind']}` | `status.${StatusType}` | `gun.${ArchetypeId}` | `act.${ResponseId}` | `ui.${MiscIcon}` | SupportIconId;

interface Shape {
  d: string;
  /** 填滿（省略 = 只描線）。 */
  fill?: boolean;
}
type OwnIcon = Exclude<IconId, SupportIconId>;

export const ICON_GRID = 24;
export const ICON_STROKE = 1.75;
const l = (...d: string[]): readonly Shape[] => d.map((x) => ({ d: x }));
const f = (d: string): Shape => ({ d, fill: true });
const circle = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

export const ICONS: Readonly<Record<OwnIcon, readonly Shape[]>> = {
  // ── 元素：火舌、折線、帶孔的液滴、直角晶柱（和特效的母題相同）──
  'el.thermal': l('M12 2c.8 4.200 6 6.200 6 12.200A6 6 0 0 1 6 14.200c0-3 2-4.200 2-7.200 2 1 3 2.200 3.500 4.200C12.600 8.200 12.600 5 12 2z'),
  'el.arc': l('M13.500 2L5 13.500h6L9.500 22 19 9.500h-6.500z'),
  'el.corrosive': l('M12 2.500c3.500 5 6.200 8 6.200 12a6.200 6.200 0 0 1-12.400 0c0-4 2.700-7 6.200-12z', circle(10, 14, 1.7), circle(14.300, 16.600, 0.700)),
  'el.cryo': l('M8.500 7L12 2.500 15.500 7v14.500h-7z', 'M8.500 12.500l-3-3-3 3v9h6', 'M15.500 11l3-3 3 3v10.500h-6'),
  // ── 詞綴：和身上的象徵物同一個圖形（elites/eliteShapes.ts）──
  'affix.swift': l('M3 18C10 18 16 13 21 4c0 9-5 16-13 16', 'M5.500 14C9 13.500 12 11.500 14.500 8.500', 'M7 10.200c2-.500 3.500-1.500 5-3.500'),
  'affix.armored': l('M3 5l4-1.500L11 5v10l-4 5.500L3 15z', 'M13 5l4-1.500L21 5v10l-4 5.500L13 15z'),
  'affix.regen': l('M12 22c-6-4 6-8 0-13-3-2.500-1-6 1-7', 'M13 10c3.500.500 6-1 7-4-3.500-.500-6 .500-7 4z', 'M11 16.500c-3.500.500-6-1-7-4 3.500-.500 6 .500 7 4z'),
  'affix.reflect': l('M15 2l6.500 4.500v11L15 22', 'M2.500 5L14 11.500', 'M14 12.500L3.500 18.500', 'M4.700 13.500L3 19l5.700.800'),
  'affix.volatile': l('M6 13.500h12c1 4.500-2 8.500-6 8.500s-7-4-6-8.500z', 'M8 13.500L7.500 11h9l-.500 2.500', 'M12 8.500c-2.500-1.500-1.200-4.500.500-6.500.300 2.200 2.800 4 1 6.500'),
  'affix.emp': l('M12 22v-7', 'M12 15C6.500 14 4.500 9.500 6.500 3', 'M12 15c5.500-1 7.500-5.500 5.500-12', 'M9.500 8.500L12 6v4l2.500-2.500'),
  'affix.splitter': l('M10 4v16C5 18 3 13 3 8c2-2.500 4-3.500 7-4z', 'M14 4v16c5-2 7-7 7-12-2-2.500-4-3.500-7-4z', 'M5.500 10.500H8', 'M16 10.500h2.500'),
  'affix.berserk': l('M6.500 8.500C3.500 7.500 3 5 3.500 2.500 5 5 7 6 9 6h6c2 0 4-1 5.500-3.500.500 2.500 0 5-3 6L16.500 15 12 21.500 7.500 15z', 'M12.500 6l-1.500 4.500 2.500 2.500-1.500 4', 'M8 10.500l2 1.200', 'M16 10.500l-1.500 1'),
  'affix.blink': l('M12 3a9 9 0 0 1 7.500 4', 'M21 12a9 9 0 0 1-4.500 7.800', 'M11 21a9 9 0 0 1-7-5', 'M3 11a9 9 0 0 1 4.500-6.800', 'M12 8l2.700 4-2.700 4-2.700-4z'),
  // ── 稀有度：圓環、三角、菱形、五角、星、缺口六角 ──
  'rarity.common': l(circle(12, 12, 7.500)),
  'rarity.uncommon': [f('M12 3l9.500 17h-19z')],
  'rarity.rare': [f('M12 2l9 10-9 10-9-10z')],
  'rarity.epic': [f('M12 2l10 7.500L18.200 21H5.800L2 9.500z')],
  'rarity.legendary': [f('M12 1.500l2.900 7 7.600.600-5.800 4.900 1.800 7.400-6.500-4-6.500 4 1.800-7.400L1.500 9.100l7.600-.600z')],
  'rarity.prototype': l('M9 3H7L2 12l5 9h4', 'M13 3h4l5 9-5 9h-2', 'M12 8l3 4-3 4-3-4z'),
  // ── 任務目標 ──
  'obj.objective': l('M4 3.500l12 12', 'M20 3.500l-12 12', 'M13.500 18l4.500-4.500', 'M10.500 18L6 13.500', 'M16.500 16.500l4 4', 'M7.500 16.500l-4 4'),
  'obj.boss': l('M4 22V10a8 8 0 0 1 16 0v12z', 'M12 2v20', 'M7 12.500h2', 'M15 12.500h2'),
  'obj.extract': l('M12 17V2.500', 'M7.500 7L12 2.500 16.500 7', 'M6.500 14C4 15 2.500 16.300 2.500 17.700c0 2.400 4.200 4.300 9.500 4.300s9.500-1.900 9.500-4.300c0-1.400-1.500-2.700-4-3.700'),
  'obj.core': l('M12 2l5.500 8L12 22 6.500 10z', 'M2.500 11.500c6 4.500 13 4.500 19 0', 'M6.500 10h11'),
  'obj.collector': l('M12 2.500l3.500 4.500L12 11.500 8.500 7z', 'M3.500 8c0 6 3 9 8.500 9s8.500-3 8.500-9', 'M12 17v4.500', 'M7.500 21.500h9'),
  'obj.target': l('M12 2l10 10-10 10L2 12z', circle(12, 12, 3), 'M12 5.500V9', 'M12 15v3.500'),
  'obj.uplink': l('M9.500 22l1.200-12h2.600l1.200 12z', 'M7.500 7.500a5.500 5.500 0 0 1 9 0', 'M4 5a9.500 9.500 0 0 1 16 0'),
  // ── 狀態 ──
  'status.burn': l('M9 3c.500 3.500 4.500 5 4.500 10a4.700 4.700 0 0 1-9.500 0c0-4 4-5.500 5-10z', 'M17.500 9c.300 2.500 3 3.500 3 7a3.500 3.500 0 0 1-5.500 3', 'M9 21.500h6'),
  'status.corrode': l('M3 3.500h18V11c-2.200 0-2 4-4 4s-1.300-4-3-4-1.200 9-3.200 9-1.500-7-3.500-7S5.500 16 3 16z'),
  'status.chill': l('M12 2v20', 'M3.500 7l17 10', 'M3.500 17l17-10', 'M9.500 3.500L12 6l2.500-2.500', 'M9.500 20.500L12 18l2.500 2.500'),
  'status.freeze': l('M12 2l8.500 5v10L12 22l-8.500-5V7z', 'M3.500 7l8.500 5 8.500-5', 'M12 12v10', 'M7 14l-1.200 3', 'M17.500 13l-1.500 4'),
  'status.shock': l('M6 11l4-3 2 8 3.500-8 2.700 3', circle(4, 12.500, 2), circle(20, 12.500, 2)),
  'status.mark': l('M3 8V3h5', 'M16 3h5v5', 'M21 16v5h-5', 'M8 21H3v-5', 'M12 8l4 4-4 4-4-4z'),
  // ── 槍種：填滿的側面剪影 ──
  'gun.assaultRifle': [f('M1 8.500h4L6 7h8.500v1.500H19v-1h4v3h-8.500V12h-2l1.200 6h-3l-1.200-5H8l-1 4H4.200l1-4.500H4L1 14.500z'), f('M7.500 4h6v1.700h-6z')],
  'gun.shotgun': [f('M1 10l6-2.500h16v2.200H9.500l-1 3-3.500.300L1 15.500z'), f('M12 11h7.500v2.800H12z')],
  'gun.handCannon': [f('M3 5.500h19.500v6H13l-1 3.200H9.700L8.200 20.500H3.200L5.500 11.500 3 9.800z')],
  'gun.railSniper': [f('M1 12l6-2h5v1h11v1.600H12V14H8.800L8 17.500H5.300l.700-3.500L1 16.500z'), f('M6.500 5.500h8.500v2.300H6.500z'), f('M9 7.800h2V10H9z'), { d: 'M18.500 13.500l-2 5' }, { d: 'M18.500 13.500l2 5' }],
  'gun.plasmaLauncher': [f('M1 7.500h11.500V16H1z'), f('M3.500 16.500h3.800V21H3.500z'), { d: 'M15.500 8.500c1.800 1.700 1.800 4.800 0 6.500' }, { d: 'M18.800 6c4 3.500 4 8 0 11.500' }],
  'gun.smg': [f('M2 7.500h3.500V6H16v1.500h5v2.300h-5V12h-2.500v8.500h-3.500V12H8.500l-1 5H4.300l.900-5H2z')],
  'gun.burstRifle': [f('M1 8h12v5H9l-1 5H5l.800-5H1z'), { d: 'M16 6.500h6' }, { d: 'M16 10.500h6' }, { d: 'M16 14.500h6' }],
  'gun.beamGun': [f('M1 8h8l4 3.500-4 3.500H7.700l-1 5H3.700l1-5H1z'), { d: 'M14.500 11.500h8.500' }, { d: 'M17 7.500l1.500 4-1.500 4' }, { d: 'M20.500 8.500l1 3-1 3' }],
  'gun.machineGun': [f('M1 7.500h4L6 6h9v1.500h8v2.300h-8V12H5L1 14z'), f('M6.500 13h7v6h-7z'), { d: 'M18.500 11l-2 9' }, { d: 'M18.500 11l2.500 9' }],
  // ── 應對（新手提示）：和場上的預警形狀同一個圖形 ──
  'act.leave': l(circle(12, 12, 5), 'M12 5V1.500l-2 2M12 1.500l2 2', 'M12 19v3.500l-2-2M12 22.500l2-2', 'M5 12H1.500l2-2M1.500 12l2 2', 'M19 12h3.500l-2-2M22.500 12l-2 2'),
  'act.jump': l('M2 15h20v6H2z', 'M12 12V2.500', 'M8 6.500l4-4 4 4'),
  'act.air': l('M2 20.500h20', 'M5 20l1.500-5L8 20', 'M10.500 20l1.500-5 1.500 5', 'M16 20l1.500-5 1.500 5', 'M12 11V2.500', 'M8.500 6L12 2.500 15.500 6'),
  'act.gap': l('M2 3h5v18H2z', 'M17 3h5v18h-5z', 'M10 5v2.500', 'M14 5v2.500', 'M10 11v2.500', 'M14 11v2.500', 'M10 17v2.500', 'M14 17v2.500'),
  'act.cover': l('M10.500 3h5v18h-5z', 'M1.500 6h5.500', 'M1.500 12h5.500', 'M1.500 18h5.500', circle(20, 12, 1.500)),
  'act.lane': l('M8 21.500V7.500H4.500L12 2l7.500 5.500H16v14', 'M9.500 15l2.500-2.500 2.500 2.500'),
  'act.sight': l(circle(4.500, 12, 2.500), 'M7.500 12h6', 'M15 4v16', 'M19 9.500v5'),
  'act.hold': l('M12 1.500l9 5.200v10.600L12 22.500l-9-5.200V6.700z', 'M7.500 12h9'),
  'act.focus': l('M12 2v5', 'M12 17v5', 'M2 12h5', 'M17 12h5', circle(12, 12, 6.500), circle(12, 12, 1)),
  // ── 介面 ──
  'ui.up': [f('M12 4l9 16H3z')],
  'ui.down': [f('M12 20l9-16H3z')],
  'ui.check': l('M3.500 12.500l6 6L20.500 6'),
  'ui.cross': l('M5 5l14 14', 'M19 5L5 19'),
  'ui.record': [f(circle(12, 12, 7))],
  'ui.play': [f('M6 3l15 9-15 9z')],
  'ui.dash': l('M3 5l7 7-7 7', 'M11 5l7 7-7 7', 'M21.500 6v12'),
  'ui.jet': l('M8.500 2.500h7V10l2.500 4H6l2.500-4z', 'M9 17.500l3 4.500 3-4.500'),
  'ui.grapple': l('M2.500 21.500l9-9', 'M8.500 6.500c4-4.500 9.500-4 12 0-3.500-.500-5.500.700-5.500 3', 'M17.500 15.500c4.500-4 4-9.500 0-12'),
};

export const SUPPORT_ICON_IDS = Object.keys(SUPPORT_ICONS) as SupportIconId[];
export const ICON_IDS = [...(Object.keys(ICONS) as OwnIcon[]), ...SUPPORT_ICON_IDS] as readonly IconId[];
/** 資料欄位的字串是不是這套圖示。 */
export const isIconId = (id: string): id is IconId => id in ICONS || id in SUPPORT_ICONS;
const isSupport = (id: IconId): id is SupportIconId => id in SUPPORT_ICONS;

/** 建立圖示；title 省略 = 裝飾（旁邊已經有文字）。大小由 CSS 決定（預設 1em）。 */
export function icon(id: IconId, title?: string): SVGSVGElement {
  const el = svg('svg', { viewBox: '0 0 24 24', class: 'sw-icon', 'data-icon': id, ...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': 'true' }) });
  if (isSupport(id)) {
    for (const p of SUPPORT_ICONS[id]) el.append(svg('path', p.k === 'f' ? { d: p.d, fill: 'currentColor' } : { d: p.d, fill: 'none', stroke: p.k === 'h' ? 'var(--sw-sicon-hole, #10141a)' : 'currentColor', 'stroke-width': String(p.w) }));
    return el;
  }
  for (const p of ICONS[id as OwnIcon]) el.append(svg('path', { d: p.d, fill: p.fill ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': String(p.fill ? 0.6 : ICON_STROKE), 'stroke-linejoin': 'miter', 'stroke-linecap': 'square' }));
  return el;
}

/** 只在 id 改變時換圖（HUD 每畫面呼叫）。null = 清空。 */
export class IconView {
  private last: IconId | null = null;
  constructor(readonly el: HTMLElement) {}
  set(id: IconId | null): void {
    if (id === this.last) return;
    this.last = id;
    if (id) this.el.replaceChildren(icon(id));
    else this.el.replaceChildren();
  }
}

/** 比較的差值：方向用上／下三角圖示（字串裡不放符號），數字照寫；只在內容改變時寫 DOM。 */
export class DeltaSlot {
  private last: string | null = null;
  constructor(readonly el: HTMLElement) {}
  set(text: string, dir: 1 | -1 | 0 = 0): void {
    const key = `${dir}${text}`;
    if (key === this.last) return;
    this.last = key;
    if (dir) this.el.replaceChildren(icon(dir > 0 ? 'ui.up' : 'ui.down', dir > 0 ? '較好 ' : '較差 '), text);
    else this.el.textContent = text;
  }
}

/** 元素與它的狀態：「電弧（感電）」前面各放一個圖示。 */
export const ELEMENT_STATUS: Readonly<Record<ElementId, StatusType>> = { thermal: 'burn', arc: 'shock', corrosive: 'corrode', cryo: 'chill' };
export function elementLine(id: ElementId, name: string, status: string): Node[] {
  return [icon(`el.${id}`), document.createTextNode(` ${name}　`), icon(`status.${ELEMENT_STATUS[id]}`), document.createTextNode(` ${status}`)];
}

/** 畫在 2D Canvas（任務地圖）：左上角 (x, y)、邊長 size，顏色用目前的 strokeStyle 與 fillStyle。 */
export function drawIcon(ctx: CanvasRenderingContext2D, id: Exclude<IconId, SupportIconId>, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / ICON_GRID, size / ICON_GRID);
  ctx.lineWidth = ICON_STROKE;
  for (const p of ICONS[id as OwnIcon]) {
    const path = new Path2D(p.d);
    if (p.fill) ctx.fill(path);
    else ctx.stroke(path);
  }
  ctx.restore();
}

/** 冷卻與充能：圖示外圍一圈晶紋刻度，依比例逐格亮起（只在跨過一格時寫 DOM）。 */
export class GlyphRing {
  readonly el: SVGSVGElement;
  private readonly cells: SVGPathElement[] = [];
  private lit = -1;

  constructor(readonly count = 12, className = 'sw-gring') {
    this.el = svg('svg', { viewBox: '0 0 40 40', class: className, 'aria-hidden': 'true' });
    const step = (Math.PI * 2) / count;
    const at = (a: number, r: number): string => `${(20 + Math.sin(a) * r).toFixed(2)} ${(20 - Math.cos(a) * r).toFixed(2)}`;
    for (let i = 0; i < count; i++) {
      const a = i * step + step * 0.14;
      const b = (i + 1) * step - step * 0.14;
      // 每三格一個短刻，像晶紋環。
      const tick = i % 3 === 0 ? `M${at((a + b) / 2, 18)}L${at((a + b) / 2, 14.5)}` : '';
      const p = svg('path', { d: `M${at(a, 18)}A18 18 0 0 1 ${at(b, 18)}${tick}`, class: 'sw-gring-cell' });
      this.cells.push(p);
      this.el.append(p);
    }
  }

  set(progress: number): void {
    const n = Math.max(0, Math.min(this.count, Math.floor((Number.isFinite(progress) ? progress : 0) * this.count + 1e-6)));
    if (n === this.lit) return;
    this.lit = n;
    this.cells.forEach((c, i) => c.classList.toggle('is-lit', i < n));
  }
}

/** 圖示放在晶紋環中央。 */
export const ringIcon = (ring: GlyphRing, id: IconId | HTMLElement): HTMLElement => h('span', { class: 'sw-gring-wrap' }, [ring.el, typeof id === 'string' ? icon(id) : id]);
