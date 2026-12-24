// 特效展示台（M7-01）：節目表涵蓋對照表的每一項、場地資料合法、只在記憶體寫入的儲存。
import { describe, expect, it } from 'vitest';
import { sessionBackend, type StorageBackend } from '@/core/Storage';
import { fxBindings } from '@/fx/language/bindings';
import { RARITY_IDS } from '@/loot/tables/rarity';
import { stageEffects } from '@/tools/vfxEffects';
import { HAZARD_IDS, stageLevelData, type StageVariant } from '@/tools/vfxLevel';
import { validateLevelData } from '@/world/LevelData';
import { LEVEL_MATERIALS } from '@/world/MaterialDefs';

describe('特效展示台的節目表', () => {
  const list = stageEffects();
  const ids = list.map((e) => e.id);

  it('id 不重複，對照表的每一項都播放得到', () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(fxBindings().map((b) => b.id).filter((id) => !ids.includes(id))).toEqual([]);
  });

  it('不在對照表裡的只有掉落物（稀有度是另一個系統）', () => {
    const known = new Set(fxBindings().map((b) => b.id));
    expect(ids.filter((id) => !known.has(id)).sort()).toEqual([...RARITY_IDS.map((r) => `loot.${r}`), 'loot.pickups'].sort());
  });

  it('四個時間點依序：同一個起點內時間遞增，關鍵時刻之後不再用開始時間', () => {
    for (const e of list) {
      let mark = false;
      let last = -1;
      for (const s of e.shots) {
        if (s.from === 'mark' && !mark) {
          mark = true;
          last = -1;
        }
        expect(mark && s.from === 'start', e.id).toBe(false);
        expect(s.t, `${e.id} ${s.label}`).toBeGreaterThan(last);
        last = s.t;
      }
    }
  });

  it('同一個場地的特效排在一起（只載入一次）', () => {
    const seen = new Set<string>();
    let current = '';
    for (const e of list) {
      if (e.variant === current) continue;
      expect(seen.has(e.variant), e.variant).toBe(false);
      seen.add(e.variant);
      current = e.variant;
    }
  });

  it('所有場地的關卡資料合法', () => {
    const variants: StageVariant[] = ['base', ...HAZARD_IDS.map((h) => `hazard:${h}` as const), 'boss:skyCity', 'boss:coolantCore', 'boss:forgeWorks', 'boss:domeGarden'];
    expect(new Set(list.map((e) => e.variant))).toEqual(new Set(variants));
    for (const v of variants) expect(validateLevelData(stageLevelData(v), Object.keys(LEVEL_MATERIALS)), v).toEqual([]);
  });
});

describe('sessionBackend', () => {
  it('讀得到原本的資料；寫入與刪除只留在記憶體', () => {
    const data = new Map([['shardwake:settings:v1', 'a'], ['other', 'b']]);
    const deny = (): never => {
      throw new Error('不可寫入');
    };
    const real: StorageBackend = { getItem: (k) => data.get(k) ?? null, setItem: deny, removeItem: deny, key: () => null, length: 0 };
    const s = sessionBackend(() => real);
    expect(s.getItem('shardwake:settings:v1')).toBe('a');
    s.setItem('shardwake:settings:v1', 'c');
    s.removeItem('other');
    expect([s.getItem('shardwake:settings:v1'), s.getItem('other')]).toEqual(['c', null]);
    expect([s.length, s.key(0), s.key(1)]).toEqual([1, 'shardwake:settings:v1', null]);
    expect(data.get('shardwake:settings:v1')).toBe('a');
    expect(sessionBackend(() => { throw new Error('SecurityError'); }).getItem('x')).toBeNull();
  });
});
