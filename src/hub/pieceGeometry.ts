// 把遺跡構件烘成「一個帶頂點色的網格＋一個發光的網格」（M7-13）：錨點站裡會隨進度出現、會動的東西用，
// 不經過關卡裝飾（RuinDecor），所以可以各自顯示或隱藏，也不多佔關卡材質。
import * as THREE from 'three';
import { buildRuin } from '@/world/ruins/catalog';
import type { RuinParams } from '@/world/ruins/kit';
import type { RuinSlot } from '@/world/ruins/mesh';

/** 各材質槽的顏色（sRGB；受光面的底色守 Bloom 閾值的 70%）。 */
const SLOT_COLORS: Readonly<Partial<Record<RuinSlot, number>>> = { stone: 0x8f8472, core: 0xb0a591, brass: 0xa9834e, steel: 0x5a4f42, plate: 0x84796a, shade: 0x2b2926, ice: 0x8f6a46, leaf: 0x7da04e, snow: 0xb9a887 };

export interface PieceGeometry {
  lit: THREE.BufferGeometry;
  /** molten、lamp 槽；沒有時是 null。 */
  glow: THREE.BufferGeometry | null;
}

export function pieceGeometry(kind: string, params: RuinParams = {}, colors: Readonly<Partial<Record<RuinSlot, number>>> = {}): PieceGeometry {
  const piece = buildRuin({ kind, params, seed: 5, theme: 'station' }, { detail: 2, density: 1 });
  const c = new THREE.Color();
  const pack = (glow: boolean): THREE.BufferGeometry | null => {
    const [pos, nor, col]: [number[], number[], number[]] = [[], [], []];
    for (const part of piece.parts) {
      if ((part.slot === 'molten' || part.slot === 'lamp') !== glow) continue;
      c.setHex(colors[part.slot] ?? SLOT_COLORS[part.slot] ?? 0x888888);
      for (const i of part.index) {
        pos.push(part.position[i * 3]!, part.position[i * 3 + 1]!, part.position[i * 3 + 2]!);
        nor.push(part.normal[i * 3]!, part.normal[i * 3 + 1]!, part.normal[i * 3 + 2]!);
        col.push(c.r, c.g, c.b);
      }
    }
    if (pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (!glow) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    return g;
  };
  return { lit: pack(false) ?? new THREE.BufferGeometry(), glow: pack(true) };
}
