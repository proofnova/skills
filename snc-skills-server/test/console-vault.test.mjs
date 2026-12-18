import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createLocalVault} from '../scripts/local-provider.mjs';
test('실제 Windows DPAPI 또는 Linux 프로세스 전용 키 보관은 평문 참조를 반환하지 않는다',async()=>{
  const vault=createLocalVault(),synthetic='synthetic-snc-vault-'+randomUUID();
  const reference=await vault.seal(synthetic);assert.notEqual(reference,synthetic);assert(!reference.includes(synthetic));
  assert.equal(await vault.open(reference),synthetic);
  assert.equal(vault.persistent,process.platform==='win32');
  if(process.platform==='win32')assert.equal(await createLocalVault().open(reference),synthetic);
  else{assert.equal(await createLocalVault().open(reference),'');vault.clear();assert.equal(await vault.open(reference),'');}
});
