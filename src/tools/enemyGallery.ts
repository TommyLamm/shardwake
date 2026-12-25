// 守陵者展示（M7-14 開發工具，#gallery&enemies）：不啟動遊戲，用遊戲裡同一份網格與著色器把敵人排成對照圖。
// scripts/gun-gallery.mjs --enemies 以 headless Chrome／Edge 開 dist/，呼叫 window.__shardwakeEnemies.sheet(...) 存 PNG。
//
// 一張圖 = 一格一隻（SheetCell）：種類、水平角度（0 = 正面朝鏡頭）、俯仰、細節等級、畫法：
//   lit 受光；grey 灰階；shape 純黑剪影（白底）；hit 受光 + 受擊範圍線框（紅 = 身體、黃 = 弱點）。
// metres = 一格的高度代表幾公尺；px 給實際像素。quiz() 用 40 m 外的等效大小畫純黑剪影。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ALL_ENEMY_DEFS } from '@/ai/enemies/roster';
import type { EnemyDef, HitboxDef } from '@/ai/EnemyDef';
import { WARDEN_TRIANGLES, buildWarden, wardenBufferGeometry, type WardenGeometry, type WardenLevel } from '@/ai/warden/WardenMesh';
import { WardenRows, applyWardenShader, updateWardenUniforms, wardenDepthMaterial } from '@/ai/warden/WardenShader';
import { ENEMY_VISUAL_STYLE } from '@/ai/EnemyVisuals';
import { DAYLIGHT_LOOK } from '@/world/LookProfile';
import { MaterialLibrary } from '@/world/Materials';

export type EnemyMode = 'lit' | 'grey' | 'shape' | 'hit';

export interface SheetCell {
  id: string;
  yaw: number;
  pitch?: number;
  level?: WardenLevel;
  mode?: EnemyMode;
  label?: string;
  /** 精英詞綴數（0–3）、蓄力進度、眼縫張開（預設 1）、不畫布。 */
  tier?: number;
  windup?: number;
  eye?: number;
  bare?: boolean;
}

export interface SheetSpec {
  cols: number;
  cellW: number;
  cellH: number;
  /** 一格的高度代表幾公尺。 */
  metres: number;
  background?: number;
  title?: string;
}

/** 純黑剪影的背景（受光表面不會是這個顏色）。 */
const KEY = 0xff00ff;

export class EnemyGallery {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly library: MaterialLibrary;
  private readonly material = new THREE.MeshStandardMaterial({ name: 'enemy:lit', roughness: 1, metalness: 1 });
  private readonly rows = new WardenRows(8);
  private readonly meshes = new Map<string, { mesh: THREE.InstancedMesh; data: WardenGeometry }>();
  private readonly wires = new Map<string, THREE.Group>();
  private readonly sun: THREE.DirectionalLight;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = DAYLIGHT_LOOK.post.exposure;
    this.renderer.shadowMap.enabled = true;
    const L = DAYLIGHT_LOOK.lighting;
    this.sun = new THREE.DirectionalLight(L.sunColor, L.sunIntensity);
    this.sun.position.set(-3, 5, -4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.1, far: 14 });
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemiIntensity), this.sun);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = DAYLIGHT_LOOK.environment.intensity;
    pmrem.dispose();
    this.library = new MaterialLibrary({ maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy() });
    this.library.decorate(this.material, 'enemyHull');
    applyWardenShader(this.material);
    // 遊戲裡物件的 alpha 是 0.5（世界效果的遮罩）；這裡直接輸出到畫布，要不透明。
    const compile = this.material.onBeforeCompile;
    this.material.onBeforeCompile = (shader, r) => {
      compile.call(this.material, shader, r);
      shader.fragmentShader = shader.fragmentShader.replace('gl_FragColor.a = swUv.x > 0.5 ? 0.5 :', 'gl_FragColor.a = swUv.x > 0.5 ? 1.0 :');
    };
    this.rows.alloc();
  }

  private def(id: string): EnemyDef {
    return ALL_ENEMY_DEFS.find((d) => d.id === id) ?? ALL_ENEMY_DEFS[0]!;
  }

  private meshOf(id: string, level: WardenLevel): { mesh: THREE.InstancedMesh; data: WardenGeometry } {
    const key = `${id}:${level}`;
    let m = this.meshes.get(key);
    if (!m) {
      const data = buildWarden(this.def(id).visual, level);
      const geo = wardenBufferGeometry(data);
      geo.setAttribute('aRow', new THREE.InstancedBufferAttribute(new Float32Array([1, 1]), 2));
      const mesh = new THREE.InstancedMesh(geo, this.material, 1);
      mesh.setMatrixAt(0, new THREE.Matrix4());
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = wardenDepthMaterial();
      mesh.visible = false;
      this.scene.add(mesh);
      this.meshes.set(key, (m = { mesh, data }));
    }
    return m;
  }

  private wireOf(id: string): THREE.Group {
    let g = this.wires.get(id);
    if (!g) {
      g = new THREE.Group();
      for (const h of this.def(id).hitboxes) {
        const line = new THREE.LineSegments(new THREE.EdgesGeometry(hitGeometry(h), 12), new THREE.LineBasicMaterial({ color: h.zone === 'crit' ? 0xffd040 : 0xff3040, depthTest: false }));
        line.position.set(...h.offset);
        line.renderOrder = 10;
        g.add(line);
      }
      this.scene.add(g);
      this.wires.set(id, g);
    }
    return g;
  }

  /** 每種敵人各級的三角形數、包圍盒。 */
  numbers(): Record<string, { triangles: number[]; budget: number[]; size: number[]; parts: number }> {
    const out: Record<string, { triangles: number[]; budget: number[]; size: number[]; parts: number }> = {};
    for (const d of ALL_ENEMY_DEFS) {
      const g = ([0, 1, 2, 3] as const).map((l) => buildWarden(d.visual, l));
      out[d.id] = { triangles: g.map((x) => x.triangles), budget: ([0, 1, 2, 3] as const).map((l) => WARDEN_TRIANGLES[l]), size: [0, 1, 2].map((k) => +(g[1]!.max[k]! - g[1]!.min[k]!).toFixed(2)), parts: d.visual.parts.length };
    }
    return out;
  }

  whenReady(): Promise<void> {
    return this.library.whenReady();
  }

  /** 畫一張對照圖，回傳 PNG data URL。 */
  sheet(cells: readonly SheetCell[], spec: SheetSpec): string {
    const { cols, cellW, cellH } = spec;
    const rows = Math.ceil(cells.length / cols);
    const [W, H] = [cols * cellW, rows * cellH];
    this.renderer.setSize(W, H, false);
    this.renderer.setScissorTest(true);
    const halfH = spec.metres / 2;
    const halfW = (halfH * cellW) / cellH;
    const cam = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, 60);
    updateWardenUniforms(0.25, 1, ENEMY_VISUAL_STYLE.glowIntensity, ENEMY_VISUAL_STYLE.weakIntensity);
    cells.forEach((c, i) => {
      const mode = c.mode ?? 'lit';
      const d = this.def(c.id);
      const { mesh, data } = this.meshOf(c.id, c.level ?? 1);
      mesh.geometry.setDrawRange(0, c.bare ? data.solidIndices : Infinity);
      this.rows.neutral(1);
      this.rows.state(1, 1 + (c.windup ?? 0) * ENEMY_VISUAL_STYLE.windupGlow, c.eye ?? 1, c.windup ?? 0, 0);
      this.rows.wear(1, 0, 0, c.tier ?? 0, 0);
      this.rows.upload();
      for (const m of this.meshes.values()) m.mesh.visible = m.mesh === mesh;
      for (const w of this.wires.values()) w.visible = false;
      if (mode === 'hit') this.wireOf(c.id).visible = true;
      const y = d.locomotion === 'flying' ? 0 : Math.max(d.movement.height * 0.5, 0.35);
      const a = (c.yaw * Math.PI) / 180;
      const p = ((c.pitch ?? 6) * Math.PI) / 180;
      // 敵人朝 −Z；0° = 鏡頭在正前方。
      cam.position.set(Math.sin(a) * Math.cos(p) * 20, y + Math.sin(p) * 20, -Math.cos(a) * Math.cos(p) * 20);
      cam.lookAt(0, y, 0);
      this.scene.background = new THREE.Color(mode === 'shape' ? KEY : (spec.background ?? 0xb9bcc0));
      const x = (i % cols) * cellW;
      const yy = H - (Math.floor(i / cols) + 1) * cellH;
      this.renderer.setViewport(x, yy, cellW, cellH);
      this.renderer.setScissor(x, yy, cellW, cellH);
      this.renderer.render(this.scene, cam);
    });
    this.renderer.setScissorTest(false);
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const g = out.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(this.canvas, 0, 0);
    // 灰階與純黑剪影在 2D 畫布上換算。
    cells.forEach((c, i) => {
      if (c.mode !== 'grey' && c.mode !== 'shape') return;
      const [x, y] = [(i % cols) * cellW, Math.floor(i / cols) * cellH];
      const img = g.getImageData(x, y, cellW, cellH);
      const q = img.data;
      for (let k = 0; k < q.length; k += 4) {
        let v: number;
        if (c.mode === 'grey') v = 0.2126 * q[k]! + 0.7152 * q[k + 1]! + 0.0722 * q[k + 2]!;
        else {
          // 離洋紅色越遠越黑（邊緣的半透明像素變成灰）。
          const far = (Math.abs(q[k]! - KEY_OUT[0]) + Math.abs(q[k + 1]! - KEY_OUT[1]) + Math.abs(q[k + 2]! - KEY_OUT[2])) / 200;
          v = 255 * (1 - Math.min(1, far));
        }
        q[k] = q[k + 1] = q[k + 2] = v;
      }
      g.putImageData(img, x, y);
    });
    g.font = '600 15px system-ui, "Microsoft JhengHei", sans-serif';
    g.textBaseline = 'top';
    g.fillStyle = '#10151c';
    cells.forEach((c, i) => {
      if (c.label) g.fillText(c.label, (i % cols) * cellW + 8, Math.floor(i / cols) * cellH + 6);
    });
    if (spec.title) g.fillText(spec.title, 8, H - 22);
    return out.toDataURL('image/png');
  }

  /**
   * 40 m 剪影測驗的一題：以遊戲的視角（垂直 fov 度、高 1080 px）換算 40 m 外的大小，畫在 size × size 的白底中央，再用最近鄰放大 zoom 倍（不增加資訊）。
   * 用遊戲在 40 m 外真正畫的遠級細節；bare = 沒有布（低、中畫質）。
   */
  quiz(id: string, yaw: number, o: { distance?: number; fov?: number; height?: number; size?: number; zoom?: number; pitch?: number; flip?: boolean; level?: WardenLevel; bare?: boolean } = {}): string {
    const size = o.size ?? 96;
    const zoom = o.zoom ?? 4;
    const perPixel = (2 * (o.distance ?? 40) * Math.tan(((o.fov ?? 70.5) * Math.PI) / 360)) / (o.height ?? 1080);
    void this.sheet([{ id, yaw, mode: 'shape', pitch: o.pitch ?? 3, level: o.level ?? 3, bare: o.bare }], { cols: 1, cellW: size, cellH: size, metres: perPixel * size });
    const small = document.createElement('canvas');
    small.width = small.height = size;
    const g = small.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(this.canvas, 0, 0);
    const img = g.getImageData(0, 0, size, size);
    const q = img.data;
    for (let k = 0; k < q.length; k += 4) {
      const far = (Math.abs(q[k]! - KEY_OUT[0]) + Math.abs(q[k + 1]! - KEY_OUT[1]) + Math.abs(q[k + 2]! - KEY_OUT[2])) / 200;
      q[k] = q[k + 1] = q[k + 2] = 255 * (1 - Math.min(1, far));
    }
    g.putImageData(img, 0, 0);
    const out = document.createElement('canvas');
    out.width = out.height = size * zoom;
    const h = out.getContext('2d')!;
    h.imageSmoothingEnabled = false;
    if (o.flip) {
      h.translate(out.width, 0);
      h.scale(-1, 1);
    }
    h.drawImage(small, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  }
}

/** 洋紅色背景輸出到畫布的顏色（背景不受色調映射影響）。 */
const KEY_OUT = [255, 0, 255] as const;

function hitGeometry(h: Readonly<HitboxDef>): THREE.BufferGeometry {
  if (h.shape === 'ball') return new THREE.IcosahedronGeometry(h.size[0], 2);
  if (h.shape === 'capsule') return new THREE.CapsuleGeometry(h.size[0], h.size[1] * 2, 4, 10);
  return new THREE.BoxGeometry(h.size[0] * 2, h.size[1] * 2, h.size[2] * 2);
}

/** #gallery&enemies 的進入點：暴露 window.__shardwakeEnemies，設定 data-sw-gallery="ready"。 */
export function startEnemyGallery(container: HTMLElement): EnemyGallery {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;max-width:100%;height:auto;margin:0 auto';
  container.replaceChildren(canvas);
  const g = new EnemyGallery(canvas);
  const ids = ALL_ENEMY_DEFS.map((d) => d.id);
  g.sheet(ids.map((id) => ({ id, yaw: 35 })), { cols: 5, cellW: 256, cellH: 300, metres: 3.2 });
  const api = {
    ids,
    names: Object.fromEntries(ALL_ENEMY_DEFS.map((d) => [d.id, d.name])),
    numbers: () => g.numbers(),
    whenReady: () => g.whenReady(),
    sheet: (cells: readonly SheetCell[], spec: SheetSpec) => g.sheet(cells, spec),
    quiz: (id: string, yaw: number, o?: Parameters<EnemyGallery['quiz']>[2]) => g.quiz(id, yaw, o),
  };
  (window as unknown as { __shardwakeEnemies: typeof api }).__shardwakeEnemies = api;
  document.documentElement.dataset.swGallery = 'ready';
  return g;
}
