// 貼圖生成工作的訊息格式與處理函式（M4-01）：Worker 與主執行緒備援共用（純函式，可在 Node 測試）。
import { generatePacked, type PatternSpec } from '@/world/patterns';

export interface TextureJobRequest {
  id: number;
  spec: PatternSpec;
  size: number;
  tileMeters: number;
  /** 是否另外輸出高度圖（M7-03 浮雕視差）。 */
  relief?: boolean;
}

export type TextureJobReply =
  | { id: number; ok: true; size: number; a: Uint8Array; b: Uint8Array | null; aLinear: boolean; hasGlow: boolean; h: Uint8Array | null; ms: number }
  | { id: number; ok: false; error: string };

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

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
