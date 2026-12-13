import {isMonitoringCommand,runMonitoringCommand} from "./monitoring-command.mjs";
import {createBrowserView} from "./browser-view.mjs";
import {createFileChangesView} from "./file-changes-view.mjs";
const labels = { project: "프로젝트", employee: "직원", business: "업무" };
const imageTypes = ["image/png", "image/jpeg", "image/webp"];
const maxImageBytes = 2 * 1024 * 1024;
const imageHelp = "PNG, JPG, WebP만 첨부할 수 있습니다. 최대 4개, 이미지당 2MB, 합계 4MB까지 지원합니다.";
const pickerModes = {
  folder: ["작업 폴더 선택", "folder", "폴더 사용"],
  files: ["첨부할 파일 선택", "file", "파일 첨부"],
  skills: ["스킬 선택", "skill", "스킬 적용"],
};
const states = { RUNNING: "응답을 기다리는 중", INCOMPLETE: "응답 일부 수신",
  FAILED: "요청 실패", UNKNOWN: "응답 미확인", CANCELLED: "요청 취소" };
const activityLabels = {
  READING_FILES: "선택한 작업 폴더의 소스를 읽는 중",
  FILE_PREFLIGHT: "파일 경로와 원본 해시 확인",
  FILE_RUNNING: "등록된 파일 스크립트 실행 중",
  FILE_VERIFYING: "변경된 파일 상태와 해시 확인 중",
  FILE_VERIFIED: "파일 상태와 해시 확인 완료",
  ANALYZING_REQUIREMENTS: "요구사항 체크리스트 작성 중",
  DRAFTING: "답변 작성 중",
  REVIEWING: "요구사항 대비 자체 검토 중",
  REVISING: "검토 결과를 반영해 다시 작성 중",
};
const icons = {
  new: ["M12 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5", "M10 14l1-4 7-7 3 3-7 7-4 1z"],
  plus: ["M12 5v14M5 12h14"],
  send: ["M12 19V5m-6 6 6-6 6 6"],
  stop: ["M7 7h10v10H7z"],
  star: ["m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3z"],
  copy: ["M8 8h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2V8z", "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"],
  done: ["m5 12 4 4L19 6"],
  folder: ["M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"],
  file: ["M6 3h8l4 4v14H6z", "M14 3v5h4M9 12h6m-6 4h6"],
  image: ["M4 5h16v14H4z", "m4 16 5-5 4 4 3-3 4 4M15 9h.01"],
  skill: ["m12 3 2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"],
  business: ["M4 8h16v12H4zM9 8V4h6v4M4 13h16"],
  employee: ["M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2"],
  project: ["M3 7 12 3l9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4"],
  save: ["M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M7 3v6h10V3M7 21v-8h10v8"],
  close: ["m6 6 12 12M18 6 6 18"],
  right: ["M4 12h15m-6-6 6 6-6 6"],
  chevron: ["m9 18 6-6-6-6"],
  trash: ["M3 6h18M9 6V3h6v3M5 6l1 14h12l1-14M10 10v6m4-6v6"],
};
const errors = {
  CONSOLE_PROVIDER_REQUIRED: "API 설정에서 URL과 모델을 먼저 저장하세요.",
  CONSOLE_API_KEY_UNAVAILABLE: "API 설정에서 키를 다시 저장하세요.",
  CONSOLE_INVALID_URL: "http:// 또는 https://로 시작하는 주소를 입력하세요 (아이디·비밀번호·? 없이).",
  CONSOLE_INVALID_PROFILE: "모델과 설정 범위를 확인하세요.",
  CONSOLE_BUSY: "다른 요청이 진행 중입니다. 응답을 기다리거나 기존 요청을 취소하세요.",
  CONSOLE_PRIVATE_FOLDER: "이 폴더는 작업 폴더로 선택할 수 없습니다.",
  CONSOLE_INVALID_FOLDER: "존재하는 절대 폴더 경로를 입력하세요.",
  CONSOLE_INVALID_ATTACHMENT: "첨부 파일은 선택한 폴더의 UTF-8 텍스트 파일이어야 합니다. 파일당 최대 24KB입니다.",
  CONSOLE_INVALID_IMAGE: imageHelp,
  CONSOLE_INVALID_SKILL: "서로 다른 등록 스킬을 최대 4개까지 선택하세요.",
  CONSOLE_SKILL_UNAVAILABLE: "현재 사용할 수 없는 스킬입니다. 목록에서 다른 스킬을 선택하세요.",
  STALE_PIECE_CATALOG: "스킬 원본이 등록본과 달라 사용할 수 없습니다. 조각 스킬 목록을 갱신하세요.",
  CONSOLE_SOURCE_CONTEXT_EMPTY: "선택한 폴더에서 분석할 소스를 읽지 못했습니다. 소스가 있는 폴더를 선택하거나 파일을 직접 첨부하세요.",
  CONSOLE_CONTEXT_LIMIT: "요청과 첨부가 너무 큽니다. 첨부를 줄이거나 새 세션에서 보내세요.",
  CONSOLE_SESSION_LIMIT: "이 세션의 요청 한도에 도달했습니다. 새 세션을 만드세요.",
  CONSOLE_TARGET_CHANGED: "저장한 대상이 현재 목록과 일치하지 않습니다. 새 세션에서 대상을 선택하세요.",
  COMMAND_TARGET_NOT_FOUND: "지정한 기준에서 대상을 찾을 수 없습니다. 등록 이름이나 ID를 확인하세요.",
  COMMAND_TARGET_AMBIGUOUS: "같은 이름의 대상이 여러 개 있습니다. ID로 지정하세요.",
  CONSOLE_INVALID_INPUT: "입력한 이름, 경로 또는 요청을 확인하세요.",
  CONSOLE_FILE_PATH_DENIED: "작업 폴더 안의 일반 UTF-8 텍스트 파일만 변경할 수 있습니다.",
  CONSOLE_FILE_ACTION_CONFLICT: "파일의 현재 상태가 요청과 맞지 않습니다. 추가할 파일은 없어야 하고, 변경·삭제할 파일은 있어야 합니다.",
  CONSOLE_FILE_APPROVAL_EXPIRED: "파일 작업 확인 시간이 지났습니다. 미리보기를 다시 열어주세요.",
  CONSOLE_FILE_CHANGED: "미리보기 이후 파일이 바뀌었습니다. 현재 상태를 확인한 후 다시 요청하세요.",
  CONSOLE_FILE_OUTCOME_UNKNOWN: "스크립트 결과를 확정하지 못했습니다. 파일의 현재 상태를 확인하세요.",
  CONSOLE_FILE_VERIFICATION_FAILED: "스크립트 결과의 파일 상태나 해시가 일치하지 않습니다.",
  CONSOLE_FILE_ATTACHMENTS_NOT_ALLOWED: "파일 작업은 명령에 적은 경로와 본문으로 처리합니다. 파일·이미지·스킬 첨부를 해제하세요.",
  CONSOLE_FILE_ADAPTER_UNAVAILABLE: "현재 업무에 등록된 파일 실행 어댑터를 찾을 수 없습니다.",
  CONSOLE_FILE_COMMAND_FORMAT: "파일 추가 또는 변경은 '파일 변경 경로: 내용', 삭제는 '파일 삭제 경로'로 입력하세요.",
  ORIGIN_OR_TOKEN_DENIED: "현재 탭에서 대시보드 요청을 인증할 수 없습니다. 주소를 확인하거나 새로고침하세요.",
  REVISION_CONFLICT: "대상 구성이 바뀌었습니다. 대시보드를 새로고침하세요.",
  PROVIDER_TIMEOUT: "설정한 시간 안에 응답을 받지 못했습니다. 제공자에서 요청이 처리됐을 수 있습니다.",
  PROVIDER_REQUEST_LIMIT: "현재 API의 요청 한도 또는 대기 시간이 적용 중입니다.",
  PROVIDER_HTTP_400: "LLM 서버가 요청 형식이나 설정을 거부했습니다. (HTTP 400)",
  PROVIDER_HTTP_429: "API 제공자가 요청을 제한했습니다.",
  PROVIDER_QUOTA_EXHAUSTED: "API 제공자가 할당량 소진을 알렸습니다.",
  PROVIDER_TLS_CERTIFICATE_ERROR: "API 서버의 HTTPS 인증서를 확인할 수 없습니다. 주소, 인증서 만료일과 운영체제의 CA 신뢰 설정을 확인하세요.",
  PROVIDER_CONNECTION_OR_RESPONSE_ERROR: "API에 연결하지 못했거나 응답 형식을 읽을 수 없습니다.",
  PROVIDER_INVALID_MODELS: "이 주소에서 OpenAI 호환 모델 목록을 받지 못했습니다.",
  PROVIDER_STREAM_INTERRUPTED: "응답 스트림이 끊겼습니다. 받은 부분을 표시합니다.",
  PROVIDER_STREAM_ERROR: "제공자가 스트림을 중단했습니다.",
};
const explain = code => errors[code] ?? (/^PROVIDER_HTTP_\d+$/u.test(code ?? "") ? "API가 HTTP " + code.slice(14) + " 응답을 반환했습니다." : code);

export function createConsoleView({ providerContainer, getSnapshot, get, post, onTargetChange=()=>{} }) {
  const document = providerContainer.ownerDocument;
  const window = document.defaultView;
  const browserView = createBrowserView({document,post});
  const fileChanges = createFileChangesView({document,post});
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
  const call = (action, data = {}) => post("/api/console/" + action, data);
  const button = (title, handler, cls = "button secondary") => {
    const element = make("button", title, cls);
    element.type = "button";
    element.addEventListener("click", handler);
    return element;
  };
  const msg = (element, value) => { element.textContent = value ?? ""; };
  let disposed = false;

  const config = make("form", "", "console-config");
  const baseUrl = input("url"), model = input(), protocol = make("select"), key = input("password");
  const timeout = input("number"), maxTokens = input("number"), temperature = input("number"), clear = input("checkbox");
  const maxRequests = input("number"), maxAttempts = input("number"), retryDelay = input("number"), quality = make("select"), reviewModel = input(), reasoning = make("select");
  Object.assign(reviewModel, { maxLength: 160, placeholder: "비우면 모델 ID와 같은 모델" });
  Object.assign(maxRequests, { min: 1, max: 600, required: true });
  Object.assign(maxAttempts, { min: 1, max: 10, required: true });
  Object.assign(retryDelay, { min: 1, max: 300, required: true });
  Object.assign(timeout, { min: 5, max: 600 });
  Object.assign(maxTokens, { min: 16, max: 32768 });
  Object.assign(temperature, { min: 0, max: 2, step: 0.1 });
  Object.assign(key, { autocomplete: "new-password", spellcheck: false });
  baseUrl.placeholder = "https://api.example.com/v1";
  baseUrl.required = model.required = timeout.required = maxTokens.required = true;
  replaceOptions(protocol, [["chat", "chat · Chat Completions"], ["responses", "responses · Responses"]]);
  replaceOptions(reasoning, [["", "모델 기본값"], ["minimal", "minimal · 가장 빠름"], ["low", "low · 빠름"], ["medium", "medium"], ["high", "high · 깊게"], ["xhigh", "xhigh · 가장 깊게"]]);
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
    maxRequests.value = profile.maxRequestsPerMinute ?? 60;
    maxAttempts.value = profile.maxAttempts ?? 1;
    retryDelay.value = profile.retryDelaySeconds ?? 5;
    temperature.value = profile.temperature ?? "";
    quality.value = profile.quality ?? "enhanced";
    reasoning.value = profile.reasoningEffort ?? "";
    reviewModel.value = profile.reviewModel ?? "";
    key.value = "";
    clear.checked = false;
    msg(keyStatus, (profile.keyConfigured ? "API 키 설정됨. 새 키를 입력하면 교체합니다." : "API 키가 비어 있습니다.") +
      (profile.keyPersistence === "WINDOWS_USER" ? " Windows 사용자 계정으로 암호화해 보관합니다." : " 이 실행 세션에서 키를 보관합니다."));
  }
  async function configAction(action) {
    const controls = [...config.querySelectorAll("input,select,button")];
    controls.forEach(control => { control.disabled = true; });
    msg(configStatus, "처리 중…");
    try {
      const result = await action();
      if (disposed) return;
      if (result.error) msg(configStatus, explain(result.error));
      else if (result.status === "CONNECTED") msg(configStatus, result.modelListed ? "연결 성공 · 설정한 모델 확인" : "연결 성공 · 모델 목록에서 설정한 모델을 찾지 못했습니다.");
      else { showProfile(result); msg(configStatus, "설정을 저장했습니다."); }
    } catch (error) { msg(configStatus, explain(error.code) ?? error.message); }
    finally { controls.forEach(control => { control.disabled = false; }); }
  }
  config.addEventListener("submit", event => {
    event.preventDefault();
    void configAction(() => call("save-profile", {
      baseUrl: baseUrl.value, model: model.value, wire_api: protocol.value, apiKey: key.value.trim(),
      timeoutSeconds: Number(timeout.value), maxOutputTokens: Number(maxTokens.value),
      maxRequestsPerMinute: Number(maxRequests.value), maxAttempts: Number(maxAttempts.value),
      retryDelaySeconds: Number(retryDelay.value),
      temperature: temperature.value === "" ? null : Number(temperature.value), clearKey: clear.checked,
      quality: quality.value, reviewModel: reviewModel.value.trim(), reasoningEffort: reasoning.value,
    }));
  });
  const configGrid = make("div", "", "console-config-grid");
  configGrid.append(field("기본 URL", baseUrl), field("모델 ID", model), field("wire_api (API 형식)", protocol),
    field("요청 1회 시간 제한 (초)", timeout), field("API 키", key), field("최대 출력 토큰", maxTokens),
    field("Temperature (선택)", temperature), field("저장한 키 지우기", clear),
    field("분당 최대 요청 수", maxRequests), field("작업당 최대 시도 수", maxAttempts),
    field("재요청 간격 (초)", retryDelay), field("응답 품질 모드", quality), field("검토 모델 ID (선택)", reviewModel), field("추론 강도 (reasoning effort)", reasoning));
  const configActions = make("div", "", "console-actions");
  configActions.append(configSubmit, button("저장된 설정으로 연결 확인", () => void configAction(() => call("test-provider"))));
  config.append(configGrid, make("p", "최대 시도 수에는 첫 요청이 포함됩니다. 서버 과부하(5xx)·끊긴 연결·답변 전에 끊긴 스트림은 점점 길게 기다리며 다시 요청합니다. 추론 강도는 추론 모델에만 보내며, 받지 않는 서버에는 자동으로 빼고 보냅니다. 429 재요청 대기는 요청 1회 시간 제한과 별도로 계산하며, 제공자가 더 긴 대기 시간을 지정하면 그 값을 사용합니다. 품질 강화 모드는 요구사항 체크리스트·자체 검토·최대 4회 수정으로 한 지시에 여러 번 호출합니다. 검토 모델 ID를 적으면 같은 API 주소·키로 그 모델이 체크리스트 작성과 검토를 맡고, 모델 ID의 모델은 답 작성에 집중합니다.", "console-note"),
    keyStatus, configActions, configStatus);
  providerContainer.append(config);

  const panel = make("div", "", "console-panel");
  const sidebar = make("aside", "", "console-sessions");
  const main = make("section", "", "console-main");
  const sessionTitle = input();
  sessionTitle.setAttribute("aria-label", "세션 이름");
  sessionTitle.maxLength = 100;
  const transcript = make("div", "", "console-transcript");
  transcript.setAttribute("aria-label", "대화 내용");
  const sessionList = make("div", "", "console-session-list");
  sessionList.setAttribute("aria-label", "세션 목록");
  sessionList.tabIndex = 0;
  const listStatus = make("p", "", "console-note");
  listStatus.setAttribute("role", "status");
  const composer = make("form", "", "console-composer");
  const prompt = make("textarea");
  prompt.maxLength = 8000;
  prompt.rows = 1;
  prompt.placeholder = "무엇을 도와드릴까요?";
  prompt.setAttribute("aria-label", "작업 지시");
  const attachmentsLabel = make("div", "", "console-attachments");
  const status = make("p", "", "console-note console-compose-status");
  status.setAttribute("role", "status");
  const picker = make("dialog", "", "console-picker console-attachment-picker");
  picker.setAttribute("aria-labelledby", "console-picker-title");
  const imageInput = input("file");
  Object.assign(imageInput, { accept: imageTypes.join(","), multiple: true, hidden: true });
  const directory = input(), directoryItems = make("div", "", "console-folder-list");
  const pickerSearch = input("search");
  const pickerStatus = make("p", "", "console-note");
  pickerStatus.setAttribute("role", "status");

  let sessions = [], current = null, scope = null, workFolder = "", defaultFolder = "", fileNames = [], images = [], skillIds = [];
  let readingImages = false;
  let pickerMode = "folder", inspected = null, submitting = false, poll = null, sequence = 0, attached = false;
  let pickerSelection = new Set(), attachmentRoot = "";
  let pickerVersion = 0, pickerLoading = false, pickerApplying = false, titleSessionId = null, savingTitle = false;
  let deletingSession = false;
  let pendingTurn = null, nextCursor = null, pageVersion = 0, loadingPage = false;
  let liveView = null;
  let elapsedTimer = null;
  const drafts = new Map();
  const matches = item => !scope || (item.target?.type === scope.type && item.target?.id === scope.id);
  const liveTurn = () => current?.turns.find(turn => turn.status === "RUNNING");
  const scopeKey = value => value ? value.type + ":" + value.id : "";
  function rememberDraft() {
    if (!current) return;
    if (prompt.value || fileNames.length || images.length || skillIds.length)
      drafts.set(current.id, { prompt: prompt.value, files: [...fileNames], images: [...images], skills: [...skillIds] });
    else drafts.delete(current.id);
  }

  function svgIcon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    for (const line of icons[name]) {
      const shape = document.createElementNS(svg.namespaceURI, "path");
      shape.setAttribute("d", line);
      svg.append(shape);
    }
    return svg;
  }
  function iconButton(name, label, handler, className = "") {
    const control = button("", handler, "console-icon " + className);
    control.setAttribute("aria-label", label);
    control.title = label;
    control.append(svgIcon(name));
    return control;
  }
  function referenceChip(icon, text, remove) {
    const chip = remove ? button("", remove, "console-attachment") : make("span", "", "console-attachment");
    chip.dataset.kind = icon;
    chip.title = text;
    chip.append(svgIcon(icon), make("span", text));
    if (remove) {
      chip.setAttribute("aria-label", text + " 첨부 제거");
      chip.append(svgIcon("close"));
    }
    return chip;
  }
  function targetText(target) {
    const snapshot = getSnapshot();
    const entities = target.type === "business" ? snapshot?.workflows : target.type === "project" ? snapshot?.projects : snapshot?.employees;
    const name = entities?.find(item => item.id === target.id)?.name ?? target.name ?? target.id;
    return labels[target.type] + " · " + name;
  }
  const skillName = id => getSnapshot()?.pieces?.find(piece => piece.id === id)?.name ?? id;
  const create = iconButton("new", "새 세션", () => { newSession(); prompt.focus(); });
  const saveTitleButton = iconButton("save", "세션 이름 저장", () => void commitTitle(), "console-save-title");
  const deleteButton = iconButton("trash", "Delete session", () => {
    if (!current) return;
    msg(deleteName, current.title);
    msg(deleteStatus, "");
    deleteDialog.showModal();
  }, "console-delete-session");
  const folderButton = iconButton("folder", "폴더 선택", () => void openPicker("folder"), "console-folder-control");
  const addContext = make("details", "", "console-context-menu");
  const addContextToggle = make("summary", "", "console-icon");
  addContextToggle.setAttribute("aria-label", "파일·이미지·스킬 추가");
  addContextToggle.title = "파일·이미지·스킬 추가";
  addContextToggle.append(svgIcon("plus"));
  const addContextChoices = make("div", "", "console-context-choices");
  for (const [mode, icon, title] of [["files", "file", "파일 첨부"], ["images", "image", "이미지 첨부"], ["skills", "skill", "스킬 선택"]]) {
    const choice = button(title, () => {
      addContext.open = false;
      if (mode === "images") imageInput.click();
      else void openPicker(mode);
    }, "console-context-choice");
    choice.prepend(svgIcon(icon));
    addContextChoices.append(choice);
  }
  addContext.append(addContextToggle, addContextChoices);
  addContext.addEventListener("keydown", event => {
    if (event.key === "Escape" && addContext.open) {
      addContext.open = false;
      addContextToggle.focus();
    }
  });
  panel.addEventListener("pointerdown", event => { if (!addContext.contains(event.target)) addContext.open = false; });
  const send = iconButton("send", "API로 보내기", () => {}, "console-send");
  send.type = "submit";
  const cancel = iconButton("stop", "요청 취소", () => void run(async () => {
    const turn = liveTurn();
    if (turn) await call("cancel", { sessionId: current.id, turnId: turn.id });
  }), "console-send");


  function sizePrompt() {
    prompt.style.height = "auto";
    prompt.style.height = Math.min(prompt.scrollHeight + 2, 192) + "px";
  }
  function updateSend() {
    send.disabled = submitting || readingImages || Boolean(liveTurn()) || Boolean(current?.archived) || !prompt.value.trim();
  }
  function updateTitleControls() {
    sessionTitle.disabled = submitting || deletingSession || Boolean(liveTurn());
    saveTitleButton.disabled = sessionTitle.disabled || savingTitle || !sessionTitle.value.trim() ||
      sessionTitle.value.trim() === current?.title;
    deleteButton.disabled = sessionTitle.disabled || savingTitle;
  }
  function drawControls() {
    const active = current?.target ?? scope;
    header.hidden = !current;
    if ((current?.id ?? null) !== titleSessionId) {
      titleSessionId = current?.id ?? null;
      sessionTitle.value = current?.title ?? "";
      saveTitleButton.replaceChildren(svgIcon("save"));
    }
    titleEditor.hidden = !current;
    updateTitleControls();
    const selectedFolder = workFolder || defaultFolder;
    folderButton.title = selectedFolder || "폴더 선택";
    msg(folderName, selectedFolder || "작업 폴더");
    const busy = Boolean(liveTurn());
    const locked = submitting || busy;
    const remove = handler => locked ? null : handler;
    attachmentsLabel.replaceChildren(
      ...(active ? [referenceChip(active.type, targetText(active),remove(()=>chooseTarget(null)))] : []),
      ...fileNames.map(name => referenceChip("file", name, remove(() => {
        fileNames = fileNames.filter(file => file !== name);
        drawControls();
      }))),
      ...images.map(image => referenceChip("image", image.name, remove(() => {
        images = images.filter(item => item !== image);
        drawControls();
      }))),
      ...skillIds.map(id => referenceChip("skill", skillName(id), remove(() => {
        skillIds = skillIds.filter(skill => skill !== id);
        drawControls();
      }))),
    );
    updateSend();
    send.hidden = busy;
    cancel.hidden = !busy;
    folderButton.disabled = submitting || busy || savingTitle;
    addContext.inert = locked || readingImages;
    if (addContext.inert) addContext.open = false;
    create.disabled = submitting;
  }

  function drawSessions() {
    const top = sessionList.scrollTop;
    sessionList.replaceChildren();
    for (const item of sessions) {
      const row = make("div", "", "console-session-row");
      const itemButton = button(item.title, () => void run(() => select(item.id)), "console-session");
      itemButton.title = item.title;
      itemButton.disabled = submitting;
      if (item.id === current?.id) itemButton.setAttribute("aria-current", "true");
      const star = iconButton("star", item.title + " 즐겨찾기", () => void run(async () => {
        star.disabled = true;
        try {
          const updated = await call("favorite-session", { id: item.id, favorite: !item.favorite });
          if (current?.id === item.id) current.favorite = updated.favorite;
          await loadSessions({ reset: true });
          [...sessionList.querySelectorAll(".console-star")].find(control => control.dataset.sessionId === item.id)?.focus();
        } finally { star.disabled = false; }
      }), "console-star");
      star.dataset.sessionId = item.id;
      star.setAttribute("aria-pressed", String(item.favorite));
      row.append(itemButton, star);
      sessionList.append(row);
    }
    if (!sessions.length) sessionList.append(make("p", loadingPage ? "Loading sessions…" : "아직 대화가 없습니다.", "console-note"));
    if (nextCursor) sessionList.append(button("Load more sessions", () => void run(loadSessions), "console-more"));
    sessionList.scrollTop = top;
  }
  async function loadSessions({ reset = false } = {}) {
    if (!reset && (loadingPage || !nextCursor)) return;
    const version = reset ? ++pageVersion : pageVersion;
    const target = scope;
    loadingPage = true;
    msg(listStatus, "");
    try {
      const value = await call("sessions", { target, cursor: reset ? null : nextCursor });
      if (disposed || version !== pageVersion) return;
      const existing = new Set(sessions.map(item => item.id));
      sessions = reset ? value.sessions : [...sessions, ...value.sessions.filter(item => !existing.has(item.id))];
      nextCursor = value.nextCursor;
      defaultFolder = value.workspace;
      drawControls();
    } catch (error) {
      if (!disposed && version === pageVersion) msg(listStatus, explain(error.code) ?? error.message);
    } finally {
      if (!disposed && version === pageVersion) {
        loadingPage = false;
        drawSessions();
      }
    }
  }
  sessionList.addEventListener("scroll", () => {
    if (attached && sessionList.scrollHeight - sessionList.scrollTop - sessionList.clientHeight < 52) void loadSessions();
  });

  function inlineText(node, text) {
    for (const part of text.split(/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/u)) {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) node.append(make("strong", part.slice(2, -2)));
      else if (part.charCodeAt(0) === 96 && part.charCodeAt(part.length - 1) === 96 && part.length > 2) node.append(make("code", part.slice(1, -1)));
      else node.append(part);
    }
  }
  function responseBody(text) {
    const body = make("div", "", "console-response-text");
    let paragraph = null, list = null, fence = null;
    for (const line of text.split(/\r?\n/u)) {
      const marker = line.match(/^\s{0,3}(\x60{3,}|~{3,})(.*)$/u);
      if (fence) {
        if (marker && marker[1][0] === fence.marker[0] && marker[1].length >= fence.marker.length && !marker[2].trim()) fence = null;
        else fence.code.append((fence.lines++ ? "\n" : "") + line);
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.+)$/u);
      const bullet = line.match(/^\s*(?:([-*+])|(\d+)[.)])\s+(.+)$/u);
      if (marker || heading || bullet || !line.trim()) paragraph = null;
      if (!bullet) list = null;
      if (marker) {
        const pre = make("pre"), code = make("code");
        fence = { marker: marker[1], code, lines: 0 };
        pre.append(code);
        body.append(pre);
      } else if (heading) {
        const element = make("h" + Math.min(heading[1].length + 2, 6));
        inlineText(element, heading[2]);
        body.append(element);
      } else if (bullet) {
        const tag = bullet[2] ? "ol" : "ul";
        if (list?.localName !== tag) {
          list = make(tag);
          if (bullet[2]) list.start = Number(bullet[2]);
          body.append(list);
        }
        const li = make("li");
        inlineText(li, bullet[3]);
        list.append(li);
      } else if (line.trim()) {
        if (!paragraph) {
          paragraph = make("p");
          body.append(paragraph);
        } else paragraph.append("\n");
        inlineText(paragraph, line);
      }
    }
    return body;
  }
  let monitoringTurns = [];
  function drawTranscript(forceBottom = false) {
    const turns = [...(current?.turns ?? []), ...monitoringTurns.filter(turn => turn.sessionId === (current?.id ?? null))]
      .sort((left, right) => left.started - right.started);
    const keepBottom = forceBottom || transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 56;
    const top = transcript.scrollTop;
    window.clearInterval(elapsedTimer);
    elapsedTimer = null;
    liveView = null;
    transcript.replaceChildren();
    if (!turns.length) transcript.append(make("div", "어떤 작업을 할까요?", "console-welcome"));
    for (const turn of turns) {
      const item = make("article", "", "console-turn");
      const request = make("div", "", "console-user-message");
      request.append(make("div", turn.request, "console-user-text"));
      const target = turn.monitoring ? null : current?.target ?? turn.route?.target;
      const refs = make("div", "", "console-attachments console-message-files");
      if (target) refs.append(referenceChip(target.type, targetText(target)));
      for (const file of turn.attachments) refs.append(referenceChip("file", file));
      for (const image of turn.contextEvidence?.images ?? turn.images ?? []) refs.append(referenceChip("image", image.name));
      for (const id of turn.skills ?? []) refs.append(referenceChip("skill", skillName(id)));
      if (refs.childElementCount) request.append(refs);
      item.append(request);
      if(turn.contextEvidence?.messagesSha256){
        const e=turn.contextEvidence,proof=make('details','','console-route console-context-evidence');
        const delivered=e.transport==='HTTP_RESPONSE'?`API 응답 확인 · HTTP ${e.httpStatus}`:e.transport==='DISPATCH_ATTEMPT'?'API 요청 시도':'API 전송 준비';
        proof.append(make('summary',`${delivered} · 전달 경로·파일·스킬 확인`));
        proof.append(make('p',`대상 · ${e.target?labels[e.target.type]+' '+e.target.name:'일반 대화'} · 공통 소유자 ${e.commonOwner}`));
        proof.append(make('p','업무 단계 실행: 미실행 · 아래는 모델에 전달한 단계 순서와 스킬·파일 원문 근거입니다.'));
        for(const pipeline of e.pipelines||[]){const block=make('details');block.append(make('summary',pipeline.name+' · '+pipeline.stages.length+'단계'));const list=make('ol');for(const stage of pipeline.stages)list.append(make('li',stage.name+' · '+stage.skills.join(', ')));block.append(list);proof.append(block);}
        const imageRefs = e.images?.length ? [['첨부 이미지', e.images]] : [];
        for(const [title,entries] of [['선택 파일',e.files||[]],...imageRefs,['직접 선택 스킬',e.selectedSkills||[]],['파이프라인 스킬 원문',e.pipelineSkills||[]]]){const block=make('details');block.append(make('summary',title+' · '+entries.length+'개'));const list=make('ul');for(const ref of entries)list.append(make('li',(ref.path||ref.name||ref.id)+' · SHA-256 '+ref.sha256));block.append(list);proof.append(block);}
        proof.append(make('p','전송 본문 SHA-256 · '+(e.payloadSha256||e.messagesSha256)));item.append(proof);
      }
      if(['enhanced','maximum'].includes(turn.contextEvidence?.quality?.mode)&&turn.contextEvidence.quality.requirements?.length){
        const q=turn.contextEvidence.quality,last=q.rounds?.filter(round=>round.review).at(-1)?.review;
        const statusText={met:'충족',partial:'부분',missing:'누락',wrong:'오류',na:'해당 없음'};
        const verdict={PASSED:'모든 항목 충족',UNRESOLVED:'남은 항목 있음',TIME_LIMITED:'시간 한도로 검토 후 전달',REVIEW_UNAVAILABLE:'자체 검토 미완료',CANCELLED:'취소됨',DRAFT_FAILED:'초안 실패',RATE_LIMITED:'요청 한도(429)로 추가 검토 없이 전달'}[q.status]??q.status;
        const met=last?last.results.filter(item=>item.status==='met'||item.status==='na').length:0;
        const check=make('details','','console-route console-quality');
        check.append(make('summary',`요구사항 점검 · ${last?met+'/'+q.requirements.length+' 충족':verdict} · 모델 호출 ${q.calls}회`));
        check.append(make('p',`${verdict} · ${q.requirementSource==='FALLBACK'?'규칙 기반 체크리스트':'모델 추출 체크리스트'} · 수정 ${q.rounds?.filter(round=>round.revision==='APPLIED').length??0}회 · ${q.reviewModel?'검토 모델 '+q.reviewModel+'의 판단이며':'모델 자체 검토이며'} 실행 검증이 아닙니다.`));
        const list=make('ul');
        for(const requirement of q.requirements){const result=last?.results.find(item=>item.id===requirement.id);list.append(make('li',`${requirement.id} ${result?statusText[result.status]:'미검토'} · ${requirement.text}${result?.fix?' → '+result.fix:''}`));}
        check.append(list);
        if(last?.issues?.length)check.append(make('p','남은 지적 · '+last.issues.join(' / ')));
        if(q.unknowns?.length)check.append(make('p','확인할 수 없는 정보 · '+q.unknowns.join(' / ')));
        if(q.checks?.length){const failed=q.checks.filter(entry=>!entry.ok);
          check.append(make('p',`자동 검사 ${q.checks.length-failed.length}/${q.checks.length} 통과 · 코드·JSON 구문, 표·JSON 형식, 응답 언어, 미완성 표시를 실제로 검사했습니다.`+(failed.length?' 실패 · '+failed.map(entry=>entry.detail).join(' / '):'')));}
        if(q.candidates?.length)check.append(make('p',`독립 초안 ${q.candidates.length}개 비교 · 선택 점수 ${q.candidates.map(entry=>entry.score+(entry.chosen?'(선택)':'')).join(', ')}${q.synthesis?' · 통합 '+({APPLIED:'반영',FAILED:'실패',REJECTED_PLACEHOLDER:'축약으로 거부',REJECTED_SHORTER:'짧아져 거부',REJECTED_REGRESSION:'자동 검사 악화로 거부'}[q.synthesis]??q.synthesis):''}`));
        item.append(check);
      }
      if (turn.source_files?.length) {
        const sourceDetails = make("details", "", "console-route");
        sourceDetails.open = true;
        const list = make("ul");
        for (const file of turn.source_files) list.append(make("li", file));
        sourceDetails.append(make("summary", "읽은 소스 · " + turn.source_files.length + "개"), list);
        item.append(sourceDetails);
      }
      if (turn.route) {
        const details = make("details", "", "console-route");
        const routeLabel = labels[turn.route.target.type] + " · " + turn.route.target.name;
        details.append(make("summary", (turn.route.selectedBy === "AUTOMATIC" ? "자동 선택 · " : "") + routeLabel));
        if (turn.route.execution === "HANDOFF_ONLY") {
          details.append(make("p", "등록된 파이프라인 · 실행 소유자 연결 대기", "console-note"));
        }
        if (turn.route.execution === "LOCAL_FILE_SCRIPT")
          details.append(make("p", "로컬 실행 어댑터 · 파일 상태 대조", "console-note"));
        for (const assignment of turn.route.assignments) {
          const row = make("div", "", "console-assignment");
          row.append(make("strong", assignment.employee || turn.route.target.name), make("p", assignment.instruction),
            make("p", "산출물 · " + assignment.expectedOutput), make("p", "완료 기준 · " + assignment.acceptance),
            make("small", assignment.businesses.join(" · ")));
          details.append(row);
        }
        for (const pipeline of turn.route.pipelines ?? []) {
          const pipelineDetails = make("details");
          pipelineDetails.append(make("summary", pipeline.name + " · " + pipeline.skills.length + "개 스킬"),
            make("p", pipeline.skills.join(" · "), "console-note"));
          details.append(pipelineDetails);
        }
        item.append(details);
      }
      const result = make("div", "", "console-result");
      if (turn.route?.activity?.length) {
        const steps = make("ol", "", "console-activity-trace");
        for (const phase of turn.route.activity) steps.append(make("li", activityLabels[phase]?.replace(/ 중$/u, "")));
        result.append(steps);
      }
      if (turn.output) {
        result.append(turn.monitoring ? make("pre", turn.output, "console-monitoring-output") : responseBody(turn.output));
        const copy = iconButton("copy", "응답 복사", () => void run(async () => {
          await window.navigator.clipboard.writeText(turn.output);
          copy.replaceChildren(svgIcon("done"));
          msg(status, "응답을 복사했습니다.");
          window.setTimeout(() => copy.replaceChildren(svgIcon("copy")), 1200);
        }));
        result.append(copy);
      }
      if (turn.status !== "COMPLETED") {
        const waiting = turn.status === "RUNNING";
        const label = waiting && turn.retryAt ? "재요청 대기" : states[turn.status] ?? turn.status;
        const feedback = make("p", turn.error ? explain(turn.error) : label, waiting ? "console-note console-waiting" : "console-note");
        feedback.setAttribute("role", "status");
        if (waiting) {
          const liveText = make("div", "", "console-stream-text");
          const activity = make("div", "", "console-live-activity");
          const elapsed = make("time", "", "console-elapsed");
          elapsed.setAttribute("aria-hidden", "true");
          activity.append(feedback, elapsed);
          result.append(activity, liveText);
          liveView = { id: turn.id, activity, feedback, liveText, targetText: "", frame: null, failures: 0 };
          const started = turn.started || Date.now();
          const updateElapsed = () => {
            const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000));
            const minutes = Math.floor(seconds / 60);
            msg(elapsed, minutes ? minutes + "분 " + seconds % 60 + "초" : seconds + "초");
          };
          updateElapsed();
          elapsedTimer = window.setInterval(updateElapsed, 500);
          updateLiveView(turn.progress, turn.retryAt);
        } else result.append(feedback);
        if (turn.retryAt) result.append(make("p", "다음 요청 가능 시간 " + new Date(turn.retryAt).toLocaleTimeString("ko-KR"), "console-note"));
      }
      item.append(result);
      transcript.append(item);
    }
    transcript.scrollTop = keepBottom ? transcript.scrollHeight : top;
  }
  function revealText(view, text, whenDone) {
    view.targetText = text;
    if (whenDone) view.whenDone = whenDone;
    if (view.frame !== null) return;
    const immediate = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
    function reveal() {
      if (liveView !== view) return;
      view.frame = null;
      const previous = view.liveText.textContent;
      const remaining = view.targetText.length - previous.length;
      const keepBottom = transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 56;
      if (immediate || !view.targetText.startsWith(previous)) msg(view.liveText, view.targetText);
      else if (remaining > 0) {
        const portion = Math.max(1, Math.ceil(remaining / (view.whenDone ? 18 : 11)));
        let end = previous.length + portion;
        const last = view.targetText.charCodeAt(end - 1);
        if (last >= 0xd800 && last <= 0xdbff) end++;
        msg(view.liveText, view.targetText.slice(0, end));
      }
      if (keepBottom) transcript.scrollTop = transcript.scrollHeight;
      if (view.liveText.textContent !== view.targetText) view.frame = window.requestAnimationFrame(reveal);
      else {
        const finished = view.whenDone;
        view.whenDone = null;
        finished?.();
      }
    }
    if (immediate) reveal();
    else view.frame = window.requestAnimationFrame(reveal);
  }

  function updateLiveView(progress, retryAt) {
    if (!liveView) return;
    const output = progress?.output ?? "";
    liveView.activity.dataset.state = retryAt ? "rate-wait" : output ? "writing" : "waiting";
    liveView.failures = 0;
    msg(liveView.feedback, retryAt ? "재요청 대기" :
      activityLabels[progress?.phase] ?? (output ? "응답 작성 중" : states.RUNNING));
    if (output && output !== liveView.targetText) revealText(liveView, output);
  }
  function observeProgress(sessionId, turnId, observe) {
    let timer, stopped = false;
    async function read() {
      if (stopped || disposed) return;
      try {
        const state = await call("turn-progress", { sessionId, turnId });
        if (!stopped && !disposed && state.progress) observe(state.progress);
      } catch { /* The main operation still returns the authoritative outcome. */ }
      if (!stopped && !disposed) timer = window.setTimeout(read, 150);
    }
    timer = window.setTimeout(read, 120);
    return () => { stopped = true; window.clearTimeout(timer); };
  }

  function stopPoll() { window.clearTimeout(poll); poll = null; }
  function pollSession(delay = 140) {
    stopPoll();
    if (disposed || !attached || !liveTurn()) return;
    const id = current.id, turnId = liveTurn().id;
    poll = window.setTimeout(async () => {
      try {
        const live = await call("turn-progress", { sessionId: id, turnId });
        if (disposed || !attached || current?.id !== id || liveTurn()?.id !== turnId) return;
        if (live.status === "RUNNING" || live.status === "PREPARING") {
          if (liveView?.id === turnId) updateLiveView(live.progress, live.retryAt);
          pollSession();
          return;
        }
        const next = await call("session", { id });
        if (disposed || !attached || current?.id !== id || liveTurn()?.id !== turnId) return;
        const finish = () => {
          if (disposed || !attached || current?.id !== id || liveTurn()?.id !== turnId) return;
          current = next;
          drawTranscript();
          drawControls();
        };
        const completed = next.turns.find(turn => turn.id === turnId);
        if (liveView?.id === turnId && completed?.output && completed.provider !== "local-script") {
          msg(liveView.feedback, "응답 작성 중");
          revealText(liveView, completed.output, finish);
        } else finish();
      } catch (error) {
        if (disposed || !attached || current?.id !== id || liveTurn()?.id !== turnId) return;
        if (liveView?.id === turnId) {
          liveView.failures++;
          liveView.activity.dataset.state = "reconnecting";
          msg(liveView.feedback, "상태 확인 연결이 끊겼습니다. 다시 확인 중");
        }
        pollSession(Math.min(4000, 250 * 2 ** Math.min(liveView?.failures ?? 1, 4)));
      }
    }, delay);
  }
  async function run(action) {
    try { await action(); }
    catch (error) { if (!disposed) msg(status, explain(error.code) ?? error.message); }
  }
  async function select(id) {
    if (submitting || current?.id === id) return;
    const marker = ++sequence;
    const next = await call("session", { id });
    if (disposed || marker !== sequence || !matches(next)) return;
    rememberDraft();
    current = next;
    workFolder = current.folder;
    const draft = drafts.get(id);
    prompt.value = draft?.prompt ?? "";
    fileNames = draft?.files ?? [];
    images = draft?.images ?? [];
    skillIds = draft?.skills ?? [];
    sizePrompt();
    pendingTurn = null;
    msg(status, "");
    drawSessions(); drawTranscript(true); drawControls(); pollSession();
    if (getSnapshot().desktopTools) void fileChanges.setSession(id);
    prompt.focus({ preventScroll: true });
  }
  function newSession() {
    monitoringTurns = [];
    rememberDraft();
    sequence++;
    stopPoll();
    current = null;
    workFolder = "";
    fileNames = [];
    images = [];
    skillIds = [];
    pendingTurn = null;
    prompt.value = "";
    sizePrompt();
    msg(status, "");
    drawSessions(); drawTranscript(true); drawControls();
    if (getSnapshot().desktopTools) void fileChanges.setSession(null);
  }
  async function saveSession(changes) {
    if (!current) return;
    const marker = sequence;
    const updated = await call("edit-session", { id: current.id, title: current.title, folder: current.folder,
      archived: current.archived, ...changes });
    if (disposed || marker !== sequence || current?.id !== updated.id) return false;
    current = updated;
    workFolder = current.folder;
    drawControls();
    await loadSessions({ reset: true });
    return !disposed && marker === sequence && current?.id === updated.id;
  }
  async function commitTitle() {
    if (!current || saveTitleButton.disabled) return;
    const original = sessionTitle.value;
    const marker = sequence;
    savingTitle = true;
    drawControls();
    try {
      if (await saveSession({ title: original.trim() })) {
        if (sessionTitle.value === original) {
          sessionTitle.value = current.title;
          saveTitleButton.replaceChildren(svgIcon("done"));
        }
        msg(status, "Title saved.");
      }
    } catch (error) {
      if (!disposed && marker === sequence) msg(status, explain(error.code) ?? error.message);
    } finally {
      savingTitle = false;
      if (!disposed) drawControls();
    }
  }
  sessionTitle.addEventListener("input", () => {
    saveTitleButton.replaceChildren(svgIcon("save"));
    updateTitleControls();
  });
  sessionTitle.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229 || event.repeat) return;
    event.preventDefault();
    void commitTitle();
  });
  async function createSession(name, marker) {
    const created = await call("create-session", { title: name, target: scope,
      folder: workFolder || defaultFolder, expectedRevision: getSnapshot().revision });
    if (marker !== sequence || disposed) return false;
    current = created;
    workFolder = created.folder;
    if (getSnapshot().desktopTools) await fileChanges.setSession(created.id,true);
    return true;
  }
  function chooseTarget(target){
    if(submitting||liveTurn())return;
    if(scopeKey(target)===scopeKey(current?.target??scope))return;
    const draft={text:prompt.value,files:[...fileNames],skills:[...skillIds],folder:workFolder};
    scope=target;newSession();prompt.value=draft.text;fileNames=draft.files;images=draft.images;skillIds=draft.skills;workFolder=draft.folder;
    sizePrompt();drawControls();void loadSessions({reset:true});onTargetChange(target);
  }
  function updatePickerControls() {
    directoryItems.inert = pickerLoading || pickerApplying;
    upFolder.disabled = pickerLoading || pickerApplying || !inspected || inspected.current === inspected.parent ||
      (pickerMode === "files" && typeof inspected.attachmentPath !== "string");
    folderGo.disabled = pickerLoading || pickerApplying;
    pickerConfirm.disabled = pickerLoading || pickerApplying || (pickerMode === "files" && !inspected);
    pickerClose.disabled = pickerApplying;
    pickerDismiss.disabled = pickerApplying;
  }
  function selectionRow(title, value, detail) {
    const checkbox = input("checkbox");
    checkbox.value = value;
    checkbox.checked = pickerSelection.has(value);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) pickerSelection.add(value);
      else pickerSelection.delete(value);
      updateSelectionCount();
    });
    checkbox.setAttribute("aria-label", title);
    const row = make("label", "", "console-picker-row");
    const text = make("span", "", "console-picker-row-text");
    text.append(make("span", title));
    if (detail && detail !== title) text.append(make("small", detail));
    row.append(svgIcon(pickerMode === "skills" ? "skill" : "file"), text, checkbox);
    return row;
  }
  function renderPickerItems() {
    const query = pickerSearch.value.trim().toLocaleLowerCase();
    directoryItems.replaceChildren();
    if (pickerMode === "skills") {
      const found = (getSnapshot()?.pieces ?? []).filter(piece => piece.availability === "AVAILABLE" &&
        [piece.name, piece.id, piece.descriptionKo].some(value => value?.toLocaleLowerCase().includes(query)));
      for (const piece of found.slice(0, 80)) directoryItems.append(selectionRow(piece.name, piece.id, piece.id));
      msg(pickerStatus, found.length > 80 ? "처음 80개를 표시합니다. 이름이나 ID로 검색하세요." : "");
    } else if (inspected) {
      const seen = inspected;
      const joined = name => seen.current.replace(/[\\/]$/u, "") + (seen.current.includes("\\") ? "\\" : "/") + name;
      const folders = pickerMode === "folder" || typeof seen.attachmentPath === "string" ? seen.folders : [];
      for (const name of folders.filter(name => name.toLocaleLowerCase().includes(query))) {
        const item = button("", () => void browse(joined(name)), "console-folder");
        item.append(svgIcon("folder"), make("span", name), svgIcon("chevron"));
        item.title = name;
        directoryItems.append(item);
      }
      if (pickerMode === "files") {
        for (const name of seen.files.filter(name => name.toLocaleLowerCase().includes(query))) {
          const relative = seen.attachmentPath ? seen.attachmentPath + "/" + name : name;
          directoryItems.append(selectionRow(name, relative));
        }
      }
      msg(pickerStatus, "");
    }
    if (!directoryItems.children.length) directoryItems.append(make("p", pickerMode === "folder" ?
      "하위 폴더가 없습니다." : "일치하는 항목이 없습니다.", "console-picker-empty"));
    directoryItems.scrollTop = 0;
  }
  async function browse(path) {
    const version = ++pickerVersion;
    const typedPath = directory.value;
    pickerLoading = true;
    updatePickerControls();
    try {
      const seen = await call("folders", pickerMode === "files" ? { path, attachmentRoot } : { path });
      if (disposed || !picker.open || version !== pickerVersion) return null;
      inspected = seen;
      if (directory.value === typedPath) directory.value = seen.current;
      directory.title = seen.current;
      pickerSearch.value = "";
      renderPickerItems();
      return seen;
    } catch (error) {
      if (picker.open && version === pickerVersion) msg(pickerStatus, explain(error.code) ?? error.message);
      return null;
    } finally {
      if (version === pickerVersion) {
        pickerLoading = false;
        updatePickerControls();
      }
    }
  }
  async function openPicker(mode) {
    pickerMode = mode;
    inspected = null;
    pickerSelection = new Set(mode === "skills" ? skillIds : mode === "files" ? fileNames : []);
    pickerSearch.value = "";
    pickerSearch.placeholder = mode === "skills" ? "스킬 이름 또는 ID" : "파일 또는 폴더 이름";
    msg(pickerStatus, "");
    attachmentRoot = workFolder || defaultFolder;
    directory.value = attachmentRoot;
    directory.title = attachmentRoot;
    directory.readOnly = mode !== "folder";
    folderGo.hidden = mode !== "folder";
    pickerPath.hidden = mode === "skills";
    pickerSearchField.hidden = mode === "folder";
    upFolder.hidden = mode === "skills";
    picker.dataset.mode = mode;
    const [title, icon, action] = pickerModes[mode];
    msg(pickerHeading, title);
    pickerIcon.replaceChildren(svgIcon(icon));
    msg(pickerConfirm, action);
    updateSelectionCount();
    directoryItems.replaceChildren();
    updatePickerControls();
    picker.showModal();
    if (mode === "skills") renderPickerItems();
    else await browse(directory.value);
    if (mode !== "folder" && picker.open) pickerSearch.focus();
  }
  const folderGo = iconButton("right", "경로 열기", () => void browse(directory.value), "console-path-go");
  const upFolder = button("상위 폴더", () => void browse(inspected.parent), "button quiet console-up");
  upFolder.prepend(svgIcon("send"));
  function updateSelectionCount() {
    msg(pickerCount, pickerMode === "folder" ? "" : `${pickerSelection.size} / 4개 선택`);
  }
  const pickerConfirm = button("선택 적용", () => void (async () => {
    pickerApplying = true;
    updatePickerControls();
    try {
      if (pickerMode !== "folder") {
        if (pickerSelection.size > 4) {
          msg(pickerStatus, pickerMode === "skills" ? errors.CONSOLE_INVALID_SKILL : "파일을 최대 4개 선택하세요.");
          return;
        }
        if (pickerMode === "skills") skillIds = [...pickerSelection];
        else fileNames = [...pickerSelection];
      } else {
        const selected = inspected && directory.value === inspected.current ? inspected : await browse(directory.value);
        if (!selected) return;
        const changed = selected.current !== (workFolder || defaultFolder);
        if (current && changed) {
          if (!await saveSession({ folder: selected.current })) return;
        } else workFolder = selected.current;
        if (changed) fileNames = [];
      }
      picker.close();
      drawControls();
      prompt.focus();
    } catch (error) { msg(pickerStatus, explain(error.code) ?? error.message); }
    finally { pickerApplying = false; updatePickerControls(); }
  })(), "button primary");
  const pickerHeader = make("header", "", "console-picker-header");
  const pickerHeading = make("h2");
  pickerHeading.id = "console-picker-title";
  const pickerIcon = make("span", "", "console-picker-icon");
  const pickerClose = iconButton("close", "닫기", () => picker.close());
  pickerHeader.append(pickerIcon, pickerHeading, pickerClose);
  const pickerPath = make("div", "", "console-path");
  pickerPath.append(field("폴더 경로", directory), folderGo);
  const pickerSearchField = field("목록 검색", pickerSearch);
  pickerSearchField.classList.add("console-picker-search");
  pickerSearch.addEventListener("input", renderPickerItems);
  const pickerNavigation = make("div", "", "console-picker-navigation");
  pickerNavigation.append(upFolder, pickerSearchField);
  const pickerBody = make("div", "", "console-picker-body");
  pickerBody.append(pickerPath, pickerNavigation, directoryItems, pickerStatus);
  const pickerActions = make("footer", "", "console-picker-actions");
  const pickerDismiss = button("취소", () => picker.close(), "button quiet");
  const pickerCount = make("span", "", "console-picker-count");
  pickerCount.setAttribute("aria-live", "polite");
  pickerActions.append(pickerCount, pickerDismiss, pickerConfirm);
  picker.append(pickerHeader, pickerBody, pickerActions);
  directory.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229 || folderGo.hidden || folderGo.disabled) return;
    event.preventDefault();
    void browse(directory.value);
  });
  picker.addEventListener("cancel", event => { if (pickerApplying) event.preventDefault(); });
  picker.addEventListener("close", () => { pickerVersion++; pickerLoading = false; });

  const deleteDialog = make("dialog", "", "console-picker console-delete-dialog");
  deleteDialog.setAttribute("aria-label", "Delete session");
  const deleteHeader = make("header", "", "console-picker-header");
  deleteHeader.append(svgIcon("trash"), make("h2", "Delete session"));
  const deleteBody = make("div", "", "console-delete-body");
  const deleteName = make("strong");
  const deleteStatus = make("p", "", "console-note");
  deleteStatus.setAttribute("role", "status");
  deleteBody.append(deleteName, make("p", "This permanently deletes the conversation."), deleteStatus);
  const deleteActions = make("footer", "", "console-picker-actions");
  const deleteCancel = button("Cancel", () => deleteDialog.close(), "button quiet");
  deleteCancel.autofocus = true;
  const deleteConfirm = button("Delete", () => void deleteCurrentSession(), "button danger");
  deleteActions.append(deleteCancel, deleteConfirm);
  deleteDialog.append(deleteHeader, deleteBody, deleteActions);
  deleteDialog.addEventListener("cancel", event => { if (deletingSession) event.preventDefault(); });
  async function deleteCurrentSession() {
    if (!current || deletingSession) return;
    const id = current.id;
    deletingSession = deleteConfirm.disabled = deleteCancel.disabled = true;
    try {
      await call("delete-session", { id });
      if (getSnapshot().desktopTools) void fileChanges.remove(id);
      deleteDialog.close();
      if (disposed) return;
      drafts.delete(id);
      if (current?.id === id) {
        current = null;
        newSession();
        prompt.focus({ preventScroll: true });
      }
      await loadSessions({ reset: true });
    } catch (error) {
      if (!disposed) msg(deleteStatus, explain(error.code) ?? error.message);
    } finally {
      deletingSession = deleteConfirm.disabled = deleteCancel.disabled = false;
      if (!disposed) drawControls();
    }
  }

  const fileDialog = make("dialog", "", "console-picker console-file-action");
  fileDialog.setAttribute("aria-label", "파일 작업 확인");
  const fileHeading = make("h2");
  const fileHeader = make("header", "", "console-picker-header");
  fileHeader.append(svgIcon("folder"), fileHeading);
  const fileBody = make("div", "", "console-delete-body");
  const fileTarget = make("strong");
  const filePreviewText = make("pre", "", "console-file-preview");
  const fileFeedback = make("p", "", "console-note");
  fileFeedback.setAttribute("role", "status");
  const fileActivity = make("ol", "", "console-activity-trace");
  fileBody.append(fileTarget, filePreviewText, fileFeedback, fileActivity);
  const fileFooter = make("footer", "", "console-picker-actions");
  const fileCancel = button("취소", () => fileDialog.close(), "button quiet");
  fileCancel.autofocus = true;
  const fileConfirm = button("파일 작업 실행", () => void confirmFileAction(), "button primary");
  fileFooter.append(fileCancel, fileConfirm);
  fileDialog.append(fileHeader, fileBody, fileFooter);
  let previewedFile;
  fileDialog.addEventListener("cancel", event => { if (fileConfirm.disabled) event.preventDefault(); });
  function showFileAction(fileAction, sessionId, turnId, requested) {
    previewedFile = { sessionId, turnId, requested };
    const operation = { create: "추가", replace: "변경", remove: "삭제" }[fileAction.kind];
    msg(fileHeading, "파일 " + operation + " 확인");
    msg(fileTarget, (workFolder || defaultFolder) + " / " + fileAction.relative);
    msg(filePreviewText, fileAction.kind === "remove" ? "선택한 파일을 영구 삭제합니다." : fileAction.content);
    msg(fileFeedback, "");
    fileActivity.replaceChildren();
    fileConfirm.className = fileAction.kind === "remove" ? "button danger" : "button primary";
    fileDialog.showModal();
  }
  async function confirmFileAction() {
    const preview = previewedFile;
    if (!preview || fileConfirm.disabled || current?.id !== preview.sessionId) return;
    fileCancel.disabled = fileConfirm.disabled = true;
    fileFeedback.classList.add("console-waiting");
    msg(fileFeedback, "파일 실행 요청을 보내는 중");
    const stop = observeProgress(preview.sessionId, preview.turnId, progress => {
      msg(fileFeedback, activityLabels[progress.phase]);
      fileActivity.replaceChildren(...(progress.steps ?? []).slice(0, -1)
        .map(phase => make("li", activityLabels[phase]?.replace(/ 중$/u, ""))));
    });
    try {
      const result = await call("apply-file", { sessionId: preview.sessionId, turnId: preview.turnId });
      if (disposed) return;
      fileDialog.close();
      if (current?.id !== result.id) return;
      current = result;
      if (prompt.value === preview.requested) prompt.value = "";
      pendingTurn = null;
      msg(status, "");
      sizePrompt();
      drawTranscript(true);
      drawControls();
      await loadSessions({ reset: true });
    } catch (error) {
      if (!disposed) msg(fileFeedback, explain(error.code) ?? error.message);
    } finally {
      stop();
      fileFeedback.classList.remove("console-waiting");
      fileCancel.disabled = fileConfirm.disabled = false;
    }
  }
  const sidebarHeader = make("div", "", "console-sidebar-header");
  sidebarHeader.append(make("h2", "대화 세션"), create);
  sidebar.append(sidebarHeader, sessionList, listStatus);
  const header = make("header", "", "console-header");
  const titleEditor = make("div", "", "console-title-editor");
  titleEditor.append(sessionTitle, saveTitleButton, deleteButton);
  header.append(titleEditor);
  const actions = make("div", "", "console-compose-actions");
  const folderName = make("span", "", "console-directory");
  folderButton.append(folderName);
  actions.append(addContext, imageInput, folderButton, send, cancel);
  const composeBox = make("div", "", "console-compose-box");
  composeBox.append(attachmentsLabel, prompt, actions);
  composer.append(composeBox, status);
  imageInput.addEventListener("change", () => {
    const files = [...imageInput.files];
    imageInput.value = "";
    if (!files.length || submitting || liveTurn() || readingImages) return;
    const total = [...images, ...files].reduce((bytes, image) => bytes + image.size, 0);
    if (images.length + files.length > 4 || total > 2 * maxImageBytes ||
        files.some(file => !imageTypes.includes(file.type) || !file.size || file.size > maxImageBytes || file.name.length > 140)) {
      msg(status, imageHelp);
      return;
    }
    const marker = sequence;
    readingImages = true;
    drawControls();
    void run(async () => {
      const selected = await Promise.all(files.map(file => new Promise((resolve, reject) => {
        const reader = new window.FileReader();
        reader.addEventListener("load", () => resolve({
          name: file.name, mime: file.type, size: file.size, base64: reader.result.split(",")[1],
        }));
        reader.addEventListener("error", () => reject(new Error("이미지 파일을 읽을 수 없습니다.")));
        reader.readAsDataURL(file);
      })));
      if (disposed || marker !== sequence) return;
      images = [...images, ...selected];
      msg(status, `${images.length}개 이미지를 첨부했습니다.`);
    }).finally(() => {
      readingImages = false;
      if (!disposed) drawControls();
    });
  });
  prompt.addEventListener("input", () => { sizePrompt(); updateSend(); });
  prompt.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229 || event.repeat) return;
    event.preventDefault();
    if (!send.disabled) composer.requestSubmit();
  });
  composer.addEventListener("submit", event => {
    event.preventDefault();
    if (submitting || readingImages || liveTurn() || current?.archived || !prompt.value.trim()) return;
    const requested = prompt.value;
    const monitoring = isMonitoringCommand(requested);
    const files = [...fileNames];
    const skills = [...skillIds];
    const imageUploads = images.map(({name, mime, base64}) => ({name, mime, base64}));
    if (!monitoring && (skills.length || files.some(file => file.includes("/"))) && getSnapshot().commandConsoleReferences !== true) {
      msg(status, "선택한 스킬과 하위 폴더 파일을 보내려면 대시보드를 재시작한 뒤 새로고침하세요.");
      return;
    }
    const revision = getSnapshot().revision;
    const marker = sequence;
    submitting = true;
    drawControls(); drawSessions();
    status.classList.add("console-waiting");
    msg(status, monitoring ? "모니터링 조회 중" : "요청을 준비하는 중");
    void run(async () => {
      if (monitoring) {
        const output = await runMonitoringCommand(requested, {get,post});
        if (disposed || marker !== sequence) return;
        monitoringTurns = [...monitoringTurns, {sessionId:current?.id ?? null, request:requested, output,
          attachments:[], status:"COMPLETED", monitoring:true, started:Date.now()}].slice(-8);
        if (prompt.value === requested) prompt.value = "";
        msg(status, "");
        sizePrompt();
        drawTranscript(true);
        return;
      }
      if (!current && !(await createSession(requested.trim().replace(/\s+/gu, " ").slice(0, 60), marker))) return;
      const id = current.id;
      const fingerprint = JSON.stringify([id, requested, files, skills, imageUploads]);
      if (pendingTurn?.fingerprint !== fingerprint) pendingTurn = { fingerprint, id: window.crypto.randomUUID() };
      const turnId = pendingTurn.id;
      const stop = observeProgress(id, turnId, progress => {
        if (marker === sequence && progress.phase === "READING_FILES") msg(status, activityLabels.READING_FILES);
      });
      let sent;
      try { sent = await call("send", { sessionId: id, turnId, prompt: requested, files, skills, expectedRevision: revision,
        ...(imageUploads.length ? { images: imageUploads } : {}) }); }
      finally { stop(); }
      if (disposed || marker !== sequence || current?.id !== id) return;
      if (sent.fileAction) {
        msg(status, "");
        showFileAction(sent.fileAction, id, turnId, requested);
        return;
      }
      if (prompt.value === requested) prompt.value = "";
      fileNames = [];
      images = [];
      skillIds = [];
      pendingTurn = null;
      if (!current.turns.some(turn => turn.id === turnId)) {
        current.turns.push({ id: turnId, request: requested, attachments: files, skills, images: imageUploads.map(({name}) => ({name})), source_files: sent.source_files,
          route: sent.route, status: "RUNNING", started: Date.now() });
      }
      msg(status, "");
      sizePrompt();
      drawTranscript(true);
      drawControls();
      pollSession();
      await loadSessions({ reset: true });
    }).finally(() => {
      status.classList.remove("console-waiting");
      submitting = false;
      if (!disposed) { drawControls(); drawSessions(); }
    });
  });

  main.append(header, transcript, composer);
  panel.append(sidebar, main, picker, deleteDialog, fileDialog);
  const tools = make("section", "", "console-tools");
  tools.setAttribute("aria-label", "브라우저 및 Git 작업 도구");
  tools.append(browserView.element, fileChanges.element);
  drawTranscript();
  return {
    addSkill(id) {
      if (!attached || submitting || liveTurn() || current?.archived) return;
      if (!getSnapshot()?.pieces?.some(piece => piece.id === id && piece.availability === "AVAILABLE")) {
        msg(status, errors.CONSOLE_SKILL_UNAVAILABLE);
      } else if (!skillIds.includes(id)) {
        if (skillIds.length >= 4) msg(status, errors.CONSOLE_INVALID_SKILL);
        else {
          skillIds = [...skillIds, id];
          msg(status, "");
          drawControls();
        }
      }
      prompt.focus();
    },
    attach(container, selected = null) {
      const changed = scopeKey(scope) !== scopeKey(selected);
      const refresh = !attached || changed;
      const moved = panel.parentNode !== container;
      attached = true;
      if (moved) container.append(panel);
      if (getSnapshot().desktopTools) {
        container.append(tools);
        browserView.setActive(true);
      }
      scope = selected;
      if (changed) {
        sessions = [];
        nextCursor = null;
        if (current ? !matches(current) : true) newSession();
        sessionList.scrollTop = 0;
      }
      drawControls();
      sizePrompt();
      if (!scope && (refresh || moved)) prompt.focus({ preventScroll: true });
      if (refresh) {
        if (getSnapshot().desktopTools && !changed) void fileChanges.setSession(current?.id ?? null);
        void loadSessions({ reset: true });
        if (current && matches(current) && !submitting) {
          void run(async () => {
            const next = await call("session", { id: current.id });
            if (attached && current?.id === next.id) {
              current = next;
              drawTranscript(); drawControls(); pollSession();
            }
          });
        }
      }
    },
    detach() { attached = false; browserView.setActive(false); stopPoll(); window.clearInterval(elapsedTimer); elapsedTimer = null; },
    async loadProfile() {
      try { showProfile(await call("profile")); }
      catch (error) { msg(configStatus, explain(error.code) ?? error.message); }
    },
    dispose() {
      disposed = true; stopPoll(); window.clearInterval(elapsedTimer);
      browserView.dispose();
      if (picker.open) picker.close();
      if (deleteDialog.open) deleteDialog.close();
      if (fileDialog.open) fileDialog.close();
      panel.remove(); config.remove();
    },
  };
}
