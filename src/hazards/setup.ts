// 房間機關的組裝（M5-04a）：關卡載入時讀取 iceZones／vents，接上玩家的冰面查詢、噴口的傷害、預警外觀、音效與調參面板。
import type * as THREE from 'three';
import type { TelegraphHook } from '@/ai/EnemyManager';
import type { Damageable } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import type { Game } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import type { VfxSystem } from '@/fx/vfx/VfxSystem';
import { ICE_PANEL, IceField, type IceConfig } from '@/hazards/IceField';
import type { HazardSource } from '@/hazards/roomHazards';
import { VENT_PANEL, VentSystem, type VentPlayer } from '@/hazards/VentSystem';
import { VentVisuals } from '@/hazards/VentVisuals';
import type { Vec3Like } from '@/physics/Physics';

export interface HazardSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  scene: THREE.Scene;
  materials: { material(id: string, owner?: string): THREE.Material; releaseOwner(owner: string): number };
  vfx: Pick<VfxSystem, 'play'>;
  player: {
    readonly enabled: boolean;
    readonly position: Vec3Like;
    readonly height: number;
    readonly config: { readonly radius: number };
    iceQuery: ((x: number, y: number, z: number) => IceConfig | null) | null;
  };
  health: Damageable;
  /** 目前關卡的資料（沒有機關時欄位省略）。 */
  levelData: () => unknown;
  telegraphHooks: TelegraphHook[];
  play: (id: string, at: Readonly<Vec3Like>) => void;
}

export function setupHazards(o: HazardSetupOptions): { ice: IceField; vents: VentSystem } {
  const ice = new IceField();
  const port = { feet: o.player.position, radius: 0.35, height: 1.8, target: o.health as Damageable | null };
  const vents = new VentSystem({
    bus: o.bus,
    getPlayer: (): VentPlayer | null => {
      if (!o.player.enabled) return null;
      port.radius = o.player.config.radius;
      port.height = o.player.height;
      return port;
    },
    onStage: (stage, at) => o.play(stage === 'warn' ? 'hazard.ventWarn' : 'hazard.ventJet', at),
  });
  const sync = (): void => {
    const d = (o.levelData() ?? {}) as HazardSource;
    ice.zones = d.iceZones ?? [];
    vents.setVents(d.vents ?? []);
  };
  o.player.iceQuery = (x, y, z) => (ice.zones.length > 0 && ice.at(x, y, z) ? ice.config : null);
  o.bus.on('level:loaded', sync);
  o.bus.on('level:unloaded', () => {
    ice.zones = [];
    vents.setVents([]);
  });
  sync();
  o.game.addSystem(vents);
  const visuals = new VentVisuals(vents, { material: (id, owner) => o.materials.material(id, owner), release: (owner) => void o.materials.releaseOwner(owner), play: (id, p) => o.vfx.play(id, p) });
  o.scene.add(visuals.root);
  o.game.addSystem({ name: 'ventVisuals', order: 905, render: () => visuals.render() });
  o.telegraphHooks.push((tg, time) => vents.telegraph(tg, time));
  o.panel.bindConfig('冷卻核心/結冰地面', ice.config, ICE_PANEL, { expanded: false });
  o.panel.bindConfig('冷卻核心/液氮噴口', vents.config, VENT_PANEL, { expanded: false });
  return { ice, vents };
}