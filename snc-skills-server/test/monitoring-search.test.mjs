import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createMonitoringSearch} from '../scripts/monitoring-search.mjs';

test('monitoring searches only the assigned source with bounded service, time and index filters',async t=>{
  const bank=await mkdtemp(path.join(os.tmpdir(),'snc-monitoring-'));
  t.after(()=>rm(bank,{recursive:true,force:true}));
  await mkdir(path.join(bank,'.local'));
  const base={url:'https://monitor.example.invalid',accounts:['member']};
  const sources=[
    {...base,id:'loki',name:'App logs',type:'loki',labels:{service:'snc'}},
    {...base,id:'grafana',name:'Grafana',type:'grafana',driver:'prometheus',datasourceUid:'prom-main',labels:{job:'snc'}},
    {...base,id:'elastic',name:'Elastic',type:'elasticsearch',index:'snc-logs'},
    {...base,id:'opensearch',name:'OpenSearch',type:'opensearch',index:'snc-events',timeField:'time',messageField:'event.message'},
    {id:'private',name:'Private',type:'prometheus',url:base.url},
  ];
  await writeFile(path.join(bank,'.local/monitoring-sources.json'),JSON.stringify({sources}));
  const calls=[];
  const now=Date.parse('2026-11-26T02:00:00Z');
  const monitor=createMonitoringSearch({bank,account:'member',now:()=>now,fetcher:async(url,options)=>{
    const link=new URL(url);
    calls.push({url:link,options});
    if(link.pathname.includes('/loki/'))return Response.json({status:'success',data:{resultType:'streams',result:[
      {stream:{service:'snc'},values:[['1795658300000000000','warning <sample>']]},
    ]}});
    if(link.pathname.includes('/datasources/proxy/'))return Response.json({status:'success',data:{resultType:'matrix',result:[
      {metric:{job:'snc'},values:[[now/1000,'12']]},
    ]}});
    return Response.json({timed_out:true,hits:{hits:[{_index:'snc-logs',_source:{'@timestamp':'2026-11-26T02:00:00Z',message:'database timeout',time:'2026-11-26T02:00:00Z',event:{message:'queue delayed'}}}]}});
  }});
  const listing=await monitor.list();
  assert.deepEqual(listing.sources.map(s=>s.id),['loki','grafana','elastic','opensearch']);
  assert(!JSON.stringify(listing).includes(base.url));
  await assert.rejects(monitor.search({sourceId:'private',query:'up',rangeMinutes:15}),{status:404});
  await assert.rejects(monitor.search({sourceId:'loki',query:'timeout',rangeMinutes:10000}),{status:400});
  await assert.rejects(monitor.search({sourceId:'grafana',query:'rate(up[5m])',rangeMinutes:15}),{status:400});
  assert.equal(calls.length,0);
  const log=await monitor.search({sourceId:'loki',query:'warn "a"',rangeMinutes:60});
  assert.equal(log.rows[0].message,'warning <sample>');
  assert.equal(calls[0].url.searchParams.get('query'),'{service="snc"} |= "warn \\"a\\""');
  assert.equal(calls[0].url.searchParams.get('end'),String(now)+'000000');
  assert.equal(calls[0].options.redirect,'error');
  const metrics=await monitor.search({sourceId:'grafana',query:'http_requests_total',rangeMinutes:15});
  assert.equal(metrics.series[0].points[0].value,'12');
  assert.equal(calls[1].url.pathname,'/api/datasources/proxy/uid/prom-main/api/v1/query_range');
  assert.equal(calls[1].url.searchParams.get('query'),'http_requests_total{job="snc"}');
  for(const [id,message,field] of [['elastic','database timeout','message'],['opensearch','queue delayed','event.message']]){
    const logs=await monitor.search({sourceId:id,query:'timeout',rangeMinutes:15});
    assert.equal(logs.rows[0].message,message);
    assert.equal(logs.partial,true);
    const call=calls.at(-1),payload=JSON.parse(call.options.body);
    assert.equal(call.options.method,'POST');
    assert.deepEqual(payload.query.bool.filter[1],{match_phrase:{[field]:'timeout'}});
    assert.equal(payload.size,101);
  }
});
