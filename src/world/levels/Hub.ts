// 錨點站（M4-02，關卡 id 'anchor-station'）：玩家每次出任務前後回來的基地。所有數值都是 LevelData（地面頂面 y = 0，-Z 為北）。
//
// 配置（x 由西到東、z 由北到南；約 68 × 76 m）：
//   觀景台    x[-34,34]  z[-36,-18]：地板高 0.9 m（南緣三階台階），北側是往外傾 15° 的整面觀景窗（高 15 m），
//             窗外是氣態巨星與碎晶航跡（色調檔「錨點站」把巨星放在正北方低空）；頂上是玻璃天窗。
//             窗前上方 7.5 m 有一條觀景步道（只能靠抓鉤或從二樓迴廊跑牆上去）。
//   大廳      x[-16,16]  z[-18,34]：挑高 14 m 的玻璃天窗；中央是任務終端（全息桌）。
//             東西兩側是二樓迴廊（y = 5，x[±12,±16]），北端的天橋連接兩側並俯瞰觀景台；南端兩條坡道上去。
//             天窗橫樑下垂掛 3 個抓鉤點（大廳南、北與觀景台上方），入口兩側各有一面捷徑牆（可跑牆，接到迴廊）。
//   西翼北    x[-34,-16] z[-18,10]：軍需官（商人）——櫃台、貨架與貨箱。
//   西翼南    x[-34,-16] z[10,34]：倉庫——整面置物櫃。
//   東翼北    x[16,34]   z[-18,10]：站內靶場（往北射擊，假人 8／14／20 m 與一條移動靶；不掉落物品）。
//   東翼南    x[16,34]   z[10,34]：訓練室入口（東牆的大門，終端長按出發）與工坊。
//   抵達區    大廳南端 z[18,34]：出生點（面向北，正對全息桌與觀景窗）、外觀台（預留）。
// 兩翼天花板高 6.5 m，不投射陰影（方向光照進站內，柔和的頂光）；頂燈條是發光材質。
// 不生成導航網格（navigation: false：站內沒有敵人）。
import type { Checkpoint, CylinderPrimitive, LevelData, LevelLabel, LevelPrimitive, PrimitiveFlags, RampPrimitive, Vec3Tuple, Zone } from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import { DataLevel } from '@/world/Level';
import { Rng } from '@/core/Rng';
import { leafBlob, mergeMeshes } from '@/world/rooms/domeGarden/plants';
import { grappleVisuals, propPrimitive } from '@/world/rooms/props';

export const HUB_ID = 'anchor-station';
export const HUB_NAME = '錨點站';

/** 主要尺寸（測試與其他系統共用）。 */
export const HUB_LAYOUT = {
  /** 外殼範圍（xz）。 */
  min: [-34, -40] as const,
  max: [34, 34] as const,
  deckY: 0.9,
  deckZ: [-36, -18] as const,
  /** 觀景窗：底緣 z、底緣與頂緣高度、外傾角（度）。 */
  window: { z: -36, bottom: 0.9, top: 15, leanDeg: 15 },
  roofY: 14,
  deckRoofY: 15,
  wingCeilingY: 6.5,
  mezzanineY: 5,
  /** 觀景步道（窗前上方）。 */
  catwalk: { y: 7.5, z: [-35.2, -33.2] as const, x: [-20, 20] as const },
  killY: -20,
} as const;

/** 站內設施的位置（腳底 xyz、面向 yaw°：0 = 螢幕朝 +Z）；hub/setup.ts 依此放置全息終端。 */
export const HUB_STATIONS = {
  mission: { pos: [0, 0, -1.2] as Vec3Tuple, yaw: 0 },
  vendor: { pos: [-22.9, 0, -4] as Vec3Tuple, yaw: 90 },
  stash: { pos: [-22.4, 0, 22] as Vec3Tuple, yaw: 90 },
  workshop: { pos: [22.6, 0, 29] as Vec3Tuple, yaw: -90 },
  training: { pos: [29.4, 0, 15.2] as Vec3Tuple, yaw: -45 },
  cosmetics: { pos: [-8.6, 0, 28.6] as Vec3Tuple, yaw: 20 },
} as const;

/** 全息桌（任務終端的桌面與全息投影的中心）。 */
export const HUB_HOLO_TABLE = { center: [0, 0, -4.5] as Vec3Tuple, radius: 2.4, height: 1.05 };

/** 訓練室大門（東牆）：門洞的 z 範圍與高度；門內的發光面。 */
export const HUB_TRAINING_DOOR = { x: 34, z: [12.5, 19.5] as const, height: 5 };

/** 站內靶場（東翼北）：射擊線 z、假人位置、移動靶軌道、DPS 看板。給 TargetManager 的版面（drones: false）。 */
export const HUB_RANGE = {
  firingLineZ: 6,
  lane: { x: [17, 33] as const, z: [-17.5, 6] as const },
  dummies: [
    { id: 'hub-dummy-8', pos: [22, 0, -2] as Vec3Tuple, yaw: 0 },
    { id: 'hub-dummy-14', pos: [28, 0, -8] as Vec3Tuple, yaw: 0 },
    { id: 'hub-dummy-20', pos: [24.5, 0, -14] as Vec3Tuple, yaw: 0 },
  ],
  defenseDummies: [{ id: 'hub-dummy-layered', pos: [31, 0, -2] as Vec3Tuple, yaw: 0, layers: 'layered' as const }],
  rails: [{ id: 'hub-mover-11', z: -5, y: 0, xMin: 18.5, xMax: 31.5 }],
  board: { pos: [25, 4.3, -17.2] as Vec3Tuple, yaw: 0, width: 4.2, height: 1.9 },
} as const;

/** 窗外漂浮的碎晶（HubDecor 建立的實例）：範圍與數量。 */
export const HUB_SHARD_FIELD = { count: 46, center: [0, 2, -150] as Vec3Tuple, size: [320, 90, 210] as Vec3Tuple, seed: 0x5ead };

/** 出生點：抵達區（預設）、從訓練室回來（大門內）。 */
export const HUB_SPAWNS = {
  arrival: { pos: [0, 0, 27] as Vec3Tuple, yaw: 0 },
  fromTraining: { pos: [28.5, 0, 16] as Vec3Tuple, yaw: 90 },
} as const;

// ── 小工具 ─────────────────────────────────────────────

function box(id: string, material: LevelMaterialId, min: Vec3Tuple, max: Vec3Tuple, flags?: PrimitiveFlags): LevelPrimitive {
  return {
    id,
    type: 'box',
    material,
    pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    ...(flags ? { flags } : {}),
  };
}

/** 無碰撞的裝飾（發光條、頂燈）。 */
function deco(id: string, material: LevelMaterialId, min: Vec3Tuple, max: Vec3Tuple): LevelPrimitive {
  return box(id, material, min, max, { noCollide: true });
}

function cyl(id: string, material: LevelMaterialId, x: number, z: number, diameter: number, y0: number, y1: number, flags?: PrimitiveFlags, segments?: number): CylinderPrimitive {
  return {
    id,
    type: 'cylinder',
    material,
    pos: [x, (y0 + y1) / 2, z],
    size: [diameter, y1 - y0, diameter],
    ...(flags ? { flags } : {}),
    ...(segments ? { segments } : {}),
  };
}

/** 往 -Z 上升的坡道（腳印中心 x、z，寬、上升、水平長）。 */
function rampNorth(id: string, material: LevelMaterialId, x: number, zCenter: number, width: number, rise: number, run: number, base = 0): RampPrimitive {
  return { id, type: 'ramp', material, pos: [x, base, zCenter], size: [width, rise, run], thickness: 0.5 };
}

// ── 基本體 ─────────────────────────────────────────────

function buildPrimitives(): LevelPrimitive[] {
  const P: LevelPrimitive[] = [];
  const L = HUB_LAYOUT;
  const ceil = L.wingCeilingY;
  const dy = L.deckY;

  // ── 地板 ──
  P.push(
    box('floor-main', 'hubFloor', [-34, -1, -18], [34, 0, 34]),
    box('floor-deck', 'hubDeck', [-34, -1, -36.2], [34, dy, -18]),
    // 觀景台南緣的兩階台階（0.3 m 一階，自動上台階）。
    box('deck-step-1', 'hubDeck', [-16, 0, -17.35], [16, 0.3, -16.7]),
    box('deck-step-2', 'hubDeck', [-16, 0.3, -18], [16, 0.6, -17.35]),
    // 大廳中央的格柵帶（全息桌周圍）與抵達區的落地墊。
    box('floor-grate', 'grate', [-5, 0, -9.5], [5, 0.02, 0.5], { noCollide: true }),
    box('arrival-pad', 'hubDeck', [-4, 0, 24], [4, 0.02, 31], { noCollide: true }),
  );

  // ── 外殼牆 ──
  P.push(
    // 南牆（兩翼高 6.5、大廳高 14；中央是封閉的氣閘門）。
    box('wall-south-w', 'hubWall', [-34.6, 0, 34], [-16, ceil, 34.6]),
    box('wall-south-e', 'hubWall', [16, 0, 34], [34.6, ceil, 34.6]),
    box('wall-south-c', 'hubWall', [-16, 0, 34], [16, L.roofY, 34.6]),
    // 西牆、東牆（兩翼）：東牆留訓練室大門的門洞。
    box('wall-west', 'hubWall', [-34.6, 0, -18], [-34, ceil, 34]),
    box('wall-east-n', 'hubWall', [34, 0, -18], [34.6, ceil, HUB_TRAINING_DOOR.z[0]]),
    box('wall-east-s', 'hubWall', [34, 0, HUB_TRAINING_DOOR.z[1]], [34.6, ceil, 34]),
    box('wall-east-lintel', 'hubTrim', [34, HUB_TRAINING_DOOR.height, HUB_TRAINING_DOOR.z[0]], [34.6, ceil, HUB_TRAINING_DOOR.z[1]]),
    // 門洞後面封住（門內是發光的傳送面，不能走出去）。
    box('training-door-back', 'hubTrim', [35.4, 0, HUB_TRAINING_DOOR.z[0] - 0.5], [36, HUB_TRAINING_DOOR.height + 0.5, HUB_TRAINING_DOOR.z[1] + 0.5]),
    box('training-door-jamb-n', 'hubTrim', [34, 0, HUB_TRAINING_DOOR.z[0] - 0.5], [36, HUB_TRAINING_DOOR.height + 0.5, HUB_TRAINING_DOOR.z[0]]),
    box('training-door-jamb-s', 'hubTrim', [34, 0, HUB_TRAINING_DOOR.z[1]], [36, HUB_TRAINING_DOOR.height + 0.5, HUB_TRAINING_DOOR.z[1] + 0.5]),
    // 觀景台兩側高牆（到天窗頂；超出觀景窗的部分是外側的鰭板）。
    box('wall-deck-w', 'hubWall', [-34.6, 0, -40.4], [-34, L.deckRoofY, -18]),
    box('wall-deck-e', 'hubWall', [34, 0, -40.4], [34.6, L.deckRoofY, -18]),
    // 兩翼北牆（觀景台南緣，y 0 → 6.5），與其上方到觀景台天窗的牆。
    box('wall-wing-n-w', 'hubWall', [-34, 0, -18.6], [-16, ceil, -18]),
    box('wall-wing-n-e', 'hubWall', [16, 0, -18.6], [34, ceil, -18]),
    box('wall-deck-s-w', 'hubWall', [-34, ceil, -18.6], [-16, L.deckRoofY, -18]),
    box('wall-deck-s-e', 'hubWall', [16, ceil, -18.6], [34, L.deckRoofY, -18]),
    box('wall-deck-s-c', 'hubWall', [-16, L.roofY, -18.6], [16, L.deckRoofY, -18]),
    // 大廳高側牆（兩翼天花板以上到天窗）。
    box('wall-clerestory-w', 'hubWall', [-16.6, ceil + 0.5, -18], [-16, L.roofY, 34]),
    box('wall-clerestory-e', 'hubWall', [16, ceil + 0.5, -18], [16.6, L.roofY, 34]),
  );

  // ── 兩翼天花板（不投射陰影）與頂燈條 ──
  P.push(
    box('ceiling-w', 'hubCeiling', [-34, ceil, -18], [-16, ceil + 0.5, 34]),
    box('ceiling-e', 'hubCeiling', [16, ceil, -18], [34, ceil + 0.5, 34]),
  );
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < 6; i++) {
      const z = -14 + i * 8.6;
      const x0 = side < 0 ? -31 : 19;
      P.push(deco(`ceiling-light-${side < 0 ? 'w' : 'e'}-${i}`, 'hubLight', [x0, ceil - 0.06, z - 0.22], [x0 + 12, ceil, z + 0.22]));
    }
  }
  // 兩翼內的隔牆（z = 10，北室與南室）。
  P.push(
    box('wall-partition-w', 'hubWall', [-34, 0, 9.7], [-17.5, ceil, 10.3]),
    box('wall-partition-e', 'hubWall', [17.5, 0, 9.7], [34, ceil, 10.3]),
  );

  // ── 大廳天窗：橫樑（投影出條紋陰影）與玻璃 ──
  P.push(box('roof-glass', 'hubGlass', [-16, L.roofY, -18], [16, L.roofY + 0.12, 34]));
  for (let i = 0; i <= 8; i++) {
    const z = -18 + i * 6.5;
    P.push(box(`roof-beam-${i}`, 'hubTrim', [-16, L.roofY - 0.7, z - 0.22], [16, L.roofY, z + 0.22]));
  }
  for (const x of [-11, 0, 11]) P.push(box(`roof-spine-${x}`, 'hubTrim', [x - 0.25, L.roofY - 0.55, -18], [x + 0.25, L.roofY, 34]));
  // 觀景台天窗與橫樑。
  P.push(box('deck-roof-glass', 'hubGlass', [-34, L.deckRoofY, -40.4], [34, L.deckRoofY + 0.12, -18]));
  for (let i = 0; i <= 8; i++) {
    const x = -32 + i * 8;
    P.push(box(`deck-roof-beam-${i}`, 'hubTrim', [x - 0.25, L.deckRoofY - 0.8, -40.4], [x + 0.25, L.deckRoofY, -18]));
  }
  P.push(box('deck-roof-cross', 'hubTrim', [-34, L.deckRoofY - 0.6, -29.4], [34, L.deckRoofY, -28.9]));

  // ── 觀景窗（外傾 15°）：整片玻璃 + 直櫺 + 兩道橫檔 + 窗台 ──
  {
    const w = L.window;
    const lean = (w.leanDeg * Math.PI) / 180;
    const h = w.top - w.bottom;
    const len = h / Math.cos(lean);
    const midY = (w.bottom + w.top) / 2;
    const midZ = w.z - (h / 2) * Math.tan(lean);
    P.push({ id: 'window-glass', type: 'box', material: 'hubGlass', pos: [0, midY, midZ], size: [68, len, 0.08], rot: [-w.leanDeg, 0, 0] });
    for (let i = 0; i <= 16; i++) {
      const x = -34 + i * 4.25;
      P.push({ id: `window-mullion-${i}`, type: 'box', material: 'hubTrim', pos: [x, midY, midZ - 0.12], size: [0.22, len, 0.3], rot: [-w.leanDeg, 0, 0] });
    }
    for (const [k, y] of [
      [0, 5.6],
      [1, 10.4],
    ] as const) {
      const z = w.z - (y - w.bottom) * Math.tan(lean);
      P.push({ id: `window-transom-${k}`, type: 'box', material: 'hubTrim', pos: [0, y, z - 0.12], size: [68, 0.18, 0.3], rot: [-w.leanDeg, 0, 0] });
    }
    // 窗台（低矮的座椅高度），與窗台前緣的青色發光條。
    P.push(box('window-sill', 'hubTrim', [-34, dy, -36.2], [34, dy + 0.45, -35.4]));
    P.push(deco('glow-window-sill', 'trimBrass', [-34, dy + 0.42, -35.42], [34, dy + 0.47, -35.36]));
  }

  // ── 觀景步道（窗前 y = 7.5）：步道板、玻璃欄杆、兩端的抓鉤點 ──
  {
    const c = L.catwalk;
    P.push(box('catwalk', 'hubTrim', [c.x[0], c.y - 0.3, c.z[0]], [c.x[1], c.y, c.z[1]]));
    P.push(box('catwalk-rail', 'hubGlass', [c.x[0], c.y, c.z[1] - 0.06], [c.x[1], c.y + 1.05, c.z[1]]));
    P.push(deco('glow-catwalk', 'trimBrass', [c.x[0], c.y - 0.06, c.z[1] - 0.02], [c.x[1], c.y + 0.0, c.z[1] + 0.03]));
    // 吊桿（從天窗橫樑垂下）。
    for (const x of [-16, -6, 6, 16]) P.push(box(`catwalk-hanger-${x}`, 'hubTrim', [x - 0.06, c.y, -34.3], [x + 0.06, L.deckRoofY - 0.8, -34.1]));
  }

  // ── 二樓迴廊（y = 5）、天橋、坡道、欄杆、支柱 ──
  {
    const my = L.mezzanineY;
    const slab = (id: string, x0: number, x1: number, z0: number, z1: number): void => {
      P.push(box(id, 'hubFloor', [x0, my - 0.4, z0], [x1, my, z1]));
    };
    slab('mezz-w', -16, -12, -15, 22);
    slab('mezz-e', 12, 16, -15, 22);
    slab('mezz-bridge', -12, 12, -18, -14.6);
    // 天橋與迴廊北端的平台延伸到觀景台南牆（站在上面俯瞰觀景台）。
    slab('mezz-nw', -16, -12, -18, -15);
    slab('mezz-ne', 12, 16, -18, -15);
    // 坡道：抵達區兩側往北上升到迴廊南端（12 m 長、上升 5 m，約 22.6°）。
    P.push(rampNorth('mezz-ramp-w', 'hubFloor', -14, 28, 4, my, 12));
    P.push(rampNorth('mezz-ramp-e', 'hubFloor', 14, 28, 4, my, 12));
    // 欄杆（玻璃，高 1.05 m；可以跳過去或攀上去）：迴廊內緣（面向大廳）、天橋北緣（面向觀景台）。留缺口給往下跳的捷徑。
    const rail = (id: string, min: Vec3Tuple, max: Vec3Tuple): void => {
      P.push(box(id, 'hubGlass', min, max));
      P.push(deco(`${id}-cap`, 'trimBrass', [min[0], max[1] - 0.04, min[2]], [max[0], max[1] + 0.02, max[2]]));
    };
    rail('rail-w-in-a', [-12.08, my, -14.6], [-12, my + 1.05, -2]);
    rail('rail-w-in-b', [-12.08, my, 4], [-12, my + 1.05, 16]);
    rail('rail-e-in-a', [12, my, -14.6], [12.08, my + 1.05, -2]);
    rail('rail-e-in-b', [12, my, 4], [12.08, my + 1.05, 16]);
    rail('rail-bridge-s', [-12, my, -14.68], [-3, my + 1.05, -14.6]);
    rail('rail-bridge-s2', [3, my, -14.68], [12, my + 1.05, -14.6]);
    // 迴廊外緣（面向兩翼）的欄杆：中段留開口可以跳進軍需官與靶場。
    rail('rail-w-out-a', [-16.08, my, -18], [-16, my + 1.05, -8]);
    rail('rail-w-out-b', [-16.08, my, 2], [-16, my + 1.05, 22]);
    rail('rail-e-out-a', [16, my, -18], [16.08, my + 1.05, -8]);
    rail('rail-e-out-b', [16, my, 2], [16.08, my + 1.05, 22]);
    // 迴廊邊緣發光條（大廳側的樓板側面）。
    P.push(deco('glow-mezz-w', 'trimBrass', [-12.03, my - 0.32, -18], [-11.97, my - 0.24, 22]));
    P.push(deco('glow-mezz-e', 'trimBrass', [11.97, my - 0.32, -18], [12.03, my - 0.24, 22]));
    P.push(deco('glow-bridge', 'trimBrass', [-12, my - 0.32, -14.63], [12, my - 0.24, -14.57]));
    // 支柱。
    for (const z of [-11, -1, 9, 19]) {
      P.push(cyl(`pillar-w-${z}`, 'hubTrim', -12.6, z, 0.6, 0, my - 0.4));
      P.push(cyl(`pillar-e-${z}`, 'hubTrim', 12.6, z, 0.6, 0, my - 0.4));
    }
  }

  // ── 捷徑牆（抵達區兩側，可跑牆；洋紅邊條）：沿牆往北跑、在末端跳上二樓迴廊南端 ──
  for (const side of [-1, 1] as const) {
    const x = side * 9.6;
    const t = 0.5;
    const x0 = side < 0 ? x - t : x;
    const x1 = side < 0 ? x : x + t;
    P.push(box(`runwall-${side < 0 ? 'w' : 'e'}`, 'wallrun', [x0, 0, 19], [x1, 5.4, 32]));
    // 朝抵達區中央那一面的牆腳邊條，與頂緣邊條。
    const fx0 = side < 0 ? x : x - 0.05;
    const fx1 = side < 0 ? x + 0.05 : x;
    P.push(deco(`glow-runwall-${side < 0 ? 'w' : 'e'}-top`, 'trimBrass', [x0 - 0.03, 5.28, 19], [x1 + 0.03, 5.42, 32]));
    P.push(deco(`glow-runwall-${side < 0 ? 'w' : 'e'}-base`, 'trimBrass', [fx0, 0.26, 19], [fx1, 0.34, 32]));
  }

  // ── 中央全息桌（任務終端）──
  {
    const T = HUB_HOLO_TABLE;
    P.push(cyl('holo-table-base', 'hubTrim', T.center[0], T.center[2], T.radius * 2, 0, T.height - 0.08, undefined, 32));
    P.push(cyl('holo-table-top', 'hubDeck', T.center[0], T.center[2], T.radius * 2 + 0.2, T.height - 0.08, T.height, undefined, 32));
    P.push(cyl('holo-table-ring', 'trimBrass', T.center[0], T.center[2], T.radius * 2 + 0.26, T.height - 0.05, T.height - 0.02, { noCollide: true }, 32));
  }

  // ── 西翼北：軍需官（櫃台、貨架、貨箱）──
  P.push(
    box('vendor-counter', 'hubTrim', [-24.4, 0, -10], [-23.2, 1.05, 2]),
    box('vendor-counter-top', 'hubFloor', [-24.6, 1.05, -10.2], [-23, 1.15, 2.2]),
    box('vendor-counter-wing', 'hubTrim', [-31, 0, 1.6], [-24.4, 1.05, 2.8]),
  );
  P.push(deco('glow-vendor-counter', 'trimBrass', [-23.04, 0.9, -10.2], [-22.98, 0.98, 2.2]));
  for (let i = 0; i < 4; i++) {
    const z = -15 + i * 4.2;
    P.push(box(`vendor-rack-${i}`, 'hubTrim', [-33.8, 0, z], [-32.4, 4.2, z + 3.4]));
    for (let k = 0; k < 3; k++) P.push(deco(`glow-vendor-rack-${i}-${k}`, 'lampWarm', [-32.42, 1.1 + k * 1.2, z + 0.2], [-32.36, 1.16 + k * 1.2, z + 3.2]));
  }
  for (const [i, x, z, s, h] of [
    [0, -28.5, -15.5, 1.6, 1.6],
    [1, -26.6, -16, 1.2, 1.2],
    [2, -28.4, -13.4, 1.2, 2.4],
    [3, -30.2, 6.2, 1.6, 1.6],
    [4, -28.2, 6.6, 1.4, 1.0],
  ] as const) {
    P.push(box(`vendor-crate-${i}`, 'cover', [x - s / 2, 0, z - s / 2], [x + s / 2, h, z + s / 2]));
  }

  // ── 西翼南：倉庫（西牆整面置物櫃）──
  for (let i = 0; i < 9; i++) {
    const z = 11.6 + i * 2.4;
    P.push(box(`locker-${i}`, 'hubWall', [-33.9, 0, z], [-32.6, 3.6, z + 2.2]));
    P.push(deco(`glow-locker-${i}`, 'trimBrass', [-32.62, 2.2, z + 0.2], [-32.56, 2.3, z + 2.0]));
  }
  P.push(box('stash-bench', 'hubTrim', [-28.5, 0, 16], [-27.3, 0.5, 28]));
  P.push(box('stash-crate-0', 'cover', [-31.6, 0, 31], [-29.6, 1.2, 33.4]));

  // ── 東翼北：站內靶場（射擊線、側牆、後擋牆、地面距離線）──
  {
    const R = HUB_RANGE;
    P.push(box('range-counter', 'hubTrim', [R.lane.x[0] + 1, 0, R.firingLineZ], [R.lane.x[1], 1.05, R.firingLineZ + 0.6]));
    P.push(deco('glow-range-counter', 'trimBrass', [R.lane.x[0] + 1, 0.98, R.firingLineZ - 0.03], [R.lane.x[1], 1.05, R.firingLineZ + 0.01]));
    P.push(box('range-backstop', 'cover', [17, 0, -18], [34, 6.5, -17.4]));
    for (const d of [8, 14, 20]) {
      const z = R.firingLineZ - d;
      P.push(deco(`range-line-${d}`, 'marker', [R.lane.x[0] + 1, 0, z - 0.1], [R.lane.x[1], 0.025, z + 0.1]));
    }
  }

  // ── 東翼南：工坊（封閉的捲門與工作台）──
  P.push(box('workshop-shutter', 'hubTrim', [33.4, 0, 25], [34, 4.6, 33]));
  P.push(box('workshop-bench', 'hubTrim', [26, 0, 31.6], [32, 0.95, 33.2]));
  P.push(deco('hazard-workshop', 'hazard', [24.5, 0, 24.4], [33.4, 0.025, 33.6]));
  // 訓練室大門的發光面（無碰撞；門後有牆擋住）與門檻警示。
  P.push(deco('training-door-glow', 'trimBrass', [35.3, 0.1, HUB_TRAINING_DOOR.z[0]], [35.36, HUB_TRAINING_DOOR.height, HUB_TRAINING_DOOR.z[1]]));
  P.push(deco('training-door-hazard', 'hazard', [32.6, 0, HUB_TRAINING_DOOR.z[0]], [34, 0.025, HUB_TRAINING_DOOR.z[1]]));

  // ── 抵達區：外觀台（預留）、南牆的氣閘門 ──
  P.push(cyl('cosmetics-pedestal', 'hubTrim', -6.5, 30.6, 2.4, 0, 0.35, undefined, 24));
  P.push(cyl('cosmetics-ring', 'trimBrass', -6.5, 30.6, 2.52, 0.3, 0.34, { noCollide: true }, 24));
  P.push(box('airlock-door', 'hubTrim', [-3.5, 0, 33.6], [3.5, 6, 34]));
  P.push(deco('glow-airlock', 'lampWarm', [-1.6, 6.3, 33.5], [1.6, 6.4, 33.62]));

  // ── 牆腳與外殼的發光條（青）──
  P.push(
    deco('glow-base-w', 'trimBrass', [-33.96, 0.22, -18], [-33.9, 0.3, 34]),
    deco('glow-base-e', 'trimBrass', [33.9, 0.22, -18], [33.96, 0.3, HUB_TRAINING_DOOR.z[0]]),
    deco('glow-base-e2', 'trimBrass', [33.9, 0.22, HUB_TRAINING_DOOR.z[1]], [33.96, 0.3, 34]),
    deco('glow-deck-w', 'trimBrass', [-33.96, dy + 0.22, -36], [-33.9, dy + 0.3, -18]),
    deco('glow-deck-e', 'trimBrass', [33.9, dy + 0.22, -36], [33.96, dy + 0.3, -18]),
    deco('glow-deck-step', 'trimBrass', [-16, 0.27, -16.72], [16, 0.31, -16.66]),
  );

  // ── 抓鉤點（天窗橫樑下垂掛的發光錨）──
  for (const [id, x, y, z] of HUB_GRAPPLE_POINTS) {
    P.push(box(`grapple-${id}`, 'grapple', [x - 0.5, y - 0.5, z - 0.5], [x + 0.5, y + 0.5, z + 0.5], { noRender: true }));
    P.push(...grappleVisuals(`grapple-${id}`, [x, y, z]));
    P.push(box(`grapple-${id}-rod`, 'hubTrim', [x - 0.06, y + 0.5, z - 0.06], [x + 0.06, id === 'deck' ? HUB_LAYOUT.deckRoofY - 0.8 : HUB_LAYOUT.roofY - 0.7, z + 0.06]));
  }

  hubDressing(P);

  // ── 窗外：停泊臂與天線（無碰撞；讓窗外有遠近層次）──
  P.push(
    deco('ext-arm-w', 'hubTrim', [-44, -9, -110], [-41, -6, -38]),
    deco('ext-arm-e', 'hubTrim', [41, -12, -95], [44, -9, -38]),
    deco('ext-arm-w-glow', 'trimBrass', [-41.1, -6.2, -110], [-40.9, -6, -38]),
    deco('ext-arm-e-glow', 'trimBrass', [40.9, -9.2, -95], [41.1, -9, -38]),
    deco('ext-pod-w', 'hubWall', [-48, -12, -118], [-37, -3, -108]),
    deco('ext-mast', 'hubTrim', [-0.3, -40, -46], [0.3, -2, -45.4]),
    deco('ext-mast-tip', 'glowOrange', [-0.5, -2, -45.9], [0.5, -1.4, -45.5]),
  );
  P.push(cyl('ext-ring', 'hubTrim', 60, -160, 26, -30, -27, { noCollide: true }, 48));
  return P;
}

/**
 * 大廳的裝飾（M6-03，全部無碰撞，除了南牆邊的兩個花槽）：高側牆的壁柱與斜撐、布旗與徽記、迴廊柱的柱座與柱頭、
 * 吊燈、通往任務終端的地面鑲邊。
 */
function hubDressing(P: LevelPrimitive[]): void {
  const L = HUB_LAYOUT;
  const my = L.mezzanineY;
  for (const side of [-1, 1] as const) {
    const s = side < 0 ? 'w' : 'e';
    const wall = side * 16;
    // 從牆面往大廳內 a–b 公尺的 x 範圍。
    const xr = (a: number, b: number): [number, number] => {
      const p = wall - side * a;
      const q = wall - side * b;
      return [Math.min(p, q), Math.max(p, q)];
    };
    const slab = (id: string, m: LevelMaterialId, a: number, b: number, y0: number, y1: number, z0: number, z1: number): void => {
      const [x0, x1] = xr(a, b);
      P.push(deco(id, m, [x0, y0, z0], [x1, y1, z1]));
    };
    // 壁柱對齊天窗橫樑；柱頂一根斜撐接到橫樑。
    for (let i = 0; i <= 8; i++) {
      const z = -18 + i * 6.5;
      const z0 = Math.max(-18, z - 0.55);
      const z1 = Math.min(34, z + 0.55);
      slab(`dress-pilaster-${s}-${i}`, 'trimStone', -0.05, 0.32, L.wingCeilingY, L.roofY - 0.7, z0, z1);
      slab(`dress-pilaster-${s}-${i}-cap`, 'trimDark', -0.05, 0.5, L.roofY - 1.5, L.roofY - 1.1, z0 - 0.1, z1 + 0.1);
      P.push({
        id: `dress-brace-${s}-${i}`,
        type: 'box',
        material: 'hubTrim',
        pos: [wall - side * 1.55, L.roofY - 1.75, z],
        size: [0.26, 3.4, 0.3],
        rot: [0, 0, side * 50],
        flags: { noCollide: true },
      });
    }
    slab(`dress-string-${s}`, 'trimStone', -0.05, 0.22, 7.0, 7.4, -18, 34);
    // 布旗：每隔一個開間一面，黃銅橫桿、下緣壓條與菱形徽記。
    for (let i = 0; i < 4; i++) {
      const z = -8.25 + i * 13;
      const cloth: LevelMaterialId = i % 2 === 0 ? 'clothTeal' : 'clothRust';
      slab(`dress-banner-${s}-${i}`, cloth, 0.3, 0.36, 7.9, 12.3, z - 1.05, z + 1.05);
      slab(`dress-banner-${s}-${i}-rod`, 'trimBrass', 0.22, 0.44, 12.25, 12.37, z - 1.3, z + 1.3);
      slab(`dress-banner-${s}-${i}-hem`, 'trimBrass', 0.27, 0.39, 7.86, 7.96, z - 1.06, z + 1.06);
      for (const [k, m, r, d] of [
        ['a', 'trimBrass', 0.95, 0.4],
        ['b', cloth, 0.78, 0.42],
        ['c', 'trimBrass', 0.42, 0.44],
      ] as const) {
        P.push({
          id: `dress-emblem-${s}-${i}${k}`,
          type: 'box',
          material: m,
          pos: [wall - side * (d - 0.05), 10.5, z],
          size: [0.1, r, r],
          rot: [45, 0, 0],
          flags: { noCollide: true },
        });
      }
    }
    // 迴廊柱：石座與柱頭。
    for (const z of [-11, -1, 9, 19]) {
      const x = side * 12.6;
      P.push(cyl(`dress-pillar-base-${s}-${z}`, 'trimStone', x, z, 1.05, 0, 0.45, { noCollide: true }, 20));
      P.push(cyl(`dress-pillar-ring-${s}-${z}`, 'trimBrass', x, z, 0.72, 0.45, 0.52, { noCollide: true }, 20));
      P.push(deco(`dress-pillar-cap-${s}-${z}`, 'trimStone', [x - 0.6, my - 0.75, z - 0.6], [x + 0.6, my - 0.4, z + 0.6]));
    }
    // 吊燈。
    for (const z of [1.5, 14.5]) {
      const x = side * 6;
      P.push(deco(`dress-lamp-${s}-${z}-rod`, 'trimDark', [x - 0.03, 9.2, z - 0.03], [x + 0.03, L.roofY - 0.5, z + 0.03]));
      P.push(cyl(`dress-lamp-${s}-${z}-hood`, 'trimDark', x, z, 1.5, 9.0, 9.2, { noCollide: true }, 24));
      P.push(cyl(`dress-lamp-${s}-${z}`, 'lampWarm', x, z, 1.25, 8.93, 9.0, { noCollide: true }, 24));
      P.push(cyl(`dress-lamp-${s}-${z}-rim`, 'trimBrass', x, z, 1.56, 8.96, 9.04, { noCollide: true }, 24));
    }
    // 通往任務終端的鑲邊。
    P.push(deco(`dress-inlay-${s}`, 'trimBrass', [side * 2.6 - 0.06, 0, 0.6], [side * 2.6 + 0.06, 0.012, 25]));
    // 南牆邊的花槽。
    const px = side < 0 ? [-8.8, -4.1] : [4.1, 8.8];
    P.push(box(`dress-planter-${s}`, 'cityPlanter', [px[0]!, 0, 32.5], [px[1]!, 0.7, 34]));
    const rng = new Rng(side < 0 ? 0x71a : 0x71b);
    const blobs = [];
    for (let i = 0; i < 5; i++) blobs.push(leafBlob(px[0]! + 0.55 + i * 0.9, 0.85, 33.25, 0.62, rng.range(0.4, 0.75), 0.55, rng));
    P.push(propPrimitive(`dress-hedge-${s}`, 'cityFoliage', mergeMeshes(blobs), [0, 0, 0]));
  }
  // 任務終端四周的圓形鑲邊。
  const T = HUB_HOLO_TABLE;
  P.push(cyl('dress-table-ring', 'trimBrass', T.center[0], T.center[2], 9.2, 0, 0.012, { noCollide: true }, 48));
  P.push(cyl('dress-table-floor', 'hubDeck', T.center[0], T.center[2], 8.9, 0, 0.018, { noCollide: true }, 48));
}

/** 抓鉤點（id、x、y、z）：大廳南、大廳北、觀景台上方（觀景步道前）。 */
export const HUB_GRAPPLE_POINTS: readonly (readonly [string, number, number, number])[] = [
  ['south', 0, 11.2, 14],
  ['north', 0, 11.2, -9],
  ['deck', 0, 12.6, -30.5],
];

// ── 看板、區域、檢查點 ──────────────────────────────────

function buildLabels(): LevelLabel[] {
  return [
    { text: '錨點站', sub: '拾荒公會・疾行者整備區', pos: [0, 9.4, 33.4], yaw: 180, height: 1.4, color: 0xeadfc8 },
    { text: '任務終端', sub: '選擇任務・出發', pos: [0, 4.2, -4.5], yaw: 0, height: 0.9, color: 0xeadfc8 },
    { text: '軍需官', sub: '買賣與買回', pos: [-23.4, 3.6, -4], yaw: 90, height: 1.1, color: 0xe8b070 },
    { text: '倉庫', sub: `容量 200・和背包批次轉移`, pos: [-22.4, 3.4, 22], yaw: 90, height: 1.1, color: 0xeadfc8 },
    { text: '站內靶場', sub: '不會掉落物品', pos: [25, 5.6, 6.6], yaw: 180, height: 0.9, color: 0xe8b070 },
    { text: '訓練室', sub: '長按 E 出發', pos: [33.3, 5.8, 16], yaw: -90, height: 1.0, color: 0xa8cfca },
    { text: '工坊', sub: '強化・重鑄・分解', pos: [33.3, 5.4, 29], yaw: -90, height: 0.9, color: 0xcfc8ba },
    { text: '外觀台', sub: '預留', pos: [-6.5, 2.6, 30.6], yaw: 0, height: 0.55, color: 0xcfc8ba },
    { text: '觀景台', sub: '氣態巨星與碎晶航跡', pos: [0, 7.6, -17.9], yaw: 0, height: 0.8, color: 0xeadfc8 },
    { text: '▲ 捷徑：跑牆上二樓', pos: [-9.6, 6.1, 31.5], yaw: 0, height: 0.42, color: 0xa8cfca },
    { text: '▲ 捷徑：跑牆上二樓', pos: [9.6, 6.1, 31.5], yaw: 0, height: 0.42, color: 0xa8cfca },
    { text: '8 m', pos: [32.4, 0.9, HUB_RANGE.firingLineZ - 8], yaw: 0, height: 0.45, color: 0xe8b070 },
    { text: '14 m', pos: [32.4, 0.9, HUB_RANGE.firingLineZ - 14], yaw: 0, height: 0.45, color: 0xe8b070 },
    { text: '20 m', pos: [32.4, 0.9, HUB_RANGE.firingLineZ - 20], yaw: 0, height: 0.45, color: 0xe8b070 },
    { text: 'ANCHOR-7', pos: [16.3, 10.2, 8], yaw: -90, height: 1.1, color: 0xeadfc8 },
    { text: 'ANCHOR-7', pos: [-16.3, 10.2, 8], yaw: 90, height: 1.1, color: 0xeadfc8 },
  ];
}

export const HUB_ZONES: readonly Zone[] = [
  { id: 'arrival', name: '抵達區', pos: [0, 7, 26], size: [32, 14, 16], spawn: { pos: HUB_SPAWNS.arrival.pos, yaw: 0 } },
  { id: 'catwalk', name: '觀景步道', pos: [0, 9.5, -34.2], size: [40, 4, 3], spawn: { pos: [0, HUB_LAYOUT.catwalk.y, -34.2], yaw: 0 } },
  { id: 'deck', name: '觀景台', pos: [0, 8, -27], size: [68, 16, 18], spawn: { pos: [0, HUB_LAYOUT.deckY, -22], yaw: 0 } },
  { id: 'mezzanine', name: '二樓迴廊', pos: [0, 7, 2], size: [32, 4, 40], spawn: { pos: [-14, HUB_LAYOUT.mezzanineY, 10], yaw: 0 } },
  { id: 'concourse', name: '大廳', pos: [0, 7, 0], size: [32, 14, 36], spawn: { pos: [0, 0, 6], yaw: 0 } },
  { id: 'vendor', name: '軍需官', pos: [-25, 3.25, -4], size: [18, 6.5, 28], spawn: { pos: [-19, 0, -4], yaw: 90 } },
  { id: 'stash', name: '倉庫', pos: [-25, 3.25, 22], size: [18, 6.5, 24], spawn: { pos: [-19, 0, 22], yaw: 90 } },
  { id: 'range', name: '站內靶場', pos: [25, 3.25, -4], size: [18, 6.5, 28], spawn: { pos: [25, 0, 8], yaw: 0 } },
  { id: 'training-door', name: '訓練室入口', pos: [25, 3.25, 22], size: [18, 6.5, 24], spawn: { pos: HUB_SPAWNS.fromTraining.pos, yaw: 90 } },
];

export const HUB_CHECKPOINTS: readonly Checkpoint[] = [
  { id: 'hub-arrival', pos: HUB_SPAWNS.arrival.pos, yaw: 0 },
  { id: 'hub-deck', pos: [0, HUB_LAYOUT.deckY, -22], yaw: 0 },
  { id: 'hub-training', pos: HUB_SPAWNS.fromTraining.pos, yaw: 90 },
];

export function createHubData(): LevelData {
  return {
    id: HUB_ID,
    name: HUB_NAME,
    version: 1,
    primitives: buildPrimitives(),
    spawnPoints: [
      { id: 'arrival', pos: HUB_SPAWNS.arrival.pos, yaw: HUB_SPAWNS.arrival.yaw },
      { id: 'from-training', pos: HUB_SPAWNS.fromTraining.pos, yaw: HUB_SPAWNS.fromTraining.yaw },
    ],
    checkpoints: HUB_CHECKPOINTS,
    killVolumes: [{ id: 'void', pos: [0, HUB_LAYOUT.killY - 30, 0], size: [400, 60, 400] }],
    zones: HUB_ZONES,
    labels: buildLabels(),
    navigation: false,
  };
}

/** 錨點站關卡。 */
export class Hub extends DataLevel {
  constructor() {
    super(createHubData());
  }
}
