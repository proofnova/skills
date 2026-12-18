import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createIntegrations} from '../integrations.mjs';
import {integrationCalls,integrationCompletion,integrationMentions} from '../web/integration-reference.mjs';

const defaults={name:'ES 로그',protocol:'http',url:'http://localhost:1/logs/_search',method:'GET',enabled:true,
  headers:[],params:[],auth:{enabled:false,type:'basic',user:'',secret:''}};
const prompt=text=>({prompt:text,turnId:randomUUID(),sessionId:randomUUID()});
// What Codex does with call_connection for each @연결 of a request: a manual connection is called with its args; an
// automatic one is called first without operation (the reply lists its operations) and then with the operation and
// args Codex chose (choose stands for Codex's choice here).
async function send(service,input,choose){
  const results=[];
  for(const {name,args} of integrationCalls(input.prompt)){
    let result=await service.agentCall('a',{name,request:input.prompt,args});
    if(result.choose){
      const decision=await choose({service:result.service,prompt:input.prompt,operations:result.operations});
      result=await service.agentCall('a',{name,request:input.prompt,args:decision?.args,operation:decision?.operation??'none'});
    }
    results.push(result);
  }
  return results;
}
async function setup(t,fetcher){
  const directory=await mkdtemp(path.join(tmpdir(),'snc-integration-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  return {directory,service:createIntegrations({directory,fetcher,seal:text=>Buffer.from(text).toString('base64'),unseal:text=>Buffer.from(text,'base64').toString()})};
}

test('연결 이름과 중첩 JSON을 읽고 이메일, JSON 문자열의 멘션을 건너뛴다',()=>{
  assert.deepEqual(integrationCalls('qa@example.test @"ES 로그" {"body":{"q":"@inside"}} 다음 @mcp-logs.'),[
    {name:'ES 로그',args:{body:{q:'@inside'}}},{name:'mcp-logs',args:{}},
  ]);
  assert.deepEqual(integrationCalls('@scope/pkg `@literal` '+String.fromCharCode(92)+'@escaped'),[]);
  assert.throws(()=>integrationCalls('@x {"q":oops}'),/JSON/);
  assert.throws(()=>integrationCalls('@a @b @c @d @e'),/최대/);
});

test('추천은 커서 위치의 연결 이름만 바꾸고 일반 텍스트와 원래 인수는 보존한다',()=>{
  const prompt='조회 @es-lo {"q":"level:ERROR"}를 요약';
  const completion=integrationCompletion(prompt,prompt.indexOf('-'));
  assert.equal(prompt.slice(completion.start,completion.end),'@es-lo');
  assert.equal(completion.query,'es');
  const quoted='@"ES 로그" {"q":"level:ERROR"} 나머지';
  const match=integrationMentions(quoted)[0];
  assert.equal(quoted.slice(match.end),' 나머지');
  assert.equal(quoted.slice(match.start,match.nameEnd),'@"ES 로그"');
  assert.equal(integrationCompletion('@',1).query,'');
  assert.equal(integrationCompletion('@"ES 로',6).query,'ES 로');
  for(const value of ['qa@example','문서 `@es','@es {"q":"@nested','@pkg/name'])
    assert.equal(integrationCompletion(value,value.indexOf('/')<0?value.length:value.indexOf('/')),null);
});

test('계정과 헤더를 마스킹하고 URL 쿼리를 덮어쓴다',async t=>{
  let requests=0;
  const {directory,service}=await setup(t,async(url,opts)=>{
    requests++;
    assert.equal(url.pathname,'/logs/_search');
    assert.equal(url.searchParams.get('q'),'level:ERROR');
    assert.equal(url.searchParams.get('size'),'3');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.headers.get('authorization'),'Basic '+Buffer.from('search:secure-pass').toString('base64'));
    assert.equal(opts.headers.get('x-private'),'header-secret');
    return Response.json({hits:[{message:'billing error'}],echo:'secure-pass header-secret'});
  });
  const original={...defaults,auth:{enabled:true,type:'basic',user:'search',secret:'secure-pass'},
    headers:[{name:'X-Private',value:'header-secret'}],params:[{name:'q',value:'level:INFO'},{name:'size',value:'3'}]};
  const {connection}=await service.save('a',original);
  assert.equal(connection.auth.secret,undefined);
  assert.deepEqual(connection.headers,[{name:'x-private',saved:true}]);
  assert.equal((await service.list('b')).connections.length,0);
  const file=path.join(directory,'a','connections.json');
  assert.equal((await stat(file)).mode&0o777,0o600);
  assert.doesNotMatch(await readFile(file,'utf8'),/secure-pass|header-secret/);
  await service.save('a',{...connection,auth:{...connection.auth,secret:''},headers:[{name:'x-private',value:'',keep:true}]});
  const input=prompt('@"ES 로그" {"q":"level:ERROR"} 결과를 정리해줘');
  const [one]=await send(service,input);
  assert.equal(requests,1);
  assert.match(one.text,/billing error/);
  assert.doesNotMatch(one.text,/secure-pass|header-secret/);
  await assert.rejects(send(service,prompt('@missing')),/찾을 수 없습니다/);
  assert.equal(requests,1);
});

test('JSON 요청 본문과 인증 사용 여부 및 등록·비활성 검증',async t=>{
  let requests=0;
  const {service}=await setup(t,async(url,opts)=>{
    requests++;
    assert.equal(opts.method,'POST');
    assert.equal(opts.headers.has('authorization'),false);
    assert.deepEqual(JSON.parse(opts.body),{query:{match_all:{}}});
    assert.equal(url.searchParams.has('q'),false);
    return Response.json({ok:true});
  });
  const input={...defaults,name:'search-api',url:'http://localhost:1/logs/_search?q=stale',method:'POST',
    auth:{enabled:false,type:'bearer',user:'',secret:'disabled-token'}};
  const {connection}=await service.save('a',input);
  await assert.rejects(service.save('a',{...input,name:'SEARCH-API'}),/중복|사용 중/);
  assert.equal((await send(service,prompt('@search-api {"q":null,"body":{"query":{"match_all":{}}}}')))[0].ok,true);
  await service.save('a',{...input,id:connection.id,enabled:false});
  await assert.rejects(send(service,prompt('@search-api')),/꺼진 연결/);
  assert.equal(requests,1);
  await service.delete('a',connection.id);
  assert.equal((await service.list('a')).connections.length,0);
});

test('MCP Streamable HTTP 목록과 세션 및 SSE 도구 결과를 처리한다',async t=>{
  const methods=[];
  const {service}=await setup(t,async(_url,opts)=>{
    assert.equal(opts.headers.get('authorization'),'Bearer mcp-token');
    if(opts.method==='DELETE'){
      methods.push('DELETE');
      assert.equal(opts.headers.get('mcp-session-id'),'fixture');
      return new Response(null,{status:204});
    }
    const payload=JSON.parse(opts.body);
    methods.push(payload.method);
    const result=value=>Response.json({jsonrpc:'2.0',id:payload.id,result:value});
    if(payload.method==='initialize'){
      assert.equal(payload.params.protocolVersion,'2025-11-25');
      return Response.json({jsonrpc:'2.0',id:payload.id,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}}}},{headers:{'Mcp-Session-Id':'fixture'}});
    }
    assert.equal(opts.headers.get('mcp-session-id'),'fixture');
    assert.equal(opts.headers.get('mcp-protocol-version'),'2025-06-18');
    if(payload.method==='notifications/initialized')return new Response(null,{status:202});
    if(payload.method==='tools/list')return result({tools:[{name:'search_logs',inputSchema:{required:['level']}}]});
    assert.deepEqual(payload.params,{name:'search_logs',arguments:{size:3,level:'ERROR'}});
    const message=JSON.stringify({jsonrpc:'2.0',id:payload.id,result:{content:[{type:'text',text:'tool hit'}]}});
    const stream=new ReadableStream({start(controller){
      controller.enqueue(Buffer.from('event: message\r\ndata: '+message+'\r\n\r\n'));
    }});
    return new Response(stream,{headers:{'Content-Type':'text/event-stream'}});
  });
  const {connection}=await service.save('a',{...defaults,name:'mcp-logs',protocol:'mcp',tool:'search_logs',
    auth:{enabled:true,type:'bearer',user:'',secret:'mcp-token'},params:[{name:'size',value:'3',json:true}]});
  assert.deepEqual((await service.trial('a',{id:connection.id,mode:'tools'})).tools[0].required,['level']);
  const [result]=await send(service,prompt('@mcp-logs {"level":"ERROR"}'));
  assert.equal(result.ok,true);
  assert.match(result.text,/tool hit/);
  assert.deepEqual(methods,['initialize','notifications/initialized','tools/list','DELETE','initialize','notifications/initialized','tools/call','DELETE']);
});

test('자동 Elasticsearch는 인덱스·필드를 확인하고 모델이 고른 검색만 전송한다',async t=>{
  const paths=[];
  const {service}=await setup(t,async(url,opts)=>{
    paths.push(url.pathname);
    assert.equal(opts.headers.get('authorization'),'ApiKey elastic-fixture-key');
    if(url.pathname==='/es')return Response.json({version:{number:'9.0.0'}},{headers:{'x-elastic-product':'Elasticsearch'}});
    if(url.pathname.endsWith('/_resolve/index/*'))return Response.json({indices:[{name:'qa-logs'}]});
    if(url.pathname.endsWith('/_field_caps'))return Response.json({fields:{level:{keyword:{type:'keyword'}},'@timestamp':{date:{type:'date'}}}});
    assert.equal(url.pathname,'/es/qa-logs/_search');
    assert.equal(opts.method,'POST');
    assert.deepEqual(JSON.parse(opts.body),{size:3,query:{bool:{filter:[{term:{level:'ERROR'}},{range:{'@timestamp':{gte:'now-1h'}}}]}},sort:[{'@timestamp':'desc'}]});
    return Response.json({hits:['confirmed']});
  });
  const {connection}=await service.save('a',{...defaults,mode:'auto',protocol:'auto',name:'',url:'http://localhost:9200/es',
    auth:{enabled:true,type:'api-key',user:'',secret:'elastic-fixture-key'}});
  assert.equal(connection.name,'localhost-9200');
  const detected=await service.trial('a',{id:connection.id,mode:'run'});
  assert.equal(detected.service,'Elasticsearch');
  const [result]=await send(service,prompt('@localhost-9200 최근 1시간 ERROR 3개'),meta=>{
    assert.doesNotMatch(JSON.stringify(meta),/elastic-fixture-key/u);
    assert.equal(meta.operations[0].name,'qa-logs');
    return {operation:meta.operations[0].id,args:{size:3,filters:[{field:'level',op:'term',value:'ERROR'},
      {field:'@timestamp',op:'gte',value:'now-1h'}],sort:'@timestamp'}};
  });
  assert.equal(result.ok,true);
  assert.equal(result.operation,'검색 · qa-logs');
  assert.equal(paths.filter(path=>path.endsWith('/_search')).length,1);
});

test('자동 MCP는 조회 도구를 발견해 필수 인수를 확인한다',async t=>{
  let count=0;
  const {service}=await setup(t,async(_url,opts)=>{
    const payload=JSON.parse(opts.body);
    const reply=result=>Response.json({jsonrpc:'2.0',id:payload.id,result});
    if(payload.method==='initialize')return reply({protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'Logs MCP'}});
    if(payload.method==='notifications/initialized')return new Response(null,{status:202});
    if(payload.method==='tools/list')return reply({tools:[
      {name:'search_logs',inputSchema:{type:'object',required:['level'],properties:{level:{enum:['ERROR','INFO']}}}},
      {name:'delete_logs',annotations:{destructiveHint:true},inputSchema:{type:'object'}},
    ]});
    count++;
    assert.deepEqual(payload.params,{name:'search_logs',arguments:{level:'ERROR'}});
    return reply({content:[{type:'text',text:'mcp-result'}]});
  });
  await service.save('a',{...defaults,mode:'auto',protocol:'auto',name:'logs-mcp',url:'http://localhost/mcp'});
  const plan=(args)=>(meta)=>{
    assert.equal(meta.service,'Logs MCP');
    assert.deepEqual(meta.operations.map(item=>item.name),['search_logs']);
    return {operation:meta.operations[0].id,args};
  };
  const [bad]=await send(service,prompt('@logs-mcp 오류 조회'),plan({}));
  assert.equal(bad.ok,false);
  assert.equal(count,0);
  const [good]=await send(service,prompt('@logs-mcp ERROR 조회'),plan({level:'ERROR'}));
  assert.equal(good.operation,'search_logs');
  assert.equal(count,1);
});

test('자동 OpenAPI는 같은 주소의 명세에 있는 조회와 지정한 파라미터만 요청한다',async t=>{
  const paths=[];
  const doc={openapi:'3.1.0',info:{title:'Inventory'},servers:[{url:'/v1'}],paths:{
    '/items/{id}':{get:{operationId:'getItem',parameters:[
      {in:'path',name:'id',required:true,schema:{type:'string'}},
      {in:'query',name:'limit',schema:{type:'integer',maximum:10}},
    ]},delete:{operationId:'removeItem'}},
    '/external':{get:{operationId:'external',servers:[{url:'https://example.org'}]}},
  }};
  const {service}=await setup(t,async(url,opts)=>{
    paths.push(url.pathname);
    assert.equal(url.host,'localhost');
    if(url.pathname==='/')return new Response('',{status:404});
    if(url.pathname==='/openapi.json')return Response.json(doc);
    assert.equal(opts.method,'GET');
    assert.equal(url.pathname,'/v1/items/abc');
    assert.equal(url.searchParams.get('limit'),'3');
    return Response.json({stock:3});
  });
  await service.save('a',{...defaults,mode:'auto',protocol:'auto',name:'inventory',url:'http://localhost'});
  const [result]=await send(service,prompt('@inventory abc 제품 조회 3건'),meta=>{
    assert.deepEqual(meta.operations.map(item=>item.name),['getItem']);
    return {operation:meta.operations[0].id,args:{path:{id:'abc'},query:{limit:3}}};
  });
  assert.equal(result.ok,true);
  assert.equal(result.operation,'getItem');
  assert.equal(paths.filter(path=>path.startsWith('/v1/')).length,1);
});

const nexusComponent=(version,extra={})=>({id:'Y29tcG9uZW50LTE',repository:'maven-releases',format:'maven2',group:'com.snc',name:'core',version,
  assets:[{id:'YXNzZXQtMQ',path:'com/snc/core/'+version+'/core-'+version+'.jar',downloadUrl:'http://localhost/nexus/repository/maven-releases/x.jar',
    repository:'maven-releases',format:'maven2',contentType:'application/java-archive',fileSize:1024,lastModified:'2026-12-01T00:00:00Z',
    uploader:'deploy',uploaderIp:'10.0.0.5',checksum:{sha1:'a'.repeat(40),md5:'b'.repeat(32),sha256:'c'.repeat(64),sha512:'d'.repeat(128)},
    maven2:{extension:'jar'}}],...extra});

test('Nexus 형식은 기본 주소만 저장하고 서버 명세에서 정한 조회만 고르며 다음 페이지 토큰을 보존한다',async t=>{
  const requests=[];
  const swagger={swagger:'2.0',info:{title:'Nexus Repository Manager REST API'},host:'nexus-internal:8081',basePath:'/service/rest',paths:{
    '/v1/status':{get:{operationId:'isAvailable'}},
    '/v1/repositories':{get:{operationId:'getRepositories'}},
    '/v1/search':{get:{operationId:'search',parameters:[{in:'query',name:'continuationToken',type:'string'},{in:'query',name:'repository',type:'string'},
      {in:'query',name:'maven.groupId',type:'string'},{in:'query',name:'sort',type:'string',enum:['group','name','version','repository']}]}},
    '/v1/components/{id}':{get:{operationId:'getComponentById',parameters:[{in:'path',name:'id',required:true,type:'string'}]},
      delete:{operationId:'deleteComponent'}},
    '/v1/security/users':{get:{operationId:'getUsers'}},
  }};
  const {directory,service}=await setup(t,async(url,opts)=>{
    requests.push(url.pathname+url.search);
    assert.equal(url.host,'localhost');
    assert.equal(opts.headers.get('authorization'),'Basic '+Buffer.from('ci-bot:nexus-pass').toString('base64'));
    if(url.pathname==='/nexus/service/rest/swagger.json')return Response.json(swagger);
    if(url.pathname==='/nexus/service/rest/v1/repositories')
      return Response.json([{name:'maven-releases',format:'maven2',type:'hosted',url:'http://localhost/nexus/repository/maven-releases'},
        {name:'npm-proxy',format:'npm',type:'proxy',url:'http://localhost/nexus/repository/npm-proxy',attributes:{proxy:{remoteUrl:'https://registry.npmjs.org'}}}]);
    assert.equal(opts.method,'GET');
    assert.equal(url.pathname,'/nexus/service/rest/v1/search');
    // A full page is longer than the 3,500 characters shown to the model; the token is sent last by Nexus.
    return Response.json({items:Array.from({length:12},(_,index)=>nexusComponent('1.'+index)),continuationToken:'next-page-88'});
  });
  const {connection}=await service.save('a',{...defaults,service:'nexus',mode:'manual',protocol:'mcp',name:'',
    url:'http://localhost/nexus/#browse/search=keyword',auth:{enabled:true,type:'basic',user:'ci-bot',secret:'nexus-pass'}});
  assert.deepEqual([connection.service,connection.mode,connection.protocol,connection.method,connection.url],
    ['nexus','auto','http','GET','http://localhost/nexus']);
  assert.equal(connection.auth.saved,true);
  assert.doesNotMatch(await readFile(path.join(directory,'a','connections.json'),'utf8'),/nexus-pass/);
  assert.equal((await service.agentList('a'))[0].writes,false);
  const detected=await service.trial('a',{id:connection.id,mode:'run'});
  assert.equal(detected.service,'Nexus Repository · 저장소 2개 · 서버 API 명세');
  assert.deepEqual(detected.operations.map(item=>item.name),
    ['상태 확인 · isAvailable','저장소 목록 · getRepositories','컴포넌트 검색 · search','컴포넌트 조회 · getComponentById']);
  requests.length=0;
  const [result]=await send(service,prompt('@'+connection.name+' maven-releases에서 com.snc 컴포넌트 찾아줘'),meta=>{
    assert.equal(meta.service,'Nexus Repository');
    assert.doesNotMatch(JSON.stringify(meta),/nexus-pass|getUsers|deleteComponent/u);
    const search=meta.operations.find(item=>item.name==='컴포넌트 검색 · search');
    assert.deepEqual(Object.keys(search.schema.properties.query.properties),['continuationToken','repository','maven.groupId','sort']);
    return {operation:search.id,args:{query:{repository:'maven-releases','maven.groupId':'com.snc',continuationToken:'page-2'}}};
  });
  assert.equal(result.ok,true);
  assert.equal(result.operation,'컴포넌트 검색 · search');
  // Besides reading the spec (once to list the operations, once to call), only the chosen search is sent.
  assert.deepEqual(requests.filter(item=>!item.endsWith('/swagger.json')),['/nexus/service/rest/v1/search?repository=maven-releases&maven.groupId=com.snc&continuationToken=page-2']);
  assert.match(result.text,/^\{"continuationToken":"next-page-88","count":12,/u);
  assert.match(result.text,/"sha1":"a{40}","sha256":"c{64}"/u);
  assert.doesNotMatch(result.text,/uploaderIp|sha512|"md5"/u);
  assert.equal(result.truncated,true);
});

test('Nexus 명세를 받을 수 없으면 기본 조회 목록으로 저장소 필수 값을 확인하고 단건을 조회한다',async t=>{
  const calls=[];
  const {service}=await setup(t,async url=>{
    if(url.pathname==='/service/rest/swagger.json')return new Response('forbidden',{status:403});
    if(url.pathname==='/service/rest/v1/repositories')return new Response('',{status:401});
    calls.push(url.pathname+url.search);
    if(url.pathname==='/service/rest/v1/status')return new Response(null,{status:200});
    assert.equal(url.pathname,'/service/rest/v1/assets/YXNzZXQtMQ');
    return Response.json(nexusComponent('2.0').assets[0]);
  });
  const {connection}=await service.save('a',{...defaults,service:'nexus',name:'nexus',url:'http://localhost/service/rest/v1/status'});
  assert.equal(connection.url,'http://localhost/');
  await assert.rejects(service.trial('a',{id:connection.id,mode:'run'}),/Nexus 저장소 목록을 조회하지 못했습니다/);
  const choose=(name,args)=>meta=>{
    assert.equal(meta.operations.length,8);
    return {operation:meta.operations.find(item=>item.name===name).id,args};
  };
  const [missing]=await send(service,prompt('@nexus 저장소 컴포넌트 목록'),choose('저장소 컴포넌트 목록 · getComponents',{query:{}}));
  assert.equal(missing.ok,false);
  assert.match(missing.text,/필수 파라미터/);
  const [status]=await send(service,prompt('@nexus 상태 확인'),choose('상태 확인 · isAvailable',{}));
  assert.deepEqual([status.ok,status.status,status.text],[true,200,'']);
  const [asset]=await send(service,prompt('@nexus 자산 YXNzZXQtMQ 조회'),choose('자산 조회 · getAssetById',{path:{id:'YXNzZXQtMQ'}}));
  assert.equal(asset.ok,true);
  assert.deepEqual(JSON.parse(asset.text),{id:'YXNzZXQtMQ',path:'com/snc/core/2.0/core-2.0.jar',repository:'maven-releases',format:'maven2',
    downloadUrl:'http://localhost/nexus/repository/maven-releases/x.jar',contentType:'application/java-archive',fileSize:1024,
    lastModified:'2026-12-01T00:00:00Z',sha1:'a'.repeat(40),sha256:'c'.repeat(64)});
  assert.deepEqual(calls,['/service/rest/v1/status','/service/rest/v1/assets/YXNzZXQtMQ']);
});

test('브라우저 원격 디버깅 (CDP): only this PC\'s address, a browser answering on it, not a tool Codex calls; enabled ones are the work browser\'s', async t => {
  const asked=[];
  const {service}=await setup(t,async (url)=>{
    asked.push(String(url));
    if(String(url)==='http://127.0.0.1:9222/json/version')return Response.json({Browser:'Edg/140.0.0.0','Protocol-Version':'1.3',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/browser/x'});
    throw new TypeError('fetch failed');
  });
  const base={name:'내 Edge',protocol:'cdp',enabled:true,auth:{enabled:false,type:'basic',user:'',secret:''},headers:[],params:[]};
  for(const url of ['http://10.0.0.5:9222','https://127.0.0.1:9222','http://127.0.0.1','http://user:pw@127.0.0.1:9222'])
    await assert.rejects(service.save('a',{...base,url}),/이 PC의 주소/u,url);
  const {connection}=await service.save('a',{...base,url:'http://localhost:9222/json'});
  assert.deepEqual([connection.protocol,connection.url,connection.mode],['cdp','http://127.0.0.1:9222/','manual']);
  const off=(await service.save('a',{...base,name:'꺼진 브라우저',url:'http://127.0.0.1:9333',enabled:false})).connection;
  await service.save('a',{name:'ES 로그',protocol:'http',url:'http://localhost:1/logs/_search',method:'GET',enabled:true,headers:[],params:[],auth:{enabled:false,type:'basic',user:'',secret:''}});
  // The work browser connects to the enabled ones; Codex's connection tools do not list or call them.
  assert.deepEqual(await service.browserEndpoints('a'),[{endpoint:'http://127.0.0.1:9222/',presentation:false,remote:false}]);
  assert.deepEqual((await service.agentList('a')).map(item=>item.name),['ES 로그']);
  await assert.rejects(service.agentCall('a',{name:'내 Edge',request:'열어줘',args:{}}),/작업 브라우저로 씁니다/u);
  // 연결 확인: which browser answers there.
  const ok=await service.trial('a',{id:connection.id,mode:'run'});
  assert.deepEqual([ok.ok,ok.protocol],[true,'cdp']);
  assert.match(ok.text,/Edg\/140.*원격 디버깅 연결됨.*CDP 1\.3/u);
  const down=await service.trial('a',{id:off.id,mode:'run'});
  assert.equal(down.ok,false);
  assert.match(down.text,/--remote-debugging-port/u);
  assert.ok(asked.every(url=>url.startsWith('http://127.0.0.1:')),'only this PC is asked');
});

test('공개 테스트: the viewers\' browsers, as many as given (another PC by IP), each one checked; the tests run in all of them', async t => {
  const answering=new Set(['http://192.168.0.20:9223/json/version','http://127.0.0.1:9222/json/version']);
  const {service}=await setup(t,async url=>{
    if(answering.has(String(url)))return Response.json({Browser:'Edg/140.0.0.0','Protocol-Version':'1.3',webSocketDebuggerUrl:'ws://x/devtools/browser/y'});
    throw new TypeError('fetch failed');
  });
  const base={name:'공개 테스트',protocol:'cdp',audience:true,enabled:true,auth:{enabled:false,type:'basic',user:'',secret:''},headers:[],params:[]};
  for(const urls of ['','http://viewer.example.com:9222','https://192.168.0.20:9223','http://192.168.0.20',Array.from({length:21},(_,i)=>`http://10.0.0.${i+1}:9222`).join('\n')])
    await assert.rejects(service.save('a',{...base,urls}),/주소/u,urls.slice(0,40));
  const {connection}=await service.save('a',{...base,urls:'http://192.168.0.20:9223\nhttp://localhost:9222\nhttp://10.0.0.7:9222\nhttp://192.168.0.20:9223'});
  assert.deepEqual(connection.urls,['http://192.168.0.20:9223/','http://127.0.0.1:9222/','http://10.0.0.7:9222/'],'one each, repeats dropped');
  assert.deepEqual((await service.browserEndpoints('a')).map(item=>[item.endpoint,item.presentation,item.remote]),
    [['http://192.168.0.20:9223/',true,true],['http://127.0.0.1:9222/',true,true],['http://10.0.0.7:9222/',true,true]]);
  const checked=await service.trial('a',{id:connection.id,mode:'run'});
  assert.equal(checked.ok,false);
  assert.match(checked.text,/공개 테스트 브라우저 2\/3개 응답/u);
  assert.match(checked.text,/10\.0\.0\.7:9222\/ · 이 주소에서 브라우저 원격 디버깅이 응답하지 않습니다/u);
  // A 브라우저 원격 디버깅 (not 공개 테스트) connection still takes only this PC.
  await assert.rejects(service.save('a',{...base,audience:false,name:'내 브라우저',url:'http://192.168.0.20:9223'}),/이 PC의 주소/u);
});
