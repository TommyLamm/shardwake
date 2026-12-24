// 冷卻核心液氮噴口的配方（M7-10）：預警時口內冒出的霧，與噴發時有體積的錐形冰霧。
// 噴流的長度是口徑的幾倍各不相同，配方的高度又固定，所以每個比例一份（VENT_JETS，相差 ≤ 0.25 倍口徑）；
// 新增噴口時若比例不在表裡，tests/frozen-tomb.test.ts 會提醒。
import type { VfxRecipe } from '@/fx/vfx/VfxRecipe';

/** 噴流長度 ÷ 判定半徑。 */
export const VENT_JETS = [3.5, 4, 5, 6.5, 7.2, 8.5] as const;

const idOf = (ratio: number): string => `hazard.vent.jet${Math.round(ratio * 10)}`;

/** 最接近這個比例的噴流。 */
export const ventJetId = (ratio: number): string => idOf(VENT_JETS.reduce((a, b) => (Math.abs(b - ratio) < Math.abs(a - ratio) ? b : a)));

const jet = (H: number): VfxRecipe => ({
  id: idOf(H),
  name: `液氮噴流 ×${H}`,
  owner: 'environment',
  element: 'cryo',
  priority: 'P0',
  radius: 'gameplay',
  duration: 'hold',
  phases: {
    burst: {
      layers: [
        // 邊框 = 判定半徑；錐形往外張開到同一個半徑。
        { ring: 'teeth', frame: true, r: 1, width: 0.24, glow: 2, life: 'hold' },
        { beam: 'cone', r: 1, height: H * 1.15, grow: 0.12, glow: 1, alpha: 0.6, life: 'hold' },
        { beam: 'column', r: 0.3, height: H * 0.8, grow: 0.08, glow: 1.8, alpha: 0.7, life: 'hold' },
        { flipbook: 'smoke', matter: 'steam', loop: true, count: 9, size: [0.22, 0.95], area: [0, 0.2], height: [0, H * 0.12], rise: H * 0.82, out: 0.2, life: 0.55, alpha: 0.5, min: 'medium' },
        { shard: 'ice', count: 10, sizeM: [0.03, 0.09], reach: [0.5, 2.2], pitch: [58, 84], life: 0.9, secondary: true, motion: true },
        { light: 26, lightM: 9, life: 0.4, flash: true },
      ],
    },
    end: { layers: [{ flipbook: 'smoke', matter: 'steam', count: 4, size: [0.4, 1], area: [0, 0.3], height: [0.1, H * 0.4], rise: 0.8, life: 0.7, alpha: 0.35, secondary: true, min: 'medium' }] },
  },
});

/** 預警：閥門鬆開，霧從縫裡滲出來（沒有判定，掛在口上）。 */
export const VENT_BREATH: VfxRecipe = {
  id: 'hazard.vent.breath',
  name: '液氮噴口・口內的霧',
  owner: 'neutral',
  element: 'cryo',
  priority: 'P2',
  radius: 1,
  merge: false,
  phases: {
    burst: {
      layers: [
        { flipbook: 'smoke', matter: 'steam', count: 7, size: [0.22, 0.6], area: [0.1, 0.55], height: [0, 0.15], rise: 0.75, out: 0.35, life: 1.05, alpha: 0.5, secondary: true },
        { light: 5, lightM: 5, life: 1, pos: [0, 0.4, 0] },
      ],
    },
  },
};

export const VENT_RECIPES: readonly VfxRecipe[] = [...VENT_JETS.map(jet), VENT_BREATH];
