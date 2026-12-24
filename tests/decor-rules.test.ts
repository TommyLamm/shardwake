// M7-04 裝飾放置規則（ruins/rules.ts）：七條規則各有一個通過與一個違規的案例，再加上任務拼裝、玩法雜湊與所有正式房間的檢查。
import { describe, expect, it } from 'vitest';
import { generateMission } from '@/missions/generator';
import type { DecorItem, Vec3Tuple } from '@/world/LevelData';
import { ALL_ROOM_IDS, buildBiomeRoom } from '@/world/rooms/biomeRooms';
import { placeRoom, roomPreviewData, validateRoomModule, type RoomModule } from '@/world/rooms/RoomFormat';
import { mirrorModule } from '@/world/rooms/mirror';
import { RoomKit } from '@/world/rooms/RoomKit';
import { ruinPiece } from '@/world/ruins/catalog';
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
    expect(check((k) => k.onWall('blindArch', 'W', 0, 1.5, { width: 6 })).join()).toContain('可跑的牆面');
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
  });

  it('任務資料：這一版正式房間沒有裝飾，欄位不存在', () => {
    expect(generateMission(7, { backdrop: false }).data.decor).toBeUndefined();
  });
});
