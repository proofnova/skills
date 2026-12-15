// Accuracy and speed of the local search (search-index.mjs) on the bundled Wiki and skills.
//   node eval/search-eval.mjs [--set dev|holdout|holdout2|all|log|<file.json>] [--log file] [--no-synonyms] [--no-expansions] [--no-semantic] [--scale 10000] [--json] [--misses]
// dev: queries used while tuning (eval/queries-dev.json, written from titles and descriptions).
// holdout: queries for the final judgement only (eval/queries-holdout.json, written from body text without
// titles by a separate writer). Never tune on holdout misses; look only at its totals.
// holdout2: 130 queries written 2026-12-11 by a third writer from randomly sampled documents, in four styles
// (real, paraphrase, short, mixed). Decision rule fixed before its first run: synonyms.json stays on only if
// holdout2 MRR with synonyms >= without, and paraphrase top1 is not lower. It is run once per decision.
// Amended before that run: the new defaults (synonyms in the rerank only, mix 0.65) are kept only if holdout2
// MRR >= the previous defaults (no synonyms, mix 0.5) and paraphrase top1 is not lower.
// Expected requests (knowledge/expansions.json), rule fixed before their first run on judged sets: kept only
// if the real-question set (private, ~/.local/share/snc-search-eval/queries-real.json) MRR rises and holdout2
// MRR is not lower. Weights are chosen on dev + holdout only.
// Real set C (2026-12-14, private: ~/.local/share/snc-search-eval/queries-real-c.json, new prompts from Codex and
// Claude transcripts, labelled without the engine), rule fixed before its first run: the extra skill requests
// (~/.cache/snc-check/asks) with semantic 0.3 + boost 0.4 are adopted only if real-C MRR rises by 0.02 or more
// over the current defaults and holdout2 MRR does not fall. Real-C is judged once.
// The keyword baseline is the plain word count that bank.py search used before.
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defaultExpansions,fillVectors,openSearchIndex} from '../search-index.mjs';
import {bundledVectors,createEmbedder} from '../semantic.mjs';

const client=fileURLToPath(new URL('..',import.meta.url));
const here=fileURLToPath(new URL('.',import.meta.url));

export async function corpus({expansions=true}={}){
  const asks=expansions?defaultExpansions():{};
  const manifest=JSON.parse(await readFile(path.join(client,'knowledge','manifest.json'),'utf8'));
  return Promise.all(manifest.map(async doc=>({id:doc.kind+':'+doc.id,kind:doc.kind,title:doc.title,
    keywords:doc.id.replace(/^snc-/u,'').replaceAll('-',' '),asks:asks[doc.kind+':'+doc.id],
    content:await readFile(path.join(client,'knowledge',doc.path),'utf8')})));
}
// Searches made in the app (local-search.mjs search-log.jsonl): a search followed by opening a result is a
// real question whose answer is that document. Several opened documents all count as answers.
export async function logQueries(file){
  const text=await readFile(file,'utf8').catch(()=>'');
  const searches=new Map();
  for(const line of text.split('\n')){
    let entry;try{entry=JSON.parse(line);}catch{continue;}
    if(entry.q)searches.set(entry.search,{q:entry.q,opened:[]});
    else if(entry.open)searches.get(entry.search)?.opened.push(entry.open);
  }
  const seen=new Set(),out=[];
  for(const {q,opened} of searches.values()){
    const key=q.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ');
    if(!opened.length||seen.has(key))continue;
    seen.add(key);
    out.push({q,expect:opened[0],also:[...new Set(opened.slice(1))]});
  }
  return out;
}
export async function querySet(name,{log}={}){
  if(name==='log'){
    const {localBank}=await import('../local-search.mjs');
    return logQueries(log??path.join(localBank(),'search-log.jsonl'));
  }
  if(name.endsWith('.json'))return JSON.parse(await readFile(name,'utf8'));
  const names=name==='all'?['dev','holdout']:[name];
  const sets=await Promise.all(names.map(n=>readFile(path.join(here,'queries-'+n+'.json'),'utf8').then(JSON.parse,()=>[])));
  return sets.flat();
}
const quantile=(values,q)=>{const s=[...values].sort((a,b)=>a-b);return s.length?s[Math.min(s.length-1,Math.floor(q*s.length))]:0;};
const round=(value,digits=3)=>Math.round(value*10**digits)/10**digits;

// Ranks are 1-based; 0 means not in the top 10.
export async function score(queries,rank){
  const ranks=[],latency=[],misses=[],styles={};
  for(const query of queries){
    const ok=new Set([query.expect,...(query.also??[])]);
    const started=performance.now();
    const ids=await rank(query.q);
    latency.push(performance.now()-started);
    const position=ids.slice(0,10).findIndex(id=>ok.has(id))+1;
    ranks.push(position);
    if(query.style)(styles[query.style]??=[]).push(position);
    if(position!==1)misses.push({q:query.q,expect:query.expect,rank:position||null,got:ids.slice(0,3)});
  }
  const at=k=>ranks.filter(r=>r>0&&r<=k).length/queries.length;
  return {queries:queries.length,top1:round(at(1)),top3:round(at(3)),top5:round(at(5)),top10:round(at(10)),
    mrr:round(ranks.reduce((sum,r)=>sum+(r?1/r:0),0)/queries.length),
    p50ms:round(quantile(latency,.5)),p95ms:round(quantile(latency,.95)),misses,
    byStyle:Object.fromEntries(Object.entries(styles).map(([style,list])=>[style,{queries:list.length,
      top1:round(list.filter(r=>r===1).length/list.length),mrr:round(list.reduce((sum,r)=>sum+(r?1/r:0),0)/list.length)}]))};
}

export function keywordBaseline(documents){
  const lower=documents.map(doc=>({id:doc.id,title:doc.title.toLowerCase(),body:doc.content.toLowerCase()}));
  return query=>{
    const words=query.toLowerCase().split(/\s+/u).filter(Boolean);
    return lower.map(doc=>({id:doc.id,score:words.reduce((sum,w)=>sum+Math.min(doc.body.split(w).length-1,3)+10*(doc.title.split(w).length-1),0)}))
      .filter(r=>r.score>0).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,10).map(r=>r.id);
  };
}

// Copies of the corpus under new ids, to see how indexing and queries grow with the bank.
export function scaled(documents,size){
  const out=[];
  for(let i=0;out.length<size;i++)for(const doc of documents){
    if(out.length>=size)break;
    out.push(i?{...doc,id:doc.id+'#'+i,content:doc.content+'\n사본 '+i}:doc);
  }
  return out;
}

export async function measure({set='dev',scale=0,repeat=3,log,index:indexOptions,expansions=true,semantic=true}={}){
  const documents=await corpus({expansions});
  const queries=await querySet(set,{log});
  const directory=await mkdtemp(path.join(tmpdir(),'snc-search-eval-'));
  try{
    const before=process.memoryUsage().rss;
    const index=openSearchIndex(path.join(directory,'search.db'),indexOptions);
    let started=performance.now();
    index.replaceScope('public',documents);
    const indexMs=performance.now()-started;
    started=performance.now();
    const unchanged=index.replaceScope('public',documents);
    const reindexMs=performance.now()-started;
    // Meaning search as the app runs it: bundled vectors, the question embedded at search time.
    const embedder=semantic&&process.env.SNC_SEMANTIC!=='0'?await createEmbedder():null;
    const known=embedder?await bundledVectors():new Map();
    if(embedder)await fillVectors(index,'public',documents,embedder,known);
    const rank=async q=>index.search(q,['public'],10,{vector:embedder?(await embedder.embed([q],'query'))[0]:undefined}).map(r=>r.id);
    for(let i=1;i<repeat;i++)await score(queries,rank); // warm-up runs; the last one is reported
    const sqlite=await score(queries,rank);
    const keyword=await score(queries,keywordBaseline(documents));
    const db=(await stat(path.join(directory,'search.db'))).size+(await stat(path.join(directory,'search.db-wal')).catch(()=>({size:0}))).size;
    const result={set,semantic:Boolean(embedder),documents:documents.length,indexMs:round(indexMs,1),reindexMs:round(reindexMs,1),unchanged,
      dbBytes:db,rssDeltaMB:round((process.memoryUsage().rss-before)/1048576,1),sqlite,keyword};
    index.close();
    if(scale>documents.length){
      const big=scaled(documents,scale);
      const large=openSearchIndex(path.join(directory,'large.db'),indexOptions);
      started=performance.now();
      large.replaceScope('public',big);
      const bigIndexMs=performance.now()-started;
      // Copies reuse the bundled vectors where their passages are unchanged (no new embedding at this size).
      if(embedder)await fillVectors(large,'public',big,null,known);
      const timing=await score(queries,async q=>large.search(q,['public'],10,{vector:embedder?(await embedder.embed([q],'query'))[0]:undefined}).map(r=>r.id.split('#')[0]));
      result.scale={documents:big.length,indexMs:round(bigIndexMs,1),p50ms:timing.p50ms,p95ms:timing.p95ms,
        vectors:large.vectorCount('public'),dbBytes:(await stat(path.join(directory,'large.db'))).size+(await stat(path.join(directory,'large.db-wal')).catch(()=>({size:0}))).size};
      large.close();
    }
    await embedder?.close();
    return result;
  }finally{await rm(directory,{recursive:true,force:true});}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);
  const option=name=>{const i=args.indexOf(name);return i>=0?args[i+1]:undefined;};
  const result=await measure({set:option('--set')??'dev',scale:Number(option('--scale')??0),log:option('--log'),
    index:args.includes('--no-synonyms')?{synonyms:[]}:undefined,expansions:!args.includes('--no-expansions'),
    semantic:!args.includes('--no-semantic')});
  if(args.includes('--json'))console.log(JSON.stringify(result,null,2));
  else{
    const line=(name,m)=>`${name.padEnd(8)} top1 ${m.top1}  top3 ${m.top3}  top5 ${m.top5}  top10 ${m.top10}  MRR ${m.mrr}  p50 ${m.p50ms}ms  p95 ${m.p95ms}ms`;
    console.log(`${result.set}${result.semantic?' (의미 검색)':''}: 질문 ${result.sqlite.queries}개, 문서 ${result.documents}개, 색인 ${result.indexMs}ms (변경 없음 재색인 ${result.reindexMs}ms), DB ${Math.round(result.dbBytes/1024)}KB`);
    console.log(line('sqlite',result.sqlite));
    console.log(line('keyword',result.keyword));
    for(const [style,m] of Object.entries(result.sqlite.byStyle))console.log(`  ${style.padEnd(10)} ${m.queries}개  top1 ${m.top1}  MRR ${m.mrr}  (keyword top1 ${result.keyword.byStyle[style].top1})`);
    if(result.scale)console.log(`확장: 문서 ${result.scale.documents}개 색인 ${result.scale.indexMs}ms, 검색 p50 ${result.scale.p50ms}ms p95 ${result.scale.p95ms}ms, DB ${Math.round(result.scale.dbBytes/1048576)}MB`);
    if(args.includes('--misses')&&!result.set.startsWith('holdout'))for(const m of result.sqlite.misses)console.log(`  ${m.rank??'-'}위  ${m.q}  → ${m.expect}  (상위: ${m.got.join(', ')})`);
  }
}
