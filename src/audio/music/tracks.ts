// 樂曲（M5-06）：選單、錨點站、Boss 與各生態區。旋律、和弦與節奏都是為本作寫的。
// 生態區樂曲以生態區 id 查表（LevelData.biome）；查不到時退回 skyCity，所以可以先寫好還沒有登記的生態區。
// 新增生態區樂曲：在 BIOME_TRACKS 加一個同名的 TrackDef（格式見 MusicFormat.ts），不需要改播放程式。
import { compileTrack, type ChordDef, type CompiledTrack, type TrackDef } from '@/audio/music/MusicFormat';

const QUALITY = {
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  maj7: [0, 4, 7, 11],
  maj9: [0, 4, 11, 14],
  min7: [0, 3, 7, 10],
  min9: [0, 3, 10, 14],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  min: [0, 3, 7],
  maj: [0, 4, 7],
  five: [0, 7, 12],
} as const;

const ch = (root: number, q: keyof typeof QUALITY): ChordDef => ({ root, notes: QUALITY[q] });

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];

const HOLD = 'x---------------';
const TIE = '----------------';
const REST = '................';

// ── 選單：寬廣、緩慢，玻璃琴的琶音像漂過的碎晶 ──
const MENU: TrackDef = {
  id: 'menu',
  name: '碎晶航道',
  bpm: 76,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  bars: 16,
  key: 40, // E
  scale: LYDIAN,
  chords: [ch(0, 'maj9'), ch(0, 'maj9'), ch(2, 'add9'), ch(2, 'add9'), ch(-3, 'min9'), ch(-3, 'min9'), ch(-1, 'min7'), ch(2, 'sus4')],
  gainDb: 3,
  layers: {
    explore: [
      { instrument: 'padWarm', mode: 'chord', octave: 1, bars: [HOLD, TIE, HOLD, TIE, HOLD, TIE, HOLD, HOLD] },
      { instrument: 'padGlass', mode: 'tone', octave: 3, gainDb: -5, bars: ['2---------------', TIE, '3---------------', TIE, '2---------------', TIE, '1---------------', '2---------------'] },
      { instrument: 'bassDeep', mode: 'tone', bars: ['0---------------', '........0-------'] },
      { instrument: 'glass', mode: 'tone', octave: 2, gainDb: -3, pan: 1, bars: ['..4...2...5...3.', '..4...2...3.....'] },
      { instrument: 'glass', mode: 'tone', octave: 2, gainDb: -8, pan: -1, chance: 0.45, bars: ['.....5......6...', '....4.....7.....'] },
      {
        instrument: 'bell',
        mode: 'degree',
        octave: 2,
        gainDb: 1,
        bars: [
          '4-------....6---', '8-------7-------', '5-----------....', '....3---4---....', '2-------....4---', '6-------5-------', '1-----------....', REST,
          'b-------....9---', '8-------6-------', '7-----------....', '....5---6---8---', '9-----------....', '6-------4-------', '3-------1-------', '2-----------....',
        ],
      },
      { instrument: 'kickSoft', mode: 'hit', gainDb: -4, bars: ['x...............', '..........o.....'] },
      { instrument: 'shaker', mode: 'hit', gainDb: -3, bars: ['....x.......x..o'] },
    ],
  },
};

// ── 錨點站：安全、溫暖的休息處；電鋼琴慢慢走動，偶爾一聲鐘 ──
const HUB: TrackDef = {
  id: 'hub',
  name: '錨點',
  bpm: 84,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  bars: 16,
  key: 41, // F
  scale: MAJOR,
  chords: [ch(5, 'maj7'), ch(4, 'min7'), ch(2, 'min9'), ch(0, 'add9'), ch(5, 'maj9'), ch(-3, 'min7'), ch(2, 'min7'), ch(-5, 'sus4')],
  gainDb: 2,
  layers: {
    explore: [
      { instrument: 'padWarm', mode: 'chord', octave: 1, gainDb: -1, bars: [HOLD] },
      { instrument: 'bassDeep', mode: 'tone', bars: ['0-------....0---', '0-----------....'] },
      { instrument: 'keys', mode: 'tone', octave: 1, pan: -1, bars: ['0...2...3.....2.', '..1...3...2.....', '0...2.....4...3.', '..2...1.........'] },
      {
        instrument: 'keys',
        mode: 'degree',
        octave: 2,
        gainDb: 1,
        bars: [
          '....4-----5-6---', '4-------2-------', '....3-----1-2---', '4-----------....', '....6-----5-4---', '2-----4---5-----', '3-------1-------', REST,
          '....8-----7-9---', '6-------4-------', '....5-----4-3---', '2-----------....', '....4-----6-8---', '7-----5---4-----', '5-------3-------', '4-----------....',
        ],
      },
      { instrument: 'bell', mode: 'tone', octave: 3, gainDb: -5, pan: 1, chance: 0.35, bars: ['..............2.', '......3.........', '..........1.....', '....2...........'] },
      { instrument: 'wood', mode: 'hit', gainDb: -5, pan: 1, chance: 0.8, bars: ['......x.......o.', '......x....o....'] },
      { instrument: 'shaker', mode: 'hit', gainDb: -4, bars: ['..x...x...x...xo'] },
      { instrument: 'kickSoft', mode: 'hit', gainDb: -3, bars: ['x.........o.....'] },
    ],
  },
};

// ── 晴空市區：明亮、往前推進；交戰時改成四拍大鼓與十六分琶音 ──
const SKY_CITY: TrackDef = {
  id: 'skyCity',
  name: '晴空疾行',
  bpm: 108,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  bars: 16,
  key: 38, // D
  scale: MAJOR,
  chords: [ch(0, 'add9'), ch(0, 'add9'), ch(5, 'maj9'), ch(5, 'maj9'), ch(-3, 'min9'), ch(-5, 'add9'), ch(2, 'min7'), ch(5, 'add9')],
  layers: {
    explore: [
      { instrument: 'padWarm', mode: 'chord', octave: 1, bars: [HOLD, TIE, HOLD, TIE, HOLD, HOLD, HOLD, HOLD] },
      { instrument: 'bassDeep', mode: 'tone', bars: ['0-------....0---', '0-----..0-------'] },
      { instrument: 'pluck', mode: 'tone', octave: 2, gainDb: -4, pan: -1, bars: ['0..2..3...2..1..', '0..2..4...3..2..'] },
      { instrument: 'glass', mode: 'tone', octave: 2, gainDb: -5, pan: 1, chance: 0.5, bars: ['......5.......6.', '..4.......5.....'] },
      {
        instrument: 'bell',
        mode: 'degree',
        octave: 2,
        bars: [
          '4-------7---8---', '6---4-------....', '5-------4---1---', '2-----------....', '5-------7---9---', '8---6-------4---', '5-------8---7---', '5-----------....',
          '....7---8---9---', 'b-------9-------', '8---7---5-------', '....4---5---....', '7-----------8---', '6-------4-------', '3-------5-------', '2---1---0-------',
        ],
      },
      { instrument: 'kickSoft', mode: 'hit', gainDb: -2, bars: ['x.....o...x.....'] },
      { instrument: 'shaker', mode: 'hit', bars: ['o.x.o.x.o.x.o.xo'] },
    ],
    combat: [
      { instrument: 'kick', mode: 'hit', bars: ['x...x...x...x...', 'x...x...x...x.o.'] },
      { instrument: 'snare', mode: 'hit', bars: ['....x.......x...', '....x.......x..o'] },
      { instrument: 'hat', mode: 'hit', pan: 1, bars: ['x.oxx.oxx.oxx.ox'] },
      { instrument: 'hatOpen', mode: 'hit', gainDb: -1, pan: -1, bars: ['..x...x...x...x.'] },
      { instrument: 'bass', mode: 'tone', bars: ['0.00.0.00.00.0.0', '0.00.0.00.0.1.0.'] },
      { instrument: 'pluck', mode: 'tone', octave: 2, pan: 1, gainDb: -1, bars: ['0213021302130213', '0324032403240324'] },
      { instrument: 'stab', mode: 'chord', octave: 1, gainDb: -2, bars: ['x.....x.........', '..x.....x.......'] },
      { instrument: 'lead', mode: 'degree', octave: 2, gainDb: -3, bars: [REST, REST, REST, REST, '4---5---7-------', '6---5---4-------', '3---4---5---7---', '8-----------....'] },
    ],
  },
};

// ── 冷卻核心：冰冷通透；空曠的玻璃與滴答，交戰時是半拍小鼓與冷硬的脈衝 ──
const COOLANT_CORE: TrackDef = {
  id: 'coolantCore',
  name: '零度迴路',
  bpm: 96,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  bars: 16,
  key: 45, // A
  scale: DORIAN,
  chords: [ch(0, 'madd9'), ch(0, 'madd9'), ch(-2, 'add9'), ch(-2, 'add9'), ch(3, 'maj7'), ch(3, 'maj7'), ch(5, 'sus2'), ch(-5, 'min7')],
  gainDb: 2,
  layers: {
    explore: [
      { instrument: 'padGlass', mode: 'chord', octave: 1, gainDb: 2, bars: [HOLD, TIE, HOLD, TIE, HOLD, TIE, HOLD, HOLD] },
      { instrument: 'bassDeep', mode: 'tone', octave: -1, bars: ['0---------------', '....0-----------'] },
      { instrument: 'glass', mode: 'tone', octave: 2, gainDb: -1, pan: -1, bars: ['0....2....4....3', '....2....1....3.'] },
      { instrument: 'glass', mode: 'tone', octave: 2, gainDb: -7, pan: 1, chance: 0.5, bars: ['...0....2....4..', '..5....2....1...'] },
      {
        instrument: 'bell',
        mode: 'degree',
        octave: 2,
        gainDb: -1,
        bars: [
          '7-----------....', '....8---6-------', '4-----------....', REST, '6-------9-------', '8-----------....', '....7---4-------', '3---1-----------',
          '4-----------....', '....6---8-------', '9-----------....', REST, 'b-------9-------', '6-----------....', '....4---7-------', '8---6-----------',
        ],
      },
      { instrument: 'drip', mode: 'hit', pan: 1, chance: 0.6, bars: ['...x.........o..', '.......x........', '.x........x.....', '............x..o'] },
      { instrument: 'drip', mode: 'hit', pan: -1, gainDb: -4, chance: 0.5, bars: ['........x.......', '..o........x....'] },
    ],
    combat: [
      { instrument: 'kick', mode: 'hit', bars: ['x.....x.......x.', 'x.....x...x.....'] },
      { instrument: 'snare', mode: 'hit', bars: ['........x.......', '........x.....o.'] },
      { instrument: 'hat', mode: 'hit', pan: -1, bars: ['x.xxx.x.x.xxx.xx', 'x.x.x.xxx.x.xxxx'] },
      { instrument: 'drip', mode: 'hit', gainDb: 1, pan: 1, bars: ['....x.....x....x', '..x....x....x...'] },
      { instrument: 'bassGrit', mode: 'tone', octave: -1, bars: ['0..0..0...0..00.', '0..0..0...1..0..'] },
      { instrument: 'glass', mode: 'tone', octave: 2, pan: 1, gainDb: 1, bars: ['0.2.4.2.0.3.5.3.', '1.3.4.3.1.2.5.2.'] },
      { instrument: 'stab', mode: 'chord', octave: 1, gainDb: -4, bars: ['....x.......x...', '..x.......x.....'] },
      { instrument: 'lead', mode: 'degree', octave: 1, gainDb: -3, bars: ['7-------6---8---', '7-----------....', REST, REST, '9-------8---6---', '4-----------....', REST, REST] },
    ],
  },
};

// ── 熔爐工區：厚重、有節奏；鍛砧敲在反拍，交戰時全速運轉 ──
const FORGE_WORKS: TrackDef = {
  id: 'forgeWorks',
  name: '赤熱工序',
  bpm: 116,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  bars: 16,
  key: 36, // C
  scale: PHRYGIAN,
  chords: [ch(0, 'five'), ch(0, 'five'), ch(1, 'maj'), ch(0, 'five'), ch(-4, 'maj'), ch(-4, 'maj'), ch(-2, 'min'), ch(1, 'maj')],
  gainDb: 1,
  layers: {
    explore: [
      { instrument: 'padDark', mode: 'chord', octave: 1, bars: [HOLD, TIE, HOLD, HOLD, HOLD, TIE, HOLD, HOLD] },
      { instrument: 'bassDeep', mode: 'tone', bars: ['0-----0---------', '0-----------0---'] },
      { instrument: 'tom', mode: 'hit', gainDb: -2, bars: ['x.....x.........', 'x.....x...o.o...'] },
      { instrument: 'anvil', mode: 'hit', pan: 1, bars: ['............x...', '....o.......x...'] },
      { instrument: 'wood', mode: 'hit', pan: -1, gainDb: -2, chance: 0.85, bars: ['..x..x..x..x..x.'] },
      { instrument: 'brass', mode: 'degree', octave: 1, gainDb: -5, bars: ['0-------1---0---', TIE, '1-------3---1---', '0-----------....', '5-------4---5---', TIE, '6-------4-------', '1-----------....'] },
      { instrument: 'shaker', mode: 'hit', bars: ['x.o.x.o.x.o.x.oo'] },
    ],
    combat: [
      { instrument: 'kick', mode: 'hit', gainDb: 1, bars: ['x..x..x.x..x..x.', 'x..x..x.x...x.xx'] },
      { instrument: 'snare', mode: 'hit', bars: ['....X.......X...'] },
      { instrument: 'anvil', mode: 'hit', gainDb: 1, pan: -1, bars: ['..x.......x.....', '..x...o...x...o.'] },
      { instrument: 'tom', mode: 'hit', gainDb: -1, pan: 1, bars: ['................', '..........x.x.xx'] },
      { instrument: 'hat', mode: 'hit', bars: ['xoxoxoxoxoxoxoxo'] },
      { instrument: 'bassGrit', mode: 'tone', bars: ['00.00.0.00.00.1.', '00.00.0.0.1.0.1.'] },
      { instrument: 'stab', mode: 'chord', octave: 1, gainDb: -1, bars: ['x..x..x.........', '........x..x..x.'] },
      { instrument: 'lead', mode: 'degree', octave: 2, gainDb: -4, bars: [REST, REST, REST, REST, '7---5---4---5---', '4---3---1-------', '6---5---4---3---', '1-------0-------'] },
    ],
  },
};

// ── 穹頂花園：溫暖、有生氣；三拍子，撥弦與鐘像葉間的光點 ──
const D3 = 'x-----------';
const DOME_GARDEN: TrackDef = {
  id: 'domeGarden',
  name: '穹頂花信',
  bpm: 118,
  beatsPerBar: 3,
  stepsPerBeat: 4,
  bars: 16,
  key: 43, // G
  scale: MAJOR,
  chords: [ch(0, 'add9'), ch(-3, 'min7'), ch(5, 'maj7'), ch(-5, 'sus4'), ch(4, 'min7'), ch(5, 'maj9'), ch(2, 'min7'), ch(-5, 'maj')],
  gainDb: 1,
  layers: {
    explore: [
      { instrument: 'padWarm', mode: 'chord', octave: 1, gainDb: -1, bars: [D3] },
      { instrument: 'bassDeep', mode: 'tone', octave: 0, bars: ['0-------....', '0-----..0---'] },
      { instrument: 'keys', mode: 'tone', octave: 1, pan: -1, bars: ['....1...2...', '....2...3...'] },
      { instrument: 'pluck', mode: 'tone', octave: 2, gainDb: -4, pan: 1, bars: ['0.2.3.4.3.2.', '1.2.4.3.2.1.'] },
      {
        instrument: 'bell',
        mode: 'degree',
        octave: 2,
        gainDb: 1,
        bars: [
          '4---5---7---', '9-------7---', '5---4---....', '4-------....', '6---7---8---', '7-------5---', '3---5---4---', '1-------....',
          '7---8---9---', '7-------4---', '5---7---9---', '8-------....', 'b---9---8---', '7-------5---', '3---4---5---', '4-------....',
        ],
      },
      { instrument: 'wood', mode: 'hit', pan: 1, chance: 0.75, bars: ['..x...x..x..', '....x....x.o'] },
      { instrument: 'shaker', mode: 'hit', bars: ['o...x...x...', 'o...x...x.o.'] },
      { instrument: 'kickSoft', mode: 'hit', gainDb: -2, bars: ['x...........', 'x.......o...'] },
    ],
    combat: [
      { instrument: 'kick', mode: 'hit', bars: ['x.....x.....', 'x.....x...x.'] },
      { instrument: 'snare', mode: 'hit', gainDb: -1, bars: ['....x.......', '....x.....x.'] },
      { instrument: 'tom', mode: 'hit', gainDb: -2, pan: -1, bars: ['..x...x.x...', '..x...x.x.xx'] },
      { instrument: 'hat', mode: 'hit', pan: 1, bars: ['x.xxx.xxx.xx'] },
      { instrument: 'bass', mode: 'tone', bars: ['0.0.00.0.0.0', '0.0.00.0.1.0'] },
      { instrument: 'pluck', mode: 'tone', octave: 2, pan: -1, bars: ['021324021324', '132435132435'] },
      { instrument: 'stab', mode: 'chord', octave: 1, gainDb: -3, bars: ['x.....x.....'] },
      { instrument: 'lead', mode: 'degree', octave: 2, gainDb: -3, bars: ['4-------5---', '7-------....', '9---8---7---', '8-------....', '6-------7---', '5-------....', '5---4---3---', '4-------....'] },
    ],
  },
};

// ── Boss：每個階段一個變奏（0 迴廊、1 追獵、2 核心暴露、3 狂暴）──
const BOSS: TrackDef = {
  id: 'boss',
  name: '守門',
  bpm: 136,
  beatsPerBar: 4,
  stepsPerBeat: 4,
  bars: 8,
  key: 38, // D
  scale: MINOR,
  chords: [ch(0, 'min'), ch(0, 'min'), ch(-4, 'maj7'), ch(-4, 'maj7'), ch(5, 'min'), ch(5, 'min'), ch(-2, 'maj'), ch(-5, 'maj')],
  variants: [{ name: '迴廊' }, { name: '追獵', bpm: 140 }, { name: '核心暴露', transpose: 3, bpm: 140 }, { name: '狂暴', transpose: 3, bpm: 150 }],
  layers: {
    boss: [
      { instrument: 'padDark', mode: 'chord', octave: 1, gainDb: -1, bars: [HOLD, TIE, HOLD, TIE, HOLD, TIE, HOLD, HOLD] },
      { instrument: 'kick', mode: 'hit', gainDb: 1, variants: [0, 1], bars: ['x...x...x...x...', 'x...x...x...x.x.'] },
      { instrument: 'kick', mode: 'hit', gainDb: 1, variants: [2, 3], bars: ['x..x..x...x.x...', 'x..x..x...x.x.xx'] },
      { instrument: 'snare', mode: 'hit', bars: ['....X.......X...', '....X.......X..x'] },
      { instrument: 'tom', mode: 'hit', gainDb: -1, pan: -1, bars: [REST, '..........x.x.x.', REST, 'x.x.....x.x.xxxx'] },
      { instrument: 'hat', mode: 'hit', pan: 1, bars: ['x.x.x.x.x.x.x.x.'] },
      { instrument: 'hat', mode: 'hit', pan: -1, variants: [1, 3], bars: ['.x.x.x.x.x.x.x.x'] },
      { instrument: 'bassGrit', mode: 'tone', bars: ['0.0000.00.0000.0', '0.0000.00.00.101'] },
      { instrument: 'stab', mode: 'chord', octave: 1, gainDb: -1, variants: [0, 2], bars: ['x.....x.....x...', '..x.....x.......'] },
      { instrument: 'pluck', mode: 'tone', octave: 2, pan: 1, variants: [1, 3], bars: ['0123210301232103', '0214021402140214'] },
      { instrument: 'glass', mode: 'tone', octave: 2, pan: -1, variants: [2], bars: ['4.2.0.2.4.2.0.2.', '5.3.1.3.5.3.1.3.'] },
      { instrument: 'brass', mode: 'degree', octave: 1, variants: [0, 2], bars: ['0-------2-------', '1-------0-------', '5-----------....', '4-------2-------', '3-------5-------', '4-------3-------', '6-----------....', '4-----------....'] },
      { instrument: 'lead', mode: 'degree', octave: 2, gainDb: 1, variants: [1, 3], bars: ['7---4---2---4---', '8---7---4-------', '5---7---9-------', '8---7---5-------', '7---5---3---5---', '9---8---7-------', '8---6---5---6---', '4-----------....'] },
    ],
  },
};

/** 生態區 id → 樂曲。coolantCore、forgeWorks、domeGarden 的生態區在 M5-04 登記；這裡只有樂曲資料。 */
export const BIOME_TRACKS: Readonly<Record<string, TrackDef>> = {
  skyCity: SKY_CITY,
  coolantCore: COOLANT_CORE,
  forgeWorks: FORGE_WORKS,
  domeGarden: DOME_GARDEN,
};

export const DEFAULT_BIOME_TRACK = 'skyCity';

export const TRACKS: Readonly<Record<string, TrackDef>> = { menu: MENU, hub: HUB, boss: BOSS, ...BIOME_TRACKS };
export const TRACK_IDS = Object.keys(TRACKS);

/** 生態區的樂曲 id；沒有生態區或沒有對應的樂曲時退回晴空市區。 */
export function trackForBiome(biome: string | null | undefined): string {
  return biome && Object.hasOwn(BIOME_TRACKS, biome) ? biome : DEFAULT_BIOME_TRACK;
}

const cache = new Map<string, CompiledTrack>();

/** 編譯好的樂曲（快取）；未知的 id 退回晴空市區。 */
export function compiledTrack(id: string): CompiledTrack {
  const key = Object.hasOwn(TRACKS, id) ? id : DEFAULT_BIOME_TRACK;
  let c = cache.get(key);
  if (!c) {
    c = compileTrack(TRACKS[key]!);
    cache.set(key, c);
  }
  return c;
}
