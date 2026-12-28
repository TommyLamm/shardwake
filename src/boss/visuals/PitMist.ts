// 深坑裡的霧（M7-15）：三層水平的薄霧，貼在主地板以下；看得出坑很深，也不會看到坑底的平板。顏色依 Boss 的生態區（熔爐是熔流的紅光）。
// 和 Boss 的光構同一支著色器、一個 draw call；主地板與坑壁以深度擋住，只在坑口看得到。離競技場遠時不畫。
import * as THREE from 'three';
import type { BossSystem } from '@/boss/BossSystem';
import { LIGHT_MODE, lightMaterial, repeated } from '@/boss/visuals/LightConstruct';
import type { Vec3Like } from '@/physics/Physics';

/** 最高一層的深度、每層間距（m）、看得到的距離（鏡頭到競技場中心）。 */
export const PIT_MIST = { top: 2.4, step: 1.5, layers: 3, near: 62 };

/** 顏色（線性前的 sRGB）與亮度；沒有登記的用第一個。 */
const COLORS: Readonly<Record<string, readonly [number, number]>> = {
  gatekeeper: [0x9d8f94, 0.24],
  frostVein: [0xa8c8d8, 0.3],
  castColossus: [0xff5a1a, 0.24],
  sproutMind: [0x9fb8a8, 0.24],
};

export class PitMist {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(private readonly sys: BossSystem) {
    this.mesh = new THREE.Mesh(repeated(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), PIT_MIST.layers), lightMaterial(LIGHT_MODE.mist));
    this.mesh.name = 'boss:pit-mist';
    this.mesh.renderOrder = 24;
    this.sync();
  }

  /** 依目前的競技場與 Boss 擺放、換色。 */
  sync(): void {
    const g = this.sys.arenaGeometry;
    const u = this.mesh.material.uniforms;
    (u.uFloor!.value as THREE.Vector4).set((g.wallMin[0] + g.wallMax[0]) / 2, g.floorY - PIT_MIST.top, (g.wallMin[1] + g.wallMax[1]) / 2, PIT_MIST.step);
    (u.uParam!.value as THREE.Vector4).set(g.wallMax[0] - g.wallMin[0], g.wallMax[1] - g.wallMin[1], 0, 0);
    const [hex, k] = COLORS[this.sys.def.id] ?? COLORS.gatekeeper!;
    const c = new THREE.Color(hex);
    (u.uItem!.value as THREE.Vector4[])[0]!.set(c.r * k, c.g * k, c.b * k, 0.62);
    // 最底一層：冷卻核心是黑色的水面、熔爐是結了黑殼的熔流。
    (u.uItem!.value as THREE.Vector4[])[1]!.x = this.sys.def.id === 'frostVein' ? 1 : this.sys.def.id === 'castColossus' ? 2 : this.sys.def.id === 'sproutMind' ? 3 : 0;
  }

  render(eye: Readonly<Vec3Like> | undefined, warming: boolean): void {
    const g = this.sys.arenaGeometry;
    this.mesh.visible = warming || (eye !== undefined && Math.hypot(eye.x - g.center[0], eye.z - g.center[1]) < PIT_MIST.near);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
