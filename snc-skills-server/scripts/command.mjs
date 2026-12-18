import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readJson} from './model.mjs';
import {targetPlan,validateOrganization} from '../src/organization-model.mjs';
import {ensureLocalIndex} from './local-index.mjs';
const args=process.argv.slice(2),values={};
try{
  if(args.includes('--help')){console.log('node scripts/command.mjs --prompt "프로젝트 이름: 요청"\n또는 --type project|employee|workflow --target ID --request "원문" [--bank 경로]\n로컬 검색 색인을 갱신하고 현재 등록된 대상의 지시 준비 JSON을 출력합니다.');process.exit(0);}
  for(let i=0;i<args.length;i+=2){if(!['--prompt','--type','--target','--request','--bank'].includes(args[i])||!args[i+1])throw new Error('사용법: --prompt "프로젝트 이름: 요청" 또는 --type project|employee|workflow --target ID --request "원문"');values[args[i]]=args[i+1];}
  if(!values['--prompt']&&(!values['--type']||!values['--target']||!values['--request']))throw new Error('대상과 요청을 입력하세요. --help로 사용법을 확인할 수 있습니다.');
  const bank=path.resolve(values['--bank']||process.env.SNC_DATA_BANK||path.join(path.dirname(fileURLToPath(import.meta.url)),'../../ai-data-bank'));
  console.error('[SNC] 로컬 검색 색인을 갱신합니다…');
  const localIndex=await ensureLocalIndex({bank});
  const organization=await readJson(path.join(bank,'runtime/organization.json'),null);if(!organization)throw new Error('프로젝트·직원 구성을 먼저 대시보드에서 등록하세요.');
  const definitions=await readJson(path.join(bank,'registry/workflows.json'));validateOrganization(organization,definitions.workflows);
  const prepared=targetPlan({...organization,workflows:definitions.workflows},values['--prompt']?{prompt:values['--prompt']}:{kind:values['--type'],targetId:values['--target'],request:values['--request']});
  console.log(JSON.stringify({localIndex,organizationRevision:organization.revision,workflowRevision:definitions.revision,...prepared},null,2));
}catch(error){console.error(error.message);process.exitCode=1;}
