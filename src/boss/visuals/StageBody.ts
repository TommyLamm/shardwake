// 四個 Boss 外觀的共用底（M7-16，從 GatekeeperBody 抽出）：核心機體的骨頭與狀態、神軀的現身與姿勢、判定預警、召喚的門、特效時間點。
// 每個 Boss 只寫自己的部分：光構怎麼動（constructFrame）、固定時間點的特效（cues）、神軀的姿勢（stagePose）、連結（links）。
//
// 四場共用的預警語言：
//   場地型攻擊 = LightConstruct 直接照判定值畫；時間語法一律 threatEnvelope()
//   散射       = 第一輪每一發的方向各一條細線（扇形）；飛彈 = 核心旁的蓄力光加落點圓
//   召喚       = 直立的門（LightConstruct.mark），從第一個畫面就和投射物的蓄力光不同
// 只讀玩法狀態；每畫面不配置記憶體。子類別的欄位在 super() 之後才建立，所以建構時只呼叫 stagePose()。
import * as THREE from 'three';
import { BossThreats } from '@/fx/threat/adapters/boss';
import type { ThreatSystem } from '@/fx/threat/ThreatSystem';
import type { EnemyVisualDef, PartAnim } from '@/ai/EnemyDef';
import { WardenRows, wardenDepthMaterial } from '@/ai/warden/WardenShader';
import type { WardenLevel } from '@/ai/warden/WardenMesh';
import type { QualityLevel } from '@/core/quality';
import { BOSS_SHAPE, petalTransform, type BossState } from '@/boss/Boss';
import type { BossAttackKind } from '@/boss/BossDef';
import type { BossSystem } from '@/boss/BossSystem';
import { DEFAULT_BOSS_SETTINGS, type BossBody, type BossVisualSettings, type BossVisualsOptions, type GlowScaleSource } from '@/boss/visuals/BossBody';
import { BossRig, type AttackStage, type BossRigEvents } from '@/boss/visuals/BossRig';
import { BEAM_STYLE, FLOOR_STYLE, setLightTime, type LightConstruct } from '@/boss/visuals/LightConstruct';
import { WardenPuppet, type WardenShare } from '@/boss/visuals/WardenPuppet';
import { BOSS_VISUAL_STYLE, type BossVisualStyle } from '@/boss/visuals/style';
import { TITAN_LOOK, TitanFigure, type TitanPose, type TitanSpec } from '@/boss/visuals/titan/TitanFigure';
import { createTimeState, roleHex, threatEnvelope, type CombatRole } from '@/fx/language/VisualLanguage';
import type { Vec3Like } from '@/physics/Physics';

export const RAD = Math.PI / 180;
/** 機體的細節級（0 最細）：低畫質用中距離的那一級。 */
const CORE_LEVEL: Readonly<Record<QualityLevel, WardenLevel>> = { ultra: 0, high: 1, medium: 2, low: 2 };

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const X_AXIS = new THREE.Vector3(1, 0, 0);
export const Z_AXIS = new THREE.Vector3(0, 0, 1);
export const Y_AXIS = THREE.Object3D.DEFAULT_UP;

/** 四個 Boss 共用的演出數值。 */
export const STAGE = {
  /** 登場時環境光壓低的比例。 */
  introDim: 0.4,
  /** 神軀現身的距離（鏡頭到競技場中心；m）與淡入秒數。 */
  titanNear: 46,
  titanFar: 54,
  titanFade: 1.4,
  /** 晶核打開時，從高台指向晶核的導引線。 */
  guideAlpha: 0.55,
  /** 散射預警：每一發的方向線的長度（m）、粗細與不透明度。 */
  fanLength: 13,
  fanWidth: 0.1,
  fanAlpha: 0.75,
};

/** 核心機體的骨頭：四片蓋瓣、兩個發射器與它們的琥珀寶石、晶核。 */
export interface StageBones {
  readonly petals: readonly PartAnim[];
  readonly emitters: readonly PartAnim[];
  readonly gems: readonly PartAnim[];
  readonly core: PartAnim;
}

export interface StageParts {
  readonly name: string;
  readonly core: EnemyVisualDef;
  readonly plates: number;
  readonly bones: StageBones;
  readonly titan: TitanSpec;
  readonly light: LightConstruct;
  /** 地面攻擊的屬性色（LightConstruct 的 uFill）與扇區的畫法。 */
  readonly fill: CombatRole;
  readonly floorStyle: number;
  /** 死亡與呼吸的姿勢；各攻擊的預警與生效。 */
  readonly dead: TitanPose;
  readonly breath: TitanPose;
  readonly raise: Partial<Record<BossAttackKind, TitanPose>>;
  readonly strike: Partial<Record<BossAttackKind, TitanPose>>;
}

function localShare(): WardenShare {
  return { rows: new WardenRows(4), lit: new THREE.MeshStandardMaterial(), depth: wardenDepthMaterial() };
}

export abstract class StageBody implements BossBody, BossRigEvents {
  readonly root = new THREE.Group();
  readonly rig: BossRig;
  readonly titan: TitanFigure;
  readonly light: LightConstruct;
  readonly fill: CombatRole;
  readonly style: BossVisualStyle;
  tower: WardenPuppet;
  dim = 0;
  private towerQuality: QualityLevel = 'high';
  /** 四座高台的導引線起點（競技場座標：中心 0,0；跟著 90° 旋轉不變）。 */
  private readonly perches = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  protected readonly share: WardenShare;
  private readonly ownShare: boolean;
  protected warming = false;
  /** 特效的時間（死亡時停 0.4 秒）。 */
  protected clock = 0;
  /** 掉了哪些外甲（位元）。 */
  protected shed = 0;
  private titanShow = 0;
  protected wasPlaying = false;
  private petrify = 0;
  private fired = 0;
  protected readonly time = createTimeState();
  // 暫存。
  protected readonly m = new THREE.Matrix4();
  protected readonly q = new THREE.Quaternion();
  protected readonly q2 = new THREE.Quaternion();
  protected readonly v = new THREE.Vector3();
  protected readonly v2 = new THREE.Vector3();
  protected readonly s = new THREE.Vector3(1, 1, 1);
  protected readonly p = { x: 0, y: 0, z: 0 };
  protected readonly coreAt = new THREE.Vector3();
  private readonly fanA = new THREE.Vector3();
  private readonly fanB = new THREE.Vector3();
  private readonly petalP0: THREE.Vector3[] = [];
  private readonly petalQ0: THREE.Quaternion[] = [];
  private readonly cTint = new THREE.Color();
  private live = 0;
  /** 狂暴的漸變（天空裂紋、地面標線）。 */
  protected rage = 0;
  private frozen = false;
  private stillKey = -1;
  private stillDone = false;

  constructor(
    protected readonly sys: BossSystem,
    protected readonly glow: GlowScaleSource,
    protected readonly o: BossVisualsOptions,
    readonly parts: StageParts,
  ) {
    this.style = o.style ?? BOSS_VISUAL_STYLE;
    this.root.name = `boss:${parts.name}`;
    this.light = parts.light;
    this.fill = parts.fill;
    this.rig = new BossRig(sys, this);
    this.ownShare = !o.share;
    this.share = o.share ?? localShare();
    this.tower = this.buildTower();
    this.titan = new TitanFigure(parts.titan, o.vista?.material.uniforms ?? null);
    this.titan.build(this.settings.quality === 'ultra' ? 2 : 1);
    this.titan.root.visible = false;
    for (let i = 0; i < 4; i++) {
      const [p, r] = [new THREE.Vector3(), new THREE.Quaternion()];
      petalTransform(i, 0, p, r);
      this.petalP0.push(p);
      this.petalQ0.push(r);
    }
    this.root.add(this.tower.mesh, this.light.root, this.titan.root);
    this.o.overlay?.(this.light.danger);
    this.placeArena();
    this.poseTitan(0, true);
  }

  /** 機體的細節跟著畫質；戰鬥中換畫質只換這一個網格（其餘狀態留著）。 */
  private buildTower(): WardenPuppet {
    const q = this.settings.quality;
    this.towerQuality = q;
    return new WardenPuppet('boss:tower', this.parts.core, this.share, CORE_LEVEL[q]);
  }

  protected get settings(): BossVisualSettings {
    return this.o.settings?.() ?? DEFAULT_BOSS_SETTINGS;
  }

  litMaterials(): THREE.MeshStandardMaterial[] {
    return [];
  }

  private placeArena(): void {
    const g = this.sys.arenaGeometry;
    const [cx, cz] = g.center;
    const yaw = Math.atan2(g.spawn.pos[0] - cx, g.spawn.pos[2] - cz);
    this.titan.root.position.set(cx, g.floorY, cz);
    this.titan.root.rotation.set(0, Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2), 0);
    this.titan.root.updateMatrixWorld(true);
    for (let i = 0; i < 4; i++) this.perches[i]!.set(cx + (i & 1 ? 19 : -19), g.floorY + 13.6, cz + (i & 2 ? 19 : -19));
  }

  syncArena(): void {
    this.placeArena();
  }

  // ── 子類別要寫的 ───────────────────────────────────────

  /** 固定時間點的特效（cue 一次性）。 */
  protected abstract cues(t: number): void;
  /** 機體的位置、骨頭與狀態（用 placeCore、petalFrame、emitterFrame、coreFrame、stateFrame 組合）。 */
  protected abstract towerFrame(set: BossVisualSettings, dyingT: number): void;
  /** 光構的裝飾：刻度環、晶針…。 */
  protected abstract constructFrame(visible: boolean, dt: number, set: BossVisualSettings, alpha: number): void;
  /** 彈體與額外的判定（飛彈、落冰…）。 */
  protected abstract projectileFrame(alpha: number, set: BossVisualSettings): void;
  /** 神軀這個階段的姿勢（攻擊與呼吸由共用底疊上去）。 */
  protected abstract stagePose(T: TitanFigure, t: number): void;
  /** 神軀與核心的連結（只在神軀在場時呼叫）。 */
  protected abstract links(t: number): void;
  /** 召喚的線從哪裡牽過來（寫進 out；false = 不畫）。 */
  protected abstract summonFrom(at: Readonly<Vec3Like>, out: THREE.Vector3): boolean;

  /** 眼睛的亮度（0 = 閉著）。 */
  protected eyeLevel(): number {
    return (this.rig.enraged ? 1.4 : 1) * (this.rig.attack === 'volley' ? 1.3 : 1);
  }
  /** 星盤的轉速（rad/s）；0 = 不轉。 */
  protected dialSpeed(_gone: boolean): number {
    return 0;
  }
  /** 死亡時特效的時間停住的一段。 */
  protected hitStop(t: number): boolean {
    return this.rig.state === 'dying' && t > 0.9 && t < 1.3;
  }
  protected reset(): void {
    this.shed = 0;
    this.petrify = 0;
    this.fired = 0;
    this.titan.mend();
  }
  protected disposeOwn(): void {}

  // ── 事件 ───────────────────────────────────────────────

  onState(state: BossState, prev: BossState): void {
    if (state === 'intro' || state === 'idle') this.reset();
    if (state === 'dead' && prev !== 'dying') this.reset();
    this.fired = 0;
  }

  onWound(step: number): void {
    // 掉一批外甲：每批四片（模型的前 12 片）。
    this.shed = 2 ** (step * 4) - 1;
    this.burst(this.shedId, this.rig.pos);
  }
  protected abstract readonly shedId: string;

  onAttack(_kind: BossAttackKind, _stage: AttackStage): void {}

  protected burst(id: string, at: Readonly<Vec3Like>, scale = 1, warn?: number): void {
    if (this.warming) return;
    this.o.play?.(id, at, warn === undefined ? { scale } : { scale, warn });
  }

  /** 演出時間點：t 第一次超過 at 時執行一次（bit = 編號）。 */
  protected cue(bit: number, t: number, at: number): boolean {
    if (this.warming || t < at || this.fired & (1 << bit)) return false;
    this.fired |= 1 << bit;
    return true;
  }

  // ── 每畫面 ─────────────────────────────────────────────

  render(alpha: number, _time: number, dt: number): void {
    const rig = this.rig;
    rig.update(alpha);
    const set = this.settings;
    if (set.quality !== this.towerQuality) {
      this.tower.dispose();
      this.tower.mesh.removeFromParent();
      this.tower = this.buildTower();
      this.root.add(this.tower.mesh);
    }
    const t = rig.stateTime;
    if (!this.hitStop(t)) this.clock += dt;
    setLightTime(this.clock);
    this.cues(t);
    const visible = this.warming || rig.inPlay;
    const S = BOSS_SHAPE;
    this.coreAt.set(rig.pos.x, rig.pos.y + S.coreY + S.coreRise * rig.open, rig.pos.z);
    this.light.begin(this.coreAt);
    if (this.tower.show(visible)) {
      this.towerFrame(set, rig.state === 'dying' ? t : 0);
      this.tower.commit();
    }
    this.rage += ((rig.enraged && rig.state === 'fight' ? 1 : 0) - this.rage) * Math.min(1, dt * 2);
    this.constructFrame(visible, dt, set, alpha);
    this.hazardFrame(alpha, set);
    this.projectileFrame(alpha, set);
    this.titanFrame(dt, set.quality === 'low');
    if (visible) {
      this.warnFrame();
      if (this.titan.root.visible) this.links(t);
    }
    this.light.end();
    this.dim = rig.state === 'intro' ? STAGE.introDim * smooth(0, 0.8, t) * (1 - smooth(3.2, 4, t)) : 0;
    this.wasPlaying = rig.inPlay;
  }

  // ── 核心機體的共用骨頭 ──

  /** 擺放：自轉、死亡時的歪斜、整體縮放。 */
  protected placeCore(dyingT: number, scale: number, wobble: number): void {
    const r = this.rig;
    this.q.setFromAxisAngle(Y_AXIS, r.spin);
    if (dyingT > 0) this.q.multiply(this.q2.setFromAxisAngle(X_AXIS, Math.min(0.35, dyingT * 0.1) + wobble));
    this.tower.place(this.m.compose(r.pos, this.q, this.s.setScalar(scale)));
  }

  protected petalFrame(open: number): void {
    for (let i = 0; i < 4; i++) {
      petalTransform(i, open, this.v, this.q);
      this.q2.copy(this.petalQ0[i]!).invert();
      this.q.multiply(this.q2);
      this.v2.copy(this.petalP0[i]!).applyQuaternion(this.q);
      this.tower.bone(this.parts.bones.petals[i]!, this.q, this.v.x - this.v2.x, this.v.y - this.v2.y, this.v.z - this.v2.z);
    }
  }

  /** 發射器：沿半徑伸縮；階段不用它時收進機體、熄滅。回傳目前的半徑。 */
  protected emitterFrame(): number {
    const S = BOSS_SHAPE;
    const e = this.rig.emitters;
    const er = S.emitterIn + (S.emitterOut - S.emitterIn) * e;
    const es = 0.35 + 0.65 * e;
    this.q.identity();
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const x = s * (er - S.emitterOut * es);
      const y = S.emitterY * (1 - es);
      this.tower.bone(this.parts.bones.emitters[i]!, this.q, x, y, 0, es);
      this.tower.bone(this.parts.bones.gems[i]!, this.q, x, y, 0, e > 0.5 || this.warming ? es : 0);
    }
    return er;
  }

  protected coreFrame(open: number): void {
    this.tower.bone(this.parts.bones.core, this.q.setFromAxisAngle(Y_AXIS, -this.rig.spin * 2.2), 0, BOSS_SHAPE.coreRise * open, 0);
  }

  /** 狀態貼圖：發光、眼睛、蓄力、命中閃光、外甲。 */
  protected stateFrame(glow: number, eye: number): void {
    const b = this.sys.boss;
    const r = this.rig;
    const tw = this.tower;
    const flash = clamp01(b.flash);
    tw.rows.state(tw.row, glow + (this.warming ? 1 : 0), eye, r.attackStage === 'warn' ? r.attackProgress : 0, flash * 0.02);
    tw.rows.wear(tw.row, r.state === 'intro' ? 0 : this.shed & ((1 << this.parts.plates) - 1), 0, r.wounds >= 2 ? 1 : 0, 0);
    if (b.immuneFlash > 0.02) tw.rows.tint(tw.row, 0.55, 0.55, 0.52, Math.min(0.5, b.immuneFlash * 0.5));
    else {
      this.cTint.setHex(b.defense.shield > 0 ? roleHex('shield') : 0xd8cbb0);
      tw.rows.tint(tw.row, this.cTint.r, this.cTint.g, this.cTint.b, flash * Math.min(0.6, this.style.flashIntensity * 0.6));
    }
  }

  // ── 判定預警 ──

  /** 場地型攻擊：直接照判定值畫。 */
  private hazardFrame(alpha: number, set: BossVisualSettings): void {
    const sys = this.sys;
    const E = this.time;
    const L = this.light;
    const f = sys.lasers;
    threatEnvelope(f.stage === 'warn' ? f.time : f.warnTime + f.time, f.warnTime, f.duration, set.reduceFlash, E);
    L.wall(f, alpha, Math.min(2.2, E.brightness) * E.frame);
    const a = sys.arcs;
    threatEnvelope(a.stage === 'warn' ? a.time : a.warnTime + a.time, a.warnTime, a.activeTime, set.reduceFlash, E);
    L.arcs(a, Math.min(2, E.brightness), true, this.parts.floorStyle);
    if (L.waves) {
      const w = sys.rings;
      threatEnvelope(w.stage === 'warn' ? w.time : w.warnTime + w.time, w.warnTime, 60, set.reduceFlash, E);
      L.wave(w, alpha, Math.min(1.5, E.brightness));
    }
    if (this.warming) for (const m of [L.walls, L.floor, L.spikes, ...(L.waves ? [L.waves] : [])]) m.visible = true;
  }

  /** 散射的扇形、召喚的門、晶核打開的導引線。 */
  private warnFrame(): void {
    const L = this.light;
    const r = this.rig;
    const pr = this.sys.projectile;
    if (pr && pr.attack.kind === 'volley' && !pr.firing) {
      const a = pr.attack;
      const k = clamp01(pr.time / Math.max(0.05, a.warn));
      const o = this.sys.boss.getCenter(this.p);
      const aim = this.sys.aim;
      const d = this.v.set(aim.x - o.x, aim.y - o.y, aim.z - o.z);
      const len = Math.max(1, d.length());
      d.divideScalar(len);
      const yaw = Math.atan2(d.z, d.x);
      const h = Math.hypot(d.x, d.z);
      const reach = Math.min(STAGE.fanLength, len);
      // 和 BossSystem.fireVolley 的第一輪相同的方向。
      for (let i = 0; i < a.perBurst; i++) {
        const w = yaw + (a.perBurst === 1 ? 0 : (i / (a.perBurst - 1) - 0.5) * a.spreadDeg * RAD);
        this.fanB.set(Math.cos(w) * h, d.y, Math.sin(w) * h);
        this.fanA.set(o.x, o.y, o.z).addScaledVector(this.fanB, 3);
        this.fanB.multiplyScalar(reach).add(this.fanA);
        L.beam(BEAM_STYLE.ray, this.fanA, this.fanB, STAGE.fanWidth, STAGE.fanAlpha * smooth(0, 0.15, k), 0.8 + 0.4 * k, i, smooth(-0.35, 0.8, k));
      }
    }
    const sm = this.sys.summon;
    if (sm) {
      const k = clamp01(sm.time / Math.max(0.05, sm.attack.warn));
      for (const at of sm.points) {
        L.mark(at, k, 1);
        if (this.titan.root.visible && this.summonFrom(at, this.v)) L.beam(BEAM_STYLE.call, this.v, at, 0.26, 0.8, 0.5, 0, smooth(0.05, 0.6, k));
      }
    } else if (this.warming) L.mark(r.pos, 0.5, 0.5);
    const open = this.warming ? 1 : r.core === 'opening' ? 0.6 : smooth(0.1, 0.6, r.open);
    if (open > 0.05 && (r.state === 'fight' || this.warming)) for (const p of this.perches) L.beam(BEAM_STYLE.guide, p, this.coreAt, 0.2, STAGE.guideAlpha * open, 1);
  }

  // ── 神軀 ───────────────────────────────────────────────

  private poseTitan(t: number, snap: boolean): void {
    const r = this.rig;
    const T = this.titan;
    T.setGoal(NEUTRAL);
    this.stagePose(T, t);
    if (r.state === 'dying' || r.state === 'dead') T.setGoal(this.parts.dead);
    else if (r.state === 'fight') {
      if (r.attack) {
        const pose = r.attackStage === 'warn' ? this.parts.raise[r.attack] : this.parts.strike[r.attack];
        if (pose) T.addGoal(pose, r.attackStage === 'warn' ? smooth(0, 0.7, r.attackProgress) * (1 - smooth(0.92, 1, r.attackProgress) * 0.5) : 1);
      }
      T.addGoal(this.parts.breath, Math.sin(this.clock * this.breathRate));
    }
    if (snap) T.snap();
  }
  /** 呼吸的角速度（rad/s）。 */
  protected get breathRate(): number {
    return 0.55;
  }

  private titanFrame(dt: number, still: boolean): void {
    const r = this.rig;
    const T = this.titan;
    // 走到競技場門口才現身（平常只看得到遠景的主角），兩尊不會同時出現。
    const eye = this.o.viewer?.();
    const g = this.sys.arenaGeometry;
    const d = eye ? Math.hypot(eye.x - g.center[0], eye.z - g.center[1]) : 0;
    const want = this.warming || r.inPlay || (eye ? d < (this.titanShow > 0 ? STAGE.titanFar : STAGE.titanNear) : false);
    this.titanShow = this.warming || r.inPlay ? 1 : clamp01(this.titanShow + (want ? dt : -dt) / STAGE.titanFade);
    const on = this.titanShow > 0;
    if (on !== T.root.visible) this.o.vista?.setMainVisible(!on);
    T.root.visible = on;
    if (!on) return;
    if (this.o.vista) this.o.vista.rage = this.rage;
    const t = r.stateTime;
    const gone = r.state === 'dying' || r.state === 'dead';
    this.petrify = gone ? (r.state === 'dead' ? 1 : Math.max(this.petrify, smooth(1.6, 3.4, t))) : 0;
    const L = TITAN_LOOK;
    const b = this.o.bloomThreshold?.() ?? 1;
    const awake = r.state === 'idle' ? 0 : r.state === 'intro' ? smooth(0.3, 1, t) : gone ? 1 - smooth(0.4, 1.6, t) : 1;
    this.live += ((r.attack !== null ? 1 : 0) - this.live) * Math.min(1, dt * 4);
    const fade = 1 - this.titanShow;
    T.setLook(r.wounds + (gone ? 1 : 0), this.petrify, Math.min(1, L.mute + L.muteAttack * this.live + fade), L.asleep + (1 - L.asleep) * Math.max(awake, 0.35), L.eye * (L.eyeCalm + (1 - L.eyeCalm) * this.live) * b * awake * this.eyeLevel() * (1 - fade), L.crack * b * (1 - this.petrify) * (1 - fade), L.dial * b * (0.35 + 0.65 * awake) * (1 - fade));
    // 低畫質：只有靜態剪影（姿勢只在換階段時改變，不每畫面算）。
    if (still) {
      const key = r.phase * 8 + (r.state === 'dead' ? 1 : r.state === 'idle' ? 2 : 0) + (T.lostArm ? 4 : 0);
      if (key === this.stillKey && T.lostTime > 6 === this.stillDone) return;
      this.stillKey = key;
      if (T.lostArm) T.lostTime = 7;
      this.stillDone = T.lostTime > 6;
      this.poseTitan(9, true);
      return;
    }
    if (!gone || t < 3.5) T.dialAngle += dt * this.dialSpeed(gone) * (gone ? 1 - this.petrify : 1);
    // 化成石頭之後不再動。
    if (this.petrify >= 1 && r.state === 'dead' && t >= 0) {
      if (!this.frozen) {
        this.poseTitan(t, true);
        this.frozen = true;
      }
      return;
    }
    this.frozen = false;
    this.poseTitan(t, false);
    const striking = r.attack !== null && r.attackStage === 'active';
    T.update(dt, r.state === 'intro' && t > 2.6 ? 12 : gone ? 1.6 : striking ? 9 : 2.4);
  }

  /** 神軀完全在場（特效用）。 */
  protected get titanReady(): boolean {
    return this.titanShow >= 1;
  }

  backdrop(from: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, max: number, normal: Vec3Like): number | null {
    return this.titanShow >= 1 ? this.titan.raycast(from, dir, max, normal) : null;
  }

  /** 和敵人的預警同一個 draw call：投射物的蓄力、晶核打開；場地型攻擊的倒數與畫面外提示（adapters/boss.ts）。 */
  telegraph(tg: ThreatSystem): void {
    const r = this.rig;
    if (tg.playerFeet) this.threats.edges(tg, this.sys.arenaGeometry, tg.playerFeet);
    if (!r.inPlay) return;
    this.threats.draw(tg, this.sys);
    const pr = this.sys.projectile;
    if (pr && !pr.firing) {
      const prog = clamp01(pr.time / Math.max(0.05, pr.attack.warn));
      if (pr.attack.kind === 'volley') {
        const aim = this.sys.aim;
        this.v.set(aim.x - r.pos.x, aim.y - r.pos.y, aim.z - r.pos.z).normalize();
        this.p.x = r.pos.x + this.v.x * 3;
        this.p.y = r.pos.y + 0.4 + this.v.y * 3;
        this.p.z = r.pos.z + this.v.z * 3;
        {
          const t = tg.charge(this.p, prog, 'threat', 2.2);
          t.offscreen = t.targeted = true;
          t.remaining = Math.max(0, pr.attack.warn - pr.time);
        }
      } else this.missileCharge(tg, prog);
    }
    if (r.core === 'opening') {
      const c = this.sys.boss.phase.coreCycle;
      this.p.x = r.pos.x;
      this.p.y = r.pos.y + BOSS_SHAPE.rimY + 0.8;
      this.p.z = r.pos.z;
      tg.charge(this.p, c ? clamp01(this.sys.boss.coreTime / Math.max(0.05, c.opening)) : 1, 'weak', 2.8);
    }
  }
  private readonly threats = new BossThreats();
  protected missileCharge(_tg: ThreatSystem, _prog: number): void {}

  // ── 預熱 ───────────────────────────────────────────────

  warmup(_at: Readonly<Vec3Like>): void {
    this.warming = true;
  }

  endWarmup(): void {
    this.warming = false;
    this.titanShow = 0;
    this.reset();
  }

  dispose(): void {
    if (this.titan.root.visible) this.o.vista?.setMainVisible(true);
    if (this.o.vista) this.o.vista.rage = 0;
    this.disposeOwn();
    this.tower.dispose();
    this.light.dispose();
    this.titan.dispose();
    if (this.ownShare) {
      this.share.lit.dispose();
      this.share.depth.dispose();
      this.share.rows.dispose();
    }
    this.root.removeFromParent();
  }
}

const NEUTRAL: TitanPose = {};
/** 沒有特別樣式的扇區。 */
export const ARC_FLOOR = FLOOR_STYLE.arc;
