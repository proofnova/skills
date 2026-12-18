// What the app regression suite checks on each screen for each theme (evaluated in the app's page): large areas left
// bright in a dark theme, and text whose contrast with what is behind it is too low to read (below 2.6:1).
export const pageAudit = `(() => {
  const parse = text => { const m = /rgba?\\(([^)]+)\\)/.exec(text); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return {r, g, b, a}; };
  const lum = ({r, g, b}) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const page = parse(getComputedStyle(document.documentElement).backgroundColor) ?? {r: 255, g: 255, b: 255, a: 1};
  // What is behind a text: the colors of it and its parents down to an opaque one (null under a gradient or image, which
  // the color alone does not tell).
  const bgOf = el => { const stack = []; for (let e = el; e; e = e.parentElement) { const st = getComputedStyle(e); if (st.backgroundImage !== 'none') return null; const c = parse(st.backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= .95) break; } }
    let base = page.a > 0 ? page : {r: 255, g: 255, b: 255}; for (const c of stack.reverse()) base = {r: base.r * (1 - c.a) + c.r * c.a, g: base.g * (1 - c.a) + c.g * c.a, b: base.b * (1 - c.a) + c.b * c.a}; return base; };
  const dark = document.documentElement.dataset.themeMode === 'dark';
  const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight * 3 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > .2; };
  const name = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + [...el.classList].slice(0, 2).map(c => '.' + c).join('');
  const bright = [], low = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el) || el.closest('svg,canvas,img,video,.theme-swatch,.theme-option,.icon-theme-preview,.console-image-preview')) continue;
    const s = getComputedStyle(el), own = parse(s.backgroundColor), r = el.getBoundingClientRect();
    if (dark && own && own.a > .8 && lum(own) > .5 && s.backgroundImage === 'none' && r.width * r.height > 6000) bright.push(name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + s.backgroundColor);
    if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const fg = parse(s.color); if (!fg) continue;
    const behind = bgOf(el); if (!behind) continue;
    const cr = ratio(fg, behind);
    if (cr < 2.6) low.push(name(el) + ' "' + el.textContent.trim().slice(0, 24) + '" ' + cr.toFixed(2));
  }
  // The list a select box opens: its options' text on their own background.
  for (const select of document.querySelectorAll('select')) {
    const option = select.options[0]; if (!option) continue;
    const so = getComputedStyle(option), fg = parse(so.color), bg = parse(so.backgroundColor);
    if (fg && bg && bg.a > .5 && ratio(fg, bg) < 4.5) low.push('option ' + name(select) + ' "' + option.textContent.trim().slice(0, 24) + '" ' + ratio(fg, bg).toFixed(2));
    if (dark && bg && bg.a > .5 && lum(bg) > .5) bright.push('option ' + name(select) + ' ' + so.backgroundColor);
  }
  return {bright: [...new Set(bright)], low: [...new Set(low)]};
})()`;
// The text of a low-contrast entry, to compare one theme with the app's own look (SNC 라이트).
export const lowText = entry => entry.split(' "')[1]?.split('"')[0] ?? entry;
