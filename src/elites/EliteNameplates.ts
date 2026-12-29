// 精英名牌（M3-03，DOM，掛在 HUD 的全畫面層，跟著 HUD 隱藏）：頭上顯示「精英 名稱」、機體／護盾條與每個詞綴的色塊與名稱。
// 深色半透明底板 + 文字描邊（明亮畫面上也讀得到）；詞綴色塊與色環同色。被牆擋住（相機 → 精英中心的射線，每 0.1 s 檢查）
// 或超過 maxDistance 時淡出；物件池重複使用，只在值改變時寫 DOM。
import type { TargetStatus } from '@/combat/StatusEffects';
import { icon, IconView, type IconId } from '@/ui/icons';
import * as THREE from 'three';
import type { Enemy } from '@/ai/Enemy';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { ELITE_AFFIXES, eliteTitle } from '@/elites/EliteAffixes';
import type { Vec3Like } from '@/physics/Physics';

export interface NameplateStyle {
  /** 名牌在身體上方多高（m）。 */
  lift: number;
  /** 超過這個距離不顯示（m）。 */
  maxDistance: number;
  /** 被擋住的檢查頻率（Hz）。 */
  occlusionHz: number;
}

export const NAMEPLATE_STYLE: NameplateStyle = { lift: 0.55, maxDistance: 60, occlusionHz: 10 };

export const NAMEPLATE_PANEL: ConfigSchema<NameplateStyle> = {
  lift: { label: '名牌高度 m', min: 0, max: 3, step: 0.05 },
  maxDistance: { label: '名牌最遠距離 m', min: 5, max: 200, step: 5 },
  occlusionHz: { label: '遮擋檢查 Hz', min: 1, max: 60, step: 1 },
};

export interface NameplateOptions {
  container: HTMLElement;
  camera: THREE.Camera;
  getSize: () => { width: number; height: number };
  /** 相機 → 點之間被世界擋住（省略 = 不檢查）。 */
  isOccluded?: (from: Readonly<Vec3Like>, to: Readonly<Vec3Like>) => boolean;
  style?: NameplateStyle;
}

/** 目前最要緊的狀態（凍結 > 緩速 > 燃燒 > 腐蝕 > 弱點標記）；沒有時 null。 */
function statusIcon(e: Enemy): IconId | null {
  const st = e.status as TargetStatus | null;
  if (!st) return null;
  if (st.frozenTime > 0) return 'status.freeze';
  if (st.chill > 0) return 'status.chill';
  if (st.burnCount > 0) return 'status.burn';
  if (st.corrodeCount > 0) return 'status.corrode';
  if (st.markTime > 0) return 'status.mark';
  return st.shockTime > 0 ? 'status.shock' : null;
}

interface Plate {
  status: IconView;
  root: HTMLDivElement;
  name: HTMLDivElement;
  hull: HTMLDivElement;
  shield: HTMLDivElement;
  affixes: HTMLDivElement;
  key: string;
  transform: string;
  hullW: string;
  shieldW: string;
  shown: boolean;
  enemy: Enemy | null;
  occluded: boolean;
  checkTimer: number;
}

const _v = new THREE.Vector3();

export class EliteNameplates {
  readonly root: HTMLDivElement | null;
  readonly style: NameplateStyle;
  private readonly plates: Plate[] = [];
  private readonly camPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly at: Vec3Like = { x: 0, y: 0, z: 0 };
  /** 監看：顯示中的名牌數。 */
  visible = 0;

  constructor(private readonly options: NameplateOptions) {
    this.style = options.style ?? NAMEPLATE_STYLE;
    if (typeof document === 'undefined') {
      this.root = null;
      return;
    }
    const root = document.createElement('div');
    root.className = 'sw-elite-plates';
    options.container.appendChild(root);
    this.root = root;
  }

  /** 每畫面：依插值位置更新。 */
  render(enemies: readonly Enemy[], alpha: number, dt: number): void {
    if (!this.root) return;
    const cam = this.options.camera;
    cam.updateMatrixWorld();
    const cp = this.camPos;
    cp.x = cam.position.x;
    cp.y = cam.position.y;
    cp.z = cam.position.z;
    const size = this.options.getSize();
    const st = this.style;
    let used = 0;
    for (const e of enemies) {
      if (!e.elite || !e.alive) continue;
      const lp = e.loco.previous;
      const p = e.loco.position;
      const x = lp.x + (p.x - lp.x) * alpha;
      const z = lp.z + (p.z - lp.z) * alpha;
      const m = e.def.movement;
      const top = e.flying ? m.radius * 1.3 : m.height;
      const y = lp.y + (p.y - lp.y) * alpha + (top + st.lift) * e.sizeScale + (e.flying ? 0 : 0.15);
      const dist = Math.hypot(x - cp.x, y - cp.y, z - cp.z);
      if (dist > st.maxDistance) continue;
      _v.set(x, y, z).project(cam);
      if (_v.z > 1 || _v.z < -1 || Math.abs(_v.x) > 1.05 || Math.abs(_v.y) > 1.05) continue;
      const plate = this.plates[used] ?? this.make();
      used++;
      if (plate.enemy !== e) {
        plate.enemy = e;
        plate.occluded = false;
        plate.checkTimer = 0;
      }
      // 遮擋（定時檢查）。
      plate.checkTimer -= dt;
      if (plate.checkTimer <= 0 && this.options.isOccluded) {
        plate.checkTimer = 1 / Math.max(1, st.occlusionHz);
        const c = this.at;
        c.x = x;
        c.y = lp.y + (p.y - lp.y) * alpha + m.centerY * e.sizeScale;
        c.z = z;
        plate.occluded = this.options.isOccluded(cp, c);
      }
      this.fill(plate, e);
      const sx = ((_v.x + 1) / 2) * size.width;
      const sy = ((1 - _v.y) / 2) * size.height;
      const fade = plate.occluded ? 0 : Math.min(1, (st.maxDistance - dist) / 8);
      const scale = Math.max(0.75, Math.min(1.1, 22 / Math.max(1, dist)));
      const t = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%) scale(${scale.toFixed(2)})`;
      if (t !== plate.transform) {
        plate.transform = t;
        plate.root.style.transform = t;
      }
      const op = fade.toFixed(2);
      if (plate.root.style.opacity !== op) plate.root.style.opacity = op;
      if (!plate.shown) {
        plate.shown = true;
        plate.root.hidden = false;
      }
    }
    for (let i = used; i < this.plates.length; i++) {
      const pl = this.plates[i]!;
      pl.enemy = null;
      if (pl.shown) {
        pl.shown = false;
        pl.root.hidden = true;
      }
    }
    this.visible = used;
  }

  private fill(plate: Plate, e: Enemy): void {
    const el = e.elite!;
    const key = `${e.id}|${el.affixes.join(',')}|${el.berserk ? 'b' : ''}`;
    if (key !== plate.key) {
      plate.key = key;
      plate.name.textContent = eliteTitle(e.def);
      plate.affixes.textContent = '';
      for (const id of el.affixes) {
        const a = ELITE_AFFIXES[id];
        const chip = document.createElement('span');
        chip.className = 'sw-elite-affix';
        chip.append(icon(`affix.${id}`), a.name);
        plate.affixes.appendChild(chip);
      }
      plate.root.classList.toggle('is-berserk', el.berserk);
    }
    plate.status.set(statusIcon(e));
    const hw = `${Math.round(e.healthFraction * 100)}%`;
    if (hw !== plate.hullW) {
      plate.hullW = hw;
      plate.hull.style.width = hw;
    }
    const pool = e.defense;
    const sf = pool.maxShield + pool.maxArmor > 0 ? (pool.shield + pool.armor) / (pool.maxShield + pool.maxArmor) : 0;
    const sw = `${Math.round(Math.max(0, Math.min(1, sf)) * 100)}%`;
    if (sw !== plate.shieldW) {
      plate.shieldW = sw;
      plate.shield.style.width = sw;
    }
  }

  private make(): Plate {
    const root = document.createElement('div');
    root.className = 'sw-elite-plate';
    root.hidden = true;
    const name = document.createElement('div');
    name.className = 'sw-elite-plate-name';
    const bars = document.createElement('div');
    bars.className = 'sw-elite-plate-bars';
    const shieldTrack = document.createElement('div');
    shieldTrack.className = 'sw-elite-plate-bar is-shield';
    const shield = document.createElement('div');
    shieldTrack.appendChild(shield);
    const hullTrack = document.createElement('div');
    hullTrack.className = 'sw-elite-plate-bar is-hull';
    const hull = document.createElement('div');
    hullTrack.appendChild(hull);
    bars.append(shieldTrack, hullTrack);
    const affixes = document.createElement('div');
    affixes.className = 'sw-elite-plate-affixes';
    const status = document.createElement('div');
    status.className = 'sw-elite-plate-status';
    root.append(name, affixes, bars, status);
    this.root!.appendChild(root);
    const plate: Plate = { root, name, status: new IconView(status), hull, shield, affixes, key: '', transform: '', hullW: '', shieldW: '', shown: false, enemy: null, occluded: false, checkTimer: 0 };
    this.plates.push(plate);
    return plate;
  }

  clear(): void {
    for (const p of this.plates) {
      p.enemy = null;
      p.shown = false;
      p.root.hidden = true;
    }
    this.visible = 0;
  }

  dispose(): void {
    this.root?.remove();
    this.plates.length = 0;
  }
}
