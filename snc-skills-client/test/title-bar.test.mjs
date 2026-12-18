import assert from 'node:assert/strict';
import test from 'node:test';
import {customTitleBar, defaultTitleBar, titleBarCss, titleBarHeight, titleBarScript, validTitleBar} from '../title-bar.mjs';
import {titleBarColors} from '../web/appearance.mjs';

test('창 제목 줄: Windows·Linux에서 앱이 그리고, macOS는 원래 제목 표시줄을 둔다', () => {
  assert.equal(customTitleBar('win32'), true);
  assert.equal(customTitleBar('linux'), true);
  assert.equal(customTitleBar('darwin'), false);
});

test('창 제목 줄: 화면이 보낸 색은 #rrggbb 두 개만 받고, 나머지는 버린다', () => {
  assert.deepEqual(validTitleBar({color: '#4A154B', ink: '#EEF3F9'}), {color: '#4a154b', ink: '#eef3f9'});
  for (const value of [null, {}, {color: 'red', ink: '#ffffff'}, {color: '#123', ink: '#ffffff'}, {color: '#123456', ink: 'url(x)'},
    {color: '#123456;}body{display:none', ink: '#ffffff'}])
    assert.equal(validTitleBar(value), null);
});

test('창 제목 줄: 테마 색(--title-bar-bg)을 따르고, 없으면 저장한 색, 화면은 그 아래부터', () => {
  const css = titleBarCss({color: '#4a154b', ink: '#eef3f9'});
  assert.match(css, new RegExp(`--title-bar-h:${titleBarHeight}px`));
  assert.match(css, /background:var\(--title-bar-bg,#4a154b\)/);
  assert.match(css, /color:var\(--title-bar-ink,#eef3f9\)/);
  assert.match(css, /-webkit-app-region:drag/);
  assert.match(css, /button\{-webkit-app-region:no-drag/);
  assert.match(titleBarCss(), new RegExp(defaultTitleBar.color));
  // The menu buttons (SNC·편집) ask the app for the same menus as the window's menu bar.
  assert.match(titleBarScript, /\['snc','SNC'\],\['edit','편집'\]/);
  assert.match(titleBarScript, /fetch\('\/window\/menu'/);
});

test('창 제목 줄 색: 메뉴(사이드바) 배경, 투명하면 화면 배경, 글자는 그 위에서 읽히는 색', () => {
  const page = backgrounds => ({
    querySelector: selector => selector === '.sidebar' ? {name: 'sidebar'} : null,
    body: {name: 'body'},
    defaultView: {getComputedStyle: element => ({backgroundColor: backgrounds[element.name]})},
  });
  assert.deepEqual(titleBarColors(page({sidebar: 'rgb(74, 21, 75)', body: 'rgb(255, 255, 255)'})), {color: '#4a154b', ink: '#eef3f9'});
  assert.deepEqual(titleBarColors(page({sidebar: 'rgba(0, 0, 0, 0)', body: 'rgb(240, 246, 252)'})), {color: '#f0f6fc', ink: '#1d2a3a'});
  assert.equal(titleBarColors({querySelector: () => null, body: null, defaultView: null}), null);
});
