// 調色（M6-03）：色調映射之後的對比、飽和度與暗部／亮部色偏。數值來自色調檔的 post.grade*，全部是 uniform。
import * as THREE from 'three';
import { BlendFunction, Effect } from 'postprocessing';
import { GLSL_SLOW, SLOW_LOOK } from '@/fx/slowLook';

const FRAGMENT = /* glsl */ `
uniform float contrast;
uniform float saturation;
uniform vec3 shadowTint;
uniform vec3 highlightTint;
uniform float amount;
uniform float balance;
uniform float slow; // 時間緩流（低、中畫質；高、極致由世界合成處理）
${GLSL_SLOW}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = clamp(inputColor.rgb, 0.0, 1.0);
  // 在接近人眼感受的空間（開根號）裡繞著中間調加對比。
  vec3 g = sqrt(c);
  g = clamp((g - 0.5) * contrast + 0.5, 0.0, 1.0);
  float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l), g, saturation);
  vec3 tint = mix(shadowTint, highlightTint, smoothstep(balance - 0.35, balance + 0.35, l)) * 2.0;
  g = clamp(mix(g, g * tint, amount), 0.0, 1.0);
  // alpha 固定為 1：場景緩衝的 alpha 是表面標記（M7-03），留著會讓畫布透出網頁底色。
  vec3 o = g * g;
  if (slow > 0.0) {
    // 場景緩衝的 alpha：0.5 = 物件（敵人、互動物）。
    float object = step(0.47, inputColor.a) * step(inputColor.a, 0.75);
    o = slowTone(o, slow, max(object, slowKeep(o, 0.3)));
  }
  outputColor = vec4(o, 1.0);
}
`;

export interface GradeConfig {
  gradeContrast: number;
  gradeSaturation: number;
  gradeShadow: number;
  gradeHighlight: number;
  gradeAmount: number;
  /** 暗部與亮部的分界（M7-03；0.5 = 與之前相同）。 */
  gradeBalance: number;
}

export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', FRAGMENT, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform>([
        ['contrast', new THREE.Uniform(1)],
        ['saturation', new THREE.Uniform(1)],
        ['shadowTint', new THREE.Uniform(new THREE.Vector3(0.5, 0.5, 0.5))],
        ['highlightTint', new THREE.Uniform(new THREE.Vector3(0.5, 0.5, 0.5))],
        ['amount', new THREE.Uniform(0)],
        ['balance', new THREE.Uniform(0.5)],
        ['slow', SLOW_LOOK.uSlowFlat],
      ]),
    });
  }

  apply(c: GradeConfig): void {
    const rgb = (hex: number, out: THREE.Vector3): void => void out.set(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
    this.uniforms.get('contrast')!.value = c.gradeContrast;
    this.uniforms.get('saturation')!.value = c.gradeSaturation;
    rgb(c.gradeShadow, this.uniforms.get('shadowTint')!.value as THREE.Vector3);
    rgb(c.gradeHighlight, this.uniforms.get('highlightTint')!.value as THREE.Vector3);
    this.uniforms.get('amount')!.value = c.gradeAmount;
    this.uniforms.get('balance')!.value = c.gradeBalance;
  }
}
