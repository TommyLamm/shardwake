// 調參面板「任務生成器」（M4-04）：輸入種子產生並前往任務、下一個種子、重新產生目前的任務、批次驗證種子、
// 開始目前房間的遭遇戰；監看（種子、房間數、戰鬥區、支線、隱藏區、估計長度、生成時間、驗證、目前房間）；
// 生成設定（主線、支線、高度、長度、內容、隱藏區）與每種房間的時間估計；除錯俯瞰圖（MissionMap）。
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import type { LevelManager } from '@/world/Level';
import {
  MISSION_GEN_CONFIG,
  MISSION_GEN_PANEL,
  ROOM_MINUTES_PANEL,
  biomeLibrary,
  formatSeed,
  invalidateRoomLibrary,
  layoutMission,
  nextSeed,
  parseSeed,
  validateLayout,
} from '@/missions/generator';
import { MissionLevel } from '@/missions/MissionLevel';
import { MissionMap } from '@/missions/MissionMap';
import { BIOMES, DEFAULT_BIOME } from '@/world/rooms/biomes';

export interface MissionDebugState {
  /** 輸入的種子（十六進位，例如 1A2B-3C4D）。 */
  seed: string;
  /** 生態區（直接前往任務時用；任務終端出發時用選擇的生態區）。 */
  biome: string;
  /** 難度階級（0 = 標準）。 */
  difficulty: number;
  /** 俯瞰圖。 */
  map: boolean;
}

export const MISSION_DEBUG: MissionDebugState = { seed: formatSeed(0x5eed0001), biome: DEFAULT_BIOME, difficulty: 0, map: true };

export interface MissionPanelOptions {
  panel: DebugPanel;
  levels: LevelManager;
  container: HTMLElement;
  /** 前往任務（SceneFlow 的 'mission:<種子>'）。 */
  travel: (seed: number) => void;
  /** 玩家位置與視角（俯瞰圖）。 */
  player: () => { x: number; y: number; z: number; yaw: number } | null;
  /** 開始目前房間的遭遇戰（回傳是否開始）。 */
  startEncounter: (room: number) => boolean;
  message: (text: string) => void;
}

export class MissionPanel implements GameSystem {
  readonly name = 'missionPanel';
  readonly order = SystemOrder.debug;
  readonly map: MissionMap;
  readonly monitor = { seed: '—', rooms: '—', combat: 0, branches: '—', minutes: 0, hidden: '—', encounters: 0, chests: 0, ms: '—', valid: '—', room: '—' };
  private time = 0;

  constructor(private readonly o: MissionPanelOptions) {
    const { panel } = o;
    this.map = new MissionMap(o.container);
    panel.bindConfig('任務生成器/產生', MISSION_DEBUG, {
      seed: { label: '種子（十六進位）', description: '1–8 位十六進位，例如 1A2B-3C4D；網址 #mission=<種子> 開機直接進入' },
      biome: { label: '生態區', options: Object.fromEntries(Object.values(BIOMES).map((b) => [b.label, b.id])) },
      difficulty: { label: '難度階級', options: Object.fromEntries(ENEMY_DIFFICULTY.tiers.map((x, i) => [x.name, i])) },
      map: { label: '俯瞰圖', description: '房間編號、路徑、支線、封牆、隱藏區與寶箱（調參面板開著時顯示）' },
    }, { expanded: true });
    panel.bindButtons('任務生成器/產生', [
      { title: '產生並前往', onClick: () => this.go() },
      { title: '下一個種子並前往', onClick: () => this.next() },
      { title: '開始目前房間的遭遇戰', onClick: () => this.encounterHere() },
      { title: '批次驗證 200 個種子（主控台）', onClick: () => void this.batch(200) },
    ]);
    panel.bindConfig('任務生成器/監看', this.monitor, {
      seed: { label: '種子', readonly: true },
      rooms: { label: '房間（主線＋支線）', readonly: true },
      combat: { label: '戰鬥區', readonly: true },
      branches: { label: '支線', readonly: true },
      minutes: { label: '估計長度（分）', readonly: true },
      hidden: { label: '隱藏區', readonly: true },
      encounters: { label: '遭遇戰', readonly: true },
      chests: { label: '寶箱', readonly: true },
      ms: { label: '生成時間', readonly: true },
      valid: { label: '驗證', readonly: true },
      room: { label: '目前房間', readonly: true },
    });
    panel.bindConfig('任務生成器/設定', MISSION_GEN_CONFIG, MISSION_GEN_PANEL, { onChange: () => invalidateRoomLibrary() });
    panel.bindConfig('任務生成器/長度估計（分鐘）', MISSION_GEN_CONFIG.minutes, ROOM_MINUTES_PANEL);
    panel.bindButtons('任務生成器/設定', [{ title: '重新產生模組庫（模組設定改了之後）', onClick: () => invalidateRoomLibrary() }]);
  }

  private current(): MissionLevel | null {
    const l = this.o.levels.current;
    return l instanceof MissionLevel ? l : null;
  }

  go(): void {
    const seed = parseSeed(MISSION_DEBUG.seed);
    if (seed === null) {
      this.o.message(`種子格式錯誤：「${MISSION_DEBUG.seed}」（1–8 位十六進位）`);
      return;
    }
    MISSION_DEBUG.seed = formatSeed(seed);
    this.o.panel.refreshAll();
    this.o.travel(seed);
  }

  next(): void {
    const seed = parseSeed(MISSION_DEBUG.seed) ?? 0;
    MISSION_DEBUG.seed = formatSeed(nextSeed(seed));
    this.go();
  }

  private encounterHere(): void {
    const lvl = this.current();
    const p = this.o.player();
    const room = lvl && p ? lvl.roomAt(p) : null;
    if (!lvl || !room) {
      this.o.message('目前不在任務地圖的房間內');
      return;
    }
    if (!lvl.encounterOf(room.index)) {
      this.o.message(`房間 ${room.index} 沒有遭遇戰`);
      return;
    }
    this.o.startEncounter(room.index);
  }

  /** 批次驗證連續的種子（從目前種子開始）；回傳失敗的種子。 */
  async batch(n: number): Promise<{ failed: string[]; ms: number }> {
    const start = parseSeed(MISSION_DEBUG.seed) ?? 0;
    const lib = biomeLibrary(MISSION_DEBUG.biome, MISSION_GEN_CONFIG);
    const failed: string[] = [];
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      const seed = (start + i) >>> 0;
      try {
        const l = layoutMission(seed, lib, MISSION_GEN_CONFIG);
        const errs = validateLayout(l, lib, MISSION_GEN_CONFIG);
        if (errs.length > 0) failed.push(`${formatSeed(seed)}：${errs[0]}`);
      } catch (err) {
        failed.push(`${formatSeed(seed)}：${err instanceof Error ? err.message : String(err)}`);
      }
      if (i % 50 === 49) await new Promise((r) => setTimeout(r, 0));
    }
    const ms = performance.now() - t0;
    if (failed.length === 0) console.info(`[shardwake] ${n} 個種子全部生成成功、驗證通過（${ms.toFixed(0)} ms）`);
    else console.warn(`[shardwake] ${failed.length}／${n} 個種子失敗：\n${failed.join('\n')}`);
    return { failed, ms };
  }

  private syncMonitor(lvl: MissionLevel | null, room: number | null): void {
    if (!lvl) {
      if (this.monitor.seed !== '—（目前不是任務地圖）') Object.assign(this.monitor, { seed: '—（目前不是任務地圖）', rooms: '—', combat: 0, branches: '—', minutes: 0, hidden: '—', encounters: 0, chests: 0, ms: '—', valid: '—', room: '—' });
      return;
    }
    const m = lvl.mission;
    const L = m.layout;
    const branchRooms = L.rooms.length - L.mainPath.length;
    const secrets = m.content.chests.filter((c) => c.tier === 'secret').length;
    Object.assign(this.monitor, {
      seed: m.seedText,
      rooms: `${L.rooms.length}（${L.mainPath.length}＋${branchRooms}）`,
      combat: L.combatZones,
      branches: L.branches.length === 0 ? '無' : L.branches.map((b) => (b.kind === 'loot' ? '寶物房' : '精英房')).join('、'),
      minutes: Math.round(L.minutes * 10) / 10,
      hidden: `平台 ${m.content.hidden.length}・隱藏寶箱 ${secrets}`,
      encounters: m.content.encounters.length,
      chests: m.content.chests.length,
      ms: `${m.ms.total.toFixed(1)} ms（版面 ${m.ms.layout.toFixed(1)}、組成 ${m.ms.assemble.toFixed(1)}；第 ${L.attempt + 1} 次規劃、${L.steps} 步）`,
      valid: '通過',
      room: room === null ? '—' : `${room}（${L.rooms[room]!.moduleId}・${L.rooms[room]!.role}）`,
    });
  }

  update(dt: number): void {
    this.time += dt;
    // 面板關著時只確保俯瞰圖隱藏（正式遊玩不做任何事、不配置記憶體）。
    if (!this.o.panel.isOpen) {
      if (this.map.visible) this.map.update(false, this.time, null, null);
      return;
    }
    // 面板開著：每 0.25 s 更新監看（俯瞰圖自己 10 Hz 重畫）。
    const lvl = this.current();
    this.map.set(lvl?.mission ?? null);
    const p = this.o.player();
    const room = lvl && p ? (lvl.roomAt(p)?.index ?? null) : null;
    if (this.time - this.lastMonitor >= 0.25 || this.lastLevel !== lvl) {
      this.lastMonitor = this.time;
      this.lastLevel = lvl;
      this.syncMonitor(lvl, room);
    }
    this.map.update(MISSION_DEBUG.map, this.time, p, room);
  }

  private lastMonitor = -1;
  private lastLevel: MissionLevel | null | undefined = undefined;

  dispose(): void {
    this.map.dispose();
  }
}
