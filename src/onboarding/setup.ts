// 新手提示的組裝（M7-20）：從預警系統與 Boss 事件收集「看得到的應對形狀」，交給 ResponseTips；加上 HUD 與設定頁的重設按鈕。
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game } from '@/core/Game';
import type { ResponseId } from '@/fx/language/VisualLanguage';
import { bossResponse } from '@/fx/threat/responses';
import type { ThreatSystem } from '@/fx/threat/ThreatSystem';
import type { BossAttackKind } from '@/boss/BossDef';
import { t } from '@/i18n';
import { ResponseTips, TIPS_PANEL, type TipsStorage } from '@/onboarding/ResponseTips';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { DebugPanel } from '@/debug/DebugPanel';
import type { Hud } from '@/ui/Hud';
import { TextSlot, h } from '@/ui/dom';
import { TipWidget } from '@/ui/hud/TipWidget';
import { button } from '@/ui/menu/parts';
import type { SettingsPageExtra } from '@/ui/menu/SettingsScreen';

export interface TipsSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  hud: Hud;
  panel: DebugPanel;
  storage: TipsStorage;
  physics: Physics;
  camera: THREE.PerspectiveCamera;
  threats: ThreatSystem;
  /** 戰鬥中而且玩家看得到畫面。 */
  active(): boolean;
}

/** Boss 的形狀佔滿整個場地：看得到 Boss 本體就算看到（距離不限）。 */
interface BossSighting {
  ids: readonly (ResponseId | undefined)[];
  at: Vec3Like;
  left: number;
}

export function setupTips(o: TipsSetupOptions): { tips: ResponseTips; settingsRow: SettingsPageExtra } {
  const tips = new ResponseTips(o.storage);
  const boss: BossSighting = { ids: [], at: { x: 0, y: 0, z: 0 }, left: 0 };
  const v = new THREE.Vector3();
  const dir = new THREE.Vector3();

  const visible = (x: number, y: number, z: number, range: number, solid: boolean): boolean => {
    const cam = o.camera.position;
    const d = cam.distanceTo(v.set(x, y, z));
    if (d > range) return false;
    v.project(o.camera);
    if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 0.92 || Math.abs(v.y) > 0.92) return false;
    if (!solid || d < 1.5) return true;
    dir.set(x - cam.x, y - cam.y, z - cam.z).divideScalar(d);
    return o.physics.raycast(cam, dir, d - 0.8, QueryMask.world) === null;
  };

  o.bus.on('boss:attack', (e) => {
    if (e.stage === 'end') {
      boss.left = 0;
      return;
    }
    if (e.stage !== 'warn') return;
    boss.ids = bossResponse({ id: e.attack, kind: e.kind as BossAttackKind });
    boss.at.x = e.position.x;
    boss.at.y = e.position.y;
    boss.at.z = e.position.z;
    boss.left = 4;
  });
  o.bus.on('level:loaded', () => {
    tips.clear();
    boss.left = 0;
  });

  o.game.addSystem({
    name: 'responseTips',
    order: SystemOrder.fx + 5,
    render(_alpha, frame) {
      const on = o.active();
      if (on) {
        const tg = o.threats;
        for (let i = 0; i < tg.sightingCount; i++) {
          const s = tg.sightings[i]!;
          if (tips.wants(s.id) && visible(s.x, s.y + 0.6, s.z, tips.config.range, true)) tips.offer(s.id);
        }
        if (boss.left > 0) {
          boss.left -= frame.dt;
          for (const id of boss.ids) if (id && tips.wants(id) && visible(boss.at.x, boss.at.y, boss.at.z, 200, false)) tips.offer(id);
        }
      }
      tips.update(frame.dt, on);
    },
  });
  o.hud.add(new TipWidget(() => tips.showing));
  o.panel.bindConfig('介面/新手提示', tips.config, TIPS_PANEL, { expanded: false });

  const hint = new TextSlot(h('span', { class: 'sw-set-hint' }));
  hint.set(t('settingHint.tipsReset'));
  const root = h('div', { class: 'sw-set-row', dataset: { key: 'tipsReset' } }, [
    h('div', { class: 'sw-set-text' }, [h('span', { class: 'sw-set-label', text: t('setting.tipsReset') }), hint.el as HTMLElement]),
    h('div', { class: 'sw-set-control' }, [
      button(t('setting.tipsResetButton'), () => {
        tips.reset();
        hint.set(t('settingHint.tipsResetDone'));
      }),
    ]),
  ]);
  return { tips, settingsRow: { page: 'gameplay', root } };
}
