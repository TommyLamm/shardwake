// 等級與技能的存檔（M5-01；參與者 'progression'，欄位 SaveData.progression，格式仍是 1）。
//
// progression: { level, xp, missionXp, skills: { [節點]: 級數 } }
// - 第一次讀到沒有 level 的存檔（M4-05 以前，或等級欄位損壞）：把 missions.xp（M4-05 累計的任務經驗）換算成起始等級與經驗。
// - missionXp 是「missions.xp 已經計入等級到哪裡」的記號，與等級寫在同一份存檔裡：之後讀檔只補記號之後的差額，所以重複載入
//   結果相同；用舊版本玩過再回來（missions.xp 增加、progression 原樣保留）時補上那段經驗。記號缺少或損壞時視為已同步，不補。
// - 不認得的欄位與節點原樣保留；損壞的值修復（Progression.restore），不讓啟動失敗。
import { cloneJson, isJsonObject, type JsonObject } from '@/save/migrations';
import type { SaveData } from '@/save/schema';
import type { SaveParticipant } from '@/save/SaveSystem';
import { XP_HARD_CAP } from '@/progression/config';
import type { Progression, ProgressionState } from '@/progression/Progression';
import { skillNode } from '@/progression/skills';

const KNOWN = new Set(['level', 'xp', 'missionXp', 'skills']);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const clampXp = (x: unknown): number => (isNum(x) ? Math.max(0, Math.min(XP_HARD_CAP, Math.floor(x))) : 0);

export interface ParsedProgression {
  state: ProgressionState;
  /** 從任務經驗換算（舊存檔）或補上的經驗。 */
  credited: number;
  warnings: string[];
}

/** 解讀 progression（永遠不丟例外）。missionsXp 為同一份存檔的 missions.xp。 */
export function parseProgression(raw: unknown, missionsXp: number): ParsedProgression {
  const warnings: string[] = [];
  const src: JsonObject = isJsonObject(raw) ? raw : {};
  const total = clampXp(missionsXp);
  const extra: JsonObject = {};
  for (const [k, v] of Object.entries(src)) if (!KNOWN.has(k)) extra[k] = cloneJson(v);
  const ranks: Record<string, number> = {};
  const unknown: Record<string, unknown> = {};
  if (isJsonObject(src.skills)) {
    for (const [id, v] of Object.entries(src.skills)) {
      if (!skillNode(id)) unknown[id] = cloneJson(v);
      else if (isNum(v)) ranks[id] = v;
      else warnings.push(`progression.skills.${id} 不是數字，已退回點數`);
    }
  } else if (src.skills !== undefined) warnings.push('progression.skills 不是物件，已略過');

  if (!isNum(src.level) || src.level < 1) {
    if (src.level !== undefined) warnings.push('progression.level 損壞，改由任務經驗換算');
    return { state: { level: 1, xp: total, ranks, unknown, extra }, credited: total, warnings };
  }
  if (!isNum(src.xp) || src.xp < 0) warnings.push('progression.xp 損壞，改用 0');
  const mark = isNum(src.missionXp) && src.missionXp >= 0 ? Math.floor(src.missionXp) : total;
  const credited = Math.max(0, total - mark);
  return { state: { level: src.level, xp: clampXp(src.xp) + credited, ranks, unknown, extra }, credited, warnings };
}

export function serializeProgression(s: Readonly<ProgressionState>, missionXp: number): JsonObject {
  const skills: JsonObject = {};
  for (const [id, v] of Object.entries(s.unknown)) skills[id] = cloneJson(v);
  for (const [id, r] of Object.entries(s.ranks)) if (r > 0) skills[id] = r;
  return { ...cloneJson(s.extra), level: s.level, xp: s.xp, missionXp: clampXp(missionXp), skills };
}

/**
 * 存檔參與者。missionsXp：目前的累計任務經驗（與 'missions' 參與者寫入的同一個值，兩者的先後順序不影響結果）。
 * onRead：讀檔後（套用技能效果、HUD 重設）。
 */
export function progressionParticipant(p: Progression, missionsXp: () => number, onRead?: (parsed: ParsedProgression, repaired: boolean) => void): SaveParticipant {
  return {
    id: 'progression',
    write(data: SaveData): void {
      data.progression = serializeProgression(p.snapshot(), missionsXp());
    },
    read(data: Readonly<SaveData>): void {
      const parsed = parseProgression(data.progression, data.missions?.xp ?? 0);
      const repaired = p.restore(parsed.state);
      if (parsed.warnings.length > 0 || repaired) console.warn('[shardwake] 等級與技能存檔已修復', parsed.warnings);
      onRead?.(parsed, repaired);
    },
  };
}
