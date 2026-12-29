// 任務目標的場景物件（M4-05；M7-20 改成遺跡語言）：Boss 大門（碰撞＋各區的石門，主要目標完成後升起）、上傳信標（長按啟動）、
// 晶核（點按拾取）、收集器、撤離點、檢查點的長明燈。每個任務 build 一次，離開任務地圖 clear。
// 外觀：石頭與金屬用同一組實例（PropBatch，兩個 draw call）、光與地面圈用另一個實例網格（ObjectiveFx，一個 draw call），
// 大門用遺跡構件與關卡自己的材質。顏色只有「互動」與「己方能量」；判定（範圍、時間、互動距離、大門的碰撞）都不在這裡改。
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ConfigSchema } from '@/debug/DebugPanel';
import { ROLE_PALETTE, roleHex } from '@/fx/language/VisualLanguage';
import type { Interactable, InteractionSystem } from '@/interaction';
import { COLLISION_PRESETS } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { Vec3Tuple } from '@/world/LevelData';
import type { LevelMaterialId } from '@/world/MaterialDefs';
import { WARDEN_IDS, type WardenId } from '@/world/glyphs';
import type { WorldConnector } from '@/world/rooms/RoomFormat';
import { PropBatch, propMaterial } from '@/world/PropBatch';
import { LEAF_GLYPHS } from '@/world/ruins/leaf';
import { pieceGeometry } from '@/world/ruins/RuinDecor';
import { ruinTheme } from '@/world/ruins/themes';
import type { CoreState, MissionFlow } from '@/missions/flow/MissionFlow';
import type { MissionFlowConfig } from '@/missions/flow/config';
import { COLLECTOR, GATE_GLYPH_HEIGHT, LAMP_FLAME, missionGeometries, OBELISK_TOP, PETAL_HINGE, type MissionShape } from '@/missions/flow/missionShapes';
import { ObjectiveFx, objectiveGlow, type ObjectiveQuad } from '@/missions/flow/ObjectiveFx';

/** 大門升起的時間（s）。 */
const GATE_OPEN_TIME = 1.6;

/** 外觀的數值（調參面板「任務流程/外觀」）。 */
export const MISSION_VISUAL_CONFIG = {
  /** 上傳信標的大小倍率（互動點與範圍不變）。 */
  uplinkScale: 1.45,
  /** 天線葉片打開的角度（度）：未開始、進行、受干擾、完成。 */
  petalIdle: 8,
  petalRunning: 62,
  petalBroken: 128,
  petalDone: 30,
  /** 進行中天線的轉速（rad/s）；受干擾時停下。 */
  spin: 1.4,
  /** 受干擾時裂紋閃爍的頻率（Hz）與最暗的比例。 */
  crackHz: 2.4,
  crackFloor: 0.35,
  /** 收集器離投放圈中心多遠（m；側移才不會擋住大門）。 */
  collectorSide: 2.8,
  /** 撤離光柱的高度與連到碎晶航跡那一段的長度（m）、仰角（度）。 */
  beamHeight: 95,
  linkLength: 420,
  linkPitch: 38,
  /** 導引線：長度（m）與停留（s）。 */
  guideLength: 12,
  guideTime: 2,
};
export type MissionVisualConfig = typeof MISSION_VISUAL_CONFIG;

export const MISSION_VISUAL_PANEL: ConfigSchema<MissionVisualConfig> = {
  uplinkScale: { label: '信標大小', min: 0.5, max: 2.5, step: 0.05 },
  petalIdle: { label: '天線・未開始 °', min: 0, max: 180, step: 1 },
  petalRunning: { label: '天線・進行 °', min: 0, max: 180, step: 1 },
  petalBroken: { label: '天線・受干擾 °', min: 0, max: 180, step: 1 },
  petalDone: { label: '天線・完成 °', min: 0, max: 180, step: 1 },
  spin: { label: '天線轉速', min: 0, max: 6, step: 0.1 },
  crackHz: { label: '裂紋閃爍 Hz', min: 0.2, max: 3, step: 0.1 },
  crackFloor: { label: '裂紋最暗', min: 0, max: 1, step: 0.05 },
  collectorSide: { label: '收集器側移 m（下次載入）', min: 0, max: 6, step: 0.1 },
  beamHeight: { label: '撤離光柱高 m', min: 20, max: 200, step: 5 },
  linkLength: { label: '連到航跡 m', min: 0, max: 700, step: 10 },
  linkPitch: { label: '航跡仰角 °', min: 0, max: 85, step: 1 },
  guideLength: { label: '導引線長 m', min: 4, max: 30, step: 1 },
  guideTime: { label: '導引線停留 s', min: 0.5, max: 6, step: 0.1 },
};

export interface MissionVisualsOptions {
  scene: THREE.Scene;
  physics: Physics;
  interaction: InteractionSystem;
  /** 大門的材質：這張關卡的遺跡材質（共用、不釋放）。 */
  gateMaterial: (id: LevelMaterialId) => THREE.Material;
  uvTileMeters?: number;
  flow: MissionFlow;
  config: MissionFlowConfig;
  visual?: MissionVisualConfig;
  /** 刺殺目標目前的頭頂位置（沒有在場 = false）。 */
  targetTop?: (out: Vec3Like) => boolean;
  /** 長按啟動上傳、拾取晶核的提示文字。 */
  prompts: { uplink: () => string; uplinkRunning: () => string; core: () => string };
}

interface Gate {
  root: THREE.Group;
  collider: RAPIER.Collider | null;
  gen: number;
  baseY: number;
  height: number;
  t: number;
  open: boolean;
  glyphs: number[];
  /** 每個字形的亮度 0–1（往目標慢慢靠）。 */
  lit: number[];
}

interface Uplink {
  pos: Vec3Tuple;
  body: number;
  cracks: number;
  mast: number;
  petals: number[];
  open: number;
  spin: number;
}

interface CoreProp {
  state: CoreState;
  core: number;
  chain: number;
}

/** 合成一批的長明燈上限（任務地圖實際約 20–40 盞；超過的不畫）。 */
const MAX_LAMPS = 64;

interface Lamp {
  id: string;
  flame: number;
  at: THREE.Vector3;
  lit: number;
  on: boolean;
}

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _e = new THREE.Euler();
const _c = new THREE.Color();
const _top: Vec3Like = { x: 0, y: 0, z: 0 };
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const RAD = Math.PI / 180;
const ease = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-rate * dt));
/** 方位 → 往外的方向（N = −Z）。 */
const DOOR_DIR: Readonly<Record<WorldConnector['dir'], readonly [number, number]>> = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

export class MissionVisuals {
  readonly root = new THREE.Group();
  readonly props: PropBatch<MissionShape>;
  readonly fx = new ObjectiveFx();
  readonly visual: MissionVisualConfig;
  private readonly offs: (() => void)[] = [];
  private gate: Gate | null = null;
  private uplink: Uplink | null = null;
  private cores: CoreProp[] = [];
  private collector: { zone: Vec3Tuple; at: THREE.Vector3; yaw: number; plinth: number; hands: { open: number; shut: number }[]; held: number } | null = null;
  private lamps: Lamp[] = [];
  private embers = -1;
  /** 低畫質 = false。 */
  detail = true;
  private time = 0;
  private warden: WardenId = 'ringbearer';
  private heading = 0;
  private readonly guide = { points: [] as THREE.Vector3[], n: 0, start: -1e9 };
  private readonly interact = new THREE.Color();
  private readonly aegis = new THREE.Color();
  private hex = { interact: 0, aegis: 0 };
  private palette = -1;

  constructor(private readonly o: MissionVisualsOptions) {
    this.visual = o.visual ?? MISSION_VISUAL_CONFIG;
    this.root.name = 'mission:objectives';
    this.props = new PropBatch<MissionShape>('mission', propMaterial(), missionGeometries(), 160, { lamp: MAX_LAMPS, flame: MAX_LAMPS });
    this.root.add(this.props.root, this.fx.root);
    o.scene.add(this.root);
  }

  /** 撤離點看得到（煙霧測試）。 */
  get extractVisible(): boolean {
    const run = this.o.flow.run;
    return Boolean(run && run.stageKind === 'extract' && !run.result && this.fx.mesh.visible);
  }

  /** 建立這個任務的物件（先 clear）。 */
  build(door: WorldConnector): void {
    this.clear();
    const run = this.o.flow.run;
    if (!run) return;
    const { data, biome } = run.mission;
    this.warden = ruinTheme(biome).warden;
    this.heading = data.vista?.heading ?? 0;
    const plan = run.plan;
    this.buildGate(door, run.gateOpen, biome);
    if (plan.uplink) this.buildUplink(plan.uplink.pos);
    for (const c of run.cores) this.buildCore(c);
    if (plan.collector && run.cores.length > 0) this.buildCollector(plan.collector, door);
    for (const cp of data.checkpoints) if (cp.respawn !== false) this.buildLamp(cp.id, cp.pos, cp.yaw);
    this.placeLamps();
    this.update(0);
  }

  clear(): void {
    for (const off of this.offs.splice(0)) off();
    const g = this.gate;
    if (g?.collider) this.o.physics.removeCollider(g.collider, g.gen);
    if (g) {
      this.root.remove(g.root);
      g.root.traverse((x) => {
        if (x instanceof THREE.Mesh) x.geometry.dispose();
      });
    }
    this.gate = null;
    this.uplink = null;
    this.cores = [];
    this.collector = null;
    this.lamps = [];
    this.embers = -1;
    this.guide.n = 0;
    this.props.clear();
    this.fx.begin(this.time);
    this.fx.end();
  }

  // ── 預熱：著色器與第一次繪製都在載入時完成 ──

  private warm: number[] = [];

  warmup(at: Readonly<Vec3Like>): void {
    this.syncPalette();
    for (const k of ['obelisk', 'cracks', 'handOpen'] as const) {
      const i = this.props.add(k);
      this.props.transform(i, _m.makeTranslation(at.x, at.y, at.z));
      this.warm.push(i);
    }
    this.props.warm(true);
    this.fx.begin(this.time);
    this.fx.add({ form: 'progress', pos: at, color: this.hex.interact, size: 1 });
    this.fx.add({ form: 'glyph', pos: at, color: this.hex.interact, size: 0.4 });
    this.fx.end();
  }

  endWarmup(): void {
    for (const i of this.warm) this.props.remove(i);
    this.warm = [];
    this.props.warm(false);
    this.fx.begin(this.time);
    this.fx.end();
    this.update(0);
  }

  // ── 大門 ──

  private buildGate(door: WorldConnector, open: boolean, biome: string): void {
    const thick = 0.6;
    const along = door.dir === 'N' || door.dir === 'S';
    const width = door.width + 0.4;
    const sx = along ? width : thick;
    const sz = along ? thick : width;
    const root = new THREE.Group();
    root.name = 'mission:gate';
    // 正面朝房間（連接點的反方向）。
    const [dx, dz] = DOOR_DIR[door.dir];
    const yaw = Math.atan2(-dx, -dz);
    root.rotation.y = yaw;
    root.position.set(door.pos[0], door.pos[1], door.pos[2]);
    for (const part of pieceGeometry('bossLeaf', { width, height: door.height, depth: thick }, biome, this.o.uvTileMeters ?? 1)) {
      const mesh = new THREE.Mesh(part.geometry, this.o.gateMaterial(part.material));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    }
    this.root.add(root);
    root.updateMatrixWorld(true);
    const glyphs = ([0, 1, 2, 3, 4, 5] as const).map((i) => this.props.add(`gate.${this.warden}.${i}`));
    this.gate = { root, collider: null, gen: this.o.physics.generation, baseY: door.pos[1], height: door.height, t: open ? GATE_OPEN_TIME : 0, open, glyphs, lit: glyphs.map(() => (open ? 1 : 0)) };
    if (open) root.visible = false;
    else {
      const desc = RAPIER.ColliderDesc.cuboid(sx / 2, door.height / 2, sz / 2).setTranslation(door.pos[0], door.pos[1] + door.height / 2, door.pos[2]).setCollisionGroups(COLLISION_PRESETS.world);
      this.gate.collider = this.o.physics.createStaticCollider(desc, { surface: 'metal', wallRunnable: false, grappleable: false, owner: 'mission-gate' });
    }
    this.poseGate(this.gate, width);
  }

  private gateWidth = 0;

  private poseGate(g: Gate, width = this.gateWidth): void {
    this.gateWidth = width;
    g.root.updateMatrixWorld(true);
    const def = LEAF_GLYPHS[this.warden];
    const k = g.height / GATE_GLYPH_HEIGHT;
    g.glyphs.forEach((id, i) => {
      if (!g.root.visible) return this.props.hide(id);
      const [x, y] = def.at[i]!;
      _m2.compose(_p.set(x * width, y * g.height, 0.27), _q.identity(), _s.setScalar(k));
      this.props.transform(id, _m.multiplyMatrices(g.root.matrixWorld, _m2));
    });
    _s.setScalar(1);
  }

  private setGate(open: boolean): void {
    const g = this.gate;
    if (!g || g.open === open) return;
    g.open = open;
    if (open && g.collider) {
      this.o.physics.removeCollider(g.collider, g.gen);
      g.collider = null;
    }
  }

  private updateGate(dt: number): void {
    const g = this.gate;
    const run = this.o.flow.run;
    if (!g || !run) return;
    this.setGate(run.gateOpen);
    if (g.open && g.t < GATE_OPEN_TIME) {
      g.t = Math.min(GATE_OPEN_TIME, g.t + dt);
      const k = g.t / GATE_OPEN_TIME;
      g.root.position.y = g.baseY + g.height * k * k;
      if (g.t >= GATE_OPEN_TIME) g.root.visible = false;
      this.poseGate(g);
    }
    if (!g.root.visible) return;
    // 字形依主要目標的進度逐一亮起（未亮的只剩一點餘光）。
    const pr = run.primaryProgress();
    const n = run.gateOpen ? 6 : pr.total > 0 ? (pr.current / pr.total) * 6 : 0;
    for (let i = 0; i < 6; i++) {
      const want = Math.min(1, Math.max(0, n - i));
      g.lit[i] = dt > 0 ? ease(g.lit[i]!, want, 5, dt) : want;
      _c.copy(this.interact).multiplyScalar(0.16);
      this.props.color(g.glyphs[i]!, _c.lerp(this.aegis, g.lit[i]!));
    }
  }

  // ── 上傳信標 ──

  private buildUplink(pos: Vec3Tuple): void {
    const add = (k: MissionShape): number => this.props.add(k);
    this.uplink = { pos, body: add('obelisk'), cracks: add('cracks'), mast: add('mast'), petals: [add('petal'), add('petal'), add('petal')], open: this.visual.petalIdle, spin: 0.35 };
    const flow = this.o.flow;
    const item: Interactable = {
      kind: 'terminal',
      radius: 0.6,
      useRange: 3,
      holdTime: this.o.config.uplink.holdTime,
      getPosition: (out: Vec3Like) => {
        out.x = pos[0];
        out.y = pos[1] + 1.4;
        out.z = pos[2];
        return out;
      },
      enabled: () => {
        const run = flow.run;
        return Boolean(run && flow.inProgress && run.stageKind === 'primary' && run.uplinkState === 'idle');
      },
      prompt: () => ({ press: this.o.prompts.uplink(), hold: this.o.prompts.uplink() }),
      onPress: () => undefined,
      onHold: () => void flow.activateUplink(),
    };
    this.offs.push(this.o.interaction.register(item));
  }

  private updateUplink(dt: number): void {
    const u = this.uplink;
    const run = this.o.flow.run;
    if (!u || !run) return;
    const v = this.visual;
    const running = run.uplinkState === 'running';
    const done = run.uplinkState === 'done';
    const broken = running && !run.uplinkInside;
    const want = done ? v.petalDone : broken ? v.petalBroken : running ? v.petalRunning : v.petalIdle;
    u.open = dt > 0 ? ease(u.open, want, 6, dt) : want;
    if (running && !broken) u.spin += dt * v.spin;
    const size = v.uplinkScale;
    _s.setScalar(size);
    _m.compose(_p.set(u.pos[0], u.pos[1], u.pos[2]), _q.identity(), _s);
    this.props.transform(u.body, _m);
    // 裂紋只在受干擾時出現，亮度來回閃。
    const flicker = v.crackFloor + (1 - v.crackFloor) * (0.5 + 0.5 * Math.sin(this.time * Math.PI * 2 * v.crackHz));
    if (broken) this.props.transform(u.cracks, _m);
    else this.props.hide(u.cracks);
    this.props.color(u.cracks, _c.copy(this.interact).multiplyScalar(flicker));
    const live = done || (running && !broken) ? this.aegis : this.interact;
    const k = done ? 1.15 : running ? (broken ? 0.3 * flicker : 1) : 0.7;
    this.props.color(u.body, _c.copy(live).multiplyScalar(broken ? 0.35 : k));
    _m.compose(_p.set(u.pos[0], u.pos[1], u.pos[2]), _q.setFromAxisAngle(AXIS_Y, u.spin), _s);
    this.props.transform(u.mast, _m);
    this.props.color(u.mast, _c.copy(live).multiplyScalar(k));
    u.petals.forEach((id, i) => {
      const a = u.spin + (i / 3) * Math.PI * 2;
      _q.setFromEuler(_e.set(u.open * RAD, a, 0, 'YXZ'));
      _p.set(u.pos[0] + Math.sin(a) * PETAL_HINGE.out * size, u.pos[1] + (OBELISK_TOP + PETAL_HINGE.up) * size, u.pos[2] + Math.cos(a) * PETAL_HINGE.out * size);
      this.props.transform(id, _m.compose(_p, _q, _s));
      this.props.color(id, _c.copy(live).multiplyScalar(k));
    });
    _s.setScalar(1);
    // 地面的刻度環：圈 = 上傳範圍，刻度 = 進度；玩家在圈外時整圈碎開、不再轉。
    const total = Math.max(1e-3, this.o.config.uplink.duration);
    this.fx.add({
      form: 'progress',
      pos: { x: u.pos[0], y: u.pos[1], z: u.pos[2] },
      color: done ? this.hex.aegis : this.hex.interact,
      fill: this.hex.aegis,
      size: this.o.config.uplink.radius,
      progress: done ? 1 : running ? run.uplinkProgress / total : 0,
      broken,
      spin: u.spin * 0.35,
      alpha: done ? 0.55 : running ? (broken ? 0.55 + 0.45 * flicker : 1) : 0.7,
    });
  }

  // ── 晶核 ──

  private buildCore(state: CoreState): void {
    const pos = state.pos;
    this.cores.push({ state, core: this.props.add('core'), chain: this.props.add('chain') });
    const flow = this.o.flow;
    const item: Interactable = {
      kind: 'item',
      radius: 0.6,
      useRange: 2.6,
      holdTime: null,
      getPosition: (out: Vec3Like) => {
        out.x = pos[0];
        out.y = pos[1] + 1.1;
        out.z = pos[2];
        return out;
      },
      enabled: () => state.state === 'ground' && flow.inProgress,
      prompt: () => ({ press: this.o.prompts.core() }),
      onPress: () => void flow.pickCore(state.id),
    };
    this.offs.push(this.o.interaction.register(item));
  }

  private updateCores(): void {
    for (const c of this.cores) {
      if (c.state.state !== 'ground') {
        this.props.hide(c.core);
        this.props.hide(c.chain);
        continue;
      }
      const [x, y, z] = c.state.pos;
      const bob = Math.sin(this.time * 2 + x) * 0.07;
      this.props.transform(c.core, _m.compose(_p.set(x, y + 1.1 + bob, z), _q.setFromAxisAngle(AXIS_Y, this.time * 0.9), _s));
      this.props.transform(c.chain, _m.compose(_p.set(x, y + 1.1 + bob * 0.5, z), _q.setFromAxisAngle(AXIS_Y, -this.time * 0.35), _s));
      this.props.color(c.core, _c.copy(this.interact).multiplyScalar(0.9 + 0.15 * Math.sin(this.time * 3 + z)));
      this.fx.add({ form: 'zone', pos: { x, y, z }, color: this.hex.interact, size: 1, alpha: 0.85 });
    }
  }

  // ── 收集器 ──

  private buildCollector(zone: Vec3Tuple, door: WorldConnector): void {
    // 投放圈就在大門前的檢查點上，石像往門的側邊讓開；側邊有牆或沒有地面就換邊，都不行才放回中央。
    const [dx, dz] = DOOR_DIR[door.dir];
    const side = this.visual.collectorSide;
    const at = new THREE.Vector3(zone[0], zone[1], zone[2]);
    for (const s of [1, -1]) {
      const x = zone[0] - dz * s * side;
      const z = zone[2] + dx * s * side;
      const wall = this.o.physics.raycast({ x: zone[0], y: zone[1] + 1, z: zone[2] }, { x: x - zone[0], y: 0, z: z - zone[2] }, side + 1);
      const ground = this.o.physics.raycast({ x, y: zone[1] + 1, z }, { x: 0, y: -1, z: 0 }, 1.3);
      if (wall || !ground) continue;
      at.set(x, zone[1], z);
      break;
    }
    this.collector = {
      zone, at, yaw: Math.atan2(zone[0] - at.x, zone[2] - at.z), held: this.props.add('core'), plinth: this.props.add('plinth'),
      hands: [0, 1, 2].map(() => ({ open: this.props.add('handOpen'), shut: this.props.add('handShut') })),
    };
  }

  private updateCollector(): void {
    const c = this.collector;
    const run = this.o.flow.run;
    if (!c || !run) return;
    const total = Math.max(1, run.cores.length);
    const done = run.deposited / total;
    const complete = run.deposited >= total;
    _m.compose(c.at, _q.setFromAxisAngle(AXIS_Y, c.yaw), _s);
    this.props.transform(c.plinth, _m);
    this.props.color(c.plinth, _c.copy(complete ? this.aegis : this.interact).multiplyScalar(run.carried > 0 || complete ? 1 : 0.45));
    c.hands.forEach((h, i) => {
      _m.compose(c.at, _q.setFromAxisAngle(AXIS_Y, c.yaw + ((i + 0.5) / 3) * Math.PI * 2), _s);
      // 每放一顆，一隻手合攏；晶核不是三顆時按比例。
      const shut = done * 3 >= i + 1 - 1e-6;
      this.props.transform(shut ? h.shut : h.open, _m);
      this.props.hide(shut ? h.open : h.shut);
    });
    if (run.deposited > 0) {
      const k = 0.5 + 0.35 * done;
      this.props.transform(c.held, _m.compose(_p.set(c.at.x, c.at.y + COLLECTOR.seat + 0.18, c.at.z), _q.setFromAxisAngle(AXIS_Y, this.time * 0.6), _s.setScalar(k)));
      _s.setScalar(1);
      this.props.color(c.held, this.aegis);
    } else this.props.hide(c.held);
    if (run.stageKind !== 'primary') return;
    this.fx.add({
      form: 'zone', pos: { x: c.zone[0], y: c.zone[1], z: c.zone[2] }, color: complete ? this.hex.aegis : this.hex.interact, fill: this.hex.aegis,
      size: this.o.config.cores.depositRadius, progress: done, alpha: run.carried > 0 ? 1 : 0.4,
    });
  }

  // ── 檢查點的長明燈 ──

  private buildLamp(id: string, pos: Vec3Tuple, yawDeg: number): void {
    // 檢查點在連接點內側 3 m、背對門；燈靠著門框旁的牆，找不到平整的牆就立在路邊。
    const yaw = yawDeg * RAD;
    const back = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const { physics } = this.o;
    const at = new THREE.Vector3(pos[0] + right.x * 2.4, pos[1], pos[2] + right.z * 2.4);
    let found = false;
    for (let d = 2; d <= 7 && !found; d += 0.5) for (const s of [1, -1]) {
      const from = { x: pos[0] + right.x * s * d, y: pos[1] + 0.8, z: pos[2] + right.z * s * d };
      const a = physics.raycast(from, back, 4);
      const wall = a?.distance ?? 0;
      if (wall < 1.6) continue;
      const b = physics.raycast({ x: from.x + right.x * s * 0.45, y: from.y, z: from.z + right.z * s * 0.45 }, back, 4);
      if (!b || Math.abs(b.distance - wall) > 0.1) continue;
      const [x, z] = [from.x + back.x * (wall - 0.42), from.z + back.z * (wall - 0.42)];
      const ground = physics.raycast({ x, y: pos[1] + 0.8, z }, { x: 0, y: -1, z: 0 }, 1.2);
      if (!ground || Math.abs(ground.distance - 0.8) > 0.12) continue;
      at.set(x, pos[1], z);
      found = true;
      break;
    }
    this.lamps.push({ id, flame: this.props.add('flame'), at, lit: 0, on: false });
  }

  /** 燈座與餘燼不會動：全圖併成一個實例。 */
  private placeLamps(): void {
    this.props.scatter('lamp', this.lamps.map((l) => new THREE.Matrix4().makeTranslation(l.at.x, l.at.y, l.at.z)));
    this.embers = this.props.scatter('flame', this.lamps.map((l) => new THREE.Matrix4().compose(new THREE.Vector3(l.at.x, l.at.y + LAMP_FLAME - 0.06, l.at.z), new THREE.Quaternion().setFromAxisAngle(AXIS_Y, l.at.x), new THREE.Vector3(0.7, 0.22, 0.7)))).id;
  }

  private updateLamps(dt: number): void {
    if (this.embers >= 0) this.props.color(this.embers, _c.copy(this.interact).multiplyScalar(0.4));
    const cp = this.o.flow.run?.checkpoint?.id;
    // 低畫質的火苗不搖（不動就不用重傳）。
    const time = this.detail ? this.time : 0;
    for (const l of this.lamps) {
      if (l.id === cp) l.on = true;
      if (dt > 0) l.lit = ease(l.lit, l.on ? 1 : 0, 4, dt);
      else l.lit = l.on ? 1 : 0;
      // 沒點燃時只有碗底一點餘燼（和燈座一起併成一批，見 placeLamps）；點燃後火苗輕輕搖。
      if (l.lit < 1e-3) {
        this.props.hide(l.flame);
        continue;
      }
      const h = 0.22 + l.lit * (0.95 + 0.1 * Math.sin(time * 7 + l.at.x) + 0.06 * Math.sin(time * 13.1 + l.at.z));
      this.props.transform(l.flame, _m.compose(_p.set(l.at.x, l.at.y + LAMP_FLAME - 0.06, l.at.z), _q.setFromAxisAngle(AXIS_Y, time * 0.8 + l.at.x), _s.set(0.7 + 0.3 * l.lit, h, 0.7 + 0.3 * l.lit)));
      _s.setScalar(1);
      _c.copy(this.interact).multiplyScalar(0.4);
      this.props.color(l.flame, _c.lerp(this.aegis, l.lit));
    }
  }

  // ── 撤離點、刺殺目標、導引線 ──

  private updateExtract(): void {
    const run = this.o.flow.run;
    if (!run || run.stageKind !== 'extract' || run.result) return;
    const [x, y, z] = run.plan.extract;
    const r = this.o.config.extractRadius;
    const v = this.visual;
    const { interact, aegis } = this.hex;
    const hold = Math.max(1e-3, this.o.config.extractHold);
    this.fx.add({ form: 'star', pos: { x, y, z }, color: interact, fill: aegis, size: r, progress: run.extractProgress / hold });
    this.fx.add({ form: 'beam', pos: { x, y, z }, color: interact, size: 0.9, height: v.beamHeight, alpha: 0.95 });
    // 光柱頂端折向碎晶航跡。
    const [h, p] = [this.heading * RAD, v.linkPitch * RAD];
    const l = v.linkLength;
    const dir = { x: Math.sin(h) * Math.cos(p) * l, y: Math.sin(p) * l, z: -Math.cos(h) * Math.cos(p) * l };
    this.fx.add({ form: 'link', pos: { x, y: y + v.beamHeight, z }, color: interact, size: 1.4, height: l, dir, alpha: 0.8 });
  }

  private updateTarget(): void {
    const run = this.o.flow.run;
    if (!run || run.stageKind !== 'primary' || run.targetKilled || !this.o.targetTop?.(_top)) return;
    this.fx.add({ form: 'glyph', pos: _top, color: this.hex.interact, size: 0.34, extra: WARDEN_IDS.indexOf(this.warden) * 6 });
  }

  /** 往目標的地面線：從玩家腳下沿著路徑亮過去（超過 guideLength 的部分不畫）。 */
  showGuide(points: readonly Readonly<Vec3Like>[], n: number): void {
    const g = this.guide;
    g.n = Math.min(n, 24);
    for (let i = 0; i < g.n; i++) (g.points[i] ??= new THREE.Vector3()).set(points[i]!.x, points[i]!.y, points[i]!.z);
    g.start = this.time;
  }

  get guiding(): boolean {
    return this.guide.n > 1 && this.time - this.guide.start < this.visual.guideTime;
  }

  private readonly guideQuad: ObjectiveQuad = { form: 'guide', pos: { x: 0, y: 0, z: 0 }, color: 0, size: 0.34, dir: { x: 0, y: 0, z: 0 } };

  private updateGuide(): void {
    if (!this.guiding) return;
    const g = this.guide;
    const max = this.visual.guideLength;
    const q = this.guideQuad;
    q.color = this.hex.interact;
    q.progress = max;
    q.extra = g.start;
    let along = 0;
    for (let i = 1; i < g.n && along < max; i++) {
      const a = g.points[i - 1]!;
      const b = g.points[i]!;
      const len = a.distanceTo(b);
      if (len < 1e-3) continue;
      const k = Math.min(1, (max - along) / len);
      q.pos = a;
      const d = q.dir as Vec3Like;
      d.x = (b.x - a.x) * k;
      d.y = (b.y - a.y) * k;
      d.z = (b.z - a.z) * k;
      q.along = along;
      this.fx.add(q);
      along += len * k;
    }
  }

  // ── 每畫面 ──

  private syncPalette(): void {
    if (this.palette === ROLE_PALETTE.version) return;
    this.palette = ROLE_PALETTE.version;
    this.hex = { interact: roleHex('interact'), aegis: roleHex('aegis') };
    objectiveGlow(this.hex.interact, this.interact);
    objectiveGlow(this.hex.aegis, this.aegis);
  }

  /** 沒有任何任務物件在畫面裡時，八個畫面更新一次就夠。 */
  private asleep = 0;
  private owed = 0;

  update(dt: number): void {
    this.time += dt;
    if (!this.o.flow.run) return;
    if (dt > 0 && !this.props.active && !this.fx.visible && !this.guiding && ++this.asleep < 8) {
      this.owed += dt;
      return;
    }
    this.asleep = 0;
    dt += this.owed;
    this.owed = 0;
    this.syncPalette();
    this.fx.begin(this.time);
    this.updateGate(dt);
    this.updateUplink(dt);
    this.updateCores();
    this.updateCollector();
    this.updateLamps(dt);
    this.updateExtract();
    this.updateTarget();
    this.updateGuide();
    this.fx.end();
  }

  dispose(): void {
    this.clear();
    this.props.dispose();
    this.fx.dispose();
    this.o.scene.remove(this.root);
  }
}
