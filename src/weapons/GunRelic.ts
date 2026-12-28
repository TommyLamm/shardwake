// 傳說、原型與手套的特徵（M7-18）。全部只有外觀，狀態只在記憶體裡，不寫進存檔。
//
// - 傳說：機匣兩側的晶紋常亮，光慢慢流過；用這把槍擊殺一次亮一段，七段全滿後，下一次擊殺有特別的爆散，然後從頭累積。
// - 原型：機匣左側懸浮四片碎晶，慢慢公轉、開火時加速；換彈時散開，裝好的同時重新組合。
// - 手套：前臂上的四色晶紋平常很暗，投手雷、開超載、射抓鉤時對應的那幾種亮起。
// 晶紋都畫在發光條的程式裡（overclockGlow 的 uniform）；碎晶用內建的標準材質，不多著色器程式。
import * as THREE from 'three';
import type { DamageInfo } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { roleColor } from '@/fx/language/VisualLanguage';
import { ENGRAVING_STEPS, GLOVE_ELEMENTS, OVERCLOCK_GLOW } from '@/weapons/overclockGlow';
import type { ModelLayout } from '@/weapons/weaponLayout';

export interface GunRelicConfig {
  /** 晶紋流動的速度倍率。 */
  flow: number;
  /** 碎晶：大小（m）、公轉半徑（m）、平常與開火時的轉速（弧度/s）、每發加多少、換彈時散開多遠（m）。 */
  shardSize: number;
  orbit: number;
  idleSpin: number;
  shotSpin: number;
  spinDecay: number;
  scatter: number;
  /** 手套晶紋亮起後幾秒變暗。 */
  gloveFade: number;
}

export const GUN_RELIC_CONFIG: GunRelicConfig = { flow: 1, shardSize: 0.0115, orbit: 0.027, idleSpin: 0.9, shotSpin: 7, spinDecay: 2.4, scatter: 0.05, gloveFade: 0.9 };

export const GUN_RELIC_PANEL: ConfigSchema<GunRelicConfig> = {
  flow: { label: '傳說晶紋流動 ×', min: 0, max: 4, step: 0.05 },
  shardSize: { label: '原型碎晶大小 m', min: 0.002, max: 0.03, step: 0.0005 },
  orbit: { label: '原型公轉半徑 m', min: 0, max: 0.08, step: 0.001 },
  idleSpin: { label: '原型平常轉速', min: 0, max: 10, step: 0.1 },
  shotSpin: { label: '原型每發加速', min: 0, max: 30, step: 0.5 },
  spinDecay: { label: '原型轉速衰減 1/s', min: 0.1, max: 10, step: 0.1 },
  scatter: { label: '原型換彈散開 m', min: 0, max: 0.3, step: 0.005 },
  gloveFade: { label: '手套晶紋變暗 s', min: 0.1, max: 5, step: 0.05 },
};

/** 哪一種手雷點亮哪些晶紋（電弧、熾熱、腐蝕、極寒）。 */
const GRENADE_GLYPHS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  frag: [0, 1, 0, 0],
  arc: [1, 0, 0, 0],
  cryo: [0, 0, 0, 1],
  singularity: [1, 0, 0, 1],
  sticky: [0, 0, 1, 0],
};
const ALL = [1, 1, 1, 1] as const;
const GRAPPLE = [1, 0, 0, 0] as const;
const SHARDS = 4;

/** 這把槍在這一畫面的樣子。 */
export interface RelicFrame {
  dt: number;
  time: number;
  rarity: string | undefined;
  weaponId: string;
  layout: ModelLayout | null;
  /** 換彈進度 0..1（0 = 沒有在換）。 */
  reload: number;
  /** 軌道狙擊距離下一發的充能 0..1；其他武器 −1。 */
  charge: number;
  visible: boolean;
}

/** 傳說武器的擊殺次數（純邏輯，只在記憶體）：滿七次之後，下一次擊殺觸發爆散並歸零。 */
export class RelicCounter {
  private readonly kills = new Map<string, number>();

  count(id: string): number {
    return this.kills.get(id) ?? 0;
  }

  full(id: string): boolean {
    return this.count(id) >= ENGRAVING_STEPS;
  }

  /** 擊殺一次；回傳 true = 這一次要爆散。 */
  kill(id: string): boolean {
    if (this.full(id)) {
      this.kills.set(id, 0);
      return true;
    }
    this.kills.set(id, this.count(id) + 1);
    return false;
  }
}

export interface GunRelicOptions {
  bus?: EventBus<GameEvents> | undefined;
  /** 欄位裡這把武器的稀有度（不在手上時為 undefined）。 */
  rarityOf: (weaponId: string) => string | undefined;
  /** 全滿後的那一次擊殺：在這個位置播放爆散。 */
  onBurst?: (d: Readonly<DamageInfo>) => void;
  config?: GunRelicConfig;
}

export class GunRelic {
  readonly config: GunRelicConfig;
  readonly counter = new RelicCounter();
  /** 原型的碎晶；加在槍的動畫節點下。 */
  readonly root = new THREE.Group();
  private readonly geometry = new THREE.OctahedronGeometry(1);
  private readonly material = new THREE.MeshStandardMaterial({ color: '#d8d2c2', roughness: 0.25, metalness: 0.1, emissive: new THREE.Color(roleColor('aegis')), emissiveIntensity: 0.16 });
  private readonly shards: THREE.Mesh[] = [];
  private readonly glove = [0, 0, 0, 0];
  private spin = 0;
  private angle = 0;
  /** 平滑後的亮起比例：新的一段慢慢點亮。 */
  private lit = 0;
  private litOf = '';
  private readonly offs: (() => void)[] = [];

  constructor(private readonly o: GunRelicOptions) {
    this.config = o.config ?? GUN_RELIC_CONFIG;
    this.root.name = 'vm:relic';
    this.material.name = 'vm:relic';
    for (let i = 0; i < SHARDS; i++) {
      const m = new THREE.Mesh(this.geometry, this.material);
      m.name = `vm:relic${i}`;
      m.frustumCulled = false;
      this.shards.push(m);
      this.root.add(m);
    }
    this.root.visible = false;
    const bus = o.bus;
    if (!bus) return;
    this.offs.push(
      bus.on('weapon:fire', () => (this.spin = Math.min(30, this.spin + this.config.shotSpin))),
      bus.on('combat:damage', (d) => this.onDamage(d)),
      bus.on('player:grenade', (e) => e.phase === 'throw' && this.light(GRENADE_GLYPHS[e.type] ?? ALL)),
      bus.on('player:overdrive', (e) => e.phase === 'start' && this.light(ALL)),
      bus.on('player:grappleFire', () => this.light(GRAPPLE)),
    );
  }

  /** 這把傳說武器已經全滿：彈道多一點亮度（WeaponFx.isCharged）。 */
  charged(weaponId: string): boolean {
    return this.o.rarityOf(weaponId) === 'legendary' && this.counter.full(weaponId);
  }

  private light(k: readonly [number, number, number, number]): void {
    for (let i = 0; i < 4; i++) this.glove[i] = Math.max(this.glove[i]!, k[i]!);
  }

  private onDamage(d: Readonly<DamageInfo>): void {
    if (!d.isKill || d.source !== 'player' || this.o.rarityOf(d.weaponId) !== 'legendary') return;
    if (this.counter.kill(d.weaponId)) this.o.onBurst?.(d);
  }

  update(f: Readonly<RelicFrame>): void {
    const c = this.config;
    const g = OVERCLOCK_GLOW;
    const decay = Math.exp(-f.dt / Math.max(0.05, c.gloveFade * 0.45));
    for (let i = 0; i < 4; i++) {
      const v = this.glove[i]! * decay;
      this.glove[i] = v < 0.004 ? 0 : v;
      g.uGloveColor.value[i]!.set(roleColor(GLOVE_ELEMENTS[i]!));
    }
    g.uGlove.value.set(this.glove[0]!, this.glove[1]!, this.glove[2]!, this.glove[3]!);

    // 傳說。
    const legendary = f.rarity === 'legendary';
    const want = legendary ? Math.min(1, this.counter.count(f.weaponId) / ENGRAVING_STEPS) : 0;
    if (this.litOf !== f.weaponId) {
      this.litOf = f.weaponId;
      this.lit = want;
    }
    this.lit += (want - this.lit) * (1 - Math.exp(-f.dt * 7));
    if (Math.abs(want - this.lit) < 0.002) this.lit = want;
    g.uRelic.value.set(legendary ? 1 : 0, this.lit, (f.time * c.flow) % 1000, f.charge);

    // 原型。
    const show = f.visible && f.rarity === 'prototype' && f.layout !== null;
    this.root.visible = show;
    this.spin *= Math.exp(-f.dt * c.spinDecay);
    if (!show) return;
    const l = f.layout!;
    this.angle = (this.angle + (c.idleSpin + this.spin) * f.dt) % (Math.PI * 200);
    // 機匣左側（畫面看得到的那一側）、低於瞄準線，不會擋住準星。
    const midZ = (l.receiverFront + l.receiverRear) / 2 - Math.abs(l.receiverRear - l.receiverFront) * 0.05;
    this.root.position.set(-0.078, l.axisY + 0.012, midZ);
    // 換彈：前三成散開，最後兩成五收回；在既有的換彈時間內完成。
    const p = f.reload;
    const out = p > 0 && p < 1 ? smooth(p / 0.3) * (1 - smooth((p - 0.75) / 0.25)) : 0;
    for (let i = 0; i < SHARDS; i++) {
      const m = this.shards[i]!;
      if (i === 0) {
        // 中央的主晶：換彈時縮小，其他三片繞著它。
        m.position.set(0, Math.sin(f.time * 1.7) * 0.0015, 0);
        m.rotation.set(0.3, this.angle * 0.6, 0.15);
        m.scale.set(c.shardSize * 0.8, c.shardSize * 1.9, c.shardSize * 0.8).multiplyScalar(1 - 0.55 * out);
        continue;
      }
      const a = this.angle + ((i - 1) * Math.PI * 2) / (SHARDS - 1);
      const r = c.orbit + out * c.scatter;
      m.position.set(Math.cos(a) * r * 0.55, Math.sin(a) * r, Math.sin(a * 0.5 + i) * r * 0.4 - out * c.scatter * (i - 2) * 0.6);
      m.rotation.set(a * 0.8 + out * 3 * i, a, i);
      m.scale.set(c.shardSize * 0.45, c.shardSize * 1.05, c.shardSize * 0.45);
    }
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    this.root.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    OVERCLOCK_GLOW.uRelic.value.set(0, 0, 0, -1);
    OVERCLOCK_GLOW.uGlove.value.set(0, 0, 0, 0);
  }
}

function smooth(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
