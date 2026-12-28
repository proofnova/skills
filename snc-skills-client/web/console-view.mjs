import {integrationCompletion,integrationMentions,integrationReference,normalizeIntegrationName} from './integration-reference.mjs';
import {isMonitoringCommand,runMonitoringCommand} from "./monitoring-command.mjs";
import {createFileChangesView} from './file-changes-view.mjs';
import {materialIcon,materialIcons} from './appearance.mjs';
import {createBrowserView} from './browser-view.mjs';
import {codeBlocks,fileProposals,isRemoval,mentionedPaths,nameFromLine,relativeInstruction,relativePath,writtenPaths} from './file-proposals.mjs';
import {targetBrief,workRequest} from './work-command.mjs';
import {loading} from './loading.mjs';
import {isEvent,toast} from './toast.mjs';
import {createPromptHistory,historyKey} from './prompt-history.mjs';
import {earlierStart,pageView,pinnedStart,runPage,stepPage,turnPage,withNewest,withOlder} from './transcript-pages.mjs';

const labels = { project: "프로젝트", employee: "직원", business: "업무" };
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
const maxImageBytes = 2 * 1024 * 1024;
const imageHelp = "PNG, JPG, WebP 이미지를 최대 4개까지 첨부할 수 있습니다. 이미지당 2MB, 합계 4MB입니다.";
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
// Short names for the step trail shown while an answer is being prepared.
const stepNames = {
  READING_FILES: "소스 읽기", FILE_PREFLIGHT: "파일 확인", FILE_RUNNING: "스크립트 실행", FILE_VERIFYING: "결과 확인",
  ANALYZING_REQUIREMENTS: "요구사항 정리", DRAFTING: "답변 작성", REVIEWING: "검토", REVISING: "보완",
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
  integration: ["M10 13.5a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7l-1.7 1.7", "M14 10.5a4 4 0 0 0-5.7 0l-3.1 3.1a4 4 0 1 0 5.7 5.7l1.7-1.7"],
  skill: ["m12 3 2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z"],
  business: ["M4 8h16v12H4zM9 8V4h6v4M4 13h16"],
  employee: ["M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2"],
  project: ["M3 7 12 3l9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4"],
  save: ["M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M7 3v6h10V3M7 21v-8h10v8"],
  close: ["m6 6 12 12M18 6 6 18"],
  edit: ["M4 20h4L19 9l-4-4L4 16v4z", "m13.5 6.5 4 4"],
  right: ["M4 12h15m-6-6 6 6-6 6"],
  chevron: ["m9 18 6-6-6-6"],
  trash: ["M3 6h18M9 6V3h6v3M5 6l1 14h12l1-14M10 10v6m4-6v6"],
  debug: ["M9 9h6v8a3 3 0 0 1-6 0z", "M10 6a2 2 0 0 1 4 0v3h-4z", "M4 12h5M15 12h5M5 18l4-2M19 18l-4-2M5 7l4 2M19 7l-4 2"],
};
const errors = {
  CONSOLE_PROVIDER_REQUIRED: "설정에서 AI API 연결을 저장하거나 SNC 관리자에게 서버 모델 연결을 요청하세요.",
  CONSOLE_API_KEY_UNAVAILABLE: "설정에서 AI API 키를 확인하세요.",
  CONSOLE_INVALID_URL: "http:// 또는 https://로 시작하는 주소를 입력하세요 (아이디·비밀번호·? 없이).",
  CONSOLE_INVALID_PROFILE: "모델과 설정 범위를 확인하세요.",
  CONSOLE_BUSY: "다른 요청이 진행 중입니다. 응답을 기다리거나 기존 요청을 취소하세요.",
  CONSOLE_STORAGE_LIMIT: "대화 세션이 최대 250개까지 찼습니다. 쓰지 않는 세션을 삭제한 뒤 다시 시도하세요.",
  CONSOLE_PRIVATE_FOLDER: "이 폴더는 작업 폴더로 선택할 수 없습니다.",
  CONSOLE_INVALID_FOLDER: "존재하는 절대 폴더 경로를 입력하세요.",
  CONSOLE_INVALID_ATTACHMENT: "UTF-8 텍스트 파일을 첨부하세요. 파일당 최대 24KB입니다.",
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
  PROVIDER_HTTP_429: "API 제공자가 요청을 제한했습니다 (429). 동시 요청 수를 줄이고 기다리며 다시 요청했지만 아직 제한 중입니다.",
  PROVIDER_QUOTA_EXHAUSTED: "API 제공자가 할당량 소진을 알렸습니다.",
  PROVIDER_USAGE_LIMIT: "API 요금제의 사용량 한도(시간당·주간)에 도달했습니다. 한도가 초기화된 뒤 다시 요청하세요.",
  PROVIDER_TLS_CERTIFICATE_ERROR: "API 서버의 HTTPS 인증서를 확인할 수 없습니다. 주소, 인증서 만료일과 운영체제의 CA 신뢰 설정을 확인하세요.",
  PROVIDER_CONNECTION_OR_RESPONSE_ERROR: "API에 연결하지 못했거나 응답 형식을 읽을 수 없습니다.",
  PROVIDER_INVALID_MODELS: "이 주소에서 OpenAI 호환 모델 목록을 받지 못했습니다.",
  PROVIDER_STREAM_INTERRUPTED: "응답 스트림이 끊겼습니다. 받은 부분을 표시합니다.",
  PROVIDER_STREAM_ERROR: "제공자가 스트림을 중단했습니다.",
};
const explain = code => errors[code] ?? (/^PROVIDER_HTTP_\d+$/u.test(code ?? "") ? "API가 HTTP " + code.slice(14) + " 응답을 반환했습니다." : code);

export function createConsoleView({ document, getSnapshot, get, post, onTargetChange=()=>{} }) {
  const window = document.defaultView;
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
  const call = (action, data = {}, options) => post("/api/console/" + action, data, options);
  // A refresh of what is already shown: read in the background, not covered by the loading screen.
  const quietly = { background: true };
  // What was read before is shown at once when it is opened again, then brought up to date quietly: sessions by id
  // (the 30 opened last) and the session list of each page (프로젝트·직원·업무 tag it with their own target).
  const sessionCache = new Map(), listCache = new Map();
  const keepSession = value => {
    if (!value?.id) return value;
    sessionCache.delete(value.id);
    sessionCache.set(value.id, value);
    while (sessionCache.size > 30) sessionCache.delete(sessionCache.keys().next().value);
    return value;
  };
  // The session's work folder on this PC: chosen from the prompt or in Git 및 파일 변경점, shown next to the
  // session title and in the session list, and used by Git, file changes and file saving.
  let sessionFolder = null, sessionFolders = {}, draftFolder = null;
  const folderName = folder => folder ? folder.split(/[\\/]/u).filter(Boolean).at(-1) ?? folder : "";
  // Each session's folder (and a new session's: the folder chosen last) is known before the file list is read, and
  // kept on this PC: the prompt shows the folder at once — on start, on switching sessions — and never asks for a
  // folder again while the list (Git, a big folder) is still being read.
  const folderMemory = "snc.console.folders";
  try {
    const kept = JSON.parse(window.localStorage.getItem(folderMemory) ?? "null");
    if (kept && typeof kept === "object") { sessionFolders = kept.sessions && typeof kept.sessions === "object" ? kept.sessions : {}; draftFolder = typeof kept.draft === "string" ? kept.draft : null; }
  } catch {}
  const keepFolders = () => {
    try { window.localStorage.setItem(folderMemory, JSON.stringify({ sessions: Object.fromEntries(Object.entries(sessionFolders).slice(-300)), draft: draftFolder })); } catch {}
  };
  let folderLoading = Promise.resolve();
  const fileChanges = createFileChangesView({document,post,onFolder(folder) {
    sessionFolder = folder;
    if (current?.id) {
      if (folder) sessionFolders = { ...sessionFolders, [current.id]: folder };
    } else draftFolder = folder;
    keepFolders();
    drawFolder();
  }});
  // The folder known for a session (null: a new session) shown at once; the file list read after corrects it.
  function folderFor(id) {
    sessionFolder = id ? sessionFolders[id] ?? null : draftFolder;
    drawFolder();
  }
  function loadFolder(id, start = false) {
    folderLoading = Promise.resolve(fileChanges.setSession(id, start)).catch(() => {});
    return folderLoading;
  }
  const browserView = createBrowserView({document,post});
  const button = (title, handler, cls = "button secondary") => {
    const element = make("button", title, cls);
    element.type = "button";
    element.addEventListener("click", handler);
    return element;
  };
  // The prompt's status line: what just happened (queued, delivered, an error) pops up at the top as well.
  const msg = (element, value) => {
    element.textContent = value ?? "";
    if (element.classList?.contains("console-compose-status") && isEvent(value)) toast(value);
  };
  let disposed = false;

  const panel = make("div", "", "console-panel");
  // What is done in the command prompt window (sending, its sessions) covers only this window while it loads: the rest
  // of the app stays usable.
  panel.dataset.loadingScope = "";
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
  const integrationChips = make("div", "", "console-integration-chips");
  const completionPanel = make("div", "", "console-integration-picker");
  completionPanel.hidden = true;
  const completionTitle = make("div", "MCP & API 연결", "console-integration-picker-label");
  const completionList = make("div", "", "console-integration-list");
  completionList.id = "snc-console-integration-options";
  completionList.setAttribute("role", "listbox");
  completionList.setAttribute("aria-label", "MCP 및 API 연결 목록");
  const completionNote = make("p", "", "console-integration-note");
  completionNote.setAttribute("role", "status");
  completionPanel.append(completionTitle, completionList, completionNote);
  prompt.setAttribute("aria-autocomplete", "list");
  prompt.setAttribute("aria-controls", completionList.id);
  const status = make("p", "", "console-note console-compose-status");
  status.setAttribute("role", "status");
  const picker = make("dialog", "", "console-picker");
  picker.setAttribute("aria-label", "스킬 선택");
  picker.dataset.mode = "skills";
  const directoryItems = make("div", "", "console-folder-list");
  const pickerSearch = input("search");
  const pickerStatus = make("p", "", "console-note");
  pickerStatus.setAttribute("role", "status");

  // tags: file and folder tags ({path, kind: "file"|"folder"}), from @ (relative to the work folder) or the + menu
  // (absolute): Codex is pointed to them with the request and reads them itself.
  // picked: a 업무·직원·프로젝트 chosen in the command prompt itself (pickTarget; that page has no target of its own).
  let sessions = [], current = null, scope = null, scopeLocked = false, scopeChosen = false, attachments = [], images = [], skillIds = [], tags = [], picked = null;
  let submitting = false, poll = null, sequence = 0, attached = false;
  let activity = null, activityTarget = null;
  // The board a session's work is for (지식 지도, 리소스 지도 …): each its own work browser. Set for the next new
  // session by a hand-over (startRequests), then kept with the session.
  const sessionBrowsers = new Map((() => { try { return JSON.parse(window.localStorage.getItem("snc.sessionBrowsers") ?? "[]"); } catch { return []; } })());
  const keepSessionBrowsers = () => { try { window.localStorage.setItem("snc.sessionBrowsers", JSON.stringify([...sessionBrowsers].slice(-200))); } catch {} };
  let nextBrowserKey = null, nextBrowserUrl = null;
  // The next work starts a new conversation (다시 이어서 하기 from a past step).
  let nextPrompt = null;
  // Work runs of a session not read yet (older than the oldest one read): session id → how many.
  const runsLeft = new Map();
  // The line a work gone back to a past step starts with (shown as a note, not as the user's request).
  const rewindLine = /^↩ 요청 제한으로 멈춘 작업을 .* 단계 직전으로 되돌려 다시 합니다/u;
  // The app's work shows in a conversation about it (its 업무) or in a new one, not in unrelated sessions.
  let revealActivity = false;
  // Where the app's work goes now: a press (reveal) on an unrelated session opens a new one for it, once 명령 프롬프트 is
  // on screen; else it is kept at the end of the conversation it belongs to.
  function placeActivity() {
    if (!activity) return;
    const reveal = revealActivity && attached;
    if (reveal) {
      revealActivity = false;
      if (!activityHere()) { newSession(); picked = activityTarget ? namedTarget(activityTarget) : null; drawControls(); drawTranscript(true); }
    }
    if (!activityHere()) { activity.remove(); return; }
    const atBottom = transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 56;
    if (activity.parentNode !== transcript) transcript.append(activity);
    if (reveal && !activity.hidden) activity.scrollIntoView({block: 'nearest'});
    else if (atBottom) transcript.scrollTop = transcript.scrollHeight;
  }
  const activityHere = () => Boolean(activity) && (!current || !activityTarget || current.target?.id === activityTarget.id);
  // Instructions sent while an answer was coming (see drawQueue), per session.
  const queued = new Map();
  let draining = false;
  const queueView = make("ol", "", "console-queue");
  queueView.setAttribute("aria-label", "대기 중인 지시");
  let pickerSelection = new Set();
  let titleSessionId = null, savingTitle = false;
  let deletingSession = false;
  let nextCursor = null, pageVersion = 0, loadingPage = false, readingImages = false;
  let liveView = null;
  let elapsedTimer = null;
  const drafts = new Map();
  let connections = null, connectionsRequest, connectionFetchFailed = false;
  let completion = null, completionItems = [], completionIndex = 0;
  let pathResults = null, pathFolder = null, pathQuery = null, pathTimer = 0;
  const matches = item => !scope || (item.target?.type === scope.type && item.target?.id === scope.id);
  let monitoringTurns = [];
  // Work-agent runs (work-agent.mjs), kept per session; finished ones are also stored by the app.
  let workTurns = [];
  // A long session opens with its last part (transcript-pages.mjs): the start of what is drawn (null: the newest
  // page, until the session is open; -Infinity: all, as for a new conversation), and whether older turns are being read.
  let windowFrom = -Infinity, readingOlder = false, olderFailed = 0;
  const liveTurn = () => current?.turns.find(turn => turn.status === "RUNNING");
  // A browser task started from the prompt, still running in this session.
  const scopeKey = value => value ? value.type + ":" + value.id : "";
  function rememberDraft() {
    if (!current) return;
    if (prompt.value || attachments.length || images.length || skillIds.length || tags.length)
      drafts.set(current.id, { prompt: prompt.value, files: [...attachments], images: [...images], skills: [...skillIds], tags: [...tags] });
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
  // A file or folder's icon: Material Icon Theme's colored one when chosen (설정 › 화면), else the line icon.
  function fileIcon(icon, name) {
    return (icon === "file" || icon === "folder") && materialIcons() ? materialIcon(document, name, icon) : svgIcon(icon);
  }
  function referenceChip(icon, text, remove) {
    const chip = remove ? button("", remove, "console-attachment") : make("span", "", "console-attachment");
    chip.dataset.kind = icon;
    chip.title = text;
    chip.append(fileIcon(icon, text), make("span", text));
    if (remove) {
      chip.setAttribute("aria-label", text + (icon === "integration" ? " 연결 제거" : " 첨부 제거"));
      chip.append(svgIcon("close"));
    }
    return chip;
  }
  // A file or folder tag, shown relative to the work folder when it is inside it (the full path on hover).
  function tagLabel(tag) {
    const folder = sessionFolder;
    if (folder && tag.path.length > folder.length && tag.path.startsWith(folder) && /^[\\/]/u.test(tag.path.slice(folder.length)))
      return tag.path.slice(folder.length + 1).replaceAll("\\", "/");
    return tag.path;
  }
  function tagChip(tag, remove) {
    const chip = referenceChip(tag.kind === "folder" ? "folder" : "file", tagLabel(tag), remove);
    chip.classList.add("console-tag");
    const relative = !/^(?:[A-Za-z]:)?[\\/]/u.test(tag.path);
    chip.title = (tag.kind === "folder" ? "폴더 태그 · " : "파일 태그 · ") + (relative && sessionFolder ? sessionFolder + " › " : "") + tag.path;
    if (remove) chip.setAttribute("aria-label", tagLabel(tag) + " 태그 제거");
    return chip;
  }
  const tagKey = tag => tag.kind + ":" + tag.path.toLowerCase();
  function mergeTags(list, more) {
    const merged = new Map(list.map(tag => [tagKey(tag), tag]));
    for (const tag of more) if (merged.size < 20 || merged.has(tagKey(tag))) merged.set(tagKey(tag), { path: tag.path, kind: tag.kind });
    return [...merged.values()];
  }
  function addTags(more) {
    const next = mergeTags(tags, more);
    if (next.length === 20 && more.some(tag => !next.some(kept => tagKey(kept) === tagKey(tag)))) msg(status, "태그는 한 번에 20개까지 붙일 수 있습니다.");
    tags = next;
    drawControls();
  }
  // 파일 태그·폴더 태그 (+ menu): the system dialog, opening in the work folder; several can be chosen at once.
  async function pickTags(kind) {
    try {
      const result = await post("/api/local-changes/pick-paths", { id: current?.id ?? null, kind });
      if (result?.paths?.length) addTags(result.paths);
    } catch (error) { msg(status, error.message); }
    prompt.focus({ preventScroll: true });
  }
  function drawIntegrationChips() {
    const locked = submitting || Boolean(liveTurn()) || Boolean(current?.archived);
    const known = new Map((connections ?? []).map(item => [normalizeIntegrationName(item.name), item]));
    const chips = [];
    for (const mention of integrationMentions(prompt.value)) {
      const connection = known.get(normalizeIntegrationName(mention.name));
      if (!connection?.enabled) continue;
      const remove = !locked && !mention.incomplete ? () => {
        const text = prompt.value;
        const skipSpace = (mention.start === 0 || /\s/u.test(text[mention.start-1])) && text[mention.end] === " ";
        prompt.setRangeText("", mention.start, mention.end + Number(skipSpace), "start");
        closeCompletion();
        prompt.focus({ preventScroll: true });
        updatePrompt();
      } : null;
      chips.push(referenceChip("integration", connection.name, remove));
    }
    integrationChips.replaceChildren(...chips);
    if (chips.length) attachmentsLabel.append(integrationChips);
    else integrationChips.remove();
  }
  // Typing / at the start of the prompt lists the commands it understands (with their English spellings for search).
  const slashCommands = [
    { name: "/목표", aliases: ["/goal"], description: "목표를 정하고 달성될 때까지 진행 (예: /목표 로그인 E2E 통과)" },
    { name: "/에이전트", aliases: ["/agent", "/작업"], description: "에이전트가 작업 폴더에서 직접 실행" },
    { name: "/규모", aliases: ["/size", "/level"], description: "작업 규모 1–50을 직접 지정 (예: /규모 12 README 정리, /규모 42 결제 모듈 이전)" },
    { name: "/단기", aliases: ["/short"], description: "규모 8: 계획 없이 바로 처리하고 빨리 끝냄" },
    { name: "/장기", aliases: ["/long"], description: "규모 38: 성공 기준·검토를 거쳐 끝까지 진행" },
    { name: "/시간", aliases: ["/time"], description: "정한 시간 안에 끝내도록 진행 (예: /시간 30분 로그인 화면 추가, /시간 2시간 /목표 결제 E2E 통과)" },
    { name: "/예상", aliases: ["/estimate"], description: "작업하지 않고 예상 개발 시간과 단계별 시간만 (예: /예상 결제 모듈 리팩터링)" },
    { name: "/대화", aliases: ["/chat"], description: "실행하지 않고 답변만" },
    { name: "/빠르게", aliases: ["/quick", "/fast"], description: "검토 없이 빠른 답변" },
    { name: "/꼼꼼히", aliases: ["/full", "/자세히"], description: "요구사항 점검·검토·보완을 거친 답변" },
  ];
  function slashCompletion(text, caret) {
    const typed = /^\/(\S*)$/u.exec(text.slice(0, caret));
    // Only while it can still become a command (a path such as /home/… is left alone).
    if (!typed || !slashCommands.some(item => [item.name, ...item.aliases].some(name => name.slice(1).toLowerCase().includes(typed[1].toLowerCase())))) return null;
    return { kind: "slash", start: 0, end: caret + (/^\S*/u.exec(text.slice(caret))?.[0].length ?? 0), query: typed[1].toLowerCase() };
  }
  function closeCompletion() {
    completion = null;
    pathQuery = null; pathResults = null; pathFolder = null;
    completionPanel.hidden = true;
    prompt.removeAttribute("aria-activedescendant");
  }
  function completionSelection(index, scroll = false) {
    completionIndex = index;
    for (const [i, option] of [...completionList.children].entries())
      option.setAttribute("aria-selected", String(i === index));
    const option = completionList.children[index];
    if (option) {
      prompt.setAttribute("aria-activedescendant", option.id);
      if (scroll) option.scrollIntoView({ block: "nearest" });
    } else prompt.removeAttribute("aria-activedescendant");
  }
  function renderCompletion() {
    if (!completion) return;
    msg(completionTitle, completion.kind === "slash" ? "명령어" : "MCP & API 연결");
    if (completion.kind === "slash") {
      completionItems = slashCommands.filter(item => [item.name, ...item.aliases].some(name => name.slice(1).toLowerCase().includes(completion.query)));
      completionList.replaceChildren(...completionItems.map((item, index) => {
        const option = make("div", "", "console-integration-option console-slash-option");
        option.id = "snc-console-integration-option-" + index;
        option.setAttribute("role", "option");
        option.dataset.index = String(index);
        option.append(make("strong", item.name, "console-slash-name"), make("span", item.description, "console-integration-protocol"));
        return option;
      }));
      msg(completionNote, completionItems.length ? "" : "일치하는 명령이 없습니다.");
      completionList.hidden = !completionItems.length;
      completionSelection(0);
      return;
    }
    // @: the user's connections (MCP & API) and the files and folders of the work folder (a path typed with / or .
    // lists only those).
    msg(completionTitle, completion.kind === "path" ? "파일·폴더 태그" : !scope ? "연결 · 업무·직원·프로젝트 · 스킬 · 파일·폴더" : "연결 · 스킬 · 파일·폴더");
    const query = normalizeIntegrationName(completion.query);
    const linked = completion.kind === "path" ? [] : (connections ?? []).filter(item => item.enabled && normalizeIntegrationName(item.name).includes(query))
      .sort((a,b) => Number(!normalizeIntegrationName(a.name).startsWith(query)) - Number(!normalizeIntegrationName(b.name).startsWith(query)));
    completionItems = [...linked, ...(completion.kind === "path" ? [] : [...targetChoices(query, query ? 6 : 9), ...skillChoices(query, 6)]),
      ...(pathResults ?? []).map(item => ({ ...item, tag: true }))];
    completionList.replaceChildren(...completionItems.map((item, index) => {
      const option = make("div", "", "console-integration-option" + (item.tag ? " console-path-option" : ""));
      option.id = "snc-console-integration-option-" + index;
      option.setAttribute("role", "option");
      option.dataset.index = String(index);
      const label = make("span", "", "console-integration-option-label");
      if (item.tag) {
        label.append(fileIcon(item.kind === "folder" ? "folder" : "file", item.path), make("span", item.path));
        option.append(label, make("span", item.kind === "folder" ? "폴더" : "파일", "console-integration-protocol"));
        return option;
      }
      if (item.pick) {
        option.classList.add("console-pick-option");
        label.append(svgIcon(item.pick === "skill" ? "skill" : item.type), make("span", item.name));
        option.append(label, make("span", item.pick === "skill" ? (skillIds.includes(item.id) ? "스킬 · 선택됨" : "스킬") : labels[item.type], "console-integration-protocol"));
        return option;
      }
      label.append(svgIcon("integration"), make("span", item.name));
      option.append(label, make("span", item.protocol === "mcp" ? "MCP" : item.protocol === "auto" ? "자동 감지" : "HTTP API", "console-integration-protocol"));
      return option;
    }));
    const noFolder = pathResults !== null && pathFolder === null;
    const linkNote = connectionsRequest ? "등록한 연결을 불러오는 중…" : connectionFetchFailed ? "연결 목록을 불러오지 못했습니다." :
      connections?.some(item => item.enabled) ? "일치하는 연결이 없습니다." : "MCP & API 탭에서 사용할 연결을 등록하세요.";
    const note = completionItems.length ? (noFolder ? "작업 폴더를 선택하면 그 안의 파일·폴더도 찾습니다." : "")
      : pathResults === null ? "파일·폴더를 찾는 중…"
      : noFolder ? (completion.kind === "path" ? "" : linkNote + " ") + "작업 폴더를 선택하면 그 안의 파일·폴더도 찾습니다."
      : completion.kind === "path" ? "일치하는 파일·폴더가 없습니다." : "일치하는 연결·파일·폴더가 없습니다.";
    msg(completionNote, note);
    completionList.hidden = !completionItems.length;
    completionSelection(0);
  }
  // 업무·직원·프로젝트 whose name holds what follows @ (the command prompt page only; required common 업무 left out),
  // names starting with it first.
  function targetChoices(query, limit) {
    if (scope) return [];
    const snapshot = getSnapshot() ?? {};
    const all = [...(snapshot.workflows ?? []).filter(item => !item.required).map(item => ({ type: "business", item })),
      ...(snapshot.employees ?? []).map(item => ({ type: "employee", item })), ...(snapshot.projects ?? []).map(item => ({ type: "project", item }))];
    return all.map(({ type, item }) => ({ pick: "target", type, id: item.id, name: item.name ?? item.id, key: normalizeIntegrationName(String(item.name ?? item.id)) }))
      .filter(item => !query || item.key.includes(query) || normalizeIntegrationName(item.id).includes(query))
      .sort((a, b) => Number(!a.key.startsWith(query)) - Number(!b.key.startsWith(query))).slice(0, limit);
  }
  function skillChoices(query, limit) {
    return (getSnapshot()?.pieces ?? []).filter(piece => piece.availability === "AVAILABLE" &&
      (!query || [piece.name, piece.id].some(value => normalizeIntegrationName(String(value ?? "")).includes(query))))
      .slice(0, query ? limit : 3).map(piece => ({ pick: "skill", id: piece.id, name: piece.name ?? piece.id }));
  }
  // Files and folders of the work folder matching what follows @ (app: file-changes find-paths), asked once the
  // typing pauses briefly; the last list stays shown until the new one comes.
  function findPaths(query) {
    if (query === pathQuery) return;
    pathQuery = query;
    window.clearTimeout(pathTimer);
    pathTimer = window.setTimeout(() => {
      post("/api/local-changes/find-paths", { id: current?.id ?? null, query }, { background: true }).then(result => {
        if (query !== pathQuery || disposed) return;
        pathResults = Array.isArray(result?.paths) ? result.paths : [];
        pathFolder = result?.folder ?? null;
        renderCompletion();
      }, () => {
        if (query !== pathQuery || disposed) return;
        pathResults = []; pathFolder = null;
        renderCompletion();
      });
    }, 60);
  }
  // A path after @ (with / . and the like, which connection names do not have).
  function pathCompletion(text, caret) {
    const match = /(?<![\p{L}\p{N}_.@/\\-])@([^\s@"`]{0,160})$/u.exec(text.slice(0, caret));
    if (!match) return null;
    const suffix = /^[^\s@"`]*/u.exec(text.slice(caret))[0];
    return { kind: "path", start: match.index, end: caret + suffix.length, query: match[1] };
  }
  function loadConnections() {
    if (connectionsRequest) return;
    connectionFetchFailed = false;
    connectionsRequest = get("/api/integrations/list", connections ? quietly : undefined).then(data => {
      connections = data.connections;
    }).catch(() => { connections = null; connectionFetchFailed = true; }).finally(() => {
      connectionsRequest = null;
      if (disposed || !attached) return;
      drawIntegrationChips();
      renderCompletion();
    });
  }
  function updateCompletion() {
    const next = prompt.selectionStart === prompt.selectionEnd && !submitting && !liveTurn() && !current?.archived
      ? slashCompletion(prompt.value, prompt.selectionStart) ?? integrationCompletion(prompt.value, prompt.selectionStart) ?? pathCompletion(prompt.value, prompt.selectionStart) : null;
    if (!next) return closeCompletion();
    if (!next.kind && !completion && (connections === null || connectionFetchFailed)) loadConnections();
    if (next.kind !== "slash") {
      // A file tag replaces the whole path written after @ (a connection name stops at . or /).
      next.pathEnd = pathCompletion(prompt.value, prompt.selectionStart)?.end ?? next.end;
      findPaths(next.query);
    }
    completion = next;
    completionPanel.hidden = false;
    renderCompletion();
  }
  function chooseIntegration(index) {
    const item = completionItems[index];
    if (!completion || !item) return;
    if (completion.kind === "slash") {
      prompt.setRangeText(item.name + " ", completion.start, completion.end, "end");
      closeCompletion();
      prompt.focus({ preventScroll: true });
      updatePrompt();
      return;
    }
    if (item.pick) {
      // The @name text goes; the 업무·직원·프로젝트 or skill shows as a tag above the prompt.
      const {start, end} = completion;
      const skip = prompt.value[end] === " " && (start === 0 || /\s/u.test(prompt.value[start - 1])) ? 1 : 0;
      prompt.setRangeText("", start, end + skip, "start");
      closeCompletion();
      if (item.pick === "skill") {
        if (!skillIds.includes(item.id) && skillIds.length >= 4) msg(status, errors.CONSOLE_INVALID_SKILL);
        else if (!skillIds.includes(item.id)) { skillIds = [...skillIds, item.id]; drawControls(); }
      } else pickTarget({ type: item.type, id: item.id, name: item.name });
      prompt.focus({ preventScroll: true });
      updatePrompt();
      return;
    }
    if (item.tag) {
      // The @path text goes and the file or folder shows as a tag above the prompt.
      const {start} = completion, end = Math.max(completion.end, completion.pathEnd ?? completion.end);
      const skip = prompt.value[end] === " " && (start === 0 || /\s/u.test(prompt.value[start - 1])) ? 1 : 0;
      prompt.setRangeText("", start, end + skip, "start");
      closeCompletion();
      addTags([{ path: item.path, kind: item.kind }]);
      prompt.focus({ preventScroll: true });
      updatePrompt();
      return;
    }
    const {start,end} = completion;
    const following = prompt.value[end];
    const separator = following && /[\s.,:;!?)}\]]/u.test(following) ? "" : " ";
    const text = integrationReference(item.name) + separator;
    if (prompt.value.length - (end - start) + text.length > prompt.maxLength) return;
    prompt.setRangeText(text, start, end, "end");
    closeCompletion();
    prompt.focus({ preventScroll: true });
    updatePrompt();
  }
  function updatePrompt() {
    sizePrompt();
    updateSend();
    drawIntegrationChips();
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
  // 세션 진단: why a session broke — each run's state, its Codex conversation (continued or new, the record file),
  // the model server's 429s, and the problems found; copied or saved as a file to look at or send.
  const debugButton = iconButton("debug", "세션 진단", () => void openDebug(), "console-debug-session");
  const addContext = make("details", "", "console-context-menu");
  const addContextToggle = make("summary", "", "console-icon");
  addContextToggle.setAttribute("aria-label", "파일·폴더·이미지·스킬 추가");
  addContextToggle.title = "파일·폴더·이미지·스킬 추가 (@로 작업 폴더의 파일·폴더도 찾을 수 있습니다)";
  addContextToggle.append(svgIcon("plus"));
  const addContextChoices = make("div", "", "console-context-choices");
  // 파일 첨부 sends a file's content; 파일 태그·폴더 태그 point Codex to a path it reads itself (any size, whole folders).
  for (const [mode, icon, title] of [["target", "business", "업무·직원·프로젝트 선택"], ["files", "file", "파일 첨부"], ["tag-file", "file", "파일 태그"], ["tag-folder", "folder", "폴더 태그"], ["images", "image", "이미지 첨부"], ["skills", "skill", "스킬 선택"]]) {
    const choice = button(title, () => {
      addContext.open = false;
      if (mode==="target") openTargetPicker();
      else if (mode==="files") fileInput.click();
      else if (mode==="tag-file" || mode==="tag-folder") void pickTags(mode==="tag-folder" ? "folder" : "file");
      else if (mode==="images") {
        if (getSnapshot()?.commandConsoleImages === true) imageInput.click();
        else msg(status, "이미지를 첨부하려면 SNC 서버를 업데이트하세요.");
      }
      else openSkillPicker();
    }, "console-context-choice");
    choice.prepend(svgIcon(icon));
    if (mode.startsWith("tag-")) choice.title = (mode === "tag-folder" ? "폴더" : "파일") + "를 경로 태그로 붙입니다. Codex가 직접 읽습니다(크기 제한 없음).";
    // 업무·직원·프로젝트 are picked here in the command prompt only (their own pages have theirs).
    if (mode === "target") { choice.dataset.mode = "target"; choice.title = "이 요청을 진행할 업무·직원·프로젝트를 고릅니다(명령 프롬프트 화면에서만)."; }
    addContextChoices.append(choice);
  }
  addContextToggle.addEventListener("click", () => {
    const targetChoice = addContextChoices.querySelector('[data-mode="target"]');
    if (targetChoice) targetChoice.hidden = Boolean(scope);
  });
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
  // Stops what is running in this session: an answer, or a task (Codex).
  async function stopCurrent() {
    const turn = liveTurn();
    if (turn) { await call("cancel", { sessionId: current.id, turnId: turn.id }); return; }
    const working = runningWork();
    if (!working || working.stopping) return;
    working.stopping = true;
    // Still starting (the request is being routed): it stops as soon as it has started.
    if (!working.work.id) { updateSend(); return; }
    updateSend();
    await post("/api/work-agent/stop", { id: working.work.id }).catch(error => { working.stopping = false; msg(status, error.message); });
  }
  const cancel = iconButton("stop", "중지", () => void run(stopCurrent), "console-send");


  function sizePrompt() {
    prompt.style.height = "auto";
    prompt.style.height = Math.min(prompt.scrollHeight + 2, 192) + "px";
  }
  function updateSend() {
    // While a request is being prepared the button still takes the next instruction: it waits in the queue.
    send.disabled = readingImages || Boolean(current?.archived) || !prompt.value.trim();
    // One button, as in Codex: while an answer is coming it stops it, and once something is typed it sends (the
    // instruction then waits in the queue).
    const busy = Boolean(liveTurn() || runningWork());
    send.hidden = busy && !prompt.value.trim();
    cancel.hidden = !busy || !send.hidden;
    cancel.disabled = Boolean(runningWork()?.stopping);
  }
  function updateTitleControls() {
    sessionTitle.disabled = submitting || deletingSession || Boolean(liveTurn());
    saveTitleButton.disabled = sessionTitle.disabled || savingTitle || !sessionTitle.value.trim() ||
      sessionTitle.value.trim() === current?.title;
    deleteButton.disabled = sessionTitle.disabled || savingTitle;
    debugButton.disabled = !current;
  }
  function drawControls() {
    const active = current?.target ?? scope ?? picked;
    header.hidden = !current;
    if ((current?.id ?? null) !== titleSessionId) {
      titleSessionId = current?.id ?? null;
      sessionTitle.value = current?.title ?? "";
      saveTitleButton.replaceChildren(svgIcon("save"));
    }
    titleEditor.hidden = !current;
    updateTitleControls();
    const busy = Boolean(liveTurn());
    // Like Codex, the box stays open while an answer is coming: what is sent then waits in the queue.
    const locked = submitting;
    const remove = handler => locked ? null : handler;
    attachmentsLabel.replaceChildren(
      // A page's default (nothing picked there): the request picks its own of that kind when sent.
      ...(active ? [referenceChip(active.type, !current?.target && scope && !scopeChosen ? labels[active.type] + " · 요청으로 자동 선택" : targetText(active),
        scopeLocked ? null : remove(() => active === picked ? pickTarget(null) : chooseTarget(null)))] : []),
      ...attachments.map(({name}) => referenceChip("file", name, remove(() => {
        attachments = attachments.filter(file => file.name !== name);
        drawControls();
      }))),
      ...tags.map(tag => tagChip(tag, remove(() => {
        tags = tags.filter(item => item !== tag);
        drawControls();
        prompt.focus({ preventScroll: true });
      }))),
      ...images.map(image => {
        const chip = referenceChip("image", image.name, remove(() => {
          images = images.filter(item => item !== image);
          drawControls();
          prompt.focus({ preventScroll: true });
        }));
        const preview = make("img", "", "console-image-preview");
        preview.alt = "";
        preview.src = `data:${image.mime};base64,${image.base64}`;
        chip.firstElementChild.replaceWith(preview);
        return chip;
      }),
      ...skillIds.map(id => referenceChip("skill", skillName(id), remove(() => {
        skillIds = skillIds.filter(skill => skill !== id);
        drawControls();
      }))),
    );
    drawIntegrationChips();
    if (locked) closeCompletion();
    updateSend();
    prompt.placeholder = busy ? "답변 중입니다 · 보내면 대기열에 넣고 끝나면 이어서 보냅니다 (Esc: 중지)"
      : runningWork() ? "작업 중입니다 · 보내면 대기열에 넣고 끝나면 이어서 보냅니다 (Esc: 중지)"
      : "무엇을 도와드릴까요? 목표는 /목표 … 로 등록합니다";
    drawQueue();
    if (!busy && !runningWork() && !submitting && queued.get(current?.id)?.length) window.setTimeout(drainQueue, 250);
    addContext.inert = locked;
    if (locked) addContext.open = false;
    create.disabled = submitting;
  }

  function drawSessions() {
    const top = sessionList.scrollTop;
    sessionList.replaceChildren();
    for (const item of sessions) {
      const row = make("div", "", "console-session-row");
      const itemButton = button(item.title, () => void run(() => select(item.id)), "console-session");
      itemButton.title = item.title + (sessionFolders[item.id] ? "\n작업 폴더 · " + sessionFolders[item.id] : "");
      if (sessionFolders[item.id]) itemButton.append(make("small", "📁 " + folderName(sessionFolders[item.id]), "console-session-folder"));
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
      const value = await call("sessions", { target, cursor: reset ? null : nextCursor }, reset && sessions.length ? quietly : undefined);
      if (disposed || version !== pageVersion) return;
      const existing = new Set(sessions.map(item => item.id));
      sessions = reset ? value.sessions : [...sessions, ...value.sessions.filter(item => !existing.has(item.id))];
      nextCursor = value.nextCursor;
      listCache.set(scopeKey(target), { sessions, nextCursor });
      void fileChanges.folders(sessions.map(item => item.id)).then(result => {
        if (disposed) return;
        sessionFolders = { ...sessionFolders, ...(result.folders ?? {}) };
        if (result.selected !== undefined) draftFolder = result.selected ?? draftFolder;
        keepFolders();
        if (!current && !sessionFolder && draftFolder) folderFor(null);
        drawSessions();
      }, () => {});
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
  // The conversation scrolled (or wheeled, when it is too short to scroll) to its top: the part above it.
  // After a failed read, scrolling tries again only after a pause (the button at the top tries at once).
  const olderByScroll = () => { if (attached && Date.now() - olderFailed > 3000) void run(loadOlder); };
  transcript.addEventListener("scroll", () => { if (transcript.scrollTop < 160) olderByScroll(); });
  transcript.addEventListener("wheel", event => { if (event.deltaY < 0 && transcript.scrollTop <= 0) olderByScroll(); }, { passive: true });

  // Inline Markdown: **bold**, *italic*, ~~strike~~, `code` and [text](link) (shown as text with its address).
  function inlineText(node, text) {
    const pattern = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\x60[^\x60\n]+\x60|~~[^~\n]+~~|\[[^\]\n]+\]\([^)\s]+\)|(?<![\w*])\*[^*\n]+\*(?![\w*])|(?<![\w_])_[^_\n]+_(?![\w_]))/u;
    for (const part of text.split(pattern)) {
      if (!part) continue;
      if (/^(\*\*|__).+\1$/u.test(part) && part.length > 4) { const strong = make("strong"); inlineText(strong, part.slice(2, -2)); node.append(strong); }
      else if (part.charCodeAt(0) === 96 && part.charCodeAt(part.length - 1) === 96 && part.length > 2) node.append(make("code", part.slice(1, -1)));
      else if (part.startsWith("~~") && part.endsWith("~~") && part.length > 4) node.append(make("del", part.slice(2, -2)));
      else if (/^\[[^\]]+\]\([^)]+\)$/u.test(part)) {
        const [, label, address] = /^\[([^\]]+)\]\(([^)]+)\)$/u.exec(part);
        const link = make("span", label, "console-md-link");
        link.title = address;
        node.append(link);
      } else if (/^([*_]).+\1$/u.test(part) && part.length > 2) node.append(make("em", part.slice(1, -1)));
      else node.append(part);
    }
  }
  // Markdown tables (| a | b | with a |---| row) become real tables, as in the downloaded .md result.
  const tableRow = line => /^\s*\|.*\|\s*$/u.test(line);
  const tableCells = line => line.trim().replace(/^\|/u, "").replace(/\|$/u, "").split(/(?<!\\)\|/u).map(cell => cell.trim().replace(/\\\|/gu, "|"));
  const tableRule = line => tableRow(line) && tableCells(line).every(cell => /^:?-{3,}:?$/u.test(cell));
  function markdownTable(rows) {
    const wrap = make("div", "", "console-table-wrap");
    const table = make("table");
    const align = tableCells(rows[1]).map(cell => cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : "");
    const head = make("thead"), headRow = make("tr");
    tableCells(rows[0]).forEach((cell, index) => { const th = make("th"); inlineText(th, cell); if (align[index]) th.style.textAlign = align[index]; headRow.append(th); });
    head.append(headRow);
    const bodyRows = make("tbody");
    for (const row of rows.slice(2)) {
      const tr = make("tr");
      tableCells(row).forEach((cell, index) => { const td = make("td"); inlineText(td, cell); if (align[index]) td.style.textAlign = align[index]; tr.append(td); });
      bodyRows.append(tr);
    }
    table.append(head, bodyRows);
    wrap.append(table);
    return wrap;
  }
  // Code boxes copy in one click; a box that names its file (```js path=src/app.js) also saves it with the
  // same save icon as the session title.
  // The Clipboard API refuses when the window is not focused; a selected hidden text area is the fallback.
  async function copyText(value) {
    // The app's clipboard first (the page's own may be refused when the window is not focused or not allowed).
    try { if ((await post("/api/clipboard/write", { text: value }))?.copied === true) return true; } catch {}
    try { await window.navigator.clipboard.writeText(value); return true; } catch {}
    const area = make("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;top:-1000px;opacity:0";
    document.body.append(area);
    area.select();
    try { return document.execCommand("copy"); } catch { return false; } finally { area.remove(); }
  }
  function copyButton(text, label = "코드 복사") {
    const control = iconButton("copy", label, () => void copyText(text()).then(copied => {
      if (!copied) { msg(status, "복사하지 못했습니다. 내용을 선택해 복사하세요."); return; }
      control.replaceChildren(svgIcon("done"));
      msg(status, "복사했습니다.");
      window.setTimeout(() => control.replaceChildren(svgIcon("copy")), 1200);
    }), "console-code-copy");
    return control;
  }
  function codeBox(info, code, options) {
    const box = make("div", "", "console-code");
    const bar = make("div", "", "console-code-bar");
    const named = /(?:^|\s)(?:path|file|파일)\s*[=:]\s*("[^"]+"|'[^']+'|\S+)/iu.exec(info);
    const name = named ? relativePath(named[1]) : options.above ? nameFromLine(options.above) : null;
    bar.append(make("span", name ?? (info.split(/\s+/u)[0] || "코드"), "console-code-label"));
    if (!name && options.onSave && !/^browser\b/iu.test(info)) {
      // Any code can be saved under a name typed here (into the session's work folder).
      const saveAs = iconButton("save", "다른 이름으로 저장", () => {
        form.hidden = !form.hidden;
        if (!form.hidden) { field.value ||= options.suggestName?.(info) ?? ""; field.focus(); field.select(); }
      }, "console-code-save");
      const form = make("form", "", "console-code-saveas");
      form.hidden = true;
      const field = make("input");
      field.placeholder = "작업 폴더 안 경로 (예: src/app.js)";
      field.setAttribute("aria-label", "저장할 경로");
      const confirm = make("button", "저장", "console-change-button");
      confirm.type = "submit";
      form.append(field, confirm);
      form.addEventListener("submit", event => {
        event.preventDefault();
        const target = relativePath(field.value);
        if (!target) { msg(status, "작업 폴더 안의 상대 경로를 입력하세요."); return; }
        options.onSave({ name: target, content: code.textContent + "\n" });
      });
      bar.append(saveAs);
      box.append(form);
    }
    if (name && options.onSave) {
      const state = options.saveState?.(name), removal = isRemoval(info);
      const save = iconButton(state === "saved" ? "done" : removal ? "trash" : "save",
        state === "saved" ? name + (removal ? " 삭제됨" : " 저장됨") : name + (removal ? " 삭제" : " 저장"),
        () => options.onSave({ name, content: removal ? null : code.textContent + "\n" }), "console-code-save");
      save.disabled = state === "saving" || state === "saved";
      bar.append(save);
    }
    bar.append(copyButton(() => code.textContent));
    const pre = make("pre");
    pre.append(code);
    box.prepend(bar);
    box.append(pre);
    return box;
  }
  // A text that is entirely JSON (or one ```json block) is shown by its structure: objects as fields, lists of
  // records as tables, plain lists as bullets. The original stays one click away.
  function wholeJson(text) {
    const trimmed = String(text ?? "").trim().replace(/^\x60{3,}\s*json\s*\n([\s\S]*?)\n\x60{3,}$/iu, "$1").trim();
    if (!/^[[{]/u.test(trimmed)) return undefined;
    try { const value = JSON.parse(trimmed); return value && typeof value === "object" ? value : undefined; } catch { return undefined; }
  }
  const scalar = value => value === null ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);
  function jsonView(value, depth = 0) {
    if (Array.isArray(value)) {
      if (!value.length) return make("p", "(비어 있음)", "console-note");
      const records = value.every(item => item && typeof item === "object" && !Array.isArray(item));
      const keys = records ? [...new Set(value.flatMap(Object.keys))] : [];
      if (records && keys.length <= 8 && value.every(item => Object.values(item).every(field => field === null || typeof field !== "object" ||
          (Array.isArray(field) && field.every(entry => typeof entry !== "object"))))) {
        const wrap = make("div", "", "console-table-wrap"), table = make("table"), head = make("tr"), rows = make("tbody");
        for (const key of keys) head.append(make("th", key));
        for (const item of value) {
          const row = make("tr");
          for (const key of keys) { const cell = make("td"); inlineText(cell, Array.isArray(item[key]) ? item[key].join(", ") : scalar(item[key] ?? "")); row.append(cell); }
          rows.append(row);
        }
        const thead = make("thead");
        thead.append(head);
        table.append(thead, rows);
        wrap.append(table);
        return wrap;
      }
      const list = make(records ? "ol" : "ul");
      for (const item of value) {
        const entry = make("li");
        if (item && typeof item === "object") entry.append(jsonView(item, depth + 1)); else inlineText(entry, scalar(item));
        list.append(entry);
      }
      return list;
    }
    const fields = make("dl", "", "console-json-fields");
    for (const [key, field] of Object.entries(value)) {
      const term = make("dt", key), detail = make("dd");
      if (field && typeof field === "object") detail.append(jsonView(field, depth + 1)); else inlineText(detail, scalar(field));
      fields.append(term, detail);
    }
    return fields;
  }
  function responseBody(text, options = {}) {
    const json = wholeJson(text);
    if (json !== undefined) {
      const body = make("div", "", "console-response-text console-json");
      body.append(jsonView(json));
      const raw = make("details", "", "console-json-raw");
      const code = make("code");
      code.textContent = JSON.stringify(json, null, 2);
      raw.append(make("summary", "원본 JSON"), codeBox("json", code, {}));
      body.append(raw);
      return body;
    }
    const body = make("div", "", "console-response-text");
    let paragraph = null, list = null, fence = null, above = "";
    const lines = text.split(/\r?\n/u);
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const marker = line.match(/^\s{0,3}(\x60{3,}|~{3,})(.*)$/u);
      if (fence) {
        if (marker && marker[1][0] === fence.marker[0] && marker[1].length >= fence.marker.length && !marker[2].trim()) fence = null;
        else fence.code.append((fence.lines++ ? "\n" : "") + line);
        continue;
      }
      if (!marker && line.trim()) above = line;
      if (tableRow(line) && tableRule(lines[index + 1] ?? "")) {
        let end = index + 2;
        while (end < lines.length && tableRow(lines[end])) end++;
        body.append(markdownTable(lines.slice(index, end)));
        paragraph = list = null;
        index = end - 1;
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.+)$/u);
      const rule = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/u.test(line);
      const quote = line.match(/^\s{0,3}>\s?(.*)$/u);
      const bullet = !rule && line.match(/^\s*(?:([-*+])|(\d+)[.)])\s+(.+)$/u);
      if (marker || heading || bullet || rule || quote || !line.trim()) paragraph = null;
      if (!bullet) list = null;
      if (rule) { body.append(make("hr")); continue; }
      if (quote) {
        // Consecutive quoted lines form one block, rendered with the same rules.
        let end = index;
        while (end + 1 < lines.length && /^\s{0,3}>/u.test(lines[end + 1])) end++;
        const inner = lines.slice(index, end + 1).map(item => item.replace(/^\s{0,3}>\s?/u, "")).join("\n");
        const block = make("blockquote");
        block.append(...responseBody(inner, options).childNodes);
        body.append(block);
        index = end;
        continue;
      }
      if (marker) {
        const code = make("code");
        // A block closed on the same line (```delete path=old.txt```) has no body and opens nothing.
        const closed = /^(.*?)\s*\x60{2,}\s*$/u.exec(marker[2]);
        if (!closed) fence = { marker: marker[1], code, lines: 0 };
        let info = (closed ? closed[1] : marker[2]).trim();
        // A one-line browser step (```browser 네이버에 날씨 검색```): the words after "browser" are its body.
        const step = closed && /^browser\s+(\S.*)$/iu.exec(info);
        if (step) { info = "browser"; code.append(step[1]); }
        body.append(codeBox(info, code, { ...options, above }));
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
        const task = /^\[([ xX])\]\s+(.*)$/u.exec(bullet[3]);
        if (task) { li.className = "console-md-task"; li.append(make("span", task[1].trim() ? "☑" : "☐", "console-md-check")); }
        inlineText(li, task ? task[2] : bullet[3]);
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

  // The session's turns with its work runs and lookups, oldest first; chatTurn: one of the session's own (read in pages).
  function transcriptItems() {
    return [...(current?.turns ?? []), ...monitoringTurns.filter(turn => turn.sessionId === (current?.id ?? null)),
      ...workTurns.filter(turn => turn.sessionId === (current?.id ?? null) && !turn.work.rewound)]
      .sort((left, right) => left.started - right.started);
  }
  const chatTurn = turn => !turn.monitoring;
  // What is still unread above: the session's own turns and its work runs.
  const unread = () => ({ turnsBefore: current?.turnsBefore, runsBefore: runsLeft.get(current?.id) ?? 0, chat: chatTurn });
  const transcriptPage = () => pageView(transcriptItems(), { from: windowFrom, ...unread() });
  // Once the session is open (its turns and work runs read), what is drawn starts there: turns added later are drawn
  // below it, and the top stays.
  function pinWindow() {
    if (windowFrom === null) windowFrom = pinnedStart(transcriptItems(), unread());
  }
  // The work runs before the oldest one read, a page of them (those that left the store come from its archive).
  async function readOlderRuns(id) {
    const oldest = Math.min(...workTurns.filter(turn => turn.sessionId === id && turn.work.id).map(turn => turn.started));
    const page = await post("/api/work-agent/list", { sessionId: id, limit: runPage, ...(Number.isFinite(oldest) ? { before: oldest } : {}) });
    if (disposed) return;
    for (const run of page.runs ?? []) if (!workTurns.some(turn => turn.work.id === run.id)) workTurns.push(workTurnOf(id, run));
    runsLeft.set(id, Number.isSafeInteger(page.runsBefore) && (page.runs ?? []).length ? page.runsBefore : 0);
  }
  // Scrolled to the top: one page more of the conversation above, read first when not read yet; what was on screen
  // stays where it was.
  async function loadOlder() {
    if (readingOlder || !current || !transcriptPage().hidden) return;
    const id = current.id;
    readingOlder = true;
    try {
      let step = earlierStart(transcriptItems(), { from: windowFrom, ...unread() });
      if (step.fetch) {
        const failed = error => {
          olderFailed = Date.now();
          const again = transcript.querySelector(".console-older");
          if (again) again.disabled = false;
          throw error;
        };
        if (current.turnsBefore) {
          const page = await call("session", { id, limit: turnPage, before: current.turns[0]?.id }, quietly).catch(failed);
          if (disposed || current?.id !== id) return;
          current = keepSession(withOlder(current, page));
        }
        if (runsLeft.get(id)) {
          await readOlderRuns(id).catch(failed);
          if (disposed || current?.id !== id) return;
        }
        step = earlierStart(transcriptItems(), { from: windowFrom, ...unread(), read: true });
      }
      windowFrom = step.from;
    } finally { readingOlder = false; }
    if (!disposed && current?.id === id) drawTranscript(false, { keepFromBottom: true });
  }
  // keepFromBottom: turns were added above; the view stays on what it showed.
  function drawTranscript(forceBottom = false, { keepFromBottom = false } = {}) {
    const all = transcriptItems();
    const page = pageView(all, { from: windowFrom, ...unread() });
    const turns = page.turns;
    const keepBottom = !keepFromBottom && (forceBottom || transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 56);
    const top = transcript.scrollTop, fromBottom = transcript.scrollHeight - transcript.scrollTop;
    window.clearInterval(elapsedTimer);
    elapsedTimer = null;
    liveView = null;
    transcript.replaceChildren();
    if (page.hidden) {
      // Scrolling to the top reads them as well; the button is there for the keyboard and a conversation too short to scroll.
      const older = button("이전 대화 더 보기 · " + page.hidden + "개", () => { older.disabled = true; void run(loadOlder); }, "console-more console-older");
      older.style.alignSelf = "center";
      older.disabled = readingOlder;
      transcript.append(older);
    }
    if (!all.length) {
      const welcome = make("div", "", "console-welcome");
      const icon = make("span", "›_", "console-welcome-icon");
      icon.setAttribute("aria-hidden", "true");
      welcome.append(icon, make("h2", "어떤 작업을 할까요?"), make("p", "+ 버튼에서 파일·폴더·이미지·스킬을 붙이고, @로 연결과 작업 폴더의 파일·폴더를 찾을 수 있습니다."));
      transcript.append(welcome);
    }
    for (const turn of turns) {
      const item = make("article", "", "console-turn");
      // A work gone back to a past step goes on below it: one line, not a request of the user's.
      if (turn.work && rewindLine.test(turn.request ?? "")) {
        item.classList.add("console-work-turn");
        const note = make("p", turn.request, "console-rewind-note");
        note.dataset.rewindNote = "";
        item.append(note, workResult(turn));
        transcript.append(item);
        continue;
      }
      const request = make("div", "", "console-user-message");
      request.append(make("div", turn.request, "console-user-text"));
      const target = turn.monitoring ? null : current?.target ?? turn.route?.target;
      const refs = make("div", "", "console-attachments console-message-files");
      if (target) refs.append(referenceChip(target.type, targetText(target)));
      for (const file of turn.attachments) refs.append(referenceChip("file", file));
      for (const tag of turn.tags ?? []) refs.append(tagChip(tag));
      for (const image of turn.contextEvidence?.images ?? turn.images ?? []) refs.append(referenceChip("image", image.name));
      for (const id of turn.skills ?? []) refs.append(referenceChip("skill", skillName(id)));
      for (const entry of turn.contextEvidence?.integrations ?? [])
        refs.append(referenceChip("integration", entry.name));
      if (refs.childElementCount) request.append(refs);
      // 여기로 되돌아가기 on a request of the work conversation (not while a work goes on, not on ones read from the archive).
      if (turn.work?.id && turn.work.status !== "RUNNING" && !turn.work.archived && !runningWork() && !liveTurn()) {
        const back = make("button", "↩", "console-rewind-here");
        back.type = "button";
        back.title = "이 요청 직전으로 되돌아가기";
        back.setAttribute("aria-label", "이 요청 직전으로 되돌아가기");
        back.dataset.rewindHere = turn.work.id;
        back.addEventListener("click", () => openRewind(turn));
        request.append(back);
      }
      item.append(request);
      if (turn.agent) {
        item.append(agentResult(turn, turn === turns.at(-1)));
        transcript.append(item);
        continue;
      }
      if (turn.work) {
        item.classList.add("console-work-turn");
        item.append(workResult(turn));
        transcript.append(item);
        continue;
      }
      if (turn.files) {
        const result = make("div", "", "console-result");
        result.append(filePlanView(turn.key, turn.files));
        item.append(result);
        transcript.append(item);
        continue;
      }
      if(turn.contextEvidence?.messagesSha256){
        const e=turn.contextEvidence,proof=make('details','','console-route console-context-evidence');
        const delivered=e.transport==='HTTP_RESPONSE'?`API 응답 확인 · HTTP ${e.httpStatus}`:e.transport==='DISPATCH_ATTEMPT'?'API 요청 시도':'API 전송 준비';
        proof.append(make('summary',`${delivered} · 전달 경로·첨부·스킬 확인`));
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
      const integrations=turn.contextEvidence?.integrations??[];
      if(integrations.length){
        const details=make('details','','console-route console-integration-evidence');
        details.open=true;
        details.append(make('summary','연결 호출 '+integrations.length+'건'));
        const list=make('ul');
        for(const result of integrations)list.append(make('li',
          result.name+' · '+(result.protocol==='mcp'?'MCP':'HTTP API')+' · '+(result.operation?result.operation+' · ':'')+(result.ok?'성공':'실패')+
          (result.status?' · HTTP '+result.status:'')+(result.truncated?' · 일부 응답':'')));
        details.append(list);item.append(details);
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
        details.append(make("summary", (turn.route.selectedBy === "AUTOMATIC" ? turn.route.routedBy === "MODEL" ? "자동 선택(AI 판단) · " : "자동 선택 · " : "") + routeLabel));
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
        result.append(turn.monitoring ? make("pre", turn.output, "console-monitoring-output") : responseBody(turn.output,
          turn.status === "COMPLETED" ? { onSave: proposal => void saveProposal(turn.id, proposal),
            saveState: name => fileSaves.get(turn.id)?.get(name)?.state,
            suggestName: info => mentionedPaths(turn.request ?? "")[0] ?? "" } : {}));
        for (const capture of turn.captures ?? (turn.capture ? [turn.capture] : [])) {
          const shot = make("img", "", "console-browser-capture");
          shot.src = capture;
          shot.alt = "브라우저 화면 캡처";
          // The capture gets its height only once decoded; the newest one is then scrolled into view.
          if (turn === turns.at(-1)) shot.addEventListener("load", () => { transcript.scrollTop = transcript.scrollHeight; }, { once: true });
          result.append(shot);
        }
        if (!turn.monitoring && turn.status === "COMPLETED") {
          const proposals = turnProposals(turn);
          if (proposals.length) result.append(filePlanView(turn.id, proposals));
        }
        if (workLogs.get(turn.id)?.plan.length) result.append(stepListView(modelSteps(turn.id), workLogs.get(turn.id).openSteps));
        const copy = iconButton("copy", "응답 복사", () => void run(async () => {
          if (!await copyText(turn.output)) throw new Error("응답을 복사하지 못했습니다.");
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
          // While the answer is prepared: the whole plan at once, top to bottom. The step in progress shimmers, and
          // every step folds open to the text it produced. The answer itself appears when done.
          const steps = make("div", "", "console-step-slot");
          result.append(activity, steps, liveText);
          liveView = { id: turn.id, activity, feedback, steps, liveText, targetText: "", frame: null, failures: 0 };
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
    // The app's own work another screen started (지식 블로그 작업), shown in the conversation below its turns.
    if (activityHere()) transcript.append(activity);
    else activity?.remove();
    transcript.scrollTop = keepBottom ? transcript.scrollHeight : keepFromBottom ? transcript.scrollHeight - fromBottom : top;
    drawGoals();
  }
  // The next animation frame, or a short timer when frames are paused (a covered window gets none, though the page
  // still reports itself visible), so text being written out and finished answers never wait for the window.
  function nextFrame(callback) {
    let done = false;
    const run = () => { if (done) return; done = true; window.cancelAnimationFrame(frame); window.clearTimeout(timer); callback(); };
    const frame = window.requestAnimationFrame(run);
    const timer = window.setTimeout(run, 120);
    return { cancel() { done = true; window.cancelAnimationFrame(frame); window.clearTimeout(timer); } };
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
      if (view.liveText.textContent !== view.targetText) view.frame = nextFrame(reveal);
      else {
        const finished = view.whenDone;
        view.whenDone = null;
        finished?.();
      }
    }
    if (immediate) reveal();
    else view.frame = nextFrame(reveal);
  }

  // Per turn: the planned steps (all shown at once) and the text each step produced, kept for this window.
  const workLogs = new Map();
  let qualityMode = null;
  const loadQualityMode = () => get("/api/local-model/profile").then(profile => { qualityMode = profile?.quality ?? null; }, () => {});
  void loadQualityMode();
  function plannedSteps(mode) {
    const step = (phase, label, optional = false) => ({ phase, label, optional, state: "pending" });
    if (mode === "standard") return [step("DRAFTING", "답변 작성")];
    // The review and rewrite rounds are one foldable step (검토·보완 반복) holding each pass as it happens.
    const loop = () => ({ phase: "LOOP", label: "검토·보완 반복", optional: false, state: "pending", loop: true, passes: [] });
    if (mode === "maximum") return [step("ANALYZING_REQUIREMENTS", "요구사항 정리"), step("DRAFTING", "답변 후보 작성"),
      step("REVIEWING", "후보 비교 검토"), step("REVISING", "후보 종합", true), loop()];
    if (mode === "enhanced") return [step("ANALYZING_REQUIREMENTS", "요구사항 정리"), step("DRAFTING", "답변 작성"), loop()];
    return [];
  }
  function workLog(id) {
    if (!workLogs.has(id)) workLogs.set(id, { plan: plannedSteps(qualityMode), current: -1, entries: [], openSteps: new Set() });
    return workLogs.get(id);
  }
  const currentPhase = log => { const step = log.plan[log.current]; return step?.loop ? step.passes.at(-1)?.phase : step?.phase; };
  function enterPhase(log, phase, output = "") {
    // Text already on screen when a step starts belongs to the earlier step (steps that do not stream keep it).
    log.baseline = output;
    const here = log.plan[log.current];
    // Several candidate reviews in a row stay in their step; a review or rewrite after the named steps is a pass of
    // the loop.
    let next = here && !here.loop && here.phase === phase && phase === "REVIEWING" ? log.current
      : log.plan.findIndex((step, index) => index > log.current && step.phase === phase && !step.loop);
    const loop = log.plan.findIndex(step => step.loop);
    let pass;
    if (next < 0 && loop >= 0 && ["REVIEWING", "REVISING"].includes(phase)) {
      next = loop;
      const passes = log.plan[loop].passes;
      for (const earlier of passes) earlier.state = "done";
      // At most 4 rounds run; the cap only guards the screen.
      if (passes.length < 24) passes.push({ kind: phase === "REVIEWING" ? "검토" : "보완", phase, state: "current" });
      else passes.at(-1).state = "current";
      pass = passes.length - 1;
      if (log.plan[loop].state !== "current") log.openSteps.add(loop);
    }
    if (next < 0) { log.plan.push({ phase, label: stepNames[phase], optional: false, state: "pending" }); next = log.plan.length - 1; }
    for (let index = Math.max(0, log.current); index < next; index++)
      if (log.plan[index].state !== "done") log.plan[index].state = index === log.current || !log.plan[index].optional ? "done" : "skipped";
    log.plan[next].state = "current";
    log.current = next;
    log.entries.push({ index: next, pass, text: "" });
  }
  function finishLog(id) {
    const log = workLogs.get(id);
    if (!log) return;
    for (const step of log.plan) {
      if (step.loop) { for (const pass of step.passes) pass.state = "done"; if (!step.passes.length) { step.state = "skipped"; continue; } }
      if (step.state !== "done") step.state = step.state === "current" ? "done" : step.optional || step.state === "pending" ? "skipped" : step.state;
    }
  }
  // One list for a plan: done, current (shimmering like the title), pending and skipped steps. A step that ran
  // folds open to what it produced; which steps are open is kept across redraws.
  // Where each step box was scrolled, per list (keyed by its set of open steps), so a redraw does not jump.
  const stepScrolls = new WeakMap();
  function stepListView(items, openSteps = new Set()) {
    const scrolls = stepScrolls.get(openSteps) ?? new Map();
    stepScrolls.set(openSteps, scrolls);
    const list = make("ol", "", "console-live-steps console-step-list");
    list.setAttribute("aria-label", "진행 단계");
    for (const item of items) {
      const row = make("li");
      row.dataset.state = item.state;
      if (item.state === "say") { row.className = "console-step-say"; row.append(make("p", item.label)); list.append(row); continue; }
      const label = make("span", item.label, "console-step-label" + (item.state === "current" ? " console-note console-waiting" : ""));
      if (item.body) {
        const fold = make("details");
        fold.open = openSteps.has(item.key);
        fold.addEventListener("toggle", () => { if (fold.open) openSteps.add(item.key); else openSteps.delete(item.key); });
        const summary = make("summary");
        summary.append(label);
        const body = make("div", "", "console-step-body");
        body.append(...item.body);
        body.addEventListener("scroll", () => scrolls.set(item.key, { top: body.scrollTop,
          atBottom: body.scrollHeight - body.clientHeight - body.scrollTop < 8 }), { passive: true });
        const saved = scrolls.get(item.key) ?? (item.state === "current" ? { atBottom: true } : null);
        if (saved) window.requestAnimationFrame(() => { body.scrollTop = saved.atBottom ? body.scrollHeight : saved.top; });
        fold.append(summary, body);
        row.append(fold);
      } else row.append(label);
      list.append(row);
    }
    return list;
  }
  function modelSteps(id) {
    const log = workLog(id);
    return log.plan.map((step, index) => {
      if (step.loop) {
        const ran = step.state === "done" || step.state === "current";
        const passes = step.passes.map((pass, number) => {
          const text = log.entries.filter(entry => entry.index === index && entry.pass === number && entry.text).map(entry => entry.text).join("\n\n");
          return { key: index + "-" + number, state: pass.state, label: pass.kind + (pass.state === "current" ? " 중" : ""),
            body: pass.kind === "보완" && text ? [responseBody(text)] : pass.kind === "검토" && pass.state === "done"
              ? [make("p", "요구사항과 전체 답변을 점검했습니다. 결과는 답변 아래 요구사항 점검에 있습니다.", "console-note")] : null };
        });
        const reviews = step.passes.filter(pass => pass.kind === "검토").length;
        return { key: index, state: step.state, label: step.label + (reviews ? " · 검토 " + reviews + "회" : "") + (step.state === "current" ? " 중" : ""),
          body: ran && passes.length ? [stepListView(passes, log.openSteps)] : null };
      }
      const text = log.entries.filter(entry => entry.index === index && entry.text).map(entry => entry.text).join("\n\n");
      const ran = step.state === "done" || step.state === "current";
      return { key: index, state: step.state,
        label: step.label + (step.optional && !ran ? " (필요 시)" : "") + (step.state === "current" ? " 중" : ""),
        body: !ran ? null : text ? [responseBody(text)] :
          [make("p", step.state === "current" ? "내용을 기다리는 중입니다." : "이 단계는 내부 점검용이라 화면에 내용을 보내지 않습니다.", "console-note")] };
    });
  }
  // The files an answer gives to save: blocks with path=…, or the one file the request named.
  function turnProposals(turn) {
    let proposals = fileProposals(turn.output);
    const named = mentionedPaths(turn.request ?? "");
    if (!proposals.length && named.length === 1 && /(저장|만들|생성|작성|수정|고쳐|변경|추가|업데이트)/u.test(turn.request ?? "")) {
      const code = codeBlocks(turn.output).filter(block => !/^(?:browser|bash|sh|shell|console|powershell|cmd)\b/iu.test(block.info));
      if (code.length) proposals = [{ name: named[0], content: code.at(-1).content }];
    }
    return proposals;
  }
  // An instruction to make, change or delete files is carried out as soon as the answer arrives: the user already
  // asked for it, so its files are saved (or deleted) in the work folder without a further click. A question
  // ("어떻게 고쳐?") only shows them.
  const instructsFiles = /(저장|만들|생성|작성|수정|고쳐|변경|추가|업데이트|삭제|지워|제거|없애|바꿔|반영)/u;
  const asksOnly = /(\?|어떻게|방법|알려|설명|예시|보여\s*줘|추천)/u;
  async function applyProposals(key, proposals) {
    for (const proposal of proposals) {
      if (disposed) return;
      const state = fileSaves.get(key)?.get(proposal.name)?.state;
      if (state !== "saved" && state !== "saving") await saveProposal(key, proposal);
    }
  }
  // Browser steps (```browser blocks) the answer gives for an instruction run at once, one after another, in the
  // browser of their site; only a plain question leaves them as buttons.
  const instructsBrowser = /(브라우저|검색|열어|접속|들어가|사이트|페이지|화면|클릭|눌러|로그인|확인|테스트|찾아|e2e|https?:\/\/|www\.)/iu;
  const ranBrowserSteps = new Set();
  async function runBrowserSteps(turn) {
    const steps = codeBlocks(turn.output).filter(block => /^browser\b/iu.test(block.info)).map(block => block.content.trim()).filter(Boolean);
    for (const step of steps.slice(0, 5)) { if (disposed) return; await runBrowserText(step); }
  }
  // "검색해서 알려줘" asks for browsing; only how-to questions ("검색하는 방법 알려줘") keep the steps as buttons.
  const asksHowTo = /(어떻게|방법|예시|추천|\?\s*$)/u;
  // A script the answer gives (```bash, ```powershell, ```cmd) runs in the work folder right away, as the agent runs
  // commands: plainly safe commands at once, anything else after the user allows it, harmful ones never.
  const scriptLanguage = /^(?:bash|sh|shell|zsh|powershell|pwsh|ps1|ps|cmd|bat|batch)$/iu;
  const ranScripts = new Set();
  async function runScripts(turn) {
    // A shell script given as a file (```bash path=tools/count.sh) is saved there too, then run.
    const shellFile = name => /\.(?:sh|bash|ps1|cmd|bat)$/iu.test(name ?? "");
    const blocks = codeBlocks(turn.output).filter(block => !block.remove && block.content.trim() &&
      (scriptLanguage.test(block.info.split(/\s+/u)[0] ?? "") && (!block.name || shellFile(block.name)) || shellFile(block.name)))
      .map(block => scriptLanguage.test(block.info.split(/\s+/u)[0] ?? "") ? block
        : { ...block, info: /\.ps1$/iu.test(block.name) ? "powershell" : /\.(?:cmd|bat)$/iu.test(block.name) ? "cmd" : "bash" });
    if (!blocks.length || ranScripts.has(turn.id)) return;
    ranScripts.add(turn.id);
    const language = blocks[0].info.split(/\s+/u)[0].toLowerCase();
    const family = name => /^(?:powershell|pwsh|ps1|ps)$/iu.test(name) ? "ps" : /^(?:cmd|bat|batch)$/iu.test(name) ? "cmd" : "sh";
    const script = blocks.filter(block => family(block.info.split(/\s+/u)[0]) === family(language)).map(block => block.content.trim()).join("\n");
    if (!sessionFolder) await folderLoading;
    if (!sessionFolder) {
      msg(status, "스크립트를 실행할 작업 폴더를 선택하세요.");
      await fileChanges.choose();
      if (!sessionFolder) { msg(status, "작업 폴더를 선택해야 스크립트를 실행할 수 있습니다."); return; }
    }
    if (!current?.id || runningWork()) return;
    const files = blocks.filter(block => block.name).map(block => ({ name: block.name, content: block.content }));
    if (files.length) await applyProposals(turn.id, files);
    msg(status, "");
    await startWork(current.id, "스크립트 실행 · " + language, { mode: "script", goal: "답변의 스크립트 실행", script, language }, "");
  }
  function applyInstructed(turn) {
    if (turn?.status !== "COMPLETED" || turn.monitoring) return;
    if (!asksHowTo.test(turn.request ?? "")) void runScripts(turn).catch(error => msg(status, error.message));
    if (instructsBrowser.test(turn.request ?? "") && !asksHowTo.test(turn.request ?? "") && !ranBrowserSteps.has(turn.id)) {
      ranBrowserSteps.add(turn.id);
      void runBrowserSteps(turn);
    }
    if (asksOnly.test(turn.request ?? "")) return;
    if (instructsFiles.test(turn.request ?? "")) {
      const proposals = turnProposals(turn);
      if (proposals.length) void applyProposals(turn.id, proposals);
    }
  }
  // Saving files into the session's work folder on this PC (Git 및 파일 변경점). Each file is saved only when
  // the reader presses 저장; a file changed since it was read is not overwritten.
  const fileSaves = new Map();
  const fileKinds = { create: "추가", replace: "변경", remove: "삭제" };
  async function saveProposal(key, proposal) {
    const saves = fileSaves.get(key) ?? new Map();
    fileSaves.set(key, saves);
    saves.set(proposal.name, { state: "saving" });
    drawTranscript();
    const id = current?.id ?? null;
    try {
      let before = await post("/api/local-changes/read", { id, name: proposal.name }).catch(async error => {
        // No work folder yet: choose one now and continue.
        if (!/작업 폴더를 선택/u.test(error.message)) throw error;
        await fileChanges.choose();
        return post("/api/local-changes/read", { id, name: proposal.name });
      });
      const saved = await post("/api/local-changes/write", { id, name: proposal.name, content: proposal.content, expected: before.hash });
      saves.set(proposal.name, { state: "saved", message: fileKinds[saved.kind] + " 완료" });
      void fileChanges.setSession(id);
    } catch (error) {
      saves.set(proposal.name, { state: "error", message: error.message });
    }
    if (!disposed) drawTranscript();
  }
  function filePlanView(key, proposals) {
    const saves = fileSaves.get(key) ?? new Map();
    const box = make("section", "", "console-file-plan");
    const head = make("div", "", "console-file-plan-head");
    const done = proposals.every(item => saves.get(item.name)?.state === "saved");
    head.append(make("strong", (done ? "작업 폴더에 반영한 파일 · " : "작업 폴더에 반영할 파일 · ") + proposals.length + "개"));
    const pending = proposals.filter(item => !["saved", "saving"].includes(saves.get(item.name)?.state));
    if (pending.length > 1) {
      const all = make("button", "", "console-change-button console-save-all");
      all.append(svgIcon("save"), "모두 저장");
      all.type = "button";
      all.addEventListener("click", () => void (async () => { for (const item of pending) await saveProposal(key, item); })());
      head.append(all);
    }
    box.append(head);
    const list = make("ul");
    for (const proposal of proposals) {
      const entry = saves.get(proposal.name);
      const row = make("li");
      const lines = proposal.content === null ? "삭제" : proposal.content.replace(/\n$/u, "").split("\n").length + "줄";
      row.append(make("code", proposal.name), make("span", lines, "console-note"));
      if (entry?.state === "saved") row.append(make("span", "✓ " + entry.message, "console-file-saved"));
      else {
        if (entry?.state === "error") row.append(make("span", entry.message, "console-file-error"));
        const save = iconButton(proposal.content === null ? "trash" : "save",
          (entry?.state === "saving" ? "저장 중 · " : proposal.content === null ? "삭제 · " : "저장 · ") + proposal.name,
          () => void saveProposal(key, proposal), "console-file-save");
        save.disabled = entry?.state === "saving";
        // Deleting is confirmed with a labelled button, so it is not missed next to the file name.
        if (proposal.content === null) { save.classList.add("console-file-delete"); save.append("삭제 실행"); }
        row.append(save);
      }
      list.append(row);
    }
    box.append(list);
    return box;
  }
  const agentPhases = { READING: "페이지를 읽는 중", THINKING: "다음 동작을 정하는 중", ACTING: "브라우저에서 동작하는 중" };
  // A browser task in the transcript: while running, the shimmering step title, the steps so far and a stop
  // button; when done, the outcome, a capture of the page and the collapsible list of steps.
  function agentResult(turn, newest) {
    const result = make("div", "", "console-result");
    const state = turn.agent, steps = state.steps ?? [];
    if (turn.status === "RUNNING") {
      const activity = make("div", "", "console-live-activity");
      const title = make("p", agentPhases[state.phase] ?? "브라우저 작업 준비 중",
        "console-note console-waiting");
      title.setAttribute("role", "status");
      const seconds = Math.max(0, Math.floor((Date.now() - turn.started) / 1000));
      const elapsed = make("time", seconds >= 60 ? Math.floor(seconds / 60) + "분 " + seconds % 60 + "초" : seconds + "초", "console-elapsed");
      activity.append(title, elapsed);
      result.append(activity, stepListView([...agentSteps(steps), { key: "next", state: "current",
        label: agentPhases[state.phase] ?? "브라우저 작업 준비 중", body: null }], state.openSteps ??= new Set()));
    } else {
      result.append(responseBody(turn.output ?? ""));
      if (turn.capture) {
        const shot = make("img", "", "console-browser-capture");
        shot.src = turn.capture;
        shot.alt = "브라우저 화면 캡처";
        if (newest) shot.addEventListener("load", () => { transcript.scrollTop = transcript.scrollHeight; }, { once: true });
        result.append(shot);
      }
    }
    if (turn.status !== "RUNNING" && steps.length) result.append(stepListView(agentSteps(steps), state.openSteps ??= new Set()));
    return result;
  }
  function agentSteps(steps) {
    return steps.map(step => ({ key: step.step, state: "done", label: step.step + ". " + step.label,
      body: [...(step.thought ? [make("p", step.thought)] : []),
        make("p", [step.title || step.url, step.outcome].filter(Boolean).join(" · "), "console-note")] }));
  }
  // ── The work agent ──
  const workPhases = { READING: "작업 폴더를 살피는 중", PLANNING: "성공 기준을 정리하는 중", THINKING: "다음 작업을 정하는 중", ACTING: "실행하는 중",
    APPROVAL: "명령 실행 승인을 기다리는 중", REVIEWING: "목표 달성 여부를 검토하는 중" };
  // What a review checks, by the kind of work.
  const reviewPhase = run => run.mode === "goal" ? "목표 달성 여부를 검토하는 중" : workLevel(run) >= 31 ? "성공 기준 충족 여부를 검토하는 중" : "변경 내용을 검토하는 중";
  // A task's level (1–50); runs from before levels had a size.
  const workLevel = run => Number.isInteger(run.level) ? run.level : ({ short: 8, normal: 23, long: 38 })[run.size] ?? 23;
  const levelTier = level => level > 30 ? "장기" : level > 15 ? "중기" : "단기";
  // How each band of five levels is run, as the badge describes it.
  const levelPlans = [null, "확인만 · 바로 처리", "한 가지 변경 · 바로 처리", "집중 변경 · 한 번 확인", "집중 변경 · 테스트 확인",
    "기능 단위 · 계획 후 구현", "여러 부분 · 작업 계획 관리", "성공 기준 · 검토 통과까지", "성공 기준 · 검토 통과까지",
    "단계별 마일스톤 · 검토 통과까지", "단계별 마일스톤 · 검토 통과까지"];
  const phaseLabel = run => run.phase === "REVIEWING" ? reviewPhase(run) : workPhases[run.phase];
  const changeKinds = { added: "추가", modified: "수정", deleted: "삭제" };
  function workVerdict(run) {
    if (run.status === "FAILED") return "❌ 진행 실패";
    if (run.status === "STOPPED") return "■ 중지했습니다";
    if (run.result === "question") return "❓ 확인이 필요합니다";
    if (run.result === "fail") return "❌ 완료하지 못했습니다";
    if (run.result === "pass") return run.mode === "goal" ? "🎯 목표 달성" : workLevel(run) > 30 ? "✅ 장기 작업 완료" : "✅ 완료";
    return "ℹ️ 완료";
  }
  // The step being carried out (a command, a script, a test run): it has no outcome yet while the work runs.
  function activeStep(run) {
    const last = run.steps?.at(-1);
    return (run.status === "RUNNING" || !run.status) && ["ACTING", "APPROVAL"].includes(run.phase) && last && last.ok === undefined &&
      !["plan", "done", "ask", "note"].includes(last.action) ? last : null;
  }
  // A step reads as what it did: a command shows only the command (its first line, … when there is more), other
  // steps their kind and target ("작성 · src/app.js").
  function stepLabel(step) {
    if (step.action !== "run") return step.label;
    const command = String(step.command ?? step.label.replace(/^[^·]+·\s*/u, "")).split("\n\n# ── ")[0];
    const lines = command.trim().split("\n");
    return lines[0].slice(0, 160) + (lines.length > 1 || lines[0].length > 160 ? " …" : "");
  }
  // The work between independent reviews forms one round; rounds fold, labelled by their review's outcome, and the
  // round in progress stays open, so a long goal reads as its repeat sections instead of one long list.
  const reviewLabel = /^(?:목표 검토|변경 검토|목표 달성 확인|목표 검토 한도|작업 검토|작업 완료 확인|작업 검토 한도)/u;
  // While the model writes its next action, the readable part of the JSON (the report, the file, the command or
  // the reason) is shown instead of the raw JSON; command and test output is shown as it is.
  function liveText(text) {
    const body = String(text).replace(/<think>[\s\S]*?(<\/think>|$)/giu, "");
    if (!/^\s*[{`]/u.test(body)) return body || "생각하는 중…";
    const field = ["summary", "content", "new", "command", "question", "task", "thought"]
      .map(key => new RegExp('"' + key + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)', "u").exec(body)).find(Boolean);
    const fenced = /\n\s*`{3,}[^\n]*\n([\s\S]*)$/u.exec(body);
    if (fenced) return fenced[1];
    if (!field) return "작성 중…";
    return field[1].replace(/\\n/gu, "\n").replace(/\\t/gu, "  ").replace(/\\"/gu, '"').replace(/\\\\/gu, "\\");
  }
  // ── The work as Codex's chat shows it ──
  // A timeline of bullets: what the agent says (plain text), what it explored (reads, searches and lists grouped
  // under one "탐색함"), the commands it ran with the first and last lines of their output, the files it changed with
  // their line counts, plan updates as a checklist; the running step shimmers at the end. Each row with more output
  // opens (펼치기) to the whole of it.
  const exploring = new Set(["read", "list", "search", "batch"]);
  function outputPreview(text, keep = 2) {
    const lines = String(text ?? "").replace(/^종료 코드 [^\n]*\n+/u, "").replace(/\s+$/u, "").split("\n");
    if (!lines.join("").trim()) return { lines: ["(출력 없음)"], more: 0 };
    if (lines.length <= keep * 2 + 1) return { lines, more: 0 };
    return { lines: [...lines.slice(0, keep), "… +" + (lines.length - keep * 2) + "줄", ...lines.slice(-keep)], more: lines.length - keep * 2 };
  }
  function exploreRows(step) {
    const target = String(step.label ?? "").replace(/^[^·]+·\s*/u, "");
    if (step.action === "search") return ["검색 " + target];
    if (step.action === "list") return ["목록 " + target];
    return ["읽음 " + target];
  }
  function changeLine(step) {
    const target = String(step.label ?? "").replace(/^[^·]+·\s*/u, "");
    const first = String(step.output ?? "").split("\n")[0];
    const counts = /-(\d+)줄\s*\+(\d+)줄/u.exec(first);
    const size = /\((\d+)줄\)/u.exec(first);
    const verb = step.action === "delete" ? "삭제함" : step.action === "write" && !/덮어씀/u.test(first) ? "추가함" : "수정함";
    return verb + " " + target + (counts ? ` (+${counts[2]} −${counts[1]})` : size ? ` (${size[1]}줄)` : "");
  }
  // Mouse swarm: each agent's own tab as a live picture, framed in its cursor color, with its latest step.
  function swarmGrid(agents) {
    const grid = make("div", "", "console-swarm");
    grid.setAttribute("aria-label", "멀티 커서 에이전트");
    const outcome = { pass: "통과", fail: "실패", info: "완료" };
    for (const agent of agents) {
      const card = make("figure", "", "console-swarm-agent");
      card.style.setProperty("--agent", agent.color || "#398cff");
      card.dataset.status = agent.status;
      if (agent.status === "RUNNING" && agent.phase) card.dataset.phase = agent.phase;
      const shot = make("div", "", "console-swarm-screen");
      if (agent.screen?.width > 0 && agent.screen?.height > 0) shot.style.aspectRatio = agent.screen.width + " / " + agent.screen.height;
      if (agent.thumb) {
        const picture = document.createElement("img");
        picture.src = agent.thumb;
        picture.alt = agent.name + " 화면";
        shot.append(picture);
        // The agent's cursor where it last acted (top left until it does), named and in its color.
        const cursor = make("span", "", "console-swarm-cursor");
        const at = agent.cursor ?? { x: 0.03, y: 0.05 };
        cursor.style.left = Math.min(96, Math.max(0, at.x * 100)).toFixed(2) + "%";
        cursor.style.top = Math.min(94, Math.max(0, at.y * 100)).toFixed(2) + "%";
        cursor.append(make("i"), make("span", agent.name));
        shot.append(cursor);
      } else shot.append(make("div", "화면을 여는 중…", "console-swarm-wait"));
      const state = agent.status === "RUNNING" ? (agent.phase === "THINKING" ? "생각 중" : agent.phase === "ACTING" ? "조작 중" : "화면 읽는 중")
        : agent.status === "FAILED" ? "실패" : agent.status === "STOPPED" ? "중지" : agent.status === "STARTING" ? "시작 중"
        : (outcome[agent.result] ?? "완료") + (agent.result === "pass" ? (agent.verified ? " · 근거 확인" : " · 근거 미확인") : "");
      const caption = make("figcaption");
      const head = make("span", "", "console-swarm-head");
      head.append(make("b", agent.name), make("span", state, "console-swarm-state"));
      caption.append(head, make("small", agent.error || agent.label || agent.task));
      card.append(shot, caption);
      grid.append(card);
    }
    return grid;
  }
  function feedRow(key, kind, head, detail, openSet, extra = {}) {
    const row = make("li", "", "console-feed-item");
    row.dataset.kind = kind;
    if (extra.state) row.dataset.state = extra.state;
    const title = make("span", "", "console-feed-head" + (extra.state === "current" ? " console-waiting" : ""));
    if (extra.code) title.append(make("span", extra.verb ?? "", "console-feed-verb"), make("code", head));
    // What the agent says may name files and code in `backticks`: those show as code.
    else if (kind === "say") String(head).split(/(`[^`\n]+`)/u).forEach(part => title.append(/^`[^`]+`$/u.test(part) ? make("code", part.slice(1, -1)) : part));
    else title.textContent = head;
    if (!detail?.length && !extra.full) { row.append(title); return row; }
    // A change reads like Codex's diff: added lines green (+), removed lines red (-).
    const diffLine = line => {
      const element = make("div", line);
      if (kind === "edit" && /^[+-]/u.test(line)) element.dataset.diff = line[0] === "+" ? "add" : "del";
      return element;
    };
    const preview = make("div", "", "console-feed-tree");
    for (const line of detail ?? []) preview.append(diffLine(line));
    if (!extra.full) { row.append(title, preview); return row; }
    const fold = make("details");
    fold.open = openSet.has(key);
    fold.addEventListener("toggle", () => { if (fold.open) openSet.add(key); else openSet.delete(key); });
    const summary = make("summary");
    summary.append(title, preview);
    const full = make("pre", kind === "edit" ? "" : extra.full, "console-feed-full");
    if (kind === "edit") for (const line of String(extra.full).split("\n")) full.append(diffLine(line));
    fold.append(summary, full);
    row.append(fold);
    return row;
  }
  function feedView(run, turn, running) {
    const openSet = turn.openSteps ??= new Set();
    const list = make("ol", "", "console-feed");
    list.setAttribute("aria-label", "작업 과정");
    const active = running ? activeStep(run) : null;
    let said = "", group = null;
    const flush = () => { if (group) { list.append(feedRow(group.key, "explore", "탐색함", group.rows, openSet, { full: group.full.join("\n\n") || null })); group = null; } };
    // A long run is drawn from its newest steps; the older ones a page at a time when asked for.
    const count = (run.steps ?? []).length, shown = turn.stepsShown ?? stepPage;
    const firstStep = count > shown + 20 ? count - shown : 0;
    if (firstStep) {
      const more = make("li", "", "console-feed-item console-feed-older");
      const open = button(`앞 단계 ${firstStep}개 더 보기`, () => { turn.stepsShown = shown + stepPage * 2; drawTranscript(false, { keepFromBottom: true }); }, "console-more");
      more.append(open);
      list.append(more);
    }
    (run.steps ?? []).forEach((step, index) => {
      const key = "f" + index;
      if (index < firstStep) { if (String(step.thought ?? "").trim()) said = String(step.thought).trim(); return; }
      // Asking the model again for a readable action is the agent's own bookkeeping, not part of the conversation.
      if (step.action === "note" && /^응답 형식 다시 요청/u.test(step.label ?? "")) return;
      const thought = String(step.thought ?? "").trim();
      // What the agent (Codex) says is shown whole, as Markdown, like an answer.
      if (thought && thought !== said && !["done", "ask"].includes(step.action)) {
        flush();
        const line = make("li", "", "console-feed-item");
        line.dataset.kind = "say";
        line.append(responseBody(thought));
        list.append(line);
      }
      if (thought) said = thought;
      if (step.action === "say") return;
      if (step.action === "reasoning") {
        // Codex's reasoning summary, dimmed as Codex shows it.
        flush();
        const line = make("li", "", "console-feed-item console-feed-reasoning");
        line.dataset.kind = "reasoning";
        line.append(responseBody(String(step.output ?? "")));
        list.append(line);
        return;
      }
      if (step.action === "user") {
        // A message the user sent while the work went on: the next turn of the same conversation.
        flush();
        const line = make("li", "", "console-feed-item console-feed-user");
        line.dataset.kind = "user";
        line.append(make("p", String(step.label ?? "")));
        list.append(line);
        return;
      }
      if (step === active) {
        flush();
        const live = run.live ? outputPreview(liveText(run.live), 3).lines : null;
        list.append(feedRow(key, "run", stepLabel(step), run.swarm ? null : live, openSet, { state: "current", code: step.action === "run", verb: run.phase === "APPROVAL" ? "승인 대기 " : "실행 중 " }));
        if (run.swarm?.length) {
          const item = make("li", "", "console-feed-item");
          item.dataset.kind = "swarm";
          item.append(swarmGrid(run.swarm));
          list.append(item);
        }
        return;
      }
      if (exploring.has(step.action) && step.ok !== false) {
        group ??= { key, rows: [], full: [] };
        group.rows.push(...exploreRows(step));
        if (step.output) group.full.push(step.output);
        return;
      }
      flush();
      const failed = step.ok === false;
      if (step.action === "run" || step.action === "e2e" || step.action === "service" || step.action === "serve" || step.action === "browser") {
        const preview = outputPreview(step.output);
        list.append(feedRow(key, "run", stepLabel(step), preview.lines, openSet,
          { code: step.action === "run", verb: failed ? "실패함 " : /^최종 확인/u.test(step.label ?? "") ? "최종 확인 " : "실행함 ", state: failed ? "failed" : "done", full: preview.more ? String(step.output) : null }));
      } else if (["write", "edit", "delete", "patch"].includes(step.action)) {
        const body = String(step.output ?? "").split("\n").slice(1).filter(line => line.trim());
        list.append(feedRow(key, "edit", failed ? "수정 실패 · " + String(step.label).replace(/^[^·]+·\s*/u, "") : step.action === "patch" ? "수정함 " + String(step.label).replace(/^[^·]+·\s*/u, "") : changeLine(step),
          failed ? [String(step.output ?? "").slice(0, 300)] : body.slice(0, 8).concat(body.length > 8 ? ["… +" + (body.length - 8) + "줄"] : []), openSet,
          { state: failed ? "failed" : "done", full: body.length > 8 ? body.join("\n") : null }));
      } else if (step.action === "plan") {
        const items = /성공 기준/u.test(step.label) ? (run.plan ?? []) : (run.todo ?? run.plan ?? []);
        list.append(feedRow(key, "plan", /성공 기준/u.test(step.label) ? "성공 기준 정리" : "계획 업데이트", items.map(item => (item.done ? "✔ " : "□ ") + item.title), openSet));
      } else if (exploring.has(step.action)) {
        list.append(feedRow(key, "edit", String(step.label), [String(step.output ?? "").slice(0, 300)], openSet, { state: "failed" }));
      } else if (step.action === "done") {
        if (reviewLabel.test(step.label ?? "") || /검토/u.test(step.label ?? "")) list.append(feedRow(key, "review", step.label + (step.output && step.output !== "완료" ? " · " + String(step.output).split("\n")[0].slice(0, 120) : ""), null, openSet, { state: /통과|확인/u.test(step.label) ? "done" : "failed" }));
      } else if (step.action !== "ask") {
        list.append(feedRow(key, "note", String(step.label ?? ""), step.output ? [String(step.output).split("\n")[0].slice(0, 200)] : null, openSet));
      }
    });
    flush();
    return list;
  }
  function workResult(turn) {
    const run = turn.work;
    const running = run.status === "RUNNING" || !run.status;
    const result = make("div", "", "console-result console-work");
    result.dataset.run = run.id ?? "";
    // Gone back to a past step: the conversation shows the work as it was then (its steps before that one); how it
    // ended (the stop, its answer, its files) is gone with what came after.
    if (run.rewoundFrom && !running) {
      result.dataset.rewoundFrom = String(run.rewoundFrom);
      result.append(feedView({ ...run, steps: (run.steps ?? []).filter(step => step.step < run.rewoundFrom) }, turn, false));
      return result;
    }
    if (run.mode === "goal") {
      const banner = make("div", "", "console-goal");
      banner.dataset.state = running ? "running" : run.status === "COMPLETED" && run.result === "pass" ? "met" : "open";
      banner.append(make("strong", "🎯 목표"), make("span", run.goal ?? turn.request, "console-goal-text"),
        make("span", running ? "진행 중" : banner.dataset.state === "met" ? "달성" : "미달성", "console-goal-state"));
      result.append(banner);
    }
    const meta = [];
    // A task shows its level (1–50) as a bar, with how that level is run.
    if (run.mode === "task") {
      const level = workLevel(run), tier = levelTier(level);
      const badge = make("p", "", "console-work-size");
      badge.dataset.size = tier === "장기" ? "long" : tier === "중기" ? "middle" : "short";
      const meter = make("span", "", "console-work-level");
      meter.setAttribute("role", "meter");
      meter.setAttribute("aria-valuemin", "1");
      meter.setAttribute("aria-valuemax", "50");
      meter.setAttribute("aria-valuenow", String(level));
      meter.setAttribute("aria-label", "작업 규모");
      const fill = make("i");
      fill.style.width = (level * 2) + "%";
      meter.append(fill);
      badge.title = "작업 규모는 요청을 보고 1–50으로 정하며, 작업이 커지면 올라갑니다. /규모 N으로 직접 정할 수 있습니다.";
      badge.append(make("strong", `규모 ${level}/50 · ${tier}`), meter, make("span", levelPlans[Math.min(10, Math.ceil(level / 5))]));
      meta.push(badge);
    }
    // The time: the budget the user set (with the time used) and the estimate made before the work (펼치면 근거).
    if (run.budget || run.estimate) {
      const end = run.finished ?? Date.now(), used = Math.max(0, Math.round((end - (run.started ?? end)) / 60000));
      const line = [run.estimate ? `예상 약 ${run.estimate.minutes}분 (${run.estimate.low}–${run.estimate.high}분)` : "",
        run.budget ? `정한 시간 ${run.budget}분 · ${used}분 지남` : running ? "" : `실제 ${Math.max(1, used)}분`].filter(Boolean).join(" · ");
      const time = make("details", "", "console-work-plan-fold console-work-time");
      time.open = Boolean(turn.timeOpen);
      time.addEventListener("toggle", () => { turn.timeOpen = time.open; });
      const head = make("summary", "⏱ " + line, "console-work-plan-title");
      if (run.estimate?.over) head.dataset.state = "over";
      time.append(head);
      if (run.estimate?.detail) time.append(make("pre", run.estimate.detail, "console-feed-full"));
      if (run.budget) {
        const meter = make("span", "", "console-work-level");
        meter.setAttribute("role", "meter");
        meter.setAttribute("aria-label", "정한 시간 중 지난 시간");
        meter.setAttribute("aria-valuemin", "0");
        meter.setAttribute("aria-valuemax", String(run.budget));
        meter.setAttribute("aria-valuenow", String(Math.min(run.budget, used)));
        const fill = make("i");
        fill.style.width = Math.min(100, Math.round(used / run.budget * 100)) + "%";
        meter.append(fill);
        time.append(meter);
      }
      meta.push(time);
    }
    // The 업무·직원·프로젝트 the request was identified as (when none was chosen for the session).
    if (run.route?.name) {
      const kinds = { business: "업무", employee: "직원", project: "프로젝트" };
      meta.push(make("p", `${run.route.by === "MODEL" ? "자동 선택(AI 판단)" : "자동 선택"} · ${kinds[run.route.type] ?? "업무"} · ${run.route.name}`, "console-work-route"));
    }
    // A goal shows its success criteria and, under them, the agent's own work plan.
    // A goal shows its success criteria; the agent's own work plan folds away (펼치기) with how much of it is done.
    for (const [items, name] of [[run.plan, run.criteria ? "성공 기준" : "작업 계획"], [run.todo, "작업 계획"]]) {
      if (!items?.length) continue;
      const plan = make("ul", "", "console-work-plan");
      plan.setAttribute("aria-label", name);
      for (const step of items) {
        const entry = make("li", step.title);
        entry.dataset.done = String(Boolean(step.done));
        plan.append(entry);
      }
      if (name === "작업 계획" && run.criteria) {
        const fold = make("details", "", "console-work-plan-fold");
        fold.open = Boolean(turn.planOpen);
        fold.addEventListener("toggle", () => { turn.planOpen = fold.open; });
        fold.append(make("summary", "작업 계획 · " + items.filter(step => step.done).length + "/" + items.length + " 완료", "console-work-plan-title"), plan);
        meta.push(fold);
        continue;
      }
      // Success criteria fold while the work runs (펼치기); the agent's checklist stays in view like Codex's plan.
      if (run.criteria && name === "성공 기준") {
        const fold = make("details", "", "console-work-plan-fold");
        fold.open = Boolean(turn.criteriaOpen);
        fold.addEventListener("toggle", () => { turn.criteriaOpen = fold.open; });
        fold.append(make("summary", "성공 기준 · " + items.length + "개", "console-work-plan-title"), plan);
        meta.push(fold);
        continue;
      }
      meta.push(plan);
    }
    // 작업 정보 (size, chosen 업무·직원·프로젝트, success criteria) folds away at the top, as Codex shows none of it.
    // A Codex run is Codex's own conversation: nothing of the app's (size, criteria) is shown above it.
    if (meta.length && run.engine !== "codex") {
      const info = make("details", "", "console-work-info");
      info.open = Boolean(turn.infoOpen);
      info.addEventListener("toggle", () => { turn.infoOpen = info.open; });
      const level = run.mode === "task" ? "규모 " + workLevel(run) + "/50" : run.mode === "goal" ? "목표" : "";
      info.append(make("summary", ["작업 정보", run.route?.name ?? current?.target?.name, level].filter(Boolean).join(" · ")), ...meta);
      result.append(info);
    }
    result.append(feedView(run, turn, running));
    if (running) {
      const activity = make("div", "", "console-live-activity console-feed-working");
      const seconds = Math.max(0, Math.floor((Date.now() - turn.started) / 1000));
      const title = make("p", "작업 중 (" + (seconds >= 60 ? Math.floor(seconds / 60) + "분 " + String(seconds % 60).padStart(2, "0") + "초" : seconds + "초") +
        (activeStep(run) ? "" : " · " + (phaseLabel(run) ?? "준비하는 중")) + ")", "console-note console-waiting");
      title.setAttribute("role", "status");
      // Stopping is the prompt's own button (■ while nothing is typed) or Esc, as in Codex.
      activity.append(title);
      result.append(activity);
      if (run.pending) {
        const card = make("div", "", "console-approval");
        const outside = run.pending.kind === "connection";
        card.append(make("strong", outside ? "외부 연결 호출 승인" : "명령 실행 승인"), make("code", run.pending.command),
          make("p", outside ? "등록된 연결로 데이터를 바꿀 수 있는 요청을 보낼까요? 조회는 승인 없이 실행합니다."
            : "작업 폴더에서 이 명령을 실행할까요? 읽기·빌드·테스트 외의 명령은 승인 후 실행합니다.", "console-note"));
        const row = make("div", "", "console-approval-actions");
        for (const [decision, label] of [["once", "실행"], ["always", outside ? "이 연결 모두 허용" : "이 세션에서 모두 허용"], ["deny", "거부"]]) {
          const choice = make("button", label, "console-change-button" + (decision === "once" ? " console-primary" : ""));
          choice.type = "button";
          choice.addEventListener("click", () => {
            for (const other of row.querySelectorAll("button")) other.disabled = true;
            void post("/api/work-agent/approve", { id: run.id, decision }).catch(error => msg(status, error.message));
          });
          row.append(choice);
        }
        card.append(row);
        result.append(card);
      }
      return result;
    }
    // The answer reads like a reply: a banner only when it did not simply finish.
    const ended = run.status === "COMPLETED" && ["pass", "info"].includes(run.result ?? "info");
    result.append(responseBody((ended ? "" : workVerdict(run) + "\n\n") + ((run.status === "FAILED" ? run.error : run.summary) || "")));
    const took = Math.round(((run.finished ?? Date.now()) - run.started) / 1000);
    // Each session is one Codex conversation: say whether this turn continued it or Codex started a new one.
    const engineName = run.engine === "claude" ? "Claude" : "Codex";
    // After going back in the conversation: from that point on (or from the start, when nothing was before it).
    const thread = run.codexThread && typeof run.codexContinued === "boolean"
      ? (run.codexContinued ? ` · ${engineName} 대화 이어서` + (run.afterRewind ? " (되돌아간 시점부터)" : "") : ` · ${engineName} 새 대화` + (run.afterRewind ? " (처음으로 되돌아감)" : "")) : "";
    result.append(make("p", "작업 시간 " + (took >= 60 ? Math.floor(took / 60) + "분 " + took % 60 + "초" : took + "초") + thread, "console-feed-sep"));
    // Stopped by the model server's limits: one press goes on (a popup picks from where).
    if (["FAILED", "STOPPED"].includes(run.status) && limitStopped(run.error) && !run.archived && !liveTurn() && !runningWork()) {
      const again = make("button", "다시 이어서 하기", "console-change-button console-primary console-resume");
      again.type = "button";
      again.addEventListener("click", () => openResume(run));
      result.append(again);
    }
    if (run.changes?.length) {
      const box = make("section", "", "console-file-plan console-work-changes");
      const head = make("div", "", "console-file-plan-head");
      head.append(make("strong", "바뀐 파일 · " + run.changes.length + "개"));
      const show = make("button", "Git 변경점 보기", "console-change-button");
      show.type = "button";
      show.addEventListener("click", () => {
        void fileChanges.setSession(current?.id ?? null);
        fileChanges.element.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      head.append(show);
      // 되돌리기: the files go back to their content before this run (files changed since are left alone).
      if (Object.keys(run.backups ?? {}).length && !run.reverted) {
        const undo = make("button", turn.confirmRevert ? "정말 되돌릴까요? 확인" : "이 작업 되돌리기", "console-change-button console-revert");
        undo.type = "button";
        undo.addEventListener("click", () => {
          if (!turn.confirmRevert) { turn.confirmRevert = true; drawTranscript(); return; }
          undo.disabled = true;
          void post("/api/work-agent/revert", { id: run.id }).then(result => {
            run.reverted = result;
            turn.confirmRevert = false;
            void fileChanges.setSession(current?.id ?? null);
            drawTranscript();
          }).catch(error => { turn.confirmRevert = false; msg(status, error.message); drawTranscript(); });
        });
        head.append(undo);
      }
      const list = make("ul");
      for (const change of run.changes) {
        const row = make("li");
        const kind = make("span", changeKinds[change.kind] ?? change.kind, "console-change-kind");
        kind.dataset.kind = change.kind;
        row.append(kind, make("code", change.path));
        list.append(row);
      }
      box.append(head, list);
      if (run.reverted) box.append(make("p", "↩ 되돌렸습니다 · 복원 " + run.reverted.restored.length + "개" +
        (run.reverted.skipped.length ? " · 이후에 바뀌어 건너뜀: " + run.reverted.skipped.join(", ") : ""), "console-note"));
      else if (run.steps?.some(step => step.action === "run")) box.append(make("p",
        "명령 실행으로 바뀐 파일은 목록에 없을 수 있습니다. Git 변경점에서 함께 확인하세요.", "console-note"));
      result.append(box);
    }
    return result;
  }
  // The session's target (업무·직원·프로젝트) and its last answers go along, so the agent works for that target.
  // The 업무·직원·프로젝트 for a request (judge, below), or null.
  // Judged ahead while the user types (a pause of 0.3 s): by the time the line is sent its 업무 is usually known.
  let judged = { goal: "", promise: null }, judging = null;
  function judgeAhead() {
    window.clearTimeout(judging);
    if (current?.target || (scope && scopeChosen)) return;
    judging = window.setTimeout(() => {
      const text = prompt.value.trim();
      if (text.length < 2 || text.startsWith("/") || text === judged.goal) return;
      judged = { goal: text, promise: rulesFor(text) };
    }, 300);
  }
  // Rules first (at once). A line they cannot settle — a close call, words they do not know, a name without a clear
  // request — is put to the AI API model as one short question (routeQuestion; thinking off, at most 9 s), and the server
  // checks its answer against the 업무·직원·프로젝트 there are (routeAnswer). No answer in time: the rules' choice.
  const later = (ms, value) => new Promise(resolve => window.setTimeout(() => resolve(value), ms));
  const found = (value, by) => value?.target?.type && value.target.id ? { type: value.target.type, id: value.target.id, name: value.target.name, by } : null;
  // The rules' decision ({target, sure}) for a line, asked ahead while the user types (never the model then).
  const rulesFor = prompt => call("route", { prompt: String(prompt).slice(0, 8000), rulesOnly: true }, quietly).catch(() => null);
  function judge(prompt, ahead = null) {
    const text = String(prompt).slice(0, 8000);
    const rules = ahead ?? rulesFor(text);
    return Promise.race([rules, later(800, null)]).then(decided => {
      if (!decided || decided.sure) return found(decided, "RULES");
      const fallback = found(decided, "RULES");
      const asked = (async () => {
        const first = await call("route", { prompt: text }, quietly);
        if (!first?.question) return found(first, first?.routedBy === "MODEL" ? "MODEL" : "RULES");
        const { content } = await post("/api/local-model/route", { messages: first.question }, quietly);
        if (!content) return fallback;
        const second = await call("route", { prompt: text, answer: content }, quietly);
        return found(second, second?.routedBy === "MODEL" ? "MODEL" : "RULES");
      })().catch(() => fallback);
      return Promise.race([asked, later(9000, fallback)]);
    });
  }
  // A target with its name from the snapshot ({type, id} → {type, id, name}).
  function namedTarget(target) {
    if (!target?.type || !target.id) return null;
    const snapshot = getSnapshot();
    const list = target.type === "business" ? snapshot?.workflows : target.type === "employee" ? snapshot?.employees : snapshot?.projects;
    return { type: target.type, id: target.id, name: target.name ?? list?.find(item => item.id === target.id)?.name ?? target.id };
  }
  // What goes with a request besides the 업무·직원·프로젝트 (added in startWork, once the target is known): the last answers.
  function workContext() {
    const parts = [];
    const answered = (current?.turns ?? []).filter(turn => turn.status === "COMPLETED" && turn.output).slice(-2);
    for (const turn of answered) parts.push("이전 요청: " + String(turn.request).slice(0, 300) + "\n이전 답변: " + String(turn.output).slice(0, 1200));
    return parts.join("\n\n");
  }
  // Goals the user registered with "/목표 …" (several per session). They show above the prompt until achieved
  // (closed automatically) or closed with ✕; one runs at a time in a session and the rest wait their turn.
  const goalTray = make("div", "", "console-goals");
  goalTray.setAttribute("aria-label", "목표");
  const stored = (key, fallback) => { try { return JSON.parse(window.localStorage.getItem(key) ?? "null") ?? fallback; } catch { return fallback; } };
  const store = (key, value) => { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  let goalQueue = stored("snc-goal-queue", []).filter(item => item && item.key && item.sessionId && item.goal);
  const closedGoals = new Set(stored("snc-closed-goals", []));
  const saveGoals = () => { store("snc-goal-queue", goalQueue); store("snc-closed-goals", [...closedGoals].slice(-300)); };
  const closingGoals = new Map();
  function closeGoal(id) { closedGoals.add(id); closingGoals.delete(id); saveGoals(); drawGoals(); }
  function drawGoals() {
    const sessionId = current?.id ?? null;
    const items = [];
    for (const turn of workTurns) {
      const run = turn.work;
      if (turn.sessionId !== sessionId || run.mode !== "goal" || !run.id || closedGoals.has(run.id)) continue;
      const state = run.status === "RUNNING" || !run.status ? (run.pending ? "approval" : "running")
        : run.status === "COMPLETED" && run.result === "pass" ? "met" : "open";
      if (state === "met") {
        // An achieved goal closes by itself shortly after; one achieved while the app was closed just closes.
        if (!turn.seenRunning) { closedGoals.add(run.id); saveGoals(); continue; }
        if (!closingGoals.has(run.id)) closingGoals.set(run.id, window.setTimeout(() => closeGoal(run.id), 5000));
      }
      items.push({ id: run.id, goal: run.goal ?? turn.request, state, started: turn.started });
    }
    for (const item of goalQueue) if (item.sessionId === sessionId) items.push({ key: item.key, goal: item.goal, state: "waiting", started: item.added });
    goalTray.replaceChildren();
    goalTray.hidden = !items.length;
    for (const item of items.sort((left, right) => left.started - right.started)) {
      const chip = make("div", "", "console-goal-chip");
      chip.dataset.state = item.state;
      // The state is a small icon; its name is the tooltip and the accessible label.
      const label = { running: "진행 중", approval: "승인 필요", met: "달성", open: "미달성", waiting: "대기" }[item.state];
      const icon = make("span", { running: "🚀", approval: "🔔", met: "🎉", open: "🌧️", waiting: "💤" }[item.state], "console-goal-badge");
      icon.title = label;
      icon.setAttribute("role", "img");
      icon.setAttribute("aria-label", label);
      chip.append(make("span", "🎯", "console-goal-icon"), make("span", item.goal, "console-goal-chip-text"), icon);
      chip.title = item.goal + " · " + label;
      const close = button("✕", () => void endGoal(item), "console-goal-close");
      const live = item.state === "running" || item.state === "approval";
      close.setAttribute("aria-label", live ? "목표 중지하고 닫기" : "목표 닫기");
      close.title = live ? "중지하고 닫기" : "닫기";
      chip.append(close);
      goalTray.append(chip);
    }
  }
  async function endGoal(item) {
    if (item.key) { goalQueue = goalQueue.filter(entry => entry.key !== item.key); saveGoals(); drawGoals(); return; }
    if (item.state === "running" || item.state === "approval") await post("/api/work-agent/stop", { id: item.id }).catch(error => msg(status, error.message));
    closeGoal(item.id);
  }
  // The next waiting goal of a session starts once nothing runs there.
  async function startNextGoal(sessionId) {
    if (workTurns.some(turn => turn.sessionId === sessionId && turn.work.status === "RUNNING")) return;
    const next = goalQueue.find(item => item.sessionId === sessionId);
    if (!next) return;
    goalQueue = goalQueue.filter(item => item !== next);
    saveGoals();
    try { await startWork(sessionId, next.request, { mode: "goal", goal: next.goal }, next.context); }
    catch (error) { if (current?.id === sessionId) msg(status, "목표를 시작하지 못했습니다: " + error.message); drawGoals(); }
  }
  function workSignature(run) {
    return JSON.stringify([run.status, run.phase, run.steps?.length, run.live?.length, run.swarm?.map(agent => agent.stamp + agent.label + agent.status), run.pending?.command, run.plan, run.todo, run.changes?.length, run.estimate?.label,
      run.budget ? Math.floor((Date.now() - (run.started ?? Date.now())) / 60000) : 0]);
  }
  async function followWork(turn) {
    if (turn.following) return;
    turn.following = true;
    let failures = 0;
    try {
      while (!disposed) {
        await new Promise(resolve => window.setTimeout(resolve, 800));
        let state;
        try { state = await post("/api/work-agent/status", { id: turn.work.id }); failures = 0; }
        catch (error) {
          if (++failures < 8) continue;
          Object.assign(turn.work, { status: "FAILED", error: error.message });
          break;
        }
        const before = workSignature(turn.work);
        if (state.status === "RUNNING") turn.seenRunning = true;
        // The board's own work browser (지식 지도, 리소스 지도 …) is shown in 브라우저 작업 화면 once it is picked.
        if (state.browserId && state.browserId !== turn.work.browserId && current?.id === turn.sessionId && attached) void browserView.show(state.browserId);
        Object.assign(turn.work, state);
        turn.status = state.status;
        if (state.status !== "RUNNING") break;
        if (current?.id !== turn.sessionId) continue;
        if (workSignature(turn.work) !== before) drawTranscript();
        else {
          // Only the clock moved.
          const clock = [...transcript.querySelectorAll(".console-work")].find(node => node.dataset.run === turn.work.id)?.querySelector(".console-elapsed");
          const seconds = Math.max(0, Math.floor((Date.now() - turn.started) / 1000));
          if (clock) clock.textContent = seconds >= 60 ? Math.floor(seconds / 60) + "분 " + seconds % 60 + "초" : seconds + "초";
        }
      }
    } finally { turn.following = false; }
    if (disposed) return;
    if (current?.id === turn.sessionId) {
      drawTranscript(true);
      drawControls();
      if (turn.work.changes?.length) void fileChanges.setSession(current.id);
      // Stopped by the model server's limits (429): the app does not try again by itself — the popup to go on
      // (from where it stopped or a picked step) opens at once.
      if (["FAILED", "STOPPED"].includes(turn.work.status) && limitStopped(turn.work.error) && !goalQueue.some(item => item.sessionId === turn.sessionId) && !resumeDialog.open)
        openResume(turn.work);
    }
    // A run that saved lessons (학습): the page's 학습 panel reads them again.
    if ((turn.work.steps ?? []).some(step => step.action === "lesson"))
      document.defaultView?.dispatchEvent(new CustomEvent("snc-lessons-changed", { detail: { target: turn.work.target ?? null } }));
    void startNextGoal(turn.sessionId);
  }
  const workTurnOf = (sessionId, run) => ({ sessionId, request: run.goal, attachments: [], ...(run.tags?.length ? { tags: run.tags } : {}), status: run.status, monitoring: true, started: run.started, work: { ...run } });
  // Runs stored for a session are shown when it is opened; one still running is followed again.
  async function loadWorkRuns(sessionId) {
    if (!sessionId) return;
    // The newest runs; older ones are read as the conversation is scrolled up (loadOlder).
    const { runs, runsBefore } = await post("/api/work-agent/list", { sessionId, limit: runPage }).catch(() => ({ runs: [] }));
    if (disposed) return;
    let added = false;
    for (const run of runs ?? []) {
      const known = workTurns.find(turn => turn.work.id === run.id);
      if (known) { if (!known.following && run.status !== "RUNNING") Object.assign(known.work, run); continue; }
      const turn = workTurnOf(sessionId, run);
      workTurns.push(turn);
      added = true;
      if (run.status === "RUNNING") void followWork(turn);
    }
    // How many are older than the oldest one read here (a Client's server from before pages answers every run).
    // (By id: a run begun here keeps this screen's clock, a little before the server's.)
    const first = runs?.[0]?.started ?? Infinity, inPage = new Set((runs ?? []).map(run => run.id));
    const readOlder = workTurns.filter(turn => turn.sessionId === sessionId && turn.work.id && !inPage.has(turn.work.id) && !turn.work.rewound && turn.started < first).length;
    if (Number.isSafeInteger(runsBefore)) runsLeft.set(sessionId, Math.max(0, runsBefore - readOlder)); else runsLeft.delete(sessionId);
    if (current?.id === sessionId) {
      // The session is open: what is drawn starts where it starts now.
      pinWindow();
      if (added) drawTranscript(true);
    }
    void startNextGoal(sessionId);
  }
  const runningWork = () => workTurns.find(turn => turn.sessionId === (current?.id ?? null) && turn.work.status === "RUNNING");
  async function runWorkAgent(requested, work, marker, along = {}) {
    if (!work.goal) { msg(status, work.mode === "goal" ? "달성할 목표를 입력하세요. 예: /목표 로그인 E2E 테스트가 모두 통과하게 만들기" : "할 일을 입력하세요."); return; }
    // Which 업무·직원·프로젝트 the request is for, when none was chosen: asked now, while the session is made.
    if (work.mode !== "script" && !current?.target && !(scope && scopeChosen) && !picked) along = { ...along, routing: judge(work.goal, judged.goal === work.goal ? judged.promise : null) };
    if (!current && !(await createSession(requested.trim().replace(/\s+/gu, " ").slice(0, 60), marker, along.routing))) return;
    // The session's folder may still be being read (a slow PC, a big repository): wait for it before asking again.
    if (!sessionFolder) await folderLoading;
    if (!sessionFolder) {
      msg(status, "에이전트가 작업할 폴더를 선택하세요.");
      await fileChanges.choose();
      if (!sessionFolder) { msg(status, "작업 폴더를 선택해야 에이전트가 파일과 명령을 다룰 수 있습니다."); return; }
    }
    const sessionId = current.id;
    if (prompt.value === requested) prompt.value = "";
    sizePrompt();
    if (work.mode === "goal" && (runningWork() || goalQueue.some(item => item.sessionId === sessionId))) {
      // Another goal or task is working here: this goal waits its turn.
      goalQueue.push({ key: window.crypto.randomUUID(), sessionId, goal: work.goal, request: requested, context: workContext(), added: Date.now() });
      saveGoals();
      msg(status, "목표를 등록했습니다. 진행 중인 작업이 끝나면 이어서 시작합니다.");
      drawGoals();
      return;
    }
    msg(status, "");
    await startWork(sessionId, requested, work, workContext(), along);
  }
  async function startWork(sessionId, requested, work, context, along = {}) {
    // The request shows in the conversation at once; Codex starts as soon as its 업무·직원·프로젝트 is known:
    // the session's own, the one chosen on its page, else the one the SNC rules find for the request (judge, never a
    // model: fast, and it does not pick a wrong 업무 for a line the rules cannot place — that line goes without one).
    const turn = { sessionId, request: requested, attachments: [...(along.attachments ?? []), ...(along.images ?? [])].map(item => item.name),
      ...(along.references?.length ? { tags: along.references } : {}), status: "RUNNING", monitoring: true, started: Date.now(), seenRunning: true,
      work: { id: null, mode: work.mode, goal: work.goal, status: "RUNNING", phase: "READING", steps: [], plan: [], changes: [], started: Date.now() } };
    workTurns.push(turn);
    if (current?.id === sessionId) { drawTranscript(true); drawControls(); }
    try {
      const level = (work.mode === "task" || work.mode === "estimate") && Number.isInteger(work.level) ? work.level : undefined;
      // A goal and feature-sized work (level 21 up) start with an estimate of their time; a time budget always does.
      const estimate = work.mode === "goal" || (work.mode === "task" && (level ?? 23) > 20);
      // The reasoning level chosen in the prompt (기본: the AI API connection's).
      const effort = chosenEffort();
      // The 업무·직원·프로젝트 of this work: its lessons (학습) go to Codex and new ones are kept for it.
      const own = current?.id === sessionId ? current?.target ?? null : null;
      // A 업무·직원·프로젝트 picked in the command prompt (@ or + menu) goes as chosen, like one picked on its page.
      let target = own ?? (scope && scopeChosen ? scope : null) ?? (current?.id === sessionId || !current ? picked : null), routed = null;
      // A session just made with the target the rules found for this request: shown as found automatically.
      if (own && along.routing) { const found = await along.routing; if (found?.type === own.type && found.id === own.id) routed = { ...own, by: found.by }; }
      if (!target && work.mode !== "script") {
        const found = await (along.routing ?? judge(work.goal));
        // On a 업무·직원·프로젝트 page with nothing picked: one of that page's kind, else none (not the page's first).
        if (found && (!scope || found.type === scope.type)) target = routed = found;
      }
      // Found by the rules, or by the AI API model where the rules were unsure (shown as "자동 선택(AI 판단)").
      const routeBy = routed?.by === "MODEL" ? "MODEL" : "RULES";
      target = namedTarget(target);
      const brief = targetBrief(getSnapshot(), target);
      if (brief) context = [brief, context].filter(Boolean).join("\n\n");
      // A hand-over's board (its own work browser), kept with the session for its later turns.
      const browserKey = sessionBrowsers.get(sessionId) ?? nextBrowserKey;
      if (browserKey && sessionBrowsers.get(sessionId) !== browserKey) { sessionBrowsers.set(sessionId, browserKey); keepSessionBrowsers(); }
      // The board's page, opened in its browser when its first work starts.
      const browserUrl = browserKey && nextBrowserUrl ? nextBrowserUrl : null;
      nextBrowserUrl = null;
      const modelPrompt = nextPrompt;
      nextPrompt = null;
      const { id } = await post("/api/work-agent/start", { sessionId, goal: work.goal, mode: work.mode, context, ...(modelPrompt ? { prompt: modelPrompt } : {}), ...(browserKey ? { browserKey } : {}), ...(browserUrl ? { browserUrl } : {}), ...(level ? { level } : {}), ...(effort ? { effort } : {}), ...(target ? { target } : {}), ...(routed ? { route: { ...target, by: routeBy } } : {}),
        ...(work.minutes ? { minutes: work.minutes } : {}), ...(estimate ? { estimate: true } : {}),
        ...(work.script ? { script: work.script, language: work.language } : {}),
        ...(along.attachments?.length ? { attachments: along.attachments } : {}), ...(along.images?.length ? { images: along.images } : {}),
        ...(along.skills?.length ? { skills: along.skills } : {}), ...(along.references?.length ? { references: along.references } : {}) });
      Object.assign(turn.work, { id, ...(level ? { level } : {}), ...(effort ? { effort } : {}), ...(target ? { target } : {}), ...(routed ? { route: { ...target, by: routeBy } } : {}), ...(work.minutes ? { budget: work.minutes } : {}) });
      // 중지 pressed while it was starting.
      if (turn.stopping) void post("/api/work-agent/stop", { id }).catch(() => {});
    } catch (error) {
      workTurns.splice(workTurns.indexOf(turn), 1);
      if (current?.id === sessionId) { drawTranscript(true); drawControls(); }
      throw error;
    }
    if (current?.id === sessionId) drawTranscript(true);
    void followWork(turn);
  }
  function updateLiveView(progress, retryAt) {
    if (!liveView) return;
    const output = progress?.output ?? "";
    liveView.activity.dataset.state = retryAt ? "rate-wait" : output ? "writing" : "waiting";
    liveView.failures = 0;
    msg(liveView.feedback, retryAt ? "재요청 대기" :
      activityLabels[progress?.phase] ?? (output ? "응답 작성 중" : states.RUNNING));
    const keepBottom = transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 56;
    const log = workLog(liveView.id);
    // A simple request is answered in one fast pass (the server says so): one step instead of the review loop.
    if (progress?.speed === "QUICK" && !log.quick && log.current < 0) {
      log.quick = true;
      log.plan = [{ phase: "DRAFTING", label: "빠른 답변", optional: false, state: "pending" }];
    }
    const phase = progress?.phase;
    // A new step (or loop pass) starts only when the phase changes, not on every progress poll.
    if (stepNames[phase] && currentPhase(log) !== phase) enterPhase(log, phase, output);
    if (output && output !== log.baseline) {
      log.baseline = null;
      if (log.current < 0) enterPhase(log, "DRAFTING");
      const entry = log.entries.at(-1);
      // A new pass in the same step (another candidate, a continuation) is added under it.
      if (entry.text && !output.startsWith(entry.text.slice(0, 40))) log.entries.push({ index: entry.index, pass: entry.pass, text: output });
      else entry.text = output;
    }
    const signature = JSON.stringify([log.plan.map(step => step.state), log.entries.map(entry => entry.text.length)]);
    if (liveView.signature !== signature) {
      liveView.signature = signature;
      liveView.steps.replaceChildren(stepListView(modelSteps(liveView.id), log.openSteps));
    }
    if (keepBottom) transcript.scrollTop = transcript.scrollHeight;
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
        // The newest page again (the answer is its last turn), joined to the older turns read before.
        const newest = await call("session", { id, limit: turnPage });
        keepSession(withNewest(current?.id === id ? current : sessionCache.get(id), newest));
        if (disposed || !attached || current?.id !== id || liveTurn()?.id !== turnId) return;
        const finish = () => {
          if (disposed || !attached || current?.id !== id || liveTurn()?.id !== turnId) return;
          // Joined to what is read by then (older turns may have been read while the answer was written out).
          current = keepSession(withNewest(current, newest));
          drawTranscript();
          drawControls();
          void fileChanges.setSession(id);
          applyInstructed(completed);
        };
        const completed = newest.turns.find(turn => turn.id === turnId);
        if (liveView?.id === turnId && completed?.output && completed.provider !== "local-script") {
          msg(liveView.feedback, "응답 작성 중");
          finishLog(turnId);
          revealText(liveView, completed.output, finish);
        } else { finishLog(turnId); finish(); }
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
    // Its folder at once, not the last session's while it is read.
    folderFor(id);
    // A session read before opens at once from what was read; the session is read again quietly and shown again
    // only if it changed meanwhile (another window, a run that finished).
    const cached = sessionCache.get(id);
    if (cached && matches(cached)) show(cached);
    // Its newest turns only (a long session opens with its last part; older ones are read as it is scrolled up).
    // The older pages read before (kept with the session) stay.
    const newest = await call("session", { id, limit: turnPage }, cached ? quietly : undefined);
    const known = current?.id === id ? current : sessionCache.get(id);
    const next = keepSession(withNewest(known, newest));
    if (disposed || marker !== sequence || !matches(next)) return;
    if (cached && current?.id === id) {
      if (JSON.stringify(next) === JSON.stringify(known)) return;
      current = next;
      drawSessions(); drawTranscript(); drawControls(); pollSession();
      return;
    }
    show(next);
  }
  function show(next) {
    const id = next.id;
    closeCompletion();
    rememberDraft();
    current = next;
    // Its newest page is drawn until its work runs are read too (loadWorkRuns pins it).
    windowFrom = null;
    // It opens with its newest work runs, like a session opened for the first time: the older ones read before are
    // let go, and read again as the conversation is scrolled up.
    const ended = workTurns.filter(turn => turn.sessionId === id && turn.work.id && turn.work.status !== "RUNNING" && !turn.following && !turn.work.rewound)
      .sort((left, right) => left.started - right.started);
    const older = new Set(ended.slice(0, Math.max(0, ended.length - runPage)));
    if (older.size) {
      workTurns = workTurns.filter(turn => !older.has(turn));
      runsLeft.set(id, (runsLeft.get(id) ?? 0) + older.size);
    }
    const draft = drafts.get(id);
    prompt.value = draft?.prompt ?? "";
    attachments = draft?.files ?? [];
    images = draft?.images ?? [];
    skillIds = draft?.skills ?? [];
    tags = draft?.tags ?? [];
    picked = null;
    sizePrompt();
    msg(status, "");
    drawSessions(); drawTranscript(true); drawControls();
    // Opened from a new conversation, the session's title bar (drawControls) appears above it: still at its newest.
    transcript.scrollTop = transcript.scrollHeight;
    pollSession();
    folderFor(id);
    void loadFolder(id);
    void loadWorkRuns(id);
    prompt.focus({ preventScroll: true });
  }
  function newSession() {
    closeCompletion();
    monitoringTurns = [];
    rememberDraft();
    sequence++;
    stopPoll();
    current = null;
    // A new conversation is drawn whole.
    windowFrom = -Infinity;
    attachments = [];
    images = [];
    skillIds = [];
    tags = [];
    prompt.value = "";
    sizePrompt();
    msg(status, "");
    drawSessions(); drawTranscript(true); drawControls();
    folderFor(null);
    void loadFolder(null);
  }
  async function saveSession(changes) {
    if (!current) return;
    const marker = sequence;
    const updated = await call("edit-session", { id: current.id, title: current.title,
      archived: current.archived, ...changes });
    if (disposed || marker !== sequence || current?.id !== updated.id) return false;
    current = keepSession(updated);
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
  // routing: the rules' 업무·직원·프로젝트 for the first request. A session made on a page where nothing was picked takes
  // the one of that page's kind the rules found — or none, never the page's first item by default.
  async function createSession(name, marker, routing = null) {
    let target = scope ?? picked;
    if (scope && !scopeChosen) { const found = await routing; target = found && found.type === scope.type ? { type: found.type, id: found.id, name: found.name } : null; }
    const created = await call("create-session", { title: name, target,
      expectedRevision: getSnapshot().revision });
    if (marker !== sequence || disposed) return false;
    current = keepSession(created);
    if (queued.has(null)) { queued.set(created.id, [...queued.get(null), ...(queued.get(created.id) ?? [])]); queued.delete(null); }
    // The new session is listed right away (the list itself is read again in the background).
    sessions = [created, ...sessions.filter(item => item.id !== created.id)];
    drawSessions();
    drawControls();
    void loadSessions({ reset: true });
    // The new session takes the folder shown for it (the one chosen last) at once.
    if (sessionFolder) { sessionFolders = { ...sessionFolders, [created.id]: sessionFolder }; keepFolders(); }
    await loadFolder(created.id,true);
    return marker === sequence && !disposed;
  }
  // The command prompt page only (no page target there): a 업무·직원·프로젝트 picked for the requests that follow. A session
  // that already has its own target is left as it is: the pick starts a new session (what is typed goes with it).
  function pickTarget(target) {
    if (scope || scopeLocked || submitting || liveTurn()) return;
    const next = target ? namedTarget(target) : null;
    if (next && current?.target && scopeKey(current.target) !== scopeKey(next)) {
      const draft = { text: prompt.value, files: attachments, images, skills: skillIds, tags };
      newSession();
      prompt.value = draft.text; attachments = draft.files; images = draft.images; skillIds = draft.skills; tags = draft.tags;
      sizePrompt();
    }
    picked = next;
    drawControls();
    if (next) msg(status, `${labels[next.type]} "${next.name}"(으)로 진행합니다.`);
  }
  function chooseTarget(target){
    if(submitting||liveTurn())return;
    if(scopeKey(target)===scopeKey(current?.target??scope))return;
    const draft={text:prompt.value,files:attachments,images,skills:skillIds,tags};
    scope=target;newSession();prompt.value=draft.text;attachments=draft.files;images=draft.images;skillIds=draft.skills;tags=draft.tags;
    sizePrompt();drawControls();void loadSessions({reset:true});onTargetChange(target);
  }
  function selectionRow(title, value, detail) {
    const checkbox = input("checkbox");
    checkbox.value = value;
    checkbox.checked = pickerSelection.has(value);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) pickerSelection.add(value);
      else pickerSelection.delete(value);
    });
    const row = make("label", "", "console-picker-choice");
    const description = make("span", "", "console-picker-choice-text");
    description.append(make("strong", title));
    if (detail && detail !== title) description.append(make("small", detail, "console-picker-reference-id"));
    checkbox.setAttribute("aria-label", title);
    row.append(checkbox, description);
    return row;
  }
  // The picker lists skills (several, 스킬 적용) or, in the command prompt, 업무·직원·프로젝트 (one, picked on click).
  let pickerMode = "skills";
  function renderTargetItems(query) {
    const groups = [["business", "업무"], ["employee", "직원"], ["project", "프로젝트"]];
    const found = targetChoices(normalizeIntegrationName(query), 500);
    for (const [type, title] of groups) {
      const items = found.filter(item => item.type === type);
      if (!items.length) continue;
      directoryItems.append(make("h3", title, "console-picker-group"));
      for (const item of items) {
        const row = button("", () => { pickTarget({ type, id: item.id, name: item.name }); picker.close(); prompt.focus(); }, "console-picker-choice console-target-choice");
        const chosen = scopeKey(current?.target ?? picked) === scopeKey({ type, id: item.id });
        row.setAttribute("aria-pressed", String(chosen));
        const description = make("span", "", "console-picker-choice-text");
        description.append(make("strong", item.name));
        if (item.id !== item.name) description.append(make("small", item.id, "console-picker-reference-id"));
        row.append(svgIcon(type), description);
        directoryItems.append(row);
      }
    }
    msg(pickerStatus, "고른 대상으로 다음 요청을 진행합니다. 입력창의 태그에서 ✕로 뺄 수 있습니다.");
    if (!directoryItems.children.length) directoryItems.append(make("p", "일치하는 항목이 없습니다.", "console-picker-empty"));
    directoryItems.scrollTop = 0;
  }
  function openTargetPicker() {
    if (scope) return;
    pickerMode = "target";
    msg(pickerHeading, "업무·직원·프로젝트 선택");
    pickerHeader.firstElementChild.replaceWith(svgIcon("business"));
    pickerSearch.placeholder = "업무·직원·프로젝트 이름";
    pickerConfirm.hidden = true;
    pickerSearch.value = "";
    picker.showModal();
    renderPickerItems();
    pickerSearch.focus();
  }
  function renderPickerItems() {
    const query = pickerSearch.value.trim().toLocaleLowerCase();
    directoryItems.replaceChildren();
    if (pickerMode === "target") return renderTargetItems(query);
    const found = (getSnapshot()?.pieces ?? []).filter(piece => piece.availability === "AVAILABLE" &&
      [piece.name, piece.id, piece.descriptionKo].some(value => value?.toLocaleLowerCase().includes(query)));
    for (const piece of found.slice(0, 80)) directoryItems.append(selectionRow(piece.name, piece.id, piece.id));
    msg(pickerStatus, found.length > 80 ? "처음 80개를 표시합니다. 이름이나 ID로 검색하세요." : "최대 4개 · 다음 요청에 스킬 지침이 포함됩니다.");
    if (!directoryItems.children.length)directoryItems.append(make("p","일치하는 항목이 없습니다.","console-picker-empty"));
    directoryItems.scrollTop=0;
  }
  function openSkillPicker() {
    pickerMode = "skills";
    msg(pickerHeading, "스킬 선택");
    pickerHeader.firstElementChild.replaceWith(svgIcon("skill"));
    pickerSearch.placeholder = "스킬 이름 또는 ID";
    pickerConfirm.hidden = false;
    pickerSelection = new Set(skillIds);
    pickerSearch.value = "";
    picker.showModal();
    renderPickerItems();
    pickerSearch.focus();
  }
  const pickerConfirm=button("스킬 적용",()=>{
    if (pickerSelection.size > 4) {msg(pickerStatus,errors.CONSOLE_INVALID_SKILL);return;}
    skillIds = [...pickerSelection];
    picker.close();
    drawControls();
    prompt.focus();
  },"button primary");
  const pickerHeader = make("header", "", "console-picker-header");
  const pickerHeading = make("h2", "스킬 선택");
  const pickerClose = iconButton("close", "닫기", () => picker.close());
  pickerHeader.append(svgIcon("skill"), pickerHeading, pickerClose);
  const pickerSearchField=field("이름으로 검색",pickerSearch);
  pickerSearchField.classList.add("console-picker-search");
  pickerSearch.placeholder = "스킬 이름 또는 ID";
  pickerSearch.addEventListener("input",renderPickerItems);
  const pickerBody=make("div","","console-picker-body");
  pickerBody.append(pickerSearchField,directoryItems,pickerStatus);
  const pickerActions = make("footer", "", "console-picker-actions");
  const pickerDismiss = button("취소", () => picker.close(), "button quiet");
  pickerActions.append(pickerDismiss, pickerConfirm);
  picker.append(pickerHeader, pickerBody, pickerActions);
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
  // 다시 이어서 하기: work stopped by the model server's limits (429, a used-up plan) goes on in the same Codex
  // conversation with one press — from where it stopped, or from a step picked here.
  const resumeDialog = make("dialog", "", "console-resume-dialog");
  resumeDialog.setAttribute("aria-label", "다시 이어서 하기");
  const resumeHeader = make("header", "", "console-resume-header");
  resumeHeader.append(make("h2", "다시 이어서 하기"), make("p", "모델 서버의 요청 제한으로 멈춘 작업입니다. 어디서부터 이어갈지 고르세요."));
  const resumeBody = make("div", "", "console-resume-body");
  const resumeActions = make("footer", "", "console-resume-actions");
  // 멈춘 곳부터: the same conversation goes on. A past step: the work folder's files go back to right before it, and
  // a new conversation starts with the history up to that step only (what came after it is gone from both).
  const resumeConfirm = button("이어서 하기", async () => {
    const picked = resumeBody.querySelector("input[name=resume-from]:checked");
    const step = picked?.value === "end" ? null : resumeSteps[Number(picked?.value)];
    if (!step) {
      resumeDialog.close();
      submitWith({ text: "모델 서버의 요청 제한으로 멈춘 작업을 이어서 해 주세요. 지금까지 한 일은 그대로 두고, 남은 일을 끝까지 진행해 주세요.",
        attachments: [], images: [], skillIds: [], tags: [] });
      return;
    }
    resumeConfirm.disabled = true;
    let back;
    try { back = await post("/api/work-agent/rewind", { sessionId: current?.id, runId: step.runId, step: step.step }); }
    catch (error) { resumeConfirm.disabled = false; window.alert("되돌리지 못했습니다: " + error.message); return; }
    resumeConfirm.disabled = false;
    resumeDialog.close();
    // The conversation goes back to that step: the run shows its steps up to it, later runs are gone from view; the
    // engine's own conversation is back at the start of that request, and the redo goes on from there.
    applyRewind(back);
    drawTranscript(true);
    const index = resumeSteps.indexOf(step);
    const earlier = resumeSteps.slice(0, index).map((item, number) => `${number + 1}. ${String(item.label).slice(0, 160)}`);
    // The conversation shows one short line; the history up to that step goes to the model only.
    const shown = `↩ 요청 제한으로 멈춘 작업을 "${String(step.label).slice(0, 80)}" 단계 직전으로 되돌려 다시 합니다` +
      (back.restored.length ? ` · 되돌린 파일 ${back.restored.length}개` : "") + (back.missing.length ? ` · 못 되돌린 파일 ${back.missing.length}개` : "");
    const text = [`모델 서버의 요청 제한으로 멈춘 작업을 "${String(step.label).slice(0, 160)}" 단계 직전으로 되돌렸습니다. 그 단계부터 다시 진행해 주세요.`,
      "[처음 요청]\n" + String(resumeFirst?.goal ?? "").slice(0, 2500),
      earlier.length ? "[그 단계 전까지 한 일]\n" + earlier.slice(-40).join("\n") : "",
      "[작업 폴더] " + (back.restored.length ? `되돌린 파일 ${back.restored.length}개: ${back.restored.slice(0, 20).join(", ")}` : "되돌릴 파일 변경 없음") +
        (back.missing.length ? `\n되돌리지 못한 파일(지금 내용 그대로): ${back.missing.slice(0, 20).join(", ")}` : "") +
        "\n파일은 이 단계 직전 상태입니다. 그 뒤에 실행한 명령의 다른 효과(설치, Git, 서버 등)는 남아 있을 수 있으니 확인하세요."].filter(Boolean).join("\n\n");
    nextPrompt = text.slice(0, 7800);
    submitWith({ text: shown, attachments: [], images: [], skillIds: [], tags: [] });
  }, "button primary");
  resumeConfirm.dataset.resumeConfirm = "";
  resumeConfirm.autofocus = true;
  resumeActions.append(button("취소", () => resumeDialog.close(), "button secondary"), resumeConfirm);
  resumeDialog.append(resumeHeader, resumeBody, resumeActions);
  // What going back did (rewind's answer), on the runs read here: a run gone back into shows its steps before that
  // step, the runs after the point are gone from the conversation.
  function applyRewind(back) {
    for (const turn of workTurns) {
      if (back.cut && turn.work.id === back.cut.runId) turn.work.rewoundFrom = back.cut.step;
      if (back.hidden?.includes(turn.work.id)) turn.work.rewound = true;
    }
  }
  // How the engine's own conversation went back, in a few words.
  const rewindTalk = conversation => !conversation ? "" : ({ codex: "Codex", claude: "Claude" })[conversation.engine] + " 대화: " +
    ({ back: "그 시점에서 이어 갑니다", same: "그대로 이어 갑니다", new: "처음으로 돌아가 새 대화로 시작합니다", lost: "되돌리지 못해 새 대화로 시작합니다(그때까지의 요청·결과를 함께 보냄)" })[conversation.state];
  // 여기로 되돌아가기: a request of the conversation, gone back to as in Codex's and Claude's own apps — that request
  // and what came after leave the conversation (the engine's own conversation too), the files changed since go back,
  // and the request is put in the prompt to send again or change. Nothing is sent by itself.
  const rewindDialog = make("dialog", "", "console-resume-dialog console-rewind-dialog");
  rewindDialog.setAttribute("aria-label", "이 요청 직전으로 되돌아가기");
  const rewindHeader = make("header", "", "console-resume-header");
  rewindHeader.append(make("h2", "이 요청 직전으로 되돌아가기"), make("p", "대화와 작업 폴더를 이 요청을 보내기 직전으로 되돌립니다."));
  const rewindBody = make("div", "", "console-resume-body");
  const rewindStatus = make("span", "", "console-debug-status");
  rewindStatus.setAttribute("role", "status");
  const rewindFiles = make("input");
  rewindFiles.type = "checkbox";
  let rewindTurn = null;
  const rewindConfirm = button("되돌아가기", async () => {
    const turn = rewindTurn;
    if (!turn || !current) return;
    rewindConfirm.disabled = true;
    msg(rewindStatus, "되돌리는 중…");
    let back;
    try { back = await post("/api/work-agent/rewind", { sessionId: current.id, runId: turn.work.id, files: rewindFiles.checked }); }
    catch (error) { rewindConfirm.disabled = false; msg(rewindStatus, "되돌리지 못했습니다: " + error.message); return; }
    rewindConfirm.disabled = false;
    rewindDialog.close();
    applyRewind(back);
    // The request comes back to the prompt (unless something is being typed there).
    if (!prompt.value.trim()) { prompt.value = back.request || turn.request || ""; sizePrompt(); updateSend(); }
    drawTranscript(true);
    drawControls();
    void fileChanges.setSession(current.id);
    msg(status, ["이 요청 직전으로 되돌아갔습니다", rewindFiles.checked ? `되돌린 파일 ${back.restored.length}개` + (back.missing.length ? ` (못 되돌린 파일 ${back.missing.length}개)` : "") : "파일은 그대로",
      rewindTalk(back.conversation)].filter(Boolean).join(" · "));
    prompt.focus({ preventScroll: true });
  }, "button primary");
  rewindConfirm.dataset.rewindConfirm = "";
  const rewindActions = make("footer", "", "console-resume-actions");
  rewindActions.append(rewindStatus, button("취소", () => rewindDialog.close(), "button secondary"), rewindConfirm);
  rewindDialog.append(rewindHeader, rewindBody, rewindActions);
  function openRewind(turn) {
    if (!current || !turn.work?.id) return;
    rewindTurn = turn;
    // What leaves: this request and every later one read here (all of them: the newest are read first).
    const after = workTurns.filter(item => item.sessionId === current.id && !item.work.rewound && item.started >= turn.started);
    const paths = new Set(after.flatMap(item => (item.work.steps ?? []).filter(step => step.path).map(step => step.path)));
    const quote = make("blockquote", String(turn.request ?? "").slice(0, 300) + (String(turn.request ?? "").length > 300 ? "…" : ""), "console-rewind-request");
    const engine = ({ codex: "Codex", claude: "Claude" })[turn.work.engine] ?? "작업";
    const facts = make("ul", "", "console-rewind-facts");
    facts.append(make("li", after.length > 1 ? `이 요청과 그 뒤의 요청 ${after.length - 1}개(답과 작업 과정 포함)가 대화에서 빠집니다.` : "이 요청(답과 작업 과정 포함)이 대화에서 빠집니다."),
      make("li", `${engine} 대화도 이 요청 직전 시점으로 돌아가, 다음 요청은 거기서 이어집니다.`),
      make("li", "요청 내용은 입력창에 다시 넣어 드립니다. 고쳐서 보내거나 그대로 다시 보낼 수 있습니다."));
    const choice = make("label", "", "console-resume-choice");
    rewindFiles.checked = paths.size > 0;
    rewindFiles.disabled = paths.size === 0;
    choice.append(rewindFiles, make("span", paths.size ? `그 뒤로 바뀐 파일 ${paths.size}개도 그때 내용으로 되돌리기` : "그 뒤로 바뀐 파일이 없습니다"),
      make("small", "명령의 다른 효과(설치, Git, 서버 등)는 되돌리지 않습니다."));
    rewindBody.replaceChildren(quote, facts, choice);
    msg(rewindStatus, "");
    rewindConfirm.disabled = false;
    rewindDialog.showModal();
  }
  let resumeSteps = [];
  // The work a 다시 이어서 하기 goes on with: the stopped run and, back through each earlier 다시 이어서 하기, the
  // request that started it — so the steps to pick from build up over every rebind, not just the last run's.
  const resumed = run => /요청 제한으로 멈춘 작업을/u.test(String(run?.goal ?? ""));
  function resumeChain(run) {
    const runs = workTurns.filter(turn => turn.sessionId === (current?.id ?? null) && !turn.work.rewound).map(turn => turn.work).sort((a, b) => (a.started ?? 0) - (b.started ?? 0));
    let at = runs.findIndex(item => item.id === run.id);
    if (at < 0) return [run];
    const chain = [runs[at]];
    while (resumed(chain[0]) && at > 0) chain.unshift(runs[--at]);
    return chain;
  }
  let resumeFirst = null;
  async function openResume(run) {
    // The work may have begun in runs not read yet (many 다시 이어서 하기): they are read first.
    const id = current?.id;
    for (let pages = 0; pages < 8 && id && runsLeft.get(id) && resumed(resumeChain(run)[0]); pages++) await readOlderRuns(id).catch(() => runsLeft.set(id, 0));
    if (disposed || current?.id !== id || resumeDialog.open) return;
    const chain = resumeChain(run);
    resumeFirst = chain[0];
    resumeSteps = chain.flatMap((item, index) => (item.steps ?? []).filter(step => step.label && !["note", "user", "done", "reasoning", "say"].includes(step.action) && !(item.rewoundFrom && step.step >= item.rewoundFrom))
      .map(step => ({ ...step, runId: item.id, part: index === 0 ? "처음 요청" : `${index}번째 이어서 하기` }))).slice(-40);
    // A command shows in the code font; a file change as its label says it (수정 · 경로).
    const choice = (value, label, note, checked, action = "") => {
      const row = make("label", "", "console-resume-choice");
      row.dataset.action = action;
      const radio = make("input");
      radio.type = "radio"; radio.name = "resume-from"; radio.value = value; radio.checked = checked;
      const name = make("span", label);
      name.title = label;
      row.append(radio, name);
      if (note) row.append(make("small", note));
      return row;
    };
    resumeBody.replaceChildren(choice("end", "멈춘 곳부터 이어서", "지금까지 한 일은 그대로 두고 남은 일을 합니다.", true));
    // Rebinds so far: the first request and each 다시 이어서 하기 (the steps below cover them all).
    if (chain.length > 1) {
      const history = make("p", `이 작업은 ${chain.length}번 멈췄습니다 · 처음 요청 "${String(chain[0].goal ?? "").slice(0, 60)}" 뒤 이어서 하기 ${chain.length - 1}번`, "console-resume-history");
      history.dataset.resumeHistory = String(chain.length);
      resumeBody.prepend(history);
    }
    if (resumeSteps.length) {
      const list = make("div", "", "console-resume-steps");
      // Newest first: the step where the work stopped is the top row (the numbers still count from the first step).
      list.append(...resumeSteps.map((step, index) => choice(String(index), `${index + 1}. ${String(step.label).slice(0, 80)}`, chain.length > 1 ? step.part : "", false, step.action)).reverse());
      resumeBody.append(make("h3", "특정 단계부터 다시 (최근 단계가 위)"), make("p", "고른 단계 직전으로 되돌아가 다시 합니다: 그 단계부터 바뀐 파일은 그 전 내용으로 돌아가고, 새 대화가 그 단계까지의 이력만 가지고 시작합니다. 명령의 다른 효과(설치, Git 등)는 되돌리지 않습니다."), list);
    }
    resumeDialog.showModal();
  }
  const debugDialog = make("dialog", "", "console-resume-dialog console-debug-dialog");
  debugDialog.setAttribute("aria-label", "세션 진단");
  const debugHeader = make("header", "", "console-resume-header");
  const debugNote = make("p", "");
  debugHeader.append(make("h2", "세션 진단"), debugNote);
  const debugBody = make("div", "", "console-resume-body");
  const debugText = make("pre", "", "console-debug-text");
  const debugStatus = make("span", "", "console-debug-status");
  let debugReport = null;
  const debugActions = make("footer", "", "console-resume-actions");
  const debugCopy = button("복사", () => {
    void navigator.clipboard?.writeText(JSON.stringify(debugReport, null, 2)).then(() => msg(debugStatus, "복사했습니다."), () => msg(debugStatus, "복사하지 못했습니다."));
  }, "button secondary");
  const debugSave = button("파일로 저장", () => {
    const link = make("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(debugReport, null, 2)], { type: "application/json" }));
    link.download = `세션진단-${(debugReport?.sessionId ?? "session").slice(0, 8)}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "")}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    msg(debugStatus, "저장했습니다.");
  }, "button secondary");
  debugActions.append(debugStatus, debugCopy, debugSave, button("닫기", () => debugDialog.close(), "button primary"));
  debugBody.append(debugText);
  debugDialog.append(debugHeader, debugBody, debugActions);
  // The report as plain lines: problems first, then each run (request, state, Codex conversation, model requests,
  // last steps, the end of Codex's record).
  function debugLines(report) {
    const out = [`세션 ${report.sessionId} · 작업 ${report.runs}개 · ${report.made}`, `Codex 기록 폴더: ${report.codexHome}`, ""];
    out.push(report.problems.length ? "■ 찾은 문제" : "■ 찾은 문제 없음", ...report.problems.map(line => "  - " + line), "");
    for (const run of report.report) {
      out.push(`■ ${run.no}번 작업 · ${run.status}${run.result ? " · " + run.result : ""} · ${run.started}${run.finished ? " → " + run.finished : ""}`);
      out.push("  요청: " + run.request.replace(/\s+/g, " "));
      if (run.folder) out.push("  폴더: " + run.folder);
      if (run.error) out.push("  오류: " + run.error.replace(/\s+/g, " "));
      if (run.codex) {
        out.push(`  ${run.codex.engine === "claude" ? "Claude" : "Codex"} 대화: ${run.codex.thread ?? "(없음)"} · ${run.codex.continued === true ? "이어서" : run.codex.continued === false ? (run.codex.fresh ? "새 대화(과거 단계에서 다시)" : "새 대화") : "-"}`);
        out.push("  Codex 기록 파일: " + (run.codex.record ? `${run.codex.record.path} (${run.codex.record.size} bytes, ${run.codex.record.modified})` : "없음"));
      }
      const statuses = Object.entries(run.modelRequests.byStatus).map(([code, count]) => `${code}×${count}`).join(", ");
      out.push(`  모델 요청: ${run.modelRequests.total}번${statuses ? " (" + statuses + ")" : ""}`);
      if (run.timing) out.push("  시간(ms): " + Object.entries(run.timing).map(([name, ms]) => `${name} ${ms}`).join(", "));
      out.push(`  단계 ${run.steps}개 · 마지막: ` + run.lastSteps.map(step => `[${step.action}${step.ok === false ? " ✗" : ""}] ${step.label}`).join(" / "));
      if (run.codex?.record?.tail?.length) out.push("  Codex 기록 끝부분:", ...run.codex.record.tail.map(line => "    " + line));
      out.push("");
    }
    return out.join("\n");
  }
  async function openDebug() {
    if (!current) return;
    debugReport = null;
    msg(debugStatus, "");
    debugNote.textContent = "읽는 중…";
    debugText.textContent = "";
    debugCopy.disabled = debugSave.disabled = true;
    debugDialog.showModal();
    try {
      debugReport = await post("/api/work-agent/debug", { sessionId: current.id });
      debugReport.title = current.title ?? "";
      debugNote.textContent = debugReport.problems.length ? `문제 ${debugReport.problems.length}개를 찾았습니다. 파일로 저장해 보내면 원인을 볼 수 있습니다.` : "찾은 문제가 없습니다.";
      debugText.textContent = debugLines(debugReport);
      debugCopy.disabled = debugSave.disabled = false;
    } catch (error) { debugNote.textContent = "진단을 읽지 못했습니다: " + error.message; }
  }
  // Stopped by the model server's limits: 429, too many requests, a used-up plan window or balance.
  const limitStopped = text => /\b429\b|요청 제한|요청 한도|사용 한도|too many requests|rate[ _-]?limit|usage limit|1302|1308/iu.test(String(text ?? ""));
  async function deleteCurrentSession() {
    if (!current || deletingSession) return;
    const id = current.id;
    deletingSession = deleteConfirm.disabled = deleteCancel.disabled = true;
    try {
      await call("delete-session", { id });
      sessionCache.delete(id);
      void fileChanges.remove(id);
      // Its waiting goals go with it.
      goalQueue = goalQueue.filter(item => item.sessionId !== id);
      saveGoals();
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

  const sidebarHeader = make("div", "", "console-sidebar-header");
  sidebarHeader.append(make("h2", "대화 세션"), create);
  sidebar.append(sidebarHeader, sessionList, listStatus);
  const header = make("header", "", "console-header");
  const titleEditor = make("div", "", "console-title-editor");
  titleEditor.append(sessionTitle, saveTitleButton, debugButton, deleteButton);
  const folderChip = button("", () => void chooseFolder(), "console-folder-chip");
  header.append(titleEditor, folderChip);
  const actions = make("div", "", "console-compose-actions");
  const fileInput=input("file");
  fileInput.multiple=true;
  fileInput.hidden=true;
  fileInput.setAttribute("aria-label","내 PC 파일 첨부");
  fileInput.accept=".txt,.md,.json,.csv,.js,.mjs,.ts,.tsx,.jsx,.css,.html,.py,.java,.go,.rs,.sql,.xml,.yaml,.yml,.toml,.ini,.sh,.ps1";
  fileInput.addEventListener("change",()=>void run(async()=>{
    const selected=[...fileInput.files], marker=sequence;
    fileInput.value="";
    if(selected.length>4 || selected.some(file=>file.size>24000)){
      msg(status,"파일은 4개까지, 파일당 24KB까지 첨부할 수 있습니다.");
      return;
    }
    const uploads=await Promise.all(selected.map(async file=>({
      name:file.name,text:new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()),
    })));
    if(marker!==sequence)return;
    const merged=new Map(attachments.map(file=>[file.name.toLowerCase(),file]));
    for(const file of uploads)merged.set(file.name.toLowerCase(),file);
    if(merged.size>4){msg(status,"파일을 최대 4개 선택하세요.");return;}
    attachments=[...merged.values()];
    msg(status,"첨부할 파일을 선택했습니다.");
    drawControls();
  }));
  const imageInput = input("file");
  imageInput.multiple = true;
  imageInput.hidden = true;
  imageInput.accept = imageTypes.join(',');
  imageInput.setAttribute('aria-label', '내 PC 이미지 첨부');
  function readImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new window.FileReader();
      reader.addEventListener('load', async () => {
        const preview = new window.Image();
        preview.src = reader.result;
        try {
          await preview.decode();
          resolve({ name: file.name, mime: file.type, base64: reader.result.split(',')[1], bytes: file.size });
        } catch { reject(new Error('이미지를 열 수 없습니다. 파일이 손상됐는지 확인하세요.')); }
      });
      reader.addEventListener('error', () => reject(new Error('이미지 파일을 읽을 수 없습니다.')));
      reader.readAsDataURL(file);
    });
  }
  async function attachImages(files) {
    if (!files.length || submitting || liveTurn() || readingImages) return;
    if (getSnapshot()?.commandConsoleImages !== true) {
      msg(status, '이미지를 첨부하려면 SNC 서버를 업데이트하세요.');
      return;
    }
    const total = images.reduce((bytes, image) => bytes + image.bytes, 0) + files.reduce((bytes, file) => bytes + file.size, 0);
    if (images.length + files.length > 4 || total > 2 * maxImageBytes ||
        files.some(file => !imageTypes.includes(file.type) || !file.size || file.size > maxImageBytes || file.name.length > 140)) {
      msg(status, imageHelp);
      return;
    }
    const marker = sequence;
    readingImages = true;
    updateSend();
    try {
      const selected = await Promise.all(files.map(readImage));
      if (disposed || marker !== sequence) return;
      images = [...images, ...selected];
      msg(status, `${images.length}개 이미지를 첨부했습니다.`);
      drawControls();
    } catch (error) {
      if (!disposed && marker === sequence) msg(status, error.message);
    } finally {
      readingImages = false;
      if (!disposed) updateSend();
    }
  }
  imageInput.addEventListener('change', () => {
    const files = [...imageInput.files];
    imageInput.value = '';
    void attachImages(files);
  });
  prompt.addEventListener('paste', event => {
    const files = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith('image/'));
    if (!files.length) return;
    event.preventDefault();
    void attachImages(files);
  });
  const folderButton = button("", () => void chooseFolder(), "console-folder-control");
  folderButton.append(svgIcon("folder"), make("span", "", "console-folder-name"));
  // Work on the folder goes to the agent by itself; "/목표 …" registers a goal, "/대화 …" asks for a written answer.
  prompt.placeholder = "무엇을 도와드릴까요? 목표는 /목표 … 로 등록합니다";
  // The model for the next messages: the connected server's models (read when the API connection is saved).
  const modelPicker = make("select", "", "console-model-picker");
  modelPicker.setAttribute("aria-label", "모델 선택");
  modelPicker.title = "모델 선택 (AI API 연결의 모델 목록)";
  modelPicker.hidden = true;
  let modelState = { model: "", models: [] };
  function drawModels() {
    const { model, models } = modelState;
    const ids = [...new Set([model, ...models].filter(Boolean))];
    modelPicker.hidden = !ids.length;
    modelPicker.replaceChildren(...ids.map(id => Object.assign(make("option", id), { value: id })),
      Object.assign(make("option", "↻ 모델 목록 다시 읽기"), { value: "\u0000refresh" }));
    modelPicker.value = model;
  }
  async function loadModels(refresh = false) {
    try { modelState = await post("/api/local-model/models", { refresh }, modelState && !refresh ? quietly : undefined); }
    catch (error) { if (refresh) msg(status, "모델 목록을 읽지 못했습니다: " + error.message); }
    drawModels();
  }
  modelPicker.addEventListener("change", () => {
    const chosen = modelPicker.value;
    modelPicker.disabled = true;
    const done = () => { modelPicker.disabled = false; drawModels(); };
    if (chosen === "\u0000refresh") { void loadModels(true).finally(done); return; }
    void post("/api/local-model/select", { model: chosen })
      .then(result => { modelState = result; msg(status, "다음 메시지부터 " + result.model + " 모델을 씁니다."); },
        error => msg(status, "모델을 바꾸지 못했습니다: " + error.message))
      .finally(done);
  });
  // The reasoning level for the next requests (kept on this PC): 기본 is the AI API connection's setting.
  const effortKey = "snc.console.effort";
  const effortPicker = make("select", "", "console-model-picker console-effort-picker");
  effortPicker.setAttribute("aria-label", "Reasoning effort");
  effortPicker.title = "Reasoning effort · 추론 수준 (낮을수록 빨리 답하고, 높을수록 오래 생각합니다)";
  effortPicker.replaceChildren(...[["", "Default"], ["low", "Low"], ["medium", "Medium"], ["high", "High"], ["xhigh", "XHigh"], ["max", "Max"], ["ultra", "Ultra"]]
    .map(([value, label]) => Object.assign(make("option", label), { value })));
  try { effortPicker.value = window.localStorage.getItem(effortKey) ?? ""; } catch { effortPicker.value = ""; }
  if (effortPicker.selectedIndex < 0) effortPicker.value = "";
  function chosenEffort() { return effortPicker.value || undefined; }
  effortPicker.addEventListener("change", () => {
    try { window.localStorage.setItem(effortKey, effortPicker.value); } catch {}
    msg(status, "다음 메시지부터 reasoning effort " + effortPicker.selectedOptions[0].textContent + "로 보냅니다.");
  });
  actions.append(addContext, folderButton, fileInput, imageInput, modelPicker, effortPicker, send, cancel);
  async function chooseFolder() {
    if (submitting) return;
    await fileChanges.choose();
    prompt.focus();
  }
  function drawFolder() {
    const name = folderName(sessionFolder);
    folderButton.title = sessionFolder ? "작업 폴더 · " + sessionFolder + " (눌러서 변경)" : "작업 폴더 선택 (이 PC)";
    folderButton.setAttribute("aria-label", folderButton.title);
    msg(folderButton.querySelector(".console-folder-name"), name || "폴더 선택");
    folderChip.hidden = !sessionFolder;
    msg(folderChip, sessionFolder ? "📁 " + name : "");
    folderChip.title = sessionFolder ? "작업 폴더 · " + sessionFolder + " (눌러서 변경)" : "";
  }
  drawFolder();
  // Instructions sent while an answer was coming, per session, in order (Codex's queued messages). Each can be
  // taken back into the box to edit, or dropped; the next one goes by itself when the answer ends.
  function drawQueue() {
    const list = queued.get(current?.id ?? null) ?? [];
    queueView.hidden = !list.length;
    queueView.replaceChildren(...list.map((item, index) => {
      const row = make("li", "", "console-queue-item");
      const extra = item.attachments.length + item.images.length + item.skillIds.length + (item.tags?.length ?? 0);
      row.append(make("span", "대기 " + (index + 1), "console-queue-badge"),
        make("span", item.text.replace(/\s+/gu, " ").slice(0, 140) + (extra ? ` · 첨부 ${extra}` : ""), "console-queue-text"),
        // 바로 보내기: the answer in progress stops and this instruction goes first (Codex's "send now").
        iconButton("send", "바로 보내기", () => {
          const going = runningWork();
          if (going?.work.id) {
            // The work in progress takes it as its next turn (Codex: the same thread).
            queued.set(current.id, list.filter(other => other !== item));
            void run(async () => {
              await post("/api/work-agent/note", { id: going.work.id, text: item.text });
              msg(status, "작업 중인 에이전트에게 바로 보냈습니다.");
            });
            drawControls();
            return;
          }
          queued.set(current.id, [item, ...list.filter(other => other !== item)]);
          const turn = liveTurn();
          if (turn) void run(async () => { await call("cancel", { sessionId: current.id, turnId: turn.id }); });
          else drainQueue();
          drawControls();
        }, "console-queue-action"),
        iconButton("edit", "수정", () => {
          queued.set(current.id, list.filter(other => other !== item));
          prompt.value = item.text + (prompt.value.trim() ? "\n" + prompt.value : "");
          attachments = [...attachments, ...item.attachments];
          images = [...images, ...item.images];
          skillIds = [...new Set([...skillIds, ...item.skillIds])];
          tags = mergeTags(tags, item.tags ?? []);
          sizePrompt(); drawControls(); prompt.focus();
        }, "console-queue-action"),
        iconButton("close", "삭제", () => { queued.set(current?.id ?? null, list.filter(other => other !== item)); drawControls(); }, "console-queue-action"));
      return row;
    }));
  }
  function drainQueue() {
    const list = queued.get(current?.id);
    if (draining || submitting || liveTurn() || runningWork() || !list?.length || current?.archived) return;
    const item = list.shift();
    if (!list.length) queued.delete(current.id);
    submitWith(item, { chat: item.chat });
  }
  // Sends `item` ({text, attachments, images, skillIds}) as if it had just been typed; what the reader is typing
  // meanwhile is put back afterwards (the submit reads the box synchronously).
  function submitWith(item, { chat = false } = {}) {
    const draft = { text: prompt.value, attachments, images, skillIds, tags };
    prompt.value = item.text; attachments = item.attachments; images = item.images; skillIds = item.skillIds; tags = item.tags ?? [];
    draining = true; pathsResolved = true;
    updateSend();
    try { composer.requestSubmit(); }
    finally {
      draining = false; pathsResolved = false;
      prompt.value = draft.text; attachments = draft.attachments; images = draft.images; skillIds = draft.skillIds; tags = draft.tags;
      sizePrompt(); drawControls();
    }
  }
  const composeBox = make("div", "", "console-compose-box");
  composeBox.append(completionPanel, queueView, attachmentsLabel, prompt, actions);
  composer.append(goalTray, composeBox, status);
  const history = createPromptHistory(window.localStorage);
  prompt.addEventListener("input", () => judgeAhead());
  prompt.addEventListener("input", event => {
    history.edited();
    updatePrompt();
    if (!event.isComposing) updateCompletion();
  });
  prompt.addEventListener("compositionend", updateCompletion);
  prompt.addEventListener("click", updateCompletion);
  prompt.addEventListener("blur", closeCompletion);
  prompt.addEventListener("keyup", event => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) updateCompletion();
  });
  completionList.addEventListener("mousedown", event => event.preventDefault());
  completionList.addEventListener("click", event => {
    const option = event.target.closest("[data-index]");
    if (option) chooseIntegration(Number(option.dataset.index));
  });
  prompt.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && !completion && (liveTurn() || runningWork())) {
      event.preventDefault();
      void run(stopCurrent);
      return;
    }
    if (completion) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeCompletion();
        return;
      }
      if (completionItems.length && ["ArrowDown","ArrowUp"].includes(event.key)) {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        completionSelection((completionIndex + delta + completionItems.length) % completionItems.length, true);
        return;
      }
      if (!event.shiftKey && (event.key === "Enter" || (event.key === "Tab" && completionItems.length))) {
        event.preventDefault();
        if (!event.repeat) chooseIntegration(completionIndex);
        return;
      }
    }
    // ↑ / ↓: the instructions sent before (명령 이력).
    const direction = historyKey(event, prompt);
    if (direction) {
      const text = history.move(direction, prompt.value);
      if (text === null) return;
      event.preventDefault();
      prompt.value = text;
      prompt.setSelectionRange(text.length, text.length);
      sizePrompt();
      updatePrompt();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.repeat) return;
    event.preventDefault();
    if (!send.disabled) composer.requestSubmit();
  });
  // Absolute paths in an instruction (Windows C:\…): the session works in the folder they name, and the
  // instruction goes on with paths relative to it, so file commands, the agent and attached files all find them.
  let pathsResolved = false;
  composer.addEventListener("submit", event => {
    event.preventDefault();
    if (send.disabled) return;
    history.add(prompt.value);
    if ((submitting || liveTurn() || runningWork()) && !draining) {
      // An answer or a work run is still going: the instruction (with what is attached to it) waits and goes when it
      // ends, as Codex queues messages; 바로 보내기 sends it at once.
      // A new session may still be being created: its instructions wait under no id and move to it once it exists.
      const key = current?.id ?? null;
      const list = queued.get(key) ?? [];
      list.push({ key: window.crypto.randomUUID(), text: prompt.value, attachments, images, skillIds, tags });
      queued.set(key, list);
      prompt.value = "";
      attachments = []; images = []; skillIds = []; tags = [];
      if (current) drafts.delete(current.id);
      sizePrompt();
      drawControls();
      msg(status, "대기열에 넣었습니다. 지금 작업이 끝나면 이어서 보냅니다.");
      return;
    }
    const written = pathsResolved ? [] : writtenPaths(prompt.value);
    if (written.length) {
      const original = prompt.value, marker = sequence;
      send.disabled = true;
      void (async () => {
        try {
          const result = await post("/api/local-changes/use-paths", { id: current?.id ?? null, paths: written });
          if (marker !== sequence || disposed || prompt.value !== original) return;
          if (result.folder) {
            await fileChanges.setSession(current?.id ?? null);
            prompt.value = relativeInstruction(original, result.paths);
          }
        } catch (error) { msg(status, error.message); return; }
        finally { send.disabled = false; }
        pathsResolved = true;
        try { composer.requestSubmit(); } finally { pathsResolved = false; }
      })();
      return;
    }
    const requested = prompt.value;
    // Every instruction goes to Codex (the session's thread), with what is attached to it (files, images, skills;
    // "/대화 …" too). Only "/모니터링 …" is answered by the app itself: a lookup of the monitoring sources.
    const monitoring = isMonitoringCommand(requested);
    let work = monitoring ? null : workRequest(requested, Boolean(sessionFolder));
    if (work && !["task", "goal", "estimate", "script"].includes(work.mode)) work = { mode: "task", goal: String(work.text ?? requested).trim() };
    const along = { attachments: attachments.map(({ name, text }) => ({ name, text })),
      images: images.map(({ name, mime, base64 }) => ({ name, mime, base64 })), skills: [...skillIds],
      references: tags.map(({ path, kind }) => ({ path, kind })) };
    const marker = sequence;
    submitting = true;
    drawControls(); drawSessions();
    status.classList.add("console-waiting");
    msg(status, monitoring ? "모니터링 조회 중" : work.mode === "goal" ? "목표 작업을 시작하는 중" : "Codex에 보내는 중");
    void run(async () => {
      if (monitoring) {
        const looking = runMonitoringCommand(requested, {get,post});
        loading?.hold(looking, panel);
        const output = await looking;
        if (disposed || marker !== sequence) return;
        monitoringTurns = [...monitoringTurns, {sessionId:current?.id ?? null, request:requested, output,
          attachments:[], status:"COMPLETED", monitoring:true, started:Date.now()}].slice(-8);
        if (prompt.value === requested) prompt.value = "";
        msg(status, "");
        sizePrompt();
        drawTranscript(true);
        return;
      }
      const going = work.mode === "goal" ? null : runningWork();
      if (going && !along.attachments.length && !along.images.length && !along.skills.length && !along.references.length) {
        // Codex is working in this session: the message is its next turn in the same thread. A run that has ended
        // meanwhile (or was lost to a restart) no longer takes notes: the message is then sent on its own.
        const delivered = await post("/api/work-agent/note", { id: going.work.id, text: work.goal ?? requested })
          .then(() => true, () => { Object.assign(going.work, { status: "STOPPED" }); going.status = "STOPPED"; return false; });
        if (delivered) {
          if (prompt.value === requested) prompt.value = "";
          msg(status, "작업 중인 Codex에게 전달했습니다.");
          sizePrompt();
          return;
        }
      }
      attachments = []; images = []; skillIds = []; tags = [];
      // Covered until Codex has started (session, 업무 판별, start); its progress then shows in the conversation.
      const starting = runWorkAgent(requested, work, marker, along);
      loading?.hold(starting, panel);
      await starting;
    }).finally(() => {
      status.classList.remove("console-waiting");
      submitting = false;
      if (!disposed) { drawControls(); drawSessions(); }
    });
  });

  main.append(header, transcript, composer);
  const tools = make("section", "", "console-tools");
  tools.setAttribute("aria-label", "브라우저 및 Git 작업 도구");
  tools.append(browserView.element, fileChanges.element);
  panel.append(sidebar, main, picker, deleteDialog, resumeDialog, rewindDialog, debugDialog);
  drawTranscript();
  return {
    // Requests another screen hands over (지식 블로그 올리기): a new session, the first sent at once, the rest as the
    // next turns (sent while Codex works, they wait their turn in the same conversation).
    // Requests another screen hands over (지식 블로그, 대시보드): {text, target} — the target is the 업무 the app already
    // knows the request belongs to, so it is never guessed from the request's words. Requests of one target share a new
    // session; another target starts another.
    async startRequests(items) {
      // Always new sessions: an archived session on screen does not stop them.
      if (!attached) return false;
      const idle = async () => { for (const end = Date.now() + 60000; submitting && Date.now() < end;) await new Promise(r => setTimeout(r, 200)); };
      let group;
      for (const item of items) {
        // files: documents that go along (the detailed instruction), so the message itself stays short to read.
        // browserKey: the board it is for — its work gets a work browser of its own (another board's work never shares it).
        const { text, target = null, url = null, files = [], browserKey = null } = typeof item === "string" ? { text: item } : item;
        if (group === undefined || scopeKey(target) + "|" + (browserKey ?? "") !== group) {
          await idle();
          newSession();
          // No work folder yet (a new PC): the requests work in the app's blog folder instead of asking for one.
          await folderLoading;
          if (!sessionFolder) await fileChanges.choose({place: 'blog'});
          picked = target ? namedTarget(target) : null;
          group = scopeKey(target) + "|" + (browserKey ?? "");
          nextBrowserKey = browserKey;
          nextBrowserUrl = browserKey ? url : null;
          // The blog page in 브라우저 작업 화면 (opened, shown): Codex works in that browser, so the user sees it. Only
          // before Codex starts on this session; later requests wait their turn and must not move its page.
          // Never holds the request up: a browser that is slow to start or a page slow to load (a company SSO) gets
          // four seconds, then the request goes anyway (Codex opens the page itself).
          // (A board's own browser is opened by its work and shown then.)
          if (url && !browserKey) await Promise.race([browserView.open(url).catch(() => {}), new Promise(r => setTimeout(r, 4000))]);
        }
        await idle();
        prompt.value = String(text).slice(0, prompt.maxLength > 0 ? prompt.maxLength : undefined);
        attachments = files.map(({name, text}) => ({name, text}));
        sizePrompt(); drawControls();
        composer.requestSubmit();
        await new Promise(r => setTimeout(r, 300));
      }
      // The session keeps the target it was made with; what the user types next is not tied to it.
      await idle();
      picked = null;
      nextBrowserKey = null;
      nextBrowserUrl = null;
      drawControls();
      return true;
    },
    insertIntegrationReference(reference) {
      if (submitting) return;
      const value=prompt.value.trimEnd();
      if (value.length + reference.length + 2 > prompt.maxLength) return;
      prompt.value=(value?value+'\n':'')+reference+' ';
      prompt.focus();
      prompt.setSelectionRange(prompt.value.length,prompt.value.length);
      sizePrompt();drawControls();
    },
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
    // locked: the page's own target (프로젝트·직원·업무), shown without a button to take it off.
    // chosen: the page's 업무·직원·프로젝트 was picked by the user (else it is the page's first, a default).
    // An element the app keeps up to date (지식 블로그 작업): shown in the conversation, at its end, in every session.
    // reveal: a press just started it — scrolled into view.
    // target: the 업무 it belongs to; a press (reveal) on an unrelated session opens a new one for it.
    showActivity(element, {reveal = false, target = null} = {}) {
      activity = element;
      activityTarget = target;
      if (reveal) revealActivity = true;
      placeActivity();
    },
    attach(container, selected = null, {locked = false, chosen = true} = {}) {
      scopeLocked = locked && Boolean(selected);
      scopeChosen = Boolean(selected) && chosen;
      // A 업무·직원·프로젝트 picked in the command prompt is that page's alone.
      if (selected) picked = null;
      const changed = scopeKey(scope) !== scopeKey(selected);
      const refresh = !attached || changed;
      const moved = panel.parentNode !== container;
      attached = true;
      void loadModels();
      if (moved) container.append(panel);
      container.append(tools);
      browserView.setActive(true);
      scope = selected;
      if (changed) {
        // This page's list as read before, at once; read again quietly below.
        const kept = listCache.get(scopeKey(selected));
        sessions = kept?.sessions ?? [];
        nextCursor = kept?.nextCursor ?? null;
        if (current ? !matches(current) : true) newSession();
        sessionList.scrollTop = 0;
      }
      drawControls();
      sizePrompt();
      placeActivity();
      if (!scope && (refresh || moved)) prompt.focus({ preventScroll: true });
      if (refresh) {
        loadConnections();
        void loadSessions({ reset: true });
        if (!changed) void fileChanges.setSession(current?.id ?? null);
        if (current && matches(current) && !submitting) {
          void run(async () => {
            const newest = await call("session", { id: current.id, limit: turnPage }, quietly);
            if (attached && current?.id === newest.id) {
              current = keepSession(withNewest(current, newest));
              drawTranscript(); drawControls(); pollSession();
              void loadWorkRuns(newest.id);
            }
          });
        }
      }
    },
    detach() { attached = false; closeCompletion(); browserView.setActive(false); stopPoll(); window.clearInterval(elapsedTimer); elapsedTimer = null; },
    dispose() {
      disposed = true; stopPoll(); window.clearInterval(elapsedTimer);
      browserView.dispose();
      if (picker.open) picker.close();
      if (deleteDialog.open) deleteDialog.close();
      panel.remove();
    },
  };
}
