// 霜脈的外觀（M7-16）：冰封的石鼓（frostModel.ts）、冰晶冠與冰針環（LightConstruct.needle）、沉眠者的神軀（titanFrost.ts）。
//
// 時間表（秒；玩法時間由 frostVein.ts 決定，這裡只跟著 Boss.stateTime）：
//   登場 4.0    0–1.0 安靜，霜從入口往中央爬；0.9–2.2 石鼓從冰裡浮出；1.6–2.8 冰晶冠長出來；2.9 落定，一圈霜推開；3.4–4.0 光線恢復
//   轉階段 3.5  0.5 冰晶冠碎裂往外彈、停在半空 0.5 秒、1.2 起落下；神軀抬頭；二→三另加 1.2 起面具與神軀睜眼；2.0–3.2 較短的冠重新長出
//   死亡 3.5    0–1.3 冠一根根熄滅、眼睛閉上；0.9–1.3 靜止（只停特效的時間）；2.1 碎成雪；神軀低頭回到睡姿，1.6 起化為石頭；之後全場飄雪
// 五種攻擊的光構：
//   霜環   冰針往下插成一圈，在起始半徑的地面慢慢立起低牆（LightConstruct.wave = 判定的半徑、厚、高）
//   永凍   冰針放平往外張開；冰從圖樣的邊緣往內結，外側象牙白虛線是乾燥的安全區（FLOOR_STYLE.ice）
//   落冰   冰針往上升；落點先有影子，再收成紅齒圓；冰晶在最後一秒從天上掉下來
//   散射   整排冰針同時轉向玩家並變紅，每一輪少四根，打完再長回來
//   召喚   四根石棺柱其中一根拉一條線到生成點，生成點是直立的門
import * as THREE from 'three';
import { buildWarden, wardenBufferGeometry } from '@/ai/warden/WardenMesh';
import type { BossAttackKind } from '@/boss/BossDef';
import type { BossSystem } from '@/boss/BossSystem';
import type { Icicle } from '@/boss/frostHazards';
import type { BossVisualSettings, BossVisualsOptions, GlowScaleSource } from '@/boss/visuals/BossBody';
import type { AttackStage } from '@/boss/visuals/BossRig';
import { BEAM_STYLE, FLOOR_STYLE, LightConstruct, needlePose, type NeedleLook, type NeedlePose } from '@/boss/visuals/LightConstruct';
import { StageBody, Y_AXIS, clamp01, smooth } from '@/boss/visuals/StageBody';
import { FROST_BONES, FROST_CORE, FROST_ICICLE, FROST_LID_LIFT, FROST_PLATES } from '@/boss/visuals/frost/frostModel';
import { FROST_TITAN } from '@/boss/visuals/frost/titanFrost';
import type { TitanFigure, TitanPose } from '@/boss/visuals/titan/TitanFigure';
import type { Vec3Like } from '@/physics/Physics';

const CROWN = 0;
const ROW = 1;
export const FROST_NEEDLES: readonly NeedleLook[] = [
  // 冰晶冠：從杯口往上長，每四根一根長的。
  { count: 20, radius: 2.05, length: 3.4, width: 0.17, y: 1.35, tilt: 0.34, crown: true },
  // 冰針環：垂直排成一圈，平常完全不動。
  { count: 18, radius: 4.3, length: 1.9, width: 0.11, y: 0.2, tilt: 0, crown: false },
];
/** 每個階段的冠剩幾根。 */
const CROWN_LEFT = [20, 15, 10] as const;
/** 同時最多幾根落冰（6 發，狂暴 8 發；每根存在 1.3 秒）。 */
const ICICLE_CAP = 8;

/** 可調的演出數值。 */
export const FROST_STAGE = {
  /** 冠與冰針平常、攻擊時的不透明度；狂暴時的熱度（0 = 淡冰、1 = 黑芯紅緣）。 */
  crownAlpha: 0.62,
  rowAlpha: 0.34,
  attackAlpha: 0.95,
  // 只有實際瞄準齊射時染上威脅色，永凍與狂暴的裝飾冰針保持冰藍。
  rageHot: 0,
  /** 不是散射時（插地、放平、升起）的熱度上限：只有真的會射過來的那一排才整排轉紅。 */
  poseHot: 0,
  /** 神軀 → 核心的冷光脈。 */
  veinAlpha: 0.3,
  /** 呼吸的週期（秒）；吐氣時牆頂流下寒霧（攻擊中改播較淡的 boss.frost.breathThin）。 */
  breathPeriod: 6,
  /** 落冰從多高掉下來（m）。 */
  fallFrom: 26,
};

/** 靜止 = 低頭、雙手交疊。 */
const ASLEEP: TitanPose = { headPitch: 7, chestY: -1.5, chestPitch: 2 };
const STIR: TitanPose = { headPitch: -9, chestY: 1 };
const WAKE: TitanPose = { headPitch: -22, headYaw: -4, headRoll: -4, chestY: 2.5, chestPitch: -4, handRX: -3, handRY: 1.5 };
const RAGE: TitanPose = { chestZ: 3, headPitch: 6, handLX: 6, handRX: -6, dialTilt: 8 };
const DEAD: TitanPose = { headPitch: 13, chestY: -4, chestPitch: 6 };
const BREATH: TitanPose = { chestY: 0.7, headPitch: 1.2, chestPitch: 0.7 };
/** 沉眠者的動作很小：抬手、點頭、吐氣。 */
const RAISE: Partial<Record<BossAttackKind, TitanPose>> = {
  ringWave: { handLY: 6, handRY: 7, handLPitch: -16, handRPitch: -16, chestY: 2, headPitch: -4 },
  arcZones: { headPitch: -7, chestPitch: -5, chestY: 3, handLX: 5, handRX: -5 },
  icefall: { headPitch: -12, headRoll: 5, dialTilt: -7 },
  volley: { headPitch: -5, headYaw: 5, dialTilt: 9 },
  summon: { handRX: -9, handRY: 7, handRRoll: -20, headYaw: -11 },
};
const STRIKE: Partial<Record<BossAttackKind, TitanPose>> = {
  ringWave: { handLY: -0.4, handRY: -0.6, chestY: -2.5, headPitch: 6, chestPitch: 3 },
  arcZones: { headPitch: 8, chestPitch: 5, chestZ: 3, handLX: 3, handRX: -3 },
  icefall: { headPitch: 5, headRoll: -3 },
  volley: { headPitch: 5, dialTilt: -4 },
  summon: { handRX: -7, handRY: 0.5, headYaw: -8 },
};

export class FrostBody extends StageBody {
  protected readonly shedId = 'boss.frost.shed';
  /** 天上掉下來的冰晶。 */
  readonly icicles: THREE.InstancedMesh;
  readonly poses: readonly [NeedlePose, NeedlePose] = [needlePose(), needlePose()];
  private readonly goal = needlePose();
  private readonly landed = new Set<Icicle>();
  private lids = 0;
  private rowGrow = 1;
  private ringsOut = 0;
  private breathAt = 0;
  private snowAt = 0;
  private snap = true;
  private readonly hand = new THREE.Vector3();

  constructor(sys: BossSystem, glow: GlowScaleSource, o: BossVisualsOptions = {}) {
    super(sys, glow, o, {
      name: 'frost', core: FROST_CORE, plates: FROST_PLATES, bones: FROST_BONES, titan: FROST_TITAN,
      light: new LightConstruct([], { needles: FROST_NEEDLES, waves: true }), fill: 'cryo', floorStyle: FLOOR_STYLE.ice,
      dead: DEAD, breath: BREATH, raise: RAISE, strike: STRIKE,
    });
    const geo = wardenBufferGeometry(buildWarden(FROST_ICICLE, 1));
    const rows = new Float32Array(ICICLE_CAP * 2);
    for (let i = 0; i < ICICLE_CAP; i++) rows[i * 2 + 1] = 1;
    geo.setAttribute('aRow', new THREE.InstancedBufferAttribute(rows, 2));
    this.icicles = new THREE.InstancedMesh(geo, this.share.lit, ICICLE_CAP);
    this.icicles.name = 'boss:icicles';
    this.icicles.count = 0;
    this.icicles.visible = false;
    this.icicles.frustumCulled = false;
    this.icicles.castShadow = true;
    this.icicles.customDepthMaterial = this.share.depth as THREE.MeshDepthMaterial;
    this.icicles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.icicles);
  }

  override syncArena(): void {
    super.syncArena();
    this.snap = true;
  }

  protected override reset(): void {
    super.reset();
    this.lids = 0;
    this.rowGrow = 1;
    this.snap = true;
    this.landed.clear();
  }

  protected override get breathRate(): number {
    return (Math.PI * 2) / FROST_STAGE.breathPeriod;
  }

  /** 前兩個階段閉著眼。 */
  protected override eyeLevel(): number {
    return this.lids * super.eyeLevel();
  }

  override onAttack(kind: BossAttackKind, stage: AttackStage): void {
    if (kind === 'ringWave' && stage === 'warn') this.ringsOut = 0;
    if (kind === 'summon') for (const p of this.sys.summon?.points ?? []) this.burst('boss.frost.summon', p, 1, this.sys.summon!.attack.warn);
  }

  protected cues(t: number): void {
    const r = this.rig;
    const floor = this.p;
    const g = this.sys.arenaGeometry;
    floor.x = r.pos.x;
    floor.y = g.floorY;
    floor.z = r.pos.z;
    if (r.state === 'intro') {
      // 霜從入口（神軀座標的 +z）往中央爬。
      for (let i = 0; i < 5; i++) if (this.cue(i, t, 0.1 + i * 0.24)) this.burst('boss.frost.creep', this.titan.point('root', [(i % 2 ? 1 : -1) * 1.6, 0.02, 21 - i * 5], this.v));
      if (this.cue(5, t, 2.9)) {
        this.burst('boss.frost.land', floor);
        this.o.shake?.(floor, 0.45, 70);
      }
    } else if (r.state === 'transition') {
      if (this.cue(6, t, 0.5)) {
        this.burst('boss.frost.shatter', r.pos);
        this.o.shake?.(r.pos, 0.4, 60);
      }
      if (r.phase === 1 && this.cue(7, t, 1.2)) {
        // 神軀睜眼：牆頂的冰裂開、落下來。
        this.o.shake?.(null, 0.55, 0);
        for (const s of [-1, 1]) this.burst('boss.frost.rubble', this.titan.point('root', [s * 13, 17, -29.6], this.v));
      }
    } else if (r.state === 'dying') {
      if (this.cue(8, t, 2.1)) {
        this.burst('boss.frost.fall', r.pos);
        this.o.shake?.(r.pos, 0.7, 80);
      }
    }
    this.weather(floor);
  }

  /** 神軀的吐氣與死後的雪。 */
  private weather(floor: Readonly<Vec3Like>): void {
    const r = this.rig;
    if (this.warming || !this.titanReady || this.settings.quality === 'low') return;
    const period = FROST_STAGE.breathPeriod;
    if (r.state !== 'dead' && r.state !== 'dying') {
      const n = Math.floor(this.clock / period + 0.25);
      if (n !== this.breathAt) {
        this.breathAt = n;
        this.burst(r.attack ? 'boss.frost.breathThin' : 'boss.frost.breath', this.titan.point('root', [0, 17.6, -30], this.v));
      }
    } else if (r.state === 'dead' || r.stateTime > 2.2) {
      const n = Math.floor(this.clock / 5);
      if (n !== this.snowAt) {
        this.snowAt = n;
        this.burst('boss.frost.snow', floor);
      }
    }
  }

  protected towerFrame(set: BossVisualSettings, dyingT: number): void {
    const r = this.rig;
    const tw = this.tower;
    const b = this.sys.boss;
    const t = r.stateTime;
    const intro = r.state === 'intro';
    tw.fade(intro && !this.warming ? smooth(0.9, 2.2, t) : dyingT > 0 ? 1 - smooth(2, 2.35, dyingT) : 1);
    this.placeCore(dyingT, 1, set.reduceMotion ? 0 : Math.sin(this.clock * 17) * 0.012 * smooth(1.3, 2, dyingT));
    const open = intro ? 1 - smooth(2.4, 3.2, t) : r.open;
    this.petalFrame(open);
    this.emitterFrame();
    this.coreFrame(open);
    // 眼皮：第三階段睜開；死亡時慢慢閉上。
    this.lids = dyingT > 0 ? Math.min(this.lids, 1 - smooth(0.3, 1.2, dyingT)) : r.phase >= 2 ? 1 : r.state === 'transition' && r.phase === 1 ? smooth(1.2, 1.7, t) : 0;
    const lid = this.warming ? 1 : this.lids;
    tw.bone(FROST_BONES.lids, this.q.identity(), 0, FROST_LID_LIFT * lid, 0);
    const warn = r.attackStage === 'warn' ? r.attackProgress : 0;
    const wake = intro ? smooth(2.2, 3.2, t) : 1;
    const glow = dyingT > 0 ? Math.max(0, 1 - smooth(0.2, 1.2, dyingT)) : 0.85 + (r.enraged ? 0.4 : 0) + (b.weakExposed && b.state === 'fight' ? 0.15 : 0);
    this.stateFrame(glow * wake, clamp01(lid * (0.65 + 0.35 * warn)));
  }

  /** 冰晶冠與冰針環。 */
  protected constructFrame(visible: boolean, dt: number, set: BossVisualSettings): void {
    const r = this.rig;
    const F = FROST_STAGE;
    const t = r.stateTime;
    const sys = this.sys;
    const warn = r.attack !== null && r.attackStage === 'warn';
    const p = r.attackProgress;
    const k0 = this.snap || this.warming || !this.wasPlaying;
    const rage = this.rage * F.rageHot;
    const aim = this.v2.set(sys.aim.x - r.pos.x, sys.aim.y - r.pos.y, sys.aim.z - r.pos.z).normalize();

    // ── 冠 ──
    const g = this.goal;
    Object.assign(g, { alpha: F.crownAlpha, angle: r.spin, hot: rage, aim: 0, grow: 1, scatter: 0, fall: 0, lit: CROWN_LEFT[Math.min(2, r.phase)]!, spread: 1, tilt: 1, stretch: 1 - r.phase * 0.1, lift: 0 });
    // 晶核打開：往外倒、變短，讓開視線（準星附近另有 CORE_GUARD）。
    const open = smooth(0, 0.7, r.open);
    g.tilt += open * 2.6;
    g.spread += open * 0.35;
    g.stretch *= 1 - open * 0.3;
    if (r.attack && r.state === 'fight') {
      // 預警時整頂冠跟著收緊。
      if (warn) g.hot = Math.max(g.hot, F.poseHot * p);
      if (r.attack === 'icefall') g.stretch *= warn ? 1 + 0.25 * p : 1.1;
      if (r.attack === 'arcZones') g.tilt += warn ? 0.9 * p : 0.9;
    }
    if (r.state === 'intro') g.grow = smooth(1.6, 2.8, t);
    else if (r.state === 'transition') this.shatter(g, t);
    else if (r.state === 'dying') {
      g.lit = Math.ceil(CROWN_LEFT[Math.min(2, r.phase)]! * (1 - smooth(0, 1.3, t)));
      g.hot = 0;
    }
    this.put(CROWN, visible, dt, k0);

    // ── 冰針環 ──
    const pr = sys.projectile;
    const volley = pr !== null && pr.attack.kind === 'volley';
    if (volley && pr.firing) this.rowGrow = Math.max(0, 1 - pr.fired / Math.max(1, pr.total));
    else this.rowGrow = Math.min(1, this.rowGrow + dt / 1.1);
    Object.assign(g, { alpha: F.rowAlpha, angle: r.spin, hot: rage, aim: 0, grow: 1, scatter: 0, fall: 0, lit: Math.ceil(this.parts.light.extra.needles![ROW]!.count * this.rowGrow - 1e-3), spread: 1, tilt: 0, stretch: 1, lift: 0 });
    if (r.attack && r.state === 'fight') {
      const k = warn ? smooth(0, 0.7, p) : 1;
      if (r.attack === 'ringWave') {
        // 往下插進地面：一圈冰針落在霜環起始的半徑上。
        const f = sys.rings;
        g.spread = 1 + (f.innerRadius / FROST_NEEDLES[ROW]!.radius - 1) * k;
        g.lift = -(r.pos.y - f.origin.y - 1.3) * k;
        g.hot = Math.max(g.hot, F.poseHot * k);
        g.alpha = F.attackAlpha * (warn ? 1 : 0.6);
      } else if (r.attack === 'arcZones') {
        g.tilt = 7 * k;
        g.spread = 1 + 0.35 * k;
        g.lift = -1.4 * k;
        g.hot = Math.max(g.hot, F.poseHot * k);
        g.alpha = F.attackAlpha * 0.8;
      } else if (r.attack === 'icefall') {
        g.lift = 3.2 * k;
        g.spread = 1 - 0.3 * k;
        g.stretch = 1 + 0.4 * k;
        g.hot = Math.max(g.hot, F.poseHot * k);
        g.alpha = F.attackAlpha * 0.8;
      }
    }
    if (volley && r.state === 'fight') {
      const k = pr.firing ? 1 : clamp01(pr.time / Math.max(0.05, pr.attack.warn));
      // 整排同時轉向玩家。
      g.dir.copy(aim);
      g.aim = smooth(0, 0.6, k);
      g.hot = Math.max(g.hot, smooth(0.1, 0.8, k));
      g.alpha = F.attackAlpha;
      g.spread = 1 - 0.18 * g.aim;
    } else g.dir.copy(this.poses[ROW].dir);
    if (r.open > 0.02 && !volley) g.lift -= 1.6 * open;
    if (r.state === 'intro') g.grow = smooth(2.3, 3.2, t);
    else if (r.state === 'transition') this.shatter(g, t);
    else if (r.state === 'dying') {
      g.fall = 9 * smooth(0.2, 1.2, t) ** 2;
      g.alpha *= 1 - smooth(0.7, 1.2, t);
    }
    if (set.reduceMotion) g.scatter *= 0.4;
    this.put(ROW, visible, dt, k0);
    this.snap = false;
  }

  /** 轉階段：碎開、停在半空半秒、落下，再從根部長回來。 */
  private shatter(g: NeedlePose, t: number): void {
    if (t < 0.5) return;
    if (t < 1.95) {
      g.scatter = 2.6 * (1 - Math.exp(-(t - 0.5) * 9));
      const f = Math.max(0, t - 1.2);
      g.fall = 14 * f * f + 0.3 * f;
      g.lit = 99;
      g.alpha *= 1 - smooth(1.6, 1.95, t);
      g.hot = 0;
    } else {
      g.grow = smooth(2, 3.2, t);
      // 重新長出來的是下一階段的樣子。
      if (g.lit === CROWN_LEFT[Math.min(2, this.rig.phase)]) g.lit = CROWN_LEFT[Math.min(2, this.rig.phase + 1)]!;
    }
  }

  /** 朝目標靠近（姿勢）；碎開、生長、根數照時間表，不平滑。 */
  private put(i: 0 | 1, visible: boolean, dt: number, snap: boolean): void {
    const now = this.poses[i];
    const g = this.goal;
    const k = snap ? 1 : 1 - Math.exp(-dt * 11);
    const near = (a: number, b: number): number => a + (b - a) * k;
    now.alpha = near(now.alpha, g.alpha);
    now.hot = near(now.hot, g.hot);
    now.aim = near(now.aim, g.aim);
    now.spread = near(now.spread, g.spread);
    now.tilt = near(now.tilt, g.tilt);
    now.stretch = near(now.stretch, g.stretch);
    now.lift = near(now.lift, g.lift);
    now.dir.lerp(g.dir, snap ? 1 : 1 - Math.exp(-dt * 16));
    if (now.dir.lengthSq() < 1e-4) now.dir.copy(Y_AXIS);
    now.dir.normalize();
    now.angle = g.angle;
    now.grow = this.warming ? 1 : g.grow;
    now.scatter = g.scatter;
    now.fall = g.fall;
    now.lit = this.warming ? 99 : g.lit;
    const a = now.alpha;
    // 碎片淡出、死亡淡出不能被平滑拖慢。
    if (!visible) now.alpha = 0;
    else if (this.rig.state === 'transition' || this.rig.state === 'dying') now.alpha = Math.min(a, g.alpha);
    this.light.needle(i, this.rig.pos, now);
    now.alpha = a;
  }

  /** 落冰：影子與紅齒圓就是判定的位置與半徑；冰晶照剩下的時間往下掉。 */
  protected projectileFrame(): void {
    const f = this.sys.icefall;
    const a = f.attack;
    let n = 0;
    if (a && f.stage !== 'idle') {
      // 最先落地的一根亮、框較粗，其餘較暗：重疊的圈一看就知道先躲哪一個。
      let first = Infinity;
      for (const d of f.drops) if (!d.landed) first = Math.min(first, d.left);
      for (const d of f.drops) {
        const k = clamp01(1 - d.left / Math.max(0.05, a.fallTime));
        if (d.landed) {
          if (!this.landed.has(d)) {
            this.landed.add(d);
            this.burst('boss.frost.icicle', d.pos, a.radius);
          }
          continue;
        }
        this.light.spot(d.pos.x, d.pos.y + 0.05, d.pos.z, a.radius, k, smooth(0.05, 0.22, k), smooth(0, 0.12, k), d.left > first + 0.02);
        if (n >= ICICLE_CAP) continue;
        // 離落點的高度：越接近落地越快。
        const y = FROST_STAGE.fallFrom * (1 - k * k);
        this.q.setFromAxisAngle(Y_AXIS, d.pos.x * 7.3 + k * 1.5);
        this.icicles.setMatrixAt(n++, this.m.compose(this.v.set(d.pos.x, d.pos.y + 1.45 + y, d.pos.z), this.q, this.s.setScalar(smooth(0, 0.15, k))));
      }
    } else if (this.landed.size > 0) this.landed.clear();
    if (this.warming) {
      this.light.spot(this.rig.pos.x, this.rig.pos.y - 3, this.rig.pos.z, 2.4, 0.5, 0.5, 0.5);
      this.icicles.setMatrixAt(n++, this.m.makeTranslation(this.rig.pos.x + 5, this.rig.pos.y, this.rig.pos.z));
    }
    this.icicles.count = n;
    this.icicles.visible = n > 0;
    if (n > 0) this.icicles.instanceMatrix.needsUpdate = true;
    // 每放出一道霜環：起始半徑噴一圈碎冰。
    let out = 0;
    for (const w of this.sys.rings.rings) if (w.radius >= 0) out++;
    if (out > this.ringsOut) this.burst('boss.frost.ring', this.sys.rings.origin);
    this.ringsOut = out;
  }

  // ── 神軀 ───────────────────────────────────────────────

  protected stagePose(T: TitanFigure, t: number): void {
    const r = this.rig;
    if (r.state === 'idle') T.setGoal(ASLEEP);
    if (r.state === 'intro') T.setGoal(ASLEEP, 1 - smooth(1.4, 3, t));
    if (r.phase === 0 && r.state === 'transition') T.addGoal(STIR, smooth(0.5, 1.5, t));
    if (r.phase === 1) T.addGoal(STIR, r.state === 'transition' ? 1 - smooth(0.9, 1.9, t) : 1);
    if (r.phase === 1 && r.state === 'transition') T.addGoal(WAKE, smooth(0.9, 1.9, t));
    if (r.phase === 2) T.addGoal(WAKE, 1);
    if (r.enraged && r.state === 'fight') T.addGoal(RAGE, 1);
  }

  /** 召喚：離生成點最近的石棺柱。 */
  protected summonFrom(at: Readonly<Vec3Like>, out: THREE.Vector3): boolean {
    const g = this.sys.arenaGeometry;
    out.set(g.center[0] + Math.sign(at.x - g.center[0] || 1) * 11, g.floorY + 9.6, g.center[1] + Math.sign(at.z - g.center[1] || 1) * 11);
    return true;
  }

  /** 冷光脈：從神軀的手與背後的冠流向核心。平常很淡，一下一下地跳。 */
  protected links(t: number): void {
    const r = this.rig;
    const L = this.light;
    const T = this.titan;
    const k = this.warming ? 1 : r.state === 'intro' ? smooth(2.4, 3.2, t) : r.state === 'dying' ? 1 - smooth(0.3, 0.9, t) : 1;
    if (k <= 0) return;
    const a = FROST_STAGE.veinAlpha * k;
    L.beam(BEAM_STYLE.vein, T.point('handR', [-2, 20, -32], this.hand), r.pos, 0.3, a, 0.5, 0);
    for (const s of [-1, 1]) L.beam(BEAM_STYLE.vein, T.point('root', [s * 25, s < 0 ? 40 : 34, -56], this.hand), r.pos, 0.3, a * 0.8, 0.4, s * 2);
  }

  protected override disposeOwn(): void {
    this.icicles.geometry.dispose();
    this.icicles.dispose();
  }
}
