// 手把與無障礙的組裝（M5-07）：main.ts 只呼叫 setupAccessibility() 一次，其餘接線都在這裡。
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game } from '@/core/Game';
import type { SettingsStore } from '@/core/Settings';
import type { GameStorage } from '@/core/Storage';
import type { DebugPanel } from '@/debug/DebugPanel';
import { t } from '@/i18n';
import { AIM_ASSIST_PANEL, AimAssist, type AssistTarget } from '@/input/AimAssist';
import { GamepadInput, GamepadReader, PadRumble, type InputDeviceTracker } from '@/input/Gamepad';
import { GamepadBindings, padBindingLabel } from '@/input/GamepadBindings';
import { padButtonName, GAMEPAD_CONFIG, GAMEPAD_PANEL, RUMBLE_LIMITS, type PadGlyphs } from '@/input/GamepadConfig';
import type { InputSystem } from '@/input/Input';
import type { LockFlow } from '@/input/LockFlow';
import { ToggleRules, type ToggleContext } from '@/input/toggleRules';
import type { Vec3Like } from '@/physics/Physics';
import { AccessibilityPage } from '@/ui/a11y/AccessibilityPage';
import { AccessibilityVisuals } from '@/ui/a11y/AccessibilityVisuals';
import { GamepadPage } from '@/ui/a11y/GamepadPage';
import { PadHintBar } from '@/ui/a11y/PadHintBar';
import { PadNavigator } from '@/ui/a11y/PadNavigator';
import type { Menu } from '@/ui/menu/Menu';
import type { SettingsExtraPage } from '@/ui/menu/SettingsScreen';

export interface AccessibilityDeps {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  settings: SettingsStore;
  storage: GameStorage;
  input: InputSystem;
  tracker: InputDeviceTracker;
  lockFlow: LockFlow;
  hudRoot: HTMLElement;
  menu: Menu;
  relayout: () => void;
  onRarityColors: () => void;
  /** 瞄準輔助：眼睛（插值後）、附近目標、視線。 */
  getEye: (out: THREE.Vector3) => THREE.Vector3 | null;
  findTargets: (eye: Readonly<Vec3Like>, range: number, out: AssistTarget[]) => number;
  isVisible: (eye: Readonly<Vec3Like>, point: Readonly<Vec3Like>, distance: number) => boolean;
  toggles: ToggleContext;
  /** 準星是否指著可互動的物件（手把的互動鍵與換彈共用一顆按鍵）。 */
  canInteract: () => boolean;
  /** 音效是否還在等瀏覽器的使用者操作（手把按鍵不算）。 */
  audioLocked: () => boolean;
  message: (text: string, opts?: { key?: string; duration?: number; tone?: 'warn' }) => void;
}

export function setupAccessibility(d: AccessibilityDeps) {
  const { settings, input, tracker, menu, game, bus } = d;
  const bindings = new GamepadBindings(d.storage);
  const reader = new GamepadReader();
  const isPad = (): boolean => tracker.device === 'pad';

  // ── 介面導覽 ──
  const key = (type: 'keydown' | 'keyup', code: string, name = code): void => {
    window.dispatchEvent(new KeyboardEvent(type, { code, key: name, bubbles: true, cancelable: true }));
  };
  const navigator = new PadNavigator(bindings, {
    active: isPad,
    screen: () => (menu.isOpen ? menu.root.querySelector<HTMLElement>('.sw-screen:not([hidden])') : null),
    back: () => {
      const root = menu.nav.root;
      if (root === 'pause' && menu.nav.atRoot) {
        void d.lockFlow.click();
        return;
      }
      key('keydown', 'Escape');
      key('keyup', 'Escape');
      // 背包、軍需官等畫面的 Esc 會先回到暫停選單（滑鼠要重新鎖定）；手把不需要，直接回到遊玩。
      if (root !== 'pause' && menu.nav.root === 'pause') void d.lockFlow.click();
    },
    compare: (down) => {
      const code = input.bindings.get('compare').find((c) => !c.startsWith('Mouse') && !c.startsWith('Wheel'));
      if (code) key(down ? 'keydown' : 'keyup', code);
    },
    sound: (id) => menu.sound(id),
  });

  // ── 手把輸入 ──
  const assist = new AimAssist({
    view: input.view,
    getStrength: () => (settings.get('aimAssist') ? settings.get('aimAssistStrength') : 0),
    getEye: (() => {
      const eye = new THREE.Vector3();
      return (out: Vec3Like) => {
        const p = d.getEye(eye);
        if (!p) return null;
        out.x = p.x;
        out.y = p.y;
        out.z = p.z;
        return out;
      };
    })(),
    findTargets: d.findTargets,
    isVisible: d.isVisible,
    getZoom: () => input.mouse.scale,
  });
  const pad = new GamepadInput({
    bindings,
    view: input.view,
    getSettings: () => settings.value,
    sink: { press: (a) => input.pressAction(a), release: (a) => input.releaseAction(a) },
    tracker,
    reader,
    getLookScale: () => input.mouse.scale,
    assist,
    ui: navigator,
    eager: (a) => a === 'interact' && d.canInteract(),
    onDisconnect: () => {
      if (game.mode === 'playing') game.pause('user');
      d.message(t('pad.disconnected'), { key: 'pad', tone: 'warn', duration: 5 });
    },
  });
  input.source = pad;
  const glyphs = (): PadGlyphs => {
    const g = settings.get('padGlyphs');
    return g === 'auto' ? pad.glyphs : g;
  };
  // 提示文字（互動、手雷、選單說明…）跟著目前的裝置。
  // 移動是搖桿：說明表的四個方向只顯示一次搖桿名稱。
  input.bindings.labelOverride = (action) => {
    if (!isPad()) return null;
    if (action === 'moveForward') return t(`pad.stick.${bindings.layout.sticks}`);
    if (action === 'moveLeft' || action === 'moveRight' || action === 'moveBack') return '';
    const b = bindings.get(action);
    if (!b) return t('controls.unbound');
    return padBindingLabel(b, glyphs(), action !== 'interact' || !d.canInteract());
  };
  input.bindings.menuOverride = (action) => {
    if (!isPad()) return null;
    const ui = bindings.layout.ui;
    const button = action === 'compare' ? ui.compare[0] : ui.back[0];
    return button === undefined ? '' : padButtonName(button, glyphs());
  };
  const hints = new PadHintBar(menu.root, bindings, glyphs);
  tracker.attach(window);
  tracker.onChange((device) => {
    document.documentElement.dataset.swInput = device;
    if (device === 'kbm') navigator.clear();
    assist.reset();
  });
  document.documentElement.dataset.swInput = tracker.device;

  // ── 震動 ──
  const rumble = new PadRumble(
    () => reader.pad,
    () => (isPad() ? settings.get('padRumble') : 0),
  );
  const eye = new THREE.Vector3();
  bus.on('weapon:fire', () => void rumble.play('fire'));
  bus.on('player:damaged', (e) => {
    if (e.shieldBroken) rumble.play('shieldBreak');
    else if (e.shieldDamage + e.healthDamage > 0) rumble.play('damaged');
  });
  bus.on('player:died', () => void rumble.play('died'));
  bus.on('weapon:explosion', (e) => {
    const p = d.getEye(eye);
    if (!p) return;
    const k = 1 - Math.hypot(e.point.x - p.x, e.point.y - p.y, e.point.z - p.z) / RUMBLE_LIMITS.explosionRange;
    if (k > 0) rumble.play('explosion', k);
  });
  bus.on('player:land', (e) => {
    if (e.impactSpeed > RUMBLE_LIMITS.landSpeed) rumble.play('land');
  });
  bus.on('player:dash', () => void rumble.play('dash'));
  bus.on('player:grappleAttach', () => void rumble.play('grapple'));
  bus.on('player:overdrive', (e) => {
    if (e.phase === 'start') rumble.play('overdrive');
  });

  // ── 按住 → 切換 ──
  const toggles = new ToggleRules(input.builder, d.toggles);
  bus.on('weapon:swap', (e) => {
    if (e.phase === 'out') toggles.stopFire();
  });
  bus.on('player:died', () => toggles.stopFire());

  // ── 畫面 ──
  const visuals = new AccessibilityVisuals({ hudRoot: d.hudRoot, menuRoot: menu.root, relayout: d.relayout, onRarityColors: d.onRarityColors });
  visuals.apply(settings.value);
  settings.onChange((s, changed) => visuals.apply(s, changed));

  // 手把按鍵不是瀏覽器認可的「使用者操作」：只用手把開始時音效可能還不能播放，提示一次。
  let audioHinted = false;
  bus.on('game:mode', ({ to }) => {
    if (to !== 'playing' || audioHinted || !isPad() || !d.audioLocked()) return;
    audioHinted = true;
    d.message(t('pad.audioHint'), { key: 'padAudio', duration: 6 });
  });

  game.addSystem({
    name: 'accessibility',
    order: SystemOrder.ui + 1,
    fixedUpdate: () => toggles.step(input.frame),
    update: () => hints.update(isPad() && menu.isOpen, menu.current === 'inventory'),
  });
  d.panel.bindConfig('手把/手感', GAMEPAD_CONFIG, GAMEPAD_PANEL);
  d.panel.bindConfig('手把/瞄準輔助', assist.config, AIM_ASSIST_PANEL);

  const padPage = new GamepadPage({ settings, bindings, reader, rumble, navigator, glyphs });
  const accessPage = new AccessibilityPage({ settings, bindings: input.bindings });
  const pages: { label: string; page: SettingsExtraPage }[] = [
    { label: t('settings.tab.gamepad'), page: padPage },
    { label: t('settings.tab.accessibility'), page: accessPage },
  ];
  return { pad, reader, bindings, tracker, assist, navigator, rumble, toggles, visuals, pages };
}
