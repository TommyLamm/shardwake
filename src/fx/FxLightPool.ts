// 特效光源池（M7-03）：固定數量、沒有陰影的點光源，給槍口、爆炸、技能與元素特效照亮周圍。
// - 著色器依光源數編譯，所以同一個畫質等級內數量固定：低、中 2 個（槍口與爆炸各一，與 M7-02 之前相同），高 4、極致 8。
//   沒有使用的光強度設 0，不從場景移除；數量只在切換畫質時改變（之後由預熱編譯）。
// - request()：滿了就取代優先級最低、剩餘時間最短的；最後一個空位留給 P0（敵方預警、Boss 大招）。
//   key：同一個來源重複要求時沿用同一個光（連續開火、持續的技能），不會佔掉其他位置。
// - 範圍上限 14 m。時間由 update(dt) 推進（暫停時凍結）。
import * as THREE from 'three';
import type { Vec3Like } from '@/physics/Physics';

/** 優先級：0 = P0（敵方預警與大招）、1 = 玩家的技能與爆炸、2 = 槍口與一般命中、3 = 環境裝飾。 */
export type FxLightPriority = 0 | 1 | 2 | 3;

export const FX_LIGHT_MAX_DISTANCE = 14;

export interface FxLightOptions {
  /** 照射距離（m，上限 14）。 */
  distance?: number;
  /** 隨時間變暗的曲線：強度 × (1 − t)^fade；0 = 維持到最後。 */
  fade?: number;
  /** 同一個來源的識別（重複要求時沿用同一個光）。 */
  key?: string;
}

interface Slot {
  light: THREE.PointLight;
  priority: FxLightPriority;
  key: string | null;
  peak: number;
  age: number;
  life: number;
  fade: number;
}

/** 固定位置（低、中只有這兩個）。 */
const FIXED_KEYS = ['muzzle', 'explosion'] as const;

export class FxLightPool {
  readonly root = new THREE.Group();
  /** 強度倍率（調參面板）。 */
  scale = 1;
  private readonly slots: Slot[] = [];
  readonly stats = { requested: 0, replaced: 0, rejected: 0 };

  constructor(count = 2) {
    this.root.name = 'fx:lights';
    this.setCount(count);
  }

  get count(): number {
    return this.slots.length;
  }

  get active(): number {
    return this.slots.reduce((n, s) => n + (s.age < s.life ? 1 : 0), 0);
  }

  get lights(): readonly THREE.PointLight[] {
    return this.slots.map((s) => s.light);
  }

  /** 光源數（2–8）；改變後要重新預熱。回傳是否改變。 */
  setCount(count: number): boolean {
    const n = Math.max(2, Math.min(8, Math.round(count)));
    if (n === this.slots.length) return false;
    while (this.slots.length > n) {
      const s = this.slots.pop()!;
      s.light.removeFromParent();
      s.light.dispose();
    }
    while (this.slots.length < n) {
      const light = new THREE.PointLight(0xffffff, 0, FX_LIGHT_MAX_DISTANCE, 2);
      light.name = `fx:light${this.slots.length}`;
      this.root.add(light);
      this.slots.push({ light, priority: 3, key: null, peak: 0, age: Infinity, life: 0, fade: 1 });
    }
    return true;
  }

  private pick(priority: FxLightPriority, key: string | undefined): Slot | null {
    const { slots } = this;
    // 只有兩個時是固定位置：槍口、爆炸（低與中的畫面與之前完全相同）。
    if (slots.length <= 2) {
      const i = FIXED_KEYS.indexOf(key as (typeof FIXED_KEYS)[number]);
      return i < 0 ? null : (slots[i] ?? null);
    }
    if (key) for (const s of slots) if (s.key === key && s.age < s.life) return s;
    let free: Slot | null = null;
    let freeCount = 0;
    let worst: Slot | null = null;
    let hasP0 = false;
    for (const s of slots) {
      if (s.age >= s.life) {
        free ??= s;
        freeCount++;
        continue;
      }
      if (s.priority === 0) hasP0 = true;
      if (!worst || s.priority > worst.priority || (s.priority === worst.priority && s.life - s.age < worst.life - worst.age)) worst = s;
    }
    // 最後一個空位留給 P0。
    if (free && (priority === 0 || hasP0 || freeCount > 1)) return free;
    if (worst && worst.priority >= priority) {
      this.stats.replaced++;
      return worst;
    }
    return null;
  }

  /** 要一個光；life 秒後熄滅。沒有位置時回傳 null（特效照常播放，只是沒有照明）。 */
  request(priority: FxLightPriority, pos: Readonly<Vec3Like>, color: THREE.ColorRepresentation, intensity: number, life: number, o: FxLightOptions = {}): THREE.PointLight | null {
    this.stats.requested++;
    if (!(life > 0) || !(intensity > 0)) return null;
    const s = this.pick(priority, o.key);
    if (!s) {
      this.stats.rejected++;
      return null;
    }
    s.priority = priority;
    s.key = o.key ?? null;
    s.peak = intensity;
    s.age = 0;
    s.life = life;
    s.fade = o.fade ?? 1;
    s.light.color.set(color);
    s.light.position.set(pos.x, pos.y, pos.z);
    s.light.distance = Math.min(FX_LIGHT_MAX_DISTANCE, Math.max(0.1, o.distance ?? FX_LIGHT_MAX_DISTANCE));
    return s.light;
  }

  /**
   * 某個位置受到最近兩個特效光源的近似照度（線性色，寫進 out）與它們平均的方向（寫進 dir；沒有光時為 0）。
   * 槍模在自己的場景，不會被這些光照到，用這個補（M7-18）。自己的槍口光除外（槍模已有槍口的點光源）。
   */
  nearby(at: Readonly<Vec3Like>, out: THREE.Color, dir: THREE.Vector3): number {
    let a: THREE.PointLight | null = null;
    let b: THREE.PointLight | null = null;
    let ka = 0;
    let kb = 0;
    for (const s of this.slots) {
      const l = s.light;
      if (!(l.intensity > 0) || s.key === 'muzzle') continue;
      const p = l.position;
      const d = Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z);
      const edge = Math.max(0, 1 - Math.pow(d / Math.max(0.1, l.distance), 4));
      const k = (l.intensity * edge * edge) / Math.max(1, d * d);
      if (k > ka) {
        b = a;
        kb = ka;
        a = l;
        ka = k;
      } else if (k > kb) {
        b = l;
        kb = k;
      }
    }
    out.setRGB(0, 0, 0);
    dir.set(0, 0, 0);
    if (a) this.add(a, ka, at, out, dir);
    if (b) this.add(b, kb, at, out, dir);
    return ka + kb;
  }

  private add(l: THREE.PointLight, k: number, at: Readonly<Vec3Like>, out: THREE.Color, dir: THREE.Vector3): void {
    out.r += l.color.r * k;
    out.g += l.color.g * k;
    out.b += l.color.b * k;
    const p = l.position;
    const d = Math.max(0.1, Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z));
    dir.x += ((p.x - at.x) / d) * k;
    dir.y += ((p.y - at.y) / d) * k;
    dir.z += ((p.z - at.z) / d) * k;
  }

  /** 推進時間並寫入亮度。 */
  update(dt: number): void {
    for (const s of this.slots) {
      if (dt > 0) s.age += dt;
      const t = s.age < s.life ? 1 - s.age / s.life : 0;
      s.light.intensity = t > 0 ? s.peak * this.scale * (s.fade === 1 ? t : s.fade === 2 ? t * t : Math.pow(t, s.fade)) : 0;
    }
  }

  /** 全部熄滅（換關卡）。 */
  clear(): void {
    for (const s of this.slots) {
      s.age = Infinity;
      s.key = null;
      s.light.intensity = 0;
    }
  }

  dispose(): void {
    for (const s of this.slots.splice(0)) s.light.dispose();
    this.root.removeFromParent();
  }
}
