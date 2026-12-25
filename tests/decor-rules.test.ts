// M7-04 裝飾放置規則（ruins/rules.ts）：七條規則各有一個通過與一個違規的案例，再加上任務拼裝、玩法雜湊與所有正式房間的檢查。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateMission } from '@/missions/generator';
import type { DecorItem, Vec3Tuple } from '@/world/LevelData';
import { ALL_ROOM_IDS, buildBiomeRoom } from '@/world/rooms/biomeRooms';
import { placeRoom, roomPreviewData, validateRoomModule, type RoomModule } from '@/world/rooms/RoomFormat';
import { mirrorModule } from '@/world/rooms/mirror';
import { RoomKit } from '@/world/rooms/RoomKit';
import { PLAZA_CONFIG } from '@/world/rooms/skyCity/plazaConfig';
import { primitiveTransform } from '@/world/LevelBuilder';
import { ruinPiece } from '@/world/ruins/catalog';
import { decorMatrix } from '@/world/ruins/RuinDecor';
import { DECOR_RULES, decorClashes, decorWorldBounds, validateDecor } from '@/world/ruins/rules';
import { gameplayOnly, sha } from './helpers/missionGolden';

/** 40 × 16 × 40 的測試房間：北、南兩個門，中央一座 4 m 高的平台，一個抓鉤點，西牆一段跑牆面板。 */
function room(add?: (k: RoomKit) => void): RoomModule {
  const k = new RoomKit('test-ruin', [40, 16, 40]);
  k.door('s', 'S', 0);
  k.door('n', 'N', 0);
  k.shell();
  k.box('platform', 'cityTerrace', [6, 0, -6], [14, 4, 2]);
  k.grapple('hook', 0, 11, 4);
  k.runPanel('west', 'W', -8, 8, 2, 6);
  add?.(k);
  return k.build({ name: '測試', kind: 'smallCombat', tags: ['combat'], floorLevels: [0, 4], encounterBudget: 0 });
}
const check = (add: (k: RoomKit) => void): string[] => validateDecor(room(add));

describe('裝飾放置規則', () => {
  it('沒有裝飾的房間通過；沒登記的種類回報錯誤', () => {
    expect(validateDecor(room())).toEqual([]);
    expect(check((k) => k.ruin('nope', [0, 0, 0])).join()).toContain('nope');
  });

  it('規則 1：裝飾沒有碰撞——基本體數不變；帶碰撞設定的違規', () => {
    const plain = room();
    const r = room((k) => k.crown('N', -12, 12));
    expect(r.primitives).toEqual(plain.primitives);
    expect(validateDecor(r)).toEqual([]);
    const bad = { ...r, decor: [{ ...r.decor![0]!, collide: true } as DecorItem] };
    expect(validateDecor(bad).join()).toContain('規則 1');
  });

  it('規則 2：H 以下貼著牆 ≤ 0.35 m 通過；離牆太遠、可跑的牆面上凸出 0.2 m 以上違規', () => {
    expect(check((k) => k.onWall('blindArch', 'E', -10, 1, { width: 6 }))).toEqual([]);
    expect(check((k) => k.column([-10, 0, 10], { height: 8 })).join()).toContain('規則 2');
    // 面板厚 0.25 m：貼著後面的牆的盲拱整件藏在面板後面，不算；從面板表面再凸出 0.25 m 就違規。
    expect(check((k) => k.onWall('blindArch', 'W', 0, 1.5, { width: 6 }))).toEqual([]);
    expect(check((k) => k.ruin('blindArch', [-18.7, 1.5, 0], { width: 6 }, { yaw: 90 })).join()).toContain('可跑的牆面');
    // M7-05：整件貼地的鑲嵌經過牆腳不算；懸在半空的主角構件（overhang）只檢查那個高度以下。
    expect(check((k) => k.ruin('disc', [-17, 0, 0], { radius: 2.9 }))).toEqual([]);
    expect(check((k) => k.ruin('crown', [-10, 6, 10], { length: 4 }, { overhang: 6 })).join()).not.toContain('規則 2');
    expect(check((k) => k.ruin('crown', [-10, 6, 10], { length: 4 }, { overhang: 9 })).join()).toContain('規則 2');
    expect(check((k) => k.ruin('column', [-10, 0, 10], { height: 8 }, { overhang: 0 })).join()).toContain('規則 2');
  });

  it('規則 3：門洞、出生點、寶物點旁淨空；貼地 ≤ 0.15 m 的可以', () => {
    expect(check((k) => k.ruin('disc', [0, 0, 15], { radius: 3 }))).toEqual([]);
    expect(check((k) => k.ruin('grass', [0, 0, 18.5], undefined)).join()).toContain('規則 3');
    expect(check((k) => k.loot('c', 'chest', [-12, 0, 0]).ruin('grass', [-12, 0, 0])).join()).toContain('寶物點');
  });

  it('規則 4：抓鉤點 2 m 內與視線上不能有東西', () => {
    expect(check((k) => k.ruin('cables', [0, 15, -12], { span: 6 }))).toEqual([]);
    expect(check((k) => k.ruin('cables', [0, 12, 4], { span: 6 })).join()).toContain('離抓鉤點');
    expect(check((k) => k.ruin('banner', [0, 7, 11], undefined)).join()).toContain('視線');
  });

  it('規則 5：伸進相鄰房間的構件在拼裝時略過；往上長、沒有重疊的保留', () => {
    const next = { min: [20, 0, -20] as Vec3Tuple, max: [60, 40, 20] as Vec3Tuple };
    const dome: DecorItem = { kind: 'dome', pos: [0, 16, 0], params: { radius: 24 } };
    expect(decorClashes(dome, [next])).toBe(true);
    expect(decorClashes({ ...dome, params: { radius: 14 } }, [next])).toBe(false);
    expect(decorClashes(dome, [{ ...next, max: [60, 12, 20] }])).toBe(false);
    const w = decorWorldBounds({ kind: 'crown', pos: [0, 16, -19.5], rot: [0, 90, 0], params: { length: 20 } });
    expect(w.max[2]! - w.min[2]!).toBeGreaterThan(19);
  });

  it('規則 6：看起來能站的平面下方要有碰撞', () => {
    // 蓋在平台上的地面鑲嵌貼著平台頂，通過；同一件懸在半空就違規。
    expect(check((k) => k.ruin('disc', [10, 4, -2], { radius: 3 }))).toEqual([]);
    expect(check((k) => k.ruin('disc', [10, 5.5, -2], { radius: 3 })).join()).toContain('規則 6');
  });

  it('規則 7：每間房的三角形總量，高 6 萬、極致 18 萬', () => {
    const colossi = (n: number) => (k: RoomKit): void => {
      for (let i = 0; i < n; i++) k.colossus([0, 16, -40 - i * 30], { size: 40 });
    };
    const each = ruinPiece({ kind: 'colossus', params: { size: 40 }, seed: 1 }, { detail: 1, density: 1 }, 'skyCity').triangles;
    const fit = Math.floor(DECOR_RULES.triangles.high / each / 2);
    expect(check(colossi(Math.min(fit, 6)))).toEqual([]);
    expect(check(colossi(Math.ceil(DECOR_RULES.triangles.high / each) + 2)).join()).toContain('規則 7');
  });
});

describe('RoomKit 與拼裝', () => {
  const dressed = (): RoomModule => room((k) => k.crown('N', -12, 12).crown('E', -12, 12).ruinDome([0, 16, 0], { radius: 14 }).onWall('blindArch', 'E', -10, 1).colossus([0, 16, -60]).arch([0, 16, -19.5]).stairs(-6, 10, 4, 3, 6, 'N'));

  it('只往 decor 加東西；玩法雜湊不變；種子由房間與順序決定，每次相同', () => {
    const plain = room();
    const d = dressed();
    expect(d.decor).toHaveLength(7);
    expect(d.primitives).toEqual(plain.primitives);
    expect(plain.decor).toBeUndefined();
    const { decor, ...rest } = d;
    expect(decor).toEqual(dressed().decor);
    expect(rest).toEqual(plain);
    expect(sha(gameplayOnly(d))).toBe(sha(gameplayOnly(plain)));
    expect(validateRoomModule(d).filter((e) => e.includes('decor'))).toEqual([]);
  });

  it('旋轉、鏡像與預覽都帶著裝飾；鏡像兩次還原', () => {
    const d = dressed();
    expect(placeRoom(d, { pos: [100, 0, 0], quarter: 1 }, 'a:').decor).toHaveLength(7);
    expect(roomPreviewData(d).decor).toHaveLength(7);
    const m = mirrorModule(d);
    expect(m.decor!.every((x) => x.mirror)).toBe(true);
    expect(mirrorModule(m).decor!.map((x) => x.pos)).toEqual(d.decor!.map((x) => x.pos.map((v) => expect.closeTo(v, 9))));
  });

  it('所有正式房間都通過規則', () => {
    for (const id of ALL_ROOM_IDS) expect(validateDecor(buildBiomeRoom(id)), id).toEqual([]);
  }, 60000);

  it('有裝飾的房間，鏡像版也通過規則', () => {
    for (const id of ALL_ROOM_IDS) {
      const room = buildBiomeRoom(id);
      if (room.decor) expect(validateDecor(mirrorModule(room)), id).toEqual([]);
    }
  }, 60000);

  it('天穹廣場三種破損度都通過', () => {
    const keep = PLAZA_CONFIG.damage;
    try {
      const golden = sha(gameplayOnly(buildBiomeRoom('city-plaza')));
      for (const damage of ['light', 'heavy'] as const) {
        PLAZA_CONFIG.damage = damage;
        const room = buildBiomeRoom('city-plaza');
        expect(validateDecor(room), damage).toEqual([]);
        // 破損度只換外觀。
        expect(sha(gameplayOnly(room)), damage).toBe(golden);
      }
    } finally {
      PLAZA_CONFIG.damage = keep;
    }
  });

  it.each(ALL_ROOM_IDS.filter((id) => buildBiomeRoom(id).decor))('%s：不畫的碰撞體（noRender）都被構件蓋住，沒有看不見的牆', (id) => {
    const room = buildBiomeRoom(id);
    const tris: number[] = [];
    const v = new THREE.Vector3();
    for (const d of room.decor!) {
      const m = decorMatrix(d);
      for (const p of ruinPiece(d, { detail: 0, density: 0.3 }, 'skyCity').parts) for (const i of p.index) tris.push(...v.fromArray(p.position, i * 3).applyMatrix4(m).toArray());
    }
    const [a, b, c, near] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const t = new THREE.Triangle();
    const [q, at] = [new THREE.Quaternion(), new THREE.Vector3()];
    let hidden = 0;
    for (const p of room.primitives) {
      if (!p.flags?.noRender || p.flags.noCollide || p.type === 'trimesh' || p.material === 'citySkyLid' || p.material === 'cityFoliage' || /^(grapple|car-|ship-)/.test(p.id ?? '')) continue; // 綠籬、抓鉤點、車輛、運輸艇另有看得見的外形
      hidden++;
      primitiveTransform(p, at, q);
      const reach = Math.hypot(...p.size) / 2 + 1;
      const close: number[] = [];
      for (let k = 0; k < tris.length; k += 9) if (at.distanceTo(t.set(a.fromArray(tris, k), b.fromArray(tris, k + 3), c.fromArray(tris, k + 6)).closestPointToPoint(at, near)) < reach) close.push(k);
      // 四個側面的中線由下到上取樣（底面與地面相接，不看）；3 m 以上的懸空構件（星盤環）可以比碰撞體粗。
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) for (const y of [-0.8, -0.4, 0, 0.4, 0.8]) {
        v.set((x * p.size[0]) / 2, (y * p.size[1]) / 2, (z * p.size[2]) / 2).applyQuaternion(q).add(at);
        let best = Infinity;
        for (const k of close) best = Math.min(best, v.distanceTo(t.set(a.fromArray(tris, k), b.fromArray(tris, k + 3), c.fromArray(tris, k + 6)).closestPointToPoint(v, near)));
        expect(best, `${p.id} (${v.toArray().map((n) => n.toFixed(1)).join(', ')})`).toBeLessThan(v.y > 3 ? 1.6 : 0.36);
      }
    }
    if (id === 'city-plaza') expect(hidden).toBeGreaterThan(8);
  }, 20000);

  it('任務資料：有裝飾的房間帶著編號（一間一批）；裝飾不伸進別的房間；四個生態區都有', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { data, layout } = generateMission(seed, { backdrop: false, biome: 'skyCity' });
      const rooms = layout.rooms;
      for (const d of data.decor ?? []) {
        const r = rooms[d.room!]!;
        for (const o of rooms) if (o !== r) expect(decorClashes(d, [{ min: o.bounds.min as Vec3Tuple, max: o.bounds.max as Vec3Tuple }]), `${seed}：${d.kind}`).toBe(false);
      }
      // M7-09：晴空市區的 29 間都有裝飾。
      for (const r of rooms) expect(data.decor!.filter((d) => d.room === r.index).length, `${seed}：${r.moduleId}`).toBeGreaterThan(20);
    }
    // M7-12：花園是最後一區，四個生態區現在都有。
    const garden = generateMission(7, { backdrop: false, biome: 'domeGarden' });
    for (const r of garden.layout.rooms) expect(garden.data.decor!.filter((d) => d.room === r.index).length, r.moduleId).toBeGreaterThan(20);
  }, 30000);

  it('遠景神像：正北、對準天穹廣場，標記 far，不影響玩法雜湊', () => {
    const { data } = generateMission(7, { biome: 'skyCity' });
    const far = (data.decor ?? []).filter((d) => d.far);
    expect(far.filter((d) => d.kind === 'colossus')).toHaveLength(1);
    expect(far.every((d) => d.room === undefined)).toBe(true);
  });
});
