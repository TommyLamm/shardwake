// 任務生成的對照雜湊：[版面, 遭遇與寶箱, 關卡的玩法部分, 競技場的玩法部分]。
// 玩法部分 = 有碰撞的基本體（形狀、位置、旋轉、表面、跑牆與抓鉤旗標）＋ 導航連結、區域、檢查點、墜落區；
// 不含 id、材質 id、無碰撞裝飾、看板、光束開口與遺跡構件，所以只改美術時雜湊不變（M6-03 以改版前的提交 80c8063 核對過）。
import { createHash } from 'node:crypto';
import { LEVEL_MATERIAL_TABLE } from '@/world/MaterialDefs';
import type { Mission } from '@/missions/generator';

type Json = Record<string, unknown>;
const TYPES = new Set(['box', 'ramp', 'cylinder', 'trimesh']);
const r = (v: unknown): unknown => JSON.parse(JSON.stringify(v ?? null));

/** 純外觀的欄位：看板、光束開口（M7-03）、遺跡構件（M7-04）、遠景與史詩天候（M7-08）。 */
const VISUAL_ONLY = new Set(['labels', 'lightGaps', 'decor', 'vista', 'epic']);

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
  for (const [k, x] of Object.entries(o)) if (!VISUAL_ONLY.has(k)) out[k] = gameplayOnly(x);
  return out;
}

export const sha = (x: unknown): string => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);

export const missionHashes = (m: Pick<Mission, 'layout' | 'content' | 'data' | 'arena'>): string[] => [
  sha(m.layout),
  sha(gameplayOnly(m.content)),
  sha(gameplayOnly(m.data)),
  sha(gameplayOnly(m.arena)),
];

/** 固定種子的對照值。M6-04 起版面改為同房型不重複、加入共用房型與鏡像（刻意改變，重新記錄）；手工房間本身不變（ROOM_GOLDEN）。 */
export const MISSION_GOLDEN: Readonly<Record<string, Readonly<Record<number, readonly string[]>>>> = {
  skyCity: {
    1: ['63fb6da6241833c0', '897b53b9a06c3772', 'f7e05ef6f0d2c4d3', '9996070d82c0a166'],
    2: ['4352e57283bc5086', '79d0655e6df660f8', 'cd8687ebca7d71ce', '9c3e5efbd2443b52'],
    7: ['305af6569b7f9244', 'c092c17a5fabe7e0', 'f09e9e158a5169ca', '32301f2f8e24f63b'],
    42: ['bff35f05eda55606', 'e9a1b4946517872e', '37331f4cc65f11b2', 'f95c38e5bed8697f'],
    [0x1a2b3c4d]: ['ee688b31ea24a8f4', 'fa0ffb9f30a0bdc5', 'a88b859d5817fa9c', '4146bc26ce5c4f64'],
    [0xdeadbeef]: ['feb4cef60b2dfcb3', '8170990c8a39e0e0', 'c394057a2020f323', '168f5bc86e942c29'],
  },
  coolantCore: {
    1: ['ecbffb4326c3119b', '3cc3901ff42c2d37', 'cd44bce5d5ee0a0e', '71e3cfe0316d07b5'],
    2: ['9a2386c6a00cb41c', '8649d9c119fdf4db', '1a93cc29420e150d', '2b0521f266a85f82'],
    7: ['bd70b2fa7e4e253a', '7353b4550b124252', '39f797e91822c427', 'cd17d58d23d815c5'],
    42: ['a83f4448e388a0d5', 'a12548d160923de5', 'c02f96fd4e8bd694', '8fa464e001243ea0'],
    [0x1a2b3c4d]: ['00949afe795c1dc5', '54de4a543c60e330', '3bb14c3d8662553c', '4a88c41152c244ed'],
    [0xdeadbeef]: ['b33cd60d882996ed', 'ea3c71c8144c9b4d', '48473046963cf182', '4b28dddf932ce6b6'],
  },
  forgeWorks: {
    1: ['4b598eeafefbcab1', 'bf3379e1aaf2374d', '9e96ccd6c11e1e39', '2fc8891fd29520ff'],
    2: ['a42381a40e671abc', '5d586d50c29712ba', '5d34a8df17cbc8e5', '9357667ace903b68'],
    7: ['9aaa38720406540c', '08e0a19bf4d4c0a0', '0e6c37630a0841f8', '934338ea0318c9d2'],
    42: ['a727a955288b1e40', '5823009908306ab6', '8bdc6c092e7dda25', '500afc9d86702b21'],
    [0x1a2b3c4d]: ['0ab41d4845872bf6', '5e39efb5358bfc5b', '84621cf50607105c', '8c36de9d10f5e3a6'],
    [0xdeadbeef]: ['691e2fc94618d379', '80fd1f6f85fdd9ec', '8f0ed3e58b03724a', '423c8bbb9aac6da0'],
  },
  domeGarden: {
    1: ['6e236c85aec9b83b', 'fb1f17f55d7d0dec', '4486fbbf04e21784', '6d4a9c11fc903123'],
    2: ['50da4b94dc0fb6b9', 'fbac42cc3405a2f4', '8996893a3c81e608', '40f062f90c806154'],
    7: ['57560cfb6e772c06', '12aee73df9122df8', 'ca82a03705b2ceca', 'e67007409a181f06'],
    42: ['fd14d6abf4d648f2', 'ecd884b66bf76c83', 'e4b8ba3817ab9377', 'd7deabde8b952eb3'],
    [0x1a2b3c4d]: ['a0aab72b738183ee', 'cbe658677db8500c', 'a64d19997428d246', '038c6fd29ce810f3'],
    [0xdeadbeef]: ['29af40640a9f8190', '63f6666298213ed9', '2503d4e5cfe9d33d', 'afebcf4caf2b3ba0'],
  },
};

/** 房間模組的玩法部分。 */
export const ROOM_GOLDEN = { skyCity: 'a2516cdc048c4d58', coolantCore: '8ecf4aa073fb3cf7' } as const;
