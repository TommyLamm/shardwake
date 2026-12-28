import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import type { BossSystem } from '@/boss/BossSystem';
import type { BossVisualSettings, BossVisualsOptions, GlowScaleSource } from '@/boss/visuals/BossBody';
import { BEAM_STYLE, FLOOR_STYLE, LightConstruct } from '@/boss/visuals/LightConstruct';
import { StageBody, smooth } from '@/boss/visuals/StageBody';
import { SproutVisuals, sproutGrowth } from './SproutVisuals';
import type { TitanFigure } from '@/boss/visuals/titan/TitanFigure';
import { SPROUT_BONES, SPROUT_CORE } from './sproutModel';
import { GROVE_TITAN } from './titanGrove';
import { flicker } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';

const STEM = 0x68865b;
const COUNT = 12;

/** 放射狀的葉脈沿根部長出。從上往下看呈交替的長短兩層，另用同一份網格演出花謝。 */
function frond(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const a = new THREE.Vector3(i * 0.85, Math.sin(i * 0.8) * 0.65, 0);
    const b = new THREE.Vector3((i + 1) * 0.85, Math.sin((i + 1) * 0.8) * 0.65, 0);
    const d = b.clone().sub(a);
    const stem = new THREE.CylinderGeometry(0.055 - i * 0.009, 0.075 - i * 0.01, d.length(), 5);
    stem.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(THREE.Object3D.DEFAULT_UP, d.normalize()));
    parts.push(stem.translate(...a.lerp(b, 0.5).toArray()));
    for (const s of [-1, 1]) {
      const leaf = new THREE.OctahedronGeometry(1).scale(0.7, 0.06, 0.19).rotateY(-s * 0.75);
      parts.push(leaf.translate(b.x + 0.36, b.y, s * 0.32));
    }
  }
  const batch = parts.map(p => p.index ? p.toNonIndexed() : p);
  const g = mergeGeometries(batch);
  for (const p of new Set([...parts, ...batch])) p.dispose();
  return g;
}

export class SproutBody extends StageBody {
  protected readonly shedId = 'boss.sprout.shed';
  private readonly wood = new THREE.MeshStandardMaterial({ name: 'boss:bark', color: STEM, roughness: 0.86 });
  private readonly growth: THREE.Mesh;
  private readonly flowers: SproutVisuals;
  private readonly branches = new THREE.InstancedMesh(frond(), new THREE.MeshBasicMaterial({ name: 'boss:veins', color: 0xb7dda1 }), COUNT);
  private readonly direction = new THREE.Euler();

  constructor(sys: BossSystem, glow: GlowScaleSource, o: BossVisualsOptions = {}) {
    super(sys, glow, o, {
      name: 'sprout', core: SPROUT_CORE, plates: 12, bones: SPROUT_BONES, titan: GROVE_TITAN,
      light: new LightConstruct([]), fill: 'corrosive', floorStyle: FLOOR_STYLE.arc,
      dead: { headPitch: 19, handLY: -5, handRY: -5, handLX: 4, handRX: -4 },
      breath: { chestY: 0.4, handLY: 0.65, handRY: 0.45 },
      raise: { rootLanes: { handLY: 4, handRY: 4 }, bloomField: { headPitch: 8, handLRoll: 12, handRRoll: -12 }, summon: { handRY: 6 } },
      strike: { rootLanes: { handLY: -1, handRY: -1 }, bloomField: { handLY: 3, handRY: 3 } },
    });
    const vines = sproutGrowth();
    this.growth = new THREE.Mesh(mergeGeometries(vines), this.wood);
    for (const g of vines) g.dispose();
    this.growth.name = 'boss:growth';
    this.flowers = new SproutVisuals(sys, this.wood);
    this.branches.name = 'boss:branches';
    this.branches.frustumCulled = false;
    this.branches.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.growth, this.flowers.root, this.branches);
  }

  override litMaterials(): THREE.MeshStandardMaterial[] {
    return [this.wood];
  }

  protected cues(t: number): void {
    const r = this.rig;
    if (r.state === 'intro' && this.cue(0, t, 0.5)) this.burst('boss.sprout.shed', r.pos);
    if (r.state === 'transition' && this.cue(1, t, 0.8)) this.burst('boss.sprout.shed', r.pos, 1.5);
  }

  protected towerFrame(set: BossVisualSettings, dyingT: number): void {
    const r = this.rig;
    const rise = r.state === 'intro' && !this.warming ? smooth(0.5, 2.4, r.stateTime) : 1;
    const life = 1 - smooth(1.7, 2.6, dyingT);
    this.tower.fade(rise * life);
    this.placeCore(dyingT, 0.2 + 0.8 * rise, 0);
    this.petalFrame(r.open);
    this.emitterFrame();
    this.coreFrame(r.open);
    this.stateFrame(life * (0.85 + this.rage * 0.35), r.attackStage === 'warn' ? r.attackProgress : 0.12);
    this.growth.position.copy(r.pos);
    this.growth.rotation.y = r.spin;
    this.growth.scale.setScalar(Math.max(0.001, rise * life));
    const pulse = set.reduceFlash || (r.state !== 'transition' && r.state !== 'dying') ? 1 : flicker(0.8 + 0.2 * Math.sin(this.clock * 14));
    this.branches.material.color.setHex(0xc2eba7).multiplyScalar(this.glow.glowScale * pulse);
  }

  protected constructFrame(visible: boolean, _dt: number, set: BossVisualSettings): void {
    const r = this.rig;
    this.flowers.render(this.clock, this.glow.glowScale, this.warming);
    this.growth.visible = this.branches.visible = visible;
    if (!visible) return;
    const dying = r.state === 'dying' ? smooth(0.2, 2, r.stateTime) : 0;
    const warn = r.attackStage === 'warn' ? r.attackProgress : 0;
    for (let i = 0; i < COUNT; i++) {
      const a = i * Math.PI * 2 / COUNT + r.spin;
      const rise = r.state === 'intro' ? smooth(0.5 + i * 0.05, 2.6, r.stateTime) : 1;
      const sway = set.reduceMotion ? 0 : 0.12 * Math.sin(this.clock * (1.6 + warn * 4) + i);
      const tilt = (i % 2 ? 0.65 : 0.2) + sway + warn * 0.3 - dying * 1.6;
      this.q.setFromEuler(this.direction.set(0, -a, tilt, 'YXZ'));
      this.s.setScalar(Math.max(0.001, rise * (1 - dying) * (0.7 + r.phase * 0.12)));
      this.v.copy(r.pos).add(this.v2.set(Math.cos(a) * 1.8, -0.5, Math.sin(a) * 1.8));
      this.branches.setMatrixAt(i, this.m.compose(this.v, this.q, this.s));
    }
    this.branches.instanceMatrix.needsUpdate = true;
  }

  protected projectileFrame(): void {
    // 花粉彈由共用彈體系統繪製，預警扇面沿用 StageBody。
  }

  protected stagePose(titan: TitanFigure, t: number): void {
    if (this.rig.state === 'intro') titan.addGoal({ headPitch: 12, handLY: -4, handRY: -4 }, 1 - smooth(0.5, 2.8, t));
  }

  protected links(t: number): void {
    const r = this.rig;
    if (r.state !== 'intro' && r.state !== 'transition') return;
    const alpha = 0.42 * smooth(0.3, 1.1, t) * (1 - smooth(1.6, 2.5, t));
    this.light.beam(BEAM_STYLE.vein, this.titan.point('handL', [23, 19, -10], this.v), r.pos, 0.2, alpha, 0.5, 0);
    this.light.beam(BEAM_STYLE.vein, this.titan.point('handR', [-23, 19, -10], this.v), r.pos, 0.2, alpha, 0.5, 2);
  }

  protected summonFrom(at: Readonly<Vec3Like>, out: THREE.Vector3): boolean {
    const g = this.sys.arenaGeometry;
    out.set(g.center[0] + Math.sign(at.x - g.center[0] || 1) * 11, g.floorY + 9.6, g.center[1] + Math.sign(at.z - g.center[1] || 1) * 11);
    return true;
  }

  override telegraph(tg: TelegraphVisuals, time: number, alpha: number): void {
    super.telegraph(tg, time, alpha);
    if (this.rig.inPlay) this.flowers.telegraph(tg, time, this.rig.pos);
  }

  protected override disposeOwn(): void {
    this.flowers.dispose();
    this.wood.dispose();
    this.growth.geometry.dispose();
    this.branches.geometry.dispose();
    this.branches.material.dispose();
    this.branches.dispose();
  }
}
