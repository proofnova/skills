// A small full-text index on the SQLite that ships inside Node/Electron (node:sqlite, FTS5 + BM25).
// Korean has no spaces between a word and its particles, so Hangul/CJK runs are indexed as overlapping
// two-character pieces ("금액을" → 금액·액을); other words are kept whole and stemmed by FTS5's porter.
// No separate process, no model and no Python: a 300-document bank indexes in milliseconds.
//
// Ranking (chosen on eval/queries-dev.json, judged on eval/queries-holdout.json; see eval/search-eval.mjs):
// - three columns: title (title + id words), head (front-matter description and tags), body (the whole text);
// - BM25 over the query's pieces picks 30 candidates, which are reordered by how much of the question they
//   cover (see search below). Leaving front-matter lists out of the body and matching whole words as phrases
//   were tried and did not help.
// Korean particles and verb endings are dropped to find a word's stem for that coverage ("금액을" → 금액).
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {dimensions,pack,passageKey,unpack} from './semantic.mjs';

const cjk=/[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
// A Latin word ends where Hangul starts, so "Redis로" is redis + 로 (Korean writes particles right after English names).
const runs=/[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|(?:(?![\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}])+/gu;
const version=text=>createHash('sha256').update(text).digest('hex').slice(0,16);
const SCHEMA=3;
export const ranking={title:4,head:2,body:1,ask:0.5};
// Longest first. Only used to find a word's stem for query coverage; the pieces themselves stay.
const endings=['하려면','했는데','하는데','되는데','에서는','으로는','이라도','까지는','에서','으로','에게','까지','부터','처럼',
  '하고','이랑','하는','하기','했을','할때','해서','되는','됐을','되고','하면','이고','이나','라도','를','을','이','가','은','는',
  '에','로','의','도','와','과','만','할','한','된','함'];

const normal=text=>String(text).normalize('NFKC').toLowerCase();
function pieces(run){
  if(run.length===1)return [run];
  const out=[];
  for(let i=0;i<run.length-1;i++)out.push(run.slice(i,i+2));
  return out;
}
export function stem(run){
  for(const ending of endings)if(run.length-ending.length>=2&&run.endsWith(ending))return run.slice(0,-ending.length);
  return run;
}

export function terms(text){
  const out=[];
  for(const [run] of normal(text).matchAll(runs)){
    if(!cjk.test(run[0]))out.push(run);
    else out.push(...pieces(run));
  }
  return out;
}

// FTS5 MATCH text for a query: any of its pieces (BM25 weighs rare pieces more).
export function matchQuery(text){
  return [...new Set(terms(text))].slice(0,96).map(piece=>'"'+piece.replaceAll('"','""')+'"').join(' OR ');
}

// The query's words as they appear in an indexed column: a Korean word's stem as its pieces, other words whole.
export function queryWords(text){
  const out=new Set();
  for(const [run] of normal(text).matchAll(runs))out.add(cjk.test(run[0])?pieces(stem(run)).join(' '):run);
  return [...out].slice(0,32);
}

// Front matter: description and tags describe the document; the other keys list other documents or dates.
export function fields(content){
  const text=String(content).replace(/^﻿/u,'').replace(/\r\n?/gu,'\n');
  const match=/^---\n([\s\S]*?)\n---\n?/u.exec(text);
  if(!match)return {head:'',body:text,prose:text,description:undefined};
  const meta={};
  for(const line of match[1].split('\n')){
    const at=line.indexOf(':');
    if(at>0)meta[line.slice(0,at).trim()]=line.slice(at+1).trim().replace(/^["']|["']$/gu,'');
  }
  return {head:[meta.description,meta.tags,meta.name].filter(Boolean).join(' '),body:text,prose:text.slice(match[0].length),
    description:meta.description};
}

// The first prose line (a front-matter description wins) as a short preview.
export function summary(content,limit=180){
  const {prose,description}=fields(content);
  const line=description||prose.split('\n').map(l=>l.trim()).find(l=>l&&!/^(#|```|[-|]{3})/u.test(l))||'';
  return line.length>limit?line.slice(0,limit-1)+'…':line;
}

// Synonym groups (synonyms.json, built from the bundled corpus's vocabulary): a question that says "남의 문서" can
// still reach a document that says "권한 검사". Query-side only, so the index never changes when the list does.
let bundled,asked;
// Expected requests per bundled document (knowledge/expansions.json, {"<kind>:<id>":[lines]}): how people ask for
// it in their own words, written once from each document without seeing any evaluation question. Indexed as
// a fourth column, so a question can match a document it shares no words with.
export const defaultExpansions=()=>asked??=(()=>{
  try{return JSON.parse(readFileSync(new URL('./knowledge/expansions.json',import.meta.url),'utf8'));}catch{return {};}
})();
export const defaultSynonyms=()=>bundled??=(()=>{
  try{return JSON.parse(readFileSync(new URL('./synonyms.json',import.meta.url),'utf8'));}catch{return [];}
})();
const squeeze=text=>text.replace(/\s+/gu,'');
export function thesaurus(groups){
  const lists=groups.map(group=>[...new Set(group.map(term=>normal(term).trim()).filter(term=>term.length>=2))]);
  const entries=[];
  lists.forEach((list,group)=>{for(const term of list)entries.push({term,group,latin:!cjk.test(term),key:squeeze(term)});});
  // Finds the group terms said in `text` and returns them with the other ways to say them.
  return text=>{
    const spaced=' '+[...normal(text).matchAll(runs)].map(([run])=>run).join(' ')+' ';
    const joined=squeeze(spaced);
    const found=[];
    for(const {term,group,latin,key} of entries){
      if(latin?spaced.includes(' '+term+' '):joined.includes(key))found.push({term,alternatives:lists[group].filter(t=>t!==term)});
    }
    return found;
  };
}

// The texts whose meaning vectors (semantic.mjs) stand for a document: its title, description and opening
// prose as one passage, and each expected request as its own.
export function passages(doc){
  const {prose,description}=fields(doc.content);
  const asks=Array.isArray(doc.asks)?doc.asks:String(doc.asks??'').split('\n');
  return {doc:(doc.title+'. '+(description??'')+' '+prose.replace(/\s+/gu,' ')).slice(0,700),asks:asks.map(a=>a.trim()).filter(Boolean)};
}

export function openSearchIndex(file,{weights=ranking,query=matchQuery,depth=30,mix=0.65,synonyms=defaultSynonyms(),synonymWeight=0.7,
  askCover=true,semantic=0.3,semanticBoost=0.4}={}){
  const db=new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL;PRAGMA synchronous=NORMAL;');
  // An index made by an older layout is rebuilt; it holds nothing that is not in the sources.
  if(db.prepare('PRAGMA user_version').get().user_version!==SCHEMA){
    db.exec(`DROP TABLE IF EXISTS terms;DROP TABLE IF EXISTS docs;DROP TABLE IF EXISTS vectors;PRAGMA user_version=${SCHEMA};`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS docs(rowid INTEGER PRIMARY KEY,scope TEXT NOT NULL,id TEXT NOT NULL,kind TEXT,title TEXT,
      version TEXT NOT NULL,abstract TEXT,UNIQUE(scope,id));
    CREATE VIRTUAL TABLE IF NOT EXISTS terms USING fts5(title,head,body,ask,tokenize='porter unicode61 remove_diacritics 2');
    CREATE TABLE IF NOT EXISTS vectors(rowid INTEGER PRIMARY KEY,version TEXT NOT NULL,doc BLOB NOT NULL,asks BLOB);`);
  const statements={
    get:db.prepare('SELECT rowid,version FROM docs WHERE scope=? AND id=?'),
    insert:db.prepare('INSERT INTO docs(scope,id,kind,title,version,abstract) VALUES(?,?,?,?,?,?)'),
    update:db.prepare('UPDATE docs SET kind=?,title=?,version=?,abstract=? WHERE rowid=?'),
    ids:db.prepare('SELECT id FROM docs WHERE scope=?'),
    drop:db.prepare('DELETE FROM docs WHERE rowid=?'),
    dropVectors:db.prepare('DELETE FROM vectors WHERE rowid=?'),
    missing:db.prepare('SELECT d.id,d.version FROM docs d LEFT JOIN vectors v ON v.rowid=d.rowid WHERE d.scope=? AND (v.version IS NULL OR v.version<>d.version)'),
    putVectors:db.prepare('INSERT OR REPLACE INTO vectors(rowid,version,doc,asks) VALUES(?,?,?,?)'),
    scopeVectors:db.prepare('SELECT v.rowid,v.doc,v.asks FROM vectors v JOIN docs d ON d.rowid=v.rowid WHERE d.scope=? AND v.version=d.version'),
    row:db.prepare('SELECT scope,id,kind,title,abstract FROM docs WHERE rowid=?'),
    total:db.prepare('SELECT count(*) n FROM terms'),
    matches:db.prepare('SELECT count(*) n FROM terms WHERE terms MATCH ?'),
  };
  const index={
    add:db.prepare('INSERT INTO terms(rowid,title,head,body,ask) VALUES(?,?,?,?,?)'),
    drop:db.prepare('DELETE FROM terms WHERE rowid=?'),
  };
  const options={query,depth,mix,synonymWeight,askCover,semantic,semanticBoost};
  // Meaning vectors per scope, read from the file once and kept until that scope changes.
  const dense=new Map();
  function denseScope(scope){
    if(!dense.has(scope)){
      const rows=statements.scopeVectors.all(scope);
      // The vector size comes from the stored vectors (one per document text), so any model fits.
      const dim=rows.length?(rows[0].doc.length-4):dimensions;
      const rowids=new Int32Array(rows.length),docs=new Float32Array(rows.length*dim);
      const askParts=[],owners=[];
      rows.forEach((row,i)=>{
        rowids[i]=row.rowid;
        docs.set(unpack(row.doc,dim),i*dim);
        if(row.asks){const a=unpack(row.asks,dim);askParts.push(a);for(let k=0;k<a.length/dim;k++)owners.push(i);}
      });
      const asks=new Float32Array(owners.length*dim);
      let at=0;for(const part of askParts){asks.set(part,at);at+=part.length;}
      // Each document's expected requests sit together: from[i] .. from[i+1].
      const from=new Int32Array(rows.length+1);
      for(const owner of owners)from[owner+1]++;
      for(let i=0;i<rows.length;i++)from[i+1]+=from[i];
      dense.set(scope,{rowids,docs,asks,owners:Int32Array.from(owners),from,dim});
    }
    return dense.get(scope);
  }
  const expand=thesaurus(synonyms);
  const wordsOf=new Map();
  const cachedWords=term=>{if(!wordsOf.has(term))wordsOf.set(term,queryWords(term));return wordsOf.get(term);};
  const searches=new Map();
  // How many documents hold each query word; cleared whenever the index changes.
  let rarity=new Map(),documentCount;
  function transaction(work){
    db.exec('BEGIN IMMEDIATE');
    try{const result=work();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  }
  return {
    // Brings one scope in line with `documents` ([{id,kind,title,content,keywords?}]): changed documents are
    // re-indexed, unchanged ones skipped, missing ones removed. Returns how many rows changed.
    replaceScope(scope,documents){
      return transaction(()=>{
        let changed=0;
        const wanted=new Set();
        for(const doc of documents){
          wanted.add(doc.id);
          const asks=Array.isArray(doc.asks)?doc.asks.join('\n'):doc.asks??'';
          const v=version([doc.title,doc.keywords??'',doc.abstract??'',doc.content,asks].join('\0'));
          const row=statements.get.get(scope,doc.id);
          if(row?.version===v)continue;
          const {head,body}=fields(doc.content);
          const abstract=doc.abstract??summary(doc.content);
          let rowid;
          if(row){index.drop.run(row.rowid);statements.dropVectors.run(row.rowid);statements.update.run(doc.kind??null,doc.title,v,abstract,row.rowid);rowid=row.rowid;}
          else rowid=Number(statements.insert.run(scope,doc.id,doc.kind??null,doc.title,v,abstract).lastInsertRowid);
          index.add.run(rowid,terms(doc.title+' '+(doc.keywords??'')).join(' '),terms(head).join(' '),terms(body).join(' '),terms(asks).join(' '));
          changed++;
        }
        for(const {id} of statements.ids.all(scope)){
          if(wanted.has(id))continue;
          const row=statements.get.get(scope,id);
          index.drop.run(row.rowid);statements.dropVectors.run(row.rowid);statements.drop.run(row.rowid);changed++;
        }
        if(changed){rarity=new Map();documentCount=undefined;dense.delete(scope);}
        return changed;
      });
    },
    count(scope){return db.prepare('SELECT count(*) n FROM docs WHERE scope=?').get(scope).n;},
    // Documents of a scope whose meaning vectors are missing or older than the document: [{id,version}].
    missingVectors(scope){return statements.missing.all(scope);},
    // Stores a document's vectors ({doc: Float32Array, asks: [Float32Array]}) if it is still at `version`.
    setVectors(scope,id,version,vectors){
      const row=statements.get.get(scope,id);
      if(row?.version!==version)return false;
      statements.putVectors.run(row.rowid,version,pack([vectors.doc]),vectors.asks?.length?pack(vectors.asks):null);
      dense.delete(scope);
      return true;
    },
    vectorCount(scope){return statements.scopeVectors.all(scope).length;},
    // Documents of the same scopes whose text means the most alike (by their meaning vectors): [{scope,id,kind,title}].
    related(scope,id,scopes=[scope],limit=3){
      const row=statements.get.get(scope,id);
      const own=row&&denseScope(scope);
      const at=own?own.rowids.indexOf(row.rowid):-1;
      if(at<0)return [];
      const dim=own.dim;
      const base=own.docs.subarray(at*dim,(at+1)*dim);
      const near=[];
      for(const other of scopes){
        const {rowids,docs}=denseScope(other);
        for(let i=0;i<rowids.length;i++){
          if(rowids[i]===row.rowid)continue;
          let sum=0;const o=i*dim;
          for(let d=0;d<dim;d++)sum+=base[d]*docs[o+d];
          near.push({rowid:rowids[i],sum});
        }
      }
      return near.sort((a,b)=>b.sum-a.sum).slice(0,limit).map(({rowid})=>statements.row.get(rowid)).map(({abstract,...rest})=>rest);
    },
    // Two stages: BM25 picks up to 30 candidates; they are then reordered by how much of the query they
    // cover (each query word weighted by its rarity, title/description hits counting half again), mixed
    // half-and-half with the BM25 score. BM25 alone lets a document that repeats one rare piece beat one
    // that answers every word of the question.
    // With `vector` (the question's meaning vector, semantic.mjs) the 30 closest documents by meaning join the
    // candidates and the order is 70% words, 30% meaning; without it the search is words only.
    search(text,scopes,limit=10,{vector}={}){
      if(!scopes.length)return [];
      const found=expand(text);
      const match=options.query(text);
      const ranked=match?lexical(text,match,found,scopes,Math.max(limit,options.depth)):[];
      const topMix=ranked[0]?.mix;
      let results=ranked.map(({mix,share,...row})=>({...row,s:topMix?mix/topMix:0}));
      // Words are trusted as far as the best word match covers the question: a long instruction full of words
      // that no document uses ("왜 넣은 거야, 여기엔 아직 넣지 마") leans on meaning instead.
      const bestShare=ranked.reduce((max,row)=>Math.max(max,row.share),0);
      const meaning=Math.min(0.9,options.semantic+options.semanticBoost*(1-bestShare));
      if(vector&&meaning>0){
        // Typed arrays and thresholds instead of sorting objects: a 20,000-document bank stays fast.
        const lexicalRows=new Map(results.map(row=>[row.rowid,-Infinity]));
        const parts=[];
        for(const scope of scopes){
          const {rowids,docs,asks,owners,from,dim}=denseScope(scope);
          if(rowids.length&&dim!==vector.length)continue;
          const docSim=new Float32Array(rowids.length);
          for(let i=0;i<rowids.length;i++){
            let sum=0;const o=i*dim;
            for(let d=0;d<dim;d++)sum+=vector[d]*docs[o+d];
            docSim[i]=sum;
          }
          // Every expected request is compared while there are few (the bundled 313 documents have ~4,400);
          // in a large bank only those of the word candidates and the 300 closest documents are.
          let cut=-Infinity;
          if(owners.length>20000&&rowids.length>300)cut=Float32Array.from(docSim).sort()[rowids.length-300];
          const closeness=new Float32Array(rowids.length);
          for(let i=0;i<rowids.length;i++){
            let best=-2;
            if(docSim[i]>=cut||lexicalRows.has(rowids[i]))for(let k=from[i];k<from[i+1];k++){
              let sum=0;const o=k*dim;
              for(let d=0;d<dim;d++)sum+=vector[d]*asks[o+d];
              if(sum>best)best=sum;
            }
            // Closeness to the document text plus to its closest expected request (or the text again).
            closeness[i]=docSim[i]+(best>-2?best:docSim[i]);
          }
          parts.push({rowids,closeness});
        }
        const all=new Float32Array(parts.reduce((n,p)=>n+p.closeness.length,0));
        let at=0;for(const {closeness} of parts){all.set(closeness,at);at+=closeness.length;}
        if(all.length){
          const sorted=all.sort();
          const top=sorted[sorted.length-1],floor=sorted[Math.max(0,sorted.length-options.depth)];
          const scale=d=>Math.max(0,(d-floor)/((top-floor)||1));
          const near=[];
          for(const {rowids,closeness} of parts)for(let i=0;i<rowids.length;i++){
            if(lexicalRows.has(rowids[i]))lexicalRows.set(rowids[i],closeness[i]);
            else if(closeness[i]>=floor&&near.length<options.depth)near.push({rowid:rowids[i],d:closeness[i]});
          }
          results=[
            ...results.map(row=>({...row,s:(1-meaning)*row.s+meaning*scale(lexicalRows.get(row.rowid))})),
            ...near.map(({rowid,d})=>({rowid,...statements.row.get(rowid),s:meaning*scale(d)})),
          ];
        }
      }
      // A candidate with no word in common and no closer meaning than the 30th is noise, not an answer.
      results=results.filter(row=>row.s>0).sort((a,b)=>b.s-a.s).slice(0,limit);
      const top=results[0]?.s;
      return results.map(({s,rowid,...row})=>({...row,score:top?Math.round(s/top*1000)/1000:0}));
    },
    close(){db.close();},
  };
  function lexical(text,match,found,scopes,count){
      const key=scopes.length;
      if(!searches.has(key))searches.set(key,db.prepare(`SELECT d.rowid,d.scope,d.id,d.kind,d.title,d.abstract,
        bm25(terms,${Number(weights.title)},${Number(weights.head)},${Number(weights.body)},${Number(weights.ask??0)}) AS rank,
        terms.title AS t,terms.head AS h,terms.body AS b,terms.ask AS a
        FROM terms JOIN docs d ON d.rowid=terms.rowid WHERE terms MATCH ? AND d.scope IN (${scopes.map(()=>'?').join(',')})
        ORDER BY rank LIMIT ?`));
      const rows=searches.get(key).all(match,...scopes,count);
      const best=rows[0]?.rank;
      const words=queryWords(text);
      documentCount??=statements.total.get().n;
      const weight=new Map(words.map(word=>{
        if(!rarity.has(word)){
          if(rarity.size>5000)rarity.clear();
          rarity.set(word,Math.log(1+documentCount/(1+statements.matches.get('"'+word.replaceAll('"','""')+'"').n)));
        }
        return [word,rarity.get(word)];
      }));
      const all=[...weight.values()].reduce((sum,value)=>sum+value,0);
      // For each synonym hit: the query words it stands for (their pieces overlap the term's pieces).
      const stands=found.map(({term,alternatives})=>{
        const own=new Set(terms(term));
        const covers=[...weight.keys()].filter(word=>{const parts=word.split(' ');return parts.every(p=>own.has(p))||[...own].every(p=>parts.includes(p));});
        return {covers,alternatives:alternatives.map(cachedWords)};
      }).filter(item=>item.covers.length);
      const ranked=rows.map(({t,h,b,a,rank,...row})=>{
        const head=' '+t+' '+h+' ',text=head+b+' '+(options.askCover?a+' ':'');
        let covered=0;
        const missing=new Set();
        for(const [word,value] of weight){
          if(text.includes(' '+word+' '))covered+=value;
          else missing.add(word);
          if(head.includes(' '+word+' '))covered+=value/2;
        }
        // A word the document does not use counts partly when it uses another way to say it.
        for(const {covers,alternatives} of stands){
          const open=covers.filter(word=>missing.has(word));
          if(!open.length||!alternatives.some(words=>words.length&&words.every(w=>text.includes(' '+w+' '))))continue;
          for(const word of open){covered+=options.synonymWeight*weight.get(word);missing.delete(word);}
        }
        // bm25() is lower-is-better and unbounded: the best candidate is 1.
        // `share`: how much of the question this document says in its own words (0..1, title bonus left out).
        const share=all?Math.min(1,[...weight].reduce((sum,[word,value])=>sum+(missing.has(word)?0:value),0)/all):0;
        return {...row,share,mix:options.mix*(all?covered/all:0)+(1-options.mix)*(best?rank/best:0)};
      }).sort((a,b)=>b.mix-a.mix);
      return ranked;
  }
}

// Gives every document of `scope` that lacks meaning vectors its vectors: from `known` (passage key → vector,
// e.g. the bundled ones) when the text is the same, otherwise from `embedder`. `documents` is the list given
// to replaceScope. Returns how many documents got vectors.
export async function fillVectors(index,scope,documents,embedder,known=new Map()){
  const missing=index.missingVectors(scope);
  if(!missing.length)return 0;
  const byId=new Map(documents.map(doc=>[doc.id,doc]));
  let filled=0;
  for(let i=0;i<missing.length;i+=8){
    const part=missing.slice(i,i+8).map(item=>({...item,texts:passages(byId.get(item.id)??{title:'',content:''})}));
    const wanted=[...new Set(part.flatMap(({texts})=>[texts.doc,...texts.asks]))].filter(text=>!known.has(passageKey(text)));
    if(wanted.length&&!embedder)continue;
    const made=wanted.length?await embedder.embed(wanted,'passage'):[];
    const local=new Map(wanted.map((text,k)=>[passageKey(text),made[k]]));
    const vector=text=>known.get(passageKey(text))??local.get(passageKey(text));
    for(const {id,version,texts} of part){
      if(!byId.has(id))continue;
      if(index.setVectors(scope,id,version,{doc:vector(texts.doc),asks:texts.asks.map(vector)}))filled++;
    }
  }
  return filled;
}
