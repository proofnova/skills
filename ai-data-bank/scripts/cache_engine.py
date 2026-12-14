"""SNC exact response and derived-map cache. No model, Redis or network calls."""
from pathlib import Path
import argparse
import datetime as dt
import hashlib
import json
import re
import sys
import time
import bank

IDENTITY_FIELDS={'account','user','namespace','model','modelRevision','systemPromptHash','toolSchemaHash','corpusVersion','indexVersion','embeddingModel','embeddingDimension','embeddingVersion','locale','safetyPolicyVersion','outputSchemaHash','generationParameters'}
BYPASS_FLAGS={'personalized','requiresFreshness','sideEffects','safetyCritical','creative','containsSecrets'}

def policy(root):
    value=bank.load(root/'policies/cache.json')
    if not value or value.get('policyVersion')!='snc-cache-v1':raise ValueError('SNC cache policy is missing or unsupported.')
    if not IDENTITY_FIELDS.issubset(value['response']['requiredIdentity']) or not BYPASS_FLAGS.issubset(value['response']['bypassFlags']):raise ValueError('Required cache isolation or bypass fields were removed.')
    if value['response']['ttlSeconds']!=3*86400 or value['response']['extendOnHit'] is not False or value['response']['semantic']['enabled'] is not False:raise ValueError('Unsupported response lifecycle or unevaluated semantic mode.')
    if value['wiki']['indexRefreshSeconds']!=7*86400 or value['wiki']['sourceReviewSeconds']!=7*86400 or value['derivedMaps']['idleSeconds']!=7*86400 or value['derivedMaps']['deleteCanonical'] is not False:raise ValueError('Unsupported source retention policy.')
    return value

def sha(value):return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False).encode()).hexdigest()

def identity(request,p):
    current=request.get('identity',{})
    if not isinstance(current,dict) or any(k not in current or current[k] is None or current[k]=='' for k in p['response']['requiredIdentity']):raise ValueError('Complete cache identity is required.')
    if not isinstance(current['generationParameters'],dict) or type(current['embeddingDimension']) is not int or current['embeddingDimension']<0:raise ValueError('Invalid cache model identity.')
    for key in p['response']['requiredIdentity']:
        if key not in ('generationParameters','embeddingDimension') and (not isinstance(current[key],str) or len(current[key])>1024):raise ValueError('Cache identity fields must be bounded strings.')
    for key in ('systemPromptHash','toolSchemaHash','outputSchemaHash'):
        if not re.fullmatch(r'[a-f0-9]{64}',current[key]):raise ValueError('Cache schema/prompt hashes must be SHA-256 hex.')
    allowed={'temperature','top_p','top_k','max_tokens','max_output_tokens','seed','stop','frequency_penalty','presence_penalty','reasoning_effort','verbosity'}
    if set(current['generationParameters'])-allowed:raise ValueError('Unsupported generation parameter; bypass cache for this request.')
    return {**{k:current[k] for k in p['response']['requiredIdentity']},'cachePolicyVersion':p['policyVersion']}

def cacheability(request,p):
    if not isinstance(request,dict):raise ValueError('Cache request must be an object.')
    flags=request.get('flags',{})
    if not isinstance(flags,dict):raise ValueError('Invalid cacheability flags.')
    if any(flags.get(flag,False) is not False for flag in p['response']['bypassFlags']):return 'WORKLOAD_BYPASS'
    if request.get('cacheable') is not True:return 'NOT_DECLARED_REUSABLE'
    if not isinstance(request.get('prompt'),str) or not request['prompt'].strip():raise ValueError('Prompt is required for exact cache lookup.')
    return None

def save_changed(path,value):
    if bank.load(path)!=value:bank.save(path,value)

def publish_policy(root,p):
    """Publish the exact policy through the bank's existing knowledge channel."""
    file=root/'knowledge/openviking/cache-policy.md'
    if not file.exists():return False
    if file.is_symlink() or not file.resolve().is_relative_to(root.resolve()):raise ValueError('Policy document escaped the bank.')
    original=file.read_text(encoding='utf-8')
    start='<!-- snc-cache-policy:begin -->';end='<!-- snc-cache-policy:end -->'
    policy_file=root/'policies/cache.json';digest=hashlib.sha256(policy_file.read_bytes()).hexdigest()
    block=start+'\n\n## 정책 원본 스냅샷\n\n원본: policies/cache.json · SHA-256: '+digest+'\n\n```json\n'+json.dumps(p,ensure_ascii=False,indent=2)+'\n```\n\n'+end
    text=re.sub(re.escape(start)+r'.*?'+re.escape(end),lambda _:block,original,flags=re.S) if start in original and end in original else original.rstrip()+'\n\n'+block+'\n'
    if text==original:return False
    temporary=file.with_name(file.name+'.cache.tmp');temporary.write_text(text,encoding='utf-8',newline='\n');temporary.replace(file)
    bank.save(root/'index.json',bank.scan(root))
    return True

def event(root,kind,key,reason):
    path=root/'runtime/cache/events.jsonl';path.parent.mkdir(parents=True,exist_ok=True)
    with path.open('a',encoding='utf-8',newline='\n') as stream:stream.write(json.dumps({'at':dt.datetime.now(dt.timezone.utc).isoformat(),'type':kind,'key':key,'reason':reason},ensure_ascii=False)+'\n')

def request_key(request,p):return sha({'identity':identity(request,p),'promptHash':sha(request['prompt'])})

def safe_entries(root,folder):
    base=cache_folder(root,folder)
    if not base.exists():return []
    files=[]
    for path in base.glob('*.json'):
        if path.is_symlink() or not path.resolve().is_relative_to(base):raise ValueError('Cache links are not allowed.')
        files.append(path)
    return files

def cache_folder(root,folder):
    if folder not in ('responses','derived'):raise ValueError('Unknown cache folder.')
    base=root/'runtime/cache'/folder
    for path in (root/'runtime',root/'runtime/cache',base):
        if path.is_symlink() or getattr(path,'is_junction',lambda:False)():raise ValueError('Cache directory links are not allowed.')
    if not base.resolve().is_relative_to(root.resolve()):raise ValueError('Cache path escaped the data bank.')
    return base

def put(root,request,clock=time.time):
    p=policy(root);reason=cacheability(request,p)
    if reason:return {'status':'BYPASS','reason':reason}
    key=request_key(request,p)
    if request.get('validated') is not True or not isinstance(request.get('validation'),dict) or not request['validation'].get('evidence'):raise ValueError('Only validated responses with evidence may be cached.')
    if 'response' not in request:raise ValueError('Response is required.')
    if len(json.dumps(request,ensure_ascii=False).encode())>1024*1024:raise ValueError('Cache input exceeds 1 MiB.')
    now=clock();entry={'schemaVersion':1,'key':key,'identity':identity(request,p),'createdAt':now,'lastAccessAt':now,'expiresAt':now+p['response']['ttlSeconds'],'promptHash':sha(request['prompt']),'response':request['response'],'responseHash':sha(request['response']),'validation':request['validation'],'hits':0}
    with bank.lock(root,'cache'):
        bank.save(cache_folder(root,'responses')/f'{key}.json',entry);event(root,'cache.add',key,'VALIDATED_EXACT_RESPONSE')
    return {'status':'STORED','key':key,'expiresAt':entry['expiresAt'],'mode':'LOCAL_EXACT'}

def _get(root,request,clock=time.time):
    p=policy(root);reason=cacheability(request,p)
    if reason:return {'status':'BYPASS','reason':reason}
    key=request_key(request,p)
    with bank.lock(root,'cache'):
        path=cache_folder(root,'responses')/f'{key}.json'
        if path.is_symlink():raise ValueError('Cache links are not allowed.')
        entry=bank.load(path)
        if not entry:event(root,'cache.miss',key,'EXACT_MISS');return {'status':'MISS','reason':'EXACT_MISS'}
        if clock()>=entry['expiresAt']:
            path.unlink();event(root,'cache.evict',key,'TTL_EXPIRED');return {'status':'MISS','reason':'TTL_EXPIRED'}
        if entry.get('identity')!=identity(request,p) or entry.get('promptHash')!=sha(request['prompt']) or entry.get('responseHash')!=sha(entry['response']):
            path.unlink();event(root,'cache.invalidate',key,'INTEGRITY_OR_IDENTITY');return {'status':'MISS','reason':'INTEGRITY_OR_IDENTITY'}
        # A cache hit never extends the absolute three-day expiry.
        entry['hits']+=1;entry['lastAccessAt']=clock();bank.save(path,entry);event(root,'cache.hit',key,'EXACT_IDENTITY_MATCH')
        return {'status':'HIT','key':key,'response':entry['response'],'expiresAt':entry['expiresAt'],'validation':entry['validation'],'requiresCurrentValidation':True,'mode':'LOCAL_EXACT'}

def get(root,request,clock=time.time):
    try:return _get(root,request,clock)
    except (OSError,ValueError,KeyError,TypeError):return {'status':'BYPASS','reason':'CACHE_ERROR'}

def invalidate(root,namespace,reason):
    if not namespace or not reason:raise ValueError('Namespace and reason are required.')
    removed=0
    with bank.lock(root,'cache'):
        for file in safe_entries(root,'responses'):
            entry=bank.load(file)
            if entry.get('identity',{}).get('namespace')==namespace:file.unlink();removed+=1;event(root,'cache.invalidate',entry['key'],reason)
    return {'status':'INVALIDATED','entries':removed}

def derive(root,source,clock=time.time):
    if source not in ('graft','graphify'):raise ValueError('Only Graft and Graphify have derived map caches.')
    from knowledge_maps import state,safe_path
    meta=state(root)['sources'].get(source)
    if not meta:return {'status':'NOT_CONFIGURED','source':source}
    file=safe_path(root,meta['path']);data=file.read_bytes()
    if hashlib.sha256(data).hexdigest()!=meta['sha256']:raise ValueError('Canonical map hash mismatch.')
    cache={'source':source,'revision':meta['revision'],'sha256':meta['sha256'],'lastAccessAt':clock(),'graph':json.loads(data)}
    with bank.lock(root,'cache'):bank.save(cache_folder(root,'derived')/f'{source}.json',cache)
    return {'status':'CACHED','source':source,'revision':meta['revision']}

def maintain(root,clock=time.time):
    p=policy(root);now=clock();expired=0;idle=0
    with bank.lock(root,'cache'):
        publish_policy(root,p)
        for file in safe_entries(root,'responses'):
            entry=bank.load(file)
            if now>=entry['expiresAt']:file.unlink();expired+=1;event(root,'cache.evict',entry['key'],'TTL_EXPIRED')
        map_state=bank.load(root/'knowledge-maps/state.json',{'sources':{}})
        for file in safe_entries(root,'derived'):
            entry=bank.load(file);current=map_state['sources'].get(entry['source'],{})
            reason='IDLE_7_DAYS' if now-entry['lastAccessAt']>=p['derivedMaps']['idleSeconds'] else 'SOURCE_VERSION_CHANGED' if current.get('sha256')!=entry['sha256'] else None
            if reason:file.unlink();idle+=1;event(root,'map-cache.evict',entry['source'],reason)
        wiki_refreshed=False;wiki_file=root/'wiki/index.json'
        if (root/'wiki/config.json').exists() and (not wiki_file.exists() or now-wiki_file.stat().st_mtime>=p['wiki']['indexRefreshSeconds']):
            from knowledge_maps import refresh_wiki
            bank.save(root/'index.json',bank.scan(root));refresh_wiki(root);wiki_refreshed=True
        wiki=bank.load(wiki_file,{'documents':[]});due=[]
        for doc in wiki['documents']:
            try:updated=dt.datetime.fromisoformat(doc['updated']).replace(tzinfo=dt.timezone.utc).timestamp()
            except (ValueError,KeyError):due.append(doc['id']);continue
            if now-updated>=p['wiki']['sourceReviewSeconds']:due.append(doc['id'])
        status={'policyVersion':p['policyVersion'],'backend':'LOCAL_EXACT_READY','automaticModelIntegration':'NOT_CONNECTED','semantic':'DISABLED_UNTIL_EVALUATED','responseTtlDays':3,'extendOnHit':False,'wikiReviewDays':7,'wikiReviewDue':due,'derivedMapIdleDays':7,'canonicalMapsPreserved':True,'entries':len(safe_entries(root,'responses')),'derivedCaches':len(safe_entries(root,'derived'))}
        save_changed(root/'runtime/cache/status.json',status)
    return {**status,'expiredThisRun':expired,'derivedEvictedThisRun':idle,'wikiIndexRefreshedThisRun':wiki_refreshed}

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--bank-root',type=Path,default=bank.ROOT)
    parser.add_argument('--admin-license',type=Path)
    sub=parser.add_subparsers(dest='cmd',required=True)
    for name in ('get','put'):
        command=sub.add_parser(name);command.add_argument('--file',type=Path,required=True)
    sub.add_parser('maintain');sub.add_parser('status')
    command=sub.add_parser('derive');command.add_argument('--source',choices=['graft','graphify'],required=True)
    command=sub.add_parser('invalidate');command.add_argument('--namespace',required=True);command.add_argument('--reason',required=True)
    args=parser.parse_args();root=args.bank_root.resolve()
    if args.cmd in ('get','put'):
        if args.file.stat().st_size>1024*1024:raise ValueError('Cache input exceeds 1 MiB.')
        request=json.loads(args.file.read_text(encoding='utf-8'));result=(get if args.cmd=='get' else put)(root,request)
    elif args.cmd=='invalidate':result=invalidate(root,args.namespace,args.reason)
    elif args.cmd=='derive':
        from knowledge_maps import require_admin
        require_admin(args.admin_license)
        result=derive(root,args.source)
    else:result=maintain(root)
    print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8')
    try:main()
    except (ValueError,OSError,KeyError,TypeError) as error:print(json.dumps({'status':'ERROR','message':str(error)},ensure_ascii=False));sys.exit(1)
