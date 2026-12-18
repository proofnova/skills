import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,realpath,rename,unlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {dataBank,root} from './access.mjs';

const output=fileURLToPath(new URL('../snc-skills-client/knowledge/',import.meta.url));
const manifestFile=path.join(output,'manifest.json');
const json=async file=>JSON.parse(await readFile(file,'utf8'));
const safeId=/^[a-z0-9][a-z0-9-]{0,100}$/u;
const wikiPath=/^(?:[a-z0-9-]+\/)*[a-z0-9-]+\.md$/u;
const newDocs=[];
const oldText=await readFile(manifestFile,'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error;});
const oldDocs=oldText?JSON.parse(oldText):[];
const oldHashes=new Map(oldDocs.map(doc=>[doc.path,doc.sha256]));

async function replace(file,value){
  const temporary=file+'.'+randomUUID()+'.tmp';
  try{
    await writeFile(temporary,value,{flag:'wx'});
    for(let attempt=0;;attempt++){
      try{await rename(temporary,file);break;}
      catch(error){
        if(!['EPERM','EACCES','EBUSY'].includes(error.code) || attempt===9)throw error;
        await delay(150);
      }
    }
  }finally{await unlink(temporary).catch(()=>{});}
}

async function add(kind,doc,base,relative,clientPath){
  if(!safeId.test(doc.id))throw new Error('배포 항목 ID가 잘못되었습니다.');
  const file=await realpath(path.join(base,relative));
  const canonical=await realpath(base);
  if(!file.startsWith(canonical+path.sep))throw new Error('배포 지식의 경로가 잘못되었습니다.');
  const contents=await readFile(file);
  if(createHash('sha256').update(contents).digest('hex')!==doc.sha256)throw new Error('배포 원문 해시 불일치 '+doc.id);
  newDocs.push({kind,id:doc.id,title:doc.title||doc.name,path:clientPath,sha256:doc.sha256,contents});
}

for(const skill of (await json(path.join(root,'config/catalog.json'))).skills){
  await add('skill',skill,path.join(output,'skills'),skill.id+'/SKILL.md','skills/'+skill.id+'/SKILL.md');
}
const wiki=await json(path.join(dataBank,'wiki/index.json'));
if(wiki.ownerSkill!=='snc-knowledge-wiki')throw new Error('Wiki의 관리 스킬을 확인하세요.');
for(const doc of wiki.documents){
  if(doc.visibility!=='public')continue;
  const prefix='knowledge/';
  if(!doc.path.startsWith(prefix) || !wikiPath.test(doc.path.slice(prefix.length)))
    throw new Error('공개 Wiki 경로가 잘못되었습니다.');
  const name=doc.path.slice(prefix.length);
  await add('knowledge',doc,path.join(dataBank,'knowledge'),name,'wiki/'+name);
}
for(const doc of newDocs){
  if(doc.kind==='skill')continue;
  const file=path.join(output,doc.path);
  await mkdir(path.dirname(file),{recursive:true});
  if(oldHashes.get(doc.path)===doc.sha256){
    const oldBytes=await readFile(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(oldBytes?.equals(doc.contents))continue;
  }
  await replace(file,doc.contents);
}
const manifest=JSON.stringify(newDocs.map(({contents,...doc})=>doc),null,2)+'\n';
if(manifest!==oldText)await replace(manifestFile,manifest);
const paths=new Set(newDocs.map(doc=>doc.path));
for(const old of oldDocs){
  if(paths.has(old.path) || !/^wiki\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.md$/u.test(old.path))continue;
  await unlink(path.join(output,old.path)).catch(error=>{if(error.code!=='ENOENT')throw error;});
}
console.log('클라이언트 지식 갱신',newDocs.length);
