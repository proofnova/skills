import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createProjectMaps, describeProjectMap, scanProject} from '../project-maps.mjs';

const python = process.env.SNC_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const scanner = fileURLToPath(new URL('../project_map_scan.py', import.meta.url));
const run = promisify(execFile);

async function fixture(t, files) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'snc-map-scan-'));
  t.after(() => rm(temp, {recursive: true, force: true}));
  const root = await realpath(temp);
  for (const [name, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), {recursive: true});
    await writeFile(path.join(root, name), body);
  }
  return root;
}

const labels = (graph, type) => graph.nodes.filter(node => !type || node.resourceType === type).map(node => node.label);
const node = (graph, predicate) => graph.nodes.find(predicate);

const polyglot = {
  'build.gradle': "plugins { id 'org.springframework.boot' version '3.3.0' }\ndependencies {\n  implementation 'org.springframework.boot:spring-boot-starter-web'\n  testImplementation 'org.junit.jupiter:junit-jupiter'\n}\n",
  'src/main/java/com/acme/order/OrderController.java': `package com.acme.order;

import com.acme.order.OrderRepository;
import org.springframework.web.bind.annotation.*;

/** Order HTTP API. */
@RestController
@RequestMapping("/api/orders")
public class OrderController extends BaseController {
    private final OrderRepository repository;

    public OrderController(OrderRepository repository) { this.repository = repository; }

    /** Lists orders for a customer. */
    @GetMapping("/{id}")
    public Order find(@PathVariable("id") long id) {
        return repository.find(id);
    }

    @PostMapping(value = "/bulk", produces = "application/json")
    public List<Order> bulk(@RequestBody List<Order> orders) throws IOException {
        return orders;
    }

    @GetMapping({"/recent", "/latest"})
    public List<Order> recent() { return List.of(); }

    @Value("\${acme.order.limit}")
    private int limit;
    String env = System.getenv("ORDER_REGION");
}
`,
  'src/main/java/com/acme/order/BaseController.java': 'package com.acme.order;\npublic abstract class BaseController {}\n',
  'src/main/java/com/acme/order/OrderRepository.java': `package com.acme.order;
@Repository
public class OrderRepository {
    Order find(long id) { return jdbc.queryForObject("SELECT * FROM orders WHERE id = ?", id); }
}
`,
  'src/main/java/com/acme/order/Customer.java': 'package com.acme.order;\n@Entity\n@Table(name = "customers")\npublic class Customer {}\n',
  'src/test/java/com/acme/order/OrderControllerTest.java': 'package com.acme.order;\nclass OrderControllerTest {\n  @Test void finds() {}\n  @Test void bulk() {}\n}\n',
  'src/main/resources/db/migration/V1__orders.sql': `-- orders
CREATE TABLE IF NOT EXISTS orders (
  id BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customers(id),
  total NUMERIC(12, 2),
  CONSTRAINT orders_total CHECK (total >= 0)
);
CREATE TABLE customers (id BIGINT PRIMARY KEY, name TEXT);
`,
  'src/main/resources/db/migration/V2__note.sql': 'ALTER TABLE orders ADD COLUMN note TEXT;\n',
  'src/main/resources/application.yml': 'spring:\n  datasource:\n    url: jdbc:postgresql://db.internal:5432/shop\n    password: SUPERSECRETVALUE\nacme:\n  order:\n    limit: 5\n',
  'svc/go.mod': 'module example.com/svc\n\ngo 1.22\n\nrequire github.com/go-chi/chi/v5 v5.0.0\n',
  'svc/main.go': 'package main\n\nimport (\n\t"net/http"\n\t"example.com/svc/store"\n)\n\n// Server wires handlers.\ntype Server struct{}\n\nfunc (s *Server) Health(w http.ResponseWriter, r *http.Request) {}\n\nfunc main() {\n\thttp.HandleFunc("GET /health", nil)\n\t_ = store.Open\n}\n',
  'svc/store/store.go': 'package store\n\nfunc Open(dsn string) error { return nil }\n\nfunc Decode(v interface{}) error { return nil }\n',
  'api/Controllers/UsersController.cs': 'namespace Acme.Api;\n[ApiController]\n[Route("api/[controller]")]\npublic class UsersController : ControllerBase\n{\n    [HttpGet("{id}")]\n    public IActionResult Get(int id) { return Ok(); }\n}\n',
  'web/routes/web.php': "<?php\nnamespace App;\nRoute::get('/dashboard', [Home::class, 'index']);\nclass Home\n{\n    public function index(): string\n    {\n        return '';\n    }\n}\n",
  'tools/report.rb': "module Tools\n  class Report < Base\n    def build(rows)\n    end\n  end\nend\n",
  'engine/src/lib.rs': 'pub struct Engine;\nimpl Engine {\n    pub fn run(&self, input: &str) -> usize { 0 }\n}\n',
  'mobile/App.kt': 'package acme\nclass App {\n  fun start(args: Array<String>): Int = 0\n}\nfun main() {}\n',
  'py/pyproject.toml': '[project]\nname = "pyapp"\ndependencies = ["fastapi>=0.110", "httpx"]\n',
  'py/src/pyapp/__init__.py': '',
  'py/src/pyapp/main.py': `"""FastAPI entry for pyapp."""
import os
import httpx
from fastapi import APIRouter
from pyapp.util import helper

router = APIRouter(prefix="/items")

@router.get("/{item_id}")
async def read_item(item_id: int, q: str | None = None) -> dict:
    """Return one item."""
    return helper(item_id, os.getenv("ITEM_TOKEN_NAME"))
`,
  'py/src/pyapp/util.py': 'def helper(a, b):\n    return a\n',
  'front/tsconfig.json': '{\n  // comment\n  "compilerOptions": {"baseUrl": ".", "paths": {"@/*": ["src/*"]}},\n}\n',
  'front/package.json': JSON.stringify({name: 'front', main: 'src/server.ts', scripts: {start: 'node src/server.ts --token=PKGTOKENVALUE'}, dependencies: {express: '^4'}}),
  'front/src/server.ts': "import express from 'express';\nimport {price} from '@/lib/price';\nconst app = express();\napp.post('/api/orders/bulk', (req, res) => res.json(price(1)));\napp.listen(3000);\n",
  'front/src/lib/price.ts': `export interface Priced { total: number }
export class PriceBook {
  private cache = new Map();
  /** Look up a price. */
  async lookup(sku: string): Promise<number> {
    return 1;
  }
}
export const price = (amount: number): number => amount * 2;
export function mount(root: Element, {api, sections = []}: Options = {}) {}
`,
  'front/src/Cart.vue': "<template><div/></template>\n<script setup lang=\"ts\">\nconst load = async () => fetch('/api/orders/bulk', {method: 'POST'});\n</script>\n",
  'compose.yaml': 'services:\n  db:\n    image: postgres:16\n    ports: ["5432:5432"]\n    environment:\n      POSTGRES_PASSWORD: COMPOSESECRET\n      POSTGRES_DB: shop\n  api:\n    build: .\n    depends_on: [db]\n    environment:\n      - DATABASE_URL=postgres://admin:DBPASS@db:5432/shop\n',
  'Dockerfile': 'FROM eclipse-temurin:21-jre AS run\nENV APP_HOME=/app JAVA_OPTS=-Xmx1g\nEXPOSE 8080\nCMD ["java", "-jar", "/app/app.jar", "--secret=TOPSECRET"]\n',
  '.github/workflows/ci.yml': 'name: CI\non: [push]\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: ./gradlew test\n        env:\n          DEPLOY_TOKEN: ${{ secrets.DEPLOY_TOKEN }}\n',
  'k8s/deploy.yaml': 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: shop-api\nspec:\n  template:\n    spec:\n      containers:\n        - name: api\n          image: acme/shop-api:1.0\n',
  'README.md': '# Shop\n\nOrder management service.\n\n## Run\n',
  '.gitignore': 'generated/\n*.log\n',
  'generated/Big.java': 'public class Big {}\n',
  'server.log': 'noise',
  'node_modules/lib/index.js': 'export function hidden() {}',
  '.claude/worktrees/copy/.git': 'gitdir: /repo/.git/worktrees/copy\n',
  '.claude/worktrees/copy/Dup.java': 'public class Dup {}\n',
  'config/secrets.json': '{"key": "NEVERCOPY"}',
};

test('polyglot projects get symbols, routes, tables, infra and tests without copying values', async t => {
  const root = await fixture(t, polyglot);
  const {graphs, summary} = await scanProject(root, 'shop');
  const files = graphs.files, resources = graphs.resources;
  const text = JSON.stringify(graphs) + JSON.stringify(summary);
  for (const secret of ['SUPERSECRETVALUE', 'COMPOSESECRET', 'DBPASS', 'TOPSECRET', 'NEVERCOPY', 'PKGTOKENVALUE', 'admin:'])
    assert(!text.includes(secret), secret + ' must not be copied');
  assert(!text.includes('Dup.java') && !text.includes('Big.java') && !text.includes('server.log') && !text.includes('hidden'));
  assert.equal(summary.excluded.byReason['git-worktree'], 1);
  assert(summary.excluded.byReason.gitignore >= 2);
  assert(summary.excluded.byReason['secret-excluded'] >= 1);

  // declarations with signatures and nesting in several languages
  const find = node(files, item => item.label === 'OrderController.find');
  assert.equal(find.symbolKind, 'method');
  assert.match(find.signature, /public Order find\(@PathVariable\("id"\) long id\)/u);
  assert.equal(find.doc, 'Lists orders for a customer.');
  assert(node(files, item => item.label === 'OrderController.OrderController' && item.symbolKind === 'constructor'));
  assert(node(files, item => item.label === 'OrderController' && item.annotations.includes('RestController')));
  assert(node(files, item => item.label === 'Server.Health' && item.symbolKind === 'method'));
  assert(node(files, item => item.label === 'UsersController.Get'));
  assert(node(files, item => item.label === 'Home.index'));
  assert(node(files, item => item.label === 'Tools.Report.build'));
  assert(node(files, item => item.label === 'Engine.run' && item.signature.includes('-> usize')));
  assert(node(files, item => item.label === 'App.start'));
  assert(node(files, item => item.label === 'PriceBook.lookup' && item.doc === 'Look up a price.'));
  assert(node(files, item => item.label === 'Priced' && item.symbolKind === 'interface'));
  assert(node(files, item => item.label === 'price' && item.exported));
  assert(node(files, item => item.label === 'mount' && item.signature.includes('{api, sections = []}')));
  assert(node(files, item => item.label === 'Decode' && item.signature === 'func Decode(v interface{}) error'));
  const readItem = node(files, item => item.label === 'read_item');
  assert.match(readItem.signature, /async def read_item\(item_id: int, q: str \| None=None\) -> dict/u);
  assert.equal(node(files, item => item.path === 'py/src/pyapp/main.py' && item.kind === 'file').description, 'FastAPI entry for pyapp.');
  assert(summary.coverage.java.withSymbols >= 5 && summary.coverage.go.symbols >= 3 && summary.coverage.csharp.symbols >= 2);

  // file relations: imports across languages, inheritance, tests, entry points, directories
  const edge = (source, target, relation) => files.edges.some(item => item.source === source && item.target === target && item.relation === relation);
  assert(edge('file:src/main/java/com/acme/order/OrderController.java', 'file:src/main/java/com/acme/order/OrderRepository.java', 'imports'));
  assert(edge('file:py/src/pyapp/main.py', 'file:py/src/pyapp/util.py', 'imports'));
  assert(edge('file:front/src/server.ts', 'file:front/src/lib/price.ts', 'imports'));
  assert(edge('file:svc/main.go', 'dir:svc/store', 'imports'));
  assert(files.edges.some(item => item.relation === 'inherits' && item.target.endsWith(':BaseController')));
  assert(files.edges.some(item => item.relation === 'call-reference' && item.source.endsWith(':read_item') && item.target.endsWith(':helper')));
  assert(edge('file:src/test/java/com/acme/order/OrderControllerTest.java', 'file:src/main/java/com/acme/order/OrderController.java', 'tests'));
  const testFile = node(files, item => item.path === 'src/test/java/com/acme/order/OrderControllerTest.java' && item.kind === 'file');
  assert.equal(testFile.role, 'test');
  assert.equal(testFile.tests, 2);
  assert(node(files, item => item.path === 'svc/main.go' && item.kind === 'file').entry);
  assert(node(files, item => item.path === 'front/src/server.ts' && item.kind === 'file').entry);
  assert(node(files, item => item.id === 'dir:src/main/java' && item.filesTotal >= 4));
  assert.equal(files.nodes[0].id, 'dir:.');

  // resource map
  const apis = labels(resources, 'api');
  for (const route of ['GET /api/orders/recent', 'GET /api/orders/latest', 'GET /api/orders/{id}', 'POST /api/orders/bulk', 'GET /health', 'GET /api/users/{id}', 'GET /dashboard', 'GET /items/{item_id}'])
    assert(apis.includes(route), route);
  assert(labels(resources, 'api-call').includes('POST /api/orders/bulk'));
  assert(resources.edges.some(item => item.relation === 'calls' && item.target === 'api:POST:/api/orders/bulk'));
  const orders = node(resources, item => item.id === 'table:orders');
  assert.deepEqual(orders.columns, ['id', 'customer_id', 'total']);
  assert.deepEqual(orders.alterations, ['ADD note']);
  assert(orders.usedBy.includes('src/main/java/com/acme/order/OrderRepository.java'));
  assert(resources.edges.some(item => item.source === 'table:orders' && item.target === 'table:customers' && item.relation === 'references'));
  assert(labels(resources, 'migration').includes('V2__note.sql'));
  assert(labels(resources, 'datastore').some(label => label === 'postgresql db.internal:5432/shop'));
  assert(labels(resources, 'datastore').some(label => label === 'postgresql db:5432/shop'));
  const env = labels(resources, 'environment');
  for (const name of ['ORDER_REGION', 'ITEM_TOKEN_NAME', 'POSTGRES_PASSWORD', 'DATABASE_URL', 'APP_HOME', 'JAVA_OPTS', 'DEPLOY_TOKEN']) assert(env.includes(name), name);
  assert(labels(resources, 'config-ref').includes('acme.order.limit'));
  assert(labels(resources, 'configuration').includes('application.yml · spring.datasource.url'));
  assert(!labels(resources, 'configuration').some(label => /password/u.test(label)));
  const deps = labels(resources, 'dependency');
  for (const name of ['org.springframework.boot:spring-boot-starter-web', 'fastapi', 'httpx', 'express', 'github.com/go-chi/chi/v5']) assert(deps.includes(name), name);
  assert(labels(resources, 'container-service').includes('db'));
  assert(resources.edges.some(item => item.relation === 'depends-on' && item.source === 'container-service:compose:api'));
  assert(labels(resources, 'container-image').includes('eclipse-temurin:21-jre'));
  assert(labels(resources, 'port').includes('8080'));
  assert(labels(resources, 'k8s').includes('Deployment/shop-api'));
  assert(labels(resources, 'ci-job').includes('CI · build'));
  assert(labels(resources, 'ci-action').includes('actions/checkout'));
  const cmd = node(resources, item => item.label === 'Dockerfile CMD');
  assert.equal(cmd.summary, 'java -jar /app/app.jar …');
  assert(node(resources, item => item.id === 'group:api' && item.resourceType === 'group'));
  assert(resources.edges.some(item => item.source === 'project:shop' && item.target === 'group:api'));

  const brief = describeProjectMap(graphs, summary, {maxChars: 12000});
  assert.match(brief, /GET \/api\/orders\/\{id\}/u);
  assert.match(brief, /orders — SQL 테이블 정의 · 컬럼 3개/u);
  assert.match(brief, /ORDER_REGION/u);
  assert(!brief.includes('SUPERSECRETVALUE'));
});

test('the file limit keeps sources before assets and reports what it dropped', async t => {
  const files = {'package.json': '{"name":"x"}', 'src/a.js': 'export function a() {}', 'src/b.js': 'export function b() {}'};
  for (let index = 0; index < 30; index += 1) files[`assets/img${index}.png`] = 'png';
  for (let index = 0; index < 5; index += 1) files[`docs/page${index}.md`] = '# Page ' + index;
  const root = await fixture(t, files);
  const {stdout} = await run(python, ['-I', scanner, '--root=' + root, '--project=limit', '--max-files=6']);
  const {graphs, summary} = JSON.parse(stdout);
  const listed = graphs.graft.nodes.filter(item => item.kind === 'file').map(item => item.path);
  assert(listed.includes('src/a.js') && listed.includes('src/b.js') && listed.includes('package.json'));
  assert.equal(listed.filter(item => item.endsWith('.png')).length, 0);
  assert.equal(summary.filesSeen, 38);
  assert.equal(summary.truncated.files, 32);
  assert.equal(summary.skippedByReason['file-limit'], 32);
  assert(summary.skipped.some(item => item.path === 'assets/* (asset)' && item.count === 30));
  assert(graphs.graphify.nodes.some(item => item.resourceType === 'asset' && item.count === 30));
  assert.equal(graphs.graft.nodes.find(item => item.id === 'dir:.').filesTotal, 38);
});

test('object limits truncate gracefully instead of failing the scan', async t => {
  const body = Array.from({length: 60}, (_, index) => `export function f${index}() {}`).join('\n');
  const root = await fixture(t, {'a.js': body, 'b.js': body});
  const {stdout} = await run(python, ['-I', scanner, '--root=' + root, '--project=cap', '--max-nodes=40', '--max-edges=30']);
  const {graphs, summary} = JSON.parse(stdout);
  assert.equal(graphs.graft.nodes.length, 40);
  assert(summary.truncated.symbols > 0 && summary.truncated.edges > 0);
  const ids = new Set(graphs.graft.nodes.map(item => item.id));
  assert(graphs.graft.edges.every(item => ids.has(item.source) && ids.has(item.target)));
});

test('the brief action returns an agent digest of the saved maps', async t => {
  const root = await fixture(t, {'server.mjs': "import http from 'node:http';\nhttp.createServer((req, res) => { if (req.method === 'GET' && url.pathname === '/api/ping') res.end(); }).listen(1);\nprocess.env.PING_FLAG;\n"});
  const bank = path.join(root, 'ai-data-bank');
  const maps = createProjectMaps({directory: bank, account: () => 'owner', lookupProject: () => ({name: 'ping'}), pickFolder: () => root});
  await maps('choose', {projectId: 'ping', section: 'files'});
  const analyzed = await maps('analyze', {projectId: 'ping', section: 'files', folder: root});
  assert.equal(analyzed.analysis.summary.files, 1);
  assert(analyzed.analysis.summary.coverage.javascript);
  const {brief} = await maps('brief', {projectId: 'ping', section: 'files'});
  assert.match(brief, /GET \/api\/ping/u);
  assert.match(brief, /PING_FLAG/u);
  assert.match(brief, /server\.mjs/u);
});

test('Thymeleaf form actions keep path variables and link to controller routes', async t => {
  const root = await fixture(t, {
    'src/main/java/a/HireController.java': 'package a;\n@Controller\n@RequestMapping("/hr")\npublic class HireController {\n    @PostMapping("/applicants/{id}/hire")\n    public String hire(@PathVariable long id) { return ""; }\n}\n',
    'src/main/resources/templates/applicant.html': '<html xmlns:th="http://www.thymeleaf.org"><form method="post" th:action="@{/hr/applicants/{id}/hire(id=${a.id})}"></form></html>',
  });
  const {graphs} = await scanProject(root, 'hire');
  assert(labels(graphs.resources, 'api-call').includes('POST /hr/applicants/{id}/hire'));
  assert(graphs.resources.edges.some(item => item.relation === 'calls' && item.target === 'api:POST:/hr/applicants/{id}/hire'));
  assert(!labels(graphs.resources, 'external-service').includes('www.thymeleaf.org'));
});
