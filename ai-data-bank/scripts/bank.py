#!/usr/bin/env python3
"""Portable SNC knowledge bank. Python 3.10+, standard library only."""
from __future__ import annotations
import argparse
import contextlib
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from skill_source import document_path

ROOT = Path(__file__).resolve().parents[1]
SAFE_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,100}$")
DOMAINS = {"development", "code", "testing", "esh", "erp", "operations", "desktop", "common", "knowledge", "snc", "openviking", "methodology"}

def emit(value):
    print(json.dumps(value, ensure_ascii=False, indent=2))

def load(path, fallback=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else fallback

def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    try:
        temp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)

@contextlib.contextmanager
def lock(root, name='bank'):
    local = root / ".local"
    local.mkdir(parents=True, exist_ok=True)
    file = local / f"{name}.lock"
    try:
        fd = os.open(file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        raise ValueError("다른 bank 작업이 실행 중입니다. 종료된 작업의 잠금이면 .local/bank.lock을 확인하세요.")
    try:
        os.close(fd)
        yield
    finally:
        file.unlink(missing_ok=True)

def scan(root=ROOT):
    documents, seen = [], set()
    for path in sorted((root / "knowledge").rglob("*.md")):
        if not path.resolve().is_relative_to((root / "knowledge").resolve()):
            raise ValueError("knowledge 밖을 가리키는 링크는 색인하지 않습니다")
        content = path.read_text(encoding="utf-8")
        lines = content.splitlines()
        if not lines or lines[0] != "---" or "---" not in lines[1:]:
            raise ValueError(f"메타데이터 없음: {path.name}")
        end = lines.index("---", 1)
        meta = {}
        for line in lines[1:end]:
            key, sep, value = line.partition(":")
            if not sep or key.strip() in meta:
                raise ValueError(f"잘못된 메타데이터: {path.name}")
            meta[key.strip()] = value.strip()
        for field in ("id", "title", "domain", "updated", "source", "visibility"):
            if not meta.get(field):
                raise ValueError(f"{path.name}: {field} 누락")
        if not SAFE_ID.fullmatch(meta["id"]) or meta["id"] in seen:
            raise ValueError(f"문서 ID 오류 또는 중복: {meta['id']}")
        if meta["domain"] not in DOMAINS or meta["visibility"] != "public":
            raise ValueError(f"공개 문서만 등록할 수 있습니다: {meta['id']}")
        dt.date.fromisoformat(meta["updated"])
        # Catch common accidental credentials. Human review is still necessary.
        if re.search(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,})\b|-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----", content):
            raise ValueError(f"자격증명 의심 문자열: {meta['id']}")
        seen.add(meta["id"])
        body = "\n".join(lines[end+1:]).strip()
        paragraphs = [p for p in body.split("\n\n") if p.strip() and not p.startswith("#")]
        documents.append({**meta, "path": path.relative_to(root).as_posix(),
                          "summary": paragraphs[0][:240] if paragraphs else meta["title"],
                          "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})
    if not documents:
        raise ValueError("knowledge에 공개 문서가 없습니다")
    return {"schemaVersion": 1, "documents": documents}

def checked_index(root=ROOT):
    actual = scan(root)
    if load(root / "index.json") != actual:
        raise ValueError("색인이 원문과 다릅니다. bank.py index를 실행하세요.")
    return actual

def local_search(query, root=ROOT, domain=None, kind=None):
    words = [w for w in re.split(r"\s+", query.casefold()) if w]
    if not words:
        return []
    results = []
    documents=checked_index(root)['documents']
    if (root/'registry/catalog.json').exists():
        from corpus import inventory
        documents=inventory(root,include_runtime=True)
    for doc in documents:
        if domain and doc["domain"] != domain:
            continue
        if kind and doc.get('kind','knowledge')!=kind:continue
        body = document_path(root,doc).read_text(encoding="utf-8").casefold()
        score = sum(min(body.count(w),3) + 10 * doc["title"].casefold().count(w) for w in words)
        if score and doc.get('kind') in ('state','graph','registry'):score=max(.5,score-2)
        if score:
            results.append({**doc, "score": score})
    return sorted(results, key=lambda x: (-x["score"], x["id"]))[:20]

def validate_profile(value):
    u = urllib.parse.urlsplit(value["url"])
    if u.scheme not in ("http", "https") or not u.hostname or u.username or u.password or u.query or u.fragment or u.path not in ("", "/"):
        raise ValueError("서버 URL은 자격증명 없는 http(s) origin이어야 합니다")
    if u.scheme == "http" and u.hostname not in ("127.0.0.1", "localhost", "::1"):
        raise ValueError("원격 서버는 HTTPS를 사용하세요")
    if not re.fullmatch(r"viking://resources/[a-zA-Z0-9_/-]+", value["namespace"]) or ".." in value["namespace"]:
        raise ValueError("namespace는 viking://resources/ 아래 경로여야 합니다")
    if not re.fullmatch(r"[A-Z][A-Z0-9_]*", value["apiKeyEnv"]):
        raise ValueError("API 키 환경변수 이름 오류")
    if not value.get("account") or not value.get("user") or any("\n" in value[k] or "\r" in value[k] for k in ("account", "user")):
        raise ValueError("account와 user를 입력하세요")
    return value

def profile(name, root=ROOT):
    p = load(root / ".local/profiles.json", {"profiles": {}})["profiles"].get(name)
    if not p:
        raise ValueError(f"프로필이 없습니다: {name}. profile set으로 등록하세요.")
    return validate_profile(p)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("인증정보 보호를 위해 리다이렉트를 따르지 않습니다. 정확한 서버 URL을 설정하세요.")

def request(p, route, payload=None, *, raw=None, content_type=None, timeout=30):
    key = os.environ.get(p["apiKeyEnv"], "")
    host = urllib.parse.urlsplit(p["url"]).hostname
    if host not in LOOPBACK and not key:
        raise ValueError(f"API 키 환경변수가 필요합니다: {p['apiKeyEnv']}")
    headers = {"Accept": "application/json", "X-OpenViking-Account": p["account"], "X-OpenViking-User": p["user"]}
    if key:
        headers["X-API-Key"] = key
    data = raw
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        content_type = "application/json"
    if content_type:
        headers["Content-Type"] = content_type
    req = urllib.request.Request(p["url"].rstrip("/") + route, data=data, headers=headers)
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=timeout) as response:
            result = json.load(response)
    except urllib.error.HTTPError as exc:
        # Server responses may contain credentials; expose only the HTTP status.
        raise ValueError(f"OpenViking HTTP {exc.code}; 인증·권한·서버 버전을 확인하세요") from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise ValueError("OpenViking에 연결할 수 없습니다. URL·서버 상태를 확인하세요") from None
    if not isinstance(result, dict):
        raise ValueError("OpenViking 응답 형식이 올바르지 않습니다")
    if result.get("status") in ("error", "failed") or result.get("error"):
        raise ValueError("OpenViking이 오류를 반환했습니다. 서버 로그에서 상세를 확인하세요")
    return result

def doctor(p,timeout=30):
    result = {}
    for label, route in [("health", "/health"), ("ready", "/ready"),
                         ("access", "/api/v1/fs/ls?" + urllib.parse.urlencode({"uri": "viking://resources"}))]:
        response = request(p, route,timeout=timeout)
        if response.get("status") in ("not_ready", "unhealthy") or response.get("ready") is False:
            raise ValueError(f"OpenViking {label} 준비되지 않음")
        result[label] = "OK"
    return result

def read_resource(p, uri):
    """Read a native import root or file; native parsers may create directories."""
    def route(operation, target):
        return operation+'?'+urllib.parse.urlencode({'uri':target})
    stat=request(p,route('/api/v1/fs/stat',uri)).get('result',{})
    if not isinstance(stat,dict): raise ValueError('파일 상태 응답 형식 오류')
    if not stat.get('isDir'):
        return request(p,route('/api/v1/content/read',uri))
    pending=[uri];files=[];visited=set()
    while pending:
        target=pending.pop(0)
        if target in visited:continue
        visited.add(target)
        if len(visited)>256:raise ValueError('원문 트리가 너무 큽니다. 더 구체적인 URI를 지정하세요')
        rows=request(p,route('/api/v1/fs/ls',target)).get('result',[])
        if not isinstance(rows,list):raise ValueError('원문 목록 응답 형식 오류')
        for row in rows:
            child=row.get('uri','')
            if not child.startswith(uri.rstrip('/')+'/'):raise ValueError('원문 조회 범위 오류')
            if row.get('isDir'):pending.append(child)
            elif not child.rsplit('/',1)[-1].startswith('.'):
                result=request(p,route('/api/v1/content/read',child)).get('result')
                content=result if isinstance(result,str) else result.get('content') if isinstance(result,dict) else None
                if content is None:raise ValueError('원문 본문 응답 형식 오류')
                files.append({'uri':child,'content':content})
    if not files:raise ValueError('원문 파일이 없습니다. 처리 상태를 확인하세요')
    return {'status':'ok','result':{'root_uri':uri,'files':files}}

LOOPBACK = ("127.0.0.1", "localhost", "::1")
# What may leave this computer: public knowledge and skills only. 업무(workflow definitions and records), 직원,
# 프로젝트, requests, events, tasks, state and conversations are stored only in this computer's OpenViking.
REMOTE_KINDS = ("knowledge", "skill")

def remote_allowed(doc):
    return doc.get("visibility") == "public" and doc.get("kind", "knowledge") in REMOTE_KINDS

def sync(p, root=ROOT, dry_run=False, public_only=False, tenant_records_only=False):
    remote = urllib.parse.urlsplit(p["url"]).hostname not in LOOPBACK
    if remote and tenant_records_only:
        raise ValueError("업무·직원·프로젝트 기록은 원격 서버로 보내지 않습니다")
    docs = checked_index(root)["documents"]
    if (root/'registry/catalog.json').exists():
        from corpus import refresh, inventory
        refresh(root)
        docs = inventory(root, include_runtime=not (public_only or remote))
    if remote:
        docs = [d for d in docs if remote_allowed(d)]
    if tenant_records_only:
        docs = [d for d in docs if d["visibility"] == "private" or
                d["kind"] == "workflow" or d["id"] == "registry-workflows"]
    identity = hashlib.sha256(json.dumps(p, sort_keys=True).encode()).hexdigest()[:20]
    receipt_path = root / f".local/sync-{identity}.json"
    receipt = load(receipt_path, {"documents": {}})
    previous = receipt["documents"]
    pending = [d for d in docs if previous.get(d["id"], {}).get("sha256") != d["sha256"] or previous.get(d['id'],{}).get('formatVersion') != 2]
    stale = sorted(set(previous) - {d["id"] for d in docs})
    plan = {"pending": [d["id"] for d in pending], "unchanged": len(docs)-len(pending), "staleRemoteIds": stale,
            "namespace": p["namespace"], "dryRun": dry_run}
    if dry_run:
        return plan
    doctor(p)
    completed = []
    for doc in pending:
        path = document_path(root,doc)
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != doc["sha256"]:
            raise ValueError("동기화 중 원문이 변경되었습니다. index 후 다시 실행하세요.")
        boundary = "snc" + uuid.uuid4().hex
        extension = path.suffix or '.md'
        upload = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{doc["id"]}{extension}"\r\nContent-Type: application/octet-stream\r\n\r\n').encode() + data + f"\r\n--{boundary}--\r\n".encode()
        response = request(p, "/api/v1/resources/temp_upload", raw=upload, content_type=f"multipart/form-data; boundary={boundary}")
        temp_id = response.get("result", {}).get("temp_file_id")
        if not temp_id:
            raise ValueError("업로드 응답에 temp_file_id가 없습니다")
        uri = p["namespace"].rstrip("/") + "/" + doc["id"] + extension
        response = request(p, "/api/v1/resources", {"temp_file_id": temp_id, "to": uri, "create_parent": True, "wait": True, "processing_mode": p.get('processingMode','vectors_only'),"args":{"parse_mode":"no_split"}}, timeout=300)
        result = response.get("result", {})
        if response.get("status") != "ok" and response.get("status") != "success":
            raise ValueError("동기화 완료 응답을 확인하지 못했습니다. 원격 상태를 확인하세요")
        if result.get("status") in ("pending", "queued", "processing", "running", "failed", "error"):
            raise ValueError("원격 처리 완료 전입니다. 체크포인트를 기록하지 않았습니다")
        previous[doc["id"]] = {"sha256": doc["sha256"], "uri": uri, "taskId": result.get("task_id"), "formatVersion":2,"synced": dt.datetime.now(dt.timezone.utc).isoformat()}
        save(receipt_path, receipt)
        completed.append(doc["id"])
    return {**plan, "completed": completed}

def snapshot(root=ROOT, tenant_records_only=False):
    """Refresh the bank and list every record with its file, for the local search index (SQLite, see
    snc-skills-client/search-index.mjs). Nothing is uploaded anywhere."""
    with lock(root):
        save(root / "index.json", scan(root))
        counts = None
        docs = checked_index(root)["documents"]
        if (root/'registry/catalog.json').exists():
            from corpus import refresh, inventory
            counts = refresh(root)
            docs = inventory(root, include_runtime=True)
        if tenant_records_only:
            docs = [d for d in docs if d["visibility"] == "private" or
                    d.get("kind") == "workflow" or d["id"] == "registry-workflows"]
        return {"counts": counts, "records": [{**d, "file": str(document_path(root, d))} for d in docs]}

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("index", "check"):
        sub.add_parser(name)
    refresh = sub.add_parser('refresh'); refresh.add_argument('--skills-root')
    inv = sub.add_parser('inventory'); inv.add_argument('--public', action='store_true')
    sub.add_parser('graph')
    snap = sub.add_parser('snapshot'); snap.add_argument('--root'); snap.add_argument('--tenant-records', action='store_true')
    search = sub.add_parser("search"); search.add_argument("query"); search.add_argument("--domain", choices=sorted(DOMAINS));search.add_argument('--kind',choices=['knowledge','skill','workflow','task','event','graph','registry','state','employee','project','command','organization-event'])
    read = sub.add_parser("read"); read.add_argument("id")
    pro = sub.add_parser("profile").add_subparsers(dest="action", required=True)
    pro.add_parser("list")
    setting = pro.add_parser("set"); setting.add_argument("name"); setting.add_argument("--url", required=True)
    setting.add_argument("--account", default="default"); setting.add_argument("--user", required=True)
    setting.add_argument("--namespace"); setting.add_argument("--api-key-env")
    for name in ("doctor", "sync", "remote-search", "remote-read"):
        p = sub.add_parser(name); p.add_argument("--profile", required=True)
        if name == "sync":
            p.add_argument("--dry-run", action="store_true")
            p.add_argument('--public', action='store_true')
        if name == "remote-search": p.add_argument("query")
        if name == "remote-read": p.add_argument("uri")
    args = ap.parse_args(argv)
    if args.cmd == "index":
        index = scan(); save(ROOT / "index.json", index); emit({"indexed": len(index["documents"])})
    elif args.cmd == 'refresh':
        from corpus import refresh
        with lock(ROOT):
            save(ROOT/'index.json',scan())
            emit(refresh(ROOT,args.skills_root))
    elif args.cmd == 'inventory':
        from corpus import inventory
        emit({'records':inventory(ROOT,include_runtime=not args.public)})
    elif args.cmd == 'snapshot':
        print(json.dumps(snapshot(Path(args.root).resolve() if args.root else ROOT, args.tenant_records), ensure_ascii=False))
    elif args.cmd == 'graph':
        from corpus import build_graph
        emit(build_graph(ROOT))
    elif args.cmd == "check":
        result={"status": "OK", "documents": len(checked_index()["documents"])}
        if (ROOT/'registry/catalog.json').exists():
            from corpus import inventory,build_graph
            records=inventory(ROOT,include_runtime=False)
            if len({r['id'] for r in records})!=len(records):raise ValueError('통합 자료 ID 중복')
            if load(ROOT/'graph/graph.json')!=build_graph(ROOT,False):raise ValueError('공개 그래프가 원문과 다릅니다. refresh를 실행하세요.')
            if load(ROOT/'inventory.json',{}).get('records')!=records:raise ValueError('공개 inventory가 원문과 다릅니다. refresh를 실행하세요.')
            result['publicRecords']=len(records)
        emit(result)
    elif args.cmd == "search":
        emit({"mode": "local-keyword", "results": local_search(args.query, domain=args.domain,kind=args.kind)})
    elif args.cmd == "read":
        documents=checked_index()['documents']
        if (ROOT/'registry/catalog.json').exists():
            from corpus import inventory
            documents=inventory(ROOT,include_runtime=True)
        doc = next((d for d in documents if d["id"] == args.id), None)
        if not doc: raise ValueError("문서 ID를 찾을 수 없습니다")
        print(document_path(ROOT,doc).read_text(encoding="utf-8"))
    elif args.cmd == "profile":
        path = ROOT / ".local/profiles.json"
        if args.action == "list": emit(load(path, {"schemaVersion": 1, "profiles": {}}))
        else:
            if not SAFE_ID.fullmatch(args.name): raise ValueError("프로필 이름은 소문자·숫자·하이픈을 사용하세요")
            value = validate_profile({"url": args.url.rstrip("/"), "account": args.account, "user": args.user,
                         "namespace": args.namespace or f"viking://resources/snc/{args.name}",
                         "apiKeyEnv": args.api_key_env or f"SNC_OV_{args.name.upper().replace('-', '_')}_API_KEY"})
            with lock(ROOT,'profiles'):
                profiles = load(path, {"schemaVersion": 1, "profiles": {}})
                profiles["profiles"][args.name] = value; save(path, profiles)
            emit({"saved": args.name, "apiKeyEnv": value["apiKeyEnv"]})
    else:
        p = profile(args.profile)
        if args.cmd == "doctor": emit(doctor(p))
        elif args.cmd == "sync":
            with lock(ROOT): emit(sync(p, dry_run=args.dry_run, public_only=args.public))
        elif args.cmd == "remote-search": emit(request(p, "/api/v1/search/find", {"query": args.query, "target_uri": p["namespace"], "limit": 10}))
        elif args.cmd == "remote-read":
            if not args.uri.startswith(p["namespace"].rstrip("/") + "/"): raise ValueError("프로필 namespace 아래 URI를 지정하세요")
            emit(read_resource(p,args.uri))

if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    try:
        main()
    except (ValueError, OSError, KeyError) as exc:
        emit({"status": "ERROR", "message": str(exc)})
        sys.exit(1)
