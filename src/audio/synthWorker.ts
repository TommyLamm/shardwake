// 冷啟動只用一個暫時的 Worker。將合成好的單聲道樣本直接轉交主執行緒。
import { renderVariants } from '@/audio/synth';
import type { SoundDef } from '@/audio/SynthRecipes';

export interface SynthRequest {
  sounds: { id: string; def: SoundDef }[];
  sampleRate: number;
  loopCrossfade: number;
}
export interface SynthReply {
  samples: Float32Array[][];
  ms: number;
}

self.onmessage = ({ data }: MessageEvent<SynthRequest>) => {
  const start = performance.now();
  const samples = data.sounds.map(({ id, def }) => renderVariants(id, def, data.sampleRate, data.loopCrossfade));
  const reply: SynthReply = { samples, ms: performance.now() - start };
  self.postMessage(reply, { transfer: samples.flat().map((s) => s.buffer as ArrayBuffer) });
};
