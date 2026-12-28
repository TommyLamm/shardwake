// 萌芽主機的外觀（M7-16）：半埋著臉的花苞（sproutModel.ts）、往外伸的枝與葉脈、育者的雙手與頭（titanGrove.ts）。
//
// 時間表（秒；玩法時間由 sproutMind.ts 決定，這裡只跟著 Boss.stateTime）：
//   登場 4.0    0 地面正中央長出第一片嫩葉；0.5 整座競技場同時長滿；0.6–3.0 花苞從中央的地面升起（只有畫面，受擊體仍從上方降下）；育者的手合攏、抬頭
//   轉階段 3.5  0.2 最外層的四片花瓣捲起、變褐；0.5 起每 0.28 s 掉一片，飄落到地面；枝葉垂下再立起來。底下是更深的一層
//   死亡 3.5    0.2 起剩下的花瓣依序枯落、枝葉收起；0.5 整座競技場開滿白花；0.7 起種子隨風飄走；育者的手慢慢鬆開，1.6 起化為石頭
// 四種攻擊：
//   根列   LightConstruct.roots = RootLaneField 的列寬、軸、奇偶與節拍：地縫由中線往兩側裂，裂到邊就是竄出；根刺的尖端後半段先露出來
//   花區   LightConstruct.blooms = BloomField 的位置與生長：花瓣長到外緣（判定半徑）就是綻放，圈外的象牙白虛線是空隙
//   花粉   共用的扇形方向線；彈體是黑芯紅緣的圓球（registerDart 的 pollen）
//   召喚   共用的直立門；門裡掛著一顆果實，由育者的指尖牽一條藤，熟了就裂開
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BossAttackKind } from '@/boss/BossDef';
import type { BossSystem } from '@/boss/BossSystem';
import type { BossVisualSettings, BossVisualsOptions, GlowScaleSource } from '@/boss/visuals/BossBody';
import { BEAM_STYLE, FLOOR_STYLE, LightConstruct } from '@/boss/visuals/LightConstruct';
import { StageBody, clamp01, smooth } from '@/boss/visuals/StageBody';
import { FLAT } from '@/boss/visuals/coreParts';
import { ROOT_COUNT, SproutVisuals, sproutGrowth } from '@/boss/visuals/sprout/SproutVisuals';
import { BRACT_COLORS, SPROUT_BONES, SPROUT_CORE } from '@/boss/visuals/sprout/sproutModel';
import { GROVE_TIPS, GROVE_TITAN } from '@/boss/visuals/sprout/titanGrove';
import type { TitanFigure } from '@/boss/visuals/titan/TitanFigure';
import { threatEnvelope } from '@/fx/language/VisualLanguage';
import { flicker } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';

/** 可調的演出數值。 */
export const SPROUT_STAGE = {
  /** 根列與花區的亮度上限（時間語法的亮度再高也不超過）。 */
  floorBright: 1.2,
  /** 平常的枝葉亮度；出招時加多少。 */
  branch: 0.34,
  branchWarn: 0.3,
  /** 轉階段與死亡時枝葉明暗的幅度。 */
  falter: 0.14,
  /** 花瓣枯落：捲起變褐的秒數、第一片掉的時間、每片隔多久、落下的加速度（m/s²）。 */
  wither: 0.45,
  dropFrom: 0.3,
  dropStep: 0.28,
  dropFall: 3.4,
  /** 死亡時隨風飄走的種子數。 */
  seeds: 44,
  /** 育者 → 核心的脈。 */
  veinAlpha: 0.1,
};

const STEM = 0x68865b;
const WILTED = 0x5a4630;
const RIND = 0x7d8f4a;
const SEED = 0xf4ecd6;
const COUNT = 12;
const TAU = Math.PI * 2;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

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
  readonly flora: SproutVisuals;
  private readonly branches = new THREE.InstancedMesh(frond(), new THREE.MeshBasicMaterial({ name: 'boss:veins', color: 0xb7dda1 }), COUNT);
  private readonly direction = new THREE.Euler();
  /** 已經脫落的層數；正在飄落的是哪一層（−1 = 沒有）、從 clock 的什麼時候開始、一次幾層。 */
  private bare = 0;
  private fallLayer = -1;
  private fallLayers = 1;
  private fallAt = 0;
  private readonly dq = new THREE.Quaternion();
  private readonly de = new THREE.Euler();

  constructor(sys: BossSystem, glow: GlowScaleSource, o: BossVisualsOptions = {}) {
    super(sys, glow, o, {
      name: 'sprout', core: SPROUT_CORE, plates: 12, bones: SPROUT_BONES, titan: GROVE_TITAN,
      light: new LightConstruct([], { grove: true }), fill: 'corrosive', floorStyle: FLOOR_STYLE.arc,
      // 手慢慢鬆開：手指離開牆頂、掌心翻開，頭垂進樹冠。
      dead: { headPitch: 19, chestY: -2, handLX: 7, handLY: -7, handLRoll: -20, handRX: -7, handRY: -7, handRRoll: 20 },
      breath: { chestY: 0.4, handLY: 0.65, handRY: 0.45 },
      raise: { rootLanes: { handLY: 4, handRY: 4 }, bloomField: { headPitch: 8, handLRoll: 12, handRRoll: -12 }, volley: { headPitch: 6, handLY: 2, handRY: 2 }, summon: { handRY: 6 } },
      strike: { rootLanes: { handLY: -1, handRY: -1 }, bloomField: { handLY: 3, handRY: 3 } },
    });
    const vines = sproutGrowth();
    this.growth = new THREE.Mesh(mergeGeometries(vines), this.wood);
    for (const g of vines) g.dispose();
    this.growth.name = 'boss:growth';
    this.flora = new SproutVisuals(sys, this.wood, ROOT_COUNT[this.settings.quality]);
    this.branches.name = 'boss:branches';
    this.branches.frustumCulled = false;
    this.branches.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.growth, this.flora.root, this.branches);
  }

  override litMaterials(): THREE.MeshStandardMaterial[] {
    return [this.wood, this.flora.huskMat];
  }

  protected override reset(): void {
    super.reset();
    this.bare = 0;
    this.fallLayer = -1;
  }

  /** 花瓣跟著階段枯落（shedding），受傷只多亮神軀的裂縫。 */
  override onWound(): void {}

  override onAttack(kind: BossAttackKind): void {
    if (kind === 'summon') for (const p of this.sys.summon?.points ?? []) this.burst('boss.sprout.pod', p, 1, this.sys.summon!.attack.warn);
  }

  protected cues(t: number): void {
    const r = this.rig;
    if (r.state === 'intro' && !this.warming) {
      const g = this.sys.arenaGeometry;
      if (this.cue(0, t, 0.6)) {
        this.p.x = g.center[0];
        this.p.y = g.floorY;
        this.p.z = g.center[1];
        this.burst('boss.sprout.rise', this.p);
        this.o.shake?.(this.p, 0.35, 70);
      }
      // 花苞從地面升起：只改外觀的位置（rig 每畫面重讀），3 秒時和受擊體會合。
      r.pos.y += (g.floorY - 3 - r.pos.y) * (1 - smooth(0.6, 3, t));
    }
    if (r.state === 'dying' && this.cue(1, t, 0.7)) this.burst('boss.sprout.seeds', r.pos);
    this.shedding(t);
  }

  /** 該剩幾層：每進一個階段少一層，最後一層在血量低於 25% 時落下；死亡時全部落下。 */
  private shedding(t: number): void {
    const r = this.rig;
    if (!r.inPlay || r.state === 'intro') return;
    const turned = r.phase + (r.state === 'transition' && t >= 0.2 ? 1 : 0);
    const want = r.state === 'dying' ? (t >= 0.2 ? 3 : this.bare) : Math.min(3, turned + (r.phase >= 2 && r.wounds >= 3 ? 1 : 0));
    if (want <= this.bare) return;
    // 戰鬥中途才建立外觀（換畫質）時直接從目前的層數開始，不補演。
    if (this.wasPlaying) {
      this.fallLayer = this.bare;
      this.fallLayers = want - this.bare;
      this.fallAt = this.clock;
      this.burst(this.shedId, r.pos);
    }
    this.bare = want;
  }

  protected towerFrame(set: BossVisualSettings, dyingT: number): void {
    const S = SPROUT_STAGE;
    const r = this.rig;
    const t = r.stateTime;
    const rise = r.state === 'intro' && !this.warming ? smooth(0.6, 2.4, t) : 1;
    const life = 1 - smooth(1.7, 2.6, dyingT);
    this.tower.fade(life * (rise > 0 ? 1 : 0));
    this.placeCore(dyingT, 0.35 + 0.65 * rise, 0);
    const open = r.state === 'intro' ? 0 : r.open;
    this.petalFrame(open);
    this.emitterFrame();
    this.coreFrame(open);
    this.shed = 2 ** (this.bare * 4) - 1;
    this.stateFrame(life * (0.85 + this.rage * 0.35), r.attackStage === 'warn' ? r.attackProgress : 0.12);
    // 花謝：整朵由外往內變褐。
    if (dyingT > 0) this.tower.rows.tint(this.tower.row, 0.1, 0.06, 0.035, 0.7 * smooth(0.2, 1.5, dyingT));
    this.growth.position.copy(r.pos);
    this.growth.rotation.y = r.spin;
    this.growth.scale.setScalar(Math.max(0.001, rise * life));
    const warn = r.attack ? (r.attackStage === 'warn' ? r.attackProgress : 1) : 0;
    // 轉階段與死亡時枝葉忽明忽暗（減少閃光時不閃）；平常只有很慢的呼吸。
    const falter = r.state === 'transition' || r.state === 'dying';
    const pulse = set.reduceFlash ? 0 : falter ? S.falter * (flicker(1 + Math.sin(this.clock * 14)) - 1) : 0.06 * Math.sin(this.clock * 1.7);
    this.branches.material.color.setHex(0xc2eba7).multiplyScalar(this.glow.glowScale * (S.branch + pulse + S.branchWarn * warn));
  }

  protected constructFrame(visible: boolean, _dt: number, set: BossVisualSettings): void {
    const r = this.rig;
    this.flora.begin();
    this.growth.visible = this.branches.visible = visible;
    if (visible) this.branchFrame(set);
    if (visible || this.warming) {
      this.fallFrame(set);
      this.podFrame();
      if (r.state === 'dying') this.seedFrame(r.stateTime, set);
    }
    this.flora.end(this.glow.glowScale, this.warming);
  }

  /** 往外伸的枝：平常慢慢搖；出招時張開；轉階段時垂下、再立起來；死亡時收掉。 */
  private branchFrame(set: BossVisualSettings): void {
    const r = this.rig;
    const t = r.stateTime;
    const dying = r.state === 'dying' ? smooth(0.2, 2, t) : 0;
    const droop = r.state === 'transition' ? smooth(0.1, 0.9, t) * (1 - smooth(2, 3.2, t)) : 0;
    const warn = r.attackStage === 'warn' ? r.attackProgress : 0;
    for (let i = 0; i < COUNT; i++) {
      const a = (i * TAU) / COUNT + r.spin;
      const rise = r.state === 'intro' ? smooth(1.2 + i * 0.05, 3.2, t) : 1;
      const sway = set.reduceMotion ? 0 : 0.12 * Math.sin(this.clock * (1.6 + warn * 4) + i);
      const tilt = (i % 2 ? 0.65 : 0.2) + sway + warn * 0.3 - droop * 1.3 - dying * 1.6;
      this.q.setFromEuler(this.direction.set(0, -a, tilt, 'YXZ'));
      this.s.setScalar(Math.max(0.001, rise * (1 - dying) * (0.7 + r.phase * 0.12)));
      this.v.copy(r.pos).add(this.v2.set(Math.cos(a) * 1.8, -0.5, Math.sin(a) * 1.8));
      this.branches.setMatrixAt(i, this.m.compose(this.v, this.q, this.s));
    }
    this.branches.instanceMatrix.needsUpdate = true;
  }

  /** 枯落的花瓣：先在原位捲起、變褐，再一片一片飄到地上。 */
  private fallFrame(set: BossVisualSettings): void {
    if (this.fallLayer < 0) return;
    const S = SPROUT_STAGE;
    const r = this.rig;
    const floor = this.sys.arenaGeometry.floorY + 0.08;
    const age = this.clock - this.fallAt;
    let live = false;
    for (let n = 0; n < this.fallLayers; n++) for (let i = 0; i < 4; i++) {
      const at = S.dropFrom + n * 0.35 + i * S.dropStep;
      const t = age - at;
      if (t > 3) continue;
      live = true;
      const color = BRACT_COLORS[this.fallLayer + n]!;
      const curl = smooth(0, S.wither, age - n * 0.35);
      // 三片：一整片花瓣和兩片碎的。
      for (let j = 0; j < 3; j++) {
        if (j > 0 && t <= 0) continue;
        const a = (i * Math.PI) / 2 + Math.PI / 4 - r.spin + (j - (j > 0 ? 1.5 : 0)) * 0.5;
        const size = (j === 0 ? 1 : 0.42) * (1 - smooth(2.3, 3, t));
        const f = Math.max(0, t);
        const out = FLAT + 0.05 + f * (0.9 + j * 0.5);
        const sway = set.reduceMotion ? 0 : Math.sin(f * 3.1 + i * 2 + j) * 0.5 * Math.min(1, f);
        this.v.set(r.pos.x + Math.cos(a) * out - Math.sin(a) * sway, 0, r.pos.z + Math.sin(a) * out + Math.cos(a) * sway);
        const y = r.pos.y - 0.5 + j * 0.5 - 0.5 * S.dropFall * f * f / (1 + f * 0.6);
        const down = clamp01(1 - (y - floor) / 0.6);
        this.v.y = Math.max(floor, y);
        // 朝外、往外翻；落地時攤平。
        this.dq.setFromAxisAngle(Y_AXIS, Math.PI / 2 - a);
        const tip = curl * 0.5 + f * (1.4 + j) * (1 - down) + down * 1.5;
        this.dq.multiply(this.q2.setFromEuler(this.de.set(tip, 0, sway * 0.8)));
        this.flora.husk(this.v, this.dq, 1.75 * size, 1.95 * size, (0.12 + 0.35 * curl) * size, color, WILTED, 0.85 * smooth(0, 1.2, age - n * 0.35 - i * 0.12));
      }
    }
    if (!live) this.fallLayer = -1;
  }

  /** 召喚：門裡掛著的果實，六片果瓣；先長大，後半段從底下裂開。 */
  private podFrame(): void {
    const s = this.sys.summon;
    if (!s) return;
    const k = clamp01(s.time / Math.max(0.05, s.attack.warn));
    const grow = smooth(0, 0.35, k);
    const open = smooth(0.42, 1, k);
    for (const at of s.points) {
      this.v.set(at.x, at.y + 1.45, at.z);
      for (let i = 0; i < 6; i++) {
        this.dq.setFromAxisAngle(Y_AXIS, (i * TAU) / 6 + k * 0.5);
        // 基部在上、往下長；張開時往外掀。
        this.dq.multiply(this.q2.setFromEuler(this.de.set(Math.PI - 1.25 * open, 0, 0)));
        this.flora.husk(this.v, this.dq, 0.84 * grow, 2.5 * grow, -0.72 * grow, RIND, WILTED, open * 0.5);
      }
    }
  }

  /** 死亡：種子由花心散出，隨著同一陣風飄過牆頂。 */
  private seedFrame(t: number, set: BossVisualSettings): void {
    const r = this.rig;
    const calm = set.reduceMotion ? 0.35 : 1;
    for (let i = 0; i < SPROUT_STAGE.seeds; i++) {
      const h = (i * 0.618034) % 1;
      const f = t - 0.6 - h * 0.9;
      if (f <= 0) continue;
      const a = i * 2.39996;
      const e = 1 - Math.exp(-f * 1.6);
      const spread = 1.2 + 6 * h;
      this.v.set(r.pos.x + Math.cos(a) * spread * e + f * f * 1.1 * calm, r.pos.y + 0.8 + (2.5 * h - 0.6) * e + f * (0.5 + h) * calm + Math.sin(f * 2.4 + i) * 0.25 * calm, r.pos.z + Math.sin(a) * spread * e + f * f * 0.5 * calm);
      this.dq.setFromEuler(this.de.set(0.5 + Math.sin(f * 2 + i) * 0.5, a + f, 0.4));
      const size = Math.min(1, f * 3) * (1 - smooth(3, 3.5, t));
      this.flora.husk(this.v, this.dq, 0.26 * size, 0.42 * size, 0.1 * size, SEED);
    }
  }

  // ── 判定 ───────────────────────────────────────────────

  protected projectileFrame(_alpha: number, set: BossVisualSettings): void {
    const L = this.light;
    const { roots, bloom } = this.sys.sprout;
    const E = this.time;
    L.forge!.visible = L.flowers!.visible = false;
    const a = roots.attack;
    if (a && roots.busy) {
      // 兩組列各自的時間語法：正在地面上的那一組、正在預警的那一組。
      const warn = roots.beat === 0 ? a.warn : roots.interval;
      threatEnvelope(roots.warnProgress * warn, warn, 0, set.reduceFlash, E);
      const next = Math.min(SPROUT_STAGE.floorBright, E.brightness);
      threatEnvelope(warn + Math.max(0, roots.upTime), warn, a.linger, set.reduceFlash, E);
      const up = Math.min(SPROUT_STAGE.floorBright, E.brightness);
      L.roots(roots, roots.upParity === 0 ? up : next, roots.upParity === 1 ? up : next);
    }
    const b = bloom.attack;
    if (b && bloom.busy) {
      let left = b.grow;
      for (const f of bloom.blooms) if (!f.burst) left = Math.min(left, f.left);
      threatEnvelope(b.grow - left, b.grow, 0, set.reduceFlash, E);
      L.blooms(bloom, 0.35, Math.min(SPROUT_STAGE.floorBright, E.brightness));
    }
    if (this.warming) L.forge!.visible = L.flowers!.visible = true;
  }

  // ── 神軀 ───────────────────────────────────────────────

  protected stagePose(titan: TitanFigure, t: number): void {
    const r = this.rig;
    // 沉睡與登場前：手沉在牆外、頭低著；登場時抬起來捧住場地。
    const asleep = r.state === 'idle' ? 1 : r.state === 'intro' ? 1 - smooth(0.5, 2.8, t) : 0;
    if (asleep > 0) titan.addGoal({ headPitch: 12, handLY: -4, handRY: -4 }, asleep);
    // 轉階段：雙手往內合攏一下，像怕它散掉。
    if (r.state === 'transition') titan.addGoal({ handLX: -1.5, handRX: 1.5, handLY: 2, handRY: 2, headPitch: 7 }, smooth(0.2, 1, t) * (1 - smooth(2.2, 3.3, t)));
  }

  /** 育者的指尖往核心送的脈（平常很淡；登場與轉階段較亮）。 */
  protected links(t: number): void {
    const r = this.rig;
    const show = r.state === 'intro' ? smooth(0.6, 1.4, t) : r.state === 'transition' ? 1.8 : r.state === 'dying' ? 1 - smooth(0.2, 0.8, t) : 1;
    const alpha = SPROUT_STAGE.veinAlpha * (this.warming ? 1 : show);
    this.light.beam(BEAM_STYLE.vein, this.titan.point('handL', GROVE_TIPS.L, this.v), r.pos, 0.2, alpha, 0.5, 0);
    this.light.beam(BEAM_STYLE.vein, this.titan.point('handR', GROVE_TIPS.R, this.v), r.pos, 0.2, alpha, 0.5, 2);
  }

  /** 召喚的藤：從較近的那隻手的指尖牽過來。 */
  protected summonFrom(at: Readonly<Vec3Like>, out: THREE.Vector3): boolean {
    this.titan.point('handL', GROVE_TIPS.L, out);
    this.titan.point('handR', GROVE_TIPS.R, this.v2);
    if (this.v2.distanceToSquared(this.s.set(at.x, at.y, at.z)) < out.distanceToSquared(this.s)) out.copy(this.v2);
    return true;
  }

  protected override disposeOwn(): void {
    this.flora.dispose();
    this.wood.dispose();
    this.growth.geometry.dispose();
    this.branches.geometry.dispose();
    this.branches.material.dispose();
    this.branches.dispose();
  }
}
