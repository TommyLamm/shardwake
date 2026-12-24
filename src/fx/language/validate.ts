// 視覺語言的檢查（M7-01，純函式）：色差、色盲下的形狀備援、必填欄位、對照表的引用、戰鬥色與稀有度色的分界。
// error 會讓測試失敗；warning 是還沒轉換的既有特效，M7-20 清空後把 strict 打開，全部改成 error。
import type { FxBinding } from '@/fx/language/bindings';
import { isConverted, targetColor } from '@/fx/language/bindings';
import { colorPairs, okDistance } from '@/fx/language/color';
import { COLOR_ROLE_IDS, COLOR_RULES, COMBAT_ROLE_IDS, FRAMES, PRIORITIES, PRIORITY_IDS, RESPONSES, RESPONSE_IDS, ROLES, TIMING, type ColorRole, type CombatRole, type Owner } from '@/fx/language/VisualLanguage';
import { RARITIES } from '@/loot/tables/rarity';
import type { CvdKind } from '@/ui/a11y/colorBlind';

export interface LanguageIssue {
  level: 'error' | 'warning';
  code: 'color' | 'cvd' | 'field' | 'reference' | 'response' | 'unconverted' | 'rarity';
  message: string;
}

export const CVD_KINDS: readonly CvdKind[] = ['protan', 'deutan', 'tritan'];

/** 角色單獨出現時的邊框：危險 = 敵方，其餘屬性由自己使用時 = 己方（比較色盲配對時用）。 */
export function roleFrame(role: CombatRole): Owner {
  return role === 'threat' ? 'enemy' : role === 'weak' || role === 'interact' ? 'neutral' : 'player';
}

/** 角色色兩兩色差 ≥ minDistance；任何色盲模擬下容易混淆的配對，形狀母題或邊框至少一項不同。 */
export function validateRoles(colors: Readonly<Record<ColorRole, string>>): LanguageIssue[] {
  const out: LanguageIssue[] = [];
  for (const p of colorPairs(colors)) {
    if (p.distance >= COLOR_RULES.minDistance) break;
    out.push({ level: 'error', code: 'color', message: `「${ROLES[p.a].name}」與「${ROLES[p.b].name}」的色差只有 ${p.distance.toFixed(1)}（至少 ${COLOR_RULES.minDistance}）` });
  }
  for (const kind of CVD_KINDS)
    for (const p of colorPairs(colors, kind)) {
      if (p.distance >= COLOR_RULES.cvdConfusable) break;
      if (ROLES[p.a].motif === ROLES[p.b].motif && FRAMES[roleFrame(p.a)].edge === FRAMES[roleFrame(p.b)].edge)
        out.push({ level: 'error', code: 'cvd', message: `${kind}：「${ROLES[p.a].name}」與「${ROLES[p.b].name}」色差 ${p.distance.toFixed(1)}，形狀母題與邊框又相同` });
    }
  return out;
}

const HEX = /^#[0-9a-f]{6}$/;

function validateTables(): LanguageIssue[] {
  const out: LanguageIssue[] = [];
  const err = (message: string): void => void out.push({ level: 'error', code: 'field', message });
  for (const id of COMBAT_ROLE_IDS) {
    const r = ROLES[id];
    if (r.id !== id || !r.name || !r.motifText) err(`角色「${id}」：id、名稱或母題說明不完整`);
    if (!HEX.test(r.color)) err(`角色「${id}」：顏色必須是小寫的 #rrggbb`);
    if (r.motion === 'breathe' && !(r.motionHz! > 0 && r.motionHz! <= 2)) err(`角色「${id}」：呼吸頻率必須在 (0, 2] Hz（不閃爍）`);
  }
  if (new Set(COMBAT_ROLE_IDS.map((r) => ROLES[r].motif)).size !== COMBAT_ROLE_IDS.length) err('形狀母題不可重複');
  for (const id of RESPONSE_IDS) {
    const r = RESPONSES[id];
    if (r.id !== id || !r.name || !r.action || !r.shapeText) err(`應對形狀「${id}」：欄位不完整`);
  }
  if (new Set(RESPONSE_IDS.map((r) => RESPONSES[r].shape)).size !== RESPONSE_IDS.length) err('應對形狀不可重複：形狀不同才代表應對方式不同');
  for (let i = 1; i < PRIORITY_IDS.length; i++)
    if (!(PRIORITIES[PRIORITY_IDS[i]!].renderOrder < PRIORITIES[PRIORITY_IDS[i - 1]!].renderOrder)) err(`優先級 ${PRIORITY_IDS[i]}：renderOrder 必須低於 ${PRIORITY_IDS[i - 1]}`);
  if (PRIORITIES.P0.cutOrder !== null || PRIORITIES.P1.cutOrder !== null) err('P0、P1 不可被預算刪減');
  if (!(PRIORITIES.P3.glow < 1)) err('P3 不可泛光');
  if (!(TIMING.criticalFraction > 0 && TIMING.criticalFraction < 0.5 && TIMING.burstPeak <= 0.12)) err('時間語法的比例不合法');
  return out;
}

function validateBindings(list: readonly FxBinding[], strict: boolean): LanguageIssue[] {
  const out: LanguageIssue[] = [];
  const soft = strict ? 'error' : 'warning';
  const ids = new Set<string>();
  const rarity = Object.values(RARITIES).map((r) => ({ name: r.name, color: r.color.toLowerCase() }));
  for (const b of list) {
    if (ids.has(b.id)) out.push({ level: 'error', code: 'reference', message: `「${b.id}」重複` });
    ids.add(b.id);
    if (!ROLES[b.role] || !FRAMES[b.owner] || !PRIORITIES[b.priority]) {
      out.push({ level: 'error', code: 'reference', message: `「${b.id}」引用了不存在的角色、邊框或優先級` });
      continue;
    }
    if (!Number.isInteger(b.current) || b.current < 0 || b.current > 0xffffff) out.push({ level: 'error', code: 'field', message: `「${b.id}」目前的顏色不合法` });
    if (b.response !== null && !RESPONSES[b.response]) out.push({ level: 'error', code: 'reference', message: `「${b.id}」引用了不存在的應對形狀` });
    if ((b.group === 'enemyAttack' || b.group === 'bossAttack' || b.owner === 'environment') && b.response === null) out.push({ level: 'error', code: 'response', message: `「${b.name}」會傷到玩家，必須有應對形狀` });
    if (b.priority === 'P0' && b.owner !== 'enemy' && b.owner !== 'environment') out.push({ level: 'error', code: 'reference', message: `「${b.name}」：P0 只給敵方與環境的危險` });
    if (isConverted(b)) continue;
    const color = `#${b.current.toString(16).padStart(6, '0')}`;
    out.push({ level: soft, code: 'unconverted', message: `「${b.name}」還是 ${color}，應為 #${targetColor(b).toString(16).padStart(6, '0')}（${b.plan}）` });
    for (const r of rarity) if (okDistance(color, r.color) < 2) out.push({ level: soft, code: 'rarity', message: `「${b.name}」的 ${color} 與稀有度「${r.name}」同色` });
  }
  return out;
}

/** 完整檢查。strict = 尚未轉換與稀有度同色也算錯誤（M7-20 起）。 */
export function validateVisualLanguage(bindings: readonly FxBinding[], strict = false): LanguageIssue[] {
  const colors = Object.fromEntries(COLOR_ROLE_IDS.map((r) => [r, ROLES[r].color])) as Record<ColorRole, string>;
  return [...validateTables(), ...validateRoles(colors), ...validateBindings(bindings, strict)];
}
