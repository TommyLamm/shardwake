// 手雷與超載的組裝（M5-02）：建立兩個系統、特效、HUD、訊息與調參面板。main.ts 只呼叫 setupSupport()。
//
// 時間緩流的範圍：options.world 裡的系統（各自有 timeScale 欄位，只縮放自己的 dt）。
//   受影響：敵人（移動、決策、攻擊、能量球、拋射物、精英能力）、Boss（動作、攻擊、狂暴計時）、敵人身上的狀態與持續傷害、
//           遭遇戰導演（波次、生成預警）、訓練用的假人與無人機（含它們的子彈）。
//   不受影響：玩家（移動、能力、護盾回復、增益）、武器與玩家投射物、手雷與軌道打擊、掉落物與寶箱、任務計時與上傳、撤離、
//             Boss 戰紀錄的時間、計時賽、玩家身上的減益（電磁脈衝）、關卡佈景。
import type { Damageable } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game } from '@/core/Game';
import type { ConfigSchema, DebugPanel } from '@/debug/DebugPanel';
import { SupportFx } from '@/fx/SupportFx';
import type { VfxSystem } from '@/fx/vfx/VfxSystem';
import { registerWarmup } from '@/fx/Warmup';
import type { ModuleSlots } from '@/gear/GearSystem';
import { GRENADE_CONFIG, GRENADE_TYPES, type GrenadeConfig, type GrenadeTypeDef } from '@/grenades/GrenadeConfig';
import { GrenadeSystem } from '@/grenades/GrenadeSystem';
import { t } from '@/i18n';
import type { InputFrame } from '@/input/InputFrame';
import { OVERDRIVE_CONFIG, OVERDRIVE_TYPES, type OverdriveConfig } from '@/overdrive/OverdriveConfig';
import { OverdriveSystem } from '@/overdrive/OverdriveSystem';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { PlayerStats } from '@/stats/PlayerStats';
import type { Hud } from '@/ui/Hud';
import type { MessageOptions } from '@/ui/hudMath';
import { OverdriveBanner, SupportWidget } from '@/ui/hud/SupportWidget';
import type { Ballistics } from '@/weapons/Ballistics';
import type * as THREE from 'three';

export interface SupportSetupOptions {
  game: Game;
  bus: EventBus<GameEvents>;
  panel: DebugPanel;
  physics: Physics;
  scene: THREE.Scene;
  hud: Hud;
  stats: PlayerStats;
  ballistics: Ballistics;
  getFrame: () => Readonly<InputFrame>;
  /** 玩家的位置、眼高與速度；死亡或不在場時 active 為 false。 */
  player: { readonly position: Readonly<Vec3Like>; readonly eyeHeight: number; readonly velocity: Readonly<Vec3Like> };
  isActive: () => boolean;
  modules: { readonly modules: ModuleSlots };
  /** 目前武器的物品等級（沒有物品時 1）。 */
  weaponLevel: () => number;
  getSelf: () => Damageable | null;
  /** 受時間緩流影響的系統。 */
  world: readonly { timeScale: number }[];
  /** 特效：配方播放器、世界相機、槍口位置與泛光閾值。 */
  vfx: VfxSystem;
  worldCamera: THREE.PerspectiveCamera;
  muzzle: { muzzleWorld(out: THREE.Vector3): THREE.Vector3 };
  getBloomThreshold: () => number;
  camera: { addFovKick(deg: number, duration: number, attack?: number): void };
  pulseAberration: (strength: number, duration: number) => void;
  getQuality: () => string;
  keyLabel: (action: 'grenade' | 'overdrive' | 'ads') => string;
  message: (text: string, opts?: MessageOptions) => void;
}

const GRENADE_PANEL: ConfigSchema<GrenadeConfig> = {
  charges: { label: '數量', min: 1, max: 8, step: 1 },
  rechargeTime: { label: '充能時間 s', min: 0.5, max: 60, step: 0.5 },
  throwSpeed: { label: '出手速度 m/s', min: 5, max: 60, step: 0.5 },
  pitchBias: { label: '上仰角°', min: -10, max: 30, step: 0.5 },
  gravity: { label: '重力 m/s²', min: 1, max: 60, step: 0.5 },
  inheritVelocity: { label: '繼承玩家速度', min: 0, max: 1, step: 0.05 },
  radius: { label: '彈體半徑 m', min: 0.02, max: 0.4, step: 0.01 },
  interval: { label: '投擲間隔 s', min: 0, max: 3, step: 0.05 },
  maxFlight: { label: '最長飛行 s', min: 0.5, max: 10, step: 0.5 },
  restSpeed: { label: '停住速度 m/s', min: 0, max: 5, step: 0.1 },
  selfDamageMult: { label: '自傷倍率', min: 0, max: 2, step: 0.05, description: '以未加成的基礎傷害計算' },
  selfKnockback: { label: '自身擊退 m/s', min: 0, max: 30, step: 0.5 },
};

const OVERDRIVE_PANEL: ConfigSchema<OverdriveConfig> = {
  chargeDamage: { label: '充滿所需傷害', min: 100, max: 50000, step: 100, description: '等級 1 武器；依武器等級成長' },
  maxGainPerHit: { label: '單次充能上限', min: 0.005, max: 1, step: 0.005 },
  grenadeMult: { label: '手雷充能倍率', min: 0, max: 2, step: 0.05 },
};

const TYPE_PANEL: ConfigSchema<GrenadeTypeDef> = {
  damage: { label: '傷害', min: 0, max: 2000, step: 5 },
  radius: { label: '範圍 m', min: 0.5, max: 20, step: 0.25 },
  minMult: { label: '邊緣傷害', min: 0, max: 1, step: 0.05 },
  fuse: { label: '引信 s', min: 0, max: 6, step: 0.05 },
  weight: { label: '掉落權重', min: 0, max: 10, step: 0.1 },
};

const n = (label: string, min: number, max: number, step: number): { label: string; min: number; max: number; step: number } => ({ label, min, max, step });

export function setupSupport(o: SupportSetupOptions) {
  const eye = { x: 0, y: 0, z: 0 };
  const thrower = { eye, velocity: o.player.velocity };
  const readEye = (): Vec3Like | null => {
    if (!o.isActive()) return null;
    const p = o.player.position;
    eye.x = p.x;
    eye.y = p.y + o.player.eyeHeight;
    eye.z = p.z;
    return eye;
  };
  const grenades = new GrenadeSystem({
    physics: o.physics,
    ballistics: o.ballistics,
    stats: o.stats,
    bus: o.bus,
    getFrame: o.getFrame,
    getPlayer: () => (readEye() ? thrower : null),
    getItem: () => o.modules.modules.grenade,
  });
  const overdrive = new OverdriveSystem({
    physics: o.physics,
    ballistics: o.ballistics,
    stats: o.stats,
    bus: o.bus,
    getFrame: o.getFrame,
    getEye: readEye,
    getItem: () => o.modules.modules.overdrive,
    weaponLevel: o.weaponLevel,
    grenadeLevel: () => o.modules.modules.grenade?.itemLevel ?? 1,
    getSelf: o.getSelf,
    setTimeScale: (scale) => {
      for (const s of o.world) s.timeScale = scale;
    },
  });
  o.game.addSystem(overdrive);
  o.game.addSystem(grenades);

  const fx = new SupportFx({
    scene: o.scene,
    grenades,
    overdrive,
    vfx: o.vfx,
    physics: o.physics,
    findTargets: (c, r, out) => o.ballistics.findTargetsNear(c, r, out, true),
    camera: o.worldCamera,
    feet: o.player.position,
    muzzle: o.muzzle,
    getQuality: o.getQuality,
    getBloomThreshold: o.getBloomThreshold,
    bus: o.bus,
  });
  registerWarmup(fx.root);
  o.game.addSystem(fx);

  o.hud.add(new SupportWidget({ grenades, overdrive, isActive: o.isActive, getKey: o.keyLabel }));
  o.hud.add(new OverdriveBanner(overdrive));

  o.bus.on('player:overdrive', (e) => {
    if (e.phase === 'ready') o.message(t('hud.msg.overdriveReady', { key: o.keyLabel('overdrive'), name: overdrive.type.name }), { key: 'overdrive', tone: 'good', duration: 2.5 });
    else if (e.phase === 'denied') {
      o.message(e.reason === 'target' ? t('hud.msg.overdriveTarget') : t('hud.msg.overdriveCharge', { pct: Math.floor(overdrive.charge * 100) }), { key: 'overdrive', tone: 'warn', duration: 1.6 });
    } else if (e.phase === 'start') {
      // FOV 與色差遵守既有設定（FOV 效果倍率、畫面色差開關）。
      o.camera.addFovKick(overdrive.current.kind === 'slow' ? -5 : 4, 0.35, 0.06);
      o.pulseAberration(0.3, 0.35);
    }
  });

  // ── 調參面板 ──
  o.panel.bindConfig('手雷/設定', GRENADE_CONFIG, GRENADE_PANEL);
  for (const type of Object.values(GRENADE_TYPES)) o.panel.bindConfig(`手雷/${type.name}`, type, TYPE_PANEL);
  const field = GRENADE_TYPES.singularity?.field;
  if (field) o.panel.bindConfig('手雷/奇點手雷', field, { duration: n('拉扯時間 s', 0.2, 8, 0.1), radius: n('拉扯範圍 m', 1, 25, 0.5), speed: n('拉扯速度 m/s', 0, 25, 0.5) });
  o.panel.bindConfig('超載/設定', OVERDRIVE_CONFIG, OVERDRIVE_PANEL);
  for (const type of Object.values(OVERDRIVE_TYPES)) {
    const path = `超載/${type.name}`;
    if (!type.strike) o.panel.bindConfig(path, type, { duration: n('持續時間 s', 0.5, 30, 0.5) });
    if (type.slow) o.panel.bindConfig(path, type.slow, { scale: n('世界時間倍率', 0.05, 1, 0.01), minScale: n('倍率下限', 0.05, 1, 0.01) });
    if (type.rate) o.panel.bindConfig(path, type.rate, { bonus: n('射速加成', 0, 3, 0.05) });
    if (type.strike) {
      o.panel.bindConfig(path, type.strike, {
        delay: n('預警 s', 0.2, 5, 0.1),
        shells: n('砲彈數', 1, 24, 1),
        interval: n('間隔 s', 0.05, 2, 0.01),
        spread: n('散布半徑 m', 0, 20, 0.5),
        blastRadius: n('爆炸半徑 m', 0.5, 15, 0.25),
        damage: n('每發傷害', 0, 3000, 10),
        minMult: n('邊緣傷害', 0, 1, 0.05),
        range: n('標記射程 m', 5, 200, 5),
        selfDamageMult: n('自傷倍率', 0, 2, 0.05),
      });
    }
  }
  const monitor = { grenade: '', overdrive: '', scale: 1 };
  o.panel.bindConfig('超載/監看', monitor, {
    grenade: { label: '手雷', readonly: true },
    overdrive: { label: '超載', readonly: true },
    scale: { label: '世界時間倍率', readonly: true },
  });
  o.panel.bindButtons('超載/操作', [
    { title: '充滿手雷', onClick: () => grenades.refill() },
    { title: '充滿超載', onClick: () => overdrive.addCharge(1) },
    { title: '中斷超載', onClick: () => overdrive.cancel() },
  ]);
  o.game.addSystem({
    name: 'supportMonitor',
    order: SystemOrder.debug,
    update() {
      if (!o.panel.isOpen) return;
      monitor.grenade = `${grenades.type.name} ${grenades.charges}/${grenades.maxCharges}・傷害 ${Math.round(grenades.damageOf())}・飛行中 ${grenades.pool.activeCount}`;
      monitor.overdrive = `${overdrive.type.name} ${Math.round(overdrive.charge * 100)}%${overdrive.active ? `・剩 ${overdrive.remaining.toFixed(1)} s` : ''}`;
      monitor.scale = overdrive.timeScale;
    },
  });

  return {
    grenades,
    overdrive,
    fx,
    /** 中斷生效中的效果（結算、死亡以外的中斷點）。 */
    cancel: (): void => {
      grenades.clear();
      overdrive.cancel();
    },
    /** 新的一局：清掉飛行中的手雷、充滿手雷、清除超載充能並還原時間。 */
    reset: (): void => {
      grenades.clear();
      grenades.refill();
      overdrive.reset();
      fx.clear();
    },
  };
}

export type SupportHandles = ReturnType<typeof setupSupport>;
