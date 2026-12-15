"""Operator CLI for publishing private analyses to the SNC data bank."""
from pathlib import Path
import argparse
import json
import sys
import uuid
import bank
import knowledge_maps as maps
from project_map_scan import analyze as extract


def analyze(root,project):
    graphs,summary=extract(root,project)
    result={}
    for source,graph in graphs.items():
        result[source]=maps.normalize(graph,source)
        result[source]['engine']=graph['engine']
    return result,summary


def run(root,bank_root,project,expected=None):
    before=maps.state(bank_root)
    expected=expected if expected is not None else {s:before['sources'].get(s,{}).get('revision',0) for s in ('graft','graphify')}
    graphs,summary=analyze(root,project)
    analysis_id=str(uuid.uuid4());relative='runtime/analysis/'+analysis_id+'.json'
    record={'id':analysis_id,'at':maps.now(),'project':project,'projectRoot':str(root.resolve()),'path':relative,'status':'PARTIAL' if summary['skipped'] else 'READY','summary':summary,'engine':graphs['graft']['engine']}
    bank.save(bank_root/relative,record)
    published=maps.commit_maps(bank_root,graphs,project,expected,record)
    record['mapVersions']=published
    bank.save(bank_root/relative,record)
    return {'status':record['status'],'analysis':record,'published':published}

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--root',type=Path,required=True);parser.add_argument('--bank-root',type=Path,default=bank.ROOT);parser.add_argument('--project',default='SNC');parser.add_argument('--expected',help='JSON source revisions')
    parser.add_argument('--admin-license',type=Path)
    args=parser.parse_args()
    maps.require_admin(args.admin_license)
    if not args.project.strip() or len(args.project)>160:raise ValueError('프로젝트 이름을 확인하세요.')
    print(json.dumps(run(args.root,args.bank_root.resolve(),args.project,json.loads(args.expected) if args.expected else None),ensure_ascii=False))

if __name__=='__main__':
    if hasattr(sys.stdout,'reconfigure'):sys.stdout.reconfigure(encoding='utf-8')
    try:main()
    except (ValueError,OSError,KeyError) as e:print(json.dumps({'status':'ERROR','message':str(e)},ensure_ascii=False));sys.exit(1)
