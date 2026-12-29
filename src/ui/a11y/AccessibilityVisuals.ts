// 把無障礙設定套用到畫面（M5-07）：色盲配色、減少閃光、HUD 縮放與底板、字體大小、減少動態。
// 顏色與閃光的數值都在各系統的設定資料（RARITIES、FEEDBACK_CONFIG、WEAPON_FX_STYLES…），這裡用 ConfigOverrides 暫時改寫、關閉時還原，
// 所以預設值（全部關閉、倍率 1）下沒有任何東西被改動。
import { ELITE_VISUAL_STYLE } from '@/elites/EliteVisuals';
import { MISSION_VISUAL_CONFIG } from '@/missions/flow/MissionVisuals';
import type { Settings } from '@/core/Settings';
import { ACCESSIBILITY_KEYS } from '@/core/accessibilitySettings';
import { BOSS_VISUAL_STYLE } from '@/boss/visuals/style';
import { ENEMY_VISUAL_STYLE } from '@/ai/EnemyVisuals';
import { TELEGRAPH_STYLE } from '@/ai/Telegraphs';
import { FX_CONFIG, WEAPON_FX_STYLES } from '@/fx/FxConfig';
import { GRAPPLE_ROPE_CONFIG } from '@/fx/GrappleRope';
import { FX_LOOK_UNIFORMS } from '@/fx/instanced';
import { LOOT_BEAM_CONFIG } from '@/fx/LootBeam';
import { CVD_ROLE_COLORS } from '@/fx/language/palettes';
import { COLOR_ROLE_IDS, ROLE_PALETTE, inkColor } from '@/fx/language/VisualLanguage';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import { CVD_PALETTES } from '@/ui/a11y/colorBlind';
import { applyFontScale } from '@/ui/a11y/fontScale';
import { FEEDBACK_CONFIG } from '@/ui/FeedbackConfig';
import { HUD_CONFIG } from '@/ui/HudConfig';
import { HUD_PALETTE, applyHudPalette, type HudPalette } from '@/ui/readability';
import { GUN_FX_CONFIG } from '@/weapons/GunFx';
import { GUN_RELIC_CONFIG } from '@/weapons/GunRelic';
import { VIEWMODEL_CONFIG } from '@/weapons/ViewmodelConfig';

export type Override = { [K in string]: readonly [obj: Record<K, unknown>, key: K, value: unknown] }[string];

/** 暫時改寫設定物件的欄位，restore() 還原成改寫前的值。 */
export class ConfigOverrides {
  private saved: { obj: Record<string, unknown>; key: string; base: unknown }[] = [];

  get active(): number {
    return this.saved.length;
  }

  apply(list: readonly Override[]): void {
    this.restore();
    for (const [obj, key, value] of list) {
      const o = obj as Record<string, unknown>;
      this.saved.push({ obj: o, key, base: o[key] });
      o[key] = value;
    }
  }

  restore(): void {
    for (const s of this.saved.reverse()) s.obj[s.key] = s.base;
    this.saved = [];
  }
}

const ov = <T extends object, K extends keyof T & string>(obj: T, key: K, value: T[K]): Override => [obj as unknown as Record<string, unknown>, key, value];

/** 減少閃光的倍率。 */
export const REDUCED_FLASH = { muzzle: 0.2, explosion: 0.45, explosionLight: 0.2, hit: 0.35 };

export function flashOverrides(k = REDUCED_FLASH): Override[] {
  const out: Override[] = [
    // 全畫面的受擊閃光關閉；方向指示、暗角與護盾裂痕保留（資訊不減少），暗角不脈動。
    ov(FEEDBACK_CONFIG.screen, 'shieldHitFlash', 0),
    ov(FEEDBACK_CONFIG.screen, 'healthHitFlash', 0),
    ov(FEEDBACK_CONFIG.screen, 'lowHealthPulseHz', 0),
    ov(FEEDBACK_CONFIG.hitMarker, 'killShake', 0),
    ov(FX_CONFIG, 'explosionIntensity', FX_CONFIG.explosionIntensity * k.explosion),
    ov(FX_CONFIG, 'explosionLight', FX_CONFIG.explosionLight * k.explosionLight),
    // 攻擊預警最後的 12 Hz 閃爍關閉；預警的填滿進度照常顯示。
    ov(TELEGRAPH_STYLE, 'flashFraction', 0),
    ov(BOSS_VISUAL_STYLE, 'flashIntensity', BOSS_VISUAL_STYLE.flashIntensity * k.hit),
    ov(ENEMY_VISUAL_STYLE, 'shieldFlash', ENEMY_VISUAL_STYLE.shieldFlash * k.hit),
    // Boss 場地預警與通電地板、換階段與死亡時的機體、自爆與反射預警：高頻閃爍改成持續亮。
    ov(FX_LOOK_UNIFORMS.uFlicker, 'value', 0),
    ov(VIEWMODEL_CONFIG, 'flashLightIntensity', VIEWMODEL_CONFIG.flashLightIntensity * k.muzzle),
    // M7-18：電漿彈照亮沿途、特效照在槍身上的明暗變化也收斂。
    ov(FX_CONFIG, 'boltLight', FX_CONFIG.boltLight * k.explosionLight),
    ov(VIEWMODEL_CONFIG, 'fxLightScale', VIEWMODEL_CONFIG.fxLightScale * k.hit),
    // M7-20：受干擾的信標，裂紋持續亮著，不來回閃（斷續的環照樣看得出狀態）；原型掉落不讓周圍變暗。
    ov(MISSION_VISUAL_CONFIG, 'crackFloor', 1),
    ov(LOOT_BEAM_CONFIG, 'dimAlpha', 0),
  ];
  for (const s of Object.values(WEAPON_FX_STYLES)) {
    out.push(ov(s, 'flashIntensity', s.flashIntensity * k.muzzle), ov(s, 'flashLight', s.flashLight * k.muzzle));
    // 軌道的彈道貫穿整個畫面：比較暗，環照樣看得到。
    if (s.tracerKind === 'rail') out.push(ov(s, 'tracerIntensity', s.tracerIntensity * k.explosion));
  }
  return out;
}

/** 減少動態：擊殺時的殘骸原地倒下、碎片少飛一點，擊殺標記的環不往外擴（M7-17）；不拋殼、原型碎晶幾乎不轉、繩索不甩動（M7-18；速度線由 main 關閉）。 */
export function motionOverrides(): Override[] {
  const h = FEEDBACK_CONFIG.hitMarker;
  const relic = GUN_RELIC_CONFIG;
  const rope = GRAPPLE_ROPE_CONFIG;
  return [
    ov(GUN_FX_CONFIG, 'casings', 0),
    ov(relic, 'idleSpin', relic.idleSpin * 0.2),
    ov(relic, 'shotSpin', 0),
    ov(relic, 'scatter', relic.scatter * 0.3),
    ov(relic, 'flow', relic.flow * 0.3),
    ov(rope, 'waveAmplitude', rope.waveAmplitude * 0.2),
    ov(rope, 'jitterAmplitude', 0),
    // M7-20：信標的花瓣、反射護盾的鏡片與腳下的碎環不轉。
    ov(MISSION_VISUAL_CONFIG, 'spin', 0),
    ov(ELITE_VISUAL_STYLE, 'shieldSpin', 0),
    ov(ELITE_VISUAL_STYLE, 'ringSpin', 0),
    ov(rope, 'retractAmplitude', rope.retractAmplitude * 0.2),
    ov(ENEMY_VISUAL_STYLE, 'deathForce', ENEMY_VISUAL_STYLE.deathForce * 0.35), ov(h, 'killRingFrom', h.killRingTo * 0.75), ov(h, 'killRingTo', h.killRingTo * 0.75), ov(h, 'killShake', 0),
  ];
}

export function colorOverrides(mode: Settings['colorBlindMode']): Override[] {
  if (mode === 'off') return [];
  const p = CVD_PALETTES[mode];
  const role = CVD_ROLE_COLORS[mode];
  const n = FEEDBACK_CONFIG.numbers;
  return [
    ...RARITY_IDS.map((id) => ov(RARITIES[id], 'color', p.rarity[id])),
    ov(FEEDBACK_CONFIG.hitMarker, 'colorHit', p.hit.hit),
    ov(FEEDBACK_CONFIG.hitMarker, 'colorCrit', p.hit.crit),
    ov(FEEDBACK_CONFIG.hitMarker, 'colorKill', p.hit.kill),
    ov(FEEDBACK_CONFIG.numbers, 'colorCrit', p.hit.crit),
    ov(FEEDBACK_CONFIG.numbers, 'colorKill', p.hit.kill),
    ov(n, 'colorShield', p.state.shield),
    // 元素與裝甲的數字用同一組角色替換色（M7-17）。
    ov(n, 'colorArmor', inkColor(role.armor)),
    ov(n, 'colorArc', inkColor(role.arc)),
    ov(n, 'colorThermal', inkColor(role.thermal)),
    ov(n, 'colorCorrosive', inkColor(role.corrosive)),
    ov(n, 'colorCryo', inkColor(role.cryo)),
    ov(FEEDBACK_CONFIG.indicator, 'color', p.state.danger),
    ov(FEEDBACK_CONFIG.screen, 'shieldColor', p.state.shield),
    // 戰鬥特效的角色色（M7-01；改用 roleColor() 的特效才會受影響）。
    ...COLOR_ROLE_IDS.map((r) => ov(ROLE_PALETTE.colors, r, role[r])),
  ];
}

/** HUD 配色：色盲模式的狀態色與底板不透明度倍率。 */
export function hudPalette(mode: Settings['colorBlindMode'], plate: number, base: HudPalette = HUD_PALETTE): HudPalette {
  const a = (v: number): number => Math.min(1, Math.max(0, v * plate));
  const c = mode === 'off' ? null : CVD_PALETTES[mode].state;
  return {
    ...base,
    panel: { ...base.panel, alphaFrom: a(base.panel.alphaFrom), alphaTo: a(base.panel.alphaTo) },
    messageAlpha: a(base.messageAlpha),
    ...(c ? { warn: c.warn, danger: c.danger, good: c.good } : {}),
  };
}

export interface AccessibilityVisualsOptions {
  hudRoot: HTMLElement;
  menuRoot: HTMLElement;
  /** HUD 縮放改變後重新計算版面。 */
  relayout: () => void;
  /** 稀有度色或形狀改變：更新地上掉落物、快取的卡片。 */
  onRarityColors: () => void;
  root?: HTMLElement;
}

export class AccessibilityVisuals {
  private readonly colors = new ConfigOverrides();
  private readonly flashes = new ConfigOverrides();
  private readonly motions = new ConfigOverrides();
  private mode: Settings['colorBlindMode'] = 'off';
  private flash = false;
  private motion = false;
  private touched = false;

  constructor(private readonly o: AccessibilityVisualsOptions) {}

  /** 套用設定（changed 省略 = 全部）。 */
  apply(s: Readonly<Settings>, changed?: readonly string[]): void {
    if (changed && !changed.some((k) => (ACCESSIBILITY_KEYS as readonly string[]).includes(k))) return;
    const root = this.o.root ?? document.documentElement;
    const flag = (name: string, on: boolean): void => {
      if (on) root.dataset[name] = '';
      else delete root.dataset[name];
    };
    flag('swReduceMotion', s.reduceMotion);
    if (s.reduceFlashes !== this.flash || s.reduceMotion !== this.motion) {
      // 兩組都會改擊殺標記的震動：一起還原再套用，順序固定才不會留下對方改過的值。
      this.motions.restore();
      this.flashes.restore();
      this.flash = s.reduceFlashes;
      this.motion = s.reduceMotion;
      if (this.flash) this.flashes.apply(flashOverrides());
      if (this.motion) this.motions.apply(motionOverrides());
    }
    flag('swReduceFlash', s.reduceFlashes);

    const recolor = s.colorBlindMode !== this.mode;
    if (recolor) {
      this.mode = s.colorBlindMode;
      this.colors.restore();
      this.colors.apply(colorOverrides(this.mode));
      ROLE_PALETTE.version++;
      if (this.mode === 'off') delete root.dataset.swCvd;
      else root.dataset.swCvd = this.mode;
      const c = this.mode === 'off' ? null : CVD_PALETTES[this.mode];
      const setVar = (el: HTMLElement, name: string, v: string | undefined): void => {
        if (v === undefined) el.style.removeProperty(name);
        else el.style.setProperty(name, v);
      };
      for (const id of RARITY_IDS) setVar(root, `--sw-r-${id}`, c?.rarity[id]);
      setVar(this.o.hudRoot, '--sw-hud-shield', c?.state.shield);
      for (const k of ['warn', 'danger', 'good'] as const) setVar(this.o.menuRoot, `--sw-${k}`, c?.state[k]);
    }
    const shapes = s.lootShapes || s.colorBlindMode !== 'off' ? 1 : 0;
    const reshape = LOOT_BEAM_CONFIG.shapes !== shapes;
    LOOT_BEAM_CONFIG.shapes = shapes;
    if (recolor || reshape) this.o.onRarityColors();

    // 底板與狀態色：第一次離開預設值之後才開始改寫（預設畫面完全不動）。
    if (this.touched || s.hudPlateOpacity !== 1 || s.colorBlindMode !== 'off') {
      this.touched = true;
      applyHudPalette(this.o.hudRoot, hudPalette(s.colorBlindMode, s.hudPlateOpacity));
    }
    if (HUD_CONFIG.layout.userScale !== s.hudScale) {
      HUD_CONFIG.layout.userScale = s.hudScale;
      this.o.relayout();
    }
    applyFontScale(s.fontScale);
  }

  dispose(): void {
    this.colors.restore();
    this.motions.restore();
    this.flashes.restore();
  }
}
