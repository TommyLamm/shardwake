// Boss 外觀的入口（M3-04 建立，M7-15 拆成 visuals/）：依目前的 Boss 選擇 BossBody，並管理所有 Boss 共用的入口閘門。
//   visuals/BossBody.ts     每個 Boss 外觀的介面
//   visuals/StageBody.ts    四個 Boss 共用的底（骨頭、神軀、預警語言）
//   visuals/gatekeeper/     守門者（M7-15）
//   visuals/frost/          霜脈（M7-16）
//   visuals/cast/           鑄核巨像（M7-16）
//   visuals/sprout/         萌芽主機（M7-16）
// 只建立目前這個 Boss 的外觀；換 Boss（載入關卡）時重建；換畫質時等戰鬥結束再重建；沒有 Boss 的關卡（錨點站）全部釋放。
import * as THREE from 'three';
import type { ThreatSystem } from '@/fx/threat/ThreatSystem';
import type { BossSystem } from '@/boss/BossSystem';
import { CAST_COLOSSUS_ID } from '@/boss/castColossus';
import { FROST_VEIN_ID } from '@/boss/frostVein';
import { GATEKEEPER } from '@/boss/gatekeeper';
import { ArenaBarrier } from '@/boss/visuals/Barrier';
import { PitMist } from '@/boss/visuals/PitMist';
import { DEFAULT_BOSS_SETTINGS, type BossBody, type BossBodyFactory, type BossVisualsOptions, type GlowScaleSource } from '@/boss/visuals/BossBody';
import { CastBody } from '@/boss/visuals/cast/CastBody';
import { FrostBody } from '@/boss/visuals/frost/FrostBody';
import { GatekeeperBody } from '@/boss/visuals/gatekeeper/GatekeeperBody';
import { setLightTime, tintLight } from '@/boss/visuals/LightConstruct';
import { SPROUT_MIND_ID } from '@/boss/sproutMind';
import { SproutBody } from '@/boss/visuals/sprout/SproutBody';
import { BOSS_VISUAL_STYLE, type BossVisualStyle } from '@/boss/visuals/style';
import type { Vec3Like } from '@/physics/Physics';

export { BOSS_VISUAL_PANEL, BOSS_VISUAL_STYLE, type BossVisualStyle } from '@/boss/visuals/style';
export type { BossVisualsOptions, GlowScaleSource } from '@/boss/visuals/BossBody';

/** 未登記的除錯定義沿用守門者的共用受擊體。 */
export const BOSS_BODIES: Readonly<Record<string, BossBodyFactory>> = {
  [GATEKEEPER.id]: (sys, glow, o) => new GatekeeperBody(sys, glow, o),
  [FROST_VEIN_ID]: (sys, glow, o) => new FrostBody(sys, glow, o),
  [SPROUT_MIND_ID]: (sys, glow, o) => new SproutBody(sys, glow, o),
  [CAST_COLOSSUS_ID]: (sys, glow, o) => new CastBody(sys, glow, o),
};
/** 沒有 Boss 的關卡：什麼都不畫，上一個 Boss 的網格與著色器程式都釋放。 */
const ABSENT = 'none';
const absentBody = (options: BossVisualsOptions): BossBody => ({
  root: new THREE.Group(),
  style: options.style ?? BOSS_VISUAL_STYLE,
  litMaterials: () => [],
  render: () => {},
  telegraph: () => {},
  syncArena: () => {},
  warmup: () => {},
  endWarmup: () => {},
  dispose: () => {},
});

export class BossVisuals {
  readonly root = new THREE.Group();
  readonly barrier: ArenaBarrier;
  readonly mist: PitMist;
  private body: BossBody;
  private key = '';
  private arenaVersion: number;
  private warming = false;

  constructor(
    private readonly sys: BossSystem,
    private readonly glow: GlowScaleSource,
    private readonly options: BossVisualsOptions = {},
  ) {
    this.root.name = 'boss';
    this.barrier = new ArenaBarrier(sys);
    this.mist = new PitMist(sys);
    this.root.add(this.barrier.mesh, this.mist.mesh);
    this.body = this.build();
    this.arenaVersion = sys.arenaVersion;
  }

  private wantedKey(): string {
    if (this.options.absent?.()) return ABSENT;
    return `${this.sys.def.id}:${(this.options.settings?.() ?? DEFAULT_BOSS_SETTINGS).quality}`;
  }

  private build(): BossBody {
    this.key = this.wantedKey();
    const body = this.key === ABSENT ? absentBody(this.options) : (BOSS_BODIES[this.sys.def.id] ?? BOSS_BODIES[GATEKEEPER.id]!)(this.sys, this.glow, this.options);
    for (const m of body.litMaterials()) this.options.decorate?.(m);
    this.root.add(body.root);
    return body;
  }

  /** 換了 Boss 或畫質：重建外觀。回傳是否重建。 */
  sync(): boolean {
    const key = this.wantedKey();
    // 換畫質不在戰鬥中途重建（打完才生效）。
    if (this.key === key || (this.sys.active && this.key.startsWith(`${this.sys.def.id}:`))) return false;
    this.body.dispose();
    this.body.root.removeFromParent();
    this.body = this.build();
    this.mist.sync();
    if (this.warming) this.body.warmup(this.warmAt);
    return true;
  }

  /** 目前 Boss 的外觀數值。 */
  get style(): BossVisualStyle {
    return this.body.style;
  }

  /** 目前 Boss 的外觀（測試與除錯用）。 */
  get current(): BossBody {
    return this.body;
  }

  /** 目前這個 Boss 自己的受光材質（守門者和敵人共用一份，所以是空的）。 */
  litMaterials(): THREE.MeshStandardMaterial[] {
    return this.body.litMaterials();
  }

  /** 演出時畫面要壓暗多少（0–1）。 */
  get dim(): number {
    return this.body.dim ?? 0;
  }

  /** 牆外的神軀擋住射線的距離；沒有 = null（見 BossBody.backdrop）。 */
  backdrop(from: Readonly<Vec3Like>, dir: Readonly<Vec3Like>, max: number, normal: Vec3Like): number | null {
    if (!this.body.style.titanBlocks) return null;
    return this.body.backdrop?.(from, dir, max, normal) ?? null;
  }

  syncArena(): void {
    this.arenaVersion = this.sys.arenaVersion;
    this.barrier.sync();
    this.mist.sync();
    this.body.syncArena();
  }

  render(alpha: number, time: number, dt: number): void {
    // 預熱途中開戰（剛切換畫質）：立刻結束預熱，不然全部的危險圖形會一直亮著，看起來像有攻擊（M7-19）。
    if (this.warming && this.sys.active) {
      this.warming = false;
      this.body.endWarmup();
    }
    this.sync();
    if (this.sys.arenaVersion !== this.arenaVersion) this.syncArena();
    tintLight(this.glow.glowScale, this.body.fill);
    setLightTime(time);
    this.body.render(alpha, time, dt);
    this.barrier.render(time, dt, this.warming);
    this.mist.render(this.options.viewer?.(), this.warming);
  }

  telegraph(tg: ThreatSystem): void {
    this.body.telegraph(tg);
  }

  private readonly warmAt = { x: 0, y: 0, z: 0 };

  /** 載入時把目前 Boss 的模型與特效全部顯示一次（main.ts 在每次預熱前後呼叫）。 */
  warmup(at: Readonly<Vec3Like>): void {
    this.warming = true;
    Object.assign(this.warmAt, { x: at.x, y: at.y, z: at.z });
    if (!this.sync()) this.body.warmup(at);
    this.render(1, 0, 0);
  }

  endWarmup(): void {
    this.warming = false;
    this.body.endWarmup();
    this.render(1, 0, 0);
  }

  dispose(): void {
    this.body.dispose();
    this.barrier.dispose();
    this.mist.dispose();
    this.root.removeFromParent();
  }
}
