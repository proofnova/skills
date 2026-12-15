const pageQueues = new WeakMap();
const colors = ['#398cff','#ef8354','#59ce9d','#e87ebe','#bb94fa','#edc05a'];

export const pointerColors = colors;
export const pointerTint = (label,color) => /^#[0-9a-f]{6}$/iu.test(color ?? '') ? color
  : colors[[...label].reduce((sum,char)=>sum+char.codePointAt(0),0) % colors.length];

// Runs in the page: draws (or moves) one agent's labeled cursor; pressed pulses it for a click.
function drawPointer({id,label,tint,x,y,pressed}) {
  const attr = 'data-snc-agent-pointer';
  let cursor = document.querySelector(`[${attr}="${id}"]`);
  if (!cursor) {
    cursor = document.createElement('div');
    cursor.setAttribute(attr,id);
    cursor.setAttribute('aria-hidden','true');
    Object.assign(cursor.style,{all:'initial',position:'fixed',display:'block',pointerEvents:'none',zIndex:'2147483647',width:'18px',height:'18px',transition:'left .18s ease-out, top .18s ease-out'});
    const arrow = document.createElement('div');
    Object.assign(arrow.style,{width:'16px',height:'21px',background:tint,clipPath:'polygon(0 0,100% 60%,56% 65%,68% 94%,46% 100%,32% 71%,0 100%)'});
    const badge = document.createElement('span');
    badge.textContent = label;
    Object.assign(badge.style,{position:'absolute',left:'14px',top:'13px',display:'block',width:'max-content',maxWidth:'180px',overflow:'hidden',textOverflow:'ellipsis',borderRadius:'4px',padding:'3px 6px',font:'600 12px/1.25 system-ui, sans-serif',color:'#fff',background:'#142035',border:`1px solid ${tint}`});
    cursor.append(arrow,badge);
    document.documentElement.append(cursor);
  }
  cursor.style.left = `${Math.min(Math.max(0,x),innerWidth-1)}px`;
  cursor.style.top = `${Math.min(Math.max(0,y),innerHeight-1)}px`;
  if (pressed) cursor.animate([{scale:1},{scale:1.38},{scale:1}],{duration:250});
}

// The same cursor for a page driven over CDP (Runtime.evaluate): an expression that draws it.
export function pointerExpression({id,name,color,x,y,pressed = false}) {
  const label = String(name ?? 'Agent').trim().slice(0,40) || 'Agent';
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new TypeError('Cursor coordinates must be numbers.');
  return `(${drawPointer})(${JSON.stringify({id:String(id ?? label),label,tint:pointerTint(label,color),x,y,pressed:Boolean(pressed)})})`;
}

// Playwright and Puppeteer both expose Page.evaluate and Page.mouse.
export function createAgentPointer(page,{name,color} = {}) {
  const label = String(name ?? 'Agent').trim().slice(0,40) || 'Agent';
  const tint = pointerTint(label,color);
  const id = crypto.randomUUID();

  function mark(x,y,pressed = false) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new TypeError('Cursor coordinates must be numbers.');
    return page.evaluate(drawPointer,{id,label,tint,x,y,pressed});
  }

  const run = operation=>{
    const work = (pageQueues.get(page) ?? Promise.resolve()).then(operation);
    pageQueues.set(page,work.catch(()=>{}));
    return work;
  };
  return {
    mark,
    move(x,y,options) { return run(async()=>{await mark(x,y);await page.mouse.move(x,y,options);}); },
    click(x,y,options) { return run(async()=>{await mark(x,y,true);await page.mouse.click(x,y,options);}); },
    clear() { return run(()=>page.evaluate(id=>document.querySelector(`[data-snc-agent-pointer="${id}"]`)?.remove(),id)); },
  };
}
