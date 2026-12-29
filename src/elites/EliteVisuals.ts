// 精英的外觀（M3-03；M7-20 把色環換成象徵物）：每個詞綴在身上掛一件看得出輪廓的東西（eliteShapes.ts），
// 受光與發光各一個 draw call（PropBatch，和寶箱、任務物件共用材質與著色器），反射護盾、電弧、殘影是另一個（EliteFx）。
// 只讀敵人的狀態：不改受擊範圍、不擋弱點。位置用插值後的敵人位置、朝向與大小；沒有精英在場時全部不畫。
// 名牌在 elites/EliteNameplates.ts（DOM）。
import * as THREE from 'three';
import type { Enemy } from '@/ai/Enemy';
import type { AffixSlots, EnemyDef } from '@/ai/EnemyDef';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { ROLE_PALETTE, roleHex } from '@/fx/language/VisualLanguage';
import { FX_LOOK_UNIFORMS } from '@/fx/instanced';
import { calibratedGlow, GLOW_TARGET } from '@/world/LookProfile';
import { PropBatch, propMaterial } from '@/world/PropBatch';
import { ELITE_AFFIX_IDS, ELITE_AFFIXES, type EliteAffixId } from '@/elites/EliteAffixes';
import { EliteFx } from '@/elites/EliteFx';
import { eliteGeometries, symbolParts, symbolSize, type EliteShape, type SymbolPart } from '@/elites/eliteShapes';
import type { Vec3Like } from '@/physics/Physics';

export interface EliteVisualStyle {
  /** 發光強度的倍率（1 = 定標強度）與平常的亮度（事件發生時才全亮）。 */
  intensity: number;
  idle: number;
  /** 反射護盾：鏡片離身體多遠（m）、大小（m）、繞行速度（圈／秒）。 */
  shieldGap: number;
  plateSize: number;
  shieldSpin: number;
  /** 彈回的箭：長度（m）；停火牌：大小（m）。 */
  bounceSize: number;
  holdSize: number;
  /** 碎環的轉速（圈／秒）。 */
  ringSpin: number;
  /** 傳送留下的碎環停留多久（s）。 */
  blinkLinger: number;
  /** 超過這個距離不畫（m）。 */
  maxDistance: number;
}

export const ELITE_VISUAL_STYLE: EliteVisualStyle = {
  intensity: 1,
  idle: 0.75,
  shieldGap: 0.42,
  plateSize: 0.46,
  shieldSpin: 0.06,
  bounceSize: 0.62,
  holdSize: 0.3,
  ringSpin: 0.12,
  blinkLinger: 0.6,
  maxDistance: 90,
};

export const ELITE_VISUAL_PANEL: ConfigSchema<EliteVisualStyle> = {
  intensity: { label: '發光倍率', min: 0, max: 3, step: 0.05 },
  idle: { label: '平常的亮度', min: 0, max: 1.5, step: 0.05 },
  shieldGap: { label: '鏡片離身體 m', min: 0, max: 2, step: 0.02 },
  plateSize: { label: '鏡片大小 m', min: 0.1, max: 1.5, step: 0.02 },
  shieldSpin: { label: '鏡片繞行（圈／秒）', min: 0, max: 1, step: 0.01 },
  bounceSize: { label: '彈回箭長 m', min: 0, max: 2, step: 0.02 },
  holdSize: { label: '停火牌 m', min: 0, max: 1, step: 0.02 },
  ringSpin: { label: '碎環轉速（圈／秒）', min: 0, max: 1, step: 0.01 },
  blinkLinger: { label: '傳送殘留 s', min: 0, max: 2, step: 0.05 },
  maxDistance: { label: '最遠顯示距離 m', min: 10, max: 300, step: 5 },
};

interface Worn {
  enemy: Enemy;
  slots: Readonly<AffixSlots>;
  parts: (SymbolPart & { id: number; affix: EliteAffixId })[];
  /** 這一畫面還在場。 */
  seen: number;
  /** 狂暴碎開的進度、反射護盾合攏的進度（0–1）。 */
  rage: number;
  shell: number;
  /** 傳送前站的地方。 */
  from: THREE.Vector3;
}

const _m = new THREE.Matrix4();
const _w = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _qr = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _c = new THREE.Color();
const _base = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _e = new THREE.Euler();
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(1, 1, 1);
const ZERO: Vec3Like = { x: 0, y: 0, z: 0 };
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export class EliteVisuals {
  readonly root = new THREE.Group();
  readonly props: PropBatch<EliteShape>;
  readonly fx = new EliteFx();
  /** 監看：畫了幾個精英的象徵物、幾個展開（或正在合攏）的反射護盾。 */
  readonly drawn = { elites: 0, shells: 0 };
  /** 敵人外觀的掛點（EnemyVisuals.affixSlots）。 */
  slotsOf: ((def: EnemyDef) => Readonly<AffixSlots>) | null = null;
  private readonly worn = new Map<Enemy, Worn>();
  private readonly colors = Object.fromEntries(ELITE_AFFIX_IDS.map((id) => [id, new THREE.Color()])) as Record<EliteAffixId, THREE.Color>;
  private readonly echoes = Array.from({ length: 8 }, () => ({ at: new THREE.Vector3(), size: 1, born: -1e9 }));
  private echo = 0;
  private palette = -1;
  private frame = 0;
  /** 低畫質 = false：省略殘影與平常的電弧（發動前的放電、反射護盾照畫）。 */
  detail = true;
  private time = 0;

  constructor(readonly capacity = 128, readonly style: EliteVisualStyle = ELITE_VISUAL_STYLE) {
    this.root.name = 'elite:symbols';
    this.props = new PropBatch<EliteShape>('elite', propMaterial(), eliteGeometries(), capacity);
    // 小東西不投影：影子看不出來，省下陰影那一批。
    this.props.lit.castShadow = false;
    this.root.add(this.props.root, this.fx.mesh);
  }

  /** 預熱：畫一組實例（載入時，讓著色器先編譯）。 */
  warmup(at: Readonly<Vec3Like>): void {
    this.syncPalette();
    this.warm.push(this.props.add('fork'), this.props.add('flame'));
    for (const i of this.warm) this.props.transform(i, _m.makeTranslation(at.x, at.y, at.z));
    this.props.warm(true);
    this.fx.begin(0);
    this.fx.add('plate', _p.set(at.x, at.y, at.z), _x.set(1, 0, 0), _y.set(0, 1, 0), WHITE);
    this.fx.end();
  }

  endWarmup(): void {
    for (const i of this.warm) this.props.remove(i);
    this.warm.length = 0;
    this.props.warm(false);
    this.fx.begin(0);
    this.fx.end();
  }

  private readonly warm: number[] = [];

  /** 傳送：起點與落點各留一圈碎環（elite:affix 事件；純視覺）。 */
  blinked(e: Enemy, to: Readonly<Vec3Like>): void {
    const w = this.worn.get(e);
    if (!w) return;
    const size = e.def.movement.radius * 2.4 * e.sizeScale;
    for (const p of [w.from, to]) {
      const r = this.echoes[this.echo++ % this.echoes.length]!;
      r.at.set(p.x, p.y + 0.06, p.z);
      r.size = size;
      r.born = this.time;
    }
  }

  private syncPalette(): void {
    if (this.palette === ROLE_PALETTE.version) return;
    this.palette = ROLE_PALETTE.version;
    for (const id of ELITE_AFFIX_IDS) {
      const hex = roleHex(ELITE_AFFIXES[id].role);
      this.colors[id].set(hex).multiplyScalar(calibratedGlow(hex, 0, GLOW_TARGET));
    }
  }

  private wear(e: Enemy): Worn {
    let w = this.worn.get(e);
    if (w) return w;
    const slots = this.slotsOf?.(e.def) ?? fallbackSlots(e.def);
    w = { enemy: e, slots, parts: [], seen: 0, rage: 0, shell: 0, from: new THREE.Vector3() };
    for (const affix of e.elite!.affixes) for (const p of symbolParts(e.def, affix, slots)) w.parts.push({ ...p, affix, id: this.props.add(p.shape) });
    this.worn.set(e, w);
    return w;
  }

  private release(w: Worn): void {
    for (const p of w.parts) this.props.remove(p.id);
    this.worn.delete(w.enemy);
  }

  /** 每畫面：依插值位置擺放所有存活精英的象徵物。 */
  render(enemies: readonly Enemy[], alpha: number, time: number, camera: Readonly<Vec3Like> = ZERO, view?: Readonly<THREE.Quaternion>): void {
    this.syncPalette();
    const dt = Math.min(0.1, Math.max(0, time - this.time));
    this.time = time;
    this.frame++;
    this.drawn.elites = 0;
    this.drawn.shells = 0;
    this.fx.begin(time);
    _right.set(1, 0, 0);
    _up.set(0, 1, 0);
    if (view) {
      _right.applyQuaternion(view);
      _up.applyQuaternion(view);
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (!e.elite || !e.alive) continue;
      const w = this.wear(e);
      w.seen = this.frame;
      const lp = e.loco.previous;
      const p = e.loco.position;
      _base.set(lerp(lp.x, p.x, alpha), lerp(lp.y, p.y, alpha), lerp(lp.z, p.z, alpha));
      const far = Math.hypot(_base.x - camera.x, _base.z - camera.z) > this.style.maxDistance;
      if (far) {
        for (const part of w.parts) this.props.hide(part.id);
        continue;
      }
      if (e.elite.blink === 'warn') w.from.copy(_base);
      this.drawn.elites++;
      this.pose(e, w, time, dt);
    }
    if (this.worn.size > 0) for (const w of this.worn.values()) if (w.seen !== this.frame) this.release(w);
    const linger = Math.max(0.05, this.style.blinkLinger);
    for (const r of this.echoes) {
      const k = (time - r.born) / linger;
      if (k < 0 || k >= 1) continue;
      this.fx.add('ring', r.at, _x.set(r.size, 0, 0), _y.set(0, 0, r.size), this.colors.blink, 1 - k * k, k, r.at.x);
    }
    this.fx.end();
  }

  private pose(e: Enemy, w: Worn, time: number, dt: number): void {
    const el = e.elite!;
    const st = this.style;
    const size = e.sizeScale;
    _w.compose(_base, _q.setFromAxisAngle(AXIS_Y, e.yaw), _s.setScalar(size));
    w.rage = el.berserk ? Math.min(1, w.rage + dt * 4) : 0;
    const healing = el.has('regen') && e.sinceDamage >= el.config.regen.delay && e.hull < e.maxHull;
    const charge = e.attacks.windupProgress;
    for (const part of w.parts) {
      let gain = st.idle;
      _p.set(part.at[0], part.at[1], part.at[2]);
      _s.set(part.scale[0], part.scale[1], part.scale[2]);
      _qr.identity();
      switch (part.shape) {
        case 'wingL':
        case 'wingR': {
          // 移動時翅膀往後收、快速抖動；站著時慢慢開合。
          const fast = Math.min(1, e.loco.horizontalSpeed / 4);
          const side = part.shape === 'wingL' ? 1 : -1;
          _qr.setFromEuler(_e.set(-0.35 * fast, side * (0.12 * Math.sin(time * (2.5 + 9 * fast)) + 0.35 * fast), 0));
          gain = st.idle + 0.4 * fast;
          break;
        }
        case 'vine':
          gain = healing ? 1.15 + 0.35 * Math.sin(time * 6) : 0.35;
          break;
        case 'pot':
          gain = 0.8 + 0.25 * Math.sin(time * 5.3 + e.yaw);
          break;
        case 'flame':
          _s.y *= 1 + 0.12 * Math.sin(time * 9.7) + 0.08 * Math.sin(time * 15.1);
          _qr.setFromAxisAngle(AXIS_Y, time * 0.8);
          gain = 1;
          break;
        case 'fork':
          gain = st.idle + charge * 0.6;
          break;
        case 'halfL':
        case 'halfR': {
          const side = part.shape === 'halfL' ? -1 : 1;
          _p.y += 0.06 * Math.sin(time * 1.7 + side);
          _p.x += side * 0.04 * Math.sin(time * 1.1);
          break;
        }
        case 'mask':
          if (w.rage > 0) _s.setScalar(0);
          _p.y += 0.03 * Math.sin(time * 2);
          break;
        case 'shardL':
        case 'shardR': {
          if (w.rage <= 0) {
            _s.setScalar(0);
            break;
          }
          const side = part.shape === 'shardL' ? -1 : 1;
          const k = 1 - (1 - w.rage) * (1 - w.rage);
          _p.x += side * 0.2 * k * part.scale[0];
          _p.y += 0.1 * k + 0.03 * Math.sin(time * 7 + side);
          _qr.setFromEuler(_e.set(0, 0, -side * 0.42 * k));
          _s.multiplyScalar(1 + 0.2 * k);
          gain = 1.15 + 0.25 * Math.sin(time * Math.PI * 2 * 1.6);
          break;
        }
        case 'ring': {
          // 傳送前轉得很快、往內縮；平常慢慢轉。
          const warn = el.blink === 'warn' ? 1 - Math.max(0, el.blinkTimer) / Math.max(0.1, el.config.blink.warnTime) : 0;
          _qr.setFromAxisAngle(AXIS_Y, time * Math.PI * 2 * st.ringSpin + warn * warn * 9);
          _s.x *= 1 - 0.35 * warn;
          _s.z *= 1 - 0.35 * warn;
          _s.y *= 1 + 1.4 * warn;
          gain = st.idle + 0.5 * warn;
          break;
        }
        default:
          break;
      }
      _m.compose(_p, _qr, _s).premultiply(_w);
      this.props.transform(part.id, _m);
      // 亮度分級（低畫質更粗）：沒跨級就不用重傳顏色。
      const steps = this.detail ? 24 : 6;
      this.props.color(part.id, _c.copy(this.colors[part.affix]).multiplyScalar((Math.round(gain * steps) / steps) * st.intensity));
    }
    if (el.has('emp') && (this.detail || charge > 0)) this.arcs(e, w, charge);
    if (this.detail && el.has('swift') && e.loco.horizontalSpeed > 1.5) this.streaks(e, size);
    if (el.has('reflect')) this.shield(e, w, time, dt);
  }

  /** 天線兩叉之間的電弧：平常一條，發動（出手前）變粗並多一條接到身體。 */
  private arcs(e: Enemy, w: Worn, charge: number): void {
    const k = symbolSize(e.def) * e.sizeScale;
    const c = w.slots.crown;
    _p.set(c[0], c[1] - 0.05, c[2] + 0.1).applyMatrix4(_w);
    _p.y += 1.02 * k;
    _x.set(Math.cos(e.yaw), 0, -Math.sin(e.yaw)).multiplyScalar(0.3 * k);
    const color = this.colors.emp;
    this.fx.add('arc', _p, _x, _y.copy(_up).multiplyScalar((0.13 + 0.12 * charge) * k), color, 1, 0, 0.3);
    if (charge <= 0) return;
    _p.y -= 0.32 * k;
    _x.multiplyScalar(1.7);
    this.fx.add('arc', _p, _x, _y.copy(_up).multiplyScalar(0.3 * k), color, Math.min(1, charge * 1.5), 0, 0.7);
  }

  /** 腳邊往後拖的殘影。 */
  private streaks(e: Enemy, size: number): void {
    const v = e.loco.velocity;
    const l = Math.hypot(v.x, v.z);
    if (l < 0.5) return;
    const len = Math.min(1.5, l * 0.16) * size;
    _x.set(v.x / l, 0, v.z / l).multiplyScalar(len);
    const r = e.def.movement.radius * 0.7 * size;
    for (const s of [-1, 1]) {
      _p.set(_base.x - _x.x + (v.z / l) * r * s, _base.y + 0.3 * size, _base.z - _x.z - (v.x / l) * r * s);
      this.fx.add('streak', _p, _x, _y.set(0, 0.22 * size, 0), this.colors.swift, 0.8);
    }
  }

  /**
   * 反射護盾：六角鏡片繞著身體。沒展開時收在背後疊成一把扇；預警時滑出、往中間合攏；展開後外面有彈回的箭與頭上的停火牌。
   */
  private shield(e: Enemy, w: Worn, time: number, dt: number): void {
    const el = e.elite!;
    const st = this.style;
    const size = e.sizeScale;
    const m = e.def.movement;
    const warn = el.reflect === 'warn' ? 1 - Math.max(0, el.reflectTimer) / Math.max(0.05, el.config.reflect.warnTime) : 0;
    const on = el.reflect === 'on';
    const want = on ? 1 : warn;
    w.shell += (want - w.shell) * (1 - Math.exp(-dt * (want < w.shell ? 5 : 22)));
    const k = w.shell;
    if (on || el.reflect === 'warn') this.drawn.shells++;
    const color = _c.copy(this.colors.reflect).multiplyScalar(st.intensity * (on ? 1 : 0.45 + 0.5 * k));
    const flying = e.flying;
    const mid = _base.y + m.centerY * size;
    const half = (flying ? m.radius : m.height * 0.5) * size;
    const R = (m.radius + st.shieldGap) * size;
    const plate = Math.max(st.plateSize, m.radius * 0.8) * size;
    const n = 6;
    const spin = time * Math.PI * 2 * st.shieldSpin;
    const rows = flying ? 1 : 2;
    for (let row = 0; row < rows; row++) for (let i = 0; i < n; i++) {
      const open = ((i + row * 0.5) / n) * Math.PI * 2 + spin;
      // 收起時全部疊在背後（敵人的 +Z）。
      const rest = e.yaw + (i - (n - 1) / 2) * 0.2 + (row ? 0.1 : -0.1);
      const turn = Math.atan2(Math.sin(open - rest), Math.cos(open - rest));
      const a = rest + turn * k;
      const rr = R * (1 + 0.55 * Math.sin(Math.PI * Math.min(1, k))) * (0.85 + 0.15 * k);
      const y = rows === 1 ? 0 : (row ? 1 : -1) * plate * 0.78 * (0.45 + 0.55 * k);
      _p.set(_base.x + Math.sin(a) * rr, mid + y, _base.z + Math.cos(a) * rr);
      const s = plate * (0.5 + 0.5 * k);
      _x.set(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(s);
      _y.set(0, s, 0);
      this.fx.add('plate', _p, _x, _y, color, 0.75 + 0.25 * k, k, (i * 0.37 + row * 0.21) % 1);
    }
    if (k < 0.05) return;
    // 彈回的箭：在畫面上往左右兩側，箭頭朝外。
    const out = (R + plate * 0.35 + st.bounceSize * size * 0.75) * lerp(1.25, 1, k);
    const b = st.bounceSize * size;
    const calm = FX_LOOK_UNIFORMS.uFlicker.value < 1 ? 1 : 0.9 + 0.1 * Math.sin(time * 9);
    for (const side of [-1, 1]) for (const lift of rows === 1 ? [0] : [0.45, -0.45]) {
      _p.set(_base.x, mid + lift * half, _base.z).addScaledVector(_right, side * out);
      // 四邊形的 +X 是鏡面那一側。
      _x.copy(_right).multiplyScalar(-side * b);
      _y.copy(_up).multiplyScalar(b * 0.62 * (lift < 0 ? -1 : 1));
      this.fx.add('bounce', _p, _x, _y, _c.copy(this.colors.reflect).multiplyScalar(st.intensity * calm), k * k, 0, (side + lift + 2) * 0.27);
    }
    const h = st.holdSize * size * lerp(1.5, 1, k);
    _p.set(_base.x, mid + half + h + 0.12 * size, _base.z);
    this.fx.add('hold', _p, _x.copy(_right).multiplyScalar(h), _y.copy(_up).multiplyScalar(h), _c.copy(this.colors.reflect).multiplyScalar(st.intensity), k);
  }

  dispose(): void {
    for (const w of [...this.worn.values()]) this.release(w);
    this.root.removeFromParent();
    this.props.dispose();
    this.fx.dispose();
  }
}

/** 沒有接上敵人外觀時（測試）的掛點：和 EnemyVisuals.affixSlots 相同的推算。 */
export function fallbackSlots(def: EnemyDef): AffixSlots {
  if (def.visual?.slots) return def.visual.slots;
  const m = def.movement;
  const [lo, hi] = def.locomotion === 'flying' ? [-m.radius, m.radius] : [0, m.height];
  const at = (x: number, k: number, z: number): [number, number, number] => [x * m.radius, lo + (hi - lo) * k, z * m.radius];
  return { crown: at(0, 1.05, 0.4), shoulderL: at(-0.9, 0.78, 0), shoulderR: at(0.9, 0.78, 0), feet: at(0, 0, 0) };
}
