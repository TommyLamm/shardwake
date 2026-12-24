// 手雷本體的模型（M7-07）：每一型一個受光的深色本體加一個發光的部分，兩者的材質參數與地上的補給相同，不多一支著色器程式。
// 單位 m，中心在原點；畫面上比彈體半徑（0.09 m）大一些，飛行中才看得出輪廓。奇點沒有本體：黑球是特效（grenade.singularity.fly）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MATTER, type CombatRole, type MatterId } from '@/fx/language/VisualLanguage';

export interface GrenadeModel {
  body: THREE.BufferGeometry;
  glow: THREE.BufferGeometry;
  matter: MatterId;
  role: CombatRole;
}

type G = THREE.BufferGeometry;

/** 合併成非索引的幾何（只留 position、normal）。 */
function merge(parts: G[]): G {
  const list = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (g !== p) p.dispose();
    g.deleteAttribute('uv');
    return g;
  });
  const out = mergeGeometries(list)!;
  for (const g of list) g.dispose();
  out.computeVertexNormals();
  return out;
}

/** 有稜角的石塊：固定的起伏，不用亂數。 */
function rock(r: number): G {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 1 + 0.09 * Math.sin(x * 61 + y * 37) + 0.07 * Math.sin(z * 53 - y * 71);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  return g;
}

const RING = Math.PI / 2;

function frag(): GrenadeModel {
  const crack = (rx: number, rz: number): G => new THREE.TorusGeometry(0.129, 0.009, 4, 9, Math.PI * 1.7).rotateX(rx).rotateZ(rz);
  return { body: merge([rock(0.13), new THREE.CylinderGeometry(0.045, 0.055, 0.05, 6).translate(0, 0.14, 0)]), glow: merge([crack(0.3, 0.2), crack(1.5, 0.9), crack(0.8, 2.2)]), matter: 'stone', role: 'aegis' };
}

/** 三片懸浮的晶片圍著細芯；晶片之間的放電是特效（grenade.arc.fly）。 */
function arc(): GrenadeModel {
  const blades: G[] = [];
  const edges: G[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    blades.push(new THREE.OctahedronGeometry(0.1).scale(0.34, 1.5, 0.75).translate(0.11, 0, 0).rotateY(a));
    edges.push(new THREE.BoxGeometry(0.012, 0.2, 0.016).translate(0.15, 0, 0).rotateY(a));
  }
  return { body: merge(blades), glow: merge([...edges, new THREE.OctahedronGeometry(0.035).scale(1, 1.8, 1)]), matter: 'metal', role: 'arc' };
}

/** 直角晶柱交錯成一團。 */
function cryo(): GrenadeModel {
  const box = (w: number, h: number, x: number, y: number, z: number, rx: number, rz: number): G => new THREE.BoxGeometry(w, h, w).translate(x, y, z).rotateX(rx).rotateZ(rz);
  return {
    body: merge([box(0.1, 0.27, 0, 0, 0, 0, 0.2), box(0.085, 0.24, 0.02, 0, 0, RING, 0.1), box(0.085, 0.22, 0, 0.01, 0.02, 0.3, RING), box(0.06, 0.26, 0, 0, 0, 0.8, 0.8)]),
    glow: merge([new THREE.BoxGeometry(0.112, 0.03, 0.112).rotateZ(0.2), new THREE.BoxGeometry(0.02, 0.29, 0.02).rotateZ(0.2)]),
    matter: 'ice',
    role: 'cryo',
  };
}

/** 六角鑄塊與六根倒鉤；open = 黏住後張開、往下咬。 */
function sticky(open: boolean): GrenadeModel {
  const parts: G[] = [new THREE.CylinderGeometry(0.075, 0.1, 0.12, 6)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push(
      open
        ? merge([new THREE.BoxGeometry(0.13, 0.024, 0.03).rotateZ(-0.35).translate(0.145, 0.0, 0), new THREE.ConeGeometry(0.026, 0.12, 4).rotateZ(Math.PI).translate(0.2, -0.07, 0)]).rotateY(a)
        : new THREE.ConeGeometry(0.024, 0.13, 4).rotateZ(-0.5).translate(0.1, 0.05, 0).rotateY(a),
    );
  }
  return { body: merge(parts), glow: merge([new THREE.TorusGeometry(0.09, 0.012, 4, 6).rotateX(RING), new THREE.CylinderGeometry(0.035, 0.035, 0.02, 6).translate(0, 0.066, 0)]), matter: 'soot', role: 'thermal' };
}

export type GrenadeModelId = 'frag' | 'arc' | 'cryo' | 'sticky' | 'stickyOpen';
export const GRENADE_MODELS: Readonly<Record<GrenadeModelId, () => GrenadeModel>> = { frag, arc, cryo, sticky: () => sticky(false), stickyOpen: () => sticky(true) };

/** 拋物線上的小碎晶：深色的腰身加亮的兩個尖端，白石牆前也看得到。 */
export function shardBeads(): { body: G; glow: G } {
  return { body: new THREE.OctahedronGeometry(0.058).scale(1, 0.62, 1), glow: new THREE.OctahedronGeometry(0.036).scale(1, 2.5, 1) };
}

export const matterColor = (m: MatterId): THREE.Color => new THREE.Color(MATTER[m]).multiplyScalar(m === 'ice' ? 1 : 0.5);
