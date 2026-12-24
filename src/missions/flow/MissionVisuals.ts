// 任務目標的場景物件（M4-05）：Boss 大門的閘門（碰撞 + 警示材質；主要目標完成後升起）、上傳信標（長按啟動、範圍環）、
// 晶核（點按拾取）、收集器、撤離點（光柱 + 地面環）。每個任務 build 一次，離開任務地圖 clear。
// 外觀：發光部分用 MeshBasicMaterial（toneMapped: false）並以 calibratedGlow 定標到 Bloom 閾值以上；透明的環與光柱不寫深度。
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { registerWarmup } from '@/fx/Warmup';
import type { Interactable, InteractionSystem } from '@/interaction';
import { COLLISION_PRESETS } from '@/physics/groups';
import type { Physics, Vec3Like } from '@/physics/Physics';
import type { Vec3Tuple } from '@/world/LevelData';
import type { WorldConnector } from '@/world/rooms/RoomFormat';
import { calibratedGlow } from '@/world/LookProfile';
import type { MissionFlow } from '@/missions/flow/MissionFlow';
import type { MissionFlowConfig } from '@/missions/flow/config';

export const MISSION_COLORS = { cyan: 0x39e6ff, orange: 0xffa02a, magenta: 0xff3df0, green: 0x5dffb0 } as const;
const { cyan: CYAN, orange: ORANGE, magenta: MAGENTA, green: GREEN } = MISSION_COLORS;

/** 閘門升起的時間（s）。 */
const GATE_OPEN_TIME = 1.6;

export interface MissionVisualsOptions {
  scene: THREE.Scene;
  physics: Physics;
  interaction: InteractionSystem;
  /** 閘門的材質（關卡材質庫的 hazard；共用、不釋放）。 */
  gateMaterial: () => THREE.Material;
  flow: MissionFlow;
  config: MissionFlowConfig;
  /** 長按啟動上傳、拾取晶核的提示文字。 */
  prompts: { uplink: () => string; uplinkRunning: () => string; core: () => string };
}

function glowMat(color: number, opacity = 1): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
  m.color.multiplyScalar(opacity < 1 ? 1.2 : calibratedGlow(color, 1));
  return m;
}

export class MissionVisuals {
  readonly root = new THREE.Group();
  private readonly offs: (() => void)[] = [];
  private gate: { mesh: THREE.Mesh; collider: RAPIER.Collider | null; gen: number; baseY: number; height: number; t: number; open: boolean } | null = null;
  private uplink: { group: THREE.Group; ring: THREE.Mesh; ringMat: THREE.MeshBasicMaterial; head: THREE.MeshBasicMaterial } | null = null;
  private readonly cores = new Map<string, THREE.Object3D>();
  private collector: THREE.Object3D | null = null;
  private extract: THREE.Group | null = null;
  private time = 0;
  // 共用幾何與材質（建一次）。
  private readonly bodyMat = new THREE.MeshStandardMaterial({ color: 0x3a4550, roughness: 0.5, metalness: 0.4 });
  private readonly coreMat = glowMat(MAGENTA);
  private readonly cyanMat = glowMat(CYAN);
  private readonly greenMat = glowMat(GREEN);
  private readonly orangeMat = glowMat(ORANGE);
  /** 上傳信標的燈與範圍環（顏色每畫面依狀態改寫；每個任務最多一座）。 */
  private readonly headMat = glowMat(CYAN);
  private readonly uplinkRingMat = glowMat(CYAN, 0.35);
  private readonly greenFade = glowMat(GREEN, 0.28);
  private readonly greenBeam = glowMat(GREEN, 0.1);
  private readonly cyanFade = glowMat(CYAN, 0.35);
  private readonly ringGeo = new THREE.RingGeometry(0.94, 1, 64);
  private readonly coreGeo = new THREE.OctahedronGeometry(0.42, 0);
  private readonly pillarGeo = new THREE.CylinderGeometry(0.35, 0.45, 1.6, 12);
  private readonly beamGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true);

  constructor(private readonly o: MissionVisualsOptions) {
    this.root.name = 'mission:objectives';
    o.scene.add(this.root);
    for (const m of [this.bodyMat, this.coreMat, this.cyanMat, this.greenMat, this.greenFade, this.greenBeam, this.cyanFade, this.orangeMat, this.headMat, this.uplinkRingMat]) registerWarmup(m);
  }

  /** 建立這個任務的物件（先 clear）。 */
  build(door: WorldConnector): void {
    this.clear();
    const run = this.o.flow.run;
    if (!run) return;
    this.buildGate(door, run.gateOpen);
    const plan = run.plan;
    if (plan.uplink) this.buildUplink(plan.uplink.pos);
    for (const c of run.cores) this.buildCore(c.id, c.pos);
    if (plan.collector && run.cores.length > 0) this.collector = this.ring(plan.collector, this.o.config.cores.depositRadius, this.cyanFade, this.cyanMat);
    this.extract = this.buildExtract(plan.extract);
    this.extract.visible = false;
  }

  clear(): void {
    for (const off of this.offs.splice(0)) off();
    if (this.gate?.collider) this.o.physics.removeCollider(this.gate.collider, this.gate.gen);
    this.gate = null;
    this.uplink = null;
    this.cores.clear();
    this.collector = null;
    this.extract = null;
    for (const c of [...this.root.children]) {
      this.root.remove(c);
      c.traverse((o) => {
        if (o instanceof THREE.Mesh && o.userData.ownGeo === true) o.geometry.dispose();
      });
    }
  }

  // ── 閘門 ──

  private buildGate(door: WorldConnector, open: boolean): void {
    const thick = 0.6;
    const along = door.dir === 'N' || door.dir === 'S';
    const sx = along ? door.width + 0.4 : thick;
    const sz = along ? thick : door.width + 0.4;
    const geo = new THREE.BoxGeometry(sx, door.height, sz);
    const mesh = new THREE.Mesh(geo, this.o.gateMaterial());
    mesh.userData.ownGeo = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const baseY = door.pos[1] + door.height / 2;
    mesh.position.set(door.pos[0], baseY, door.pos[2]);
    this.root.add(mesh);
    // 門楣的橘色發光條。
    const glow = new THREE.Mesh(new THREE.BoxGeometry(along ? door.width : 0.1, 0.14, along ? 0.1 : door.width), this.orangeMat);
    glow.userData.ownGeo = true;
    glow.position.set(0, door.height / 2 - 0.3, 0);
    mesh.add(glow);
    this.gate = { mesh, collider: null, gen: this.o.physics.generation, baseY, height: door.height, t: open ? GATE_OPEN_TIME : 0, open };
    if (open) mesh.visible = false;
    else {
      const desc = RAPIER.ColliderDesc.cuboid(sx / 2, door.height / 2, sz / 2).setTranslation(door.pos[0], baseY, door.pos[2]).setCollisionGroups(COLLISION_PRESETS.world);
      this.gate.collider = this.o.physics.createStaticCollider(desc, { surface: 'metal', wallRunnable: false, grappleable: false, owner: 'mission-gate' });
    }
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

  // ── 上傳信標 ──

  private buildUplink(pos: Vec3Tuple): void {
    const group = new THREE.Group();
    group.position.set(pos[0], pos[1], pos[2]);
    const body = new THREE.Mesh(this.pillarGeo, this.bodyMat);
    body.position.y = 0.8;
    body.castShadow = true;
    const { headMat, uplinkRingMat: ringMat } = this;
    const head = new THREE.Mesh(this.coreGeo, headMat);
    head.position.y = 2.1;
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    const r = this.o.config.uplink.radius;
    ring.scale.set(r, r, 1);
    group.add(body, head, ring);
    this.root.add(group);
    this.uplink = { group, ring, ringMat, head: headMat };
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

  // ── 晶核 ──

  private buildCore(id: string, pos: Vec3Tuple): void {
    const g = new THREE.Group();
    g.position.set(pos[0], pos[1], pos[2]);
    const core = new THREE.Mesh(this.coreGeo, this.coreMat);
    core.position.y = 1.1;
    const halo = new THREE.Mesh(this.ringGeo, this.cyanFade);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.05;
    halo.scale.set(0.9, 0.9, 1);
    g.add(core, halo);
    this.root.add(g);
    this.cores.set(id, g);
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
      enabled: () => flow.run?.cores.find((c) => c.id === id)?.state === 'ground' && flow.inProgress,
      prompt: () => ({ press: this.o.prompts.core() }),
      onPress: () => void flow.pickCore(id),
    };
    this.offs.push(this.o.interaction.register(item));
  }

  // ── 收集器、撤離點 ──

  private ring(pos: Vec3Tuple, radius: number, mat: THREE.Material, pillarMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    g.position.set(pos[0], pos[1], pos[2]);
    const ring = new THREE.Mesh(this.ringGeo, mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    ring.scale.set(radius, radius, 1);
    const pip = new THREE.Mesh(this.coreGeo, pillarMat);
    pip.position.y = 2.4;
    pip.scale.setScalar(0.6);
    g.add(ring, pip);
    this.root.add(g);
    return g;
  }

  private buildExtract(pos: Vec3Tuple): THREE.Group {
    const r = this.o.config.extractRadius;
    const g = this.ring(pos, r, this.greenFade, this.greenMat);
    const beam = new THREE.Mesh(this.beamGeo, this.greenBeam);
    beam.scale.set(r * 0.9, 18, r * 0.9);
    beam.position.y = 9;
    g.add(beam);
    return g;
  }

  // ── 每畫面 ──

  update(dt: number): void {
    this.time += dt;
    const run = this.o.flow.run;
    const g = this.gate;
    if (g && run) {
      this.setGate(run.gateOpen);
      if (g.open && g.t < GATE_OPEN_TIME) {
        g.t = Math.min(GATE_OPEN_TIME, g.t + dt);
        const k = g.t / GATE_OPEN_TIME;
        g.mesh.position.y = g.baseY + g.height * k * k;
        if (g.t >= GATE_OPEN_TIME) g.mesh.visible = false;
      }
    }
    if (!run) return;
    const u = this.uplink;
    if (u) {
      const running = run.uplinkState === 'running';
      const done = run.uplinkState === 'done';
      u.ringMat.color.setHex(done ? GREEN : running ? (run.uplinkInside ? CYAN : ORANGE) : CYAN).multiplyScalar(1.2);
      u.ringMat.opacity = done ? 0.18 : running ? 0.45 + 0.15 * Math.sin(this.time * 6) : 0.3;
      u.head.color.setHex(done ? GREEN : running ? ORANGE : CYAN).multiplyScalar(calibratedGlow(done ? GREEN : running ? ORANGE : CYAN, 1));
      u.group.children[1]!.rotation.y += dt * (running ? 3 : 0.8);
    }
    for (const c of run.cores) {
      const obj = this.cores.get(c.id);
      if (!obj) continue;
      obj.visible = c.state === 'ground';
      if (obj.visible) {
        const core = obj.children[0]!;
        core.rotation.y += dt * 1.5;
        core.position.y = 1.1 + Math.sin(this.time * 2 + obj.position.x) * 0.12;
      }
    }
    if (this.collector) this.collector.visible = run.stageKind === 'primary' && run.carried > 0;
    if (this.extract) this.extract.visible = run.stageKind === 'extract' && !run.result;
  }

  dispose(): void {
    this.clear();
    this.o.scene.remove(this.root);
  }
}
