// 槍模展示（M2-01 開發工具，#gallery）：不啟動遊戲，只用 WeaponModelFactory 把槍模排成對照頁，給截圖與目視檢查。
// 網址：#gallery（預設 silhouettes）或 #gallery&page=matrix。
// - silhouettes：9 種原型的純色側面剪影（3 × 3，白底黑影），驗收「只看剪影就能分辨」。
// - matrix：原型 × 廠商（9 列 × 5 欄，稀有色 rare），同原型不同廠商仍是同一種輪廓、同廠商看得出同一家。
// - manufacturers：5 家廠商的突擊步槍與機槍（3/4 斜側視角、較大），看部件組、材質與發光條位置。
// - hero：9 種原型的斜側近看（M6-02；看倒角、材質與瞄具）。
// - ads／hip：9 種原型的第一人稱開鏡與腰射視角（M6-02；看視線有沒有被擋、分劃是否在正中央）。
// - rarity：6 種稀有度（發光色與細節量）＋ 光束槍的熱量 0／0.5／1。
// 燈光用白天色調檔（DAYLIGHT_LOOK）的半球光與太陽、RoomEnvironment 反射、Neutral 色調映射；沒有 Bloom（後處理只在遊戲中）。
// scripts/gun-gallery.mjs 以 headless Chrome／Edge 開 dist/#gallery，呼叫 window.__shardwakeGallery.capture(page) 存 PNG。
// 也回報 renderer.info.programs：所有頁面建好後再切換稀有度色，程式數不應增加（換色只改 uniform）。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { generate, toWeaponDef } from '@/loot/WeaponGenerator';
import { MANUFACTURERS, MANUFACTURER_IDS, type ManufacturerId } from '@/loot/tables/manufacturers';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import { ARCHETYPE_IDS, WEAPON_TYPES, type ArchetypeId } from '@/loot/tables/weaponTypes';
import { DAYLIGHT_LOOK } from '@/world/LookProfile';
import { ALL_ARCHETYPES } from '@/weapons/archetypes';
import { VIEWMODEL_CONFIG } from '@/weapons/ViewmodelConfig';
import { adsPosition } from '@/weapons/viewmodelMath';
import type { WeaponModelDef } from '@/weapons/WeaponDef';
import { MaterialLibrary } from '@/world/Materials';
import { WeaponModelFactory, type WeaponModel } from '@/weapons/WeaponModelFactory';

export type GalleryPage = 'silhouettes' | 'matrix' | 'manufacturers' | 'rarity' | 'hero' | 'ads' | 'hip';
export const GALLERY_PAGES: readonly GalleryPage[] = ['silhouettes', 'matrix', 'manufacturers', 'rarity', 'hero', 'ads', 'hip'];

interface Cell {
  model: WeaponModel;
  /** 格子中心（世界座標，x 右 y 上；槍沿 -Z 指向畫面右方）。 */
  cx: number;
  cy: number;
  label: string;
  color?: string;
}

interface PageSpec {
  width: number;
  height: number;
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  silhouette: boolean;
  /** 每把槍繞自身中心旋轉（弧度；y = 偏航、x = 俯仰）：3/4 斜側視角。 */
  turn?: [number, number];
  /** 左側留白（m，列標題用）。 */
  margin?: number;
  title: string;
  /** 第一人稱視角頁：每格一個透視相機。 */
  firstPerson?: 'ads' | 'hip';
}

const SPECS: Record<GalleryPage, PageSpec> = {
  silhouettes: { width: 1500, height: 680, cols: 3, rows: 3, cellW: 1.55, cellH: 0.66, silhouette: true, title: '9 種原型：純色剪影' },
  matrix: { width: 1600, height: 1000, cols: 5, rows: 9, cellW: 1.45, cellH: 0.44, silhouette: false, margin: 0.55, title: '原型 × 廠商（稀有）' },
  manufacturers: { width: 1600, height: 620, cols: 5, rows: 2, cellW: 1.2, cellH: 0.7, silhouette: false, turn: [-0.5, -0.3], title: '5 家廠商：突擊步槍與機槍（斜側視角，史詩）' },
  rarity: { width: 1600, height: 400, cols: 6, rows: 2, cellW: 1.05, cellH: 0.5, silhouette: false, title: '稀有度：發光色與細節（下排：光束槍熱量 0／0.5／1）' },
  hero: { width: 1920, height: 1080, cols: 3, rows: 3, cellW: 1.18, cellH: 0.56, silhouette: false, turn: [-0.62, -0.34], title: '9 種原型：斜側近看' },
  ads: { width: 1920, height: 1080, cols: 3, rows: 3, cellW: 1, cellH: 1, silhouette: false, title: '開鏡視角', firstPerson: 'ads' },
  hip: { width: 1920, height: 1080, cols: 3, rows: 3, cellW: 1, cellH: 1, silhouette: false, title: '腰射視角', firstPerson: 'hip' },
};

/** 槍模的外框（槍模本地座標）。 */
function boundsOf(m: WeaponModel): THREE.Box3 {
  m.root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(m.root);
}

/** 腰射位置（Viewmodel.hipFor 的對照）。 */
const HIP: Record<string, readonly [number, number, number]> = {
  rifle: VIEWMODEL_CONFIG.hipRifle,
  shotgun: VIEWMODEL_CONFIG.hipShotgun,
  pistol: VIEWMODEL_CONFIG.hipPistol,
  sniper: VIEWMODEL_CONFIG.hipSniper,
  launcher: VIEWMODEL_CONFIG.hipLauncher,
  smg: VIEWMODEL_CONFIG.hipSmg,
  burst: VIEWMODEL_CONFIG.hipBurst,
  beam: VIEWMODEL_CONFIG.hipBeam,
  lmg: VIEWMODEL_CONFIG.hipLmg,
};

export class Gallery {
  readonly renderer: THREE.WebGLRenderer;
  readonly factory = new WeaponModelFactory();
  private readonly scene = new THREE.Scene();
  private readonly holder = new THREE.Group();
  private readonly black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  private cells: Cell[] = [];
  private pivots: THREE.Group[] = [];
  private page: GalleryPage = 'silhouettes';
  private readonly library: MaterialLibrary;
  /** 第一人稱頁用的廠商（預設 = 範本配色）。 */
  maker: ManufacturerId | null = null;
  /** 每頁建好並畫過後的著色器程式數。 */
  readonly programs: Record<string, number> = {};

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = DAYLIGHT_LOOK.post.exposure;
    const L = DAYLIGHT_LOOK.lighting;
    const hemi = new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemiIntensity);
    const sun = new THREE.DirectionalLight(L.sunColor, L.sunIntensity);
    sun.position.set(3, 4, 2);
    this.scene.add(hemi, sun, this.holder);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = DAYLIGHT_LOOK.environment.intensity;
    pmrem.dispose();
    this.library = new MaterialLibrary({ maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy() });
    this.factory.setSurfaceProvider(this.library);
  }

  private clear(): void {
    for (const c of this.cells) c.model.dispose();
    for (const p of this.pivots) p.removeFromParent();
    this.cells = [];
    this.pivots = [];
  }

  private add(def: Readonly<WeaponModelDef>, col: number, row: number, spec: PageSpec, label: string, color?: string): WeaponModel {
    if (spec.firstPerson) return this.addFirstPerson(def, col, row, spec, label);
    const model = this.factory.create(def, { arms: false });
    const b = boundsOf(model);
    const c = b.getCenter(new THREE.Vector3());
    const cx = (col - (spec.cols - 1) / 2) * spec.cellW + (spec.margin ?? 0) / 2;
    const cy = ((spec.rows - 1) / 2 - row) * spec.cellH;
    // 槍模本地 → 格子中心：側視（相機在 +X 看 −X）時，畫面右 = −Z、上 = +Y。槍模繞自己的中心旋轉（斜側視角）。
    const pivot = new THREE.Group();
    pivot.position.set(0, cy, -cx);
    if (spec.turn) pivot.rotation.set(0, spec.turn[0], spec.turn[1], 'YXZ');
    model.root.position.set(-c.x, -c.y, -c.z);
    pivot.add(model.root);
    this.holder.add(pivot);
    this.pivots.push(pivot);
    const cell: Cell = { model, cx, cy, label };
    if (color !== undefined) cell.color = color;
    this.cells.push(cell);
    return model;
  }

  /** 第一人稱：槍模擺在相機空間（開鏡 = 瞄具對到畫面中心；腰射 = hip 位置），畫的時候一次只顯示一把。 */
  private addFirstPerson(def: Readonly<WeaponModelDef>, col: number, row: number, spec: PageSpec, label: string): WeaponModel {
    const model = this.factory.create(def);
    const pivot = new THREE.Group();
    if (spec.firstPerson === 'ads') {
      const relief = def.optic === 'scope' ? VIEWMODEL_CONFIG.eyeReliefScope : def.optic === 'reflex' ? VIEWMODEL_CONFIG.eyeReliefReflex : VIEWMODEL_CONFIG.eyeReliefIron;
      const p = adsPosition(model.sight, relief, def.adsOffset, { x: 0, y: 0, z: 0 });
      pivot.position.set(p.x, p.y, p.z);
    } else pivot.position.set(...(HIP[def.frame] ?? VIEWMODEL_CONFIG.hipRifle));
    pivot.add(model.root);
    this.holder.add(pivot);
    this.pivots.push(pivot);
    this.cells.push({ model, cx: col, cy: row, label });
    return model;
  }

  build(page: GalleryPage): void {
    this.clear();
    this.page = page;
    const spec = SPECS[page];
    this.canvas.width = spec.width;
    this.canvas.height = spec.height;
    this.renderer.setSize(spec.width, spec.height, false);
    this.scene.background = new THREE.Color(spec.silhouette ? 0xffffff : 0xdfe6ee);
    this.scene.overrideMaterial = spec.silhouette ? this.black : null;
    if (page === 'hero' || spec.firstPerson) {
      ALL_ARCHETYPES.forEach((d, i) => {
        const def = this.maker ? toWeaponDef(generate({ level: 10, seed: 20 + i, archetype: d.archetype as ArchetypeId, manufacturer: this.maker, rarity: 'legendary' })) : d;
        this.add(def.model, i % 3, Math.floor(i / 3), spec, WEAPON_TYPES[d.archetype as ArchetypeId].name);
      });
    } else if (page === 'silhouettes') {
      ALL_ARCHETYPES.forEach((d, i) => this.add(d.model, i % 3, Math.floor(i / 3), spec, WEAPON_TYPES[d.archetype as ArchetypeId].name));
    } else if (page === 'matrix') {
      ARCHETYPE_IDS.forEach((a, row) =>
        MANUFACTURER_IDS.forEach((m, col) => {
          const def = toWeaponDef(generate({ level: 10, seed: 100 + row * 5 + col, archetype: a, manufacturer: m, rarity: 'rare' }));
          this.add(def.model, col, row, spec, MANUFACTURERS[m].short, MANUFACTURERS[m].colors.accent);
        }),
      );
    } else if (page === 'manufacturers') {
      (['assaultRifle', 'machineGun'] as const).forEach((a, row) =>
        MANUFACTURER_IDS.forEach((m, col) => {
          const def = toWeaponDef(generate({ level: 10, seed: 7 + col, archetype: a, manufacturer: m, rarity: 'epic' }));
          this.add(def.model, col, row, spec, `${MANUFACTURERS[m].english} ${MANUFACTURERS[m].name}`);
        }),
      );
    } else {
      RARITY_IDS.forEach((r, col) => {
        const def = toWeaponDef(generate({ level: 10, seed: 3, archetype: 'assaultRifle', manufacturer: 'cyros', rarity: r === 'prototype' ? 'legendary' : r }));
        const m = { ...def.model, rarity: r, colors: { ...def.model.colors, glow: RARITIES[r].color } };
        this.add(m, col, 0, spec, RARITIES[r].name, RARITIES[r].color);
      });
      const beam = ALL_ARCHETYPES.find((d) => d.archetype === 'beamGun')!;
      [0, 0.5, 1].forEach((heat, i) => {
        const model = this.add(beam.model, i + 1.5, 1, spec, `熱量 ${heat}`);
        model.setHeat(heat);
      });
    }
    this.render();
    this.programs[page] = this.renderer.info.programs?.length ?? 0;
  }

  private camera(): THREE.Camera {
    const spec = SPECS[this.page];
    const w = spec.cols * spec.cellW + (spec.margin ?? 0);
    const h = spec.rows * spec.cellH;
    const aspect = spec.width / spec.height;
    const halfH = Math.max(h / 2, w / 2 / aspect) * 1.04;
    const cam = new THREE.OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, 0.1, 50);
    cam.position.set(10, 0, 0);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld(true);
    return cam;
  }

  render(): void {
    const spec = SPECS[this.page];
    if (!spec.firstPerson) {
      this.renderer.render(this.scene, this.camera());
      return;
    }
    // 每格一個視口；背景用地平線分成兩色，看得出鏡片與分劃在亮暗背景上的樣子。
    const w = spec.width / spec.cols;
    const h = spec.height / spec.rows;
    const cam = new THREE.PerspectiveCamera(spec.firstPerson === 'ads' ? VIEWMODEL_CONFIG.adsFov : VIEWMODEL_CONFIG.fov, w / h, 0.01, 10);
    this.renderer.setScissorTest(true);
    this.pivots.forEach((p, i) => {
      for (const q of this.pivots) q.visible = q === p;
      const x = (i % spec.cols) * w;
      const y = spec.height - (Math.floor(i / spec.cols) + 1) * h;
      for (const [y0, hh, color] of [[y, h * 0.42, 0x6d675d], [y + h * 0.42, h * 0.58, 0xa9c0d6]] as const) {
        this.renderer.setViewport(x, y, w, h);
        this.renderer.setScissor(x, y0, w, hh);
        this.scene.background = new THREE.Color(color);
        this.renderer.render(this.scene, cam);
      }
    });
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, spec.width, spec.height);
  }

  /** 等程序貼圖生成完。 */
  whenReady(): Promise<void> {
    return this.library.whenReady();
  }

  /** 換稀有度色（只改 uniform）後重畫，回傳程式數。 */
  recolor(): number {
    let i = 0;
    for (const c of this.cells) c.model.setGlowColor(RARITIES[RARITY_IDS[i++ % RARITY_IDS.length]!].color);
    this.render();
    return this.renderer.info.programs?.length ?? 0;
  }

  /** 畫面（含標籤）的 PNG data URL。 */
  capture(): string {
    const spec = SPECS[this.page];
    this.render();
    const out = document.createElement('canvas');
    out.width = spec.width;
    out.height = spec.height;
    const g = out.getContext('2d')!;
    g.drawImage(this.canvas, 0, 0);
    g.font = '600 18px system-ui, "Microsoft JhengHei", sans-serif';
    g.textBaseline = 'top';
    g.fillStyle = spec.silhouette ? '#333' : '#1b2330';
    g.fillText(spec.title, 14, 10);
    const cam = this.camera();
    const v = new THREE.Vector3();
    g.font = '500 14px system-ui, "Microsoft JhengHei", sans-serif';
    for (const c of this.cells) {
      if (spec.firstPerson) {
        g.fillStyle = '#101418';
        g.fillText(c.label, (c.cx * spec.width) / spec.cols + 12, (c.cy * spec.height) / spec.rows + 34);
        continue;
      }
      // 標籤放在格子左上角。
      v.set(0, c.cy + SPECS[this.page].cellH * 0.42, -(c.cx - SPECS[this.page].cellW * 0.45)).project(cam);
      const x = ((v.x + 1) / 2) * spec.width;
      const y = ((1 - v.y) / 2) * spec.height;
      if (c.color) {
        g.fillStyle = c.color;
        g.fillRect(x, y + 3, 10, 10);
      }
      g.fillStyle = spec.silhouette ? '#333' : '#1b2330';
      g.fillText(c.label, x + (c.color ? 14 : 0), y);
    }
    // 原型 × 廠商：欄標題（廠商）與列標題（原型）。
    if (this.page === 'matrix') {
      g.font = '600 15px system-ui, "Microsoft JhengHei", sans-serif';
      ARCHETYPE_IDS.forEach((a, row) => {
        v.set(0, ((spec.rows - 1) / 2 - row) * spec.cellH, (spec.cols * spec.cellW + (spec.margin ?? 0)) / 2).project(cam);
        g.fillStyle = '#1b2330';
        g.fillText(WEAPON_TYPES[a].short, ((v.x + 1) / 2) * spec.width + 14, ((1 - v.y) / 2) * spec.height - 8);
      });
    }
    return out.toDataURL('image/png');
  }

  dispose(): void {
    this.clear();
    this.factory.dispose();
    this.renderer.dispose();
  }
}

/** #gallery 的進入點：建立畫布、暴露 window.__shardwakeGallery，設定 data-sw-gallery="ready"。 */
export function startGallery(container: HTMLElement): Gallery {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;max-width:100%;height:auto;margin:0 auto';
  container.replaceChildren(canvas);
  const gallery = new Gallery(canvas);
  // #gallery&page=matrix
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  const first = (params.get('page') as GalleryPage | null) ?? 'silhouettes';
  gallery.build(GALLERY_PAGES.includes(first) ? first : 'silhouettes');
  const api = {
    pages: GALLERY_PAGES,
    show: (page: GalleryPage) => gallery.build(page),
    whenReady: () => gallery.whenReady(),
    capture: (page?: GalleryPage, maker?: ManufacturerId | null) => {
      if (maker !== undefined) gallery.maker = maker;
      if (page) gallery.build(page);
      return gallery.capture();
    },
    /** 依序建好全部頁面後換色，回傳 { 每頁程式數, 換色後程式數 }。 */
    programCheck: () => {
      for (const p of GALLERY_PAGES) gallery.build(p);
      const before = gallery.renderer.info.programs?.length ?? 0;
      const after = gallery.recolor();
      for (const p of GALLERY_PAGES) gallery.build(p);
      const rebuilt = gallery.renderer.info.programs?.length ?? 0;
      return { pages: { ...gallery.programs }, before, afterRecolor: after, afterRebuild: rebuilt };
    },
  };
  (window as unknown as { __shardwakeGallery: typeof api }).__shardwakeGallery = api;
  document.documentElement.dataset.swGallery = 'ready';
  return gallery;
}
