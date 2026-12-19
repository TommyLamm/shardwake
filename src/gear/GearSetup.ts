// 裝備模組的組裝（M2-06）：把 GearSystem 接到玩家（衝量、視線）、護盾、武器（震波）、抓鉤目標（拉扯 + 弱點標記）、
// HUD 訊息與調參面板「裝備模組」。main.ts 只呼叫 setupGear()。
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { Game } from '@/core/Game';
import { SystemOrder } from '@/core/Game';
import { hitboxOf, type Damageable, type ElementId } from '@/combat/Damage';
import type { DebugPanel } from '@/debug/DebugPanel';
import { GearSystem, previewModuleSwap, type ModuleSlots } from '@/gear/GearSystem';
import { generateModule } from '@/gear/ModuleGenerator';
import type { ModuleItem } from '@/gear/ModuleItem';
import { MODULE_CONFIG, MODULE_SLOT_IDS, MODULE_TYPES, type ModuleSlotId } from '@/gear/ModuleTables';
import { hasKey, tDynamic } from '@/i18n';
import { QueryMask } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { viewDirection } from '@/player/Grapple';
import { PLAYER_STAT_IDS, PLAYER_STAT_INFO, type PlayerStats } from '@/stats/PlayerStats';
import type { MessageOptions } from '@/ui/hudMath';

export interface GearSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  physics: Physics;
  stats: PlayerStats;
  /** 模組欄（Backpack.modules）與換上模組（面板「給予模組」用）。 */
  modules: { readonly modules: ModuleSlots; setModule(slot: ModuleSlotId, item: ModuleItem | null): void; add(item: ModuleItem): boolean };
  health: {
    readonly alive: boolean;
    readonly state: { readonly shield: number; readonly maxShield: number };
    restoreShield(amount: number): number;
  };
  weapons: { shockwave(radius: number, damage: number, element?: ElementId | null): boolean };
  player: {
    readonly enabled: boolean;
    addImpulse(dv: Readonly<Vec3Like>): void;
    readonly state: { readonly speed: number };
    readonly abilities: { stat(key: 'grappleRange'): number; refreshMobility(): void };
  };
  /** 目前視角（yaw／pitch 弧度）。 */
  getView: () => { readonly yaw: number; readonly pitch: number };
  /** 弱點標記（StatusEffects.applyMark）。 */
  mark: (target: Damageable, vulnerability: number, duration: number) => void;
  message: (text: string, opts?: MessageOptions) => void;
  level: () => number;
  /** 手雷與超載（M5-02；在裝備之後建立，用到時才讀）。 */
  support?: () => { readonly grenades: { addCharge(n: number): void; throwExtra(mult: number): boolean }; readonly overdrive: { addCharge(n: number): void } } | null;
}

/** 會顯示 HUD 訊息的模組效果（其他效果太頻繁，只有音效或數值變化）。 */
const ANNOUNCED = new Set(['shield.breakNova', 'shield.breakHaste', 'shield.secondWind', 'grapple.yank', 'grapple.slingshot', 'grapple.releaseShock']);

export function setupGear(o: GearSetupOptions) {
  const { stats, physics } = o;
  const towards = { x: 0, y: 0, z: 0 };
  const gear = new GearSystem({
    stats,
    bus: o.bus,
    getModules: () => o.modules.modules,
    host: {
      shield: () => ({ alive: o.health.alive, shield: o.health.state.shield, maxShield: o.health.state.maxShield }),
      restoreShield: (amount) => o.health.restoreShield(amount),
      shockwave: (radius, damage, element) => o.weapons.shockwave(radius, damage, element ?? null),
      speed: () => (o.player.enabled ? o.player.state.speed : 0),
      refreshMobility: () => {
        if (o.player.enabled) o.player.abilities.refreshMobility();
      },
      impulse: (dv) => {
        if (o.player.enabled) o.player.addImpulse(dv);
      },
      viewDir: (out) => {
        if (!o.player.enabled) return null;
        const v = o.getView();
        return viewDirection(v.yaw, v.pitch, out);
      },
      yank: (origin, dir, range, pull, vulnerability, duration) => {
        const hit = physics.raycast(origin, dir, range, QueryMask.hitscan);
        if (!hit) return false;
        const hb = hitboxOf(physics, hit.collider.handle);
        if (!hb || !hb.target.alive) return false;
        towards.x = origin.x;
        towards.y = origin.y;
        towards.z = origin.z;
        hb.target.pull?.(towards, pull);
        o.mark(hb.target, vulnerability, duration);
        return true;
      },
      grappleRange: () => o.player.abilities.stat('grappleRange'),
      grenadeCharge: (n) => o.support?.()?.grenades.addCharge(n),
      extraGrenade: (mult) => void o.support?.()?.grenades.throwExtra(mult),
      overdriveCharge: (f) => o.support?.()?.overdrive.addCharge(f),
    },
  });
  o.game.addSystem(gear);

  // HUD：裝備模組與效果觸發的訊息。
  o.bus.on('gear:perk', ({ id }) => {
    if (!ANNOUNCED.has(id)) return;
    const key = `gear.perk.${id}`;
    if (hasKey(key)) o.message(tDynamic(key), { key: 'gear', tone: 'good', duration: 1.8 });
  });

  // ── 調參面板「裝備模組」──
  const tables = { growth: MODULE_CONFIG };
  o.panel.bindConfig('裝備模組/設定', tables.growth, {
    capacityGrowth: { label: '模組等級成長', min: 0, max: 0.2, step: 0.005, description: '標示「隨等級成長」的數值每級 +x' },
    salvageMult: { label: '模組分解倍率', min: 0, max: 5, step: 0.05 },
  });
  const monitor = { modules: '', buffs: '', cache: '', stats: '' };
  o.panel.bindConfig('裝備模組/監看', monitor, {
    modules: { label: '模組欄', readonly: true },
    buffs: { label: '暫時效果', readonly: true },
    cache: { label: '數值快取', readonly: true },
    stats: { label: '最終數值（有修正者）', readonly: true },
  });
  const give = (slot: ModuleSlotId, affixes?: string[]): void => {
    const item = generateModule({
      level: Math.max(1, o.level()),
      seed: (Math.random() * 0x100000000) >>> 0,
      rarity: affixes?.some((a) => a.includes('.legend.')) ? 'legendary' : 'epic',
      slot,
      affixes,
      acquiredAt: Date.now(),
    });
    const old = o.modules.modules[slot];
    o.modules.setModule(slot, item);
    if (old) o.modules.add(old);
  };
  o.panel.bindButtons('裝備模組/操作', [
    ...MODULE_SLOT_IDS.map((slot) => ({ title: `裝備隨機${MODULE_TYPES[slot].name}（史詩）`, onClick: () => give(slot) })),
    { title: '裝備「額外 Dash」推進器', onClick: () => give('thruster', ['thruster.extraDash']) },
    { title: '裝備「破盾震波」護盾', onClick: () => give('shield', ['shield.breakNova']) },
    { title: '裝備「拉扯」抓鉤', onClick: () => give('grapple', ['grapple.yank']) },
    {
      title: '卸下全部模組（放回背包）',
      onClick: () => {
        for (const slot of MODULE_SLOT_IDS) {
          const m = o.modules.modules[slot];
          if (!m) continue;
          if (o.modules.add(m)) o.modules.setModule(slot, null);
        }
      },
    },
    { title: '清除暫時效果', onClick: () => gear.resetEffects() },
  ]);
  o.game.addSystem({
    name: 'gearMonitor',
    order: SystemOrder.debug,
    update() {
      if (!o.panel.isOpen) return;
      monitor.modules = MODULE_SLOT_IDS.map((s) => `${MODULE_TYPES[s].name}：${o.modules.modules[s]?.name ?? '—'}`).join('／');
      monitor.buffs = gear.activeBuffs.join('、') || '—';
      monitor.cache = `命中 ${stats.counters.hits}・重算 ${stats.counters.misses}・版本 ${stats.revision}`;
      const lines: string[] = [];
      for (const key of PLAYER_STAT_IDS) {
        const b = stats.breakdown(key);
        if (Math.abs(b.final - b.base) < 1e-9) continue;
        lines.push(`${PLAYER_STAT_INFO[key].label}：${fmt(b.base)} → ${fmt(b.final)}`);
      }
      monitor.stats = lines.join('；') || '—';
    },
  });

  return {
    gear,
    preview: (slot: ModuleSlotId, item: ModuleItem | null) => previewModuleSwap(stats, slot, item),
    give,
    /** 模組生成器（#debug 與瀏覽器檢查用）。 */
    generateModule,
  };
}

const fmt = (v: number): string => (Number.isInteger(v) ? String(v) : v.toFixed(2));

export type GearHandles = ReturnType<typeof setupGear>;
