import assert from 'node:assert/strict';
import {test} from 'node:test';
import {describeBrowserCommand,parseBrowserCommand} from '../web/browser-command.mjs';

test('browser instructions open or search a site; work instructions that mention a site stay with the model', () => {
  assert.deepEqual(parseBrowserCommand('네이버에 테스트라고 검색해줘'),
    {url:'https://search.naver.com/search.naver?query=%ED%85%8C%EC%8A%A4%ED%8A%B8',site:'네이버',query:'테스트'});
  assert.equal(parseBrowserCommand('테스트를 네이버에서 검색해줘').query,'테스트');
  assert.equal(parseBrowserCommand('네이버에서 "오늘 날씨" 검색해 줘').query,'오늘 날씨');
  assert.equal(parseBrowserCommand('search playwright on google').url,'https://www.google.com/search?q=playwright');
  assert.deepEqual(parseBrowserCommand('네이버 열어줘'),{url:'https://www.naver.com/',site:'네이버'});
  assert.equal(parseBrowserCommand('www.example.com 열어줘').url,'https://www.example.com/');
  for (const text of ['네이버 검색 API 연동 코드 짜줘','네이버 로그인 기능 테스트해줘','다음 단계 검색해줘','결제 모듈 검색 기능 만들어줘','로그인 화면 버그 고쳐줘'])
    assert.equal(parseBrowserCommand(text),null,text);
  assert.match(describeBrowserCommand(parseBrowserCommand('네이버에 테스트 검색')),/네이버에서 '테스트'/u);
});

test('E2E instructions open the work browser; its address is recorded for the Playwright fixture', async () => {
  const {needsWorkBrowser} = await import('../web/browser-command.mjs');
  assert.deepEqual(parseBrowserCommand('E2E 브라우저 열어줘'),{url:null,site:'작업 브라우저'});
  assert.equal(needsWorkBrowser('로그인 화면 E2E 테스트 작성해줘'),true);
  assert.equal(needsWorkBrowser('playwright로 결제 흐름 검증해줘'),true);
  assert.equal(needsWorkBrowser('로그인 화면 버그 고쳐줘'),false);
  const {mkdtemp,rm} = await import('node:fs/promises');
  const os = await import('node:os'), path = await import('node:path');
  const {readEndpoint,writeEndpoint} = await import('../browser-endpoint.mjs');
  const directory = await mkdtemp(path.join(os.tmpdir(),'snc-cdp-'));
  try {
    const file = path.join(directory,'state','browser-cdp.json');
    assert.equal(await readEndpoint(file),null);
    await writeEndpoint('http://127.0.0.1:9333',file);
    assert.equal(await readEndpoint(file),'http://127.0.0.1:9333');
    await writeEndpoint(null,file);
    assert.equal(await readEndpoint(file),null);
  } finally { await rm(directory,{recursive:true,force:true}); }
});
