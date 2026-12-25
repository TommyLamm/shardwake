// M7-09 晴空市區的神殿外衣：29 間都有自己的主角、每扇門都有門框、招牌的數量與大小、還沒改的生態區維持原樣，
// 渾天儀會轉、進入房間的提示。放置規則與鏡像在 decor-rules.test.ts。
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { ALL_ROOM_IDS, buildBiomeRoom } from '@/world/rooms/biomeRooms';
import { mirrorModule } from '@/world/rooms/mirror';
import { SKY_LOOKS } from '@/world/rooms/skyCity/looks';
import { RUIN_QUALITY, RuinDecor } from '@/world/ruins/RuinDecor';
import { ROOM_TITLE_CONFIG, roomGlyph, titleOpacity } from '@/ui/mission/RoomTitleWidget';

const CITY = ALL_ROOM_IDS.filter((id) => id.startsWith('city-'));

describe('晴空市區 29 間', () => {
  it('每間都有登記外觀（天穹廣場在自己的檔案），而且真的長出裝飾', () => {
    expect(CITY).toHaveLength(29);
    for (const id of CITY) {
      if (id !== 'city-plaza') expect(SKY_LOOKS[id.replace('city-', '') as keyof typeof SKY_LOOKS], id).toBeDefined();
      expect(buildBiomeRoom(id).decor!.length, id).toBeGreaterThan(20);
    }
  });

  it('每扇門都有石造門框；門旁最多一塊指路石板', () => {
    for (const id of CITY) {
      if (id === 'city-plaza') continue;
      const room = buildBiomeRoom(id);
      for (const c of room.connectors) {
        const n = room.decor!.filter((d) => d.kind === 'portal' && Math.hypot(d.pos[0] - c.pos[0], d.pos[1] - c.pos[1], d.pos[2] - c.pos[2]) < 1.3).length;
        expect(n, `${id} ${c.id}`).toBe(1);
      }
      expect(room.decor!.filter((d) => d.kind === 'waymark').length, id).toBeLessThanOrEqual(room.connectors.length);
    }
  });

  it('招牌：每間最多一面、高度 ≤ 1.2 m，內容不是房間名稱', () => {
    for (const id of CITY) {
      if (id === 'city-plaza') continue;
      const room = buildBiomeRoom(id);
      expect(room.labels.length, id).toBeLessThanOrEqual(1);
      for (const l of room.labels) {
        expect(l.height ?? 0, id).toBeLessThanOrEqual(1.2);
        expect(l.text, id).not.toContain(room.name);
      }
    }
  });

  it('花園還沒改：沒有裝飾', () => {
    for (const id of ALL_ROOM_IDS) if (!/^(city|cool|forge)-/.test(id)) expect(buildBiomeRoom(id).decor, id).toBeUndefined();
  });

  it('id 結尾 ~m 給鏡像版（預覽用），未知的照樣丟錯', () => {
    expect(buildBiomeRoom('city-coil~m')).toEqual(mirrorModule(buildBiomeRoom('city-coil')));
    expect(() => buildBiomeRoom('city-nope~m')).toThrow();
  });

  it('重複建立結果相同；鏡像版的主角左右對調', () => {
    for (const id of ['city-canyon', 'city-coil', 'city-islands']) {
      const a = buildBiomeRoom(id);
      expect(buildBiomeRoom(id).decor, id).toEqual(a.decor);
      const m = mirrorModule(a);
      a.decor!.forEach((d, i) => expect(m.decor![i]!.pos[0]).toBeCloseTo(-d.pos[0], 9));
    }
  });
});

describe('渾天儀的內環', () => {
  const keep = { ...RUIN_QUALITY };
  afterEach(() => void Object.assign(RUIN_QUALITY, keep));
  const visuals = { material: () => new THREE.MeshBasicMaterial() } as never;

  it('三圈各自轉動；重建不留舊的，沒有渾天儀的關卡不受影響', () => {
    const decor = new RuinDecor({ id: 't', biome: 'skyCity', decor: [{ kind: 'armillary', pos: [0, 17, 0], params: { radius: 4 } }] }, visuals);
    const groups = (): THREE.Object3D[] => decor.root.children.filter((c) => c instanceof THREE.Group);
    expect(groups()).toHaveLength(3);
    const before = groups().map((g) => g.quaternion.clone());
    decor.animate(1);
    groups().forEach((g, i) => expect(g.quaternion.angleTo(before[i]!)).toBeGreaterThan(0.005));
    decor.rebuild();
    expect(groups()).toHaveLength(3);
    decor.dispose();
    expect(decor.root.children).toHaveLength(0);
    decor.animate(1);
  });
});

describe('進入房間的提示', () => {
  it('淡入、停留、淡出', () => {
    const c = ROOM_TITLE_CONFIG;
    expect(titleOpacity(0)).toBe(0);
    expect(titleOpacity(c.fadeIn + 0.1)).toBe(1);
    expect(titleOpacity(c.fadeIn + c.hold + c.fadeOut / 2)).toBeCloseTo(0.5, 5);
    expect(titleOpacity(Infinity)).toBe(0);
  });

  it('同一間房固定用同一個字形，鏡像也一樣', () => {
    for (const id of ALL_ROOM_IDS) {
      expect(roomGlyph(id)).toBeLessThan(6);
      expect(roomGlyph(`${id}~m`)).toBe(roomGlyph(id));
    }
    expect(new Set(CITY.map(roomGlyph)).size).toBeGreaterThan(3);
  });
});
