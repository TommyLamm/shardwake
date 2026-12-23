// M6-01：移動中開火、開鏡滾輪倍率、滾輪綁定遷移、Esc 與全螢幕。
import { describe, expect, it } from 'vitest';
import { FullscreenControl, type FullscreenDocument } from '@/ui/fullscreen';
import { Bindings, DEFAULT_BINDINGS, parseBindings } from '@/input/Bindings';
import { PointerLock, type PointerLockDocument } from '@/input/PointerLock';
import { ALL_ARCHETYPES } from '@/weapons/archetypes';
import { cloneWeaponDef } from '@/weapons/WeaponDef';
import { FakePlayer, WeaponSim } from './helpers/weaponSim';

const FAST_CLICK = 0.05;

/** 自動衝刺的玩家：和 PlayerController 一樣，開火、開鏡或武器要求時不衝刺。 */
function sprintingSim(id: string, hz = 120): { sim: WeaponSim; player: FakePlayer } {
  const def = cloneWeaponDef(ALL_ARCHETYPES.find((d) => d.id === id)!);
  let sim: WeaponSim | null = null;
  let held = false;
  class Runner extends FakePlayer {
    override isSprinting(): boolean {
      return this.sprinting && !held && !(sim?.manager.blocksSprint ?? false);
    }
  }
  const player = new Runner();
  player.sprinting = true;
  player.state.speed = 9;
  sim = new WeaponSim({ hz, player, loadout: [def] });
  const down = sim.input.down.bind(sim.input);
  const up = sim.input.up.bind(sim.input);
  sim.input.down = ((a: 'fire') => ((held ||= a === 'fire'), down(a))) as typeof sim.input.down;
  sim.input.up = ((a: 'fire') => ((held &&= a !== 'fire'), up(a))) as typeof sim.input.up;
  return { sim, player };
}

const shots = (sim: WeaponSim): number[] => sim.eventsNamed('weapon:fire').map((e) => e.payload.time as number);

describe('衝刺中開火', () => {
  it('每一把原型：衝刺中快速點一下就會射擊，時間 = 按下 + sprintToFire', () => {
    for (const def of ALL_ARCHETYPES) {
      for (const hz of [60, 120]) {
        const { sim } = sprintingSim(def.id, hz);
        sim.run(0.5);
        const press = sim.time;
        sim.input.down('fire');
        sim.run(FAST_CLICK);
        sim.input.up('fire');
        sim.run(0.4);
        expect(shots(sim).length, `${def.id} @${hz}`).toBeGreaterThanOrEqual(1);
        expect(shots(sim)[0]!, `${def.id} @${hz}`).toBeCloseTo(press + def.handling.sprintToFire, 6);
      }
    }
  });

  it('手炮連點：放開之間不恢復衝刺，後續每一發都不用再等退出衝刺', () => {
    const { sim } = sprintingSim('hand_cannon');
    sim.run(0.5);
    const presses: number[] = [];
    for (let i = 0; i < 4; i++) {
      presses.push(sim.time);
      sim.input.down('fire');
      sim.run(FAST_CLICK);
      sim.input.up('fire');
      sim.run(0.375);
    }
    const t = shots(sim);
    expect(t).toHaveLength(4);
    // 第 1 發等退出衝刺（0.12 s）；之後每一發只受射擊間隔（0.375 s）限制。
    expect(t[0]!).toBeCloseTo(presses[0]! + 0.12, 6);
    for (let i = 1; i < 4; i++) expect(t[i]!).toBeCloseTo(Math.max(presses[i]!, t[i - 1]! + 0.375), 6);
    expect(sim.manager.blocksSprint).toBe(true);
    sim.run(1);
    expect(sim.manager.blocksSprint).toBe(false);
  });

  it('霰彈槍逐發裝填中，衝刺時點一下可以打斷裝填並射擊', () => {
    const { sim } = sprintingSim('scatter_shotgun');
    sim.run(0.2);
    sim.manager.active!.ammo = 2;
    sim.input.tap('reload');
    sim.run(0.2);
    expect(sim.manager.active!.reloading).toBe(true);
    sim.input.down('fire');
    sim.run(FAST_CLICK);
    sim.input.up('fire');
    sim.run(0.3);
    expect(shots(sim)).toHaveLength(1);
    expect(sim.eventsNamed('weapon:reloadEnd')[0]!.payload).toMatchObject({ completed: false, reason: 'fire' });
  });

  it('站定時的扳機緩衝不變：射擊間隔中太早的點擊仍然失效', () => {
    const def = cloneWeaponDef(ALL_ARCHETYPES.find((d) => d.id === 'scatter_shotgun')!);
    const sim = new WeaponSim({ loadout: [def] });
    sim.input.tap('fire');
    sim.run(0.3);
    sim.input.tap('fire');
    sim.run(1);
    expect(shots(sim)).toHaveLength(1);
  });
});

describe('開鏡滾輪倍率', () => {
  it('開鏡中往上滾放大、往下滾縮小，夾在基本倍率與上限之間；沒開鏡時不處理', () => {
    const sim = new WeaponSim({});
    const m = sim.manager;
    const base = m.active!.def.handling.adsZoom;
    expect(m.adjustZoom(1)).toBe(false);
    sim.input.down('ads');
    sim.run(0.5);
    m.render(1);
    expect(sim.camera.fovZoom).toBeCloseTo(base, 6);
    expect(m.adjustZoom(1)).toBe(true);
    sim.run(1);
    m.render(1);
    const one = sim.camera.fovZoom;
    expect(one).toBeGreaterThan(base * 1.1);
    for (let i = 0; i < 20; i++) m.adjustZoom(1);
    sim.run(1);
    m.render(1);
    expect(sim.camera.fovZoom).toBeCloseTo(base * 1.8, 2);
    expect(m.zoom).toBeCloseTo(base * 1.8, 6);
    // 靈敏度跟著倍率換算。
    expect(sim.mouse.scale).toBeLessThan(1 / 1.8);
    for (let i = 0; i < 20; i++) m.adjustZoom(-1);
    sim.run(1);
    m.render(1);
    expect(sim.camera.fovZoom).toBeCloseTo(base, 3);
  });

  it('倍率記在每把武器上，放開開鏡後回到不縮放', () => {
    const sim = new WeaponSim({});
    const m = sim.manager;
    sim.input.down('ads');
    sim.run(0.5);
    m.adjustZoom(2);
    sim.input.up('ads');
    sim.run(1);
    m.render(1);
    expect(sim.camera.fovZoom).toBe(1);
    expect(m.slots[0]!.zoomStep).toBe(2);
    sim.input.tap('weapon2');
    sim.run(1.5);
    expect(m.active!.zoomStep).toBe(0);
  });
});

describe('滾輪綁定', () => {
  it('預設不綁滾輪；版本 1 存檔的滾輪切槍會移除，其他自訂保留', () => {
    expect(DEFAULT_BINDINGS.weaponNext).toEqual([]);
    const old = { version: 1, values: { weaponNext: ['WheelDown', 'KeyB'], weaponPrev: ['WheelUp'], melee: ['KeyJ'] } };
    const p = parseBindings(old);
    expect(p.map.weaponNext).toEqual(['KeyB']);
    expect(p.map.weaponPrev).toEqual([]);
    expect(p.map.melee).toEqual(['KeyJ']);
    expect(p.version).toBe(2);
    expect(p.dirty).toBe(true);
  });

  it('版本 2 之後玩家自己綁的滾輪保留', () => {
    const p = parseBindings({ version: 2, values: { ...DEFAULT_BINDINGS, weaponNext: ['WheelDown'] } });
    expect(p.map.weaponNext).toEqual(['WheelDown']);
    const b = new Bindings();
    expect(b.bind('weaponNext', 0, 'WheelDown').ok).toBe(true);
  });
});

function fakeFullscreen(): { doc: FullscreenDocument; target: { requestFullscreen(): Promise<void> } } {
  const target = new EventTarget() as EventTarget & { fullscreenElement: unknown; fullscreenEnabled: boolean; exitFullscreen(): Promise<void> };
  target.fullscreenElement = null;
  target.fullscreenEnabled = true;
  target.exitFullscreen = async () => {
    target.fullscreenElement = null;
    target.dispatchEvent(new Event('fullscreenchange'));
  };
  return {
    doc: target as unknown as FullscreenDocument,
    target: {
      async requestFullscreen() {
        target.fullscreenElement = target;
        target.dispatchEvent(new Event('fullscreenchange'));
      },
    },
  };
}

describe('全螢幕與 Esc', () => {
  it('進入全螢幕後鎖定 Escape（短按留給遊戲），離開時解除', async () => {
    const calls: string[] = [];
    const f = fakeFullscreen();
    const fs = new FullscreenControl({
      embedded: false,
      ...f,
      keyboard: { lock: async (codes) => void calls.push(`lock ${codes?.join()}`), unlock: () => void calls.push('unlock') },
    });
    expect(await fs.toggle()).toBe(true);
    expect(fs.escapeLocked).toBe(true);
    await fs.toggle();
    expect(fs.escapeLocked).toBe(false);
    expect(calls).toEqual(['lock Escape', 'unlock']);
  });

  it('沒有 Keyboard Lock 或鎖定失敗時，全螢幕照常可用', async () => {
    for (const keyboard of [null, { lock: () => Promise.reject(new Error('denied')) }]) {
      const fs = new FullscreenControl({ embedded: false, ...fakeFullscreen(), keyboard });
      expect(await fs.toggle()).toBe(true);
      expect(fs.active).toBe(true);
      expect(fs.escapeLocked).toBe(false);
    }
  });

  it('遊戲自己解鎖滑鼠之後才允許用 Esc 直接繼續；瀏覽器解鎖（玩家按 Esc）不行', () => {
    const doc = new EventTarget() as EventTarget & { pointerLockElement: unknown; exitPointerLock(): void };
    const target = {};
    const set = (el: unknown): void => {
      doc.pointerLockElement = el;
      doc.dispatchEvent(new Event('pointerlockchange'));
    };
    doc.pointerLockElement = null;
    doc.exitPointerLock = () => set(null);
    const lock = new PointerLock({ target, doc: doc as unknown as PointerLockDocument });
    set(target);
    lock.exit();
    expect(lock.relockWithoutGesture).toBe(true);
    set(target);
    set(null);
    expect(lock.relockWithoutGesture).toBe(false);
  });
});
