// 神軀的網格（M7-15）：用遺跡構件的工具（RuinMesh）一段一段做，每段綁一根骨頭（剛體，關節用肩甲、護臂與袖子遮住），
// 最後合併成一個 draw call。頂點格式與遠景（vistaMesh.ts）相同，多一個 aBone：x = 骨頭編號、y = 種類。
import { RuinMesh, type BakedPart, type RuinSlot } from '@/world/ruins/mesh';
import { VistaBuffer, encodeSurface } from '@/world/vista/vistaMesh';
import type { VistaPalette } from '@/world/vista/palette';

/** 骨頭（所有神軀共用；沒用到的保持原位）。 */
export const TITAN_BONES = ['root', 'chest', 'head', 'dial', 'dialIn', 'upperL', 'foreL', 'handL', 'upperR', 'foreR', 'handR', 'loose'] as const;
export type TitanBone = (typeof TITAN_BONES)[number];
export const TITAN_BONE_COUNT = TITAN_BONES.length;

/** 頂點的種類：0 平常；1–4 第幾批裂縫（血量每少 25% 多一批）；8 眼縫；9 星盤的刻度光。 */
export const TITAN_KIND = { body: 0, wound1: 1, wound2: 2, wound3: 3, wound4: 4, eye: 8, dial: 9 } as const;
export type TitanKind = keyof typeof TITAN_KIND;

export interface TitanMeshData {
  position: Float32Array;
  normal: Int8Array;
  uv: Float32Array;
  surf: Uint8Array;
  /** 每個頂點兩個 u8：骨頭、種類。 */
  bone: Uint8Array;
  index: Uint32Array;
  triangles: number;
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] as const;

export class TitanMeshBuilder {
  private readonly buf = new VistaBuffer('titan');
  private readonly tags: number[] = [];
  private readonly surfaces = new Map<RuinSlot, number[]>();

  constructor(private readonly palette: VistaPalette) {}

  private surface = (slot: RuinSlot): readonly number[] => {
    let s = this.surfaces.get(slot);
    if (!s) this.surfaces.set(slot, (s = encodeSurface(this.palette[slot] ?? this.palette.stone)));
    return s;
  };

  /** 加一段：fn 用神軀座標（公尺）畫。 */
  part(bone: TitanBone, fn: (m: RuinMesh) => void, kind: TitanKind = 'body'): void {
    const m = new RuinMesh();
    m.bare = true;
    m.eyeSlot = 'shade';
    fn(m);
    this.add(bone, m.bake(), IDENTITY, kind);
  }

  /** 加烘好的構件（m = 3×4 矩陣，列優先）。 */
  add(bone: TitanBone, parts: readonly BakedPart[], matrix: readonly number[], kind: TitanKind = 'body'): void {
    this.buf.add(parts, matrix, this.surface);
    let n = 0;
    for (const p of parts) n += p.position.length / 3;
    for (let i = 0; i < n; i++) this.tags.push(TITAN_BONES.indexOf(bone), TITAN_KIND[kind]);
  }

  build(): TitanMeshData {
    const b = this.buf.build();
    if (!b) throw new Error('神軀沒有任何面');
    return { position: b.position, normal: b.normal, uv: b.uv, surf: b.surf, bone: new Uint8Array(this.tags), index: b.index, triangles: b.index.length / 3 };
  }
}
