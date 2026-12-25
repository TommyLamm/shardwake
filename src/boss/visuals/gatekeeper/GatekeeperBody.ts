// 守門者的外觀（M7-15）：核心機體（四面石塔，gatekeeperModel.ts）、光構環（LightConstruct）、神軀（titanGate.ts）三層；共用的部分在 StageBody.ts。
//
// 時間表（秒；玩法時間由 gatekeeper.ts 決定，這裡只跟著 Boss.stateTime）：
//   登場 4.0    0–1.0 光線壓暗、星盤的影子掃過地面、神軀眼縫亮起；1.0–2.6 三道光環一個套一個落下、石塔成形；2.6–3.4 冠頂合攏、衝擊環、雙手按上牆頂；3.4–4.0 光線恢復
//   轉階段 3.5  一→二：0.5 外環碎裂墜坑、0.7 神軀單膝跪；二→三：0.6 冠頂裂開、1.0 神軀右臂斷落
//   死亡 3.5    0–0.9 環依序停住、0.9–1.3 靜止（只停特效的時間）、1.3–2.1 石塔塌縮成一點、2.1 象牙白光環、神軀低頭；1.6 起化為石頭，之後一直停在那裡
// 只讀玩法狀態；亂數用自己的雜湊。每畫面不配置記憶體。
import * as THREE from 'three';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import { buildWarden, wardenBufferGeometry } from '@/ai/warden/WardenMesh';
import type { BossAttackKind } from '@/boss/BossDef';
import type { BossSystem } from '@/boss/BossSystem';
import type { BossVisualSettings, BossVisualsOptions, GlowScaleSource } from '@/boss/visuals/BossBody';
import type { AttackStage } from '@/boss/visuals/BossRig';
import { BEAM_STYLE, FLOOR_STYLE, LightConstruct, type RingLook } from '@/boss/visuals/LightConstruct';
import { RAD, StageBody, X_AXIS, Y_AXIS, Z_AXIS, clamp01, smooth } from '@/boss/visuals/StageBody';
import { GATE_BONES, GATE_CORE, GATE_MISSILE, GATE_PLATES } from '@/boss/visuals/gatekeeper/gatekeeperModel';
import { GATE_TITAN } from '@/boss/visuals/gatekeeper/titanGate';
import type { TitanFigure, TitanPose } from '@/boss/visuals/titan/TitanFigure';
import { BOSS_SHAPE } from '@/boss/Boss';
import { PlasmaBolts } from '@/fx/PlasmaBolts';
import { roleHex } from '@/fx/language/VisualLanguage';
import type { Vec3Like } from '@/physics/Physics';
import { calibratedGlow } from '@/world/LookProfile';

const MISSILE_CAP = 40;
/** 玩法的固定步（每秒幾步）。 */
const STEP_HZ = 120;
const NEG_Z = new THREE.Vector3(0, 0, -1);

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
  /** 光環平常、攻擊時的不透明度與亮度（Bloom 閾值的倍數）。平常只看得出形狀，出招才亮（M7-16 由 0.62 調淡）。 */
  ringAlpha: 0.26,
  ringAlphaAttack: 0.8,
  ringGlow: 0.09,
  ringGlowAttack: 0.2,
  /** 平常的轉速（rad/s）、預警時與狂暴時的倍率。 */
  ringSpin: [0.32, -0.22, 0.15] as readonly number[],
  spinWarn: 5,
  spinEnrage: 3,
  /** 狂暴時地面外圈標線的不透明度。 */
  rageRing: 0.4,
  /** 連結神軀與核心的光鏈（M7-16 由 0.55 調淡）。 */
  chainAlpha: 0.16,
};

/** 神軀平常的姿勢與各種動作（相對於雙手扶牆的靜止姿勢；度、公尺）。 */
const ASLEEP: TitanPose = { headPitch: 16, chestY: -2.5, chestPitch: 5 };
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
const BREATH: TitanPose = { chestY: 0.5, headPitch: 0.8, chestPitch: 0.4 };

export class GatekeeperBody extends StageBody {
  readonly missiles: THREE.InstancedMesh;
  protected readonly shedId = 'boss.gate.shed';
  private readonly plumes = new PlasmaBolts(MISSILE_CAP);
  /** 環的累積轉角、轉速、朝向、位置、不透明度。 */
  private readonly angle = [0, 0, 0];
  private readonly speed = [0, 0, 0];
  private readonly ringQ = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  private readonly ringAt = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly ringA = [0, 0, 0];
  private snapRings = true;
  /** 外環碎裂的程度（1 = 沒有了）。 */
  private broken = 0;
  private rageRing = 0;
  private readonly handL = new THREE.Vector3();
  private readonly handR = new THREE.Vector3();

  constructor(sys: BossSystem, glow: GlowScaleSource, o: BossVisualsOptions = {}) {
    super(sys, glow, o, {
      name: 'gatekeeper', core: GATE_CORE, plates: GATE_PLATES, bones: GATE_BONES, titan: GATE_TITAN,
      light: new LightConstruct(GATE_LIGHT_RINGS), fill: 'arc', floorStyle: FLOOR_STYLE.arc,
      dead: DEAD, breath: BREATH, raise: RAISE, strike: STRIKE,
    });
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
    this.root.add(this.missiles, this.plumes.mesh);
  }

  override syncArena(): void {
    super.syncArena();
    this.snapRings = true;
  }

  protected override reset(): void {
    super.reset();
    this.broken = 0;
    this.snapRings = true;
  }

  override onAttack(kind: BossAttackKind, stage: AttackStage): void {
    if (kind === 'laserWalls' && stage === 'active') this.burst('boss.gate.wall', this.sys.lasers.origin);
    if (kind === 'summon') for (const p of this.sys.summon?.points ?? []) this.burst('boss.gate.summon', p, 1, this.sys.summon!.attack.warn);
  }

  protected override dialSpeed(gone: boolean): number {
    const r = this.rig;
    return gone ? 0.05 : r.attack && r.attackStage === 'warn' ? 0.35 : r.inPlay ? 0.1 : 0.03;
  }

  /** 固定時間點的特效。 */
  protected cues(t: number): void {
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

  protected towerFrame(set: BossVisualSettings, dyingT: number): void {
    const r = this.rig;
    const tw = this.tower;
    const b = this.sys.boss;
    const t = r.stateTime;
    const intro = r.state === 'intro';
    // 登場 1.0–2.4 秒慢慢成形；死亡 1.3–2.1 秒縮成一點。
    tw.fade(intro && !this.warming ? smooth(1, 2.4, t) : dyingT > 2.1 ? 0 : 1);
    this.placeCore(dyingT, dyingT > 0 ? Math.max(0.001, 1 - smooth(1.3, 2.1, dyingT) ** 2) : 1, set.reduceMotion ? 0 : Math.sin(this.clock * 21) * 0.03 * (1 - smooth(0.8, 0.95, dyingT)));
    // 冠頂：登場時先張開，2.6–3.4 秒合攏。
    const open = intro ? 1 - smooth(2.6, 3.3, t) : r.open;
    this.petalFrame(open);
    const er = this.emitterFrame();
    this.coreFrame(open);
    // 刻度環：赤道環跟著發射器；兩道斜環慢慢翻轉，晶核打開時放平讓開。
    tw.bone(GATE_BONES.equator, this.q.identity(), 0, BOSS_SHAPE.emitterY, 0, er / BOSS_SHAPE.emitterOut);
    const flat = 1 - smooth(0, 0.6, r.open);
    const calm = set.reduceMotion ? 0.4 : 1;
    this.q.setFromAxisAngle(Z_AXIS, 66 * RAD * flat).premultiply(this.q2.setFromAxisAngle(Y_AXIS, this.clock * 0.35 * calm));
    tw.bone(GATE_BONES.gimbalA, this.q, 0, 0.1, 0);
    this.q.setFromAxisAngle(X_AXIS, -52 * RAD * flat).premultiply(this.q2.setFromAxisAngle(Y_AXIS, -this.clock * 0.5 * calm));
    tw.bone(GATE_BONES.gimbalB, this.q, 0, 0.1, 0);
    // 狀態：眼縫、蓄力、命中閃光、外甲。
    const warn = r.attackStage === 'warn' ? r.attackProgress : 0;
    const wake = intro ? smooth(2.2, 3.2, t) : 1;
    const volley = r.attack === 'volley' || this.sys.projectile?.attack.kind === 'volley';
    const glow = dyingT > 0 ? Math.max(0, 1 - smooth(0.2, 0.9, dyingT)) : 1 + (r.enraged ? 0.35 : 0) + (b.weakExposed && b.state === 'fight' ? 0.15 : 0);
    this.stateFrame(glow * wake, dyingT > 0 ? 0 : clamp01(0.55 * wake + (volley ? 0.45 : 0) + 0.3 * warn));
  }

  /** 光構環：平常斜斜地繞著核心，攻擊前依種類換姿勢並加速。 */
  protected constructFrame(visible: boolean, dt: number, set: BossVisualSettings): void {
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
      this.q.premultiply(this.q2.setFromAxisAngle(Y_AXIS, this.clock * RING_DRIFT[i]! * calm + i));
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
    this.rageRing += ((r.enraged && r.state === 'fight' && !ground ? GATE_STAGE.rageRing : 0) - this.rageRing) * Math.min(1, dt * 5);
    if (intro || this.warming) this.light.ring(SHADOW, this.warming ? 0.1 : 0.75 * smooth(0, 0.35, t) * (1 - smooth(1, 1.9, t)), t * 0.5, 0);
    else this.light.ring(SHADOW, this.rageRing, -this.clock * 0.12, 0.35);
    if (sh.visible) {
      if (intro || this.warming) this.titan.point('root', [0, 0.06, -34 + 50 * (set.reduceMotion ? 0.6 : k)], sh.position);
      else sh.position.set(sys.arenaGeometry.center[0], sys.arenaGeometry.floorY + 0.06, sys.arenaGeometry.center[1]);
      sh.quaternion.setFromAxisAngle(X_AXIS, -90 * RAD);
    }
    this.snapRings = false;
  }

  protected projectileFrame(alpha: number): void {
    const sys = this.sys;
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
    this.missileFrame(alpha, this.glow.glowScale);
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

  protected stagePose(T: TitanFigure, t: number): void {
    const r = this.rig;
    if (r.state === 'idle') T.setGoal(ASLEEP);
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
  }

  protected summonFrom(_at: Readonly<Vec3Like>, out: THREE.Vector3): boolean {
    out.copy(this.titan.lostArm ? this.handL : this.handR);
    return true;
  }

  /** 神軀與核心的連結：兩手與胸口的光鏈。 */
  protected links(t: number): void {
    const r = this.rig;
    const L = this.light;
    const T = this.titan;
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
  }

  /** 飛彈：六顆小行星在環上亮起。 */
  protected override missileCharge(tg: TelegraphVisuals, prog: number, time: number): void {
    for (let i = 0; i < 6; i++) {
      const a = this.angle[0]! + (i / 6) * Math.PI * 2;
      this.v2.set(Math.cos(a) * 4.3, Math.sin(a) * 4.3, 0).applyQuaternion(this.ringQ[0]!).add(this.ringAt[0]!);
      this.p.x = this.v2.x;
      this.p.y = this.v2.y;
      this.p.z = this.v2.z;
      tg.charge(this.p, prog, roleHex('threat'), time, 0.8);
    }
  }

  protected override disposeOwn(): void {
    this.missiles.geometry.dispose();
    this.missiles.dispose();
    this.plumes.mesh.geometry.dispose();
    this.plumes.material.dispose();
  }
}
