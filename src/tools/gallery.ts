// 槍模展示（M2-01 開發工具，#gallery）：不啟動遊戲，只用 WeaponModelFactory 把槍模排成對照頁，給截圖與目視檢查。
// 網址：#gallery（預設 silhouettes）或 #gallery&page=matrix。
// - silhouettes：9 種原型的純色側面剪影（3 × 3，白底黑影），驗收「只看剪影就能分辨」。
// - matrix：原型 × 廠商（9 列 × 5 欄，稀有色 rare），同原型不同廠商仍是同一種輪廓、同廠商看得出同一家。
// - manufacturers：5 家廠商的突擊步槍與機槍（3/4 斜側視角、較大），看部件組、材質與發光條位置。
// - rarity：6 種稀有度（發光色與細節量）＋ 光束槍的熱量 0／0.5／1。
// 燈光用白天色調檔（DAYLIGHT_LOOK）的半球光與太陽、RoomEnvironment 反射、Neutral 色調映射；沒有 Bloom（後處理只在遊戲中）。
// scripts/gun-gallery.mjs 以 headless Chrome／Edge 開 dist/#gallery，呼叫 window.__shardwakeGallery.capture(page) 存 PNG。
// 也回報 renderer.info.programs：所有頁面建好後再切換稀有度色，程式數不應增加（換色只改 uniform）。
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { generate, toWeaponDef } from '@/loot/WeaponGenerator';
import { MANUFACTURERS, MANUFACTURER_IDS } from '@/loot/tables/manufacturers';
import { RARITIES, RARITY_IDS } from '@/loot/tables/rarity';
import { ARCHETYPE_IDS, WEAPON_TYPES, type ArchetypeId } from '@/loot/tables/weaponTypes';
import { DAYLIGHT_LOOK } from '@/world/LookProfile';
import { ALL_ARCHETYPES } from '@/weapons/archetypes';
import type { WeaponModelDef } from '@/weapons/WeaponDef';
import { WeaponModelFactory, type WeaponModel } from '@/weapons/WeaponModelFactory';

export type GalleryPage = 'silhouettes' | 'matrix' | 'manufacturers' | 'rarity';
export const GALLERY_PAGES: readonly GalleryPage[] = ['silhouettes', 'matrix', 'manufacturers', 'rarity'];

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
}

const SPECS: Record<GalleryPage, PageSpec> = {
  silhouettes: { width: 1500, height: 680, cols: 3, rows: 3, cellW: 1.55, cellH: 0.66, silhouette: true, title: '9 種原型：純色剪影' },
  matrix: { width: 1600, height: 1000, cols: 5, rows: 9, cellW: 1.45, cellH: 0.44, silhouette: false, margin: 0.55, title: '原型 × 廠商（稀有）' },
  manufacturers: { width: 1600, height: 620, cols: 5, rows: 2, cellW: 1.2, cellH: 0.7, silhouette: false, turn: [-0.5, -0.3], title: '5 家廠商：突擊步槍與機槍（斜側視角，史詩）' },
  rarity: { width: 1600, height: 400, cols: 6, rows: 2, cellW: 1.05, cellH: 0.5, silhouette: false, title: '稀有度：發光色與細節（下排：光束槍熱量 0／0.5／1）' },
};

/** 槍模的外框（槍模本地座標）。 */
function boundsOf(m: WeaponModel): THREE.Box3 {
  m.root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(m.root);
}

export class Gallery {
  readonly renderer: THREE.WebGLRenderer;
  readonly factory = new WeaponModelFactory();
  private readonly scene = new THREE.Scene();
  private readonly holder = new THREE.Group();
  private readonly black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  private cells: Cell[] = [];
  private pivots: THREE.Group[] = [];
  private page: GalleryPage = 'silhouettes';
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
  }

  private clear(): void {
    for (const c of this.cells) c.model.dispose();
    for (const p of this.pivots) p.removeFromParent();
    this.cells = [];
    this.pivots = [];
  }

  private add(def: Readonly<WeaponModelDef>, col: number, row: number, spec: PageSpec, label: string, color?: string): WeaponModel {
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

  build(page: GalleryPage): void {
    this.clear();
    this.page = page;
    const spec = SPECS[page];
    this.canvas.width = spec.width;
    this.canvas.height = spec.height;
    this.renderer.setSize(spec.width, spec.height, false);
    this.scene.background = new THREE.Color(spec.silhouette ? 0xffffff : 0xdfe6ee);
    this.scene.overrideMaterial = spec.silhouette ? this.black : null;
    if (page === 'silhouettes') {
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
    this.renderer.render(this.scene, this.camera());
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
    capture: (page?: GalleryPage) => {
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
