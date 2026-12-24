// 一種圖層的實例池（M7-06）：固定容量、環狀配置；分成前後兩區（前 = P0、P1，後 = P2、P3），各一個 draw call。
// 兩區互不搶位置，所以自己的煙再多也不會擠掉敵人的預警，而且前區一定畫在後區之上。
import * as THREE from 'three';
import { InstancedAttributes } from '@/fx/instanced';

/** 句柄是否還活著、實例何時過期（由 VfxSystem 提供）。 */
export interface SlotClock {
  /** 句柄目前的世代；不同 = 已經回收。 */
  generation(slot: number): number;
  /** 句柄時間（s）。 */
  age(slot: number): number;
}

/** 圖層池的共同介面：新的圖層（VfxPool）與舊的武器特效（layers/legacy.ts）都符合。 */
export interface VfxLayerPool {
  readonly name: string;
  readonly capacity: number;
  /** 容量不足時被覆蓋的次數。 */
  readonly overwritten: number;
  /** 展示台可以單獨關掉一種圖層。 */
  enabled: boolean;
  /** 使用中的實例數。 */
  live(): number;
  clear(): void;
}

const LAYOUT = { aRef: 4, aA: 4, aB: 4, aC: 4, aD: 4 };
/** 找空位時最多看幾個槽位；都在使用就覆蓋最舊的。 */
const SCAN = 48;
/** 前面這麼多個都空了就回頭從 0 開始放（持續播放時，繪製的實例數不會慢慢漲到整個容量）。 */
const REWIND = 64;

export class VfxBank {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly attrs: InstancedAttributes;
  /** 被覆蓋的活實例數（容量不足的指標）。 */
  overwritten = 0;
  /** 目前畫到第幾個槽位。 */
  used = 0;
  private head = 0;
  private readonly slot: Int16Array;
  private readonly gen: Int32Array;
  private readonly expires: Float64Array;

  constructor(name: string, geometry: THREE.BufferGeometry, material: THREE.ShaderMaterial, readonly capacity: number, renderOrder: number, private readonly clock: SlotClock) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geometry.index;
    g.setAttribute('position', geometry.getAttribute('position')!);
    g.instanceCount = 0;
    this.attrs = new InstancedAttributes(g, capacity, LAYOUT);
    this.slot = new Int16Array(capacity).fill(-1);
    this.gen = new Int32Array(capacity);
    this.expires = new Float64Array(capacity);
    // 還沒寫過的槽位：世代 −1，著色器一定剔除。
    this.attrs.array('aRef').fill(-1);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = renderOrder;
  }

  private free(i: number): boolean {
    const s = this.slot[i]!;
    return s < 0 || this.clock.generation(s) !== this.gen[i]! || this.clock.age(s) >= this.expires[i]!;
  }

  /** 配置一個槽位；expires = 句柄時間（Infinity = 直到句柄回收）。 */
  alloc(slot: number, gen: number, expires: number): number {
    const { capacity } = this;
    let i = this.head;
    for (let n = 0; n < SCAN; n++) {
      const k = (this.head + n) % capacity;
      if (this.free(k)) {
        i = k;
        break;
      }
    }
    if (!this.free(i)) this.overwritten++;
    this.head = (i + 1) % capacity;
    this.slot[i] = slot;
    this.gen[i] = gen;
    this.expires[i] = expires;
    if (i + 1 > this.used) this.used = i + 1;
    this.attrs.touch(i);
    return i;
  }

  /** 使用中的槽位數。 */
  live(): number {
    let n = 0;
    for (let i = 0; i < this.used; i++) if (!this.free(i)) n++;
    return n;
  }

  /** 每畫面：縮小繪製範圍、上傳改過的槽位；全部過期時不佔 draw call。 */
  update(enabled: boolean): void {
    while (this.used > 0 && this.free(this.used - 1)) this.used--;
    if (this.used === 0) this.head = 0;
    else if (this.head > REWIND) {
      let k = 0;
      while (k < REWIND && this.free(k)) k++;
      if (k === REWIND) this.head = 0;
    }
    this.attrs.flush();
    this.mesh.geometry.instanceCount = this.used;
    this.mesh.visible = enabled && this.used > 0;
  }

  clear(): void {
    this.slot.fill(-1);
    this.used = 0;
    this.head = 0;
    this.overwritten = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

export class VfxPool implements VfxLayerPool {
  readonly back: VfxBank;
  readonly front: VfxBank;
  enabled = true;

  constructor(readonly name: string, geometry: THREE.BufferGeometry, readonly material: THREE.ShaderMaterial, capacity: { front: number; back: number }, order: { front: number; back: number }, clock: SlotClock) {
    this.back = new VfxBank(`vfx:${name}`, geometry, material, capacity.back, order.back, clock);
    this.front = new VfxBank(`vfx:${name}:front`, geometry, material, capacity.front, order.front, clock);
  }

  get capacity(): number {
    return this.back.capacity + this.front.capacity;
  }

  get overwritten(): number {
    return this.back.overwritten + this.front.overwritten;
  }

  bank(front: boolean): VfxBank {
    return front ? this.front : this.back;
  }

  update(): void {
    this.back.update(this.enabled);
    this.front.update(this.enabled);
  }

  live(): number {
    return this.back.live() + this.front.live();
  }

  clear(): void {
    this.back.clear();
    this.front.clear();
  }

  dispose(): void {
    this.back.dispose();
    this.front.dispose();
    this.material.dispose();
  }
}
