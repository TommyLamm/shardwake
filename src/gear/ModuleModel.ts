// 地面模組的模型（M2-06）：幾個簡單的幾何體合併成一個頂點色網格（非索引，屬性與 M2-01 低細節槍模相同：
// position／normal／color），放進地面掉落物的 BatchedMesh，與地上的武器共用材質、一次 multi-draw。
// 剪影依模組欄區分：護盾 = 六角盾片、推進器 = 本體 + 兩個噴口、抓鉤 = 本體 + 鉤爪、稀有度色出現在發光條上。
// 手雷與超載核心再依種類區分（M7-07）：手雷 = 丟出去的那個本體，超載 = 與圖示相同的外形（日晷、三環、光矛）；顏色取角色色。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ModuleSlotId } from '@/gear/ModuleTables';
import { roleHex } from '@/fx/language/VisualLanguage';
import { GRENADE_MODELS, matterColor, type GrenadeModelId } from '@/fx/supportModels';
import { RARITIES, type RarityId } from '@/loot/tables/rarity';

/** 模組模型的配色（本體、邊框、模組欄的識別色）。 */
export const MODULE_MODEL_COLORS: Record<Exclude<ModuleSlotId, 'grenade' | 'overdrive'> | 'body' | 'trim', string> = {
  body: '#2b3540',
  trim: '#596877',
  shield: '#5fc8ff',
  thruster: '#ff9a3c',
  grapple: '#7dff9a',
};

/** 地面幾何的快取鍵。 */
export function moduleModelKey(slot: ModuleSlotId, rarity: RarityId, variant?: string): string {
  return variant ? `module:${slot}:${variant}:${rarity}` : `module:${slot}:${rarity}`;
}

const _c = new THREE.Color();

function part(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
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
export function buildModuleGeometry(slot: ModuleSlotId, rarity: RarityId, variant?: string): THREE.BufferGeometry {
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
    // 手雷：與飛行中的本體相同 + 稀有度色的底環。奇點 = 黑球與傾斜的吸積環。
    if (variant === 'singularity') {
      list.push(part(new THREE.IcosahedronGeometry(0.075, 1), '#050608'));
      list.push(part(new THREE.TorusGeometry(0.125, 0.014, 4, 16).scale(1, 1, 0.5), roleHex('aegis'), 0, 0, 0, Math.PI / 2 - 0.4));
    } else {
      const m = GRENADE_MODELS[(variant && variant in GRENADE_MODELS ? variant : 'frag') as GrenadeModelId]();
      list.push(part(m.body, matterColor(m.matter)), part(m.glow, roleHex(m.role)));
    }
    list.push(part(new THREE.TorusGeometry(0.1, 0.012, 4, 14), accent, 0, -0.17, 0, Math.PI / 2));
  } else if (slot === 'overdrive') {
    const ivory = roleHex('aegis');
    if (variant === 'timeslow') {
      // 日晷：斜放的圓盤、四個刻度與立起的指針。
      list.push(part(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 16), C.body));
      for (let i = 0; i < 4; i++) list.push(part(new THREE.BoxGeometry(0.02, 0.012, 0.05), ivory, 0, 0.018, 0.1).rotateY((i * Math.PI) / 2));
      list.push(part(new THREE.ConeGeometry(0.03, 0.15, 4), ivory, 0.03, 0.08, 0, 0, 0, -0.5));
    } else if (variant === 'orbital') {
      // 光矛插在落點環中央。
      list.push(part(new THREE.OctahedronGeometry(0.05).scale(0.7, 3.4, 0.7), ivory, 0, 0.03, 0));
      list.push(part(new THREE.TorusGeometry(0.12, 0.014, 4, 16), C.trim, 0, -0.1, 0, Math.PI / 2));
    } else {
      // 三圈逐漸張開的槍口環。
      for (let i = 0; i < 3; i++) list.push(part(new THREE.TorusGeometry(0.06 + i * 0.035, 0.012, 4, 14), ivory, 0, 0, -0.07 + i * 0.07));
      list.push(part(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 8), C.body, 0, 0, 0, Math.PI / 2));
    }
    list.push(part(new THREE.TorusGeometry(0.08, 0.012, 4, 14), accent, 0, -0.15, 0, Math.PI / 2));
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
