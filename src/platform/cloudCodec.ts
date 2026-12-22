// 雲端存檔的資料表示與檢查（M5-05）。
//
// 雲端的 data 是 JSON 物件，最多 64 KiB。背包、倉庫、軍需官全滿的存檔約 200 KiB，所以上傳前以 gzip 壓縮再轉 base64：
//   { codec: 'gzip+base64', format, bytes, z }   format = 存檔格式、bytes = 解開後的大小、z = 壓縮後的內容
// 這只是傳輸用的表示：解開後就是本機存檔的 JSON（格式號仍由存檔的 format 決定，與 manifest 的 writeFormat 相同）。
// gzip 自帶 CRC32，內容損毀時解壓縮會失敗。瀏覽器沒有 CompressionStream 時，放得下就直接放未壓縮的存檔物件。
//
// 讀回來的內容經過和「匯入存檔」相同的檢查（parseSave：驗證、遷移、清理）；較新的格式、損毀、過大都只回報，不碰本機存檔。
import { CLOUD_MAX_BYTES, CLOUD_MAX_RAW_BYTES } from '@/platform/config';
import { cloneJson, isJsonObject, type JsonObject } from '@/save/migrations';
import { parseProgression } from '@/progression/save';
import { READABLE_SAVE_FORMATS, SAVE_FORMAT, parseSave, utf8Bytes, type SaveData } from '@/save/schema';
import { decodeBase64Bytes, encodeBase64Bytes } from '@/platform/base64';

export const CLOUD_CODEC = 'gzip+base64';

async function pipe(bytes: Uint8Array, stream: { readable: ReadableStream; writable: WritableStream }, max: number): Promise<Uint8Array> {
  const reader = (new Blob([bytes as BlobPart]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, Uint8Array>) as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new Error('解壓縮後的內容過大');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

export type EncodeResult = { ok: true; data: JsonObject; bytes: number } | { ok: false; bytes: number };

/** 存檔 JSON → 雲端的 data；超過平台上限時 ok: false（呼叫端停止上傳並回報，不刪減玩家資料）。 */
export async function encodeCloudSave(json: string, max = CLOUD_MAX_BYTES): Promise<EncodeResult> {
  let data: JsonObject;
  if (typeof CompressionStream === 'function') {
    const raw = new TextEncoder().encode(json);
    const packed = await pipe(raw, new CompressionStream('gzip'), Number.POSITIVE_INFINITY);
    data = { codec: CLOUD_CODEC, format: SAVE_FORMAT, bytes: raw.byteLength, z: encodeBase64Bytes(packed) };
  } else data = JSON.parse(json) as JsonObject;
  const bytes = utf8Bytes(JSON.stringify(data));
  return bytes <= max ? { ok: true, data, bytes } : { ok: false, bytes };
}

/** 存檔的摘要：選擇要保留哪一份時顯示。 */
export interface SaveSummary {
  level: number;
  playTime: number;
  deepest: number;
  /** 最後存檔時間（ms；不明時 null）。 */
  savedAt: number | null;
  items: number;
  /** 有沒有值得保留的進度（全新的存檔 = false）。 */
  hasProgress: boolean;
  /** 建立時間：同一份進度在不同裝置上相同，用來判斷兩份存檔是不是同一條進度。 */
  createdAt: number;
}

export function summarize(d: Readonly<SaveData>, savedAt: number | null): SaveSummary {
  const p = parseProgression(d.progression, d.missions?.xp ?? 0).state;
  const items = d.inventory.length + d.stash.length + d.equipped.weapons.filter((w) => w !== null).length + Object.values(d.equipped.modules).filter((m) => m !== null).length + d.preserved.items.length + d.preserved.stash.length;
  const m = d.missions;
  const hasProgress =
    items > 0 ||
    p.level > 1 ||
    p.xp > 0 ||
    (d.currencies.credits ?? 0) > 0 ||
    (d.currencies.shards ?? 0) > 0 ||
    d.endgame.delve.deepest > 0 ||
    (m !== null && m.completed + m.failed > 0) ||
    Object.values(d.bosses).some((b) => b.attempts > 0) ||
    d.profile.playTime >= 300;
  return { level: p.level, playTime: d.profile.playTime, deepest: d.endgame.delve.deepest, savedAt, items, hasProgress, createdAt: d.profile.createdAt };
}

export type DecodeResult =
  | { kind: 'ok'; json: string; summary: SaveSummary }
  /** 較新的格式或不認得的表示方式（browser：瀏覽器不能解壓縮）：不讀取也不覆寫。 */
  | { kind: 'newer'; reason: 'format' | 'browser' }
  | { kind: 'invalid'; error: string };

/** 檢查存檔 JSON（與匯入相同的驗證）並取得摘要。 */
export function inspectSave(json: string): DecodeResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { kind: 'invalid', error: '不是有效的 JSON' };
  }
  const r = parseSave(raw);
  if (r.kind === 'newer') return { kind: 'newer', reason: 'format' };
  if (r.kind === 'invalid') return { kind: 'invalid', error: r.error };
  return { kind: 'ok', json, summary: summarize(r.data, r.meta.savedAt ?? null) };
}

/** 雲端的 data 與 formatVersion → 存檔 JSON；永遠不丟例外。 */
export async function decodeCloudSave(data: unknown, formatVersion: number): Promise<DecodeResult> {
  if (!READABLE_SAVE_FORMATS.includes(formatVersion)) return formatVersion > SAVE_FORMAT ? { kind: 'newer', reason: 'format' } : { kind: 'invalid', error: `不支援的存檔格式 ${formatVersion}` };
  if (!isJsonObject(data)) return { kind: 'invalid', error: '雲端存檔不是物件' };
  if (data.codec === undefined) return inspectSave(JSON.stringify(data));
  if (data.codec !== CLOUD_CODEC) return { kind: 'newer', reason: 'format' };
  if (typeof data.z !== 'string') return { kind: 'invalid', error: '雲端存檔沒有內容' };
  if (typeof DecompressionStream !== 'function') return { kind: 'newer', reason: 'browser' };
  try {
    const raw = await pipe(decodeBase64Bytes(data.z), new DecompressionStream('gzip'), CLOUD_MAX_RAW_BYTES);
    return inspectSave(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch (err) {
    return { kind: 'invalid', error: `無法解壓縮（${err instanceof Error ? err.message : String(err)}）` };
  }
}

/** 欄位順序固定的 JSON（比對內容用）。 */
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (isJsonObject(x))
    return `{${Object.keys(x)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(x[k])}`)
      .join(',')}}`;
  return JSON.stringify(x);
}

/**
 * 進度的指紋：內容相同 → 相同。不含存檔時間、遊戲版本、遊玩時間、備彈與手上的武器欄
 * （只改變這些不算新的進度，不會單獨觸發上傳或衝突）。
 */
export function progressHash(json: string): string {
  const s = cloneJson(JSON.parse(json) as JsonObject);
  delete s.savedAt;
  delete s.gameVersion;
  delete s.ammo;
  if (isJsonObject(s.profile)) delete s.profile.playTime;
  if (isJsonObject(s.equipped)) delete s.equipped.activeSlot;
  const text = stable(s);
  // cyrb53：53 位元，只用來偵測變更，不是安全用途。
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}.${text.length.toString(36)}`;
}
