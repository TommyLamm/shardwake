// 房間模組的編輯輔助（M4-03）：調參面板「房間模組」——單獨預覽模組、顯示連接點與標記、驗證結果與導航網格監看，
// 以及模組設定（遭遇戰預算、飛行高度）、連接點規格、遠景、列車、環境音、晴空市區的霧與天空。
// 網址 #room=<模組 id>（例如 #room=city-plaza）開機直接進入該模組的預覽（main.ts）。
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import { makeTextTexture } from '@/world/Greybox';
import type { LevelManager } from '@/world/Level';
import { LEVEL_MATERIAL_TABLE } from '@/world/MaterialDefs';
import { SKY_CITY_LOOK } from '@/world/LookProfile';
import { ROOM_KIT_CONFIG, dirVector, validateRoomModule, type RoomModule } from '@/world/rooms/RoomFormat';
import { RoomLevel } from '@/world/rooms/RoomLevel';
import { validateDecor } from '@/world/ruins/rules';
import { SKY_CITY_AMBIENCE, SKY_CITY_TRAINS } from '@/world/rooms/biomes';
import { LANDMARK_LIFE } from '@/world/rooms/LandmarkLife';
import { PLAZA_CONFIG, PLAZA_LANDMARK } from '@/world/rooms/skyCity/plazaConfig';
import { SKY_CITY_BACKDROP } from '@/world/rooms/skyCity/backdrop';
import { ALL_ROOM_IDS, buildBiomeRoom, isBiomeRoom, roomParams } from '@/world/rooms/biomeRooms';

export const ROOM_HASH_KEY = 'room';

/** 網址 hash 的值，例如 #debug&room=city-plaza → 'city-plaza'（沒有時 null）。 */
export function hashValue(hash: string, key: string): string | null {
  for (const part of hash.replace(/^#/, '').split(/[&,;]/)) {
    const [k, v] = part.split('=');
    if (k?.trim().toLowerCase() === key.toLowerCase() && v !== undefined) {
      let s = v.trim();
      try {
        s = decodeURIComponent(s);
      } catch {
        // 格式錯誤的百分比編碼（例如 #room=%）不可讓啟動失敗：保留原字串，之後由模組 id 檢查擋下。
      }
      return s.length > 0 ? s : null;
    }
  }
  return null;
}

export interface RoomPreviewState {
  room: string;
  seals: boolean;
  backdrop: boolean;
}

export const ROOM_PREVIEW: RoomPreviewState = { room: 'city-entry', seals: true, backdrop: true };

export interface RoomOverlayConfig {
  bounds: boolean;
  connectors: boolean;
  markers: boolean;
  labels: boolean;
}

export const ROOM_OVERLAY: RoomOverlayConfig = { bounds: true, connectors: true, markers: true, labels: true };

/** 依目前設定產生模組（每次都重新產生，面板改了設定就生效）。 */
export function buildRoom(id: string): RoomModule {
  return buildBiomeRoom(id, ROOM_KIT_CONFIG);
}

/** 預覽關卡（模組 + 封口 + 遠景）。 */
export function createRoomLevel(id: string, state: Pick<RoomPreviewState, 'seals' | 'backdrop'> = ROOM_PREVIEW): RoomLevel {
  const room = buildRoom(id);
  // 預覽是開發用的：構件違反放置規則就在主控台報錯（測試也會檢查所有房間）。
  for (const e of validateDecor(room)) console.error(`[shardwake] ${id} ${e}`);
  return new RoomLevel(room, { seals: state.seals, backdrop: state.backdrop });
}

// ── 疊加顯示（線段 + 文字）───────────────────────────────

export const OVERLAY_COLORS = {
  bounds: 0xe8f2ff,
  door: 0x39e6ff,
  gate: 0xffa040,
  cover: 0x50e090,
  lootChest: 0xffd040,
  lootCache: 0xffe890,
  lootSecret: 0xff6cf0,
  grapple: 0x39e6ff,
  wallRun: 0x6c8cff,
  spawn: [0xff4d4d, 0xff9a3d, 0xffe14d, 0xb05cff, 0x4dd2ff, 0x9dff6c],
} as const;

export interface OverlaySegments {
  positions: number[];
  colors: number[];
  /** 文字標籤（位置、文字、顏色）。 */
  labels: { pos: [number, number, number]; text: string; sub?: string; color: number }[];
}

/** 模組的疊加線段（純函式，可測試）：邊界、連接點（門框 + 向外箭頭）、生成點、掩體、寶物點、抓鉤點、跑牆面。 */
export function roomOverlay(m: RoomModule, cfg: RoomOverlayConfig = ROOM_OVERLAY): OverlaySegments {
  const out: OverlaySegments = { positions: [], colors: [], labels: [] };
  const col = new THREE.Color();
  const seg = (a: readonly number[], b: readonly number[], color: number): void => {
    out.positions.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!);
    col.setHex(color);
    out.colors.push(col.r, col.g, col.b, col.r, col.g, col.b);
  };
  const cross = (p: readonly number[], r: number, color: number): void => {
    seg([p[0]! - r, p[1]!, p[2]!], [p[0]! + r, p[1]!, p[2]!], color);
    seg([p[0]!, p[1]!, p[2]! - r], [p[0]!, p[1]!, p[2]! + r], color);
    seg([p[0]!, p[1]!, p[2]!], [p[0]!, p[1]! + r * 2, p[2]!], color);
  };
  if (cfg.bounds) {
    const [sx, sy, sz] = m.size;
    const x = sx / 2;
    const z = sz / 2;
    const c = (a: number, y: number, b: number): number[] => [a, y, b];
    for (const y of [0, sy]) {
      seg(c(-x, y, -z), c(x, y, -z), OVERLAY_COLORS.bounds);
      seg(c(x, y, -z), c(x, y, z), OVERLAY_COLORS.bounds);
      seg(c(x, y, z), c(-x, y, z), OVERLAY_COLORS.bounds);
      seg(c(-x, y, z), c(-x, y, -z), OVERLAY_COLORS.bounds);
    }
    for (const a of [-x, x]) for (const b of [-z, z]) seg(c(a, 0, b), c(a, sy, b), OVERLAY_COLORS.bounds);
  }
  if (cfg.connectors) {
    for (const cn of m.connectors) {
      const color = cn.spec === 'gate' ? OVERLAY_COLORS.gate : OVERLAY_COLORS.door;
      const [dx, dz] = dirVector(cn.dir);
      const along = dx === 0;
      const hw = cn.width / 2;
      const [px, py, pz] = cn.pos;
      const a = along ? [px - hw, py, pz] : [px, py, pz - hw];
      const b = along ? [px + hw, py, pz] : [px, py, pz + hw];
      const a2 = [a[0]!, py + cn.height, a[2]!];
      const b2 = [b[0]!, py + cn.height, b[2]!];
      seg(a, b, color);
      seg(b, b2, color);
      seg(b2, a2, color);
      seg(a2, a, color);
      // 向外的箭頭（2 m）。
      const mid = [px, py + 0.2, pz];
      const tip = [px + dx * 2, py + 0.2, pz + dz * 2];
      seg(mid, tip, color);
      seg(tip, [tip[0]! - dx * 0.6 + (along ? 0.5 : 0), tip[1]!, tip[2]! - dz * 0.6 + (along ? 0 : 0.5)], color);
      seg(tip, [tip[0]! - dx * 0.6 - (along ? 0.5 : 0), tip[1]!, tip[2]! - dz * 0.6 - (along ? 0 : 0.5)], color);
      if (cfg.labels) out.labels.push({ pos: [px - dx * 1.5, py + cn.height + 0.8, pz - dz * 1.5], text: `${cn.id}・${cn.spec}`, sub: `${cn.dir} ${cn.width}×${cn.height} y${py}`, color });
    }
  }
  if (cfg.markers) {
    const groups = [...new Set(m.enemySpawns.map((s) => s.group))];
    for (const s of m.enemySpawns) {
      const color = OVERLAY_COLORS.spawn[groups.indexOf(s.group) % OVERLAY_COLORS.spawn.length]!;
      cross(s.pos, 0.6, color);
    }
    if (cfg.labels) {
      for (const g of groups) {
        const first = m.enemySpawns.find((s) => s.group === g)!;
        out.labels.push({ pos: [first.pos[0], first.pos[1] + 2.2, first.pos[2]], text: `生成：${g}`, color: OVERLAY_COLORS.spawn[groups.indexOf(g) % OVERLAY_COLORS.spawn.length]! });
      }
    }
    for (const c of m.coverPoints) {
      const yaw = (c.yaw * Math.PI) / 180;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const p = [c.pos[0], c.pos[1] + 0.1, c.pos[2]];
      seg(p, [p[0]! + fx * 1.2, p[1]!, p[2]! + fz * 1.2], OVERLAY_COLORS.cover);
      seg([p[0]! - fz * 0.4, p[1]!, p[2]! + fx * 0.4], [p[0]! + fz * 0.4, p[1]!, p[2]! - fx * 0.4], OVERLAY_COLORS.cover);
    }
    for (const l of m.lootSpots) {
      const color = l.kind === 'secret' ? OVERLAY_COLORS.lootSecret : l.kind === 'chest' ? OVERLAY_COLORS.lootChest : OVERLAY_COLORS.lootCache;
      const [x, y, z] = l.pos;
      const r = 0.6;
      const top = [x, y + 1.6, z];
      for (const [ax, az] of [
        [r, 0],
        [0, r],
        [-r, 0],
        [0, -r],
      ] as const) {
        seg([x + ax, y + 0.8, z + az], top, color);
        seg([x + ax, y + 0.8, z + az], [x, y, z], color);
      }
      if (cfg.labels) out.labels.push({ pos: [x, y + 2.2, z], text: l.kind === 'secret' ? `隱藏：${l.id}` : `${l.kind === 'chest' ? '寶箱' : '補給'}：${l.id}`, ...(l.access ? { sub: l.access.join('／') } : {}), color });
    }
    for (const g of m.grappleAnchors) {
      const [x, y, z] = g.pos;
      const n = 12;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2;
        const a1 = ((i + 1) / n) * Math.PI * 2;
        seg([x + Math.cos(a0) * 1.2, y, z + Math.sin(a0) * 1.2], [x + Math.cos(a1) * 1.2, y, z + Math.sin(a1) * 1.2], OVERLAY_COLORS.grapple);
      }
    }
    for (const w of m.wallRunSurfaces) {
      const a = w.a;
      const b = w.b;
      const a2 = [a[0], a[1] + w.height, a[2]];
      const b2 = [b[0], b[1] + w.height, b[2]];
      seg(a, b, OVERLAY_COLORS.wallRun);
      seg(b, b2, OVERLAY_COLORS.wallRun);
      seg(b2, a2, OVERLAY_COLORS.wallRun);
      seg(a2, a, OVERLAY_COLORS.wallRun);
      seg(a, b2, OVERLAY_COLORS.wallRun);
    }
  }
  return out;
}

// ── 面板 ───────────────────────────────────────────────

export interface RoomPanelOptions {
  panel: DebugPanel;
  scene: THREE.Object3D;
  levels: LevelManager;
  bus: EventBus<GameEvents>;
  /** 切換到模組預覽（SceneFlow 的 'room:<id>'）。 */
  travel: (id: string) => void;
  /** 目前導航網格的生成報告。 */
  navReport: () => { ok: boolean; ms: number; navTriangles: number } | null;
  /** 列車與環境音設定改了之後（BiomeSystem.attach）。 */
  onBiomeChange?: () => void;
  /** 晴空市區的霧與天空改了之後（目前色調檔是晴空市區時重新套用）。 */
  onLookChange?: () => void;
  /** 遠景神像掉一次碎石（LandmarkLife.drop）。 */
  onLandmarkDrop?: () => void;
}

export class RoomPanel implements GameSystem {
  readonly name = 'roomPanel';
  readonly order = SystemOrder.debug;
  readonly monitor = { name: '—', kind: '—', size: '—', tags: '—', budget: 0, connectors: '—', markers: '—', valid: '—', firstError: '', nav: '—' };
  private overlay: THREE.Group | null = null;
  private current: RoomModule | null = null;
  private readonly edit = { encounterBudget: 0, flyMin: 5, flyMax: 9 };
  private readonly offs: (() => void)[] = [];
  private navPending = false;

  constructor(private readonly o: RoomPanelOptions) {
    const { panel } = o;
    const options: Record<string, string> = {};
    for (const id of ALL_ROOM_IDS) options[`${roomParams(id)!.name}（${id}）`] = id;
    panel.bindConfig(
      '房間模組/預覽',
      ROOM_PREVIEW,
      {
        room: { label: '模組', options },
        seals: { label: '封住連接點', description: '預覽時用鐵捲門封住所有連接點（M4-04 的地圖由生成器決定）' },
        backdrop: { label: '遠景', description: '生態區的遠景高樓、懸浮軌道與巨型招牌' },
      },
      { expanded: true, onChange: (key) => key === 'room' && this.syncEdit() },
    );
    panel.bindButtons('房間模組/預覽', [
      { title: '載入預覽', onClick: () => o.travel(ROOM_PREVIEW.room) },
      { title: '上一個', onClick: () => this.step(-1) },
      { title: '下一個', onClick: () => this.step(1) },
      { title: '重新產生並驗證', onClick: () => this.revalidate() },
      { title: '驗證全部（主控台）', onClick: () => this.validateAll() },
    ]);
    panel.bindConfig('房間模組/顯示', ROOM_OVERLAY, {
      bounds: { label: '模組邊界' },
      connectors: { label: '連接點' },
      markers: { label: '標記（生成、掩體、寶物、抓鉤、跑牆）' },
      labels: { label: '文字' },
    }, { expanded: true, onChange: () => this.rebuildOverlay() });
    panel.bindConfig('房間模組/監看', this.monitor, {
      name: { label: '模組', readonly: true },
      kind: { label: '類型', readonly: true },
      size: { label: '尺寸', readonly: true },
      tags: { label: '標籤', readonly: true },
      budget: { label: '遭遇戰預算', readonly: true },
      connectors: { label: '連接點', readonly: true },
      markers: { label: '標記', readonly: true },
      valid: { label: '驗證', readonly: true },
      firstError: { label: '第一個錯誤', readonly: true },
      nav: { label: '導航網格', readonly: true },
    });
    this.syncEdit();
    panel.bindConfig('房間模組/模組設定', this.edit, {
      encounterBudget: { label: '遭遇戰預算（威脅值）', min: 0, max: 80, step: 1 },
      flyMin: { label: '飛行高度・低（m）', min: 2, max: 20, step: 0.5 },
      flyMax: { label: '飛行高度・高（m）', min: 2, max: 24, step: 0.5 },
    }, {
      onChange: () => {
        const p = roomParams(ROOM_PREVIEW.room)!;
        p.encounterBudget = this.edit.encounterBudget;
        p.flyHeight = [Math.min(this.edit.flyMin, this.edit.flyMax), Math.max(this.edit.flyMin, this.edit.flyMax)];
      },
    });
    const kit = ROOM_KIT_CONFIG;
    panel.bindConfig('房間模組/連接點規格/門（door）', kit.connectors.door!, { width: { label: '寬（m）', min: 2, max: 16, step: 1 }, height: { label: '高（m）', min: 3, max: 12, step: 1 } });
    panel.bindConfig('房間模組/連接點規格/大門（gate）', kit.connectors.gate!, { width: { label: '寬（m）', min: 2, max: 16, step: 1 }, height: { label: '高（m）', min: 3, max: 12, step: 1 } });
    panel.bindConfig('房間模組/驗證規則', kit, {
      gridUnit: { label: '尺寸格點（m）', min: 1, max: 4, step: 1 },
      heightStep: { label: '門口高度級距（m）', min: 1, max: 6, step: 0.5 },
      wallThickness: { label: '牆厚（m）', min: 0.5, max: 2, step: 0.25 },
      thresholdDepth: { label: '門口地面深度（m）', min: 0.5, max: 4, step: 0.25 },
      minHeightDelta: { label: '最小高低差（m）', min: 0, max: 10, step: 0.5 },
      verticalMinDelta: { label: '垂直井高低差（m）', min: 0, max: 30, step: 1 },
      minCombatSpawns: { label: '戰鬥：生成點', min: 0, max: 20, step: 1 },
      minCombatGroups: { label: '戰鬥：生成群組', min: 0, max: 6, step: 1 },
      minCombatCover: { label: '戰鬥：掩體站位', min: 0, max: 20, step: 1 },
      minLootSpots: { label: '寶物房：寶物點', min: 0, max: 10, step: 1 },
      killDepth: { label: '墜落判定深度（m）', min: 4, max: 80, step: 1 },
    });
    panel.bindConfig('房間模組/遠景', SKY_CITY_BACKDROP, {
      enabled: { label: '啟用' },
      seed: { label: '種子', step: 1 },
      towers: { label: '高樓數', min: 0, max: 200, step: 1 },
      ringGap: { label: '最近距離（m）', min: 10, max: 200, step: 1 },
      ringDepth: { label: '環帶深度（m）', min: 50, max: 420, step: 5 },
      widthMin: { label: '寬・最小', min: 6, max: 60, step: 1 },
      widthMax: { label: '寬・最大', min: 6, max: 80, step: 1 },
      heightMin: { label: '高・最小', min: 10, max: 200, step: 1 },
      heightMax: { label: '高・最大', min: 20, max: 300, step: 1 },
      setbackChance: { label: '退縮機率', min: 0, max: 1, step: 0.01 },
      crownGlowChance: { label: '頂冠發光機率', min: 0, max: 1, step: 0.01 },
      beaconChance: { label: '警示燈機率', min: 0, max: 1, step: 0.01 },
      skybridges: { label: '遠景天橋', min: 0, max: 20, step: 1 },
      rails: { label: '懸浮軌道', min: 0, max: 8, step: 1 },
      railYMin: { label: '軌道高・低', min: 0, max: 120, step: 1 },
      railYMax: { label: '軌道高・高', min: 0, max: 160, step: 1 },
      railDistance: { label: '軌道距離（m）', min: 20, max: 300, step: 1 },
      trainSpeed: { label: '列車速度（m/s）', min: 5, max: 90, step: 1 },
      trainCars: { label: '車廂數', min: 1, max: 12, step: 1 },
      signs: { label: '巨型招牌', min: 0, max: 10, step: 1 },
      signHeight: { label: '招牌字高（m）', min: 2, max: 16, step: 0.5 },
    });
    panel.bindButtons('房間模組/遠景', [{ title: '重新載入預覽（套用遠景）', onClick: () => o.travel(ROOM_PREVIEW.room) }]);
    // M7-05：樣板房間的破損度與遠景神像。破損度、神像改了要重新載入；鳥群與碎石即時生效（鳥的數量除外）。
    const plaza = '房間模組/天穹廣場';
    panel.bindConfig(plaza, PLAZA_CONFIG, { damage: { label: '破損度', options: { 輕: 'light', 中: 'medium', 重: 'heavy' } } });
    panel.bindConfig(plaza, PLAZA_LANDMARK, {
      enabled: { label: '遠景神像' },
      size: { label: '神像高（m）', min: 40, max: 240, step: 5 },
      distance: { label: '離廣場中心（m）', min: 90, max: 500, step: 5 },
      edge: { label: '至少離地圖北緣（m）', min: 40, max: 200, step: 5 },
      offset: { label: '往東偏（m）', min: -60, max: 60, step: 1 },
      base: { label: '腳底高度（m）', min: -60, max: 80, step: 5 },
      detail: { label: '細節級別', min: 0, max: 2, step: 1 },
      columns: { label: '列柱（每側）', min: 0, max: 8, step: 1 },
      clear: { label: '視線走廊半寬（m）', min: 0, max: 120, step: 2 },
    });
    panel.bindConfig(plaza, LANDMARK_LIFE, {
      birds: { label: '鳥群', min: 0, max: 40, step: 1 },
      wingspan: { label: '翼展（m）', min: 0.5, max: 8, step: 0.1 },
      speed: { label: '鳥速（m/s）', min: 0, max: 30, step: 0.5 },
      fallMin: { label: '碎石間隔・短（s）', min: 5, max: 300, step: 5 },
      fallMax: { label: '碎石間隔・長（s）', min: 5, max: 300, step: 5 },
    });
    panel.bindButtons(plaza, [
      { title: '載入天穹廣場（套用）', onClick: () => o.travel('city-plaza') },
      { title: '掉一次碎石', onClick: () => o.onLandmarkDrop?.() },
    ]);
    panel.bindConfig('房間模組/列車', SKY_CITY_TRAINS, {
      carLength: { label: '車廂長（m）', min: 4, max: 30, step: 0.5 },
      carWidth: { label: '車廂寬（m）', min: 1.5, max: 6, step: 0.1 },
      carHeight: { label: '車廂高（m）', min: 1.5, max: 5, step: 0.1 },
      carGap: { label: '車廂間距（m）', min: 0, max: 4, step: 0.1 },
      headway: { label: '班距（s）', min: 0, max: 60, step: 0.5 },
    }, { onChange: () => o.onBiomeChange?.() });
    panel.bindConfig('房間模組/環境音', SKY_CITY_AMBIENCE, {
      windGain: { label: '風聲音量', min: 0, max: 1.5, step: 0.01 },
      trainRange: { label: '列車聲距離（m）', min: 20, max: 600, step: 5 },
      trainGainDb: { label: '列車聲（dB）', min: -40, max: 6, step: 0.5 },
      chimeMin: { label: '風鈴間隔・短（s）', min: 1, max: 120, step: 1 },
      chimeMax: { label: '風鈴間隔・長（s）', min: 1, max: 240, step: 1 },
      chimeGainDb: { label: '風鈴（dB）', min: -40, max: 6, step: 0.5 },
      announceMin: { label: '廣播間隔・短（s）', min: 1, max: 240, step: 1 },
      announceMax: { label: '廣播間隔・長（s）', min: 1, max: 480, step: 1 },
      announceGainDb: { label: '廣播（dB）', min: -40, max: 6, step: 0.5 },
      emitterDistance: { label: '遠處音源距離（m）', min: 5, max: 200, step: 1 },
    }, { onChange: () => o.onBiomeChange?.() });
    panel.bindConfig('房間模組/霧與天空（晴空市區色調檔）', SKY_CITY_LOOK.sky, {
      fogColor: { label: '霧色', params: { view: 'color' } },
      fogDensity: { label: '霧密度', min: 0, max: 0.02, step: 0.0001 },
      zenith: { label: '天頂', params: { view: 'color' } },
      horizon: { label: '地平線', params: { view: 'color' } },
      gradientPower: { label: '漸層', min: 0.1, max: 2, step: 0.01 },
      intensity: { label: '天空亮度', min: 0, max: 2, step: 0.01 },
      planetAzimuth: { label: '氣態巨星方位', min: 0, max: 360, step: 1 },
      planetElevation: { label: '氣態巨星仰角', min: -10, max: 80, step: 1 },
      planetRadius: { label: '氣態巨星角半徑', min: 1, max: 40, step: 0.5 },
    }, { onChange: () => o.onLookChange?.() });

    this.offs.push(
      o.bus.on('level:loaded', () => this.onLoaded()),
      o.bus.on('level:unloaded', () => this.clearOverlay()),
    );
    if (o.levels.current) this.onLoaded();
  }

  private syncEdit(): void {
    const p = roomParams(ROOM_PREVIEW.room)!;
    this.edit.encounterBudget = p.encounterBudget;
    this.edit.flyMin = p.flyHeight[0];
    this.edit.flyMax = p.flyHeight[1];
    this.o.panel.refreshAll();
  }

  private step(d: number): void {
    const i = ALL_ROOM_IDS.indexOf(ROOM_PREVIEW.room);
    ROOM_PREVIEW.room = ALL_ROOM_IDS[(i + d + ALL_ROOM_IDS.length) % ALL_ROOM_IDS.length]!;
    this.syncEdit();
    this.o.travel(ROOM_PREVIEW.room);
  }

  private onLoaded(): void {
    const level = this.o.levels.current;
    this.current = level instanceof RoomLevel ? level.module : null;
    if (this.current && isBiomeRoom(this.current.id) && ROOM_PREVIEW.room !== this.current.id) {
      ROOM_PREVIEW.room = this.current.id;
      this.syncEdit();
    }
    this.updateMonitor();
    this.navPending = this.current !== null;
    this.rebuildOverlay();
  }

  private updateMonitor(errors?: string[]): void {
    const m = this.current;
    if (!m) {
      Object.assign(this.monitor, { name: '—（目前不是模組預覽）', kind: '—', size: '—', tags: '—', budget: 0, connectors: '—', markers: '—', valid: '—', firstError: '', nav: '—' });
      return;
    }
    const errs = errors ?? validateRoomModule(m, { materials: LEVEL_MATERIAL_TABLE });
    Object.assign(this.monitor, {
      name: `${m.name}（${m.id}）`,
      kind: m.kind,
      size: m.size.join(' × '),
      tags: m.tags.join('、'),
      budget: m.encounterBudget,
      connectors: m.connectors.map((c) => `${c.id}:${c.dir}${c.spec === 'gate' ? '大' : ''}@${c.pos[1]}`).join(' '),
      markers: `生成 ${m.enemySpawns.length}・掩體 ${m.coverPoints.length}・寶物 ${m.lootSpots.length}・抓鉤 ${m.grappleAnchors.length}・跑牆 ${m.wallRunSurfaces.length}`,
      valid: errs.length === 0 ? '通過' : `${errs.length} 個錯誤`,
      firstError: errs[0] ?? '',
    });
  }

  /** 依目前設定重新產生目前選的模組並驗證（不重新載入；要看到幾何變化請按「載入預覽」）。 */
  revalidate(): string[] {
    const m = buildRoom(ROOM_PREVIEW.room);
    const errs = validateRoomModule(m, { materials: LEVEL_MATERIAL_TABLE });
    const loaded = this.current;
    this.current = m;
    this.updateMonitor(errs);
    if (!loaded || loaded.id !== m.id) this.current = loaded;
    if (errs.length > 0) console.warn(`[shardwake] 模組 ${m.id} 驗證失敗：\n${errs.join('\n')}`);
    else console.info(`[shardwake] 模組 ${m.id} 驗證通過`);
    return errs;
  }

  validateAll(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const id of ALL_ROOM_IDS) out[id] = validateRoomModule(buildRoom(id), { materials: LEVEL_MATERIAL_TABLE });
    const bad = Object.entries(out).filter(([, e]) => e.length > 0);
    if (bad.length === 0) console.info(`[shardwake] ${ALL_ROOM_IDS.length} 個模組全部通過驗證`);
    else console.warn(`[shardwake] 模組驗證失敗：\n${bad.map(([id, e]) => `${id}：${e.join('；')}`).join('\n')}`);
    return out;
  }

  private rebuildOverlay(): void {
    this.clearOverlay();
    const m = this.current;
    if (!m || !this.o.panel.isOpen) return;
    const seg = roomOverlay(m, ROOM_OVERLAY);
    const group = new THREE.Group();
    group.name = 'debug:room';
    if (seg.positions.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(seg.positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(seg.colors, 3));
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.95, fog: false }));
      lines.frustumCulled = false;
      lines.renderOrder = 15;
      group.add(lines);
    }
    for (const l of seg.labels) {
      const made = makeTextTexture(l.text, { sub: l.sub, color: l.color });
      if (!made) continue;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: made.texture, depthTest: false, transparent: true, fog: false }));
      const h = 1.1;
      sprite.scale.set(h * made.aspect, h, 1);
      sprite.position.set(...l.pos);
      sprite.renderOrder = 21;
      group.add(sprite);
    }
    this.o.scene.add(group);
    this.overlay = group;
  }

  private clearOverlay(): void {
    if (!this.overlay) return;
    this.overlay.removeFromParent();
    this.overlay.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !(obj as THREE.Sprite).isSprite) mesh.geometry.dispose();
      const mat = mesh.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined;
      if (mat) {
        mat.map?.dispose();
        mat.dispose();
      }
    });
    this.overlay = null;
  }

  private wasOpen = false;

  update(): void {
    const open = this.o.panel.isOpen;
    if (open !== this.wasOpen) {
      this.wasOpen = open;
      this.rebuildOverlay();
    }
    if (this.navPending && this.current) {
      const r = this.o.navReport();
      if (r) {
        this.monitor.nav = r.ok ? `${r.ms.toFixed(0)} ms・${r.navTriangles} 三角形` : '失敗';
        this.navPending = false;
      }
    }
  }

  dispose(): void {
    this.clearOverlay();
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}
