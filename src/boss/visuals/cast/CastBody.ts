// 鑄核巨像的外觀（M7-16）：自己站起來的熔爐（castModel.ts）、兩隻熔金線條的巨手（LightConstruct.hand）、鍛者的神軀（titanForge.ts）。
//
// 時間表（秒；玩法時間由 castColossus.ts 決定，這裡只跟著 Boss.stateTime）：
//   登場 4.0    0.2–0.8 爐子被四根鎖鏈吊下來；0.9／1.5／2.1／2.7 鎖鏈依序繃斷，每斷一根震一次；2.9 爐柵亮起、落定；神軀從爐床升起、2.0–3.2 舉起錘；3.4–4.0 光線恢復
//   轉階段 3.5  一→二：0.5 纏身的鎖鏈崩斷、0.9 甲片熔化滴落；二→三：0.9–1.4 爐柵熔掉、1.2 爐膛敞開
//   死亡 3.5    0–1.5 火光由外往內熄滅（暗到只剩晶核，再暗掉）、0.9–1.3 靜止（只停特效的時間）、2.0–2.6 變成黑鐵往下掉、2.6 砸在地上；神軀放下錘子，1.6 起化為石頭
// 五種攻擊的光構：
//   澆注   LightConstruct.pour = PourField 的道寬、軸、奇偶與節拍：熔流由中央的溝往兩側漲，漲到邊就是生效；下一拍的道同時開始漲
//   鍛擊   中心 = 紅齒圓；砸下後外圈 = 環形預警（圓內象牙白虛線），內緣立起一道低牆，時間到往外掃。巨手只停在有預警的圓上方
//   爆燃   地面從爐心往外發熱，四根柱子後面的扇形是陰影（安全）；沒有掩體時有一條線從爐心指向玩家
//   熔珠   共用的扇形方向線；彈體是黑芯紅緣（registerDart）
//   召喚   最近的牆頂拉一條線到生成點，生成點是直立的門
// 顏色：平常的火、手、鎖鏈一律暗熔金；只有真的會打過來的東西轉訊號紅（握成錘的手、柵後的眼、判定範圍的邊）。
import * as THREE from 'three';
import type { BossAttackKind } from '@/boss/BossDef';
import type { BossSystem } from '@/boss/BossSystem';
import type { LaneView } from '@/boss/castHazards';
import type { BossVisualSettings, BossVisualsOptions, GlowScaleSource } from '@/boss/visuals/BossBody';
import { BEAM_STYLE, FLOOR_STYLE, LightConstruct } from '@/boss/visuals/LightConstruct';
import { StageBody, clamp01, smooth } from '@/boss/visuals/StageBody';
import { CAST_BONES, CAST_CORE, CAST_PLATES } from '@/boss/visuals/cast/castModel';
import { blazeShade, handJoints, handState, pylonCorners, solveHand, type HandState } from '@/boss/visuals/cast/forgeParts';
import { FORGE_TITAN, HAMMER_HEAD } from '@/boss/visuals/cast/titanForge';
import type { TitanFigure, TitanPose } from '@/boss/visuals/titan/TitanFigure';
import { threatEnvelope } from '@/fx/language/VisualLanguage';
import type { Vec3Like } from '@/physics/Physics';

/** 可調的演出數值。 */
export const CAST_STAGE = {
  /** 巨手平常、出手時的不透明度與亮度（uFill 的倍數）；大小（1 = 掌寬 5 m；平常較小）。 */
  handAlpha: 0.26,
  handAttack: 0.8,
  handGlow: 0.16,
  handScale: 0.92,
  handCalm: 0.66,
  /** 錘手停在圓上方多高（m）、砸下前多久開始落（秒）。 */
  handHover: 10.5,
  handDrop: 0.28,
  /** 神軀 → 核心的熔金脈。 */
  veinAlpha: 0.24,
  /** 爐火平常的亮度（狀態貼圖的發光倍率）。 */
  fireCalm: 0.55,
  /** 澆道、震波與爆燃的地面亮度上限（時間語法的亮度再高也不超過）。 */
  floorBright: 1.2,
  /** 爆燃放出瞬間地面的閃光；減少閃光時。 */
  blazeFlash: 0.34,
  blazeFlashReduced: 0.1,
  /** 震波從內緣掃到外緣的秒數。 */
  quakeSweep: 0.2,
  /** 登場時鎖鏈斷掉的時間。 */
  chainBreaks: [0.9, 1.5, 2.1, 2.7] as readonly number[],
};

/** 靜止 = 右手舉錘、左手按牆。沉睡時整個人沉在爐床裡。 */
const ASLEEP: TitanPose = { chestY: -13, chestPitch: 10, headPitch: 18, handRX: 2, handRY: -24, handRZ: -3, handRRoll: 58, handLY: -5, handLZ: -4 };
const STIR: TitanPose = { chestZ: 2, chestPitch: 3, headPitch: 3, handRY: 1.5 };
const BREACH: TitanPose = { chestZ: 4, chestY: 2, chestPitch: 5, headPitch: 6, headYaw: 5, handRY: 3, handRZ: 2, handLX: -2 };
const RAGE: TitanPose = { chestY: 1.5, headPitch: 4, handRY: 2 };
const DEAD: TitanPose = { chestY: -7, chestPitch: 13, headPitch: 26, headRoll: 4, handRX: 9, handRY: -23, handRZ: 6, handRRoll: 74, handLY: -0.4 };
const BREATH: TitanPose = { chestY: 0.6, headPitch: 0.8, handRY: 0.7, chestPitch: 0.4 };
const RAISE: Partial<Record<BossAttackKind, TitanPose>> = {
  // 拉起閘門的把手。
  pourLanes: { handLY: 8, handLX: 3, handLPitch: -34, headYaw: 9, chestRoll: -2 },
  hammerfall: { handRY: 7, handRX: 4, handRRoll: -16, chestYaw: -6, headPitch: -5 },
  heatBurst: { chestZ: 5, chestPitch: 8, headPitch: 8, handRY: -3, handLX: -3 },
  volley: { headPitch: 8, headYaw: -5, chestZ: 2 },
  summon: { handRX: -5, handRRoll: 14, headYaw: -14 },
};
const STRIKE: Partial<Record<BossAttackKind, TitanPose>> = {
  pourLanes: { handLY: -0.5, handLPitch: 10, headPitch: 5, headYaw: 5, chestPitch: 3 },
  heatBurst: { chestZ: 7, chestPitch: 12, headPitch: 14 },
  volley: { headPitch: 4 },
  summon: { handRX: -7, handRY: -6, handRRoll: 30, headYaw: -9 },
};
/** 鍛擊的節拍：舉高 → 砸在左側牆外（錘頭不進場地）。 */
const SWING_UP = RAISE.hammerfall!;
const SWING_DOWN: TitanPose = { handRX: -9, handRY: -14, handRZ: -2, handRRoll: 76, chestRoll: 5, chestY: -2, chestYaw: 7, headPitch: 7, headYaw: -8 };

export class CastBody extends StageBody {
  protected readonly shedId = 'boss.cast.shed';
  readonly hands: readonly [HandState, HandState] = [handState(), handState()];
  readonly handAlpha = [0, 0];
  readonly handHot = [0, 0];
  readonly handSize: [number, number] = [CAST_STAGE.handCalm, CAST_STAGE.handCalm];
  private readonly want = handState();
  private readonly joints = handJoints();
  /** 爆燃的柱影（相對爐心的輪廓點）。 */
  readonly shade = [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()];
  private corners: Float32Array;
  private readonly lane: LaneView = { mode: 'off', progress: 0 };
  private readonly laneHot = [false, false];
  private lastSet = -1;
  private lastTime = 0;
  private wasBlazing = false;
  private snapHands = true;
  private grate = 1;
  private chains = 1;
  private readonly from = new THREE.Vector3();
  private readonly right = new THREE.Vector3(1, 0, 0);
  private readonly front = new THREE.Vector3(0, 0, 1);

  constructor(sys: BossSystem, glow: GlowScaleSource, o: BossVisualsOptions = {}) {
    super(sys, glow, o, {
      name: 'cast', core: CAST_CORE, plates: CAST_PLATES, bones: CAST_BONES, titan: FORGE_TITAN,
      light: new LightConstruct([], { waves: true, forge: true }), fill: 'thermal', floorStyle: FLOOR_STYLE.quake,
      dead: DEAD, breath: BREATH, raise: RAISE, strike: STRIKE,
    });
    this.corners = pylonCorners(sys.arenaGeometry.center);
    this.axes();
  }

  private axes(): void {
    this.right.set(1, 0, 0).applyQuaternion(this.titan.root.quaternion);
    this.front.set(0, 0, 1).applyQuaternion(this.titan.root.quaternion);
  }

  override syncArena(): void {
    super.syncArena();
    this.corners = pylonCorners(this.sys.arenaGeometry.center);
    this.axes();
    this.snapHands = true;
  }

  protected override reset(): void {
    super.reset();
    this.snapHands = true;
    this.lastSet = -1;
    this.wasBlazing = false;
    this.laneHot[0] = this.laneHot[1] = false;
    this.grate = 1;
    this.chains = 1;
  }

  override onAttack(kind: BossAttackKind): void {
    if (kind === 'summon') for (const p of this.sys.summon?.points ?? []) this.burst('boss.cast.summon', p, 1, this.sys.summon!.attack.warn);
  }

  /** 登場時第 i 根鎖鏈的另一端：四根柱子的頂。 */
  private anchor(i: number, out: THREE.Vector3): THREE.Vector3 {
    const g = this.sys.arenaGeometry;
    return out.set(g.center[0] + (i & 1 ? 11 : -11), g.floorY + 10.2, g.center[1] + (i & 2 ? 11 : -11));
  }

  protected cues(t: number): void {
    const r = this.rig;
    const floor = this.p;
    floor.x = r.pos.x;
    floor.y = this.sys.arenaGeometry.floorY;
    floor.z = r.pos.z;
    if (r.state === 'intro') {
      CAST_STAGE.chainBreaks.forEach((at, i) => {
        if (!this.cue(i, t, at)) return;
        this.anchor(i, this.from).lerp(r.pos, 0.55);
        this.burst('boss.cast.link', this.from);
        this.o.shake?.(r.pos, 0.22 + i * 0.05, 70);
      });
      if (this.cue(4, t, 2.9)) {
        this.burst('boss.cast.land', floor);
        this.o.shake?.(floor, 0.55, 80);
      }
    } else if (r.state === 'transition') {
      if (r.phase === 0) {
        if (this.cue(5, t, 0.5)) {
          this.burst('boss.cast.chains', r.pos);
          this.o.shake?.(r.pos, 0.4, 60);
        }
        if (this.cue(6, t, 0.9)) this.burst('boss.cast.melt', r.pos);
      } else {
        if (this.cue(7, t, 0.6)) this.burst('boss.cast.melt', r.pos);
        if (this.cue(8, t, 1.2)) {
          this.burst('boss.cast.breach', r.pos);
          this.o.shake?.(null, 0.55, 0);
        }
      }
    } else if (r.state === 'dying') {
      if (this.cue(9, t, 2.6)) {
        this.burst('boss.cast.fall', floor);
        this.o.shake?.(floor, 0.9, 90);
      }
    }
  }

  protected towerFrame(set: BossVisualSettings, dyingT: number): void {
    const r = this.rig;
    const tw = this.tower;
    const b = this.sys.boss;
    const t = r.stateTime;
    const intro = r.state === 'intro';
    tw.fade(intro && !this.warming ? smooth(0.2, 0.8, t) : dyingT > 0 ? 1 - smooth(3.05, 3.45, dyingT) : 1);
    // 死亡：失去火光之後像一塊鐵一樣掉到地上（只有畫面；受擊體已經關掉）。
    const drop = dyingT > 0 ? Math.max(0, r.pos.y - this.sys.arenaGeometry.floorY - 2.5) * clamp01((dyingT - 2) / 0.6) ** 2 : 0;
    r.pos.y -= drop;
    this.placeCore(Math.min(dyingT, 2.6), 1, set.reduceMotion ? 0 : Math.sin(this.clock * 23) * 0.012 * smooth(1.2, 1.9, dyingT) * (dyingT < 2.6 ? 1 : 0));
    r.pos.y += drop;
    const open = intro ? 1 - smooth(2.7, 3.2, t) : r.open;
    this.petalFrame(open);
    this.emitterFrame();
    this.coreFrame(open);
    // 爐柵、鎖鏈。
    const turning = r.state === 'transition';
    this.grate = r.phase >= 2 ? 0 : turning && r.phase === 1 ? 1 - smooth(0.9, 1.4, t) : 1;
    this.chains = r.phase >= 1 || (turning && t > 0.5) ? 0 : 1;
    this.q.identity();
    // 爐柵往下熔掉：縮進爐口的下緣。
    tw.bone(CAST_BONES.grate, this.q, 0, -0.1 * (1 - this.grate), 0, this.warming ? 1 : this.grate);
    tw.bone(CAST_BONES.chains, this.q, 0, 0, 0, this.warming ? 1 : this.chains);
    // 火光：一階段比一階段旺；登場時第四根鎖鏈斷掉之後才點著；死亡時由外往內熄滅。
    const lit = intro ? smooth(2.75, 3.1, t) : 1;
    const fire = CAST_STAGE.fireCalm + r.phase * 0.12 + (r.enraged ? 0.3 : 0) + (b.weakExposed && b.state === 'fight' ? 0.15 : 0) + (turning ? 0.3 * smooth(0.4, 1.2, t) * (1 - smooth(2.4, 3.4, t)) : 0);
    // 柵後的眼：只有從爐子裡打出來的攻擊（爆燃、熔珠）才整條亮起。
    const warn = r.attackStage === 'warn' ? r.attackProgress : 1;
    const own = r.attack === 'heatBurst' || r.attack === 'volley';
    this.stateFrame((dyingT > 0 ? fire * (1 - smooth(0.1, 1.5, dyingT)) : fire) * lit, dyingT > 0 ? 0 : clamp01((r.attack ? (own ? 0.35 + 0.65 * warn : 0.3) : 0.08) * lit));
    // 換到第二階段起，甲片由黑轉暗紅；死後變成黑鐵。
    if (dyingT > 0) tw.rows.tint(tw.row, 0.02, 0.018, 0.018, 0.75 * smooth(0.6, 1.8, dyingT));
    else if (b.flash <= 0.02 && b.immuneFlash <= 0.02) {
      const heat = (r.phase + (turning ? smooth(0.6, 2.2, t) : 0)) * 0.07;
      tw.rows.tint(tw.row, 0.2, 0.05, 0.02, Math.min(0.2, heat));
    }
  }

  // ── 巨手 ───────────────────────────────────────────────

  protected constructFrame(visible: boolean, dt: number, set: BossVisualSettings): void {
    const r = this.rig;
    const C = CAST_STAGE;
    const h = this.sys.hammer;
    const a = h.attack;
    const t = r.stateTime;
    const calm = set.reduceMotion ? 0.3 : 1;
    const snap = this.snapHands || this.warming || !this.wasPlaying;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      const w = this.want;
      // 平常：掌心朝前、半握著，收在機體兩側。
      const bob = Math.sin(this.clock * 0.7 + i * 2.1) * 0.35 * calm;
      w.at.copy(r.pos).addScaledVector(this.right, s * 5).addScaledVector(this.front, -0.6);
      w.at.y += -3.4 + bob;
      w.dir.set(0, 1, 0).addScaledVector(this.right, s * 0.42);
      w.palm.copy(this.front).addScaledVector(this.right, -s * 0.55);
      w.curl = 0.34 + bob * 0.06;
      w.spread = 0.12;
      let alpha = C.handAlpha;
      let size = C.handCalm;
      let hot = 0;
      let rate = 5;
      const fight = r.state === 'fight';
      if (fight && a && h.stage === 'warn') {
        // 舉高、握拳：還沒有圓。
        const k = smooth(0, 1, h.warnProgress);
        w.at.y += 3 * k;
        w.curl += (1 - w.curl) * k;
        size += (C.handScale - size) * k;
        alpha += (C.handAttack - alpha) * 0.6 * k;
      } else if (fight && a && h.stage === 'active' && h.set >= 0) {
        w.curl = 1;
        size = C.handScale;
        w.at.y += 3;
        // 左右手輪流。過了砸下的時間就收回去，不擋住要站回去的圓。
        if (h.set % 2 === i && h.setTime < a.fallTime + 0.12) {
          const down = clamp01((h.setTime - (a.fallTime - C.handDrop)) / C.handDrop);
          const over = smooth(0.05, 0.5, h.setTime);
          w.dir.set(0, -1, 0);
          w.palm.copy(this.front).multiplyScalar(-1);
          w.at.set(h.pos.x, h.pos.y + 5.2 + (C.handHover - 5.2) * (1 - down * down), h.pos.z);
          hot = smooth(0.2, 0.8, h.setTime / a.fallTime);
          alpha = C.handAttack * (0.5 + 0.5 * over);
          rate = down > 0 ? 40 : 13;
        } else alpha *= 1 - smooth(0, 0.3, h.setTime - a.fallTime) * 0.5;
      } else if (fight && r.attack === 'heatBurst') {
        // 往兩旁讓開，掌心擋著光。
        const k = r.attackStage === 'warn' ? smooth(0, 0.5, r.attackProgress) : 1;
        w.at.addScaledVector(this.right, s * 1.6 * k);
        w.curl *= 1 - 0.6 * k;
      } else if (fight && r.attack === 'pourLanes') {
        // 手心翻下，像在倒坩堝。
        const k = r.attackStage === 'warn' ? smooth(0, 0.6, r.attackProgress) : 1;
        w.dir.y -= 0.75 * k;
        w.dir.addScaledVector(this.right, s * 0.5 * k);
        w.at.y += 2 * k;
      }
      if (r.open > 0.02 && hot === 0) {
        // 晶核打開：放低、讓開。
        w.at.y -= 2.5 * smooth(0, 0.6, r.open);
        w.at.addScaledVector(this.right, s * 1.2 * smooth(0, 0.6, r.open));
      }
      if (r.state === 'intro') alpha *= smooth(2.9, 3.7, t);
      else if (r.state === 'transition') {
        w.curl = 0.34 + 0.6 * smooth(0.3, 1, t) * (1 - smooth(2.4, 3.3, t));
      } else if (r.state === 'dying') alpha *= 1 - smooth(0.1, 1, t);
      if (!visible) alpha = 0;
      const now = this.hands[i]!;
      const k = snap ? 1 : 1 - Math.exp(-dt * rate);
      const m = snap ? 1 : 1 - Math.exp(-dt * Math.max(8, rate));
      now.at.lerp(w.at, k);
      now.dir.lerp(w.dir, m);
      if (now.dir.lengthSq() < 0.05) now.dir.copy(w.dir);
      now.palm.lerp(w.palm, m);
      now.curl += (w.curl - now.curl) * m;
      now.spread += (w.spread - now.spread) * m;
      this.handAlpha[i]! += (alpha - this.handAlpha[i]!) * (snap ? 1 : 1 - Math.exp(-dt * 9));
      this.handHot[i]! += (hot - this.handHot[i]!) * (snap ? 1 : 1 - Math.exp(-dt * 14));
      this.handSize[i]! += (size - this.handSize[i]!) * (snap ? 1 : 1 - Math.exp(-dt * 6));
      solveHand(now, s, this.handSize[i]!, this.joints);
      this.light.hand(i, this.joints, this.handSize[i]!, this.warming ? 0.5 : visible ? this.handAlpha[i]! : 0, this.handHot[i]!, C.handGlow + 0.55 * this.handHot[i]!);
    }
    this.snapHands = false;
  }

  // ── 判定 ───────────────────────────────────────────────

  protected projectileFrame(_alpha: number, set: BossVisualSettings): void {
    const L = this.light;
    L.forge!.visible = false;
    this.pourFrame(set);
    this.hammerFrame(set);
    this.blazeFrame(set);
    if (this.warming) {
      L.forge!.visible = L.floor.visible = true;
      L.spot(this.rig.pos.x, this.rig.pos.y - 3, this.rig.pos.z, 2.4, 0.5, 0.5, 0.5);
      L.beam(BEAM_STYLE.iron, this.rig.pos, this.coreAt, 1, 0.5, 0.5, 0, 0.5);
    }
  }

  private pourFrame(set: BossVisualSettings): void {
    const f = this.sys.pour;
    const a = f.attack;
    if (!f.busy || !a) {
      this.laneHot[0] = this.laneHot[1] = false;
      return;
    }
    const E = this.time;
    const v = this.lane;
    let [even, odd] = [1, 1];
    for (let k = 0; k < 2; k++) {
      f.view(k, v);
      const hot = v.mode === 'hot';
      const warn = f.time < a.warn ? a.warn : a.interval;
      threatEnvelope(hot ? warn + v.progress * a.active : v.progress * warn, warn, a.active, set.reduceFlash, E);
      const b = Math.min(CAST_STAGE.floorBright, E.brightness);
      if (k === 0) even = b;
      else odd = b;
      if (hot && !this.laneHot[k]) this.gates(k);
      this.laneHot[k] = hot;
    }
    this.light.pour(f, even, odd);
  }

  /** 一拍開始：每條道的一端閘門打開，火星噴出來。 */
  private gates(parity: number): void {
    const f = this.sys.pour;
    const r = f.floor;
    const w = f.attack!.laneWidth;
    const ax = f.axis === 'x';
    for (let i = parity; i < f.laneCount; i += 2) {
      const c = (ax ? r.min[0] : r.min[1]) + (i + 0.5) * w;
      const e = (ax ? r.min[1] : r.min[0]) + 0.8;
      this.p.x = ax ? c : e;
      this.p.y = r.y;
      this.p.z = ax ? e : c;
      this.burst('boss.cast.gate', this.p);
    }
  }

  private hammerFrame(set: BossVisualSettings): void {
    const h = this.sys.hammer;
    const a = h.attack;
    if (!a || h.stage !== 'active' || h.set < 0) {
      this.lastSet = -1;
      return;
    }
    const L = this.light;
    const E = this.time;
    const t = h.setTime;
    const same = h.set === this.lastSet;
    if (t >= a.fallTime && (!same || this.lastTime < a.fallTime)) {
      this.burst('boss.cast.impact', h.pos, a.radius);
      this.o.shake?.(h.pos, 0.4, 45);
    }
    this.lastSet = h.set;
    this.lastTime = t;
    const floor = this.sys.arcs.floor;
    if (t < a.fallTime) {
      const k = t / a.fallTime;
      L.spot(h.pos.x, h.pos.y + 0.05, h.pos.z, a.radius, k, smooth(0.02, 0.15, k), 0.55 * smooth(0, 0.3, k));
      // 接下來震波的範圍：先淡淡一條外緣線。
      L.annulus(h.pos, a.radius, a.ringRadius, floor, -1, 0, 0.4 * smooth(0.1, 0.4, k));
      return;
    }
    const q = t - a.fallTime;
    if (q < a.ringDelay) {
      threatEnvelope(q, a.ringDelay, 0, set.reduceFlash, E);
      const b = Math.min(CAST_STAGE.floorBright, E.brightness);
      L.annulus(h.pos, a.radius, a.ringRadius, floor, 0, q / a.ringDelay, b);
      L.shock(h.pos, a.radius, 0.12 + 0.88 * smooth(0.1, 1, q / a.ringDelay), a.ringHeight, 0.4, smooth(0, 0.15, q), b * 0.6);
      return;
    }
    const out = q - a.ringDelay;
    const k = out / CAST_STAGE.quakeSweep;
    if (k < 1) L.shock(h.pos, a.radius + (a.ringRadius - a.radius) * k, 1, a.ringHeight, 0.4, 1, set.reduceFlash ? 0.6 : 0.9);
    if (out < 0.35) L.annulus(h.pos, a.radius, a.ringRadius, floor, 2, out / 0.35, 1);
  }

  private blazeFrame(set: BossVisualSettings): void {
    const f = this.sys.burst;
    const a = f.attack;
    if (!f.busy || !a) {
      this.wasBlazing = false;
      return;
    }
    const L = this.light;
    const E = this.time;
    const active = f.stage === 'active';
    blazeShade(this.corners, f.origin.x, f.origin.z, this.shade);
    threatEnvelope(active ? a.warn + f.time : f.time, a.warn, a.active, set.reduceFlash, E);
    const flash = active ? (set.reduceFlash ? CAST_STAGE.blazeFlashReduced : CAST_STAGE.blazeFlash) * (1 - clamp01(f.time / a.active)) ** 1.5 : 0;
    L.blaze(f, this.sys.arcs.floor, this.shade, Math.min(CAST_STAGE.floorBright, E.brightness) * E.frame, flash);
    if (active && !this.wasBlazing) {
      this.burst('boss.cast.burst', f.origin);
      this.o.shake?.(f.origin, 0.6, 90);
    }
    this.wasBlazing = active;
    // 沒有掩體：爐心 → 玩家的線；躲好就消失，知道自己站對了。
    if (!active && f.exposed) {
      const aim = this.sys.aim;
      this.from.set(aim.x, aim.y - 0.7, aim.z);
      L.beam(BEAM_STYLE.ray, this.coreAt, this.from, 0.07 + 0.09 * f.warnProgress, 0.35 + 0.4 * f.warnProgress, 0.6, 0, smooth(0, 0.25, f.warnProgress) * 0.96);
    }
  }

  // ── 神軀 ───────────────────────────────────────────────

  protected stagePose(T: TitanFigure, t: number): void {
    const r = this.rig;
    if (r.state === 'idle') T.setGoal(ASLEEP);
    if (r.state === 'intro') T.setGoal(ASLEEP, 1 - smooth(0.8, 2.6, t));
    const turning = r.state === 'transition';
    const [stir, breach] = [r.phase === 0 ? (turning ? smooth(0.5, 1.4, t) : 0) : r.phase === 1 ? (turning ? 1 - smooth(0.9, 1.8, t) : 1) : 0, r.phase >= 2 ? 1 : r.phase === 1 && turning ? smooth(0.9, 1.8, t) : 0];
    if (stir > 0) T.addGoal(STIR, stir);
    if (breach > 0) T.addGoal(BREACH, breach);
    if (r.enraged && r.state === 'fight') T.addGoal(RAGE, 1);
    const h = this.sys.hammer;
    const a = h.attack;
    if (r.state === 'fight' && a && h.stage === 'active' && h.set >= 0) {
      // 跟著每一組的節拍：落點鎖定時舉高、砸下時揮到牆外、之後再舉起來。
      const down = smooth(a.fallTime - 0.3, a.fallTime, h.setTime) * (1 - smooth(a.fallTime + 0.5, a.setInterval, h.setTime));
      T.addGoal(SWING_UP, 1 - down);
      T.addGoal(SWING_DOWN, down);
    }
  }

  /** 召喚：生成點最近的牆頂（模具從那裡掉下來）。 */
  protected summonFrom(at: Readonly<Vec3Like>, out: THREE.Vector3): boolean {
    const g = this.sys.arenaGeometry;
    const [dx, dz] = [at.x - g.center[0], at.z - g.center[1]];
    const top = g.floorY + g.wallHeight - 0.4;
    if (Math.abs(dx) > Math.abs(dz)) out.set(dx > 0 ? g.wallMax[0] - 0.4 : g.wallMin[0] + 0.4, top, at.z);
    else out.set(at.x, top, dz > 0 ? g.wallMax[1] - 0.4 : g.wallMin[1] + 0.4);
    return true;
  }

  /** 登場的四根鎖鏈；平常是從錘與左手流過來的熔金脈。 */
  protected links(t: number): void {
    const r = this.rig;
    const L = this.light;
    const T = this.titan;
    if (r.state === 'intro') {
      CAST_STAGE.chainBreaks.forEach((at, i) => {
        // 繃緊：越接近斷掉越亮；斷了之後甩開、掉下去。
        const gone = t - at;
        if (gone > 0.7) return;
        this.anchor(i, this.from);
        this.v2.copy(this.from).lerp(r.pos, 0.86);
        if (gone > 0) {
          this.v2.lerp(this.from, smooth(0, 0.6, gone) * 0.8);
          this.v2.y -= gone * gone * 14;
        }
        L.beam(BEAM_STYLE.iron, this.from, this.v2, 1.05, smooth(0.1, 0.4, t) * (1 - smooth(0.35, 0.7, gone)), 0.6, 0, smooth(-0.8, 0, gone));
      });
    }
    const k = this.warming ? 1 : r.state === 'intro' ? smooth(3, 3.6, t) : r.state === 'dying' ? 1 - smooth(0.2, 0.8, t) : 1;
    if (k <= 0) return;
    const a = CAST_STAGE.veinAlpha * k;
    L.beam(BEAM_STYLE.vein, T.point('handL', [6, 18.6, -31.6], this.from), r.pos, 0.34, a, 0.45, 0);
    L.beam(BEAM_STYLE.vein, T.point('handR', HAMMER_HEAD, this.from), r.pos, 0.34, a * 0.8, 0.45, 2.4);
  }
}
