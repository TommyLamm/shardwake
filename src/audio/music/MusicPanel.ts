// 調參面板「音樂」（M5-06）：排程、分層、轉場、側鏈、情境的數值，監看（節點數、排程耗時），試聽任一樂曲與離線量測。
import {
  MUSIC_DUCK_PANEL,
  MUSIC_LAYER_PANEL,
  MUSIC_MOOD_PANEL,
  MUSIC_SCHEDULE_PANEL,
  MUSIC_TRANSITION_PANEL,
} from '@/audio/music/MusicConfig';
import { renderMusic } from '@/audio/music/musicDiagnostics';
import type { MusicSystem } from '@/audio/music/MusicSystem';
import { TRACKS } from '@/audio/music/tracks';
import { SystemOrder, type GameSystem } from '@/core/Game';
import type { DebugPanel, ParamSpec } from '@/debug/DebugPanel';

export function bindMusicPanel(opts: { panel: DebugPanel; music: MusicSystem }): GameSystem {
  const { panel, music } = opts;
  const c = music.config;
  panel.bindConfig('音樂/排程', c.schedule, MUSIC_SCHEDULE_PANEL);
  panel.bindConfig('音樂/分層', c.layers, MUSIC_LAYER_PANEL);
  panel.bindConfig('音樂/轉場', c.transition, MUSIC_TRANSITION_PANEL);
  panel.bindConfig('音樂/側鏈', c.duck, MUSIC_DUCK_PANEL);
  const amount = (keys: string[]): Record<string, ParamSpec> => Object.fromEntries(keys.map((k) => [k, { label: `${k} dB`, min: 0, max: 24, step: 0.5 }]));
  panel.bindConfig('音樂/側鏈/類別', c.duck.categories, amount(Object.keys(c.duck.categories)));
  panel.bindConfig('音樂/側鏈/音效', c.duck.sounds, amount(Object.keys(c.duck.sounds)));
  panel.bindConfig('音樂/情境', c.mood, MUSIC_MOOD_PANEL);

  const pick = { track: 'skyCity', layer: 'combat' as 'explore' | 'combat' | 'boss', variant: 0 };
  panel.bindConfig('音樂/試聽', pick, {
    track: { label: '樂曲', options: Object.fromEntries(Object.values(TRACKS).map((t) => [t.name, t.id])) },
    layer: { label: '分層', options: { 探索: 'explore', 交戰: 'combat', Boss: 'boss' } },
    variant: { label: 'Boss 變奏', min: 0, max: 3, step: 1 },
  });
  let measuring = false;
  const mon = { state: '', position: '', levels: '', intensity: 0, duckDb: 0, voices: '', nodes: '', cpu: 0, tickMax: 0, notes: '', offline: '（未執行）' };
  panel.bindButtons('音樂/試聽', [
    { title: '播放', onClick: () => void (music.preview = { ...pick, layer: pick.track === 'boss' ? 'boss' : pick.layer }) },
    { title: '回到遊戲狀態', onClick: () => void (music.preview = null) },
    {
      title: '離線量測（30 s）',
      onClick: () => {
        if (measuring) return;
        measuring = true;
        void renderMusic(music.bank, c, { track: pick.track, layer: pick.track === 'boss' ? 'boss' : pick.layer, variant: pick.variant, seconds: 30 })
          .then((r) => {
            mon.offline = r ? `CPU ${r.audioCpuPercent.toFixed(2)}%、RMS ${r.rmsDb.toFixed(1)}、峰值 ${r.peakDb.toFixed(1)} dBFS` : '不支援 OfflineAudioContext';
            console.info('[shardwake] 音樂離線量測', r);
          })
          .catch((err: unknown) => console.warn('[shardwake] 音樂離線量測失敗', err))
          .finally(() => (measuring = false));
      },
    },
  ]);
  panel.bindConfig('音樂/監看', mon, {
    state: { label: '樂曲／狀態', readonly: true },
    position: { label: '小節／速度', readonly: true },
    levels: { label: '分層音量', readonly: true },
    intensity: { label: '強度', readonly: true },
    duckDb: { label: '避讓 dB', readonly: true },
    voices: { label: '音符 目前/最多', readonly: true },
    nodes: { label: '節點 目前/最多', readonly: true },
    cpu: { label: '排程佔用 %', readonly: true, description: '主執行緒；音訊執行緒用離線量測估計' },
    tickMax: { label: '排程最長 ms', readonly: true },
    notes: { label: '總數/丟棄/略過', readonly: true },
    offline: { label: '離線量測', readonly: true },
  });

  return {
    name: 'musicPanel',
    order: SystemOrder.debug,
    update() {
      if (!panel.isOpen) return;
      const p = music.player;
      const s = p.stats;
      const pos = p.position();
      mon.state = music.failed ? '已關閉（錯誤）' : `${p.trackId ?? '—'}（${p.variantName || '—'}）／${music.director.state}`;
      mon.position = `${pos.bar}（第 ${pos.loops + 1} 輪）／${pos.bpm} BPM`;
      mon.levels = pos.levels.map((x) => x.toFixed(2)).join(' / ');
      mon.intensity = music.director.intensity;
      mon.duckDb = p.duckLevel();
      mon.voices = `${s.voices} / ${s.peakVoices}`;
      mon.nodes = `${s.nodes} / ${s.peakNodes}`;
      mon.cpu = s.cpuPercent;
      mon.tickMax = s.tickMaxMs;
      mon.notes = `${s.notes} / ${s.dropped} / ${s.skipped}`;
    },
  };
}
