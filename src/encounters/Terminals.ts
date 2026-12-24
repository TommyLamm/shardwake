// 訓練場的「遭遇戰測試」終端（M3-03）：AI 測試區南側入口兩旁兩台終端。
//   遭遇戰終端：點按切換遭遇戰、長按開始（進行中長按 = 停止）。
//   難度終端：點按切換難度（下次開始時套用）。
// 外觀：深色機身（受光面 < Bloom 閾值的 70%）+ 發光的螢幕條（calibratedGlow 定標 ≥ 2 倍閾值）；進行中螢幕轉為橘色。
// 碰撞：靜態方塊（不能穿過；不可攀爬與抓鉤）。
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { Interactable, InteractionSystem } from '@/interaction';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';

export interface TerminalSpec {
  pos: readonly [number, number, number];
  /** 度；0 = 螢幕朝 +Z。 */
  yaw: number;
  prompt: () => { press: string; hold?: string };
  holdTime: number | null;
  onPress: () => void;
  onHold?: () => void;
  /** 進行中（螢幕轉為警示色）。 */
  active?: () => boolean;
}

const SIZE = { w: 0.7, h: 1.25, d: 0.45 };
export const TERMINAL_COLORS = { idle: 0x39e6ff, active: 0xffa02a } as const;
const { idle: IDLE, active: ACTIVE } = TERMINAL_COLORS;
const _c = new THREE.Color();

export class EncounterTerminals {
  readonly root = new THREE.Group();
  private readonly bodyMat = new THREE.MeshStandardMaterial({ color: 0x46525d, roughness: 0.55, metalness: 0.35 });
  private readonly screens: THREE.MeshBasicMaterial[] = [];
  private readonly offs: (() => void)[] = [];
  private readonly colliders: RAPIER.Collider[] = [];
  private generation = -1;
  private specs: TerminalSpec[] = [];

  constructor(
    private readonly interaction: InteractionSystem,
    private readonly physics: Physics | null,
  ) {
    this.root.name = 'encounter:terminals';
  }

  /** 換一組終端（空陣列 = 移除）。 */
  set(specs: readonly TerminalSpec[]): void {
    this.clear();
    this.specs = [...specs];
    const bodyGeom = new THREE.BoxGeometry(SIZE.w, SIZE.h, SIZE.d);
    const screenGeom = new THREE.PlaneGeometry(SIZE.w * 0.78, 0.32);
    for (const s of this.specs) {
      const yaw = (s.yaw * Math.PI) / 180;
      const g = new THREE.Group();
      g.position.set(s.pos[0], s.pos[1], s.pos[2]);
      g.rotation.y = yaw;
      const body = new THREE.Mesh(bodyGeom, this.bodyMat);
      body.position.y = SIZE.h / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      const mat = new THREE.MeshBasicMaterial({ toneMapped: false });
      this.screens.push(mat);
      const screen = new THREE.Mesh(screenGeom, mat);
      screen.position.set(0, SIZE.h - 0.3, SIZE.d / 2 + 0.005);
      g.add(body, screen);
      this.root.add(g);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const item: Interactable = {
        kind: 'terminal',
        radius: 0.5,
        holdTime: s.holdTime,
        useRange: 2.8,
        getPosition: (out: Vec3Like) => {
          out.x = s.pos[0] + fx * 0.25;
          out.y = s.pos[1] + SIZE.h - 0.3;
          out.z = s.pos[2] + fz * 0.25;
          return out;
        },
        enabled: () => true,
        prompt: s.prompt,
        onPress: s.onPress,
      };
      if (s.onHold) item.onHold = s.onHold;
      this.offs.push(this.interaction.register(item));
      if (this.physics) {
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        const desc = RAPIER.ColliderDesc.cuboid(SIZE.w / 2, SIZE.h / 2, SIZE.d / 2)
          .setTranslation(s.pos[0], s.pos[1] + SIZE.h / 2, s.pos[2])
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
        this.colliders.push(this.physics.createStaticCollider(desc, { surface: 'metal', wallRunnable: false, grappleable: false, owner: this }));
        this.generation = this.physics.generation;
      }
    }
    this.refresh();
  }

  /** 每畫面：螢幕顏色（進行中 = 橘色）。 */
  refresh(): void {
    for (let i = 0; i < this.specs.length; i++) {
      const on = this.specs[i]!.active?.() ?? false;
      const hex = on ? ACTIVE : IDLE;
      _c.setHex(hex).multiplyScalar(calibratedGlow(hex, 0, GLOW_TARGET * 1.05));
      this.screens[i]!.color.copy(_c);
    }
  }

  clear(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    if (this.physics) for (const c of this.colliders) this.physics.removeCollider(c, this.generation);
    this.colliders.length = 0;
    for (const child of [...this.root.children]) {
      this.root.remove(child);
      for (const m of child.children) if (m instanceof THREE.Mesh) m.geometry.dispose();
    }
    for (const m of this.screens) m.dispose();
    this.screens.length = 0;
    this.specs = [];
  }

  dispose(): void {
    this.clear();
    this.bodyMat.dispose();
  }
}
