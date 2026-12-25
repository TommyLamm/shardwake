// 熔爐機關的組裝（M5-04b）：關卡載入時讀取 moltenZones／belts／presses，接上玩家的輸送帶查詢、傷害、預警外觀、音效與調參面板。
import type * as THREE from 'three';
import type { TelegraphHook } from '@/ai/EnemyManager';
import type { Damageable } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { Game } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import { BELT_PANEL, ForgeHazards, MOLTEN_PANEL, PRESS_PANEL, type HazardFeet } from '@/hazards/ForgeHazards';
import type { ForgeHazardSource } from '@/hazards/forgeMarkers';
import { ForgeHazardVisuals } from '@/hazards/ForgeVisuals';
import type { Physics, Vec3Like } from '@/physics/Physics';

export interface ForgeHazardSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  physics: Physics;
  scene: THREE.Scene;
  materials: { material(id: string, owner?: string): THREE.Material; releaseOwner(owner: string): number; readonly uvTileMeters: number };
  player: {
    readonly enabled: boolean;
    readonly position: Vec3Like;
    readonly height: number;
    readonly grounded: boolean;
    readonly config: { readonly radius: number };
    beltQuery: ((x: number, y: number, z: number) => { x: number; z: number } | null) | null;
  };
  health: Damageable;
  /** 目前關卡的資料（沒有機關時欄位省略）。 */
  levelData: () => unknown;
  telegraphHooks: TelegraphHook[];
  play: (id: string, at: Readonly<Vec3Like>) => void;
  /** 鍛錘砸到底時揚起的塵（M7-11；裝飾）。 */
  slam?: (at: Readonly<Vec3Like>, size: number) => void;
}

const CUES = { pressWarn: 'hazard.pressWarn', pressSlam: 'hazard.pressSlam', molten: 'hazard.molten' } as const;

export function setupForgeHazards(o: ForgeHazardSetupOptions): ForgeHazards {
  const port = { feet: o.player.position, radius: 0.35, height: 1.8, grounded: false, target: o.health as Damageable | null };
  const sys = new ForgeHazards({
    bus: o.bus,
    physics: o.physics,
    getPlayer: (): HazardFeet | null => {
      if (!o.player.enabled) return null;
      port.radius = o.player.config.radius;
      port.height = o.player.height;
      port.grounded = o.player.grounded;
      return port;
    },
    onCue: (cue, at) => o.play(CUES[cue], at),
  });
  const visuals = new ForgeHazardVisuals(sys, { material: (id, owner) => o.materials.material(id, owner), release: (owner) => void o.materials.releaseOwner(owner), uvTileMeters: o.materials.uvTileMeters, ...(o.slam ? { slam: o.slam } : {}) });
  o.scene.add(visuals.root);
  o.player.beltQuery = (x, y, z) => (sys.belts.length > 0 ? sys.beltAt(x, y, z) : null);
  const sync = (): void => sys.setSource((o.levelData() ?? {}) as ForgeHazardSource);
  o.bus.on('level:loaded', sync);
  o.bus.on('level:unloaded', () => sys.setSource({}));
  sync();
  o.game.addSystem(sys);
  o.game.addSystem({ name: 'forgeHazardVisuals', order: 905, render: (alpha, frame) => visuals.render(alpha, frame.dt) });
  o.telegraphHooks.push((tg, time) => sys.telegraph(tg, time));
  o.panel.bindConfig('熔爐工區/熔融地面', sys.molten, MOLTEN_PANEL, { expanded: false });
  o.panel.bindConfig('熔爐工區/輸送帶', sys.belt, BELT_PANEL, { expanded: false });
  o.panel.bindConfig('熔爐工區/液壓機', sys.press, PRESS_PANEL, { expanded: false });
  return sys;
}
