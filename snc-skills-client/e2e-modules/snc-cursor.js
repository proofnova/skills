// 공개 테스트: a cursor drawn on the page so whoever watches sees where the test points and clicks. It follows the
// real mouse events (CDP Input events and Playwright's mouse both make them), glides between points, and ripples on a
// press. Run in each page (an init script, or evaluated before an action); running it twice does nothing.
(() => {
  if (window.__sncCursor) return;
  window.__sncCursor = true;
  const svg = 'http://www.w3.org/2000/svg';
  const install = () => {
    const root = document.documentElement;
    if (!root) { setTimeout(install, 30); return; }
    const pointer = document.createElement('div');
    pointer.setAttribute('aria-hidden', 'true');
    pointer.setAttribute('data-snc-cursor', '');
    pointer.style.cssText = 'position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;pointer-events:none;' +
      'transform:translate(-80px,-80px);transition:transform .28s cubic-bezier(.22,.8,.3,1);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))';
    const icon = document.createElementNS(svg, 'svg');
    icon.setAttribute('width', '26'); icon.setAttribute('height', '26'); icon.setAttribute('viewBox', '0 0 24 24');
    const arrow = document.createElementNS(svg, 'path');
    arrow.setAttribute('d', 'M4 2.5l15.5 9.2-6.6 1.6 3.6 6.9-2.6 1.4-3.7-7-4.9 4.6z');
    arrow.setAttribute('fill', '#2563eb'); arrow.setAttribute('stroke', '#ffffff'); arrow.setAttribute('stroke-width', '1.4');
    arrow.setAttribute('stroke-linejoin', 'round');
    icon.append(arrow);
    pointer.append(icon);
    const ripple = document.createElement('div');
    ripple.setAttribute('aria-hidden', 'true');
    ripple.style.cssText = 'position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;z-index:2147483646;' +
      'pointer-events:none;border:3px solid #2563eb;opacity:0;transform:translate(-80px,-80px) scale(.3)';
    root.append(ripple, pointer);
    let x = -80, y = -80;
    const at = event => { x = event.clientX; y = event.clientY; pointer.style.transform = `translate(${x - 4}px,${y - 2}px)`; };
    addEventListener('mousemove', at, true);
    addEventListener('mousedown', event => {
      at(event);
      ripple.animate([{opacity: .9, transform: `translate(${x}px,${y}px) scale(.3)`}, {opacity: 0, transform: `translate(${x}px,${y}px) scale(1.4)`}],
        {duration: 520, easing: 'ease-out'});
      pointer.animate([{scale: 1}, {scale: .82}, {scale: 1}], {duration: 220});
    }, true);
    // A page that replaces its whole body keeps the cursor.
    new MutationObserver(() => { if (!pointer.isConnected) root.append(ripple, pointer); }).observe(root, {childList: true});
  };
  install();
})();
