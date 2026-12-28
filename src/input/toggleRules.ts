// 切換模式的情境規則（M5-07）：所有按住動作都能改成切換，但有些動作單純翻轉會很難用——
//   射擊    全自動：按一下開始、再按一下停止；半自動與連發：每次按下照常射擊（不需要按住）。
//   噴射    空中每次按下都算新的一次（二段跳、開始噴射），噴射中再按一下就停；著地後自動關閉。
//   手雷    按一下開始瞄準、再按一下投擲；沒有進入瞄準（冷卻、沒有手雷、用開鏡取消）時自動關閉。
//   互動    按一下開始長按、完成或離開目標後自動關閉。
//   衝刺    停下來自動關閉。前進（自動前進）：按後退時關閉。
// 只在該動作設成切換時有作用；預設（按住）下完全不介入。
import type { ToggleableAction } from '@/input/Actions';
import type { InputFrameBuilder, TogglePress } from '@/input/InputFrame';
import { isHeld, wasPressed, type InputFrame } from '@/input/InputFrame';

export interface ToggleContext {
  /** 目前武器是否全自動（按住連射）。 */
  autoFire(): boolean;
  jetting(): boolean;
  grounded(): boolean;
  aimingGrenade(): boolean;
  holdingInteract(): boolean;
  /** 拾取／裝備共用一鍵時保留實際按壓長度。 */
  dualInteract?(): boolean;
}

/** 連續這麼多固定步沒有對應的狀態就關閉（各系統在輸入之後才更新，留一點餘裕）。 */
export const TOGGLE_GRACE_STEPS = 6;

export class ToggleRules {
  private readonly idle = new Map<ToggleableAction, number>();

  constructor(
    private readonly builder: InputFrameBuilder,
    private readonly ctx: ToggleContext,
  ) {
    builder.pressRule = (a) => this.press(a);
  }

  private press(a: ToggleableAction): TogglePress {
    if (a === 'fire') return this.ctx.autoFire() ? 'flip' : 'momentary';
    if (a === 'interact' && this.ctx.dualInteract?.()) return 'momentary';
    if (a === 'jump') return this.ctx.jetting() ? 'flip' : 'repress';
    return 'flip';
  }

  /** 每個固定步，在各系統更新之後呼叫。 */
  step(frame: Readonly<InputFrame>): void {
    this.autoOff('jump', frame, !this.ctx.grounded());
    this.autoOff('grenade', frame, this.ctx.aimingGrenade());
    this.autoOff('interact', frame, this.ctx.holdingInteract());
    this.autoOff('sprint', frame, frame.move.x !== 0 || frame.move.y !== 0);
    if (this.builder.getMode('moveForward') === 'toggle' && wasPressed(frame, 'moveBack')) this.builder.setToggle('moveForward', false);
  }

  /** 切換武器、死亡：停止射擊。 */
  stopFire(): void {
    this.builder.setToggle('fire', false);
  }

  private autoOff(a: ToggleableAction, frame: Readonly<InputFrame>, active: boolean): void {
    if (active || this.builder.getMode(a) !== 'toggle' || !isHeld(frame, a)) {
      this.idle.set(a, 0);
      return;
    }
    const n = (this.idle.get(a) ?? 0) + 1;
    this.idle.set(a, n);
    if (n >= TOGGLE_GRACE_STEPS) {
      this.idle.set(a, 0);
      this.builder.setToggle(a, false);
    }
  }
}
