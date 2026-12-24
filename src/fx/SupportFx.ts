// 手雷與超載的畫面（M7-07 重做）：把遊戲的事件接到特效配方（recipes/grenades.ts、recipes/overdrives.ts），
// 自己只畫三樣東西：拋物線上的碎晶、手雷本體、槍口環的位置。
//
// - 半徑一律直接傳遊戲的數值；爆發由 weapon:explosion 觸發（帶實際半徑與法線），持續的特效每畫面跟著系統的狀態走，
//   所以中斷、死亡、換關卡都不必另外處理：系統的狀態沒了，特效下一個畫面就收掉。
// - 本體與碎晶是固定容量的 InstancedMesh（沒有東西時隱藏）；每畫面不配置記憶體。
import * as THREE from 'three';
import type { Damageable } from '@/combat/Damage';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { HOSTILE_BOLT_LOOK } from '@/fx/PlasmaBolts';
import { roleColor, type CombatRole } from '@/fx/language/VisualLanguage';
import { SLOW_LOOK, SLOW_LOOK_CONFIG, slowFront, slowRecall } from '@/fx/slowLook';
import { GRENADE_MODELS, matterColor, shardBeads, type GrenadeModelId } from '@/fx/supportModels';
import { SINGULARITY_HEIGHT } from '@/fx/recipes/grenades';
import type { VfxHandle, VfxSystem } from '@/fx/vfx/VfxSystem';
import { GRENADE_WEAPON_PREFIX } from '@/grenades/GrenadeConfig';
import type { Grenade, GrenadeSystem } from '@/grenades/GrenadeSystem';
import { PREVIEW_POINTS } from '@/grenades/flight';
import { OVERDRIVE_WEAPON_PREFIX } from '@/overdrive/OverdriveConfig';
import type { OverdriveSystem } from '@/overdrive/OverdriveSystem';
import type { Physics, Vec3Like } from '@/physics/Physics';
import { setOverclockGlow } from '@/weapons/overclockGlow';

export interface SupportFxOptions {
  scene: THREE.Scene;
  grenades: GrenadeSystem;
  overdrive: OverdriveSystem;
  vfx: VfxSystem;
  physics: Pick<Physics, 'raycast'>;
  /** 附近有視線的目標（Ballistics.findTargetsNear）：電弧的連線、被凍的敵人。 */
  findTargets: (center: Readonly<Vec3Like>, radius: number, out: Damageable[]) => number;
  camera: THREE.PerspectiveCamera;
  /** 玩家腳底的位置。 */
  feet: Readonly<Vec3Like>;
  muzzle: { muzzleWorld(out: THREE.Vector3): THREE.Vector3 };
  getQuality: () => string;
  getBloomThreshold: () => number;
  bus: EventBus<GameEvents>;
}

/** 外觀的數值（m、s）；判定半徑不在這裡。 */
export const SUPPORT_FX_CONFIG = {
  /** 超載起手的環（m）。 */
  startRadius: 1.5,
  /** 時間緩流：腳邊日晷的半徑；敵方投射物的殘影加長幾倍。 */
  dialRadius: 6.5,
  boltTrail: 3.2,
  /** 超頻：三圈槍口環的半徑、離槍口多遠；每一發的張開多久收回（s）。 */
  muzzleRings: [0.045, 0.062, 0.08],
  muzzleOffset: [0.1, 0.22, 0.36],
  pulseTime: 0.11,
  /** 軌道打擊：天陣的高度與半徑（相對於判定半徑）、下一發提前多久亮。 */
  skyHeight: 22,
  skyScale: 0.8,
  shellLead: 0.2,
  /** 奇點：每幾秒重放一次拉力的彩帶；引爆前多久縮成一點、靜止多久。 */
  pullEvery: 0.3,
  shrink: 0.24,
  still: 0.08,
  /** 冷凍手雷飛行時每幾秒一團冷霧。 */
  trailEvery: 0.05,
  /** 場景反應：爆炸半徑幾倍以內的牆會落塵、塵從離地多高落下。 */
  wallReach: 1.3,
  wallHeight: 2.4,
  /** 離地多高以內的爆炸把範圍環放到地上。 */
  groundSnap: 2.2,
};

const BODIES = 16;
const LINKS = 8;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = { x: 0, y: -1, z: 0 };
const SIDES = [{ x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }] as const;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _n = new THREE.Vector3();
const _v = new THREE.Vector3();
const _c = new THREE.Color();
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** 一枚手雷身上的特效；物件跟著手雷的池重複使用。 */
interface Track {
  id: number;
  seen: number;
  fly: VfxHandle | null;
  fuse: VfxHandle | null;
  field: VfxHandle | null;
  next: number;
}

interface BodyMesh {
  body: THREE.InstancedMesh;
  glow: THREE.InstancedMesh;
  role: CombatRole;
  count: number;
}

export class SupportFx implements GameSystem {
  readonly name = 'supportFx';
  readonly order = SystemOrder.fx + 5;
  readonly root = new THREE.Group();
  private readonly models: Record<GrenadeModelId, BodyMesh>;
  private readonly beads: BodyMesh;
  private readonly glowMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
  private readonly materials: THREE.Material[] = [this.glowMaterial];
  private readonly tracks = new Map<Grenade, Track>();
  private readonly near: Damageable[] = [];
  private readonly links: THREE.Vector3[] = Array.from({ length: LINKS }, () => new THREE.Vector3());
  private readonly linkList: THREE.Vector3[] = [];
  private readonly offs: (() => void)[] = [];
  private frame = 0;
  private alpha = 0;
  private time = 0;
  private bodies = 0;
  // 落點
  private aim: VfxHandle | null = null;
  private aimKey = '';
  private aimRadius = 0;
  private lock: VfxHandle | null = null;
  // 超載
  private running = '';
  private strike: VfxHandle | null = null;
  private sky: VfxHandle | null = null;
  private dial: VfxHandle | null = null;
  private readonly rings: VfxHandle[] = [];
  private announced = 0;
  private pulse = 0;
  private shots = 0;
  private startGlow = 0;
  private slowAge = -1;
  private slowEnd = -1;

  constructor(private readonly o: SupportFxOptions) {
    this.root.name = 'supportFx';
    this.glowMaterial.name = 'support:glow';
    const make = (id: GrenadeModelId): BodyMesh => {
      const m = GRENADE_MODELS[id]();
      return this.instanced(id, m.body, m.glow, matterColor(m.matter), m.role, BODIES);
    };
    this.models = { frag: make('frag'), arc: make('arc'), cryo: make('cryo'), sticky: make('sticky'), stickyOpen: make('stickyOpen') };
    const b = shardBeads();
    this.beads = this.instanced('beads', b.body, b.glow, matterColor('soot'), 'aegis', PREVIEW_POINTS);
    o.scene.add(this.root);
    this.offs.push(
      o.bus.on('weapon:explosion', (e) => this.onExplosion(e)),
      o.bus.on('player:overdrive', (e) => {
        if (e.phase === 'start') this.onStart();
      }),
      o.bus.on('level:unloaded', () => this.clear()),
      o.bus.on('weapon:fire', (e) => this.onFire(e.dir)),
    );
  }

  private instanced(name: string, body: THREE.BufferGeometry, glow: THREE.BufferGeometry, color: THREE.Color, role: CombatRole, n: number): BodyMesh {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.25, flatShading: false });
    mat.name = `support:${name}`;
    this.materials.push(mat);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material): THREE.InstancedMesh => {
      const x = new THREE.InstancedMesh(g, m, n);
      x.name = `support:${name}`;
      x.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      x.count = 0;
      x.visible = false;
      x.frustumCulled = false;
      this.root.add(x);
      return x;
    };
    const out = { body: mesh(body, mat), glow: mesh(glow, this.glowMaterial), role, count: 0 };
    // 先建立實例色：預熱時的著色器變體與實際使用時一致。
    for (let i = 0; i < n; i++) out.glow.setColorAt(i, _c.set(0xffffff));
    out.glow.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    return out;
  }

  /** 把 _m 寫進下一個實例；level = Bloom 閾值的倍數。 */
  private put(b: BodyMesh, level: number): void {
    b.body.setMatrixAt(b.count, _m);
    b.glow.setMatrixAt(b.count, _m);
    _c.set(roleColor(b.role));
    const lum = Math.max(0.05, _c.r * 0.2126 + _c.g * 0.7152 + _c.b * 0.0722);
    b.glow.setColorAt(b.count++, _c.multiplyScalar((level * this.o.getBloomThreshold()) / lum));
  }

  private finish(b: BodyMesh): void {
    for (const m of [b.body, b.glow]) {
      m.count = b.count;
      m.visible = b.count > 0;
      if (b.count > 0) m.instanceMatrix.needsUpdate = true;
    }
    if (b.count > 0) b.glow.instanceColor!.needsUpdate = true;
    b.count = 0;
  }

  render(alpha: number, frame: Readonly<FrameInfo>): void {
    this.time += frame.dt;
    this.frame++;
    this.alpha = alpha;
    this.renderPreview();
    this.o.grenades.pool.forEachActive(this.addGrenade);
    if (this.bodies > 0) for (const m of Object.values(this.models)) this.finish(m);
    this.bodies = 0;
    for (const m of Object.values(this.models)) this.bodies += m.body.count;
    for (const t of this.tracks.values()) if (t.seen !== this.frame) this.drop(t);
    this.renderOverdrive(frame.dt);
  }

  // ── 落點預覽 ──

  private renderPreview(): void {
    const g = this.o.grenades;
    // 預覽只在這裡更新（HUD 與測試也讀 g.preview）。
    const p = g.updatePreview();
    if (!p) {
      this.aim?.stop(true);
      this.lock?.stop(true);
      this.aim = this.lock = null;
      if (this.beads.body.visible) this.finish(this.beads);
      return;
    }
    const every = this.o.getQuality() === 'low' ? 2 : 1;
    for (let i = 0; i < p.count; i += every) {
      const k = i * 3;
      _p.set(p.points[k]!, p.points[k + 1]!, p.points[k + 2]!);
      const j = Math.min(p.count - 1, i + 1) * 3;
      _n.set(p.points[j]!, p.points[j + 1]!, p.points[j + 2]!).sub(_p);
      // 沿飛行方向的碎晶；近的小、遠的大，畫面上看起來差不多大。
      if (_n.lengthSq() > 1e-6) _q.setFromUnitVectors(UP, _n.normalize());
      const away = Math.hypot(_p.x - p.points[0]!, _p.y - p.points[1]!, _p.z - p.points[2]!);
      _m.compose(_p, _q, _s.setScalar(0.45 + Math.min(3, away * 0.1)));
      this.put(this.beads, 1.5);
    }
    this.finish(this.beads);
    const radius = g.previewRadius;
    const id = g.type.id;
    if (g.type.behavior === 'bounce') _n.copy(UP);
    else _n.set(p.normal.x, p.normal.y, p.normal.z);
    _p.set(p.end.x, p.end.y, p.end.z);
    this.anchor(_p, _n);
    if (!this.aim?.alive || this.aimKey !== id || this.aimRadius !== radius) {
      this.aim?.stop(true);
      this.aimKey = id;
      this.aimRadius = radius;
      this.aim = this.o.vfx.play(`grenade.${id}.aim`, { pos: _p, normal: _n, radius, seed: 1 });
    } else this.aim.move(_p, _n);
    if (p.onTarget) {
      if (!this.lock?.alive) this.lock = this.o.vfx.play('grenade.lock', { pos: p.end, scale: 0.62, seed: 1 });
      else this.lock.move(p.end);
    } else if (this.lock) {
      this.lock.stop(true);
      this.lock = null;
    }
  }

  /** 打在敵人身上（附近沒有牆與地面）時，把範圍環放到腳下的地面；寫回 p、n。 */
  private anchor(p: THREE.Vector3, n: THREE.Vector3): void {
    const ph = this.o.physics;
    if (ph.raycast(_v.copy(p).addScaledVector(n, 0.05), _s.copy(n).negate(), 0.4)) return;
    const hit = ph.raycast(_v.copy(p), DOWN, SUPPORT_FX_CONFIG.groundSnap);
    n.copy(UP);
    if (hit) p.set(hit.point.x, hit.point.y, hit.point.z);
  }

  // ── 手雷 ──

  private track(g: Grenade): Track {
    let t = this.tracks.get(g);
    if (!t) this.tracks.set(g, (t = { id: -1, seen: 0, fly: null, fuse: null, field: null, next: 0 }));
    if (t.id !== g.id) {
      this.drop(t);
      t.id = g.id;
      t.next = 0;
    }
    t.seen = this.frame;
    return t;
  }

  private drop(t: Track): void {
    t.fly?.stop(true);
    t.fuse?.stop(true);
    t.field?.stop(true);
    t.fly = t.fuse = t.field = null;
  }

  private readonly addGrenade = (g: Grenade): void => {
    const { vfx } = this.o;
    const t = this.track(g);
    _p.set(g.previousPosition.x, g.previousPosition.y, g.previousPosition.z).lerp(_v.set(g.position.x, g.position.y, g.position.z), this.alpha);
    const id = g.type.id;
    if (g.state === 'field') return this.renderField(g, t);
    // 剛出手時在鏡頭前：先縮小，避免擋住畫面。
    const size = Math.min(1, 0.2 + g.age * 6);
    if (id === 'singularity') {
      if (size < 1) return;
      if (!t.fly) t.fly = vfx.play('grenade.singularity.fly', { pos: _p });
      else t.fly.move(_p);
      return;
    }
    const stuck = g.state === 'stuck';
    let level = 1.6;
    if (id === 'frag') {
      // 裂縫隨引信愈來愈亮，最後四分之一開始閃動。
      const k = Math.min(1, g.age / Math.max(0.1, g.type.fuse));
      level = 0.7 + 2.6 * k * k + (k > 0.75 ? 0.7 * Math.sin(g.age * 40) : 0);
    } else if (id === 'arc') {
      if (!t.fly && size >= 1) t.fly = vfx.play('grenade.arc.fly', { pos: _p });
      else t.fly?.move(_p);
    } else if (id === 'cryo' && size >= 1 && g.age >= t.next) {
      t.next = g.age + SUPPORT_FX_CONFIG.trailEvery;
      vfx.play('grenade.cryo.trail', { pos: _p });
    }
    if (stuck) {
      const k = 1 - g.timer / Math.max(0.01, g.type.fuse);
      level = 1.2 + 2 * ((k * 3) % 1);
      _n.set(g.normal.x, g.normal.y, g.normal.z);
      if (!t.fuse) t.fuse = vfx.play('grenade.sticky.fuse', { pos: _p, scale: 0.42 });
      else t.fuse.move(_p);
      t.fuse.setProgress(k);
      _q.setFromUnitVectors(UP, _n);
    } else _q.setFromAxisAngle(_n.set(0.6, 0.8, 0), g.age * (id === 'arc' ? 18 : 11));
    _m.compose(_p, _q, _s.setScalar(size));
    const model = this.models[id === 'sticky' && stuck ? 'stickyOpen' : (id as GrenadeModelId)] ?? this.models.frag;
    if (model.count >= BODIES) return;
    this.put(model, level);
    this.bodies++;
  };

  private renderField(g: Grenade, t: Track): void {
    const c = SUPPORT_FX_CONFIG;
    const { vfx } = this.o;
    if (t.fly) {
      t.fly.stop(true);
      t.fly = null;
    }
    if (!t.field) {
      t.field = vfx.play('grenade.singularity', { pos: _p, normal: g.normal, radius: g.fieldRadius });
      t.next = g.timer;
    }
    // 引爆前縮成一點，然後靜止。
    t.field.setProgress(smooth((c.still + c.shrink - g.timer) / c.shrink));
    if (g.timer > t.next || g.timer < c.still + c.shrink) return;
    t.next = g.timer - c.pullEvery;
    this.linkList.length = 0;
    for (const x of g.pulled) if (x.alive && this.linkList.length < LINKS) this.linkList.push(this.links[this.linkList.length]!.copy(x.getCenter(_v) as THREE.Vector3));
    // 彩帶的終點是黑球。
    _p.addScaledVector(_n.set(g.normal.x, g.normal.y, g.normal.z), g.fieldRadius * SINGULARITY_HEIGHT);
    vfx.play('grenade.singularity.pull', { pos: _p, normal: g.normal, scale: g.fieldRadius, links: this.linkList });
  }

  private onExplosion(e: Readonly<GameEvents['weapon:explosion']>): void {
    const { vfx } = this.o;
    if (e.weaponId.startsWith(OVERDRIVE_WEAPON_PREFIX)) {
      vfx.play(`${e.weaponId.replace(':', '.')}.shell`, { pos: e.point, normal: e.normal, radius: e.radius });
      if (e.normal.y > 0.7) vfx.play('grenade.shake', { pos: e.point, scale: e.radius });
      return;
    }
    if (!e.weaponId.startsWith(GRENADE_WEAPON_PREFIX) || !(e.radius > 0)) return;
    const type = e.weaponId.slice(GRENADE_WEAPON_PREFIX.length);
    _p.set(e.point.x, e.point.y, e.point.z);
    _n.set(e.normal.x, e.normal.y, e.normal.z);
    if (type === 'frag') _n.copy(UP);
    // 黏在敵人身上的往外噴發，不搬到地上。
    if (type !== 'sticky') this.anchor(_p, _n);
    this.linkList.length = 0;
    if (type === 'arc' || type === 'cryo') {
      this.near.length = 0;
      this.o.findTargets(e.point, e.radius, this.near);
      for (const x of this.near) {
        if (this.linkList.length >= LINKS) break;
        const at = this.links[this.linkList.length]!.copy(x.getCenter(_v) as THREE.Vector3);
        if (type === 'arc') this.linkList.push(at);
        else if (x.status?.frozen) {
          at.y -= 0.9;
          this.linkList.push(at);
          vfx.play('grenade.cryo.encase', { pos: at });
        }
      }
      this.near.length = 0;
    }
    vfx.play(type === 'singularity' ? 'grenade.singularity.collapse' : `grenade.${type}`, { pos: _p, normal: _n, radius: e.radius, ...(type === 'arc' ? { links: this.linkList } : {}) });
    this.shake(_p, _n, e.radius);
  }

  /** 場景反應：地上的小石子跳一下，附近的牆落塵。只有視覺，低畫質略過。 */
  private shake(p: THREE.Vector3, n: THREE.Vector3, radius: number): void {
    const { vfx, physics } = this.o;
    if (this.o.getQuality() === 'low') return;
    if (n.y > 0.7) vfx.play('grenade.shake', { pos: p, scale: radius });
    const c = SUPPORT_FX_CONFIG;
    _v.copy(p).addScaledVector(n, 0.3);
    _v.y += c.wallHeight;
    for (const dir of SIDES) {
      const hit = physics.raycast(_v, dir, radius * c.wallReach);
      if (hit) vfx.play('grenade.shake.wall', { pos: _s.set(hit.point.x - dir.x * 0.25, hit.point.y, hit.point.z - dir.z * 0.25) });
    }
  }

  // ── 超載 ──

  private onStart(): void {
    const { overdrive: od, vfx, feet } = this.o;
    const c = SUPPORT_FX_CONFIG;
    this.endOverdrive();
    this.running = od.current.id;
    this.startGlow = 1;
    this.announced = 0;
    vfx.play('overdrive.start', { pos: feet, scale: c.startRadius });
    if (od.current.kind === 'slow') {
      this.slowAge = 0;
      this.slowEnd = -1;
      vfx.play('overdrive.timeslow', { pos: feet, scale: SLOW_LOOK_CONFIG.radius }).setProgress(1);
      this.dial = vfx.play('overdrive.timeslow.dial', { pos: feet, scale: c.dialRadius });
    } else if (od.current.kind === 'rate') {
      this.pulse = 0;
      for (const r of c.muzzleRings) this.rings.push(vfx.play('overdrive.overclock', { pos: feet, scale: r }));
    } else {
      const s = od.strike;
      this.strike = vfx.play('overdrive.orbital', { pos: s.center, radius: s.radius });
      _p.set(s.center.x, s.center.y + c.skyHeight, s.center.z);
      this.sky = vfx.play('overdrive.orbital.sky', { pos: _p, scale: s.radius * c.skyScale });
    }
  }

  /** 收掉持續的特效；時間緩流另外把顏色收回來。 */
  private endOverdrive(): void {
    if (!this.running) return;
    this.running = '';
    if (this.slowAge >= 0) {
      this.slowEnd = 0;
      this.o.vfx.play('overdrive.timeslow.end', { pos: this.o.feet, scale: SLOW_LOOK_CONFIG.radius }).setProgress(1);
    }
    this.strike?.stop();
    this.sky?.stop();
    this.dial?.stop();
    for (const r of this.rings) r.stop();
    this.rings.length = 0;
    this.strike = this.sky = this.dial = null;
  }

  private onFire(dir: Readonly<Vec3Like>): void {
    if (this.rings.length === 0) return;
    this.pulse = 1;
    // 彈殼換成碎晶：從槍口後方往右拋。每兩發一顆，避免佔滿句柄。
    if (this.shots++ % 2 > 0) return;
    this.o.muzzle.muzzleWorld(_p);
    _v.set(1, 0, 0).applyQuaternion(this.o.camera.quaternion);
    _p.addScaledVector(_n.set(dir.x, dir.y, dir.z), -0.32).addScaledVector(_v, 0.06);
    this.o.vfx.play('overdrive.overclock.casing', { pos: _p, normal: _v.addScaledVector(UP, 0.8).normalize() });
  }

  private renderOverdrive(dt: number): void {
    const { overdrive: od, vfx, feet } = this.o;
    const c = SUPPORT_FX_CONFIG;
    if (this.running && !od.active) this.endOverdrive();
    const kind = this.running ? od.current.kind : '';
    if (this.dial) {
      this.dial.move(feet);
      this.dial.setProgress(od.remaining / Math.max(0.01, od.duration));
    }
    if (this.strike) {
      this.strike.setProgress(1 - od.elapsed / Math.max(0.01, od.strike.delay));
      while (this.announced < od.shellCount && od.elapsed >= od.shells[this.announced]!.at - c.shellLead)
        vfx.play('overdrive.orbital.next', { pos: od.shells[this.announced++]!.position, scale: od.strike.blastRadius });
    }
    this.pulse = Math.max(0, this.pulse - dt / c.pulseTime);
    if (this.rings.length > 0) {
      this.o.muzzle.muzzleWorld(_p);
      _n.set(0, 0, -1).applyQuaternion(this.o.camera.quaternion);
      for (let i = 0; i < this.rings.length; i++) {
        const r = this.rings[i]!;
        r.move(_v.copy(_p).addScaledVector(_n, c.muzzleOffset[i]! * (1 + 0.25 * this.pulse)), _n);
        r.setProgress(this.pulse);
      }
    }
    // 槍身的刻紋：起手時每一種都亮一下，超頻期間一直流動。
    this.startGlow = Math.max(0, this.startGlow - dt / 0.35);
    const rate = kind === 'rate';
    setOverclockGlow(rate ? 1 : smooth(this.startGlow * 2), rate ? od.remaining / Math.max(0.01, od.duration) : 1, this.time % 1000);
    this.renderSlow(dt);
  }

  private renderSlow(dt: number): void {
    HOSTILE_BOLT_LOOK.trail = this.running && this.slowAge >= 0 ? SUPPORT_FX_CONFIG.boltTrail : 1;
    if (this.slowAge < 0) return;
    const { uSlow, uSlowPos, uSlowFlat } = SLOW_LOOK;
    this.slowAge += dt;
    let front = slowFront(this.slowAge);
    let flat = smooth(this.slowAge / 0.4);
    if (this.slowEnd >= 0) {
      this.slowEnd += dt;
      front = slowRecall(this.slowEnd);
      flat = 1 - smooth(this.slowEnd / SLOW_LOOK_CONFIG.close);
      if (this.slowEnd >= SLOW_LOOK_CONFIG.close) {
        this.slowAge = this.slowEnd = -1;
        uSlow.value.x = uSlowFlat.value = 0;
        return;
      }
    }
    // 高、極致由世界合成處理（看得到波前）；低、中只有調色。
    const deep = this.o.vfx.quality === 'high' || this.o.vfx.quality === 'ultra';
    uSlow.value.set(deep ? SLOW_LOOK_CONFIG.amount : 0, front, this.o.vfx.reduced.reduceFlash ? 0.5 : 1, this.o.getBloomThreshold());
    uSlowPos.value.set(this.o.feet.x, this.o.feet.y, this.o.feet.z);
    uSlowFlat.value = deep ? 0 : SLOW_LOOK_CONFIG.amount * flat;
  }

  /** 立刻收掉全部（換關卡、重新開始）：不播放收尾，顏色馬上還原。 */
  clear(): void {
    for (const t of this.tracks.values()) this.drop(t);
    this.slowAge = this.slowEnd = -1;
    this.endOverdrive();
    this.startGlow = this.pulse = 0;
    setOverclockGlow(0, 1, 0);
    SLOW_LOOK.uSlow.value.x = SLOW_LOOK.uSlowFlat.value = 0;
    HOSTILE_BOLT_LOOK.trail = 1;
    this.aim?.stop(true);
    this.lock?.stop(true);
    this.aim = this.lock = null;
  }

  dispose(): void {
    this.clear();
    for (const off of this.offs.splice(0)) off();
    this.root.removeFromParent();
    this.root.traverse((x) => {
      if (!(x instanceof THREE.InstancedMesh)) return;
      (x.geometry as THREE.BufferGeometry).dispose();
      x.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}
