// 手把情境共用的頁面端輔助（browser-check 的 gamepad、platform-check）：假的手把、按鍵、依方向走到指定元素。
// 頁面要先有 wait 與 until，並以 INSTALL_PAD 換掉 navigator.getGamepads。
export const INSTALL_PAD = `(() => {
  const pad = { id: 'Fake Pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), vibrationActuator: null };
  window.__pad = pad;
  window.__pads = [pad];
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => window.__pads });
})()`;

export const PAD_HELP = `
  const sw = window.__shardwake, pad = window.__pad, a11y = sw.accessibility;
  const menu = () => document.documentElement.dataset.swMenu;
  const set = (b, on) => { pad.buttons[b] = { pressed: on, value: on ? 1 : 0 }; };
  // 手把在畫面更新時讀取：按下與放開都至少跨兩個畫面，畫面慢時才不會漏掉。
  const frames = async (n = 2) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };
  const press = async (b, ms = 50) => { set(b, true); await wait(ms); await frames(); set(b, false); await wait(70); await frames(); };
  const screen = () => document.querySelector('.sw-menu .sw-screen:not([hidden])');
  // 依目標的方向按十字鍵，走到符合 sel 的元素（證明只用手把到得了）。
  const goTo = async (sel) => {
    const seen = [], path = [];
    for (let i = 0; i < 160; i++) {
      const cur = a11y.navigator.current;
      const list = [...screen().querySelectorAll(sel)].filter((e) => e.getClientRects().length && !e.disabled);
      const target = list[0];
      if (!target) throw new Error('畫面上沒有 ' + sel);
      if (cur === target) return i;
      if (!cur) { await wait(50); continue; }
      const a = cur.getBoundingClientRect(), b = target.getBoundingClientRect();
      const dy = (b.top + b.bottom - a.top - a.bottom) / 2, dx = (b.left + b.right - a.left - a.right) / 2;
      // 在兩個元素之間來回時（目標在另一欄）改先走另一個方向。
      const back = path.length > 2 && cur === path[path.length - 2];
      const vertical = (Math.abs(dy) > Math.min(a.height, b.height) / 2) !== back;
      path.push(cur);
      const v = dy > 0 ? 13 : 12, h = dx > 0 ? 15 : 14;
      await press(vertical ? v : h, 25);
      if (a11y.navigator.current === cur) await press(vertical ? h : v, 25);
      if (a11y.navigator.current === cur) await press(vertical ? (h === 15 ? 14 : 15) : (v === 13 ? 12 : 13), 25);
      seen.push(a11y.navigator.current?.textContent?.slice(0, 12));
    }
    throw new Error('手把走不到 ' + sel + '：' + seen.slice(-6).join(' > '));
  };`;
