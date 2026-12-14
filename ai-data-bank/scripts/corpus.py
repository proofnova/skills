"""Unified SNC records and explicit, source-backed graph. No model calls."""
from pathlib import Path
import hashlib
import json
import re
import uuid
from skill_source import document_path

def read(path, default=None):
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else default

def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp=path.with_name(path.name+'.'+uuid.uuid4().hex+'.tmp')
    try:
        temp.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf-8', newline='\n')
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)

def markdown(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp=path.with_name(path.name+'.'+uuid.uuid4().hex+'.tmp')
    try:
        temp.write_text(text, encoding='utf-8', newline='\n');temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)

def metadata(path):
    text = path.read_text(encoding='utf-8')
    match = re.match(r'^---\r?\n(.*?)\r?\n---', text, re.S)
    return {k.strip(): v.strip() for line in match.group(1).splitlines() if ':' in line for k,v in [line.split(':',1)]} if match else {}

def workflow_map_stages(workflow):
    if workflow['id']=='snc-common':return []
    stages=[]
    if workflow.get('requiredWorkflowId')=='snc-common':stages.append({'id':'required-common','name':'필수 공통 업무','mode':'sequential','tasks':[{'pieceId':'workflow:snc-common'}]})
    def pipelines(after):
        for p in workflow.get('pipelines',[]):
            if p['afterStageId']==after:stages.append({'id':'pipeline:'+p['id'],'name':'연결 업무','mode':'sequential','tasks':[{'pieceId':'workflow:'+p['workflowId']}]})
    pipelines('start')
    for s in workflow['stages']:
        tasks=s.get('tasks',[{'pieceId':skill} for skill in s['skills']])
        stages.append({'id':s['id'],'name':s['name'],'mode':s.get('mode','sequential'),'tasks':[{'pieceId':'workflow:'+t['workflowId'] if t.get('workflowId') else 'skill:'+t['pieceId']} for t in tasks]})
        pipelines(s['id'])
    return stages

def refresh(root, skills_root=None):
    """Import declared executable definitions; never scan unrelated directories."""
    if skills_root:
        source = Path(skills_root).resolve()
        for name in ('catalog.json','workflows.json','domains.json'):
            if name=='workflows.json' and read(root/'registry'/name,{}).get('schemaVersion')==2:
                continue  # User pipeline registrations are canonical in this bank.
            value = read(source/'config'/name)
            if value is None: raise ValueError(f'업무 정의 없음: {name}')
            write(root/'registry'/name, value)
    registry=read(root/'registry/workflows.json', {'workflows': []})
    flows = registry.get('compiledWorkflows',registry['workflows'])
    for flow in flows:
        text = f'# {flow["name"]}\n\n{flow["description"]}\n\n## 업무 단계와 스킬\n\n'
        text += '\n'.join(f'{i+1}. {s["name"]}: '+', '.join(s['skills']) for i,s in enumerate(flow['stages']))
        text += '\n\n## 원본 정의\n\n```json\n'+json.dumps(flow,ensure_ascii=False,indent=2)+'\n```\n'
        markdown(root/'workflows'/f'{flow["id"]}.md',text)
    state = read(root/'runtime/state.json',{'tasks':[],'events':[]})
    for task in state['tasks']:
        markdown(root/'runtime/records/tasks'/f'{task["id"]}.md', '# '+task['title']+'\n\n## 실제 업무 기록\n\n'+task['objective']+'\n\n## 저장한 업무·스킬·단계 상태\n\n```json\n'+json.dumps(task,ensure_ascii=False,indent=2)+'\n```\n')
    for event in state.get('events',[]):
        markdown(root/'runtime/records/history'/f'{event["id"]}.md',f'# {event["type"]} · revision {event["revision"]}\n\n실제 상태 변경 시각: {event["at"]}\n\n업무: {event["taskId"]}\n\n```json\n'+json.dumps(event,ensure_ascii=False,indent=2)+'\n```\n')
    organization=read(root/'runtime/organization.json',{})
    for key in ('employees','projects','requests','events'):
        for item in organization.get(key,[]):
            identity=item['id']
            if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,79}',identity):raise ValueError('프로젝트·직원 기록 ID 오류')
            title=item.get('name',item.get('targetName',item.get('type','지시 준비')))
            markdown(root/'runtime/records/organization'/key/(identity+'.md'),'# '+title+'\n\n프로젝트·직원 구성 또는 지시 준비 기록이다. 실제 업무 실행·고용·성과를 나타내지 않는다.\n\n```json\n'+json.dumps(item,ensure_ascii=False,indent=2)+'\n```\n')
    from knowledge_maps import refresh_wiki
    refresh_wiki(root)
    if (root/'policies/cache.json').exists():
        from cache_engine import maintain
        try:maintain(root)
        except (ValueError,OSError,KeyError,TypeError):
            if not (root/'.local/cache.lock').exists():write(root/'runtime/cache/status.json',{'backend':'BYPASS','reason':'CACHE_ERROR','automaticModelIntegration':'NOT_CONNECTED'})
    graph = build_graph(root, include_runtime=False)
    write(root/'graph/graph.json',graph)
    complete = build_graph(root,include_runtime=True)
    write(root/'runtime/graph.json',complete)
    public = inventory(root,False)
    write(root/'inventory.json',{'schemaVersion':1,'records':public})
    return {'publicRecords':len(public),'allRecords':len(inventory(root,True)),'nodes':len(complete['nodes']),'edges':len(complete['edges']), 'tasks':len(state['tasks']),'events':len(state.get('events',[])), 'employees':len(organization.get('employees',[])),'projects':len(organization.get('projects',[])),'requests':len(organization.get('requests',[]))}

def inventory(root, include_runtime=False):
    records=[]
    def add(file, rid, title, kind, domain='snc', visibility='public'):
        if not file.resolve().is_relative_to(root.resolve()) or not file.is_file(): raise ValueError('저장 범위를 벗어난 자료')
        records.append({'id':rid,'title':title,'kind':kind,'domain':domain,'path':file.relative_to(root).as_posix(),'visibility':visibility,'sha256':hashlib.sha256(file.read_bytes()).hexdigest()})
    for doc in read(root/'index.json',{'documents':[]})['documents']:
        add(root/doc['path'],doc['id'],doc['title'],'knowledge',doc['domain'])
    for skill in read(root/'registry/catalog.json',{'skills':[]})['skills']:
        relative=f"skills/{skill['id']}/SKILL.md"
        file=document_path(root,{'id':skill['id'],'kind':'skill','path':relative})
        digest=hashlib.sha256(file.read_bytes()).hexdigest()
        if digest!=skill['sha256']:raise ValueError(f"클라이언트 스킬 해시 불일치: {skill['id']}")
        records.append({'id':skill['id'],'title':skill['name'],'kind':'skill','domain':skill['domain'],
                        'path':relative,'visibility':'public','sha256':digest})
    for flow in read(root/'registry/workflows.json',{'workflows':[]})['workflows']:
        add(root/'workflows'/f'{flow["id"]}.md',flow['id'],flow['name'],'workflow',flow['domain'])
    for name in ('catalog','workflows','domains'):
        file=root/f'registry/{name}.json'
        if file.exists(): add(file,'registry-'+name,name+' 원본 정의','registry')
    if (root/'graph/graph.json').exists(): add(root/'graph/graph.json','snc-public-graph','SNC 공개 관계 그래프','graph')
    for name in ('config','index','graph'):
        file=root/f'wiki/{name}.json'
        if file.exists():add(file,'snc-wiki-'+name,'SNC Wiki '+name,'graph' if name=='graph' else 'registry')
    # Source maps and analysis evidence are local administrator records.
    if include_runtime:
        console=read(root/'runtime/console/manifest.json',{})
        if console:
            add(root/'runtime/console/manifest.json','snc-console-sessions','명령 프롬프트 세션 목록','state','snc','private')
            for session in console.get('sessions',[]):
                if not re.fullmatch(r'[a-f0-9-]{36}',session['id']):raise ValueError('명령 프롬프트 세션 ID 오류')
                add(root/'runtime/records/console'/(session['id']+'.md'),'snc-console-'+session['id'],session['title'],'conversation','snc','private')
        organization=read(root/'runtime/organization.json',{})
        if organization:
            add(root/'runtime/organization.json','snc-organization-state','프로젝트·직원·지시 준비와 전체 변경 이력','state','snc','private')
            for key,kind in [('employees','employee'),('projects','project'),('requests','command'),('events','organization-event')]:
                for item in organization.get(key,[]):
                    add(root/'runtime/records/organization'/key/(item['id']+'.md'),'snc-'+kind+'-'+item['id'],item.get('name',item.get('targetName',item.get('type','구성 이력'))),kind,'snc','private')
        for filename,rid,title in [('events.jsonl','snc-cache-events','캐시 변경 이력')]:
            file=root/'runtime/cache'/filename
            if file.exists():add(file,rid,title,'state','snc','private')
        state=read(root/'runtime/state.json',{'tasks':[],'events':[]})
        if (root/'runtime/state.json').exists(): add(root/'runtime/state.json','snc-runtime-state','업무·이력 전체 상태 원본','state','snc','private')
        if (root/'runtime/graph.json').exists(): add(root/'runtime/graph.json','snc-runtime-graph','업무·이력 포함 관계 그래프','graph','snc','private')
        for task in state['tasks']: add(root/'runtime/records/tasks'/f'{task["id"]}.md','task-'+task['id'],task['title'],'task',task['domain'],'private')
        for event in state.get('events',[]): add(root/'runtime/records/history'/f'{event["id"]}.md','event-'+event['id'],f'이력 {event["revision"]} · {event["taskId"]}','event',event['after']['domain'],'private')
    return sorted(records,key=lambda x:(x['kind'],x['id']))

def build_graph(root,include_runtime=True):
    nodes={}; edges={}
    def node(rid,label,kind,domain='snc',**kw):
        nodes[rid]={'id':rid,'label':label,'kind':kind,'domain':domain,**kw}
        return rid
    def edge(a,b,relation,basis):
        if a==b: return
        key=(a,b,relation); edges[key]={'source':a,'target':b,'relation':relation,'basis':basis}
    domains=read(root/'registry/domains.json',{'domains':[]})['domains']
    for d in domains: node('domain:'+d['id'],d['name'],'domain',d['id'])
    for did,name in [('knowledge','공통 지식'),('snc','SNC'),('openviking','OpenViking')]: node('domain:'+did,name,'domain',did)
    docs=read(root/'index.json',{'documents':[]})['documents']; skills=read(root/'registry/catalog.json',{'skills':[]})['skills']; registry=read(root/'registry/workflows.json',{'workflows':[]});flows=registry.get('compiledWorkflows',registry['workflows'])
    for skill in skills:
        sid=node('skill:'+skill['id'],skill['name'],'skill',skill['domain'],refId=skill['id'],path=f'skills/{skill["id"]}/SKILL.md',sha256=skill['sha256'],summary=skill['description'])
        edge('domain:'+skill['domain'],sid,'contains','registry/catalog.json')
    for doc in docs:
        meta=metadata(root/doc['path']); did=node('knowledge:'+doc['id'],doc['title'],'knowledge',doc['domain'],refId=doc['id'],path=doc['path'],summary=doc['summary'],sha256=doc['sha256'])
        edge('domain:'+doc['domain'],did,'contains',doc['path'])
        for source in re.findall(r'https?://[^\s;]+',doc['source']):
            source_id='source:'+hashlib.sha256(source.encode()).hexdigest()[:16]
            node(source_id,source.split('/')[2],'source',doc['domain'],url=source)
            edge(did,source_id,'cites',doc['path'])
        for key,kind,rel in [('related','knowledge','related-to'),('skills','skill','used-by'),('workflows','workflow','supports')]:
            for target in filter(None,[x.strip() for x in meta.get(key,'').split(',')]): edge(did,kind+':'+target,rel,doc['path']+' frontmatter '+key)
        for tag in filter(None,[x.strip() for x in meta.get('tags','').split(',')]):
            tid='concept:'+hashlib.sha256(tag.encode()).hexdigest()[:16]; node(tid,tag,'concept',doc['domain']); edge(did,tid,'explains',doc['path']+' frontmatter tags')
    for flow in flows:
        raw=next(w for w in registry['workflows'] if w['id']==flow['id'])
        fid=node('workflow:'+flow['id'],flow['name'],'workflow',flow['domain'],refId=flow['id'],summary=flow['description'],required=flow.get('required',False),mapStages=workflow_map_stages(raw))
        edge('domain:'+flow['domain'],fid,'contains','registry/workflows.json')
        previous=None
        for index,stage in enumerate(flow['stages']):
            sid=node('stage:'+flow['id']+':'+stage['id'],stage['name'],'stage',flow['domain'],workflowId=flow['id'],order=index+1,mode=stage.get('mode','parallel'),sourceWorkflowId=stage.get('sourceWorkflowId'),phase=stage.get('phase'))
            edge(fid,sid,'has-stage','registry/workflows.json')
            if previous: edge(previous,sid,'next','registry/workflows.json stage order')
            for skill in stage['skills']: edge(sid,'skill:'+skill,'uses-skill','registry/workflows.json')
            previous=sid
        if flow.get('requiredWorkflowId'):edge(fid,'workflow:'+flow['requiredWorkflowId'],'requires-workflow','registry/workflows.json required common core')
        for pipeline in flow.get('pipelines',[]):edge(fid,'workflow:'+pipeline['workflowId'],'includes-workflow','registry/workflows.json registered pipeline')
        for stage in raw['stages']:
            for task in stage.get('tasks',[]):
                if task.get('workflowId'):edge(fid,'workflow:'+task['workflowId'],'includes-workflow','registry/workflows.json registered stage workflow')
    if include_runtime:
        organization=read(root/'runtime/organization.json',{})
        for employee in organization.get('employees',[]):
            eid=node('employee:'+employee['id'],employee['name'],'employee',refId=employee['id'],summary=employee['role'])
            for stage in employee['stages']:
                for assignment in stage['tasks']:edge(eid,'workflow:'+assignment['workflowId'],'assigned-workflow','runtime/organization.json · '+stage['name'])
        for project in organization.get('projects',[]):
            pid=node('project:'+project['id'],project['name'],'project',refId=project['id'],summary=project['description'])
            for stage in project['stages']:
                for assignment in stage['tasks']:edge(pid,'employee:'+assignment['employeeId'],'assigns-employee','runtime/organization.json · '+stage['name'])
        for request in organization.get('requests',[]):
            rid=node('command:'+request['id'],request['targetName'],'command',refId=request['id'],status='NOT_STARTED')
            target=request['kind']+':'+request['targetId']
            if target in nodes:edge(rid,target,'prepares-handoff','runtime/organization.json source snapshot · '+request['sourceSha256'])
        state=read(root/'runtime/state.json',{'tasks':[],'events':[]})
        for task in state['tasks']:
            tid=node('task:'+task['id'],task['title'],'task',task['domain'],refId=task['id'],revision=task['revision'])
            if 'workflow:'+task['workflowId'] in nodes:edge(tid,'workflow:'+task['workflowId'],'instantiates','runtime/state.json workflowSnapshot')
            previous=None
            for stage in task['stages']:
                sid=node('task-stage:'+task['id']+':'+stage['id'],stage['name'],'task-stage',task['domain'],taskId=task['id'],status=stage['status'])
                edge(tid,sid,'has-stage','runtime/state.json')
                if previous: edge(previous,sid,'next','saved stage order')
                for skill in stage.get('skills',[]): edge(sid,'skill:'+skill,'uses-skill','saved workflow snapshot')
                previous=sid
        for event in state.get('events',[]):
            eid=node('event:'+event['id'],f'변경 #{event["revision"]}','event',event['after']['domain'],refId=event['id'],taskId=event['taskId'],at=event['at'])
            edge(eid,'task:'+event['taskId'],'revision-of','runtime/state.json immutable event snapshot')
    missing=[e for e in edges.values() if e['source'] not in nodes or e['target'] not in nodes]
    if missing: raise ValueError('그래프에 존재하지 않는 연결 대상: '+json.dumps(missing[:2],ensure_ascii=False))
    return {'schemaVersion':1,'origin':'explicit-record-relations','includesRuntime':include_runtime,'nodes':list(nodes.values()),'edges':list(edges.values())}
