// 錨點站與訓練場的外觀規則（M7-13）：窗櫺、淨空、任務終端的星圖、進度可見、時段、試煉場與識別教學、舊發光材質。
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BossRecords } from '@/boss/records';
import { BIOME_BOSSES } from '@/boss/bosses';
import { ROLE_PALETTE, ROLES, RESPONSES } from '@/fx/language/VisualLanguage';
import { VFX_RECIPES } from '@/fx/recipes';
import { HubDecor, stashLampsLit } from '@/hub/HubDecor';
import { STAR_MAP, STAR_MAP_BIOMES, StarMap, wardenPoints } from '@/hub/StarMap';
import { lessonText, TrainingLessons, TRAINING_LESSON_CONFIG } from '@/tools/TrainingLessons';
import { GLOW_MATERIAL_IDS_LEGACY, LEVEL_MATERIALS } from '@/world/MaterialDefs';
import { createHubData, HUB_LAYOUT } from '@/world/levels/Hub';
import { hubDecor, HUB_RELICS } from '@/world/levels/HubDressing';
import { createTrainingGroundData } from '@/world/levels/TrainingGround';
import { trainingDecor, TRAINING_LESSONS } from '@/world/levels/TrainingDressing';
import { STATION_LOOK } from '@/world/LookProfile';
import { STATION_LOOKS, stationLook } from '@/world/looks/stationLook';
import { decorMatrix } from '@/world/ruins/RuinDecor';
import { buildRuin, ruinBounds } from '@/world/ruins/catalog';
import { bossArenaPrimitives } from '@/world/levels/BossArena';
import { generateMission } from '@/missions/generator';
import { BIOME_IDS } from '@/world/rooms/biomes';
import { levelVista } from '@/world/vista/levels';
import type { DecorItem } from '@/world/LevelData';

const box = (d: DecorItem): THREE.Box3 => {
  const b = ruinBounds(d);
  return new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)).applyMatrix4(decorMatrix(d));
};

describe('錨點站：石造層與生活物件', () => {
  it('觀景窗的窗櫺合計 ≤ 12% 的窗面積', () => {
    const item = hubDecor().find((d) => d.kind === 'windowTracery')!;
    const piece = buildRuin(item, { detail: 2, density: 1 });
    const b = box(item);
    const [w, h] = [b.max.x - b.min.x, b.max.y - b.min.y];
    // 正面投影的面積：只算朝內（+z）的面。
    let area = 0;
    for (const p of piece.parts) for (let i = 0; i < p.index.length; i += 3) {
      const [a, c, e] = [0, 1, 2].map((k) => p.index[i + k]! * 3) as [number, number, number];
      const s = ((p.position[c]! - p.position[a]!) * (p.position[e + 1]! - p.position[a + 1]!) - (p.position[c + 1]! - p.position[a + 1]!) * (p.position[e]! - p.position[a]!)) / 2;
      if (s > 0) area += s;
    }
    expect(area / (w * h)).toBeLessThanOrEqual(0.12);
    expect(area / (w * h)).toBeGreaterThan(0.01);
  });

  it('大廳地面 80% 以上淨空（膝蓋以上的裝飾都在牆邊與迴廊；地面鑲嵌不算）', () => {
    const cells = new Set<string>();
    const H = { x: 16, z0: -16, z1: 33 };
    for (const d of hubDecor()) {
      const b = box(d);
      if (b.max.y < 0.35 || b.min.y > 2.2) continue;
      for (let x = Math.max(-H.x, Math.floor(b.min.x)); x < Math.min(H.x, b.max.x); x++) for (let z = Math.max(H.z0, Math.floor(b.min.z)); z < Math.min(H.z1, b.max.z); z++) cells.add(`${x},${z}`);
    }
    expect(1 - cells.size / (2 * H.x * (H.z1 - H.z0))).toBeGreaterThanOrEqual(0.8);
    expect(HUB_LAYOUT.roofY).toBeGreaterThan(0);
  });

  it('錨點站的程式裡沒有舊的投影顏色', () => {
    const files = [...readdirSync('src/hub').map((f) => `src/hub/${f}`), 'src/world/levels/Hub.ts', 'src/world/levels/HubDressing.ts', 'src/encounters/Terminals.ts'];
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/0x39e6ff|0xff9cf4/i);
  });
});

describe('任務終端的碎晶星圖', () => {
  const material = new THREE.MeshStandardMaterial();

  it('剪影取自巨像：固定、在大小範圍內、四位互不相同', () => {
    const all = STAR_MAP_BIOMES.map((b) => wardenPoints(b, 300));
    expect(wardenPoints('skyCity', 300)).toEqual(all[0]);
    for (const p of all) {
      let [top, reach] = [0, 0];
      for (let i = 0; i < p.length; i += 3) {
        expect(Number.isFinite(p[i]! + p[i + 1]! + p[i + 2]!)).toBe(true);
        top = Math.max(top, p[i + 1]!);
        reach = Math.max(reach, Math.hypot(p[i]!, p[i + 2]!));
      }
      expect(top).toBeLessThanOrEqual(1.0001);
      expect(reach * STAR_MAP.height).toBeLessThanOrEqual(STAR_MAP.reach + 1e-3);
      expect(top).toBeGreaterThan(0.5);
    }
    // 高度分布差很多才認得出來：和別人的平均差距。
    const profile = (p: Float32Array): number[] => {
      const out = new Array<number>(10).fill(0);
      for (let i = 0; i < p.length; i += 3) {
        const k = Math.min(9, Math.max(0, Math.floor(p[i + 1]! * 10)));
        out[k] = Math.max(out[k]!, Math.hypot(p[i]!, p[i + 2]!));
      }
      return out;
    };
    const ps = all.map(profile);
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) expect(ps[a]!.reduce((n, v, i) => n + Math.abs(v - ps[b]![i]!), 0) / 10, `${a}/${b}`).toBeGreaterThan(0.03);
  });

  it('選中的那一簇升起，其他落回插座；換選擇時一升一落；不認得的 id 不改', () => {
    const m = new StarMap(material);
    m.select('forgeWorks', true);
    expect([m.selection, m.rise('forgeWorks'), m.rise('skyCity')]).toEqual(['forgeWorks', 1, 0]);
    m.select('domeGarden');
    m.update(0.1, STAR_MAP.duration / 2);
    expect(m.rise('forgeWorks')).toBeCloseTo(0.5, 5);
    expect(m.rise('domeGarden')).toBeCloseTo(0.5, 5);
    m.update(0.2, STAR_MAP.duration);
    expect([m.rise('forgeWorks'), m.rise('domeGarden')]).toEqual([0, 1]);
    // 低畫質只少畫，不換位置與選擇。
    m.setDetail(true);
    m.update(0.3, 0);
    expect((m.root.children[0] as THREE.InstancedMesh).count).toBe(STAR_MAP.shards * STAR_MAP.lowShare);
    m.select('nowhere');
    expect(m.selection).toBe('domeGarden');
    m.dispose();
  });
});

describe('進度可見', () => {
  it('紀念物：沒有紀錄、挑戰過沒贏、打贏過、讀檔（訪客與儲存不可用都是空紀錄）', () => {
    const decor = new HubDecor();
    const records = new BossRecords();
    const show = (): string[] => {
      decor.setRelics((b) => (records.peek(BIOME_BOSSES[b]?.id ?? '')?.kills ?? 0) > 0);
      return decor.relicsShown;
    };
    expect(HUB_RELICS.map((r) => r.biome).sort()).toEqual(Object.keys(BIOME_BOSSES).sort());
    expect(show()).toEqual([]);
    records.attempt(BIOME_BOSSES.forgeWorks!.id);
    expect(show()).toEqual([]);
    const saved = JSON.parse(JSON.stringify(records.save())) as Record<string, { kills: number }>;
    saved[BIOME_BOSSES.forgeWorks!.id]!.kills = 1;
    records.load(saved as never);
    expect(show()).toEqual(['forgeWorks']);
    records.load(undefined as never);
    expect(show()).toEqual([]);
    decor.dispose();
  });

  it('倉庫的燈：空的全暗、有東西至少一盞、愈多愈亮、滿了全亮', () => {
    expect([0, 1, 100, 199, 200, 260].map((n) => stashLampsLit(n, 200, 54))).toEqual([0, 1, 27, 54, 54, 54]);
    expect(stashLampsLit(5, 0, 54)).toBe(0);
    const decor = new HubDecor();
    decor.setStash(80, 200);
    expect(decor.lampsLit).toBe(22);
    decor.dispose();
  });

  it('動畫不消耗全域亂數，隱藏時不更新，火花會結束', () => {
    const decor = new HubDecor();
    // 建構時 three.js 會用 Math.random 產生 uuid；之後的每畫面不可以再用。
    const random = vi.spyOn(Math, 'random');
    decor.spark();
    decor.update(1);
    decor.setVisible(true);
    for (let i = 0; i < 120; i++) decor.update(1 / 30);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
    decor.dispose();
  });
});

describe('時段', () => {
  it('第一次 = 正午、成功 = 日出、失敗與放棄 = 黃昏', () => {
    expect([null, 'success', 'failed', 'abandoned'].map((r) => stationLook(r as never))).toEqual(['station', STATION_LOOKS.dawn.id, STATION_LOOKS.dusk.id, STATION_LOOKS.dusk.id]);
  });

  it('只換燈光、天空、大氣與後製：材質、圖樣與基本檔相同（不重新編譯、不重新生成貼圖）', () => {
    for (const p of [STATION_LOOKS.dawn, STATION_LOOKS.dusk]) {
      expect(p.materials).toEqual(STATION_LOOK.materials);
      expect(p.patterns).toEqual(STATION_LOOK.patterns);
      expect(p.sky.planetAzimuth).toBe(STATION_LOOK.sky.planetAzimuth);
      const gap = Math.abs(((p.lighting.sunAzimuth + 180) % 360) - 180);
      expect(gap).toBeGreaterThanOrEqual(30);
      expect(gap).toBeLessThanOrEqual(70);
    }
  });
});

describe('守陵者的試煉場', () => {
  it('四座石門各刻一種動作；跑牆面、滑鏟坡與塔面都有同一種互動刻線', () => {
    const d = trainingDecor();
    expect(d.filter((i) => i.kind === 'trialGate').map((i) => i.params!.icon).sort()).toEqual(['grapple', 'jump', 'run', 'slide']);
    expect(d.filter((i) => i.kind === 'carveLine').length).toBe(2 + 5 + 2);
    expect(d.filter((i) => i.kind === 'hookMark').length).toBeGreaterThanOrEqual(3);
    expect(LEVEL_MATERIALS.interactLine.emissiveRole).toBe('interact');
    expect(LEVEL_MATERIALS.grapple.emissiveRole).toBe('interact');
  });

  it('戰區（AI 測試區）的地面沒有裝飾；遠景的持環者固定在 20 度', () => {
    for (const i of trainingDecor()) {
      const b = box(i);
      const inside = b.max.x > 21 && b.min.x < 79 && b.max.z > -33 && b.min.z < 23 && b.min.y < 4;
      expect(inside, `${i.kind} ${i.pos.join()}`).toBe(false);
    }
    expect(levelVista(createTrainingGroundData())!.heading).toBe(20);
  });

  it('識別教學的說明取自 VisualLanguage；靠近才播放，離開訓練場全部收掉', () => {
    expect(lessonText('threat')).toContain(ROLES.threat.name);
    expect(lessonText('threat')).toContain(RESPONSES.leave.action);
    for (const l of TRAINING_LESSONS) expect(lessonText(l.role)).toContain(ROLES[l.role].motifText);
    const stop = vi.fn();
    const played: string[] = [];
    const messages: string[] = [];
    const player = { x: 0, y: 0, z: 0 };
    let active = true;
    const lessons = new TrainingLessons({ vfx: { play: (id: string) => (played.push(id), { stop } as never) }, scene: new THREE.Group(), active: () => active, player: () => player, message: (m) => messages.push(m) });
    lessons.update(0.1);
    expect([played, lessons.visible]).toEqual([[], false]);
    const weak = TRAINING_LESSONS[2].pos;
    Object.assign(player, { x: weak[0] + 1, z: weak[2] });
    for (let i = 0; i < 5; i++) lessons.update(0.1);
    expect(played.sort()).toEqual(['demo.glyphRing']);
    // 敵方危險圈是真正的預警（M7-19）：位置、半徑與倒數交給預警系統。
    const at = TRAINING_LESSONS.find((l) => l.role === 'threat')!.pos;
    const rings: [number, number, number][] = [];
    const sink = { ground: (c: { x: number; z: number }, r: number, elapsed: number, warn: number) => void rings.push([Math.hypot(c.x - at[0], c.z - at[2]), r, elapsed / warn]) };
    lessons.telegraph(sink);
    expect(rings).toHaveLength(1);
    expect(rings[0]![0]).toBeCloseTo(0, 6);
    expect(rings[0]![1]).toBe(TRAINING_LESSON_CONFIG.radius);
    expect(rings[0]![2]).toBeGreaterThan(0);
    for (const id of played) expect(VFX_RECIPES.some((r) => r.id === id)).toBe(true);
    expect(messages).toEqual([lessonText('weak')]);
    active = false;
    lessons.update(0.1);
    expect([lessons.visible, stop.mock.calls.length]).toEqual([false, 1]);
    lessons.telegraph(sink);
    expect(rings).toHaveLength(1);
    expect(TRAINING_LESSON_CONFIG.hideDistance).toBeGreaterThan(TRAINING_LESSON_CONFIG.showDistance);
    lessons.dispose();
  });
});

describe('舊的發光材質', () => {
  it('錨點站、訓練場、Boss 場與任務地圖都不再使用；教學的顏色跟著角色色', () => {
    const used = (list: readonly { material?: string; id?: string }[]): string[] => list.filter((p) => (GLOW_MATERIAL_IDS_LEGACY as readonly string[]).includes(p.material ?? '')).map((p) => `${p.id}:${p.material}`);
    expect(used(createHubData().primitives)).toEqual([]);
    expect(used(createTrainingGroundData().primitives)).toEqual([]);
    expect(used(bossArenaPrimitives())).toEqual([]);
    for (const biome of BIOME_IDS) for (const seed of [2, 7, 11]) expect(used(generateMission(seed, { biome }).data.primitives), `${biome} ${seed}`).toEqual([]);
    expect(ROLE_PALETTE.colors.interact).toBe(ROLES.interact.color);
  });

  it('隱藏平台：碰撞仍只有 4 × 4 m 的薄板，外觀是裝飾與互動色碎晶', () => {
    const m = generateMission(7, { biome: 'skyCity' });
    for (const h of m.content.hidden) {
      expect(h.primitives.filter((p) => !p.flags?.noCollide)).toHaveLength(1);
      expect(h.primitives.filter((p) => p.material === 'interactLine')).toHaveLength(3);
    }
    expect(m.data.decor!.filter((d) => d.kind === 'hiddenLedge')).toHaveLength(m.content.hidden.length);
  });
});
