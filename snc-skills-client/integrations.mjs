import {randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {compactSchema,discoverHttp,discoverNexus,mcpOptions,nexusRoot,opsForDisplay,selectOperation,validInput} from './integration-discovery.mjs';
import {integrationName,normalizeIntegrationName} from './web/integration-reference.mjs';

const methods = ['GET','HEAD','POST','PUT','PATCH','DELETE'];
const versions = ['2025-11-25','2025-06-18','2025-03-26'];
const object = value => !!value && Object.getPrototypeOf(value) === Object.prototype;
const applicable = name => typeof name === 'string' && /^[\p{L}\p{N}_.@\[\]:-]{1,100}$/u.test(name);
const field = (value,limit) => typeof value === 'string' && value.length <= limit;
const problem = (message,status=400) => Object.assign(new Error(message),{integration:true,status});
const restrictedHeaders = /^(?:cookie2?|host|origin|connection|content-length|transfer-encoding|proxy-.*|sec-.*|mcp-session-id|mcp-protocol-version|upgrade|expect|keep-alive|trailer|te)$/iu;
const outputLimit=3500;
const bodyLimit=128*1024;

function table(value,validate) {
  if (!Array.isArray(value) || value.length > 30) throw problem('헤더와 파라미터는 각각 최대 30개까지 등록할 수 있습니다.');
  const rows = value.map(validate);
  const names = rows.map(row=>row.name);
  if (new Set(names).size !== rows.length) throw problem('같은 이름이 중복된 항목을 확인하세요.');
  return rows;
}

function validated(input, previous) {
  if (!object(input)) throw problem('연결 정보를 확인하세요.');
  const name = typeof input.name === 'string' ? input.name.normalize('NFKC').trim() : '';
  if (!integrationName(name)) throw problem('이름은 글자나 숫자로 시작하고 최대 60자까지 입력하세요.');
  // A preset (Nexus) is always an automatic read-only HTTP connection: its operations come from the service's REST API.
  const service = input.service==='nexus' ? 'nexus' : '';
  // 브라우저 원격 디버깅 (CDP): a browser on this PC started with a remote debugging port (e.g. Edge or Chrome with
  // --remote-debugging-port=9222). It is not a tool Codex calls: while enabled it joins the work browsers, so browser
  // work and tests run in it. Only this PC's addresses: an open debugging port gives full control of the browser.
  // 공개 테스트 (audience): the browsers of people who want to watch the tests, one address per line — this PC's or
  // another PC's http://IP:port. The tests run in each of them at once, at a pace a person can follow, cursor shown.
  if (!service && input.protocol==='cdp') {
    const audience=input.audience===true;
    const lines=audience?String(Array.isArray(input.urls)?input.urls.join('\n'):input.urls??input.url??'').split(/[\s,]+/u).filter(Boolean):[input.url];
    if(audience&&(!lines.length||lines.length>20))throw problem('공개 테스트 브라우저 주소를 1~20개 입력하세요.');
    const urls=lines.map(line=>{
      let address;
      try { if (field(line,2048)) address = new URL(String(line).trim()); } catch {}
      const local=address&&['127.0.0.1','localhost','[::1]'].includes(address.hostname);
      const remote=audience&&address&&/^(?:\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:]+\])$/iu.test(address.hostname);
      if (!address || address.protocol!=='http:' || !(local||remote) || !address.port || address.username || address.password || address.hash || address.search)
        throw problem(audience?'공개 테스트 브라우저 주소는 http://IP:포트 형식으로 입력하세요. 예: http://192.168.0.20:9223':'브라우저 원격 디버깅 주소는 이 PC의 주소로 입력하세요. 예: http://127.0.0.1:9222');
      return local?`http://127.0.0.1:${address.port}/`:`http://${address.hostname}:${address.port}/`;
    });
    const unique=[...new Set(urls)];
    return {id:previous?.id??randomUUID(),name,service:'',protocol:'cdp',mode:'manual',url:unique[0],...(audience?{audience:true,urls:unique}:{}),method:'GET',
      enabled:input.enabled===true,tool:'',headers:[],params:[],body:'',auth:{enabled:false,type:'bearer',user:'',secret:''}};
  }
  const {auth} = input;
  const protocol = service ? 'http' : input.protocol, method = service ? 'GET' : input.method;
  const mode=service||input.mode==='auto'?'auto':'manual';
  if (!(mode==='auto'?['auto','http','mcp']:['http','mcp']).includes(protocol)) throw problem('프로토콜을 선택하세요.');
  let url;
  try { if (field(input.url,2048)) url = new URL(input.url.trim()); } catch {}
  if (url && service==='nexus') url = nexusRoot(url);
  if (!url || !['http:','https:'].includes(url.protocol) || url.username || url.password || url.hash)
    throw problem('URL은 계정 정보와 # 없이 HTTP 또는 HTTPS 주소로 입력하세요.');
  if (protocol==='http' && !methods.includes(method)) throw problem('HTTP 메서드를 선택하세요.');
  const tool = protocol==='mcp' && field(input.tool,128) ? input.tool.trim() : '';
  if (protocol==='mcp' && tool && !/^[A-Za-z0-9_.-]+$/u.test(tool)) throw problem('MCP 도구 이름을 확인하세요.');
  if (mode==='manual' && protocol==='mcp' && !tool && input.enabled===true) throw problem('프롬프트에서 사용할 MCP 도구를 선택하세요.');
  if (!object(auth) || !['basic','bearer','api-key'].includes(auth.type) || !field(auth.user,300) || !field(auth.secret,4000) || /[\r\n\0]/u.test(auth.secret))
    throw problem('계정 값을 확인하세요.');
  const secret = auth.secret || (auth.keep!==false && previous?.auth.type===auth.type ? previous.auth.secret : '');
  const user = auth.user.trim();
  if (auth.enabled===true && (!secret || (auth.type==='basic' && (!user || /[:\r\n\0]/u.test(user)))))
    throw problem('사용할 계정 또는 토큰을 입력하세요.');
  const headers = table(input.headers,row=>{
    if (!object(row) || !field(row.name,100) || !field(row.value,4000)) throw problem('헤더 이름과 값을 확인하세요.');
    const name = row.name.trim().toLowerCase();
    if (restrictedHeaders.test(name) || (name==='authorization' && auth.enabled===true))
      throw problem('요청에서 자동 관리하는 헤더는 직접 지정할 수 없습니다.');
    const value = row.value || (row.keep===true ? previous?.headers.find(item=>item.name===name)?.value??'' : '');
    try { new Headers([[name,value]]); }
    catch { throw problem('헤더 이름과 값을 확인하세요.'); }
    return {name,value};
  });
  const params = table(input.params,row=>{
    if (!object(row) || !applicable(row.name) || !field(row.value,6000)) throw problem('파라미터 이름과 값을 확인하세요.');
    if (protocol==='mcp' && row.json===true) {
      try { JSON.parse(row.value); } catch { throw problem('JSON 형식의 파라미터 값을 확인하세요.'); }
    }
    return {name:row.name,value:row.value,json:protocol==='mcp'&&row.json===true};
  });
  let body = '';
  if (protocol==='http' && !['GET','HEAD'].includes(method) && input.body) {
    if (!field(input.body,12000)) throw problem('JSON 본문은 최대 12,000자까지 입력할 수 있습니다.');
    try { body=JSON.stringify(JSON.parse(input.body)); }
    catch { throw problem('JSON 본문 형식을 확인하세요.'); }
  }
  return {id:previous?.id??randomUUID(),name,service,protocol,mode,url:url.href,method:protocol==='http'?method:'POST',
    enabled:input.enabled===true,tool,headers,params,body,auth:{enabled:auth.enabled===true,type:auth.type,user,secret}};
}

// A call that may change data: a manual HTTP request other than GET/HEAD, or a manual MCP tool (its effect is unknown).
// An automatic connection only plans read-only lookups.
const writes=config=>config.mode!=='auto'&&(config.protocol==='mcp'||!['GET','HEAD'].includes(config.method));

function display(config) {
  return {...config,headers:config.headers.map(({name,value})=>({name,saved:!!value})),
    auth:{enabled:config.auth.enabled,type:config.auth.type,user:config.auth.user,saved:!!config.auth.secret}};
}

function selection(config,args) {
  if (!object(args) || Object.keys(args).length > 30 || Object.keys(args).some(key=>!applicable(key)))
    throw problem('파라미터 JSON의 이름과 항목 수를 확인하세요.');
  const defaults = Object.fromEntries(config.params.map(row=>[row.name,row.json?JSON.parse(row.value):row.value]));
  if (config.protocol==='mcp') return {params:{...defaults,...args}};
  const {body, ...query} = args;
  if (body!==undefined && ['GET','HEAD'].includes(config.method))
    throw problem('GET과 HEAD 요청에는 JSON 본문을 지정할 수 없습니다.');
  const params = {...defaults,...query};
  if (Object.values(params).some(value=>![null,'string','number','boolean'].includes(value===null?null:typeof value)))
    throw problem('HTTP 쿼리 파라미터에는 문자열, 숫자 또는 참·거짓을 입력하세요.');
  return {params,body:body===undefined?config.body:JSON.stringify(body)};
}

function protect(config,text) {
  const sensitive = config.headers.map(h=>h.value);
  if (config.auth.enabled) {
    sensitive.push(config.auth.secret);
    if(config.auth.type==='basic')sensitive.push(Buffer.from(config.auth.user+':'+config.auth.secret).toString('base64'));
  }
  const values=sensitive.filter(Boolean).flatMap(secret=>[secret,JSON.stringify(secret).slice(1,-1)]);
  return [...new Set(values)].sort((a,b)=>b.length-a.length)
    .reduce((value,secret)=>value.replaceAll(secret,'[가림]'),text);
}

function redactData(config,value) {
  if(typeof value==='string')return protect(config,value);
  if(Array.isArray(value))return value.map(item=>redactData(config,item));
  if(object(value))return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,key==='id'?item:redactData(config,item)]));
  return value;
}

function requestHeaders(config) {
  const headers = new Headers(config.headers.map(({name,value})=>[name,value]));
  if (config.auth.enabled) {
    const {type,user,secret} = config.auth;
    headers.set('authorization',type==='basic'?'Basic '+Buffer.from(user+':'+secret).toString('base64'):(type==='api-key'?'ApiKey ':'Bearer ')+secret);
  }
  return headers;
}

async function readResponse(response, eventId, limit=bodyLimit) {
  if(!response.body)return {text:'',truncated:false};
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let text='', received=0, events='', eventLines=[];
  try {
    while(true) {
      const {done,value}=await reader.read();
      const available=limit - received;
      const truncated=!done && value.length > available;
      const chunk=done?decoder.decode():decoder.decode(value.subarray(0,available),{stream:!truncated});
      if (eventId===undefined) text += chunk;
      else {
        events += chunk;
        const lines = events.split(/\r?\n/u);
        events=lines.pop();
        if(done)lines.push(events,'');
        for(const line of lines){
          if (line.startsWith('data:')) eventLines.push(line.slice(5).replace(/^ /u,''));
          if(line==='' && eventLines.length) {
            let message;
            try { message=JSON.parse(eventLines.join('\n')); } catch {}
            eventLines=[];
            if(message?.jsonrpc==='2.0' && message.id===eventId) return {text:JSON.stringify(message),truncated:false};
          }
        }
      }
      if(done || truncated) return {text,truncated};
      received+=value.length;
    }
  } finally { void reader.cancel().catch(()=>{}); }
}

// reshape: a preset's compaction of a successful reply, read up to 1 MB so a full result page can still be parsed.
async function http(config,selection,fetcher,signal,reshape) {
  const url=new URL(config.url);
  for(const [name,value] of Object.entries(selection.params)){
    if(value===null)url.searchParams.delete(name);
    else url.searchParams.set(name,String(value));
  }
  const headers=requestHeaders(config);
  if(selection.body && !headers.has('content-type'))headers.set('content-type','application/json');
  const reply=await fetcher(url,{method:config.method,headers,body:selection.body||undefined,redirect:'error',signal});
  const content=await readResponse(reply,undefined,reshape?1024*1024:bodyLimit);
  if(reshape&&reply.ok&&!content.truncated)return outcome(config,true,reply.status,reshape(content.text));
  return outcome(config,reply.ok,reply.status,content.text,content.truncated);
}

function outcome(config,ok,status,text,truncated=false) {
  const redacted=protect(config,text);
  return {name:config.name,protocol:['mcp','cdp'].includes(config.protocol)?config.protocol:'http',ok,status,text:redacted.slice(0,outputLimit),truncated:truncated||redacted.length>outputLimit};
}

async function mcp(config,values,fetcher,signal,{discover=false,automatic}={}) {
  const headers=requestHeaders(config);
  headers.set('accept','application/json, text/event-stream');
  headers.set('content-type','application/json');
  let nextId=0, session;
  async function send(method,params,notification=false) {
    const id=notification?undefined:++nextId;
    const reply=await fetcher(config.url,{method:'POST',headers,redirect:'error',signal,
      body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
    if(!reply.ok){await reply.body?.cancel();throw problem('MCP 연결이 HTTP '+reply.status+' 응답을 반환했습니다.',422);}
    if(method==='initialize')session=reply.headers.get('mcp-session-id');
    if(notification){await reply.body?.cancel();return;}
    const sse=reply.headers.get('content-type')?.includes('text/event-stream');
    const replyBody=await readResponse(reply,sse?id:undefined);
    let message;
    try { if(!replyBody.truncated)message=JSON.parse(replyBody.text); } catch {}
    if(message?.jsonrpc!=='2.0'||message.id!==id)throw problem('MCP 서버에서 올바른 응답을 받지 못했습니다.',422);
    if(message.error)throw problem('MCP 요청 실패 · '+String(message.error.message??'서버 오류').slice(0,300),422);
    return message.result;
  }
  try {
    const init=await send('initialize',{protocolVersion:versions[0],capabilities:{},clientInfo:{name:'SNC Workspace Client',version:'1'}});
    if(!versions.includes(init?.protocolVersion))throw problem('지원하지 않는 MCP 버전입니다.',422);
    if(!init.capabilities?.tools)throw problem('MCP 서버가 도구 기능을 제공하지 않습니다.',422);
    headers.set('mcp-protocol-version',init.protocolVersion);
    if(session)headers.set('mcp-session-id',session);
    await send('notifications/initialized',undefined,true);
    let tool=config.tool, params=values?.params;
    if(discover||automatic) {
      const tools = [];
      let cursor;
      for(let page=0;page<5;page++){
        const data=await send('tools/list',cursor?{cursor}:{});
        if(!Array.isArray(data?.tools))throw problem('MCP 도구 목록을 확인할 수 없습니다.',422);
        tools.push(...data.tools.filter(item=>field(item?.name,128)).map(item=>({
          name:item.name,description:protect(config,String(item.description??'')).slice(0,280),
          required:Array.isArray(item.inputSchema?.required)?item.inputSchema.required.filter(x=>field(x,100)).slice(0,30):[],
          schema:compactSchema(item.inputSchema)??{type:'object',properties:{}},annotations:item.annotations,
        })));
        cursor=typeof data.nextCursor==='string'?data.nextCursor:'';
        if(!cursor||tools.length>=150)break;
      }
      if(discover&&!automatic)return {tools:tools.slice(0,150).map(({name,description,required})=>({name,description,required})),
        truncated:!!cursor||tools.length>150};
      const service=typeof init.serverInfo?.name==='string' && init.serverInfo.name.trim()?init.serverInfo.name.slice(0,160):'MCP';
      const candidates=mcpOptions(tools);
      if(discover)return {service,operations:opsForDisplay(candidates)};
      const chosen=await selectOperation(service,candidates,automatic.prompt,automatic.plan);
      tool=chosen.operation.tool;
      params={...chosen.args,...automatic.args};
      if(!validInput(params,chosen.operation.schema))throw problem('MCP 도구 입력 스키마에 맞는 필수 값을 확인하지 못했습니다.',422);
    }
    if(!tool)throw problem('호출할 MCP 도구를 선택하세요.');
    const result=await send('tools/call',{name:tool,arguments:params});
    if(!object(result))throw problem('MCP 도구 결과 형식이 올바르지 않습니다.',422);
    return {...outcome(config,result.isError!==true,200,JSON.stringify(result)),...(automatic?{operation:protect(config,tool)}:{})};
  } finally {
    if(session) {
      headers.set('mcp-session-id',session);
      const close=await fetcher(config.url,{method:'DELETE',headers,redirect:'error',signal:AbortSignal.timeout(1500)}).catch(()=>null);
      await close?.body?.cancel().catch(()=>{});
    }
  }
}

function inferName(url,items,previous) {
  if (previous) return previous.name;
  let base;
  try {
    const {hostname,port}=new URL(url);
    base=(hostname+ (port?'-'+port:'')).replace(/[^a-z0-9.-]/giu,'-').replace(/^[^a-z0-9]+/iu,'').slice(0,50);
  } catch {}
  base=base||'연결';
  let name=base, suffix=2;
  while(items.some(item=>normalizeIntegrationName(item.name)===normalizeIntegrationName(name)))name=base+'-'+suffix++;
  return name;
}

async function discoverConnection(config,fetcher,options,signal) {
  const base=new URL(config.url);
  const get=async url=>{
    if(url.origin!==base.origin)return null;
    try {
      const requestSignal=AbortSignal.any([signal,AbortSignal.timeout(2500)]);
      const response=await fetcher(url,{headers:requestHeaders(config),redirect:'error',signal:requestSignal});
      if(!response.ok){await response.body?.cancel();return null;}
      const body=await readResponse(response,undefined,1024*1024);
      const elastic=response.headers.get('x-elastic-product')==='Elasticsearch';
      try { return {elastic,value:body.truncated?null:JSON.parse(body.text)}; } catch { return {elastic}; }
    } catch { return null; }
  };
  if(!options.detect&&!options.plan)throw problem('자동 연결을 사용하려면 SNC Client와 서버를 함께 업데이트하세요.',422);
  if(config.protocol==='mcp'||config.protocol==='auto'&&/\/mcp\/?$/iu.test(base.pathname))
    return mcp({...config,protocol:'mcp'},null,fetcher,signal,{discover:options.detect,automatic:options});
  const result=config.service==='nexus'?await discoverNexus(base,get,options):await discoverHttp(base,get,options);
  if(result){
    if(options.detect)return result;
    return {...await http({...config,protocol:'http',method:result.method,url:result.url.href},
      {params:{},body:result.body?JSON.stringify(result.body):''},fetcher,signal,result.reshape),operation:protect(config,result.operation)};
  }
  throw problem('API 명세를 찾을 수 없습니다. OpenAPI JSON 주소를 확인하거나 MCP 연결이면 프로토콜을 MCP로 지정하세요.',422);
}

export function createIntegrations({directory,seal,unseal,fetcher=fetch}) {
  let queue=Promise.resolve();
  function serial(callback) {
    const next=queue.catch(()=>{}).then(callback);
    queue=next;
    return next;
  }
  function location(account) { return path.join(directory,account,'connections.json'); }
  async function load(account) {
    const raw=await readFile(location(account),'utf8').catch(error=>{
      if(error.code!=='ENOENT')throw error;
      return '';
    });
    return raw ? JSON.parse(unseal(raw)) : [];
  }
  async function save(account,items) {
    const file=location(account), temp=file+'.'+randomUUID();
    await mkdir(path.dirname(file),{recursive:true,mode:0o700});
    try {
      await writeFile(temp,seal(JSON.stringify(items)),{flag:'wx',mode:0o600});
      await rename(temp,file);
    } finally { await unlink(temp).catch(()=>{}); }
  }
  async function execute(config,values,discover=false,abort) {
    try {
      const timeout=AbortSignal.timeout(12000);
      const signal=abort?AbortSignal.any([abort,timeout]):timeout;
      return config.protocol==='mcp'?await mcp(config,values,fetcher,signal,{discover}):await http(config,values,fetcher,signal);
    }catch(error){
      if(discover)throw problem(error.integration?protect(config,error.message):'MCP 연결 시간, 주소와 인증을 확인하세요.',error.status??422);
      return outcome(config,false,error.status??0,error.integration?error.message:'외부 연결 시간이 초과되었거나 네트워크 요청에 실패했습니다.');
    }
  }
  // One call of a connection (chat and the work agents alike): a manual one with its saved parameters and args, an
  // automatic one planned from the request by the planner.
  async function callOne(item,{prompt,args,values,planner,signal}) {
    if(item.mode!=='auto')return execute(item,values??selection(item,args??{}),false,signal);
    try {
      const plan=planner?async data=>planner(redactData(item,data)):undefined;
      return await discoverConnection(item,fetcher,{prompt,plan,args},signal);
    } catch(error) {
      return outcome(item,false,error.status??0,error.integration?error.message:'자동 조회에 실패했습니다. 연결과 서비스 응답을 확인하세요.');
    }
  }
  const findEnabled=async(account,name)=>{
    const item=await serial(async()=>(await load(account)).find(entry=>normalizeIntegrationName(entry.name)===normalizeIntegrationName(String(name??''))));
    if(!item)throw problem('등록된 연결을 찾을 수 없습니다 · '+name,404);
    if(!item.enabled)throw problem('사용이 꺼진 연결입니다 · '+item.name);
    if(item.protocol==='cdp')throw problem('브라우저 원격 디버깅 연결은 작업 브라우저로 씁니다 · '+item.name);
    return item;
  };
  return {
    list(account) { return serial(async()=>({connections:(await load(account)).map(display)})); },
    // For the work agents: the enabled connections without secrets. writes: a call may change data (a manual HTTP
    // request other than GET/HEAD, or a chosen MCP tool), so the agent asks the user first.
    agentList(account) { return serial(async()=>(await load(account)).filter(item=>item.enabled&&item.protocol!=='cdp').map(item=>({
      name:item.name,protocol:item.protocol,mode:item.mode,url:item.url,
      ...(item.protocol==='http'?{method:item.method}:{}),...(item.tool?{tool:item.tool}:{}),
      params:item.params.map(row=>row.name),writes:writes(item)}))); },
    // Codex calls the connection itself. An automatic one (Nexus, OpenAPI, Elasticsearch, MCP) is called first
    // without operation: the reply lists its operations (id, name, description, input schema) for the request, and
    // Codex calls again with the operation and args it chose. No other model plans the call.
    async agentCall(account,{name,request,args,operation},signal) {
      const item=await findEnabled(account,name);
      const timeout=AbortSignal.timeout(75000);
      const input=object(args)?args:{};
      let offered;
      const planner=async data=>{
        if(typeof operation!=='string'||!operation){ offered=data; throw problem('operation을 고르세요.',409); }
        return {operation,args:input};
      };
      const result=await callOne(item,{prompt:String(request??'').slice(0,8000),args:input,planner,signal:signal?AbortSignal.any([signal,timeout]):timeout});
      if(offered)return {ok:false,choose:true,name:item.name,service:offered.service,operations:offered.operations};
      return result;
    },
    async agentWrites(account,name) { return writes(await findEnabled(account,name)); },
    // The enabled 브라우저 원격 디버깅 and 공개 테스트 connections: the browsers the work browser connects to (a
    // 공개 테스트 one each of its addresses, as a public test: another PC allowed, human pace, cursor shown).
    browserEndpoints(account) { return serial(async()=>(await load(account)).filter(item=>item.enabled&&item.protocol==='cdp')
      .flatMap(item=>item.audience?item.urls.map(url=>({endpoint:url,presentation:true,remote:true})):[{endpoint:item.url,presentation:false,remote:false}])); },
    save(account,input) { return serial(async()=>{
      const items=await load(account);
      const previous=input?.id?items.find(item=>item.id===input.id):undefined;
      if(input?.id&&!previous)throw problem('등록된 연결을 찾을 수 없습니다.',404);
      if(!previous && items.length>=100)throw problem('연결은 최대 100개까지 등록할 수 있습니다.');
      const request=object(input)&&typeof input.name==='string'&&!input.name.trim()?{...input,name:inferName(input.url,items,previous)}:input;
      const config=validated(request,previous);
      if(items.some(item=>item.id!==config.id&&normalizeIntegrationName(item.name)===normalizeIntegrationName(config.name)))
        throw problem('이미 사용 중인 연결 이름입니다.',409);
      await save(account,previous?items.map(item=>item.id===config.id?config:item):[...items,config]);
      return {connection:display(config)};
    }); },
    delete(account,id) { return serial(async()=>{
      const items=await load(account);
      if(!items.some(item=>item.id===id))throw problem('등록된 연결을 찾을 수 없습니다.',404);
      await save(account,items.filter(item=>item.id!==id));
      return {deleted:true};
    }); },
    async trial(account,{id,mode},signal) {
      const config=await serial(async()=>(await load(account)).find(item=>item.id===id));
      if(!config)throw problem('등록된 연결을 찾을 수 없습니다.',404);
      // A browser's debugging port: which browser answers there (its /json/version).
      if(config.protocol==='cdp'){
        const check=async url=>{
          try {
            const timeout=AbortSignal.timeout(4000);
            const response=await fetcher(new URL('json/version',url),{redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
            const about=await response.json().catch(()=>null);
            const ok=response.ok&&typeof about?.webSocketDebuggerUrl==='string';
            return {ok,status:response.status,text:ok?`${about.Browser??'브라우저'} · 원격 디버깅 연결됨 (${about['Protocol-Version']?'CDP '+about['Protocol-Version']:'CDP'})`:'원격 디버깅 응답이 아닙니다.'};
          } catch { return {ok:false,status:0,text:'이 주소에서 브라우저 원격 디버깅이 응답하지 않습니다. 브라우저를 --remote-debugging-port로 실행했는지(다른 PC면 포트를 열었는지) 확인하세요.'}; }
        };
        if(!config.audience){const one=await check(config.url);return outcome(config,one.ok,one.status,one.text);}
        const each=await Promise.all(config.urls.map(check));
        const ready=each.filter(item=>item.ok).length;
        return outcome(config,ready===each.length,each.find(item=>!item.ok)?.status??200,
          `공개 테스트 브라우저 ${ready}/${each.length}개 응답\n`+each.map((item,index)=>`${config.urls[index]} · ${item.text}`).join('\n'));
      }
      if(mode==='detect'||config.mode==='auto'&&mode==='run'){
        const timeout=AbortSignal.timeout(20000);
        try {
          const detected=await discoverConnection(config,fetcher,{detect:true},signal?AbortSignal.any([signal,timeout]):timeout);
          return redactData(config,detected);
        } catch(error) { throw problem(error.integration?protect(config,error.message):'서비스 주소와 인증 및 조회 권한을 확인하세요.',422); }
      }
      const discover=mode==='tools';
      if(discover&&config.protocol!=='mcp')throw problem('MCP 연결에서 도구 목록을 조회할 수 있습니다.');
      if(!discover&&mode!=='run')throw problem('연결 작업을 선택하세요.');
      if(config.protocol==='mcp' && !discover && !config.tool)throw problem('호출할 MCP 도구를 선택하세요.');
      return execute(config,selection(config,{}),discover,signal);
    },
  };
}
