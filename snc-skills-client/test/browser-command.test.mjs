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

test('browser tasks and tests go to the browser agent; its JSON actions are read from chat or responses text', async () => {
  const {needsBrowserAgent,browserStartUrl} = await import('../web/browser-command.mjs');
  const {parseAction,describeAction} = await import('../browser-agent.mjs');
  for (const text of ['네이버에서 테스트 검색하고 첫 번째 결과 클릭해줘','로그인 화면 E2E 테스트 해줘','브라우저에서 https://example.com 열고 제목 확인해줘'])
    assert.equal(needsBrowserAgent(text),true,text);
  for (const text of ['E2E 테스트 코드 작성해줘','네이버 검색 API 연동 코드 짜줘','로그인 화면 버그 고쳐줘','playwright 테스트 스크립트 만들어줘',
      '회원가입 기능의 테스트 시나리오를 설계해줘','로그인 화면 테스트 케이스 정리해줘','E2E 테스트 계획 세워줘','결제 페이지 검증 체크리스트 만들어줘'])
    assert.equal(needsBrowserAgent(text),false,text);
  assert.equal(browserStartUrl('브라우저에서 https://example.com/a 열고 확인해줘'),'https://example.com/a');
  assert.equal(browserStartUrl('네이버에서 날씨 찾아줘'),'https://www.naver.com/');
  const click = parseAction('```json\n{"action":"click","id":3,"thought":"검색 버튼"}\n```');
  assert.equal(click.action,'click'); assert.equal(click.id,3); assert.equal(click.thought,'검색 버튼');
  // Reasoning, prose and other field names from real models.
  assert.equal(parseAction('<think>{maybe} click</think>\n{"action":"click","id":4}').id,4);
  const fill = parseAction('다음 동작: {"action":"fill","element":"2","value":"테스트","submit":true}');
  assert.equal(fill.action,'type'); assert.equal(fill.id,2); assert.equal(fill.text,'테스트');
  assert.equal(parseAction('{"type":"goto","url":"https://example.com"}').url,'https://example.com');
  assert.equal(parseAction('{"action":"finish","result":"pass","message":"ok"}').summary,'ok');
  assert.equal(needsBrowserAgent('로그인 페이지 테스트해줘'),true);
  assert.equal(needsBrowserAgent('로그인 화면 버그 고쳐줘'),false);
  assert.equal(parseAction('클릭하겠습니다 {"action":"type","id":2,"text":"테스트","submit":true}').text,'테스트');
  assert.equal(parseAction('{"action":"fly"}'),null);
  assert.equal(describeAction({action:'type',id:2,text:'테스트',submit:true}),'입력 · 2번 요소에 "테스트" 후 Enter');
});

test('several sites in one instruction each get their own search; "다음" is Daum only as a site', async () => {
  const {parseBrowserCommands} = await import('../web/browser-command.mjs');
  const pairs = text => parseBrowserCommands(text)?.map(item => item.site + ':' + (item.query ?? ''));
  assert.deepEqual(pairs('네이버, 다음 켜두고 네이버는 test1, 다음은 test2 검색해줘'), ['네이버:test1','다음:test2']);
  assert.deepEqual(pairs('네이버에서 날씨, 구글에서 weather 검색해줘'), ['네이버:날씨','구글:weather']);
  assert.deepEqual(pairs('네이버랑 다음 열어줘'), ['네이버:','다음:']);
  assert.deepEqual(pairs('다음에서 뉴스 검색해줘'), ['다음:뉴스']);
  assert.deepEqual(pairs('네이버에 테스트라고 검색해줘'), ['네이버:테스트']);
  for (const text of ['다음 단계 검색해줘','다음에 검색해줘','네이버 검색 API 연동 코드 짜줘','결제 모듈, 로그인 테스트 계획 세워줘'])
    assert.equal(parseBrowserCommands(text), null, text);
  // The whole rest of a compound sentence is never used as one search word.
  assert.equal(parseBrowserCommand('네이버, 다음 켜두고 네이버는 test1 검색해줘'), null);
});

test('searching or finding on a named site goes to the browser, even a site without a known address', async () => {
  const {needsBrowserAgent, parseBrowserCommands} = await import('../web/browser-command.mjs');
  for (const text of ['위키백과에서 서울 검색해서 첫 문단 알려줘', '쿠팡에서 노트북 찾아줘'])
    assert.equal(needsBrowserAgent(text), true, text);
  for (const text of ['로그 파일에서 에러 찾아줘', 'src에서 TODO 찾아줘', '결제 모듈에서 버그 찾아서 고쳐줘', '문서에서 오타 찾아줘'])
    assert.equal(needsBrowserAgent(text), false, text);
  assert.deepEqual(parseBrowserCommands('위키백과에서 서울 검색해줘'),
    [{url: 'https://ko.wikipedia.org/w/index.php?search=%EC%84%9C%EC%9A%B8', site: '위키백과', query: '서울'}]);
});


test('a one-line browser block from an answer is a browser step with its instruction', async () => {
  const {codeBlocks} = await import('../web/file-proposals.mjs');
  assert.deepEqual(codeBlocks('```browser 쿠팡에서 노트북 검색해줘```'), [{info: 'browser', name: null, remove: false, content: '쿠팡에서 노트북 검색해줘\n'}]);
  assert.equal(codeBlocks('```browser\n네이버 열어줘\n```')[0].content, '네이버 열어줘\n');
  assert.equal(codeBlocks('```delete path=a.txt```')[0].remove, true);
});
