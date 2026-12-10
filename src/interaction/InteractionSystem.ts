// 互動系統（M2-03；M4 的終端與寶箱沿用）：準星指向最近的可互動物、提示文字、按下與長按。
//
// - 可互動物（Interactable）登記後，每個固定步依「視線偏離 ÷ 容許半徑 + 距離」打分，挑分數最低、視線沒有被世界擋住的一個（focused）。
//   容許半徑 = 物件半徑 + 距離 × tan(coneDeg)，所以近的物件好瞄、遠的也不會要求像素級精準；目前的焦點有黏著加分，不會在兩個物件間跳動。
// - 焦點距離 ≤ focusRange 時顯示物品卡；≤ 物件的 useRange（預設 config.useRange）才能互動（提示文字變成可按）。
// - 按下互動鍵：沒有長按的物件立刻觸發 onPress；有長按的物件開始計時——放開時未滿 holdTime 觸發 onPress（點按），
//   按滿 holdTime 觸發 onHold（之後放開不再觸發）。焦點改變、離開範圍、物件停用時取消。
// - 只讀輸入（InputFrame）與玩家眼睛、視角；Game 系統 order = world（玩家與物理之後）。
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import { isHeld, wasPressed, type InputFrame } from '@/input/InputFrame';
import type { Vec3Like } from '@/physics/Physics';
import { aimDirection } from '@/weapons/weaponMath';

export interface InteractPrompt {
  /** 點按的動作文字（例如「拾取」）。 */
  press: string;
  /** 長按的動作文字（沒有長按時省略）。 */
  hold?: string;
}

export interface Interactable {
  /** 種類（item、chest、terminal…；HUD 與事件用）。 */
  readonly kind: string;
  /** 中心位置（世界座標）。 */
  getPosition(out: Vec3Like): Vec3Like;
  /** 瞄準容許半徑（m）。 */
  readonly radius: number;
  /** 可互動距離（m；省略用 config.useRange）。 */
  readonly useRange?: number;
  /** 長按時間（s）；null = 沒有長按（按下即觸發）。 */
  readonly holdTime: number | null;
  enabled(): boolean;
  prompt(): InteractPrompt;
  onPress(): void;
  onHold?(): void;
}

export interface InteractionConfig {
  /** 顯示物品卡的最遠距離（m）。 */
  focusRange: number;
  /** 預設的可互動距離（m）。 */
  useRange: number;
  /** 瞄準容許角（度）：容許半徑 = radius + 距離 × tan(coneDeg)。 */
  coneDeg: number;
  /** 距離的分數權重（每公尺）。 */
  distanceWeight: number;
  /** 目前焦點的黏著加分（分數減這麼多）。 */
  stickyBonus: number;
  /** 視線檢查最多試幾個候選。 */
  losCandidates: number;
}

export const INTERACTION_CONFIG: InteractionConfig = {
  focusRange: 7,
  useRange: 2.6,
  coneDeg: 7,
  distanceWeight: 0.04,
  stickyBonus: 0.25,
  losCandidates: 3,
};

export interface InteractionOptions {
  getFrame: () => Readonly<InputFrame>;
  /** 玩家眼睛位置（不能互動時回傳 null：除錯飛行、死亡）。 */
  getEye: (out: Vec3Like) => Vec3Like | null;
  /** 視角（弧度）。 */
  getView: () => { readonly yaw: number; readonly pitch: number };
  /** 視線檢查：from → to 之間被世界擋住時回傳 true（省略 = 不檢查）；radius 為物件半徑（射線停在物件表面前，寶箱自己的碰撞體不算遮擋）。 */
  isBlocked?: (from: Readonly<Vec3Like>, to: Readonly<Vec3Like>, radius: number) => boolean;
  /** 是否允許互動（例如只在遊玩中）。 */
  isActive?: () => boolean;
  bus?: EventBus<GameEvents>;
  config?: InteractionConfig;
}

/** 互動狀態（HUD 讀取；每步更新）。 */
export interface InteractionState {
  focused: Interactable | null;
  /** 與焦點的距離（m）。 */
  distance: number;
  /** 是否在可互動距離內。 */
  inRange: boolean;
  /** 長按進度 0..1（沒有長按時 0）。 */
  holdProgress: number;
  holding: boolean;
}

interface Candidate {
  item: Interactable;
  score: number;
  distance: number;
}

const _pos = { x: 0, y: 0, z: 0 };
const _eye = { x: 0, y: 0, z: 0 };
const _dir = { x: 0, y: 0, z: -1 };

/** 視線偏離分數（純函式，測試用）：沿視線的距離 ≤ 0 或超出容許半徑時回傳 Infinity。 */
export function aimScore(
  eye: Readonly<Vec3Like>,
  dir: Readonly<Vec3Like>,
  pos: Readonly<Vec3Like>,
  radius: number,
  cfg: Readonly<InteractionConfig> = INTERACTION_CONFIG,
): { score: number; distance: number } {
  const vx = pos.x - eye.x;
  const vy = pos.y - eye.y;
  const vz = pos.z - eye.z;
  const distance = Math.hypot(vx, vy, vz);
  const along = vx * dir.x + vy * dir.y + vz * dir.z;
  if (distance > cfg.focusRange || along <= 0) return { score: Number.POSITIVE_INFINITY, distance };
  const px = vx - dir.x * along;
  const py = vy - dir.y * along;
  const pz = vz - dir.z * along;
  const perp = Math.hypot(px, py, pz);
  const tol = Math.max(1e-3, radius + along * Math.tan((Math.max(0, cfg.coneDeg) * Math.PI) / 180));
  if (perp > tol) return { score: Number.POSITIVE_INFINITY, distance };
  return { score: perp / tol + distance * cfg.distanceWeight, distance };
}

export class InteractionSystem implements GameSystem {
  readonly name = 'interaction';
  readonly order = SystemOrder.world;
  readonly config: InteractionConfig;
  readonly state: InteractionState = { focused: null, distance: 0, inRange: false, holdProgress: 0, holding: false };
  private readonly items = new Set<Interactable>();
  private readonly candidates: Candidate[] = [];
  private holdTarget: Interactable | null = null;
  private holdTime = 0;
  /** 這次按住已經觸發過（長按完成或沒有長按的物件），放開時不再觸發。 */
  private holdConsumed = false;
  /** 統計（測試、監看）。 */
  readonly stats = { presses: 0, holds: 0 };

  constructor(private readonly options: InteractionOptions) {
    this.config = options.config ?? INTERACTION_CONFIG;
  }

  get size(): number {
    return this.items.size;
  }

  /** 登記可互動物；回傳取消函式。 */
  register(item: Interactable): () => void {
    this.items.add(item);
    return () => this.unregister(item);
  }

  unregister(item: Interactable): void {
    this.items.delete(item);
    if (this.state.focused === item) this.clearFocus();
    if (this.holdTarget === item) this.cancelHold();
  }

  clear(): void {
    this.items.clear();
    this.clearFocus();
    this.cancelHold();
  }

  fixedUpdate(dt: number): void {
    this.step(dt);
  }

  /** 推進一步（無頭測試直接呼叫）。 */
  step(dt: number): void {
    const active = this.options.isActive?.() ?? true;
    const eye = active ? this.options.getEye(_eye) : null;
    if (!eye) {
      this.clearFocus();
      this.cancelHold();
      return;
    }
    const view = this.options.getView();
    aimDirection(view.yaw, view.pitch, 0, 0, _dir);
    this.updateFocus(eye, _dir);
    this.updateInput(dt);
  }

  private updateFocus(eye: Readonly<Vec3Like>, dir: Readonly<Vec3Like>): void {
    const cfg = this.config;
    const list = this.candidates;
    list.length = 0;
    const current = this.state.focused;
    for (const it of this.items) {
      if (!it.enabled()) continue;
      it.getPosition(_pos);
      const s = aimScore(eye, dir, _pos, it.radius, cfg);
      if (!Number.isFinite(s.score)) continue;
      list.push({ item: it, score: s.score - (it === current ? cfg.stickyBonus : 0), distance: s.distance });
    }
    list.sort((a, b) => a.score - b.score);
    let found: Candidate | null = null;
    const blocked = this.options.isBlocked;
    for (let i = 0; i < list.length && i < Math.max(1, cfg.losCandidates); i++) {
      const c = list[i]!;
      if (blocked) {
        c.item.getPosition(_pos);
        if (blocked(eye, _pos, c.item.radius)) continue;
      }
      found = c;
      break;
    }
    const s = this.state;
    if (!found) {
      this.clearFocus();
      return;
    }
    s.focused = found.item;
    s.distance = found.distance;
    s.inRange = found.distance <= (found.item.useRange ?? cfg.useRange);
  }

  private updateInput(dt: number): void {
    const f = this.options.getFrame();
    const s = this.state;
    const target = s.focused;
    const pressed = wasPressed(f, 'interact');
    const held = isHeld(f, 'interact');
    if (pressed) {
      this.cancelHold();
      if (target && s.inRange) {
        if (target.holdTime === null || !(target.holdTime > 0) || !target.onHold) {
          this.trigger(target, false);
          this.holdConsumed = true;
          this.holdTarget = target;
        } else {
          this.holdTarget = target;
          this.holdTime = 0;
          this.holdConsumed = false;
        }
      }
    }
    const ht = this.holdTarget;
    if (!ht) {
      s.holding = false;
      s.holdProgress = 0;
      return;
    }
    // 焦點換了、離開範圍或物件停用：取消。
    if (ht !== target || !s.inRange || !ht.enabled()) {
      this.cancelHold();
      return;
    }
    if (this.holdConsumed) {
      s.holding = false;
      s.holdProgress = 0;
      if (!held) this.holdTarget = null;
      return;
    }
    if (held) {
      if (!pressed) this.holdTime += dt;
      const total = ht.holdTime ?? 0;
      s.holding = true;
      s.holdProgress = total > 0 ? Math.min(1, this.holdTime / total) : 1;
      if (this.holdTime >= total - 1e-9) {
        this.holdConsumed = true;
        s.holding = false;
        s.holdProgress = 0;
        this.trigger(ht, true);
      }
      return;
    }
    // 放開：未滿長按時間 = 點按。
    this.cancelHold();
    this.trigger(ht, false);
  }

  private trigger(target: Interactable, hold: boolean): void {
    if (hold) {
      this.stats.holds++;
      target.onHold?.();
    } else {
      this.stats.presses++;
      target.onPress();
    }
    this.options.bus?.emit('interact:use', { kind: target.kind, hold });
  }

  private cancelHold(): void {
    this.holdTarget = null;
    this.holdTime = 0;
    this.holdConsumed = false;
    this.state.holding = false;
    this.state.holdProgress = 0;
  }

  private clearFocus(): void {
    const s = this.state;
    s.focused = null;
    s.distance = 0;
    s.inRange = false;
  }
}
