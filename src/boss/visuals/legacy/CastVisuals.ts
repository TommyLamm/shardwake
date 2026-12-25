// Boss「鑄核巨像」的外觀（M5-04b）：交替澆道的地面標記與熔流、鍛擊的外圈、爐心爆燃的擴散光球，以及機體外掛的鑄錠。
// 用一般的 MeshBasicMaterial（不新增自訂著色器）；由 BossVisuals 建立並在每畫面呼叫。圓形標記與光束走共用的 TelegraphVisuals。
import { capFog } from '@/world/Atmosphere';
import * as THREE from 'three';
import type { TelegraphVisuals } from '@/ai/Telegraphs';
import type { BossSystem } from '@/boss/BossSystem';
import type { LaneView } from '@/boss/castHazards';
import { FX_LOOK_UNIFORMS } from '@/fx/instanced';
import type { Vec3Like } from '@/physics/Physics';
import { calibratedGlow } from '@/world/LookProfile';

const MAX_LANES = 24;
/** 熔流填色的亮度（calibratedGlow 的目標；一般發光件是 GLOW_TARGET = 1.76）。 */
const LANE_AREA_GLOW = 0.3;

/** 機體外掛的鑄錠（本地座標；避開左右發射器與杯口）。由呼叫端合併成一個網格。 */
export function castIngots(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    if (Math.abs(Math.cos(a)) > 0.9) continue;
    const tall = i % 2 === 0;
    const g = new THREE.BoxGeometry(0.5, tall ? 1.7 : 1.1, 0.85).toNonIndexed();
    g.rotateY(-a);
    g.translate(Math.cos(a) * 2.75, tall ? -0.1 : 0.35, Math.sin(a) * 2.75);
    out.push(g);
  }
  return out;
}

export class CastVisuals {
  readonly root = new THREE.Group();
  private readonly lanes: THREE.Mesh[] = [];
  /** 奇偶各一份填色與邊線材質。 */
  private readonly fill: THREE.MeshBasicMaterial[] = [];
  private readonly edge: THREE.InstancedMesh;
  private readonly edgeMat = capFog(new THREE.MeshBasicMaterial({ name: 'boss:laneEdge' }));
  private readonly ring: THREE.Mesh;
  private readonly ringMat = capFog(new THREE.MeshBasicMaterial({ name: 'boss:hammerRing', transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  private ringKey = '';
  private readonly burst: THREE.Mesh;
  private readonly burstMat = capFog(new THREE.MeshBasicMaterial({ name: 'boss:burst', transparent: true, depthWrite: false, side: THREE.BackSide }));
  private readonly view: LaneView = { mode: 'off', progress: 0 };
  private readonly p: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly m4 = new THREE.Matrix4();

  constructor(private readonly sys: BossSystem) {
    this.root.name = 'boss:cast';
    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < 2; i++) this.fill.push(capFog(new THREE.MeshBasicMaterial({ name: `boss:lane-${i}`, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
    for (let i = 0; i < MAX_LANES; i++) {
      const m = new THREE.Mesh(plane, this.fill[i & 1]!);
      m.name = `boss:lane-${i}`;
      m.renderOrder = 4;
      m.visible = false;
      this.lanes.push(m);
      this.root.add(m);
    }
    this.edge = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.edgeMat, MAX_LANES * 2);
    this.edge.name = 'boss:laneEdges';
    this.edge.frustumCulled = false;
    this.edge.count = 0;
    this.edge.visible = false;
    this.root.add(this.edge);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 1, 64).rotateX(-Math.PI / 2), this.ringMat);
    this.ring.name = 'boss:hammerRing';
    this.ring.renderOrder = 5;
    this.ring.visible = false;
    this.root.add(this.ring);
    this.burst = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), this.burstMat);
    this.burst.name = 'boss:burst';
    this.burst.renderOrder = 6;
    this.burst.visible = false;
    this.root.add(this.burst);
  }

  render(gs: number, warming: boolean): void {
    this.renderLanes(gs, warming);
    this.renderRing(gs, warming);
    this.renderBurst(gs, warming);
  }

  private renderLanes(gs: number, warming: boolean): void {
    const f = this.sys.pour;
    const a = f.attack;
    const on = f.busy && a !== null;
    const n = on ? Math.min(MAX_LANES, f.laneCount) : 0;
    const color = a?.color ?? 0xff3f18;
    // 熔流是大面積：亮度壓在 Bloom 閾值附近，否則整片變白、光暈蓋掉地面標記與武器；邊線維持高亮。
    const glow = calibratedGlow(color, 1.8) * gs;
    const area = calibratedGlow(color, 0, LANE_AREA_GLOW) * gs;
    let hotEdge = false;
    const visible = [false, false];
    for (let k = 0; k < 2; k++) {
      f.view(k, this.view);
      visible[k] = this.view.mode !== 'off' || warming;
      const m = this.fill[k]!;
      if (this.view.mode === 'hot') {
        hotEdge = true;
        m.color.setHex(color).multiplyScalar(area);
        m.opacity = 0.92;
      } else {
        // 預警：半透明的底色，越接近越實，最後 25% 閃爍。
        const q = this.view.progress;
        const blink = q > 0.75 && Math.sin(this.sys.now * 40) > 0 ? 0.18 * FX_LOOK_UNIFORMS.uFlicker.value : 0;
        m.color.setHex(color);
        m.opacity = 0.16 + 0.3 * q + blink;
      }
    }
    const fl = f.floor;
    const w = a?.laneWidth ?? 6;
    let e = 0;
    for (let i = 0; i < MAX_LANES; i++) {
      const m = this.lanes[i]!;
      m.visible = warming ? i < 2 : i < n && visible[i & 1]!;
      if (!m.visible || !on) continue;
      const alongX = f.axis === 'x';
      const lo = (alongX ? fl.min[0] : fl.min[1]) + i * w;
      const hi = Math.min(alongX ? fl.max[0] : fl.max[1], lo + w);
      const len = alongX ? fl.max[1] - fl.min[1] : fl.max[0] - fl.min[0];
      const mid = alongX ? (fl.min[1] + fl.max[1]) / 2 : (fl.min[0] + fl.max[0]) / 2;
      const c = (lo + hi) / 2;
      m.position.set(alongX ? c : mid, fl.y + 0.04, alongX ? mid : c);
      m.scale.set(alongX ? hi - lo : len, 1, alongX ? len : hi - lo);
      for (const edge of [lo + 0.08, hi - 0.08]) {
        this.m4.makeScale(alongX ? 0.14 : len, 0.06, alongX ? len : 0.14);
        this.m4.setPosition(alongX ? edge : mid, fl.y + 0.06, alongX ? mid : edge);
        this.edge.setMatrixAt(e++, this.m4);
      }
    }
    this.edge.count = warming ? 1 : e;
    this.edge.visible = this.edge.count > 0;
    this.edgeMat.color.setHex(color).multiplyScalar(glow * (hotEdge ? 1.2 : 1));
    if (e > 0) this.edge.instanceMatrix.needsUpdate = true;
  }

  private renderRing(gs: number, warming: boolean): void {
    const h = this.sys.hammer;
    const a = h.attack;
    const q = h.progress('ring');
    this.ring.visible = warming || (a !== null && q >= 0);
    if (!a || q < 0) return;
    const key = `${a.radius}:${a.ringRadius}`;
    if (key !== this.ringKey) {
      this.ringKey = key;
      this.ring.geometry.dispose();
      this.ring.geometry = new THREE.RingGeometry(a.radius, a.ringRadius, 72).rotateX(-Math.PI / 2);
    }
    this.ring.position.set(h.pos.x, h.pos.y + 0.05, h.pos.z);
    // 中心還沒砸下之前外圈很淡（還不是現在要躲的），之後變亮並閃爍。
    const second = h.progress('core') < 0;
    const blink = second && q > 0.8 && Math.sin(this.sys.now * 40) > 0 ? 0.2 * FX_LOOK_UNIFORMS.uFlicker.value : 0;
    this.ringMat.color.setHex(a.color).multiplyScalar(second ? 1 + gs * 0.8 : 1);
    this.ringMat.opacity = (second ? 0.38 : 0.1) + blink;
  }

  private renderBurst(gs: number, warming: boolean): void {
    const b = this.sys.burst;
    const a = b.attack;
    this.burst.visible = warming || (a !== null && b.stage === 'active');
    if (!a || b.stage !== 'active') return;
    const k = Math.min(1, b.time / Math.max(0.05, a.active));
    this.burst.position.set(b.origin.x, b.origin.y, b.origin.z);
    this.burst.scale.setScalar(3 + 42 * k);
    this.burstMat.color.setHex(a.color).multiplyScalar(calibratedGlow(a.color, 1.6) * gs);
    // 光球會掃過整個畫面：減少閃光時調淡（傷害與躲避的提示不靠它）。
    this.burstMat.opacity = 0.55 * (1 - k) * (0.4 + 0.6 * FX_LOOK_UNIFORMS.uFlicker.value);
  }

  /** 圓形標記、落下的錘光與鎖定線（掛在 BossVisuals.telegraph）。 */
  telegraph(tg: Pick<TelegraphVisuals, 'ground' | 'laser' | 'charge'>, time: number, body: Readonly<Vec3Like>): void {
    const s = this.sys;
    const h = s.hammer;
    const ha = h.attack;
    if (ha && h.busy) {
      if (h.stage === 'warn') tg.charge(body, h.warnProgress, ha.color, time, 3.4);
      const core = h.progress('core');
      if (core >= 0) {
        tg.ground(h.pos, ha.radius, core, ha.color, time);
        // 最後 0.3 s 錘光從 18 m 高處落下。
        const left = (1 - core) * ha.fallTime;
        this.p.x = h.pos.x;
        this.p.z = h.pos.z;
        this.p.y = h.pos.y + Math.min(1, left / 0.3) * 18;
        const top = { x: h.pos.x, y: this.p.y + 5, z: h.pos.z };
        tg.laser(top, this.p, 1, true, ha.color, time, 16);
      } else if (h.progress('ring') >= 0) tg.ground(h.pos, ha.ringRadius, h.progress('ring'), ha.color, time);
    }
    const pa = s.pour.attack;
    if (pa && s.pour.stage === 'warn') tg.charge(body, Math.min(1, s.pour.time / Math.max(0.05, pa.warn)), pa.color, time, 3);
    const b = s.burst;
    const ba = b.attack;
    if (ba && b.stage === 'warn') {
      tg.charge(body, b.warnProgress, ba.color, time, 5 + 3 * b.warnProgress);
      // 沒有掩體時，爐心 → 玩家的鎖定線；躲好就消失（知道自己站對了）。
      if (b.exposed) tg.laser(body, s.aim, b.warnProgress, b.warnProgress > 0.7, ba.color, time, 1.6);
    }
  }

  dispose(): void {
    for (const m of [...this.fill, this.edgeMat, this.ringMat, this.burstMat]) m.dispose();
    this.edge.dispose();
  }
}
