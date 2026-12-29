// 調參面板「掉落」（M2-03）：在準星前方生成 6 種稀有度、3 種模組（M2-06）、一次掉落 50 把、依來源掉落、清除地面物品、恢復預設武器；
// 掉落表（每個來源的數量與稀有度倍率）、保底、生成器（噴出、靜止、吸附）、光柱、互動、備彈池都可調。
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { ConfigSchema, DebugPanel, ParamSpec } from '@/debug/DebugPanel';
import { LOOT_BEAM_CONFIG } from '@/fx/LootBeam';
import { INTERACTION_CONFIG } from '@/interaction';
import type { Backpack } from '@/loot/Backpack';
import { BACKPACK_CONFIG } from '@/loot/Backpack';
import { CHEST_CONFIG } from '@/loot/Chests';
import { DROP_SOURCES, type DropSource } from '@/loot/LootTables';
import type { LootSpawner } from '@/loot/LootSpawner';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import { generate } from '@/loot/WeaponGenerator';
import { generateModule } from '@/gear/ModuleGenerator';
import { MODULE_SLOT_IDS } from '@/gear/ModuleTables';
import type { Vec3Like } from '@/physics/Physics';
import { AMMO_POOL_IDS, type AmmoPools } from '@/weapons/AmmoPools';

export interface DropPanelOptions {
  panel: DebugPanel;
  spawner: LootSpawner;
  backpack: Backpack;
  ammo: AmmoPools;
  /** 玩家前方的地面點（distance m）與右方向。 */
  getFront: (distance: number) => { point: Vec3Like; right: Vec3Like; yaw: number } | null;
  /** 恢復 M1 預設武器（清空背包的裝備紀錄）。 */
  resetLoadout: () => void;
  level: () => number;
}

/** 把巢狀物件的一組欄位攤平成可綁定的物件（getter/setter 直接改原資料）。 */
function flat<T extends object>(target: T, keys: readonly (keyof T & string)[]): Record<string, number> {
  const o: Record<string, number> = {};
  for (const k of keys) {
    Object.defineProperty(o, k, {
      enumerable: true,
      get: () => target[k] as unknown as number,
      set: (v: number) => void ((target as Record<string, unknown>)[k] = v),
    });
  }
  return o;
}

export function bindDropPanel(o: DropPanelOptions): GameSystem {
  const { panel, spawner } = o;
  const cfg = spawner.dropConfig;
  const state = { level: 0, source: 'enemy' as DropSource, count: 50 };
  const monitor = { ground: '', pity: '', backpack: '', ammo: '' };

  const dropFront = (fn: (at: Vec3Like, i: number, n: number, right: Vec3Like, yaw: number) => void, n: number, dist = 4): void => {
    const f = o.getFront(dist);
    if (!f) return;
    for (let i = 0; i < n; i++) fn(f.point, i, n, f.right, f.yaw);
  };
  const levelOf = (): number => (state.level > 0 ? state.level : o.level());

  panel.bindButtons(
    '掉落/操作',
    [
      {
        title: '6 種稀有度（前方一排）',
        onClick: () =>
          dropFront((p, i, n, r, yaw) => {
            const off = (i - (n - 1) / 2) * 1.6;
            const at = { x: p.x + r.x * off, y: p.y + 0.6, z: p.z + r.z * off };
            const item = generate({ level: levelOf(), seed: (Math.random() * 0x100000000) >>> 0, rarity: RARITY_IDS[i]!, acquiredAt: 0 });
            spawner.spawnWeapon(item, at, { eject: false, source: 'panel', yaw: yaw + Math.PI / 2 });
          }, RARITY_IDS.length),
      },
      {
        title: '掉落 50 把（隨機稀有度）',
        onClick: () =>
          dropFront((p) => {
            const item = generate({ level: levelOf(), seed: (Math.random() * 0x100000000) >>> 0, acquiredAt: 0 });
            spawner.spawnWeapon(item, { x: p.x, y: p.y + 1, z: p.z }, { source: 'panel' });
          }, Math.max(1, Math.min(spawner.config.maxWeapons, Math.round(state.count)))),
      },
      ...DROP_SOURCES.map((s) => ({
        title: `${cfg.sources[s].name}掉落（前方）`,
        onClick: () => dropFront((p) => void spawner.drop(s, { x: p.x, y: p.y + 1, z: p.z }, { level: levelOf() }), 1),
      })),
      {
        title: '3 種模組（前方一排，史詩）',
        onClick: () =>
          dropFront((p, i, n, r, yaw) => {
            const off = (i - (n - 1) / 2) * 1.4;
            const at = { x: p.x + r.x * off, y: p.y + 0.6, z: p.z + r.z * off };
            const item = generateModule({ level: levelOf(), seed: (Math.random() * 0x100000000) >>> 0, rarity: 'epic', slot: MODULE_SLOT_IDS[i]!, acquiredAt: 0 });
            spawner.spawnModule(item, at, { eject: false, source: 'panel', yaw });
          }, MODULE_SLOT_IDS.length),
      },
      { title: '清除地面物品', onClick: () => spawner.clearAll() },
      { title: '恢復預設武器', onClick: () => o.resetLoadout() },
      {
        title: '備彈補滿',
        onClick: () => {
          for (const id of AMMO_POOL_IDS) o.ammo.amounts[id] = o.ammo.capacity(id);
        },
      },
      {
        title: '備彈清空',
        onClick: () => {
          for (const id of AMMO_POOL_IDS) o.ammo.amounts[id] = 0;
        },
      },
    ],
    { expanded: true },
  );
  panel.bindConfig('掉落/操作', state, {
    level: { label: '掉落等級', min: 0, max: 50, step: 1, description: '0 = 使用目前關卡的等級' },
    count: { label: '批次數量', min: 1, max: 60, step: 1 },
  });
  panel.bindConfig('掉落/狀態', monitor, {
    ground: { label: '地面物品', readonly: true },
    pity: { label: '保底', readonly: true },
    backpack: { label: '背包／晶幣', readonly: true },
    ammo: { label: '備彈', readonly: true },
  });

  // 掉落表：每個來源一個資料夾。
  for (const s of DROP_SOURCES) {
    const src = cfg.sources[s];
    const base = `掉落/掉落表/${src.name}`;
    panel.bindConfig(`${base}/武器`, flat(src.weapons, ['chance', 'min', 'max']), {
      chance: { label: '機率', min: 0, max: 1, step: 0.01 },
      min: { label: '最少', min: 0, max: 10, step: 1 },
      max: { label: '最多', min: 0, max: 10, step: 1 },
    });
    const mSchema: Record<string, ParamSpec> = {};
    for (const r of RARITY_IDS) mSchema[r] = { label: `${RARITIES[r].name}倍率`, min: 0, max: 10, step: 0.05 };
    panel.bindConfig(`${base}/稀有度倍率`, flat(src.rarityMult, RARITY_IDS), mSchema as ConfigSchema<Record<string, number>>);
    const misc = flat(src as unknown as Record<string, number>, ['levelBonus', 'guaranteeTier', 'creditValue']);
    panel.bindConfig(`${base}/其他`, misc, {
      levelBonus: { label: '等級加成', min: 0, max: 10, step: 1 },
      guaranteeTier: { label: '保證稀有度階級', min: 0, max: 5, step: 1, description: '0 = 不保證；3 = 史詩以上' },
      creditValue: { label: '晶幣面額', min: 0, max: 200, step: 1 },
    });
    panel.bindConfig(`${base}/彈藥盒`, flat(src.ammo, ['chance', 'min', 'max']), {
      chance: { label: '機率', min: 0, max: 1, step: 0.01 },
      min: { label: '最少', min: 0, max: 10, step: 1 },
      max: { label: '最多', min: 0, max: 10, step: 1 },
    });
    panel.bindConfig(`${base}/晶幣`, flat(src.credits, ['chance', 'min', 'max']), {
      chance: { label: '機率', min: 0, max: 1, step: 0.01 },
      min: { label: '最少', min: 0, max: 10, step: 1 },
      max: { label: '最多', min: 0, max: 10, step: 1 },
    });
    panel.bindConfig(`${base}/修復球`, flat(src.orbs, ['chance', 'min', 'max']), {
      chance: { label: '機率', min: 0, max: 1, step: 0.01 },
      min: { label: '最少', min: 0, max: 10, step: 1 },
      max: { label: '最多', min: 0, max: 10, step: 1 },
    });
    panel.bindConfig(`${base}/模組`, flat(src.modules, ['chance', 'min', 'max']), {
      chance: { label: '機率', min: 0, max: 1, step: 0.01 },
      min: { label: '最少', min: 0, max: 10, step: 1 },
      max: { label: '最多', min: 0, max: 10, step: 1 },
    });
  }
  panel.bindConfig('掉落/保底', cfg.pity, {
    minTier: { label: '保底稀有度階級', min: 1, max: 5, step: 1, description: '3 = 史詩以上' },
    softStart: { label: '軟保底起點', min: 0, max: 100, step: 1, description: '連續幾把沒有史詩以上後開始提高機率' },
    softStep: { label: '軟保底每把加成', min: 0, max: 5, step: 0.01 },
    hardCap: { label: '硬保底', min: 0, max: 200, step: 1, description: '第幾把必定史詩以上（0 = 不設）' },
  });
  panel.bindConfig('掉落/難度與等級', cfg, {
    difficultyRarityBoost: { label: '難度稀有度加成', min: 0, max: 1, step: 0.01 },
    difficultySoftFrom: { label: '稀有度加成減緩起點', min: 0, max: 20, step: 1, description: '超過這一階後，每階只算「減緩倍率」' },
    difficultySoftScale: { label: '減緩倍率', min: 0, max: 1, step: 0.05 },
    levelVariance: { label: '等級浮動 ±', min: 0, max: 5, step: 1 },
    creditGrowth: { label: '晶幣等級成長', min: 0, max: 1, step: 0.01 },
    unusedPoolWeight: { label: '未使用彈種權重', min: 0, max: 1, step: 0.01 },
    needFloor: { label: '彈藥需求底數', min: 0, max: 2, step: 0.01 },
  });
  panel.bindConfig('掉落/生成器', spawner.config, {
    maxWeapons: { label: '地面武器上限', min: 1, max: 60, step: 1 },
    maxPickups: { label: '地面拾取物上限', min: 1, max: 48, step: 1 },
    ejectSpeed: { label: '噴出水平速度', min: 0, max: 10, step: 0.1 },
    ejectUp: { label: '噴出向上速度', min: 0, max: 12, step: 0.1 },
    ejectJitter: { label: '噴出隨機', min: 0, max: 1, step: 0.01 },
    ejectTries: { label: '方向嘗試次數', min: 1, max: 16, step: 1 },
    maxDropHeight: { label: '落點高度差上限', min: 0, max: 10, step: 0.1 },
    restitution: { label: '彈性', min: 0, max: 1, step: 0.01, description: '新生成的掉落物套用' },
    friction: { label: '摩擦', min: 0, max: 2, step: 0.01 },
    linearDamping: { label: '線性阻尼', min: 0, max: 5, step: 0.01 },
    angularDamping: { label: '角阻尼', min: 0, max: 5, step: 0.01 },
    settleSpeed: { label: '靜止速度', min: 0, max: 2, step: 0.01 },
    settleTime: { label: '靜止時間', min: 0, max: 2, step: 0.01 },
    maxFlightTime: { label: '最長飛行', min: 0.5, max: 20, step: 0.1 },
    pickupHover: { label: '拾取物離地', min: 0, max: 1, step: 0.01 },
    magnetRadius: { label: '吸附半徑', min: 0, max: 10, step: 0.1 },
    magnetSpeed: { label: '吸附速度', min: 0, max: 40, step: 0.5 },
    collectRadius: { label: '收下距離', min: 0.1, max: 3, step: 0.05 },
    pickupDelay: { label: '可吸附延遲', min: 0, max: 3, step: 0.05 },
    orbHeal: { label: '修復球回復', min: 0, max: 200, step: 1 },
    revealDelay: { label: '擊殺後幾秒顯示', min: 0, max: 1, step: 0.01, description: '只有外觀' },
    revealTime: { label: '長出時間 s', min: 0.01, max: 1, step: 0.01 },
    plantAngle: { label: '斜插角度', min: 0, max: 90, step: 1, description: '以下只有外觀' },
    plantSink: { label: '沒入地面 m', min: 0, max: 0.5, step: 0.01 },
    poseTime: { label: '擺正時間 s', min: 0.01, max: 1, step: 0.01 },
    hoverHeight: { label: '傳說懸停高 m', min: 0, max: 2, step: 0.05 },
    hoverBob: { label: '傳說浮動 m', min: 0, max: 0.3, step: 0.01 },
    hoverSpin: { label: '傳說自轉 °/s', min: 0, max: 180, step: 1 },
    threatRadius: { label: '儀式縮短的敵人距離 m', min: 0, max: 60, step: 1 },
    haloRadius: { label: '拾取物光暈 m', min: 0, max: 1, step: 0.01 },
    tailLength: { label: '吸取短尾 m', min: 0, max: 3, step: 0.05 },
    chestStagger: { label: '寶箱：每件相隔 s', min: 0, max: 0.3, step: 0.01 },
    chestFly: { label: '寶箱：飛出時間 s', min: 0.05, max: 1, step: 0.01 },
    weaponPickupDelay: { label: '武器可拾取延遲', min: 0, max: 3, step: 0.05 },
  });
  const beam = LOOT_BEAM_CONFIG;
  const heights = flat(beam.heights as unknown as Record<string, number>, ['0', '1', '2', '3', '4', '5'] as never);
  const hSchema: Record<string, ParamSpec> = {};
  RARITY_IDS.forEach((r, i) => (hSchema[String(i)] = { label: `${RARITIES[r].name}高度`, min: 0.2, max: 20, step: 0.1 }));
  panel.bindConfig('掉落/光柱/高度', heights, hSchema as ConfigSchema<Record<string, number>>);
  panel.bindConfig('掉落/光柱', beam, {
    coreGlow: { label: '芯亮度（× 1.76）', min: 0.5, max: 4, step: 0.01, description: '≥ 1 才符合 Bloom 閾值 × 2' },
    bodyLuminance: { label: '色帶亮度', min: 0, max: 0.79, step: 0.01, description: '低於 Bloom 閾值 0.8，保留色相' },
    coreWidth: { label: '芯半寬 m', min: 0.005, max: 0.1, step: 0.001 },
    bodyWidth: { label: '色帶外擴 m', min: 0.005, max: 0.2, step: 0.005 },
    rimWidth: { label: '深色外緣外擴 m', min: 0, max: 0.2, step: 0.005 },
    rimAlpha: { label: '深色外緣不透明度', min: 0, max: 1, step: 0.01 },
    fadeNear: { label: '淡出起點 m', min: 5, max: 200, step: 1 },
    fadeFar: { label: '消失距離 m', min: 5, max: 250, step: 1 },
    minAngular: { label: '最小螢幕寬度 rad', min: 0, max: 0.02, step: 0.0005 },
    nearFadeFrom: { label: '近處淡出起點 m', min: 0, max: 3, step: 0.05 },
    nearFadeTo: { label: '近處完整 m', min: 0, max: 5, step: 0.05 },
    growTime: { label: '長出時間 s', min: 0, max: 3, step: 0.01 },
    ceremony: { label: '傳說儀式 s', min: 0.05, max: 3, step: 0.05, description: '只有演出，隨時可以拾取' },
    ceremonyShort: { label: '附近有敵人時 s', min: 0.05, max: 3, step: 0.05 },
    dimAlpha: { label: '原型：地面變暗', min: 0, max: 1, step: 0.05 },
    dimRadius: { label: '原型：變暗半徑 m', min: 0, max: 8, step: 0.1 },
  });
  panel.bindConfig('掉落/互動', INTERACTION_CONFIG, {
    focusRange: { label: '物品卡距離', min: 1, max: 20, step: 0.1 },
    useRange: { label: '可互動距離', min: 0.5, max: 6, step: 0.1 },
    coneDeg: { label: '瞄準容許角', min: 0, max: 30, step: 0.5 },
    distanceWeight: { label: '距離權重', min: 0, max: 1, step: 0.01 },
    stickyBonus: { label: '焦點黏著', min: 0, max: 1, step: 0.01 },
    losCandidates: { label: '視線檢查候選數', min: 1, max: 8, step: 1 },
  });
  panel.bindConfig('掉落/寶箱與背包', flat(CHEST_CONFIG as unknown as Record<string, number>, ['resetTime', 'openTime', 'openAngle', 'dropForward', 'lockTime', 'lidStart', 'itemStart', 'glintEvery', 'glintTime', 'glintGain', 'seamTime']), {
    resetTime: { label: '寶箱重置 s', min: 0, max: 120, step: 1 },
    openTime: { label: '開箱時間 s', min: 0.05, max: 2, step: 0.05 },
    openAngle: { label: '箱蓋角度', min: 30, max: 170, step: 1 },
    dropForward: { label: '掉落前方 m', min: 0, max: 3, step: 0.05 },
    lockTime: { label: '字形亮完 s', min: 0.03, max: 1, step: 0.01, description: '以下只有外觀' },
    lidStart: { label: '蓋子開始 s', min: 0, max: 1, step: 0.01 },
    itemStart: { label: '物品開始彈出 s', min: 0, max: 1, step: 0.01 },
    glintEvery: { label: '反光間隔 s', min: 0, max: 20, step: 0.5 },
    glintTime: { label: '反光長度 s', min: 0.1, max: 2, step: 0.05 },
    glintGain: { label: '反光倍率', min: 1, max: 4, step: 0.1 },
    seamTime: { label: '蓋縫光停留 s', min: 0.1, max: 5, step: 0.1 },
  });
  panel.bindConfig('掉落/寶箱與背包/背包', BACKPACK_CONFIG, { capacity: { label: '背包容量', min: 1, max: 200, step: 1 } });
  for (const id of AMMO_POOL_IDS) {
    const p = o.ammo.config.pools[id];
    panel.bindConfig(`掉落/備彈池/${p.name}`, flat(p as unknown as Record<string, number>, ['capacity', 'start', 'pickup']), {
      capacity: { label: '上限', min: 1, max: 2000, step: 1 },
      start: { label: '開局', min: 0, max: 2000, step: 1 },
      pickup: { label: '彈藥盒', min: 1, max: 500, step: 1 },
    });
  }

  let acc = 0;
  return {
    name: 'dropPanel',
    order: SystemOrder.debug,
    update(_dt, frame): void {
      acc += frame.realDt;
      if (acc < 0.25) return;
      acc = 0;
      const sp = spawner;
      monitor.ground = `武器 ${sp.weaponCount}／模組 ${sp.moduleCount}／拾取物 ${sp.pickupCount}／飛行 ${sp.flyingCount}／移回 ${sp.stats.respawned}`;
      monitor.pity = `連續 ${sp.pity.misses} 把沒有史詩以上（硬保底 ${cfg.pity.hardCap}）`;
      monitor.backpack = `${o.backpack.count}/${o.backpack.config.capacity}／晶幣 ${o.backpack.credits}`;
      monitor.ammo = o.ammo.infinite ? '無限' : AMMO_POOL_IDS.map((id) => `${o.ammo.config.pools[id].name} ${o.ammo.amounts[id]}`).join(' · ');
    },
  };
}
