// Computes the meaning vectors of the bundled Wiki and skills (knowledge/manifest.json + expansions.json)
// into knowledge/vectors.json + vectors.bin. Run after the knowledge or its expected requests change:
//   npm run knowledge:vectors
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {corpus} from '../eval/search-eval.mjs';
import {passages} from '../search-index.mjs';
import {createEmbedder,dimensions,modelName,pack,passageKey} from '../semantic.mjs';

// One thread with rests (semantic.mjs); takes a few minutes for ~4,700 texts but keeps the PC usable.
const embedder=await createEmbedder();
if(!embedder){console.error('임베딩 모델이 없습니다. npm run model:install 을 먼저 실행하세요.');process.exit(1);}
const texts=[...new Set((await corpus()).flatMap(doc=>{const p=passages(doc);return [p.doc,...p.asks];}))];
const started=performance.now();
const vectors=await embedder.embed(texts,'passage',8);
const knowledge=fileURLToPath(new URL('../knowledge/',import.meta.url));
await writeFile(knowledge+'vectors.bin',pack(vectors));
await writeFile(knowledge+'vectors.json',JSON.stringify({model:modelName,dimensions,keys:texts.map(passageKey)})+'\n');
console.log('지식 벡터',texts.length,'개',Math.round(performance.now()-started)+'ms');
