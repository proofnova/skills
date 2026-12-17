import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {codeFonts, defaults, fontFiles, fonts, iconThemes, loadAppearance, recolorValue, refontValue, saveAppearance, themes} from '../web/appearance.mjs';

const web = path.resolve(import.meta.dirname, '../web');
const theme = id => themes.find(item => item.id === id);
const memory = () => { const map = new Map(); return {getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value))}; };

test('화면 설정: 저장한 테마·아이콘·글꼴을 다시 읽고, 모르는 값은 기본으로 둔다', () => {
  const storage = memory();
  assert.deepEqual(loadAppearance(storage), defaults);
  saveAppearance({theme: 'dracula', icons: 'material', font: 'd2coding', codeFont: 'jetbrains-mono'}, storage);
  assert.deepEqual(loadAppearance(storage), {theme: 'dracula', icons: 'material', font: 'd2coding', codeFont: 'jetbrains-mono'});
  storage.setItem('snc.appearance', JSON.stringify({theme: 'made-up', icons: 'x', font: 1, codeFont: null}));
  assert.deepEqual(loadAppearance(storage), defaults);
  storage.setItem('snc.appearance', '{broken');
  assert.deepEqual(loadAppearance(storage), defaults);
  assert.deepEqual(loadAppearance({getItem() { throw new Error('blocked'); }}), defaults);
  // Slack, Material Theme and more are offered, each with a distinct id; both icon themes.
  assert.equal(new Set(themes.map(item => item.id)).size, themes.length);
  for (const group of ['SNC', 'Slack', 'Material Theme', '추가 테마']) assert.ok(themes.some(item => item.group === group), group);
  assert.deepEqual(iconThemes.map(item => item.id), ['basic', 'material']);
});

test('테마 색: 앱의 파란 회색은 테마의 바탕색으로, 파란 강조색은 테마 강조색으로 바뀌고 상태 색과 투명도는 그대로다', () => {
  const dracula = theme('dracula');
  // The dark base's page and panel become Dracula's (hue ~231, darker to lighter kept in order).
  const page = recolorValue('#080d16', dracula), panel = recolorValue('#101724', dracula);
  assert.notEqual(page, '#080d16');
  const lightness = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return (Math.max(r, g, b) + Math.min(r, g, b)) / 510; };
  assert.ok(Math.abs(lightness(page) - .18) < .03, page);
  assert.ok(lightness(panel) > lightness(page));
  // The accent becomes the theme's accent (purple for Dracula), in hex and in rgb() as the browser writes it.
  assert.equal(recolorValue('#3478ee', dracula), recolorValue('rgb(52, 120, 238)', dracula));
  const [r, , b] = [1, 3, 5].map(i => parseInt(recolorValue('#3478ee', dracula).slice(i, i + 2), 16));
  assert.ok(r > 120 && b > 200, 'purple');
  // Alpha stays; green, red and amber (states) stay; values without colors stay.
  assert.match(recolorValue('#ffffff12', dracula), /^#[0-9a-f]{6}12$/u);
  for (const kept of ['#28a745', '#e5484d', '#f5a524', 'rgba(229, 72, 77, 0.4)', '1px solid transparent', 'var(--line)'])
    assert.equal(recolorValue(kept, dracula), kept, kept);
  // A gradient or shadow with several colors has each one changed.
  assert.equal(recolorValue('linear-gradient(#080d16, #3478ee)', dracula), `linear-gradient(${page}, ${recolorValue('#3478ee', dracula)})`);
  // The SNC themes are the app's own colors.
  assert.equal(recolorValue('#080d16', theme('snc-dark')), '#080d16');
  assert.equal(recolorValue('#235fc1', theme('snc-light')), '#235fc1');
  // A sheet written for the light look only (MCP & API) turns dark in a dark theme, SNC 다크 included: white panels
  // become dark, its dark text light; white written by name too.
  for (const id of ['dracula', 'snc-dark', 'material-default']) {
    const panel = recolorValue('#f9fbff', theme(id), true), text = recolorValue('#27445e', theme(id), true);
    assert.ok(lightness(panel) < .3 && lightness(text) > .7, `${id}: ${panel} ${text}`);
    assert.ok(lightness(recolorValue('background: white', theme(id), true).slice(-7)) < .3, id);
  }
  assert.equal(recolorValue('#f9fbff', theme('github-light'), true), recolorValue('#f9fbff', theme('github-light')), 'light themes do not turn it');
  // A light accent shade keeps its brightness in a theme whose accent is green or cyan (readable as before).
  const luminanceOf = hex => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  for (const shade of ['#5aa9ff', '#8ab4ff', '#1d4f9e'])
    assert.ok(Math.abs(luminanceOf(recolorValue(shade, theme('material-lighter'))) - luminanceOf(shade)) < .08, shade);
  assert.equal(recolorValue('#235fc1', theme('material-lighter')), theme('material-lighter').accent);
  // A light theme keeps text dark and the page light.
  const lighter = theme('github-light');
  assert.ok(lightness(recolorValue('#182a41', lighter)) < .25);
  assert.ok(lightness(recolorValue('#f0f6fc', lighter)) > .95);
});

test('글꼴: 고른 화면 글꼴은 모든 글꼴 지정에, 코드 글꼴은 고정폭 지정에만 들어가고 앱 안의 파일로 제공된다', () => {
  const chosen = {font: 'd2coding', codeFont: 'jetbrains-mono'};
  assert.equal(refontValue("SNC, Arial, 'Malgun Gothic', sans-serif", chosen), 'var(--font-ui)');
  assert.equal(refontValue("Consolas, 'Liberation Mono', monospace", chosen), 'var(--font-code)');
  assert.equal(refontValue('var(--font-heading)', chosen), 'var(--font-heading)');
  assert.equal(refontValue('Arial, sans-serif', defaults), 'Arial, sans-serif');
  assert.equal(refontValue('Consolas, monospace', {font: 'd2coding', codeFont: 'default'}), 'Consolas, monospace');
  // Every font is a file in assets/fonts/d2codingfont-master (no font of the PC is needed), served by the app and
  // declared in themes.css; the OFL licences are beside them.
  const desktop = readFileSync(path.resolve(web, '../desktop.mjs'), 'utf8');
  const sheet = readFileSync(path.join(web, 'themes.css'), 'utf8');
  for (const {family, file} of fontFiles) {
    assert.ok(existsSync(path.join(web, file)), file);
    assert.ok(desktop.includes(path.basename(file)), 'served: ' + file);
    assert.ok(sheet.includes(`font-family:'${family}';src:url('${file}')`), 'declared: ' + file);
  }
  for (const licence of ['OFL-D2Coding.txt', 'OFL-Nanum.txt', 'OFL-Pretendard.txt', 'OFL-JetBrainsMono.txt'])
    assert.ok(existsSync(path.join(web, 'assets/fonts/d2codingfont-master', licence)), licence);
  const families = new Set([...fontFiles.map(item => item.family), 'SUIT Variable', 'SUITE Variable']);
  for (const item of [...fonts, ...codeFonts].filter(item => item.stack))
    assert.ok(families.has(item.stack.split(',')[0].replaceAll("'", '')), item.id);
});
