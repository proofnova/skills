const commandPrefix = /^\s*\/(?:모니터링|monitoring)(?=\s|$)/iu;
export const isMonitoringCommand = text => commandPrefix.test(text);

const usage = [
  '/모니터링 소스',
  '/모니터링 로그 <소스 ID> <15|60|360|1440분> [검색어]',
  '/모니터링 메트릭 <소스 ID> <15|60|360|1440분> <메트릭 이름>',
].join('\n');
const actions = {로그:'logs',메트릭:'metrics',logs:'logs',metrics:'metrics'};
const providers = {loki:'Loki',prometheus:'Prometheus',elasticsearch:'Elasticsearch',opensearch:'OpenSearch'};

export async function runMonitoringCommand(text,{get,post}) {
  const args=text.replace(commandPrefix,'').trim();
  if(!args||/^(?:도움말|help)$/iu.test(args))return usage;
  if(/^(?:소스|sources)$/iu.test(args)){
    const {sources}=await get('/api/monitoring/sources');
    return sources.length?sources.map(({id,name,type,driver,kind})=>
      `${id} · ${name} · ${type==='grafana'?'Grafana / ':''}${providers[driver]} · ${kind==='logs'?'로그':'메트릭'}`).join('\n'):
      '이 계정에 연결된 모니터링 소스가 없습니다. 서버에서 데이터 소스를 등록하세요.';
  }
  const match=/^(로그|메트릭|logs|metrics)\s+([a-z0-9][a-z0-9-]{0,63})\s+(15|60|360|1440)(?:분|m)?(?:[ \t]+([^\r\n]*))?$/iu.exec(args);
  if(!match)throw new Error('조회 형식을 확인하세요. /모니터링 도움말에서 입력 형식을 볼 수 있습니다.');
  const [,action,sourceId,range,term='']=match;
  const kind=actions[action.toLowerCase()], query=term.trim();
  if(query.length>200||(!query&&kind==='metrics'))throw new Error('검색어는 최대 200자이며 메트릭 조회에는 메트릭 이름이 필요합니다.');
  const {sources}=await get('/api/monitoring/sources');
  if(!sources.some(source=>source.id===sourceId&&source.kind===kind))
    throw new Error('조회 유형과 소스 ID를 확인하세요. /모니터링 소스에서 연결 목록을 볼 수 있습니다.');
  const result=await post('/api/monitoring/search',{sourceId,query,rangeMinutes:Number(range)});
  const time=value=>value?new Date(value).toLocaleString('ko-KR',{hour12:false}):'—';
  const lines=[`${result.source.name} · ${time(result.start)} ~ ${time(result.end)}`];
  if(result.partial)lines.push('일부 응답');
  if(result.truncated)lines.push('표시 한도 초과');
  if(result.rows?.length){
    lines.push(`${result.rows.length}개 로그`, ...result.rows.map(row=>
      [time(row.time),row.labels,row.message].filter(Boolean).join(' · ')));
  }else if(result.series?.length){
    lines.push(`${result.series.length}개 시계열`);
    for(const [index,series] of result.series.entries()){
      lines.push('',`${series.label||'시계열 '+(index+1)} · ${series.points.length}개 표본`,
        ...series.points.map(point=>`${time(point.time)} · ${point.value}`));
    }
  }else lines.push('조건에 맞는 관측 데이터가 없습니다.');
  return lines.join('\n');
}
