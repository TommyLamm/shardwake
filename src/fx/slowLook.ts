// 時間緩流的畫面（M7-07）：波前經過的地方退成略帶暖色的灰階，亮度不變；敵人、弱點、投射物、互動物與預警維持飽和。
// 併入現有的合成，不加 pass 也不加緩衝；強度為 0 時兩邊都直接跳過：
//   高、極致：世界合成（COMPOSITE_FRAGMENT）用深度還原位置，波前以外維持原色。
//   低、中：沒有深度貼圖，由調色（GradeEffect）整個畫面一起淡入。
import * as THREE from 'three';

export const SLOW_LOOK_CONFIG = {
  /** 去飽和的比例（0–1）；波前的最大半徑（m）與擴散、收回的秒數。 */
  amount: 0.86,
  radius: 40,
  open: 0.8,
  close: 0.45,
};

export const SLOW_LOOK = {
  /** 高、極致：強度、波前半徑（m）、波前亮度、發光的像素從多亮開始維持原色。 */
  uSlow: { value: new THREE.Vector4(0, 0, 0, 1) },
  /** 波的中心（世界座標）。 */
  uSlowPos: { value: new THREE.Vector3() },
  /** 低、中：整個畫面的強度。 */
  uSlowFlat: new THREE.Uniform(0),
};

const ease = (x: number): number => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3;

/** 波前的半徑：t = 開始後的秒數。40 m 之後很快掃過遠景與天空。 */
export function slowFront(t: number, c = SLOW_LOOK_CONFIG): number {
  return c.radius * ease(t / c.open) + 900 * Math.max(0, t - c.open * 0.6) ** 2;
}

/** 收回的半徑：t = 結束後的秒數；close 秒後為 0。 */
export function slowRecall(t: number, c = SLOW_LOOK_CONFIG): number {
  const k = 1 - Math.min(1, Math.max(0, t / c.close));
  return c.radius * k ** 3 + 600 * Math.max(0, k - 0.75);
}

/**
 * 保持亮度的去飽和（線性空間）。keep = 維持原色的比例。
 * 暖灰的三個頻道乘上亮度權重後等於 1，所以亮度不變。
 */
export const GLSL_SLOW = /* glsl */ `
const vec3 SLOW_WARM = vec3( 1.045, 0.998, 0.887 );
vec3 slowTone( vec3 c, float amount, float keep ) {
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  return mix( c, SLOW_WARM * l, amount * ( 1.0 - keep ) );
}
/** 戰鬥用的飽和色（預警紅、弱點、投射物）：最亮與最暗的頻道差很多，而且不是天空的藍。 */
float slowKeep( vec3 c, float bright ) {
  float hi = max( c.r, max( c.g, c.b ) );
  float lo = min( c.r, min( c.g, c.b ) );
  float sat = ( hi - lo ) / max( hi, 1e-4 );
  return smoothstep( 0.62, 0.82, sat ) * smoothstep( bright * 0.5, bright, hi );
}
`;
