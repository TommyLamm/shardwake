// 貼圖生成工作的訊息格式與處理函式（M4-01）：Worker 與主執行緒備援共用（純函式，可在 Node 測試）。
import { sheetSteps, type SheetJob } from '@/fx/vfx/sheets';
import { generatePacked, type PatternSpec } from '@/world/patterns';

export interface TextureJobRequest {
  id: number;
  spec: PatternSpec;
  size: number;
  tileMeters: number;
  /** 是否另外輸出高度圖（M7-03 浮雕視差）。 */
  relief?: boolean;
}

/** 特效序列圖的一段（M7-06；純函式，和圖樣共用同一組 Worker）。 */
export interface SheetJobRequest {
  id: number;
  sheet: SheetJob;
}

export type SheetJobReply = { id: number; ok: true; frames: Uint8Array; ms: number } | { id: number; ok: false; error: string };

export type TextureJobReply =
  | { id: number; ok: true; size: number; a: Uint8Array; b: Uint8Array | null; aLinear: boolean; hasGlow: boolean; h: Uint8Array | null; ms: number }
  | { id: number; ok: false; error: string };

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** 處理一段序列圖（同步）。 */
export function handleSheetJob(req: SheetJobRequest): SheetJobReply {
  const t0 = now();
  try {
    const it = sheetSteps(req.sheet);
    for (;;) {
      const r = it.next();
      if (r.done) return { id: req.id, ok: true, frames: r.value, ms: now() - t0 };
    }
  } catch (err) {
    return { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 處理一個生成工作（同步）。 */
export function handleTextureJob(req: TextureJobRequest): TextureJobReply {
  const t0 = now();
  try {
    const px = generatePacked(req.spec, req.size, req.tileMeters, req.relief);
    return { id: req.id, ok: true, size: px.size, a: px.a, b: px.b, aLinear: px.aLinear, hasGlow: px.hasGlow, h: px.h ?? null, ms: now() - t0 };
  } catch (err) {
    return { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
