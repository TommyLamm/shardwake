// 任務終端的碎晶星圖（M7-13）：石盤上四簇實體碎晶（四個生態區）與一圈碎晶航跡；選中的生態區碎晶升起，排成那一位守序者的剪影。
// - 剪影取自巨像本身（遠景與 Boss 前廳用的同一份網格）的表面取樣，所以造型一定相符；固定種子，每次相同。
// - 顏色跟著角色色（己方象牙白、弱點金），色盲模式切換時更新；不耗遊戲亂數。
// - 每個生態區一個 InstancedMesh：只有正在升降與已經升起的那一簇每畫面改寫矩陣，沒有每幀配置。
import * as THREE from 'three';
import { Rng } from '@/core/Rng';
import { ROLE_PALETTE, roleHex } from '@/fx/language/VisualLanguage';
import { HUB_HOLO_TABLE } from '@/world/levels/Hub';
import { buildRuin } from '@/world/ruins/catalog';
import { VISTA_MAINS } from '@/world/vista/spec';

export const STAR_MAP_BIOMES = ['skyCity', 'coolantCore', 'forgeWorks', 'domeGarden'] as const;
export type StarMapBiome = (typeof STAR_MAP_BIOMES)[number];

export const STAR_MAP = {
  /** 每一區的碎晶數、航跡的碎晶數。 */
  shards: 1100,
  belt: 150,
  /** 低畫質畫幾成的碎晶、每片放大幾倍。 */
  lowShare: 0.4,
  lowGrow: 1.45,
  /** 剪影的平均水平半徑（相對高度）超過多少就開始放大碎晶。 */
  slim: 0.1,
  /** 剪影的高度、最大的水平半徑與離桌面的高度（m）。 */
  height: 2.2,
  reach: 1.2,
  lift: 0.34,
  /** 升起、落下的時間（s）。 */
  duration: 1.15,
  /** 左右擺動的角度（度）與週期（s）：不整圈轉，正面才認得出來。 */
  sway: 26,
  swayPeriod: 13,
  /** 升起與沒升起的自發光。 */
  litOn: 0.26,
  litOff: 0.1,
};

/** 從守序者巨像的表面取 count 個點（底部中心在原點；高 1，太寬的姿態縮到 STAR_MAP.reach 以內）。 */
export function wardenPoints(biome: string, count: number, seed = 0x57a2): Float32Array {
  const pose = (VISTA_MAINS[biome] ?? VISTA_MAINS.skyCity!).pose;
  const piece = buildRuin({ kind: 'colossus', params: { pose, size: 40, detail: 1, human: false }, seed: 7, theme: biome }, { detail: 1, density: 1 });
  const rng = new Rng(seed);
  const tris: number[] = [];
  const area: number[] = [];
  let total = 0;
  for (const p of piece.parts) {
    if (p.slot === 'shade' || p.slot === 'lamp') continue;
    for (let i = 0; i < p.index.length; i += 3) {
      const v: number[] = [];
      for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) v.push(p.position[p.index[i + k]! * 3 + a]!);
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = v as [number, number, number, number, number, number, number, number, number];
      const n = Math.hypot((by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
      // 細長的零件（環、手臂）多取一點，剪影才完整；底座少取一點。
      const w = n ** 0.86 * (Math.max(ay, by, cy) < 3 ? 0.15 : 1);
      tris.push(...v);
      total += w;
      area.push(total);
    }
  }
  const out = new Float32Array(count * 3);
  let top = 0;
  for (let i = 0; i < count; i++) {
    // 分層取樣：每一點各佔一段，分布均勻。
    const t = ((i + rng.float()) / count) * total;
    let [lo, hi] = [0, area.length - 1];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (area[mid]! < t) lo = mid + 1;
      else hi = mid;
    }
    let [u, v] = [rng.float(), rng.float()];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    for (let a = 0; a < 3; a++) out[i * 3 + a] = tris[lo * 9 + a]! * (1 - u - v) + tris[lo * 9 + 3 + a]! * u + tris[lo * 9 + 6 + a]! * v;
    top = Math.max(top, out[i * 3 + 1]!, (Math.hypot(out[i * 3]!, out[i * 3 + 2]!) * STAR_MAP.height) / STAR_MAP.reach);
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i]! / Math.max(1e-3, top);
  return out;
}

interface Cluster {
  mesh: THREE.InstancedMesh;
  material: THREE.MeshStandardMaterial;
  home: Float32Array;
  figure: Float32Array;
  quat: Float32Array;
  size: Float32Array;
  /** 每一片出發的先後（0–1）。 */
  delay: Float32Array;
  /** 排成剪影時每片放大幾倍：寬的身形（沉眠者）碎晶散得開，放大才看得出輪廓。 */
  swell: number;
  /** 0 = 在插座上、1 = 剪影。 */
  t: number;
  dirty: boolean;
}

const ease = (t: number): number => t * t * (3 - 2 * t);

export class StarMap {
  readonly root = new THREE.Group();
  private readonly clusters: Cluster[] = [];
  private readonly belt: THREE.InstancedMesh;
  private readonly beltMaterial: THREE.MeshStandardMaterial;
  private readonly geometry: THREE.BufferGeometry;
  private readonly lines: THREE.LineSegments;
  private readonly lineMaterial: THREE.LineBasicMaterial;
  private selected = 0;
  private palette = -1;
  private share = 1;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(material: THREE.MeshStandardMaterial) {
    const T = HUB_HOLO_TABLE;
    this.root.name = 'hub:star-map';
    this.root.position.set(T.center[0], T.height, T.center[2]);
    this.geometry = new THREE.OctahedronGeometry(1, 0).scale(0.42, 1, 0.34);
    const n = STAR_MAP.shards;
    STAR_MAP_BIOMES.forEach((biome, b) => {
      const rng = new Rng(0x4010 + b);
      const a = (b * 90 + 45) * (Math.PI / 180);
      const [cx, cz] = [Math.sin(a) * T.radius * 0.64, Math.cos(a) * T.radius * 0.64];
      const figure = wardenPoints(biome, n);
      let spread = 0;
      for (let i = 0; i < n; i++) spread += Math.hypot(figure[i * 3]!, figure[i * 3 + 2]!) / n;
      const c: Cluster = { swell: Math.min(1.7, Math.max(1, Math.sqrt(spread / STAR_MAP.slim))), mesh: null!, material: material.clone(), home: new Float32Array(n * 3), figure, quat: new Float32Array(n * 4), size: new Float32Array(n), delay: new Float32Array(n), t: b === 0 ? 1 : 0, dirty: true };
      const e = new THREE.Euler();
      for (let i = 0; i < n; i++) {
        // 插座上的晶簇：中間高、外圍低。
        const r = 0.2 * Math.sqrt(rng.float());
        const w = rng.float() * Math.PI * 2;
        c.home.set([cx + Math.sin(w) * r, 0.02 + rng.float() * (0.46 - r * 1.7), cz + Math.cos(w) * r], i * 3);
        this.q.setFromEuler(e.set((rng.float() - 0.5) * 0.7, rng.float() * 6.28, (rng.float() - 0.5) * 0.7));
        this.q.toArray(c.quat, i * 4);
        c.size[i] = 0.026 + 0.026 * rng.float() ** 2;
        c.delay[i] = Math.min(1, figure[i * 3 + 1]! * 0.75 + rng.float() * 0.25);
      }
      c.mesh = new THREE.InstancedMesh(this.geometry, c.material, n);
      c.mesh.name = `hub:star-map:${biome}`;
      c.mesh.frustumCulled = false;
      this.clusters.push(c);
      this.root.add(c.mesh);
    });
    // 碎晶航跡：斜斜的一圈小碎晶。
    this.beltMaterial = material.clone();
    this.belt = new THREE.InstancedMesh(this.geometry, this.beltMaterial, STAR_MAP.belt);
    this.belt.frustumCulled = false;
    this.belt.name = 'hub:star-map:belt';
    const rng = new Rng(0xbe17);
    for (let i = 0; i < STAR_MAP.belt; i++) {
      const a = rng.float() * Math.PI * 2;
      const r = 1.98 + (rng.float() - 0.5) * 0.34;
      this.p.set(Math.cos(a) * r, (rng.float() - 0.5) * 0.07, Math.sin(a) * r);
      this.q.setFromEuler(new THREE.Euler(rng.float() * 6, rng.float() * 6, rng.float() * 6));
      this.belt.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.setScalar(0.014 + 0.024 * rng.float() ** 3)));
    }
    this.belt.position.y = 0.86;
    this.belt.rotation.set(0.17, 0, 0.1);
    // 插座與剪影底座之間的星線。
    const pts: number[] = [];
    for (let b = 0; b < 4; b++) {
      const a = (b * 90 + 45) * (Math.PI / 180);
      const a2 = ((b + 1) * 90 + 45) * (Math.PI / 180);
      const R = T.radius * 0.64;
      pts.push(Math.sin(a) * R, 0.03, Math.cos(a) * R, 0, STAR_MAP.lift - 0.04, 0);
      pts.push(Math.sin(a) * R, 0.03, Math.cos(a) * R, Math.sin(a2) * R, 0.03, Math.cos(a2) * R);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.lineMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.4, toneMapped: false, depthWrite: false });
    this.lines = new THREE.LineSegments(lg, this.lineMaterial);
    this.root.add(this.belt, this.lines);
    this.update(0, 0);
  }

  get selection(): StarMapBiome {
    return STAR_MAP_BIOMES[this.selected]!;
  }

  /** 升起的進度（0–1）。 */
  rise(biome: string): number {
    return this.clusters[STAR_MAP_BIOMES.indexOf(biome as StarMapBiome)]?.t ?? 0;
  }

  /** 選擇生態區；snap = 直接到位（剛進站）。 */
  select(biome: string, snap = false): void {
    const i = STAR_MAP_BIOMES.indexOf(biome as StarMapBiome);
    if (i >= 0) this.selected = i;
    if (snap) for (let k = 0; k < this.clusters.length; k++) {
      this.clusters[k]!.t = k === this.selected ? 1 : 0;
      this.clusters[k]!.dirty = true;
    }
  }

  private recolor(): void {
    this.palette = ROLE_PALETTE.version;
    const [ivory, gold] = [roleHex('aegis'), roleHex('weak')];
    for (const c of this.clusters) {
      c.material.color.setHex(ivory).lerp(_c.setHex(gold), 0.22).multiplyScalar(0.62);
      c.material.emissive.setHex(ivory).lerp(_c, 0.3);
    }
    this.beltMaterial.color.setHex(gold).multiplyScalar(0.55);
    this.beltMaterial.emissive.setHex(gold);
    this.beltMaterial.emissiveIntensity = 0.35;
    this.lineMaterial.color.setHex(gold);
  }

  update(time: number, dt: number): void {
    if (this.palette !== ROLE_PALETTE.version) this.recolor();
    this.belt.rotation.y = -time * 0.06;
    const yaw = Math.sin((time / STAR_MAP.swayPeriod) * Math.PI * 2) * STAR_MAP.sway * (Math.PI / 180);
    const bob = Math.sin(time * 0.9) * 0.02;
    for (let k = 0; k < this.clusters.length; k++) {
      const c = this.clusters[k]!;
      const want = k === this.selected ? 1 : 0;
      const step = dt / STAR_MAP.duration;
      if (c.t !== want) {
        c.t = want > c.t ? Math.min(1, c.t + step) : Math.max(0, c.t - step);
        c.dirty = true;
      }
      // 落在插座上的不必每畫面改寫。
      if (c.t === 0 && !c.dirty) continue;
      // 微微轉動與浮動由整簇的變換做；碎晶的矩陣只在升起、落下途中改寫並上傳。
      const settle = ease(c.t);
      c.mesh.rotation.y = yaw * settle;
      c.mesh.position.y = bob * settle;
      if (!c.dirty) continue;
      c.dirty = c.t !== want;
      c.material.emissiveIntensity = STAR_MAP.litOff + (STAR_MAP.litOn - STAR_MAP.litOff) * ease(c.t);
      const H = STAR_MAP.height;
      for (let i = 0; i < c.mesh.count; i++) {
        // 一片一片依先後飛起；途中往外繞一點。
        const u = ease(Math.min(1, Math.max(0, c.t * 1.6 - c.delay[i]! * 0.6)));
        const [fx, fy, fz] = [c.figure[i * 3]! * H, c.figure[i * 3 + 1]! * H + STAR_MAP.lift, c.figure[i * 3 + 2]! * H];
        const arc = Math.sin(Math.PI * u) * 0.35;
        const [hx, hy, hz] = [c.home[i * 3]!, c.home[i * 3 + 1]!, c.home[i * 3 + 2]!];
        this.p.set(hx + (fx - hx) * u - hz * arc * 0.4, hy + (fy - hy) * u + arc * 0.5, hz + (fz - hz) * u + hx * arc * 0.4);
        this.q.fromArray(c.quat, i * 4);
        this.mesh(c, i, 1 + (c.swell - 1) * u);
      }
      c.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** 低畫質只畫一部分碎晶（每片放大補上），剪影不變。 */
  setDetail(low: boolean): void {
    const k = low ? STAR_MAP.lowShare : 1;
    if (k === this.share) return;
    this.share = k;
    this.belt.visible = !low;
    for (const c of this.clusters) {
      c.mesh.count = Math.round(c.size.length * k);
      c.dirty = true;
    }
  }

  private mesh(c: Cluster, i: number, swell: number): void {
    const grow = swell * (this.share < 1 ? STAR_MAP.lowGrow : 1);
    c.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.setScalar(c.size[i]! * grow)));
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const c of this.clusters) {
      c.mesh.dispose();
      c.material.dispose();
    }
    this.belt.dispose();
    this.beltMaterial.dispose();
    this.geometry.dispose();
    this.lines.geometry.dispose();
    this.lineMaterial.dispose();
  }
}

const _c = new THREE.Color();
