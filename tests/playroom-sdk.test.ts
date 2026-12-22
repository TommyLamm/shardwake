// M5-05：Playroom SDK——三種連線情況、排行榜回報（上下限、去重、作弊、重試）、雲端存檔（衝突、損毀、大小、節流、重試、中途失效）。
// 平台端用 scripts/lib/platform-host.mjs 模擬；多數測試載入成品裡真正的 public/playroom-sdk.js，走完整的 postMessage 協定。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameStorage, type StorageBackend } from '@/core/Storage';
import { hasHashFlag } from '@/debug/DebugPanel';
import { EventBus } from '@/core/EventBus';
import { CLOUD_BACKUP_KEY, CLOUD_LINK_KEY, CloudSync } from '@/platform/CloudSync';
import { classifyFailure, createSdkClient, type PlatformClient, type SdkModule } from '@/platform/PlatformClient';
import { RankGuard, ScoreReporter, UNRANKED_FLAGS, isValidScore, type DelveView } from '@/platform/ScoreReporter';
import { CLOUD_CODEC, decodeCloudSave, encodeCloudSave, inspectSave, progressHash } from '@/platform/cloudCodec';
import { CLOUD_MAX_BYTES, LEADERBOARD, PLATFORM_CONFIG } from '@/platform/config';
import { rankText } from '@/platform/setup';
import { READABLE_SAVE_FORMATS, SAVE_FORMAT, SAVE_KEY, SaveSystem, encodeSaveString, serializeSave, utf8Bytes } from '@/save';
import { cloudStatusText } from '@/ui/platform/CloudUi';
import { SDK, validateManifest } from '../scripts/check-dist.mjs';
import { createPlatformHost } from '../scripts/lib/platform-host.mjs';
import { bigWeapon, worstSave } from './helpers/bigSave';

const manifest = JSON.parse(readFileSync(new URL('../public/game.json', import.meta.url), 'utf8'));
type Host = ReturnType<typeof createPlatformHost>;

class FakeBackend implements StorageBackend {
  data = new Map<string, string>();
  quotaFor: string | null = null;
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.quotaFor !== null && k.includes(this.quotaFor)) throw new Error('QuotaExceededError');
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

/** 等背景工作（訊息、壓縮）完成；setImmediate 沒有被假計時器取代。 */
async function until(fn: () => boolean, what = '條件'): Promise<void> {
  const end = performance.now() + 3000;
  while (!fn()) {
    if (performance.now() > end) throw new Error(`逾時：${what}`);
    await new Promise((r) => setImmediate(r));
  }
}
const settle = async (): Promise<void> => {
  for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r));
};

let sdkCount = 0;
/** 所有裝置共用的假 window：SDK 每次都讀全域的 window.parent，所以依連線把請求分給各自的 host。 */
const wire = { listeners: [] as ((e: unknown) => void)[], hosts: [] as Host[] };
/** 在假的 iframe 環境載入真正的 SDK（每次都是新的連線）。 */
async function loadRealSdk(host: Host): Promise<SdkModule> {
  if (!wire.hosts.includes(host)) wire.hosts.push(host);
  const parent = {
    postMessage(msg: { type: string; connection?: string }) {
      const to = msg.type === 'hello' ? host : wire.hosts.find((h) => h.connection === msg.connection);
      const reply = to?.handle(structuredClone(msg));
      if (reply) queueMicrotask(() => wire.listeners.forEach((l) => l({ source: (globalThis as unknown as { window: { parent: unknown } }).window.parent, origin: 'https://playroom.test', data: structuredClone(reply) })));
    },
  };
  vi.stubGlobal('window', { parent, addEventListener: (_: string, fn: (e: unknown) => void) => wire.listeners.push(fn) });
  const url = new URL('../public/playroom-sdk.js', import.meta.url);
  return (await import(/* @vite-ignore */ `${url.href}?n=${sdkCount++}`)) as SdkModule;
}

const clock = { t: 1_800_000_000_000 };
const now = (): number => clock.t;

interface Device {
  backend: FakeBackend;
  save: SaveSystem;
  cloud: CloudSync;
  events: string[];
  can: { apply: boolean };
  /** 開始並等到第一次讀取完成。 */
  start(): Promise<void>;
  /** 取得進度並存檔。 */
  earn(credits: number, reason?: string): void;
  credits(): number;
  /** 時間前進並推進一次。 */
  pass(ms: number): Promise<void>;
}

function device(inner: PlatformClient, backend = new FakeBackend()): Device {
  let inflight = 0;
  const track = async <T>(p: Promise<T>): Promise<T> => {
    inflight++;
    try {
      return await p;
    } finally {
      inflight--;
    }
  };
  const client: PlatformClient = {
    ready: () => inner.ready(),
    startRun: () => inner.startRun(),
    finishRun: (i) => inner.finishRun(i),
    loadProgress: () => track(inner.loadProgress()),
    saveProgress: (i) => track(inner.saveProgress(i)),
  };
  const storage = new GameStorage({ backend: () => backend });
  const save = new SaveSystem({ storage, now, gameVersion: '0.1.0', weaponSlots: 5 });
  save.load();
  const can = { apply: true };
  const cloud = new CloudSync({ client, save, storage, now, canApply: () => can.apply });
  /** 等到同步閒置；壓縮在執行緒池進行，不能只等固定輪數。平台沒有回應的請求（inflight 一直不歸零）不再等。 */
  const idle = async (): Promise<void> => {
    const end = performance.now() + 3000;
    for (let quiet = 0; quiet < 40; ) {
      if (performance.now() > end) throw new Error('逾時：同步沒有結束');
      await new Promise((r) => setImmediate(r));
      const working = (cloud as unknown as { busy: boolean }).busy && inflight === 0;
      quiet = working ? 0 : quiet + 1;
    }
  };
  const events: string[] = [];
  cloud.subscribe((e) => events.push(e.type === 'state' ? e.state : e.type));
  return {
    backend,
    save,
    cloud,
    events,
    can,
    async start() {
      await cloud.start();
      cloud.tick();
      await idle();
    },
    earn(credits, reason = 'mission') {
      save.data.currencies.credits = (save.data.currencies.credits ?? 0) + credits;
      save.save(reason);
    },
    credits: () => save.data.currencies.credits ?? 0,
    async pass(ms) {
      clock.t += ms;
      cloud.tick();
      await idle();
    },
  };
}

/** 以真正的 SDK 連到模擬平台的一台裝置。 */
async function realDevice(host: Host, backend?: FakeBackend): Promise<Device> {
  const mod = await loadRealSdk(host);
  return device(createSdkClient({ embedded: true, load: () => Promise.resolve(mod) }), backend);
}

const cloudCredits = async (host: Host): Promise<number | null> => {
  if (!host.save) return null;
  const d = await decodeCloudSave(host.save.data, host.save.formatVersion);
  return d.kind === 'ok' ? (JSON.parse(d.json).currencies.credits as number) : null;
};

beforeEach(() => {
  wire.listeners = [];
  wire.hosts = [];
  clock.t = 1_800_000_000_000;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('manifest 與 SDK 檔案', () => {
  it('SDK 與平台發布的 1.1.0 完全相同，設定與 game.json 一致', () => {
    const text = readFileSync(new URL('../public/playroom-sdk.js', import.meta.url));
    expect(createHash('sha256').update(text).digest('hex')).toBe(SDK.sha256);
    expect(manifest.schemaVersion).toBe(2);
    expect(manifest.leaderboard).toEqual({ ...LEADERBOARD });
    expect(manifest.cloudSave).toEqual({ readableFormats: [...READABLE_SAVE_FORMATS], writeFormat: SAVE_FORMAT });
  });

  it('check:dist 拒絕不合法的 leaderboard 與 cloudSave', () => {
    const errs = (patch: object): string[] => validateManifest({ ...manifest, ...patch });
    expect(errs({})).toEqual([]);
    expect(errs({ leaderboard: [] }).length).toBe(1);
    expect(errs({ leaderboard: { id: 'x', minScore: 5, maxScore: 4 } }).length).toBe(1);
    expect(errs({ leaderboard: { id: 'X', order: 'up', unit: '', minScore: -1, extra: 1 } }).length).toBe(5);
    expect(errs({ cloudSave: { readableFormats: [2], writeFormat: 1 } }).length).toBe(1);
    expect(errs({ cloudSave: { readableFormats: [1, 1], writeFormat: 1 } }).length).toBe(1);
    expect(errs({ cloudSave: { readableFormats: [], writeFormat: 0 } }).length).toBe(2);
    expect(errs({ schemaVersion: 1 })).toContain('cloudSave 需要 schemaVersion 2');
  });
});

describe('連線（PlatformClient）', () => {
  it('沒有嵌入平台時不載入 SDK', async () => {
    const load = vi.fn();
    const c = createSdkClient({ embedded: false, load });
    expect((await c.ready()).mode).toBe('unavailable');
    expect(await c.startRun()).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('SDK 載入失敗、逾時、平台不回應：都回報不可用，方法回傳 null，不丟例外', async () => {
    const broken = createSdkClient({ embedded: true, load: () => Promise.reject(new TypeError('Failed to fetch')) });
    expect(await broken.ready()).toMatchObject({ mode: 'unavailable', progress: false, scoring: false });
    expect(await broken.loadProgress()).toBeNull();

    const hang = createSdkClient({ embedded: true, load: () => new Promise(() => undefined) });
    const r = hang.ready();
    await vi.advanceTimersByTimeAsync(PLATFORM_CONFIG.readyTimeout);
    expect((await r).mode).toBe('unavailable');

    const mod = await loadRealSdk(createPlatformHost({ manifest, scenario: 'off' }));
    const silent = createSdkClient({ embedded: true, load: () => Promise.resolve(mod) });
    const s = silent.ready();
    await vi.advanceTimersByTimeAsync(8000);
    expect((await s).mode).toBe('unavailable');
    expect(await silent.finishRun({ runId: 'x', score: 1 })).toBeNull();
  });

  it.each([
    ['guest', { mode: 'guest', scoring: false, progress: false }],
    ['account', { mode: 'authenticated', scoring: true, progress: true }],
    ['preview', { mode: 'preview', scoring: false, progress: false }],
  ])('真正的 SDK：%s', async (scenario, want) => {
    const mod = await loadRealSdk(createPlatformHost({ manifest, scenario }));
    expect(await createSdkClient({ embedded: true, load: () => Promise.resolve(mod) }).ready()).toMatchObject(want);
  });

  it('錯誤分類依機器碼，舊平台沒有機器碼時依數字代碼', () => {
    const e = (machineCode?: string, code?: number): unknown => Object.assign(new Error('x'), { machineCode, code });
    expect(classifyFailure(e('SAVE_REVISION_CONFLICT', 409))).toBe('conflict');
    expect(classifyFailure(e('REQUEST_ID_REUSED', 409))).toBe('conflict');
    expect(classifyFailure(e('SAVE_FORMAT_INCOMPATIBLE', 409))).toBe('format');
    expect(classifyFailure(e('AUTH_REQUIRED', 401))).toBe('auth');
    expect(classifyFailure(e('RATE_LIMITED', 429))).toBe('rate');
    expect(classifyFailure(e('REQUEST_TIMEOUT'))).toBe('retry');
    expect(classifyFailure(e('SOMETHING_NEW', 409))).toBe('stop');
    expect(classifyFailure(e(undefined, 409))).toBe('conflict');
    expect(classifyFailure(e(undefined, 403))).toBe('auth');
    expect(classifyFailure(e(undefined, 503))).toBe('retry');
    expect(classifyFailure(e(undefined, 400))).toBe('stop');
    expect(classifyFailure(new TypeError('network'))).toBe('retry');
    expect(classifyFailure(undefined)).toBe('retry');
  });
});

describe('排行榜回報（ScoreReporter）', () => {
  class Dive {
    view: DelveView = { state: 'none', current: null, deepest: 0 };
    guard = new RankGuard();
    saved: number[] = [];
    r: ScoreReporter;
    constructor(client: Pick<PlatformClient, 'startRun' | 'finishRun'>, deepest = 0) {
      this.view.deepest = deepest;
      this.r = new ScoreReporter({ client, guard: this.guard, now, onSaved: (n) => this.saved.push(n) });
      this.r.update(this.view);
    }
    async step(patch: Partial<DelveView>): Promise<void> {
      Object.assign(this.view, patch);
      this.r.update(this.view);
      await settle();
    }
    enter = (layer: number): Promise<void> => this.step({ state: 'layer', current: { layer } });
    clear = (): Promise<void> => this.step({ state: 'choice', deepest: Math.max(this.view.deepest, this.view.current!.layer) });
    leave = (): Promise<void> => this.step({ state: 'none', current: null });
    fail = (): Promise<void> => this.step({ state: 'over' });
    async pass(ms: number): Promise<void> {
      clock.t += ms;
      await this.step({});
    }
  }
  const real = async (scenario: string, deepest = 0): Promise<{ host: Host; d: Dive; sent: () => number[] }> => {
    const host = createPlatformHost({ manifest, scenario });
    const mod = await loadRealSdk(host);
    const d = new Dive(createSdkClient({ embedded: true, load: () => Promise.resolve(mod) }), deepest);
    return { host, d, sent: () => host.requests.filter((q: { method: string }) => q.method === 'finishRun').map((q: { payload: { score: number } }) => q.payload.score) };
  };
  const err = (machineCode: string, code: number): Error => Object.assign(new Error('x'), { machineCode, code });

  it('刷新紀錄時每層回報一次；同一個成績不重複', async () => {
    const { host, d, sent } = await real('account');
    await d.enter(1);
    await d.clear();
    await d.step({});
    await d.enter(2);
    await d.clear();
    await d.leave();
    expect(sent()).toEqual([1, 2]);
    expect(host.best).toBe(2);
    expect(d.saved).toEqual([1, 2]);
    expect(d.r.state).toBe('saved');
    // 再下潛一次只到第 2 層：沒有更深，不再回報。
    await d.enter(1);
    await d.clear();
    await d.enter(2);
    await d.clear();
    await d.fail();
    expect(sent()).toEqual([1, 2]);
  });

  it('紀錄是登入前留下的：下潛結束時回報這次最深的一層', async () => {
    const { host, d, sent } = await real('account', 10);
    await d.enter(1);
    await d.clear();
    await d.enter(2);
    await d.clear();
    await d.enter(3);
    expect(sent()).toEqual([]);
    await d.fail();
    expect(sent()).toEqual([2]);
    expect(host.best).toBe(2);
  });

  it('失敗的層不回報；訪客不送出成績也沒有錯誤', async () => {
    const a = await real('account');
    await a.d.enter(1);
    await a.d.fail();
    expect(a.sent()).toEqual([]);
    const g = await real('guest');
    await g.d.enter(1);
    await g.d.clear();
    await g.d.leave();
    expect(g.host.requests).toEqual([]);
    expect(g.d.r.state).toBe('idle');
  });

  it('管理預覽：走完開始與完成，但不顯示已保存', async () => {
    const { d, sent, host } = await real('preview');
    await d.enter(1);
    await d.clear();
    expect(sent()).toEqual([1]);
    expect(d.saved).toEqual([]);
    expect(d.r.state).toBe('preview');
    expect(host.best).toBeNull();
  });

  it('分數上下限與 manifest 一致，範圍外不送', async () => {
    expect([0, 1, LEADERBOARD.maxScore, LEADERBOARD.maxScore + 1, 1.5, Number.NaN].map(isValidScore)).toEqual([false, true, true, false, false, false]);
    const { d, sent } = await real('account');
    await d.enter(1000);
    await d.clear();
    await d.leave();
    expect(sent()).toEqual([]);
  });

  it('除錯旗標與調參面板：不開始也不回報，直到重新整理', async () => {
    for (const flag of UNRANKED_FLAGS) {
      const g = new RankGuard();
      g.checkHash(`#x&${flag}=1`, hasHashFlag);
      expect(g.reason).toBe(`#${flag}`);
    }
    const clean = new RankGuard();
    clean.checkHash('', hasHashFlag);
    expect(clean.reason).toBeNull();

    const { d, host } = await real('account');
    await d.enter(1);
    d.guard.block('調參面板');
    await d.clear();
    await d.enter(2);
    await d.clear();
    await d.leave();
    expect(host.requests.filter((q: { method: string }) => q.method === 'finishRun')).toEqual([]);
    expect(host.requests).toHaveLength(1);
  });

  it('回報失敗：用同一局、同一個分數重試，成功後才算保存', async () => {
    const calls: { runId: string; score: number }[] = [];
    let fail = 2;
    const d = new Dive({
      startRun: async () => ({ runId: 'r1' }),
      finishRun: async (i) => {
        calls.push(i);
        if (fail-- > 0) throw err('REQUEST_TIMEOUT', 0);
        return { saved: true, score: i.score };
      },
    });
    await d.enter(1);
    await d.clear();
    expect(d.r.state).toBe('retrying');
    await d.pass(4000);
    expect(calls).toHaveLength(1);
    await d.pass(1000);
    await d.pass(30_000);
    expect(calls).toEqual([1, 2, 3].map(() => ({ runId: 'r1', score: 1 })));
    expect(d.saved).toEqual([1]);
  });

  it('重試用完後停止；驗證錯誤不重試；登入失效後全部停止', async () => {
    const make = (e: Error): { d: Dive; n: () => number; starts: () => number } => {
      let n = 0;
      let starts = 0;
      const d = new Dive({
        startRun: async () => ({ runId: `r${++starts}` }),
        finishRun: async () => {
          n++;
          throw e;
        },
      });
      return { d, n: () => n, starts: () => starts };
    };
    const a = make(err('INTERNAL_ERROR', 500));
    await a.d.enter(1);
    await a.d.clear();
    for (let i = 0; i < 6; i++) await a.d.pass(200_000);
    expect(a.n()).toBe(1 + PLATFORM_CONFIG.score.retryDelays.length);
    expect(a.d.r.state).toBe('failed');

    const b = make(err('VALIDATION_ERROR', 400));
    await b.d.enter(1);
    await b.d.clear();
    await b.d.pass(200_000);
    expect(b.n()).toBe(1);

    const c = make(err('AUTH_REQUIRED', 401));
    await c.d.enter(1);
    await c.d.clear();
    await c.d.enter(2);
    await c.d.clear();
    await c.d.leave();
    expect(c.n()).toBe(1);
    expect(c.starts()).toBe(1);
    expect(c.d.r.state).toBe('signedOut');
  });

  it('開始失敗的局：這一層進行中再試；重試期間有更深的成績時只送較深的', async () => {
    let starts = 0;
    const scores: number[] = [];
    let offline = true;
    const d = new Dive({
      startRun: async () => {
        starts++;
        if (starts === 1) throw err('REQUEST_TIMEOUT', 0);
        return { runId: `r${starts}` };
      },
      finishRun: async (i) => {
        if (offline) throw err('REQUEST_TIMEOUT', 0);
        scores.push(i.score);
        return { saved: true, score: i.score };
      },
    });
    await d.enter(1);
    await d.pass(PLATFORM_CONFIG.score.startRetry);
    expect(starts).toBe(2);
    await d.clear();
    await d.enter(2);
    offline = false;
    await d.clear();
    await d.pass(200_000);
    expect(scores).toEqual([2]);
  });

  it('說明文字：每種狀態都有，作弊與未登入寫明原因', () => {
    const g = new RankGuard();
    const r = { state: 'idle' as const, reported: 0 };
    expect(rankText('guest', false, g, r)).toContain('未登入');
    expect(rankText('unavailable', false, g, r)).toContain('沒有連線');
    expect(rankText('authenticated', true, g, { ...r, reported: 7 })).toContain('7 層');
    expect(rankText('authenticated', true, g, { ...r, state: 'failed' })).toContain('沒有保存');
    g.block('調參面板');
    expect(rankText('authenticated', true, g, r)).toContain('不列入');
  });
});

describe('雲端資料表示（cloudCodec）', () => {
  const json = (d: ReturnType<typeof worstSave>): string => JSON.stringify(serializeSave(d, { savedAt: now(), gameVersion: '0.1.0' }));

  it('最壞情況（背包、倉庫、裝備、軍需官全滿）在 64 KiB 內，解開後完全相同', async () => {
    for (const mix of [false, true]) {
      const text = json(worstSave(mix));
      expect(utf8Bytes(text)).toBeGreaterThan(150 * 1024);
      const e = await encodeCloudSave(text);
      expect(e.ok).toBe(true);
      // 留三分之一以上的餘裕給之後新增的欄位。
      expect(e.bytes).toBeLessThan(CLOUD_MAX_BYTES * 0.67);
      if (!e.ok) return;
      expect(utf8Bytes(JSON.stringify(e.data))).toBe(e.bytes);
      const d = await decodeCloudSave(JSON.parse(JSON.stringify(e.data)), SAVE_FORMAT);
      expect(d.kind).toBe('ok');
      if (d.kind === 'ok') expect(d.json).toBe(text);
    }
  });

  it('沒有壓縮功能的瀏覽器：小存檔直接放，放不下時回報過大', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    const small = worstSave();
    small.stash = [];
    small.inventory = small.inventory.slice(0, 3);
    small.vendor = null;
    const e = await encodeCloudSave(json(small));
    expect(e.ok).toBe(true);
    if (e.ok) expect((await decodeCloudSave(e.data, SAVE_FORMAT)).kind).toBe('ok');
    expect((await encodeCloudSave(json(worstSave()))).ok).toBe(false);
  });

  it('損毀、過新、不認得的內容都不丟例外', async () => {
    const e = await encodeCloudSave(json(worstSave()));
    if (!e.ok) throw new Error('放不下');
    const z = e.data.z as string;
    const kind = async (data: unknown, v = SAVE_FORMAT): Promise<string> => (await decodeCloudSave(data, v)).kind;
    expect(await kind(e.data, SAVE_FORMAT + 1)).toBe('newer');
    expect(await kind(e.data, 0)).toBe('invalid');
    expect(await kind({ codec: 'zstd', z })).toBe('newer');
    expect(await kind({ codec: CLOUD_CODEC })).toBe('invalid');
    expect(await kind({ codec: CLOUD_CODEC, z: '%%%' })).toBe('invalid');
    expect(await kind({ codec: CLOUD_CODEC, z: z.slice(0, 1000) })).toBe('invalid');
    expect(await kind({ codec: CLOUD_CODEC, z: `${z.slice(0, 4000)}AAAA${z.slice(4004)}` })).toBe('invalid');
    expect(await kind({ format: 1, inventory: 'x', equipped: {} })).toBe('invalid');
    expect(await kind({ format: 2 })).toBe('newer');
    for (const bad of [null, [], 'x', 5]) expect(await kind(bad)).toBe('invalid');
  });

  it('壓縮炸彈：解開後過大時中止', async () => {
    const bomb = await encodeCloudSave(JSON.stringify({ format: 1, x: 'a'.repeat(6 * 1024 * 1024) }));
    if (!bomb.ok) throw new Error('放不下');
    expect(await decodeCloudSave(bomb.data, SAVE_FORMAT)).toMatchObject({ kind: 'invalid' });
  });

  it('進度指紋忽略存檔時間、遊玩時間、備彈與欄位順序', () => {
    const a = { format: 1, savedAt: 1, gameVersion: 'a', profile: { createdAt: 1, playTime: 5 }, ammo: { normal: 1 }, equipped: { weapons: [], activeSlot: 0 }, inventory: [], currencies: { credits: 1 } };
    const b = { currencies: { credits: 1 }, inventory: [], equipped: { activeSlot: 2, weapons: [] }, ammo: {}, profile: { playTime: 99, createdAt: 1 }, gameVersion: 'b', savedAt: 2, format: 1 };
    expect(progressHash(JSON.stringify(a))).toBe(progressHash(JSON.stringify(b)));
    expect(progressHash(JSON.stringify({ ...a, currencies: { credits: 2 } }))).not.toBe(progressHash(JSON.stringify(a)));
  });
});

describe('雲端存檔同步（CloudSync）', () => {
  const account = (): Host => createPlatformHost({ manifest, scenario: 'account', now });
  const saves = (h: Host): { payload: { revision: number }; requestId: string }[] => h.requests.filter((q: { method: string }) => q.method === 'saveProgress');

  it('訪客、平台不可用、開發模式：本機照常存檔，不送任何請求', async () => {
    const host = createPlatformHost({ manifest, scenario: 'guest' });
    const g = await realDevice(host);
    await g.start();
    g.earn(5);
    await g.pass(120_000);
    expect(g.cloud.state).toBe('guest');
    expect(host.requests).toEqual([]);
    expect(g.save.status.kind).toBe('ok');

    const u = device(createSdkClient({ embedded: true, load: () => Promise.reject(new Error('blocked')) }));
    await u.start();
    u.earn(5);
    await u.pass(120_000);
    expect(u.cloud.state).toBe('unavailable');
    expect(u.credits()).toBe(5);

    const ready = vi.fn();
    const storage = new GameStorage({ backend: () => new FakeBackend() });
    const off = new CloudSync({ client: { ready } as unknown as PlatformClient, save: new SaveSystem({ storage, enabled: false }), storage, canApply: () => true });
    await off.start();
    expect(off.state).toBe('off');
    expect(ready).not.toHaveBeenCalled();
  });

  it('全新的帳號與存檔：有進度後自動上傳，之後在另一台裝置載入', async () => {
    const host = account();
    const a = await realDevice(host);
    await a.start();
    expect(a.cloud.state).toBe('synced');
    expect(host.save).toBeNull();
    a.earn(100);
    await a.pass(PLATFORM_CONFIG.cloud.checkpointInterval);
    await until(() => host.save !== null, '上傳');
    expect(await cloudCredits(host)).toBe(100);
    expect(host.save.formatVersion).toBe(1);

    const b = await realDevice(host);
    await b.start();
    expect(b.credits()).toBe(100);
    expect(b.events).toContain('loaded');
    expect(b.cloud.state).toBe('synced');
    expect(b.cloud.latestBackup()).toBeNull();
  });

  it('帳號沒有存檔、本機有進度：先問過玩家才上傳', async () => {
    const host = account();
    const a = await realDevice(host);
    a.earn(50);
    await a.start();
    expect(a.cloud.state).toBe('choose');
    expect(a.cloud.choice).toMatchObject({ kind: 'upload', cloud: null });
    await a.pass(300_000);
    expect(saves(host)).toEqual([]);
    expect(a.cloud.resolve('cloud').ok).toBe(false);
    expect(a.cloud.resolve('later').ok).toBe(true);
    a.earn(1);
    await a.pass(300_000);
    expect(saves(host)).toEqual([]);
    expect(a.cloud.state).toBe('deferred');
    expect(a.cloud.resolve('local').ok).toBe(true);
    await until(() => a.cloud.state === 'synced');
    expect(await cloudCredits(host)).toBe(51);
  });

  /** 同一個帳號在另一台裝置的連線。 */
  const peer = (h: Host): Host => createPlatformHost({ manifest, scenario: 'account', now, account: h.account });

  /** 兩台裝置從同一份進度開始，之後各自前進。 */
  async function diverged(): Promise<{ host: Host; a: Device; b: Device }> {
    const host = account();
    const a = await realDevice(host);
    await a.start();
    a.earn(100);
    await a.pass(60_000);
    await until(() => host.save !== null);
    const b = await realDevice(peer(host));
    await b.start();
    b.earn(20);
    await b.pass(60_000);
    await until(() => host.save.revision === 2);
    a.earn(3);
    await a.pass(60_000);
    // 平台回報版本衝突後，下一個畫面重新讀取再比較。
    await until(() => (a.cloud.tick(), a.cloud.state === 'choose'), '衝突');
    return { host, a, b };
  }

  it('兩台裝置都有新進度：平台回報衝突後讓玩家選擇，顯示兩邊的摘要，期間不上傳', async () => {
    const { host, a } = await diverged();
    expect(host.save.revision).toBe(2);
    expect(await cloudCredits(host)).toBe(120);
    expect(a.credits()).toBe(103);
    const c = a.cloud.choice!;
    expect(c.kind).toBe('conflict');
    for (const s of [c.local, c.cloud!]) expect(s).toMatchObject({ level: 1, deepest: 0, savedAt: expect.any(Number), playTime: expect.any(Number) });
    const n = saves(host).length;
    a.earn(1);
    await a.pass(300_000);
    expect(saves(host)).toHaveLength(n);
  });

  it('選擇雲端：本機換成雲端，原本的本機進度可以還原，而且還原可以再換回來', async () => {
    const { host, a } = await diverged();
    expect(a.cloud.resolve('cloud')).toEqual({ ok: true });
    expect(a.credits()).toBe(120);
    expect(JSON.parse(a.backend.getItem(`shardwake:${SAVE_KEY}`)!).currencies.credits).toBe(120);
    expect(a.cloud.state).toBe('synced');
    expect(a.cloud.latestBackup()).toMatchObject({ backup: { source: 'local' } });
    expect(a.cloud.restoreBackup()).toEqual({ ok: true });
    expect(a.credits()).toBe(103);
    await a.pass(60_000);
    await until(() => host.save.revision === 3);
    expect(await cloudCredits(host)).toBe(103);
    expect(a.cloud.restoreBackup()).toEqual({ ok: true });
    expect(a.credits()).toBe(120);
  });

  it('載入雲端後就是已同步：沒有新進度時不顯示「有新進度」，也不上傳', async () => {
    const { host, a } = await diverged();
    const revision = host.save.revision;
    a.cloud.resolve('cloud');
    await a.pass(1000);
    expect(a.cloud.state).toBe('synced');
    await a.pass(60_000);
    expect(host.save.revision).toBe(revision);
    a.earn(5);
    await a.pass(60_000);
    expect(host.save.revision).toBe(revision + 1);
  });

  it('選擇本機：雲端換成本機，原本的雲端進度備份在本機', async () => {
    const { host, a } = await diverged();
    expect(a.cloud.resolve('local')).toEqual({ ok: true });
    await until(() => a.cloud.state === 'synced');
    expect(await cloudCredits(host)).toBe(103);
    expect(host.save.revision).toBe(3);
    const b = a.cloud.latestBackup()!;
    expect(b.backup.source).toBe('cloud');
    expect(JSON.parse(b.backup.json).currencies.credits).toBe(120);
  });

  it('選擇本機時雲端又被改過：不覆蓋，重新讓玩家選擇', async () => {
    const { host, a } = await diverged();
    const d = await decodeCloudSave(host.save.data, 1);
    if (d.kind !== 'ok') throw new Error('x');
    const other = JSON.parse(d.json);
    other.currencies.credits = 999;
    const enc = await encodeCloudSave(JSON.stringify(other));
    if (!enc.ok) throw new Error('x');
    host.saveElsewhere(enc.data);
    a.cloud.resolve('local');
    expect(a.cloud.state).not.toBe('choose');
    await until(() => (a.cloud.tick(), a.cloud.state === 'choose'));
    expect(await cloudCredits(host)).toBe(999);
    expect(a.credits()).toBe(103);
  });

  it('備份寫不進去：不取代任何一邊', async () => {
    const { host, a } = await diverged();
    a.backend.quotaFor = CLOUD_BACKUP_KEY;
    expect(a.cloud.resolve('cloud')).toEqual({ ok: false, error: 'backup' });
    expect(a.cloud.resolve('local')).toEqual({ ok: false, error: 'backup' });
    expect(a.credits()).toBe(103);
    expect(host.save.revision).toBe(2);
    expect(a.cloud.state).toBe('choose');
  });

  it('其他裝置玩過、這台沒有新進度：自動載入並備份；任務中先等待', async () => {
    const host = account();
    const a = await realDevice(host);
    await a.start();
    a.earn(100);
    await a.pass(60_000);
    await until(() => host.save !== null);
    const b = await realDevice(host);
    await b.start();
    b.earn(20);
    await b.pass(60_000);
    await until(() => host.save.revision === 2);

    const again = await realDevice(host, a.backend);
    again.can.apply = false;
    await again.start();
    expect(again.credits()).toBe(100);
    again.can.apply = true;
    await again.pass(16);
    expect(again.credits()).toBe(120);
    expect(again.events).not.toContain('choose');
    expect(JSON.parse(again.cloud.latestBackup()!.backup.json).currencies.credits).toBe(100);
  });

  it('換了帳號：兩份不同的進度一定要選擇，不會把前一個帳號的進度送出去', async () => {
    const first = account();
    const a = await realDevice(first);
    await a.start();
    a.earn(100);
    await a.pass(60_000);
    await until(() => first.save !== null);

    const second = account();
    clock.t += 1000;
    const x = await realDevice(second);
    await x.start();
    x.earn(7);
    await x.pass(60_000);
    await until(() => second.save !== null);

    const shared = await realDevice(second, a.backend);
    await shared.start();
    expect(shared.cloud.state).toBe('choose');
    expect(shared.credits()).toBe(100);
    expect(await cloudCredits(second)).toBe(7);

    const empty = await realDevice(account(), a.backend);
    await empty.start();
    expect(empty.cloud.choice?.kind).toBe('upload');
  });

  it('訪客模式玩過之後登入：新進度要問過才上傳；沒有新進度時不打擾', async () => {
    const host = account();
    const a = await realDevice(host);
    await a.start();
    a.earn(100);
    await a.pass(60_000);
    await until(() => a.cloud.state === 'synced' && host.save !== null);
    const g = await realDevice(createPlatformHost({ manifest, scenario: 'guest' }), a.backend);
    await g.start();
    const back = await realDevice(host, a.backend);
    await back.start();
    expect(back.cloud.state).toBe('synced');

    const g2 = await realDevice(createPlatformHost({ manifest, scenario: 'guest' }), a.backend);
    await g2.start();
    g2.earn(9);
    const again = await realDevice(host, a.backend);
    await again.start();
    expect(again.cloud.state).toBe('choose');
    expect(await cloudCredits(host)).toBe(100);
  });

  it('離線玩過（平台不可用）之後連線：接著上傳，不用選擇', async () => {
    const host = account();
    const a = await realDevice(host);
    await a.start();
    a.earn(100);
    await a.pass(60_000);
    await until(() => a.cloud.state === 'synced' && host.save !== null);
    const off = device(createSdkClient({ embedded: true, load: () => Promise.reject(new Error('x')) }), a.backend);
    await off.start();
    off.earn(5);
    const back = await realDevice(host, a.backend);
    await back.start();
    await until(() => host.save.revision === 2);
    expect(await cloudCredits(host)).toBe(105);
  });

  it('匯入或刪除存檔後不直接蓋掉雲端', async () => {
    for (const act of ['import', 'delete'] as const) {
      const host = account();
      const a = await realDevice(host);
      await a.start();
      a.earn(100);
      await a.pass(60_000);
      await until(() => a.cloud.state === 'synced' && host.save !== null);
      if (act === 'delete') a.save.deleteSave();
      else {
        const other = worstSave();
        expect(a.save.importString(encodeSaveString(JSON.stringify(serializeSave(other, { savedAt: 1, gameVersion: 'x' })))).ok).toBe(true);
      }
      await a.pass(60_000);
      await until(() => a.cloud.state === 'choose');
      expect(await cloudCredits(host)).toBe(100);
      // 沒有選擇就重新開啟：仍然要選，不會自動把刪掉的進度載回來。
      const again = await realDevice(host, a.backend);
      await again.start();
      expect(again.cloud.state).toBe('choose');
      expect(again.cloud.resolve('cloud').ok).toBe(true);
      expect(again.credits()).toBe(100);
    }
  });

  it('雲端損毀：不碰本機、不自動覆蓋；玩家可以取代，原始資料有備份', async () => {
    const host = account();
    host.saveElsewhere({ codec: CLOUD_CODEC, z: 'AAAA' });
    const a = await realDevice(host);
    a.earn(30);
    await a.start();
    expect(a.cloud.choice).toMatchObject({ kind: 'corrupt', cloud: null });
    await a.pass(300_000);
    expect(host.save.revision).toBe(1);
    expect(a.credits()).toBe(30);
    expect(a.cloud.resolve('local').ok).toBe(true);
    await until(() => host.save.revision === 2);
    expect(await cloudCredits(host)).toBe(30);
    expect(a.cloud.backups()[0]!.json).toContain('AAAA');
    expect(a.cloud.latestBackup()).toBeNull();
  });

  it('雲端格式較新（平台拒絕或內容標示）：停止寫入，本機照常', async () => {
    const byHost = account();
    byHost.saveElsewhere({ format: 2 }, 2);
    const byData = account();
    byData.saveElsewhere({ codec: 'future', z: 'x' });
    for (const host of [byHost, byData]) {
      const a = await realDevice(host);
      a.earn(30);
      await a.start();
      expect(a.cloud.state).toBe('blocked');
      a.earn(1);
      await a.pass(600_000);
      expect(saves(host)).toEqual([]);
      expect(a.credits()).toBe(31);
    }
  });

  it('本機存檔在保護模式（較新版本）：不同步', async () => {
    const backend = new FakeBackend();
    backend.setItem(`shardwake:${SAVE_KEY}`, JSON.stringify({ format: 99 }));
    const host = account();
    const a = await realDevice(host, backend);
    await a.start();
    expect(a.cloud.state).toBe('off');
    expect(host.requests).toEqual([]);
  });

  it('節流：頻繁存檔每分鐘最多一次，檢查點最短 15 秒，沒有新進度不上傳', async () => {
    const host = account();
    const a = await realDevice(host);
    await a.start();
    a.earn(1);
    await a.pass(60_000);
    await until(() => host.save !== null);
    const n0 = saves(host).length;
    for (let i = 0; i < 60; i++) {
      a.earn(1, 'backpack');
      await a.pass(1000);
    }
    await settle();
    expect(saves(host).length - n0).toBe(1);
    const n1 = saves(host).length;
    for (let i = 0; i < 60; i++) {
      a.earn(1, 'mission');
      await a.pass(1000);
    }
    await settle();
    expect(saves(host).length - n1).toBeLessThanOrEqual(5);
    await a.pass(60_000);
    const n2 = saves(host).length;
    a.save.data.profile.playTime += 100;
    a.save.save('autosave');
    await a.pass(120_000);
    expect(saves(host).length).toBe(n2);
    expect(a.cloud.state).toBe('synced');
  });

  it('回應遺失：以同一個快照與 requestId 重試，revision 只增加一次', async () => {
    const host = createPlatformHost({ manifest, scenario: 'lost', now });
    const a = await realDevice(host);
    await a.start();
    a.earn(1);
    await a.pass(60_000);
    await until(() => host.save !== null);
    a.earn(1);
    await vi.advanceTimersByTimeAsync(15_000);
    await settle();
    expect(a.cloud.state).toBe('failed');
    expect(a.cloud.willRetry).toBe(true);
    await a.pass(PLATFORM_CONFIG.cloud.retryDelays[0]!);
    await until(() => a.cloud.state !== 'syncing' && a.cloud.state !== 'failed');
    const s = saves(host);
    expect(s).toHaveLength(2);
    expect(s[1]).toEqual(s[0]);
    expect(host.save.revision).toBe(1);
    await a.pass(60_000);
    await until(() => host.save.revision === 2);
    expect(await cloudCredits(host)).toBe(2);
  });

  it('回應遺失後頁面關閉：下次認得自己的上傳，不會誤報衝突', async () => {
    const host = createPlatformHost({ manifest, scenario: 'lost', now });
    const a = await realDevice(host);
    await a.start();
    a.earn(1);
    await a.pass(60_000);
    await until(() => host.save !== null);
    a.earn(1);
    const b = await realDevice(host, a.backend);
    await b.start();
    expect(b.events).not.toContain('choose');
    await until(() => host.save.revision === 2);
    expect(await cloudCredits(host)).toBe(2);
  });

  it('讀取失敗：不當成沒有存檔，依間隔重試，恢復後正常同步', async () => {
    const host = createPlatformHost({ manifest, scenario: 'fail', now });
    const a = await realDevice(host);
    a.earn(5);
    await a.start();
    expect(a.cloud.state).toBe('failed');
    await a.pass(1000);
    expect(host.requests).toHaveLength(1);
    for (const ms of PLATFORM_CONFIG.cloud.retryDelays) await a.pass(ms);
    expect(host.requests.length).toBe(1 + PLATFORM_CONFIG.cloud.retryDelays.length);
    expect(saves(host)).toEqual([]);
    host.scenario = 'account';
    a.cloud.retry();
    await settle();
    expect(a.cloud.choice?.kind).toBe('upload');
  });

  it('限流：至少等 rateLimitDelay 再重試', async () => {
    const host = createPlatformHost({ manifest, scenario: 'rate', now });
    const a = await realDevice(host);
    await a.start();
    await a.pass(PLATFORM_CONFIG.cloud.rateLimitDelay - 1);
    expect(host.requests).toHaveLength(1);
    await a.pass(1);
    expect(host.requests).toHaveLength(2);
  });

  it('中途登入失效或平台停止回應：停止或重試，本機進度不受影響', async () => {
    const host = account();
    const a = await realDevice(host);
    await a.start();
    a.earn(1);
    await a.pass(60_000);
    await until(() => host.save !== null);
    host.scenario = 'expired';
    a.earn(1);
    await a.pass(60_000);
    await until(() => a.cloud.state === 'signedOut');
    const n = host.requests.length;
    a.earn(1);
    await a.pass(600_000);
    a.cloud.retry();
    await settle();
    expect(host.requests).toHaveLength(n);
    expect(a.credits()).toBe(3);
    expect(a.save.status.kind).toBe('ok');

    const host2 = account();
    const b = await realDevice(host2);
    await b.start();
    host2.scenario = 'timeout';
    b.earn(1);
    await b.pass(60_000);
    await until(() => saves(host2).length === 1);
    await vi.advanceTimersByTimeAsync(15_000);
    await settle();
    expect(b.cloud.state).toBe('failed');
    expect(b.credits()).toBe(1);
  });

  it('超過平台上限：停止上傳並回報，不刪減本機資料', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    const host = account();
    const a = await realDevice(host);
    vi.stubGlobal('CompressionStream', undefined);
    await a.start();
    a.save.data.stash = Array.from({ length: 200 }, (_, i) => bigWeapon(i));
    a.save.save('mission');
    await a.pass(60_000);
    await until(() => a.cloud.state === 'tooLarge');
    expect(saves(host)).toEqual([]);
    expect(a.save.data.stash).toHaveLength(200);
    expect(cloudStatusText(a.cloud)).toMatch(/\d+ KiB 超過平台上限/);
    a.save.data.stash = a.save.data.stash.slice(0, 10);
    a.save.save('mission');
    await a.pass(60_000);
    await until(() => host.save !== null);
    expect(a.cloud.state).toBe('synced');
  });

  it('管理預覽：模擬讀寫但不顯示已同步，也不留下同步紀錄', async () => {
    const host = createPlatformHost({ manifest, scenario: 'preview', now });
    const a = await realDevice(host);
    await a.start();
    a.earn(1);
    await a.pass(60_000);
    a.earn(1);
    await a.pass(60_000);
    await until(() => saves(host).length >= 3);
    await settle();
    expect(a.cloud.state).toBe('preview');
    expect(host.save).toBeNull();
    expect(a.backend.getItem(`shardwake:${CLOUD_LINK_KEY}`)).toBeNull();
    // 連線後先模擬一次，之後每次節流到期再一次；revision 依序增加。
    expect(saves(host).map((s) => s.payload.revision)).toEqual([0, 1, 2]);
  });

  it('儲存不可用（localStorage 被封鎖）：登入後仍能從雲端載入與上傳', async () => {
    const host = account();
    const a = await realDevice(host);
    await a.start();
    a.earn(100);
    await a.pass(60_000);
    await until(() => host.save !== null);
    const mod = await loadRealSdk(host);
    const storage = new GameStorage({ backend: () => null });
    const save = new SaveSystem({ storage, now, weaponSlots: 5 });
    save.load();
    const cloud = new CloudSync({ client: createSdkClient({ embedded: true, load: () => Promise.resolve(mod) }), save, storage, now, canApply: () => true });
    await cloud.start();
    expect(save.data.currencies.credits).toBe(100);
    expect(cloud.state).toBe('synced');
  });

  it('摘要：等級、遊玩時間、最深層數、存檔時間、物品數', () => {
    const d = inspectSave(JSON.stringify(serializeSave(worstSave(), { savedAt: 123, gameVersion: 'x' })));
    expect(d.kind).toBe('ok');
    if (d.kind === 'ok') expect(d.summary).toMatchObject({ level: 50, deepest: 999, savedAt: 123, items: 270, hasProgress: true });
  });

  it('EventBus 的調參面板事件會讓成績不列入（接線用的事件名稱存在）', () => {
    const bus = new EventBus<{ 'debug:panel': { open: boolean } }>();
    const g = new RankGuard();
    bus.on('debug:panel', ({ open }) => open && g.block('調參面板'));
    bus.emit('debug:panel', { open: true });
    expect(g.reason).toBe('調參面板');
  });
});