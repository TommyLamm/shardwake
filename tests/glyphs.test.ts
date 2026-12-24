// 晶紋（M7-01）：筆畫規則、對稱比例、互不相似、圖集可重現。
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { GLYPH_ATLAS, glyphAtlas, glyphDistance, glyphMask, GLYPHS, glyphSvgPath, glyphUv, isMirrored, maskIou, playerRing, WARDEN_IDS, wardenGlyphs } from '@/world/glyphs';

describe('晶紋筆畫', () => {
  it('24 個字形、四位守序者各 6 個；id 與圖集格子固定', () => {
    expect(GLYPHS.length).toBe(24);
    GLYPHS.forEach((g, i) => expect(g.index).toBe(i));
    for (const w of WARDEN_IDS) expect(wardenGlyphs(w).map((g) => g.id)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `${w}.${n}`));
    expect(new Set(GLYPHS.map((g) => g.name)).size).toBe(24);
  });

  it('每個 2–4 段；端點、圓心在 5 × 5 格點上；圓弧角度是 15 度的倍數', () => {
    const grid = (p: readonly number[]) => p.every((v) => Number.isInteger(v) && v >= 0 && v <= 4);
    for (const g of GLYPHS) {
      expect(g.strokes.length, g.id).toBeGreaterThanOrEqual(2);
      expect(g.strokes.length, g.id).toBeLessThanOrEqual(4);
      for (const s of g.strokes) {
        if (s.t === 'line') expect(grid(s.a) && grid(s.b), g.id).toBe(true);
        else expect(grid(s.c), g.id).toBe(true);
        if (s.t === 'arc') {
          expect(s.r * 2, g.id).toBe(Math.round(s.r * 2));
          expect(s.to - s.from > 0 && s.to - s.from <= 360 && s.from % 15 === 0 && s.to % 15 === 0, g.id).toBe(true);
        }
      }
    }
  });

  it('左右不對稱的不超過一半', () => {
    const odd = GLYPHS.filter((g) => !isMirrored(g));
    expect(odd.length).toBeGreaterThan(0);
    expect(odd.length).toBeLessThanOrEqual(12);
  });

  it('兩兩的重疊比例 < 0.8', () => {
    const masks = GLYPHS.map((g) => glyphMask(g, 64));
    let worst = { iou: 0, pair: '' };
    for (let i = 0; i < 24; i++)
      for (let j = i + 1; j < 24; j++) {
        const iou = maskIou(masks[i]!, masks[j]!);
        if (iou > worst.iou) worst = { iou, pair: `${GLYPHS[i]!.id} ${GLYPHS[j]!.id}` };
      }
    expect(worst.iou, worst.pair).toBeLessThan(0.8);
  });

  it('己方技能環取四組各一個', () => {
    for (let v = -1; v < 8; v++) expect(playerRing(v).map((g) => g.warden)).toEqual([...WARDEN_IDS]);
    expect(playerRing(2).map((g) => g.id)).toEqual(['ringbearer.3', 'sleeper.3', 'smith.3', 'grower.3']);
  });
});

describe('晶紋圖集', () => {
  it('固定結果（改字形時一起更新這個雜湊）', () => {
    const a = glyphAtlas();
    expect(a.length).toBe(512 * 512);
    expect(glyphAtlas()).toBe(a);
    expect(createHash('sha256').update(a).digest('hex').slice(0, 16)).toBe('1de6859a29a0d346');
  });

  it('0.5 = 筆畫邊緣；格子邊界是空的（不會滲到隔壁）', () => {
    const a = glyphAtlas();
    const { size, cells, margin } = GLYPH_ATLAS;
    const at = (index: number, x: number, y: number): number => {
      const uv = glyphUv(index);
      const s = 1 / cells / (4 + margin * 2);
      return a[Math.floor((uv.v0 + (y + margin) * s) * size) * size + Math.floor((uv.u0 + (x + margin) * s) * size)]!;
    };
    for (const g of GLYPHS) {
      const s = g.strokes[0]!;
      const p = s.t === 'line' ? s.a : s.t === 'dot' ? s.c : ([s.c[0] + s.r * Math.cos((s.from * Math.PI) / 180), s.c[1] + s.r * Math.sin((s.from * Math.PI) / 180)] as const);
      expect(glyphDistance(g, p[0], p[1])).toBeLessThan(0);
      expect(at(g.index, p[0], p[1]), g.id).toBeGreaterThan(140);
    }
    for (let c = 0; c < cells; c++) for (let i = 0; i < size; i++) for (const e of [Math.ceil((c * size) / cells), Math.ceil(((c + 1) * size) / cells) - 1]) expect(Math.max(a[i * size + e]!, a[e * size + i]!)).toBeLessThanOrEqual(8);
  });

  it('SVG 路徑可用', () => {
    for (const g of GLYPHS) expect(glyphSvgPath(g)).toMatch(/^M[-\d. MLAh]+$/);
  });
});
