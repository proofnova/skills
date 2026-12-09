import {spawn} from 'node:child_process';
import {readFile,mkdir,writeFile,unlink,realpath} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import path from 'node:path';
import {readJson,problem,textField} from './model.mjs';

export function pythonTool(bank,script,args,timeout=120000){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.env.SNC_PYTHON||(process.platform==='win32'?'python':'python3'),['-X','utf8',path.join(bank,'scripts',script),...args],{cwd:bank,shell:false,windowsHide:true,env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'}});
    let size=0;const chunks=[];let stderr='';
    const timer=setTimeout(()=>{child.kill();reject(problem('분석 시간이 초과되었습니다. 범위를 좁혀 다시 실행하세요.',504));},timeout);
    child.stdout.on('data',b=>{size+=b.length;if(size>16*1024*1024)child.kill();else chunks.push(b);});
    child.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-2000);});
    child.once('error',()=>{clearTimeout(timer);reject(problem('Python 3.10 이상 실행기를 SNC_PYTHON으로 지정하세요.',503));});
    child.once('close',code=>{clearTimeout(timer);try{const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(code)reject(problem(result.message||'분석 도구 실행에 실패했습니다.',422));else resolve(result);}catch{reject(problem('분석 도구 응답을 확인할 수 없습니다.',503));}});
  });
}
export async function mapSnapshot(bank,{wikiOnly=false}={}){
  const index=await readJson(path.join(bank,'wiki/index.json'),{documents:[]}),wiki=await readJson(path.join(bank,'wiki/graph.json'),{nodes:[],edges:[]});
  const valid=wiki.ownerSkill==='snc-knowledge-wiki'&&index.documents.length>0;
  const sources={wiki:{source:'wiki',status:valid?'READY':'UNAVAILABLE',revision:0,graph:valid?wiki:{nodes:[],edges:[]},documents:index.documents,pages:index.documents.length,ownerSkill:'snc-knowledge-wiki'}};
  if(wikiOnly)return {schemaVersion:1,revision:0,sources,analyses:[]};
  const state=await readJson(path.join(bank,'knowledge-maps/state.json'),{revision:0,sources:{},analyses:[]}).catch(()=>null);
  for(const source of ['graphify','graft']){
    const meta=state?.sources?.[source];
    const revision=Number.isSafeInteger(meta?.revision)?meta.revision:0;
    const unavailable = {source,revision,graph:{nodes:[],edges:[]}};
    try {
      if(!state?.sources)throw new Error('지도 목록 손상');
      if(!meta){sources[source]={...unavailable,status:'NOT_CONFIGURED'};continue;}
      if(typeof meta.path!=='string'||!new RegExp('^knowledge-maps/'+source+'/r[0-9]+-[a-f0-9]+\\.json$').test(meta.path))throw new Error('지도 경로 오류');
      const bytes=await readFile(path.join(bank,meta.path));
      if(createHash('sha256').update(bytes).digest('hex')!==meta.sha256)throw new Error('지도 무결성 오류');
      let derived=null;try{derived=await readJson(path.join(bank,'runtime/cache/derived',source+'.json'),null);}catch{}
      const fresh=derived&&derived.sha256===meta.sha256&&Date.now()/1000-derived.lastAccessAt<7*86400&&createHash('sha256').update(JSON.stringify(derived.graph,null,2)+'\n').digest('hex')===meta.sha256;
      const graph=fresh?derived.graph:JSON.parse(bytes);
      if(!Array.isArray(graph?.nodes)||!Array.isArray(graph?.edges))throw new Error('지도 구조 오류');
      sources[source]={...meta,status:'READY',graph,derivedCache:fresh?'HIT':'MISS'};
    }catch{
      sources[source]={...unavailable,status:'UNAVAILABLE',message:'저장한 지도를 확인할 수 없습니다. 원본을 확인하거나 다시 분석하세요.'};
    }
  }
  return {schemaVersion:1,revision:state?.revision??0,sources,analyses:Array.isArray(state?.analyses)?state.analyses.slice(-20):[]};
}
export async function analyzeProject(bank,input,desktopPolicy){
  desktopPolicy?.requireAnalysis();
  const project=textField(input.project,'프로젝트 이름',160),root=textField(input.root,'분석 대상 폴더',2000);
  if(desktopPolicy)desktopPolicy.requireRead(await realpath(root).catch(()=>{throw problem('분석 대상 폴더를 확인하세요.');}));
  const args=['--bank-root',bank,'--root',root,'--project',project];
  if(desktopPolicy)args.push('--admin-license',desktopPolicy.licensePath());
  if(input.expectedRevisions){for(const s of ['graft','graphify'])if(!Number.isSafeInteger(input.expectedRevisions[s])||input.expectedRevisions[s]<0)throw problem('지도 revision을 확인하세요.');args.push('--expected',JSON.stringify(input.expectedRevisions));}
  return pythonTool(bank,'analyze.py',args);
}
export async function importMap(bank,source,input,desktopPolicy){
  desktopPolicy?.requireAnalysis();
  if(!['graft','graphify'].includes(source))throw problem('지도 종류를 확인하세요.');
  if(!Number.isSafeInteger(input.revision)||input.revision<0)throw problem('지도 revision을 확인하세요.');
  const directory=path.join(bank,'runtime/imports');await mkdir(directory,{recursive:true});
  const file=path.join(directory,randomUUID()+'.json');
  await writeFile(file,JSON.stringify(input.graph),{flag:'wx'});
  const args=['--bank-root',bank];
  if(desktopPolicy)args.push('--admin-license',desktopPolicy.licensePath());
  try{return await pythonTool(bank,'knowledge_maps.py',[...args,'import','--source',source,'--file',file,'--project',textField(input.project,'프로젝트 이름',160),'--revision',String(input.revision)]);}finally{await unlink(file);}
}
export async function analysisReference(bank,id){
  if(id===undefined||id==='')return {guidanceRequired:true,status:'NOT_ANALYZED'};
  if(typeof id!=='string')throw problem('분석 이력을 확인하세요.');
  const state=await readJson(path.join(bank,'knowledge-maps/state.json'),{analyses:[]});
  const record=state.analyses.find(a=>a.id===id);
  if(!record)throw problem('저장된 분석 이력이 없습니다. 분석을 다시 조회하세요.');
  return {guidanceRequired:true,id:record.id,at:record.at,project:record.project,status:record.status,summary:record.summary,engine:record.engine,path:record.path,mapVersions:record.mapVersions};
}
