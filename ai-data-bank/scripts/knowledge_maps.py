"""Independent Wiki, Graphify and Graft maps. Standard-library only on Windows/Linux."""
from pathlib import Path
import argparse
import datetime as dt
import hashlib
import json
import re
import sys
import subprocess
import uuid
import bank

SOURCES=('wiki','graphify','graft')
LIMITS={'nodes':5000,'edges':15000,'bytes':4*1024*1024}

def digest(data):return hashlib.sha256(data).hexdigest()
def encoded(value):return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode('utf-8')
def now():return dt.datetime.now(dt.timezone.utc).isoformat()

def safe_path(root,relative):
    if not isinstance(relative,str) or '\\' in relative or re.match(r'^[A-Za-z]:',relative):raise ValueError('프로젝트 상대 경로를 사용하세요.')
    path=(root/relative).resolve()
    if Path(relative).is_absolute() or not path.is_relative_to(root.resolve()):raise ValueError('저장 범위를 벗어난 경로입니다.')
    return path

def state(root):return bank.load(root/'knowledge-maps/state.json',{'schemaVersion':1,'revision':0,'sources':{},'events':[],'analyses':[]})

def normalize(raw,source,reference=''):
    if source not in ('graphify','graft'):raise ValueError('Wiki는 지정한 지식 원문에서만 색인합니다.')
    if not isinstance(raw,dict) or not isinstance(raw.get('nodes'),list) or not isinstance(raw.get('edges',raw.get('links')),list):raise ValueError('nodes와 edges 배열이 있는 JSON을 사용하세요.')
    if not raw['nodes'] or len(raw['nodes'])>LIMITS['nodes']:raise ValueError('지도 객체는 1개 이상 5000개 이하입니다.')
    links=raw.get('edges',raw.get('links'))
    if len(links)>LIMITS['edges']:raise ValueError('연결은 최대 15000개입니다.')
    nodes=[];mapping={}
    allowed={'graft':{'file','symbol','function','class','module'},'graphify':{'resource','entity','concept','knowledge','source'}}[source]
    for item in raw['nodes']:
        if not isinstance(item,dict) or not isinstance(item.get('id'),(str,int)):raise ValueError('객체 ID가 필요합니다.')
        original=str(item['id'])
        if not original.strip() or original in mapping or len(original)>500:raise ValueError('객체 ID가 중복되거나 너무 깁니다.')
        label=item.get('label',item.get('name',item.get('title',original)))
        if not isinstance(label,str) or not label.strip() or len(label)>500:raise ValueError('객체 이름을 확인하세요.')
        kind=item.get('kind',item.get('type','file' if source=='graft' else 'resource'))
        if not isinstance(kind,str) or not isinstance(item.get('domain','snc'),str):raise ValueError('객체 종류와 영역은 문자열이어야 합니다.')
        for field in ('workflowIds','skillIds'):
            if field in item and (not isinstance(item[field],list) or any(not isinstance(i,str) for i in item[field])):raise ValueError('업무·스킬 참조는 ID 배열이어야 합니다.')
        if source=='graphify' and kind in {'file','symbol','function','class','module'}:raise ValueError('파일·심볼 지도는 Graft에 등록하세요.')
        if source=='graft' and kind in {'resource','entity','concept','knowledge','source'}:raise ValueError('리소스 지도는 Graphify에 등록하세요.')
        kind=kind if kind in allowed else ('symbol' if source=='graft' else 'entity')
        rid=source+':'+original;mapping[original]=rid
        node={'id':rid,'refId':original,'label':label,'kind':kind,'domain':item.get('domain','snc'),'ownerSource':source,'summary':str(item.get('summary',item.get('description','')))[:2400]}
        for field in ('path','url','line','resourceType','sha256','workflowIds','skillIds'):
            if field in item:node[field]=item[field]
        if node.get('path'):
            value=str(node['path']).replace('\\','/')
            if value.startswith('/') or re.match(r'^[A-Za-z]:',value) or '..' in value.split('/'):raise ValueError('파일 경로는 프로젝트 기준 상대 경로로 등록하세요.')
            node['path']=value
        if node.get('url'):
            from urllib.parse import urlsplit
            url=urlsplit(str(node['url']))
            if url.scheme not in ('https','http') or url.username or url.password:raise ValueError('출처 URL을 확인하세요.')
        nodes.append(node)
    edges=[];seen=set()
    for item in links:
        if not isinstance(item,dict):raise ValueError('연결 정의를 확인하세요.')
        a=str(item.get('source',item.get('from')));b=str(item.get('target',item.get('to')))
        if a not in mapping or b not in mapping:raise ValueError('존재하지 않는 객체를 연결할 수 없습니다.')
        relation=str(item.get('relation',item.get('label','related-to')))[:120]
        key=(mapping[a],mapping[b],relation)
        if key in seen:continue
        seen.add(key);edges.append({'source':mapping[a],'target':mapping[b],'relation':relation,'basis':str(item.get('basis',reference or source+' 가져오기'))[:1000]})
    return {'schemaVersion':1,'origin':source,'ownerSource':source,'nodes':nodes,'edges':edges}

def refresh_wiki(root):
    config=bank.load(root/'wiki/config.json')
    if not config:return None
    if config.get('ownerSkill')!='snc-knowledge-wiki':raise ValueError('Wiki 소유 스킬 설정이 올바르지 않습니다.')
    knowledge_root=safe_path(root,config.get('root','knowledge'))
    if not knowledge_root.is_dir():raise ValueError('지정한 Wiki 원문 폴더가 없습니다.')
    documents=bank.load(root/'index.json',{'documents':[]})['documents']
    pages=[]
    for doc in documents:
        file=safe_path(root,doc['path'])
        if doc.get('wiki')!='true' or not file.is_relative_to(knowledge_root):continue
        if digest(file.read_bytes())!=doc['sha256']:raise ValueError('Wiki 원문과 해시가 다릅니다. index를 갱신하세요.')
        pages.append(doc)
    if not pages:raise ValueError('wiki: true로 지정한 지식 원문이 없습니다.')
    nodes={};edges=[];page_ids={'knowledge:'+p['id'] for p in pages}
    for p in pages:
        rid='knowledge:'+p['id']
        nodes[rid]={'id':rid,'refId':p['id'],'label':p['title'],'kind':'knowledge','domain':p['domain'],'path':p['path'],'summary':p['summary'],'sha256':p['sha256'],'ownerSource':'wiki','updated':p['updated'],'workflowIds':[s.strip() for s in p.get('workflows','').split(',') if s.strip()],'skillIds':[s.strip() for s in p.get('skills','').split(',') if s.strip()]}
        def edge(target,relation):edges.append({'source':rid,'target':target,'relation':relation,'basis':p['path']+' frontmatter'})
        for url in re.findall(r'https?://[^\s;]+',p['source']):
            sid='source:'+digest(url.encode())[:16]
            nodes.setdefault(sid,{'id':sid,'label':url.split('/')[2],'kind':'source','domain':p['domain'],'url':url,'ownerSource':'wiki'});edge(sid,'cites')
        for tag in filter(None,(s.strip() for s in p.get('tags','').split(','))):
            tid='concept:'+digest(tag.encode())[:16]
            nodes.setdefault(tid,{'id':tid,'label':tag,'kind':'concept','domain':p['domain'],'ownerSource':'wiki'});edge(tid,'explains')
        for other in filter(None,(s.strip() for s in p.get('related','').split(','))):
            if 'knowledge:'+other in page_ids:edge('knowledge:'+other,'related-to')
    graph={'schemaVersion':1,'origin':'snc-knowledge-wiki','ownerSource':'wiki','ownerSkill':'snc-knowledge-wiki','nodes':list(nodes.values()),'edges':edges}
    index={'schemaVersion':1,'ownerSkill':'snc-knowledge-wiki','root':config['root'],'documents':pages,'excludedDocuments':len(documents)-len(pages)}
    bank.save(root/'wiki/index.json',index);bank.save(root/'wiki/graph.json',graph)
    return {'pages':len(pages),'nodes':len(nodes),'edges':len(edges)}

def commit_maps(root,graphs,project,expected=None,analysis=None):
    """Publish both analysis maps through one atomic pointer update."""
    expected=expected or {}
    with bank.lock(root,'knowledge-maps'):
        value=state(root)
        for source in graphs:
            current=value['sources'].get(source,{}).get('revision',0)
            if source in expected and current!=expected[source]:raise ValueError('지도 구성이 다른 창에서 변경되었습니다. 다시 조회하세요.')
        published={}
        for source,graph in graphs.items():
            revision=value['sources'].get(source,{}).get('revision',0)+1
            filename=f'knowledge-maps/{source}/r{revision}-{uuid.uuid4().hex[:8]}.json'
            file=safe_path(root,filename);bank.save(file,graph)
            meta={'source':source,'revision':revision,'path':filename,'sha256':digest(file.read_bytes()),'project':project,'updatedAt':now(),'nodes':len(graph['nodes']),'edges':len(graph['edges']),'engine':graph.get('engine',{'name':'export-import','execution':'imported'})}
            value['sources'][source]=meta;published[source]=meta
            value['events'].append({'id':str(uuid.uuid4()),'type':'map.published','source':source,'revision':revision,'at':meta['updatedAt'],'path':filename,'sha256':meta['sha256'],'project':project})
        if analysis:value['analyses'].append({**{key:item for key,item in analysis.items() if key!='projectRoot'},'mapVersions':published})
        value['revision']+=1;bank.save(root/'knowledge-maps/state.json',value)
        return published

def snapshot(root):
    value=state(root);sources={}
    index=bank.load(root/'wiki/index.json',{'documents':[]});wiki=bank.load(root/'wiki/graph.json',{'nodes':[],'edges':[]})
    valid=bool(index.get('documents')) and wiki.get('ownerSkill')=='snc-knowledge-wiki'
    sources['wiki']={'source':'wiki','status':'READY' if valid else 'UNAVAILABLE','revision':0,'graph':wiki if valid else {'nodes':[],'edges':[]},'documents':index['documents'],'ownerSkill':'snc-knowledge-wiki','pages':len(index['documents'])}
    for source in ('graphify','graft'):
        meta=value['sources'].get(source)
        if not meta:sources[source]={'source':source,'status':'NOT_CONFIGURED','revision':0,'graph':{'nodes':[],'edges':[]}};continue
        file=safe_path(root,meta['path']);graph=bank.load(file)
        if not graph or digest(file.read_bytes())!=meta['sha256']:raise ValueError(source+' 지도 원문 해시가 일치하지 않습니다.')
        sources[source]={**meta,'status':'READY','graph':graph}
    return {'schemaVersion':1,'revision':value['revision'],'sources':sources,'analyses':value.get('analyses',[])[-20:]}

def require_admin(license_file):
    app=Path(__file__).resolve().parents[2]/'snc-skills-server'
    verifier=app/'scripts/license.mjs'
    if not verifier.exists() and not license_file:
        return  # Standalone fixtures use their own isolated bank.
    try:
        valid=bool(license_file) and subprocess.run(['node',str(verifier),str(license_file.resolve())],timeout=15).returncode==0
    except (OSError, subprocess.SubprocessError):
        valid=False
    if not valid:
        raise ValueError('시스템 분석에는 유효한 관리자 라이선스가 필요합니다.')

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--bank-root',type=Path,default=bank.ROOT)
    parser.add_argument('--admin-license',type=Path)
    sub=parser.add_subparsers(dest='cmd',required=True)
    sub.add_parser('snapshot');sub.add_parser('wiki-index')
    query=sub.add_parser('wiki-query');query.add_argument('query');query.add_argument('--limit',type=int,default=5)
    sub.add_parser('wiki-lint')
    imp=sub.add_parser('import');imp.add_argument('--source',choices=['graphify','graft'],required=True);imp.add_argument('--file',type=Path,required=True);imp.add_argument('--project',default='SNC');imp.add_argument('--revision',type=int)
    args=parser.parse_args();root=args.bank_root.resolve()
    if args.cmd in ('snapshot','import'):require_admin(args.admin_license)
    if args.cmd=='snapshot':result=snapshot(root)
    elif args.cmd in ('wiki-index','wiki-lint'):result={'status':'OK','wiki':refresh_wiki(root)}
    elif args.cmd=='wiki-query':
        index=bank.load(root/'wiki/index.json',{'documents':[]});words=args.query.casefold().split();hits=[]
        for page in index['documents']:
            file=safe_path(root,page['path']);body=file.read_text(encoding='utf-8')
            if digest(file.read_bytes())!=page['sha256']:raise ValueError('Wiki 원문 해시가 변경되었습니다.')
            score=sum(body.casefold().count(word)+5*page['title'].casefold().count(word) for word in words)
            if score:
                at=min((body.casefold().find(w) for w in words if w in body.casefold()),default=0)
                hits.append({**page,'score':score,'excerpt':body[max(0,at-100):at+600],'verification':'reference-only'})
        result={'source':'wiki','ownerSkill':'snc-knowledge-wiki','status':'USED' if hits else 'NO_RELEVANT_KNOWLEDGE','results':sorted(hits,key=lambda p:-p['score'])[:max(1,min(args.limit,20))]}
    else:
        if args.file.stat().st_size>LIMITS['bytes']:raise ValueError('가져올 지도는 4 MiB 이하여야 합니다.')
        raw=args.file.read_bytes();graph=normalize(json.loads(raw),args.source,'import sha256 '+digest(raw))
        result={'status':'READY','published':commit_maps(root,{args.source:graph},args.project,{args.source:args.revision} if args.revision is not None else {})}
    print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8')
    try:main()
    except (ValueError,OSError,KeyError) as e:print(json.dumps({'status':'ERROR','message':str(e)},ensure_ascii=False));sys.exit(1)
