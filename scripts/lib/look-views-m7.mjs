// M7 固定視角（M7-01）：32 個，每份 M7 計畫用它比較改動前後。視角名稱就是檔名，定案後不要改名、不要改位置；
// 要新的角度就加新的名稱。座標與 look-check.mjs 的 VIEWS 相同：feet = 腳底、yaw 0 朝 −z（往左為正）、pitch 往上為正（度）。
//   level    目的地（'training'、'hub'、'room:<模組 id>'、'boss:<生態區 id>' = 固定種子任務的 Boss 競技場）。
//   hover    腳底不在地面上（空中取景）：不模擬，直接畫。
//   dynamic  有敵人、特效或機關在動：隨改版本來就會變，不列入「畫面不變」的比較。
//   setup    頁面端的準備（look-m7.mjs 的 SETUPS）。
//   seconds  傳送後模擬幾秒再凍結（預設 0.8）。
const BIOMES = {
  sky: { id: 'skyCity', prefix: 'city', combat: 'plaza', corridor: 'street', high: { feet: [-20, 10, 15], yaw: -52, pitch: -12 } },
  cool: { id: 'coolantCore', prefix: 'cool', combat: 'basin', corridor: 'gallery', high: { feet: [-20, 10, 15], yaw: -52, pitch: -12 } },
  forge: { id: 'forgeWorks', prefix: 'forge', combat: 'crucible', corridor: 'conveyor', high: { feet: [-20, 10, 15], yaw: -52, pitch: -12 } },
  garden: { id: 'domeGarden', prefix: 'dome', combat: 'grove', corridor: 'arcade', high: { feet: [-12, 12, 24], yaw: -25, pitch: -14 } },
};

/** Boss 競技場取自這個種子的任務地圖（只用競技場，與房間內容無關）。 */
export const M7_BOSS_SEED = '1A2B-3C4D';

export const M7_VIEWS = {};
for (const [key, b] of Object.entries(BIOMES)) {
  const room = (name) => `room:${b.prefix}-${name}`;
  M7_VIEWS[`${key}-entry`] = { title: '入口', level: room('entry'), feet: [0, 1.5, 15], yaw: 0, pitch: 6 };
  M7_VIEWS[`${key}-combat`] = { title: '戰鬥區地面', level: room(b.combat), feet: [0, 0, 24], yaw: 0, pitch: 8 };
  M7_VIEWS[`${key}-high`] = { title: '戰鬥區高處', level: room(b.combat), hover: true, ...b.high };
  M7_VIEWS[`${key}-corridor`] = { title: '走廊', level: room(b.corridor), feet: [-3, 0, 19], yaw: 0, pitch: 8 };
  M7_VIEWS[`${key}-ante`] = { title: 'Boss 前廳', level: room('antechamber'), feet: [0, 0, 16], yaw: 0, pitch: 6 };
}
Object.assign(M7_VIEWS, {
  silhouette: { title: '剪影測試（40 m 與 14 m）', level: 'room:city-plaza', feet: [0, 0, 26], yaw: 0, pitch: 3, setup: 'silhouette', dynamic: true, seconds: 0.1 },
  'hub-atrium': { title: '錨點站中庭', level: 'hub', feet: [0, 0, 27], yaw: 0, pitch: 5 },
  'hub-deck': { title: '錨點站觀景台', level: 'hub', feet: [0, 0.9, -22], yaw: 0, pitch: 9 },
  'hub-terminal': { title: '錨點站任務終端', level: 'hub', feet: [0, 5, -14], yaw: 180, pitch: -10 },
  'hub-relics': { title: '錨點站壁龕（紀念物）', level: 'hub', feet: [6, 0, -1.75], yaw: -90, pitch: 34 },
  'training-lessons': { title: '訓練場識別教學', level: 'training', feet: [-8.5, 0, 62], yaw: 90, pitch: -4 },
  'training-spawn': { title: '訓練場出生區', level: 'training', feet: null, zone: 'spawn', yaw: 0, pitch: 3 },
  'training-wallrun': { title: '訓練場跑牆長廊', level: 'training', feet: null, zone: 'wallrun', yaw: 0, pitch: 2 },
  closeup: { title: '近距離材質', level: 'training', feet: [-34.4, 0, 12], yaw: 38, pitch: -8 },
  battle: { title: '滿場戰鬥', level: 'training', feet: null, zone: 'arena', yaw: 0, pitch: 1, setup: 'battle', dynamic: true, seconds: 1.75 },
});
for (const [key, b] of Object.entries(BIOMES)) M7_VIEWS[`boss-${key}`] = { title: 'Boss 場', level: `boss:${b.id}`, setup: 'boss', dynamic: true, yaw: 0, pitch: 9, seconds: 4.6 };

/** 文件用的代表視角（docs/screenshots/M7-xx-*.png）。 */
export const M7_DOC_VIEWS = ['sky-combat', 'cool-combat', 'forge-combat', 'garden-combat', 'hub-atrium', 'boss-sky', 'silhouette', 'battle'];
