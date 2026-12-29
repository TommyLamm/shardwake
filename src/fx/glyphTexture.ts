// 晶紋圖集的共用貼圖（M7-20）：掉落物、任務目標與導引線的著色器都取這一個 uniform。
// 一開始是 1 × 1 的替代貼圖（0 = 沒有字）；VfxTextures 在開機之後做好圖集時換上，所以不多一份貼圖、也不佔開機時間。
import * as THREE from 'three';
import { GLYPH_ATLAS } from '@/world/glyphs';

function placeholder(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat);
  t.needsUpdate = true;
  return t;
}

export const GLYPH_TEXTURE: { value: THREE.DataTexture } = { value: placeholder() };

/**
 * glyphEdge(index, p)：p ∈ [−1, 1]²（字形連同留白的格子），回傳到筆畫邊緣的有號距離（格子半寬 = 1；負 = 筆畫裡）。
 * 格子外與還沒做好圖集時回傳正值（沒有字）。
 */
export const GLSL_GLYPH = /* glsl */ `
uniform sampler2D tGlyph;
float glyphEdge(float index, vec2 p) {
  if (max(abs(p.x), abs(p.y)) > 0.98) return 1.0;
  float i = floor(index + 0.5);
  vec2 c = vec2(mod(i, ${GLYPH_ATLAS.cells}.0), floor(i / ${GLYPH_ATLAS.cells}.0));
  float v = textureLod(tGlyph, (c + p * 0.5 + 0.5) / ${GLYPH_ATLAS.cells}.0, 0.0).r;
  return (0.5 - v) * ${(4 * GLYPH_ATLAS.range / (4 + GLYPH_ATLAS.margin * 2)).toFixed(4)};
}
`;
