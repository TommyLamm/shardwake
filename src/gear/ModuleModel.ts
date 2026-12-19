// 地面模組的模型（M2-06）：幾個簡單的幾何體合併成一個頂點色網格（非索引，屬性與 M2-01 低細節槍模相同：
// position／normal／color），放進地面掉落物的 BatchedMesh，與地上的武器共用材質、一次 multi-draw。
// 剪影依模組欄區分：護盾 = 六角盾片、推進器 = 本體 + 兩個噴口、抓鉤 = 本體 + 鉤爪、手雷 = 球體 + 保險桿、超載核心 = 豎立的八面體 + 環；稀有度色出現在發光條上。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ModuleSlotId } from '@/gear/ModuleTables';
import { RARITIES, type RarityId } from '@/loot/tables/rarity';

/** 模組模型的配色（本體、邊框、模組欄的識別色）。 */
export const MODULE_MODEL_COLORS: Record<ModuleSlotId | 'body' | 'trim', string> = {
  body: '#2b3540',
  trim: '#596877',
  shield: '#5fc8ff',
  thruster: '#ff9a3c',
  grapple: '#7dff9a',
  grenade: '#ff7a4a',
  overdrive: '#b58cff',
};

/** 地面幾何的快取鍵。 */
export function moduleModelKey(slot: ModuleSlotId, rarity: RarityId): string {
  return `module:${slot}:${rarity}`;
}

const _c = new THREE.Color();

function part(g: THREE.BufferGeometry, color: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  if (ng !== g) g.dispose();
  ng.deleteAttribute('uv');
  ng.rotateX(rx);
  ng.rotateY(ry);
  ng.rotateZ(rz);
  ng.translate(x, y, z);
  _c.set(color);
  const n = ng.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = _c.r;
    colors[i * 3 + 1] = _c.g;
    colors[i * 3 + 2] = _c.b;
  }
  ng.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return ng;
}

/** 建立模組的地面幾何（約 0.2–0.3 m；GroundVisuals 會置中並放大）。 */
export function buildModuleGeometry(slot: ModuleSlotId, rarity: RarityId): THREE.BufferGeometry {
  const C = MODULE_MODEL_COLORS;
  const accent = RARITIES[rarity].color;
  const list: THREE.BufferGeometry[] = [];
  if (slot === 'shield') {
    // 六角盾片：深色底板 + 邊框 + 稀有度色的中央發光片。
    list.push(part(new THREE.CylinderGeometry(0.13, 0.13, 0.035, 6), C.body));
    list.push(part(new THREE.CylinderGeometry(0.145, 0.145, 0.02, 6), C.trim, 0, -0.012, 0));
    list.push(part(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 6), accent, 0, 0.022, 0));
    list.push(part(new THREE.BoxGeometry(0.03, 0.01, 0.2), C.shield, 0, 0.02, 0));
  } else if (slot === 'thruster') {
    // 推進器：方形本體 + 兩個噴口（識別色）+ 稀有度色的側條。
    list.push(part(new THREE.BoxGeometry(0.18, 0.07, 0.12), C.body));
    for (const x of [-0.05, 0.05]) {
      list.push(part(new THREE.CylinderGeometry(0.03, 0.04, 0.07, 8), C.trim, x, 0, -0.085, Math.PI / 2));
      list.push(part(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 8), C.thruster, x, 0, -0.123, Math.PI / 2));
    }
    list.push(part(new THREE.BoxGeometry(0.184, 0.018, 0.04), accent, 0, 0.03, 0.02));
  } else if (slot === 'grenade') {
    // 手雷：球體 + 上蓋與保險桿 + 稀有度色的腰環。
    list.push(part(new THREE.IcosahedronGeometry(0.085, 1), C.body));
    list.push(part(new THREE.CylinderGeometry(0.089, 0.089, 0.022, 10), accent));
    list.push(part(new THREE.CylinderGeometry(0.035, 0.04, 0.05, 8), C.trim, 0, 0.095, 0));
    list.push(part(new THREE.BoxGeometry(0.022, 0.012, 0.11), C.grenade, 0, 0.12, 0.04));
  } else if (slot === 'overdrive') {
    // 超載核心：豎立的八面體 + 稀有度色的環 + 上下托座。
    list.push(part(new THREE.OctahedronGeometry(0.075), C.overdrive));
    list.push(part(new THREE.TorusGeometry(0.11, 0.012, 5, 14), accent, 0, 0, 0, Math.PI / 2));
    list.push(part(new THREE.CylinderGeometry(0.04, 0.055, 0.03, 8), C.body, 0, -0.1, 0));
    list.push(part(new THREE.CylinderGeometry(0.055, 0.04, 0.03, 8), C.trim, 0, 0.1, 0));
  } else {
    // 抓鉤：圓柱本體 + 前端三爪 + 稀有度色的環。
    list.push(part(new THREE.CylinderGeometry(0.04, 0.045, 0.2, 8), C.body, 0, 0, 0, Math.PI / 2));
    list.push(part(new THREE.CylinderGeometry(0.048, 0.048, 0.025, 8), accent, 0, 0, -0.04, Math.PI / 2));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      list.push(part(new THREE.BoxGeometry(0.014, 0.014, 0.07), C.grapple, Math.cos(a) * 0.035, Math.sin(a) * 0.035, 0.125, 0, 0, a));
    }
    list.push(part(new THREE.BoxGeometry(0.05, 0.03, 0.05), C.trim, 0, -0.045, -0.02));
  }
  const merged = mergeGeometries(list, false) ?? new THREE.BufferGeometry();
  for (const g of list) g.dispose();
  return merged;
}
