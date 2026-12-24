// M7-10 冷卻核心的冰封陵寢：29 間都有自己的主角、門框、長明燈，看板 ≤ 1 面；冰面的鑲邊貼齊判定範圍；抬棺隊伍往出口走（鏡像也一樣）；
// 噴口的閥門與噴流、空氣效果。放置規則與鏡像的格式檢查在 decor-rules.test.ts，工具箱本身在 vfx.test.ts。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ColdAir, COLD_AIR_CONFIG, fogSpots } from '@/fx/ColdAir';
import { COLD_AIR_RECIPES, FOG_MAX_HEIGHT, FOG_SCALE } from '@/fx/recipes/coldAir';
import { VENT_JETS, ventJetId } from '@/fx/recipes/vents';
import type { VfxHandle } from '@/fx/vfx/VfxSystem';
import { VENT_CONFIG, VentSystem } from '@/hazards/VentSystem';
import { VentVisuals, valveOpen } from '@/hazards/VentVisuals';
import type { VentMarker } from '@/hazards/roomHazards';
import { LEVEL_MATERIALS } from '@/world/MaterialDefs';
import { ALL_ROOM_IDS, buildBiomeRoom } from '@/world/rooms/biomeRooms';
import { COOL_LOOKS } from '@/world/rooms/coolantCore/looks';
import { mirrorModule } from '@/world/rooms/mirror';
import { ruinPiece } from '@/world/ruins/catalog';

const COOL = ALL_ROOM_IDS.filter((id) => id.startsWith('cool-'));
const rooms = COOL.map((id) => buildBiomeRoom(id));

describe('冷卻核心 29 間', () => {
  it('每間都有登記外觀，而且真的長出裝飾；主角的設定不重複', () => {
    expect(COOL).toHaveLength(29);
    const heroes = new Set<string>();
    for (const r of rooms) {
      const look = COOL_LOOKS[r.id.replace('cool-', '')];
      expect(look, r.id).toBeDefined();
      expect(r.decor!.length, r.id).toBeGreaterThan(30);
      heroes.add(String(look!.hero));
    }
    expect(heroes.size).toBe(29);
  });

  it('每扇門都有石造門框；長明燈每間 4–10 盞；看板最多一面，內容不是房間名稱', () => {
    for (const r of rooms) {
      for (const c of r.connectors) expect(r.decor!.filter((d) => d.kind === 'portal' && Math.hypot(d.pos[0] - c.pos[0], d.pos[1] - c.pos[1], d.pos[2] - c.pos[2]) < 1.3).length, `${r.id} ${c.id}`).toBe(1);
      const lamps = r.decor!.filter((d) => d.kind === 'tombLamp').length;
      expect(lamps, r.id).toBeGreaterThanOrEqual(4);
      expect(lamps, r.id).toBeLessThanOrEqual(10);
      expect(r.labels.length, r.id).toBeLessThanOrEqual(1);
      for (const l of r.labels) expect(l.text, r.id).not.toContain(r.name);
    }
    const signs = rooms.flatMap((r) => r.labels.map((l) => l.text));
    expect(new Set(signs).size).toBe(signs.length);
  });

  it('會滑的冰：每塊 iceZone 剛好一圈鑲邊，外緣相差 ≤ 0.1 m；沒有冰面的地方沒有鑲邊', () => {
    for (const r of rooms) {
      const zones = r.iceZones ?? [];
      const floors = r.decor!.filter((d) => d.kind === 'iceFloor');
      expect(floors.length, r.id).toBe(zones.length);
      for (const z of zones) {
        const d = floors.find((f) => Math.hypot(f.pos[0] - z.pos[0], f.pos[2] - z.pos[2]) < 0.01)!;
        expect(d, `${r.id} ${z.id}`).toBeDefined();
        const parts = ruinPiece(d, { detail: 1, density: 1 }, 'coolantCore').parts;
        for (const a of [0, 2] as const) {
          const q = parts.flatMap((p) => Array.from(p.position).filter((_, i) => i % 3 === a));
          expect(Math.abs(q.reduce((m, v) => Math.max(m, v), -Infinity) - z.size[a] / 2), z.id).toBeLessThanOrEqual(0.1);
          expect(Math.abs(q.reduce((m, v) => Math.min(m, v), Infinity) + z.size[a] / 2), z.id).toBeLessThanOrEqual(0.1);
        }
      }
    }
  });

  it('每個噴口一個石造獸口，中心對齊；噴流的長度和配方相差 ≤ 0.25 倍口徑', () => {
    for (const r of rooms) {
      const maws = r.decor!.filter((d) => d.kind === 'maw');
      expect(maws.length, r.id).toBe((r.vents ?? []).length);
      for (const v of r.vents ?? []) {
        const off = (p: readonly number[]): number => Math.hypot(...[0, 1, 2].filter((i) => Math.abs(v.dir[i]!) < 0.5).map((i) => p[i]! - v.pos[i]!));
        expect(maws.some((m) => off(m.pos) < 0.02), `${r.id} ${v.id}`).toBe(true);
        const ratio = v.length / v.radius;
        expect(Math.min(...VENT_JETS.map((h) => Math.abs(h - ratio))), `${r.id} ${v.id} ${ratio}`).toBeLessThanOrEqual(0.25);
      }
    }
  });

  it('抬棺隊伍朝主出口（北）走；鏡像後仍然朝北', () => {
    const gallery = buildBiomeRoom('cool-gallery');
    for (const r of [gallery, mirrorModule(gallery)]) {
      const d = r.decor!.find((x) => x.kind === 'cortege')!;
      const yaw = ((d.rot?.[1] ?? 0) * Math.PI) / 180;
      // 構件的 +x 轉到世界的 z 分量 = −sin(yaw)；鏡像的構件再左右對調一次。
      const z = -Math.sin(yaw) * (d.params!.dir as number) * (d.mirror ? -1 : 1);
      expect(z, d.mirror ? '鏡像' : '原版').toBeLessThan(-0.9);
    }
  });

  it('重複建立結果相同', () => {
    for (const id of ['cool-reactor', 'cool-coil', 'cool-islands']) expect(buildBiomeRoom(id).decor, id).toEqual(buildBiomeRoom(id).decor);
  });

  it('陵寢的牆與地板維持原本的玩法旗標', () => {
    for (const [now, was] of [['tombWall', 'coolWall'], ['tombRun', 'coolRunWall'], ['tombDeck', 'coolDeck'], ['tombGrate', 'coolGlass'], ['tombRail', 'coolTrim']] as const) {
      const [a, b] = [LEVEL_MATERIALS[now], LEVEL_MATERIALS[was]] as { surface: string; wallRunnable?: boolean; grappleable?: boolean }[];
      expect([a!.surface, a!.wallRunnable ?? true, a!.grappleable ?? true], now).toEqual([b!.surface, b!.wallRunnable ?? true, b!.grappleable ?? true]);
    }
  });
});

describe('噴口的外觀', () => {
  it('閥門：靜止閉合、預警只鬆開一條縫、噴發全開', () => {
    expect(valveOpen({ stage: 'idle', progress: 0.5 })).toBe(0);
    for (let p = 0; p <= 1; p += 0.05) expect(valveOpen({ stage: 'warn', progress: p })).toBeLessThanOrEqual(0.21);
    expect(valveOpen({ stage: 'active', progress: 0.5 })).toBe(1);
  });

  it('預警時冒霧、噴發時播放噴流（半徑 = 判定半徑）、結束就停；換關卡全部釋放', () => {
    const vent: VentMarker = { id: 'v', pos: [0, 0, 0], dir: [0, 1, 0], length: 5, radius: 1.3, phase: 0 };
    const sys = new VentSystem({ getPlayer: () => ({ feet: { x: 6, y: 0, z: 0 }, radius: 0.35, height: 1.8, target: null }), config: { ...VENT_CONFIG } });
    const log: string[] = [];
    let released = 0;
    const visuals = new VentVisuals(sys, {
      material: () => new THREE.MeshBasicMaterial(),
      release: () => released++,
      play: (id, o) => {
        log.push(`${id} ${o.radius ?? o.scale}`);
        return { stop: () => log.push(`stop ${id}`) } as unknown as VfxHandle;
      },
    });
    sys.setVents([vent]);
    for (let t = 0; t < 6; t += 1 / 60) {
      sys.fixedUpdate(1 / 60);
      visuals.render();
    }
    expect(log).toEqual(['hazard.vent.breath 1.3', `${ventJetId(5 / 1.3)} 1.3`, `stop ${ventJetId(5 / 1.3)}`]);
    expect(visuals.root.children).toHaveLength(1);
    sys.setVents([]);
    visuals.render();
    expect(visuals.root.children).toHaveLength(0);
    expect(released).toBe(1);
  });
});

describe('空氣效果', () => {
  it('冷霧的頂端 ≤ 0.6 m，全部是 P3、不發光', () => {
    const f = COLD_AIR_RECIPES.find((r) => r.id === 'air.fog')!;
    for (const p of Object.values(f.phases)) for (const l of p!.layers) if ('flipbook' in l) expect((l.size[1] * 1.2 + (l.height?.[1] ?? 0)) * FOG_SCALE).toBeLessThanOrEqual(FOG_MAX_HEIGHT);
    for (const r of COLD_AIR_RECIPES) {
      expect(r.priority, r.id).toBe('P3');
      for (const p of Object.values(r.phases)) for (const l of p!.layers) expect(l.glow ?? 0, r.id).toBe(0);
    }
  });

  it('只跟著最近的幾塊冰；離開冷卻核心就全部停止', () => {
    const zones = rooms.flatMap((r) => r.iceZones ?? []).slice(0, 3);
    expect(fogSpots(zones).length).toBeGreaterThanOrEqual(3);
    const live = new Set<object>();
    const feet = { x: zones[0]!.pos[0], y: 0, z: zones[0]!.pos[2] };
    const air = new ColdAir({
      feet: () => feet,
      mouth: () => null,
      config: { ...COLD_AIR_CONFIG },
      play: () => {
        const h = { get alive(): boolean { return live.has(h); }, stop: () => void live.delete(h) };
        live.add(h);
        return h as unknown as VfxHandle;
      },
    });
    air.setLevel(zones);
    for (let i = 0; i < 30; i++) air.render(0, { dt: 0.1 });
    expect(air.fogCount).toBeGreaterThan(0);
    expect(air.fogCount).toBeLessThanOrEqual(COLD_AIR_CONFIG.fogs);
    expect(live.size).toBe(air.fogCount + 1);
    air.setLevel(null);
    expect(live.size).toBe(0);
    for (let i = 0; i < 10; i++) air.render(0, { dt: 0.1 });
    expect(live.size).toBe(0);
  });
});
