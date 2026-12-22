// 字體大小（M5-07）：把同源樣式表中「隨介面縮放的字級」（font-size／font 含 --u、--s、--sw-ui-scale）乘上 --sw-font-scale。
// 只在字體大小不是 1 時改寫一次樣式表，之後只改變數；預設（1）完全不碰樣式。新介面只要沿用既有的寫法就會跟著縮放，不需要登記。
// 樣式表讀不到（跨來源）時略過。

const SCALED = /var\(--(?:u|s|sw-ui-scale)\b/;
const DONE = '--sw-font-scale';

/** 字級宣告 → 乘上字體倍率；不需要改時回傳 null。 */
export function scaleFontSize(value: string): string | null {
  const v = value.trim();
  if (!v || v.includes(DONE) || !SCALED.test(v)) return null;
  return `calc(${v} * var(${DONE}, 1))`;
}

/** font 簡寫中的字級部分（第一個含縮放變數的 calc(...)）；沒有時回傳 null。 */
export function fontShorthandSize(value: string): string | null {
  const i = value.indexOf('calc(');
  if (i < 0) return null;
  let depth = 0;
  for (let j = i + 4; j < value.length; j++) {
    if (value[j] === '(') depth++;
    else if (value[j] === ')' && --depth === 0) {
      const size = value.slice(i, j + 1);
      return SCALED.test(size) ? size : null;
    }
  }
  return null;
}

function rewriteRules(rules: CSSRuleList): number {
  let n = 0;
  for (const rule of Array.from(rules)) {
    const r = rule as CSSStyleRule & { cssRules?: CSSRuleList };
    if (r.style) {
      const next = scaleFontSize(r.style.getPropertyValue('font-size') || fontShorthandSize(r.style.getPropertyValue('font')) || '');
      if (next) {
        r.style.setProperty('font-size', next);
        n++;
      }
    }
    if (r.cssRules?.length) n += rewriteRules(r.cssRules);
  }
  return n;
}

let rewritten = false;

export function applyFontScale(scale: number, doc: Document = document): void {
  if (scale !== 1 && !rewritten) {
    rewritten = true;
    for (const sheet of Array.from(doc.styleSheets)) {
      try {
        rewriteRules(sheet.cssRules);
      } catch {
        // 跨來源的樣式表：不能讀，略過。
      }
    }
  }
  if (rewritten) doc.documentElement.style.setProperty(DONE, String(scale));
}
