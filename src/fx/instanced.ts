// GPU 實例化特效的共用工具（M1-11）：基底四邊形、實例屬性與「只上傳改過的範圍」。
// 火花、曳光、彈孔、爆炸、電漿投射物都是「一個網格 + InstancedBufferGeometry + ShaderMaterial」：一個 draw call，
// 動畫（位置、淡出）在頂點著色器依 uTime 與每個實例的出生時間計算，CPU 只在生成時寫入一個槽位。
import * as THREE from 'three';

/** 四邊形：x、y ∈ [-1, 1]（along = false）或 x ∈ [0, 1]、y ∈ [-1, 1]（along = true，沿線段的特效）。 */
export function createQuadGeometry(along = false): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  const x0 = along ? 0 : -1;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x0, -1, 0, 1, -1, 0, 1, 1, 0, x0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = 0;
  return g;
}

/** 實例屬性群組：以槽位寫入，記錄改過的範圍，flush() 時只上傳那一段（環狀繞回時上傳整段）。 */
export class InstancedAttributes {
  readonly attributes: Record<string, THREE.InstancedBufferAttribute> = {};
  /** 同一組屬性的陣列（flush 時不再以 Object.values 配置，M1-16）。 */
  private readonly list: THREE.InstancedBufferAttribute[] = [];
  /** 每個屬性重複使用同一個更新範圍（addUpdateRange 每次都配置一個物件，M7-18）。 */
  private readonly ranges: { start: number; count: number }[] = [];
  private lo = Infinity;
  private hi = -1;

  constructor(
    readonly geometry: THREE.InstancedBufferGeometry,
    readonly capacity: number,
    layout: Record<string, number>,
  ) {
    for (const [name, size] of Object.entries(layout)) {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      attr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attr);
      this.attributes[name] = attr;
      this.list.push(attr);
      this.ranges.push({ start: 0, count: 0 });
    }
  }

  array(name: string): Float32Array {
    return this.attributes[name]!.array as Float32Array;
  }

  /** 標記槽位 i 已改寫。 */
  touch(i: number): void {
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
  }

  get dirty(): boolean {
    return this.hi >= this.lo;
  }

  /** 上傳改過的範圍。上一次的還沒送出（那一畫面沒有繪製）時併進來，否則那些槽位永遠不會到 GPU。 */
  flush(): void {
    if (this.hi < this.lo) return;
    for (let k = 0; k < this.list.length; k++) {
      const attr = this.list[k]!;
      const range = this.ranges[k]!;
      const pending = attr.updateRanges;
      let lo = this.lo * attr.itemSize;
      let hi = (this.hi + 1) * attr.itemSize;
      for (let i = 0; i < pending.length; i++) {
        const r = pending[i]!;
        lo = Math.min(lo, r.start);
        hi = Math.max(hi, r.start + r.count);
      }
      attr.clearUpdateRanges();
      range.start = lo;
      range.count = hi - lo;
      pending.push(range);
      attr.needsUpdate = true;
    }
    this.lo = Infinity;
    this.hi = -1;
  }
}

/** 線性 HDR 顏色（sRGB hex × 強度）寫入陣列。 */
export function writeColor(arr: Float32Array, offset: number, color: THREE.Color, intensity: number): void {
  arr[offset] = color.r * intensity;
  arr[offset + 1] = color.g * intensity;
  arr[offset + 2] = color.b * intensity;
}

/** 畫在畫面外的退化頂點（實例過期時）。 */
export const GLSL_CULL = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;';

/**
 * 以 axis 為軸、面向相機的側向單位向量。四邊形 = axis × position.x + side × position.y，
 * side = toCam × axis 讓三角形（逆時針）的正面朝向相機（M2-02 修正：之前是 axis × toCam，正面朝外被背面剔除，
 * 火花、曳光與電漿球從 M1-11 起其實都畫不出來）。
 */
export const GLSL_BILLBOARD_SIDE = /* glsl */ `
vec3 billboardSide(vec3 axis, vec3 p) {
  vec3 toCam = normalize(cameraPosition - p);
  vec3 side = cross(toCam, axis);
  float l = length(side);
  return l > 1e-5 ? side / l : vec3(1.0, 0.0, 0.0);
}
`;

// ── 深色外緣（M2-00）─────────────────────────────────────
// 加亮混合的特效在亮背景上看不出來：曳光、火花、電漿球、爆炸改用正常混合，核心是原本的 HDR 發光色，外圍加一圈深色外緣
// （爆炸是深色的煙）。強度與顏色是所有特效共用的 uniform（色調檔 fx.rim／fx.rimColor；夜間 0 = 沒有外緣），只改數值，不會重新編譯。
export const FX_LOOK_UNIFORMS = {
  uRim: { value: 0 },
  uRimColor: { value: new THREE.Color(0x0d131b) },
  /** 高頻閃爍的幅度（1 = 原樣，0 = 不閃、維持最亮；「減少閃光」設定，見 ui/a11y/AccessibilityVisuals.ts）。 */
  uFlicker: { value: 1 },
};

/** 閃爍倍率套用「減少閃光」（JS 端；著色器用 fxFlicker）。 */
export function flicker(v: number): number {
  return 1 + (v - 1) * FX_LOOK_UNIFORMS.uFlicker.value;
}

/** 設定特效的深色外緣（0..1）與顏色（sRGB hex）。 */
export function setFxRim(rim: number, color: number): void {
  FX_LOOK_UNIFORMS.uRim.value = Math.min(1, Math.max(0, Number.isFinite(rim) ? rim : 0));
  FX_LOOK_UNIFORMS.uRimColor.value.setHex(color);
}

/**
 * 片段著色器：fxRim(hot, core, rim) → 正常混合的輸出。core = 原本的發光覆蓋率（0..1），rim = 外緣的覆蓋率（較寬）；
 * alpha = max(core, rim × uRim)，顏色由深色外緣漸變到 HDR 核心。
 */
export const GLSL_FX_RIM = /* glsl */ `
uniform float uRim;
uniform vec3 uRimColor;
uniform float uFlicker;
float fxFlicker(float v) { return mix(1.0, v, uFlicker); }
vec4 fxRim(vec3 hot, float core, float rim) {
  float a = max(core, rim * uRim);
  float k = a > 1e-4 ? clamp(core / a, 0.0, 1.0) : 0.0;
  return vec4(mix(uRimColor, hot, k), a);
}
`;
