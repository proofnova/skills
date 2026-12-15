import {readFile} from 'node:fs/promises';
import {dataBank,registerLicense} from './access.mjs';

try {
  if(!process.argv[2])throw new Error('사용법: npm run license:register -- <사용자 일반 라이선스 파일>');
  const result=await registerLicense(dataBank,await readFile(process.argv[2],'utf8'));
  console.log('클라이언트 사용 등록 완료',result.id);
} catch(error) {
  console.error(error.code==='EEXIST'?'이미 등록한 일반 라이선스입니다.':error.message);
  process.exitCode=1;
}
