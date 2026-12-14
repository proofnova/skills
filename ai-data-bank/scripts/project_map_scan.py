"""Read-only extraction shared by the private operator and local project maps.

The scanner never executes project code. It walks the folder (honouring .gitignore,
skipping secrets, generated folders and git worktree copies), picks the most useful
files first when the file limit is reached, and extracts declarations, routes,
imports and resource names with the Python standard library (ast + regex).
Only names are copied for environment variables, configuration keys and secrets;
values are never stored. Every limit that drops content is reported in the summary.
"""

import argparse
import ast
import bisect
from collections import Counter, defaultdict
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import time

try:
    import tomllib
except ImportError:  # Python 3.10
    tomllib = None

EXCLUDE = {'.git', '.local', '.ssh', '.aws', '.gnupg', 'ai-data-bank', '.venv', 'venv', 'node_modules', '__pycache__',
           'runtime', 'artifacts', '.codex-attachments', '.agents', '.pytest_cache', 'dist', 'build', 'snc-license-keys',
           # generated, cached or vendored trees that only duplicate real sources
           '.gradle', '.idea', '.vscode', '.mypy_cache', '.ruff_cache', '.tox', '.nox', '.cache', '.parcel-cache',
           '.next', '.nuxt', '.svelte-kit', '.turbo', '.angular', '.expo', '.dart_tool', '.terraform', '.serverless',
           'cdk.out', '.cdk.staging', 'coverage', '.nyc_output', 'htmlcov', 'bower_components', 'jspm_packages',
           'test-results', 'playwright-report', 'site-packages', '.eggs', '.hg', '.svn', 'env.d'}
SECRET_SUFFIXES = {'.snc-license', '.pem', '.key', '.sqlite', '.sqlite3', '.db', '.p12', '.pfx', '.jks', '.keystore',
                   '.kdbx', '.ppk', '.der', '.crt', '.cer', '.asc', '.gpg', '.tfstate', '.tfvars'}
SECRET_NAMES = {'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', '.npmrc', '.pypirc', '.netrc', '.htpasswd', '.pgpass',
                '.git-credentials', '.dockercfg', 'kubeconfig'}
SECRET_DIRS = {'secrets', 'secret', '.secrets', 'credentials', '.credentials', 'private-keys', 'private_keys', 'certs', '.certs', '.docker', '.kube'}
SECRET_PATTERN = re.compile(r'(credentials|secrets?(?:[._-]|$)|private[-_]key|service[-_]account.*\.json$)', re.I)
SECRET_KEY = re.compile(r'(password|passwd|secret|token|credential|api.?key|private.?key|access.?key)', re.I)
CODE = {'.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx'}  # kept for older callers
ASSETS = {'.png', '.jpg', '.jpeg', '.webp', '.svg', '.woff', '.woff2', '.ttf', '.css', '.mp3', '.mp4', '.gif', '.ico',
          '.otf', '.eot', '.webm', '.wav', '.ogg', '.avif', '.bmp'}
BINARY = ASSETS - {'.css', '.svg'} | {'.zip', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar', '.jar', '.war', '.class', '.exe',
                                      '.dll', '.so', '.dylib', '.o', '.a', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt',
                                      '.pptx', '.hwp', '.psd', '.ai', '.sketch', '.fig', '.bin', '.dat', '.pyc', '.wasm',
                                      '.onnx', '.pt', '.pth', '.npy', '.npz', '.parquet', '.avro', '.deb', '.rpm', '.msi',
                                      '.dmg', '.iso', '.tiff', '.tif', '.heic', '.mov', '.avi', '.mkv', '.flac', '.m4a'}
MAX_FILES = 2000
MAX_BYTES = 1024 * 1024
MAX_TOTAL_BYTES = 64 * 1024 * 1024
MAX_WALK = 200000
MAX_NODES = 5000
MAX_EDGES = 15000
MAX_RESOURCES = 5000
MAX_SYMBOLS_PER_FILE = 300
MAX_SKIPPED_LIST = 400

LANGUAGE = {
    '.py': 'python', '.pyi': 'python', '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
    '.jsx': 'javascript', '.ts': 'typescript', '.tsx': 'typescript', '.mts': 'typescript', '.cts': 'typescript',
    '.vue': 'vue', '.svelte': 'svelte', '.java': 'java', '.kt': 'kotlin', '.kts': 'kotlin', '.go': 'go',
    '.cs': 'csharp', '.php': 'php', '.rb': 'ruby', '.rs': 'rust', '.sql': 'sql', '.sh': 'shell', '.bash': 'shell',
    '.zsh': 'shell', '.ps1': 'powershell', '.psm1': 'powershell', '.cmd': 'batch', '.bat': 'batch',
    '.html': 'html', '.htm': 'html', '.md': 'markdown', '.mdx': 'markdown', '.rst': 'text', '.txt': 'text',
    '.yml': 'yaml', '.yaml': 'yaml', '.json': 'json', '.jsonc': 'json', '.toml': 'toml', '.properties': 'properties',
    '.ini': 'ini', '.cfg': 'ini', '.conf': 'ini', '.xml': 'xml', '.gradle': 'gradle', '.tf': 'terraform',
    '.prisma': 'prisma', '.css': 'css', '.scss': 'css', '.sass': 'css', '.less': 'css', '.graphql': 'graphql',
    '.gql': 'graphql', '.proto': 'proto', '.csproj': 'xml', '.jsonl': 'data', '.csv': 'data', '.tsv': 'data',
    '.lock': 'lock', '.svg': 'svg',
}
NAMED_LANGUAGE = {'dockerfile': 'dockerfile', 'containerfile': 'dockerfile', 'makefile': 'makefile', 'gnumakefile': 'makefile',
                  'jenkinsfile': 'groovy', 'gemfile': 'ruby', 'rakefile': 'ruby', 'procfile': 'procfile',
                  'go.mod': 'gomod', 'go.sum': 'lock', 'justfile': 'makefile'}
LOCK_FILES = {'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'poetry.lock', 'pipfile.lock', 'cargo.lock', 'go.sum',
              'composer.lock', 'gemfile.lock', 'bun.lockb', 'uv.lock', 'gradle.lockfile', 'packages.lock.json'}
C_LIKE = {'javascript', 'typescript', 'vue', 'svelte', 'java', 'kotlin', 'go', 'csharp', 'php', 'rust', 'gradle', 'groovy'}
SOURCE = C_LIKE | {'python', 'ruby', 'sql', 'shell', 'powershell', 'terraform', 'prisma'}
JS_FAMILY = {'javascript', 'typescript', 'vue', 'svelte'}
TEST_PATH = re.compile(r'(^|/)(tests?|__tests__|specs?|e2e|src/test|testing)(/|$)|[._-](test|spec|e2e)\.[^/]+$|(^|/)test_[^/]+\.py$|'
                       r'[^/]+(Tests?|IT|Spec)\.(java|kt|cs|php|scala|groovy)$|_test\.(go|py|rb|exs?)$|_spec\.rb$|(^|/)conftest\.py$')
MIGRATION_PATH = re.compile(r'(^|/)(migrations?|db/migrate|alembic/versions|flyway|liquibase|changelog)(/|$)|(^|/)V\d+(?:[._]\d+)*__[^/]+\.sql$|'
                            r'(^|/)\d{8,}[_-][^/]+\.(sql|py|rb|js|ts)$', re.I)
CI_PATH = re.compile(r'(^|/)\.github/workflows/[^/]+\.ya?ml$|(^|/)\.gitlab-ci\.ya?ml$|(^|/)jenkinsfile$|(^|/)azure-pipelines\.ya?ml$|'
                     r'(^|/)bitbucket-pipelines\.ya?ml$|(^|/)\.circleci/config\.ya?ml$|(^|/)\.drone\.ya?ml$|(^|/)cloudbuild\.ya?ml$', re.I)
COMPOSE_NAME = re.compile(r'^(docker-)?compose(\.[\w.-]+)?\.ya?ml$', re.I)
MANIFEST_NAMES = {'package.json', 'pyproject.toml', 'requirements.txt', 'setup.py', 'setup.cfg', 'pipfile', 'go.mod', 'cargo.toml',
                  'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'composer.json',
                  'gemfile', 'libs.versions.toml', 'deno.json', 'environment.yml', 'tsconfig.json', 'jsconfig.json'}
CONFIG_NAME = re.compile(r'(^|[./_-])(config|conf|settings|application|appsettings|bootstrap|values|env|options|defaults|properties)'
                         r'([./_-]|$)', re.I)
CONFIG_DIR = re.compile(r'(^|/)(config|configs|conf|settings|environments|helm|charts?|k8s|kubernetes|deploy|deployment|infra)(/|$)', re.I)
DOC_LANGS = {'markdown', 'text'}
ROUTE_VERBS = ('get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all')
GROUPS = {
    'api': 'API 엔드포인트', 'api-call': 'API 호출(클라이언트)', 'page': 'UI 페이지', 'entrypoint': '진입점',
    'dependency': '패키지 의존성', 'environment': '환경변수(이름만)', 'secret-ref': '시크릿 참조(이름만)',
    'configuration': '설정 키(이름만)', 'config-ref': '설정 참조', 'database-table': 'DB 테이블', 'database-view': 'DB 뷰',
    'migration': 'DB 마이그레이션', 'datastore': '데이터 저장소 연결', 'external-service': '외부 서비스·URL',
    'container-image': '컨테이너 이미지', 'container-service': '컨테이너 서비스', 'port': '포트', 'k8s': '쿠버네티스 리소스',
    'cloud-resource': '클라우드·IaC 리소스', 'ci-workflow': 'CI 워크플로', 'ci-job': 'CI 작업', 'ci-action': 'CI 액션',
    'task': '실행 스크립트·태스크', 'test-suite': '테스트', 'asset': '자산',
}
RESOURCE_PRIORITY = ['api', 'entrypoint', 'database-table', 'database-view', 'container-service', 'external-service', 'datastore',
                     'environment', 'secret-ref', 'dependency', 'page', 'api-call', 'migration', 'cloud-resource', 'k8s',
                     'container-image', 'port', 'ci-workflow', 'ci-job', 'ci-action', 'task', 'test-suite', 'config-ref',
                     'configuration', 'asset']
NODE_BUILTINS = {'assert', 'buffer', 'child_process', 'cluster', 'console', 'crypto', 'dgram', 'dns', 'events', 'fs', 'http',
                 'http2', 'https', 'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'querystring', 'readline', 'stream',
                 'string_decoder', 'timers', 'tls', 'tty', 'url', 'util', 'v8', 'vm', 'worker_threads', 'zlib', 'test',
                 'fs/promises', 'stream/promises', 'timers/promises', 'util/types', 'inspector', 'async_hooks', 'diagnostics_channel'}
PY_STDLIB = set(getattr(sys, 'stdlib_module_names', ())) | {'__future__'}
IGNORED_HOSTS = re.compile(r'(^|\.)(w3\.org|example\.(com|org|net)|schemas\.\w+|xmlns\.com|json-schema\.org|purl\.org|'
                           r'schemas\.microsoft\.com|schemas\.android\.com|ns\.adobe\.com|localhost\.localdomain|apache\.org|opensource\.org|gnu\.org|'
                           r'creativecommons\.org|mozilla\.org|spdx\.org|semver\.org|keepachangelog\.com|thymeleaf\.org|springframework\.org|'
                           r'ultraq\.net\.nz|sun\.com|jcp\.org|oracle\.com/xml)$', re.I)


class LineIndex:
    def __init__(self, text):
        self.offsets = [m.start() for m in re.finditer('\n', text)]

    def __call__(self, position):
        return bisect.bisect_left(self.offsets, position) + 1


def clip(value, size=200):
    value = re.sub(r'\s+', ' ', str(value)).strip()
    return value if len(value) <= size else value[:size - 1] + '…'


def safe_command(command, size=140):
    """Keep the shape of a command but drop anything that could carry a secret value."""
    kept = []
    for token in str(command).split():
        if '=' in token or SECRET_KEY.search(token) or re.fullmatch(r'[A-Za-z0-9+/_\-]{32,}={0,2}', token) or '@' in token:
            kept.append('…')
        else:
            kept.append(token)
    return clip(' '.join(kept), size)


# ----------------------------------------------------------------------------------------------------------------- gitignore

class GitIgnore:
    def __init__(self):
        self.rules = {}

    def load(self, directory, relative):
        file = directory / '.gitignore'
        try:
            if file.is_symlink() or not file.is_file() or file.stat().st_size > 256 * 1024:
                return
            lines = file.read_text('utf-8', errors='replace').splitlines()
        except OSError:
            return
        rules = []
        for line in lines:
            line = line.rstrip()
            if not line or line.startswith('#'):
                continue
            negate = line.startswith('!')
            if negate:
                line = line[1:]
            line = line.replace('\\ ', ' ')
            dir_only = line.endswith('/')
            line = line.strip('/') if dir_only else line
            anchored = '/' in line.rstrip('/')
            line = line.lstrip('/')
            if not line:
                continue
            rules.append((self.compile(line, anchored), negate, dir_only))
        if rules:
            self.rules[relative] = rules

    @staticmethod
    def compile(pattern, anchored):
        out, i = [], 0
        while i < len(pattern):
            if pattern.startswith('**/', i):
                out.append('(?:.*/)?'); i += 3
            elif pattern.startswith('/**', i) and i + 3 == len(pattern):
                out.append('/.*'); i += 3
            elif pattern.startswith('**', i):
                out.append('.*'); i += 2
            elif pattern[i] == '*':
                out.append('[^/]*'); i += 1
            elif pattern[i] == '?':
                out.append('[^/]'); i += 1
            elif pattern[i] == '[':
                end = pattern.find(']', i + 1)
                if end < 0:
                    out.append(re.escape('[')); i += 1
                else:
                    body = pattern[i + 1:end].replace('\\', '\\\\')
                    out.append('[' + ('^' + body[1:] if body.startswith('!') else body) + ']'); i = end + 1
            else:
                out.append(re.escape(pattern[i])); i += 1
        return re.compile(('' if anchored else '(?:.*/)?') + ''.join(out) + '$')

    def ignored(self, relative, is_dir):
        if not self.rules:
            return False
        parts = relative.split('/')
        result = False
        for depth in range(len(parts)):
            base = '/'.join(parts[:depth])
            rules = self.rules.get(base)
            if not rules:
                continue
            local = '/'.join(parts[depth:])
            for regex, negate, dir_only in rules:
                if dir_only and not is_dir:
                    continue
                if regex.match(local):
                    result = not negate
        return result


# ---------------------------------------------------------------------------------------------------------------- language

def language_of(relative, head=b''):
    name = relative.rsplit('/', 1)[-1]
    lower = name.casefold()
    if lower in NAMED_LANGUAGE:
        return NAMED_LANGUAGE[lower]
    if lower.startswith(('dockerfile.', 'containerfile.')) or lower.endswith('.dockerfile'):
        return 'dockerfile'
    if lower in LOCK_FILES:
        return 'lock'
    if lower.endswith(('.min.js', '.min.css', '.bundle.js', '.map')):
        return 'generated'
    if re.search(r'\.(zip|gz|tgz|xz|7z|rar|tar|bz2)\.\d{1,3}$', lower):
        return 'binary'
    suffix = ('.' + lower.rsplit('.', 1)[-1]) if '.' in lower.lstrip('.') else ''
    if suffix in LANGUAGE:
        return LANGUAGE[suffix]
    if suffix in BINARY:
        return 'binary'
    if head.startswith(b'#!'):
        first = head.split(b'\n', 1)[0]
        if b'python' in first:
            return 'python'
        if b'node' in first or b'deno' in first or b'bun' in first:
            return 'javascript'
        if re.search(rb'\b(ba|z|da|k)?sh\b', first):
            return 'shell'
    return 'other'


def role_of(relative, language):
    lower = relative.casefold()
    name = lower.rsplit('/', 1)[-1]
    if language == 'binary' or lower.rsplit('.', 1)[-1] in {s[1:] for s in ASSETS}:
        return 'asset'
    if CI_PATH.search(lower):
        return 'ci'
    if name in MANIFEST_NAMES or (name.startswith('requirements') and name.endswith('.txt')) or name.endswith('.csproj'):
        return 'manifest'
    if language == 'dockerfile' or COMPOSE_NAME.match(name) or language == 'terraform' or re.search(r'(^|/)(k8s|kubernetes|helm|charts)/', lower):
        return 'infra'
    if language in ('lock', 'generated'):
        return 'generated'
    if TEST_PATH.search(relative) and language in SOURCE | {'html'}:
        return 'test'
    if MIGRATION_PATH.search(relative) and language in SOURCE | {'xml', 'yaml'}:
        return 'migration'
    if language in ('shell', 'powershell', 'batch', 'makefile'):
        return 'script'
    if language in SOURCE | {'html', 'css'}:
        return 'source'
    if language in ('yaml', 'json', 'toml', 'properties', 'ini', 'xml', 'gradle'):
        return 'config'
    if language in DOC_LANGS:
        return 'docs'
    if language == 'data':
        return 'data'
    return 'other'


def priority_of(relative, role, language):
    depth = relative.count('/')
    base = {'manifest': 0, 'ci': 0, 'infra': 0, 'source': 1, 'migration': 1, 'script': 2, 'config': 2, 'test': 3,
            'docs': 4, 'data': 6, 'other': 5, 'generated': 7, 'asset': 8}.get(role, 5)
    if role == 'docs' and depth == 0:
        base = 0  # README and other root documents describe the project
    return (base, depth > 6, relative)


# ------------------------------------------------------------------------------------------------------------------ helpers

TOKEN_STRING_SQ = r"'(?:\\.|[^'\\\n])*'"
TOKEN_CHAR_SQ = r"'(?:\\.|[^'\\\n]){1,8}'"
C_TOKENS = {}


JS_REGEX_LITERAL = r'(?:(?<=[(,=:\[!&|?{};])|(?<=[(,=:\[!&|?{};] )|(?<=\breturn ))/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n\[])+/[dgimsuy]*'


def c_tokens(char_quotes, verbatim, js=False):
    key = (char_quotes, verbatim, js)
    if key not in C_TOKENS:
        parts = [r'"""[\s\S]*?"""'] + ([r'@"(?:[^"]|"")*"'] if verbatim else []) + [
            r'//[^\n]*', r'/\*[\s\S]*?\*/', r'"(?:\\.|[^"\\\n])*"', TOKEN_CHAR_SQ if char_quotes else TOKEN_STRING_SQ,
            r'`(?:\\.|[^`\\])*`'] + ([JS_REGEX_LITERAL] if js else []) + [r'[{}\n]']
        C_TOKENS[key] = re.compile('|'.join(parts))
    return C_TOKENS[key]


def scan_c_like(text, language):
    """Return (text without comments, brace depth at the start of every line)."""
    pattern = c_tokens(language in ('java', 'kotlin', 'csharp', 'go', 'rust', 'groovy', 'gradle'), language == 'csharp', language in JS_FAMILY)
    pieces, depths, depth, last = [], [0, 0], 0, 0
    for match in pattern.finditer(text):
        token = match.group()
        if token == '{':
            depth += 1
        elif token == '}':
            depth = max(0, depth - 1)
        elif token == '\n':
            depths.append(depth)
        elif token.startswith(('//', '/*')):
            pieces.append(text[last:match.start()])
            pieces.append(re.sub(r'[^\n]', ' ', token))
            last = match.end()
            depths.extend([depth] * token.count('\n'))
        else:
            depths.extend([depth] * token.count('\n'))
    pieces.append(text[last:])
    depths.append(depth)
    return ''.join(pieces), depths


def block_end(depths, line, depth):
    """Last line of the block opened at or right after `line` whose outer depth is `depth`."""
    seen = False
    for index in range(line + 1, len(depths)):
        if depths[index] > depth:
            seen = True
        elif seen or index > line + 3:
            return index - 1
    return len(depths) - 1


def leading_comment(lines, index):
    """Doc comment directly above line number `index` (1-based)."""
    collected, i = [], index - 2
    while i >= 0 and len(collected) < 30:
        line = lines[i].strip()
        if line.startswith(('@', '[')) and not line.startswith('[]'):
            i -= 1
            continue
        if line.startswith(('//', '*', '/*', '#', '--', '///', '"""', "'''")) or line.endswith('*/'):
            collected.append(line)
            i -= 1
            continue
        break
    for line in reversed(collected):
        text = re.sub(r'^(/\*\*?|\*/|\*|///?|#+|--|"""|\'\'\')\s*', '', line).rstrip('*/ ').strip()
        if text and not text.startswith(('@', '-*-', '!', 'eslint', 'prettier', 'noinspection', 'region', 'endregion', 'Copyright',
                                         'SPDX', 'type:', 'pylint', 'noqa', '<reference')):
            return clip(text, 160)
    return ''


def file_description(text, language, lines):
    head = lines[:40]
    if language == 'markdown':
        title = next((re.sub(r'^#+\s*', '', l).strip() for l in head if l.startswith('#')), '')
        body = next((l.strip() for l in head if l.strip() and not l.startswith(('#', '<', '!', '[', '|', '-', '```', '>'))), '')
        return clip(' — '.join(v for v in (title, body) if v), 220)
    if language == 'html':
        match = re.search(r'<title[^>]*>([^<]{1,200})</title>', text, re.I)
        return clip(match[1], 160) if match else ''
    collected = []
    for line in head:
        stripped = line.strip()
        if not stripped or stripped.startswith(('#!', "'use strict'", '"use strict"', 'package ', '<?php', '# -*-', '@echo')):
            if collected:
                break
            continue
        if stripped.startswith(('//', '/*', '*', '#', '--', 'REM ', '::', '<#', '"""', "'''")):
            body = re.sub(r'^(/\*\*?|\*/|\*|//+|#+|--|REM|::|<#|#>|"""|\'\'\')\s*', '', stripped).rstrip('*/ ').strip()
            if body and not re.match(r'(eslint|prettier|@ts-|noqa|pylint|type:|Copyright|SPDX|license|@flow|jshint)', body, re.I):
                collected.append(body)
            if len(collected) >= 2:
                break
            continue
        break
    return clip(' '.join(collected), 220)


# --------------------------------------------------------------------------------------------------------------- the facts

class Facts:
    def __init__(self):
        self.symbols = []      # dict(name, kind, symbolKind, line, signature, doc, parent, exported, annotations, bases)
        self.imports = []      # (kind, spec, line, names)
        self.resources = []    # (type, key, label, line, relation, summary, extra)
        self.calls = []        # (caller symbol index, callee name, line)
        self.description = ''
        self.outline = []
        self.entry = False
        self.tests = 0
        self.package = ''
        self.partial = False

    def symbol(self, name, kind, symbol_kind, line, signature='', doc='', parent=None, exported=None, annotations=(), bases=()):
        if len(self.symbols) >= MAX_SYMBOLS_PER_FILE:
            self.partial = True
            return None
        self.symbols.append({'name': name, 'kind': kind, 'symbolKind': symbol_kind, 'line': line,
                             'signature': clip(signature, 220) if signature else '', 'doc': doc, 'parent': parent,
                             'exported': exported, 'annotations': list(annotations)[:8], 'bases': [b for b in bases if b][:8]})
        return len(self.symbols) - 1

    def resource(self, rtype, key, label, line, relation='uses', summary='', **extra):
        self.resources.append((rtype, key, clip(label, 300), line, relation, summary, extra))


def route_path(raw):
    raw = re.sub(r'\$\{[^}]*\}', ':param', raw.strip())
    raw = raw.split('?', 1)[0].split('#', 1)[0]
    if not raw.startswith('/'):
        raw = '/' + raw
    raw = re.sub(r'/{2,}', '/', raw)
    return raw if len(raw) <= 300 else ''


def join_route(prefix, path):
    prefix = (prefix or '').strip()
    path = (path or '').strip()
    if not prefix:
        return route_path(path or '/')
    if not path:
        return route_path(prefix)
    return route_path(prefix.rstrip('/') + '/' + path.lstrip('/'))


def add_route(facts, method, path, line, framework, handler=''):
    path = route_path(path) if path is not None else ''
    if not path or path.startswith('//') or ' ' in path:
        return
    method = method.upper()
    facts.resource('api', method + ':' + path, method + ' ' + path, line, 'exposes',
                   framework + ' 라우트' + (' · ' + handler if handler else ''), method=method, route=path)


def add_api_call(facts, method, path, line, via):
    path = route_path(path)
    if not path or path.startswith('//'):
        return
    method = (method or 'GET').upper()
    facts.resource('api-call', method + ':' + path, method + ' ' + path, line, 'calls', via + ' 호출', method=method, route=path)


def add_env(facts, name, line, via=''):
    if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]{1,80}', name or ''):
        return
    facts.resource('environment', name, name, line, 'uses', '환경변수 이름만 저장 · 값은 읽지 않음' + (' · ' + via if via else ''))


# --------------------------------------------------------------------------------------------------------- shared scanning

URL_PATTERN = re.compile(r'''(?i)\b(?:https?|wss?)://(?:[^\s/@'"`<>]*@)?([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+|localhost|\[[0-9a-f:]+\])(:\d{1,5})?''')
DATASTORE_PATTERN = re.compile(r'''(?i)\b(?:jdbc:)?(postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|kafka|sqlserver|clickhouse|cassandra|nats)'''
                               r'''://(?:[^\s/@'"`<>]*@)?([A-Za-z0-9.-]+|\$\{[^}]+\})?(:\d{1,5})?(?:/([A-Za-z0-9_-]+))?''')
ENV_PATTERNS = {
    'js': [r'''\bprocess\.env\.([A-Za-z_]\w*)''', r'''\bprocess\.env\[\s*['"`]([A-Za-z_]\w*)['"`]\s*\]''',
           r'''\bimport\.meta\.env\.([A-Za-z_]\w*)''', r'''\bDeno\.env\.get\(\s*['"]([A-Za-z_]\w*)['"]''',
           r'''\bBun\.env\.([A-Za-z_]\w*)'''],
    'py': [r'''\b(?:os\.)?(?:getenv|environ\.get|environ\.setdefault)\(\s*['"]([A-Za-z_]\w*)['"]''', r'''\b(?:os\.)?environ\[\s*['"]([A-Za-z_]\w*)['"]\s*\]''',
           r'''\benv(?:\.(?:str|int|bool|list|float|url|db))?\(\s*['"]([A-Z_][A-Z0-9_]+)['"]'''],
    'java': [r'''\bSystem\.getenv\(\s*"([A-Za-z_]\w*)"''', r'''\bSystem\.getProperty\(\s*"([A-Z_][A-Z0-9_]+)"'''],
    'go': [r'''\bos\.(?:Getenv|LookupEnv)\(\s*"([A-Za-z_]\w*)"''', r'''\bviper\.\w+\(\s*"([A-Z_][A-Z0-9_]+)"'''],
    'cs': [r'''\bEnvironment\.GetEnvironmentVariable\(\s*"([A-Za-z_]\w*)"'''],
    'php': [r'''\bgetenv\(\s*['"]([A-Za-z_]\w*)['"]''', r'''\$_(?:ENV|SERVER)\[\s*['"]([A-Z_][A-Z0-9_]+)['"]''', r'''\benv\(\s*['"]([A-Z_][A-Z0-9_]+)['"]'''],
    'rb': [r'''\bENV(?:\.fetch\(|\[)\s*['"]([A-Za-z_]\w*)['"]'''],
    'rs': [r'''\benv::var(?:_os)?\(\s*"([A-Za-z_]\w*)"''', r'''\benv!\(\s*"([A-Za-z_]\w*)"'''],
    'sh': [r'''\$\{([A-Z_][A-Z0-9_]{2,})(?::?[-=?+][^}]*)?\}''', r'''\$([A-Z_][A-Z0-9_]{2,})\b'''],
    'ps': [r'''\$env:([A-Za-z_]\w*)''', r'''\[Environment\]::GetEnvironmentVariable\(\s*['"]([A-Za-z_]\w*)['"]'''],
    'bat': [r'''%([A-Z_][A-Z0-9_]{2,})%'''],
    'placeholder': [r'''\$\{([A-Z_][A-Z0-9_]{2,})(?::?[-?][^}]*)?\}'''],
}
ENV_PATTERNS = {key: [re.compile(p) for p in value] for key, value in ENV_PATTERNS.items()}
ENV_FAMILY = {'javascript': 'js', 'typescript': 'js', 'vue': 'js', 'svelte': 'js', 'html': 'js', 'python': 'py', 'java': 'java',
              'kotlin': 'java', 'groovy': 'java', 'gradle': 'java', 'go': 'go', 'csharp': 'cs', 'php': 'php', 'ruby': 'rb',
              'rust': 'rs', 'shell': 'sh', 'makefile': 'sh', 'powershell': 'ps', 'batch': 'bat', 'yaml': 'placeholder',
              'properties': 'placeholder', 'toml': 'placeholder', 'xml': 'placeholder', 'ini': 'placeholder',
              'json': 'placeholder', 'terraform': 'placeholder'}
CLOUD_CONSTRUCT = re.compile(r'''\bnew\s+([a-zA-Z_]\w*)\.([A-Z]\w*)\(\s*(?:this|scope|self|stack|app)\s*,\s*['"`]([^'"`]{1,80})['"`]''')
PY_CLOUD_CONSTRUCT = re.compile(r'''\b([a-z_]\w*)\.([A-Z]\w*)\(\s*(?:self|scope|stack|app)\s*,\s*['"]([^'"]{1,80})['"]''')


def scan_common(text, language, facts, li, relative=''):
    family = ENV_FAMILY.get(language)
    if family:
        assigned = set(re.findall(r'(?m)^\s*(?:export\s+|local\s+|readonly\s+|declare\s+(?:-\w+\s+)?)?([A-Z_][A-Z0-9_]*)=', text)) if family == 'sh' else set()
        assigned |= set(re.findall(r'(?im)^\s*set\s+"?([A-Z_][A-Z0-9_]*)=', text)) if family == 'bat' else set()
        for pattern in ENV_PATTERNS[family]:
            for match in pattern.finditer(text):
                name = match[1]
                if name in assigned or name in {'PATH', 'HOME', 'PWD', 'USER', 'SHELL', 'IFS', 'RANDOM', 'LINENO', 'OLDPWD', 'TMPDIR', 'TEMP'}:
                    continue
                add_env(facts, name, li(match.start()), '설정 자리표시자' if family == 'placeholder' else '')
    if language in DOC_LANGS or language in ('svg', 'data', 'lock', 'generated') or re.search(r'(^|/)docs?/', relative):
        return
    seen_hosts = set()
    for match in DATASTORE_PATTERN.finditer(text):
        kind = match[1].lower()
        kind = 'postgresql' if kind.startswith('postgres') else 'redis' if kind.startswith('redis') else kind
        host = match[2] or ''
        if host.startswith('${') or not host:
            host = '(설정값)'
        label = kind + ' ' + host + (match[3] or '') + ('/' + match[4] if match[4] and not match[4].startswith('$') else '')
        facts.resource('datastore', label.lower(), label, li(match.start()), 'connects', '연결 문자열에서 종류·호스트만 저장 · 계정·비밀번호는 저장하지 않음')
        seen_hosts.add(match.start())
    for match in URL_PATTERN.finditer(text):
        host = match[1].lower()
        if IGNORED_HOSTS.search(host) or re.search(r'\.(invalid|test|example|localhost|local)$', host) or len(host) > 120 or re.fullmatch(r'[\d.]+', host) and host.count('.') != 3:
            continue
        label = host + (match[2] or '')
        facts.resource('external-service', label, label, li(match.start()), 'calls', 'URL에서 호스트만 저장 · 경로·자격 증명은 저장하지 않음')
    if language in JS_FAMILY:
        for match in CLOUD_CONSTRUCT.finditer(text):
            label = match[1] + '.' + match[2] + ' ' + match[3]
            facts.resource('cloud-resource', label, label, li(match.start()), 'declares', 'IaC 코드의 리소스 선언(CDK 등)')
    elif language == 'python':
        for match in PY_CLOUD_CONSTRUCT.finditer(text):
            if match[1] in {'self', 'os', 'logging', 're', 'json'}:
                continue
            label = match[1] + '.' + match[2] + ' ' + match[3]
            facts.resource('cloud-resource', label, label, li(match.start()), 'declares', 'IaC 코드의 리소스 선언(CDK 등)')


def count_tests(text, language):
    patterns = {
        'js': r'''(?m)^\s*(?:it|test|specify)(?:\.(?:only|skip|todo|concurrent|each\s*\([^)]*\)))?\s*\(\s*['"`]''',
        'java': r'@(?:Test|ParameterizedTest|RepeatedTest|TestFactory)\b', 'go': r'(?m)^func\s+(?:Test|Benchmark|Fuzz)\w*\(',
        'cs': r'\[(?:Fact|Theory|Test|TestMethod|TestCase)\b', 'php': r'(?m)function\s+test\w*\s*\(|@test\b',
        'rb': r'''(?m)^\s*(?:it|test|scenario|specify)\s+['"]''', 'rs': r'#\[(?:tokio::)?test\]',
        'py': r'(?m)^\s*(?:async\s+)?def\s+test\w*\s*\(',
    }
    family = {'javascript': 'js', 'typescript': 'js', 'vue': 'js', 'svelte': 'js', 'html': 'js', 'java': 'java', 'kotlin': 'java',
              'go': 'go', 'csharp': 'cs', 'php': 'php', 'ruby': 'rb', 'rust': 'rs', 'python': 'py'}.get(language)
    return len(re.findall(patterns[family], text)) if family else 0


# -------------------------------------------------------------------------------------------------------------------- python

PY_ROUTE_ATTRS = {'get', 'post', 'put', 'patch', 'delete', 'route', 'api_route', 'websocket', 'head', 'options'}


def extract_python(text, relative, facts, li, lines):
    try:
        tree = ast.parse(text, filename=relative)
    except (SyntaxError, ValueError, RecursionError):
        facts.partial = True
        extract_python_regex(text, facts, li, lines)
        return False
    doc = ast.get_docstring(tree)
    facts.description = clip(doc.strip().split('\n', 1)[0], 220) if doc else facts.description
    prefixes = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call):
            callee = ast.unparse(node.value.func).rsplit('.', 1)[-1]
            if callee in ('APIRouter', 'Blueprint', 'Router', 'NinjaAPI'):
                for keyword in node.value.keywords:
                    if keyword.arg in ('prefix', 'url_prefix') and isinstance(keyword.value, ast.Constant) and isinstance(keyword.value.value, str):
                        for target in node.targets:
                            if isinstance(target, ast.Name):
                                prefixes[target.id] = keyword.value.value
        if isinstance(node, ast.If) and '__name__' in ast.unparse(node.test) and '__main__' in ast.unparse(node.test):
            facts.entry = True

    def signature(node):
        try:
            text = ('async def ' if isinstance(node, ast.AsyncFunctionDef) else 'def ') + node.name + '(' + ast.unparse(node.args) + ')'
            return text + (' -> ' + ast.unparse(node.returns) if node.returns else '')
        except Exception:
            return 'def ' + node.name + '(…)'

    def visit(node, parent, class_parent):
        for child in ast.iter_child_nodes(node):
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                decorators = []
                for decorator in child.decorator_list:
                    try:
                        decorators.append(clip(ast.unparse(decorator), 80))
                    except Exception:
                        pass
                    if isinstance(decorator, ast.Call) and isinstance(decorator.func, ast.Attribute) and decorator.func.attr in PY_ROUTE_ATTRS:
                        receiver = ast.unparse(decorator.func.value)
                        path = decorator.args[0].value if decorator.args and isinstance(decorator.args[0], ast.Constant) and isinstance(decorator.args[0].value, str) else None
                        if path is None:
                            for keyword in decorator.keywords:
                                if keyword.arg in ('path', 'rule') and isinstance(keyword.value, ast.Constant):
                                    path = keyword.value.value
                        if isinstance(path, str) and (path.startswith('/') or path == '' or receiver in prefixes):
                            methods = [decorator.func.attr.upper()]
                            if decorator.func.attr in ('route', 'api_route'):
                                methods = ['GET']
                                for keyword in decorator.keywords:
                                    if keyword.arg == 'methods' and isinstance(keyword.value, (ast.List, ast.Tuple, ast.Set)):
                                        methods = [e.value.upper() for e in keyword.value.elts if isinstance(e, ast.Constant) and isinstance(e.value, str)] or methods
                            if decorator.func.attr == 'websocket':
                                methods = ['WS']
                            for method in methods:
                                add_route(facts, method, join_route(prefixes.get(receiver, ''), path), child.lineno,
                                          'Python ' + receiver, getattr(child, 'name', ''))
                docstring = ast.get_docstring(child)
                doc = clip(docstring.strip().split('\n', 1)[0], 160) if docstring else ''
                if isinstance(child, ast.ClassDef):
                    bases = []
                    for base in child.bases:
                        try:
                            bases.append(ast.unparse(base))
                        except Exception:
                            pass
                    index = facts.symbol(child.name, 'class', 'class', child.lineno, 'class ' + child.name + ('(' + ', '.join(bases) + ')' if bases else ''),
                                         doc, parent, not child.name.startswith('_'), decorators, bases)
                    for statement in child.body:
                        if isinstance(statement, ast.Assign) and any(isinstance(t, ast.Name) and t.id == '__tablename__' for t in statement.targets) \
                                and isinstance(statement.value, ast.Constant) and isinstance(statement.value.value, str):
                            facts.resource('database-table', statement.value.value.lower(), statement.value.value, statement.lineno, 'declares',
                                           'ORM 모델 ' + child.name)
                    if any(b.endswith('models.Model') or b == 'Model' and 'django' in text[:4000] for b in bases):
                        facts.resource('database-table', (relative.split('/')[-2] + '_' + child.name).lower() if '/' in relative else child.name.lower(),
                                       child.name, child.lineno, 'declares', 'Django 모델 ' + child.name)
                    if index is not None:
                        visit(child, index, index)
                else:
                    kind = 'method' if class_parent is not None and parent == class_parent else 'function'
                    index = facts.symbol(child.name, 'function', kind, child.lineno, signature(child), doc, parent,
                                         not child.name.startswith('_'), decorators)
                    if index is not None:
                        visit(child, index, None)
            else:
                if isinstance(child, ast.Call) and parent is not None and isinstance(child.func, ast.Name):
                    facts.calls.append((parent, child.func.id, child.lineno))
                elif isinstance(child, ast.Import):
                    for alias in child.names:
                        facts.imports.append(('py', alias.name, child.lineno, [], 0))
                elif isinstance(child, ast.ImportFrom):
                    facts.imports.append(('py', child.module or '', child.lineno, [a.name for a in child.names], child.level))
                visit(child, parent, class_parent)

    visit(tree, None, None)
    facts.tests = sum(1 for s in facts.symbols if s['name'].startswith('test') and s['kind'] == 'function')
    if relative.endswith('urls.py'):
        for match in re.finditer(r'''\b(?:re_)?path\(\s*r?['"]([^'"]*)['"]''', text):
            add_route(facts, 'ANY', match[1], li(match.start()), 'Django urls')
    return True


def extract_python_regex(text, facts, li, lines):
    stack = []
    for match in re.finditer(r'(?m)^([ \t]*)(async\s+def|def|class)\s+([A-Za-z_]\w*)\s*(\([^)]*\))?', text):
        indent = len(match[1].expandtabs())
        while stack and stack[-1][0] >= indent:
            stack.pop()
        parent = stack[-1][1] if stack else None
        is_class = match[2] == 'class'
        index = facts.symbol(match[3], 'class' if is_class else 'function', 'class' if is_class else ('method' if stack and stack[-1][2] else 'function'),
                             li(match.start()), match.group(0).strip(), '', parent, not match[3].startswith('_'))
        if index is not None:
            stack.append((indent, index, is_class))
    for match in re.finditer(r'(?m)^\s*(?:from\s+(\.*[\w.]*)\s+import\s+([\w, ]+)|import\s+([\w.]+))', text):
        if match[3]:
            facts.imports.append(('py', match[3], li(match.start()), [], 0))
        else:
            spec = match[1]
            level = len(spec) - len(spec.lstrip('.'))
            facts.imports.append(('py', spec.lstrip('.'), li(match.start()), [n.strip() for n in match[2].split(',')], level))


# ------------------------------------------------------------------------------------------------------------ javascript/ts

JS_KEYWORDS = {'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'else', 'with', 'do', 'try', 'typeof', 'new',
               'await', 'yield', 'super', 'import', 'export', 'delete', 'void', 'throw', 'case', 'in', 'of', 'instanceof'}
JS_IMPORT = re.compile(r'''(?:\bimport\s+(?:type\s+)?(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}|\*\s+as\s+[\w$]+)?\s*from\s*|\bexport\s+(?:\*|\{[^}]*\})\s*from\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*)(['"])([^'"\n]+)\3''')
JS_FUNCTION = re.compile(r'''(?m)^[ \t]*(export\s+(?:default\s+)?)?(?:declare\s+)?(async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*(<[^>(]{0,80}>)?\s*\(((?:[^()]|\([^()]*\))*)\)\s*(?::\s*([^{;\n]{1,120}))?''')
JS_INLINE_FUNCTION = re.compile(r'''(?<![\w$.])(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(''')
JS_CLASS = re.compile(r'''(?m)^[ \t]*(export\s+(?:default\s+)?)?(?:declare\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)(?:\s*<[^{]{0,120}?>)?(?:\s+extends\s+([\w$.]+)(?:<[^{]{0,80}>)?)?(?:\s+implements\s+([\w$.,\s<>]{1,200}?))?\s*\{''')
JS_ARROW = re.compile(r'''(?m)^[ \t]*(export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=\n]{1,120})?=\s*(async\s+)?(?:function\b\s*\*?\s*[\w$]*\s*\(((?:[^()]|\([^()]*\))*)\)|\(((?:[^()]|\([^()]*\))*)\)\s*(?::\s*[^=\n]{1,80})?=>|([A-Za-z_$][\w$]*)\s*=>)''')
JS_TYPE = re.compile(r'''(?m)^[ \t]*(export\s+(?:default\s+)?)?(?:declare\s+)?(?:const\s+)?(interface|type|enum)\s+([A-Za-z_$][\w$]*)(?:\s*<[^>]{0,120}>)?\s*(?:extends\s+([\w$.,\s<>]{1,160}?))?\s*[={]''')
JS_METHOD = re.compile(r'''(?m)^[ \t]*((?:(?:public|private|protected|static|async|readonly|override|abstract|get|set|declare)\s+)*)((?:\*[ \t]*)?#?[A-Za-z_$][\w$]*)[ \t]*(?:<[^>()]{0,80}>)?\s*\(((?:[^()]|\([^()]*\))*)\)\s*(?::\s*[^{;=\n]{1,120})?\s*\{''')
JS_EXPORTS = re.compile(r'''(?m)^[ \t]*(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=''')
JS_SERVER_RECEIVER = re.compile(r'(app|router|server|fastify|hono|routes?|r|admin|api|[a-z][\w$]*(?:Router|Routes|App|Server|Api))$', re.I)
JS_CLIENT_RECEIVER = re.compile(r'(axios|http|https|client|request|superagent|ky|got|\$http|this\.http|this\.\$http|[a-z][\w$]*(?:Client|Http|Fetcher))$')
JS_ROUTE = re.compile(r'''((?:this\.)?\$?[A-Za-z_$][\w$]*)\s*\.\s*(get|post|put|patch|delete|all|options|head)\s*\(\s*(['"`])(/[^'"`\s]*)\3''')
JS_ROUTE_CHAIN = re.compile(r'''\.route\(\s*(['"`])(/[^'"`\s]*)\1\s*\)((?:\s*\.\s*(?:get|post|put|patch|delete|all)\s*\([^;]{0,400}?)+)''')
JS_FETCH = re.compile(r'''\bfetch\(\s*(['"`])(/[^'"`\s]*)''')
JS_DECORATOR_ROUTE = re.compile(r'''@(Get|Post|Put|Patch|Delete|All|Options|Head)\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)''')
JS_CONTROLLER = re.compile(r'''@Controller\(\s*(?:\{[^}]*path\s*:\s*)?['"`]([^'"`]*)['"`]''')
NODE_PATHNAME = re.compile(r'''\b(?:url\.pathname|pathname|route|url|path|req\.url|request\.url)\s*===?\s*['"](/[^'"\s]*)['"]''')
NODE_PREFIX = re.compile(r'''\b(?:url\.pathname|pathname|route|req\.url|url)\.startsWith\(\s*['"](/[^'"\s]+)['"]''')


def extract_script(text, language, relative, facts, li, lines):
    clean, depths = scan_c_like(text, language)
    for match in JS_IMPORT.finditer(clean):
        names = []
        if match[1]:
            names.append(match[1])
        if match[2]:
            names += [part.split(' as ')[0].replace('type ', '').strip() for part in match[2].split(',') if part.strip()]
        facts.imports.append(('js', match[4], li(match.start()), names, 0))
    classes = []
    for match in JS_CLASS.finditer(clean):
        line = li(match.start())
        bases = [match[3]] + [b.strip() for b in (match[4] or '').split(',')] if match[3] or match[4] else []
        index = facts.symbol(match[2], 'class', 'class', line, clip(match.group(0).rstrip('{ ')), leading_comment(lines, line), None,
                             bool(match[1]), bases=[b for b in bases if b])
        if index is not None:
            depth = depths[line] if line < len(depths) else 0
            classes.append((line, block_end(depths, line, depth), depth, index))
    seen = set()
    for match in JS_FUNCTION.finditer(clean):
        line = li(match.start())
        seen.add((match[3], line))
        signature = (match[2] or '') + 'function ' + match[3] + (match[4] or '') + '(' + clip(match[5], 160) + ')' + (': ' + match[6].strip() if match[6] else '')
        depth = depths[line] if line < len(depths) else 0
        parent = next((c[3] for c in reversed(classes) if c[0] < line <= c[1]), None)
        facts.symbol(match[3], 'function', 'function' if depth == 0 else 'nested-function', line, signature, leading_comment(lines, line),
                     parent, bool(match[1]))
    for match in JS_INLINE_FUNCTION.finditer(clean):
        line = li(match.start())
        if (match[1], line) not in seen:
            seen.add((match[1], line))
            facts.symbol(match[1], 'function', 'nested-function', line, 'function ' + match[1] + '(…)', '', None, False)
    for match in JS_ARROW.finditer(clean):
        line = li(match.start())
        if depths[line] if line < len(depths) else 0:
            continue
        params = match[4] if match[4] is not None else (match[5] if match[5] is not None else (match[6] or ''))
        facts.symbol(match[2], 'function', 'function', line, (match[3] or '') + match[2] + ' = (' + clip(params, 160) + ') =>',
                     leading_comment(lines, line), None, bool(match[1]))
    if language != 'javascript':
        for match in JS_TYPE.finditer(clean):
            line = li(match.start())
            if (depths[line] if line < len(depths) else 0) > 1:
                continue
            bases = [b.strip() for b in (match[4] or '').split(',') if b.strip()]
            facts.symbol(match[3], 'class', match[2], line, clip(match.group(0).rstrip('={ ')), leading_comment(lines, line), None,
                         bool(match[1]), bases=bases)
    if classes:
        for match in JS_METHOD.finditer(clean):
            name = match[2].replace('*', '').strip()
            if name in JS_KEYWORDS:
                continue
            line = li(match.start())
            current = depths[line] if line < len(depths) else 0
            owner = next((c for c in reversed(classes) if c[0] < line <= c[1] and current == c[2] + 1), None)
            if owner is None:
                continue
            facts.symbol(name, 'function', 'constructor' if name == 'constructor' else 'method', line,
                         clip((match[1] or '') + name + '(' + clip(match[3], 160) + ')'), leading_comment(lines, line), owner[3],
                         not name.startswith(('#', '_')) and 'private' not in (match[1] or ''))
    for match in JS_EXPORTS.finditer(clean):
        facts.symbol(match[1], 'function', 'export', li(match.start()), 'exports.' + match[1], '', None, True)
    server_file = bool(re.search(r'''\b(express|fastify|koa|hono|Router\(|createServer|@nestjs|itty-router|elysia)\b''', clean))
    for match in JS_ROUTE.finditer(clean):
        receiver = match[1]
        bare = receiver.split('.')[-1]
        if JS_CLIENT_RECEIVER.match(receiver) or (bare == 'api' and not server_file):
            add_api_call(facts, match[2], match[4], li(match.start()), receiver)
        elif JS_SERVER_RECEIVER.match(bare) and bare not in ('this',):
            add_route(facts, 'ANY' if match[2] == 'all' else match[2], match[4], li(match.start()), 'JS ' + receiver)
    for match in JS_ROUTE_CHAIN.finditer(clean):
        for verb in re.findall(r'\.\s*(get|post|put|patch|delete|all)\s*\(', match[3]):
            add_route(facts, 'ANY' if verb == 'all' else verb, match[2], li(match.start()), 'JS route()')
    httpish = server_file or re.search(r'\bcreateServer\b|\breq\.(?:method|url)\b|\bIncomingMessage\b|\brequest\.(?:method|url)\b', clean)
    for line_no, line in enumerate(clean.split('\n') if httpish else (), 1):
        if 'pathname' in line or '===' in line or 'startsWith' in line:
            methods = re.findall(r'''\bmethod\s*===?\s*["']([A-Z]+)["']''', line)
            for match in NODE_PATHNAME.finditer(line):
                for method in methods or ['ANY']:
                    add_route(facts, method, match[1], line_no, 'Node http')
            for match in NODE_PREFIX.finditer(line):
                if len(match[1]) > 1:
                    add_route(facts, methods[0] if methods else 'ANY', match[1].rstrip('/') + '/*', line_no, 'Node http 접두사')
    for match in JS_FETCH.finditer(clean):
        window = clean[match.end():match.end() + 400]
        method = re.search(r'''\bmethod\s*:\s*['"`](\w+)['"`]''', window.split('fetch(')[0])
        add_api_call(facts, method[1] if method else 'GET', match[2], li(match.start()), 'fetch')
    prefix = ''
    controllers = [(m.start(), m[1]) for m in JS_CONTROLLER.finditer(clean)]
    for match in JS_DECORATOR_ROUTE.finditer(clean):
        prefix = next((p for pos, p in reversed(controllers) if pos < match.start()), '')
        add_route(facts, 'ANY' if match[1] == 'All' else match[1], join_route(prefix, match[2] or ''), li(match.start()), 'NestJS 데코레이터')
    file_routes(relative, clean, facts)
    if re.search(r'''(?m)^\s*(?:\w+\.)?listen\(|createServer\(|\bapp\.whenReady\(|\bnew\s+BrowserWindow\(''', clean):
        facts.entry = True
    return True


def file_routes(relative, text, facts):
    """Framework routes that come from file paths (Next.js, SvelteKit, Nuxt)."""
    parts = relative.split('/')

    def to_route(segments):
        out = []
        for segment in segments:
            if segment.startswith('(') and segment.endswith(')') or segment.startswith('@'):
                continue
            segment = re.sub(r'^\[\.\.\.(\w+)\]$', r'*\1', segment)
            segment = re.sub(r'^\[\[?(\w+)\]?\]$', r':\1', segment)
            out.append(segment)
        return '/' + '/'.join(out)

    name = parts[-1]
    stem = name.rsplit('.', 1)[0]
    exported = re.findall(r'export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b', text)
    for i, part in enumerate(parts[:-1]):
        if part == 'pages' and i + 1 < len(parts) and parts[i + 1] == 'api':
            segments = parts[i + 2:-1] + ([] if stem == 'index' else [stem])
            add_route(facts, 'ANY', to_route(['api'] + segments), 1, 'Next.js pages/api')
            return
        if part == 'app' and stem == 'route':
            for method in exported or ['ANY']:
                add_route(facts, method, to_route(parts[i + 1:-1]), 1, 'Next.js app route')
            return
        if part == 'app' and stem == 'page':
            facts.resource('page', to_route(parts[i + 1:-1]), to_route(parts[i + 1:-1]), 1, 'renders', 'Next.js 페이지')
            return
        if part == 'pages' and name.endswith(('.tsx', '.jsx', '.vue')) and not stem.startswith('_'):
            route = to_route(parts[i + 1:-1] + ([] if stem == 'index' else [stem]))
            facts.resource('page', route, route, 1, 'renders', '파일 기반 페이지')
            return
        if part == 'routes' and stem in ('+server',):
            for method in exported or ['ANY']:
                add_route(facts, method, to_route(parts[i + 1:-1]), 1, 'SvelteKit')
            return
        if part == 'routes' and stem == '+page':
            facts.resource('page', to_route(parts[i + 1:-1]), to_route(parts[i + 1:-1]), 1, 'renders', 'SvelteKit 페이지')
            return
        if part == 'server' and i + 1 < len(parts) and parts[i + 1] == 'api':
            method = re.search(r'\.(get|post|put|patch|delete)$', stem)
            base = stem[:method.start()] if method else stem
            add_route(facts, method[1] if method else 'ANY', to_route(['api'] + parts[i + 2:-1] + ([] if base == 'index' else [base])), 1, 'Nuxt server/api')
            return


def extract_component(text, language, relative, facts, li, lines):
    """Vue/Svelte: analyse <script> blocks in place so line numbers stay correct."""
    blanked = list(re.sub(r'[^\n]', ' ', text))
    found = False
    for match in re.finditer(r'<script\b([^>]*)>([\s\S]*?)</script>', text, re.I):
        found = True
        blanked[match.start(2):match.end(2)] = text[match.start(2):match.end(2)]
    script = ''.join(blanked)
    stem = relative.rsplit('/', 1)[-1].rsplit('.', 1)[0]
    facts.symbol(stem, 'class', 'component', 1, '<' + stem + '>', '', None, True)
    if found:
        extract_script(script, 'typescript', relative, facts, li, lines)
    for match in re.finditer(r'''<form\b[^>]*>''', text, re.I):
        action = form_action(match.group())
        method = re.search(r'''\bmethod=["'](\w+)["']''', match.group(), re.I)
        if action:
            add_api_call(facts, method[1] if method else 'GET', action, li(match.start()), 'HTML form')


# ------------------------------------------------------------------------------------------------- java / kotlin / c# family

ANNOTATION_RUN = re.compile(r'(?:@[A-Za-z_][\w.]*(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*)+')
JVM_CLASS = re.compile(r'''(?m)^[ \t]*(?:@[\w.]+(?:\([^()\n]*\))?[ \t]+)*((?:(?:public|protected|private|internal|static|final|abstract|sealed|non-sealed|open|data|inner|enum|annotation|value|partial|readonly|strictfp|expect|actual|file|unsafe|new|ref|record)\s+)*)(class|interface|enum|record|object|struct|@interface|trait)\s+([A-Za-z_]\w*)([^{;=]{0,300})''')
JAVA_METHOD = re.compile(r'''(?m)^[ \t]*(?:@[\w.]+(?:\([^()\n]*\))?[ \t]+)*((?:(?:public|protected|private|static|final|abstract|synchronized|native|default|strictfp|internal|virtual|override|sealed|async|extern|unsafe|new|partial|readonly)\s+)*)(?:<[^>\n]{1,80}>\s+)?([\w.$][\w.$<>\[\]?, \t]{0,119}?)[ \t]+([A-Za-z_]\w*)[ \t]*\(((?:[^();{}]|\([^();{}]*\))*)\)\s*(?:throws\s+[\w.,\s]+)?\s*(?:where\s[^{]{0,120})?[{;=]''')
JAVA_CONSTRUCTOR = re.compile(r'''(?m)^[ \t]*((?:public|protected|private|internal)\s+)([A-Z]\w*)\s*\(((?:[^();{}]|\([^();{}]*\))*)\)\s*(?:throws\s+[\w.,\s]+)?\s*(?::\s*(?:base|this)\([^)]*\)\s*)?\{''')
KOTLIN_FUN = re.compile(r'''(?m)^[ \t]*(?:@[\w.:]+(?:\([^()\n]*\))?[ \t]+)*((?:(?:public|private|protected|internal|override|open|suspend|inline|operator|infix|abstract|final|tailrec|external|actual|expect)\s+)*)fun\s+(?:<[^>]{1,80}>\s*)?(?:([\w.]+)\.)?([A-Za-z_]\w*)\s*\(((?:[^();{}]|\([^();{}]*\))*)\)\s*(?::\s*([^={\n]{1,120}))?''')
JVM_MODIFIERS = {'public', 'protected', 'private', 'static', 'final', 'abstract', 'synchronized', 'native', 'default', 'strictfp',
                 'internal', 'virtual', 'override', 'sealed', 'async', 'extern', 'unsafe', 'new', 'partial', 'readonly'}
JVM_KEYWORDS = {'if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'else', 'throw', 'synchronized', 'try', 'do', 'case',
                'assert', 'super', 'this', 'using', 'lock', 'foreach', 'yield', 'await', 'when', 'in', 'is', 'typeof', 'sizeof',
                'nameof', 'default', 'fixed', 'checked', 'unchecked', 'goto', 'var', 'val', 'import', 'package', 'throws'}
SPRING_MAPPING = re.compile(r'@(RequestMapping|GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|Path|GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b(?:\s*\(((?:[^()]|\([^()]*\))*)\))?')
CS_ATTRIBUTE_RUN = re.compile(r'(?:\[(?:[^\[\]\n]|\[[^\[\]\n]*\]){1,300}\]\s*)+')
TABLE_ANNOTATION = re.compile(r'''@Table\s*\(\s*(?:name\s*=\s*)?"([^"]+)"''')


def annotation_paths(arguments):
    if not arguments:
        return ['']
    keyed = re.search(r'\b(?:value|path)\s*=\s*(\{[^}]*\}|\[[^\]]*\]|"(?:[^"\\]|\\.)*")', arguments)
    if keyed:
        return re.findall(r'"((?:[^"\\]|\\.)*)"', keyed[1]) or ['']
    stripped = arguments.strip()
    if stripped.startswith(('"', '{', '[')):
        lead = re.split(r',\s*\w+\s*=', stripped, 1)[0]
        return re.findall(r'"((?:[^"\\]|\\.)*)"', lead) or ['']
    return ['']


def extract_jvm(text, language, relative, facts, li, lines):
    clean, depths = scan_c_like(text, language)
    package = re.search(r'(?m)^\s*(?:package|namespace)\s+([\w.]+)', clean)
    facts.package = package[1] if package else ''
    for match in re.finditer(r'(?m)^\s*(?:import|using)\s+(?:static\s+)?([\w.]+(?:\.\*)?)\s*;?', clean):
        if '=' not in match.group(0):
            facts.imports.append(('jvm', match[1], li(match.start()), [], 0))
    annotations_at = {}
    runs = []
    for run in ANNOTATION_RUN.finditer(clean):
        names = re.findall(r'@([A-Za-z_][\w.]*)', run.group())
        runs.append((run.start(), run.end(), run.group()))
        annotations_at[li(run.end())] = names
    if language == 'csharp':
        for match in re.finditer(CS_ATTRIBUTE_RUN, clean):
            names = re.findall(r'\[\s*(\w+)|,\s*(\w+)\s*(?=[(\],])', match.group())
            annotations_at[li(match.end())] = [a or b for a, b in names]
    classes = []
    for match in JVM_CLASS.finditer(clean):
        line = li(match.start())
        before = clean[max(0, match.start() - 3):match.start()]
        if before.rstrip().endswith('.'):
            continue
        tail = match[4] or ''
        bases = []
        for part in re.findall(r'\b(?:extends|implements)\s+([\w.<>,\s?]+?)(?=\s+(?:implements|extends|permits|where)\b|\s*$)', tail):
            bases += [re.sub(r'<.*', '', b).strip() for b in part.split(',')]
        colon = re.search(r'^\s*(?:<[^>]*>)?\s*(?:\([^)]*\))?\s*:\s*([^{]+)', tail)
        if colon and language in ('kotlin', 'csharp'):
            bases += [re.sub(r'[<(].*', '', b).strip() for b in colon[1].split(',')]
        annotations = annotations_at.get(line, []) or annotations_at.get(line - 1, [])
        kind = match[2].replace('@interface', 'annotation')
        index = facts.symbol(match[3], 'class', kind, line, clip((match[1] or '') + match[2] + ' ' + match[3] + ' ' + tail.split('{')[0]),
                             leading_comment(lines, line), None, 'private' not in (match[1] or ''), annotations, bases)
        if index is None:
            continue
        depth = depths[line] if line < len(depths) else 0
        classes.append((line, block_end(depths, line, depth), depth, index, match[3]))
        if 'Entity' in annotations or 'Table' in annotations or 'Document' in annotations:
            window = clean[max(0, match.start() - 600):match.start()]
            table = TABLE_ANNOTATION.findall(window)
            name = table[-1] if table else re.sub(r'(?<!^)(?=[A-Z])', '_', match[3]).lower()
            facts.resource('database-table', name.lower(), name, line, 'declares', 'JPA 엔티티 ' + match[3])
        if annotations and any(a in ('SpringBootApplication', 'QuarkusMain') for a in annotations):
            facts.entry = True
    # nested classes need the innermost owner
    def owner_of(line, depth):
        return next((c for c in reversed(classes) if c[0] < line <= c[1] and depth == c[2] + 1), None)
    if language == 'kotlin':
        for match in KOTLIN_FUN.finditer(clean):
            line = li(match.start())
            depth = depths[line] if line < len(depths) else 0
            owner = owner_of(line, depth)
            if owner is None and depth > 0:
                continue
            signature = (match[1] or '') + 'fun ' + ((match[2] + '.') if match[2] else '') + match[3] + '(' + clip(match[4], 160) + ')' + (': ' + match[5].strip() if match[5] else '')
            facts.symbol(match[3], 'function', 'method' if owner else 'function', line, signature, leading_comment(lines, line),
                         owner[3] if owner else None, 'private' not in (match[1] or ''), annotations_at.get(line, []))
            if match[3] == 'main' and not owner:
                facts.entry = True
    else:
        for pattern, constructor in ((JAVA_METHOD, False), (JAVA_CONSTRUCTOR, True)):
            for match in pattern.finditer(clean):
                line = li(match.start())
                if constructor:
                    modifiers, return_type, name, params = match[1], '', match[2], match[3]
                else:
                    modifiers, return_type, name, params = match[1] or '', match[2].strip(), match[3], match[4]
                    if name in JVM_KEYWORDS or return_type.split()[-1:] and return_type.split()[-1] in JVM_KEYWORDS or \
                            any(word in JVM_KEYWORDS for word in return_type.split()) or '=' in return_type or '.' in name:
                        continue
                    if return_type in ('', 'class', 'interface', 'enum', 'record') or return_type.split()[-1] in JVM_MODIFIERS:
                        continue
                depth = depths[line] if line < len(depths) else 0
                owner = owner_of(line, depth)
                if owner is None or (constructor and name != owner[4]):
                    continue
                signature = (modifiers + (return_type + ' ' if return_type else '') + name + '(' + clip(params, 160) + ')').strip()
                facts.symbol(name, 'function', 'constructor' if constructor else 'method', line, signature, leading_comment(lines, line),
                             owner[3], 'private' not in modifiers, annotations_at.get(line, []))
                if name in ('main', 'Main') and 'static' in modifiers:
                    facts.entry = True
    # routes from annotations (Spring MVC, JAX-RS, Micronaut) and C# attributes
    prefix_by_class = {}
    if language in ('java', 'kotlin', 'groovy'):
        current_prefix = ''
        for start, end, run in runs:
            mappings = list(SPRING_MAPPING.finditer(run))
            after = clean[end:end + 300]
            is_class = re.match(r'(?:(?:public|protected|private|abstract|final|open|data|internal|sealed)\s+)*(?:class|interface|object)\b', after)
            if is_class:
                current_prefix = ''
                for mapping in mappings:
                    if mapping[1] in ('RequestMapping', 'Path'):
                        current_prefix = annotation_paths(mapping[2])[0]
                continue
            verbs, paths = [], []
            for mapping in mappings:
                name, arguments = mapping[1], mapping[2]
                if name in ('GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'):
                    verbs.append(name)
                elif name == 'Path':
                    paths += annotation_paths(arguments)
                else:
                    verb = name.replace('Mapping', '').upper()
                    if verb == 'REQUEST':
                        found = re.findall(r'RequestMethod\.(\w+)', arguments or '')
                        verbs += found or ['ANY']
                    else:
                        verbs.append(verb)
                    paths += annotation_paths(arguments)
            if verbs:
                handler = re.search(r'([A-Za-z_]\w*)\s*\(', after)
                for verb in dict.fromkeys(verbs):
                    for path in dict.fromkeys(paths or ['']):
                        add_route(facts, verb, join_route(current_prefix, path), li(start), 'Spring/JAX-RS', handler[1] if handler else '')
    if language == 'csharp':
        current_prefix = ''
        for match in re.finditer(CS_ATTRIBUTE_RUN, clean):
            after = clean[match.end():match.end() + 300]
            block = match.group()
            routes = re.findall(r'\bRoute\s*\(\s*"([^"]*)"', block)
            if re.match(r'(?:(?:public|internal|sealed|abstract|partial|static)\s+)*class\s+(\w+)', after):
                name = re.match(r'(?:(?:public|internal|sealed|abstract|partial|static)\s+)*class\s+(\w+)', after)[1]
                current_prefix = (routes[0] if routes else '').replace('[controller]', re.sub(r'Controller$', '', name).lower())
                continue
            verbs = re.findall(r'\bHttp(Get|Post|Put|Delete|Patch|Head|Options)\s*(?:\(\s*"([^"]*)"\s*\))?', block)
            for verb, path in verbs:
                handler = re.search(r'([A-Za-z_]\w*)\s*\(', after)
                add_route(facts, verb, join_route(current_prefix, path or (routes[0] if routes else '')), li(match.start()), 'ASP.NET',
                          handler[1] if handler else '')
        for match in re.finditer(r'''\.Map(Get|Post|Put|Delete|Patch|Methods)\(\s*"(/[^"]*)"''', clean):
            add_route(facts, match[1] if match[1] != 'Methods' else 'ANY', match[2], li(match.start()), 'ASP.NET minimal API')
        if re.search(r'\bWebApplication\.CreateBuilder\(|static\s+(?:async\s+)?\w+\s+Main\s*\(', clean):
            facts.entry = True
    for match in re.finditer(r'''@Value\(\s*"\$\{([\w.\-]+)(?::[^}]*)?\}"''', clean):
        key = match[1]
        if re.fullmatch(r'[A-Z_][A-Z0-9_]+', key):
            add_env(facts, key, li(match.start()), 'Spring 자리표시자')
        elif not SECRET_KEY.search(key):
            facts.resource('config-ref', key, key, li(match.start()), 'reads', 'Spring @Value 설정 키 참조')
    for match in re.finditer(r'''@ConfigurationProperties\(\s*(?:prefix\s*=\s*)?"([\w.\-]+)"''', clean):
        facts.resource('config-ref', match[1] + '.*', match[1] + '.*', li(match.start()), 'reads', '@ConfigurationProperties 접두사')
    if language == 'csharp':
        for match in re.finditer(r'''Configuration\s*\[\s*"([\w:.\-]+)"\s*\]|GetSection\(\s*"([\w:.\-]+)"|GetValue<[^>]+>\(\s*"([\w:.\-]+)"''', clean):
            key = match[1] or match[2] or match[3]
            if not SECRET_KEY.search(key):
                facts.resource('config-ref', key, key, li(match.start()), 'reads', '.NET 구성 키 참조')
    return True


# ----------------------------------------------------------------------------------------------------------------------- go

def extract_go(text, relative, facts, li, lines):
    clean, depths = scan_c_like(text, 'go')
    package = re.search(r'(?m)^package\s+(\w+)', clean)
    facts.package = package[1] if package else ''
    for block in re.finditer(r'(?m)^import\s*\(([\s\S]*?)\)', clean):
        for match in re.finditer(r'(?:[\w.]+\s+)?"([^"]+)"', block[1]):
            facts.imports.append(('go', match[1], li(block.start(1) + match.start()), [], 0))
    for match in re.finditer(r'(?m)^import\s+(?:[\w.]+\s+)?"([^"]+)"', clean):
        facts.imports.append(('go', match[1], li(match.start()), [], 0))
    types = {}
    for match in re.finditer(r'(?m)^(?:type\s+|\t)([A-Za-z_]\w*)(?:\[[^\]]*\])?\s+(struct|interface)\s*\{', clean):
        line = li(match.start())
        if match.group(0).startswith('\t') and (depths[line] if line < len(depths) else 0) != 0:
            continue
        index = facts.symbol(match[1], 'class', match[2], line, 'type ' + match[1] + ' ' + match[2], leading_comment(lines, line), None, match[1][0].isupper())
        if index is not None:
            types[match[1]] = index
    for match in re.finditer(r'(?m)^type\s+([A-Za-z_]\w*)\s+(?!struct|interface)([\w.\[\]*]+)', clean):
        line = li(match.start())
        facts.symbol(match[1], 'class', 'type', line, 'type ' + match[1] + ' ' + match[2], leading_comment(lines, line), None, match[1][0].isupper())
    for match in re.finditer(r'(?m)^func\s+(?:\(\s*(?:\w+\s+)?\*?(\w+)(?:\[[^\]]*\])?\s*\)\s*)?([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\(((?:[^()]|\([^()]*\))*)\)\s*([^{\n]*)', clean):
        line = li(match.start())
        receiver = match[1]
        signature = 'func ' + ('(' + receiver + ') ' if receiver else '') + match[2] + '(' + clip(match[3], 160) + ')' + (' ' + match[4].strip() if match[4].strip() else '')
        facts.symbol(match[2], 'function', 'method' if receiver else 'function', line, signature, leading_comment(lines, line),
                     types.get(receiver), match[2][0].isupper())
        if match[2] == 'main' and not receiver and facts.package == 'main':
            facts.entry = True
    for match in re.finditer(r'''\.(?:HandleFunc|Handle)\(\s*"([^"]+)"''', clean):
        value = match[1]
        method, _, path = value.partition(' ') if ' ' in value else ('ANY', '', value)
        add_route(facts, method, path, li(match.start()), 'Go net/http')
    for match in re.finditer(r'''\b\w+\.(GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete|Any|Handle)\(\s*"(/[^"]*)"''', clean):
        add_route(facts, 'ANY' if match[1] in ('Any', 'Handle') else match[1], match[2], li(match.start()), 'Go router')
    return True


# --------------------------------------------------------------------------------------------------------- php / ruby / rust

def extract_php(text, relative, facts, li, lines):
    clean, depths = scan_c_like(text, 'php')
    namespace = re.search(r'(?m)^\s*namespace\s+([\w\\]+)', clean)
    facts.package = namespace[1] if namespace else ''
    for match in re.finditer(r'(?m)^\s*use\s+([\w\\]+)(?:\s+as\s+\w+)?\s*;', clean):
        facts.imports.append(('php', match[1], li(match.start()), [], 0))
    for match in re.finditer(r'''(?m)\b(?:require|include)(?:_once)?\s*\(?\s*(?:__DIR__\s*\.\s*)?['"]([^'"]+\.php)['"]''', clean):
        facts.imports.append(('rel', match[1].lstrip('/'), li(match.start()), [], 0))
    classes = []
    for match in re.finditer(r'(?m)^\s*((?:abstract|final|readonly)\s+)*(class|interface|trait|enum)\s+(\w+)([^{]{0,200})', clean):
        line = li(match.start())
        bases = re.findall(r'(?:extends|implements)\s+([\w\\, ]+)', match[4] or '')
        index = facts.symbol(match[3], 'class', match[2], line, clip(match.group(0).strip()), leading_comment(lines, line), None, True,
                             bases=[b.strip() for part in bases for b in part.split(',')])
        if index is not None:
            depth = depths[line] if line < len(depths) else 0
            classes.append((line, block_end(depths, line, depth), depth, index))
    for match in re.finditer(r'(?m)^\s*((?:(?:public|private|protected|static|abstract|final)\s+)*)function\s+&?(\w+)\s*\(((?:[^();{}]|\([^();{}]*\))*)\)\s*(?::\s*([?\w\\|]+))?', clean):
        line = li(match.start())
        depth = depths[line] if line < len(depths) else 0
        owner = next((c for c in reversed(classes) if c[0] < line <= c[1] and depth == c[2] + 1), None)
        facts.symbol(match[2], 'function', 'method' if owner else 'function', line,
                     clip((match[1] or '') + 'function ' + match[2] + '(' + match[3] + ')' + (': ' + match[4] if match[4] else '')),
                     leading_comment(lines, line), owner[3] if owner else None, 'private' not in (match[1] or ''))
    for match in re.finditer(r'''Route::(get|post|put|patch|delete|any|match|resource|apiResource)\(\s*(?:\[[^\]]*\]\s*,\s*)?['"]([^'"]+)['"]''', clean):
        verb = match[1].upper()
        add_route(facts, 'ANY' if verb in ('ANY', 'MATCH') else ('RESOURCE' if 'RESOURCE' in verb else verb), match[2], li(match.start()), 'Laravel')
    for match in re.finditer(r'''#\[Route\(\s*['"]([^'"]+)['"](?:[^\]]*methods\s*:\s*\[([^\]]*)\])?''', clean):
        for verb in re.findall(r"'(\w+)'|\"(\w+)\"", match[2] or '') or [('ANY', '')]:
            add_route(facts, verb[0] or verb[1], match[1], li(match.start()), 'Symfony')
    return True


def extract_ruby(text, relative, facts, li, lines):
    stack = []
    for match in re.finditer(r'(?m)^([ \t]*)(?:(class|module)\s+([A-Z][\w:]*)(?:\s*<\s*([\w:]+))?|def\s+(self\.)?([\w?!=\[\]]+)(?:\s*\(([^)]*)\)|[ \t]+([^\n#]*))?)', text):
        indent = len(match[1].expandtabs())
        while stack and stack[-1][0] >= indent:
            stack.pop()
        line = li(match.start())
        if match[2]:
            index = facts.symbol(match[3], 'class', match[2], line, match.group(0).strip(), leading_comment(lines, line),
                                 stack[-1][1] if stack else None, True, bases=[match[4]] if match[4] else [])
            if index is not None:
                stack.append((indent, index))
        else:
            facts.symbol(match[6], 'function', 'method' if stack else 'function', line,
                         clip('def ' + (match[5] or '') + match[6] + ('(' + (match[7] or match[8] or '').strip() + ')' if (match[7] or match[8]) else '')),
                         leading_comment(lines, line), stack[-1][1] if stack else None, not match[6].startswith('_'))
    for match in re.finditer(r'''(?m)^\s*require(?:_relative)?\s+['"]([^'"]+)['"]''', text):
        kind = 'rel' if 'require_relative' in match.group(0) else 'rb'
        facts.imports.append((kind, match[1], li(match.start()), [], 0))
    if relative.endswith('routes.rb') or re.search(r'''require\s+['"]sinatra''', text):
        for match in re.finditer(r'''(?m)^\s*(get|post|put|patch|delete)\s+['"]([^'"]+)['"]''', text):
            add_route(facts, match[1], match[2], li(match.start()), 'Rails/Sinatra')
        for match in re.finditer(r'''(?m)^\s*resources?\s+:(\w+)''', text):
            add_route(facts, 'RESOURCE', '/' + match[1], li(match.start()), 'Rails resources')
    return True


def extract_rust(text, relative, facts, li, lines):
    clean, depths = scan_c_like(text, 'rust')
    for match in re.finditer(r'(?m)^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+([\w:]+)', clean):
        facts.imports.append(('rs', match[1], li(match.start()), [], 0))
    for match in re.finditer(r'(?m)^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;', clean):
        facts.imports.append(('rsmod', match[1], li(match.start()), [], 0))
    impls = []
    types = {}
    for match in re.finditer(r'(?m)^\s*(pub(?:\([^)]*\))?\s+)?(struct|enum|trait|union)\s+(\w+)', clean):
        line = li(match.start())
        index = facts.symbol(match[3], 'class', match[2], line, clip(match.group(0).strip()), leading_comment(lines, line), None, bool(match[1]))
        types[match[3]] = index
    for match in re.finditer(r'(?m)^\s*impl(?:<[^>]*>)?\s+(?:([\w:]+)(?:<[^>]*>)?\s+for\s+)?(\w+)', clean):
        line = li(match.start())
        depth = depths[line] if line < len(depths) else 0
        impls.append((line, block_end(depths, line, depth), depth, types.get(match[2])))
    for match in re.finditer(r'(?m)^\s*(pub(?:\([^)]*\))?\s+)?((?:async\s+|const\s+|unsafe\s+|extern\s+"[^"]*"\s+)*)fn\s+(\w+)\s*(<[^>]*>)?\s*\(((?:[^();{}]|\([^();{}]*\))*)\)\s*(->\s*[^{;\n]+)?', clean):
        line = li(match.start())
        depth = depths[line] if line < len(depths) else 0
        owner = next((c for c in reversed(impls) if c[0] < line <= c[1] and depth == c[2] + 1), None)
        facts.symbol(match[3], 'function', 'method' if owner else 'function', line,
                     clip((match[1] or '') + (match[2] or '') + 'fn ' + match[3] + '(' + match[5] + ')' + (' ' + match[6].strip() if match[6] else '')),
                     leading_comment(lines, line), owner[3] if owner else None, bool(match[1]))
        if match[3] == 'main' and depth == 0:
            facts.entry = True
    for match in re.finditer(r'''#\[(get|post|put|delete|patch|head)\(\s*"([^"]+)"''', clean):
        add_route(facts, match[1], match[2], li(match.start()), 'Rust 매크로')
    for match in re.finditer(r'''\.route\(\s*"(/[^"]*)"\s*,\s*((?:\w+\([^)]*\)\s*\.?\s*)+)''', clean):
        for verb in re.findall(r'\b(get|post|put|patch|delete)\(', match[2]) or ['any']:
            add_route(facts, verb, match[1], li(match.start()), 'axum')
    return True


# ------------------------------------------------------------------------------------------------------------- sql / shell

SQL_NAME = r'((?:[`"\[]?[\w$]+[`"\]]?\.){0,2}[`"\[]?[\w$]+[`"\]]?)'
SQL_CREATE = re.compile(r'(?is)\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:GLOBAL|LOCAL)\s+)?(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+|MATERIALIZED\s+|VIRTUAL\s+)?'
                        r'(TABLE|VIEW|FUNCTION|PROCEDURE|TRIGGER|TYPE|SEQUENCE|SCHEMA|INDEX|UNIQUE\s+INDEX)\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:CONCURRENTLY\s+)?' + SQL_NAME)
SQL_ALTER = re.compile(r'(?is)\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?' + SQL_NAME + r'\s+(ADD|DROP|RENAME|ALTER)\s+(?:COLUMN\s+)?(?:IF\s+(?:NOT\s+)?EXISTS\s+)?([`"\[]?\w+)?')
SQL_CONSTRAINT = {'CONSTRAINT', 'PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK', 'INDEX', 'KEY', 'EXCLUDE', 'PERIOD', 'LIKE', 'FULLTEXT', 'SPATIAL'}


def sql_name(value):
    return re.sub(r'[`"\[\]]', '', value).split('.')[-1]


def balanced(text, start, limit=40000):
    depth = 0
    for index in range(start, min(len(text), start + limit)):
        char = text[index]
        if char == '(':
            depth += 1
        elif char == ')':
            depth -= 1
            if depth == 0:
                return text[start + 1:index]
    return None


def split_top(text):
    parts, depth, current = [], 0, []
    for char in text:
        if char == '(':
            depth += 1
        elif char == ')':
            depth -= 1
        if char == ',' and depth == 0:
            parts.append(''.join(current)); current = []
        else:
            current.append(char)
    parts.append(''.join(current))
    return parts


def extract_sql(text, relative, facts, li, lines):
    clean = re.sub(r'--[^\n]*', lambda m: ' ' * len(m.group()), text)
    clean = re.sub(r'/\*[\s\S]*?\*/', lambda m: re.sub(r'[^\n]', ' ', m.group()), clean)
    for match in SQL_CREATE.finditer(clean):
        kind = match[1].upper().split()[-1]
        name = sql_name(match[2])
        line = li(match.start())
        if kind == 'TABLE':
            columns, references = [], []
            opening = clean.find('(', match.end(), match.end() + 200)
            body = balanced(clean, opening) if opening >= 0 else None
            for part in split_top(body or ''):
                words = part.strip().split()
                if not words:
                    continue
                first = words[0].upper()
                if first in SQL_CONSTRAINT:
                    references += re.findall(r'(?i)\bREFERENCES\s+' + SQL_NAME, part)
                    continue
                column = re.sub(r'[`"\[\]]', '', words[0])
                columns.append(column + (' ' + words[1][:30] if len(words) > 1 else ''))
                references += re.findall(r'(?i)\bREFERENCES\s+' + SQL_NAME, part)
            summary = 'SQL 테이블 정의' + (' · 컬럼 ' + str(len(columns)) + '개: ' + ', '.join(columns) if columns else '')
            facts.resource('database-table', name.lower(), name, line, 'declares', clip(summary, 600),
                           columns=[c.split()[0] for c in columns][:120], references=sorted({sql_name(r).lower() for r in references}))
        elif kind in ('VIEW',):
            facts.resource('database-view', name.lower(), name, line, 'declares', 'SQL 뷰 정의')
        elif kind in ('FUNCTION', 'PROCEDURE', 'TRIGGER'):
            facts.symbol(name, 'function', 'sql-' + kind.lower(), line, clip(match.group(0)), leading_comment(lines, line), None, True)
        elif kind == 'TYPE':
            facts.symbol(name, 'class', 'sql-type', line, clip(match.group(0)), '', None, True)
    for match in SQL_ALTER.finditer(clean):
        name = sql_name(match[1])
        detail = match[2].upper() + (' ' + re.sub(r'[`"\[\]]', '', match[3]) if match[3] else '')
        facts.resource('database-table', name.lower(), name, li(match.start()), 'alters', 'ALTER TABLE ' + clip(detail, 80), altered=detail)
    for match in re.finditer(r'(?i)\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+' + SQL_NAME, clean):
        facts.resource('table-ref', sql_name(match[1]).lower(), sql_name(match[1]), li(match.start()), 'writes', '')
    if MIGRATION_PATH.search(relative):
        name = relative.rsplit('/', 1)[-1]
        version = re.match(r'(?i)V(\d+(?:[._]\d+)*)__|(\d{8,})', name)
        facts.resource('migration', relative, name, 1, 'migrates', 'DB 마이그레이션' + (' · 버전 ' + (version[1] or version[2]) if version else ''),
                       version=(version[1] or version[2]) if version else '')
    return True


def extract_shell(text, language, relative, facts, li, lines):
    if language == 'powershell':
        pattern = r'(?im)^\s*function\s+([\w-]+)\s*(\([^)]*\))?'
    elif language == 'batch':
        pattern = r'(?m)^:([A-Za-z_][\w-]*)\s*$'
    else:
        pattern = r'(?m)^\s*(?:function\s+([\w:-]+)\s*(?:\(\s*\))?|([\w:-]+)\s*\(\s*\))\s*\{?'
    for match in re.finditer(pattern, text):
        name = match[1] or (match[2] if match.lastindex and match.lastindex >= 2 else '')
        if name and name not in ('if', 'then', 'while', 'for'):
            line = li(match.start())
            facts.symbol(name, 'function', 'function', line, match.group(0).strip().rstrip('{').strip(), leading_comment(lines, line), None, True)
    if language == 'powershell':
        for match in re.finditer(r'''(?im)^\s*(?:\.|&)\s+["']?(?:\$PSScriptRoot[\\/])?([\w./\\-]+\.ps1)''', text):
            facts.imports.append(('rel', match[1].replace('\\', '/'), li(match.start()), [], 0))
    else:
        for match in re.finditer(r'''(?m)^\s*(?:source|\.)\s+["']?(?:\$\(dirname[^)]*\)/|\$\{?\w+\}?/)?([\w./-]+\.(?:sh|bash))''', text):
            facts.imports.append(('rel', match[1], li(match.start()), [], 0))
    return True


# -------------------------------------------------------------------------------------------------------------- light YAML

class YamlMap(dict):
    __slots__ = ('lines',)

    def __init__(self):
        super().__init__()
        self.lines = {}


def yaml_scalar(value):
    value = value.strip()
    if value.startswith('[') and value.endswith(']'):
        return [yaml_scalar(v) for v in split_top(value[1:-1].replace('[', '(').replace(']', ')')) if v.strip()]
    if len(value) >= 2 and value[0] == value[-1] and value[0] in '"\'':
        return value[1:-1]
    return value


def yaml_load(text):
    """Small indentation-based YAML reader for keys and short scalars (no anchors, no flow maps)."""
    documents, tokens, block = [], [], None
    for number, raw in enumerate(text.split('\n'), 1):
        stripped = raw.strip()
        if raw.startswith('---') or raw.startswith('...'):
            documents.append(tokens); tokens = []; block = None
            continue
        indent = len(raw) - len(raw.lstrip(' '))
        if block is not None:
            if not stripped or indent > block:
                continue
            block = None
        if not stripped or stripped.startswith('#'):
            continue
        content = re.sub(r'''\s+#(?=(?:[^'"]|'[^']*'|"[^"]*")*$).*$''', '', stripped)
        if re.search(r'(?::|^-)\s*[|>][+-]?\d*$', content):
            block = indent
            content = re.sub(r'[|>][+-]?\d*$', '', content).rstrip()
        tokens.append([indent, content, number])
    documents.append(tokens)
    parsed = []
    for tokens in documents:
        if tokens:
            try:
                value, _ = yaml_block(tokens, 0, tokens[0][0])
            except RecursionError:
                value = None
            parsed.append(value)
    return parsed


YAML_KEY = re.compile(r'''^("[^"]*"|'[^']*'|[^\s'"\[{#&*!|>%@`-][^:#]*?|-[^\s:][^:#]*?)\s*:(?:\s+(.*)|$)''')


def yaml_block(tokens, index, indent):
    if tokens[index][1].startswith('- ') or tokens[index][1] == '-':
        return yaml_list(tokens, index, indent)
    return yaml_map(tokens, index, indent)


def yaml_map(tokens, index, indent):
    result = YamlMap()
    while index < len(tokens) and tokens[index][0] == indent and not (tokens[index][1].startswith('- ') or tokens[index][1] == '-'):
        match = YAML_KEY.match(tokens[index][1])
        if not match:
            index += 1
            continue
        key = match[1].strip('"\'')
        rest = (match[2] or '').strip()
        result.lines[key] = tokens[index][2]
        index += 1
        if rest:
            result[key] = yaml_scalar(rest)
        elif index < len(tokens) and tokens[index][0] > indent:
            result[key], index = yaml_block(tokens, index, tokens[index][0])
        elif index < len(tokens) and tokens[index][0] == indent and tokens[index][1].startswith('-'):
            result[key], index = yaml_list(tokens, index, indent)
        else:
            result[key] = None
    return result, index


def yaml_list(tokens, index, indent):
    result = []
    while index < len(tokens) and tokens[index][0] == indent and (tokens[index][1].startswith('- ') or tokens[index][1] == '-'):
        rest = tokens[index][1][1:].strip()
        if not rest:
            index += 1
            if index < len(tokens) and tokens[index][0] > indent:
                item, index = yaml_block(tokens, index, tokens[index][0])
            else:
                item = None
        elif YAML_KEY.match(rest) and not rest.startswith(('"', "'")) or re.match(r'''^("[^"]*"|'[^']*')\s*:''', rest):
            offset = indent + (len(tokens[index][1]) - len(rest))
            tokens[index] = [offset, rest, tokens[index][2]]
            item, index = yaml_map(tokens, index, offset)
        else:
            item = yaml_scalar(rest)
            index += 1
        result.append(item)
    return result, index


def walk_keys(value, prefix='', depth=0, limit=4):
    if isinstance(value, dict) and depth < limit:
        for key, child in value.items():
            if not isinstance(key, str):
                continue
            path = prefix + '.' + key if prefix else key
            yield path, (value.lines.get(key, 1) if isinstance(value, YamlMap) else 1), depth
            yield from walk_keys(child, path, depth + 1, limit)


def line_of(mapping, key, default=1):
    return mapping.lines.get(key, default) if isinstance(mapping, YamlMap) else default


def as_text(value):
    if isinstance(value, (str, int, float)):
        return str(value)
    return ''


def env_names_from(value, facts, line, via):
    if isinstance(value, dict):
        for key in value:
            add_env(facts, str(key), line_of(value, key, line), via)
    elif isinstance(value, list):
        for item in value:
            if isinstance(item, str):
                add_env(facts, item.split('=', 1)[0].strip(), line, via)


def extract_config_keys(data, relative, facts, nested, limit=150):
    count = 0
    name = relative.rsplit('/', 1)[-1]
    for key, line, depth in walk_keys(data, limit=4 if nested else 1):
        if count >= limit:
            facts.partial = True
            break
        if SECRET_KEY.search(key.split('.')[-1]) or len(key) > 200:
            continue
        facts.resource('configuration', relative + ':' + key, name + ' · ' + key, line, 'configures', '설정 키 이름만 저장 · 값은 복사하지 않음')
        count += 1


def is_config_file(relative):
    name = relative.rsplit('/', 1)[-1]
    return bool(CONFIG_NAME.search(name.rsplit('.', 1)[0]) or CONFIG_DIR.search(relative) or name.startswith('.') and name.endswith(('rc', 'rc.json', 'rc.yml', 'rc.yaml')))


def extract_yaml(text, relative, facts, li, lines):
    name = relative.rsplit('/', 1)[-1].casefold()
    try:
        documents = yaml_load(text)
    except Exception:
        documents = []
        facts.partial = True
    if CI_PATH.search(relative):
        extract_ci(documents, relative, facts)
        return True
    if COMPOSE_NAME.match(name):
        extract_compose(documents, relative, facts)
        return True
    handled = False
    for document in documents:
        if not isinstance(document, dict):
            continue
        if 'apiVersion' in document and 'kind' in document:
            handled = True
            metadata = document.get('metadata') if isinstance(document.get('metadata'), dict) else {}
            label = as_text(document.get('kind')) + '/' + (as_text(metadata.get('name')) or '?')
            facts.resource('k8s', relative + ':' + label, label, line_of(document, 'kind'), 'declares', '쿠버네티스 매니페스트 · ' + as_text(document.get('apiVersion')))
            for image in re.findall(r'(?m)^\s*-?\s*image:\s*["\']?([^\s"\'#]+)', text):
                facts.resource('container-image', image, image, 1, 'runs', '쿠버네티스 컨테이너 이미지')
        if 'openapi' in document or 'swagger' in document:
            handled = True
            extract_openapi(document, facts)
    if handled:
        return True
    if name in ('pnpm-workspace.yaml',):
        return True
    if is_config_file(relative) or name.startswith('application') or name in ('environment.yml',):
        for document in documents:
            extract_config_keys(document, relative, facts, nested=True)
    return True


def extract_openapi(document, facts):
    paths = document.get('paths') if isinstance(document.get('paths'), dict) else {}
    base = ''
    for path, item in paths.items():
        methods = [m for m in (item or {}) if isinstance(item, dict) and m.lower() in ROUTE_VERBS] if isinstance(item, dict) else []
        for method in methods or ['ANY']:
            add_route(facts, method, base + path, line_of(paths, path), 'OpenAPI 명세')


def extract_ci(documents, relative, facts):
    for document in documents:
        if not isinstance(document, dict):
            continue
        if '.github/workflows/' in relative.casefold():
            name = as_text(document.get('name')) or relative.rsplit('/', 1)[-1]
            triggers = document.get('on', document.get(True))
            trigger = ', '.join(triggers) if isinstance(triggers, (list, dict)) else as_text(triggers)
            facts.resource('ci-workflow', relative, name, 1, 'runs', 'GitHub Actions' + (' · 트리거 ' + clip(trigger, 120) if trigger else ''))
            jobs = document.get('jobs') if isinstance(document.get('jobs'), dict) else {}
            for job, body in jobs.items():
                steps = body.get('steps') if isinstance(body, dict) and isinstance(body.get('steps'), list) else []
                runs_on = as_text(body.get('runs-on')) if isinstance(body, dict) else ''
                facts.resource('ci-job', relative + ':' + job, name + ' · ' + job, line_of(jobs, job), 'runs',
                               'CI 작업 · 단계 ' + str(len(steps)) + '개' + (' · ' + runs_on if runs_on else ''))
                for step in steps:
                    if isinstance(step, dict) and isinstance(step.get('uses'), str):
                        action = step['uses'].split('@')[0]
                        facts.resource('ci-action', action, action, line_of(jobs, job), 'uses', 'CI에서 사용하는 액션')
                    if isinstance(step, dict) and isinstance(step.get('env'), dict):
                        env_names_from(step['env'], facts, line_of(jobs, job), 'CI 단계')
                if isinstance(body, dict) and isinstance(body.get('env'), dict):
                    env_names_from(body['env'], facts, line_of(jobs, job), 'CI 작업')
            if isinstance(document.get('env'), dict):
                env_names_from(document['env'], facts, line_of(document, 'env'), 'CI 워크플로')
        else:
            reserved = {'stages', 'variables', 'default', 'include', 'workflow', 'image', 'services', 'before_script', 'after_script', 'cache', 'pipelines', 'trigger', 'pool', 'steps', 'jobs', 'version', 'orbs', 'workflows', 'executors', 'definitions', 'options'}
            facts.resource('ci-workflow', relative, relative.rsplit('/', 1)[-1], 1, 'runs', 'CI 파이프라인')
            for job in document:
                if isinstance(job, str) and job not in reserved and not job.startswith('.') and isinstance(document[job], dict):
                    facts.resource('ci-job', relative + ':' + job, job, line_of(document, job), 'runs', 'CI 작업')
            if isinstance(document.get('variables'), dict):
                env_names_from(document['variables'], facts, line_of(document, 'variables'), 'CI 변수')


def extract_compose(documents, relative, facts):
    for document in documents:
        if not isinstance(document, dict) or not isinstance(document.get('services'), dict):
            continue
        services = document['services']
        for service, body in services.items():
            line = line_of(services, service)
            body = body if isinstance(body, dict) else {}
            image = as_text(body.get('image'))
            build = body.get('build')
            build_text = as_text(build) or (as_text(build.get('context')) if isinstance(build, dict) else '')
            ports = body.get('ports') if isinstance(body.get('ports'), list) else []
            depends = body.get('depends_on')
            depends = list(depends) if isinstance(depends, (list, dict)) else []
            summary = '컨테이너 서비스' + (' · 이미지 ' + image if image else '') + (' · 빌드 ' + build_text if build_text else '') + \
                      (' · 포트 ' + ', '.join(as_text(p) for p in ports[:6]) if ports else '') + (' · 의존 ' + ', '.join(map(str, depends)) if depends else '')
            facts.resource('container-service', 'compose:' + str(service), str(service), line, 'runs', clip(summary, 400),
                           image=image, dependsOn=[str(d) for d in depends][:20])
            if image:
                facts.resource('container-image', image, image, line, 'runs', 'compose 서비스 ' + str(service) + '의 이미지')
            for port in ports[:20]:
                text = as_text(port)
                if text:
                    facts.resource('port', text, text, line, 'exposes', 'compose 서비스 ' + str(service) + ' 포트 매핑')
            if 'environment' in body:
                env_names_from(body['environment'], facts, line, 'compose ' + str(service))
        for volume in (document.get('volumes') or {}) if isinstance(document.get('volumes'), dict) else {}:
            facts.resource('cloud-resource', 'volume:' + str(volume), 'volume ' + str(volume), line_of(document['volumes'], volume), 'declares', 'compose 볼륨')


# --------------------------------------------------------------------------------------------- manifests and other configs

def add_dependency(facts, name, line, source, scope=''):
    name = name.strip()
    if not name or len(name) > 214 or not re.fullmatch(r'[@\w.\-/:+\[\]]+', name):
        return
    facts.resource('dependency', name.lower() if ':' not in name else name, name, line, 'declares',
                   source + (' · ' + scope if scope else '') + '에 선언된 패키지', scope=scope)


def json_loads_relaxed(text):
    try:
        return json.loads(text)
    except ValueError:
        stripped = re.sub(r'(?m)^\s*//[^\n]*$', '', text)
        stripped = re.sub(r'/\*[\s\S]*?\*/', '', stripped)
        stripped = re.sub(r',(\s*[}\]])', r'\1', stripped)
        return json.loads(stripped)


def extract_json(text, relative, facts, li, lines):
    name = relative.rsplit('/', 1)[-1].casefold()
    try:
        data = json_loads_relaxed(text)
    except (ValueError, RecursionError):
        facts.partial = True
        return False
    if not isinstance(data, dict):
        return True
    def key_line(key):
        match = re.search(r'"' + re.escape(key) + r'"\s*:', text)
        return li(match.start()) if match else 1
    if name == 'package.json':
        facts.description = clip(as_text(data.get('description')), 220)
        for scope in ('dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'):
            for dep in (data.get(scope) or {}) if isinstance(data.get(scope), dict) else {}:
                add_dependency(facts, dep, key_line(dep), 'package.json', scope)
        scripts = data.get('scripts') if isinstance(data.get('scripts'), dict) else {}
        for script, command in scripts.items():
            facts.resource('task', relative + ':' + script, 'npm run ' + script, key_line(script), 'runs', safe_command(command))
        entries = []
        if isinstance(data.get('main'), str):
            entries.append(data['main'])
        if isinstance(data.get('bin'), str):
            entries.append(data['bin'])
        elif isinstance(data.get('bin'), dict):
            entries += [v for v in data['bin'].values() if isinstance(v, str)]
        for script in ('start', 'dev', 'serve'):
            command = scripts.get(script)
            if isinstance(command, str):
                entries += re.findall(r'(?:node|tsx|ts-node|bun|deno run|python3?|electron)\s+(?:-\S+\s+)*([\w./-]+\.(?:m?js|cjs|ts|py))', command)
        facts.entry_targets = entries
        for key in data:
            if not SECRET_KEY.search(key):
                facts.resource('configuration', relative + ':' + key, relative.rsplit('/', 1)[-1] + ' · ' + key, key_line(key), 'configures', '설정 키 이름만 저장 · 값은 복사하지 않음')
        return True
    if name == 'composer.json':
        for scope in ('require', 'require-dev'):
            for dep in (data.get(scope) or {}) if isinstance(data.get(scope), dict) else {}:
                if dep != 'php' and not dep.startswith('ext-'):
                    add_dependency(facts, dep, key_line(dep), 'composer.json', scope)
        return True
    if name in ('tsconfig.json', 'jsconfig.json') or name.startswith('tsconfig.'):
        options = data.get('compilerOptions') if isinstance(data.get('compilerOptions'), dict) else {}
        facts.aliases = {'baseUrl': options.get('baseUrl') if isinstance(options.get('baseUrl'), str) else '',
                         'paths': options.get('paths') if isinstance(options.get('paths'), dict) else {}}
    if 'openapi' in data or 'swagger' in data:
        extract_openapi(data, facts)
        return True
    if name.startswith('appsettings') or is_config_file(relative):
        extract_config_keys(data, relative, facts, nested=True)
        return True
    if len(data) <= 60:
        for key in data:
            if not SECRET_KEY.search(key):
                facts.resource('configuration', relative + ':' + key, relative.rsplit('/', 1)[-1] + ' · ' + key, key_line(key), 'configures', '설정 키 이름만 저장 · 값은 복사하지 않음')
    else:
        facts.partial = True
    return True


def extract_toml(text, relative, facts, li, lines):
    name = relative.rsplit('/', 1)[-1].casefold()
    data = None
    if tomllib:
        try:
            data = tomllib.loads(text)
        except (ValueError, TypeError):
            data = None
    def key_line(key):
        match = re.search(r'(?m)^\s*["\']?' + re.escape(key) + r'["\']?\s*=', text)
        return li(match.start()) if match else 1
    if data is not None and name == 'pyproject.toml':
        project = data.get('project') if isinstance(data.get('project'), dict) else {}
        facts.description = clip(as_text(project.get('description')), 220)
        for spec in project.get('dependencies') or []:
            dep = re.split(r'[\s<>=!~;\[(]', str(spec), 1)[0]
            add_dependency(facts, dep, key_line('dependencies'), 'pyproject.toml', 'dependencies')
        for group, specs in (project.get('optional-dependencies') or {}).items():
            for spec in specs or []:
                add_dependency(facts, re.split(r'[\s<>=!~;\[(]', str(spec), 1)[0], key_line(group), 'pyproject.toml', 'optional:' + group)
        poetry = ((data.get('tool') or {}).get('poetry') or {}) if isinstance(data.get('tool'), dict) else {}
        for scope in ('dependencies', 'dev-dependencies'):
            for dep in poetry.get(scope) or {}:
                if dep != 'python':
                    add_dependency(facts, dep, key_line(dep), 'pyproject.toml', 'poetry ' + scope)
        for script in (project.get('scripts') or {}):
            facts.resource('task', relative + ':' + script, script, key_line(script), 'runs', 'pyproject 콘솔 스크립트')
        for key in data.get('tool') or {}:
            facts.resource('configuration', relative + ':tool.' + key, 'pyproject.toml · tool.' + key, 1, 'configures', '도구 설정 섹션')
        return True
    if data is not None and name == 'cargo.toml':
        for scope in ('dependencies', 'dev-dependencies', 'build-dependencies'):
            for dep in data.get(scope) or {}:
                add_dependency(facts, dep, key_line(dep), 'Cargo.toml', scope)
        return True
    if data is not None and name == 'pipfile':
        for scope in ('packages', 'dev-packages'):
            for dep in data.get(scope) or {}:
                add_dependency(facts, dep, key_line(dep), 'Pipfile', scope)
        return True
    if data is not None and name == 'libs.versions.toml':
        for alias, spec in (data.get('libraries') or {}).items():
            module = spec.get('module') if isinstance(spec, dict) else (spec.rsplit(':', 1)[0] if isinstance(spec, str) else '')
            if isinstance(spec, dict) and not module and spec.get('group'):
                module = spec['group'] + ':' + spec.get('name', '')
            if module:
                add_dependency(facts, module, key_line(alias), 'Gradle 버전 카탈로그', alias)
        return True
    if data is not None:
        extract_config_keys(data, relative, facts, nested=is_config_file(relative) or name in ('netlify.toml', 'wrangler.toml', 'fly.toml'))
        if name == 'wrangler.toml':
            for key in ('kv_namespaces', 'd1_databases', 'r2_buckets', 'durable_objects', 'queues'):
                if key in data:
                    facts.resource('cloud-resource', 'wrangler:' + key, 'Cloudflare ' + key, key_line(key), 'declares', 'wrangler 바인딩')
    else:
        for match in re.finditer(r'(?m)^\s*\[([^\]]+)\]', text):
            facts.resource('configuration', relative + ':' + match[1], relative.rsplit('/', 1)[-1] + ' · [' + match[1] + ']', li(match.start()), 'configures', 'TOML 섹션')
    return True


def extract_properties(text, relative, facts, li, lines, language):
    section = ''
    count = 0
    for match in re.finditer(r'(?m)^[ \t]*(?:\[([^\]\n]+)\]|([A-Za-z_][\w.\-\[\]]*)\s*[=:])', text):
        if match[1]:
            section = match[1].strip()
            continue
        key = (section + '.' if section and language == 'ini' else '') + match[2]
        if SECRET_KEY.search(key.split('.')[-1]):
            continue
        if count >= 300:
            facts.partial = True
            break
        facts.resource('configuration', relative + ':' + key, relative.rsplit('/', 1)[-1] + ' · ' + key, li(match.start()), 'configures', '설정 키 이름만 저장 · 값은 복사하지 않음')
        count += 1
    return True


def extract_requirements(text, relative, facts, li, lines):
    for number, line in enumerate(lines, 1):
        line = line.split('#', 1)[0].strip()
        if not line or line.startswith('-'):
            continue
        dep = re.split(r'[\s<>=!~;\[(@]', line, 1)[0]
        add_dependency(facts, dep, number, relative.rsplit('/', 1)[-1])
    return True


def extract_gradle(text, relative, facts, li, lines):
    clean, _ = scan_c_like(text, 'gradle')
    for match in re.finditer(r'''(?m)^\s*(implementation|api|compileOnly|runtimeOnly|testImplementation|testRuntimeOnly|testCompileOnly|annotationProcessor|developmentOnly|kapt|ksp|classpath|compile|testCompile)\s*\(?\s*(?:platform\(\s*)?['"]([^'":]+):([^'":]+)(?::[^'"]*)?['"]''', clean):
        add_dependency(facts, match[2] + ':' + match[3], li(match.start()), 'Gradle', match[1])
    for match in re.finditer(r'''(?m)^\s*(implementation|api|testImplementation|runtimeOnly|compileOnly)\s*\(?\s*(libs\.[\w.]+)''', clean):
        add_dependency(facts, match[2], li(match.start()), 'Gradle 카탈로그', match[1])
    for match in re.finditer(r'''(?m)^\s*id\s*\(?\s*['"]([\w.\-]+)['"]''', clean):
        add_dependency(facts, 'plugin:' + match[1], li(match.start()), 'Gradle 플러그인')
    for match in re.finditer(r'''(?m)^\s*include\s*\(?\s*((?:['"][:\w\-]+['"]\s*,?\s*)+)''', clean):
        for module in re.findall(r'''['"]([:\w\-]+)['"]''', match[1]):
            facts.resource('configuration', relative + ':include' + module, 'Gradle 모듈 ' + module, li(match.start()), 'configures', 'settings.gradle 하위 프로젝트')
    for match in re.finditer(r'''(?m)^\s*(?:tasks\.register|task)\s*\(?\s*['"]?(\w+)['"]?''', clean):
        facts.resource('task', relative + ':' + match[1], 'gradle ' + match[1], li(match.start()), 'runs', 'Gradle 태스크')
    if re.search(r'''mainClass|mainClassName|org\.springframework\.boot''', clean):
        facts.entry = True
    return True


def extract_xml(text, relative, facts, li, lines):
    name = relative.rsplit('/', 1)[-1].casefold()
    if name == 'pom.xml':
        for match in re.finditer(r'<dependency>\s*([\s\S]*?)</dependency>', text):
            group = re.search(r'<groupId>\s*([^<\s]+)', match[1])
            artifact = re.search(r'<artifactId>\s*([^<\s]+)', match[1])
            scope = re.search(r'<scope>\s*([^<\s]+)', match[1])
            if artifact:
                add_dependency(facts, (group[1] + ':' if group else '') + artifact[1], li(match.start()), 'pom.xml', scope[1] if scope else '')
        for match in re.finditer(r'<module>\s*([^<\s]+)', text):
            facts.resource('configuration', relative + ':module:' + match[1], 'Maven 모듈 ' + match[1], li(match.start()), 'configures', 'pom.xml 모듈')
        return True
    if name.endswith('.csproj') or name.endswith('.fsproj'):
        for match in re.finditer(r'''<PackageReference\s+Include=["']([^"']+)["']''', text):
            add_dependency(facts, match[1], li(match.start()), name)
        if re.search(r'<OutputType>\s*Exe', text) or 'Microsoft.NET.Sdk.Web' in text:
            facts.entry = True
        return True
    mapper = re.search(r'''<mapper\s+namespace=["']([\w.]+)["']''', text)
    if mapper:
        facts.package = mapper[1]
        for match in re.finditer(r'''<(select|insert|update|delete)\s+id=["'](\w+)["']''', text):
            line = li(match.start())
            facts.symbol(match[2], 'function', 'sql-' + match[1], line, match[1] + ' ' + match[2], '', None, True)
        return True
    for match in re.finditer(r'''<(?:bean|component)\b[^>]*\bclass=["']([\w.$]+)["']''', text):
        facts.resource('configuration', relative + ':bean:' + match[1], 'bean ' + match[1], li(match.start()), 'configures', 'XML 빈 정의')
    return True


def extract_dockerfile(text, relative, facts, li, lines):
    stage = ''
    joined = re.sub(r'\\\n', ' \n', text)
    for match in re.finditer(r'(?im)^\s*(FROM|EXPOSE|ENV|ARG|CMD|ENTRYPOINT|COPY|WORKDIR|HEALTHCHECK|USER)\s+([^\n]*)', joined):
        instruction, value = match[1].upper(), match[2].strip()
        line = li(match.start())
        if instruction == 'FROM':
            parts = value.split()
            image = next((p for p in parts if not p.startswith('--')), '')
            stage = parts[parts.index('AS') + 1] if 'AS' in parts else (parts[parts.index('as') + 1] if 'as' in parts else '')
            if image and not image.startswith('$'):
                facts.resource('container-image', image, image, line, 'builds-from', 'Dockerfile 기반 이미지' + (' · 단계 ' + stage if stage else ''))
            facts.symbol(stage or image, 'class', 'docker-stage', line, 'FROM ' + clip(value, 120), '', None, True)
        elif instruction == 'EXPOSE':
            for port in value.split():
                facts.resource('port', port, port, line, 'exposes', 'Dockerfile EXPOSE')
        elif instruction in ('ENV', 'ARG'):
            names = re.findall(r'(?:^|\s)([A-Za-z_][A-Za-z0-9_]*)(?==|\s|$)', value) if '=' in value else value.split()[:1]
            for name in names:
                add_env(facts, name.split('=')[0], line, 'Dockerfile ' + instruction)
        elif instruction in ('CMD', 'ENTRYPOINT'):
            command = value
            if command.startswith('['):
                try:
                    command = ' '.join(json.loads(command))
                except ValueError:
                    pass
            facts.resource('entrypoint', relative + ':' + instruction, relative.rsplit('/', 1)[-1] + ' ' + instruction, line, 'runs', safe_command(command))
            facts.entry_targets = getattr(facts, 'entry_targets', []) + re.findall(r'([\w./-]+\.(?:m?js|py|jar|sh|ts))', command)
    return True


def extract_makefile(text, relative, facts, li, lines):
    for match in re.finditer(r'(?m)^([A-Za-z0-9][\w.\-/]*)\s*:(?![=])', text):
        if match[1] not in ('.PHONY',) and not match[1].startswith('.'):
            facts.resource('task', relative + ':' + match[1], 'make ' + match[1], li(match.start()), 'runs', 'Makefile 타깃')
    return True


def extract_gomod(text, relative, facts, li, lines):
    module = re.search(r'(?m)^module\s+(\S+)', text)
    facts.package = module[1] if module else ''
    for match in re.finditer(r'(?m)^\s*(?:require\s+)?([\w.\-]+\.[\w.\-]+/[\w.\-/]+)\s+v[\w.\-+]+', text):
        add_dependency(facts, match[1], li(match.start()), 'go.mod', 'indirect' if '// indirect' in text[match.end():match.end() + 20] else '')
    return True


def extract_terraform(text, relative, facts, li, lines):
    for match in re.finditer(r'(?m)^\s*(resource|data|module|variable|output|provider)\s+"([^"]+)"(?:\s+"([^"]+)")?', text):
        kind = match[1]
        label = ' '.join(p for p in (kind, match[2], match[3]) if p)
        if kind == 'variable':
            facts.resource('config-ref', 'tfvar:' + match[2], 'var.' + match[2], li(match.start()), 'declares', 'Terraform 변수(이름만)')
        elif kind == 'provider':
            add_dependency(facts, 'terraform-provider:' + match[2], li(match.start()), 'Terraform')
        else:
            facts.resource('cloud-resource', relative + ':' + label, label, li(match.start()), 'declares', 'Terraform ' + kind)
    return True


def extract_prisma(text, relative, facts, li, lines):
    for match in re.finditer(r'(?m)^\s*(model|enum|view)\s+(\w+)\s*\{([^}]*)\}', text):
        line = li(match.start())
        fields = re.findall(r'(?m)^\s*(\w+)\s+\w', match[3])
        mapped = re.search(r'@@map\(\s*"([^"]+)"', match[3])
        if match[1] in ('model', 'view'):
            name = mapped[1] if mapped else match[2]
            facts.resource('database-table', name.lower(), name, line, 'declares', 'Prisma 모델 ' + match[2] + ' · 필드: ' + clip(', '.join(fields), 400),
                           columns=fields[:120])
        facts.symbol(match[2], 'class', 'prisma-' + match[1], line, match[1] + ' ' + match[2], '', None, True)
    for match in re.finditer(r'''(?m)^\s*url\s*=\s*env\(\s*"([A-Z_][A-Z0-9_]*)"''', text):
        add_env(facts, match[1], li(match.start()), 'Prisma datasource')
    return True


def form_action(tag):
    """Path of a form action, including Thymeleaf @{/path/{id}(id=${...})} link expressions."""
    value = re.search(r'''\b(?:th:)?action=(?:"([^"]*)"|'([^']*)')''', tag, re.I)
    if not value:
        return ''
    value = value[1] if value[1] is not None else value[2]
    if value.startswith('@{') and value.endswith('}'):
        value = re.sub(r'\([^()]*\)$', '', value[2:-1])
    return value if value.startswith('/') else ''


def extract_html(text, relative, facts, li, lines):
    for match in re.finditer(r'''<(?:script|link|img|source)\b[^>]*\b(?:src|href)=["']([^"'#?]+)''', text, re.I):
        target = re.sub(r'^@\{|\}$', '', match[1])
        if re.match(r'(?i)(https?:)?//', target) or target.startswith(('data:', 'mailto:', '{', '$', '@')):
            continue
        facts.imports.append(('web', target, li(match.start()), [], 0))
    for match in re.finditer(r'''<form\b[^>]*>''', text, re.I):
        action = form_action(match.group())
        method = re.search(r'''\b(?:th:)?method=["'](\w+)["']''', match.group(), re.I)
        if action:
            add_api_call(facts, method[1] if method else 'GET', action, li(match.start()), 'HTML form')
    for match in re.finditer(r'''\bhx-(get|post|put|patch|delete)=["'](/[^"'}\s(]*)''', text, re.I):
        add_api_call(facts, match[1], match[2], li(match.start()), 'htmx')
    for match in re.finditer(r'<h([12])[^>]*>([^<]{2,120})</h\1>', text, re.I):
        facts.outline.append(clip(match[2], 80))
        if len(facts.outline) >= 8:
            break
    if re.search(r'<script\b[^>]*>(?![\s]*</script>)', text, re.I):
        script = re.sub(r'(?is)(?:^|</script>).*?(?:<script\b[^>]*>|$)', lambda m: re.sub(r'[^\n]', ' ', m.group()), text)
        for match in JS_FETCH.finditer(script):
            add_api_call(facts, 'GET', match[2], li(match.start()), 'fetch')
    if 'th:' in text or 'xmlns:th' in text:
        facts.package = 'thymeleaf'
    return True


def extract_markdown(text, relative, facts, li, lines):
    in_code = False
    for line in lines:
        if line.startswith('```'):
            in_code = not in_code
        elif not in_code and re.match(r'#{1,3}\s', line):
            facts.outline.append(clip(re.sub(r'^#+\s*', '', line), 80))
            if len(facts.outline) >= 12:
                break
    return True


def extract_groovy(text, relative, facts, li, lines):
    for match in re.finditer(r'''\bstage\s*\(\s*['"]([^'"]+)['"]''', text):
        facts.resource('ci-job', relative + ':' + match[1], 'stage ' + match[1], li(match.start()), 'runs', 'Jenkins 단계')
    if relative.casefold().endswith('jenkinsfile'):
        facts.resource('ci-workflow', relative, relative.rsplit('/', 1)[-1], 1, 'runs', 'Jenkins 파이프라인')
    return True


def extract_file(relative, text, language, facts, role='source'):
    lines = text.split('\n')
    li = LineIndex(text)
    facts.description = file_description(text, language, lines)
    name = relative.rsplit('/', 1)[-1].casefold()
    parsed = True
    if language == 'python':
        parsed = extract_python(text, relative, facts, li, lines)
    elif language in ('javascript', 'typescript'):
        parsed = extract_script(text, language, relative, facts, li, lines)
    elif language in ('vue', 'svelte'):
        parsed = extract_component(text, language, relative, facts, li, lines)
    elif language in ('java', 'kotlin', 'csharp'):
        parsed = extract_jvm(text, language, relative, facts, li, lines)
    elif language == 'go':
        parsed = extract_go(text, relative, facts, li, lines)
    elif language == 'php':
        parsed = extract_php(text, relative, facts, li, lines)
    elif language == 'ruby' and name not in ('gemfile',):
        parsed = extract_ruby(text, relative, facts, li, lines)
    elif language == 'rust':
        parsed = extract_rust(text, relative, facts, li, lines)
    elif language == 'sql':
        parsed = extract_sql(text, relative, facts, li, lines)
    elif language in ('shell', 'powershell', 'batch'):
        parsed = extract_shell(text, language, relative, facts, li, lines)
    elif language == 'yaml':
        parsed = extract_yaml(text, relative, facts, li, lines)
    elif language == 'json':
        parsed = extract_json(text, relative, facts, li, lines)
    elif language == 'toml':
        parsed = extract_toml(text, relative, facts, li, lines)
    elif language in ('properties', 'ini'):
        parsed = extract_properties(text, relative, facts, li, lines, language)
    elif language == 'xml':
        parsed = extract_xml(text, relative, facts, li, lines)
    elif language == 'gradle' or name in ('build.gradle.kts', 'settings.gradle.kts'):
        parsed = extract_gradle(text, relative, facts, li, lines)
    elif language == 'dockerfile':
        parsed = extract_dockerfile(text, relative, facts, li, lines)
    elif language == 'makefile':
        parsed = extract_makefile(text, relative, facts, li, lines)
    elif language == 'gomod':
        parsed = extract_gomod(text, relative, facts, li, lines)
    elif language == 'terraform':
        parsed = extract_terraform(text, relative, facts, li, lines)
    elif language == 'prisma':
        parsed = extract_prisma(text, relative, facts, li, lines)
    elif language == 'html':
        parsed = extract_html(text, relative, facts, li, lines)
    elif language == 'markdown':
        parsed = extract_markdown(text, relative, facts, li, lines)
    elif language == 'groovy':
        parsed = extract_groovy(text, relative, facts, li, lines)
    elif language == 'text' and name.startswith('requirements'):
        parsed = extract_requirements(text, relative, facts, li, lines)
    elif name == 'gemfile':
        for match in re.finditer(r'''(?m)^\s*gem\s+['"]([^'"]+)['"]''', text):
            add_dependency(facts, match[1], li(match.start()), 'Gemfile')
    else:
        parsed = False
    if language == 'kotlin' and name.endswith('.gradle.kts'):
        extract_gradle(text, relative, facts, li, lines)
    if name == 'procfile':
        for match in re.finditer(r'(?m)^([\w-]+):\s*(.+)$', text):
            facts.resource('entrypoint', relative + ':' + match[1], 'Procfile ' + match[1], li(match.start()), 'runs', safe_command(match[2]))
    scan_common(text, language, facts, li, relative)
    facts.tests = facts.tests or count_tests(text, language)
    if role == 'test':
        # routes in tests are mocks or fixtures, not the project's API
        facts.resources = [r for r in facts.resources if r[0] not in ('api', 'page', 'api-call')]
        facts.entry = False
    return parsed, len(lines)


# ----------------------------------------------------------------------------------------------------------------- analyse

def analyze(root, project, max_files=MAX_FILES, max_nodes=MAX_NODES, max_edges=MAX_EDGES, max_resources=MAX_RESOURCES):
    started = time.monotonic()
    root = root.resolve(strict=True)
    if not root.is_dir():
        raise ValueError('분석할 프로젝트 폴더를 선택하세요.')
    ignore = GitIgnore()
    candidates, excluded, excluded_dirs, dir_totals = [], Counter(), [], Counter()
    walked, walk_truncated = 0, False
    for directory, dirs, names in os.walk(root, followlinks=False):
        base = Path(directory)
        relative_dir = base.relative_to(root).as_posix()
        relative_dir = '' if relative_dir == '.' else relative_dir
        ignore.load(base, relative_dir)
        keep = []
        for name in sorted(dirs):
            path = base / name
            relative = relative_dir + '/' + name if relative_dir else name
            reason = None
            if name.casefold() in SECRET_DIRS:
                excluded['secret-excluded'] += 1
                continue
            if name.casefold() in EXCLUDE:
                reason = 'excluded-directory'
            elif path.is_symlink() or getattr(path, 'is_junction', lambda: False)() or path.resolve() != path:
                reason = 'symlink'
            elif (path / '.git').is_file():
                try:
                    pointer = (path / '.git').read_text('utf-8', errors='replace')[:400]
                except OSError:
                    pointer = ''
                if '/worktrees/' in pointer.replace('\\', '/'):
                    reason = 'git-worktree'
            if reason is None and ignore.ignored(relative, True):
                reason = 'gitignore'
            if reason:
                excluded[reason] += 1
                if reason != 'symlink' and len(excluded_dirs) < 60:
                    excluded_dirs.append({'path': relative + '/', 'reason': reason})
            else:
                keep.append(name)
        dirs[:] = keep
        for name in sorted(names):
            walked += 1
            if walked > MAX_WALK:
                walk_truncated = True
                break
            lower = name.casefold()
            if lower.startswith('.env') or Path(lower).suffix in SECRET_SUFFIXES or lower in SECRET_NAMES or SECRET_PATTERN.search(name):
                excluded['secret-excluded'] += 1
                continue
            if lower in ('.git', '.ds_store', 'thumbs.db', 'desktop.ini'):
                continue
            path = base / name
            relative = relative_dir + '/' + name if relative_dir else name
            try:
                info = path.lstat()
            except OSError:
                continue
            if not stat.S_ISREG(info.st_mode):
                excluded['symlink' if stat.S_ISLNK(info.st_mode) else 'special-file'] += 1
                continue
            if ignore.ignored(relative, False):
                excluded['gitignore'] += 1
                continue
            candidates.append((relative, path, info))
        if walk_truncated:
            break
    if not candidates:
        raise ValueError('분석할 파일이 없습니다.')

    ranked = []
    for relative, path, info in candidates:
        language = language_of(relative)
        role = role_of(relative, language)
        ranked.append((priority_of(relative, role, language), relative, path, info, language, role))
        parts = relative.split('/')
        for depth in range(len(parts)):
            dir_totals['/'.join(parts[:depth])] += 1
    ranked.sort(key=lambda item: item[0])
    selected = sorted(ranked[:max_files], key=lambda item: item[1])
    skipped, skipped_reasons = [], Counter()

    def skip(relative, reason, count=1):
        skipped_reasons[reason] += count
        if len(skipped) < MAX_SKIPPED_LIST:
            skipped.append({'path': relative, 'reason': reason, **({'count': count} if count > 1 else {})})

    over = Counter()
    for item in ranked[max_files:]:
        over[(item[1].rsplit('/', 1)[0] + '/' if '/' in item[1] else './', item[5])] += 1
    for (folder, role), count in sorted(over.items(), key=lambda pair: -pair[1]):
        skip(folder + '*' + ' (' + role + ')', 'file-limit', count)

    files, hashes, texts, info_by, bytes_read = [], {}, {}, {}, 0
    for _, relative, path, info, language, role in selected:
        files.append(relative)
        meta = {'language': language, 'role': role, 'bytes': info.st_size}
        info_by[relative] = meta
        if language in ('binary', 'generated', 'lock') or role == 'asset' and language != 'svg':
            hashes[relative] = 'stat:%d:%d' % (info.st_size, info.st_mtime_ns)
            continue
        if info.st_size > MAX_BYTES:
            hashes[relative] = 'stat:%d:%d' % (info.st_size, info.st_mtime_ns)
            if language != 'other':
                skip(relative, 'content-size-limit')
            continue
        if bytes_read + info.st_size > MAX_TOTAL_BYTES:
            hashes[relative] = 'stat:%d:%d' % (info.st_size, info.st_mtime_ns)
            skip(relative, 'content-budget')
            continue
        try:
            with path.open('rb') as handle:
                opened = os.fstat(handle.fileno())
                if (opened.st_dev, opened.st_ino) != (info.st_dev, info.st_ino):
                    skip(relative, 'changed-file')
                    continue
                data = handle.read(MAX_BYTES + 1)
        except OSError:
            skip(relative, 'unreadable')
            continue
        if len(data) > MAX_BYTES:
            skip(relative, 'content-size-limit')
            continue
        bytes_read += len(data)
        hashes[relative] = hashlib.sha256(data).hexdigest()
        meta['sha256'] = hashes[relative]
        if b'\0' in data[:8192]:
            meta['language'] = 'binary'
            continue
        if language == 'other':
            sniffed = language_of(relative, data[:200])
            if sniffed != 'other':
                meta['language'] = language = sniffed
                meta['role'] = role = role_of(relative, language)
            else:
                continue
        if language in ('data', 'svg', 'css', 'lock', 'generated', 'proto', 'graphql'):
            if language not in ('css', 'proto', 'graphql'):
                continue
        try:
            text = data.decode('utf-8-sig')
        except UnicodeDecodeError:
            try:
                text = data.decode('cp949')
                meta['encoding'] = 'cp949'
            except UnicodeDecodeError:
                skip(relative, 'non-utf8-source')
                continue
        if len(text) > 128 * 1024 and max((len(line) for line in text.split('\n', 2000)[:2000]), default=0) > 20000:
            skip(relative, 'generated-minified-symbols')
            meta['role'] = 'generated'
            continue
        texts[relative] = text

    file_set = set(files)
    domains = {}
    catalog = texts.get('config/catalog.json')
    if catalog:
        try:
            entries = json.loads(catalog)
            if isinstance(entries, dict):
                domains = {s['path']: s['domain'] for s in entries.get('skills', []) if isinstance(s, dict)
                           and isinstance(s.get('path'), str) and isinstance(s.get('domain'), str)}
        except (ValueError, TypeError):
            pass

    def domain(relative):
        return domains.get(relative, 'snc')

    # --------------------------------------------------------------------------------------------------- extraction
    facts_by, coverage = {}, defaultdict(Counter)
    for relative in files:
        meta = info_by[relative]
        coverage[meta['language']]['files'] += 1
        text = texts.get(relative)
        if text is None:
            continue
        facts = Facts()
        try:
            parsed, line_count = extract_file(relative, text, meta['language'], facts, meta['role'])
        except RecursionError:
            skip(relative, 'parse-recursion')
            continue
        meta['lines'] = line_count
        if parsed:
            coverage[meta['language']]['parsed'] += 1
        if facts.partial:
            skip(relative, 'partial-extraction' if len(facts.symbols) < MAX_SYMBOLS_PER_FILE else 'symbols-per-file-limit')
        if facts.symbols:
            coverage[meta['language']]['withSymbols'] += 1
            coverage[meta['language']]['symbols'] += len(facts.symbols)
        facts_by[relative] = facts

    # --------------------------------------------------------------------------------------------------- import index
    by_name = defaultdict(list)
    for relative in files:
        by_name[relative.rsplit('/', 1)[-1]].append(relative)
    py_modules = defaultdict(list)
    for relative in files:
        if relative.endswith('.py'):
            parts = relative[:-3].split('/')
            if parts[-1] == '__init__':
                parts = parts[:-1]
            for start in range(len(parts)):
                py_modules['.'.join(parts[start:])].append(relative)
    aliases = []
    for relative, facts in facts_by.items():
        alias = getattr(facts, 'aliases', None)
        if alias and alias['paths']:
            scope = Path(relative).parent.as_posix()
            scope = '' if scope == '.' else scope
            base = (Path(relative).parent / (alias['baseUrl'] or '.')).as_posix()
            for pattern, targets in alias['paths'].items():
                if isinstance(targets, list) and targets and isinstance(targets[0], str):
                    target = targets[0].rstrip('*')
                    aliases.append((pattern.rstrip('*'), base.rstrip('/') + '/' + target if target else base, pattern.endswith('*'), scope))
    go_module = next((f.package for r, f in facts_by.items() if r.endswith('go.mod') and f.package), '')
    go_module_dir = next((r.rsplit('/', 1)[0] if '/' in r else '' for r, f in facts_by.items() if r.endswith('go.mod') and f.package), '')
    dirs_with_files = defaultdict(list)
    for relative in files:
        dirs_with_files[relative.rsplit('/', 1)[0] if '/' in relative else ''].append(relative)
    script_ext = ('', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.mts', '.cts', '.vue', '.svelte', '.json', '.d.ts')

    def normal(path):
        parts = []
        for part in path.split('/'):
            if part in ('', '.'):
                continue
            if part == '..':
                if not parts:
                    return None
                parts.pop()
            else:
                parts.append(part)
        return '/'.join(parts)

    def resolve_script(relative, spec):
        candidates = []
        if spec.startswith('.'):
            candidates.append(normal(str(Path(relative).parent / spec).replace('\\', '/')))
        elif spec.startswith('/'):
            candidates.append(normal(spec))
        else:
            for prefix, target, star, scope in aliases:
                if scope and not relative.startswith(scope + '/'):
                    continue
                if spec == prefix.rstrip('/') or (star and spec.startswith(prefix)):
                    candidates.append(normal(target + spec[len(prefix):]) if star else normal(target))
            if not candidates:
                return None
        for base in candidates:
            if base is None:
                continue
            stems = [base]
            if re.search(r'\.(m|c)?js$', base):
                stems.append(re.sub(r'\.(m|c)?js$', '', base))
            for stem in stems:
                for suffix in script_ext:
                    if stem + suffix in file_set:
                        return stem + suffix
                for index in ('index.ts', 'index.tsx', 'index.js', 'index.mjs', 'index.jsx', 'index.vue'):
                    if stem + '/' + index in file_set:
                        return stem + '/' + index
        return None

    def resolve_python(relative, module, level, names):
        results = []
        if level:
            base = Path(relative).parent
            for _ in range(level - 1):
                base = base.parent
            prefix = '' if str(base) == '.' else base.as_posix()
            module_path = prefix + ('/' if prefix and module else '') + module.replace('.', '/')
            for candidate in [module_path + '.py', module_path + '/__init__.py']:
                if candidate in file_set:
                    results.append(candidate)
                    break
            for name in names:
                sub = (module_path + '/' if module_path else '') + name + '.py'
                if sub in file_set:
                    results.append(sub)
            return results, False
        options = py_modules.get(module, [])
        for name in names:
            sub = py_modules.get(module + '.' + name if module else name, [])
            if len(sub) == 1:
                results.append(sub[0])
        if options:
            same = [o for o in options if o.split('/')[0] == relative.split('/')[0]]
            results.append((same or options)[0] if len(options) > 1 else options[0])
            return results, False
        return results, not results

    def resolve_suffix(path_suffixes):
        for suffix in path_suffixes:
            matches = [f for f in by_name.get(suffix.rsplit('/', 1)[-1], []) if f == suffix or f.endswith('/' + suffix)]
            if len(matches) >= 1:
                return matches[0]
        return None

    # --------------------------------------------------------------------------------------------------- the file map
    graft_nodes, graft_edges = {}, []
    root_id = 'dir:.'
    directory_ids = {'': root_id}

    def directory_node(path):
        if path in directory_ids:
            return directory_ids[path]
        parent = directory_node(path.rsplit('/', 1)[0] if '/' in path else '')
        node_id = 'dir:' + path
        directory_ids[path] = node_id
        graft_nodes[node_id] = {'id': node_id, 'label': path + '/', 'kind': 'module', 'symbolKind': 'directory', 'path': path,
                                'domain': domain(path), 'summary': ''}
        graft_edges.append({'source': parent, 'target': node_id, 'relation': 'contains', 'basis': path + '/'})
        return node_id

    graft_nodes[root_id] = {'id': root_id, 'label': project, 'kind': 'module', 'symbolKind': 'directory', 'path': '',
                            'domain': 'snc', 'summary': ''}
    file_nodes = {}
    for relative in files:
        meta = info_by[relative]
        facts = facts_by.get(relative)
        node = {'id': 'file:' + relative, 'label': relative, 'kind': 'file', 'path': relative, 'domain': domain(relative),
                'sha256': meta.get('sha256'), 'summary': '프로젝트의 실제 파일', 'language': meta['language'], 'role': meta['role'],
                'bytes': meta['bytes']}
        if 'lines' in meta:
            node['lines'] = meta['lines']
        if facts:
            if facts.description:
                node['description'] = facts.description
            if facts.outline:
                node['outline'] = facts.outline
            if facts.package:
                node['package'] = facts.package
            if facts.tests and meta['role'] == 'test':
                node['tests'] = facts.tests
            if facts.partial:
                node['partial'] = True
        file_nodes[relative] = node
        graft_nodes[node['id']] = node
        parent = relative.rsplit('/', 1)[0] if '/' in relative else ''
        graft_edges.append({'source': directory_node(parent), 'target': node['id'], 'relation': 'contains', 'basis': relative})

    entry_targets = set()
    for relative, facts in facts_by.items():
        for target in getattr(facts, 'entry_targets', []):
            resolved = normal(str(Path(relative).parent / target).replace('\\', '/')) if not target.startswith('/') else normal(target)
            if resolved in file_set:
                entry_targets.add(resolved)
            else:
                found = resolve_suffix([target.lstrip('./')])
                if found:
                    entry_targets.add(found)
    for relative, facts in facts_by.items():
        if (facts.entry or relative in entry_targets) and info_by[relative]['role'] != 'test':
            file_nodes[relative]['entry'] = True
    for relative in files:
        lower = relative.casefold()
        if lower in ('index.html', 'public/index.html', 'src/index.html', 'main.py', 'app.py', 'manage.py', 'server.js', 'server.mjs',
                     'index.js', 'index.mjs', 'src/main.ts', 'src/main.tsx', 'src/index.ts', 'src/index.tsx', 'main.go', 'src/main.rs', 'program.cs'):
            file_nodes[relative]['entry'] = True

    symbol_ids, symbols_by_file, symbols_by_name, class_by_name = {}, {}, defaultdict(list), defaultdict(list)
    symbol_rank = []
    for relative, facts in facts_by.items():
        ids = []
        for index, symbol in enumerate(facts.symbols):
            parents, cursor = [], symbol['parent']
            while cursor is not None and len(parents) < 10:
                parents.append(facts.symbols[cursor]['name'])
                cursor = facts.symbols[cursor]['parent']
            label = '.'.join(list(reversed(parents)) + [symbol['name']])
            node_id = 'symbol:%s:%d:%s' % (relative, symbol['line'], label)
            summary = ' · '.join(v for v in (symbol['signature'], symbol['doc']) if v) or '%s:%d 선언' % (relative, symbol['line'])
            node = {'id': node_id, 'label': label, 'kind': symbol['kind'], 'symbolKind': symbol['symbolKind'], 'path': relative,
                    'line': symbol['line'], 'domain': domain(relative), 'summary': clip(summary, 400)}
            if symbol['signature']:
                node['signature'] = symbol['signature']
            if symbol['doc']:
                node['doc'] = symbol['doc']
            if symbol['exported'] is not None:
                node['exported'] = bool(symbol['exported'])
            if symbol['annotations']:
                node['annotations'] = symbol['annotations']
            if symbol['bases']:
                node['bases'] = symbol['bases']
            ids.append(node_id)
            depth = len(parents)
            rank = (0 if symbol['kind'] == 'class' and depth == 0 else 1 if depth == 0 and symbol['exported'] is not False else
                    2 if depth == 0 else 3 if symbol['exported'] is not False and symbol['symbolKind'] != 'nested-function' else 4)
            symbol_rank.append((rank, relative, symbol['line'], node, symbol['parent'], ids, index))
            symbols_by_name[symbol['name']].append(node_id)
            if symbol['kind'] == 'class':
                class_by_name[symbol['name']].append(node_id)
        symbols_by_file[relative] = ids
    structural = len(graft_nodes)
    room = max(0, max_nodes - structural)
    symbol_rank.sort(key=lambda item: (item[0], item[1], item[2]))
    kept_symbols = symbol_rank[:room]
    dropped_symbols = len(symbol_rank) - len(kept_symbols)
    kept_ids = set()
    for rank, relative, line, node, parent, ids, index in kept_symbols:
        kept_ids.add(node['id'])
    contain_edges = []
    for rank, relative, line, node, parent, ids, index in sorted(kept_symbols, key=lambda item: (item[1], item[2])):
        graft_nodes[node['id']] = node
        language = info_by[relative]['language']
        if parent is not None and ids[parent] in kept_ids:
            contain_edges.append({'source': ids[parent], 'target': node['id'], 'relation': 'contains', 'basis': '%s:%d' % (relative, line)})
        else:
            contain_edges.append({'source': 'file:' + relative, 'target': node['id'],
                                  'relation': 'contains' if language == 'python' else 'declares', 'basis': '%s:%d' % (relative, line)})
    for relative in files:
        node = file_nodes[relative]
        facts = facts_by.get(relative)
        count = len(facts.symbols) if facts else 0
        if count:
            node['symbols'] = count
        bits = [node['language']]
        if node.get('lines'):
            bits.append('%d줄' % node['lines'])
        if node['role'] not in ('source', 'other'):
            bits.append({'test': '테스트', 'docs': '문서', 'config': '설정', 'manifest': '매니페스트', 'ci': 'CI', 'infra': '인프라',
                         'migration': 'DB 마이그레이션', 'script': '스크립트', 'asset': '자산', 'generated': '생성물', 'data': '데이터'}.get(node['role'], node['role']))
        if node.get('entry'):
            bits.append('진입점')
        if count:
            classes = sum(1 for s in facts.symbols if s['kind'] == 'class')
            bits.append('선언 %d개' % count + (' (타입 %d)' % classes if classes else ''))
        if node.get('tests'):
            bits.append('테스트 케이스 %d개' % node['tests'])
        node['summary'] = ' · '.join(bits) + (' — ' + node['description'] if node.get('description') else '')

    relation_edges, seen_edges = [], set()

    def link(source, target, relation, basis):
        key = (source, target, relation)
        if source == target or key in seen_edges:
            return
        seen_edges.add(key)
        relation_edges.append({'source': source, 'target': target, 'relation': relation, 'basis': basis})

    external = defaultdict(list)
    tested = defaultdict(set)
    for relative, facts in facts_by.items():
        language = info_by[relative]['language']
        is_test = info_by[relative]['role'] == 'test'
        local_names = {}
        for kind, spec, line, names, level in facts.imports:
            target, outside = None, False
            if kind == 'js':
                if spec.startswith(('node:', 'bun:', 'data:', 'virtual:')) or spec in NODE_BUILTINS:
                    continue
                if re.match(r'(?i)https?://', spec):
                    continue
                target = resolve_script(relative, spec)
                if target is None and not spec.startswith(('.', '/')) and not any(spec.startswith(a[0]) for a in aliases if a[0]):
                    package = '/'.join(spec.split('/')[:2]) if spec.startswith('@') else spec.split('/')[0]
                    if re.fullmatch(r'(?:@[\w.-]+/)?[\w.-]+', package) and not package.startswith(('~', '#', '$')):
                        external[package].append((relative, line))
            elif kind == 'py':
                found, outside = resolve_python(relative, spec, level, names)
                for item in found:
                    link('file:' + relative, 'file:' + item, 'imports', '%s:%d' % (relative, line))
                    if is_test:
                        tested[relative].add(item)
                    for name in names:
                        local_names[name] = item
                if outside and spec and not level:
                    top = spec.split('.')[0]
                    if top not in PY_STDLIB and top not in py_modules:
                        external[top].append((relative, line))
                continue
            elif kind == 'jvm':
                if spec.endswith('.*'):
                    continue
                parts = spec.split('.')
                for cut in range(len(parts), 1, -1):
                    target = resolve_suffix(['/'.join(parts[:cut]) + ext for ext in ('.java', '.kt', '.cs', '.groovy', '.scala')])
                    if target:
                        break
                if target:
                    local_names[parts[-1]] = target
            elif kind == 'go':
                if go_module and (spec == go_module or spec.startswith(go_module + '/')):
                    directory = (go_module_dir + '/' if go_module_dir else '') + spec[len(go_module):].lstrip('/')
                    directory = directory.strip('/')
                    if directory in dirs_with_files:
                        link('file:' + relative, directory_node(directory), 'imports', '%s:%d' % (relative, line))
                        if is_test:
                            for item in dirs_with_files[directory]:
                                tested[relative].add(item)
                    continue
                if '.' in spec.split('/')[0]:
                    external['/'.join(spec.split('/')[:3])].append((relative, line))
                continue
            elif kind == 'php':
                target = resolve_suffix(['/'.join(spec.split('\\')[cut:]) + '.php' for cut in range(0, len(spec.split('\\')) - 1)])
            elif kind in ('rel', 'web'):
                base = normal(spec) if spec.startswith('/') else normal(str(Path(relative).parent / spec).replace('\\', '/'))
                target = base if base in file_set else (resolve_suffix([spec.lstrip('./')]) if kind == 'web' else None)
                if target is None and kind == 'rel' and base and base + '.rb' in file_set:
                    target = base + '.rb'
            elif kind == 'rsmod':
                folder = Path(relative).parent.as_posix()
                folder = '' if folder == '.' else folder + '/'
                for candidate in (folder + spec + '.rs', folder + spec + '/mod.rs'):
                    if candidate in file_set:
                        target = candidate
                        break
            elif kind == 'rs':
                if spec.startswith('crate::'):
                    parts = spec.split('::')[1:]
                    for cut in range(len(parts), 0, -1):
                        target = resolve_suffix(['src/' + '/'.join(parts[:cut]) + '.rs', '/'.join(parts[:cut]) + '.rs'])
                        if target:
                            break
                elif not spec.startswith(('std::', 'core::', 'alloc::', 'self::', 'super::')):
                    external[spec.split('::')[0]].append((relative, line))
            elif kind == 'rb':
                target = resolve_suffix(['lib/' + spec + '.rb', spec + '.rb'])
                if target is None:
                    external[spec.split('/')[0]].append((relative, line))
            if target and target != relative:
                link('file:' + relative, 'file:' + target, 'imports', '%s:%d' % (relative, line))
                if is_test:
                    tested[relative].add(target)
                for name in names:
                    local_names[name] = target
        # imported names that are declarations of the target file
        for name, target in local_names.items():
            for symbol_id in symbols_by_file.get(target, []):
                if symbol_id in kept_ids and symbol_id.rsplit(':', 1)[-1] == name:
                    link('file:' + relative, symbol_id, 'imports-symbol', relative)
                    break
        # call references (Python AST): same file first, then imported names
        if language == 'python':
            own = defaultdict(list)
            for index, symbol in enumerate(facts.symbols):
                own[symbol['name']].append(symbols_by_file[relative][index])
            for caller, name, line in facts.calls:
                caller_id = symbols_by_file[relative][caller]
                if caller_id not in kept_ids:
                    continue
                if len(own.get(name, [])) == 1 and own[name][0] in kept_ids:
                    link(caller_id, own[name][0], 'call-reference', '%s:%d Python AST 이름 참조' % (relative, line))
                elif name in local_names:
                    target = next((s for s in symbols_by_file.get(local_names[name], []) if s.rsplit(':', 1)[-1] == name and s in kept_ids), None)
                    if target:
                        link(caller_id, target, 'call-reference', '%s:%d Python AST 가져온 이름 참조' % (relative, line))
        # inheritance edges when the base type is declared once in the project
        for index, symbol in enumerate(facts.symbols):
            node_id = symbols_by_file[relative][index]
            if node_id not in kept_ids:
                continue
            for base in symbol['bases']:
                name = re.sub(r'[<(\[].*', '', base).split('.')[-1].strip()
                targets = [t for t in class_by_name.get(name, []) if t in kept_ids and t != node_id]
                if len(targets) == 1:
                    link(node_id, targets[0], 'inherits', '%s:%d' % (relative, symbol['line']))
    # tests: imports from test files plus name conventions (FooTest.java -> Foo.java, test_x.py -> x.py, x.test.ts -> x.ts)
    sources_by_stem = defaultdict(list)
    for relative in files:
        if info_by[relative]['role'] in ('source', 'migration') and info_by[relative]['language'] in SOURCE:
            stem = relative.rsplit('/', 1)[-1].split('.')[0]
            sources_by_stem[stem.casefold()].append(relative)
    for relative in files:
        if info_by[relative]['role'] != 'test':
            continue
        stem = relative.rsplit('/', 1)[-1].split('.')[0]
        base = re.sub(r'(?i)^(test_)|(_test|tests?|IT|Spec|_spec)$', '', stem)
        for candidate in sources_by_stem.get(base.casefold(), [])[:3]:
            tested[relative].add(candidate)
    for relative, targets in tested.items():
        for target in sorted(targets):
            if info_by.get(target, {}).get('role') != 'test':
                link('file:' + relative, 'file:' + target, 'tests', relative)
    for relative, targets in tested.items():
        for target in targets:
            if target in file_nodes and info_by[target]['role'] != 'test':
                file_nodes[target]['testedBy'] = file_nodes[target].get('testedBy', 0) + 1

    # directory summaries
    for path, node_id in directory_ids.items():
        node = graft_nodes[node_id]
        inside = [f for f in files if path == '' or f.startswith(path + '/')]
        languages = Counter(info_by[f]['language'] for f in inside)
        total = dir_totals.get(path, len(inside))
        node['filesTotal'] = total
        node['filesListed'] = len(inside)
        node['summary'] = '파일 %d개' % total + (' (지도에 %d개)' % len(inside) if total != len(inside) else '') + \
                          ' · ' + ', '.join('%s %d' % (k, v) for k, v in languages.most_common(5))

    edge_room = max(0, max_edges - len(graft_edges))
    contain_kept = contain_edges[:edge_room]
    edge_room -= len(contain_kept)
    relation_order = {'imports': 0, 'tests': 1, 'inherits': 2, 'imports-symbol': 3, 'call-reference': 4}
    relation_edges.sort(key=lambda e: relation_order.get(e['relation'], 5))
    relation_kept = [e for e in relation_edges if e['source'] in graft_nodes and e['target'] in graft_nodes][:edge_room]
    dropped_edges = len(contain_edges) - len(contain_kept) + len(relation_edges) - len(relation_kept)
    graft_edges += contain_kept + relation_kept

    # --------------------------------------------------------------------------------------------------- resource map
    resources, resource_edges = {}, []
    project_id = 'project:' + project
    resources[project_id] = {'id': project_id, 'label': project, 'kind': 'resource', 'resourceType': 'project', 'domain': 'snc',
                             'summary': '분석 대상 프로젝트의 리소스'}
    records = {}
    table_refs = defaultdict(list)

    def record(rtype, key, label, relative, line, relation, summary, extra):
        rid = {'api': 'api:', 'dependency': 'dependency:', 'environment': 'environment:', 'database-table': 'table:',
               'asset': 'asset:', 'configuration': 'config:'}.get(rtype, rtype + ':') + key
        if rtype == 'api':
            rid = 'api:' + key
        entry = records.get(rid)
        if entry is None:
            entry = records[rid] = {'id': rid, 'label': label, 'kind': 'resource', 'resourceType': rtype, 'path': relative, 'line': line,
                                    'domain': domain(relative), 'summary': summary, 'refs': 0, 'locations': [], '_relation': relation,
                                    '_files': set()}
        entry['refs'] += 1
        entry['_files'].add(relative)
        if len(entry['locations']) < 12:
            entry['locations'].append('%s:%d' % (relative, line))
        if summary and (not entry['summary'] or rtype == 'database-table' and relation == 'declares' and '컬럼' in summary):
            entry['summary'] = summary
            entry['path'], entry['line'] = relative, line
        for key_name, value in extra.items():
            if value in (None, '', [], {}):
                continue
            if key_name == 'altered':
                entry.setdefault('alterations', [])
                if len(entry['alterations']) < 40:
                    entry['alterations'].append(value)
            elif key_name not in entry:
                entry[key_name] = value
        return entry

    for relative in files:
        facts = facts_by.get(relative)
        if not facts:
            continue
        for rtype, key, label, line, relation, summary, extra in facts.resources:
            if rtype == 'table-ref':
                table_refs[key].append((relative, line))
                continue
            record(rtype, key, label, relative, line, relation, summary, extra)
        if file_nodes[relative].get('entry'):
            record('entrypoint', relative, relative, relative, 1, 'runs', '진입점 파일 · ' + file_nodes[relative]['summary'][:200], {})
    for package, places in external.items():
        for relative, line in places:
            record('dependency', package.lower(), package, relative, line, 'imports', '소스에 선언된 외부 모듈 참조', {})
    # table references from SQL strings in code, for tables that are declared somewhere
    known_tables = {rid[len('table:'):] for rid, entry in records.items() if entry['resourceType'] == 'database-table'}
    if known_tables:
        table_pattern = re.compile(r'(?i)\b(?:FROM|JOIN|INTO|UPDATE)\s+[`"\[]?(?:\w+\.)?([A-Za-z_]\w*)')
        for relative, text in texts.items():
            meta = info_by[relative]
            if meta['language'] not in SOURCE | {'xml', 'html'} or meta['language'] == 'sql' and meta['role'] == 'migration':
                continue
            li = None
            for match in table_pattern.finditer(text):
                name = match[1].lower()
                if name in known_tables:
                    li = li or LineIndex(text)
                    table_refs[name].append((relative, li(match.start())))
        for name, places in table_refs.items():
            if name in known_tables:
                entry = records['table:' + name]
                users = sorted({relative for relative, _ in places})
                entry['usedBy'] = users[:30]
                entry['usedByCount'] = len(users)
                for relative, line in places[:6]:
                    if len(entry['locations']) < 12:
                        entry['locations'].append('%s:%d' % (relative, line))
    # assets: one node per directory and extension instead of one node per image
    asset_groups = defaultdict(list)
    for relative in files:
        if info_by[relative]['role'] == 'asset':
            folder = relative.rsplit('/', 1)[0] if '/' in relative else ''
            asset_groups[(folder, Path(relative).suffix.lower())].append(relative)
    for (folder, suffix), items in sorted(asset_groups.items()):
        if len(items) <= 3:
            for relative in items:
                record('asset', relative, Path(relative).name, relative, 1, 'uses', '실제 프로젝트 자산 · 내용은 실행하지 않음', {})
        else:
            key = (folder or '.') + '/*' + suffix
            entry = record('asset', key, key + ' (%d개)' % len(items), items[0], 1, 'uses', '자산 %d개 · 예: %s' % (len(items), ', '.join(Path(i).name for i in items[:5])), {})
            entry['count'] = len(items)
    over_assets = sum(count for (folder, role), count in over.items() if role == 'asset')
    if over_assets:
        record('asset', '(file-limit)', '파일 한도로 목록에서 빠진 자산 %d개' % over_assets, '', 1, 'uses', '파일 수 한도 때문에 개별 파일을 지도에 넣지 못함', {})['count'] = over_assets

    # api-call -> api links
    def route_key(path):
        return re.sub(r'(:\w+|\{[^}]+\}|<[^>]+>|\*\w*)', '{}', path.rstrip('/') or '/')
    api_by_route = defaultdict(list)
    for rid, entry in records.items():
        if entry['resourceType'] == 'api':
            api_by_route[route_key(entry.get('route', ''))].append(rid)
    for rid, entry in records.items():
        if entry['resourceType'] == 'api-call':
            for target in api_by_route.get(route_key(entry.get('route', '')), []):
                if records[target].get('method') in (entry.get('method'), 'ANY') or entry.get('method') == 'ANY':
                    entry.setdefault('_links', []).append((target, 'calls'))
    for rid, entry in records.items():
        if entry['resourceType'] == 'database-table':
            for ref in entry.get('references', []):
                if 'table:' + ref in records:
                    entry.setdefault('_links', []).append(('table:' + ref, 'references'))
        if entry['resourceType'] == 'container-service':
            for dep in entry.get('dependsOn', []):
                if 'container-service:compose:' + dep in records:
                    entry.setdefault('_links', []).append(('container-service:compose:' + dep, 'depends-on'))
            if entry.get('image') and 'container-image:' + entry['image'] in records:
                entry.setdefault('_links', []).append(('container-image:' + entry['image'], 'runs'))

    priority = {name: index for index, name in enumerate(RESOURCE_PRIORITY)}
    ordered = sorted(records.values(), key=lambda e: (priority.get(e['resourceType'], len(priority)), -e['refs'], e['label']))
    types_present = []
    for entry in ordered:
        if entry['resourceType'] not in types_present:
            types_present.append(entry['resourceType'])
    room = max(0, max_resources - 1 - len(types_present))
    kept = ordered[:room]
    dropped_resources = Counter(e['resourceType'] for e in ordered[room:])
    by_type = Counter(e['resourceType'] for e in kept)
    for rtype in types_present:
        if not by_type.get(rtype):
            continue
        group_id = 'group:' + rtype
        resources[group_id] = {'id': group_id, 'label': GROUPS.get(rtype, rtype) + ' (%d)' % by_type[rtype], 'kind': 'resource',
                               'resourceType': 'group', 'groupOf': rtype, 'domain': 'snc', 'summary': GROUPS.get(rtype, rtype) + ' %d개' % by_type[rtype]
                               + (' · 한도로 %d개 생략' % dropped_resources[rtype] if dropped_resources.get(rtype) else '')}
        resource_edges.append({'source': project_id, 'target': group_id, 'relation': 'contains', 'basis': rtype})
    for entry in kept:
        relation = entry.pop('_relation')
        files_using = entry.pop('_files')
        entry['files'] = len(files_using)
        if not entry['path']:
            entry.pop('path')
        resources[entry['id']] = entry
        resource_edges.append({'source': 'group:' + entry['resourceType'], 'target': entry['id'], 'relation': relation,
                               'basis': entry['locations'][0] if entry['locations'] else entry['resourceType']})
    for entry in kept:
        for target, relation in entry.pop('_links', []):
            if target in resources:
                resource_edges.append({'source': entry['id'], 'target': target, 'relation': relation, 'basis': entry['locations'][0] if entry['locations'] else ''})
    for entry in ordered[room:]:
        entry.pop('_links', None)
    resource_edges = resource_edges[:max_edges]

    # ---------------------------------------------------------------------------------------------------- summary
    engine = {'name': 'snc-static-analysis', 'version': 2, 'execution': 'read-only', 'python': 'AST',
              'javascript': 'literal imports, declarations, classes, methods and routes',
              'languages': 'Python AST; regex for JS/TS/Vue/Svelte, Java, Kotlin, C#, Go, PHP, Ruby, Rust, SQL, shell, '
                           'YAML/JSON/TOML/properties, Dockerfile, compose, Kubernetes, CI, Terraform, Gradle/Maven',
              'thirdPartyEngineExecuted': False}
    # put structure first so the 120-node preview shows directories, entry points and manifests
    def node_order(node):
        if node['kind'] == 'module':
            return (0, node['path'].count('/'), node['path'])
        if node['kind'] == 'file':
            return (1 if node.get('entry') or node.get('role') in ('manifest', 'infra', 'ci') else 2, node['path'].count('/'), node['path'])
        return (3, node.get('path', ''), node.get('line', 0))
    graft = {'nodes': sorted(graft_nodes.values(), key=node_order), 'edges': graft_edges, 'engine': engine}
    graphify = {'nodes': list(resources.values()), 'edges': resource_edges, 'engine': engine}
    fingerprint = (json.dumps(hashes, ensure_ascii=False, indent=2) + '\n').encode('utf-8')
    if walk_truncated:
        skip('.', 'walk-limit', 1)
    truncated = {}
    if dropped_symbols:
        truncated['symbols'] = dropped_symbols
    if dropped_edges:
        truncated['edges'] = dropped_edges
    if dropped_resources:
        truncated['resources'] = dict(dropped_resources)
    if skipped_reasons.get('file-limit'):
        truncated['files'] = skipped_reasons['file-limit']
    languages = {}
    for language, counts in sorted(coverage.items(), key=lambda pair: -pair[1]['files']):
        languages[language] = {'files': counts['files'], 'parsed': counts['parsed'], 'withSymbols': counts['withSymbols'], 'symbols': counts['symbols']}
    summary = {
        'files': len(files), 'symbols': len(kept_symbols), 'resources': len(resources) - 1 - sum(1 for r in resources.values() if r['resourceType'] == 'group'),
        'skipped': skipped, 'skippedTotal': sum(skipped_reasons.values()), 'skippedByReason': dict(skipped_reasons),
        'filesSeen': len(candidates), 'excluded': {'byReason': dict(excluded), 'directories': excluded_dirs},
        'coverage': languages, 'resourcesByType': dict(Counter(r['resourceType'] for r in resources.values() if r['resourceType'] not in ('project', 'group'))),
        'edges': {'files': dict(Counter(e['relation'] for e in graft_edges)), 'resources': len(resource_edges)},
        'truncated': truncated, 'limits': {'files': max_files, 'nodes': max_nodes, 'edges': max_edges, 'resources': max_resources,
                                           'bytesPerFile': MAX_BYTES, 'totalBytes': MAX_TOTAL_BYTES, 'symbolsPerFile': MAX_SYMBOLS_PER_FILE},
        'bytesRead': bytes_read, 'durationMs': int((time.monotonic() - started) * 1000),
        'snapshotHash': hashlib.sha256(fingerprint).hexdigest(),
    }
    return {'graft': graft, 'graphify': graphify}, summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', required=True, type=Path)
    parser.add_argument('--project', required=True)
    parser.add_argument('--max-files', type=int, default=MAX_FILES)
    parser.add_argument('--max-nodes', type=int, default=MAX_NODES)
    parser.add_argument('--max-edges', type=int, default=MAX_EDGES)
    parser.add_argument('--max-resources', type=int, default=MAX_RESOURCES)
    args = parser.parse_args()
    if not args.project.strip() or len(args.project) > 160:
        raise ValueError('프로젝트 이름을 확인하세요.')
    for value, top in ((args.max_files, 20000), (args.max_nodes, 100000), (args.max_edges, 300000), (args.max_resources, 50000)):
        if not 1 <= value <= top:
            raise ValueError('분석 한도를 확인하세요.')
    graphs, summary = analyze(args.root, args.project, args.max_files, args.max_nodes, args.max_edges, args.max_resources)
    print(json.dumps({'graphs': graphs, 'summary': summary}, ensure_ascii=False))


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    try:
        main()
    except (ValueError, OSError, RecursionError) as error:
        print(json.dumps({'message': str(error)}, ensure_ascii=False))
        sys.exit(1)
