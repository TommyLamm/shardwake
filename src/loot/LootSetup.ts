// 掉落、拾取與彈藥的組裝（M2-03）：把互動系統、掉落生成器、背包、寶箱、物品卡、互動提示、備彈 HUD 與調參面板
// 接到既有的玩家、武器、生命與 HUD 上。main.ts 只呼叫 setupLoot()；備彈池（AmmoPools）在 WeaponManager 之前建立並傳入這裡。
//
// M2-05：同時建立背包模型（inventory/Inventory.ts，背包介面與之後的倉庫、商人共用）與物品數值快取（物品卡的詳細數值）。
//
// 拾取規則：
// - 點按互動鍵：武器放入背包（滿了提示「背包已滿」並留在地上）。
// - 長按互動鍵：裝備到目前的欄位；原本的武器如果是撿來的物品就放回背包（背包滿了改丟在腳邊），M1 原型武器直接替換。
// - 彈藥盒、晶幣、修復球：靠近自動吸過來收下（彈藥滿了、生命滿了時留在地上）。
// - 裝備模組（M2-06）：點按放入背包；長按裝備到自己的模組欄（原本的模組放回背包，滿了丟在腳邊）。準星指向時顯示模組卡。
// - 訓練場的訓練無人機被擊毀時依「一般敵人」來源掉落（調參面板可關）；假人不掉落。
import type * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { Game } from '@/core/Game';
import type { Settings } from '@/core/Settings';
import type { DebugPanel } from '@/debug/DebugPanel';
import { t } from '@/i18n';
import type { Bindings } from '@/input/Bindings';
import type { InputFrame } from '@/input/InputFrame';
import { InteractionSystem } from '@/interaction';
import { ACTION_BIT } from '@/input/Actions';
import { Inventory } from '@/inventory/Inventory';
import { INVENTORY_CONFIG } from '@/inventory/InventoryConfig';
import { ItemStatsCache } from '@/ui/inventory/itemStats';
import { Backpack } from '@/loot/Backpack';
import { ENEMY_DIFFICULTY } from '@/ai/difficulty';
import { CHEST_CONFIG, Chests, type ChestDef } from '@/loot/Chests';
import { RARITIES, type RarityId } from '@/loot/tables/rarity';
import { WARDEN_IDS, type WardenId } from '@/world/glyphs';
import { bindDropPanel } from '@/loot/DropPanel';
import type { ItemInstance } from '@/loot/ItemInstance';
import type { GearPreviewRow } from '@/gear/GearSystem';
import type { ModuleItem } from '@/gear/ModuleItem';
import type { ModuleSlotId } from '@/gear/ModuleTables';
import { ModuleCard, type ModuleCardFocus } from '@/ui/ModuleCard';
import { LootSpawner } from '@/loot/LootSpawner';
import { toWeaponDef } from '@/loot/WeaponGenerator';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { Hud } from '@/ui/Hud';
import { AmmoSupply } from '@/loot/AmmoSupply';
import { AmmoWidget } from '@/ui/hud/AmmoWidget';
import { InteractPromptWidget } from '@/ui/InteractPrompt';
import { ItemCard, type ItemCardFocus } from '@/ui/ItemCard';
import type { MessageOptions } from '@/ui/hudMath';
import { AMMO_POOL_IDS, weaponPoolOf, type AmmoPools } from '@/weapons/AmmoPools';
import type { WeaponDef } from '@/weapons/WeaponDef';
import { defaultLoadout } from '@/weapons/archetypes';
import type { WeaponManager } from '@/weapons/WeaponManager';
import type { WeaponModelFactory } from '@/weapons/WeaponModelFactory';
import { TRAINING_CHESTS, TRAINING_GROUND_ID } from '@/world/levels/TrainingGround';

/** 訓練場的掉落設定（調參面板「掉落/訓練場」）。 */
export interface TrainingLootConfig {
  /** 訓練場的掉落等級。 */
  level: number;
  /** 訓練無人機被擊毀時掉落。 */
  droneDrops: boolean;
}

export const TRAINING_LOOT_CONFIG: TrainingLootConfig = { level: 10, droneDrops: true };

/** 難度索引 0 是標準任務，null 才是訓練場。等級上下限在擲出裝備時統一處理。 */
export function chestContext(difficulty: number | null, bonus = 0): { difficulty: number; level: number } {
  const tier = difficulty === null ? undefined : ENEMY_DIFFICULTY.tiers[difficulty];
  return { difficulty: difficulty ?? 0, level: TRAINING_LOOT_CONFIG.level + (tier?.levelBonus ?? 0) + bonus };
}

/** 「掉落光柱」設定 → 光柱顯示的最低稀有度階級。 */
export function lootBeamMinTier(setting: string): number {
  switch (setting) {
    case 'uncommon':
      return 1;
    case 'rare':
      return 2;
    case 'epic':
      return 3;
    default:
      return 0;
  }
}

export interface LootPlayer {
  readonly enabled: boolean;
  readonly position: THREE.Vector3;
  readonly height: number;
  readonly eyeHeight: number;
}

export interface LootSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  physics: Physics;
  scene: THREE.Object3D;
  hud: Hud;
  panel: DebugPanel;
  weapons: WeaponManager;
  ammo: AmmoPools;
  factory: WeaponModelFactory;
  bindings: Bindings;
  player: LootPlayer;
  health: {
    readonly alive: boolean;
    readonly state: { readonly health: number; readonly maxHealth: number };
    heal(amount: number): number;
  };
  getFrame: () => Readonly<InputFrame>;
  getView: () => { readonly yaw: number; readonly pitch: number };
  getLevel: () => { readonly id: string; isInKillVolume(p: Readonly<Vec3Like>): boolean } | null;
  isActive: () => boolean;
  settings: { get<K extends keyof Settings>(key: K): Settings[K] };
  message: (text: string, opts?: MessageOptions) => void;
  /** 模組卡的「裝備後」預覽（M2-06；省略時不顯示）。 */
  previewModule?: (slot: ModuleSlotId, item: ModuleItem) => GearPreviewRow[];
  /** 玩家數值修正的版本（預覽重畫用）。 */
  statsRevision?: () => number;
  /** M4-04：目前關卡的寶箱（任務地圖的內容填入；省略或回傳 null = 沒有，訓練場固定用測試寶箱）。 */
  levelChests?: () => readonly ChestDef[] | null;
  missionDifficulty?: () => number | null;
  /** 目前生態區的守序者（傳說的字形、寶箱的鎖與隱藏寶箱的外型）。 */
  warden?: () => WardenId;
  /** 附近有沒有威脅（傳說掉落的儀式縮短）。 */
  threatNear?: (p: Readonly<Vec3Like>, radius: number) => boolean;
}

export function setupLoot(o: LootSetupOptions) {
  const { bus, physics, weapons, ammo, player } = o;
  const backpack = new Backpack(weapons.slots.length);
  const inventory = new Inventory({ backpack, weapons, toDef: (item) => toWeaponDef(item), defaults: defaultLoadout, config: INVENTORY_CONFIG });
  const itemStats = new ItemStatsCache(INVENTORY_CONFIG);
  const inventoryKey = (): string => o.bindings.labelFor('inventory');

  const getEye = (out: Vec3Like): Vec3Like | null => {
    if (!player.enabled) return null;
    out.x = player.position.x;
    out.y = player.position.y + player.eyeHeight;
    out.z = player.position.z;
    return out;
  };
  const getCenter = (out: Vec3Like): Vec3Like | null => {
    if (!player.enabled || !o.health.alive) return null;
    out.x = player.position.x;
    out.y = player.position.y + player.height / 2;
    out.z = player.position.z;
    return out;
  };
  const losDir = { x: 0, y: 0, z: 0 };
  const interaction = new InteractionSystem({
    getFrame: o.getFrame,
    getEye,
    getView: o.getView,
    isActive: o.isActive,
    bus,
    isBlocked: (from, to, radius) => {
      losDir.x = to.x - from.x;
      losDir.y = to.y - from.y;
      losDir.z = to.z - from.z;
      const d = Math.hypot(losDir.x, losDir.y, losDir.z);
      const len = d - Math.max(0.25, radius + 0.2);
      if (len <= 0.05) return false;
      return physics.raycast(from, losDir, len, QueryMask.world) !== null;
    },
  });

  const poolUsed = (pool: string): boolean => weapons.slots.some((w) => w != null && weaponPoolOf(w.def) === pool);
  const front = { x: 0, y: 0, z: 0 };
  /** 玩家前方（腳邊）的點。 */
  const feetFront = (dist: number): Vec3Like => {
    const yaw = o.getView().yaw;
    front.x = player.position.x - Math.sin(yaw) * dist;
    front.y = player.position.y + 0.9;
    front.z = player.position.z - Math.cos(yaw) * dist;
    return front;
  };

  const takeWeapon = (item: ItemInstance, equip: boolean): boolean => {
    if (!equip) {
      if (!backpack.add(item)) {
        bus.emit('loot:denied', { reason: 'backpackFull' });
        o.message(t('loot.msg.full', { capacity: backpack.config.capacity, key: inventoryKey() }), { key: 'loot', tone: 'warn' });
        return false;
      }
      item.acquiredAt = Date.now();
      o.message(t('loot.msg.backpack', { name: item.name, count: backpack.count, capacity: backpack.config.capacity, key: inventoryKey() }), {
        key: 'loot',
        tone: 'good',
      });
      bus.emit('loot:pickup', { kind: 'weapon', rarity: item.rarity, name: item.name, amount: 1, equipped: false, pool: null });
      return true;
    }
    const slot = Math.max(0, weapons.activeSlot);
    const current = weapons.slots[slot] ?? null;
    const oldItem = backpack.equippedAt(slot, current?.def.id);
    if (oldItem && backpack.full && !spawner.spawnWeapon(oldItem, feetFront(0.8), { source: 'swap', velocity: { x: 0, y: 1.5, z: 0 } })) {
      o.message(t('loot.msg.swapDenied'), { key: 'loot', tone: 'warn' });
      return false;
    }
    item.acquiredAt = Date.now();
    weapons.equip(slot, toWeaponDef(item));
    if (weapons.activeSlot !== slot) weapons.selectSlot(slot);
    backpack.setEquipped(slot, item);
    if (oldItem) {
      if (backpack.add(oldItem)) {
        o.message(t('loot.msg.replaced', { name: item.name, old: oldItem.name }), { key: 'loot', tone: 'good' });
      } else {
        o.message(t('loot.msg.dropped', { name: item.name, old: oldItem.name }), { key: 'loot', tone: 'warn' });
      }
    } else {
      o.message(t('loot.msg.equipped', { name: item.name }), { key: 'loot', tone: 'good' });
    }
    bus.emit('loot:pickup', { kind: 'weapon', rarity: item.rarity, name: item.name, amount: 1, equipped: true, pool: null });
    return true;
  };

  const takeModule = (item: ModuleItem, equip: boolean): boolean => {
    if (!equip) {
      if (!backpack.add(item)) {
        bus.emit('loot:denied', { reason: 'backpackFull' });
        o.message(t('loot.msg.full', { capacity: backpack.config.capacity, key: inventoryKey() }), { key: 'loot', tone: 'warn' });
        return false;
      }
      item.acquiredAt = Date.now();
      o.message(t('loot.msg.backpack', { name: item.name, count: backpack.count, capacity: backpack.config.capacity, key: inventoryKey() }), {
        key: 'loot',
        tone: 'good',
      });
      bus.emit('loot:pickup', { kind: 'module', rarity: item.rarity, name: item.name, amount: 1, equipped: false, pool: null });
      return true;
    }
    const old = backpack.moduleAt(item.slot);
    if (old && backpack.full && !spawner.spawnModule(old, feetFront(0.8), { source: 'swap', velocity: { x: 0, y: 1.5, z: 0 } })) {
      o.message(t('loot.msg.swapDenied'), { key: 'loot', tone: 'warn' });
      return false;
    }
    item.acquiredAt = Date.now();
    item.junk = false;
    backpack.setModule(item.slot, item);
    if (old) {
      if (backpack.add(old)) {
        o.message(t('loot.msg.replaced', { name: item.name, old: old.name }), { key: 'loot', tone: 'good' });
      } else {
        o.message(t('loot.msg.dropped', { name: item.name, old: old.name }), { key: 'loot', tone: 'warn' });
      }
    } else {
      o.message(t('loot.msg.equipped', { name: item.name }), { key: 'loot', tone: 'good' });
    }
    bus.emit('loot:pickup', { kind: 'module', rarity: item.rarity, name: item.name, amount: 1, equipped: true, pool: null });
    return true;
  };

  const spawner = new LootSpawner({
    physics,
    factory: o.factory,
    parent: o.scene,
    bus,
    interaction,
    getLevel: o.getLevel,
    getPlayerCenter: getCenter,
    dropContext: () => ({
      level: TRAINING_LOOT_CONFIG.level,
      difficulty: 0,
      ammoNeed: (pool) => ({ fill: ammo.fraction(pool), used: poolUsed(pool) }),
    }),
    warden: () => Math.max(0, WARDEN_IDS.indexOf(o.warden?.() ?? 'ringbearer')),
    threatNear: o.threatNear,
    beamMinTier: () => lootBeamMinTier(o.settings.get('lootBeams')),
    takeWeapon: (item, equip) => takeWeapon(item, equip),
    takeModule: (item, equip) => takeModule(item, equip),
    canCollect: (kind, pool) => {
      if (kind === 'ammo') return ammo.infinite || (pool !== null && ammo.hasRoom(pool));
      if (kind === 'orb') return o.health.alive && o.health.state.health < o.health.state.maxHealth - 0.5;
      return true;
    },
    collect: (kind, pool, amount) => {
      if (kind === 'ammo' && pool) {
        const n = ammo.add(pool, amount);
        if (n > 0) o.message(t('loot.msg.ammo', { amount: n, pool: ammo.config.pools[pool].name }), { key: `ammo:${pool}`, duration: 1.6 });
        return n;
      }
      if (kind === 'credits') {
        const n = backpack.addCredits(amount);
        o.message(t('loot.msg.credits', { amount: n }), { key: 'credits', duration: 1.6 });
        return n;
      }
      const n = Math.round(o.health.heal(amount));
      if (n > 0) o.message(t('loot.msg.orb', { amount: n }), { key: 'orb', tone: 'good', duration: 1.6 });
      return n;
    },
  });

  const chests = new Chests({
    physics,
    parent: o.scene,
    interaction,
    bus,
    beams: spawner.beams,
    warden: o.warden,
    onOpen: (def, at, from) => {
      // M4-04：任務地圖的寶箱帶自己的來源、次數與等級加成（隱藏區擲 2 次、等級 +2）。
      const rolls = Math.max(1, Math.round(def.rolls ?? 1));
      const ctx = chestContext(o.missionDifficulty?.() ?? null, def.levelBonus);
      let best: RarityId | null = null;
      for (let i = 0; i < rolls; i++) {
        const roll = spawner.drop(def.source ?? 'chest', at, ctx, CHEST_CONFIG.itemStart, from);
        for (const x of [...roll.weapons, ...roll.modules]) if (!best || RARITIES[x.rarity].tier > RARITIES[best].tier) best = x.rarity;
      }
      o.message(t(def.tier === 'secret' ? 'loot.msg.secretChest' : 'loot.msg.chest'), { key: 'chest', duration: 1.6 });
      return RARITIES[best ?? 'common'].color;
    },
  });
  const applyLevel = (id: string | null): void => {
    chests.setChests(id === TRAINING_GROUND_ID ? TRAINING_CHESTS : (o.levelChests?.() ?? []));
  };
  applyLevel(o.getLevel()?.id ?? null);
  bus.on('level:loaded', ({ id }) => applyLevel(id));
  bus.on('level:unloaded', () => {
    chests.clear();
    spawner.clearAll();
  });
  // 訓練無人機的掉落（假人不掉落）。
  bus.on('target:killed', (e) => {
    if (e.kind === 'drone' && TRAINING_LOOT_CONFIG.droneDrops) spawner.drop('enemy', e.point);
  });

  // HUD。
  const defCache = { uid: '', def: null as WeaponDef | null };
  const focus: ItemCardFocus = { item: null as unknown as ItemInstance, def: null as unknown as WeaponDef, distance: 0, inRange: false };
  const itemCard = new ItemCard({
    getFocus: () => {
      const s = interaction.state;
      const g = spawner.groundOf(s.focused);
      if (!g || !g.item || g.item.kind !== 'weapon') return null;
      if (defCache.uid !== g.item.uid) {
        defCache.uid = g.item.uid;
        defCache.def = toWeaponDef(g.item);
      }
      focus.item = g.item;
      focus.def = defCache.def!;
      focus.distance = s.distance;
      focus.inRange = s.inRange;
      return focus;
    },
    getCompare: () => {
      const w = weapons.active;
      if (!w) return null;
      return { name: w.def.name, def: w.def, item: backpack.equippedAt(weapons.activeSlot, w.def.id) };
    },
    fadeNear: interaction.config.useRange,
    fadeFar: interaction.config.focusRange,
    // M2-05：按住比較鍵顯示詳細數值（DPS、各防禦層的擊殺時間）。
    stats: itemStats,
    isDetail: () => (o.getFrame().held & ACTION_BIT.compare) !== 0,
    getDetailKey: () => o.bindings.labelFor('compare'),
  });
  const moduleFocus: ModuleCardFocus = { item: null as unknown as ModuleItem, distance: 0, inRange: false };
  const moduleCard = new ModuleCard({
    getFocus: () => {
      const s = interaction.state;
      const g = spawner.groundOf(s.focused);
      if (!g || !g.item || g.item.kind !== 'module') return null;
      moduleFocus.item = g.item;
      moduleFocus.distance = s.distance;
      moduleFocus.inRange = s.inRange;
      return moduleFocus;
    },
    getEquipped: (slot) => backpack.moduleAt(slot),
    preview: o.previewModule,
    revision: o.statsRevision,
    fadeNear: interaction.config.useRange,
    fadeFar: interaction.config.focusRange,
  });
  const prompt = new InteractPromptWidget({ getState: () => interaction.state, getKey: () => o.bindings.labelFor('interact') });
  const ammoWidget = new AmmoWidget({
    pools: ammo,
    getActivePool: () => (weapons.active ? weaponPoolOf(weapons.active.def) : null),
    getCredits: () => backpack.credits,
  });
  o.hud.add(prompt);
  o.hud.add(itemCard);
  o.hud.add(moduleCard);
  o.hud.add(ammoWidget);

  const resetLoadout = (): void => {
    const defs = defaultLoadout();
    for (let i = 0; i < weapons.slots.length; i++) {
      weapons.equip(i, defs[i] ?? null);
      backpack.setEquipped(i, null);
    }
    weapons.selectSlot(0);
  };
  const dropPanel = bindDropPanel({
    panel: o.panel,
    spawner,
    backpack,
    ammo,
    level: () => TRAINING_LOOT_CONFIG.level,
    resetLoadout,
    getFront: (dist) => {
      if (!player.enabled) return null;
      const yaw = o.getView().yaw;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      return {
        point: { x: player.position.x + fx * dist, y: player.position.y, z: player.position.z + fz * dist },
        right: { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) },
        yaw,
      };
    },
  });
  o.panel.bindConfig('掉落/訓練場', TRAINING_LOOT_CONFIG, {
    level: { label: '訓練場掉落等級', min: 1, max: 50, step: 1 },
    droneDrops: { label: '無人機掉落' },
  });

  o.game.addSystem(interaction);
  o.game.addSystem(spawner);
  o.game.addSystem(chests);
  o.game.addSystem(dropPanel);
  // M5-08：完全沒有子彈時的緊急補給（彈藥盒生成在玩家身邊，由磁吸撿起）。
  const supply = new AmmoSupply({
    weapons: () => weapons.slots,
    poolOf: (i) => {
      const w = weapons.slots[i];
      return w ? weaponPoolOf(w.def) : null;
    },
    active: () => o.isActive() && player.enabled && o.health.alive && !ammo.infinite,
    spawn: (pool) => void spawner.spawnPickup('ammo', feetFront(1), { source: 'supply', pool }),
    onSupply: () => o.message(t('loot.msg.supply'), { key: 'supply', tone: 'good', duration: 3 }),
  });
  o.game.addSystem({ name: 'ammoSupply', fixedUpdate: (dt) => void supply.step(dt) });

  /** 重新開始訓練：清除地面物品、寶箱重置、備彈回到開局（背包與裝備保留）。 */
  const reset = (): void => {
    spawner.clearAll();
    applyLevel(o.getLevel()?.id ?? null);
    ammo.reset();
  };

  return {
    interaction,
    spawner,
    backpack,
    inventory,
    itemStats,
    chests,
    supply,
    itemCard,
    moduleCard,
    prompt,
    ammoWidget,
    dropPanel,
    reset,
    resetLoadout,
    takeWeapon,
    takeModule,
    ammoPools: AMMO_POOL_IDS,
  };
}

export type LootHandles = ReturnType<typeof setupLoot>;
