// Puts the meaning-search model (multilingual-e5-small, int8 ONNX, ~135MB) into models/multilingual-e5-small.
//   npm run model:install
// Source: SNC_MIRROR_MODEL (an internal mirror URL laid out like Hugging Face, or a local folder holding the
// four files, e.g. snc-skills-server/offline/model) or Hugging Face. Each file is checked by SHA-256.
import {createHash} from 'node:crypto';
import {setDefaultResultOrder} from 'node:dns';
import {copyFile,mkdir,readFile,rename,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {modelDirectory} from '../semantic.mjs';

// Some networks have no IPv6 route; Hugging Face answers on both.
setDefaultResultOrder('ipv4first');
const files={
  'model.onnx':{from:'onnx/model_quantized.onnx',sha256:'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193'},
  'tokenizer.json':{from:'tokenizer.json'},
  'tokenizer_config.json':{from:'tokenizer_config.json'},
  'config.json':{from:'config.json'},
};
const source=process.env.SNC_MIRROR_MODEL||'https://huggingface.co/Xenova/multilingual-e5-small/resolve/main';
const local=!/^[a-z]+:\/\//iu.test(source);
const target=modelDirectory();
await mkdir(target,{recursive:true});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
for(const [name,{from,sha256}] of Object.entries(files)){
  const file=path.join(target,name);
  if(await stat(file).then(()=>true,()=>false)&&(!sha256||digest(await readFile(file))===sha256)){console.log('있음',name);continue;}
  const temporary=file+'.part';
  if(local){
    const candidates=[path.join(source,name),path.join(source,from)];
    const found=await Promise.any(candidates.map(c=>stat(c).then(()=>c)));
    await copyFile(found,temporary);
  }else{
    const response=await fetch(source.replace(/\/+$/u,'')+'/'+from,{redirect:'follow',signal:AbortSignal.timeout(600000)});
    if(!response.ok)throw new Error(name+' 받기 실패: HTTP '+response.status);
    await writeFile(temporary,Buffer.from(await response.arrayBuffer()));
  }
  if(sha256&&digest(await readFile(temporary))!==sha256)throw new Error(name+'의 SHA-256이 다릅니다.');
  await rename(temporary,file);
  console.log('설치',name);
}
console.log('의미 검색 모델 준비 완료:',target);
