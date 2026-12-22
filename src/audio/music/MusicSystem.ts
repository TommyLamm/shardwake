// 音樂系統（M5-06）：把遊戲狀態轉成音樂。只聽事件與唯讀狀態，不影響模擬；任何錯誤都只會關掉音樂。
// - 樂曲：標題 = 選單；Boss 戰 = Boss；錨點站；其他關卡依生態區（沒有就用晴空市區）。
// - 分層：encounter:intensity（M3-03）與敵人發現玩家／開火 → MusicDirector；Boss 換階段與狂暴 → 變奏。
// - 情境：暫停時壓低並悶住，時間減緩（M5-02）時悶住但速度不變——音樂是玩家的時間，不跟著世界變慢。
// - 側鏈：AudioEngine 播放音效時通知，依類別與音效 id 避讓。
// 每畫面更新（真實時間），暫停時分層狀態不推進。
import type { AudioEngine, Vec3Like } from '@/audio/AudioEngine';
import { InstrumentBank, type BankReport } from '@/audio/music/InstrumentBank';
import { MUSIC_CONFIG, type MusicConfig } from '@/audio/music/MusicConfig';
import { MusicDirector } from '@/audio/music/MusicDirector';
import { MusicPlayer } from '@/audio/music/MusicPlayer';
import { trackForBiome } from '@/audio/music/tracks';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents, GameMode } from '@/core/events';
import { SystemOrder, type FrameInfo, type GameSystem } from '@/core/Game';

export type MusicEngine = Pick<AudioEngine, 'context' | 'running' | 'bus' | 'audible' | 'onPlayed'>;

export interface MusicSystemOptions {
  bus: EventBus<GameEvents>;
  engine: MusicEngine;
  getMode: () => GameMode;
  /** 目前場景：錨點站，或關卡的生態區 id（沒有時 null）。載入中沒有關卡時回傳 null，維持目前的樂曲。每畫面呼叫，物件可以重複使用。 */
  getScene: () => Readonly<{ hub: boolean; biome: string | null }> | null;
  /** 時間倍率（1 = 正常；0 = 凍結，不算時間減緩）。 */
  getTimeScale?: () => number;
  /** 聽者位置（遠處的爆炸避讓較少）。 */
  getListener?: () => Readonly<Vec3Like>;
  config?: MusicConfig;
  seed?: number;
}

const gainOf = (db: number): number => Math.pow(10, db / 20);

export class MusicSystem implements GameSystem {
  readonly name = 'music';
  readonly order = SystemOrder.audio;
  readonly config: MusicConfig;
  readonly bank: InstrumentBank;
  readonly player: MusicPlayer;
  readonly director: MusicDirector;
  /** 試聽（調參面板）：指定樂曲與分層，null = 依遊戲狀態。 */
  preview: { track: string; layer: 'explore' | 'combat' | 'boss'; variant: number } | null = null;
  failed = false;
  private bossActive = false;
  private variant = 0;
  private combatGain = 0;
  private sceneTrack = trackForBiome(null);
  private readonly offs: (() => void)[] = [];

  constructor(private readonly o: MusicSystemOptions) {
    this.config = o.config ?? MUSIC_CONFIG;
    this.bank = new InstrumentBank(this.config.schedule.sampleRate);
    this.player = new MusicPlayer({ output: o.engine, bank: this.bank, config: this.config, ...(o.seed !== undefined ? { seed: o.seed } : {}) });
    this.director = new MusicDirector(this.config.layers);
    o.engine.onPlayed = (id, category, position) => this.onSound(id, category, position);
    this.subscribe();
  }

  /** 載入時預渲染樂器（分段讓出主執行緒）。 */
  prerender(): Promise<BankReport> {
    return this.bank.render(this.config.schedule.sliceMs);
  }

  private subscribe(): void {
    const on = <K extends keyof GameEvents>(name: K, fn: (p: GameEvents[K]) => void): void => void this.offs.push(this.o.bus.on(name, fn));
    on('encounter:intensity', (e) => this.director.setIntensity(e.intensity));
    on('encounter:end', () => this.director.setIntensity(0));
    on('enemy:alert', () => this.director.alert());
    on('enemy:fire', () => this.director.alert());
    on('boss:start', () => {
      this.bossActive = true;
      this.variant = 0;
    });
    // transition 的 phase 是剛打完的階段：轉換演出時就換成下一個變奏
    on('boss:phase', (e) => (this.variant = e.stage === 'transition' ? e.phase + 1 : e.phase));
    on('boss:enrage', () => (this.variant = Number.MAX_SAFE_INTEGER));
    on('boss:defeated', () => (this.bossActive = false));
    on('boss:end', () => (this.bossActive = false));
    on('level:unloaded', () => {
      this.reset();
      // 載入關卡會佔用主執行緒：先排好一段，音樂不中斷
      this.guard(() => this.player.tick(this.config.schedule.prefill));
    });
    on('game:mode', ({ to }) => {
      if (to === 'title') this.reset();
    });
  }

  private reset(): void {
    this.director.reset();
    this.bossActive = false;
    this.variant = 0;
  }

  private onSound(id: string, category: string, position: Readonly<Vec3Like> | undefined): void {
    if (this.failed) return;
    const c = this.config.duck;
    let db = c.sounds[id] ?? c.categories[category] ?? 0;
    if (db <= 0) return;
    const ear = position ? this.o.getListener?.() : undefined;
    if (ear && position) {
      const d = Math.hypot(position.x - ear.x, position.y - ear.y, position.z - ear.z);
      if (d > c.fullDistance) db *= c.fullDistance / d;
    }
    this.guard(() => this.player.duck(db));
  }

  private guard(fn: () => void): void {
    if (this.failed) return;
    try {
      fn();
    } catch (err) {
      this.failed = true;
      console.warn('[shardwake] 音樂發生錯誤，已關閉音樂', err);
      try {
        this.player.dispose();
      } catch {
        // 忽略
      }
    }
  }

  /** 目前應該播放的樂曲。 */
  desiredTrack(): string {
    if (this.preview) return this.preview.track;
    const mode = this.o.getMode();
    if (mode === 'boot' || mode === 'title') return 'menu';
    if (this.bossActive) return 'boss';
    const s = this.o.getScene();
    if (s) this.sceneTrack = s.hub ? 'hub' : trackForBiome(s.biome);
    return this.sceneTrack;
  }

  update(_dt: number, frame: Readonly<Pick<FrameInfo, 'realDt'>>): void {
    if (this.failed) return;
    const p = this.player;
    const mode = this.o.getMode();
    this.director.setBoss(this.bossActive);
    // 暫停時不推進：回來時仍是暫停前的分層
    if (mode === 'playing') this.director.update(frame.realDt);
    p.setEnabled(this.o.engine.audible('music'));
    p.setTrack(this.desiredTrack(), this.bossActive);
    this.applyLevels();
    const m = this.config.mood;
    const scale = this.o.getTimeScale?.() ?? 1;
    if (mode === 'paused' && !this.preview) p.setMood(gainOf(m.pausedDb), m.pausedCutoff);
    else if (mode === 'playing' && scale > 0 && scale < m.slowThreshold) p.setMood(gainOf(m.slowDb), m.slowCutoff);
    else p.setMood(1, m.openCutoff);
    this.guard(this.tick);
  }

  private readonly tick = (): void => this.player.tick();

  private applyLevels(): void {
    const c = this.config.layers;
    const pv = this.preview;
    if (pv) {
      this.player.setVariant(pv.variant);
      this.player.setLevels(pv.layer === 'boss' ? 0 : 1, pv.layer === 'combat' ? 1 : 0, 1);
      return;
    }
    this.player.setVariant(this.variant);
    const state = this.director.state;
    if (this.bossActive) this.player.setLevels(0, 0, 1);
    else if (state === 'combat') {
      // 每 0.25 s 一次的強度更新：變化夠大才改音量
      const g = gainOf(this.director.combatDb());
      if (Math.abs(g - this.combatGain) > 0.05) this.combatGain = g;
      this.player.setLevels(gainOf(c.exploreInCombatDb), this.combatGain, 0);
    } else {
      this.combatGain = 0;
      this.player.setLevels(gainOf(c.exploreDb), 0, 0);
    }
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.o.engine.onPlayed = null;
    this.player.dispose();
  }
}
