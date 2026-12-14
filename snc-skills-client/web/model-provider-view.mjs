const errors={
  PROVIDER_TIMEOUT: "설정한 시간 안에 응답을 받지 못했습니다. 제공자에서 요청이 처리됐을 수 있습니다.",
  PROVIDER_REQUEST_LIMIT: "현재 API의 요청 한도 또는 대기 시간이 적용 중입니다.",
  PROVIDER_HTTP_400: "LLM 서버가 요청 형식이나 설정을 거부했습니다. (HTTP 400)",
  PROVIDER_HTTP_429: "API 제공자가 요청을 제한했습니다 (429). 동시 요청 수를 줄이고 기다리며 다시 요청했지만 아직 제한 중입니다.",
  PROVIDER_QUOTA_EXHAUSTED: "API 제공자가 할당량 소진을 알렸습니다.",
  PROVIDER_USAGE_LIMIT: "API 요금제의 사용량 한도(시간당·주간)에 도달했습니다. 한도가 초기화된 뒤 다시 요청하세요.",
  PROVIDER_TLS_CERTIFICATE_ERROR: "API 서버의 HTTPS 인증서를 확인할 수 없습니다. 주소, 인증서 만료일과 운영체제의 CA 신뢰 설정을 확인하세요.",
  PROVIDER_CONNECTION_OR_RESPONSE_ERROR: "API에 연결하지 못했거나 응답 형식을 읽을 수 없습니다.",
  PROVIDER_INVALID_MODELS: "이 주소에서 OpenAI 호환 모델 목록을 받지 못했습니다.",
  PROVIDER_STREAM_INTERRUPTED: "응답 스트림이 끊겼습니다. 받은 부분을 표시합니다.",
  PROVIDER_STREAM_ERROR: "제공자가 스트림을 중단했습니다.",
};
const explain=code=>errors[code]??(/^PROVIDER_HTTP_\d+$/u.test(code??"")?"API가 HTTP "+code.slice(14)+" 응답을 반환했습니다.":undefined);

export function mountModelProvider(container,api){
  if(!container)return;
  const document=container.ownerDocument;
  const make = (tag, text, cls) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (cls) element.className = cls;
    return element;
  };
  const field = (title, input) => {
    const wrapper = make("label", title, "console-field");
    input.setAttribute("aria-label", title);
    wrapper.append(input);
    return wrapper;
  };
  const input = (type = "text") => Object.assign(make("input"), { type });
  const option = (value, label) => Object.assign(make("option", label), { value });
  const replaceOptions = (element, items) => element.replaceChildren(...items.map(([value, label]) => option(value, label)));
  const call = (action, data) => api('/api/local-model/'+action,
    data===undefined ? undefined : {method:'POST',body:JSON.stringify(data)});
  const button = (title, handler, cls = "button secondary") => {
    const element = make("button", title, cls);
    element.type = "button";
    element.addEventListener("click", handler);
    return element;
  };
  const msg = (element, value) => { element.textContent = value ?? ""; };

  const config = make("form", "", "console-config");
  const baseUrl = input("url"), model = input(), protocol = make("select"), key = input("password");
  const timeout = input("number"), maxTokens = input("number"), temperature = input("number"), clear = input("checkbox");
  const maxRequests = input("number"), maxConcurrent = input("number"), maxAttempts = input("number"), retryDelay = input("number"), quality = make("select"), reasoning = make("select"), engine = make("select");
  Object.assign(maxRequests, { min: 1, max: 600, required: true });
  Object.assign(maxAttempts, { min: 1, max: 10, required: true });
  Object.assign(maxConcurrent, { min: 1, max: 16, required: true });
  Object.assign(retryDelay, { min: 1, max: 300, required: true });
  Object.assign(timeout, { min: 5, max: 600 });
  Object.assign(maxTokens, { min: 16, max: 32768 });
  Object.assign(temperature, { min: 0, max: 2, step: 0.1 });
  Object.assign(key, { autocomplete: "new-password", spellcheck: false });
  baseUrl.placeholder = "https://api.example.com/v1";
  baseUrl.required = model.required = timeout.required = maxTokens.required = true;
  replaceOptions(protocol, [["chat", "chat · Chat Completions"], ["responses", "responses · Responses"]]);
  replaceOptions(reasoning, [["", "모델 기본값"], ["minimal", "minimal · 가장 빠름"], ["low", "low · 빠름"], ["medium", "medium"], ["high", "high · 깊게"], ["xhigh", "xhigh · 가장 깊게"]]);
  replaceOptions(engine, [["snc", "SNC 작업 에이전트 (기본)"], ["codex", "Codex CLI · Codex 대화 그대로 (세션마다 한 스레드)"]]);
  replaceOptions(quality, [["maximum", "최고 품질 · 독립 초안 3개 비교·통합·검토 (호출 최대 42회)"], ["enhanced", "품질 강화 · 요구사항 점검·자체 검토·수정"], ["standard", "기본 · 1회 응답"]]);
  const keyStatus = make("p", "", "console-note"), configStatus = make("p", "", "console-note");
  configStatus.setAttribute("role", "status");
  const configSubmit = make("button", "설정 저장", "button primary");
  function showProfile(profile) {
    baseUrl.value = profile.baseUrl;
    model.value = profile.model;
    protocol.value = profile.wire_api ?? profile.protocol;
    timeout.value = profile.timeoutSeconds;
    maxTokens.value = profile.maxOutputTokens;
    maxRequests.value = profile.maxRequestsPerMinute;
    maxAttempts.value = profile.maxAttempts;
    maxConcurrent.value = profile.maxConcurrentRequests ?? 3;
    retryDelay.value = profile.retryDelaySeconds;
    temperature.value = profile.temperature ?? "";
    quality.value = profile.quality ?? "enhanced";
    reasoning.value = profile.reasoningEffort ?? "";
    engine.value = profile.engine ?? "snc";
    key.value = "";
    clear.checked = false;
    msg(keyStatus, (profile.keyConfigured ? "API 키 설정됨. 새 키를 입력하면 교체합니다." : "API 키가 비어 있습니다.") +
      (profile.keyPersistence === "SYSTEM" ? " 이 PC에서 암호화해 보관합니다." : " 이 실행 세션에서 키를 보관합니다."));
  }
  async function configAction(action) {
    const controls = [...config.querySelectorAll("input,select,button")];
    controls.forEach(control => { control.disabled = true; });
    msg(configStatus, "처리 중…");
    try {
      const result = await action();
      if (!config.isConnected) return;
      if (result.error) msg(configStatus, explain(result.error));
      else if (result.status === "CONNECTED") msg(configStatus, result.modelListed ? "연결 성공 · 설정한 모델 확인" : "연결 성공 · 모델 목록에서 설정한 모델을 찾지 못했습니다.");
      else { showProfile(result); msg(configStatus, "설정을 저장했습니다."); }
    } catch (error) { msg(configStatus, explain(error.code) ?? error.message); }
    finally { controls.forEach(control => { control.disabled = false; }); }
  }
  config.addEventListener("submit", event => {
    event.preventDefault();
    void configAction(() => call("save", {
      baseUrl: baseUrl.value, model: model.value, wire_api: protocol.value, apiKey: key.value.trim(),
      timeoutSeconds: Number(timeout.value), maxOutputTokens: Number(maxTokens.value),
      maxRequestsPerMinute: Number(maxRequests.value), maxConcurrentRequests: Number(maxConcurrent.value), maxAttempts: Number(maxAttempts.value),
      retryDelaySeconds: Number(retryDelay.value),
      temperature: temperature.value === "" ? null : Number(temperature.value), clearKey: clear.checked,
      quality: quality.value, reasoningEffort: reasoning.value, engine: engine.value,
    }));
  });
  const configGrid = make("div", "", "console-config-grid");
  configGrid.append(field("기본 URL", baseUrl), field("모델 ID", model), field("wire_api (API 형식)", protocol),
    field("요청 1회 시간 제한 (초)", timeout), field("API 키", key), field("최대 출력 토큰", maxTokens),
    field("Temperature (선택)", temperature), field("저장한 키 지우기", clear),
    field("분당 최대 요청 수", maxRequests), field("동시 요청 수", maxConcurrent), field("작업당 최대 시도 수", maxAttempts),
    field("429 최대 대기 (초)", retryDelay), field("응답 품질 모드", quality), field("추론 강도 (reasoning effort)", reasoning), field("작업 엔진", engine));
  const configActions = make("div", "", "console-actions");
  configActions.append(configSubmit, button("저장된 설정으로 연결 확인", () => void configAction(() => call("test", {}))));
  config.append(make("h2", "AI API 연동"), configGrid, make("p", "최대 시도 수에는 첫 요청이 포함됩니다. 서버 과부하(5xx)·끊긴 연결·답변 전에 끊긴 스트림은 점점 길게 기다리며 다시 요청합니다. 추론 강도는 추론 모델에만 보내며, 받지 않는 서버에는 자동으로 빼고 보냅니다. 요청 한도(429)를 받으면 시도 수에 넣지 않고 2초부터 두 배씩 늘려 최대 대기 시간까지 기다렸다 다시 요청하며, 제공자가 대기 시간을 지정하면 그 값을 따릅니다. 같은 서버로 가는 요청은 동시 요청 수만큼만 함께 보내고, 429를 받으면 동시 요청 수를 스스로 줄였다가 정상 응답이 이어지면 다시 늘립니다 (GLM의 동시 요청 제한 1302 포함). 요금제 사용량 한도(GLM 1308·1310)는 기다려도 풀리지 않으므로 바로 알립니다. 품질 강화 모드는 요구사항 체크리스트·자체 검토·최대 4회 수정으로 한 지시에 여러 번 호출하며, 업데이트된 SNC 서버가 필요합니다. 작업 엔진을 Codex CLI로 하면 작업(코드 수정·명령 실행)을 이 PC의 Codex가 하고, 끝나면 프로젝트 테스트·중복 코드 검사·독립 검토를 똑같이 거쳐 부족하면 Codex에 다시 시킵니다. Codex는 앱을 거쳐 이 AI API를 쓰므로 API 키를 받지 않으며, 작업 브라우저·E2E·Git 쓰기·네트워크 명령·등록한 API·MCP 연결도 앱의 도구로 똑같이(승인 포함) 씁니다. wire_api는 responses여야 합니다. Codex를 찾지 못하면 기본 엔진으로 진행합니다.", "console-note"),
    keyStatus, configActions, configStatus);
  container.replaceChildren(config);
  const controls=[...config.querySelectorAll('input,select,button')];
  controls.forEach(control=>{control.disabled=true;});
  void call('profile').then(showProfile).catch(error=>msg(configStatus,explain(error.code)??error.message))
    .finally(()=>controls.forEach(control=>{control.disabled=false;}));

}
