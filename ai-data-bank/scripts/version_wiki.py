#!/usr/bin/env python3
"""Render curated version knowledge; explicit source audit never rewrites technical facts.

Python 3.10+, standard library, Windows/Linux. Run from any directory.
"""
from pathlib import Path
import argparse
import concurrent.futures
import datetime as dt
import hashlib
import html
import json
import re
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / 'wiki/technology-catalog.json'

def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')

def doc_id(tech, family=None):
    return 'snc-version-'+tech+('-'+family if family else '')

def render(catalog):
    date = catalog['reviewedOn']
    receipts = json.loads((ROOT/'wiki/technology-sources.json').read_text(encoding='utf-8')) if (ROOT/'wiki/technology-sources.json').exists() else {'sources':[]}
    access = {x['url']:x for x in receipts['sources']}
    all_ids = {doc_id(t['id']) for t in catalog['technologies']}
    all_ids |= {doc_id(t['id'], v['id']) for t in catalog['technologies'] for v in t['families']}
    documents = []
    for t in catalog['technologies']:
        base = ROOT / 'knowledge/versions' / t['id']
        related_tech = [doc_id(k) for k in t['relatedTechnologies']]
        for v in [None] + t['families']:
            identity = doc_id(t['id'], v['id'] if v else None)
            title = f"{t['name']} {v['name']} 버전별 전환·검증" if v else f"{t['name']} 버전별 지식 목차·호환성"
            sources = list(dict.fromkeys(([v['source']] if v else [t['source']])+t.get('additionalSources',[])))
            related = ([doc_id(t['id'])] if v else [doc_id(t['id'], f['id']) for f in t['families']]) + related_tech
            assert all(x in all_ids for x in related), identity
            header = {'id':identity,'title':title,'domain':t['domain'],'updated':date,'source':';'.join(sources),
                      'visibility':'public','wiki':'true','technology':t['id'],'versionFamily':v['name'] if v else 'catalog',
                      'sourceChecked':date,'reviewDue':str(dt.date.fromisoformat(date)+dt.timedelta(days=7)),
                      'sourceAccess':';'.join(access.get(s,{}).get('contentStatus',access.get(s,{}).get('status','NOT_AUDITED')) for s in sources),
                      'verification':'source-backed-reference; deployment-not-tested','skills':','.join(t['skills']),
                      'workflows':','.join(t['workflows']),'related':','.join(related),'tags':','.join([t['name'],'버전 호환성','마이그레이션'])}
            intro = (f"{t['name']} {v['name']}: {v['fact']}" if v else f"{t['name']}의 버전 계열, 주요 전환점, 호환성 확인 경로를 정리한다. {t['scope']}")
            body = [f'# {title}',intro, f'기준일 {date}. 공식 문서에 근거한 참고 지식이며 아래 점검은 수행할 검증 설계다. 실제 설치·부하 시험·운영 전환을 완료했다는 의미가 아니다. 패치와 지원 종료 상태는 대상 버전의 공식 문서에서 다시 확인한다.']
            if v:
                body += ['## 변경점과 적용 범위',v['fact'], '## 호환성 확인',v['compatibility'],
                         '## 전환 시 주의',v['risk'], '## 권장 검증 사례',
                         '\n'.join(f'{i+1}. {x}' for i,x in enumerate(v['checks']))]
            else:
                body += ['## 버전 계열별 조회','| 버전 계열 | 주요 변경점 | 문서 |\n| --- | --- | --- |\n'+'\n'.join(
                    f"| {f['name']} | {f['fact'].replace('|','/')} | [{f['name']}]({f['id']}.md) |" for f in t['families'])]
            body += ['## SNC 적용 절차','\n'.join(f'{i+1}. {x}' for i,x in enumerate(t['procedure'])),
                     '## Windows·Linux 실행 환경',t['platform'],
                     '## 결과·실패 시 인계',t['handoff'],
                     '## 관련 기술','\n'.join(f"- [{k}](../{k}/index.md)" for k in t['relatedTechnologies']),
                     '## 공식 근거와 갱신', '\n'.join('- '+s+' — '+access.get(s,{}).get('contentStatus',access.get(s,{}).get('status','NOT_AUDITED')) for s in sources),
                     'latest/stable URL은 이동할 수 있다. 실제 적용 때 버전이 고정된 문서·배포판·플러그인·잠금 파일을 함께 기록한다. 출처 HTTP 접근·응답 해시는 wiki/technology-sources.json에서 따로 확인한다. 접근 실패는 내용 검증 완료로 취급하지 않는다. 고객별 설정·상용 지원 자격은 이 문서로 확정하지 않는다.']
            path = base / ((v['id'] if v else 'index')+'.md')
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('---\n'+'\n'.join(f'{k}: {value}' for k,value in header.items())+'\n---\n\n'+'\n\n'.join(body)+'\n',encoding='utf-8')
            documents.append({'id':identity,'technology':t['id'],'family':v['name'] if v else 'catalog','path':path.relative_to(ROOT).as_posix(),'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
    save(ROOT/'wiki/technology-manifest.json', {'schemaVersion':1,'reviewedOn':date,'technologies':len(catalog['technologies']),'documents':documents})
    # The existing Markdown sync channel preserves auxiliary canonical data as well.
    # These operational records stay outside the technical Wiki graph.
    for identity, title, files in [
        ('snc-version-catalog-record','기술 버전 지식 원본·산출물 해시 기록',['technology-catalog.json','technology-manifest.json']),
        ('snc-version-source-record','기술 공식 출처 HTTP 접근·응답 해시 기록',['technology-sources.json'])]:
        text=['---',f'id: {identity}',f'title: {title}','domain: openviking',f'updated: {date}',
              'source: https://kubernetes.io/releases/','visibility: public','wiki: false','---','',f'# {title}',
              '','기술 지식의 선별 원본·출처 접근 기록을 전체 데이터 뱅크 동기화에 보존한다. HTTP 접근 성공과 사실·운영 검증은 다르다. 아래 JSON은 로컬 원본의 내용이며 각 원본 바이트 해시를 함께 기록한다.']
        for filename in files:
            file=ROOT/'wiki'/filename
            if file.exists():text += ['',f'## wiki/{filename}',f'SHA-256: {hashlib.sha256(file.read_bytes()).hexdigest()}','', '```json',file.read_text(encoding='utf-8').rstrip(),'```']
        path=ROOT/'knowledge/openviking'/(identity+'.md')
        path.write_text('\n'.join(text)+'\n',encoding='utf-8')
    return {'technologies':len(catalog['technologies']),'versionDocuments':len(documents)-len(catalog['technologies']),'documents':len(documents)}

def fetch(url):
    checked = dt.datetime.now(dt.timezone.utc).isoformat()
    try:
        req = urllib.request.Request(url,headers={'User-Agent':'SNC-Wiki-Source-Audit/1.0'})
        with urllib.request.urlopen(req,timeout=40) as res:
            data = res.read(12*1024*1024+1)
            if len(data)>12*1024*1024:raise ValueError('source exceeds 12 MiB audit limit')
            text = data.decode('utf-8',errors='replace')
            title = re.search(r'<title[^>]*>(.*?)</title>',text,re.S|re.I)
            title = html.unescape(re.sub('<[^>]+>','',title[1])).strip() if title else ''
            state = 'PDF' if data.startswith(b'%PDF') else 'HTML_DOCUMENT'
            if re.search(r'<meta[^>]+(?:http-equiv=[\"\']?refresh|content=[\"\']?[^>]*URL=)',text,re.I):state='REDIRECT_PAGE'
            if title=='SAP Help Portal | SAP Online Help' and len(data)<3000:state='JAVASCRIPT_PORTAL'
            return {'url':url,'checkedAt':checked,'status':'FETCHED','contentStatus':state,'httpStatus':res.status,'finalUrl':res.url,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'title':title, 'scope':'HTTP response audit; content may require browser/login; not factual or deployment validation'}
    except Exception as exc:
        return {'url':url,'checkedAt':checked,'status':'UNAVAILABLE','error':str(exc)[:300]}

def audit(catalog):
    urls = sorted({t['source'] for t in catalog['technologies']}|{f['source'] for t in catalog['technologies'] for f in t['families']}|{u for t in catalog['technologies'] for u in t.get('additionalSources',[])})
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        results=list(pool.map(fetch,urls))
    save(ROOT/'wiki/technology-sources.json',{'schemaVersion':1,'sources':results})
    return {'sources':len(results),'fetched':sum(x['status']=='FETCHED' for x in results),'unavailable':[x for x in results if x['status']!='FETCHED']}

def check(catalog):
    import bank
    docs=bank.scan(ROOT)['documents']; indexed={x['id']:x for x in docs}
    manifest=json.loads((ROOT/'wiki/technology-manifest.json').read_text(encoding='utf-8'))
    ids=set()
    for item in manifest['documents']:
        assert item['id'] not in ids, 'duplicate document ID'
        ids.add(item['id']);doc=indexed[item['id']]
        assert doc['sha256']==item['sha256'], 'stale rendered document'
        assert doc['wiki']=='true' and doc['sourceChecked']==catalog['reviewedOn']
        assert all(k in indexed for k in doc['related'].split(',')), 'dangling relation'
        path=ROOT/doc['path'];body=path.read_text(encoding='utf-8')
        for link in re.findall(r'\]\(([^)]+\.md)\)',body):
            assert (path.parent/link).resolve().is_file(), f'broken link {link}'
    sources=json.loads((ROOT/'wiki/technology-sources.json').read_text(encoding='utf-8')) if (ROOT/'wiki/technology-sources.json').exists() else {'sources':[]}
    return {'status':'OK','technologies':len(catalog['technologies']),'documents':len(ids),'sourceAudit':{s:sum(x['status']==s for x in sources['sources']) for s in ['FETCHED','UNAVAILABLE']}}

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('command',choices=['build','check','audit-sources']);args=parser.parse_args()
    catalog=json.loads(CATALOG.read_text(encoding='utf-8'))
    result=render(catalog) if args.command=='build' else audit(catalog) if args.command=='audit-sources' else check(catalog)
    print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8')
    main()
