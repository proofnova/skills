import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {clientSkillsRoot} from './skill-source.mjs';
const CORE_ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const DEFAULT_BANK=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../ai-data-bank');
const pending=new Map();
export function runLocalRuntime({bank=process.env.SNC_DATA_BANK||DEFAULT_BANK,command='ensure',timeout=240,python=process.env.SNC_PYTHON||(process.platform==='win32'?'python':'python3'),onProgress=()=>{}}={}){
  bank=path.resolve(bank);
  return new Promise((resolve,reject)=>{
    const child=spawn(python,['-X','utf8',path.join(bank,'scripts/local_runtime.py'),command,'--bank-root',bank,'--timeout',String(timeout)],{cwd:bank,shell:false,windowsHide:true,env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8',SNC_SKILLS_SOURCE:clientSkillsRoot(CORE_ROOT)}});
    let output='',diagnostic='',settled=false;
    const fail=message=>{if(settled)return;settled=true;clearTimeout(timer);reject(Object.assign(new Error(message),{status:503}));};
    const timer=setTimeout(()=>{child.kill();fail('OpenViking 준비 확인 시간이 초과되었습니다. ai-data-bank/runtime/logs를 확인하고 다시 실행하세요.');},(command==='install'?1800:timeout+30)*1000);
    const stdout=new TextDecoder('utf-8'),stderr=new TextDecoder('utf-8');
    child.stdout.on('data',chunk=>{output+=stdout.decode(chunk,{stream:true});if(Buffer.byteLength(output)>1024*1024){child.kill();fail('OpenViking 준비 응답이 너무 큽니다. 로그를 확인하세요.');}});
    child.stderr.on('data',chunk=>{const text=stderr.decode(chunk,{stream:true});diagnostic=(diagnostic+text).slice(-4000);onProgress(text);});
    child.once('error',()=>fail('Python 3.10 이상 실행기를 확인하세요. SNC_PYTHON으로 지정할 수 있습니다. README의 최초 설치 절차를 참고하세요.'));
    child.once('close',code=>{
      if(settled)return;
      let result;try{result=JSON.parse(output);}catch{fail('OpenViking 기동 결과를 읽지 못했습니다. '+(diagnostic.trim()||'ai-data-bank/runtime/logs를 확인하세요.'));return;}
      if(!result||typeof result!=='object'||Array.isArray(result)){fail('OpenViking 기동 응답 형식이 올바르지 않습니다.');return;}
      if(code!==0||result.status==='ERROR'){fail(result.message||'OpenViking 기동에 실패했습니다. README의 설치·문제 해결 절차를 확인하세요.');return;}
      settled=true;clearTimeout(timer);resolve(result);
    });
  });
}
// A full check starts Python (and on Windows PowerShell process queries), which takes seconds there.
// The server prepares the runtime for every Client request, so while the same OpenViking answers a quick
// HTTP health request the request goes ahead; a full check older than READY_REUSE_MS runs again in the background.
const READY_REUSE_MS=60000;
const recent=new Map(),refreshing=new Set();
function fullCheck(bank,options){
  return runLocalRuntime({...options,bank,command:'ensure'}).then(result=>{
    if(result.status!=='READY'||!['health','ready','access'].every(k=>result.doctor?.[k]==='OK'))throw Object.assign(new Error('OpenViking 실제 준비 상태를 확인하지 못했습니다.'),{status:503});
    recent.set(bank,{at:Date.now(),result});
    return result;
  },error=>{recent.delete(bank);throw error;});
}
async function stillHealthy(bank){
  const last=recent.get(bank);
  if(!last||typeof last.result.url!=='string')return null;
  try{
    const response=await fetch(new URL('/health',last.result.url),{signal:AbortSignal.timeout(2000)});
    await response.body?.cancel().catch(()=>{});
    return response.ok?last.result:null;
  }catch{return null;}
}
export function ensureOpenViking(options={}){
  const bank=path.resolve(options.bank||process.env.SNC_DATA_BANK||DEFAULT_BANK);
  if(!pending.has(bank)){
    const operation=stillHealthy(bank).then(cached=>{
      if(!cached)return fullCheck(bank,options);
      // A running OpenViking answers at once; an older full check is renewed in the background.
      if(Date.now()-recent.get(bank).at>READY_REUSE_MS&&!refreshing.has(bank)){
        refreshing.add(bank);
        fullCheck(bank,options).catch(()=>{}).finally(()=>refreshing.delete(bank));
      }
      return cached;
    }).finally(()=>pending.delete(bank));
    pending.set(bank,operation);
  }
  return pending.get(bank);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [command='ensure',...args]=process.argv.slice(2);
  try{
    if(!['ensure','status','install','start'].includes(command))throw new Error('사용법: node scripts/runtime.mjs ensure|status|install|start [--bank 경로] [--timeout 초]');
    const values={};for(let i=0;i<args.length;i+=2){if(!['--bank','--timeout'].includes(args[i])||!args[i+1])throw new Error('기동 옵션을 확인하세요. --bank 경로 / --timeout 초');values[args[i]]=args[i+1];}
    const timeout=Number(values['--timeout']||240);if(!Number.isInteger(timeout)||timeout<1||timeout>600)throw new Error('--timeout은 1~600초입니다.');
    if(command!=='status')console.error('[SNC] OpenViking '+(command==='install'?'최초 설치':'기동·준비 확인')+' 중…');
    const result=await runLocalRuntime({bank:values['--bank'],command,timeout,onProgress:message=>process.stderr.write(message)});console.log(JSON.stringify(result,null,2));
  }catch(error){console.error(error.message);process.exitCode=1;}
}
