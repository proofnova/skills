// 화면 테마·아이콘 테마·글꼴 (설정 › 화면). Everything is inside the app (the fonts in assets/fonts/d2codingfont-master),
// so every PC offers the same choices, offline too. The choice is kept on this PC (localStorage).
//
// The app's style sheets name their colors directly (hundreds of them), so a theme is applied to the whole app by
// recoloring those sheets in place: the blue-gray neutrals take the theme's neutral hue and background lightness, the
// blue accents take the theme's accent; other colors (green, red, amber: states) stay. The light themes recolor the
// light layer (theme.css), the dark themes the app's dark base with that layer off. Fonts work the same way: every
// font-family in the sheets becomes the chosen screen font, or the chosen code font where a monospace one was named.

export const themes = [
  {id: 'snc-light', name: 'SNC 라이트', group: 'SNC', mode: 'light', swatch: ['#f0f6fc', '#f8fbff', '#235fc1']},
  {id: 'snc-dark', name: 'SNC 다크', group: 'SNC', mode: 'dark', swatch: ['#080d16', '#0a101b', '#3478ee']},
  {id: 'slack-aubergine', name: 'Aubergine', group: 'Slack', mode: 'light', neutral: [300, .1], bg: .975, accent: '#1264a3',
    side: {bg: '#3f0e40', ink: '#ffffff', muted: '#d7c6d8', active: '#1164a3', line: '#ffffff1f'}, swatch: ['#f8f5f8', '#3f0e40', '#1264a3']},
  {id: 'slack-ochin', name: 'Ochin', group: 'Slack', mode: 'light', neutral: [212, .14], bg: .97, accent: '#4f86c6',
    side: {bg: '#303e4d', ink: '#ffffff', muted: '#c4cfdb', active: '#6698c8', line: '#ffffff1f'}, swatch: ['#f4f6f8', '#303e4d', '#6698c8']},
  {id: 'slack-hoth', name: 'Hoth', group: 'Slack', mode: 'light', neutral: [240, .08], bg: .975, accent: '#2d9ee0', swatch: ['#f8f8fa', '#ffffff', '#2d9ee0']},
  {id: 'slack-dark', name: 'Slack Dark', group: 'Slack', mode: 'dark', neutral: [216, .07], bg: .1, accent: '#1d9bd1', swatch: ['#1a1d21', '#19171d', '#1d9bd1']},
  {id: 'material-default', name: 'Material', group: 'Material Theme', mode: 'dark', neutral: [200, .19], bg: .18, accent: '#26a69a', swatch: ['#263238', '#1e272c', '#80cbc4']},
  {id: 'material-ocean', name: 'Ocean', group: 'Material Theme', mode: 'dark', neutral: [230, .27], bg: .08, accent: '#3d7eff', swatch: ['#0f111a', '#090b10', '#84ffff']},
  {id: 'material-palenight', name: 'Palenight', group: 'Material Theme', mode: 'dark', neutral: [229, .2], bg: .2, accent: '#9c6ade', swatch: ['#292d3e', '#202331', '#c792ea']},
  {id: 'material-darker', name: 'Darker', group: 'Material Theme', mode: 'dark', neutral: [0, 0], bg: .13, accent: '#f57c00', swatch: ['#212121', '#1a1a1a', '#ff9800']},
  {id: 'material-lighter', name: 'Lighter', group: 'Material Theme', mode: 'light', neutral: [0, 0], bg: .975, accent: '#00897b', swatch: ['#fafafa', '#ffffff', '#00897b']},
  {id: 'one-dark', name: 'One Dark Pro', group: '추가 테마', mode: 'dark', neutral: [220, .13], bg: .18, accent: '#4d8fe0', swatch: ['#282c34', '#21252b', '#61afef']},
  {id: 'dracula', name: 'Dracula', group: '추가 테마', mode: 'dark', neutral: [231, .15], bg: .18, accent: '#9d6ff2', swatch: ['#282a36', '#21222c', '#bd93f9']},
  {id: 'monokai', name: 'Monokai', group: '추가 테마', mode: 'dark', neutral: [70, .08], bg: .14, accent: '#6a9a1f', swatch: ['#272822', '#1e1f1c', '#a6e22e']},
  {id: 'nord', name: 'Nord', group: '추가 테마', mode: 'dark', neutral: [220, .16], bg: .22, accent: '#5e81ac', swatch: ['#2e3440', '#272c36', '#88c0d0']},
  {id: 'github-light', name: 'GitHub Light', group: '추가 테마', mode: 'light', neutral: [210, .12], bg: .985, accent: '#0969da', swatch: ['#f6f8fa', '#ffffff', '#0969da']},
  {id: 'github-dark', name: 'GitHub Dark', group: '추가 테마', mode: 'dark', neutral: [215, .28], bg: .06, accent: '#2f81f7', swatch: ['#0d1117', '#010409', '#2f81f7']},
  {id: 'solarized-light', name: 'Solarized Light', group: '추가 테마', mode: 'light', neutral: [44, .6], bg: .94, accent: '#268bd2', swatch: ['#fdf6e3', '#eee8d5', '#268bd2']},
  {id: 'solarized-dark', name: 'Solarized Dark', group: '추가 테마', mode: 'dark', neutral: [192, .9], bg: .1, accent: '#268bd2', swatch: ['#002b36', '#073642', '#268bd2']},
];

export const iconThemes = [
  {id: 'basic', name: '기본', description: '단색 선 아이콘'},
  {id: 'material', name: 'Material Icon Theme', description: '파일 종류·폴더 이름마다 색이 다른 아이콘'},
];

const folder = '/assets/fonts/d2codingfont-master/';
// value: the font-family stack (each with a Korean font after it for the letters a Latin font lacks).
export const fonts = [
  {id: 'default', name: '기본 (SUIT)', stack: null},
  {id: 'pretendard', name: 'Pretendard', stack: "'Pretendard Variable','SUIT Variable',sans-serif"},
  {id: 'nanum-gothic', name: '나눔고딕', stack: "'NanumGothic','SUIT Variable',sans-serif"},
  {id: 'suite', name: 'SUITE', stack: "'SUITE Variable','SUIT Variable',sans-serif"},
  {id: 'd2coding', name: 'D2Coding', stack: "'D2Coding','SUIT Variable',monospace"},
  {id: 'nanum-gothic-coding', name: '나눔고딕코딩', stack: "'NanumGothicCoding','D2Coding',monospace"},
  {id: 'jetbrains-mono', name: 'JetBrains Mono', stack: "'JetBrains Mono','D2Coding',monospace"},
];
export const codeFonts = [
  {id: 'default', name: '기본 (Consolas 등)', stack: null},
  {id: 'd2coding', name: 'D2Coding', stack: "'D2Coding',monospace"},
  {id: 'nanum-gothic-coding', name: '나눔고딕코딩', stack: "'NanumGothicCoding','D2Coding',monospace"},
  {id: 'jetbrains-mono', name: 'JetBrains Mono', stack: "'JetBrains Mono','D2Coding',monospace"},
  {id: 'pretendard', name: 'Pretendard', stack: "'Pretendard Variable','D2Coding',sans-serif"},
];
// The files of each font (all in assets/fonts/d2codingfont-master, OFL licensed; see the OFL-*.txt beside them).
export const fontFiles = [
  ['D2Coding', 'D2Coding-Regular.ttf', 400], ['D2Coding', 'D2Coding-Bold.ttf', 700],
  ['NanumGothicCoding', 'NanumGothicCoding-Regular.ttf', 400], ['NanumGothicCoding', 'NanumGothicCoding-Bold.ttf', 700],
  ['NanumGothic', 'NanumGothic-Regular.ttf', 400], ['NanumGothic', 'NanumGothic-Bold.ttf', 700],
  ['JetBrains Mono', 'JetBrainsMono-Regular.woff2', 400], ['JetBrains Mono', 'JetBrainsMono-Bold.woff2', 700],
  ['Pretendard Variable', 'PretendardVariable.woff2', '45 920'],
].map(([family, file, weight]) => ({family, file: folder + file, weight}));

export const defaults = {theme: 'snc-light', icons: 'basic', font: 'default', codeFont: 'default'};
const key = 'snc.appearance';
export function loadAppearance(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(key) ?? 'null') ?? {};
    return {
      theme: themes.some(item => item.id === saved.theme) ? saved.theme : defaults.theme,
      icons: iconThemes.some(item => item.id === saved.icons) ? saved.icons : defaults.icons,
      font: fonts.some(item => item.id === saved.font) ? saved.font : defaults.font,
      codeFont: codeFonts.some(item => item.id === saved.codeFont) ? saved.codeFont : defaults.codeFont,
    };
  } catch { return {...defaults}; }
}
export function saveAppearance(choice, storage = globalThis.localStorage) {
  try { storage?.setItem(key, JSON.stringify(choice)); } catch { /* kept for this window only */ }
}

// ── Colors ──
const hexColor = /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/giu;
const rgbColor = /rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*(?:,\s*(\d*\.?\d+)\s*)?\)/giu;
function parseHex(text) {
  let hex = text.slice(1);
  if (hex.length <= 4) hex = [...hex].map(char => char + char).join('');
  const value = n => parseInt(hex.slice(n, n + 2), 16) / 255;
  return {r: value(0), g: value(2), b: value(4), a: hex.length === 8 ? value(6) : 1};
}
function toHsl({r, g, b}) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return {h: 0, s: 0, l, c: 0};
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return {h: h * 60, s, l, c: d};
}
function fromHsl(h, s, l) {
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return {r: f(0), g: f(8), b: f(4)};
}
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const byte = value => Math.round(clamp(value) * 255).toString(16).padStart(2, '0');
const hexOf = ({r, g, b}, a = 1) => '#' + byte(r) + byte(g) + byte(b) + (a < 1 ? byte(a) : '');

// Relative luminance (WCAG), and the lightness at which a hue and saturation reach a luminance.
const channel = v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
export const luminance = ({r, g, b}) => .2126 * channel(r) + .7152 * channel(g) + .0722 * channel(b);
function withLuminance(h, s, target) {
  let low = 0, high = 1;
  for (let step = 0; step < 24; step++) { const middle = (low + high) / 2; if (luminance(fromHsl(h, s, middle)) < target) low = middle; else high = middle; }
  return fromHsl(h, s, (low + high) / 2);
}
// The app's accents (the light layer's and the dark base's), which the theme's accent replaces.
const accentReference = Object.fromEntries([['light', '#235fc1'], ['dark', '#3478ee']].map(([mode, hex]) => [mode, {lum: luminance(parseHex(hex)), s: toHsl(parseHex(hex)).s}]));
// The app's own colors: blue-gray neutrals (hue 190–260, low chroma, or gray) and blue accents.
const blue = h => h >= 190 && h <= 260;
// Where the app's backgrounds sit (darkest of the dark base, lightest page of the light layer) and its accent lightness.
const base = {dark: {bg: .06, accent: .56}, light: {bg: .965, accent: .45}};
// invert: a color of a sheet written for the light look only (it has no dark counterpart), shown in a dark theme:
// its lightness is turned around first (white panels become dark panels, dark text light text).
export function themeColor(color, theme, invert = false) {
  let {h, s, l, c} = toHsl(color);
  const accent = theme.accentHsl ??= toHsl(parseHex(theme.accent));
  const ref = base[theme.mode];
  if (c >= .3 && blue(h)) {
    // The app's accent itself becomes the theme's accent; its lighter and darker shades keep their own brightness
    // (luminance, not HSL lightness: a cyan or green is far brighter than a blue of the same lightness), so text and
    // marks drawn in them stay as readable as before.
    const reference = accentReference[invert ? 'light' : theme.mode];
    const themeLum = theme.accentLum ??= luminance(parseHex(theme.accent));
    if (invert) return withLuminance(accent.h, accent.s, themeLum);
    const own = luminance(color);
    const near = Math.max(0, 1 - Math.abs(Math.log((own + .05) / (reference.lum + .05))) / 1.2);
    const target = Math.exp(Math.log(own + .05) + near * (Math.log(themeLum + .05) - Math.log(reference.lum + .05))) - .05;
    return withLuminance(accent.h, clamp(accent.s * s / reference.s), clamp(target));
  }
  if (c >= .3 || (!blue(h) && s > .12 && c > .03)) return null;
  if (invert) l = clamp(1.14 - l);
  const [hue, saturation] = theme.neutral;
  let lightness;
  if (theme.mode === 'dark') lightness = l + (theme.bg - ref.bg) * (1 - l) / (1 - ref.bg);
  else lightness = l >= ref.bg ? theme.bg + (l - ref.bg) * (1 - theme.bg) / (1 - ref.bg) : l * theme.bg / ref.bg;
  // The backgrounds take the theme's tint; text (the other end of the lightness range) keeps little of it.
  const background = theme.mode === 'dark' ? 1 - lightness : lightness;
  return fromHsl(hue, saturation * background ** 2, clamp(lightness));
}
// SNC 다크 keeps the dark base as it is; a light-only sheet still needs turning dark in it.
const sncDark = {mode: 'dark', neutral: [217, .42], bg: .06, accent: '#3478ee'};
export function recolorValue(value, theme, invert = false) {
  invert &&= theme?.mode === 'dark';
  if (invert && !theme.neutral) theme = sncDark;
  if (!theme?.neutral) return value;
  // white and black written by name (input backgrounds, button text) are colors like any other.
  return value.replace(/(?<![\w-])(white|black)(?![\w-])/giu, name => name.toLowerCase() === 'white' ? '#ffffff' : '#000000').replace(hexColor, text => {
    const color = parseHex(text);
    const next = themeColor(color, theme, invert);
    return next ? hexOf(next, color.a) : text;
  }).replace(rgbColor, (text, r, g, b, a) => {
    const alpha = a === undefined ? 1 : Number(a);
    const next = themeColor({r: r / 255, g: g / 255, b: b / 255}, theme, invert);
    return next ? hexOf(next, alpha) : text;
  });
}

// ── Fonts ──
const monospace = /monospace|consolas|courier|cascadia|menlo|monaco|liberation mono|ui-monospace/iu;
export function refontValue(value, choice) {
  if (/var\(--font/u.test(value)) return value;
  if (monospace.test(value)) return choice.codeFont !== 'default' ? 'var(--font-code)' : value;
  return choice.font !== 'default' ? 'var(--font-ui)' : value;
}

// ── Applying ──
// The app's sheets that take a theme (the print sheet of PDF reports keeps its own colors and fonts).
const appSheet = sheet => /\/(?:style|organization|typography|console|workspace|theme|integrations|history-map)\.css$/u.test(sheet.href ?? '');
// Sheets written for the light look only (loaded after the light layer, with no dark base of their own).
const lightOnly = sheet => /\/integrations\.css$/u.test(sheet.href ?? '');
const originals = new WeakMap();
let current = null;
function eachStyle(rules, visit) {
  for (const rule of rules) {
    // @font-face names a font (its family is not a choice of font).
    if (rule.style && rule.constructor?.name !== 'CSSFontFaceRule') visit(rule.style);
    if (rule.cssRules) eachStyle(rule.cssRules, visit);
  }
}
function restyle(document, choice, theme) {
  for (const sheet of document.styleSheets) {
    if (!appSheet(sheet)) continue;
    const invert = lightOnly(sheet);
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    eachStyle(rules, style => {
      let kept = originals.get(style);
      for (let index = 0; index < style.length; index++) {
        const property = style[index];
        const value = kept?.[property] ?? style.getPropertyValue(property);
        const font = property === 'font-family';
        if (!font && !/#|rgb|(?<![\w-])(?:white|black)(?![\w-])/iu.test(value)) continue;
        const next = font ? refontValue(value, choice) : recolorValue(value, theme, invert);
        if (next === style.getPropertyValue(property)) continue;
        if (!kept) originals.set(style, kept = {});
        kept[property] ??= value;
        style.setProperty(property, next, style.getPropertyPriority(property));
      }
    });
  }
}
export function applyAppearance(choice, document = globalThis.document) {
  const theme = themes.find(item => item.id === choice.theme) ?? themes[0];
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.themeMode = theme.mode;
  root.dataset.icons = choice.icons;
  root.style.colorScheme = theme.mode;
  const font = fonts.find(item => item.id === choice.font)?.stack;
  const code = codeFonts.find(item => item.id === choice.codeFont)?.stack;
  for (const [name, value] of [['--font-ui', font], ['--font-heading', font], ['--font-code', code]]) {
    if (value) root.style.setProperty(name, value); else root.style.removeProperty(name);
  }
  // A colored sidebar (Slack's look): its colors as variables for themes.css.
  for (const part of ['bg', 'ink', 'muted', 'active', 'line'])
    if (theme.side) root.style.setProperty('--side-' + part, theme.side[part]); else root.style.removeProperty('--side-' + part);
  if (theme.side) root.dataset.side = 'colored'; else delete root.dataset.side;
  // The light layer is the app's light look; the dark themes are the dark base under it.
  // The sheet itself is turned off (not its <link>: that would load it again, as a new sheet, when turned back on).
  const layer = document.querySelector('link[href="/theme.css"]');
  if (layer?.sheet) layer.sheet.disabled = theme.mode === 'dark';
  current = {document, choice, theme};
  // The whole screen changes at once: no color transitions while the theme is applied (two frames).
  root.dataset.theming = '';
  const view = document.defaultView;
  view?.requestAnimationFrame?.(() => view.requestAnimationFrame(() => { delete root.dataset.theming; }));
  restyle(document, choice, theme);
  tellWindow(document);
  // The 3D knowledge map draws on a canvas: its background and label colors, as the theme has them.
  const dark = theme.mode === 'dark';
  const paint = value => recolorValue(value, dark && !theme.neutral ? sncDark : theme);
  const inset = dark ? null : getComputedStyle(root).getPropertyValue('--theme-inset').trim();
  root.style.setProperty('--map-bg', dark ? paint('#0b1220') : inset || paint('#edf4fb'));
  root.style.setProperty('--map-ink', dark ? paint('#e3ecf8') : paint('#182a41'));
  root.style.setProperty('--map-halo', dark ? '#000000' : '#ffffff');
  // The list a select box opens (모델·추론 수준 and every other select): the theme's panel and text colors.
  root.style.setProperty('--option-bg', dark ? paint('#101a2a') : paint('#ffffff'));
  root.style.setProperty('--option-ink', dark ? paint('#e3ecf8') : paint('#182a41'));
  root.style.setProperty('--option-pick', dark ? paint('#1f3a62') : paint('#dbe8fb'));
  // A sheet still loading is themed once it has loaded, with the choice made last.
  for (const link of document.querySelectorAll('link[rel=stylesheet]'))
    if (!link.sheet && !link.dataset.themeWait) {
      link.dataset.themeWait = '1';
      link.addEventListener('load', () => {
        if (link.getAttribute('href') === '/theme.css') link.sheet.disabled = current.theme.mode === 'dark';
        restyle(current.document, current.choice, current.theme);
        tellWindow(current.document);
      }, {once: true});
    }
  return theme;
}

// 창 제목 줄 (데스크톱 앱이 그립니다, title-bar.mjs): the menu's color at the top of the window, with text that reads on it.
export function titleBarColors(document = globalThis.document) {
  const view = document.defaultView;
  for (const element of [document.querySelector?.('.sidebar'), document.body]) {
    if (!element || !view?.getComputedStyle) continue;
    const parts = view.getComputedStyle(element).backgroundColor?.match(/[\d.]+/gu)?.map(Number);
    if (!parts || parts.length < 3 || (parts[3] ?? 1) < .95) continue;
    const color = {r: parts[0] / 255, g: parts[1] / 255, b: parts[2] / 255};
    return {color: hexOf(color), ink: luminance(color) < .18 ? '#eef3f9' : '#1d2a3a'};
  }
  return null;
}
// The line's colors as page variables, and to the app window for its buttons (최소화·최대화·닫기), once per change.
let told = '';
function tellWindow(document) {
  const bar = titleBarColors(document);
  if (!bar) return;
  document.documentElement.style.setProperty('--title-bar-bg', bar.color);
  document.documentElement.style.setProperty('--title-bar-ink', bar.ink);
  const send = document.defaultView?.fetch;
  if (!send || told === bar.color + bar.ink) return;
  told = bar.color + bar.ink;
  send('/window/title-bar', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(bar)}).catch(() => {});
}

// ── Material Icon Theme: a colored icon for each kind of file and for well-known folder names ──
const fileKinds = [
  [/\.(?:m?js|cjs)$/iu, '#f5c400', 'JS', '#2b2b2b'], [/\.(?:ts|mts|cts)$/iu, '#3178c6', 'TS'], [/\.(?:jsx|tsx)$/iu, '#00bcd4', '⚛'],
  [/\.json$/iu, '#f9a825', '{}', '#2b2b2b'], [/\.(?:md|markdown)$/iu, '#42a5f5', 'M'], [/\.py$/iu, '#3572a5', 'PY'],
  [/\.java$/iu, '#e53935', 'J'], [/\.(?:kt|kts)$/iu, '#7f52ff', 'K'], [/\.(?:html?|xhtml)$/iu, '#e44d26', '<>'],
  [/\.(?:css|scss|sass|less)$/iu, '#2196f3', '#'], [/\.(?:png|jpe?g|gif|webp|svg|ico|bmp)$/iu, '#26a69a', '▣'],
  [/\.pdf$/iu, '#e53935', 'PDF'], [/\.(?:xlsx?|csv)$/iu, '#2e7d32', 'X'], [/\.(?:docx?)$/iu, '#1e5bb8', 'W'], [/\.(?:pptx?)$/iu, '#d24726', 'P'],
  [/\.(?:zip|tgz|gz|7z|rar|tar)$/iu, '#8d6e63', 'Z'], [/\.(?:sh|bash|zsh|ps1|bat|cmd)$/iu, '#43a047', '>_'],
  [/\.(?:ya?ml|toml|ini|conf|cfg|env|properties)$/iu, '#9e9e9e', '⚙'], [/\.(?:sql|db|sqlite)$/iu, '#ff7043', 'DB'],
  [/\.(?:go)$/iu, '#00acc1', 'GO'], [/\.(?:rs)$/iu, '#ff7043', 'RS'], [/\.(?:c|h|cpp|hpp|cc|cs)$/iu, '#5c6bc0', 'C'],
  [/\.(?:log|txt)$/iu, '#90a4ae', '≡'], [/(?:^|\/)(?:dockerfile|docker-compose\.ya?ml)$/iu, '#0288d1', '◆'],
  [/(?:^|\/)(?:package(?:-lock)?\.json|\.npmrc)$/iu, '#cb3837', 'N'], [/(?:^|\/)\.git(?:ignore|attributes|modules)$/iu, '#f4511e', 'G'],
];
const folderKinds = [
  [/^(?:src|source|lib|app)$/iu, '#4caf50'], [/^(?:tests?|__tests__|spec|e2e)$/iu, '#00bfa5'], [/^(?:docs?|wiki)$/iu, '#42a5f5'],
  [/^(?:assets|images?|img|static|public|media)$/iu, '#ffb300'], [/^(?:components?|views?|pages?|web|ui)$/iu, '#ffa000'],
  [/^(?:scripts?|bin|tools?)$/iu, '#7cb342'], [/^(?:config|configs?|settings|\.vscode|\.github)$/iu, '#78909c'],
  [/^(?:node_modules|vendor|packages?)$/iu, '#8bc34a'], [/^(?:\.git)$/iu, '#f4511e'], [/^(?:dist|build|out|target|release)$/iu, '#e53935'],
  [/^(?:api|server|backend|services?)$/iu, '#ab47bc'], [/^(?:data|db|database|fixtures)$/iu, '#ff7043'],
];
const ns = 'http://www.w3.org/2000/svg';
// An <svg> for a file or folder named `name` (a path or a name) in the Material style, 16×16.
export function materialIcon(document, name, kind = 'file') {
  const base = String(name ?? '').replace(/[\\/]+$/u, '').split(/[\\/]/u).pop() ?? '';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('material-icon');
  const shape = (tag, attributes) => { const node = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v); svg.append(node); return node; };
  if (kind === 'folder') {
    const color = folderKinds.find(([test]) => test.test(base))?.[1] ?? '#90a4ae';
    shape('path', {d: 'M1.5 3.5A1 1 0 0 1 2.5 2.5h4l1.5 1.5h5.5a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z', fill: color});
    shape('path', {d: 'M1.5 6h13v6.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z', fill: '#ffffff', 'fill-opacity': '.18'});
    svg.dataset.kind = 'folder';
    return svg;
  }
  const [, color = '#90a4ae', label = '', ink = '#ffffff'] = fileKinds.find(([test]) => test.test(base)) ?? [];
  shape('rect', {x: '1.5', y: '1.5', width: '13', height: '13', rx: '3', fill: color});
  if (label) {
    const text = shape('text', {x: '8', y: '11.2', 'text-anchor': 'middle', fill: ink, 'font-size': label.length > 2 ? '5.2' : '6.6',
      'font-weight': '800', 'font-family': 'Arial,sans-serif'});
    text.textContent = label;
  }
  svg.dataset.kind = 'file';
  return svg;
}
export const materialIcons = () => globalThis.document?.documentElement.dataset.icons === 'material';

// ── 설정 › 화면 ──
export const appearanceSettings = () => '<section class="settings-card appearance-settings"></section>';
const escapeText = value => String(value).replace(/[&<>"']/gu, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
export function mountAppearanceSettings(container, {storage = globalThis.localStorage, onChange = () => {}} = {}) {
  if (!container) return;
  const document = container.ownerDocument;
  let choice = loadAppearance(storage);
  const groups = [...new Set(themes.map(theme => theme.group))];
  container.innerHTML = `<h2>화면</h2><p>테마·아이콘·글꼴은 앱 안에 들어 있어 어느 PC에서나 같게 고를 수 있습니다. 고르면 바로 모든 화면에 적용되고 이 PC에 저장됩니다.</p>
    <h3>테마</h3>${groups.map(group => `<div class="theme-group"><b>${escapeText(group)}</b><div class="theme-grid">${themes.filter(theme => theme.group === group).map(theme =>
      `<button type="button" class="theme-option" data-theme-id="${theme.id}" aria-pressed="false"><span class="theme-swatch" style="--accent:${theme.swatch[2]}"><span style="background:${theme.swatch[1]}"></span><span style="background:${theme.swatch[0]}"></span></span>${escapeText(theme.name)}</button>`).join('')}</div></div>`).join('')}
    <h3>아이콘 테마</h3><div class="icon-theme-options">${iconThemes.map(item => `<button type="button" class="icon-theme-option" data-icons="${item.id}" aria-pressed="false"><span class="icon-theme-preview"></span><b>${escapeText(item.name)}</b><small>${escapeText(item.description)}</small></button>`).join('')}</div>
    <h3>글꼴</h3><div class="appearance-row"><label>화면 글꼴 (모든 화면)<select data-font>${fonts.map(item => `<option value="${item.id}">${escapeText(item.name)}</option>`).join('')}</select></label>
    <label>코드 글꼴 (코드·경로·변경점)<select data-code-font>${codeFonts.map(item => `<option value="${item.id}">${escapeText(item.name)}</option>`).join('')}</select></label></div>
    <div class="font-preview">가나다라 한글 글꼴 미리보기 · The quick brown fox 0123<code>const 확인 = items.filter(item =&gt; item.ok); // 0Oo 1lI {}</code></div>
    <p class="appearance-status" role="status"></p>`;
  // Icon previews: the basic line icons stay as text marks; Material draws its colored ones.
  const [basicPreview, materialPreview] = container.querySelectorAll('.icon-theme-preview');
  basicPreview.textContent = '📄 📁';
  for (const [name, kind] of [['app.js', 'file'], ['index.ts', 'file'], ['README.md', 'file'], ['package.json', 'file'], ['src', 'folder'], ['docs', 'folder']])
    materialPreview.append(materialIcon(document, name, kind));
  const status = container.querySelector('.appearance-status');
  const draw = () => {
    for (const button of container.querySelectorAll('[data-theme-id]')) button.setAttribute('aria-pressed', String(button.dataset.themeId === choice.theme));
    for (const button of container.querySelectorAll('[data-icons]')) button.setAttribute('aria-pressed', String(button.dataset.icons === choice.icons));
    container.querySelector('[data-font]').value = choice.font;
    container.querySelector('[data-code-font]').value = choice.codeFont;
  };
  const change = (part, value, label) => {
    choice = {...choice, [part]: value};
    saveAppearance(choice, storage);
    applyAppearance(choice, document);
    draw();
    status.textContent = label + ' 적용했습니다.';
    onChange(choice);
  };
  container.addEventListener('click', event => {
    const theme = event.target.closest('[data-theme-id]');
    if (theme) change('theme', theme.dataset.themeId, `테마 "${themes.find(item => item.id === theme.dataset.themeId)?.name}"`);
    const icons = event.target.closest('[data-icons]');
    if (icons) change('icons', icons.dataset.icons, `아이콘 "${iconThemes.find(item => item.id === icons.dataset.icons)?.name}"`);
  });
  container.querySelector('[data-font]').addEventListener('change', event => change('font', event.target.value, `화면 글꼴 "${fonts.find(item => item.id === event.target.value)?.name}"`));
  container.querySelector('[data-code-font]').addEventListener('change', event => change('codeFont', event.target.value, `코드 글꼴 "${codeFonts.find(item => item.id === event.target.value)?.name}"`));
  draw();
}
