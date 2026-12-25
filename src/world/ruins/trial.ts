// 試煉場與可互動表面的構件（M7-13）：跑牆／滑鏟的刻線、抓鉤點的環紋、門上刻著動作的石門、地上的黃銅刻字、識別教學的石台。
// 刻線都是「深色的槽＋互動色的線」：灰階下靠明暗與形狀（連續的線與箭頭）也認得出來。發光的線用 bloom 槽（主題 station、trial 對應 interactLine）。
import { defineRuin, type RuinContext, type RuinDef } from '@/world/ruins/kit';
import { IDENTITY, boxOf, frame, lathe, lerp, plainBox, type Frame, type RuinMesh, type RuinSlot } from '@/world/ruins/mesh';
import { bandPanel } from '@/world/ruins/profiles';
import { arcBar, strokeBar } from '@/world/ruins/station';

const cap = (n: number) => (): number => n;
const LINE: RuinSlot = 'bloom';

export type CarveParams = { length: number; width: number; step: number; dir: number; pitch: number };

/** 刻線：兩條平行線夾著一排箭頭，沿 x；貼在牆面或地面上（z = 0 朝外），最多凸出 2.5 cm。dir = 1 箭頭朝 +x、−1 朝 −x、0 兩邊都有。
 * pitch < 0 = 貼在牆上；≥ 0 = 躺在地面或坡面上，線沿 −z 往上升 pitch 度。 */
function buildCarve(m: RuinMesh, p: CarveParams): void {
  const a0 = (p.pitch * Math.PI) / 180;
  const F: Frame = p.pitch < 0 ? IDENTITY : { o: [0, 0, 0], x: [0, Math.sin(a0), -Math.cos(a0)], y: [-1, 0, 0], z: [0, Math.cos(a0), Math.sin(a0)] };
  const [L, w] = [p.length / 2, p.width / 2];
  plainBox(m, 'shade', [-L, -w - 0.09, 0], [L, w + 0.09, 0.008], F, ['-z']);
  for (const s of [-1, 1]) {
    plainBox(m, 'stone', [-L, s * (w + 0.12) - 0.035, 0], [L, s * (w + 0.12) + 0.035, 0.022], F, ['-z']);
    plainBox(m, LINE, [-L, s * w - 0.022, 0], [L, s * w + 0.022, 0.016], F, ['-z']);
  }
  const n = Math.max(1, Math.floor(p.length / p.step));
  for (let i = 0; i < n; i++) {
    const x = -L + (p.length * (i + 0.5)) / n;
    const d = p.dir || (i < n / 2 ? -1 : 1);
    const a = w * 0.52;
    for (const s of [-1, 1]) strokeBar(m, LINE, F, [x - (d * a) / 2, s * a], [x + (d * a) / 2, 0], 0.05, 0, 0.016);
  }
}

/** 抓鉤點的環紋：同心環與四個朝內的箭頭，貼在牆面上。 */
function buildHookMark(m: RuinMesh, p: { radius: number }, c: RuinContext): void {
  const r = p.radius;
  const n = c.detail === 2 ? 28 : 14;
  lathe(m, 'shade', [[r * 1.12, 0.004], [0.01, 0.004]], n, { frame: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0] }, capA: false, capB: false, solid: false });
  arcBar(m, 'stone', IDENTITY, r * 1.12, r * 0.1, 0, 0.05, 0, 360, n);
  arcBar(m, LINE, IDENTITY, r * 0.92, 0.055, 0, 0.018, 0, 360, n);
  arcBar(m, LINE, IDENTITY, r * 0.34, 0.055, 0, 0.018, 0, 360, n);
  for (let i = 0; i < 4; i++) {
    const f = frame([0, 0, 0], 0, 0, i * 90 + 45);
    for (const s of [-1, 1]) strokeBar(m, LINE, f, [s * r * 0.16, r * 0.74], [0, r * 0.5], 0.05, 0, 0.018);
  }
}

function slopeBounds(p: CarveParams): ReturnType<RuinDef['bounds']> {
  const [a, L, w] = [(p.pitch * Math.PI) / 180, p.length / 2 + 0.05, p.width / 2 + 0.2];
  return { min: [-w, -L * Math.sin(a), -L * Math.cos(a)], max: [w, L * Math.sin(a) + 0.04, L * Math.cos(a) + 0.04] };
}

const ICONS = ['run', 'slide', 'grapple', 'jump'] as const;

/** 動作圖示：1 × 1 的方框裡的小人。 */
function icon(m: RuinMesh, f: Frame, kind: string, k: number): void {
  const line = (a: readonly [number, number], b: readonly [number, number], w = 0.085, slot: RuinSlot = LINE): void => strokeBar(m, slot, f, [a[0] * k, a[1] * k], [b[0] * k, b[1] * k], w * k, 0, 0.03);
  const headAt = (x: number, y: number): void => lathe(m, LINE, [[0.085 * k, 0.03], [0.004, 0.03]], 10, { frame: { o: [f.o[0] + f.x[0] * x * k + f.y[0] * y * k, f.o[1] + f.x[1] * x * k + f.y[1] * y * k, f.o[2] + f.x[2] * x * k + f.y[2] * y * k], x: f.x, y: f.z, z: [-f.y[0], -f.y[1], -f.y[2]] }, capA: false, capB: false, solid: false });
  if (kind === 'run') {
    // 貼著右邊的牆斜著跑。
    line([0.4, -0.44], [0.4, 0.44], 0.07, 'stone');
    headAt(-0.12, 0.3);
    line([-0.08, 0.18], [0.1, -0.1]);
    line([0.1, -0.1], [0.34, 0.02]); line([0.1, -0.1], [0.14, -0.32]); line([0.14, -0.32], [0.34, -0.36]);
    line([-0.04, 0.12], [-0.28, 0.02]); line([-0.02, 0.1], [0.18, 0.24]);
    for (const y of [-0.14, -0.28]) line([-0.42, y], [-0.2, y], 0.04);
  } else if (kind === 'slide') {
    line([-0.44, 0.02], [0.44, -0.42], 0.07, 'stone');
    headAt(-0.22, 0.3);
    line([-0.18, 0.19], [-0.02, -0.02]); line([-0.02, -0.02], [0.38, -0.2]); line([-0.02, -0.02], [0.16, 0.06]); line([0.16, 0.06], [0.24, -0.12]);
    line([-0.15, 0.14], [-0.36, 0.06]);
    for (const x of [0.12, 0.26]) line([x, 0.34], [x + 0.14, 0.26], 0.04);
  } else if (kind === 'grapple') {
    arcBar(m, LINE, { ...f, o: [f.o[0] + (f.x[0] + f.y[0]) * 0.3 * k, f.o[1] + (f.x[1] + f.y[1]) * 0.3 * k, f.o[2] + (f.x[2] + f.y[2]) * 0.3 * k] }, 0.1 * k, 0.055 * k, 0, 0.03, 0, 360, 12);
    line([0.22, 0.22], [-0.08, -0.06], 0.045);
    headAt(-0.24, -0.02);
    line([-0.22, -0.13], [-0.2, -0.3]); line([-0.21, -0.16], [-0.06, -0.05]); line([-0.21, -0.16], [-0.38, -0.24]); line([-0.2, -0.3], [-0.34, -0.44]); line([-0.2, -0.3], [-0.04, -0.4]);
  } else {
    for (const x of [-0.34, 0.34]) line([x - 0.1, -0.34], [x + 0.1, -0.34], 0.14, 'stone');
    headAt(0.02, 0.32);
    line([0.02, 0.2], [-0.02, -0.02]); line([-0.02, -0.02], [0.18, -0.08]); line([0.18, -0.08], [0.24, -0.22]); line([-0.02, -0.02], [-0.18, -0.12]); line([0.01, 0.14], [0.2, 0.24]); line([0.01, 0.14], [-0.2, 0.2]);
  }
}

export type TrialGateParams = { width: number; height: number; drop: number; icon: string; relief: boolean };

/** 試煉的小石門：兩根柱（貼在既有碰撞的外側，往下 drop）、門楣與刻著動作的石牌。原點 = 門洞底部中央。 */
function buildTrialGate(m: RuinMesh, p: TrialGateParams, c: RuinContext): void {
  const [w, H] = [p.width / 2, p.height];
  const back = p.relief ? 0 : -0.34;
  for (const s of [-1, 1]) {
    const x = (a: number, b: number): [number, number] => (s > 0 ? [w + a, w + b] : [-w - b, -w - a]);
    const [a, b] = x(0, 0.34);
    boxOf(m, 'stone', [a, -p.drop, back], [b, H, 0.3], { bevel: 0.05, skip: ['-y'] });
    const [e, g] = x(-0.02, 0.44);
    boxOf(m, 'stone', [e, H - 0.34, back - (p.relief ? 0 : 0.06)], [g, H, 0.36], { bevel: 0.04 });
    if (p.drop < 0.5) boxOf(m, 'stone', [e, 0, back - (p.relief ? 0 : 0.05)], [g, 0.4, 0.35], { bevel: 0.04, skip: ['-y'] });
    bandPanel(m, { o: [(a + b) / 2, H * 0.52, 0.312], x: [0, 1, 0], y: [-1, 0, 0], z: [0, 0, 1] }, Math.max(1, Math.floor((H * 0.6) / 0.26)) * 0.26, 0.26, (c.seed + s + 6) % 6);
  }
  // 門楣：缺一角。
  boxOf(m, 'stone', [-w - 0.5, H, back - (p.relief ? 0 : 0.08)], [w + 0.5, H + 0.55, 0.36], { bevel: 0.06, jitter: 0.03, rng: c.rng });
  plainBox(m, 'brass', [-w - 0.3, H + 0.07, 0.36], [w + 0.3, H + 0.12, 0.385], IDENTITY, ['-z']);
  // 石牌與圖示。
  const s = 1.7;
  boxOf(m, 'stone', [-s / 2 - 0.18, H + 0.5, back * 0.6], [s / 2 + 0.18, H + s + 0.86, 0.24], { bevel: 0.08 });
  plainBox(m, 'shade', [-s / 2, H + 0.68, 0.235], [s / 2, H + s + 0.68, 0.25], IDENTITY, ['-z']);
  icon(m, { ...IDENTITY, o: [0, H + 0.68 + s / 2, 0.25] }, p.icon, s * 0.94);
  if (!p.relief) boxOf(m, 'stone', [-s / 2 - 0.3, H + s + 0.8, back * 0.7], [s / 2 + 0.3, H + s + 1.0, 0.3], { bevel: 0.05 });
}

/** 嵌在石板裡的數字：黃銅條，躺在地上（字頭朝 −z），寬約 0.55 × size。 */
const DIGITS: Readonly<Record<string, readonly (readonly [number, number, number, number])[]>> = {
  '0': [[0, 0, 0, 1], [0, 1, 0.5, 1], [0.5, 1, 0.5, 0], [0.5, 0, 0, 0]], '1': [[0.25, 0, 0.25, 1], [0.25, 1, 0.08, 0.82]], '2': [[0, 1, 0.5, 1], [0.5, 1, 0.5, 0.52], [0.5, 0.52, 0, 0], [0, 0, 0.5, 0]],
  '3': [[0, 1, 0.5, 1], [0.5, 1, 0.5, 0], [0.5, 0, 0, 0], [0.12, 0.52, 0.5, 0.52]], '4': [[0.4, 0, 0.4, 1], [0.4, 1, 0, 0.36], [0, 0.36, 0.55, 0.36]], '5': [[0.5, 1, 0, 1], [0, 1, 0, 0.55], [0, 0.55, 0.5, 0.55], [0.5, 0.55, 0.5, 0], [0.5, 0, 0, 0]],
  '7': [[0, 1, 0.5, 1], [0.5, 1, 0.16, 0]], '8': [[0, 0, 0, 1], [0, 1, 0.5, 1], [0.5, 1, 0.5, 0], [0.5, 0, 0, 0], [0, 0.52, 0.5, 0.52]],
};
function buildFloorNumber(m: RuinMesh, p: { value: number; size: number }): void {
  const text = String(Math.round(p.value));
  const f = frame([0, 0, 0], 0, -90);
  const [k, adv] = [p.size, p.size * 0.72];
  const x0 = (-adv * text.length) / 2 + (adv - k * 0.5) / 2;
  plainBox(m, 'shade', [(-adv * text.length) / 2 - k * 0.2, -k * 0.68, 0], [(adv * text.length) / 2 + k * 0.2, k * 0.68, 0.006], f, ['-z']);
  [...text].forEach((ch, i) => {
    for (const [a, b, d, e] of DIGITS[ch] ?? []) strokeBar(m, 'brass', f, [x0 + i * adv + a * k, (b - 0.5) * k], [x0 + i * adv + d * k, (e - 0.5) * k], k * 0.11, 0, 0.018);
  });
}

/** 識別教學的石台：兩階的圓石（最高 0.14 m，走得上去）、黃銅邊與晶紋；特效浮在上面。 */
function buildLessonDais(m: RuinMesh, p: { radius: number }, c: RuinContext): void {
  const R = p.radius;
  const n = c.detail === 2 ? 32 : 16;
  lathe(m, 'stone', [[R + 0.16, 0], [R + 0.12, 0.05], [R, 0.06], [R - 0.02, 0.13], [R - 0.12, 0.14], [0.01, 0.14]], n, { capA: false, capB: false, crease: 25 });
  const flat = frame([0, 0.14, 0], 0, -90);
  arcBar(m, 'brass', flat, R - 0.15, 0.04, 0, 0.01, 0, 360, n);
  lathe(m, 'inlay', [[R - 0.16, 0.143], [0.01, 0.143]], n, { capA: false, capB: false, solid: false });
  for (let i = 0; i < 24; i++) plainBox(m, 'brass', [-0.012, 0, R - 0.15], [0.012, 0.012, R - (i % 6 ? 0.09 : 0.05)], frame([0, 0.14, 0], (i / 24) * 360), ['-y']);
}

/** 靶場的黃銅線：嵌在石板裡，兩側有淺石邊。沿 x。 */
function buildLaneLine(m: RuinMesh, p: { length: number; ticks: number }): void {
  const L = p.length / 2;
  plainBox(m, 'inlay', [-L, 0, -0.2], [L, 0.034, 0.2], IDENTITY, ['-y']);
  plainBox(m, 'brass', [-L, 0, -0.06], [L, 0.042, 0.06], IDENTITY, ['-y']);
  const n = Math.round(p.ticks);
  for (let i = 0; i <= n; i++) plainBox(m, 'brass', [lerp(-L, L, i / Math.max(1, n)) - 0.025, 0, -0.2], [lerp(-L, L, i / Math.max(1, n)) + 0.025, 0.04, 0.2], IDENTITY, ['-y']);
}

/** 隱藏平台的外觀：缺角的石板邊、底下撕開的石塊與鏈環、一盞長明燈（碰撞是生成器的 4 × 0.4 × 4 平台）。原點 = 頂面中央。 */
function buildHiddenLedge(m: RuinMesh, p: { half: number }, c: RuinContext): void {
  const { rng } = c;
  const h = p.half;
  // 四邊的石條：每邊幾塊，長短不一、有的缺了。
  for (let side = 0; side < 4; side++) {
    const f = frame([0, 0, 0], side * 90);
    let x = -h;
    while (x < h - 0.2) {
      const l = Math.min(h - x, rng.range(0.7, 1.5));
      const out = rng.range(0.05, 0.26);
      if (!rng.chance(0.14)) boxOf(m, 'stone', [x + 0.02, -0.42 - rng.range(0, 0.22), h - 0.04], [x + l - 0.02, -0.015, h + out], { bevel: 0.045, frame: f });
      x += l;
    }
  }
  // 底面撕開的石塊：中間最深。
  for (let i = 0; i < (c.detail === 2 ? 11 : 6); i++) {
    const [x, z] = [rng.range(-0.72, 0.72) * h, rng.range(-0.72, 0.72) * h];
    const d = (1 - Math.hypot(x, z) / (h * 1.2)) * 1.5 + 0.25;
    lathe(m, i % 3 ? 'stone' : 'core', [[0.02, -d], [rng.range(0.3, 0.5), -d * 0.5], [rng.range(0.5, 0.75), 0]], 5, { frame: frame([x, -0.38, z], rng.range(0, 90)), crease: 10 });
  }
  // 角落的長明燈。
  const g = frame([h - 0.42, 0, -h + 0.42], 20);
  boxOf(m, 'stone', [-0.2, 0, -0.2], [0.2, 0.16, 0.2], { bevel: 0.03, frame: g });
  lathe(m, 'brass', [[0.07, 0.16], [0.05, 0.3], [0.17, 0.42], [0.19, 0.5]], 8, { frame: g, capA: false });
  lathe(m, 'lamp', [[0.13, 0.47], [0.11, 0.6], [0.015, 0.82]], 7, { frame: g, capA: false, capB: false });
}

export const TRIAL: readonly RuinDef[] = [
  defineRuin<CarveParams>({ kind: 'carveLine', label: '互動刻線', group: 'wall', limit: (p) => 120 + Math.ceil(p.length / p.step) * 24, defaults: { length: 10, width: 0.9, step: 2, dir: 1, pitch: -1 }, variants: [{ label: '跑牆', params: {} }, { label: '滑鏟坡', params: { pitch: 15 } }], bounds: (p) => p.pitch >= 0 ? slopeBounds(p) : ({ min: [-p.length / 2 - 0.05, -p.width / 2 - 0.2, 0], max: [p.length / 2 + 0.05, p.width / 2 + 0.2, 0.04] }), build: buildCarve }),
  defineRuin<{ radius: number }>({ kind: 'hookMark', label: '抓鉤環紋', group: 'wall', limit: cap(900), defaults: { radius: 1.2 }, variants: [{ label: '塔面', params: {} }], bounds: (p) => ({ min: [-p.radius * 1.2, -p.radius * 1.2, 0], max: [p.radius * 1.2, p.radius * 1.2, 0.07] }), build: buildHookMark }),
  defineRuin<TrialGateParams>({ kind: 'trialGate', label: '試煉石門', group: 'arch', limit: cap(900), defaults: { width: 5, height: 3.4, drop: 0, icon: 'run', relief: false }, options: { icon: ICONS }, variants: ICONS.map((i) => ({ label: i, params: { icon: i } })), bounds: (p) => ({ min: [-p.width / 2 - 0.6, -p.drop - 0.02, -0.46], max: [p.width / 2 + 0.6, p.height + 2.75, 0.42] }), build: buildTrialGate }),
  defineRuin<{ value: number; size: number }>({ kind: 'floorNumber', label: '地面刻字', group: 'ground', limit: cap(260), defaults: { value: 25, size: 1.2 }, variants: [{ label: '距離', params: {} }], bounds: (p) => ({ min: [-p.size * 1.5, 0, -p.size * 0.75], max: [p.size * 1.5, 0.03, p.size * 0.75] }), build: buildFloorNumber }),
  defineRuin<{ radius: number }>({ kind: 'lessonDais', label: '識別教學石台', group: 'ground', limit: cap(1100), defaults: { radius: 1.3 }, variants: [{ label: '石台', params: {} }], bounds: (p) => ({ min: [-p.radius - 0.2, 0, -p.radius - 0.2], max: [p.radius + 0.2, 0.17, p.radius + 0.2] }), build: buildLessonDais }),
  defineRuin<{ half: number }>({ kind: 'hiddenLedge', label: '隱藏平台', group: 'ground', limit: cap(1250), defaults: { half: 2 }, variants: [{ label: '平台', params: {} }], bounds: (p) => ({ min: [-p.half - 0.32, -2.3, -p.half - 0.32], max: [p.half + 0.32, 0.9, p.half + 0.32] }), build: buildHiddenLedge }),
  defineRuin<{ length: number; ticks: number }>({ kind: 'laneLine', label: '射擊線', group: 'ground', limit: cap(420), defaults: { length: 28, ticks: 14 }, variants: [{ label: '靶場', params: {} }], bounds: (p) => ({ min: [-p.length / 2 - 0.05, 0, -0.22], max: [p.length / 2 + 0.05, 0.05, 0.22] }), build: buildLaneLine }),
];
