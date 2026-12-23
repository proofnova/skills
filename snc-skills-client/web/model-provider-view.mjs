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
  const maxRequests = input("number"), maxConcurrent = input("number"), maxAttempts = input("number"), retryDelay = input("number"), reasoning = make("select"), fullAccess = input("checkbox");
  // 작업 엔진: who does the work — Codex CLI or Claude Code, both on this AI API through the app.
  const engine = make("select");
  replaceOptions(engine, [["codex", "Codex"], ["claude", "Claude Code"]]);
  // Model ID: left empty, the app asks the server for its models and registers one; the list fills these suggestions.
  const modelList = make("datalist");
  modelList.id = "console-model-ids-" + Math.random().toString(36).slice(2);
  model.setAttribute("list", modelList.id);
  model.placeholder = "비워 두면 서버 모델 목록에서 자동 등록";
  const showModels = ids => { if (Array.isArray(ids) && ids.length) replaceOptions(modelList, ids.map(id => [id, ""])); };
  Object.assign(maxRequests, { min: 1, max: 600, required: true });
  Object.assign(maxAttempts, { min: 1, max: 10, required: true });
  Object.assign(maxConcurrent, { min: 1, max: 16, required: true });
  Object.assign(retryDelay, { min: 1, max: 300, required: true });
  Object.assign(timeout, { min: 5, max: 600 });
  Object.assign(maxTokens, { min: 16, max: 32768 });
  Object.assign(temperature, { min: 0, max: 2, step: 0.1 });
  Object.assign(key, { autocomplete: "new-password", spellcheck: false });
  baseUrl.placeholder = "https://api.example.com/v1";
  baseUrl.required = timeout.required = maxTokens.required = true;
  replaceOptions(protocol, [["chat", "chat · Chat Completions"], ["responses", "responses · Responses"]]);
  replaceOptions(reasoning, [["", "모델 기본값"], ["minimal", "minimal · 가장 빠름"], ["low", "low · 빠름"], ["medium", "medium"], ["high", "high · 깊게"], ["xhigh", "xhigh · 더 깊게"], ["max", "max · 아주 깊게"], ["ultra", "ultra · 가장 깊게"]]);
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
    fullAccess.checked = profile.fullAccess === true;
    engine.value = profile.engine === "claude" ? "claude" : "codex";
    reasoning.value = profile.reasoningEffort ?? "";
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
      else if (result.status === "CONNECTED") { showModels(result.models); msg(configStatus, result.modelListed ? "연결 성공 · 설정한 모델 확인" : "연결 성공 · 모델 목록에서 설정한 모델을 찾지 못했습니다. 모델 ID를 비우고 저장하면 목록에서 자동으로 등록합니다."); }
      else { showProfile(result); showModels(result.models); msg(configStatus, result.modelDetected ? "모델 ID를 자동으로 찾아 등록했습니다: " + result.model : "설정을 저장했습니다."); }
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
      reasoningEffort: reasoning.value, fullAccess: fullAccess.checked, engine: engine.value,
    }));
  });
  // One group per question: where to connect, how it answers, how often it may ask, what Codex may do.
  const group = (title, ...content) => {
    const set = make("fieldset", "", "settings-group");
    set.append(make("legend", title), ...content);
    return set;
  };
  const about = make("details", "", "settings-about");
  about.append(make("summary", "AI API를 쓰는 방식"), make("p", "답변과 작업은 모두 Codex CLI가 합니다. 명령 프롬프트의 메시지는 세션마다 한 Codex 스레드로 갑니다. Codex는 늘 앱을 거쳐 이 AI API(내부 모델)로 실행하며, 이 PC의 Codex 로그인 계정은 쓰지 않습니다(wire_api는 responses여야 합니다). Codex를 실행할 수 없으면 이유와 함께 실패로 알립니다. 모델 ID를 비워 두고 저장하면 서버의 모델 목록에서 골라 자동으로 등록합니다. 시간 제한·시도 수·요청 수 설정은 연결 확인 요청에 쓰입니다."));
  const configActions = make("div", "", "console-actions");
  configActions.append(configSubmit, button("저장된 설정으로 연결 확인", () => void configAction(() => call("test", {}))));
  config.append(make("h2", "AI API 연동"), make("p", "명령 프롬프트의 답변과 작업에 쓰는 AI 서버입니다.", "form-note"),
    group("연결", field("기본 URL", baseUrl), field("모델 ID (비우면 자동)", model), field("wire_api (API 형식)", protocol), field("API 키", key),
      keyStatus, field("저장한 키 지우기", clear)),
    group("응답", field("추론 강도 (reasoning effort)", reasoning), field("최대 출력 토큰", maxTokens),
      field("Temperature (선택)", temperature), field("요청 1회 시간 제한 (초)", timeout)),
    group("요청 제한", field("분당 최대 요청 수", maxRequests), field("동시 요청 수", maxConcurrent),
      field("작업당 최대 시도 수", maxAttempts), field("429 최대 대기 (초)", retryDelay)),
    group("작업 엔진", field("명령 프롬프트 작업을 하는 엔진", engine), make("p", "Codex와 Claude Code 모두 이 AI API(내부 모델)로 앱을 거쳐 실행하며, 이 PC의 Codex·Claude 로그인 계정이나 키는 쓰지 않습니다. Claude Code는 처음 쓸 때 고정 버전을 npm 저장소(SNC_MIRROR_NPM이 있으면 사내 미러)에서 받아 확인한 뒤 설치합니다. 세션의 대화는 엔진마다 따로 이어집니다. 다음 작업부터 적용됩니다.", "form-note")),
    group("권한", field("전체 허용 (Codex·Claude)", fullAccess), make("p", "⚠ Codex 전체 허용을 켜면 Codex가 샌드박스 없이 실행되어 네트워크·Git·작업 폴더 밖 파일까지 바로 다루고, 명령·스크립트·연결 호출의 승인 카드도 뜨지 않습니다. sudo·디스크 포맷·강제 push 같은 위험 명령은 앱 도구에서는 계속 막지만, Codex가 자기 셸에서 직접 실행하는 명령은 막을 수 없고 작업 폴더 밖에서 바뀐 파일은 되돌리기에 잡히지 않습니다. 다음 작업부터 적용됩니다.", "form-note")),
    about, configActions, configStatus);
  container.replaceChildren(config, modelList);
  const controls=[...config.querySelectorAll('input,select,button')];
  controls.forEach(control=>{control.disabled=true;});
  void call('profile').then(showProfile).catch(error=>msg(configStatus,explain(error.code)??error.message))
    .finally(()=>controls.forEach(control=>{control.disabled=false;}));

}
