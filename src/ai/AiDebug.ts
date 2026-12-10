// AI 除錯顯示（M3-01，調參面板「AI/除錯顯示」）：導航網格（青色線框）、跳躍連結（橘色弧線）、飛行路點圖（紫）、
// 視野錐（黃：平靜、橘：警戒、紅：交戰）、路徑與目標點（綠：地面走廊轉角、紫：飛行路點）、狀態標籤（DOM）、聽覺事件（白圈）。
// 只在開啟時配置與更新；關閉時不畫也不配置記憶體（線框網格在開啟時建立一次）。
import * as THREE from 'three';
import { AI_DEBUG, type AiDebugFlags } from '@/ai/AiConfig';
import { BRAIN_STATE_NAMES } from '@/ai/brain/Brain';
import type { EnemyManager } from '@/ai/EnemyManager';
import { FlyingLocomotion, GroundLocomotion } from '@/ai/locomotion';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { Vec3Like } from '@/physics/Physics';

export interface AiDebugOptions {
  scene: THREE.Object3D;
  manager: EnemyManager;
  camera: THREE.Camera;
  /** 狀態標籤的容器（覆蓋在畫面上）與畫面大小。 */
  container?: HTMLElement | null;
  getSize?: () => { width: number; height: number };
  flags?: AiDebugFlags;
  bus?: EventBus<GameEvents> | undefined;
}

const MAX_DYNAMIC = 6000;
const COLOR_CALM = new THREE.Color(0xffd040);
const COLOR_ALERT = new THREE.Color(0xff9a2a);
const COLOR_COMBAT = new THREE.Color(0xff3b3b);
const COLOR_PATH = new THREE.Color(0x3dff7a);
const COLOR_FLY = new THREE.Color(0xc070ff);
const COLOR_HEAR = new THREE.Color(0xffffff);

export class AiDebug implements GameSystem {
  readonly name = 'aiDebug';
  readonly order = SystemOrder.debug;
  readonly flags: AiDebugFlags;
  private navLines: THREE.LineSegments | null = null;
  private navGeneration = -1;
  private linkLines: THREE.LineSegments | null = null;
  private flyLines: THREE.LineSegments | null = null;
  private flyGraphRef: unknown = null;
  private readonly dyn: THREE.LineSegments;
  private readonly dynPos = new Float32Array(MAX_DYNAMIC * 3);
  private readonly dynCol = new Float32Array(MAX_DYNAMIC * 3);
  private n = 0;
  private readonly labels: HTMLDivElement[] = [];
  private labelRoot: HTMLDivElement | null = null;
  private readonly hearEvents: { x: number; y: number; z: number; r: number; t: number }[] = [];
  private readonly offs: (() => void)[] = [];
  private readonly v = new THREE.Vector3();

  constructor(private readonly options: AiDebugOptions) {
    this.flags = options.flags ?? AI_DEBUG;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.dynPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.dynCol, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.dyn = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, fog: false, depthTest: false, transparent: true }));
    this.dyn.name = 'ai:debug';
    this.dyn.frustumCulled = false;
    this.dyn.renderOrder = 20;
    this.dyn.visible = false;
    options.scene.add(this.dyn);
    const bus = options.bus;
    if (bus) {
      this.offs.push(
        bus.on('weapon:fire', (e) => this.pushHear(e.origin, options.manager.config.gunshotHearing)),
        bus.on('weapon:explosion', (e) => this.pushHear(e.point, e.radius * options.manager.config.explosionHearingMult)),
      );
    }
  }

  private pushHear(p: Vec3Like, r: number): void {
    if (!this.flags.hearing) return;
    if (this.hearEvents.length > 16) this.hearEvents.shift();
    this.hearEvents.push({ x: p.x, y: p.y, z: p.z, r, t: this.options.manager.time });
  }

  /** 導航網格或路點圖重建後呼叫（下次顯示時重建線框）。 */
  invalidate(): void {
    this.navGeneration = -1;
    this.flyGraphRef = null;
  }

  render(): void {
    const f = this.flags;
    const m = this.options.manager;
    this.syncStatic(f.navMesh || f.links, f.flyGraph);
    const any = f.cones || f.paths || f.hearing;
    this.n = 0;
    if (any) {
      for (const e of m.enemies) {
        if (!e.alive) continue;
        if (f.cones) this.cone(e);
        if (f.paths) this.path(e);
      }
      if (f.hearing) {
        for (let i = this.hearEvents.length - 1; i >= 0; i--) {
          const h = this.hearEvents[i]!;
          const age = m.time - h.t;
          if (age > 1.2) {
            this.hearEvents.splice(i, 1);
            continue;
          }
          this.circle(h, Math.min(h.r, h.r * (age / 0.4)), COLOR_HEAR, 32);
        }
      }
    }
    const geo = this.dyn.geometry;
    geo.setDrawRange(0, this.n);
    (geo.attributes.position as THREE.BufferAttribute).needsUpdate = this.n > 0;
    (geo.attributes.color as THREE.BufferAttribute).needsUpdate = this.n > 0;
    this.dyn.visible = this.n > 0;
    this.renderLabels(f.states);
  }

  private seg(a: Readonly<Vec3Like>, b: Readonly<Vec3Like>, c: THREE.Color): void {
    if (this.n + 2 > MAX_DYNAMIC) return;
    const i = this.n * 3;
    this.dynPos[i] = a.x;
    this.dynPos[i + 1] = a.y;
    this.dynPos[i + 2] = a.z;
    this.dynPos[i + 3] = b.x;
    this.dynPos[i + 4] = b.y;
    this.dynPos[i + 5] = b.z;
    for (let k = 0; k < 2; k++) {
      this.dynCol[i + k * 3] = c.r;
      this.dynCol[i + k * 3 + 1] = c.g;
      this.dynCol[i + k * 3 + 2] = c.b;
    }
    this.n += 2;
  }

  private readonly a: Vec3Like = { x: 0, y: 0, z: 0 };
  private readonly b: Vec3Like = { x: 0, y: 0, z: 0 };

  private circle(c: Readonly<Vec3Like>, r: number, color: THREE.Color, steps: number): void {
    for (let i = 0; i < steps; i++) {
      const a0 = (i / steps) * Math.PI * 2;
      const a1 = ((i + 1) / steps) * Math.PI * 2;
      this.a.x = c.x + Math.cos(a0) * r;
      this.a.y = c.y + 0.1;
      this.a.z = c.z + Math.sin(a0) * r;
      this.b.x = c.x + Math.cos(a1) * r;
      this.b.y = c.y + 0.1;
      this.b.z = c.z + Math.sin(a1) * r;
      this.seg(this.a, this.b, color);
    }
  }

  private cone(e: import('@/ai/Enemy').Enemy): void {
    const p = e.perception;
    const color = p.detected ? COLOR_COMBAT : p.awareness > 0.01 || e.brain.state === 'calm.alert' ? COLOR_ALERT : COLOR_CALM;
    const eye = e.eye(this.a);
    const def = e.def.perception;
    const half = (def.fovDeg / 2) * (Math.PI / 180);
    const r = def.sightRange;
    const steps = 12;
    const ex = eye.x;
    const ey = eye.y;
    const ez = eye.z;
    let px = 0;
    let pz = 0;
    for (let i = 0; i <= steps; i++) {
      const ang = e.yaw - half + (i / steps) * half * 2;
      const x = ex - Math.sin(ang) * r;
      const z = ez - Math.cos(ang) * r;
      if (i === 0 || i === steps) {
        this.b.x = x;
        this.b.y = ey;
        this.b.z = z;
        this.seg({ x: ex, y: ey, z: ez }, this.b, color);
      }
      if (i > 0) this.seg({ x: px, y: ey, z: pz }, { x, y: ey, z }, color);
      px = x;
      pz = z;
    }
    // 近距離感知圈與最後已知位置。
    this.circle({ x: ex, y: e.position.y, z: ez }, def.closeRange, color, 16);
    if (p.hasLastKnown && p.detected && !p.canSee) {
      const k = p.lastKnown;
      this.seg({ x: k.x - 0.4, y: k.y, z: k.z }, { x: k.x + 0.4, y: k.y, z: k.z }, COLOR_COMBAT);
      this.seg({ x: k.x, y: k.y - 0.4, z: k.z }, { x: k.x, y: k.y + 0.4, z: k.z }, COLOR_COMBAT);
    }
  }

  private path(e: import('@/ai/Enemy').Enemy): void {
    const l = e.loco;
    const pos = l.position;
    if (l instanceof GroundLocomotion) {
      const corners = l.debugCorners();
      let prev: Vec3Like = { x: pos.x, y: pos.y + 0.15, z: pos.z };
      for (const c of corners) {
        const q = { x: c.x, y: c.y + 0.15, z: c.z };
        this.seg(prev, q, COLOR_PATH);
        prev = q;
      }
    } else if (l instanceof FlyingLocomotion) {
      let prev: Vec3Like = pos;
      for (let i = l.pathIndex; i < l.pathCount; i++) {
        const q = l.path[i]!;
        this.seg(prev, q, COLOR_FLY);
        prev = q;
      }
    }
    if (l.hasTarget) this.circle(l.target, 0.4, l instanceof FlyingLocomotion ? COLOR_FLY : COLOR_PATH, 8);
  }

  /** 靜態線框：導航網格 + 跳躍連結、飛行路點圖。 */
  private syncStatic(nav: boolean, fly: boolean): void {
    const m = this.options.manager;
    const scene = this.options.scene;
    if (nav && this.navGeneration !== m.nav.generation) {
      this.disposeLines(this.navLines);
      this.disposeLines(this.linkLines);
      this.navLines = null;
      this.linkLines = null;
      const g = m.nav.debugGeometry();
      if (g) {
        const lines: number[] = [];
        const P = g.positions;
        for (let i = 0; i < g.indices.length; i += 3) {
          const t = [g.indices[i]!, g.indices[i + 1]!, g.indices[i + 2]!];
          for (let k = 0; k < 3; k++) {
            const a = t[k]!;
            const b = t[(k + 1) % 3]!;
            lines.push(P[a * 3]!, P[a * 3 + 1]! + 0.06, P[a * 3 + 2]!, P[b * 3]!, P[b * 3 + 1]! + 0.06, P[b * 3 + 2]!);
          }
        }
        this.navLines = makeLines(lines, 0x39e6ff, 'ai:navmesh');
        scene.add(this.navLines);
        const link: number[] = [];
        for (const l of m.nav.links) {
          const steps = 10;
          for (let i = 0; i < steps; i++) {
            const t0 = i / steps;
            const t1 = (i + 1) / steps;
            const arc = (t: number): number => Math.sin(Math.PI * t) * (m.locoConfig.jumpArcHeight + Math.abs(l.end.y - l.start.y) * 0.5);
            link.push(
              l.start.x + (l.end.x - l.start.x) * t0,
              l.start.y + (l.end.y - l.start.y) * t0 + arc(t0) + 0.1,
              l.start.z + (l.end.z - l.start.z) * t0,
              l.start.x + (l.end.x - l.start.x) * t1,
              l.start.y + (l.end.y - l.start.y) * t1 + arc(t1) + 0.1,
              l.start.z + (l.end.z - l.start.z) * t1,
            );
          }
        }
        this.linkLines = makeLines(link, 0xff9a2a, 'ai:links');
        scene.add(this.linkLines);
      }
      this.navGeneration = m.nav.generation;
    }
    if (this.navLines) this.navLines.visible = this.flags.navMesh;
    if (this.linkLines) this.linkLines.visible = this.flags.links || this.flags.navMesh;
    const graph = m.flyGraph?.graph ?? null;
    if (fly && this.flyGraphRef !== graph) {
      this.disposeLines(this.flyLines);
      this.flyLines = null;
      const lines = m.flyGraph?.debugLines();
      if (lines) {
        this.flyLines = makeLines(Array.from(lines), 0xc070ff, 'ai:flygraph');
        scene.add(this.flyLines);
      }
      this.flyGraphRef = graph;
    }
    if (this.flyLines) this.flyLines.visible = fly;
  }

  private disposeLines(l: THREE.LineSegments | null): void {
    if (!l) return;
    l.removeFromParent();
    l.geometry.dispose();
    (l.material as THREE.Material).dispose();
  }

  private renderLabels(on: boolean): void {
    const root = this.ensureLabelRoot(on);
    if (!root) return;
    const m = this.options.manager;
    const size = this.options.getSize?.() ?? { width: window.innerWidth, height: window.innerHeight };
    let used = 0;
    if (on) {
      for (const e of m.enemies) {
        if (!e.alive) continue;
        const p = e.position;
        this.v.set(p.x, p.y + e.def.movement.height + 0.4 + (e.flying ? 0.6 : 0), p.z).project(this.options.camera);
        if (this.v.z > 1 || this.v.z < -1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) continue;
        const el = this.labels[used] ?? this.makeLabel(root);
        used++;
        const st = e.brain.state;
        const atk = e.attacks.phase === 'idle' ? '' : ` · ${e.attacks.current?.name ?? ''} ${e.attacks.phase === 'windup' ? '預警' : e.attacks.phase === 'firing' ? '出手' : '收招'}`;
        const text = `${e.def.name} ${BRAIN_STATE_NAMES[st] ?? st}${atk} ${Math.round(e.perception.awareness * 100)}%${e.loco.stuck ? ' 卡住' : ''}`;
        if (el.textContent !== text) el.textContent = text;
        el.style.transform = `translate(${((this.v.x + 1) / 2) * size.width}px, ${((1 - this.v.y) / 2) * size.height}px) translate(-50%, -100%)`;
        el.style.display = '';
      }
    }
    for (let i = used; i < this.labels.length; i++) this.labels[i]!.style.display = 'none';
  }

  private ensureLabelRoot(on: boolean): HTMLDivElement | null {
    if (this.labelRoot) return this.labelRoot;
    if (!on || typeof document === 'undefined') return null;
    const container = this.options.container ?? document.body;
    const root = document.createElement('div');
    root.className = 'ai-debug-labels';
    root.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:5;';
    container.appendChild(root);
    this.labelRoot = root;
    return root;
  }

  private makeLabel(root: HTMLDivElement): HTMLDivElement {
    const el = document.createElement('div');
    el.style.cssText =
      'position:absolute;left:0;top:0;padding:2px 6px;border-radius:4px;background:rgba(10,14,20,.78);color:#e8f2ff;' +
      'font:12px/1.3 system-ui,sans-serif;white-space:nowrap;will-change:transform;';
    root.appendChild(el);
    this.labels.push(el);
    return el;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.disposeLines(this.navLines);
    this.disposeLines(this.linkLines);
    this.disposeLines(this.flyLines);
    this.dyn.removeFromParent();
    this.dyn.geometry.dispose();
    (this.dyn.material as THREE.Material).dispose();
    this.labelRoot?.remove();
  }
}

function makeLines(arr: number[], color: number, name: string): THREE.LineSegments {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, fog: false, transparent: true, opacity: 0.85 }));
  l.name = name;
  l.frustumCulled = false;
  return l;
}
