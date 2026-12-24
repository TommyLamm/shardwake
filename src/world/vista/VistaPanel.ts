// 調參面板「遠景」（M7-08）：構圖（主角距離與大小、配角、群眾、淨空）、外觀（燈火、霧化、粒子）、預覽（方位、任一天候與史詩天候）。
import type { ConfigSchema, DebugPanel } from '@/debug/DebugPanel';
import type { LookController } from '@/fx/Look';
import type { RenderFx } from '@/fx/RenderFx';
import { EPIC_LOOKS, EPIC_WEATHER } from '@/world/looks/variants';
import { VISTA_LOOK, type Vista } from '@/world/vista/Vista';
import { VISTA_CROWD } from '@/world/vista/compose';
import { VISTA_CONFIG, VISTA_MAINS, type VistaMainDef } from '@/world/vista/spec';

export const VISTA_CONFIG_PANEL: ConfigSchema<typeof VISTA_CONFIG> = {
  enabled: { label: '顯示遠景' },
  sizeScale: { label: '主角大小', min: 0.4, max: 2, step: 0.05, description: '1 = 計畫的視角大小（持環者 120 m、140 m 處）' },
  maxScale: { label: '放大上限', min: 1, max: 6, step: 0.1, description: '關卡很大時主角站得遠、跟著放大；這是上限' },
  missionLift: { label: '任務墊高', min: 0, max: 100, step: 1, description: '任務房間有 18–24 m 的牆：主角腳底多抬高幾公尺（140 m 處）' },
  gateShift: { label: '巨門側移', min: -40, max: 40, step: 1, description: '天穹廣場：往右挪幾公尺，讓出門上的斷拱' },
  viewBack: { label: '取景後退', min: 0, max: 60, step: 1 },
  minDistance: { label: '最近距離', min: 140, max: 500, step: 5 },
  clearance: { label: '離關卡', min: 20, max: 160, step: 2 },
  defaultHeading: { label: '預設方位', min: 0, max: 359, step: 1, description: '訓練場、錨點站、房間預覽；任務地圖看 Boss 的方向' },
  snapDeg: { label: '對準巨門', min: 0, max: 25, step: 1, description: '和 Boss 方向差幾度以內就對準廣場的巨門' },
  frontFan: { label: '前方淨空', min: 60, max: 120, step: 2, description: '度；扇形裡的東西不高過主角膝蓋' },
  crowd: { label: '群眾數量', min: 0, max: 2, step: 0.05 },
  reach: { label: '最遠距離', min: 400, max: 860, step: 10 },
  shells: { label: '晶格外殼', min: 0, max: 6, step: 1 },
  ships: { label: '運輸船', min: 0, max: 10, step: 1 },
  mainValue: { label: '主角亮度', min: 0.3, max: 1.2, step: 0.01, description: '低於戰鬥區，不搶戲' },
  mainSaturation: { label: '主角飽和度', min: 0, max: 1, step: 0.01 },
  epicGlow: { label: '史詩眼縫光', min: 0, max: 2, step: 0.05, description: '眼縫與晶紋只在史詩天候亮起' },
  motion: { label: '動態速度', min: 0, max: 4, step: 0.05, description: '星盤環與運輸船' },
};

export const VISTA_MAIN_PANEL: ConfigSchema<VistaMainDef> = {
  size: { label: '身高（m）', min: 40, max: 220, step: 1 },
  base: { label: '腳底高度', min: 0, max: 160, step: 1 },
};

export const VISTA_CROWD_PANEL: ConfigSchema<typeof VISTA_CROWD> = {
  count: { label: '棟數', min: 0, max: 120, step: 1, description: '高畫質；中、低依畫質減量' },
  margin: { label: '離關卡', min: 10, max: 160, step: 2 },
  depth: { label: '環帶深度', min: 60, max: 420, step: 10 },
  low: { label: '最矮', min: -20, max: 120, step: 1 },
  high: { label: '最高', min: 40, max: 320, step: 1 },
};

export const VISTA_LOOK_PANEL: ConfigSchema<typeof VISTA_LOOK> = {
  lamp: { label: '燈火', min: 0, max: 4, step: 0.05 },
  molten: { label: '熔流', min: 0, max: 4, step: 0.05 },
  seam: { label: '眼縫', min: 0, max: 6, step: 0.05 },
  ice: { label: '冰裡的光', min: 0, max: 3, step: 0.05 },
  planetLift: { label: '巨星抬高', min: 0, max: 40, step: 1, description: '度；任務地圖裡巨星跟著神像抬高' },
  hazeRef: { label: '霧化距離', min: 100, max: 1200, step: 10 },
  fadeStart: { label: '加速淡出', min: 100, max: 900, step: 10 },
  seaDrop: { label: '雲海深度', min: 20, max: 200, step: 1 },
  seaSoft: { label: '雲海柔和', min: 2, max: 80, step: 1 },
  moteBox: { label: '粒子範圍', min: 10, max: 80, step: 1 },
  moteLevel: { label: '粒子亮度', min: 0, max: 0.7, step: 0.01, description: '× Bloom 閾值' },
};

export interface VistaPanelOptions {
  vista: Vista;
  look: LookController;
  renderFx: Pick<RenderFx, 'invalidate'>;
}

export function bindVistaPanel(panel: DebugPanel, o: VistaPanelOptions): void {
  const { vista, look } = o;
  const rebuild = (): void => {
    vista.attach();
    look.setProfile(look.profileId, vista.heading);
    o.renderFx.invalidate();
  };
  const stat = {
    get info(): string {
      const s = vista.stats;
      return `${s.items}・${Math.round(s.triangles / 1000)}k・${s.draws} 批・${(s.composeMs + s.meshMs).toFixed(0)} ms`;
    },
  };
  const preview = { heading: -1, epic: '' };
  panel.bindConfig('遠景/構圖', VISTA_CONFIG, VISTA_CONFIG_PANEL, { onChange: rebuild });
  panel.bindConfig('遠景/構圖', stat, { info: { label: '件數・三角形・ms', readonly: true } });
  for (const [id, def] of Object.entries(VISTA_MAINS)) panel.bindConfig(`遠景/主角/${id}`, def, VISTA_MAIN_PANEL, { onChange: rebuild });
  panel.bindConfig('遠景/群眾', VISTA_CROWD, VISTA_CROWD_PANEL, { onChange: rebuild });
  panel.bindConfig('遠景/外觀', VISTA_LOOK, VISTA_LOOK_PANEL, { onChange: rebuild });
  panel.bindConfig('遠景/史詩天候', EPIC_WEATHER, { chance: { label: '出現率', min: 0, max: 1, step: 0.01, description: '下一張任務地圖起生效；由任務種子決定' } });
  const epics: Record<string, string> = { 依關卡: '' };
  for (const e of Object.values(EPIC_LOOKS)) epics[e.look.label] = e.look.id;
  panel.bindConfig(
    '遠景/史詩天候',
    preview,
    {
      epic: { label: '預覽', options: epics },
      heading: { label: '主角方位', min: -1, max: 359, step: 1, description: '−1 = 依關卡' },
    },
    {
      onChange: () => {
        vista.preview.heading = preview.heading < 0 ? null : preview.heading;
        vista.preview.epic = preview.epic !== '';
        vista.attach();
        look.setProfile(preview.epic || look.profileId, vista.heading);
        o.renderFx.invalidate();
      },
    },
  );
}
