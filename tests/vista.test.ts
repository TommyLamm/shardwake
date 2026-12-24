// M7-08 天空與遠景：主角方位、能見度、淨空、數量預算、史詩天候。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BIOME_IDS } from '@/world/rooms/biomes';
import { generateMission, type Mission } from '@/missions/generator';
import { LOOK_PROFILES, type LookProfile } from '@/world/LookProfile';
import { BIOME_LOOKS, EPIC_LOOKS, EPIC_WEATHER, levelLook, missionEpic, missionLook } from '@/world/looks/variants';
import { ruinPiece } from '@/world/ruins/catalog';
import { VISTA_QUALITY, composeVista, skylineProfile } from '@/world/vista/compose';
import { bossHeading, levelVista, mainDecor, roomVista } from '@/world/vista/levels';
import { VISTA_CONFIG, VISTA_MAINS, azimuthGap, inFront, levelDistance, vistaMain, type VistaSpec } from '@/world/vista/spec';
import { buildVistaMeshes } from '@/world/vista/vistaMesh';

type Box = { min: readonly number[]; max: readonly number[] };
const mission = (biome: string, seed: number): Mission => generateMission(seed, { biome });
const specOf = (m: Mission): VistaSpec => m.data.vista!;

/** 視線 o → o + d 有沒有被這個方塊（只轉 yaw）擋住。 */
function blocks(p: { pos: readonly number[]; size?: readonly number[]; rot?: readonly number[] }, o: readonly number[], d: readonly number[]): boolean {
  const a = ((p.rot?.[1] ?? 0) * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const [dx, dz] = [o[0]! - p.pos[0]!, o[2]! - p.pos[2]!];
  const lo = [dx * c - dz * s, o[1]! - p.pos[1]!, dx * s + dz * c];
  const ld = [d[0]! * c - d[2]! * s, d[1]!, d[0]! * s + d[2]! * c];
  let [t0, t1] = [0, 1];
  for (let k = 0; k < 3; k++) {
    const h = p.size![k]! / 2;
    if (Math.abs(ld[k]!) < 1e-9) {
      if (Math.abs(lo[k]!) > h) return false;
      continue;
    }
    const [x, y] = [(-h - lo[k]!) / ld[k]!, (h - lo[k]!) / ld[k]!];
    t0 = Math.max(t0, Math.min(x, y));
    t1 = Math.min(t1, Math.max(x, y));
    if (t0 > t1) return false;
  }
  return true;
}

describe('主角的方位', () => {
  it('200 個種子：主角方向和入口 → Boss 房的方向差 ≤ 25 度；資料裡只有一尊標記 far 的神像', () => {
    for (let s = 1; s <= 200; s++) {
      const m = mission(BIOME_IDS[s % BIOME_IDS.length]!, s);
      const spec = specOf(m);
      expect(azimuthGap(spec.heading, bossHeading(m.layout)), `${s}`).toBeLessThanOrEqual(25 + 1e-9);
      const far = m.data.decor!.filter((d) => d.far);
      expect(far).toHaveLength(1);
      expect(far[0]).toEqual(mainDecor(spec)[0]);
      expect(far[0]!.params!.pose).toBe(VISTA_MAINS[spec.biome]!.pose);
    }
  }, 60000);

  // 看得見 = 站在入口後第一個戰鬥區，至少 8% 的位置（9 × 9 格）看得到主角的胸、臉、頭頂其中之一。
  it.each([...BIOME_IDS])('%s：20 個種子裡至少 18 個，在入口後第一個戰鬥區看得見主角', (biome) => {
    let ok = 0;
    for (let s = 1; s <= 20; s++) {
      const m = mission(biome, s);
      const main = vistaMain(specOf(m))!;
      const b = m.layout.mainPath.map((i) => m.layout.rooms[i]!).find((r) => r.role === 'combat')!.bounds;
      const solid = m.data.primitives.filter((p) => !p.flags?.noCollide && !p.flags?.noRender && p.size);
      let seen = 0;
      for (let i = 1; i < 10; i++)
        for (let j = 1; j < 10; j++) {
          const o = [b.min[0] + ((b.max[0] - b.min[0]) * i) / 10, b.min[1] + 1.7, b.min[2] + ((b.max[2] - b.min[2]) * j) / 10];
          if ([0.7, 0.85, 0.97].some((t) => { const d = [main.pos[0] - o[0]!, main.pos[1] + main.height * t - o[1]!, main.pos[2] - o[2]!]; return !solid.some((p) => blocks(p, o, d)); })) seen++;
        }
      if (seen / 81 >= 0.08) ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(18);
  }, 30000);

  it('沒有任務地圖時：固定預設方位；有巨門的房間對準門；vista: null 不要遠景', () => {
    const room = roomVista({ id: 'city-street', size: [40, 24, 40], biome: 'skyCity' }, []);
    expect(room.heading).toBe(VISTA_CONFIG.defaultHeading);
    expect(roomVista({ id: 'city-plaza', size: [56, 24, 56], biome: 'skyCity' }, []).heading).toBe(0);
    const box = { id: 'a', kind: 'box', pos: [0, 0, 0], size: [60, 1, 80] };
    const data = { id: 'x', primitives: [box], spawnPoints: [{ pos: [0, 0.5, 0], yaw: 0 }] } as unknown as Parameters<typeof levelVista>[0];
    expect(levelVista(data)!.heading).toBe(20);
    expect(levelVista({ ...data!, vista: null })).toBeNull();
  });

  it('太陽和主角的方位差 30–70 度（所有天候，含史詩）', () => {
    const looks: LookProfile[] = [...Object.values(BIOME_LOOKS).flat(), ...Object.values(EPIC_LOOKS).map((e) => e.look), LOOK_PROFILES.daylight!, LOOK_PROFILES.station!];
    for (const p of looks) {
      const gap = azimuthGap(p.lighting.sunAzimuth, 0);
      expect(gap, p.id).toBeGreaterThanOrEqual(30);
      expect(gap, p.id).toBeLessThanOrEqual(70);
    }
  });
});

describe('構圖與淨空', () => {
  it.each([...BIOME_IDS])('%s：固定種子可重現；預算內；不和房間、裝飾相交；主角前方 60 度內不高過膝蓋', (biome) => {
    for (const seed of [1, 4, 7, 12, 18, 23]) {
      const m = mission(biome, seed);
      const plan = composeVista(specOf(m));
      if (seed === 7) expect(composeVista(specOf(mission(biome, seed)))).toEqual(plan);
      const main = plan.main!;
      // 有名有姓的配角至少一件，外殼至少兩片，船 10 艘以內。
      expect(plan.items.filter((i) => i.group === 'support').length, `${seed}`).toBeGreaterThanOrEqual(1);
      expect(plan.items.filter((i) => i.group === 'shell').length, `${seed}`).toBeGreaterThanOrEqual(2);
      expect(plan.items.filter((i) => i.group === 'ship').length).toBeLessThanOrEqual(10);
      for (const i of plan.items) {
        if (i.group !== 'crowd' && i.group !== 'support') continue;
        if (inFront(main, i.pos[0], i.pos[2], i.radius)) expect(i.top, `${seed} ${i.id}`).toBeLessThanOrEqual(main.kneeY + 1e-6);
      }
      for (const i of plan.items) if (i.group === 'ship') expect(levelDistance(plan.spec, main.pos[0], main.pos[2]) - Math.hypot(i.pos[0] - main.pos[0], i.pos[2] - main.pos[2])).toBeGreaterThan(14);

      const built = buildVistaMeshes(plan);
      expect(built.triangles, `${seed}`).toBeLessThanOrEqual(250_000);
      // 另有裂紋與粒子各一批、天空與星點。
      expect(built.batches.length, `${seed}`).toBeLessThanOrEqual(11);

      // 實際網格：每個三角形的包圍盒離房間、裝飾 0.5 m 以上（船會動，上面另外檢查軌道）。
      const gap = 0.5;
      const boxes: Box[] = [...m.layout.rooms.map((r) => r.bounds), m.layout.bossReserve];
      for (const d of m.data.decor!) {
        if (d.far) continue;
        const v = new THREE.Vector3();
        const box = new THREE.Box3();
        const q = new THREE.Matrix4().compose(new THREE.Vector3(...d.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...((d.rot ?? [0, 0, 0]).map((x) => (x * Math.PI) / 180) as [number, number, number]), 'YXZ')), new THREE.Vector3(1, 1, 1));
        const piece = ruinPiece(d, { detail: 0, density: 1 }, biome);
        for (const part of piece.parts) for (let k = 0; k < part.position.length; k += 3) box.expandByPoint(v.fromArray(part.position, k).applyMatrix4(q));
        if (!box.isEmpty()) boxes.push({ min: box.min.toArray(), max: box.max.toArray() });
      }
      const min = [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b.min[k]!)) - gap);
      const max = [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k]!)) + gap);
      const hits: string[] = [];
      for (const b of built.batches) {
        if (b.pivot) continue;
        const p = b.position;
        for (let t = 0; t < b.index.length; t += 3) {
          const [i, j, k] = [b.index[t]! * 3, b.index[t + 1]! * 3, b.index[t + 2]! * 3];
          const lo = [0, 1, 2].map((q) => Math.min(p[i + q]!, p[j + q]!, p[k + q]!));
          const hi = [0, 1, 2].map((q) => Math.max(p[i + q]!, p[j + q]!, p[k + q]!));
          if (lo.some((x, q) => x > max[q]!) || hi.some((x, q) => x < min[q]!)) continue;
          if (boxes.some((r) => [0, 1, 2].every((q) => lo[q]! < r.max[q]! + gap && hi[q]! > r.min[q]! - gap))) hits.push(`${b.name} ${lo.map(Math.round)} .. ${hi.map(Math.round)}`);
        }
      }
      expect(hits, `${seed}`).toEqual([]);
    }
  }, 120000);

  it('極致 ≤ 90 萬三角形、≤ 24 批；低、中比高少', () => {
    for (const biome of BIOME_IDS) {
      const spec = specOf(mission(biome, 7));
      const n = (q: keyof typeof VISTA_QUALITY) => buildVistaMeshes(composeVista(spec, VISTA_QUALITY[q]));
      const [low, medium, high, ultra] = [n('low'), n('medium'), n('high'), n('ultra')];
      expect(ultra.triangles).toBeLessThanOrEqual(900_000);
      expect(ultra.batches.length).toBeLessThanOrEqual(21);
      expect(low.triangles).toBeLessThan(medium.triangles);
      expect(medium.triangles).toBeLessThan(high.triangles * 0.6);
    }
  }, 60000);

  it('天際線：低 → 高 → 低，主角兩側最高', () => {
    expect(skylineProfile(34)).toBeCloseTo(1, 6);
    expect(skylineProfile(0)).toBeLessThan(0.6);
    for (let a = 40; a < 112; a += 6) expect(skylineProfile(a + 6)).toBeLessThan(skylineProfile(a));
    expect(skylineProfile(112)).toBeLessThan(0.25);
  });
});

describe('史詩天候', () => {
  it('四區各一種；出現率約 10%，由種子決定；沒抽中的種子天候不變', () => {
    expect(Object.keys(EPIC_LOOKS).sort()).toEqual([...BIOME_IDS].sort());
    expect(EPIC_WEATHER.chance).toBe(0.1);
    for (const biome of BIOME_IDS) {
      let n = 0;
      for (let s = 0; s < 3000; s++) if (missionEpic(biome, s)) n++;
      expect(n / 3000, biome).toBeGreaterThan(0.08);
      expect(n / 3000, biome).toBeLessThan(0.12);
      for (let s = 1; s <= 40; s++) {
        const { data } = mission(biome, s);
        const epic = missionEpic(biome, s);
        // data.look 永遠是一般天候；抽中時只有實際套用的色調檔不同。
        expect(data.look).toBe(missionLook(biome, s));
        expect(data.epic).toBe(epic);
        expect(levelLook(data)).toBe(epic ? EPIC_LOOKS[biome]!.look.id : data.look);
      }
    }
    expect(missionEpic('moon', 1)).toBeUndefined();
  }, 60000);

  it('天空的顏色不會和敵方預警紅、弱點橘混淆：飽和度與明度不同時接近', () => {
    const signals = [0xff3a2a, 0xff3b5c, 0xff4a1a, 0xff8a2a].map((c) => new THREE.Color(c));
    const dist = (a: THREE.Color, b: THREE.Color): number => {
      const [p, q] = [a.clone().convertLinearToSRGB(), b.clone().convertLinearToSRGB()];
      return Math.hypot(p.r - q.r, p.g - q.g, p.b - q.b);
    };
    for (const { look } of Object.values(EPIC_LOOKS))
      for (const k of ['zenith', 'horizon', 'ground', 'bandColor', 'cloudColor', 'cloudShade', 'seaColor', 'fogColor'] as const)
        for (const s of signals) expect(dist(new THREE.Color(look.sky[k]), s), `${look.id}.${k}`).toBeGreaterThan(0.33);
  });
});
