// One-line browser instructions in the command prompt ("네이버 열어줘", "네이버에 테스트라고 검색해줘").
// They open or search in the work browser directly instead of going to the model, which has no browser tools.
const sites = [
  {names:['네이버','naver'], label:'네이버', home:'https://www.naver.com/', search:'https://search.naver.com/search.naver?query='},
  {names:['구글','google'], label:'구글', home:'https://www.google.com/', search:'https://www.google.com/search?q='},
  {names:['유튜브','youtube'], label:'유튜브', home:'https://www.youtube.com/', search:'https://www.youtube.com/results?search_query='},
  {names:['daum'], label:'다음', home:'https://www.daum.net/', search:'https://search.daum.net/search?q='},
  {names:['빙','bing'], label:'Bing', home:'https://www.bing.com/', search:'https://www.bing.com/search?q='},
  {names:['위키백과','위키피디아','wikipedia'], label:'위키백과', home:'https://ko.wikipedia.org/', search:'https://ko.wikipedia.org/w/index.php?search='},
];
const siteNames = sites.flatMap(site=>site.names).sort((a,b)=>b.length-a.length).map(name=>name.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&')).join('|');
const please = String.raw`(?:\s*(?:해\s*줘|해\s*주세요|해\s*줄래|해\s*봐|해|하기|좀|줘|주세요|봐))?\s*[.!?~]*\s*$`;
const objectParticle = String.raw`(?:\s*(?:이라고|라고|라는\s*걸|을|를))?`;
const siteFirst = new RegExp(String.raw`^\s*(${siteNames})\s*(?:에서|에|으로|로)?\s+(.+?)${objectParticle}\s*검색${please}`,'iu');
const queryFirst = new RegExp(String.raw`^\s*(.+?)${objectParticle}\s*(${siteNames})\s*(?:에서|에|으로|로)\s*검색${please}`,'iu');
const english = new RegExp(String.raw`^\s*search\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+(${siteNames})\s*[.!]*\s*$`,'iu');
const openSite = new RegExp(String.raw`^\s*(?:open\s+)?(${siteNames})\s*(?:홈페이지|사이트|메인|화면)?\s*(?:을|를|에)?\s*(?:(?:열어|켜|접속해|들어가)(?:\s*(?:줘|주세요|봐|줄래))?)?\s*[.!?~]*\s*$`,'iu');
const openAddress = /^\s*(?:open\s+)?((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d{2,5})?(?:\/\S*)?)\s*(?:을|를|에|으로|로)?\s*(?:열어|켜|접속해|들어가)(?:\s*(?:줘|주세요|봐|줄래))?\s*[.!?~]*\s*$/iu;

const siteOf = name => name === '다음' ? sites.find(site=>site.label === '다음') : sites.find(site=>site.names.includes(name.toLowerCase()));
const cleanQuery = text => text.trim().replace(/^["'“‘「『](.*)["'”’」』]$/u,'$1').trim();
// A search word never holds another instruction: no separators, other sites or "open" verbs.
const plausibleQuery = query => query && query.length <= 200 && !/[,，;]|켜\s*두고|열어\s*두고|띄워\s*두고|열고|켜고/u.test(query) &&
  !new RegExp(String.raw`(?:^|\s)(?:${siteNames}|다음)(?:은|는|에서는|에서|에는|에|으로|로)?\s`,'iu').test(query+' ');
// "다음" (Daum) is also the everyday word "next": it counts as the site only with a particle (다음은, 다음에서)
// or as an item in a list of sites.
const daumSearch = new RegExp(String.raw`^\s*다음\s*(?:에서는|에서|에는|은|는|에)\s+(.+?)${objectParticle}\s*검색${please}`,'u');

const openWorkBrowser = /^\s*(?:e2e|E2E|테스트|작업|에이전트)\s*(?:용\s*)?브라우저\s*(?:을|를)?\s*(?:열어|켜|띄워|준비해|연결해)(?:\s*(?:줘|주세요|봐|줄래))?\s*[.!?~]*\s*$/iu;
// Instructions about E2E or browser tests: the work browser is opened so the test run connects to it.
export const needsWorkBrowser = text => typeof text === 'string' &&
  /(?:\be2e\b|playwright|플레이라이트|브라우저\s*테스트|화면\s*테스트|ui\s*테스트|엔드\s*투\s*엔드)/iu.test(text);

// A task or test to carry out in the browser (the model drives it step by step), as opposed to a plain
// open/search instruction or work that only mentions a site.
const browserVerbs = /(클릭|눌러|입력|로그인|회원\s*가입|검색해\s*보고|들어가서|이동해서|열어서|확인해|테스트|검증|찾아\s*줘|찾아봐|따라가|작성해\s*보고|제출)/u;
export function needsBrowserAgent(text) {
  if (typeof text !== 'string' || text.length > 4000) return false;
  if (/브라우저\s*(?:에서|로|를\s*(?:써서|이용해))/u.test(text)) return true;
  // Designing, planning or documenting (test scenarios, cases, a plan, a summary) is written work, not browsing.
  const writes = /(?:API|코드|연동|구현|개발|수정|고쳐|만들어|작성|스크립트|설계|시나리오|계획|케이스|정리|문서|체크리스트|표로|목록|설명|요약|분석|방안|전략|리뷰|명세)/iu.test(text);
  if (needsWorkBrowser(text) && !writes && !/(?:코드|스크립트|파일|spec|테스트\s*코드)\s*(?:를|을)?\s*(?:작성|만들|짜)/iu.test(text)) return true;
  const mentionsPage = new RegExp(String.raw`(?:https?:\/\/|www\.|(?:^|\s)(?:${siteNames})(?:에서|에|으로|로|\s))`,'iu').test(text);
  if (mentionsPage && browserVerbs.test(text) && !writes) return true;
  // Searching or finding something on a named site, known or not ("쿠팡에서 노트북 찾아줘", "위키백과에서 서울 검색해서
  //첫 문단 알려줘"): the browser does it, not a written answer. Files, folders, code or logs are not sites.
  const place = /(?:^|\s)([가-힣A-Za-z0-9.-]{2,20})(?:에서|에)\s+.{1,80}?(?:검색|찾아)/u.exec(text)?.[1];
  if (place && !/^(?:src|lib|app|apps|test|tests|spec|docs?|config|scripts?|components?|pages?|api|server|client|packages?|public|assets?|e2e)$/iu.test(place) && !writes &&
      !/(?:파일|폴더|코드|소스|로그|문서|작업\s*폴더|저장소|\.[A-Za-z]{1,5}(?=$|[\s,.은는을를이가에의]))/u.test(text)) return true;
  // Checking a page or screen in use: "로그인 페이지 테스트해줘", "로그인 버튼 눌러서 확인해줘".
  return /(?:화면|페이지|사이트|웹\s*사이트|버튼|링크|로그인|회원\s*가입|입력\s*폼|입력란|메뉴)/u.test(text) &&
    /(?:테스트|검증|확인해|눌러|클릭|입력해\s*보|들어가\s*보|열어\s*보)/u.test(text) && !writes;
}

/** The page a browser task starts from: an address or a known site in the text, or null for the current page. */
export function browserStartUrl(text) {
  const address = /(https?:\/\/[^\s"'<>]+|www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s"'<>]*)?)/iu.exec(text ?? '')?.[1];
  if (address) { try { return new URL(/^https?:/iu.test(address) ? address : 'https://'+address).href; } catch {} }
  const name = new RegExp(String.raw`(${siteNames})`,'iu').exec(text ?? '')?.[1];
  return name ? siteOf(name).home : null;
}

/** Returns {url, site, query?} for a browser instruction ({url:null} to only open the work browser), or null. */
export function parseBrowserCommand(text) {
  if (typeof text !== 'string' || text.length > 300 || text.includes('\n')) return null;
  if (openWorkBrowser.test(text)) return {url:null, site:'작업 브라우저'};
  let match = siteFirst.exec(text), site, query;
  if (match) { site = siteOf(match[1]); query = cleanQuery(match[2]); }
  else if ((match = daumSearch.exec(text))) { site = siteOf('다음'); query = cleanQuery(match[1]); }
  else if ((match = queryFirst.exec(text))) { site = siteOf(match[2]); query = cleanQuery(match[1]); }
  else if ((match = english.exec(text))) { site = siteOf(match[2]); query = cleanQuery(match[1]); }
  if (site && plausibleQuery(query)) return {url:site.search+encodeURIComponent(query), site:site.label, query};
  if (site) return null;
  if ((match = openSite.exec(text))) { site = siteOf(match[1]); return {url:site.home, site:site.label}; }
  if ((match = openAddress.exec(text))) {
    const address = /^https?:\/\//iu.test(match[1]) ? match[1] : 'https://'+match[1];
    try { const url = new URL(address); return {url:url.href, site:url.hostname}; } catch { return null; }
  }
  return null;
}

// Several sites in one instruction: "네이버, 다음 켜두고 네이버는 test1, 다음은 test2 검색해줘".
const endsWithBrowserVerb = /(?:검색|열어|켜|띄워|들어가|접속)(?:\s*(?:해\s*줘|해\s*주세요|해|줘|주세요|봐|줄래|둬|두기))?\s*[.!?~]*\s*$/u;
const separators = new RegExp(String.raw`\s*(?:[,，;]|\s그리고\s|\s및\s|\s(?:켜\s*두고|열어\s*두고|띄워\s*두고|열고|켜고)(?=\s|$)|(?:이랑|랑|하고|와|과)\s+(?=(?:${siteNames}|다음)))\s*`,'iu');
const verbOnly = /^(?:검색|열어|켜|띄워|들어가|접속)(?:\s*(?:해\s*줘|해\s*주세요|해|줘|주세요|봐|줄래|둬|두기))?\s*[.!?~]*$/u;
const segmentPattern = new RegExp(String.raw`^(${siteNames}|다음)(\s*(?:은|는|에서는|에서|에는|에|으로|로|도))?(?:\s+(.*))?$`,'iu');
const segmentTail = new RegExp(String.raw`${objectParticle}\s*(?:검색|열어|켜|띄워|들어가|접속)?(?:\s*(?:해\s*줘|해\s*주세요|해|줘|주세요|봐|줄래|둬|두기))?\s*[.!?~]*\s*$`,'u');

/** One or more browser instructions (see parseBrowserCommand), or null. */
export function parseBrowserCommands(text) {
  if (typeof text !== 'string' || text.length > 400 || text.includes('\n')) return null;
  const parts = text.split(separators).map(part=>part.trim()).filter(Boolean);
  if (parts.length > 1 && endsWithBrowserVerb.test(text)) {
    const commands = new Map();
    let valid = true;
    for (const part of parts) {
      if (verbOnly.test(part)) continue;
      const match = segmentPattern.exec(part);
      if (!match) { valid = false; break; }
      const site = siteOf(match[1]);
      const query = cleanQuery((match[3] ?? '').replace(segmentTail,''));
      // "다음" alone in a list of sites, or with a particle, is Daum; "다음 단계" is not.
      if (match[1] === '다음' && !match[2] && query) { valid = false; break; }
      if (query && !plausibleQuery(query)) { valid = false; break; }
      const previous = commands.get(site.label);
      if (query || !previous) commands.set(site.label, query
        ? {url:site.search+encodeURIComponent(query), site:site.label, query}
        : {url:site.home, site:site.label});
    }
    if (valid && commands.size > 1 || (valid && commands.size === 1 && [...commands.values()][0].query)) return [...commands.values()];
  }
  const single = parseBrowserCommand(text);
  return single ? [single] : null;
}

/** The sentence shown in the transcript for a completed browser instruction. */
export const describeBrowserCommand = (command,endpoint) => !command.url
  ? `작업 브라우저를 열었습니다. Playwright E2E는 이 브라우저에 자동으로 연결됩니다.${endpoint ? '\nCDP ' + endpoint : ''}`
  : command.query
    ? `${command.site}에서 '${command.query}'을(를) 검색했습니다.\n${command.url}`
    : `${command.site}을(를) 열었습니다.\n${command.url}`;
