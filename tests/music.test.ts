// M5-06 音樂：樂曲資料與查表、樂器、排程（無間隙、無重疊、卡住後接續）、分層與遲滯、換曲、Boss 變奏、側鏈、音量 0、
// 節點數上限、沒有音訊時的降級、亂數獨立、響度平衡、面板與設定頁。
import { describe, expect, it, vi } from 'vitest';
import { defaultAudioConfig } from '@/audio/AudioConfig';
import { AudioEngine } from '@/audio/AudioEngine';
import { InstrumentBank } from '@/audio/music/InstrumentBank';
import { INSTRUMENT_IDS, INSTRUMENTS, midiToHz, pickRoot, rateFor, renderInstrument, renderPad, type Instrument } from '@/audio/music/instruments';
import {
  defaultMusicConfig,
  MUSIC_DUCK_PANEL,
  MUSIC_LAYER_PANEL,
  MUSIC_MOOD_PANEL,
  MUSIC_SCHEDULE_PANEL,
  MUSIC_TRANSITION_PANEL,
  type MusicConfig,
} from '@/audio/music/MusicConfig';
import { MusicDirector } from '@/audio/music/MusicDirector';
import { compileTrack, validateTrack, type TrackDef } from '@/audio/music/MusicFormat';
import { MusicPlayer } from '@/audio/music/MusicPlayer';
import { MusicSystem, type MusicEngine } from '@/audio/music/MusicSystem';
import { BIOME_TRACKS, compiledTrack, trackForBiome, TRACKS } from '@/audio/music/tracks';
import { SOUND_DEFS } from '@/audio/SynthRecipes';
import { EventBus } from '@/core/EventBus';
import type { GameEvents, GameMode } from '@/core/events';
import { HIDDEN_SETTINGS, SETTINGS_PAGES } from '@/ui/menu/settingsPages';
import { asAudioContext, FakeAudioContext, FakeParam } from './helpers/fakeAudio';
import { asContext, FakeMusicContext, mixdown, MusicNode, type MusicSource, type TimelineParam } from './helpers/fakeMusicAudio';

const SR = 32000;
const bank = new InstrumentBank(SR);
bank.renderSync();

const dbOf = (x: number): number => 20 * Math.log10(x);
const rms = (d: Float32Array, a = 0, b = d.length): number => {
  let s = 0;
  for (let i = a; i < b; i++) s += d[i]! * d[i]!;
  return Math.sqrt(s / (b - a));
};

/** 每一步一個打擊音的測試樂曲：120 BPM、一步 0.125 s、一小節 2 s、循環 4 s。 */
const GRID: TrackDef = {
  id: 'grid', name: '格線', bpm: 120, beatsPerBar: 4, stepsPerBeat: 4, bars: 2, key: 48, scale: [0, 2, 4, 5, 7, 9, 11], chords: [{ root: 0, notes: [0, 4, 7] }],
  layers: {
    explore: [{ instrument: 'hat', mode: 'hit', bars: ['xxxxxxxxxxxxxxxx'] }],
    combat: [{ instrument: 'kick', mode: 'hit', bars: ['xxxxxxxxxxxxxxxx'] }],
  },
};
const PADS: TrackDef = { ...GRID, id: 'pads', layers: { explore: [{ instrument: 'padWarm', mode: 'chord', bars: ['x---------------'] }] } };
const PHASES: TrackDef = {
  ...GRID, id: 'phases', variants: [{ name: 'A' }, { name: 'B', bpm: 150, transpose: 3 }, { name: 'C' }],
  layers: { boss: [{ instrument: 'hat', mode: 'hit', bars: ['xxxxxxxxxxxxxxxx'] }, { instrument: 'padDark', mode: 'chord', bars: ['x---------------', '----------------'] }] },
};
const LOCAL: Record<string, ReturnType<typeof compileTrack>> = { grid: compileTrack(GRID), pads: compileTrack(PADS), phases: compileTrack(PHASES) };

function makePlayer(over: { config?: MusicConfig; seed?: number } = {}) {
  const ctx = new FakeMusicContext();
  const out = { context: asContext(ctx) as BaseAudioContext | null, running: true, bus: () => ctx.destination as unknown as AudioNode };
  const config = over.config ?? defaultMusicConfig();
  const player = new MusicPlayer({ output: out, bank, config, resolve: (id) => LOCAL[id] ?? compiledTrack(id), ...(over.seed !== undefined ? { seed: over.seed } : {}) });
  const run = (seconds: number, dt = 1 / 60): void => {
    const end = ctx.currentTime + seconds;
    while (ctx.currentTime < end - 1e-9) {
      player.tick();
      ctx.currentTime = Math.min(end, ctx.currentTime + dt);
    }
    player.tick();
  };
  const isInst = (s: MusicSource, len: number): boolean => s.buffer!.length === len;
  const lenOf = (id: 'hat' | 'kick'): number => renderInstrument(id, 36, SR).length;
  const lens = { hat: lenOf('hat'), kick: lenOf('kick') };
  const starts = (id: 'hat' | 'kick'): number[] => ctx.started.filter((s) => isInst(s, lens[id])).map((s) => s.startedAt);
  return { ctx, out, config, player, run, starts };
}

const gapsOf = (t: number[]): number[] => t.slice(1).map((x, i) => x - t[i]!);

describe('樂曲資料', () => {
  it('所有樂曲通過驗證；包含選單、錨點站、Boss 與四個生態區', () => {
    for (const [id, def] of Object.entries(TRACKS)) {
      expect(def.id).toBe(id);
      expect(validateTrack(def, INSTRUMENTS), id).toEqual([]);
    }
    expect(Object.keys(BIOME_TRACKS)).toEqual(['skyCity', 'coolantCore', 'forgeWorks', 'domeGarden']);
    for (const id of ['menu', 'hub', 'boss']) expect(TRACKS).toHaveProperty(id);
    for (const t of Object.values(BIOME_TRACKS)) {
      expect(t.layers.explore?.length).toBeGreaterThan(3);
      expect(t.layers.combat?.length).toBeGreaterThan(3);
    }
  });

  it('生態區查表：未知、空值與原型鏈上的名稱都退回晴空市區', () => {
    expect(trackForBiome('coolantCore')).toBe('coolantCore');
    for (const id of ['nope', '', null, undefined, 'toString', 'menu']) expect(trackForBiome(id)).toBe('skyCity');
    expect(compiledTrack('nope').def.id).toBe('skyCity');
  });

  it('驗證能抓到錯誤', () => {
    const bad = (over: Partial<TrackDef>): string => validateTrack({ ...GRID, ...over }, INSTRUMENTS).join();
    expect(bad({ bpm: 10 })).toMatch(/bpm/);
    expect(bad({ layers: {} })).toMatch(/沒有任何聲部/);
    expect(bad({ layers: { explore: [{ instrument: 'hat', mode: 'hit', bars: ['xx'] }] } })).toMatch(/長度/);
    expect(bad({ layers: { explore: [{ instrument: 'hat', mode: 'hit', bars: ['zzzzzzzzzzzzzzzz'] }] } })).toMatch(/不認識/);
    expect(bad({ layers: { explore: [{ instrument: 'kazoo' as 'hat', mode: 'hit', bars: ['xxxxxxxxxxxxxxxx'] }] } })).toMatch(/未知的樂器/);
  });

  it('編譯：和弦、和弦音、音階級數、延長、變奏的移調與速度', () => {
    const c = compileTrack({
      ...GRID,
      variants: [{ name: 'A' }, { name: 'B', transpose: 2, bpm: 60 }],
      layers: { explore: [{ instrument: 'keys', mode: 'chord', bars: ['x---------------', '--------........'] }, { instrument: 'keys', mode: 'tone', octave: 1, bars: ['....3...........'] }, { instrument: 'keys', mode: 'degree', bars: ['........7.......'] }] },
    });
    const L = c.variants[0]!.layers[0]!;
    expect(L[0]!.map((e) => e.midi)).toEqual([48, 52, 55]);
    expect(L[0]![0]!.steps).toBe(24);
    expect(L[4]![0]!.midi).toBe(48 + 12 + 12);
    expect(L[8]![0]!.midi).toBe(60);
    expect(c.variants[1]!.layers[0]![0]![0]!.midi).toBe(50);
    expect(c.variants[1]!.stepDur).toBeCloseTo(0.25);
  });
});

describe('樂器', () => {
  it('每個樣本都有聲音、不破音，總長與運算量有限；相同輸入得到相同樣本', () => {
    for (const id of INSTRUMENT_IDS) {
      for (const root of INSTRUMENTS[id].roots) {
        const d = renderInstrument(id, root, 16000);
        let peak = 0;
        for (const x of d) peak = Math.max(peak, Math.abs(x));
        expect(peak, id).toBeGreaterThan(0.5);
        expect(peak, id).toBeLessThan(0.75);
      }
    }
    expect(renderInstrument('snare', 36, 16000)).toEqual(renderInstrument('snare', 36, 16000));
    expect(bank.report!.bytes).toBeLessThan(16 * 1048576);
  });

  it('持續音首尾連續：接縫的差不大於樣本內相鄰樣本的最大差', () => {
    for (const id of ['padWarm', 'padGlass', 'padDark'] as const) {
      const d = renderPad(INSTRUMENTS[id], midiToHz(60), SR, 1);
      let max = 0;
      for (let i = 1; i < d.length; i++) max = Math.max(max, Math.abs(d[i]! - d[i - 1]!));
      expect(Math.abs(d[0]! - d[d.length - 1]!)).toBeLessThanOrEqual(max * 1.01);
    }
  });

  it('移調：挑最近的根音；打擊不移調', () => {
    const keys: Instrument = INSTRUMENTS.keys;
    expect(keys.roots[pickRoot(keys, 65)]).toBe(60);
    expect(rateFor(keys, 72, 1)).toBeCloseTo(2);
    expect(rateFor(INSTRUMENTS.kick, 90, 0)).toBe(1);
  });
});

describe('排程', () => {
  it('跨越多次循環沒有間隙也沒有重疊；不規則的畫面間隔也一樣；永遠不排在過去', () => {
    const { ctx, player, starts } = makePlayer();
    player.setTrack('grid');
    let k = 0;
    while (ctx.currentTime < 40) {
      player.tick();
      ctx.currentTime += [0.004, 0.016, 0.033, 0.12, 0.4][k++ % 5]!;
    }
    const t = starts('hat');
    expect(t.length).toBeGreaterThan(300);
    for (const g of gapsOf(t)) expect(g).toBeCloseTo(0.125, 9);
    expect(player.position().loops).toBeGreaterThan(8);
    expect(ctx.late).toEqual([]);
    expect(player.stats.skipped).toBe(0);
    // 沒有打開的分層不排音符
    expect(starts('kick')).toEqual([]);
  });

  it('循環點沒有斷音：持續音跨過循環點前後的響度與其他地方相同', () => {
    const { ctx, player, run } = makePlayer();
    player.setTrack('pads');
    run(14);
    const m = mixdown(ctx, 2, 13);
    const win = 1600; // 0.1 s
    const levels: number[] = [];
    for (let i = 0; i + win <= m.length; i += win) levels.push(rms(m, i, i + win));
    // 小節之間會重新起音；循環點（每 4 s）與一般小節線（每 2 s）的最低響度相近
    const at = (sec: number): number => Math.min(...levels.slice(Math.round((sec - 2) * 10) - 1, Math.round((sec - 2) * 10) + 6));
    expect(Math.min(...levels)).toBeGreaterThan(0.01);
    const loop = [4.06, 8.06].map(at);
    const bar = [6.06, 10.06].map(at);
    for (const x of loop) for (const y of bar) expect(Math.abs(dbOf(x / y))).toBeLessThan(4);
  });

  it('主執行緒卡住：略過錯過的步、不補播，之後仍在格線上；持續音接續', () => {
    const { ctx, player, run, starts } = makePlayer();
    player.setTrack('grid');
    run(3);
    const before = starts('hat').length;
    const t0 = starts('hat')[0]!;
    ctx.currentTime += 5;
    player.tick();
    expect(player.stats.skipped).toBeGreaterThan(20);
    expect(starts('hat').length - before).toBeLessThan(10);
    expect(ctx.late).toEqual([]);
    run(2);
    for (const t of starts('hat')) expect(Math.abs((t - t0) / 0.125 - Math.round((t - t0) / 0.125))).toBeLessThan(1e-6);

    const p = makePlayer();
    p.player.setTrack('pads');
    p.run(3);
    p.ctx.currentTime += 1.9; // 停在小節中間：這一小節的和弦已經錯過起音
    p.player.tick();
    const n = p.ctx.started.length;
    expect(p.ctx.started.slice(n - 3).some((s) => s.loop)).toBe(true);
    expect(p.ctx.late).toEqual([]);
  });

  it('載入關卡前可以先排好較長的一段', () => {
    const { ctx, player, run, starts } = makePlayer();
    player.setTrack('grid');
    run(1);
    player.tick(3);
    expect(Math.max(...starts('hat'))).toBeGreaterThan(ctx.currentTime + 2.8);
    for (const g of gapsOf(starts('hat'))) expect(g).toBeCloseTo(0.125, 9);
  });
});

describe('分層', () => {
  it('淡入從下一拍開始並補排已經排過的區間；淡出從下一小節開始，淡完才停；沒有重疊', () => {
    const { ctx, config, player, run, starts } = makePlayer();
    player.setTrack('grid');
    run(4.3);
    const origin = starts('hat')[0]!;
    const on = ctx.currentTime;
    player.setLevels(0.6, 1, 0);
    player.tick();
    const first = starts('kick')[0]!;
    expect(first).toBeGreaterThan(on);
    expect(first - on).toBeLessThan(0.55); // 一拍 0.5 s
    expect(Math.abs((first - origin) / 0.5 - Math.round((first - origin) / 0.5))).toBeLessThan(1e-6);
    run(5);
    for (const g of gapsOf(starts('kick'))) expect(g).toBeCloseTo(0.125, 9);
    for (const g of gapsOf(starts('hat'))) expect(g).toBeCloseTo(0.125, 9);
    const off = ctx.currentTime;
    player.setLevels(1, 0, 0);
    run(12);
    const last = Math.max(...starts('kick'));
    // 下一小節（≤ 2 s）+ 淡出時間
    expect(last).toBeGreaterThan(off + config.layers.fadeOut);
    expect(last).toBeLessThan(off + 2.1 + config.layers.fadeOut * 1.5 + 0.2);
    // 淡出途中再打開：不重複排
    player.setLevels(1, 1, 0);
    run(1);
    player.setLevels(1, 0, 0);
    run(1);
    player.setLevels(1, 1, 0);
    run(4);
    const again = starts('kick').filter((t) => t > last);
    expect(new Set(again.map((t) => t.toFixed(4))).size).toBe(again.length);
  });

  it('遲滯：在兩個門檻之間來回不切換；離開要持續平靜一段時間', () => {
    const c = defaultMusicConfig().layers;
    const d = new MusicDirector(c);
    d.setIntensity(c.enter - 0.02);
    d.update(1);
    expect(d.state).toBe('explore');
    d.setIntensity(c.enter);
    expect(d.update(0.1)).toBe(true);
    expect(d.state).toBe('combat');
    let changes = 0;
    for (let i = 0; i < 600; i++) {
      d.setIntensity(i % 2 ? c.exit + 0.01 : c.enter + 0.01);
      if (d.update(0.1)) changes++;
    }
    expect(changes).toBe(0);
    // 平靜被打斷就重新計時
    d.setIntensity(0);
    d.update(c.exitDelay - 0.5);
    d.setIntensity(c.exit + 0.02);
    d.update(0.1);
    d.setIntensity(0);
    d.update(c.exitDelay - 0.5);
    expect(d.state).toBe('combat');
    d.update(0.6);
    expect(d.state).toBe('explore');
    d.setIntensity(Number.NaN);
    d.update(0.1);
    expect(d.intensity).toBe(0);
  });

  it('遭遇戰以外的敵人：發現玩家後維持一段交戰；強度越高交戰層越大聲', () => {
    const c = defaultMusicConfig().layers;
    const d = new MusicDirector(c);
    d.alert();
    d.update(0.1);
    expect(d.state).toBe('combat');
    for (let t = 0; t < c.skirmishHold + c.exitDelay + 1; t += 0.1) d.update(0.1);
    expect(d.state).toBe('explore');
    d.setIntensity(0.2);
    d.update(0.1);
    const quiet = d.combatDb();
    d.setIntensity(1);
    d.update(0.1);
    expect(quiet).toBeLessThan(-3);
    expect(d.combatDb()).toBeCloseTo(0);
  });
});

describe('換曲與變奏', () => {
  it('換曲對齊小節；緊急換曲（Boss）對齊下一拍；舊曲淡完後不再排程', () => {
    for (const urgent of [false, true]) {
      const { ctx, player, run, starts } = makePlayer();
      player.setTrack('grid');
      run(4.3);
      const origin = starts('hat')[0]!;
      const now = ctx.currentTime;
      player.setTrack('pads', urgent);
      const n = ctx.started.length;
      run(0.02);
      const at = ctx.started.slice(n).find((s) => s.loop)?.startedAt ?? Number.NaN;
      run(3);
      const begin = Number.isNaN(at) ? ctx.started.find((s) => s.loop)!.startedAt : at;
      const unit = urgent ? 0.5 : 2;
      expect(Math.abs((begin - origin) / unit - Math.round((begin - origin) / unit))).toBeLessThan(1e-6);
      expect(begin - now).toBeLessThan(unit + 0.1 + (urgent ? 0.5 : 0));
      expect(player.trackId).toBe('pads');
      run(4);
      expect(Math.max(...starts('hat'))).toBeLessThan(begin + 1.8 * 1.5 + 0.13);
      expect(player.stats.transitions).toBe(1);
    }
  });

  it('連續快速換曲：只留下最後一首，沒有例外也不洩漏', () => {
    const { ctx, player, run } = makePlayer();
    const ids = ['menu', 'hub', 'grid', 'boss', 'skyCity', 'grid'];
    for (let i = 0; i < 40; i++) {
      player.setTrack(ids[i % ids.length]!, i % 3 === 0);
      run(0.17);
    }
    player.setTrack('hub');
    run(12);
    expect(player.trackId).toBe('hub');
    expect(ctx.late).toEqual([]);
    expect(player.stats.voices).toBeLessThan(40);
    player.setTrack(null);
    run(12);
    expect(player.playing).toBe(false);
    expect(player.stats.voices).toBe(0);
  });

  it('變奏在小節線切換、換速度與調性，仍無間隙；舊調性的持續音在切換點收掉', () => {
    const { ctx, player, run, starts } = makePlayer();
    player.setTrack('phases');
    player.setLevels(0, 0, 1);
    run(1);
    const origin = starts('hat')[0]!;
    // 持續音橫跨兩小節，變奏在中間的小節線切換
    player.setVariant(1);
    run(6);
    expect(player.variantName).toBe('B');
    const g = gapsOf(starts('hat'));
    const k = g.findIndex((x) => Math.abs(x - 0.1) < 1e-6);
    expect(k).toBeGreaterThan(0);
    for (const x of g.slice(0, k)) expect(x).toBeCloseTo(0.125, 9);
    for (const x of g.slice(k)) expect(x).toBeCloseTo(0.1, 9);
    const at = starts('hat')[k]!;
    expect(Math.abs((at - origin) / 2 - Math.round((at - origin) / 2))).toBeLessThan(1e-6);
    for (const s of ctx.started) if (s.loop && s.startedAt < at - 0.01) expect(s.stoppedAt).toBeLessThanOrEqual(at + 0.31);
    player.setVariant(99);
    run(4);
    expect(player.variantName).toBe('C');
  });
});

describe('側鏈', () => {
  const duckParam = (ctx: FakeMusicContext): TimelineParam => {
    const path = ctx.started[0]!.path;
    // … → 低通 → 情境 → 避讓 → 匯流排
    return (path[path.length - 2] as unknown as { gain: TimelineParam }).gain;
  };

  it('爆炸時壓低再恢復；較弱的避讓不蓋過較強的；連續觸發不會無限累加', () => {
    const { ctx, config, player, run } = makePlayer();
    player.duck(6); // 還沒開始：忽略
    player.setTrack('grid');
    run(1);
    const p = duckParam(ctx);
    const t = ctx.currentTime;
    player.duck(6);
    expect(p.at(t + 0.1)).toBeLessThan(0.55);
    expect(p.at(t + 2)).toBeGreaterThan(0.98);
    player.duck(2);
    expect(p.at(t + 0.1)).toBeLessThan(0.55);
    // 保持時間剛過、正在恢復時，較弱的避讓也不能讓音樂更快變大聲
    run(0.16);
    player.duck(2);
    expect(p.at(ctx.currentTime + 0.05)).toBeLessThan(0.7);
    player.duck(100);
    expect(dbOf(p.at(ctx.currentTime + 0.14))).toBeGreaterThan(-config.duck.maxDb - 0.1);
    for (let i = 0; i < 600; i++) {
      player.duck(6);
      run(1 / 60);
    }
    expect(player.stats.ducks).toBeLessThan(150);
    const end = ctx.currentTime;
    expect(p.at(end)).toBeLessThan(0.6);
    expect(p.at(end + 2)).toBeGreaterThan(0.98);
  });

  it('設定裡的音效 id 與類別都存在；開火與腳步不避讓', () => {
    const c = defaultMusicConfig().duck;
    for (const id of Object.keys(c.sounds)) expect(SOUND_DEFS, id).toHaveProperty([id]);
    const cats = defaultAudioConfig().voices.categories;
    for (const k of Object.keys(c.categories)) expect(cats).toHaveProperty([k]);
    for (const k of ['weapon', 'footstep', 'movement', 'ui']) expect(c.categories[k]).toBeUndefined();
  });
});

describe('資源', () => {
  it('音量 0：停止並釋放所有音、不再排程；恢復後重新開始', () => {
    const { ctx, player, run } = makePlayer();
    player.setTrack('skyCity');
    player.setLevels(1, 1, 0);
    run(5);
    player.setEnabled(false);
    const n = ctx.started.length;
    run(0.2);
    expect(player.stats.voices).toBe(0);
    run(10);
    expect(ctx.started.length).toBe(n);
    player.setEnabled(true);
    run(2);
    expect(player.trackId).toBe('skyCity');
    expect(ctx.started.length).toBeGreaterThan(n);
    expect(ctx.late).toEqual([]);
  });

  it('長時間播放（30 分鐘，含換曲與分層切換）：節點數有上限、播完的都斷開、不丟音', () => {
    const { ctx, config, player } = makePlayer();
    const ids = Object.keys(TRACKS);
    let peakLive = 0;
    let step = 0;
    const live: MusicSource[] = [];
    let seen = 0;
    while (ctx.currentTime < 1800) {
      if (step % 900 === 0) player.setTrack(ids[(step / 900) % ids.length]!, step % 1800 === 0);
      if (step % 200 === 0) player.setLevels(1, step % 400 === 0 ? 1 : 0, 1);
      player.tick();
      for (; seen < ctx.started.length; seen++) live.push(ctx.started[seen]!);
      for (let i = live.length - 1; i >= 0; i--) if (live[i]!.disconnected) live.splice(i, 1);
      peakLive = Math.max(peakLive, live.length);
      ctx.currentTime += 0.05;
      step++;
    }
    expect(player.stats.notes).toBeGreaterThan(15000);
    expect(peakLive).toBeLessThanOrEqual(config.schedule.maxVoices);
    expect(live.length).toBe(player.stats.voices);
    expect(player.stats.peakNodes).toBeLessThanOrEqual(config.schedule.maxVoices * 2 + 40);
    // 除了每個音的兩個節點，沒有其他節點持續增加
    expect(ctx.created - player.stats.notes * 2).toBeLessThanOrEqual(40);
    expect(player.stats.dropped / player.stats.notes).toBeLessThan(0.01);
    expect(ctx.late).toEqual([]);
    // 排程本身（主執行緒）遠低於 3%
    expect(player.stats.tickTotalMs / 1800 / 10).toBeLessThan(1);
  });

  it('音符上限：超過時丟棄新的音，不會無限增加', () => {
    const config = defaultMusicConfig();
    config.schedule.maxVoices = 10;
    const { player, run } = makePlayer({ config });
    player.setTrack('boss');
    player.setLevels(0, 0, 1);
    run(10);
    expect(player.stats.peakVoices).toBeLessThanOrEqual(10);
    expect(player.stats.dropped).toBeGreaterThan(0);
  });

  it('context 被中斷：不排程；恢復後接續同一條格線', () => {
    const { ctx, out, player, run, starts } = makePlayer();
    player.setTrack('grid');
    run(2);
    const n = ctx.started.length;
    out.running = false;
    for (let i = 0; i < 100; i++) player.tick();
    player.duck(6);
    expect(ctx.started.length).toBe(n);
    out.running = true;
    run(3);
    for (const g of gapsOf(starts('hat'))) expect(g).toBeCloseTo(0.125, 9);
  });

  it('亂數：同種子得到同樣的演奏，不使用 Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    const play = (seed: number): number[] => {
      const { ctx, player, run } = makePlayer({ seed });
      player.setTrack('menu');
      run(20);
      return ctx.started.map((s) => Math.round(s.envelope.at(s.startedAt + 0.6) * 1e6));
    };
    const a = play(5);
    expect(play(5)).toEqual(a);
    expect(play(6)).not.toEqual(a);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('響度平衡', () => {
  it('各樂曲的交戰與 Boss 響度相近、探索較小聲；經過預設匯流排後離滿刻度很遠', () => {
    const measure = (track: string, levels: [number, number, number], variant = 0): { rmsDb: number; peakDb: number } => {
      const { ctx, player, run } = makePlayer();
      player.setVariant(variant);
      player.setTrack(track);
      player.setLevels(...levels);
      run(14, 0.05);
      const m = mixdown(ctx, 1, 14);
      let peak = 0;
      for (const x of m) peak = Math.max(peak, Math.abs(x));
      return { rmsDb: dbOf(rms(m)), peakDb: dbOf(peak) };
    };
    const c = defaultMusicConfig().layers;
    const g = (db: number): number => Math.pow(10, db / 20);
    const loud = [
      ...Object.keys(BIOME_TRACKS).map((id) => measure(id, [g(c.exploreInCombatDb), 1, 0])),
      ...[0, 1, 2, 3].map((v) => measure('boss', [0, 0, 1], v)),
    ];
    const calm = ['menu', 'hub', ...Object.keys(BIOME_TRACKS)].map((id) => measure(id, [g(c.exploreDb), 0, 0]));
    const spread = (x: { rmsDb: number }[]): number => Math.max(...x.map((y) => y.rmsDb)) - Math.min(...x.map((y) => y.rmsDb));
    expect(spread(loud)).toBeLessThan(4);
    expect(spread(calm)).toBeLessThan(5);
    const mean = (x: { rmsDb: number }[]): number => x.reduce((s, y) => s + y.rmsDb, 0) / x.length;
    expect(mean(loud) - mean(calm)).toBeGreaterThan(1.5);
    // 音樂匯流排 -6 dB、預設音樂音量 70%（-6.2 dB）
    const bus = defaultAudioConfig().mix.musicDb + dbOf(0.7 * 0.7);
    for (const x of [...loud, ...calm]) expect(x.peakDb + bus).toBeLessThan(-6);
  });
});

// ── 系統 ─────────────────────────────────────────────────

/** AudioEngine 的假 context 加上低通濾波。 */
class EngineContext extends FakeAudioContext {
  createBiquadFilter(): MusicNode & { frequency: FakeParam; Q: FakeParam; type: string } {
    return Object.assign(new MusicNode('filter'), { frequency: new FakeParam(350), Q: new FakeParam(1), type: 'lowpass' });
  }
}

function makeSystem() {
  const ctx = new FakeMusicContext();
  const bus = new EventBus<GameEvents>();
  const state = { mode: 'playing' as GameMode, scene: { hub: false, biome: 'skyCity' as string | null } as { hub: boolean; biome: string | null } | null, scale: 1, audible: true };
  const engine: MusicEngine = {
    context: asContext(ctx),
    running: true,
    bus: () => ctx.destination as unknown as GainNode,
    audible: () => state.audible,
    onPlayed: null,
  };
  const sys = new MusicSystem({ bus, engine, getMode: () => state.mode, getScene: () => state.scene, getTimeScale: () => state.scale, getListener: () => ({ x: 0, y: 0, z: 0 }), config: defaultMusicConfig() });
  sys.bank.renderSync();
  const run = (seconds: number, dt = 1 / 30): void => {
    for (let t = 0; t < seconds; t += dt) {
      sys.update(dt, { realDt: dt });
      ctx.currentTime += dt;
    }
  };
  return { ctx, bus, state, engine, sys, run };
}

const pos = { x: 0, y: 0, z: 0 };

describe('MusicSystem', () => {
  it('依模式與場景選曲：標題、錨點站、生態區、未知生態區；載入中維持原曲', () => {
    const { state, sys } = makeSystem();
    state.mode = 'title';
    expect(sys.desiredTrack()).toBe('menu');
    state.mode = 'playing';
    state.scene = { hub: true, biome: null };
    expect(sys.desiredTrack()).toBe('hub');
    state.scene = null;
    expect(sys.desiredTrack()).toBe('hub');
    state.scene = { hub: false, biome: 'forgeWorks' };
    expect(sys.desiredTrack()).toBe('forgeWorks');
    state.scene = { hub: false, biome: 'someFutureBiome' };
    expect(sys.desiredTrack()).toBe('skyCity');
    state.mode = 'paused';
    expect(sys.desiredTrack()).toBe('skyCity');
  });

  it('遭遇戰強度 → 交戰層；結束後回到探索；暫停時不推進', () => {
    const { bus, state, sys, run } = makeSystem();
    run(3);
    expect(sys.player.position().levels[1]).toBe(0);
    bus.emit('encounter:intensity', { intensity: 0.6, pressure: 5, cap: 10, phase: 'build' });
    run(1);
    expect(sys.player.position().levels[1]).toBeGreaterThan(0.5);
    run(10);
    bus.emit('encounter:end', { id: 'x', result: 'cleared', time: 10, kills: 5, elites: 0 });
    state.mode = 'paused';
    run(20);
    expect(sys.director.state).toBe('combat');
    state.mode = 'playing';
    run(5);
    expect(sys.director.state).toBe('explore');
    expect(sys.player.position().levels[1]).toBe(0);
  });

  it('Boss：開始換曲、換階段與狂暴變奏、擊敗後回到生態區；離開關卡時重設', () => {
    const { bus, sys, run } = makeSystem();
    run(2);
    bus.emit('boss:start', { id: 'g', name: 'G', difficulty: 0, attempt: 1 });
    run(2);
    expect(sys.player.trackId).toBe('boss');
    const names = [sys.player.variantName];
    const phase = (n: number, stage: 'transition' | 'start'): void => {
      bus.emit('boss:phase', { id: 'g', phase: n, name: '', stage, position: pos });
      run(3);
      names.push(sys.player.variantName);
    };
    phase(0, 'start');
    phase(0, 'transition');
    phase(1, 'start');
    phase(1, 'transition');
    bus.emit('boss:enrage', { id: 'g', position: pos });
    run(3);
    names.push(sys.player.variantName);
    expect(names).toEqual(['迴廊', '迴廊', '追獵', '追獵', '核心暴露', '狂暴']);
    bus.emit('boss:defeated', { id: 'g', time: 100, position: pos });
    run(4);
    expect(sys.player.trackId).toBe('skyCity');
    bus.emit('boss:start', { id: 'g', name: 'G', difficulty: 0, attempt: 2 });
    run(2);
    expect(sys.player.variantName).toBe('迴廊');
    bus.emit('level:unloaded', { id: 'x' });
    run(4);
    expect(sys.player.trackId).toBe('skyCity');
  });

  it('暫停與時間減緩：低通悶住；凍結（0）不算；速度不變', () => {
    const { ctx, state, sys, run } = makeSystem();
    const c = sys.config.mood;
    run(2);
    const filter = ctx.started[0]!.path.find((n) => n.kind === 'filter') as unknown as { frequency: TimelineParam };
    const f = (): number => filter.frequency.at(ctx.currentTime);
    expect(f()).toBeCloseTo(c.openCutoff, -1);
    state.scale = 0.3;
    run(1.5);
    expect(f()).toBeCloseTo(c.slowCutoff, -2);
    expect(sys.player.position().bpm).toBe(108);
    state.scale = 0;
    run(1.5);
    expect(f()).toBeCloseTo(c.openCutoff, -2);
    state.scale = 1;
    state.mode = 'paused';
    run(1.5);
    expect(f()).toBeCloseTo(c.pausedCutoff, -2);
  });

  it('側鏈：爆炸依距離避讓，腳步不避讓；靜音時停止', () => {
    const { ctx, state, engine, sys, run } = makeSystem();
    run(1);
    engine.onPlayed!('step.metal', 'footstep', undefined);
    expect(sys.player.stats.ducks).toBe(0);
    engine.onPlayed!('explosion', 'explosion', { x: 60, y: 0, z: 0 });
    expect(sys.player.duckLevel()).toBeCloseTo(1.5);
    engine.onPlayed!('explosion', 'explosion', { x: 5, y: 0, z: 0 });
    expect(sys.player.duckLevel()).toBeCloseTo(6);
    state.audible = false;
    run(0.5);
    const n = ctx.started.length;
    run(5);
    expect(ctx.started.length).toBe(n);
    expect(sys.player.stats.voices).toBe(0);
  });

  it('接上真正的 AudioEngine：解鎖前、隱藏時、靜音時不排程；音量 0 停止；音效不受影響', () => {
    const ctx = new EngineContext();
    const engine = new AudioEngine({ config: defaultAudioConfig(), createContext: () => asAudioContext(ctx), log: () => {} });
    engine.prerenderSync();
    const sys = new MusicSystem({ bus: new EventBus<GameEvents>(), engine, getMode: () => 'playing', getScene: () => ({ hub: true, biome: null }), config: defaultMusicConfig() });
    sys.bank.renderSync();
    const run = (seconds: number): void => {
      for (let t = 0; t < seconds; t += 1 / 30) {
        sys.update(1 / 30, { realDt: 1 / 30 });
        ctx.currentTime += 1 / 30;
      }
    };
    run(1);
    expect(sys.player.playing).toBe(false);
    engine.unlock();
    run(2);
    expect(sys.player.trackId).toBe('hub');
    expect(sys.player.stats.notes).toBeGreaterThan(3);
    engine.setHidden(true);
    let n = sys.player.stats.notes;
    run(2);
    expect(sys.player.stats.notes).toBe(n);
    engine.setHidden(false);
    ctx.currentTime += 1;
    run(1);
    expect(sys.player.stats.notes).toBeGreaterThan(n);
    expect(engine.play('explosion')).toBe(true);
    expect(sys.player.stats.ducks).toBe(1);
    for (const v of [{ music: 0 }, { music: 1, master: 0 }]) {
      engine.setVolumes(v);
      run(0.5);
      n = sys.player.stats.notes;
      run(3);
      expect(sys.player.stats.notes).toBe(n);
      expect(sys.player.playing).toBe(false);
    }
    expect(sys.failed).toBe(false);
    sys.dispose();
    expect(engine.onPlayed).toBeNull();
  });

  it('音樂出錯或沒有音訊時：只關掉音樂，不丟例外，音效照常', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // 沒有 createBiquadFilter 的 context
    const ctx = new FakeAudioContext();
    const engine = new AudioEngine({ config: defaultAudioConfig(), createContext: () => asAudioContext(ctx), log: () => {} });
    engine.prerenderSync();
    const bus = new EventBus<GameEvents>();
    const make = (e: AudioEngine): MusicSystem => new MusicSystem({ bus, engine: e, getMode: () => 'playing', getScene: () => null, config: defaultMusicConfig() });
    const sys = make(engine);
    engine.unlock();
    expect(() => sys.update(0.016, { realDt: 0.016 })).not.toThrow();
    expect(sys.failed).toBe(true);
    expect(engine.play('explosion')).toBe(true);
    const none = new AudioEngine({ config: defaultAudioConfig(), createContext: () => null, log: () => {} });
    const silent = make(none);
    none.unlock();
    expect(() => silent.update(0.016, { realDt: 0.016 })).not.toThrow();
    expect(silent.failed).toBe(false);
    expect(silent.player.playing).toBe(false);
    warn.mockRestore();
  });
});

describe('面板與設定', () => {
  it('面板涵蓋所有數值；設定頁顯示音樂音量', () => {
    const c = defaultMusicConfig();
    for (const k of Object.keys(c.schedule)) expect(MUSIC_SCHEDULE_PANEL).toHaveProperty(k);
    for (const k of Object.keys(c.layers)) expect(MUSIC_LAYER_PANEL).toHaveProperty(k);
    for (const k of Object.keys(c.transition)) expect(MUSIC_TRANSITION_PANEL).toHaveProperty(k);
    for (const k of Object.keys(c.mood)) expect(MUSIC_MOOD_PANEL).toHaveProperty(k);
    for (const k of Object.keys(c.duck)) if (k !== 'categories' && k !== 'sounds') expect(MUSIC_DUCK_PANEL).toHaveProperty(k);
    expect(SETTINGS_PAGES.find((p) => p.id === 'audio')!.items.map((i) => i.key)).toContain('musicVolume');
    expect(HIDDEN_SETTINGS).not.toContain('musicVolume');
  });
});
