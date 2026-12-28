// Boss 外觀的介面（M7-15）：每個 Boss 一個 BossBody，由 BossVisuals 依目前的 Boss 建立、換掉。
// 外觀只讀玩法狀態（BossSystem／Boss），不改任何玩法數值、不抽遊戲亂數。
import type * as THREE from 'three';
import type { ThreatSystem } from '@/fx/threat/ThreatSystem';
import type { BossSystem } from '@/boss/BossSystem';
import type { BossVisualStyle } from '@/boss/visuals/style';
import type { WardenShare } from '@/boss/visuals/WardenPuppet';
import type { QualityLevel } from '@/core/quality';
import type { CombatRole } from '@/fx/language/VisualLanguage';
import type { Vec3Like } from '@/physics/Physics';

export interface GlowScaleSource {
  readonly glowScale: number;
}

export interface BossVisualsOptions {
  /** 死亡演出的爆炸（main 交給 WeaponFx）：big = 最後的大爆炸。 */
  onExplosion?: (point: Readonly<Vec3Like>, radius: number, big: boolean) => void;
  style?: BossVisualStyle;
  /** 新建的受光材質套用物件表面（main.ts：bossHull；每次換 Boss 都會呼叫）。 */
  decorate?: (m: THREE.MeshStandardMaterial) => void;
  /** 遠景：神軀共用它的光照與天空漸層，在場時藏起遠景主角。測試沒有。 */
  vista?: { readonly material: THREE.ShaderMaterial; setMainVisible(on: boolean): void; rage?: number };
  /** Bloom 閾值（自發光的亮度以它為準；省略 = 1）。 */
  bloomThreshold?: () => number;
  /** 和敵人共用的受光材質、陰影材質與狀態貼圖（EnemyVisuals；省略 = 自己一份，測試用）。 */
  share?: WardenShare;
  /** 會傷到玩家的光構改掛到這裡（main：特效場景的最上層，玩家的爆炸不會蓋住；省略 = 留在自己的群組，測試用）。 */
  overlay?: (danger: THREE.Object3D) => void;
  /** 播放特效配方（fx/recipes/boss.ts）。 */
  play?: (id: string, pos: Readonly<Vec3Like>, opts?: Readonly<{ scale?: number; warn?: number; normal?: Readonly<Vec3Like> }>) => void;
  /** 鏡頭震動（point = null：全場）。 */
  shake?: (point: Readonly<Vec3Like> | null, amount: number, radius: number) => void;
  /** 玩家的眼睛（決定神軀何時現身）。 */
  viewer?: () => Readonly<Vec3Like>;
  /** 這個關卡沒有 Boss（錨點站）：釋放外觀。 */
  absent?: () => boolean;
  /** 畫質與無障礙設定。 */
  settings?: () => BossVisualSettings;
}

export interface BossVisualSettings {
  readonly quality: QualityLevel;
  readonly reduceMotion: boolean;
  readonly reduceFlash: boolean;
}
export const DEFAULT_BOSS_SETTINGS: BossVisualSettings = { quality: 'high', reduceMotion: false, reduceFlash: false };

export interface BossBody {
  readonly root: THREE.Object3D;
  /** 目前生效的外觀數值。 */
  readonly style: BossVisualStyle;
  /** 受光的機體材質（main.ts 套用物件表面 bossHull）。 */
  litMaterials(): THREE.MeshStandardMaterial[];
  render(alpha: number, time: number, dt: number): void;
  /** 掛在 EnemyManager.telegraphHooks 的預警外觀（與敵人的預警同一個 draw call）。 */
  telegraph(tg: ThreatSystem): void;
  /** 競技場換了（任務地圖的競技場可能旋轉 90° 的倍數）。 */
  syncArena(): void;
  /** 載入時把模型與特效放在 at 畫一次；之後 endWarmup。 */
  warmup(at: Readonly<Vec3Like>): void;
  endWarmup(): void;
  /** 地面攻擊的屬性色（光構的填色；省略 = 電弧）。 */
  readonly fill?: CombatRole;
  /** 演出時畫面要壓暗多少（0–1；乘在曝光上）。 */
  readonly dim?: number;
  /** 牆外的神軀擋住射線的距離（只用在本來什麼都沒打到的子彈）；沒有神軀或沒打到 = null。 */
  backdrop?(from: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, max: number, normal: Vec3Like): number | null;
  dispose(): void;
}

export type BossBodyFactory = (sys: BossSystem, glow: GlowScaleSource, options: BossVisualsOptions) => BossBody;
