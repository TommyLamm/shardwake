// 錨點站接線（M4-02）：倉庫與軍需官（存檔參與者）、站內的全息終端（任務終端、軍需官、倉庫、工坊、外觀台、訓練室入口）、
// 訓練場出生平台旁的「返回錨點站」終端、動態裝飾、站內靶場的擺放與調參面板「錨點站」。
// 介面畫面（ui/vendor、ui/stash、ui/hub/TerminalScreen）與場景切換流程（SceneFlow）由 main.ts 註冊，這裡透過回呼開啟。
import { difficultyTier } from '@/ai/difficulty';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import type { TargetLayout } from '@/combat/targets/TargetConfig';
import { EncounterTerminals, type TerminalSpec } from '@/encounters/Terminals';
import { STASH_CONFIG, TRAVEL_CONFIG, VENDOR_CONFIG } from '@/hub/HubConfig';
import { HubDecor } from '@/hub/HubDecor';
import { MISSION_RETURNS_STAT, hubParticipant, missionReturns } from '@/hub/HubSave';
import type { TravelTarget } from '@/hub/SceneFlow';
import { Stash } from '@/hub/Stash';
import { Vendor } from '@/hub/Vendor';
import { t } from '@/i18n';
import type { InteractionSystem } from '@/interaction';
import type { Physics } from '@/physics/Physics';
import type { SaveSystem } from '@/save/SaveSystem';
import type { MessageOptions } from '@/ui/hudMath';
import { HUB_ID, HUB_RANGE, HUB_STATIONS } from '@/world/levels/Hub';
import { TRAINING_GROUND_ID } from '@/world/levels/TrainingGround';
import type * as THREE from 'three';

/** 站內靶場的靶標擺放（假人與移動靶；沒有無人機，所以不會掉落物品）。 */
export const HUB_TARGET_LAYOUT: TargetLayout = {
  dummies: HUB_RANGE.dummies,
  defenseDummies: HUB_RANGE.defenseDummies,
  rails: HUB_RANGE.rails,
  arena: { zoneId: 'hub-no-drones', min: [17, 1, -18], max: [33, 6, 6], home: [[25, 4, -12]] },
  board: HUB_RANGE.board,
  drones: false,
};

/** 訓練場出生平台旁的「返回錨點站」終端（腳底、yaw°：0 = 螢幕朝 +Z，面向出生點）。 */
export const TRAINING_RETURN_TERMINAL = { pos: [-4.2, 0.3, 58.4] as const, yaw: 15 };

export type HubScreen = 'vendor' | 'stash' | 'terminal' | 'workshop';

export interface HubSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  scene: THREE.Object3D;
  physics: Physics;
  interaction: InteractionSystem;
  save: SaveSystem;
  /** 目前關卡 id。 */
  levelId(): string | null;
  /** 開啟錨點站的介面（以對應的暫停原因暫停）。 */
  openScreen(screen: HubScreen): boolean;
  /** 前往（長按終端）。 */
  travel(target: TravelTarget, spawnId?: string): void;
  keyLabel(action: 'interact'): string;
  /** 已解鎖的難度數（軍需官的庫存等級；M5-03）。 */
  unlockedTiers(): number;
  message: (text: string, opts?: MessageOptions) => void;
  /** 任務終端目前選的生態區（碎晶星圖升起哪一位守序者；M7-13）。 */
  selectedBiome(): string;
  /** 這一區的 Boss 打贏過沒有（壁龕的紀念物；只讀 Boss 紀錄）。 */
  bossDefeated(biome: string): boolean;
}

export interface HubHandles {
  stash: Stash;
  vendor: Vendor;
  decor: HubDecor;
  terminals: EncounterTerminals;
  missionReturns(): number;
  /** 任務返回次數 +1（M4-05 的返回流程呼叫；目前只有調參面板的測試按鈕）並讓商人補貨。 */
  completeMission(): number;
}

export function setupHub(o: HubSetupOptions): HubHandles {
  const stash = new Stash(STASH_CONFIG);
  const vendor = new Vendor({ config: VENDOR_CONFIG, now: () => Date.now(), levelBonus: () => difficultyTier(o.unlockedTiers() - 1)?.levelBonus ?? 0 });
  o.save.register(hubParticipant(stash, vendor));
  const returns = (): number => missionReturns(o.save.data);
  const refreshVendor = (): void => void vendor.refresh(returns());
  // 讀檔、匯入、刪除存檔後：在錨點站時立刻依任務次數補貨（沒有庫存的新存檔）。
  o.save.subscribe((e) => {
    if ((e.type === 'loaded' || e.type === 'replaced') && o.levelId() === HUB_ID) refreshVendor();
  });

  // ── 終端 ──
  const terminals = new EncounterTerminals(o.interaction, o.physics);
  terminals.root.name = 'hub:terminals';
  o.scene.add(terminals.root);
  const S = HUB_STATIONS;
  const hold = (): number | null => (TRAVEL_CONFIG.holdTime > 0 ? TRAVEL_CONFIG.holdTime : null);
  const hubSpecs = (): TerminalSpec[] => [
    { pos: S.mission.pos, yaw: S.mission.yaw, holdTime: null, prompt: () => ({ press: t('hub.prompt.mission') }), onPress: () => void o.openScreen('terminal') },
    {
      pos: S.vendor.pos,
      yaw: S.vendor.yaw,
      holdTime: null,
      prompt: () => ({ press: t('hub.prompt.vendor') }),
      onPress: () => {
        refreshVendor();
        o.openScreen('vendor');
      },
    },
    { pos: S.stash.pos, yaw: S.stash.yaw, holdTime: null, prompt: () => ({ press: t('hub.prompt.stash') }), onPress: () => void o.openScreen('stash') },
    {
      pos: S.workshop.pos,
      yaw: S.workshop.yaw,
      holdTime: null,
      prompt: () => ({ press: t('hub.prompt.workshop') }),
      onPress: () => void o.openScreen('workshop'),
    },
    {
      pos: S.cosmetics.pos,
      yaw: S.cosmetics.yaw,
      holdTime: null,
      prompt: () => ({ press: t('hub.prompt.cosmetics') }),
      onPress: () => o.message(t('hub.msg.cosmetics'), { key: 'hub', duration: 3 }),
    },
    travelSpec(S.training.pos, S.training.yaw, 'hub.prompt.training', () => o.travel('training')),
  ];
  function travelSpec(pos: readonly [number, number, number], yaw: number, holdKey: 'hub.prompt.training' | 'hub.prompt.toHub', go: () => void): TerminalSpec {
    const h = hold();
    return {
      pos,
      yaw,
      holdTime: h,
      prompt: () => (h === null ? { press: t(holdKey) } : { press: t('hub.prompt.trainingPress'), hold: t(holdKey) }),
      onPress: () => (h === null ? go() : o.message(t('hub.msg.holdToTravel', { key: o.keyLabel('interact') }), { key: 'hub', duration: 2 })),
      onHold: go,
    };
  }
  const trainingSpecs = (): TerminalSpec[] => [
    travelSpec(TRAINING_RETURN_TERMINAL.pos, TRAINING_RETURN_TERMINAL.yaw, 'hub.prompt.toHub', () => o.travel('hub', 'from-training')),
  ];

  // ── 裝飾 ──
  const decor = new HubDecor();
  o.scene.add(decor.root);
  // 進度只讀現有的資料：進站與讀檔時更新紀念物，倉庫件數每畫面比對版本。
  const showProgress = (snap: boolean): void => {
    decor.setRelics(o.bossDefeated);
    decor.setStash(stash.count, STASH_CONFIG.capacity);
    decor.map.select(o.selectedBiome(), snap);
  };

  const apply = (id: string | null): void => {
    terminals.set(id === HUB_ID ? hubSpecs() : id === TRAINING_GROUND_ID ? trainingSpecs() : []);
    decor.setVisible(id === HUB_ID);
    if (id === HUB_ID) {
      refreshVendor();
      showProgress(true);
    }
  };
  apply(o.levelId());
  o.bus.on('level:loaded', ({ id }) => apply(id));
  o.bus.on('level:unloaded', () => {
    terminals.set([]);
    decor.setVisible(false);
  });

  // ── 存檔觸發與每畫面更新 ──
  let stashVer = stash.version;
  let vendorVer = vendor.version;
  o.save.subscribe((e) => {
    if (e.type === 'loaded' || e.type === 'replaced') {
      stashVer = stash.version;
      vendorVer = vendor.version;
      if (o.levelId() === HUB_ID) showProgress(true);
    }
  });
  o.game.addSystem({
    name: 'hub',
    order: SystemOrder.ui,
    update() {
      if (stash.version !== stashVer) {
        stashVer = stash.version;
        o.save.request('stash');
      }
      if (vendor.version !== vendorVer) {
        vendorVer = vendor.version;
        o.save.request('vendor');
      }
    },
    render(_alpha, frame) {
      if (decor.visible) {
        decor.map.select(o.selectedBiome());
        decor.setStash(stash.count, STASH_CONFIG.capacity);
      }
      decor.update(frame.realDt);
      terminals.refresh();
    },
    dispose() {
      terminals.dispose();
      decor.dispose();
    },
  });

  const completeMission = (): number => {
    const s = o.save.data.stats;
    const n = returns() + 1;
    s[MISSION_RETURNS_STAT] = n;
    vendor.refresh(n);
    o.save.request('mission');
    return n;
  };

  // ── 調參面板「錨點站」（不存檔）──
  o.panel.bindConfig('錨點站/軍需官', VENDOR_CONFIG, {
    weaponStock: { label: '武器庫存', min: 0, max: 30, step: 1, description: '每次補貨的武器數（改了按「重新生成庫存」）' },
    moduleStock: { label: '模組庫存', min: 0, max: 12, step: 1 },
    level: { label: '庫存等級', min: 1, max: 50, step: 1, description: '難度 1 的站內等級（改了按「重新生成庫存」）' },
    levelFollow: { label: '跟隨解鎖難度', min: 0, max: 1, step: 0.05, description: '庫存等級 + 最高已解鎖難度的等級加成 × 比例' },
    levelOffsetMin: { label: '等級偏移下限', min: -10, max: 0, step: 1 },
    levelOffsetMax: { label: '等級偏移上限', min: 0, max: 10, step: 1 },
    perLevel: { label: '每級價格加成', min: 0, max: 0.5, step: 0.01, description: '價格 × (1 + 加成 × (等級 − 1))' },
    modulePriceScale: { label: '模組價格倍率', min: 0.1, max: 3, step: 0.05 },
    sellRatio: { label: '賣價比例', min: 0, max: 1, step: 0.01, description: '賣價 = 買價 × 比例；買回價 = 賣出時的價格' },
    priceRound: { label: '價格取整', min: 1, max: 100, step: 1 },
    buybackSize: { label: '買回清單長度', min: 0, max: 30, step: 1 },
    confirmFromTier: { label: '賣出確認起始階級', min: 0, max: 6, step: 1, description: '0 普通 … 5 原型；6 = 都不用確認' },
    seed: { label: '庫存種子基底', min: 0, max: 0x7fffffff, step: 1 },
  });
  const rarityFields = {
    common: { label: '普通', min: 0, max: 10000, step: 5 },
    uncommon: { label: '精良', min: 0, max: 10000, step: 5 },
    rare: { label: '稀有', min: 0, max: 10000, step: 5 },
    epic: { label: '史詩', min: 0, max: 10000, step: 5 },
    legendary: { label: '傳說', min: 0, max: 10000, step: 5 },
    prototype: { label: '原型', min: 0, max: 10000, step: 5 },
  };
  o.panel.bindConfig('錨點站/軍需官/基礎價格', VENDOR_CONFIG.basePrice, rarityFields);
  o.panel.bindConfig('錨點站/軍需官/稀有度權重', VENDOR_CONFIG.rarityWeights, {
    common: { ...rarityFields.common, max: 100, step: 1 },
    uncommon: { ...rarityFields.uncommon, max: 100, step: 1 },
    rare: { ...rarityFields.rare, max: 100, step: 1 },
    epic: { ...rarityFields.epic, max: 100, step: 1 },
    legendary: { ...rarityFields.legendary, max: 100, step: 1 },
    prototype: { ...rarityFields.prototype, max: 100, step: 1 },
  });
  o.panel.bindConfig('錨點站/倉庫', STASH_CONFIG, { capacity: { label: '倉庫容量', min: 1, max: 500, step: 1 } });
  o.panel.bindConfig('錨點站/場景切換', TRAVEL_CONFIG, {
    fadeIn: { label: '淡入 s', min: 0, max: 1, step: 0.01 },
    fadeOut: { label: '淡出 s', min: 0, max: 1, step: 0.01 },
    minShow: { label: '最短顯示 s', min: 0, max: 3, step: 0.05 },
    holdTime: { label: '出發長按 s', min: 0, max: 2, step: 0.05, description: '0 = 點按即出發（下次載入關卡時套用）' },
  });
  o.panel.bindButtons('錨點站/測試', [
    { title: '重新生成庫存（目前批次）', onClick: () => vendor.regenerate() },
    { title: '模擬任務返回（批次 +1，補貨）', onClick: () => void completeMission() },
    { title: '清空倉庫', onClick: () => stash.restore([]) },
  ]);

  return { stash, vendor, decor, terminals, missionReturns: returns, completeMission };
}
