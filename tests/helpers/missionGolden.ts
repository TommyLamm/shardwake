// 任務生成的對照雜湊：[版面, 遭遇與寶箱, 關卡的玩法部分, 競技場的玩法部分]。
// 玩法部分 = 有碰撞的基本體（形狀、位置、旋轉、表面、跑牆與抓鉤旗標）＋ 導航連結、區域、檢查點、墜落區；
// 不含 id、材質 id、無碰撞裝飾與看板，所以只改美術時雜湊不變（M6-03 以改版前的提交 80c8063 核對過）。
import { createHash } from 'node:crypto';
import { LEVEL_MATERIAL_TABLE } from '@/world/MaterialDefs';
import type { Mission } from '@/missions/generator';

type Json = Record<string, unknown>;
const TYPES = new Set(['box', 'ramp', 'cylinder', 'trimesh']);
const r = (v: unknown): unknown => JSON.parse(JSON.stringify(v ?? null));

/** 遞迴取出玩法部分。 */
export function gameplayOnly(v: unknown): unknown {
  if (Array.isArray(v)) {
    return v.filter((x) => !(x && typeof x === 'object' && TYPES.has((x as Json).type as string) && ((x as Json).flags as Json | undefined)?.noCollide)).map(gameplayOnly);
  }
  if (!v || typeof v !== 'object') return v;
  const o = v as Json;
  if (typeof o.material === 'string' && TYPES.has(o.type as string)) {
    const m = LEVEL_MATERIAL_TABLE[o.material];
    const f = (o.flags ?? {}) as Json;
    return [o.type, r(o.pos), r(o.rot ?? [0, 0, 0]), r(o.size), r(o.thickness), r(o.segments), r(o.vertices), r(o.indices), m?.surface, f.wallRunnable ?? m?.wallRunnable ?? null, f.grappleable ?? m?.grappleable ?? null, f.noNav ?? null];
  }
  const out: Json = {};
  for (const [k, x] of Object.entries(o)) if (k !== 'labels') out[k] = gameplayOnly(x);
  return out;
}

export const sha = (x: unknown): string => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);

export const missionHashes = (m: Pick<Mission, 'layout' | 'content' | 'data' | 'arena'>): string[] => [
  sha(m.layout),
  sha(gameplayOnly(m.content)),
  sha(gameplayOnly(m.data)),
  sha(gameplayOnly(m.arena)),
];

/** 固定種子的對照值。M6-03 的版面、內容、競技場與 80c8063 相同；關卡只差封閉門的表面（警示 → 金屬）。 */
export const MISSION_GOLDEN: Readonly<Record<string, Readonly<Record<number, readonly string[]>>>> = {
  skyCity: {
    1: ['2f58baf84fb8f50f', '6ec38080a2187f9c', 'acfe21d062fc364a', '95490e0152872ee4'],
    2: ['bd643dc7530b2596', '286eecceaadf5f2a', 'c11e29b9145b5623', 'd745307724fbd994'],
    7: ['6cb8a1033e7a6054', 'f5d2e2d46146dc3a', 'b4b3471ca914c2fe', '1f9ce4b563e590b9'],
    42: ['54a25f376cee00e9', '23b200330605889d', 'cdfda6cadef5aa12', '8a326fe47b7d49cf'],
    [0x1a2b3c4d]: ['73522c9e17dca97c', 'e9ccfca6a3b5703a', '9dacc935bfc33e3d', '28c5f314a0434da4'],
    [0xdeadbeef]: ['4a4176c2730f9f3b', 'dc54f42ee4c8d8f4', '2130eab574e65489', '4a6e1e7273662e7b'],
  },
  coolantCore: {
    1: ['ec757bd7f919b291', '91de15ff835382fe', 'f87eb32f14b6f527', '2c5ca3c8675ea3e6'],
    2: ['620fd84e59b94bcf', '6f99c262ba8f432b', '0f00063817f6bef6', '4bb0b20f63b2956d'],
    7: ['dd9eb32b7652bf96', '514f330242aefebb', '986ea4379378fd18', '50aba2a597db4d91'],
    42: ['bff8b317414789e8', 'b2f4757ec3a30e09', 'd62cf53235475621', '0b330ea4e12f1067'],
    [0x1a2b3c4d]: ['11dd8ab7f52db89c', '0f5771e67242a9f7', 'e77029734a88b30e', '8dfb57543be19dd2'],
    [0xdeadbeef]: ['d5e91b621aec0eaf', '9682090b6e5c6536', '586a23b9e418eef6', 'acaaa3f0f830a912'],
  },
  forgeWorks: {
    1: ['3e083dd15bbcc21c', '188cdefb60be6d23', '0770e7a1f624c727', '8c385a6ae19da234'],
    2: ['e24fcb8ed13a7095', '66ebb65a63374370', '731eca70c70411e2', 'ae0b49ef98bb1623'],
    7: ['dcf9742d272fd186', '4921ff185d569e2d', '4d49c6da1599b4dd', 'a388f8458df9767a'],
    42: ['5d6acafb72d583a7', 'c65aacd9b37088c7', '85ece55adea9c843', 'a1246f03e1f80ece'],
    [0x1a2b3c4d]: ['569237ae26c06552', '7ef0e06ff345ea17', '9deb0a744587104b', 'd7ce493f0bc0e550'],
    [0xdeadbeef]: ['99b63edd3e9e6193', '35bcaced85c8807b', '52b0562181070a56', 'b420fc68d6a569b0'],
  },
  domeGarden: {
    1: ['27b0e85b668777f6', '6e1cb1e96eae7f96', 'a69a0605ee00b8bf', 'b8ff43824a16c237'],
    2: ['fda949634763ae67', '4f0220de36150a08', '61971317555c5699', '6d237b2b0d36857e'],
    7: ['62361f1683a252b1', '187efa63060bc2aa', '3295ccf61c44db39', 'e42e9627596d7a89'],
    42: ['07d8449cb5e6c5a6', 'ee307bcd69a4e90a', 'c9af194edf0c5caf', '44e2e74741062283'],
    [0x1a2b3c4d]: ['73b596e964e61fca', 'a1231398da666042', 'abcaabfe1e99e78b', '70d6460028fa6190'],
    [0xdeadbeef]: ['4ff9f333c51f602f', '932f840ca8b3adc4', 'ba06810e23775074', '44d14d6b06d14770'],
  },
};

/** 房間模組的玩法部分。 */
export const ROOM_GOLDEN = { skyCity: 'a2516cdc048c4d58', coolantCore: '8ecf4aa073fb3cf7' } as const;
