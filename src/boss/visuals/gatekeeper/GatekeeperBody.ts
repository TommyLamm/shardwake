// 守門者的外觀（M7-15）：核心機體（四面石塔，gatekeeperModel.ts）、光構環（LightConstruct）、神軀（titanGate.ts）三層。
//
// 時間表（秒；玩法時間由 gatekeeper.ts 決定，這裡只跟著 Boss.stateTime）：
//   登場 4.0    0–1.0 光線壓暗、星盤的影子掃過地面、神軀眼縫亮起；1.0–2.6 三道光環一個套一個落下、石塔成形；2.6–3.4 冠頂合攏、衝擊環、雙手按上牆頂；3.4–4.0 光線恢復
//   轉階段 3.5  一→二：0.5 外環碎裂墜坑、0.7 神軀單膝跪；二→三：0.6 冠頂裂開、1.0 神軀右臂斷落
//   死亡 3.5    0–0.9 環依序停住、0.9–1.3 靜止（只停特效的時間）、1.3–2.1 石塔塌縮成一點、2.1 象牙白光環、神軀低頭；1.6 起化為石頭，之後一直停在那裡
// 只讀玩法狀態；亂數用自己的雜湊。每畫面不配置記憶體。
import * as THREE from 'three';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import { WardenRows, wardenDepthMaterial } from '@/ai/warden/WardenShader';
import { buildWarden, wardenBufferGeometry, type WardenLevel } from '@/ai/warden/WardenMesh';
import type { QualityLevel } from '@/core/quality';
import { BOSS_SHAPE, petalTransform, type BossState } from '@/boss/Boss';
import type { BossAttackKind } from '@/boss/BossDef';
import type { BossSystem } from '@/boss/BossSystem';
import { DEFAULT_BOSS_SETTINGS, type BossBody, type BossVisualSettings, type BossVisualsOptions, type GlowScaleSource } from '@/boss/visuals/BossBody';
import { BossRig, type AttackStage, type BossRigEvents } from '@/boss/visuals/BossRig';
import { BEAM_STYLE, LightConstruct, setLightTime, type RingLook } from '@/boss/visuals/LightConstruct';
import { WardenPuppet, type WardenShare } from '@/boss/visuals/WardenPuppet';
import { GATE_BONES, GATE_CORE, GATE_MISSILE, GATE_PLATES } from '@/boss/visuals/gatekeeper/gatekeeperModel';
import { GATE_TITAN } from '@/boss/visuals/gatekeeper/titanGate';
import { BOSS_VISUAL_STYLE, type BossVisualStyle } from '@/boss/visuals/style';
import { TITAN_LOOK, TitanFigure, type TitanPose } from '@/boss/visuals/titan/TitanFigure';
import { PlasmaBolts } from '@/fx/PlasmaBolts';
import { TIMING, createTimeState, roleHex, threatEnvelope } from '@/fx/language/VisualLanguage';
import type { Vec3Like } from '@/physics/Physics';
import { calibratedGlow } from '@/world/LookProfile';

const RAD = Math.PI / 180;
const MISSILE_CAP = 40;
/** 塔身的細節級（0 最細）：低畫質用中距離的那一級。 */
const TOWER_LEVEL: Readonly<Record<QualityLevel, WardenLevel>> = { ultra: 0, high: 1, medium: 2, low: 2 };
/** 玩法的固定步（每秒幾步）。 */
const STEP_HZ = 120;

/** 光構環：直徑 9、12、15 m。 */
export const GATE_LIGHT_RINGS: readonly RingLook[] = [
  { radius: 4.5, band: 0.5, ticks: 48, gap: 0.16 },
  { radius: 6, band: 0.62, ticks: 60, gap: 0.12 },
  { radius: 7.5, band: 0.8, ticks: 72, gap: 0.2 },
  // 星盤的影子（登場時掃過地面；不發光）。
  { radius: 17, band: 2.6, ticks: 48, gap: 0.5 },
];
const SHADOW = 3;
/** 三道環平常的傾角（度）與慢慢轉向的速度。 */
const RING_TILT = [24, -17, 9] as const;
const RING_DRIFT = [0.13, -0.09, 0.06] as const;

/** 可調的演出數值。 */
export const GATE_STAGE = {
  /** 光環平常、攻擊時的不透明度與亮度（Bloom 閾值的倍數）。 */
  ringAlpha: 0.62,
  ringAlphaAttack: 0.8,
  ringGlow: 0.09,
  ringGlowAttack: 0.2,
  /** 平常的轉速（rad/s）、預警時與狂暴時的倍率。 */
  ringSpin: [0.32, -0.22, 0.15] as readonly number[],
  spinWarn: 5,
  spinEnrage: 3,
  /** 狂暴時地面外圈標線的不透明度。 */
  rageRing: 0.4,
  /** 連結神軀與核心的光鏈。 */
  chainAlpha: 0.55,
  /** 晶核打開時，從高台指向晶核的導引線。 */
  guideAlpha: 0.55,
  /** 登場時環境光壓低的比例。 */
  introDim: 0.4,
  /** 神軀現身的距離（鏡頭到競技場中心；m）與淡入秒數。 */
  titanNear: 46,
  titanFar: 54,
  titanFade: 1.4,
};

/** 神軀平常的姿勢與各種動作（相對於雙手扶牆的靜止姿勢；度、公尺）。 */
const ASLEEP: TitanPose = { headPitch: 16, chestY: -2.5, chestPitch: 5 };
const AWAKE: TitanPose = { headPitch: 0 };
const KNEEL: TitanPose = { chestY: -5, chestZ: 2, chestRoll: 3, headPitch: 6 };
const BROKEN: TitanPose = { chestY: -4, chestRoll: -5, chestYaw: 5, headRoll: -6, headPitch: 5 };
const RAGE: TitanPose = { chestZ: 4, headPitch: 8, chestPitch: 5 };
const DEAD: TitanPose = { chestY: -9, chestPitch: 12, headPitch: 34, chestZ: 3 };
/** 攻擊：抬手（預警）與揮下（生效）。 */
const RAISE: Partial<Record<BossAttackKind, TitanPose>> = {
  laserWalls: { handLX: -6, handLY: 17, handLZ: 2, handLRoll: 25, handLPitch: -30, headYaw: -7, chestRoll: -3 },
  missiles: { handLX: 2, handLY: 13, handLZ: -4, handLPitch: -65, headPitch: -3 },
  arcZones: { handLY: 9, handLPitch: -18, handRY: 9, handRPitch: -18, chestY: 3, headPitch: -6 },
  volley: { headPitch: 11, chestZ: 5, chestPitch: 5 },
  summon: { handRX: 3, handRY: 5, handRRoll: 18, headYaw: 12, handRPitch: 14 },
};
const STRIKE: Partial<Record<BossAttackKind, TitanPose>> = {
  laserWalls: { handLX: -9, handLY: 1, handLZ: 5, handLRoll: -8, handLPitch: 18, headYaw: -4, headPitch: 5 },
  missiles: { handLX: -8, handLY: 7, handLZ: 8, handLPitch: -5, headPitch: 3 },
  arcZones: { handLY: -0.6, handRY: -0.6, chestY: -3, headPitch: 9, chestPitch: 5 },
  volley: { headPitch: 5, chestZ: 2 },
  summon: { handRX: 1, handRY: -0.8, handRRoll: -5, headYaw: 8 },
};

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const NEG_Z = new THREE.Vector3(0, 0, -1);

function localShare(): WardenShare {
  return { rows: new WardenRows(4), lit: new THREE.MeshStandardMaterial(), depth: wardenDepthMaterial() };
}

export class GatekeeperBody implements BossBody, BossRigEvents {
  readonly root = new THREE.Group();
  readonly rig: BossRig;
  readonly titan: TitanFigure;
  readonly light = new LightConstruct(GATE_LIGHT_RINGS);
  tower: WardenPuppet;
  private towerQuality: QualityLevel = 'high';
  readonly missiles: THREE.InstancedMesh;
  readonly style: BossVisualStyle;
  dim = 0;
  /** 四座高台的導引線起點（競技場座標：中心 0,0；跟著 90° 旋轉不變）。 */
  private readonly perches = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly plumes = new PlasmaBolts(MISSILE_CAP);
  private readonly share: WardenShare;
  private readonly ownShare: boolean;
  private warming = false;
  /** 特效的時間（死亡時停 0.4 秒）與環的累積轉角、轉速。 */
  private clock = 0;
  private readonly angle = [0, 0, 0];
  private readonly speed = [0, 0, 0];
  private readonly ringQ = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  private readonly ringAt = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly ringA = [0, 0, 0];
  private snapRings = true;
  /** 第幾階段的環還在（2 = 三道）。 */
  private broken = 0;
  private shed = 0;
  private titanShow = 0;
  private wasPlaying = false;
  private petrify = 0;
  private fired = 0;
  private readonly state = createTimeState();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly coreAt = new THREE.Vector3();
  private readonly petalP0: THREE.Vector3[] = [];
  private readonly petalQ0: THREE.Quaternion[] = [];
  private readonly handL = new THREE.Vector3();
  private readonly handR = new THREE.Vector3();
  private readonly p = { x: 0, y: 0, z: 0 };
  private readonly cTint = new THREE.Color();

  constructor(
    private readonly sys: BossSystem,
    private readonly glow: GlowScaleSource,
    private readonly o: BossVisualsOptions = {},
  ) {
    this.style = o.style ?? BOSS_VISUAL_STYLE;
    this.root.name = 'boss:gatekeeper';
    this.rig = new BossRig(sys, this);
    this.ownShare = !o.share;
    this.share = o.share ?? localShare();
    const q = this.settings.quality;
    this.tower = this.buildTower();
    // 飛彈：六顆脫離的小行星，和敵人同一個材質（第 0 列 = 不動）。
    const geo = wardenBufferGeometry(buildWarden(GATE_MISSILE, 1));
    const rows = new Float32Array(MISSILE_CAP * 2);
    for (let i = 0; i < MISSILE_CAP; i++) rows[i * 2 + 1] = 1;
    geo.setAttribute('aRow', new THREE.InstancedBufferAttribute(rows, 2));
    this.missiles = new THREE.InstancedMesh(geo, this.share.lit, MISSILE_CAP);
    this.missiles.name = 'boss:missiles';
    this.missiles.count = 0;
    this.missiles.visible = false;
    this.missiles.frustumCulled = false;
    this.missiles.customDepthMaterial = this.share.depth as THREE.MeshDepthMaterial;
    this.missiles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.titan = new TitanFigure(GATE_TITAN, o.vista?.material.uniforms ?? null);
    this.titan.build(q === 'ultra' ? 2 : 1);
    this.titan.root.visible = false;
    for (let i = 0; i < 4; i++) {
      const [p, r] = [new THREE.Vector3(), new THREE.Quaternion()];
      petalTransform(i, 0, p, r);
      this.petalP0.push(p);
      this.petalQ0.push(r);
    }
    this.root.add(this.tower.mesh, this.missiles, this.plumes.mesh, this.light.root, this.titan.root);
    this.syncArena();
    this.poseTitan(0, true);
  }

  /** 塔身的細節跟著畫質；戰鬥中換畫質只換這一個網格（其餘狀態留著）。 */
  private buildTower(): WardenPuppet {
    const q = this.settings.quality;
    this.towerQuality = q;
    return new WardenPuppet('boss:tower', GATE_CORE, this.share, TOWER_LEVEL[q]);
  }

  private get settings(): BossVisualSettings {
    return this.o.settings?.() ?? DEFAULT_BOSS_SETTINGS;
  }

  litMaterials(): THREE.MeshStandardMaterial[] {
    return [];
  }

  syncArena(): void {
    const g = this.sys.arenaGeometry;
    const [cx, cz] = g.center;
    const yaw = Math.atan2(g.spawn.pos[0] - cx, g.spawn.pos[2] - cz);
    this.titan.root.position.set(cx, g.floorY, cz);
    this.titan.root.rotation.set(0, Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2), 0);
    this.titan.root.updateMatrixWorld(true);
    for (let i = 0; i < 4; i++) this.perches[i]!.set(cx + (i & 1 ? 19 : -19), g.floorY + 13.6, cz + (i & 2 ? 19 : -19));
    this.snapRings = true;
  }

  // ── 事件 ───────────────────────────────────────────────

  onState(state: BossState, prev: BossState): void {
    if (state === 'intro' || state === 'idle') this.reset();
    if (state === 'dead' && prev !== 'dying') this.reset();
    this.fired = 0;
  }

  onWound(step: number): void {
    // 掉一批外甲：每批四片（gatekeeperModel 的前 12 片）。
    this.shed = 2 ** (step * 4) - 1;
    this.burst('boss.gate.shed', this.rig.pos);
  }

  onAttack(kind: BossAttackKind, stage: AttackStage): void {
    if (kind === 'laserWalls' && stage === 'active') this.burst('boss.gate.wall', this.sys.lasers.origin);
    if (kind === 'summon') for (const p of this.sys.summon?.points ?? []) this.burst('boss.gate.summon', p, 1, this.sys.summon!.attack.warn);
  }

  private reset(): void {
    this.shed = 0;
    this.broken = 0;
    this.petrify = 0;
    this.fired = 0;
    this.titan.mend();
    this.snapRings = true;
  }

  private burst(id: string, at: Readonly<Vec3Like>, scale = 1, warn?: number): void {
    if (this.warming) return;
    this.o.play?.(id, at, warn === undefined ? { scale } : { scale, warn });
  }

  /** 演出時間點：t 第一次超過 at 時執行一次（bit = 編號）。 */
  private cue(bit: number, t: number, at: number): boolean {
    if (this.warming || t < at || this.fired & (1 << bit)) return false;
    this.fired |= 1 << bit;
    return true;
  }

  // ── 每畫面 ─────────────────────────────────────────────

  render(alpha: number, time: number, dt: number): void {
    const rig = this.rig;
    const sys = this.sys;
    rig.update(alpha);
    const set = this.settings;
    const still = set.quality === 'low';
    if (set.quality !== this.towerQuality) {
      this.tower.dispose();
      this.tower.mesh.removeFromParent();
      this.tower = this.buildTower();
      this.root.add(this.tower.mesh);
    }
    const gs = this.glow.glowScale;
    const t = rig.stateTime;
    const dying = rig.state === 'dying';
    // 死亡 0.9–1.3 秒：特效的時間停住。
    if (!(dying && t > 0.9 && t < 1.3)) this.clock += dt;
    setLightTime(this.clock);
    this.cues(t);
    const visible = this.warming || rig.inPlay;
    this.light.begin(this.coreWorld());
    this.towerFrame(visible, set, dying ? t : 0);
    this.ringFrame(visible, dt, set);
    this.attackFrame(alpha, set);
    this.missileFrame(alpha, gs);
    this.titanFrame(dt, still);
    if (visible) this.links(t);
    this.light.end();
    this.dim = rig.state === 'intro' ? GATE_STAGE.introDim * smooth(0, 0.8, t) * (1 - smooth(3.2, 4, t)) : 0;
    this.wasPlaying = rig.inPlay;
  }

  private coreWorld(): THREE.Vector3 {
    const r = this.rig;
    return this.coreAt.set(r.pos.x, r.pos.y + BOSS_SHAPE.coreY + BOSS_SHAPE.coreRise * r.open, r.pos.z);
  }

  /** 固定時間點的特效。 */
  private cues(t: number): void {
    const r = this.rig;
    const g = this.sys.arenaGeometry;
    const floor = this.p;
    floor.x = r.pos.x;
    floor.y = g.floorY;
    floor.z = r.pos.z;
    if (r.state === 'intro') {
      if (this.cue(0, t, 2.9)) {
        this.burst('boss.gate.land', floor);
        this.o.shake?.(floor, 0.5, 70);
      }
      if (this.cue(1, t, 0.3)) this.o.shake?.(null, 0.15, 0);
    } else if (r.state === 'transition') {
      if (r.phase === 0) {
        if (this.cue(2, t, 0.5)) {
          this.burst('boss.gate.shatter', r.pos);
          this.o.shake?.(r.pos, 0.4, 60);
        }
        if (this.cue(3, t, 1.4)) {
          // 神軀單膝跪下：全場震動、牆外落石與塵。
          this.o.shake?.(null, 0.6, 0);
          for (const s of [-1, 1]) this.burst('boss.gate.rubble', this.titan.point('root', [s * 22, 16.6, -29], this.v), 1);
        }
      } else {
        if (this.cue(4, t, 0.6)) {
          this.burst('boss.gate.shatter', r.pos);
          this.o.shake?.(r.pos, 0.4, 60);
        }
        if (this.cue(5, t, 1)) {
          this.titan.breakArm('R');
          this.o.shake?.(null, 0.6, 0);
          this.burst('boss.gate.rubble', this.titan.point('root', [-33, 17, -24], this.v), 1.4);
        }
      }
      this.broken = Math.max(this.broken, r.phase === 0 ? smooth(0.5, 1.6, t) : 1);
    } else if (r.state === 'dying') {
      if (this.cue(6, t, 2.1)) {
        this.burst('boss.gate.fall', r.pos);
        this.o.shake?.(r.pos, 0.9, 80);
      }
    }
  }

  private towerFrame(visible: boolean, set: BossVisualSettings, dyingT: number): void {
    const r = this.rig;
    const tw = this.tower;
    if (!tw.show(visible)) return;
    const b = this.sys.boss;
    const t = r.stateTime;
    const intro = r.state === 'intro';
    // 登場 1.0–2.4 秒慢慢成形；死亡 1.3–2.1 秒縮成一點。
    const scale = dyingT > 0 ? Math.max(0.001, 1 - smooth(1.3, 2.1, dyingT) ** 2) : 1;
    tw.fade(intro && !this.warming ? smooth(1, 2.4, t) : dyingT > 2.1 ? 0 : 1);
    this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r.spin);
    if (dyingT > 0) {
      const k = Math.min(0.35, dyingT * 0.1);
      this.q.multiply(this.q2.setFromAxisAngle(X_AXIS, k + (set.reduceMotion ? 0 : Math.sin(this.clock * 21) * 0.03 * (1 - smooth(0.8, 0.95, dyingT)))));
    }
    tw.place(this.m.compose(r.pos, this.q, this.s.setScalar(scale)));
    // 冠頂：登場時先張開，2.6–3.4 秒合攏。
    const open = intro ? 1 - smooth(2.6, 3.3, t) : r.open;
    for (let i = 0; i < 4; i++) {
      petalTransform(i, open, this.v, this.q);
      this.q2.copy(this.petalQ0[i]!).invert();
      this.q.multiply(this.q2);
      this.v2.copy(this.petalP0[i]!).applyQuaternion(this.q);
      tw.bone(GATE_BONES.petals[i]!, this.q, this.v.x - this.v2.x, this.v.y - this.v2.y, this.v.z - this.v2.z);
    }
    // 發射器：沿著赤道環的半徑伸縮；階段不用它時收進塔裡、熄滅。
    const S = BOSS_SHAPE;
    const e = r.emitters;
    const er = S.emitterIn + (S.emitterOut - S.emitterIn) * e;
    const es = 0.35 + 0.65 * e;
    const weakOn = b.weakExposed && b.state === 'fight';
    this.q.identity();
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const x = s * (er - S.emitterOut * es);
      const y = S.emitterY * (1 - es);
      tw.bone(GATE_BONES.emitters[i]!, this.q, x, y, 0, es);
      tw.bone(GATE_BONES.gems[i]!, this.q, x, y, 0, e > 0.5 || this.warming ? es : 0);
    }
    // 晶核。
    tw.bone(GATE_BONES.core, this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -r.spin * 2.2), 0, S.coreRise * open, 0);
    // 刻度環：赤道環跟著發射器；兩道斜環慢慢翻轉，晶核打開時放平讓開。
    const eq = er / S.emitterOut;
    tw.bone(GATE_BONES.equator, this.q.identity(), 0, S.emitterY, 0, eq);
    const flat = 1 - smooth(0, 0.6, r.open);
    const calm = set.reduceMotion ? 0.4 : 1;
    this.q.setFromAxisAngle(Z_AXIS, 66 * RAD * flat).premultiply(this.q2.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.clock * 0.35 * calm));
    tw.bone(GATE_BONES.gimbalA, this.q, 0, 0.1, 0);
    this.q.setFromAxisAngle(X_AXIS, -52 * RAD * flat).premultiply(this.q2.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -this.clock * 0.5 * calm));
    tw.bone(GATE_BONES.gimbalB, this.q, 0, 0.1, 0);
    // 狀態：眼縫、蓄力、命中閃光、外甲。
    const rows = tw.rows;
    const flash = clamp01(b.flash);
    const warn = r.attackStage === 'warn' ? r.attackProgress : 0;
    const wake = intro ? smooth(2.2, 3.2, t) : 1;
    const volley = r.attack === 'volley' || this.sys.projectile?.attack.kind === 'volley';
    const glow = dyingT > 0 ? Math.max(0, 1 - smooth(0.2, 0.9, dyingT)) : 1 + (r.enraged ? 0.35 : 0) + (weakOn ? 0.15 : 0);
    rows.state(tw.row, glow * wake + (this.warming ? 1 : 0), dyingT > 0 ? 0 : clamp01(0.55 * wake + (volley ? 0.45 : 0) + 0.3 * warn), warn, flash * 0.02);
    rows.wear(tw.row, r.state === 'intro' ? 0 : this.shed & ((1 << GATE_PLATES) - 1), 0, r.wounds >= 2 ? 1 : 0, 0);
    if (b.immuneFlash > 0.02) rows.tint(tw.row, 0.55, 0.55, 0.52, Math.min(0.5, b.immuneFlash * 0.5));
    else {
      this.cTint.setHex(b.defense.shield > 0 ? roleHex('shield') : 0xd8cbb0);
      rows.tint(tw.row, this.cTint.r, this.cTint.g, this.cTint.b, flash * Math.min(0.6, this.style.flashIntensity * 0.6));
    }
    tw.commit();
  }

  /** 光構環：平常斜斜地繞著核心，攻擊前依種類換姿勢並加速。 */
  private ringFrame(visible: boolean, dt: number, set: BossVisualSettings): void {
    const r = this.rig;
    const G = GATE_STAGE;
    const sys = this.sys;
    const t = r.stateTime;
    const intro = r.state === 'intro';
    const dying = r.state === 'dying';
    // 還在的環：第一階段三道、之後兩道（外環在第一次轉換時碎裂）。
    const last = this.broken >= 1 || r.phase > 0 ? 1 : 2;
    const warn = r.attack !== null && r.attackStage === 'warn';
    const p = r.attackProgress;
    for (let i = 0; i < 3; i++) {
      const gone = i === 2 ? (r.phase > 0 ? 1 : this.broken) : 0;
      const at = this.v.copy(r.pos);
      // 平常：各自的傾角，慢慢擺動。
      const calm = set.reduceMotion ? 0.3 : 1;
      this.q.setFromAxisAngle(X_AXIS, (-90 + RING_TILT[i]! + Math.sin(this.clock * 0.4 + i * 2) * 5 * calm) * RAD);
      this.q.premultiply(this.q2.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.clock * RING_DRIFT[i]! * calm + i));
      let a: number = G.ringAlpha;
      let glow: number = G.ringGlow;
      let spin = G.ringSpin[i]!;
      if (r.enraged) {
        // 狂暴：貼近、高速轉。
        a = 0.6;
        glow = 0.3;
        spin *= G.spinEnrage;
      }
      if (r.attack && r.state === 'fight') {
        if (warn) {
          spin *= 1 + (G.spinWarn - 1) * p;
          glow = G.ringGlowAttack;
        }
        if (r.attack === 'laserWalls') {
          if (i === last) {
            // 最外圈放平、落到光牆的高度，變成光牆。
            this.q.setFromAxisAngle(X_AXIS, -90 * RAD);
            const f = sys.lasers;
            const k = warn ? smooth(0, 0.75, p) : 1;
            at.lerp(this.v2.set(f.origin.x, f.origin.y + f.height, f.origin.z), k);
            a = warn ? G.ringAlphaAttack * (1 - smooth(0.8, 1, p)) : 0;
          }
        } else if (r.attack === 'arcZones') {
          this.q.setFromAxisAngle(X_AXIS, -90 * RAD);
          at.y -= (i + 1) * 1.1 * (warn ? smooth(0, 0.8, p) : 1);
          if (warn) a = G.ringAlphaAttack;
        } else if (r.attack === 'missiles' || r.attack === 'volley') {
          // 一層一層的環對著玩家，像張開的瞳孔。
          this.v2.set(sys.aim.x - r.pos.x, sys.aim.y - r.pos.y, sys.aim.z - r.pos.z);
          if (this.v2.lengthSq() > 1e-4) this.q.setFromUnitVectors(Z_AXIS, this.v2.normalize());
          at.addScaledVector(this.v2, (2 - i) * 0.9);
          if (warn) a = G.ringAlphaAttack * 0.8;
        } else if (r.attack === 'summon') {
          this.titan.point('head', [0, 34, -40], this.v2).sub(r.pos).normalize();
          this.q.setFromUnitVectors(Z_AXIS, this.v2);
        }
      }
      // 晶核打開：全部放平、往下讓開（準星從高處看過來時不擋）。
      if (r.open > 0.02 && !(r.attack === 'laserWalls' && i === last)) {
        this.q.slerp(this.q2.setFromAxisAngle(X_AXIS, -90 * RAD), smooth(0, 0.6, r.open));
        at.y -= 1.6 * smooth(0, 0.6, r.open);
      }
      if (intro) {
        // 1.0–2.6 秒：一個套一個從高處落下。
        const k = smooth(1 + i * 0.35, 1.7 + i * 0.35, t);
        this.q.setFromAxisAngle(X_AXIS, -90 * RAD);
        at.y += (1 - k) * 16;
        a = G.ringAlphaAttack * k;
        glow = G.ringGlowAttack;
        spin *= 1 + 5 * (1 - k);
      } else if (r.state === 'transition') {
        glow = G.ringGlowAttack;
        spin *= 4;
      } else if (dying) {
        // 依序停住，塌縮時一起縮掉。
        spin = t > 0.3 * (i + 1) ? 0 : spin;
        a = t > 0.3 * (i + 1) ? 0.3 : G.ringAlpha;
        a *= 1 - smooth(1.3, 2, t);
      }
      if (!visible) a = 0;
      if (this.warming) a = 0.5;
      const snap = this.snapRings || this.warming || !this.wasPlaying;
      const k = snap ? 1 : 1 - Math.exp(-dt * (intro ? 30 : 7));
      this.ringAt[i]!.lerp(at, k);
      this.ringQ[i]!.slerp(this.q, k);
      this.ringA[i]! += (a - this.ringA[i]!) * (snap ? 1 : 1 - Math.exp(-dt * 12));
      this.speed[i]! += (spin - this.speed[i]!) * (snap ? 1 : 1 - Math.exp(-dt * 5));
      if (!(dying && t > 0.9 && t < 1.3)) this.angle[i]! += this.speed[i]! * dt * (set.reduceMotion ? 0.35 : 1);
      const mesh = this.light.rings[i]!;
      mesh.position.copy(this.ringAt[i]!);
      mesh.quaternion.copy(this.ringQ[i]!);
      // 碎掉的外環往下墜。
      if (gone > 0) mesh.position.y -= gone * gone * 9;
      this.light.ring(i, this.ringA[i]!, this.angle[i]!, glow, this.warming ? 0 : gone);
    }
    // 登場 0–1.0 秒：星盤的影子從神軀腳下掃過地面。
    const sh = this.light.rings[SHADOW]!;
    const k = smooth(0, 1.5, t);
    // 狂暴：地面星圖的外圈標線變紅、慢慢倒轉；地面攻擊期間讓開，不和預警混在一起。
    const ground = r.attack === 'laserWalls' || r.attack === 'arcZones' || sys.arcs.stage !== 'idle' || sys.lasers.stage !== 'idle';
    const rage = r.enraged && r.state === 'fight' ? 1 : 0;
    this.rage += (rage - this.rage) * Math.min(1, dt * 2);
    this.rageRing += ((rage && !ground ? GATE_STAGE.rageRing : 0) - this.rageRing) * Math.min(1, dt * 5);
    if (intro || this.warming) this.light.ring(SHADOW, this.warming ? 0.1 : 0.75 * smooth(0, 0.35, t) * (1 - smooth(1, 1.9, t)), t * 0.5, 0);
    else this.light.ring(SHADOW, this.rageRing, -this.clock * 0.12, 0.35);
    if (sh.visible) {
      if (intro || this.warming) this.titan.point('root', [0, 0.06, -34 + 50 * (set.reduceMotion ? 0.6 : k)], sh.position);
      else sh.position.set(sys.arenaGeometry.center[0], sys.arenaGeometry.floorY + 0.06, sys.arenaGeometry.center[1]);
      sh.quaternion.setFromAxisAngle(X_AXIS, -90 * RAD);
    }
    this.snapRings = false;
  }

  private attackFrame(alpha: number, set: BossVisualSettings): void {
    const sys = this.sys;
    const f = sys.lasers;
    const E = this.state;
    threatEnvelope(f.stage === 'warn' ? f.time : f.warnTime + f.time, f.warnTime, f.duration, set.reduceFlash, E);
    this.light.wall(f, alpha, Math.min(2.2, E.brightness) * E.frame);
    const a = sys.arcs;
    threatEnvelope(a.stage === 'warn' ? a.time : a.warnTime + a.time, a.warnTime, a.activeTime, set.reduceFlash, E);
    this.light.arcs(a, Math.min(2, E.brightness), true);
    if (this.warming) {
      const L = this.light;
      for (const m of [L.walls, L.floor, L.spikes]) m.visible = true;
    }
    // 飛彈的落點：沿目前的方向飛到玩家腳下的高度（或最接近玩家的地方）。
    const floor = Math.max(sys.arenaGeometry.floorY, sys.aim.y - 1.1);
    for (const m of sys.missiles.missiles) {
      if (!m.alive || m.age < m.homingDelay) continue;
      const v = m.velocity;
      const vv = v.x * v.x + v.y * v.y + v.z * v.z || 1;
      // 進入近炸範圍（玩家中心 proximity 公尺以內）或撞到地面，先到的那個；都不會時用最接近玩家的地方。
      const dx = sys.aim.x - m.position.x;
      const dy = sys.aim.y - m.position.y;
      const dz = sys.aim.z - m.position.z;
      const near = Math.max(0, (dx * v.x + dy * v.y + dz * v.z) / vv);
      const miss = Math.hypot(dx - v.x * near, dy - v.y * near, dz - v.z * near);
      const enter = miss < m.proximity ? Math.max(0, near - Math.sqrt((m.proximity * m.proximity - miss * miss) / vv)) : Infinity;
      const fall = v.y < -0.5 ? Math.max(0, (sys.arenaGeometry.floorY - m.position.y) / v.y) : Infinity;
      // 近炸在固定步的線段上取離玩家最近的點（hazards.ts），所以進到下一步。
      const burst = Math.min(near, Math.ceil(enter * STEP_HZ - 1e-6) / STEP_HZ);
      const at = enter < fall ? burst : Number.isFinite(fall) ? fall : near;
      if (!Number.isFinite(at) || at < 0) continue;
      // 還早的時候方向還在變，先不畫；落在場外的也不畫。
      const x = m.position.x + v.x * at;
      const z = m.position.z + v.z * at;
      const [x0, z0] = sys.arenaGeometry.floorMin;
      const [x1, z1] = sys.arenaGeometry.floorMax;
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      this.light.spot(x, floor + 0.05, z, m.radius, clamp01(1 - at / 1.2), clamp01(m.age * 3) * clamp01((1.7 - at) * 2.5) * 0.9);
    }
    if (this.warming) this.light.spot(this.rig.pos.x, this.rig.pos.y - 3, this.rig.pos.z, 2.4, 0.5, 0.5);
  }

  private missileFrame(alpha: number, gs: number): void {
    let k = 0;
    this.plumes.begin();
    const color = roleHex('threat');
    const gi = calibratedGlow(color, 1.5) * gs;
    for (const m of this.sys.missiles.missiles) {
      if (!m.alive || k >= MISSILE_CAP) continue;
      const a = m.previousPosition;
      const b = m.position;
      const v = m.velocity;
      const l = Math.hypot(v.x, v.y, v.z) || 1;
      this.q.setFromUnitVectors(NEG_Z, this.v2.set(v.x / l, v.y / l, v.z / l));
      this.v.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
      this.missiles.setMatrixAt(k++, this.m.compose(this.v, this.q, this.s.setScalar(1)));
      this.plumes.add(m, alpha, this.style.missileRadius, this.style.missileTrail, color, gi);
    }
    if (this.warming && k === 0) this.missiles.setMatrixAt(k++, this.m.makeTranslation(this.rig.pos.x + 5, this.rig.pos.y, this.rig.pos.z));
    this.missiles.count = k;
    this.missiles.visible = k > 0;
    if (k > 0) this.missiles.instanceMatrix.needsUpdate = true;
    this.plumes.end();
  }

  // ── 神軀 ───────────────────────────────────────────────

  private poseTitan(t: number, snap: boolean): void {
    const r = this.rig;
    const T = this.titan;
    T.setGoal(r.state === 'idle' ? ASLEEP : AWAKE);
    if (r.state === 'intro') {
      T.setGoal(ASLEEP, 1 - smooth(0.2, 1.4, t));
      // 雙手抬起、2.9 秒按上牆頂。
      const up = smooth(1.2, 2.3, t) * (1 - smooth(2.7, 2.95, t));
      T.addGoal(RAISE.arcZones!, up);
    }
    const kneel = r.phase === 0 ? (r.state === 'transition' ? smooth(0.7, 1.4, t) : 0) : r.phase === 1 ? 1 : 0;
    if (kneel > 0) T.addGoal(KNEEL, kneel);
    if (r.phase === 2) T.addGoal(BROKEN, 1);
    if (r.state === 'transition' && r.phase === 1) T.addGoal(BROKEN, smooth(0.9, 1.6, t));
    if (r.enraged && r.state === 'fight') T.addGoal(RAGE, 1);
    if (r.state === 'dying' || r.state === 'dead') T.setGoal(DEAD);
    else if (r.state === 'fight') {
      if (r.attack) {
        const pose = r.attackStage === 'warn' ? RAISE[r.attack] : STRIKE[r.attack];
        if (pose) T.addGoal(pose, r.attackStage === 'warn' ? smooth(0, 0.7, r.attackProgress) * (1 - smooth(0.92, 1, r.attackProgress) * 0.5) : 1);
      }
      // 呼吸。
      T.addGoal(BREATH, Math.sin(this.clock * 0.55));
    }
    if (snap) T.snap();
  }

  private titanFrame(dt: number, still: boolean): void {
    const r = this.rig;
    const T = this.titan;
    const G = GATE_STAGE;
    // 走到競技場門口才現身（平常只看得到遠景的主角），兩尊不會同時出現。
    const eye = this.o.viewer?.();
    const g = this.sys.arenaGeometry;
    const d = eye ? Math.hypot(eye.x - g.center[0], eye.z - g.center[1]) : 0;
    const want = this.warming || r.inPlay || (eye ? d < (this.titanShow > 0 ? G.titanFar : G.titanNear) : false);
    this.titanShow = this.warming || r.inPlay ? 1 : clamp01(this.titanShow + (want ? dt : -dt) / G.titanFade);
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
    const attack = r.attack !== null ? 1 : 0;
    const awake = r.state === 'idle' ? 0 : r.state === 'intro' ? smooth(0.3, 1, t) : gone ? 1 - smooth(0.4, 1.6, t) : 1;
    const eyeK = awake * (r.enraged ? 1.4 : 1) * (r.attack === 'volley' ? 1.3 : 1);
    this.live = this.live + (attack - this.live) * Math.min(1, dt * 4);
    const fade = 1 - this.titanShow;
    T.setLook(r.wounds + (gone ? 1 : 0), this.petrify, Math.min(1, L.mute + L.muteAttack * this.live + fade), L.asleep + (1 - L.asleep) * Math.max(awake, 0.35), L.eye * b * eyeK * (1 - fade), L.crack * b * (1 - this.petrify) * (1 - fade), L.dial * b * (0.35 + 0.65 * awake) * (1 - fade));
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
    if (!gone || t < 3.5) T.dialAngle += dt * (gone ? 0.05 * (1 - this.petrify) : r.attack && r.attackStage === 'warn' ? 0.35 : r.inPlay ? 0.1 : 0.03);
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
  private live = 0;
  /** 狂暴的漸變：天空裂紋、地面標線。 */
  private rage = 0;
  private rageRing = 0;
  private frozen = false;
  private stillKey = -1;
  private stillDone = false;

  /** 神軀與核心的連結：兩手與胸口的光鏈；晶核打開時的導引線；召喚時神軀的手 → 生成點。 */
  private links(t: number): void {
    const r = this.rig;
    const L = this.light;
    const T = this.titan;
    if (!T.root.visible) return;
    const k = this.warming ? 1 : r.state === 'intro' ? smooth(2, 3, t) : r.state === 'dying' ? 1 - smooth(0.5, 0.9, t) : 1;
    const glow = 0.34 + (r.enraged ? 0.25 : 0);
    T.point('handL', [37, 21, -18], this.handL);
    T.point('handR', [-37, 21, -18], this.handR);
    if (k > 0) {
      const a = GATE_STAGE.chainAlpha * k;
      L.beam(BEAM_STYLE.chain, this.handL, r.pos, 0.62, a, glow, 0);
      if (!T.lostArm) L.beam(BEAM_STYLE.chain, this.handR, r.pos, 0.62, a, glow, 2.1);
      L.beam(BEAM_STYLE.chain, T.point('chest', [0, 27.5, -46], this.v), r.pos, 0.8, a, glow, 4.2);
    }
    const open = this.warming ? 1 : r.core === 'opening' ? 0.6 : smooth(0.1, 0.6, r.open);
    if (open > 0.05 && (r.state === 'fight' || this.warming)) for (const p of this.perches) L.beam(BEAM_STYLE.guide, p, this.coreAt, 0.2, GATE_STAGE.guideAlpha * open, 1);
    const sm = this.sys.summon;
    if (sm) {
      const p = clamp01(sm.time / Math.max(0.05, sm.attack.warn));
      for (const at of sm.points) L.beam(BEAM_STYLE.ray, T.lostArm ? this.handL : this.handR, at, 0.12, 0.7, 0.6, 0, smooth(0.1, 0.7, p));
    }
  }

  backdrop(from: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, max: number, normal: Vec3Like): number | null {
    return this.titanShow >= 1 ? this.titan.raycast(from, dir, max, normal) : null;
  }

  /** 和敵人的預警同一個 draw call：齊射的眼縫蓄力、召喚點、晶核打開。 */
  telegraph(tg: TelegraphVisuals, time: number, _alpha: number): void {
    const r = this.rig;
    if (!r.inPlay) return;
    const threat = roleHex('threat');
    const pr = this.sys.projectile;
    if (pr && !pr.firing) {
      const prog = clamp01(pr.time / Math.max(0.05, pr.attack.warn));
      const aim = this.sys.aim;
      this.v.set(aim.x - r.pos.x, aim.y - r.pos.y, aim.z - r.pos.z).normalize();
      if (pr.attack.kind === 'volley') {
        this.p.x = r.pos.x + this.v.x * 3;
        this.p.y = r.pos.y + 0.4 + this.v.y * 3;
        this.p.z = r.pos.z + this.v.z * 3;
        tg.charge(this.p, prog, threat, time, 1.7);
        tg.laser(this.p, aim, prog, prog > 1 - TIMING.criticalFraction, threat, time, 0.9);
      } else {
        // 飛彈：六顆小行星在環上亮起。
        for (let i = 0; i < 6; i++) {
          const a = this.angle[0]! + (i / 6) * Math.PI * 2;
          this.v2.set(Math.cos(a) * 4.3, Math.sin(a) * 4.3, 0).applyQuaternion(this.ringQ[0]!).add(this.ringAt[0]!);
          this.p.x = this.v2.x;
          this.p.y = this.v2.y;
          this.p.z = this.v2.z;
          tg.charge(this.p, prog, threat, time, 0.8);
        }
      }
    }
    const sm = this.sys.summon;
    if (sm) for (const p of sm.points) tg.charge(p, clamp01(sm.time / Math.max(0.05, sm.attack.warn)), threat, time, 1.8);
    if (r.core === 'opening') {
      const c = this.sys.boss.phase.coreCycle;
      this.p.x = r.pos.x;
      this.p.y = r.pos.y + BOSS_SHAPE.rimY + 0.8;
      this.p.z = r.pos.z;
      tg.charge(this.p, c ? clamp01(this.sys.boss.coreTime / Math.max(0.05, c.opening)) : 1, roleHex('weak'), time, 2.2);
    }
  }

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
    this.tower.dispose();
    this.missiles.geometry.dispose();
    this.missiles.dispose();
    this.plumes.mesh.geometry.dispose();
    this.plumes.material.dispose();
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

const BREATH: TitanPose = { chestY: 0.5, headPitch: 0.8, chestPitch: 0.4 };
