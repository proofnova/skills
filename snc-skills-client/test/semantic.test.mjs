import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fillVectors,openSearchIndex,passages} from '../search-index.mjs';
import {createEmbedder,dimensions,pack,passageKey,unpack} from '../semantic.mjs';

const unit=seed=>{
  const v=new Float32Array(dimensions);
  for(let d=0;d<dimensions;d++)v[d]=Math.sin(seed*(d+1));
  const n=Math.hypot(...v);
  return v.map(x=>x/n);
};
const cosine=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);

test('벡터를 1바이트로 줄여 저장해도 방향이 거의 그대로다', () => {
  const vectors=[unit(1),unit(2)];
  const back=unpack(pack(vectors));
  assert.equal(back.length,2*dimensions);
  assert.ok(cosine(vectors[1],back.subarray(dimensions))>0.999);
});

test('모델이 없으면 임베더 없이 단어 검색만 쓴다', async () => {
  assert.equal(await createEmbedder({directory:path.join(os.tmpdir(),'no-such-model')}),null);
});

test('뜻이 가까운 문서가 단어가 겹치지 않아도 후보에 들어오고, 바뀐 문서만 다시 벡터를 만든다', async t => {
  const directory=await mkdtemp(path.join(os.tmpdir(),'snc-semantic-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const index=openSearchIndex(path.join(directory,'s.db'),{synonyms:[]});
  t.after(()=>index.close());
  const docs=[
    {id:'scope',title:'대상과 금지사항',content:'허용 행동을 대조한다',asks:['범위 밖은 하지 마']},
    {id:'deploy',title:'배포 절차',content:'배포 후 확인한다'},
    {id:'guard',title:'목록 정리',content:'하지 말 일들'},
    ...Array.from({length:10},(_,i)=>({id:'x'+i,title:'기타 '+i,content:'관련 없는 내용 '+i})),
  ];
  index.replaceScope('p',docs);
  let calls=0;
  // A stand-in model: every text gets its own direction, except texts about scope, which share one.
  const fake={embed:async texts=>{calls+=texts.length;
    return texts.map(text=>/범위|금지/u.test(text)?unit(7):/목록/u.test(text)?unit(7.001):unit(text.length+11));}};
  const known=new Map([[passageKey(passages(docs[1]).doc),unit(3)]]);
  assert.equal(await fillVectors(index,'p',docs,fake,known),docs.length);
  assert.equal(index.vectorCount('p'),docs.length);
  // 13 document passages + 1 expected request, minus the one already known.
  assert.equal(calls,13,'the known passage is not embedded again');
  assert.equal(await fillVectors(index,'p',docs,fake,known),0);
  const words=index.search('왜 시킨 것만 안 했어',['p']);
  assert.ok(!words.some(r=>r.id==='scope'));
  assert.equal(index.search('왜 시킨 것만 안 했어',['p'],5,{vector:unit(7)})[0].id,'scope');
  // Related documents come from the document vectors: the list of forbidden things means nearly the same.
  assert.equal(index.related('p','scope')[0].id,'guard');
  index.replaceScope('p',[{...docs[0],content:'바뀐 본문'},...docs.slice(1)]);
  assert.deepEqual(index.missingVectors('p').map(r=>r.id),['scope']);
});

test('설치된 모델은 같은 뜻의 한국어 질문과 문서를 가깝게 놓는다', async t => {
  const embedder=await createEmbedder();
  if(!embedder){t.skip('모델 없음 (npm run model:install)');return;}
  t.after(()=>embedder.close());
  const [question,auth,weather]=await embedder.embed(['남의 문서가 ID만 바꾸면 열려요'],'query')
    .then(async q=>[...q,...await embedder.embed(['다른 사용자 객체에 접근할 때 권한 검사를 한다','오늘 날씨가 맑고 따뜻하다'],'passage')]);
  assert.ok(cosine(question,auth)>cosine(question,weather));
});
