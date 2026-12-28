// 識別教學（M7-13）：訓練場出生平台西側的三個石台，各展示一種「看到就要認得」的實物，走近時顯示一句說明。
// - 敵方危險圈就是戰鬥裡的預警（fx/threat，M7-19）：框、尖齒、由中心往外填滿，填滿就是出手，一輪一輪重複；不會造成傷害。
// - 己方晶紋環用特效工具箱播放；弱點菱形是呼吸的金色菱形。名稱、母題、應對動作都取自 VisualLanguage，顏色跟著色盲模式。
// - 特效只在玩家靠近時播放（離開就收掉），離開訓練場時全部停止；沒有每幀配置。
import * as THREE from 'three';
import { ROLES, RESPONSES, roleHex } from '@/fx/language/VisualLanguage';
import type { VfxHandle, VfxSystem } from '@/fx/vfx/VfxSystem';
import { t, type StringKey } from '@/i18n';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';
import type { ThreatSink } from '@/fx/threat/ThreatSystem';
import { TRAINING_LESSONS } from '@/world/levels/TrainingDressing';

export const TRAINING_LESSON_CONFIG = {
  /** 靠近到幾公尺內開始展示、離開幾公尺外收掉。 */
  showDistance: 12,
  hideDistance: 15,
  /** 走到幾公尺內顯示說明。 */
  textDistance: 2.6,
  /** 特效的半徑（m，石台內緣）與離台面的高度。 */
  radius: 1.15,
  lift: 0.2,
  /** 危險圈一輪：預警幾秒、之後停幾秒。 */
  threatWarn: 1.6,
  threatRest: 0.9,
  /** 菱形的高度、大小。 */
  diamondY: 1.35,
  diamondSize: 0.3,
};

type LessonRole = (typeof TRAINING_LESSONS)[number]['role'];
const RECIPES: Readonly<Record<LessonRole, string | null>> = { threat: null, aegis: 'demo.glyphRing', weak: null };

const LESSON_GROUND = { offscreen: false } as const;

/** 石台的一句說明。 */
export function lessonText(role: LessonRole): string {
  return t(`training.lesson.${role}` as StringKey, { name: ROLES[role].name, motif: ROLES[role].motifText, action: RESPONSES.leave.action });
}

export interface TrainingLessonsOptions {
  vfx: Pick<VfxSystem, 'play'>;
  scene: THREE.Object3D;
  /** 玩家在訓練場（而且畫面看得到訓練場）。 */
  active(): boolean;
  player(): Readonly<{ x: number; y: number; z: number }>;
  message(text: string): void;
}

export class TrainingLessons {
  private readonly handles: (VfxHandle | null)[] = TRAINING_LESSONS.map(() => null);
  private readonly diamond: THREE.Mesh;
  private readonly material = new THREE.MeshBasicMaterial({ toneMapped: false });
  private readonly at = { x: 0, y: 0, z: 0 };
  private shown = false;
  private near = -1;
  private time = 0;

  constructor(private readonly o: TrainingLessonsOptions) {
    // 菱形的外框（四邊中空）加中間一顆實心：不是球，遠看也是菱形。
    const s = TRAINING_LESSON_CONFIG.diamondSize;
    const shape = new THREE.Shape([new THREE.Vector2(0, 1.5), new THREE.Vector2(1, 0), new THREE.Vector2(0, -1.5), new THREE.Vector2(-1, 0)]);
    shape.holes.push(new THREE.Path([new THREE.Vector2(0, 1.12), new THREE.Vector2(-0.74, 0), new THREE.Vector2(0, -1.12), new THREE.Vector2(0.74, 0)]));
    const frame = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false }).translate(0, 0, -0.08);
    const core = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, 0.62), new THREE.Vector2(0.42, 0), new THREE.Vector2(0, -0.62), new THREE.Vector2(-0.42, 0)]), { depth: 0.16, bevelEnabled: false }).translate(0, 0, -0.08);
    const pos = [...frame.getAttribute('position').array, ...core.getAttribute('position').array];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.scale(s, s, s);
    frame.dispose();
    core.dispose();
    this.diamond = new THREE.Mesh(g, this.material);
    this.diamond.name = 'training:lesson-weak';
    const w = TRAINING_LESSONS.find((l) => l.role === 'weak')!;
    this.diamond.position.set(w.pos[0], w.pos[1] + TRAINING_LESSON_CONFIG.diamondY, w.pos[2]);
    this.diamond.visible = false;
    o.scene.add(this.diamond);
  }

  /** 正在展示。 */
  get visible(): boolean {
    return this.shown;
  }

  update(dt: number): void {
    const C = TRAINING_LESSON_CONFIG;
    if (!this.o.active()) {
      if (this.shown) this.show(false);
      this.near = -1;
      return;
    }
    const p = this.o.player();
    let best = Infinity;
    let index = -1;
    for (let i = 0; i < TRAINING_LESSONS.length; i++) {
      const l = TRAINING_LESSONS[i]!.pos;
      const d = Math.hypot(p.x - l[0], p.z - l[2]);
      if (d < best) [best, index] = [d, i];
    }
    if (!this.shown && best < C.showDistance) this.show(true);
    else if (this.shown && best > C.hideDistance) this.show(false);
    const near = best < C.textDistance ? index : -1;
    if (near !== this.near && near >= 0) this.o.message(lessonText(TRAINING_LESSONS[near]!.role));
    this.near = near;
    if (!this.shown) return;
    this.time += dt;
    // 弱點的呼吸（1 Hz，和 VisualLanguage 的 motionHz 相同），慢慢轉向玩家。
    const hz = ROLES.weak.motionHz ?? 1;
    const breathe = 1 + 0.08 * Math.sin(this.time * Math.PI * 2 * hz);
    this.diamond.scale.setScalar(breathe);
    this.diamond.rotation.y = Math.atan2(p.x - this.diamond.position.x, p.z - this.diamond.position.z);
    const hex = roleHex('weak');
    this.material.color.setHex(hex).multiplyScalar(calibratedGlow(hex, 0, GLOW_TARGET) * breathe);
  }

  /** 敵方危險圈：由預警系統畫（EnemyManager.telegraphHooks）。 */
  telegraph(tg: Pick<ThreatSink, 'ground'>): void {
    if (!this.shown) return;
    const C = TRAINING_LESSON_CONFIG;
    const l = TRAINING_LESSONS.find((x) => x.role === 'threat')!.pos;
    this.at.x = l[0];
    this.at.y = l[1] + C.lift;
    this.at.z = l[2];
    tg.ground(this.at, C.radius, this.time % (C.threatWarn + C.threatRest), C.threatWarn, LESSON_GROUND);
  }

  private show(on: boolean): void {
    this.shown = on;
    this.diamond.visible = on;
    TRAINING_LESSONS.forEach((l, i) => {
      const id = RECIPES[l.role];
      this.handles[i]?.stop(!on);
      this.handles[i] = on && id ? this.o.vfx.play(id, { pos: { x: l.pos[0], y: l.pos[1] + TRAINING_LESSON_CONFIG.lift, z: l.pos[2] }, radius: TRAINING_LESSON_CONFIG.radius, seed: 7 }) : null;
    });
  }

  dispose(): void {
    this.show(false);
    this.diamond.removeFromParent();
    this.diamond.geometry.dispose();
    this.material.dispose();
  }
}
