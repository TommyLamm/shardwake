// 音樂的數值（M5-06）：排程、分層與遲滯、轉場、側鏈避讓、暫停與時間減緩的處理。調參面板「音樂」可調。
// 音樂匯流排的修正（musicDb）與主壓縮器／限幅器在 AUDIO_CONFIG；玩家的音樂音量在設定（musicVolume）。
import type { ConfigSchema } from '@/debug/DebugPanel';

export interface MusicScheduleConfig {
  /** 提前排程的長度（s，AudioContext 時間）：主執行緒卡住時，這段時間內音樂不會斷。 */
  lookahead: number;
  /** 卸載關卡前先排好的長度（s）：載入關卡會長時間佔用主執行緒。 */
  prefill: number;
  /** 同時存在的音符上限（每個音 = 一個音源 + 一個增益節點）；超過時丟棄新的音。 */
  maxVoices: number;
  /** 力度的隨機變化（±比例）。 */
  humanize: number;
  /** 預渲染樂器的取樣率（Hz）與每段工作的時間預算（ms）。 */
  sampleRate: number;
  sliceMs: number;
}

export interface MusicLayerConfig {
  /** 強度 ≥ enter 進入交戰層；≤ exit 且持續 exitDelay 秒才回到探索層（遲滯）。 */
  enter: number;
  exit: number;
  exitDelay: number;
  /** 進入交戰層後至少維持的時間（s）。 */
  minCombat: number;
  /** 沒有遭遇戰時，敵人發現玩家或開火後視為小規模戰鬥的強度與持續時間（s）。 */
  skirmish: number;
  skirmishHold: number;
  /** 交戰層音量：強度 enter → full 對應 combatQuietDb → 0 dB。 */
  full: number;
  combatQuietDb: number;
  /** 探索時（含選單與錨點站）與交戰時探索層的音量（dB）。 */
  exploreDb: number;
  exploreInCombatDb: number;
  /** 分層淡入／淡出的時間（s；淡入從下一拍開始，淡出從下一小節開始）。 */
  fadeIn: number;
  fadeOut: number;
}

export interface MusicTransitionConfig {
  /** 換曲：等到下一小節，但最多等這麼久（s），超過就從下一拍開始。 */
  maxWait: number;
  fadeOut: number;
  fadeIn: number;
  /** Boss 戰開始時的淡出（s；從下一拍開始）。 */
  bossFadeOut: number;
}

export interface MusicDuckConfig {
  /** 起音、保持、釋放（s）。 */
  attack: number;
  hold: number;
  release: number;
  /** 避讓量的上限（dB）。 */
  maxDb: number;
  /** 世界音源在這個距離（m）內完整避讓，更遠依距離減少。 */
  fullDistance: number;
  /** 類別 → 避讓量（dB，正值 = 壓低多少）；沒有列出的類別不避讓。 */
  categories: Record<string, number>;
  /** 音效 id → 避讓量（dB），優先於類別。 */
  sounds: Record<string, number>;
}

export interface MusicMoodConfig {
  /** 暫停（選單、背包、結算）時的音量（dB）與低通（Hz）。 */
  pausedDb: number;
  pausedCutoff: number;
  /** 時間減緩時的音量（dB）與低通（Hz）；速度與音高不變。 */
  slowDb: number;
  slowCutoff: number;
  /** 時間倍率低於這個值（且 > 0）才算時間減緩。 */
  slowThreshold: number;
  /** 平常的低通（Hz）。 */
  openCutoff: number;
  /** 切換的平滑時間常數（s）。 */
  smoothing: number;
}

export interface MusicConfig {
  schedule: MusicScheduleConfig;
  layers: MusicLayerConfig;
  transition: MusicTransitionConfig;
  duck: MusicDuckConfig;
  mood: MusicMoodConfig;
}

export function defaultMusicConfig(): MusicConfig {
  return {
    schedule: { lookahead: 0.8, prefill: 3, maxVoices: 112, humanize: 0.1, sampleRate: 32000, sliceMs: 12 },
    layers: {
      enter: 0.15,
      exit: 0.06,
      exitDelay: 4,
      minCombat: 8,
      skirmish: 0.4,
      skirmishHold: 6,
      full: 0.75,
      combatQuietDb: -5,
      exploreDb: -3,
      exploreInCombatDb: -5,
      fadeIn: 0.5,
      fadeOut: 3,
    },
    transition: { maxWait: 2.6, fadeOut: 1.8, fadeIn: 0.4, bossFadeOut: 0.7 },
    duck: {
      attack: 0.03,
      hold: 0.12,
      release: 0.55,
      maxDb: 12,
      fullDistance: 15,
      categories: { explosion: 6 },
      sounds: {
        'explosion.small': 3,
        'grenade.gravity': 4,
        'enemy.slam': 4,
        shieldBreak: 4,
        'hurt.health': 3,
        death: 9,
        'elite.emp': 5,
        'encounter.wave': 3,
        'encounter.clear': 4,
        'boss.intro': 7,
        'boss.phase': 7,
        'boss.enrage': 6,
        'boss.defeated': 8,
        'boss.victory': 7,
        'boss.laserWarn': 3,
        'boss.missileLock': 3,
        'boss.arcWarn': 3,
        'boss.frostWarn': 3,
        'boss.castWarn': 3,
        'boss.burstWarn': 3,
        'boss.sproutWarn': 3,
        'boss.coreOpen': 3,
        'overdrive.start': 4,
        'ui.levelUp': 4,
        'loot.drop.legendary': 4,
        'loot.drop.prototype': 4,
      },
    },
    mood: { pausedDb: -5, pausedCutoff: 900, slowDb: -2, slowCutoff: 700, slowThreshold: 0.9, openCutoff: 14000, smoothing: 0.12 },
  };
}

export const MUSIC_CONFIG: MusicConfig = defaultMusicConfig();

// ── 面板規格 ─────────────────────────────────────────────

export const MUSIC_SCHEDULE_PANEL: ConfigSchema<MusicScheduleConfig> = {
  lookahead: { label: '提前排程 s', min: 0.1, max: 3, step: 0.05 },
  prefill: { label: '載入前排程 s', min: 0.5, max: 6, step: 0.1 },
  maxVoices: { label: '音符上限', min: 8, max: 128, step: 1 },
  humanize: { label: '力度變化 ±', min: 0, max: 0.5, step: 0.01 },
  sampleRate: { label: '樂器取樣率', options: { '22050': 22050, '32000': 32000, '44100': 44100 }, description: '重新整理後生效' },
  sliceMs: { label: '每段預算 ms', min: 2, max: 100, step: 1 },
};

export const MUSIC_LAYER_PANEL: ConfigSchema<MusicLayerConfig> = {
  enter: { label: '進入交戰強度', min: 0.01, max: 1, step: 0.01 },
  exit: { label: '離開交戰強度', min: 0, max: 1, step: 0.01, description: '必須低於進入強度' },
  exitDelay: { label: '離開延遲 s', min: 0, max: 20, step: 0.5 },
  minCombat: { label: '交戰最短 s', min: 0, max: 30, step: 0.5 },
  skirmish: { label: '小規模戰鬥強度', min: 0, max: 1, step: 0.01 },
  skirmishHold: { label: '小規模戰鬥持續 s', min: 0, max: 30, step: 0.5 },
  full: { label: '全強度', min: 0.05, max: 1, step: 0.01 },
  combatQuietDb: { label: '交戰層最小 dB', min: -24, max: 0, step: 0.5 },
  exploreDb: { label: '探索層 dB', min: -40, max: 0, step: 0.5 },
  exploreInCombatDb: { label: '交戰時探索層 dB', min: -40, max: 0, step: 0.5 },
  fadeIn: { label: '分層淡入 s', min: 0.02, max: 5, step: 0.05 },
  fadeOut: { label: '分層淡出 s', min: 0.02, max: 10, step: 0.05 },
};

export const MUSIC_TRANSITION_PANEL: ConfigSchema<MusicTransitionConfig> = {
  maxWait: { label: '最多等待 s', min: 0, max: 8, step: 0.1, description: '下一小節更久時改從下一拍開始' },
  fadeOut: { label: '換曲淡出 s', min: 0.05, max: 6, step: 0.05 },
  fadeIn: { label: '換曲淡入 s', min: 0.01, max: 6, step: 0.05 },
  bossFadeOut: { label: 'Boss 淡出 s', min: 0.05, max: 4, step: 0.05 },
};

export const MUSIC_DUCK_PANEL: ConfigSchema<Omit<MusicDuckConfig, 'categories' | 'sounds'>> = {
  attack: { label: '避讓起音 s', min: 0.005, max: 0.3, step: 0.005 },
  hold: { label: '避讓保持 s', min: 0, max: 1, step: 0.01 },
  release: { label: '避讓釋放 s', min: 0.05, max: 3, step: 0.05 },
  maxDb: { label: '避讓上限 dB', min: 0, max: 30, step: 0.5 },
  fullDistance: { label: '完整避讓距離 m', min: 1, max: 100, step: 1 },
};

export const MUSIC_MOOD_PANEL: ConfigSchema<MusicMoodConfig> = {
  pausedDb: { label: '暫停 dB', min: -40, max: 0, step: 0.5 },
  pausedCutoff: { label: '暫停低通 Hz', min: 100, max: 14000, step: 50 },
  slowDb: { label: '時間減緩 dB', min: -40, max: 0, step: 0.5 },
  slowCutoff: { label: '時間減緩低通 Hz', min: 100, max: 14000, step: 50 },
  slowThreshold: { label: '時間減緩門檻', min: 0.05, max: 1, step: 0.05 },
  openCutoff: { label: '平常低通 Hz', min: 1000, max: 15000, step: 100 },
  smoothing: { label: '切換平滑 s', min: 0.01, max: 2, step: 0.01 },
};
