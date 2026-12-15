// Meaning vectors for the local search: multilingual-e5-small (int8 ONNX, 384 numbers per text) run on this
// PC with onnxruntime-node. No server, no Python. A question and a document that share no words but mean the
// same thing end up close together, which is what word matching (search-index.mjs) cannot do.
// The model folder holds model.onnx, tokenizer.json and tokenizer_config.json (npm run model:install).
// Without it everything still works: the search falls back to words only.
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {access,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const modelName='multilingual-e5-small';
export const dimensions=384;
const maxTokens=512;

// An offline install has no node_modules for these and no internet: bootstrap.sh / bootstrap.ps1 unpack the
// search bundle from snc-skills-server/offline (the model and the ONNX runtime for this OS) into
// <workspace>/.snc-tools/search, and the search is loaded from there (SNC_SEARCH_RUNTIME names another folder).
export const searchRuntime=()=>path.resolve(process.env.SNC_SEARCH_RUNTIME ||
  fileURLToPath(new URL('../.snc-tools/search/',import.meta.url)));
export const modelDirectory=()=>{
  if(process.env.SNC_EMBED_MODEL)return path.resolve(process.env.SNC_EMBED_MODEL);
  const own=fileURLToPath(new URL('./models/'+modelName+'/',import.meta.url));
  const offline=path.join(searchRuntime(),'models',modelName);
  return existsSync(path.join(own,'model.onnx'))||!existsSync(path.join(offline,'model.onnx'))?own:offline;
};
// The packages from the app's node_modules, else from the offline search bundle.
async function searchPackages(){
  try{return {ort:await import('onnxruntime-node'),Tokenizer:(await import('@huggingface/tokenizers')).Tokenizer};}
  catch{
    const load=createRequire(path.join(searchRuntime(),'index.js'));
    return {ort:load('onnxruntime-node'),Tokenizer:load('@huggingface/tokenizers').Tokenizer};
  }
}

// Returns null when the model or the runtime is missing, so callers can keep searching by words.
// Load on this PC is kept low on purpose (a laptop froze when the model ran on every core):
// - one thread by default (SNC_EMBED_THREADS up to 2), no spinning threads;
// - batches of document text rest as long as they ran, so background indexing uses at most half a core;
// - nothing is loaded until the first text needs a vector (the bundled ones ship ready-made), and the model
//   and its tokenizer are released after `idleMs` (90 s) without use, so an idle app holds no model memory.
// `spec` describes another model for comparisons: {name, dimensions, pooling:'mean'|'cls', prefix:true|false}.
export async function createEmbedder({directory=modelDirectory(),threads=Math.min(2,Math.max(1,Number(process.env.SNC_EMBED_THREADS)||1)),
  idleMs=90*1000,rest=1,spec={name:modelName,dimensions,pooling:'mean',prefix:true}}={}){
  const dims=spec.dimensions;
  const files=['model.onnx','tokenizer.json','tokenizer_config.json'].map(name=>path.join(directory,name));
  try{await Promise.all(files.map(file=>access(file)));}catch{return null;}
  let ort,Tokenizer;
  try{({ort,Tokenizer}=await searchPackages());}catch{return null;}
  let session,tokenizer,wantsTypes,timer;
  const open=async()=>{
    tokenizer??=new Tokenizer(JSON.parse(await readFile(files[1],'utf8')),JSON.parse(await readFile(files[2],'utf8')));
    session??=await ort.InferenceSession.create(files[0],{intraOpNumThreads:threads,interOpNumThreads:1,
      executionMode:'sequential',graphOptimizationLevel:'all',enableCpuMemArena:false,
      extra:{session:{intra_op:{allow_spinning:'0'}}}});
    wantsTypes=session.inputNames.includes('token_type_ids');
    return session;
  };
  const release=async()=>{const old=session;session=undefined;tokenizer=undefined;await old?.release?.();};
  const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>{queue=queue.then(release);},idleMs);timer.unref?.();};
  let queue=Promise.resolve();
  async function run(texts){
    const model=await open();
    const encoded=texts.map(text=>{
      const ids=tokenizer.encode(text).ids;
      // Keep the end-of-text token when cutting a long passage.
      return ids.length>maxTokens?[...ids.slice(0,maxTokens-1),ids.at(-1)]:ids;
    });
    const width=Math.max(...encoded.map(ids=>ids.length));
    const size=texts.length*width;
    const ids=new BigInt64Array(size),mask=new BigInt64Array(size);
    encoded.forEach((list,row)=>list.forEach((id,col)=>{ids[row*width+col]=BigInt(id);mask[row*width+col]=1n;}));
    const feeds={input_ids:new ort.Tensor('int64',ids,[texts.length,width]),attention_mask:new ort.Tensor('int64',mask,[texts.length,width])};
    if(wantsTypes)feeds.token_type_ids=new ort.Tensor('int64',new BigInt64Array(size),[texts.length,width]);
    const output=await model.run(feeds);
    const hidden=(output.last_hidden_state??output[model.outputNames[0]]).data;
    return encoded.map((list,row)=>{
      // Average of the token vectors (padding left out), or the first token's for CLS models; length 1.
      const vector=new Float32Array(dims);
      const count=spec.pooling==='cls'?1:list.length;
      for(let col=0;col<count;col++){
        const offset=(row*width+col)*dims;
        for(let d=0;d<dims;d++)vector[d]+=hidden[offset+d];
      }
      let norm=0;
      for(let d=0;d<dims;d++)norm+=vector[d]*vector[d];
      norm=Math.sqrt(norm)||1;
      for(let d=0;d<dims;d++)vector[d]/=norm;
      return vector;
    });
  }
  return {
    model:spec.name,dimensions:dims,
    // kind 'query' for a question, 'passage' for document text (the e5 model expects these prefixes).
    // Calls are queued so two searches never run the model at the same time.
    embed(texts,kind='passage',batch=8){
      const job=queue.then(async()=>{
        const out=[];
        for(let i=0;i<texts.length;i+=batch){
          const started=performance.now();
          out.push(...await run(texts.slice(i,i+batch).map(text=>(spec.prefix?kind+': ':'')+String(text).replace(/\s+/gu,' ').trim())));
          // Between batches of a long job, rest as long as the batch ran (a question is one short batch: no rest).
          if(i+batch<texts.length)await new Promise(resolve=>setTimeout(resolve,rest*(performance.now()-started)));
        }
        touch();
        return out;
      });
      queue=job.catch(()=>{});
      return job;
    },
    loaded:()=>Boolean(session),
    close(){clearTimeout(timer);return release();},
  };
}

// One byte per number plus a scale: a 384-number vector takes 388 bytes instead of 1,536.
export function pack(vectors){
  const dimensions=vectors[0]?.length??0;
  const out=Buffer.alloc(vectors.length*(4+dimensions));
  vectors.forEach((vector,i)=>{
    let max=0;
    for(const value of vector)max=Math.max(max,Math.abs(value));
    const scale=max/127||1;
    const offset=i*(4+dimensions);
    out.writeFloatLE(scale,offset);
    for(let d=0;d<dimensions;d++)out.writeInt8(Math.round(vector[d]/scale),offset+4+d);
  });
  return out;
}
export function unpack(buffer,size=dimensions){
  const dimensions=size;
  const bytes=Buffer.isBuffer(buffer)?buffer:Buffer.from(buffer);
  const count=bytes.length/(4+dimensions);
  const out=new Float32Array(count*dimensions);
  for(let i=0;i<count;i++){
    const offset=i*(4+dimensions);
    const scale=bytes.readFloatLE(offset);
    for(let d=0;d<dimensions;d++)out[i*dimensions+d]=bytes.readInt8(offset+4+d)*scale;
  }
  return out;
}

// Vectors for the bundled Wiki and skills are computed once (npm run knowledge:vectors) and shipped in
// knowledge/vectors.json + vectors.bin, keyed by the passage text, so a PC never embeds them at start.
export const passageKey=text=>createHash('sha256').update(modelName+'\0'+String(text).replace(/\s+/gu,' ').trim()).digest('hex').slice(0,20);
let bundled;
export async function bundledVectors(){
  return bundled??=(async()=>{
    try{
      const meta=JSON.parse(await readFile(new URL('./knowledge/vectors.json',import.meta.url),'utf8'));
      if(meta.model!==modelName||meta.dimensions!==dimensions)return new Map();
      const all=unpack(await readFile(new URL('./knowledge/vectors.bin',import.meta.url)));
      return new Map(meta.keys.map((key,i)=>[key,all.subarray(i*dimensions,(i+1)*dimensions)]));
    }catch{return new Map();}
  })();
}
