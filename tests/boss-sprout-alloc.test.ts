// 萌芽主機的外觀每個畫面不配置物件（M7-16）。單獨一個檔案：量的是 heap，不能和其他測試共用同一個執行環境。
import { expect, it } from 'vitest';
import { SPROUT_MIND } from '@/boss/sproutMind';
import type { SproutBody } from '@/boss/visuals/sprout/SproutBody';
import { bossVisualRig } from './helpers/bossVisualRig';

it.each(SPROUT_MIND.attacks.map((a) => [a.id, a] as const))('%s：同一個狀態連畫，每張的配置量 < 5 KB（只剩引擎裝箱的浮點數；鑄核巨像同樣量法是 2.5–5.5 KB）', (_id, a) => {
  const r = bossVisualRig<SproutBody>(SPROUT_MIND);
  r.phase(1);
  r.sys.startAttack(a);
  r.run(1.1);
  let t = r.time();
  const draw = (n: number): void => {
    for (let i = 0; i < n; i++) r.vis.render(1, (t += 1e-4), 1e-4);
  };
  draw(3000);
  const use: number[] = [];
  for (let k = 0; k < 9; k++) {
    const from = process.memoryUsage().heapUsed;
    draw(200);
    use.push((process.memoryUsage().heapUsed - from) / 200);
  }
  // 中途遇到垃圾回收的那一段是負的，不算；其餘取最小的一段。
  const clean = use.filter((v) => v > 0);
  expect(clean.length).toBeGreaterThan(4);
  expect(Math.min(...clean)).toBeLessThan(5000);
  r.vis.dispose();
}, 60_000);
