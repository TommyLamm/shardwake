// 生態區執行期（M4-03）：關卡帶 biome 時播放懸浮列車與環境音。
// - 列車：每條路線一列（多節車廂），從 a 開到 b，走完後隔 headway 秒再出現；車廂在路線兩端被截短（從建築裡開出來、開進去），
//   全部車廂一個 InstancedMesh（車身）+ 一個（車窗發光帶），材質向 MaterialLibrary 以關卡 id 取得（卸載時一起釋放）。
// - 環境音：循環的風聲；每條路線一個跟著列車移動的空間循環音；遠處的風鈴與月台廣播（隨機間隔、隨機方向的 3D 音源）。
// 畫面更新（update）用實際畫面時間，列車移動平順；暫停（timeScale 0）時列車停住。
import * as THREE from 'three';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';
import { Rng } from '@/core/Rng';
import type { LevelData } from '@/world/LevelData';
import type { TrainLine } from '@/world/rooms/RoomFormat';
import { biomeOf, type BiomeDef, type TrainConfig } from '@/world/rooms/biomes';
import { trainLinesOf } from '@/world/rooms/RoomLevel';

export interface BiomeAudio {
  play(id: string, opts?: { position?: { x: number; y: number; z: number }; gainDb?: number }): boolean;
  loop(id: string, opts?: { spatial?: boolean }): { set(gain: number, rate?: number): void; setPosition(x: number, y: number, z: number): void; release(): void };
}

export interface BiomeSystemOptions {
  scene: THREE.Object3D;
  bus: EventBus<GameEvents>;
  /** 目前關卡的資料（沒有關卡或不是資料關卡時 null）。 */
  getLevel: () => LevelData | null;
  /** 材質（MaterialLibrary.material(id, owner)）。 */
  material: (id: string, owner: string) => THREE.Material;
  audio?: BiomeAudio | undefined;
  /** 聽者位置（相機）。 */
  getListener?: () => Readonly<THREE.Vector3>;
  /** 模擬時間倍率（暫停或場景切換時為 0，列車停住）。 */
  timeScale?: () => number;
}

/** 列車在路線上的位置（純函式，可測試）：回傳每節車廂在路線上的 [後端, 前端] 距離（已截在 0–L 內；整節在外時為 null）。 */
export function trainCarSpans(line: Pick<TrainLine, 'speed' | 'cars' | 'phase'>, length: number, t: number, cfg: Pick<TrainConfig, 'carLength' | 'carGap' | 'headway'>): ([number, number] | null)[] {
  const out: ([number, number] | null)[] = [];
  for (let i = 0; i < line.cars; i++) {
    const span: [number, number] = [0, 0];
    out.push(trainCarSpan(line, length, t, cfg, i, span) ? span : null);
  }
  return out;
}

/** 第 i 節車廂在路線上的範圍，寫進 `out`（不配置記憶體，給每畫面的更新用）；不在路線上時回傳 false。 */
export function trainCarSpan(line: Pick<TrainLine, 'speed' | 'cars' | 'phase'>, length: number, t: number, cfg: Pick<TrainConfig, 'carLength' | 'carGap' | 'headway'>, i: number, out: [number, number]): boolean {
  const trainLen = line.cars * cfg.carLength + (line.cars - 1) * cfg.carGap;
  const cycle = length + trainLen + Math.max(0, cfg.headway) * line.speed;
  const s = (((t * line.speed + line.phase * cycle) % cycle) + cycle) % cycle; // 車頭走過的距離
  const front = s - i * (cfg.carLength + cfg.carGap);
  const a = Math.max(0, front - cfg.carLength);
  const b = Math.min(length, front);
  if (b - a <= 0.05) return false;
  out[0] = a;
  out[1] = b;
  return true;
}

interface RunLine {
  line: TrainLine;
  length: number;
  dir: THREE.Vector3;
  quat: THREE.Quaternion;
  first: number;
  emitter: ReturnType<BiomeAudio['loop']> | null;
}

/** 車廂幾何（長軸 = +Z），UV 依公尺（5 m 一格，與關卡的世界 UV 一致）。 */
function carGeometry(w: number, h: number, l: number, yOffset: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l);
  g.translate(0, yOffset, 0);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (nx > 0.5) uv.setXY(i, z / 5, y / 5);
    else if (ny > 0.5) uv.setXY(i, x / 5, z / 5);
    else uv.setXY(i, x / 5, y / 5);
  }
  uv.needsUpdate = true;
  return g;
}

export class BiomeSystem implements GameSystem {
  readonly name = 'biome';
  readonly order = SystemOrder.world + 6;
  private biome: BiomeDef | null = null;
  private owner = '';
  private lines: RunLine[] = [];
  private body: THREE.InstancedMesh | null = null;
  private band: THREE.InstancedMesh | null = null;
  private time = 0;
  private wind: ReturnType<BiomeAudio['loop']> | null = null;
  private windId = '';
  private chimeIn = 0;
  private announceIn = 0;
  private readonly rng = new Rng(0xb10e);
  private readonly offs: (() => void)[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly span: [number, number] = [0, 0];
  /** 統計（自動化檢查與調參面板）。 */
  readonly stats = { lines: 0, cars: 0, visibleCars: 0, chimes: 0, announcements: 0 };

  constructor(private readonly o: BiomeSystemOptions) {
    this.offs.push(
      o.bus.on('level:loaded', () => this.attach()),
      o.bus.on('level:unloaded', () => this.detach()),
    );
  }

  get active(): BiomeDef | null {
    return this.biome;
  }

  /** 依目前關卡重建（關卡載入時自動呼叫；調參面板改了列車設定也可以呼叫）。 */
  attach(): void {
    this.detach();
    const data = this.o.getLevel();
    const biome = biomeOf(data?.biome);
    if (!data || !biome) return;
    this.biome = biome;
    this.owner = data.id;
    const cfg = biome.trains;
    const lines = trainLinesOf(data);
    let total = 0;
    const up = new THREE.Vector3(0, 1, 0);
    for (const line of lines) {
      const a = new THREE.Vector3(...line.a);
      const b = new THREE.Vector3(...line.b);
      const dir = b.clone().sub(a);
      const length = dir.length();
      if (length < 1 || line.cars < 1) continue;
      dir.divideScalar(length);
      const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), dir.clone().negate(), up));
      const emitter = this.o.audio ? this.o.audio.loop(biome.sounds.train, { spatial: true }) : null;
      this.lines.push({ line, length, dir, quat, first: total, emitter });
      total += line.cars;
    }
    this.stats.lines = this.lines.length;
    this.stats.cars = total;
    if (total > 0) {
      const body = new THREE.InstancedMesh(carGeometry(cfg.carWidth, cfg.carHeight, cfg.carLength, 0), this.o.material(biome.trainMaterials.body, this.owner), total);
      const band = new THREE.InstancedMesh(carGeometry(cfg.carWidth + 0.06, 0.42, cfg.carLength - 1.2, cfg.carHeight * 0.12), this.o.material(biome.trainMaterials.band, this.owner), total);
      for (const mesh of [body, band]) {
        mesh.name = mesh === body ? 'biome:trains' : 'biome:train-windows';
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        for (let i = 0; i < total; i++) mesh.setMatrixAt(i, this.hidden);
        this.o.scene.add(mesh);
      }
      this.body = body;
      this.band = band;
    }
    // 環境音。
    const amb = biome.ambience;
    if (this.o.audio) {
      // 換生態區：停掉上一區的循環底噪。
      if (this.wind && this.windId !== biome.sounds.wind) {
        this.wind.release();
        this.wind = null;
      }
      this.wind ??= this.o.audio.loop(biome.sounds.wind);
      this.windId = biome.sounds.wind;
      this.wind.set(amb.windGain);
    }
    this.chimeIn = this.rng.range(amb.chimeMin * 0.3, amb.chimeMax * 0.6);
    this.announceIn = this.rng.range(amb.announceMin * 0.25, amb.announceMax * 0.5);
    this.updateTrains(0);
  }

  detach(): void {
    for (const l of this.lines) l.emitter?.release();
    this.lines = [];
    for (const mesh of [this.body, this.band]) {
      if (!mesh) continue;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.body = null;
    this.band = null;
    this.wind?.set(0);
    this.biome = null;
    this.stats.lines = 0;
    this.stats.cars = 0;
    this.stats.visibleCars = 0;
  }

  update(dt: number, _frame?: Readonly<FrameInfo>): void {
    if (!this.biome) return;
    const scale = this.o.timeScale?.() ?? 1;
    const step = Math.min(0.1, Math.max(0, dt)) * scale;
    this.time += step;
    this.updateTrains(step);
    if (step > 0) this.updateAmbience(step);
  }

  private updateTrains(_step: number): void {
    const biome = this.biome;
    if (!biome || !this.body || !this.band) return;
    const cfg = biome.trains;
    let visible = 0;
    for (const run of this.lines) {
      let sum = 0;
      let count = 0;
      const a = run.line.a;
      const span = this.span;
      for (let i = 0; i < run.line.cars; i++) {
        const idx = run.first + i;
        if (!trainCarSpan(run.line, run.length, this.time, cfg, i, span)) {
          this.body.setMatrixAt(idx, this.hidden);
          this.band.setMatrixAt(idx, this.hidden);
          continue;
        }
        const mid = (span[0] + span[1]) / 2;
        this.p.set(a[0] + run.dir.x * mid, a[1] + run.dir.y * mid, a[2] + run.dir.z * mid);
        this.s.set(1, 1, (span[1] - span[0]) / cfg.carLength);
        this.m.compose(this.p, run.quat, this.s);
        this.body.setMatrixAt(idx, this.m);
        this.band.setMatrixAt(idx, this.m);
        sum += mid;
        count++;
        visible++;
      }
      // 列車的聲音跟著車廂中心移動。
      if (run.emitter) {
        if (count > 0) {
          const c = sum / count;
          run.emitter.setPosition(a[0] + run.dir.x * c, a[1] + run.dir.y * c, a[2] + run.dir.z * c);
          run.emitter.set(this.audibleGain(a, run, c));
        } else run.emitter.set(0);
      }
    }
    this.body.instanceMatrix.needsUpdate = true;
    this.band.instanceMatrix.needsUpdate = true;
    this.stats.visibleCars = visible;
  }

  private audibleGain(a: readonly number[], run: RunLine, at: number): number {
    const biome = this.biome;
    const listener = this.o.getListener?.();
    if (!biome || !listener) return 1;
    const dx = a[0]! + run.dir.x * at - listener.x;
    const dy = a[1]! + run.dir.y * at - listener.y;
    const dz = a[2]! + run.dir.z * at - listener.z;
    const d = Math.hypot(dx, dy, dz);
    const range = biome.ambience.trainRange;
    if (d >= range) return 0;
    return Math.pow(10, biome.ambience.trainGainDb / 20) * (1 - d / range);
  }

  private updateAmbience(step: number): void {
    const biome = this.biome;
    const audio = this.o.audio;
    if (!biome || !audio) return;
    const amb = biome.ambience;
    this.chimeIn -= step;
    this.announceIn -= step;
    const listener = this.o.getListener?.();
    const at = (): { x: number; y: number; z: number } => {
      const ang = this.rng.range(0, Math.PI * 2);
      return { x: (listener?.x ?? 0) + Math.cos(ang) * amb.emitterDistance, y: (listener?.y ?? 0) + 8, z: (listener?.z ?? 0) + Math.sin(ang) * amb.emitterDistance };
    };
    if (this.chimeIn <= 0) {
      this.chimeIn = this.rng.range(amb.chimeMin, Math.max(amb.chimeMin, amb.chimeMax));
      if (biome.sounds.chime && audio.play(biome.sounds.chime, { position: at(), gainDb: amb.chimeGainDb })) this.stats.chimes++;
    }
    if (this.announceIn <= 0) {
      this.announceIn = this.rng.range(amb.announceMin, Math.max(amb.announceMin, amb.announceMax));
      if (biome.sounds.announce && audio.play(biome.sounds.announce, { position: at(), gainDb: amb.announceGainDb })) this.stats.announcements++;
    }
  }

  dispose(): void {
    this.detach();
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}
