// 玩家中了元素傷害時，手上的槍結霜、發紅或沾上酸液（M7-17）：約 1.6 秒褪掉。
// 只改共用材質的顏色與自發光（uniform），不加網格、不改著色器，所以不會多編譯；沒有作用時顏色完全還原。
import * as THREE from 'three';
import { CAST_COLOSSUS_ID } from '@/boss/castColossus';
import { FROST_VEIN_ID } from '@/boss/frostVein';
import type { ElementId } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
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

interface Base {
  color: THREE.Color;
  emissive: THREE.Color;
  intensity: number;
}

const FROST = new THREE.Color('#c9e2ee');
const CHAR = new THREE.Color('#1c1713');

export class AfflictionTint implements GameSystem {
  readonly name = 'affliction';
  readonly order = SystemOrder.fx + 2;
  element: ElementId | null = null;
  level = 0;
  private readonly base = new Map<THREE.MeshStandardMaterial, Base>();
  private readonly glow = new THREE.Color();
  private readonly off: () => void;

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

  render(_alpha: number, frame: Readonly<FrameInfo>): void {
    if (this.level <= 0 || !this.element) return;
    this.level = Math.max(0, this.level - frame.dt / Math.max(0.05, AFFLICTION_CONFIG.fade));
    const el = this.element;
    const k = this.level * this.level * (3 - 2 * this.level);
    const cover = k * (el === 'cryo' ? AFFLICTION_CONFIG.frost : AFFLICTION_CONFIG.char);
    this.glow.set(roleColor(el));
    for (const m of this.materials.values()) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      let b = this.base.get(m);
      if (!b) this.base.set(m, (b = { color: m.color.clone(), emissive: m.emissive.clone(), intensity: m.emissiveIntensity }));
      m.color.copy(b.color).lerp(el === 'cryo' ? FROST : CHAR, cover);
      m.emissive.copy(b.emissive).multiplyScalar(b.intensity).lerp(this.glow, k * AFFLICTION_CONFIG.glow[el]);
      m.emissiveIntensity = 1;
      if (this.level > 0) continue;
      m.color.copy(b.color);
      m.emissive.copy(b.emissive);
      m.emissiveIntensity = b.intensity;
    }
    if (this.level <= 0) this.element = null;
  }

  dispose(): void {
    this.off();
  }
}
