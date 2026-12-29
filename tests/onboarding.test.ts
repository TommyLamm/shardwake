// M7-20 新手提示與目標導引：第一次才提示、一次一則、難猜的三種優先、存在本機；沒前進才畫導引線。
import { describe, expect, it } from 'vitest';
import { defaultSettings, parseSettings } from '@/core/Settings';
import { GameStorage, type StorageBackend } from '@/core/Storage';
import { RESPONSE_IDS } from '@/fx/language/VisualLanguage';
import { hasKey } from '@/i18n';
import { GUIDE_CONFIG, ObjectiveGuide, type GuideHost } from '@/onboarding/ObjectiveGuide';
import { KEY_TIPS, ResponseTips, TIPS_CONFIG, TIPS_KEY } from '@/onboarding/ResponseTips';
import type { Vec3Like } from '@/physics/Physics';
import { ICONS, ICON_GRID } from '@/ui/icons';

const DT = 1 / 60;
const run = (t: ResponseTips, seconds: number, offers: readonly (typeof RESPONSE_IDS)[number][] = []): string[] => {
  const seen: string[] = [];
  for (let i = 0; i < seconds / DT; i++) {
    for (const o of offers) t.offer(o);
    t.update(DT);
    if (t.showing && seen[seen.length - 1] !== t.showing) seen.push(t.showing);
  }
  return seen;
};
function memoryBackend(): StorageBackend & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k), key: (i) => [...data.keys()][i] ?? null, get length() { return data.size; } };
}

describe('新手提示', () => {
  it('第一次看到才提示，停三秒，之後同一種不再出現', () => {
    const t = new ResponseTips();
    expect(run(t, 0.5, ['leave'])).toEqual(['leave']);
    expect(t.showing).toBe('leave');
    run(t, TIPS_CONFIG.hold);
    expect(t.showing).toBeNull();
    expect(run(t, 20, ['leave'])).toEqual([]);
  });

  it('同時看到好幾種：一次一則，中間有空檔', () => {
    const t = new ResponseTips();
    t.offer('leave');
    t.offer('lane');
    t.update(DT);
    expect(t.showing).toBe('leave');
    run(t, TIPS_CONFIG.hold + 0.1);
    expect(run(t, TIPS_CONFIG.gap - 1, ['lane'])).toEqual([]);
    expect(run(t, 2, ['lane'])).toEqual(['lane']);
  });

  it('跳起來、躲掩體、停火第一次遇到一定提示：不等空檔，也會換掉別的提示；被換掉的下次再說', () => {
    expect([...KEY_TIPS].sort()).toEqual(['cover', 'hold', 'jump']);
    for (const id of KEY_TIPS) {
      const t = new ResponseTips();
      run(t, 0.3, ['leave']);
      t.offer(id);
      t.update(DT);
      expect(t.showing, id).toBe(id);
      expect(t.has('leave')).toBe(false);
      run(t, TIPS_CONFIG.hold + TIPS_CONFIG.gap + 0.2);
      expect(run(t, 0.2, ['leave'])).toEqual(['leave']);
    }
    // 空檔中也照樣提示。
    const t = new ResponseTips();
    run(t, TIPS_CONFIG.hold + 0.2, ['leave']);
    expect(t.showing).toBeNull();
    expect(run(t, 0.1, ['hold'])).toEqual(['hold']);
  });

  it('寫在 shardwake:tips:v1；重設後重新提示；壞資料與不能存檔都照常', () => {
    const backend = memoryBackend();
    const storage = new GameStorage({ backend: () => backend });
    run(new ResponseTips(storage), 2, ['hold']);
    expect(JSON.parse(backend.data.get(`shardwake:${TIPS_KEY}`)!)).toEqual({ version: 1, seen: ['hold'] });
    const again = new ResponseTips(storage);
    expect(run(again, 1, ['hold'])).toEqual([]);
    again.reset();
    expect(run(again, 1, ['hold'])).toEqual(['hold']);
    backend.data.set(`shardwake:${TIPS_KEY}`, '{"seen":["nope",3');
    expect(run(new ResponseTips(new GameStorage({ backend: () => backend })), 1, ['hold'])).toEqual(['hold']);
    const none = new GameStorage({ backend: () => null });
    run(new ResponseTips(none), 2, ['hold']);
    expect(run(new ResponseTips(new GameStorage({ backend: () => null })), 1, ['hold'])).toEqual(['hold']);
  });

  it('關閉時不顯示也不記錄；每種形狀都有文字與圖示', () => {
    const t = new ResponseTips();
    for (let i = 0; i < 300; i++) {
      t.offer('hold');
      t.update(DT, false);
    }
    expect([t.showing, t.has('hold')]).toEqual([null, false]);
    for (const id of RESPONSE_IDS) {
      expect(hasKey(`tip.${id}`), id).toBe(true);
      expect(ICONS[`act.${id}`].length, id).toBeGreaterThan(0);
    }
  });

  it('新設定預設開，舊存檔讀入時補上', () => {
    const d = defaultSettings();
    expect([d.combatTips, d.objectiveGuide]).toEqual([true, true]);
    const old = parseSettings({ version: 1, values: { sensitivity: 3 } }) as unknown as { settings?: typeof d };
    const s = (old.settings ?? old) as typeof d;
    expect([s.sensitivity, s.combatTips, s.objectiveGuide]).toEqual([3, true, true]);
  });
});

describe('目標導引', () => {
  const rig = (enemy = false) => {
    let shown = 0;
    const host: GuideHost = {
      goal: () => ({ x: 0, y: 0, z: -60 }),
      findPath: (a, b, out) => {
        out[0] = { ...a } as Vec3Like;
        out[1] = { ...b } as Vec3Like;
        return 2;
      },
      enemyNear: () => enemy,
      show: () => void shown++,
    };
    const g = new ObjectiveGuide(host);
    const p: Vec3Like = { x: 0, y: 0, z: 0 };
    return { p, shows: () => shown, step: (s: number, vz = 0, on = true) => {
      for (let i = 0; i < s / DT; i++) {
        p.z += vz * DT;
        g.update(DT, p, on);
      }
    } };
  };

  it('站著不動 8 秒才畫；往目標走、附近有敵人、關閉或快到目標時不畫', () => {
    const idle = rig();
    idle.step(GUIDE_CONFIG.idle - 1);
    expect(idle.shows()).toBe(0);
    idle.step(3);
    expect(idle.shows()).toBe(1);
    const walk = rig();
    walk.step(20, -3);
    expect(walk.shows()).toBe(0);
    const away = rig();
    away.step(12, 2);
    expect(away.shows()).toBe(1);
    const fight = rig(true);
    fight.step(30);
    const off = rig();
    off.step(30, 0, false);
    const near = rig();
    near.p.z = -58;
    near.step(30);
    expect([fight.shows(), off.shows(), near.shows()]).toEqual([0, 0, 0]);
  });
});

describe('圖示集', () => {
  it('路徑都在 24 格內（含線寬不超出太多）、沒有重複的圖形', () => {
    const seen = new Set<string>();
    for (const [id, shapes] of Object.entries(ICONS)) {
      const key = shapes.map((s) => s.d).join('|');
      expect(seen.has(key), id).toBe(false);
      seen.add(key);
      for (const s of shapes) {
        const m = /^M\s*(-?[\d.]+)[ ,](-?[\d.]+)/.exec(s.d);
        expect(m, id).not.toBeNull();
        for (const v of [Number(m![1]), Number(m![2])]) {
          expect(v, id).toBeGreaterThanOrEqual(0);
          expect(v, id).toBeLessThanOrEqual(ICON_GRID);
        }
      }
    }
  });
});
