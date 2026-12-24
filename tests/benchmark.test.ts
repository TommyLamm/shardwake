// M7-02：遊戲內效能測試——統計、建議、可複製的文字、固定路徑、流程（完成、取消、失敗都還原）與存檔暫停。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BenchmarkRunner, type BenchmarkHost } from '@/benchmark/BenchmarkRunner';
import { BENCHMARK_CONFIG, BENCHMARK_SCENES, samplePath, type BenchmarkScene } from '@/benchmark/config';
import { advise, adviceText, distribution, formatReport, median, type BenchmarkResult, type SceneResult } from '@/benchmark/report';
import { GameStorage, type StorageBackend } from '@/core/Storage';
import { encounterById } from '@/encounters/encounters';
import { createInputFrame, type InputFrame } from '@/input/InputFrame';
import { SAVE_KEY, SaveSystem, type SaveParticipant } from '@/save';
import { isBiomeRoom } from '@/world/rooms/biomeRooms';

const dist = (mean: number, p99 = mean, max = p99) => ({ n: 100, mean, p95: p99, p99, max });
const scene = (name: string, gpu: number | null, cpu = 2, over: Partial<SceneResult> = {}): SceneResult => ({
  id: name,
  name,
  fps: 160,
  interval: dist(6.25, 7, 9),
  cpu: dist(cpu, cpu + 1),
  gpu: gpu === null ? null : dist(gpu, gpu + 1),
  sync: gpu === null ? dist(5, 6) : null,
  hitches: 0,
  calls: 100,
  triangles: 1000,
  ...over,
});
const result = (over: Partial<BenchmarkResult> = {}): BenchmarkResult => ({
  version: '0.1.0',
  quality: 'ultra',
  overrides: [],
  width: 3840,
  height: 2160,
  devicePixelRatio: 1.5,
  resized: false,
  refreshHz: 160,
  gpuName: 'ANGLE (NVIDIA)',
  scenes: [scene('天穹廣場', 4.1), scene('守門者第三階段', 4.3)],
  ...over,
});

describe('統計與建議', () => {
  it('分布與中位數', () => {
    const d = distribution(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(d).toEqual({ n: 100, mean: 50.5, p95: 96, p99: 100, max: 100 });
    expect(distribution(new Float64Array([3, 1, 99]), 2)).toMatchObject({ n: 2, mean: 2, max: 3 });
    expect(distribution([])).toMatchObject({ n: 0, mean: 0 });
    expect(median([9, 1, 5])).toBe(5);
  });

  it('以最重的場景對照更新間隔：低於 75% 可以往上，高於 95% 建議降一級', () => {
    const at = (gpu: number, quality: BenchmarkResult['quality'], cpu = 2) => advise(result({ quality, scenes: [scene('輕', 1), scene('重', gpu, cpu)] }), BENCHMARK_CONFIG);
    expect(at(4, 'high')).toMatchObject({ kind: 'raise', to: 'ultra', scene: '重' });
    expect(at(4, 'ultra')).toMatchObject({ kind: 'top', to: null });
    expect(at(5.3, 'ultra')).toMatchObject({ kind: 'keep' });
    expect(at(6.2, 'ultra')).toMatchObject({ kind: 'lower', to: 'high' });
    expect(at(6.2, 'low')).toMatchObject({ kind: 'floor' });
    expect(at(2, 'high', 8)).toMatchObject({ kind: 'cpu' });
    expect(advise(result({ refreshHz: 0 }), BENCHMARK_CONFIG)).toBeNull();
  });

  it('可複製的文字：標題、設定、每個場景一行、建議；欄位對齊', () => {
    const r = result();
    const text = formatReport(r, adviceText(r, advise(r, BENCHMARK_CONFIG)!));
    const lines = text.split('\n');
    expect(lines[0]).toBe('SHARDWAKE 效能測試 v0.1.0');
    expect(lines[1]).toBe('畫質 極致｜繪製 3840×2160｜螢幕更新率約 160 Hz｜像素比 1.5');
    expect(lines[2]).toBe('GPU ANGLE (NVIDIA)');
    expect(lines[4]).toContain('4.1 / 5.1');
    expect(lines.at(-1)).toBe('建議：GPU 平均占更新間隔的 69%（守門者第三階段），可以維持「極致」。');
    const width = (s: string): number => [...s].reduce((n, c) => n + (c.codePointAt(0)! > 0x2e7f ? 2 : 1), 0);
    const col = (line: string, needle: string): number => width(line.slice(0, line.indexOf(needle)));
    expect(col(lines[4]!, '4.1 / 5.1')).toBe(col(lines[3]!, 'GPU'));
    expect(col(lines[5]!, '4.3 / 5.3')).toBe(col(lines[3]!, 'GPU'));
  });

  it('沒有 GPU 計時器：欄位改成同步量測並加上說明，結果仍完整', () => {
    const r = result({ scenes: [scene('天穹廣場', null)], resized: true, overrides: ['渲染比例 85%'] });
    const text = formatReport(r, null);
    expect(text).toContain('同步 平均/p99');
    expect(text).toContain('5.0 / 6.0');
    expect(text).toContain('同步量測：');
    expect(text).toContain('畫面尺寸改變過');
    expect(text).toContain('畫質 極致、渲染比例 85%');
    expect(adviceText(r, advise(r, BENCHMARK_CONFIG)!)).toContain('同步量測平均');
  });
});

describe('場景與路徑', () => {
  it('五個場景都存在，路徑涵蓋預熱與錄製', () => {
    expect(BENCHMARK_SCENES).toHaveLength(5);
    for (const s of BENCHMARK_SCENES) {
      if (s.target.startsWith('room:')) expect(isBiomeRoom(s.target.slice(5)), s.id).toBe(true);
      if (s.encounter) expect(encounterById(s.encounter.id), s.id).toBeTruthy();
      expect(s.path.at(-1)!.t).toBeGreaterThanOrEqual(BENCHMARK_CONFIG.warm + BENCHMARK_CONFIG.record);
    }
  });

  it('yaw 0 朝 −z、往左為正；中間線性內插、兩端停住', () => {
    const path = [
      { t: 0, pos: [0, 0, 0], look: [0, 1.6, -10] },
      { t: 2, pos: [4, 0, 0], look: [-10, 1.6, 0] },
    ] as const;
    const out = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    expect(samplePath(path, 0, 1.6, out)).toMatchObject({ x: 0 });
    expect(out.yaw).toBeCloseTo(0);
    expect(out.pitch).toBeCloseTo(0);
    expect(samplePath(path, 1, 1.6, out).x).toBe(2);
    samplePath(path, 99, 1.6, out);
    expect(out.x).toBe(4);
    expect(out.yaw).toBeCloseTo(Math.PI / 2);
  });
});

describe('流程', () => {
  const SCENES: BenchmarkScene[] = [
    { id: 'a', name: '甲', target: 'training', path: [{ t: 0, pos: [0, 0, 0], look: [0, 1.6, -5] }, { t: 10, pos: [0, 0, -5], look: [0, 1.6, -9] }], fire: { on: 0.2, off: 0.2 } },
    { id: 'b', name: '乙', target: 'room:x', path: [{ t: 0, pos: [0, 0, 0], look: [5, 1.6, 0] }], encounter: { id: 'siege', difficulty: 0, seed: 1, seconds: 1 } },
  ];

  function rig(opts: { gpu?: boolean; fail?: string } = {}) {
    const log: string[] = [];
    const pos = { x: 0, y: 0, z: 0 };
    let source: ((out: InputFrame) => boolean) | null = null;
    let sim = 0;
    let tag = 0;
    const frame = createInputFrame();
    const fired = { pressed: 0, released: 0 };
    const step = (dt: number): void => {
      sim += dt;
      if (!source) return;
      source(frame);
      if (frame.pressed) fired.pressed++;
      if (frame.released) fired.released++;
      pos.x += (Math.cos(frame.yaw) * frame.move.x - Math.sin(frame.yaw) * frame.move.y) * 7 * dt;
      pos.z += (-Math.sin(frame.yaw) * frame.move.x - Math.cos(frame.yaw) * frame.move.y) * 7 * dt;
    };
    const host: BenchmarkHost = {
      enter: () => void log.push('enter'),
      leave: async () => void log.push('leave'),
      load: async (s) => {
        log.push(`load ${s.id}`);
        if (opts.fail === s.id) throw new Error('載入失敗');
      },
      setup: (s) => void log.push(`setup ${s.id}`),
      ready: (s, elapsed) => !s.encounter || elapsed >= s.encounter.seconds,
      tick: () => {},
      teardown: (s) => void log.push(`teardown ${s.id}`),
      advance: step,
      simTime: () => sim,
      hold: () => {},
      gpuSupported: opts.gpu ?? true,
      gpuTag: (x) => void (tag = x),
      finishGpu: () => {},
      drawInfo: () => ({ calls: 12, triangles: 345 }),
      info: () => ({ version: '1', quality: 'high', overrides: [], width: 100, height: 50, devicePixelRatio: 1, gpuName: 'G' }),
      player: () => pos,
      teleport: (p) => void Object.assign(pos, { x: p.x, y: p.y, z: p.z }),
      eyeHeight: () => 1.6,
      walkSpeed: () => 7,
      setInput: (s) => void (source = s),
      fireBit: 1,
      now: (() => {
        let t = 0;
        return () => (t += 5);
      })(),
      progress: () => {},
    };
    const runner = new BenchmarkRunner(host, () => 1 / 60);
    /** 模擬主迴圈：60 Hz，直到流程結束。 */
    const pump = async (until: () => boolean, max = 5000): Promise<void> => {
      for (let i = 0; i < max && !until(); i++) {
        const now = 1000 + i * (1000 / 60);
        runner.beginFrame(now);
        step(1 / 60);
        runner.endFrame(now);
        if (tag && host.gpuSupported) runner.gpuSample(3, tag);
        runner.gpuSample(99, 0);
        await Promise.resolve();
        await Promise.resolve();
      }
    };
    return { runner, log, pos, pump, fired };
  }
  const CFG = { ...BENCHMARK_CONFIG, warm: 0.5, record: 1, sync: 0.3 };

  it('依序跑完：預熱不計入、GPU 樣本只收錄製期間的，結束後還原', async () => {
    const r = rig();
    let done = false;
    const p = r.runner.run(CFG, SCENES).finally(() => (done = true));
    await r.pump(() => done);
    const out = await p;
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(r.log).toEqual(['enter', 'load a', 'setup a', 'teardown a', 'load b', 'setup b', 'teardown b', 'leave']);
    expect(out.result.refreshHz).toBeCloseTo(60, 0);
    for (const s of out.result.scenes) {
      expect(s.fps).toBeCloseTo(60, 0);
      expect(s.interval.n).toBeGreaterThan(50);
      expect(s.interval.n).toBeLessThan(65);
      expect(s.gpu).toMatchObject({ mean: 3, max: 3 });
      expect(s).toMatchObject({ sync: null, hitches: 0, calls: 12, triangles: 345 });
    }
    expect(r.fired.pressed).toBeGreaterThan(1);
    expect(Math.abs(r.fired.pressed - r.fired.released)).toBeLessThanOrEqual(1);
    expect(r.runner.active).toBe(false);
  });

  it('跟著路徑移動，沒有被拉回', async () => {
    const r = rig();
    let done = false;
    const p = r.runner.run({ ...CFG, record: 3 }, SCENES.slice(0, 1)).finally(() => (done = true));
    await r.pump(() => done);
    await p;
    expect(r.pos.z).toBeLessThan(-1);
    expect(r.pos.z).toBeGreaterThan(-2.2);
  });

  it('沒有 GPU 計時器時多錄一段同步量測', async () => {
    const r = rig({ gpu: false });
    let done = false;
    const p = r.runner.run(CFG, SCENES.slice(0, 1)).finally(() => (done = true));
    await r.pump(() => done);
    const out = await p;
    expect(out.ok && out.result.scenes[0]!.gpu).toBeNull();
    expect(out.ok && out.result.scenes[0]!.sync!.n).toBeGreaterThan(10);
  });

  it('中途取消、場景載入失敗：都會還原', async () => {
    const r = rig();
    const p = r.runner.run(CFG, SCENES);
    await r.pump(() => r.log.includes('setup a'));
    r.runner.cancel();
    expect(await p).toMatchObject({ ok: false, cancelled: true });
    expect(r.log.at(-1)).toBe('leave');
    expect(r.runner.active).toBe(false);

    const bad = rig({ fail: 'b' });
    let done = false;
    const q = bad.runner.run(CFG, SCENES).finally(() => (done = true));
    await bad.pump(() => done);
    expect(await q).toMatchObject({ ok: false, cancelled: false, error: '載入失敗' });
    expect(bad.log.at(-1)).toBe('leave');
  });
});

describe('存檔暫停', () => {
  let info: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    info = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => info.mockRestore());

  function rig() {
    const data = new Map<string, string>();
    const ls: StorageBackend = {
      get length() {
        return data.size;
      },
      key: (i) => [...data.keys()][i] ?? null,
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
    };
    const save = new SaveSystem({ storage: new GameStorage({ backend: () => ls }), now: () => 1000, gameVersion: '0.1.0', weaponSlots: 5 });
    const live = { credits: 100 };
    const part: SaveParticipant = {
      id: 'live',
      write: (d) => void (d.currencies.credits = live.credits),
      read: (d) => void (live.credits = d.currencies.credits ?? 0),
    };
    save.load();
    save.register(part);
    live.credits = 100;
    return { data, save, live, stored: () => data.get(`shardwake:${SAVE_KEY}`) };
  }

  it('暫停前先寫入；期間的變更、定時存檔、手動存檔都不寫；結束後遊戲狀態與存檔都是暫停前的內容', () => {
    const r = rig();
    r.save.request('x');
    r.save.suspend();
    const before = r.stored();
    expect(before).toContain('"credits":100');
    const events: string[] = [];
    r.save.subscribe((e) => events.push(e.type));
    r.live.credits = 9999;
    r.save.data.stats.targetsKilled = 50;
    r.save.request('loot');
    r.save.flush('pause');
    r.save.update(1000, true);
    expect(r.save.save('menu').ok).toBe(false);
    expect(JSON.parse(r.save.snapshotJson()).currencies.credits).toBe(100);
    r.save.deleteSave();
    expect(r.stored()).toBe(before);
    r.save.resume();
    expect(r.live.credits).toBe(100);
    expect(r.save.data.stats.targetsKilled ?? 0).toBe(0);
    expect(events).not.toContain('saved');
    expect(events).not.toContain('replaced');
    // 各系統下一個畫面會因為版本號改變要求存檔：略過。
    r.save.request('backpack');
    r.save.flush('pause');
    expect(r.stored()).toBe(before);
  });

  it('恢復之後照常存檔', () => {
    const r = rig();
    r.save.suspend();
    r.save.resume();
    for (let i = 0; i < 5; i++) r.save.update(1 / 60, true);
    r.live.credits = 321;
    r.save.request('backpack');
    r.save.flush('pause');
    expect(r.stored()).toContain('"credits":321');
  });
});
