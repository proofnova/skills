import {integrationReference} from './integration-reference.mjs';

const escape = value => String(value??'').replace(/[&<>"']/gu, char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const transport = {auto:'자동 감지',http:'HTTP API',mcp:'MCP · Streamable HTTP',cdp:'브라우저 원격 디버깅 (CDP)'};
const presets = {'':'일반 · HTTP API 또는 MCP',nexus:'Nexus Repository',cdp:'브라우저 원격 디버깅 (CDP)',audience:'공개 테스트 (보는 사람 브라우저)'};
const options = (items,value) => items.map(([id,label])=>`<option value="${id}" ${id===value?'selected':''}>${label}</option>`).join('');
const newConnection = () => ({name:'',service:'',mode:'auto',protocol:'auto',url:'',method:'GET',enabled:true,tool:'',headers:[],params:[],body:'',auth:{enabled:false,type:'basic',user:''}});

function row(kind, value={}) {
  const header = kind==='headers';
  return `<div class="integration-row" data-row data-kept="${value.saved?'true':'false'}">
    <input name="${kind}-name" aria-label="${header?'헤더':'파라미터'} 이름" placeholder="${header?'예: X-Environment':'예: q'}" value="${escape(value.name)}" maxlength="100" required>
    <input name="${kind}-value" aria-label="${header?'헤더':'파라미터'} 값" type="${header?'password':'text'}" autocomplete="off" placeholder="${value.saved?'저장된 값 유지':'값 입력'}" value="${header?'':escape(value.value)}" maxlength="${header?4000:6000}">
    ${header?'':`<select data-parameter-format aria-label="파라미터 값 형식">${options([['text','텍스트'],['json','JSON']],value.json?'json':'text')}</select>`}
    <button type="button" class="button secondary" data-remove-row aria-label="${header?'헤더':'파라미터'} 제거">삭제</button>
  </div>`;
}

export function mountIntegrations(root, api, onUse) {
  let connections=[], active=null, result;
  const list=root.querySelector('[data-integration-list]');
  const editor=root.querySelector('[data-integration-editor]');
  const listStatus=root.querySelector('[data-integration-list-status]');
  const send = (action,body) => api('/api/integrations/'+action,{method:'POST',body:JSON.stringify(body)});
  const current = () => connections.find(item=>item.id===active);

  function drawList() {
    list.innerHTML = connections.length ? connections.map(item=>`<button type="button" class="integration-entry" data-connection="${escape(item.id)}" aria-pressed="${item.id===active}">
      <strong>${escape(item.name)}</strong>
      <span>${item.audience?'공개 테스트 · 브라우저 '+item.urls.length+'개':item.protocol==='cdp'?transport.cdp+' · '+escape(item.url.replace(/^http:\/\//u,'').replace(/\/$/u,'')):item.service==='nexus'?'Nexus Repository · 조회 전용':transport[item.protocol]+' · '+(item.mode==='auto'?'자동 파라미터':item.protocol==='http'?escape(item.method):escape(item.tool||'도구 선택 대기'))}</span>
      <small>${item.audience?(item.enabled?'테스트 공개 중':'공개 꺼짐'):item.protocol==='cdp'?(item.enabled?'작업 브라우저로 사용 중':'사용 꺼짐'):item.enabled?'프롬프트 사용 중':'프롬프트 사용 꺼짐'}</small>
    </button>`).join('') : '<p class="integration-empty">등록된 연결이 없습니다.</p>';
  }

  function drawEditor() {
    const item=current()??newConnection();
    editor.innerHTML=`<form id="integration-form">
      <div class="integration-editor-title"><h2>${active?'연결 설정':'새 연결'}</h2>
        ${active?`<label class="integration-toggle"><input type="checkbox" name="enabled" ${item.enabled?'checked':''}>프롬프트에서 사용</label>`:
          '<label class="integration-toggle"><input type="checkbox" name="enabled" checked>프롬프트에서 사용</label>'}</div>
      <div class="integration-grid">
        <label class="integration-wide">연결 형식<select name="service">${options(Object.entries(presets),item.audience?'audience':item.protocol==='cdp'?'cdp':item.service??'')}</select></label>
        <label>연결 이름<input name="name" value="${escape(item.name)}" maxlength="60" placeholder="비워두면 주소로 생성"></label>
        <label data-general>호출 설정<select name="mode">${options([['auto','자동 감지 및 파라미터 생성'],['manual','직접 지정']],item.mode??'manual')}</select></label>
        <label data-general>프로토콜<select name="protocol">${options(Object.entries(transport),item.protocol)}</select></label>
        <label class="integration-wide" data-single-url>URL<input type="url" name="url" value="${escape(item.url)}" maxlength="2048" placeholder="https://서비스 주소" required></label>
        <label class="integration-wide" data-audience>보는 사람 브라우저 주소 (한 줄에 하나, 최대 20개)<textarea name="urls" rows="4" maxlength="2000" placeholder="http://192.168.0.20:9223&#10;http://192.168.0.31:9223">${escape((item.urls??[]).join('\n'))}</textarea></label>
        <div class="integration-wide integration-help integration-preset" data-audience>
          <p>테스트를 보고 싶은 사람의 브라우저에서 테스트를 진행합니다. 주소를 넣은 수만큼의 브라우저에서 같은 테스트가 동시에, 사람이 따라볼 수 있는 속도로
            마우스 커서를 보이며 진행됩니다(E2E 테스트와 Codex의 브라우저 동작).</p>
          <p>보는 사람이 할 일(Windows): ① Edge를 <code>msedge.exe --remote-debugging-port=9222 --user-data-dir=C:\\snc-view</code>로 엽니다.
            ② 관리자 명령 창에서 <code>netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=9223 connectaddress=127.0.0.1 connectport=9222</code>,
            방화벽에서 9223 포트를 엽니다. ③ 자기 PC의 IP와 포트를 알려 줍니다(예: <code>http://192.168.0.20:9223</code>).</p>
          <p>주소는 IP로 넣습니다(브라우저가 이름 주소의 원격 디버깅을 거절합니다). 원격 디버깅 포트를 연 브라우저는 그 주소에 닿는 누구나 조작할 수 있으니,
            보는 동안만 열고 끝나면 <code>netsh interface portproxy delete v4tov4 listenaddress=0.0.0.0 listenport=9223</code>로 닫게 하세요.</p>
        </div>
        <label data-http>HTTP 메서드<select name="method">${options(['GET','HEAD','POST','PUT','PATCH','DELETE'].map(method=>[method,method]),item.method)}</select></label>
        <label class="integration-wide" data-mcp>MCP 도구 이름<input name="tool" value="${escape(item.tool)}" maxlength="128" placeholder="예: search_logs"></label>
        <p class="integration-wide integration-help" data-mcp>직접 지정에서는 도구 목록에서 호출할 도구를 선택할 수 있습니다.</p>
        <p class="integration-wide integration-help" data-auto>주소와 인증값을 저장하면 조회에 필요한 도구와 입력값을 프롬프트에서 결정합니다.</p>
        <div class="integration-wide integration-help integration-preset" data-cdp>
          <p>원격 디버깅 포트를 연 브라우저를 작업 브라우저로 붙입니다. 켜 두면 앱이 그 브라우저를 작업 브라우저 목록에 연결하고,
            Codex의 브라우저 작업과 테스트가 그 브라우저에서 진행됩니다(그 브라우저의 로그인 상태 그대로).</p>
          <p>예: <code>msedge.exe --remote-debugging-port=9222 --user-data-dir=C:\\edge-debug</code> 으로 Edge를 연 뒤 주소에
            <code>http://127.0.0.1:9222</code>를 입력합니다. Edge·Chrome 136부터는 기본 프로필로는 원격 디버깅이 열리지 않아 <code>--user-data-dir</code>이 필요합니다.</p>
          <p>이 PC의 주소(127.0.0.1·localhost)만 받습니다. 원격 디버깅 포트는 그 브라우저를 모두 조작할 수 있기 때문입니다.</p>
        </div>
        <div class="integration-wide integration-help integration-preset" data-nexus>
          <p>Nexus 기본 주소(예: <code>https://nexus.example.com</code>, 컨텍스트 경로가 있으면 <code>/nexus</code>까지)와 계정만 입력하세요.
            서버의 <code>/service/rest/swagger.json</code>으로 파라미터를 확인하고, 없으면 기본 목록을 씁니다. 모두 조회 전용입니다.</p>
          <ul><li>상태 확인 · 저장소 목록</li><li>컴포넌트·자산 검색 (repository, format, group, name, version, q · continuationToken 다음 페이지)</li>
            <li>저장소별 컴포넌트·자산 목록 · id로 컴포넌트·자산 조회</li></ul>
          <p>사용자 토큰은 이름 코드를 사용자 이름에, 암호 코드를 비밀번호에 입력합니다.</p>
        </div>
      </div>
      <section class="integration-section" aria-label="계정">
        <div class="integration-section-title"><h3>계정</h3><label class="integration-toggle"><input type="checkbox" name="auth-enabled" ${item.auth.enabled?'checked':''}>계정 사용</label></div>
        <div class="integration-grid" data-account-fields>
          <label>인증 방식<select name="auth-type">${options([['basic','Basic · 사용자 이름과 비밀번호'],['bearer','Bearer · 토큰'],['api-key','ApiKey · Elasticsearch 키']],item.auth.type)}</select></label>
          <label data-basic><span data-user-name>사용자 이름</span><input name="auth-user" maxlength="300" autocomplete="off" value="${escape(item.auth.user)}"></label>
          <label class="integration-wide"><span data-secret-name>비밀번호</span><input type="password" name="auth-secret" autocomplete="new-password" maxlength="4000" placeholder="${item.auth.saved?'저장된 값 유지':'값 입력'}"></label>
          ${item.auth.saved?'<label class="integration-toggle integration-wide"><input type="checkbox" name="clear-secret">저장된 인증 값 제거</label>':''}
        </div>
      </section>
      <section class="integration-section" aria-label="요청 헤더">
        <div class="integration-section-title"><h3>요청 헤더</h3><button type="button" class="button secondary" data-add-row="headers">+ 헤더 추가</button></div>
        <div data-rows="headers">${item.headers.map(value=>row('headers',value)).join('')}</div>
      </section>
      <section class="integration-section" aria-label="파라미터" data-manual>
        <div class="integration-section-title"><h3 data-param-label>쿼리 파라미터</h3><button type="button" class="button secondary" data-add-row="params">+ 파라미터 추가</button></div>
        <div data-rows="params">${item.params.map(value=>row('params',value)).join('')}</div>
        <label data-body>JSON 요청 본문<textarea name="body" rows="4" maxlength="12000" placeholder='{"query":{"match_all":{}}}'>${escape(item.body)}</textarea></label>
      </section>
      <div class="integration-actions"><button class="button primary" type="submit">연결 저장</button>
        ${active?`<button class="button secondary" type="button" data-trial="run">${item.protocol==='cdp'?'연결 확인':item.mode==='auto'?'서비스 확인':'요청 테스트'}</button>
        ${item.mode!=='auto'&&item.protocol==='mcp'?'<button class="button secondary" type="button" data-trial="tools">도구 목록</button>':''}
        ${item.enabled&&item.protocol!=='cdp'?'<button class="button secondary" type="button" data-use>프롬프트에서 열기</button>':''}
        <button class="button quiet integration-remove" type="button" data-delete>연결 삭제</button>`:''}</div>
      <p class="integration-status" role="status" data-form-status></p>
    </form><div data-integration-result></div>`;
    updateFields();
    drawResult();
  }

  function form() { return editor.querySelector('form'); }

  function updateFields() {
    const fields=form().elements;
    // A preset fixes the call settings (automatic HTTP lookups), so only its address and account stay editable.
    const nexus=fields.service.value==='nexus', audience=fields.service.value==='audience', cdp=fields.service.value==='cdp'||audience;
    if(nexus){fields.mode.value='auto';fields.protocol.value='http';}
    if(cdp)fields.mode.value='manual';
    for (const node of editor.querySelectorAll('[data-general]')) node.hidden=nexus||cdp;
    editor.querySelector('[data-nexus]').hidden=!nexus;
    editor.querySelector('[data-cdp]').hidden=!cdp||audience;
    for (const node of editor.querySelectorAll('[data-audience]')) node.hidden=!audience;
    editor.querySelector('[data-single-url]').hidden=audience;
    fields.url.required=!audience;
    // A browser's debugging port: only its address (no protocol, account, headers or parameters).
    for (const node of editor.querySelectorAll('.integration-section')) node.hidden=cdp;
    editor.querySelector('.integration-toggle').lastChild.textContent=audience?'테스트 공개':cdp?'작업 브라우저로 사용':'프롬프트에서 사용';
    fields.url.placeholder=nexus?'https://nexus.example.com':cdp?'http://127.0.0.1:9222':'https://서비스 주소';
    if(cdp){editor.querySelector('[data-http]').hidden=true;editor.querySelector('[data-auto]').hidden=true;for(const node of editor.querySelectorAll('[data-mcp]'))node.hidden=true;return;}
    const automatic=fields.mode.value==='auto';
    const protocol=fields.protocol;
    if(!automatic&&protocol.value==='auto')protocol.value='http';
    protocol.querySelector('[value="auto"]').hidden=!automatic;
    const mcp=protocol.value==='mcp';
    editor.querySelector('[data-http]').hidden=automatic||mcp;
    editor.querySelector('[data-auto]').hidden=!automatic||nexus;
    editor.querySelector('[data-manual]').hidden=automatic;
    for (const node of editor.querySelectorAll('[data-mcp]')) node.hidden=automatic||!mcp;
    for (const node of editor.querySelectorAll('[data-parameter-format]')) node.hidden=!mcp;
    editor.querySelector('[data-body]').hidden=mcp||['GET','HEAD'].includes(fields.method.value);
    editor.querySelector('[data-param-label]').textContent=mcp?'MCP 도구 인수':'쿼리 파라미터';
    editor.querySelector('[data-account-fields]').hidden=!fields['auth-enabled'].checked && !current()?.auth.saved;
    const basic=fields['auth-type'].value==='basic';
    editor.querySelector('[data-basic]').hidden=!basic;
    editor.querySelector('[data-user-name]').textContent=nexus?'사용자 이름 또는 토큰 이름 코드':'사용자 이름';
    editor.querySelector('[data-secret-name]').textContent=basic?(nexus?'비밀번호 또는 토큰 암호 코드':'비밀번호'):fields['auth-type'].value==='api-key'?'ApiKey 값':'Bearer 토큰';
  }

  function payload() {
    const fields=form().elements;
    function rows(kind) {
      return [...editor.querySelectorAll(`[data-rows="${kind}"] [data-row]`)].map(node=>({
        name:node.querySelector(`[name="${kind}-name"]`).value.trim(),
        value:node.querySelector(`[name="${kind}-value"]`).value,
        keep:node.dataset.kept==='true', json:node.querySelector('[data-parameter-format]')?.value==='json',
      }));
    }
    const audience=fields.service.value==='audience', cdp=fields.service.value==='cdp'||audience;
    return {id:active,...(audience?{audience:true,urls:fields.urls.value}:{}),name:fields.name.value,service:cdp?'':fields.service.value,mode:cdp?'manual':fields.mode.value,protocol:cdp?'cdp':fields.protocol.value,url:fields.url.value,method:fields.method.value,
      enabled:fields.enabled.checked,tool:fields.tool.value,body:fields.body.value,headers:rows('headers'),params:rows('params'),
      auth:{enabled:fields['auth-enabled'].checked,type:fields['auth-type'].value,user:fields['auth-user'].value,
        secret:fields['auth-secret'].value,keep:!fields['clear-secret']?.checked}};
  }

  function drawResult() {
    const preview=editor.querySelector('[data-integration-result]');
    if (!result){preview.replaceChildren();return;}
    if (result.service) {
      preview.innerHTML=`<section class="integration-result" aria-label="서비스 감지 결과">
        <h3>감지된 서비스 · ${escape(result.service)}</h3>
        ${result.operations.length?`<ul>${result.operations.map(item=>`<li>${escape(item.name)}${item.description?`<span>${escape(item.description)}</span>`:''}</li>`).join('')}</ul>`:
          '<p>자동으로 사용할 수 있는 조회 작업이 없습니다.</p>'}</section>`;
    }else if (result.tools) {
      preview.innerHTML=`<section class="integration-result" aria-label="MCP 도구">
        <h3>MCP 도구 ${result.tools.length}개</h3>
        ${result.tools.length?result.tools.map((tool,index)=>`<div class="integration-tool">
          <div><strong>${escape(tool.name)}</strong><span>${escape(tool.description)}</span>
          ${tool.required.length?`<small>필수 인수 · ${escape(tool.required.join(', '))}</small>`:''}</div>
          <button type="button" class="button secondary" data-pick-tool="${index}">이 도구 선택</button>
        </div>`).join(''):'<p>조회된 도구가 없습니다.</p>'}
        ${result.truncated?'<p>표시 한도에 도달했습니다.</p>':''}</section>`;
    }else{
      preview.innerHTML=`<section class="integration-result" aria-label="요청 결과"><h3>${result.ok?'요청 성공':'요청 실패'}${result.status?' · HTTP '+result.status:''}</h3>
        <pre>${escape(result.text||'(본문 없음)')}${result.truncated?'\n… 표시 한도에 도달했습니다.':''}</pre></section>`;
    }
  }

  async function refresh() {
    const loaded=await api('/api/integrations/list');
    if (!root.isConnected) return;
    connections=loaded.connections;
    if(!current())active=connections[0]?.id??null;
    drawList();drawEditor();
  }

  function message(text) { editor.querySelector('[data-form-status]').textContent=text; }

  function select(id) { active=id;result=undefined;drawList();drawEditor(); }

  let busy=false;
  async function run(callback,pending='') {
    if(busy)return;
    busy=true;
    const locked=form();
    const elements=[...locked.elements].filter(control=>!control.disabled);
    for(const control of elements)control.disabled=true;
    message(pending);
    try { await callback(); }
    catch(error){if(root.isConnected)message(error.message);}
    finally { busy=false;for(const control of elements)control.disabled=false; }
  }

  root.addEventListener('change',event=>{
    // Nexus accepts a user/password or a user token pair over Basic authentication.
    if(event.target.name==='service'&&event.target.value==='nexus'){
      const fields=form().elements;
      fields['auth-enabled'].checked=true;fields['auth-type'].value='basic';
    }
    if(event.target.closest('form'))updateFields();
  });
  root.addEventListener('submit',event=>{
    if(event.target.id!=='integration-form')return;
    event.preventDefault();
    const input=payload();
    void run(async()=>{
      const {connection}=await send('save',input);
      active=connection.id;result=undefined;
      await refresh();
      if(root.isConnected)message('이 PC에 연결을 저장했습니다.');
    },'저장하는 중…');
  });
  root.addEventListener('click',event=>{
    const control=event.target.closest('button');
    if(!control||busy)return;
    if(control.hasAttribute('data-integration-new')) {
      select(null);form().elements.name.focus();
    } else if(control.dataset.connection) select(control.dataset.connection);
    else if(control.dataset.addRow) {
      const area=editor.querySelector(`[data-rows="${control.dataset.addRow}"]`);
      if(area.childElementCount>=30)return message('항목은 최대 30개까지 추가할 수 있습니다.');
      area.insertAdjacentHTML('beforeend',row(control.dataset.addRow));
      updateFields();area.lastElementChild.querySelector('input').focus();
    } else if(control.hasAttribute('data-remove-row')) control.closest('[data-row]').remove();
    else if(control.dataset.trial) {
      void run(async()=>{
        result=await send('trial',{id:active,mode:control.dataset.trial});
        drawResult();message('');
      },control.dataset.trial==='tools'?'MCP 서버에서 도구를 불러오는 중…':
        current().mode==='auto'?'서비스와 조회 작업을 확인하는 중…':'저장된 연결로 요청하는 중…');
    } else if(control.dataset.pickTool!==undefined) {
      form().elements.tool.value=result.tools[Number(control.dataset.pickTool)].name;
      form().elements.enabled.checked=true;
      form().elements.tool.focus();
      message('도구를 선택했습니다. 연결 저장을 눌러 적용하세요.');
    } else if(control.hasAttribute('data-use')) onUse(integrationReference(current().name));
    else if(control.hasAttribute('data-delete')) {
      const dialog=root.querySelector('dialog');
      dialog.querySelector('p').textContent=current().name+' 연결을 삭제할까요?';
      dialog.showModal();
    } else if(control.hasAttribute('data-apply-delete')) {
      root.querySelector('dialog').close();
      void run(async()=>{
        await send('delete',{id:active});active=null;result=undefined;
        await refresh();if(root.isConnected)message('연결을 삭제했습니다.');
      });
    }
  });

  drawEditor();
  void run(async()=>{
    try{ await refresh(); }
    catch(error){ if(root.isConnected)listStatus.textContent=error.message; }
  });
}

export function integrationsPage() {
  return `<div class="integrations-workspace">
    <div class="integration-layout">
      <aside class="integration-directory" aria-label="연결 목록">
        <div class="integration-directory-title"><h2>연결</h2><button class="button secondary" type="button" data-integration-new>+ 새 연결</button></div>
        <div data-integration-list></div><p role="status" data-integration-list-status></p>
        <p class="integration-help">연결과 인증 정보는 이 PC에 저장합니다.</p>
      </aside>
      <section class="integration-editor" aria-label="연결 편집" data-integration-editor></section>
    </div>
    <aside class="integration-usage">
      <h2>명령 프롬프트에서 호출</h2>
      <p><code>@es-logs {"q":"level:ERROR"}</code>처럼 이름을 입력하세요. 이름에 공백이 있으면 <code>@"ES 로그"</code>처럼 큰따옴표로 감쌉니다.</p>
      <p>Nexus 연결은 <code>@nexus maven-releases에서 com.snc 그룹 최신 버전 찾아줘</code>처럼 요청하면 저장소·컴포넌트 조회를 고릅니다.</p>
      <p>자동 연결은 요청 문장으로 입력값을 정합니다. 직접 지정 연결에서는 이름 뒤에 JSON으로 파라미터를 덮어쓸 수 있습니다.</p>
      <p>호출 결과 일부가 모델에 전달됩니다. 연결에 저장한 인증 정보는 요청을 보내는 데 사용합니다.</p>
    </aside>
    <dialog class="integration-confirm" aria-label="연결 삭제 확인"><form method="dialog"><h2>연결 삭제</h2><p></p><div class="integration-actions">
      <button class="button secondary" value="cancel">취소</button><button class="button primary" type="button" data-apply-delete>삭제</button></div></form></dialog>
  </div>`;
}
