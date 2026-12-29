// 圖示總表（M7-20，開發用）：所有圖示在 16／24／48 px 各畫一次，淺色與深色底各一半。自動拍照用 window.__shardwakeVfx.icons()。
import { ELITE_AFFIXES } from '@/elites/EliteAffixes';
import { ELEMENTS } from '@/combat/DamagePipeline';
import { RARITIES } from '@/loot/tables/rarity';
import { WEAPON_TYPES } from '@/loot/tables/weaponTypes';
import { t, type StringKey } from '@/i18n';
import { GlyphRing, ICON_IDS, icon, ringIcon, type IconId } from '@/ui/icons';
import { RESPONSES } from '@/fx/language/VisualLanguage';
import { h } from '@/ui/dom';

const GROUPS: readonly (readonly [string, string])[] = [['el', '元素'], ['', '手雷與超載'], ['affix', '精英詞綴'], ['rarity', '稀有度'], ['obj', '任務目標'], ['status', '狀態'], ['gun', '槍種'], ['act', '應對提示'], ['ui', '介面']];
const SUPPORT: Record<string, string> = { frag: '破片', arc: '電弧', cryo: '低溫', singularity: '奇點', sticky: '黏著', timeslow: '時緩', overclock: '超頻', orbital: '軌道' };
const STATUS: Record<string, string> = { burn: '燃燒', corrode: '腐蝕', chill: '緩速', freeze: '凍結', shock: '感電', mark: '弱點標記' };

function label(id: IconId): string {
  const [g, k = ''] = id.split('.');
  if (g === 'el') return ELEMENTS[k as keyof typeof ELEMENTS].name;
  if (g === 'affix') return ELITE_AFFIXES[k as keyof typeof ELITE_AFFIXES].name;
  if (g === 'rarity') return RARITIES[k as keyof typeof RARITIES].name;
  if (g === 'gun') return WEAPON_TYPES[k as keyof typeof WEAPON_TYPES].name;
  if (g === 'act') return RESPONSES[k as keyof typeof RESPONSES].name;
  if (g === 'obj') return t(`mission.marker.${k}` as StringKey);
  if (g === 'status') return STATUS[k] ?? k;
  return SUPPORT[id] ?? k;
}

export function openIconSheet(): HTMLElement {
  const root = h('div', { attrs: { style: 'position:fixed;inset:0;z-index:99;overflow:auto;background:#14161b;color:#ece6d8;font:12px sans-serif;padding:14px;display:grid;gap:8px;align-content:start' } });
  for (const [prefix, title] of GROUPS) {
    const ids = ICON_IDS.filter((id) => (prefix ? id.startsWith(`${prefix}.`) : !id.includes('.')));
    const row = h('div', { attrs: { style: 'display:flex;flex-wrap:wrap;gap:6px;align-items:stretch' } }, [h('b', { attrs: { style: 'width:72px;align-self:center' }, text: title })]);
    ids.forEach((id) => {
      const cell = (bg: string, fg: string): HTMLElement =>
        h('div', { attrs: { style: `display:flex;gap:6px;align-items:end;padding:4px 5px;background:${bg};color:${fg};--sw-sicon-hole:${bg}` } }, [16, 24, 48].map((px) => {
          const el = icon(id);
          el.setAttribute('style', `width:${px}px;height:${px}px;display:block`);
          return el;
        }));
      row.append(h('div', { attrs: { style: 'text-align:center' } }, [cell('#23262d', '#ece6d8'), h('div', { text: label(id), attrs: { style: 'padding-top:1px' } })]));
    });
    root.append(row);
  }
  const rings = h('div', { attrs: { style: 'display:flex;gap:14px;align-items:center;--s:1px;--sw-hud-dim:#c6bfb0' } }, [h('b', { attrs: { style: 'width:72px' }, text: '晶紋環' })]);
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    const ring = new GlyphRing();
    ring.set(v);
    const el = ringIcon(ring, 'ui.dash');
    el.setAttribute('style', 'width:44px;height:44px');
    rings.append(el, h('span', { text: `${v * 100}%` }));
  }
  root.append(rings);
  document.body.append(root);
  return root;
}
