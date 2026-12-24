// 效能測試（M7-02）的統計、建議與可複製的文字（純函式）。
import { QUALITY_LEVELS, type QualityLevel } from '@/core/quality';
import { t } from '@/i18n';
import type { StringKey } from '@/i18n/zh-TW';

/** 一組時間（ms）的分布。 */
export interface Distribution {
  n: number;
  mean: number;
  p95: number;
  p99: number;
  max: number;
}

export interface SceneResult {
  id: string;
  name: string;
  fps: number;
  /** 畫面間隔。 */
  interval: Distribution;
  /** 主執行緒每畫面的時間。 */
  cpu: Distribution;
  /** GPU 時間；沒有計時器時為 null。 */
  gpu: Distribution | null;
  /** 同步量測（處理器加 GPU；只有沒有計時器時才錄）。 */
  sync: Distribution | null;
  /** 超過門檻（預設 50 ms）的畫面數。 */
  hitches: number;
  calls: number;
  triangles: number;
}

export interface BenchmarkResult {
  version: string;
  quality: QualityLevel;
  /** 玩家覆寫的項目（例如「渲染比例 85%」），沒有時為空。 */
  overrides: readonly string[];
  width: number;
  height: number;
  devicePixelRatio: number;
  /** 測試期間畫面尺寸改變過（結果不能直接比較）。 */
  resized: boolean;
  refreshHz: number;
  gpuName: string;
  scenes: readonly SceneResult[];
}

export function distribution(values: ArrayLike<number>, count = values.length): Distribution {
  if (count <= 0) return { n: 0, mean: 0, p95: 0, p99: 0, max: 0 };
  const s = Float64Array.from(values).slice(0, count).sort();
  const at = (p: number): number => s[Math.min(count - 1, Math.floor(p * count))]!;
  let sum = 0;
  for (const v of s) sum += v;
  return { n: count, mean: sum / count, p95: at(0.95), p99: at(0.99), max: s[count - 1]! };
}

/** 中位數（估計螢幕更新率用；不改動輸入）。 */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

export type AdviceKind = 'raise' | 'top' | 'keep' | 'lower' | 'floor' | 'cpu';

export interface Advice {
  kind: AdviceKind;
  /** 最重的場景占更新間隔的比例。 */
  ratio: number;
  scene: string;
  /** 建議換成的等級（raise、lower）。 */
  to: QualityLevel | null;
}

/** 依最重的場景給建議；規則的門檻在 BENCHMARK_CONFIG。 */
export function advise(r: BenchmarkResult, cfg: { raiseBelow: number; lowerAbove: number }): Advice | null {
  const frameMs = r.refreshHz > 0 ? 1000 / r.refreshHz : 0;
  let worst: SceneResult | null = null;
  let load = -1;
  for (const s of r.scenes) {
    const ms = (s.gpu ?? s.sync)?.mean ?? -1;
    if (ms > load) {
      load = ms;
      worst = s;
    }
  }
  if (!worst || load < 0 || !(frameMs > 0)) return null;
  const ratio = load / frameMs;
  const i = QUALITY_LEVELS.indexOf(r.quality);
  const base = { ratio, scene: worst.name, to: null };
  const slowCpu = r.scenes.reduce((a, b) => (b.cpu.mean > a.cpu.mean ? b : a));
  if (ratio <= cfg.lowerAbove && slowCpu.cpu.mean > frameMs * cfg.lowerAbove) return { ...base, kind: 'cpu', ratio: slowCpu.cpu.mean / frameMs, scene: slowCpu.name };
  if (ratio > cfg.lowerAbove) return i > 0 ? { ...base, kind: 'lower', to: QUALITY_LEVELS[i - 1]! } : { ...base, kind: 'floor' };
  if (ratio >= cfg.raiseBelow) return { ...base, kind: 'keep' };
  return i < QUALITY_LEVELS.length - 1 ? { ...base, kind: 'raise', to: QUALITY_LEVELS[i + 1]! } : { ...base, kind: 'top' };
}

export function qualityName(level: QualityLevel): string {
  return t(`option.${level}` as StringKey);
}

export function adviceText(r: BenchmarkResult, a: Advice): string {
  return t(`bench.advice.${a.kind}` as StringKey, {
    measure: t(r.scenes.some((s) => s.gpu) ? 'bench.measure.gpu' : 'bench.measure.sync'),
    percent: Math.round(a.ratio * 100),
    scene: a.scene,
    quality: qualityName(r.quality),
    to: a.to ? qualityName(a.to) : '',
  });
}

const ms = (v: number): string => v.toFixed(1);
const pair = (d: Distribution | null): string => (d ? `${ms(d.mean)} / ${ms(d.p99)}` : '—');

/** 結果卡與文字共用的欄位（字串）。 */
export function sceneCells(s: SceneResult): string[] {
  return [s.name, s.fps.toFixed(0), pair(s.gpu ?? s.sync), pair(s.cpu), ms(s.interval.max), String(s.hitches)];
}

export function tableHeader(r: BenchmarkResult): string[] {
  const synced = !r.scenes.some((s) => s.gpu);
  return [t('bench.col.scene'), 'FPS', t(synced ? 'bench.col.sync' : 'bench.col.gpu'), t('bench.col.cpu'), t('bench.col.max'), t('bench.col.hitches')];
}

/** 一行摘要：畫質｜繪製尺寸｜更新率｜像素比。 */
export function summaryLine(r: BenchmarkResult): string {
  return [
    t('bench.sum.quality', { quality: [qualityName(r.quality), ...r.overrides].join('、') }),
    t('bench.sum.draw', { size: `${r.width}×${r.height}` }),
    t('bench.sum.refresh', { hz: Math.round(r.refreshHz) }),
    t('bench.sum.ratio', { ratio: Number(r.devicePixelRatio.toFixed(3)) }),
  ].join('｜');
}

/** 顯示寬度：全形字算 2 格。 */
function cellWidth(text: string): number {
  let w = 0;
  for (const c of text) w += c.codePointAt(0)! > 0x2e7f ? 2 : 1;
  return w;
}

/** 「複製結果」的文字（純文字表格，等寬字型下對齊）。 */
export function formatReport(r: BenchmarkResult, advice: string | null): string {
  const rows = [tableHeader(r), ...r.scenes.map(sceneCells)];
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((x) => cellWidth(x[i]!))));
  const line = (cells: readonly string[]): string => cells.map((c, i) => c + ' '.repeat(widths[i]! - cellWidth(c))).join('  ').trimEnd();
  return [
    t('bench.text.title', { version: r.version }),
    summaryLine(r),
    `GPU ${r.gpuName}`,
    ...rows.map(line),
    ...(r.scenes.some((s) => s.sync) ? [t('bench.note.sync')] : []),
    ...(r.resized ? [t('bench.note.resized')] : []),
    ...(advice ? [t('bench.text.advice', { text: advice })] : []),
  ].join('\n');
}
