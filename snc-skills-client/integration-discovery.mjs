const object = value => !!value && Object.getPrototypeOf(value) === Object.prototype;
const own = (value,key) => !!value && Object.hasOwn(value,key);
const scalar = value => ['string','number','boolean'].includes(typeof value);
const noResult = '요청에 맞는 조회 작업이나 필수 값을 확인하지 못했습니다.';
const fail = (message=noResult) => Object.assign(new Error(message),{integration:true,status:422});
const label = (value,length=160) => typeof value==='string' ? value.slice(0,length) : '';
const sensitive = /authorization|api[-_ ]?key|password|secret|credential|access[-_ ]?token|session[-_ ]?token/iu;

function reference(schema, doc) {
  if (!schema?.$ref) return schema;
  if (typeof schema.$ref!=='string' || !schema.$ref.startsWith('#/')) return undefined;
  return schema.$ref.slice(2).split('/').reduce((value, part)=>{
    const key=part.replaceAll('~1','/').replaceAll('~0','~');
    return own(value,key) ? value[key] : undefined;
  },doc);
}

export function compactSchema(schema, doc=schema, depth=0) {
  if(depth>5)return undefined;
  const source=reference(schema,doc);
  if(!object(source))return undefined;
  const safe={};
  for (const key of ['type','title','description','const','minimum','maximum','minLength','maxLength','minItems','maxItems']) {
    if (scalar(source[key]) || source[key]===null) safe[key]=typeof source[key]==='string'?label(source[key],180):source[key];
    else if(key==='type' && Array.isArray(source[key]))safe.type=source[key].filter(x=>typeof x==='string').slice(0,6);
  }
  if(Array.isArray(source.enum))safe.enum=source.enum.filter(x=>scalar(x)||x===null).slice(0,30);
  if(Array.isArray(source.required))safe.required=source.required.filter(x=>typeof x==='string'&&!sensitive.test(x)).slice(0,35);
  if(object(source.properties))safe.properties=Object.fromEntries(Object.entries(source.properties).filter(([key])=>!sensitive.test(key)).slice(0,45)
    .map(([key,value])=>[key,compactSchema(value,doc,depth+1)??{}]));
  if(source.items)safe.items=compactSchema(source.items,doc,depth+1);
  for(const key of ['anyOf','oneOf','allOf'])
    if(Array.isArray(source[key]))safe[key]=source[key].slice(0,6).map(item=>compactSchema(item,doc,depth+1)??{});
  if(source.nullable===true)safe.nullable=true;
  return safe;
}

export function validInput(value, schema, depth=0) {
  if(depth>8)return false;
  if (!schema) return true;
  if(value===null && schema.nullable)return true;
  const type=value===null?'null':Array.isArray(value)?'array':typeof value;
  const types=Array.isArray(schema.type)?schema.type:schema.type?[schema.type]:[];
  if(types.length && !types.includes(type) && !(types.includes('integer')&&Number.isInteger(value)))return false;
  if(own(schema,'const') && value!==schema.const || schema.enum && !schema.enum.includes(value))return false;
  if(schema.allOf && !schema.allOf.every(item=>validInput(value,item,depth+1)) ||
    schema.anyOf && !schema.anyOf.some(item=>validInput(value,item,depth+1)) ||
    schema.oneOf && schema.oneOf.filter(item=>validInput(value,item,depth+1)).length!==1)return false;
  if(type==='string')return value.length>=(schema.minLength??0) && value.length<=(schema.maxLength??2000);
  if(type==='number')return Number.isFinite(value) && value>=(schema.minimum??-Infinity) && value<=(schema.maximum??Infinity);
  if(type==='array')return value.length>=(schema.minItems??0) && value.length<=Math.min(schema.maxItems??100,100) &&
    value.every(item=>validInput(item,schema.items,depth+1));
  if(type==='object')return object(value) && (schema.required??[]).every(key=>own(value,key)) &&
    Object.entries(value).every(([key,item])=>!sensitive.test(key)&&(!schema.properties||own(schema.properties,key)) &&
      validInput(item,schema.properties?.[key],depth+1));
  return true;
}

function ranked(options,prompt) {
  const terms=[...new Set(prompt.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)??[])].slice(0,40);
  const score=item=>{
    const sample=(item.name+' '+item.description).toLowerCase();
    return terms.reduce((sum,term)=>sum+Number(sample.includes(term)),0);
  };
  return options.map(item=>({item,score:score(item)})).sort((a,b)=>b.score-a.score).slice(0,35).map(entry=>entry.item);
}

export async function selectOperation(service, operations, prompt, plan) {
  const visible=[];
  let budget=42000;
  for (const option of ranked(operations,prompt)) {
    const {id,name,description,schema}=option;
    const display={id,name,description,schema};
    budget-=JSON.stringify(display).length;
    if(budget<0)break;
    visible.push(display);
  }
  if(!visible.length)throw fail('자동으로 사용할 수 있는 조회 작업이 없습니다.');
  if(!plan)throw fail('자동 연결을 사용하려면 SNC Client와 서버를 함께 업데이트하세요.');
  const decision=await plan({service,prompt,operations:visible});
  if(!object(decision) || typeof decision.operation!=='string' || !object(decision.args) ||
      !operations.some(item=>item.id===decision.operation) || JSON.stringify(decision.args).length>12000)
    throw fail('고른 작업을 이 연결에서 찾지 못했습니다. operation 없이 다시 호출해 작업 목록을 확인하세요.');
  return {operation:operations.find(item=>item.id===decision.operation),args:decision.args};
}

const standardReadName = /^(?:get|list|read|search|query|find|describe|fetch|lookup|inspect|status|count|resolve)(?:$|[-_.]|[A-Z])/u;
export function mcpOptions(tools) {
  return tools.filter(tool=>tool.annotations?.destructiveHint!==true && tool.annotations?.readOnlyHint!==false &&
    (tool.annotations?.readOnlyHint===true || standardReadName.test(tool.name)))
    .filter(tool=>!tool.required?.some(name=>sensitive.test(name)))
    .map((tool,index)=>({id:'mcp-'+index,tool:tool.name,name:tool.name,description:tool.description,schema:tool.schema}));
}

function recognized(value) {
  return object(value?.paths) && (typeof value.openapi==='string' && /^3\./u.test(value.openapi) || value.swagger==='2.0');
}

async function loadSpec(base, initial, get) {
  if(recognized(initial?.value))return {sample:initial, where:base};
  const local=new URL(base);
  local.search=''; local.pathname=local.pathname.replace(/\/$/u,'');
  const keys=[local.pathname,''].flatMap(prefix=>['/openapi.json','/v3/api-docs','/swagger.json'].map(suffix=>prefix+suffix));
  for(const pathname of new Set(keys)) {
    const where=new URL(pathname,base);
    const sample=await get(where);
    if(recognized(sample?.value))return {sample,where};
  }
}

function group(parameters, place, doc) {
  const selected=parameters.filter(param=>param.in===place);
  return {type:'object',properties:Object.fromEntries(selected.map(param=>[param.name,compactSchema(param.schema??param,doc)??{}])),
    required:selected.filter(param=>param.required||place==='path').map(param=>param.name)};
}

function openApiOperations(base, where, doc) {
  const operations=[];
  for(const [route,itemRef] of Object.entries(doc.paths)) {
    const item=reference(itemRef,doc);
    const action=item?.get;
    if(!action||!route.startsWith('/')||route.startsWith('//')||/[?#\\]/u.test(route))continue;
    const endpoint=(action.servers??item.servers??doc.servers)?.[0]?.url ?? doc.basePath ?? '/';
    let root;
    try { root=new URL(endpoint,where); } catch { continue; }
    if(root.origin!==base.origin || root.username || root.password || /[{}]/u.test(root.pathname) ||
        doc.swagger==='2.0' && doc.host && doc.host!==base.host)continue;
    const parameters=[...new Map([...(item.parameters??[]),...(action.parameters??[])].map(param=>reference(param,doc)).filter(param=>param?.name)
      .map(param=>[param.in+':'+param.name,param])).values()];
    if(parameters.some(p=>p.required&&(!['path','query'].includes(p.in)||sensitive.test(p.name))))continue;
    const path=group(parameters,'path',doc), query=group(parameters.filter(p=>!sensitive.test(p.name)),'query',doc);
    if([...route.matchAll(/\{([^{}]+)\}/gu)].some(match=>!own(path.properties,match[1])))continue;
    const schema={type:'object',properties:{path,query},required:[path.required.length?'path':'',query.required.length?'query':''].filter(Boolean)};
    operations.push({id:'http-'+operations.length,name:label(action.operationId)||'GET '+route,
      description:label(action.summary??action.description,280),route,root,schema,
      queryStyle:Object.fromEntries(parameters.filter(param=>param.in==='query').map(param=>[param.name,{explode:param.explode,collectionFormat:param.collectionFormat}]))});
    if(operations.length>=180)break;
  }
  return operations;
}

function apiRequest(base, operation, args) {
  if(!validInput(args,operation.schema))throw fail('API 명세에 맞는 필수 파라미터를 확인하지 못했습니다.');
  const url=new URL(operation.root);
  const route=operation.route.replace(/\{([^{}]+)\}/gu,(_whole,key)=>{
    const value=args.path?.[key];
    if(!scalar(value)||value==='.'||value==='..'|| /[/\\]/u.test(String(value)))throw fail('API 경로 파라미터를 확인하세요.');
    return encodeURIComponent(value);
  });
  url.pathname=url.pathname.replace(/\/$/u,'')+route;
  url.search='';
  url.hash='';
  if(url.origin!==base.origin)throw fail();
  for(const [key,value] of Object.entries(args.query??{})){
    const style=operation.queryStyle[key];
    if(Array.isArray(value) && value.every(scalar)){
      if(style?.explode===false||style?.collectionFormat==='csv')url.searchParams.set(key,value.join(','));
      else for(const entry of value)url.searchParams.append(key,String(entry));
    }else if(scalar(value))url.searchParams.set(key,String(value));
    else throw fail('지원하는 쿼리 값은 문자열, 숫자, 참·거짓과 배열입니다.');
  }
  return {url,method:'GET'};
}

const validIndex = value => typeof value==='string' && /^[a-z0-9][a-z0-9._-]{0,150}$/u.test(value);
const fieldName = value => /^[\w.@-]{1,100}$/u.test(value) && !sensitive.test(value);
const dateMath = /^(?:now(?:[+-]\d{1,4}[yMwdhHms])?(?:\/[yMwdhHms])?|\d{4}-\d{2}-\d{2}(?:T[\d:.+-]+Z?)?)$/u;
const commonFields=['@timestamp','timestamp','message','log.level','log.level.keyword','level','level.keyword','service.name','event.dataset','error.message'];
function esRoot(base) {
  const root=new URL(base);
  root.search='';root.hash='';
  root.pathname=root.pathname.replace(/\/$/u,'').replace(/\/(?:[^/]+\/)?_search$/u,'');
  return root;
}

async function elastic(root,get,initial,prompt,plan) {
  const at=suffix=>new URL(root.pathname.replace(/\/$/u,'')+'/'+suffix,root);
  const scoped=initial.pathname.match(/\/([^/]+)\/_search\/?$/u)?.[1];
  let indices=scoped&&validIndex(scoped)?[scoped]:[];
  if(!indices.length){
    const reply=await get(at('_resolve/index/*?expand_wildcards=open&filter_path=indices.name,aliases.name,data_streams.name'));
    const found=reply?.value;
    indices=[...new Set(['data_streams','aliases','indices'].flatMap(key=>Array.isArray(found?.[key])?found[key].map(item=>item?.name):[]))]
      .filter(validIndex);
  }
  const shortlist=ranked(indices.map(name=>({name,description:/logs?/u.test(name)?'로그 log search':''})),prompt).slice(0,8).map(item=>item.name);
  if(!shortlist.length)throw fail('Elasticsearch 인덱스를 조회할 수 없습니다. 연결 계정의 인덱스 조회 권한을 확인하세요.');
  const discovered=await Promise.all(shortlist.map(async(name,index)=>{
    const url=at(encodeURIComponent(name)+'/_field_caps');
    url.searchParams.set('fields',commonFields.join(',')+',log.*,event.*,service.*,error.*');
    url.searchParams.set('filter_path','fields.*.*.type');
    const caps=await get(url);
    const fields=new Map(Object.entries(caps?.value?.fields??{}).filter(([key,types])=>fieldName(key)&&object(types))
      .slice(0,90).map(([key,types])=>[key,Object.keys(types)]));
    if(!fields.size)return null;
    return {id:'es-'+index,name,fields,description:'Elasticsearch log search using field capabilities',
      schema:{type:'object',properties:{size:{type:'integer',minimum:1,maximum:25},
        filters:{type:'array',maxItems:8,items:{type:'object',properties:{
          field:{enum:[...fields.keys()]}, op:{enum:['match','term','gte','lte']}, value:{type:['string','integer','number','boolean']},
        },required:['field','op','value']}},
        sort:{enum:[...fields].filter(([,types])=>types.some(type=>type==='date'||type==='date_nanos')).map(([key])=>key)},
      }}};
  }));
  const operations=discovered.filter(Boolean);
  if(!operations.length)throw fail('Elasticsearch 필드 정보를 확인할 수 없습니다. 연결 계정의 메타데이터 조회 권한을 확인하세요.');
  if(!plan)return {service:'Elasticsearch',operations:opsForDisplay(operations)};
  const {operation,args}=await selectOperation('Elasticsearch',operations,prompt,plan);
  if(!validInput(args,operation.schema))throw fail('검색 조건이 등록 인덱스의 필드 형식과 맞지 않습니다.');
  const filter=(args.filters??[]).map(({field,op,value})=>{
    if(op==='match'||op==='term')return {[op]:{[field]:value}};
    const types=operation.fields.get(field);
    if(typeof value!=='number' && (!types.some(type=>type==='date'||type==='date_nanos')||!dateMath.test(value)))throw fail('검색 범위의 날짜나 수치를 확인하세요.');
    return {range:{[field]:{[op]:value}}};
  });
  const body={size:args.size??5,query:filter.length?{bool:{filter}}:{match_all:{}}};
  if(args.sort)body.sort=[{[args.sort]:'desc'}];
  return {url:at(encodeURIComponent(operation.name)+'/_search'),method:'POST',body,operation:'검색 · '+operation.name};
}
export const opsForDisplay = operations => operations.slice(0,30).map(({name,description})=>({name,description}));

export async function discoverHttp(base,get,{prompt='',plan,detect=false}={}) {
  const root=esRoot(base);
  const searchEndpoint=/\/_search\/?$/u.test(base.pathname);
  const initial=searchEndpoint?null:await get(base);
  const rootReply=base.href===root.href?initial:await get(root);
  if(initial?.elastic || rootReply?.elastic || rootReply?.value?.version?.number && rootReply.value.tagline==='You Know, for Search')
    return elastic(root,get,base,detectionPrompt(prompt),detect?null:plan);
  const spec=await loadSpec(base,initial,get);
  if(!spec)return null;
  const service=label(spec.sample.value.info?.title)||'OpenAPI';
  const operations=openApiOperations(base,spec.where,spec.sample.value);
  if(detect)return {service,operations:opsForDisplay(operations)};
  const {operation,args}=await selectOperation(service,operations,prompt,plan);
  return {...apiRequest(base,operation,args),operation:operation.name};
}

function detectionPrompt(prompt) { return prompt||'로그 log search'; }

// Nexus Repository preset: the user gives only the Nexus address and account, and the planner picks from a fixed set of
// read-only REST v1 lookups. Their parameters come from the server's own Swagger (format-specific search keys differ by
// release); the built-in subset below keeps the preset working when a proxy, permission or size limit hides it.
const nexusOperations=[
  ['/v1/status','상태 확인','Nexus가 읽기 요청을 받을 수 있는지 확인. 정상이면 HTTP 200과 빈 본문'],
  ['/v1/repositories','저장소 목록','저장소 이름·포맷(maven2, npm 등)·유형(hosted, proxy, group)·URL'],
  ['/v1/search','컴포넌트 검색','repository·format·group·name·version·q 조건으로 컴포넌트 좌표·버전·자산 체크섬 검색. 다음 페이지는 응답의 continuationToken을 query로 다시 전달'],
  ['/v1/search/assets','자산 검색','같은 조건으로 파일(자산) 경로·체크섬·크기 검색. 다음 페이지는 continuationToken'],
  ['/v1/components','저장소 컴포넌트 목록','query.repository 저장소의 컴포넌트 목록. 다음 페이지는 continuationToken'],
  ['/v1/components/{id}','컴포넌트 조회','검색 결과의 컴포넌트 id로 좌표·버전·자산 조회'],
  ['/v1/assets','저장소 자산 목록','query.repository 저장소의 자산(파일) 목록. 다음 페이지는 continuationToken'],
  ['/v1/assets/{id}','자산 조회','자산 id로 경로·체크섬·크기·다운로드 URL 조회'],
];
const query=(name,description,extra={})=>({in:'query',name,type:'string',...(description?{description}:{}),...extra});
const pageToken=query('continuationToken','이전 응답의 continuationToken (다음 페이지)');
const searchKeys=[pageToken,query('q','키워드'),query('repository','저장소 이름'),query('format','포맷 (maven2, npm, raw, docker 등)'),
  query('group','그룹 (Maven groupId, npm scope)'),query('name','이름 (Maven artifactId, npm 패키지)'),query('version','버전'),
  query('sort','정렬 기준',{enum:['group','name','version','repository']}),query('direction','정렬 방향',{enum:['asc','desc']}),
  query('sha1','SHA-1 체크섬'),query('sha256','SHA-256 체크섬'),query('maven.groupId'),query('maven.artifactId'),
  query('maven.baseVersion','SNAPSHOT 기준 버전'),query('maven.extension'),query('maven.classifier'),query('npm.scope')];
const byId=[{in:'path',name:'id',required:true,type:'string'}];
const inRepository=[query('repository','저장소 이름',{required:true}),pageToken];
const nexusSpec={swagger:'2.0',info:{title:'Nexus Repository'},basePath:'/service/rest',paths:{
  '/v1/status':{get:{operationId:'isAvailable'}},'/v1/repositories':{get:{operationId:'getRepositories'}},
  '/v1/search':{get:{operationId:'search',parameters:searchKeys}},'/v1/search/assets':{get:{operationId:'searchAssets',parameters:searchKeys}},
  '/v1/components':{get:{operationId:'getComponents',parameters:inRepository}},'/v1/components/{id}':{get:{operationId:'getComponentById',parameters:byId}},
  '/v1/assets':{get:{operationId:'getAssets',parameters:inRepository}},'/v1/assets/{id}':{get:{operationId:'getAssetById',parameters:byId}},
}};

// The Nexus address a user copies is often the UI (#browse), a repository URL or the REST root; all share the context path.
export function nexusRoot(base) {
  const root=new URL(base);
  root.search='';root.hash='';
  root.pathname=root.pathname.replace(/\/(?:service\/rest|repository)(?:\/.*)?$/u,'').replace(/\/+$/u,'')||'/';
  return root;
}

// Nexus returns every checksum, uploader and format block per asset, and only about 3,500 characters reach the model:
// keep the coordinates, the checksums used for integrity checks and the paging token (first, so truncation keeps it).
const nexusAsset=(item,nested)=>({id:item.id,path:item.path,...(nested?{}:{repository:item.repository,format:item.format,downloadUrl:item.downloadUrl}),
  contentType:item.contentType,fileSize:item.fileSize,lastModified:item.lastModified,sha1:item.checksum?.sha1,sha256:item.checksum?.sha256});
const nexusItem=item=>!object(item)?item:Array.isArray(item.assets)?{id:item.id,repository:item.repository,format:item.format,group:item.group,
  name:item.name,version:item.version,assets:item.assets.map(asset=>object(asset)?nexusAsset(asset,true):asset)}:own(item,'path')?nexusAsset(item):item;
export function nexusReply(text) {
  let value;
  try { value=JSON.parse(text); } catch { return text; }
  if(Array.isArray(value))return JSON.stringify(value.map(repo=>object(repo)?{name:repo.name,format:repo.format,type:repo.type,url:repo.url,
    remoteUrl:repo.attributes?.proxy?.remoteUrl}:repo));
  if(object(value)&&Array.isArray(value.items))
    return JSON.stringify({continuationToken:value.continuationToken??null,count:value.items.length,items:value.items.map(nexusItem)});
  return object(value)?JSON.stringify(nexusItem(value)):text;
}

export async function discoverNexus(base,get,{prompt='',plan,detect=false}={}) {
  const root=nexusRoot(base);
  const rest=new URL(root.pathname.replace(/\/$/u,'')+'/service/rest/',root);
  // Only the listed routes are read, so a large Pro spec cannot push them past the operation limit. The spec's basePath
  // and host are ignored: behind a reverse proxy they name the internal address, not the one the user can reach.
  const curated=doc=>{
    const paths=Object.fromEntries(nexusOperations.filter(([route])=>own(doc.paths,route)).map(([route])=>[route,doc.paths[route]]));
    const found=openApiOperations(rest,rest,{...doc,host:undefined,servers:undefined,basePath:rest.pathname,paths});
    return nexusOperations.flatMap(([route,name,description])=>{
      const operation=found.find(item=>item.route===route);
      return operation?[{...operation,name:name+' · '+operation.name,description}]:[];
    }).map((operation,index)=>({...operation,id:'nexus-'+index}));
  };
  const served=await get(new URL('swagger.json',rest));
  const fromServer=recognized(served?.value)?curated(served.value):[];
  const operations=fromServer.length?fromServer:curated(nexusSpec);
  if(detect){
    const repositories=await get(new URL('v1/repositories',rest));
    if(!Array.isArray(repositories?.value))
      throw fail('Nexus 저장소 목록을 조회하지 못했습니다. Nexus 기본 주소와 계정의 조회(browse) 권한을 확인하세요.');
    return {service:'Nexus Repository · 저장소 '+repositories.value.length+'개 · '+(fromServer.length?'서버 API 명세':'기본 API 목록'),
      operations:opsForDisplay(operations)};
  }
  const {operation,args}=await selectOperation('Nexus Repository',operations,prompt,plan);
  return {...apiRequest(rest,operation,args),operation:operation.name,reshape:nexusReply};
}
