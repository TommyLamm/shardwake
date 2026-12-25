// 錨點站會動、會隨進度改變的東西（M4-02；M7-13 重做）：
//   碎晶星圖（StarMap）、四個壁龕的 Boss 紀念物與小燈、倉庫神龕的小燈（存放愈多亮愈多）、重鑄時鐵砧的火花、
//   火盆與鍛爐飄起的餘燼、遠處的水滴、觀景窗外慢慢翻轉的碎晶。
// - 建構一次、放在世界場景（啟動時一起預熱著色器），只在錨點站顯示（setVisible）；不碰物理、不佔關卡材質（不影響 releaseOwner）。
// - 進度只讀現有資料（Boss 紀錄、倉庫件數），由 hub/setup.ts 傳進來；這裡沒有存檔。
// - 亮度：受光材質的底色低於 Bloom 閾值的 70%；發光的小燈與火花用 calibratedGlow 定標。沒有真的燈、沒有每幀配置。
import * as THREE from 'three';
import { Rng } from '@/core/Rng';
import { ROLE_PALETTE, roleHex } from '@/fx/language/VisualLanguage';
import { pieceGeometry } from '@/hub/pieceGeometry';
import { StarMap } from '@/hub/StarMap';
import { HUB_SHARD_FIELD } from '@/world/levels/Hub';
import { HUB_ANVIL, HUB_RELICS, HUB_STASH_NICHE, HUB_STASH_NICHES, RELIC_NICHE } from '@/world/levels/HubDressing';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';
import { STASH_CELLS, stashLamp } from '@/world/ruins/station';
import { RUIN_QUALITY } from '@/world/ruins/RuinDecor';

export const HUB_DECOR = {
  /** 一次重鑄噴幾顆火花、速度（m/s）與壽命（s）。 */
  sparks: 34,
  sparkSpeed: 3.4,
  sparkLife: 0.75,
  /** 每秒幾顆餘燼（火盆與鍛爐合計）。 */
  embers: 7,
  /** 小燈：亮與暗。 */
  lampOn: 0xffc987,
  lampOff: 0x3a3128,
};

const RELIC_KINDS: Readonly<Record<string, string>> = { skyCity: 'relicRing', coolantCore: 'relicHeart', forgeWorks: 'relicHammer', domeGarden: 'relicSeed' };
const RELIC_GLOW: Readonly<Record<string, number>> = { skyCity: 0xfff3d0, coolantCore: 0xa8d8f0, forgeWorks: 0xffa860, domeGarden: 0xf2dc8a };
/** 冰是淡藍的，斷錘的柄與種子的殼是木色。 */
const RELIC_ICE: Readonly<Record<string, number>> = { coolantCore: 0x8fb4c8, domeGarden: 0x9a6f42 };

/** 倉庫有 count 件時亮幾盞：有東西就至少一盞，全滿時全亮。 */
export function stashLampsLit(count: number, capacity: number, lamps: number): number {
  if (!(count > 0) || !(capacity > 0)) return 0;
  return Math.min(lamps, Math.max(1, Math.ceil((count / capacity) * lamps)));
}

/** 餘燼的來源（四個火盆與鍛爐）與水滴的位置（頂端、落點高度、週期）。 */
const EMBERS: readonly (readonly [number, number, number])[] = [[-30, 2.0, -35.8], [-18, 2.0, -35.8], [18, 2.0, -35.8], [30, 2.0, -35.8], [33.6, 1.2, 25.9]];
const DRIPS: readonly (readonly [number, number, number, number, number])[] = [[-31, 14.2, -21, 0.92, 3.7], [-19.5, 6.4, 31.6, 0.02, 5.3], [31.8, 6.4, 21.2, 0.02, 4.6]];

const POOL = 72;

export class HubDecor {
  readonly root = new THREE.Group();
  readonly map: StarMap;
  private readonly shards: THREE.InstancedMesh;
  private readonly shardMat: THREE.MeshStandardMaterial;
  private readonly spin: { axis: THREE.Vector3; speed: number; base: THREE.Quaternion; pos: THREE.Vector3; scale: number; bob: number }[] = [];
  private readonly relics = new Map<string, THREE.Group>();
  private readonly lamps: THREE.InstancedMesh;
  private readonly bits: THREE.InstancedMesh;
  private readonly stashLamps = HUB_STASH_NICHES.length * STASH_CELLS.cols * STASH_CELLS.rows;
  private readonly disposables: { dispose(): void }[] = [];
  // 粒子池：位置、速度、剩餘與總壽命、重力、大小。
  private readonly px = new Float32Array(POOL * 3);
  private readonly pv = new Float32Array(POOL * 3);
  private readonly life = new Float32Array(POOL);
  private readonly full = new Float32Array(POOL).fill(1);
  private readonly fall = new Float32Array(POOL);
  private readonly size = new Float32Array(POOL);
  private head = 0;
  private emberDebt = 0;
  private lit = -1;
  private palette = -1;
  private time = 0;
  /** 只影響外觀的亂數，和遊戲的亂數無關。 */
  private rng = new Rng(0x7a13);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor() {
    this.root.name = 'hub:decor';
    this.root.visible = false;
    // 全部的受光碎晶共用一種著色器設定（平面著色、實例化）。
    this.shardMat = new THREE.MeshStandardMaterial({ color: 0x9a9890, roughness: 0.7, metalness: 0.15, emissive: 0xfff3d0, emissiveIntensity: 0.05, flatShading: true });
    this.map = new StarMap(this.shardMat);
    this.root.add(this.map.root);
    this.disposables.push(this.shardMat);

    // ── 壁龕的紀念物 ──
    const relicMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.2, flatShading: true });
    this.disposables.push(relicMat);
    for (const r of HUB_RELICS) {
      const g = pieceGeometry(RELIC_KINDS[r.biome]!, {}, RELIC_ICE[r.biome] ? { ice: RELIC_ICE[r.biome]! } : {});
      const group = new THREE.Group();
      const yaw = (r.yaw * Math.PI) / 180;
      group.name = `hub:relic:${r.biome}`;
      group.position.set(r.pos[0] + Math.sin(yaw) * RELIC_NICHE.sill * 0.52, r.pos[1], r.pos[2] + Math.cos(yaw) * RELIC_NICHE.sill * 0.52);
      group.rotation.y = yaw;
      group.scale.set(1.12, 1.12, 0.62);
      const lit = new THREE.Mesh(g.lit, relicMat);
      lit.castShadow = false;
      lit.receiveShadow = true;
      group.add(lit);
      this.disposables.push(g.lit);
      if (g.glow) {
        const hex = RELIC_GLOW[r.biome]!;
        const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(calibratedGlow(hex, 0, GLOW_TARGET * 0.72)), toneMapped: false });
        group.add(new THREE.Mesh(g.glow, mat));
        this.disposables.push(g.glow, mat);
      }
      group.visible = false;
      group.updateMatrixWorld(true);
      this.relics.set(r.biome, group);
      this.root.add(group);
    }

    // ── 小燈（倉庫的每一格、壁龕的拱心）──
    const lampGeom = new THREE.OctahedronGeometry(0.055, 1);
    const basic = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.lamps = new THREE.InstancedMesh(lampGeom, basic, this.stashLamps + HUB_RELICS.length * 2);
    this.lamps.name = 'hub:lamps';
    this.lamps.frustumCulled = false;
    let k = 0;
    this.q.identity();
    for (const n of HUB_STASH_NICHES) for (let i = 0; i < STASH_CELLS.cols * STASH_CELLS.rows; i++) {
      // 神龕面向 +x：構件的 x 軸是世界的 −z。
      const [x, y, z] = stashLamp(HUB_STASH_NICHE, i);
      this.lamps.setMatrixAt(k++, this.m.compose(this.p.set(n[0] + z, n[1] + y, n[2] - x), this.q, this.s.setScalar(1)));
    }
    for (const r of HUB_RELICS) for (const side of [-1, 1]) {
      const yaw = (r.yaw * Math.PI) / 180;
      const u = side * (RELIC_NICHE.width / 2 + 0.2);
      this.lamps.setMatrixAt(k++, this.m.compose(this.p.set(r.pos[0] + Math.sin(yaw) * 0.6 + Math.cos(yaw) * u, r.pos[1] + 0.12, r.pos[2] + Math.cos(yaw) * 0.6 - Math.sin(yaw) * u), this.q, this.s.setScalar(2)));
    }
    this.root.add(this.lamps);

    // ── 火花、餘燼、水滴 ──
    const bitGeom = new THREE.OctahedronGeometry(1, 0);
    this.bits = new THREE.InstancedMesh(bitGeom, basic, POOL);
    this.bits.name = 'hub:bits';
    this.bits.frustumCulled = false;
    this.bits.castShadow = false;
    for (let i = 0; i < POOL; i++) {
      this.bits.setMatrixAt(i, this.m.makeScale(0, 0, 0));
      this.bits.setColorAt(i, this.c.setHex(0));
    }
    this.root.add(this.bits);
    this.disposables.push(lampGeom, basic, bitGeom);
    for (let i = 0; i < this.lamps.count; i++) this.lamps.setColorAt(i, this.c.setHex(HUB_DECOR.lampOff));
    this.setStash(0, 1);

    // ── 窗外碎晶 ──
    const F = HUB_SHARD_FIELD;
    const shardGeom = new THREE.OctahedronGeometry(1, 0).scale(0.55, 1.6, 0.4);
    this.shards = new THREE.InstancedMesh(shardGeom, this.shardMat, F.count);
    this.shards.name = 'hub:shards';
    this.shards.frustumCulled = false;
    const srng = new Rng(F.seed);
    for (let i = 0; i < F.count; i++) {
      // 遠的大、近的小；離窗至少 30 m。
      const z = F.center[2] - F.size[2] / 2 + srng.float() * F.size[2];
      const x = F.center[0] + (srng.float() - 0.5) * F.size[0] * (0.4 + 0.6 * Math.min(1, -z / 150));
      const y = F.center[1] + (srng.float() - 0.5) * F.size[1];
      const dist = Math.hypot(x, y, z);
      const scale = (0.6 + srng.float() * 1.6) * (0.5 + dist / 70);
      const axis = new THREE.Vector3(srng.float() - 0.5, srng.float() - 0.5, srng.float() - 0.5).normalize();
      const base = new THREE.Quaternion().setFromEuler(new THREE.Euler(srng.float() * 6.28, srng.float() * 6.28, srng.float() * 6.28));
      this.spin.push({ axis, speed: 0.04 + srng.float() * 0.16, base, pos: new THREE.Vector3(x, y, Math.min(z, -70)), scale, bob: srng.float() * 6.28 });
    }
    this.root.add(this.shards);
    this.disposables.push(shardGeom);
    this.writeShards();
  }

  setVisible(on: boolean): void {
    this.root.visible = on;
  }

  get visible(): boolean {
    return this.root.visible;
  }

  /** 哪些紀念物擺出來了。 */
  get relicsShown(): string[] {
    return [...this.relics].filter(([, g]) => g.visible).map(([k]) => k);
  }

  /** 倉庫亮了幾盞燈。 */
  get lampsLit(): number {
    return Math.max(0, this.lit);
  }

  /** 依 Boss 紀錄擺出紀念物（打贏過一次就有），壁龕兩側的小燈跟著亮。 */
  setRelics(defeated: (biome: string) => boolean): void {
    HUB_RELICS.forEach((r, i) => {
      const on = defeated(r.biome);
      this.relics.get(r.biome)!.visible = on;
      for (const k of [0, 1]) this.lamp(this.stashLamps + i * 2 + k, on);
    });
    this.lamps.instanceColor!.needsUpdate = true;
  }

  /** 倉庫的小燈：存放愈多亮愈多。 */
  setStash(count: number, capacity: number): void {
    const lit = stashLampsLit(count, capacity, this.stashLamps);
    if (lit === this.lit) return;
    this.lit = lit;
    for (let i = 0; i < this.stashLamps; i++) this.lamp(i, i < lit);
    this.lamps.instanceColor!.needsUpdate = true;
  }

  private lamp(i: number, on: boolean): void {
    const hex = on ? HUB_DECOR.lampOn : HUB_DECOR.lampOff;
    this.lamps.setColorAt(i, this.c.setHex(hex).multiplyScalar(on ? calibratedGlow(hex, 0, GLOW_TARGET) : 1));
  }

  /** 工坊改造成功：鐵砧噴出一陣火花。 */
  spark(): void {
    const r = this.rng;
    for (let i = 0; i < HUB_DECOR.sparks; i++) {
      const a = r.float() * Math.PI * 2;
      const v = HUB_DECOR.sparkSpeed * (0.35 + 0.65 * r.float());
      this.emit(HUB_ANVIL[0] + (r.float() - 0.5) * 0.3, HUB_ANVIL[1], HUB_ANVIL[2], Math.cos(a) * v * 0.6, v * (0.6 + 0.5 * r.float()), Math.sin(a) * v * 0.6, HUB_DECOR.sparkLife * (0.5 + 0.7 * r.float()), 9.8, 0.016 + 0.014 * r.float(), HUB_DECOR.lampOn, GLOW_TARGET * 1.3);
    }
  }

  private emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, fall: number, size: number, hex: number, glow: number): void {
    const i = this.head;
    this.head = (i + 1) % POOL;
    this.px[i * 3] = x;
    this.px[i * 3 + 1] = y;
    this.px[i * 3 + 2] = z;
    this.pv[i * 3] = vx;
    this.pv[i * 3 + 1] = vy;
    this.pv[i * 3 + 2] = vz;
    this.life[i] = life;
    this.full[i] = life;
    this.fall[i] = fall;
    this.size[i] = size;
    this.bits.setColorAt(i, this.c.setHex(hex).multiplyScalar(glow > 0 ? calibratedGlow(hex, 0, glow) : 1));
    this.bits.instanceColor!.needsUpdate = true;
  }

  /** 每畫面（真實時間）：看不到時不更新。 */
  update(realDt: number): void {
    if (!this.root.visible) return;
    const dt = Math.min(0.1, Math.max(0, realDt));
    const before = this.time;
    this.time += dt;
    if (this.palette !== ROLE_PALETTE.version) {
      this.palette = ROLE_PALETTE.version;
      this.shardMat.emissive.setHex(roleHex('aegis'));
    }
    // 低畫質：碎晶減量，不放火星與水滴（重鑄的火花照常）。
    const low = RUIN_QUALITY.detail === 0;
    this.map.setDetail(low);
    this.map.update(this.time, dt);
    this.writeShards();
    const r = this.rng;
    this.emberDebt += low ? 0 : dt * HUB_DECOR.embers;
    while (this.emberDebt >= 1) {
      this.emberDebt -= 1;
      const e = EMBERS[Math.floor(r.float() * EMBERS.length)]!;
      this.emit(e[0] + (r.float() - 0.5) * 0.3, e[1], e[2] + (r.float() - 0.5) * 0.24, (r.float() - 0.5) * 0.2, 0.5 + 0.5 * r.float(), (r.float() - 0.5) * 0.2, 1.4 + 1.2 * r.float(), -0.05, 0.009 + 0.008 * r.float(), 0xffa860, GLOW_TARGET);
    }
    if (!low) for (const [x, y, z, y1, period] of DRIPS) {
      if (Math.floor(before / period) === Math.floor(this.time / period)) continue;
      this.emit(x, y, z, 0, 0, 0, Math.sqrt((2 * (y - y1)) / 9.8), 9.8, 0.026, 0xaebcc4, 0);
    }
    this.stepBits(dt);
  }

  private stepBits(dt: number): void {
    let alive = false;
    for (let i = 0; i < POOL; i++) {
      const l = this.life[i]!;
      if (l <= 0) continue;
      alive = true;
      this.life[i] = l - dt;
      if (l - dt <= 0) {
        this.bits.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        continue;
      }
      const vy = this.pv[i * 3 + 1]! - this.fall[i]! * dt;
      this.pv[i * 3 + 1] = vy;
      this.px[i * 3] = this.px[i * 3]! + this.pv[i * 3]! * dt;
      this.px[i * 3 + 1] = this.px[i * 3 + 1]! + vy * dt;
      this.px[i * 3 + 2] = this.px[i * 3 + 2]! + this.pv[i * 3 + 2]! * dt;
      // 越快拉得越長。
      const k = this.size[i]! * Math.min(1, ((l - dt) / this.full[i]!) * 2.5);
      this.p.set(this.px[i * 3]!, this.px[i * 3 + 1]!, this.px[i * 3 + 2]!);
      this.s.set(k, k * (1 + Math.min(5, Math.abs(vy) * 0.9)), k);
      this.bits.setMatrixAt(i, this.m.compose(this.p, this.q.identity(), this.s));
    }
    this.bits.visible = alive;
    if (alive) this.bits.instanceMatrix.needsUpdate = true;
  }

  private writeShards(): void {
    const t = this.time;
    for (let i = 0; i < this.spin.length; i++) {
      const s = this.spin[i]!;
      this.q2.setFromAxisAngle(s.axis, t * s.speed);
      this.q.copy(s.base).multiply(this.q2);
      this.p.copy(s.pos);
      this.p.y += Math.sin(t * 0.15 + s.bob) * 0.6;
      this.shards.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.setScalar(s.scale)));
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }

  /** 檢查工具用：回到固定的時間、收掉粒子，同一個視角每次拍出來相同。 */
  settle(time: number): void {
    this.time = time;
    this.emberDebt = 0;
    this.head = 0;
    this.rng = new Rng(0x7a13);
    for (let i = 0; i < POOL; i++) this.life[i] = Math.min(this.life[i]!, 1e-6);
    this.stepBits(1);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.map.dispose();
    for (const d of this.disposables) d.dispose();
    this.shards.dispose();
    this.lamps.dispose();
    this.bits.dispose();
  }
}
