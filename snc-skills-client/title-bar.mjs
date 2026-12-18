// 앱 창의 제목 줄: Windows 제목 표시줄 대신 앱이 그리는 줄이라, 화면 테마의 색을 그대로 따릅니다 (VS Code와 같은 방식).
// 창 조절 단추(최소화·최대화·닫기)는 Electron이 그 위에 그리고(titleBarOverlay), 메뉴(SNC·편집)는 이 줄의 단추가 엽니다.
export const titleBarHeight = 34;
// Windows and Linux draw it; macOS keeps its own title bar.
export const customTitleBar = platform => platform === 'win32' || platform === 'linux';
export const defaultTitleBar = {color: '#e9f0f8', ink: '#1d2a3a'};

const hex = /^#[0-9a-f]{6}$/iu;
// The colors the page sends (and the saved ones): two #rrggbb colors, or null.
export function validTitleBar(value) {
  const color = typeof value?.color === 'string' && hex.test(value.color) ? value.color.toLowerCase() : null;
  const ink = typeof value?.ink === 'string' && hex.test(value.ink) ? value.ink.toLowerCase() : null;
  return color && ink ? {color, ink} : null;
}

// Its look. The colors follow the page's --title-bar-bg/--title-bar-ink (appearance.mjs sets them for the theme);
// pages without the theme (라이선스 등록) use the colors saved last. The page itself starts below it (--title-bar-h).
export function titleBarCss(bar = defaultTitleBar) {
  return `:root{--title-bar-h:${titleBarHeight}px}
#snc-title-bar{position:fixed;inset:0 0 auto 0;height:${titleBarHeight}px;z-index:2147483000;box-sizing:border-box;display:flex;align-items:center;gap:2px;
padding:0 150px 0 12px;margin:0;background:var(--title-bar-bg,${bar.color});color:var(--title-bar-ink,${bar.ink});
font:12px/1 var(--font-ui,"Segoe UI","Malgun Gothic",sans-serif);-webkit-app-region:drag;user-select:none;-webkit-user-select:none}
#snc-title-bar .snc-title-name{font-weight:600;letter-spacing:.2px;margin-right:10px;white-space:nowrap}
#snc-title-bar button{-webkit-app-region:no-drag;appearance:none;display:inline-flex;align-items:center;height:26px;min-height:0;margin:0;padding:0 10px;
border:0;border-radius:5px;background:transparent;color:inherit;font:inherit;box-shadow:none;cursor:default;opacity:.9}
#snc-title-bar button:hover,#snc-title-bar button:focus-visible,#snc-title-bar button[aria-expanded=true]{background:color-mix(in srgb,currentColor 16%,transparent);opacity:1;outline:0}`;
}

// The line itself, added to each page the window opens. Its menu buttons ask the app to open the menu under them.
export const titleBarScript = `(()=>{
  if(document.getElementById('snc-title-bar'))return;
  const bar=document.createElement('div');
  bar.id='snc-title-bar';
  const name=document.createElement('span');
  name.className='snc-title-name';
  name.textContent='SNC Workspace';
  bar.append(name);
  for(const [menu,label] of [['snc','SNC'],['edit','편집']]){
    const button=document.createElement('button');
    button.type='button';
    button.textContent=label;
    button.dataset.menu=menu;
    button.setAttribute('aria-haspopup','menu');
    button.addEventListener('click',()=>{
      const box=button.getBoundingClientRect();
      button.setAttribute('aria-expanded','true');
      fetch('/window/menu',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({menu,x:Math.round(box.left),y:Math.round(box.bottom)})})
        .catch(()=>{}).finally(()=>button.removeAttribute('aria-expanded'));
    });
    bar.append(button);
  }
  document.body.prepend(bar);
})();`;
