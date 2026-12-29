// 任務 HUD（M4-05）：
// - MissionObjectiveWidget（右上）：任務名稱、目標清單（主要目標 → 守門者 → 撤離；完成打勾、目前的高亮）、剩餘重生、時間（限時時倒數）。
// - MissionCompassWidget（上方、最前面）：目前階段的目標方向（水平羅盤條上的標記 + 距離），標記在身後時貼在邊緣。
import { IconView, icon, type IconId } from '@/ui/icons';
import { t, type StringKey } from '@/i18n';
import { ClassSlot, DataSlot, StyleSlot, TextSlot, VisibleSlot, h } from '@/ui/dom';
import type { HudFrame, HudWidget } from '@/ui/Hud';
import type { CompassMarker, MissionFlow } from '@/missions/flow/MissionFlow';
import { formatClock } from '@/ui/mission/DebriefScreen';

export interface MissionHudOptions {
  flow: MissionFlow;
  difficultyName(i: number): string;
  /** 深潛層數或每週挑戰（M5-03；一般任務為空字串）。 */
  runLabel?(): string;
  /** 玩家位置與視角 yaw（rad；0 = 看向 -Z）。 */
  view(): { x: number; y: number; z: number; yaw: number } | null;
}

/** 目標清單每一行的圖示：和羅盤標記、地圖同一套。 */
function lineIcon(key: string, objective: string): IconId {
  if (key.includes('.boss')) return 'obj.boss';
  if (key.includes('.extract')) return 'obj.extract';
  return objective === 'uplink' ? 'obj.uplink' : objective === 'cores' ? 'obj.core' : objective === 'assassinate' ? 'obj.target' : 'obj.objective';
}

export class MissionObjectiveWidget implements HudWidget {
  readonly id = 'missionObjectives';
  readonly anchor = 'topRight' as const;
  readonly order = 0;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly title: TextSlot;
  private readonly list: HTMLElement;
  private readonly lives: TextSlot;
  private readonly time: TextSlot;
  private readonly timeWarn: ClassSlot;
  private key = '';

  constructor(private readonly o: MissionHudOptions) {
    const titleEl = h('div', { class: 'sw-mobj-title' });
    this.list = h('ul', { class: 'sw-mobj-list' });
    const livesEl = h('span', { class: 'sw-mobj-lives sw-num' });
    const timeEl = h('span', { class: 'sw-mobj-time sw-num' });
    this.root = h('div', { class: 'sw-mobj sw-hud-panel' }, [titleEl, this.list, h('div', { class: 'sw-mobj-foot' }, [livesEl, timeEl])]);
    this.visible = new VisibleSlot(this.root);
    this.title = new TextSlot(titleEl);
    this.lives = new TextSlot(livesEl);
    this.time = new TextSlot(timeEl);
    this.timeWarn = new ClassSlot(timeEl, 'is-warn');
    this.root.hidden = true;
  }

  update(_frame: Readonly<HudFrame>): void {
    const f = this.o.flow;
    const run = f.run;
    const show = Boolean(run) && f.state !== 'idle' && f.state !== 'deploy' && f.state !== 'debrief';
    this.visible.set(show);
    if (!show || !run) return;
    const label = this.o.runLabel?.() ?? '';
    const title = t('mission.hud.title', { kind: t(`mission.kind.${run.objective}` as StringKey), difficulty: this.o.difficultyName(run.selection.difficulty) });
    this.title.set(label ? `${label}・${title}` : title);
    const lines = f.objectiveLines();
    const key = lines.map((l) => `${l.key}|${l.done}|${l.active}|${Object.values(l.params).join(',')}`).join(';');
    if (key !== this.key) {
      this.key = key;
      this.list.replaceChildren(
        ...lines.map((l) => h('li', { class: `sw-mobj-line${l.done ? ' is-done' : ''}${l.active ? ' is-active' : ''}` }, [icon(l.done ? 'ui.check' : lineIcon(l.key, run.objective)), t(l.key, l.params)])),
      );
    }
    this.lives.set(t('mission.hud.lives', { n: run.respawnsLeft }));
    const limit = run.timeLimit;
    if (limit !== null) {
      const left = Math.max(0, limit - run.stats.time);
      this.time.set(t('mission.hud.limit', { time: formatClock(left) }));
      this.timeWarn.set(left < 60);
    } else {
      this.time.set(t('mission.hud.time', { time: formatClock(run.stats.time) }));
      this.timeWarn.set(false);
    }
  }

  reset(): void {
    this.key = '';
  }
}

const MAX_MARKERS = 4;
/** 羅盤條顯示的水平視角（度；兩側各一半）。 */
const COMPASS_FOV = 120;

export class MissionCompassWidget implements HudWidget {
  readonly id = 'missionCompass';
  readonly anchor = 'top' as const;
  readonly order = -10;
  readonly root: HTMLElement;
  private readonly visible: VisibleSlot;
  private readonly slots: { el: HTMLElement; pos: StyleSlot; label: TextSlot; dist: TextSlot; vis: VisibleSlot; kind: DataSlot; icon: IconView; edge: ClassSlot }[] = [];
  private readonly markers: CompassMarker[] = [];

  constructor(private readonly o: MissionHudOptions) {
    const bar = h('div', { class: 'sw-mcompass-bar' }, [h('div', { class: 'sw-mcompass-tick' })]);
    for (let i = 0; i < MAX_MARKERS; i++) {
      const labelEl = h('span', { class: 'sw-mcompass-label' });
      const distEl = h('span', { class: 'sw-mcompass-dist sw-num' });
      const iconEl = h('span', { class: 'sw-mcompass-pip' });
      const el = h('div', { class: 'sw-mcompass-mark' }, [iconEl, labelEl, distEl]);
      el.hidden = true;
      bar.append(el);
      this.slots.push({
        el,
        pos: new StyleSlot(el, 'left', (v) => `${v.toFixed(1)}%`, 0.05),
        label: new TextSlot(labelEl),
        dist: new TextSlot(distEl),
        vis: new VisibleSlot(el),
        kind: new DataSlot(el, 'kind'),
        icon: new IconView(iconEl),
        edge: new ClassSlot(el, 'is-edge'),
      });
    }
    this.root = h('div', { class: 'sw-mcompass' }, [bar]);
    this.visible = new VisibleSlot(this.root);
    this.root.hidden = true;
  }

  update(frame: Readonly<HudFrame>): void {
    const f = this.o.flow;
    const view = this.o.view();
    const show = f.inProgress && view !== null && frame.mode === 'playing';
    this.visible.set(show);
    if (!show || !view) return;
    f.markers(this.markers);
    for (let i = 0; i < MAX_MARKERS; i++) {
      const s = this.slots[i]!;
      const m = this.markers[i];
      s.vis.set(Boolean(m));
      if (!m) continue;
      const dx = m.pos[0] - view.x;
      const dz = m.pos[2] - view.z;
      // 世界方位角（0 = -Z，與 yaw 同向：yaw 增加 = 向左轉）。
      const bearing = Math.atan2(-dx, -dz);
      let rel = ((bearing - view.yaw) * 180) / Math.PI;
      rel = ((((rel + 180) % 360) + 360) % 360) - 180;
      const half = COMPASS_FOV / 2;
      const clamped = Math.max(-half, Math.min(half, rel));
      // rel > 0 = 在左邊。
      s.pos.set(50 - (clamped / half) * 50);
      s.edge.set(Math.abs(rel) > half);
      s.kind.set(m.kind);
      s.icon.set(`obj.${m.kind}`);
      s.label.set(t(`mission.marker.${m.kind}` as StringKey));
      s.dist.set(`${Math.round(Math.hypot(dx, dz, m.pos[1] - view.y))} m`);
    }
  }
}
