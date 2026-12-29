// 特效的貼圖（M7-06）：四張序列圖放在同一個陣列貼圖、噪聲圖與晶紋圖集。
// - 序列圖在開機完成之後才由 textureWorker 分段生成，最多佔一半的 Worker，而且排在關卡貼圖之後，所以不影響開機與換關。
// - 順序：噪聲與晶紋（所有圖層都用，約 1 s 後就有）→ 四張序列圖。
// - 還沒好之前煙火圖層不畫（其他圖層照常），畫面不會出現空白的面片；切換畫質時先沿用舊的，全部好了才換。
// - 一個畫面只上傳一層。
import * as THREE from 'three';
import type { QualityLevel } from '@/core/quality';
import { GLYPH_TEXTURE } from '@/fx/glyphTexture';
import { NOISE_SIZE, placeFrames, SHEET_FRAMES, SHEET_IDS, type SheetJob } from '@/fx/vfx/sheets';
import { VFX_SHEET_SIZE } from '@/fx/vfx/VfxConfig';
import { GLYPH_ATLAS, glyphAtlas } from '@/world/glyphs';

/** 一次交給 Worker 幾格（約 0.1–0.4 s）。 */
const FRAMES_PER_JOB = 8;

export interface SheetSource {
  generateSheet(job: Readonly<SheetJob>): Promise<Uint8Array>;
}

/** 含 mipmap 的位元組數。 */
export function vfxTextureBytes(size: number): number {
  const mip = 4 / 3;
  return Math.round((size * size * 4 * SHEET_IDS.length + NOISE_SIZE * NOISE_SIZE * 4) * mip + GLYPH_ATLAS.size * GLYPH_ATLAS.size * mip);
}

export class VfxTextures {
  readonly sheets: { value: THREE.DataArrayTexture };
  readonly noise: { value: THREE.DataTexture };
  readonly glyph: { value: THREE.DataTexture };
  /** 序列圖可以用了。 */
  ready = false;
  size = 0;
  /** 最近一次生成花了多久（ms，背景時間）。 */
  ms = 0;
  private wanted = 0;
  private job: Promise<void> = Promise.resolve();
  private pending: THREE.DataArrayTexture | null = null;
  private layer = 0;
  /** 剛換上、還沒上傳的噪聲與晶紋（M7-08：不等第一個特效畫出來才上傳，戰鬥中不會多一次上傳，換關前後的貼圖數也一致）。 */
  private fresh: THREE.DataTexture[] = [];
  private stale: THREE.DataArrayTexture | null = null;
  private disposed = false;

  constructor(private readonly source: SheetSource) {
    this.sheets = { value: arrayTexture(new Uint8Array(4 * SHEET_IDS.length), 1) };
    this.sheets.value.needsUpdate = true;
    // 1 × 1 的替代貼圖：噪聲要算約 0.5 s、晶紋約 30 ms，開機之後才做。
    this.noise = { value: noiseTexture(new Uint8Array([128, 0, 128, 128]), 1) };
    this.glyph = { value: glyphTexture(new Uint8Array(1), 1) };
  }

  /** 要這個畫質的序列圖；已經在做或已經有就不重做。 */
  request(q: QualityLevel): Promise<void> {
    const size = VFX_SHEET_SIZE[q];
    if (this.wanted === size) return this.job;
    this.wanted = size;
    this.job = this.job.then(() => this.generate(size)).catch((err: unknown) => {
      if (!this.disposed) console.warn('[shardwake] 特效序列圖生成失敗', err);
      if (this.wanted === size) this.wanted = 0;
    });
    return this.job;
  }

  private async generate(size: number): Promise<void> {
    if (this.wanted !== size || this.size === size) return;
    const t0 = performance.now();
    if (this.noise.value.image.width === 1) {
      const atlas = await this.source.generateSheet({ sheet: 'noise', size: NOISE_SIZE, from: 0, count: 1 });
      if (this.disposed) return;
      swap(this.noise, noiseTexture(atlas, NOISE_SIZE));
      swap(this.glyph, glyphTexture(glyphAtlas(), GLYPH_ATLAS.size));
      GLYPH_TEXTURE.value = this.glyph.value;
      this.fresh = [this.noise.value, this.glyph.value];
    }
    const layerBytes = size * size * 4;
    const data = new Uint8Array(layerBytes * SHEET_IDS.length);
    for (let s = 0; s < SHEET_IDS.length; s++) {
      const layer = data.subarray(s * layerBytes, (s + 1) * layerBytes);
      const parts: Promise<void>[] = [];
      for (let from = 0; from < SHEET_FRAMES; from += FRAMES_PER_JOB)
        parts.push(this.source.generateSheet({ sheet: SHEET_IDS[s]!, size, from, count: FRAMES_PER_JOB }).then((frames) => placeFrames(layer, size, from, frames)));
      await Promise.all(parts);
      // 又換了畫質：這一份不要了（最多浪費一張）。
      if (this.wanted !== size || this.disposed) return;
    }
    this.ms = performance.now() - t0;
    this.pending = arrayTexture(data, size);
    this.layer = 0;
    await new Promise<void>((done) => (this.uploaded = done));
  }

  private uploaded: (() => void) | null = null;

  /** 每畫面最多上傳一層；全部上傳完才換上。 */
  upload(renderer: THREE.WebGLRenderer): void {
    if (this.stale) {
      this.stale.dispose();
      this.stale = null;
    }
    const next = this.fresh.pop();
    if (next) {
      renderer.initTexture(next);
      return;
    }
    const t = this.pending;
    if (!t) return;
    t.addLayerUpdate(this.layer++);
    // 最後一層才建立 mipmap。
    t.needsUpdate = true;
    renderer.initTexture(t);
    if (this.layer < SHEET_IDS.length) return;
    this.pending = null;
    this.stale = this.sheets.value;
    this.sheets.value = t;
    this.size = t.image.width;
    this.ready = true;
    this.uploaded?.();
    this.uploaded = null;
  }

  /** WebGL 環境恢復後整張重傳。 */
  contextRestored(): void {
    for (const t of [this.sheets.value, this.noise.value, this.glyph.value]) t.needsUpdate = true;
  }

  get mib(): number {
    return this.bytes / 1024 / 1024;
  }

  get bytes(): number {
    return vfxTextureBytes(this.size || 1);
  }

  dispose(): void {
    this.disposed = true;
    this.wanted = 0;
    for (const t of [this.sheets.value, this.noise.value, this.glyph.value, this.pending]) t?.dispose();
  }
}

function swap(slot: { value: THREE.DataTexture }, next: THREE.DataTexture): void {
  slot.value.dispose();
  slot.value = next;
}

function noiseTexture(data: Uint8Array, size: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.name = 'vfx:noise';
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return mip(t);
}

function glyphTexture(data: Uint8Array, size: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, size, size, THREE.RedFormat, THREE.UnsignedByteType);
  t.name = 'vfx:glyph';
  return mip(t);
}

function mip<T extends THREE.Texture>(t: T): T {
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function arrayTexture(data: Uint8Array, size: number): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(data as Uint8Array<ArrayBuffer>, size, size, SHEET_IDS.length);
  t.name = 'vfx:sheets';
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = size > 1;
  return t;
}
