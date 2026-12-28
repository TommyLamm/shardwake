// 靶標外觀（M1-12）：全部程序生成。每個靶標 = 一個受光本體網格（合併幾何、每個靶標自己的材質複本，命中時改 emissive 閃光；
// M2-00 起閃光顏色跟著色調檔，晴空為飽和的黃色，深色本體在白牆與天空前輪廓清楚）
// + 一個發光細節網格（共用 MaterialLibrary.glowMaterial，弱點用橘色標示）。同種靶標共用幾何；材質參數相同，
// 只會編譯一次著色器（MeshStandardMaterial + MeshBasicMaterial，載入預熱時已在場景中）。
// 敵方能量球沿用 M1-11 的 PlasmaBolts（同一個著色器），一個 draw call。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { DamageStatusView } from '@/combat/Damage';
import type { DefensePools } from '@/combat/DamagePipeline';
import { roleHex } from '@/fx/language/VisualLanguage';
import { PlasmaBolts } from '@/fx/PlasmaBolts';
import { calibratedGlow } from '@/world/LookProfile';

/** 提供共用發光材質（MaterialLibrary 實作）。 */
export interface GlowProvider {
  glowMaterial(color: number, intensity: number): THREE.MeshBasicMaterial;
}

export interface TargetVisualStyle {
  bodyColor: number;
  bodyRoughness: number;
  bodyMetalness: number;
  droneColor: number;
  /** 弱點（頭部環、無人機核心）的發光色與強度。 */
  critGlow: number;
  critGlowIntensity: number;
  /** 一般發光細節（胸口、基座、旋翼環）。 */
  trimGlow: number;
  trimGlowIntensity: number;
  railGlow: number;
  railGlowIntensity: number;
  /** 能量球：顏色、強度、發光半徑（m）、拖尾長度（m）。 */
  boltColor: number;
  boltIntensity: number;
  boltGlowRadius: number;
  boltTrail: number;
  /** 防禦層（M2-02）：護盾外殼（發光環，藍）、裝甲板（受光，黃）、層條（發光）。 */
  shieldGlow: number;
  shieldGlowIntensity: number;
  armorColor: number;
  armorGlow: number;
  armorGlowIntensity: number;
  hullGlow: number;
  hullGlowIntensity: number;
  barBackColor: number;
  /** 狀態染色（本體顏色往這些顏色靠；受光顏色，保持暗色，不會被 Bloom 抓到）與最大比例。 */
  burnTint: number;
  corrodeTint: number;
  chillTint: number;
  frozenTint: number;
  markTint: number;
  tintStrength: number;
}

export const TARGET_VISUAL_STYLE: TargetVisualStyle = {
  // M7-13：木頭人身上釘鐵片；細節是漆上去的象牙白。
  bodyColor: 0x8a6238,
  bodyRoughness: 0.8,
  bodyMetalness: 0.08,
  // M7-14：訓練無人機也是木頭釘的（和監序的黑石機械一眼分得出來）。
  droneColor: 0x7d5a35,
  critGlow: 0xffc24a,
  critGlowIntensity: 2.6,
  trimGlow: 0xffe9c4,
  trimGlowIntensity: 0.62,
  railGlow: 0xc99a58,
  railGlowIntensity: 0.7,
  boltColor: roleHex('threat'),
  boltIntensity: 2.4,
  boltGlowRadius: 0.42,
  boltTrail: 3.2,
  shieldGlow: roleHex('shield'),
  shieldGlowIntensity: calibratedGlow(roleHex('shield')),
  armorColor: 0x9a7420,
  armorGlow: roleHex('armor'),
  armorGlowIntensity: calibratedGlow(roleHex('armor')),
  hullGlow: 0xf2f7ff,
  hullGlowIntensity: calibratedGlow(0xf2f7ff),
  barBackColor: 0x10141c,
  burnTint: 0x6a1e0e,
  corrodeTint: 0x2f4a0c,
  chillTint: 0x5a8aa0,
  frozenTint: 0x9ccfe0,
  markTint: 0x7a2a5a,
  tintStrength: 0.75,
};

/** 防禦層假人的外觀（護盾環、裝甲板、三條層條）。 */
export interface DefenseView {
  readonly shield: THREE.Mesh;
  readonly armor: THREE.Group;
  readonly bars: THREE.Group;
  readonly shieldFill: THREE.Mesh;
  readonly armorFill: THREE.Mesh;
  readonly hullFill: THREE.Mesh;
}

/** 層條寬度（m）。 */
const BAR_WIDTH = 0.9;
const BAR_HEIGHT = 0.07;
const _c = new THREE.Color();
const _c2 = new THREE.Color();

/** 假人的尺寸（受擊碰撞體也用這組數字，外觀與命中範圍一致）。 */
export const DUMMY_SHAPE = {
  /** 軀幹膠囊：半徑、中段長度、中心高度。 */
  torsoRadius: 0.28,
  torsoLength: 0.54,
  torsoY: 0.9,
  /** 頭：半徑、中心高度。 */
  headRadius: 0.16,
  headY: 1.62,
  /** 移動靶的滑台高度。 */
  sledHeight: 0.12,
  /** 中心（範圍傷害、近戰）高度。 */
  centerY: 1.0,
} as const;

/** 無人機的尺寸（本體球、核心球的半徑與前方偏移）。 */
export const DRONE_SHAPE = {
  bodyRadius: 0.46,
  coreRadius: 0.24,
  coreOffset: 0.4,
} as const;

export interface DummyView {
  readonly group: THREE.Group;
  readonly body: THREE.Mesh;
  readonly glow: THREE.Mesh;
  readonly material: THREE.MeshStandardMaterial;
  /** 本體原色（狀態染色的起點）。 */
  readonly baseColor: number;
  /** 狀態染色用的樣式。 */
  readonly style: TargetVisualStyle;
  /** 防禦層外觀（M2-02；只有防禦層假人）。 */
  defense: DefenseView | null;
}

export type DroneView = DummyView;

function place(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  if (rx || ry || rz) g.rotateX(rx).rotateY(ry).rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

/** 假人的配色（M7-13：木頭與釘上去的鐵片）：頂點色，乘在材質底色上。 */
const WOOD: readonly [number, number, number] = [1, 1, 1];
const IRON: readonly [number, number, number] = [0.5, 0.56, 0.64];
const STRAW: readonly [number, number, number] = [1.35, 1.36, 1.3];
const RAG: readonly [number, number, number] = [1.7, 2.0, 2.3];
function paint(g: THREE.BufferGeometry, c: readonly [number, number, number]): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** 沒有索引的幾何補上索引（才能和其他幾何合併）。 */
function asIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
}

function merge(parts: THREE.BufferGeometry[], name: string): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error(`TargetVisuals：無法合併 ${name}`);
  merged.name = name;
  merged.computeBoundingSphere();
  for (const p of parts) p.dispose();
  return merged;
}

/** 假人本體（腳底為原點，正面 +Z）；sled = 移動靶的滑台。 */
export function buildDummyBodyGeometry(sled: boolean): THREE.BufferGeometry {
  const s = DUMMY_SHAPE;
  const lift = sled ? s.sledHeight : 0;
  const parts = [
    paint(place(new THREE.CylinderGeometry(0.34, 0.38, 0.06, 20), 0, lift + 0.03, 0), IRON),
    paint(place(new THREE.CylinderGeometry(0.05, 0.06, 0.36, 10), 0, lift + 0.24, 0), WOOD),
    paint(place(new THREE.BoxGeometry(0.36, 0.12, 0.22), 0, lift + 0.42, 0), IRON),
    paint(place(new THREE.CapsuleGeometry(s.torsoRadius, s.torsoLength, 6, 14), 0, lift + s.torsoY, 0), WOOD),
    paint(place(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), 0, lift + 1.47, 0), IRON),
    paint(place(new THREE.SphereGeometry(s.headRadius, 18, 12), 0, lift + s.headY, 0), STRAW),
    // 兩道鐵箍與胸前釘的鐵片（貼著身體，受擊範圍不變）。
    ...[-0.2, 0.2].map((y) => paint(place(new THREE.CylinderGeometry(s.torsoRadius + 0.012, s.torsoRadius + 0.012, 0.055, 16, 1, true), 0, lift + s.torsoY + y, 0), IRON)),
    paint(place(new THREE.BoxGeometry(0.24, 0.26, 0.04), 0, lift + s.torsoY, s.torsoRadius - 0.01, 0, 0, 0.06), IRON),
  ];
  if (sled) parts.push(paint(place(new THREE.BoxGeometry(0.95, s.sledHeight, 0.62), 0, s.sledHeight / 2, 0), WOOD));
  return merge(parts, sled ? 'target:mover-body' : 'target:dummy-body');
}

/** 假人發光細節：頭部弱點環與面罩（橘）、胸口與基座（青）。回傳 [弱點, 細節]。 */
export function buildDummyGlowGeometry(sled: boolean): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const s = DUMMY_SHAPE;
  const lift = sled ? s.sledHeight : 0;
  const crit = merge(
    [
      place(new THREE.TorusGeometry(s.headRadius + 0.008, 0.013, 6, 28), 0, lift + s.headY, 0, Math.PI / 2),
      place(new THREE.BoxGeometry(0.17, 0.035, 0.03), 0, lift + s.headY + 0.025, s.headRadius - 0.012),
    ],
    'target:dummy-crit',
  );
  const trim = merge(
    [
      place(new THREE.BoxGeometry(0.3, 0.03, 0.03), 0, lift + 1.12, s.torsoRadius - 0.006),
      place(new THREE.BoxGeometry(0.3, 0.03, 0.03), 0, lift + 0.7, s.torsoRadius - 0.006),
      place(new THREE.TorusGeometry(0.36, 0.012, 6, 32), 0, lift + 0.065, 0, Math.PI / 2),
    ],
    'target:dummy-trim',
  );
  return [crit, trim];
}

/** 無人機本體（中心為原點，正面 +Z）。 */
export function buildDroneBodyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // 木桶身：一片一片的木板（不平滑），兩道鐵箍。
  const shell = new THREE.SphereGeometry(0.42, 12, 8).toNonIndexed();
  shell.scale(1, 0.62, 1);
  shell.computeVertexNormals();
  parts.push(paint(asIndexed(shell), WOOD));
  for (const y of [-0.09, 0.09]) parts.push(paint(place(new THREE.TorusGeometry(0.405, 0.016, 5, 20), 0, y, 0, Math.PI / 2), IRON));
  parts.push(paint(place(new THREE.CylinderGeometry(0.12, 0.2, 0.1, 8), 0, 0.27, 0), IRON));
  // 四片木板釘成的翼，末端綁布條。
  for (const [i, a] of [Math.PI / 4, -Math.PI / 4].entries()) {
    parts.push(paint(place(new THREE.BoxGeometry(1.42, 0.035, 0.2), 0, 0.05 + i * 0.03, 0, 0, a), WOOD));
    parts.push(paint(place(new THREE.BoxGeometry(1.3, 0.03, 0.05), 0, 0.09 + i * 0.03, 0, 0, a), IRON));
  }
  for (const [x, z] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    parts.push(paint(place(new THREE.CylinderGeometry(0.07, 0.07, 0.07, 8), x * 0.46, 0.1, z * 0.46), IRON));
    parts.push(paint(place(new THREE.BoxGeometry(0.1, 0.34, 0.012), x * 0.49, -0.12, z * 0.49, 0, (x * z * Math.PI) / 4, x * 0.12), RAG));
  }
  // 核心外框（前方的環形支架）。
  parts.push(paint(place(new THREE.CylinderGeometry(0.25, 0.27, 0.08, 16), 0, 0, 0.3, Math.PI / 2), IRON));
  return merge(parts, 'target:drone-body');
}

/** 無人機發光：核心（弱點，橘）與旋翼環（青）。 */
export function buildDroneGlowGeometry(): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const d = DRONE_SHAPE;
  const crit = merge([place(new THREE.SphereGeometry(0.2, 16, 12), 0, 0, d.coreOffset)], 'target:drone-core');
  const rings: THREE.BufferGeometry[] = [];
  for (const [x, z] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    rings.push(place(new THREE.TorusGeometry(0.17, 0.012, 6, 24), x * 0.46, 0.115, z * 0.46, Math.PI / 2));
  }
  rings.push(place(new THREE.TorusGeometry(0.3, 0.01, 6, 32), 0, -0.2, 0, Math.PI / 2));
  return [crit, merge(rings, 'target:drone-trim')];
}

export class TargetVisuals {
  readonly root = new THREE.Group();
  readonly bolts: PlasmaBolts;
  readonly style: TargetVisualStyle;
  private readonly baseMaterial: THREE.MeshStandardMaterial;
  private readonly droneBaseMaterial: THREE.MeshStandardMaterial;
  private readonly geo: {
    dummy: THREE.BufferGeometry;
    mover: THREE.BufferGeometry;
    dummyCrit: THREE.BufferGeometry;
    dummyTrim: THREE.BufferGeometry;
    moverCrit: THREE.BufferGeometry;
    moverTrim: THREE.BufferGeometry;
    drone: THREE.BufferGeometry;
    droneCrit: THREE.BufferGeometry;
    droneTrim: THREE.BufferGeometry;
  };
  private readonly materials: THREE.Material[] = [];
  private readonly extraGeometries: THREE.BufferGeometry[] = [];

  constructor(
    private readonly glow: GlowProvider,
    style: TargetVisualStyle = TARGET_VISUAL_STYLE,
    boltCapacity = 32,
  ) {
    this.style = style;
    this.root.name = 'targets';
    this.baseMaterial = new THREE.MeshStandardMaterial({
      name: 'target:body',
      vertexColors: true,
      color: style.bodyColor,
      roughness: style.bodyRoughness,
      metalness: style.bodyMetalness,
      emissive: 0xffffff,
      emissiveIntensity: 0,
    });
    this.droneBaseMaterial = this.baseMaterial.clone();
    this.droneBaseMaterial.name = 'target:drone';
    this.droneBaseMaterial.color.setHex(style.droneColor);
    const [dummyCrit, dummyTrim] = buildDummyGlowGeometry(false);
    const [moverCrit, moverTrim] = buildDummyGlowGeometry(true);
    const [droneCrit, droneTrim] = buildDroneGlowGeometry();
    this.geo = {
      dummy: buildDummyBodyGeometry(false),
      mover: buildDummyBodyGeometry(true),
      dummyCrit,
      dummyTrim,
      moverCrit,
      moverTrim,
      drone: buildDroneBodyGeometry(),
      droneCrit,
      droneTrim,
    };
    this.bolts = new PlasmaBolts(boltCapacity);
    this.bolts.mesh.name = 'target:bolts';
    this.root.add(this.bolts.mesh);
  }

  private critMaterial(): THREE.MeshBasicMaterial {
    return this.glow.glowMaterial(this.style.critGlow, this.style.critGlowIntensity);
  }

  private trimMaterial(): THREE.MeshBasicMaterial {
    return this.glow.glowMaterial(this.style.trimGlow, this.style.trimGlowIntensity);
  }

  /** 建立一個假人（sled = 移動靶）；加入 root。 */
  createDummy(sled: boolean): DummyView {
    const material = this.baseMaterial.clone();
    this.materials.push(material);
    const group = new THREE.Group();
    group.name = sled ? 'target:mover' : 'target:dummy';
    const body = new THREE.Mesh(sled ? this.geo.mover : this.geo.dummy, material);
    body.castShadow = true;
    body.receiveShadow = true;
    const crit = new THREE.Mesh(sled ? this.geo.moverCrit : this.geo.dummyCrit, this.critMaterial());
    const trim = new THREE.Mesh(sled ? this.geo.moverTrim : this.geo.dummyTrim, this.trimMaterial());
    group.add(body, crit, trim);
    this.root.add(group);
    return { group, body, glow: crit, material, baseColor: this.style.bodyColor, style: this.style, defense: null };
  }

  /**
   * 防禦層假人的外觀（M2-02）：護盾 = 包住假人的藍色發光環（不透明細環，不需要透明材質，共用發光著色器）；
   * 裝甲 = 胸口與肩上的黃色受光板 + 黃色細邊；頭上的層條（護盾藍、裝甲黃、機體白）。
   */
  addDefense(view: DummyView, shield: boolean, armor: boolean): DefenseView {
    const s = this.style;
    const st = DUMMY_SHAPE;
    const rings: THREE.BufferGeometry[] = [];
    for (const [y, r] of [
      [0.35, 0.5],
      [0.95, 0.56],
      [1.5, 0.46],
    ] as const)
      rings.push(place(new THREE.TorusGeometry(r, 0.016, 6, 40), 0, y, 0, Math.PI / 2));
    for (let i = 0; i < 3; i++) {
      const arc = new THREE.TorusGeometry(0.98, 0.012, 6, 40, Math.PI);
      arc.scale(0.55, 1, 1);
      rings.push(place(arc, 0, 0.9, 0, 0, (i * Math.PI) / 3, 0));
    }
    const shieldGeo = merge(rings, 'target:shield-shell');
    this.extraGeometries.push(shieldGeo);
    const shieldMesh = new THREE.Mesh(shieldGeo, this.glow.glowMaterial(s.shieldGlow, s.shieldGlowIntensity));
    shieldMesh.name = 'target:shield';
    shieldMesh.visible = shield;

    const armorGroup = new THREE.Group();
    armorGroup.name = 'target:armor';
    const plateGeo = merge(
      [
        place(new THREE.BoxGeometry(0.5, 0.42, 0.1), 0, st.torsoY + 0.05, st.torsoRadius + 0.02),
        place(new THREE.BoxGeometry(0.46, 0.3, 0.1), 0, st.torsoY + 0.05, -st.torsoRadius - 0.02),
        place(new THREE.BoxGeometry(0.2, 0.1, 0.36), -0.3, st.torsoY + 0.36, 0, 0, 0, 0.35),
        place(new THREE.BoxGeometry(0.2, 0.1, 0.36), 0.3, st.torsoY + 0.36, 0, 0, 0, -0.35),
      ],
      'target:armor-plates',
    );
    const edgeGeo = merge(
      [
        place(new THREE.BoxGeometry(0.52, 0.025, 0.025), 0, st.torsoY + 0.27, st.torsoRadius + 0.08),
        place(new THREE.BoxGeometry(0.52, 0.025, 0.025), 0, st.torsoY - 0.17, st.torsoRadius + 0.08),
      ],
      'target:armor-edge',
    );
    this.extraGeometries.push(plateGeo, edgeGeo);
    const plateMat = this.baseMaterial.clone();
    plateMat.name = 'target:armor';
    plateMat.color.setHex(s.armorColor);
    plateMat.emissiveIntensity = 0;
    this.materials.push(plateMat);
    const plates = new THREE.Mesh(plateGeo, plateMat);
    plates.castShadow = true;
    armorGroup.add(plates, new THREE.Mesh(edgeGeo, this.glow.glowMaterial(s.armorGlow, s.armorGlowIntensity)));
    armorGroup.visible = armor;

    // 層條：頭上約 2.05 m，一層一條（沒有的層不顯示）；底板用受光暗色材質。
    const bars = new THREE.Group();
    bars.name = 'target:layer-bars';
    const backGeo = new THREE.BoxGeometry(BAR_WIDTH + 0.06, BAR_HEIGHT + 0.04, 0.02);
    const fillGeo = new THREE.BoxGeometry(BAR_WIDTH, BAR_HEIGHT, 0.03).translate(BAR_WIDTH / 2, 0, 0.005);
    this.extraGeometries.push(backGeo, fillGeo);
    const backMat = this.baseMaterial.clone();
    backMat.name = 'target:bar-back';
    backMat.color.setHex(s.barBackColor);
    this.materials.push(backMat);
    const rows: [boolean, number, number][] = [
      [shield, s.shieldGlow, s.shieldGlowIntensity],
      [armor, s.armorGlow, s.armorGlowIntensity],
      [true, s.hullGlow, s.hullGlowIntensity],
    ];
    const fills: THREE.Mesh[] = [];
    let y = 2.05 + (rows.filter((r) => r[0]).length - 1) * (BAR_HEIGHT + 0.06);
    for (const [on, color, intensity] of rows) {
      const fill = new THREE.Mesh(fillGeo, this.glow.glowMaterial(color, intensity));
      fills.push(fill);
      if (!on) continue;
      const back = new THREE.Mesh(backGeo, backMat);
      back.position.set(0, y, 0);
      fill.position.set(-BAR_WIDTH / 2, y, 0);
      bars.add(back, fill);
      y -= BAR_HEIGHT + 0.06;
    }
    view.group.add(shieldMesh, armorGroup, bars);
    const d: DefenseView = { shield: shieldMesh, armor: armorGroup, bars, shieldFill: fills[0]!, armorFill: fills[1]!, hullFill: fills[2]! };
    view.defense = d;
    return d;
  }

  createDrone(): DroneView {
    const material = this.droneBaseMaterial.clone();
    this.materials.push(material);
    const group = new THREE.Group();
    group.name = 'target:drone';
    const body = new THREE.Mesh(this.geo.drone, material);
    body.castShadow = true;
    const crit = new THREE.Mesh(this.geo.droneCrit, this.critMaterial());
    const trim = new THREE.Mesh(this.geo.droneTrim, this.trimMaterial());
    group.add(body, crit, trim);
    this.root.add(group);
    return { group, body, glow: crit, material, baseColor: this.style.droneColor, style: this.style, defense: null };
  }

  /** 移動靶軌道（發光細條與兩端擋塊）。 */
  createRail(xMin: number, xMax: number, y: number, z: number): THREE.Mesh {
    const len = xMax - xMin + 1.2;
    const cx = (xMin + xMax) / 2;
    const g = merge(
      [
        place(new THREE.BoxGeometry(len, 0.03, 0.08), cx, y + 0.015, z - 0.22),
        place(new THREE.BoxGeometry(len, 0.03, 0.08), cx, y + 0.015, z + 0.22),
        place(new THREE.BoxGeometry(0.12, 0.25, 0.6), xMin - 0.6, y + 0.125, z),
        place(new THREE.BoxGeometry(0.12, 0.25, 0.6), xMax + 0.6, y + 0.125, z),
      ],
      'target:rail',
    );
    this.extraGeometries.push(g);
    const mesh = new THREE.Mesh(g, this.glow.glowMaterial(this.style.railGlow, this.style.railGlowIntensity));
    mesh.name = 'target:rail';
    this.root.add(mesh);
    return mesh;
  }

  /**
   * 防禦層與狀態的外觀（M2-02；每個 render）：層條長度、護盾環與裝甲板在打穿後隱藏；本體顏色依狀態染色
   * （只改 color uniform，不會重新編譯）。hull 為機體比例。
   */
  static updateDefense(view: DummyView, pools: DefensePools | null, status: DamageStatusView | null, hull = 1): void {
    const d = view.defense;
    if (d && pools) {
      const sf = pools.maxShield > 0 ? pools.shield / pools.maxShield : 0;
      const af = pools.maxArmor > 0 ? pools.armor / pools.maxArmor : 0;
      d.shieldFill.scale.x = Math.max(1e-3, sf);
      d.armorFill.scale.x = Math.max(1e-3, af);
      d.hullFill.scale.x = Math.max(1e-3, hull);
      d.shield.visible = pools.maxShield > 0 && sf > 0;
      d.armor.visible = pools.maxArmor > 0 && af > 0;
    }
    const s = view.style;
    _c.setHex(view.baseColor);
    const tint = statusTint(status, s);
    if (tint) _c.lerp(_c2.setHex(tint[0]), Math.min(1, tint[1]) * s.tintStrength);
    if (!view.material.color.equals(_c)) view.material.color.copy(_c);
  }

  /** 設定命中閃光（0..1 × 強度）。 */
  static setFlash(material: THREE.MeshStandardMaterial, intensity: number): void {
    material.emissiveIntensity = intensity;
  }

  /**
   * 命中閃光的顏色（M2-00，色調檔 fx.hitFlashColor）：亮背景上白色閃光會和白牆混在一起，晴空改成飽和色。
   * 只改 emissive 顏色（uniform），不會重新編譯。
   */
  setFlashColor(color: number): void {
    this.baseMaterial.emissive.setHex(color);
    this.droneBaseMaterial.emissive.setHex(color);
    for (const m of this.materials) if (m instanceof THREE.MeshStandardMaterial) m.emissive.setHex(color);
  }

  /** 移除所有靶標網格（保留能量球網格）；換關卡時呼叫。 */
  clearTargets(): void {
    for (const child of [...this.root.children]) if (child !== this.bolts.mesh) this.root.remove(child);
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
    for (const g of this.extraGeometries) g.dispose();
    this.extraGeometries.length = 0;
  }

  dispose(): void {
    this.clearTargets();
    for (const g of Object.values(this.geo)) g.dispose();
    this.baseMaterial.dispose();
    this.droneBaseMaterial.dispose();
    this.bolts.dispose();
    this.root.removeFromParent();
  }
}

/** 狀態的染色顏色與比例（凍結 > 燃燒 > 腐蝕 > 寒氣 > 標記）；沒有狀態時 null。 */
export function statusTint(status: DamageStatusView | null, s: Readonly<TargetVisualStyle>): [number, number] | null {
  if (!status) return null;
  const st = status as DamageStatusView & { burnCount?: number; corrodeCount?: number; chill?: number; markTime?: number };
  if (status.frozen) return [s.frozenTint, 1];
  if ((st.burnCount ?? 0) > 0) return [s.burnTint, 0.55 + 0.09 * Math.min(5, st.burnCount ?? 0)];
  if ((st.corrodeCount ?? 0) > 0) return [s.corrodeTint, 0.55 + 0.09 * Math.min(5, st.corrodeCount ?? 0)];
  if ((st.chill ?? 0) > 0) return [s.chillTint, Math.min(1, st.chill ?? 0)];
  if ((st.markTime ?? 0) > 0) return [s.markTint, 0.6];
  return null;
}
