import path from 'node:path';
import {problem,readJson} from './model.mjs';

const kinds = {loki:'logs',prometheus:'metrics',elasticsearch:'logs',opensearch:'logs'};
const ranges = new Set([15,60,360,1440]);
const logLimit = 100;
const seriesLimit = 12;
const field = /^[\w@.-]{1,80}$/u;
const sourceId = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const metricName = /^[a-zA-Z_:][a-zA-Z0-9_:]{0,119}$/u;

function sourceDetails(value) {
  const driver = value.type === 'grafana' ? value.driver : value.type;
  if(!Object.hasOwn(kinds,driver))throw new Error();
  const endpoint = new URL(value.url);
  const local = ['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname);
  if(endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
     !(endpoint.protocol === 'https:' || (endpoint.protocol === 'http:' && local)))throw new Error();
  if(value.type === 'grafana' && !/^[a-zA-Z0-9_-]{1,64}$/u.test(value.datasourceUid??''))throw new Error();
  if(value.authEnv !== undefined && !/^[A-Z_][A-Z0-9_]{0,79}$/u.test(value.authEnv))throw new Error();
  if(value.authScheme !== undefined && !['Bearer','ApiKey','Basic'].includes(value.authScheme))throw new Error();
  if(driver === 'loki' || driver === 'prometheus') {
    const labels=Object.entries(value.labels??{});
    if(labels.length>12 || (driver==='loki'&&!labels.length) || labels.some(([name,v])=>
      !/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/u.test(name)||typeof v!=='string'||!v.trim()||v.length>128))throw new Error();
    if(value.lokiTenant!==undefined && !/^[A-Za-z0-9_.-]{1,80}$/u.test(value.lokiTenant))throw new Error();
    return {...value,driver,base:endpoint.href.replace(/\/+$/u,''),labels};
  }
  if(!/^[a-z0-9][a-z0-9_.-]{0,120}$/u.test(value.index??'') ||
     !field.test(value.timeField??'@timestamp') || !field.test(value.messageField??'message'))throw new Error();
  return {...value,driver,base:endpoint.href.replace(/\/+$/u,''),timeField:value.timeField??'@timestamp',messageField:value.messageField??'message'};
}

function buildRequest(source, query, start, end) {
  const base = source.type === 'grafana' ? source.base + '/api/datasources/proxy/uid/' + source.datasourceUid : source.base;
  if(source.driver === 'loki' || source.driver === 'prometheus') {
    const selector = '{'+source.labels.map(([key,value])=>key+'='+JSON.stringify(value)).join(',')+'}';
    if(source.driver==='loki') {
      const expression=query?selector+' |= '+JSON.stringify(query):selector;
      const params=new URLSearchParams({query:expression,start:String(start)+'000000',end:String(end)+'000000',limit:String(logLimit+1),direction:'backward'});
      return {url:base+'/loki/api/v1/query_range?'+params};
    }
    if(!metricName.test(query))throw problem('메트릭 이름을 입력하세요. 예 http_requests_total');
    const params=new URLSearchParams({query:query+(source.labels.length?selector:''),start:String(start/1000),end:String(end/1000),step:String(Math.ceil((end-start)/120000))});
    return {url:base+'/api/v1/query_range?'+params};
  }
  const filters=[{range:{[source.timeField]:{gte:new Date(start).toISOString(),lte:new Date(end).toISOString()}}}];
  if(query)filters.push({match_phrase:{[source.messageField]:query}});
  return {url:base+'/'+source.index+'/_search',body:{size:logLimit+1,track_total_hits:false,timeout:'5s',
    sort:[{[source.timeField]:'desc'}],_source:[source.timeField,source.messageField],query:{bool:{filter:filters}}}};
}

async function readResponse(response) {
  const chunks=[];
  let bytes=0;
  for await(const chunk of response.body){
    bytes+=chunk.length;
    if(bytes>3*1024*1024)throw problem('조회 결과가 너무 큽니다. 시간 범위나 검색어를 좁혀 주세요.',502);
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const labelText = values => Object.entries(values??{}).slice(0,8).map(([k,v])=>k+'='+String(v).slice(0,160)).join(' · ');
const timestamp = ms => {
  if(typeof ms!=='number'&&typeof ms!=='string')return null;
  const date=new Date(ms);
  return Number.isNaN(date.valueOf())?null:date.toISOString();
};
const fieldValue=(source,key)=>Object.hasOwn(source,key)?source[key]:key.split('.').reduce((value,part)=>value?.[part],source);
function normalize(source, value) {
  if(source.driver==='loki'||source.driver==='prometheus') {
    const expected=source.driver==='loki'?'streams':'matrix';
    if(value.status!=='success'||value.data?.resultType!==expected||!Array.isArray(value.data.result))throw new Error();
    if(source.driver==='prometheus') {
      const series=value.data.result.slice(0,seriesLimit).map(item=>({label:labelText(item.metric),
        points:item.values.slice(0,121).map(([time,amount])=>({time:timestamp(Number(time)*1000),value:String(amount).slice(0,64)}))}));
      return {series,truncated:value.data.result.length>seriesLimit,partial:Boolean(value.warnings?.length)};
    }
    const rows=value.data.result.flatMap(item=>{const labels=labelText(item.stream);return item.values.map(([ns,line])=>
      ({ms:Number(ns)/1000000,message:String(line).slice(0,5000),labels}));}).sort((a,b)=>b.ms-a.ms);
    return {rows:rows.slice(0,logLimit).map(({ms,...row})=>({...row,time:timestamp(ms)})),truncated:rows.length>logLimit,partial:Boolean(value.warnings?.length)};
  }
  if(!Array.isArray(value.hits?.hits))throw new Error();
  const rows=value.hits.hits.slice(0,logLimit).map(hit=>({
    time:timestamp(fieldValue(hit._source??{},source.timeField)),
    message:String(fieldValue(hit._source??{},source.messageField)??'').slice(0,5000),labels:String(hit._index??'').slice(0,160),
  }));
  return {rows,truncated:value.hits.hits.length>logLimit,partial:Boolean(value.timed_out||value._shards?.failed)};
}

export function createMonitoringSearch({bank,account,fetcher=fetch,now=Date.now}) {
  async function sources() {
    try {
      const config=await readJson(path.join(bank,'.local/monitoring-sources.json'),{sources:[]});
      if(!Array.isArray(config.sources)||config.sources.length>64)throw new Error();
      const selected=config.sources.filter(value=>!account||(Array.isArray(value.accounts)&&value.accounts.includes(account)));
      const ids=new Set();
      return selected.map(value=>{
        if(!sourceId.test(value.id??'')||ids.has(value.id)||typeof value.name!=='string'||!value.name.trim()||value.name.length>100)throw new Error();
        ids.add(value.id);
        return sourceDetails(value);
      });
    } catch { throw problem('서버의 모니터링 데이터 소스 설정을 확인하세요.',503); }
  }
  const summary = source => ({id:source.id,name:source.name,type:source.type,driver:source.driver,kind:kinds[source.driver]});
  return {
    async list() { return {sources:(await sources()).map(summary)}; },
    async search(input) {
      if(typeof input.sourceId!=='string'||typeof input.query!=='string'||input.query.length>200||
         !ranges.has(input.rangeMinutes))throw problem('데이터 소스와 조회 범위를 확인하세요.');
      const source=(await sources()).find(item=>item.id===input.sourceId);
      if(!source)throw problem('사용 가능한 모니터링 데이터 소스를 선택하세요.',404);
      const end=now(),start=end-input.rangeMinutes*60_000;
      const {url,body}=buildRequest(source,input.query.trim(),start,end);
      const headers={Accept:'application/json'};
      if(source.authEnv){
        const token=process.env[source.authEnv];
        if(!token||token.length>4096||/[\r\n]/u.test(token))throw problem('모니터링 인증 환경 변수를 확인하세요.',503);
        headers.Authorization=(source.authScheme??'Bearer')+' '+token;
      }
      if(source.driver==='loki'&&source.type==='loki'&&source.lokiTenant)headers['X-Scope-OrgID']=source.lokiTenant;
      if(body)headers['Content-Type']='application/json';
      try {
        const response=await fetcher(url,{method:body?'POST':'GET',headers,body:body&&JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(12000)});
        if(!response.ok){await response.body?.cancel();throw problem('모니터링 서버가 조회를 거절했습니다 (HTTP '+response.status+').',502);}
        return {source:summary(source),start:new Date(start).toISOString(),end:new Date(end).toISOString(),...normalize(source,await readResponse(response))};
      } catch(error) {
        if(error.status)throw error;
        throw problem('모니터링 서버 연결 또는 조회 응답을 확인하세요.',502);
      }
    },
  };
}
