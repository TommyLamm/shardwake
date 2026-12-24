// 特效展示台（M7-01 開發工具，#vfx；一般遊玩不會載入這個檔案）：在 60 × 60 m 的空場播放遊戲的每一種特效。
//
// 用正式的遊戲系統觸發（節目表在 vfxEffects.ts、場地在 vfxLevel.ts），所以看到的就是遊戲裡的樣子。
// 存檔與雲端進度停用，設定只留在記憶體（main.ts 的 #vfx 分支），離開時清掉網址並重新載入，不留下任何變更。
//
// 按鍵：←／→ 換特效、空白鍵 重播、1–4 停在四個時間點、B 換背景（白石牆、暗鋼牆、天空）、L 換四區的色調檔、
//       G 灰階、C 三種色盲模擬、Esc 離開。網址 #vfx=grenade.frag 直接開某一個特效。
//
// 自動拍照（scripts/lib/look-vfx.mjs，npm run look -- --vfx）：window.__shardwakeVfx.capture(id) 回傳對照表（四個時間點 × 三種背景）
// 與灰階、色盲版本。畫面由固定步長推進、亂數重設，同一份建置每次得到相同的畫面。
import * as THREE from 'three';
import type { EnemyManager } from '@/ai/EnemyManager';
import type { AiConfig } from '@/ai/AiConfig';
import type { BossHandles } from '@/boss/setup';
import type { StatusEffects } from '@/combat/StatusEffects';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events';
import { SystemOrder, type Game } from '@/core/Game';
import type { EncounterHandles } from '@/encounters/setup';
import { fxBindings, type FxBinding } from '@/fx/language/bindings';
import { FRAMES, PRIORITIES, RESPONSES, ROLES } from '@/fx/language/VisualLanguage';
import type { StatusFx } from '@/fx/StatusFx';
import type { WeaponFx } from '@/fx/WeaponFx';
import type { InputFrame } from '@/input/InputFrame';
import type { InteractionSystem } from '@/interaction/InteractionSystem';
import type { LootSpawner } from '@/loot/LootSpawner';
import type { Backpack } from '@/loot/Backpack';
import { MISSION_FLOW_CONFIG } from '@/missions/flow/config';
import type { MissionFlow } from '@/missions/flow/MissionFlow';
import { MissionVisuals } from '@/missions/flow/MissionVisuals';
import type { SupportHandles } from '@/overdrive/setup';
import type { Physics } from '@/physics/Physics';
import { BACKDROPS, stageEffects, type StageEffect } from '@/tools/vfxEffects';
import { STAGE_ARENA, VfxStageLevel, type StageVariant } from '@/tools/vfxLevel';
import { CVD_MATRICES, type CvdKind } from '@/ui/a11y/colorBlind';
import type { WeaponManager } from '@/weapons/WeaponManager';
import type { Level } from '@/world/Level';

export { STAGE_ARENA, VfxStageLevel };

type Vec3 = { x: number; y: number; z: number };

/** main.ts 交給展示台的系統（結構型別，只列用得到的部分）。 */
export interface VfxHost {
  readonly container: HTMLElement;
  readonly game: Game;
  readonly bus: EventBus<GameEvents>;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly physics: Physics;
  readonly postfx: { holdFrames: boolean };
  readonly player: { teleport(feet: Readonly<Vec3>, yaw?: number, pitch?: number): void; readonly position: Readonly<Vec3> };
  readonly input: { readonly view: { yaw: number; pitch: number; set(yaw: number, pitch: number): void }; setFrameSource(source: ((out: InputFrame) => boolean) | null): void };
  readonly actionBit: { readonly fire: number };
  readonly health: { config: { invulnerable: boolean } };
  readonly hud: { setHidden(key: string, hidden: boolean): void };
  readonly viewmodel: { enabled: boolean };
  readonly levels: { load(level: Level, opts?: { waitForVisuals?: boolean }): Promise<unknown> };
  readonly look: { setProfile(id: string): boolean };
  readonly library: { material(id: string, owner: string): THREE.Material; whenReady(): Promise<unknown> };
  readonly sky: object;
  readonly warmup: (reason: string) => Promise<void>;
  readonly weapons: Pick<WeaponManager, 'equip' | 'selectSlot'>;
  readonly ballistics: { clear(): void };
  readonly weaponFx: WeaponFx;
  readonly statusFx: StatusFx;
  readonly statusEffects: StatusEffects;
  readonly support: SupportHandles;
  readonly enemies: EnemyManager;
  readonly ai: { readonly AI_CONFIG: AiConfig };
  readonly boss: BossHandles;
  readonly encounters: EncounterHandles;
  readonly hazards: { readonly vents: { clock: number }; readonly forge: { clock: number }; readonly movers: { clock: number } };
  readonly loot: { readonly spawner: LootSpawner; readonly backpack: Backpack; readonly interaction: InteractionSystem };
}

/** 節目表用的介面：遊戲系統加上展示台自己擺的任務目標。 */
export interface VfxPort extends VfxHost {
  readonly mission: MissionProps;
}

export type MissionPropState = 'beacon' | 'uplink' | 'cores' | 'extract';

/** 任務目標物件：用正式的 MissionVisuals，配一個假的任務狀態（展示台沒有任務流程）。 */
class MissionProps {
  private visuals: MissionVisuals | null = null;
  private readonly flow: { run: unknown } = { run: null };

  constructor(private readonly h: VfxHost) {}

  show(state: MissionPropState): void {
    const { h } = this;
    this.visuals ??= new MissionVisuals({
      scene: h.scene,
      physics: h.physics,
      interaction: h.loot.interaction,
      gateMaterial: () => h.library.material('hazard', 'vfx'),
      flow: this.flow as unknown as MissionFlow,
      config: MISSION_FLOW_CONFIG,
      prompts: { uplink: () => '', uplinkRunning: () => '', core: () => '' },
    });
    const beacon = state === 'beacon' || state === 'uplink';
    const cores = state === 'cores' ? [-2, 0, 2].map((x, i) => ({ id: `c${i}`, pos: [x, 0, 0], state: 'ground' })) : beacon ? [{ id: 'c', pos: [0, 0, 0], state: 'carried' }] : [];
    this.flow.run = {
      gateOpen: false,
      plan: { uplink: beacon ? { pos: [-3.5, 0, 0] } : null, collector: [4.5, 0, 0], extract: [0, 0, 0] },
      cores,
      carried: beacon ? 1 : 0,
      uplinkState: state === 'uplink' ? 'running' : 'idle',
      uplinkInside: false,
      stageKind: state === 'extract' ? 'extract' : 'primary',
      result: null,
    };
    // 閘門立在北牆前（待機的 Boss 大門）。
    this.visuals.build({ pos: [0, 0, -14], dir: 'N', width: 6, height: 5 } as unknown as Parameters<MissionVisuals['build']>[0]);
    this.visuals.update(0);
  }

  step(dt: number): void {
    this.visuals?.update(dt);
  }

  clear(): void {
    this.flow.run = null;
    this.visuals?.clear();
  }
}

// ── 播放 ─────────────────────────────────────────────────

const LOOKS = ['skyCity', 'coolantCore', 'forgeWorks', 'domeGarden', 'daylight'] as const;
const FILTERS = ['off', 'protan', 'deutan', 'tritan'] as const;
/** 開始條件、關鍵時刻等太久就放行（並在結果中標示），避免整輪卡住。 */
const BEGIN_LIMIT = 8;
const MARK_LIMIT = 14;
const STEP = 1 / 60;
/** 展示台的垂直視角（度）：比遊戲窄，特效佔畫面多一點、透視變形少一點。 */
const STAGE_FOV = 50;
/** 第一人稱：離牆幾公尺。 */
const FIRE_DISTANCE = 13;

export class VfxStage {
  readonly effects = stageEffects();
  /** 沒有等到開始條件或關鍵時刻的特效（拍照後檢查）。 */
  readonly missed = new Set<string>();
  private readonly port: VfxPort;
  private readonly bindings = new Map(fxBindings().map((b) => [b.id, b]));
  private variant: StageVariant | null = 'base';
  private look = 'skyCity';
  private current: StageEffect;
  private backdrop = 0;
  /** idle = 停止；pre = 等開始條件；run = 計時中。 */
  private phase: 'idle' | 'pre' | 'run' = 'idle';
  private time = 0;
  private markAt: number | null = null;
  private readonly pos = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private busy: Promise<void> = Promise.resolve();
  private ui: StageUi | null = null;

  constructor(host: VfxHost) {
    this.port = { ...host, mission: new MissionProps(host) };
    this.current = this.effects[0]!;
    host.game.addSystem({ name: 'vfxStage', order: SystemOrder.debug, fixedUpdate: (dt) => this.step(dt) });
    host.game.addSystem({ name: 'vfxCamera', order: SystemOrder.camera + 50, render: () => this.placeCamera() });
  }

  get binding(): FxBinding | null {
    return this.bindings.get(this.current.id) ?? null;
  }

  // ── 流程 ──

  /** 換特效並播放（換場地時載入關卡）。 */
  play(id: string, backdrop = this.backdrop): Promise<void> {
    const e = this.effects.find((x) => x.id === id);
    if (!e) return Promise.reject(new Error(`沒有「${id}」這個特效`));
    this.busy = this.busy.then(async () => {
      if (this.current.id !== id) this.clear();
      this.current = e;
      this.backdrop = backdrop;
      await this.useVariant(e.variant);
      this.restart();
    });
    return this.busy;
  }

  private async useVariant(v: StageVariant): Promise<void> {
    if (this.variant === v) return;
    const p = this.port;
    this.clear();
    this.phase = 'idle';
    await p.levels.load(new VfxStageLevel(v));
    this.look = v.startsWith('boss:') ? v.slice(5) : 'skyCity';
    p.look.setProfile(this.look);
    await p.library.whenReady();
    await p.warmup('特效展示台');
    this.variant = v;
  }

  setLook(id: string): void {
    this.look = id;
    this.port.look.setProfile(id);
  }

  /** 從頭播放目前的特效（亂數與天空的時鐘重設，每次都一樣）。 */
  restart(): void {
    const p = this.port;
    this.clear();
    seedRandom();
    // 天空與材質動畫的時鐘是私有的；展示台要可重現，直接重設。
    for (const clock of [p.sky, p.library]) (clock as unknown as { time: number }).time = 40;
    p.game.loop.timeScale = 1;
    p.game.loop.resetAccumulator();
    p.viewmodel.enabled = this.current.firstPerson === true;
    if (this.current.firstPerson) {
      const b = BACKDROPS[this.backdrop]!;
      const yaw = Math.round(b.yaw / (Math.PI / 4)) * (Math.PI / 4);
      const pitch = b.low ? 0.12 : 0;
      // 三個方向都站在離牆 FIRE_DISTANCE 的地方（牆在北 −Z 與東 +X，18 m）。
      const at = b.id === 'stone' ? { x: 0, y: 0, z: FIRE_DISTANCE - 18 } : b.id === 'steel' ? { x: 18 - FIRE_DISTANCE, y: 0, z: 0 } : { x: 0, y: 0, z: 0 };
      p.player.teleport(at, yaw, pitch);
      p.input.view.set(yaw, pitch);
    }
    this.current.setup(p);
    this.phase = 'pre';
    this.time = 0;
    this.markAt = null;
    this.ui?.refresh();
  }

  /** 清掉場上所有東西，還原設定。 */
  clear(): void {
    const p = this.port;
    this.phase = 'idle';
    p.input.setFrameSource(null);
    p.support.reset();
    if (p.boss.system.active) p.boss.stop();
    p.boss.system.config.passive = false;
    p.encounters.encounters.pending.length = 0;
    p.encounters.terminals.set([]);
    p.enemies.clear();
    p.enemies.visuals?.clearDebris();
    p.statusEffects.clear();
    p.ballistics.clear();
    p.weaponFx.clear();
    p.statusFx.clear();
    p.loot.spawner.clearAll();
    p.mission.clear();
    p.ai.AI_CONFIG.enabled = true;
    p.ai.AI_CONFIG.lootDrops = false;
    p.health.config.invulnerable = true;
  }

  private step(dt: number): void {
    const e = this.current;
    const p = this.port;
    if (this.phase === 'idle') return;
    this.time += dt;
    if (this.phase === 'pre') {
      const late = this.time > BEGIN_LIMIT;
      if (e.begin && !e.begin(p) && !late) return;
      if (late) this.missed.add(e.id);
      this.phase = 'run';
      this.time = 0;
      return;
    }
    p.mission.step(dt);
    e.each?.(p, this.time);
    if (this.markAt !== null) return;
    if (!e.mark || e.mark(p)) this.markAt = this.time;
    else if (this.time > MARK_LIMIT) {
      this.markAt = this.time;
      this.missed.add(e.id);
    }
  }

  private reached(i: number): boolean {
    const shot = this.current.shots[i]!;
    if (this.phase !== 'run') return false;
    return shot.from === 'start' ? this.time >= shot.t : this.markAt !== null && this.time >= this.markAt + shot.t;
  }

  /** 同步推進到第 i 個時間點後凍結（不看真實時間；中間的畫面不送 GPU）。 */
  advanceTo(i: number): void {
    const { game, postfx } = this.port;
    for (let n = 0; n < 60 * (BEGIN_LIMIT + MARK_LIMIT + 10) && !this.reached(i); n++) {
      postfx.holdFrames = true;
      game.tick(STEP);
    }
    postfx.holdFrames = false;
    game.loop.timeScale = 0;
    game.tick(0);
  }

  stopAt(i: number): void {
    this.restart();
    this.advanceTo(i);
    this.ui?.refresh();
  }

  cycleBackdrop(): void {
    this.backdrop = (this.backdrop + 1) % BACKDROPS.length;
    if (this.current.firstPerson) this.restart();
    this.ui?.refresh();
  }

  private placeCamera(): void {
    const e = this.current;
    if (e.firstPerson) return;
    const { camera } = this.port;
    const b = BACKDROPS[this.backdrop]!;
    const c = e.camera;
    this.target.set(c.target[0], c.target[1], c.target[2]);
    const h = b.low ? Math.min(0.4, c.height * 0.1) : c.height;
    const yaw = c.square ? b.square : b.yaw;
    this.pos.set(c.target[0] + Math.sin(yaw) * c.distance, Math.max(0.5, c.target[1] + h), c.target[2] + Math.cos(yaw) * c.distance);
    // 天空：鏡頭放低、略為往上看，特效後面是雲而不是地板。
    if (b.low) this.target.y += c.distance * 0.12;
    if (camera.fov !== STAGE_FOV) {
      camera.fov = STAGE_FOV;
      camera.updateProjectionMatrix();
    }
    camera.position.copy(this.pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.target);
    camera.updateMatrixWorld();
  }

  // ── 自動拍照 ──

  /** 停掉瀏覽器的動畫迴圈，之後的畫面由 capture 推進。 */
  beginCapture(): string[] {
    this.port.renderer.setAnimationLoop(null);
    this.ui?.dispose();
    this.ui = null;
    return this.effects.map((e) => e.id);
  }

  /**
   * 一個特效的對照表：欄 = 四個時間點、列 = 三種背景。回傳三張 JPEG（data URL）：
   * normal、gray（灰階）、cvd（白石牆背景在紅、綠、藍三種色盲模擬下，每種一列）。
   */
  async capture(id: string, o: { look?: string; tile?: number } = {}): Promise<{ id: string; name: string; group: string; normal: string; gray: string; cvd: string; missed: boolean; programs: number }> {
    await this.play(id, 0);
    if (o.look && o.look !== this.look) {
      this.setLook(o.look);
      await this.port.library.whenReady();
      this.restart();
    }
    const e = this.current;
    const src = this.port.renderer.domElement;
    const w = o.tile ?? 400;
    const h = Math.round((w * src.height) / src.width);
    const head = 46;
    const side = 74;
    const sheet = document.createElement('canvas');
    sheet.width = side + w * 4;
    sheet.height = head + h * 3;
    const g = sheet.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    const draw = (col: number, row: number): void => {
      // 同一個工作內：畫完立刻複製（畫布沒有保留緩衝區）。
      this.backdrop = row;
      this.port.game.tick(0);
      g.drawImage(src, side + col * w, head + row * h, w, h);
    };
    if (e.firstPerson)
      for (let row = 0; row < 3; row++) {
        this.backdrop = row;
        this.restart();
        for (let col = 0; col < 4; col++) {
          this.advanceTo(col);
          draw(col, row);
          this.port.game.loop.timeScale = 1;
        }
      }
    else
      for (let col = 0; col < 4; col++) {
        this.advanceTo(col);
        for (let row = 0; row < 3; row++) draw(col, row);
        this.port.game.loop.timeScale = 1;
      }
    this.backdrop = 0;
    const cells = g.getImageData(side, head, w * 4, h * 3);
    const label = (title: string, rows: readonly string[]): string => {
      g.fillStyle = '#15181d';
      g.fillRect(0, 0, sheet.width, head);
      g.fillRect(0, 0, side, sheet.height);
      g.fillStyle = '#f2ead8';
      g.font = '600 15px "Microsoft JhengHei", sans-serif';
      g.fillText(title, 8, 18);
      g.font = '13px "Microsoft JhengHei", sans-serif';
      e.shots.forEach((x, i) => g.fillText(`${i + 1} ${x.label}`, side + i * w + 6, 38));
      rows.forEach((r, i) => g.fillText(r, 8, head + i * h + 20));
      return sheet.toDataURL('image/jpeg', 0.88);
    };
    const b = this.binding;
    const title = `${e.name}　${e.id}　${b ? describe(b) : '稀有度（自成系統）'}　色調檔 ${this.look}`;
    const backs = BACKDROPS.map((x) => x.name);
    const normal = label(title, backs);
    g.putImageData(filterImage(cells, GRAY), side, head);
    const gray = label(`${title}　灰階`, backs);
    const band = new ImageData(new Uint8ClampedArray(cells.data.buffer.slice(0, w * 4 * h * 4)), w * 4, h);
    (['protan', 'deutan', 'tritan'] as const).forEach((k, i) => g.putImageData(filterImage(band, CVD_MATRICES[k]), side, head + i * h));
    const cvd = label(`${title}　色盲模擬`, ['紅色弱', '綠色弱', '藍色弱']);
    return { id: e.id, name: e.name, group: e.group, normal, gray, cvd, missed: this.missed.has(e.id), programs: this.port.renderer.info.programs?.length ?? 0 };
  }

  // ── 介面 ──

  openUi(): void {
    this.ui = new StageUi(this, this.port);
    this.ui.refresh();
  }

  /** 介面顯示的狀態。 */
  state(): { effect: StageEffect; index: number; backdrop: string; look: string } {
    return { effect: this.current, index: this.effects.indexOf(this.current), backdrop: BACKDROPS[this.backdrop]!.name, look: this.look };
  }

  stepEffect(d: number): void {
    const n = this.effects.length;
    void this.play(this.effects[(this.effects.indexOf(this.current) + d + n) % n]!.id);
  }

  cycleLook(): void {
    this.setLook(LOOKS[(LOOKS.indexOf(this.look as (typeof LOOKS)[number]) + 1) % LOOKS.length]!);
    this.ui?.refresh();
  }
}

function describe(b: FxBinding): string {
  const shape = b.response ? `${RESPONSES[b.response].name}${b.then ? `＋${RESPONSES[b.then].name}` : ''}` : '—';
  return `${FRAMES[b.owner].name}・${ROLES[b.role].name}・應對：${shape}・${PRIORITIES[b.priority].id}`;
}

/** 固定的亂數（mulberry32）：特效的火花與散布每次相同。 */
function seedRandom(): void {
  let seed = 0x5eed;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── 灰階與色盲模擬（線性空間的 3 × 3 矩陣）─────────────────

const GRAY = [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722];
const TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const TO_SRGB = Uint8Array.from({ length: 4096 }, (_, i) => {
  const c = i / 4095;
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
});

function filterImage(src: ImageData, m: readonly number[]): ImageData {
  const out = new ImageData(src.width, src.height);
  const a = src.data;
  const b = out.data;
  for (let i = 0; i < a.length; i += 4) {
    const r = TO_LINEAR[a[i]!]!;
    const g = TO_LINEAR[a[i + 1]!]!;
    const l = TO_LINEAR[a[i + 2]!]!;
    for (let k = 0; k < 3; k++) b[i + k] = TO_SRGB[Math.min(4095, Math.max(0, Math.round((m[k * 3]! * r + m[k * 3 + 1]! * g + m[k * 3 + 2]! * l) * 4095)))]!;
    b[i + 3] = 255;
  }
  return out;
}

/** 即時預覽的濾鏡：同一組矩陣做成 SVG 濾鏡套在畫布上。 */
function svgFilter(id: string, m: readonly number[]): string {
  const rows = [0, 1, 2].map((r) => `${m[r * 3]} ${m[r * 3 + 1]} ${m[r * 3 + 2]} 0 0`).join(' ');
  return `<filter id="vfx-${id}" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="${rows} 0 0 0 1 0"/></filter>`;
}

// ── 操作面板 ─────────────────────────────────────────────

class StageUi {
  private readonly root = document.createElement('div');
  private readonly title = document.createElement('strong');
  private readonly info = document.createElement('div');
  private readonly keys = document.createElement('div');
  private gray = false;
  private cvd = 0;

  constructor(private readonly stage: VfxStage, private readonly host: VfxHost) {
    this.root.style.cssText = 'position:fixed;left:16px;top:16px;z-index:60;max-width:520px;padding:10px 14px;background:rgba(18,20,24,.82);color:#f2ead8;font:14px/1.6 "Microsoft JhengHei",sans-serif;pointer-events:auto';
    this.title.style.cssText = 'display:block;font-size:17px';
    this.keys.style.cssText = 'opacity:.75;font-size:12.5px';
    this.keys.textContent = '←／→ 換特效　空白鍵 重播　1–4 停在時間點　B 背景　L 色調檔　G 灰階　C 色盲模擬　Esc 離開';
    const exit = document.createElement('button');
    exit.type = 'button';
    exit.textContent = '離開展示台';
    exit.style.cssText = 'margin-top:6px;padding:4px 12px;font:inherit;cursor:pointer';
    exit.addEventListener('click', leave);
    const defs = document.createElement('div');
    defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    defs.innerHTML = `<svg>${svgFilter('gray', GRAY)}${(['protan', 'deutan', 'tritan'] as const).map((k) => svgFilter(k, CVD_MATRICES[k])).join('')}</svg>`;
    this.root.append(this.title, this.info, this.keys, exit, defs);
    host.container.append(this.root);
    // capture 階段處理，遊戲的按鍵綁定不會同時反應。
    window.addEventListener('keydown', this.onKey, true);
  }

  refresh(): void {
    const { effect, index, backdrop, look } = this.stage.state();
    const b = this.stage.binding;
    this.title.textContent = `${index + 1}／${this.stage.effects.length}　${effect.name}`;
    const filter = this.gray ? '灰階' : this.cvd > 0 ? `色盲模擬 ${FILTERS[this.cvd]}` : '正常';
    this.info.textContent = `${effect.id}　${b ? describe(b) : '稀有度（自成系統）'}　背景：${backdrop}　色調檔：${look}　${filter}　時間點：${effect.shots.map((s, i) => `${i + 1} ${s.label}`).join('、')}`;
    const id = this.gray ? 'gray' : (FILTERS[this.cvd] as 'off' | CvdKind);
    this.host.renderer.domElement.style.filter = id === 'off' ? '' : `url(#vfx-${id})`;
  }

  private readonly onKey = (ev: KeyboardEvent): void => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || /^F\d+$/.test(ev.code)) return;
    const digit = /^(?:Digit|Numpad)([1-4])$/.exec(ev.code);
    if (ev.code === 'ArrowLeft') this.stage.stepEffect(-1);
    else if (ev.code === 'ArrowRight') this.stage.stepEffect(1);
    else if (ev.code === 'Space') this.stage.restart();
    else if (digit) this.stage.stopAt(Number(digit[1]) - 1);
    else if (ev.code === 'KeyB') this.stage.cycleBackdrop();
    else if (ev.code === 'KeyL') this.stage.cycleLook();
    else if (ev.code === 'KeyG') this.gray = !this.gray;
    else if (ev.code === 'KeyC') {
      this.gray = false;
      this.cvd = (this.cvd + 1) % FILTERS.length;
    } else if (ev.code === 'Escape') leave();
    else return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    this.refresh();
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.host.renderer.domElement.style.filter = '';
    this.root.remove();
  }
}

/** 離開：清掉網址並重新載入（回到錨點站與玩家原本的存檔）。 */
function leave(): void {
  history.replaceState(null, '', location.pathname + location.search);
  location.reload();
}

/** 啟動展示台（main.ts 載入完成後呼叫）。 */
export async function startVfxStage(host: VfxHost, first: string | null): Promise<VfxStage> {
  host.hud.setHidden('vfx', true);
  const stage = new VfxStage(host);
  stage.openUi();
  (globalThis as Record<string, unknown>).__shardwakeVfx = stage;
  if (first && !stage.effects.some((e) => e.id === first)) console.warn(`[shardwake] 展示台沒有「${first}」（可用：${stage.effects.map((e) => e.id).join('、')}）`);
  await stage.play(stage.effects.some((e) => e.id === first) ? first! : stage.effects[0]!.id);
  return stage;
}
