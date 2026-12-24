// 調參面板「特效」（M7-06）：預算與數量的監看、工具箱與預算的數值、配方的即時修改與匯出。
// 配方：選一個 → 每個圖層的數字欄位各一個資料夾，改了立刻生效（下次播放）；匯出 = 複製成 JSON，貼回 src/fx/recipes/。
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { ConfigBinding, ConfigSchema, DebugPanel, ParamSpec } from '@/debug/DebugPanel';
import { VFX_BUDGET_PANEL, VFX_STYLE_PANEL } from '@/fx/vfx/VfxConfig';
import { LAYER_NAMES, layerKind, validateRecipe, VFX_PHASE_NAMES, VFX_PHASES, type VfxLayer, type VfxRecipe } from '@/fx/vfx/VfxRecipe';
import type { VfxLayerPool } from '@/fx/vfx/VfxPool';
import type { VfxSystem } from '@/fx/vfx/VfxSystem';

const LEVEL_NAMES = ['沒有刪減', '1 停掉 P3', '2 煙與碎片減半', '3 殘留提早淡出', '4 合併重複'] as const;
/** 欄位的範圍；沒列出的數字欄位用目前值的 0–4 倍。 */
const FIELD: Readonly<Record<string, ParamSpec>> = {
  at: { label: '出現 s', min: 0, max: 6, step: 0.01 },
  life: { label: '存在 s', min: 0.02, max: 10, step: 0.01 },
  glow: { label: '發光（閾值倍數）', min: 0, max: 6, step: 0.05 },
  alpha: { label: '不透明度', min: 0.02, max: 1, step: 0.01 },
  count: { label: '數量', min: 1, max: 64, step: 1 },
  width: { label: '寬 m', min: 0.005, max: 2, step: 0.005 },
};

type Flat = Record<string, number>;

/** 把圖層的數字欄位攤平成可以綁定的物件（[a, b] 拆成 a0、a1）；寫回時直接改圖層。 */
export function flattenLayer(layer: VfxLayer, onChange: () => void): { values: Flat; schema: ConfigSchema<Flat> } {
  const values: Flat = {};
  const schema: Record<string, ParamSpec> = {};
  const bind = (key: string, spec: ParamSpec, get: () => number, set: (v: number) => void): void => {
    Object.defineProperty(values, key, { enumerable: true, get, set: (v: number) => (set(v), onChange()) });
    schema[key] = spec;
  };
  const spec = (key: string, label: string, v: number): ParamSpec => {
    const f = FIELD[key];
    const span = Math.max(Math.abs(v) * 4, 1);
    return f ? { ...f, max: Math.max(f.max!, v) } : { label, min: v < 0 ? -span : 0, max: span, step: 0.01 };
  };
  const o = layer as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number') bind(k, spec(k, k, v), () => o[k] as number, (x) => void (o[k] = x));
    else if (Array.isArray(v)) v.forEach((n: number, i) => bind(`${k}${i}`, spec(k, `${k} ${v.length === 2 ? ['從', '到'][i] : 'xyz'[i]}`, n), () => v[i] as number, (x) => void (v[i] = x)));
  }
  return { values, schema: schema as ConfigSchema<Flat> };
}

export function bindVfxPanel(panel: DebugPanel, vfx: VfxSystem, legacy: readonly VfxLayerPool[]): GameSystem {
  // 密度在編譯配方時就套用，改了要重新編譯。
  panel.bindConfig('特效/工具箱', vfx.style, VFX_STYLE_PANEL, { onChange: () => vfx.invalidate() });
  panel.bindConfig('特效/預算', vfx.director.config, VFX_BUDGET_PANEL, { onChange: () => vfx.applyBudget() });

  const m = { budget: '', level: '', live: '', cut: '', layers: '', old: '', cpu: '', sheets: '' };
  const text = (label: string, description = ''): ParamSpec => ({ label, description, readonly: true });
  panel.bindConfig('特效/監看', m, {
    budget: text('填色量／預算', '畫面的幾倍（估計值）'),
    level: text('刪減'),
    live: text('P0／P1／P2／P3'),
    cut: text('被刪的次數', '擋下的 P3・提早淡出・合併・改用圖示・沒有句柄'),
    layers: { ...text('圖層實例'), params: { multiline: true, rows: 6 } },
    old: { ...text('舊特效'), params: { multiline: true, rows: 4 } },
    cpu: text('CPU ms'),
    sheets: text('序列圖'),
  });

  // ── 配方 ──
  const ids = vfx.list().map((r) => r.id);
  const originals = new Map<string, VfxRecipe>(vfx.list().map((r) => [r.id, r]));
  const pick = { id: ids[0] ?? '', status: '' };
  let layers: ConfigBinding[] = [];
  const recipe = (): VfxRecipe | undefined => vfx.list().find((r) => r.id === pick.id);
  const check = (): void => {
    const r = recipe();
    const issues = r ? validateRecipe(r) : [];
    pick.status = issues[0] ?? '合格';
  };
  const show = (): void => {
    for (const b of layers) b.dispose();
    layers = [];
    const source = recipe();
    if (!source) return;
    // 改的是副本，原始資料不動（「還原」用）。
    const copy = structuredClone(source);
    vfx.register([copy]);
    let n = 0;
    for (const p of VFX_PHASES)
      for (const l of copy.phases[p]?.layers ?? []) {
        const { values, schema } = flattenLayer(l, () => {
          vfx.invalidate(copy.id);
          check();
        });
        const title: Record<string, string> = { 圖層: `${VFX_PHASE_NAMES[p]}・${LAYER_NAMES[layerKind(l)]}` };
        const path = `特效/配方/圖層 ${++n}`;
        layers.push(panel.bindConfig(path, title, { 圖層: { readonly: true } }), panel.bindConfig(path, values, schema));
      }
    check();
  };
  if (ids.length > 0) {
    let shown = false;
    panel.bindConfig('特效/配方', pick, { id: { label: '配方', options: Object.fromEntries(vfx.list().map((r) => [r.name, r.id])) }, status: { label: '驗證', readonly: true } }, {
      onChange: (key) => {
        if (key === 'id') show();
      },
    });
    panel.bindButtons('特效/配方', [
      { title: '列出圖層', onClick: () => ((shown = true), show()) },
      { title: '匯出 JSON（複製）', onClick: () => void exportRecipe(recipe()) },
      { title: '還原', onClick: () => {
        const o = originals.get(pick.id);
        if (o) vfx.register([o]);
        if (shown) show();
      } },
    ]);
  }

  return {
    name: 'vfxMonitor',
    order: SystemOrder.debug,
    update() {
      if (!panel.isOpen) return;
      const d = vfx.director;
      const s = d.stats;
      m.budget = `${d.cost.toFixed(2)} / ${d.budget}`;
      m.level = LEVEL_NAMES[d.level];
      m.live = `${s.live.P0}／${s.live.P1}／${s.live.P2}／${s.live.P3}`;
      m.cut = `${s.blocked}・${s.fadedEarly}・${s.merged}・${s.suppressed}・${vfx.stats.dropped}`;
      m.layers = vfx.layers().map((l) => describe(l)).join('\n');
      m.old = legacy.map((l) => describe(l)).join('\n');
      m.cpu = vfx.stats.cpuMs.toFixed(3);
      const t = vfx.textures;
      m.sheets = `${t.ready ? '完成' : '生成中'}・${t.mib.toFixed(1)} MiB・${(t.ms / 1000).toFixed(1)} s`;
    },
  };
}

const describe = (l: VfxLayerPool): string => `${l.name} ${l.live()}／${l.capacity}${l.overwritten > 0 ? ` 覆蓋 ${l.overwritten}` : ''}`;

async function exportRecipe(r: VfxRecipe | undefined): Promise<void> {
  if (!r) return;
  const json = JSON.stringify(r, null, 2);
  console.info(`[shardwake] 特效配方 ${r.id}\n${json}`);
  // 跨來源 iframe 可能不准寫剪貼簿；主控台一定有。
  await navigator.clipboard?.writeText(json).catch(() => undefined);
}
