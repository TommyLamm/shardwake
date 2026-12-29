// 會動的小物件（M7-20）：視野外與太小的不畫、合併的一群只算一個實例、滿了不丟例外。
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PropBatch, cullProps, propGeometry } from '@/world/PropBatch';
import { boxOf } from '@/world/ruins/mesh';

const shapes = () => ({
  box: propGeometry((m) => boxOf(m, 'stone', [-0.5, 0, -0.5], [0.5, 1, 0.5])),
  lamp: propGeometry((m) => {
    boxOf(m, 'stone', [-0.5, 0, -0.5], [0.5, 1, 0.5]);
    boxOf(m, 'molten', [-0.1, 1, -0.1], [0.1, 1.2, 0.1]);
  }),
});
const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
const camera = () => {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000);
  c.updateMatrixWorld();
  return c;
};

/** 剔除兩個畫面輪一次。 */
const look = (c: THREE.Camera) => {
  cullProps(c);
  cullProps(c);
};

describe('PropBatch', () => {
  it('在視野裡才畫；背後的、遠到不成像的整批不送', () => {
    const b = new PropBatch('t', new THREE.MeshStandardMaterial(), shapes(), 4);
    const cam = camera();
    const i = b.add('lamp');
    b.transform(i, at(0, 0, -10));
    look(cam);
    expect([b.lit.visible, b.glow.visible]).toEqual([true, true]);
    b.transform(i, at(0, 0, 60));
    look(cam);
    expect([b.lit.visible, b.glow.visible]).toEqual([false, false]);
    // 剛出視野：影子還可能伸進來，受光的一批仍然要畫。
    b.transform(i, at(0, 0, 3));
    look(cam);
    expect([b.lit.visible, b.glow.visible]).toEqual([true, false]);
    b.transform(i, at(0, 0, -900));
    look(cam);
    expect(b.lit.visible).toBe(false);
    b.hide(i);
    look(cam);
    expect(b.lit.visible).toBe(false);
    b.dispose();
  });

  it('scatter：一群不動的只佔一個實例，再擺一次會換掉內容', () => {
    const b = new PropBatch('t', new THREE.MeshStandardMaterial(), shapes(), 4, { lamp: 3 });
    const five = [0, 1, 2, 3, 4].map((x) => at(x * 4, 0, -10));
    const first = b.scatter('lamp', five);
    expect(first.placed).toBe(3);
    expect(b.count).toBe(1);
    expect(b.lit.instanceCount).toBe(1);
    look(camera());
    expect(b.lit.visible).toBe(true);
    b.remove(first.id);
    b.scatter('lamp', [at(0, 0, 80)]);
    look(camera());
    expect([b.lit.visible, b.glow.visible]).toEqual([false, false]);
    expect(b.scatter('box', five).id).toBe(-1);
    b.dispose();
  });

  it('滿了傳回 -1，其他方法對 -1 都是空操作', () => {
    const b = new PropBatch('t', new THREE.MeshStandardMaterial(), shapes(), 2);
    expect([b.add('box'), b.add('lamp'), b.add('box')]).toEqual([0, 1, -1]);
    b.transform(-1, at(0, 0, 0));
    b.color(-1, new THREE.Color(1, 1, 1));
    b.remove(-1);
    expect(b.count).toBe(2);
    b.dispose();
  });
});
