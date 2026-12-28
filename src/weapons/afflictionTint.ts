// 槍身表面的合成器：所有會暫時改槍模共用材質的效果都在這裡疊起來，原始值只存一份，沒有作用時完全還原。
//   1. 環境附著（M7-18）：在冷卻核心結薄霜、鍛神祭壇落灰、聖林沾花粉；停留約 20 秒才明顯，離開後消退。
//   2. 中了元素傷害（M7-17）：結霜、發紅或沾上酸液，約 1.6 秒褪掉。
//   3. 機槍的旋轉槍管隨熱量由暗轉紅（M7-18；userData.vmPart = 'barrel' 的材質）。
// 只改顏色、粗糙度與自發光（uniform），不加網格、不改著色器，所以不會多編譯。發光條不在這裡（overclockGlow）。
import * as THREE from 'three';
import { CAST_COLOSSUS_ID } from '@/boss/castColossus';
import { FROST_VEIN_ID } from '@/boss/frostVein';
import type { ElementId } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { roleColor } from '@/fx/language/VisualLanguage';

export const AFFLICTION_CONFIG = {
  /** 褪掉的秒數。 */
  fade: 1.6,
  /** 霜蓋住多少原本的顏色；其他元素只變暗。 */
  frost: 0.4,
  char: 0.35,
  /** 自發光的強度。 */
  glow: { cryo: 0.018, thermal: 0.05, corrosive: 0.03, arc: 0.05 } as Record<ElementId, number>,
};

/** 會讓玩家中元素的來源（傷害事件的 weaponId 開頭）。 */
const SOURCES: readonly (readonly [string, ElementId])[] = [
  ['hazard:vent', 'cryo'],
  [`${FROST_VEIN_ID}:`, 'cryo'],
  ['hazard:molten', 'thermal'],
  [`${CAST_COLOSSUS_ID}:`, 'thermal'],
  ['hazard:spores', 'corrosive'],
];

export const afflictionOf = (weaponId: string): ElementId | null => SOURCES.find(([p]) => weaponId.startsWith(p))?.[1] ?? null;

/** 環境附著的種類。 */
export type AccretionId = 'frost' | 'ash' | 'pollen';

export const ACCRETION_CONFIG = {
  /** 停留幾秒開始出現、到幾秒完全蓋上；離開後幾秒消退。 */
  from: 8,
  full: 20,
  fade: 5,
  /** 蓋住多少原本的顏色。 */
  cover: 0.34,
};

export const ACCRETION_PANEL: ConfigSchema<typeof ACCRETION_CONFIG> = {
  from: { label: '停留幾秒開始', min: 0, max: 60, step: 0.5 },
  full: { label: '停留幾秒蓋滿', min: 0.5, max: 120, step: 0.5 },
  fade: { label: '離開後消退 s', min: 0.1, max: 30, step: 0.1 },
  cover: { label: '蓋住的比例', min: 0, max: 1, step: 0.01 },
};

const ACCRETION: Readonly<Record<AccretionId, { color: THREE.Color; roughness: number; cover: number }>> = {
  // cover：淺色的霜與花粉蓋在深色槍身上很顯眼，所以蓋得比灰燼少。
  frost: { color: new THREE.Color('#d3e4ec'), roughness: 0.85, cover: 0.5 },
  ash: { color: new THREE.Color('#6d655c'), roughness: 1, cover: 1 },
  pollen: { color: new THREE.Color('#cdb768'), roughness: 0.95, cover: 0.3 },
};

/** 生態區 → 附著的種類；其他區域沒有。 */
export const BIOME_ACCRETION: Readonly<Partial<Record<string, AccretionId>>> = { coolantCore: 'frost', forgeWorks: 'ash', domeGarden: 'pollen' };

/** 槍管的熱色：暗紅 → 橙紅（自發光的線性倍率在 render 乘上熱量）。 */
const BARREL_HOT = new THREE.Color('#ff3a10');
const BARREL_GLOW = 1.5;

interface Base {
  color: THREE.Color;
  emissive: THREE.Color;
  intensity: number;
  roughness: number;
}

const FROST = new THREE.Color('#c9e2ee');
const CHAR = new THREE.Color('#1c1713');
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export class AfflictionTint implements GameSystem {
  readonly name = 'affliction';
  readonly order = SystemOrder.fx + 2;
  element: ElementId | null = null;
  level = 0;
  /** 目前所在環境的附著（null = 沒有）；由 main 依生態區設定。 */
  zone: AccretionId | null = null;
  /** 附著的種類、停留秒數與程度 0..1。 */
  accretion: AccretionId | null = null;
  stay = 0;
  cover = 0;
  /** 旋轉槍管的熱量 0..1（每畫面由 main 設定）。 */
  barrelHeat = 0;
  private readonly base = new Map<THREE.MeshStandardMaterial, Base>();
  private readonly glow = new THREE.Color();
  private readonly off: () => void;
  /** 上一次寫進材質的狀態；沒有改變就不重算。 */
  private readonly applied: { kind: AccretionId | null; cover: number; level: number; heat: number } = { kind: null, cover: 0, level: 0, heat: 0 };

  constructor(bus: EventBus<GameEvents>, private readonly materials: ReadonlyMap<string, THREE.Material>) {
    this.off = bus.on('player:damaged', (e) => {
      const el = e.blocked ? null : afflictionOf(e.weaponId);
      if (el) this.hit(el);
    });
  }

  hit(element: ElementId): void {
    this.element = element;
    this.level = 1;
  }

  /** 環境附著的時間：同一種環境持續累積，離開（或換成另一種）先消退。 */
  private accrete(dt: number): void {
    const c = ACCRETION_CONFIG;
    if (this.zone && (this.accretion === null || this.accretion === this.zone)) {
      this.accretion = this.zone;
      this.stay = Math.min(c.full, this.stay + dt);
    } else if (this.stay > 0) {
      // 還沒看得到之前離開：直接歸零；看得到之後依消退時間退回。
      this.stay = this.stay <= c.from ? 0 : this.stay - (dt * (c.full - c.from)) / Math.max(0.05, c.fade);
      if (this.stay <= c.from) this.stay = 0;
    }
    if (this.stay <= 0) this.accretion = this.zone;
    this.cover = this.accretion ? smooth((this.stay - c.from) / Math.max(0.01, c.full - c.from)) * c.cover : 0;
  }

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    if (frame.dt > 0) this.accrete(frame.dt);
    if (this.level > 0) this.level = Math.max(0, this.level - frame.dt / Math.max(0.05, AFFLICTION_CONFIG.fade));
    const heat = Math.min(1, Math.max(0, this.barrelHeat));
    const a = this.applied;
    const el = this.level > 0 ? this.element : null;
    const kind = this.cover > 0 ? this.accretion : null;
    if (!el && kind === a.kind && a.cover === this.cover && a.level === this.level && a.heat === heat) return;
    a.kind = kind;
    a.cover = this.cover;
    a.level = this.level;
    a.heat = heat;
    const k = smooth(this.level);
    const tint = el ? k * (el === 'cryo' ? AFFLICTION_CONFIG.frost : AFFLICTION_CONFIG.char) : 0;
    if (el) this.glow.set(roleColor(el));
    const env = this.cover > 0 && this.accretion ? ACCRETION[this.accretion] : null;
    for (const m of this.materials.values()) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      const hot = m.userData.vmPart === 'barrel' ? heat * heat : 0;
      let b = this.base.get(m);
      if (!b) {
        if (!env && !el && hot <= 0) continue;
        this.base.set(m, (b = { color: m.color.clone(), emissive: m.emissive.clone(), intensity: m.emissiveIntensity, roughness: m.roughness }));
      }
      m.color.copy(b.color);
      m.emissive.copy(b.emissive);
      m.emissiveIntensity = b.intensity;
      m.roughness = b.roughness;
      if (env) {
        // 很深的布料與聚合物再少一點，留住明暗對比。
        const lum = 0.2126 * b.color.r + 0.7152 * b.color.g + 0.0722 * b.color.b;
        m.color.lerp(env.color, this.cover * env.cover * (0.3 + 0.7 * Math.min(1, lum * 6)));
        m.roughness += (env.roughness - m.roughness) * this.cover;
      }
      if (!el && hot <= 0) continue;
      m.emissive.multiplyScalar(b.intensity);
      m.emissiveIntensity = 1;
      if (el) {
        m.color.lerp(el === 'cryo' ? FROST : CHAR, tint);
        m.emissive.lerp(this.glow, k * AFFLICTION_CONFIG.glow[el]);
      }
      if (hot > 0) {
        m.emissive.r += BARREL_HOT.r * hot * BARREL_GLOW;
        m.emissive.g += BARREL_HOT.g * hot * hot * BARREL_GLOW;
        m.emissive.b += BARREL_HOT.b * hot * BARREL_GLOW;
      }
    }
    if (this.level <= 0) this.element = null;
  }

  dispose(): void {
    this.off();
  }
}
