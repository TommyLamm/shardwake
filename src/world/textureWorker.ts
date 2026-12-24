// 程序貼圖 Worker（M4-01）：在背景執行緒生成打包像素，以可轉移的 ArrayBuffer 傳回（不使用 SharedArrayBuffer）。
// 由 world/TextureJobs.ts 以 `new Worker(new URL('./textureWorker.ts', import.meta.url), { type: 'module' })` 建立，
// Vite 打包成 assets/ 下的獨立檔案、以相對路徑載入（平台子目錄可用）。只依賴純函式模組 world/patterns.ts。
import { handleTextureJob, type TextureJobRequest } from '@/world/textureJob';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<TextureJobRequest>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

ctx.onmessage = (e) => {
  const reply = handleTextureJob(e.data);
  const transfer: Transferable[] = [];
  if (reply.ok) {
    transfer.push(reply.a.buffer as ArrayBuffer);
    if (reply.b) transfer.push(reply.b.buffer as ArrayBuffer);
    if (reply.h) transfer.push(reply.h.buffer as ArrayBuffer);
  }
  ctx.postMessage(reply, transfer);
};
