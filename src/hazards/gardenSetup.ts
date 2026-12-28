// 穹頂花園機關的組裝（M5-04c）：關卡載入時讀取 vines／sporeClouds／movers，接上玩家（彈射、平台）、孢子傷害、預警外觀、音效與調參面板。
// 關卡沒有移動平台時 player.groundCarrier 是 null：玩家移動的計算與加入這個功能之前完全相同。
import type * as THREE from 'three';
import type { TelegraphHook } from '@/ai/EnemyManager';
import type { Damageable } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game } from '@/core/Game';
import type { DebugPanel } from '@/debug/DebugPanel';
import { drawMover, drawVine } from '@/fx/threat/adapters/hazards';
import type { GardenHazardSource } from '@/hazards/gardenHazards';
import { BUD_CONFIG, BUD_PANEL, GardenHazardVisuals, SPORE_VISUAL_PANEL } from '@/hazards/GardenHazardVisuals';
import { MOVER_PANEL, MoverSystem } from '@/hazards/MoverSystem';
import { SPORE_PANEL, SporeSystem, type SporePlayer } from '@/hazards/SporeSystem';
import { VINE_PANEL, VineSystem, type VinePlayer } from '@/hazards/VineSystem';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { PlayerController } from '@/player/PlayerController';

export interface GardenHazardOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  physics: Physics;
  scene: THREE.Object3D;
  player: VinePlayer & Pick<PlayerController, 'enabled' | 'height' | 'groundCarrier'> & { readonly config: { readonly radius: number } };
  health: Damageable;
  levelData: () => unknown;
  material: (id: string, owner: string) => THREE.Material;
  telegraphHooks: TelegraphHook[];
  play: (id: string, at: Readonly<Vec3Like>) => void;
  /** 特效配方（彈射時的花粉；M7-12）。 */
  effect?: (id: string, at: Readonly<Vec3Like>, radius: number) => void;
  uvTileMeters?: number;
}

export interface GardenHazards {
  vines: VineSystem;
  spores: SporeSystem;
  movers: MoverSystem;
  gardenVisuals: GardenHazardVisuals;
}

export function setupGardenHazards(o: GardenHazardOptions): GardenHazards {
  const movers = new MoverSystem(o.physics);
  const vines: VineSystem = new VineSystem({
    getPlayer: () => (o.player.enabled ? o.player : null),
    onLaunch: (at) => {
      o.play('hazard.vineLaunch', at);
      const pad = vines.last;
      if (!pad) return;
      visuals.launch(pad.id);
      o.effect?.('hazard.vine.pollen', { x: pad.pos[0], y: pad.pos[1], z: pad.pos[2] }, pad.radius);
    },
  });
  const port = { feet: o.player.position as Vec3Like, radius: 0.35, height: 1.8, target: o.health as Damageable | null };
  const spores = new SporeSystem({
    bus: o.bus,
    getPlayer: (): SporePlayer | null => {
      if (!o.player.enabled) return null;
      port.radius = o.player.config.radius;
      port.height = o.player.height;
      return port;
    },
    onStage: (stage, at) => o.play(stage === 'enter' ? 'hazard.sporeEnter' : 'hazard.sporeFull', at),
  });
  const visuals = new GardenHazardVisuals(o.scene, o.material, undefined, o.uvTileMeters);
  const clear = (): void => {
    o.player.groundCarrier = null;
    vines.setVines([]);
    spores.setClouds([]);
    movers.clear();
    visuals.clear();
  };
  const sync = (): void => {
    const d = (o.levelData() ?? {}) as GardenHazardSource & { id?: string };
    clear();
    vines.setVines(d.vines ?? []);
    spores.setClouds(d.sporeClouds ?? []);
    if (d.movers && d.movers.length > 0) {
      movers.setMovers(d.movers);
      o.player.groundCarrier = movers.carrier;
    }
    visuals.rebuild(d.id ?? '', spores.clouds, movers.movers, d.vines ?? []);
  };
  o.bus.on('level:loaded', sync);
  o.bus.on('level:unloaded', clear);
  o.bus.on('level:respawn', () => spores.reset());
  o.bus.on('player:revived', () => spores.reset());
  sync();
  o.game.addSystem(movers);
  o.game.addSystem(vines);
  o.game.addSystem(spores);
  let clock = 0;
  o.game.addSystem({ name: 'garden-visuals', order: SystemOrder.world + 7, update: (dt, frame) => visuals.update(frame.alpha, (clock += dt), dt, o.player.enabled ? o.player.position : null) });
  o.telegraphHooks.push((tg, _time, alpha) => {
    spores.telegraph(tg);
    const p = o.player.position;
    if (vines.config.enabled) for (const v of vines.vines) if (Math.hypot(v.pos[0] - p.x, v.pos[2] - p.z) < tg.style.hazardRange) drawVine(tg, v);
    for (const m of movers.movers) if (Math.hypot(m.current.x - p.x, m.current.z - p.z) < tg.style.hazardRange) drawMover(tg, m, movers.clock, alpha);
  });
  o.panel.bindConfig('穹頂花園/彈射藤蔓', vines.config, VINE_PANEL, { expanded: false });
  o.panel.bindConfig('穹頂花園/花苞外觀', BUD_CONFIG, BUD_PANEL, { expanded: false });
  o.panel.bindConfig('穹頂花園/孢子霧', spores.config, SPORE_PANEL, { expanded: false });
  o.panel.bindConfig('穹頂花園/孢子霧外觀', visuals.config, SPORE_VISUAL_PANEL, { expanded: false });
  o.panel.bindConfig('穹頂花園/移動平台', movers.config, MOVER_PANEL, { expanded: false });
  return { vines, spores, movers, gardenVisuals: visuals };
}
