// 晶紋與真實文字的相似度（M7-01）：把 src/world/glyphs.ts 的 24 個字形和常見文字（拉丁、希臘、西里爾、希伯來、阿拉伯、盧恩、假名、注音、數字）
// 逐一比較，列出每個字形最像的幾個字，並輸出對照圖給人看。數字只用來挑出要看的配對，最後仍以人工判斷為準。
// 做法：字形與字元都裁到外框、等比放進 48 × 48，計算「兩邊的筆畫有多少落在對方 3 px 以內」取較小者（1 = 幾乎重合）。
// 用法：node scripts/glyph-check.mjs [--out artifacts/glyphs.png] [--limit 0.9]（用本機瀏覽器與系統字型；超過門檻時結束碼 1）
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './lib/browser.mjs';
import { GLYPHS, glyphMask } from '../src/world/glyphs.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : def);
const out = resolve(root, opt('out', 'artifacts/glyphs.png'));
const limit = Number(opt('limit', '0.9'));

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));
const SCRIPTS = {
  拉丁: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789ÅÄÖÜØÆÇÐÞßæøðþı'],
  希臘: [...range(0x391, 0x3a1), ...range(0x3a3, 0x3a9), ...range(0x3b1, 0x3c9)],
  西里爾: range(0x410, 0x44f).concat([...'ЂЄІЇЈЉЊЋЏђєіїљњћџѢѲѴҐ']),
  希伯來: range(0x5d0, 0x5ea),
  阿拉伯: range(0x621, 0x63a).concat(range(0x641, 0x64a)),
  盧恩: range(0x16a0, 0x16ea),
  假名: range(0x3042, 0x3093).concat(range(0x30a2, 0x30f3)),
  注音: range(0x3105, 0x3129),
};

const N = 192;
const glyphs = GLYPHS.map((g) => ({ id: g.id, name: g.name, bits: [...glyphMask(g, N, 0.42, 0.5)].join('') }));

const browser = await launchBrowser({ browser: opt('browser', 'chrome'), width: 800, height: 600, flags: ['--disable-gpu'] });
try {
  const page = await browser.newPage('about:blank', { viewport: { width: 800, height: 600 } });
  const result = await page.evaluate(`(${inPage})(${JSON.stringify(glyphs)}, ${JSON.stringify(SCRIPTS)}, ${N})`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(result.png.split(',')[1], 'base64'));
  for (const r of result.rows) console.log(`${r.id}\t${r.name}\t${r.near.map((n) => `${n.ch}（${n.script}）${n.score.toFixed(2)}`).join('　')}`);
  const over = result.rows.filter((r) => r.near[0].score > limit);
  console.log(`${result.count} 個字元；最高 ${Math.max(...result.rows.map((r) => r.near[0].score)).toFixed(2)}；超過 ${limit} 的字形 ${over.length} 個；對照圖 ${out}`);
  if (over.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
}

function inPage(glyphList, scripts, n) {
  const S = 48;
  const make = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  /** 裁到外框後等比放進 S × S（置中），回傳點陣與畫布；空白回傳 null。 */
  const fit = (src) => {
    const { width: w, height: h } = src;
    const d = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 127) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y));
    if (x1 < 0) return null;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const k = S / Math.max(bw, bh);
    const c = make(S, S);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, x0, y0, bw, bh, (S - bw * k) / 2, (S - bh * k) / 2, bw * k, bh * k);
    const e = g.getImageData(0, 0, S, S).data;
    const m = new Uint8Array(S * S);
    for (let i = 0; i < m.length; i++) m[i] = e[i * 4 + 3] > 110 ? 1 : 0;
    // 3 px 內的膨脹。
    const f = new Uint8Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (m[y * S + x]) for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) if (u * u + v * v <= 9 && x + u >= 0 && x + u < S && y + v >= 0 && y + v < S) f[(y + v) * S + x + u] = 1;
    return { m, f, canvas: c };
  };
  const cover = (a, b) => {
    let hit = 0, all = 0;
    for (let i = 0; i < a.m.length; i++) if (a.m[i]) (all++, (hit += b.f[i]));
    return hit / all;
  };
  const chars = [];
  for (const [script, list] of Object.entries(scripts))
    for (const ch of new Set(list)) {
      const c = make(256, 256);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.font = '130px "Segoe UI", "Segoe UI Historic", "Yu Gothic", "Microsoft JhengHei", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(ch, 128, 128);
      const s = fit(c);
      if (s) chars.push({ ch, script, ...s });
    }
  const rows = glyphList.map((g) => {
    const c = make(n, n);
    const x = c.getContext('2d', { willReadFrequently: true });
    const im = x.createImageData(n, n);
    for (let i = 0; i < n * n; i++) im.data[i * 4 + 3] = g.bits[i] === '1' ? 255 : 0;
    x.putImageData(im, 0, 0);
    const s = fit(c);
    const near = chars.map((k) => ({ ch: k.ch, script: k.script, score: Math.min(cover(s, k), cover(k, s)), canvas: k.canvas })).sort((a, b) => b.score - a.score).slice(0, 4);
    return { id: g.id, name: g.name, canvas: s.canvas, near };
  });
  const W = 330, H = 74;
  const sheet = make(W * 3, H * 8);
  const q = sheet.getContext('2d');
  q.fillStyle = '#fff';
  q.fillRect(0, 0, sheet.width, sheet.height);
  q.font = '11px "Microsoft JhengHei"';
  rows.forEach((r, i) => {
    const ox = Math.floor(i / 8) * W + 8, oy = (i % 8) * H + 4;
    q.fillStyle = '#000';
    q.fillText(r.name + ' ' + r.id, ox, oy + 10);
    q.drawImage(r.canvas, ox, oy + 15);
    r.near.forEach((k, j) => {
      q.drawImage(k.canvas, ox + 80 + j * 60, oy + 15);
      q.fillText(k.score.toFixed(2), ox + 80 + j * 60, oy + 10);
    });
  });
  return { png: sheet.toDataURL('image/png'), count: chars.length, rows: rows.map(({ canvas, near, ...r }) => ({ ...r, near: near.map(({ canvas: _c, ...k }) => k) })) };
}
