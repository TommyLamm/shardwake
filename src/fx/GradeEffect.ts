// 調色（M6-03）：色調映射之後的對比、飽和度與暗部／亮部色偏。數值來自色調檔的 post.grade*，全部是 uniform。
import * as THREE from 'three';
import { BlendFunction, Effect } from 'postprocessing';

const FRAGMENT = /* glsl */ `
uniform float contrast;
uniform float saturation;
uniform vec3 shadowTint;
uniform vec3 highlightTint;
uniform float amount;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = clamp(inputColor.rgb, 0.0, 1.0);
  // 在接近人眼感受的空間（開根號）裡繞著中間調加對比。
  vec3 g = sqrt(c);
  g = clamp((g - 0.5) * contrast + 0.5, 0.0, 1.0);
  float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(l), g, saturation);
  vec3 tint = mix(shadowTint, highlightTint, smoothstep(0.15, 0.85, l)) * 2.0;
  g = clamp(mix(g, g * tint, amount), 0.0, 1.0);
  outputColor = vec4(g * g, inputColor.a);
}
`;

export interface GradeConfig {
  gradeContrast: number;
  gradeSaturation: number;
  gradeShadow: number;
  gradeHighlight: number;
  gradeAmount: number;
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
  }
}
